/* 程序演员（代码画的敌人；玩法系统 2026-11-21，多幕框架 / 第二幕落地）。
 * 做法：骨架、锚点、动作表一律照搬一个同体型的现有演员模板（rig.json），只把部件纹理换成 Canvas 2D 现画的图，
 *   所以待机 / 受击 / 出手 / 倒下 / 死亡的动作参数都是已经调好的那一套；渲染照常走统一渲染世界层（描边、轮廓光、环境染色、闪白）。
 * 两类：
 *   代码画（正式形象）：浮游水母、织星者维护机、木桩（第一幕）；灯烬蛾、灯笼精、沙脊鳐、机关弩车、执灯使的灯笼（第二幕）
 *     第三幕：冰魄、荧鳞鱼群、冰封殖民机兵、渊幕、光点（act3.js）
 *   程序剪影（生图到位前顶上）：现在没有了——第二幕的六个（2026-11-21：持灯学徒、砂阶蜥、巡卫偶、拂晓会执灯使、鸣钟机楼、拽阶巨偶）
 *     和第三幕的六个（2026-11-22：霜裔猎手、渊鳗、渊灯鮟鱇、冰棱蛛蟹、沉歌巨鲸、锚-7）都换成了生图演员（assets/actors/<同名 id>/）。
 *     以后再有剪影：生图到位后资产放进 assets/actors/<id>/，这里的条目删掉即可（cast.js 的 ENEMY_ACTORS 本来就指同名 id）。
 * 朝向：一律朝左（faceDrawn -1，和生图敌人一致）。颜色只用本幕色板（第一幕 天青 / 荧光青 / 织星者白与淡金；
 *   第二幕 暖砂岩 / 暖白纸灯 / 褪色灰蓝布 / 淡金几何光纹；禁红橙布条与灯、禁黄铜齿轮——美术主基调 §3）。
 * 性能：纹理只在加载时画一次（≤ 800×700），之后是普通纹理；不加任何循环。 */

import { ACT3_PROC } from './act3.js';   // 第三幕普通 / 精英（玩法系统 2026-11-21）

const TAU = Math.PI * 2;

/* ---------------- 小工具（坐标一律是纹理像素；u / v = 纹理宽高的比例） ---------------- */
function kit(ctx, W, H) {
  const X = (u) => u * W, Y = (v) => v * H, S = Math.min(W, H);
  const lin = (x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(X(x0), Y(y0), X(x1), Y(y1)); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  const rad = (x, y, r, stops, x1, y1) => { const g = ctx.createRadialGradient(X(x1 != null ? x1 : x), Y(y1 != null ? y1 : y), 0, X(x), Y(y), r * S); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  const ell = (x, y, rx, ry, rot) => { ctx.beginPath(); ctx.ellipse(X(x), Y(y), rx * W, ry * H, rot || 0, 0, TAU); };
  const poly = (pts, close = true) => { ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); if (close) ctx.closePath(); };
  const curve = (pts) => {   // 过点的平滑闭合曲线（中点二次贝塞尔）
    ctx.beginPath();
    const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m0 = mid(pts[n - 1], pts[0]);
    ctx.moveTo(X(m0[0]), Y(m0[1]));
    for (let i = 0; i < n; i++) { const p = pts[i], m = mid(p, pts[(i + 1) % n]); ctx.quadraticCurveTo(X(p[0]), Y(p[1]), X(m[0]), Y(m[1])); }
    ctx.closePath();
  };
  const fill = (style) => { ctx.fillStyle = style; ctx.fill(); };
  const stroke = (style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w * S; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); };
  const glow = (x, y, r, color, a = 1) => { ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = 'lighter'; ell(x, y, r * S / W, r * S / H); fill(rad(x, y, r, [[0, color], [1, 'rgba(0,0,0,0)']])); ctx.restore(); };
  const line = (pts, style, w) => { poly(pts, false); stroke(style, w); };
  return { X, Y, S, lin, rad, ell, poly, curve, fill, stroke, glow, line, ctx };
}
/** 织星者光纹：几何细线（两套科技语言里"仿织星者"的那一套；淡金）。 */
function glyph(k, x, y, r, a = 0.85) {
  const { ctx } = k;
  ctx.save(); ctx.globalAlpha = a;
  k.ell(x, y, r * k.S / k.X(1), r * k.S / k.Y(1)); k.stroke('#f6e6b4', 0.012);
  k.poly([[x, y - r * k.S / k.Y(1) * 0.7], [x + r * k.S / k.X(1) * 0.6, y], [x, y + r * k.S / k.Y(1) * 0.7], [x - r * k.S / k.X(1) * 0.6, y]]); k.stroke('#f6e6b4', 0.01);
  ctx.restore();
}

