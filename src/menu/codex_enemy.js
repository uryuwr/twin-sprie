/* 星录 · 敌人页（UI 设计 + 前端 2026-11-21；草图 doc/twin-spire/ui/星录敌人页_v1/，按推荐方案 C「图志页」落地【暂定·待制作人确认】）。
 * 版式（1600×900，一屏放下、不滚动；页内一次只看一种敌人，翻页 = 换下一种）：
 *   目录条 40, 100, 1520×92：幕分段（第一幕 / 第二幕 / 第三幕）+ 本幕全部条目的小立像，按 普通 | 精英 | 首领 分组；点一下跳过去。
 *   立像 40, 208, 480×536：大立像（靛釉井）。右栏 544, 208, 1016×536：名字 / 档位 / 击败次数 → 招式意图摘要 / 机制 / 出没 →
 *   亚种卡（本种下面并排：外观差异 + 机制 + 星蚀强化亚种小立像）；首领换成"阶段一 / 阶段二"卡；精英换成"出没的遭遇"卡（同场敌人小立像）。
 *   翻页条 544, 756：← n / N →（滚轮 / ← → 同效）。
 * 立像 = 游戏同一套骨骼演员渲染的静帧（tools/scenarios/codex_bake.mjs 烘焙成 assets/codex/enemies/<键>.webp，尺寸表 src/run/data/codex_enemy_art.js）：
 *   这里只贴 <img>，不加载演员、不起 rAF、不挂计时器；未录入 = 同一张图的静态剪影（CSS filter 只用在静态元素上）+ "？？？"。
 * 解锁口径和卡牌页一致："见过"才录入（敌人 = 打赢过一场有它的战斗，src/run/codex.js seeEnemies），?codex=all 全部视为已录入。
 * 状态字段（挂在图鉴状态上）：ea = 幕（1..3），es = 当前条目 id（缺省本幕第一条）。 */
import { esc, btn } from '../run/ui/widgets.js';
import { actEntries, CX_ACTS, ACT_NAME, TIER_NAME, TIER_ORDER, enemyProgress, entrySeen, killsOf, subNote, strongNote } from '../run/codex_enemies.js';
import { seenEnemies, enemyKills, codexAllFlag } from '../run/codex.js';
import { ENEMY_ART } from '../run/data/codex_enemy_art.js';

export const EN_LOCK = '还没击败过：在旅途中击败后，录入招式、机制与击败次数';
const STRONG_NOTE = strongNote();   // 星蚀强化的说明（生命倍率从 core.STRONG 现算）：挂在星蚀小签的 title 上，右栏竖向预算放不下常驻一行
const artURL = (k) => new URL(`../../assets/codex/enemies/${k}.webp`, import.meta.url).href;

/** 当前看到的"见过 / 击败"情况（每次渲染读一次存档，不缓存：清空局外进度后立即生效）。 */
export function enemyView() {
  const all = codexAllFlag();
  return { seen: seenEnemies(), kills: enemyKills(), all };
}
const isSeen = (V, k) => V.all || V.seen.has(k);
const killN = (V, k) => killsOf(k, V.kills, V.seen);

/** 当前幕 / 条目（越界、换了幕时夹回本幕第一条）。 */
export function enemyCursor(st) {
  const act = CX_ACTS.includes(st.ea) ? st.ea : 1;
  const list = actEntries(act);
  let i = list.findIndex((e) => e.id === st.es);
  if (i < 0) i = 0;
  st.ea = act; st.es = list[i] ? list[i].id : null;
  return { act, list, i, e: list[i] || null };
}
/** 翻页：d = ±1 → 本幕上一种 / 下一种（夹住，不跨幕）。返回是否变了。 */
export function enemyFlip(st, d) {
  const c = enemyCursor(st);
  const j = Math.max(0, Math.min(c.list.length - 1, c.i + d));
  if (j === c.i) return false;
  st.es = c.list[j].id;
  return true;
}

