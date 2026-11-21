/* 敌人编队（纯逻辑，不碰 DOM）：敌人 key → 体型 / 灰盒形状（ENEMY_LOOK，归 stage），以及"谁站哪个槽"。
 * 规则（契约 §9 stage、骨架模块规范 §2.4）：
 *   - 按遭遇列表顺序先排前排 E1 → E3 → E5，满了小型再进后排 E2 → E4；中型只进前排（前排满时把前排的小型挪去后排给它让位）。
 *   - 大型只放 lpos（占掉相邻前排槽，并让它身后的后排槽空出）；首领占首领槽，其余（分离肢体 / 部件）按 limbs 依次悬浮；
 *     look.guard 的部件浮在首领身前的 GUARD 位（缄的冰甲），look.beside 的部件站首领身边最近的前排槽（霍克的雪牙）（技术美术 2026-11-21）。
 *     首领位被新的一段首领占了时，倒下的上一段首领（终幕经纬：经 → 维迦 → 经纬之心）留在首领位放完死亡动作，不去占部件位（终幕程序演员岗 2026-11-21）。
 *   - 死亡的敌人保留槽位，不重排（编队只在敌人名单变化时算一次）。
 *   - 名单中途变化（浮岩巨兽"积岩"重新长出新 id 的浮岩、召唤等）时传上一次的编队 prev：活着的老单位钉在原槽不动；
 *     新单位先进空槽，空槽不够再接替死者的槽（死者 opacity 0，不占画面）；死者最后排，原槽被占就留在原位置（不提示溢出）。
 *     prev 只在同一场战斗里传（stage 在 battleStart 时清掉；敌人编号会跨战斗复用），且 key 相同才认。（测试岗 2026-11-20）
 * 原型界面只开放第一幕普通遭遇（最多 3 只，全在前排）；大型 / 首领 / 溢出分支给模拟和以后用，保证不崩。
 */
import { ECLS, fig, enemyFig, UNIT, HUD } from '../layout.js';
import { FAN } from '../cards/fan.js';
import { ENEMIES } from '../../core/index.js';

/* —— 敌人整体上移（战斗视觉岗 2026-11-21，制作人反馈 #5"名字被手牌 / HUD 挡"）——
 * 敌人脚下的一整块（名字牌在血条上方、血条、状态 / 被动行，底边 = 脚底 + UNIT.stDy + UNIT.stH）要整块露在手牌上面：
 * 手牌最高的顶边 = 静止牌底边（900 − bottomPad）− 牌高 − 最外侧旋转抬起的角（牌宽 / 2 · sin rotMax）− 瞄准时被选中那张抬高的 raise。
 * 所有敌人位（前 / 后排、大型位、首领位、部件悬浮位）一起上移同一个量（保持编队的前后关系），量从这些常量现算，不写死；
 * 头顶（意图牌）按演员实际锚点另由 stage 避让顶栏 / 星位盘面板（index.js placeIntent）。断言见 tools/scenarios/enemy_layout.mjs。 */
export const HAND_TOP = 900 - FAN.bottomPad - HUD.card.h - (HUD.card.w / 2) * Math.sin((FAN.rotMax * Math.PI) / 180) - FAN.raise;
export const HUD_CLEAR = 8;
const liftCache = new WeakMap();
/** 这一套站位（PLANS.x）要整体上移多少（设计 px，≥ 0）：最低的那一排敌人脚下一整块的底边 ≤ HAND_TOP − HUD_CLEAR。 */
export function enemyLift(sc) {
  const P = sc.P || sc;
  if (P && liftCache.has(P)) return liftCache.get(P);
  const ys = (sc.eslots || []).map((s) => s.y).concat(sc.boss ? [sc.boss.y] : [], ((sc.P && sc.P.lpos) || []).map((q) => q.y));
  const lift = ys.length ? Math.max(0, Math.ceil(Math.max(...ys) + UNIT.stDy + UNIT.stH - (HAND_TOP - HUD_CLEAR))) : 0;
  if (P && typeof P === 'object') liftCache.set(P, lift);
  return lift;
}
function liftScene(sc) {
  const k = enemyLift(sc);
  if (!k) return sc;
  const up = (q) => Object.assign({}, q, { y: q.y - k });
  return Object.assign({}, sc, {
    eslots: (sc.eslots || []).map(up), boss: sc.boss ? up(sc.boss) : sc.boss, limbs: (sc.limbs || []).map(up),
    P: sc.P ? Object.assign({}, sc.P, { lpos: (sc.P.lpos || []).map(up) }) : sc.P,
  });
}

