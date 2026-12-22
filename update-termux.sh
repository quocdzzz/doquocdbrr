#!/data/data/com.termux/files/usr/bin/bash
set -e

BOT_DIR="$HOME/bot9"
BRANCH="main"
DEFAULT_REPO="https://github.com/quocdzzz/doquocdbrr.git"

if ! command -v git >/dev/null 2>&1; then
  echo "[*] Dang cai git tren Termux..."
  pkg update -y && pkg install -y git
fi

mkdir -p "$BOT_DIR"
cd "$BOT_DIR"

if [ ! -d ".git" ]; then
  echo "[*] Dang ket noi thu muc $BOT_DIR voi GitHub: $DEFAULT_REPO"
  git init -b "$BRANCH"
  git remote add origin "$DEFAULT_REPO"
else
  CUR_REMOTE=$(git remote get-url origin 2>/dev/null || true)
  if [ -z "$CUR_REMOTE" ]; then
    git remote add origin "$DEFAULT_REPO"
  fi
fi

# Luu lai config.json va thu muc data/ (IMEI, cookie, bot con, khach thue) truoc khi dong bo
CFG_BACKUP="${TMPDIR:-/tmp}/bot9_config_backup.json"
DATA_BACKUP="${TMPDIR:-/tmp}/bot9_data_backup"
mkdir -p "$(dirname "$CFG_BACKUP")"
if [ -f "$BOT_DIR/config.json" ]; then
  cp -f "$BOT_DIR/config.json" "$CFG_BACKUP"
fi
rm -rf "$DATA_BACKUP"
if [ -d "$BOT_DIR/data" ]; then
  cp -a "$BOT_DIR/data" "$DATA_BACKUP"
fi

OLD_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  OLD_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

echo "[*] Dang tai code moi nhat tu GitHub ($BRANCH)..."
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"
chmod +x "$BOT_DIR"/*.sh "$BOT_DIR"/scripts/*.sh 2>/dev/null || true

# Khoi phuc config.json va thu muc data/ neu bi ghi de
if [ -f "$CFG_BACKUP" ]; then
  mv -f "$CFG_BACKUP" "$BOT_DIR/config.json"
fi
if [ -d "$DATA_BACKUP" ]; then
  mkdir -p "$BOT_DIR/data"
  cp -a "$DATA_BACKUP"/. "$BOT_DIR/data"/
  rm -rf "$DATA_BACKUP"
fi

# Tao lenh tat 'upbot' trong Termux de lan sau chi can go: upbot
if [ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ]; then
  cat > "$PREFIX/bin/upbot" <<'CMD_EOF'
#!/data/data/com.termux/files/usr/bin/bash
exec bash "$HOME/bot9/update-termux.sh" "$@"
CMD_EOF
  chmod +x "$PREFIX/bin/upbot"
fi

NEW_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  NEW_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

if [ "$OLD_PKG_HASH" != "$NEW_PKG_HASH" ] || [ ! -d "$BOT_DIR/node_modules" ]; then
  echo "[*] package.json thay doi hoac chua co node_modules -> dang chay npm install..."
  if [ -d "$PREFIX/var/lib/proot-distro/installed-rootfs/debian" ]; then
    proot-distro login debian --bind "$BOT_DIR:/root/bot9" -- bash -c "cd /root/bot9 && npm install --omit=dev --no-audit --no-fund"
  elif command -v npm >/dev/null 2>&1; then
    npm install --omit=dev --no-audit --no-fund
  fi
fi

echo "[*] Dang khoi dong lai bot9..."
if [ -x "$HOME/start-bot9.sh" ]; then
  "$HOME/start-bot9.sh"
elif pgrep -f "run-termux\.sh" >/dev/null 2>&1; then
  pkill -f "[n]ode.*index\.js" 2>/dev/null || true
elif [ -x "$BOT_DIR/restart_bot.sh" ]; then
  bash "$BOT_DIR/restart_bot.sh"
fi

echo "[OK] Da cap nhat code tu GitHub & khoi dong lai bot9! (Lan sau chi can go: upbot)"
