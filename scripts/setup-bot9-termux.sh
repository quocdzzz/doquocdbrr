#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# === BOT9 - Tu dong cai dat & treo 24/7 tren Termux (Android ARM64) ===
ARCHIVE="/sdcard/Download/bot9-termux.tar.gz"
BOT_DIR="$HOME/bot9"

echo "=================================================="
echo "  BOT9 - SETUP TERMUX & TREO 24/7 (ANDROID ARM64)"
echo "=================================================="

if [ ! -r "$ARCHIVE" ]; then
  echo "[!] Chua doc duoc $ARCHIVE"
  echo "    Hay chay: termux-setup-storage (bam Cho phep), roi chay lai:"
  echo "    bash /sdcard/Download/setup-bot9-termux.sh"
  exit 1
fi

echo ""
echo "== [1/6] Cap nhat goi Termux & cai MariaDB + proot-distro + tmux =="
export DEBIAN_FRONTEND=noninteractive
pkg update -y
pkg install -y mariadb proot-distro tmux tar gzip curl openssh

echo ""
echo "== [2/6] Giai nen ma nguon bot9 moi nhat vao $BOT_DIR =="
mkdir -p "$BOT_DIR"
tar -xzf "$ARCHIVE" -C "$BOT_DIR"
mkdir -p "$BOT_DIR/assets/temp" "$BOT_DIR/bin"

echo ""
echo "== [3/6] Khoi tao & cau hinh MariaDB (127.0.0.1:3306) =="
if [ ! -d "$PREFIX/var/lib/mysql/mysql" ]; then
  mariadb-install-db
fi

if ! mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1; then
  pkill -f mariadbd 2>/dev/null || true
  sleep 1
  nohup mariadbd --skip-grant-tables --skip-networking >/dev/null 2>&1 &
  for i in $(seq 1 30); do
    mariadb -e "SELECT 1" >/dev/null 2>&1 && break
    sleep 1
  done

  mariadb <<'SQL'
FLUSH PRIVILEGES;
DROP USER IF EXISTS 'root'@'127.0.0.1';
CREATE USER 'root'@'127.0.0.1' IDENTIFIED BY '';
GRANT ALL PRIVILEGES ON *.* TO 'root'@'127.0.0.1' WITH GRANT OPTION;
DROP USER IF EXISTS 'root'@'localhost';
CREATE USER 'root'@'localhost' IDENTIFIED BY '';
GRANT ALL PRIVILEGES ON *.* TO 'root'@'localhost' WITH GRANT OPTION;
CREATE DATABASE IF NOT EXISTS `zalobotsell` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
FLUSH PRIVILEGES;
SQL

  mariadb-admin shutdown >/dev/null 2>&1 || pkill -f mariadbd 2>/dev/null || true
  for i in $(seq 1 15); do
    pgrep -f mariadbd >/dev/null 2>&1 || break
    sleep 1
  done
  nohup mariadbd-safe --bind-address=127.0.0.1 --port=3306 >/dev/null 2>&1 &
  for i in $(seq 1 30); do
    mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1 && break
    sleep 1
  done
fi

mariadb --protocol=tcp -h 127.0.0.1 -P 3306 -u root -e "CREATE DATABASE IF NOT EXISTS \`zalobotsell\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
HAS_TABLES=$(mariadb --protocol=tcp -h 127.0.0.1 -P 3306 -u root -Nse "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='zalobotsell' AND table_name='admins';" 2>/dev/null || echo 0)
if [ "$HAS_TABLES" = "0" ] && [ -f "$BOT_DIR/zalobotsell.sql" ]; then
  echo "Dang nap du lieu database ban dau (zalobotsell.sql)..."
  mariadb --protocol=tcp -h 127.0.0.1 -P 3306 -u root zalobotsell < "$BOT_DIR/zalobotsell.sql"
fi
echo "MariaDB da san sang!"

echo ""
echo "== [4/6] Kiem tra moi truong Debian ARM64 (proot-distro) =="
if [ ! -d "$PREFIX/var/lib/proot-distro/installed-rootfs/debian" ]; then
  proot-distro install debian
else
  echo "Debian ARM64 da duoc cai san."
fi

echo ""
echo "== [5/6] Cai Node.js 22, ffmpeg, canvas, sharp, cloudflared & npm packages =="
cat > "$BOT_DIR/.setup-debian.sh" <<'DEBIAN_EOF'
#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates curl xz-utils ffmpeg fontconfig fonts-dejavu-core \
  libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 \
  python3 make g++ pkg-config libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev

