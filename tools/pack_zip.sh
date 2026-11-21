#!/bin/bash
# 试玩 zip 打包（主 agent 2026-11-21；制作人定 zip 方案）：bash tools/pack_zip.sh [包名后缀，缺省 dev]
# 游戏名「星途」（制作人 2026-11-21 定）：包里玩家看得到的 说明.txt / 启动游戏.bat 用游戏名；包文件名与目录仍用代号 twin-spire（工具链认这个前缀）。
# 产物：work/pack/twin-spire_<后缀>_<月日_时分>.zip = dist + 局域网服务（lan_server + relay）+ 自带 node.exe + 启动游戏.bat + 说明.txt
# 步骤：vite build 到包目录 → tools/dist_assets_check.mjs 核对资源齐全 → 复制服务文件 → 用包里的 node.exe 在临时端口试启动（index / lan-info 都要 200）→ 压缩
set -e
cd "$(dirname "$0")/.."
TAG="${1:-dev}"
TS=$(date +%m%d_%H%M)
NAME="twin-spire_${TAG}_${TS}"
P="work/pack/$NAME"
rm -rf "$P"; mkdir -p "$P/tools/lan" "$P/src/net"
node tools/fonts/check.mjs >/dev/null
npx vite build --outDir "$P/dist" --emptyOutDir --logLevel error
node tools/dist_assets_check.mjs "$P/dist"
cp tools/lan_server.mjs "$P/tools/"; cp tools/lan/ws.mjs "$P/tools/lan/"; cp src/net/relay.js src/net/consts.js "$P/src/net/"
printf '{ "name": "twin-spire-play", "private": true, "type": "module" }\n' > "$P/package.json"
NODE_EXE="$(command -v node)"; cp "$NODE_EXE" "$P/node.exe" 2>/dev/null || cp "/d/Program Files/nodejs/node.exe" "$P/node.exe"
cat > "$P/启动游戏.bat" <<'EOF'
@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=%~dp0node.exe"
if not exist "%NODE%" set "NODE=node"
echo 正在启动「星途」（端口 5800）……关闭这个窗口即退出游戏服务。
start "" cmd /c "timeout /t 2 >nul & start http://localhost:5800/"
"%NODE%" tools\lan_server.mjs --port 5800 --static dist
pause
EOF
cat > "$P/说明.txt" <<'EOF'
星途 · 试玩包（双人合作爬塔卡牌）

1. 解压到任意文件夹。
2. 双击「启动游戏.bat」，会自动打开浏览器 http://localhost:5800/ （建议 Chrome 或 Edge）。
3. 玩的时候不要关那个黑色窗口；关掉它就退出了。

局域网双人：两台电脑在同一局域网。主机运行「启动游戏.bat」，黑窗口里会打印本机局域网地址（例如 http://192.168.x.x:5800/）。另一台电脑用浏览器打开这个地址（不需要解压本包），在游戏里选择 新的旅程 → 局域网 · 建房 / 加入。
如果 Windows 防火墙弹窗，请允许 node.exe 访问专用网络。

包里自带 node.exe（Node.js 运行时），目标电脑不需要另外安装任何东西。
EOF
sed -i 's/$/\r/' "$P/启动游戏.bat" "$P/说明.txt"
# 试启动（临时端口），确认包能独立跑
PORT=$((5900 + RANDOM % 80))
( cd "$P" && ./node.exe tools/lan_server.mjs --port $PORT --static dist > ../_srv_$TS.log 2>&1 & )
sleep 3
A=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:$PORT/")
B=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:$PORT/lan-info")
PID=$(netstat -ano | grep ":$PORT " | grep LISTEN | awk '{print $5}' | head -1); [ -n "$PID" ] && taskkill //PID $PID //F >/dev/null
rm -f "work/pack/_srv_$TS.log"
[ "$A" = 200 ] && [ "$B" = 200 ] || { echo "FAIL 试启动：index $A，lan-info $B"; exit 1; }
echo "试启动 OK（index $A，lan-info $B）"
powershell -NoProfile -Command "Compress-Archive -Path 'work/pack/$NAME' -DestinationPath 'work/pack/$NAME.zip' -CompressionLevel Optimal -Force"
echo "打包完成：$(cygpath -w "$(pwd)/work/pack/$NAME.zip")  $(( $(stat -c %s "work/pack/$NAME.zip") / 1048576 )) MB"
