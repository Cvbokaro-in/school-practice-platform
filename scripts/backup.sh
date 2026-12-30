#!/usr/bin/env bash
# Backs up the database, the uploaded files and the settings of BoardPrep on the school PC.
# Run it by hand, or nightly from cron:  30 1 * * * bash ~/apps/boardprep/scripts/backup.sh >> ~/backups/boardprep.log 2>&1
# A copy on the same disk does not survive the disk: set BACKUP_DIR to another drive, or copy the folder away.
set -euo pipefail
umask 077   # the backup holds students' data and the site's keys

PROJECT="${SUPABASE_PROJECT:-school-practice-platform}"
APP="${APP_DIR:-$HOME/apps/boardprep}"
DEST="${BACKUP_DIR:-$HOME/backups/boardprep}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
out="$DEST/$(date +%F-%H%M)"
mkdir -p "$out"

# The whole database, all schemas (app tables, sign-ins, storage records). supabase_admin is the superuser.
docker exec "supabase_db_$PROJECT" pg_dumpall -U supabase_admin | gzip > "$out/database.sql.gz"
# pg_dumpall ends with this line only when it finished.
zcat "$out/database.sql.gz" | tail -n 20 | grep -q "PostgreSQL database cluster dump complete"

docker exec "supabase_storage_$PROJECT" tar -C /mnt -cf - . | gzip > "$out/uploads.tar.gz"
gzip -t "$out/uploads.tar.gz"

for file in "$APP/.env" "$APP/supabase/signing_keys.json"; do
  if [ -f "$file" ]; then cp "$file" "$out/"; fi
done

# Old backups are removed only after this one has succeeded.
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +"$KEEP_DAYS" -exec rm -rf {} +
echo "$(date '+%F %T') backup done: $out ($(du -sh "$out" | cut -f1))"
