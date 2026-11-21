/* sfx.js · twin-spire 程序音效引擎（独立 ES 模块，无 import）。来源：doc/twin-spire/audio/程序音效_v1/sfx.js（试听版，多套音色）。
 *
 * 做什么：首次用户交互时创建 AudioContext，把音色库（sfx_bank.js）里的每个音效用 OfflineAudioContext 预渲染成 AudioBuffer，
 *        之后播放只是 BufferSource（不实时合成）。环境底噪预渲染成无缝循环缓冲。
 * 分包（v2，音效补完 2026-11-21）：音效 / 环境按 pack 分批懒加载：core（界面、卡牌、战斗、切入、主菜单环境）首次交互即渲染，
 *        meta（剧情、联机、星录、流派星座）紧随其后；act1…act4（每幕的机制音效 + 地图 / 战斗环境）、const（星位盘 / 合体技）在知道要用时
 *        need(pack) 才渲染（进入某幕时）。所有渲染任务（含配乐岗的 renderOffline）排在同一条优先级队列里：每个任务一个离线上下文，
 *        同时最多 4 个（懒加载包最多 3 个），任务之间用 MessageChannel 让出主线程。
 * 性能：不用 rAF、不用 ScriptProcessor / AudioWorklet、不用计时器；没有声音、没有环境、没有音乐时 1.5 秒后挂起 AudioContext（音频线程也归零）。
 *       Chrome 离线渲染会一直访问已停的节点，所以不能把几十个音效排在一条长时间线上（knowledge/音频/坑.md）。
 * 混音：音效 / 界面 / 环境 / 音乐四条总线 → 主音量 → 限幅器（DynamicsCompressor）→ 输出；渲染后按短时响度对齐增益，峰值 ≤ −1.5 dBFS；
 *       同组音效限并发、限最小间隔；重音效压低环境与音乐（ducking，两个目标各有深度；另有 hold 式闪避：剧情对话、切入演出、音乐在放）。
 * 对齐：音效定义可带 hit（缓冲里"命中那一下"的秒数）；play(name, { at }) 让 hit 落在 at 秒后（at < hit 时从缓冲中间起播），
 *       用来把声音的瞬态挂在特效 / 导演的关键帧上，而不是固定偏移。
 *
 * API（游戏里经 src/audio/index.js 调用，视图不直接 import 本文件）：
 *   init({ bank, volumes, muted, ambience, picks })  → Promise（core 包的音效全部可播时 resolve）。必须在用户手势里调用。
 *   need(pack) → Promise                              渲染某个包（已渲染 / 渲染中直接返回同一 Promise）
 *   play(name, { pitch, gain, pan, when, offset, at }) → voice | null   name = 'bt.detonate'（用选定版）或 'bt.detonate#b'（指定版）
 *   stop(voice, fade)                                 提前停掉一个声音（切入被跳过时）
 *   ambience(scene | null, { fade })                  scene = AMBIENCE 的 id（menu / map / fold / map2 / fold2 …）；没渲染的自动 need
 *   setVolume(bus, v) / getVolume(bus)                bus = 'master' | 'sfx' | 'ui' | 'amb' | 'music'，v ∈ [0, 1]
 *   setMuted(on) / setHidden(on) / setAmbienceEnabled(on)   静音 / 页面隐藏（挂起）/ 省电（关环境）
 *   musicBus() / setKeepAlive(key, on) / renderOffline({ id, len, rate, channels, build })   音乐总线（配乐岗）
 *   duck({ amb, music, hold }) / duckHold(key, { amb, music }) / duckRelease(key)   闪避（dB，负数）
 *   setVariant(id, 'a'|'b') / getVariant(id) / ensure(id, v)   A / B 版切换口（缺省 = 音色库 PICK）
 *   stats() / state() / limiterReduction() / list() / context() / allReady() / packState(pack)
 */

let BANK = null, ctx = null, master = null, limiter = null;
let SR = 0;                    // 音效的渲染采样率：预渲染在建 AudioContext 之前开始时取 48 kHz（与上下文不同时 BufferSource 自动重采样）
const buses = {};
const VOL = { master: 0.8, sfx: 1, ui: 0.8, amb: 0.7, music: 0.6 };
let theme = 'arcane', jitterOn = true;
let muted = false, hidden = false, ambOn = true;
const PICKS = new Map();       // 有 B 变体的音效用哪一版（缺省取音色库的 PICK）
const SETS = new Map();        // 音色 id → { buf: Map(key → AudioBuffer), amb: Map(scene → AudioBuffer), packs: Map, stats, ambStats, main, jobs, music: Map }
const DEFS = new Map();
const AMBS = new Map();
const groups = new Map();      // 并发组 → { last, voices }
const keep = new Set();        // 保活键（音乐在放等）：非空时不自动挂起
let ambCur = null, ambWant = null;
const ambPending = new Set();  // 已排进队列 / 渲染中的环境
let busyUntil = 0;

