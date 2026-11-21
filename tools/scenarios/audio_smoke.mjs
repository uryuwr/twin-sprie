/* 音效冒烟（音频岗 2026-11-21；音效补完 v2 2026-11-21 扩展）
 * 运行：node tools/run.mjs audio_smoke（正式入口：主菜单 → 战斗；run.mjs 带 --mute-audio，不会从扬声器出声）
 * 检查：
 *   A 首次点击前不建 AudioContext；点"设置"（真鼠标）→ init 成功；记录预渲染耗时（core：界面卡牌可播 / 音效 / 含主菜单环境；atk / meta 紧随；
 *     act1–act4 / const 按需）、主线程累计 / 最长一段、长任务；全部包渲染完：缓冲数 = 音色库现算（音效全部 + 环境全部）、峰值 < −1 dBFS、无静音缓冲、环境接缝
 *   B 设置 · 声音：五条滑条 + 静音 + 音色细项（16 项、试听 B、选用 B 写 localStorage 'ts.audio.ab'、恢复 A）；主菜单环境 = menu
 *   C 省电模式：环境关掉、无声 1.5 s 后上下文挂起；页面隐藏：挂起、回来恢复
 *   D 一场战斗（E1，speed 1）：两人各打出攻击牌 → 结束回合 → 敌方回合；
 *     ★ 制作人反馈断言：每张攻击牌出牌时只有"离手"、没有武器声；每段 damage 恰好一声武器声（开火 / 挥剑），请求时刻 = damage 时刻（演员出手帧），
 *       damage 晚于出牌 ≥ 80 ms（演员动作确实先出来）；同一武器声不会出牌一次 + 命中一次
 *   E 新事件：切入（合成稀有卡事件 → 色带切入 / 命中帧 / 收场三段、跳过即停、闪避释放）、各幕环境（map2 / fold3 / map4）、剧情对话框（闪避 + 逐字音）、
 *     音乐总线（musicBus、保活：没有环境时也不挂起）
 *   F 待机：关环境后 AudioContext 挂起、3 秒待机主线程占用；全程无报错 */
import { check, warn, summary, watchConsole, checkErrors, hoverSel } from './battle_lib.mjs';

