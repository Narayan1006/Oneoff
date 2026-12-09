ALTER TABLE admin_audit_events
    DROP CONSTRAINT IF EXISTS admin_audit_events_action_check;

ALTER TABLE admin_audit_events
    ADD CONSTRAINT admin_audit_events_action_check
    CHECK (action IN (
        'UPLOAD',
        'EDIT_METADATA',
        'REPLACE_FILES',
        'SCHEDULE',
        'AUTO_ASSIGN',
        'DELETE',
        'PROMOTE_ADMIN',
        'DEMOTE_ADMIN',
        'ROTATE_ADMIN_PASSWORD'
    ));
