/* 动作模块 beast —— 敌人"单张图 + 网格变形"档（晶背甲兽 crystal / 草原掠食者 stalker / 孢子菇 spore 共用）。D 岗。
 * 规格：D:\workspace\html\doc\twin-spire\dev\演员系统_v1.md §3–§4；类型：../contracts.js（MotionDef / MotionCtx / PoseFn）。
 *
 * 本模块只"解释数据"：每只怪的节奏、幅度、关键姿势全写在各自 rig.json 的 actions.<名>.p 里，调参只改 json。
 * 骨骼按名字取（BEAST_BONES：root / body / front / back）；rig 里没有的骨骼，它的轨道在 setup 时丢掉。
 *
 * ── 数据格式（actions.<名>.p）──
 *   朝向无关的约定：rot 正 = "朝前低头 / 前倾"（朝右的图顺时针、朝左的图逆时针）；fx 正 = 朝前平移；fy 正 = 向下（ref 像素）。
 *   缩放写绝对倍数（1 = 不变），内部换成增量。运行时按 faceDrawn 换算，所以同一套数据换朝向不用改。
 *   keys:  { "<骨骼>": [[t, rot, fx, fy, sx, sy, "缓动"?], …] }  关键姿势（叠加在待机层上）；缓动作用于"从上一个键到这个键"这一段。
 *          缓动名：lin / in / out / io / in3 / out3 / back（冲过头再回）/ hold（停在上一个键的值，到时刻跳变）。
 *   osc:   [{ bone, ch: rot|fx|fy|sx|sy, amp, period, decay, t0?, phase? }]  阻尼振荡（挤压回弹）：amp·e^(−decay·(t−t0))·sin(2π(t−t0)/period + phase)，t ≥ t0。
 *   out:   { flash|alpha|air|ghost0|ghost1: [[t, 值, "缓动"?], …] }  写 c.out（赋值，不累加；air = 离地高度 ref 像素）。
 *          lift: [[t, 0..1], …]  持续姿态（modes）的离地高度在本动作里保留多少（1 = 照旧悬着，0 = 落回地面；苍翼高空里啄击 / 俯冲）。
 *          soul: [[t, 0..1], …]  星魂姿势（idle.p.down.pose）在本动作里叠多少（down 写 0 → 1、revive 写 1 → 0）。c.state 已是 'down' 时待机层已经叠满，
 *                这里只补差额（值 − 1），所以运行时在动作开始还是结束时切状态都接得上（同 lutia.js 的做法）。
 *   heavy / blocked：受击类动作的幅度倍数（c.heavy / c.blocked 时乘到 keys 与 osc 上；blocked 时不写 flash）。
 *   reach：动作自带的最大前移（ref 像素，= root 的 fx 在命中帧的值；setup 时从 keys 算出，写在 K.reach[名]，给运行时"扣掉自带前移"用）。
 * 待机（actions.idle.p）：
 *   waves: [{ bone, ch, amp, period, phase?(弧度), shape?: sin|bounce|heave, bias? }]
 *          值 = bias + amp·形状(2π·t/period + phase)（t = 待机时钟，运行时已加上实例相位 c.phase，同种怪不同步）；sin ∈ [−1, 1]，bounce = |sin(x/2)| ∈ [0, 1]（触底尖、顶部圆，弹跳），
 *          heave ∈ [0, 1]（慢吸 65% → 快呼 35%，沉重呼吸）。
 *   down:  { air, alpha, bob, period, pose? }   state 'down' 时的漂浮（敌人原型里用不到，接口要求有）。
 *          pose = { 骨骼: [rot, fx, fy, sx, sy] } 星魂的专门姿势（静态；凛 2026-11-23：垂首、收腿、横剑于膝），state 'down' 时叠在待机上，进出由动作的 out.soul 渐变。
 *   levels: [{ bone, a, b?, pose }]  连续量（第二幕 2026-11-21）：权重 clamp((c.level − a)/(b − a)) × pose（同 modes.pose 的写法），c.level 由运行时 react('level') 线性逼近。
 *   modes: { <姿态名>: { air, base, waves, pose } }   持续姿态（苍翼"高空"，2026-11-21）：运行时 react('mode', { name }) 把 c.modeK 在 0.4 秒里渐变到 1；
 *          waves 叠加（× modeK）、base = 姿态到位时原待机 waves 的倍数、pose = { 骨骼: [rot, fx, fy, sx, sy] } 静态偏移、air = 离地高度（也叠在动作的 air 之上）。
 * 额外动作：rig 里写任意名字的动作（例 attack_dive 俯冲、transform 变身）也按同一格式解释（模块的 action(名字) 工厂）。
 *
 * 性能：setup 时把 json 编译成 Float32Array 轨道；每帧的 idle / 动作函数只做数组读写，不分配、不持有 c。
 */

