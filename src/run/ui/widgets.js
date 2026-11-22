/* 局内 / 菜单界面共用的小部件（织星白瓷）：图标、按钮、卡牌、遗物、顶栏、队伍条、浮窗内容。
 * 卡牌直接用战斗的卡牌组件 buildCard（src/battle/cards/card.js，只 import 不改），局内与战斗同一张卡面。
 * 规则：语义色（1P 青 / 2P 琥珀、类型色）只出现在靛釉嵌片上（织星白瓷 README §2）；类名前缀 rn-。 */
import { actOf } from '../acts.js';
import { buildCard } from '../../battle/cards/card.js';
import { artFlush } from '../../battle/cards/art/index.js';
import { skinRev } from '../../battle/cards/art/skins.js';   // 星绘卡面偏好版本（卡面缓存键）
import { relicIcon, relicMedal, relicFrame, tierStars, rarityTier, svg as isvg } from '../../ui/icons.js';
import { bustHTML } from './portraits.js';
import { slotsOf, itemSlotHTML, ITEM_SLOTS } from '../../ui/items.js';   // 星露瓶位（v1.8）
import * as core from '../../core/index.js';
import {
  esc, cardView, cardDef, cardKeywords, upText, kindOf, typeName, rarityName, OWNER_NAME, cardName, charName as coreCharName, coreRelicId,
} from '../core_adapter.js';
import { cstSVG, cstCodesOf } from '../../ui/constellations.js';
import { pickPreview, cstProgress, cstName, ROLE_NAME, FORM_AT, cstPartner } from '../constellation.js';

export { esc };

/* ---------- 图标：一律用 v2 图标体系（src/ui/icons.js：单一光学线宽 + 星辉 / 星芒母题，无方框底）。
 * 旧的 24×24 线稿（织星白瓷草图 porcelain.js：锁 / 牌组 / 宝箱都是方框）已停用（UI 美术 2026-11-21，制作人"UI 图标都是方框"）；
 * 旧键名照收，映射到 v2 键。返回的 svg 带 .rn-ico（局内样式按它上色）。 ---------- */
const IC_V2 = {
  coin: 'coin', deck: 'deck', gear: 'settings', rock: 'relic', check: 'check', close: 'close', arrowR: 'forward', arrowL: 'back',
  swap: 'transfer', sword: 'n-fight', elite: 'n-elite', question: 'n-unknown', pouch: 'n-shop', camp: 'n-camp', chest: 'n-chest',
  gate: 'n-boss', ship: 'n-start', star4: 'reveal', lock: 'locked', heart: 'hp', split: 'n-split',
};
export const ic = (name, size, cls) => isvg(IC_V2[name] || name, { size: size || 20, cls: 'rn-ico' + (cls ? ' ' + cls : '') });
export const NODE_ICON = { F: 'sword', E: 'elite', Q: 'question', S: 'pouch', C: 'camp', T: 'chest', D: 'split', B: 'gate', S0: 'ship' };

/* ---------- 名字与按钮 ---------- */
export const charName = (ch) => coreCharName(ch);
/** 识别色名签（靛釉嵌片 + 识别色字）。 */
export const nameChip = (p, name, tag, big) => `<span class="rn-namechip ts-${p}${big ? ' is-l' : ''}"><b>${esc(name)}</b>${tag ? `<i>${esc(tag)}</i>` : ''}</span>`;
/**
 * 按钮：act / arg 走事件委托；off = 不可用原因（照样可点，点了在提示条说原因，hud 坑 H2）。
 * kind：'' 瓷面 / 'pri' 靛釉主按钮 / 'p1' 'p2' 带识别色点（"给 X""X 买"）。
 */
export function btn(label, act, arg, o) {
  o = o || {};
  const cls = ['rn-btn'];
  if (o.kind === 'pri') cls.push('is-pri');
  if (o.kind === 'p1' || o.kind === 'p2') cls.push('is-who', 'ts-' + o.kind);
  if (o.sm) cls.push('is-sm');
  if (o.on) cls.push('is-on');
  if (o.cls) cls.push(o.cls);
  if (o.off) cls.push('is-off');
  const a = act ? ` data-act="${act}"${arg != null ? ` data-arg="${esc(arg)}"` : ''}` : '';
  const off = o.off ? ` data-off="${esc(o.off)}"` : '';
  const dot = o.kind === 'p1' || o.kind === 'p2' ? '<i class="rn-dot"></i>' : '';
  // 文案里拿来当图标的符号（"继续 →""◀ 上一页""下一页 ▶""已选 ✓""▶ A"）换成 v2 图标：按钮上只出现一种图标语言（UI 美术 2026-11-21）
  let lab = String(label), pre = o.icon ? ic(o.icon, 18) : '', post = '';
  const m1 = /^\s*([◀▶✓])\s*/.exec(lab);
  if (m1) { lab = lab.slice(m1[0].length); pre = pre || ic(m1[1] === '◀' ? 'arrowL' : m1[1] === '▶' ? 'sound' : 'check', 18); }
  const m2 = /\s*([→▶✓])\s*$/.exec(lab);
  if (m2) { lab = lab.slice(0, lab.length - m2[0].length); post = ic(m2[1] === '✓' ? 'check' : 'arrowR', 18); }
  return `<button type="button" class="${cls.join(' ')}"${a}${off}${o.title ? ` title="${esc(o.title)}"` : ''}>${dot}${pre}${lab ? `<span>${lab}</span>` : '<span></span>'}${post}</button>`;
}

