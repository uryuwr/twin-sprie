/* 演员接入（stage 内部；演员接入岗 2026-11-20）：骨骼演员渲染器的创建、预载、视图同步，以及"谁用哪套演员资产"的映射表。
 * 说明：D:\workspace\html\doc\twin-spire\dev\演员接入说明_v1.md；运行时：src/actors（只经 index.js 引入）。
 *
 * createCast(o) → Cast | null
 *   o = { doc, parent（L3 层，画布挂这里）, stageEl（#ts-stage，量舞台缩放）, grey（灰盒工厂）, report(e),
 *         renderer?（注入：node 单测传假 GL 渲染器）, heroes?, enemies?（缺省 HERO_ACTORS / ENEMY_ACTORS）, source? }
 *   不注入时自动判断：页面有 WebGL2（node 桩里没有）且 URL 不带 ?actors=0 才建；WebGL 初始化失败 / 已有别的渲染器 → null（整场灰盒）。
 * Cast：
 *   factory(o)   给 stage 的 Actor 工厂：有资产且模板已载 → 骨骼演员（stage_adapter）；否则灰盒（还在加载的打 data-wait，L3 加载中时藏起来）
 *   wants(o)     这个单位现在能换成骨骼演员吗（模板已载）
 *   ready        Promise：两位主角的模板载完（成败都算结束；失败的沿用灰盒并 report）
 *   need(keys) / onLoad(f)  敌人模板按需加载（性能 2026-11-21：主页 / 地图不载，进战斗建敌人时 factory 自动触发）；载完回调 f(id, ok)
 *   loading      还有模板在加载
 *   refit()      量 #ts-stage 的缩放，变了才 setView（只在加载完和 resize 防抖后调）
 *   sync(vm)     vm.speed → renderer.setSpeed（值没变渲染器自己跳过）
 *   destroy()    渲染器 dispose（只 dispose 自己建的）、移除画布和监听
 * 播放口径（制作人 2026-11-20 定：照搬演员演示页 doc/twin-spire/art/actors_v1 的效果）：待机动作默认开（呼吸、头发 / 裙摆 / 马尾弹簧，
 *   各实例相位不同），smoothPlayback（待机 30fps / 动作 60fps，按屏幕刷新挑帧），不跟随系统"减少动态"（制作人的 Windows 关了系统动画）。
 *   省电模式（setPowerSave(true)，存 localStorage；URL ?powersave=1 临时打开）= 静止待机：只在动作和 0.6 秒收尾里跑，其余零 rAF、零计时器。
 *   停：页面隐藏、#ts-stage 被藏起来（局内地图等界面盖住战斗时 battle_bridge 把它 visibility:hidden）、没有演员。每帧零分配（运行时）。
 * 统一渲染 v1（2026-11-20，缺省开）：演员不再自己建画布，而是托管在应用级全局舞台（src/render/stage.js）上，作为 'battle' 场景的世界层：
 *   舞台画折隙环境 / 星盘平台 / 光圈 / 点光，演员整体做描边、轮廓光、环境染色（说明 doc/twin-spire/dev/统一渲染_接入_v1.md）。
 *   #ts-stage 可见 → 舞台切到 'battle'；藏起来 → 'none'（零循环）。?render=legacy、没有 WebGL2、注入渲染器（单测）= 旧画面（本文件原逻辑）。
 *   全局舞台的画布同时挂 class ts-stg-actors（旧场景用这个选择器找"演员画布"）；它的内联 z-index 0 压过类上的 1，不会盖到 #ts-stage 上面。
 * 第二幕首领（技术美术 2026-11-21）：huanmu / qiandeng / hengSun / hengMoon / hengUnion 先是 work/act2_boss_art/build_actors.mjs 的程序占位，
 *   同日换成生图演员（work/act2_art/build.mjs，id 不变；占位脚本遇到生图资产会跳过）；
 *   ENEMY_ACTORS_P2 = 首领阶段二换造型的演员（一起预载），stage 在 e.phase 变成 2 的那一次用 replaceActor 原地换（cast.p2Of(key)）。
 *   说明 doc/twin-spire/dev/第二幕首领_程序演员_v1.md；第三幕（jian / iceArmor / qianxu / hawk3 / snowfang，阶段二 jian2 / qianxu2 / hawk32）同法，见 dev/第三幕首领_程序演员_v1.md；
 *   第三幕除冰甲（代码部件）外 2026-11-22 换成生图演员（work/act3_art/build.mjs，id 不变；见 dev/第三幕美术_接入_v1.md）；
 *   终幕（loomGuard / starTide / shuttleLord，阶段二 loomGuard2 / starTide2 / shuttleLord2；经纬三段 warpLoom / vegaWeft / loomHeart）见 dev/终幕首领_程序演员_v1.md。
 */
