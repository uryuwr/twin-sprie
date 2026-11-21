/* music.js · 配乐引擎（局外成长 / 进阶 / 配乐岗 2026-11-21）。只经 ./index.js 的公开接口拿 AudioContext、音乐总线、离线渲染队列。
 *
 * 做什么：曲目（./music_bank.js）在用到时才离线预渲染（音效引擎的同一条队列，renderOffline），取循环段、按响度对齐，
 *        存成 AudioBuffer；播放 = AudioBufferSourceNode loop（音频线程循环，主线程零占用）。战斗 / 首领战有两层（底层 + 局势层），
 *        两个缓冲等长、同一时刻起播，局势层只改增益（setTargetAtTime，状态变了才写一次）。胜负短乐句一次性播放，期间循环停掉。
 * 性能：不用 rAF / 计时器；后处理（取段、测量、缩放）按块做，每块之间用 MessageChannel 让出主线程（坑 #9：静止窗口零计时器）；
 *       渲染一次一首（串行队列；play 要的插队）：几首同时渲染时主线程的建音符 / 后处理会叠在一起；什么时候排由 music_director 定（静止画面不开渲染）；
 *       只留最近 KEEP 首处理好的循环（LRU；主菜单曲和短乐句常驻）；省电模式停音乐（onState.powerSave），页面隐藏由引擎挂起整个 AudioContext。
 * 对外：createMusicEngine(audio) → { play(id, {fade, noRender}), stop(fade), stinger(id), prefetch(id, {urgent}), setIntensity(0|1), setBlocked(on), state(), stats(), log() }。 */
import * as bank from './music_bank.js';

const RATE = 32000, KEEP = 6, CHUNK = 65536;   // 6 首循环：本幕地图 + 商店营地 + 普通 / 精英 / 本幕首领 + 虫洞里预渲的下一幕（主菜单另外常驻）；约 40 MB 音频缓冲（不在 JS 堆）
const PIN = new Set(['menu']);                  // 常驻：结算回主菜单时不必在静止画面里重渲
const yq = [], ych = typeof MessageChannel === 'function' ? new MessageChannel() : null;
if (ych) ych.port1.onmessage = () => { const r = yq.shift(); if (r) r(); };
const tick = () => new Promise((r) => { if (ych) { yq.push(r); ych.port2.postMessage(0); } else Promise.resolve().then(r); });

/** 峰值 / RMS / 首尾跳变比（同 music_bank.measure），按块做、块间让出主线程。 */
async function measureChunked(chs) {
  const n = chs[0].length;
  let pk = 0, sq = 0, dif = 0;
  for (let s = 0; s < n; s += CHUNK) {
    const e = Math.min(n, s + CHUNK);
    for (const y of chs) for (let i = s; i < e; i++) { const v = y[i], a = v < 0 ? -v : v; if (a > pk) pk = a; sq += v * v; if (i) { const dd = v - y[i - 1]; dif += dd < 0 ? -dd : dd; } }
    await tick();
  }
  const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
  const md = dif / Math.max(1, chs.length * (n - 1));
  return { peakDb: db(pk), rmsDb: db(Math.sqrt(sq / Math.max(1, n * chs.length))), seam: Math.max(...chs.map((y) => Math.abs(y[0] - y[n - 1]))) / Math.max(1e-9, md), silent: pk < 1e-5 };
}

