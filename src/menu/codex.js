/* 星录：角色信息 + 卡牌图鉴（玩法系统 + UI 前端 2026-11-21；设计 doc/twin-spire/design/角色与图鉴_v1.md【暂定·待制作人确认】）。
 * 两个入口共用一套渲染：
 *   - 主页星盘仪菜单"星录" → 菜单界面 codex（A.menu 存页签 / 筛选 / 页码）；背景 = 全局舞台 page 场景（app.js 切，和主页同一家族，不用生图）。
 *   - 局内头像徽章小卡的"星录" → 覆盖层 A.ov = {t: 'codex', …}（盖在当前页上，Esc 关）；打开时直接停在那名角色的页签。
 * 页签：露缇亚 / 菲尔 / 诺瓦（锁定：剪影 + 稍后开放）/ 通用 / 双人 / 敌人（版式另见 codex_enemy.js：目录条 + 一种一页，立像是烘焙好的静帧）。
 * 版式（1600×900，一屏放下，不滚动）：左 = 角色信息瓷面板（立绘、定位、背景、起始遗物、起始牌组、流派）；
 *   右上 = 进度 + 筛选（瓷面板）；右下 = 卡牌网格 7 × 2 = 14 张一页，直接放在场景上；翻页 = 按钮 / 滚轮 / ← →。
 * 卡面一律用游戏卡面组件 buildCard（经 widgets.cardHTML，悬停 = 和全场一样的关键词浮签）；点一张已录入的卡 = 详情覆盖层
 *   {t: 'cxCard'}（大图 + 升级前 / 后 + 关键词 + 来源；Esc 只关这一层）。未录入 = 品级卡框 + 类型窗形 + "？？？"，点了贴提示。
 * 性能：只在操作后整屏重写（app.js 的 render / renderOv），无 rAF、无常驻计时器；滚轮翻页节流 280ms（只记时间戳）。 */
import * as core from '../core/index.js';
import { esc, btn, cardHTML } from '../run/ui/widgets.js';
import { PORTRAIT, bustHTML } from '../run/ui/portraits.js';
import { startConfig, cardName, relicDef, cardDef, cardKeywords, upText, typeName, rarityName, plainText, OWNER_NAME } from '../run/core_adapter.js';
import { svg as isvg, relicIcon, ICONS } from '../ui/icons.js';
import { buildCard } from '../battle/cards/card.js';
import { codexTabs, tabOf, tabCards, filterSort, progressOf, unlockedSet, codexSummary, sourceText } from '../run/codex.js';
import { CODEX_CHARS, CODEX_GROUPS } from '../run/data/codex_text.js';
import { cstSVG, cstStars, cardCst } from '../ui/constellations.js';
import { enemyPageHTML, enemySumHTML, enemyView, enemyFlip } from './codex_enemy.js';
import { itemsPageHTML, itemsSumHTML } from './codex_items.js';
import { itemIcon } from '../ui/items.js';
import { relicsPageHTML, relicsSumHTML, relicPages } from './codex_relic.js';   // 遗物页（2026-11-22）   // 星露（v1.8 一次性道具，2026-11-22）   // 敌人页（2026-11-21，方案 C 图志页）
import { skinsPageHTML, skinsSumHTML, skinsPages } from './codex_skins.js';   // 卡面收藏（星绘卡面，2026-11-22）
import { toggleSkinUse, skinOwned, skinChipHTML } from '../run/ui/skin_ui.js';
import { setSkinAuto, migrateSkins } from '../run/skins.js';
import * as flow from '../run/flow.js';

export const CX_PER = 14;           // 7 × 2
const COLS = 7, CS = 0.8;           // 卡缩放：168×236 → 134×189
const CW = Math.round(168 * CS), CH = Math.round(236 * CS);
const RORD = core.RARITY_ORDER;
const ICON_CODEX = () => (ICONS.codex ? 'codex' : 'info');
const LOCK_TIP = '尚未录入：在旅途中遇见后录入（奖励、商店、事件里出现过一次就算）';

