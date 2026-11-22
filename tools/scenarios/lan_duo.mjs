/* 局域网联机 · 双端浏览器场景（联机岗 2026-11-21）
 * 运行：node tools/run.mjs lan_duo（一个浏览器、两个 context：run.mjs 的页面当主机，场景里再开一个 context 当客户端；不另起浏览器）
 *       LAN_PROD=1 node tools/run.mjs lan_duo：生产路线（现场构建 + tools/lan_server.mjs 提供页面与中继，两端都开它）
 * 路线（两端都用真鼠标点界面；战斗里的出牌用 __ts.dispatch，由 node 侧用同一份 core 算贪心指令）：
 *   A 主机：主菜单 → 新的旅程 → 局域网 · 建房 → 开新房间 → 拿到房间码
 *   B 客户端：打开 /?join=房间码 → 自动入座 → 进局域网选角；主机看到 2P 已加入 → 进入选角色
 *   C 选角：主机选露缇亚；客户端也点露缇亚被拒（不能选同一个）→ 选菲尔；客户端的"出发"挂 data-off；主机出发 → 两端同时进开局物资
 *   D 物资：主机页上 2P 的按钮挂 data-off；两人各给自己一件 → 主机先点"收下"→ 主机先到地图（每人自己的当前步骤）、客户端还在物资页且等待条不盖"收下"（四种窗口 + 文字折行）→ 客户端点"收下"→ 两端在地图
 *   E 地图投票：两端点"开始推进"；主机点一个可达节点 → 客户端看到主机的投票针 → 客户端点同一个 → 一起进战斗
 *   F 战斗：两端 vm.mode = lan、本机座位 p1 / p2；客户端看不到主机的手牌（只有张数）；主机选中一张牌 → 客户端看到"预备中"；
 *           两人同时出牌（Promise.all 两端各发一条）、各自结束回合 → 敌人行动；每轮两端战斗校验和一致；打到分出胜负
 *   G 胜利 → 两端各点"领取奖励"→ 奖励（卡牌之后若还掉了星露等，两端各领自己那栏、到最后一步再测下面这套；必掉星露：node tools/run.mjs lan_duo runseed=5）：主机把一个选项送给 2P → 客户端看到第 4 个选项并选它 → 主机点继续 → 主机先到地图并投票（不出发、奖励还没入组）→ 客户端点继续 → 2P 牌组多了那张；两端在地图、客户端看到主机先投的针
 *   H 营地并行（零碎交互岗 2026-11-21）：主机直接造一个营地并下发快照 → 两人都选锻星 → 主机先点"结算"（等待条不盖"结算"，四种窗口 + 文字折行）→ 客户端点"结算"→ 两端同时进各自的选牌页
 *     → 客户端先挑完回地图、先投票（不出发）→ 主机挑完回地图
 *   J 回到主页（防 SL v1 · 2026-11-21，第二场战斗里）：客户端点 设置 → 回到主页 → 客户端回主菜单、退出房间，主机出"搭档断线了"→ 客户端 ?join 回来、回到同一场
 *     → 主机点 回到主页 → 双方回主菜单（客户端提示"主机回到了主页"）、防误触解除 → 主机 新的旅程 → 局域网 · 建房 → 继续上一局局域网存档 → 两端回到同一场、同一刻
 *   I 重打本局（防 SL v1，玩法系统 2026-11-21）：主机 设置 → 本局 → 重打本局 → 二次确认 → 客户端弹"想重打本局"确认、主机显示"等确认 + 撤回"
 *     → 客户端同意 → 两端回到第一幕开头（同一张星图、同一批物资，局内校验和 = 开局时）→ 收下物资 → 点同一个节点 → 一起进战斗（"第二场"检查照旧）
 *   A+ 建房二维码（玩法系统兼联机岗 2026-11-21）：二维码画的就是加入地址（DOM 里的 path = node 侧 qr.js 同一段文字的输出），不压面板里的行；客户端用二维码里的 ?join= 打开 = 扫码直达
 *   D+ 首局第 0 层：每人面前 2 件、分两组（1P 0/2 · 2P 1/3），不会撞车、优先星不出现
 *   H2 共享柜台"意向 + 优先星"：两人先后点同一件 → 两端都看到"两人都想买 · 优先星在 X"→ 没星的买被拒（提示条说清）→ 有星的买下 → 优先星交给对方并常驻头像；
 *      客户端离店先到地图 → 主机"送给搭档"→ 客户端在地图上弹"收下 / 婉拒"（写明已离店）→ 收下入组；两端校验和一致
 *   每段查两端 __errors、对账失败次数 = 0；截图到 work/shots/lan_duo_*.png */
import * as core from '../../src/core/index.js';
import { check, warn, summary, checkErrors, clickSel, hoverSel, hitPoint } from './battle_lib.mjs';
import { qrSVG } from '../../src/net/qr.js';
import { finishRewardsDuo } from './reward_lib.mjs';

const scr = (p) => p.evaluate(() => window.__run && window.__run.screen());
async function waitScreen(p, name, ms = 15000) {
  try { await p.waitForFunction((n) => window.__run && window.__run.screen() === n, name, { timeout: ms }); return true; } catch (e) { return false; }
}
const toastText = (p) => p.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || '');
const net = (p) => p.evaluate(() => window.__run.net());
async function waitFn(p, fn, arg, ms = 10000) { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { return false; } }
const barText = (p) => p.evaluate(() => { const e = document.querySelector('[data-ts="netBar"]'); return e && e.classList.contains('is-on') ? e.textContent : ''; });

/** 联机等待条不盖页面按钮（sel）：四种窗口（含窄屏 / 低高度）逐个量；再把等待条的字换成很长的一句（强制折行）再量一次。
 *  判据：等待条矩形与按钮矩形不相交；按钮中心、左下、右下三个点 elementFromPoint 都落在按钮里（等待条按钮的 64 命中区也不能压到）；
 *  折行时等待条最多两行（设计高度 ≤ 58），顶边仍在按钮下面。 */
async function barClear(p, sel, label, W, H) {
  const sizes = [[W, H], [1000, 760], [1280, 600], [860, 900]];
  const measure = () => p.evaluate((s) => {
    const b = document.querySelector('[data-ts="netBar"]'), t = document.querySelector(s);
    if (!b || !t || !b.classList.contains('is-on')) return { on: false };
    const rb = b.getBoundingClientRect(), rt = t.getBoundingClientRect();
    const inT = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === t || t.contains(h)); };
    const k = (window.__run.app.fit || {}).k || 1;
    return {
      on: true, overlap: !(rb.bottom <= rt.top || rb.top >= rt.bottom || rb.right <= rt.left || rb.left >= rt.right),
      hits: [inT(rt.left + rt.width / 2, rt.top + rt.height / 2), inT(rt.left + 6, rt.bottom - 3), inT(rt.right - 6, rt.bottom - 3)],
      barH: Math.round(rb.height / k), gap: Math.round((rb.top - rt.bottom) / k),
    };
  }, sel);
  for (const [w, h] of sizes) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(200);
    const r = await measure();
    check(`${label}：等待条不盖按钮（${w}×${h}）`, r.on && !r.overlap && r.hits.every(Boolean), r);
  }
  // 文字折行：换成三行都放不下的一句（之后恢复原样）
  const old = await p.evaluate(() => { const b = document.querySelector('[data-ts="netBar"]'); const s = b && b.querySelector('.net-say'); if (!s) return null; const o = s.innerHTML; s.textContent = '这是一句故意写得非常非常长的等待提示，'.repeat(8); return o; });
  for (const [w, h] of [[W, H], [860, 900]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(200);
    const r = await measure();
    check(`${label}：等待条文字折行也最多两行、不盖按钮（${w}×${h}）`, r.on && !r.overlap && r.hits.every(Boolean) && r.barH <= 58, r);
  }
  if (old != null) await p.evaluate((o) => { const s = document.querySelector('[data-ts="netBar"] .net-say'); if (s) s.innerHTML = o; }, old);
  await p.setViewportSize({ width: W, height: H });
  await p.waitForTimeout(150);
}
/** 地图上点一个节点（先回推进视图；节点按 data-node 取，没给就取第一个可达的）。返回点到的节点 id。 */
async function voteNode(p, node, c) {
  if (await p.evaluate(() => !!document.querySelector('.sm-map') && document.querySelector('.sm-map').classList.contains('is-plan'))) await clickSel(p, '[data-ts="mapGo"]');
  await c.wait(900);
  const k = node || (await p.evaluate(() => { const e = document.querySelector('#rn-nodes .sn.is-reach[data-node]'); return e ? e.getAttribute('data-node') : null; }));
  if (!k) return null;
  const pt = await hitPoint(p, `#rn-nodes [data-node="${k}"] .hit`);
  if (!pt) return null;
  await p.mouse.move(pt.x, pt.y, { steps: 4 }); await p.mouse.down(); await p.mouse.up();
  return k;
}