/* ---------- 卡牌（复用战斗卡牌组件） ---------- */
const DATA = { RARITY: core.RARITY, CARD_TYPES: core.CARD_TYPES, CARDS: core.CARDS };
const cardCache = new Map();
/** 卡给谁（o.for = 'p1' / 'p2'）→ 那名玩家的角色键：局内外壳在建界面时设一次（起始牌"打击"按角色选剑痕 / 弹道，卡面接入 v1）。 */
let ownerChar = null;
export function setCardOwner(fn) { ownerChar = typeof fn === 'function' ? fn : null; }
let cacheRev = -1;
function cardNodeHTML(id, up, ch, skin) {
  if (cacheRev !== skinRev()) { cardCache.clear(); cacheRev = skinRev(); }   // 星绘卡面偏好一变（skinRev）缓存整体失效
  const key = id + (up ? '+' : '') + (ch ? '@' + ch : '') + (skin ? '#' + skin : '');
  const hit = cardCache.get(key);
  if (hit) return hit;
  const view = cardView(id, up);
  if (!view) return '';
  const data = up && core.CARDS_UP[id] ? Object.assign({}, DATA, { CARDS: core.CARDS_UP }) : DATA;
  let html = '';
  try { html = buildCard(document, view, { size: 'hand', char: ch || null, skin: skin || undefined }, data).root.outerHTML; } catch (e) { html = `<div class="ts-card">${esc(view.name)}</div>`; }
  cardCache.set(key, html);
  return html;
}
/**
 * 卡牌：168×236 的战斗卡面，s = 缩放（外框按缩放后的尺寸占位）。
 * o.for = 这张卡给谁（构筑概览高亮、浮窗"和搭档的关系"读它）；o.cls 额外类；o.ch = 归属角色键（起始牌"打击"按它选剑痕 / 弹道，可缺）。
 * 外层带 ts-card-pv：悬停时卡面做和手牌一样的一次性效果（人物视差、稀有珠光 / 星屑、双人两股收紧，cards.css）。
 */
export function cardHTML(id, up, o) {
  o = o || {};
  artFlush();   // 局内卡面（星录 / 商店 / 奖励 / 牌组…）要全量卡图：空闲烘焙还没烘完的先一次补完（已烘完时是空操作）
  const s = o.s || 1, w = Math.round(168 * s), h = Math.round(236 * s);
  const chips = o.cst && o.for ? cstChipsHTML(id, o.for) : '';   // 选卡提醒（流派星座）：只在"选新卡"的界面开（奖励 / 商店 / 事件给卡）
  // "已有 ×N"（局内查看岗 2026-11-21，制作人 #7）：选新卡的界面（和星座徽章同一批：o.cst；也可 o.own 单独开）在卡底骑缝标出"拿卡的人"牌组里已有几张同名卡（升级版算同一张），没有就不标
  const n = (o.own != null ? o.own : o.cst) && o.for ? ownCount(id, o.for) : 0;
  const own = n ? `<span class="pv-own" data-ts="ownCount" data-n="${n}" title="${esc(cardName(id))}：牌组里已有 ${n} 张">已有 <b>×${n}</b></span>` : '';
  return `<div class="rn-cw ts-card-pv ${o.cls || ''}${n ? ' has-own' : ''}" style="width:${w}px;height:${h}px" data-tipc="${esc(id)}${up ? '+' : ''}"${o.for ? ` data-for="${o.for}"` : ''}><div class="rn-cw-in" style="transform:scale(${s})">${cardNodeHTML(id, up, o.ch || (o.for && ownerChar ? ownerChar(o.for) : null), o.skin)}</div>${chips}${own}</div>`;
}
/** 某人牌组里同名卡（含升级版）的张数；没有局时 0。 */
export function ownCount(id, pid) {
  const deck = deckOf(pid);
  if (!deck) return 0;
  let n = 0;
  for (const c of deck) if (c.id === id) n++;
  return n;
}

