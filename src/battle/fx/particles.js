/* 画布粒子 + 飞行星芒（旅行者）：结构数组、预分配，帧循环里零分配。
 * 纯逻辑：step(dt) 推进、draw(g, sprites) 画（g 是 CanvasRenderingContext2D 或测试桩），不碰 DOM。
 * - 粒子：火花、引爆碎芒、消散 / 复苏的上升光点。
 * - 旅行者：沿路径飞行的星芒（星魂之助、孢爆等飞向目标，刻印星芒落下，回响沿星光连线飞回），
 *   拖尾按时间回溯重算位置（不存历史帧），落地时可以就地炸一小簇粒子。
 * 精灵编号由调用方定（sprites[k] 是一张小画布）；本文件只存编号。
 */
import { travPos, TP, T_AX, T_AY, T_CX, T_CY, T_BX, T_BY, T_SPLIT, T_L, T_TEND, quadInto } from './paths.js';

/* 粒子预设（速度单位 px/ms，时长 ms，尺寸 px；速度 / 时长随 speed 换算）。 */
export const PRESET = Object.freeze({
  spark: Object.freeze({ sMin: 0.35, sMax: 0.75, lMin: 180, lMax: 320, zMin: 6, zMax: 12, drag: 0.006, grav: 0, cone: 0 }),
  shard: Object.freeze({ sMin: 0.22, sMax: 0.55, lMin: 360, lMax: 560, zMin: 10, zMax: 20, drag: 0.004, grav: 0, cone: 0 }),
  rise: Object.freeze({ sMin: 0.03, sMax: 0.09, lMin: 600, lMax: 950, zMin: 8, zMax: 16, drag: 0.001, grav: -0.00005, cone: 0.9 }),
  pop: Object.freeze({ sMin: 0.08, sMax: 0.22, lMin: 260, lMax: 420, zMin: 7, zMax: 13, drag: 0.004, grav: -0.0002, cone: 1.2 }),
});

const TRAIL = 7;            // 拖尾采样数
const TRAIL_STEP = 0.028;   // 拖尾相邻采样的进度差