/* ---------- 状态 ---------- */
/** 新的图鉴状态（页签 / 筛选 / 排序 / 升级开关 / 页码）。 */
export function cxState(tab) {
  const t = tabOf(tab) ? tab : 'lutia';
  return { tab: t, page: 0, ft: 'all', fr: 'all', fc: 'all', fs: 'all', sort: 'rarity', up: false, ea: 1, es: null };   // ea / es：敌人页的幕与当前条目
}
/** 当前筛选下的卡（网格、滚轮翻页、单测共用一处，免得页数各算各的）。fs = 流派星座（流派星座 v1，2026-11-21）：
 *  和费用筛选同一口径，只列已录入的卡——未录入的卡卡面不画星座徽章，筛一下就知道它属于哪个流派会泄露信息。 */
export function cxList(t, st, U) {
  const list = filterSort(tabCards(t.k), st, U);
  if (!st.fs || st.fs === 'all') return list;
  return list.filter((id) => U.has(id) && cardCst(id).some((c) => c.code === st.fs));
}
/** 当前生效的图鉴状态：覆盖层优先，其次是菜单界面。都不是返回 null。 */
function activeState(A) {
  if (A.ov && A.ov.t === 'codex') return A.ov;
  if (!A.ov && typeof A.screenName === 'function' && A.screenName() === 'codex') return A.menu.cx || (A.menu.cx = cxState());
  return null;
}
const rerender = (A) => { if (A.ov) A.renderOv(); else A.render(); };

/* ---------- 卡格 ---------- */
const lockCache = new Map();
/** 未录入的卡：同一张卡面组件，名字 / 费用 / 效果都是"？？？"，只留品级卡框与类型窗形；卡窗里压暗 + 一枚问号。 */
function lockedCardHTML(c, s) {
  const key = c.type + '|' + c.rarity + '|' + (c.duo ? 1 : 0) + '|' + s;
  const hit = lockCache.get(key);
  if (hit) return hit;
  const view = { id: 'cx-lock-' + c.type, name: '？？？', type: c.type, rarity: c.rarity, duo: !!c.duo, starter: false, cost: '?', text: '在旅途中遇见后录入', kw: [] };
  let inner = '';
  try { inner = buildCard(document, view, { size: 'hand' }, { RARITY: core.RARITY, CARD_TYPES: core.CARD_TYPES, CARDS: {} }).root.outerHTML; } catch (e) { inner = '<div class="ts-card">？？？</div>'; }
  const w = Math.round(168 * s), h = Math.round(236 * s);
  const html = `<div class="rn-cw cx-lockcard" style="width:${w}px;height:${h}px"><div class="rn-cw-in" style="transform:scale(${s})">${inner}<i class="cx-q" aria-hidden="true">？</i></div></div>`;
  lockCache.set(key, html);
  return html;
}
function cellHTML(id, on, st, ch) {
  const c = core.CARDS[id];
  if (!on) return `<div class="cx-cell is-lock" data-ts="codexCard" data-id="${esc(id)}" data-on="0" data-off="${esc(LOCK_TIP)}">${lockedCardHTML(c, CS)}</div>`;
  const up = !!(st.up && c.up);
  return `<div class="cx-cell" role="button" data-act="cxCard" data-arg="${esc(id)}" data-ts="codexCard" data-id="${esc(id)}" data-on="1" title="点开看大图">${cardHTML(id, up, { s: CS, ch })}</div>`;
}

/* ---------- 左栏：角色信息 / 分组说明 ---------- */
/** 起始牌组：一行只读文字（"打击 ×4 · 防御 ×2 · …"）；同样的卡在右边网格里可以点开看大图（命中区 134×189 ≥ 64）。 */
function deckLine(ch) {
  const cfg = startConfig(ch), cnt = new Map();
  for (const id of cfg.deck) cnt.set(id, (cnt.get(id) || 0) + 1);
  return [...cnt].map(([id, n]) => `<span class="cx-dk">${esc(cardName(id))}${n > 1 ? `<i> ×${n}</i>` : ''}</span>`).join('<i class="cx-dot"> · </i>');
}
/* 左栏的竖向预算（设计像素，面板 760 高、内宽 428）：内边距 24 + 头部 176 + 遗物 ≈ 76 + 背景 3 行 ≈ 111 + 起始牌组 2 行 ≈ 85
 *   + 流派 3 × 2 行 ≈ 185 + 间距 4 × 12 + 内边距 24 ≈ 730。文案长度按这个预算写（codex_text.js 文件头），超了由 codex 场景的溢出断言报出来。 */
