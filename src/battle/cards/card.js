/* cards 模块 · 卡牌组件（renderCard 服务的实现；局内界面 src/run/ui 也用它，局内与战斗同一张卡面）。
 * 卡面 = 织星白瓷卡框 + 卡窗里的卡图（卡面合成 v1.1 定稿，doc/twin-spire/ui/卡面合成_v1/；接入说明 doc/twin-spire/dev/卡面接入_v1.md）：
 *   - 三个通道：类型 = 卡窗形状（攻击尖拱 / 技能切角 / 能力圆穹 / 伏星凹角封签）；品级 = 卡框结构按 RARITY 的 order 三档递进
 *     （素瓷细线 / 珍珠釉双线角花 / 描金浮雕边光星屑，art/frame.js）；双人 = 相扣双环徽 + 卡窗下沿双股星丝。
 *   - 卡图：人物出招卡 = 程序背景 + 透明人物（统一出框，出框部位压在卡框和窗沿之上）；基础 / 无色 / 衍生 = 程序背景 + 招式图形；
 *     双人卡 = 程序背景 + 双人效果底图；没出图的卡 = 程序背景 + 现状纹章（art/index.js）。
 *   - 层级（下 → 上）：下层 SVG → 卡窗层 → 窗沿层 SVG → 出框层 → 顶层 SVG（标题条 / 费用章 / 封印钮 / 双人徽）→ 文字 → 稀有珠光 / 星屑。
 * 尺寸：hand 168×236 / detail 1.8× / prep 66×92 / mini 46×64（后两种是精简版：只有卡图、费用、名字）。
 * 颜色全部走令牌：卡根元素挂 .ts-r-<品级>（--rc1..4 / --rl）、.ts-t-<类型>（--tc）、可选 .ts-p1/.ts-p2（--pc），
 * 品级描边渐变定义在 defsSVG()（stop 颜色写在 style 里，引用 --r-<键>-1..4）。
 * 文案只用 selectors.cardView 的结果（view）；类型 / 品级显示名从 core 的 CARD_TYPES / RARITY 取，不另写。 */

import { HUD } from '../layout.js';
import { emblemSVG } from './emblem.js';
import { WIN, winType, popClip, polyPath, frameLower, frameUp, frameTop, DUST_SVG } from './art/frame.js';
import { artOf, winArtHTML, popArtHTML } from './art/index.js';
import { cardBadgeSVG, CST_FACE } from '../../ui/constellations.js';

const CW = HUD.card.w, CH = HUD.card.h;

/** 各尺寸的外框（根元素）大小；hand / detail 用完整卡面按比例缩放，prep / mini 用精简版。 */
export const SIZES = Object.freeze({
  hand: { w: CW, h: CH, k: 1, compact: false },
  detail: { w: HUD.detail.w, h: HUD.detail.h, k: HUD.detail.w / CW, compact: false },
  prep: { w: HUD.prepCard.w, h: HUD.prepCard.h, k: HUD.prepCard.w / CW, compact: true },
  mini: { w: HUD.miniCard.w, h: HUD.miniCard.h, k: HUD.miniCard.w / CW, compact: true },
});

/* ---------- 品级与类型（从 core 的唯一定义读；兼容"键 → 显示名"与"键 → {label/name, order}"两种写法） ---------- */

/** 品级在 RARITY 里的档位（0 起）：框结构按档位走（0 单线、1 加角饰、≥2 双线 + 角饰斜刻 + 顶星 + 镭射），不按键名硬编码。 */
export function rarityTier(RARITY, key) {
  if (!RARITY || !key) return 0;
  const v = RARITY[key];
  if (v && typeof v === 'object' && typeof v.order === 'number') return v.order;
  const keys = Object.keys(RARITY);
  const i = keys.indexOf(key);
  return i < 0 ? 0 : i;
}

/** 显示名：'普通' / '攻击' 等。缺词时返回空串（不把键名给玩家，UI设计/坑.md #43）。 */
export function labelOf(table, key) {
  if (!table || !key) return '';
  const v = table[key];
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') return v.label || v.name || v.text || '';
  return '';
}

/* ---------- 静态 SVG 片段 ---------- */

const NS = 'http://www.w3.org/2000/svg';

