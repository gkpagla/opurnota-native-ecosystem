-- Rollback for 76_web_visitor.sql. Visitor accounts already created stay as ordinary empty Guest accounts.
drop trigger if exists webvisitor_free_used on public.daily_free_usage;
drop function if exists webvisitor.on_free_used();
drop function if exists public.web_visitor_register_device(text, text);
drop function if exists public.web_visitor_config();
delete from growth.feature_flags where key = 'web.visitor_call';
drop table if exists webvisitor.devices;
drop table if exists webvisitor.settings;
drop schema if exists webvisitor;
