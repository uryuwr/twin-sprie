/* 第三幕 · 渊冰星的程序演员（玩法系统 2026-11-21；做法同 src/actors/proc/index.js 文件头：借模板骨架 / 动作，纹理 Canvas 2D 现画一次）。
 *   代码画（正式形象）：冰魄、荧鳞鱼群、冰封殖民机兵、渊幕（光核）、光点
 *   程序剪影（生图到位前顶上）：霜裔猎手、渊鳗、渊灯鮟鱇、冰棱蛛蟹、沉歌巨鲸、前人守望者「锚-7」
 *     ——生图到位后：资产放进 assets/actors/<id>/，把 stage/cast.js 的 ENEMY_ACTORS 指过去，这里删掉对应条目。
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

/* ================= 程序剪影（生图到位前）================= */
/** 霜裔猎手：兽皮和冰鳞斗篷的年轻猎人，骨柄鱼叉，额前一枚冷光贝（不画脸）。 */
function frostHarpooner(k) {
  k.line([[0.06, 0.18], [0.5, 0.86]], '#d8cdb8', 0.022);   // 骨柄鱼叉（斜举，朝左）
  k.poly([[0.02, 0.1], [0.1, 0.16], [0.06, 0.24], [0.04, 0.17]]); k.fill('#e9eef6');
  for (const u of [0.42, 0.56]) { k.poly([[u - 0.045, 0.66], [u + 0.045, 0.66], [u + 0.05, 0.98], [u - 0.05, 0.98]]); k.fill('#5a5048'); }   // 腿（兽皮绑腿）
  k.curve([[0.48, 0.22], [0.68, 0.28], [0.76, 0.56], [0.72, 0.8], [0.5, 0.72], [0.3, 0.8], [0.3, 0.5], [0.34, 0.28]]);   // 冰鳞斗篷
  k.fill(k.lin(0.3, 0.2, 0.76, 0.8, [[0, '#8e96a6'], [1, '#575e6e']]));
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const u = 0.38 + j * 0.1 + (i % 2) * 0.05, v = 0.34 + i * 0.07; k.curve([[u, v], [u + 0.03, v + 0.02], [u, v + 0.035], [u - 0.03, v + 0.02]]); k.fill('rgba(214,224,240,0.45)'); }   // 冰鳞
  k.curve([[0.5, 0.06], [0.62, 0.1], [0.64, 0.22], [0.56, 0.28], [0.42, 0.28], [0.38, 0.18], [0.42, 0.08]]); k.fill('#6b5f55');   // 兽皮兜帽
  k.poly([[0.43, 0.16], [0.57, 0.16], [0.55, 0.27], [0.45, 0.27]]); k.fill('#3c3a40');   // 帽内阴影（不画脸）
  mote(k, 0.5, 0.13, 0.016, 0.07);   // 额前冷光贝
  k.line([[0.34, 0.36], [0.24, 0.5]], '#6b5f55', 0.05);   // 握叉的手臂
}
/** 渊鳗：在冰缝里穿行的长鳗，背上一列冷蓝发光孔，口里一圈细牙。 */
function abyssEel(k) {
  const { ctx } = k;
  ctx.beginPath(); ctx.moveTo(k.X(0.08), k.Y(0.5));
  ctx.bezierCurveTo(k.X(0.3), k.Y(0.2), k.X(0.5), k.Y(0.8), k.X(0.72), k.Y(0.46)); ctx.bezierCurveTo(k.X(0.84), k.Y(0.3), k.X(0.94), k.Y(0.5), k.X(0.98), k.Y(0.62));
  k.stroke('#3c4456', 0.11); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(k.X(0.08), k.Y(0.5));
  ctx.bezierCurveTo(k.X(0.3), k.Y(0.2), k.X(0.5), k.Y(0.8), k.X(0.72), k.Y(0.46)); ctx.bezierCurveTo(k.X(0.84), k.Y(0.3), k.X(0.94), k.Y(0.5), k.X(0.98), k.Y(0.62));
  k.stroke('#5b6478', 0.07);
  for (let i = 0; i < 8; i++) { const t = i / 8, u = 0.16 + t * 0.72, v = 0.44 + Math.sin(t * 6) * 0.12 - 0.04; mote(k, u, v, 0.011, 0.04); }   // 背上发光孔
  k.curve([[0.0, 0.5], [0.06, 0.4], [0.16, 0.42], [0.18, 0.52], [0.1, 0.6]]); k.fill('#4a5266');   // 头（朝左）
  ctx.save(); ctx.beginPath(); ctx.ellipse(k.X(0.04), k.Y(0.51), 0.035 * k.X(1), 0.05 * k.Y(1), 0, 0, TAU); ctx.fillStyle = '#1e222e'; ctx.fill(); ctx.restore();   // 口
  for (let a = 0; a < 6; a++) { const t = a * Math.PI / 3; k.line([[0.04 + Math.cos(t) * 0.03, 0.51 + Math.sin(t) * 0.045], [0.04 + Math.cos(t) * 0.018, 0.51 + Math.sin(t) * 0.028]], '#e6ecf6', 0.006); }   // 一圈细牙
  k.ell(0.11, 0.45, 0.012, 0.016); k.fill('#c8d6ff');
}
/** 渊灯鮟鱇：圆胖的深海鱼，头顶垂着一盏冷蓝的诱光灯，大嘴里一排透明的牙。 */
function lampAngler(k) {
  const { ctx } = k;
  k.poly([[0.82, 0.5], [0.98, 0.36], [0.98, 0.66]]); k.fill('#3f475a');   // 尾
  k.curve([[0.12, 0.5], [0.2, 0.26], [0.5, 0.2], [0.78, 0.34], [0.84, 0.52], [0.74, 0.72], [0.46, 0.8], [0.2, 0.72]]);
  k.fill(k.rad(0.46, 0.44, 0.5, [[0, '#5d677e'], [1, '#2f3546']], 0.42, 0.36));   // 圆胖的身体
  k.curve([[0.08, 0.5], [0.3, 0.46], [0.42, 0.56], [0.3, 0.66], [0.1, 0.62]]); k.fill('#1b1f2a');   // 大嘴
  for (let i = 0; i < 6; i++) { const u = 0.12 + i * 0.05; k.poly([[u, 0.49], [u + 0.02, 0.49], [u + 0.01, 0.55]]); k.fill('rgba(236,242,252,0.85)'); k.poly([[u, 0.63], [u + 0.02, 0.63], [u + 0.01, 0.58]]); k.fill('rgba(236,242,252,0.8)'); }   // 透明的牙
  ctx.beginPath(); ctx.moveTo(k.X(0.36), k.Y(0.24)); ctx.quadraticCurveTo(k.X(0.26), k.Y(0.0), k.X(0.1), k.Y(0.16)); k.stroke('#4a5368', 0.012);   // 诱光灯杆
  k.ell(0.1, 0.2, 0.045, 0.05); k.fill(k.rad(0.1, 0.2, 0.06, [[0, '#ffffff'], [0.5, '#cfdcff'], [1, 'rgba(120,150,230,0.4)']])); k.glow(0.1, 0.2, 0.2, BLUE_GLOW);   // 诱光灯
  k.ell(0.34, 0.38, 0.03, 0.03); k.fill('#c8d6ff');   // 眼
  for (const [u, v] of [[0.56, 0.32], [0.64, 0.42], [0.5, 0.62]]) mote(k, u, v, 0.008, 0.03);
}
/** 冰棱蛛蟹：背上长满尖冰棱的大蟹，钳子是两块透明冰。 */
function spikeCrab(k) {
  for (let i = 0; i < 4; i++) { const u = 0.36 + i * 0.12; k.line([[u, 0.62], [u + 0.06, 0.78], [u + 0.1, 0.96]], '#4f566a', 0.024); }   // 腿
  k.curve([[0.24, 0.56], [0.32, 0.36], [0.6, 0.3], [0.86, 0.4], [0.88, 0.6], [0.6, 0.7], [0.32, 0.68]]); k.fill(k.lin(0, 0.3, 0, 0.7, [[0, '#6a7286'], [1, '#3e4456']]));   // 甲壳
  for (let i = 0; i < 6; i++) { const u = 0.36 + i * 0.09, h = 0.14 + (i % 2) * 0.08; k.poly([[u - 0.035, 0.38], [u + 0.035, 0.37], [u + 0.005, 0.37 - h]]); k.fill('rgba(226,236,250,0.82)'); k.poly([[u - 0.035, 0.38], [u + 0.035, 0.37], [u + 0.005, 0.37 - h]]); k.stroke('rgba(140,160,196,0.6)', 0.004); }   // 背上冰棱
  k.line([[0.28, 0.54], [0.16, 0.5]], '#4f566a', 0.03);
  k.poly([[0.02, 0.38], [0.16, 0.42], [0.18, 0.56], [0.06, 0.6], [0.1, 0.5]]); k.fill('rgba(214,228,248,0.7)'); k.poly([[0.02, 0.38], [0.16, 0.42], [0.18, 0.56], [0.06, 0.6], [0.1, 0.5]]); k.stroke('rgba(150,176,220,0.8)', 0.006);   // 透明冰钳
  k.ell(0.3, 0.46, 0.014, 0.018); k.fill('#c8d6ff'); k.ell(0.34, 0.44, 0.014, 0.018); k.fill('#c8d6ff');
}
/** 沉歌巨鲸：冰下的巨鲸，冰壳碎片嵌在背上，腹部一排冷蓝光斑。 */
function songWhale(k) {
  const { ctx } = k;
  k.poly([[0.84, 0.46], [0.99, 0.28], [0.96, 0.46], [0.99, 0.64]]); k.fill('#323a4c');   // 尾鳍
  k.curve([[0.04, 0.5], [0.14, 0.3], [0.44, 0.2], [0.76, 0.28], [0.9, 0.46], [0.74, 0.66], [0.4, 0.74], [0.12, 0.66]]);
  k.fill(k.lin(0, 0.2, 0, 0.74, [[0, '#4a5468'], [0.6, '#363e52'], [1, '#262c3c']]));   // 身体
  ctx.save(); ctx.globalAlpha = 0.85;
  for (const [u, v, w] of [[0.32, 0.24, 0.1], [0.48, 0.22, 0.12], [0.64, 0.26, 0.09]]) { k.poly([[u - w / 2, v + 0.03], [u - w / 4, v - 0.05], [u + w / 3, v - 0.03], [u + w / 2, v + 0.03]]); k.fill('rgba(214,226,244,0.8)'); }   // 背上冰壳碎片
  ctx.restore();
  k.curve([[0.12, 0.6], [0.4, 0.66], [0.7, 0.6], [0.5, 0.72], [0.2, 0.68]]); k.fill('rgba(120,132,160,0.6)');   // 腹部
  for (let i = 0; i < 6; i++) mote(k, 0.18 + i * 0.09, 0.64 + (i % 2) * 0.015, 0.012, 0.05);   // 腹部冷蓝光斑
  k.line([[0.42, 0.6], [0.36, 0.82], [0.48, 0.74]], '#323a4c', 0.04);   // 胸鳍
  k.ell(0.14, 0.46, 0.014, 0.018); k.fill('#c8d6ff');   // 眼（朝左）
  k.line([[0.04, 0.54], [0.2, 0.56]], 'rgba(20,24,34,0.7)', 0.008);
}
/** 前人守望者「锚-7」：四足防卫机，深灰石板装甲、褪色黄铜关节，胸口印着观星庭的星徽。 */
function anchor7(k) {
  for (const [u, d] of [[0.2, -1], [0.38, 1], [0.64, -1], [0.82, 1]]) { k.line([[u, 0.6], [u + 0.05 * d, 0.78], [u + 0.02 * d, 0.97]], '#4c515c', 0.045); k.ell(u + 0.05 * d, 0.78, 0.028, 0.028); k.fill('#9a8460'); }   // 四足 + 黄铜关节
  k.poly([[0.12, 0.34], [0.88, 0.3], [0.92, 0.62], [0.1, 0.64]]); k.fill(k.lin(0, 0.3, 0, 0.64, [[0, '#6a707c'], [1, '#41454f']]));   // 石板装甲
  k.poly([[0.12, 0.34], [0.88, 0.3], [0.92, 0.62], [0.1, 0.64]]); k.stroke('#2c2f37', 0.01);
  for (const v of [0.42, 0.52]) k.line([[0.14, v], [0.9, v - 0.02]], 'rgba(30,32,40,0.5)', 0.006);
  k.poly([[0.02, 0.3], [0.18, 0.24], [0.22, 0.4], [0.06, 0.44]]); k.fill('#5a5f6a');   // 头部感应器（朝左）
  k.ell(0.08, 0.35, 0.03, 0.03); k.fill('#dfe8ff'); k.glow(0.08, 0.35, 0.1, BLUE_GLOW);
  const { ctx } = k;   // 胸口观星庭星徽（褪色淡金四角星）
  ctx.save(); ctx.translate(k.X(0.5), k.Y(0.46)); ctx.beginPath();
  for (let i = 0; i < 8; i++) { const r = (i % 2 ? 0.025 : 0.07) * k.S, t = i * Math.PI / 4 - Math.PI / 2; ctx.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
  ctx.closePath(); ctx.fillStyle = 'rgba(214,196,150,0.85)'; ctx.fill(); ctx.restore();
  k.poly([[0.6, 0.18], [0.78, 0.16], [0.8, 0.3], [0.62, 0.32]]); k.fill('#555a65'); k.line([[0.7, 0.16], [0.7, 0.06]], '#9a8460', 0.012); mote(k, 0.7, 0.05, 0.01, 0.04);   // 背上信标
}

/** 第三幕程序演员表（并进 index.js 的 PROC_ACTORS）。体型 cls / 射程 range 覆盖模板；体型以 stage ENEMY_LOOK 为准。 */
export const ACT3_PROC = Object.freeze({
  iceWisp:        { tpl: 'hawk',     name: '冰魄',             cls: 'S', range: 'ranged', draw: iceWisp },
  glintFish:      { tpl: 'hawk',     name: '荧鳞鱼群',         cls: 'M', range: 'melee',  draw: glintFish },
  colonyBot:      { tpl: 'crystal',  name: '冰封殖民机兵',     cls: 'M', range: 'ranged', draw: colonyBot },
  abyssVeil:      { tpl: 'hawk',     name: '渊幕',             cls: 'L', range: 'ranged', draw: abyssVeil },
  veilMote:       { tpl: 'hawk',     name: '光点',             cls: 'S', range: 'ranged', draw: veilMote },
  frostHarpooner: { tpl: 'hunter',   name: '霜裔猎手',         cls: 'M', range: 'ranged', draw: frostHarpooner, silhouette: true },
  abyssEel:       { tpl: 'stalker',  name: '渊鳗',             cls: 'M', range: 'melee',  draw: abyssEel, silhouette: true },
  lampAngler:     { tpl: 'crystal',  name: '渊灯鮟鱇',         cls: 'M', range: 'melee',  draw: lampAngler, silhouette: true },
  spikeCrab:      { tpl: 'crystal',  name: '冰棱蛛蟹',         cls: 'M', range: 'melee',  draw: spikeCrab, silhouette: true },
  songWhale:      { tpl: 'behemoth', name: '沉歌巨鲸',         cls: 'L', range: 'melee',  draw: songWhale, silhouette: true },
  anchor7:        { tpl: 'sentinel', name: '前人守望者「锚-7」', cls: 'L', range: 'ranged', draw: anchor7, silhouette: true },
});
