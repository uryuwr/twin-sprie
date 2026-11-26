/* sfx_bank.js · 游戏音色库（程序音效 v1 · 制作人 2026-11-21 定：② 魔导科技）
 * 全部用 Web Audio 节点合成，不用任何外部素材。每个音效是一个配方 build(K, T, t, v)，在 OfflineAudioContext 里排程节点；
 * 引擎 sfx.js 负责什么时候渲染、切片、响度对齐、播放。
 * 来源：doc/twin-spire/audio/程序音效_v1/sfx_bank.js（三套方向的试听版；① ③ 的代码只留在小样里）。改音色先在小样里试听再搬过来。
 *
 * v2（音效补完 2026-11-21）：② 的原语去玻璃化（能量脉冲 / 机械按键 / 电弧，玻璃模态只留给晶体物件）；武器声改成命中帧起音；
 *   稀有度三档加层；切入演出、星位盘、剧情 / 星录 / 联机、第二 / 三幕机制、每幕地图 / 战斗环境；按 pack 分包懒加载。
 *
 * 接口（引擎只用这些）：
 *   THEMES        { arcane: { name, desc, room, hall } }   room / hall = 混响参数 { rt 秒, damp Hz, size, pre 秒 }
 *   SOUNDS        [{ id, cat, label, dur, rev, loud, bus, pack?, hit?, group?, max?, gap?, jit?, duck?, mduck?, variants? }]
 *   PICK          { 音效 id: 'a' | 'b' }   有 B 变体的音效默认用哪一版
 *   AMBIENCE      [{ id, pack, label, len, xf, loud }]
 *   buildSound(host, dst, id, variant, themeId, t0) / buildAmbience(host, dst, id, themeId, total) / buildReverb(ctx, themeId, kind)
 *
 * 借鉴：听雨园（MIT）的种子随机、粉噪、阻尼模态、交叉淡化循环思路；本项目重写。出处见 doc/twin-spire/audio/程序音效_v1/THIRD_PARTY.md。 */

/* ===================================================================== 基础 */
const D4 = 293.66;                                   // 全部音高以 D 为主音（D 大调五声），同时响起的音不打架
const N = (s) => D4 * Math.pow(2, s / 12);
const PENTA = [0, 2, 4, 7, 9];
/** 第 k 个五声音级（0 = D4）相对 D4 的半音数 */
const pent = (k) => PENTA[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5);

function rng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  const r = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * r());
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  return r;
}
function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/* 噪声缓冲：每个采样率只生成一次（AudioBuffer 可跨上下文共用） */
const NOISE = new Map();
function noiseBufs(sr) {
  let nb = NOISE.get(sr);
  if (nb) return nb;
  const n = Math.round(sr * 2.5), r = rng(20261120);
  const mk = (fill) => { const b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr }); fill(b.getChannelData(0)); return b; };
  const white = mk((x) => { for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; });
  const pink = mk((x) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < n; i++) {
      const w = r() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    }
  });
  const brown = mk((x) => { let y = 0; for (let i = 0; i < n; i++) { y = (y + 0.02 * (r() * 2 - 1)) / 1.02; x[i] = y * 3.5; } });
  // 噼啪：稀疏随机冲击（泊松，约 45 次 / 秒），每个冲击是几毫秒的衰减噪声——一个缓冲顶几百个节点
  const crackle = mk((x) => {
    let i = 0;
    while (i < n) {
      i += Math.floor(-Math.log(1 - r() * 0.999) * sr / 45);
      const amp = Math.pow(r(), 2.2) * (r() < 0.5 ? -1 : 1), len = Math.floor(sr * (0.0015 + r() * 0.006)), k = Math.exp(-5 / len);
      let a = amp;
      for (let j = 0; j < len && i + j < n; j++) { x[i + j] += a * (r() * 2 - 1); a *= k; }
    }
  });
  // 循环接缝：首尾 20ms 交叉淡化，loop = true 时不咔哒
  for (const b of [white, pink, brown, crackle]) {
    const x = b.getChannelData(0), f = Math.round(sr * 0.02);
    for (let i = 0; i < f; i++) { const k = i / f; x[i] = x[i] * k + x[n - f + i] * (1 - k); }
  }
  nb = { white, pink, brown, crackle };
  NOISE.set(sr, nb);
  return nb;
}

/** 滤波器一律 k-rate：频率被斜坡 / LFO 驱动时，a-rate 会逐样本重算系数（含三角函数），环境底噪因此慢 2–3 倍；
 *  k-rate 每 128 帧（2.7ms）算一次，扫频听不出台阶（knowledge/音频/坑.md） */
function bq(ctx) {
  const b = ctx.createBiquadFilter();
  b.frequency.automationRate = 'k-rate'; b.Q.automationRate = 'k-rate'; b.detune.automationRate = 'k-rate'; b.gain.automationRate = 'k-rate';
  return b;
}

/* ===================================================================== 合成工具（每个音效一份，绑在离线上下文上） */
function kit(host, dst, R) {
  const ctx = host.ctx, sr = ctx.sampleRate, NB = noiseBufs(sr);
  const K = { ctx, R, sr };
  const AMIN = 1e-4;

  const env = (p, t, a, peak, hold, tau) => {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    if (hold > 0) p.setValueAtTime(peak, t + a + hold);
    p.setTargetAtTime(0, t + a + hold, tau);
  };
  const envASR = (p, t, a, peak, hold, rel) => {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    p.setValueAtTime(peak, t + a + Math.max(0, hold));
    p.linearRampToValueAtTime(0, t + a + Math.max(0, hold) + rel);
  };
  K.env = env; K.envASR = envASR;

  /** 输出总线：增益 → 声像 → 干声；声像后再分一路送混响 */
  K.bus = (pan = 0, send = 0.15, amp = 1) => {
    const g = ctx.createGain(); g.gain.value = amp;
    let o = g;
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); o = p; }
    o.connect(dst.dry);
    if (send > 0 && dst.wet) { const s = ctx.createGain(); s.gain.value = send; o.connect(s); s.connect(dst.wet); }
    return g;
  };
  /** 子总线：到 end 时被引擎断开（长环境里的粒子用，免得停掉的节点还被渲染器一直访问） */
  K.sub = (out, end, pan = 0) => {
    const g = ctx.createGain();
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out); host.gc(p, end); }
    else g.connect(out);
    host.gc(g, end);
    return g;
  };

  /** 振荡器音：o = { t, f, type, amp, a, hold, tau | rel, f1, gt, det, wave } */
  K.tone = (out, o) => {
    const t = o.t, a = o.a ?? 0.002, hold = o.hold ?? 0, amp = o.amp ?? 0.3;
    const osc = ctx.createOscillator();
    if (o.wave) osc.setPeriodicWave(o.wave); else osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + (o.gt ?? 0.1));
    if (o.det) osc.detune.value = o.det;
    const g = ctx.createGain();
    let end;
    if (o.rel != null) { envASR(g.gain, t, a, amp, hold, o.rel); end = t + a + hold + o.rel + 0.01; }
    else { const tau = o.tau ?? 0.2; env(g.gain, t, a, amp, hold, tau); end = t + a + hold + tau * 7; }
    if (o.end) end = o.end;
    osc.connect(g); g.connect(out);
    osc.start(t); osc.stop(end);
    return { osc, g, end };
  };
  /** 阻尼模态（钟、瓷、玻璃、木块）：ratios / amps / taus 同长 */
  K.modal = (out, t, f, ratios, amps, taus, amp, a = 0.0015) => {
    for (let i = 0; i < ratios.length; i++) {
      const fr = f * ratios[i];
      if (fr > sr * 0.45) continue;
      K.tone(out, { t, f: fr, amp: amp * amps[i], a, tau: taus[i] });
    }
  };
  /** 噪声：o = { t, dur, amp, color, a, hold, tau | rel, filters: [{ type, f, q, f1, ft, gain }], rate } */
  K.noise = (out, o) => {
    const t = o.t, a = o.a ?? 0.003, hold = o.hold ?? 0, amp = o.amp ?? 0.3;
    const s = ctx.createBufferSource(); s.buffer = NB[o.color || 'white']; s.loop = true;
    if (o.rate) s.playbackRate.value = o.rate;
    let node = s;
    for (const fl of o.filters || []) {
      const b = bq(ctx); b.type = fl.type;
      b.frequency.setValueAtTime(fl.f, t);
      if (fl.f1) b.frequency.exponentialRampToValueAtTime(fl.f1, t + (fl.ft ?? o.dur));
      b.Q.value = fl.q ?? 0.7;
      if (fl.gain != null) b.gain.value = fl.gain;
      node.connect(b); node = b;
    }
    const g = ctx.createGain();
    if (o.shape) o.shape(g.gain, t, amp);
    else if (o.rel != null) envASR(g.gain, t, a, amp, hold, o.rel);
    else env(g.gain, t, a, amp, hold, o.tau ?? 0.1);
    node.connect(g); g.connect(out);
    s.start(t, R() * 2); s.stop(t + o.dur);
    return { s, g };
  };
  /** 低频振荡器接到某个参数上（颤音、滤波扫动、相位扫频） */
  K.lfo = (param, t, end, rate, depth, type = 'sine', phase = 0) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = rate;
    const g = ctx.createGain(); g.gain.value = depth;
    o.connect(g); g.connect(param);
    o.start(t - phase / Math.max(0.001, rate)); o.stop(end);
    return o;
  };
  /** 风声 / 挥动：带通噪声扫频，包络先升后落 */
  K.whoosh = (out, o) => {
    const t = o.t, len = o.len, pk = o.peak ?? 0.55;
    return K.noise(out, {
      t, dur: len + 0.02, color: o.color || 'pink', amp: o.amp,
      filters: [{ type: 'bandpass', f: o.f0, f1: o.f1, ft: len, q: o.q ?? 1.2 }],
      shape: (p, t0, amp) => { p.setValueAtTime(0, t0); p.linearRampToValueAtTime(amp, t0 + len * pk); p.linearRampToValueAtTime(0, t0 + len); },
    });
  };
  /** 低频冲击：正弦音高下坠 */
  K.thump = (out, o) => K.tone(out, { t: o.t, f: o.f0 ?? 120, f1: o.f1 ?? 45, gt: (o.len ?? 0.4) * 0.5, amp: o.amp, a: 0.0015, tau: (o.len ?? 0.4) * 0.3 });
  /** 极短的高频嗒 */
  K.tick = (out, t, amp, f = 5000) => K.noise(out, { t, dur: 0.03, amp, a: 0.0004, tau: 0.004, filters: [{ type: 'highpass', f }] });
  /** 枪口爆裂 */
  K.crack = (out, t, amp) => {
    K.noise(out, { t, dur: 0.08, amp, a: 0.0003, tau: 0.012, filters: [{ type: 'bandpass', f: 2600, q: 0.6 }] });
    K.noise(out, { t, dur: 0.3, amp: amp * 0.7, color: 'pink', a: 0.0008, tau: 0.045, filters: [{ type: 'lowpass', f: 1400 }] });
  };
  /** 噼啪（火）：预生成的稀疏冲击缓冲 + 带通 */
  K.crackle = (out, t, len, amp, f = 3200, rate = 1) =>
    K.noise(out, { t, dur: len, amp, color: 'crackle', rate, a: 0.02, rel: len * 0.6, hold: len * 0.4 - 0.02, filters: [{ type: 'bandpass', f, q: 0.5 }, { type: 'highpass', f: 700 }] });
  /** 三向散开的声像（粒子用） */
  K.spread = (out) => [-0.6, 0, 0.6].map((p) => { const s = ctx.createStereoPanner(); s.pan.value = p; s.connect(out); return s; });
  /** 相位器：4 个全通 + LFO 扫频，干湿 1:1 */
  K.phaser = (out, t, end, rate = 0.5, base = 900, depth = 700) => {
    const inp = ctx.createGain();
    inp.connect(out);
    let x = inp;
    for (let i = 0; i < 4; i++) {
      const ap = bq(ctx); ap.type = 'allpass'; ap.frequency.value = base * (1 + i * 0.6); ap.Q.value = 0.8;
      K.lfo(ap.frequency, t, end, rate, depth * (1 + i * 0.6));
      x.connect(ap); x = ap;
    }
    const wet = ctx.createGain(); wet.gain.value = 0.9; x.connect(wet); wet.connect(out);
    return inp;
  };
  return K;
}

/* ===================================================================== ② 魔导科技的音色原语
 * v2（音效补完 2026-11-21，制作人反馈"太多玻璃声"）：原来的 ping 是调频钟形音（调制比 2、指数衰减、高八度），星屑是高音正弦啁啾，
 * 合起来听感就是 ① 白瓷的"叮当"。② 的语言改成：滤波锯齿的合成拨弦（能量脉冲）、电弧"嗞"、相位扫频、低频推力、机械按键。
 * 玻璃 / 晶体模态 T.glass 只给真的是晶体 / 冰 / 风铃的物件用（冰裂、冰甲、霜痕、状态牌的冰屑、第二幕风铃）；钟楼的钟用 T.bell（真的钟）。 */
