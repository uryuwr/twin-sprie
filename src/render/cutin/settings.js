/* 切入演出 · 频率档（技术美术 · 演出设计 2026-11-21；方案 §3.2）
 * 'all'  全部（缺省）：首领登场、合体技每次；双人卡本场首次 1.2 s、之后 0.7 s 短切；稀有卡本场首次（招牌稀有 1.5 s、其余 0.95 s 快切），之后不切
 * 'key'  精简：只留首领登场、合体技、双人卡本场首次（短切）
 * 'off'  关：全部不放（合体技与首领登场退回战场内的点光 / 横幅）
 * 存 localStorage 'ts.cutin'；URL ?cutin=all|key|off 临时覆盖。纯函数 + 极小的存取，node 可测。 */
export const CUTIN_KEY = 'ts.cutin';
export const CUTIN_MODES = Object.freeze(['all', 'key', 'off']);
export const CUTIN_MODE_LABEL = Object.freeze({ all: '全部', key: '精简', off: '关' });
const subs = new Set();
let override = null;

function store() { try { return globalThis.localStorage || null; } catch (e) { return null; } }
export function getCutinMode() {
  if (override == null) {
    override = '';
    try { const m = /(?:^|[?&])cutin=(all|key|off)(?:&|$)/.exec(String(globalThis.location && globalThis.location.search || '').slice(1)); if (m) override = m[1]; } catch (e) { /* */ }
  }
  if (override) return override;
  const s = store(), v = s ? s.getItem(CUTIN_KEY) : null;
  return CUTIN_MODES.includes(v) ? v : 'all';
}
export function setCutinMode(m) {
  if (!CUTIN_MODES.includes(m)) return getCutinMode();
  override = '';
  const s = store(); if (s) { try { s.setItem(CUTIN_KEY, m); } catch (e) { /* */ } }
  for (const fn of subs) { try { fn(m); } catch (e) { /* */ } }
  return m;
}
export function onCutinMode(fn) { subs.add(fn); return () => subs.delete(fn); }

/**
 * 决定一条事件要不要切、切哪种。纯函数：同一事件流 + 同一档位 → 同一结果（联机两端一致）。
 * @param {object} ev    事件
 * @param {object} ctx   { mode, seen: Set（本场已切过的 key，本函数会往里加）, cards: CARDS, enemies: ENEMIES, snapshot? }
 * @returns {null | {kind, why, key}}
 */
export function decideCutin(ev, ctx) {
  const mode = ctx.mode || 'all';
  if (!ev || mode === 'off') return null;
  const seen = ctx.seen;
  if (ev.type === 'battleStart') {
    const S = ev.snapshot;
    if (!S || S.tier !== 'boss') return null;
    const boss = (S.enemies || []).find((e) => e && ctx.enemies && ctx.enemies[e.key] && ctx.enemies[e.key].boss);
    return { kind: 'boss', why: 'bossIntro', key: 'boss:' + (boss ? boss.key : '?'), boss: boss ? boss.key : null };
  }
  if (ev.type === 'comboFire') return { kind: 'combo', why: 'combo', key: 'combo:' + (ev.id || ev.name || '') };
  if (ev.type === 'cardPlay') {
    const c = ctx.cards && ctx.cards[ev.id];
    if (!c) return null;
    const key = 'card:' + ev.pid + ':' + ev.id;
    const first = !seen.has(key);
    if (c.duo) {
      if (mode === 'key' && !first) return null;
      seen.add(key);
      return { kind: first && mode === 'all' ? 'duo' : 'duoShort', why: 'duo', key };
    }
    if (c.rarity === 'rare' && mode === 'all' && first) {
      seen.add(key);
      return { kind: c.signature ? 'solo' : 'flash', why: 'rare', key };
    }
  }
  return null;
}
