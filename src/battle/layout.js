/* 战斗界面布局数据（1600×900 设计坐标）——游戏里全部坐标的唯一来源。
 * 来源：D:\workspace\html\doc\twin-spire\ui\战斗界面骨架_v1\layout.js（2026-11-20，UI / 关卡美术架构）。
 * 本份是游戏自己的副本，按《战斗原型契约_v1》适配：
 *   1. 改成 ES 模块导出；整份深冻结，任何模块不得改写（要改坐标找架构，改这里）。
 *   2. 去掉 PCOL / PNAME：颜色只在 src/ui/tokens.css（--c-p1 / --c-p2），角色名只在 src/core。
 *   3. 去掉 IMG（真图验收只在骨架里做）；生图入库后再按骨架 §6.5 加回。
 *   4. 布局按制作人 2026-11-20 决定用 A（经典对阵）；B 保留作参考，原型不实现。
 *   5. 新增"原型新增"标注的 HUD 位置（热座切换、横幅、星魂之助、唤醒、牌堆查看、卡牌详情）与单位条 / 星痕牌偏移常量。
 * 约定：所有站位用"脚底锚点"(x, y)；人物 / 敌人框 = 脚底向上 h·s、左右各 w·s/2。
 * 视图模块只从 vm.scene（控制器用 scene() 算好的）取站位；不要自己调用 scene() 另算一份。
 */

export const W = 1600, H = 900;

/** 当前布局方案（制作人 2026-11-20 定 A）。 */
export const PLAN = 'A';

/* Q 版小人（约三头身）标准框。figH = 实际身高（头顶到脚底），框四周留出武器 / 发梢余量。
 * chestDy：脚底到胸口受击点；headDy：脚底到头顶意图锚点（头顶上方 ~12px）。 */
export const CHIBI = { w: 160, h: 220, figH: 210, headD: 72, chestDy: 118, headDy: 232, hpW: 150 };

/* 敌人体型分级（s = 1 时的尺寸）。cap = 该槽位允许的最大体型。原型只用 S / M（第一幕普通怪）。 */
export const ECLS = {
  S: { name: '小型', w: 120, h: 130, figH: 120, chestDy: 70, headDy: 142, hpW: 96 },
  M: { name: '中型', w: 180, h: 220, figH: 200, chestDy: 112, headDy: 232, hpW: 140 },
  L: { name: '大型', w: 260, h: 300, figH: 280, chestDy: 160, headDy: 312, hpW: 190 },
  B: { name: '首领', w: 420, h: 470, figH: 450, chestDy: 250, headDy: 486, hpW: 320 },
};

/* 伏星位：每人身前（朝敌一侧）两张立在小腿高度的小牌。dx 按朝向取正负。
 * 伏星位数 = dx 的长度 = 2，必须与 core 的 RULES.trapSlots 相等（数值框架"每人 2 个"）；要改位数先改这里的坐标。 */
export const TRAP = { w: 34, h: 46, dx: [78, 118], dy: -26 };

/* 单位身上的条（原型新增，取自骨架 index.html 的 playerHud / enemyHud 实算值）：相对脚底锚点。
 * 血条：x = foot.x − hpW/2，y = foot.y + hpDy；格挡圆标在血条左侧；状态行在血条下方。 */
export const UNIT = { hpDy: 8, hpH: 16, blkSize: 22, blkDx: -26, blkDy: 4, stDy: 26, stH: 20, soulLift: 24 };   // hpH 14 → 16、stH 16 → 20：血条数字 15px、被动小标 16.5px（1280×720 下 12 / 13.2px）放得下

/* 星痕层数牌：贴在胸口受击点（首领下移 40，避开核心）。 */
export const MARKS = { w: 64, h: 20, bossDy: 40 };

/* HUD（两方案共用；与站位无关的部分）。 */
/** 触屏预留（UI 动效统一 · 规范 §9.4）：坐标只在本文件里、按"布局档"取值。现在只有 'desktop'；将来手机横屏加 'compact'，
 *  组件只读 HUD.x 这类具名常量，不在组件里写死坐标。HIT_MIN = 可点区域下限（设计坐标），视觉小于它的按钮用透明命中区外扩。 */