/** 贪心出牌（与 tools/net/test_net.mjs 同一套）：能打就打，打不了就准备；星魂用星魂之助；待弃先弃。 */
function bot(S, pid) {
  const P = S.players[pid], sel = core.selectors;
  if (S.phase !== 'player' || P.ready) return null;
  if (P.pickDiscard > 0 && P.hand.length) return { type: 'discard', pid, uid: P.hand[0].uid };
  if (P.down) { const c = { type: 'soulAid', pid, kind: 'guard' }; return !P.soulAidUsed && sel.check(S, c).ok ? c : { type: 'endTurn', pid }; }
  const mate = S.players[pid === 'p1' ? 'p2' : 'p1'];
  if (mate.down) { const c = { type: 'revive', pid }; if (sel.check(S, c).ok) return c; }
  for (const inst of P.hand) {
    const tg = sel.cardTargets(S, pid, inst.uid);
    let c;
    if (tg.kind === 'trapOwner') { if (!tg.refs.length) continue; c = { type: 'setTrap', pid, uid: inst.uid, owner: tg.refs[tg.refs.length - 1] }; }
    else if (tg.kind === 'enemy' || tg.kind === 'player') { if (!tg.refs.length) continue; c = { type: 'playCard', pid, uid: inst.uid, target: tg.refs[0] }; }
    else c = { type: 'playCard', pid, uid: inst.uid, target: null };
    if (sel.check(S, c).ok) return c;
  }
  return { type: 'endTurn', pid };
}

