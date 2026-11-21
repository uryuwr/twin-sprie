/* 局外成长（归途星图）/ 进阶 / 配乐 浏览器场景（局外成长岗 2026-11-21）。
 * 运行：node tools/run.mjs meta_ascension（1280×720）；W=1600 H=900 node tools/run.mjs meta_ascension。约 1–2 分钟、一个浏览器。
 *   A 新玩家：主菜单 → 归途星图：四个页签（解锁 / 归途 / 进阶 / 外观）一屏放下、无滚动条、文字不溢出；解锁页 10 行、首档标"下一档"；进阶页"首次通关后开放"
 *   B 选角页：没开放进阶 → 没有进阶条
 *   C 结算：造一局"走完最后一幕"的通关（__run.flow.finishRun）→ 结算「账」有"通关 +20"、新解锁 / 开放进阶 1 的一行；局外存档 ascMax = 1
 *   D 再开局：选角页出现进阶条（普通难度）→ 真鼠标点 → 进阶 1；到顶时右箭头 data-off；出发 → run.asc = 1，地图顶栏写"进阶 1"
 *   E 进阶 13 的战斗：伏星位只剩 1 个（state.rules.trapSlots = 1，可见伏星位每人 1 个）、第一幕没有诅咒（第二幕着陆才给）、敌人状态带 ovr 字段
 *   F 外观：解锁配色后点"渊冰霜蓝"→ 根元素 data-ts-dial = frost
 *   G 配乐：首次交互后主菜单放 menu、地图放 map1、战斗放 battle；停在地图 2 秒主线程 < 1%（循环在音频线程上）；设置页有"音乐"滑条 */