const LANES = 2;               // 只在首次交互之后、界面 / 卡牌还没渲好时用两条线追一下；其余一律串行（LANES_LAZY）
const LANES_LAZY = 1;          // 预渲染、懒加载包、音乐：串行，一次一个离线上下文（不和启动期的卡图 / 着色器编译、待机窗口抢 CPU）
const PRE = 1.5;               // 环境循环的预卷（等混响、滤波、起音稳定后再取循环段）
const TAIL = 0.8;              // 槽尾巴 = 混响 RT60 × 0.8（送混响 −8…−20 dB，RT60 前尾巴已在裁剪阈值以下）
const AMB_RATE = 32000;        // 环境按 32 kHz 渲染（省 1/3；底噪没有 16 kHz 以上的内容），播放时浏览器自动重采样
const AMB_SWEEP = 2;           // 环境渲染每 2 秒 suspend 一次，断开已结束的粒子节点
const CEIL = Math.pow(10, -1.5 / 20);
const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
const lin = (dB) => Math.pow(10, (dB || 0) / 20);
/** 让出主线程：MessageChannel（不是计时器；setTimeout(0) 嵌套后会被钳到 4ms，且会被待机探针算作计时器） */
const yieldQ = [];
const yieldCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
if (yieldCh) { yieldCh.port1.onmessage = () => { const r = yieldQ.shift(); if (r) r(); }; if (typeof yieldCh.port1.unref === 'function') { yieldCh.port1.unref(); yieldCh.port2.unref(); } }   // node（单测）：不让这个通道把进程挂住
const tick = () => new Promise((r) => { if (yieldCh) { yieldQ.push(r); yieldCh.port2.postMessage(0); } else setTimeout(r, 0); });

/* ===================================================================== 初始化与总线 */
/** 装音色库与选择（preload / init 共用，只做一次） */
function setup(o) {
  if (BANK) return;
  BANK = o.bank || globalThis.TsSfxBank;
  if (!BANK) throw new Error('sfx：缺少音色库（bank）');
  if (o.theme && BANK.THEMES[o.theme]) theme = o.theme;
  if (o.jitter != null) jitterOn = !!o.jitter;
  for (const d of BANK.SOUNDS) DEFS.set(d.id, d);
  for (const a of BANK.AMBIENCE) AMBS.set(a.id, a);
  for (const [id, v] of Object.entries(BANK.PICK || {})) if (!PICKS.has(id)) PICKS.set(id, v);
  if (o.picks) for (const [id, v] of Object.entries(o.picks)) { const d = DEFS.get(id); if (d && (d.variants || 1) > 1 && (v === 'a' || v === 'b')) PICKS.set(id, v); }
  if (o.ambience === false) ambOn = false;
  if (!SR) SR = ctx ? ctx.sampleRate : 48000;
}
/** 页面就绪后的空闲期预渲染（音效补完 2026-11-21，性能门槛）：OfflineAudioContext 不需要用户手势，所以 core / atk / meta / act1 / const
 *  在启动后的空闲期串行渲染（一次一个离线上下文，任务之间让出主线程），首次交互只建 AudioContext + resume，不再在交互那一刻集中渲染。 */
function preload(o = {}) {
  if (typeof OfflineAudioContext !== 'function') return Promise.resolve(null);
  setup(o);
  return prerender(theme);
}
function init(o = {}) {
  if (ctx) { if (!hidden) ctx.resume(); return prerender(theme); }
  setup(o);
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  ctx = new AC({ latencyHint: 'interactive' });
  if (!hidden) ctx.resume();
  master = ctx.createGain(); master.gain.value = muted ? 0 : VOL.master;
  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.001; limiter.release.value = 0.12;
  master.connect(limiter); limiter.connect(ctx.destination);
  for (const b of ['sfx', 'ui', 'amb', 'music']) { buses[b] = ctx.createGain(); buses[b].gain.value = VOL[b]; }
  // 闪避节点：环境 / 音乐各一个（深度各自独立）
  for (const k of ['amb', 'music']) { const g = ctx.createGain(); g.gain.value = DUCK[k].hold; buses[k].connect(g); g.connect(master); DUCK[k].node = g; }
  buses.sfx.connect(master); buses.ui.connect(master);
  if (o.volumes) for (const k of Object.keys(VOL)) if (o.volumes[k] != null) setVolume(k, o.volumes[k]);
  if (o.muted != null) setMuted(o.muted);
  if (o.ambience != null) ambOn = o.ambience !== false;
  if (ambWant) syncAmb();   // 环境可能在交互之前就渲染好了
  return prerender(theme);
}

/* ===================================================================== 渲染队列（优先级 + 车道数） */
const Q = [];
let qRunning = 0, qSeq = 0;
/** 排一个渲染任务。pri：0 = 首次点击就要（界面 / 卡牌）、1 = core 其余、2 = 懒加载包、3 = 音乐。返回任务结果的 Promise。 */
function enqueue(pri, fn) {
  return new Promise((res, rej) => {
    Q.push({ pri, fn, res, rej, seq: qSeq++ });
    Q.sort((a, b) => a.pri - b.pri || a.seq - b.seq);
    pumpQ();
  });
}
function pumpQ() {
  while (Q.length && qRunning < (ctx && Q[0].pri < 2 ? LANES : LANES_LAZY)) {
    const j = Q.shift();
    qRunning++;
    (async () => {
      await tick();                     // 每个任务的建图单独占一个宏任务
      try { j.res(await j.fn()); } catch (e) { j.rej(e); }
      finally { qRunning--; pumpQ(); if (!Q.length && !qRunning) { const w = idleWaiters.splice(0); for (const r of w) r(true); } }
    })();
  }
}
const idleWaiters = [];
/** 渲染队列空了（预渲染全部完成、没有排队的任务）时 resolve；测试在量待机前等它 */
function whenIdle() { return !Q.length && !qRunning ? Promise.resolve(true) : new Promise((r) => idleWaiters.push(r)); }

