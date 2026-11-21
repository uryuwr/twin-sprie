/* 敌人 / 首领出招专属母题（特效 v2 · A 风格化二次元，特效美术 2026-11-21；规范 doc/twin-spire/art/特效规范_v2.md §10）。
 *
 * 每只精英 / 首领（含部件敌人）一个色系 + 每个招式一条配方；配方 = 母题组合 + 参数（和卡牌配方同一种写法，音效由它推出：src/audio/enemy_sfx.js）。
 *   'tell: 母题+母题 | self: … | aoe: … | shot: … | hit: … | after: … | p: ult=1'
 *   tell  预兆：敌人出手（enemyAct）那一刻，画在敌人身上、跟挂点走（hand / head / chest / foot / tip，每帧现取，跟着前摇动作）；
 *   self  施放：不打人的招（格挡 / 增益 / 召唤 / 转阶段），也在出手那一刻；
 *   aoe   全场一次：横扫类在第一段命中时放一次（地面波、风暴）；
 *   shot  出手：每段伤害从敌人挂点打出去（光束 / 弹 / 鞭 / 坠落），返回飞行秒数 = 命中落点推迟（跳字、受击光、hit 母题都等它）；
 *   hit   冲击：每段落点，画在被打的玩家身上（胸口以下为主，不压脸：头部遮挡检查覆盖）；
 *   after 余韵：落点之后低明度的飘散物（羽毛、余烬、霜屑、孢子、尘），短；
 *   p     ult=1 = 大招：落点加屏幕级（压暗 + 色系闪光 + 推镜 1.03 + 慢放 0.55× + 顿帧下限 3 档），比玩家稀有收尾轻一档，不放冲击帧。
 * 母题参数：part / from = 挂点；cell = 距离场形状名；row = 色系（acc = 本敌人的点缀色系；sun / void / frost … = 指定色系）；size / n / big 等。
 *
 * 色系只来自令牌 --fx-foe-*（fx2/palette.js 的 R.foe*），色相都离 1P 青、2P 琥珀 ≥ 40°（vfx.test 核对）；点缀不用金色（R.thread / R.gold 近琥珀）。
 * 和首领机制可视化的分工（不冲突）：星位盘、千灯的灯（演员 rig 的灯晕件）、衡的秤杆（rig 附加件）、环暮的昼面贴花、霜痕 / 拖拽小标都不画、不遮；
 *   特效从挂点出发（衡从秤盘的手、千灯从拳 / 灯芯、环暮从蛇首），落在玩家胸口；地面贴花只在敌人自己脚下（环暮不在玩家脚下铺地面贴花）。
 * 预算：精英 / 首领普通招 = 罕见档（140 粒子 × 画质），大招 = 稀有档；部件敌人 = 普通档。
 */
import { F, R } from '../../render/vfx.js';
import { KIT } from './vfx_motifs.js';
import { parseMotif } from './vfx_recipes.js';

const { sp, shp, sparks, shards, motes, smoke, shock, ringStrip, decal, flash, star, bezPath, beam, travel, live, HOLD } = KIT;
const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** 色系名 → 渐变条行。 */
export const FAM = Object.freeze({ warn: R.foeWarn, void: R.foeVoid, frost: R.foeFrost, flame: R.foeFlame, earth: R.foeEarth, sun: R.foeSun, spore: R.foeSpore, wind: R.foeWind, abyss: R.foeAbyss, smoke: R.smoke, ink: R.ink });
/** 色系名 → vfx 色板键（点光 / 闪光用）。 */
export const FAM_PAL = Object.freeze({ warn: 'foeWarn', void: 'foeVoid', frost: 'foeFrost', flame: 'foeFlame', earth: 'foeEarth', sun: 'foeSun', spore: 'foeSpore', wind: 'foeWind', abyss: 'foeAbyss' });

function rowOf(C, a, fb) {
  const r = a && a.row;
  if (r === 'acc') return C.rw.accent;
  if (r != null && FAM[r] != null) return FAM[r];
  return fb != null ? fb : C.rw.main;
}
/** 画在敌人身上的东西按敌人的站位缩放。 */
const onE = (C) => (C.es === C.s ? C : Object.assign({}, C, { s: C.es }));
/** 敌人挂点此刻的位置（取一次）。 */
function at(C, part) { const o = { x: 0, y: 0 }; C.A(part)(o); return o; }
/** 敌人 → 目标的方向角（落点冲击朝这个方向）。 */
const dirIn = (C, p0) => Math.atan2(C.at.y - p0.y, C.at.x - p0.x);
/** 从目标看敌人在哪一侧（+1 = 敌人在右）。 */
const side = (C) => (C.src.x >= C.at.x ? 1 : -1);

/** 绕开别人的脸：二次贝塞尔路径 (x0,y0) → 控制点 (cx,cy) → (x1,y1) 如果穿过"不是目标的那位玩家"的头部 ROI（头锚点 ±40 × −45…+35，再加线宽余量），
 *  把控制点往下压到路径从头部下面过去（打后排的人时，任何一条到胸口高度的直线都会横穿前排的脸）。返回新的 cy。C.obst() = 其余玩家的头。 */
function avoidCtrl(C, x0, y0, cx, cy, x1, y1, W) {
  const H = C.obst ? C.obst() : null;
  if (!H || !H.length) return cy;
  const m = (W || 6) * 0.6 + 12;
  let push = 0;
  for (let i = 1; i < 32; i++) {
    const t = i / 32, it = 1 - t, x = it * it * x0 + 2 * it * t * cx + t * t * x1, y = it * it * y0 + 2 * it * t * cy + t * t * y1;
    for (const h of H) {
      if (x < h.x - 40 * h.s - m || x > h.x + 40 * h.s + m) continue;
      const top = h.y - 45 * h.s - m, bot = h.y + 35 * h.s + m;
      if (y < top || y > bot) continue;
      const need = (bot - y) / (2 * t * it);
      if (need > push) push = need;
    }
  }
  return cy + Math.min(push * 1.08, 700);
}
/** 直线（或上拱 arcUp）的出手路径过一遍 avoidCtrl，返回 linePath 用的 arc 值（正 = 上拱，负 = 下压）。 */
function arcAvoid(C, x0, y0, x1, y1, W, arcUp) {
  const my = (y0 + y1) / 2, cy0 = my - 2 * (arcUp || 0), cy = avoidCtrl(C, x0, y0, (x0 + x1) / 2, cy0, x1, y1, W);
  return (my - cy) / 2;
}

/* ───────── 母题 ───────── */
export const FOE = {};
const M = FOE;