/** 共享渐变（品级描边、费用宝石）。由 cards 在 mount 时放进文档一次；url(#…) 全文档可见，hud 的牌堆查看也能用。 */
export function defsSVG(RARITY) {
  let s = '<svg class="ts-card-defs" width="0" height="0" aria-hidden="true"><defs>';
  const keys = RARITY ? Object.keys(RARITY) : ['common', 'uncommon', 'rare'];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    s += '<linearGradient id="ts-card-rg-' + k + '" x1="0" y1="0" x2="1" y2="1">';
    for (let j = 1; j <= 4; j++) s += '<stop offset="' + ((j - 1) / 3).toFixed(3) + '" style="stop-color:var(--r-' + k + '-' + j + ')"/>';
    s += '</linearGradient>';
  }
  s += '<radialGradient id="ts-card-gem" cx=".38" cy=".32" r=".75">' +
    '<stop offset="0" style="stop-color:var(--space-3)"/><stop offset=".55" style="stop-color:var(--space-1)"/><stop offset="1" style="stop-color:var(--space-0)"/></radialGradient>';
  // 织星白瓷卡框：瓷身 / 罕见珍珠釉 / 靛釉嵌片 / 釉面高光 / 斜向釉光 / 双人底图核光
  const lg = (id, x2, y2, stops) => '<linearGradient id="ts-card-g-' + id + '" x1="0" y1="0" x2="' + x2 + '" y2="' + y2 + '">' +
    stops.map((t) => '<stop offset="' + t[0] + '" style="stop-color:var(' + t[1] + ')' + (t[2] != null ? ';stop-opacity:' + t[2] : '') + '"/>').join('') + '</linearGradient>';
  s += lg('porc', 0, 1, [[0, '--porcelain-hi'], [0.45, '--porcelain'], [1, '--porcelain-2']]);
  s += lg('card', 0, 1, [[0, '--porcelain-hi'], [0.5, '--porcelain'], [1, '--porcelain-2']]);
  s += lg('pearl', 0.35, 1, [[0, '--pearl-hi'], [0.45, '--porcelain'], [1, '--pearl']]);
  s += lg('ind', 0, 1, [[0, '--indigo-2'], [0.6, '--indigo'], [1, '--space-0']]);
  s += lg('glaze', 0, 1, [[0, '--glaze-hi'], [0.35, '--glaze-hi', 0], [1, '--glaze-hi', 0]]);
  s += lg('sheen', 1, 1, [[0, '--glaze-hi', 0], [0.28, '--glaze-hi', 0], [0.38, '--glaze-hi', 0.55], [0.5, '--glaze-hi', 0], [1, '--glaze-hi', 0]]);
  s += '<radialGradient id="ts-card-g-core" cx=".5" cy=".5" r=".5"><stop offset="0" style="stop-color:var(--link);stop-opacity:.55"/>' +
    '<stop offset=".5" style="stop-color:var(--link);stop-opacity:.16"/><stop offset="1" style="stop-color:var(--link);stop-opacity:0"/></radialGradient>';
  s += '</defs></svg>';
  return s;
}

/** 类型图标、整张卡框（下层 + 窗沿层 + 顶层；测试 / 外部预览用）都在 art/frame.js。 */
export { TYPE_ICON, frameSVG } from './art/frame.js';

/** 一层 SVG（卡面 168×236 视框）。--rg = 本品级的描边渐变（引用不是颜色值；颜色在 defsSVG 里按 --r-<键>-* 定义）。 */
const layerSVG = (inner, rk, cls) => '<svg class="ts-card-fsvg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 168 236" width="168" height="236" style="--rg:url(#ts-card-rg-' + rk + ')" aria-hidden="true">' + inner + '</svg>';

/* ---------- 组件 ---------- */

/** 说明文字估宽（汉字 1、半角 0.55）。超过两行（说明区 144px / 15px ≈ 每行 9.6 个汉字宽）的走"长文案"档：
 *  行距收紧、从顶部排起（溢出也只会往卡底走，永远不压名字行）。core 的卡面文案已缩成短句，这是兜底。 */
export const DESC_LONG = 18;
export function descUnits(html) {
  const t = String(html || '').replace(/<[^>]+>/g, '');
  let u = 0;
  for (let i = 0; i < t.length; i++) u += t.charCodeAt(i) > 255 ? 1 : 0.55;
  return u;
}

function el(doc, tag, cls) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

/**
 * 建一张卡的 DOM。view = selectors.cardView 的结果（或 def 兜底）。返回 {root, parts}；parts 里是之后可能要改值的节点（不靠 querySelector 找）。
 * @param {Document} doc
 * @param {Object} view   {id, name, type, rarity, duo, cost, text, kw, art}
 * @param {{size?: string, pid?: string, char?: string, dim?: boolean, skin?: string}} opts   char = 归属角色（起始牌"打击"按它选剑痕 / 弹道）；
 *   pid = 归属玩家（识别色；双人卡的左股 = 这名玩家）
 * @param {{RARITY?: Object, CARD_TYPES?: Object, CARDS?: Object}} data
 */