function charPanel(t, st) {
  const k = t.k, T = CODEX_CHARS[k] || {}, P = PORTRAIT[k] || {};
  const art = P.card ? `<img class="cx-art" src="${P.card}" alt="" draggable="false">` : '';
  if (t.locked) {
    return `<div class="cx-left ui-p1 is-lock" data-ts="codexInfo" data-tab="${k}"><div class="cx-port is-lock">${art}<span class="cx-lock">${isvg('locked', { size: 32 })}</span></div>
<div class="cx-id"><b class="cx-name">${esc(t.name)}</b><span class="cx-role">${esc(T.role || '')}</span><span class="ui-p3 cx-soon"><span>${esc(T.lock || '稍后开放')}</span></span></div>
<p class="cx-bio">${esc(T.pos || '')}</p></div>`;
  }
  const cfg = startConfig(k), rid = cfg.relics[0], r = rid ? relicDef(rid) : null;
  // 流派一节 = 星座筛选（流派星座 v1）：整行是按钮（≥ 64 高，不用外扩命中区：行距只有 6，外扩会叠到邻行），左边是这个流派的星座；再点一次取消
  const flows = (T.flows || []).map(([code, name, txt]) => (cstStars(code).length
    ? `<button type="button" class="cx-flow cst-f${st && st.fs === code ? ' is-on' : ''}" data-act="cxSet" data-arg="fs:${esc(code)}" data-ts="codexFlow" data-code="${esc(code)}" aria-pressed="${st && st.fs === code ? 'true' : 'false'}" title="只看这个星座的卡（再点取消）"><span class="cst-fg">${cstSVG(code, { size: 34 })}</span><p><b>${esc(name)}</b><span>${esc(txt)}</span></p></button>`
    : `<div class="cx-flow"><span class="cx-fcode">${esc(code)}</span><p><b>${esc(name)}</b><span>${esc(txt)}</span></p></div>`)).join('');
  return `<div class="cx-left ui-p1" data-ts="codexInfo" data-tab="${k}">
<div class="cx-top"><div class="cx-port">${art}</div><div class="cx-id"><b class="cx-name">${esc(t.name)}</b><span class="cx-role">${esc(T.role || '')}</span><p class="cx-pos">${esc(T.pos || '')}</p></div></div>
${r ? `<div class="cx-relic" data-tipr="${esc(rid)}"><span class="cx-relic-ic">${relicIcon(rid, { size: 32, rarity: r.rarity || 'common' })}</span><div class="cx-relic-b"><span class="cx-relic-n"><b>${esc(r.name)}</b><span class="cx-k">起始遗物</span></span><span class="cx-relic-t">${esc(r.text)}</span></div></div>` : ''}
<div class="cx-sec"><span class="cx-k">背景</span><p class="cx-bio">${esc(T.bio || '')}</p></div>
<div class="cx-sec"><span class="cx-k">起始牌组 ${cfg.deck.length} 张</span><p class="cx-deck">${deckLine(k)}</p></div>
<div class="cx-sec"><span class="cx-k">流派 · 点星座筛选</span>${flows}</div></div>`;
}
function groupPanel(t) {
  const G = CODEX_GROUPS[t.k], share = t.k === 'duo' ? core.REWARD.sources.duo : core.REWARD.sources.colorless;
  const sample = t.k === 'duo' ? tabCards('duo')[0] : 'strike';
  return `<div class="cx-left ui-p1 is-group" data-ts="codexInfo" data-tab="${t.k}">
<div class="cx-gh"><span class="cx-gic">${isvg(t.k === 'duo' ? 'resonance' : 'deck', { size: 48 })}</span><div class="cx-id"><b class="cx-name">${esc(G.title)}</b><span class="cx-role">${esc(G.sub)}</span></div></div>
<p class="cx-bio">${esc(G.text)}</p>
<div class="cx-sec"><span class="cx-k">从哪里来</span><p class="cx-bio">卡牌奖励里约 ${share}%（其余是本角色的卡）；商店的共享柜台每家都有${t.k === 'duo' ? '，第 1 格固定是双人卡' : ''}。${t.k === 'common' ? '诅咒只来自事件，可以在商店删掉。' : ''}</p></div>
<div class="cx-sample">${cardHTML(sample, false, { s: 0.9 })}</div></div>`;
}

