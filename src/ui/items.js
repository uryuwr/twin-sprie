/* 星露（v1.8 一次性道具）的界面数据与图标（局内 UI 岗 2026-11-22；方案 doc/twin-spire/design/构筑改版_v1.8.html「星露」页）。
 * 规则与文案只来自 core：ITEMS 表（core.ITEMS）、selectors.itemView / itemTargets（主数值岗 P4 落地）。还没落地时自动降级：
 * 瓶位照样显示（空瓶位虚框），文案写"效果待接入"，按钮点了说"星露还没接入"——工程照常跑、界面不报错。
 * 图标：每瓶 = 同一个瓶身（v2 线宽）+ 按效果分的瓶中液色（tokens 语义色）+ 一个小符号；品级走瓶位外圈（.ts-r-<键> 的 --rl）。
 * 测试缝：setItemDefs(表) 只在 core 还没有 ITEMS 时生效（page_audit 用它塞假数据看版式），正式数据一到就不再读它。 */
import * as core from '../core/index.js';
import { ITEMS as DATA_ITEMS, itemFx } from '../core/data/items.js';   // 星露数据表（主数值岗 v1.8；core/index 还没转出时直接读数据文件，同一份）

export const ITEM_SLOTS = 2;
let mockDefs = null;
/** 测试用：core 还没有 ITEMS 时给一张临时表（{id: {id, name, rarity, target, fx, outOfBattle, text, allyText}}）。 */
export function setItemDefs(defs) { mockDefs = defs && typeof defs === 'object' ? defs : null; }
const defsOf = () => core.ITEMS || DATA_ITEMS || mockDefs || {};
/** 规则数据是否已经接上（有 ITEMS 表）。 */
export const itemsLive = () => !!(core.ITEMS || DATA_ITEMS);
export const itemDef = (id) => (id ? defsOf()[id] || null : null);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TARGET_NAME = { self: '自己 / 搭档', ally: '自己 / 搭档', enemy: '一个敌人', allEnemies: '全体敌人', board: '首领星位盘', both: '两人一起' };
/* 选择器 itemView 落地前的显示文案：数字一律来自 core 的 itemFx（投给搭档 = itemFx(id, true)），这里只配字；itemView 一到就改读它（itemView 里优先） */
const FX_WORD = { heal: (n) => `回复 ${n} 生命`, block: (n) => `获得 ${n} 格挡`, str: (n) => `本场 +${n} 力量`, endBlock: (n) => `本场每回合结束 +${n} 格挡`,
  recover: (n) => `从弃牌堆取回 ${n} 张最高费牌`, dupCard: (n) => `下张攻击或技能额外结算 ${n} 次`, halfDmg: () => '本回合受击伤害减半',
  draw: (n) => `抽 ${n} 张牌`, energy: (n) => `本回合 +${n} 能量`, dmg: (n) => `造成 ${n} 伤害`, aoeDmg: (n) => `全体各造成 ${n} 伤害`,
  mark: (n) => `刻 ${n} 层你的星痕`, burn: (n) => `灼烧 ${n}`, burnCapUp: (n) => `本场灼烧上限 +${n}`, frost: (n) => `冻伤 ${n}`, selfEdge: (n) => `你获得 ${n} 层凝锋`, selfArmor: (n) => `你获得 ${n} 层霜铠`,
  vuln: (n) => `易伤 ${n}`, weak: (n) => `虚弱 ${n}`, load: (n) => `装填 ${n}`, ammoCapUp: (n) => `本场转轮上限 +${n}`, wardCut: (n) => `首领星障 −${n}%`, form: (n) => `星位盘连星进度 +${n}` };
function fxText(id, ally) {
  const fx = typeof itemFx === 'function' ? itemFx(id, ally) : null;
  if (!fx) return '';
  const d = itemDef(id) || {}, parts = Object.keys(fx).filter((k) => FX_WORD[k]).map((k) => FX_WORD[k](fx[k]));
  if (!parts.length) return '';
  const pre = d.target === 'enemy' ? '目标' : d.target === 'both' ? '两人各' : d.target === 'board' ? '首领战：' : '';
  return pre + parts.join('，');
}
/** 文案（只显示，不拼数字）：core.selectors.itemView 有就用它，否则用表里的 text / allyText，再没有就写"效果待接入"。 */
export function itemView(id) {
  const sel = core.selectors && core.selectors.itemView;
  let v = null;
  if (typeof sel === 'function') { try { v = sel(id); } catch (e) { v = null; } }
  const d = itemDef(id) || {};
  v = Object.assign({ id, name: d.name || '星露', rarity: d.rarity || 'common', target: d.target || 'self', text: d.text || fxText(id, false), allyText: d.allyText || (d.target === 'ally' || d.target === 'self' ? fxText(id, true) : ''), outOfBattle: !!d.outOfBattle }, v || {});
  if (!core.RARITY[v.rarity]) v.rarity = 'common';
  if (!v.text) v.text = '（效果待接入）';
  v.targetName = TARGET_NAME[v.target] || '—';
  v.canAlly = v.target === 'self' || v.target === 'ally';
  return v;
}
/** 瓶位数组（补齐到 n 格；没有存档字段时 n 个空位）。 */
export function slotsOf(items, n) {
  const a = Array.isArray(items) ? items.slice() : [];
  const len = Math.max(n || ITEM_SLOTS, a.length);
  while (a.length < len) a.push(null);
  return a;
}

