/* music_director.js · 什么时候放哪首（局外成长 / 进阶 / 配乐岗 2026-11-21）。订阅 ./index.js 的事件，不改界面 / 战斗代码：
 *   'scene'  { scene, screen, act, inRun, battle: { enc, tier } | null }   局外换屏、进战斗
 *   'battle' 战斗事件原样转发（带 hp: {p1, p2} 生命比例、down: {p1, p2}）：victory / defeat → 胜负短乐句；enemyPhase / 倒下 / 低血 → 局势层
 *   onState  { powerSave, … }                                             省电模式 = 音乐停（页面隐藏由引擎挂起整个 AudioContext）
 * 选曲是纯函数 trackFor / intensityFor（node 单测直接测）。测试接口 window.__music（state / stats / log / whenReady / engine）。 */
import { createMusicEngine } from './music.js';
import { getPowerSave } from '../render/power.js';
import { MAX_ACT } from '../run/acts.js';

const MAP_SCREENS_REST = new Set(['shop', 'camp', 'split']);
const MENU_SCREENS = new Set(['title', 'mode', 'select', 'meta', 'codex', 'lobbyHost', 'lobbyJoin', 'lanSelect']);
const clampAct = (a) => Math.max(1, Math.min(4, a | 0 || 1));
/** 玩家 40 秒无输入时音乐也淡出（音效补完岗的 onState.idle）：任务书定"待机时音乐可以继续放"，缺省关；制作人要更省电时改 true（待确认清单）。 */
export const IDLE_FADE = false;

/** 场景 → 曲目 id。ctx.prev = 上一个界面（结算页：从虫洞过场来 = 走完最后一幕 → 结局；从战斗 / 地图来 = 失败或放弃 → 主菜单曲）。 */
export function trackFor(s, ctx = {}) {
  if (!s) return null;
  if (s.battle || s.screen === 'battle') {
    const tier = (s.battle && s.battle.tier) || 'normal';
    return tier === 'boss' ? 'boss' + clampAct(s.act) : tier === 'elite' ? 'elite' : 'battle';
  }
  if (!s.inRun || MENU_SCREENS.has(s.screen)) return 'menu';
  if (s.screen === 'result') return ctx.prev === 'worm' ? 'ending' : 'menu';
  if (s.screen === 'worm') return 'menu';                       // 虫洞过场：回到星海
  if (MAP_SCREENS_REST.has(s.screen)) return 'rest';           // 商店 / 营地 / 分头行动
  return 'map' + clampAct(s.act);                              // 地图、事件、奖励、宝箱、选牌、碎片……
}
/** 局势层要不要推上来：有人倒下、有人生命 < 35%、首领进了阶段二。 */
export function intensityFor(b) {
  if (!b) return 0;
  if (b.down && (b.down.p1 || b.down.p2)) return 1;
  if (b.hp && Math.min(b.hp.p1 == null ? 1 : b.hp.p1, b.hp.p2 == null ? 1 : b.hp.p2) < 0.35) return 1;
  if (b.tier === 'boss' && (b.phase || 1) >= 2) return 1;
  return 0;
}
/** 渲染排期（音效补完岗 2026-11-21 拆账：地图静止 CPU 3–16% 来自"进地图那一刻"开的渲染）。只在本来就在动 / 刚有交互的时刻开渲染：
 *  - 空闲期预渲染开始（whenPreloaded）或首次交互，先到者：当前曲 + 本幕地图 + 胜负短乐句（warmFor(null)）
 *  - 进战斗的跃迁开始（'scene' 带 battle）：这一场的战斗曲插队首；没渲过的话顺带本幕地图（读档续玩第二幕起时首次交互排的是第一幕）与商店 / 营地曲（跃迁 1.8 s + 开场演出里渲完）
 *  - 幕末虫洞 / 星图碎片过场：下一幕的地图曲 + 首领曲；最后一幕的虫洞 → 结局曲
 *  其余界面（地图、事件、奖励、商店、结算……都是静止画面）只放已经渲好 / 正在排的，不开新渲染（renderOk = false）。 */