/* ================= 第一幕 ================= */
/** 浮游水母：半透明伞盖 + 内发光 + 波边 + 漂动的触须（天青 / 荧光青，伞心一点品红）。 */
function jelly(k) {
  const { ctx } = k;
  for (let i = 0; i < 7; i++) {   // 触须（先画，在伞盖下面）
    const u0 = 0.3 + i * 0.065, sw = i % 2 ? 0.05 : -0.05;
    k.line([[u0, 0.6], [u0 + sw, 0.72], [u0 - sw * 0.6, 0.84], [u0 + sw * 0.4, 0.97]], i % 3 ? 'rgba(120,236,232,0.75)' : 'rgba(214,120,226,0.7)', 0.018);
  }
  ctx.save(); ctx.globalAlpha = 0.9;
  k.curve([[0.08, 0.6], [0.06, 0.38], [0.2, 0.12], [0.5, 0.03], [0.8, 0.12], [0.94, 0.38], [0.92, 0.6], [0.78, 0.66], [0.64, 0.6], [0.5, 0.67], [0.36, 0.6], [0.22, 0.66]]);
  k.fill(k.rad(0.5, 0.4, 0.62, [[0, 'rgba(206,255,250,0.95)'], [0.45, 'rgba(110,214,226,0.82)'], [1, 'rgba(40,120,170,0.75)']], 0.42, 0.22));
  ctx.restore();
  k.curve([[0.2, 0.5], [0.24, 0.3], [0.5, 0.16], [0.76, 0.3], [0.8, 0.5], [0.5, 0.56]]); k.fill('rgba(255,255,255,0.16)');   // 内伞
  k.ell(0.5, 0.38, 0.11, 0.09); k.fill(k.rad(0.5, 0.38, 0.12, [[0, '#ffe9ff'], [0.5, 'rgba(220,130,232,0.9)'], [1, 'rgba(160,80,200,0.2)']]));   // 伞心（品红点缀）
  k.glow(0.5, 0.38, 0.22, 'rgba(160,255,250,0.7)');
  k.curve([[0.3, 0.16], [0.42, 0.09], [0.5, 0.1], [0.36, 0.2]]); k.fill('rgba(255,255,255,0.55)');   // 高光
  for (let i = 0; i < 6; i++) { k.ell(0.16 + i * 0.136, 0.6 + (i % 2) * 0.03, 0.03, 0.02); k.fill('rgba(170,255,248,0.85)'); }   // 波边光点
}
/** 织星者维护机：漂浮的几何小机械——白瓷环、两枚棱柱翼、淡金核心（不画黄铜齿轮）。 */
function drone(k) {
  const { ctx } = k;
  k.poly([[0.1, 0.42], [0.3, 0.32], [0.34, 0.52], [0.16, 0.6]]); k.fill(k.lin(0.1, 0.3, 0.34, 0.6, [[0, '#f4f2ea'], [1, '#a9b4c4']]));   // 前翼棱柱
  k.poly([[0.9, 0.28], [0.68, 0.3], [0.66, 0.5], [0.86, 0.5]]); k.fill(k.lin(0.66, 0.28, 0.9, 0.5, [[0, '#e8e6de'], [1, '#8f9bae']]));   // 后翼
  k.ell(0.5, 0.45, 0.3, 0.1, -0.15); k.stroke('#f1eee4', 0.045); k.ell(0.5, 0.45, 0.3, 0.1, -0.15); k.stroke('rgba(140,150,170,0.6)', 0.012);   // 大环
  k.ell(0.5, 0.45, 0.17, 0.27, 0.25); k.stroke('#fbf9f2', 0.035);   // 竖环
  k.ell(0.5, 0.45, 0.13, 0.17); k.fill(k.rad(0.5, 0.45, 0.2, [[0, '#ffffff'], [0.35, '#fff2c4'], [0.8, '#e0c278'], [1, 'rgba(180,150,90,0.9)']], 0.46, 0.4));   // 核心
  k.glow(0.5, 0.45, 0.32, 'rgba(255,236,170,0.75)');
  k.ell(0.46, 0.4, 0.035, 0.05); k.fill('rgba(255,255,255,0.9)');
  for (const [u, v] of [[0.22, 0.47], [0.79, 0.4]]) { k.ell(u, v, 0.025, 0.035); k.fill('#bfefff'); k.glow(u, v, 0.08, 'rgba(140,230,255,0.8)'); }   // 环上光点
  k.line([[0.5, 0.62], [0.5, 0.9]], 'rgba(230,225,210,0.9)', 0.02); k.poly([[0.46, 0.9], [0.54, 0.9], [0.5, 0.98]]); k.fill('#f0ecdf');   // 下垂探针
}
/** 木桩（调试用）：立木 + 横杆 + 靶环。 */
function dummy(k) {
  k.poly([[0.44, 0.15], [0.56, 0.15], [0.58, 0.95], [0.42, 0.95]]); k.fill(k.lin(0.42, 0, 0.58, 0, [[0, '#7a5a40'], [0.5, '#a07a56'], [1, '#6a4c36']]));
  k.poly([[0.18, 0.36], [0.82, 0.36], [0.82, 0.44], [0.18, 0.44]]); k.fill('#8d6a4b');
  k.ell(0.5, 0.26, 0.15, 0.11); k.fill('#e9e1cf'); k.ell(0.5, 0.26, 0.1, 0.075); k.fill('#5d7fa0'); k.ell(0.5, 0.26, 0.045, 0.034); k.fill('#e9e1cf');
  k.poly([[0.34, 0.95], [0.66, 0.95], [0.6, 0.88], [0.4, 0.88]]); k.fill('#5f4532');
}

