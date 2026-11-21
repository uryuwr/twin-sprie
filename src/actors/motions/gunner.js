/* 火枪少女动作模块（B 岗，2026-11-20）。规格：doc/twin-spire/dev/演员系统_v1.md §4；接口：../contracts.js MotionDef。
 *
 * 约定（与骨骼试水 / 露缇亚同一套）：
 * - P = 每根骨骼 [转角, 平移 x, 平移 y, 缩放 x, 缩放 y]，ref 像素；本模块只做"加法"（缩放也是往 1 上加增量）。
 * - 根骨骼只平移：P[root].ty = 下压量 D（运行时贴地反解两腿屈膝）；大腿槽 = 整条腿摆角，小腿槽 = 最小屈膝，脚掌槽 = 脚掌世界倾角。
 *   身体的倾斜 / 挤压放在 hip。离地高度写 c.out.air（贴地求解之后叠加）。
 * - 姿势是时间的纯函数，每帧零分配：关键姿势表在 setup() 里预先算成 Float32Array。
 * - 角度正 = 顺时针（屏幕 y 向下）。角色朝右：手臂往前抬 = 负角。
 * - 数值参数（时长、命中帧、幅度、射击时刻）在 assets/actors/gunner/rig.json 的 actions.*.p，调参只改 json。
 *
 * 两条手臂链按"主枪 / 副枪"分，不按左右手（程序演员岗 2026-11-21 改注释，免得再混）：
 * - 主枪链 armLU / armLF / gunL = 举起、朝敌的那把（锚点 muzzle）：负责抬枪、瞄准、后坐、上膛。
 * - 副枪链 armRU / armRF / gunR = 垂下的那把（锚点 muzzle2）：攻击、上膛时保持待机姿态。
 *   旧 4.4 头身图（assets/actors/gunner_v2）里主枪是远侧手臂；v4（assets/actors/gunner）里主枪是近侧手臂（横过身前），骨骼名照旧。
 * - 关键姿势（AIM / LOAD / SOUL / SLUMP）的缺省值是按旧图调的；新图在 rig.json 里按骨骼覆盖（只写要改的骨骼，[转角, 平移 x, 平移 y, 缩放增量 x, 缩放增量 y]）：
 *   actions.attack.p.aimPose、actions.cast.p.loadPose、actions.down.p.soulPose / slumpPose（death 共用 slumpPose）；
 *   待机主枪手的"每两次呼吸提一次"幅度 actions.idle.p.armLift = [肘, 腕]（缺省 [0.17, 0.06]）；
 *   受击两臂被甩的幅度 actions.hit.p.fling = { gunR: [上臂, 前臂, 枪], gunL: [上臂, 前臂, 枪] }（缺省 gunR [0.22, 0.25, 0.2]、gunL [-0.1, -0.1, -0.15]）。
 * 可动范围（旧图：躯干袖子已在入库时搬进上臂层、身侧补了外套色，见 work/actors/gunner/export.mjs；v4：work/actors/gunner_v4/compose.mjs）。
 */

const TAU = Math.PI * 2;
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
const easeInOutSine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const easeOutQuad = (u) => 1 - (1 - u) * (1 - u);
const easeInQuad = (u) => u * u;
const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };

/** 一发后坐的包络：0.035 秒内顶到 1，之后按 τ 0.09 秒回落。 */
function recoilEnv(t, ts) {
  if (t < ts) return 0;
  const d = t - ts;
  return d < 0.035 ? easeOutQuad(d / 0.035) : Math.exp(-(d - 0.035) / 0.09);
}

const BONES = ['root', 'hip', 'chest', 'head', 'flameR', 'tailR1', 'tailR2', 'flameL', 'tailL1', 'tailL2',
  'armRU', 'armRF', 'gunR', 'armLU', 'armLF', 'gunL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL'];