function themeKit(K, id) {
  const { ctx, R } = K;
  const T = { id };
  T.reg = 0;
  /** 能量脉冲（合成拨弦）：两支 ±7 音分的锯齿过共振低通，截止 7f → 1.25f 快速收拢；起音 10 ms 的调频"嗞"（调制比 1.5，非钟形）；
   *  下面垫低八度正弦推力。音区比 v1 低一个八度（中音区 = 能量，高音区才像玻璃）。 */
  T.ping = (out, t, n, amp, len = 1) => {
    const f = N(n);
    const lp = bq(ctx); lp.type = 'lowpass'; lp.Q.value = 4.5;
    lp.frequency.setValueAtTime(Math.min(14000, f * 7), t); lp.frequency.setTargetAtTime(f * 1.25, t + 0.004, 0.05 * len);
    const g = ctx.createGain(); K.env(g.gain, t, 0.003, amp, 0, 0.15 * len);
    lp.connect(g); g.connect(out);
    const end = t + 0.003 + 0.15 * len * 6;
    for (const d of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.015, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.018); o.detune.value = d;
      o.connect(lp); o.start(t); o.stop(end);
    }
    const c = ctx.createOscillator(); c.frequency.value = f * 2;
    const m = ctx.createOscillator(); m.frequency.value = f * 3;
    const mg = ctx.createGain(); mg.gain.setValueAtTime(f * 2.2, t); mg.gain.setTargetAtTime(0, t, 0.006);
    m.connect(mg); mg.connect(c.frequency);
    const cg = ctx.createGain(); K.env(cg.gain, t, 0.001, amp * 0.16, 0, 0.01);
    c.connect(cg); cg.connect(out); c.start(t); m.start(t); c.stop(t + 0.08); m.stop(t + 0.08);
    K.tone(out, { t, f: f / 2, amp: amp * 0.32, a: 0.003, tau: 0.06 * len });
  };
  T.pad = (out, t, notes, amp, len, att = 0.4, rel = 0.8) => {
    const end = t + len + 0.05;
    const ph = K.phaser(out, t, end, 0.35, 700, 500);
    const lp = bq(ctx); lp.type = 'lowpass'; lp.frequency.value = 1300; lp.Q.value = 2; lp.connect(ph);
    K.lfo(lp.frequency, t, end, 0.22, 600);
    const g = ctx.createGain(); g.connect(lp);
    K.envASR(g.gain, t, att, amp, len - att - rel, rel);
    for (const n of notes) {
      const f = N(n);
      for (const d of [-9, 9]) K.tone(g, { t, f, type: 'sawtooth', det: d, amp: 0.16, a: 0.01, hold: len, rel: 0.05 });
      K.tone(g, { t, f: f / 2, amp: 0.25, a: 0.01, hold: len, rel: 0.05 });
    }
  };
  /** 数据脉冲粒子（替代高音正弦星屑）：55% 电弧"嗞"（锯齿 3f → f 25 ms 下滑过低通），45% 带通噪声嗒；时间落在 1/32 秒网格上。 */
  T.sparkle = (out, t, len, amp, density = 20, lo = 22, hi = 34) => {
    const sp = K.spread(out), cnt = Math.max(1, Math.round(density * len * 0.8));
    for (let i = 0; i < cnt; i++) {
      const tt = t + Math.round(Math.pow(R(), 1.3) * len * 32) / 32;
      const f = N(pent(R.int(Math.round(lo / 2.4), Math.round(hi / 2.4))) - 12);
      const o = R.pick(sp);
      if (R() < 0.55) {
        const lp = bq(ctx); lp.type = 'lowpass'; lp.frequency.value = Math.min(9000, f * 4); lp.Q.value = 2; lp.connect(o);
        K.tone(lp, { t: tt, f: f * 3, f1: f, gt: 0.025, type: 'sawtooth', amp: amp * (0.35 + 0.65 * R()), a: 0.0008, tau: 0.018 + R() * 0.02 });
      } else K.noise(o, { t: tt, dur: 0.04, amp: amp * 0.9, a: 0.0005, tau: 0.006, filters: [{ type: 'bandpass', f: Math.min(6000, f * 3), q: 3 }] });
    }
  };
  T.swell = (out, t, len, amp, n0 = 0, n1 = 24) => {
    const end = t + len + 0.15;
    const ph = K.phaser(out, t, end, 2.5, 1200, 900);
    const lp = bq(ctx); lp.type = 'lowpass'; lp.Q.value = 9;
    lp.frequency.setValueAtTime(N(n0 + 12), t); lp.frequency.exponentialRampToValueAtTime(N(n1 + 24), t + len);
    const g = ctx.createGain(); K.envASR(g.gain, t, len * 0.92, amp, 0, 0.1);
    lp.connect(g); g.connect(ph);
    for (const d of [-12, 12]) K.tone(lp, { t, f: N(n0 - 12), f1: N(n1 - 12), gt: len, type: 'sawtooth', det: d, amp: 0.3, a: 0.01, hold: len, rel: 0.1 });
    K.noise(lp, { t, dur: len + 0.1, color: 'pink', amp: 0.5, a: 0.01, hold: len, rel: 0.05 });
  };
  /** 剑刃（金属，不是玻璃）：锯齿过带通扫频的"铮" + 一声下滑的刃鸣 */
  T.blade = (out, t, amp, n = 31) => {
    const bp = bq(ctx); bp.type = 'bandpass'; bp.Q.value = 7;
    bp.frequency.setValueAtTime(900, t); bp.frequency.exponentialRampToValueAtTime(7000, t + 0.12);
    bp.connect(out);
    K.tone(bp, { t, f: N(n - 36), type: 'sawtooth', amp: amp * 1.6, a: 0.002, tau: 0.05 });
    K.tone(out, { t, f: N(n), f1: N(n - 12), gt: 0.08, amp: amp * 0.45, a: 0.001, tau: 0.05 });
  };
  /** 机械锁扣（替代原来的高音叮）：咔 + 金属体的窄带噪声 + 低频推 + 一声低脉冲 */
  T.clink = (out, t, amp, n = 12) => {
    K.noise(out, { t, dur: 0.03, amp: amp * 0.8, a: 0.0003, tau: 0.004, filters: [{ type: 'highpass', f: 2600 }] });
    K.noise(out, { t: t + 0.008, dur: 0.07, amp: amp * 0.55, a: 0.0005, tau: 0.014, filters: [{ type: 'bandpass', f: Math.min(5000, N(n) * 2), q: 7 }] });
    K.thump(out, { t, f0: 260, f1: 120, len: 0.1, amp: amp * 0.55 });
    T.ping(out, t + 0.004, n - 12, amp * 0.35, 0.35);
  };
  /** 信用点（金币）：嗒 + 两声上行能量脉冲 */
  T.coin = (out, t, amp, n = 24) => {
    K.tick(out, t, amp * 0.5, 3500);
    T.ping(out, t, n - 12, amp * 0.8, 0.35);
    T.ping(out, t + 0.045, n - 5, amp * 0.75, 0.55);
  };
  T.drone = (out, t, len, amp, n = -24) => {
    const lp = bq(ctx); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 3; lp.connect(out);
    K.tone(lp, { t, f: N(n), type: 'sawtooth', det: -6, amp: amp * 0.6, a: 1, hold: len, rel: 0.5 });
    K.tone(lp, { t, f: N(n), type: 'sawtooth', det: 6, amp: amp * 0.6, a: 1, hold: len, rel: 0.5 });
    K.tone(out, { t, f: N(n), amp: amp * 0.6, a: 1, hold: len, rel: 0.5 });
  };
  /** 机械按键（界面）：咔 + 键程的低频推 + 键体的中频 + 一声很低的脉冲 */
  T.key = (out, t, amp, n = 2) => {
    K.noise(out, { t, dur: 0.025, amp: amp * 0.7, a: 0.0003, tau: 0.003, filters: [{ type: 'highpass', f: 2200 }] });
    K.thump(out, { t, f0: 320, f1: 140, len: 0.07, amp: amp * 0.6 });
    K.noise(out, { t: t + 0.002, dur: 0.05, amp: amp * 0.35, a: 0.0005, tau: 0.01, filters: [{ type: 'bandpass', f: 1100, q: 4 }] });
    T.ping(out, t + 0.003, n, amp * 0.4, 0.3);
  };
  /** 能量扫频（嗞）：锯齿过共振低通，音高与截止一起从 n0 滑到 n1 */
  T.zap = (out, t, n0, n1, len, amp) => {
    const lp = bq(ctx); lp.type = 'lowpass'; lp.Q.value = 8;
    lp.frequency.setValueAtTime(N(n0 + 12), t); lp.frequency.exponentialRampToValueAtTime(N(n1 + 12), t + len);
    lp.connect(out);
    K.tone(lp, { t, f: N(n0 - 12), f1: N(n1 - 12), gt: len, type: 'sawtooth', amp, a: 0.004, hold: len * 0.6, rel: len * 0.5 });
  };
  /** 蓄能：上行扫频 + 越来越快的颤动 */
  T.charge = (out, t, len, amp, n0 = -12, n1 = 12) => {
    const g = ctx.createGain(); g.gain.value = 0.7; g.connect(out);
    const l = K.lfo(g.gain, t, t + len + 0.2, 4, 0.3);
    l.frequency.setValueAtTime(4, t); l.frequency.exponentialRampToValueAtTime(18, t + len);
    T.swell(g, t, len, amp, n0, n1);
  };
  /** 爆发的低频：亚低频下坠 + 褐噪声 + 低通扫落的气浪 */
  T.boom = (out, t, amp, len = 1) => {
    K.thump(out, { t, f0: 95, f1: 30, len: 1.0 * len, amp });
    K.noise(out, { t, dur: 0.9 * len, color: 'brown', amp: amp * 0.6, a: 0.003, tau: 0.25 * len, filters: [{ type: 'lowpass', f: 320 }] });
    K.noise(out, { t, dur: 0.5 * len, color: 'pink', amp: amp * 0.4, a: 0.002, tau: 0.12 * len, filters: [{ type: 'lowpass', f: 6000, f1: 300, ft: 0.4 * len }] });
  };
  /** 火焰的"呼"：粉噪带通上扫 + 噼啪 */
  T.fire = (out, t, len, amp, f = 3200) => {
    K.noise(out, { t, dur: len, color: 'pink', amp: amp * 0.7, a: Math.min(0.08, len * 0.2), hold: len * 0.3, rel: len * 0.6, filters: [{ type: 'bandpass', f: 380, f1: 1300, ft: len * 0.4, q: 0.7 }] });
    K.crackle(out, t + 0.02, len, amp, f);
  };
  /** 晶体 / 冰 / 风铃（只给真的晶体物件用）：非谐模态 [1, 2.76, 5.40, 8.93] */
  T.glass = (out, t, n, amp, len = 1) => K.modal(out, t, N(n + 12), [1, 2.76, 5.4, 8.93], [1, 0.45, 0.22, 0.1], [0.5 * len, 0.25 * len, 0.12 * len, 0.06 * len], amp, 0.0008);
  /** 钟（真的钟：鸣钟机楼）：钟的分音 hum / prime / 小三度 tierce / 五度 / 八度… */
  T.bell = (out, t, n, amp, len = 1) => K.modal(out, t, N(n), [0.5, 1, 1.19, 1.5, 2, 2.52, 3.01], [0.6, 1, 0.5, 0.35, 0.4, 0.18, 0.12], [2.2, 1.6, 1.1, 0.9, 0.7, 0.45, 0.3].map((x) => x * len), amp, 0.002);
  /** 琶音：按音列依次 ping */
  T.arp = (out, t, notes, step, amp, len = 1, decay = 0.85) => notes.forEach((n, i) => T.ping(out, t + i * step, n, amp * Math.pow(decay, i), len));
  return T;
}

const THEMES = Object.freeze({
  arcane: { name: '② 魔导科技', desc: '滤波锯齿的能量脉冲、电弧、相位扫频、低频推力；玻璃 / 瓷的模态只留给真的晶体物件；不走 8-bit 芯片音', room: { rt: 0.55, damp: 5500, size: 0.55, pre: 0.006 }, hall: { rt: 1.6, damp: 5200, size: 1.0, pre: 0.03 } },
});

/* ===================================================================== 混响（节点实现） */
/** Schroeder 全通：v = x + g·v[n−D]，y = −g·v + v[n−D] */
function allpass(ctx, src, d, g) {
  const sum = ctx.createGain(); src.connect(sum);
  const dl = ctx.createDelay(0.2); dl.delayTime.value = d; sum.connect(dl);
  const fb = ctx.createGain(); fb.gain.value = g; dl.connect(fb); fb.connect(sum);
  const ff = ctx.createGain(); ff.gain.value = -g; sum.connect(ff);
  const y = ctx.createGain(); ff.connect(y); dl.connect(y);
  return y;
}
/** 4+4 路反馈梳状（环里一阶低通做高频阻尼）+ 2 级全通扩散；左右梳长不同 → 立体声去相关。约 45 个节点。 */
function buildReverb(ctx, themeId, kind) {
  const P = (THEMES[themeId] || THEMES.arcane)[kind === 'room' ? 'room' : 'hall'];

  const input = ctx.createGain(); input.channelCount = 1; input.channelCountMode = 'explicit'; input.channelInterpretation = 'speakers';
  const pre = ctx.createDelay(0.2); pre.delayTime.value = P.pre; input.connect(pre);
  const x = allpass(ctx, allpass(ctx, pre, 0.0047 * P.size + 0.003, 0.6), 0.0113 * P.size + 0.003, 0.55);
  const merger = ctx.createChannelMerger(2), output = ctx.createGain(); output.gain.value = 0.6; merger.connect(output);
  // 环里的高频阻尼用 BiquadFilter 低通，Q = −6 dB（过阻尼，|H| ≤ 1，环路稳定）。
  // 不用 IIRFilterNode：Chrome 建它时要算尾巴长度，极点越靠近 1 越慢（实测 2–20 ms / 个，见 knowledge/音频/坑.md）。
  const LR = [[0.0297, 0.0371, 0.0411, 0.0437], [0.0309, 0.0359, 0.0403, 0.0457]];
  LR.forEach((arr, ch) => arr.forEach((d0) => {
    const d = Math.max(0.006, d0 * P.size);
    const dl = ctx.createDelay(0.2); dl.delayTime.value = d;
    const lp = bq(ctx); lp.type = 'lowpass'; lp.frequency.value = P.damp; lp.Q.value = -6;
    const fb = ctx.createGain(); fb.gain.value = Math.pow(10, (-3 * d) / P.rt);
    x.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl);
    const o = ctx.createGain(); o.gain.value = 0.25; lp.connect(o); o.connect(merger, 0, ch);
  }));
  return { input, output };
}

/* ===================================================================== 音效清单与配方
 * 配方 build(K, T, t, v)：t = 起点（秒），v = 变体 'a' | 'b'。音高用相对 D4 的半音数。
 * 声像约定：我方在左（−0.2…−0.35），敌方在右（+0.3…+0.4）；界面居中。
 * loud = 目标短时响度（dBFS），引擎按它对齐增益，同时保证峰值 ≤ −1.5 dBFS。
 * pack = 分包（缺省 core；atk / meta 紧随 core 渲染；act1…act4 / const 进入那一幕时才渲染）。
 * hit = 缓冲里"命中那一下"的秒数：play(id, { at }) 让它落在特效 / 导演的关键帧上（引擎从缓冲中间起播或推迟起播）。
 * duck / mduck = [dB, 秒]：压低环境 / 音乐。 */
const S = [];
const def = (o, build) => S.push(Object.assign({ rev: 'room', bus: 'sfx', jit: 0.3, gap: 0.03, max: 4 }, o, { build }));

/* —— 界面（v2：机械按键 + 能量脉冲，去掉叮当） —— */
def({ id: 'ui.hover', cat: 'ui', label: '悬停', dur: 0.2, loud: -33, bus: 'ui', group: 'hover', max: 2, gap: 0.04, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(0, 0.08); K.tick(o, t, 0.12, 3800); T.ping(o, t + 0.002, 7, 0.22, 0.22);
});
def({ id: 'ui.click', cat: 'ui', label: '点击', dur: 0.3, loud: -26, bus: 'ui', variants: 2, jit: 0.08 }, (K, T, t, v) => {
  const o = K.bus(0, 0.1);
  if (v === 'b') { T.key(o, t, 0.42, 0); T.key(o, t + 0.04, 0.3, 7); }   // 按下 + 回弹
  else T.key(o, t, 0.5, 2);
});
def({ id: 'ui.confirm', cat: 'ui', label: '确认', dur: 0.75, loud: -23, bus: 'ui', variants: 2, jit: 0.05 }, (K, T, t, v) => {
  const o = K.bus(0, 0.18);
  T.key(o, t, 0.3, 0);
  if (v === 'b') T.arp(o, t + 0.02, [0, 7, 12], 0.055, 0.4, 0.8, 0.95);
  else { T.zap(o, t, -5, 7, 0.07, 0.18); T.ping(o, t + 0.065, 7, 0.4, 0.75); T.ping(o, t + 0.065, 12, 0.3, 0.75); }
});
def({ id: 'ui.cancel', cat: 'ui', label: '取消 / 返回', dur: 0.5, loud: -27, bus: 'ui', jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.12); T.key(o, t, 0.3, 4); T.ping(o, t + 0.05, 7, 0.32, 0.4); T.ping(o, t + 0.11, 0, 0.32, 0.5);
});
def({ id: 'ui.panelOpen', cat: 'ui', label: '面板展开', dur: 0.6, loud: -28, bus: 'ui' }, (K, T, t) => {
  const o = K.bus(0, 0.15);
  K.whoosh(o, { t, len: 0.24, amp: 0.25, f0: 700, f1: 3800, q: 1.4 });
  T.ping(o, t + 0.2, 12, 0.25, 0.5);
});
def({ id: 'ui.panelClose', cat: 'ui', label: '面板收起', dur: 0.5, loud: -29, bus: 'ui' }, (K, T, t) => {
  const o = K.bus(0, 0.12);
  K.whoosh(o, { t, len: 0.2, amp: 0.25, f0: 3400, f1: 700, q: 1.4, peak: 0.35 });
  T.ping(o, t + 0.16, 4, 0.22, 0.4);
});
def({ id: 'ui.page', cat: 'ui', label: '翻页 / 切页', dur: 0.3, loud: -29, bus: 'ui', group: 'page', max: 2, gap: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.1);
  K.whoosh(o, { t, len: 0.12, amp: 0.3, f0: 2500, f1: 6500, q: 0.8, color: 'white', peak: 0.3 });
  K.tick(o, t + 0.1, 0.12, 2500);
});
def({ id: 'ui.gold', cat: 'ui', label: '获得金币', dur: 0.7, loud: -22, bus: 'ui', variants: 2, jit: 0.15 }, (K, T, t, v) => {
  const o = K.bus(0, 0.18);
  if (v === 'b') { T.coin(o, t, 0.5, 26); T.sparkle(o, t + 0.04, 0.4, 0.07, 20, 28, 38); }
  else [24, 28, 31, 36].forEach((n, i) => T.coin(K.bus((i % 2 ? 0.15 : -0.15), 0.18), t + i * 0.055 + K.R() * 0.01, 0.42 - i * 0.04, n));
});
def({ id: 'ui.relic', cat: 'ui', label: '获得遗物', dur: 1.6, rev: 'hall', loud: -20, bus: 'ui', variants: 2, jit: 0.04, duck: [-5, 1.2], mduck: [-4, 1.2] }, (K, T, t, v) => {
  const o = K.bus(0, 0.3);
  if (v === 'b') {
    T.ping(o, t, -12, 0.35, 2.2); T.ping(o, t, 7, 0.3, 2); T.ping(o, t + 0.02, 16, 0.25, 1.8);
    T.sparkle(o, t + 0.05, 1.1, 0.06, 18, 26, 40);
  } else {
    T.swell(o, t, 0.35, 0.12, 0, 19);
    T.arp(o, t + 0.36, [0, 7, 12, 16, 19], 0.07, 0.38, 1.2, 0.9);
    T.sparkle(o, t + 0.4, 1.0, 0.06, 20, 28, 40);
  }
});
def({ id: 'ui.error', cat: 'ui', label: '错误提示', dur: 0.4, loud: -26, bus: 'ui', group: 'error', max: 1, gap: 0.2, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.06);
  for (const dt of [0, 0.11]) { const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(o); K.tone(lp, { t: t + dt, f: N(-13), type: 'sawtooth', amp: 0.4, a: 0.003, hold: 0.05, rel: 0.03 }); }
});