export function createParticles(opts) {
  const CAP = (opts && opts.cap) || 256;
  const TCAP = (opts && opts.travCap) || 24;

  /* —— 粒子（结构数组）—— */
  const X = new Float32Array(CAP), Y = new Float32Array(CAP);
  const VX = new Float32Array(CAP), VY = new Float32Array(CAP);
  const AGE = new Float32Array(CAP), LIFE = new Float32Array(CAP);
  const SIZE = new Float32Array(CAP), DRAG = new Float32Array(CAP), GRAV = new Float32Array(CAP);
  const SPR = new Uint8Array(CAP);
  let n = 0, evict = 0;

  /* —— 旅行者 —— */
  const TK = new Uint8Array(TCAP), TS = new Uint8Array(TCAP), TLAND = new Uint8Array(TCAP);
  const TAGE = new Float32Array(TCAP), TDELAY = new Float32Array(TCAP), TDUR = new Float32Array(TCAP), TSIZE = new Float32Array(TCAP);
  const TF = new Float32Array(TCAP * TP);
  let tn = 0, tEvict = 0;

  const P = { x: 0, y: 0 };   // 位置暂存（零分配）

  /* 视觉用的确定性随机（xorshift32）：同一操作序列画面一致，截图可比；与规则随机无关。 */
  let seed = 0x2545f491;
  function rnd() {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  }

  const sys = {
    bx0: 0, by0: 0, bx1: 0, by1: 0,   // 上一次 draw 画到的范围（设计坐标；调用方据此只擦这一块）
    spawn, burst, line, echo, step, draw, clear,
    count() { return n; },
    travelers() { return tn; },
    alive() { return n > 0 || tn > 0; },
  };

  function spawn(x, y, vx, vy, life, size, spr, drag, grav) {
    let i;
    if (n < CAP) i = n++;
    else { i = evict; evict = (evict + 1) % CAP; }   // 满了覆盖（按轮转，近似"最早"）
    X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;
    AGE[i] = 0; LIFE[i] = life; SIZE[i] = size; SPR[i] = spr; DRAG[i] = drag; GRAV[i] = grav;
  }

  /** 一簇粒子。pre = PRESET 之一；kd = 时长倍数（= 1 / speed）；sc = 尺寸缩放（站位 s）。 */
  function burst(x, y, count, pre, spr, kd, sc) {
    kd = kd || 1; sc = sc || 1;
    for (let k = 0; k < count; k++) {
      // cone = 0：全向；否则以正上方为中心、半角 cone（弧度）
      const ang = pre.cone > 0 ? -Math.PI / 2 + (rnd() * 2 - 1) * pre.cone : rnd() * Math.PI * 2;
      const sp = (pre.sMin + (pre.sMax - pre.sMin) * rnd()) * sc / kd;
      spawn(x, y, Math.cos(ang) * sp, Math.sin(ang) * sp,
        (pre.lMin + (pre.lMax - pre.lMin) * rnd()) * kd,
        (pre.zMin + (pre.zMax - pre.zMin) * rnd()) * sc,
        spr, pre.drag / kd, pre.grav / (kd * kd));
    }
  }

  function takeTrav() {
    let i;
    if (tn < TCAP) i = tn++;
    else { i = tEvict; tEvict = (tEvict + 1) % TCAP; }
    TAGE[i] = 0;
    return i;
  }

  /** 弧线飞行：a → b，lift = 控制点相对两端中点向上抬多少（负数向下）。dur / delay 已按 speed 换算。land = 落地时炸几个粒子。 */
  function line(ax, ay, bx, by, lift, dur, delay, spr, size, land) {
    const i = takeTrav(), o = i * TP;
    TK[i] = 0; TS[i] = spr; TLAND[i] = land > 0 ? land : 0;
    TDUR[i] = dur > 1 ? dur : 1; TDELAY[i] = delay > 0 ? delay : 0; TSIZE[i] = size;
    TF[o + T_AX] = ax; TF[o + T_AY] = ay; TF[o + T_BX] = bx; TF[o + T_BY] = by;
    TF[o + T_CX] = (ax + bx) / 2; TF[o + T_CY] = Math.min(ay, by) - lift;
  }

  /** 回响：从 (ax, ay) 拱起 lift、并入连线 l 的中点，再沿连线走到 tEnd（0 / 1）。 */
  function echo(ax, ay, l, tEnd, lift, dur, split, spr, size, land) {
    const i = takeTrav(), o = i * TP;
    TK[i] = 1; TS[i] = spr; TLAND[i] = land > 0 ? land : 0;
    TDUR[i] = dur > 1 ? dur : 1; TDELAY[i] = 0; TSIZE[i] = size;
    quadInto(l.x0, l.y0, l.cx, l.cy, l.x1, l.y1, 0.5, P);   // 连线中点
    TF[o + T_AX] = ax; TF[o + T_AY] = ay; TF[o + T_BX] = P.x; TF[o + T_BY] = P.y;
    TF[o + T_CX] = (ax + P.x) / 2; TF[o + T_CY] = Math.min(ay, P.y) - lift;
    TF[o + T_SPLIT] = split;
    const L = o + T_L;
    TF[L] = l.x0; TF[L + 1] = l.y0; TF[L + 2] = l.cx; TF[L + 3] = l.cy; TF[L + 4] = l.x1; TF[L + 5] = l.y1;
    TF[o + T_TEND] = tEnd;
  }

  function copyP(d, s) {
    X[d] = X[s]; Y[d] = Y[s]; VX[d] = VX[s]; VY[d] = VY[s]; AGE[d] = AGE[s]; LIFE[d] = LIFE[s];
    SIZE[d] = SIZE[s]; SPR[d] = SPR[s]; DRAG[d] = DRAG[s]; GRAV[d] = GRAV[s];
  }
  function copyT(d, s) {
    TK[d] = TK[s]; TS[d] = TS[s]; TLAND[d] = TLAND[s]; TAGE[d] = TAGE[s]; TDELAY[d] = TDELAY[s]; TDUR[d] = TDUR[s]; TSIZE[d] = TSIZE[s];
    const od = d * TP, os = s * TP;
    for (let k = 0; k < TP; k++) TF[od + k] = TF[os + k];
  }

  /** 推进 dt（虚拟 ms）。返回是否还有活着的东西。 */
  function step(dt) {
    for (let i = 0; i < n;) {
      const a = AGE[i] + dt;
      if (a >= LIFE[i]) { n--; if (i !== n) copyP(i, n); continue; }
      AGE[i] = a;
      let k = 1 - DRAG[i] * dt;
      if (k < 0) k = 0;
      VX[i] *= k;
      VY[i] = VY[i] * k + GRAV[i] * dt;
      X[i] += VX[i] * dt;
      Y[i] += VY[i] * dt;
      i++;
    }
    for (let i = 0; i < tn;) {
      const a = TAGE[i] + dt;
      if (a >= TDELAY[i] + TDUR[i]) {
        // 落地：在终点就地炸一小簇（落地粒子的时长不再换算 speed：尾巴，不影响节拍）
        if (TLAND[i] > 0) {
          travPos(TK[i], TF, i * TP, 1, P);
          burst(P.x, P.y, TLAND[i], PRESET.pop, TS[i], 1, TSIZE[i] / 18);
        }
        tn--;
        if (i !== tn) copyT(i, tn);
        continue;
      }
      TAGE[i] = a;
      i++;
    }
    return n > 0 || tn > 0;
  }

  /** 画一帧。sprites[k] 缺省时跳过（node 测试桩）。画完后 sys.bx0..by1 = 画到的范围。 */
  function draw(g, sprites) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const life = 1 - AGE[i] / LIFE[i];
      const s = SIZE[i] * (0.55 + 0.45 * life);
      const x = X[i] - s / 2, y = Y[i] - s / 2;
      const img = sprites[SPR[i]];
      g.globalAlpha = life;
      if (img) g.drawImage(img, x, y, s, s);
      if (x < x0) x0 = x; if (y < y0) y0 = y;
      if (x + s > x1) x1 = x + s; if (y + s > y1) y1 = y + s;
    }
    for (let i = 0; i < tn; i++) {
      const age = TAGE[i] - TDELAY[i];
      if (age < 0) continue;
      const u = age / TDUR[i];
      const img = sprites[TS[i]], o = i * TP;
      // 从尾到头画，头最亮最大
      for (let j = TRAIL; j >= 0; j--) {
        const uj = u - j * TRAIL_STEP;
        if (uj < 0) continue;
        travPos(TK[i], TF, o, uj, P);
        const f = 1 - j / (TRAIL + 1);
        const s = TSIZE[i] * (0.45 + 0.55 * f);
        const x = P.x - s / 2, y = P.y - s / 2;
        g.globalAlpha = j === 0 ? 1 : f * 0.7;
        if (img) g.drawImage(img, x, y, s, s);
        if (x < x0) x0 = x; if (y < y0) y0 = y;
        if (x + s > x1) x1 = x + s; if (y + s > y1) y1 = y + s;
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    if (x1 < x0) { x0 = y0 = x1 = y1 = 0; }
    sys.bx0 = x0; sys.by0 = y0; sys.bx1 = x1; sys.by1 = y1;
  }

  function clear() { n = 0; tn = 0; evict = 0; tEvict = 0; }

  return sys;
}
