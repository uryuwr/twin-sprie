/* 星录（角色信息与卡牌图鉴）浏览器场景（星录岗 2026-11-21）。
 * 运行：node tools/run.mjs codex（1280×720）；W=1600 H=900 node tools/run.mjs codex 再跑一次。
 * 查：主页第 5 项入口 → 五个页签（诺瓦锁定）→ 角色信息（立绘 / 起始遗物 / 起始牌组 / 流派）→ 解锁计数（与 node 侧同一份规则算的期望一致）
 *   → ？？？卡（不露卡名 / 费用 / 效果，点了贴提示）→ 筛选 / 显示升级版 → 翻页（按钮 / 滚轮 / ← →）→ 卡牌详情（Esc 只关一层）
 *   → 新录入一张后计数 +1 → 局内入口（营地页头像小卡、地图头像小卡 → 覆盖层停在该角色页签，Esc 关）→ ?codex=all 全解锁。
 * 每屏：不滚动、元素都在舞台内、按钮点得到、文字溢出（只提示）、可见字号 ≥ 15 设计像素、静止 1 秒后没有运行中的动画、__errors 为空。
 * 截图：work/shots/codex_<尺寸>_<名>.png（lutia = 角色信息页 + ？？？卡；detail = 卡牌详情；ov = 局内覆盖层；nova = 锁定页）。 */
import * as core from '../../src/core/index.js';
import * as CXN from '../../src/run/codex.js';
import { check, warn, watchConsole, checkErrors, clickSel, hitPoint, textOverflow } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
// 预置的已录入卡（每页签都有已录入和未录入的；露缇亚页第 1 页同时有两种）
const SEEN = ['meteorSlash', 'starRing', 'starDance', 'fullMoon', 'twinBurst', 'sparkSpray', 'roseBloom', 'concert', 'starWall', 'curse1'];

// node 侧用同一份规则算期望（内存存储）
const memo = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); } };
CXN.setCodexStorage(memo);
CXN.seeCards(SEEN);
const U0 = CXN.unlockedSet();
const expect = (tab) => CXN.progressOf(CXN.tabCards(tab), U0);

const scr = (page) => page.evaluate(() => window.__run && window.__run.screen());

/** 文字排版断言（制作人 2026-11-21 反馈"文字重叠、错位"后加）：在 root 里
 *  ① 任意两段文字的行框不相交（Range.getClientRects 取行框；卡面内部的字不两两比，但整张卡当成一块，卡外的字不许压到卡上）；
 *  ② 文字不超出所属容器（最近的瓷面板 / 嵌片 / 标签 / 按钮 / 卡格；场景上的字以舞台为界）；
 *  ③ 没有被裁切或溢出的文字：带文字的块级元素 scrollWidth / scrollHeight 不超过 client，overflow 非 visible 的祖先也不许被撑出；
 *  ④ 正文字号 ≥ 15 设计像素（卡面按卡面口径另算，不在这里）。 */