/* ---------- 右栏：进度 + 筛选 + 网格 + 翻页 ---------- */
function seg(key, opts, cur) {
  return `<div class="ui-seg cx-seg" role="group">${opts.map(([v, label]) => `<button type="button" class="${cur === v ? 'is-on' : ''}" data-act="cxSet" data-arg="${key}:${v}"><span>${esc(label)}</span></button>`).join('')}</div>`;
}
function progressHTML(t, prog) {
  const segs = RORD.map((r) => {
    const b = prog.by[r] || { got: 0, total: 0 };
    if (!b.total) return '';
    return `<span class="cx-bseg ts-r-${r}" style="flex:${b.total}" title="${esc(rarityName(r))} ${b.got} / ${b.total}"><i style="width:${Math.round(100 * b.got / b.total)}%"></i></span>`;
  }).join('');
  const legend = RORD.filter((r) => prog.by[r] && prog.by[r].total).map((r) => `<span class="cx-lg ts-r-${r}"><i></i>${esc(rarityName(r))} <b class="ui-num">${prog.by[r].got}<span class="of">/${prog.by[r].total}</span></b></span>`).join('');
  return `<div class="cx-prog" data-ts="codexProgress" data-got="${prog.got}" data-total="${prog.total}"><div class="cx-pnum"><span class="cx-k">已录入</span><b class="ui-num">${prog.got}<span class="of"> / ${prog.total}</span></b></div>
<div class="cx-pbar"><div class="cx-bar">${segs}</div><div class="cx-legend">${legend}</div></div></div>`;
}
function rightHTML(t, st, U) {
  if (t.locked) {
    const T = CODEX_CHARS[t.k] || {};
    return `<div class="cx-right"><div class="cx-tools ui-p1 is-lock" data-ts="codexLocked"><span class="cx-lock">${isvg('locked', { size: 32 })}</span><div><b class="cx-name">${esc(t.name)}的卡牌还没开放</b><p class="cx-bio">${esc(T.lock || '稍后开放')}：第一幕先开放露缇亚与菲尔</p></div></div></div>`;
  }
  const all = tabCards(t.k), prog = progressOf(all, U), list = cxList(t, st, U);
  const pages = Math.max(1, Math.ceil(list.length / CX_PER));
  st.page = Math.max(0, Math.min(st.page | 0, pages - 1));
  const ch = t.kind === 'char' ? t.k : null;
  const types = ['attack', 'skill', 'power', 'trap'].concat(all.some((id) => core.CARDS[id].type === 'curse') ? ['curse'] : []).filter((k) => all.some((id) => core.CARDS[id].type === k));
  const tools = `<div class="cx-tools ui-p1">${progressHTML(t, prog)}
<div class="cx-row"><span class="cx-k">类型</span>${seg('ft', [['all', '全部']].concat(types.map((k) => [k, typeName(k)])), st.ft)}<span class="cx-k">品级</span>${seg('fr', [['all', '全部']].concat(RORD.map((r) => [r, rarityName(r)])), st.fr)}</div>
<div class="cx-row"><span class="cx-k">费用</span>${seg('fc', [['all', '全部'], ['0', '0'], ['1', '1'], ['2', '2'], ['3+', '3+']], st.fc)}<span class="cx-k">排序</span>${seg('sort', [['rarity', '品级'], ['type', '类型'], ['cost', '费用']], st.sort)}
<button type="button" class="ui-b2 cx-upt${st.up ? ' is-on' : ''}" data-act="cxUp" data-ts="codexUp" aria-pressed="${st.up ? 'true' : 'false'}"><span class="cx-box">${st.up ? isvg('check', { size: 16 }) : ''}</span><span>显示升级版</span></button></div></div>`;
  const cells = list.slice(st.page * CX_PER, st.page * CX_PER + CX_PER).map((id) => cellHTML(id, U.has(id), st, ch)).join('');
  const empty = list.length ? '' : '<p class="cx-empty ui-on-scene">没有符合筛选的卡（费用和星座筛选只列已录入的卡）</p>';
  const pager = `<div class="cx-pager ui-on-dark" data-ts="codexPager" data-page="${st.page}" data-pages="${pages}">${btn('', 'cxPage', -1, { icon: 'arrowL', cls: 'cx-pg', off: st.page > 0 ? '' : '已经是第一页', title: '上一页（← / 滚轮）' })}
<span class="ui-num cx-pnow">${st.page + 1}<span class="of"> / ${pages}</span></span>${btn('', 'cxPage', 1, { icon: 'arrowR', cls: 'cx-pg', off: st.page < pages - 1 ? '' : '已经是最后一页', title: '下一页（→ / 滚轮）' })}
<span class="cx-hint">每页 ${CX_PER} 张 · 滚轮或 ← → 翻页 · 点卡看大图</span></div>`;
  return `<div class="cx-right">${tools}<div class="cx-grid" data-ts="codexGrid" data-n="${list.length}" style="grid-template-columns:repeat(${COLS}, ${CW}px);grid-auto-rows:${CH}px">${cells}${empty}</div>${pager}</div>`;
}

