/* 卡面 C · 部件库：菲尔（双枪 / 弹膛 / 火焰 / 伏星准星）+ 映射表。约定同 kits/lutia.js。 */
import { star4, circle, line } from '../draw.js';

const parts = {
  /** 转轮手铳：原点在弹膛中心，枪口朝 +x（≈ 0.74），握把向左下。 */
  gun(P) {
    const x = P.x; P.push(0, 0, 0, 1 / 64);
    x.beginPath(); x.moveTo(8, -9); x.lineTo(44, -9); x.lineTo(44, -3); x.lineTo(8, -3); P.main();
    x.beginPath(); x.rect(44, -10.5, 3.5, 9); P.main(0.9);
    x.beginPath(); x.moveTo(40, -9); x.lineTo(41, -12); x.lineTo(43, -12); x.lineTo(43, -9); P.main(0.7);
    x.beginPath(); x.moveTo(-8, -11); x.lineTo(10, -11); x.lineTo(10, 3); x.lineTo(2, 3); P.main();
    x.beginPath(); if (x.roundRect) x.roundRect(-4, -9, 13, 11, 3); else x.rect(-4, -9, 13, 11); P.fill(); P.main(0.9);
    for (const yy of [-6, -3.5, -1]) { line(x, -2, yy, 7, yy); P.hi(0.7); }
    x.beginPath(); x.moveTo(-8, -11); x.lineTo(-12, -15); x.lineTo(-9, -9); P.main(0.7);
    x.beginPath(); x.moveTo(-7, 0); x.quadraticCurveTo(-13, 10, -17, 21); x.lineTo(-9, 25); x.quadraticCurveTo(-4, 13, 1, 3); P.fill(); P.main();
    x.beginPath(); x.arc(5, 4, 5, 0.1, Math.PI - 0.1); P.main(0.7);
    line(x, 12, -6, 40, -6); P.hi(0.6);
    P.pop();
  },
  /** 弹膛：转轮正视，六个弹巢 + 中轴 + 外缘凹槽。 */
  cylinder(P) {
    const x = P.x;
    circle(x, 0, 0, 1); P.fill(); P.main();
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3; circle(x, Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.24); P.main(0.75); const b = a + Math.PI / 6; line(x, Math.cos(b) * 0.86, Math.sin(b) * 0.86, Math.cos(b) * 1, Math.sin(b) * 1); P.hi(0.7); }
    circle(x, 0, 0, 0.13); P.main(0.7);
  },
  /** 火焰：一簇焰舌（外焰 + 内焰）。 */
  flame(P) {
    const x = P.x;
    x.beginPath(); x.moveTo(0, 1); x.bezierCurveTo(-0.75, 0.9, -0.85, 0.15, -0.35, -0.3); x.bezierCurveTo(-0.3, 0.05, -0.15, 0.1, -0.1, -0.05);
    x.bezierCurveTo(-0.3, -0.5, 0.05, -0.8, 0.12, -1); x.bezierCurveTo(0.2, -0.55, 0.85, -0.3, 0.7, 0.35); x.bezierCurveTo(0.62, 0.8, 0.35, 0.98, 0, 1); x.closePath(); P.fill(); P.main();
    x.beginPath(); x.moveTo(0, 0.82); x.bezierCurveTo(-0.38, 0.72, -0.32, 0.22, 0.02, -0.12); x.bezierCurveTo(0.12, 0.2, 0.42, 0.38, 0.3, 0.62); x.quadraticCurveTo(0.2, 0.82, 0, 0.82); P.hi(0.85, 1.2);
  },
  /** 伏星准星：外圈 + 内圈 + 十字刻 + 中心星。 */
  reticle(P) {
    const x = P.x;
    circle(x, 0, 0, 0.82); P.main();
    circle(x, 0, 0, 0.42); P.sub();
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; line(x, Math.cos(a) * 0.28, Math.sin(a) * 0.28, Math.cos(a) * 1.08, Math.sin(a) * 1.08); P.main(0.8); }
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; line(x, Math.cos(a) * 0.82, Math.sin(a) * 0.82, Math.cos(a) * 0.95, Math.sin(a) * 0.95); P.hi(0.7); }
    P.star(0, 0, 0.14);
  },
};
const names = { gun: '双枪', cylinder: '弹膛', flame: '火焰', reticle: '伏星准星' };

const OVERRIDE = {
  gunForest: { main: 'gun', count: 5 },              // 枪林：五把枪成扇
  starShells: { main: 'cylinder' }, ammoNest: { main: 'cylinder' }, ammoBelt: { main: 'cylinder' }, coBurn: { main: 'flame' },
  fireControl: { main: 'reticle' }, steadyAim: { main: 'reticle' }, standGround: { main: 'gun' },
  heatWave: { main: 'flame' }, wildfire: { main: 'flame' }, starSpark: { main: 'flame' }, stoke: { main: 'flame' },
};
function map(c) {
  const kw = c.kw || [], has = (k) => kw.includes(k);
  let o;
  if (c.type === 'attack') o = { main: 'gun', guns: /双|交叉|齐射|旋焰/.test(c.name) ? 2 : 1, impact: has('burn') ? 'flame' : has('mark') ? 'reticle' : null };
  else if (c.type === 'skill') o = { main: has('load') ? 'cylinder' : has('burn') ? 'flame' : 'cylinder', alt: has('burn') ? 'flame' : null };
  else if (c.type === 'power') o = { main: has('burn') ? 'flame' : 'cylinder' };
  else o = { main: 'reticle', alt: 'gun' };
  return Object.assign(o, OVERRIDE[c.id] || {});
}

export default { key: 'gunner', name: '菲尔', accent: '--c-p2', weapon: 'gun', impact: 'flame', parts, names, map, overrides: OVERRIDE };