async function textAudit(page, root) {
  return page.evaluate((root) => {
    const R = document.querySelector(root);
    if (!R) return { missing: true };
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect(), k = S.width / 1600;
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
    const nm = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());
    const CARD = '.ts-card, .rn-cw';
    const CONT = '.ui-p1, .ui-p3, .ui-tag, button, .rn-btn, .cx-relic, .cx-fcode, .cx-tabs, .cx-pager, .rn-cw';
    const items = [], blocks = [];
    for (const c of R.querySelectorAll('.rn-cw')) { if (!vis(c)) continue; const b = c.getBoundingClientRect(); if (b.width > 1) blocks.push({ el: c, b }); }
    const tw = document.createTreeWalker(R, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (!t.textContent.trim()) continue;
      const el = t.parentElement;
      if (!el || el.closest('svg') || !vis(el)) continue;
      const rg = document.createRange(); rg.selectNodeContents(t);
      const rects = [...rg.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      items.push({ el, rects, card: el.closest(CARD), t: t.textContent.trim().slice(0, 14) });
    }
    const hit = (a, b, tol) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;
    const overlap = [], spill = [], clip = [], small = [];
    const tol = 1.5 * k;
    for (let i = 0; i < items.length; i++) {
      const A = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const B = items[j];
        if (A.card && A.card === B.card) continue;          // 同一张卡里的字：卡面组件自己的版式（cards 单测 + battle_smoke 管）
        if (A.el === B.el) continue;
        if (A.rects.some((ra) => B.rects.some((rb) => hit(ra, rb, tol)))) overlap.push(`${A.t}（${nm(A.el)}）× ${B.t}（${nm(B.el)}）`);
      }
      for (const C of blocks) if (A.card !== C.el && !C.el.contains(A.el) && A.rects.some((r) => hit(r, C.b, tol))) overlap.push(`${A.t}（${nm(A.el)}）压在卡上`);
      if (!A.card) {
        const box = A.el.closest(CONT);
        const B = box && R.contains(box) ? box.getBoundingClientRect() : S;
        if (A.rects.some((r) => r.left < B.left - tol || r.right > B.right + tol || r.top < B.top - tol || r.bottom > B.bottom + tol)) spill.push(`${A.t}（${nm(A.el)} → ${box ? nm(box) : '舞台'}）`);
        const fs = parseFloat(getComputedStyle(A.el).fontSize);
        if (fs < 15 - 0.01) small.push(`${A.t} ${fs}px`);
      }
    }
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('svg') || !vis(e) || e.closest('.ts-card')) continue;
      const cs = getComputedStyle(e);
      if (cs.display === 'inline' || cs.display === 'contents') continue;
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const clipping = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
      if (!ownText && !clipping) continue;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) {
        if (clipping && e.matches('.rn-cw, .cx-port, .cx-art, .rn-bust, .cx-cell')) continue;   // 卡 / 立绘 / 胸像本来就按框裁图
        clip.push(`${nm(e)} sw${e.scrollWidth}/${e.clientWidth} sh${e.scrollHeight}/${e.clientHeight}${ownText ? ' 「' + e.textContent.trim().slice(0, 10) + '」' : ''}`);
      }
    }
    return { n: items.length, overlap: [...new Set(overlap)].slice(0, 8), nOverlap: overlap.length, spill: spill.slice(0, 8), nSpill: spill.length, clip: clip.slice(0, 8), nClip: clip.length, small: small.slice(0, 6), nSmall: small.length };
  }, root);
}

