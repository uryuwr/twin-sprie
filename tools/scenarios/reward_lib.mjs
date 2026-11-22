/* 战后"领完奖励回地图"公用件（测试 / 流程岗 2026-11-23）：单人 run_flow / sl_guard 用 finishRewards，局域网 lan_duo 用 finishRewardsDuo。
 * 起因：sl_guard 1280 偶发 2 项 FAIL——战后随机掉了「星露 · 战利品」（普通战 20% 起，ITEM_DROP），卡牌奖励后多一步奖励，
 * 场景点完"继续"直接等地图，于是"奖励 → 地图""继续旅程回到地图同一位置"连锁失败（种子 5 必现：RUNSEED=5）。lan_duo 同理。
 * 战后可能的步骤链（src/run/flow.js battleWon / commands.js rnext）：
 *   [box 星匣（精英 / 星蚀之夜）] → reward:card（精英带 skipUp）→ [reward:item 星露] → [pick:upgrade 跳过选牌 · 锻星] → 地图
 *   瓶位满了拿星露 → 弹「瓶位满了」浮层（itemTakePanel）；首领胜利后还有首领遗物 / 碎片 / 虫洞（这里不处理，遇到就停下返回）。
 * 局域网（commands.js）：每人看自己的 viewOf；奖励 / 星匣是屏障（两人都点"继续"才结算）；队列后面空了，先点的人先到地图；
 *   锻星等选牌进各自车道 run.lanes[by]，两人并行。所以这里一律读 A.step()（本机当前步骤），只点本机座位那一栏。
 * 只用真鼠标（clickSel）；规则结果从 __run 读。 */
import { clickSel } from './battle_lib.mjs';
import { ITEM_SLOTS } from '../../src/core/index.js';

const PIDS = ['p1', 'p2'];
// 本机当前这一步的签名：界面名 + 步骤类型 / 种类 / 标题 + 两栏选好没 + 屏障 + 队列 / 车道 / 路径长度 + 浮层；点完一下等它变（同是"reward"界面，星露那步只有签名变）
const pageSig = (page) => page.evaluate(() => {
  const R = window.__run, A = R && R.app, r = A && A.run, s = A && A.step ? A.step() : r && r.step;
  const cols = s && s.cols ? ['p1', 'p2'].map((p) => (s.cols[p].done ? 1 : 0) + (s.cols[p].locked ? 2 : 0)).join('') : '';
  const sh = r && r.step, bar = sh && sh.bar ? (sh.bar.p1 ? 1 : 0) + '' + (sh.bar.p2 ? 1 : 0) : '';
  const lanes = r && r.lanes ? r.lanes.p1.length + ':' + r.lanes.p2.length : '';
  return [R && R.screen(), s ? s.t + ':' + (s.kind || s.mode || '') + ':' + (s.title || '') : '', cols, bar, r ? r.steps.length + ':' + r.path.length : '', lanes, A && A.ov ? A.ov.t : ''].join('|');
});
async function waitChange(pages, before, ms = 8000) {
  const sig = async () => (await Promise.all(pages.map(pageSig))).join('#');
  for (const t0 = Date.now(); Date.now() - t0 < ms;) { if ((await sig()) !== before) return true; await pages[0].waitForTimeout(100); }
  return false;
}
const sigOf = async (pages) => (await Promise.all(pages.map(pageSig))).join('#');
const view = (page) => page.evaluate(() => {
  const R = window.__run, A = R.app, r = A.run, s = A.step ? A.step() : r && r.step;
  return { screen: R.screen(), step: s ? JSON.parse(JSON.stringify(s)) : null, shared: !!s && s === r.step, bar: r && r.step && r.step.bar ? { ...r.step.bar } : null,
    items: r ? { p1: r.P.p1.items || [], p2: r.P.p2.items || [] } : null, ov: A.ov ? A.ov.t : null, net: r ? r.mode === 'net' : false,
    onMap: !!r && !r.step && !(r.lanes && (r.lanes.p1.length || r.lanes.p2.length)), queue: r ? r.steps.length : 0, lanes: r && r.lanes ? r.lanes.p1.length + r.lanes.p2.length : 0 };
});
const bad = (v, steps, why) => ({ ok: false, screen: v.screen, steps, why });