/* —— 预兆（敌人身上，跟挂点） —— */
/** 蓄力：光点从四周收进挂点，挂点上一颗三阶核长大（有限动画）；big = 大招（再加一扇往里收的速度线）。 */
M.charge = (C, a) => {
  const Ce = onE(C), s = Ce.s * (a.big ? 1.45 : 1), A = C.A(a.part || 'hand'), row = rowOf(C, a), n = C.n(a.n || 8);
  for (let i = 0; i < n; i++) {
    const an = C.rnd() * TAU, d = (64 + 40 * C.rnd()) * s;
    sp(C, { cell: i % 3 ? 'dot' : 'glint', life: 0.3, delay: C.rnd() * 0.1, s: (i % 3 ? 5 : 9) * s, s1: 2.5 * s, row, flags: F.CEL3, outline: 1, core: 1, fo: 0.85, tag: 'spark', seed: C.rnd(),
      path: (u, out) => { A(out); const k = 1 - u * u; out.x += Math.cos(an) * d * k; out.y += Math.sin(an) * d * k * 0.8; } });
  }
  shp(Ce, a.cell || 'heart', 0, 0, 4 * s, { s1: (a.big ? 24 : 16) * s, sp: 1.6, life: a.big ? 0.62 : 0.46, core: 2, outline: 2, es: 0.85, hold: HOLD, row, tag: 'core', path: (u, out) => A(out) });
  if (a.big) shp(Ce, 'speedFan', 0, 0, 92 * s, { s1: 26 * s, sp: 1.4, life: 0.36, heatOff: 0.1, outline: 0, a: 0.8, fo: 0.85, row, tag: 'shape', path: (u, out) => A(out) });
};
/** 锁定：目标胸口一枚准星刻符收紧（色系，不用识别色）。 */
M.lock = (C, a) => {
  for (const t of C.tgts()) shp(C, 'scope', t.x, t.y, 78 * t.s, { s1: 36 * t.s, sp: 3, life: a.long ? 0.72 : 0.52, vrot: 1.4, outline: 1, core: 0, fo: 0.72, row: rowOf(C, a), tag: 'shape' });
};
/** 刻环：脚下一枚刻度环展开（地面层），或挂点上一枚转动的刻环。 */
M.sigil = (C, a) => {
  const Ce = onE(C), row = rowOf(C, a), big = a.big ? 1.5 : 1;
  if (!a.part || a.part === 'foot') { const f = C.srcFoot; decal(Ce, 'sigil', f.x, f.y, 120 * big, { s: 50 * Ce.s * big, life: 0.62, vrot: 1.6, outline: 0.8, row }); return; }
  const A = C.A(a.part);
  shp(Ce, 'sigil', 0, 0, 30 * Ce.s * big, { s1: 64 * Ce.s * big, sp: 3, life: 0.5, vrot: 3, outline: 1, core: 0, fo: 0.7, row, tag: 'shape', path: (u, out) => A(out) });
};
/** 升起：挂点处的东西往上飘（余烬 / 羽毛 / 孢子 / 碎石 / 霜屑），出手前的气氛。 */
M.rise = (C, a) => {
  const Ce = onE(C), p = at(C, a.part || 'chest'), cell = a.cell || 'ember', n = C.n(a.n || 6), row = rowOf(C, a);
  for (let i = 0; i < n; i++) {
    const ox = (C.rnd() - 0.5) * 90 * Ce.s, sz = (cell === 'shard0' || cell === 'puff0' ? 10 : 6) * Ce.s * lerp(0.8, 1.3, C.rnd());
    sp(C, { cell: cell === 'shard0' ? 'shard' + (i % 3) : cell === 'puff0' ? 'puff' + (i % 2) : cell, x: p.x + ox, y: p.y + (C.rnd() - 0.3) * 30 * Ce.s, vx: (C.rnd() - 0.5) * 30, vy: -(70 + 80 * C.rnd()) * Ce.s, k: 1.2, gy: -40,
      s: sz, s1: sz * 0.6, rot: C.rnd() * TAU, vrot: (C.rnd() - 0.5) * 6, life: 0.55 + 0.2 * C.rnd(), delay: C.rnd() * 0.15, row, flags: F.CEL3, outline: 1, core: cell === 'ember' ? 0 : 0.6, fi: 0.15, fo: 0.6, tag: 'spark', seed: C.rnd() });
  }
};
/** 蓄势：一扇速度线往挂点收（前摇的"拉弓 / 抬手"）。 */
M.gust = (C, a) => {
  const Ce = onE(C), A = C.A(a.part || 'hand'), s = Ce.s * (a.big ? 1.4 : 1);
  shp(Ce, 'speedFan', 0, 0, 112 * s, { s1: 30 * s, sp: 1.3, life: 0.32, heatOff: 0.12, outline: 0, a: 0.85, fo: 0.8, rot: C.rnd() * TAU, row: rowOf(C, a), tag: 'shape', path: (u, out) => A(out) });
};
/** 耀光：挂点上一颗大星芒长出来（日衡 / 拂晓 / 千灯的灯芯），后面垫一枚冲击星。 */
M.glare = (C, a) => {
  const Ce = onE(C), A = C.A(a.part || 'hand'), s = Ce.s, row = rowOf(C, a);
  shp(Ce, 'burst8', 0, 0, 16 * s, { s1: 56 * s, sp: 3, life: 0.42, core: 1.6, outline: 1.6, es: 0.5, a: 0.75, layer: 'low', row, tag: 'shape', path: (u, out) => A(out) });
  shp(Ce, 'glint', 0, 0, 10 * s, { s1: 44 * s, sp: 4, life: 0.5, core: 2, outline: 2.2, es: 0.6, row, tag: 'core', path: (u, out) => A(out) });
};
/** 盘绕：身周一圈压扁的环带收紧（环暮、苍翼回旋、拽阶绞盘）。 */
M.coil = (C, a) => {
  const Ce = onE(C), p = at(C, a.part || 'chest'), big = a.big ? 1.35 : 1;
  ringStrip(Ce, p.x, p.y, 170 * big, 64 * big, { sy: 0.36, life: 0.48, W: 6, sp: 1.6, row: rowOf(C, a) });
};
/** 声纹：挂点处几圈一笔环往外扩（鸣钟、沉歌、吼）。 */
M.rings = (C, a) => {
  const self = !a.on || a.on === 'self';
  const Cx = self ? onE(C) : C, p = self ? at(C, a.part || 'chest') : C.at, n = a.n || 2, row = rowOf(C, a);
  for (let i = 0; i < n; i++) shock(Cx, p.x, p.y, 16, (70 + 26 * i) * (a.size || 1), { delay: i * 0.08 + (a.delay || 0), life: 0.34, row, sy: a.sy || 1 });
};

/* —— 施放（不打人的招） —— */
/** 护甲：敌人身前一面色系六角框 + 脚下刻环。 */
M.guard = (C, a) => {
  const Ce = onE(C), c = C.src, f = C.srcFoot, fx = c.x + C.ef * 66 * Ce.s, big = a.big ? 1.25 : 1, row = rowOf(C, a);
  shp(Ce, 'hex', fx, c.y, 36 * Ce.s * big, { s1: 80 * Ce.s * big, sy: 1.3, sp: 6, life: 0.56, row, outline: 1.8, core: 0, es: 0.55, tag: 'shape' });
  decal(Ce, 'sigil', f.x, f.y, 110 * big, { life: 0.6, vrot: 1.2, outline: 0.8, row });
  motes(Ce, fx, c.y, 4, { s: 8, row, sp0: 40, sp1: 110, life: 0.42, delay: 0.06 });
};
/** 增益：脚下往上蹿的火花 + 剪影一线光（演员着色器 rim，不罩身）。 */
M.empower = (C, a) => {
  const Ce = onE(C), f = C.srcFoot;
  sparks(Ce, f.x, f.y - 20 * Ce.s, 7, -Math.PI / 2, 0.4, { s: 14, sp0: 240, sp1: 440, gy: -320, life: 0.42, row: rowOf(C, a), stagger: 0.12 });
  if (C.vfx.rim) C.vfx.rim(C.eid, 0.8);
};
/** 召唤：敌人两侧各一枚刻环 + 星芒（灯笼 / 部件生成的位置大致在两侧）。 */
M.summon = (C, a) => {
  const Ce = onE(C), f = C.srcFoot, c = C.src, row = rowOf(C, a);
  for (const k of [-1, 1]) {
    const x = c.x + k * 150 * Ce.s, y = lerp(c.y, f.y, 0.3);
    decal(Ce, 'sigil', x, f.y, 90, { life: 0.6, vrot: 2, outline: 0.8, row, delay: k > 0 ? 0.06 : 0 });
    star(Ce, x, y, 40, { row, delay: 0.16 + (k > 0 ? 0.06 : 0), life: 0.32 });
    motes(Ce, x, y, 4, { s: 7, row, up: 90, gy: -100, life: 0.5, delay: 0.12 });
  }
};
/** 复生：碎块从四周收回挂点（浮岩重新长回、冰甲重铸）。 */
M.regrow = (C, a) => {
  const Ce = onE(C), A = C.A(a.part || 'head'), n = C.n(a.n || 7), row = rowOf(C, a), cell = a.cell || 'shard';
  for (let i = 0; i < n; i++) {
    const an = C.rnd() * TAU, d = (90 + 50 * C.rnd()) * Ce.s;
    sp(C, { cell: cell + (i % 3), life: 0.36, delay: C.rnd() * 0.12, s: 12 * Ce.s, s1: 8 * Ce.s, rot: an, vrot: 8, row, flags: F.CEL3, outline: 1.4, core: 0, fo: 0.9, tag: 'shape', seed: C.rnd(),
      path: (u, out) => { A(out); const k = 1 - u * u; out.x += Math.cos(an) * d * k; out.y += Math.sin(an) * d * k * 0.7; } });
  }
  shp(Ce, 'burst8', 0, 0, 14 * Ce.s, { s1: 40 * Ce.s, sp: 6, life: 0.2, delay: 0.34, core: 2, row, tag: 'core', path: (u, out) => A(out) });
};
/** 苏醒（首领转阶段 awaken）：身后升起一轮色系大盘（演员之下）+ 脚下大刻环 + 两圈环 + 屑上浮 + 柔压暗。 */
M.awaken = (C, a) => {
  const Ce = onE(C), c = C.src, f = C.srcFoot, s = Ce.s, row = rowOf(C, a);
  shp(Ce, 'moon', c.x, c.y - 40 * s, 80 * s, { s1: 170 * s, sp: 6, life: 0.9, row, flags: F.CEL3 | F.DETDARK, outline: 3, layer: 'under', es: 0.55, tag: 'shape' });
  decal(Ce, 'sigil', f.x, f.y, 220, { life: 0.95, vrot: 1, outline: 1, row });
  shock(Ce, c.x, c.y, 30, 150, { life: 0.42, row });
  shock(Ce, c.x, c.y, 30, 190, { life: 0.48, delay: 0.08, row: C.rw.accent });
  motes(Ce, c.x, c.y, 10, { r: 90, s: 8, row, up: 140, gy: -160, life: 0.8, delay: 0.1 });
  if (!C.vfx.muteAttacks) C.vfx.screen({ dim: { k: 0.1, dur: 0.6 } });
  if (C.vfx.rim) C.vfx.rim(C.eid, 1);
};
/** 幕帘：敌人身周几团色系卡通烟（夜衡的遮蔽、沉歌下潜）。 */
M.veil = (C, a) => { const Ce = onE(C), c = C.src; smoke(Ce, c.x, c.y + 20 * Ce.s, 5, { s: 34, r: 60, row: rowOf(C, a), sp0: 30, sp1: 90, gy: -30, life: 0.75 }); };
/** 孢雾：挂点处喷出一团孢子（孢冠，同转阶段孢子的色）。 */
M.spores = (C, a) => {
  const Ce = onE(C), p = at(C, a.part || 'hand');
  smoke(Ce, p.x, p.y, 3, { s: 24, r: 30, row: rowOf(C, a), sp0: 40, sp1: 120, life: 0.6 });
  motes(Ce, p.x, p.y, 8, { cell: 'dot', s: 5, r: 40, row: rowOf(C, a), sp0: 60, sp1: 170, up: 30, gy: 50, life: 0.7, outline: 1 });
};