const A = (page, fn, arg) => page.evaluate(fn, arg);
const audioState = (page) => A(page, () => window.__audio.state());
const WEAPON = ['bt.shot', 'bt.slashLight', 'bt.slashHeavy', 'bt.pierce', 'bt.crescent', 'bt.bash', 'bt.duoStrike'];
async function waitState(page, pred, ms = 4000) {
  const t0 = Date.now();
  for (;;) {
    const s = await audioState(page);
    if (pred(s)) return s;
    if (Date.now() - t0 > ms) return s;
    await page.waitForTimeout(150);
  }
}
async function idleCpu(page, ms = 3000) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const t0 = await td(); await page.waitForTimeout(ms);
  return +((((await td()) - t0) / (ms / 1000)) * 100).toFixed(2);
}
/** 全进程 CPU（浏览器 + GPU + 渲染 + 音频服务进程之和，单核 %）：浏览器级 CDP SystemInfo.getProcessInfo 的 cpuTime 差量（性能工程/坑.md #41） */
async function allCpu(page, ms = 3000) {
  let b = null;
  try { b = await page.context().browser().newBrowserCDPSession(); } catch (e) { return null; }
  const sum = async () => (await b.send('SystemInfo.getProcessInfo')).processInfo.reduce((a, p) => a + p.cpuTime, 0);
  const a0 = await sum(); await page.waitForTimeout(ms);
  return +((((await sum()) - a0) / (ms / 1000)) * 100).toFixed(2);
}
/** 一次出牌内的武器声审计：按 uid 切出 cardPlay → 那张牌离场（cardMove）之间的窗口 */
function auditAttacks(log, evs) {
  const bad = [], rows = [];
  const plays = evs.filter((e) => e.type === 'cardPlay');
  for (const p of plays) {
    const end = evs.find((e) => e.type === 'cardMove' && e.uid === p.uid && e.t >= p.t);
    const t1 = end ? end.t : Infinity;
    const dmg = evs.filter((e) => e.type === 'damage' && e.src === p.pid && e.kind === 'attack' && e.t >= p.t && e.t <= t1);
    const inWin = log.filter((x) => x.t >= p.t && x.t <= t1);
    const atPlay = inWin.filter((x) => /^cardPlay/.test(x.why));
    const w = inWin.filter((x) => WEAPON.includes(x.name) && !/^cutin/.test(x.why));
    if (!dmg.length) { if (atPlay.some((x) => WEAPON.includes(x.name))) bad.push(`${p.id} 非攻击牌出牌时有武器声`); continue; }
    rows.push(`${p.id}(${p.pid}) 出牌→首段 ${dmg[0].t - p.t} ms，段数 ${dmg.length}，武器声 ${w.length}（${[...new Set(w.map((x) => x.name))].join('/')}）`);
    if (atPlay.some((x) => WEAPON.includes(x.name))) bad.push(`${p.id} 出牌时有武器声`);
    if (atPlay.map((x) => x.name).join() !== 'card.release') bad.push(`${p.id} 出牌时应只有离手：${atPlay.map((x) => x.name)}`);
    if (w.length !== dmg.length) bad.push(`${p.id} 段数 ${dmg.length}、武器声 ${w.length}`);
    for (const x of w) {
      if (!/^damage/.test(x.why)) bad.push(`${p.id} 武器声 ${x.name} 不是挂在 damage 上（${x.why}）`);
      if (!dmg.some((d) => Math.abs(d.t - x.t) <= 2)) bad.push(`${p.id} 武器声 ${x.name} 的时刻对不上任何一段 damage`);
      if (x.at != null && x.at < 0) bad.push(`${p.id} 武器声提前（at ${x.at}）`);
    }
    if (dmg[0].t - p.t < 80) bad.push(`${p.id} 出牌到出手帧只有 ${dmg[0].t - p.t} ms（演员动作没出来？）`);
    const names = new Set(atPlay.map((x) => x.name));
    if (w.some((x) => names.has(x.name))) bad.push(`${p.id} 同一武器声出牌一次 + 命中一次`);
  }
  return { bad, rows, n: plays.length };
}