/* ---------- 流派星座（流派星座 v1，2026-11-21；数据 src/run/constellation.js，图形 src/ui/constellations.js）---------- */
/** "拿了它就成型"的小星芒（四角星芒，图标体系同形；颜色 = currentColor）。商店里地方窄，只留这枚星芒、藏掉"成型"两个字（constellations.css）。 */
const FORM_STAR = '<svg class="cst-fs" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 0.6L7.1 4.9L11.4 6L7.1 7.1L6 11.4L4.9 7.1L0.6 6L4.9 4.9Z"/></svg>';
/** 卡给谁 → 那名玩家当前的牌组（局内外壳设一次；没有局时选卡徽章不画）。 */
let ownerDeck = null;
export function setCardDeck(fn) { ownerDeck = typeof fn === 'function' ? fn : null; }
const deckOf = (pid) => (ownerDeck ? ownerDeck(pid) || [] : null);
/** 选卡徽章：这张卡属于的每个星座一枚（主星 > 终星 > 辅星排序）——星座小图（已点亮 + 金圈预览这张会点亮的星）+ "点亮数 / 星数"；
 *  拿了它正好成型时多一个"成型"小字（克制的快成型提示）。悬停 / 点按 = 星座盘（app.js showTip，data-cstp）。设置关掉时整组藏起（.cst-rm）。 */