/* ---------- 图标 ---------- */
// 按效果分的液色与小符号（fx 字段名先认，认不出再按名字认，都没有就是星芒）
const KIND_BY_FX = [['heal', 'heal'], ['hp', 'heal'], ['endblock', 'block'], ['halfdmg', 'block'], ['block', 'block'], ['recover', 'draw'], ['draw', 'draw'], ['dupcard', 'energy'], ['str', 'energy'], ['energy', 'energy'], ['aoedmg', 'burn'], ['dmg', 'burn'], ['mark', 'mark'], ['burn', 'burn'], ['frost', 'debuff'], ['vuln', 'debuff'], ['ward', 'debuff'], ['weak', 'debuff'], ['load', 'load'], ['ammo', 'load'], ['light', 'board'], ['star', 'board']];
const KIND_BY_NAME = [['回光', 'heal'], ['磐', 'block'], ['星盾', 'block'], ['虚空', 'block'], ['迅', 'draw'], ['溯光', 'draw'], ['炽', 'energy'], ['战星', 'energy'], ['镜星', 'energy'], ['裂星', 'burn'], ['星爆', 'burn'], ['刻', 'mark'], ['焚', 'burn'], ['极寒', 'debuff'], ['碎障', 'debuff'], ['缚', 'debuff'], ['满膛', 'load'], ['星核', 'board'], ['共鸣', 'both']];
export function itemKind(id) {
  const d = itemDef(id);
  if (!d) return 'none';
  if (d.target === 'board') return 'board';
  if (d.target === 'both') return 'both';
  const fx = d.fx && typeof d.fx === 'object' ? Object.keys(d.fx) : [];
  for (const [k, kind] of KIND_BY_FX) if (fx.some((f) => f.toLowerCase().includes(k))) return kind;
  for (const [w, kind] of KIND_BY_NAME) if (String(d.name || '').includes(w)) return kind;
  return 'none';
}
const S4 = (cx, cy, r) => { const w = r * 0.3; return `M${cx} ${cy - r}L${cx + w} ${cy - w}L${cx + r} ${cy}L${cx + w} ${cy + w}L${cx} ${cy + r}L${cx - w} ${cy + w}L${cx - r} ${cy}L${cx - w} ${cy - w}Z`; };
const GLYPH = {
  heal: '<path class="it-g" d="M12 19.4C9.6 17.7 8.3 16.3 8.3 14.6C8.3 13.4 9.2 12.5 10.3 12.5C11 12.5 11.6 12.9 12 13.5C12.4 12.9 13 12.5 13.7 12.5C14.8 12.5 15.7 13.4 15.7 14.6C15.7 16.3 14.4 17.7 12 19.4Z"/>',
  block: '<path class="it-g" d="M12 11.8L15.6 13V15.4C15.6 17.4 14.1 18.8 12 19.6C9.9 18.8 8.4 17.4 8.4 15.4V13Z"/>',
  draw: '<path class="it-g" d="M8.6 13.2H12.6V19H8.6Z M13.4 12.2L15.6 12.9L14.3 18.4"/>',
  energy: `<path class="it-gf" d="${S4(12, 15.6, 3.8)}"/>`,
  mark: `<path class="it-g" d="${S4(12, 15.6, 3.8)}"/>`,
  burn: '<path class="it-g" d="M10.2 18.4C9.4 16.6 10.8 15.6 11.2 13.6C12.6 14.6 12.6 15.8 12.6 16.2C13.2 15.8 13.4 15.2 13.4 14.6C14.6 15.6 14.6 17.6 13.4 18.6C12.4 19.4 10.8 19.4 10.2 18.4Z"/>',
  debuff: '<path class="it-g" d="M9.4 13.2L12 16L14.6 13.2M9.4 16.2L12 19L14.6 16.2"/>',
  load: '<path class="it-g" d="M10.8 19V14.6C10.8 13.2 11.4 12.4 12 12C12.6 12.4 13.2 13.2 13.2 14.6V19Z M10.4 19H13.6"/>',
  board: `<circle class="it-g" cx="12" cy="15.6" r="3.6"/><path class="it-gf" d="${S4(12, 15.6, 2.4)}"/>`,
  both: '<circle class="it-gf" cx="10.4" cy="15.6" r="1.6"/><circle class="it-gf" cx="13.6" cy="15.6" r="1.6"/>',
  none: `<path class="it-gf" d="${S4(12, 15.6, 2.8)}"/>`,
};
const BOTTLE = '<path class="it-lq" d="M5.9 13.9C7.8 13.1 9.9 14.6 12 13.9C14.1 13.2 16.2 14.5 18.1 13.9C18.7 14.6 19 15.4 19 16.2C19 19.5 15.9 21.4 12 21.4C8.1 21.4 5 19.5 5 16.2C5 15.4 5.3 14.6 5.9 13.9Z"/>'
  + '<path d="M9.8 3.8H14.2M10.4 3.8V8.6C7.2 9.8 5 12.6 5 16.2C5 19.5 8.1 21.4 12 21.4C15.9 21.4 19 19.5 19 16.2C19 12.6 16.8 9.8 13.6 8.6V3.8"/>'
  + '<path class="h" d="M7.6 12.4C8.2 11.4 9 10.7 10 10.2"/>';
