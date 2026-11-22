// 「星途」宣传片构建（改造自墨途 tools/trailer/build.mjs）：剪辑表 → 时间线 → 字幕 / 字卡 / 标题 / 落版（游戏配色、完整字库）→ 游戏声音回放混音 → 合成成片 → 联系表。
// 用法：
//   node tools/trailer/build.mjs                 用 work/trailer/clips 里的片段出片（录制另跑 record.mjs）
//   node tools/trailer/build.mjs --subs          只做字幕规则检查（秒出）
//   node tools/trailer/build.mjs --plan          导出离线剪辑时间线与声音清单，用于 mix.py、finish.py
//   node tools/trailer/build.mjs --reuse         叠加层 PNG / mov 已有就不重渲（只改了剪辑点、配乐时）
//   node tools/trailer/build.mjs --edit=xingtu   剪辑表 edit_<名>.mjs（缺省 xingtu）
// 产物：E.out（成片）、work/trailer/build/<名>/{timeline.json, mix.json, filter.txt, ov/*}、联系表 <成片名>_联系表.png（和成片同目录）
// 资源：叠加层渲染开一个浏览器（占槽位，约 1–2 分钟）；ffmpeg 一律 -threads 4 -filter_complex_threads 4。
import fs from "node:fs";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { ROOT, WORK, FPS, ffmpegPath, launch, acquireSlot } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (k) => { const a = args.find((x) => x === "--" + k || x.startsWith("--" + k + "=")); return a ? (a.includes("=") ? a.split("=")[1] : !0) : null; };
const { FULL, SUB_RULE } = await import(`./edit_${opt("edit") || "xingtu"}.mjs`);
const CLIPS = path.join(WORK, "clips");
const FF = ffmpegPath();
const PY = process.env.PYTHON || "python";
const log = (...a) => console.log("[build]", ...a);
const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: "utf8", maxBuffer: 1 << 28, ...o });
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} 失败（${r.status}）：\n${(r.stderr || "").slice(-3000)}\n${(r.stdout || "").slice(-1500)}`);
  return r.stdout;
};
const probeDur = (f) => { const m = spawnSync(FF, ["-hide_banner", "-i", f], { encoding: "utf8" }).stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };
const clipCache = {};
function clipInfo(name) {
  if (clipCache[name]) return clipCache[name];
  const j = path.join(CLIPS, name + ".json");
  if (!fs.existsSync(j)) throw new Error("缺少片段 " + name + "（先录制）");
  return (clipCache[name] = JSON.parse(fs.readFileSync(j, "utf8")));
}

// ---------- 时间线 ----------
function timeline(E) {
  let t = 0;
  const segs = E.segs.map((s) => {
    const c = clipInfo(s.clip);
    const mk = (k) => { if (k === 0 || k == null) return 0; if (typeof k === "number") return k; const v = c.marks[k]; if (v == null) { console.warn(`[build] ⚠ ${s.clip} 没有标记 ${k}，按 0 处理`); return 0; } return v; };
    const base = mk(s.at);
    let a = base + (s.from || 0);
    let b = s.to != null ? base + s.to : mk(s.toAt) + (s.toOff || 0);
    a = Math.max(0, a);
    if (b > c.sec - 1 / FPS) { console.warn(`[build] ⚠ ${s.key}：素材不够长（要到 ${b.toFixed(2)}s，片段 ${c.sec}s），自动缩短`); b = c.sec - 1 / FPS; }
    const dur = Math.round((b - a) * FPS) / FPS;
    if (dur <= 0) throw new Error(`段 ${s.key} 时长 ≤ 0（${a.toFixed(2)}–${b.toFixed(2)}）`);
    const o = { ...s, file: path.join(CLIPS, c.file), in: +a.toFixed(4), dur, start: +t.toFixed(4), marks: c.marks };
    t += dur;
    return o;
  });
  const endStart = t;
  const total = t + (E.end ? E.end.freeze : 0);
  const segAt = (key) => (key === "@end" ? { start: endStart, in: 0, dur: E.end ? E.end.freeze : 0, marks: {} } : segs.find((s) => s.key === key) || (() => { throw new Error("剪辑表里没有段 " + key); })());
  const markT = (key, mark, off = 0) => { const s = segAt(key); const m = mark ? s.marks[mark] : s.in; return s.start + ((m ?? s.in) - s.in) + off; };
  return { segs, endStart, total, segAt, markT };
}

// ---------- 字幕排期（规则：max(2.5, 1 + 字数 × 0.25)，间隔 ≥ 0.3，≤ 2 行 × 16 字，不与字卡同屏，不拖过关键镜头）----------
const subLen = (t) => [...t.replace(/\//g, "")].filter((c) => !/\s/.test(c)).length;
function planSubs(E, T) {
  const R = SUB_RULE;
  const cards = (E.cards || []).map((c) => ({ t: T.segAt(c.seg).start + c.off, dur: Math.max(R.cardMin, c.dur) }));
  const keyStarts = [...cards.map((c) => c.t), T.endStart, ...(E.keyCuts || []).map((k) => T.segAt(k).start)].sort((a, b) => a - b);
  let prevEnd = -9, bad = 0;
  const out = (E.subs || []).map((v, i) => {
    const lines = v.text.split("/");
    if (lines.length > R.maxLines || lines.some((l) => [...l].length > R.maxLine)) (bad++, console.warn(`[build] ⚠ 字幕 ${i + 1} 超出版式（≤${R.maxLines} 行、每行 ≤${R.maxLine} 字）：${v.text}`));
    const dur = Math.max(R.min, R.base + subLen(v.text) * R.perChar);
    let t = T.segAt(v.seg).start + v.off;
    if (t < prevEnd + R.gap) (bad++, console.warn(`[build] ⚠ 字幕 ${i + 1} 与上一条间隔不足，顺延 ${(prevEnd + R.gap - t).toFixed(2)}s`), (t = prevEnd + R.gap));
    for (const c of cards) if (t < c.t + c.dur && t + dur > c.t) (bad++, console.warn(`[build] ⚠ 字幕 ${i + 1}「${v.text}」与字卡（${c.t.toFixed(1)}s）同屏`));
    const next = keyStarts.find((k) => k > t + 0.01);
    if (next != null && t + dur > next + 0.01) (bad++, console.warn(`[build] ⚠ 字幕 ${i + 1}「${v.text}」拖过关键镜头（${next.toFixed(1)}s）${(t + dur - next).toFixed(2)}s`));
    prevEnd = t + dur;
    return { ...v, t: +t.toFixed(3), dur: +dur.toFixed(3) };
  });
  return { subs: out, bad };
}

// ---------- 正式 Logo（落版用）：从游戏源码现导 SVG，Logo 改了重新出片就跟上 ----------
{
  const m = await import("../../src/menu/title_logo.js");
  const v = m.LOGO_DEFAULT || "b", L = m.logoSVG(v, { px: 320, id: "tl" });
  const xmlns = (x) => x.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  fs.writeFileSync(path.join(ROOT, "tools", "trailer", "logo_b.svg"), xmlns(L.svg));
  fs.writeFileSync(path.join(ROOT, "tools", "trailer", "strand.svg"), xmlns(m.strandSVG(Math.round(L.w * 0.9))));
}
// ---------- 叠加层（浏览器里渲染，透明底）----------
async function overlays(items, reuse) {
  const todo = items.filter((o) => !(reuse && fs.existsSync(o.file)));
  if (!todo.length) return;
  const free = await acquireSlot();
  const S = await launch();
  const tab = await S.open({});
  const page = tab.page;
  await page.goto(S.base + "__trailer/overlay.html");
  await page.waitForFunction(() => typeof window.__show === "function");
  await page.evaluate(() => window.__logoReady);
  await tab.cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const o of todo) {
    fs.mkdirSync(path.dirname(o.file), { recursive: !0 });
    await page.evaluate(() => window.__vt.end());
    await page.evaluate((o) => window.__show(o), o);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(80);
    if (o.static) {
      await page.screenshot({ path: o.file, omitBackground: o.kind !== "paper", scale: "device" });
      continue;
    }
    // 动画：逐帧推进虚拟时钟 → PNG 序列 → 带透明的 mov（png 编码）
    await page.evaluate(() => (window.__vt.begin(), window.__vt.restartAnims()));
    const ff = spawn(FF, ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-", "-c:v", "png", "-pix_fmt", "rgba", "-threads", "4", o.file], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((r) => ff.on("close", r));
    const n = Math.round(o.dur * FPS);
    for (let i = 0; i < n; i++) {
      await page.evaluate((dt) => window.__vt.step(dt), 1000 / FPS);
      const buf = await page.screenshot({ omitBackground: !0, scale: "device" });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    }
    ff.stdin.end();
    await done;
  }
  await S.close();
  free();
}

// ---------- 声音：录制时截下的游戏音频 → 成片时间线 ----------
function vtToClip(c, t) {
  const v = c.vts;
  if (!v || !v.length) return null;
  if (t < v[0] - 1) return null;
  let lo = 0, hi = v.length - 1;
  if (t >= v[hi]) return hi / FPS + (t - v[hi]) / 1000;
  while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < t) lo = m + 1; else hi = m; }
  return Math.max(0, lo / FPS);
}
// 片段里某首配乐的循环缓冲：循环长度 = 乐谱长度（music_bank.scoreOf(id).L，环境底噪的循环长度对不上）的循环源，优先音乐引擎日志 'play' 时刻 ±250 ms 起播的
const { scoreOf } = await import("../../src/audio/music_bank.js");
function musicFile(clip, id, layer = 0) {
  const c = clipInfo(clip), A = c.audio || {};
  const L = scoreOf(id) ? scoreOf(id).L : null;
  let cand = (A.log || []).filter((e) => e.loop && (L == null || Math.abs(e.sec - L) < 0.06));
  const plays = (A.music || []).filter((m) => m.id === id && m.what === "play");
  const near = cand.filter((e) => plays.some((m) => Math.abs(m.t - e.t) < 250));
  if (near.length) cand = near;
  if (!cand.length) return null;
  const t0 = cand[0].t, same = cand.filter((e) => Math.abs(e.t - t0) < 5);
  const e = same[Math.min(layer, same.length - 1)];
  return { file: path.join(WORK, A.dir, `b${e.buf}.wav`), sec: e.sec, g: e.g };
}
function audioSpec(E, T) {
  const sfx = [];
  const musicIds = new Set();
  for (const s of T.segs) {
    if (s.mute) continue;
    const c = clipInfo(s.clip), A = c.audio || {};
    for (const e of A.log || []) {
      if (e.loop) continue;
      const ct = vtToClip(c, e.t);
      if (ct == null || ct < s.in - 0.03 || ct >= s.in + s.dur) continue;
      const t = s.start + (ct - s.in);
      const segEnd = s.start + s.dur;
      sfx.push({ file: path.join(WORK, A.dir, `b${e.buf}.wav`), t: +t.toFixed(4), gain: +(e.g * (E.sfxGain ?? 1) * (s.sfxGain ?? 1)).toFixed(4), pan: e.pan || 0, rate: e.rate || 1, off: e.off || 0, maxLen: +(segEnd - t + (s.tail ?? 0.5)).toFixed(3), fadeOut: 0.25 });
    }
  }
  for (const x of E.sfxExtra || []) sfx.push({ ...x, t: T.markT(x.seg, x.at, x.off || 0) });
  const music = [];
  for (const m of E.music || []) {
    const f = musicFile(m.clip, m.id, m.layer || 0);
    if (!f) { console.warn(`[build] ⚠ 片段 ${m.clip} 里没找到配乐 ${m.id}`); continue; }
    musicIds.add(m.id);
    const t0 = typeof m.from === "number" ? m.from : Array.isArray(m.from) ? T.markT(m.from[0], m.from[1], m.from[2] || 0) : T.segAt(m.from).start + (m.fromOff || 0);
    const t1 = m.to === "@total" ? T.total : typeof m.to === "number" ? m.to : Array.isArray(m.to) ? T.markT(m.to[0], m.to[1], m.to[2] || 0) : T.segAt(m.to).start + (m.toOff || 0);
    music.push({ file: f.file, t: +t0.toFixed(3), len: +(t1 - t0).toFixed(3), fadeIn: m.fadeIn ?? 0.4, fadeOut: m.fadeOut ?? 0.6, gain: m.gain ?? 0.5, off: m.off || 0 });
  }
  return { sr: 48000, dur: +T.total.toFixed(3), music, sfx };
}

// ---------- 合成 ----------
async function build(E) {
  const B = path.join(WORK, "build", E.name);
  fs.mkdirSync(B, { recursive: !0 });
  const T = timeline(E);
  log(E.name, `共 ${T.segs.length} 段，成片 ${T.total.toFixed(2)} 秒`);
  const { subs: subsT, bad } = planSubs(E, T);
  if (opt("subs")) { for (const v of subsT) log(`字幕 ${v.t.toFixed(2)}s +${v.dur.toFixed(2)} ${v.text}`); return null; }
  if (bad && !opt("force")) throw new Error(`字幕有 ${bad} 处违规（见上方 ⚠），改剪辑表或加 --force`);

  const ovDir = path.join(B, "ov");
  const subs = subsT.map((v, i) => ({ kind: "sub", static: !0, text: v.text, t: v.t, dur: v.dur, file: path.join(ovDir, `sub_${i}.png`) }));
  const cards = (E.cards || []).map((c, i) => {
    const dur = Math.max(SUB_RULE.cardMin, c.dur);
    return { kind: c.kind || "card", ...c, dur, t: T.segAt(c.seg).start + c.off, out: dur - 0.45, file: path.join(ovDir, `card_${i}_${(c.kind || "card")}.mov`) };
  });
  const endO = E.end ? [{ kind: "end", ...E.end, t: T.endStart, dur: E.end.freeze, file: path.join(ovDir, "end.mov") }] : [];
  if (opt("plan")) {
    const spec = audioSpec(E, T);
    const mixFile = path.join(B, "mix.json");
    fs.writeFileSync(mixFile, JSON.stringify(spec, null, 2));
    const segs = T.segs.map(({ marks, ...cut }) => cut);
    fs.writeFileSync(path.join(B, "timeline.json"), JSON.stringify({
      name: E.name, out: E.out, total: T.total, fps: FPS, segs, subs: subsT, cards,
      end: endO[0], music: spec.music.length, sfx: spec.sfx.length,
    }, null, 2));
    return null;
  }
  const frameO = [{ kind: "paper", static: !0, file: path.join(ovDir, "paper.png") }, { kind: "border", static: !0, file: path.join(ovDir, "border.png") }];
  const OV = [...cards, ...subs, ...endO];
  await overlays([...frameO, ...OV], !!opt("reuse"));

  // 声音
  const spec = audioSpec(E, T);
  fs.writeFileSync(path.join(B, "mix.json"), JSON.stringify(spec, null, 1));
  const mixWav = path.join(B, "mix.wav");
  log(run(PY, [path.join(ROOT, "tools", "trailer", "mix.py"), path.join(B, "mix.json"), mixWav]).trim());

  // 画面
  const a = [], fc = [];
  let ii = 0;
  T.segs.forEach((s, i) => {
    const last = i === T.segs.length - 1 && E.end;
    a.push("-ss", String(s.in), "-t", String(s.dur), "-i", s.file);
    let f = `[${ii}:v]setpts=PTS-STARTPTS,fps=${FPS}`;
    // 取景：crop = [x, y, w, h]（1920×1080 坐标）；zoom = [起, 止] 缓推（按段内时间线性）
    if (s.crop) f += `,crop=${s.crop[2]}:${s.crop[3]}:${s.crop[0]}:${s.crop[1]}`;
    if (s.zoom) {
      const [z0, z1] = s.zoom;
      f += `,scale=w='trunc(1920*(${z0}+(${z1}-${z0})*t/${s.dur})/2)*2':h=-2:eval=frame:flags=bicubic,crop=1920:1080:(iw-1920)/2:(ih-1080)/2`;
    } else f += ",scale=1920:1080:flags=bicubic";
    f += `,setsar=1,format=yuv420p${last ? `,tpad=stop_mode=clone:stop_duration=${E.end.freeze}` : ""}`;
    if (s.fadeIn) f += `,fade=t=in:st=0:d=${s.fadeIn}`;
    if (s.flashOut) f += `,fade=t=out:st=${(s.dur - s.flashOut).toFixed(3)}:d=${s.flashOut}:color=white`;
    if (s.fadeOutBlack) f += `,fade=t=out:st=${(s.dur - s.fadeOutBlack).toFixed(3)}:d=${s.fadeOutBlack}`;
    fc.push(f + `[s${i}]`);
    ii++;
  });
  fc.push(`${T.segs.map((_, i) => `[s${i}]`).join("")}concat=n=${T.segs.length}:v=1:a=0[cat]`);
  let idx = ii;
  a.push("-loop", "1", "-framerate", String(FPS), "-t", T.total.toFixed(3), "-i", frameO[0].file);
  a.push("-loop", "1", "-framerate", String(FPS), "-t", T.total.toFixed(3), "-i", frameO[1].file);
  fc.push(`[cat]scale=1728:972:flags=lanczos[game]`);
  fc.push(`[${idx}:v]format=yuv420p[paper]`);
  fc.push(`[paper][game]overlay=96:16:shortest=1[pg]`);
  fc.push(`[${idx + 1}:v]format=rgba[bd]`);
  fc.push(`[pg][bd]overlay=0:0:shortest=1,fade=t=in:st=0:d=${E.fadeIn || 0.4},fade=t=out:st=${(T.total - 0.6).toFixed(3)}:d=0.6[v0]`);
  idx += 2;
  let cur = "v0";
  OV.forEach((o, j) => {
    if (o.static) {
      a.push("-loop", "1", "-framerate", String(FPS), "-t", o.dur.toFixed(3), "-i", o.file);
      fc.push(`[${idx}:v]format=rgba,fade=t=in:st=0:d=0.2:alpha=1,fade=t=out:st=${(o.dur - 0.25).toFixed(3)}:d=0.25:alpha=1,setpts=PTS-STARTPTS+${o.t.toFixed(3)}/TB[o${j}]`);
    } else {
      a.push("-i", o.file);
      fc.push(`[${idx}:v]format=rgba,setpts=PTS-STARTPTS+${o.t.toFixed(3)}/TB[o${j}]`);
    }
    fc.push(`[${cur}][o${j}]overlay=0:0:eof_action=pass:enable='between(t,${o.t.toFixed(3)},${(o.t + o.dur).toFixed(3)})'[c${j}]`);
    cur = `c${j}`;
    idx++;
  });
  a.push("-i", mixWav);
  fc.push(`[${idx}:a]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[aout]`);
  fc.push(`[${cur}]format=yuv420p[vout]`);
  const fcFile = path.join(B, "filter.txt");
  fs.writeFileSync(fcFile, fc.join(";\n"));
  const outFile = E.out;
  fs.mkdirSync(path.dirname(outFile), { recursive: !0 });
  const tmp = path.join(B, "out.mp4");
  const t0 = Date.now();
  run(FF, ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4", "-filter_complex_threads", "4", ...a, "-/filter_complex", fcFile, "-map", "[vout]", "-map", "[aout]", "-t", T.total.toFixed(3), "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-threads", "4", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-r", String(FPS), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", tmp]);
  fs.copyFileSync(tmp, outFile);
  log("✓", outFile, probeDur(outFile).toFixed(2) + "s", `合成 ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  const tl = {
    name: E.name, total: +T.total.toFixed(2), fps: FPS,
    segs: T.segs.map((s) => ({ key: s.key, clip: s.clip, in: s.in, dur: s.dur, start: s.start, note: s.note || "" })),
    end: E.end ? { start: +T.endStart.toFixed(2), dur: E.end.freeze } : null,
    subs: subsT.map((v) => ({ t: v.t, dur: v.dur, text: v.text })),
    cards: cards.map((c) => ({ t: +c.t.toFixed(2), dur: c.dur, kind: c.kind, text: (c.html || c.text || c.title || "").replace(/<[^>]+>/g, "") })),
    music: spec.music.map((m) => ({ t: m.t, len: m.len, file: path.basename(path.dirname(m.file)) + "/" + path.basename(m.file) })), sfx: spec.sfx.length,
  };
  fs.writeFileSync(path.join(B, "timeline.json"), JSON.stringify(tl, null, 2));
  return { outFile, tl };
}