/* ===================================================================== 预渲染（分包） */
function setOf(th) {
  let S = SETS.get(th);
  if (!S) { S = { buf: new Map(), amb: new Map(), packs: new Map(), stats: [], ambStats: [], main: { total: 0, max: 0 }, segs: [], jobs: [], music: new Map(), t0: performance.now(), done: false }; SETS.set(th, S); }
  return S;
}
function prerender(th) {
  if (!BANK) return Promise.reject(new Error('sfx：先 preload() 或 init()'));
  const S = setOf(th);
  if (S.sfxReady) return S.sfxReady;
  S.sfxReady = renderPack(th, 'core');
  S.allReady = S.sfxReady.then(() => S.packs.get('core').all);
  S.allReady.then(() => { S.done = true; });
  renderPack(th, 'atk');    // 紧随其后：卡牌特效母题的音效（第一次出牌前早就渲染好了）
  renderPack(th, 'meta');   // 剧情、联机、星录、流派星座的小音效
  renderPack(th, 'act1');   // 第一幕（新开局都从这里走）与首领星位盘：首次交互时一起排进去，别等进地图那一刻（那时页面是静止的，会落进待机窗口）
  renderPack(th, 'const');
  return S.sfxReady;
}
const packOf = (d) => d.pack || 'core';
/** 渲染一个包；返回"包里的音效都能播了"的 Promise（包里的环境另记在 P.all）。 */
function renderPack(th, pack) {
  const S = setOf(th);
  let P = S.packs.get(pack);
  if (P) return P.sfx;
  const t0 = performance.now(), Th = BANK.THEMES[th], lazy = pack !== 'core';
  P = { pack, t0, ms: {}, done: false, n: 0 };
  S.packs.set(pack, P);
  const items = [];
  for (const d of BANK.SOUNDS) if (packOf(d) === pack) { const v = (d.variants || 1) > 1 ? PICKS.get(d.id) || 'a' : 'a'; items.push({ d, v, key: v === 'b' ? d.id + '#b' : d.id }); }
  // 环境关着（省电）时不渲染这个包的环境：要放的那一刻（syncAmb）再按需渲染，省掉省电模式下几秒的音频线程占用
  const ambs = ambOn ? BANK.AMBIENCE.filter((a) => packOf(a) === pack) : [];
  for (const a of ambs) ambPending.add(a.id);
  P.n = items.length + ambs.length;
  const cost = (it) => it.d.dur + Th[it.d.rev === 'hall' ? 'hall' : 'room'].rt;
  const isEarly = (it) => !lazy && (it.d.cat === 'ui' || it.d.cat === 'card');
  const early = items.filter(isEarly).sort((a, b) => cost(b) - cost(a));
  const late = items.filter((it) => !isEarly(it)).sort((a, b) => cost(b) - cost(a));
  const one = (it, pri) => enqueue(pri, () => renderOne(th, it, Th[it.d.rev === 'hall' ? 'hall' : 'room'].rt * TAIL, S)).catch((e) => console.error('[sfx] 渲染失败 ' + it.key, e));
  const pE = Promise.all(early.map((it) => one(it, 0))).then(() => { P.ms.early = Math.round(performance.now() - t0); });
  // 排队顺序：界面 / 卡牌（短、首次点击就要用）→ 环境（最长的任务，先占住几条线）→ 战斗 / 演出（长的先排）
  const pA = Promise.all(ambs.map((a) => enqueue(lazy ? 2 : 1, () => renderAmb(th, a, S)).catch((e) => console.error('[sfx] 环境渲染失败 ' + a.id, e))));
  const pL = Promise.all(late.map((it) => one(it, lazy ? 2 : 1)));
  P.sfx = Promise.all([pE, pL]).then(() => { P.ms.sfx = Math.round(performance.now() - t0); return S; });
  P.all = Promise.all([P.sfx, pA]).then(() => {
    P.ms.total = Math.round(performance.now() - t0); P.done = true;
    if (pack === 'core') { S.ms = { early: P.ms.early, sfx: P.ms.sfx, total: P.ms.total, batches: P.n }; }
    return S;
  });
  return P.sfx;
}
function need(pack) {
  if (!BANK) return Promise.resolve(null);
  const S = setOf(theme);
  if (!S.packs.has(pack)) renderPack(theme, pack);
  return S.packs.get(pack).all;
}
function packState(pack) {
  const S = SETS.get(theme), P = S && S.packs.get(pack);
  return !P ? 'none' : P.done ? 'done' : 'rendering';
}
/** 主线程同步段计时（用来证明"分片、不卡主线程"） */
function timed(S, fn, tag) {
  const t = performance.now();
  try { return fn(); } finally {
    const d = performance.now() - t; S.main.total += d; if (d > S.main.max) { S.main.max = d; S.main.maxAt = tag; }
    if (d >= 8 && S.segs.length < 300) S.segs.push({ t: Math.round(t), ms: +d.toFixed(1), tag });   // ≥ 8 ms 的同步段（带页面时间戳，和 longtask 对时用）
  }
}

