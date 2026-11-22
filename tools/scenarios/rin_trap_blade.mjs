/* 三张冰剑伏星从实际回合推进至伤害 / 开局兑现，同时核对牌位和受击者的播放信号。 */
import { battleConfig } from '../../src/core/index.js';
import { check, checkErrors, idle, summary } from './battle_lib.mjs';

export default async function (page, ctx) {
  const root = process.env.BATTLE_REVIEW_URL || new URL('/', page.url()).href;
  for (const sample of [
    { id: 'iai', by: 'p1', owner: 'p2', target: 'e2', capture: true },
    { id: 'iai', by: 'p1', owner: 'p1', target: 'e1', up: true, enc: 'E3' },
    { id: 'iai', by: 'p1', owner: 'p2', target: null, enc: 'E3' },
    { id: 'crescent', by: 'p2', owner: 'p1', target: 'e1', up: true, enc: 'EB1', multi: true },
    { id: 'crescent', by: 'p2', owner: 'p2', target: null, enc: 'E3' },
    { id: 'chargeSlash', by: 'p2', owner: 'p1', target: 'e1' },
    { id: 'iai', by: 'p1', owner: 'p2', target: 'e2', legacy: true },
    { id: 'iai', by: 'p1', owner: 'p2', target: null, enc: 'E3', legacy: true },
  ]) {
    const { id, by, owner, target, up, enc = 'E1', multi, legacy, capture } = sample;
    const url = new URL(root);
    url.search = 'enc=E1&seed=3&quality=' + (legacy ? 'low&render=legacy' : 'mid');
    await page.goto(url.href);
    await page.waitForFunction(() => window.__ready === true);
    const chars = by === 'p1' ? { p1: 'rin', p2: 'gunner' } : { p1: 'gunner', p2: 'rin' };
    const cfg = { ...battleConfig({ enc, seed: 3, chars }), run: true, chars };
    cfg.decks[by] = Array.from({ length: 10 }, () => ({ id, up: !!up }));
    await page.evaluate(cfg => { window.__ts.speed(0); window.__ts.restart(cfg); }, cfg);
    await idle(page);
    const actor = page.locator('[data-ts="actor"][data-ref="' + by + '"]');
    if (!legacy) await page.waitForFunction(pid => document.querySelector('[data-ts="actor"][data-ref="' + pid + '"]')?.getAttribute('data-skel') === 'rin', by);
    const setup = await page.evaluate(() => window.__ts.config());
    check(id + ' 正式遭遇与凛的席位', setup.enc === enc && setup.chars[by] === 'rin' && (legacy || await actor.getAttribute('data-skel') === 'rin'), { enc: setup.enc, chars: setup.chars });
    await page.evaluate(({ id, owner, by, legacy, capture }) => {
      const ts = window.__ts;
      const log = window.trapBladeLog = [];
      if (!legacy) window.__tsStage.vfx.onCue(cue => {
        if (cue.type === 'flip' && cue.ev.id === id || cue.type === 'land' && cue.ev.trapCard === id) {
          log.push({ type: cue.type, cause: cue.ev.cause, target: cue.ev.target, src: cue.ev.src, slot: cue.slot, at: cue.at,
            theme: cue.theme, motifs: cue.recipe[cue.type === 'flip' ? 'flip' : 'hit'].map(f => f.m) });
          if (capture && cue.type === 'land') setTimeout(() => {
            // 定住刚画出的真实游戏帧，方便浏览器截到 0.35 秒的宽刃。
            window.__tsStage.setActive(false);
            window.trapBladeReady = true;
          }, 140);
        }
      });
      else {
        const found = el => {
          if (!el.classList.contains('is-frost-blade') || el.style.display !== 'block' || log.some(s => s.el === el)) return;
          log.push({ el, type: 'dom', at: el.style.translate });
        };
        new MutationObserver(rows => rows.forEach(r => found(r.target))).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class','style'] });
      }
      ts.speed(capture ? 1 : 5);
      const card = ts.state().players[by].hand.find(x => x.id === id);
      ts.dispatch({ type: 'setTrap', pid: by, owner, uid: card.uid });
    }, sample);
    await idle(page);
    await page.evaluate(async () => {
      window.__ts.dispatch({ type: 'endTurn', pid: 'p1' });
      await window.__ts.idle();
      window.__ts.dispatch({ type: 'endTurn', pid: 'p2' });
    });
    if (capture) {
      await page.waitForFunction(() => window.trapBladeReady, null, { timeout: 20000 });
      await ctx.shot('counter');
      await page.evaluate(() => window.__tsStage.setActive(true));
    }
    await idle(page, 30000);
    const r = await page.evaluate(id => {
      const events = window.__ts.events();
      return { cues: window.trapBladeLog.map(({ el, ...details }) => details),
        flips: events.filter(e => e.type === 'trapFlip' && e.id === id), damage: events.filter(e => e.trapCard === id),
        incoming: events.filter(e => e.type === 'damage' && e.src === 'e1' && e.target === 'p1' && e.kind === 'attack').length,
        replay: window.__ts.replayCheck().ok };
    }, id);
    const label = [id, by + '→' + owner, up ? '升级' : '基础', legacy ? 'DOM' : 'GPU'].join(' ');
    check(label + ' 伤害按真实反击者和敌人结算', r.damage.length === (target ? 1 : 0) &&
      r.damage.every(e => e.target === target && e.src === by), r.damage);
    if (legacy) {
      check(label + ' 低画质敌方受击点的冰剑弧', r.cues.length === (target ? 1 : 0) && r.cues.every(f => parseFloat(f.at) > 800), r.cues);
    } else {
      const flip = r.cues.filter(c => c.type === 'flip'), hit = r.cues.filter(c => c.type === 'land');
      check(label + ' 友方牌位只播放翻牌', flip.length > 0 && flip.every(f => f.slot && f.motifs.join() === 'trapFlip'), flip);
      check(label + ' 冰色宽刃跟随伤害，纯收益时不斩', hit.length === r.damage.length && hit.every(h =>
        h.target === target && h.src === by && h.theme === 'ice' && h.motifs.join() === 'frostBlade'), hit);
    }
    if (up) check(label + ' 先反击再开局只出一次刀', r.flips.map(f => f.cause).join() === 'trigger,dawn' && r.damage.length === 1);
    if (multi) check(label + ' 五段受击只反斩一次', r.incoming === 5 && r.damage.length === 1);
    check(label + ' 指令回放一致', r.replay);
    await checkErrors(page, label);
  }
  summary('rin_trap_blade');
}