export const PROFILE = 'desktop';
export const HIT_MIN = 64;

export const HUD = {
  topbar:   { x: 0, y: 0, w: 1600, h: 48 },
  floor:    { x: 24, y: 8, w: 640, h: 32 },      // 遭遇名（视觉系统 v2：顶栏去掉后左上整段都是眉题位，贴 24、宽到回合数之前，不再省略号截断）
  relics:   { x: 244, y: 8, w: 440, h: 32 },     // 原型不做
  round:    { x: 700, y: 4, w: 200, h: 56 },     // v2：宋体回合数 24 + 一行状态（顶栏已去掉，高 36 → 56）
  potions:  { x: 916, y: 8, w: 150, h: 32 },     // 原型不做
  gold:     { x: 1074, y: 8, w: 110, h: 32 },    // 原型不做
  sysbtn:   { x: 1392, y: 8, w: 192, h: 32 },    // 原型：重开 / 下一场
  energy:   { cx: 80, cy: 735, r: 56 },          // UI 视觉系统 v2：左列统一贴 24 安全边（盒 x = cx − r = 24；原 cx 150）
  draw:     { x: 24, y: 806, w: 80, h: 80 },
  reveal:   { x: 112, y: 846, w: 96, h: 36 },
  hand:     { x: 270, y: 676, w: 1060, h: 224 },
  card:     { w: 168, h: 236 },
  hover:    { x: 600, y: 540, w: 218, h: 308 },   // 悬停 / 选中放大 1.3×（瞬时；拖向目标时缩回，只留箭头）
  ready:    { x: 1396, y: 676, w: 180, h: 30 },
  endTurn:  { x: 1396, y: 712, w: 180, h: 60 },
  exhaust:  { x: 1408, y: 806, w: 80, h: 80 },   // 消耗堆：和抽牌堆 / 弃牌堆同尺寸、带字（局内查看岗 2026-11-21，制作人 #18；原 48×40 小图标没有字，看不出能点）
  discard:  { x: 1496, y: 806, w: 80, h: 80 },
  // 搭档面板 + 亮牌展示条：贴在搭档所在一侧的顶部，展示条朝屏幕内侧展开（A 布局里搭档永远在左）
  partnerL: { x: 24, y: 58, w: 300, h: 92 },     // v2：左列贴 24（原 16）
  revealL:  { x: 324, y: 58, w: 316, h: 92 },
  partnerR: { x: 1276, y: 58, w: 300, h: 92 },   // v2：右列以 1576 为右边线
  revealR:  { x: 960, y: 58, w: 316, h: 92 },
  miniCard: { w: 56, h: 64, step: 58 },          // 普通五张分开展示，更多牌按条宽收拢
  prepCard: { w: 66, h: 92, gap: 4 },            // 搭档"预备中"的牌：浮在搭档头顶（底边 = 头顶锚点 − gap）
  intent:   { w: 104, h: 40, bossW: 160, gap: 2 },
  // —— 原型新增 ——
  sheath:   { x: 138, y: 672, w: 128, h: 168 },   // 凛 · 霜剑鞘（左 66px 剑鞘本体 + 右 64px 织星白瓷/靛釉冰晶翼牌）
  switch:   { x: 24, y: 624, w: 236, h: 46 },    // 热座：当前操作角色切换（两枚页签，Tab 键）；联机时隐藏（h 38 → 46：两行字 ≥ 16.5px）
  switchToast: { x: 590, y: 592, w: 290, h: 34 }, // 热座切换提示位于中央手牌上沿之上
  banner:   { x: 500, y: 128, w: 600, h: 80 },   // 回合横幅 / 胜负横幅：放天空带（UI 动效统一 2026-11-21：原 y 236 压住前排大型敌人的意图牌 250–290，诊断 #9）
  soulTitle:{ x: 470, y: 694, w: 660, h: 26 },   // 本机星魂：手牌区上方的标题（星魂没有手牌，手牌区空着）
  soulOpt:  { x: 470, y: 726, w: 212, h: 56, step: 224 },   // 星魂之助三选一
  revive:   { dx: -80, dy: 6, w: 160, h: 30 },   // 唤醒按钮：相对倒地搭档的脚底锚点（槽位脚底，不含星魂上浮 24）；代替其血条
  pileView: { x: 160, y: 70, w: 1280, h: 600, cols: 6, rows: 2 },   // 牌堆查看（分页，不滚动）
  detail:   { x: 520, y: 150, w: 302, h: 425, tipX: 842, tipW: 300 }, // 卡牌详情（1.8×）+ 右侧关键词说明列
  tip:      { maxW: 300, gap: 10 },              // 关键词说明浮窗
  cancel:   { x: 24, y: 562, w: 96, h: 52 },    // "取消"屏幕按钮（= Esc；选中牌 / 瞄准 / 选伏星位 / 星魂之助选敌时出现）：切换页签上方左列；命中区竖向外扩到 64（零碎交互岗 2026-11-21）
};