// 关键姿势（叠加在待机之上；[转角, 平移 x, 平移 y, 缩放增量 x, 缩放增量 y]）。缺省值按旧图调，新图在 rig.json 覆盖（见文件头）。
// 主枪手抬起肩肘、稍伸腕去找目标。副枪（垂下）的三根骨骼不进射击姿势。
const AIM = {
  root: [0, 0, 4, 0, 0], chest: [0.018, 2, 0, 0, 0], head: [-0.022, 0, 0, 0, 0],
  armLU: [-0.18, 0, 0, 0, 0], armLF: [0.09, 0, 0, 0, 0], gunL: [0.15, 0, 0, 0, 0],
};
// 装填只抬主枪手。放下时转入同一瞄准姿势。
const LOAD = {
  root: [0, 0, 6, 0, 0], hip: [-0.03, -4, 2, 0, 0], chest: [-0.06, 0, 0, 0, 0], head: [-0.1, 0, 0, 0, 0],
  armLU: [-0.45, 0, 0, 0, 0], armLF: [-0.5, 0, 0, 0, 0], gunL: [-0.3, 0, 0, 0, 0],
};
// 星魂：蜷身漂浮（膝收起、上身前倾、头低、两臂垂下）
const SOUL = {
  root: [0, 0, 20, 0, 0], hip: [0.06, 0, 0, 0, 0], chest: [0.16, 0, 0, 0, 0], head: [0.18, 0, 0, 0, 0],
  armRU: [0.12, 0, 0, 0, 0], armRF: [0.15, 0, 0, 0, 0], gunR: [0.15, 0, 0, 0, 0],
  armLU: [0.9, 0, 0, 0, 0], armLF: [0.35, 0, 0, 0, 0], gunL: [0.6, 0, 0, 0, 0],
  shinR: [0.32, 0, 0, 0, 0], shinL: [0.28, 0, 0, 0, 0], footR: [0.25, 0, 0, 0, 0], footL: [0.2, 0, 0, 0, 0],
};
// 倒下 / 死亡的塌身（膝软、上身前扑、头垂、举主枪的手垂下）
const SLUMP = {
  root: [0, 0, 26, 0, 0], hip: [0.08, 6, 0, 0.02, -0.03], chest: [0.28, 0, 0, 0, 0], head: [0.3, 0, 0, 0, 0],
  armRU: [0.18, 0, 0, 0, 0], armRF: [0.2, 0, 0, 0, 0], gunR: [0.25, 0, 0, 0, 0],
  armLU: [1.0, 0, 0, 0, 0], armLF: [0.4, 0, 0, 0, 0], gunL: [0.7, 0, 0, 0, 0],
  legR: [-0.04, 0, 0, 0, 0], legL: [0.05, 0, 0, 0, 0],
};

/** 缺省关键姿势 + rig 覆盖（按骨骼整条替换）。 */
const withPose = (def, ov) => (ov && typeof ov === 'object' ? Object.assign({}, def, ov) : def);
function keyPose(B, nb, o) {
  const a = new Float32Array(nb * 5);
  for (const k in o) { const i = B[k]; if (i === undefined) throw new Error('gunner: 关键姿势里的骨骼不存在 ' + k); a.set(o[k], i * 5); }
  return a;
}
/** P += A + (B − A)·u（整张表）。 */
function lerpAdd(P, A, Bk, u, w) {
  for (let k = 0, n = A.length; k < n; k++) P[k] += (A[k] + (Bk[k] - A[k]) * u) * w;
}
/** P += A·w */
function addScaled(P, A, w) { if (w === 0) return; for (let k = 0, n = A.length; k < n; k++) P[k] += A[k] * w; }

