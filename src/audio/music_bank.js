/* music_bank.js · twin-spire 程序配乐：曲目配方（乐谱生成 + 离线合成图）。独立 ES 模块，不 import 任何文件
 * （试听页 doc/twin-spire/audio/程序配乐_v1/ 用 tools/esm_to_global.mjs 转成经典脚本直接读）。
 *
 * 风格：宇宙 · 虫洞 · 奇幻 · 科技；音色和音效 ② 魔导科技同一家族（2 算子调频、滤波锯齿、节点混响），
 * 和声沿用音效的 D 大调五声（D E F# A B）：旋律、琶音、铃一律只取五声；和弦用五声里的音叠成挂留 / 加九和弦，
 * 低音根音只在 D 大调里取（D E F# G A B），所以和任意音效同时响都协和。失败短乐句按音效约定用小三度（B 小调色彩）破例。
 * 各幕：翠澜星 = 明亮的笛与拨弦；暮阶星（黄昏城邦）= 6/8 拨弦、框鼓、铜管、灯铃；渊冰星（冰洋）= 玻璃铃、低音持续、鲸歌滑音、无鼓；
 *       织星者核心（织机）= 十六分音符经纬交织的琶音、梭子声、合唱。首领战一份主题按幕换音色与速度（同一段"守门者"动机）。
 *
 * 无缝循环：乐谱是周期的（长度 L 秒，取整到 128 样本）；离线渲染 = 上一遍的最后 PRE 秒 + 完整一遍，取后面这一遍——混响 / 延迟 / 长音的尾巴来自预卷，
 * 正好是循环接回来的那部分，首尾逐样本连续（接缝台阶 ≤ −120 dBFS）。尾巴（混响 RT ≈ 2.6 s、最长的音 ≈ 5.3 s）短于 PRE。
 * 性能：离线上下文里按 1 秒窗口现建音符节点（suspend 回调里建下一窗、断开已结束的节点：knowledge/音频/坑.md #1），
 *       主线程每段只建约 1 秒的音符（几毫秒）；滤波器参数一律 k-rate（坑 #4）；混响用梳状 + 全通节点（坑 #2 #3）。
 *
 * 对外：TRACKS（曲目表）· scoreOf(id) → {L, bpm, layers: {base, top?}}（纯函数，node 单测直接测）· buildTrack(oac, id, layer) → layoutOf(id, sr) · layoutOf · LAYERS
 *       finishLoop / measure（后处理纯函数：取循环段、测峰值 / RMS / 接缝）· PENT / isPent。 */

/* ============================================================ 音高 */
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
/** D 大调五声的音级（相对 D）：D E F# A B。 */
const PENT = Object.freeze([0, 2, 4, 7, 9]);
/** midi 是不是 D 五声里的音。 */
const isPent = (m) => PENT.includes((((m - 62) % 12) + 12) % 12);
/** 第 deg 个五声音级（deg 0 = base，base 缺省 D4 = 62）。 */
const pent = (deg, base = 62) => { const o = Math.floor(deg / 5), k = ((deg % 5) + 5) % 5; return base + o * 12 + PENT[k]; };
/** 低音根音（D 大调内）。 */
const ROOT = { D: 38, E: 40, Fs: 42, G: 43, A: 45, B: 47 };
/** 和弦铺底（只用五声里的音：挂留 / 加九 / 七和弦，D 大调里任意叠都协和）。 */
const VOICE = { D: [62, 66, 69, 76], E: [64, 69, 71, 74], Fs: [66, 69, 71, 76], G: [59, 62, 66, 71], A: [57, 64, 69, 71], B: [59, 62, 66, 69] };

/* ============================================================ 种子随机（乐谱里的力度 / 点缀；同一首每次生成一样） */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ============================================================ 乐谱工具 */
/** 渲染采样率（与游戏 music.js、试听壳一致）。循环长度取整到 128 样本（一个渲染块，4 ms）的整数倍：
 *  ① 不是整数个样本时，第二遍的每个音相对采样网格偏一个小数样本，接回开头有亚样本相位跳；
 *  ② 不是 128 的整数倍时，按渲染块计算的节点（胶水压缩器的增益、k-rate 参数）在两遍里对齐方式不同，第二遍不再逐样本等于第一遍
 *     （实测：长度是 128 倍数的四首接缝误差 ≈ 0，其余 1–7）。速度因此改动 < 万分之三。 */
const SR = 32000, QUANT = 128;
function sheet(bpm, bars, meter, seed) {
  const L0 = (60 / bpm) * meter * bars, Lq = (Math.round((L0 * SR) / QUANT) * QUANT) / SR;
  const beat = Lq / (meter * bars), bar = beat * meter;
  const S = { bpm, beat, bar, bars, meter, L: bar * bars, layers: { base: [], top: [] }, R: rng(seed || 1) };
  /** 加一个音：layer、乐器、起点（秒）、midi（或 midi 数组 = 和弦）、时值（秒）、力度 0–1、声像 −1–1。 */
  S.n = (layer, i, t, m, d, v = 0.8, p = 0) => { if (t < 0 || t >= S.L - 1e-6) return; S.layers[layer].push({ i, t: +t.toFixed(5), m, d, v, p }); };
  S.at = (b, x = 0) => b * S.bar + x * S.beat;   // 第 b 小节第 x 拍（从 0 数）
  return S;
}
/** 按和弦进行铺底（每小节一个和弦）。 */
function padBars(S, layer, prog, i = 'pad', v = 0.55, beats) {
  for (let b = 0; b < S.bars; b++) { const c = prog[b % prog.length]; S.n(layer, i, S.at(b), VOICE[c], beats ? beats * S.beat : S.bar * 1.02, v, 0); }
}
/** 低音：每小节根音（pattern = 每拍的力度，0 = 空）。 */
function bassBars(S, layer, prog, pattern, i = 'bass', oct = 0, dur = 0.9) {
  for (let b = 0; b < S.bars; b++) {
    const r = ROOT[prog[b % prog.length]] + oct;
    pattern.forEach((v, k) => { if (v) S.n(layer, i, S.at(b) + k * (S.bar / pattern.length), r + (v > 1 ? 12 : 0), (S.bar / pattern.length) * dur, Math.min(1, v > 1 ? 0.8 : v), 0); });
  }
}
/** 鼓型：hits = { kick: 'x...x...', snare: '....x...' }（每个字符一格，格数 = 一小节的细分），全部小节重复（最后一小节可以换 fill）。 */
function drums(S, layer, hits, vel = {}, fill) {
  for (let b = 0; b < S.bars; b++) {
    const H = fill && b === S.bars - 1 ? Object.assign({}, hits, fill) : hits;
    for (const [i, pat] of Object.entries(H)) {
      const n = pat.length, step = S.bar / n;
      for (let k = 0; k < n; k++) {
        const c = pat[k];
        if (c === '.' || c === ' ') continue;
        const v = (vel[i] || 0.8) * (c === 'X' ? 1.15 : c === 'o' ? 0.55 : c === 'g' ? 0.3 : 1) * (0.92 + 0.16 * S.R());
        S.n(layer, i, S.at(b) + k * step, 0, step, Math.min(1, v), i === 'hat' || i === 'ohat' ? 0.25 : i === 'shuttle' ? (k % 2 ? 0.4 : -0.4) : 0);
      }
    }
  }
}
/** 旋律：notes = [[五声音级 | null, 拍数], …]，从第 b0 小节开始顺着排。 */
function melody(S, layer, i, b0, notes, base = 74, v = 0.8, p = 0, legato = 0.92) {
  let t = S.at(b0);
  for (const [deg, beats] of notes) { if (deg != null) S.n(layer, i, t, pent(deg, base - 12) + 12, beats * S.beat * legato, v, p); t += beats * S.beat; }
  return t;
}
/** 琶音：每小节按和弦音循环（16 分或 8 分），pattern 是和弦音下标序列。 */
function arp(S, layer, i, prog, per, pattern, oct = 12, v = 0.5, p = 0, from = 0, to) {
  for (let b = from; b < (to == null ? S.bars : to); b++) {
    const ch = VOICE[prog[b % prog.length]], step = S.bar / per;
    for (let k = 0; k < per; k++) { const idx = pattern[k % pattern.length]; if (idx == null) continue; S.n(layer, i, S.at(b) + k * step, ch[idx % ch.length] + oct + (idx >= ch.length ? 12 : 0), step * 1.6, v * (k % 4 === 0 ? 1 : 0.78), p); }
  }
}
/** 稀疏的高音点缀（只取五声；概率 prob 每格）。 */
function sparkle(S, layer, i, per, prob, lo, hi, v = 0.35) {
  for (let b = 0; b < S.bars; b++) for (let k = 0; k < per; k++) if (S.R() < prob) { const deg = lo + Math.floor(S.R() * (hi - lo + 1)); S.n(layer, i, S.at(b) + k * (S.bar / per), pent(deg, 74), 1.2, v * (0.7 + 0.3 * S.R()), S.R() * 1.2 - 0.6); }
}