function offline(len, rate, ch = 2) {
  const sr = rate || SR;
  const oac = new OfflineAudioContext({ numberOfChannels: ch, length: Math.ceil(len * sr), sampleRate: sr });
  const gcs = [];
  const host = { ctx: oac, gc: (node, t) => gcs.push([t, node]) };
  const sweep = (now) => {
    for (let i = gcs.length - 1; i >= 0; i--) if (gcs[i][0] <= now + 1e-6) { try { gcs[i][1].disconnect(); } catch (e) { /* 已断开 */ } gcs.splice(i, 1); }
  };
  const q = (t) => (Math.ceil((t * sr) / 128) * 128) / sr;
  return { oac, host, sweep, q, sr };
}

/** 单个音效渲染：干声从 128 帧后开始，长度 = 干声 + 混响尾巴 */
async function renderOne(th, it, tl, S) {
  const len = it.d.dur + tl, R = timed(S, () => offline(len + 0.01), 'oac ' + it.key), off = 128 / R.sr;
  timed(S, () => {
    const sm = R.oac.createGain(); sm.connect(R.oac.destination);
    const rv = BANK.buildReverb(R.oac, th, it.d.rev); rv.output.connect(sm);
    BANK.buildSound(R.host, { dry: sm, wet: rv.input }, it.d.id, it.v, th, off);
  }, 'build ' + it.key);
  const tr = performance.now();
  const buf = await R.oac.startRendering();
  S.jobs.push({ kind: it.key, pack: packOf(it.d), n: 1, sec: +len.toFixed(2), start: Math.round(tr - S.t0), ms: Math.round(performance.now() - tr), done: Math.round(performance.now()) });
  timed(S, () => cut(buf, { it, off, len }, S, th), 'cut');
}

/** 从渲染缓冲里切出一个音效：去掉尾部近静音、按目标短时响度对齐增益（峰值封顶 −1.5 dBFS）、末尾 10ms 淡出 */
function cut(buf, L, S, th) {
  const sr = buf.sampleRate, i0 = Math.round(L.off * sr), n = Math.min(Math.round(L.len * sr), buf.length - i0);
  const A = buf.getChannelData(0).subarray(i0, i0 + n), B = buf.getChannelData(1).subarray(i0, i0 + n);
  let pk = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(A[i]), b = Math.abs(B[i]); if (a > pk) pk = a; if (b > pk) pk = b; }
  const thr = pk * Math.pow(10, -66 / 20);
  let e = n;
  while (e > 1 && Math.abs(A[e - 1]) <= thr && Math.abs(B[e - 1]) <= thr) e--;
  e = Math.min(n, e + Math.round(0.01 * sr));
  const m = measure(A, B, e, sr);
  const d = L.it.d;
  const g = pk > 0 ? Math.min(Math.pow(10, (d.loud - m.st) / 20), CEIL / pk) : 1;
  const out = new AudioBuffer({ length: Math.max(1, e), numberOfChannels: 2, sampleRate: sr });
  const fo = Math.min(e, Math.round(0.01 * sr));
  for (const [ch, X] of [[0, A], [1, B]]) {
    const y = new Float32Array(e);
    for (let i = 0; i < e; i++) y[i] = X[i] * g;
    for (let i = 0; i < fo; i++) y[e - 1 - i] *= i / fo;
    out.copyToChannel(y, ch);
  }
  S.buf.set(L.it.key, out);
  const gd = db(g);
  const i = S.stats.findIndex((x) => x.key === L.it.key);
  const row = { key: L.it.key, label: d.label + (L.it.v === 'b' ? ' · B' : ''), cat: d.cat, pack: packOf(d), theme: th, dur: e / sr, peakDb: db(pk) + gd, rmsDb: m.rms + gd, stDb: m.st + gd, target: d.loud, gainDb: gd, silent: pk < 1e-5 };
  if (i >= 0) S.stats[i] = row; else S.stats.push(row);
}
/** 全段 RMS 与短时响度（50ms 窗、25ms 步长的最大 RMS），单位 dBFS，左右声道取平均功率 */
function measure(A, B, n, sr) {
  const w = Math.max(1, Math.round(0.05 * sr)), hop = Math.max(1, w >> 1);
  let tot = 0, best = 0;
  const pw = new Float32Array(Math.ceil(n / hop) + 1);
  for (let i = 0; i < n; i++) { const p = (A[i] * A[i] + B[i] * B[i]) * 0.5; tot += p; pw[(i / hop) | 0] += p; }
  for (let k = 0; k + 1 < pw.length; k++) { const s = (pw[k] + pw[k + 1]) / w; if (s > best) best = s; }
  return { rms: db(Math.sqrt(tot / Math.max(1, n))), st: db(Math.sqrt(best)) };
}