/* —— 卡牌 —— */
def({ id: 'card.draw', cat: 'card', label: '抽牌', dur: 0.3, loud: -27, group: 'draw', max: 3, gap: 0.055, variants: 2, jit: 0.5 }, (K, T, t, v) => {
  const o = K.bus(0, 0.1);
  K.whoosh(o, { t, len: 0.1, amp: 0.35, f0: v === 'b' ? 3000 : 1800, f1: v === 'b' ? 7000 : 4800, q: 1.0, color: 'white', peak: 0.4 });
  if (v !== 'b') T.ping(o, t + 0.06, K.R.pick([12, 14, 16, 19]), 0.12, 0.3);
  else K.tick(o, t + 0.08, 0.1, 4000);
});
def({ id: 'card.hover', cat: 'card', label: '悬停卡牌', dur: 0.2, loud: -35, bus: 'ui', group: 'hover', max: 2, gap: 0.04, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0, 0.08);
  K.whoosh(o, { t, len: 0.07, amp: 0.2, f0: 3500, f1: 6000, q: 1.5, color: 'white', peak: 0.3 });
  T.ping(o, t + 0.01, 14, 0.08, 0.2);
});
def({ id: 'card.select', cat: 'card', label: '选中', dur: 0.4, loud: -26, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.14);
  K.whoosh(o, { t, len: 0.12, amp: 0.25, f0: 1200, f1: 3600, q: 1.2, peak: 0.7 });
  T.ping(o, t + 0.08, 9, 0.33, 0.5);
});
def({ id: 'card.play', cat: 'card', label: '打出（技能 / 能力）', dur: 0.7, loud: -21, variants: 2, jit: 0.2 }, (K, T, t, v) => {
  const o = K.bus(0, 0.18);
  K.whoosh(o, { t, len: 0.14, amp: 0.4, f0: 900, f1: 4200, q: 1.0, peak: 0.75 });
  if (v === 'b') {
    K.thump(o, { t: t + 0.13, f0: 160, f1: 60, len: 0.3, amp: 0.5 });
    T.ping(o, t + 0.13, 0, 0.3, 0.7); T.ping(o, t + 0.13, 7, 0.28, 0.7); T.ping(o, t + 0.13, 12, 0.25, 0.8);
  } else {
    K.thump(o, { t: t + 0.13, f0: 220, f1: 90, len: 0.18, amp: 0.3 });
    T.ping(o, t + 0.13, 7, 0.35, 0.7);
    T.sparkle(o, t + 0.13, 0.35, 0.05, 18, 26, 36);
  }
});
/** 攻击牌离手：只有一声短而轻的"离手"，武器声一律等演员出手帧（制作人 2026-11-21：出牌瞬间不许有开火声） */
def({ id: 'card.release', cat: 'card', label: '出牌离手（攻击牌）', dur: 0.3, loud: -27, jit: 0.3 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.1);
  K.whoosh(o, { t, len: 0.12, amp: 0.35, f0: 1400, f1: 4600, q: 1, peak: 0.6, color: 'white' });
  K.tick(o, t + 0.01, 0.12, 3000);
});
def({ id: 'card.discard', cat: 'card', label: '弃牌', dur: 0.35, loud: -29, group: 'discard', max: 2, gap: 0.05, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0.1, 0.08);
  K.whoosh(o, { t, len: 0.16, amp: 0.32, f0: 4000, f1: 900, q: 0.9, peak: 0.3 });
  K.tick(o, t + 0.15, 0.1, 1500);
});
def({ id: 'card.shuffle', cat: 'card', label: '洗牌', dur: 0.8, loud: -26, jit: 0.3 }, (K, T, t) => {
  const o = K.bus(0, 0.08);
  for (let i = 0; i < 11; i++) {
    const tt = t + i * 0.045 + K.R() * 0.012;
    K.noise(o, { t: tt, dur: 0.05, amp: 0.25 * (0.6 + 0.4 * K.R()), color: 'white', a: 0.002, tau: 0.012, filters: [{ type: 'bandpass', f: 2500 + K.R() * 3000, q: 1.2 }] });
  }
  K.tick(o, t + 0.56, 0.2, 1200);
  T.ping(o, t + 0.58, 9, 0.15, 0.4);
});
def({ id: 'card.energy', cat: 'card', label: '获得能量', dur: 0.7, loud: -23, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.2);
  T.swell(o, t, 0.22, 0.12, 7, 19);
  T.ping(o, t + 0.22, 12, 0.35, 0.8); T.ping(o, t + 0.22, 16, 0.25, 0.8);
});
def({ id: 'card.turnStart', cat: 'card', label: '回合开始', dur: 1.3, rev: 'hall', loud: -21, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  T.arp(o, t, [0, 4, 7, 12], 0.06, 0.35, 1.3, 0.92);
  T.sparkle(o, t + 0.2, 0.8, 0.04, 14, 26, 38);
});
def({ id: 'card.turnEnd', cat: 'card', label: '回合结束', dur: 1.0, rev: 'hall', loud: -23, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.22);
  T.arp(o, t, [12, 7, 2, -5], 0.07, 0.32, 1.1, 0.9);
});
def({ id: 'card.reveal', cat: 'card', label: '亮牌', dur: 0.8, loud: -24, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.2);
  K.whoosh(o, { t, len: 0.18, amp: 0.25, f0: 1500, f1: 6000, q: 1.2 });
  T.ping(o, t + 0.12, 19, 0.3, 0.7); T.ping(o, t + 0.14, 14, 0.2, 0.7);
  T.sparkle(o, t + 0.12, 0.5, 0.06, 22, 28, 40);
});

/* —— 战斗 · 武器（v2：全部"命中帧起音"，hit = 0；在 damage 事件 = 演员出手帧播放） —— 露缇亚：冷青星辉的细剑；菲尔（gunner）：橙黄火焰的双枪 */
def({ id: 'bt.slashLight', cat: 'atk', label: '露缇亚 · 挥剑 轻', dur: 0.45, rev: 'hall', loud: -18, variants: 2, jit: 0.6, hit: 0 }, (K, T, t, v) => {
  const o = K.bus(-0.1, 0.18);
  T.blade(o, t, 0.34, 31);                                                                       // 刃的"铮"（命中帧）
  K.whoosh(o, { t, len: 0.22, amp: 0.45, f0: 5200, f1: 1300, q: 1.4, peak: 0.12 });              // 剑弧扫过（随特效剑弧 0.26 s 收尾）
  K.noise(o, { t, dur: 0.06, amp: 0.25, a: 0.0004, tau: 0.01, filters: [{ type: 'bandpass', f: 2400, q: 1 }] });
  if (v === 'b') T.sparkle(K.bus(0.05, 0.3), t + 0.03, 0.3, 0.05, 26, 28, 40);                  // 星光拖尾
});
def({ id: 'bt.slashHeavy', cat: 'atk', label: '露缇亚 · 挥剑 重', dur: 0.8, rev: 'hall', loud: -15, variants: 2, jit: 0.4, duck: [-3, 0.5], hit: 0 }, (K, T, t, v) => {
  const o = K.bus(-0.1, 0.22);
  T.blade(o, t, 0.34, 26);
  K.thump(o, { t, f0: 140, f1: 48, len: 0.45, amp: 0.55 });
  K.noise(o, { t, dur: 0.3, amp: 0.3, color: 'pink', a: 0.001, tau: 0.05, filters: [{ type: 'lowpass', f: 2200 }] });
  K.whoosh(o, { t, len: 0.32, amp: 0.5, f0: 3600, f1: 500, q: 1.3, peak: 0.1 });
  if (v === 'b') { T.ping(o, t, -5, 0.25, 1.2); T.ping(o, t, 2, 0.2, 1.2); K.thump(o, { t, f0: 70, f1: 32, len: 0.8, amp: 0.4 }); }
});
const shot = (K, T, t, pan, amp, fire) => {
  const o = K.bus(pan, 0.2);
  K.crack(o, t, amp);
  K.thump(o, { t, f0: 160, f1: 55, len: 0.22, amp: amp * 0.7 });
  // 火焰喷口："噗"的橙色团块
  K.noise(o, { t: t + 0.004, dur: 0.35, color: 'pink', amp: amp * 0.45 * fire, a: 0.006, tau: 0.07, filters: [{ type: 'lowpass', f: 1800, f1: 500, ft: 0.25 }] });
  K.tone(o, { t, f: 2400, f1: 300, gt: 0.12, amp: amp * 0.18, a: 0.001, tau: 0.05 });   // 能量弹的呼啸
};
def({ id: 'bt.shot', cat: 'atk', label: '菲尔 · 开火（一发）', dur: 0.6, rev: 'hall', loud: -16, variants: 2, jit: 0.5, group: 'shot', max: 3, gap: 0.04, hit: 0 }, (K, T, t, v) => {
  shot(K, T, t, -0.2, 0.6, v === 'b' ? 1.6 : 1);
  if (v === 'b') K.crackle(K.bus(-0.1, 0.15), t + 0.03, 0.35, 0.35, 3000);
});
def({ id: 'bt.burn', cat: 'atk', label: '火焰灼烧', dur: 1.0, rev: 'hall', loud: -19, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0.3, 0.2);
  K.noise(o, { t, dur: 0.9, color: 'pink', amp: 0.4, a: 0.12, hold: 0.25, rel: 0.5, filters: [{ type: 'bandpass', f: 400, f1: 1300, ft: 0.25, q: 0.7 }] });
  K.whoosh(o, { t, len: 0.35, amp: 0.3, f0: 600, f1: 2800, q: 1, peak: 0.5 });
  K.crackle(o, t + 0.05, 0.85, 0.55, 3500);
  T.ping(o, t + 0.05, -2, 0.08, 0.6);
});

/* —— 稀有度三档的加层（和特效三档对应：罕见 = 二次命中光 + 泛光，稀有 = 闪光 + 横光条 + 推镜 + 慢放） —— */
def({ id: 'bt.tierU', cat: 'atk', label: '罕见卡收尾加层', dur: 1.0, rev: 'hall', loud: -21, jit: 0.1, hit: 0 }, (K, T, t) => {
  const o = K.bus(0.2, 0.3);
  T.zap(o, t, 0, 12, 0.06, 0.12);
  T.ping(o, t + 0.03, 12, 0.28, 0.9); T.ping(o, t + 0.03, 19, 0.2, 0.9);
  T.sparkle(o, t + 0.04, 0.45, 0.05, 20, 26, 40);
});
def({ id: 'bt.tierR', cat: 'atk', label: '稀有卡收尾加层', dur: 1.8, rev: 'hall', loud: -13, max: 2, jit: 0.05, hit: 0, duck: [-5, 1], mduck: [-6, 0.9] }, (K, T, t) => {
  const o = K.bus(0.2, 0.35);
  T.boom(o, t, 0.8, 1.1);
  K.crack(o, t, 0.3);
  [-12, 0, 7, 12, 16].forEach((n, i) => T.ping(K.bus((i - 2) * 0.22, 0.4), t + i * 0.01, n, 0.26, 1.6));
  T.swell(o, t + 0.08, 0.6, 0.05, 12, 31);   // 慢放那 0.18 s 里往上抽的余辉
  T.sparkle(K.bus(0, 0.45), t + 0.05, 1.1, 0.07, 24, 22, 40);
});

/* —— 星痕与引爆 —— */
def({ id: 'bt.mark', cat: 'mark', label: '刻印星痕', dur: 0.8, rev: 'hall', loud: -19, variants: 2, jit: 0.1 }, (K, T, t, v) => {
  const o = K.bus(0.3, 0.3);
  T.clink(o, t, 0.3, 7);
  K.thump(o, { t, f0: 300, f1: 140, len: 0.15, amp: 0.25 });
  if (v === 'b') T.arp(o, t + 0.02, [7, 14, 19], 0.045, 0.3, 0.9, 0.9);
  else { T.ping(o, t + 0.01, 12, 0.3, 1.0); T.ping(o, t + 0.01, 19, 0.22, 1.0); }
  T.sparkle(o, t + 0.05, 0.4, 0.04, 16, 28, 38);
});
def({ id: 'bt.detonate', cat: 'mark', label: '★ 引爆', dur: 2.2, rev: 'hall', loud: -11, variants: 2, max: 2, gap: 0.12, jit: 0.15, duck: [-8, 1.6], mduck: [-6, 1.2], hit: 0.32 }, (K, T, t, v) => {
  const o = K.bus(0.3, 0.35);
  const hit = t + 0.32;
  // 吸气：内收的能量（逆向增长），让冲击有"蓄"；游戏里按特效的收束时长从中间起播（hit 对齐）
  T.swell(o, t, 0.3, 0.22, -12, 12);
  K.whoosh(o, { t, len: 0.31, amp: 0.25, f0: 300, f1: 2400, q: 2, peak: 0.97 });
  // 冲击：亚低频 + 爆裂 + 低通扫落的气浪
  K.thump(o, { t: hit, f0: 110, f1: 30, len: 1.1, amp: 0.9 });
  K.crack(o, hit, 0.55);
  K.noise(o, { t: hit, dur: 1.2, color: 'pink', amp: 0.55, a: 0.002, tau: 0.22, filters: [{ type: 'lowpass', f: 7000, f1: 260, ft: 0.8, q: 0.5 }] });
  K.noise(o, { t: hit, dur: 1.4, color: 'brown', amp: 0.6, a: 0.004, tau: 0.35, filters: [{ type: 'lowpass', f: 300 }] });
  // 星辉绽开：大和弦（D 大）
  const chord = v === 'b' ? [-12, -5, 4, 9, 16] : [-12, 0, 7, 12, 19];
  chord.forEach((n, i) => T.ping(K.bus((i - 2) * 0.2, 0.45), hit + i * 0.012, n, 0.28, 1.8));
  T.sparkle(K.bus(0, 0.5), hit + 0.04, 1.4, 0.1, 30, 22, 40);
  if (v === 'b') {   // 第二波：迟到的压力 + 上扬的余辉
    K.thump(o, { t: hit + 0.18, f0: 70, f1: 28, len: 1.2, amp: 0.55 });
    T.swell(o, hit + 0.3, 0.9, 0.06, 12, 31);
  }
});

/* —— 格挡、受击 —— */
def({ id: 'bt.block', cat: 'def', label: '获得格挡', dur: 0.7, rev: 'hall', loud: -21, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(-0.25, 0.25);
  T.swell(o, t, 0.15, 0.1, 0, 12);
  T.clink(o, t + 0.13, 0.3, 7);
  T.ping(o, t + 0.14, 14, 0.22, 0.8);
  K.tone(o, { t: t + 0.13, f: N(-17), amp: 0.25, a: 0.01, tau: 0.25 });
});
def({ id: 'bt.blockBreak', cat: 'def', label: '格挡被打破', dur: 1.0, rev: 'hall', loud: -16, variants: 2, jit: 0.3 }, (K, T, t, v) => {
  const o = K.bus(-0.25, 0.3);
  K.crack(o, t, 0.45);
  K.thump(o, { t, f0: 180, f1: 60, len: 0.35, amp: 0.45 });
  const sp = K.spread(o);
  for (let i = 0; i < 12; i++) T.clink(K.R.pick(sp), t + 0.01 + Math.pow(K.R(), 1.6) * 0.45, 0.18 * (1 - i / 14), K.R.pick([14, 19, 21, 24, 26, 28, 31]));
  if (v === 'b') {   // 碎裂后能量泄掉：下扫 + 低沉的余音
    K.whoosh(o, { t: t + 0.02, len: 0.5, amp: 0.3, f0: 5000, f1: 400, q: 1.5, peak: 0.1 });
    T.ping(o, t + 0.05, -10, 0.2, 0.8);
  }
});
def({ id: 'bt.hitLight', cat: 'def', label: '命中受击（轻）', dur: 0.35, rev: 'hall', loud: -18, group: 'hit', max: 3, gap: 0.04, jit: 0.6, hit: 0 }, (K, T, t) => {
  const o = K.bus(0.3, 0.12);
  K.thump(o, { t, f0: 170, f1: 75, len: 0.2, amp: 0.55 });
  K.noise(o, { t, dur: 0.1, amp: 0.4, color: 'white', a: 0.0005, tau: 0.018, filters: [{ type: 'bandpass', f: 1800, q: 0.8 }] });
  T.clink(o, t, 0.15, 2);
});
def({ id: 'bt.hitHeavy', cat: 'def', label: '命中受击（重）', dur: 0.7, rev: 'hall', loud: -14, group: 'hit', max: 3, gap: 0.05, variants: 2, jit: 0.5, duck: [-3, 0.4], hit: 0 }, (K, T, t, v) => {
  const o = K.bus(0.3, 0.2);
  K.thump(o, { t, f0: 130, f1: 42, len: 0.55, amp: 0.8 });
  K.noise(o, { t, dur: 0.3, amp: 0.5, color: 'pink', a: 0.0008, tau: 0.06, filters: [{ type: 'lowpass', f: 3000, f1: 600, ft: 0.2 }] });
  K.noise(o, { t, dur: 0.1, amp: 0.35, color: 'white', a: 0.0005, tau: 0.015, filters: [{ type: 'bandpass', f: 2200, q: 0.7 }] });
  if (v === 'b') { K.crackle(o, t + 0.01, 0.25, 0.4, 2400, 1.5); T.clink(o, t, 0.2, -5); }
  else T.clink(o, t, 0.22, 0);
});

/* —— 敌人 —— */
def({ id: 'bt.enemyCharge', cat: 'enemy', label: '敌人蓄力', dur: 1.4, rev: 'hall', loud: -20, max: 2, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.35, 0.3);
  const g = K.ctx.createGain(); g.gain.value = 0.8; g.connect(o);
  K.lfo(g.gain, t, t + 1.5, 7, 0.2);   // 颤动的不安
  K.tone(g, { t, f: N(-24), type: 'sawtooth', amp: 0.18, a: 1.1, rel: 0.25 });
  K.tone(g, { t, f: N(-18), type: 'sawtooth', amp: 0.12, a: 1.1, rel: 0.25 });   // 三全音：不稳定
  K.noise(g, { t, dur: 1.4, color: 'pink', amp: 0.35, a: 1.15, rel: 0.2, filters: [{ type: 'bandpass', f: 200, f1: 2200, ft: 1.2, q: 1.5 }] });
  T.swell(o, t + 0.5, 0.75, 0.08, -12, 6);
});
def({ id: 'bt.enemyAttack', cat: 'enemy', label: '敌人出手（前摇）', dur: 0.6, rev: 'hall', loud: -19, jit: 0.5 }, (K, T, t) => {
  // v2：只有前摇（低吼 + 风声）；冲击在 damage（演员命中帧）由受击声出，不在这里提前排
  const o = K.bus(0.1, 0.2);
  K.whoosh(o, { t, len: 0.26, amp: 0.55, f0: 250, f1: 1500, q: 1.1, color: 'brown', peak: 0.8 });
  const g = K.ctx.createGain(); g.gain.value = 0.6; g.connect(o);
  K.lfo(g.gain, t, t + 0.5, 32, 0.4, 'square');   // 低吼的颗粒
  K.noise(g, { t, dur: 0.45, color: 'brown', amp: 0.6, a: 0.08, hold: 0.12, rel: 0.2, filters: [{ type: 'lowpass', f: 700 }] });
});
def({ id: 'bt.enemyDeath', cat: 'enemy', label: '敌人死亡', dur: 1.6, rev: 'hall', loud: -17, variants: 2, jit: 0.2, duck: [-4, 1] }, (K, T, t, v) => {
  const o = K.bus(0.35, 0.35);
  K.thump(o, { t, f0: 100, f1: 35, len: 0.6, amp: 0.5 });
  K.tone(o, { t, f: N(-5), f1: N(-29), gt: 0.9, type: 'sawtooth', amp: 0.16, a: 0.01, tau: 0.35 });
  K.whoosh(o, { t: t + 0.05, len: 0.9, amp: 0.3, f0: 4000, f1: 300, q: 1.2, peak: 0.15 });
  // 化作星屑散开
  if (v === 'b') T.arp(o, t + 0.25, [19, 16, 12, 7, 4, 0], 0.07, 0.18, 0.8, 0.9);
  T.sparkle(K.bus(0.35, 0.5), t + 0.15, 1.2, 0.08, 26, 24, 40);
});
def({ id: 'bt.buff', cat: 'enemy', label: '增益', dur: 0.8, rev: 'hall', loud: -22, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  T.swell(o, t, 0.25, 0.08, 0, 12);
  T.arp(o, t + 0.1, [0, 4, 7, 12], 0.05, 0.28, 0.8, 0.95);
});
def({ id: 'bt.debuff', cat: 'enemy', label: '减益', dur: 0.9, rev: 'hall', loud: -22, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(500, t + 0.7); lp.connect(o);
  T.arp(lp, t, [6, 1, -4], 0.09, 0.32, 0.9, 0.95);
  K.tone(lp, { t, f: N(-18), f1: N(-25), gt: 0.6, amp: 0.2, a: 0.02, tau: 0.25, type: 'triangle' });
});