/* ============================================================ 曲目（乐谱） */
const PROG = {
  home: ['D', 'B', 'G', 'A'], bright: ['D', 'G', 'B', 'A'], dusk: ['E', 'D', 'A', 'B'], ice: ['B', 'B', 'G', 'G', 'D', 'D', 'A', 'A'],
  loom: ['A', 'Fs', 'D', 'E'], fight: ['B', 'G', 'D', 'A'], elite: ['B', 'B', 'G', 'A'], boss: ['B', 'G', 'E', 'A'], rest: ['D', 'G', 'B', 'A'],
};
/** "归途"动机（主菜单、结局、胜利短乐句共用）：F# A B A | F# E D · | … */
const THEME = [[2, 1], [3, 1], [4, 1.5], [3, 0.5], [2, 1], [1, 1], [0, 2], [null, 2], [2, 1], [3, 1], [4, 1], [5, 1], [4, 1.5], [3, 0.5], [2, 3], [null, 1]];
/** "守门者"动机（首领战）：B A F# · E D E F# A · */
const BOSS = [[4, 1], [3, 1], [2, 1.5], [null, 0.5], [1, 0.5], [0, 0.5], [1, 0.5], [2, 0.5], [3, 2], [4, 1], [5, 1], [4, 0.5], [3, 0.5], [2, 1], [1, 2], [null, 2]];