/** 环境：渲染 预卷 + 循环 + 交叉淡化，取循环段，尾部等功率淡入开头 → 无缝 */
async function renderAmb(th, a, S) {
  const total = PRE + a.len + a.xf;
  const R = timed(S, () => offline(total, AMB_RATE), 'oac amb ' + a.id);
  timed(S, () => {
    const sm = R.oac.createGain(); sm.connect(R.oac.destination);
    const rv = BANK.buildReverb(R.oac, th, 'hall'); rv.output.connect(sm);
    BANK.buildAmbience(R.host, { dry: sm, wet: rv.input }, a.id, th, total);
  }, 'ambBuild ' + a.id);
  for (let t = AMB_SWEEP; t < total - 0.05; t += AMB_SWEEP) { const k = R.q(t); R.oac.suspend(k).then(() => { R.sweep(k); R.oac.resume(); }); }
  const tr = performance.now();
  const buf = await R.oac.startRendering();
  S.jobs.push({ kind: 'amb.' + a.id, pack: packOf(a), n: 1, sec: total, start: Math.round(tr - S.t0), ms: Math.round(performance.now() - tr), done: Math.round(performance.now()) });
  const out = await loopify(buf, a.len, a.xf, S, 'amb ' + a.id);
  const ch = out.chans, n = out.n, sr = buf.sampleRate;
  let m = null;
  await tick();
  timed(S, () => { m = measure(ch[0], ch[1], n, sr); }, 'ambMeasure ' + a.id);
  const g = out.pk > 0 ? Math.min(Math.pow(10, (a.loud - m.rms) / 20), CEIL / out.pk) : 1;
  const ab = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
  for (let c = 0; c < 2; c++) {
    await tick();
    timed(S, () => { const y = ch[c]; for (let i = 0; i < n; i++) y[i] *= g; ab.copyToChannel(y, c); }, 'ambScale ' + a.id);
  }
  // 接缝：首尾样本跳变 ÷ 全段相邻样本差的平均值（≈ 1 说明接缝和普通相邻样本没有区别，不会咔哒）
  const seam = Math.max(Math.abs(ch[0][0] - ch[0][n - 1]), Math.abs(ch[1][0] - ch[1][n - 1])) / Math.max(1e-9, (out.dif * g) / (2 * (n - 1)));
  S.amb.set(a.id, ab);
  S.ambStats.push({ key: 'amb.' + a.id, label: a.label, pack: packOf(a), theme: th, dur: n / sr, rate: sr, peakDb: db(out.pk) + db(g), rmsDb: m.rms + db(g), stDb: m.st + db(g), target: a.loud, gainDb: db(g), seam, silent: out.pk < 1e-5 });
  if (th === theme && ambWant === a.id) syncAmb();
}
/** 取循环段并把尾部 xf 秒等功率交叉淡化进开头（每个声道一段，中间让出主线程）；返回 { chans, n, pk, dif } */
async function loopify(buf, len, xf, S, tag) {
  const sr = buf.sampleRate, p0 = Math.round(PRE * sr), n = Math.round(len * sr), f = Math.round(xf * sr);
  const chans = [];
  for (let c = 0; c < buf.numberOfChannels; c++) {
    await tick();
    timed(S, () => {
      const x = buf.getChannelData(c), y = x.slice(p0, p0 + n);
      for (let i = 0; i < f; i++) { const k = (i / f) * Math.PI * 0.5; y[i] = x[p0 + i] * Math.sin(k) + x[p0 + n + i] * Math.cos(k); }
      chans.push(y);
    }, 'loop ' + tag);
  }
  let pk = 0, dif = 0;
  for (const y of chans) {   // 峰值与相邻样本差（接缝判据），每声道一段
    await tick();
    timed(S, () => { for (let i = 0; i < n; i++) { const v = Math.abs(y[i]); if (v > pk) pk = v; if (i) dif += Math.abs(y[i] - y[i - 1]); } }, 'peak ' + tag);
  }
  return { chans, n, pk, dif };
}

/** 配乐岗的离线渲染：排进同一条队列（优先级 3），每个任务一个 OfflineAudioContext；结果按 id 缓存（cache: false 不缓存）。build(oac) 自己连到 oac.destination。 */
function renderOffline(o) {
  if (!BANK || typeof OfflineAudioContext !== 'function' || !o || typeof o.build !== 'function' || !(o.len > 0)) return Promise.resolve(null);
  const S = setOf(theme), id = String(o.id || 'job' + qSeq), keepIt = o.cache !== false;
  if (keepIt && S.music.has(id)) return S.music.get(id);
  const p = enqueue(o.pri != null ? o.pri : 3, async () => {
    const oac = new OfflineAudioContext({ numberOfChannels: o.channels || 2, length: Math.ceil(o.len * (o.rate || AMB_RATE)), sampleRate: o.rate || AMB_RATE });
    timed(S, () => o.build(oac), 'music ' + id);
    const tr = performance.now();
    const buf = await oac.startRendering();
    S.jobs.push({ kind: 'music.' + id, pack: 'music', n: 1, sec: o.len, start: Math.round(tr - S.t0), ms: Math.round(performance.now() - tr), done: Math.round(performance.now()) });
    return buf;
  }).catch((e) => { console.error('[sfx] 音乐渲染失败 ' + id, e); S.music.delete(id); return null; });
  if (keepIt) S.music.set(id, p);   // cache: false = 不留（配乐岗自己取循环段后丢掉原始缓冲，免得常驻几百 MB）
  return p;
}

