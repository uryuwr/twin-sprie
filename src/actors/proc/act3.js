/* 第三幕 · 渊冰星的程序演员（玩法系统 2026-11-21；做法同 src/actors/proc/index.js 文件头：借模板骨架 / 动作，纹理 Canvas 2D 现画一次）。
 *   代码画（正式形象）：冰魄、荧鳞鱼群、冰封殖民机兵、渊幕（光核）、光点
 *   原先的 6 个程序剪影（霜裔猎手、渊鳗、渊灯鮟鱇、冰棱蛛蟹、沉歌巨鲸、前人守望者「锚-7」）已换成生图网格演员
 *     （第三幕技术美术接入 2026-11-22：assets/actors/<同名 id>/，work/act3_art/build.mjs 生成），从这里删掉。
 * 色板（美术主基调 §5.4 第三幕）：冷白雾、深灰石板、褪色黄铜、冰的半透明白；荧光一律"冷蓝色微光点"。
 *   禁：青 / 青绿 / 翠绿荧光、白色几何建筑、霓虹、成片亮白冰面、锈蚀脏污。朝左（faceDrawn −1）。
 * draw(k)：k 是 index.js 的绘图小工具（X / Y / S / lin / rad / ell / poly / curve / fill / stroke / glow / line / ctx）。 */

const TAU = Math.PI * 2;
const BLUE = 'rgba(150,186,255,0.9)', BLUE_GLOW = 'rgba(120,160,255,0.75)', FROST = 'rgba(236,242,250,0.9)';
/** 冷蓝微光点。 */
const mote = (k, u, v, r = 0.018, g = 0.06) => { k.ell(u, v, r, r * 1.1); k.fill('#dfe8ff'); k.glow(u, v, g, BLUE_GLOW); };

