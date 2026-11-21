/* 露缇亚（旧版）动作模块 · C 岗（演员系统 v1 §4）
 * 移植自骨骼试水 v1（art/骨骼试水_v1/index.html 的 addIdle / addAttack / addHit，修复第 1 轮版本），补 cast / down / revive / death / move / windup。
 * 全部数值在 assets/actors/lutia/rig.json 的 actions.*.p（关键姿势表、时刻、幅度），本文件只解释；调参改 json，不改代码。
 *
 * 约定（与骨骼试水一致，运行时据此做贴地反解）：
 *   - P 每根骨骼 [转角, 平移 x, 平移 y, 缩放 x, 缩放 y]，本模块一律"往上加"（缩放写增量）；ref 像素、弧度、正 = 顺时针。
 *   - 根骨骼只平移：P[root] = [0, 前后位置, 下压量 D, ·, ·]；D = 髋往下沉多少，运行时（kit.solveLegs，读 bones[].contact）
 *     在 idle + 动作层之后、弹簧之前按余弦定理逐腿反解屈膝，两只鞋底贴地；离地高度写 c.out.air，贴地求解之后才叠到根 y 上。
 *   - 腿：大腿槽 = 整条腿摆角，小腿槽 = 最小屈膝（空中收腿 / 待机微屈），脚掌槽 = 脚掌世界倾角（正 = 脚跟抬起）。
 *   - 倾斜 / 挤压放在 hip（只带上身和裙子，坑 V2）。
 *   - c.out：本模块只在用到时写 air / flash / alpha / ghost0 / ghost1（假定运行时每帧先复位成 0 / 0 / 1 / 0 / 0）；
 *     down / revive / death 的 air、alpha 写绝对值（覆盖星魂待机写的值）。
 *   - 近战位移：attack 自带前冲 p.reach（命中帧根骨骼前移 420 ref px）并在 0.42–0.58 后跳回原位；PlayOpts.dx 的其余部分
 *     由运行时整体平移补足（dx − reach），本模块不读 c.dx。move 只给"两次小跳"的姿势，整体平移由运行时做。
 *   - down / revive 不管运行时在动作开始还是结束时切 c.state，都接得上：c.state === 'down' 时待机层已叠了星魂姿势，这里扣掉。
 * 每帧零分配：setup 把关键姿势表预烘成 Float32Array，姿势函数只读写数组。
 */

const PI = Math.PI;
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const EASE = {
  linear: (u) => u,
  inOutSine: (u) => 0.5 - 0.5 * Math.cos(PI * u),
  inSine: (u) => 1 - Math.cos((PI * u) / 2),
  outQuart: (u) => 1 - (1 - u) ** 4,
  outQuad: (u) => 1 - (1 - u) * (1 - u),
  inOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
};
const BONES = ['root', 'hip', 'chest', 'head', 'hair', 'cape', 'armRU', 'armRF', 'sword', 'armLU', 'handL',
  'legR', 'legL', 'skirt', 'shinR', 'shinL', 'footR', 'footL'];

/* ---------- 加载时 ---------- */
function bake(pose, B, NB) {                       // { 骨骼: [5 个数] } → Float32Array(NB*5)
  const a = new Float32Array(NB * 5);
  if (pose) for (const k in pose) {
    if (B[k] === undefined) throw new Error(`lutia: 关键姿势里的骨骼 ${k} 不在 rig.bones 里`);
    const v = pose[k]; for (let i = 0; i < 5; i++) a[B[k] * 5 + i] = v[i] || 0;
  }
  return a;
}
function bakeTrack(p, B, NB, name) {               // { T, ease, K } → { T: Float32Array, E: [fn], K: [Float32Array] }
  if (!p || !p.T || !p.K || p.K.length !== p.T.length || !p.ease || p.ease.length !== p.T.length - 1)
    throw new Error(`lutia: actions.${name}.p 需要 T / K（等长）和 ease（少一个）`);
  return { T: Float32Array.from(p.T), E: p.ease.map((e) => { if (!EASE[e]) throw new Error(`lutia: 未知缓动 ${e}`); return EASE[e]; }),
    K: p.K.map((k) => bake(k, B, NB)), n: p.T.length };
}
// 关键姿势表插值：t 落在第 i 段，按该段缓动在 K[i] → K[i+1] 之间插值，叠加到 P（乘 w）
function addTrack(P, tr, t, w) {
  const T = tr.T, n = tr.n;
  let i = 0; while (i < n - 2 && t > T[i + 1]) i++;
  const u = tr.E[i](clamp01((t - T[i]) / (T[i + 1] - T[i]))), A = tr.K[i], Bk = tr.K[i + 1];
  for (let k = 0, m = A.length; k < m; k++) P[k] += (A[k] + (Bk[k] - A[k]) * u) * w;
}
function addPose(P, A, w) { if (w !== 0) for (let k = 0, m = A.length; k < m; k++) P[k] += A[k] * w; }