const TAU = Math.PI * 2;
const CH = { rot: 0, fx: 1, fy: 2, sx: 3, sy: 4 };
const EASE = { lin: 0, in: 1, out: 2, io: 3, in3: 4, out3: 5, back: 6, hold: 7 };
const SHAPE = { sin: 0, bounce: 1, heave: 2 };
const OUTS = ['flash', 'alpha', 'air', 'ghost0', 'ghost1', 'lift', 'soul'];   // lift / soul 排最后，不写进 c.out：lift = 姿态离地高度（modeAir）在本动作里保留的比例（0 = 落地）；soul = 星魂姿势的权重
const ACTION_NAMES = ['attack', 'hit', 'cast', 'down', 'revive', 'death', 'move'];   // windup 不给：缺了由运行时退化成 cast 的前 40%

function ease(k, u) {
  switch (k) {
    case 1: return u * u;
    case 2: return 1 - (1 - u) * (1 - u);
    case 3: return 0.5 - 0.5 * Math.cos(Math.PI * u);
    case 4: return u * u * u;
    case 5: { const v = 1 - u; return 1 - v * v * v; }
    case 6: { const v = u - 1; return 1 + 2.70158 * v * v * v + 1.70158 * v * v; }
    case 7: return u < 1 ? 0 : 1;
    default: return u;
  }
}

function shape(k, x) {
  if (k === 1) return Math.abs(Math.sin(x * 0.5));
  if (k === 2) {
    let u = (x / TAU) % 1; if (u < 0) u += 1;
    return u < 0.65 ? 0.5 - 0.5 * Math.cos(Math.PI * u / 0.65) : 0.5 + 0.5 * Math.cos(Math.PI * (u - 0.65) / 0.35);
  }
  return Math.sin(x);
}

/** 往 P 的第 o/5 根骨骼的通道 ch 叠加 v（rot / fx 乘朝向 F；缩放按增量相乘）。 */
function addCh(P, o, ch, v, F) {
  switch (ch) {
    case 0: P[o] += F * v; break;
    case 1: P[o + 1] += F * v; break;
    case 2: P[o + 2] += v; break;
    case 3: P[o + 3] *= 1 + v; break;
    default: P[o + 4] *= 1 + v;
  }
}

// ───────── setup：json → 轨道 ─────────

function chOf(name, where) {
  const c = CH[name];
  if (c === undefined) throw new Error(`beast: ${where} 的通道 ${name} 不认识（只有 rot / fx / fy / sx / sy）`);
  return c;
}
function easeOf(name, where) {
  if (name === undefined || name === null) return 0;
  const e = EASE[name];
  if (e === undefined) throw new Error(`beast: ${where} 的缓动 ${name} 不认识（${Object.keys(EASE).join(' / ')}）`);
  return e;
}

/** keys → { o, n, T, V(n×5, 缩放已换成增量), E }。 */
function compileKeys(keys, B, where) {
  const out = [];
  for (const bone in keys || {}) {
    const bi = B[bone];
    if (bi === undefined) continue;                       // rig 里没有这根骨骼：丢掉
    const ks = keys[bone], n = ks.length;
    if (!n) continue;
    const T = new Float32Array(n), V = new Float32Array(n * 5), E = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const k = ks[i], w = `${where}.keys.${bone}[${i}]`;
      if (!Array.isArray(k) || typeof k[0] !== 'number') throw new Error(`beast: ${w} 应为 [t, rot, fx, fy, sx, sy, 缓动?]`);
      let j = 1;
      for (let c = 0; c < 5; c++, j++) {
        const v = typeof k[j] === 'number' ? k[j] : c >= 3 ? 1 : 0;
        V[i * 5 + c] = c >= 3 ? v - 1 : v;
      }
      T[i] = k[0];
      E[i] = easeOf(typeof k[k.length - 1] === 'string' ? k[k.length - 1] : undefined, w);
      if (i && T[i] < T[i - 1]) throw new Error(`beast: ${w} 的时间比上一个键早`);
    }
    out.push({ o: bi * 5, n, T, V, E });
  }
  return out;
}

