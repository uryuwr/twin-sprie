/* cards 模块 · 卡图分层（纯函数，返回 HTML 串；node 可测）。卡面合成 v1.1 定稿（doc/twin-spire/ui/卡面合成_v1/）。
 * 卡图种类（按优先级）：
 *   fig    星绘卡面（局外收藏，2026-11-22 起不再是默认）：解锁并选用后才显示离线烘好的人物图（figures_baked.js）→ 程序背景 + 人物（卡窗层 + 出框层）
 *   duo    双人卡：程序背景 + 双人效果底图（duo.js，卡面不放人物）
 *   c3     凛的职业牌与她持有的共享牌采用 C v3 徽记线描，按升级状态加载卡窗原图
 *   glyph  默认：程序背景 + 程序卡面（手绘程序插画 illust*.js，其余由 gen.js 按卡表效果 + 角色元素生成），启动时按需烘焙
 *   emblem 兜底（只在生成器也认不出时出现，单测会报）：程序背景 + 代码纹章（emblem.js）
 * C v3 图层使用自身的背景 URL。其余图层由 bake.js 按 data-k 插入背景样式。 */
import { FIGURES } from './figures.js';
import { BAKED } from './figures_baked.js';
import { glyphFor } from './glyphs.js';
import { skinOn } from './skins.js';
import { baseHTML, strands, DUO_ART_BY_TYPE } from './duo.js';
import { bgKey, glyphKey } from './keys.js';
import { CARDS } from '../../../core/data/cards.js';
import { CHARACTERS } from '../../../core/data/characters.js';

const NAME_TO_CHAR = new Map(Object.entries(CHARACTERS).map(([k, c]) => [c.name, k]));
/** 战斗状态里某名玩家的角色键（按角色名认，同 stage/cast 的 heroFor）；认不出返回 null。 */
export function charOfState(st, pid) {
  const p = st && st.players && pid ? st.players[pid] : null;
  return p ? NAME_TO_CHAR.get(p.name) || null : null;
}

const f1 = (n) => Math.round(n * 10) / 10;

/** 这张卡用哪种卡图。char = 归属角色（三人共有的起始牌按它出对应角色的程序卡面）。
 *  默认一律程序卡面；人物卡图降为局外收藏「星绘卡面」：force === 'fig'（星录收藏页 / 掉落演出）强制显示，force === 'prog' 强制程序卡面，
 *  不传时按局外偏好 skinOn(id)（art/skins.js）。 */
export function artOf(view, char, force) {
  const id = view && view.id;
  const fig = !!(id && BAKED[id] && FIGURES[id]);
  if (fig && force !== 'prog' && (force === 'fig' || skinOn(id))) return { kind: 'fig' };
  if (view && view.duo) return { kind: 'duo' };
  const owner = CARDS[id]?.char;
  if (owner === 'rin' || (owner === 'any' && char === 'rin')) {
    const file = view.upgraded ? id + '_up' : id;
    return { kind: 'c3', url: new URL(`../../../../assets/cards/rin_c3/${file}.webp`, import.meta.url).href };
  }
  const g = glyphFor(id, char);
  if (g) return { kind: 'glyph', glyph: g };
  return { kind: 'emblem' };
}

/** 人物图层在卡面坐标里的矩形（烘焙图整张，含四周透明边）。 */
export function figBox(id) {
  const a = FIGURES[id], b = BAKED[id];
  if (!a || !b) return null;
  const s = b.fit.k / (a.chin - a.eye[1]), p = b.pad / b.kb;
  return { x: f1(b.fit.ex - (a.eye[0] + p) * s), y: f1(b.fit.ey - (a.eye[1] + p) * s), w: f1(b.w / b.kb * s), h: f1(b.h / b.kb * s) };
}
const figEl = (id) => { const r = figBox(id); return `<i class="ts-card-figl" data-k="${id}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></i>`; };

/* 卡图分批烘焙的钩子（bake.js 在浏览器里注册；node 单测里为空，本文件仍是纯函数）：
 *   demand(key)：建卡时这张程序卡图还没烘 → 同步补这一张；flush()：要全量卡图的局内页面（星录 / 商店 / 奖励 / 牌组…）建卡前，把剩下的一次烘完。 */
let demandFn = null, flushFn = null;
export function setArtHooks(o) { demandFn = (o && o.demand) || null; flushFn = (o && o.flush) || null; }
export function artFlush() { if (flushFn) flushFn(); }

/**
 * 卡窗层内容（卡面坐标，外层容器按卡窗形状裁切）。tier = RARITY 的 order。emblemSVG = 现状纹章（emblem 兜底时用）。
 */
export function winArtHTML(view, art, tier, emblem) {
  if (art.kind === 'c3') return `<i class="ts-card-bgl" data-style="c3" style="background-image:url(&quot;${art.url}&quot;)"></i>`;
  const type = view.type || 'skill';
  let s = '';
  if (art.kind === 'glyph') { const k = glyphKey(art.glyph, type, tier); if (demandFn) demandFn(k); s += `<i class="ts-card-bgl" data-k="${k}"></i>`; }
  else s += `<i class="ts-card-bgl" data-k="${bgKey(type, tier)}"></i>`;
  if (art.kind === 'emblem' && emblem) s += `<div class="ts-card-em">${emblem}</div>`;
  if (art.kind === 'fig') s += figEl(view.id);
  if (art.kind === 'duo') s += `<div class="ts-card-xart">${baseHTML(view.duoArt || DUO_ART_BY_TYPE[type] || 'braid', 144, 100, 'ts-card-xbase')}${strands(93)}</div>`;
  return s;
}
/** 出框层内容（只有人物卡有；外层容器按"卡窗上沿以上"裁切）。 */
export function popArtHTML(view, art) { return art.kind === 'fig' ? figEl(view.id) : ''; }