/* 背景分区（L0 构图约束；y 为设计坐标）。 */
export const BANDS = [
  { id: 'U', y0: 0, y1: 56, name: '顶栏带', rule: '被顶栏盖住，可有任何内容' },
  { id: 'F', y0: 56, y1: 300, name: '远景带', rule: '允许 1 个远景焦点（小、低对比），其余简洁' },
  { id: 'C', y0: 300, y1: 676, name: '战斗带', rule: '低对比、低细节；角色与敌人身后不放强焦点' },
  { id: 'Hd', y0: 676, y1: 900, name: '手牌带', rule: '大部分被手牌盖住；偏暗，衬托卡牌' },
];

/* 统一渲染 v1 的折隙几何（全局舞台的着色器、演员光照、星潮共用；设计坐标）。地平线 / 平台远沿 / 近沿仍以 PLANS[PLAN] 为准。
 * 来源：doc/twin-spire/art/统一渲染_v1（小样，制作人已认可）。 */
export const FOLD = {
  gate: { x: 800, y: 318 },     // 隙口（虫洞喉部）：远端的窗中心、星潮环的圆心、演员轮廓光的光源方向
  squash: 0.62,                 // 折隙度量的纵向压扁（椭圆透视）：星潮环、星丝都按它
  win: { rx: 230, ry: 96, u: 500, v: 209, v0: 0.58 },   // 远端的窗：椭圆半径；窗内画面铺开的尺寸；画面里地平线所在的 v
  fogY: 332,                    // 地平线雾带中心
  farBow: 0.00006,              // 平台远沿的弧：y = farY + farBow·(x − gate.x)²
  depth: 470,                   // 平台透视的深度比例（星盘刻度环的疏密）
  faceH: 18,                    // 平台前沿厚度
  handY: 676,                   // 手牌带上沿（往下按幕压暗）
};