/* —— 出手（每段，从敌人挂点打出去；返回飞行秒数） —— */
/** 弹：一枚形状（碎石 / 冰锥 / 羽箭 / 焰团 / 刺）从挂点飞向目标胸口 + 拖尾。 */
M.bolt = (C, a) => {
  const p0 = at(C, a.from || 'hand'), x1 = C.at.x, y1 = C.at.y, L = Math.hypot(x1 - p0.x, y1 - p0.y);
  const dur = clamp(L / (a.speed || 2800), 0.08, a.slow ? 0.22 : 0.16), row = rowOf(C, a), cell = a.cell || 'shard0';
  const spin = cell.indexOf('shard') === 0 || cell === 'puff0' || cell === 'glint';
  const my = (p0.y + y1) / 2, cy = avoidCtrl(C, p0.x, p0.y, (p0.x + x1) / 2, my - (a.arc || 0), x1, y1, a.W || 5);
  travel(C, p0.x, p0.y, x1, y1, dur, { bulge: my - cy, head: { cell, s: a.s || 18, row, vrot: spin ? 18 : 0, rot: spin ? 0 : Math.atan2(y1 - p0.y, x1 - p0.x), outline: 1.6, core: 1.2 }, trail: { W: a.W || 5, row } });
  return dur;
};
/** 光束：挂点到目标一道硬边光束（头宽尾尖），大招再加一道细点缀束。 */
M.beam = (C, a) => {
  const p0 = at(C, a.from || 'hand'), an = dirIn(C, p0), x1 = C.at.x + Math.cos(an) * 40 * C.s, y1 = C.at.y + Math.sin(an) * 40 * C.s, W = a.W || 10;
  const arc = arcAvoid(C, p0.x, p0.y, x1, y1, W, 0);   // 打后排时从前排的头底下弯过去
  beam(C, p0.x, p0.y, x1, y1, W, a.life || 0.32, { reveal: 0.22, tailAt: 0.5, headBias: 0.35, row: rowOf(C, a), segs: 20, arc });
  if (W >= 16) beam(C, p0.x, p0.y - 6, x1, y1 - 6, W * 0.28, (a.life || 0.32) + 0.04, { reveal: 0.26, tailAt: 0.55, headBias: 0.35, row: C.rw.accent, delay: 0.02, tag: 'shape', arc });
  return 0.05;
};
/** 鞭 / 触须 / 锁链：挂点到目标一条弯曲的锥形条带（根粗梢细），抽到目标；chain = 链节（加几枚小六角框）。 */
M.whip = (C, a) => {
  const p0 = at(C, a.from || 'hand'), x1 = C.at.x, y1 = C.at.y, mx = (p0.x + x1) / 2, my = (p0.y + y1) / 2, curl = (a.curl || 1) * (C.hit % 2 ? -1 : 1);
  const nx = -(y1 - p0.y), ny = x1 - p0.x, nl = Math.hypot(nx, ny) || 1, k = 120 * curl;
  const cx = mx + (nx / nl) * k, W = (a.W || 9) * C.s, life = 0.34, cy = avoidCtrl(C, p0.x, p0.y, cx, my + (ny / nl) * k + 40, x1, y1, W);
  C.vfx.strip({ segs: 28, life, row: rowOf(C, a), flags: F.CEL3, heatOff: 0.08, es: 0.45, e1: 1.05, fo: 0.85, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: bezPath(p0.x, p0.y, cx, cy, x1, y1, { reveal: 0.32, hide0: 0.6 }), width: (t) => W * (1 - 0.65 * t) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t)), 0.5) });
  if (a.chain) for (let i = 1; i <= 3; i++) {
    const u = i / 4, iu = 1 - u, x = iu * iu * p0.x + 2 * iu * u * cx + u * u * x1, y = iu * iu * p0.y + 2 * iu * u * cy + u * u * y1;
    shp(C, 'hex', x, y, 6 * C.s, { s1: 10 * C.s, sy: 1.25, sp: 5, life: 0.28, delay: u * 0.1, row: rowOf(C, a), outline: 1.2, es: 0.5, tag: 'shape' });
  }
  return 0.1;
};
/** 坠落：从敌人一侧的高处斜落到目标（俯冲、巨鲸砸落、天降光柱），不从目标头顶直下（不压脸）。 */
M.dive = (C, a) => {
  const sd = side(C), x1 = C.at.x, y1 = C.at.y, x0 = x1 + sd * 240 * C.s, y0 = y1 - 380 * C.s, W = a.W || 16;
  beam(C, x0, y0, x1, y1, W, 0.3, { reveal: 0.42, tailAt: 0.5, headBias: 0.85, row: rowOf(C, a), segs: 18 });
  shock(C, C.atFoot.x, C.atFoot.y, 24, 130, { ground: true, life: 0.34, delay: 0.11, row: rowOf(C, a) });   // 落地一圈压扁的地面环（不用以胸口为心的速度线：会扫到脸）
  return 0.12;
};
/** 落雨：几枚形状从敌人一侧的斜上方落到目标身上（羽箭 / 冰锥 / 冥灯火 / 孢团 / 光点），每枚落点一小枚冲击星。 */
M.rain = (C, a) => {
  const sd = side(C), n = C.n(a.n || 3), cell = a.cell || 'sword', row = rowOf(C, a), sz = a.s || 16;
  for (let i = 0; i < n; i++) {
    const ox = (C.rnd() - 0.5) * 80 * C.s, oy = (C.rnd() - 0.3) * 40 * C.s, dl = i * 0.05, x1 = C.at.x + ox, y1 = C.at.y + 14 * C.s + oy;
    const x0 = x1 + sd * 150 * C.s, y0 = y1 - 300 * C.s, rot = Math.atan2(y1 - y0, x1 - x0), spin = cell.indexOf('puff') === 0 || cell === 'dot' || cell === 'glint';
    travel(C, x0, y0, x1, y1, 0.14, { delay: dl, head: { cell, s: sz, row, rot: spin ? 0 : rot, vrot: spin ? 10 : 0, outline: 1.4, core: 1 }, trail: { W: 3.5, row } });
    flash(C, x1, y1, 30, { cell: 'burstDir', rot: rot, row, life: 0.14, delay: dl + 0.14 });
  }
  return 0.14;
};
/** 突刺：从敌人一侧一道短刃光穿过目标（枪 / 喙 / 矛），尖端星芒。 */
M.thrust = (C, a) => {
  const sd = side(C), sz = a.size || 1, y = C.at.y - 4 * C.s, x1 = C.at.x - sd * 70 * sz * C.s;
  let x0 = C.at.x + sd * 190 * sz * C.s;
  for (const h of C.obst ? C.obst() : []) {   // 起点不能落在别人的脸旁（打后排时前排的头正好在刺来的方向上）：截短到它前面
    if (y < h.y - 45 * h.s - 20 || y > h.y + 35 * h.s + 20) continue;
    const e = h.x - sd * (40 * h.s + 18);
    if ((sd > 0 && h.x > C.at.x && e < x0) || (sd < 0 && h.x < C.at.x && e > x0)) x0 = e;
  }
  const W = (10 + 2 * C.ord) * sz;
  beam(C, x0, y + 10, x1, y - 6, W, 0.26, { reveal: 0.3, tailAt: 0.4, headBias: 0.85, row: rowOf(C, a), arc: arcAvoid(C, x0, y + 10, x1, y - 6, W, 0) });
  star(C, x1, y - 6, (28 + 6 * C.ord) * sz, { row: rowOf(C, a) });
  return 0.04;
};
/** 冰标 / 霜痕：一枚小刻环从敌人挂点飞进目标胸口，收成星芒（敌人的"刻印"，色系不是识别色）。 */
M.frostMark = (C, a) => {
  const p0 = at(C, a.from || 'hand'), row = rowOf(C, a);
  const my = (p0.y + C.at.y) / 2, cy = avoidCtrl(C, p0.x, p0.y, (p0.x + C.at.x) / 2, my - 60, C.at.x, C.at.y, 6);
  travel(C, p0.x, p0.y, C.at.x, C.at.y, 0.18, { delay: 0.06, bulge: my - cy, head: { cell: 'sigil', s: 22, row, vrot: 6, outline: 0.8, core: 0 }, trail: { W: 3, row } });
  star(C, C.at.x, C.at.y, 30, { delay: 0.24, row });
  return 0;
};

