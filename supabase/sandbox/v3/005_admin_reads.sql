-- Opurnota V3: read-only admin RPCs for the reward/referral/task screens (admin-web).
-- SANDBOX ONLY until the owner approves. No writes, no live table changes.

BEGIN;

CREATE FUNCTION public.v3_admin_tasks()
RETURNS TABLE(id uuid, title_bn text, track text, reward_kind text, reward_paisa integer, active boolean,
              max_participants integer, deadline_at timestamptz, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY SELECT t.id, t.title_bn, t.track, t.reward_kind, t.reward_paisa, t.active, t.max_participants, t.deadline_at, t.updated_at
    FROM growth.tasks t ORDER BY t.updated_at DESC;
END $$;

CREATE FUNCTION public.v3_admin_referrals(p_settled boolean DEFAULT NULL)
RETURNS TABLE(referred_guest_id uuid, guest_nickname text, referrer_listener_id uuid, referrer_nickname text,
              referrer_kyc_verified boolean, code text, registered_at timestamptz, window_end timestamptz, settled_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE win integer;
BEGIN
  PERFORM growth.require_admin();
  SELECT referral_window_days INTO win FROM growth.reward_settings;
  RETURN QUERY
    SELECT a.referred_guest_id, g.nickname, a.referrer_listener_id, l.nickname, growth.kyc_verified(a.referrer_listener_id),
           a.code, a.registered_at, a.registered_at + make_interval(days => win), a.settled_at
      FROM growth.referral_attributions a
      LEFT JOIN public.profiles g ON g.id = a.referred_guest_id
      LEFT JOIN public.profiles l ON l.id = a.referrer_listener_id
     WHERE p_settled IS NULL OR (a.settled_at IS NOT NULL) = p_settled
     ORDER BY a.registered_at DESC
     LIMIT 1000;
END $$;

-- Same checks as v3_admin_release_due_rewards, in the same order, so the screen shows why a held reward waits.
CREATE FUNCTION public.v3_admin_reward_list(p_status text DEFAULT NULL)
RETURNS TABLE(id uuid, listener_id uuid, listener_nickname text, source_kind text, source_id uuid, amount_paisa bigint,
              status text, hold_until timestamptz, details jsonb, created_at timestamptz, released_at timestamptz,
              released_by uuid, reversed_at timestamptz, reversed_by uuid, reversed_reason text,
              kyc_verified boolean, release_blocked_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY
    SELECT r.id, r.listener_id, p.nickname, r.source_kind, r.source_id, r.amount_paisa, r.status, r.hold_until, r.details,
           r.created_at, r.released_at, r.released_by, r.reversed_at, r.reversed_by, r.reversed_reason,
           growth.kyc_verified(r.listener_id),
           CASE WHEN r.status <> 'held' THEN NULL
                WHEN r.hold_until > now() THEN 'hold'
                WHEN NOT growth.flag_on(CASE r.source_kind WHEN 'task' THEN 'opportunity.cash_rewards_enabled' ELSE 'opportunity.referral_rewards_enabled' END, r.listener_id) THEN 'flag_off'
                WHEN support_private.is_blocked(r.listener_id) THEN 'blocked'
                WHEN r.source_kind = 'referral' AND NOT growth.kyc_verified(r.listener_id) THEN 'kyc'
                ELSE NULL END
      FROM growth.reward_ledger r LEFT JOIN public.profiles p ON p.id = r.listener_id
     WHERE p_status IS NULL OR r.status = p_status
     ORDER BY r.created_at DESC
     LIMIT 500;
END $$;

COMMIT;