/* ================= 第二幕 · 代码画 ================= */
/** 灯烬蛾：纸灯一样半透明的大蛾，翅上是暖白灯纹，腹部一点灯芯光。 */
function emberMoth(k) {
  const { ctx } = k;
  const wing = (pts, a) => { ctx.save(); ctx.globalAlpha = a; k.curve(pts); k.fill(k.lin(0.5, 0.1, 0.5, 0.9, [[0, 'rgba(255,246,226,0.95)'], [1, 'rgba(226,200,160,0.8)']])); ctx.restore(); k.curve(pts); k.stroke('rgba(150,120,90,0.55)', 0.008); };
  wing([[0.52, 0.48], [0.72, 0.08], [0.96, 0.12], [0.9, 0.42], [0.62, 0.56]], 0.85);   // 后翅（右上 = back 骨骼）
  wing([[0.48, 0.5], [0.16, 0.14], [0.02, 0.3], [0.1, 0.56], [0.42, 0.6]], 0.92);    // 前翅
  wing([[0.5, 0.56], [0.3, 0.82], [0.44, 0.88], [0.56, 0.62]], 0.85);
  wing([[0.54, 0.56], [0.78, 0.78], [0.66, 0.86], [0.52, 0.64]], 0.8);
  for (const [a, b] of [[[0.28, 0.24], [0.44, 0.46]], [[0.14, 0.38], [0.4, 0.52]], [[0.8, 0.2], [0.6, 0.46]], [[0.86, 0.34], [0.62, 0.5]]]) k.line([a, b], 'rgba(190,160,110,0.7)', 0.007);   // 灯纹（纸灯骨架）
  for (const [u, v] of [[0.22, 0.3], [0.8, 0.26]]) { k.ell(u, v, 0.05, 0.05); k.fill('rgba(255,252,238,0.9)'); k.ell(u, v, 0.022, 0.022); k.fill('rgba(214,180,120,0.9)'); }
  k.ell(0.5, 0.56, 0.05, 0.2, -0.1); k.fill(k.lin(0.5, 0.36, 0.5, 0.76, [[0, '#6c5a4a'], [1, '#3c3240']]));   // 躯干
  k.ell(0.5, 0.72, 0.045, 0.06); k.fill(k.rad(0.5, 0.72, 0.07, [[0, '#fffdf0'], [0.5, '#ffe9b8'], [1, 'rgba(255,220,160,0.4)']]));   // 腹部灯芯
  k.glow(0.5, 0.72, 0.2, 'rgba(255,236,190,0.9)');
  k.ell(0.43, 0.38, 0.035, 0.035); k.fill('#4a3e3a'); k.line([[0.42, 0.36], [0.3, 0.22]], '#6c5a4a', 0.007); k.line([[0.44, 0.35], [0.38, 0.18]], '#6c5a4a', 0.007);   // 头与触角（朝左）
}
/** 灯笼精：被门的能量点着的纸灯笼，灯面是图案化的小脸（圆眼 + 弧线嘴），底下垂着流苏光丝。暖白，不用红橙。 */
function lantern(k, face = true) {
  const { ctx } = k;
  for (let i = 0; i < 5; i++) k.line([[0.42 + i * 0.04, 0.78], [0.41 + i * 0.045, 0.98]], 'rgba(255,236,196,0.85)', 0.012);   // 流苏光丝
  k.poly([[0.36, 0.1], [0.64, 0.1], [0.6, 0.16], [0.4, 0.16]]); k.fill('#6d6a7a');   // 顶盖
  k.curve([[0.5, 0.14], [0.8, 0.2], [0.88, 0.46], [0.8, 0.72], [0.5, 0.8], [0.2, 0.72], [0.12, 0.46], [0.2, 0.2]]);
  k.fill(k.rad(0.48, 0.46, 0.5, [[0, '#fffdf4'], [0.55, '#ffeccc'], [1, '#e2c79a']], 0.42, 0.4));
  ctx.save(); ctx.globalAlpha = 0.5;
  for (const u of [0.3, 0.5, 0.7]) { ctx.beginPath(); ctx.moveTo(k.X(u), k.Y(0.16)); ctx.quadraticCurveTo(k.X(u + (u - 0.5) * 0.6), k.Y(0.46), k.X(u), k.Y(0.78)); k.stroke('#c7a878', 0.008); }   // 竹骨
  ctx.restore();
  k.poly([[0.4, 0.78], [0.6, 0.78], [0.57, 0.84], [0.43, 0.84]]); k.fill('#6d6a7a');   // 底托
  k.glow(0.48, 0.46, 0.42, 'rgba(255,240,200,0.8)');
  if (face) {   // 图案化的小脸（代码可以画的"图案脸"：圆眼 + 弧线嘴）
    for (const u of [0.38, 0.56]) { k.ell(u, 0.44, 0.045, 0.05); k.fill('#4c4458'); k.ell(u - 0.012, 0.43, 0.014, 0.016); k.fill('#fff'); }
    ctx.beginPath(); ctx.arc(k.X(0.47), k.Y(0.52), 0.07 * k.S, 0.15 * Math.PI, 0.85 * Math.PI); k.stroke('#4c4458', 0.014);
  } else glyph(k, 0.48, 0.46, 0.12);
}
const lanternSprite = (k) => lantern(k, true);
const heraldLantern = (k) => lantern(k, false);
/** 沙脊鳐：贴着砂岩台地滑翔的扁平生物，半透明暖砂色翼膜，背脊一排细光点。 */
function sandRay(k) {
  const { ctx } = k;
  ctx.save(); ctx.globalAlpha = 0.92;
  k.curve([[0.04, 0.46], [0.22, 0.28], [0.5, 0.2], [0.82, 0.12], [0.98, 0.3], [0.8, 0.46], [0.56, 0.62], [0.3, 0.6], [0.12, 0.56]]);
  k.fill(k.lin(0.1, 0.2, 0.9, 0.6, [[0, 'rgba(240,214,170,0.95)'], [0.5, 'rgba(214,176,128,0.85)'], [1, 'rgba(186,150,110,0.7)']]));
  ctx.restore();
  k.curve([[0.2, 0.46], [0.5, 0.32], [0.84, 0.24], [0.6, 0.48], [0.32, 0.54]]); k.fill('rgba(255,244,220,0.35)');   // 翼膜透光
  k.line([[0.08, 0.46], [0.5, 0.36], [0.9, 0.3], [1.0, 0.36]], 'rgba(150,112,80,0.85)', 0.018);   // 背脊
  for (let i = 0; i < 7; i++) { const u = 0.18 + i * 0.1, v = 0.43 - i * 0.017; k.ell(u, v, 0.012, 0.022); k.fill('#fff6d8'); k.glow(u, v, 0.05, 'rgba(255,236,180,0.7)'); }
  k.line([[0.9, 0.32], [0.98, 0.5], [0.94, 0.7]], 'rgba(170,130,92,0.9)', 0.012);   // 尾
  k.ell(0.12, 0.47, 0.018, 0.024); k.fill('#3e3234');   // 眼（朝左）
}
/** 机关弩车：木石做的两轮小弩车，弩臂上刻着淡金几何光纹，没有驾驶者（不画黄铜齿轮）。 */
function ballista(k) {
  for (const u of [0.32, 0.66]) {   // 两轮（石轮 + 木辐）
    k.ell(u, 0.8, 0.14, 0.17); k.fill(k.rad(u, 0.8, 0.16, [[0, '#cdbfa6'], [1, '#8a7b66']]));
    k.ell(u, 0.8, 0.14, 0.17); k.stroke('#6b5d4c', 0.012);
    for (let a = 0; a < 6; a++) { const t = a * Math.PI / 3; k.line([[u, 0.8], [u + Math.cos(t) * 0.11, 0.8 + Math.sin(t) * 0.13]], '#7a5d43', 0.012); }
    k.ell(u, 0.8, 0.03, 0.035); k.fill('#5d4636');
  }
  k.poly([[0.16, 0.62], [0.86, 0.6], [0.84, 0.7], [0.18, 0.72]]); k.fill(k.lin(0, 0.6, 0, 0.72, [[0, '#a98360'], [1, '#71553e']]));   // 车床
  k.poly([[0.2, 0.62], [0.08, 0.36], [0.16, 0.34], [0.34, 0.6]]); k.fill('#8e6c4d');   // 弩身（朝左上）
  k.line([[0.12, 0.16], [0.02, 0.5]], '#7d5c41', 0.03); k.line([[0.12, 0.16], [0.36, 0.3]], '#7d5c41', 0.03);   // 弩臂
  k.line([[0.36, 0.3], [0.1, 0.4], [0.02, 0.5]], 'rgba(240,232,214,0.9)', 0.008);   // 弦
  k.line([[0.36, 0.42], [0.0, 0.4]], '#e9e1cd', 0.016); k.poly([[0.0, 0.4], [0.05, 0.37], [0.05, 0.43]]); k.fill('#e9e1cd');   // 箭
  glyph(k, 0.6, 0.66, 0.06); glyph(k, 0.18, 0.28, 0.05);   // 织星光纹
  k.poly([[0.62, 0.6], [0.92, 0.42], [0.96, 0.46], [0.7, 0.62]]); k.fill('#8a6a4c');   // 后撑
}