/* —— 冲击（目标身上） —— */
/** 冲击星：朝来向的定向冲击星 + 火花。 */
M.burst = (C, a) => {
  const sz = a.size || 1, x = C.at.x, y = C.at.y, an = dirIn(C, C.src), row = rowOf(C, a);
  flash(C, x, y, (34 + 8 * C.ord) * sz, { cell: 'burstDir', rot: an, row, life: 0.16 });
  if (sz >= 1.3) flash(C, x, y, 42 * sz, { cell: 'burst8', row, life: 0.2, delay: 0.03 });
  sparks(C, x, y, 4 + 2 * C.ord, an, 0.7, { s: 11, row });
};
/** 爪痕：几道并排的刃光斜划过胸口。 */
M.claw = (C, a) => {
  const n = a.n || 3, k = a.size || 1, x = C.at.x, y = C.at.y + 6 * C.s, row = rowOf(C, a), sd = side(C);
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 15 * C.s * k;
    beam(C, x + sd * 50 * k * C.s + o, y - 46 * k * C.s, x - sd * 42 * k * C.s + o, y + 40 * k * C.s, 6 * k, 0.22, { reveal: 0.35, tailAt: 0.45, delay: i * 0.025, row, headBias: 0.5 });
  }
  sparks(C, x, y, 3 + C.ord, Math.PI * (sd > 0 ? 1 : 0), 0.9, { s: 10, row });
};
/** 咬合：上下两道弧（颚，∩ 与 ∪）往胸口合拢 + 牙尖（弯刺）+ 合拢那一下的冲击星；最高点在胸口上方约 0.7 个颚宽，不到脸。 */
M.bite = (C, a) => {
  const sz = (a.size || 1) * C.s, x = C.at.x, y = C.at.y + 12 * C.s, r = 62 * sz, ry = 26 * Math.min(a.size || 1, 1.2) * C.s, row = rowOf(C, a);   // 大招只加宽、不加高（上颚最高约胸口上方 40 px，不进脸）
  const jaw = (up) => C.vfx.strip({ segs: 26, life: 0.24, row, flags: F.CEL3, heatOff: 0.06, es: 0.42, e1: 1.05, fo: 0.9, tag: 'core', seed: C.rnd(), fam: 'ARC',
    path: (t, age, u, out) => {
      const close = 1 - Math.pow(1 - Math.min(1, u / 0.4), 3), gap = ry * 0.45 * (1 - close) + ry * 0.15;
      const an = (up ? Math.PI : 0) + 0.35 + (Math.PI - 0.7) * t;   // 上颚取上半椭圆（sin < 0），下颚取下半
      out.x = x + Math.cos(an) * r; out.y = y + (up ? -gap : gap) + Math.sin(an) * ry; return true;
    },
    width: (t) => 9 * Math.min(sz, 1.25 * C.s) * Math.pow(Math.sin(Math.PI * t), 0.7) });
  jaw(true); jaw(false);
  for (let i = 0; i < 3; i++) {
    const fx = x + (i - 1) * r * 0.5;
    shp(C, 'thorn', fx, y - ry * 0.55, 9 * sz, { s1: 13 * sz, rot: Math.PI / 2, sp: 4, life: 0.2, delay: 0.05, row, outline: 1.2, es: 0.5, tag: 'shape' });
    shp(C, 'thorn', fx, y + ry * 0.55, 9 * sz, { s1: 13 * sz, rot: -Math.PI / 2, sp: 4, life: 0.2, delay: 0.05, row, outline: 1.2, es: 0.5, tag: 'shape' });
  }
  flash(C, x, y, 46 * (a.size || 1), { cell: 'burst8', row, life: 0.18, delay: 0.09 });
};
/** 砸地：朝下的冲击星 + 碎块上崩 + 脚下裂纹（地面层）+ 一圈压扁的地面环。 */
M.crush = (C, a) => {
  const sz = a.size || 1, x = C.at.x, y = C.at.y, f = C.atFoot, row = rowOf(C, a);
  flash(C, x, y, 48 * sz, { cell: 'burstDir', rot: Math.PI / 2, row, life: 0.16 });
  shards(C, x, y + 10, 4 + C.ord * 2, -Math.PI / 2, 1.1, { s: 12, row, sp0: 220, sp1: 460 });
  decal(C, 'crack', f.x, f.y, 120 * sz, { row, life: 0.95 });
  shock(C, f.x, f.y, 20, 90 * sz, { ground: true, life: 0.32, row });
};
/** 冰刺 / 地刺：目标脚下几根弯刺往上顶（尖朝上，最高到腰），+ 裂纹。 */
M.spike = (C, a) => {
  const f = C.atFoot, n = C.n(a.n || 5), row = rowOf(C, a), sz = (a.size || 1) * C.s;
  for (let i = 0; i < n; i++) {
    const ox = (i - (n - 1) / 2) * 24 * sz + (C.rnd() - 0.5) * 8, h = (26 + 16 * C.rnd()) * sz;
    sp(C, { cell: 'thorn', x: f.x + ox, y: f.y - 6, vy: -h * 6, k: 6, life: 0.42 + 0.08 * C.rnd(), delay: i * 0.025, s: 14 * sz, s1: 22 * sz, sp: 3, rot: -Math.PI / 2 + ox * 0.004,
      row, flags: F.CEL3, outline: 1.5, core: 0.6, e1: 1.05, es: 0.55, fo: 0.85, tag: 'shape', seed: C.rnd() });
  }
  decal(C, 'crack', f.x, f.y, 110 * (a.size || 1), { row, life: 0.9 });
};
/** 斩弧：一道大月牙刃从敌人一侧斜劈（钟摆 / 巨臂 / 尾扫），中心压在胸口以下。 */
M.arc = (C, a) => {
  const sz = a.size || 1, sd = side(C), x = C.at.x, y = C.at.y + 18 * C.s;
  KIT.slashArc(C, { cx: x, cy: y, r: 92 * sz, a0: sd > 0 ? -0.5 : Math.PI + 0.5, sw: sd > 0 ? -2.4 : 2.4, rot: sd * 0.25, sy: 0.5 * Math.min(1, 1.25 / sz), W: 14 * Math.min(sz, 1.3), life: 0.32 }, { row: rowOf(C, a) });   // 大招只加宽：纵向半径封顶（上沿不进脸）
};
/** 镜面（锚-7 拟态）：目标身前一面六角镜 + 镜里反射回来的一道斩弧（色系，不是识别色）。 */
M.mirror = (C, a) => {
  const sd = side(C), x = C.at.x + sd * 50 * C.s, y = C.at.y, row = rowOf(C, a);
  shp(C, 'hex', x, y, 34 * C.s, { s1: 62 * C.s, sy: 1.35, sp: 6, life: 0.36, row, outline: 1.8, core: 0, es: 0.5, tag: 'shape' });
  KIT.slashArc(C, { cx: C.at.x, cy: C.at.y + 14 * C.s, r: 70, a0: sd > 0 ? 2.7 : -0.4, sw: sd > 0 ? -2.3 : 2.3, rot: 0, sy: 0.5, W: 9, life: 0.28, delay: 0.08 }, { row: C.rw.accent, inner: false });
};
/** 内爆：光点从四周收进胸口 → 冲击星（吞光、吸、拉扯）。 */
M.implode = (C, a) => {
  const x = C.at.x, y = C.at.y + 6 * C.s, n = C.n(a.n || 9), row = rowOf(C, a), sz = a.size || 1;
  for (let i = 0; i < n; i++) {
    const an = C.rnd() * TAU, d = (76 + 30 * C.rnd()) * C.s * sz;
    sp(C, { cell: i % 3 ? 'dot' : 'glint', x: x + Math.cos(an) * d, y: y + Math.sin(an) * d * 0.6, vx: -Math.cos(an) * d / 0.2, vy: -Math.sin(an) * d * 0.6 / 0.2, life: 0.2, s: 6 * C.s, s1: 3 * C.s,
      row, flags: F.CEL3, outline: 1, core: 1, fo: 0.85, tag: 'spark', seed: C.rnd() });
  }
  flash(C, x, y, 44 * sz, { cell: 'burst8', row, life: 0.18, delay: 0.19 });
  shock(C, x, y, 14, 64 * sz, { life: 0.26, delay: 0.19, row });
};
/** 缠绕：胸口一圈压扁的环带收紧（夜衡束缚、千须缠、环暮盘）。 */
M.bind = (C, a) => {
  const x = C.at.x, y = C.at.y + 10 * C.s;
  ringStrip(C, x, y, 120 * (a.size || 1), 46, { sy: 0.34, life: 0.4, W: 6.5, sp: 1.8, row: rowOf(C, a) });
  flash(C, x, y, 30, { cell: 'burst8', row: rowOf(C, a), life: 0.14, delay: 0.24 });
};
/** 水花：卡通水团 + 往上溅的泪滴 + 一圈小冠环（渊 / 鲸）。 */
M.splash = (C, a) => {
  const x = C.at.x, y = C.at.y + 10 * C.s, row = rowOf(C, a);
  smoke(C, x, y, 3, { s: 22, r: 20, row, sp0: 50, sp1: 140, gy: 60, life: 0.45 });
  sparks(C, x, y + 10 * C.s, 6, -Math.PI / 2, 1.0, { s: 11, row, sp0: 180, sp1: 360, gy: 900, life: 0.36 });   // 最高约 70 px（v²/2g），不溅到脸
  shock(C, x, y + 20 * C.s, 14, 70, { life: 0.28, row, sy: 0.4 });
};
/** 交叉：两道刃光在胸口交叉（日夜交错），两个色系。 */
M.cross = (C, a) => {
  const x = C.at.x, y = C.at.y + 6 * C.s, d = 84 * (a.size || 1) * C.s;
  beam(C, x - d, y - d * 0.7, x + d, y + d * 0.7, 9, 0.3, { reveal: 0.3, row: rowOf(C, a), headBias: 0.5 });
  beam(C, x + d, y - d * 0.7, x - d, y + d * 0.7, 9, 0.3, { reveal: 0.3, delay: 0.04, row: C.rw.accent, headBias: 0.5 });
  flash(C, x, y, 50, { cell: 'burst8', row: rowOf(C, a), life: 0.2, delay: 0.08 });
};
/** 焰团：目标身上几片色系火舌往上窜（冥灯火，不是菲尔的橙黄火）。 */
M.blaze = (C, a) => {
  const x = C.at.x, y = C.at.y, row = rowOf(C, a), n = C.n(a.n || 4);
  for (let i = 0; i < n; i++) { const ox = (i - (n - 1) / 2) * 20 * C.s; shp(C, 'flame' + (i % 2), x + ox, y + 6, 13 * C.s, { s1: 24 * C.s, sp: 3, vy: -70, k: 2, life: 0.36, delay: i * 0.02, outline: 1.8, es: 0.38, row, tag: 'shape' }); }
};

