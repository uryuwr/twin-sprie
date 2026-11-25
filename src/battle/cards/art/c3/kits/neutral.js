/* 卡面 C · 中性部件库（三人共有 / 通用 / 衍生）：星芒刃 / 六角护壁 / 星核 / 护符 / 星径 + 映射表。约定同 kits/lutia.js。
 * 三人共有的起始牌（打击 / 防御 / 护星）谁出都是同一张卡面，所以不用任何角色的武器。 */
import { star4, circle, line } from '../draw.js';

const parts = {
  /** 星芒刃（长条，朝 +x）：拉长的四芒星。 */
  shard(P) {
    const x = P.x;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0.46, -0.09); x.lineTo(1, 0); x.lineTo(0.46, 0.09); x.closePath(); P.fill(); P.main();
    line(x, 0.46, -0.2, 0.46, 0.2); P.main(0.8); line(x, 0.08, 0, 0.92, 0); P.hi(0.7);
  },
  /** 六角护壁。 */
  ward(P) {
    const x = P.x, hex = (r) => { x.beginPath(); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); };
    hex(1); P.fill(); P.main(); hex(0.74); P.sub();
    star4(x, 0, 0, 0.36); P.main(0.8); P.star(0, 0, 0.12);
  },
  /** 星核：核心球 + 长短交替的八道光芒。 */
  core(P) {
    const x = P.x;
    circle(x, 0, 0, 0.42); P.fill(); P.main();
    circle(x, 0, 0, 0.24); P.hi(0.8);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r1 = i % 2 ? 0.78 : 1; line(x, Math.cos(a) * 0.55, Math.sin(a) * 0.55, Math.cos(a) * r1, Math.sin(a) * r1); P.main(0.75); }
  },
  /** 护符：菱形符牌 + 内菱 + 流苏。 */
  charm(P) {
    const x = P.x, dia = (k) => { x.beginPath(); x.moveTo(0, -0.9 * k); x.lineTo(0.58 * k, 0); x.lineTo(0, 0.9 * k); x.lineTo(-0.58 * k, 0); x.closePath(); };
    dia(1); P.fill(); P.main(); dia(0.62); P.sub();
    P.star(0, 0, 0.16);
    line(x, 0, 0.9, 0, 1.08); P.hi(0.8); line(x, -0.1, 1.08, 0.1, 1.08); P.hi(0.8);
  },
  /** 星径：虚线弧 + 箭头 + 起点星。 */
  path(P) {
    const x = P.x;
    x.save(); x.setLineDash([0.08, 0.07]); x.beginPath(); x.moveTo(-0.9, 0.62); x.quadraticCurveTo(-0.1, -0.9, 0.78, -0.5); P.main(0.9); x.restore();
    x.beginPath(); x.moveTo(0.58, -0.72); x.lineTo(0.86, -0.46); x.lineTo(0.52, -0.3); P.main();
    star4(x, -0.9, 0.62, 0.26); P.main(0.8);
  },
};
const names = { shard: '星芒刃', ward: '六角护壁', core: '星核', charm: '护符', path: '星径' };
const OVERRIDE = {
  starPath: { main: 'path' }, rewind: { main: 'path' }, coreOverload: { main: 'core' }, weakSpot: { main: 'core' },
  purify: { main: 'charm' }, dustOff: { main: 'charm' }, emberSpark: { main: 'core' }, chubiAssist: { main: 'charm' }, starCharm: { main: 'charm', alt: 'ward' },
  tideResonance: { main: 'core' },
};
function map(c) {
  const kw = c.kw || [], has = (k) => kw.includes(k);
  let o;
  if (c.type === 'attack') o = { main: 'shard', impact: null };
  else if (c.type === 'skill') o = { main: has('block') ? 'ward' : 'core' };
  else if (c.type === 'power') o = { main: 'core' };
  else o = { main: 'ward', alt: 'charm' };
  return Object.assign(o, OVERRIDE[c.id] || {});
}

export default { key: 'neutral', name: '中性（三人共有 / 通用 / 衍生）', weapon: 'shard', impact: null, parts, names, map, overrides: OVERRIDE };
