// 局域网联机 · 独立服务（生产构建用）：一条命令同时提供静态页面（dist/）与联机中继。
// 用法（工程根目录）：
//   npm run lan                      先构建再起服务（= vite build && node tools/lan_server.mjs）
//   node tools/lan_server.mjs        直接起服务（dist/ 已有构建产物）
//   参数：--port 5301（缺省）  --static <目录>（缺省 dist；--static none 只做中继）  --host 0.0.0.0（缺省）
// 主机这台电脑运行；两台电脑的浏览器都打开 http://<主机局域网 IP>:5301/ ，主机点"局域网 · 建房"，搭档用房间码加入。
// 只在局域网用：不做公网、账号；Windows 第一次运行会弹防火墙提示，选"专用网络"允许。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachLan, lanAddresses } from './lan/ws.mjs';
import { LAN_PORT } from '../src/net/consts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const port = Number(arg('--port', process.env.LAN_PORT || LAN_PORT));
const host = arg('--host', '0.0.0.0');
const st = arg('--static', 'dist');
const staticDir = st === 'none' ? null : path.resolve(ROOT, st);
if (staticDir && !fs.existsSync(path.join(staticDir, 'index.html'))) {
  console.error(`[lan] 找不到 ${staticDir}\\index.html：先运行 npm run build（或用 npm run lan 一步完成），或加 --static none 只做中继`);
  process.exit(1);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  if (lan.handleInfo(req, res)) return;
  if (!staticDir) { res.writeHead(404); res.end('lan relay only'); return; }
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); res.end(); return; }
  let file = path.resolve(staticDir, '.' + p);
  if (!file.startsWith(staticDir)) { res.writeHead(403); res.end(); return; }   // 不许跳出静态目录
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(staticDir, 'index.html');
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
  fs.createReadStream(file).pipe(res);
});
const lan = attachLan(server, { port, log: (m) => console.log(m) });
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `[lan] 端口 ${port} 被占用：换一个 --port，或关掉占用它的程序` : e); process.exit(1); });
server.listen(port, host, () => {
  const ips = lanAddresses();
  console.log(`[lan] 局域网联机服务已启动（端口 ${port}${staticDir ? '，页面 ' + path.relative(ROOT, staticDir) : '，只做中继'}）`);
  for (const x of ips) console.log(`  搭档浏览器打开：http://${x.ip}:${port}/   （${x.name}）`);
  console.log(`  本机：http://localhost:${port}/    Ctrl+C 结束`);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { lan.close(); server.close(); process.exit(0); });
