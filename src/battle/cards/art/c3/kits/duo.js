/* 卡面 C · 双人卡部件库（双星 / 星链；攻击牌用两人各自的武器交错）+ 映射表。约定同 kits/lutia.js。 */
import { star4, circle } from '../draw.js';

const parts = {
  /** 双星：两颗四芒星 + 环抱它们的椭圆轨。 */
  twin(P) {
    const x = P.x;
    x.beginPath(); x.ellipse(0, 0, 1, 0.5, -0.25, 0, Math.PI * 2); P.sub();
    star4(x, -0.46, 0.1, 0.5); P.fill(); P.main(); star4(x, 0.46, -0.12, 0.5); P.fill(); P.main();
    P.star(-0.46, 0.1, 0.16); P.star(0.46, -0.12, 0.16);
  },
  /** 星链：两只相扣的环 + 扣点小星。 */
  link(P) {
    const x = P.x;
    circle(x, -0.36, 0, 0.56); P.main(); circle(x, 0.36, 0, 0.56); P.main();
    circle(x, -0.36, 0, 0.42); P.hi(0.5); circle(x, 0.36, 0, 0.42); P.hi(0.5);
    P.star(0, -0.42, 0.12); P.star(0, 0.42, 0.12);
  },
};
const names = { twin: '双星', link: '星链' };
const OVERRIDE = { heartShield: { main: 'link' }, cableStrike: { cross: true }, syncStar: { main: 'twin' } };
function map(c) {
  const kw = c.kw || [];
  let o;
  if (c.type === 'attack') o = { cross: true, impact: 'twin' };
  else if (c.type === 'skill') o = { main: kw.includes('block') ? 'link' : 'twin' };
  else if (c.type === 'power') o = { main: 'twin' };
  else o = { main: 'link', alt: 'twin' };
  return Object.assign(o, OVERRIDE[c.id] || {});
}

/** weapons：攻击牌交错的两把武器（取自两位角色各自的部件库）。 */
export default { key: 'duo', name: '双人', weapon: null, weapons: [['lutia', 'sword'], ['gunner', 'gun']], impact: 'twin', parts, names, map, overrides: OVERRIDE };
