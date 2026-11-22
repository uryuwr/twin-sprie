/* 归途星图（局外成长）界面 + 选角页的进阶选择（局外成长岗 2026-11-21）。规则数据全部来自 src/run/meta.js（解锁表、四段、外观）
 * 与 src/run/ascension.js（进阶表）；本文件只渲染、只经 flow.loadMeta / saveMeta 读写局外存档。
 *   左：星盘四段归途（段名 = 四颗星球，点亮 = 首次打倒那一幕的首领），盘心星图点 + 距下一档。
 *   右：四个页签 —— 解锁（固定顺序的解锁表）/ 归途（每段的同伴与前人的线索、诺瓦条件）/ 进阶（13 级逐条 + 记录）/ 外观（星盘配色、主页星空）。
 *   不滚动：每个页签一屏放下（解锁 10 行、进阶 13 行用紧凑行）。 */
import * as core from '../core/index.js';
import * as flow from '../run/flow.js';
import { esc, btn, ic } from '../run/ui/widgets.js';
import { svg as isvg } from '../ui/icons.js';
import { SEGMENTS, UNLOCKS, unlockedIds, nextUnlock, DIAL_SKINS, dialSkinsOpen, skiesOpen, cosmetic, NOVA_RULE, novaUnlocked, PTS, unlockById } from '../run/meta.js';
import { ASC_LEVELS, MAX_ASC, ascMods, ascPtsMult } from '../run/ascension.js';
import { actOf } from '../run/acts.js';

const back = (to) => `<div class="rn-back">${btn('返回', 'go', to, { icon: 'arrowL', sm: true })}</div>`;
const KIND_ICON = { cards: 'deck', relics: 'relic', supply: 'n-chest', events: 'n-unknown', cos: 'settings' };
const SKY_NAME = { 1: '翠澜星', 2: '暮阶星', 3: '渊冰星', 4: '织星者核心' };

/** 外观落到页面：星盘配色写在根元素 data-ts-dial（CSS 只换已有色令牌，src/run/ui/meta.css）。启动时和改外观时各调一次。 */
export function applyCosmetic(doc = globalThis.document) {
  if (!doc || !doc.documentElement) return;
  const c = cosmetic(flow.loadMeta());
  if (doc.documentElement.dataset.tsDial !== c.dial) doc.documentElement.dataset.tsDial = c.dial;
}
/** 主页星空（按幕色板，title_dial 的 home 场景参数 act）。 */
export const homeSky = () => cosmetic(flow.loadMeta()).sky;

/* ---------- 左：星盘四段 ---------- */
const MCX = 470, MCY = 500, MR = 270;
function metaDial(m) {
  const pt = (r, a) => [MCX + r * Math.cos(a * Math.PI / 180), MCY + r * Math.sin(a * Math.PI / 180)].map((v) => v.toFixed(1));
  const arc = (r, a0, a1) => { const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1); return `M${x0},${y0}A${r},${r} 0 0 1 ${x1},${y1}`; };
  let ticks = '';
  for (let a = 0; a < 360; a += 6) { const [x0, y0] = pt(206, a), [x1, y1] = pt(a % 30 ? 214 : 222, a); ticks += `M${x0},${y0}L${x1},${y1}`; }
  const segs = SEGMENTS.map((S, i) => {
    const a0 = -135 + i * 90 + 6, a1 = a0 + 78, mid = (a0 + a1) / 2, lit = i < m.segs, [sx, sy] = pt(MR, mid), [lx, ly] = pt(MR + 46, mid);
    const star = `M${sx},${(+sy - 11).toFixed(1)}L${(+sx + 3).toFixed(1)},${(+sy - 3).toFixed(1)}L${(+sx + 11).toFixed(1)},${sy}L${(+sx + 3).toFixed(1)},${(+sy + 3).toFixed(1)}L${sx},${(+sy + 11).toFixed(1)}L${(+sx - 3).toFixed(1)},${(+sy + 3).toFixed(1)}L${(+sx - 11).toFixed(1)},${sy}L${(+sx - 3).toFixed(1)},${(+sy - 3).toFixed(1)}Z`;
    return `<g class="mt-seg${lit ? ' is-lit' : ''}" data-seg="${i}"><path class="g" d="${arc(MR, a0, a1)}"/><path class="l" d="${arc(MR, a0, a1)}"/><path class="st" d="${star}"/>`
      + `<text x="${lx}" y="${(+ly + 6).toFixed(1)}">${lit ? S.name : '？'}</text></g>`;
  }).join('');
  return `<svg class="mt-dial" viewBox="0 0 1600 900" aria-hidden="true"><circle class="o" cx="${MCX}" cy="${MCY}" r="${MR + 18}"/><circle class="o2" cx="${MCX}" cy="${MCY}" r="${MR - 18}"/>`
    + `<path class="tk" d="${ticks}"/><circle class="i" cx="${MCX}" cy="${MCY}" r="150"/>${segs}</svg>`;
}

