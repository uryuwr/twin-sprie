/* 局内 / 菜单界面共用的小部件（织星白瓷）：图标、按钮、卡牌、遗物、顶栏、队伍条、浮窗内容。
 * 卡牌直接用战斗的卡牌组件 buildCard（src/battle/cards/card.js，只 import 不改），局内与战斗同一张卡面。
 * 规则：语义色（1P 青 / 2P 琥珀、类型色）只出现在靛釉嵌片上（织星白瓷 README §2）；类名前缀 rn-。 */
import { actOf } from '../acts.js';
import { buildCard } from '../../battle/cards/card.js';
import { artFlush } from '../../battle/cards/art/index.js';
import { relicIcon, svg as isvg } from '../../ui/icons.js';
import { bustHTML } from './portraits.js';
import * as core from '../../core/index.js';
import {
  esc, cardView, cardDef, cardKeywords, upText, kindOf, typeName, rarityName, OWNER_NAME, cardName, charName as coreCharName, coreRelicId,
} from '../core_adapter.js';
import { cstSVG, cstCodesOf } from '../../ui/constellations.js';
import { pickPreview, cstProgress, cstName, ROLE_NAME, FORM_AT, cstPartner } from '../constellation.js';

export { esc };

/* ---------- 图标（24×24 线稿，currentColor；.f 实心）。取自织星白瓷草图 porcelain.js ---------- */
const ICON = {
  coin: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="5.4"/><path d="M12 9.2V14.8"/>',
  deck: '<rect x="3.8" y="5.4" width="10.6" height="14.6" rx="1.6"/><path d="M8.6 3.6H18.6C19.5 3.6 20.2 4.3 20.2 5.2V17.2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.6"/><path d="M12 2.8V5.4M12 18.6V21.2M2.8 12H5.4M18.6 12H21.2M5.5 5.5L7.3 7.3M16.7 16.7L18.5 18.5M5.5 18.5L7.3 16.7M16.7 7.3L18.5 5.5"/>',
  rock: '<path d="M9.4 3.8C10.4 5.4 13.6 5.4 14.6 3.8"/><path d="M6.6 11.4L9.8 6.8H14.6L17.6 11L15.6 19.2H8.6Z"/><path d="M9.8 6.8L11.6 12.6L15.6 19.2M11.6 12.6L17.6 11" opacity=".55"/>',
  check: '<path d="M5 12.6L10 17.3L19 7.2"/>',
  close: '<path d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"/>',
  arrowR: '<path d="M4.5 12H18.5M13.8 7.3L18.5 12L13.8 16.7"/>',
  arrowL: '<path d="M19.5 12H5.5M10.2 7.3L5.5 12L10.2 16.7"/>',
  swap: '<path d="M5 8.5H18.5M15 5L18.5 8.5L15 12"/><path d="M19 15.5H5.5M9 12L5.5 15.5L9 19"/>',
  sword: '<path class="f" d="M19.6 4.4L19.3 8.3L10.7 16.9L7.1 13.3L15.7 4.7Z"/><path d="M5.8 12L12 18.2"/><path d="M8.5 15.5L4.4 19.6"/>',
  elite: '<path d="M5 19.4L15.6 8.8M8 19.4L5 16.4"/><path d="M19 19.4L8.4 8.8M16 19.4L19 16.4"/><path d="M7.6 6.4L9.6 3.4L12 5.8L14.4 3.4L16.4 6.4"/>',
  question: '<path d="M8.8 9C8.8 6.8 10.4 5.3 12.3 5.3C14.3 5.3 15.7 6.7 15.7 8.6C15.7 11.4 12.3 11.6 12.3 14.4"/><circle class="f" cx="12.3" cy="18.3" r="1.35"/>',
  pouch: '<path d="M8 6.4H16L14.4 8.6C18.4 10.5 19.6 14 18.8 16.8C18 19.4 15.6 20.4 12 20.4C8.4 20.4 6 19.4 5.2 16.8C4.4 14 5.6 10.5 9.6 8.6Z"/><path d="M9.6 8.6H14.4"/><circle cx="12" cy="14.6" r="2.2"/>',
  camp: '<path d="M4.6 20L19.4 16.4M4.6 16.4L19.4 20"/><path class="f" d="M12 3.6C14.8 6.8 16.2 9.4 15.6 12.2C15.2 14.2 13.8 15.4 12 15.4C10.2 15.4 8.8 14.2 8.4 12.2C8 10.2 9.2 8.8 10.2 7.8C10.2 9.4 10.8 10.4 11.6 10.8C11.4 8.4 11.8 6 12 3.6Z"/>',
  chest: '<path d="M4 10.4H20V19.4H4Z"/><path d="M4 10.4C4 6.8 6.4 5.2 9 5.2H15C17.6 5.2 20 6.8 20 10.4"/><path class="f" d="M10.8 12.4H13.2V15.4H10.8Z"/>',
  gate: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="5.2" stroke-dasharray="1.6 1.8"/><circle class="f" cx="12" cy="12" r="2.4"/>',
  ship: '<path d="M4.2 15.6L14 9.2C16.5 7.7 19.1 8 19.9 9.4C20.6 10.7 19.6 12.6 17.2 13.8L6.6 18.6Z"/><path d="M9.2 12.6L7.6 9.6M11.8 16.6L12.4 19.6"/><path d="M2.4 21.4L5.4 18.4" stroke-dasharray="1.6 2"/>',
  star4: '<path class="f" d="M12 2.6L14 10L21.4 12L14 14L12 21.4L10 14L2.6 12L10 10Z"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="1.6"/><path d="M8.5 10.5V7.8C8.5 5.8 10 4.3 12 4.3C14 4.3 15.5 5.8 15.5 7.8V10.5"/>',
  heart: '<path d="M12 19.6C7 16 4.2 13.2 4.2 9.6C4.2 7.2 6 5.4 8.3 5.4C9.9 5.4 11.2 6.3 12 7.6C12.8 6.3 14.1 5.4 15.7 5.4C18 5.4 19.8 7.2 19.8 9.6C19.8 13.2 17 16 12 19.6Z"/>',
  split: '<path d="M12 20V12M12 12L6 5M12 12L18 5"/><path d="M4 7.6L6 5L8.6 6.4M15.4 6.4L18 5L20 7.6"/>',
};
export const ic = (name, size, cls) => `<svg class="rn-ic ${cls || ''}" viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" aria-hidden="true">${ICON[name] || ''}</svg>`;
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
  return `<button type="button" class="${cls.join(' ')}"${a}${off}${o.title ? ` title="${esc(o.title)}"` : ''}>${dot}${o.icon ? ic(o.icon, 18) : ''}<span>${label}</span></button>`;
}