/* —— 全场一次 —— */
/** 地面波：从敌人脚下扩到整个场地的环带（地面层，两道）。 */
M.wave = (C, a) => {
  const f = C.srcFoot, R1 = Math.max(500, Math.abs(f.x - 120)), row = rowOf(C, a);
  ringStrip(Object.assign({}, C, { s: 1 }), f.x, f.y, 50, R1, { ground: true, life: 0.62, sp: 2.4, row, W: 8 });
  ringStrip(Object.assign({}, C, { s: 1 }), f.x, f.y, 40, R1 * 0.7, { ground: true, life: 0.52, delay: 0.07, sp: 2.4, row: C.rw.accent, W: 6 });
};
/** 风暴：几道横向风痕从敌人一侧扫过两人的腰腿高度（不过脸）+ 羽毛。 */
M.storm = (C, a) => {
  const row = rowOf(C, a), big = a.big ? 1.4 : 1;
  for (const t of C.allyPts()) {
    for (let i = 0; i < 3; i++) {
      const y = lerp(t.y + 20 * t.s, t.fy - 30 * t.s, i / 2) + (C.rnd() - 0.5) * 10;
      let x0 = t.x + 260 * big, x1 = t.x - 200 * big;
      for (const h of C.allyPts()) {   // 后排的风痕在腰腿高度，正好是前排的脸的高度：横向范围让开别人的头部 ROI
        if (h === t || !h.hy) continue;
        if (y < h.hy - 45 * h.s - 14 || y > h.hy + 35 * h.s + 14) continue;
        if (h.x > t.x) x0 = Math.min(x0, h.x - 40 * h.s - 18); else x1 = Math.max(x1, h.x + 40 * h.s + 18);
      }
      if (x0 - x1 < 120) continue;
      beam(C, x0, y, x1, y + 8, 5 * big, 0.3, { reveal: 0.4, tailAt: 0.45, delay: i * 0.04 + C.rnd() * 0.03, row, headBias: 0.9, segs: 14 });
    }
  }
};

/* —— 余韵 —— */
/** 飘散物：羽毛（petal）/ 余烬（ember）/ 霜屑（glint）/ 孢子（dot）/ 碎石（shard）从落点往外慢慢散。 */
M.drift = (C, a) => {
  const cell = a.cell || 'ember', x = C.at.x, y = C.at.y, fall = cell === 'petal' || cell === 'glint' || cell === 'shard0';
  if (cell === 'shard0') { shards(C, x, y, a.n || 4, -Math.PI / 2, 1.2, { s: 9, row: rowOf(C, a), sp0: 120, sp1: 260, gy: 600, delay: 0.06, life: 0.5 }); return; }
  motes(C, x, y, a.n || 5, { cell, s: cell === 'petal' ? 8 : 5, r: 30, row: rowOf(C, a), sp0: 40, sp1: 130, up: fall ? 0 : 50, gy: fall ? 70 : -70, life: 0.8, vrot: cell === 'petal' || cell === 'ember' ? 6 : 0,
    outline: 0.8, core: cell === 'glint' ? 0.8 : 0, delay: 0.08, stagger: 0.12 });
};
/** 尘烟：脚下几团卡通烟（色系压暗的烟色）。 */
M.dust = (C, a) => { const f = C.atFoot; smoke(C, f.x, f.y - 16 * C.s, a.n || 3, { s: 26, r: 30, row: rowOf(C, a, R.smoke), sp0: 40, sp1: 120, ang: -Math.PI / 2, half: 1.2, life: 0.6, delay: 0.05 }); };

/** 日盘（环暮"日落"的预兆）：一轮朱红日盘在敌人身后沉下（演员之下，被身体挡住一块，读出"在它身后"）。 */
M.awakenSun = (C) => {
  const Ce = onE(C), c = C.src, s = Ce.s;
  shp(Ce, 'moon', c.x, c.y - 60 * s, 70 * s, { s1: 150 * s, sp: 4, vy: 60, k: 1.5, life: 0.8, row: R.foeSun, flags: F.CEL3 | F.DETDARK, outline: 3, layer: 'under', es: 0.55, tag: 'shape' });
};

/** 母题分组（规范表格、音效、单测用）。 */
export const FOE_PHASE = Object.freeze({
  charge: 'tell', lock: 'tell', sigil: 'tell', awakenSun: 'tell', rise: 'tell', gust: 'tell', glare: 'tell', coil: 'tell', rings: 'any',
  guard: 'self', empower: 'self', summon: 'self', regrow: 'self', awaken: 'self', veil: 'self', spores: 'self',
  bolt: 'shot', beam: 'shot', whip: 'shot', dive: 'shot', rain: 'shot', thrust: 'shot', frostMark: 'shot',
  burst: 'hit', claw: 'hit', bite: 'hit', crush: 'hit', spike: 'hit', arc: 'hit', mirror: 'hit', implode: 'hit', bind: 'hit', splash: 'hit', cross: 'hit', blaze: 'hit',
  wave: 'aoe', storm: 'aoe', drift: 'after', dust: 'after',
});

/* ───────── 配方表 ─────────
 * 键 = core 敌人 key（亚种 / 强化亚种按 base 认）；fam = 主色系，acc = 点缀色系；moves = 招式 id → 配方。
 * 招式写全（第一、二、三幕全部精英 / 首领 + 部件 + 首领阶段二的星位盘招）；没写的招式按招式类型退回 fallback。 */
