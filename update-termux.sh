#!/data/data/com.termux/files/usr/bin/bash
set -e

BOT_DIR="$HOME/bot9"
BRANCH="main"

if ! command -v git >/dev/null 2>&1; then
  echo "[*] Dang cai git tren Termux..."
  pkg update -y && pkg install -y git
fi

cd "$BOT_DIR"

if [ ! -d ".git" ]; then
  echo "[!] Thu muc $BOT_DIR chua ket noi GitHub."
  read -r -p "Nhap link repo GitHub (vd: https://github.com/tenban/bot9.git): " REPO_URL
  if [ -z "$REPO_URL" ]; then
    echo "[!] Chua nhap link repo."
    exit 1
  fi
  git init -b "$BRANCH"
  git remote add origin "$REPO_URL"
fi

OLD_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  OLD_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

echo "[*] Dang tai code moi nhat tu GitHub..."
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"
chmod +x "$BOT_DIR"/*.sh "$BOT_DIR"/scripts/*.sh 2>/dev/null || true

NEW_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  NEW_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

if [ "$OLD_PKG_HASH" != "$NEW_PKG_HASH" ] || [ ! -d "$BOT_DIR/node_modules" ]; then
  echo "[*] package.json thay doi -> dang chay npm install..."
  if [ -d "$PREFIX/var/lib/proot-distro/installed-rootfs/debian" ]; then
    proot-distro login debian --bind "$BOT_DIR:/root/bot9" -- bash -c "cd /root/bot9 && npm install --omit=dev --no-audit --no-fund"
  elif command -v npm >/dev/null 2>&1; then
    npm install --omit=dev --no-audit --no-fund
  fi
fi

echo "[*] Dang khoi dong lai bot9..."
if [ -x "$HOME/start-bot9.sh" ]; then
  "$HOME/start-bot9.sh"
elif [ -x "$BOT_DIR/restart_bot.sh" ]; then
  bash "$BOT_DIR/restart_bot.sh"
fi

echo "[OK] Da cap nhat code tu GitHub & khoi dong lai bot9!"