/* ===================================================================== 播放 */
function keyOf(name) {
  const h = name.indexOf('#');
  if (h >= 0) return { id: name.slice(0, h), key: name };
  const v = PICKS.get(name);
  return { id: name, key: v && v !== 'a' ? name + '#' + v : name };
}
function play(name, o = {}) {
  if (!ctx || muted || hidden) return null;
  const { id, key } = keyOf(name);
  const d = DEFS.get(id), S = SETS.get(theme);
  const buf = d && S && (S.buf.get(key) || S.buf.get(id));
  if (!buf) return null;
  wake();
  let lead = Math.max(0, o.when || 0), skip = Math.max(0, o.offset || 0);
  if (o.at != null && d.hit != null) {   // 对齐：让缓冲里的 hit 秒落在 at 秒后（at < hit 时从缓冲中间起播）
    const dl = o.at - d.hit;
    if (dl >= 0) lead += dl; else skip += -dl;
  }
  const now = ctx.currentTime, base = now + 0.005 + lead;
  const gk = d.group || id;
  let G = groups.get(gk);
  if (!G) groups.set(gk, (G = { last: -1, voices: [] }));
  const when = Math.max(base, G.last + (d.gap ?? 0.03));
  if (when - base > 0.25) return null;                 // 同组积压太多：丢掉，不排长队
  G.last = when;
  G.voices = G.voices.filter((v) => v.end > when);
  while (G.voices.length >= (d.max ?? 4)) stopVoice(G.voices.shift(), when);
  let rate = o.pitch || 1, gain = o.gain ?? 1;
  if (jitterOn && d.jit) { rate *= Math.pow(2, ((Math.random() * 2 - 1) * d.jit) / 12); gain *= Math.pow(10, (Math.random() * 2 - 1) / 20); }
  const offset = Math.max(0, Math.min(buf.duration - 0.01, skip));
  const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(g);
  let tail = g;
  if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); g.connect(p); tail = p; }
  tail.connect(buses[d.bus] || buses.sfx);
  src.start(when, offset);
  const v = { name: key, src, g, when, end: when + (buf.duration - offset) / rate };
  G.voices.push(v);
  src.onended = () => {
    try { tail.disconnect(); if (tail !== g) g.disconnect(); } catch (e) { /* 已断开 */ }
    const i = G.voices.indexOf(v); if (i >= 0) G.voices.splice(i, 1);
  };
  if (d.duck || d.mduck) duck({ amb: d.duck ? d.duck[0] : 0, music: d.mduck ? d.mduck[0] : 0, hold: Math.max(d.duck ? d.duck[1] : 0, d.mduck ? d.mduck[1] : 0) }, when);
  busyUntil = Math.max(busyUntil, v.end);
  schedIdle();
  return v;
}
function stopVoice(v, t) {
  const p = v.g.gain;
  p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0, t + 0.03);
  try { v.src.stop(t + 0.035); } catch (e) { /* 已停 */ }
}
/** 提前停一个声音（fade 秒淡出） */
function stop(v, fade = 0.12) {
  if (!ctx || !v || !v.src) return;
  const t = ctx.currentTime, p = v.g.gain;
  if (v.when > t + 0.01) { try { v.src.stop(); } catch (e) { /* 已停 */ } return; }   // 还没开始：直接取消
  p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0, t + fade);
  try { v.src.stop(t + fade + 0.01); } catch (e) { /* 已停 */ }
}

/* ===================================================================== 闪避（环境 / 音乐各一个目标）
 * 一次性闪避：深度取正在生效的更深者，恢复用 0.35 s 时间常数；hold 式闪避（剧情对话、切入、音乐在放）按 key 叠加取最深，
 * 一次性闪避结束时回到 hold 深度而不是 1。 */
const DUCK = { amb: { node: null, until: 0, depth: 1, hold: 1 }, music: { node: null, until: 0, depth: 1, hold: 1 } };
const HOLDS = new Map();
function duck(o, t) {
  if (!ctx) return;
  if (t == null) t = ctx.currentTime;
  for (const k of ['amb', 'music']) {
    if (!(o[k] < 0)) continue;
    const D = DUCK[k], p = D.node.gain;
    let kk = lin(o[k]);
    if (t < D.until) kk = Math.min(kk, D.depth);
    D.depth = kk; D.until = Math.max(D.until, t + (o.hold || 0.5));
    p.cancelScheduledValues(t);
    p.setTargetAtTime(Math.min(kk, D.hold), t, 0.04);
    p.setTargetAtTime(D.hold, D.until, 0.35);
  }
}
function applyHold(k) {
  const D = DUCK[k];
  let h = 1;
  for (const v of HOLDS.values()) if (v[k] < 0) h = Math.min(h, lin(v[k]));
  if (h === D.hold) return;
  D.hold = h;
  if (!ctx || !D.node) return;
  const now = ctx.currentTime, p = D.node.gain;
  p.cancelScheduledValues(now); p.setValueAtTime(p.value, now);
  if (now < D.until) { p.setTargetAtTime(Math.min(D.depth, h), now, 0.06); p.setTargetAtTime(h, D.until, 0.35); }
  else p.setTargetAtTime(h, now, h < 1 ? 0.08 : 0.25);
}
function duckHold(key, o) { HOLDS.set(String(key), { amb: o && o.amb, music: o && o.music }); applyHold('amb'); applyHold('music'); }
function duckRelease(key) { if (HOLDS.delete(String(key))) { applyHold('amb'); applyHold('music'); } }