export function cstChipsHTML(id, pid) {
  const deck = deckOf(pid);
  if (!deck) return '';
  const pv = pickPreview(deck, id);
  if (!pv.length) return '';
  return `<span class="cst-chips cst-rm">${pv.map((x) => {
    const t = `${x.name}：已点亮 ${x.have} / ${x.total}${x.already ? '（这颗星已经亮了）' : x.formsNow ? '，拿了它就成型' : ''}`;
    return `<button type="button" class="cst-chip cst-${x.code}${x.formsNow ? ' is-forms' : ''}${x.formed ? ' is-formed' : ''}" data-act="cst" data-arg="${x.code}" data-cstp="${x.code}" data-cid="${esc(id)}" data-ts="cstChip" data-code="${x.code}" aria-label="${esc(t)}">`
      + cstSVG(x.code, { size: 30, lit: x.lit, pv: x.already ? null : x.star, formed: x.formed, disc: true })
      + `<span>${x.have}<i>/${x.total}</i></span>${x.formsNow ? `<em>${FORM_STAR}<span>成型</span></em>` : ''}</button>`;
  }).join('')}</span>`;
}
/** 星座盘（浮窗内容）：大星座图 + 点亮数 + 成型状态；cardId 给了就写"选这张会点亮哪颗星"；最后一行是最顺搭档星座的进度。 */
export function cstPanelHTML(run, pid, code, cardId) {
  const P = run && run.P && run.P[pid];
  if (!P) return '';
  const G = cstProgress(P.deck, code), pv = cardId ? pickPreview(P.deck, cardId).find((x) => x.code === code) : null;
  const st = G.formed ? '已成型' : G.near && !G.hasKey ? '再点亮 1 张质变件可成型' : G.near ? `再点亮 1 颗就成型` : `点亮 ${FORM_AT} 颗且含质变件时成型`;
  let h = `<div class="cst-pan-h"><span class="cst-pan-g">${cstSVG(code, { size: 104, lit: G.lit, pv: pv && !pv.already ? pv.star : null, formed: G.formed })}</span>`
    + `<span class="cst-pan-id"><b>${esc(G.name)}</b><span class="cst-k">${esc(charName(P.ch))}的星座</span><span class="cst-pan-n">${G.have}<i> / ${G.total}</i></span><span class="cst-pan-s${G.formed || G.near ? ' is-on' : ''}">${st}</span></span></div>`;
  if (pv) h += `<div class="cst-pan-p">${pv.already ? '这颗星已经亮了（牌组里有这张）' : `选这张：点亮${ROLE_NAME[pv.role]}「${esc(cardName(cardId))}」${pv.formsNow ? '，星座成型' : ''}`}</div>`;
  h += `<div class="cst-pan-r">${['core', 'fin', 'sup'].filter((r) => G.roles[r].total).map((r) => `${ROLE_NAME[r]}<b>${G.roles[r].have}/${G.roles[r].total}</b>`).join(' · ')}</div>`;
  // v1.7 星座加护（卡牌与数值岗）：成型 / 圆满时开战自动带上的加护，文字由 core.selectors.relicView 现取
  const CB = core.CST_BONUS && core.CST_BONUS[code];
  if (CB) {
    const bt = (id) => esc(String(core.selectors.relicView(id).text || '').replace(/。$/, ''));
    const full = core.REWARD.fullAt;
    const ks = (core.KEYSTONES[code] || []), nk = ks.filter((id) => (P.deck || []).some((c) => (c && c.id) === id || c === id)).length;
    const on = core.cstBonusOf(P.deck, P.ch);
    h += `<div class="cst-pan-b${on.includes(CB[0]) ? ' is-on' : ''}" data-ts="cstBonus">成型加护（${FORM_AT} 颗，含 1 张质变件）：${bt(CB[0])}</div><div class="cst-pan-b${on.includes(CB[1]) ? ' is-on' : ''}">圆满（${full} 颗，含 2 张质变件）另加：${bt(CB[1])}</div>${CB[2] ? `<div class="cst-pan-b${on.includes(CB[2]) ? ' is-on' : ''}" data-ts="cstGrand">大成（${core.REWARD.grandAt} 颗，含 ${core.REWARD.grandKeys} 张质变件 + 1 张破限件）另加：${bt(CB[2])}</div>` : ''}<div class="cst-pan-b">每人只启用一个星座，圆满优先，其次看亮星数、质变件数。成型后首手优先一张已升级质变件。<br>质变件 ${nk} 张：${ks.map((id) => esc(core.CARDS[id].name)).join('、')}</div>`;
  }
  const pc = cstPartner(code), o = pid === 'p1' ? 'p2' : 'p1', Q = run.P[o];
  if (pc && Q && cstCodesOf(Q.ch).includes(pc)) {
    const H = cstProgress(Q.deck, pc);
    h += `<div class="cst-pan-pair"><span class="cst-pg">${cstSVG(pc, { size: 30, lit: H.lit, formed: H.formed })}</span><span>最顺的搭档星座：${esc(charName(Q.ch))}「${esc(H.name)}」<b>${H.have}/${H.total}</b></span></div>`;
  }
  return h;
}
/** 卡牌浮签末尾的一行（悬停卡本身时）：属于哪个星座、点亮几颗。 */
export function cstTipLine(run, pid, id) {
  const P = run && run.P && run.P[pid];
  if (!P) return '';
  return pickPreview(P.deck, id).map((x) => `${x.name}星座 ${x.have}/${x.total}${x.already ? '' : x.formsNow ? '，拿了它就成型' : `，拿了它 ${x.after}/${x.total}`}`).join('；');
}
/** 队伍头像小卡里的一行：这名角色的三个星座（小图 + 点亮数 + 名字），悬停 / 点按 = 星座盘。 */
export function teamCstRow(run, p) {
  const P = run.P[p], codes = cstCodesOf(P.ch);
  if (!codes.length) return '';
  return `<div class="tm-cst" data-ts="teamCst" data-for="${p}">${codes.map((code) => {
    const G = cstProgress(P.deck, code);
    return `<button type="button" class="cst-mini cst-${code}${G.formed ? ' is-formed' : ''}" data-act="cst" data-arg="${code}" data-cstp="${code}" data-ts="cstMini" data-code="${code}" aria-label="${esc(G.name)}：已点亮 ${G.have} / ${G.total}">${cstSVG(code, { size: 32, lit: G.lit, formed: G.formed })}<span><b>${G.have}<i>/${G.total}</i></b><small>${G.formed ? '已成型' : esc(G.name)}</small></span></button>`;
  }).join('')}</div>`;
}

/* ---------- 遗物 ---------- */
/** 遗物牌（奖励 / 星匣 / 商店 / 牌组查看）：瓷面 + 分档外框（relicFrame）+ 分档遗物章（relicMedal）。r = {id|key, name, text, rarity, res, boss, start, supply}。
 *  品级档位语言同卡框三档（遗物品级 v1，2026-11-21）：0 素瓷细线 / 1 珍珠釉双线 + 角花 / 2 描金浮雕 + 星芒角花 + 顶钮 + 金色外光；品级字前加档位星（罕见 1、稀有 2）。
 *  o.icon = 图标尺寸（默认 32；章 = 图标 × 1.85）；o.noFrame = 外框由宿主画（星匣的 .bx-card）。 */
export function relicHTML(r, o) {
  o = o || {};
  const rar = r.rarity || 'common', t = rarityTier(rar);
  const src = r.boss ? '首领' : r.start ? '起始' : r.supply ? '开局物资' : '';
  return `<div class="rn-relic ts-r-${rar}${r.res ? ' is-res' : ''}${o.noFrame ? '' : ' rf-host'} ${o.cls || ''}" data-tier="${t}" style="${o.style || ''}" data-tipr="${esc(r.id || r.key || r.name)}">${o.noFrame ? '' : relicFrame(t, rar)}
<div class="rn-relic-ic is-medal">${relicMedal(r, { size: Math.round((o.icon || 32) * 1.85) })}</div><b class="rn-relic-n">${esc(r.name)}</b>
<span class="rn-relic-r">${tierStars(rar)}<em class="rn-rar">${rarityName(rar)}</em>${src ? ' · ' + src : ''}</span>${r.res ? '<span class="rn-relic-res">共鸣：两人都生效</span>' : ''}
<p class="rn-relic-t">${esc(r.text)}</p></div>`;
}