export function warmFor(s) {
  if (!s) return ['win', 'lose'];
  const a = clampAct(s.act);
  if (s.battle || s.screen === 'battle') return s.inRun ? ['map' + a, 'rest'] : [];
  if (s.inRun && (s.screen === 'worm' || s.screen === 'frag')) return a < MAX_ACT ? ['map' + (a + 1), 'boss' + (a + 1)] : ['ending'];
  return [];
}
/** 这个界面上能不能为当前曲开新渲染：战斗（跃迁开始时排）、虫洞 / 碎片过场可以；其余静止画面不行。 */
export function renderOk(s) {
  return !!(s && (s.battle || s.screen === 'battle' || (s.inRun && (s.screen === 'worm' || s.screen === 'frag'))));
}
/** ?music=0：整个配乐不启动（性能拆账用，同 ?audio=0）。 */
export function musicOff() { try { return typeof location !== 'undefined' && new URLSearchParams(location.search).get('music') === '0'; } catch (e) { return false; } }

export function createMusic(audio) {
  const eng = createMusicEngine(audio), off = musicOff();
  const B = { tier: null, phase: 1, hp: null, down: null };
  let lastWin = false, scene = null, prev = null, started = false, warmed = false;
  const apply = () => {
    if (off) return;
    const id = trackFor(scene, { prev });
    if (id) eng.play(id, { noRender: started && !renderOk(scene) }); else eng.stop();   // 首批开排之前：排进队列（渲染等 whenPreloaded / whenStarted）
    if (started) for (const p of warmFor(scene)) eng.prefetch(p);
  };
  // 首批：当前曲（play 已排）+ 本幕地图 + 胜负短乐句——空闲期预渲染开始（whenPreloaded，页面就绪后的 requestIdleCallback，排在音效包之后、串行）
  // 或首次交互时，取先到的。只在局外 app 发过 scene 之后（?enc= 调试战斗没有 scene：不渲染任何曲目，
  // 否则第一次点牌就开渲染，落进 battle_idle_perf 的 C 段，2026-11-21 实测全进程 44.85%）
  const firstWarm = () => {
    if (warmed || !started || !scene || off) return;
    warmed = true;
    const a = scene.inRun ? clampAct(scene.act) : 1, cur = trackFor(scene, { prev });
    if (cur) eng.play(cur);   // 当前曲（首次交互时就在的那个画面，常是主菜单）：可以渲
    for (const p of ['map' + a].concat(warmFor(null))) eng.prefetch(p);
  };
  const onReady = () => { if (started) return; started = true; if (scene) apply(); firstWarm(); };
  if (!off) { audio.whenStarted().then(onReady); if (typeof audio.whenPreloaded === 'function') audio.whenPreloaded().then(onReady); }
  audio.on('scene', (s) => {
    prev = scene && scene.screen; scene = s;
    if (s && (s.battle || s.screen === 'battle')) { B.tier = (s.battle && s.battle.tier) || 'normal'; B.phase = 1; B.hp = null; B.down = null; eng.setIntensity(0); }
    apply();
    firstWarm();
  });
  audio.on('battle', (e) => {
    if (!e) return;
    if (e.hp) B.hp = e.hp;
    if (e.down) B.down = e.down;
    if (e.type === 'battleStart') { B.phase = 1; eng.setIntensity(0); }
    if (e.type === 'enemyPhase' && e.phase) B.phase = Math.max(B.phase, e.phase);
    if (off) return;
    if (e.type === 'victory') { lastWin = true; eng.stinger('win'); return; }
    if (e.type === 'defeat') { lastWin = false; eng.stinger('lose'); return; }
    eng.setIntensity(intensityFor(B));
  });
  eng.setBlocked(!!getPowerSave());   // 开局就是省电模式时也不放
  audio.onState((st) => { eng.setBlocked(!!(st && (st.powerSave || (IDLE_FADE && st.idle)))); eng.setPaused(!!(st && st.hidden)); });   // 页面隐藏：渲染队列暂停（正在渲的那首渲完）
  const api = { engine: eng, state: () => Object.assign({ scene: scene && scene.screen, lastWin, battle: Object.assign({}, B) }, eng.state()), stats: eng.stats, log: eng.log, whenReady: eng.whenReady };
  if (typeof window !== 'undefined') window.__music = api;
  return api;
}