// ---------- 联系表 ----------
function contactSheet(file, out, step = 3, cols = 6) {
  const dur = probeDur(file);
  const n = Math.floor(dur / step), rows = Math.ceil(n / cols);
  run(FF, ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4", "-i", file, "-vf", `fps=1/${step},scale=400:-1,drawtext=text='%{pts\\:hms}':x=8:y=8:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=4,pad=iw+8:ih+8:4:4:color=0x141832,tile=${cols}x${rows}:color=0x141832`, "-frames:v", "1", out]);
  log("✓ 联系表", out);
}

const o = await build(FULL);
if (o) {
  contactSheet(o.outFile, o.outFile.replace(/\.mp4$/, "_联系表.png"));
  console.log(`\n== ${o.tl.name}（${o.tl.total}s）==`);
  for (const s of o.tl.segs) console.log(`${s.start.toFixed(1).padStart(5)}s  ${s.key.padEnd(10)} ${s.dur.toFixed(2)}s  ${s.note}`);
  for (const v of o.tl.subs) console.log(`  字幕 ${v.t.toFixed(1)}s +${v.dur.toFixed(1)}  ${v.text}`);
  for (const c of o.tl.cards) console.log(`  ${c.kind} ${c.t.toFixed(1)}s +${c.dur.toFixed(1)}  ${c.text}`);
}