import { createActorRenderer, createSkeletalActorFactory, actorIdOf, urlSource, mapSource, DEFAULT_VIEW_RECT, ASSET_ROOT, procSource, isProcActor } from '../../actors/index.js';
import { CHARACTERS, SUBSPECIES, ENEMIES } from '../../core/index.js';
import { variantSource, LOOKS } from '../../actors/variant/index.js';   // 敌人变体（技术美术 2026-11-21）：亚种外观 + 个体微差
import { PALETTE } from '../../render/palette_data.js';
import { getPowerSave, setPowerSave, onPowerSave, POWER_SAVE_KEY } from '../../render/power.js';
import { ensureGlobalStage } from '../../render/stage.js';
import { writeAmb } from '../director.js';

export { getPowerSave, setPowerSave, POWER_SAVE_KEY };

/** 玩家席位的缺省演员（角色没有资产时用；调试战斗的 2P 是原型占位名"诺瓦"，按制作人要求演火枪少女）。 */
export const HERO_ACTORS = Object.freeze({ p1: 'lutia', p2: 'gunner' });
/** 角色键（core CHARACTERS）→ 演员资产。局内选角可能把火枪少女排在 1P：按角色（战斗状态里的角色名）认人，不按席位。 */
export const CHAR_ACTORS = Object.freeze({ lutia: 'lutia', gunner: 'gunner', rin: 'rin', nova: null, wind: null });
const NAME_TO_CHAR = new Map(Object.entries(CHARACTERS || {}).map(([k, c]) => [c.name, k]));
/** 某席位该用哪个演员：先认开战配置的 chars[pid]（局内选角的角色键），没有时按战斗状态里的角色名认；
 *  角色有资产用角色的，否则（诺瓦、?enc= 调试入口的占位名）用席位缺省 HERO_ACTORS。 */
export function heroFor(pid, name, heroes = HERO_ACTORS, chars = null) {
  const ch = chars && chars[pid] ? chars[pid] : name ? NAME_TO_CHAR.get(name) : null;
  const id = ch ? CHAR_ACTORS[ch] : null;
  return id || heroes[pid] || null;
}

/** 敌人 key（core ENEMIES 的 key）→ 演员资产目录名（assets/actors/<id>/）或程序演员 id（src/actors/proc：代码画 / 生图到位前的剪影）。
 *  null = 还没有资产，用灰盒占位。新敌人生图到位后：资产放进 assets/actors/<id>/（rig.json + PNG），这里改成目录名，再把 proc 表里的条目删掉。 */