/** 值轨道（out.*）→ { name, n, T, V, E }。 */
function compileTrack(arr, where) {
  const n = arr.length, T = new Float32Array(n), V = new Float32Array(n), E = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = arr[i];
    T[i] = k[0]; V[i] = k[1]; E[i] = easeOf(k[2], `${where}[${i}]`);
    if (i && T[i] < T[i - 1]) throw new Error(`beast: ${where}[${i}] 的时间比上一个键早`);
  }
  return { n, T, V, E };
}

/** 静态姿势 { 骨骼: [rot, fx, fy, sx, sy] } → [{ o, ch, v }]（缩放换成增量；rig 里没有的骨骼丢掉）。 */
function compilePose(pose, B) {
  const out = [];
  for (const bone in pose || {}) {
    if (B[bone] === undefined) continue;
    const v = pose[bone];
    for (let c = 0; c < 5; c++) {
      const x = typeof v[c] === 'number' ? (c >= 3 ? v[c] - 1 : v[c]) : 0;
      if (x !== 0) out.push({ o: B[bone] * 5, ch: c, v: x });
    }
  }
  return out;
}

function compileAction(name, a, B) {
  const p = (a && a.p) || {}, where = `actions.${name}.p`;
  const keys = compileKeys(p.keys, B, where);
  const osc = (p.osc || []).filter((s) => B[s.bone] !== undefined).map((s, i) => ({
    o: B[s.bone] * 5, ch: chOf(s.ch, `${where}.osc[${i}]`), amp: +s.amp || 0,
    w: TAU / Math.max(1e-3, +s.period || 0.24), decay: +s.decay || 0, t0: +s.t0 || 0, ph: +s.phase || 0,
  }));
  const outs = [];
  for (const k of OUTS) if (p.out && p.out[k]) outs.push(Object.assign({ key: k }, compileTrack(p.out[k], `${where}.out.${k}`)));
  // 自带前移 = root 的 fx 在命中帧（没有命中帧取全程最大）
  let reach = 0;
  for (const tr of keys) if (tr.o === (B.root | 0) * 5 && B.root !== undefined) {
    const at = typeof a.hit === 'number' ? a.hit : -1;
    for (let i = 0; i < tr.n; i++) if (at < 0 ? true : Math.abs(tr.T[i] - at) < 1e-4) reach = Math.max(reach, tr.V[i * 5 + 1]);
  }
  return { keys, osc, outs, heavy: typeof p.heavy === 'number' ? p.heavy : 1, blocked: typeof p.blocked === 'number' ? p.blocked : 1, scaled: 'heavy' in p || 'blocked' in p, reach };
}

