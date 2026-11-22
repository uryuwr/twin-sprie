/* 主流程 · 各界面技术体检（测试岗 2026-11-20，第一幕闭环）
 * 运行：node tools/run.mjs run_screens（1280×720）；W=1600 H=900 node tools/run.mjs run_screens 再跑一次。
 * 只查技术问题（不评审美）：用局内测试接口 window.__run（app / flow）直接跳到每种界面，每屏检查
 *   - 整页与面板不滚动、没有内部滚动条；文字溢出（只提示）；
 *   - 越界：#rn-stage 里看得见的元素都在舞台矩形内（地图卷动层除外）；
 *   - 点不到：看得见的按钮（[data-act]）至少有一个采样点 elementFromPoint 落在它自己身上（没被别的层盖住）；
 *   - __errors 为空；截图 work/shots/run_screens_<尺寸>_<界面>.png。
 * 界面：商店（一屏放下）、营地、门前营地、宝箱、分头行动、事件、精英胜利（星匣 → 奖励）、首领胜利（奖励 → 首领遗物 → 碎片 → 虫洞）、结算（胜 / 负 / 通关满数据 / 第 1 层团灭）。
 * 另：1P 火枪少女的局内战斗（演员按角色认人、开枪时截三帧看弹道起点与跳字）、首领战（光环 / 意图牌不贴顶边）、
 *     地图存档 → 整页刷新 → 继续旅程 → 能点节点进战斗 → 战斗里再刷新 → 继续旅程回到同一场（防 SL v1：每一步都存，回到存档时的那一步）。 */
import { check, warn, summary, watchConsole, checkErrors, idle, clickSel, hitPoint, textOverflow, battleBarAudit } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const CH = { p1: 'lutia', p2: 'gunner' };

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());

async function noScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight,
    inner: [...document.querySelectorAll('#rn-stage *')].filter((e) => { const cs = getComputedStyle(e); return (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1); }).map((e) => e.className).slice(0, 5) }));
  check(`${TAG} ${label}：整页与面板都不滚动`, r.sw <= r.w && r.sh <= r.h && r.inner.length === 0, r);
}
async function overflow(page, label) {
  const o = await textOverflow(page, '#rn-stage').catch((e) => [{ err: String(e) }]);
  if (o && o.length) warn(`${TAG} ${label}：文字溢出 ${o.length} 处`, o.slice(0, 4));
}
/** 越界 + 点不到。 */
async function layout(page, label) {
  const r = await page.evaluate(() => {
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect();
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const name = (e) => (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName) + (e.dataset.act ? `[${e.dataset.act}${e.dataset.arg ? '=' + e.dataset.arg : ''}]` : '');
    const out = [], miss = [];
    for (const e of st.querySelectorAll('*')) {
      if (e.closest('#rn-mview') || e.closest('#rn-toast') || e.closest('#rn-gain') || e.closest('#rn-tip') || e.closest('svg') && e.tagName !== 'svg') continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.left < S.left - 1 || b.top < S.top - 1 || b.right > S.right + 1 || b.bottom > S.bottom + 1) out.push({ el: name(e), l: Math.round(b.left - S.left), t: Math.round(b.top - S.top), r: Math.round(S.right - b.right), b: Math.round(S.bottom - b.bottom) });
    }
    for (const e of st.querySelectorAll('button[data-act], [data-act][role="button"]')) {
      if (e.closest('#rn-mview')) continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      let ok = false;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5]]) {
        const t = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (t && (t === e || e.contains(t))) { ok = true; break; }
      }
      if (!ok) { const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); miss.push({ el: name(e), by: t ? name(t) : null }); }
    }
    return { out: out.slice(0, 6), nOut: out.length, miss: miss.slice(0, 6), nMiss: miss.length };
  });
  check(`${TAG} ${label}：看得见的元素都在舞台内`, r.nOut === 0, r.out);
  check(`${TAG} ${label}：按钮都点得到（没被别的层盖住）`, r.nMiss === 0, r.miss);
}
/** 选角与局内页背景（2026-11-21）：背景 = 全局舞台 page 场景（不再有 act1.webp 生图）；不留"生图位 / 演出位 / 台词位 / 立绘位"占位字；
 *  不再有整条浅色顶栏与旧队伍条；有队伍信息的页面 = 两枚胸像头像徽章（webp 加载成功）。 */
