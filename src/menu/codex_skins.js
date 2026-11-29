/* 星录 ·「卡面收藏」页签（星绘卡面，技术美术 + 玩法系统 2026-11-22）。版式同卡牌页：左 = 瓷面板（说明 / 进度 / 一键默认 / 获取方式），
 * 右 = 筛选 + 7 × 2 网格（已获得 = 星绘卡面 + "使用中 / 程序"开关；未获得 = 剪影 + 名字），翻页同卡牌页（按钮 / 滚轮 / ← →）。
 * 规则与数值只从 src/run/skins.js 取；切换写局外进度（flow.saveMeta 同步 art/skins.js 偏好，卡面缓存按 skinRev 失效）。只在操作后整屏重写，无常驻动画。 */
import * as core from '../core/index.js';
import * as flow from '../run/flow.js';
import { esc, btn, cardHTML } from '../run/ui/widgets.js';
import { svg as isvg } from '../ui/icons.js';
import { rarityName } from '../run/core_adapter.js';
import { SKIN_IDS } from '../battle/cards/art/skins.js';
import { SKIN_NAME, SKIN_TAB, SKIN_RULES, skinProgress, skinInUse, skinRarity, migrateSkins, skinsAllFlag } from '../run/skins.js';
/** 本机收藏（?skins=all 调试时 = 全部拥有，不写存档）。 */
const mySkins = () => { const sk = migrateSkins(flow.loadMeta().skins); if (skinsAllFlag()) sk.own = SKIN_IDS.slice(); return sk; };

export const SK_PER = 14;
const COLS = 7, CS = 0.8, CW = Math.round(168 * CS), CH = Math.round(236 * CS);
const RORD = core.RARITY_ORDER;
const pct = (x) => Math.round(x * 100) + '%';

/** 收藏页的状态字段（挂在星录状态上）：sk 角色筛选 'all'|'lutia'|'gunner'…，so 获得筛选 'all'|'own'|'not'。 */
export function skinsList(st, sk) {
  const own = new Set((sk && sk.own) || []);
  const ch = st.sk || 'all', so = st.so || 'all';
  const IDX = new Map(SKIN_IDS.map((id, i) => [id, i]));
  return SKIN_IDS.filter((id) => {
    const c = core.CARDS[id];
    if (!c) return false;
    if (ch !== 'all' && c.char !== ch) return false;
    if (so === 'own' && !own.has(id)) return false;
    if (so === 'not' && own.has(id)) return false;
    return true;
  }).sort((a, b) => (own.has(b) ? 1 : 0) - (own.has(a) ? 1 : 0) || RORD.indexOf(skinRarity(b)) - RORD.indexOf(skinRarity(a)) || IDX.get(a) - IDX.get(b));
}
export const skinsPages = (st, sk) => Math.max(1, Math.ceil(skinsList(st, sk).length / SK_PER));

function cellHTML(id, sk) {
  const owned = sk.own.includes(id), on = owned && skinInUse(sk, id), name = core.CARDS[id] ? core.CARDS[id].name : id;
  const card = cardHTML(id, false, { s: CS, skin: 'fig', cls: owned ? 'sk-cardc' : 'sk-cardc is-sil' });
  if (!owned) return `<div class="cx-cell sk-cell is-lock" data-ts="skinCell" data-id="${esc(id)}" data-own="0" role="button" data-act="cxSkin" data-arg="${esc(id)}" title="${esc(name)}：未获得——击败精英 / 首领有机会掉落">${card}<span class="sk-tag is-lock">${isvg('locked', { size: 16 })}<span>未获得</span></span></div>`;
  return `<div class="cx-cell sk-cell" data-ts="skinCell" data-id="${esc(id)}" data-own="1" data-on="${on ? 1 : 0}" role="button" data-act="cxSkin" data-arg="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? '正在用星绘卡面：点一下换回程序卡面' : '点一下给这张牌换上星绘卡面'}">${card}<span class="sk-tag${on ? ' is-on' : ''}"><i class="sk-chip-dot"></i><span>${on ? '使用中' : '程序卡面'}</span></span></div>`;
}

function progressHTML(prog) {
  const segs = RORD.map((r) => { const b = prog.by[r]; return b && b.total ? `<span class="cx-bseg ts-r-${r}" style="flex:${b.total}" title="${esc(rarityName(r))} ${b.got} / ${b.total}"><i style="width:${Math.round(100 * b.got / b.total)}%"></i></span>` : ''; }).join('');
  const legend = RORD.filter((r) => prog.by[r] && prog.by[r].total).map((r) => `<span class="cx-lg ts-r-${r}"><i></i>${esc(rarityName(r))} <b class="ui-num">${prog.by[r].got}<span class="of">/${prog.by[r].total}</span></b></span>`).join('');
  return `<div class="cx-prog" data-ts="skinProgress" data-got="${prog.got}" data-total="${prog.total}"><div class="cx-pnum"><span class="cx-k">已收藏</span><b class="ui-num">${prog.got}<span class="of"> / ${prog.total}</span></b></div>
<div class="cx-pbar"><div class="cx-bar">${segs}</div><div class="cx-legend">${legend}</div></div></div>`;
}
function seg(key, opts, cur) {
  return `<div class="ui-seg cx-seg" role="group">${opts.map(([v, label]) => `<button type="button" class="${cur === v ? 'is-on' : ''}" data-act="cxSkSet" data-arg="${key}:${v}"><span>${esc(label)}</span></button>`).join('')}</div>`;
}

