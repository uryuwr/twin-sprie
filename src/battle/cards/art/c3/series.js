/* 卡面 C · 同名系列母题：卡名里的字 → 系列 → 一个固定的小母题。
 * 同一系列的牌（流星连斩 / 流星雨 / 星陨连斩 / 坠星重斩 / 回天星陨…）不管属于哪个卡种，都在同一个"母题位"上画同一个母题，
 * 摆一起就看得出是一家；升级版（+）在同一张图上加一层（见 compose.js 的 up）。
 * 顺序 = 优先级（"流星"先于"星"）。母题在局部坐标里画（半径 1）。新系列只需加一行表 + 一个画法。 */
import { star4, circle, line } from './draw.js';

export const SERIES = [
  [/流星|星陨|坠星|陨/, 'meteor', '流星'],
  [/破晓|晨星|拂晓/, 'dawn', '破晓'],
  [/誓/, 'oath', '誓约'],
  [/满月|月/, 'moon', '月'],
  [/玫瑰/, 'rose', '玫瑰'],
  [/棘/, 'thorn', '星棘'],
  [/银河|星海|星河|星图|满天|星律|星垣/, 'galaxy', '星河'],
  [/环/, 'halo', '星环'],
  [/引信|连爆|爆破|爆燃|爆/, 'fuse', '引爆'],
  [/双星|比翼|协奏|交错/, 'twin', '双星'],
  [/潮/, 'tide', '星潮'],
  [/回响|回声|呼应|回溯|回旋/, 'echo', '回响'],
  [/链|缆/, 'chain', '星链'],
  [/焰|燃|焚|烈阳|余烬|薪|灯烬|火|炉/, 'flame', '焰'],
  [/弹/, 'shell', '弹'],
];
export function seriesOf(name) { for (const [re, k, label] of SERIES) if (re.test(name || '')) return { key: k, label }; return null; }