/** 局部：绑定 → 世界的 6 数矩阵（只在 setup 用，求瞄准姿势下的握把 / 枪口位置）。 */
function chainWorld(rig, B, pose) {
  const n = rig.bones.length, W = new Float64Array(n * 6);
  rig.bones.forEach((b, i) => {
    const o = i * 5, r = pose[o], c = Math.cos(r), s = Math.sin(r), sx = 1 + pose[o + 3], sy = 1 + pose[o + 4];
    const a = c * sx, bb = s * sx, cc = -s * sy, d = c * sy, e = b.x + pose[o + 1] - (a * b.x + cc * b.y), f = b.y + pose[o + 2] - (bb * b.x + d * b.y);
    const k = i * 6, pi = b.parent == null ? -1 : B[b.parent];
    if (pi < 0) { W.set([a, bb, cc, d, e, f], k); return; }
    const q = pi * 6, A = W[q], Bq = W[q + 1], C = W[q + 2], D = W[q + 3], E = W[q + 4], F = W[q + 5];
    W.set([A * a + C * bb, Bq * a + D * bb, A * cc + C * d, Bq * cc + D * d, A * e + C * f + E, Bq * e + D * f + F], k);
  });
  return W;
}
const xf = (W, i, x, y) => [W[i * 6] * x + W[i * 6 + 2] * y + W[i * 6 + 4], W[i * 6 + 1] * x + W[i * 6 + 3] * y + W[i * 6 + 5]];

function setup(rig, B) {
  for (const n of BONES) if (B[n] === undefined) throw new Error('gunner: rig.json 缺骨骼 ' + n);
  const nb = rig.bones.length, bone = (n) => rig.bones[B[n]];
  const act = (n) => (rig.actions[n] && rig.actions[n].p) || {};
  const K = {
    nb,
    i: {}, // 骨骼下标 × 5（P 里的起点）
    AIM: keyPose(B, nb, withPose(AIM, act('attack').aimPose)), LOAD: keyPose(B, nb, withPose(LOAD, act('cast').loadPose)),
    SOUL: keyPose(B, nb, withPose(SOUL, act('down').soulPose)), SLUMP: keyPose(B, nb, withPose(SLUMP, act('down').slumpPose)), ZERO: new Float32Array(nb * 5),
    idle: act('idle'), attack: act('attack'), hit: act('hit'), cast: act('cast'), down: act('down'), revive: act('revive'), death: act('death'),
    castDur: rig.actions.cast.dur,
  };
  for (const n of BONES) K.i[n] = B[n] * 5;
  // 星魂蜷身的下压量（贴地反解用，ref 像素）：缺省 20；比例方案改短了腿时由 rig 的 actions.down.p.crouch 按比例缩（reshape.js）
  if (Number.isFinite(K.down.crouch)) K.SOUL[K.i.root + 2] = K.down.crouch;
  // 火焰：绕根部（骨骼末端 tx, ty）转 / 缩，关节在火焰尖
  const fr = bone('flameR'), fl = bone('flameL');
  K.flR = [fr.x, fr.y, fr.tx - fr.x, fr.ty - fr.y]; K.flL = [fl.x, fl.y, fl.tx - fl.x, fl.ty - fl.y];
  const W = chainWorld(rig, B, K.AIM), mz = rig.anchors.muzzle;
  const grip = xf(W, B.gunL, bone('gunL').x, bone('gunL').y);
  const tip = xf(W, B.gunL, mz.x, mz.y);
  K.aimL = [grip[0], grip[1], Math.atan2(tip[1] - grip[1], tip[0] - grip[0])];
  return K;
}

