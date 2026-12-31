-- Rolls back to the 101 versions of try_match / pay_submit_trx / ingest by re-running 101 (create or replace), then:
drop table if exists pay_auto.balances;
drop function if exists pay_auto.canon(text);