export const MOTIF = {
  meteor(P) { const x = P.x; for (const [d, a] of [[0, 1], [0.16, 0.7], [-0.16, 0.7]]) { line(x, -0.95 + d, -0.95 - d, 0.2 + d * 0.4, 0.2 - d * 0.4); P.sub(a, 1.3); } star4(x, 0.38, 0.38, 0.56); P.fill(); P.main(); P.star(0.38, 0.38, 0.18); },
  dawn(P) { const x = P.x; line(x, -1, 0.35, 1, 0.35); P.main(); x.beginPath(); x.arc(0, 0.35, 0.5, Math.PI, 0); P.main(); for (let i = 0; i < 7; i++) { const a = Math.PI + (i + 0.5) * Math.PI / 7; line(x, Math.cos(a) * 0.62, 0.35 + Math.sin(a) * 0.62, Math.cos(a) * (i % 2 ? 0.82 : 0.98), 0.35 + Math.sin(a) * (i % 2 ? 0.82 : 0.98)); P.hi(0.85); } },
  oath(P) { const x = P.x; x.beginPath(); x.moveTo(-0.8, 0.5); x.lineTo(-0.8, -0.3); x.lineTo(-0.4, 0.1); x.lineTo(0, -0.55); x.lineTo(0.4, 0.1); x.lineTo(0.8, -0.3); x.lineTo(0.8, 0.5); x.closePath(); P.fill(); P.main(); line(x, -0.8, 0.32, 0.8, 0.32); P.hi(0.8); for (const px of [-0.8, 0, 0.8]) P.star(px, px ? -0.42 : -0.72, 0.13); },
  moon(P) { const x = P.x; x.beginPath(); x.arc(0, 0, 0.95, -1.9, 1.9); x.arc(-0.42, 0, 0.82, 1.62, -1.62, true); x.closePath(); P.fill(); P.main(); },
  rose(P) { const x = P.x; for (const [r, a0] of [[0.28, 0], [0.5, 1.2], [0.72, 2.4], [0.92, 3.6]]) { x.beginPath(); x.arc(0, 0, r, a0, a0 + 4.6); P.main(r > 0.8 ? 0.8 : 1); } x.beginPath(); x.moveTo(0.4, 0.82); x.quadraticCurveTo(0.95, 0.75, 1.05, 1.1); x.quadraticCurveTo(0.7, 1.12, 0.4, 0.82); P.sub(); },
  thorn(P) { const x = P.x; x.beginPath(); x.moveTo(-1, 0.4); x.bezierCurveTo(-0.4, -0.6, 0.3, 0.7, 1, -0.4); P.main(); for (const t of [-0.6, -0.15, 0.3, 0.72]) { const px = t, py = 0.05 * Math.sin(t * 3) - t * 0.2; line(x, px, py, px + 0.12, py - 0.28); P.main(0.7); line(x, px, py, px - 0.1, py + 0.26); P.main(0.7); } },
  galaxy(P) { const x = P.x; for (const s of [1, -1]) { x.beginPath(); for (let i = 0; i <= 24; i++) { const t = i / 24, a = s > 0 ? t * 4 : Math.PI + t * 4, r = 0.12 + t * 0.85; x.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.7); } P.main(0.9); } P.star(0, 0, 0.22); },
  halo(P) { const x = P.x; x.beginPath(); x.ellipse(0, 0, 1, 0.38, 0, 0, Math.PI * 2); P.main(); x.beginPath(); x.ellipse(0, 0, 0.8, 0.26, 0, 0, Math.PI * 2); P.hi(0.6); for (const a of [0.6, 2.2, 3.9, 5.3]) P.star(Math.cos(a), Math.sin(a) * 0.38, 0.13); },
  fuse(P) { const x = P.x; x.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, r = i % 2 ? 0.42 : (i % 4 ? 0.78 : 1); x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); P.fill(); P.main(); P.star(0, 0, 0.18); },
  twin(P) { const x = P.x; star4(x, -0.42, 0.12, 0.5); P.main(); star4(x, 0.42, -0.12, 0.5); P.main(); x.beginPath(); x.arc(0, 0, 0.9, 3.6, 5.8); P.sub(); P.star(-0.42, 0.12, 0.14); P.star(0.42, -0.12, 0.14); },
  tide(P) { const x = P.x; for (const [dy, a] of [[-0.3, 1], [0.2, 0.8], [0.65, 0.6]]) { x.beginPath(); x.moveTo(-1, dy); x.bezierCurveTo(-0.5, dy - 0.4, -0.2, dy + 0.3, 0.2, dy - 0.05); x.bezierCurveTo(0.5, dy - 0.35, 0.8, dy + 0.15, 1, dy - 0.15); P.main(a); } },
  echo(P) { const x = P.x; for (const r of [0.35, 0.65, 0.95]) { x.beginPath(); x.arc(-0.3, 0, r, -1, 1); P.main(r > 0.9 ? 0.7 : 0.95); } P.star(-0.3, 0, 0.16); },
  chain(P) { const x = P.x; for (const dx of [-0.6, 0, 0.6]) { x.beginPath(); x.ellipse(dx, 0, 0.38, 0.22, dx === 0 ? Math.PI / 2 : 0, 0, Math.PI * 2); P.main(0.9); } },
  flame(P) { const x = P.x; x.beginPath(); x.moveTo(0, 1); x.bezierCurveTo(-0.75, 0.85, -0.7, 0.05, -0.2, -0.35); x.bezierCurveTo(-0.15, -0.6, 0.05, -0.85, 0.1, -1); x.bezierCurveTo(0.2, -0.5, 0.8, -0.2, 0.65, 0.4); x.bezierCurveTo(0.55, 0.85, 0.3, 1, 0, 1); x.closePath(); P.fill(); P.main(); },
  shell(P) { const x = P.x; x.beginPath(); x.moveTo(-0.22, 0.9); x.lineTo(-0.22, -0.2); x.quadraticCurveTo(-0.2, -0.85, 0, -1); x.quadraticCurveTo(0.2, -0.85, 0.22, -0.2); x.lineTo(0.22, 0.9); x.closePath(); P.fill(); P.main(); line(x, -0.22, -0.15, 0.22, -0.15); P.hi(0.8); line(x, -0.28, 0.72, 0.28, 0.72); P.main(0.8); },
};