/* ───────── 待机 ───────── */
/** 站立待机层，乘权重 w 叠加（倒下 / 复苏时用 ±w 把它渐出 / 渐入，状态切换那一帧不跳）。 */
function idleNormal(P, t, c, K, w) {
  const p = K.idle, I = K.i, a = (TAU / (p.breath || 2.6)) * t, s2 = Math.sin(a * 0.5);
  const hipY = (p.hipY ?? 8) * w, hipX = (p.hipX ?? 5) * w, gs = (p.gunSway ?? 0.03) * w, tl = (p.tail ?? 0.02) * w;
  P[I.hip + 2] += -hipY * Math.sin(a);
  P[I.hip + 1] += hipX * s2;                                   // 重心左右（5.2 秒一个来回）
  P[I.chest + 4] += 0.012 * w * Math.sin(a - 0.4);
  P[I.chest] += w * (0.012 * s2 + 0.006 * Math.sin(a));
  P[I.head] += w * (0.024 * Math.sin(a - 0.8) - 0.01 * s2);
  // 双马尾：同频不同相（越往下越滞后）；动作里的甩动交给弹簧
  P[I.tailR1] += tl * Math.sin(a - 1.4); P[I.tailR2] += 1.5 * tl * Math.sin(a - 2.1);
  P[I.tailL1] += 0.9 * tl * Math.sin(a - 1.2); P[I.tailL2] += 1.4 * tl * Math.sin(a - 1.9);
  // 手臂与枪口轻晃：举主枪的手随呼吸极轻地上下，垂下的副枪枪尖慢慢晃
  P[I.armRU] += 0.012 * w * Math.sin(a - 0.3); P[I.armRF] += 0.012 * w * Math.sin(a - 0.8); P[I.gunR] += gs * Math.sin(a - 1.3);
  P[I.armLU] += -0.012 * w * Math.sin(a - 0.2); P[I.armLF] += 0.01 * w * Math.sin(a - 0.6); P[I.gunL] += 0.7 * gs * Math.sin(a - 1.0);
  // 每两次呼吸提一次主枪手。肘先动，枪口稍后跟上，副枪手继续低垂。
  const lift = (1 + Math.cos(a * 0.5)) / 2;
  const wrist = (1 + Math.cos(a * 0.5 - 0.28)) / 2;
  const al = p.armLift || ARM_LIFT;
  P[I.armLF] -= al[0] * w * lift * lift;
  P[I.gunL] -= al[1] * w * wrist * wrist;
  P[I.head] += 0.043 * w * s2;
  // 膝盖：随呼吸极轻屈伸（最小屈膝 0.6°–4.6°）；重心移到哪条腿，那条略直
  const kb = (0.045 - 0.035 * Math.sin(a)) * w;
  P[I.shinR] += kb + 0.012 * w * s2; P[I.shinL] += kb - 0.012 * w * s2;
}

const ARM_LIFT = [0.17, 0.06];
const FLING = { gunR: [0.22, 0.25, 0.2], gunL: [-0.1, -0.1, -0.15] };

/** 发饰火焰：绕根部摇曳 + 伸缩（两个不成倍数的频率，看不出循环）。 */
function flames(P, t, K) {
  const f = K.idle.flame || [0.07, 0.05], amp = f[0], rot = f[1];
  flameOne(P, K.i.flameR, K.flR, rot * Math.sin(t * 3.1) + 0.4 * rot * Math.sin(t * 7.3 + 1), 1 - 0.4 * amp * Math.sin(t * 5.3 + 0.5), 1 + amp * Math.sin(t * 4.1));
  flameOne(P, K.i.flameL, K.flL, rot * Math.sin(t * 2.7 + 2) + 0.4 * rot * Math.sin(t * 6.7), 1 - 0.4 * amp * Math.sin(t * 4.9 + 2), 1 + amp * Math.sin(t * 3.7 + 1.3));
}
function flameOne(P, o, F, th, sx, sy) {
  // 要绕 C = J + d 转 / 缩，但骨骼的轴心在 J：补平移 t = d − R·S·d
  const dx = F[2], dy = F[3], c = Math.cos(th), s = Math.sin(th);
  P[o] += th; P[o + 1] += dx - (c * sx * dx - s * sy * dy); P[o + 2] += dy - (s * sx * dx + c * sy * dy);
  P[o + 3] += sx - 1; P[o + 4] += sy - 1;
}