const ENEMY_ACTORS_BASE = Object.freeze({
  crystal: 'crystal',   // 晶背甲兽
  stalker: 'stalker',   // 草原掠食者
  spore: 'spore',       // 孢子菇（2–3 只共用一份模板）
  jelly: 'jelly',       // 浮游水母（程序演员：代码画）
  drone: 'drone',       // 织星者维护机（程序演员：代码画）
  sentinel: 'sentinel', // 精英 · 失控哨兵
  behemoth: 'behemoth', // 精英 · 浮岩巨兽（源图头顶的三块浮岩拆成了 rock）
  rock: 'rock',         //   └ 浮岩（部件敌人，开场 3 块）
  hunter: 'hunter',     // 精英 · 牧风人猎手（源图里的猎鹰拆成了 hawk）
  hawk: 'hawk',         //   └ 猎鹰（部件敌人）
  ise: 'ise',           // 首领 · 守门者·伊瑟（分离肢体 + 光环，各自漂浮）
  skywing: 'cangyi',    // 第一幕首领 · 天穹圣兽·苍翼（生图 + 程序连续网格与权重：work/boss1_art/build.mjs；高空 = 姿态 high、俯冲 = attack_dive）
  sporeQueen: 'baoguan', // 第一幕首领 · 菌林之母·孢冠（闭伞；阶段二盛放见 ENEMY_ACTORS_P2，同一构建脚本）
  sporePod: 'spore',    //   └ 寄生孢囊（部件，长在玩家身前；占位同孢子菇）
  // —— 第二幕首领（生图 + 程序连续网格与权重：work/act2_art/build.mjs，第二幕技术美术 2026-11-21；dev/第二幕美术_接入_v1.md）——
  hengSun: 'hengSun',   // 日衡（身体升降表示秤倾：rig 的 idle.p.levels，stage bossLevel 按 nextPlus 给 ±1）
  hengMoon: 'hengMoon', //   └ 夜衡（同上）
  hengUnion: 'hengUnion', // └ 合衡（阶段二新敌人；代码画秤杆 / 秤盘 / 静日门扇；生成时 stage 补播 transform）
  huanmu: 'huanmu',     // 守门者·环暮（阶段一盘踞；阶段二衔尾环见 ENEMY_ACTORS_P2；昼面朝向 = stage dayFace 贴花）
  qiandeng: 'qiandeng', // 守门者·千灯（阶段一巨像；阶段二灯芯见 ENEMY_ACTORS_P2；灯数 = idle.p.levels，stage bossLevel 给 e.lamps）
  // —— 第三幕首领（程序占位：work/act3_boss_art/build_actors.mjs；生图到位后整目录替换，键不变；技术美术 2026-11-21）——
  jian: 'jian',         // 守门者·缄（阶段一冰封之躯；阶段二渊心见 ENEMY_ACTORS_P2）
  iceArmor: 'iceArmor', //   └ 冰甲（部件，开场 3 片）
  qianxu: 'qianxu',     // 守门者·千须（阶段一须林；阶段二深喉见 ENEMY_ACTORS_P2）
  hawk3: 'hawk3',       // 守门者·霜冠 · 霍克（阶段二冰冠解冻见 ENEMY_ACTORS_P2）
  snowfang: 'snowfang', //   └ 冰狼雪牙（部件）
  // —— 终幕首领（work/act4_boss_art/build_actors.mjs，终幕程序演员岗 2026-11-21；dev/终幕首领_程序演员_v1.md）——
  //    织机守卫 / 梭长 / 经 / 维迦 = 生图到位前的程序占位（整目录替换，键不变）；星潮、经纬之心 = 代码即正式形象。经纬三段是三个独立敌人，依次站首领位
  loomGuard: 'loomGuard',     // 守关 · 织机守卫·回响（阶段二织网见 ENEMY_ACTORS_P2；孢冠回响的 sporePod 复用 spore，站宿主身前）
  starTide: 'starTide',       // 守关 · 星潮·无昼（阶段二大潮见 ENEMY_ACTORS_P2）
  shuttleLord: 'shuttleLord', // 守关 · 梭长·考线者（阶段二终考见 ENEMY_ACTORS_P2）
  warpLoom: 'warpLoom',       // 最终首领 · 经纬 阶段一「经」
  vegaWeft: 'vegaWeft',       // 最终首领 · 阶段二「纬·维迦」（生成时补播 transform：光丝聚拢）
  loomHeart: 'loomHeart',     // 最终首领 · 阶段三「织·经纬之心」（生成时补播 transform：环一道道展开）
  dummy: 'dummy',       // 木桩（调试；程序演员）
  // —— 第二幕（程序演员：灯烬蛾 / 灯笼精 / 沙脊鳐 / 机关弩车 / 执灯使的灯笼 = 代码画；持灯学徒 / 砂阶蜥 / 巡卫偶 / 执灯使 / 鸣钟机楼 / 拽阶巨偶 =
  //    生图 + 单图程序网格与权重（work/act2_art/build.mjs，2026-11-21；钟摆、缆绳是代码画的附加件；执灯使背后的灯笼擦掉了，由部件敌人 heraldLantern 演）——
  emberMoth: 'emberMoth', lanternSprite: 'lanternSprite', lampAcolyte: 'lampAcolyte', sandRay: 'sandRay', stepLizard: 'stepLizard',
  ballista: 'ballista', wardenPuppet: 'wardenPuppet', dawnHerald: 'dawnHerald', heraldLantern: 'heraldLantern', bellTower: 'bellTower', haulGolem: 'haulGolem',
  // —— 第三幕（程序演员：冰魄 / 荧鳞鱼群 / 冰封殖民机兵 / 渊幕 / 光点 = 代码画，src/actors/proc/act3.js；猎手 / 渊鳗 / 鮟鱇 / 蛛蟹 / 巨鲸 / 锚-7 =
  //    生图 + 单图程序网格与权重（work/act3_art/build.mjs，2026-11-22，原先的程序剪影已删；首领 缄 / 千须 / 霜冠 与雪牙同批换成生图演员，冰甲仍是代码部件）——
  iceWisp: 'iceWisp', glintFish: 'glintFish', frostHarpooner: 'frostHarpooner', colonyBot: 'colonyBot', abyssEel: 'abyssEel', lampAngler: 'lampAngler', spikeCrab: 'spikeCrab',
  songWhale: 'songWhale', anchor7: 'anchor7', abyssVeil: 'abyssVeil', veilMote: 'veilMote',
});/** 敌人亚种（敌人变体 v1，src/core/data/subspecies.js）：凡是带 base 的敌人定义 → '基础演员~外观名^强度档'
 *  （src/actors/variant 的加载源从基础演员派生：区域换色 / 程序花纹 / 程序装饰 / 体型；vtier: 2 = 强化亚种：更大、装饰更多、头顶光环）。
 *  基础种还没有演员时也是 null（灰盒）。上面的基础表改了，亚种自动跟着走。 */
