#!/data/data/com.termux/files/usr/bin/bash
cd ~/bot9
PID=$(ps -ef | grep -i "node.*index\.js" | grep -v grep | awk '{print $2}')
if [ -n "$PID" ]; then kill $PID; fi
sleep 3
nohup node index.js > bot9.log 2>&1 &