function setup(rig, B) {
  for (const n of BONES) if (B[n] === undefined) throw new Error(`lutia: 缺骨骼 ${n}`);
  const NB = rig.bones.length, A = rig.actions;
  const ip = A.idle.p, soul = ip.soul;
  const K = {
    NB,
    idle: { w: (2 * PI) / ip.period, breath: ip.breath, sway: ip.sway, chestSY: ip.chestSY, kb0: ip.knee[0], kb1: ip.knee[1] },
    soul: { lift: soul.lift, bob: soul.bob, w: (2 * PI) / soul.period, alpha: soul.alpha, pose: bake(soul.pose, B, NB) },
    attack: Object.assign(bakeTrack(A.attack.p, B, NB, 'attack'), {
      jump: A.attack.p.jump, tuck: A.attack.p.tuck, landD: A.attack.p.landD, landIn: A.attack.p.landIn, landBob: A.attack.p.landBob,
      gh: Float32Array.from(A.attack.p.ghost), dur: A.attack.dur }),
    hit: Object.assign({}, A.hit.p),
    cast: bakeTrack(A.cast.p, B, NB, 'cast'),
    down: Object.assign({}, A.down.p, { sinkPose: bake(A.down.p.sinkPose, B, NB) }),
    revive: Object.assign({}, A.revive.p, { proud: bake(A.revive.p.proud, B, NB), dur: A.revive.dur }),
    death: Object.assign({}, A.death.p, { pose: bake(A.death.p.pose, B, NB) }),
    move: Object.assign({}, A.move.p, { dur: A.move.dur }),
    windup: bakeTrack(A.windup.p, B, NB, 'windup'),
  };
  return K;
}

/* ---------- 待机 ---------- */
// 2.6 秒一个呼吸；重心 5.2 秒一个来回；各部件同频不同相（"跟随"）。c.phase 让不同实例不同步。
function idle(P, t, c) {
  const B = c.B, K = c.K;
  const I = K.idle, a = I.w * (t + c.phase), s2 = Math.sin(a * 0.5), H0 = B.hip * 5;
  P[H0 + 2] += -I.breath * Math.sin(a);
  P[H0 + 1] += I.sway * s2;                                    // 重心左右
  P[B.chest * 5 + 4] += I.chestSY * Math.sin(a - 0.4);         // 胸口一吸一呼
  P[B.chest * 5] += 0.014 * s2 + 0.008 * Math.sin(a);
  P[B.head * 5] += 0.028 * Math.sin(a - 0.8) - 0.01 * s2;
  P[B.hair * 5] += 0.018 * Math.sin(a - 1.5);
  P[B.cape * 5] += 0.052 * Math.sin(a * 0.5 - 1.2);
  P[B.skirt * 5] += 0.012 * Math.sin(a * 0.5 - 0.9);
  P[B.skirt * 5 + 3] += 0.008 * Math.sin(a - 1.1);
  P[B.armRU * 5] += 0.03 * Math.sin(a - 0.3);
  P[B.armRF * 5] += 0.03 * Math.sin(a - 0.8);
  P[B.sword * 5] += 0.035 * Math.sin(a - 1.3);                 // 剑尖轻晃
  // 重心落向前脚时收肘提剑，另一只手略往回摆以平衡。
  const guard = (1 + s2) * 0.5;
  P[B.armRF * 5] -= 0.105 * guard;
  P[B.handL * 5] += 0.09 * guard;
  P[B.armLU * 5] += -0.04 * Math.sin(a - 0.2);
  P[B.handL * 5] += 0.07 * Math.sin(a - 0.9);
  // 膝盖随呼吸极轻地屈伸（最小屈膝 0.6°–4.6°）；重心移到哪条腿，那条腿略直
  const kb = I.kb0 - I.kb1 * Math.sin(a);
  P[B.shinR * 5] += kb + 0.012 * s2; P[B.shinL * 5] += kb - 0.012 * s2;
  if (c.state === 'down') soulIdle(P, t + c.phase, c);
}
// 星魂（down 状态）= 常态待机 + 静态蜷身姿势 + 上浮（离地上下飘）+ 半透明。
// 蜷身姿势必须是静态的：down / revive 在动作里按比例加 / 扣它，结束时才与待机逐值相等（后发 / 披肩 / 裙摆的飘动由常态待机给）。
function soulIdle(P, t, c) {
  const S = c.K.soul;
  addPose(P, S.pose, 1);
  c.out.air = S.lift + S.bob * Math.sin(S.w * t);
  c.out.alpha = S.alpha;
}

