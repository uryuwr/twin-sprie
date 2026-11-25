/* 卡面 C · 状态 / 诅咒牌部件库（霜晶 / 回声 / 星蚀 / 烙印 / 裂星 / 炫光）+ 映射表。约定同 kits/lutia.js。
 * 状态牌和诅咒牌是"塞进牌组的负担"：只用瓷白细线（不上金），诅咒再压一层星蚀色（--eclipse），读起来和可用的牌明显不同。 */
import { star4, circle, line, rgba } from '../draw.js';

const parts = {
  /** 霜晶：六臂雪花，每臂两对小枝。 */
  frost(P) {
    const x = P.x;
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
      line(x, 0, 0, c, s); P.main(0.9);
      for (const t of [0.45, 0.72]) { for (const d of [-0.5, 0.5]) { const b = a + d; line(x, c * t, s * t, c * t + Math.cos(b) * 0.22, s * t + Math.sin(b) * 0.22); P.main(0.7); } }
    }
    circle(x, 0, 0, 0.14); P.hi(0.9);
  },
  /** 回声：一点 + 三道向右扩散的弧。 */
  ripple(P) {
    const x = P.x;
    for (const r of [0.38, 0.66, 0.94]) { x.beginPath(); x.arc(-0.4, 0, r, -0.9, 0.9); P.main(r > 0.9 ? 0.7 : 0.9); }
    P.star(-0.4, 0, 0.14);
    for (const r of [0.38, 0.66]) { x.beginPath(); x.arc(-0.4, 0, r, Math.PI - 0.5, Math.PI + 0.5); P.hi(0.45); }
  },
  /** 星蚀：星环被一枚暗盘遮住大半，暗盘描星蚀色的边。 */
  eclipse(P) {
    const x = P.x, ec = P.tok('--eclipse') || '#c7b9ff', ind = P.tok('--indigo') || '#1d2245';
    circle(x, 0, 0, 0.9); P.main();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; line(x, Math.cos(a) * 0.98, Math.sin(a) * 0.98, Math.cos(a) * 1.12, Math.sin(a) * 1.12); P.hi(0.6); }
    circle(x, 0.3, -0.18, 0.78); x.fillStyle = ind; x.fill(); x.lineWidth = 1.1 / P.k; x.strokeStyle = rgba(ec, 0.95); x.stroke();
    circle(x, 0.3, -0.18, 0.6); x.lineWidth = 0.4 / P.k; x.strokeStyle = rgba(ec, 0.45); x.stroke();
  },
  /** 烙印：圆印 + 半轮破晓光芒 + 一道裂。 */
  brand(P) {
    const x = P.x;
    circle(x, 0, 0, 0.92); P.main(); circle(x, 0, 0, 0.74); P.sub();
    x.beginPath(); x.arc(0, 0.18, 0.34, Math.PI, 0); P.main(0.85); line(x, -0.6, 0.18, 0.6, 0.18); P.main(0.85);
    for (let i = 0; i < 5; i++) { const a = Math.PI + (i + 1) * Math.PI / 6; line(x, Math.cos(a) * 0.42, 0.18 + Math.sin(a) * 0.42, Math.cos(a) * 0.6, 0.18 + Math.sin(a) * 0.6); P.hi(0.8); }
    x.beginPath(); x.moveTo(0.12, -0.92); x.lineTo(0.02, -0.5); x.lineTo(0.18, -0.3); x.lineTo(0.06, 0.05); P.main(0.7);
  },
  /** 裂星：四芒星被一道折线劈开、缺一角。 */
  crack(P) {
    const x = P.x;
    star4(x, 0, 0, 1, 0.24); P.main();
    x.beginPath(); x.moveTo(-0.5, -0.62); x.lineTo(-0.1, -0.18); x.lineTo(-0.26, 0.06); x.lineTo(0.3, 0.6); P.main(0.8);
    P.star(0.6, -0.5, 0.1, 0.6); P.star(0.75, -0.7, 0.06, 0.5);
  },
  /** 炫光：十二道长短交替的放射线 + 空心圈。 */
  flash(P) {
    const x = P.x;
    circle(x, 0, 0, 0.26); P.main();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, r1 = i % 2 ? 0.7 : 1; line(x, Math.cos(a) * 0.38, Math.sin(a) * 0.38, Math.cos(a) * r1, Math.sin(a) * r1); P.main(i % 2 ? 0.6 : 0.85); }
  },
};
const names = { frost: '霜晶', ripple: '回声', eclipse: '星蚀', brand: '烙印', crack: '裂星', flash: '炫光' };
const OVERRIDE = {
  curse1: { main: 'eclipse' }, dawnBrand: { main: 'brand' }, chill: { main: 'frost' },
  frostbite: { main: 'frost' }, dazzle: { main: 'flash' }, echoCard: { main: 'ripple' }, pastEcho: { main: 'ripple' },
};
function map(c) { return Object.assign({ main: c.type === 'curse' ? 'eclipse' : 'crack' }, OVERRIDE[c.id] || {}); }

export default { key: 'status', name: '状态 / 诅咒', weapon: null, impact: null, parts, names, map, overrides: OVERRIDE };