/* ---------- 浮窗内容 ---------- */
export function cardTipHTML(id, up, hint) {
  const c = cardDef(id);
  if (!c) return '';
  const own = c.starter ? '起始' : OWNER_NAME[c.char] || '';
  const ut = up ? '' : upText(id);
  const kws = cardKeywords(id, up).map((k) => `<div><span class="rn-tip-k">${esc(k.name)}</span>：${esc(k.text)}</div>`).join('');
  return `<b>${esc(cardName(id, up))}</b> <span class="rn-tip-s">${typeName(c.type)} · ${rarityName(c.rarity)}${own ? ' · ' + esc(own) : ''}${c.signature ? ' · 标志牌' : ''}</span>`
    + (ut ? `<div class="rn-tip-u">升级后：${esc(ut)}</div>` : '')
    + kws + (hint ? `<div class="rn-tip-h">构筑：${esc(hint)}</div>` : '');
}
// 已结算的拾取记录保留当时的说明，仍在生效的遗物从规则表读取当前文案。
export function inventoryRelicText(r) {
  const id = coreRelicId(r);
  if (!id || r.once || core.RELICS[id].once) return r.text;
  return core.selectors.relicView(id).text;
}
export function relicTipHTML(r) {
  const rar = r.rarity || 'common', t = rarityTier(rar);   // 浮签也带分档外框 + 分档章（遗物品级 v1）；.rn-tip:has(> .rf) 自成叠放上下文
  return `${relicFrame(t, rar)}<div class="rn-tip-rh ts-r-${rar}" data-tier="${t}">${relicMedal(r, { size: 44 })}<span><b>${esc(r.name)}</b><span class="rn-tip-s">${tierStars(rar)}<em class="rn-rar">${rarityName(rar)}</em>${r.res ? ' · 共鸣（两人都生效）' : ''}</span></span></div><div>${esc(inventoryRelicText(r))}</div>`
    + (r.once ? '<div class="rn-tip-u">拾取时已生效</div>' : r.core || coreRelicId(r) || r.kind ? '' : '<div class="rn-tip-u">战斗效果待接入（规则岗）：这一版只在局内显示</div>');
}

/* ---------- 构筑概览（刻 / 爆 / 伏 / 防） ---------- */
export const KINDS = [['mark', '刻'], ['det', '爆'], ['trap', '伏'], ['def', '防']];
export function mixOf(P) {
  const m = { mark: 0, det: 0, trap: 0, def: 0 };
  for (const x of P.deck) { const k = kindOf(x.id); for (const key in m) if (k[key]) m[key]++; }
  return m;
}
export function mixHint(run, id, p) {
  const o = p === 'p1' ? 'p2' : 'p1', k = kindOf(id), m = mixOf(run.P[o]), nm = charName(run.P[o].ch), out = [];
  if (k.mark) out.push(`${nm}的牌组里有 ${m.det} 张引爆能兑现`);
  if (k.det) out.push(`${nm}有 ${m.mark} 个刻印来源`);
  if (k.trap) out.push(`可以盖给${nm}`);
  return out.join('；');
}

/* ---------- 顶栏 / 队伍条 ---------- */
/** 顶部眉题（选角与局内页背景 2026-11-21，页面重设计 v1 D2 / D20）：左上"幕名 · 层数"小胶囊（同地图 .sm-top），右上两枚图标钮（牌组 / 设置）。
 *  不再整条浅色横栏；模式标签与归途星图进度挪进 设置 → 本局。o.right = 右上额外内容（放在图标钮左边）。 */