function setup(rig, B) {
  const F = rig.faceDrawn === -1 ? -1 : 1, acts = {}, reach = {};
  for (const name in rig.actions || {}) {
    if (name === 'idle') continue;
    acts[name] = compileAction(name, rig.actions[name], B);
    reach[name] = acts[name].reach;
  }
  const ip = (rig.actions && rig.actions.idle && rig.actions.idle.p) || {};
  const waves = (ip.waves || []).filter((w) => B[w.bone] !== undefined).map((w, i) => {
    const sh = SHAPE[w.shape || 'sin'];
    if (sh === undefined) throw new Error(`beast: actions.idle.p.waves[${i}] 的 shape ${w.shape} 不认识（sin / bounce / heave）`);
    return { o: B[w.bone] * 5, ch: chOf(w.ch, `actions.idle.p.waves[${i}]`), amp: +w.amp || 0, w: TAU / Math.max(1e-3, +w.period || 2.6), ph: +w.phase || 0, sh, bias: +w.bias || 0 };
  });
  const d = ip.down || {};
  const down = { air: d.air ?? 60, alpha: d.alpha ?? 0.55, bob: d.bob ?? 0, w: TAU / (d.period || 2.4), pose: compilePose(d.pose, B) };   // bob 缺省 0：星魂姿势静态，down / revive 首尾不跳（美术风格/坑.md C4）
  // 姿态（modes，苍翼 2026-11-21）：{ 名: { air, base, waves, pose } }，由运行时 react('mode', { name }) 渐变 c.modeK
  const modes = {};
  for (const name in ip.modes || {}) {
    const m = ip.modes[name], wh = `actions.idle.p.modes.${name}`;
    const mw = (m.waves || []).filter((w) => B[w.bone] !== undefined).map((w, i) => {
      const sh = SHAPE[w.shape || 'sin'];
      if (sh === undefined) throw new Error(`beast: ${wh}.waves[${i}] 的 shape ${w.shape} 不认识`);
      return { o: B[w.bone] * 5, ch: chOf(w.ch, `${wh}.waves[${i}]`), amp: +w.amp || 0, w: TAU / Math.max(1e-3, +w.period || 2.6), ph: +w.phase || 0, sh, bias: +w.bias || 0 };
    });
    const pose = compilePose(m.pose, B);
    modes[name] = { air: +m.air || 0, base: typeof m.base === 'number' ? m.base : 1, waves: mw, pose };
  }
  // 连续量（levels，第二幕技术美术 2026-11-21）：[{ bone, a, b?, pose: [rot, fx, fy, sx, sy] }]，权重 = clamp((c.level − a)/(b − a))（b 缺省 a + 1，可 b < a 反向），
  // 运行时 react('level', { v }) 让 c.level 线性逼近 v（千灯第 i 盏：灭的罩子 a = i, b = i − 1；衡：秤杆 a 0 → b ±1）
  const levels = [];
  (ip.levels || []).forEach((L, i) => {
    if (B[L.bone] === undefined) return;
    const a = +L.a || 0, b = L.b === undefined ? a + 1 : +L.b;
    if (!(Math.abs(b - a) > 1e-6)) throw new Error(`beast: actions.idle.p.levels[${i}] 的 a / b 不能相等`);
    const v = L.pose || [];
    for (let ch = 0; ch < 5; ch++) {
      const x = typeof v[ch] === 'number' ? (ch >= 3 ? v[ch] - 1 : v[ch]) : 0;
      if (x !== 0) levels.push({ o: B[L.bone] * 5, ch, v: x, a, inv: 1 / (b - a) });
    }
  });
  return { F, acts, reach, waves, down, modes, levels };
}

// ───────── 每帧（零分配）─────────

function idle(P, t, c) {
  const K = c.K;
  if (!K || c.state === 'dead') return;
  const F = K.F, tt = t, W = K.waves;                     // t 已含实例相位（运行时传 gtime + c.phase）
  const mk = c.modeK > 0 ? c.modeK : 0, M = mk > 0 && c.mode ? K.modes[c.mode] : null;
  const bk = M ? 1 + (M.base - 1) * mk : 1;
  for (let i = 0; i < W.length; i++) {
    const w = W[i];
    addCh(P, w.o, w.ch, bk * (w.bias + w.amp * shape(w.sh, w.w * tt + w.ph)), F);
  }
  c.modeAir = 0;
  if (M) {
    const MW = M.waves, MP = M.pose;
    for (let i = 0; i < MW.length; i++) { const w = MW[i]; addCh(P, w.o, w.ch, mk * (w.bias + w.amp * shape(w.sh, w.w * tt + w.ph)), F); }
    for (let i = 0; i < MP.length; i++) addCh(P, MP[i].o, MP[i].ch, mk * MP[i].v, F);
    c.modeAir = mk * M.air;
    c.out.air += c.modeAir;
  }
  const LV = K.levels;
  if (LV && LV.length) {
    const lv = c.level || 0;
    for (let i = 0; i < LV.length; i++) { const L = LV[i]; let w = (lv - L.a) * L.inv; if (w <= 0) continue; if (w > 1) w = 1; addCh(P, L.o, L.ch, w * L.v, F); }
  }
  if (c.state === 'down') {
    const d = K.down, DP = d.pose;
    for (let i = 0; i < DP.length; i++) addCh(P, DP[i].o, DP[i].ch, DP[i].v, F);
    c.out.air = d.air + d.bob * Math.sin(d.w * tt);
    c.out.alpha = d.alpha;
  }
}

