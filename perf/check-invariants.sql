DO $$
DECLARE
    dup_components INT;
    mismatched_components INT;
    over_active_hold_users INT;
    over_quota_users INT;
BEGIN
    SELECT COUNT(*) INTO dup_components
    FROM (
        SELECT component_id FROM claims
        WHERE state IN ('HELD', 'CONFIRMED')
        GROUP BY component_id HAVING COUNT(*) > 1
    ) t;

    IF dup_components > 0 THEN
        RAISE EXCEPTION 'INVARIANT VIOLATION: % component(s) have >1 active/confirmed claim', dup_components;
    END IF;

    SELECT COUNT(*) INTO mismatched_components
    FROM components c
    LEFT JOIN claims cl ON cl.component_id = c.id AND cl.state IN ('HELD', 'CONFIRMED')
    WHERE (c.status = 'AVAILABLE' AND cl.id IS NOT NULL)
       OR (c.status = 'HELD' AND (cl.id IS NULL OR cl.state <> 'HELD'))
       OR (c.status = 'ACQUIRED' AND (cl.id IS NULL OR cl.state <> 'CONFIRMED'));

    IF mismatched_components > 0 THEN
        RAISE EXCEPTION 'INVARIANT VIOLATION: % component(s) have status mismatch with claims', mismatched_components;
    END IF;

    SELECT COUNT(*) INTO over_active_hold_users
    FROM (
        SELECT user_id FROM claims
        WHERE state = 'HELD' AND expires_at > NOW()
        GROUP BY user_id HAVING COUNT(*) > 1
    ) u;

    IF over_active_hold_users > 0 THEN
        RAISE EXCEPTION 'INVARIANT VIOLATION: % user(s) have >1 active hold', over_active_hold_users;
    END IF;

    SELECT COUNT(*) INTO over_quota_users
    FROM (
        SELECT user_id FROM claims
        WHERE created_at >= NOW() - INTERVAL '7 days'
          AND (state = 'CONFIRMED' OR (state = 'HELD' AND expires_at > NOW()))
        GROUP BY user_id HAVING COUNT(*) > 3
    ) q;

    IF over_quota_users > 0 THEN
        RAISE EXCEPTION 'INVARIANT VIOLATION: % user(s) exceeded rolling 7-day quota of 3', over_quota_users;
    END IF;

    RAISE NOTICE 'ALL SQL INVARIANTS PASSED (0 violations)';
END $$;