/* —— 伏星、星魂、凛 · 霜剑鞘 —— */
def({ id: 'bt.trapSet', cat: 'trap', label: '盖伏星', dur: 0.8, rev: 'hall', loud: -23, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(-0.25, 0.25);
  K.whoosh(o, { t, len: 0.12, amp: 0.3, f0: 3000, f1: 900, q: 1, peak: 0.4 });
  K.thump(o, { t: t + 0.11, f0: 200, f1: 90, len: 0.15, amp: 0.3 });
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.connect(o);   // 盖住：闷
  T.ping(lp, t + 0.12, -5, 0.35, 1); T.ping(lp, t + 0.12, 2, 0.22, 1);
  K.tone(o, { t: t + 0.12, f: N(-17), amp: 0.15, a: 0.05, rel: 0.5, hold: 0.05 });
});
def({ id: 'bt.sheathIn', cat: 'def', label: '凛 · 冰剑归鞘', dur: 0.75, rev: 'hall', loud: -18, jit: 0.12 }, (K, T, t) => {
  const o = K.bus(-0.25, 0.26);
  // 0.00–0.16 s：冰刃滑入剑鞘的金属摩擦下行扫频
  K.whoosh(o, { t, len: 0.16, amp: 0.42, f0: 5400, f1: 1400, q: 3.2, peak: 0.35, color: 'white' });
  const bp = bq(K.ctx); bp.type = 'bandpass'; bp.Q.value = 5;
  bp.frequency.setValueAtTime(4200, t); bp.frequency.exponentialRampToValueAtTime(1100, t + 0.16);
  bp.connect(o);
  K.tone(bp, { t, f: N(26), f1: N(14), gt: 0.16, type: 'sawtooth', amp: 0.36, a: 0.004, tau: 0.06 });
  // 0.15 s：护手归位扣合 + 鞘身沉稳合拢
  T.clink(o, t + 0.15, 0.42, 7);
  K.thump(o, { t: t + 0.15, f0: 190, f1: 68, len: 0.22, amp: 0.55 });
  // 0.16–0.45 s：寒霜凝封微响
  K.noise(o, { t: t + 0.16, dur: 0.28, amp: 0.18, a: 0.01, tau: 0.08, filters: [{ type: 'highpass', f: 4800 }] });
  T.glass(o, t + 0.17, 19, 0.18, 0.45);
  T.glass(o, t + 0.22, 12, 0.14, 0.5);
});
def({ id: 'bt.unsheathOut', cat: 'atk', label: '凛 · 冰剑拔鞘', dur: 0.7, rev: 'hall', loud: -17, jit: 0.12 }, (K, T, t) => {
  const o = K.bus(-0.25, 0.28);
  // 0.00 s：冰封解扣脆响 + 剑身清吟
  K.noise(o, { t, dur: 0.035, amp: 0.45, a: 0.0003, tau: 0.005, filters: [{ type: 'highpass', f: 2400 }] });
  T.blade(o, t + 0.01, 0.38, 33);
  // 0.01–0.19 s：利剑疾速出鞘上扬刃风
  K.whoosh(o, { t: t + 0.01, len: 0.18, amp: 0.48, f0: 1200, f1: 6400, q: 2.8, peak: 0.65, color: 'white' });
  // 0.06–0.38 s：霜晶迸裂
  T.glass(o, t + 0.06, 24, 0.2, 0.45);
  T.glass(o, t + 0.11, 31, 0.15, 0.38);
});
def({ id: 'bt.trapTrigger', cat: 'trap', label: '伏星触发', dur: 0.9, rev: 'hall', loud: -17, variants: 2, jit: 0.1 }, (K, T, t, v) => {
  const o = K.bus(-0.2, 0.3);
  K.tick(o, t, 0.4, 2000);
  K.whoosh(o, { t, len: 0.16, amp: 0.4, f0: 700, f1: 5000, q: 1.2, peak: 0.5 });
  if (v === 'b') { T.swell(o, t, 0.1, 0.12, 7, 19); T.arp(o, t + 0.08, [19, 14, 7], 0.04, 0.35, 0.9, 0.95); }
  else { T.ping(o, t + 0.06, 7, 0.35, 0.9); T.ping(o, t + 0.06, 14, 0.3, 0.9); T.ping(o, t + 0.06, 19, 0.25, 0.9); }
  T.sparkle(o, t + 0.06, 0.45, 0.07, 24, 26, 40);
});
def({ id: 'bt.down', cat: 'trap', label: '倒下变星魂', dur: 2.0, rev: 'hall', loud: -19, jit: 0.02, duck: [-5, 2], mduck: [-5, 1.6] }, (K, T, t) => {
  const o = K.bus(-0.25, 0.45);
  K.thump(o, { t, f0: 90, f1: 40, len: 0.5, amp: 0.45 });
  T.arp(o, t, [9, 4, 2, -3], 0.16, 0.3, 1.3, 0.9);
  T.pad(o, t + 0.35, [-12, -5, 3, 10], 0.1, 1.6, 0.5, 0.9);   // 空灵的小调：星魂
  T.sparkle(o, t + 0.6, 1.2, 0.035, 10, 28, 40);
});
def({ id: 'bt.revive', cat: 'trap', label: '唤醒', dur: 1.8, rev: 'hall', loud: -17, jit: 0.02, duck: [-5, 1.6], mduck: [-5, 1.6] }, (K, T, t) => {
  const o = K.bus(-0.25, 0.4);
  T.swell(o, t, 0.6, 0.15, -12, 12);
  T.arp(o, t + 0.55, [0, 4, 7, 12, 16, 19], 0.06, 0.32, 1.2, 0.93);
  T.pad(o, t + 0.55, [-12, -5, 4, 9], 0.1, 1.2, 0.05, 0.8);
  T.sparkle(o, t + 0.6, 1.0, 0.07, 24, 26, 40);
});

/* —— 演出 —— */
def({ id: 'sh.victory', cat: 'show', label: '胜利短乐句', dur: 2.6, rev: 'hall', loud: -15, variants: 2, bus: 'sfx', max: 1, jit: 0, duck: [-9, 2.6], mduck: [-14, 2.6] }, (K, T, t, v) => {
  const o = K.bus(0, 0.3);
  const mel = v === 'b' ? [[0, 7], [0.14, 9], [0.28, 12], [0.42, 16], [0.62, 19]] : [[0, 0], [0.13, 4], [0.26, 7], [0.48, 12]];
  mel.forEach(([dt, n], i) => T.ping(o, t + dt, n, 0.42, i === mel.length - 1 ? 2.2 : 0.9));
  const last = mel[mel.length - 1][0];
  T.ping(o, t + last, -12, 0.3, 2.4); T.ping(o, t + last, -5, 0.2, 2.2);
  T.pad(K.bus(0, 0.3), t + last, [-12, -5, 4, 9, 14], 0.12, 1.9, 0.08, 1.2);
  T.sparkle(K.bus(0, 0.4), t + last, 1.6, 0.07, 22, 26, 42);
});
def({ id: 'sh.defeat', cat: 'show', label: '失败短乐句', dur: 3.0, rev: 'hall', loud: -18, max: 1, jit: 0, duck: [-9, 3], mduck: [-14, 3] }, (K, T, t) => {
  const o = K.bus(0, 0.35);
  [[0, 7], [0.32, 5], [0.64, 3], [1.0, -2]].forEach(([dt, n], i) => T.ping(o, t + dt, n, 0.38, i === 3 ? 2 : 1.1));
  T.pad(o, t + 0.9, [-14, -7, -2, 3], 0.13, 2.0, 0.4, 1.2);
  K.thump(o, { t: t + 1.0, f0: 70, f1: 35, len: 1.0, amp: 0.35 });
});
def({ id: 'sh.warp', cat: 'show', label: '跃迁 地图→战斗 2.4s', dur: 2.6, rev: 'hall', loud: -14, max: 1, jit: 0, duck: [-12, 2.4], mduck: [-10, 2.4] }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  // 0–1.9 s：被虫洞吸入（越来越快、越来越高）
  T.swell(o, t, 1.85, 0.2, -24, 19);
  K.whoosh(o, { t, len: 1.9, amp: 0.4, f0: 150, f1: 6000, q: 1.6, peak: 0.95 });
  const g = K.ctx.createGain(); g.gain.value = 0.7; g.connect(o);
  const fl = K.lfo(g.gain, t, t + 1.95, 2, 0.3);
  fl.frequency.setValueAtTime(2, t); fl.frequency.exponentialRampToValueAtTime(22, t + 1.9);   // 加速的脉动
  K.tone(g, { t, f: N(-36), f1: N(-12), gt: 1.9, type: 'sawtooth', amp: 0.12, a: 1.6, rel: 0.25 });
  // 1.9 s：穿出 —— 气压 + 低频
  const out = t + 1.92;
  K.thump(o, { t: out, f0: 90, f1: 30, len: 0.8, amp: 0.8 });
  K.noise(o, { t: out, dur: 0.6, color: 'pink', amp: 0.45, a: 0.003, tau: 0.12, filters: [{ type: 'lowpass', f: 5000, f1: 300, ft: 0.4 }] });
  T.ping(o, out + 0.02, 0, 0.3, 1.2); T.ping(o, out + 0.02, 7, 0.25, 1.2);
  T.sparkle(o, out + 0.05, 0.45, 0.07, 26, 26, 40);
});
def({ id: 'sh.bossIntro', cat: 'show', label: '首领登场（无切入时）', dur: 3.2, rev: 'hall', loud: -13, max: 1, jit: 0, duck: [-12, 3.2], mduck: [-10, 3.2] }, (K, T, t) => {
  const o = K.bus(0.25, 0.4);
  K.thump(o, { t, f0: 80, f1: 28, len: 1.6, amp: 0.85 });
  K.noise(o, { t, dur: 1.4, color: 'brown', amp: 0.6, a: 0.005, tau: 0.4, filters: [{ type: 'lowpass', f: 400 }] });
  T.ping(o, t, -24, 0.4, 3); T.ping(o, t + 0.01, -18, 0.25, 2.6);   // 低沉的脉冲 + 三全音
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.Q.value = 3;
  lp.frequency.setValueAtTime(200, t + 0.6); lp.frequency.exponentialRampToValueAtTime(2600, t + 2.4); lp.connect(o);
  for (const [n, d] of [[-26, -8], [-26, 8], [-19, 0], [-14, 0]]) K.tone(lp, { t: t + 0.6, f: N(n), type: 'sawtooth', det: d, amp: 0.12, a: 1.4, hold: 0.4, rel: 0.8 });
  K.thump(o, { t: t + 2.4, f0: 100, f1: 30, len: 0.8, amp: 0.7 });
  K.crack(o, t + 2.4, 0.3);
  T.sparkle(o, t + 2.42, 0.6, 0.05, 16, 20, 34);
});

/* —— 切入演出（src/render/cutin）：分三段按切入的实际时间轴放（开播 → 色带落定 / 命中帧 hitT / 收场 dur − 200 ms），不做成整段一个缓冲 —— */
def({ id: 'sh.cutIn', cat: 'show', label: '切入 · 色带切入', dur: 0.45, rev: 'hall', loud: -19, max: 2, jit: 0.1, hit: 0.27 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  K.whoosh(o, { t, len: 0.3, amp: 0.5, f0: 600, f1: 5200, q: 1.6, peak: 0.85 });
  T.zap(o, t + 0.05, -12, 12, 0.22, 0.12);
  K.tick(o, t + 0.27, 0.3, 2500);   // 色带落定
  K.thump(o, { t: t + 0.27, f0: 200, f1: 90, len: 0.12, amp: 0.3 });
});
def({ id: 'sh.cutHit', cat: 'show', label: '切入 · 命中帧', dur: 1.3, rev: 'hall', loud: -15, max: 2, jit: 0.05, hit: 0.12 }, (K, T, t) => {
  const o = K.bus(0, 0.35), hit = t + 0.12;
  T.swell(o, t, 0.12, 0.12, 0, 19);
  K.crack(o, hit, 0.4);
  K.thump(o, { t: hit, f0: 140, f1: 45, len: 0.5, amp: 0.7 });
  [0, 7, 12, 19].forEach((n, i) => T.ping(K.bus((i - 1.5) * 0.25, 0.4), hit + i * 0.008, n, 0.28, 1.1));
  T.sparkle(o, hit + 0.03, 0.7, 0.06, 22, 24, 40);
});
def({ id: 'sh.cutHitBig', cat: 'show', label: '切入 · 合体技 / 首领命中', dur: 2.2, rev: 'hall', loud: -12, max: 1, jit: 0, hit: 0.3, duck: [-6, 1.5] }, (K, T, t) => {
  const o = K.bus(0, 0.4), hit = t + 0.3;
  T.swell(o, t, 0.3, 0.18, -12, 19);
  T.boom(o, hit, 0.9, 1.3);
  K.crack(o, hit, 0.45);
  [-12, -5, 4, 9, 16, 21].forEach((n, i) => T.ping(K.bus((i - 2.5) * 0.18, 0.45), hit + i * 0.01, n, 0.26, 1.8));
  T.sparkle(K.bus(0, 0.5), hit + 0.05, 1.2, 0.08, 26, 22, 40);
});
def({ id: 'sh.cutOut', cat: 'show', label: '切入 · 收场', dur: 0.4, rev: 'hall', loud: -24, max: 2, jit: 0.1, hit: 0 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  K.whoosh(o, { t, len: 0.25, amp: 0.4, f0: 4500, f1: 800, q: 1.4, peak: 0.4 });
  T.ping(o, t + 0.15, 7, 0.15, 0.4);
});

/* ===================================================================== atk 包：特效配方母题对应的音效（紧随 core 渲染）
 * 由 src/audio/card_sfx.js 按卡的特效配方（vfx_recipes.js）查表：枪口焰 → 开火、玫瑰火 → 燃响、满月 → 长剑鸣…… */