export function createMusicEngine(audio) {
  const cache = new Map();          // id → Promise<track | null>（LRU：最近用的排在最后）
  const ready = new Map();          // id → track（处理好的）
  const stats = [];                 // 每首：{id, layer, ms, peakDb, rmsDb, seam, silent, len}
  const LOG = [];
  let cur = null, want = null, blocked = false, intensity = 0, stingUntil = 0, stingVoice = null, gen = 0;
  const log = (what, id) => { LOG.push({ t: Math.round(globalThis.performance ? performance.now() : 0), what, id: id || null }); if (LOG.length > 200) LOG.splice(0, LOG.length - 200); };
  const ctxOf = () => audio.context();

  /** 渲染 + 后处理一首（两层时两份；同一增益对齐，保证层间平衡）。 */
  async function build(id) {
    const T = bank.TRACKS[id], sc = bank.scoreOf(id);
    if (!T || !sc) return null;
    // 音效补完岗 2026-11-21 v3：离线渲染不需要用户手势，空闲期预渲染开始（whenPreloaded）或首次交互（whenStarted）后就能排
    await Promise.race([audio.whenStarted(), typeof audio.whenPreloaded === 'function' ? audio.whenPreloaded() : new Promise(() => {})]);
    const ctx = ctxOf();
    const mkBuf = (n) => (typeof AudioBuffer === 'function' ? new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE }) : ctx ? ctx.createBuffer(2, n, RATE) : null);   // 首次交互前还没有 AudioContext
    const layers = bank.LAYERS(id), raw = {}, LY = bank.layoutOf(id, RATE);   // 渲染 = 预卷 PRE 秒 + 一遍（music_bank.layoutOf）
    for (const ly of layers) {
      const t0 = performance.now();
      let info = null;
      const buf = await audio.renderOffline({ id: `mus.${id}.${ly}`, len: LY.len, rate: RATE, channels: 2, cache: false, build: (oac) => { info = bank.buildTrack(oac, id, ly); } });
      if (!buf) return null;
      const chs = [buf.getChannelData(0), buf.getChannelData(1)];
      raw[ly] = { buf, info, ms: Math.round(performance.now() - t0), seam: LY.oneShot ? 0 : bank.loopSeam(chs, LY), stepAbs: LY.oneShot ? 0 : bank.loopStep(chs, LY) };
    }
    // 取循环段（分块拷贝）
    const parts = {};
    for (const ly of layers) {
      const b = raw[ly].buf, chs = [b.getChannelData(0), b.getChannelData(1)];
      const n = LY.oneShot ? b.length : LY.n, i0 = LY.i0;
      const out = [new Float32Array(n), new Float32Array(n)];
      for (let s = 0; s < n; s += CHUNK) { for (let c = 0; c < 2; c++) out[c].set(chs[c].subarray(i0 + s, i0 + Math.min(n, s + CHUNK)), s); await tick(); }
      parts[ly] = out;
    }
    // 响度：两层相加测（局势层推满时也不削波），按底层定 RMS 目标
    const base = parts.base, n = base[0].length;
    let pk = 0, sq = 0;
    for (let s = 0; s < n; s += CHUNK) {
      const e = Math.min(n, s + CHUNK);
      for (let c = 0; c < 2; c++) { const y = base[c], z = parts.top ? parts.top[c] : null; for (let i = s; i < e; i++) { const v = y[i], w = z ? v + z[i] : v, a = w < 0 ? -w : w; if (a > pk) pk = a; sq += v * v; } }
      await tick();
    }
    const rmsDb = 20 * Math.log10(Math.max(1e-9, Math.sqrt(sq / (2 * n)))), g = pk > 0 ? Math.min(Math.pow(10, (bank.MUSIC_TARGET_DB - rmsDb) / 20), Math.pow(10, bank.CEIL_DB / 20) / pk) : 1;
    const bufs = {};
    for (const ly of layers) {
      const ab = mkBuf(n);
      if (!ab) return null;
      for (let c = 0; c < 2; c++) { const y = parts[ly][c]; for (let s = 0; s < n; s += CHUNK) { const e = Math.min(n, s + CHUNK); for (let i = s; i < e; i++) y[i] *= g; await tick(); } ab.copyToChannel(y, c); }
      bufs[ly] = ab;
      const m = await measureChunked(parts[ly]);   // 分块测（整段一次测 20–40 ms 会成长任务）
      stats.push({ id, layer: ly, ms: raw[ly].ms, len: +(n / RATE).toFixed(2), peakDb: +m.peakDb.toFixed(2), rmsDb: +m.rmsDb.toFixed(2), seam: +raw[ly].seam.toFixed(3), stepDb: raw[ly].stepAbs > 0 ? +(20 * Math.log10(raw[ly].stepAbs * g)).toFixed(1) : -200, step: +m.seam.toFixed(2), silent: m.silent, gainDb: +(20 * Math.log10(g)).toFixed(2) });
    }
    if (stats.length > 60) stats.splice(0, stats.length - 60);
    const tr = { id, L: sc.L, oneShot: sc.oneShot, bufs, layered: !!bufs.top };
    ready.set(id, tr);
    log('ready', id);
    return tr;
  }
  // 渲染队列：一次一首；urgent（play 要的）插到队首
  const pend = [];
  let busy = null, paused = false;
  function pump() {
    if (busy || paused || !pend.length) return;
    const j = pend.shift();
    busy = j.id; log('render', j.id);
    build(j.id).catch((e) => { log('error ' + (e && e.message), j.id); cache.delete(j.id); return null; })
      .then((tr) => { busy = null; j.res(tr); pump(); });
  }
  function ensure(id, urgent) {
    if (cache.has(id)) {
      const p = cache.get(id); cache.delete(id); cache.set(id, p);
      if (urgent) { const i = pend.findIndex((j) => j.id === id); if (i > 0) pend.unshift(pend.splice(i, 1)[0]); }
      return p;
    }
    let res; const p = new Promise((r) => { res = r; });
    const j = { id, res };
    if (urgent) pend.unshift(j); else pend.push(j);
    cache.set(id, p);
    evict();
    pump();
    return p;
  }
  /** 只留最近 KEEP 首循环（正在放的、想放的不丢；短乐句常驻，很小）。 */
  function evict() {
    const loops = [...cache.keys()].filter((k) => !(bank.TRACKS[k] && bank.TRACKS[k].oneShot) && !PIN.has(k));
    while (loops.length > KEEP) {
      const k = loops.find((x) => x !== want && !(cur && cur.id === x) && !PIN.has(x) && x !== busy);
      if (!k) break;
      loops.splice(loops.indexOf(k), 1); cache.delete(k); ready.delete(k); log('evict', k);
      const i = pend.findIndex((j) => j.id === k); if (i >= 0) pend.splice(i, 1)[0].res(null);   // 还在排队的直接撤
    }
  }

  function startLoop(tr, fade) {
    const ctx = ctxOf(), bus = audio.musicBus();
    if (!ctx || !bus) return;
    const now = ctx.currentTime, when = Math.max(now + 0.02, stingUntil), out = ctx.createGain();
    out.gain.setValueAtTime(0, now); out.gain.setValueAtTime(0, when); out.gain.linearRampToValueAtTime(1, when + fade);
    out.connect(bus);
    const srcs = {}, gains = {};
    for (const [ly, buf] of Object.entries(tr.bufs)) {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      const g = ctx.createGain(); g.gain.value = ly === 'top' ? intensity : 1;
      s.connect(g); g.connect(out); s.start(when);
      srcs[ly] = s; gains[ly] = g;
    }
    fadeOut(cur, fade, when);
    cur = { id: tr.id, out, srcs, gains, when };
    audio.setMusicActive(true);
    log('play', tr.id);
  }
  function fadeOut(c, fade, at) {
    if (!c) return;
    const ctx = ctxOf(); if (!ctx) return;
    const t = Math.max(ctx.currentTime, at || 0), p = c.out.gain;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0, t + fade);
    for (const s of Object.values(c.srcs)) { try { s.stop(t + fade + 0.05); } catch (e) { /* 已停 */ } }
    const last = Object.values(c.srcs)[0];
    if (last) last.onended = () => { try { c.out.disconnect(); for (const g of Object.values(c.gains)) g.disconnect(); } catch (e) { /* 已断开 */ } };
  }
  function idleCheck() { if (!cur && !stingVoice) audio.setMusicActive(false); }

  const api = {
    /** 换曲（同一首 = 不动）；fade 秒交叉淡入淡出。还没渲染好时先排队渲染，好了再接上（期间旧曲继续放）。
     *  o.noRender：不为它开新的渲染（静止画面：渲染落在待机测量窗口里会超线，音效补完岗 2026-11-21 拆账）——已经在队列里 / 在渲的等它好了接上，没排过的这次不换曲。 */
    play(id, o = {}) {
      if (!bank.TRACKS[id] || bank.TRACKS[id].oneShot) return;
      want = id;
      if (blocked) return;
      if (cur && cur.id === id) return;
      if (o.noRender && !cache.has(id)) { log('skip (not queued)', id); return; }
      const my = ++gen;
      ensure(id, true).then((tr) => { if (tr && my === gen && want === id && !blocked && !(cur && cur.id === id)) startLoop(tr, o.fade == null ? 1.6 : o.fade); });
    },
    /** 停（想放的也清掉）。 */
    stop(fade = 1.2) { want = null; gen++; fadeOut(cur, fade); cur = null; idleCheck(); log('stop'); },
    /** 一次性短乐句（胜利 / 失败）：循环 0.25 秒淡出，短乐句播完前想放的循环推迟到它结束后再起。 */
    stinger(id) {
      const ctx = ctxOf();
      if (!ctx || blocked || !bank.TRACKS[id]) return;
      const tr = ready.get(id);
      if (!tr) { log('skip stinger (not ready)', id); return; }   // 还没渲染：这次不放（在地图上预取；战斗里不渲染）
      fadeOut(cur, 0.25); cur = null; gen++; want = null;   // 胜负之后不自动接回战斗曲：等下一个界面（奖励 / 结算）来定
      const bus = audio.musicBus(); if (!bus) return;
      const s = ctx.createBufferSource(); s.buffer = tr.bufs.base; s.connect(bus);
      const t = ctx.currentTime + 0.3; s.start(t); stingUntil = t + tr.bufs.base.duration - 0.6;
      stingVoice = s; audio.setMusicActive(true);
      s.onended = () => { try { s.disconnect(); } catch (e) { /* */ } if (stingVoice === s) stingVoice = null; idleCheck(); if (want && !cur) api.play(want); };
      log('stinger', id);
    },
    /** 预取（只渲染不播；排在队尾，urgent 插队首）。什么时候预取由 music_director.warmFor 定。 */
    prefetch(id, o = {}) { if (!blocked && bank.TRACKS[id] && !cache.has(id)) ensure(id, !!o.urgent); },
    /** 局势层：0 = 只放底层，1 = 推上来（打击乐 + 主旋律）。只在变化时写一次增益。 */
    setIntensity(v) {
      const x = v ? 1 : 0;
      if (x === intensity) return;
      intensity = x;
      const ctx = ctxOf();
      if (ctx && cur && cur.gains.top) { const p = cur.gains.top.gain; p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(x, ctx.currentTime, 0.9); }
      log('intensity ' + x, cur && cur.id);
    },
    /** 省电模式：停掉音乐（想放的记着，关省电后接回）。 */
    setBlocked(on) {
      on = !!on;
      if (on === blocked) return;
      blocked = on;
      if (on) { const w = want; fadeOut(cur, 0.6); cur = null; if (stingVoice) { try { stingVoice.stop(); } catch (e) { /* */ } stingVoice = null; } gen++; want = w; idleCheck(); log('blocked'); }
      else if (want) { const w = want; want = null; api.play(w); }
    },
    /** 页面隐藏：不开新的渲染（正在渲的那首渲完）；回来接着排。 */
    setPaused(on) { on = !!on; if (on === paused) return; paused = on; log(on ? 'paused' : 'resumed'); if (!on) pump(); },
    isReady: (id) => ready.has(id),
    state: () => ({ cur: cur ? cur.id : null, want, blocked, intensity, sting: !!stingVoice, cached: [...cache.keys()], ready: [...ready.keys()], rendering: busy, queued: pend.map((j) => j.id), paused }),
    stats: () => stats.slice(),
    log: () => LOG.slice(),
    /** 测试：等某首渲染好（返回处理后的统计）。 */
    whenReady: (id) => ensure(id).then(() => stats.filter((s) => s.id === id)),
  };
  // 首批可能在首次交互前就渲好了（空闲期预渲染）：那时还没有 AudioContext 起不了播，首次交互时把想放的接上
  audio.whenStarted().then(() => { if (want && !cur && !blocked) api.play(want); });
  return api;
}