/* ---------- 整页 ---------- */
/** 图鉴整页 HTML。mode = 'screen'（主页入口）| 'ov'（局内覆盖层）。 */
export function codexHTML(A, st, mode) {
  const U = unlockedSet(), t = tabOf(st.tab) || codexTabs()[0], sum = codexSummary(U);
  const tabs = codexTabs().map((x) => {
    const lead = x.kind === 'items' ? `<span class="cx-tav is-ic">${itemIcon('lightDew', { size: 24 })}</span>` : x.kind === 'char' ? (x.locked ? `<span class="cx-tav is-lock">${isvg('locked', { size: 24 })}</span>` : bustHTML(x.k, x.name, 36, 'cx-tav')) : `<span class="cx-tav is-ic">${isvg(x.k === 'duo' ? 'resonance' : x.kind === 'enemy' ? 'n-fight' : x.kind === 'skins' ? 'codex' : x.kind === 'relics' ? 'relic' : 'deck', { size: 24 })}</span>`;
    return `<button type="button" class="${x.k === t.k ? 'is-on' : ''}${x.locked ? ' is-lock' : ''}" data-act="cxTab" data-arg="${x.k}" data-ts="codexTab" data-k="${x.k}">${lead}<span>${esc(x.name)}</span></button>`;
  }).join('');
  const head = mode === 'ov'
    ? `<div class="rn-back">${btn('关闭', 'ovClose', null, { icon: 'close', sm: true, title: '关闭（Esc）' })}</div>`
    : `<div class="rn-back">${btn('返回', 'go', 'title', { icon: 'arrowL', sm: true })}</div>`;
  return `${mode === 'ov' ? '' : '<div class="rn-pagebg"></div>'}<div class="cx-page" data-ts="codex" data-mode="${mode}" data-tab="${t.k}">${head}
<h2 class="cx-title ui-t-page ui-on-scene">${isvg(ICON_CODEX(), { size: 32 })}<span>星录</span></h2>
<div class="cx-tabs ui-seg ui-on-dark" role="tablist">${tabs}</div>
${t.kind === 'enemy' ? enemySumHTML(enemyView()) : t.kind === 'skins' ? skinsSumHTML() : t.kind === 'items' ? itemsSumHTML() : t.kind === 'relics' ? relicsSumHTML() : `<div class="cx-sum ui-on-scene" data-ts="codexSum" data-got="${sum.got}" data-total="${sum.total}"><span>全部已录入</span><b class="ui-num">${sum.got}<span class="of"> / ${sum.total}</span></b></div>`}
${t.kind === 'enemy' ? enemyPageHTML(st) : t.kind === 'skins' ? skinsPageHTML(st) : t.kind === 'items' ? itemsPageHTML() : t.kind === 'relics' ? relicsPageHTML(st) : (t.kind === 'char' ? charPanel(t, st) : groupPanel(t)) + rightHTML(t, st, U)}</div>`;
}

