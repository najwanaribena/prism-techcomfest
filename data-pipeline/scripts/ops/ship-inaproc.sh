#!/usr/bin/env bash
# Sends INAPROC "Realisasi" CSVs downloaded by hand (data.inaproc.id → Realisasi → Download CSV)
# from this computer to the server's inbox, then runs the import there.
#
#   scripts/ops/ship-inaproc.sh           send new files once
#   scripts/ops/ship-inaproc.sh --watch   keep watching the download folder (Ctrl+C to stop)
#
# Settings (environment variables):
#   PRISM_DOWNLOADS  folder the browser saves to         (default: ~/Downloads)
#   PRISM_HOST       ssh host of the server              (default: mini-pc-1)
#   PRISM_DIR        data-pipeline folder on the server  (default: ~/Documents/prism-techcomfest/data-pipeline)
#
# Files keep their names: the import reads the download time from them. Files already on the
# server are not sent again, and the import itself skips files it has seen (by content hash).
set -euo pipefail

DOWNLOADS="${PRISM_DOWNLOADS:-$HOME/Downloads}"
HOST="${PRISM_HOST:-mini-pc-1}"
DIR="${PRISM_DIR:-~/Documents/prism-techcomfest/data-pipeline}"
INBOX="data/raw/inbox/inaproc/realisasi"
PATTERN='data_dashboard_realisasi_table_*.csv'

ship_once() {
  shopt -s nullglob
  local files=("$DOWNLOADS"/$PATTERN)
  shopt -u nullglob
  if ((${#files[@]} == 0)); then
    return 0
  fi
  # A file the browser is still writing has a .crdownload/.part sibling; skip those until done.
  local ready=()
  for f in "${files[@]}"; do
    [[ -e "$f.crdownload" || -e "$f.part" ]] || ready+=("$f")
  done
  ((${#ready[@]} == 0)) && return 0

  ssh -o BatchMode=yes "$HOST" "mkdir -p $DIR/$INBOX"
  local sent
  sent=$(rsync --ignore-existing --itemize-changes --chmod=F644 "${ready[@]}" "$HOST:$DIR/$INBOX/" | grep -c '^<f' || true)
  if ((sent > 0)); then
    echo "$(date '+%H:%M:%S') sent $sent file(s), importing..."
    ssh -o BatchMode=yes "$HOST" "cd $DIR && docker compose exec -T worker node src/cli.ts run inaproc:realisasi" |
      grep -E '"status"|rows \(|institution not linked|rejected' || true
  fi
}

if [[ "${1:-}" == "--watch" ]]; then
  echo "Watching $DOWNLOADS for $PATTERN → $HOST (Ctrl+C to stop)"
  while true; do
    ship_once || echo "$(date '+%H:%M:%S') send failed, retrying in 15 s"
    sleep 15
  done
else
  ship_once
  echo "done"
fi