/** 敌人外观表：cls = 体型（layout.ECLS 的键），shape = 灰盒形状（shapes.js）。之后换 Q 版 / 代码敌人时，在这里加资源键。 */
export const ENEMY_LOOK = Object.freeze({
  jelly: Object.freeze({ cls: 'S', shape: 'jelly' }),      // 浮游水母
  spore: Object.freeze({ cls: 'S', shape: 'spore' }),      // 孢子菇
  drone: Object.freeze({ cls: 'S', shape: 'drone' }),      // 织星者维护机
  crystal: Object.freeze({ cls: 'M', shape: 'crystal' }),  // 晶背甲兽
  stalker: Object.freeze({ cls: 'M', shape: 'stalker' }),  // 草原掠食者
  // —— 原型界面不开放，编队仍能摆 ——
  sentinel: Object.freeze({ cls: 'L', shape: 'blob' }),
  behemoth: Object.freeze({ cls: 'L', shape: 'blob' }),
  hunter: Object.freeze({ cls: 'L', shape: 'blob' }),
  rock: Object.freeze({ cls: 'S', shape: 'blob' }),
  hawk: Object.freeze({ cls: 'S', shape: 'blob' }),
  ise: Object.freeze({ cls: 'B', shape: 'blob' }),
  // 第二幕首领 · 守门者·衡（星座与合体技岗 2026-11-21）：阶段一日衡 / 夜衡是两个大型（占 lpos 左右两处），阶段二合衡占首领槽
  skywing: Object.freeze({ cls: 'B', shape: 'blob' }),      // 第一幕首领 · 天穹圣兽·苍翼（星位盘岗 2026-11-21）
  sporeQueen: Object.freeze({ cls: 'B', shape: 'blob' }),   // 第一幕首领 · 菌林之母·孢冠
  sporePod: Object.freeze({ cls: 'S', shape: 'spore' }),    //   └ 寄生孢囊（部件；站位按宿主，见 formation 的 host 规则）
  hengSun: Object.freeze({ cls: 'L', shape: 'blob' }),
  hengMoon: Object.freeze({ cls: 'L', shape: 'blob' }),
  hengUnion: Object.freeze({ cls: 'B', shape: 'blob' }),
  huanmu: Object.freeze({ cls: 'B', shape: 'blob' }),       // 第二幕首领 · 守门者·环暮（轮换；技术美术 2026-11-21 登记，阶段二换演员 huanmu2，见 cast.js ENEMY_ACTORS_P2）
  qiandeng: Object.freeze({ cls: 'B', shape: 'blob' }),     // 第二幕首领 · 守门者·千灯（轮换；阶段二换演员 qiandeng2）
  // 第三幕首领（技术美术 2026-11-21 登记；程序占位演员，阶段二换造型见 cast.js ENEMY_ACTORS_P2）
  jian: Object.freeze({ cls: 'B', shape: 'blob' }),         // 守门者·缄
  iceArmor: Object.freeze({ cls: 'S', shape: 'blob', guard: true }),   //   └ 冰甲（部件，开场 3 片，浮在缄身前的 GUARD 位）
  qianxu: Object.freeze({ cls: 'B', shape: 'blob' }),       // 守门者·千须
  hawk3: Object.freeze({ cls: 'B', shape: 'blob' }),        // 守门者·霜冠（霍克）
  snowfang: Object.freeze({ cls: 'M', shape: 'stalker', beside: true }),   //   └ 冰狼雪牙（部件，站在霍克身边的前排槽）
  // 终幕首领（终幕程序演员岗 2026-11-21 登记；守关三选一阶段二换造型见 cast.js ENEMY_ACTORS_P2；经纬三段是三个独立敌人，依次占首领槽）
  loomGuard: Object.freeze({ cls: 'B', shape: 'blob' }),    // 守关 · 织机守卫·回响（孢冠回响的寄生孢囊走 host 规则，站宿主身前）
  starTide: Object.freeze({ cls: 'B', shape: 'blob' }),     // 守关 · 星潮·无昼
  shuttleLord: Object.freeze({ cls: 'B', shape: 'blob' }),  // 守关 · 梭长·考线者
  warpLoom: Object.freeze({ cls: 'B', shape: 'blob' }),     // 最终首领 · 经纬 阶段一「经」
  vegaWeft: Object.freeze({ cls: 'B', shape: 'blob' }),     //   └ 阶段二「纬·维迦」（经倒下时生成）
  loomHeart: Object.freeze({ cls: 'B', shape: 'blob' }),    //   └ 阶段三「织·经纬之心」（维迦倒下时生成）
  dummy: Object.freeze({ cls: 'M', shape: 'blob' }),
  // —— 第二幕（多幕框架 2026-11-21；体型按第二幕_v1 §3）——
  emberMoth: Object.freeze({ cls: 'S', shape: 'jelly' }),       // 灯烬蛾
  lanternSprite: Object.freeze({ cls: 'S', shape: 'spore' }),   // 灯笼精
  heraldLantern: Object.freeze({ cls: 'S', shape: 'spore' }),   //   └ 执灯使的灯笼（部件）
  lampAcolyte: Object.freeze({ cls: 'M', shape: 'blob' }),      // 持灯学徒
  sandRay: Object.freeze({ cls: 'M', shape: 'blob' }),          // 沙脊鳐
  stepLizard: Object.freeze({ cls: 'M', shape: 'stalker' }),    // 砂阶蜥
  ballista: Object.freeze({ cls: 'M', shape: 'blob' }),         // 机关弩车
  wardenPuppet: Object.freeze({ cls: 'M', shape: 'blob' }),     // 巡卫偶
  dawnHerald: Object.freeze({ cls: 'L', shape: 'blob' }),       // 精英 · 拂晓会执灯使
  bellTower: Object.freeze({ cls: 'L', shape: 'blob' }),        // 精英 · 鸣钟机楼
  haulGolem: Object.freeze({ cls: 'L', shape: 'blob' }),        // 精英 · 拽阶巨偶
  // —— 第三幕（玩法系统 2026-11-21；体型按第三幕_v1 §3.1 / §3.3）——
  iceWisp: Object.freeze({ cls: 'S', shape: 'jelly' }),         // 冰魄
  glintFish: Object.freeze({ cls: 'M', shape: 'jelly' }),       // 荧鳞鱼群
  frostHarpooner: Object.freeze({ cls: 'M', shape: 'blob' }),   // 霜裔猎手
  colonyBot: Object.freeze({ cls: 'M', shape: 'blob' }),        // 冰封殖民机兵
  abyssEel: Object.freeze({ cls: 'M', shape: 'stalker' }),      // 渊鳗
  lampAngler: Object.freeze({ cls: 'M', shape: 'blob' }),       // 渊灯鮟鱇（中偏大）
  spikeCrab: Object.freeze({ cls: 'M', shape: 'blob' }),        // 冰棱蛛蟹（中偏大）
  songWhale: Object.freeze({ cls: 'L', shape: 'blob' }),        // 精英 · 沉歌巨鲸
  anchor7: Object.freeze({ cls: 'L', shape: 'blob' }),          // 精英 · 前人守望者「锚-7」
  abyssVeil: Object.freeze({ cls: 'L', shape: 'jelly' }),       // 精英 · 渊幕（光核）
  veilMote: Object.freeze({ cls: 'S', shape: 'spore' }),        //   └ 光点（部件）
});