/* ---------- 动作 ---------- */
// 攻击：预备 → 蓄力顶点停顿 → 劈下（命中 0.29）→ 随势压低 → 后跳归位 → 落地缓冲
function attack(P, t, c) {
  const B = c.B, A = c.K.attack, T = A.T, R0 = B.root * 5;
  addTrack(P, A, t, 1);
  const tFt = T[4], tLand = T[5], tEnd = T[6];
  if (t > tFt && t < tLand) {                                  // 后跳：抛物线离地（贴地求解之后叠加），空中收膝；弓步下压在起跳后 40% 时间里收完
    const v = (t - tFt) / (tLand - tFt), s = 4 * v * (1 - v);
    P[R0 + 2] *= 1 - smooth(0, 0.4, v);
    c.out.air += A.jump * s;
    P[B.shinR * 5] += A.tuck * s; P[B.shinL * 5] += A.tuck * s;
  } else if (t >= tLand) {                                     // 落地：2 帧压到 landD，再回弹，上身顺势轻弹
    const v = t - tLand, rest = tEnd - tLand - A.landIn;
    const k = v < A.landIn ? EASE.outQuad(v / A.landIn) : 1 - EASE.inOutSine(clamp01((v - A.landIn) / rest));
    P[R0 + 2] += A.landD * k;
    if (v > A.landIn) P[B.hip * 5 + 2] -= A.landBob * Math.sin(PI * clamp01((v - A.landIn) / rest));
  }
  // 前冲残影：挥砍段出现、命中帧前后淡出（残影姿势由运行时按 0.045 / 0.09 秒回溯求）
  const g = A.gh, fade = 1 - smooth(g[1] - 0.04, g[1] + 0.03, t);
  if (fade > 0 && t > g[0] - 0.05) {
    if (t - 0.045 >= g[0] - 0.05) c.out.ghost0 = g[2] * fade;
    if (t - 0.09 >= g[0] - 0.05) c.out.ghost1 = g[3] * fade;
  }
}

// 受击：0.05s 被推后（指数回落）+ 胸 / 头后仰 + hip 阻尼挤压 + 晚一拍的膝盖缓冲 + 闪白；heavy / blocked 只改幅度和闪白
function hit(P, t, c) {
  const B = c.B, H = c.K.hit, R0 = B.root * 5, H0 = B.hip * 5;
  const m = c.blocked ? H.blocked : c.heavy ? H.heavy : null;
  const k = m ? m[0] : 1, fpk = m ? m[1] : H.flash[0];
  const fade = 1 - smooth(0.28, 0.4, t);
  const push = (t < 0.05 ? EASE.outQuad(t / 0.05) : Math.exp(-(t - 0.05) / 0.11)) * fade * k;
  const lean = (t < 0.07 ? EASE.outQuad(t / 0.07) : Math.exp(-(t - 0.07) / 0.12)) * fade * k;
  const sq = Math.exp(-t / 0.09) * Math.cos((2 * PI * t) / 0.24) * fade * k;
  P[R0 + 1] += -H.push * push;                                 // 击退：根骨骼平移
  P[H0 + 1] += 7 * k * Math.sin(t * 95) * Math.exp(-t / 0.05); // 抖动放在 hip：脚不跟着抖
  P[H0 + 3] += 0.05 * sq; P[H0 + 4] += -0.075 * sq;            // 挤压回弹放在 hip
  P[B.chest * 5] += -0.24 * lean; P[B.head * 5] += -0.16 * lean;
  P[B.armRU * 5] += -0.28 * lean; P[B.armRF * 5] += -0.2 * lean; P[B.sword * 5] += -0.3 * lean;
  P[B.armLU * 5] += 0.4 * lean; P[B.handL * 5] += 0.3 * lean;
  P[B.legR * 5] += -0.02 * push; P[B.legL * 5] += -0.02 * push;
  // 膝盖缓冲：先打到胸口，0.09 秒膝盖才压到最深、停 1 帧，再回弹
  const kn = (t < 0.09 ? EASE.outQuad(t / 0.09) : t < 0.123 ? 1 : Math.exp(-(t - 0.123) / 0.13)) * fade * Math.min(k, 1.2);
  P[R0 + 2] += H.kneeD * kn;
  if (fpk > 0) c.out.flash = fpk * Math.max(0, 1 - t / H.flash[1]) ** 1.3;
}

// 施法：后撤蓄势（剑竖到身前、左手收回）→ 左手推掌释放（0.30，hand 锚点）→ 收势
function cast(P, t, c) { addTrack(P, c.K.cast, t, 1); }

