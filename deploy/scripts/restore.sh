#!/usr/bin/env bash
set -euo pipefail

# Restore PostgreSQL (pg_dump -Fc) and storage volume from a backup directory.
# Usage:
#   COMPOSE_PROJECT=oneoff-prod ./deploy/scripts/restore.sh /var/backups/oneoff/daily/20261207T020000Z

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-dir>" >&2
  exit 1
fi

SRC_DIR="$1"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-oneoff}"
PG_USER="${POSTGRES_USER:-oneoff}"
PG_DB="${POSTGRES_DB:-oneoff}"
STORAGE_VOLUME="${STORAGE_VOLUME:-${COMPOSE_PROJECT}_prod_storage}"

if [[ ! -f "${SRC_DIR}/db.dump" || ! -f "${SRC_DIR}/storage.tar.gz" ]]; then
  echo "ERROR: ${SRC_DIR} must contain db.dump and storage.tar.gz" >&2
  exit 1
fi

echo "Verifying SHA256SUMS..."
(cd "${SRC_DIR}" && sha256sum -c SHA256SUMS)

echo "Stopping backend & caddy before restore (prevents storage reconciliation sweep during restore)..."
docker compose -p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}" stop backend caddy || true

PG_CONTAINER="$(docker compose -p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}" ps -q postgres)"
if [[ -z "${PG_CONTAINER}" ]]; then
  echo "ERROR: postgres container not running for project ${COMPOSE_PROJECT}" >&2
  exit 1
fi

echo "Restoring PostgreSQL database (${PG_DB})..."
docker exec -i "${PG_CONTAINER}" pg_restore -U "${PG_USER}" -d "${PG_DB}" --clean --if-exists --no-owner < "${SRC_DIR}/db.dump"

echo "Restoring storage volume (${STORAGE_VOLUME})..."
docker run --rm -v "${STORAGE_VOLUME}:/data" -v "${SRC_DIR}:/backup:ro" alpine:3.21 \
  sh -c "rm -rf /data/* && tar -xzf /backup/storage.tar.gz -C /data && chown -R 10001:10001 /data"

echo "Starting backend & caddy..."
docker compose -p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}" start backend caddy
echo "Restore complete from ${SRC_DIR}"
