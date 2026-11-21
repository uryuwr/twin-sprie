/* 伏星立牌按触发类型分外观（图形程序 + 技术美术 2026-11-21）：
 *   守护类（卡牌数据 trap.when = attacked / attackedSingle）= 身前立牌（原样）；进攻 / 回合类（其余）= 持有者侧前方偏高的准星。
 * 运行：node tools/run.mjs trap_aim（W=1600 H=900 再跑一次）。截图 work/shots/trap_aim_<尺寸>_{gpu,low,flip}.png。
 * 断言：世界层 debugList 的 style / 位置；命中测试落在准星上；静止零重建；低画质回退 DOM 也是准星、位置一致、点得到；翻开后回到空位刻线。 */
import { check, summary, watchConsole, checkErrors, idle, send, state, uidOf, park, worldPoint, hitPoint } from './battle_lib.mjs';
import * as core from '../../src/core/index.js';
import fs from 'node:fs';
import path from 'node:path';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = `${VW}x${VH}`;
const GUARD = new Set(['attacked', 'attackedSingle']);
const styleOf = (id) => (GUARD.has(core.CARDS[id].trap.when) ? 'guard' : 'aim');

export default async function (page, c) {
  const con = watchConsole(page);
  // 局部放大图：两名角色 + 伏星一带（设计坐标 120..760 × 200..640），2 倍像素
  const zoom = async (name) => {
    const r = await page.evaluate(() => { const s = document.getElementById('ts-stage').getBoundingClientRect(), k = s.width / 1600; return { x: s.x + 120 * k, y: s.y + 200 * k, width: 640 * k, height: 440 * k }; });
    const f = path.join(process.cwd(), 'work', 'shots', `trap_aim_${TAG}_${name}_zoom.png`);
    const cdp = await page.context().newCDPSession(page);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 2 } });
    fs.writeFileSync(f, Buffer.from(data, 'base64'));
    await cdp.detach();
    c.log('shot', f);
  };
  // 露缇亚 1P（誓约星盾 = 守护类）+ 菲尔 2P（身前角色出手后类 = 进攻类）
  const AIM = Object.keys(core.CARDS).find((id) => core.CARDS[id].char === 'gunner' && core.CARDS[id].type === 'trap' && core.CARDS[id].trap.when === 'holderAttack');
  c.log('进攻类样本：', AIM, core.CARDS[AIM].trap.when, '；守护类样本：vowShield', core.CARDS.vowShield.trap.when);
  check('卡表：vowShield = 守护类、' + AIM + ' = 进攻类', styleOf('vowShield') === 'guard' && styleOf(AIM) === 'aim');
  await page.evaluate((aim) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    const mk = (ids) => ids.map((id) => ({ u: run.uid++, id, up: false }));
    run.P.p1.deck = mk(['vowShield', 'strike', 'strike', 'strike', 'strike']);
    run.P.p2.deck = mk([aim, aim, 'strike', 'strike', 'strike']);
    run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'H1', tag: '' };
    A.startRun(run);
  }, AIM);
  await page.waitForFunction(() => window.__ts && window.__ts.vm && window.__ts.vm() && window.__ts.vm().state, null, { timeout: 20000 });
  await idle(page);

  const uG = await uidOf(page, 'p1', 'vowShield'), uA = await uidOf(page, 'p2', AIM);
  check('手里有样本牌', !!uG && !!uA, { uG, uA });
  await send(page, { type: 'setTrap', pid: 'p1', uid: uG, owner: 'p1' });   // p1#t0 守护
  await send(page, { type: 'setTrap', pid: 'p2', uid: uA, owner: 'p1' });   // p1#t1 准星（菲尔盖给露缇亚）
  const uA2 = await uidOf(page, 'p2', AIM);
  if (uA2) await send(page, { type: 'setTrap', pid: 'p2', uid: uA2, owner: 'p2' });   // p2#t0 准星（盖给自己）
  await idle(page);
  await park(page);
  await page.waitForTimeout(500);

  /* —— GPU 世界层 —— */
  const g = await page.evaluate(() => {
    const G = window.__tsStage, wd = G && G.world;
    if (!wd || !wd.active()) return null;
    const L = wd.debugList().filter((o) => o.type === 'trap');
    const at = (ref) => L.find((o) => o.ref === ref);
    const T = (ref) => { const o = at(ref); return o && { ref, style: o.style, state: o.state, by: o.by, card: o.card, x: o.x, y: o.y, w: o.w, h: o.h, visible: o.visible }; };
    // 槽位：p1#t0 是守护立牌 = 槽位 0 矩形；槽位 1 = 槽位 0 朝敌一侧再挪 40 × 站位缩放（layout.TRAP.dx = [78, 118]）
    const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    const hb = document.querySelector('.ts-stg-hit[data-hit="p1"]').getBoundingClientRect();
    const bodyX = (hb.x + hb.width / 2 - st.x) / k;
    const s0 = at('p1#t0'), sz = s0.h / 46, face = s0.x + s0.w / 2 > bodyX ? 1 : -1;
    const slot0 = { x: s0.x, y: s0.y, w: s0.w, h: s0.h, cx: s0.x + s0.w / 2, cy: s0.y + s0.h / 2 };
    const slot1 = Object.assign({}, slot0, { x: slot0.x + face * 40 * sz, cx: slot0.cx + face * 40 * sz });
    const p1 = { traps: [slot0, slot1], chest: { x: bodyX }, face };
    const a = at('p1#t1');
    const hit = a ? wd.hitTest(a.x + a.w / 2, a.y + a.h / 2) : null;
    const hitSlot = wd.hitTest(slot1.cx, slot1.cy);
    return { t0: T('p1#t0'), t1: T('p1#t1'), q0: T('p2#t0'), slot0: p1.traps[0], slot1, chest: p1.chest, face: p1.face, hit: hit && hit.ref, hitSlot: hitSlot && hitSlot.ref };
  });
  c.log('[gpu]', JSON.stringify(g));
  if (g) {
    check(`${TAG} GPU：守护类 p1#t0 = 立牌、在槽位`, g.t0 && g.t0.style === 'guard' && g.t0.state === 'down' && Math.abs(g.t0.x - g.slot0.x) < 1 && Math.abs(g.t0.h - g.slot0.h) < 1, g.t0);
    check(`${TAG} GPU：进攻类 p1#t1 = 准星、盖牌人 = 菲尔`, g.t1 && g.t1.style === 'aim' && g.t1.state === 'down' && g.t1.by === 'p2' && g.t1.visible, g.t1);
    const cx = g.t1.x + g.t1.w / 2, cy = g.t1.y + g.t1.h / 2;
    check(`${TAG} GPU：准星在胸口侧前方（朝敌一侧）偏高、圆形`, (cx - g.chest.x) * g.face > 40 && cy < g.slot1.cy - 30 && Math.abs(g.t1.w - g.t1.h) < 0.5, { cx, cy, chest: g.chest, slot: g.slot1 });
    check(`${TAG} GPU：命中测试落在准星上`, g.hit === 'p1#t1', g.hit);
    check(`${TAG} GPU：准星类不再占身前槽位（槽位中心点不到它）`, g.hitSlot !== 'p1#t1', g.hitSlot);
    if (g.q0) check(`${TAG} GPU：菲尔盖给自己的也是准星`, g.q0.style === 'aim', g.q0);
  } else check(`${TAG} 世界层在画`, false);
  // 静止零动画：1.5 秒里世界层不重建
  const b0 = await page.evaluate(() => window.__tsStage.world.stats().builds);
  await page.waitForTimeout(1500);
  const b1 = await page.evaluate(() => window.__tsStage.world.stats().builds);
  check(`${TAG} 静止：世界层 1.5 s 内重建 0 次`, b1 === b0, { b0, b1 });
  // 悬停准星 → 卡面
  const tp = await worldPoint(page, 'trap', 'p1#t1');
  if (tp) { await page.mouse.move(tp.x, tp.y, { steps: 5 }); await page.waitForTimeout(450); }
  const hov = await page.evaluate(() => { const v = window.__ts.vm(); return v && v.hover; });
  check(`${TAG} GPU：悬停准星 = 悬停这张伏星`, hov === 'p1#t1', hov);
  await c.shot(`${TAG}_gpu`);
  await zoom('gpu');
  await park(page);
  await page.waitForTimeout(300);

  /* —— 低画质回退 DOM —— */
  await page.evaluate(() => window.__tsStage.setQuality('low'));
  await page.waitForTimeout(500);
  const d = await page.evaluate(() => {
    const st = document.getElementById('ts-stage'), sr = st.getBoundingClientRect(), k = sr.width / 1600;
    const one = (ref) => {
      const e = document.querySelector(`[data-ts="trap"][data-ref="${ref}"]`);
      if (!e) return null;
      const r = e.getBoundingClientRect(), a = e.querySelector('.ts-stg-t-aim'), f = e.querySelector('.ts-stg-t-face');
      return { kind: e.getAttribute('data-kind'), st: e.getAttribute('data-st'), x: (r.x - sr.x) / k, y: (r.y - sr.y) / k, w: r.width / k, h: r.height / k,
        aimOp: a ? getComputedStyle(a).opacity : null, aimDisp: a ? getComputedStyle(a).display : null, faceDisp: f ? getComputedStyle(f).display : null, op: getComputedStyle(e).opacity };
    };
    return { wui: st.hasAttribute('data-wui'), t0: one('p1#t0'), t1: one('p1#t1') };
  });
  c.log('[dom]', JSON.stringify(d));
  check(`${TAG} 低画质：回退 DOM`, !d.wui, d.wui);
  check(`${TAG} DOM：守护类仍是立牌`, d.t0 && d.t0.kind === 'guard' && d.t0.faceDisp !== 'none' && d.t0.aimDisp === 'none', d.t0);
  check(`${TAG} DOM：进攻类 = 准星（立牌面藏起、准星显示）`, d.t1 && d.t1.kind === 'aim' && d.t1.st === 'down' && d.t1.faceDisp === 'none' && d.t1.aimOp === '1' && d.t1.op === '1', d.t1);
  if (g && d.t1) check(`${TAG} DOM 准星位置 = GPU 准星位置（±1.5 px）`, Math.abs(d.t1.x - g.t1.x) < 1.5 && Math.abs(d.t1.y - g.t1.y) < 1.5 && Math.abs(d.t1.w - g.t1.w) < 1.5, { dom: d.t1, gpu: g.t1 });
  const hp = await hitPoint(page, '[data-ts="trap"][data-ref="p1#t1"]');
  check(`${TAG} DOM：准星点得到`, !!hp, hp);
  await c.shot(`${TAG}_low`);
  await zoom('low');

  /* —— 翻开（低画质下演，DOM 一次性 anim）：露缇亚出手 → "身前角色出手后"伏星翻开 —— */
  const S = await state(page);
  const tgt = S.enemies.find((e) => e.alive), uS = await uidOf(page, 'p1', 'strike');
  if (tgt && uS) {
    await page.evaluate((cmd) => window.__ts.dispatch(cmd), { type: 'playCard', pid: 'p1', uid: uS, target: tgt.id });
    await page.waitForTimeout(VW > 1300 ? 520 : 480);
    await c.shot(`${TAG}_flip`);
    await zoom("flip");
    await idle(page);
    await page.waitForTimeout(900);
    const ev = await page.evaluate(() => window.__ts.events().filter((e) => e.type === 'trapFlip').map((e) => e.id + '@' + e.owner + '#' + e.slot));
    c.log('翻开：', ev.join(' '));
    const after = await page.evaluate((sl) => {
      const e = document.querySelector('[data-ts="trap"][data-ref="p1#t1"]'), st = document.getElementById('ts-stage'), sr = st.getBoundingClientRect(), k = sr.width / 1600;
      const r = e.getBoundingClientRect();
      return { st: e.getAttribute('data-st'), flip: e.hasAttribute('data-flip'), x: (r.x - sr.x) / k, sx: sl.x, h: r.height / k, sh: sl.h, aimOp: getComputedStyle(e.querySelector('.ts-stg-t-aim')).opacity };
    }, g ? g.slot1 : { x: 0, h: 0 });
    if (ev.some((x) => /@p1#1/.test(x))) check(`${TAG} DOM：准星翻开后回到槽位空刻线（data-flip 撤掉、准星不显示）`, after.st === 'empty' && !after.flip && Math.abs(after.x - after.sx) < 1.5 && Math.abs(after.h - after.sh) < 1.5 && after.aimOp === '0', after);
    else c.log('（这一下没翻开 p1#1，跳过翻开断言）', JSON.stringify(after));
  }
  await page.evaluate(() => { window.__tsStage.setQuality('high'); try { localStorage.removeItem('ts.render.quality'); } catch (e) { /* */ } });
  await page.waitForTimeout(300);
  await checkErrors(page, TAG);
  void con;
  summary('trap_aim ' + TAG);
}