export const PLANS = {
  A: {
    key: 'A', name: '方案 A · 经典横版对阵',
    horizonY: 330,
    platform: { kind: 'strip', poly: [[30, 440], [1570, 440], [1600, 700], [0, 700]], farY: 440 },
    // 玩家槽：front = 本机（当前操作的角色站前排；只交换两名玩家，敌人不动）
    pslots: { front: { x: 430, y: 600, s: 1, face: 1 }, back: { x: 215, y: 492, s: 0.92, face: 1 } },
    // 敌人槽：front 行 y 606、back 行 y 500（back 只放小型，站在前排的空隙里，血条不被挡）
    eslots: [
      { id: 'E1', x: 960, y: 606, s: 1, row: '前', cap: 'M' },
      { id: 'E2', x: 1072, y: 500, s: 0.9, row: '后', cap: 'S' },
      { id: 'E3', x: 1185, y: 606, s: 1, row: '前', cap: 'M' },
      { id: 'E4', x: 1297, y: 500, s: 0.9, row: '后', cap: 'S' },
      { id: 'E5', x: 1410, y: 606, s: 1, row: '前', cap: 'M' },
      // E6：后排最右（间距同 E2 → E4）。大型占 L0 后只剩 E4 / E5，浮岩巨兽开场的 3 块浮岩第三块放不下（测试岗 2026-11-20）
      { id: 'E6', x: 1522, y: 500, s: 0.9, row: '后', cap: 'S' },
    ],
    // 大型 L 只能放这些位置（占掉相邻两个前排槽，且该处后排槽空出）
    lpos: [{ x: 1072, y: 606, use: 'E1+E3（E2 空）' }, { x: 1410, y: 606, use: 'E5（E4 空）' }],
    boss: { x: 1230, y: 598, s: 1 },   // y 610 → 598：首领血条下的状态 / 被动行（脚底 +26…+46）原先压到手牌顶（约 650）后面（测试岗 2026-11-20）
    limbs: [{ id: '左臂', x: 975, y: 470 }, { id: '右臂', x: 1492, y: 470 }],
    ring: { cx: 1230, cy: 365, r: 205 },
    linkLift: 110,           // 星光连线：两人胸口连线中点向上抬多少（二次贝塞尔控制点）
    // 凝视线抬高量：打后排的线要拱过前排的头（UI设计/坑.md #69）
    gazeLift: { front: 24, back: 96, left: 40, right: 40 },
    fg: [
      { name: '前景 · 左下', poly: [[0, 630], [120, 646], [210, 760], [250, 900], [0, 900]] },
      { name: '前景 · 右下', poly: [[1600, 610], [1500, 640], [1430, 760], [1390, 900], [1600, 900]] },
    ],
  },
  // 方案 B（两端夹击）：制作人未选，仅保留数据作参考，原型不实现。
  B: {
    key: 'B', name: '方案 B · 两端夹击（略高俯角）',
    horizonY: 250,
    platform: { kind: 'oval', cx: 800, cy: 560, rx: 770, ry: 180, farY: 380 },
    pslots: { left: { x: 170, y: 580, s: 1, face: 1 }, right: { x: 1430, y: 580, s: 1, face: -1 } },
    eslots: [
      { id: 'E1', x: 560, y: 620, s: 1, row: '前', cap: 'M' },
      { id: 'E2', x: 680, y: 490, s: 0.9, row: '后', cap: 'S' },
      { id: 'E3', x: 800, y: 620, s: 1, row: '前', cap: 'M' },
      { id: 'E4', x: 920, y: 490, s: 0.9, row: '后', cap: 'S' },
      { id: 'E5', x: 1040, y: 620, s: 1, row: '前', cap: 'M' },
    ],
    lpos: [{ x: 800, y: 620, use: 'E3（E2、E4 空）' }],
    boss: { x: 800, y: 612, s: 1 },
    limbs: [{ id: '左臂', x: 548, y: 470 }, { id: '右臂', x: 1052, y: 470 }],
    ring: { cx: 800, cy: 362, r: 215 },
    linkLift: 612,
    gazeLift: { front: 40, back: 40, left: 40, right: 40 },
    fg: [
      { name: '前景 · 左下', poly: [[0, 650], [110, 664], [190, 770], [220, 900], [0, 900]] },
      { name: '前景 · 右下', poly: [[1600, 650], [1490, 664], [1410, 770], [1380, 900], [1600, 900]] },
    ],
  },
};

/* ---------- 推导函数（纯函数，结果是新对象，可以随意持有） ---------- */

/** 由脚底锚点 + 体型算出框 / 胸口 / 头顶。dims = CHIBI 或 ECLS[x]。 */
export function fig(foot, dims, s, face) {
  s = s || 1;
  const w = dims.w * s, h = dims.h * s;
  return {
    x: foot.x, y: foot.y, s: s, face: face || 1,
    box: { x: foot.x - w / 2, y: foot.y - h, w: w, h: h },
    chest: { x: foot.x, y: foot.y - dims.chestDy * s },
    head: { x: foot.x, y: foot.y - dims.headDy * s },
    hpW: dims.hpW * s,
  };
}

