#!/bin/bash
# Nightly backup of every LazeePH database AND the uploaded files (driver and rider IDs, selfies, receipts, parcel photos),
# compressed, kept for 14 days, then copied off the server.
#
# Needs /root/.klik-backup.cnf (chmod 600), a MySQL login that may read every LazeePH database:
#   [client]
#   user=klik_backup
#   password=<its password>
# Off-server copy: set RCLONE_REMOTE (e.g. "b2:klik-backups") after `rclone config`. Test a restore every month.
set -euo pipefail   # pipefail: a failed mysqldump fails the backup instead of leaving a small "good-looking" file
umask 077           # backups hold personal data: readable by root only
DIR=/var/backups/klik
APP=/var/www/klik/backend
mkdir -p "$DIR"
chmod 700 "$DIR"
STAMP=$(date +%F)
for db in trike_main trike_transactions trike_audit trike_rides trike_pasugo trike_food trike_ilista; do
  mysqldump --defaults-extra-file=/root/.klik-backup.cnf --single-transaction --quick --routines "$db" | gzip > "$DIR/$db-$STAMP.sql.gz.part"
  mv "$DIR/$db-$STAMP.sql.gz.part" "$DIR/$db-$STAMP.sql.gz"
done
tar -czf "$DIR/files-$STAMP.tar.gz.part" -C "$APP/storage" app
mv "$DIR/files-$STAMP.tar.gz.part" "$DIR/files-$STAMP.tar.gz"
find "$DIR" \( -name '*.sql.gz' -o -name 'files-*.tar.gz' \) -mtime +14 -delete
find "$DIR" -name '*.part' -delete
if [ -n "${RCLONE_REMOTE:-}" ]; then
  # The dumps hold phone numbers, addresses and licence numbers: only ever copy them to an ENCRYPTED rclone remote.
  if ! rclone config show "${RCLONE_REMOTE%%:*}" | grep -q '^type = crypt'; then
    echo "RCLONE_REMOTE must be an rclone 'crypt' remote (encrypted). Off-server copy skipped." >&2
    exit 1
  fi
  rclone copy "$DIR" "$RCLONE_REMOTE" --max-age 26h
fi