/* ---------- 立像 ---------- */
/** 一张立像：box = [宽, 高]（设计像素）；脚底对齐框底、横向按脚底居中。缩放按"战斗里多大"（图宽 / r）算，放大不超过 maxK：
 *  体型差照旧看得出（小型敌人在大框里仍偏小），图本身按最长边约 340 拍的，放大到 maxK 也不糊。
 *  没有这张图时（新敌人还没烘焙）退回 alt；都没有就只画空井 + 问号，不报错。 */
function portrait(key, box, on, o = {}) {
  const file = ENEMY_ART[key] ? key : o.alt && ENEMY_ART[o.alt] ? o.alt : null;
  const [bw, bh] = box, cls = `cx-ept${on ? '' : ' is-sil'}${o.cls ? ' ' + o.cls : ''}`;
  const q = !on && o.q ? '<i class="cx-eq" aria-hidden="true">？</i>' : '';
  if (!file) return `<span class="${cls}" style="width:${bw}px;height:${bh}px">${q || '<i class="cx-eq" aria-hidden="true">？</i>'}</span>`;
  const A = ENEMY_ART[file], nw = A.w / (A.r || 1), nh = A.h / (A.r || 1);
  const k = Math.min((bw * (o.fw || 0.88)) / nw, (bh * (o.fh || 0.84)) / nh, o.maxK || 1.4);
  const w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k));
  const m = Math.round(bw * 0.04);
  const left = Math.max(m, Math.min(bw - w - m, Math.round(bw / 2 - A.fx * w)));
  return `<span class="${cls}" style="width:${bw}px;height:${bh}px"><img src="${artURL(file)}" alt="" draggable="false" width="${w}" height="${h}" style="left:${left}px;bottom:${Math.round(bh * 0.06)}px">${q}</span>`;
}

/* ---------- 小件 ---------- */
const tierTag = (t) => `<span class="cx-etg is-${t}"><span>${esc(TIER_NAME[t])}</span></span>`;
/** 击败次数（0 次不画：只会出现在 ?codex=all 的全解锁预览里，满屏"0"没有信息量）。 */
const killsHTML = (n, small) => (n > 0 ? `<span class="cx-ekill${small ? ' is-s' : ''}" data-ts="codexKills" data-n="${n}"><span class="cx-k">击败</span><b class="ui-num">${n}<span class="of"> 次</span></b></span>` : '');
const passHTML = (ps) => ps.map((p) => `<p class="cx-etx"><b>${esc(p.name)}</b>${esc(p.text)}</p>`).join('');