async function pageLook(page, label) {
  await page.waitForFunction(() => [...document.querySelectorAll('#rn-scr img')].every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
  const r = await page.evaluate(() => {
    const scr = document.getElementById('rn-scr'), g = window.__tsStage;
    return { scene: g ? g.scene : null, oldBg: !!scr.querySelector('.rn-menu-bg'), oldBar: !!scr.querySelector('.rn-team, .rn-top'), ph: (scr.textContent.match(/(生图|演出|台词|立绘)位/) || [''])[0],
      evArt: scr.querySelector('.rn-ev-art') ? (scr.querySelector('.rn-ev-art img') ? (scr.querySelector('.rn-ev-art img').naturalWidth > 0 ? 'img' : 'broken') : (scr.querySelector('.rn-ev-art.pg-emblem') ? 'emblem' : 'none')) : null,
      badges: scr.querySelectorAll('.pg-badges .sm-badge').length, busts: [...scr.querySelectorAll('.pg-badges .sm-badge img')].filter((i) => i.naturalWidth > 0).length };
  });
  check(`${TAG} ${label}：page 场景底，无生图地表 / 整条顶栏 / 旧队伍条 / 占位字`, r.scene === 'page' && !r.oldBg && !r.oldBar && !r.ph, r);
  if (r.evArt) check(`${TAG} ${label}：事件主视觉 = 烘焙插画（没有插画的回落程序徽记）`, r.evArt === 'img' || r.evArt === 'emblem', r.evArt);
  if (r.badges) check(`${TAG} ${label}：两枚胸像头像徽章`, r.badges === 2 && r.busts === 2, r);
  // 顶栏遗物排（局内 UI 岗 2026-11-21）：有眉题胶囊的局内页，左上一组 = 胶囊 + 两人遗物排；件数 = 遗物 + 临时增益；不压右上一组、页面标题
  const bar = await page.evaluate(() => {
    const scr = document.getElementById('rn-scr'), l = scr.querySelector('.pg-top-l [data-ts="relicBars"]');   // 量遗物排本身（胶囊 y 24–64），不量外层 48 高的容器
    if (!l || !window.__run.app.run) return null;
    const run = window.__run.app.run, st = document.getElementById('rn-stage').getBoundingClientRect(), k = st.width / 1600;
    const R = (e) => { if (!e) return null; const q = e.getBoundingClientRect(); return q.width ? { l: (q.left - st.left) / k, t: (q.top - st.top) / k, r: (q.right - st.left) / k, b: (q.bottom - st.top) / k } : null; };
    const hit = (a, c) => !!(a && c && a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5);
    const br = R(l), groups = [...l.querySelectorAll('[data-ts="relicBar"]')].map((g) => +g.dataset.n === run.P[g.dataset.pid].relics.length + (run.P[g.dataset.pid].temp || []).length);
    const hits = ['.pg-top-r', '.rn-hdr h2', '.rn-rw-title b', '.rn-shelf'].filter((s) => hit(br, R(scr.querySelector(s))));
    const slots = [...l.querySelectorAll('[data-ts="itemSlots"]')].map((g) => g.querySelectorAll('[data-ts="itemSlot"]').length);   // 星露瓶位（v1.8）：两人各 2 格
    return { groups, hits, slots, b: br && Math.round(br.b), r: br && Math.round(br.r) };
  });
  if (bar) check(`${TAG} ${label}：顶栏遗物排 + 星露瓶位（两人各一组、件数对、各 2 个瓶位、不压右上按钮 / 标题）`, bar.groups.length === 2 && bar.groups.every(Boolean) && bar.slots.join() === '2,2' && !bar.hits.length && bar.b <= 70, bar);
}
async function screen(page, c, label, shot) {
  await page.waitForTimeout(450);   // 入场动画
  await noScroll(page, label);
  await overflow(page, label);
  await layout(page, label);
  await pageLook(page, label);
  await c.shot(`${TAG}_${shot}`);
  await checkErrors(page, `${TAG} ${label}`);
}

/** 开一局，直接走进某种节点（type = 地图节点类型；final = 取最后一列的那个）。返回界面名。 */
function jump(page, o) {
  return page.evaluate(({ type, seed, final, ch, gold }) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(seed, ch, 'single');
    run.steps = []; run.step = null;
    if (gold) { run.P.p1.gold = gold; run.P.p2.gold = gold; }
    const ks = run.map.nodes.filter((n) => run.map.type[n] === type);
    if (!ks.length) { A.startRun(run); return { screen: A.screenName(), k: null }; }
    const colOf = (k) => +String(k).split(',')[0];
    const k = final ? ks.slice().sort((a, b) => colOf(b) - colOf(a))[0] : ks[0];
    A.startRun(run);
    flow.enterNode(run, k, A);
    A.render();
    return { screen: A.screenName(), k };
  }, Object.assign({ seed: 3, final: false, ch: CH, gold: 0 }, o));
}