async function audit(page, label, root, o = {}) {
  await page.waitForTimeout(o.wait || 450);
  const r = await page.evaluate((root) => {
    const st = document.getElementById('rn-stage'), S = st.getBoundingClientRect();
    const R = document.querySelector(root);
    if (!R) return { missing: true };
    const vis = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const name = (e) => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName) + (e.dataset && e.dataset.act ? `[${e.dataset.act}${e.dataset.arg ? '=' + e.dataset.arg : ''}]` : '');
    const out = [], miss = [], inner = [];
    for (const e of R.querySelectorAll('*')) {
      if (e.closest('svg') && e.tagName !== 'svg') continue;
      if (e.parentElement && e.parentElement.closest('.ts-card')) continue;   // 卡面内部的图层按卡窗裁切（人物图本身比卡大），只量卡本身
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      if (b.left < S.left - 1 || b.top < S.top - 1 || b.right > S.right + 1 || b.bottom > S.bottom + 1) out.push({ el: name(e), l: Math.round(b.left - S.left), t: Math.round(b.top - S.top) });
      const cs = getComputedStyle(e);
      if ((/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1)) inner.push(name(e));
    }
    for (const e of R.querySelectorAll('button[data-act], [data-act][role="button"]')) {
      const b = e.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !vis(e)) continue;
      let ok = false;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5]]) {
        const t = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (t && (t === e || e.contains(t))) { ok = true; break; }
      }
      if (!ok) { const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); miss.push({ el: name(e), by: t ? name(t) : null }); }
    }
    return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight, out: out.slice(0, 5), nOut: out.length, miss: miss.slice(0, 5), nMiss: miss.length, inner: inner.slice(0, 4) };
  }, root);
  if (r.missing) { check(`${TAG} ${label}：页面存在`, false, root); return; }
  check(`${TAG} ${label}：整页与面板都不滚动`, r.sw <= r.w && r.sh <= r.h && r.inner.length === 0, { sw: r.sw, sh: r.sh, inner: r.inner });
  check(`${TAG} ${label}：看得见的元素都在舞台内`, r.nOut === 0, r.out);
  check(`${TAG} ${label}：按钮都点得到`, r.nMiss === 0, r.miss);
  const t = await textAudit(page, root);
  check(`${TAG} ${label}：文字两两不相交（${t.n} 段）`, t.nOverlap === 0, t.overlap);
  check(`${TAG} ${label}：文字不超出所属容器`, t.nSpill === 0, t.spill);
  check(`${TAG} ${label}：没有被裁切 / 撑出的文字`, t.nClip === 0, t.clip);
  check(`${TAG} ${label}：正文字号 ≥ 15 设计像素`, t.nSmall === 0, t.small);
  const o2 = await textOverflow(page, root).catch((e) => [{ err: String(e) }]);
  check(`${TAG} ${label}：文字溢出体检（battle_lib.textOverflow）为 0`, !o2 || !o2.length, (o2 || []).slice(0, 4));
  if (!o.quick) {
    await page.waitForTimeout(700);
    const run2 = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    check(`${TAG} ${label}：静止后没有运行中的动画`, run2 === 0, run2);
  }
  await checkErrors(page, `${TAG} ${label}`);
}
/** 一个页签的每一页都体检一遍（逐页点"下一页"，最后翻回第 1 页）。shot = 第 1 页截图名。 */
async function auditPages(page, c, label, root, shot) {
  const pg = await pager(page);
  if (!pg) return;
  for (let i = 0; i < pg.pages; i++) {
    if (i > 0) await clickSel(page, `${root} [data-act="cxPage"][data-arg="1"]`);
    await audit(page, `${label} 第 ${i + 1}/${pg.pages} 页`, root, { quick: i > 0, wait: i > 0 ? 220 : 450 });
    if (shot && i === 0) await c.shot(`${TAG}_${shot}`);
    if (shot && i === pg.pages - 1 && i > 0) await c.shot(`${TAG}_${shot}_p${i + 1}`);
  }
  for (let i = 0; i < pg.pages - 1; i++) await clickSel(page, `${root} [data-act="cxPage"][data-arg="-1"]`);
  await page.waitForTimeout(150);
}
const tabOf = (page) => page.evaluate(() => { const p = document.querySelector('[data-ts="codex"]'); return p ? p.dataset.tab : null; });
const prog = (page) => page.evaluate(() => { const e = document.querySelector('[data-ts="codexProgress"]'); return e ? { got: +e.dataset.got, total: +e.dataset.total } : null; });
const pager = (page) => page.evaluate(() => { const e = document.querySelector('[data-ts="codexPager"]'); return e ? { page: +e.dataset.page, pages: +e.dataset.pages } : null; });
const cells = (page) => page.evaluate(() => [...document.querySelectorAll('[data-ts="codexCard"]')].map((e) => ({ id: e.dataset.id, on: e.dataset.on === '1', text: e.innerText })));

