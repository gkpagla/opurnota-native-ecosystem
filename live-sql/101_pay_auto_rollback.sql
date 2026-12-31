drop function if exists public.pay_submit_trx(uuid,text,text),public.admin_pay_auto_get(),public.admin_pay_auto_set(text,jsonb,text),public.admin_pay_auto_approve(bigint,text),public.admin_pay_auto_device_new(text);
drop schema if exists pay_auto cascade;
alter table public.cash_requests drop column if exists trx_method,drop column if exists trx_id,drop column if exists trx_at,drop column if exists auto_state;
drop function if exists public.admin_pay_auto_number_set(uuid,text,text,boolean,boolean,text),public.pay_auto_public(),public.admin_pay_auto_numbers();
drop function if exists public.pay_auto_ingest(text,jsonb),public.pay_auto_formats();