/** 「瓶位满了」浮层开着就点放弃（规则 itemTake replace −1）。返回是否点了。 */
async function dropOffer(page) {
  if (!(await page.evaluate(() => !!(window.__run.app.ov && window.__run.app.ov.t === 'itemTake')))) return false;
  await clickSel(page, '[data-ts="itemTakePanel"] [data-act="itemTakeNo"]');
  await page.waitForTimeout(150);
  return true;
}
/** 奖励页 p 那一栏：还没选就选第 1 个（星露：有空瓶位收下、满了跳过）。返回错误原因或 ''。 */
async function claimCol(page, v, p) {
  const c = v.step.cols[p];
  if (c.none || c.done || c.locked) return '';
  const it = v.items[p] || [], free = it.length < ITEM_SLOTS || it.includes(null);
  const sel = v.step.kind === 'item' && !free ? `[data-act="rskip"][data-arg="${p}"]` : `[data-act="rpick"][data-arg="${p}:0"]`;
  if (!(await clickSel(page, sel))) return `奖励页 ${p} 点不到 ${sel}`;
  await page.waitForTimeout(150);
  await dropOffer(page);
  return '';
}
/** 选牌页（锻星 / 删牌…）：点第 1 张能选的（本页没有就翻页）→ 确认；没有能选的且可跳过 → 不选了。 */
async function doPick(page, st) {
  let got = null;
  for (let pg = 0; pg < 6 && !got; pg++) {
    got = await clickSel(page, '[data-ts="runPick"] [data-act="pkSel"]:not(.is-dis)');
    if (!got && !(await clickSel(page, '[data-ts="pickPager"] [data-act="pkPage"][data-arg="1"]:not([data-off])'))) break;
    if (!got) await page.waitForTimeout(150);
  }
  if (got) { await page.waitForTimeout(150); return (await clickSel(page, '[data-act="pkGo"]:not([data-off])')) ? '' : '选牌页「确认」点不到'; }
  if (st.optional) return (await clickSel(page, '[data-act="pkSkip"]')) ? '' : '选牌页没有能选的牌，「不选了」也点不到';
  return '选牌页没有能选的牌（必选）';
}
/** 星匣 p 放意向：首局按 mine，平时 1P 拿第 1 件、2P 拿最后一件（两端各点各的也不撞车）。 */
async function boxOwn(page, st, p) {
  if (st.own && st.own[p] != null) return '';
  const list = st.mine ? st.mine[p] : st.items.map((_, i) => i);
  const taken = st.own ? Object.values(st.own) : [];
  const pool = list.filter((k) => !taken.includes(k)), i = p === 'p1' || st.mine ? pool[0] : pool[pool.length - 1];
  if (i == null) return `星匣 ${p} 没有能拿的`;
  if (!(await clickSel(page, `[data-act="boxGive"][data-arg="${p}:${i}"]`))) return `星匣 ${p}:${i} 点不到`;
  await page.waitForTimeout(150);
  return '';
}

/**
 * 单人双控：从当前界面一路领完战后奖励，回到地图。已经在地图就直接返回。
 * 卡牌 / 遗物：还没选的栏各选第 1 个（已选的不动，所以前面场景自己点过的选择保留）；星露：有空瓶位收下、满了跳过；
 * 锻星 / 选牌：点第 1 张能选的牌 → 确认；星匣：每人拿自己能拿的第 1 件（不撞车）→ 收下；「瓶位满了」浮层：放弃新的这瓶。
 * 返回 { ok, screen, steps: ['reward:card', 'reward:item', 'pick:upgrade', …], why }。ok = 回到了地图。
 */
export async function finishRewards(page, opts = {}) {
  const maxSteps = opts.maxSteps || 8, steps = [];
  for (let n = 0; n < maxSteps * 3; n++) {
    const v = await view(page);
    if (v.ov === 'itemTake') { const b = await sigOf([page]); steps.push('itemTake:drop'); await dropOffer(page); await waitChange([page], b); continue; }
    if (v.screen === 'map') return { ok: true, screen: 'map', steps };
    const st = v.step, b = await sigOf([page]);
    let why = '';
    if (v.screen === 'reward') {
      steps.push(`reward:${st.kind}${st.skipUp ? '+skipUp' : ''}`);
      for (const p of PIDS) if ((why = await claimCol(page, v, p))) return bad(v, steps, why);
      const ready = await page.evaluate(() => { const s = window.__run.app.run.step; return !!s && ['p1', 'p2'].every((p) => s.cols[p].done || s.cols[p].none); });
      if (!ready) return bad(v, steps, '奖励页两栏没都选好');
      if (!(await clickSel(page, '[data-act="rnext"]'))) return bad(v, steps, '「继续」点不到');
    } else if (v.screen === 'pick') {
      steps.push(`pick:${st.mode}`);
      if ((why = await doPick(page, st))) return bad(v, steps, why);
    } else if (v.screen === 'box') {
      steps.push('box');
      for (const p of PIDS) if ((why = await boxOwn(page, (await view(page)).step, p))) return bad(v, steps, why);
      if (!(await clickSel(page, '[data-act="boxTake"]'))) return bad(v, steps, '星匣「收下」点不到');
    } else {
      return bad(v, steps, `停在 ${v.screen}${st ? '（' + st.t + (st.title ? ' · ' + st.title : '') + '）' : ''}：不是战后奖励链`);
    }
    if (!(await waitChange([page], b))) return bad(await view(page), steps, `点完没有前进（${b}）`);
  }
  return bad(await view(page), steps, `超过 ${maxSteps} 步还没回到地图`);
}

