// 「星途」宣传片录制工具库（改造自墨途 tools/trailer/lib.mjs，2026-11-21）。
//   起一个静态服务器提供生产构建（work/trailer/dist，现场 vite build 的快照：别的岗位中途改代码不影响录制）+ Playwright 自带 Chromium，
//   注入虚拟时钟（vt.js）与音频截取（atap.js），逐帧推进游戏、CDP 截图直接管道编码成片段。
//   const S = await launch();  S.open() → { page, cdp, context, close }
//   const R = new Rec(S, tab, outDir)：R.go(query) 打开游戏；R.clip(name) 开始片段；R.frames(n) 推进并录 n 帧；R.hold(n) 定格 n 帧；R.cut() 结束
//   输入：R.mouseTo / R.click / R.key / R.drag —— 全部走 page.mouse / page.keyboard 的真实事件，按帧对齐（无头截图不画鼠标指针）
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const WORK = path.join(ROOT, "work", "trailer");
export const DIST = path.join(WORK, "dist");
export const FPS = Number(process.env.TRAILER_FPS || 60);
// 设计分辨率 1600×900 × 1.2 = 1920×1080（界面与舞台都是原生清晰度）
export const VW = 1600, VH = 900, DPR = 1.2;

export function ffmpegPath() {
  const env = process.env.FFMPEG;
  if (env && fs.existsSync(env)) return env;
  // 墨途工具链里装过的 imageio-ffmpeg（gyan.dev essentials 9.0.2：libx264 / aac / xfade / loudnorm 都有）
  for (const dir of [path.join(ROOT, "work", "trailer", "bin"), path.join(ROOT, "..", "xianxia", "work", "video", "bin", "pydeps", "imageio_ffmpeg", "binaries")]) {
    if (!fs.existsSync(dir)) continue;
    const f = fs.readdirSync(dir).find((x) => /^ffmpeg.*\.exe$/i.test(x));
    if (f) return path.join(dir, f);
  }
  throw new Error("找不到 ffmpeg：设环境变量 FFMPEG，或确认墨途 work/video/bin/pydeps/imageio_ffmpeg/binaries 还在");
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".otf": "font/otf", ".ttf": "font/ttf", ".wav": "audio/wav" };
// 静态服务：/ → 构建产物；/__trailer/ → tools/trailer（字幕卡页）；/__fonts/ → work/fonts_src（完整字库，字幕里的字不受游戏子集限制）
function serve(dist) {
  const map = [["/__trailer/", path.join(ROOT, "tools", "trailer")], ["/__fonts/", path.join(ROOT, "work", "fonts_src")], ["/", dist]];
  const server = http.createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const [pre, dir] = map.find(([k]) => p.startsWith(k));
    let file = path.resolve(dir, "." + p.slice(pre.length - 1));
    if (!file.startsWith(dir)) {
      res.writeHead(403);
      return res.end();
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = pre === "/" ? path.join(dir, "index.html") : null;
    if (!file) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

export async function launch({ dist = DIST, headed = !!process.env.HEADED } = {}) {
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error(`没有构建产物 ${dist}：先 node tools/trailer/build_game.mjs`);
  const { server, base } = await serve(dist);
  const exe = path.join(process.env.LOCALAPPDATA, "ms-playwright", "chromium-1243", "chrome-win64", "chrome.exe");
  const browser = await chromium.launch({
    executablePath: exe,
    headless: !headed,
    // --mute-audio：不从扬声器出声，AudioContext 照常跑（音效引擎照常排程，atap.js 截日志）
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
  });
  const logs = [];
  // 每个镜头一个独立上下文（存档 / 设置互不影响）。storage：写进 localStorage 的键值（画质 high、切入全部…）
  const open = async ({ storage = {} } = {}) => {
    const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR });
    await context.addInitScript((more) => {
      if (sessionStorage.getItem("__trailerInit")) return;
      sessionStorage.setItem("__trailerInit", "1");
      localStorage.clear();
      const base = { "ts.render.quality": "high", "ts.cutin": "all" };
      for (const [k, v] of Object.entries(Object.assign(base, more))) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
    }, storage);
    await context.addInitScript({ path: path.join(ROOT, "tools", "trailer", "vt.js") });
    await context.addInitScript({ path: path.join(ROOT, "tools", "trailer", "atap.js") });
    // 拖拽 / 连点时不出现文字选区（只关选区，不改内容；墨途坑 #22）
    await context.addInitScript(() => addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "*{user-select:none!important;-webkit-user-select:none!important}"; document.head.appendChild(s); }));
    const page = await context.newPage();
    page.on("console", (m) => {
      const t = m.text();
      if (/X3595|Program Info Log/.test(t)) return;
      if (m.type() === "error" || m.type() === "warning" || /^\[(vt|atap|trailer)/.test(t)) logs.push(`[${m.type()}] ${t}`.slice(0, 400));
    });
    page.on("pageerror", (e) => logs.push("[pageerror] " + String(e.stack || e).slice(0, 600)));
    const cdp = await context.newCDPSession(page);
    return { page, cdp, context, close: () => context.close().catch(() => {}) };
  };
  return {
    server, browser, base, logs, w: VW, h: VH, dpr: DPR, open,
    async close() {
      await browser.close().catch(() => {});
      server.close();
    },
  };
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export class Rec {
  constructor(S, tab, outDir) {
    this.S = S;
    this.tab = tab;
    this.page = tab.page;
    this.cdp = tab.cdp;
    this.out = outDir;
    fs.mkdirSync(outDir, { recursive: !0 });
    this.enc = null;
    this.mouse = { x: S.w / 2, y: S.h * 0.55 };
    this.dt = 1000 / FPS; // 每帧推进的游戏时间（慢放时调小）
    this.manifest = [];
    this.marks = {};
    this.last = null; // 上一帧截图（定格用）
  }
  ev(fn, arg) {
    return this.page.evaluate(fn, arg);
  }
  async go(query) {
    await this.page.goto(this.S.base + (query ? "?" + query : ""));
    await this.page.waitForFunction(() => window.__ready === !0 || window.__fatal, null, { timeout: 180000 });
    const fatal = await this.ev(() => window.__fatal || null);
    if (fatal) throw new Error("游戏启动失败：" + fatal);
  }
  // 实时模式下等（加载、预渲染）
  async real(ms) {
    await this.ev(() => window.__vt.end());
    await this.page.waitForTimeout(ms);
  }
  async until(fn, arg, { timeout = 60000 } = {}) {
    await this.ev(() => window.__vt.end());
    await this.page.waitForFunction(fn, arg, { timeout, polling: 100 });
  }
  async begin() {
    await this.ev(() => window.__vt.begin());
  }
  // 不录地推进 n 帧（布置场景、跳过无聊段落）
  async skip(n, dt = this.dt) {
    await this.ev(([n, dt]) => window.__vt.skip(n, dt), [n, dt]);
  }
  // 逐帧推进直到条件成立（录 / 不录取决于是否在片段里）；返回是否成立
  async stepUntil(fn, arg, { max = 600, rec = !0 } = {}) {
    for (let i = 0; i < max; i++) {
      if (await this.ev(fn, arg)) return !0;
      if (rec) await this.frame();
      else await this.skip(1);
    }
    return !1;
  }
  mark(k) {
    this.marks[k] = +((this.enc ? this.enc.n : 0) / FPS).toFixed(3);
    return this.marks[k];
  }
  // ---------- 片段 ----------
  clip(name, { note = "" } = {}) {
    if (this.enc) throw new Error("上一个片段还没结束");
    this.marks = {};
    this.vts = []; // 每帧的虚拟时刻（音频日志 → 片段时间）
    if (process.env.TRAILER_PROBE) {
      fs.mkdirSync(path.join(this.out, "probe"), { recursive: !0 });
      this.enc = { probe: !0, name, n: 0, note };
      console.log(`[trailer] ▶ ${name}（探机位）`);
      return this;
    }
    const file = path.join(this.out, name + ".mp4");
    const tmp = path.join(this.out, name + ".part.mp4");
    const ff = spawn(ffmpegPath(), ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", "scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-threads", "4", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-r", String(FPS), "-movflags", "+frag_keyframe+empty_moov", tmp], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((r) => ff.on("close", r));
    this.enc = { ff, done, file, tmp, name, n: 0, note };
    console.log(`[trailer] ▶ ${name}`);
    return this;
  }
  async cut() {
    const e = this.enc;
    if (!e) return null;
    const meta = { name: e.name, frames: e.n, sec: +(e.n / FPS).toFixed(3), fps: FPS, note: e.note, marks: { ...this.marks }, vts: this.vts };
    if (e.probe) {
      this.enc = null;
      console.log(`[trailer] ■ ${e.name} 探机位 ${(e.n / FPS).toFixed(1)}s`);
      return Object.assign(meta, { probe: !0 });
    }
    e.ff.stdin.end();
    await e.done;
    let ok = !1;
    for (let i = 0; i < 8 && !ok; i++) {
      try {
        fs.renameSync(e.tmp, e.file);
        ok = !0;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    if (!ok) {
      const alt = path.join(this.out, `${e.name}.${Date.now().toString(36)}.mp4`);
      fs.renameSync(e.tmp, alt);
      e.file = alt;
    }
    this.enc = null;
    console.log(`[trailer] ■ ${e.name} ${e.n} 帧 ${(e.n / FPS).toFixed(1)}s`);
    return Object.assign(meta, { file: path.basename(e.file) });
  }
  async shot() {
    const S = this.S;
    const r = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 93, optimizeForSpeed: !0, clip: { x: 0, y: 0, width: S.w, height: S.h, scale: S.dpr } });
    return Buffer.from(r.data, "base64");
  }
  async push(buf) {
    const e = this.enc;
    if (e.probe) {
      if (e.n % Math.round(FPS * 1.5) === 0) fs.writeFileSync(path.join(this.out, "probe", `${e.name}_${(e.n / FPS).toFixed(1).padStart(5, "0")}.jpg`), buf);
    } else if (!e.ff.stdin.write(buf)) await new Promise((r) => e.ff.stdin.once("drain", r));
    e.n++;
  }
  // 推进一帧并（片段进行中时）截图
  async frame() {
    const vt = await this.ev((dt) => window.__vt.step(dt), this.dt);
    await this.loadGuard();
    if (this.enc) {
      this.vts.push(+vt.toFixed(2));
      if (this.enc.probe && this.enc.n % Math.round(FPS * 1.5) !== 0) this.enc.n++; // 探机位：只在要存静帧的那一帧截图
      else {
        this.last = await this.shot();
        await this.push(this.last);
      }
      const n = this.enc.n;
      if (n % 300 === 0) {
        const t = Date.now(), dt = this.tick ? (t - this.tick) / 300 : 0;
        this.tick = t;
        const scr = await this.ev(() => (window.__run ? window.__run.screen() : "?")).catch(() => "?");
        console.log(`[trailer]   ${this.enc.name} ${(n / FPS).toFixed(1)}s（${n} 帧${dt ? `，${dt.toFixed(0)} ms/帧` : ""}）界面 ${scr} 标记 ${Object.keys(this.marks).slice(-4).join(",")}`);
      }
    }
  }
  // 有资源在路上（换场景、首次用到的立绘 / 演员贴图）：真实时间等它到齐、图片解码完，虚拟时间不走 → 成片里不出现半载入的画面
  async loadGuard() {
    if (!this.inflight || !this.inflight.size) return;
    const t0 = Date.now();
    const live = () => { const now = Date.now(); for (const [k, t] of this.inflight) if (now - t > 2500) this.inflight.delete(k); return this.inflight.size; };
    if (!live()) return;
    while (live() && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 30));
    // 不用 page.waitForFunction（逐帧模式下页面的 setTimeout 被虚拟时钟接管，轮询会停住）：node 侧自己轮询
    for (let i = 0; i < 100; i++) {
      if (await this.ev(() => [...document.images].every((im) => im.complete)).catch(() => !0)) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    await new Promise((r) => setTimeout(r, 60));
    this.loadWaits = (this.loadWaits || 0) + 1;
  }
  async frames(n) {
    for (let i = 0; i < n; i++) await this.frame();
  }
  sec(s) {
    return this.frames(Math.round(s * FPS));
  }
  // 定格：重复上一帧 n 帧（游戏时间不走）
  async hold(n) {
    if (!this.enc) return;
    if (!this.last) this.last = await this.shot();
    for (let i = 0; i < n; i++) {
      this.vts.push(this.vts.length ? this.vts[this.vts.length - 1] : 0);
      await this.push(this.last);
    }
  }
  // 慢放：接下来 s 秒成片时间里，游戏时间按 k 倍走
  async slow(s, k) {
    const d0 = this.dt;
    this.dt = d0 * k;
    try {
      await this.sec(s);
    } finally {
      this.dt = d0;
    }
  }
  async png(file) {
    await this.page.screenshot({ path: file });
  }
  // ---------- 输入（真实事件）----------
  async key(code, hold = 2) {
    await this.page.keyboard.down(code);
    await this.frames(hold);
    await this.page.keyboard.up(code);
  }
  async moveRaw(x, y) {
    this.mouse = { x, y };
    await this.page.mouse.move(x, y);
  }
  // 鼠标在 frames 帧内缓动到 (x, y)（每帧一个 mousemove）
  async mouseTo(x, y, frames = 14) {
    const a = { ...this.mouse };
    for (let i = 1; i <= frames; i++) {
      const k = ease(i / frames);
      await this.moveRaw(a.x + (x - a.x) * k, a.y + (y - a.y) * k);
      await this.frame();
    }
  }
  async click(x, y, { move = 14, hold = 3, dwell = 4 } = {}) {
    if (x != null) await this.mouseTo(x, y, move);
    if (dwell) await this.frames(dwell);
    await this.page.mouse.down();
    await this.frames(hold);
    await this.page.mouse.up();
  }
  async boxOf(sel) {
    const b = await this.page.locator(sel).first().boundingBox();
    return b && { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
  }
  async clickSel(sel, opts = {}) {
    const p = await this.boxOf(sel);
    if (!p) throw new Error("找不到元素 " + sel);
    await this.click(p.x + (opts.dx || 0), p.y + (opts.dy || 0), opts);
  }
}

// PCM（atap.pcm 的结果）→ wav 文件
export function writeWav(file, { sr, n, data }) {
  const pcm = Buffer.from(data, "base64");
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(n, 22);
  h.writeUInt32LE(sr, 24);
  h.writeUInt32LE(sr * n * 2, 28);
  h.writeUInt16LE(n * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

// 浏览器槽位（与 twin-spire/tools/run.mjs、墨途共用 xianxia/work/.runslots，全机最多 2 个）：先占 1 号（单槽回归只用 0）
export async function acquireSlot() {
  const dir = path.resolve(ROOT, "..", "xianxia", "work", ".runslots");
  fs.mkdirSync(dir, { recursive: !0 });
  const alive = (pid) => {
    try {
      return process.kill(pid, 0), !0;
    } catch (e) {
      return e.code === "EPERM";
    }
  };
  const held = process.env.TRAILER_SLOT_PID; // hold_slot.mjs 已替本次会话占住
  if (held && [0, 1].some((i) => { try { return fs.readFileSync(path.join(dir, i + ".lock"), "utf8").trim() === held; } catch { return !1; } })) return () => {};
  let f = null, said = !1;
  const t0 = Date.now();
  while (!f) {
    for (const i of [1, 0]) {
      const g = path.join(dir, i + ".lock");
      try {
        fs.writeFileSync(g, String(process.pid), { flag: "wx" });
        f = g;
        break;
      } catch {
        try {
          const pid = Number(fs.readFileSync(g, "utf8").trim() || 0);
          if (pid && !alive(pid)) fs.rmSync(g, { force: !0 });
        } catch {}
      }
    }
    if (!f) {
      if (!said) (said = !0), console.log("[trailer] 两个浏览器槽位都被占着，排队…");
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (said) console.log(`[trailer] 排队 ${((Date.now() - t0) / 1000).toFixed(0)}s 后开始（${path.basename(f)}）`);
  const free = () => {
    try {
      if (fs.readFileSync(f, "utf8").trim() === String(process.pid)) fs.rmSync(f, { force: !0 });
    } catch {}
  };
  process.on("exit", free);
  for (const sg of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sg, () => (free(), process.exit(130)));
  return free;
}