const atk = (o, build) => def(Object.assign({ pack: 'atk', cat: 'atk', rev: 'hall', hit: 0 }, o), build);
atk({ id: 'bt.pierce', rev: 'room', label: '突刺', dur: 0.45, loud: -18, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(-0.05, 0.18);
  T.blade(o, t, 0.28, 34);
  K.whoosh(o, { t, len: 0.12, amp: 0.4, f0: 2000, f1: 7000, q: 2, peak: 0.1 });
  K.tone(o, { t, f: N(7), f1: N(19), gt: 0.06, type: 'sawtooth', amp: 0.08, a: 0.001, tau: 0.04 });
});
atk({ id: 'bt.intercept', rev: 'room', label: '菲尔 · 迎击（开枪 + 半路对撞）', dur: 0.7, loud: -16, jit: 0.3, group: 'intercept', max: 2 }, (K, T, t) => {   // v1.8（特效美术 2026-11-22）
  shot(K, T, t, -0.2, 0.5, 1);
  const o = K.bus(0, 0.25);
  K.crack(o, t + 0.1, 0.4);
  K.thump(o, { t: t + 0.1, f0: 220, f1: 90, len: 0.22, amp: 0.5 });
  K.whoosh(o, { t: t + 0.1, len: 0.25, amp: 0.25, f0: 4000, f1: 900, q: 1.4, peak: 0.1 });
});
atk({ id: 'bt.bash', rev: 'room', label: '盾击', dur: 0.6, loud: -16, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0.1, 0.2);
  K.thump(o, { t, f0: 180, f1: 60, len: 0.3, amp: 0.8 });
  T.clink(o, t, 0.4, 0);
  K.noise(o, { t, dur: 0.15, color: 'pink', amp: 0.4, a: 0.001, tau: 0.04, filters: [{ type: 'lowpass', f: 1800 }] });
});
atk({ id: 'bt.crescent', rev: 'room', label: '月牙剑弧', dur: 0.9, loud: -17, jit: 0.3 }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  T.blade(o, t, 0.3, 26);
  K.whoosh(o, { t, len: 0.32, amp: 0.4, f0: 4000, f1: 900, q: 2.2, peak: 0.12 });
  T.zap(o, t + 0.02, 7, 19, 0.2, 0.08);
  T.ping(o, t + 0.03, 14, 0.25, 0.9);
});
/** 满月：长剑鸣（金属剑身的长共鸣：锯齿过极窄带通 + 轻颤音）+ 低和弦 + 亚低频 */
atk({ id: 'bt.fullMoon', label: '满月 · 长剑鸣', dur: 2.6, loud: -13, max: 1, jit: 0.02, duck: [-5, 1.5], mduck: [-6, 1.2] }, (K, T, t) => {
  const o = K.bus(0, 0.4);
  T.blade(o, t, 0.35, 31);
  K.thump(o, { t, f0: 90, f1: 32, len: 1.0, amp: 0.6 });
  for (const [n, amp, q] of [[19, 0.5, 28], [31, 0.25, 34], [26, 0.18, 30]]) {
    const bp = bq(K.ctx); bp.type = 'bandpass'; bp.frequency.value = N(n); bp.Q.value = q; bp.connect(o);
    K.lfo(bp.frequency, t, t + 2.4, 5.5, N(n) * 0.004);
    K.tone(bp, { t, f: N(n - 24), type: 'sawtooth', amp, a: 0.004, tau: 0.6 });
    K.noise(bp, { t, dur: 0.05, amp: amp * 0.6, a: 0.0005, tau: 0.01 });
  }
  T.pad(K.bus(0, 0.35), t + 0.05, [-12, -5, 4, 9], 0.1, 1.8, 0.05, 1.2);
  T.sparkle(K.bus(0, 0.45), t + 0.1, 1.2, 0.05, 18, 24, 40);
});
atk({ id: 'bt.meteor', label: '流星坠落', dur: 1.1, loud: -15, jit: 0.3, hit: 0.16 }, (K, T, t) => {
  const o = K.bus(0.25, 0.3), hit = t + 0.16;
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(1200, hit); lp.Q.value = 3; lp.connect(o);
  K.tone(lp, { t, f: N(19), f1: N(-5), gt: 0.16, type: 'sawtooth', amp: 0.18, a: 0.01, hold: 0.14, rel: 0.03 });
  K.whoosh(o, { t, len: 0.17, amp: 0.4, f0: 6000, f1: 900, q: 1.2, peak: 0.85 });
  T.boom(o, hit, 0.6, 0.6);
  K.crack(o, hit, 0.35);
  T.sparkle(o, hit + 0.02, 0.5, 0.06, 22, 24, 40);
});
atk({ id: 'bt.meteorRain', label: '流星雨', dur: 1.4, loud: -14, max: 2, jit: 0.2, hit: 0.16 }, (K, T, t) => {
  const o = K.bus(0.3, 0.35);
  [0, 0.1, 0.22, 0.31].forEach((dt, i) => {
    const s = K.bus(0.1 + i * 0.12, 0.3), hit = t + dt + 0.16;
    K.whoosh(s, { t: t + dt, len: 0.17, amp: 0.3, f0: 6000, f1: 900, q: 1.2, peak: 0.85 });
    K.thump(s, { t: hit, f0: 140, f1: 45, len: 0.3, amp: 0.5 });
    K.crack(s, hit, 0.22);
  });
  T.sparkle(o, t + 0.2, 0.6, 0.06, 26, 24, 40);
});
atk({ id: 'bt.radiant', label: '晨光 / 极光', dur: 1.1, loud: -17, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(0.1, 0.35);
  T.zap(o, t, 0, 24, 0.1, 0.12);
  K.whoosh(o, { t, len: 0.4, amp: 0.3, f0: 1200, f1: 7000, q: 1.6, peak: 0.25 });
  [0, 4, 7, 12, 16].forEach((n, i) => T.ping(o, t + 0.02 + i * 0.025, n, 0.22, 1.0));
  T.sparkle(o, t + 0.05, 0.6, 0.05, 22, 26, 40);
});
atk({ id: 'bt.flameHit', rev: 'room', label: '火焰命中', dur: 0.6, loud: -19, group: 'flameHit', max: 3, gap: 0.04, jit: 0.5 }, (K, T, t) => {
  const o = K.bus(0.3, 0.2);
  K.thump(o, { t, f0: 150, f1: 60, len: 0.25, amp: 0.5 });
  T.fire(o, t, 0.35, 0.5);
  K.noise(o, { t, dur: 0.12, color: 'pink', amp: 0.4, a: 0.001, tau: 0.03, filters: [{ type: 'lowpass', f: 2500, f1: 600, ft: 0.1 }] });
});
atk({ id: 'bt.blast', label: '爆破', dur: 1.1, loud: -14, max: 2, jit: 0.3, duck: [-3, 0.6] }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  T.boom(o, t, 0.85, 0.9);
  K.crack(o, t, 0.5);
  T.fire(o, t + 0.02, 0.6, 0.45, 2600);
});
/** 玫瑰火：燃响（低沉的"轰"绽开 + 噼啪 + 花瓣的扑簌 + 暖和弦） */
atk({ id: 'bt.rose', label: '玫瑰火 · 燃响', dur: 1.7, loud: -14, max: 1, jit: 0.05, mduck: [-5, 1] }, (K, T, t) => {
  const o = K.bus(0.25, 0.35);
  K.whoosh(o, { t, len: 0.35, amp: 0.55, f0: 200, f1: 1400, q: 0.9, peak: 0.3, color: 'brown' });
  K.thump(o, { t, f0: 120, f1: 40, len: 0.6, amp: 0.6 });
  T.fire(o, t + 0.02, 1.0, 0.55, 3000);
  const fl = K.ctx.createGain(); fl.gain.value = 0.5; fl.connect(o);
  K.lfo(fl.gain, t + 0.15, t + 0.9, 17, 0.45);   // 花瓣扑簌
  K.noise(fl, { t: t + 0.15, dur: 0.7, amp: 0.25, a: 0.05, rel: 0.4, hold: 0.2, filters: [{ type: 'bandpass', f: 2600, q: 1.5 }] });
  [-12, -5, 2, 9].forEach((n, i) => T.ping(o, t + 0.08 + i * 0.02, n, 0.2, 1.2));
});
atk({ id: 'bt.flameWhoosh', rev: 'room', label: '焰尾弹道', dur: 0.35, loud: -22, group: 'tracer', max: 2, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0, 0.15);
  K.whoosh(o, { t, len: 0.12, amp: 0.5, f0: 500, f1: 2500, q: 0.9, peak: 0.5, color: 'pink' });
  K.crackle(o, t, 0.15, 0.3, 3000);
});
atk({ id: 'bt.flare', rev: 'room', label: '照明弹', dur: 0.8, loud: -20, jit: 0.3 }, (K, T, t) => {
  const o = K.bus(0.1, 0.25);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 4; lp.connect(o);
  K.tone(lp, { t, f: N(12), f1: N(24), gt: 0.2, type: 'sawtooth', amp: 0.12, a: 0.01, tau: 0.12 });
  K.noise(o, { t, dur: 0.5, amp: 0.25, a: 0.01, rel: 0.4, hold: 0.05, filters: [{ type: 'highpass', f: 3000 }] });
  K.thump(o, { t: t + 0.2, f0: 220, f1: 90, len: 0.2, amp: 0.4 });
});
atk({ id: 'bt.casing', label: '弹壳落地', dur: 0.5, loud: -28, group: 'casing', max: 2, jit: 0.6, rev: 'room' }, (K, T, t) => {
  const o = K.bus(-0.3, 0.08);
  for (const [dt, a] of [[0.18, 0.5], [0.27, 0.35], [0.33, 0.22]]) {
    K.noise(o, { t: t + dt, dur: 0.05, amp: a, a: 0.0003, tau: 0.012, filters: [{ type: 'bandpass', f: 5200, q: 12 }] });
    K.noise(o, { t: t + dt + 0.002, dur: 0.04, amp: a * 0.6, a: 0.0003, tau: 0.008, filters: [{ type: 'bandpass', f: 3900, q: 10 }] });
  }
});
atk({ id: 'bt.cylinder', label: '转轮', dur: 0.5, loud: -24, jit: 0.3, rev: 'room' }, (K, T, t) => {
  const o = K.bus(-0.2, 0.08);
  for (let i = 0; i < 6; i++) K.noise(o, { t: t + i * 0.03, dur: 0.02, amp: 0.3, a: 0.0003, tau: 0.003, filters: [{ type: 'bandpass', f: 1700 + i * 120, q: 4 }] });
  T.clink(o, t + 0.2, 0.4, 2);
});
atk({ id: 'bt.duoStrike', rev: 'room', label: '双人斩', dur: 0.9, loud: -16, jit: 0.2 }, (K, T, t) => {
  T.blade(K.bus(-0.3, 0.25), t, 0.25, 31);
  T.blade(K.bus(0.3, 0.25), t + 0.03, 0.25, 26);
  const o = K.bus(0, 0.3);
  K.thump(o, { t, f0: 150, f1: 50, len: 0.35, amp: 0.5 });
  T.ping(o, t + 0.03, 0, 0.25, 0.9); T.ping(o, t + 0.03, 7, 0.22, 0.9);
});
atk({ id: 'bt.duoBurst', label: '双色交汇', dur: 1.5, loud: -13, max: 1, jit: 0.1, duck: [-4, 1] }, (K, T, t) => {
  T.zap(K.bus(-0.5, 0.3), t, -5, 12, 0.15, 0.12);
  T.zap(K.bus(0.5, 0.3), t + 0.03, 0, 16, 0.15, 0.12);
  const o = K.bus(0, 0.4);
  T.boom(o, t + 0.15, 0.7, 0.9);
  [-12, 0, 7, 12, 16].forEach((n, i) => T.ping(K.bus((i - 2) * 0.25, 0.4), t + 0.15 + i * 0.01, n, 0.24, 1.3));
});
atk({ id: 'bt.spray', rev: 'room', label: '散射', dur: 0.8, loud: -15, jit: 0.3 }, (K, T, t) => {
  for (let i = 0; i < 5; i++) K.crack(K.bus(-0.3 + i * 0.15, 0.18), t + K.R() * 0.06, 0.3);
  const o = K.bus(0, 0.2);
  K.thump(o, { t, f0: 160, f1: 55, len: 0.25, amp: 0.6 });
  K.whoosh(o, { t, len: 0.2, amp: 0.3, f0: 1200, f1: 5000, q: 0.8, peak: 0.2 });
});
atk({ id: 'bt.barrage', rev: 'room', label: '弹幕', dur: 1.1, loud: -14, max: 2, jit: 0.3 }, (K, T, t) => {
  for (let i = 0; i < 6; i++) shot(K, T, t + i * 0.07 + K.R() * 0.01, i % 2 ? 0.1 : 0.35, 0.45 * (1 - i * 0.06), 0.8);
});
atk({ id: 'bt.ringSweep', rev: 'room', label: '星环横扫', dur: 0.9, loud: -17, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.2, 0.3);
  const ph = K.phaser(o, t, t + 0.7, 3, 900, 700);
  K.whoosh(ph, { t, len: 0.4, amp: 0.5, f0: 700, f1: 3200, q: 1.3, peak: 0.5 });
  T.ping(o, t + 0.05, 12, 0.25, 0.8);
  K.thump(o, { t: t + 0.05, f0: 160, f1: 70, len: 0.25, amp: 0.35 });
});
atk({ id: 'bt.starburst', label: '星爆', dur: 1.1, loud: -16, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.25, 0.35);
  T.zap(o, t, 0, 19, 0.08, 0.15);
  K.crack(o, t, 0.25);
  K.thump(o, { t, f0: 140, f1: 50, len: 0.35, amp: 0.45 });
  [7, 12, 16].forEach((n) => T.ping(o, t + 0.02, n, 0.22, 0.9));
  T.sparkle(o, t + 0.02, 0.6, 0.08, 34, 24, 40);
});
atk({ id: 'bt.aura', rev: 'room', label: '能力 · 蓄起', dur: 1.2, loud: -21, cat: 'cast', jit: 0.1 }, (K, T, t) => {
  const o = K.bus(-0.2, 0.35);
  T.charge(o, t, 0.45, 0.14, -12, 7);
  T.ping(o, t + 0.45, 7, 0.3, 0.9); T.ping(o, t + 0.45, 12, 0.25, 0.9);
  T.sparkle(o, t + 0.46, 0.4, 0.04, 16, 26, 38);
});
atk({ id: 'bt.dial', label: '星盘拨动', dur: 0.7, loud: -22, cat: 'cast', jit: 0.2, rev: 'room' }, (K, T, t) => {
  const o = K.bus(-0.2, 0.15);
  for (let i = 0; i < 5; i++) K.noise(o, { t: t + i * 0.06, dur: 0.025, amp: 0.3 - i * 0.03, a: 0.0003, tau: 0.004, filters: [{ type: 'bandpass', f: 2200, q: 5 }] });
  T.clink(o, t + 0.3, 0.3, 7);
  T.ping(o, t + 0.31, 12, 0.22, 0.6);
});
atk({ id: 'bt.scope', label: '瞄准锁定', dur: 0.5, loud: -23, cat: 'cast', jit: 0.05, rev: 'room' }, (K, T, t) => {
  const o = K.bus(0, 0.1);
  T.ping(o, t, 14, 0.3, 0.25); T.ping(o, t + 0.09, 21, 0.3, 0.35);
  K.tick(o, t + 0.09, 0.2, 3500);
});
atk({ id: 'bt.heatWave', rev: 'room', label: '热浪', dur: 1.0, loud: -17, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.2, 0.3);
  K.whoosh(o, { t, len: 0.5, amp: 0.5, f0: 300, f1: 2000, q: 0.9, peak: 0.4, color: 'pink' });
  T.fire(o, t + 0.05, 0.7, 0.4);
});
atk({ id: 'bt.purify', rev: 'room', label: '净化 / 拂去', dur: 0.9, loud: -21, cat: 'cast', jit: 0.1 }, (K, T, t) => {
  const o = K.bus(0, 0.35);
  K.noise(o, { t, dur: 0.35, amp: 0.3, a: 0.3, rel: 0.04, filters: [{ type: 'highpass', f: 1500, f1: 6000, ft: 0.3 }] });
  [7, 12, 19].forEach((n, i) => T.ping(o, t + 0.3 + i * 0.03, n, 0.22, 0.8));
});
atk({ id: 'bt.mote', rev: 'room', label: '星芒飞出', dur: 0.4, loud: -25, cat: 'cast', group: 'mote', max: 2, jit: 0.3 }, (K, T, t) => {
  const o = K.bus(0, 0.2);
  T.zap(o, t, 7, 19, 0.06, 0.1);
  T.ping(o, t + 0.05, 19, 0.2, 0.5);
});
atk({ id: 'bt.gather', rev: 'room', label: '聚星', dur: 0.8, loud: -21, cat: 'cast', jit: 0.1 }, (K, T, t) => {
  const o = K.bus(-0.2, 0.3);
  T.swell(o, t, 0.35, 0.12, -12, 12);
  T.ping(o, t + 0.33, 12, 0.3, 0.7);
});
atk({ id: 'bt.stardust', rev: 'room', label: '星尘收尾', dur: 0.6, loud: -24, jit: 0.2 }, (K, T, t) => {
  T.sparkle(K.bus(0.2, 0.35), t, 0.4, 0.06, 18, 26, 40);
});
atk({ id: 'bt.brand', rev: 'room', label: '星印烙下', dur: 0.8, loud: -19, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.25, 0.25);
  K.noise(o, { t, dur: 0.5, amp: 0.3, a: 0.003, hold: 0.05, rel: 0.4, filters: [{ type: 'highpass', f: 3000 }] });
  K.thump(o, { t, f0: 200, f1: 80, len: 0.2, amp: 0.45 });
  T.ping(o, t + 0.01, 2, 0.3, 0.8);
});