export function topBar(run, center, o) {
  o = o || {};
  const fl = run ? `第 <b>${run.floor}</b> / ${run.map.cols + 1} 层${run.asc ? ` · 进阶 ${run.asc}` : ''}` : '';   // 进阶（局外成长岗 2026-11-21）
  // 右上一组（局内查看岗 2026-11-21）：[页面自己的按钮] [行囊（带字的次按钮，原来的 B4 图标钮在场景上几乎看不见）] [设置]，同一个 flex 容器贴右 24，互不压
  // 左上一组（局内 UI 岗 2026-11-21，制作人"已拥有的遗物和物品列在顶部"）：[幕名 · 层数胶囊] [1P 遗物排] [2P 遗物排]，同一个 flex 容器贴左 24
  return `<div class="pg-top-l"><div class="sm-top ui-p2 pg-top"><span class="act ui-p3">${esc(actOf(run && run.act).roman)}</span><span class="nm">${esc(actOf(run && run.act).name)}</span><span class="fl">${fl}${center ? ' · ' + esc(center) : ''}</span></div>${run && o.bar !== false ? relicBarHTML(run) : ''}</div>`
    + `<div class="pg-top-r">${o.right || ''}${bagBtn('me', 'pg-deck')}<button type="button" class="ui-b4 ui-on-dark sm-set" data-act="settings" title="设置（Esc 关闭）">${isvg('settings', { size: 24 })}</button></div>`;
}
/**
 * 顶栏遗物排（局内 UI 岗 2026-11-21；类似杀戮尖塔的遗物栏，快速一览，完整的在行囊里）：两人各一组 = 胸像（识别色环）+ 分档遗物章（relicMedal）一排。
 * 遗物 + 临时增益（章右下角写还剩几场）都在里面；超过 o.max（缺省 7）件时只留最近的 max − 1 件，末尾一枚"+N"打开行囊遗物页。不滚动。
 * 章 = 按钮：悬停 / 点按出浮签（data-tipr，局内页 app.showTip；战斗里由战斗桥接 hud 的浮签），点 = 打开行囊对应页。
 * o.counters = {p1: {核心遗物 id: {used, cap}}, p2: …}（战斗里由 core.selectors.relicCounters 现算）：用完的章压暗；o.size 章边长（缺省 32）；o.idOf(r) = 核心遗物 id。
 */
export function relicBarHTML(run, o) {
  o = o || {};
  const max = o.max || 7, size = o.size || 32, cnt = o.counters || null;
  const grp = (p) => {
    const P = run.P[p], name = charName(P.ch);
    const items = P.relics.map((r) => ({ r, key: r.id || r.key || r.name, tab: 'relic' }))
      .concat((P.temp || []).map((t) => ({ r: Object.assign({ rarity: 'common' }, core.RELICS[t.id] || {}, { id: t.id, name: t.name || (core.RELICS[t.id] || {}).name || t.id }), key: t.id, tab: 'sup', left: t.n })));
    const shown = items.length > max ? items.slice(items.length - (max - 1)) : items, more = items.length - shown.length;
    const medal = (x) => {
      const c = cnt && cnt[p] && o.idOf ? cnt[p][o.idOf(x.r)] : null, spent = !!(c && c.used >= c.cap);
      const note = x.tab === 'sup' ? `临时增益 · 还剩 ${x.left} 场战斗` : c ? (c.cap === 1 ? (spent ? '本场已触发' : '本场还没触发') : `本场还剩 ${c.cap - c.used} / ${c.cap} 次`) : '';
      return `<button type="button" class="pv-rb-m${spent ? ' is-spent' : ''}" data-act="deck" data-arg="${p}:${x.tab}" data-tipr="${esc(x.key)}" data-tipn="${esc(note)}" data-for="${p}" data-ts="relicBarItem" aria-label="${esc(x.r.name || '')}">${relicMedal(x.r, { size })}${x.tab === 'sup' ? `<i class="pv-rb-n">${x.left}</i>` : ''}</button>`;
    };
    // 星露瓶位（v1.8，2026-11-22）：胸像右边两格，遗物在后（遗物多了折叠，瓶位永远看得见）；战斗里读战斗状态的 items（o.items），局内读 run.P[pid].items
    const its = slotsOf(o.items && o.items[p] ? o.items[p] : P.items, ITEM_SLOTS).map((id, i) => itemSlotHTML(id, { pid: p, slot: i, size })).join('');
    return `<div class="pv-rb ts-${p}" data-ts="relicBar" data-pid="${p}" data-n="${items.length}">${bustHTML(P.ch, name, 28, 'pv-rb-av')}<span class="pv-rb-its" data-ts="itemSlots" data-pid="${p}">${its}</span><i class="pv-rb-sep"></i>`
      + (items.length ? shown.map(medal).join('') : '<span class="pv-rb-none">暂无遗物</span>')
      + (more ? `<button type="button" class="pv-rb-more" data-act="deck" data-arg="${p}:relic" data-ts="relicBarMore" title="${esc(name)}还有 ${more} 件：打开行囊看全部"><span>+${more}</span></button>` : '') + '</div>';
  };
  return `<div class="pv-rbar${o.cls ? ' ' + o.cls : ''}" data-ts="relicBars">${o.lead || ''}${grp('p1')}${grp('p2')}</div>`;
}
/** "行囊"按钮（牌组 / 遗物 / 物资；两人都能看、可切换）：地图、局内各页、战斗右上同一个样子。arg = 'me'（本机座位）/ 'p1' / 'p2'，可带 ':relic' / ':sup'。 */
export function bagBtn(arg, cls) {
  return `<button type="button" class="ui-b2 ui-on-dark pv-bag ${cls || ''}" data-act="deck" data-arg="${esc(arg || 'me')}" data-ts="bagOpen" title="行囊：两人的牌组、遗物、物资（Esc 关闭）">${isvg('deck', { size: 24 })}<span>行囊</span></button>`;
}
/**
 * 翻页条（局内查看岗 2026-11-21，制作人 #24"上一页 / 下一页看不清"）：一枚实底胶囊（瓷面上 = --surf-2 凹槽；场景上 = 靛底 + 发丝边），
 * 两颗按钮 + 页码；到头的那颗换淡字但底不变（不再整颗 0.45 透明，深底上读不出）；只有 1 页时整条不画。
 * act / arg：上一页发 arg(-1)、下一页发 arg(1)（arg 可带前缀，如共修第二栏 '1:'）。o.dark = 放在场景上；o.cls 额外类。
 */
