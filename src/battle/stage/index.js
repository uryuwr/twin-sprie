/* 战场层 stage · 战斗原型 v1
 * 契约：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md §3、§7、§8、§9（stage）；类型与载荷以 src/battle/contracts.js 为准。
 *
 * 负责（world 内）：L0 背景（深空色 + 静态虫洞渐变 + 星点）、L2 平台灰盒、L3 单位（Actor 灰盒 + 本机识别色光圈）、
 *   L4 场地机制（凝视线 / "？"分叉 / 横扫、星光连线、伏星立牌、星痕层数、聚焦圈）、L5 前景（原型留空）、意图层（头顶意图牌）。
 * 对外：createStage(opts?) → ViewModule { mount, update, play, destroy, stats }；
 *   mount 时挂服务 services.figOf / anchor / hitTest；发 UI 消息 HOVER（指向单位或伏星位）、PICK（点单位或伏星位）。
 *   opts.actorFactory：换 Actor 实现（给了就只用它，不建骨骼演员）。
 *   opts.actors：骨骼演员（cast.js）。缺省 = 浏览器里有 WebGL2 就自动建（URL ?actors=0 关掉）；false = 整场灰盒；
 *     { renderer, heroes?, enemies?, powerSave? } = 注入渲染器（node 单测；powerSave 固定待机模式，不跟设置）。待机动作默认开，省电模式见 cast.js。有资产的单位用骨骼演员，没有的（ENEMY_ACTORS 里写 null）保留灰盒；
 *     模板加载完之前先放灰盒（藏起来），加载完原地换成骨骼演员（swapActors）。
 * 原则（契约 §4）：屏幕上停留的样子 = f(vm)，全部由 update 按 vm 画、只写变化值；play 只放会自己消失的演出（WAAPI，不写 fill，
 *   前冲例外按 UI设计/坑.md #66），play 不写数值。没有常驻 rAF；vm.speed === 0 时 play 直接返回。
 * 不负责：搭档"预备中"迷你牌与虚线（cards，契约 §3 / §9）、血条与状态行（hud）、特效（fx）。
 * 统一渲染 v1（cast.unified，缺省开；?render=legacy 关）：L0 背景、L2 平台、本机光圈改由全局舞台（src/render）在 GPU 上画（DOM 层保留、样式里藏起来）；
 *   出招 / 受击 / 引爆 / 星痕放瞬时点光（gs.light）；行动者选中攻击牌时前倾备战、搭档"预备 / 准备"时另一人看一眼点头、低血量呼吸变重（actor.react）；
 *   手牌高光随星潮扫过（render/hand_sheen）。说明：doc/twin-spire/dev/统一渲染_接入_v1.md。
 * 首领阶段二换造型（技术美术 2026-11-21）：e.phase 第一次变成 2、且 cast.p2Of(key) 有阶段二演员（cast.js ENEMY_ACTORS_P2：环暮 → huanmu2、千灯 → qiandeng2）
 *   时，update 在摆位之前用 replaceActor 原地换一次（phaseSwap；值没变不做事），换完照常 setPhase 给辉光。说明 doc/twin-spire/dev/第二幕首领_程序演员_v1.md。
 * 第二幕首领机制提示（第二幕技术美术 2026-11-21，doc/twin-spire/dev/第二幕美术_接入_v1.md §4）：bossLevel → 演员 setLevel（千灯灯数、衡的秤倾，rig 的 idle.p.levels）；
 *   dayFace → 全局舞台贴花（环暮昼面那人脚下暖光、夜面淡冷光，值变才重画）；战斗中新生成、rig 带 transform 的首领（合衡）名单重建后补播一次。
 */
import { UI, EV, PIDS } from '../contracts.js';
import { PLANS, PLAN, CHIBI, ECLS, UNIT, MARKS, HUD, TRAP } from '../layout.js';
import { readTokens, cardFx } from '../shared.js';
import { EV_EXTRA, familyOf, ENEMIES } from '../../core/index.js';
import { hEl, sEl, makeWriter, anim, wait, r1 } from './dom.js';
import { formation, ENEMY_LOOK, lookOf } from './formation.js';
import { hitTier, stopOf, HIT, DETONATE_TIER, DET, detSide } from '../director.js';
import { bindInspect, registerInspector, registerLocator } from '../inspect.js';
import { wireWorld, intentIconKey, statusIconKey, iconLw, ICON_COL, ICON_OL, registerWorldHandler, createWorldPointer } from '../world_view.js';
import { createIntentLines, parsePath, ENEMY_GLYPH } from './intent_lines.js';
import { gazePlan, sweepRing, focusRing, localRing, linkPath, bodyRect, inRect, intentNumber, intentKey, lungeOffset } from './geom.js';
import { createGreyActor } from './actor.js';
import { TRAP_GLYPH } from './shapes.js';
import { createCast, HERO_ACTORS, ENEMY_ACTORS, getPowerSave, setPowerSave } from './cast.js';
import { bossPhaseFx } from './boss_fx.js';
import { createCutinGate } from '../cutin_gate.js';   // 稀有牌 / 双人卡切入：出招动作等切入播完（特效美术 2026-11-22）
import { PALETTE } from '../../render/palette_data.js';   // 环暮昼夜光的颜色（第二幕技术美术 2026-11-21）
import { attachHandSheen } from '../../render/hand_sheen.js';
import { PANEL as CPANEL } from '../constellation/index.js';
import { incomingLeft, trapNote } from '../hud/logic.js';   // 意图浮窗的"将受合计"和血条旁同一口径
import { chargeOf, condProgress } from '../charge_view.js';   // 蓄力技：倒计时 / 伤害目标 / 打断条件与进度（战斗视觉岗 2026-11-22）
/** 意图牌下面留给蓄力条的高度（设计 px；不蓄力时空着，头顶一列的排版不随回合跳）。 */
const CHG_H = 8;

/* 敌人头顶名字（战斗视觉岗 2026-11-22）：字号按 1280×720 下界面中文 ≥ 13px 定（设计 px × 0.8）——普通 17、小型 / 部件 16.5；
 * 亚种 / 星蚀强化用 core 状态里的名字（就是亚种名）；首领后面接"· 阶段N"（多段首领按段，单体按 e.phase）。 */
const NAME_FS = 17, NAME_FS_S = 16.5, NAME_GAP = 2;   // 小型 / 部件 15 → 16.5（1280 下 13.2px：界面中文 ≥ 13px，UI设计/方法论 §2；battle_smoke 断言同口径）
const CN_NUM = ['', '一', '二', '三', '四'];
/** 由几个敌人接力的首领：第几段（衡：两半 → 合衡；经纬：经 → 纬·维迦 → 经纬之心）。其余首领按 core 的 e.phase。 */
const BOSS_STEP = Object.freeze({ hengSun: 1, hengMoon: 1, hengUnion: 2, warpLoom: 1, vegaWeft: 2, loomHeart: 3 });
function enemyLabel(e) {
  if (!e) return { text: '', sub: '' };
  const d = ENEMIES[e.key] || {};
  const k = d.boss ? BOSS_STEP[e.key] || (d.phase2 ? (e.phase | 0) || 1 : 0) : 0;
  return { text: e.name || d.name || '', sub: k ? ' · 阶段' + CN_NUM[k] : '' };
}
/** 排版用的名字牌宽（设计 px）：中文按 1 em、西文 / 符号按 0.6 em，左右各 8；实际字宽世界层量，断言比对。 */
function nameW(t, fs) {
  let w = 0;
  for (const ch of t) w += ch.charCodeAt(0) < 0x2e80 ? 0.6 : 1;
  return Math.ceil(w * fs) + 16;
}
/** 星位盘面板的实际高度上限（PANEL.h 是标称值；三条星座说明 + 合体技一行撑到约 170）。 */
const CPANEL_H = 176;
const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export { ENEMY_LOOK, lookOf, formation, createGreyActor, HERO_ACTORS, ENEMY_ACTORS, getPowerSave, setPowerSave };

/** 首领机制的演员提示（第二幕技术美术 2026-11-21；dev/第二幕美术_接入_v1.md §4）：连续量交给演员 rig 的 idle.p.levels。
 *  千灯：灯数（0–8 / 灯芯 0–4，演员上的灯一盏一盏灭）；日衡 / 夜衡：秤倾 —— 带「倾斜」（nextPlus，受伤少的那一半）的一端沉下去（+1）、
 *  另一端抬起（−1），两半都有或都没有 = 平；另一半倒下（孤秤）= 剩下这一端沉下去。别的敌人 null（不写）。 */
export function bossLevel(e, st) {
  if (e.key === 'qiandeng') return e.alive ? Math.max(0, e.lamps | 0) : 0;
  if (e.key === 'hengSun' || e.key === 'hengMoon') {
    if (!e.alive) return 0;
    const sib = st.enemies.find((x) => x.key === (e.key === 'hengSun' ? 'hengMoon' : 'hengSun'));
    if (!sib || !sib.alive) return 1;
    return (e.nextPlus > 0 ? 1 : 0) - (sib.nextPlus > 0 ? 1 : 0);
  }
  // 第三幕（第三幕技术美术接入 2026-11-22；dev/第三幕美术_接入_v1.md §4）：缄 = 存活冰甲数（0–3，冰甲越少胸口的心越亮）；
  // 千须 = 两人里最重的拖拽（0–3，朝玩家那半圈触须往前够，满 3 = 下一轮吞噬，喙口张开）；霜冠 = 两人里最重的霜痕（0–3，枪刃冷光变亮）
  if (e.key === 'jian') return e.alive ? st.enemies.filter((x) => x.alive && x.key === 'iceArmor' && x.owner === e.id).length : 0;
  if (e.key === 'qianxu' || e.key === 'hawk3') {
    if (!e.alive) return 0;
    const k = e.key === 'qianxu' ? 'drag' : 'frost';
    let m = 0;
    for (const pid of ['p1', 'p2']) { const p = st.players && st.players[pid]; if (p && !p.down) m = Math.max(m, p[k] | 0); }
    return m;
  }
  // 终幕（终幕程序演员岗 2026-11-21）：星潮 = 接下来是涨潮（e.tide 'flood'）→ 浪涌高；梭长 = 本回合考题已合格（e.examOk）→ 颔首。只读 core 状态
  if (e.key === 'starTide') return e.alive && e.tide === 'flood' ? 1 : 0;
  if (e.key === 'shuttleLord') return e.alive && e.examOk ? 1 : 0;
  return null;
}

/** 每段命中的节拍（契约 §7 节拍预算 ≈ 120ms；演出本身更长，尾巴继续播）。 */
const HIT_BEAT = 120;
/** 没有图标服务时意图牌的兜底字（正常由 hud 的 icon 服务出图标）。 */
const KIND_GLYPH = { attack: '攻', defend: '守', buff: '强', debuff: '弱', special: '异', frozen: '冻', none: '' };
const EMPTY = Object.freeze([]);
const ZERO = Object.freeze({ p1: 0, p2: 0 });
/** services.anchor 认的部位名（feet = foot 的旧写法）。hit（命中特效中心）/ muzzle（火枪少女前手枪口）/ hand 是可选锚点，没有就退回胸口。 */
const ANCHOR_PART = Object.freeze({ foot: 'foot', feet: 'foot', head: 'head', chest: 'chest', hit: 'hit', muzzle: 'muzzle', hand: 'hand', tip: 'tip' });   // tip = 剑尖（露缇亚，能力牌的武器反应用；特效 v2）

let SEQ = 0;   // 只给每个实例的 SVG id（marker / pattern）加前缀，保证页面里唯一

