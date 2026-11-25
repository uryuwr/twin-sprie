/* 卡面 C · 部件库：露缇亚（剑 / 星盾 / 星痕 / 披风）+ 映射表。
 * 部件：局部坐标作图（长条部件朝 +x、长度 1；圆形部件半径 1），只用笔的 main / sub / hi / fill / dot / star。
 * 映射表：先按卡表字段（卡种 / 关键词）给缺省，再用 OVERRIDE 逐张改。新角色照这个文件抄一份：换部件 + 换映射。 */
import { star4, circle, line } from '../draw.js';

const parts = {
  /** 剑：原点在护手，刃朝 +x（0 → 0.72），柄 −0.23 → 0。 */
  sword(P) {
    const x = P.x, w = 0.032;
    x.beginPath(); x.moveTo(0, -w); x.lineTo(0.62, -w); x.lineTo(0.72, 0); x.lineTo(0.62, w); x.lineTo(0, w); x.closePath(); P.fill(); P.main();
    line(x, 0.05, 0, 0.6, 0); P.hi();
    x.beginPath(); x.moveTo(-0.025, 0); x.lineTo(0, -0.13); x.lineTo(0.025, 0); x.lineTo(0, 0.13); x.closePath(); P.main(0.9);
    P.star(0, 0, 0.05);
    x.beginPath(); x.rect(-0.17, -0.018, 0.15, 0.036); P.main(0.8);
    circle(x, -0.2, 0, 0.028); P.main(0.8);
  },
  /** 星盾：鸢形盾 + 内缘线 + 盾心四芒星。 */
  shield(P) {
    const x = P.x;
    const path = (k) => { x.beginPath(); x.moveTo(-0.72 * k, -0.8 * k); x.quadraticCurveTo(0, -0.98 * k, 0.72 * k, -0.8 * k); x.lineTo(0.72 * k, -0.1 * k); x.quadraticCurveTo(0.66 * k, 0.6 * k, 0, 1 * k); x.quadraticCurveTo(-0.66 * k, 0.6 * k, -0.72 * k, -0.1 * k); x.closePath(); };
    path(1); P.fill(); P.main();
    path(0.8); P.sub();
    star4(x, 0, -0.06, 0.44); P.main(0.8);
    P.star(0, -0.06, 0.15);
  },
  /** 星痕：四芒星 + 刻环 + 四个斜刻度（露缇亚刻印的记号）。 */
  mark(P) {
    const x = P.x;
    circle(x, 0, 0, 0.64); P.sub();
    star4(x, 0, 0, 1, 0.22); P.fill(); P.main();
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; line(x, Math.cos(a) * 0.74, Math.sin(a) * 0.74, Math.cos(a) * 0.9, Math.sin(a) * 0.9); P.main(0.7); }
    P.star(0, 0, 0.2);
  },
  /** 披风：领扣 + 两道飘起的披纱 + 褶线。 */
  cape(P) {
    const x = P.x;
    x.beginPath(); x.moveTo(-0.55, -0.72); x.quadraticCurveTo(-0.05, -0.86, 0.35, -0.72);
    x.bezierCurveTo(0.7, -0.3, 0.55, 0.25, 1, 0.78); x.quadraticCurveTo(0.55, 0.62, 0.3, 0.92); x.quadraticCurveTo(0.05, 0.7, -0.45, 0.96);
    x.bezierCurveTo(-0.62, 0.35, -0.85, -0.1, -0.55, -0.72); x.closePath(); P.fill(); P.main();
    x.beginPath(); x.moveTo(-0.2, -0.66); x.bezierCurveTo(0.05, -0.1, -0.05, 0.35, 0.1, 0.78); P.hi();
    x.beginPath(); x.moveTo(0.12, -0.68); x.bezierCurveTo(0.35, -0.2, 0.3, 0.3, 0.62, 0.68); P.hi();
    star4(x, -0.1, -0.78, 0.2); P.main(0.7); P.star(-0.1, -0.78, 0.08);
  },
};

/** 部件中文名（说明页、放大层用）。 */
const names = { sword: '剑', shield: '星盾', mark: '星痕', cape: '披风' };

/** 映射表：卡 → 部件。main = 主部件；alt = 副部件（伏星框角 / 能力环上）；impact = 攻击命中点；count = 能力环中心的部件份数。 */
const OVERRIDE = {
  galaxyArray: { main: 'sword', count: 6 },          // 银河剑阵：六剑成阵
  swordMomentum: { main: 'sword', count: 3 },        // 星辉剑势
  shieldBash: { alt: 'shield' }, shieldVerdict: { alt: 'shield' },   // 盾击 / 盾决：剑柄处挂星盾
  inspire: { main: 'cape' }, stepUp: { main: 'cape' }, chainGuard: { main: 'cape', alt: 'shield' },
  echoCall: { main: 'mark' }, starKeep: { main: 'mark' }, starSea: { main: 'mark' }, starRule: { main: 'mark' },
  starBastion: { main: 'shield' }, watchOath: { main: 'shield' }, thornAura: { main: 'shield' }, thornSigil: { main: 'shield' }, morningOath: { main: 'cape' },
};
function map(c) {
  const kw = c.kw || [], has = (k) => kw.includes(k);
  let o;
  if (c.type === 'attack') o = { main: 'sword', impact: has('mark') ? 'mark' : null };
  else if (c.type === 'skill') o = { main: has('block') || has('taunt') ? 'shield' : has('mark') ? 'mark' : 'cape', alt: has('mark') ? 'mark' : null };
  else if (c.type === 'power') o = { main: has('mark') ? 'mark' : 'cape' };
  else o = { main: 'shield', alt: has('mark') ? 'mark' : 'cape' };
  return Object.assign(o, OVERRIDE[c.id] || {});
}

export default { key: 'lutia', name: '露缇亚', accent: '--c-p1', weapon: 'sword', impact: 'mark', parts, names, map, overrides: OVERRIDE };
