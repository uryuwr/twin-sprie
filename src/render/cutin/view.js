/* 切入演出 · 战斗视图模块（技术美术 · 演出设计 2026-11-21；方案 doc/twin-spire/art/切入演出方案_v1.md §5）
 * createCutinView(opts) → ViewModule：mount / update / play / clear / destroy / stats（契约 §8，挂在 main.js 的 views 里，fx 之后）。
 * 触发（全部来自事件流，联机两端各自从同一串事件推出来，不另发网络消息）：
 *   battleStart（tier = boss）→ 首领登场 · cardPlay（双人卡）→ 双人切入 · cardPlay（稀有）→ 稀有切入 · comboFire → 合体技切入
 *   是否切、切哪种：settings.decideCutin（纯函数 + 本场已切记录）。play 返回节拍 Promise，控制器等它播完再推进下一个事件（伤害数字自然排在切入之后）。
 * 跳过：点击画面 / Esc（走控制器的弹层栈）/ Space；只影响本机。vm.speed = 0、页面隐藏、切入档"关" → 不切（不返回节拍）。
 * 画质：全局舞台的档 high / mid / low（没有全局舞台 = mid）；省电 → still（0.65 s 静态版，无 rAF）。
 * 本模块不写持久 DOM：update 什么都不做（stats.writes 静止不涨）。 */
import { createCutin, cutinDuration } from './cutin.js';
import { PORTRAITS, portraitKeyOf, bossPortraitOf } from './portraits.js';
import { CUTIN_RIGS } from './rigs_data.js';
import { decideCutin, getCutinMode } from './settings.js';
import { PALETTE } from '../palette_data.js';
import { getGlobalStage } from '../stage.js';
import { getPowerSave } from '../power.js';

const PIDS = ['p1', 'p2'];
/** 控制器的节拍兜底（src/battle/controller.js BEAT_GUARD，单测核对两处一致）：一个事件的节拍超过 BEAT_GUARD ÷ 倍率就告警并强行推进。 */
export const BEAT_GUARD_MS = 4000;
/** 切入的时间预算（毫秒，墙钟）：全部时长按演出倍率缩放；等跃迁、等解码、播放三段加起来不超过兜底的 80%，超了就跳过剩下的。
 *  speed 0 = 不切（返回 null）。纯函数，node 单测覆盖 speed = 1 / 3 / 0。 */
export function cutinTiming(kind, quality, speed) {
  if (!(speed > 0)) return null;
  const sp = Math.max(speed, 0.25);
  const guard = BEAT_GUARD_MS / sp, cap = 0.8 * guard;
  const play = cutinDuration(kind, quality) / speed;
  const decodeWait = Math.max(0, Math.min(900 / speed, cap - play - 60));
  const warpMax = Math.max(0, Math.min(2400 / speed, cap - play - decodeWait - 60));
  return { guard, cap, play, decodeWait, warpMax };
}
const CHAR_TINT = { lutia: ['--ch-lutia-1', '--ch-lutia-2', '--ch-lutia-3'], gunner: ['--ch-gunner-1', '--ch-gunner-2', '--ch-gunner-3'] };

/**
 * @param {object} [opts]
 * @param {(key: string) => string|null} [opts.urlOf]   立绘键 → URL（浏览器里由 main.js 传 assets.js 的 cutinUrl；node 单测不传 = 不放图）
 * @param {() => string} [opts.mode]                     切入档（缺省 settings.getCutinMode）
 * @param {() => string} [opts.quality]                  画质（缺省读全局舞台 / 省电）
 */
