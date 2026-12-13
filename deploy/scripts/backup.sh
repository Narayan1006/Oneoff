#!/usr/bin/env bash
set -euo pipefail

# Nightly backup of PostgreSQL (pg_dump -Fc) and storage volume (tar.gz)
# Usage:
#   COMPOSE_PROJECT=oneoff-prod BACKUP_DIR=/var/backups/oneoff ./deploy/scripts/backup.sh

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-oneoff}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/oneoff}"
PG_USER="${POSTGRES_USER:-oneoff}"
PG_DB="${POSTGRES_DB:-oneoff}"
STORAGE_VOLUME="${STORAGE_VOLUME:-${COMPOSE_PROJECT}_prod_storage}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DAY_OF_WEEK="$(date -u +%u)" # 7 = Sunday

DAILY_DIR="${BACKUP_DIR}/daily/${STAMP}"
mkdir -p "${DAILY_DIR}" "${BACKUP_DIR}/weekly"

PG_CONTAINER="$(docker compose -p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}" ps -q postgres)"
if [[ -z "${PG_CONTAINER}" ]]; then
  echo "ERROR: postgres container not running for project ${COMPOSE_PROJECT}" >&2
  exit 1
fi

echo "Dumping PostgreSQL database (${PG_DB})..."
docker exec "${PG_CONTAINER}" pg_dump -U "${PG_USER}" -d "${PG_DB}" -Fc > "${DAILY_DIR}/db.dump"

echo "Archiving storage volume (${STORAGE_VOLUME})..."
docker run --rm -v "${STORAGE_VOLUME}:/data:ro" -v "${DAILY_DIR}:/backup" alpine:3.21 \
  tar -czf /backup/storage.tar.gz -C /data .

sha256sum "${DAILY_DIR}/db.dump" "${DAILY_DIR}/storage.tar.gz" > "${DAILY_DIR}/SHA256SUMS"

# Weekly snapshot on Sundays
if [[ "${DAY_OF_WEEK}" == "7" ]]; then
  cp -a "${DAILY_DIR}" "${BACKUP_DIR}/weekly/${STAMP}"
fi

# Retention: keep 7 daily and 4 weekly backups
(ls -1dt "${BACKUP_DIR}/daily/"*/ 2>/dev/null || true) | tail -n +8 | xargs -r rm -rf
(ls -1dt "${BACKUP_DIR}/weekly/"*/ 2>/dev/null || true) | tail -n +5 | xargs -r rm -rf

echo "Backup complete: ${DAILY_DIR}"
cat "${DAILY_DIR}/SHA256SUMS"