export const ENEMY_ACTORS = Object.freeze(Object.assign({}, ENEMY_ACTORS_BASE, subActors(ENEMY_ACTORS_BASE)));
function subActors(base) {
  const out = {};
  for (const s of SUBSPECIES) out[s.key] = base[s.base] ? base[s.base] + '~' + s.look : null;
  for (const k in ENEMIES) {
    const d = ENEMIES[k];
    if (!d || !d.base || ENEMY_ACTORS_BASE[k] !== undefined) continue;
    out[k] = base[d.base] ? base[d.base] + (d.look ? '~' + d.look : '') + (d.vtier >= 2 ? '^' + d.vtier : '') : null;
  }
  return out;
}
/** 外观表按"敌人 key~外观"写；基础演员 id 和敌人 key 不同时（借模板的占位），在这里给出别名。 */
function lookAliases(base) {
  const out = {};
  for (const s of SUBSPECIES) { const a = base[s.base], L = LOOKS[s.base + '~' + s.look]; if (a && a !== s.base && L) out[a + '~' + s.look] = L; }   // 强度档在加载源里按这条放大
  return out;
}


/** 首领阶段二换造型：敌人 key → 阶段二演员（同一个敌人 e.phase 变成 2 时，stage 原地换成它；衡的阶段二是新敌人 hengUnion，不在这里）。 */
export const ENEMY_ACTORS_P2 = Object.freeze({
  sporeQueen: 'baoguan2', // 孢冠 · 盛放（换上后补播 transform：伞盖展开 + 孢子喷发 boss_fx.js）
  huanmu: 'huanmu2',      // 环暮 · 衔尾环（换上后补播 transform：一圈转进来、闪一下）
  qiandeng: 'qiandeng2',  // 千灯 · 灯芯（换上后补播 transform：火焰涨开、灯架散到位）
  jian: 'jian2',          // 缄 · 渊心（第三幕）
  qianxu: 'qianxu2',      // 千须 · 深喉
  hawk3: 'hawk32',        // 霜冠 · 冰冠解冻（冰冠碎成三块、冰团化去一截）
  loomGuard: 'loomGuard2',     // 终幕 · 织机守卫 · 织网（换上后补播 transform：经纬网张开、多一对梭）
  starTide: 'starTide2',       // 终幕 · 星潮 · 大潮（身后再起一道浪、远侧的臂扬起）
  shuttleLord: 'shuttleLord2', // 终幕 · 梭长 · 终考（冠环展开成经纬盘、升起第二枚梭）
});