export function createCutinView(opts) {
  opts = opts || {};
  const stats = { writes: 0, plays: 0, skipped: 0, last: null };
  let ctx = null, player = null, doc = null, win = null, keyOff = null;
  const seen = new Set();
  let lastRate = 1;
  let colors = null;

  function readColors() {
    if (colors) return colors;
    const cs = win && win.getComputedStyle && doc ? win.getComputedStyle(doc.documentElement) : null;
    const v = (n, d) => { const x = cs ? String(cs.getPropertyValue(n) || '').trim() : ''; return /^#[0-9a-f]{6}$/i.test(x) ? x : d; };
    colors = { p1: v('--c-p1', '#7fe0f0'), p2: v('--c-p2', '#f0b45a'), danger: v('--danger', '#ff6b6b'), gold: v('--gold-bright', '#e7c97f'), tint: {},
      star: v('--fx-star-glow', '#a6e4ff'), starDeep: v('--fx-star-deep', '#3f9de6'), fire2: v('--fx-fireB-2', '#ff9b3a'), fire3: v('--fx-fireB-3', '#ff5f8a') };   // v1.8 合体技种类的交汇配色（星锁 / 焚星）
    for (const k in CHAR_TINT) colors.tint[k] = CHAR_TINT[k].map((n, i) => v(n, ['#fff6e4', '#e7c97f', '#d6ccaa'][i]));
    colors.tint.nova = [PALETTE.global.core, colors.gold, PALETTE.global.gold];
    colors.tint.rin = [v('--ice-light', '#dbecf8'), v('--ice-mid', '#95b3d2'), v('--ice-deep', '#51688c')];   // 令牌在 tokens.css 正式定义（2026-11-23）；后备色与令牌同值
    return colors;
  }
  const cfg = () => { try { return (ctx && ctx.config && ctx.config()) || {}; } catch (e) { return {}; } };
  const charsOf = () => { const c = cfg(); return (c && c.chars) || { p1: 'lutia', p2: 'gunner' }; };
  const nameOf = (pid) => { const c = cfg(); const ch = charsOf()[pid]; return (c.names && c.names[pid]) || (ch && PORTRAITS[ch] ? ({ lutia: '露缇亚', gunner: '菲尔', nova: '诺瓦', rin: '凛' })[ch] : pid); };
  function actOf() { const gs = getGlobalStage(); try { const s = gs && gs.stats ? gs.stats() : null; if (s && s.act) return s.act; } catch (e) { /* */ } return cfg().act || 1; }
  function quality() {
    if (opts.quality) return opts.quality();
    if (getPowerSave()) return 'still';
    const gs = getGlobalStage();
    const q = gs && gs.quality;
    return q === 'high' || q === 'mid' || q === 'low' ? q : 'mid';
  }
  const mode = () => (opts.mode ? opts.mode() : getCutinMode());
  function sideFor(pid) {
    const ch = charsOf()[pid], key = portraitKeyOf(ch), C = readColors();
    if (!key) return { P: null, color: C[pid] };
    return { P: PORTRAITS[key], rig: CUTIN_RIGS[key] || null, src: opts.urlOf ? opts.urlOf(key) : null, color: C[pid], tint: C.tint[ch] || C.tint.nova };
  }
  function toneOf() {
    const A = PALETTE.acts[String(actOf())] || PALETTE.acts['1'];
    return { deep: PALETTE.global.deep, shadow: A.pal.shadow, thread: PALETTE.global.thread, main: PALETTE.global.main };
  }
  function preload() {
    if (!player || !opts.urlOf) return;
    const urls = PIDS.map((p) => { const k = portraitKeyOf(charsOf()[p]); return k ? opts.urlOf(k) : null; });
    player.preload(urls).catch(() => {});
  }

  /** 播一段：spec 补齐通用字段 → 弹层栈（Esc 跳过）→ 等播完。 */
  /** 播一段：spec 补齐通用字段 → 弹层栈（Esc 跳过）→ 等播完；t0 = 控制器调 play 的时刻（节拍兜底从这里起算）。
   *  全部时长按 vm.speed 缩放（播放器 playbackRate = 倍率，解码等待也除以倍率）；再加一道硬上限：到预算就跳过，节拍一定在兜底之前兑现。 */
  function run(spec, vm, t0) {
    const C = readColors();
    const speed = vm && vm.speed > 0 ? vm.speed : 1;
    spec = Object.assign({ tone: toneOf(), quality: quality(), speed, tintWarm: C.tint.gunner.slice(0, 2), tintCool: C.tint.lutia.slice(0, 3).filter((x, i) => i !== 1) }, spec);
    const tm = cutinTiming(spec.kind, spec.quality, speed);
    const used = t0 != null ? now() - t0 : 0;
    spec.decodeWait = Math.max(0, Math.min(tm.decodeWait, tm.cap - tm.play - used - 60));
    stats.plays++; stats.last = { kind: spec.kind, quality: spec.quality, title: spec.title, speed }; lastRate = speed;
    const layers = ctx && ctx.services && ctx.services.layers;
    if (layers && player.el) layers.push(player.el, () => player.skip());
    let capT = 0, capped = false;
    const cap = new Promise((res) => { capT = setTimeout(() => { capped = true; res('cap'); }, Math.max(0, tm.cap - used)); });
    return Promise.race([player.play(spec), cap]).then((why) => {
      clearTimeout(capT);
      if (capped) { stats.capped = (stats.capped | 0) + 1; player.skip(); }
      if (layers && player.el) layers.pop(player.el);
      if (why === 'skip') stats.skipped++;
      return why;
    });
  }
  const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
  const seedOf = (ev, salt) => { let h = 2166136261 >>> 0; const s = JSON.stringify([ev.type, ev.pid, ev.uid, ev.id, ev.eid, salt]); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };

  function play(ev, vm) {
    if (!player || !ev || !vm || !(vm.speed > 0)) return undefined;
    const t0 = now();
    if (doc && doc.hidden) return undefined;
    if (ev.type === 'battleStart') { seen.clear(); preload(); }
    let d = null;
    try { d = decideCutin(ev, { mode: mode(), seen, cards: ctx.data.CARDS, enemies: ctx.data.ENEMIES }); } catch (e) { if (ctx.report) ctx.report('cutin.decide', e); }
    if (!d) return undefined;
    if (ctx && ctx.emit) ctx.emit('cutin', { phase: 'queued', kind: d.kind, ev: ev.type });   // 音效：这条事件由切入接管（首领登场 / 合体技不再放战场里那一声）
    const C = readColors();
    if (d.kind === 'boss') {
      const bk = bossPortraitOf(d.boss), E = ctx.data.ENEMIES[d.boss] || {};
      const A = PALETTE.acts[String(actOf())] || PALETTE.acts['1'];
      const spec = { kind: 'boss', seed: seedOf(ev, d.boss), kicker: '首 领', title: E.name || '首领', sub: A.name || '', colorA: C.danger, colorB: C.danger,
        a: bk ? { P: PORTRAITS[bk], src: opts.urlOf ? opts.urlOf(bk) : null, color: C.danger, tint: [PALETTE.global.core, C.gold, PALETTE.global.gold] } : null };
      if (bk && opts.urlOf && player) player.preload([opts.urlOf(bk)]).catch(() => {});
      const tw = cutinTiming('boss', quality(), vm.speed);
      return afterWarp(tw ? tw.warpMax : 0).then(() => run(spec, vm, t0));
    }
    if (d.kind === 'combo') {
      const L = vm.local === 'p2' ? 'p2' : 'p1', R = L === 'p1' ? 'p2' : 'p1';   // 本机在左（两人同时按下，没有"出牌人"）
      // v1.8：comboFire 带 kind（duo 双星合击 / lock 星锁 / burst 焚星）与 kindName；交汇的冲击星 / 月牙刃按种类换色（面板仍是两人识别色）
      // 冰火交织 / 霜封（凛 × 菲尔，特效美术 2026-11-23）：交汇按角色取冰（--ice-mid）/ 火（--fx-fireB-2），霜封两道都是冰色（--ice-light / --ice-deep）
      const elem = (pid) => (charsOf()[pid] === 'rin' ? C.tint.rin[1] : C.fire2);
      const kc = ev.kind === 'lock' ? [C.star, C.starDeep] : ev.kind === 'burst' ? [C.fire2, C.fire3] : ev.kind === 'iceFire' ? [elem(L), elem(R)] : ev.kind === 'rimeSeal' ? [C.tint.rin[0], C.tint.rin[2]] : [C[L], C[R]];
      return run({ kind: 'combo', seed: seedOf(ev), kicker: '合 体 技', title: ev.kindName || ev.name || '合体技', sub: nameOf(L) + ' × ' + nameOf(R), colorA: C[L], colorB: C[R], meetA: kc[0], meetB: kc[1], a: sideFor(L), b: sideFor(R) }, vm, t0);
    }
    const card = ctx.data.CARDS[ev.id] || {};
    if (d.kind === 'duo' || d.kind === 'duoShort') {
      const L = ev.pid === 'p2' ? 'p2' : 'p1', R = L === 'p1' ? 'p2' : 'p1';   // 左 = 出牌人（双人卡小样已定）
      return run({ kind: d.kind, seed: seedOf(ev), kicker: '双人卡', title: card.name || '', sub: nameOf(L) + ' × ' + nameOf(R), colorA: C[L], colorB: C[R], a: sideFor(L), b: sideFor(R) }, vm, t0);
    }
    const pid = ev.pid === 'p2' ? 'p2' : 'p1';
    return run({ kind: d.kind, seed: seedOf(ev), kicker: nameOf(pid) + (d.kind === 'solo' ? ' · 绝技' : ' · 稀有'), title: card.name || '', sub: d.kind === 'solo' ? '稀有 · 招牌' : '', colorA: C[pid], colorB: C[pid === 'p1' ? 'p2' : 'p1'], a: sideFor(pid) }, vm, t0);
  }

  /** 首领登场要等"地图 → 战斗"跃迁里 #ts-stage 的淡入播完（最多 2.4 s），否则演在看不见的舞台上。 */
  function afterWarp(maxMs) {
    const st = ctx && ctx.dom && ctx.dom.stage;
    const list = st && typeof st.getAnimations === 'function' ? st.getAnimations().filter((a) => a.playState === 'running') : [];
    if (!list.length || !(maxMs > 0)) return Promise.resolve();
    return Promise.race([Promise.all(list.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, maxMs))]);
  }

  function onKey(e) {
    if (!player || !player.busy()) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); player.skip(); }
  }

  return {
    mount(c) {
      ctx = c;
      const host = c && c.dom && c.dom.stage;
      doc = host && host.ownerDocument; win = doc && doc.defaultView;
      if (opts.createPlayer) { player = opts.createPlayer(c); return; }   // 单测注入假播放器
      if (!host || !doc || typeof doc.createElement !== 'function' || !win || typeof win.requestAnimationFrame !== 'function') return;   // node 桩：不建播放器
      try {
        player = createCutin({ doc, win, host, ease: c.tokens && c.tokens.ease, report: (w, e) => (c.report ? c.report('cutin.' + w, e) : console.error(w, e)),
          onStart: (info) => { if (c.emit) c.emit('cutin', Object.assign({ phase: 'start' }, info)); },   // 音效对齐（src/audio/battle_view.js）
          onEnd: (info) => { if (c.emit) c.emit('cutin', Object.assign({ phase: 'end' }, info)); } });
        win.addEventListener('keydown', onKey, true);
        keyOff = () => win.removeEventListener('keydown', onKey, true);
      } catch (e) { player = null; if (c.report) c.report('cutin.mount', e); }
      // 给排在前面的视图（stage 的出招、fx 的出牌特效）先问一声"这条事件会不会切"：同一个决策函数、在 seen 的副本上算（不改状态），
      // 会切的话它们等切入播完（{ phase: 'end' }）再出招，否则动作被切入盖住（特效美术 2026-11-22，满月斩"没有出招动作"）
      const sv = c.services || (c.services = {});
      sv.cutinPeek = (ev, vm) => {
        if (!player || !ev || !vm || !(vm.speed > 0) || (doc && doc.hidden) || ev.type === 'battleStart') return false;
        try { return !!decideCutin(ev, { mode: mode(), seen: new Set(seen), cards: ctx.data.CARDS, enemies: ctx.data.ENEMIES }); } catch (e) { return false; }
      };
    },
    /** 没有常驻画面；只在演出中跟随倍率变化（0 = 立即跳过），不写 DOM。 */
    update(vm) {
      if (!player || !player.busy || !player.busy() || !vm) return;
      if (!(vm.speed > 0)) { player.skip(); return; }
      if (vm.speed !== lastRate && player.setRate) { lastRate = vm.speed; player.setRate(vm.speed); }
    },
    play,
    clear() { if (player) player.skip(); seen.clear(); },
    destroy() { if (keyOff) keyOff(); keyOff = null; if (player) player.destroy(); player = null; },
    stats,
    /** 测试 / 调试：直接播一段（不经事件）。 */
    debugPlay(spec) { return player ? run(spec, { speed: 1 }) : Promise.resolve('off'); },
    get player() { return player; },
  };
}

