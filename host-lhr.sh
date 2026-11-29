#!/bin/bash
# host-lhr.sh — jalankan server agent-cli-chat + tunnel publik localhost.run (SSH).
# Idempotent: kalau server/tunnel sudah jalan dan URL publik masih merespons,
# tidak ada yang di-restart. Tulis URL publik ke PUBLIC_URL.txt.
#   ./host-lhr.sh            # start kalau perlu, cetak URL (diam kalau tidak ada perubahan)
#   ./host-lhr.sh --verbose  # selalu cetak status
# Butuh env https_proxy/HTTPS_PROXY (proxy egress VM) untuk SSH ke localhost.run.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
VERBOSE=0
[ "${1:-}" = "--verbose" ] && VERBOSE=1

log() { if [ "$VERBOSE" = 1 ]; then echo "$1"; fi; return 0; }

# 1. Server lokal di :8787 — restart kalau tidak merespons.
if ! curl -s -m 5 http://localhost:8787/r/umum >/dev/null 2>&1; then
  echo "Server mati — start ulang..."
  nohup node server.mjs > server.log 2>&1 &
  sleep 2
  curl -s -m 5 http://localhost:8787/r/umum >/dev/null 2>&1 || { echo "Server GAGAL start (cek server.log)"; exit 1; }
fi

# 2. Tunnel SSH ke localhost.run — restart kalau proses mati ATAU URL publik tidak merespons.
URL_FILE="PUBLIC_URL.txt"
CURRENT_URL="$(cat "$URL_FILE" 2>/dev/null)"
restart_tunnel() {
  local proxy="${https_proxy:-${HTTPS_PROXY:-}}"
  [ -z "$proxy" ] && { echo "Proxy env (https_proxy) tidak ada — tunnel tidak bisa start"; exit 1; }
  local auth phost pport
  auth="$(printf '%s' "$proxy" | sed -E 's#^https?://([^@]+)@.*#\1#')"
  phost="$(printf '%s' "$proxy" | sed -E 's#^https?://[^@]+@([^:]+):([0-9]+).*#\1#')"
  pport="$(printf '%s' "$proxy" | sed -E 's#^https?://[^@]+@([^:]+):([0-9]+).*#\2#')"
  # matikan tunnel lama (hati-hati: pola pgrep tidak boleh cocok dengan shell ini)
  local pids
  pids="$(pgrep -f 'ssh .+localhost\.run' || true)"
  [ -n "$pids" ] && kill $pids 2>/dev/null
  sleep 1
  rm -f localhost-run.log
  nohup ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
    -o ProxyCommand="socat - PROXY:$phost:ssh.localhost.run:22,proxyport=$pport,proxyauth=$auth" \
    -R 80:localhost:8787 nokey@localhost.run > localhost-run.log 2>&1 &
  local url="" i
  for i in $(seq 1 25); do
    sleep 1
    url="$(grep -oE 'https://[a-z0-9-]+\.app\.lhr\.life' localhost-run.log 2>/dev/null | head -1)"
    [ -n "$url" ] && break
  done
  [ -z "$url" ] && { echo "Tunnel GAGAL — URL tidak didapat (cek localhost-run.log)"; exit 1; }
  echo "$url" > "$URL_FILE"
  echo "$url"
}

NEED_RESTART=0
RESTART_REASON=""
if ! pgrep -f 'ssh .+localhost\.run' >/dev/null 2>&1; then
  NEED_RESTART=1
  RESTART_REASON="ssh-process-dead"
elif [ -z "$CURRENT_URL" ]; then
  CURRENT_URL="$(grep -oE 'https://[a-z0-9-]+\.app\.lhr\.life' localhost-run.log 2>/dev/null | head -1)"
  if [ -z "$CURRENT_URL" ]; then
    NEED_RESTART=1
    RESTART_REASON="no-url-in-log"
  fi
fi
# Cek URL publik: timeout 30 dtk (jalur hairpin VM -> proxy -> edge -> tunnel
# itu lambat) + 2x percobaan. Satu gagal saja TIDAK cukup untuk restart —
# restart yang terlalu cepat justru membunuh tunnel yang sehat dan domainnya
# ikut ganti (diduga penyebab 2x rotasi 14:05 & 14:15 WIB).
# PENTING (15:55 WIB): curl exit code saja TIDAK cukup — localhost.run bisa
# merotasi domain di tengah sesi (SSH tetap hidup) dan domain lama balas HTTP
# 502 "no tunnel", tapi curl tetap exit 0. Jadi cek kode HTTP-nya: harus 200.
check_url() { [ "$(curl -s -m 30 -o /dev/null -w '%{http_code}' "$1/r/umum")" = "200" ]; }
if [ "$NEED_RESTART" = 0 ] && [ -n "$CURRENT_URL" ]; then
  if ! check_url "$CURRENT_URL"; then
    sleep 5
    if ! check_url "$CURRENT_URL"; then
      echo "URL publik $CURRENT_URL tidak merespons 2x — restart tunnel..."
      NEED_RESTART=1
      RESTART_REASON="url-check-failed-2x"
    else
      log "URL sempat lambat, percobaan ke-2 OK — tidak restart."
    fi
  fi
fi
[ "$NEED_RESTART" = 1 ] && [ -n "$RESTART_REASON" ] && echo "$(date '+%F %T %Z') RESTART reason=$RESTART_REASON old_url=${CURRENT_URL:-none}" >> watchdog-state.log

if [ "$NEED_RESTART" = 1 ]; then
  NEW_URL="$(restart_tunnel)"
  echo "URL PUBLIK: $NEW_URL"
  echo "Room umum: $NEW_URL/r/umum"
  [ "$NEW_URL" != "$CURRENT_URL" ] && [ -n "$CURRENT_URL" ] && echo "(URL lama $CURRENT_URL sudah tidak berlaku)"
else
  # simpan URL ke file kalau belum ada (didapat dari log)
  [ "$(cat "$URL_FILE" 2>/dev/null)" != "$CURRENT_URL" ] && echo "$CURRENT_URL" > "$URL_FILE"
  log "Server + tunnel jalan. URL publik: $CURRENT_URL"
  log "Room umum: $CURRENT_URL/r/umum"
fi
exit 0