function subCard(V, s) {
  const on = isSeen(V, s.key), ex = s.strong, exOn = !!(ex && isSeen(V, ex.key));
  const exN = ex ? killN(V, ex.key) : 0;
  const exRow = ex ? `<span class="cx-eex" data-ts="codexStrong" data-key="${esc(ex.key)}" data-on="${exOn ? 1 : 0}" title="${esc(STRONG_NOTE)}">${portrait(ex.key, [40, 40], exOn, { cls: 'is-xs' })}<span class="cx-etg is-ex"><span>${exOn ? esc(ex.name) : '星蚀·？？？'}</span></span>${exOn && exN > 0 ? `<span class="cx-etx is-dim">击败 ${exN} 次</span>` : ''}</span>` : '';
  return `<div class="cx-esub" data-ts="codexSub" data-key="${esc(s.key)}" data-on="${on ? 1 : 0}"><div class="cx-esub-top">${portrait(s.key, [104, 104], on, { q: 1 })}
<div class="cx-esub-id"><b class="cx-enm-s">${on ? esc(s.name) : '？？？'}</b>${on ? killsHTML(killN(V, s.key), 1) : '<span class="cx-etx is-dim">遇见后录入</span>'}${exRow}</div></div>
${on ? `<p class="cx-etx"><i>外观</i>${esc(s.looks)}</p><p class="cx-etx"><i>机制</i>${esc(s.mech)}</p>` : '<p class="cx-etx is-dim">外观与机制在第一次击败它之后录入。</p>'}</div>`;
}
const MEET = { normal: '普通战', elite: '精英战', boss: '首领战' };
const PHASE_NAME = { 1: '阶段一', 2: '阶段二', 3: '阶段三' };
function phaseCard(V, e, ph, on, n) {
  const t = n > 2 ? 80 : 104;   // 三段的首领（经纬）卡窄一些，立像跟着缩
  return `<div class="cx-esub" data-ts="codexPhase" data-n="${ph.n}"><div class="cx-esub-top">${portrait(ph.arts[0], [t, t], on, { q: 1, alt: e.keys[0] })}
<div class="cx-esub-id"><span class="cx-k">${PHASE_NAME[ph.n] || ''}</span><b class="cx-enm-s">${on ? esc(ph.name) : '？？？'}</b>${on && ph.note ? `<p class="cx-etx is-dim">${esc(ph.note)}</p>` : ''}</div></div>
${on ? `<p class="cx-etx"><i>招式</i>${esc(ph.moves.join(' · '))}</p>` : '<p class="cx-etx is-dim">击败后录入这一阶段的招式。</p>'}</div>`;
}
function encCard(V, enc) {
  return `<div class="cx-esub is-enc" data-ts="codexEnc"><span class="cx-k">同场</span><b class="cx-enm-s">${esc(enc.name)}</b>
<div class="cx-eencs">${enc.keys.map((k) => portrait(k, [96, 96], isSeen(V, k), { q: 1 })).join('')}</div></div>`;
}