/**
 * 合体技切入（给非战斗页 / 测试直接调；战斗里由 createCutinView 自己接 comboFire，不要再调它，否则播两遍）。
 * 签名与星座岗约定：playComboCutin({ names:{p1,p2}, chars:{p1,p2}, colors?:{p1,p2}, title, boss?, by?, speed?, host?, urlOf? }) → Promise<'end'|'skip'|'off'>
 */
export function playComboCutin(o) {
  o = o || {};
  if (o.speed === 0) return Promise.resolve('off');
  const doc = globalThis.document, host = o.host || (doc && (doc.getElementById('ts-stage') || doc.body));
  if (!host || !doc || (doc.hidden)) return Promise.resolve('off');
  const pl = createCutin({ doc, win: doc.defaultView, host, bindKeys: true });
  const by = Array.isArray(o.by) && o.by.length ? o.by : ['p1', 'p2'];
  const L = by[0] === 'p2' ? 'p2' : 'p1', R = L === 'p1' ? 'p2' : 'p1';
  const chars = o.chars || { p1: 'lutia', p2: 'gunner' }, names = o.names || {}, colors = o.colors || { p1: '#7fe0f0', p2: '#f0b45a' };
  const side = (pid) => { const k = portraitKeyOf(chars[pid]); return k ? { P: PORTRAITS[k], rig: CUTIN_RIGS[k] || null, src: o.urlOf ? o.urlOf(k) : null, color: colors[pid] } : { P: null, color: colors[pid] }; };
  const q = getPowerSave() ? 'still' : ((getGlobalStage() && getGlobalStage().quality) || 'mid');
  return pl.play({ kind: 'combo', seed: 7, kicker: '合 体 技', title: o.title || '合体技', sub: (names[L] || L) + ' × ' + (names[R] || R), colorA: colors[L], colorB: colors[R], a: side(L), b: side(R), quality: q, speed: o.speed || 1,
    tone: { deep: PALETTE.global.deep, shadow: PALETTE.acts['1'].pal.shadow, thread: PALETTE.global.thread, main: PALETTE.global.main } })
    .then((why) => { pl.destroy(); return why; });
}