// 蓄势：半蓄力停住再收回（没有命中帧）
function windup(P, t, c) { addTrack(P, c.K.windup, t, 1); }

// 倒下成星魂：膝软下沉 → 上浮、变淡、蜷身
function down(P, t, c) {
  const B = c.B, D = c.K.down, S = c.K.soul;
  const s = EASE.inOutSine(clamp01((t - D.sink[0]) / (D.sink[1] - D.sink[0])));
  const r = EASE.inOutSine(clamp01((t - D.rise[0]) / (D.rise[1] - D.rise[0])));
  const base = c.state === 'down' ? 1 : 0;                      // 待机层已叠了星魂姿势时扣掉
  const sk = s * (1 - r);
  addPose(P, D.sinkPose, sk);
  addPose(P, S.pose, r - base);
  P[B.root * 5 + 2] += D.sinkD * sk;
  c.out.air = S.lift * r;
  c.out.alpha = 1 + (S.alpha - 1) * r;
  if (t < D.flash[1]) c.out.flash = D.flash[0] * (1 - t / D.flash[1]);
}

// 复苏：星魂下落 → 落地屈膝缓冲 → 起身挺胸；途中闪一下
function revive(P, t, c) {
  const B = c.B, R = c.K.revive, S = c.K.soul;
  const f = EASE.inOutSine(clamp01((t - R.fall[0]) / (R.fall[1] - R.fall[0])));
  const base = c.state === 'down' ? 1 : 0;
  addPose(P, S.pose, 1 - f - base);
  c.out.air = S.lift * (1 - f);
  c.out.alpha = S.alpha + (1 - S.alpha) * f;
  const l0 = R.land[0], l1 = R.land[1];
  if (t >= l0) {
    const k = t < l1 ? EASE.outQuad((t - l0) / (l1 - l0)) : 1 - EASE.inOutSine(clamp01((t - l1) / (R.dur - l1)));
    P[B.root * 5 + 2] += R.landD * k;
    addPose(P, R.proud, Math.sin(PI * clamp01((t - l1) / (R.dur - l1))));
  }
  const fl = R.flash, d = Math.abs(t - fl[0]);
  if (d < fl[2]) c.out.flash = fl[1] * (1 - d / fl[2]);
}

// 死亡：闪白 → 跪沉 → 化光上散（淡出）
function death(P, t, c) {
  const B = c.B, D = c.K.death;
  const s = EASE.inOutSine(clamp01((t - D.sink[0]) / (D.sink[1] - D.sink[0])));
  const f = EASE.inSine(clamp01((t - D.fade[0]) / (D.fade[1] - D.fade[0])));
  addPose(P, D.pose, s);
  P[B.root * 5 + 2] += D.sinkD * s;
  c.out.air = D.rise * f;
  c.out.alpha = 1 - f;
  if (t < D.flash[1]) c.out.flash = D.flash[0] * (1 - t / D.flash[1]);
}

// 回位移动：两次小跳（起跳前微蹲 → 抛物线离地 + 收膝），最后落地缓冲；上身略前倾、剑略收
function move(P, t, c) {
  const B = c.B, M = c.K.move, R0 = B.root * 5;
  const tail = 0.08, span = M.dur - tail, hop = span / M.hops;
  P[B.hip * 5] += M.lean * Math.min(1, t / 0.08) * (1 - smooth(span, M.dur, t));
  P[B.armRU * 5] += -0.12 * Math.sin(PI * clamp01(t / M.dur));
  if (t < span) {
    const v = (t % hop) / hop;
    if (v < 0.25) P[R0 + 2] += M.landD * Math.sin(PI * v / 0.25);
    else {
      const w = (v - 0.25) / 0.75, s = 4 * w * (1 - w);
      c.out.air += M.height * s;
      P[B.shinR * 5] += M.tuck * s; P[B.shinL * 5] += M.tuck * s;
      P[B.footR * 5] += 0.25 * s; P[B.footL * 5] += 0.25 * s;
    }
  } else P[R0 + 2] += M.landD * Math.sin(PI * clamp01((t - span) / tail));
}

// playAction('idle') = 打断回待机：动作层什么都不加（待机层照常）
function idleAct() {}

const ACTIONS = { idle: idleAct, attack, hit, cast, down, revive, death, move, windup };
// contracts.js 口径：actions[名] 就是 PoseFn；规格 §4 的写法是 actions[名].pose —— 两种都接得住
for (const k in ACTIONS) ACTIONS[k].pose = ACTIONS[k];

/** @type {import('../contracts.js').MotionDef} */
export const lutia = Object.freeze({ id: 'lutia', setup, idle, actions: Object.freeze(ACTIONS) });
export default lutia;
