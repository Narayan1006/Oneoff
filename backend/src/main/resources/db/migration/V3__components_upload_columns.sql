ALTER TABLE components
    ALTER COLUMN drop_at DROP NOT NULL;

ALTER TABLE components
    ADD COLUMN source_sha256 VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN created_by UUID REFERENCES users(id);

ALTER TABLE components
    ALTER COLUMN source_sha256 DROP DEFAULT;

CREATE INDEX idx_components_created_at ON components (created_at DESC);