/* ---------- 卡牌详情覆盖层（大图 + 升级前 / 后 + 关键词 + 来源） ---------- */
export function cardDetailHTML(A, o) {
  const c = cardDef(o.id);
  if (!c) return '';
  const own = c.starter ? (c.char === 'any' ? '起始' : `${OWNER_NAME[c.char] || ''} · 起始`) : c.char === 'curse' ? '' : OWNER_NAME[c.char] || '';   // 诅咒的类型字已经是"诅咒"，不再重复归属
  const ch = ['lutia', 'gunner', 'nova'].includes(c.char) ? c.char : null;
  const hasUp = !!c.up;
  // 详情里的大卡不挂悬停浮签（关键词已经写在右栏，浮签会盖住它）
  const big = (up, label) => `<div class="cx-dcard"><span class="cx-k">${label}</span>${cardHTML(o.id, up, { s: 1.3, ch, cls: 'cx-dc' }).replace(/ data-tipc="[^"]*"/, '')}</div>`;
  const kws = cardKeywords(o.id, false).concat(hasUp ? cardKeywords(o.id, true) : []).filter((k, i, a) => a.findIndex((x) => x.name === k.name) === i);
  const kwHTML = kws.length ? kws.map((k) => `<div class="cx-kw"><b>${esc(k.name)}</b><span>${esc(k.text)}</span></div>`).join('') : '<p class="cx-bio">这张牌没有需要解释的关键词。</p>';
  return `<div class="rn-ov"><div class="cx-det ui-p1" data-ts="codexDetail" data-id="${esc(o.id)}">
${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon cx-dx', title: '关闭（Esc）' })}
<div class="cx-dcards">${big(false, hasUp ? '现在' : '卡面')}${hasUp ? `<span class="cx-darr">${isvg('forward', { size: 32 })}</span>${big(true, '升级后')}` : ''}</div>
<div class="cx-dinfo"><b class="cx-name">${esc(cardName(o.id))}</b><span class="cx-role">${esc(typeName(c.type))} · ${esc(rarityName(c.rarity))}${own ? ' · ' + esc(own) : ''}${c.signature ? ' · 标志牌' : ''}</span>
<p class="cx-dtext">${esc(plainText(o.id, false))}</p>${hasUp ? `<p class="cx-dtext is-up"><span class="cx-k">升级后</span>${esc(upText(o.id))}</p>` : ''}
<div class="cx-sec"><span class="cx-k">关键词</span>${kwHTML}</div>
<div class="cx-sec"><span class="cx-k">来源</span><p class="cx-bio">${esc(sourceText(o.id))}${c.signature ? '；标志牌不能赠予、代买或交换' : ''}</p></div>${skinOwned(o.id) ? `<div class="cx-sec sk-dsec"><span class="cx-k">卡面</span>${skinChipHTML(o.id)}<span class="cx-bio">已收藏这张的星绘卡面：点开关在星绘 / 程序卡面之间切换</span></div>` : ''}</div></div></div>`;
}

/* ---------- 操作（菜单界面与覆盖层共用；处理了返回 true） ---------- */
export function codexAct(A, act, arg) {
  if (act === 'codex') {        // 局内头像小卡的"星录"：arg = 'p1' / 'p2' → 打开到那名角色的页签
    const ch = A.run && A.run.P && A.run.P[arg] ? A.run.P[arg].ch : null;
    A.ov = Object.assign(cxState(ch), { t: 'codex' });
    bindCodexInput(A);
    A.renderOv();
    return true;
  }
  if (act === 'cxCard') {
    if (!cardDef(arg) || !unlockedSet().has(arg)) { if (A.toast) A.toast(LOCK_TIP, true); return true; }
    A.ov = { t: 'cxCard', id: arg, back: A.ov || null };
    A.renderOv();
    return true;
  }
  if (act === 'skinUse' || (act === 'cxSkin' && !activeState(A))) {   // 行囊 / 卡牌详情里的逐张切换（星绘 ↔ 程序）
    const on = toggleSkinUse(arg);
    if (on == null) { if (A.toast) A.toast('还没有这张星绘卡面：击败精英 / 首领有机会掉落', true); return true; }
    rerender(A);
    return true;
  }
  const st = activeState(A);
  if (!st) return false;
  switch (act) {
    case 'cxSkin': { const on = toggleSkinUse(arg); if (on == null) { if (A.toast) A.toast('还没有这张星绘卡面：击败精英 / 首领有机会掉落', true); return true; } break; }
    case 'cxSkinAuto': { const m = flow.loadMeta(); m.skins = migrateSkins(m.skins); setSkinAuto(m.skins, !m.skins.auto); flow.saveMeta(m); break; }
    case 'cxSkSet': { const i = String(arg).indexOf(':'), k = String(arg).slice(0, i), v = String(arg).slice(i + 1); if (!['sk', 'so'].includes(k)) return true; st[k] = v; st.page = 0; break; }
    case 'cxTab': if (!tabOf(arg)) return true; st.tab = arg; st.page = 0; st.ft = 'all'; st.fr = 'all'; st.fc = 'all'; st.fs = 'all'; break;
    case 'cxSet': { const i = String(arg).indexOf(':'), k = String(arg).slice(0, i), v = String(arg).slice(i + 1); if (!['ft', 'fr', 'fc', 'fs', 'sort'].includes(k)) return true; st[k] = k === 'fs' && st.fs === v ? 'all' : v; st.page = 0; break; }   // fs 同值再点 = 取消
    case 'cxUp': st.up = !st.up; break;
    case 'cxPage': if (st.tab === 'enemy') { if (!enemyFlip(st, Number(arg) < 0 ? -1 : 1)) return true; break; } st.page = (st.page | 0) + Number(arg); break;   // 越界在渲染时夹住；敌人页 = 本幕上一种 / 下一种
    case 'cxRGroup': st.rg = String(arg); st.page = 0; break;   // 遗物页：换分组
    case 'cxEAct': st.ea = Number(arg) || 1; st.es = null; break;   // 敌人页：换幕（停在本幕第一种）
    case 'cxESel': st.es = String(arg); break;                       // 敌人页：目录条点一种
    default: return false;
  }
  rerender(A);
  return true;
}

