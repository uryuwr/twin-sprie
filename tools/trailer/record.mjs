// 「星途」宣传片录制：逐镜头开一个独立上下文，布置场景 → 真鼠标 / 键盘操作 → 虚拟时钟逐帧截图编码成片段。
// 用法：node tools/trailer/record.mjs [镜头名 ...]（不带参数 = 全部镜头）；TRAILER_PROBE=1 = 探机位（不编码，每 1.5 秒一张静帧）
// 先构建：node tools/trailer/build_game.mjs（录的是 work/trailer/dist 这份快照）
// 输出：work/trailer/clips/<镜头>.mp4 + <镜头>.json（帧数、标记、每帧虚拟时刻、音频日志）+ work/trailer/audio/<镜头>/b<id>.wav（游戏实际播放的音频缓冲）
import fs from "node:fs";
import path from "node:path";
import { launch, Rec, WORK, FPS, acquireSlot, writeWav } from "./lib.mjs";

const { SHOTS } = await import(`./shots_${process.env.TRAILER_TABLE || "xingtu"}.mjs`);
const CLIPS = process.env.TRAILER_CLIPS ? path.resolve(process.env.TRAILER_CLIPS) : path.join(WORK, "clips");
const AUD = path.join(WORK, "audio");
fs.mkdirSync(CLIPS, { recursive: !0 });
const only = process.argv.slice(2);
const list = SHOTS.filter((s) => !only.length || only.includes(s.name));
if (!list.length) {
  console.log("可选镜头：", SHOTS.map((s) => s.name).join(" "));
  process.exit(1);
}
const free = await acquireSlot();
const S = await launch();
let failed = 0;
for (const shot of list) {
  const t0 = Date.now();
  for (let attempt = 1; attempt <= (shot.retries || 2); attempt++) {
    const tab = await S.open(shot.open || {});
    // 网络在途请求计数（换场景时等资源到齐再截图：虚拟时间不走，真实时间等加载）
    // 只算 http 请求（data: / blob: 没有 loadingFinished）；超过 2.5 秒没结束的不再等（长连接 / 被取消的）
    const inflight = new Map();
    await tab.cdp.send("Network.enable");
    tab.cdp.on("Network.requestWillBeSent", (e) => { if (/^https?:/.test(e.request.url)) inflight.set(e.requestId, Date.now()); });
    for (const ev of ["Network.loadingFinished", "Network.loadingFailed", "Network.requestServedFromCache"]) tab.cdp.on(ev, (e) => inflight.delete(e.requestId));
    const R = new Rec(S, tab, CLIPS);
    R.inflight = inflight;
    const metas = [];
    const cut0 = R.cut.bind(R);
    // 每段结束：取走这段的音频日志、导出新出现的音频缓冲
    R.cut = async () => {
      const m = await cut0();
      if (!m) return m;
      const alog = await R.ev(() => window.__atap.take());
      const dir = path.join(AUD, shot.name);
      fs.mkdirSync(dir, { recursive: !0 });
      for (const id of [...new Set(alog.map((e) => e.buf))]) {
        const f = path.join(dir, `b${id}.wav`);
        if (fs.existsSync(f) && R.__dumped && R.__dumped.has(id)) continue;
        const p = await R.ev((id) => window.__atap.pcm(id), id);
        if (p) writeWav(f, p);
        (R.__dumped = R.__dumped || new Set()).add(id);
      }
      m.audio = { dir: path.relative(WORK, dir).replace(/\\/g, "/"), log: alog, music: await R.ev(() => (window.__music ? window.__music.log() : [])).catch(() => []) };
      if (!m.probe) fs.writeFileSync(path.join(CLIPS, m.name + ".json"), JSON.stringify({ ...m, recordedAt: new Date().toISOString() }, null, 1));
      metas.push(m);
      return m;
    };
    try {
      let timer;
      await Promise.race([shot.run(R), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error("镜头超时")), (shot.timeout || 900) * 1000)))]);
      clearTimeout(timer);
      if (R.enc) await R.cut();
      const errs = await R.ev(() => window.__errors || []).catch(() => []);
      if (errs.length) console.log(`[trailer] ${shot.name} 页面报错：`, JSON.stringify(errs).slice(0, 1200));
      console.log(`[trailer] ✓ ${shot.name}（${((Date.now() - t0) / 1000).toFixed(0)}s）片段：${metas.map((m) => `${m.name} ${m.sec}s 标记 ${Object.keys(m.marks).join(",")}`).join(" | ")}`);
      await tab.close();
      break;
    } catch (e) {
      console.log(`[trailer] ✗ ${shot.name} 第 ${attempt} 次失败：`, e.stack || e);
      try {
        await R.ev(() => window.__vt && window.__vt.end());
        await R.png(path.join(CLIPS, shot.name + "_fail.png"));
      } catch {}
      if (R.enc && R.enc.probe) R.enc = null;
      if (R.enc) (R.enc.ff.stdin.end(), await R.enc.done, (R.enc = null));
      await tab.close();
      if (attempt === (shot.retries || 2)) failed++;
    }
  }
}
if (S.logs.length) console.log([...new Set(S.logs)].slice(0, 40).join("\n"));
await S.close();
free();
process.exit(failed ? 1 : 0);