export default async function (page, c) {
  const W = Number(process.env.W || 1280), H = Number(process.env.H || 720);
  let base = new URL(page.url()).origin + '/', srv = null;
  if (process.env.LAN_PROD === '1') {
    // 生产路线：现场构建到 work/tmp/dist_lan，起 tools/lan_server.mjs（静态页面 + 中继）在随机端口，两端都开它（不走开发服务器）
    const { execSync, spawn } = await import('node:child_process');
    execSync('npx vite build --outDir work/tmp/dist_lan --emptyOutDir', { stdio: 'ignore', env: Object.assign({}, process.env, { NODE_ENV: 'production' }) });
    const port = 6400 + Math.floor(Math.random() * 400);
    srv = spawn(process.execPath, ['tools/lan_server.mjs', '--port', String(port), '--static', 'work/tmp/dist_lan', '--host', '127.0.0.1'], { stdio: 'ignore' });
    base = `http://127.0.0.1:${port}/`;
    for (let i = 0; i < 50; i++) { try { const r = await fetch(base + 'lan-info'); if (r.ok) break; } catch (e) { /* 还没起来 */ } await c.wait(100); }
    await page.goto(base);
    check('生产：lan_server 提供页面与 /lan-info', !!(await (await fetch(base + 'lan-info')).json()).port);
  }
  await page.evaluate(() => { for (const k of ['ts_run_save_v1', 'ts_run_save_lan_v1', 'ts_run_save_lan_copy_v1', 'ts_lan_recent_v1']) localStorage.removeItem(k); localStorage.setItem('ts.story', 'skip'); });   // 剧情另有 story 场景：两端都跳过（跳过档也走 storyDone 屏障，剧情演出岗 2026-11-21）
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  // 客户端：同一个浏览器里的第二个 context（独立的存储、独立的连接）；HMR 屏蔽、/lan-ws 放行，与 run.mjs 同口径
  const ctxB = await page.context().browser().newContext({ viewport: { width: W, height: H } });
  await ctxB.addInitScript(() => { try { localStorage.setItem('ts.story', 'skip'); } catch (e) { /* */ } });
  const pb = await ctxB.newPage();
  const logsB = [];
  pb.on('pageerror', (e) => logsB.push('[pageerror] ' + String(e && e.message || e)));
  pb.on('console', (m) => { if (m.type() === 'error') logsB.push('[error] ' + m.text().slice(0, 300)); });
  await pb.routeWebSocket(/./, (ws) => { if (ws.url().includes('/lan-ws')) ws.connectToServer(); });
  const shotB = async (name) => { const f = `work/shots/lan_duo_${name}.png`; await pb.screenshot({ path: f }); console.log('shot', f); };

  try {
    /* A 主机建房 + B 客户端加入（两端版本不一致就整套重来一次：并行岗位正在改规则核心时，两页加载到的数据表可能不同——这正是版本校验该拦的，坑 #88 同类） */
    let code = '', joined = false;
    for (let attempt = 1; attempt <= 3 && !joined; attempt++) {
      if (attempt > 1) { warn(`第 ${attempt} 次建房：上一次两端版本不一致（并行岗位在改规则数据），两页都重新加载`); await page.reload(); await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 }); }
      check('主机：启动进主菜单', (await scr(page)) === 'title');
      await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
      check('主机：进模式选择', await waitScreen(page, 'mode'));
      await clickSel(page, '[data-act="mode"][data-arg="host"]');
      check('主机：进局域网建房', await waitScreen(page, 'lobbyHost'));
      await clickSel(page, '[data-act="lanOpen"]');
      const gotCode = await waitFn(page, () => /^[2-9A-HJ-NP-Z]{4}$/.test((document.querySelector('[data-ts="lanCode"]') || {}).textContent || ''));
      code = await page.evaluate(() => (document.querySelector('[data-ts="lanCode"]') || {}).textContent || '');
      check('主机：拿到 4 位房间码', gotCode, code);
      const capHost = await page.evaluate(() => { const e = document.querySelector('[data-ts="netCap"]'); return e && e.classList.contains('is-on') ? e.textContent : ''; });
      check('主机：顶部联机胶囊显示房间码', capHost.includes(code), capHost);
      await waitFn(page, () => !!document.querySelector('[data-ts="lanUrl"]'), null, 4000);
      if (attempt === 1) await c.shot('host_lobby');
      // 建房二维码：纯程序生成（src/net/qr.js）；画的就是"搭档打开"那一行地址；不压面板里的各行
      const qr = await page.evaluate(() => {
        const fg = document.querySelector('[data-ts="lanQr"]'), u = document.querySelector('[data-ts="lanUrl"]'), L = document.querySelector('[data-ts="runLobby"]');
        if (!fg || !L) return null;
        const svg = fg.querySelector('svg'), r = svg.getBoundingClientRect(), pl = L.getBoundingClientRect();
        const rows = [...L.querySelectorAll('.rn-kv, .rn-seat, .rn-row')].map((e) => e.getBoundingClientRect());
        const hit = rows.filter((x) => !(x.right <= r.left || x.left >= r.right || x.bottom <= r.top || x.top >= r.bottom)).length;
        return { url: fg.dataset.url, shown: u ? u.textContent : '', d: svg.querySelector('path').getAttribute('d'), w: Math.round(r.width), inPanel: r.left >= pl.left && r.right <= pl.right && r.top >= pl.top && r.bottom <= pl.bottom, hit, v: +svg.dataset.qrV };
      });
      if (attempt === 1) {
        check('建房页有二维码，编码的就是"搭档打开"那一行地址', !!qr && qr.url === qr.shown && new RegExp('^http://[^/]+/\\?join=' + code + '$').test(qr.url), qr && [qr.url, qr.shown]);
        const want = qr ? (/ d="([^"]+)"/.exec(qrSVG(qr.url, { ecl: 'M', px: 196, cls: 'net-qr-svg', title: '加入地址二维码：' + qr.url })) || [])[1] : '';
        check('二维码图形 = qr.js 对同一地址的输出（扫码就是这个地址）', !!qr && qr.d === want && qr.v >= 1, qr && qr.v);
        check('二维码在面板里、不压任何一行', !!qr && qr.inPanel && qr.hit === 0 && qr.w >= 150, qr && { inPanel: qr.inPanel, hit: qr.hit, w: qr.w });
      }
      // 客户端用二维码里的加入参数打开（主机地址换成测试服务器：同一路径同一个 ?join=）= 扫码直达
      await pb.goto(base + (qr && qr.url ? new URL(qr.url).search : '?join=' + code));
      await pb.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
      joined = await waitScreen(pb, 'lanSelect', 15000);
      if (!joined) {
        const nb0 = await net(pb);
        if (nb0 && /版本/.test(nb0.err || '')) { check('版本不一致时加入页写清两边版本（拒绝入座）', /主机 .+，你 .+/.test(nb0.err), nb0.err); await pb.evaluate(() => window.__run.app.net.leave()); await page.evaluate(() => window.__run.app.net.leave()); continue; }
        break;
      }
    }
    check('客户端：打开 ?join= 自动入座并进局域网选角', joined, await scr(pb));
    const nb = await net(pb);
    check('客户端：座位 2P、房间码一致', nb && nb.pid === 'p2' && nb.code === code && nb.role === 'client', nb);
    check('主机：看到 2P 已加入', await waitFn(page, () => /已加入/.test((document.querySelector('[data-ts="lanSeat2"]') || {}).textContent || '')));
    await clickSel(page, '[data-act="lanToSelect"]');
    check('主机：进局域网选角', await waitScreen(page, 'lanSelect'));

    /* C 选角 */
    await clickSel(page, '[data-ts="runChar"][data-ch="lutia"]');
    check('客户端：看到主机选了露缇亚（1P 角标）', await waitFn(pb, () => !!document.querySelector('.sl-card.is-by.ts-p1[data-ch="lutia"]')));
    await clickSel(pb, '[data-ts="runChar"][data-ch="lutia"]');
    await pb.waitForTimeout(300);
    check('客户端：点露缇亚被拒（两人不能选同一个）', /不能选同一个/.test(await toastText(pb)), await toastText(pb));
    await clickSel(pb, '[data-ts="runChar"][data-ch="gunner"]');
    check('主机：看到 2P 选了菲尔', await waitFn(page, () => !!document.querySelector('.sl-card.is-by.ts-p2[data-ch="gunner"]')));
    check('客户端："出发"挂 data-off（只有主机能出发）', await pb.evaluate(() => { const g = document.querySelector('.sl-go'); return !!g && !!g.getAttribute('data-off'); }));
    await c.shot('select_host'); await shotB('select_client');
    await clickSel(page, '.sl-go');
    const inBox = (await waitScreen(page, 'box')) && (await waitScreen(pb, 'box'));
    check('主机出发：两端同时进开局物资', inBox, [await scr(page), await scr(pb)]);
    const s0 = [await net(page), await net(pb)];
    check('开局两端局内校验和一致', s0[0].sum && s0[0].sum === s0[1].sum, s0.map((x) => x.sum));
    const start0 = await page.evaluate(() => { const r = window.__run.state(); return { map: JSON.stringify(r.map), items: JSON.stringify(r.step.items), seed: r.seed }; });   // 重打本局要回到的开局（I 段）

    /* D+ 首局第 0 层（局内流程 §1.7）：每人面前 2 件、分两组，只能挑自己面前的；不会撞车，优先星不出现 */
    const mineBox = await page.evaluate(() => { const st = window.__run.state().step; return { mine: st.mine || null, groups: document.querySelectorAll('[data-ts="boxMine"]').length, btns: [...document.querySelectorAll('[data-act="boxGive"]')].map((e) => e.dataset.arg).sort() }; });
    check('首局第 0 层：两组、1P 面前 0/2、2P 面前 1/3（每件只有主人一个按钮）', !!mineBox.mine && JSON.stringify(mineBox.mine) === '{"p1":[0,2],"p2":[1,3]}' && mineBox.groups === 2 && JSON.stringify(mineBox.btns) === JSON.stringify(['p1:0', 'p1:2', 'p2:1', 'p2:3']), mineBox);
    check('首局第 0 层：客户端页上也是两组', await waitFn(pb, () => document.querySelectorAll('[data-ts="boxMine"]').length === 2, null, 3000));
    await c.shot('box_mine'); await shotB('box_mine');

    /* D 物资（共享桌面） */
    const offP2 = await page.evaluate(() => [...document.querySelectorAll('[data-act="boxGive"]')].filter((e) => /^p2:/.test(e.dataset.arg)).every((e) => e.hasAttribute('data-off')));
    check('主机页：2P 的"给"按钮都挂 data-off', offP2);
    await clickSel(page, '[data-act="boxGive"][data-arg="p1:0"]');
    await waitFn(pb, () => { const r = window.__run.state(); return !!(r && r.step && r.step.own && r.step.own.p1 === 0); });
    await clickSel(pb, '[data-act="boxGive"][data-arg="p2:1"]');
    await waitFn(page, () => { const r = window.__run.state(); return !!(r && r.step && r.step.own && r.step.own.p2 === 1); });
    await clickSel(page, '[data-act="boxTake"]');
    check('主机先点"收下"：先到地图（开局物资后面没有别的步骤）', await waitScreen(page, 'map', 4000), await scr(page));
    check('主机等待条：搭档还在挑物资，可以先投票', await waitFn(page, () => /先投票/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 4000), await barText(page));
    check('只有一人点了"收下"时客户端还在物资页', (await scr(pb)) === 'box');
    check('客户端等待条：主机已选好物资、先去地图了', await waitFn(pb, () => /先去地图/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 4000), await barText(pb));
    await barClear(pb, '[data-act="boxTake"]', '物资"收下"', W, H);
    await shotB('box_wait');
    await clickSel(pb, '[data-act="boxTake"]');
    check('两人都"收下"：两端进地图', (await waitScreen(page, 'map')) && (await waitScreen(pb, 'map')));

    /* E 地图投票 */
    for (const p of [page, pb]) { if (await p.evaluate(() => document.querySelector('.sm-map') && document.querySelector('.sm-map').classList.contains('is-plan'))) await clickSel(p, '[data-ts="mapGo"]'); }
    await c.wait(1100);
    const reach = '#rn-nodes .sn.is-reach .hit';
    // 星露（v1.8）：两端局内存档同样塞一瓶给主机（两边一致，局内校验和不受影响），进战斗后测"投给搭档"的提示与对账
    // 这一场照常按随机掉星露（不再写 itemP = 0 绕过）：奖励段用 reward_lib.finishRewardsDuo 两端各领自己那栏（测试 / 流程岗 2026-11-23）
    await page.evaluate(() => { const r = window.__run.app.run; r.P.p1.items = ['stoneDew', null]; }); await pb.evaluate(() => { const r = window.__run.app.run; r.P.p1.items = ['stoneDew', null]; });
    const hp = await hitPoint(page, reach);
    check('主机：可达节点点得到', !!hp);
    if (hp) { await page.mouse.move(hp.x, hp.y, { steps: 4 }); await page.mouse.down(); await page.mouse.up(); }
    check('主机投票后仍在地图（等搭档）', await waitFn(page, () => { const s = window.__run.state(); return !!(s && !s.step && s.mv && s.mv.p1); }, null, 4000));
    const voted = await page.evaluate(() => { const s = window.__run.state(); return s && s.mv ? s.mv.p1 : null; });
    check('客户端：看到主机的投票针', await waitFn(pb, () => document.querySelectorAll('.sm-pin.ts-p1').length === 1, null, 5000));
    check('客户端：等待条提示"跟着投"', await waitFn(pb, () => /投了/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 3000));
    await shotB('map_vote');
    await c.wait(400);
    const q = await hitPoint(pb, `#rn-nodes [data-node="${voted}"] .hit`);
    check('客户端：主机投的节点点得到', !!q, voted);
    if (q) { await pb.mouse.move(q.x, q.y, { steps: 4 }); await pb.mouse.down(); await pb.mouse.up(); }
    const inBattle = (await waitScreen(page, 'battle', 8000)) && (await waitScreen(pb, 'battle', 8000));
    check('投票一致：两端一起进战斗', inBattle, [await scr(page), await scr(pb)]);

    /* F 战斗：同时出牌、预备可见、结束回合 */
    const ready = async (p) => waitFn(p, () => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player' && window.__ts.vm().mode === 'lan', null, 20000);
    check('两端战斗就绪（vm.mode = lan）', (await ready(page)) && (await ready(pb)));
    const v1 = await page.evaluate(() => window.__ts.vm()), v2 = await pb.evaluate(() => window.__ts.vm());
    check('本机座位：主机 p1、客户端 p2', v1.local === 'p1' && v2.local === 'p2', [v1.local, v2.local]);
    await page.evaluate(() => window.__ts.idle()); await pb.evaluate(() => window.__ts.idle());
    const sumEq = async () => { const a = await page.evaluate(() => window.__ts.checksum()), b = await pb.evaluate(() => window.__ts.checksum()); return a === b; };
    check('开战两端战斗校验和一致', await sumEq());
    // 星露瓶位（v1.8，局内 UI 岗）：两端顶栏都显示两个人各 2 个瓶位；点搭档的瓶 = 只能看（贴原因）。
    // 规则落地且主机身上有星露时：主机投给搭档 → 客户端头顶出"…投来 · +50%"，两端校验和一致
    {
      const slotsOf = (pg) => pg.evaluate(() => [...document.querySelectorAll('[data-ts="runBattleBar"] [data-ts="itemSlots"]')].map((g) => g.dataset.pid + ':' + g.querySelectorAll('[data-ts="itemSlot"]').length));
      const sa = await slotsOf(page), sb = await slotsOf(pb);
      check('联机：两端顶栏都显示两人的星露瓶位（各 2 格）', sa.join() === 'p1:2,p2:2' && sb.join() === 'p1:2,p2:2', { sa, sb });
      const hostItem = await page.evaluate(() => { const s = window.__ts.state(), it = s.players.p1.items; return Array.isArray(it) ? it.findIndex((x) => !!x) : -1; });
      const it2 = await hitPoint(pb, '[data-ts="runBattleBar"] [data-ts="itemSlot"][data-pid="p1"][data-id]');
      if (it2) {
        await pb.mouse.click(it2.x, it2.y); await pb.waitForTimeout(300);
        const say = await pb.evaluate(() => { const s = document.querySelector('[data-ts="itemSay"]'); return s && getComputedStyle(s).display !== 'none' ? s.textContent : ''; });
        check('联机：点搭档的星露 → 只能看（贴原因，不进选目标）', /搭档/.test(say), say);
      }
      if (hostItem >= 0) {
        const ip = await hitPoint(page, `[data-ts="runBattleBar"] [data-ts="itemSlot"][data-pid="p1"][data-slot="${hostItem}"]`);
        if (ip) { await page.mouse.click(ip.x, ip.y); await page.waitForTimeout(300); }
        const cp = await hitPoint(page, '[data-ts="itemTarget"][data-ref="p2"]:not([data-off])');
        if (cp) {
          await page.mouse.click(cp.x, cp.y);
          const seen = await waitFn(pb, () => { const n = document.querySelector('[data-ts="itemNote"]'); return !!n && getComputedStyle(n).display !== 'none' && /投来/.test(n.textContent); }, null, 4000);
          check('联机：主机把星露投给搭档 → 客户端头顶出"投来 · +50%"', seen);
          await page.evaluate(() => window.__ts.idle()); await pb.evaluate(() => window.__ts.idle());
          check('联机：用过星露后两端校验和一致', await sumEq());
        } else if (ip) { await page.keyboard.press('Escape'); warn('联机：这瓶星露不能投给搭档，跳过投给搭档的提示'); }
      } else check('联机：主机带进战斗的星露在战斗状态里（BattleConfig.items）', false, hostItem);
    }
    // 手牌层按座位各有一份（热座切换复用同一套），局域网里搭档那份整体藏起；搭档面板只给张数
    const hid = await pb.evaluate(() => { const l = [...document.querySelectorAll('[data-ts="card"][data-pid="p1"]')]; return { n: l.length, shown: l.filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length, panel: !!document.querySelector('[data-ts="partner"]') && document.querySelector('[data-ts="partner"]').checkVisibility() }; });
    check('客户端看不到主机的手牌（手牌层藏起，搭档面板可见）', hid.shown === 0 && hid.panel, hid);
    // 主机选中一张牌 → 客户端看到"预备中"
    const card1 = await page.evaluate(() => { const e = document.querySelector('[data-ts="card"][data-pid="p1"]'); return e ? e.dataset.uid : null; });
    if (card1) await clickSel(page, `[data-ts="card"][data-pid="p1"][data-uid="${card1}"]`);
    const prepSeen = await waitFn(pb, () => { const v = window.__ts.vm(); return !!(v.prep && v.prep.p1); }, null, 3000);
    check('主机选中一张牌：客户端 vm.prep.p1 有值（presence）', prepSeen);
    check('客户端画出主机的"预备中"', await waitFn(pb, () => !!document.querySelector('[data-ts="prep"][data-pid="p1"]'), null, 2000));
    await shotB('battle_prep');
    await page.keyboard.press('Escape');
    check('主机取消选中：客户端的预备中跟着清掉', await waitFn(pb, () => { const v = window.__ts.vm(); return !(v.prep && v.prep.p1); }, null, 3000));
    // 同时出牌（speed 0），每轮两端对账
    await page.evaluate(() => window.__ts.speed(0)); await pb.evaluate(() => window.__ts.speed(0));
    let rounds = 0, simul = 0, mism = 0, enemyTurns = 0, lastTurn = 0;
    for (let i = 0; i < 400; i++) {
      const SA = await page.evaluate(() => window.__ts.state());
      if (!SA || SA.phase === 'won' || SA.phase === 'lost') break;
      const SB = await pb.evaluate(() => window.__ts.state());
      const ca = bot(SA, 'p1'), cb = bot(SB, 'p2');
      if (ca && cb) simul++;
      await Promise.all([ca ? page.evaluate((x) => window.__ts.dispatch(x), ca) : null, cb ? pb.evaluate((x) => window.__ts.dispatch(x), cb) : null]);
      // 等两端的已接受指令数对齐（客户端的指令要经主机定序回来）
      await waitFn(page, () => true, null, 50);
      for (let k = 0; k < 40; k++) {
        const la = await page.evaluate(() => window.__ts.log().length), lb = await pb.evaluate(() => window.__ts.log().length);
        if (la === lb) break;
        await c.wait(25);
      }
      await page.evaluate(() => window.__ts.idle()); await pb.evaluate(() => window.__ts.idle());
      if (!(await sumEq())) mism++;
      const t = (await page.evaluate(() => window.__ts.state().turn)) || 0;
      if (t > lastTurn) { if (lastTurn) enemyTurns++; lastTurn = t; }
      rounds++;
    }
    const endA = await page.evaluate(() => window.__ts.state().phase), endB = await pb.evaluate(() => window.__ts.state().phase);
    check('战斗打完（两端同一个胜负）', (endA === 'won' || endA === 'lost') && endA === endB, [endA, endB]);
    check(`两人同时出牌 ${simul} 次、跨过 ${enemyTurns} 个敌方回合（都准备后敌人才行动）`, simul > 3 && enemyTurns >= 1, { simul, enemyTurns, rounds });
    check('全程每轮两端战斗校验和一致', mism === 0, { mism, rounds });
    await c.shot('battle_end_host');

    /* G 胜利 → 各自领取奖励 → 奖励赠予 */
    await page.waitForSelector('[data-ts="runBattleEnd"]:not([hidden])', { timeout: 6000 }).catch(() => {});
    await pb.waitForSelector('[data-ts="runBattleEnd"]:not([hidden])', { timeout: 6000 }).catch(() => {});
    await clickSel(page, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
    if (endA === 'lost') {
      check('团灭：主机进结算', await waitScreen(page, 'result'));
      await clickSel(pb, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
      check('团灭：客户端进结算', await waitScreen(pb, 'result'));
      warn('贪心出牌输了这一场：奖励赠予一段跳过（换种子 / 数值变化导致；联机同步本身已验证）');
    } else {
      check('主机领奖后进奖励', await waitScreen(page, 'reward'));
      await c.wait(300);
      check('客户端还没点"领取奖励"时仍看着战斗结束面板', await pb.evaluate(() => { const e = document.querySelector('[data-ts="runBattleEnd"]'); return !!e && !e.hidden; }));
      await clickSel(pb, '[data-ts="runBattleEnd"] [data-act="bendGo"]');
      check('客户端领奖后进奖励', await waitScreen(pb, 'reward'));
      const rw = await page.evaluate(() => window.__run.state().step);
      check('主机页：2P 那一栏的按钮挂 data-off', await page.evaluate(() => (() => { const l = [...document.querySelectorAll('[data-ts="rewardCol"][data-pid="p2"] :is([data-act="rpick"], [data-act="rgift"], [data-act="rskip"], [data-act="ungift"])')]; return l.length > 0 && l.every((e) => e.hasAttribute('data-off')); })()));
      const giftId = rw.cols.p1.opts[1] && rw.cols.p1.opts[1].id;
      await hoverSel(page, '[data-ts="rewardSlot"][data-pid="p1"][data-i="1"]');
      await c.wait(200);
      let gp = await clickSel(page, '[data-ts="rewardSlot"][data-pid="p1"][data-i="1"] [data-act="rgift"]');
      if (!gp) { warn('"送给搭档"按钮点不到（悬停才出现），改用 A.cmd 发同一条指令'); await page.evaluate(() => window.__run.app.cmd({ t: 'rgift', pid: 'p1', who: 'p1', i: 1 })); }
      check('客户端：看到主机送来的第 4 个选项', await waitFn(pb, () => !!document.querySelector('[data-ts="rewardSlot"][data-pid="p2"][data-i="r"]'), null, 4000));
      await shotB('reward_gift');
      await clickSel(pb, '[data-ts="rewardSlot"][data-pid="p2"][data-i="r"] .rn-slot-c');
      await clickSel(page, '[data-ts="rewardSlot"][data-pid="p1"][data-i="0"] .rn-slot-c');
      const deck2 = (await page.evaluate(() => window.__run.state().P.p2.deck.length));
      await waitFn(page, () => { const r = window.__run.state(); const s = r && r.step; return !!(s && s.cols && s.cols.p2.done && s.cols.p1.done); }, null, 4000);
      // 卡牌奖励之后可能还有随机奖励（星露 · 战利品，普通战 20% 起）：两端各自点继续、各领自己那栏，停在最后一步（reward_lib.finishRewardsDuo untilLast）；
      // 「主机先到地图」只在队列后面空了时成立，所以下面这一套放在最后一步上测
      const nItems = () => page.evaluate(() => { const r = window.__run.state(); return ['p1', 'p2'].map((p) => (r.P[p].items || []).filter(Boolean).length); });
      const items0 = await nItems();
      const fin0 = await finishRewardsDuo({ p1: page, p2: pb }, { untilLast: true });
      console.log(`  局种子 ${start0.seed} · 战后奖励链：` + fin0.steps.join(' → ') + (fin0.ok ? '（停在最后一步）' : ' · ' + fin0.why));
      check('奖励链：两端各领完自己那栏、停在最后一步（后面没有别的步骤）', fin0.ok && (await page.evaluate(() => { const r = window.__run.state(); return !!(r.step && r.step.t === 'reward' && !r.steps.length); })), fin0);
      if (fin0.steps.includes('reward:item')) { const items1 = await nItems(); check('星露奖励：两端各自收下自己那瓶（有空瓶位的人瓶位里多了一瓶）', items1.every((k, i) => k === items0[i] + (items0[i] < core.ITEM_SLOTS ? 1 : 0)), [items0, items1]); }
      await clickSel(page, '[data-act="rnext"]');
      check('主机点继续：先到地图（奖励还等客户端）', await waitScreen(page, 'map', 4000), await scr(page));
      check('主机先到地图时奖励屏障还在等客户端（卡牌奖励：还没入组）', await page.evaluate(() => { const s = window.__run.state(); return !!(s.step && s.step.t === 'reward' && s.step.bar && s.step.bar.p1 && !s.step.bar.p2 && (s.step.kind !== 'card' || !s.step.cols.p1.locked)); }));
      check('主机等待条：搭档还在选奖励，可以先投票', /先投票/.test(await barText(page)), await barText(page));
      await c.shot('reward_ahead_map');
      const posA = await page.evaluate(() => window.__run.state().pos);
      const early = await voteNode(page, null, c);
      check('主机先投票：记下、不出发', !!early && (await waitFn(page, (n) => { const s = window.__run.state(); return !!(s.mv && s.mv.p1 === n); }, early, 4000)) && (await page.evaluate(() => window.__run.state().pos)) === posA, early);
      check('客户端：还在奖励页、看到"主机先去地图了（投了…）"', (await scr(pb)) === 'reward' && (await waitFn(pb, () => /先去地图/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 4000)), await barText(pb));
      await shotB('reward_mate_ahead');
      await clickSel(pb, '[data-act="rnext"]');
      check('两人都点继续：两端回地图', (await waitScreen(page, 'map')) && (await waitScreen(pb, 'map')));
      check('客户端：看到主机先投的针', await waitFn(pb, () => document.querySelectorAll('.sm-pin.ts-p1').length === 1, null, 5000));
      const P2 = await pb.evaluate(() => window.__run.state().P.p2.deck);
      check('2P 牌组多了主机送的那张', P2.length === deck2 + 1 && P2[P2.length - 1].id === giftId, { n: P2.length, deck2, last: P2[P2.length - 1], giftId });
      const s1 = [await net(page), await net(pb)];
      check('奖励后两端局内校验和一致', s1[0].sum === s1[1].sum, s1.map((x) => x.sum));
      await c.shot('map_after'); await shotB('map_after');

      /* H 营地并行：主机直接造一个营地（不经地图）并下发快照 */
      await page.evaluate(() => { const A = window.__run.app, r = A.run; r.mv = null; r.step = window.__run.flow.mkCamp(false); r.steps = []; A.render(); A.net.resync(); });
      check('营地：两端进营地', (await waitScreen(page, 'camp')) && (await waitScreen(pb, 'camp')));
      await clickSel(page, '[data-act="camp"][data-arg="p1:smith"]');
      await clickSel(pb, '[data-act="camp"][data-arg="p2:smith"]');
      check('营地：两人都选了锻星', await waitFn(page, () => { const s = window.__run.state(); return !!(s.step && s.step.ch && s.step.ch.p1 === 'smith' && s.step.ch.p2 === 'smith'); }, null, 4000));
      await clickSel(page, '[data-act="campGo"]');
      check('营地：主机点结算后等搭档（等待条）', (await scr(page)) === 'camp' && (await waitFn(page, () => /等/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 4000)), await barText(page));
      await barClear(page, '[data-act="campGo"]', '营地"结算"', W, H);
      await c.shot('camp_wait');
      await clickSel(pb, '[data-act="campGo"]');
      const both = (await waitScreen(page, 'pick', 6000)) && (await waitScreen(pb, 'pick', 6000));
      check('营地两人都锻星：两端同时进各自的选牌页', both, [await scr(page), await scr(pb)]);
      const lanes = await page.evaluate(() => { const s = window.__run.state(); return s.lanes ? [s.lanes.p1.length, s.lanes.p2.length, s.step] : null; });
      check('两条车道各一步、共享步骤已走完', lanes && lanes[0] === 1 && lanes[1] === 1 && lanes[2] === null, lanes);
      await c.shot('camp_pick_host'); await shotB('camp_pick_client');
      // 客户端先挑完
      await clickSel(pb, '.rn-pk-c[data-act="pkSel"]:not([data-off])');
      await clickSel(pb, '[data-act="pkGo"]');
      check('客户端先挑完：回到地图（主机还在挑）', (await waitScreen(pb, 'map', 4000)) && (await scr(page)) === 'pick');
      check('客户端等待条：主机在挑牌、可以先投票', await waitFn(pb, () => /在挑牌/.test((document.querySelector('[data-ts="netBar"]') || {}).textContent || ''), null, 3000), await barText(pb));
      const posB = await pb.evaluate(() => window.__run.state().pos);
      const nb2 = await voteNode(pb, null, c);
      check('客户端先投票：记下、不出发', !!nb2 && (await waitFn(page, (n) => { const s = window.__run.state(); return !!(s.mv && s.mv.p2 === n); }, nb2, 4000)) && (await pb.evaluate(() => window.__run.state().pos)) === posB, nb2);
      await shotB('camp_lane_vote');
      await clickSel(page, '.rn-pk-c[data-act="pkSel"]:not([data-off])');
      await clickSel(page, '[data-act="pkGo"]');
      check('主机挑完：回到地图', await waitScreen(page, 'map', 4000));
      check('主机：看到客户端先投的针', await waitFn(page, () => document.querySelectorAll('.sm-pin.ts-p2').length === 1, null, 5000));
      const s2 = [await net(page), await net(pb)];
      check('营地并行后两端局内校验和一致', s2[0].sum === s2[1].sum, s2.map((x) => x.sum));

      check('首局第 0 层之后：优先星没有出现', !(await page.evaluate(() => !!document.querySelector('[data-ts="prioStar"]') || !!window.__run.state().prioOn)));

      /* H1b 宝箱双锁（开锁交互 v1，UI 2026-11-21）：各开各的锁芯（搭档那把挂 data-off、点线环"等 X 转开"，没有"两把一起"）→ 两端都播开匣演出 → 主机自动"打开星匣" → 两端同进遗物三选、校验和一致 */
      // 前面的战斗把演出倍率设成 0（--mo-k 0）；宝箱这段临时调回 1，好验证"两端都播开匣演出"，段末还原
      const moSave = [await page.evaluate(() => document.documentElement.style.getPropertyValue('--mo-k')), await pb.evaluate(() => document.documentElement.style.getPropertyValue('--mo-k'))];
      for (const p of [page, pb]) await p.evaluate(() => document.documentElement.style.setProperty('--mo-k', '1'));
      await page.evaluate(() => { const A = window.__run.app, r = A.run; r.mv = null; r.steps = []; r.step = { t: 'chest', locks: { p1: false, p2: false }, gold: 0 }; A.render(); A.net.resync(); });
      check('宝箱：两端进宝箱', (await waitScreen(page, 'chest')) && (await waitScreen(pb, 'chest')));
      const lk = (p) => p.evaluate(() => ({ both: !!document.querySelector('[data-act="unlock"][data-arg="both"]'), offP1: (document.querySelector('.ck-lock[data-pid="p1"]') || {}).getAttribute?.('data-off') || '', offP2: (document.querySelector('.ck-lock[data-pid="p2"]') || {}).getAttribute?.('data-off') || '', waitP1: !!document.querySelector('.ck-lock.is-wait[data-pid="p1"]'), waitP2: !!document.querySelector('.ck-lock.is-wait[data-pid="p2"]'), st2: (document.querySelector('.ck-seat.ts-p2 .ck-st') || {}).textContent || '' }));
      const lkH = await lk(page), lkC = await lk(pb);
      check('宝箱：局域网没有"两把一起"；搭档那把锁芯挂 data-off、点线环（两端各自）', !lkH.both && !lkC.both && !!lkH.offP2 && !lkH.offP1 && lkH.waitP2 && !!lkC.offP1 && !lkC.offP2 && lkC.waitP1, { lkH, lkC });
      check('宝箱：主机这边写明在等谁（"等X转开"）', /^等.+转开$/.test(lkH.st2.trim()), lkH.st2);
      await clickSel(page, '.ck-lock[data-pid="p2"]');
      await page.waitForTimeout(250);
      check('宝箱：点搭档的锁芯不发指令、提示条说原因', !(await page.evaluate(() => window.__run.state().step.locks.p2)) && /的操作/.test(await toastText(page)), await toastText(page));
      await clickSel(page, '.ck-lock[data-pid="p1"]');
      check('宝箱：主机转开自己的锁 → 客户端看到 1P 锁芯转开 + 光丝点亮', await waitFn(pb, () => !!document.querySelector('.ck-lock.is-open[data-pid="p1"]') && !!document.querySelector('.ck-beam.ts-p1.is-on'), null, 4000));
      await c.shot('chest_wait_host'); await shotB('chest_wait_client');
      check('宝箱：只开一把时两端都还在宝箱页', (await scr(page)) === 'chest' && (await scr(pb)) === 'chest');
      await clickSel(pb, '.ck-lock[data-pid="p2"]');
      const opened = (await waitFn(page, () => !!document.querySelector('.ck.is-open') && document.getAnimations().some((a) => a.playState === 'running'), null, 4000)) && (await waitFn(pb, () => !!document.querySelector('.ck.is-open') && document.getAnimations().some((a) => a.playState === 'running'), null, 4000));
      check('宝箱：客户端转开第二把 → 两端都在播开匣演出（匣开、+金币）', opened);
      await shotB('chest_open_client');
      const t0c = Date.now();
      const both3 = (await waitScreen(page, 'box', 5000)) && (await waitScreen(pb, 'box', 5000));
      check('宝箱：主机自动"打开星匣"→ 两端同进遗物三选（≤ 3 秒）', both3 && Date.now() - t0c < 3000, { ms: Date.now() - t0c, s: [await scr(page), await scr(pb)] });
      const sCk = [await net(page), await net(pb)];
      check('宝箱后两端局内校验和一致', sCk[0].sum === sCk[1].sum, sCk.map((x) => x.sum));
      check('宝箱：没有重复"打开星匣"（星匣只有一份、两端同一组遗物）', await page.evaluate(() => { const r = window.__run.state(); return r.step && r.step.t === 'box' && !(r.steps || []).some((x) => x.t === 'box'); }));
      await page.evaluate((v) => document.documentElement.style.setProperty('--mo-k', v), moSave[0]); await pb.evaluate((v) => document.documentElement.style.setProperty('--mo-k', v), moSave[1]);

      /* H2 共享柜台"意向 + 优先星"、对方离店后"收下"弹到地图（玩法系统兼联机岗 2026-11-21；局内流程 §3.1）：主机直接造一家店并下发快照 */
      await page.evaluate(() => { const A = window.__run.app, r = A.run; r.mv = null; r.steps = []; r.step = window.__run.flow.mkShop(r, A.R()); r.P.p1.gold = r.P.p2.gold = 600; r.prio = 'p1'; A.render(); A.net.resync(); });
      check('柜台：两端进商店', (await waitScreen(page, 'shop')) && (await waitScreen(pb, 'shop')));
      check('柜台：局域网的柜台卡第一下是"想买"', await page.evaluate(() => !!document.querySelector('[data-ts="shopCounter"] [data-act="want"][data-arg="cc:0:p1"]:not([data-off])')));
      await clickSel(page, '[data-ts="shopCounter"] [data-act="want"][data-arg="cc:0:p1"]');
      check('柜台：客户端看到"主机想买"的小签', await waitFn(pb, () => !!document.querySelector('[data-ts="shopCounter"] [data-ts="shopWant"][data-who="p1"]'), null, 4000));
      await clickSel(pb, '[data-ts="shopCounter"] [data-act="want"][data-arg="cc:0:p2"]');
      const both2 = (await waitFn(page, () => !!document.querySelector('[data-ts="shopWant"][data-who="both"]'), null, 4000)) && (await waitFn(pb, () => !!document.querySelector('[data-ts="shopWant"][data-who="both"]'), null, 4000));
      check('柜台：两人都想买同一件 → 两端都写"都想买 · X先"（悬停全文：优先星在谁）', both2, await pb.evaluate(() => (document.querySelector('[data-ts="shopWant"]') || {}).textContent));
      await c.shot('counter_both_host'); await shotB('counter_both_client');
      const blocked = await pb.evaluate(() => { const e = document.querySelector('[data-ts="shopCounter"] [data-act="buy"][data-arg="cc:0:p2:p2"]'); return e ? e.getAttribute('data-off') || '' : null; });
      check('柜台：客户端没有优先星 → "买下"灰掉、原因写清等谁', !!blocked && /优先星在/.test(blocked), blocked);
      await clickSel(pb, '[data-ts="shopCounter"] [data-act="buy"][data-arg="cc:0:p2:p2"]');
      await pb.waitForTimeout(250);
      check('柜台：客户端点了灰掉的"买下" → 提示条说原因、没买成', /优先星/.test(await toastText(pb)) && !(await page.evaluate(() => window.__run.state().step.cc[0].sold)), await toastText(pb));
      await clickSel(page, '[data-ts="shopCounter"] [data-act="buy"][data-arg="cc:0:p1:p1"]');
      const traded = await waitFn(pb, () => { const r = window.__run.state(); return !!(r && r.step && r.step.cc && r.step.cc[0].sold && r.prio === 'p2' && r.prioOn); }, null, 4000);
      check('柜台：主机持优先星买下 → 优先星交给客户端（两端都看到）', traded, await pb.evaluate(() => { const r = window.__run.state(); return { prio: r.prio, on: r.prioOn }; }));
      check('柜台：优先星常驻在客户端的头像徽章上（两端）', (await waitFn(page, () => !!document.querySelector('[data-ts="prioStar"][data-pid="p2"]'), null, 3000)) && (await waitFn(pb, () => !!document.querySelector('[data-ts="prioStar"][data-pid="p2"]'), null, 3000)));
      await c.shot('counter_prio_host');
      // 客户端先离店（先到地图）→ 主机从柜台"送给搭档"→ 客户端在地图上弹"收下 / 婉拒"
      await clickSel(pb, '[data-act="leaveShop"]');
      check('离店：客户端先到地图（主机还在店里）', (await waitScreen(pb, 'map', 4000)) && (await scr(page)) === 'shop');
      // 第一件能"送给搭档 / 代付"的（柜台卡、货架都行；标志牌不能代买的会挂 data-off）
      const giftArg = await page.evaluate(() => { const e = [...document.querySelectorAll('[data-act="buy"]')].find((x) => /:p1:p2$/.test(x.dataset.arg || '') && !x.hasAttribute('data-off')); if (!e) return null; const w = e.closest('.rn-ware'); w.setAttribute('data-gift-probe', '1'); return e.dataset.arg; });
      check('离店：主机这边有能送给搭档的东西', !!giftArg, giftArg);
      await hoverSel(page, '[data-gift-probe="1"]');
      await c.wait(200);
      let sent = giftArg ? await clickSel(page, `[data-act="buy"][data-arg="${giftArg}"]`) : false;
      if (!sent && giftArg) { warn('"送给搭档 / 代付"按钮点不到（悬停才出现），改用 A.cmd 发同一条指令'); await page.evaluate((a) => { const [where, i] = a.split(':'); window.__run.app.cmd({ t: 'buy', pid: 'p1', where, i: +i, to: 'p2' }); }, giftArg); }
      const offerUp = await waitFn(pb, () => { const e = document.querySelector('[data-ts="netOffer"]'); return !!e && !!e.querySelector('[data-ts="netOfferAway"]') && window.__run.screen() === 'map'; }, null, 5000);
      check('对方离店后：客户端在地图上弹"收下 / 婉拒"（写明已离店）', offerUp, await pb.evaluate(() => (document.querySelector('[data-ts="netPrompt"]') || {}).textContent || ''));
      await shotB('offer_on_map');
      const d2 = await pb.evaluate(() => { const P = window.__run.state().P.p2; return { d: P.deck.length, r: P.relics.length }; });
      await clickSel(pb, '[data-ts="netOffer"] [data-net^="offerY"]');
      check('在地图上收下：入组、主机扣钱（两端一致）', await waitFn(page, (n) => { const r = window.__run.state(); return (r.P.p2.deck.length === n.d + 1 || r.P.p2.relics.length === n.r + 1) && !(r.step && r.step.offers && r.step.offers.length); }, d2, 4000));
      await clickSel(page, '[data-act="leaveShop"]');
      check('两人都离店：两端回地图', (await waitScreen(page, 'map')) && (await waitScreen(pb, 'map')));
      check('地图上头像徽章也常驻优先星（在客户端那一枚）', (await waitFn(page, () => !!document.querySelector('.sm-badges [data-ts="prioStar"][data-pid="p2"]'), null, 3000)) && (await waitFn(pb, () => !!document.querySelector('.sm-badges [data-ts="prioStar"][data-pid="p2"]'), null, 3000)));
      await shotB('map_prio');
      const s2b = [await net(page), await net(pb)];
      check('柜台 / 离店收下之后两端局内校验和一致', s2b[0].sum === s2b[1].sum, s2b.map((x) => x.sum));
      /* I 重打本局：一方发起、另一方确认才执行（主机权威），两端校验和一致 */
      await clickSel(page, '#rn-stage .sm-set[data-act="settings"]');
      await clickSel(page, '[data-act="setTab"][data-arg="run"]');
      check('重打：设置 · 本局里有"重打本局"', await page.evaluate(() => !!document.querySelector('[data-act="restart"]:not([data-off])')));
      await clickSel(page, '[data-act="restart"]');
      const cfTxt = await page.evaluate(() => (document.querySelector('[data-ts="runConfirm"]') || {}).textContent || '');
      check('重打：二次确认写清"进度丢失、第一幕开头、同一张星图"', /当前进度会丢失/.test(cfTxt) && /第一幕开头/.test(cfTxt) && /同一张星图/.test(cfTxt) && /搭档同意/.test(cfTxt), cfTxt);
      await c.shot('restart_confirm_host');
      await clickSel(page, '[data-ts="runConfirm"] [data-act="restartYes"]');
      check('重打：客户端弹出"想重打本局"确认（同意 / 继续这一局）', await waitFn(pb, () => { const e = document.querySelector('[data-ts="runConfirm"]'); return !!e && /想重打本局/.test(e.textContent) && !!e.querySelector('[data-act="rstYes"]') && !!e.querySelector('[data-act="rstNo"]'); }, null, 5000));
      check('重打：主机设置里换成"等确认 + 撤回"', await waitFn(page, () => !!document.querySelector('[data-act="rstUndo"]'), null, 4000));
      await shotB('restart_confirm_client');
      const pos0 = await page.evaluate(() => window.__run.state().pos);
      check('重打：确认之前进度不变', pos0 !== 'S' || (await page.evaluate(() => window.__run.state().path.length)) > 1, pos0);
      await clickSel(pb, '[data-ts="runConfirm"] [data-act="rstYes"]');
      const back = (await waitScreen(page, 'box', 10000)) && (await waitScreen(pb, 'box', 10000));
      check('重打：客户端同意 → 两端回到第一幕开头的物资页', back, [await scr(page), await scr(pb)]);
      const rs = await page.evaluate(() => { const r = window.__run.state(); return { map: JSON.stringify(r.map), items: JSON.stringify(r.step.items), seed: r.seed, path: r.path.length, ov: !!window.__run.app.ov }; });
      check('重打：同一种子、同一张星图、同一批物资', rs.map === start0.map && rs.items === start0.items && rs.seed === start0.seed && rs.path === 1, { seed: [rs.seed, start0.seed], path: rs.path });
      check('重打：覆盖层都收起了', !rs.ov && !(await pb.evaluate(() => !!window.__run.app.ov)));
      const s3 = [await net(page), await net(pb)];
      check('重打后两端局内校验和一致、等于开局时', s3[0].sum === s3[1].sum && s3[0].sum === s0[0].sum, s3.map((x) => x.sum).concat([s0[0].sum]));
      await c.shot('restart_box_host'); await shotB('restart_box_client');
      await clickSel(page, '[data-act="boxGive"][data-arg="p1:0"]');
      await waitFn(pb, () => { const r = window.__run.state(); return !!(r && r.step && r.step.own && r.step.own.p1 === 0); });
      await clickSel(pb, '[data-act="boxGive"][data-arg="p2:1"]');
      await waitFn(page, () => { const r = window.__run.state(); return !!(r && r.step && r.step.own && r.step.own.p2 === 1); });
      await clickSel(page, '[data-act="boxTake"]'); await clickSel(pb, '[data-act="boxTake"]');
      check('重打后收下物资：两端进地图', (await waitScreen(page, 'map')) && (await waitScreen(pb, 'map')));
      const nb3 = await voteNode(pb, null, c);
      await voteNode(page, nb3, c);
      const go2 = (await waitScreen(page, 'battle', 8000)) && (await waitScreen(pb, 'battle', 8000));
      check('主机点同一个节点：一起出发进战斗', go2, [await scr(page), await scr(pb)]);
      // 第二场：客户端开的必须是这一场（旧的开战配置只用一次，测试开发岗 autoplay 报"第二场开成上一场"）
      let same2 = null;
      for (let i = 0; i < 60 && go2; i++) {
        const a = await page.evaluate(() => (window.__ts && window.__ts.state() ? { enc: window.__ts.config().enc, sum: window.__ts.checksum() } : null));
        const b = await pb.evaluate(() => (window.__ts && window.__ts.state() ? { enc: window.__ts.config().enc, sum: window.__ts.checksum() } : null));
        same2 = [a, b];
        if (a && b && a.enc === b.enc && a.sum === b.sum) break;
        await c.wait(100);
      }
      check('第二场：两端开的是同一场（遭遇一致、战斗校验和一致）', !!(same2 && same2[0] && same2[1] && same2[0].enc === same2[1].enc && same2[0].sum === same2[1].sum), same2);

      /* J 回到主页（第二场战斗里） */
      if (go2) {
        const toastOf = (p) => p.evaluate(() => (document.getElementById('rn-toast') || {}).textContent || '');
        const bsum = async () => [await page.evaluate(() => (window.__ts && window.__ts.state() ? window.__ts.checksum() : null)), await pb.evaluate(() => (window.__ts && window.__ts.state() ? window.__ts.checksum() : null))];
        const sameB = async (ms = 15000) => { const t0 = Date.now(); let v = null; while (Date.now() - t0 < ms) { v = await bsum(); if (v[0] && v[0] === v[1]) return v; await c.wait(150); } return v; };
        const code = (await net(page)).code;
        // ① 客户端回主页：自己退出房间，主机按断线处理
        await clickSel(pb, '[data-ts="runBattleMenu"]'); await c.wait(300);
        check('回到主页（客户端）：战斗里的设置浮层有「回到主页」', await pb.evaluate(() => !!document.querySelector('[data-act="saveQuit"]:not([data-off])')));
        await clickSel(pb, '[data-act="saveQuit"]');
        check('回到主页（客户端）：客户端回主菜单、退出房间', (await waitScreen(pb, 'title', 6000)) && !(await net(pb)), await scr(pb));
        check('回到主页（客户端）：提示"重新加入同一个房间码就能回来"', /重新加入/.test(await toastOf(pb)), await toastOf(pb));
        check('回到主页（客户端）：主机按断线处理（"搭档断线了"）', await waitFn(page, () => /搭档断线了/.test(document.body.textContent), null, 10000));
        await shotB('home_client');
        await pb.goto(base + '?join=' + code);
        await pb.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
        check('客户端用 ?join 回来：回到同一场战斗', await waitScreen(pb, 'battle', 20000), await scr(pb));
        const s1 = await sameB();
        check('客户端回来后两端战斗校验和一致', !!s1 && s1[0] && s1[0] === s1[1], s1);
        // 先打几条指令（两端各出一手），让主机的指令日志不为空：读档要真的重放
        for (let k = 0; k < 3; k++) {
          const SA = await page.evaluate(() => window.__ts.state()), SB = await pb.evaluate(() => window.__ts.state());
          const c1 = SA && bot(SA, 'p1'), c2 = SB && bot(SB, 'p2');
          await Promise.all([c1 ? page.evaluate((x) => window.__ts.dispatch(x), c1) : null, c2 ? pb.evaluate((x) => window.__ts.dispatch(x), c2) : null]);
          await sameB(6000);
        }
        // ② 主机回主页：双方回主菜单、房间保留
        await page.evaluate(() => window.__ts.idle());
        const before = await page.evaluate(() => ({ sum: window.__ts.checksum(), log: window.__ts.log().length, enc: window.__ts.config().enc }));
        await clickSel(page, '[data-ts="runBattleMenu"]'); await c.wait(300);
        await clickSel(page, '[data-act="saveQuit"]');
        check('回到主页（主机）：主机回主菜单', await waitScreen(page, 'title', 6000), await scr(page));
        check('回到主页（主机）：提示"房间保留、继续上一局恢复"', /房间保留/.test(await toastOf(page)) && /继续上一局/.test(await toastOf(page)), await toastOf(page));
        check('回到主页（主机）：防误触解除（不在局内）', await page.evaluate(() => !window.__session.inRun()));
        check('回到主页（主机）：客户端也回主菜单、提示"主机回到了主页"', (await waitScreen(pb, 'title', 10000)) && (await waitFn(pb, () => /主机回到了主页/.test((document.getElementById('rn-toast') || {}).textContent || ''), null, 4000)), await toastOf(pb));
        check('回到主页（主机）：客户端还在房间里等主机（会话没断）', !!(await net(pb)));
        await c.shot('home_host'); await shotB('home_host_client');
        // ③ 主机"继续上一局局域网存档"：两端回到同一场、同一刻
        await clickSel(page, '[data-ts="runMenu"][data-k="new"]');
        await waitScreen(page, 'mode');
        await clickSel(page, '[data-act="mode"][data-arg="host"]');
        await waitScreen(page, 'lobbyHost');
        check('主机建房页有「继续上一局局域网存档」', !!(await hitPoint(page, '[data-act="lanResume"]')));
        await clickSel(page, '[data-act="lanResume"]');
        const back2 = (await waitScreen(page, 'battle', 20000)) && (await waitScreen(pb, 'battle', 20000));
        check('继续上一局：两端回到战斗', back2, [await scr(page), await scr(pb)]);
        await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
        const s2 = await sameB(20000);
        const after = await page.evaluate(() => ({ sum: window.__ts.checksum(), log: window.__ts.log().length, enc: window.__ts.config().enc }));
        check('继续上一局：同一场、离开前那一刻（主机重放指令日志）', before.log > 0 && after.enc === before.enc && after.log === before.log && after.sum === before.sum, { before, after });
        check('继续上一局：两端战斗校验和一致、房间码不变', !!s2 && s2[0] === s2[1] && (await net(page)).code === code, { s2, code });
        await c.shot('home_resume'); await shotB('home_resume_client');
      }
    }
    const nA = await net(page), nB = await net(pb);
    check('全程没有对账失败（两端 desyncs = 0）', nA.desyncs === 0 && nB.desyncs === 0, { host: nA.desyncs, client: nB.desyncs });
    await checkErrors(page, '主机');
    await checkErrors(pb, '客户端');
    check('客户端没有页面错误', logsB.filter((l) => l.startsWith('[pageerror]')).length === 0, logsB.slice(0, 5));
  } finally {
    await ctxB.close();
    if (srv) srv.kill();
  }
  summary('lan_duo');
}