/* 第二幕的六个程序剪影（持灯学徒 / 砂阶蜥 / 巡卫偶 / 拂晓会执灯使 / 鸣钟机楼 / 拽阶巨偶）2026-11-21 生图到位后删除：
 * 资产在 assets/actors/<同名 id>/（work/act2_art/build.mjs：单图程序网格 + 权重，说明 doc/twin-spire/dev/第二幕美术_接入_v1.md）。 */

/** 程序演员表：id → { tpl: 借骨架 / 动作的现有演员, name, cls, range, draw }。cls / range 覆盖模板（体型以 stage ENEMY_LOOK 为准）。 */
export const PROC_ACTORS = Object.freeze({
  jelly:         { tpl: 'hawk',     name: '浮游水母',     cls: 'S', range: 'ranged', draw: jelly },
  drone:         { tpl: 'hawk',     name: '织星者维护机', cls: 'S', range: 'ranged', draw: drone },
  dummy:         { tpl: 'spore',    name: '木桩',         cls: 'M', range: 'melee',  draw: dummy },
  emberMoth:     { tpl: 'hawk',     name: '灯烬蛾',       cls: 'S', range: 'melee',  draw: emberMoth },
  lanternSprite: { tpl: 'hawk',     name: '灯笼精',       cls: 'S', range: 'ranged', draw: lanternSprite },
  heraldLantern: { tpl: 'hawk',     name: '执灯使的灯笼', cls: 'S', range: 'ranged', draw: heraldLantern },
  sandRay:       { tpl: 'hawk',     name: '沙脊鳐',       cls: 'M', range: 'melee',  draw: sandRay },
  ballista:      { tpl: 'crystal',  name: '机关弩车',     cls: 'M', range: 'ranged', draw: ballista },
  ...ACT3_PROC,   // 第三幕：冰魄 / 荧鳞鱼群 / 冰封殖民机兵 / 渊幕 / 光点（代码画，act3.js）
});
export const isProcActor = (id) => Object.prototype.hasOwnProperty.call(PROC_ACTORS, id);