const FX = {
  /* —— 第一幕 —— */
  sentinel: { fam: 'warn', acc: 'void', moves: {
    sweep: 'tell: charge(part=head) | shot: beam(from=head,W=9) | hit: burst | after: drift(cell=glint,n=3)',
    lock: 'tell: lock(long=1) | self: guard | shot: bolt(from=head,cell=bullet,s=12) | hit: burst',
    cannon: 'tell: charge(part=chest,big=1)+lock(long=1) | shot: beam(from=chest,W=22) | hit: burst(size=1.4)+rings(on=hit,n=1) | after: dust | p: ult=1',
    pulse: 'tell: charge(part=head) | shot: bolt(from=head,cell=glint,s=16) | hit: rings(on=hit,n=2)+burst',
    overload: 'self: empower+rings(part=chest,n=2)',
  } },
  drone: { fam: 'warn', acc: 'void', moves: {
    calib: 'self: guard', repair: 'self: guard(big=1)',
    overbeam: 'tell: charge(part=chest) | shot: beam(from=chest,W=8) | hit: burst',
    beam: 'shot: beam(from=chest,W=6) | hit: burst',
  } },
  behemoth: { fam: 'earth', acc: 'void', moves: {
    stomp: 'tell: rise(part=foot,cell=shard0) | aoe: wave | hit: crush(size=0.8) | after: dust',
    throw: 'tell: regrow(part=head,n=4) | shot: bolt(from=head,cell=shard0,s=26,arc=140,slow=1,speed=2200) | hit: crush+burst | after: drift(cell=shard0)',
    regrow: 'self: regrow(part=head)+guard',
    crush: 'tell: gust(part=hit,big=1) | hit: crush(size=1.3)+burst(size=1.2) | after: dust',
  } },
  rock: { fam: 'earth', acc: 'void', moves: {} },
  hunter: { fam: 'wind', acc: 'void', moves: {
    mark: 'tell: lock(long=1)+gust(part=tip) | self: guard',
    pierce: 'tell: charge(part=tip,cell=glint)+gust(part=tip,big=1) | shot: bolt(from=tip,cell=sword,s=26,W=6) | hit: burst(size=1.3) | after: drift(cell=petal) | p: ult=1',
    volley: 'tell: gust(part=tip) | shot: rain(cell=sword,n=3,s=18) | hit: burst | after: drift(cell=petal,n=3)',
  } },
  hawk: { fam: 'wind', acc: 'void', moves: {
    peck: 'shot: thrust(size=0.7) | hit: claw(n=2,size=0.8) | after: drift(cell=petal,n=2)',
  } },
  ise: { fam: 'void', acc: 'frost', moves: {
    prism: 'tell: charge(part=chest,cell=glint) | shot: beam(from=chest,W=10) | hit: burst | after: drift(cell=glint)',
    arms: 'tell: gust(part=hand,big=1) | hit: arc(size=1.3)+burst | after: drift(cell=shard0)',
    shield: 'self: guard(big=1) | hit: crush(size=0.9)',
    beam: 'tell: charge(part=chest,big=1)+sigil(big=1) | shot: beam(from=chest,W=24) | hit: burst(size=1.5) | after: drift(cell=glint,n=6)+dust | p: ult=1',
    awaken: 'self: awaken',
    stream: 'shot: bolt(from=hand,cell=glint,s=16,W=4) | hit: burst(size=0.8)',
    pull: 'tell: sigil(part=chest) | hit: implode+burst',
    collapse: 'self: guard+empower | hit: implode(size=0.8)+crush(size=0.8)',
    gate: 'tell: sigil(big=1)+charge(part=chest) | aoe: wave | shot: beam(from=chest,W=12) | hit: burst(size=1.2) | p: ult=1',
  } },
  skywing: { fam: 'wind', acc: 'void', moves: {
    gust: 'tell: gust(part=chest,big=1) | aoe: storm | hit: burst(size=0.8) | after: drift(cell=petal,n=4)',
    peck: 'tell: charge(part=hand,cell=glint) | shot: thrust(size=1.1) | hit: burst(size=1.2) | after: drift(cell=petal,n=3)',
    whirl: 'self: coil(part=chest)+guard | hit: claw(n=2)',
    dive: 'tell: rise(part=chest,cell=petal,n=8) | shot: dive(W=18) | hit: crush(size=1.4)+burst(size=1.3) | after: drift(cell=petal,n=8) | p: ult=1',
    awaken: 'self: awaken',
    storm: 'tell: gust(part=chest,big=1)+sigil | aoe: storm(big=1) | hit: claw(n=2)+burst | after: drift(cell=petal,n=5) | p: ult=1',
    tear: 'hit: claw(n=3)', claw: 'tell: gust(part=hand) | hit: claw(n=4,size=1.3)+burst',
    circle: 'self: coil(part=chest)+empower | hit: claw(n=2)',
  } },
  sporeQueen: { fam: 'spore', acc: 'void', moves: {
    rain: 'tell: spores(part=hand) | shot: rain(cell=puff0,n=3,s=14) | hit: burst(size=0.8) | after: drift(cell=dot,n=5)',
    whip: 'shot: whip(from=hand,W=10) | hit: burst | after: drift(cell=dot)',
    grow: 'self: spores(part=hand)+guard',
    bloom: 'tell: charge(part=hand,cell=blast) | hit: implode(n=6)+burst(size=1.3) | after: drift(cell=dot,n=6)',
    awaken: 'self: awaken+spores(part=hand)',
    tide: 'tell: spores(part=hand) | aoe: wave | hit: splash+burst | after: drift(cell=dot) | p: ult=1',
    tangle: 'shot: whip(from=hand,W=7,curl=1.4) | hit: bind(size=0.8)',
    mat: 'self: guard+empower | hit: splash',
    devour: 'tell: charge(part=hand,cell=blast) | hit: bite+burst | after: drift(cell=dot)',
  } },
  sporePod: { fam: 'spore', acc: 'void', moves: {} },

  /* —— 第二幕 —— */
  dawnHerald: { fam: 'flame', acc: 'sun', moves: {
    summon: 'self: summon+guard',
    chain: 'tell: charge(part=hand,cell=glint) | shot: whip(from=hand,chain=1) | hit: burst',
    dawn: 'tell: glare(part=hand,row=sun)+rise(part=hand,cell=ember,n=8) | shot: beam(from=hand,W=20,row=sun) | hit: burst(size=1.4)+blaze | after: drift(cell=ember,n=6) | p: ult=1',
    rain: 'tell: rise(part=hand,cell=ember) | shot: rain(cell=flame0,n=3,s=14) | hit: blaze(n=2) | after: drift(cell=ember)',
  } },
  heraldLantern: { fam: 'flame', acc: 'sun', moves: {
    flame: 'shot: bolt(from=chest,cell=flame0,s=16) | hit: blaze(n=2)+burst(size=0.8)',
  } },
  bellTower: { fam: 'void', acc: 'smoke', moves: {
    pendulum: 'tell: gust(part=chest,big=1) | hit: arc(size=1.5)+burst | after: drift(cell=glint,n=3)',
    hammer: 'hit: crush(size=0.8)+rings(on=hit,n=1)',
    tune: 'self: guard+rings(part=head,n=2) | hit: rings(on=hit,n=2)',
    ring: 'tell: rings(part=head,n=3) | aoe: wave | hit: rings(on=hit,n=2)+burst | p: ult=1',
  } },
  haulGolem: { fam: 'earth', acc: 'warn', moves: {
    haul: 'tell: gust(part=hand) | shot: whip(from=hand,chain=1,W=8) | hit: crush | after: dust',
    cable: 'shot: whip(from=hand,W=5,curl=0.6) | hit: burst(size=0.8)',
    tighten: 'self: coil(part=hand)+guard',
    crash: 'tell: rise(part=foot,cell=shard0)+gust(part=hand,big=1) | hit: crush(size=1.5)+burst(size=1.3) | after: dust+drift(cell=shard0) | p: ult=1',
  } },
  hengSun: { fam: 'sun', acc: 'void', moves: {
    glare: 'tell: glare(part=hand) | shot: beam(from=hand,W=12) | hit: burst | after: drift(cell=glint,n=3)',
    aegis: 'self: guard | hit: rings(on=hit,n=1)+burst(size=0.8)',
    sear: 'tell: glare(part=hand) | shot: beam(from=hand,W=7,life=0.26) | hit: blaze(n=2)',
    cross: 'tell: glare(part=hand)+sigil | hit: cross+burst(size=1.3) | after: drift(cell=glint) | p: ult=1',
  } },
  hengMoon: { fam: 'void', acc: 'sun', moves: {
    bind: 'tell: sigil(part=hand) | hit: bind+burst(size=0.8)',
    blade: 'hit: arc+burst(size=0.8)',
    veil: 'self: veil+guard',
    join: 'self: sigil(part=chest,big=1)+rings(part=chest,n=2)',
  } },
  hengUnion: { fam: 'sun', acc: 'void', moves: {
    awaken: 'self: awaken',
    topple: 'tell: sigil(big=1)+glare(part=hand) | aoe: wave | hit: crush+burst | p: ult=1',
    judge: 'tell: glare(part=hand)+charge(part=chest) | shot: dive(W=16) | hit: crush(size=1.3)+cross | p: ult=1',
    chain: 'shot: whip(from=hand,chain=1) | hit: burst',
    settle: 'self: guard+empower | hit: crush(size=0.8)',
  } },
  huanmu: { fam: 'sun', acc: 'void', moves: {
    dayBite: 'tell: glare(part=hand) | hit: bite+burst | after: drift(cell=glint,n=3)',
    nightCoil: 'tell: sigil(part=hand,row=void) | hit: bind(row=void)+burst(size=0.8,row=void)',
    scales: 'self: guard | shot: bolt(from=chest,cell=shard1,s=16) | hit: burst(size=0.8)',
    sunset: 'tell: awakenSun+glare(part=hand) | shot: beam(from=hand,W=22) | hit: burst(size=1.5) | after: drift(cell=glint,n=6) | p: ult=1',
    awaken: 'self: awaken',
    erode: 'tell: coil(part=chest,big=1,row=void) | aoe: wave(row=void) | hit: bind(row=void)+burst | p: ult=1',
    twinBite: 'hit: bite(size=0.85)', shed: 'self: guard+empower+regrow(part=chest,n=5)',
    ouro: 'tell: coil(part=chest,big=1) | hit: bite(size=1.35)+burst(size=1.2) | after: drift(cell=glint)',
  } },
  qiandeng: { fam: 'flame', acc: 'sun', moves: {
    fist: 'tell: charge(part=hand,cell=flame0) | hit: crush+blaze(n=2) | after: drift(cell=ember)',
    rain: 'tell: rise(part=head,cell=ember,n=8) | shot: rain(cell=flame0,n=2,s=14) | hit: blaze(n=2) | after: drift(cell=ember,n=3)',
    kindle: 'self: guard+empower+rise(part=head,cell=ember)',
    bright: 'tell: glare(part=head) | shot: beam(from=head,W=12) | hit: burst | after: drift(cell=ember)',
    awaken: 'self: awaken+rise(part=chest,cell=ember,n=10)',
    tide: 'tell: rise(part=hand,cell=ember) | aoe: wave | hit: blaze+burst | after: drift(cell=ember) | p: ult=1',
    coreStab: 'shot: bolt(from=hand,cell=flame1,s=18) | hit: burst',
    pyre: 'self: guard+empower | hit: blaze(n=3)',
    blaze: 'tell: charge(part=hand,cell=heart,big=1) | shot: beam(from=hand,W=20) | hit: burst(size=1.4)+blaze | after: drift(cell=ember,n=6)+dust | p: ult=1',
  } },

  /* —— 第三幕 —— */
  jian: { fam: 'frost', acc: 'void', moves: {
    glacier: 'tell: sigil(part=hand) | hit: spike(n=5)+burst | after: drift(cell=glint)',
    frostRing: 'tell: rise(part=hand,cell=glint) | aoe: wave | hit: spike(n=3,size=0.8) | after: drift(cell=glint,n=3)',
    reforge: 'self: regrow(part=chest)+guard | shot: bolt(from=hand,cell=shard1,s=16) | hit: burst(size=0.8)',
    abyssCold: 'tell: charge(part=chest,big=1)+sigil(big=1) | shot: beam(from=chest,W=24) | hit: spike(n=4)+burst(size=1.5) | after: drift(cell=glint,n=6)+dust | p: ult=1',
    awaken: 'self: awaken',
    abyssTide: 'tell: sigil(big=1) | aoe: wave | hit: spike(n=3)+burst | p: ult=1',
    lureChain: 'shot: whip(from=hand,chain=1) | hit: burst',
    silence: 'self: guard+empower | hit: rings(on=hit,n=1)+burst(size=0.8)',
    devourLight: 'tell: charge(part=chest,cell=blast) | hit: implode(size=1.2)+burst(size=1.3) | after: drift(cell=glint)',
  } },
  iceArmor: { fam: 'frost', acc: 'void', moves: {} },
  qianxu: { fam: 'abyss', acc: 'void', moves: {
    tangle: 'tell: gust(part=hand) | shot: whip(from=hand,W=11,curl=1.3) | hit: bind+burst(size=0.8) | after: drift(cell=dot)',
    surge: 'aoe: wave | hit: splash+burst',
    reel: 'self: guard | tell: lock',
    lash: 'shot: whip(from=hand,W=8) | hit: burst(size=0.8)',
    devour: 'tell: charge(part=hand,cell=blast,big=1)+lock(long=1) | hit: bite(size=1.6)+burst(size=1.5) | after: drift(cell=dot,n=6)+dust | p: ult=1',
    awaken: 'self: awaken',
    tideBlast: 'tell: rise(part=hand,cell=dot) | aoe: wave | hit: splash+burst | p: ult=1',
    suck: 'hit: implode(size=0.8)', closeThroat: 'self: guard+empower | hit: bite(size=0.8)',
    dragIn: 'tell: lock | shot: whip(from=hand,W=12,curl=1.5) | hit: bite(size=1.3)+burst | p: ult=1',
  } },
  hawk3: { fam: 'frost', acc: 'wind', moves: {
    frostBlade: 'tell: charge(part=hand,cell=glint) | shot: thrust+frostMark(from=hand) | hit: burst | after: drift(cell=glint)',
    iceShield: 'self: guard(big=1) | shot: rain(cell=sword,n=2,s=14) | hit: burst(size=0.7)',
    polarNight: 'tell: sigil(big=1)+rise(part=hand,cell=glint,n=8) | shot: rain(cell=sword,n=5,s=20) | hit: burst(size=1.5)+spike(n=3) | after: drift(cell=glint,n=6) | p: ult=1',
    awaken: 'self: awaken',
    coldWave: 'aoe: wave | hit: spike(n=3)+burst | after: drift(cell=glint) | p: ult=1',
    spearDance: 'shot: thrust | hit: burst', iceCrown: 'self: guard+empower | hit: burst(size=0.8)',
    forsake: 'tell: charge(part=hand,cell=glint,big=1) | shot: thrust(size=1.4) | hit: burst(size=1.3) | after: drift(cell=glint)',
  } },
  snowfang: { fam: 'frost', acc: 'wind', moves: {
    bite: 'hit: bite(size=0.75)', burst: 'tell: charge(part=hand,cell=glint) | hit: implode(size=0.9,n=7)+burst', howl: 'self: rings(part=hand,n=3)+empower',
  } },
  songWhale: { fam: 'abyss', acc: 'frost', moves: {
    song: 'tell: rings(part=head,n=3) | aoe: wave | hit: rings(on=hit,n=2)',
    dive: 'self: veil+guard(big=1)',
    fall: 'tell: rise(part=foot,cell=puff0,n=6) | shot: dive(W=24) | hit: crush(size=1.5)+splash | after: dust | p: ult=1',
    tail: 'tell: gust(part=chest,big=1) | hit: arc(size=1.5)+splash',
  } },
  anchor7: { fam: 'warn', acc: 'void', moves: {
    suppress: 'tell: lock(long=1)+charge(part=chest) | shot: beam(from=chest,W=14) | hit: burst(size=1.2)+rings(on=hit,n=1) | p: ult=1',
    mimicA: 'tell: sigil(part=chest) | hit: mirror+burst(size=0.8)', mimicB: 'tell: sigil(part=chest) | hit: mirror+burst(size=0.8)',
    array: 'self: guard | shot: beam(from=chest,W=6) | hit: burst(size=0.8)',
  } },
  abyssVeil: { fam: 'void', acc: 'abyss', moves: {
    spear: 'tell: charge(part=chest) | shot: bolt(from=chest,cell=sword,s=24) | hit: burst(size=1.1)',
    rain: 'shot: rain(cell=dot,n=4,s=8) | hit: burst(size=0.6)',
    snare: 'hit: bind+burst(size=0.8)', gather: 'self: guard+regrow(part=chest,cell=shard) | hit: implode(size=0.8)', thorn: 'hit: spike(n=3)+burst',
  } },

  /* —— 第四幕（终幕 · 织星者核心；终幕岗还在落地，招式按 2026-11-21 的数据先做，之后和终幕岗对一次）——
   * 织机守卫的"回响"招用被回响的第一幕首领的色系（伊瑟 = 虚空紫、苍翼 = 靛蓝、孢冠 = 品红），本体的织机招用虚空紫经线；"断经" = 交叉刃光（线被剪断）。 */
  loomGuard: { fam: 'void', acc: 'frost', moves: {
    warpSweep: 'tell: gust(part=hand) | aoe: storm | hit: burst(size=0.8)',
    shuttle: 'tell: charge(part=hand,cell=glint) | shot: bolt(from=hand,cell=sword,s=22,W=4) | hit: burst(size=1.1)',
    echoIse: 'tell: charge(part=chest,cell=glint) | self: guard(big=1) | shot: beam(from=chest,W=9) | hit: burst',
    snapIse: 'tell: charge(part=chest,big=1)+sigil(big=1) | shot: beam(from=chest,W=22) | hit: cross+burst(size=1.5) | after: drift(cell=glint,n=5) | p: ult=1',
    warpSweepWing: 'tell: gust(part=chest,big=1,row=wind) | aoe: storm(row=wind) | hit: burst(size=0.8,row=wind) | after: drift(cell=petal,row=wind,n=3)',
    echoWing: 'self: coil(part=chest,row=wind)+guard(row=wind) | hit: claw(n=2,row=wind)',
    snapWing: 'tell: rise(part=chest,cell=petal,row=wind,n=8) | shot: dive(W=18,row=wind) | hit: crush(size=1.4,row=wind)+cross | after: drift(cell=petal,row=wind,n=6) | p: ult=1',
    echoSpore: 'self: spores(part=hand,row=spore)+guard(row=spore)',
    snapSpore: 'tell: charge(part=hand,cell=blast,row=spore) | shot: whip(from=hand,W=10,row=spore) | hit: bite(row=spore)+cross | after: drift(cell=dot,row=spore) | p: ult=1',
    awaken: 'self: awaken',
    weaveTide: 'tell: sigil(big=1) | aoe: wave | hit: bind+burst | p: ult=1',
    twinShuttle: 'shot: bolt(from=hand,cell=sword,s=18,W=4) | hit: burst(size=0.8)',
    reelWarp: 'self: coil(part=hand)+guard+empower | shot: whip(from=hand,W=6,curl=0.5) | hit: bind(size=0.8)',
    weaveFate: 'tell: charge(part=chest,big=1) | shot: whip(from=hand,W=9,chain=1) | hit: cross(size=1.2)+burst(size=1.3) | after: drift(cell=glint)',
  } },
  starTide: { fam: 'abyss', acc: 'frost', moves: {
    tideBlade: 'self: guard | hit: arc+splash',
    waveSlam: 'tell: rise(part=chest,cell=puff0) | aoe: wave | hit: splash+burst(size=0.8)',
    undertow: 'shot: whip(from=hand,W=8,curl=1.3) | hit: bind(size=0.8)',
    swallow: 'tell: charge(part=hand,cell=blast,big=1)+coil(part=chest,big=1) | hit: bite(size=1.5)+splash+burst(size=1.4) | after: drift(cell=dot,n=6)+dust | p: ult=1',
    awaken: 'self: awaken+veil',
    greatTide: 'tell: rise(part=chest,cell=puff0,n=8) | aoe: wave | hit: splash+burst | after: drift(cell=dot) | p: ult=1',
    whirlpool: 'tell: coil(part=chest) | hit: bind+splash',
    ebbGuard: 'self: veil+guard+empower | hit: splash',
    tsunami: 'tell: gust(part=chest,big=1) | shot: dive(W=20) | hit: crush(size=1.3)+splash | after: dust',
  } },
  shuttleLord: { fam: 'warn', acc: 'void', moves: {
    warpLine: 'tell: lock+charge(part=hand,cell=glint) | shot: beam(from=hand,W=10) | hit: burst',
    weftLine: 'tell: gust(part=hand) | aoe: storm | hit: burst(size=0.8)',
    shuttlePierce: 'shot: bolt(from=hand,cell=sword,s=20,W=4) | hit: burst(size=0.8)',
    breakLine: 'tell: lock(long=1)+charge(part=hand,big=1) | shot: thrust(size=1.4) | hit: cross(size=1.2)+burst(size=1.4) | p: ult=1',
    nod: 'self: guard+sigil(part=head)',
    awaken: 'self: awaken',
    weaveNet: 'tell: sigil(big=1) | aoe: wave | hit: bind+burst | p: ult=1',
    twinShuttle: 'shot: bolt(from=hand,cell=sword,s=18,W=4) | hit: burst(size=0.8)',
    setWeave: 'self: guard+empower | hit: bind(size=0.8)',
    finalExam: 'tell: lock+sigil(part=head) | shot: beam(from=hand,W=14) | hit: cross+burst(size=1.2)',
  } },
  warpLoom: { fam: 'void', acc: 'sun', moves: {
    warpSweep: 'tell: gust(part=hand,big=1) | aoe: storm(big=1) | hit: burst(size=0.9)',
    shuttleRun: 'shot: bolt(from=hand,cell=sword,s=20,W=5,arc=60) | hit: burst(size=0.8)',
    fixWarp: 'self: guard(big=1)+sigil | shot: rain(cell=sword,n=3,s=16) | hit: burst(size=0.8)',
    snapWarp: 'tell: charge(part=chest,big=1)+sigil(big=1) | shot: rain(cell=sword,n=5,s=22) | hit: cross(size=1.3)+burst(size=1.5) | after: drift(cell=glint,n=6) | p: ult=1',
  } },
  vegaWeft: { fam: 'frost', acc: 'void', moves: {
    awaken: 'self: awaken',
    starSword: 'tell: glare(part=hand) | hit: arc(size=1.3)+burst | after: drift(cell=glint)',
    orrery: 'tell: sigil(part=chest,big=1) | shot: rain(cell=glint,n=3,s=14) | hit: burst(size=0.8)',
    memory: 'tell: sigil(part=chest,big=1) | self: guard+rings(part=chest,n=2)',
    homeSlash: 'tell: glare(part=hand)+gust(part=hand,big=1) | hit: arc(size=1.6)+cross+burst(size=1.4) | after: drift(cell=glint,n=6) | p: ult=1',
  } },
  loomHeart: { fam: 'void', acc: 'frost', moves: {
    awaken: 'self: awaken',
    converge: 'tell: sigil(big=1)+charge(part=chest,big=1) | aoe: wave | hit: implode+burst | p: ult=1',
    weaveFate: 'tell: charge(part=chest) | shot: whip(from=hand,W=10,chain=1) | hit: cross(size=1.3)+burst(size=1.3) | after: drift(cell=glint)',
    unravel: 'self: guard(big=1)+empower+regrow(part=chest,cell=shard)',
    starFlood: 'shot: rain(cell=glint,n=3,s=14) | hit: burst(size=0.8)+splash',
  } },
};
export const ENEMY_FX = Object.freeze(FX);
export const ENEMY_FX_KEYS = Object.freeze(Object.keys(FX));
const PHASES = ['tell', 'self', 'aoe', 'shot', 'hit', 'after'];