function evalTrack(tr, t) {
  const T = tr.T, n = tr.n;
  if (t <= T[0] || n === 1) return 0;
  if (t >= T[n - 1]) return -1;
  let i = 0;
  while (i < n - 2 && t >= T[i + 1]) i++;
  return i + 1;                                           // 段终点下标（≥ 1）
}

function run(A, P, t, c) {
  if (!A) return;
  const F = c.K.F;
  const m = A.scaled ? (c.blocked ? A.blocked : c.heavy ? A.heavy : 1) : 1;
  const ks = A.keys;
  for (let i = 0; i < ks.length; i++) {
    const tr = ks[i], j = evalTrack(tr, t), V = tr.V;
    if (j <= 0) {
      const b = j === 0 ? 0 : (tr.n - 1) * 5;
      for (let ch = 0; ch < 5; ch++) { const v = V[b + ch]; if (v !== 0) addCh(P, tr.o, ch, m * v, F); }
      continue;
    }
    const t0 = tr.T[j - 1], u = (t - t0) / Math.max(1e-6, tr.T[j] - t0), e = ease(tr.E[j], u), a = (j - 1) * 5, b = j * 5;
    for (let ch = 0; ch < 5; ch++) {
      const v = V[a + ch] + (V[b + ch] - V[a + ch]) * e;
      if (v !== 0) addCh(P, tr.o, ch, m * v, F);
    }
  }
  const os = A.osc;
  for (let i = 0; i < os.length; i++) {
    const s = os[i], dt = t - s.t0;
    if (dt < 0) continue;
    addCh(P, s.o, s.ch, m * s.amp * Math.exp(-s.decay * dt) * Math.sin(s.w * dt + s.ph), F);
  }
  const outs = A.outs, out = c.out;
  for (let i = 0; i < outs.length; i++) {
    const tr = outs[i];
    if (tr.key === 'flash' && c.blocked && A.scaled) continue;
    const j = evalTrack(tr, t);
    let v;
    if (j === 0) v = tr.V[0];
    else if (j < 0) v = tr.V[tr.n - 1];
    else { const t0 = tr.T[j - 1]; v = tr.V[j - 1] + (tr.V[j] - tr.V[j - 1]) * ease(tr.E[j], (t - t0) / Math.max(1e-6, tr.T[j] - t0)); }
    if (tr.key === 'lift') { if (c.modeAir) out.air += c.modeAir * (v - 1); continue; }   // 高空俯冲 / 啄击时先落下来
    if (tr.key === 'soul') {                                // 星魂姿势：待机层在 state 'down' 时已叠满，这里只补差额
      const base = c.state === 'down' ? 1 : 0, k = v - base, DP = c.K.down.pose;
      if (k !== 0) for (let q = 0; q < DP.length; q++) {
        const d = DP[q];
        if (d.ch < 3) addCh(P, d.o, d.ch, k * d.v, F);
        else P[d.o + d.ch] *= (1 + v * d.v) / (1 + base * d.v);   // 缩放是相乘的：把已叠的 (1 + base·v) 换成 (1 + 权重·v)，首尾才逐值相等
      }
      continue;
    }
    out[tr.key] = tr.key === 'air' && c.modeAir ? v + c.modeAir : v;   // 姿态的离地高度（高空）叠在动作的 air 之上
  }
}

function mk(name) {
  const f = function (P, t, c) { run(c.K && c.K.acts[name], P, t, c); };
  f.pose = f;                                             // 规格 §4 写 actions[名].pose(P, t, c)，contracts 写 actions[名](P, t, c)：两种都能调
  return f;
}

const actions = {};
for (const n of ACTION_NAMES) actions[n] = mk(n);

/** rig 里另写的动作（attack_dive / transform …）按名字现建姿势函数（rig.js buildTemplate 在 actions 里查不到时调）。 */
function action(name) { return actions[name] || mk(name); }

/** @type {import('../contracts.js').MotionDef} */
export const beast = { id: 'beast', setup, idle, actions, action };
export default beast;