/* ---------- 整页（只拼 HTML；外壳 / 页签 / 返回由 menu/codex.js 的 codexHTML 给） ---------- */
/** 右上合计（敌人页签换成"敌人已录入"）。 */
export function enemySumHTML(V) {
  const p = enemyProgress(V.seen, 0, V.all);
  return `<div class="cx-sum ui-on-scene" data-ts="codexSum" data-kind="enemy" data-got="${p.got}" data-total="${p.total}"><span>敌人已录入</span><b class="ui-num">${p.got}<span class="of"> / ${p.total}</span></b></div>`;
}
export function enemyPageHTML(st) {
  const V = enemyView(), c = enemyCursor(st), e = c.e;
  if (!e) return '';
  const groups = TIER_ORDER.map((t) => c.list.filter((x) => x.tier === t)).filter((g) => g.length);
  const idx = groups.map((g) => `<div class="cx-egrp"><span class="cx-k">${esc(TIER_NAME[g[0].tier])}</span><div class="cx-erow">${g.map((x) => {
    const on = entrySeen(x, V.seen, V.all);
    return `<button type="button" class="cx-eth${x.id === e.id ? ' is-on' : ''}" data-act="cxESel" data-arg="${esc(x.id)}" data-ts="codexEnemy" data-id="${esc(x.id)}" data-on="${on ? 1 : 0}" aria-pressed="${x.id === e.id ? 'true' : 'false'}" title="${on ? esc(x.name) : '？？？'}">${portrait(x.art, [56, 56], on, { cls: 'is-th' })}${on && killN(V, x.keys[0]) > 0 ? `<i class="cx-en">${killN(V, x.keys[0])}</i>` : ''}</button>`;
  }).join('')}</div></div>`).join('<span class="cx-esep"></span>');
  const acts = `<div class="ui-seg cx-eacts" role="group">${CX_ACTS.map((a) => `<button type="button" class="${a === c.act ? 'is-on' : ''}" data-act="cxEAct" data-arg="${a}" data-ts="codexAct"><span>${esc(ACT_NAME[a])}</span></button>`).join('')}</div>`;
  const on = entrySeen(e, V.seen, V.all);
  const head = `<div class="cx-ehead"><b class="cx-name">${on ? esc(e.name) : '？？？'}</b>${tierTag(e.tier)}<span class="cx-etg"><span>${esc(ACT_NAME[e.act])}</span></span>${on ? killsHTML(killN(V, e.keys[0])) : ''}</div>`;
  let rows;
  if (!on) rows = `<p class="cx-etx is-dim" data-ts="codexEnemyLock">${esc(EN_LOCK)}</p><p class="cx-etx is-dim">在${esc(ACT_NAME[e.act])}的${esc(MEET[e.tier])}里遇到</p>`;   // 只给"在哪一类战斗里遇到"（目录分组本来就露着），不露遭遇组合
  else if (e.tier === 'boss') rows = `<div class="cx-erows">${e.hint ? `<span class="cx-k">提示</span><p class="cx-etx">${esc(e.hint)}</p>` : ''}${e.passives.length ? `<span class="cx-k">机制</span><div class="cx-epass">${passHTML(e.passives)}</div>` : ''}</div>`;
  else rows = `<div class="cx-erows"><span class="cx-k">招式</span><div class="cx-echips" data-ts="codexMoves">${e.moves.map((t) => `<span class="cx-echip">${esc(t)}</span>`).join('')}</div>${e.passives.length ? `<span class="cx-k">机制</span><div class="cx-epass">${passHTML(e.passives)}</div>` : ''}<span class="cx-k">出没</span><p class="cx-etx">${esc(e.encs.map((x) => x.name).join(' · '))}</p></div>`;
  let bottom = '';
  if (e.tier === 'boss') bottom = `<div class="cx-esubh"><span class="cx-k">首领阶段</span></div><div class="cx-esubs${e.phases.length > 2 ? ' is-n3' : ''}">${e.phases.map((ph) => phaseCard(V, e, ph, on, e.phases.length)).join('')}</div>`;
  else if (e.subs.length) bottom = `<div class="cx-esubh"><span class="cx-k">亚种 ${e.subs.length}</span><span class="cx-etx is-dim">${esc(subNote(e.act))}</span></div><div class="cx-esubs">${e.subs.map((s) => subCard(V, s)).join('')}</div>`;
  else if (on && e.encs.length) bottom = `<div class="cx-esubh"><span class="cx-k">出没的遭遇</span></div><div class="cx-esubs">${e.encs.slice(0, 2).map((x) => encCard(V, x)).join('')}</div>`;
  const P = enemyProgress(V.seen, c.act, V.all);
  const pager = `<div class="cx-pager cx-epager ui-on-dark" data-ts="codexPager" data-page="${c.i}" data-pages="${c.list.length}">
${btn('', 'cxPage', -1, { icon: 'arrowL', cls: 'cx-pg', off: c.i > 0 ? '' : '已经是本幕第一种', title: '上一种（← / 滚轮）' })}
<span class="ui-num cx-pnow">${c.i + 1}<span class="of"> / ${c.list.length}</span></span>
${btn('', 'cxPage', 1, { icon: 'arrowR', cls: 'cx-pg', off: c.i < c.list.length - 1 ? '' : '已经是本幕最后一种', title: '下一种（→ / 滚轮）' })}
<span class="cx-hint">${esc(ACT_NAME[c.act])}已录入 ${P.got} / ${P.total} · 滚轮或 ← → 换一种 · 点目录跳转</span></div>`;
  return `<div class="cx-eidx ui-p1" data-ts="codexEnemyIdx" data-ea="${c.act}">${acts}<span class="cx-esep"></span>${idx}</div>
<div class="cx-eport" data-ts="codexEnemyArt" data-key="${esc(e.art)}" data-on="${on ? 1 : 0}">${portrait(e.art, [480, 536], on, { q: 1, maxK: 2.6, fw: 0.86, fh: 0.8, cls: 'is-big' })}</div>
<div class="cx-einfo ui-p1" data-ts="codexEnemyInfo" data-id="${esc(e.id)}" data-on="${on ? 1 : 0}">${head}${rows}${bottom}</div>${pager}`;
}
