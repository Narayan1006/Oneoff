# ADR-009: Authenticated Streaming Download Delivery

## Context
Only the verified owner of an `ACQUIRED` component may download its source zip (including AI-tweaked versions).

## Decision
Serve downloads via **authenticated streaming (`GET /api/components/{id}/download`)** through Spring Boot after verifying JWT authentication, `deliveries.owner_id == currentUser.id`, and rate limits, writing a `downloads` audit row on every request.

## Alternatives
1. **Short-Lived Signed URLs (S3/MinIO Presigned URLs)** — offloads bandwidth to object storage, but requires S3/MinIO infrastructure in v1, allows a signed URL to be shared for its TTL window, and does not natively log completed downloads in Postgres without webhooks.
2. **Static Protected Nginx Path (`X-Accel-Redirect`)** — couples app logic to reverse-proxy config and complicates local Docker/CI testing.

## Consequences
- **Positive**: Single source of truth for auth, ownership (403), rate limiting (429), and audit logging (`downloads` table); works identically in local Docker and CI with local/volume private storage.
- **Negative**: Spring Boot JVM threads/streams handle file transfer (fine for small React component zips under a few MB).

## Interview Defense
For small React component zips, authenticated streaming through Spring Boot is simpler and safer than signed URLs. Every download request goes through JWT auth, an ownership check against the `deliveries` table, rate limiting, and an audit insert into `downloads` in one place. Since we don't need S3/MinIO in v1, this keeps Docker Compose lean while still allowing us to swap the `StorageService` backend to S3 later.