export function createStage(opts) {
  const baseFactory = (opts && opts.actorFactory) || createGreyActor;
  let cast = null;                  // 骨骼演员（cast.js）；没有时整场用 baseFactory
  let gs = null, sheen = null;      // 统一渲染：全局舞台（cast.unified 时）与手牌高光
  let lines = null;                 // 意图连线世界层（统一渲染时；UI 动效统一 §11：方向 C、不常驻）
  let chargeDirty = false;          // 这次 update 里有敌人的蓄力状态变了（连线常驻要重判）
  let pinRef = null, linesK = '';   // 点按意图牌钉住的敌人；上一次给世界层的几何键
  const lineShown = new Set();
  // 世界层迁 GPU（2026-11-21）：wv = 全局舞台的世界层 UI；wOn = 正在画（DOM 版退成不可见代理，#ts-stage[data-wui]）；ptr = 按渲染器命中测试路由指针
  let wv = null, wOn = false, ptr = null;
  const wOffs = [];
  let revealT = 0;                  // 加载兜底：超时后把藏着的灰盒露出来
  const makeActor = (o) => (cast ? cast.factory(o) : baseFactory(o));
  const stats = { writes: 0 };
  const w = makeWriter(stats);
  const pfx = 'ts-stg' + (++SEQ) + '-';
  // 动效基准时长（ctx.tokens：控制器在 mount 前读一次，统一换算成毫秒；实际 = 基准 / vm.speed）
  const T = { xs: 90, s: 160, m: 240, l: 400, t5: 700, easeIn: null, easeOut: null, easePop: null, easeCharge: null };
  let intentHover = null;           // 指针停在哪只敌人的意图牌上（只在 stage 内部：意图牌悬停不发 HOVER，命中区留给出牌瞄准）
  let lastLocal = null;             // 上一次布局时的本机（热座切换时放一次淡入）

  let ctx = null, doc = null, mounted = false, lastVm = null;
  let unInspect = null;             // inspect({kind:'intent', ref}) 的登记（触屏预留，规范 §9）
  const L = {};                     // 各层容器
  let ringEl = null, focusEl = null, gSweep = null, gGaze = null, gLink = null, linkGlow = null, linkCore = null;
  const sweepEls = {};              // pid → 横扫椭圆
  const sweepNeed = { p1: false, p2: false };
  const players = {};               // pid → { actor, hit, rect }
  let playerOrder = PIDS.slice();   // 命中优先级：前排在前
  const enemies = [];               // 按 state.enemies 顺序
  let enemyOrder = [];              // 命中优先级：脚底靠下（前排）在前
  const enemyById = new Map();
  const traps = new Map();          // 'p1#t0' → 立牌
  let trapList = [];
  let rosterK = null, layoutK = null, prevForm = null;
  let hoverRef = null;
  let linkAnim = null;
  const live = new Set();           // stage 自己起的动画（destroy 时统一 cancel）
  const listeners = [];

  /* ================= mount ================= */
  function mount(c) {
    unInspect = registerInspector('intent', (t) => { onIntentEnter(t.ref); return () => onIntentLeave(t.ref); });
    { const d0 = (c.dom && c.dom.world && c.dom.world.ownerDocument) || null; if (d0 && d0.addEventListener) d0.addEventListener('pointerdown', onPinOutside, true); }
    if (mounted) return;
    ctx = c;
    const world = c.dom.world;
    doc = world.ownerDocument || document;
    useTokens();
    L.l0 = layer(world, 'ts-l0'); buildL0();
    L.l2 = layer(world, 'ts-l2'); buildL2();
    L.l3 = layer(world, 'ts-l3');
    const s3 = sEl(doc, 'svg', { class: 'ts-stg-svg', viewBox: '0 0 1600 900', width: 1600, height: 900 }, L.l3);
    ringEl = sEl(doc, 'ellipse', { class: 'ts-stg-ring' }, s3);
    cfgChars = readChars();
    cast = setupCast(c);            // 演员画布挂在 L3 的光圈之上、单位 DOM（高亮框 / 命中区）之下
    L.l4 = layer(world, 'ts-l4'); buildL4();
    L.l5 = layer(world, 'ts-l5');   // 前景：原型留空（生图入库后按骨架 §6 放左下 / 右下两丛）
    L.intent = layer(world, 'ts-intent');
    for (const pid of PIDS) createPlayer(pid);
    for (const pid of PIDS) for (let i = 0; i < TRAP.dx.length; i++) createTrap(pid, i);   // 位数 = layout 的 TRAP.dx 长度 = RULES.trapSlots
    trapList = [...traps.values()];
    const sv = c.services || (c.services = {});
    sv.figOf = figOf; sv.anchor = anchor; sv.hitTest = hitTest;
    for (const el of [L.l3, L.l4]) {
      on(el, 'pointerover', onOver); on(el, 'pointerout', onOut);
      on(el, 'click', onClick); on(el, 'contextmenu', onContext);
    }
    if (gs) setupWorld(c);
    cutGate.attach(c);
    if (typeof c.on === 'function') { const off = c.on('fx:hit', (m) => { if (m && m.lead >= 0) fxLeadMsg = +m.lead; }); if (typeof off === 'function') offFxHit = off; }   // 远程命中对齐落点（onDamage）
    mounted = true;
  }
  let offFxHit = null;

  /* ================= 世界层 UI（GPU）：血条之外的世界内元素由 stage 推给 world（意图牌 / 星痕 / 伏星位 / 刻环）================= */
  function setupWorld(c) {
    wv = wireWorld(gs.world);
    if (!wv) return;
    try { const v = parseFloat(doc.defaultView.getComputedStyle(doc.documentElement).getPropertyValue('--stg-mark-zero')); if (v >= 0) markZero = v; } catch (e) { /* 用缺省 */ }
    wv.setAnchor((ref, part, out) => !!anchor(ref, part, out));   // 图形锚身体（星痕牌、刻环跟着前冲走）
    wOffs.push(wv.onActive(onWorldActive));
    ptr = createWorldPointer({
      stageEl: c.dom.stage, uiEl: c.dom.ui, worldEl: c.dom.world, report: reportErr,
      toDesign: (x, y) => (ctx.services && ctx.services.toDesign ? ctx.services.toDesign(x, y) : null),
      unitRef: (e) => refOf(e.target),
      onUnitHover: (ref) => { if (ref !== hoverRef) { hoverRef = ref; emit(UI.HOVER, { ref }); } },
    });
    wOffs.push(registerWorldHandler('intent', {
      enter: (t) => onIntentEnter(t.ref), leave: (t) => onIntentLeave(t.ref),
      click: (t) => { pinRef = pinRef === t.ref ? null : t.ref; refreshLines(); },   // 点按意图牌 = 钉住连线（规范 §11.2）
    }));
    wOffs.push(registerWorldHandler('trap', {
      click: (t) => emit(UI.PICK, { ref: t.ref, button: 0 }),
      context: (t, e) => { if (e && e.preventDefault) e.preventDefault(); emit(UI.PICK, { ref: t.ref, button: 2 }); },
    }));
    // 教学定位：世界层在画时按渲染器的矩形答（不在画时返回 null，走 DOM 兜底）
    for (const k of ['intent', 'marks', 'trap', 'hp']) wOffs.push(registerLocator(k, (t) => (wOn ? wv.rectOf(k, t.ref) : null)));
    wOffs.push(registerLocator('chip', (t) => (wOn ? wv.rectOf('chip', t.ref, t.key) : null)));
    onWorldActive(wv.active());
  }
  /** 世界层开 / 关（画质 low、上下文丢失 → 关）：#ts-stage[data-wui] 让 DOM 版退成不可见代理（stage.css / hud.css / fx.css），关了 DOM 版回来。 */
  function onWorldActive(on) {
    wOn = !!on;
    if (ctx && ctx.dom && ctx.dom.stage) w.attr(ctx.dom.stage, 'data-wui', wOn ? '' : null);
    if (!wOn && ptr) ptr.reset();
    if (wOn && lastVm) syncWorld(lastVm);
  }

  function layer(parent, cls) { return hEl(doc, 'div', cls, parent); }

  /* ================= 骨骼演员（cast.js）================= */
  function reportErr(e) {
    if (ctx && typeof ctx.report === 'function') ctx.report('stage', e);
    else if (typeof console !== 'undefined') console.error(e);
  }
  function setupCast(c) {
    if (opts && opts.actorFactory) return null;
    const ao = opts ? opts.actors : undefined;
    if (ao === false) return null;
    let cs = null;
    try {
      cs = createCast({
        doc, parent: L.l3, stageEl: c.dom && c.dom.stage, grey: baseFactory, report: reportErr,
        renderer: ao && ao.renderer, heroes: ao && ao.heroes, enemies: ao && ao.enemies, powerSave: ao ? ao.powerSave : undefined,
      });
    } catch (e) { reportErr(e); return null; }
    if (!cs) return null;
    if (cs.unified) {
      gs = cs.stage;
      try { lines = createIntentLines(gs); } catch (e) { reportErr(e); lines = null; }
      try { sheen = attachHandSheen({ root: c.dom.ui, stageEl: c.dom.stage, doc }); } catch (e) { reportErr(e); }
    }
    if (cs.loading) {
      w.attr(L.l3, 'data-actors', 'loading');   // 等加载的灰盒先藏起来（stage.css），免得灰盒闪一下再换人
      revealT = setTimeout(revealGrey, 3000);
    }
    cs.ready.then(() => {
      if (cast !== cs || !mounted) return;
      cs.refit();                     // 此时控制器已经 refit 过舞台缩放
      swapActors();
      if (!cs.loading) revealGrey();
    }).catch(reportErr);
    // 敌人模板按需加载（性能 2026-11-21：进战斗建敌人时才载）：每载完一个就原地换人，全部载完去掉 loading
    if (cs.onLoad) cs.onLoad(() => {
      if (cast !== cs || !mounted) return;
      swapActors();
      if (!cs.loading) revealGrey();
    });
    return cs;
  }
  function revealGrey() {
    if (revealT) { clearTimeout(revealT); revealT = 0; }
    if (L.l3) w.attr(L.l3, 'data-actors', null);
  }
  /** 模板加载完：还是灰盒、但已经有资产的单位原地换成骨骼演员（命中区随新根元素重建），然后整体重排一次。 */
  function swapActors() {
    let n = 0;
    for (const pid of PIDS) if (players[pid] && swapRec(players[pid], pid)) n++;
    for (const rec of enemies) if (swapRec(rec, rec.id)) n++;
    if (!n) return;
    layoutK = null;
    if (lastVm) update(lastVm);
  }
  function swapRec(rec, ref) {
    if (!cast || cast.isSkel(rec.actor) || !rec.ao || !cast.wants(rec.ao)) return false;
    replaceActor(rec, ref);
    return true;
  }
  /** 首领阶段二换造型（技术美术 2026-11-21）：只在 e.phase 真的变了的那一次判断；变成 2 且有阶段二演员 → 原地换成它。
   *  转阶段的 ENEMY_PHASE 爆发播在旧演员上、换掉时被打断，所以从阶段一切过来时让新造型补一次 cast；名单重建时已在阶段二的不补。 */
  function phaseSwap(rec, e, vm) {
    const ph = e ? e.phase | 0 : 0, was = rec.ph;
    if (ph === was) return false;
    rec.ph = ph;
    if (ph < 2) return false;
    const id = cast.p2Of(e.key);
    if (!id || cast.idOf(rec.ao) === id) return false;
    rec.ao = Object.assign({}, rec.ao, { actorId: id });
    replaceActor(rec, rec.id);
    rec.actor.place(rec.fig);
    rec.lvInit = false;   // 新造型的连续量（灯数）第一次直接到位
    if (was === 1 && e.alive && vm.speed > 0 && rec.actor.act) rec.actor.act('transform', {}).catch(reportErr);   // 变身动作（孢冠伞盖展开）；适配器没有就退回 cast
    return true;
  }
  /** 按 rec.ao 重建这个单位的 Actor（命中区随新根元素重建；站位由之后的 relayout 摆）。 */
  function replaceActor(rec, ref) {
    const nu = makeActor(rec.ao);
    rec.actor.destroy();
    if (nu.el) L.l3.appendChild(nu.el);
    rec.actor = nu;
    rec.hit = makeHit(ref, nu);
  }
  /** 开战配置里的 chars（局内选角的角色键，主流程岗随配置带上）。控制器若在 ctx 上提供 config()（或 chars）就读它；
   *  没有时返回 null，heroFor 退回按战斗状态里的角色名认（battleConfig 的 names 就是 CHARACTERS[chars].name，结果相同）。
   *  只在 mount 和 battleStart 时读一次（config() 会深拷贝，不放进每次 update）。 */
  let cfgChars = null;
  /** 本幕（全局舞台色板 + 面板环境光）：读开战配置的 act（局内 = run.act，core_adapter.battleConfig 写、控制器 normalize 保留）交给演员层；
   *  演员层在舞台还没切到战斗时记下，等 #ts-stage 亮出来按这一幕 setScene（不依赖地图跃迁）。battleStart 与「新的一场」各读一次。 */
  let actBk = '';
  function applyCfgAct() {
    if (!cast || !cast.setAct) return;
    const c = ctx && (typeof ctx.config === 'function' ? safeConfig() : ctx.config);
    if (c && c.act) cast.setAct(+c.act);
  }
  function readChars() {
    try {
      const c = ctx && (typeof ctx.config === 'function' ? ctx.config() : ctx.config);
      const ch = (c && c.chars) || (ctx && ctx.chars) || null;
      return ch && (ch.p1 || ch.p2) ? { p1: ch.p1 || null, p2: ch.p2 || null } : null;
    } catch (e) { reportErr(e); return null; }
  }
  /** 静止站位下的锚点：骨骼演员按资产的 head / chest 锚点（意图牌、星痕牌贴着真人摆），灰盒按 layout 的 fig。 */
  const REST = { x: 0, y: 0 };
  function restPt(actor, k, dflt) {
    if (actor.restInto && actor.restInto(k, REST)) return { x: r1(REST.x), y: r1(REST.y) };
    return dflt;
  }
  /** 初始隐藏也走写入器（直接 setAttribute 的话缓存不知道，之后"显示"会被当成没变化而跳过）。 */
  function hide(el) { w.attr(el, 'display', 'none'); return el; }
  function on(el, type, fn) { el.addEventListener(type, fn); listeners.push([el, type, fn]); }

  function useTokens() {
    const tk = (ctx && ctx.tokens) || readTokens(doc);   // 唯一一份读法（shared.readTokens：ms / s 都认）
    T.xs = tk.dur.xs; T.s = tk.dur.s; T.m = tk.dur.m; T.l = tk.dur.l; T.t5 = tk.mo ? tk.mo.t5 : 700;   // 只用五档（UI 动效统一 §1.1）
    T.easeIn = tk.ease.in; T.easeOut = tk.ease.out; T.easePop = tk.ease.pop; T.easeCharge = tk.ease.charge || tk.ease.in;
  }

  /* L0：静态星点 + 虫洞环（只建一次；底色与两层径向渐变在 stage.css） */
  function buildL0() {
    const svg = sEl(doc, 'svg', { class: 'ts-stg-svg', viewBox: '0 0 1600 900', width: 1600, height: 900 }, L.l0);
    let seed = 20261120;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    let html = '';
    for (let i = 0; i < 64; i++) {
      // 星点只放在顶栏带 / 远景带（y < 320），少量稀疏的放到平台远沿之上；战斗带与手牌带保持干净（骨架 BANDS）
      const y = i < 54 ? rnd() * 320 : 320 + rnd() * 110;
      const x = rnd() * 1600, r = 0.5 + rnd() * 1.2, o = 0.35 + rnd() * 0.65;
      if (Math.abs(x - 800) < 80 && Math.abs(y - 176) < 40) continue;   // 虫洞中心留空
      html += '<circle class="ts-stg-star" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(r) + '" opacity="' + r1(o) + '"/>';
    }
    html += '<ellipse class="ts-stg-hole" cx="800" cy="176" rx="48" ry="20"/><ellipse class="ts-stg-hole in" cx="800" cy="176" rx="26" ry="10"/>';
    svg.innerHTML = html;
  }

  /* L2：平台灰盒（PLANS.A.platform）+ 前沿 + 远沿 / 近沿两条金线 + 地平线 */
  function buildL2() {
    const P = PLANS[PLAN], poly = P.platform.poly;
    const svg = sEl(doc, 'svg', { class: 'ts-stg-svg', viewBox: '0 0 1600 900', width: 1600, height: 900 }, L.l2);
    sEl(doc, 'line', { class: 'ts-stg-horizon', x1: 0, y1: P.horizonY, x2: 1600, y2: P.horizonY }, svg);
    const pts = poly.map((p) => p[0] + ',' + p[1]).join(' ');
    const nearY = Math.max(...poly.map((p) => p[1]));
    sEl(doc, 'polygon', { class: 'ts-stg-plat-edge', points: '0,' + nearY + ' 1600,' + nearY + ' 1600,' + (nearY + 18) + ' 0,' + (nearY + 18) }, svg);
    sEl(doc, 'polygon', { class: 'ts-stg-plat', points: pts }, svg);
    const farY = P.platform.farY;
    const far = poly.filter((p) => p[1] === farY);
    if (far.length === 2) sEl(doc, 'line', { class: 'ts-stg-plat-line', x1: far[0][0], y1: farY, x2: far[1][0], y2: farY }, svg);
    sEl(doc, 'line', { class: 'ts-stg-plat-line', x1: 0, y1: nearY, x2: 1600, y2: nearY }, svg);
  }

  /* L4：一张 SVG（横扫圈、聚焦圈、凝视线、星光连线），其上是伏星立牌与星痕层数（HTML） */
  function buildL4() {
    const svg = sEl(doc, 'svg', { class: 'ts-stg-svg', viewBox: '0 0 1600 900', width: 1600, height: 900 }, L.l4);
    const defs = sEl(doc, 'defs', null, svg);
    for (const k of ['p1', 'p2', 'q']) {
      const m = sEl(doc, 'marker', {
        id: pfx + 'ar-' + k, class: k === 'q' ? 'ts-stg-ar ts-stg-ar-q' : 'ts-stg-ar ts-' + k,
        viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 11, markerHeight: 11, markerUnits: 'userSpaceOnUse', orient: 'auto',
      }, defs);
      sEl(doc, 'path', { d: 'M0 1 L10 5 L0 9 Z' }, m);
    }
    const pat = sEl(doc, 'pattern', { id: pfx + 'hatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    sEl(doc, 'path', { class: 'ts-stg-hatch', d: 'M0 0 L0 8' }, pat);
    gSweep = sEl(doc, 'g', { 'data-ts': 'sweep' }, svg);
    for (const pid of PIDS) sweepEls[pid] = hide(sEl(doc, 'ellipse', { class: 'ts-stg-sweep', fill: 'url(#' + pfx + 'hatch)' }, gSweep));
    focusEl = hide(sEl(doc, 'ellipse', { class: 'ts-stg-focus' }, svg));
    gGaze = sEl(doc, 'g', { class: 'ts-stg-gazes' }, svg);
    if (gs) gGaze.setAttribute('data-gpu', '');   // 连线由世界层画（intent_lines.js）；DOM 路径只留作几何与测试
    gLink = sEl(doc, 'g', { class: 'ts-stg-link', 'data-ts': 'link' }, svg);
    linkGlow = sEl(doc, 'path', { class: 'glow' }, gLink);
    linkCore = sEl(doc, 'path', { class: 'core' }, gLink);
  }

  function createPlayer(pid) {
    const ao = { doc, ref: pid, kind: 'player', pid, shape: 'player', dims: CHIBI, w, soulLift: UNIT.soulLift, ease: { in: T.easeIn, out: T.easeOut } };
    const actor = makeActor(ao);
    if (actor.el) L.l3.appendChild(actor.el);
    players[pid] = { ref: pid, actor, ao, hit: makeHit(pid, actor), rect: { x: 0, y: 0, w: 0, h: 0 } };
  }

  /** 指针命中区：Actor 有 el 时放进它里面（测试点 [data-ts=actor] 能点到），没有 el 时放在 L3 上（设计坐标）。 */
  function makeHit(ref, actor) {
    const hit = hEl(doc, 'div', 'ts-stg-hit', actor.el || L.l3);
    hit.setAttribute('data-hit', ref);
    return hit;
  }
  function placeHit(rec, f, lift) {
    const r = bodyRect(f, lift, rec.rect);
    const ox = rec.actor.el ? f.box.x : 0, oy = rec.actor.el ? f.box.y : 0;
    w.style(rec.hit, 'left', r1(r.x - ox) + 'px');
    w.style(rec.hit, 'top', r1(r.y - oy) + 'px');
    w.style(rec.hit, 'width', r1(r.w) + 'px');
    w.style(rec.hit, 'height', r1(r.h) + 'px');
  }

  function createTrap(pid, slot) {
    const ref = pid + '#t' + slot;
    const el = hEl(doc, 'div', 'ts-stg-trap', L.l4);
    el.setAttribute('data-ts', 'trap');
    el.setAttribute('data-ref', ref);
    el.setAttribute('data-hit', ref);
    const face = hEl(doc, 'div', 'ts-stg-t-face', el);
    const glyph = glyphEl(face);
    const emb = hEl(doc, 'span', 'ts-stg-t-emb', face);
    w.attr(emb, 'hidden', '');
    const name = hEl(doc, 'span', 'ts-stg-t-name', face);
    // 剩余回合点：还能被触发几个敌方回合（selectors.trapView.left；0 = 下个己方回合开始兜底翻开）
    const left = hEl(doc, 'span', 'ts-stg-t-left', face);
    hEl(doc, 'i', null, left); hEl(doc, 'i', null, left);
    const up = hEl(doc, 'div', 'ts-stg-t-up', el);
    glyphEl(up);
    const upName = hEl(doc, 'span', 'ts-stg-t-name', up);
    // 准星（进攻类伏星，trap.when 不是"被攻击时"）：盖着时整个元素挪到 aimRect，这个子元素铺满画准星环 + 细十字（stage.css）
    const aimEl = hEl(doc, 'div', 'ts-stg-t-aim', el);
    hEl(doc, 'i', null, aimEl);
    traps.set(ref, { ref, pid, slot, el, face, glyph, emb, name, left, up, upName, aimEl, rect: null, key: null, lk: null, embCache: {}, style: 'guard', flipEnd: 0 });
  }
  function glyphEl(parent) {
    const s = sEl(doc, 'svg', { class: 'ts-stg-t-glyph', viewBox: '0 0 20 20' }, parent);
    sEl(doc, 'path', { d: TRAP_GLYPH }, s);
    return s;
  }

  /* ================= 敌人：按名单建 / 拆 ================= */
  function rosterKey(list) {
    let k = '';
    for (const e of list) k += e.id + ':' + e.key + ',';
    return k;
  }

  /** 敌人变体的个体微差种子（敌人变体 v1）：战斗种子 + 族名（FNV-1a）；同族按名单顺序给 vslot / vn（联机两端一致）。 */
  const famSeed = (seed, fam) => { let h = 2166136261; const t = (seed >>> 0) + '|' + fam; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  function rebuildEnemies(list, sc, seed) {
    const famN = Object.create(null), famI = Object.create(null);
    for (const e of list) { const f = familyOf(ENEMIES, e.key); famN[f] = (famN[f] || 0) + 1; }
    for (const rec of enemies) destroyEnemy(rec);
    enemies.length = 0;
    enemyById.clear();
    // 同一场里名单变了（积岩长出新浮岩）：带上一次的编队，活着的不挪、新来的接替死者的槽（formation.js 头注释）
    const form = formation(list, sc, prevForm);
    prevForm = form;
    list.forEach((e, idx) => {
      const slot = form.get(e.id);
      const dims = ECLS[slot.cls] || ECLS.M;
      // key = core 的敌人 key：骨骼演员按它查 ENEMY_ACTORS（cast.js）；灰盒只看 shape
      const ao = { doc, ref: e.id, kind: 'enemy', key: e.key, shape: slot.look.shape, dims, w, soulLift: UNIT.soulLift, ease: { in: T.easeIn, out: T.easeOut } };
      const fam = familyOf(ENEMIES, e.key);
      ao.vseed = famSeed(seed || 0, fam); ao.vslot = (famI[fam] = (famI[fam] || 0) + 1) - 1; ao.vn = famN[fam];   // 敌人变体：个体微差（stage_adapter → 渲染器 spawn）
      const actor = makeActor(ao);
      if (actor.el) L.l3.appendChild(actor.el);
      const rec = {
        id: e.id, idx, slot: slot.slot, cls: slot.cls, fig: slot.fig, actor, ao, hit: makeHit(e.id, actor),
        key: e.key, rect: { x: 0, y: 0, w: 0, h: 0 }, it: makeIntent(e.id), gz: makeGaze(e.id), mk: makeMarks(e.id), nm: makeName(e.id),
        ik: null, gk: null, mkk: null, plan: null, icons: {},
      };
      enemies.push(rec);
      enemyById.set(e.id, rec);
    });
    enemyOrder = enemies.slice().sort((a, b) => b.fig.y - a.fig.y);
  }

  function destroyEnemy(rec) {
    rec.actor.destroy();
    rec.hit.remove();
    rec.it.el.remove();
    rec.gz.g.remove();
    rec.mk.el.remove();
    rec.nm.el.remove();
  }

  /** 敌人名字（DOM 版：画质 low / 没有 WebGL 时看得见；世界层在画时是不可见代理，样式 stage.css .ts-stg-ename）。 */
  function makeName(id) {
    const el = hEl(doc, 'div', 'ts-stg-ename', L.intent);
    el.setAttribute('data-ts', 'ename');
    el.setAttribute('data-ref', id);
    const t = hEl(doc, 'span', null, el);
    const sub = hEl(doc, 'b', null, el);
    return { el, t, sub, k: null };
  }

  function makeIntent(id) {
    const el = hEl(doc, 'div', 'ts-stg-intent', L.intent);
    el.setAttribute('data-ts', 'intent');
    el.setAttribute('data-ref', id);
    const icon = hEl(doc, 'span', 'ts-stg-i-icon', el);
    const chg = hEl(doc, 'span', 'ts-stg-i-chg', el);
    chg.textContent = '✦';
    const num = hEl(doc, 'span', 'ts-stg-i-num', el);
    const tgt = hEl(doc, 'span', 'ts-stg-i-tgt', el);
    // 横扫 = 两颗识别色圆点（1P + 2P），比"两人"两个字省宽度、也不受最小字号限制；说明在悬停浮窗里
    const d1 = hEl(doc, 'i', 'ts-p1', tgt), d2 = hEl(doc, 'i', 'ts-p2', tgt);
    const tq = hEl(doc, 'b', null, tgt);
    const ext = hEl(doc, 'span', 'ts-stg-i-ext', el);
    // 悬停：招式名 + 目标说明 + 附带效果（关键词浮窗）。不发 HOVER（命中区留给出牌瞄准）
    // 触屏预留（规范 §9）：鼠标悬停照旧；触屏 / 笔长按 t4 = 显示并钉住，按别处收起
    bindInspect(el, () => onIntentEnter(id), () => onIntentLeave(id));
    // 点按意图牌 = 钉住这只敌人的连线；再点同一张或点空白处收起（规范 §11.2）
    el.addEventListener('click', () => { pinRef = pinRef === id ? null : id; refreshLines(); });
    // 蓄力：左端倒计时圆章 + 牌下进度条（data-charge 有值时显示，stage.css）
    const cd = hEl(doc, 'span', 'ts-stg-i-cd', el);
    const bar = hEl(doc, 'span', 'ts-stg-i-bar', el), barF = hEl(doc, 'i', null, bar);
    return { el, icon, chg, num, tgt, d1, d2, tq, ext, cd, barF };
  }

  function makeGaze(id) {
    const g = sEl(doc, 'g', { class: 'ts-stg-gz', 'data-ts': 'gaze', 'data-ref': id }, gGaze);
    const p = (cls, extra) => hide(sEl(doc, 'path', Object.assign({ class: cls }, extra), g));
    const q = { 'marker-end': 'url(#' + pfx + 'ar-q)' };
    const parts = {
      g,
      sw: [p('sw'), p('sw')],              // 横扫：来源 → 两人脚下
      // 深色衬线（--gaze-casing）：先画在彩线下面，重叠 / 交叉的两条线能分开（骨架 §7.2 gazeOutline）
      stemC: p('cs'), brC: [p('cs'), p('cs')], mC: p('cs'),
      stem: p('q'),                        // "？"：意图牌 → 分叉点
      br: [p('q', q), p('q', q)],          // "？"：分叉点 → 两人
      m: p('m'),                           // 点名（含"？"揭晓后的实线）
      fl: p('fl'),                         // "？"揭晓那一下：实线上叠一条识别色亮线闪一次（只在 play 里显示）
      qc: hide(sEl(doc, 'circle', { class: 'ts-stg-qc', r: 13 }, g)),
      qt: hide(sEl(doc, 'text', { class: 'ts-stg-qt' }, g)),
      qg: hide(sEl(doc, 'g', { class: 'ts-stg-qg' }, g)),   // 揭晓时滑向目标并淡出的"？"圈（只在 play 里显示）
    };
    parts.qt.textContent = '？';
    sEl(doc, 'circle', { class: 'ts-stg-qc', r: 13 }, parts.qg);
    sEl(doc, 'text', { class: 'ts-stg-qt' }, parts.qg).textContent = '？';
    return parts;
  }

  function makeMarks(id) {
    const el = hEl(doc, 'div', 'ts-stg-marks', L.l4);
    el.setAttribute('data-ts', 'marks');
    el.setAttribute('data-ref', id);
    const a = hEl(doc, 'span', 'ts-p1', el);
    const b = hEl(doc, 'span', 'ts-p2', el);
    return { el, a, b };
  }

  /* ================= 站位（本机或敌人名单变化时整体重排） ================= */
  function relayout(vm) {
    const sc = vm.scene;
    for (const pid of PIDS) {
      const f = sc.players[pid];
      players[pid].actor.place(f);
      const rg = sweepRing(f);
      const el = sweepEls[pid];
      w.attr(el, 'cx', rg.cx); w.attr(el, 'cy', rg.cy); w.attr(el, 'rx', rg.rx); w.attr(el, 'ry', rg.ry);
    }
    playerOrder = PIDS.slice().sort((a, b) => sc.players[b].y - sc.players[a].y);
    // 本机脚下识别色光圈
    const lr = localRing(sc.players[vm.local]);
    w.attr(ringEl, 'class', 'ts-stg-ring ts-' + vm.local);
    w.attr(ringEl, 'cx', lr.cx); w.attr(ringEl, 'cy', lr.cy); w.attr(ringEl, 'rx', lr.rx); w.attr(ringEl, 'ry', lr.ry);
    if (gs) gs.setDecal('ring', { kind: 'ring', x: lr.cx, y: lr.cy, rx: lr.rx, ry: lr.ry, color: gs.colors[vm.local], a: 0.95, line: 0.07, scenes: ['battle'] });
    // 伏星立牌：layout.trapRects 的结果（下标 = slot）
    for (const rec of trapList) {
      const r = sc.players[rec.pid].traps[rec.slot];
      rec.rect = r;   // 元素位置由 updateTrap 写（守护类 = 这个槽位矩形；准星类 = aimRect），同一次 update 里紧跟着跑
      // 牌名字号不再乘站位缩放（后排 ×0.92 在 1280×720 下会掉到 11px，低于下限）：字号统一走 --stg-trap-fs
    }
    // 星光连线（scene.link：两人胸口之间的二次贝塞尔；fx 的回响也沿它飞）
    const d = linkPath(sc.link);
    w.attr(linkGlow, 'd', d); w.attr(linkCore, 'd', d);
    // 敌人：站位不随本机变，但第一次 / 名单变化时要摆
    for (const rec of enemies) {
      const f = rec.fig;
      rec.actor.place(f);
      placeHit(rec, f, 0);
    }
    relayoutHeads(vm);
  }

  /* 敌人头顶一列（名字 + 意图牌 + 胸口星痕）：只在存活敌人之间避让，避免同槽位死去的部件（如浮岩）把新长出的部件意图顶飞；
   * 部件敌人的名字仅悬停可见，不计入彼此避让包围盒，避免无端把意图顶高。 */
  function relayoutHeads(vm) {
    const sc = vm.scene;
    const heads = [];
    for (const rec of enemies) {
      const f = rec.fig;
      const iw = rec.cls === 'B' ? HUD.intent.bossW : HUD.intent.w, ih = HUD.intent.h;
      const hd = restPt(rec.actor, 'head', f.head);
      const e = vm.state && vm.state.enemies ? vm.state.enemies[rec.idx] : null;
      const lb = enemyLabel(e), part = !!(e && e.part), fs = part || rec.cls === 'S' ? NAME_FS_S : NAME_FS;
      const nw = nameW(lb.text + lb.sub, fs), nh = fs + 8;
      let it, nm;
      if (!part) { nm = { x: hd.x - nw / 2, y: hd.y - NAME_GAP - nh, w: nw, h: nh }; it = { x: hd.x - iw / 2, y: nm.y - NAME_GAP - CHG_H - ih, w: iw, h: ih }; }
      else { it = { x: hd.x - iw / 2, y: hd.y - HUD.intent.gap - CHG_H - ih, w: iw, h: ih }; nm = { x: hd.x - nw / 2, y: it.y - NAME_GAP - nh, w: nw, h: nh }; }
      rec.nmFs = fs; rec.nmHover = part;
      if (!e || e.alive) heads.push({ rec, it, nm, foot: f.y, part });
    }
    const box = (b) => {
      if (b.part) return { x: b.it.x, y: b.it.y, w: b.it.w, h: b.it.h };
      const x0 = Math.min(b.it.x, b.nm.x), y0 = Math.min(b.it.y, b.nm.y);
      return { x: x0, y: y0, w: Math.max(b.it.x + b.it.w, b.nm.x + b.nm.w) - x0, h: Math.max(b.it.y + b.it.h, b.nm.y + b.nm.h) - y0 };
    };
    const shift = (b, dx, dy) => { b.it.x += dx; b.it.y += dy; b.nm.x += dx; b.nm.y += dy; };
    heads.sort((a, b) => b.foot - a.foot);   // 前排先定，后排的头顶块碰到就往上让
    for (let i = 1; i < heads.length; i++) {
      for (let pass = 0; pass < 3; pass++) {
        const a = box(heads[i]);
        const o = heads.slice(0, i).map(box).find((q) => a.x < q.x + q.w + 4 && a.x + a.w > q.x - 4 && a.y < q.y + q.h + 4 && a.y + a.h > q.y - 4);
        if (!o) break;
        shift(heads[i], 0, o.y - 4 - (a.y + a.h));
      }
    }
    for (const b of heads) {
      const a = box(b), q = placeIntent(a, sc);
      shift(b, q.x - a.x, q.y - a.y);
      const rec = b.rec, f = rec.fig, iw = b.it.w, ih = b.it.h;
      const ch = restPt(rec.actor, 'chest', f.chest);
      // 意图牌矩形（设计坐标）：凝视线从它的顶边中点出发，别的敌人的线要绕开它；悬停浮窗也贴着它
      rec.itRect = { x: r1(b.it.x), y: r1(b.it.y), w: iw, h: ih };
      rec.nmRect = { x: r1(b.nm.x), y: r1(b.nm.y), w: b.nm.w, h: b.nm.h };
      rec.from = { x: r1(rec.itRect.x + iw / 2), y: rec.itRect.y };
      w.style(rec.it.el, 'left', rec.itRect.x + 'px');
      w.style(rec.it.el, 'top', rec.itRect.y + 'px');
      w.style(rec.it.el, 'width', iw + 'px');
      w.style(rec.it.el, 'height', ih + 'px');
      w.style(rec.nm.el, 'left', rec.nmRect.x + 'px');
      w.style(rec.nm.el, 'top', rec.nmRect.y + 'px');
      w.style(rec.nm.el, 'width', rec.nmRect.w + 'px');
      w.style(rec.nm.el, 'height', rec.nmRect.h + 'px');
      w.style(rec.nm.el, 'font-size', rec.nmFs + 'px');
      const dy = rec.cls === 'B' ? MARKS.bossDy : 0;
      w.style(rec.mk.el, 'left', r1(ch.x - MARKS.w / 2) + 'px');
      w.style(rec.mk.el, 'top', r1(ch.y - MARKS.h / 2 + dy) + 'px');
      rec.gk = null;   // 两人前后排对调了，凝视线重画
    }
  }

  /** 头顶名字显不显示：活着的敌人都显示；部件敌人（灯笼、光点、冰甲、孢囊…）只在指着它、瞄准它、看它的意图牌时显示。 */
  function nameOn(rec, e, vm, aimTgt) {
    if (!e || !e.alive || !rec.nmRect) return false;
    if (!rec.nmHover) return true;
    return vm.hover === e.id || aimTgt === e.id || intentHover === e.id;
  }

  /* 意图牌避让顶上的常驻界面（战斗视觉岗 2026-11-21，制作人反馈 #5）：意图牌贴演员实际的头顶锚点（不按体型写死），
   * 和顶栏（遭遇名 / 局内信息条 / 回合 / 设置）、搭档面板、星位盘面板相交时横向挪开（往画面中线那边），挪不开就压到挡板下面；不出画面。 */
  function placeIntent(r, sc) {
    const G = 6, side = sc && sc.pside === 'R' ? HUD.partnerR : HUD.partnerL;
    // 顶栏左段的战斗遗物排（局内 UI 岗 2026-11-22，.rn-bbar[data-ts=runBattleBar]，x 24–约 640、y 8–52）：头顶块要么在 y ≥ 58，要么 x ≥ 700
    const B = [HUD.floor, HUD.relics, { x: 24, y: 0, w: 676 - 24, h: 52 }, HUD.round, HUD.sysbtn, side, { x: CPANEL.x, y: 0, w: CPANEL.w, h: CPANEL.y + CPANEL_H }];
    const hit = (q) => B.find((b) => q.x < b.x + b.w + G && q.x + q.w > b.x - G && q.y < b.y + b.h + G && q.y + q.h > b.y - G);
    let q = { x: Math.max(4, Math.min(1596 - r.w, r.x)), y: Math.max(4, r.y), w: r.w, h: r.h };
    for (let i = 0; i < 4; i++) {
      const b = hit(q);
      if (!b) break;
      const toL = q.x + q.w / 2 > 800;   // 右半边往左挪，左半边往右挪
      const nx = toL ? b.x - G - q.w : b.x + b.w + G;
      if (nx >= 4 && nx + q.w <= 1596 && Math.abs(nx - q.x) <= q.w) q = { x: nx, y: q.y, w: q.w, h: q.h };
      else q = { x: q.x, y: b.y + b.h + G, w: q.w, h: q.h };
    }
    return { x: r1(q.x), y: r1(q.y), w: q.w, h: q.h };
  }

  /* ================= update：只按 vm 写变化值 ================= */
  function update(vm) {
    if (!mounted || !vm || !vm.state || !vm.scene) return;
    const st = vm.state, sc = vm.scene;
    lastVm = vm;
    { const bk = st.enc + '|' + st.seed; if (bk !== actBk) { actBk = bk; applyCfgAct(); } }   // 新的一场但 battleStart 没演（页面隐藏时读档接着打：开局演出被重放作废）：补一次本幕
    if (cast) {
      cast.sync(vm);                  // 演出速度 → 演员渲染器（值没变时渲染器自己跳过）
      // 按角色认人（局内选角可能把火枪少女排在 1P）：该用的演员变了就原地换，并整体重排一次
      for (const pid of PIDS) {
        const p = st.players[pid], rec = players[pid];
        if (!p || !rec) continue;
        const want = cast.heroFor(pid, p.name, cfgChars);
        if (want !== cast.idOf(rec.ao)) { rec.ao = Object.assign({}, rec.ao, { actorId: want }); replaceActor(rec, pid); layoutK = null; dayK[pid] = ''; }
      }
    }
    const list = st.enemies || EMPTY;
    const rk = rosterKey(list);
    if (rk !== rosterK) {
      const prevIds = rosterK === null ? null : new Set(enemies.map((r) => r.id));
      rebuildEnemies(list, sc, st.seed); rosterK = rk; layoutK = null;
      if (cast && cast.loading && L.l3 && !L.l3.getAttribute('data-actors')) {   // 这一场的敌人模板还在载（按需加载）：灰盒先藏，载完或 3 秒兜底后露出
        w.attr(L.l3, 'data-actors', 'loading');
        if (revealT) clearTimeout(revealT);
        revealT = setTimeout(revealGrey, 3000);
      }
      // 战斗中新生成、且 rig 带 transform 的首领（衡的两半倒下 → 合衡）补播一次登场过渡（第二幕技术美术 2026-11-21）；部件敌人没有 transform，不播
      if (prevIds && cast && vm.speed > 0) for (const rec of enemies) {
        const e = list[rec.idx], a = rec.actor && rec.actor.actor;
        if (!prevIds.has(rec.id) && e && e.alive && a && a.hasAction && a.hasAction('transform')) rec.actor.act('transform', {}).catch(reportErr);
      }
    }
    // 首领阶段二换造型：要在摆位之前换，意图牌 / 星痕牌才会按新造型的静止锚点重摆
    if (cast) for (const rec of enemies) if (phaseSwap(rec, list[rec.idx], vm)) layoutK = null;
    const lk = vm.local + '|' + rk;
    if (lk !== layoutK) {
      const switched = layoutK !== null && lastLocal !== null && lastLocal !== vm.local;
      relayout(vm); layoutK = lk;
      if (switched) switchFade(vm);
      lastLocal = vm.local;
    }

    const aim = vm.aim || null;
    const aimTgt = aim ? aim.target : null;
    const legal = aim && aim.legal ? aim.legal : EMPTY;
    const alive = (pid) => !!(st.players[pid] && !st.players[pid].down);
    const strong = st.phase === 'enemy';

    // 玩家：姿势 / 高亮 / 命中区（星魂时随上浮）
    for (const pid of PIDS) {
      const p = st.players[pid], rec = players[pid];
      if (!p) continue;
      rec.actor.setPose(p.down ? 'down' : p.ready ? 'ready' : 'idle');
      rec.actor.setHighlight(hlOf(pid, st, aimTgt, legal));
      placeHit(rec, sc.players[pid], p.down ? UNIT.soulLift : 0);
    }

    if (gs) lifeReact(vm, st);

    // 敌人：姿势 / 高亮 / 意图牌 / 凝视线 / 星痕
    sweepNeed.p1 = false; sweepNeed.p2 = false;
    let ak = '';                                  // 谁还活着（凝视线与头顶排布随它变）
    for (const rec of enemies) { const e = list[rec.idx]; ak += e && e.alive ? '1' : '0'; }
    const aliveChanged = aliveK !== '' && ak !== aliveK;
    aliveK = ak;
    if (aliveChanged) relayoutHeads(vm);
    dimRef = st.phase === 'player' ? hoverEnemy(vm.hover) : null;
    chargeDirty = false;
    for (const rec of enemies) updateEnemy(rec, list[rec.idx], vm, alive, strong, aimTgt, legal);
    if (chargeDirty) refreshLines();   // 蓄力到了 / 过了出手轮：目标连线常驻与否跟着变
    dayFace(vm, st);
    syncLines(st);
    for (const pid of PIDS) w.attr(sweepEls[pid], 'display', sweepNeed[pid] ? null : 'none');
    w.attr(gSweep, 'data-strong', strong ? '' : null);

    // 伏星位
    for (const rec of trapList) updateTrap(rec, st, vm, aim);

    // 聚焦圈：本机正在瞄准的单位脚下，本机色虚线
    let ff = null;
    if (aimTgt && aimTgt.indexOf('#') < 0 && isAliveRef(st, aimTgt)) ff = figOf(aimTgt);
    if (ff) {
      const fr = focusRing(ff);
      w.attr(focusEl, 'class', 'ts-stg-focus ts-' + vm.local);
      w.attr(focusEl, 'cx', fr.cx); w.attr(focusEl, 'cy', fr.cy); w.attr(focusEl, 'rx', fr.rx); w.attr(focusEl, 'ry', fr.ry);
    }
    w.attr(focusEl, 'display', ff ? null : 'none');

    if (wOn) syncWorld(vm);

    // 指着的敌人死了：补一条 HOVER null（下一个微任务里发，避免在 update 里重入控制器）
    if (hoverRef && enemyById.has(hoverRef) && !isAliveRef(st, hoverRef)) {
      hoverRef = null;
      Promise.resolve().then(() => emit(UI.HOVER, { ref: null }));
    }
  }

  /* ================= 生动性反应（统一渲染 v1；只用现有骨骼，一次性缓动，不常驻帧）================= */
  const prevPrep = { p1: null, p2: null }, prevReady = { p1: false, p2: false };
  let reactInit = false;
  const RP = { x: 0, y: 0 };
  function lifeReact(vm, st) {
    const playerTurn = st.phase === 'player';
    // 备战：本机选中了一张攻击牌 → 身体前倾、头朝目标（指着谁朝谁，没指就朝敌群中心）
    let ex = 0, ey = 0, en = 0;
    for (const rec of enemies) { const e = st.enemies[rec.idx]; if (e && e.alive) { ex += rec.fig.chest.x; ey += rec.fig.chest.y; en++; } }
    for (const pid of PIDS) {
      const rec = players[pid], p = st.players[pid], a = rec && rec.actor;
      if (!a || !a.react || !p) continue;
      const pr = vm.prep ? vm.prep[pid] : null, def = pr ? cardDef(pr.id) : null;
      const on = playerTurn && pid === vm.local && !p.down && !!def && def.type === 'attack' && en > 0;
      let tx = en ? ex / en : 1200, ty = en ? ey / en : 480;
      const at = vm.aim && vm.aim.pid === pid ? vm.aim.target : null;
      if (at && enemyById.has(at)) { const f = enemyById.get(at).fig; tx = f.chest.x; ty = f.chest.y; }
      a.react('aim', { on, x: tx, y: ty });
      // 低血量：呼吸变重（≤ 30%）
      a.react('vitals', { low: !p.down && p.maxHp > 0 && p.hp / p.maxHp <= 0.3 });
    }
    // 搭档"预备"（选了牌，头顶出现预备中）或"已准备"出现的那一下：另一人看一眼、点头
    for (const pid of PIDS) {
      const p = st.players[pid];
      const uid = vm.prep && vm.prep[pid] ? vm.prep[pid].uid : null, ready = !!(p && p.ready);
      const fresh = reactInit && ((uid && uid !== prevPrep[pid]) || (ready && !prevReady[pid]));
      prevPrep[pid] = uid; prevReady[pid] = ready;
      if (!fresh || !p || p.down) continue;
      const mate = pid === 'p1' ? 'p2' : 'p1', m = st.players[mate], ma = players[mate] && players[mate].actor;
      if (!m || m.down || !ma || !ma.react || st.acting === mate) continue;
      if (anchor(pid, 'chest', RP)) ma.react('glance', { x: RP.x, y: RP.y });
    }
    reactInit = true;
  }

  /* ================= 动作带光：出招 / 受击 / 引爆 / 星痕 = 瞬时点光（统一光照里照亮出手者、目标与地面）================= */
  const LA = { x: 0, y: 0 }, LF = { x: 0, y: 0 };
  function mixc(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  function pulseLight(ref, part, o) {
    if (!gs || !anchor(ref, part, LA)) return;
    const gy = anchor(ref, 'foot', LF) ? LF.y : LA.y + 110;
    gs.light({ x: LA.x, y: LA.y, gy, color: o.color, k: o.k, r: o.r, dur: o.dur });
  }
  /** 命中光按导演的命中档（规范 §1.3）：档越高越亮越大越久；顿帧期间光保持（dur 加上顿帧）。非攻击伤害（荆棘、直接）减半。 */
  function lightOnDamage(ev, tier, stop) {
    if (!gs || !ev.target || !tier) return;
    const C = gs.colors, fromP = ev.src === 'p1' || ev.src === 'p2';
    const col = fromP ? mixc(C[ev.src], C.hit, 0.35) : mixc(C.slash, C.hit, 0.4);
    const H = HIT[tier].light, blocked = !(ev.hpLoss > 0);
    const k = (ev.kind === 'attack' ? 1 : 0.5) * (blocked ? 0.55 : 1) * H.k;
    pulseLight(ev.target, 'hit', { color: col, k, r: H.r, dur: H.dur + stop });
    // 远程出手者（火枪少女）：枪口火也是一盏光，照亮她自己
    const sa = fromP && players[ev.src] ? players[ev.src].actor : null;
    if (sa && sa.ranged && ev.kind === 'attack' && (ev.hit | 0) <= 1) pulseLight(ev.src, 'muzzle', { color: mixc(C.slash, C.hit, 0.2), k: 0.9, r: 200, dur: 200 });
  }

  let aliveK = '', dimRef = null;
  /** 正被悬停的敌人（单位本身或它的意图牌）：其它敌人的凝视线降到 --stg-gaze-dim。 */
  function hoverEnemy(h) {
    if (intentHover) return intentHover;
    return h && enemyById.has(h) ? h : null;
  }
  /** 别的存活敌人的意图牌矩形（凝视线要绕开的障碍）。 */
  function obstaclesFor(rec, st) {
    const out = [];
    for (const o of enemies) {
      if (o === rec || !o.itRect) continue;
      const e = st.enemies[o.idx];
      if (e && e.alive) out.push(o.itRect);
    }
    return out;
  }

  function hlOf(ref, st, aimTgt, legal) {
    if (st.acting === ref) return 'acting';
    if (aimTgt === ref) return 'targeted';
    if (legal.indexOf(ref) >= 0) return 'targetable';
    return null;
  }

  function isAliveRef(st, ref) {
    const rec = enemyById.get(ref);
    if (rec) { const e = st.enemies[rec.idx]; return !!(e && e.alive); }
    const p = st.players[ref];
    return !!(p && !p.down);
  }

  /** 环暮的昼面朝向（core e.day = 朝昼面的那名玩家）：
   *  ① 演员整体着色：昼面那人罩一层暖光（灯火色）、夜面那人一层淡冷光（setTint，玩家演员平时不用这个通道）；晨昏线成立（dayOff，本回合昼鳞失效）时暖光减半；
   *  ② 全局舞台地面贴花（脚下一小团光斑，加法，亮底上很淡，只做衬托）。值变才写；没有环暮 / 倒下 / 没有舞台时撤掉。
   *  第二幕技术美术 2026-11-21：只用地面贴花时白瓷平台上几乎看不见（加法在亮底上洗白，美术坑 #9），主提示放到人物着色上。 */
  const DAY_COL = mixRgb(hexRgb(PALETTE.global.gold), hexRgb(PALETTE.acts['2'].pal.platWrap), 0.3), NIGHT_COL = mixRgb(hexRgb(PALETTE.acts['2'].pal.shadow), hexRgb(PALETTE.global.porc), 0.5);
  const DAY_TINT = mixRgb(hexRgb(PALETTE.global.core), hexRgb(PALETTE.global.gold), 0.55), NIGHT_TINT = mixRgb(hexRgb(PALETTE.global.porc), hexRgb(PALETTE.acts['2'].pal.skyTop), 0.6);
  const dayK = { p1: '', p2: '' };
  function dayFace(vm, st) {
    const e = st.enemies.find((x) => x.key === 'huanmu' && x.alive);
    const day = e && (e.day === 'p1' || e.day === 'p2') ? e.day : null;
    for (const pid of PIDS) {
      const f = day && vm.scene.players[pid] && st.players[pid] && !st.players[pid].down ? vm.scene.players[pid] : null;
      const isDay = pid === day, k = f ? (isDay ? (e.dayOff ? 'd2' : 'd') : 'n') : '';
      const a = players[pid] && players[pid].actor && players[pid].actor.actor;
      if (k !== dayK[pid]) {
        dayK[pid] = k;
        if (a && a.setTint) {
          if (!k) a.setTint(0, 0, 0, 0);
          else if (isDay) a.setTint(DAY_TINT[0], DAY_TINT[1], DAY_TINT[2], e.dayOff ? 0.09 : 0.18);
          else a.setTint(NIGHT_TINT[0], NIGHT_TINT[1], NIGHT_TINT[2], 0.14);
        }
      }
      if (!gs) continue;
      if (!f) { gs.setDecal('dayface:' + pid, null); continue; }
      const lr = localRing(f);
      gs.setDecal('dayface:' + pid, { kind: 'glow', x: lr.cx, y: lr.cy, rx: lr.rx * 1.25, ry: lr.ry * 1.25, color: isDay ? DAY_COL : NIGHT_COL, a: isDay ? (e.dayOff ? 0.4 : 0.78) : 0.45, scenes: ['battle'] });
    }
  }

  function updateEnemy(rec, e, vm, alive, strong, aimTgt, legal) {
    if (!e) return;
    const st = vm.state;
    rec.actor.setPose(e.alive ? 'idle' : 'dead');
    if (rec.actor.setPhase) rec.actor.setPhase(e.phase | 0);   // 首领阶段二：骨骼演员暖色辉光 + 动作加速（值没变不写）
    if (rec.actor.setMode) rec.actor.setMode(e.alive && e.high ? 'high' : null);   // 苍翼高空姿态（core 状态 high；值没变不写）
    if (rec.actor.setLevel) { const lv = bossLevel(e, st); if (lv !== null) { rec.actor.setLevel(lv, !rec.lvInit); rec.lvInit = true; } }   // 千灯灯数 / 衡的秤倾（第一次直接到位）
    rec.actor.setHighlight(e.alive ? hlOf(e.id, st, aimTgt, legal) : null);
    const iv = e.alive ? e.intent || null : null;
    // 意图牌
    const icon = ctx.services && ctx.services.icon;
    const ik = intentKey(iv, !!icon);
    if (ik !== rec.ik) { rec.ik = ik; drawIntent(rec, iv, icon); }
    // 蓄力技（倒计时 / 打断进度；DOM 版画在意图牌上，世界层见 syncWorld）。特效钩子：gs.vfx.chargeTell(eid, info|null)（特效岗实现聚光 / 地面预警圈，值变了才调）
    const ch = chargeOf(st, e, ctx.rules);
    rec.ch = ch;
    const bk = ch && ch.n === 1 ? ch.conds.find((c) => c.kind === 'break') : null;
    const chk = ch ? ch.n + '|' + ch.target + '|' + (bk ? bk.cur + '/' + bk.need : '-') : '';
    if (chk !== rec.chk) {
      rec.chk = chk; chargeDirty = true;
      const I = rec.it;
      w.attr(I.el, 'data-charge', ch ? String(ch.n) : null);
      w.text(I.cd, ch ? String(ch.n) : '');
      w.style(I.barF, 'transform', 'scaleX(' + (ch ? (bk ? Math.min(1, bk.cur / bk.need) : (3 - ch.n) / 2) : 0) + ')');
      if (gs && gs.vfx && typeof gs.vfx.chargeTell === 'function') { try { gs.vfx.chargeTell(e.id, ch ? { n: ch.n, move: ch.move, target: ch.target, dmg: ch.dmg, final: ch.n === 1 } : null); } catch (err) { reportErr(err); } }
    }
    // 头顶名字（DOM 版；部件只在悬停 / 瞄准 / 看它的意图牌时出现）
    const lb = enemyLabel(e), nOn = nameOn(rec, e, vm, aimTgt);
    const nk = nOn ? lb.text + '|' + lb.sub : '';
    if (nk !== rec.nm.k) { rec.nm.k = nk; w.attr(rec.nm.el, 'hidden', nOn ? null : ''); w.text(rec.nm.t, nOn ? lb.text : ''); w.text(rec.nm.sub, nOn ? lb.sub : ''); }
    // 凝视线（目标、候选、本机站位、谁还活着变了才重画）
    const gk = iv && iv.target
      ? iv.target + '|' + (iv.cands ? iv.cands.join('.') : '') + '|' + vm.local + '|' + (alive('p1') ? 1 : 0) + (alive('p2') ? 1 : 0) + '|' + aliveK
      : '';
    if (gk !== rec.gk) { rec.gk = gk; drawGaze(rec, iv, vm.scene, alive, obstaclesFor(rec, st)); }
    if (rec.plan && rec.plan.kind === 'sweep' && wantLines(rec.id, st)) for (const pid of rec.plan.pids) sweepNeed[pid] = true;   // 横扫地环也只在显示连线时出现
    w.attr(rec.gz.g, 'data-strong', strong ? '' : null);
    w.attr(rec.gz.g, 'data-acting', st.acting === e.id ? '' : null);
    w.attr(rec.gz.g, 'data-dim', dimRef && dimRef !== e.id ? '' : null);
    // 星痕层数
    const m = e.marks || ZERO;
    const mk = e.alive ? (m.p1 | 0) + '|' + (m.p2 | 0) : '-';
    if (mk !== rec.mkk) { rec.mkk = mk; drawMarks(rec, e.alive, m); }
  }

  function drawIntent(rec, iv, icon) {
    const I = rec.it;
    if (!iv && intentHover === rec.id) onIntentLeave(rec.id);   // 出手完 / 死亡时意图牌收起：浮窗跟着收
    w.attr(I.el, 'hidden', iv ? null : '');
    w.attr(I.el, 'data-target', iv ? iv.target || '' : null);
    if (!iv) return;
    const kind = iv.frozen ? 'frozen' : iv.kind || 'none';
    if (icon) {
      let el = rec.icons[kind];
      if (!el) { el = icon(kind, { size: 22 }); rec.icons[kind] = el; }
      w.child(I.icon, el);
    } else {
      w.text(I.icon, KIND_GLYPH[kind] || '');
    }
    w.attr(I.chg, 'hidden', iv.charged ? null : '');
    w.text(I.num, intentNumber(iv));
    const t = iv.target || '';
    const cls = t === 'p1' || t === 'p2' ? 'ts-stg-i-tgt dot ts-' + t : t === '?' ? 'ts-stg-i-tgt q' : t === 'both' ? 'ts-stg-i-tgt both' : 'ts-stg-i-tgt';
    w.attr(I.tgt, 'class', cls);
    w.text(I.tq, t === '?' ? '？' : '');
    w.attr(I.tgt, 'hidden', t ? null : '');
    // 附带效果（虚弱、少抽…）的小图标：最多两个，只在有图标服务时画
    const ex = icon && iv.extra && iv.extra.length ? iv.extra.slice(0, 2) : EMPTY;
    if (ex.length) {
      const list = ex.map((k) => rec.icons['x:' + k] || (rec.icons['x:' + k] = icon(k, { size: 14 })));
      w.children(I.ext, ex.join('.'), list);
    }
    w.attr(I.ext, 'hidden', ex.length ? null : '');
  }

  function drawGaze(rec, iv, sc, alive, obs) {
    const G = rec.gz;
    const plan = gazePlan(iv, rec.from || rec.fig.head, sc.players, sc.P.gazeLift, alive, obs);
    rec.plan = plan;
    if (plan.kind === 'fork') rec.fork = plan.fork;   // 揭晓那一下"？"圈从这里滑向被打者
    w.attr(G.g, 'data-target', iv && iv.target ? iv.target : null);
    // 点名 / 揭晓后的实线（下面垫一条深色衬线）
    const line = plan.kind === 'line';
    if (line) {
      w.attr(G.m, 'd', plan.d);
      w.attr(G.mC, 'd', plan.d);
      w.attr(G.m, 'class', 'm ts-' + plan.target);
      w.attr(G.m, 'marker-end', 'url(#' + pfx + 'ar-' + plan.target + ')');
    }
    w.attr(G.m, 'display', line ? null : 'none');
    w.attr(G.mC, 'display', line ? null : 'none');
    // 凝视：？（白色虚线分叉）
    const fork = plan.kind === 'fork';
    if (fork) {
      w.attr(G.stem, 'd', plan.stem);
      w.attr(G.stemC, 'd', plan.stem);
      w.attr(G.qc, 'cx', plan.fork.x); w.attr(G.qc, 'cy', plan.fork.y);
      w.attr(G.qt, 'x', plan.fork.x); w.attr(G.qt, 'y', plan.fork.y);
    }
    w.attr(G.stem, 'display', fork ? null : 'none');
    w.attr(G.stemC, 'display', fork ? null : 'none');
    w.attr(G.qc, 'display', fork ? null : 'none');
    w.attr(G.qt, 'display', fork ? null : 'none');
    for (let i = 0; i < 2; i++) {
      const b = fork ? plan.branches[i] : null;
      if (b) { w.attr(G.br[i], 'd', b.d); w.attr(G.brC[i], 'd', b.d); }
      w.attr(G.br[i], 'display', b ? null : 'none');
      w.attr(G.brC[i], 'display', b ? null : 'none');
    }
    // 横扫：来源 → 存活者脚下（椭圆由 update 合并画）
    for (let i = 0; i < 2; i++) {
      const s = plan.kind === 'sweep' ? plan.links[i] : null;
      if (s) w.attr(G.sw[i], 'd', s.d);
      w.attr(G.sw[i], 'display', s ? null : 'none');
    }
  }

  function drawMarks(rec, alive, m) {
    const M = rec.mk;
    w.attr(M.el, 'hidden', alive ? null : '');
    if (!alive) return;
    const a = m.p1 | 0, b = m.p2 | 0;
    w.attr(M.el, 'data-p1', a); w.attr(M.el, 'data-p2', b);
    w.text(M.a, '✦' + a); w.text(M.b, '✦' + b);
    w.attr(M.a, 'data-zero', a ? null : ''); w.attr(M.b, 'data-zero', b ? null : '');
  }

  function updateTrap(rec, st, vm, aim) {
    const p = st.players[rec.pid];
    const t = p && p.traps ? p.traps[rec.slot] || null : null;
    // 伏星位数按规则（进阶可改成每人 1 个：state.rules.trapSlots）；超出的位不画、不接指针
    const nSlots = st.rules && st.rules.trapSlots != null ? st.rules.trapSlots | 0 : TRAP.dx.length;
    rec.off = rec.slot >= nSlots;
    w.attr(rec.el, 'hidden', rec.off ? '' : null);
    rec.cur = t; rec.hov = vm.hover === rec.ref;
    // 立牌样式按卡牌数据 trap.when（不按角色）：守护类（被攻击时）= 身前立牌；进攻 / 回合 / 击杀触发类 = 侧前方偏高的准星。
    // 翻开之后槽位空了也保留上一次的样式和位置（翻开演出的尾巴、特效从准星朝目标拉瞄准线都要用）
    if (t) rec.style = trapStyle(t.id);
    rec.arect = aimRect(rec, vm.scene);
    w.attr(rec.el, 'data-kind', rec.style);
    placeTrap(rec);
    // 剩余回合点（selectors.trapView：由 age 与 rules.trapKeep 算，界面不另算）
    const tv = t && ctx.rules && ctx.rules.trapView ? ctx.rules.trapView(st, rec.ref) : null;
    const left = tv ? Math.min(2, tv.left) : -1;
    if (left !== rec.lk) { rec.lk = left; w.attr(rec.el, 'data-left', left >= 0 ? left : null); }
    const key = t ? t.uid + '|' + t.id + '|' + t.by : '';
    if (key !== rec.key) {
      rec.key = key;
      w.attr(rec.el, 'data-st', t ? 'down' : 'empty');
      w.attr(rec.el, 'data-card', t ? t.id : null);
      w.attr(rec.el, 'data-by', t ? t.by : null);
      if (t) {
        // 边框 = 盖牌人色；空了也保留上一次的颜色类，翻开演出的尾巴还要用（空位样式不读 --pc）
        w.attr(rec.el, 'class', 'ts-stg-trap ts-' + t.by);
        const nm = cardName(t.id);
        w.text(rec.name, nm); w.text(rec.upName, nm);
        // 卡的纹章：cards 若提供 services.emblem(id) 就用它（与卡面同一套），否则用伏星四角星 + 牌名
        const emb = ctx.services && ctx.services.emblem;
        const el = emb ? rec.embCache[t.id] || (rec.embCache[t.id] = emb(t.id, { size: 'trap' })) : null;
        w.child(rec.emb, el || null);
        w.attr(rec.emb, 'hidden', el ? null : '');
        w.attr(rec.glyph, 'display', el ? 'none' : null);
      }
    }
    w.attr(rec.el, 'data-hover', vm.hover === rec.ref ? '' : null);
    rec.aimK = trapAim(rec, st, aim);
    w.attr(rec.el, 'data-aim', rec.aimK);
  }

  /** 瞄准伏星牌时：合法角色的"将占的那一格"虚线描边，正指着的那一格实线。
   *  将占哪一格来自 vm.aim.slots（= selectors.cardTargets 的 slots，与 setTrap 的"第一个空位"同一份规则），界面不另算。 */
  function trapAim(rec, st, aim) {
    if (!aim || aim.kind !== 'trapOwner' || !aim.slots || !aim.legal || aim.legal.indexOf(rec.pid) < 0) return null;
    if (aim.slots[rec.pid] !== rec.slot) return null;
    const t = aim.target;
    return t && (t === rec.pid || t.indexOf(rec.pid + '#') === 0) ? 'target' : 'legal';
  }

  function cardDef(id) { const C = ctx && ctx.data && ctx.data.CARDS; return (C && C[id]) || null; }
  /** 伏星立牌样式：卡牌数据 trap.when 是"被攻击时"（attacked / attackedSingle）= 'guard'（身前立牌，替人挡）；其余（holderAttack 身前角色出手后、
   *  turnStart / enemyTurn 回合开始、enemyDeath 击杀…）= 'aim'（准星）。缺数据按守护类。 */
  const GUARD_WHEN = new Set(['attacked', 'attackedSingle']);
  function trapStyle(id) { const d = cardDef(id), wn = d && d.trap && d.trap.when; return !wn || GUARD_WHEN.has(wn) ? 'guard' : 'aim'; }
  /** 准星的位置：持有者胸口侧前方偏高、朝敌人一侧（两个位前后错开），直径 36 × 站位缩放；设计坐标。 */
  /** 伏星元素的位置：守护类 / 空位 = 槽位矩形；准星类盖着（或翻开演出还没完）= aimRect。vrect = 可点 / 悬停的矩形。
   *  翻开尾巴里槽位已清空：元素留在准星处演完（data-flip 藏掉空位刻线），flipTrap 结束时再调一次放回槽位（一次性，不是循环）。 */
  function placeTrap(rec) {
    const aimOn = rec.style === 'aim' && !!rec.arect;
    const tail = aimOn && !rec.cur && nowMs() < rec.flipEnd;
    rec.vrect = aimOn && rec.cur ? rec.arect : rec.rect;
    const r = aimOn && (rec.cur || tail) ? rec.arect : rec.rect;
    w.attr(rec.el, 'data-flip', tail ? '' : null);
    if (!r) return;
    w.style(rec.el, 'left', r1(r.x) + 'px'); w.style(rec.el, 'top', r1(r.y) + 'px');
    w.style(rec.el, 'width', r1(r.w) + 'px'); w.style(rec.el, 'height', r1(r.h) + 'px');
  }
  function aimDir(rec) { const sc = sceneNow(), f = sc && sc.players ? sc.players[rec.pid] : null; return f && f.face < 0 ? -1 : 1; }
  function nowMs() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function aimRect(rec, sc) {
    const f = sc && sc.players ? sc.players[rec.pid] : null;
    if (!f || !f.chest) return null;
    const dir = f.face || 1, k = f.s || 1, D = 36 * k;
    const cx = r1(f.chest.x + dir * (88 + 44 * rec.slot) * k), cy = r1(f.chest.y - (34 - 30 * rec.slot) * k);
    return { x: r1(cx - D / 2), y: r1(cy - D / 2), w: r1(D), h: r1(D), cx, cy };
  }
  /** 立牌上的牌名：竖排两个字（34×46 的立牌放不下更多；完整卡面由 cards 在悬停时显示）。 */
  function cardName(id) {
    const d = cardDef(id);
    return Array.from((d && d.name) || '伏星').slice(0, 2).join('');
  }

  /* ================= 世界层同步（GPU）：update 末尾把意图牌 / 星痕层数 / 伏星位 / 刻环推给 world =================
   * world.set 浅比较，值没变不重建；读数锚槽位（意图牌按静止站位），图形锚身体（星痕牌、刻环带 follow：跟着前冲走）。
   * 动画（意图牌浮现 / 数字弹 / 揭晓、星痕弹、伏星盖下 / 翻开 / 热座淡入）在 play 里另起（world.play）。 */
  const RING_W = { aim: 3, targeted: 2, legal: 1.5, acting: 2 };
  let markZero = 0.35;
  function syncWorld(vm, noRecheck) {
    if (!wv || !wOn || !vm || !vm.state) return;
    const st = vm.state, sc = vm.scene;
    const aim = vm.aim || null, aimTgt = aim ? aim.target : null, legal = aim && aim.legal ? aim.legal : EMPTY;
    const keep = new Set();
    for (const rec of enemies) {
      const e = st.enemies[rec.idx], alive = !!(e && e.alive);
      const iv = alive ? e.intent || null : null;
      const id = 'it:' + rec.id; keep.add(id);
      if (iv && rec.itRect) {
        const ik = iv.frozen ? statusIconKey('frozen') : intentIconKey(iv.kind || 'none', iv.hits);
        wv.set(id, 'intent', rec.id, {
          show: true, hit: true, boxed: true, x: rec.itRect.x, y: rec.itRect.y, w: rec.itRect.w, h: rec.itRect.h,
          icon: ik, iconLw: iconLw(ik), iconCol: ICON_COL[iv.frozen ? 'frozen' : iv.kind || 'none'] || '--text-on-indigo', iconOl: iv.frozen ? ICON_OL.frozen || null : null,
          num: intentNumber(iv), target: iv.target || '', charged: !!iv.charged, lit: lineShown.has(rec.id),
          ...chgSpec(rec.ch),
          extra: (iv.extra || []).slice(0, 2).map((x) => { const k2 = statusIconKey(x); return { icon: k2, col: ICON_COL[x] || '--text-on-indigo', lw: iconLw(k2) }; }),
        });
      } else wv.set(id, 'intent', rec.id, { show: false });
      const nid = 'nm:' + rec.id; keep.add(nid);
      if (nameOn(rec, e, vm, aimTgt)) {
        const lb = enemyLabel(e);
        wv.set(nid, 'ename', rec.id, { show: true, cx: r1(rec.nmRect.x + rec.nmRect.w / 2), y: rec.nmRect.y, size: rec.nmFs, text: lb.text, sub: lb.sub, boxed: true });
      } else wv.set(nid, 'ename', rec.id, { show: false });
      const mid = 'mk:' + rec.id; keep.add(mid);
      if (alive) {
        const ch = restPt(rec.actor, 'chest', rec.fig.chest), dy = rec.cls === 'B' ? MARKS.bossDy : 0, m = e.marks || ZERO;
        wv.set(mid, 'marks', rec.id, { show: true, cx: ch.x, cy: r1(ch.y + dy), w: MARKS.w, h: MARKS.h, p1: m.p1 | 0, p2: m.p2 | 0, zeroA: markZero, follow: { ref: rec.id, x: rec.fig.x, y: rec.fig.y } });
      } else wv.set(mid, 'marks', rec.id, { show: false });
      ringSpec(rec.id, rec.fig, alive ? hlOf(rec.id, st, aimTgt, legal) : null, keep);
    }
    for (const pid of PIDS) { const p = st.players[pid]; ringSpec(pid, sc.players[pid], p && !p.down ? hlOf(pid, st, aimTgt, legal) : null, keep); }
    // 聚焦刻环：本机正在瞄准的单位脚下（本机识别色，收紧 + 刻度转 45°）
    keep.add('ring:focus');
    const ff = aimTgt && aimTgt.indexOf('#') < 0 && isAliveRef(st, aimTgt) ? figOf(aimTgt) : null;
    if (ff) {
      const fr = focusRing(ff);
      wv.set('ring:focus', 'ring', aimTgt, { show: true, mode: 'aim', cx: fr.cx, cy: fr.cy, rx: fr.rx, ry: fr.ry, lw: RING_W.aim, col: vm.local === 'p2' ? '--c-p2' : '--c-p1', follow: { ref: aimTgt, x: ff.x, y: ff.y } });
    } else wv.set('ring:focus', 'ring', null, { show: false });
    for (const rec of trapList) {
      const id = 'tp:' + rec.ref; keep.add(id);
      const t = rec.cur;
      if (rec.rect && !rec.off) {
        const ar = rec.arect;
        wv.set(id, 'trap', rec.ref, {
          show: true, hit: true, x: rec.rect.x, y: rec.rect.y, w: rec.rect.w, h: rec.rect.h,   // 槽位矩形（空位刻线 / 守护立牌）
          style: rec.style || 'guard', aimAt: ar ? { x: ar.x, y: ar.y, w: ar.w, h: ar.h } : null, dir: aimDir(rec),   // 准星类：画在 aimAt、可点矩形也是它
          state: t ? 'down' : 'empty', by: t ? t.by : null, card: t ? t.id : null, name: t ? cardName(t.id) : '', left: rec.lk,
          ring: rec.aimK === 'target' ? 'target' : rec.aimK === 'legal' || rec.hov ? 'legal' : null,
        });
      } else wv.set(id, 'trap', rec.ref, { show: false });
    }
    wv.prune('it:', keep); wv.prune('nm:', keep); wv.prune('mk:', keep); wv.prune('ring:', keep); wv.prune('tp:', keep);   // nm: 漏清会把上一场多出来的敌人名字留在下一场（验收 2026-11-23）
    if (ptr && !noRecheck) ptr.recheck();
  }
  function ringSpec(ref, f, hl, keep) {
    const id = 'ring:' + ref; keep.add(id);
    if (!f || !hl) { wv.set(id, 'ring', ref, { show: false }); return; }
    const mode = hl === 'targetable' ? 'legal' : hl;
    wv.set(id, 'ring', ref, {
      show: true, mode, cx: f.x, cy: f.y, rx: r1(f.box.w * 0.46), ry: r1(14 * (f.s || 1) + 6), lw: RING_W[mode] || 1.5,
      col: mode === 'acting' ? '--acting-frame' : mode === 'targeted' ? '--gold-bright' : '--gold-dim', follow: { ref, x: f.x, y: f.y },
    });
  }
  /** 世界层的一次性动画（演出倍率已在 ms 里）。 */
  function wplay(id, name, ms, extra) { if (wOn && wv) wv.play(id, name, Object.assign({ dur: ms }, extra || null)); }

  /* ================= 服务 ================= */
  function sceneNow() {
    if (lastVm && lastVm.scene) return lastVm.scene;
    const v = ctx && ctx.vm ? ctx.vm() : null;
    return v ? v.scene : null;
  }
  function actorOf(ref) {
    if (ref === 'p1' || ref === 'p2') return players[ref] ? players[ref].actor : null;
    const rec = enemyById.get(ref);
    return rec ? rec.actor : null;
  }

  /** 单位的静止站位（layout.fig 结果）；敌人死亡后仍返回原槽位。伏星位 / 未知 ref 返回 null。 */
  function figOf(ref) {
    if (!ref) return null;
    if (ref === 'p1' || ref === 'p2') { const sc = sceneNow(); return sc ? sc.players[ref] : null; }
    const rec = enemyById.get(ref);
    return rec ? rec.fig : null;
  }

  /** 当前锚点（含前冲位移、星魂上浮；星魂的脚底留在地面）。伏星位返回立牌中心。未知 ref 返回 null。
   *  part：'foot'（'feet'）| 'head' | 'chest'（缺省）| 'muzzle' | 'hand'（后两个只有骨骼演员有，没有时给胸口）。
   *  out：调用方复用的 {x, y}（指针热路径零分配）；不给就新建。 */
  function anchor(ref, part, out) {
    if (!ref) return null;
    const o = out || { x: 0, y: 0 };
    if (ref.indexOf('#') > 0) {
      const tr = traps.get(ref);
      // 准星样式的伏星：锚在准星中心（翻开时特效从这里朝目标拉瞄准线；翻开演出没完、槽位已清空时也还锚在准星）
      const tv = tr && tr.arect && tr.style === 'aim' && (tr.cur || nowMs() < tr.flipEnd) ? tr.arect : tr && tr.rect;
      if (tv) { o.x = tv.cx; o.y = tv.cy; return o; }
      const sc = sceneNow(), [pid, s] = ref.split('#t');
      const r = sc && sc.players[pid] ? sc.players[pid].traps[+s] : null;
      if (!r) return null;
      o.x = r.cx; o.y = r.cy;
      return o;
    }
    const k = ANCHOR_PART[part] || 'chest';
    const a = actorOf(ref);
    if (a && a.anchorInto && a.anchorInto(k, o)) return o;
    // 枪口 / 握手这类可选锚点：没有（灰盒、近战演员）就退回胸口
    const kb = k === 'foot' || k === 'head' ? k : 'chest';
    if (kb !== k && a && a.anchorInto && a.anchorInto(kb, o)) return o;
    const an = a && !a.anchorInto ? a.anchors() : null;   // 换了别的 Actor 实现、没有 anchorInto 时退回 anchors()
    if (an) { o.x = an[kb].x; o.y = an[kb].y; return o; }
    const f = figOf(ref);
    if (!f) return null;
    if (kb === 'foot') { o.x = f.x; o.y = f.y; } else { o.x = f[kb].x; o.y = f[kb].y; }
    return o;
  }

  /** 设计坐标命中：伏星位 → 存活敌人（前排优先）→ 玩家（前排优先）。只算缓存的矩形，不读布局。 */
  function hitTest(x, y) {
    const st = lastVm && lastVm.state;
    if (!st) return null;
    for (const rec of trapList) { const r = rec.vrect || rec.rect; if (r && !rec.off && inRect(r, x, y)) return rec.ref; }
    for (const rec of enemyOrder) { const e = st.enemies[rec.idx]; if (e && e.alive && inRect(rec.rect, x, y)) return rec.id; }
    for (const pid of playerOrder) if (inRect(players[pid].rect, x, y)) return pid;
    return null;
  }

  /* ================= 指针（层容器委托；只认 [data-hit]） ================= */
  function refOf(t) {
    const h = t && t.closest ? t.closest('[data-hit]') : null;
    return h ? h.getAttribute('data-hit') : null;
  }
  function emit(type, payload) { if (ctx && ctx.emit) ctx.emit(type, payload); }
  function onOver(e) {
    if (wOn) return;                    // 世界层在画：悬停由 createWorldPointer 统一路由（渲染器命中测试 + 单位命中区）
    const ref = refOf(e.target);
    if (ref && ref !== hoverRef) { hoverRef = ref; emit(UI.HOVER, { ref }); }
  }
  function onOut(e) {
    if (wOn) return;
    const from = refOf(e.target);
    if (!from) return;
    const to = refOf(e.relatedTarget);
    if (to) return;                     // 移到另一个单位 / 立牌上：由它的 pointerover 发
    if (hoverRef !== null) { hoverRef = null; emit(UI.HOVER, { ref: null }); }
  }
  function onClick(e) {
    if (e.__wuiHit) return;             // 点在世界层元素上（意图牌 / 伏星位压在单位命中区之上）：已由世界层路由处理
    const ref = refOf(e.target);
    if (ref) emit(UI.PICK, { ref, button: 0 });
  }
  function onContext(e) {
    if (e.__wuiHit) return;
    const ref = refOf(e.target);
    if (!ref) return;
    e.preventDefault();
    emit(UI.PICK, { ref, button: 2 });
  }

  /* ================= play：只放演出 ================= */
  function play(ev, vm) {
    if (!mounted || !ev) return;
    if (ev.type === EV.BATTLE_START) {
      dmgGen++; fxLeadMsg = null; comboBoss = null;   // 上一场还没落地的受击作废
      cfgChars = readChars(); resetMotion(); prevForm = null; reactInit = false;
      applyCfgAct(); actBk = '';   // actBk 清空：重打同一遭遇同一种子时 update 也再核一次（值没变时 setAct 不置脏）
      if (gs) { gs.lights.clear(); if (gs.scene === 'battle') gs.setParams({ dim: 0 }); }
      return;
    }   // 重开：停掉上一场残留的前冲 / 闪光（不写值）
    const sp = vm && typeof vm.speed === 'number' ? vm.speed : 1;
    if (!(sp > 0)) return;
    const k = 1 / sp;
    switch (ev.type) {
      case EV.CARD_PLAY: return onCardPlay(ev, k);
      case EV.CARD_MOVE: return backHome(ev.pid, k);          // 一张牌的结算以 cardMove 结束：出牌者回位
      case EV.DAMAGE: return onDamage(ev, k);
      case EV.DEATH: {
        const a = actorOf(ev.target);
        if (!a) return;
        a.act('die', { dur: T.t5 * k });
        return wait(T.s * k);
      }
      case EV.DOWN: { const a = actorOf(ev.pid); return a ? a.act('soul', { dur: T.l * k }) : undefined; }
      case EV.REVIVE: { const a = actorOf(ev.pid); return a ? a.act('revive', { dur: T.l * k }) : undefined; }
      case EV.ENEMY_ACT: return onEnemyAct(ev, k, vm);
      case EV.TARGET_REVEAL: return onReveal(ev, k);
      case EV.ENEMY_ACT_END: return backHome(ev.eid, k);
      case EV.MARK:
        // 星光连线只在刻印（牌 / 星魂之助）与回响时亮；consume / decay 不亮（契约 §7）。
        // 引爆致死的回响（lethal）：回响随死亡清零，不再亮一次（detonate 已经亮过）
        if (ev.cause === 'card' || ev.cause === 'soul' || (ev.cause === 'echo' && !ev.lethal)) flashLink(k);
        if (ev.cause !== 'decay' && !ev.lethal) pulseMarks(ev.target, k, false);
        if (gs && (ev.cause === 'card' || ev.cause === 'soul') && ev.delta > 0) pulseLight(ev.target, 'chest', { color: gs.colors[ev.color] || gs.colors.hit, k: 0.5, r: 170, dur: 220 });
        return;
      case EV.DETONATE: {
        // 两套引爆（director.DET）：配合引爆 = 星光连线亮 + 两盏星痕色点光（被引爆的 + 引爆者）；自爆 = 连线不亮、一盏小点光
        const side = detSide(ev), H = HIT[DETONATE_TIER];
        if (side === 'coop') flashLink(k);
        pulseMarks(ev.target, k, side === 'coop');
        if (gs) {
          pulseLight(ev.target, 'chest', { color: gs.colors[ev.color] || gs.colors.hit, k: H.light.k * DET[side].light, r: H.light.r + (side === 'coop' ? 70 : 0), dur: H.light.dur });
          if (side === 'coop' && gs.colors[ev.by]) pulseLight(ev.target, 'chest', { color: gs.colors[ev.by], k: H.light.k * 0.9, r: H.light.r + 110, dur: H.light.dur + 80 });
        }
        return;
      }
      case EV.TRAP_SET: afterUpdate(() => popTrap(ev.owner + '#t' + ev.slot, k)); return;
      case EV.TRAP_FLIP: return flipTrap(ev, k);
      case EV.INTENT: introIntent(ev, k); return;
      // 胜负：舞台暗场（规范 §6.2 ③：t5 · 压向本幕影色），结算面板在暗场上展开；下一场 BATTLE_START 复原
      case EV.VICTORY: case EV.DEFEAT: if (gs && gs.scene === 'battle') gs.setParams({ dim: 0.42 }, { dur: T.t5 * k / 1000 }); return;
      case EV.SOUL_AID: { const a = actorOf(ev.pid); if (a) a.act('cast', { dur: T.m * k }); return; }
      case EV_EXTRA.COMBO_FIRE: return onComboFire(ev, k);
      case 'itemUse': {   // v1.8 星露：用的人抬手一投 / 一饮（露滴特效由 fx 放）
        const a = ev.pid ? actorOf(ev.pid) : null;
        if (a) a.act('cast', { dur: T.s * k });
        return;
      }
      case 'intercept': {   // v1.8 迎击：菲尔朝出手的敌人开一枪（对撞特效由 fx 放）
        const a = ev.pid ? actorOf(ev.pid) : null;
        if (a) a.act('cast', { fx: 'shot', aim: anchor(ev.eid, 'chest'), dur: T.s * k });
        return;
      }
      case 'guardBreak': case 'dazed': {   // v1.8：合体技击碎星障 / 星锁打断 → 首领踉跄（重受击；特效由 fx 放）
        const a = ev.eid ? actorOf(ev.eid) : null;
        if (a) a.act('hit', { dur: T.m * k, heavy: true });
        if (ev.type === 'guardBreak' && ev.daze) crackIntent(ev.eid, k);   // 星锁：这一招作废 → 意图牌碎裂
        return;
      }
      case EV.INTENT_BROKEN: { crackIntent(ev.eid, k); const a = actorOf(ev.eid); if (a) a.act('hit', { dur: T.m * k, heavy: true }); return; }   // 蓄力被伤害阈值打断（v1.8 统一：这一招作废、失衡）：意图牌碎裂 + 敌人踉跄（特效美术 2026-11-22）
      case EV.BLOCK_RESET:
        // 合体技清掉首领的格挡 = 护盾碎裂：首领踉跄一下（重受击；特效由 fx 的 bossBreak 放）
        if (comboBoss && !comboV18 && ev.targets && ev.targets.indexOf(comboBoss) >= 0) { const a = actorOf(comboBoss); if (a) a.act('hit', { dur: T.m * k, heavy: true }); }   // v1.8 由 guardBreak 踉跄
        return;
      case EV_EXTRA.ENEMY_PHASE: {   // 首领转阶段：原地爆发一下（辉光由 update 按 e.phase 给）；孢冠另喷一团孢子（boss_fx.js）
        const a = actorOf(ev.eid); if (a) a.act('cast', { dur: T.m * k });
        const rec = enemyById.get(ev.eid), e = rec && lastVm && lastVm.state ? lastVm.state.enemies[rec.idx] : null;
        if (gs && e && k > 0) bossPhaseFx(gs, e.key, (part, out) => anchor(ev.eid, part, out));
        return;
      }
      default: return;
    }
  }

  /** 等控制器把本事件的 update 写完再动（新出现的元素此时才可见）。 */
  function afterUpdate(fn) { return Promise.resolve().then(fn); }

  /* 切入期间不出招（制作人看宣传片：满月斩"先呆站、后出特效、没有出招动作"，2026-11-22）：切入视图在同一条事件里排在 stage 之后，
   * 以前出牌那一刻演员就冲过去出招，整个动作被切入盖住，切入一结束伤害就落、人已经站着了。现在这条事件排了切入时，等切入播完再出招 / 施放
   * （兜底 2.6 s ÷ 倍率；节拍 = 切入 + 到命中帧，仍在控制器 4 s 兜底之内）；没排切入照旧当场出招（多一个微任务）。回退：__tsCutinWaitOff。 */
  const cutGate = createCutinGate();
  function onCardPlay(ev, k) {
    const sv = ctx && ctx.services;
    if (!cutGate.attached || globalThis.__tsCutinWaitOff || !(sv && sv.cutinPeek && sv.cutinPeek(ev, lastVm))) return startCardAction(ev, k);
    return cutGate.afterThisCutin(2600 * k).then(() => (mounted ? startCardAction(ev, k) : undefined));
  }
  /* 合体技（特效美术 2026-11-22，制作人"合体技放了好像没放"）：切入播完之后两人一起出手——近战冲过去挥、远程原地开火，
   * 节拍在两人的命中帧兑现（合体伤害落在出手帧上）；合体伤害落地后两人回位。合体技进行中记 comboBoss（护盾碎裂时首领踉跄）。 */
  let comboV18 = false;   // v1.8 合体技（comboFire 带 kind）：清格挡不再踉跄，等 guardBreak
  let comboBoss = null;
  function onComboFire(ev, k) {
    comboBoss = ev.eid || null; comboV18 = !!ev.kind;
    const sv = ctx && ctx.services;
    const go = () => {
      if (!mounted) return undefined;
      const foe = ev.eid ? enemyById.get(ev.eid) : null;
      if (!foe) return undefined;
      const beats = [];
      for (const pid of (ev.by && ev.by.length ? ev.by : PIDS)) {
        const a = actorOf(pid), self = figOf(pid);
        if (!a || !self) continue;
        if (a.ranged) beats.push(a.act('cast', { fx: 'shot', aim: anchor(ev.eid, 'chest'), dur: T.m * k }));
        else {
          const o = lungeOffset(self, foe.fig), dy = o.dy * 0.6 + (pid === 'p2' ? 30 : -10);
          emit('stage:lunge', { box: self.box, dx: o.dx, dy, dur: T.s * k });
          beats.push(a.act('lunge', { dx: o.dx, dy, aim: anchor(ev.eid, 'chest'), dur: T.s * k }));
        }
      }
      return beats.length ? Promise.all(beats).then(() => undefined) : undefined;
    };
    if (!cutGate.attached || globalThis.__tsCutinWaitOff || !(sv && sv.cutinPeek && sv.cutinPeek(ev, lastVm))) return go();
    return cutGate.afterThisCutin(2600 * k).then(go);
  }
  function startCardAction(ev, k) {
    const a = actorOf(ev.pid);
    if (!a) return;
    const fx = cardFx(cardDef(ev.id));   // 演出类型的缺省规则只有 core 一份（攻击 = slash，其余 = cast）
    const foe = ev.slot == null && ev.target ? enemyById.get(ev.target) : null;
    const self = figOf(ev.pid);
    if (foe && fx === 'slash' && self) {
      const o = lungeOffset(self, foe.fig);
      if (!a.ranged) emit('stage:lunge', { box: self.box, dx: o.dx, dy: o.dy, dur: T.s * k });
      // 骨骼演员：近战真冲过去、远程（火枪少女）原地朝 aim 开火；Promise 在命中帧兑现 → 控制器这时才放 damage（跳字 / 受击对上命中帧）
      return a.act('lunge', { dx: o.dx, dy: o.dy, aim: anchor(ev.target, 'chest'), dur: T.s * k });   // 灰盒节拍 ≈ 飞牌 180ms
    }
    if (foe && fx === 'shot' && a.skel) {
      // 射击牌：火枪少女原地开一枪（命中帧兑现），近战演员演施放（施放的命中点兑现）
      return a.act('cast', { fx: 'shot', aim: anchor(ev.target, 'chest'), dur: T.m * k });
    }
    a.act('cast', { dur: T.m * k });   // 施放 / 射击 / 盖伏星：原地，节拍交给 cards 的飞牌
    return undefined;
  }

  function backHome(ref, k) {
    const a = actorOf(ref);
    return a && a.lunged ? a.act('return', { dur: T.m * k }) : undefined;
  }

  function safeConfig() { try { return ctx.config(); } catch (e) { reportErr(e); return null; } }

  /** 命中（导演五拍的第三拍）：按命中档出光、冻结演员 stop 毫秒（顿帧）、受击动作；节拍 = 命中拍 + 顿帧。 */
  /* 远程命中对齐落点（特效美术 2026-11-21，主管派单）：弹道类命中（菲尔的子弹、敌人的弹 / 光束 / 鞭 / 坠落…），受击动作、受击光、顿帧等弹道飞行时间，
   * 和特效落点、命中音效、伤害跳字落在同一帧。飞行时间用 fx 每段 damage 发的 'fx:hit' { lead 秒 }（fx 在同一个事件里、stage 之后同步发出，
   * 所以这里等一个微任务再读）；没有这条消息（旧画面 / 没有特效层）时远程出手者退回 60 ms、近战 0。顿帧只在落点做一次（特效引擎同一时刻也顿，
   * 演员时间线取更长的那个，见 cast.js），不再在出手帧先顿一次。调试 / 回退：globalThis.__tsHitLeadOff = true 回到出手帧受击。 */
  const SHOT_LEAD_FALLBACK = 60;
  let fxLeadMsg = null, dmgGen = 0;
  function rangedSrc(ref) { const a = ref ? actorOf(ref) : null; return !!(a && a.ranged); }
  function onDamage(ev, k) {
    const sv = ctx && ctx.services, mh = maxHpOf(ev.target), t0 = hitTier(ev, mh);
    const tier = t0 ? Math.max(t0, sv && sv.vfxTierMin ? sv.vfxTierMin(ev) | 0 : 0) : 0;   // 配合引爆之后那段伤害至少 3 档（fx 注册 services.vfxTierMin）
    // 稀有卡收尾段的顿帧下限（特效规范 §2.2：稀有 = 更强的顿帧档；fx 注册 services.vfxStopMin，VFX 岗 2026-11-21）
    const stop = Math.max(stopOf(ev, mh), sv && sv.vfxStopMin ? sv.vfxStopMin(ev) | 0 : 0);
    const land = () => {
      lightOnDamage(ev, tier, stop);
      if (stop && cast && cast.freeze) cast.freeze(stop * k);
      const a = actorOf(ev.target);
      if (a) a.act('hit', { dur: T.m * k, blocked: !(ev.hpLoss > 0), heavy: tier >= 3 || ev.hpLoss >= 10 });
      return !!a;
    };
    if (globalThis.__tsHitLeadOff) return land() ? wait((HIT_BEAT + stop) * k) : undefined;
    fxLeadMsg = null;
    const g = dmgGen;
    return Promise.resolve().then(() => {
      const lead = fxLeadMsg != null ? Math.max(0, fxLeadMsg * 1000) : (ev.kind === 'attack' && rangedSrc(ev.src) ? SHOT_LEAD_FALLBACK : 0);
      fxLeadMsg = null;
      const go = () => {
        if (g !== dmgGen || !mounted) return undefined;
        const r = land() ? wait((HIT_BEAT + stop) * k) : undefined;
        if (ev.cause === 'combo') { comboBoss = null; wait((HIT_BEAT + stop + 260) * k).then(() => { if (g === dmgGen && mounted) for (const pid of PIDS) backHome(pid, k); }); }   // 合体技：落地之后两人回位
        return r;
      };
      return lead > 0 ? wait(lead * k).then(go) : go();
    });
  }
  function maxHpOf(ref) {
    const st = lastVm && lastVm.state;
    if (!st) return 0;
    if (ref === 'p1' || ref === 'p2') { const p = st.players && st.players[ref]; return p ? p.maxHp | 0 : 0; }
    const rec = enemyById.get(ref), e = rec && st.enemies ? st.enemies[rec.idx] : null;
    return e ? e.maxHp | 0 : 0;
  }

  function onEnemyAct(ev, k, vm) {
    if (lines) lines.telegraph(ev.eid, T.l * k);   // 预兆：一颗亮点沿线走到目标（显示由 update 按 st.acting 给）
    const rec = enemyById.get(ev.eid);
    if (!rec) return;
    const e = vm.state.enemies[rec.idx], iv = e && e.intent;   // 此时意图还在（出手完才置空）
    const t = iv && iv.target;
    const tf = t === 'p1' || t === 'p2' ? figOf(t) : null;
    if (ev.kind === 'attack' && tf) {
      const o = lungeOffset(rec.fig, tf);
      if (!rec.actor.ranged) emit('stage:lunge', { box: rec.fig.box, dx: o.dx, dy: o.dy, dur: T.m * k });   // 近战敌人（苍翼俯冲）冲过配方卡时卡片同样让位（验收 2026-11-23）
      return rec.actor.act('lunge', { dx: o.dx, dy: o.dy, aim: anchor(t, 'chest'), dur: T.m * k, move: ev.move });   // 灰盒前摇 ≈ 260；骨骼在命中帧兑现；move = 招式 key（演员按招式选动作，例 苍翼俯冲）
    }
    if (ev.kind === 'attack' && t === '?') return rec.actor.act('windup', { dur: T.m * k });   // 揭晓后再冲
    if (ev.kind === 'attack' && t === 'both' && rec.actor.skel) {
      // 横扫：骨骼演员原地出一次攻击（dx = 0 不前冲），命中帧兑现后两人一起受击；朝两人胸口中点
      const a1 = anchor('p1', 'chest'), a2 = anchor('p2', 'chest');
      const aim = a1 && a2 ? { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 } : a1 || a2;
      return rec.actor.act('lunge', { dx: 0, dy: 0, aim, dur: T.m * k });
    }
    return rec.actor.act('cast', { dur: T.m * k });   // 横扫 / 防御 / 增益：原地施放
  }

  /** "凝视：？"揭晓（出手时收成一根实线，"？"玩法的高光）：
   *  ① "？"圈从分叉点沿被选中的分支滑向被打者并淡出；② 实线直接以出手时的不透明度出现（data-acting = 1，不再从 0 淡入），
   *  上面叠一条识别色亮线闪一次；③ 意图牌上的"？"换成目标色点并弹一下。全部一次性 WAAPI，不写 fill。 */
  function onReveal(ev, k) {
    const rec = enemyById.get(ev.eid);
    if (!rec) return;
    const G = rec.gz, F = rec.fork;
    const tf = figOf(ev.target);
    if (F && tf) {
      const dx = r1((tf.chest.x - F.x) * 0.7), dy = r1((tf.chest.y - F.y) * 0.7);
      w.attr(G.qg, 'transform', 'translate(' + F.x + ' ' + F.y + ')');
      w.attr(G.qg, 'display', null);
      const a = anim(G.qg, [{ transform: 'translate(' + F.x + 'px,' + F.y + 'px) scale(1)', opacity: 1 },
        { transform: 'translate(' + r1(F.x + dx) + 'px,' + r1(F.y + dy) + 'px) scale(0.6)', opacity: 0 }], { duration: T.m * k, easing: T.easeIn || 'ease-in' }, live);
      const off = () => w.attr(G.qg, 'display', 'none');
      if (a) a.finished.then(off, off); else off();
    }
    afterUpdate(() => {
      if (!rec.plan || rec.plan.kind !== 'line') return;
      w.attr(G.fl, 'd', rec.plan.d);
      w.attr(G.fl, 'class', 'fl ts-' + rec.plan.target);
      w.attr(G.fl, 'display', null);
      const a = anim(G.fl, [{ opacity: 1 }, { opacity: 0 }], { duration: T.l * k, easing: T.easeOut || 'ease-out' }, live);
      const off = () => w.attr(G.fl, 'display', 'none');
      if (a) a.finished.then(off, off); else off();
      anim(rec.it.tgt, [{ transform: 'scale(1.8)' }, { transform: 'scale(1)' }], { duration: T.m * k, easing: T.easePop || 'ease-out' }, live);
      wplay('it:' + rec.id, 'tgtPop', T.m * k);
    });
    if (!tf) return;
    const o = lungeOffset(rec.fig, tf);
    if (!rec.actor.ranged) emit('stage:lunge', { box: rec.fig.box, dx: o.dx, dy: o.dy, dur: T.m * k });
    const ev2 = lastVm && lastVm.state ? lastVm.state.enemies[rec.idx] : null;
    return rec.actor.act('lunge', { dx: o.dx, dy: o.dy, aim: anchor(ev.target, 'chest'), dur: T.m * k, move: ev2 && ev2.intent ? ev2.intent.move : undefined });
  }

  /** 热座切换（vm.local 变了）：两人瞬时对调前后排后，补一段 160ms 的淡入（契约 §2.2），本机光圈弹一下；
   *  凝视线、伏星立牌一起淡入，免得"刚才那个人去哪了"。一次性动画，不违反待机零动画。 */
  function switchFade(vm) {
    const sp = vm && typeof vm.speed === 'number' ? vm.speed : 1;
    if (!(sp > 0)) return;
    const d = T.s / sp;
    for (const pid of PIDS) {
      const el = players[pid].actor.el;
      if (el) anim(el, [{ opacity: 0, transform: 'translateX(' + (pid === vm.local ? 6 : -6) + 'px)' }, { opacity: 1, transform: 'translateX(0px)' }], { duration: d, easing: T.easeOut || 'ease-out' }, live);
    }
    anim(ringEl, [{ transform: 'scale(0.55)', opacity: 0.2 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: T.m / sp, easing: T.easeOut || 'ease-out' }, live);
    anim(gGaze, [{ opacity: 0 }, { opacity: 1 }], { duration: d }, live);
    for (const rec of trapList) { if (wOn) wplay('tp:' + rec.ref, 'fade', d); else anim(rec.el, [{ opacity: 0 }, { opacity: 1 }], { duration: d }, live); }
  }

  /* ================= 意图牌悬停：招式名、目标说明、附带效果 ================= */
  function onIntentEnter(id) {
    const rec = enemyById.get(id);
    const st = lastVm && lastVm.state;
    const e = rec && st ? st.enemies[rec.idx] : null;
    const iv = e && e.alive ? e.intent : null;
    intentHover = id;
    refreshDim(); refreshLines();
    const tip = ctx.services && ctx.services.tip;
    if (!tip || !iv || !rec.itRect) return;
    const t = iv.target;
    const keys = [];
    const lines = [];
    if (iv.frozen) keys.push('frozen');
    if (t === 'p1' || t === 'p2') lines.push({ name: '点名', text: ((st.players[t] && st.players[t].name) || '') + '（只打这一人，可以替他挡）' });
    else if (t === '?') keys.push('gaze');
    else if (t === 'both') keys.push('sweep');
    if (iv.charged) keys.push('charged');
    if (iv.extra) for (const x of iv.extra) if (keys.indexOf(x) < 0) keys.push(x);
    // 蓄力技（战斗视觉岗 2026-11-22）：什么时候放、打多少打谁、什么时候能打断、怎么打断 + 现在的进度
    const ch = rec.ch || chargeOf(st, e, ctx.rules);
    const cl = [];   // 蓄力几行排在最前（玩家最先要读的就是它），关键词说明挪到后面
    if (ch) {
      const nm = (p) => (st.players[p] && st.players[p].name) || p;
      const who = ch.target === 'p1' || ch.target === 'p2' ? nm(ch.target) : ch.target === 'both' ? '两人（横扫）' : ch.target === '?' ? '出手时才定' : '—';
      cl.push({ name: '蓄力', text: ch.n === 1 ? `「${ch.label}」这一轮敌方回合出手` : `「${ch.label}」还要蓄力 ${ch.n - 1} 回合，第 ${ch.n} 轮敌方回合出手` });
      if (ch.dmg && !(ch.n === 1 && iv.iceDamage?.length)) cl.push({ name: '伤害', text: (ch.est ? '约 ' : '') + ch.dmg + (ch.hits > 1 ? ' ×' + ch.hits : '') + ' → ' + who });
      const brk = ch.conds.filter((c) => c.kind !== 'halve'), hv = ch.conds.filter((c) => c.kind === 'halve');
      if (!brk.length) cl.push({ name: '打断', text: '这一招不能打断' + (hv.length ? '，但可以减半（见下）' : '') });
      for (const c of brk) cl.push({ name: '打断', text: c.text + (c.when ? '（窗口：' + c.when + '）' : '') + ' · ' + (condProgress(c) || '') });
      for (const c of hv) { const p = condProgress(c); cl.push({ name: '减半', text: c.text + (p ? ' · ' + p : '') }); }
      if (ch.n === 1 && ch.ii) {
        const clear = ch.ii.ways?.find((w) => w.kind === 'clear');
        if (clear) cl.push({ name: '清场打断', text: `本回合击破剩余 ${clear.need} 个${clear.name}，这一招作废` });
        if (ch.ii.forgeDetPer) cl.push({ name: '锻星引爆', text: `本回合用升级引爆牌消耗搭档星痕，每层额外造成 ${ch.ii.forgeDetPer} 点首段伤害` });
        if (ch.ii.fail) cl.push({ name: '未打断', text: '出招后' + ch.ii.fail.text });
      }
    }
    // 将受合计（口径同血条旁的"将受 N"：全部敌人这一轮的伤害 − 格挡 − 霜铠 − 伏星必定给的格挡；伏星可能给的另标，hud/logic incomingLeft / trapNote）
    // 只列这一招可能打到的人（点名 = 那一人，横扫 = 两人，凝视 = 候选里的人）；规则 bug 岗的 selectors.trapGuard
    const who = t === 'p1' || t === 'p2' ? [t] : t === 'both' ? PIDS : t === '?' ? PIDS.filter((p) => !iv.cands || iv.cands.indexOf(p) >= 0) : [];
    if ((e.frost || e.frozen || e.iceCrack) && ctx.rules && ctx.rules.freezeInfo) {
      const fi = ctx.rules.freezeInfo(st, e.id);
      if (fi && fi.lines) for (const ln of fi.lines) lines.push(ln);
    }
    if (iv.kind === 'attack' && iv.dmg === 0 && (e.frost || (e.burn && st.relics && (st.relics.shared || []).includes('sharedEmberFrost')))) {
      lines.push({ name: '伤害', text: '0（冻伤已抵消基础伤害）' });
    }
    const inc = [];
    for (const p of who) {
      const pl = st.players[p];
      const left = pl ? incomingLeft(ctx.rules, st, p) : null;
      if (left == null) continue;
      const note = trapNote(ctx.rules, st, p);
      inc.push((pl.name || '') + ' ' + left + (note ? '（' + note + '）' : ''));
    }
    if (inc.length) lines.push({ name: '将受合计', text: inc.join('；') + (who.some((p) => st.players[p] && st.players[p].armor) ? '（已扣格挡与霜铠）' : '') });
    if (ch) {
      const kwf = ctx.rules && ctx.rules.keyword;
      const kl = keys.filter((k) => k !== 'charged').map((k) => { const w2 = typeof kwf === 'function' ? kwf(k) : null; return { name: (w2 && w2.name) || '说明', text: (w2 && w2.text) || '' }; });
      tip.show(rec.itRect, [], { title: (e.name || '') + ' · ' + (iv.label || ''), lines: cl.concat(lines, kl) });
    } else tip.show(rec.itRect, keys, { title: (e.name || '') + ' · ' + (iv.label || ''), lines });
  }
  function onIntentLeave(id) {
    if (intentHover !== id) return;
    intentHover = null;
    refreshDim(); refreshLines();
    const tip = ctx.services && ctx.services.tip;
    if (tip) tip.hide();
  }
  /* ================= 意图连线：不常驻（UI 动效统一 §11.2）=================
   * 显示 = 悬停意图牌 / 悬停敌人本体 / 点按钉住 / 这只敌人正在出手（预兆）；DOM 路径只留几何（测试、gazeHits），
   * 统一渲染时由世界层画星图连线，旧画面（?render=legacy）DOM 线照样按 data-show 显示。 */
  function wantLines(ref, st) {
    st = st || (lastVm && lastVm.state);
    if (!st) return false;
    if (st.acting === ref) return true;
    if (pinRef === ref || intentHover === ref) return true;
    // 蓄力技到了出手轮：目标连线常驻（点名到具体的人 / 横扫两人都标出），不用悬停（制作人 2026-11-22）
    const rc = enemyById.get(ref);
    if (rc && rc.ch && rc.ch.n === 1 && rc.ch.target) return true;
    return !!(lastVm && lastVm.hover === ref);
  }
  /** 打断成功：意图牌碎裂（世界层 crack 动画 / DOM 一次性左右震），"打断！"浮签由 fx 放。 */
  function crackIntent(eid, k) {
    const rec = enemyById.get(eid);
    if (!rec || !(k > 0)) return;
    wplay('it:' + eid, 'crack', T.m * k);
    if (!wOn && rec.it.el.animate) anim(rec.it.el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)', offset: 0.2 }, { transform: 'translateX(5px)', offset: 0.45 }, { transform: 'translateX(-3px)', offset: 0.7 }, { transform: 'translateX(0)' }], { duration: T.m * k, easing: 'linear' }, live);
  }
  /** 世界层意图牌的蓄力字段：chgN 几轮后放（0 = 不蓄力）、chgFill 打断进度 0..1（没有打断条件 = −1 → 画两格蓄力进度）、chgOk 已达成。 */
  function chgSpec(ch) {
    if (!ch) return { chgN: 0, chgFill: -1, chgOk: false };
    const b = ch.n === 1 ? ch.conds.find((c) => c.kind === 'break') : null;   // 提前一轮画两格蓄力进度，出手轮才画打断进度
    return { chgN: ch.n, chgFill: b ? Math.round(Math.min(1, b.cur / b.need) * 1000) / 1000 : -1, chgOk: !!(b && b.ok) };
  }
  function refreshLines() {
    const st = lastVm && lastVm.state;
    if (!st) return;
    for (const rec of enemies) {
      const e = st.enemies[rec.idx], on = !!(e && e.alive && e.intent && e.intent.target) && wantLines(rec.id, st);
      w.attr(rec.gz.g, 'data-show', on ? '' : null);
      w.attr(rec.it.el, 'data-on', on ? '' : null);   // 意图牌亮起（连线显示中 / 钉住 / 出手预兆）
      if (on) lineShown.add(rec.id); else lineShown.delete(rec.id);
      if (lines) lines.show(rec.id, on);
    }
    let sw1 = false, sw2 = false;
    for (const rec of enemies) if (lineShown.has(rec.id) && rec.plan && rec.plan.kind === 'sweep') { if (rec.plan.pids.indexOf('p1') >= 0) sw1 = true; if (rec.plan.pids.indexOf('p2') >= 0) sw2 = true; }
    w.attr(sweepEls.p1, 'display', sw1 ? null : 'none'); w.attr(sweepEls.p2, 'display', sw2 ? null : 'none');
    if (wOn && lastVm) syncWorld(lastVm, true);   // 意图牌亮起（lit）跟连线显示同一个判断
  }
  /** 几何（每只敌人的计划）变了才重给世界层；显示状态每次 update 对一遍（值没变 show() 自己跳过）。 */
  function syncLines(st) {
    if (pinRef && !enemyById.has(pinRef)) pinRef = null;
    if (lines) {
      const C = gs.colors, unk = [0.95, 0.957, 0.965];
      let key = '';
      for (const rec of enemies) key += rec.id + ':' + (rec.gk || '') + ';';
      if (key !== linesK) {
        linesK = key;
        const out = [];
        for (const rec of enemies) {
          const e = st.enemies[rec.idx], iv = e && e.alive ? e.intent : null, P = rec.plan;
          if (!iv || !P || P.kind === 'none') continue;
          const ls = [];
          const add = (d, col, unc, end) => { const g = parsePath(d); if (g) ls.push({ p0: g.p0, c: g.c, p2: g.p2, col, unc, end }); };
          if (P.kind === 'line') add(P.d, C[P.target] || unk, false, true);
          else if (P.kind === 'fork') { add(P.stem, unk, true, false); for (const b of P.branches) add(b.d, unk, true, true); }
          else if (P.kind === 'sweep') for (const l of P.links) add(l.d, unk, false, true);
          out.push({ ref: rec.id, glyph: ENEMY_GLYPH[rec.key] || 'reticle', hits: iv.hits | 0, lines: ls });
        }
        lines.set(out);
      }
    }
    refreshLines();
  }
  function onPinOutside(e) {
    if (!pinRef) return;
    const t = e.target;
    if (t && t.closest && t.closest('.ts-stg-intent')) return;
    if (ptr) { const h = ptr.hit(e); if (h && h.type === 'intent') return; }   // 世界层：点在意图牌上（由点按处理钉住 / 收起）
    pinRef = null; refreshLines();
  }

  /** 悬停意图牌不走控制器（不发 HOVER）：只在这里把其它敌人的凝视线压暗 / 恢复。 */
  function refreshDim() {
    const st = lastVm && lastVm.state;
    dimRef = st && st.phase === 'player' ? hoverEnemy(lastVm.hover) : null;
    for (const rec of enemies) w.attr(rec.gz.g, 'data-dim', dimRef && dimRef !== rec.id ? '' : null);
  }

  function flashLink(k) {
    if (linkAnim) linkAnim.cancel();
    linkAnim = anim(gLink, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: T.t5 * k }, live);
  }

  function pulseMarks(ref, k, big) {
    const rec = enemyById.get(ref);
    if (!rec) return;
    afterUpdate(() => {
      anim(rec.mk.el, [{ transform: 'scale(1)' }, { transform: big ? 'scale(1.35)' : 'scale(1.18)', offset: 0.35 }, { transform: 'scale(1)' }],
        { duration: T.m * k, easing: T.easeOut || 'ease-out' }, live);
      wplay('mk:' + rec.id, 'pulse', T.m * k, { big: !!big });
    });
  }

  function popTrap(ref, k) {
    const rec = traps.get(ref);
    if (!rec) return;
    if (wOn) { wplay('tp:' + ref, 'pop', T.m * k); return; }   // 世界层在画：DOM 代理不演（opacity 动画会把不可见代理顶出来）
    anim(rec.el, [{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: T.m * k, easing: T.easePop || 'ease-out' }, live);
  }

  /** 伏星翻开：背面横向收起 → 亮面翻出来停一拍 → 淡出（随后 trapClear 的 update 把立牌变回空位）。不写 fill。 */
  function flipTrap(ev, k) {
    const rec = traps.get(ev.owner + '#t' + ev.slot);
    if (!rec) return;
    const d = T.t5 * k;
    if (rec.style === 'aim') {   // 准星：收紧一下再放大淡出（瞄准线由特效配方画）
      rec.flipEnd = nowMs() + d;
      wait(d + 20).then(() => { if (mounted) placeTrap(rec); });
      if (!wOn) anim(rec.aimEl, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.82)', opacity: 1, offset: 0.2 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: d }, live);
      wplay('tp:' + rec.ref, 'flip', d);
      return wait(d * 0.3);
    }
    anim(rec.face, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)', offset: 0.22 }, { transform: 'scaleX(0)' }], { duration: d }, live);
    anim(rec.up, [
      { opacity: 1, transform: 'scaleX(0)' },
      { opacity: 1, transform: 'scaleX(0)', offset: 0.22 },
      { opacity: 1, transform: 'scaleX(1)', offset: 0.44 },
      { opacity: 1, transform: 'scaleX(1)', offset: 0.8 },
      { opacity: 0, transform: 'scaleX(1)' }], { duration: d }, live);
    wplay('tp:' + rec.ref, 'flip', d);
    return wait(d * 0.44);
  }

  /** 新意图出现：意图牌浮现；意图数字变了（力量、虚弱、倒地 ×0.7）：数字跳一下。 */
  function introIntent(ev, k) {
    const rec = enemyById.get(ev.eid);
    if (!rec || !ev.intent) return;
    const before = rec.ik;
    afterUpdate(() => {
      if (!rec.ik) return;
      if (!before) { if (wOn) wplay('it:' + rec.id, 'intro', T.m * k); else anim(rec.it.el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0px)' }], { duration: T.m * k, easing: T.easeOut || 'ease-out' }, live); }
      else if (before !== rec.ik) { anim(rec.it.num, [{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: T.m * k }, live); wplay('it:' + rec.id, 'numPulse', T.m * k); }
    });
  }

  function resetMotion() {
    for (const a of live) a.cancel();
    live.clear();
    linkAnim = null;
    const sc = sceneNow();
    for (const pid of PIDS) { const f = sc && sc.players[pid]; if (f) players[pid].actor.place(f); }
    for (const rec of enemies) rec.actor.place(rec.fig);
  }

  /* ================= destroy ================= */
  function destroy() {
    if (!mounted) return;
    for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
    listeners.length = 0;
    for (const a of live) a.cancel();
    live.clear();
    for (const rec of enemies) destroyEnemy(rec);
    enemies.length = 0; enemyById.clear(); enemyOrder = [];
    for (const pid of PIDS) if (players[pid]) players[pid].actor.destroy();
    if (revealT) { clearTimeout(revealT); revealT = 0; }
    if (sheen) { sheen.detach(); sheen = null; }
    if (lines) { lines.destroy(); lines = null; }
    if (ptr) { ptr.destroy(); ptr = null; }
    for (const f of wOffs) f();
    wOffs.length = 0;
    if (wv) { const none = new Set(); for (const p of ['it:', 'nm:', 'mk:', 'ring:', 'tp:']) wv.prune(p, none); wv.setAnchor(null); wv = null; }
    if (wOn && ctx && ctx.dom && ctx.dom.stage) ctx.dom.stage.removeAttribute('data-wui');
    wOn = false;
    if (doc && doc.removeEventListener) doc.removeEventListener('pointerdown', onPinOutside, true);
    pinRef = null; linesK = ''; lineShown.clear();
    if (cast) { cast.destroy(); cast = null; }   // 演员都销毁之后再 dispose 渲染器（自己建的才 dispose）
    gs = null;
    for (const k in L) L[k].remove();
    const sv = ctx.services;
    if (sv) {
      if (sv.figOf === figOf) delete sv.figOf;
      if (sv.anchor === anchor) delete sv.anchor;
      if (sv.hitTest === hitTest) delete sv.hitTest;
    }
    if (unInspect) { unInspect(); unInspect = null; }
    if (offFxHit) { offFxHit(); offFxHit = null; } dmgGen++; cutGate.detach();
    mounted = false; lastVm = null; rosterK = null; layoutK = null; dayK.p1 = dayK.p2 = ''; prevForm = null; hoverRef = null; intentHover = null; lastLocal = null;
  }

  return { mount, update, play, destroy, stats };
}