/* ===================================================================== meta 包：剧情、星录、联机、流派星座（紧随 core 渲染） */
const meta = (o, build) => def(Object.assign({ pack: 'meta', cat: 'ui', bus: 'ui' }, o), build);
meta({ id: 'st.type', label: '剧情 · 逐字', dur: 0.12, loud: -36, group: 'type', max: 2, gap: 0.03, jit: 0.8 }, (K, T, t) => {
  const o = K.bus(0, 0.04); K.tick(o, t, 0.2, 3200); T.ping(o, t, 12, 0.12, 0.15);
});
meta({ id: 'st.line', label: '剧情 · 下一句', dur: 0.5, loud: -29, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.12); T.ping(o, t, 9, 0.25, 0.4); T.ping(o, t + 0.06, 14, 0.2, 0.5);
});
meta({ id: 'st.open', label: '剧情 · 对话框打开', dur: 0.7, loud: -27, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.2);
  K.whoosh(o, { t, len: 0.3, amp: 0.25, f0: 500, f1: 2600, q: 1.2, peak: 0.6 });
  T.ping(o, t + 0.25, 7, 0.25, 0.7); T.ping(o, t + 0.25, -5, 0.2, 0.8);
});
meta({ id: 'st.close', label: '剧情 · 对话框关闭', dur: 0.5, loud: -29, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.15);
  K.whoosh(o, { t, len: 0.22, amp: 0.25, f0: 2600, f1: 500, q: 1.2, peak: 0.35 });
  T.ping(o, t + 0.16, 2, 0.2, 0.5);
});
meta({ id: 'cx.open', label: '星录 · 打开', dur: 0.9, loud: -24, rev: 'hall', jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  K.whoosh(o, { t, len: 0.3, amp: 0.3, f0: 600, f1: 3600, q: 1.3, peak: 0.6 });
  T.arp(o, t + 0.22, [0, 4, 7], 0.08, 0.3, 0.9, 0.92);
  T.sparkle(o, t + 0.3, 0.4, 0.04, 14, 26, 38);
});
meta({ id: 'cx.unlock', label: '星录 · 新条目点亮', dur: 1.1, loud: -20, rev: 'hall', jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  T.zap(o, t, 0, 12, 0.08, 0.12);
  [7, 12, 16].forEach((n, i) => T.ping(o, t + 0.07 + i * 0.03, n, 0.3, 1.0));
  T.sparkle(o, t + 0.1, 0.6, 0.06, 22, 26, 40);
});
meta({ id: 'net.join', label: '联机 · 搭档加入', dur: 1.0, loud: -22, rev: 'hall', jit: 0.02 }, (K, T, t) => {
  T.ping(K.bus(-0.4, 0.3), t, 7, 0.35, 0.6);
  T.ping(K.bus(0.4, 0.3), t + 0.12, 14, 0.35, 0.8);
  T.zap(K.bus(0, 0.3), t + 0.12, 0, 12, 0.08, 0.08);
});
meta({ id: 'net.drop', label: '联机 · 断线', dur: 1.0, loud: -21, rev: 'hall', jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.25);
  T.zap(o, t, 12, -12, 0.3, 0.15);
  K.crackle(o, t, 0.4, 0.35, 2500);
  T.ping(o, t + 0.25, -5, 0.2, 0.6);
});
meta({ id: 'net.nudge', label: '联机 · 催一下', dur: 0.45, loud: -22, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.1); T.key(o, t, 0.5, 2); T.key(o, t + 0.11, 0.45, 2);
});
meta({ id: 'ui.cstForm', label: '流派星座成型', dur: 1.4, loud: -19, rev: 'hall', jit: 0.02, mduck: [-3, 1] }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  T.arp(o, t, [0, 4, 7, 12], 0.07, 0.35, 0.9, 0.95);
  T.zap(o, t + 0.28, 0, 19, 0.12, 0.1);
  [12, 16, 19].forEach((n) => T.ping(o, t + 0.32, n, 0.24, 1.2));
  T.sparkle(o, t + 0.34, 0.7, 0.06, 22, 26, 40);
});

/* ===================================================================== const 包：首领星位盘 + 合体技（首领战才用；进入任何一幕时渲染） */
const cst = (o, build) => def(Object.assign({ pack: 'const', cat: 'const', rev: 'hall' }, o), build);
cst({ id: 'cs.open', label: '星位盘 · 展开', dur: 1.2, loud: -19, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0.2, 0.35);
  T.swell(o, t, 0.4, 0.12, -12, 12);
  T.arp(o, t + 0.35, [0, 4, 7, 9, 12], 0.06, 0.3, 0.8, 0.95);
});
cst({ id: 'cs.light', rev: 'room', label: '星位盘 · 点亮一颗', dur: 0.6, loud: -22, group: 'csLight', max: 3, gap: 0.05, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  T.zap(o, t, 7, 14, 0.04, 0.08);
  T.ping(o, t + 0.02, 14, 0.4, 0.6);
  K.tick(o, t, 0.15, 3200);
});
cst({ id: 'cs.form', label: '星位盘 · 连星成立', dur: 1.3, loud: -16, max: 2, jit: 0.02, mduck: [-3, 0.8] }, (K, T, t) => {
  const o = K.bus(0.2, 0.35);
  T.zap(o, t, 0, 19, 0.12, 0.14);
  K.thump(o, { t: t + 0.1, f0: 180, f1: 70, len: 0.3, amp: 0.4 });
  [0, 7, 12, 16].forEach((n, i) => T.ping(K.bus(0.2 + (i - 1.5) * 0.15, 0.35), t + 0.1 + i * 0.012, n, 0.28, 1.1));
  T.sparkle(o, t + 0.12, 0.6, 0.06, 24, 26, 40);
});
cst({ id: 'cs.unlock', label: '星位盘 · 合体技解锁', dur: 1.8, loud: -14, max: 1, jit: 0, mduck: [-5, 1.4] }, (K, T, t) => {
  const o = K.bus(0, 0.4);
  T.swell(o, t, 0.35, 0.14, -5, 19);
  T.boom(o, t + 0.35, 0.5, 0.7);
  [-12, 0, 7, 12, 16, 19].forEach((n, i) => T.ping(K.bus((i - 2.5) * 0.18, 0.4), t + 0.35 + i * 0.015, n, 0.26, 1.4));
  T.sparkle(o, t + 0.38, 0.9, 0.07, 26, 24, 40);
});
cst({ id: 'cs.fade', rev: 'room', label: '星位盘 · 亮星熄灭', dur: 0.8, loud: -28, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.2, 0.3);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000, t); lp.frequency.exponentialRampToValueAtTime(500, t + 0.5); lp.connect(o);
  T.ping(lp, t, 12, 0.25, 0.6); T.ping(lp, t + 0.08, 7, 0.22, 0.6);
  K.whoosh(o, { t, len: 0.3, amp: 0.2, f0: 3000, f1: 600, q: 1, peak: 0.2 });
});
cst({ id: 'cs.charge', label: '合体技 · 蓄力（一人按下）', dur: 1.3, loud: -19, max: 2, jit: 0.02 }, (K, T, t) => {
  const o = K.bus(0, 0.35);
  T.charge(o, t, 1.0, 0.16, -12, 7);
  K.tick(o, t, 0.25, 2500);
  T.ping(o, t + 1.0, 7, 0.25, 0.6);
});
cst({ id: 'cs.comboFire', label: '合体技 · 发动（无切入时）', dur: 2.6, loud: -11, max: 1, jit: 0, hit: 0.35, duck: [-8, 2], mduck: [-12, 2] }, (K, T, t) => {
  const o = K.bus(0, 0.4), hit = t + 0.35;
  T.swell(o, t, 0.35, 0.18, -12, 19);
  T.boom(o, hit, 0.95, 1.4);
  K.crack(o, hit, 0.5);
  [-12, 0, 7, 12, 16, 19].forEach((n, i) => T.ping(K.bus((i - 2.5) * 0.2, 0.45), hit + i * 0.012, n, 0.28, 1.8));
  T.sparkle(K.bus(0, 0.5), hit + 0.05, 1.3, 0.09, 30, 22, 40);
});
cst({ id: 'cs.block', rev: 'room', label: '星位被孢子盖住', dur: 0.5, loud: -24, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.2);
  K.thump(o, { t, f0: 160, f1: 70, len: 0.2, amp: 0.5 });
  K.noise(o, { t, dur: 0.2, color: 'pink', amp: 0.3, a: 0.004, tau: 0.05, filters: [{ type: 'lowpass', f: 700 }] });
});
cst({ id: 'cs.reveal', rev: 'room', label: '暗星盘 · 星位显形', dur: 0.8, loud: -26, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(0.2, 0.4);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.connect(o);
  T.ping(lp, t, 16, 0.25, 0.9);
  T.sparkle(o, t + 0.02, 0.4, 0.03, 10, 26, 38);
});

/* ===================================================================== act2 包：第二幕 暮阶星（护阵、鸣钟、同缆、钩子、灯火 / 熄灯） */
const a2 = (o, build) => def(Object.assign({ pack: 'act2', cat: 'act', rev: 'hall' }, o), build);
a2({ id: 'a2.guard', label: '护阵 · 伤害被吸掉一半', dur: 0.7, loud: -20, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.35, 0.25);
  K.thump(o, { t, f0: 220, f1: 90, len: 0.25, amp: 0.6 });
  K.noise(o, { t, dur: 0.3, color: 'pink', amp: 0.4, a: 0.002, tau: 0.08, filters: [{ type: 'lowpass', f: 600 }] });
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(o);   // 被闷住的一声
  T.ping(lp, t, -5, 0.3, 0.6);
  T.zap(o, t, 7, -5, 0.08, 0.08);
});
a2({ id: 'a2.bellTick', label: '钟律 · 钟数 −1', dur: 0.9, loud: -21, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.35, 0.3);
  K.noise(o, { t, dur: 0.03, amp: 0.45, a: 0.0003, tau: 0.005, filters: [{ type: 'bandpass', f: 1800, q: 5 }] });
  K.noise(o, { t: t + 0.14, dur: 0.03, amp: 0.35, a: 0.0003, tau: 0.005, filters: [{ type: 'bandpass', f: 1400, q: 5 }] });
  K.thump(o, { t: t + 0.14, f0: 140, f1: 80, len: 0.3, amp: 0.5 });
  T.bell(o, t + 0.14, -12, 0.08, 0.35);   // 钟里的一点余震
});
a2({ id: 'a2.bellToll', label: '✦ 鸣钟', dur: 3.4, loud: -13, max: 1, jit: 0, duck: [-8, 2.5], mduck: [-8, 2.5] }, (K, T, t) => {
  const o = K.bus(0.3, 0.45);
  K.thump(o, { t, f0: 90, f1: 32, len: 1.2, amp: 0.7 });
  K.noise(o, { t, dur: 0.6, color: 'brown', amp: 0.5, a: 0.002, tau: 0.2, filters: [{ type: 'lowpass', f: 500 }] });
  T.bell(o, t, -17, 0.5, 1.2);           // 石钟：低、暗
  T.bell(o, t + 1.3, -17, 0.22, 0.9);    // 回荡
  T.drone(o, t + 0.2, 2.4, 0.08, -29);
});
a2({ id: 'a2.cable', label: '同缆 · 搭档一起挨', dur: 0.9, loud: -18, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(-0.2, 0.25);
  const bp = bq(K.ctx); bp.type = 'bandpass'; bp.frequency.value = 220; bp.Q.value = 6; bp.connect(o);
  K.tone(bp, { t, f: N(-17), f1: N(-20), gt: 0.4, type: 'sawtooth', amp: 0.6, a: 0.002, tau: 0.18 });   // 缆绳"嘣"
  const am = K.ctx.createGain(); am.gain.value = 0.5; am.connect(o);
  K.lfo(am.gain, t, t + 0.6, 26, 0.45);   // 绷紧的吱嘎
  K.noise(am, { t, dur: 0.5, amp: 0.35, a: 0.02, rel: 0.3, hold: 0.1, filters: [{ type: 'bandpass', f: 420, q: 3 }] });
  K.thump(o, { t, f0: 150, f1: 60, len: 0.3, amp: 0.45 });
});
a2({ id: 'a2.hook', label: '钩子 · 绞盘拉紧', dur: 1.0, loud: -18, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.25);
  for (let i = 0; i < 8; i++) K.noise(o, { t: t + 0.5 * (1 - Math.pow(0.82, i)) * 1.3, dur: 0.02, amp: 0.3, a: 0.0003, tau: 0.004, filters: [{ type: 'bandpass', f: 1300, q: 4 }] });
  for (let i = 0; i < 4; i++) K.noise(o, { t: t + 0.55 + i * 0.05 + K.R() * 0.02, dur: 0.06, amp: 0.25, a: 0.0003, tau: 0.02, filters: [{ type: 'bandpass', f: 3200 + i * 300, q: 9 }] });   // 链条
  K.tone(o, { t: t + 0.5, f: 70, f1: 50, gt: 0.4, type: 'sawtooth', amp: 0.12, a: 0.02, tau: 0.2 });
  K.thump(o, { t: t + 0.55, f0: 130, f1: 55, len: 0.35, amp: 0.5 });
});
a2({ id: 'a2.lampOut', label: '熄灯', dur: 0.8, loud: -19, jit: 0.15 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  K.noise(o, { t, dur: 0.4, color: 'pink', amp: 0.5, a: 0.01, tau: 0.12, filters: [{ type: 'lowpass', f: 1200, f1: 300, ft: 0.3 }] });
  T.zap(o, t, 12, -5, 0.2, 0.1);
  K.noise(o, { t: t + 0.05, dur: 0.3, amp: 0.15, a: 0.01, tau: 0.1, filters: [{ type: 'highpass', f: 4000 }] });
});
a2({ id: 'a2.lampOn', label: '点灯', dur: 0.8, loud: -22, jit: 0.15 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  K.noise(o, { t, dur: 0.25, color: 'pink', amp: 0.4, a: 0.02, tau: 0.08, filters: [{ type: 'bandpass', f: 600, f1: 1600, ft: 0.15, q: 0.8 }] });
  T.ping(o, t + 0.05, 9, 0.25, 0.6);
  K.crackle(o, t + 0.02, 0.25, 0.2, 3000);
});
a2({ id: 'a2.lampBurst', label: '灯笼精 · 爆灯', dur: 1.0, loud: -16, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  K.crack(o, t, 0.45);
  T.fire(o, t, 0.5, 0.45);
  T.arp(o, t + 0.05, [12, 7, 2], 0.05, 0.25, 0.6, 0.9);
});

/* ===================================================================== act3 包：第三幕 渊冰星（状态牌、拂除、暗域、冰裂、霜痕、拖拽） */
const a3 = (o, build) => def(Object.assign({ pack: 'act3', cat: 'act', rev: 'hall' }, o), build);
a3({ id: 'a3.statusCard', label: '状态牌塞进弃牌堆', dur: 0.8, loud: -20, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.3);
  K.whoosh(o, { t, len: 0.15, amp: 0.4, f0: 3000, f1: 800, q: 1, peak: 0.6 });
  K.tick(o, t + 0.14, 0.3, 1800);
  T.glass(o, t + 0.15, 19, 0.12, 0.5);   // 冰屑（冻伤 / 炫目 / 回声各自变调播）
  K.noise(o, { t: t + 0.14, dur: 0.3, amp: 0.15, a: 0.005, tau: 0.08, filters: [{ type: 'highpass', f: 5000 }] });
});
a3({ id: 'a3.purge', label: '拂除', dur: 0.8, loud: -21, jit: 0.15 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.3);
  K.noise(o, { t, dur: 0.3, amp: 0.4, color: 'white', shape: (p, t0, a) => { p.setValueAtTime(0, t0); p.linearRampToValueAtTime(a, t0 + 0.1); p.linearRampToValueAtTime(0, t0 + 0.28); }, filters: [{ type: 'bandpass', f: 2500, f1: 6000, ft: 0.25, q: 1.2 }] });
  T.zap(o, t + 0.12, 12, -5, 0.18, 0.08);
  T.sparkle(o, t + 0.15, 0.4, 0.05, 18, 24, 38);
});
a3({ id: 'a3.darkReveal', label: '暗域 · 亮起一列', dur: 1.4, loud: -25, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0, 0.5);
  T.swell(o, t, 0.6, 0.06, -24, 0);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(o);
  [0.35, 0.55, 0.8].forEach((dt, i) => K.tone(lp, { t: t + dt, f: N(pent(8 + i * 2) - 12), amp: 0.18, a: 0.04, tau: 0.25 }));   // 冷蓝荧光点：慢起音的水下光点
});
a3({ id: 'a3.iceCrack', label: '冰裂', dur: 1.5, loud: -14, max: 1, jit: 0.1, duck: [-4, 1] }, (K, T, t) => {
  const o = K.bus(0.25, 0.4);
  [0, 0.03, 0.07].forEach((dt, i) => K.noise(o, { t: t + dt, dur: 0.05, amp: 0.6 - i * 0.12, a: 0.0002, tau: 0.004, filters: [{ type: 'highpass', f: 1800 }] }));
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 220; lp.connect(o);
  K.tone(lp, { t, f: 90, f1: 52, gt: 0.8, type: 'sawtooth', amp: 0.5, a: 0.01, tau: 0.35 });   // 冰层的低吟
  K.thump(o, { t, f0: 120, f1: 40, len: 0.6, amp: 0.55 });
  T.glass(o, t + 0.02, 7, 0.25, 0.6); T.glass(o, t + 0.06, 14, 0.18, 0.4); T.glass(o, t + 0.11, 19, 0.12, 0.3);
});
a3({ id: 'a3.iceChip', label: '冰甲受击', dur: 0.6, loud: -19, group: 'iceChip', max: 2, gap: 0.05, jit: 0.4 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  K.noise(o, { t, dur: 0.04, amp: 0.5, a: 0.0002, tau: 0.004, filters: [{ type: 'highpass', f: 2000 }] });
  T.glass(o, t + 0.005, 16, 0.18, 0.4);
  K.thump(o, { t, f0: 160, f1: 70, len: 0.2, amp: 0.35 });
});
a3({ id: 'a3.frost', label: '霜痕 · 结晶', dur: 0.9, loud: -20, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(0.3, 0.35);
  K.noise(o, { t, dur: 0.4, amp: 0.2, a: 0.15, rel: 0.2, hold: 0.02, filters: [{ type: 'highpass', f: 4500 }] });
  T.glass(o, t + 0.12, 19, 0.2, 0.5); T.glass(o, t + 0.18, 26, 0.14, 0.4);
});
a3({ id: 'a3.drag', label: '拖拽 · 触须拉走', dur: 1.0, loud: -19, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.1, 0.3);
  const am = K.ctx.createGain(); am.gain.value = 0.6; am.connect(o);
  K.lfo(am.gain, t, t + 0.8, 12, 0.35);
  K.noise(am, { t, dur: 0.7, color: 'pink', amp: 0.5, a: 0.05, rel: 0.4, hold: 0.15, filters: [{ type: 'bandpass', f: 320, f1: 150, ft: 0.6, q: 1.5 }] });
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 300; lp.connect(o);
  K.tone(lp, { t, f: N(-26), f1: N(-31), gt: 0.6, type: 'sawtooth', amp: 0.4, a: 0.05, tau: 0.25 });
  K.thump(o, { t: t + 0.55, f0: 260, f1: 120, len: 0.1, amp: 0.3 });   // 吸附的"啵"
});
a3({ id: 'a3.pullBack', label: '拉回来', dur: 0.9, loud: -21, jit: 0.1 }, (K, T, t) => {
  const o = K.bus(-0.2, 0.3);
  T.swell(o, t, 0.25, 0.1, -12, 7);
  T.ping(o, t + 0.24, 0, 0.3, 0.6); T.ping(o, t + 0.3, 12, 0.28, 0.7);
  K.thump(o, { t: t + 0.24, f0: 180, f1: 80, len: 0.2, amp: 0.4 });
});