export function pagerHTML(page, pages, act, o) {
  o = o || {};
  if (pages <= 1) return '';
  const pre = o.pre || '';
  const b = (d, lab, icon, off) => `<button type="button" class="pv-pg-b${off ? ' is-end' : ''}" data-act="${act}" data-arg="${esc(pre + d)}"${off ? ` data-off="${esc(off)}"` : ''}>${d < 0 ? ic(icon, 18) : ''}<span>${lab}</span>${d > 0 ? ic(icon, 18) : ''}</button>`;
  return `<div class="pv-pager${o.dark ? ' is-dark' : ''} ${o.cls || ''}" data-ts="${o.ts || 'pager'}">${b(-1, '上一页', 'arrowL', page > 0 ? '' : '已经是第一页')}<span class="pv-pg-n"><b>${page + 1}</b> / ${pages}</span>${b(1, '下一页', 'arrowR', page < pages - 1 ? '' : '已经是最后一页')}</div>`;
}
/** 队伍条。o.payer = 'p1' / 'p2'：商店里头像可点（data-act="op"）切换"柜台付钱的人"，当前付钱的人头像亮聚焦环（商店与经济 §6）。 */
export function teamBar(run, o) {
  o = o || {};
  const half = (p, x) => {
    const P = run.P[p], m = mixOf(P), last = P.relics[P.relics.length - 1];
    const tok = o.payer ? ` role="button" data-act="op" data-arg="${p}" title="${esc(charName(P.ch))}付钱（柜台 / 遗物 / 删卡；Tab 也能切换）"` : '';
    return `<div class="rn-tm ts-${p}${o.hl === p ? ' is-hl' : ''}" style="left:${x}px" data-team="${p}">
<span class="rn-tok ts-${p}${o.payer === p ? ' is-payer' : ''}"${tok}><b>${esc(charName(P.ch).slice(0, 1))}</b></span>
<div class="rn-tm-id">${nameChip(p, charName(P.ch), p === 'p1' ? '1P' : '2P')}<span class="rn-tm-hp"><span class="rn-hp"><i style="width:${Math.max(0, Math.min(100, Math.round(100 * P.hp / P.maxHp)))}%"></i></span><b class="rn-num">${P.hp}<small>/${P.maxHp}</small></b></span></div>
<span class="rn-tm-stat is-gold" title="金币">${ic('coin', 18)}<b>${P.gold}</b></span>
<button type="button" class="rn-tm-btn" data-act="deck" data-arg="${p}" title="${esc(charName(P.ch))}的牌组">${ic('deck', 18)}<b>${P.deck.length}</b></button>
<span class="rn-mix" data-mix="${p}" title="构筑：刻印来源 / 能引爆搭档星痕的牌 / 伏星 / 给格挡的非攻击牌（按卡面统计）">${KINDS.map(([k, t]) => `<i data-k="${k}">${t}<b>${m[k]}</b></i>`).join('')}</span>
<button type="button" class="rn-tm-btn" data-act="deck" data-arg="${p}:relic" title="遗物">${ic('rock', 18)}<b>${P.relics.length}</b></button>
${last ? `<span class="rn-chip is-relic" data-tipr="${esc(last.id || last.key || last.name)}" data-pid="${p}">${esc(last.name)}</span>` : ''}</div>`;
  };
  return `<div class="rn-team">${half('p1', 0)}<span class="rn-team-orn"></span>${half('p2', 800)}</div>`;
}