/** 星魂漂浮（state = 'down' 的待机）：蜷身 + 上浮 + 半透明 + 慢慢起伏。 */
function idleDown(P, t, c, K) {
  const p = K.down;
  addScaled(P, K.SOUL, 1);
  c.out.air += p.lift ?? 160;
  c.out.alpha *= p.alpha ?? 0.6;
  // revive / death 期间运行时仍按 down 跑待机层：起伏交给动作层按进度渐出（结束那一帧不跳）
  if (c.act !== 'revive' && c.act !== 'death') soulDrift(P, t, c, K, 1);
}
/** 星魂的慢起伏（3.2 秒一个周期），乘权重 w 叠加。 */
function soulDrift(P, t, c, K, w) {
  if (w === 0) return;
  const I = K.i, a = (TAU / 3.2) * t;
  P[I.hip] += 0.03 * w * Math.sin(a * 0.5);
  P[I.chest] += 0.02 * w * Math.sin(a - 0.6); P[I.head] += 0.03 * w * Math.sin(a - 1.1);
  P[I.armLU] += 0.05 * w * Math.sin(a - 0.9); P[I.armRU] += 0.04 * w * Math.sin(a - 0.7);
  P[I.tailR1] += 0.03 * w * Math.sin(a - 1.5); P[I.tailR2] += 0.05 * w * Math.sin(a - 2.2);
  P[I.tailL1] += 0.03 * w * Math.sin(a - 1.3); P[I.tailL2] += 0.05 * w * Math.sin(a - 2.0);
  c.out.air += 8 * w * Math.sin(a);
}

function idle(P, t, c) {
  const K = c.K, tt = t;   // 运行时已把本实例的相位 c.phase 加进 t（actor.js pose()），这里不再加
  c.tIdle = tt;            // 本帧的待机时钟：倒下 / 复苏的动作层要用它把两种待机互相渐变（每帧先调 idle 再调动作，只在本帧内有效）
  flames(P, tt, K);
  if (c.state === 'down') idleDown(P, tt, c, K); else idleNormal(P, tt, c, K, 1);
  hang(P, K, tilt(P, K));
}

/* ───────── 马尾"垂挂"：头 / 胸 / 髋转了多少，马尾根部反向转回 HANG 倍，长马尾不跟着头甩成水平 ───────── */
const HANG = 0.8;
const tilt = (P, K) => P[K.i.hip] + P[K.i.chest] + P[K.i.head];
function hang(P, K, d) { P[K.i.tailR1] -= HANG * d; P[K.i.tailL1] -= HANG * d; }
/** 给动作函数套上垂挂补偿（只补本动作层新加的转角；待机层自己补过了）。模块加载时建一次，不在帧里分配。 */
const hung = (fn) => function (P, t, c) { const r0 = tilt(P, c.K); fn(P, t, c); hang(P, c.K, tilt(P, c.K) - r0); };

/* ───────── 射击（attack 与 cast 共用）───────── */
/** 只修正主枪手的指向，后坐沿同一只手传回肩膀。 */
function aimFix(P, c, K, weight, limit) {
  if (!weight || !Number.isFinite(c.aimX) || !Number.isFinite(c.aimY)) return;
  const grip = K.aimL;
  const angle = Math.atan2(c.aimY - grip[1], c.aimX - grip[0]) - grip[2];
  const turn = Math.max(-limit, Math.min(limit, angle)) * weight;
  P[K.i.armLF] += 0.45 * turn;
  P[K.i.gunL] += 0.55 * turn;
}
function recoil(P, t, K, action) {
  const I = K.i, strength = recoilEnv(t, action.hit);
  const wrist = action.p.recoil * strength;
  P[I.gunL] -= wrist;
  P[I.armLF] -= 0.40 * wrist;
  P[I.armLU] -= 0.12 * wrist;
  P[I.chest] -= 0.016 * strength;
  P[I.hip + 1] -= action.p.kick * strength;
}

function attack(P, t, c) {
  const K = c.K, p = K.attack;
  const weight = smooth(p.raise[0], p.raise[1], t) * (1 - smooth(p.lower[0], p.lower[1], t));
  addScaled(P, K.AIM, weight);
  aimFix(P, c, K, weight, p.aimMax);
  recoil(P, t, K, c.rig.actions.attack);
}