/* ---------- 右：页签 ---------- */
const TABS = [['unl', '解锁'], ['seg', '归途'], ['asc', '进阶'], ['cos', '外观']];
function tabUnlocks(m) {
  const got = new Set(unlockedIds(m)), nx = nextUnlock(m);
  return UNLOCKS.map((u) => {
    const on = got.has(u.id), isNext = nx && nx.id === u.id, isNew = on && !(m.known || []).includes(u.id);
    const st = on ? `${ic('check', 16)}已解锁` : `${u.pts} 点`;
    return `<div class="mt-urow${on ? ' is-on' : ''}${isNext ? ' is-next' : ''}" data-ts="metaUnlock" data-id="${u.id}"><span class="mt-uic">${isvg(KIND_ICON[u.kind] || 'relic', { size: 22 })}</span>`
      + `<div class="mt-utx"><b>${esc(u.name)}${isNew ? '<em class="mt-new">新</em>' : ''}</b><span>${esc(u.text)}</span></div><i>${st}</i></div>`;
  }).join('');
}
function tabSegs(m) {
  const rows = SEGMENTS.map((S) => {
    const lit = m.segs >= S.seg, here = !!actOf(S.act) && actOf(S.act).n === S.act;
    const comp = S.companion ? (lit ? `同伴 · ${S.compName}：之后到这颗星球着陆时多翻出一件物资（4 → 5）` : `同伴：首次打倒${S.name}的守门者后结识`) : (lit ? '结局插画与尾声已收入' : '首次走完四幕后：结局插画与尾声');
    return `<div class="mt-srow${lit ? ' is-lit' : ''}" data-ts="metaSeg" data-seg="${S.seg}"><span class="mt-sn">${S.seg}</span><div class="mt-stx"><b>${esc(S.name)}${lit ? '' : here ? '' : '（开发中）'}</b>`
      + `<span>${esc(comp)}</span><q>${lit ? esc(S.clue) : '？？？（点亮这一段后读到前人的线索）'}</q></div></div>`;
  }).join('');
  const nova = novaUnlocked(m, core.CHARACTERS.nova && core.CHARACTERS.nova.poolReady);
  return rows + `<div class="mt-srow is-nova${nova ? ' is-lit' : ''}"><span class="mt-sn">${ic(nova ? 'check' : 'lock', 18)}</span><div class="mt-stx"><b>诺瓦 · 观星庭星图师</b><span>${esc(nova ? '已解锁：选角页可以选诺瓦' : NOVA_RULE.text)}</span></div></div>`;
}
function tabAsc(m) {
  const rec = m.ascRec || {};
  const head = m.ascMax ? `已开放进阶 1–${m.ascMax}（共 ${MAX_ASC} 级，每一级叠加前面所有级）` : '首次通关后开放进阶 1；在进阶 N 通关 → 开放 N + 1';
  const rows = ASC_LEVELS.map((L) => {
    const open = L.n <= m.ascMax, r = rec[L.n];
    const mark = r && r.wins ? `${ic('check', 14)}通关 ${r.wins}` : r ? `${r.runs} 局` : open ? '已开放' : '';
    return `<div class="mt-arow${open ? ' is-open' : ''}" data-ts="metaAsc" data-n="${L.n}" title="${esc(L.name + '：' + L.text)}"><span class="mt-an">${L.n}</span><b>${esc(L.name)}</b><span>${esc(L.text)}</span><i>${mark}</i></div>`;
  }).join('');
  return `<p class="mt-ahead">${esc(head)}</p>${rows}`;
}
function tabCos(m) {
  const c = cosmetic(m), dials = dialSkinsOpen(m), skies = skiesOpen(m);
  const chip = (act, arg, on, open, label, lockTxt) => `<button type="button" class="ui-b2 mt-chip${on ? ' is-on' : ''}${open ? '' : ' is-off'}" data-act="${act}" data-arg="${arg}"${open ? '' : ` data-off="${esc(lockTxt)}"`}>${on ? ic('check', 16) : open ? '' : ic('lock', 16)}<span>${esc(label)}</span></button>`;
  const dRow = DIAL_SKINS.map((s) => { const u = s.unlock && unlockById(s.unlock); return chip('cosDial', s.id, c.dial === s.id, dials.includes(s.id), s.name, u ? `星图点 ${u.pts} 解锁` : ''); }).join('');
  const sRow = [1, 2, 3, 4].map((a) => chip('cosSky', a, c.sky === a, skies.includes(a), SKY_NAME[a], `点亮归途星图第 ${a} 段（${SKY_NAME[a]}）后解锁`)).join('');
  return `<div class="mt-cos"><b>星盘配色</b><span>主页星盘仪与归途星图的金线</span><div class="mt-chips">${dRow}</div></div>`
    + `<div class="mt-cos"><b>主页星空</b><span>主菜单背后的星空换成点亮过的星球色调</span><div class="mt-chips">${sRow}</div></div>`;
}

