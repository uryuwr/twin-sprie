/* 卡面 C · 部件库：诺瓦（黄铜星盘 / 星轨 / 棱镜）+ 映射表。约定同 kits/lutia.js。
 * 诺瓦的立绘：掌上托着黄铜星盘，身边连着星座线 → 部件取"星盘、星轨、棱镜"，不画人。 */
import { star4, circle, line } from '../draw.js';

const parts = {
  /** 黄铜星盘：外环刻度 + 八芒罗盘。 */
  astrolabe(P) {
    const x = P.x;
    circle(x, 0, 0, 1); P.fill(); P.main();
    circle(x, 0, 0, 0.8); P.sub();
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, r0 = i % 3 ? 0.86 : 0.8; line(x, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * 0.98, Math.sin(a) * 0.98); P.hi(0.7); }
    x.beginPath();
    for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 0.36 : 0.72, b = a + Math.PI / 8; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); x.lineTo(Math.cos(b) * 0.12, Math.sin(b) * 0.12); }
    x.closePath(); P.main(0.85);
    P.star(0, 0, 0.1);
  },
  /** 星轨：斜椭圆轨道 + 轨上一颗星 + 中心小星。 */
  orbit(P) {
    const x = P.x;
    x.save(); x.rotate(-0.42); x.beginPath(); x.ellipse(0, 0, 1, 0.38, 0, 0, Math.PI * 2); x.restore(); P.main();
    x.save(); x.rotate(0.6); x.beginPath(); x.ellipse(0, 0, 0.82, 0.24, 0, 0, Math.PI * 2); x.restore(); P.sub();
    circle(x, 0.78, -0.4, 0.15); P.fill(0.5); P.main(0.8);
    star4(x, 0, 0, 0.3); P.main(0.8); P.star(0, 0, 0.1);
  },
  /** 棱镜（长条，朝 +x）：菱形晶片 + 刻面。 */
  mirror(P) {
    const x = P.x;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0.42, -0.13); x.lineTo(1, 0); x.lineTo(0.42, 0.13); x.closePath(); P.fill(); P.main();
    line(x, 0, 0, 1, 0); P.hi(0.7); line(x, 0.42, -0.13, 0.42, 0.13); P.hi(0.6);
  },
};
const names = { astrolabe: '黄铜星盘', orbit: '星轨', mirror: '棱镜' };
const OVERRIDE = {};
function map(c) {
  let o;
  if (c.type === 'attack') o = { main: 'mirror', impact: 'orbit' };
  else if (c.type === 'skill') o = { main: 'astrolabe', alt: 'orbit' };
  else if (c.type === 'power') o = { main: 'astrolabe' };
  else o = { main: 'orbit', alt: 'astrolabe' };
  return Object.assign(o, OVERRIDE[c.id] || {});
}

export default { key: 'nova', name: '诺瓦', accent: '--ch-nova-cloth-1', weapon: 'mirror', impact: 'orbit', parts, names, map, overrides: OVERRIDE };
