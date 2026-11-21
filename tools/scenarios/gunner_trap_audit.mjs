/* 菲尔伏星核实 / 验收（卡牌与数值岗 2026-11-21，制作人："菲尔怎么还是替人格挡？"）。
 * 运行：node tools/run.mjs gunner_trap_audit "tips=1&codex=all"（经槽位锁、一个浏览器；W=1600 H=900 再跑一次）。
 * 一局：露缇亚 1P + 菲尔 2P，菲尔手里 = 她的全部伏星（起始 + 卡池）+ 援护（双人卡池，她也可能拿到）。
 * 截图 work/shots/gunner_trap_audit_<尺寸>_*.png：
 *   hand 菲尔手牌（卡面文案）/ detail 右键详情（关键词浮窗）/ choose 选中伏星时的"盖给谁"按钮 / set 盖在露缇亚身前的立牌 / hover 立牌悬停卡面
 *   holder 露缇亚出手那一刻（"身前角色出手后"类伏星翻开）/ enemy1..3 敌方回合（"被攻击时""敌方回合开始时"类翻开）/ tip 啾比伏星提示 / codex 星录菲尔页伏星 / codex_detail
 * 同时把每一步的事件（翻开原因、伤害、格挡、装填）打进日志，作为"读起来像不像替人挡"的证据。 */
import { check, watchConsole, checkErrors, idle, send, state, uidOf, park, worldPoint, clickSel, hitPoint } from './battle_lib.mjs';
import * as core from '../../src/core/index.js';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `${VW}x${VH}`;
const FIL_TRAPS = Object.keys(core.CARDS).filter((id) => { const c = core.CARDS[id]; return c.char === 'gunner' && c.type === 'trap'; });

const evSince = async (page, n) => page.evaluate((n) => window.__ts.events().slice(n), n);
const evN = (page) => page.evaluate(() => window.__ts.events().length);
const brief = (evs) => evs.filter((e) => ['trapSet', 'trapFlip', 'damage', 'block', 'status', 'trapClear'].includes(e.type))
  .map((e) => e.type === 'trapFlip' ? `翻开 ${e.id}@${e.owner}(${e.cause}${e.src ? '→' + e.src : ''})`
    : e.type === 'damage' ? `伤害 ${e.src || '-'}→${e.target} ${e.amount}${e.kind && e.kind !== 'attack' ? '(' + e.kind + ')' : ''}`
    : e.type === 'block' ? `格挡 ${e.target}+${e.delta}(${e.cause || ''})`
    : e.type === 'status' ? `状态 ${e.target} ${e.key}=${e.value}`
    : `${e.type} ${e.owner || ''}${e.slot != null ? '#' + e.slot : ''} ${e.id || ''}`);