export const meta = {
  scene: 'homestill',   // 主页同一片深空的静帧版（src/render/stage.js；页面静止时零动画帧，UI 美术 2026-11-21）
  sceneParams: () => ({ act: homeSky(), V: [MCX, MCY], L: [-60, -100], dial: [MCX, MCY, MR + 30], plate: 230, lens: 1, halo: 1, stand: [0, 0, 0, 0] }),
  render(A) {
    const m = flow.loadMeta(), nx = nextUnlock(m), tab = (A.menu && A.menu.metaTab) || 'unl';
    const body = tab === 'seg' ? tabSegs(m) : tab === 'asc' ? tabAsc(m) : tab === 'cos' ? tabCos(m) : tabUnlocks(m);
    const tabs = TABS.map(([k, n]) => `<button type="button" class="ui-b2 mt-tab${k === tab ? ' is-on' : ''}" data-act="metaTab" data-arg="${k}"><span>${n}</span></button>`).join('');
    return `<div class="rn-pagebg mt-bg"></div>${back('title')}<div class="mt-head"><h2 class="ui-t-page">归途星图</h2><p>局外成长 · 解锁的是选项，不是数值</p></div>
${metaDial(m)}<div class="mt-core" data-ts="runMeta"><span class="ui-t-eyebrow">星图点</span><b class="ui-num">${m.pts}</b><small>${nx ? `下一档「${esc(nx.name)}」还差 ${nx.pts - m.pts} 点` : '解锁表已全部开放'}</small><small>已玩 ${m.runs} 局 · 通关 ${m.wins} 次 · 点亮 ${m.segs} / 4 段</small></div>
<div class="mt-panel ui-p1" data-tab="${tab}"><div class="mt-tabs">${tabs}</div><div class="mt-body">${body}</div>
<p class="mt-rule">星图点：每层 +${PTS.floor} · 精英 +${PTS.elite} · 首领 +${PTS.boss} · 首次点亮一段 +${PTS.firstSeg} · 通关 +${PTS.clear} · 进阶每级 +5% · 失败也按走到哪里给</p>
<div class="mt-acts">${btn('清空局外进度（原型调试）', 'metaReset', null, { sm: true })}</div></div>`;
  },
  after() {
    // 看过解锁页 = 这些"新"已经展示过（只在有新解锁时写一次存档）
    const m = flow.loadMeta(), got = unlockedIds(m), fresh = got.filter((id) => !(m.known || []).includes(id));
    if (fresh.length) { m.known = (m.known || []).concat(fresh); flow.saveMeta(m); }
  },
  act: {
    go(A, to) { A.go(to); },
    metaTab(A, k) { A.menu.metaTab = k; A.render(); },
    cosDial(A, id) { const m = flow.loadMeta(); if (!dialSkinsOpen(m).includes(id)) return; m.cos = Object.assign({}, m.cos, { dial: id }); flow.saveMeta(m); applyCosmetic(); A.render(); },
    cosSky(A, a) { const m = flow.loadMeta(); if (!skiesOpen(m).includes(+a)) return; m.cos = Object.assign({}, m.cos, { sky: +a }); flow.saveMeta(m); A.render(); },
    metaReset(A) { const m = flow.loadMeta(); flow.saveMeta({ pts: 0, segs: 0, runs: 0, best: 0, codex: m.codex }); applyCosmetic(); A.render(); },
  },
};

