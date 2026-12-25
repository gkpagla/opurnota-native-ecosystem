-- Full Friendly Session: admin-editable terms text shown in the Listener agreement and the Guest start dialog.
-- Empty text = the app uses its built-in default wording. Additive only (no drops).
create table if not exists support_private.fs_terms (
  id int primary key default 1 check (id = 1),
  listener_text text,
  guest_text text,
  updated_at timestamptz not null default now()
);
alter table support_private.fs_terms enable row level security;
revoke all on support_private.fs_terms from public, anon, authenticated;
insert into support_private.fs_terms(id) values (1) on conflict do nothing;

create or replace function public.fs_terms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('listener', nullif(btrim(listener_text), ''), 'guest', nullif(btrim(guest_text), ''))
  from support_private.fs_terms where id = 1;
$$;
revoke all on function public.fs_terms() from public, anon;
grant execute on function public.fs_terms() to authenticated;

create or replace function public.admin_fs_save_terms(p_listener text, p_guest text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage');
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if char_length(coalesce(p_listener, '')) > 1200 or char_length(coalesce(p_guest, '')) > 1200 then raise exception 'too_long'; end if;
  update support_private.fs_terms set listener_text = nullif(btrim(p_listener), ''), guest_text = nullif(btrim(p_guest), ''), updated_at = now() where id = 1;
  perform admin_core.write_audit(actor, 'fs_terms.save', 'fs_terms', '1', p_reason, null,
    jsonb_build_object('listener', p_listener, 'guest', p_guest), 'rpc');
end $$;
revoke all on function public.admin_fs_save_terms(text, text, text) from public, anon;
grant execute on function public.admin_fs_save_terms(text, text, text) to authenticated;
