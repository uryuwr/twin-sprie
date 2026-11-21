/* 游戏音频入口（程序音效 v2 · ② 魔导科技）。视图、局外界面、配乐、剧情只 import 本文件，不直接碰引擎。
 * - 首次用户交互（pointerdown / pointerup / keydown，window 捕获阶段，只装一次）时 init：建 AudioContext + 分片预渲染
 *   （core 包：界面 / 卡牌约 0.2 s 可播；atk / meta 包紧随其后；每一幕的包进入那一幕时 need('actN')，见 doc/twin-spire/dev/音效接入_v2.md）。
 * - 页面隐藏：环境停 + 挂起 AudioContext（音乐等随上下文原地暂停）；省电模式（render/power.js）：环境底噪关掉（音乐由配乐岗按 onState 停）。
 * - 设置：总音量 / 音效 / 界面 / 环境 / 音乐 五档 + 静音，存 localStorage 'ts.audio'；16 个关键音效的 A / B 版存 'ts.audio.ab'。
 * - 没有 Web Audio（node 单测、老浏览器）时一切调用都是空操作，不抛错。
 * 测试接口：window.__audio = { log(), state(), stats(), ready(), settings() }（main.js 挂）。
 *
 * 给配乐岗（音乐总线，2026-11-21 与 a3aeb0a9e3291b69b 约定）：context() / whenStarted() / musicBus() / setMusicActive(on) / renderOffline(o) /
 *   duck(o) / duckHold(key, o) / duckRelease(key) / onState(fn) / on(type, fn)（'scene' | 'battle' | 'cutin' | 'story'）。
 * 给剧情演出岗：story.open() / story.close() / story.type(ch) / story.line() / story.prompt()（逐字音 + 对话框闪避）。 */
import * as sfx from './sfx.js';
import * as bank from './sfx_bank.js';
import { getPowerSave, onPowerSave } from '../render/power.js';

export const AUDIO_KEY = 'ts.audio';
export const AB_KEY = 'ts.audio.ab';
export const AUDIO_DEFAULTS = Object.freeze({ master: 0.8, sfx: 1, ui: 0.8, amb: 0.7, music: 0.6, mute: false });
const VOL_KEYS = ['master', 'sfx', 'ui', 'amb', 'music'];
const LOG_MAX = 400;

const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
let settings = loadSettings();
let picks = loadPicks();
let armed = false, started = false, readyP = null, scene = null, startRes = null;
const startP = new Promise((r) => { startRes = r; });
const log = [];
const info = { initMs: null, readyMs: null, error: null };
const wanted = new Set();                 // init 之前就请求过的包（init 后补渲染）
const subs = new Map();                   // on(type) 订阅
const stateSubs = new Set();
let musicOn = false, hiddenNow = false;

export function loadSettings(st = store()) {
  const out = Object.assign({}, AUDIO_DEFAULTS);
  try {
    const o = st ? JSON.parse(st.getItem(AUDIO_KEY) || 'null') : null;
    if (o && typeof o === 'object') {
      for (const k of VOL_KEYS) if (o[k] != null && Number.isFinite(+o[k])) out[k] = Math.max(0, Math.min(1, +o[k]));
      if (o.mute != null) out.mute = !!o.mute;
    }
  } catch (e) { /* 存储被禁用 / 内容坏了：用默认 */ }
  return out;
}
/** A / B 版选择：只认音色库里有 B 版的 id、值只认 'a' | 'b' */
export function loadPicks(st = store()) {
  const out = {};
  try {
    const o = st ? JSON.parse(st.getItem(AB_KEY) || 'null') : null;
    if (o && typeof o === 'object') for (const d of bank.SOUNDS) if ((d.variants || 1) > 1 && (o[d.id] === 'a' || o[d.id] === 'b')) out[d.id] = o[d.id];
  } catch (e) { /* 坏了：用音色库 PICK */ }
  return out;
}
function saveSettings() { try { const s = store(); if (s) s.setItem(AUDIO_KEY, JSON.stringify(settings)); } catch (e) { /* 存储被禁用：只本次生效 */ } }
function savePicks() { try { const s = store(); if (s) s.setItem(AB_KEY, JSON.stringify(picks)); } catch (e) { /* 同上 */ } }
/** URL ?audio=0：整个音频不启动（性能拆账开关，性能工程/范例.md #9） */
const urlOff = (() => { try { return /(?:^|[?&])audio=0(?:&|$)/.test(String((globalThis.location && globalThis.location.search) || '').slice(1)); } catch (e) { return false; } })();
/** URL ?music=0：音乐总线不给（musicBus / renderOffline 返回 null，配乐不出声、不渲染），只拆账用 */
const urlNoMusic = (() => { try { return /(?:^|[?&])music=0(?:&|$)/.test(String((globalThis.location && globalThis.location.search) || '').slice(1)); } catch (e) { return false; } })();
export const supported = () => !urlOff && (typeof globalThis.AudioContext === 'function' || typeof globalThis.webkitAudioContext === 'function');

