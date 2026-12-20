-- A Listener may register one payout destination. Later changes require admin support.
-- Table writes are already revoked from authenticated; these are the only self-service RPCs.
create or replace function public.payout_add_account(
  p_method text, p_account_name text, p_account_number text,
  p_bank_name text default null, p_branch text default null, p_routing_number text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := payout_private.listener();
  saved payout.accounts%rowtype;
  new_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('payout_account:' || uid::text, 0));
  select * into saved from payout.accounts where listener_id = uid order by created_at limit 1;
  if found then
    -- Retrying an identical save must not create a second account.
    if saved.removed_at is null and saved.method = p_method
      and saved.account_number = btrim(p_account_number)
      and saved.account_name = btrim(p_account_name)
      and (saved.method <> 'bank' or
        (saved.bank_name = btrim(p_bank_name) and saved.branch = btrim(p_branch)
          and saved.routing_number = btrim(p_routing_number))) then
      return saved.id;
    end if;
    raise exception 'Payout account locked; contact support' using errcode = '22023';
  end if;
  insert into payout.accounts(listener_id, method, account_name, account_number, bank_name, branch, routing_number)
    values (uid, p_method, btrim(p_account_name), btrim(p_account_number),
      case when p_method = 'bank' then btrim(p_bank_name) end,
      case when p_method = 'bank' then btrim(p_branch) end,
      case when p_method = 'bank' then btrim(p_routing_number) end)
    returning id into new_id;
  perform payout_private.notify(uid,
    'নতুন পেমেন্ট অ্যাকাউন্ট যোগ হয়েছে: ' || payout_private.mask(btrim(p_account_number)) || '। আপনি না করলে এখনই সাপোর্টে জানান।',
    'payout_account:' || new_id::text);
  return new_id;
exception when check_violation or not_null_violation then
  raise exception 'Invalid payout account' using errcode = '22023';
end;
$$;

create or replace function public.payout_remove_account(p_account uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform payout_private.listener();
  raise exception 'Payout account locked; contact support' using errcode = '22023';
end;
$$;