import { check, warn, watchConsole, checkErrors, clickSel, textOverflow } from './battle_lib.mjs';

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
async function waitScreen(page, name, ms = 15000) { try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; } }
async function noScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight,
    inner: [...document.querySelectorAll('#rn-stage *')].filter((e) => { const cs = getComputedStyle(e); return (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1); }).map((e) => e.className).slice(0, 5) }));
  check(`${label}：整页与面板都不滚动`, r.sw <= r.w && r.sh <= r.h && r.inner.length === 0, r);
}
async function overflow(page, label) {
  const o = await textOverflow(page, '#rn-stage').catch((e) => [{ err: String(e) }]);
  if (o && o.length) warn(`${label}：文字溢出 ${o.length} 处`, o.slice(0, 4)); else check(`${label}：文字没有溢出`, true);
}
/** 面板内容不超出面板（归途星图右侧页签）。 */
async function inPanel(page, label) {
  const r = await page.evaluate(() => { const p = document.querySelector('.mt-panel'), b = p && p.getBoundingClientRect(); if (!b) return { ok: false };
    const out = [...p.querySelectorAll('*')].filter((e) => { const x = e.getBoundingClientRect(); return x.width && (x.bottom > b.bottom + 1 || x.right > b.right + 1); }).map((e) => e.className).slice(0, 4);
    const stage = document.getElementById('rn-stage').getBoundingClientRect(); return { ok: !out.length && b.bottom <= stage.bottom + 1, out, bottom: Math.round(b.bottom), stage: Math.round(stage.bottom) }; });
  check(`${label}：页签内容都在面板里、面板在舞台里`, r.ok, r);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts_run_meta_v1', 'ts.actors.powerSave']) localStorage.removeItem(k); localStorage.setItem('ts.story', 'skip'); localStorage.setItem('ts.tutor', 'off'); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* A 新玩家的归途星图 */
  check('启动进主菜单', (await scr(page)) === 'title');
  await clickSel(page, '[data-ts="runMenu"][data-k="frag"]');
  check('进归途星图', await waitScreen(page, 'meta'));
  await page.waitForTimeout(300);
  const a0 = await page.evaluate(() => ({ pts: document.querySelector('[data-ts="runMeta"] b').textContent, rows: document.querySelectorAll('[data-ts="metaUnlock"]').length, next: document.querySelectorAll('.mt-urow.is-next').length, segs: [...document.querySelectorAll('.mt-seg text')].map((t) => t.textContent) }));
  check('新玩家：0 点、解锁表 10 行、第一档标"下一档"、四段都是？', a0.pts === '0' && a0.rows === 10 && a0.next === 1 && a0.segs.every((t) => t === '？'), a0);
  for (const [tab, name] of [['unl', '解锁'], ['seg', '归途'], ['asc', '进阶'], ['cos', '外观']]) {
    await clickSel(page, `[data-act="metaTab"][data-arg="${tab}"]`);
    await page.waitForTimeout(200);
    await noScroll(page, `归途星图 · ${name}`);
    await overflow(page, `归途星图 · ${name}`);
    await inPanel(page, `归途星图 · ${name}`);
    await c.shot('meta_' + tab);
  }
  await clickSel(page, '[data-act="metaTab"][data-arg="asc"]');
  const asc0 = await page.evaluate(() => ({ rows: document.querySelectorAll('.mt-arow').length, open: document.querySelectorAll('.mt-arow.is-open').length, head: (document.querySelector('.mt-ahead') || {}).textContent }));
  check('进阶页：13 级、一级都没开放', asc0.rows === 13 && asc0.open === 0 && /首次通关/.test(asc0.head), asc0);
  await clickSel(page, '[data-act="metaTab"][data-arg="cos"]');
  await clickSel(page, '[data-act="cosDial"][data-arg="frost"]');
  check('外观：没解锁的配色点了说原因（星图点 270）', await page.evaluate(() => /270/.test((document.getElementById('rn-toast') || {}).textContent || '')));
  await checkErrors(page, '归途星图');

  /* B 选角页：没开放进阶 → 没有进阶条 */
  await page.evaluate(() => window.__run.app.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }));
  check('进选角', await waitScreen(page, 'select'));
  check('没开放进阶：选角页没有进阶条', await page.evaluate(() => !document.querySelector('[data-ts="ascPick"]')));

  /* C 结算：造一局通关 → 开放进阶 1 */
  const res = await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    for (let a = 1; a < (window.__maxAct || 9); a++) { if (!flow.hasNextAct(run)) break; flow.nextAct(run); run.steps = []; run.step = null; }
    run.st.elites = 3; run.path = ['S', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k']; run.floor = 11;
    A.startRun(run);
    flow.finishRun(run, true);
    A.render();
    const m = flow.loadMeta();
    return { screen: A.screenName(), allClear: run.result.allClear, pts: run.result.pts, ascMax: m.ascMax, segs: m.segs, news: (document.querySelector('[data-ts="runNews"]') || {}).textContent || '', acc: (document.querySelector('[data-ts="runAccount"]') || {}).textContent || '' };
  });
  check('通关结算：进结算页、allClear、局外 ascMax = 1、点亮的段 = 幕数', res.screen === 'result' && res.allClear && res.ascMax === 1 && res.segs >= 2, res);
  check('结算「账」：有"通关 +20"、新解锁一行写明"开放进阶 1"', /通关/.test(res.acc) && /\+20/.test(res.acc) && /开放进阶 1/.test(res.news) && /点亮/.test(res.news), res);
  await noScroll(page, '结算（通关）');
  await overflow(page, '结算（通关）');
  await c.shot('result_clear');
  await checkErrors(page, '结算');

  /* D 再开局：选角页进阶条 */
  await page.evaluate(() => window.__run.app.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }));
  check('再进选角', await waitScreen(page, 'select'));
  await page.waitForTimeout(300);
  const d0 = await page.evaluate(() => { const e = document.querySelector('[data-ts="ascPick"]'); return e ? { asc: e.dataset.asc, text: e.textContent, upOff: e.querySelector('[data-act="ascUp"]').hasAttribute('data-off'), dnOff: e.querySelector('[data-act="ascDown"]').hasAttribute('data-off') } : null; });
  check('选角页出现进阶条：普通难度、只能往上调', d0 && d0.asc === '0' && /普通难度/.test(d0.text) && !d0.upOff && d0.dnOff, d0);
  await clickSel(page, '[data-ts="ascPick"] [data-act="ascUp"]');
  await page.waitForTimeout(200);
  const d1 = await page.evaluate(() => { const e = document.querySelector('[data-ts="ascPick"]'); return { asc: e.dataset.asc, text: e.textContent, upOff: e.querySelector('[data-act="ascUp"]').hasAttribute('data-off') }; });
  check('真鼠标点右箭头 → 进阶 1（精英更多）、已到最高 → 右箭头 data-off', d1.asc === '1' && /进阶 1/.test(d1.text) && /精英更多/.test(d1.text) && d1.upOff, d1);
  await noScroll(page, '选角（进阶条）');
  await overflow(page, '选角（进阶条）');
  await c.shot('select_asc');
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]');
  await clickSel(page, '.sl-go');
  await page.waitForFunction(() => window.__run.state() && window.__run.state().asc != null, null, { timeout: 10000 }).catch(() => {});
  const run1 = await page.evaluate(() => { const s = window.__run.state(); return s ? { asc: s.asc, unl: s.unl && s.unl.lockCards.length, screen: window.__run.screen() } : null; });
  check('出发：本局进阶 1、带着这一局的解锁清单', run1 && run1.asc === 1 && typeof run1.unl === 'number', run1);
  // 过开局物资到地图，看顶栏
  await page.evaluate(() => { const A = window.__run.app, run = A.run; run.steps = []; window.__run.flow.toMap(run); A.render(); });
  await waitScreen(page, 'map');
  await page.waitForTimeout(400);
  check('地图顶栏写"进阶 1"', await page.evaluate(() => /进阶 1/.test((document.querySelector('.sm-top') || {}).textContent || '')));
  await c.shot('map_asc1');

  /* G 配乐：菜单 → 地图（首次交互已经发生过：上面全是真鼠标） */
  const mu = await page.waitForFunction(() => window.__music && window.__music.state().cur === 'map1', null, { timeout: 30000 }).then(() => true).catch(() => false);
  // 渲染排期（2026-11-21 改）：空闲期预渲染开始 / 首次交互时排 主菜单 + 本幕地图 + 胜负短乐句（排在音效包之后，可能还没渲完）；
  // 进地图（静止画面）不开新渲染，战斗曲在进战斗的跃迁里渲。等首批渲完再看
  await page.waitForFunction(() => { const s = window.__music && window.__music.state(); return !!(s && !s.rendering && !s.queued.length); }, null, { timeout: 30000 }).catch(() => {});
  const ms = await page.evaluate(() => window.__music ? window.__music.state() : null);
  check('配乐：地图放第一幕地图曲（预渲染循环）', mu, ms);
  check('配乐：首批渲染（主菜单 / 地图 / 胜负）做完后队列空，地图没有预取战斗曲', ms && !ms.rendering && !ms.queued.length && ['menu', 'map1', 'win', 'lose'].every((k) => ms.ready.includes(k)) && !ms.cached.includes('battle'), ms);
  const st = await page.evaluate(() => window.__music ? window.__music.stats() : []);
  check('配乐：已渲染的曲目都不削波、不静音、循环接缝（误差比 ≤ 1 或台阶 ≤ −60 dBFS）', st.length > 0 && st.every((x) => x.peakDb < -1 && !x.silent && (x.seam <= 1 || x.stepDb <= -60 || /win|lose/.test(x.id))), st.map((x) => [x.id, x.layer, x.peakDb, x.seam, x.stepDb]));
  await page.waitForTimeout(1500);
  const t0 = await td(); await page.waitForTimeout(2000); const t1 = await td();
  const cpu = ((t1 - t0) / 2) * 100;
  check('配乐：地图静止 2 秒主线程 < 1%（循环在音频线程上）', cpu < 1, +cpu.toFixed(2));
  // 设置 → 声音：音乐滑条
  await clickSel(page, '[data-act="settings"]');
  await page.waitForTimeout(300);
  const tabSound = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-act="setTab"]')].find((e) => /声音/.test(e.textContent)); if (b) b.click(); return !!b; });
  await page.waitForTimeout(300);
  check('设置 · 声音：有"音乐"滑条（音量键 music）', tabSound && await page.evaluate(() => !!document.querySelector('[data-aset="music"]')), tabSound);
  await c.shot('settings_sound');
  await page.keyboard.press('Escape');
  await checkErrors(page, '地图');

  /* E 进阶 13 的战斗 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(13, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: 13 });
    run.steps = []; run.step = { t: 'battle', kind: 'fight', enc: 'H1', tag: '' }; run.battlesDone = 4;
    A.startRun(run);
  });
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().enemies.length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const b = await page.evaluate(() => { const S = window.__ts.state(); return { trapSlots: S.rules.trapSlots, revive: S.rules.reviveCost, asc: S.rules.asc, ovrKey: S.enemies.every((e) => 'ovr' in e), curse: ['p1', 'p2'].map((p) => [...S.players[p].hand, ...S.players[p].draw, ...S.players[p].discard].filter((c) => c.id === 'curse1').length), traps: ['p1', 'p2'].map((p) => S.players[p].traps.length), visibleTraps: document.querySelectorAll('[data-ts="trap"]:not([hidden])').length }; });
  check('进阶 13 战斗：伏星位 1、唤醒 3 能量、横扫 / 凝视规则在、敌人带 ovr', b.trapSlots === 1 && b.revive === 3 && b.asc && b.asc.sweep && b.ovrKey && b.traps.join() === '1,1', b);
  check('进阶 13 战斗（第一幕）：牌组里没有星蚀低语（第二幕着陆时才给）', b.curse[0] + b.curse[1] === 0, b.curse);
  check('进阶 13 战斗：可见的伏星位每人 1 个（共 2 个）', b.visibleTraps === 2, b.visibleTraps);
  const mb = await page.waitForFunction(() => window.__music && window.__music.state().cur === 'battle', null, { timeout: 30000 }).then(() => true).catch(() => false);
  check('配乐：普通战斗放战斗曲', mb, await page.evaluate(() => window.__music && window.__music.state()));
  await c.shot('battle_asc13');
  await checkErrors(page, '进阶 13 战斗');

  /* F 外观：解锁配色后生效 */
  await page.evaluate(() => { const f = window.__run.flow, m = f.loadMeta(); m.pts = 300; f.saveMeta(m); });
  await page.reload();   // 刚才停在战斗里：整页刷新回主菜单再进归途星图（战斗舞台不会挡住菜单）
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.evaluate(() => window.__run.app.go('meta'));
  await waitScreen(page, 'meta');
  await clickSel(page, '[data-act="metaTab"][data-arg="cos"]');
  await clickSel(page, '[data-act="cosDial"][data-arg="frost"]');
  await page.waitForTimeout(200);
  check('外观：解锁后点"渊冰霜蓝"→ 根元素 data-ts-dial = frost', await page.evaluate(() => document.documentElement.dataset.tsDial === 'frost'));
  await c.shot('meta_cos_frost');
  await clickSel(page, '[data-act="cosDial"][data-arg="porcelain"]');
  await checkErrors(page, '外观');
  if (con.error.length) warn('控制台错误', con.error.slice(0, 5));
}