/**
 * 局域网：两个页面（pages = { p1: 主机页, p2: 客户端页 }，座位 = 键）各点各的，领完战后奖励链。
 * 每轮：每个页面看自己的当前步骤——奖励页只选本座位那一栏、没点过"继续"就点；星匣只放自己的意向再点"收下"；选牌（车道）挑一张确认；已在地图就不动。
 * opts.untilLast = true：共享队列后面空了、车道也空（当前共享步骤就是最后一步）时，两栏选好就停下，不点"继续"——
 *   留给场景自己测"先点继续的人先到地图"那一套。缺省一路走到两人都在地图（onMap）。
 * 返回 { ok, steps: ['reward:card', 'reward:item', …]（按共享步骤记）, why }。
 */
export async function finishRewardsDuo(pages, opts = {}) {
  const maxRounds = opts.maxRounds || 30, steps = [], list = PIDS.map((p) => pages[p]);
  const note = (v) => { if (!v.step || !v.shared) return; const k = v.step.t === 'reward' ? `reward:${v.step.kind}${v.step.skipUp ? '+skipUp' : ''}` : v.step.t; const key = k + '@' + (v.step.title || ''); if (!steps.some((s) => s.key === key)) steps.push({ key, k }); };
  const out = (ok, why) => ({ ok, steps: steps.map((s) => s.k), why: why || '' });
  for (let n = 0; n < maxRounds; n++) {
    const vs = {};
    for (const p of PIDS) { vs[p] = await view(pages[p]); note(vs[p]); }
    const H = vs.p1;
    if (H.onMap && PIDS.every((p) => vs[p].screen === 'map')) return out(true);
    const last = H.step && H.shared && ['reward', 'box'].includes(H.step.t) && !H.queue && !H.lanes;
    const b = await sigOf(list);
    let acted = false;
    for (const p of PIDS) {
      const page = pages[p], v = vs[p], st = v.step;
      if (v.ov === 'itemTake') { await dropOffer(page); acted = true; continue; }
      if (v.screen === 'map' || !st) continue;
      let why = '';
      if (v.screen === 'reward') {
        const c = st.cols[p];
        if (!c.done && !c.none && !c.locked) { if ((why = await claimCol(page, v, p))) return out(false, why); acted = true; }
        if (opts.untilLast && last) continue;
        if (!(v.bar && v.bar[p])) {
          const ready = await page.evaluate((me) => { const A = window.__run.app, s = A.step(); return !!s && s.cols && (s.cols[me].done || s.cols[me].none); }, p);
          if (ready) { if (!(await clickSel(page, '[data-act="rnext"]'))) return out(false, `${p} 奖励页「继续」点不到`); acted = true; }
        }
      } else if (v.screen === 'box') {
        if (!(st.own && st.own[p] != null)) { if ((why = await boxOwn(page, st, p))) return out(false, why); acted = true; }
        if (opts.untilLast && last) continue;
        if (!(v.bar && v.bar[p]) && (await view(page)).step.own[p] != null) { if (!(await clickSel(page, '[data-act="boxTake"]'))) return out(false, `${p} 星匣「收下」点不到`); acted = true; }
      } else if (v.screen === 'pick') {
        if ((st.by || st.pid) !== p) continue;   // 看搭档挑牌（战斗等车道清空）：不归我点
        if ((why = await doPick(page, st))) return out(false, why);
        acted = true;
      } else return out(false, `${p} 停在 ${v.screen}${st ? '（' + st.t + (st.title ? ' · ' + st.title : '') + '）' : ''}：不是战后奖励链`);
    }
    if (opts.untilLast && last) {
      const both = await pages.p1.evaluate(() => { const s = window.__run.app.run.step; return !!s && (s.t === 'box' ? ['p1', 'p2'].every((p) => s.own[p] != null) : ['p1', 'p2'].every((p) => s.cols[p].done || s.cols[p].none)); });
      if (both) return out(true);
    }
    if (acted && !(await waitChange(list, b))) return out(false, `点完没有前进（${b}）`);
    if (!acted && !(await waitChange(list, b, 4000))) return out(false, `两端都没有可点的，也没有前进（${b}）`);
  }
  return out(false, `超过 ${maxRounds} 轮还没领完`);
}