/** 分头行动的删卡（玩法系统 2026-11-22，制作人反馈"分头商店删牌有 bug"）：真鼠标点 → 当场扣钱、按钮变"已付"、
 *  剩下的钱才能买 → 离店 / 扎营 / 汇合 → 必须挑一张（没有"不选了"）→ 删掉的是逛店的人的牌、不再扣钱。 */
async function splitRemove(page, c) {
  const s0 = await page.evaluate(() => { const A = window.__run.app, run = A.run; run.P.p1.gold = 100; run.P.p2.gold = 100; A.render(); return { deck: run.P.p2.deck.length }; });
  await clickSel(page, '[data-act="splitAssign"][data-arg="p2"]');
  const price = await page.evaluate(() => window.__run.flow.rmPrice(window.__run.app.run, 'p2'));
  await clickSel(page, '[data-act="splitRemove"]');
  const s1 = await page.evaluate(() => { const run = window.__run.app.run, b = document.querySelector('[data-act="splitRemove"]'); return { gold: run.P.p2.gold, purse: +(document.querySelector('[data-ts="shopGold"][data-pid="p2"] b') || {}).textContent, off: b && b.getAttribute('data-off'), txt: b && b.textContent, rm: run.step.rm }; });
  check(`${TAG} 分头删卡：点下就扣钱、钱包同步、按钮变"已付"`, s1.gold === 100 - price && s1.purse === s1.gold && /已付/.test(s1.txt || '') && !!s1.off && s1.rm === price, Object.assign({ price }, s1));
  await screen(page, c, '分头行动（已付删卡）', 'split_rm');
  const offBuy = await page.evaluate(() => [...document.querySelectorAll('[data-act="splitBuy"]')].every((b) => { const run = window.__run.app.run, st = run.step, i = +b.dataset.arg.split(':')[0], w = st.shop.shelf[st.shopPid][i]; return !w || w.sold || (w.price > run.P.p2.gold) === b.hasAttribute('data-off') || b.dataset.arg.endsWith(':p1'); }));
  check(`${TAG} 分头删卡：买卡按钮按扣完后的钱判断`, offBuy);
  await clickSel(page, '[data-act="splitLeave"]');
  await clickSel(page, '[data-act="splitCamp"][data-arg="rest"]');
  await clickSel(page, '[data-act="splitJoin"]');
  const s2 = await page.evaluate(() => { const st = window.__run.app.run.step; return { scr: window.__run.screen(), mode: st && st.mode, pid: st && st.pid, skip: !!document.querySelector('[data-act="pkSkip"]') }; });
  check(`${TAG} 分头删卡：汇合后挑逛店的人的牌、必须挑`, s2.scr === 'pick' && s2.mode === 'remove' && s2.pid === 'p2' && !s2.skip, s2);
  await clickSel(page, '[data-act="pkSel"]');
  await clickSel(page, '[data-act="pkGo"]');
  const s3 = await page.evaluate(() => { const run = window.__run.app.run; return { scr: window.__run.screen(), deck: run.P.p2.deck.length, gold: run.P.p2.gold, removes: run.P.p2.removes }; });
  check(`${TAG} 分头删卡：删掉一张、不再扣钱、回到地图`, s3.scr === 'map' && s3.deck === s0.deck - 1 && s3.gold === s1.gold && s3.removes === 1, s3);
  await checkErrors(page, `${TAG} 分头删卡`);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts.actors.powerSave'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 商店：给足钱（按钮全可买）也要一屏放下 */
  let j = await jump(page, { type: 'S', gold: 400 });
  check(`${TAG} 进商店`, j.screen === 'shop', j);
  await screen(page, c, '商店', 'shop');
  const shopRelic = '.rn-thing[data-act="buy"][data-arg^="cr:"][data-arg$=":p1:p1"]:not([data-off])';
  const item = await page.locator(shopRelic).first().getAttribute('data-tipr');
  const wallet = await page.evaluate(() => window.__run.app.run.P.p1.gold);
  await clickSel(page, shopRelic);
  const bought = await page.evaluate((id) => {
    const p = window.__run.app.run.P.p1;
    return { gold: p.gold, owned: p.relics.some(r => r.id === id), sold: !!document.querySelector(`.rn-ware.is-sold [data-tipr="${id}"]`) };
  }, item);
  check(`${TAG} 商店购买遗物后扣钱、加入背包、原商品标记售出`, bought.gold < wallet && bought.owned && bought.sold, bought);

  j = await jump(page, { type: 'C' });
  check(`${TAG} 进营地`, j.screen === 'camp', j);
  await screen(page, c, '营地', 'camp');
  await clickSel(page, '[data-act="camp"][data-arg="p1:watch"]');
  for (const arg of ['p2:0:rest', 'p2:1:rest']) await clickSel(page, `[data-act="two"][data-arg="${arg}"]`);
  await clickSel(page, '[data-act="campGo"]');
  const watch = await page.evaluate(() => {
    const run = window.__run.app.run;
    return { screen: window.__run.screen(), count: run.st.watch, nextBattle: run.P.p1.temp.some(r => r.id === 'shieldCore' && r.n === 1) };
  });
  check(`${TAG} 搭档完成两次休憩后返回地图、守夜者下一场获得警觉`, watch.screen === 'map' && watch.count === 1 && watch.nextBattle, watch);

  j = await jump(page, { type: 'T' });
  check(`${TAG} 进宝箱`, j.screen === 'chest', j);
  await screen(page, c, '宝箱', 'chest');
  /* 开锁交互 v1（UI 2026-11-21）：点 1P 锁芯 → 钥孔转开 + 光丝点亮；单人双控点星匣 = 剩下那把也开 → 星匣开启演出（约 1.3 秒）→ 自动进遗物三选 */
  const ck0 = await page.evaluate(() => ({ locks: document.querySelectorAll('.ck-lock[data-act="unlock"]').length, both: !!document.querySelector('.ck-box[data-act="unlock"][data-arg="both"]'), old: document.querySelectorAll('.pv-lock, .pv-chest').length }));
  check(`${TAG} 宝箱：两把锁芯 + 星匣本身可点（单人双控 = 两把一起），旧面板已去掉`, ck0.locks === 2 && ck0.both && ck0.old === 0, ck0);
  check(`${TAG} 宝箱：1P 锁芯点得到`, !!(await clickSel(page, '.ck-lock[data-pid="p1"]')));
  await page.waitForTimeout(160);
  const ck1 = await page.evaluate(() => { const st = window.__run.app.run.step; const L = document.querySelector('.ck-lock[data-pid="p1"]'); return { p1: st.locks.p1, p2: st.locks.p2, cls: L && L.className, beam: !!document.querySelector('.ck-beam.ts-p1.is-on'), anim: document.getAnimations().filter((a) => a.playState === 'running').length, seat: (document.querySelector('.ck-seat.ts-p1 .ck-st') || {}).textContent }; });
  check(`${TAG} 宝箱：点锁芯只开 1P 那把，钥孔转开 + 光丝点亮 + 有一次性动效`, ck1.p1 && !ck1.p2 && /is-open/.test(ck1.cls) && ck1.beam && ck1.anim > 0 && /已转开/.test(ck1.seat), ck1);
  await page.waitForTimeout(700);
  check(`${TAG} 宝箱：单把锁的动效播完即停（静止零动画）`, (await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)) === 0);
  await c.shot(`${TAG}_chest_one`);
  check(`${TAG} 宝箱：星匣点得到`, !!(await clickSel(page, '.ck-box[data-arg="both"]')));
  await page.waitForTimeout(900);
  const ck2 = await page.evaluate(() => ({ scr: window.__run.screen(), open: !!document.querySelector('.ck.is-open'), gold: (document.querySelector('.ck-gold') || {}).textContent || '', g: window.__run.app.run.step && window.__run.app.run.step.gold }));
  check(`${TAG} 宝箱：两把都开 → 星匣开启演出中（匣开、+金币）`, ck2.scr === 'chest' && ck2.open && /\+\d+/.test(ck2.gold), ck2);
  await c.shot(`${TAG}_chest_open`);
  const t0 = Date.now();
  await page.waitForFunction(() => window.__run.screen() === 'box', null, { timeout: 4000 }).catch(() => {});
  check(`${TAG} 宝箱：演出播完自动进遗物三选（不用再点"打开星匣"，≤ 2.5 秒）`, (await scr(page)) === 'box' && Date.now() - t0 < 2500, { scr: await scr(page), ms: Date.now() - t0 });
  // 遗物品级 v1：星匣卡挂分档外框（档位 = RARITY order），章分档
  const tiers = await page.evaluate(() => [...document.querySelectorAll('.bx-card.rf-host')].map((e) => ({ r: (e.className.match(/ts-r-(\w+)/) || [])[1], t: e.getAttribute('data-tier'), f: e.querySelector(':scope > .rf') && e.querySelector(':scope > .rf').getAttribute('data-tier'), m: e.querySelector('.si-medal') && e.querySelector('.si-medal').getAttribute('data-tier') })));
  const ORD = { common: '0', uncommon: '1', rare: '2' };
  check(`${TAG} 星匣：每件遗物卡挂分档外框 + 分档章（档位 = 品级 order）`, tiers.length >= 3 && tiers.every((x) => ORD[x.r] === x.t && x.f === x.t && x.m === x.t), tiers);
  await screen(page, c, '星匣（宝箱开出）', 'chest_box');

  /* 首局第 0 层（玩法系统兼联机岗 2026-11-21）：局外 0 局 → 每人面前 2 件、分两组，只能挑自己面前的 */
  const fb = await page.evaluate(() => {
    const R = window.__run, A = R.app;
    localStorage.removeItem('ts_run_meta_v1');
    const run = R.flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single');
    A.startRun(run); A.render();
    return { screen: A.screenName(), mine: run.step.mine || null, groups: document.querySelectorAll('[data-ts="boxMine"]').length, btns: document.querySelectorAll('[data-act="boxGive"]').length };
  });
  check(`${TAG} 首局第 0 层：两组、每件一个按钮`, fb.screen === 'box' && !!fb.mine && fb.groups === 2 && fb.btns === 4, fb);
  await screen(page, c, '首局第 0 层', 'box_mine');
  await clickSel(page, '[data-act="boxGive"][data-arg="p1:2"]');
  await clickSel(page, '[data-act="boxGive"][data-arg="p2:1"]');
  check(`${TAG} 首局第 0 层：两人各挑一件后"收下"可点`, await page.evaluate(() => { const b = document.querySelector('[data-act="boxTake"]'); const st = window.__run.app.run.step; return !!b && !b.hasAttribute('data-off') && st.own.p1 === 2 && st.own.p2 === 1; }));
  await screen(page, c, '首局第 0 层（已挑）', 'box_mine_picked');

  /* 单人双控的共修：两栏选牌器（两人各替对方升 1 张联动牌，同屏各挑一张、一次确认） */
  const co = await page.evaluate(() => {
    const R = window.__run, A = R.app;
    const run = R.flow.newRun(8, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = R.flow.mkCamp(false);
    A.startRun(run);
    for (const p of ['p1', 'p2']) A.cmd({ t: 'camp', pid: p, who: p, k: 'cotrain' });
    A.cmd({ t: 'campGo', pid: 'p1' });
    A.render();
    return { screen: A.screenName(), cols: document.querySelectorAll('[data-ts="pickCol"]').length };
  });
  check(`${TAG} 共修两栏：进选牌、两栏同屏`, co.screen === 'pick' && co.cols === 2, co);
  await screen(page, c, '共修两栏', 'cotrain_pair');
  await clickSel(page, '[data-ts="pickCol"][data-pid="p1"] [data-act="pkSel"]');
  await clickSel(page, '[data-ts="pickCol"][data-pid="p2"] [data-act="pkSel"]');
  check(`${TAG} 共修两栏：两栏都选了 → 确认可点`, await page.evaluate(() => { const b = document.querySelector('[data-act="pkGo"][data-arg="both"]'); return !!b && !b.hasAttribute('data-off') && document.querySelectorAll('.pk2-after:not(.is-empty)').length === 2; }));
  await screen(page, c, '共修两栏（已选）', 'cotrain_pair_sel');
  await clickSel(page, '[data-act="pkGo"][data-arg="both"]');
  check(`${TAG} 共修两栏：一次确认两张都升级、回到地图`, await page.evaluate(() => { const r = window.__run.app.run; return window.__run.screen() === 'map' && r.P.p1.deck.some((x) => x.up) && r.P.p2.deck.some((x) => x.up); }));
  await page.evaluate(() => localStorage.setItem('ts_run_meta_v1', JSON.stringify({ runs: 1 })));

  j = await jump(page, { type: 'D' });
  if (j.k) { check(`${TAG} 进分头行动`, j.screen === 'split', j); await screen(page, c, '分头行动', 'split'); }
  else {
    // 这张图没有分头行动节点：换种子找
    let found = false;
    for (let s = 4; s < 30 && !found; s++) { j = await jump(page, { type: 'D', seed: s }); found = !!j.k; }
    check(`${TAG} 进分头行动（换种子找到）`, found && j.screen === 'split', j);
    if (found) await screen(page, c, '分头行动', 'split');
  }
  if ((await scr(page)) === 'split') await splitRemove(page, c);

  // 事件：？节点有 20% 是伏击战，换种子直到进事件；多看几种事件
  const evSeen = new Set();
  for (let s = 1; s < 40 && evSeen.size < 3; s++) {
    j = await jump(page, { type: 'Q', seed: s });
    if (j.screen !== 'event') continue;
    const id = await page.evaluate(() => window.__run.app.run.step.ev);
    if (evSeen.has(id)) continue;
    evSeen.add(id);
    await screen(page, c, '事件 ' + id, 'event_' + id);
  }
  check(`${TAG} 看到 ≥ 2 种事件`, evSeen.size >= 2, [...evSeen]);

  /* 精英胜利：星匣 → 奖励 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'elite', enc: 'L1', tag: '' };
    A.run = run;   // 不渲染战斗：直接按"胜利"结算
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 5 }, A);
    A.startRun(run);
  });
  check(`${TAG} 精英胜利：先星匣`, (await scr(page)) === 'box', await scr(page));
  await screen(page, c, '星匣（精英）', 'elite_box');
  await page.evaluate(() => { const A = window.__run.app; A.next(); });
  check(`${TAG} 精英胜利：再选卡`, (await scr(page)) === 'reward', await scr(page));
  await screen(page, c, '奖励（精英）', 'elite_reward');

  /* 首领胜利：奖励 → 首领遗物 → 碎片 → 虫洞 */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(6, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 50 }, down: { p1: false, p2: true }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
    A.startRun(run);
  });
  const bossSeq = [];
  for (let i = 0; i < 4; i++) {
    const n = await scr(page);
    bossSeq.push(n);
    await screen(page, c, '首领胜利 · ' + n, 'boss_' + i + '_' + n);
    await page.evaluate(() => window.__run.app.next());
  }
  check(`${TAG} 首领胜利的步骤：奖励 → 首领遗物 → 碎片 → 虫洞`, JSON.stringify(bossSeq) === JSON.stringify(['reward', 'box', 'frag', 'worm']), bossSeq);

  /* 结算：胜 / 负 */
  for (const win of [true, false]) {
    await page.evaluate((win) => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.path = ['S', ...run.map.nodes.slice(0, 6)];
      A.startRun(run);
      flow.finishRun(run, win);
      A.render();
    }, win);
    check(`${TAG} 结算（${win ? '胜' : '负'}）`, (await scr(page)) === 'result', await scr(page));
    await screen(page, c, `结算（${win ? '胜' : '负'}）`, 'result_' + (win ? 'win' : 'lose'));
  }
  /* 结算满数据（局内 UI 岗 2026-11-22）：通关 + 进阶 3 + 新档（账面 7 行 + 新解锁两三行）→ 页脚不压"账"；账面各行加起来 = 本局星图点；
   * 第 1 层团灭（星图点保底 3）账面也对得上（保底单列一行） */
  for (const full of [true, false]) {
    const r = await page.evaluate((full) => {
      const R = window.__run, A = R.app, flow = R.flow;
      if (full) localStorage.removeItem('ts_run_meta_v1');
      const run = flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single', { asc: full ? 3 : 0 });
      if (full) { for (let a = 1; a < 4; a++) { run.path.push(...run.map.nodes.slice(0, 8), 'B'); run.st.elites += 2; flow.nextAct(run); run.step = null; run.steps = []; } run.path.push(...run.map.nodes.slice(0, 3), 'B'); }
      else run.path.push(run.map.nodes[0]);
      A.startRun(run);
      flow.finishRun(run, full);
      A.render();
      const st = document.getElementById('rn-stage').getBoundingClientRect(), k = st.width / 1600;
      const box = [...document.querySelectorAll('.pv-res-r > .rn-res-box')].pop().getBoundingClientRect(), foot = document.querySelector('.pv-res-f').getBoundingClientRect();
      const num = (s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
      const vals = [...document.querySelectorAll('[data-ts="runAccount"] .rn-stat > span')].map((s) => num((s.nextElementSibling || {}).textContent));
      return { gap: Math.round((foot.top - box.bottom) / k), footB: Math.round((foot.bottom - st.top) / k), sum: vals.slice(0, -1).reduce((t, v) => t + v, 0), total: vals[vals.length - 1], pts: run.result.pts, rows: vals.length };
    }, full);
    check(`${TAG} 结算（${full ? '通关满数据' : '第 1 层团灭'}）：页脚不压"账"、不出舞台；账面各行之和 = 本局星图点`, r.gap >= 8 && r.footB <= 880 && r.sum === r.total && r.total === r.pts, r);
    await screen(page, c, `结算（${full ? '通关满数据' : '第 1 层团灭'}）`, 'result_' + (full ? 'full' : 'floor1'));
  }

  /* 1P 火枪少女：演员按角色认人；开枪三帧（弹道起点在枪口、跳字与命中同步） */
  await page.evaluate(() => window.__run.quickBattle('H1', { seed: 2, chars: { p1: 'gunner', p2: 'lutia' } }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 });
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 15000 }).catch(() => {});
  await idle(page);
  const g = await page.evaluate(() => {
    const S = window.__ts.state(), skel = {};
    for (const a of document.querySelectorAll('[data-ts="actor"]')) skel[a.getAttribute('data-ref')] = a.getAttribute('data-skel');
    return { names: [S.players.p1.name, S.players.p2.name], skel, hand: S.players.p1.hand.map((h) => h.id) };
  });
  check(`${TAG} 1P 火枪少女：名字与演员按角色`, g.names[0] === '菲尔' && g.skel.p1 === 'gunner' && g.skel.p2 === 'lutia', g);
  await c.shot(`${TAG}_gunner1p`);
  {
    const S = await page.evaluate(() => window.__ts.state());
    const card = S.players.p1.hand.find((h) => ['twinShot', 'strike', 'rapidFire'].includes(h.id));
    const foe = S.enemies.find((e) => e.alive);
    if (card && foe) {
      // 量弹道起点：beam 元素出现时的位置 vs p1 枪口锚点；跳字出现时刻 vs 受击
      await page.evaluate(() => {
        window.__shotLog = [];
        const t0 = performance.now();
        const mo = new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1 && /ts-fx|ts-hud-pop|ts-num|ts-pop/.test(n.className || '')) window.__shotLog.push({ t: Math.round(performance.now() - t0), cls: String(n.className).slice(0, 60) }); });
        mo.observe(document.getElementById('app'), { subtree: true, childList: true });
        window.__shotMo = mo;
      });
      await page.evaluate(({ u, t }) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: t }), { u: card.uid, t: foe.id });
      for (const ms of [330, 120, 150]) { await page.waitForTimeout(ms); await c.shot(`${TAG}_gunner_shot_${ms}`); }
      await idle(page);
      const log = await page.evaluate(() => { window.__shotMo.disconnect(); return window.__shotLog.slice(0, 12); });
      c.log('开枪时序（新加的特效 / 跳字节点）：', JSON.stringify(log));
    } else warn(`${TAG} 1P 火枪少女：手里没有射击牌，跳过开枪截图`, g.hand);
  }
  await checkErrors(page, `${TAG} 1P 火枪少女`);

  /* 首领战：光环 / 意图牌 / 首领名签不贴顶边 */
  await page.evaluate(() => window.__run.quickBattle('B1', { seed: 1, kind: 'boss' }));
  await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 });
  await page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 15000 }).catch(() => {});
  await idle(page);
  await page.waitForTimeout(600);
  const top = await page.evaluate(() => {
    const st = document.getElementById('ts-stage').getBoundingClientRect(), k = st.width / 1600;
    const bar = document.querySelector('.ts-hud-top, [data-ts="topbar"]');
    const barB = bar ? (bar.getBoundingClientRect().bottom - st.top) / k : 56;
    const items = [];
    for (const sel of ['[data-ts="intent"]', '.ts-stg-ring', '[data-ts="marks"]', '.ts-hud-boss, [data-ts="bossbar"]']) {
      for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(e).visibility !== 'hidden') items.push({ sel, top: Math.round((r.top - st.top) / k) }); }
    }
    // 世界层（GPU）在画时意图牌 / 星痕牌画在舞台上：按渲染器清单（设计坐标）
    const wd = window.__tsStage && window.__tsStage.world;
    if (wd && wd.active()) for (const o of wd.debugList()) if ((o.type === 'intent' || o.type === 'marks' || o.type === 'ring') && o.visible) items.push({ sel: 'world:' + o.type, top: Math.round(o.y) });
    // 伊瑟的光环：演员实时头顶锚点（设计坐标）
    const R = globalThis.__tsActorRenderer, ise = R && R.actors.find((a) => a.id === 'ise');
    const pt = { x: 0, y: 0 };
    const head = ise && ise.getAnchor && ise.getAnchor('head', pt) ? Math.round(pt.y) : null;
    return { barB: Math.round(barB), items, head };
  });
  c.log('首领战顶部：', JSON.stringify(top));
  const minTop = Math.min(...top.items.map((x) => x.top), top.head == null ? 999 : top.head);
  check(`${TAG} 首领战：意图牌 / 光环 / 头顶锚点都在顶栏下面（≥ 顶栏底 + 4）`, minTop >= top.barB + 4, top);
  const ba = await battleBarAudit(page);
  check(`${TAG} 首领战：左上遭遇眉题去掉，遗物排不压搭档面板 / 回合数 / 星位盘面板 / 右上按钮`, ba.ok, ba);
  await c.shot(`${TAG}_boss`);
  await checkErrors(page, `${TAG} 首领战`);

  /* 存档 → 整页刷新 → 继续旅程 → 点节点进战斗（防 SL v1 口径：回到存档时的那一步——在地图存就回地图，在战斗里存就回同一场） */
  await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(8, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; flow.toMap(run);   // toMap 会存档
    A.startRun(run);
  });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
  await page.waitForFunction(() => window.__run.screen() === 'map', null, { timeout: 5000 }).catch(() => {});
  check(`${TAG} 在地图上存的档：刷新后"继续旅程"回到地图`, (await scr(page)) === 'map', await scr(page));
  // 地图 A：开局（还在坠落点）进来是星图总览，先"开始推进"回推进视图（页面落地 v1）
  if (await page.evaluate(() => !!document.querySelector('.sm-map.is-plan'))) { await clickSel(page, '[data-ts="mapGo"]'); await page.waitForTimeout(1000); }
  const p = await hitPoint(page, '#rn-nodes .sn.is-reach .hit');
  if (p) { await page.mouse.move(p.x, p.y, { steps: 3 }); await page.mouse.down(); await page.mouse.up(); }
  await page.waitForFunction(() => { const s = window.__run.screen(); return s !== 'map'; }, null, { timeout: 5000 }).catch(() => {});
  const after = await scr(page);
  check(`${TAG} 读档后能继续走：点可达节点离开地图`, !!p && after !== 'map', after);
  if (after === 'battle') {
    await page.waitForFunction(() => window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
    check(`${TAG} 读档后的战斗正常开局`, await page.evaluate(() => window.__ts.state().phase === 'player'));
    // 战斗里刷新：继续旅程回到同一场（同遭遇 / 同种子 / 节点已走过），不能回地图改路线
    const b0 = await page.evaluate(() => ({ enc: window.__ts.config().enc, seed: window.__ts.config().seed, sum: window.__ts.checksum(), pos: window.__run.state().pos, path: window.__run.state().path.length }));
    await page.reload();
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
    await clickSel(page, '[data-ts="runMenu"][data-k="cont"]');
    await page.waitForFunction(() => window.__run.screen() !== 'title', null, { timeout: 5000 }).catch(() => {});
    check(`${TAG} 在战斗里存的档：刷新后"继续旅程"回到同一场战斗（不是地图）`, (await scr(page)) === 'battle', await scr(page));
    await page.waitForFunction(() => window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 20000 }).catch(() => {});
    const b1 = await page.evaluate(() => ({ enc: window.__ts.config().enc, seed: window.__ts.config().seed, sum: window.__ts.checksum(), pos: window.__run.state().pos, path: window.__run.state().path.length }));
    check(`${TAG} 战斗读档：同遭遇、同种子、同一刻（校验和一致），节点已锁定`, b1.enc === b0.enc && b1.seed === b0.seed && b1.sum === b0.sum && b1.pos === b0.pos && b1.path === b0.path, { b0, b1 });
  }
  await checkErrors(page, `${TAG} 读档继续`);

  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 6));
  summary('run_screens ' + TAG);
}