export default async function (page, c) {
  const con = watchConsole(page);
  await A(page, () => { localStorage.removeItem('ts.audio'); localStorage.removeItem('ts.audio.ab'); localStorage.removeItem('ts.actors.powerSave'); window.__long = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask' }); } catch (e) { /* 无 */ } });

  /* ---------------- A 首次交互 → init + 预渲染 ---------------- */
  let st = await audioState(page);
  check('首次交互前没有建 AudioContext', st.started === false && !st.ctx, st);
  // 页面就绪后空闲期预渲染（不需要用户手势）：等队列空，确认首次交互前 core / atk / meta / act1 / const 已经渲完
  const tPre = Date.now();
  await A(page, () => window.__audio.idle());
  const pre = await A(page, () => ({ pl: window.__audio.preloaded && window.__audio.preloaded() }));
  st = await audioState(page);
  console.log(`[audio] 空闲期预渲染：页面就绪后等队列空 ${Date.now() - tPre} ms（首次交互前，串行）`);
  check('预渲染在首次交互之前完成，且没有建 AudioContext', pre.pl === true && st.started === false && !st.ctx, { pre, st });
  await hoverSel(page, '[data-act="settings"]');
  const tClick = Date.now();
  await page.click('[data-act="settings"]');
  const ok = await A(page, () => window.__audio.ready());
  const wall = Date.now() - tClick;
  check('点击后 init 成功（core 音效全部可播）', ok === true, await A(page, () => window.__audio.info()));
  await A(page, () => window.__audio.allReady());
  let S = await A(page, () => window.__audio.stats());
  const longs = await A(page, () => window.__long.slice());
  console.log(`[audio] core 预渲染：界面 / 卡牌可播 ${S.ms.early} ms · 音效 ${S.ms.sfx} ms · 含主菜单环境 ${S.ms.total} ms（点击 → ready 墙钟 ${wall} ms）`
    + ` · 主线程累计 ${Math.round(S.main.total)} ms、最长一段 ${S.main.max.toFixed(1)} ms（${S.main.maxAt}）· 长任务 ${longs.length ? longs.join(', ') : '无'}`);
  check('首次交互 → 全部 core 音效可播 ≤ 300 ms（交互那一刻只建上下文 + resume，不再集中渲染）', wall <= 300, { wall, ms: S.ms });
  // 其余包：atk / meta 自动跟上；act1–act4 / const 主动要一次（游戏里是进入那一幕时才要）
  const t1 = Date.now();
  await A(page, () => Promise.all(['atk', 'meta', 'act1', 'act2', 'act3', 'act4', 'const'].map((p) => window.__audio.need(p))));
  S = await A(page, () => window.__audio.stats());
  console.log('[audio] 分包耗时（ms，含排队）：' + Object.entries(S.packs).map(([k, p]) => `${k} ${p.total}（${p.n} 个）`).join(' · ') + ` · 其余包全部完成墙钟 ${Date.now() - t1} ms`);
  console.log(`[audio] 全部渲染：主线程累计 ${Math.round(S.main.total)} ms、最长一段 ${S.main.max.toFixed(1)} ms（${S.main.maxAt}）`);
  const slow = S.jobs.slice().sort((a, b) => b.ms - a.ms).slice(0, 5).map((j) => `${j.kind} ${j.ms}ms/${j.sec}s`);
  console.log('[audio] 最慢的 5 个离线渲染：' + slow.join('，'));
  // 期望数从音色库现算（别的岗位会往库里加音色，不写死）：每个音效渲染所选的那一版、每段环境一份
  const lib = await A(page, async () => { const b = await import('/src/audio/sfx_bank.js'); return { sounds: b.SOUNDS.length, amb: b.AMBIENCE.length, ids: b.SOUNDS.map((d) => d.id) }; });
  const gotKeys = new Set(S.items.map((x) => x.key.replace(/#b$/, '')));
  const missing = lib.ids.filter((id) => !gotKeys.has(id));
  check(`缓冲：音色库的 ${lib.sounds} 个音效 + ${lib.amb} 段环境全部渲染`, S.items.length >= lib.sounds && !missing.length && S.amb.length === lib.amb, { items: S.items.length, amb: S.amb.length, lib: { sounds: lib.sounds, amb: lib.amb }, missing });
  const all = S.items.concat(S.amb);
  const clip = all.filter((x) => x.peakDb >= -1), sil = all.filter((x) => x.silent);
  check('没有削波（峰值 < −1 dBFS）、没有静音缓冲', !clip.length && !sil.length, { clip: clip.map((x) => x.key), sil: sil.map((x) => x.key) });
  const seam = S.amb.filter((a) => !(a.seam < 20));
  check('九段环境无缝循环（接缝跳变 / 平均相邻差 < 20）', !seam.length, S.amb.map((a) => `${a.key}:${a.seam.toFixed(2)}`));
  check('主线程最长一段 < 100 ms', S.main.max < 100, S.main);
  const capped = S.items.filter((x) => x.stDb < x.target - 3);
  if (capped.length) console.log('[audio] NOTE 被峰值封顶、比目标轻 > 3 dB：' + capped.map((x) => `${x.key}(${x.stDb.toFixed(1)}/${x.target})`).join('，'));

  /* ---------------- B 设置 · 声音 + 音色细项 ---------------- */
  await page.click('[data-act="setTab"][data-arg="sound"]');
  await page.waitForTimeout(150);
  const n = await A(page, () => document.querySelectorAll('[data-aset]').length);
  check('「声音」页有五条滑条（含音乐）', n === 5, n);
  await A(page, () => { for (const [k, v] of [['amb', '35'], ['music', '45']]) { const el = document.querySelector(`[data-aset="${k}"]`); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } });
  const saved = await A(page, () => JSON.parse(localStorage.getItem('ts.audio') || 'null'));
  check('滑条写入 localStorage 并生效（环境 / 音乐）', saved && Math.abs(saved.amb - 0.35) < 1e-6 && Math.abs(saved.music - 0.45) < 1e-6, saved);
  const noScroll = await A(page, () => { const p = document.querySelector('.rn-ovp.is-set'); return p ? p.scrollHeight <= p.clientHeight + 1 && p.getBoundingClientRect().bottom <= innerHeight + 1 : null; });
  check('声音页不滚动、不出屏', noScroll === true, noScroll);
  await c.shot('01_settings_sound');
  await page.click('[data-act="setTab"][data-arg="soundAB"]');
  await page.waitForTimeout(150);
  const ab = await A(page, () => ({ rows: document.querySelectorAll('.rn-ab-row').length, fit: (() => { const p = document.querySelector('.rn-ovp.is-set'); return p.scrollHeight <= p.clientHeight + 1 && p.getBoundingClientRect().bottom <= innerHeight + 1; })(),
    clip: [...document.querySelectorAll('.rn-ab-row > b')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) }));
  check('音色细项：16 项、不滚动、名称不被截断', ab.rows === 16 && ab.fit && !ab.clip.length, ab);
  await A(page, () => window.__audio.clearLog());
  await page.click('[data-act="abPlay"][data-arg="bt.detonate:b"]');
  await page.waitForTimeout(400);
  const pv = await A(page, () => window.__audio.log().filter((x) => /^preview/.test(x.why)));
  check('试听 B 版：播的是 #b、出声了', pv.length === 1 && pv[0].name === 'bt.detonate#b' && pv[0].ok, pv);
  await page.click('[data-act="abSet"][data-arg="bt.detonate:b"]');
  await page.waitForTimeout(150);
  const abs = await A(page, () => ({ ls: JSON.parse(localStorage.getItem('ts.audio.ab') || 'null'), v: window.__audio.variants().find((x) => x.id === 'bt.detonate').v, on: !!document.querySelector('[data-act="abSet"][data-arg="bt.detonate:b"].is-on') }));
  check('选用 B：写 localStorage、界面高亮、运行时生效', abs.ls && abs.ls['bt.detonate'] === 'b' && abs.v === 'b' && abs.on, abs);
  await c.shot('01b_settings_ab');
  await page.click('[data-act="abReset"]');
  await page.waitForTimeout(150);
  check('恢复 A', await A(page, () => window.__audio.variants().every((x) => x.v === 'a')), null);
  await page.click('[data-act="setTab"][data-arg="sound"]');
  st = await waitState(page, (s) => s.amb === 'menu');
  check('主菜单环境 = menu', st.amb === 'menu' && st.ctx === 'running', st);
  await page.click('[data-act="setVal"][data-arg="mute:开"]');
  st = await waitState(page, (s) => s.ctx === 'suspended', 4000);
  check('静音 → 环境停、上下文挂起', st.muted === true && st.amb === null && st.ctx === 'suspended', st);
  await page.click('[data-act="setVal"][data-arg="mute:关"]');
  st = await waitState(page, (s) => s.amb === 'menu' && s.ctx === 'running');
  check('取消静音 → 环境接回、上下文恢复', st.muted === false && st.amb === 'menu' && st.ctx === 'running', st);

  /* ---------------- C 省电 / 页面隐藏 ---------------- */
  // 省电模式在"画质"页（画质页上线后从"显示"挪过去了）；没有画质页时退回"显示"
  await page.click((await page.$('[data-act="setTab"][data-arg="gfx"]')) ? '[data-act="setTab"][data-arg="gfx"]' : '[data-act="setTab"][data-arg="show"]');
  await page.click('[data-act="setVal"][data-arg="powerSave:开"]');
  st = await waitState(page, (s) => s.ctx === 'suspended', 5000);
  check('省电模式：环境关掉、无声后上下文挂起', st.ambOn === false && st.amb === null && st.ctx === 'suspended', st);
  await page.click('[data-act="setVal"][data-arg="powerSave:关"]');
  st = await waitState(page, (s) => s.amb === 'menu' && s.ctx === 'running');
  check('关省电：环境接回、上下文恢复', st.ambOn === true && st.amb === 'menu' && st.ctx === 'running', st);
  const setHidden = (h) => A(page, (h2) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h2 }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await setHidden(true);
  st = await waitState(page, (s) => s.ctx === 'suspended', 3000);
  check('页面隐藏：环境淡出、上下文挂起', st.hidden === true && st.ctx === 'suspended' && st.amb === null, st);
  await setHidden(false);
  st = await waitState(page, (s) => s.ctx === 'running' && s.amb === 'menu', 3000);
  check('页面回来：恢复并接回环境', st.hidden === false && st.ctx === 'running' && st.amb === 'menu', st);
  await page.keyboard.press('Escape');

  /* ---------------- D 一场战斗：两人的攻击牌 + 敌方回合 ---------------- */
  await A(page, () => window.__audio.clearLog());
  await A(page, () => window.__run.quickBattle('E1'));
  await A(page, () => window.__ts.idle());
  st = await waitState(page, (s) => s.amb === 'fold');
  check('战斗环境 = fold（第一幕折隙）', st.amb === 'fold', st);
  const S0 = await A(page, () => window.__ts.state());
  const atk = S0.players.p1.hand.find((h) => h.id === 'strike') || S0.players.p1.hand[0];
  await hoverSel(page, `[data-ts="card"][data-pid="p1"][data-uid="${atk.uid}"]`);
  await page.waitForTimeout(200);
  // 两人把手里能打的攻击牌都打出去（多段、引爆都算），每张之间等演出播完
  for (const pid of ['p1', 'p2']) {
    for (let k = 0; k < 4; k++) {
      const pick = await A(page, async (p) => {
        const core = await import('/src/core/index.js');
        const s = window.__ts.state(), P = s.players[p], tgt = (s.enemies.find((e) => e.alive) || {}).id;
        const card = P.hand.find((h) => core.CARDS[h.id] && core.CARDS[h.id].type === 'attack' && (core.CARDS[h.id].cost | 0) <= P.energy);
        return card && tgt ? { u: card.uid, t: tgt, n: P.hand.length } : null;
      }, pid);
      if (!pick) break;
      await A(page, (a) => window.__ts.dispatch({ type: 'playCard', pid: a.p, uid: a.u, target: a.t }), { p: pid, u: pick.u, t: pick.t });
      await A(page, () => window.__ts.idle());
      const after = (await A(page, () => window.__ts.state())).players[pid].hand.length;
      if (after >= pick.n) break;   // 打不出去（不合法）
    }
  }
  await A(page, () => window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }));
  await A(page, () => window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }));
  await A(page, () => window.__ts.idle());
  await page.waitForTimeout(400);
  const log = await A(page, () => window.__audio.log());
  const evs = await A(page, () => window.__audio.events());
  const played = log.filter((x) => x.ok).map((x) => x.name);
  const count = {};
  for (const x of log) count[x.name] = (count[x.name] || 0) + 1;
  console.log('[audio] 一回合触发：' + Object.entries(count).map(([k, v]) => `${k}×${v}`).join('，'));
  const dropped = log.filter((x) => !x.ok).map((x) => x.name + '(' + x.why + ')');
  if (dropped.length) console.log('[audio] 被限流 / 未播：' + dropped.join('，'));
  const au = auditAttacks(log, evs);
  for (const r of au.rows) console.log('[audio] ' + r);
  check(`★ 出牌不响武器声、每段命中恰好一声武器声且在演员出手帧（${au.rows.length} 张攻击牌）`, au.rows.length >= 2 && !au.bad.length, au.bad);
  const need = ['card.turnStart', 'card.draw', 'card.hover', 'card.release', 'card.turnEnd'];
  check('回合骨架音效都响了（回合开始 / 抽牌 / 悬停 / 离手 / 回合结束）', need.every((k) => played.includes(k)), need.filter((k) => !played.includes(k)));
  check('命中出声', played.some((k) => /^bt\.(hit|blockBreak)/.test(k)), played);
  check('敌方回合出声（敌人攻击 / 增减益 / 格挡）', played.some((k) => /^bt\.(enemyAttack|buff|debuff|block|hitLight|hitHeavy)/.test(k)), played);
  check('连抽 5 张：抽牌声都播了（限流只排队不丢）', (count['card.draw'] || 0) >= 5 && !dropped.some((d) => d.startsWith('card.draw')), { draw: count['card.draw'], dropped });
  await c.shot('02_battle_turn');

  /* ---------------- E 新事件 ---------------- */
  // 切入：合成一张稀有卡的出牌事件，走真实的切入视图 → 'cutin' 消息 → 音频视图
  await A(page, () => window.__audio.clearLog());
  const cut = await A(page, async () => {
    const r = await import('/src/core/index.js');
    const id = Object.keys(r.CARDS).find((k) => r.CARDS[k].rarity === 'rare' && r.CARDS[k].char === 'lutia' && r.CARDS[k].type === 'attack');
    const p = window.__cutin.play({ type: 'cardPlay', pid: 'p1', uid: 'cut1', id, target: 'e1' });
    let mid = [];
    for (let i = 0; i < 30 && !mid.includes('cutin'); i++) { await new Promise((res) => setTimeout(res, 50)); mid = window.__audio.state().duck.holds.slice(); }   // 等实际开播（立绘解码最多 0.9 s）
    await (p && p.then ? p : Promise.resolve());
    return { id, mid, after: window.__audio.state().duck.holds.slice(), log: window.__audio.log().filter((x) => /^cutin/.test(x.why)).map((x) => [x.name, x.ok, x.at]) };
  });
  console.log('[audio] 切入（' + cut.id + '）：' + cut.log.map((x) => `${x[0]}${x[2] != null ? '@' + x[2] : ''}`).join('，'));
  check('切入：色带切入 + 命中帧都出声，期间压音乐，结束后释放', cut.log.some((x) => x[0] === 'sh.cutIn' && x[1]) && cut.log.some((x) => /^sh\.cutHit/.test(x[0]) && x[1]) && cut.mid.includes('cutin') && !cut.after.includes('cutin'), cut);
  // 各幕环境：切到 map2 / fold3 / map4
  for (const sc of ['map2', 'fold3', 'map4']) {
    await A(page, async (s2) => (await import('/src/audio/index.js')).ambience(s2), sc);
    st = await waitState(page, (s) => s.amb === sc, 3000);
    check(`环境 ${sc} 能放`, st.amb === sc, st);
  }
  await A(page, async () => (await import('/src/audio/index.js')).ambience('fold'));
  // 剧情对话框：闪避 + 逐字音
  const sto = await A(page, async () => {
    const a = await import('/src/audio/index.js');
    a.story.open(); for (const ch of '星径还在，别怕。') a.story.type(ch); a.story.line();
    const holds = window.__audio.state().duck.holds.slice();
    a.story.close();
    return { holds, after: window.__audio.state().duck.holds.slice(), log: window.__audio.log().filter((x) => /^story/.test(x.why)).map((x) => x.name) };
  });
  check('剧情：打开时压音乐 / 环境、逐字音、关闭恢复', sto.holds.includes('story') && !sto.after.includes('story') && sto.log.includes('st.type') && sto.log.includes('st.open') && sto.log.includes('st.close'), sto);
  // 音乐总线：musicBus 可用；保活期间（省电 = 无环境）不挂起
  // 不切省电（配乐岗的音乐在省电时会自己停）：直接关掉环境，只留保活键
  const mb = await A(page, async () => { const a = await import('/src/audio/index.js'); const b = a.musicBus(); a.ambience(null); a.setMusicActive(true); return { bus: !!b && typeof b.connect === 'function', ctx: !!a.context() }; });
  await page.waitForTimeout(2600);
  st = await audioState(page);
  check('音乐总线可用；音乐在放时（没有环境）上下文不挂起', mb.bus && mb.ctx && st.ctx === 'running' && st.keep.includes('music'), { mb, st });
  await A(page, async () => { const a = await import('/src/audio/index.js'); a.setMusicActive(false); a.ambience('fold'); });

  // 无输入（测试改成 2 s，游戏里 40 s，与舞台自动静帧同口径）→ 环境底噪淡出；动一下鼠标 → 淡入
  await page.mouse.move(40, 40);
  await A(page, () => window.__audio.idleSeconds(2));
  await page.waitForTimeout(4000);
  let sti = await audioState(page);
  check('无输入 → 环境底噪淡出（userIdle）', sti.userIdle === true && sti.amb === null, sti);
  await page.mouse.move(60, 60);
  sti = await waitState(page, (s) => s.amb === 'fold' && !s.userIdle, 3000);
  check('有输入 → 环境底噪回来', sti.amb === 'fold' && sti.userIdle === false, sti);
  await A(page, () => window.__audio.idleSeconds(40));
  /* ---------------- F 待机 ---------------- */
  // 先等渲染队列清空（配乐岗的曲目也排在同一条队列里，渲染期间主线程有建图 / 切片）
  for (let i = 0; i < 60; i++) { const q = await A(page, () => (window.__audio.stats() || {}).queue | 0); if (!q) break; await page.waitForTimeout(250); }
  await page.waitForTimeout(500);
  // 同会话 A/B（性能工程/方法论.md §8）：环境在放 vs 静音挂起，各量两轮取低；页面本身（演员 30fps 待机）的占用两边都有，差值才是音频的账
  const muteTo = (on) => A(page, async (m) => (await import('/src/audio/index.js')).setSetting('mute', m), on);
  const abCpu = { amb: [], off: [], ambAll: [], offAll: [] };
  await page.mouse.move(10, 10);
  for (let r = 0; r < 2; r++) {
    abCpu.amb.push(await idleCpu(page, 3000)); abCpu.ambAll.push(await allCpu(page, 3000));
    await muteTo(true); await waitState(page, (s) => s.ctx === 'suspended', 4000); await page.waitForTimeout(300);
    abCpu.off.push(await idleCpu(page, 3000)); abCpu.offAll.push(await allCpu(page, 3000));
    await page.mouse.move(20 + r * 7, 20); await muteTo(false); await waitState(page, (s) => s.amb === 'fold' && s.ctx === 'running', 4000); await page.waitForTimeout(500);   // 动一下鼠标：别让"无输入 40 s 环境淡出"落进对照
  }
  const cpuAmb = Math.min(...abCpu.amb), cpuOff = Math.min(...abCpu.off);
  console.log(`[audio] 战斗待机主线程：环境在放 ${abCpu.amb.join(' / ')}%，静音挂起 ${abCpu.off.join(' / ')}%（音频自身 ≈ ${(cpuAmb - cpuOff).toFixed(2)}%）`);
  check('环境在放时，音频给待机主线程增加 ≤ 0.5%（同会话 A/B）', cpuAmb - cpuOff <= 0.5, abCpu);
  const allOn = Math.min(...abCpu.ambAll.filter((x) => x != null)), allOff = Math.min(...abCpu.offAll.filter((x) => x != null));
  console.log(`[audio] 战斗待机全进程（单核 %）：音频在放 ${abCpu.ambAll.join(' / ')}，静音挂起 ${abCpu.offAll.join(' / ')}（音频 ≈ ${(allOn - allOff).toFixed(2)}%，含音频线程；配乐在放时含配乐）`);
  if (Number.isFinite(allOn - allOff) && allOn - allOff > 1.5) warn('音频（环境 + 配乐）给全进程加了 > 1.5%', abCpu);
  if (cpuAmb > 3) warn('整页默认待机主线程超过 3%（大头是舞台 / 演员 30fps，不是音频）', abCpu);
  await A(page, () => { localStorage.setItem('ts.actors.powerSave', '1'); });
  await A(page, async () => (await import('/src/render/power.js')).setPowerSave(true));
  st = await waitState(page, (s) => s.ctx === 'suspended', 5000);
  check('待机（省电 = 无环境）：AudioContext 自动挂起', st.ctx === 'suspended', st);
  const cpuIdle = await idleCpu(page, 3000);
  console.log(`[audio] 待机挂起后：主线程 ${cpuIdle}%`);
  await A(page, async () => (await import('/src/render/power.js')).setPowerSave(false));
  await checkErrors(page, '音效冒烟');
  summary('audio_smoke');
  con.dispose && con.dispose();
}