/** 配方字符串 → { tell, self, aoe, shot, hit, after, p }。 */
export function parseFoe(str) {
  const out = { p: {} };
  for (const k of PHASES) out[k] = [];
  if (!str) return out;
  for (const seg of String(str).split('|')) {
    const i = seg.indexOf(':');
    if (i < 0) continue;
    const key = seg.slice(0, i).trim(), val = seg.slice(i + 1).trim();
    if (!val) continue;
    if (key === 'p') { for (const kv of val.split(',')) { const [k, v] = kv.split('='); out.p[k.trim()] = isNaN(+v) ? v.trim() : +v; } continue; }
    if (PHASES.indexOf(key) < 0) throw new Error('敌人配方阶段写错：' + key + '（' + str + '）');
    out[key] = out[key].concat(val.split('+').map(parseMotif));
  }
  return out;
}
/** 没写的招式按招式数据推：攻击 = 冲击星（横扫多一道地面波），格挡 = 护甲，增益 = 蓄势，特殊 = 苏醒 / 刻环。 */
export function fallbackFoe(move, kind) {
  const m = move || {};
  if (kind === 'special' || (!m.dmg && m.kind === 'special')) return 'self: sigil(big=1)+rings(part=chest,n=2)';
  if (m.dmg > 0) return (m.target === 'all' ? 'aoe: wave | ' : '') + 'tell: charge(part=hand) | hit: burst' + ((m.dmg | 0) >= 20 ? '(size=1.3) | p: ult=1' : '') + (m.block ? ' | self: guard' : '');
  if (m.block) return 'self: guard';
  return 'self: empower';
}
/** 预算档：首领 / 精英 = 罕见档，大招 = 稀有档；部件 = 普通档。 */
export function foeTier(def, rec) { if (rec.p.ult) return 'rare'; return def && (def.boss || def.elite) ? 'uncommon' : 'common'; }

const CACHE = new Map();
/**
 * 某只敌人某个招式的配方（没有登记的敌人 → null，播放器走通用敌人受击）。
 * @param {string} key  core 敌人 key；亚种 / 强化亚种（带 base）按 base 认
 * @param {string} move 招式 id
 * @param {object} enemies  core ENEMIES 表（查 base、招式数据）
 */
export function foeRecipe(key, move, enemies) {
  if (!key) return null;
  const ck = key + '|' + move;
  if (CACHE.has(ck)) return CACHE.get(ck);
  const def = enemies && enemies[key];
  const base = FX[key] ? key : def && def.base && FX[def.base] ? def.base : null;
  if (!base) { CACHE.set(ck, null); return null; }
  const ent = FX[base], spec = ent.moves[move];
  const mv = def && def.moves ? def.moves[move] : null;
  const r = parseFoe(spec != null ? spec : fallbackFoe(mv, mv && mv.kind));
  const out = Object.freeze(Object.assign(r, { key: base, move, fam: ent.fam, acc: ent.acc, has: spec != null, spec: spec != null ? spec : null, tier: foeTier(def || (enemies && enemies[base]), r) }));
  CACHE.set(ck, out);
  return out;
}