/* ---------- 卡牌（复用战斗卡牌组件） ---------- */
const DATA = { RARITY: core.RARITY, CARD_TYPES: core.CARD_TYPES, CARDS: core.CARDS };
const cardCache = new Map();
/** 卡给谁（o.for = 'p1' / 'p2'）→ 那名玩家的角色键：局内外壳在建界面时设一次（起始牌"打击"按角色选剑痕 / 弹道，卡面接入 v1）。 */
let ownerChar = null;
export function setCardOwner(fn) { ownerChar = typeof fn === 'function' ? fn : null; }
function cardNodeHTML(id, up, ch) {
  const key = id + (up ? '+' : '') + (ch ? '@' + ch : '');
  const hit = cardCache.get(key);
  if (hit) return hit;
  const view = cardView(id, up);
  if (!view) return '';
  const data = up && core.CARDS_UP[id] ? Object.assign({}, DATA, { CARDS: core.CARDS_UP }) : DATA;
  let html = '';
  try { html = buildCard(document, view, { size: 'hand', char: ch || null }, data).root.outerHTML; } catch (e) { html = `<div class="ts-card">${esc(view.name)}</div>`; }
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
  return `<div class="rn-cw ts-card-pv ${o.cls || ''}" style="width:${w}px;height:${h}px" data-tipc="${esc(id)}${up ? '+' : ''}"${o.for ? ` data-for="${o.for}"` : ''}><div class="rn-cw-in" style="transform:scale(${s})">${cardNodeHTML(id, up, o.ch || (o.for && ownerChar ? ownerChar(o.for) : null))}</div>${chips}</div>`;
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
  const st = G.formed ? '已成型' : G.near ? `再点亮 1 颗就成型` : `点亮 ${FORM_AT} 颗成型`;
  let h = `<div class="cst-pan-h"><span class="cst-pan-g">${cstSVG(code, { size: 104, lit: G.lit, pv: pv && !pv.already ? pv.star : null, formed: G.formed })}</span>`
    + `<span class="cst-pan-id"><b>${esc(G.name)}</b><span class="cst-k">${esc(charName(P.ch))}的星座</span><span class="cst-pan-n">${G.have}<i> / ${G.total}</i></span><span class="cst-pan-s${G.formed || G.near ? ' is-on' : ''}">${st}</span></span></div>`;
  if (pv) h += `<div class="cst-pan-p">${pv.already ? '这颗星已经亮了（牌组里有这张）' : `选这张：点亮${ROLE_NAME[pv.role]}「${esc(cardName(cardId))}」${pv.formsNow ? '，星座成型' : ''}`}</div>`;
  h += `<div class="cst-pan-r">${['core', 'fin', 'sup'].filter((r) => G.roles[r].total).map((r) => `${ROLE_NAME[r]}<b>${G.roles[r].have}/${G.roles[r].total}</b>`).join(' · ')}</div>`;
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
/** 遗物牌（奖励 / 星匣 / 商店 / 牌组查看）：瓷面 + 品级口沿 + 靛釉图标章。r = {id|key, name, text, rarity, res, boss, start, supply}。
 *  图标 = 一件一图 relicIcon（src/ui/icons.js）；o.icon = 图标尺寸（默认 32；大卡由版式传）。 */
export function relicHTML(r, o) {
  o = o || {};
  const rar = r.rarity || 'common';
  const src = r.boss ? '首领' : r.start ? '起始' : r.supply ? '开局物资' : '';
  return `<div class="rn-relic ts-r-${rar}${r.res ? ' is-res' : ''} ${o.cls || ''}" style="${o.style || ''}" data-tipr="${esc(r.id || r.key || r.name)}">
<div class="rn-relic-ic">${relicIcon(r, { size: o.icon || 32 })}</div><b class="rn-relic-n">${esc(r.name)}</b>
<span class="rn-relic-r">${rarityName(rar)}${src ? ' · ' + src : ''}</span>${r.res ? '<span class="rn-relic-res">共鸣：两人都生效</span>' : ''}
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
export function relicTipHTML(r) {
  return `<span class="rn-tip-ic">${relicIcon(r, { size: 24 })}</span><b>${esc(r.name)}</b> <span class="rn-tip-s">${rarityName(r.rarity || 'common')}${r.res ? ' · 共鸣（两人都生效）' : ''}</span><div>${esc(r.text)}</div>`
    + (r.core || coreRelicId(r) ? '' : '<div class="rn-tip-u">战斗效果待接入（规则岗）：这一版只在局内显示</div>');   // v1.3：第一幕遗物全部已进 core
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
  return `<div class="sm-top ui-p2 pg-top"><span class="act ui-p3">${esc(actOf(run && run.act).roman)}</span><span class="nm">${esc(actOf(run && run.act).name)}</span><span class="fl">${fl}${center ? ' · ' + esc(center) : ''}</span></div>${o.right ? `<div class="pg-top-r">${o.right}</div>` : ''}
<button type="button" class="ui-b4 ui-on-dark pg-deck" data-act="deck" data-arg="p1" title="牌组">${isvg('deck', { size: 24 })}</button><button type="button" class="ui-b4 ui-on-dark sm-set" data-act="settings" title="设置（Esc 关闭）">${isvg('settings', { size: 24 })}</button>`;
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
      + `<span class="bd-pin ui-p3"><em>${p === 'p1' ? '1P' : '2P'}</em></span>${o.payer === p ? '<span class="bd-pay ui-p3 is-pc">付钱</span>' : ''}<span class="bd-hp">${P.hp} / ${P.maxHp}</span></button>`;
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
