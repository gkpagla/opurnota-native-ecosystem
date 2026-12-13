-- Safety: keep a blocked pair out of the instant-call ring (GK approved for sandbox, 2026-12-14).
--
-- SANDBOX ONLY. This file REPLACES two live call functions, so production needs GK's separate,
-- explicit approval for this specific migration.
-- Requires 20261215000000_safety_rating_report_block.sql (safety.is_blocked_pair).
--
-- It takes the CURRENT definition of each function (live, or the V3 004 Break version if that was
-- applied first) and adds exactly one condition. If the expected text is not found exactly once it
-- stops, so it can never silently change anything else:
--   cash_start_call: no offer row (so no ring, no push) for a Listener in a blocked pair with the Guest
--                    + AND NOT safety.is_blocked_pair(actor, p.id)
--   cash_incoming:   a Listener never sees a ringing offer from a Guest in a blocked pair
--                    + AND NOT safety.is_blocked_pair(actor, o.caller_id)
-- Billing, free time, rates, settlement and every other condition stay exactly as they are.

do $$
declare
  fn text;
  anchor text;
  added text;
  def text;
begin
  for fn, anchor, added in values
    ('public.cash_start_call(text,integer)', 'AND NOT support_private.is_blocked(p.id)', ' AND NOT safety.is_blocked_pair(actor, p.id)'),
    ('public.cash_incoming()', 'WHERE o.listener_id=actor AND o.state=''ringing''', ' AND NOT safety.is_blocked_pair(actor, o.caller_id)')
  loop
    def := pg_get_functiondef(fn::regprocedure);
    if position('safety.is_blocked_pair' in def) > 0 then
      continue; -- already applied
    end if;
    if (char_length(def) - char_length(replace(def, anchor, ''))) / char_length(anchor) <> 1 then
      raise exception 'Unexpected definition of %, not patched', fn;
    end if;
    execute replace(def, anchor, anchor || added);
  end loop;
end;
$$;