/* 待机归零：没有声音、没有环境、没有保活键 1.5 秒后挂起 AudioContext；挂起期间 currentTime 不走，恢复后按原排程接着播。
 * 不用 setTimeout：在音频时钟上排一个 1 样本的静音 BufferSource，它的 ended 事件里做空闲判断
 * （项目规则：静止窗口零计时器；battle_idle_perf 会数计时器）。一串声音只排一个，晚到的声音才把它往后挪。 */
let idleSrc = null, idleDue = 0, silentBuf = null;
const alive = () => !muted && (!!ambCur || keep.size > 0);   // 静音时保活键（音乐）也不拦挂起
function schedIdle() {
  if (!ctx || alive() || hidden) return;
  const due = Math.max(ctx.currentTime + 0.3, busyUntil + 1.5);
  if (idleSrc && idleDue >= due - 0.02) return;
  cancelIdle();
  if (!silentBuf) silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
  const s = ctx.createBufferSource(); s.buffer = silentBuf; s.connect(ctx.destination);
  idleSrc = s; idleDue = due;
  s.onended = () => {
    if (idleSrc !== s) return;
    idleSrc = null;
    try { s.disconnect(); } catch (e) { /* 已断开 */ }
    if (!alive() && !hidden && ctx.currentTime >= busyUntil + 1) ctx.suspend(); else schedIdle();
  };
  s.start(due);
}
function cancelIdle() {
  const s = idleSrc;
  if (!s) return;
  idleSrc = null; s.onended = null;
  try { s.stop(); s.disconnect(); } catch (e) { /* 还没开始 / 已停 */ }
}
function wake() { if (ctx && ctx.state === 'suspended' && !hidden) ctx.resume(); }
/** 在音频时钟上 sec 秒后回调一次（不用 setTimeout：静止窗口零计时器）；上下文挂起期间不走。返回取消函数。 */
function after(sec, fn) {
  if (!ctx) return null;
  if (!silentBuf) silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
  const s = ctx.createBufferSource(); s.buffer = silentBuf; s.connect(ctx.destination);
  s.onended = () => { try { s.disconnect(); } catch (e) { /* 已断开 */ } fn(); };
  s.start(ctx.currentTime + Math.max(0.05, sec));
  return () => { s.onended = null; try { s.stop(); s.disconnect(); } catch (e) { /* 已停 */ } };
}
/** 玩家长时间没有输入（index.js 判 40 s）：环境底噪淡出，没有别的声音 / 保活时随后挂起；有输入立刻淡入（与舞台"无输入 40 秒自动静帧"同一口径） */
let userIdle = false;
function setUserIdle(on) {
  on = !!on;
  if (userIdle === on) return;
  userIdle = on;
  if (!ctx) return;
  if (!on) wake();
  syncAmb(on ? 2.5 : 1.2);
  schedIdle();
}
/** 保活（音乐在放等）：key 非空期间不自动挂起；全部撤掉后照常空闲判定 */
function setKeepAlive(key, on) {
  if (on) { keep.add(String(key)); wake(); cancelIdle(); }
  else if (keep.delete(String(key))) schedIdle();
}

/* ===================================================================== 环境 */
/** 想要的场景（ambWant）与能不能放（静音 / 页面隐藏 / 省电）分开记：条件恢复后自动接回；没渲染的场景自动 need 它所在的包 */
function ambience(scene, o = {}) {
  ambWant = scene || null;
  const a = ambWant && AMBS.get(ambWant);
  if (a && ctx && packState(packOf(a)) === 'none') need(packOf(a));
  syncAmb(o.fade);
}
function syncAmb(fade) {
  if (!ctx) return;
  const scene = !muted && !hidden && ambOn && !userIdle ? ambWant : null;
  const S = SETS.get(theme), buf = scene && S && S.amb.get(scene);
  if (ambCur && ambCur.scene === scene && ambCur.buf === buf) return;
  if (ambCur && scene && !buf && ambCur.scene !== scene) { /* 新场景还没渲染好：先淡出旧的 */ }
  fade = fade ?? 1.5;
  const now = ctx.currentTime;
  if (ambCur) {
    const c = ambCur, p = c.g.gain;
    p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(0, now + fade);
    c.src.stop(now + fade + 0.05);
    c.src.onended = () => { try { c.g.disconnect(); } catch (e) { /* 已断开 */ } };
    busyUntil = Math.max(busyUntil, now + fade);
    ambCur = null;
  }
  if (!buf) {   // 不放 / 还没渲染好：渲染完成后 renderAmb 末尾自动接上；包已渲染过但环境被跳过（省电时）→ 现在按需渲染
    if (scene && S && !S.amb.has(scene) && !ambPending.has(scene) && AMBS.has(scene) && packState(packOf(AMBS.get(scene))) !== 'none') {
      ambPending.add(scene);
      const a = AMBS.get(scene);
      enqueue(1, () => renderAmb(theme, a, S)).catch((e) => console.error('[sfx] 环境渲染失败 ' + a.id, e));
    }
    schedIdle(); return;
  }
  wake();
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + fade);
  src.connect(g); g.connect(buses.amb);
  src.start(now);
  ambCur = { scene, buf, src, g };
}