const FALLBACK = Object.freeze({ cls: 'M', shape: 'blob' });

/** 首领身前的悬浮位（look.guard 的部件用；相对首领脚底，dx 朝玩家一侧为正）。脚底 y 不低于首领脚底，血条和状态行不压手牌顶。（技术美术 2026-11-21） */
const GUARD = Object.freeze([{ dx: 240, dy: -178, s: 0.9 }, { dx: 290, dy: -88, s: 0.9 }, { dx: 236, dy: 0, s: 0.9 }]);

/** 某种敌人的外观；没登记的 key 按中型通用灰盒（并在控制台提示一次，方便补表）。 */
const warned = new Set();
export function lookOf(key) {
  const l = ENEMY_LOOK[key] || (ENEMIES[key] && ENEMIES[key].base && ENEMY_LOOK[ENEMIES[key].base]);   // 亚种（敌人变体 v1）：沿用基础种的体型 / 灰盒
  if (l) return l;
  if (!warned.has(key)) { warned.add(key); if (typeof console !== 'undefined') console.warn('[stage] ENEMY_LOOK 缺少敌人', key, '，按中型通用灰盒显示'); }
  return FALLBACK;
}

/**
 * 算编队。enemies = BattleState.enemies（只读 id / key）；sc = vm.scene（用 eslots / boss / limbs / P.lpos）。
 * 返回 Map：eid → { slot: 'E1'…|'L0'|'L1'|'BOSS'|'LIMB0'…|'X', cls, look, fig }。fig 是 layout.fig 结果（敌人一律朝左）。
 */