const SCORES = {
  /** 主菜单：深空、慢、星盘的"归途"动机。 */
  menu() {
    const S = sheet(72, 8, 4, 11);
    padBars(S, 'base', PROG.home, 'pad', 0.5);
    bassBars(S, 'base', PROG.home, [0.6, 0, 0, 0], 'sub', 0, 3.6);
    melody(S, 'base', 'bell', 0, THEME, 74, 0.62, 0.1);
    melody(S, 'base', 'glass', 4, THEME.map(([d, b]) => [d == null ? null : d + 2, b]), 74, 0.42, -0.25);
    sparkle(S, 'base', 'glass', 8, 0.12, 5, 11, 0.24);
    S.n('base', 'swell', 0, 50, S.bar * 2, 0.35, 0);
    S.n('base', 'swell', S.at(4), 57, S.bar * 2, 0.3, 0);
    return S;
  },
  /** 第一幕 · 翠澜星：明亮的拨弦琶音 + 笛 + 轻鼓。 */
  map1() {
    const S = sheet(96, 8, 4, 21);
    padBars(S, 'base', PROG.bright, 'pad', 0.36);
    bassBars(S, 'base', PROG.bright, [0.7, 0, 0.45, 0], 'bass', 0, 0.8);
    arp(S, 'base', 'pluck', PROG.bright, 8, [0, 1, 2, 3, 2, 1, 3, 2], 0, 0.48, -0.2);
    drums(S, 'base', { kick: 'x...x...', hat: '.g.g.g.g.g.g.g.g', snare: '....o.......o...' }, { kick: 0.5, hat: 0.35, snare: 0.32 });
    melody(S, 'base', 'flute', 2, [[2, 1], [3, 1], [4, 2], [3, 1], [2, 1], [1, 2], [2, 1], [4, 1], [5, 2], [4, 1], [3, 1], [2, 2]], 74, 0.6, 0.15);
    melody(S, 'base', 'flute', 6, [[4, 1], [3, 1], [2, 1], [1, 1], [0, 3], [null, 1]], 74, 0.55, 0.15);
    sparkle(S, 'base', 'bell', 8, 0.06, 6, 10, 0.22);
    return S;
  },
  /** 第二幕 · 暮阶星（黄昏城邦）：6/8 拨弦、框鼓、铜管长音、灯铃。 */
  map2() {
    const S = sheet(168, 12, 6, 31);   // 八分音符 168，一小节 6 个八分 ≈ 2.14 s
    padBars(S, 'base', PROG.dusk, 'brass', 0.3);
    bassBars(S, 'base', PROG.dusk, [0.7, 0, 0, 0.5, 0, 0], 'bass', 0, 0.9);
    for (let b = 0; b < S.bars; b++) {
      const ch = VOICE[PROG.dusk[b % 4]];
      [[0, 0], [2, 1], [3, 2], [5, 3]].forEach(([k, i]) => S.n('base', 'lute', S.at(b, k), ch[i] - 12, S.beat * 2.2, 0.55 * (k ? 0.8 : 1), -0.15));
      if (b % 2) S.n('base', 'lute', S.at(b, 4), ch[2], S.beat * 1.5, 0.4, 0.2);
    }
    drums(S, 'base', { frame: 'x..o..', shaker: '.g.g.g' }, { frame: 0.55, shaker: 0.3 }, { frame: 'x.oxoo' });
    melody(S, 'base', 'horn', 4, [[1, 3], [2, 2], [3, 1], [4, 4], [3, 2], [2, 3], [1, 3], [0, 6]], 62, 0.42, 0.1);
    sparkle(S, 'base', 'lamp', 6, 0.08, 7, 12, 0.22);
    return S;
  },
  /** 第三幕 · 渊冰星（冰洋）：低音持续、玻璃铃、鲸歌滑音、没有鼓。 */
  map3() {
    const S = sheet(60, 8, 4, 41);
    for (let b = 0; b < 8; b += 2) { S.n('base', 'drone', S.at(b), [35, 42], S.bar * 2.05, 0.5, 0); }
    padBars(S, 'base', PROG.ice, 'choir', 0.28);
    melody(S, 'base', 'glass', 0, [[4, 2], [null, 1], [2, 1], [3, 3], [null, 1], [4, 1], [5, 1], [7, 2], [null, 4], [6, 2], [4, 2], [2, 4], [null, 4]], 62, 0.5, 0.2, 1);
    S.n('base', 'whale', S.at(2), [59, 64, 62], S.bar * 1.6, 0.36, -0.35);
    S.n('base', 'whale', S.at(6), [62, 57, 59], S.bar * 1.6, 0.32, 0.35);
    sparkle(S, 'base', 'glass', 8, 0.05, 9, 14, 0.16);
    S.n('base', 'shimmer', 0, 0, S.L, 0.3, 0);
    return S;
  },
  /** 终幕 · 织星者核心（织机）：经线上行、纬线下行，两条十六分音符交织；梭子声、合唱、四拍底鼓。 */
  map4() {
    const S = sheet(108, 12, 4, 51);
    padBars(S, 'base', PROG.loom, 'choir', 0.34);
    bassBars(S, 'base', PROG.loom, [0.6, 0, 0.4, 0], 'bass', 0, 0.9);
    for (let b = 0; b < S.bars; b++) {
      const ch = VOICE[PROG.loom[b % 4]], step = S.bar / 16;
      for (let k = 0; k < 16; k++) {
        const up = k % 2 === 0, idx = up ? (k / 2) % 4 : 3 - ((k - 1) / 2) % 4;
        S.n('base', 'arp', S.at(b) + k * step, ch[idx] + (up ? 12 : 0), step * 1.5, up ? 0.42 : 0.3, up ? -0.35 : 0.35);
      }
    }
    drums(S, 'base', { kick: 'x...x...x...x...', shuttle: '..x...x...x...x.' }, { kick: 0.42, shuttle: 0.4 });
    melody(S, 'base', 'lead', 4, THEME.slice(0, 8), 74, 0.42, 0);
    melody(S, 'base', 'lead', 8, THEME.slice(8), 74, 0.42, 0);
    return S;
  },
  /** 普通战：驱动的低音八分、鼓；第二层 = 主旋律 + 十六分镲 + 琶音（局势紧张时推上来）。 */
  battle() {
    const S = sheet(126, 8, 4, 61);
    bassBars(S, 'base', PROG.fight, [0.8, 0.5, 2, 0.5, 0.8, 0.5, 2, 0.5], 'synbass', -12, 0.8);
    drums(S, 'base', { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' }, { kick: 0.8, snare: 0.6, hat: 0.32 }, { snare: '....x.......xoxx' });
    padBars(S, 'base', PROG.fight, 'pad', 0.3, 0.5);
    for (let b = 0; b < S.bars; b++) S.n('base', 'stab', S.at(b, 2.5), VOICE[PROG.fight[b % 4]], S.beat * 0.4, 0.4, 0);
    melody(S, 'top', 'lead', 0, [[4, 1], [3, 0.5], [2, 0.5], [3, 1], [4, 1], [5, 1.5], [4, 0.5], [3, 2], [2, 1], [1, 0.5], [2, 0.5], [3, 1], [4, 1], [2, 3], [null, 1]], 74, 0.55, 0.1);
    melody(S, 'top', 'lead', 4, [[4, 1], [5, 0.5], [6, 0.5], [7, 2], [6, 1], [5, 1], [4, 2], [3, 1], [2, 1], [3, 1], [4, 1], [4, 3], [null, 1]], 74, 0.55, 0.1);
    drums(S, 'top', { hat: '.g.g.g.g.g.g.g.g', tom: '..............xx' }, { hat: 0.3, tom: 0.5 });
    arp(S, 'top', 'arp', PROG.fight, 16, [0, 1, 2, 3], 12, 0.28, -0.3);
    return S;
  },
  /** 精英战：更快、切分、铜管断奏；第二层 = 快琶音 + 太鼓 + 旋律。 */
  elite() {
    const S = sheet(138, 8, 4, 71);
    bassBars(S, 'base', PROG.elite, [1, 0, 0.6, 2, 0, 0.6, 1, 0.6], 'synbass', -12, 0.7);
    drums(S, 'base', { kick: 'x..x..x...x..x..', snare: '....X.......X...', clap: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx' }, { kick: 0.85, snare: 0.62, clap: 0.35, hat: 0.24 }, { snare: '....X...xoxoXXXX' });
    for (let b = 0; b < S.bars; b++) { const ch = VOICE[PROG.elite[b % 4]]; [1.5, 3].forEach((x) => S.n('base', 'brass', S.at(b, x), ch, S.beat * 0.35, 0.5, 0)); }
    arp(S, 'top', 'arp', PROG.elite, 16, [0, 2, 1, 3, 2, 0, 3, 1], 12, 0.3, 0.3);
    drums(S, 'top', { taiko: 'x.......x...x...' }, { taiko: 0.6 });
    melody(S, 'top', 'lead', 0, [[4, 0.5], [4, 0.5], [3, 0.5], [4, 1.5], [null, 1], [2, 0.5], [3, 0.5], [4, 0.5], [5, 0.5], [4, 1], [3, 1], [2, 2], [null, 2]], 74, 0.52, -0.1);
    melody(S, 'top', 'lead', 4, [[7, 0.5], [7, 0.5], [6, 0.5], [5, 1.5], [null, 1], [4, 0.5], [5, 0.5], [6, 0.5], [7, 0.5], [6, 1], [4, 1], [2, 2], [null, 2]], 74, 0.52, -0.1);
    return S;
  },
  /** 商店 / 营地：温暖的拨弦与铺底、篝火的噼啪。 */
  rest() {
    const S = sheet(84, 8, 4, 81);
    padBars(S, 'base', PROG.rest, 'pad', 0.4);
    bassBars(S, 'base', PROG.rest, [0.55, 0, 0, 0], 'sub', 0, 3.6);
    arp(S, 'base', 'lute', PROG.rest, 8, [0, 2, 1, 3, 2, 1, 2, 3], -12, 0.42, -0.15);
    melody(S, 'base', 'bell', 4, [[2, 1], [3, 1], [2, 1], [1, 1], [0, 2], [1, 2], [2, 3], [null, 1], [4, 1], [3, 1], [2, 2]], 74, 0.38, 0.2);
    S.n('base', 'crackle', 0, 0, S.L, 0.35, 0);
    return S;
  },
  /** 结局：主题完整版，合唱 + 铃 + 弦铺底，第 9–16 小节加上太鼓推高。 */
  ending() {
    const S = sheet(66, 16, 4, 91);
    padBars(S, 'base', PROG.home, 'choir', 0.42);
    padBars(S, 'base', PROG.home, 'pad', 0.32);
    bassBars(S, 'base', PROG.home, [0.6, 0, 0, 0], 'sub', 0, 3.6);
    melody(S, 'base', 'bell', 0, THEME, 74, 0.6, -0.1);
    melody(S, 'base', 'lead', 8, THEME.map(([d, b]) => [d == null ? null : d + 1, b]), 74, 0.5, 0.1);
    for (let b = 8; b < 16; b++) S.n('base', 'taiko', S.at(b), 0, S.beat, 0.4, 0);
    sparkle(S, 'base', 'glass', 8, 0.08, 7, 12, 0.2);
    return S;
  },
  /** 胜利短乐句（一次性 ≈ 4 s）：五声上行琶音 + 和弦 + 铃。 */
  win() {
    const S = sheet(120, 2, 4, 101);
    [0, 1, 2, 3, 4, 5].forEach((d, k) => S.n('base', 'pluck', k * S.beat * 0.25, pent(d, 62), 0.6, 0.6, -0.2 + k * 0.08));
    S.n('base', 'pad', S.beat * 1.5, VOICE.D.concat([78]), S.beat * 5, 0.55, 0);
    S.n('base', 'bell', S.beat * 1.5, 86, S.beat * 4, 0.6, 0.2);
    S.n('base', 'bell', S.beat * 1.5, 81, S.beat * 4, 0.45, -0.2);
    S.n('base', 'kick', S.beat * 1.5, 0, 0.3, 0.55, 0);
    S.L = S.beat * 8; S.oneShot = true;
    return S;
  },
  /** 失败短乐句（一次性 ≈ 5 s）：B 小调下行，小三度落下（音效约定的"失落"破例）。 */
  lose() {
    const S = sheet(72, 2, 4, 111);
    [[71, 0], [69, 0.75], [66, 1.5], [62, 2.25]].forEach(([m, x]) => S.n('base', 'glass', x * S.beat, m, 1.4, 0.55, 0));
    S.n('base', 'pad', S.beat * 2.25, [59, 62, 66], S.beat * 4, 0.5, 0);
    S.n('base', 'drone', S.beat * 2.25, [35, 42], S.beat * 4, 0.4, 0);
    S.L = S.beat * 8; S.oneShot = true;
    return S;
  },
};
/** 首领战（按幕变奏）：同一段"守门者"动机，换速度、音色、鼓。 */
const BOSS_VAR = {
  1: { bpm: 144, lead: 'lead', drums: { kick: 'x...x...x.x.x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' }, pad: 'choir', extra: 'flute' },
  2: { bpm: 138, lead: 'horn', drums: { kick: 'x..x..x...x.....', frame: '....x..o....x.o.', shaker: 'g.g.g.g.g.g.g.g.' }, pad: 'brass', extra: 'lute' },
  3: { bpm: 128, lead: 'glass', drums: { taiko: 'x.......x..x....', kick: 'x.......x.......', hat: '..g...g...g...g.' }, pad: 'choir', extra: 'whale' },
  4: { bpm: 150, lead: 'lead', drums: { kick: 'x...x...x...x...', snare: '....x.......x...', shuttle: '..x...x...x...x.', hat: 'xxxxxxxxxxxxxxxx' }, pad: 'choir', extra: 'arp' },
};
function bossScore(act) {
  const V = BOSS_VAR[act] || BOSS_VAR[1], S = sheet(V.bpm, 16, 4, 200 + act);
  bassBars(S, 'base', PROG.boss, [1, 0.6, 2, 0.6, 1, 0.6, 2, 0.6], 'synbass', -12, 0.75);
  drums(S, 'base', V.drums, { kick: 0.85, snare: 0.62, hat: 0.26, frame: 0.6, shaker: 0.3, taiko: 0.75, shuttle: 0.4 }, { snare: '....x...xoxxXXXX' });
  padBars(S, 'base', PROG.boss, V.pad, 0.36);
  melody(S, 'top', V.lead, 0, BOSS, 74, 0.58, 0);
  melody(S, 'top', V.lead, 8, BOSS.map(([d, b]) => [d == null ? null : d + 2, b]), 74, 0.58, 0);
  if (V.extra === 'arp' || V.extra === 'lute') arp(S, 'top', V.extra, PROG.boss, V.extra === 'arp' ? 16 : 8, [0, 1, 2, 3, 2, 1], V.extra === 'arp' ? 12 : 0, 0.3, 0.3);
  else if (V.extra === 'whale') { S.n('top', 'whale', S.at(4), [59, 62, 57], S.bar * 2, 0.35, -0.3); S.n('top', 'whale', S.at(12), [62, 66, 64], S.bar * 2, 0.35, 0.3); }
  else melody(S, 'top', V.extra, 4, BOSS.slice(0, 8).map(([d, b]) => [d == null ? null : d + 5, b]), 74, 0.36, 0.3);
  drums(S, 'top', { tom: '............xxxx', ohat: 'x...............' }, { tom: 0.55, ohat: 0.3 });
  return S;
}

/** 曲目表：id → { name（试听 / 文档用）, layers（第二层 = 局势层，可选）, rev（混响送量）, dly（延迟送量，节拍同步）}。 */
const TRACKS = Object.freeze({
  menu: { name: '主菜单 · 归途星图', rev: 0.42, dly: 0.18 },
  map1: { name: '第一幕地图 · 翠澜星', rev: 0.3, dly: 0.14 },
  map2: { name: '第二幕地图 · 暮阶星', rev: 0.3, dly: 0.1 },
  map3: { name: '第三幕地图 · 渊冰星', rev: 0.55, dly: 0.2 },
  map4: { name: '终幕地图 · 织星者核心', rev: 0.34, dly: 0.12 },
  battle: { name: '普通战斗', rev: 0.2, dly: 0.08, layered: true },
  elite: { name: '精英战', rev: 0.2, dly: 0.08, layered: true },
  boss1: { name: '首领战 · 翠澜星', rev: 0.24, dly: 0.1, layered: true },
  boss2: { name: '首领战 · 暮阶星', rev: 0.24, dly: 0.08, layered: true },
  boss3: { name: '首领战 · 渊冰星', rev: 0.4, dly: 0.12, layered: true },
  boss4: { name: '首领战 · 织星者核心', rev: 0.28, dly: 0.1, layered: true },
  rest: { name: '商店 / 营地', rev: 0.32, dly: 0.12 },
  ending: { name: '结局', rev: 0.45, dly: 0.16 },
  win: { name: '胜利短乐句', rev: 0.35, dly: 0.1, oneShot: true },
  lose: { name: '失败短乐句', rev: 0.4, dly: 0.1, oneShot: true },
});
const SCORE_CACHE = new Map();
/** 某首曲目的乐谱（纯函数、缓存）：{L 秒, bpm, beat, bars, meter, oneShot, layers: {base: [音], top: [音]}}。 */
function scoreOf(id) {
  if (SCORE_CACHE.has(id)) return SCORE_CACHE.get(id);
  const m = /^boss(\d)$/.exec(id);
  const S = m ? bossScore(+m[1]) : SCORES[id] ? SCORES[id]() : null;
  if (!S) return null;
  for (const k of Object.keys(S.layers)) S.layers[k].sort((a, b) => a.t - b.t);
  const out = { id, L: S.L, bpm: S.bpm, beat: S.beat, bars: S.bars, meter: S.meter, oneShot: !!S.oneShot, layers: S.layers };
  SCORE_CACHE.set(id, out);
  return out;
}
/** 这首有哪些层（第二层只有战斗 / 首领战有）。 */
const LAYERS = (id) => { const s = scoreOf(id); return s ? Object.keys(s.layers).filter((k) => s.layers[k].length) : []; };

/* ============================================================ 合成（离线上下文里的节点图） */
/** 每种乐器的混音：音量（线性）、混响送量、延迟送量。 */
const MIX = {
  pad: { g: 0.22, rev: 1, dly: 0 }, choir: { g: 0.2, rev: 1.2, dly: 0 }, brass: { g: 0.2, rev: 0.6, dly: 0.2 }, horn: { g: 0.34, rev: 0.8, dly: 0.4 },
  sub: { g: 0.55, rev: 0, dly: 0 }, bass: { g: 0.42, rev: 0.05, dly: 0 }, synbass: { g: 0.4, rev: 0.02, dly: 0 }, drone: { g: 0.36, rev: 0.6, dly: 0 },
  pluck: { g: 0.3, rev: 0.6, dly: 0.8 }, lute: { g: 0.34, rev: 0.5, dly: 0.5 }, bell: { g: 0.3, rev: 1, dly: 0.9 }, glass: { g: 0.26, rev: 1.3, dly: 1 },
  lamp: { g: 0.2, rev: 1, dly: 1 }, lead: { g: 0.3, rev: 0.6, dly: 0.7 }, flute: { g: 0.3, rev: 0.7, dly: 0.6 }, arp: { g: 0.2, rev: 0.4, dly: 0.6 },
  stab: { g: 0.18, rev: 0.4, dly: 0.3 }, whale: { g: 0.3, rev: 1.4, dly: 0.6 }, swell: { g: 0.26, rev: 1.2, dly: 0 },
  kick: { g: 0.62, rev: 0.02, dly: 0 }, snare: { g: 0.36, rev: 0.25, dly: 0 }, clap: { g: 0.24, rev: 0.3, dly: 0 }, hat: { g: 0.14, rev: 0.05, dly: 0 },
  ohat: { g: 0.14, rev: 0.2, dly: 0 }, tom: { g: 0.34, rev: 0.2, dly: 0 }, frame: { g: 0.4, rev: 0.25, dly: 0 }, shaker: { g: 0.12, rev: 0.1, dly: 0 },
  taiko: { g: 0.55, rev: 0.4, dly: 0 }, shuttle: { g: 0.2, rev: 0.25, dly: 0.2 }, shimmer: { g: 0.05, rev: 1, dly: 0 }, crackle: { g: 0.06, rev: 0.1, dly: 0 },
};

/** 循环的预卷长度（秒，取整到 128 样本）：渲染 = 上一遍的最后 PRE 秒 + 完整一遍，取后面那一遍。PRE ≥ 混响 / 延迟尾巴；跨过循环终点的长音另外加长（layoutOf），
 *  比"渲染两遍取第二遍"省 30–45% 的渲染（音效补完岗 2026-11-21：一次性渲染落在地图静止窗口里会超线）。 */
const PRE = 6, TAIL = 3;   // TAIL：音符释放 + 混响衰减的余量（秒）
/** 某首的渲染布局：{len 秒, i0 循环段起点样本, n 循环样本数}（游戏引擎、试听壳、自检共用）。 */
function layoutOf(id, sr) {
  const sc = scoreOf(id), n = Math.round(sc.L * sr);
  if (sc.oneShot) return { len: sc.L + 3.2, i0: 0, n: Math.round((sc.L + 3.2) * sr), pre: 0, oneShot: true };
  // 跨过循环终点的长音（铺底 / 持续音，例如渊冰星整段 32 s 的冰晶微光）：预卷要从它在上一遍的起点开始，否则接回开头时少了它的尾巴
  let need = PRE;
  for (const ly of Object.keys(sc.layers)) for (const nt of sc.layers[ly]) if (nt.t + (nt.d || 0) + TAIL > sc.L) need = Math.max(need, sc.L - nt.t + 0.01);
  const pre = Math.round((Math.min(need, sc.L) * sr) / 128) * 128;
  return { len: (pre + n) / sr + 0.02, i0: pre, n, pre, oneShot: false };
}
/**
 * 在离线上下文 oac 里搭这首曲子的一层（base / top）：循环 = 上一遍的最后 PRE 秒（预卷，让混响 / 延迟 / 压缩和跨小节的长音到稳态）+ 完整一遍；短乐句 = 一遍 + 尾巴。
 * 音符节点按 1 秒窗口在 suspend 回调里现建，已结束的节点断开（坑 #1）；返回 layoutOf 的布局。
 */
function buildTrack(oac, id, layer, o = {}) {
  const sc = scoreOf(id), T = TRACKS[id];
  if (!sc || !T) throw new Error('music_bank：未知曲目 ' + id);
  const sr = oac.sampleRate, LY = layoutOf(id, sr), len = LY.len;
  // 音符起点量化到采样点（+ 0.25 样本）：预卷里的音 = 正片同一个音 − 整数个样本，浮点误差不会让个别音差一个样本起播
  // （一个样本的错位在低音 / 鼓上就是 0.01–0.05 的差，循环接回开头会有台阶；实测见 dev/配乐_落地_v1.md §5）
  const nLoop = LY.n, notes = [];
  for (const n of sc.layers[layer] || []) {
    const s0 = Math.round(n.t * sr);
    if (!LY.oneShot && s0 - nLoop + LY.pre >= 0) notes.push(Object.assign({}, n, { t: (s0 - nLoop + LY.pre + 0.25) / sr }));   // 上一遍的尾巴（预卷）
    notes.push(Object.assign({}, n, { t: (s0 + LY.pre + 0.25) / sr }));
  }
  notes.sort((a, b) => a.t - b.t);
  const R = rng(0x5eed ^ id.length * 977);
  const kr = (p) => { try { p.automationRate = 'k-rate'; } catch (e) { /* 老浏览器 */ } return p; };
  const bq = (type, f, q) => { const b = oac.createBiquadFilter(); b.type = type; kr(b.frequency); kr(b.Q); kr(b.gain); b.frequency.value = f; if (q != null) b.Q.value = q; return b; };
  // —— 总线：干声 + 混响 + 延迟 → 胶水压缩 → 输出 ——
  const master = oac.createGain(); master.gain.value = 1;
  const glue = oac.createDynamicsCompressor(); glue.threshold.value = -16; glue.knee.value = 8; glue.ratio.value = 2.5; glue.attack.value = 0.02; glue.release.value = 0.25;
  master.connect(glue); glue.connect(oac.destination);
  const revIn = oac.createGain(), dlyIn = oac.createGain();
  revIn.gain.value = T.rev; dlyIn.gain.value = T.dly;
  buildReverb(oac, revIn, master, bq);
  buildDelay(oac, dlyIn, master, bq, (sc.beat || 0.5) * 0.75);
  // —— 乐器通道（声像 + 送量） ——
  const chans = new Map();
  const chan = (i, pan) => {
    const key = i + '|' + pan.toFixed(2);
    let c = chans.get(key);
    if (c) return c;
    const mx = MIX[i] || { g: 0.3, rev: 0.5, dly: 0.3 };
    const g = oac.createGain(); g.gain.value = mx.g;
    const p = oac.createStereoPanner(); p.pan.value = pan;
    g.connect(p); p.connect(master);
    if (mx.rev) { const s = oac.createGain(); s.gain.value = mx.rev; p.connect(s); s.connect(revIn); }
    if (mx.dly) { const s = oac.createGain(); s.gain.value = mx.dly; p.connect(s); s.connect(dlyIn); }
    c = g; chans.set(key, c);
    return c;
  };
  // —— 噪声（种子随机，2 秒单声道，打击乐 / 气声 / 闪光共用）——
  const nb = oac.createBuffer(1, Math.round(sr * 2), sr), nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = R() * 2 - 1;
  const gcs = [];
  const done = (node, t) => gcs.push([t, node]);
  const V = voices(oac, { bq, nb, done, R, L: sc.L, len });
  // —— 按窗口建音符 ——
  let ni = 0;
  const WIN = 1;
  const build = (until) => {
    while (ni < notes.length && notes[ni].t < until) {
      const n = notes[ni++], f = V[n.i];
      if (f) f(chan(n.i, n.p || 0), n.t, n.m, n.d, n.v);
    }
  };
  const sweep = (now) => { for (let i = gcs.length - 1; i >= 0; i--) if (gcs[i][0] <= now) { try { gcs[i][1].disconnect(); } catch (e) { /* 已断开 */ } gcs.splice(i, 1); } };
  const q = (t) => (Math.ceil((t * sr) / 128) * 128) / sr;
  build(WIN * 1.5);
  for (let t = WIN; t < len - 0.05; t += WIN) { const k = q(t); oac.suspend(k).then(() => { sweep(k); build(k + WIN * 1.5); oac.resume(); }); }
  return LY;
}

/** 节点混响（坑 #2 #3）：左右各 4 路反馈梳状（环里双二阶低通阻尼）+ 2 级全通，RT60 ≈ 2.6 s。 */
function buildReverb(oac, input, out, bq) {
  const merger = oac.createChannelMerger(2), pre = bq('highpass', 180, 0.7), damp0 = bq('lowpass', 6500, 0.5);
  input.connect(pre); pre.connect(damp0);
  const RT = 2.6, L = [0.0297, 0.0371, 0.0411, 0.0437], Rr = [0.0311, 0.0353, 0.0423, 0.0451];
  [L, Rr].forEach((set, ch) => {
    const sum = oac.createGain(); sum.gain.value = 0.22;
    for (const d of set) {
      const dl = oac.createDelay(0.1); dl.delayTime.value = d;
      const lp = bq('lowpass', 3800, -6); const fb = oac.createGain(); fb.gain.value = Math.pow(10, (-3 * d) / RT);
      damp0.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); dl.connect(sum);
    }
    const ap1 = bq('allpass', ch ? 1180 : 1050, 0.7), ap2 = bq('allpass', ch ? 420 : 380, 0.7);
    sum.connect(ap1); ap1.connect(ap2); ap2.connect(merger, 0, ch);
  });
  merger.connect(out);
}
/** 乒乓延迟（附点八分，反馈 0.35，环里低通）。 */
function buildDelay(oac, input, out, bq, time) {
  const merger = oac.createChannelMerger(2);
  const dL = oac.createDelay(2), dR = oac.createDelay(2); dL.delayTime.value = time; dR.delayTime.value = time;
  const fL = oac.createGain(), fR = oac.createGain(); fL.gain.value = 0.35; fR.gain.value = 0.35;
  const lp = bq('lowpass', 3000, 0.5);
  input.connect(lp); lp.connect(dL); dL.connect(fL); fL.connect(dR); dR.connect(fR); fR.connect(dL);
  dL.connect(merger, 0, 0); dR.connect(merger, 0, 1); merger.connect(out);
}

/** 乐器（每个函数：dest = 通道、t 起点、m = midi（或数组）、d 时值秒、v 力度）。② 魔导科技家族：调频 + 滤波锯齿，不用方波。 */
function voices(oac, K) {
  const { bq, nb, done } = K;
  const NYQ = oac.sampleRate / 2 - 200;   // 32 kHz 渲染：奈奎斯特 16 kHz，振荡器频率超出会被截断并警告（测试开发岗 2026-11-21 报）→ 一律夹住
  const osc = (type, f) => { const o = oac.createOscillator(); o.type = type; o.frequency.value = Math.min(f, NYQ); return o; };
  const gain = (v) => { const g = oac.createGain(); g.gain.value = v; return g; };
  const ad = (g, t, a, peak, tau, end) => { const p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a); p.setTargetAtTime(0, t + a, tau); p.setValueAtTime(0, end); };
  const asr = (g, t, a, peak, end, rel) => { const p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a); p.setValueAtTime(peak, Math.max(t + a, end - rel)); p.linearRampToValueAtTime(0, end); };
  // 周期性：同一个音在第一遍和第二遍必须完全一样（否则循环接回开头有台阶）→ 音符里的"随机"只看它在循环里的位置（t mod L），不看调用顺序
  const hr = (t, salt) => { let h = (Math.round((((t % K.L) + K.L) % K.L) * 1000) * 2654435761 + (salt | 0) * 40503) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const noise = (t, dur, salt) => { const s = oac.createBufferSource(); s.buffer = nb; s.loop = true; s.start(t, hr(t, salt) * 1.8); s.stop(t + dur); return s; };
  const fin = (end, ...nodes) => { for (const n of nodes) done(n, end + 0.05); };
  /** 2 算子调频：载波 f、调制 f × ratio，调制深度从 i0·f 指数落到 i1·f。 */
  const fm = (dest, t, f, d, v, ratio, i0, i1, itau, tau, a = 0.004) => {
    const end = t + Math.min(d + tau * 4, d + 6), c = osc('sine', f), m = osc('sine', f * ratio), mg = gain(0), g = gain(0);
    mg.gain.setValueAtTime(i0 * f, t); mg.gain.setTargetAtTime(i1 * f, t, itau);
    m.connect(mg); mg.connect(c.frequency); c.connect(g); g.connect(dest);
    ad(g, t, a, v, tau, end);
    c.start(t); m.start(t); c.stop(end); m.stop(end); fin(end, c, m, mg, g);
  };
  /** 滤波锯齿（两路微失谐）：铺底 / 铜管 / 合唱的底。 */
  const saws = (dest, t, f, d, v, cut, q, a, rel, det = 7, filt) => {
    const end = t + d + rel, g = gain(0), lp = filt || bq('lowpass', cut, q);
    for (const c of [-det, det]) { const o = osc('sawtooth', f); o.detune.value = c; o.connect(lp); o.start(t); o.stop(end); fin(end, o); }
    lp.connect(g); g.connect(dest); asr(g, t, a, v, end, rel); fin(end, lp, g);
    return lp;
  };
  const each = (m, fn) => (Array.isArray(m) ? m : [m]).forEach((x, k, arr) => fn(mtof(x), k, arr.length));
  return {
    pad: (dest, t, m, d, v) => each(m, (f, k, n) => saws(dest, t, f, d, v / n * 0.9, 1400 + k * 200, 0.4, Math.min(0.6, d * 0.3), Math.min(1.2, d * 0.4))),
    choir: (dest, t, m, d, v) => each(m, (f, k, n) => {
      const end = t + d + 1, g = gain(0), f1 = bq('bandpass', 700, 3), f2 = bq('bandpass', 1150, 4), lp = bq('lowpass', 2600, 0.3);
      for (const c of [-9, 9]) { const o = osc('sawtooth', f); o.detune.value = c; const vb = osc('sine', 5 + k * 0.3), vg = gain(6); vb.connect(vg); vg.connect(o.detune); o.connect(f1); o.connect(f2); o.start(t); o.stop(end); vb.start(t); vb.stop(end); fin(end, o, vb, vg); }
      f1.connect(lp); f2.connect(lp); lp.connect(g); g.connect(dest); asr(g, t, Math.min(0.9, d * 0.35), v / n * 1.6, end, 1); fin(end, f1, f2, lp, g);
    }),
    brass: (dest, t, m, d, v) => each(m, (f, k, n) => {
      const lp = bq('lowpass', 500, 1.2); lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(2400, t + 0.09); lp.frequency.setTargetAtTime(1300, t + 0.09, 0.3);
      saws(dest, t, f, d, v / n * 1.1, 0, 0, 0.06, 0.18, 5, lp);
    }),
    horn: (dest, t, m, d, v) => each(m, (f) => {
      const lp = bq('lowpass', 400, 1); lp.frequency.setValueAtTime(400, t); lp.frequency.linearRampToValueAtTime(1800, t + 0.15); lp.frequency.setTargetAtTime(1100, t + 0.15, 0.5);
      saws(dest, t, f, d, v, 0, 0, 0.12, 0.35, 4, lp);
    }),
    sub: (dest, t, m, d, v) => each(m, (f) => { const end = t + d + 0.3, o = osc('sine', f), g = gain(0); o.connect(g); g.connect(dest); asr(g, t, 0.08, v, end, 0.3); o.start(t); o.stop(end); fin(end, o, g); }),
    bass: (dest, t, m, d, v) => each(m, (f) => {
      const end = t + d + 0.1, o = osc('sawtooth', f), s = osc('sine', f), lp = bq('lowpass', 300, 1), g = gain(0);
      lp.frequency.setValueAtTime(900, t); lp.frequency.setTargetAtTime(260, t, 0.08);
      o.connect(lp); s.connect(g); lp.connect(g); g.connect(dest); ad(g, t, 0.006, v * 0.7, Math.max(0.12, d * 0.6), end); o.start(t); s.start(t); o.stop(end); s.stop(end); fin(end, o, s, lp, g);
    }),
    synbass: (dest, t, m, d, v) => each(m, (f) => {
      const end = t + d + 0.05, o = osc('sawtooth', f), o2 = osc('sawtooth', f * 1.003), lp = bq('lowpass', 1200, 4), g = gain(0);
      lp.frequency.setValueAtTime(1600, t); lp.frequency.setTargetAtTime(220, t, 0.06);
      o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(dest); ad(g, t, 0.004, v * 0.55, Math.max(0.08, d * 0.5), end); o.start(t); o2.start(t); o.stop(end); o2.stop(end); fin(end, o, o2, lp, g);
    }),
    drone: (dest, t, m, d, v) => each(m, (f, k, n) => saws(dest, t, f, d, v / n, 380, 0.3, 1.5, 1.6, 11)),
    pluck: (dest, t, m, d, v) => each(m, (f) => fm(dest, t, f, d, v, 2, 1.8, 0.05, 0.12, 0.28)),
    lute: (dest, t, m, d, v) => each(m, (f) => {   // 加性拨弦（墨途 宣传视频方法论 §5：泛音 1/k^1.35、高次衰减更快）
      const end = t + 2.2, g = gain(0); g.connect(dest);
      for (let k = 1; k <= 5 && f * k < NYQ; k++) { const o = osc('sine', f * k * (1 + 0.0004 * k * k)), og = gain(0); o.connect(og); og.connect(g); ad(og, t, 0.003, 1 / Math.pow(k, 1.35), 0.5 / k, end); o.start(t); o.stop(end); fin(end, o, og); }
      ad(g, t, 0.002, v * 0.6, 0.9, end); fin(end, g);
    }),
    bell: (dest, t, m, d, v) => each(m, (f) => fm(dest, t, f, d, v, 3.5, 2.2, 0.15, 0.25, 0.9)),
    glass: (dest, t, m, d, v) => each(m, (f) => fm(dest, t, f, d, v, 2.76, 1.4, 0.08, 0.4, 1.3, 0.006)),
    lamp: (dest, t, m, d, v) => each(m, (f) => fm(dest, t, f * 2, d, v, f * 2 * 5.4 < NYQ ? 5.4 : 2.7, 1.2, 0.05, 0.15, 0.6)),   // 调制器超过奈奎斯特时降比例
    lead: (dest, t, m, d, v) => each(m, (f) => {
      const end = t + d + 0.25, c = osc('sine', f), md = osc('sine', f), mg = gain(0.9 * f), g = gain(0), vb = osc('sine', 5.2), vg = gain(9);
      mg.gain.setValueAtTime(1.6 * f, t); mg.gain.setTargetAtTime(0.7 * f, t, 0.15);
      md.connect(mg); mg.connect(c.frequency); vb.connect(vg); vg.connect(c.detune); c.connect(g); g.connect(dest);
      asr(g, t, 0.03, v * 0.8, end, 0.22); for (const o of [c, md, vb]) { o.start(t); o.stop(end); } fin(end, c, md, mg, vb, vg, g);
    }),
    flute: (dest, t, m, d, v) => each(m, (f) => {
      const end = t + d + 0.2, s = osc('sine', f), h = osc('sine', f * 2), hg = gain(0.12), g = gain(0), vb = osc('sine', 5), vg = gain(7);
      const br = noise(t, end - t), bp = bq('bandpass', f * 2, 6), bg = gain(0.05);
      vb.connect(vg); vg.connect(s.detune); s.connect(g); h.connect(hg); hg.connect(g); br.connect(bp); bp.connect(bg); bg.connect(g); g.connect(dest);
      asr(g, t, 0.06, v * 0.8, end, 0.18); for (const o of [s, h, vb]) { o.start(t); o.stop(end); } fin(end, s, h, hg, vb, vg, br, bp, bg, g);
    }),
    arp: (dest, t, m, d, v) => each(m, (f) => fm(dest, t, f, d, v, 1, 1.2, 0.2, 0.06, 0.12)),
    stab: (dest, t, m, d, v) => each(m, (f, k, n) => saws(dest, t, f, d, v / n, 2200, 0.8, 0.005, 0.12)),
    whale: (dest, t, m, d, v) => {   // 鲸歌：正弦按五声音高慢慢滑（m = 音高数组）
      const ms = Array.isArray(m) ? m : [m], end = t + d + 0.8, o = osc('sine', mtof(ms[0])), o2 = osc('triangle', mtof(ms[0]) * 2), bp = bq('bandpass', 700, 0.8), g = gain(0), g2 = gain(0.25);
      ms.forEach((x, k) => { if (k) o.frequency.exponentialRampToValueAtTime(mtof(x), t + (d * k) / (ms.length - 1)); });
      ms.forEach((x, k) => { if (k) o2.frequency.exponentialRampToValueAtTime(mtof(x) * 2, t + (d * k) / (ms.length - 1)); });
      o.connect(g); o2.connect(g2); g2.connect(bp); bp.connect(g); g.connect(dest); asr(g, t, d * 0.25, v, end, 0.8); o.start(t); o2.start(t); o.stop(end); o2.stop(end); fin(end, o, o2, bp, g, g2);
    },
    swell: (dest, t, m, d, v) => { const end = t + d, n = noise(t, d), bp = bq('bandpass', 400, 2), g = gain(0); bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(2400, t + d * 0.7); n.connect(bp); bp.connect(g); g.connect(dest); asr(g, t, d * 0.6, v, end, d * 0.35); fin(end, n, bp, g); },
    shimmer: (dest, t, m, d, v) => { const end = t + d, n = noise(t, d), hp = bq('highpass', 7000, 0.5), g = gain(v * 0.5); n.connect(hp); hp.connect(g); g.connect(dest); fin(end, n, hp, g); },
    crackle: (dest, t, m, d, v) => {   // 篝火：随机的短噪声"噼啪"（种子随机，周期内重复）
      const step = 0.09;
      let k = 0;
      for (let x = 0; x < d; x += step, k++) if (hr(t + x, 7) < 0.28) {
        const tt = t + x + hr(t + x, 8) * step, e = tt + 0.03, n = noise(tt, 0.03, k), bp = bq('bandpass', 1500 + hr(t + x, 9) * 2500, 2), g = gain(0);
        n.connect(bp); bp.connect(g); g.connect(dest); ad(g, tt, 0.001, v * (0.3 + hr(t + x, 10)), 0.008, e); fin(e, n, bp, g);
      }
    },
    kick: (dest, t, m, d, v) => { const end = t + 0.45, o = osc('sine', 130), g = gain(0); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); o.connect(g); g.connect(dest); ad(g, t, 0.002, v, 0.12, end); o.start(t); o.stop(end); fin(end, o, g); },
    snare: (dest, t, m, d, v) => { const end = t + 0.3, n = noise(t, 0.3), bp = bq('bandpass', 1900, 0.8), g = gain(0), o = osc('triangle', 210), og = gain(0); n.connect(bp); bp.connect(g); o.connect(og); og.connect(dest); g.connect(dest); ad(g, t, 0.001, v, 0.07, end); ad(og, t, 0.001, v * 0.5, 0.04, end); o.start(t); o.stop(end); fin(end, n, bp, g, o, og); },
    clap: (dest, t, m, d, v) => { const end = t + 0.25, n = noise(t, 0.25), bp = bq('bandpass', 1300, 1.2), g = gain(0); n.connect(bp); bp.connect(g); g.connect(dest); const p = g.gain; p.setValueAtTime(0, t); for (const k of [0, 0.012, 0.024]) { p.setValueAtTime(v, t + k); p.setTargetAtTime(0.05, t + k, 0.004); } p.setTargetAtTime(0, t + 0.03, 0.05); p.setValueAtTime(0, end); fin(end, n, bp, g); },
    hat: (dest, t, m, d, v) => { const end = t + 0.08, n = noise(t, 0.08), hp = bq('highpass', 7500, 0.7), g = gain(0); n.connect(hp); hp.connect(g); g.connect(dest); ad(g, t, 0.001, v, 0.018, end); fin(end, n, hp, g); },
    ohat: (dest, t, m, d, v) => { const end = t + 0.45, n = noise(t, 0.45), hp = bq('highpass', 6500, 0.7), g = gain(0); n.connect(hp); hp.connect(g); g.connect(dest); ad(g, t, 0.002, v, 0.12, end); fin(end, n, hp, g); },
    shaker: (dest, t, m, d, v) => { const end = t + 0.07, n = noise(t, 0.07), bp = bq('bandpass', 5200, 1.5), g = gain(0); n.connect(bp); bp.connect(g); g.connect(dest); ad(g, t, 0.008, v, 0.02, end); fin(end, n, bp, g); },
    tom: (dest, t, m, d, v) => { const end = t + 0.4, o = osc('sine', 180), g = gain(0); o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.2); o.connect(g); g.connect(dest); ad(g, t, 0.002, v, 0.1, end); o.start(t); o.stop(end); fin(end, o, g); },
    frame: (dest, t, m, d, v) => { const end = t + 0.5, o = osc('sine', 150), g = gain(0), n = noise(t, 0.1), bp = bq('bandpass', 420, 1.5), ng = gain(0); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(88, t + 0.15); o.connect(g); n.connect(bp); bp.connect(ng); g.connect(dest); ng.connect(dest); ad(g, t, 0.002, v, 0.14, end); ad(ng, t, 0.001, v * 0.5, 0.03, end); o.start(t); o.stop(end); fin(end, o, g, n, bp, ng); },
    taiko: (dest, t, m, d, v) => { const end = t + 1.1, o = osc('sine', 92), g = gain(0), n = noise(t, 0.2), lp = bq('lowpass', 500, 0.5), ng = gain(0); o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.3); o.connect(g); n.connect(lp); lp.connect(ng); g.connect(dest); ng.connect(dest); ad(g, t, 0.003, v, 0.3, end); ad(ng, t, 0.002, v * 0.4, 0.05, end); o.start(t); o.stop(end); fin(end, o, g, n, lp, ng); },
    shuttle: (dest, t, m, d, v) => { const end = t + 0.06, n = noise(t, 0.06), bp = bq('bandpass', 3200, 3), g = gain(0), o = osc('sine', 1760), og = gain(0); n.connect(bp); bp.connect(g); o.connect(og); og.connect(g); g.connect(dest); ad(g, t, 0.001, v, 0.012, end); ad(og, t, 0.001, 0.4, 0.008, end); o.start(t); o.stop(end); fin(end, n, bp, g, o, og); },
  };
}