/* —— 合体技加强 / 首领破防（特效美术 2026-11-22，接音效接口；const 包）：预兆在合体技切入收场时、冲击在合体伤害落点（+ 飞行 0.16 s）、碎裂在合体技清格挡那一刻 —— */
cst({ id: 'cs.comboTell', label: '合体技 · 预兆（两人同时起势）', dur: 1.0, loud: -18, max: 1, jit: 0 }, (K, T, t) => {
  const o = K.bus(0, 0.45);
  T.swell(o, t, 0.34, 0.12, -14, 12);
  T.ping(K.bus(-0.3, 0.4), t + 0.06, 7, 0.24, 0.8); T.ping(K.bus(0.3, 0.4), t + 0.12, 12, 0.24, 0.8);
  K.whoosh(o, { t: t + 0.1, len: 0.26, amp: 0.4, f0: 600, f1: 3200, q: 1.2, peak: 0.85 });
});
cst({ id: 'cs.comboHit', label: '合体技 · 命中加层', dur: 2.4, loud: -11, max: 1, jit: 0, duck: [-8, 1.6], mduck: [-12, 1.6] }, (K, T, t) => {
  const o = K.bus(0, 0.5);
  T.boom(o, t, 1.0, 1.5);
  K.crack(o, t, 0.6);
  [-12, -5, 0, 7, 12, 19].forEach((n, i) => T.ping(K.bus((i - 2.5) * 0.22, 0.5), t + 0.02 + i * 0.014, n, 0.26, 1.9));
  T.zap(o, t, 24, -12, 0.3, 0.16);
  T.sparkle(K.bus(0, 0.5), t + 0.08, 1.1, 0.08, 26, 22, 38);
});
cst({ id: 'cs.shieldBreak', label: '首领 · 护盾碎裂', dur: 1.3, loud: -14, max: 2, jit: 0.1, duck: [-4, 0.8] }, (K, T, t) => {
  const o = K.bus(0.3, 0.4);
  K.crack(o, t, 0.6);
  K.thump(o, { t, f0: 210, f1: 55, len: 0.5, amp: 0.7 });
  K.crackle(o, t + 0.01, 0.4, 0.5, 2600, 1.6);
  for (let i = 0; i < 5; i++) K.noise(o, { t: t + 0.03 + i * 0.03, dur: 0.06, amp: 0.3, a: 0.0005, tau: 0.012, filters: [{ type: 'bandpass', f: 2200 + i * 500, q: 3 }] });
  T.zap(o, t + 0.02, 12, -17, 0.22, 0.14);
});
cst({ id: 'cs.expose', label: '首领 · 破绽亮起', dur: 1.0, loud: -20, max: 1, jit: 0 }, (K, T, t) => {
  const o = K.bus(0.3, 0.45);
  T.ping(o, t, 14, 0.26, 0.6); T.ping(o, t + 0.28, 19, 0.22, 0.7);
  K.noise(o, { t, dur: 0.3, amp: 0.15, a: 0.05, rel: 0.2, hold: 0.04, filters: [{ type: 'bandpass', f: 1800, f1: 3600, ft: 0.25, q: 2 }] });
});

/* —— v1.8 合体技种类 / 星障 / 失衡（特效美术 2026-11-22；事件名见 doc/twin-spire/dev/音效接入_v2.md §12）—— */
cst({ id: 'cs.lockBind', label: '星锁 · 星链锁缚', dur: 1.2, loud: -15, max: 1, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.2, 0.45);
  for (let i = 0; i < 3; i++) T.clink(K.bus(0.2 + i * 0.1, 0.3), t + i * 0.06, 0.4, 7 + i * 5);
  T.swell(o, t, 0.25, 0.1, 0, 19);
  K.thump(o, { t: t + 0.18, f0: 180, f1: 70, len: 0.3, amp: 0.5 });
});
cst({ id: 'cs.burstFire', label: '焚星 · 爆燃', dur: 1.5, loud: -13, max: 1, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.2, 0.45);
  T.fire(o, t, 0.8, 0.5, 2600);
  T.boom(o, t + 0.02, 0.55, 0.9);
  K.crackle(o, t + 0.05, 0.6, 0.45, 2000, 1.3);
});
cst({ id: 'cs.wardUp', label: '首领 · 星障展开 / 重聚', dur: 1.1, loud: -20, max: 1, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.3, 0.45);
  T.swell(o, t, 0.4, 0.1, -12, 2);
  for (let i = 0; i < 4; i++) T.clink(K.bus(0.3, 0.3), t + 0.12 + i * 0.05, 0.22, -5 + i * 2);
});
cst({ id: 'cs.wardChip', label: '首领 · 星障被削', dur: 0.6, loud: -20, group: 'wardChip', max: 2, jit: 0.2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  K.crack(o, t, 0.35);
  T.clink(o, t + 0.01, 0.3, 2);
});
cst({ id: 'cs.daze', label: '首领 · 失衡', dur: 1.0, loud: -19, max: 1, jit: 0.05 }, (K, T, t) => {
  const o = K.bus(0.3, 0.4);
  K.thump(o, { t, f0: 160, f1: 60, len: 0.3, amp: 0.5 });
  [12, 16, 19].forEach((n, i) => T.ping(K.bus(0.3, 0.35), t + 0.1 + i * 0.07, n, 0.18, 0.5));
});

/* ===================================================================== 敌人 / 首领出招（特效美术 2026-11-21；src/audio/enemy_sfx.js 由敌人特效配方推出）
 * atk 包（紧随 core 渲染）。② 魔导科技语言：能量扫频 / 低频推力 / 滤波噪声，不用玻璃 / 钟模态。敌方声像偏右（+0.3），冲击按落点（hit = 0 或命中那一下）。 */
const foe = (o, build) => def(Object.assign({ pack: 'atk', cat: 'enemy', rev: 'hall', hit: 0, jit: 0.25 }, o), build);
foe({ id: 'en.charge', label: '敌人 · 蓄力（预兆）', dur: 0.8, loud: -21, max: 2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.3);
  T.charge(o, t, 0.42, 0.1, -17, 2);
  K.noise(o, { t, dur: 0.5, color: 'pink', amp: 0.3, a: 0.4, rel: 0.08, filters: [{ type: 'bandpass', f: 300, f1: 1800, ft: 0.45, q: 2 }] });
});
foe({ id: 'en.lock', label: '敌人 · 锁定', dur: 0.6, loud: -23 }, (K, T, t) => {
  const o = K.bus(0.25, 0.2);
  T.key(o, t, 0.3, -5);
  T.zap(o, t + 0.05, 5, 12, 0.06, 0.12);
  T.ping(o, t + 0.11, 2, 0.24, 0.45); T.ping(o, t + 0.2, 2, 0.18, 0.4);
});
foe({ id: 'en.sigil', label: '敌人 · 刻环 / 召唤', dur: 1.1, loud: -22 }, (K, T, t) => {
  const o = K.bus(0.3, 0.4);
  T.swell(o, t, 0.5, 0.09, -19, -7);
  K.thump(o, { t: t + 0.45, f0: 150, f1: 70, len: 0.3, amp: 0.4 });
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 600; lp.connect(o);
  K.tone(lp, { t, f: N(-24), type: 'sawtooth', amp: 0.18, a: 0.3, hold: 0.25, rel: 0.4 });
});
foe({ id: 'en.windup', label: '敌人 · 蓄势（拉弓 / 抬臂 / 盘绕）', dur: 0.55, loud: -21 }, (K, T, t) => {
  const o = K.bus(0.3, 0.2);
  K.whoosh(o, { t, len: 0.34, amp: 0.6, f0: 280, f1: 2600, q: 1.3, peak: 0.85 });
  K.thump(o, { t: t + 0.3, f0: 200, f1: 110, len: 0.12, amp: 0.25 });
});
foe({ id: 'en.ring', label: '敌人 · 声纹 / 脉冲环', dur: 1.2, loud: -19, max: 2 }, (K, T, t) => {
  const o = K.bus(0.3, 0.45);
  K.thump(o, { t, f0: 140, f1: 55, len: 0.45, amp: 0.45 });
  T.ping(o, t, -12, 0.32, 0.8); T.ping(o, t + 0.09, -7, 0.26, 0.8); T.ping(o, t + 0.18, -5, 0.2, 0.9);
});
foe({ id: 'en.awaken', label: '首领 · 苏醒（转阶段）', dur: 2.2, loud: -14, max: 1, jit: 0, duck: [-6, 1.4], mduck: [-6, 1.4] }, (K, T, t) => {
  const o = K.bus(0.25, 0.5);
  T.swell(o, t, 0.6, 0.12, -24, -5);
  T.boom(o, t + 0.55, 0.5, 1.1);
  T.pad(o, t + 0.5, [-17, -12, -5], 0.12, 1.5, 0.15, 0.8);
});
foe({ id: 'en.bolt', label: '敌人 · 弹 / 落雨（出手）', dur: 0.45, loud: -20, max: 3, gap: 0.04 }, (K, T, t) => {
  const o = K.bus(0.25, 0.15);
  K.whoosh(o, { t, len: 0.16, amp: 0.55, f0: 900, f1: 3800, q: 1.6, peak: 0.25 });
  K.tick(o, t, 0.25, 3000);
});
foe({ id: 'en.beam', label: '敌人 · 光束', dur: 0.8, loud: -16, max: 2 }, (K, T, t) => {
  const o = K.bus(0.2, 0.3);
  T.zap(o, t, 14, -10, 0.22, 0.3);
  K.noise(o, { t, dur: 0.4, amp: 0.4, a: 0.004, hold: 0.12, rel: 0.22, filters: [{ type: 'bandpass', f: 2400, f1: 900, ft: 0.35, q: 1.4 }] });
  K.thump(o, { t, f0: 170, f1: 60, len: 0.35, amp: 0.5 });
});
foe({ id: 'en.whip', label: '敌人 · 鞭 / 触须 / 锁链', dur: 0.5, loud: -17, hit: 0.1 }, (K, T, t) => {
  const o = K.bus(0.15, 0.2);
  K.whoosh(o, { t, len: 0.11, amp: 0.5, f0: 500, f1: 3200, q: 1.4, peak: 0.9 });
  K.crack(o, t + 0.1, 0.5);
  K.thump(o, { t: t + 0.1, f0: 190, f1: 80, len: 0.16, amp: 0.35 });
});
foe({ id: 'en.dive', label: '敌人 · 俯冲 / 砸落', dur: 1.1, loud: -15, hit: 0.24, max: 2 }, (K, T, t) => {
  const o = K.bus(0.15, 0.35);
  K.whoosh(o, { t, len: 0.26, amp: 0.6, f0: 3500, f1: 400, q: 1.1, peak: 0.8 });
  T.boom(o, t + 0.24, 0.5, 0.8);
});
foe({ id: 'en.claw', label: '敌人 · 爪痕', dur: 0.5, loud: -17, max: 3 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.2);
  for (let i = 0; i < 3; i++) K.noise(o, { t: t + i * 0.025, dur: 0.09, amp: 0.45, a: 0.002, tau: 0.03, filters: [{ type: 'bandpass', f: 4200 - i * 600, f1: 1800, ft: 0.08, q: 2.2 }] });
  K.thump(o, { t, f0: 160, f1: 70, len: 0.18, amp: 0.35 });
});
foe({ id: 'en.slash', label: '敌人 · 斩弧 / 突刺 / 交叉', dur: 0.55, loud: -17, max: 3 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.22);
  T.blade(o, t, 0.24, 22);
  K.whoosh(o, { t: t - 0.0, len: 0.14, amp: 0.4, f0: 1600, f1: 5200, q: 1.8, peak: 0.15 });
  K.thump(o, { t, f0: 150, f1: 65, len: 0.2, amp: 0.3 });
});
foe({ id: 'en.bite', label: '敌人 · 咬合', dur: 0.55, loud: -16, max: 2 }, (K, T, t) => {
  const o = K.bus(-0.1, 0.2);
  K.thump(o, { t, f0: 170, f1: 55, len: 0.3, amp: 0.7 });
  K.noise(o, { t, dur: 0.06, amp: 0.5, a: 0.0005, tau: 0.01, filters: [{ type: 'bandpass', f: 1400, q: 1.5 }] });
  K.crackle(o, t + 0.01, 0.16, 0.35, 1800, 1.4);
  K.tick(o, t + 0.035, 0.3, 2500);
});
foe({ id: 'en.crush', label: '敌人 · 砸地 / 地刺', dur: 0.9, loud: -14, max: 2 }, (K, T, t) => {
  const o = K.bus(0, 0.3);
  T.boom(o, t, 0.45, 0.7);
  K.crackle(o, t + 0.02, 0.35, 0.35, 1600, 1.2);
  K.noise(o, { t, dur: 0.08, amp: 0.4, a: 0.0005, tau: 0.015, filters: [{ type: 'bandpass', f: 900, q: 1 }] });
});
foe({ id: 'en.implode', label: '敌人 · 内爆 / 吸 / 复生', dur: 0.75, loud: -18, hit: 0.2, max: 2 }, (K, T, t) => {
  const o = K.bus(0.1, 0.3);
  K.noise(o, { t, dur: 0.22, color: 'pink', amp: 0.5, shape: (p, t0, amp) => { p.setValueAtTime(0.0001, t0); p.exponentialRampToValueAtTime(amp, t0 + 0.2); p.linearRampToValueAtTime(0, t0 + 0.22); }, filters: [{ type: 'bandpass', f: 3000, f1: 400, ft: 0.2, q: 1.6 }] });
  K.thump(o, { t: t + 0.2, f0: 160, f1: 50, len: 0.32, amp: 0.55 });
  T.zap(o, t + 0.2, 0, -12, 0.08, 0.12);
});
foe({ id: 'en.splash', label: '敌人 · 水花 / 孢雾', dur: 0.75, loud: -19, max: 2 }, (K, T, t) => {
  const o = K.bus(0.05, 0.3);
  K.noise(o, { t, dur: 0.4, amp: 0.45, a: 0.003, tau: 0.09, filters: [{ type: 'lowpass', f: 2200, f1: 700, ft: 0.3 }] });
  for (let i = 0; i < 4; i++) K.tone(o, { t: t + 0.03 + i * 0.045 + K.R() * 0.02, f: N(-5 + i * 3), f1: N(7 + i * 3), gt: 0.04, amp: 0.1, a: 0.002, tau: 0.03 });
  K.thump(o, { t, f0: 130, f1: 60, len: 0.2, amp: 0.3 });
});
foe({ id: 'en.blaze', label: '敌人 · 冥灯火', dur: 0.85, loud: -19, max: 2 }, (K, T, t) => {
  const o = K.bus(0.1, 0.3);
  T.fire(o, t, 0.55, 0.32, 1800);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 500; lp.connect(o);
  K.tone(lp, { t, f: N(-26), type: 'sawtooth', amp: 0.2, a: 0.04, hold: 0.2, rel: 0.3 });
});
foe({ id: 'en.wave', label: '敌人 · 地面波 / 风暴（全场）', dur: 1.4, loud: -16, max: 1 }, (K, T, t) => {
  const o = K.bus(0, 0.4);
  K.noise(o, { t, dur: 1.1, color: 'brown', amp: 0.6, a: 0.12, hold: 0.25, rel: 0.6, filters: [{ type: 'lowpass', f: 900, f1: 260, ft: 0.9 }] });
  K.whoosh(o, { t, len: 0.6, amp: 0.4, f0: 1800, f1: 300, q: 0.9, peak: 0.3 });
  K.thump(o, { t, f0: 110, f1: 40, len: 0.6, amp: 0.4 });
});
foe({ id: 'en.ult', label: '敌人大招加层', dur: 2.0, loud: -13, max: 1, jit: 0.05, duck: [-5, 1], mduck: [-6, 0.9] }, (K, T, t) => {
  const o = K.bus(0.15, 0.5);
  T.boom(o, t, 0.6, 1.3);
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 2; lp.connect(o);
  K.tone(lp, { t, f: N(-24), type: 'sawtooth', amp: 0.18, a: 0.01, hold: 0.4, rel: 0.9 });
  K.tone(lp, { t, f: N(-18), type: 'sawtooth', amp: 0.14, a: 0.01, hold: 0.4, rel: 0.9 });   // 三全音：不稳
  K.whoosh(o, { t: t + 0.02, len: 0.9, amp: 0.3, f0: 4000, f1: 250, q: 1.1, peak: 0.12 });
});

const SOUNDS = Object.freeze(S.map((d) => Object.freeze(d)));
/** 有 B 变体的音效默认用哪一版（制作人 2026-11-21：先全用 A，以后试听再换；运行时 / 设置 → 声音 → 音色细项 也可以切） */
const PICK = Object.freeze(Object.fromEntries(S.filter((d) => (d.variants || 1) > 1).map((d) => [d.id, 'a'])));

/* ===================================================================== 环境（循环）
 * 先渲染 len + xf 秒，尾部 xf 秒等功率交叉淡化到开头 → 无缝循环；所有周期性调制的周期都整除 len。
 * pack：menu 在 core（主菜单首次交互就要）；每一幕的地图 / 战斗环境在那一幕的包里（进入那一幕时才渲染）。 */