export function formation(enemies, sc, prev) {
  sc = liftScene(sc);
  const out = new Map();
  const alive = (e) => e.alive !== false;
  // 长在玩家身前的部件（孢冠的寄生孢囊，敌人状态 host = 'p1'|'p2'）：站在宿主身前（朝敌方一侧、伏星位旁边），随宿主的站位走（星位盘岗 2026-11-21）
  for (const e of enemies) {
    const pl = e.host && sc.players ? sc.players[e.host] : null;
    if (!pl) continue;
    const look = lookOf(e.key);
    out.set(e.id, { slot: 'HOST', key: e.key, cls: 'S', look, fig: fig({ x: pl.x + 105 * (pl.face || 1), y: pl.y - 50 }, ECLS.S, 0.72 * (pl.s || 1), -1) });   // 宿主身前偏上：后排宿主时不压到前排角色
  }
  // 钉住的老单位（活着、上次有槽、同一种敌人）先占位；其余按"活着的新单位 → 死者"排队分配
  const pinned = [];
  const rest = [];
  for (const e of enemies) {
    if (out.has(e.id)) continue;
    const p = prev && prev.get(e.id);
    if (p && p.slot !== 'X' && p.key === e.key && alive(e)) pinned.push(e); else rest.push(e);
  }
  const queue = rest.filter(alive).concat(rest.filter((e) => !alive(e)));
  // 死者放不下时：有上次的位置就留在原处（看不见），否则静默叠在最后一个槽
  const ghost = (e, look) => {
    const p = prev && prev.get(e.id);
    if (p && p.key === e.key) { out.set(e.id, Object.assign({}, p)); return true; }
    if (!alive(e)) { const s = sc.eslots[sc.eslots.length - 1]; out.set(e.id, { slot: 'X', key: e.key, cls: look.cls, look, fig: fig(s, ECLS[look.cls] || ECLS.M, s.s || 1, -1) }); return true; }
    return false;
  };
  const front = sc.eslots.filter((s) => s.row === '前');
  const back = sc.eslots.filter((s) => s.row !== '前');
  const used = new Map();      // 槽 id → eid
  const blocked = new Set();   // 被大型占掉 / 让空的槽 id
  const free = (s) => !used.has(s.id) && !blocked.has(s.id);
  const put = (e, look, slot) => {
    used.set(slot.id, e.id);
    out.set(e.id, { slot: slot.id, key: e.key, cls: look.cls, look, fig: enemyFig(slot, look.cls) });
  };

  const hasBoss = enemies.some((e) => lookOf(e.key).cls === 'B');
  if (hasBoss) {
    const putBoss = (e, look) => { used.set('BOSS', e.id); out.set(e.id, { slot: 'BOSS', key: e.key, cls: 'B', look, fig: fig(sc.boss, ECLS.B, sc.boss.s, -1) }); };
    const putLimb = (e, look, i) => { const l = sc.limbs[i]; used.set('LIMB' + i, e.id); out.set(e.id, { slot: 'LIMB' + i, key: e.key, cls: 'S', look, fig: fig(l, ECLS.S, l.s || 1, -1) }); };
    // 浮在首领身前的部件（look.guard，缄的 3 片冰甲；技术美术 2026-11-21）：首领脚底朝玩家一侧的 GUARD 位，上下错开
    const toward = sc.players && sc.local && sc.players[sc.local] && sc.players[sc.local].x > sc.boss.x ? 1 : -1;
    const guardAt = (i) => ({ x: sc.boss.x + toward * GUARD[i].dx, y: sc.boss.y + GUARD[i].dy, s: GUARD[i].s });
    const putGuard = (e, look, i) => { const g = guardAt(i); used.set('GUARD' + i, e.id); out.set(e.id, { slot: 'GUARD' + i, key: e.key, cls: 'S', look, fig: fig(g, ECLS.S, g.s, -1) }); };
    // 站在首领身边地上的部件（look.beside，霜冠的冰狼雪牙）：离首领最近、又不被首领身形盖住的前排槽，按它自己的体型
    const besideSlots = front.filter((s) => Math.abs(s.x - sc.boss.x) >= ECLS.B.w / 2 + 60 && (s.x - sc.boss.x) * toward > 0).sort((a, b) => Math.abs(a.x - sc.boss.x) - Math.abs(b.x - sc.boss.x));
    const putSide = (e, look, slot) => { used.set(slot.id, e.id); out.set(e.id, { slot: slot.id, key: e.key, cls: look.cls, look, fig: enemyFig(slot, look.cls) }); };
    for (const e of pinned) {
      const look = lookOf(e.key), sl = prev.get(e.id).slot;
      if (sl === 'BOSS' && look.cls === 'B') putBoss(e, look);
      else if (/^LIMB\d+$/.test(sl) &&Number(sl.slice(4)) < sc.limbs.length) putLimb(e, look, Number(sl.slice(4)));
      else if (look.guard && /^GUARD\d+$/.test(sl) && !used.has(sl)) putGuard(e, look, Number(sl.slice(5)));
      else if (look.beside && besideSlots.some((s) => s.id === sl) && !used.has(sl)) putSide(e, look, besideSlots.find((s) => s.id === sl));
      else queue.unshift(e);
    }
    for (const e of queue) {
      const look = lookOf(e.key);
      if (look.cls === 'B' && !used.has('BOSS')) { putBoss(e, look); continue; }
      const p = !alive(e) && prev && prev.get(e.id);
      // 倒下的上一段首领（经 → 维迦 → 经纬之心：新的一段生成时旧的已倒下）：留在原首领位放完死亡动作（看不见了也不挪），不去占部件位、也不缩成小型（终幕程序演员岗 2026-11-21）
      if (p && p.key === e.key && p.slot === 'BOSS') { out.set(e.id, Object.assign({}, p)); continue; }
      if (!alive(e) && look.cls === 'B') { out.set(e.id, { slot: 'BOSS', key: e.key, cls: 'B', look, fig: fig(sc.boss, ECLS.B, sc.boss.s, -1) }); continue; }   // 没有上次编队（读档重建）时同样叠在首领位
      if (p && p.key === e.key && !used.has(p.slot) && /^LIMB\d+$/.test(p.slot) && Number(p.slot.slice(4)) < sc.limbs.length) { putLimb(e, look, Number(p.slot.slice(4))); continue; }
      if (look.guard) {
        if (p && p.key === e.key && /^GUARD\d+$/.test(p.slot) && !used.has(p.slot)) { putGuard(e, look, Number(p.slot.slice(5))); continue; }
        const g = GUARD.findIndex((_, k) => !used.has('GUARD' + k));
        if (g >= 0) { putGuard(e, look, g); continue; }
      }
      if (look.beside) {
        const sl = besideSlots.find((s) => !used.has(s.id));
        if (sl) { putSide(e, look, sl); continue; }
      }
      const i = sc.limbs.findIndex((l, k) => !used.has('LIMB' + k));
      if (i >= 0) putLimb(e, look, i);
      else if (!ghost(e, look)) overflow(e, look);
    }
    return out;
  }

  const lpos = (sc.P && sc.P.lpos) || [];
  const half = ECLS.L.w / 2;
  const putL = (e, look, i) => {
    const p = lpos[i];
    used.set('L' + i, e.id);
    for (const s of sc.eslots) if (Math.abs(s.x - p.x) < half) blocked.add(s.id);
    out.set(e.id, { slot: 'L' + i, key: e.key, cls: 'L', look, fig: fig(p, ECLS.L, 1, -1) });
  };
  for (const e of pinned) {
    const look = lookOf(e.key), sl = prev.get(e.id).slot;
    const es = sc.eslots.find((x) => x.id === sl);
    if (look.cls === 'L' && /^L\d+$/.test(sl) && Number(sl.slice(1)) < lpos.length) putL(e, look, Number(sl.slice(1)));
    else if (es && look.cls !== 'L') put(e, look, es);
    else queue.unshift(e);
  }
  for (const e of queue) {
    const look = lookOf(e.key);
    // 死者：上次的槽还空着就回原槽
    const pv = !alive(e) && prev && prev.get(e.id);
    if (pv && pv.key === e.key && look.cls !== 'L') {
      const es = sc.eslots.find((x) => x.id === pv.slot);
      if (es && free(es)) { put(e, look, es); continue; }
    }
    if (look.cls === 'L') {
      // 大型：按几何关系算它占掉 / 让空哪些槽（半个大型框宽以内的都算）
      const i = lpos.findIndex((p, k) => !used.has('L' + k) && sc.eslots.every((s) => Math.abs(s.x - p.x) >= half || free(s)));
      if (i >= 0) { putL(e, look, i); continue; }
      if (!ghost(e, look)) overflow(e, look);
      continue;
    }
    let slot = front.find(free);
    if (!slot && look.cls === 'M') {
      // 前排满了：把前排的一只小型挪去空着的后排，给中型让位
      const b = back.find(free);
      const sId = b && [...used.entries()].find(([sid, eid]) => front.some((f) => f.id === sid) && out.get(eid).cls === 'S');
      if (sId) {
        const [sid, eid] = sId;
        used.delete(sid);
        put({ id: eid, key: out.get(eid).key }, out.get(eid).look, b);
        slot = front.find((f) => f.id === sid);
      }
    }
    if (!slot && look.cls === 'S') slot = back.find(free);
    if (slot) put(e, look, slot);
    else if (alive(e) && look.cls === 'S' && putAir(e, look)) continue;
    else if (!ghost(e, look)) overflow(e, look);
  }
  return out;

  // 地面槽满了的小型（渊幕的第 4 个光点：大型占掉 E1–E3 后只剩 E4–E6）：悬到没有首领时空着的部件悬浮位（limbs），挑和已摆好的单位框重叠最少的那个；
  // 原来是叠在最后一个槽上、整个命中区被盖住（拖牌点不到它，战斗视觉岗 2026-11-21 enemy_layout 拖拽断言发现）
  function putAir(e, look) {
    const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    let best = -1, bestA = Infinity, bestF = null;
    for (let k = 0; k < (sc.limbs || []).length; k++) {
      if (used.has('LIMB' + k)) continue;
      const l = sc.limbs[k], f = fig(l, ECLS.S, l.s || 1, -1);
      let a = 0;
      for (const o of out.values()) a += area(o.fig.box, f.box);
      if (a < bestA) { bestA = a; best = k; bestF = f; }
    }
    if (best < 0) return false;
    used.set('LIMB' + best, e.id);
    out.set(e.id, { slot: 'LIMB' + best, key: e.key, cls: 'S', look, fig: bestF });
    return true;
  }

  // 放不下（第一幕不会发生）：叠在最后一个槽上，提示一下，绝不崩
  function overflow(e, look) {
    const s = sc.eslots[sc.eslots.length - 1];
    if (typeof console !== 'undefined') console.warn('[stage] 编队放不下敌人', e.id, e.key);
    out.set(e.id, { slot: 'X', key: e.key, cls: look.cls, look, fig: fig(s, ECLS[look.cls] || ECLS.M, s.s || 1, -1) });
  }
}
