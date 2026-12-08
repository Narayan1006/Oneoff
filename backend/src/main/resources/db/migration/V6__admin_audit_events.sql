CREATE TABLE admin_audit_events (
    id UUID PRIMARY KEY,
    actor_user_id UUID NOT NULL,
    actor_username VARCHAR(64) NOT NULL,
    action VARCHAR(32) NOT NULL CHECK (action IN ('UPLOAD', 'EDIT_METADATA', 'REPLACE_FILES', 'SCHEDULE', 'AUTO_ASSIGN', 'DELETE')),
    component_id UUID,
    component_title VARCHAR(160) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_admin_audit_component ON admin_audit_events (component_id, created_at DESC);
CREATE INDEX idx_admin_audit_created ON admin_audit_events (created_at DESC);