/* ============================================================ 后处理（纯函数：Float32Array 进出，主线程分段调用） */
/** 测峰值 / RMS（dBFS）与接缝比（首尾跳变 ÷ 相邻样本差均值；≈ 1 = 无咔哒；循环才有意义）。chs = [左, 右]。 */
function measure(chs, loop) {
  let pk = 0, sq = 0, dif = 0;
  const n = chs[0].length;
  for (const y of chs) for (let i = 0; i < n; i++) { const v = y[i], a = v < 0 ? -v : v; if (a > pk) pk = a; sq += v * v; if (i) { const dd = v - y[i - 1]; dif += dd < 0 ? -dd : dd; } }
  const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
  const meanDif = dif / Math.max(1, chs.length * (n - 1));
  const seam = loop ? Math.max(...chs.map((y) => Math.abs(y[0] - y[n - 1]))) / Math.max(1e-9, meanDif) : 0;
  return { peakDb: db(pk), rmsDb: db(Math.sqrt(sq / Math.max(1, n * chs.length))), seam, peak: pk, silent: pk < 1e-5 };
}
/** 循环接缝误差（取段之前、在原始渲染上量）：循环段最后一个样本 − 循环起点前真实的那个样本（预卷的最后一个样本），÷ 相邻样本差均值。
 *  稳态周期信号两者相同 → ≈ 0；> 1 才说明接回开头时有台阶（可能咔哒）。比"首尾跳变 ÷ 均值"可靠：鼓点正好落在循环起点时首尾跳变天然很大，但那是音乐本身的起音。 */