/* ================= 代码画 ================= */
/** 冰魄：一团半透明的冷白雾，雾心一点冷蓝光，拖着冰晶尾。 */
function iceWisp(k) {
  const { ctx } = k;
  for (let i = 0; i < 5; i++) {   // 冰晶尾（向右后飘）
    const u = 0.62 + i * 0.07, v = 0.58 + i * 0.05 + (i % 2) * 0.03, s = 0.035 - i * 0.004;
    k.poly([[u, v - s * 1.6], [u + s, v], [u, v + s * 1.6], [u - s, v]]); k.fill('rgba(226,236,250,0.75)');
  }
  ctx.save(); ctx.globalAlpha = 0.85;
  k.curve([[0.14, 0.5], [0.2, 0.26], [0.42, 0.14], [0.66, 0.2], [0.8, 0.4], [0.74, 0.62], [0.54, 0.74], [0.3, 0.72]]);
  k.fill(k.rad(0.46, 0.44, 0.5, [[0, 'rgba(250,252,255,0.95)'], [0.5, 'rgba(214,226,242,0.7)'], [1, 'rgba(170,186,214,0.25)']], 0.4, 0.36));
  ctx.restore();
  k.curve([[0.26, 0.5], [0.32, 0.32], [0.5, 0.26], [0.64, 0.36], [0.6, 0.56], [0.4, 0.62]]); k.fill('rgba(255,255,255,0.22)');   // 雾层
  k.ell(0.45, 0.45, 0.07, 0.07); k.fill(k.rad(0.45, 0.45, 0.08, [[0, '#ffffff'], [0.4, '#cfdcff'], [1, 'rgba(120,150,230,0.3)']]));   // 雾心
  k.glow(0.45, 0.45, 0.26, BLUE_GLOW);
  k.line([[0.22, 0.4], [0.3, 0.3]], 'rgba(255,255,255,0.5)', 0.01);
}
/** 荧鳞鱼群：五条细长的冰鳞鱼绕成一团，每条鳞缝里一串冷蓝光点。 */
function glintFish(k) {
  const { ctx } = k;
  const fish = (cx, cy, len, rot, a) => {
    ctx.save(); ctx.translate(k.X(cx), k.Y(cy)); ctx.rotate(rot); ctx.globalAlpha = a;
    const L = len * k.S, H = L * 0.2;
    ctx.beginPath(); ctx.moveTo(-L * 0.5, 0); ctx.quadraticCurveTo(-L * 0.1, -H, L * 0.35, -H * 0.3); ctx.lineTo(L * 0.5, -H * 0.9); ctx.lineTo(L * 0.44, 0); ctx.lineTo(L * 0.5, H * 0.9); ctx.lineTo(L * 0.35, H * 0.3); ctx.quadraticCurveTo(-L * 0.1, H, -L * 0.5, 0); ctx.closePath();
    const g = ctx.createLinearGradient(0, -H, 0, H); g.addColorStop(0, '#e6edf6'); g.addColorStop(1, '#8796ae'); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(90,104,130,0.6)'; ctx.lineWidth = 0.004 * k.S; ctx.stroke();
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-L * 0.25 + i * L * 0.13, 0, L * 0.018, 0, TAU); ctx.fillStyle = '#dfe8ff'; ctx.fill(); }   // 鳞缝光点
    ctx.beginPath(); ctx.arc(-L * 0.4, -H * 0.15, L * 0.025, 0, TAU); ctx.fillStyle = '#2e3446'; ctx.fill();   // 眼（朝左）
    ctx.restore();
  };
  fish(0.5, 0.26, 0.42, 0.12, 0.95); fish(0.7, 0.44, 0.36, 1.2, 0.85); fish(0.52, 0.66, 0.42, Math.PI - 0.1, 0.9); fish(0.28, 0.48, 0.38, -1.4, 0.92); fish(0.46, 0.46, 0.3, 0.3, 1);
  k.glow(0.5, 0.46, 0.34, 'rgba(120,160,255,0.35)');
}
/** 冰封殖民机兵：前人殖民地的小型巡逻机——深灰石板外壳、褪色黄铜关节，挂满冰凌（几何机械，不画脸）。 */
function colonyBot(k) {
  for (const [u, d] of [[0.3, -1], [0.66, 1]]) { k.line([[u, 0.62], [u + 0.06 * d, 0.8], [u + 0.02 * d, 0.97]], '#5a5f68', 0.04); k.ell(u + 0.06 * d, 0.8, 0.03, 0.03); k.fill('#a08a62'); }   // 两条腿 + 黄铜膝
  k.poly([[0.18, 0.3], [0.8, 0.26], [0.86, 0.62], [0.16, 0.66]]); k.fill(k.lin(0, 0.26, 0, 0.66, [[0, '#6e7480'], [1, '#474b55']]));   // 石板外壳
  k.poly([[0.18, 0.3], [0.8, 0.26], [0.86, 0.62], [0.16, 0.66]]); k.stroke('#2f333b', 0.01);
  k.line([[0.2, 0.46], [0.84, 0.44]], 'rgba(30,34,42,0.6)', 0.008);
  k.ell(0.3, 0.42, 0.075, 0.075); k.fill('#a08a62'); k.ell(0.3, 0.42, 0.045, 0.045); k.fill('#dfe8ff'); k.glow(0.3, 0.42, 0.14, BLUE_GLOW);   // 黄铜镜头（校准光束的口）
  k.poly([[0.42, 0.12], [0.62, 0.1], [0.64, 0.26], [0.4, 0.28]]); k.fill('#5d626c');   // 顶部感应舱
  for (let i = 0; i < 7; i++) { const u = 0.2 + i * 0.1, v = 0.64 - i * 0.006; k.poly([[u - 0.018, v], [u + 0.018, v], [u, v + 0.06 + (i % 3) * 0.025]]); k.fill(FROST); }   // 冰凌
  for (let i = 0; i < 4; i++) { const u = 0.44 + i * 0.05; k.poly([[u - 0.012, 0.28], [u + 0.012, 0.28], [u, 0.33]]); k.fill(FROST); }
  k.poly([[0.16, 0.28], [0.36, 0.24], [0.3, 0.32], [0.18, 0.34]]); k.fill('rgba(232,238,246,0.6)');   // 外壳上的薄冰
}
/** 渊幕（光核）：横在冰下的发光帷幕，由无数冷蓝光点连成，中心一团较亮的光核（光点是另外的部件）。 */
function abyssVeil(k) {
  const { ctx } = k;
  ctx.save(); ctx.globalAlpha = 0.55;
  k.curve([[0.06, 0.2], [0.3, 0.1], [0.6, 0.14], [0.94, 0.08], [0.9, 0.5], [0.96, 0.9], [0.6, 0.84], [0.3, 0.92], [0.04, 0.84], [0.1, 0.5]]);
  k.fill(k.lin(0, 0, 0, 1, [[0, 'rgba(60,72,110,0.6)'], [0.5, 'rgba(40,50,86,0.5)'], [1, 'rgba(24,30,58,0.25)']]));
  ctx.restore();
  for (let i = 0; i < 9; i++) {   // 帷幕的光丝（竖向波纹）
    const u = 0.12 + i * 0.095;
    ctx.beginPath(); ctx.moveTo(k.X(u), k.Y(0.14)); ctx.bezierCurveTo(k.X(u + 0.04), k.Y(0.4), k.X(u - 0.04), k.Y(0.6), k.X(u + 0.01), k.Y(0.88)); k.stroke('rgba(150,180,255,0.35)', 0.006);
    for (let j = 0; j < 5; j++) { const v = 0.2 + j * 0.15; k.ell(u + (j % 2 ? 0.015 : -0.01), v, 0.007, 0.008); k.fill('rgba(214,226,255,0.85)'); }
  }
  k.ell(0.48, 0.48, 0.12, 0.13); k.fill(k.rad(0.48, 0.48, 0.14, [[0, '#ffffff'], [0.35, '#d6e2ff'], [1, 'rgba(110,140,230,0.25)']]));   // 光核
  k.glow(0.48, 0.48, 0.36, BLUE_GLOW);
}
/** 光点：渊幕四周漂着的一个冷蓝光点（部件）。 */
function veilMote(k) {
  k.ell(0.5, 0.5, 0.16, 0.16); k.fill(k.rad(0.5, 0.5, 0.2, [[0, '#ffffff'], [0.4, '#cfdcff'], [1, 'rgba(120,150,230,0.2)']]));
  k.glow(0.5, 0.5, 0.45, BLUE_GLOW);
  for (let a = 0; a < 4; a++) { const t = a * Math.PI / 2 + 0.3; k.line([[0.5 + Math.cos(t) * 0.2, 0.5 + Math.sin(t) * 0.2], [0.5 + Math.cos(t) * 0.36, 0.5 + Math.sin(t) * 0.36]], 'rgba(200,216,255,0.7)', 0.02); }
  for (let a = 0; a < 6; a++) { const t = a * Math.PI / 3 + 0.1; k.ell(0.5 + Math.cos(t) * 0.28, 0.5 + Math.sin(t) * 0.28, 0.02, 0.02); k.fill('rgba(214,226,255,0.8)'); }   // 光点外圈的细碎星屑
}

/** 第三幕程序演员表（并进 index.js 的 PROC_ACTORS）。体型 cls / 射程 range 覆盖模板；体型以 stage ENEMY_LOOK 为准。 */
export const ACT3_PROC = Object.freeze({
  iceWisp:        { tpl: 'hawk',     name: '冰魄',             cls: 'S', range: 'ranged', draw: iceWisp },
  glintFish:      { tpl: 'hawk',     name: '荧鳞鱼群',         cls: 'M', range: 'melee',  draw: glintFish },
  colonyBot:      { tpl: 'crystal',  name: '冰封殖民机兵',     cls: 'M', range: 'ranged', draw: colonyBot },
  abyssVeil:      { tpl: 'hawk',     name: '渊幕',             cls: 'L', range: 'ranged', draw: abyssVeil },
  veilMote:       { tpl: 'hawk',     name: '光点',             cls: 'S', range: 'ranged', draw: veilMote },
});