/** 一瓶星露的图标（完整 SVG，线宽四档同 icons.js）。 */
export function itemIcon(id, o) {
  o = o || {};
  const s = +o.size || 24, ds = s <= 19 ? 16 : s <= 27 ? 24 : s <= 39 ? 32 : 48, k = itemKind(id);
  return `<svg class="si si-bottle it-k-${k}${o.cls ? ' ' + o.cls : ''}" data-s="${ds}" data-k="${k}" viewBox="0 0 24 24" width="${s}" height="${s}" style="width:${s}px;height:${s}px" aria-hidden="true">${BOTTLE}${GLYPH[k] || GLYPH.none}</svg>`;
}
/**
 * 瓶位（顶栏 / 行囊 / 战斗共用）：有星露 = 靛釉圆 + 品级外圈 + 瓶子；空 = 虚线圈。
 * o: {pid, slot, size, act（点了发的动作，缺省 itemSlot）, off（不能用的原因，照样可点）, ts}
 */
export function itemSlotHTML(id, o) {
  o = o || {};
  const s = o.size || 32, base = `data-ts="${o.ts || 'itemSlot'}" data-pid="${o.pid || ''}" data-slot="${o.slot == null ? '' : o.slot}" style="width:${s}px;height:${s}px"`;
  if (!id) return `<span class="pv-it is-empty" ${base} title="空瓶位：战斗胜利、商店、事件里能拿到星露"></span>`;
  const v = itemView(id);
  return `<button type="button" class="pv-it ts-r-${v.rarity}" ${base} data-id="${esc(id)}" data-act="${o.act || 'itemSlot'}" data-arg="${o.pid}:${o.slot}" data-tipi="${esc(id)}" data-for="${o.pid || ''}"${o.off ? ` data-off="${esc(o.off)}"` : ''} aria-label="${esc(v.name)}">${itemIcon(id, { size: Math.round(s * 0.72) })}</button>`;
}
/** 浮签内容（局内 #rn-tip 用 HTML；战斗 hud 浮签用 lines）。 */
export function itemTipHTML(id, o) {
  o = o || {};
  const v = itemView(id), rar = core.RARITY[v.rarity];
  return `<span class="rn-tip-ic">${itemIcon(id, { size: 24 })}</span><b>${esc(v.name)}</b> <span class="rn-tip-s">${esc(rar ? rar.name : '')} · 星露 · 目标：${esc(v.targetName)}</span><div>${esc(v.text)}</div>`
    + (v.canAlly && v.allyText ? `<div class="rn-tip-u">${/^投给搭档/.test(v.allyText) ? '' : '投给搭档（+50%）：'}${esc(v.allyText)}</div>` : v.canAlly ? '<div class="rn-tip-u">投给搭档：效果 +50%</div>' : '')
    + `<div class="rn-tip-h">${v.outOfBattle ? '战斗内外都能用' : '只能在战斗里用'}${o.note ? ' · ' + esc(o.note) : ''}</div>`;
}
export function itemTipLines(id) {
  const v = itemView(id), rar = core.RARITY[v.rarity];
  const lines = [{ name: `${rar ? rar.name : ''} · 目标：${v.targetName}`, text: esc(v.text) }];
  if (v.canAlly) lines.push({ name: '投给搭档 +50%', text: esc(v.allyText ? v.allyText.replace(/^投给搭档：/, '') : '效果 +50%') });
  lines.push({ name: '用法', text: '点瓶位 → 选目标；不耗能量、不算出牌' });
  return { title: v.name, lines };
}
/** 拿星露时的卡片（奖励 / 商店 / 事件）：瓶子大图 + 名字 + 品级 · 目标 + 效果全文 + 投给搭档一行。 */
export function itemCardHTML(id, o) {
  o = o || {};
  const v = itemView(id), rar = core.RARITY[v.rarity];
  return `<div class="pv-itc ts-r-${v.rarity}${o.cls ? ' ' + o.cls : ''}" data-ts="itemCard" data-id="${esc(id)}"${o.pid ? ` data-for="${o.pid}"` : ''}>`
    + `<span class="pv-itc-ic">${itemIcon(id, { size: 48 })}</span><b class="pv-itc-n">${esc(v.name)}</b>`
    + `<span class="pv-itc-r">${esc(rar ? rar.name : '')} · 星露 · ${esc(v.targetName)}</span><p class="pv-itc-t">${esc(v.text)}</p>`
    + (v.canAlly ? `<p class="pv-itc-a">${v.allyText ? esc(/^投给搭档/.test(v.allyText) ? v.allyText : '投给搭档 +50%：' + v.allyText) : '投给搭档 +50%'}</p>` : '') + '</div>';
}