/** 要预载的演员（去重，跳过 null）。extra = 另外要一起预载的映射（阶段二演员表）。 */
export function preloadIds(heroes, enemies, extra) {
  const s = new Set();
  for (const k in heroes) if (heroes[k]) s.add(heroes[k]);
  for (const k in enemies) if (enemies[k]) s.add(enemies[k]);
  for (const k in extra || {}) if (extra[k]) s.add(extra[k]);
  return [...s];
}

const W = 1600;

/** 正式战斗的演员播放参数（= 演员演示页）。 */
export const BATTLE_PLAYBACK = Object.freeze({ smoothPlayback: true, followSystemMotion: false });

/* ———— 省电模式（设置项；默认关）————
 * 唯一实现挪到了 src/render/power.js（全局舞台也要读）；这里原样转出，设置界面照旧调 setPowerSave(on)。 */

function autoOn(doc) {
  const win = doc && doc.defaultView;
  if (!win || typeof win.WebGL2RenderingContext !== 'function') return false;
  try { if (/(?:^|[?&])actors=0(?:&|$)/.test(String(win.location && win.location.search).slice(1))) return false; } catch (e) { /* 拿不到地址：照常开 */ }
  return true;
}

/** 浏览器里的加载源：优先 Vite 资源表（构建产物里的带哈希地址、自动带部署基础路径）；表模块加载失败退回按 URL 取。 */
function browserSource() {
  let base = '/';
  try { base = (import.meta.env && import.meta.env.BASE_URL) || '/'; } catch (e) { /* 非 Vite 环境 */ }
  const p = import('./cast_assets.js').then(
    (m) => (m.ACTOR_URLS && Object.keys(m.ACTOR_URLS).length ? mapSource(m.ACTOR_URLS, '/' + ASSET_ROOT) : urlSource(base + ASSET_ROOT)),
    () => urlSource(base + ASSET_ROOT));
  return {
    kind: 'lazy',
    rig: (id) => p.then((s) => s.rig(id)),
    image: (id, f) => p.then((s) => s.image(id, f)),
    blob: (id, f) => p.then((s) => s.blob(id, f)),   // 敌人变体的遮罩图要按"不预乘"解码
  };
}

/** 正式战斗的加载源：浏览器资源表 → 程序演员（现画）→ 敌人变体（亚种外观 / 遮罩 / 装饰）。 */
function castSource(doc, injected) {
  const bs = injected || browserSource();   // 注入的加载源（node 单测）也包一层变体：亚种外观 id 照样能派生
  return variantSource(injected || procSource(bs, doc), { palette: PALETTE, raw: bs, doc, looks: lookAliases(ENEMY_ACTORS_BASE) });
}

/** 能不能现画程序演员的纹理（有 OffscreenCanvas，或文档能建带 2D 上下文的画布）。node 桩里不能 → 程序演员按灰盒。 */
function canPaint(doc) {
  if (typeof OffscreenCanvas === 'function') return true;
  try { const c = doc && doc.createElement && doc.createElement('canvas'); return !!(c && typeof c.getContext === 'function' && c.getContext('2d')); } catch (e) { return false; }
}
/** 不能现画时把程序演员从映射表里拿掉（= 灰盒），其余原样。 */
function withProc(map, ok) {
  if (ok) return map;
  const out = {};
  for (const k in map) out[k] = map[k] && isProcActor(String(map[k]).split('~')[0]) ? null : map[k];   // 亚种外观 'jelly~deep' 按基础演员判
  return out;
}