/** 左栏：说明 + 一键默认 + 获取方式。 */
function leftHTML(sk) {
  const R = SKIN_RULES, W = R.weight, wt = W.common + W.uncommon + W.rare;
  return `<div class="cx-left ui-p1 is-group sk-left" data-ts="skinInfo">
<div class="cx-gh"><span class="cx-gic">${isvg('codex', { size: 48 })}</span><div class="cx-id"><b class="cx-name">${esc(SKIN_NAME)}</b><span class="cx-role">${SKIN_IDS.length} 张 · 局外收藏</span></div></div>
<p class="cx-bio">旅途中的高光时刻被星盘记成了画。收到的星绘卡面可以给对应的卡换上，替代默认的程序卡面；不改任何数值。</p>
<button type="button" class="ui-b2 cx-upt sk-auto${sk.auto ? ' is-on' : ''}" data-act="cxSkinAuto" data-ts="skinAuto" aria-pressed="${sk.auto ? 'true' : 'false'}"><span class="cx-box">${sk.auto ? isvg('check', { size: 16 }) : ''}</span><span>一键默认：收到的星绘卡面都换上</span></button>
<div class="cx-sec"><span class="cx-k">怎么得到</span><p class="cx-bio">击败精英 ${pct(R.chance.elite)}、首领 ${pct(R.chance.boss)} 掉 1 张；每级进阶再 +${pct(R.ascChance.elite)} / +${pct(R.ascChance.boss)}，稀有也更常见。连续 ${R.pity} 场精英 / 首领没掉，下一场必掉；连续 ${R.rarePity - 1} 张没出稀有，下一张必是稀有。</p></div>
<div class="cx-sec"><span class="cx-k">品级</span><p class="cx-bio">普通 ${Math.round(W.common * 100 / wt)}% · 罕见 ${Math.round(W.uncommon * 100 / wt)}% · 稀有 ${Math.round(W.rare * 100 / wt)}%；本局角色的卡更容易掉。重复的转为星图点：普通 ${R.dupPts.common} · 罕见 ${R.dupPts.uncommon} · 稀有 ${R.dupPts.rare}。</p></div></div>`;
}

/** 整页（星录里 t.kind === 'skins' 时代替左右两栏）。 */
export function skinsPageHTML(st) {
  const sk = mySkins(), prog = skinProgress(sk);
  const list = skinsList(st, sk), pages = Math.max(1, Math.ceil(list.length / SK_PER));
  st.page = Math.max(0, Math.min(st.page | 0, pages - 1));
  const chars = ['lutia', 'gunner', 'rin', 'nova'].filter((k) => SKIN_IDS.some((id) => core.CARDS[id] && core.CARDS[id].char === k));
  const tools = `<div class="cx-tools ui-p1">${progressHTML(prog)}
<div class="cx-row"><span class="cx-k">角色</span>${seg('sk', [['all', '全部']].concat(chars.map((k) => [k, core.CHARACTERS[k] ? core.CHARACTERS[k].name : k])), st.sk || 'all')}<span class="cx-k">收藏</span>${seg('so', [['all', '全部'], ['own', '已获得'], ['not', '未获得']], st.so || 'all')}</div></div>`;
  const cells = list.slice(st.page * SK_PER, st.page * SK_PER + SK_PER).map((id) => cellHTML(id, sk)).join('');
  const empty = list.length ? '' : `<p class="cx-empty ui-on-scene">${st.so === 'own' ? '还没有星绘卡面：击败精英 / 首领有机会掉落' : '没有符合筛选的卡面'}</p>`;
  const pager = `<div class="cx-pager ui-on-dark" data-ts="codexPager" data-page="${st.page}" data-pages="${pages}">${btn('', 'cxPage', -1, { icon: 'arrowL', cls: 'cx-pg', off: st.page > 0 ? '' : '已经是第一页', title: '上一页（← / 滚轮）' })}
<span class="ui-num cx-pnow">${st.page + 1}<span class="of"> / ${pages}</span></span>${btn('', 'cxPage', 1, { icon: 'arrowR', cls: 'cx-pg', off: st.page < pages - 1 ? '' : '已经是最后一页', title: '下一页（→ / 滚轮）' })}
<span class="cx-hint">点已获得的卡面切换"使用中 / 程序卡面"</span></div>`;
  return `${leftHTML(sk)}<div class="cx-right">${tools}<div class="cx-grid sk-grid" data-ts="skinGrid" data-n="${list.length}" style="grid-template-columns:repeat(${COLS}, ${CW}px);grid-auto-rows:${CH}px">${cells}${empty}</div>${pager}</div>`;
}
/** 页签旁的合计（"已收藏 x / 62"）。 */
export function skinsSumHTML() {
  const p = skinProgress(mySkins());
  return `<div class="cx-sum ui-on-scene" data-ts="codexSum" data-got="${p.got}" data-total="${p.total}"><span>${esc(SKIN_TAB)}</span><b class="ui-num">${p.got}<span class="of"> / ${p.total}</span></b></div>`;
}
