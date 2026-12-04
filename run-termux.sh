#!/data/data/com.termux/files/usr/bin/bash
BOT_DIR="$HOME/bot9"
(termux-wake-lock >/dev/null 2>&1 &)

start_mariadb() {
  nohup mariadbd-safe \
    --bind-address=127.0.0.1 \
    --port=3306 \
    --performance-schema=OFF \
    --innodb-buffer-pool-size=12M \
    --innodb-log-buffer-size=1M \
    --key-buffer-size=2M \
    --aria-pagecache-buffer-size=2M \
    --table-open-cache=64 \
    --max-connections=20 \
    --thread-stack=192K \
    >/dev/null 2>&1 </dev/null &
}

ensure_services() {
  pgrep -x sshd >/dev/null 2>&1 || sshd 2>/dev/null || true
  if ! mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1; then
    if ! pgrep -x mariadbd >/dev/null 2>&1; then
      echo "[DB] Dang khoi dong MariaDB (che do tiet kiem RAM)..."
      start_mariadb
    fi
    for i in $(seq 1 25); do
      mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1 && break
      sleep 1
    done
  fi
}

WATCHDOG_PID=""
start_watchdog() {
  (
    while true; do
      sleep 5
      pgrep -x sshd >/dev/null 2>&1 || sshd 2>/dev/null || true
      if ! mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1; then
        if ! pgrep -x mariadbd >/dev/null 2>&1; then
          echo "[Watchdog] MariaDB bi tat luc $(date), dang khoi dong lai..." >> "$BOT_DIR/bot9.log"
          start_mariadb
          for i in $(seq 1 20); do
            mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1 && break
            sleep 1
          done
        fi
      fi
    done
  ) &
  WATCHDOG_PID=$!
}

cleanup() {
  [ -n "$WATCHDOG_PID" ] && kill "$WATCHDOG_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

if [ -z "${TMUX:-}" ]; then
  tmux kill-session -t bot9 2>/dev/null || true
fi
pkill -f "[n]ode.*index\.js" 2>/dev/null || true

export TZ=Asia/Ho_Chi_Minh
export DB_HOST=127.0.0.1
export DB_PORT=3306
export DB_CONNECT_RETRIES=15
export DB_AUTO_RECOVER=1
cd "$BOT_DIR"

start_watchdog

while true; do
  (termux-wake-lock >/dev/null 2>&1 &)
  ensure_services
  echo "[Bot9] Khoi dong luc $(date)" >> "$BOT_DIR/bot9.log"
  if [ -f "$BOT_DIR/bot9.log" ] && [ "$(wc -l < "$BOT_DIR/bot9.log" 2>/dev/null || echo 0)" -gt 1200 ]; then
    tail -n 500 "$BOT_DIR/bot9.log" > "$BOT_DIR/bot9.log.tmp" 2>/dev/null && mv "$BOT_DIR/bot9.log.tmp" "$BOT_DIR/bot9.log" || true
  fi
  node --max-old-space-size=256 index.js 2>&1 | tee -a "$BOT_DIR/bot9.log"
  EC=${PIPESTATUS[0]}
  echo "[Bot9] Thoat voi ma $EC luc $(date)" >> "$BOT_DIR/bot9.log"
  # Thoat chu dong (^bot rs -> ma 0): khoi dong lai NGAY LAP TUC khong sleep!
  if [ "$EC" -ne 0 ]; then
    sleep 2
  fi
done
