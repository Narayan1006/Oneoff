CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
    id UUID PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL CHECK (role IN ('MEMBER', 'ADMIN')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE components (
    id UUID PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    category VARCHAR(32) NOT NULL CHECK (category IN ('navbar', 'footer', 'hero', 'card', 'form', 'other')),
    status VARCHAR(16) NOT NULL CHECK (status IN ('UPCOMING', 'AVAILABLE', 'HELD', 'ACQUIRED')),
    drop_at TIMESTAMPTZ NOT NULL,
    owner_id UUID REFERENCES users(id),
    embedding vector(1536),
    preview_path VARCHAR(512) NOT NULL,
    original_image_path VARCHAR(512) NOT NULL,
    source_zip_path VARCHAR(512) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_components_status_drop_at ON components (status, drop_at);

CREATE TABLE claims (
    id UUID PRIMARY KEY,
    component_id UUID NOT NULL REFERENCES components(id),
    user_id UUID NOT NULL REFERENCES users(id),
    state VARCHAR(16) NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'EXPIRED', 'CANCELLED')),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_claims_active_component
    ON claims (component_id)
    WHERE state IN ('HELD', 'CONFIRMED');

CREATE INDEX idx_claims_user_state_created ON claims (user_id, state, created_at);

CREATE TABLE deliveries (
    id UUID PRIMARY KEY,
    component_id UUID NOT NULL UNIQUE REFERENCES components(id),
    claim_id UUID NOT NULL UNIQUE REFERENCES claims(id),
    owner_id UUID NOT NULL REFERENCES users(id),
    license_id UUID NOT NULL UNIQUE,
    current_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE component_versions (
    id UUID PRIMARY KEY,
    component_id UUID NOT NULL REFERENCES components(id),
    delivery_id UUID REFERENCES deliveries(id),
    version INT NOT NULL,
    zip_path VARCHAR(512) NOT NULL,
    file_hashes JSONB NOT NULL,
    origin VARCHAR(16) NOT NULL CHECK (origin IN ('ORIGINAL', 'AI_TWEAK')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_component_versions_component_version UNIQUE (component_id, version)
);

CREATE TABLE downloads (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    delivery_id UUID NOT NULL REFERENCES deliveries(id),
    version INT NOT NULL,
    ip_address VARCHAR(64) NOT NULL,
    downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_keys (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    endpoint VARCHAR(128) NOT NULL,
    idem_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    response_status INT NOT NULL,
    response_body JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_idempotency_user_endpoint_key UNIQUE (user_id, endpoint, idem_key)
);

CREATE TABLE ai_usage (
    id UUID PRIMARY KEY,
    user_id UUID REFERENCES users(id),
    purpose VARCHAR(32) NOT NULL CHECK (purpose IN ('SEARCH', 'TWEAK', 'UPLOAD_HELPER')),
    input_chars INT NOT NULL,
    output_chars INT NOT NULL,
    tokens_used INT NOT NULL,
    latency_ms BIGINT NOT NULL,
    outcome VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ai_usage_user_created ON ai_usage (user_id, created_at);