function cast(P, t, c) {
  const K = c.K, p = K.cast, ld = p.load || [0, 0.3], sn = p.snap || [0.3, 0.4], lo = p.lower || [0.56, K.castDur], I = K.i;
  let w = 0;
  if (t < ld[1]) {
    const u = easeInOutSine(clamp01((t - ld[0]) / (ld[1] - ld[0] - 0.08)));
    lerpAdd(P, K.ZERO, K.LOAD, u, 1);
    // 装填：上指的枪在 0.6–1.0 段往后一甩再回（"上膛"）
    const v = clamp01((t - ld[0]) / (ld[1] - ld[0])), cock = Math.sin(Math.PI * clamp01((v - 0.6) / 0.4));
    P[I.gunL] -= 0.2 * cock; P[I.armLF] += 0.08 * cock;
  } else if (t < sn[1]) { const u = easeInOutSine(clamp01((t - sn[0]) / (sn[1] - sn[0]))); lerpAdd(P, K.LOAD, K.AIM, u, 1); w = u; }
  else if (t < lo[0]) { addScaled(P, K.AIM, 1); w = 1; }
  else { const u = easeInOutSine(clamp01((t - lo[0]) / (lo[1] - lo[0]))); lerpAdd(P, K.AIM, K.ZERO, u, 1); w = 1 - u; }
  aimFix(P, c, K, w, p.aimMax ?? 0.3);
  recoil(P, t, K, c.rig.actions.cast);
}

/* ───────── 受击 ───────── */
function hit(P, t, c) {
  const K = c.K, p = K.hit, I = K.i, dur = 0.42;
  const m = c.blocked ? p.blocked ?? 0.4 : c.heavy ? p.heavy ?? 1.5 : 1;
  const fade = 1 - smooth(dur - 0.13, dur, t);
  const push = (t < 0.05 ? easeOutQuad(t / 0.05) : Math.exp(-(t - 0.05) / 0.11)) * fade * m;
  const lean = (t < 0.07 ? easeOutQuad(t / 0.07) : Math.exp(-(t - 0.07) / 0.12)) * fade * m;
  const sq = Math.exp(-t / 0.09) * Math.cos((TAU * t) / 0.24) * fade * m;
  const L = p.lean ?? 0.22;
  P[I.root + 1] += -(p.push ?? 90) * push;                       // 击退（根骨骼平移，两脚跟着滑）
  P[I.hip + 1] += 7 * Math.sin(t * 95) * Math.exp(-t / 0.05) * m; // 抖动在 hip，脚不跟着抖
  P[I.hip + 3] += 0.05 * sq; P[I.hip + 4] += -0.07 * sq;        // 挤压回弹在 hip
  P[I.chest] += -L * lean; P[I.head] += -0.7 * L * lean;
  // 两臂被甩：副枪（垂下）那只往后（顺时针），主枪（举起）那只往上扬、枪口上跳
  const fr = (p.fling && p.fling.gunR) || FLING.gunR, fl = (p.fling && p.fling.gunL) || FLING.gunL;
  P[I.armRU] += fr[0] * lean; P[I.armRF] += fr[1] * lean; P[I.gunR] += fr[2] * lean;
  P[I.armLU] += fl[0] * lean; P[I.armLF] += fl[1] * lean; P[I.gunL] += fl[2] * lean;
  P[I.legR] += -0.02 * push; P[I.legL] += -0.02 * push;
  // 膝盖缓冲晚一拍（0.09 秒最深，停 1 帧）
  const kn = (t < 0.09 ? easeOutQuad(t / 0.09) : t < 0.123 ? 1 : Math.exp(-(t - 0.123) / 0.13)) * fade * m;
  P[I.root + 2] += (p.knee ?? 11) * kn;
}