/* ===================================================================== 挂起 / 静音 / 省电 */
/** 页面隐藏：环境直接停、立即挂起（音乐等保活的声音随上下文原地暂停）；回来时恢复并接回环境 */
function setHidden(on) {
  hidden = !!on;
  if (!ctx) return;
  if (hidden) {   // 看不见也听不见淡出：环境直接停、立即挂起（不挂计时器）
    syncAmb(0.02);
    if (ctx.state === 'running') ctx.suspend();
  } else {
    ctx.resume();
    syncAmb(0.8);
    schedIdle();
  }
}
/** 环境底噪开关（省电模式 = 关）：只关环境，音效照常；没有声音时 AudioContext 照样自动挂起 */
function setAmbienceEnabled(on) { ambOn = !!on; syncAmb(0.6); }
/** 静音：主音量归零、不再播放，环境停掉，AudioContext 随后自动挂起 */
function setMuted(on) {
  muted = !!on;
  if (!ctx) return;
  master.gain.setTargetAtTime(muted ? 0 : VOL.master, ctx.currentTime, 0.02);
  syncAmb(0.3);
}

/* ===================================================================== 设置与查询 */
function setVolume(bus, v) {
  v = Math.max(0, Math.min(1, +v || 0));
  VOL[bus] = v;
  if (!ctx) return;
  const node = bus === 'master' ? master : buses[bus];
  if (node && !(bus === 'master' && muted)) node.gain.setTargetAtTime(v, ctx.currentTime, 0.02);
}
const getVolume = (bus) => VOL[bus];
/** 确保某个音效的某一版已渲染（没渲染过的现渲染，优先级最高，约几十毫秒）。返回 Promise<bool>。 */
function ensure(id, v) {
  const d = DEFS.get(id) || (BANK && BANK.SOUNDS.find((s) => s.id === id));
  if (!d || !BANK) return Promise.resolve(false);
  v = v === 'b' && (d.variants || 1) > 1 ? 'b' : 'a';
  const S = setOf(theme), key = v === 'b' ? id + '#b' : id;
  if (S.buf.has(key)) return Promise.resolve(true);
  const P = BANK.THEMES[theme], rev = d.rev === 'hall' ? 'hall' : 'room';
  return enqueue(0, () => renderOne(theme, { d, v, key }, P[rev].rt * TAIL, S)).then(() => true, () => false);
}
/** 换某个音效的 A / B 版（没渲染过的那一版现渲染） */
function setVariant(id, v) {
  const d = DEFS.get(id) || (BANK && BANK.SOUNDS.find((s) => s.id === id));
  if (!d || (d.variants || 1) < 2 || (v !== 'a' && v !== 'b')) return Promise.resolve(false);
  PICKS.set(id, v);
  return ensure(id, v);
}
const getVariant = (id) => PICKS.get(id) || 'a';
const getTheme = () => theme;
const setJitter = (on) => { jitterOn = !!on; };
const getJitter = () => jitterOn;
function stats(id = theme) {
  const S = SETS.get(id);
  if (!S) return null;
  const packs = {};
  for (const [k, P] of S.packs) packs[k] = Object.assign({ done: P.done, n: P.n }, P.ms);
  return { theme: id, done: S.done, ms: Object.assign({}, S.ms || {}), packs, main: Object.assign({}, S.main), segs: S.segs.slice(), jobs: S.jobs.slice(), items: S.stats.slice(), amb: S.ambStats.slice(), queue: Q.length + qRunning };
}
const isReady = (id = theme) => !!(SETS.get(id) && SETS.get(id).buf.size);
const allReady = (id = theme) => (SETS.get(id) && SETS.get(id).allReady ? SETS.get(id).allReady : Promise.resolve(null));
const limiterReduction = () => (limiter ? limiter.reduction : 0);
const state = () => ({ ctx: ctx ? ctx.state : 'none', amb: ambCur ? ambCur.scene : null, want: ambWant, muted, hidden, ambOn, userIdle, keep: Array.from(keep), duck: { amb: DUCK.amb.hold, music: DUCK.music.hold, holds: Array.from(HOLDS.keys()) } });
const list = () => (BANK ? BANK.SOUNDS.map((d) => ({ id: d.id, label: d.label, cat: d.cat, pack: packOf(d), variants: d.variants || 1 })) : []);
const context = () => ctx;
const musicBus = () => (ctx ? buses.music : null);

export { preload, whenIdle, init, need, packState, play, stop, ambience, setVolume, getVolume, setMuted, setHidden, setAmbienceEnabled, setVariant, getVariant, ensure, getTheme, setJitter, getJitter, prerender, stats, isReady, allReady, limiterReduction, state, list, context, musicBus, setKeepAlive, renderOffline, duck, duckHold, duckRelease, after, setUserIdle };