/* ---------- 选角页的进阶选择（单人在出发按钮左边；局域网只有主机能改，搭档看到主机选的级）---------- */
/** 当前选的进阶（A.menu.asc；第一次进选角页时停在上一局选的级）。 */
export function pickedAsc(A) {
  const m = flow.loadMeta();
  if (!m.ascMax) return 0;
  if (A.menu.asc == null) A.menu.asc = Math.min(m.ascLast || 0, m.ascMax);
  return Math.max(0, Math.min(m.ascMax, A.menu.asc | 0));
}
/** 进阶选择条的 HTML（没开放进阶时为空串）。off = 不能改时的原因（局域网客户端）。 */
export function ascPickerHTML(A, off) {
  const m = flow.loadMeta();
  if (!m.ascMax) return '';
  const a = pickedAsc(A), L = a ? ASC_LEVELS[a - 1] : null;
  const arrow = (act, dir, dis) => `<button type="button" class="ui-b2 sl-ascb" data-act="${act}"${off || dis ? ` data-off="${esc(off || (dir < 0 ? '已经是普通难度' : `最高只开放到进阶 ${m.ascMax}`))}"` : ''}>${ic(dir < 0 ? 'arrowL' : 'arrowR', 18)}</button>`;
  return `<div class="sl-asc ui-p1" data-ts="ascPick" data-asc="${a}">${arrow('ascDown', -1, a <= 0)}<div class="sl-asct"><b>${a ? `进阶 ${a}` : '普通难度'}</b><span>${a ? esc(`本级：${L.name}（叠加第 1–${a} 级）`) : esc(`已开放进阶 1–${m.ascMax}`)}</span></div>${arrow('ascUp', 1, a >= m.ascMax)}</div>`;
}
export const ascActs = {
  ascDown(A) { A.menu.asc = Math.max(0, pickedAsc(A) - 1); A.render(); },
  ascUp(A) { const m = flow.loadMeta(); A.menu.asc = Math.min(m.ascMax, pickedAsc(A) + 1); A.render(); },
};

/* ---------- 结算页「账」：星图点明细 + 进阶 + 这一局带来的局外变化（steps.js result 调用）---------- */
export function resultAccountHTML(run, R) {
  const S = run.st, cleared = R.cleared != null ? R.cleared : (R.win ? 1 : 0), first = R.firstSegs != null ? R.firstSegs : (R.first ? 1 : 0), rep = R.meta || {};
  const row = (k, v) => `<span>${k}</span><b>${v}</b>`;
  const rows = [row('走过的层数 ×1', R.floors), row('精英 ×3', S.elites * 3), row('首领 ×10', cleared * 10), row('首次点亮归途星图 ×10', first * 10)];
  if (R.allClear) rows.push(row('通关', '+' + PTS.clear));
  // R.ptsAsc = 本局点 − 基础点，含"进阶加成"和"最少 PTS.min 点"的保底两部分：分开列，账面各行加起来才等于本局星图点
  const ascPart = !R.asc ? 0 : R.ptsBase != null ? Math.floor(R.ptsBase * ascPtsMult(R.asc)) - R.ptsBase : (R.ptsAsc || 0), minPart = R.ptsBase != null ? (R.ptsAsc || 0) - ascPart : 0;
  if (R.asc) rows.push(row(`进阶 ${R.asc} 加成（+${R.asc * 5}%）`, '+' + ascPart));
  if (minPart > 0) rows.push(row(`保底（每局至少 ${PTS.min} 点）`, '+' + minPart));
  rows.push(`<span><b>本局星图点</b></span><b class="rn-big">${R.pts}</b>`);
  const news = [];   // 最要紧的排前面（只显示 4 条）：开放进阶、诺瓦、点亮的段、解锁
  if (rep.ascOpened) news.push(`开放进阶 ${rep.ascOpened}`);
  if (rep.novaOpened) news.push('诺瓦可以选了');
  for (const s of rep.segsLit || []) { const g = SEGMENTS[s - 1]; if (g) news.push(`点亮「${g.name}」${g.companion ? `，结识${g.compName}` : ''}`); }
  for (const id of rep.unlocked || []) { const u = unlockById(id); if (u) news.push(`解锁「${u.name}」`); }
  return `<div class="rn-panel rn-res-box" data-ts="runAccount"><h3>账${R.asc ? ` · 进阶 ${R.asc}` : ''}</h3><div class="rn-stat">${rows.join('')}</div>`
    + (news.length ? `<p class="rn-res-unl" data-ts="runNews">${esc(news.slice(0, 4).join('；'))}${news.length > 4 ? ' …' : ''}（详见归途星图）</p>` : '') + '</div>';
}
/** 虫洞过场的回血说明（进阶 5 起不回满）；不受影响时返回 ''。 */
export const ascWormNote = (run) => { const w = ascMods(run && run.asc).wormPct; return w < 1 ? `进阶 ${run.asc}：穿越只回已损失生命的 ${Math.round(w * 100)}%` : ''; };