/** 程序演员的 rig：模板 rig 深拷贝，换 id / name / cls / range；部件只留一张 body（模板也都是单图档）。纯函数，node 可测。 */
export function procRig(id, tplRig) {
  const d = PROC_ACTORS[id];
  if (!d) throw new Error('[actors] 不是程序演员：' + id);
  const r = JSON.parse(JSON.stringify(tplRig));
  r.id = id; r.name = d.name; r.cls = d.cls; r.range = d.range; r.ref = 'proc:' + id;
  r._说明 = '程序演员（src/actors/proc/index.js）：骨架 / 锚点 / 动作借用 ' + d.tpl + '，纹理由代码现画';
  r.faces = { part: 'body', blink: null, items: {} };
  r.parts = r.parts.filter((p) => p.name === 'body').map((p) => Object.assign({}, p, { mesh: p.mesh || { cols: 6, rows: 6, auto: true } }));
  return r;
}
/** 纹理尺寸（像素）= 部件矩形 × scale（与 rig.js 的尺寸校验同一口径）。 */
export function texSize(rig) {
  const p = rig.parts[0];
  return { w: Math.max(1, Math.round(p.w * rig.scale)), h: Math.max(1, Math.round(p.h * rig.scale)) };
}

/** 在一块 2D 画布上画出程序演员的身体纹理。canvas = HTMLCanvasElement / OffscreenCanvas（尺寸已设好）。 */
export function paintActor(id, canvas) {
  const d = PROC_ACTORS[id], ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  d.draw(kit(ctx, canvas.width, canvas.height));
  return canvas;
}

/**
 * 包一层加载源：程序演员的 rig 从模板派生、纹理现画；其它 id 原样交给 base。
 * doc 用来建画布（没有 OffscreenCanvas 时）；纹理按预乘 alpha 转成 ImageBitmap（与 loader.decodeBlob 同口径）。
 */
export function procSource(base, doc) {
  const rigs = new Map();
  const rigOf = (id) => {
    if (!rigs.has(id)) rigs.set(id, Promise.resolve(base.rig(PROC_ACTORS[id].tpl)).then((t) => procRig(id, t)));
    return rigs.get(id);
  };
  const mkCanvas = (w, h) => {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    const c = (doc || globalThis.document).createElement('canvas'); c.width = w; c.height = h; return c;
  };
  return {
    kind: 'proc+' + (base.kind || 'base'),
    rig(id) { return isProcActor(id) ? rigOf(id) : base.rig(id); },
    async image(id, file) {
      if (!isProcActor(id)) return base.image(id, file);
      const rig = await rigOf(id), { w, h } = texSize(rig);
      const cv = paintActor(id, mkCanvas(w, h));
      if (typeof createImageBitmap === 'function') return createImageBitmap(cv, { premultiplyAlpha: 'premultiply' });
      return cv;
    },
  };
}