function loopSeam(chs, LY) {
  const { i0, n } = LY;
  let worst = 0, dif = 0, cnt = 0;
  for (const y of chs) {
    if (y.length < i0 + n || i0 < 1) return Infinity;
    const e = Math.abs(y[i0 + n - 1] - y[i0 - 1]); if (e > worst) worst = e;
    for (let i = i0 + 1; i < i0 + n; i += 7) { dif += Math.abs(y[i] - y[i - 1]); cnt++; }
  }
  return worst / Math.max(1e-9, dif / Math.max(1, cnt));
}
/** 循环接缝的绝对台阶（同 loopSeam 的分子，取两声道最大，未乘响度增益）。
 *  稀疏、平滑的曲子（主菜单）相邻样本差均值很小，接缝误差比会被放大；验收看"比 ≤ 1 或台阶 ≤ −60 dBFS"（−60 dBFS 的单样本台阶在 −20 dBFS 的音乐下听不到）。 */
function loopStep(chs, LY) { const { i0, n } = LY; let w = 0; for (const y of chs) { if (y.length < i0 + n || i0 < 1) return Infinity; const e = Math.abs(y[i0 + n - 1] - y[i0 - 1]); if (e > w) w = e; } return w; }
/** 循环段：渲染缓冲里取 [i0, i0 + n)；短乐句取全部。返回 [左, 右] 的副本。 */
function loopSlice(chs, LY) {
  if (LY.oneShot) return chs.map((y) => y.slice());
  return chs.map((y) => y.slice(LY.i0, LY.i0 + LY.n));
}
/** 响度对齐：增益 = min(目标 RMS / 实测, 峰值上限 / 实测峰值)。音乐目标 RMS −20 dBFS（经音乐总线 0.6 ≈ −24.4，落在环境 −29…−32 与界面 −26…−29 之间）、峰值 ≤ −1.5 dBFS。 */
const MUSIC_TARGET_DB = -20, CEIL_DB = -1.5;
function gainFor(m, target = MUSIC_TARGET_DB) { if (m.silent) return 1; return Math.min(Math.pow(10, (target - m.rmsDb) / 20), Math.pow(10, CEIL_DB / 20) / m.peak); }

export { TRACKS, scoreOf, LAYERS, buildTrack, layoutOf, PRE, measure, loopSlice, loopSeam, loopStep, gainFor, MUSIC_TARGET_DB, CEIL_DB, PENT, isPent, pent, mtof, VOICE, ROOT };
