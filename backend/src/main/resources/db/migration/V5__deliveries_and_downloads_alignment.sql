ALTER TABLE deliveries
    ADD COLUMN file_path VARCHAR(512) NOT NULL,
    ADD COLUMN sha256 VARCHAR(64) NOT NULL;

CREATE INDEX idx_deliveries_sha256 ON deliveries (sha256);

ALTER TABLE downloads
    ADD COLUMN user_agent VARCHAR(256);

CREATE INDEX idx_downloads_delivery_id ON downloads (delivery_id);