export function buildCard(doc, view, opts, data) {
  opts = opts || {};
  data = data || {};
  const size = SIZES[opts.size] ? opts.size : 'hand';
  const S = SIZES[size];
  const type = view.type || 'skill';
  const wt = winType(type);            // 卡窗形状（没有专属窗的类型，如诅咒，用切角窗）
  const rk = view.rarity || 'common';
  const tier = rarityTier(data.RARITY, rk);
  const trap = type === 'trap';
  const def = (data.CARDS && data.CARDS[view.id]) || view;
  const art = artOf(view, opts.char, opts.skin);   // opts.skin：'fig' 强制星绘卡面 / 'prog' 强制程序卡面 / 缺省按局外偏好（星绘卡面 2026-11-22）
  const root = el(doc, 'div', 'ts-card ts-r-' + rk + ' ts-t-' + type + (opts.pid ? ' ts-' + opts.pid : ''));
  root.setAttribute('data-ts', 'cardView');
  root.setAttribute('data-id', String(view.id));
  root.setAttribute('data-size', size);
  root.setAttribute('data-tier', String(tier));
  root.setAttribute('data-art', art.kind);
  if (view.duo) { root.setAttribute('data-duo', ''); root.setAttribute('data-l', opts.pid === 'p2' ? 'p2' : 'p1'); }
  if (trap) root.setAttribute('data-trap', '');
  if (view.starter) root.setAttribute('data-starter', '');
  if (opts.dim) root.setAttribute('data-dim', '');
  // 外框尺寸从 layout.js 来（HUD.card / prepCard / miniCard / detail），不在 CSS 里另写一份
  root.style.width = S.w + 'px';
  root.style.height = S.h + 'px';
  const parts = { root: root, desc: null, cost: null, name: null };
  const emblem = art.kind === 'emblem' ? emblemSVG(def, { id: view.id, bold: S.compact }) : '';

  if (S.compact) {
    // —— 精简版：卡窗里的卡图（不出框）+ 名字 + 费用（预备中迷你牌、亮牌条）——
    const clip = el(doc, 'div', 'ts-card-clip');
    const mart = el(doc, 'div', 'ts-card-mart');
    const inner = el(doc, 'div', 'ts-card-marti');
    const mk = Math.round(S.w / 144 * 1000) / 1000;              // 卡窗（卡面 12..156）144 宽铺满迷你牌宽
    inner.style.transform = 'scale(' + mk + ')';
    inner.style.left = Math.round(-12 * mk * 10) / 10 + 'px';
    inner.style.top = Math.round(-12 * mk * 10) / 10 + 'px';
    inner.innerHTML = winArtHTML(view, art, tier, emblem);
    mart.appendChild(inner);
    clip.appendChild(mart);
    const nm = el(doc, 'div', 'ts-card-cnm');
    const nms = el(doc, 'span');
    // 迷你牌（46 宽）只放得下两个 15px 的字：显示前两个字，完整名字在悬停放大的卡面上（也写进 title / aria-label）
    const full = view.name || '';
    nms.textContent = full;
    if (size === 'mini' && full) { root.title = full; root.setAttribute('aria-label', full); }
    nm.appendChild(nms);
    clip.appendChild(nm);
    root.appendChild(clip);
    const cost = el(doc, 'div', 'ts-card-cost');
    const cv = el(doc, 'span', 'ts-card-cv');
    cv.textContent = String(view.cost);
    if (view.costDown) cv.setAttribute('data-down', '');
    cost.appendChild(cv);
    root.appendChild(cost);
    if (view.duo) root.appendChild(el(doc, 'i', 'ts-card-cduo'));
    if (trap) root.appendChild(el(doc, 'i', 'ts-card-cseal'));
    parts.cost = cv; parts.name = nms;
    cv.__twa = { 'data-down': view.costDown ? '' : null };
    return parts;
  }

  // —— 完整卡面（168×236 排版；detail 整体放大）。层序见文件头 ——
  const face = el(doc, 'div', 'ts-card-face');
  if (S.k !== 1) face.style.transform = 'scale(' + (Math.round(S.k * 1000) / 1000) + ')';
  const l0 = el(doc, 'div', 'ts-card-ly');
  l0.innerHTML = layerSVG(frameLower(wt, tier), rk);
  face.appendChild(l0);
  const win = el(doc, 'div', 'ts-card-win');                 // 卡窗层：按卡窗形状裁切（类型通道）
  win.style.clipPath = "path('" + WIN[wt] + "')";
  win.innerHTML = winArtHTML(view, art, tier, emblem);
  face.appendChild(win);
  const l1 = el(doc, 'div', 'ts-card-ly');
  l1.innerHTML = layerSVG(frameUp(wt, tier), rk);
  face.appendChild(l1);
  if (art.kind === 'fig') {                                   // 出框层：卡窗上沿以上，压在卡框和窗沿之上（裁切向窗内多收 SEAM，盖住上沿描线与接缝）
    const pop = el(doc, 'div', 'ts-card-pop');
    pop.style.clipPath = "path('" + polyPath(popClip(wt)) + "')";
    pop.innerHTML = popArtHTML(view, art);
    face.appendChild(pop);
  }
  const l2 = el(doc, 'div', 'ts-card-ly');
  l2.innerHTML = layerSVG(frameTop(type, !!view.duo), rk);
  face.appendChild(l2);
  const cost = el(doc, 'div', 'ts-card-cost');
  const cv = el(doc, 'span', 'ts-card-cv');
  cv.textContent = String(view.cost);
  if (view.costDown) cv.setAttribute('data-down', '');
  cost.appendChild(cv);
  face.appendChild(cost);
  const name = el(doc, 'div', 'ts-card-name');
  const nm = el(doc, 'span', 'ts-card-nm');
  nm.textContent = view.name || '';
  name.appendChild(nm);
  face.appendChild(name);
  const tl = el(doc, 'span', 'ts-card-tl');
  tl.textContent = labelOf(data.CARD_TYPES, type);
  face.appendChild(tl);
  // 流派星座徽章（流派星座 v1，2026-11-21）：卡窗左下角、类型图标正上方（和费用章同一竖线），强调这张卡是星座里的哪颗星。
  // 位置 = 禁区"星座徽"（art/frame.js keepOut）；设置"星座成型提醒"关掉时由 CSS 藏起（src/ui/constellations.css）。opts.cst === false 不画。
  const cb = opts.cst === false ? '' : cardBadgeSVG(view.id, CST_FACE.d);
  if (cb) { const ce = el(doc, 'i', 'ts-card-cst'); ce.innerHTML = cb; face.appendChild(ce); }
  const desc = el(doc, 'div', 'ts-card-desc');
  if (descUnits(view.text) > DESC_LONG) desc.setAttribute('data-long', '');
  const ds = el(doc, 'span');           // flex 居中的富文本外包一层 span（UI设计/坑.md #64）
  ds.innerHTML = view.text || '';
  desc.appendChild(ds);
  face.appendChild(desc);
  if (tier >= 2) {                      // 稀有：悬停时珠光釉扫一次 + 星屑沿口沿闪一次（cards.css，一次性，不常驻）
    face.appendChild(el(doc, 'i', 'ts-card-holo'));
    const du = el(doc, 'div', 'ts-card-ly');
    du.innerHTML = DUST_SVG;
    face.appendChild(du);
  }
  root.appendChild(face);
  parts.desc = ds; parts.descBox = desc; parts.cost = cv; parts.name = nm;
  // 写入缓存起点：之后 refreshCard 只在值变化时写
  desc.__twa = { 'data-long': desc.hasAttribute('data-long') ? '' : null };
  ds.__twh = view.text || '';
  cv.__twt = String(view.cost);
  cv.__twa = { 'data-down': view.costDown ? '' : null };
  nm.__twt = view.name || '';
  return parts;
}

/** 刷新会变的值（说明里按力量 / 虚弱现算的数字、费用、升级后的名字）。w = createWriter 的写入器。 */
export function refreshCard(w, parts, view) {
  if (parts.desc) w.html(parts.desc, view.text || '');
  if (parts.descBox) w.attr(parts.descBox, 'data-long', descUnits(view.text) > DESC_LONG ? '' : null);
  if (parts.cost) { w.text(parts.cost, String(view.cost)); w.attr(parts.cost, 'data-down', view.costDown ? '' : null); }
  if (parts.name) w.text(parts.name, view.name || '');
}

/** 没有呈现状态时（还没开局、或查询出错）用卡定义拼一个最小 view。 */
export function viewFromDef(id, def) {
  def = def || {};
  return {
    id: id, name: def.name || '', type: def.type || 'skill', rarity: def.rarity || 'common', starter: !!def.starter,
    duo: !!def.duo, cost: typeof def.cost === 'number' ? def.cost : 0, text: '', kw: def.kw || [], art: def.art, fx: def.fx,
  };
}

export { NS };