export default async function (page, c) {
  const con = watchConsole(page);
  c.log(`菲尔的伏星（卡表现取）：${FIL_TRAPS.join(' ')}`);
  for (const id of FIL_TRAPS.concat(['cover'])) {
    for (const up of [false, true]) {
      const v = core.selectors.cardView(null, null, up ? { id, up: 1 } : { id });
      c.log(`  ${id}${up ? '+' : ''} ${v.name} [${core.CARDS[id].trap.when}] ${String(v.text).replace(/<[^>]+>/g, '')}`);
    }
  }

  /* —— 1. 一场战斗：菲尔手里全是伏星 —— */
  await page.evaluate((fil) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(4, { p1: 'lutia', p2: 'gunner' }, 'single');
    const mk = (ids) => ids.map((id) => ({ u: run.uid++, id, up: false }));
    run.P.p1.deck = mk(['strike', 'strike', 'strike', 'strike', 'strike']);
    run.P.p2.deck = mk(fil.concat(['cover']).slice(0, 5));
    run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'H1', tag: '' };
    A.startRun(run);
  }, FIL_TRAPS);
  await page.waitForFunction(() => window.__ts && window.__ts.vm && window.__ts.vm() && window.__ts.vm().state, null, { timeout: 20000 });
  await idle(page);
  await page.keyboard.press('Tab');
  await idle(page);
  await park(page);
  await page.waitForTimeout(400);
  const vm0 = await page.evaluate(() => window.__ts.vm().local);
  check(`${TAG} Tab 切到菲尔`, vm0 === 'p2', vm0);
  const tip = await page.evaluate(() => window.__tutor && window.__tutor.battle());
  c.log('啾比提示：', JSON.stringify(tip && (tip.bubble || tip.cur || tip)).slice(0, 300));
  await c.shot(`${TAG}_hand`);

  const S0 = await state(page);
  const hand = S0.players.p2.hand.map((h) => h.id);
  c.log('菲尔手牌：', hand.join(' '));
  const firstTrap = FIL_TRAPS.find((id) => hand.includes(id)) || hand[0];
  const uOw = await uidOf(page, 'p2', firstTrap);

  /* 详情（右键）：关键词浮窗里的"伏星"规则 */
  if (uOw) {
    await clickSel(page, `[data-ts="card"][data-pid="p2"][data-uid="${uOw}"]`, { button: 'right' });
    await page.waitForTimeout(500);
    const det = await page.evaluate(() => { const d = document.querySelector('[data-ts="cardDetail"], .ts-card-detail, [data-ts="detail"]'); return d ? d.innerText.replace(/\s+/g, ' ').slice(0, 400) : null; });
    c.log('详情文字：', det);
    await c.shot(`${TAG}_detail`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    /* 选中：盖给谁 */
    await clickSel(page, `[data-ts="card"][data-pid="p2"][data-uid="${uOw}"]`);
    await page.waitForTimeout(400);
    const choose = await page.evaluate(() => { const out = []; const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let t = tw.nextNode(); t; t = tw.nextNode()) if (/盖给/.test(t.textContent) && t.parentElement.getBoundingClientRect().width > 0) out.push(t.textContent.trim()); return out; });
    c.log('盖给谁按钮：', JSON.stringify(choose));
    await c.shot(`${TAG}_choose`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }

  /* —— 2. 把菲尔的伏星都盖下：第一张盖给露缇亚，其余能盖就盖（露缇亚 2 位 + 自己 2 位） —— */
  let n0 = await evN(page);
  const ORDER = ['overwatch', 'sideFire', 'flameCurtain', 'fireLine'].filter((id) => FIL_TRAPS.includes(id)).concat(FIL_TRAPS.filter((id) => !['overwatch', 'sideFire', 'flameCurtain', 'fireLine'].includes(id)));
  const owners = ['p1', 'p2', 'p1', 'p2'];
  let k = 0;
  for (const id of ORDER) {
    const u = await uidOf(page, 'p2', id);
    if (!u) continue;
    const S = await state(page);
    if (S.players.p2.energy < 1) break;
    const r = await send(page, { type: 'setTrap', pid: 'p2', uid: u, owner: owners[k++] });
    c.log(`盖 ${id} → ${owners[k - 1]}：${r && r.ok ? 'ok' : JSON.stringify(r)}`);
  }
  c.log('盖牌事件：', brief(await evSince(page, n0)).join(' | '));
  await park(page);
  await page.waitForTimeout(300);
  await c.shot(`${TAG}_set`);
  { const tp = await worldPoint(page, 'trap', 'p1#t0'); if (tp) { await page.mouse.move(tp.x, tp.y, { steps: 6 }); await page.waitForTimeout(500); } }
  const hov = await page.evaluate(() => { const e = [...document.querySelectorAll('[data-ts="cardView"]')].filter((x) => x.getBoundingClientRect().width > 0 && !x.closest('[data-ts="card"]')).pop(); return { card: e ? e.innerText.replace(/\s+/g, ' ').slice(0, 200) : null }; });
  c.log('立牌悬停：', JSON.stringify(hov));
  await c.shot(`${TAG}_hover`);
  await park(page);

  /* —— 3. 露缇亚出手（"身前角色出手后"类伏星在这一刻翻开） —— */
  await page.keyboard.press('Tab');
  await idle(page);
  n0 = await evN(page);
  {
    const S = await state(page);
    const tgt = S.enemies.find((e) => e.alive);
    const u = await uidOf(page, 'p1', 'strike');
    if (u && tgt) {
      await page.evaluate((cmd) => window.__ts.dispatch(cmd), { type: 'playCard', pid: 'p1', uid: u, target: tgt.id });
      await page.waitForTimeout(VW > 1300 ? 520 : 480);
      await c.shot(`${TAG}_holder`);
      await idle(page);
      const u2 = await uidOf(page, 'p1', 'strike'), t2 = (await state(page)).enemies.find((e) => e.alive);
      if (u2 && t2) {   // 第二张：身前第二张"出手后"伏星（每张攻击牌只翻一张）
        await page.evaluate((cmd) => window.__ts.dispatch(cmd), { type: 'playCard', pid: 'p1', uid: u2, target: t2.id });
        await page.waitForTimeout(VW > 1300 ? 520 : 480);
        await c.shot(`${TAG}_holder2`);
        await idle(page);
      }
    }
  }
  const evH = await evSince(page, n0);
  c.log('露缇亚出手后的事件：', brief(evH).join(' | '));

  /* —— 4. 敌方回合 —— */
  n0 = await evN(page);
  await page.keyboard.press('e');
  await page.waitForTimeout(300);
  await page.keyboard.press('e');
  for (let i = 1; i <= 3; i++) { await page.waitForTimeout(i === 1 ? 900 : 700); await c.shot(`${TAG}_enemy${i}`); }
  await idle(page, 30000);
  const evE = await evSince(page, n0);
  c.log('敌方回合事件：', brief(evE).join(' | '));
  const flipsE = evE.filter((e) => e.type === 'trapFlip');
  c.log(`敌方回合翻开：${flipsE.map((f) => `${f.id}@${f.owner}/${f.cause}`).join(' ') || '无'}`);
  const blockByFil = evE.concat(evH).filter((e) => e.type === 'block' && e.cause === 'trap' && FIL_TRAPS.some((id) => flipsE.concat(evH.filter((x) => x.type === 'trapFlip')).some((f) => f.id === id)));
  c.log(`菲尔伏星带来的格挡事件：${blockByFil.length}`);
  await checkErrors(page, `${TAG} 战斗`);

  /* —— 5. 星录：菲尔页、只看伏星 —— */
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.waitForTimeout(1600);   // 主页入场动画
  const opened = await clickSel(page, '[data-ts="runMenu"][data-k="codex"]');
  await page.waitForTimeout(600);
  if (opened) {
    await clickSel(page, '[data-act="cxTab"][data-arg="gunner"]');
    await page.waitForTimeout(300);
    await clickSel(page, '[data-act="cxSet"][data-arg="ft:trap"]');
    await page.waitForTimeout(400);
    const cells = await page.evaluate(() => [...document.querySelectorAll('[data-ts="codexCard"]')].map((e) => e.dataset.id + ':' + e.innerText.replace(/\s+/g, ' ').slice(0, 90)));
    c.log('星录菲尔伏星：', JSON.stringify(cells));
    await c.shot(`${TAG}_codex`);
    if (await hitPoint(page, `[data-ts="codexCard"][data-id="${FIL_TRAPS[0]}"]`)) {
      await clickSel(page, `[data-ts="codexCard"][data-id="${FIL_TRAPS[0]}"]`);
      await page.waitForTimeout(500);
      const dt = await page.evaluate(() => { const d = document.querySelector('[data-ts="codexDetail"]'); return d ? d.innerText.replace(/\s+/g, ' ').slice(0, 500) : null; });
      c.log('星录详情：', dt);
      await c.shot(`${TAG}_codex_detail`);
      await page.keyboard.press('Escape');
    }
  } else c.log('星录入口没点到（跳过）');
  check(`${TAG} 页面没有报错`, con.error.length === 0, con.error.slice(0, 5));
}