/* ───────── 倒下（星魂）/ 复苏 / 死亡 ───────── */
function down(P, t, c) {
  const K = c.K, p = K.down;
  // 0–0.25 膝一软塌下去；0.25–0.7 蜷身上浮成星魂、变半透明
  const a = easeOutQuad(clamp01(t / 0.25)), b = easeInOutSine(clamp01((t - 0.22) / 0.48));
  const sag = p.sag ?? 26, I = K.i;
  addScaled(P, K.SLUMP, a * (1 - b));
  addScaled(P, K.SOUL, b);
  P[I.root + 2] += (sag - K.SLUMP[I.root + 2]) * a * (1 - b);
  c.out.air += (p.lift ?? 160) * b;
  c.out.alpha *= 1 - (1 - (p.alpha ?? 0.6)) * b;
  // 站立待机渐出、星魂起伏渐入：结束时正好等于 state = 'down' 的待机
  idleNormal(P, c.tIdle, c, K, -b); soulDrift(P, c.tIdle, c, K, b);
}

function revive(P, t, c) {
  const K = c.K, p = K.revive, I = K.i, lift = p.lift ?? 160, al = p.alpha ?? 0.6;
  // 0–0.38 舒展、落回地面（easeIn：越落越快），0.38 落地屈膝缓冲，0.6 回待机；0.1–0.3 一下闪亮
  const u = easeInQuad(clamp01(t / 0.38)), soul = 1 - easeInOutSine(clamp01(t / 0.38));
  if (c.state === 'down') {
    // 运行时在 revive 期间仍按 down 跑待机层（已叠了 SOUL、air = lift、alpha × al）：这里往回抵
    addScaled(P, K.SOUL, -(1 - soul));
    c.out.air -= lift * u;
    c.out.alpha *= Math.min(1 / al, 1 + (1 / al - 1) * clamp01(t / 0.3));
    // 星魂起伏渐出、站立待机渐入：结束切回 idle 时不跳
    soulDrift(P, c.tIdle, c, K, soul); idleNormal(P, c.tIdle, c, K, 1 - soul);
  } else {
    addScaled(P, K.SOUL, soul);
    c.out.air += lift * (1 - u);
    c.out.alpha *= al + (1 - al) * clamp01(t / 0.3);
  }
  const fl = p.flash ?? 0.6;
  const f = t < 0.1 ? 0 : t < 0.18 ? (t - 0.1) / 0.08 : Math.max(0, 1 - (t - 0.18) / 0.14);
  if (fl * f > c.out.flash) c.out.flash = fl * f;
  // 落地缓冲：0.38 着地，2 帧压到最深再回弹
  if (t > 0.38) { const v = t - 0.38, k = v < 0.067 ? easeOutQuad(v / 0.067) : 1 - easeInOutSine(clamp01((v - 0.067) / 0.15)); P[I.root + 2] += (p.land ?? 9) * k; }
}

function death(P, t, c) {
  const K = c.K, p = K.death, I = K.i;
  const a = easeOutQuad(clamp01(t / 0.3));
  if (c.state === 'down') addScaled(P, K.SOUL, -a);   // 星魂状态下直接死：先把蜷身收掉
  addScaled(P, K.SLUMP, a);
  P[I.root + 2] += ((p.sag ?? 34) - K.SLUMP[I.root + 2]) * a;
  P[I.chest] += 0.1 * easeInOutSine(clamp01((t - 0.2) / 0.4));
  c.out.air -= (p.sink ?? 40) * easeInQuad(clamp01((t - 0.3) / 0.4));
  c.out.alpha *= 1 - easeInOutSine(clamp01((t - 0.25) / 0.45));
}

/** @type {import('../contracts.js').MotionDef} */
const gunner = { id: 'gunner', setup, idle, actions: { attack: hung(attack), hit: hung(hit), cast: hung(cast), down: hung(down), revive: hung(revive), death: hung(death) } };
export default gunner;
export { gunner };