export function createCast(o) {
  const doc = o.doc;
  const heroes = o.heroes || HERO_ACTORS, enemies = withProc(o.enemies || ENEMY_ACTORS, canPaint(doc));
  const enemiesP2 = withProc(o.enemiesP2 || ENEMY_ACTORS_P2, canPaint(doc));
  const report = typeof o.report === 'function' ? o.report : () => {};
  let r = o.renderer || null, own = false, canvas = null, gs = null;
  // 统一渲染：浏览器里自动建演员时，托管到全局舞台（单测注入渲染器、?render=legacy、没有 WebGL2 → 旧画面）
  if (!r && o.unified !== false && autoOn(doc)) {
    try { gs = ensureGlobalStage(doc); } catch (e) { report(e); gs = null; }
    if (gs) {
      try {
        r = createActorRenderer(gs.canvas, Object.assign({ source: castSource(doc, o.source), idleMode: getPowerSave() ? 'still' : 'breathe', host: gs.actorHost() }, BATTLE_PLAYBACK));
        own = true;
        gs.canvas.classList.add('ts-stg-actors');
      } catch (e) { report(e); r = null; gs = null; }
    }
  }
  if (!r) {
    if (!autoOn(doc)) return null;
    canvas = doc.createElement('canvas');
    canvas.setAttribute('class', 'ts-stg-actors');
    canvas.setAttribute('aria-hidden', 'true');
    if (o.parent) o.parent.appendChild(canvas);
    try {
      r = createActorRenderer(canvas, Object.assign({ source: castSource(doc, o.source), idleMode: getPowerSave() ? 'still' : 'breathe' }, BATTLE_PLAYBACK));
    } catch (e) {
      // 一页只能有一个渲染器（热更新时旧战场没销毁）：本场沿用灰盒
      canvas.remove();
      report(e);
      return null;
    }
    if (!r.ok) {
      if (typeof console !== 'undefined') console.warn('[stage] WebGL2 不可用（' + r.error + '），整场沿用灰盒');
      r.dispose();
      canvas.remove();
      return null;
    }
    own = true;
  }

  const skel = createSkeletalActorFactory(r, { heroes, enemies, fallback: o.grey });
  /* 按需加载（性能 2026-11-21）：建 cast 时（主页启动就 mount 了）只载两位主角；敌人模板（含亚种 / 强化档的遮罩、装饰、花纹图集）
   * 等这一场的名单出来（进战斗 / 跃迁开始那一刻 stage 建敌人）才载，同时把它的阶段二演员一起载上。载完回调 onLoad（stage 原地换人）。 */
  const pending = new Set(), loaded = [];
  function load(id) {
    if (!id || r.disposed || r.has(id) || pending.has(id)) return;
    pending.add(id);
    r.preload([id]).then(
      () => { pending.delete(id); for (const f of loaded.slice()) f(id, true); },
      (e) => { pending.delete(id); report(new Error('[stage] 演员 ' + id + ' 加载失败，沿用灰盒：' + ((e && e.message) || e))); for (const f of loaded.slice()) f(id, false); },
    );
  }
  const heroIds = preloadIds(heroes, {}, null);
  for (const id of heroIds) load(id);
  const ready = Promise.all(heroIds.map((id) => (r.has(id) ? true : r.preload([id]).then(() => true, () => false)))).then(() => undefined);

  function wants(ao) {
    const id = actorIdOf(ao, heroes, enemies);
    return !!(id && !r.disposed && r.has(id));
  }
  function factory(ao) {
    if (wants(ao)) return skel(ao);
    const a = o.grey(ao);
    const id = actorIdOf(ao, heroes, enemies);
    if (id && !r.disposed && !r.has(id)) {
      load(id);
      if (ao && ao.kind === 'enemy' && ao.key) load(enemiesP2[ao.key] || null);
    }
    if (id && pending.has(id) && a.el) a.el.setAttribute('data-wait', '');
    return a;
  }
  /** 预载一批敌人 key 的演员（含阶段二）；返回 Promise（全部结束，成败都算）。 */
  function need(keys) {
    const ids = [];
    for (const k of keys || []) { const id = enemies[k] || null, p2 = enemiesP2[k] || null; for (const x of [id, p2]) if (x) { load(x); ids.push(x); } }
    return Promise.all(ids.map((id) => (r.has(id) || !pending.has(id) ? true : new Promise((res) => { const f = (x) => { if (x === id) { loaded.splice(loaded.indexOf(f), 1); res(true); } }; loaded.push(f); })))).then(() => undefined);
  }

  // —— 视图：画布像素 = 设计矩形 × 舞台缩放 × DPR（resize 防抖 150ms，值变了才重设） ——
  const win = doc && doc.defaultView;
  let vk = '', rzT = 0;
  function refit() {
    if (r.disposed || gs) return;            // 统一渲染：视图归全局舞台（它自己量 #app）
    const st = o.stageEl;
    const rc = st && st.getBoundingClientRect ? st.getBoundingClientRect() : null;
    const k = rc && rc.width > 0 ? rc.width / W : 0;
    if (!(k > 0)) return;
    const dpr = (win && win.devicePixelRatio) || 1;
    const key = k.toFixed(4) + '|' + dpr;
    if (key === vk) return;
    vk = key;
    r.setView({ rect: DEFAULT_VIEW_RECT, k, dpr });
  }
  const onResize = () => { if (rzT) clearTimeout(rzT); rzT = setTimeout(() => { rzT = 0; refit(); }, 150); };
  if (own && !gs && win && win.addEventListener) win.addEventListener('resize', onResize);
  refit();

  // —— 待机模式：省电 = still，否则 breathe（注入的渲染器也按这个口径；单测可传 o.powerSave 固定） ——
  const applyPS = (on) => { if (!r.disposed) r.setIdleMode(on ? 'still' : 'breathe'); };
  applyPS(o.powerSave !== undefined ? !!o.powerSave : getPowerSave());
  const offPS = o.powerSave === undefined ? onPowerSave(applyPS) : null;

  // —— 战斗被藏起来（局内界面盖住、#ts-stage visibility:hidden / display:none）→ setActive(false)：零 rAF、零计时器 ——
  let mo = null;
  function syncVisible() {
    const st = o.stageEl;
    if (!st || !win || typeof win.getComputedStyle !== 'function' || r.disposed) return;
    const cs = win.getComputedStyle(st);
    const vis = !(cs.visibility === 'hidden' || cs.display === 'none' || st.hidden);
    r.setActive(vis || !!(gs && !gs.disposed && gs.scene === 'home'));   // 主页借用演员渲染器画两位主角（src/menu/home_actors.js）：主页时不停
    if (gs && !gs.disposed) {
      if (vis && gs.scene !== 'battle') gs.setScene('battle', { act: act || 1 });
      else if (!vis && gs.scene === 'battle') gs.setScene('none');
    }
  }
  /** 战斗所在的幕（色板）：开战配置的 act（或 ?act=），没有就第一幕。 */
  let act = 1;
  try { const m = /(?:^|[?&])act=([1-4])(?:&|$)/.exec(String(win && win.location && win.location.search).slice(1)); if (m) act = +m[1]; } catch (e) { /* */ }
  if (doc && doc.documentElement) writeAmb(doc.documentElement, act);   // 开局按缺省 / ?act= 的幕写一次面板环境光
  function setAct(n) {
    if (!(n >= 1)) return;
    act = n;
    if (doc && doc.documentElement) writeAmb(doc.documentElement, n);   // 面板吃本幕环境光（UI 动效统一 §2.4）
    if (gs && !gs.disposed && gs.scene === 'battle' && gs.params.act !== String(n)) gs.setParams({ act: n });   // 跃迁已按这一幕切好就不再置脏（不让环境重画一遍）
  }
  if (own && win && typeof win.MutationObserver === 'function' && o.stageEl) {
    mo = new win.MutationObserver(syncVisible);
    mo.observe(o.stageEl, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    syncVisible();
  }

  /* 导演时钟（顿帧 + 慢放，特效 v2 · 敌人母题 / 演员跟慢放 2026-11-21）：
   *   顿帧（UI 动效统一 · 导演 HIT 表）：命中那一刻把演员时间压到几乎停住 ms 毫秒（不能用 setSpeed(0)：0 = 快进到结局）；
   *   慢放：稀有卡收尾 / 合体技 / 敌人大招的特效慢放（vfx.slow）演员一起慢——订阅全局舞台特效引擎的 onWarp（同一条时间扭曲：先顿帧、再慢放、再 1:1）。
   *   一条时间线 { 顿帧到几时, 慢放到几时, 慢放倍率 }，演员速度 = vm.speed × 当前段倍率；到段尾一次性计时器切下一段，不起循环。
   *   sync 只记目标速度，按时间线写。 */
  let want = 1, timer = 0;
  const TL = { f: 0, s: 0, k: 1 };   // 墙钟毫秒（performance.now）
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const FREEZE_K = 0.02;
  function applyClock() {
    if (r.disposed) return;
    if (timer) { clearTimeout(timer); timer = 0; }
    const t = now();
    let k = 1, next = 0;
    if (t < TL.f) { k = FREEZE_K; next = TL.f; }
    else if (t < TL.s) { k = TL.k; next = TL.s; }
    r.setSpeed(want > 0 ? want * k : want);
    if (next) timer = setTimeout(applyClock, Math.max(1, next - t + 1));
  }
  function sync(vm) {
    if (!vm || typeof vm.speed !== 'number' || r.disposed) return;
    if (want === vm.speed && !timer) return r.setSpeed(want);   // 值没变渲染器自己跳过
    want = vm.speed;
    applyClock();
  }
  const canFreeze = !o.renderer;   // 注入的渲染器（单测假时钟）不顿帧：恢复计时器走真时钟，假时钟里会一直停着
  function freeze(ms) {
    if (!canFreeze || !(ms > 0) || r.disposed || !(want > 0)) return;
    const t = now();
    TL.f = Math.max(TL.f, t + ms);
    if (TL.s > t && TL.s < TL.f) TL.s = TL.f;
    applyClock();
  }
  /** 特效引擎的时间扭曲（剩余顿帧秒、剩余慢放秒、慢放倍率）→ 演员时间线（取更长的那一个，不缩短已有的顿帧）。 */
  function warp(w) {
    if (!canFreeze || !w || r.disposed) return;
    const t = now();
    if (!(w.freeze > 0) && !(w.slow > 0)) { if (TL.s > t && TL.f <= t) { TL.s = t; applyClock(); } return; }   // 清场：慢放立刻结束（顿帧留给自己的计时器）
    if (w.freeze > 0) TL.f = Math.max(TL.f, t + w.freeze * 1000);
    if (w.slow > 0 && w.k > 0 && w.k < 1) { TL.s = Math.max(TL.s, Math.max(TL.f, t + w.freeze * 1000) + w.slow * 1000); TL.k = w.k; }
    applyClock();
  }
  const offWarp = gs && gs.vfx && typeof gs.vfx.onWarp === 'function' ? gs.vfx.onWarp(warp) : null;

  function destroy() {
    if (offPS) offPS();
    if (timer) { clearTimeout(timer); timer = 0; }
    if (offWarp) offWarp();
    if (mo) { mo.disconnect(); mo = null; }
    if (rzT) { clearTimeout(rzT); rzT = 0; }
    if (own && !gs && win && win.removeEventListener) win.removeEventListener('resize', onResize);
    if (own) { r.dispose(); if (canvas) canvas.remove(); }
    if (gs && !gs.disposed) {
      gs.setDecal('ring', null);
      gs.canvas.classList.remove('ts-stg-actors');
      if (gs.scene === 'battle') gs.setScene('none');
    }
  }

  return {
    factory, wants, ready, need, refit, sync, freeze, destroy, syncVisible, setAct,
    /** 按需加载的模板载完（成败都回调）：f(id, ok)；返回取消函数。 */
    onLoad: (f) => { loaded.push(f); return () => { const i = loaded.indexOf(f); if (i >= 0) loaded.splice(i, 1); }; },
    /** 测试：演员时间线（导演时钟）与当前倍率。 */
    clock: () => ({ freezeUntil: TL.f, slowUntil: TL.s, k: TL.k, want, speed: r.speedNow != null ? r.speedNow : null }),
    /** 统一渲染的全局舞台（旧画面为 null）。 */
    get stage() { return gs; },
    get unified() { return !!gs; },
    /** 席位 pid 现在该用的演员 id（按战斗状态里的角色名）与某个单位当前用的 id。 */
    heroFor: (pid, name, chars) => heroFor(pid, name, heroes, chars),
    idOf: (ao) => actorIdOf(ao, heroes, enemies),
    /** 敌人 key 的阶段二演员 id（没有 / 模板没载好 → null：沿用阶段一演员，只给辉光）。 */
    p2Of: (key) => { const id = enemiesP2[key] || null; return id && !r.disposed && r.has(id) ? id : null; },
    isSkel: (a) => !!(a && a.skel),
    get loading() { return pending.size > 0; },
    get renderer() { return r; },
  };
}