const AMBIENCE = Object.freeze([
  { id: 'menu', pack: 'core', label: '主菜单', len: 16, xf: 3, loud: -29, note: '慢和弦铺底 + 稀疏星点' },
  { id: 'fold', pack: 'act1', label: '第一幕战斗 · 折隙', len: 16, xf: 2.5, loud: -32, note: '虫洞低鸣 + 星丝微光' },
  { id: 'map', pack: 'act1', label: '第一幕地图 · 翠澜星潮汐草原', len: 24, xf: 3, loud: -31, note: '风 + 远处潮声 + 偶尔的风铃兽' },
  { id: 'fold2', pack: 'act2', label: '第二幕战斗 · 暮阶折隙', len: 16, xf: 2.5, loud: -32, note: '折隙低鸣 + 暖色呼吸 + 远处齿轮' },
  { id: 'map2', pack: 'act2', label: '第二幕地图 · 暮阶星黄昏城邦', len: 24, xf: 3, loud: -31, note: '黄昏暖风 + 风铃 + 远处机关 + 灯火低嗡' },
  { id: 'fold3', pack: 'act3', label: '第三幕战斗 · 渊冰折隙', len: 16, xf: 2.5, loud: -32, note: '深低频 + 冰裂 + 远处的鲸鸣' },
  { id: 'map3', pack: 'act3', label: '第三幕地图 · 渊冰星冰洋', len: 24, xf: 3, loud: -32, note: '冰下暗海的低频 + 冷风哨 + 冰裂 + 荧光点' },
  { id: 'fold4', pack: 'act4', label: '终幕战斗 · 织机之心', len: 16, xf: 2.5, loud: -32, note: '折隙低鸣 + 星潮涌动 + 织机梭声' },
  { id: 'map4', pack: 'act4', label: '终幕地图 · 织星者核心', len: 24, xf: 3, loud: -30, note: '星界和声 + 星潮 8 s 一涌 + 织机 3 s 一梭' },
].map((a) => Object.freeze(a)));

/** 折隙底子（第一幕战斗环境；其他幕的战斗环境在它上面加本幕的东西） */
function foldBase(K, T, o, total, L, end, R) {
  T.drone(o, 0, total, 0.16, -36);
  // 双音拍频：73.4 Hz 与 73.4 + 0.25 Hz，16 秒里转整数圈
  K.tone(o, { t: 0, f: N(-24), amp: 0.12, a: 1, hold: total, rel: 0.3 });
  K.tone(o, { t: 0, f: N(-24) + 0.25, amp: 0.12, a: 1, hold: total, rel: 0.3 });
  // 虫洞管腔：褐噪声低通，截止频率以 16 s 为周期呼吸
  const lp = bq(K.ctx); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 1.5; lp.connect(o);
  K.lfo(lp.frequency, 0, end, 1 / L, 160);
  K.noise(lp, { t: 0, dur: total, color: 'brown', amp: 0.5, a: 1, hold: total, rel: 0.2 });
  void R;
}

function buildAmbience(host, dst, id, themeId, total) {
  const R = rng(hashStr('amb|' + themeId + '|' + id));
  const K = kit(host, dst, R), T = themeKit(K, themeId);
  const A = AMBIENCE.find((a) => a.id === id), L = A.len, end = total;
  if (id === 'fold') {
    const o = K.bus(0, 0.35);
    foldBase(K, T, o, total, L, end, R);
    const bp = bq(K.ctx); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 5; bp.connect(o);
    K.lfo(bp.frequency, 0, end, 2 / L, 350);
    K.noise(bp, { t: 0, dur: total, color: 'pink', amp: 0.18, a: 1, hold: total, rel: 0.2 });
    // 星丝微光：稀疏的数据脉冲
    for (let tt = 0.4; tt < total - 0.6; tt += 0.9 + R() * 1.6) {
      const s = K.sub(o, tt + 1.2, (R() * 2 - 1) * 0.7);
      T.sparkle(s, tt, 0.3, 0.035, 6, 26, 42);
    }
  } else if (id === 'map') {
    const o = K.bus(0, 0.25);
    // 风：粉噪声带通，阵风包络是两个整除 24 s 的正弦之积
    const wg = K.ctx.createGain(); wg.gain.value = 0.55; wg.connect(o);
    K.lfo(wg.gain, 0, end, 1 / 12, 0.25); K.lfo(wg.gain, 0, end, 1 / 8, 0.15);
    const wb = bq(K.ctx); wb.type = 'bandpass'; wb.frequency.value = 650; wb.Q.value = 0.6; wb.connect(wg);
    K.lfo(wb.frequency, 0, end, 1 / 12, 250);
    K.noise(wb, { t: 0, dur: total, color: 'pink', amp: 0.55, a: 1, hold: total, rel: 0.2 });
    // 掠过草尖的细哨
    const wh = bq(K.ctx); wh.type = 'bandpass'; wh.frequency.value = 2300; wh.Q.value = 7; wh.connect(wg);
    K.lfo(wh.frequency, 0, end, 1 / 6, 500);
    K.noise(wh, { t: 0, dur: total, color: 'pink', amp: 0.12, a: 1, hold: total, rel: 0.2 });
    // 远处潮声：每 8 s 一浪（涨 3 s、退 5 s），低通 + 远混响
    const far = K.bus(0.2, 0.6, 1);
    for (let w = 0; w < total; w += 8) {   // 最后一浪（24 s 起）落在交叉淡化段，接回开头那一浪
      const wv = K.sub(far, w + 8.5), amp = 0.55 * (0.85 + 0.3 * R());
      K.noise(wv, { t: w, dur: 8.4, color: 'brown', amp, shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 3); p.linearRampToValueAtTime(0, tt + 8.3); }, filters: [{ type: 'lowpass', f: 650 }] });
      K.noise(wv, { t: w + 2.4, dur: 3.5, color: 'pink', amp: 0.08, shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 0.8); p.linearRampToValueAtTime(0, tt + 3.4); }, filters: [{ type: 'bandpass', f: 1800, q: 0.5 }] });
    }
    // 风铃兽的铃：每轮 3 处，一串 2–4 声（低能量脉冲，不是玻璃）
    for (const tt of [3.1, 11.6, 19.2]) {
      const s = K.sub(o, tt + 2.5, (R() * 2 - 1) * 0.6);
      const k0 = R.int(10, 13);
      for (let i = 0, n = R.int(2, 4); i < n; i++) T.ping(s, tt + i * (0.12 + R() * 0.1), pent(k0 + R.int(-1, 2)), 0.05, 0.8);
    }
  } else if (id === 'menu') {
    const o = K.bus(0, 0.4);
    // 两个和弦交替（D6 → Gadd9），每 8 s 一个，第 3 个回到 D6 落在循环接缝上
    const ch = [[-12, -5, 4, 11], [-17, -10, 2, 9]];
    for (let i = 0; i * 8 < total; i++) {
      const t0 = i * 8, s = K.sub(o, t0 + 11.5);
      T.pad(s, t0, ch[i % 2], 0.11, 11, 3, 3.5);
    }
    // 稀疏的旋律星点
    const mel = [[1.5, 16], [4.2, 14], [6.0, 9], [9.4, 19], [12.1, 16], [14.3, 11]];
    for (const [tt, n] of mel) if (tt < total) { const s = K.sub(o, tt + 2.5, (R() * 2 - 1) * 0.4); T.ping(s, tt, n, 0.07, 1.4); }
    K.noise(o, { t: 0, dur: total, color: 'pink', amp: 0.025, a: 1, hold: total, rel: 0.2, filters: [{ type: 'bandpass', f: 5000, q: 0.7 }] });
  } else if (id === 'map2') {
    // 暮阶星 · 黄昏城邦：暖风、灯火低嗡、风铃（真的风铃 → 管钟模态，轻且稀疏）、远处木石机关的棘轮与"咚"
    const o = K.bus(0, 0.3);
    const wg = K.ctx.createGain(); wg.gain.value = 0.5; wg.connect(o);
    K.lfo(wg.gain, 0, end, 1 / 12, 0.22); K.lfo(wg.gain, 0, end, 1 / 8, 0.12);
    const wb = bq(K.ctx); wb.type = 'bandpass'; wb.frequency.value = 480; wb.Q.value = 0.7; wb.connect(wg);
    K.lfo(wb.frequency, 0, end, 1 / 24, 180);
    K.noise(wb, { t: 0, dur: total, color: 'pink', amp: 0.5, a: 1, hold: total, rel: 0.2 });
    const hl = bq(K.ctx); hl.type = 'lowpass'; hl.frequency.value = 180; hl.connect(o);
    for (const d of [-5, 5]) K.tone(hl, { t: 0, f: N(-24), type: 'sawtooth', det: d, amp: 0.08, a: 1, hold: total, rel: 0.2 });
    for (const tt of [2.3, 10.4, 17.8]) {
      const s = K.sub(o, tt + 3.2, (R() * 2 - 1) * 0.6);
      const k0 = R.int(9, 12);
      for (let i = 0, n = R.int(3, 5); i < n; i++) T.glass(s, tt + i * (0.14 + R() * 0.12), pent(k0 + R.int(-1, 2)) - 12, 0.03, 0.9);
    }
    const far = K.bus(0.3, 0.7, 0.8);
    for (const tt of [5.0, 13.0, 21.0]) {
      const s = K.sub(far, tt + 2.4, (R() * 2 - 1) * 0.5);
      const n = R.int(6, 10);
      for (let i = 0; i < n; i++) K.noise(s, { t: tt + i / 12, dur: 0.03, amp: 0.25 * (0.7 + 0.3 * R()), a: 0.0005, tau: 0.006, filters: [{ type: 'bandpass', f: 1500, q: 3 }] });
      K.thump(s, { t: tt + n / 12 + 0.1, f0: 120, f1: 70, len: 0.35, amp: 0.35 });
    }
  } else if (id === 'fold2') {
    const o = K.bus(0, 0.35);
    foldBase(K, T, o, total, L, end, R);
    const bp = bq(K.ctx); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 3; bp.connect(o);   // 暖色的呼吸
    K.lfo(bp.frequency, 0, end, 2 / L, 220);
    K.noise(bp, { t: 0, dur: total, color: 'pink', amp: 0.16, a: 1, hold: total, rel: 0.2 });
    for (const tt of [1, 5, 9, 13]) {   // 远处的齿轮：每 4 s 三下
      const s = K.sub(o, tt + 0.8, (R() * 2 - 1) * 0.6);
      for (let i = 0; i < 3; i++) K.noise(s, { t: tt + i * 0.1, dur: 0.03, amp: 0.12, a: 0.0005, tau: 0.006, filters: [{ type: 'bandpass', f: 1800, q: 4 }] });
    }
    T.glass(K.sub(o, 9.5, 0.4), 7.3, 9, 0.02, 1);
  } else if (id === 'map3') {
    // 渊冰星 · 冰洋：冰下暗海的极低频、冰下的风、冷风哨、稀疏的冰裂与冰层低吟、冷蓝荧光点（慢起音的水下光点）
    const o = K.bus(0, 0.35);
    const dg = K.ctx.createGain(); dg.gain.value = 0.8; dg.connect(o);
    K.lfo(dg.gain, 0, end, 1 / 24, 0.25);
    K.tone(dg, { t: 0, f: N(-48), amp: 0.35, a: 1, hold: total, rel: 0.2 });
    K.tone(dg, { t: 0, f: N(-41), amp: 0.2, a: 1, hold: total, rel: 0.2 });
    const lw = bq(K.ctx); lw.type = 'lowpass'; lw.frequency.value = 220; lw.connect(o);
    K.lfo(lw.frequency, 0, end, 1 / 12, 90);
    K.noise(lw, { t: 0, dur: total, color: 'brown', amp: 0.55, a: 1, hold: total, rel: 0.2 });
    const wh = bq(K.ctx); wh.type = 'bandpass'; wh.frequency.value = 1900; wh.Q.value = 9; wh.connect(o);
    K.lfo(wh.frequency, 0, end, 1 / 8, 400);
    K.noise(wh, { t: 0, dur: total, color: 'pink', amp: 0.07, a: 1, hold: total, rel: 0.2 });
    for (const tt of [3.4, 11.9, 18.6]) {
      const s = K.sub(o, tt + 1.4, (R() * 2 - 1) * 0.7);
      for (let i = 0, n = R.int(2, 3); i < n; i++) K.noise(s, { t: tt + i * 0.03, dur: 0.04, amp: 0.25, a: 0.0002, tau: 0.004, filters: [{ type: 'highpass', f: 1800 }] });
      const gl = bq(K.ctx); gl.type = 'lowpass'; gl.frequency.value = 200; gl.connect(s);
      K.tone(gl, { t: tt, f: 90, f1: 52, gt: 0.8, type: 'sawtooth', amp: 0.25, a: 0.02, tau: 0.3 });
    }
    const bl = bq(K.ctx); bl.type = 'lowpass'; bl.frequency.value = 1600; bl.connect(o);
    for (let tt = 0.8; tt < total - 1; tt += 1.6 + R() * 1.6) {
      const s = K.sub(bl, tt + 1.6, (R() * 2 - 1) * 0.8);
      K.tone(s, { t: tt, f: N(pent(R.int(8, 13)) - 12), amp: 0.03, a: 0.04, tau: 0.25 });
    }
  } else if (id === 'fold3') {
    const o = K.bus(0, 0.35);
    foldBase(K, T, o, total, L, end, R);
    K.tone(o, { t: 0, f: N(-48), amp: 0.25, a: 1, hold: total, rel: 0.2 });
    const wm = bq(K.ctx); wm.type = 'lowpass'; wm.frequency.value = 600; wm.connect(K.bus(0.4, 0.8, 0.8));   // 远处的鲸鸣
    const wt = K.tone(wm, { t: 6, f: 110, f1: 82, gt: 2.2, amp: 0.12, a: 0.5, hold: 1.4, rel: 0.8 });
    K.lfo(wt.osc.frequency, 6, 9, 4.5, 2);
    for (const tt of [2.5, 12.2]) {
      const s = K.sub(o, tt + 0.5, (R() * 2 - 1) * 0.6);
      for (let i = 0; i < 2; i++) K.noise(s, { t: tt + i * 0.04, dur: 0.04, amp: 0.18, a: 0.0002, tau: 0.004, filters: [{ type: 'highpass', f: 2000 }] });
    }
  } else if (id === 'map4') {
    // 织星者核心：星界和声铺底（两个五声和弦 8 s 交替）、星潮 8 s 一涌（涨 3 s 落 5 s）、织机每 3 s 一梭（左右交替）+ 打纬的"嗒"
    const o = K.bus(0, 0.35);
    const ch = [[-24, -12, -5, 4], [-24, -10, -3, 7]];
    for (let i = 0; i * 8 < total; i++) { const t0 = i * 8, s = K.sub(o, t0 + 11.5); T.pad(s, t0, ch[i % 2], 0.08, 11, 3, 3.5); }
    for (let w = 0; w < total; w += 8) {
      const s = K.sub(o, w + 8.5);
      K.noise(s, { t: w, dur: 8.4, color: 'pink', amp: 0.3, shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 3); p.linearRampToValueAtTime(0, tt + 8.3); }, filters: [{ type: 'bandpass', f: 300, f1: 2400, ft: 3, q: 0.8 }] });
    }
    for (let i = 0; i * 3 < total; i++) {
      const t0 = i * 3 + 1, s = K.sub(o, t0 + 0.8, i % 2 ? 0.5 : -0.5);
      K.noise(s, { t: t0, dur: 0.36, amp: 0.12, color: 'white', shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 0.2); p.linearRampToValueAtTime(0, tt + 0.35); }, filters: [{ type: 'bandpass', f: 1500, f1: 4500, ft: 0.35, q: 1.5 }] });
      K.thump(s, { t: t0 + 0.38, f0: 160, f1: 90, len: 0.15, amp: 0.12 });
      K.tick(s, t0 + 0.38, 0.05, 2200);
    }
  } else if (id === 'fold4') {
    const o = K.bus(0, 0.35);
    foldBase(K, T, o, total, L, end, R);
    for (let w = 0; w < total; w += 8) {
      const s = K.sub(o, w + 8.5);
      K.noise(s, { t: w, dur: 8.4, color: 'pink', amp: 0.18, shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 3); p.linearRampToValueAtTime(0, tt + 8.3); }, filters: [{ type: 'bandpass', f: 300, f1: 2000, ft: 3, q: 0.8 }] });
    }
    for (let i = 0; i * 4 < total; i++) {
      const t0 = i * 4 + 2, s = K.sub(o, t0 + 0.6, i % 2 ? 0.5 : -0.5);
      K.noise(s, { t: t0, dur: 0.36, amp: 0.07, color: 'white', shape: (p, tt, a) => { p.setValueAtTime(0, tt); p.linearRampToValueAtTime(a, tt + 0.2); p.linearRampToValueAtTime(0, tt + 0.35); }, filters: [{ type: 'bandpass', f: 1500, f1: 4500, ft: 0.35, q: 1.5 }] });
    }
  }
}

/** 在 t0 处排程一个音效；返回 true 表示找到配方 */
function buildSound(host, dst, id, variant, themeId, t0) {
  const d = SOUNDS.find((s) => s.id === id);
  if (!d) return false;
  const R = rng(hashStr(themeId + '|' + id + '|' + (variant || 'a')));
  const K = kit(host, dst, R), T = themeKit(K, themeId);
  d.build(K, T, t0, variant || 'a');
  return true;
}

export { THEMES, SOUNDS, PICK, AMBIENCE, buildSound, buildAmbience, buildReverb };
