/* 首领转阶段的一次性程序粒子（技术美术 2026-11-21；stage 内部）。
 * 孢冠（sporeQueen）闭伞 → 盛放：伞盖展开的同时，从伞褶向四周喷出一团孢子（淡品红 / 淡紫，轻、慢、带一点上浮后飘落）+ 一圈很淡的孢雾环。
 * 只在 ENEMY_PHASE 事件那一次发射，粒子交给全局舞台的 GPU 特效池（gs.vfx），没有自己的循环；省电 / 低画质按舞台画质缩量。
 * 颜色：取自生图 baoguan_bloom_alpha.png 孢丝的发光色（品红 h≈320、淡紫 h≈265），按亮底口径（特效规范 v1 §19）普通混合为主、add ≤ 0.35。
 * 时序：伞盖展开动作（rig transform）在 0.25–0.55 秒打开到最大，粒子 delay 0.22–0.5 秒错开，和"打开那一下"对上。
 */
import { K } from '../../render/vfx.js';

const SPORE_PINK = [0.98, 0.62, 0.9], SPORE_PINK_CORE = [1, 0.9, 0.97];
const SPORE_LILAC = [0.74, 0.66, 1], SPORE_LILAC_CORE = [0.93, 0.9, 1];
const QK = { high: 1, mid: 0.7, low: 0.45 };

/** 小随机流（mulberry32）：同一个首领每次喷发一样，截图可复现。 */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * 首领转阶段的程序粒子。key = core 敌人 key；anchor(part, out) → out | null（设计坐标，part = 'foot' | 'head'）。
 * 返回发射的粒子数（没有对应首领 / 没有舞台时 0）。
 */
export function bossPhaseFx(gs, key, anchor) {
  if (!gs || !gs.vfx || key !== 'sporeQueen') return 0;
  const F = anchor('foot', { x: 0, y: 0 }), H = anchor('head', { x: 0, y: 0 });
  if (!F || !H) return 0;
  const h = Math.max(60, F.y - H.y);
  const cx = F.x, cy = F.y - h * 0.62, rw = h * 0.5;            // 伞褶中心（盛放图伞盖下沿约在身高 62% 处）、伞宽一半
  const q = QK[gs.quality] || 1, n = Math.round(56 * q), R = rng(0x5b0a);
  const V = gs.vfx;
  let c = 0;
  for (let i = 0; i < n; i++) {
    const lilac = R() < 0.4, a = (R() * 2 - 1) * Math.PI * 0.95 - Math.PI / 2;   // 主要朝上半圈和两侧喷
    const sp = 70 + 170 * R(), x0 = cx + (R() * 2 - 1) * rw * 0.75, y0 = cy + (R() - 0.3) * h * 0.08;
    c += V.spawn({
      k: K.DOT, x: x0, y: y0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 - 30,
      ay: 46, drag: 1.6, life: 0.62 + 0.26 * R(), delay: 0.22 + 0.28 * R(),
      s: 3.2 + 3.4 * R(), s1: 1.6, c: lilac ? SPORE_LILAC : SPORE_PINK, c2: lilac ? SPORE_LILAC_CORE : SPORE_PINK_CORE,
      a: 0.85, add: 0.3, fade: 3,
    }) >= 0 ? 1 : 0;
  }
  // 孢雾环：伞盖打开那一下扩开的一圈很淡的环（压扁，贴着伞褶）
  c += V.spawn({ k: K.RING, x: cx, y: cy, s: rw * 0.6, s1: rw * 1.55, sy: 0.42, life: 0.62, delay: 0.26,
    c: SPORE_PINK, c2: SPORE_LILAC_CORE, a: 0.5, add: 0.25, p0: 0.12, fade: 0 }) >= 0 ? 1 : 0;
  if (gs.kick) gs.kick();
  return c;
}