/** 某名玩家身前的伏星位矩形（设计坐标），下标 = slot（与 PlayerState.traps 对齐）。 */
export function trapRects(f) {
  const out = [];
  for (let i = 0; i < TRAP.dx.length; i++) {
    const cx = f.x + f.face * TRAP.dx[i] * f.s, cy = f.y + TRAP.dy * f.s;
    const w = TRAP.w * f.s, h = TRAP.h * f.s;
    out.push({ x: cx - w / 2, y: cy - h / 2, w: w, h: h, cx: cx, cy: cy });
  }
  return out;
}

function mirrorX(o) { return Object.assign({}, o, { x: W - o.x, face: -(o.face || 1) }); }

/** 解析某方案 × 视角下的场景：两名玩家各在哪个槽。
 * view: '1P' | '2P'（A：本机站前排）| '2Pm'（仅 B）。
 * 返回值里的 players.p1 / players.p2 是 fig() 结果另加 slot、traps；link 是星光连线的二次贝塞尔。
 * 注意：视图判断"谁是当前操作者"一律用 vm.local / vm.partner，不用这里的 local / partner / pside。 */
export function scene(planKey, view) {
  const P = PLANS[planKey];
  const local = view === '1P' ? 'p1' : 'p2';
  const partner = local === 'p1' ? 'p2' : 'p1';
  const mirror = planKey === 'B' && view === '2Pm';
  const mx = (o) => (mirror ? mirrorX(o) : o);
  const players = {};
  if (planKey === 'A') {
    players[local] = fig(P.pslots.front, CHIBI, P.pslots.front.s, 1); players[local].slot = 'front';
    players[partner] = fig(P.pslots.back, CHIBI, P.pslots.back.s, 1); players[partner].slot = 'back';
  } else {
    const L = mx(P.pslots.left), R = mx(P.pslots.right);
    players.p1 = fig(L, CHIBI, L.s, L.face); players.p1.slot = mirror ? 'right' : 'left';
    players.p2 = fig(R, CHIBI, R.s, R.face); players.p2.slot = mirror ? 'left' : 'right';
  }
  for (const id in players) players[id].traps = trapRects(players[id]);
  const eslots = P.eslots.map((e) => Object.assign({}, mx(e), { face: undefined }));
  const boss = mx(P.boss);
  const limbs = P.limbs.map(mx);
  const ring = mirror ? Object.assign({}, P.ring, { cx: W - P.ring.cx }) : P.ring;
  const a = players.p1.chest, b = players.p2.chest;
  const link = { x0: a.x, y0: a.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 - P.linkLift, x1: b.x, y1: b.y };
  const pside = players[partner].x < W / 2 ? 'L' : 'R';
  return { P: P, local: local, partner: partner, mirror: mirror, players: players, eslots: eslots, boss: boss, limbs: limbs, ring: ring, link: link, pside: pside };
}

/** 敌人槽 + 体型 → fig（A 布局敌人一律朝左 face = -1）。 */
export function enemyFig(slot, cls) {
  return fig(slot, ECLS[cls], slot.s, -1);
}

/** 二次贝塞尔上取点（星光连线、回响飞行用）。 */
export function qpt(l, t) {
  const u = 1 - t;
  return { x: u * u * l.x0 + 2 * u * t * l.cx + t * t * l.x1, y: u * u * l.y0 + 2 * u * t * l.cy + t * t * l.y1 };
}

/** 星座盘 7 星位：①–⑥ 平顶六边形（从右侧逆时针），⑦ 中心 = 首领核心。原型不做首领，保留。 */
export function ringStars(r) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const ang = -i * Math.PI / 3;
    out.push({ n: i + 1, x: r.cx + r.r * Math.cos(ang), y: r.cy + r.r * Math.sin(ang) });
  }
  out.push({ n: 7, x: r.cx, y: r.cy });
  return out;
}

/* 深冻结：布局是共享常量，防止某个模块顺手改了坐标、别的模块跟着错位。 */
function deepFreeze(o) {
  Object.freeze(o);
  for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v); }
  return o;
}
[CHIBI, ECLS, TRAP, UNIT, MARKS, HUD, BANDS, PLANS, FOLD].forEach(deepFreeze);