/** 滚轮 / ← → 翻页：每个外壳只装一次（模块级监听，判定当前有没有打开图鉴）。滚轮节流 280ms，不起计时器。 */
export function bindCodexInput(A) {
  if (!A || !A.stage || A._cxBound || typeof A.stage.addEventListener !== 'function') return;
  A._cxBound = true;
  let last = 0;
  const flip = (d) => {
    const st = activeState(A);
    if (!st) return false;
    const t = tabOf(st.tab);
    if (!t || t.locked) return true;
    if (t.kind === 'enemy') { if (enemyFlip(st, d)) rerender(A); return true; }
    if (t.kind === 'items') return true;   // 星露一页放下，不翻页
    const pages = t.kind === 'relics' ? relicPages(st) : t.kind === 'skins' ? skinsPages(st, migrateSkins(flow.loadMeta().skins)) : Math.max(1, Math.ceil(cxList(t, st, unlockedSet()).length / CX_PER));
    const p = Math.max(0, Math.min(pages - 1, (st.page | 0) + d));
    if (p !== st.page) { st.page = p; rerender(A); }
    return true;
  };
  A.stage.addEventListener('wheel', (e) => {
    if (!activeState(A) || Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    const now = e.timeStamp || Date.now();
    if (now - last < 280) return;
    last = now;
    flip(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  // 覆盖层打开时外壳的键盘处理会提前返回（只管 Esc），这里补上 ← →（冒泡阶段，不抢 Esc）
  const win = A.doc && A.doc.defaultView;
  if (win) win.addEventListener('keydown', (e) => {
    if (!(A.ov && A.ov.t === 'codex') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); flip(e.key === 'ArrowRight' ? 1 : -1); }
  });
}

/* ---------- 菜单界面（主页入口） ---------- */
const ACT_NAMES = ['cxTab', 'cxSet', 'cxUp', 'cxPage', 'cxCard', 'cxEAct', 'cxESel', 'cxRGroup', 'cxSkin', 'cxSkinAuto', 'cxSkSet', 'skinUse'];
export const codexScreen = {
  render(A) {
    if (!A.menu.cx) A.menu.cx = cxState(A.menu.tab);
    return codexHTML(A, A.menu.cx, 'screen');
  },
  after(A) { bindCodexInput(A); },
  key(A, e) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); codexAct(A, 'cxPage', e.key === 'ArrowRight' ? 1 : -1); }
    else if (e.key === 'Tab') e.preventDefault();
  },
  act: Object.assign({ go(A, to) { A.go(to); } }, Object.fromEntries(ACT_NAMES.map((n) => [n, (A, arg) => codexAct(A, n, arg)]))),
};

/** 覆盖层分发（overlays.js 调）：返回 HTML 或 null（不是图鉴的覆盖层）。 */
export function codexOverlayHTML(A, o) {
  if (o.t === 'codex') return `<div class="rn-ov cx-ov">${codexHTML(A, o, 'ov')}</div>`;
  if (o.t === 'cxCard') return cardDetailHTML(A, o);
  return null;
}
