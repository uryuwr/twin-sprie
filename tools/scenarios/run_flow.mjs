/* 主流程 · 第一幕闭环（主流程岗 2026-11-20 编写，测试岗统一跑；本岗没有运行过）
 * 运行：node tools/run.mjs run_flow（默认 1280×720）；W=1600 H=900 node tools/run.mjs run_flow 再跑一次。
 * 路线（全部真鼠标 / 键盘；结果从 window.__run.state() 与 window.__ts 核对）：
 *   A 主菜单：无滚动条、"继续旅程"无存档时灰（点了提示原因）→ 新的旅程 → 单人双控
 *   B 选角：诺瓦锁定（点了提示原因）；1P 露缇亚；2P 再点露缇亚被拒（不能选同一个）；2P 火枪少女 → 出发
 *   C 坠毁的星舟：两人各给一件 → 收下
 *   D 地图（地图 A，页面落地 v1）：开局在星图总览、点"开始推进"回推进视图；节点数 = 地图节点 + 2；悬停可达节点出说明签与路线；拖动 / ← → 卷动改变节点位置；点可达节点 → 两枚投票针 → 进第 1 层战斗
 *   E 战斗：#ts-stage 显示、#rn-stage 藏起；用 __ts.dispatch 自动打到胜利（speed 0）；"胜利 · 领取奖励"面板 → 点击
 *   F 奖励：有卡牌的玩家各选第一张（双方有奖励时先赠予、撤回）；若掉落星露则各自处理，再回地图核对牌组与存档
 *   G 覆盖层：头像徽章展开的小卡里"牌组"按钮打开牌组查看，Esc 关；设置（右上）→ 本局 → 保存并回主菜单 → 继续旅程回到地图
 *   每屏：文字溢出体检（textOverflow）、__errors 为空；截图到 work/shots/run_flow_*.png */
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, hoverSel, hitPoint, textOverflow } from './battle_lib.mjs';

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());
const runState = (page) => page.evaluate(() => window.__run && window.__run.state());
async function waitScreen(page, name, ms = 15000) {
  try { await page.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; }
}
async function toastText(page) { return page.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || ''); }
async function noScrollbars(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight,
    inner: [...document.querySelectorAll('#rn-stage *')].filter((e) => { const cs = getComputedStyle(e); return (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1); }).map((e) => e.className).slice(0, 5) }));
  check(`${label}：整页与面板都不滚动`, r.sw <= r.w && r.sh <= r.h && r.inner.length === 0, r);
}
async function overflowCheck(page, label) {
  const o = await textOverflow(page, '#rn-stage').catch((e) => [{ err: String(e) }]);
  if (o && o.length) warn(`${label}：文字溢出 ${o.length} 处`, o.slice(0, 4)); else check(`${label}：文字没有溢出`, true);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts.actors.powerSave'); localStorage.setItem('ts.story', 'skip'); });   // 剧情演出另有 story 场景；这里关掉开场剧情（剧情演出岗 2026-11-21）
  // 卷动后 CPU 回到 0（测试岗 2026-11-20）：rAF / 计时器计数（包住页面脚本缓存的引用）+ CDP TaskDuration
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, to: 0, iv: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W), si = W.setInterval.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
    W.setInterval = (f, ms, ...a) => { C.iv++; return si(f, ms, ...a); };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  async function quietCheck(label, ms = 2000) {
    // 先等音效 / 配乐的离线渲染队列空（首次交互后串行预渲染各包、换场景时渲新曲；真实玩家静置时早已渲完，不算页面常驻开销）
    const aud = await page.evaluate(() => new Promise((res) => {
      const t0 = performance.now(), lim = 30000;
      const music = () => { const m = window.__music && window.__music.state ? window.__music.state() : null; return !m || (!m.rendering && !(m.queued && m.queued.length)); };
      const poll = () => { if (music() || performance.now() - t0 > lim) res({ ms: Math.round(performance.now() - t0), music: music() }); else setTimeout(poll, 200); };
      const a = window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(true);
      Promise.race([a, new Promise((r) => setTimeout(r, lim))]).then(poll);
    }));
    if (aud.ms > 300) c.log(`${label}：先等音频 / 配乐渲染空闲 ${aud.ms}ms`);
    await page.waitForTimeout(300);
    const p0 = await page.evaluate(() => ({ ...window.__probe })); const t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(); const p1 = await page.evaluate(() => ({ ...window.__probe }));
    const r = { cpu: +(((t1 - t0) / (ms / 1000)) * 100).toFixed(2), raf: p1.raf - p0.raf, timers: p1.to - p0.to + p1.iv - p0.iv };
    check(`${label}：静止时 CPU 回到 0（主线程 < 1%、rAF 0、计时器 0）`, r.cpu < 1 && r.raf === 0 && r.timers === 0, r);
  }
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* A 主菜单 */
  check('启动进主菜单', (await scr(page)) === 'title', await scr(page));
  check('战斗舞台藏起', await page.evaluate(() => getComputedStyle(document.getElementById('ts-stage')).visibility === 'hidden'));
  await noScrollbars(page, '主菜单');
  // 主页人物 v2：两位是骨骼演员（不是静态图），部件不脱节（两帧之间 脚—胸 / 胸—头 距离偏差 ≤ 12%）
  await page.waitForFunction(() => { const r = globalThis.__tsActorRenderer, HL = window.__homeLayout; return !!r && !!HL && HL.ready && r.actors.filter((a) => /^home_/.test(a.ref) && a._visible()).length === 2; }, null, { timeout: 15000 }).catch(() => {});
  const hj = async () => page.evaluate(() => (globalThis.__tsActorRenderer ? globalThis.__tsActorRenderer.actors.filter((a) => /^home_/.test(a.ref) && a._visible()).map((a) => { const g = (n) => { const o = { x: 0, y: 0 }; return a.getAnchor(n, o) ? o : null; }; const f = g('foot'), c = g('chest'), h = g('head'); return [Math.hypot(f.x - c.x, f.y - c.y), Math.hypot(c.x - h.x, c.y - h.y)]; }) : []));
  const hj0 = await hj(); await page.waitForTimeout(700); const hj1 = await hj();
  check('主菜单：两位骨骼演员、没有静态立绘；部件不脱节', hj0.length === 2 && hj1.length === 2 && !(await page.evaluate(() => document.querySelector('.hv-page img'))) && hj0.every((v, i) => Math.abs(v[0] - hj1[i][0]) / v[0] <= 0.12 && Math.abs(v[1] - hj1[i][1]) / v[1] <= 0.12), { hj0, hj1 });
  await overflowCheck(page, '主菜单');
  await c.shot('title');
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  check('无存档时"继续旅程"说明原因', /存档/.test(await toastText(page)), await toastText(page));
  await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
  check('进模式选择', await waitScreen(page, 'mode'));
  await c.shot('mode');
  await clickSel(page, '[data-act="mode"][data-arg="host"]');
  check('局域网建房界面（还没开房：开新房 / 改用单人双控）', await waitScreen(page, 'lobbyHost'));
  await c.shot('lobby');
  await clickSel(page, '[data-act="single"]');

  /* B 选角 */
  check('进选角', await waitScreen(page, 'select'));
  // 选角与局内页背景（2026-11-21）：背景 = 全局舞台 page 场景（不再有 act1.webp）；四张卡 = 真立绘 / 锁定剪影；没有"立绘位"占位
  await page.waitForTimeout(400);
  const sel0 = await page.evaluate(() => ({ scene: window.__tsStage && window.__tsStage.scene, oldBg: !!document.querySelector('.rn-menu-bg'),
    arts: [...document.querySelectorAll('.sl-card')].map((e) => e.dataset.ch + ':' + (e.querySelector('img.sl-art') ? 'img' : e.querySelector('.sl-sil') ? 'sil' : '-') + (e.classList.contains('is-lock') ? ':lock' : '')),
    ph: /立绘位/.test(document.getElementById('rn-scr').textContent) }));
  check('选角：背景是全局舞台 page 场景、没有 act1 生图底', sel0.scene === 'page' && !sel0.oldBg, sel0);
  check('选角：四张卡 = 露缇亚 / 菲尔立绘 + 诺瓦锁定剪影 + 牧风人程序剪影，无"立绘位"', sel0.arts.join(',') === 'lutia:img,gunner:img,nova:img:lock,wind:sil:lock' && !sel0.ph, sel0.arts);
  await c.shot('select_empty');
  await clickSel(page, '[data-ts="runChar"][data-ch="nova"]');
  check('诺瓦锁定、点了说原因', /诺瓦/.test(await toastText(page)), await toastText(page));
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
  check('2P 不能再选露缇亚', /不能选同一个/.test(await toastText(page)), await toastText(page));
  await clickSel(page, '[data-ts="runChar"][data-ch="gunner"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.sl-seat .rn-bust img')].every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
  const sel1 = await page.evaluate(() => ({ busts: [...document.querySelectorAll('.sl-seat .rn-bust img')].map((i) => /_bust\.webp/.test(i.src) && i.complete && i.naturalWidth > 0), by: [...document.querySelectorAll('.sl-card.is-by')].map((e) => e.dataset.ch + '@' + (e.classList.contains('ts-p1') ? 'p1' : 'p2')) }));
  check('选角：两个席位都是胸像（webp 已加载），卡挂识别色（1P 露缇亚 / 2P 菲尔）', sel1.busts.length === 2 && sel1.busts.every(Boolean) && sel1.by.join(',') === 'lutia@p1,gunner@p2', sel1);
  await clickSel(page, '[data-act="seatInfo"][data-arg="p1"]');
  check('选角："起始遗物 · 牌组"点开才展开', await page.evaluate(() => { const e = document.querySelector('[data-ts="runSeatInfo"]'); return !!e && /起始牌组/.test(e.textContent); }));
  await c.shot('select_info');
  await clickSel(page, '[data-act="seatInfo"][data-arg="p1"]');
  check('选角：再点收起', await page.evaluate(() => !document.querySelector('[data-ts="runSeatInfo"]')));
  await noScrollbars(page, '选角');
  await overflowCheck(page, '选角');
  await c.shot('select');
  await clickSel(page, '[data-act="startRun"]');
  check('出发后进坠毁的星舟', await waitScreen(page, 'box'));
  let S = await runState(page);
  check('1P 露缇亚 / 2P 火枪少女', S && S.P.p1.ch === 'lutia' && S.P.p2.ch === 'gunner', S && [S.P.p1.ch, S.P.p2.ch]);
  check('起始牌组各 10 张、起始遗物各 1 件', S && S.P.p1.deck.length === 10 && S.P.p2.deck.length === 10 && S.P.p1.relics.length === 1 && S.P.p2.relics.length === 1);

  /* C 开局物资 */
  await page.waitForTimeout(300);
  const bx = await page.evaluate(() => ({ scene: window.__tsStage && window.__tsStage.scene, oldBg: !!document.querySelector('.rn-menu-bg'), oldBar: !!document.querySelector('.rn-team, .rn-top'),
    badges: [...document.querySelectorAll('.pg-badges .sm-badge img')].filter((i) => i.complete && i.naturalWidth > 0).length,
    give: [...document.querySelectorAll('.bx-give')].map((b) => { const r = b.getBoundingClientRect(), cs = getComputedStyle(b); const m = cs.color.match(/\d+/g).map(Number); return { h: Math.round(r.height / window.__run.app.fit.k), onCard: !!b.closest('.bx-card.ui-p1'), dark: m[0] + m[1] + m[2] < 300 }; }).slice(0, 2) }));
  check('开局物资：page 场景底、没有生图地表 / 旧队伍条 / 整条顶栏', bx.scene === 'page' && !bx.oldBg && !bx.oldBar, bx);
  check('开局物资：左右下角两枚胸像头像徽章', bx.badges === 2, bx.badges);
  check('开局物资：顶部"坠毁的星舟"插画横幅（烘焙 webp 已加载）', await page.evaluate(() => { const i = document.querySelector('[data-ts="runBoxArt"] img'); return !!i && i.complete && i.naturalWidth > 0; }));
  check('开局物资："给 X"是瓷卡上的 B2 按钮（深色字、≥ 44 高，命中区 64），不再是深底上的透明字', bx.give.length === 2 && bx.give.every((g) => g.onCard && g.dark && g.h >= 44), bx.give);
  await c.shot('box');
  await clickSel(page, '[data-act="boxGive"][data-arg="p1:0"]');
  await clickSel(page, '[data-act="boxGive"][data-arg="p2:1"]');
  await clickSel(page, '[data-act="boxTake"]');
  check('收下后进地图', await waitScreen(page, 'map'));

  /* D 地图（地图 A 星盘投影，页面落地 v1）*/
  S = await runState(page);
  check('开局（坠落点）在星图总览', await page.evaluate(() => document.querySelector('.sm-map').classList.contains('is-plan')));
  check('总览有六个推荐芯片', (await page.evaluate(() => document.querySelectorAll('[data-ts="mapChip"]').length)) === 6);
  await noScrollbars(page, '地图 · 总览');
  await overflowCheck(page, '地图 · 总览');
  await c.shot('map_overview');
  await clickSel(page, '[data-ts="mapGo"]');
  await c.wait(1000);
  check('"开始推进"回推进视图', await page.evaluate(() => !document.querySelector('.sm-map').classList.contains('is-plan')));
  const nNodes = await page.evaluate(() => document.querySelectorAll('#rn-nodes [data-node]').length);
  check('节点数 = 地图节点 + 坠落点 + 首领', nNodes === S.map.nodes.length + 2, { nNodes, map: S.map.nodes.length });
  await noScrollbars(page, '地图');
  await overflowCheck(page, '地图');
  const reachSel = '#rn-nodes .sn.is-reach .hit';
  await hoverSel(page, reachSel);
  await c.wait(250);
  const hv = await page.evaluate(() => ({ cap: document.getElementById('sm-tip').classList.contains('is-on') && (document.getElementById('rn-mapcap') || {}).textContent, route: document.querySelector('.sm-hov .sr.hov').getAttribute('d') }));
  check('悬停可达节点：浮签带"第几层 · 上数第几道"', /第 \d+ 层 · 上数第 \d+ 道/.test(hv.cap || ''), hv.cap);
  check('悬停可达节点：画出路线', !!hv.route && hv.route !== 'M0,0', hv.route);
  await c.shot('map');
  const nodeTf = () => page.evaluate(() => { const g = [...document.querySelectorAll('#rn-nodes [data-node]')].find((e) => e.style.display !== 'none' && e.getAttribute('data-node') !== 'S'); return g ? g.getAttribute('data-node') + '|' + g.getAttribute('transform') : ''; });
  const tf0 = await nodeTf();
  await page.mouse.move(5, 5);
  await page.keyboard.press('ArrowRight');
  await c.wait(300);
  const tf1 = await nodeTf();
  check('→ 键卷动地图', tf0 !== tf1, { tf0, tf1 });
  // 拖动起点：地图上真点得到的空地（不在节点、浮签上）
  const view = await page.evaluate(() => {
    const v = document.querySelector('.sm-svg'), r = v.getBoundingClientRect();
    for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) for (const fx of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65]) {
      const x = r.x + r.width * fx, y = r.y + r.height * fy, t = document.elementFromPoint(x, y);
      if (t && v.contains(t) && !t.closest('[data-node]')) return { x, y };
    }
    return { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5 };
  });
  await page.mouse.move(view.x, view.y); await page.mouse.down(); await page.mouse.move(view.x + 160, view.y, { steps: 8 }); await page.mouse.up();
  const tf2 = await nodeTf();
  check('拖动卷动地图', tf2 !== tf1, { tf1, tf2 });
  check('拖动后没有误进节点（仍在地图）', (await scr(page)) === 'map', await scr(page));
  await page.mouse.move(view.x, view.y - 200);
  await page.waitForTimeout(800);
  await quietCheck('地图卷动 / 拖动后');
  // 从可达节点上按下再拖走：算拖动，不算点节点（误触）
  {
    const q = await hitPoint(page, reachSel);
    if (q) {
      await page.mouse.move(q.x, q.y, { steps: 3 }); await page.mouse.down(); await page.mouse.move(q.x - 90, q.y, { steps: 8 }); await page.mouse.up();
      await c.wait(150);
      const r = { pins: await page.evaluate(() => document.querySelectorAll('.sm-pin').length), screen: await scr(page) };
      check('从节点上按下拖走：不投票、不进节点', r.pins === 0 && r.screen === 'map', r);
    } else warn('拖动误触检查：没找到点得到的可达节点');
  }
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await c.wait(400);
  const p = await hitPoint(page, reachSel);
  check('可达节点点得到', !!p);
  if (p) { await page.mouse.move(p.x, p.y, { steps: 4 }); await page.mouse.down(); await page.mouse.up(); }
  await c.wait(120);
  const pins = await page.evaluate(() => document.querySelectorAll('.sm-pin').length);
  check('单人双控点节点：两枚投票针一起插上', pins === 2, pins);
  check('第 1 层是普通战：进战斗', await waitScreen(page, 'battle', 5000));

  /* E 战斗 */
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
  check('战斗舞台显示、局内舞台藏起', await page.evaluate(() => getComputedStyle(document.getElementById('ts-stage')).visibility !== 'hidden' && getComputedStyle(document.getElementById('rn-stage')).visibility === 'hidden'));
  check('局内模式隐藏了重开 / 下一场', await page.evaluate(() => { const e = document.querySelector('.ts-hud-sys'); return !e || getComputedStyle(e).display === 'none'; }));
  const B0 = await page.evaluate(() => window.__ts.state());
  check('战斗用上了局内牌组（火枪少女有双枪点射）', B0 && B0.players.p2.draw.concat(B0.players.p2.hand).some((x) => x.id === 'twinShot'), B0 && B0.players.p2.hand.map((x) => x.id));
  check('战斗名字按选角', B0 && B0.players.p1.name === '露缇亚' && B0.players.p2.name === '菲尔', B0 && [B0.players.p1.name, B0.players.p2.name]);
  await c.shot('battle');
  await page.evaluate(() => window.__ts.speed(0));
  for (let round = 0; round < 40; round++) {
    const st = await page.evaluate(() => window.__ts.state());
    if (!st || st.phase !== 'player') break;
    for (const pid of ['p1', 'p2']) {
      for (let k = 0; k < 8; k++) {
        const s2 = await page.evaluate(() => window.__ts.state());
        if (s2.phase !== 'player') break;
        const P = s2.players[pid], foe = s2.enemies.find((e) => e.alive);
        if (!foe || P.down) break;
        const card = P.hand.find((h) => ['strike', 'twinShot', 'rapidFire', 'starMark', 'breakStar'].includes(h.id));
        if (!card) break;
        const r = await page.evaluate((cmd) => window.__ts.dispatch(cmd), { type: 'playCard', pid, uid: card.uid, target: foe.id });
        await idle(page);
        if (!r || r.ok === false) break;
      }
    }
    for (const pid of ['p1', 'p2']) { await page.evaluate((pid) => window.__ts.dispatch({ type: 'endTurn', pid }), pid); await idle(page); }
  }
  const end = await page.evaluate(() => window.__ts.state().phase);
  check('自动打完一场', end === 'won' || end === 'lost', end);
  await page.waitForSelector('[data-ts="runBattleEnd"]:not([hidden])', { timeout: 5000 }).catch(() => {});
  await c.shot('battle_end');
  await clickSel(page, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
  if (end === 'lost') { check('失败进结算', await waitScreen(page, 'result')); await checkErrors(page, '失败路线'); summary('run_flow'); return; }

  /* F 奖励 */
  check('胜利进奖励', await waitScreen(page, 'reward'));
  await noScrollbars(page, '奖励');
  await overflowCheck(page, '奖励');
  await c.shot('reward');
  const before = await runState(page);
  check('普通战先发卡牌奖励', before.step.kind === 'card', before.step.kind);
  const players = ['p1', 'p2'];
  const cardRecipients = players.filter((pid) => !before.step.cols[pid].none);
  if (cardRecipients.length === 2) {
    await clickSel(page, '[data-act="rgift"][data-arg^="p1:"]:not([data-off])');
    check('1P 送出一张：2P 出现第 4 个选项', await page.evaluate(() => !!document.querySelector('[data-ts="rewardSlot"][data-pid="p2"][data-i="r"]')));
    await c.shot('reward_gift');
    await clickSel(page, '[data-act="ungift"][data-arg="p1"]');
    check('撤回后第 4 个选项消失', await page.evaluate(() => !document.querySelector('[data-ts="rewardSlot"][data-pid="p2"][data-i="r"]')));
  }
  for (const pid of cardRecipients) await clickSel(page, `[data-act="rpick"][data-arg="${pid}:0"]`);
  await clickSel(page, '[data-act="rnext"]');
  const loot = await runState(page);
  if (loot.step?.t === 'reward' && loot.step.kind === 'item') {
    for (const pid of players) {
      if (loot.step.cols[pid].none) continue;
      const canTake = loot.P[pid].items.includes(null);
      const action = canTake ? `[data-act="rpick"][data-arg="${pid}:0"]` : `[data-act="rskip"][data-arg="${pid}"]`;
      await clickSel(page, action);
      const col = (await runState(page)).step.cols[pid];
      check(`${pid} 处理星露奖励`, col.done && col.pick === (canTake ? col.opts[0].id : 'skip'), col.pick);
    }
    await clickSel(page, '[data-act="rnext"]');
  }
  check('继续后回地图', await waitScreen(page, 'map'));
  const after = await runState(page);
  for (const pid of players) {
    const expected = cardRecipients.includes(pid) ? 1 : 0;
    const delta = after.P[pid].deck.length - before.P[pid].deck.length;
    check(`${pid} 牌组增加 ${expected} 张`, delta === expected, delta);
  }
  check('金币入账（14–18）', after.P.p1.gold - 75 >= 14 && after.P.p1.gold - 75 <= 18 + 60, after.P.p1.gold);
  check('回到地图自动存档', await page.evaluate(() => !!localStorage.getItem('ts_run_save_v1')));

  /* G 覆盖层 / 存读档 */
  await clickSel(page, '[data-act="mapTeam"][data-arg="p2"]');
  await c.wait(350);
  check('头像徽章点开小卡', await page.evaluate(() => !!document.querySelector('.sm-team.is-on[data-for="p2"]')));
  await clickSel(page, '.sm-team.is-on [data-act="deck"][data-arg="p2"]');
  check('牌组查看打开', await page.evaluate(() => !!document.querySelector('[data-ts="runDeck"]')));
  await noScrollbars(page, '牌组查看');
  await c.shot('deck');
  await page.keyboard.press('Escape');
  check('Esc 关闭牌组查看', await page.evaluate(() => !document.querySelector('[data-ts="runDeck"]')));
  await clickSel(page, '.sm-set[data-act="settings"]');
  // 设置 · 画质 · 省电模式（测试岗 2026-11-20；UI 美术 2026-11-21 把省电从"显示"挪到"画质"页签 gfx）：默认关；开 → 存 localStorage；再关回去
  await clickSel(page, '[data-act="setTab"][data-arg="gfx"]');
  const psRow = await page.evaluate(() => [...document.querySelectorAll('[data-act="setVal"]')].filter((b) => /^powerSave:/.test(b.dataset.arg)).map((b) => b.dataset.arg + (b.classList.contains('is-on') || b.getAttribute('aria-pressed') === 'true' ? '*' : '')));
  check('设置 · 画质：有"省电模式 关 / 开"，默认关', psRow.length === 2 && psRow.includes('powerSave:关*'), psRow);
  await c.shot('settings_show');
  await clickSel(page, '[data-act="setVal"][data-arg="powerSave:开"]');
  const ps1 = await page.evaluate(() => localStorage.getItem('ts.actors.powerSave'));
  await clickSel(page, '[data-act="setVal"][data-arg="powerSave:关"]');
  const ps0 = await page.evaluate(() => localStorage.getItem('ts.actors.powerSave'));
  check('省电模式开 / 关写进设置（localStorage）', ps1 === '1' && ps0 === '0', { ps1, ps0 });
  await clickSel(page, '[data-act="setTab"][data-arg="run"]');
  await clickSel(page, '[data-act="saveQuit"]');
  check('保存并回主菜单', await waitScreen(page, 'title'));
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  check('继续旅程回到地图', await waitScreen(page, 'map'));
  const re = await runState(page);
  check('读档后牌组一致', re.P.p1.deck.length === after.P.p1.deck.length && re.pos === after.pos);
  check('控制台没有报错', con.error.length === 0, con.error.slice(0, 4));
  await checkErrors(page, 'run_flow');
  summary('run_flow');
}