/** 头像徽章（页面重设计 v1 定：局内各页的队伍条收成左右下角两枚；同地图 A 的 .sm-badge / .sm-team 样式，starmap.css）。
 *  徽章 = 胸像 + 血量弧环 + 识别色细环 + 1P / 2P；点开 = 小卡（血、金币、构筑、牌组 / 遗物）。全局动作 team（app.js）只切类名，不重写页面。
 *  o.payer = 'p1' / 'p2'（商店）：点"不是付钱的人"那枚 = 切换付钱的人（data-act="op"，商店与经济 §6），付钱的人挂"付钱"嵌片；再点付钱的人才打开小卡。 */
export function teamBadges(run, o) {
  o = o || {};
  let html = '';
  ['p1', 'p2'].forEach((p, i) => {
    const P = run.P[p], C = 2 * Math.PI * 38, f = Math.max(0, Math.min(1, P.hp / P.maxHp)), name = charName(P.ch), m = mixOf(P);
    const act = o.payer && o.payer !== p ? `data-act="op" data-arg="${p}" title="改由${esc(name)}付钱（柜台 / 遗物 / 删卡；Tab 也能切换）"` : `data-act="team" data-arg="${p}" title="${esc(name)}（点开看详情）"`;
    html += `<button type="button" class="sm-badge ts-${p}${f < 0.4 ? ' is-low' : ''}${o.payer === p ? ' is-payer' : ''}" ${act} data-team="${p}" style="left:${i ? 1492 : 24}px;top:792px">`
      + bustHTML(P.ch, name, 68, 'bd-av')
      + `<svg class="bd-ring" viewBox="0 0 84 84" aria-hidden="true"><circle class="tr" cx="42" cy="42" r="38"/><circle class="hp" cx="42" cy="42" r="38" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 42 42)"/><circle class="id" cx="42" cy="42" r="41.5"/></svg>`
      + `<span class="bd-pin ui-p3"><em>${p === 'p1' ? '1P' : '2P'}</em></span>${o.payer === p ? '<span class="bd-pay ui-p3 is-pc">付钱</span>' : ''}<span class="bd-hp">${P.hp} / ${P.maxHp}</span>`
      // 优先星（局内流程 §2.3）：第一次真撞车（星匣 / 共享柜台）之后才常驻，挂在持有者徽章左下（右上是 1P/2P 签）
      + (run.prioOn && run.prio === p ? `<span class="bd-prio" data-ts="prioStar" data-pid="${p}" title="优先星：下次撞车时${esc(name)}先选，选完交给搭档">${isvg('prio', { size: 20 })}</span>` : '') + '</button>';
    html += `<div class="sm-team ui-p1 ts-${p}" data-for="${p}" style="${i ? 'right:120px' : 'left:120px'};bottom:24px">`
      + `<div class="tm-h"><span class="ui-p3 is-pc">${esc(name)} <small>${p === 'p1' ? '1P' : '2P'}</small></span><span class="tm-hpbar"><i style="width:${Math.round(f * 100)}%"></i></span><span class="ui-num">${P.hp}<span class="of">/${P.maxHp}</span></span></div>`
      + `<div class="tm-rows"><span class="sm-stat" title="金币">${isvg('coin', { size: 24 })}${P.gold}</span><span class="rn-mix" data-mix="${p}" title="构筑：刻印来源 / 能引爆搭档星痕的牌 / 伏星 / 给格挡的非攻击牌（按卡面统计）">${KINDS.map(([k, t]) => `<i data-k="${k}">${t}<b>${m[k]}</b></i>`).join('')}</span></div>`
      + teamCstRow(run, p)
      + `<div class="tm-acts"><button type="button" class="ui-b2" data-act="deck" data-arg="${p}">${isvg('deck', { size: 24 })}<span>牌组 ${P.deck.length}</span></button><button type="button" class="ui-b2" data-act="deck" data-arg="${p}:relic">${isvg('relic', { size: 24 })}<span>遗物 ${P.relics.length}</span></button><button type="button" class="ui-b2 cx-open" data-act="codex" data-arg="${p}" data-ts="codexOpen" title="${esc(name)}的角色信息与卡牌图鉴">${isvg('codex', { size: 24 })}<span>星录</span></button></div></div>`;
  });
  return `<div class="sm-badges pg-badges">${html}</div>`;
}

/* ---------- 价签（UI 视觉系统 v2：金币图标 + 数字，无框；商店与经济 §6）---------- */
export function priceTag(n, o) {
  o = o || {};
  return `<span class="rn-price${o.off ? ' is-off' : ''}">${ic('coin', 20)}<span>${n}</span>${o.was ? `<s>${o.was}</s>` : ''}${o.note ? `<small>${esc(o.note)}</small>` : ''}</span>`;
}