ARCH=$(uname -m)
if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then
  NODE_ARCH="arm64"
  CF_ARCH="arm64"
else
  NODE_ARCH="armv7l"
  CF_ARCH="arm"
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | tr -d v | cut -d. -f1)" -lt 20 ]; then
  echo "Dang tai Node.js v22.14.0 ($NODE_ARCH)..."
  curl -fSL "https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-${NODE_ARCH}.tar.xz" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
  rm -f /tmp/node.tar.xz
fi
echo "Node: $(node -v) | npm: $(npm -v)"

if [ ! -x /usr/local/bin/cloudflared ]; then
  echo "Dang tai cloudflared ($CF_ARCH)..."
  curl -fSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" -o /usr/local/bin/cloudflared
  chmod +x /usr/local/bin/cloudflared
fi

mkdir -p /usr/local/share/fonts/bot9
cp /root/bot9/assets/fonts/*.ttf /usr/local/share/fonts/bot9/ 2>/dev/null || true
fc-cache -f

cd /root/bot9
echo "Dang cai cac goi npm..."
npm install --omit=dev --no-audit --no-fund
DEBIAN_EOF

proot-distro login debian --bind "$BOT_DIR:/root/bot9" -- bash /root/bot9/.setup-debian.sh
rm -f "$BOT_DIR/.setup-debian.sh"

echo ""
echo "== [6/6] Tao lenh treo bot 24/7 (~/start-bot9.sh, ~/stop-bot9.sh, ~/log-bot9.sh) =="
cat > "$HOME/start-bot9.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
set -u
BOT_DIR="$HOME/bot9"
LOG_FILE="$BOT_DIR/bot9.log"

termux-wake-lock 2>/dev/null || true
pgrep -x sshd >/dev/null 2>&1 || sshd 2>/dev/null || true

if ! mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1; then
  echo "[DB] Dang khoi dong MariaDB..."
  nohup mariadbd-safe --bind-address=127.0.0.1 --port=3306 >/dev/null 2>&1 &
  for i in $(seq 1 25); do
    mariadb-admin --protocol=tcp -h 127.0.0.1 -P 3306 -u root ping >/dev/null 2>&1 && break
    sleep 1
  done
fi

# Dung phien cu neu dang chay
tmux kill-session -t bot9 2>/dev/null || true
pkill -f "node index.js" 2>/dev/null || true
sleep 1

echo "[Bot9] Khoi dong phien treo 24/7 trong tmux (session: bot9)..."
tmux new-session -d -s bot9 "proot-distro login debian --bind \"$BOT_DIR:/root/bot9\" -- bash -c '
  export TZ=Asia/Ho_Chi_Minh
  export DB_HOST=127.0.0.1
  export DB_PORT=3306
  export DB_CONNECT_RETRIES=15
  cd /root/bot9
  while true; do
    echo \"[Bot9] Bat dau luc \$(date)\" | tee -a /root/bot9/bot9.log
    node index.js 2>&1 | tee -a /root/bot9/bot9.log
    EC=\${PIPESTATUS[0]}
    echo \"[Bot9] Thoat voi ma \$EC, tu khoi dong lai sau 3 giay...\" | tee -a /root/bot9/bot9.log
    sleep 3
  done
'"
echo "[Bot9] Da bat thanh cong! Xem log: ~/log-bot9.sh | Vao console: tmux attach -t bot9"
EOF
chmod +x "$HOME/start-bot9.sh"

cat > "$HOME/stop-bot9.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
tmux kill-session -t bot9 2>/dev/null || true
pkill -f "node index.js" 2>/dev/null || true
pkill -f "cloudflared" 2>/dev/null || true
termux-wake-unlock 2>/dev/null || true
echo "Da dung bot9."
EOF
chmod +x "$HOME/stop-bot9.sh"

cat > "$HOME/log-bot9.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
tail -n 60 -f "$HOME/bot9/bot9.log"
EOF
chmod +x "$HOME/log-bot9.sh"

# Tu dong khoi dong bot9 treo 24/7 ngay sau khi setup xong
"$HOME/start-bot9.sh"
sleep 5
echo ""
echo "=== LOG KHOI DONG BOT9 ==="
tail -n 30 "$BOT_DIR/bot9.log" 2>/dev/null || true
