import assert from 'node:assert/strict';
import { cardSel, checkErrors, clickSel, events, hitSel, idle, state, vmOf } from './battle_lib.mjs';

const DECK = ['strike', 'strike', 'strike', 'defend', 'defend', 'coldEdge', 'iceCleave', 'cleaveMountain', 'frostGuard', 'iai'];
const waitScreen = (page, screen) => page.waitForFunction(s => window.__run?.screen() === s, screen);
const click = async (page, selector) => {
  await page.locator(selector).first().waitFor({ state: 'visible' });
  assert.ok(await clickSel(page, selector), '控件可点击 ' + selector);
};

async function expectC3(layer, file) {
  const loaded = await layer.first().evaluate(async el => {
    const url = getComputedStyle(el).backgroundImage.match(/^url\("(.*)"\)$/)?.[1];
    const img = new Image();
    img.src = url;
    await img.decode();
    return [new URL(img.src).pathname.split('/').pop(), img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(loaded, [file + '.webp', 336, 280]);
}

async function clickFirstBattle(page, c) {
  const mine = await page.evaluate(() => window.__run.state().step.mine);
  await click(page, '[data-act="boxGive"][data-arg="p1:' + (mine?.p1[0] ?? 0) + '"]');
  await click(page, '[data-act="boxGive"][data-arg="p2:' + (mine?.p2[0] ?? 1) + '"]');
  await click(page, '[data-act="boxTake"]');
  await waitScreen(page, 'map');
  if (await page.locator('.sm-map.is-plan').count()) {
    await click(page, '[data-ts="mapGo"]');
    await c.wait(1000);
  }
  await click(page, '#rn-nodes .sn.is-reach .hit');
  await waitScreen(page, 'battle');
}

export default async function (page, c) {
  const home = new URL('/', page.url());
  home.searchParams.set('resume', '0');
  for (const [width, height, rinPid] of [[1280,720,'p1'], [1600,900,'p2']]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      localStorage.removeItem('ts_run_save_v1');
      localStorage.removeItem('ts_run_meta_v1');
      localStorage.setItem('ts.story', 'skip');
      sessionStorage.removeItem('ts.runLive');
    });
    await page.goto(home.href);
    await waitScreen(page, 'title');
    await click(page, '[data-ts="runMenu"][data-k="new"]');
    await waitScreen(page, 'mode');
    await click(page, '[data-act="mode"][data-arg="single"]');
    await waitScreen(page, 'select');
    const party = rinPid === 'p1' ? ['rin', 'gunner'] : ['lutia', 'rin'];
    for (const ch of party) {
      await click(page, '[data-ts="runChar"][data-ch="' + ch + '"]:not([data-off])');
    }
    const seat = page.locator('[data-ts="runSeat"][data-pid="' + rinPid + '"]');
    assert.equal(await seat.locator('.sl-id b').innerText(), '凛');
    for (const [img, w, h] of [
      [seat.locator('img'),256,256],
      [page.locator('[data-ts="runChar"][data-ch="rin"] img'),640,940],
    ]) {
      assert.deepEqual(await img.evaluate(async i => { await i.decode(); return [i.naturalWidth,i.naturalHeight]; }), [w,h]);
    }
    await c.shot('select_' + width + 'x' + height + '_' + rinPid);
    await click(page, '[data-act="startRun"]');
    await waitScreen(page, 'box');
    const saved = await page.evaluate(() => window.__run.state());
    assert.deepEqual(saved.chars, { p1: party[0], p2: party[1] });
    assert.deepEqual(saved.P[rinPid].deck.map(c => c.id).sort(), [...DECK].sort());
    assert.ok(saved.P[rinPid].relics.some(r => r.id === 'sealRing'));

    await page.reload();
    await waitScreen(page, 'title');
    await click(page, '[data-ts="runMenu"][data-k="cont"]');
    await waitScreen(page, 'box');
    const restored = await page.evaluate(() => window.__run.state());
    assert.equal(restored.seed, saved.seed);
    assert.deepEqual(restored.chars, saved.chars);
    assert.deepEqual(restored.P[rinPid].deck, saved.P[rinPid].deck);
    await clickFirstBattle(page, c);
    await page.locator('[data-skel="rin"][data-ref="' + rinPid + '"]').waitFor();
    await page.waitForFunction(() => window.__ts?.state()?.phase === 'player');
    await idle(page);
    if ((await vmOf(page)).local !== rinPid) {
      await page.keyboard.press('Tab');
      await page.waitForFunction(p => window.__ts.vm().local === p, rinPid);
    }
    const before = await state(page);
    const hand = before.players[rinPid].hand;
    const attack = hand.find(card => card.id === 'iceCleave');
    assert.ok(attack, '首战首手含凛的引爆牌 iceCleave');
    await expectC3(page.locator(cardSel(rinPid, attack.uid) + ' [data-style="c3"]'), 'iceCleave');
    await c.shot('hand_' + width + 'x' + height);
    const foe = before.enemies.find(e => e.alive);
    const eventStart = (await events(page)).length;
    await click(page, cardSel(rinPid, attack.uid));
    await page.waitForFunction(p => window.__ts.vm().prep[p], rinPid);
    await click(page, hitSel(foe.id));
    await idle(page);
    const after = await state(page);
    const dealt = (await events(page)).slice(eventStart).filter(e => e.type === 'damage' && e.target === foe.id);
    assert.ok(dealt.length && dealt.some(e => e.amount > 0), '点敌后生成伤害事件');
    assert.equal(foe.hp - after.enemies.find(e => e.id === foe.id).hp, dealt.reduce((v,e) => v+e.hpLoss,0));
    assert.ok(!after.players[rinPid].hand.some(c => c.uid === attack.uid));
    await checkErrors(page, '凛 ' + rinPid + ' 首战');
    c.log('PASS 凛选角、头像、十张起始牌、存档续玩、真实首战命中', { width,height,rinPid,party,card:attack.id,target:foe.id });
  }

  // 让正式选牌器停在凛的锻造步骤，再从界面检验升级比较与两席行囊。
  await page.goto(home.href);
  await waitScreen(page, 'title');
  await page.evaluate(() => {
    const { app, flow } = window.__run;
    const run = flow.newRun(31, { p1: 'rin', p2: 'gunner' }, 'single');
    run.steps = [];
    run.step = { t: 'pick', mode: 'upgrade', pid: 'p1', by: 'p1', title: '锻造', page: 0, optional: true };
    app.startRun(run);
  });
  await waitScreen(page, 'pick');
  await click(page, '.rn-pk-c:has([data-tipc="iceCleave"])');
  const cmp = page.locator('.rn-pk-two [data-style="c3"]');
  assert.equal(await cmp.count(), 2);
  await expectC3(cmp.nth(0), 'iceCleave');
  await expectC3(cmp.nth(1), 'iceCleave_up');
  await c.shot('forge');
  await click(page, '[data-ts="bagOpen"]');
  await click(page, '[data-ts="bagWho"][data-pid="p1"]');
  await expectC3(page.locator('.pv-bag-cards [data-tipc="strike"] [data-style="c3"]'), 'strike');
  await expectC3(page.locator('.pv-bag-cards [data-tipc="defend"] [data-style="c3"]'), 'defend');
  await click(page, '[data-ts="bagWho"][data-pid="p2"]');
  assert.ok(await page.locator('.pv-bag-cards [data-tipc="strike"] .ts-card-bgl[data-k]').count());
  assert.equal(await page.locator('.pv-bag-cards [data-style="c3"]').count(), 0);

  await page.goto(home.href);
  await waitScreen(page, 'title');
  await click(page, '[data-ts="runMenu"][data-k="codex"]');
  await click(page, '[data-ts="codexTab"][data-k="rin"]');
  await click(page, '[data-ts="codexCard"][data-id="iceCleave"]');
  const detail = page.locator('[data-ts="codexDetail"] [data-style="c3"]');
  await expectC3(detail.nth(0), 'iceCleave');
  await expectC3(detail.nth(1), 'iceCleave_up');
  await c.shot('codex_detail');
  await checkErrors(page, '凛 C v3 行囊、锻造与星录');
}