export default async function (page, c) {
  watchConsole(page);
  await page.evaluate((ids) => {
    localStorage.removeItem('ts_run_save_v1');
    let m = null; try { m = JSON.parse(localStorage.getItem('ts_run_meta_v1') || 'null'); } catch (e) { m = null; }
    m = m || { pts: 0, segs: 0, runs: 0, best: 0 };
    m.codex = { v: 1, ids };
    localStorage.setItem('ts_run_meta_v1', JSON.stringify(m));
  }, SEEN);
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });

  /* 1. 主页入口 */
  check(`${TAG} 启动进主菜单`, (await scr(page)) === 'title');
  const menu = await page.evaluate(() => [...document.querySelectorAll('[data-ts="runMenu"]')].map((e) => ({ k: e.dataset.k, t: e.innerText.replace(/\s+/g, ' ') })));
  const sumAll = CXN.codexSummary(U0);
  check(`${TAG} 主页菜单 5 项，第 4 项是星录`, menu.length === 5 && menu[3] && menu[3].k === 'codex', menu);
  check(`${TAG} 星录副标题 = 已录入 ${sumAll.got} / ${sumAll.total}`, menu[3] && menu[3].t.includes(`已录入 ${sumAll.got} / ${sumAll.total}`), menu[3]);
  const ov = await page.evaluate(() => { const a = [...document.querySelectorAll('.hv-item')].map((e) => e.getBoundingClientRect()), t = document.querySelector('.hv-title').getBoundingClientRect(); const hit = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom; return { items: a.some((p, i) => a.some((q, j) => i < j && hit(p, q))), title: a.some((p) => hit(p, t)) }; });
  check(`${TAG} 主页 5 项互不重叠、不压标题`, !ov.items && !ov.title, ov);
  await page.waitForTimeout(1600);   // 主页入场动画约 1.1 秒
  await c.shot(`${TAG}_title`);
  await clickSel(page, '[data-ts="runMenu"][data-k="codex"]');
  await page.waitForTimeout(400);
  check(`${TAG} 点"星录" → 图鉴页`, (await scr(page)) === 'codex' && (await tabOf(page)) === 'lutia');
  const scene = await page.evaluate(() => (window.__tsStage ? window.__tsStage.scene : null));
  check(`${TAG} 背景 = 全局舞台 page 场景（程序场景，不用生图）`, scene === 'page' || scene === null, scene);

  /* 2. 露缇亚页：角色信息 + 进度 + ？？？卡 */
  await page.waitForFunction(() => [...document.querySelectorAll('.cx-page img')].every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
  const info = await page.evaluate(() => { const L = document.querySelector('[data-ts="codexInfo"]'); const img = L && L.querySelector('.cx-art'); return { text: L ? L.innerText : '', art: img ? img.naturalWidth : 0 }; });
  const relicName = core.selectors.relicView(core.starterConfig('lutia').relics[0]).name;
  check(`${TAG} 角色信息：立绘已加载`, info.art > 0, info.art);
  check(`${TAG} 角色信息：定位 / 背景 / 起始遗物 / 起始牌组 / 流派`, info.text.includes('起始遗物') && info.text.includes(relicName) && info.text.includes('起始牌组 10 张') && info.text.includes('流星连斩') && info.text.includes('背景'), info.text.slice(0, 160));
  let p = await prog(page), e = expect('lutia');
  check(`${TAG} 露缇亚 已录入 ${e.got} / ${e.total}`, p && p.got === e.got && p.total === e.total, p);
  let cs = await cells(page);
  const locked = cs.filter((x) => !x.on), unlocked = cs.filter((x) => x.on);
  check(`${TAG} 第 1 页 14 张，已录入与？？？都有`, cs.length === 14 && locked.length > 0 && unlocked.length > 0, { n: cs.length, locked: locked.length });
  check(`${TAG} ？？？卡不露卡名、费用写 ?、效果写"在旅途中遇见后录入"`, locked.every((x) => !x.text.includes(core.CARDS[x.id].name) && x.text.includes('？？？') && x.text.includes('在旅途中遇见后录入')), locked.slice(0, 2));
  check(`${TAG} 已录入的卡显示卡名`, unlocked.every((x) => x.text.includes(core.CARDS[x.id].name)), unlocked.slice(0, 2));
  const frame = await page.evaluate(() => { const e = document.querySelector('[data-ts="codexCard"][data-on="0"] .ts-card'); return e ? { cls: e.className, win: !!e.querySelector('.ts-card-win'), art: [...e.querySelectorAll('.ts-card-em,.ts-card-figl')].filter((x) => getComputedStyle(x).display !== 'none').length } : null; });
  check(`${TAG} ？？？卡保留品级卡框与类型窗形，卡图藏起`, frame && /ts-r-(common|uncommon|rare)/.test(frame.cls) && /ts-t-/.test(frame.cls) && frame.win && frame.art === 0, frame);
  await auditPages(page, c, '露缇亚页', '.cx-page', 'lutia');
  // 点？？？卡 = 提示
  await clickSel(page, `[data-ts="codexCard"][data-id="${locked[0].id}"]`);
  await page.waitForTimeout(150);
  const toast = await page.evaluate(() => document.getElementById('rn-toast').textContent);
  check(`${TAG} 点？？？卡：提示"在旅途中遇见后录入"`, /在旅途中遇见后录入/.test(toast) && !(await page.evaluate(() => !!document.querySelector('[data-ts="codexDetail"]'))), toast);

  /* 3. 筛选 / 升级版 */
  await clickSel(page, '[data-act="cxSet"][data-arg="ft:attack"]');
  await page.waitForTimeout(150);
  cs = await cells(page);
  check(`${TAG} 筛选"攻击"：只剩攻击牌（含？？？）`, cs.length > 0 && cs.every((x) => core.CARDS[x.id].type === 'attack'), cs.map((x) => x.id));
  await auditPages(page, c, '筛选 攻击', '.cx-page', 'filter');
  await clickSel(page, '[data-act="cxSet"][data-arg="fr:rare"]');
  await audit(page, '筛选 攻击 + 稀有', '.cx-page', { quick: true });
  await clickSel(page, '[data-act="cxSet"][data-arg="fr:all"]');
  await clickSel(page, '[data-act="cxSet"][data-arg="ft:all"]');
  await clickSel(page, '[data-act="cxSet"][data-arg="fc:2"]');
  await page.waitForTimeout(150);
  cs = await cells(page);
  check(`${TAG} 筛选"费用 2"：只列已录入的 2 费卡`, cs.length > 0 && cs.every((x) => x.on && core.CARDS[x.id].cost === 2), cs.map((x) => x.id));
  await audit(page, '筛选 费用 2（只剩 1 张）', '.cx-page', { quick: true });
  await clickSel(page, '[data-act="cxSet"][data-arg="fc:3+"]');
  await audit(page, '筛选 费用 3+（可能为空）', '.cx-page', { quick: true });
  await c.shot(`${TAG}_empty`);
  await clickSel(page, '[data-act="cxSet"][data-arg="fc:all"]');
  await clickSel(page, '[data-ts="codexUp"]');
  await page.waitForTimeout(150);
  cs = await cells(page);
  check(`${TAG} 显示升级版：已录入的卡名带 +`, cs.filter((x) => x.on && core.CARDS[x.id].up).every((x) => x.text.includes(core.CARDS[x.id].name + '+')), cs.filter((x) => x.on).map((x) => x.text.slice(0, 12)));
  await auditPages(page, c, '显示升级版', '.cx-page', 'up');
  await clickSel(page, '[data-ts="codexUp"]');
  for (const k of ['cost', 'type']) { await clickSel(page, `[data-act="cxSet"][data-arg="sort:${k}"]`); await auditPages(page, c, '排序 ' + k, '.cx-page', null); }
  await clickSel(page, '[data-act="cxSet"][data-arg="sort:rarity"]');

  /* 4. 翻页：按钮 / 滚轮 / ← → */
  let pg = await pager(page);
  check(`${TAG} 露缇亚页需要翻页（${e.total} 张 / 每页 14）`, pg && pg.pages === Math.ceil(e.total / 14), pg);
  await clickSel(page, '[data-act="cxPage"][data-arg="1"]');
  await page.waitForTimeout(150);
  check(`${TAG} 下一页按钮`, (await pager(page)).page === 1);
  const g = await hitPoint(page, '[data-ts="codexGrid"]');
  await page.mouse.move(g.x, g.y);
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(350);
  check(`${TAG} 滚轮翻页`, (await pager(page)).page === Math.min(2, pg.pages - 1), await pager(page));
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  check(`${TAG} ← 翻页`, (await pager(page)).page === Math.min(2, pg.pages - 1) - 1, await pager(page));
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  check(`${TAG} 第一页夹住`, (await pager(page)).page === 0);

  /* 5. 卡牌详情 */
  await clickSel(page, '[data-ts="codexCard"][data-id="meteorSlash"]');
  await page.waitForTimeout(300);
  const det = await page.evaluate(() => { const d = document.querySelector('[data-ts="codexDetail"]'); return d ? { id: d.dataset.id, n: d.querySelectorAll('[data-ts="cardView"]').length, text: d.innerText } : null; });
  check(`${TAG} 点已录入的卡 → 详情：升级前 / 后 + 关键词 + 来源`, det && det.id === 'meteorSlash' && det.n === 2 && det.text.includes('关键词') && det.text.includes('来源'), det && { n: det.n, t: det.text.slice(0, 80) });
  await audit(page, '卡牌详情', '#rn-ovl');
  await c.shot(`${TAG}_detail`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(`${TAG} Esc 只关详情，留在图鉴`, !(await page.evaluate(() => !!document.querySelector('[data-ts="codexDetail"]'))) && (await scr(page)) === 'codex');

  /* 6. 其它页签 */
  for (const k of ['gunner', 'common', 'duo']) {
    await clickSel(page, `[data-ts="codexTab"][data-k="${k}"]`);
    await page.waitForTimeout(300);
    p = await prog(page); e = expect(k);
    check(`${TAG} 页签 ${k}：已录入 ${e.got} / ${e.total}`, (await tabOf(page)) === k && p && p.got === e.got && p.total === e.total, p);
    await auditPages(page, c, '页签 ' + k, '.cx-page', k);
  }
  await clickSel(page, '[data-ts="codexTab"][data-k="nova"]');
  await page.waitForTimeout(300);
  const nova = await page.evaluate(() => ({ locked: !!document.querySelector('[data-ts="codexLocked"]'), cells: document.querySelectorAll('[data-ts="codexCard"]').length, text: document.querySelector('.cx-page').innerText }));
  check(`${TAG} 诺瓦页：锁定、剪影 + 稍后开放、没有卡格`, nova.locked && nova.cells === 0 && nova.text.includes('稍后开放'), nova.cells);
  await audit(page, '诺瓦页', '.cx-page');
  await c.shot(`${TAG}_nova`);

  /* 7. 新录入一张 → 计数 +1（合计也 +1） */
  await clickSel(page, '[data-ts="codexTab"][data-k="lutia"]');
  const before = await prog(page), sum0 = await page.evaluate(() => +document.querySelector('[data-ts="codexSum"]').dataset.got);
  await page.evaluate(async () => { const m = await import('/src/run/codex.js'); m.seeCards(['auroraPierce']); window.__run.app.render(); });
  await page.waitForTimeout(200);
  const after = await prog(page), sum1 = await page.evaluate(() => +document.querySelector('[data-ts="codexSum"]').dataset.got);
  check(`${TAG} 录入一张新卡：本页 +1、合计 +1`, after.got === before.got + 1 && sum1 === sum0 + 1, { before, after, sum0, sum1 });

  /* 8. 返回主页 */
  await clickSel(page, '.rn-back [data-act="go"]');
  await page.waitForTimeout(300);
  check(`${TAG} 返回主页`, (await scr(page)) === 'title');

  /* 9. 局内入口：营地页头像小卡 → 覆盖层（停在 2P 的页签）*/
  const j = await page.evaluate(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    const k = run.map.nodes.find((n) => run.map.type[n] === 'C');
    A.startRun(run);
    if (k) { flow.enterNode(run, k, A); A.render(); }
    return A.screenName();
  });
  check(`${TAG} 局内：进营地页`, j === 'camp', j);
  await page.waitForTimeout(400);
  await clickSel(page, '.pg-badges .sm-badge[data-team="p2"]');
  await page.waitForTimeout(250);
  await clickSel(page, '.pg-badges .sm-team[data-for="p2"] [data-ts="codexOpen"]');
  await page.waitForTimeout(300);
  const ovs = await page.evaluate(() => { const p = document.querySelector('#rn-ovl [data-ts="codex"]'); return p ? { mode: p.dataset.mode, tab: p.dataset.tab } : null; });
  check(`${TAG} 头像小卡"星录" → 覆盖层，停在菲儿页签`, ovs && ovs.mode === 'ov' && ovs.tab === 'gunner', ovs);
  await auditPages(page, c, '局内覆盖层', '#rn-ovl', 'ov');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  check(`${TAG} 覆盖层里 → 翻页`, (await pager(page)).page === 1, await pager(page));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(`${TAG} Esc 关覆盖层，回到营地`, !(await page.evaluate(() => !!document.querySelector('#rn-ovl [data-ts="codex"]'))) && (await scr(page)) === 'camp');

  /* 10. 地图头像小卡同样有入口 */
  await page.evaluate(() => { const A = window.__run.app; A.run.steps = []; A.run.step = null; A.render(); });
  await page.waitForTimeout(600);
  await clickSel(page, '.sm-badge[data-act="mapTeam"][data-arg="p1"]');
  await page.waitForTimeout(250);
  await clickSel(page, '.sm-team[data-for="p1"] [data-ts="codexOpen"]');
  await page.waitForTimeout(300);
  const ovm = await page.evaluate(() => { const p = document.querySelector('#rn-ovl [data-ts="codex"]'); return p ? p.dataset.tab : null; });
  check(`${TAG} 地图头像小卡"星录" → 覆盖层，停在露缇亚页签`, ovm === 'lutia', ovm);
  await page.keyboard.press('Escape');
  await checkErrors(page, `${TAG} 局内入口`);

  /* 11. ?codex=all 全解锁 */
  const u = new URL(page.url());
  await page.goto(u.origin + u.pathname + '?codex=all');
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await clickSel(page, '[data-ts="runMenu"][data-k="codex"]');
  await page.waitForTimeout(400);
  const sAll = await page.evaluate(() => { const e = document.querySelector('[data-ts="codexSum"]'); return { got: +e.dataset.got, total: +e.dataset.total, lock: document.querySelectorAll('[data-ts="codexCard"][data-on="0"]').length }; });
  check(`${TAG} ?codex=all：全部已录入、没有？？？卡`, sAll.got === sAll.total && sAll.total === sumAll.total && sAll.lock === 0, sAll);
  // 全解锁时每个页签每一页（全是真卡面）+ 每个页签挑一张看详情（含没有升级版的诅咒）
  for (const k of ['lutia', 'gunner', 'common', 'duo']) {
    await clickSel(page, `[data-ts="codexTab"][data-k="${k}"]`);
    await auditPages(page, c, '全解锁 ' + k, '.cx-page', 'all_' + k);
  }
  for (const id of ['fullMoon', 'heartBlast', 'curse1', 'twinBarrier', 'guardStar']) {
    const tab = { fullMoon: 'lutia', heartBlast: 'gunner', curse1: 'common', twinBarrier: 'duo', guardStar: 'common' }[id];
    await clickSel(page, `[data-ts="codexTab"][data-k="${tab}"]`);
    await page.waitForTimeout(150);
    let found = false;
    for (let i = 0; i < 4 && !found; i++) { found = !!(await hitPoint(page, `[data-ts="codexCard"][data-id="${id}"]`)); if (!found) await clickSel(page, '[data-act="cxPage"][data-arg="1"]'); }
    await clickSel(page, `[data-ts="codexCard"][data-id="${id}"]`);
    await page.waitForTimeout(250);
    check(`${TAG} 详情 ${id} 打开`, await page.evaluate((id) => { const d = document.querySelector('[data-ts="codexDetail"]'); return !!d && d.dataset.id === id; }, id));
    await audit(page, '详情 ' + id, '#rn-ovl', { quick: true });
    await c.shot(`${TAG}_detail_${id}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  await checkErrors(page, `${TAG} ?codex=all`);
}