/* —— 订阅（配乐 / 测试） —— */
/** 订阅音频侧的事件：'scene' 换屏 / 进战斗，'battle' 战斗事件（带两人生命比例），'cutin' 切入开播 / 结束，'story' 对话框开关。返回取消函数。 */
export function on(type, fn) {
  let s = subs.get(type);
  if (!s) subs.set(type, (s = new Set()));
  s.add(fn);
  return () => s.delete(fn);
}
/** 发给订阅者（battle_view / run_audio / story 用）；订阅者抛错不影响声音 */
export function notify(type, payload) {
  const s = subs.get(type);
  if (!s || !s.size) return;
  for (const fn of Array.from(s)) { try { fn(payload); } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[audio] notify ' + type + ': ' + (e && e.message || e)); } }
}
/** 状态变化（页面隐藏 / 省电 / 静音 / 已启动）回调：fn({ hidden, powerSave, muted, started }) */
export function onState(fn) { stateSubs.add(fn); return () => stateSubs.delete(fn); }
function emitState() { const st = { hidden: hiddenNow, powerSave: getPowerSave(), muted: settings.mute, started, idle: userIdle }; for (const fn of Array.from(stateSubs)) { try { fn(st); } catch (e) { /* 订阅者自己的错 */ } } }

/** 装首次交互钩子 + 页面可见性 + 省电订阅（main.js 启动时调一次）。 */
export function arm(win = globalThis) {
  if (armed || !win || typeof win.addEventListener !== 'function') return;
  armed = true;
  const evs = ['pointerdown', 'pointerup', 'keydown'];
  const go = () => { for (const t of evs) win.removeEventListener(t, go, true); start(); };
  for (const t of evs) win.addEventListener(t, go, true);
  const doc = win.document;
  if (doc) doc.addEventListener('visibilitychange', () => { hiddenNow = !!doc.hidden; if (started) sfx.setHidden(doc.hidden); emitState(); });
  onPowerSave((on) => { if (started || preloaded) sfx.setAmbienceEnabled(!on); emitState(); });
  // 无输入 40 s：环境底噪淡出（与舞台"无输入 40 秒自动静帧"同一口径）；监听只记时间戳（passive、捕获阶段），判定挂在音频时钟上，不用计时器
  for (const t of ['pointermove', 'pointerdown', 'keydown', 'wheel']) win.addEventListener(t, onInput, { capture: true, passive: true });
}

/** 页面就绪后的空闲期预渲染（main.js 在置 __ready 之后调；性能门槛 2026-11-21）：OfflineAudioContext 不需要用户手势，
 *  core / atk / meta / act1 / const 在 requestIdleCallback 里开始、串行渲染（不和 __ready 前的卡图烘焙、着色器编译抢），
 *  首次交互只建 AudioContext 并 resume。完成信号：idle()（window.__audio.idle()）。 */
let preloaded = false, preRes = null;
const preP = new Promise((r) => { preRes = r; });
/** 空闲期预渲染开始（音色库装好、可以 renderOffline 了）时 resolve；配乐的首批曲目可以从这里开始排，不必等首次交互 */
export const whenPreloaded = () => preP;
export function preload() {
  if (preloaded || !supported() || typeof globalThis.OfflineAudioContext !== 'function') return;
  preloaded = true;
  const go = () => {
    try { sfx.preload({ bank, picks, ambience: !getPowerSave() }); for (const p of wanted) sfx.need(p); preRes(true); }
    catch (e) { info.error = String(e && e.message || e); if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[audio] preload: ' + info.error); }
  };
  const ric = globalThis.requestIdleCallback;
  if (typeof ric === 'function') ric(go, { timeout: 3000 }); else go();
}
/** 渲染队列空了（预渲染全部完成）时 resolve true；没有音频时立刻 resolve */
export const idle = () => (started ? sfx.whenIdle() : preloaded ? preP.then(() => sfx.whenIdle()) : Promise.resolve(true));   // preload 在 requestIdleCallback 里才真正开始：先等它开始
/** 建 AudioContext 并开始预渲染；返回 Promise（core 包音效全部可播时 resolve true）。要在用户手势里调用（arm 已经替你做了）。 */
export function start() {
  if (started) return readyP;
  if (!supported()) { startRes(null); return (readyP = Promise.resolve(false)); }
  started = true;
  const t0 = performance.now();
  try {
    readyP = sfx.init({ bank, volumes: settings, muted: settings.mute, ambience: !getPowerSave(), picks })
      .then(() => { info.readyMs = Math.round(performance.now() - t0); return true; }, (e) => { info.error = String(e && e.message || e); return false; });
    info.initMs = Math.round(performance.now() - t0);
    const doc = globalThis.document;
    if (doc && doc.hidden) { hiddenNow = true; sfx.setHidden(true); }
    for (const p of wanted) sfx.need(p);
    if (scene) { sfx.ambience(scene); armIdle(); }
    if (musicOn) sfx.setKeepAlive('music', true);
    startRes(sfx.context());
    emitState();
  } catch (e) {
    info.error = String(e && e.message || e);
    if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[audio] init: ' + info.error);
    readyP = Promise.resolve(false);
    startRes(null);
  }
  return readyP;
}

/** 播一个音效。why = 触发来源（事件名 / 界面动作），只进测试日志。没 init / 没渲染完 / 静音时返回 null。
 *  opts.at = 让音效缓冲里的"命中那一下"落在 at 秒后（关键帧对齐，见 sfx.js）。 */
export function play(name, opts, why) {
  opts = opts || {};
  const wait = holdUntil - performance.now();
  if (wait > 0 && name !== 'sh.warp') opts = Object.assign({}, opts, { when: (opts.when || 0) + wait / 1000 });   // 跃迁中：开战的声音推到穿出之后
  const v = started ? sfx.play(name, opts) : null;
  log.push({ t: Math.round(performance.now()), name, why: why || '', ok: !!v, at: opts.at != null ? Math.round(opts.at * 1000) : null, when: opts.when ? Math.round(opts.when * 1000) : 0 });
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  return v;
}
const evlog = [];
/** 测试用：记下出牌 / 伤害 / 引爆事件的时刻（与 play 日志同一时钟），自动断言"武器声不早于演员出手帧"用 */
export function trace(ev) {
  evlog.push({ t: Math.round(performance.now()), type: ev.type, pid: ev.pid || null, src: ev.src || null, by: ev.by || null, uid: ev.uid || null, id: ev.id || null, kind: ev.kind || null, hit: ev.hit || null, hits: ev.hits || null, target: ev.target || null });
  if (evlog.length > LOG_MAX) evlog.splice(0, evlog.length - LOG_MAX);
}
/** 提前停一个 play 返回的声音（切入被跳过时） */
export function stop(v, fade) { if (started && v) sfx.stop(v, fade); }
let holdUntil = 0;
/** 接下来 sec 秒内请求的声音推迟到这段时间之后再响（跃迁转场期间用） */
export function hold(sec) { holdUntil = performance.now() + Math.max(0, sec) * 1000; }
/** 环境场景：AMBIENCE 的 id（menu / map / fold / map2 / fold2 / map3 / fold3 / map4 / fold4）| null。没 init 时先记下，init 后自动接上。 */
export function ambience(sc) {
  scene = sc || null;
  if (started) { sfx.ambience(scene); armIdle(); }
}
/* —— 玩家无输入 —— */
export const IDLE_S = 40;
let idleS = IDLE_S;   // 测试可改短（testApi().idleSeconds）
let lastInput = (globalThis.performance ? performance.now() : 0), idleCancel = null, userIdle = false;
function onInput() {
  lastInput = performance.now();
  if (userIdle) { userIdle = false; if (started) sfx.setUserIdle(false); emitState(); }
  armIdle();
}
function armIdle() {
  if (!started || idleCancel || userIdle || !scene) return;
  const left = idleS - (performance.now() - lastInput) / 1000;
  idleCancel = sfx.after(Math.max(1, left), () => {
    idleCancel = null;
    if (idleS - (performance.now() - lastInput) / 1000 > 0.5) { armIdle(); return; }   // 期间有过输入：顺延
    userIdle = true; sfx.setUserIdle(true); emitState();
  });
}
/** 渲染某个包（act1…act4 / const / atk / meta）；没 init 时先记下 */
export function need(pack) {
  wanted.add(pack);
  return started || preloaded ? sfx.need(pack) : Promise.resolve(null);
}

/* —— 音乐总线（配乐岗） —— */
export const context = () => (started ? sfx.context() : null);
export const whenStarted = () => startP;
export const musicBus = () => (started && !urlNoMusic ? sfx.musicBus() : null);
/** 音乐开始 / 停止时调：on 期间 AudioContext 不自动挂起，环境底噪保持 −5 dB */
export function setMusicActive(on) {
  musicOn = !!on;
  if (started) sfx.setKeepAlive('music', musicOn);
  if (musicOn) duckHold('music', { amb: -5 }); else duckRelease('music');
}
export const musicActive = () => musicOn;
export const renderOffline = (o) => ((started || preloaded) && !urlNoMusic ? sfx.renderOffline(o) : Promise.resolve(null));   // 不需要用户手势（OfflineAudioContext）
export const duck = (o) => { if (started) sfx.duck(o || {}); };
export const duckHold = (key, o) => sfx.duckHold(key, o || {});
export const duckRelease = (key) => sfx.duckRelease(key);

/* —— 剧情演出（逐字音 / 一声提示 + 对话框打开时压音乐 −8、环境 −4） —— */
let storyOpen = false, typeN = 0;
export const story = Object.freeze({
  open() { if (storyOpen) return; storyOpen = true; typeN = 0; duckHold('story', { music: -8, amb: -4 }); play('st.open', null, 'story open'); notify('story', { phase: 'open' }); },
  close() { if (!storyOpen) return; storyOpen = false; duckRelease('story'); play('st.close', null, 'story close'); notify('story', { phase: 'close' }); },
  /** 逐字：每出一个字调一次；空格 / 标点不响，每 2 个字响一声（引擎再限 30 ms 间隔、最多 2 个同时） */
  type(ch) {
    if (ch != null && /[\s，。、！？…—,.!?;:；：“”"'「」『』（）()]/.test(String(ch))) return null;
    if ((typeN++ & 1) === 1) return null;
    return play('st.type', { pitch: 0.94 + ((typeN * 7) % 5) * 0.03 }, 'story type');
  },
  /** 整句出现（不用逐字时）/ 翻到下一句 */
  line() { return play('st.line', null, 'story line'); },
  /** 等待玩家点击的提示（同 line，轻一点） */
  prompt() { return play('st.line', { gain: 0.6, pitch: 1.12 }, 'story prompt'); },
  isOpen: () => storyOpen,
});

/* —— 设置 —— */
export const getSettings = () => Object.assign({}, settings);
/** k = master / sfx / ui / amb / music（0–1）或 mute（布尔）；写 localStorage 并立即生效 */
export function setSetting(k, v) {
  if (k === 'mute') { settings.mute = !!v; if (started) sfx.setMuted(settings.mute); emitState(); }
  else if (VOL_KEYS.includes(k)) { settings[k] = Math.max(0, Math.min(1, +v || 0)); if (started) sfx.setVolume(k, settings[k]); }
  else return;
  saveSettings();
}

/* —— A / B 版（设置 → 声音 → 音色细项） —— */
/** 16 个关键项：[{ id, label, v: 'a' | 'b' }] */
export function variants() {
  return bank.SOUNDS.filter((d) => (d.variants || 1) > 1).map((d) => ({ id: d.id, label: d.label, cat: d.cat, v: picks[d.id] || bank.PICK[d.id] || 'a' }));
}
/** 切换某项用哪一版（存 localStorage 'ts.audio.ab'；没渲染过的那一版现渲染） */
export function setVariant(id, v) {
  const d = bank.SOUNDS.find((s) => s.id === id);
  if (!d || (d.variants || 1) < 2 || (v !== 'a' && v !== 'b')) return Promise.resolve(false);
  picks[id] = v; savePicks();
  return started ? sfx.setVariant(id, v) : Promise.resolve(true);
}
/** 试听某项的某一版（不改选择）：没渲染过就先渲染再播 */
export function preview(id, v) {
  if (!started) start();
  if (!started) return Promise.resolve(null);
  return sfx.ensure(id, v).then((ok) => (ok ? play(id + (v === 'b' ? '#b' : ''), null, 'preview ' + id + '#' + v) : null));
}
/** 恢复默认（全 A） */
export function resetVariants() { picks = {}; savePicks(); if (started) for (const d of bank.SOUNDS) if ((d.variants || 1) > 1) sfx.setVariant(d.id, bank.PICK[d.id] || 'a'); }

/* —— 测试 —— */
export const testApi = () => ({
  log: () => log.slice(),
  clearLog: () => { log.length = 0; evlog.length = 0; },
  events: () => evlog.slice(),
  state: () => Object.assign({ started, scene, music: musicOn, story: storyOpen }, started ? sfx.state() : {}),
  stats: () => (started || preloaded ? sfx.stats() : null),
  ready: () => readyP || Promise.resolve(false),
  info: () => Object.assign({}, info),
  settings: getSettings,
  variants,
  packs: () => (started ? ['core', 'atk', 'meta', 'act1', 'act2', 'act3', 'act4', 'const'].reduce((o, p) => { o[p] = sfx.packState(p); return o; }, {}) : {}),
  need: (p) => need(p),
  allReady: () => (started ? sfx.allReady() : Promise.resolve(null)),
  idle,
  preloaded: () => preloaded,
  idleSeconds: (sec) => { idleS = sec > 0 ? sec : IDLE_S; if (idleCancel) { idleCancel(); idleCancel = null; } armIdle(); return idleS; },
});
