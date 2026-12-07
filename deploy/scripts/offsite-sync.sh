#!/usr/bin/env bash
set -euo pipefail

# Copy local backups off the VM using rclone (preferred) or scp.
# Example cron (03:00 UTC daily after backup.sh at 02:00 UTC):
#   0 3 * * * BACKUP_DIR=/var/backups/oneoff OFFSITE_TARGET=b2:oneoff-backups /opt/oneoff/deploy/scripts/offsite-sync.sh

BACKUP_DIR="${BACKUP_DIR:-/var/backups/oneoff}"
OFFSITE_TARGET="${OFFSITE_TARGET:?Set OFFSITE_TARGET (e.g. remote:bucket/oneoff-backups or user@host:/backups/oneoff)}"

if command -v rclone >/dev/null 2>&1 && [[ "${OFFSITE_TARGET}" == *:* ]] && [[ "${OFFSITE_TARGET}" != *@*:* ]]; then
  echo "Syncing backups via rclone to ${OFFSITE_TARGET}..."
  rclone sync "${BACKUP_DIR}" "${OFFSITE_TARGET}" --transfers 2
else
  echo "Copying backups via scp to ${OFFSITE_TARGET}..."
  scp -r "${BACKUP_DIR}/daily" "${BACKUP_DIR}/weekly" "${OFFSITE_TARGET}/"
fi

echo "Offsite sync complete."
