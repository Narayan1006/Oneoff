ALTER TABLE users
    ADD COLUMN handle VARCHAR(20);

UPDATE users
SET handle = LEFT(username, 20)
WHERE handle IS NULL;

ALTER TABLE users
    ALTER COLUMN handle SET NOT NULL;

CREATE UNIQUE INDEX uq_users_handle_lower ON users (LOWER(handle));

ALTER TABLE claims
    ADD COLUMN confirmed_at TIMESTAMPTZ,
    ADD COLUMN cancelled_at TIMESTAMPTZ;

CREATE INDEX idx_claims_user_created ON claims (user_id, created_at);
CREATE INDEX idx_claims_user_state ON claims (user_id, state);
CREATE INDEX idx_claims_component_id ON claims (component_id);

CREATE INDEX idx_idempotency_expires_at ON idempotency_keys (expires_at);
