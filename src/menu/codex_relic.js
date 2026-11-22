/* 星录 ·「遗物」页签（UI 设计 + 前端 2026-11-22，【暂定·待制作人确认】）。
 * 版式（1600×900，不滚动，翻页）：
 *   分组条 40, 100, 1520×72（瓷面板）：流派 / 通用 / 首领 / 一次性 / 星座加护 / 临时增益（每组 已获得 / 合计）+ 这一组的一句说明；
 *   遗物格 40, 188：3 × 3 = 9 件一页，每格 496×178 = 地图 / 宝箱岗的三档遗物外框（relicFrame）+ 遗物章（relicMedal 56）+ 名字 + 档位星与品级（+ 共鸣）
 *     + 来源（第几幕起、从哪里来，codex_relics.relicSource 现算）+ 效果全文（core.selectors.relicView）+ 获得次数；
 *   翻页条 40, 756（按钮 / 滚轮 / ← →，同卡牌页）。
 * 名单 / 分组 / 品级 / 效果全部从 core 现读（src/run/codex_relics.js），数值岗增删遗物不用改界面。
 * 未获得 = 同一枚遗物章的静态剪影 + "？？？"：只露品级（外框档位）和来源，不露名字和效果（同卡牌页只露品级卡框）。起始遗物默认已录入；?codex=all 全部显示。
 * 性能：只在操作后整屏重写；没有动画、rAF、计时器。 */
import * as core from '../core/index.js';
import { esc, btn } from '../run/ui/widgets.js';
import { relicMedal, relicFrame, tierStars, rarityTier } from '../ui/icons.js';
import { RELIC_GROUPS, groupRelics, relicSource, relicProgress } from '../run/codex_relics.js';
import { seenRelics, relicCounts } from '../run/codex.js';

export const RL_PER = 9;
export const RL_LOCK = '还没获得：拿到一次后录入名字和效果';
const groupOf = (st) => (RELIC_GROUPS.some((g) => g.k === st.rg) ? st.rg : RELIC_GROUPS[0].k);
/** 当前组的页数（滚轮 / 键盘翻页与渲染共用）。 */
export const relicPages = (st) => Math.max(1, Math.ceil(groupRelics(groupOf(st)).length / RL_PER));

/** 右上合计（遗物页签换成"遗物已获得"）。 */
export function relicsSumHTML() {
  const p = relicProgress(seenRelics());
  return `<div class="cx-sum ui-on-scene" data-ts="codexSum" data-kind="relics" data-got="${p.got}" data-total="${p.total}"><span>遗物已获得</span><b class="ui-num">${p.got}<span class="of"> / ${p.total}</span></b></div>`;
}
function cardOf(id, on, n, g) {
  const r = core.RELICS[id], rar = core.RARITY[r.rarity] ? r.rarity : 'common', t = rarityTier(rar), R = core.RARITY[rar];
  const medal = relicMedal(id, { size: 56, rarity: rar, cls: on ? '' : 'is-sil', title: r.shared ? '共鸣遗物：对两人同时生效' : '' }) + (on ? '' : '<i class="cx-eq cx-rq" aria-hidden="true">？</i>');
  const rarLine = `<span class="cx-rr">${tierStars(rar)}<span>${esc(R ? R.name : '')}${r.shared ? ' · 共鸣' : ''}</span></span>`;
  const cnt = on && n > 0 ? `<span class="cx-etx is-dim cx-in" data-ts="codexRelicN" data-n="${n}">${g === 'cst' ? `生效 ${n} 场` : `获得 ${n} 次`}</span>` : '';
  const body = on
    ? `<div class="cx-ih"><b class="cx-enm-s">${esc(r.name)}</b>${rarLine}${cnt}</div><span class="cx-etx is-dim">${esc(relicSource(id))}</span><p class="cx-etx">${esc((core.selectors.relicView(id) || {}).text || '')}</p>`
    : `<div class="cx-ih"><b class="cx-enm-s">？？？</b>${rarLine}</div><span class="cx-etx is-dim">${esc(relicSource(id))}</span><p class="cx-etx is-dim">${esc(RL_LOCK)}</p>`;
  return `<div class="cx-rcard ui-p1 rf-host ts-r-${rar}${on ? '' : ' is-lock'}" data-tier="${t}" data-ts="codexRelic" data-id="${esc(id)}" data-on="${on ? 1 : 0}"${on ? ` data-tipr="${esc(id)}"` : ''}>${relicFrame(t, rar)}<span class="cx-rmd">${medal}</span><div class="cx-rb">${body}</div></div>`;
}
/** 整页（外壳 / 页签 / 返回由 menu/codex.js 的 codexHTML 给）。st 字段：rg = 分组键，page = 页码（越界在这里夹住）。 */
export function relicsPageHTML(st) {
  const seen = seenRelics(), cnt = relicCounts(), g = groupOf(st);
  st.rg = g;
  const list = groupRelics(g), pages = Math.max(1, Math.ceil(list.length / RL_PER));
  st.page = Math.max(0, Math.min(st.page | 0, pages - 1));
  const segs = RELIC_GROUPS.map((x) => { const p = relicProgress(seen, x.k); return `<button type="button" class="${x.k === g ? 'is-on' : ''}" data-act="cxRGroup" data-arg="${x.k}" data-ts="codexRelicGroup" data-k="${x.k}"><span>${esc(x.name)} <i class="cx-rgn">${p.got}/${p.total}</i></span></button>`; }).join('');
  const G = RELIC_GROUPS.find((x) => x.k === g);
  const cells = list.slice(st.page * RL_PER, st.page * RL_PER + RL_PER).map((id) => cardOf(id, seen.has(id), cnt[id] | 0, g)).join('');
  const P = relicProgress(seen, g);
  const pager = `<div class="cx-pager cx-rpager ui-on-dark" data-ts="codexPager" data-page="${st.page}" data-pages="${pages}">${btn('', 'cxPage', -1, { icon: 'arrowL', cls: 'cx-pg', off: st.page > 0 ? '' : '已经是第一页', title: '上一页（← / 滚轮）' })}
<span class="ui-num cx-pnow">${st.page + 1}<span class="of"> / ${pages}</span></span>${btn('', 'cxPage', 1, { icon: 'arrowR', cls: 'cx-pg', off: st.page < pages - 1 ? '' : '已经是最后一页', title: '下一页（→ / 滚轮）' })}
<span class="cx-hint">${esc(G.name)}已获得 ${P.got} / ${P.total} · 每页 ${RL_PER} 件 · 滚轮或 ← → 翻页</span></div>`;
  return `<div class="cx-rtools ui-p1" data-ts="codexRelicTools"><div class="ui-seg cx-rsegs" role="group">${segs}</div><p class="cx-etx is-dim cx-rnote">${esc(G.note)}</p></div>
<div class="cx-rgrid" data-ts="codexRelicGrid" data-g="${g}" data-n="${list.length}">${cells}</div>${pager}`;
}
