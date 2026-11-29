/* 覆盖层：行囊（两人 × 牌组 16 张一页 / 遗物 10 件一页 / 物资 8 件一页，分页不滚动）、设置（页签；本局：保存并回主菜单 / 放弃本局）、确认框。
 * Esc / 右键空白 / "关闭"只关栈顶一层（A.ov.back = 下面那层）。 */
import { esc, btn, ic, cardHTML, charName, pagerHTML, inventoryRelicText } from './widgets.js';
import { cardDef, relicDef, rarityName } from '../core_adapter.js';
import { bustHTML } from './portraits.js';
import { relicIcon, relicMedal } from '../../ui/icons.js';
import { itemView, itemIcon, itemCardHTML, itemDef, slotsOf, itemsLive, ITEM_SLOTS } from '../../ui/items.js';   // 星露（v1.8）
import * as core from '../../core/index.js';
import * as flow from '../flow.js';
import { loadLanSave, loadLanCopy } from '../../net/app_net.js';
import { getPowerSave, setPowerSave } from '../../battle/stage/cast.js';
import { getGlobalStage, QUALITY_KEY } from '../../render/stage.js';   // 画质档（设置 → 画质，UI 美术 2026-11-21）
import { getCutinMode, setCutinMode, CUTIN_MODES, CUTIN_MODE_LABEL } from '../../render/cutin/settings.js';
import { getSettings as audioSettings, setSetting as setAudio, variants as audioVariants, setVariant as setAudioVariant, resetVariants as resetAudioVariants } from '../../audio/index.js';
import { codexOverlayHTML, codexAct } from '../../menu/codex.js';
import { skinChipHTML } from './skin_ui.js';   // 星绘卡面：行囊里逐张切换（2026-11-22）
import { cstRemindOn, setCstRemind } from '../constellation.js';
import { tipsMode, setTipsMode, resetTips, seenCount } from '../../tutorial/store.js';
import { getStoryMode, setStoryMode, STORY_MODES, STORY_MODE_LABEL, getStoryTyping, setStoryTyping, STORY_TYPES, STORY_TYPE_LABEL } from '../../story/settings.js';
import { STORY_META } from '../../story/settings.js';
import { ENDING_NAME } from '../../story/gate.js';
import { fsPref, setFsPref, fsSupported } from '../../ui/session_guard.js';   // 全屏游玩（防 SL v1 同批：进度保护）

const PER = 16;
const TYPE_ORDER = ['attack', 'skill', 'power', 'trap', 'curse'];

export function renderOverlay(A) {
  const o = A.ov;
  if (o.t === 'cf') {
    // o.no / o.noLabel：取消也要发指令的确认（局域网"搭档想重打本局"）；o.sub：确认框第二行小字
    return `<div class="rn-ov"><div class="rn-cf rn-panel" data-ts="runConfirm"><b>${esc(o.text)}</b>${o.sub ? `<p class="rn-dim">${esc(o.sub)}</p>` : ''}<div class="rn-row">${btn(esc(o.noLabel || '取消'), o.no || 'ovClose')}${btn(esc(o.yesLabel || '确认'), o.yes, null, { kind: 'pri' })}</div></div></div>`;
  }
  if (o.t === 'set') return settingsHTML(A, o);
  if (o.t === 'contPick') return contPickHTML();
  if (o.t === 'item') return itemHTML(A, o);           // 星露：局内点瓶位（看 / 战斗外喝 / 丢弃）
  if (o.t === 'itemTake') return itemTakeHTML(A, o);   // 星露：瓶位满了时替换哪一瓶 / 放弃
  if (o.t === 'healDrop') return healDropHTML(A, o);   // 11.27 #9：回血星露丢弃/替换前选择喝给谁
  if (o.t === 'codex' || o.t === 'cxCard') return codexOverlayHTML(A, o);   // 星录（图鉴）与卡牌详情：src/menu/codex.js
  return deckHTML(A, o);
}

function contPickHTML() {
  const sv = flow.loadSave(), rawLan = loadLanSave(), lanCopy = loadLanCopy();
  const singleSv = sv && !sv.result ? sv : null;
  const lanSv = rawLan && rawLan.run && !rawLan.run.result ? rawLan : null;
  const card = (badge, title, sub, actions) =>
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:var(--radius-m);background:var(--surf-2);border:1px solid var(--edge);max-height:88px;box-sizing:border-box">`
    + `<div style="min-width:0;display:flex;flex-direction:column;gap:4px">`
    + `<div style="display:flex;align-items:center;gap:8px"><span class="ui-chip">${esc(badge)}</span><b style="font:var(--fw-em) var(--fs-m)/1.2 var(--font-ui);color:var(--text)">${esc(title)}</b></div>`
    + `<span style="font:var(--fw-body) var(--fs-s-ui)/1.2 var(--font-ui);color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}</span>`
    + `</div>`
    + `<div style="display:flex;align-items:center;gap:8px;flex:none">${actions}</div>`
    + `</div>`;
  const cards = [];
  const teamStr = (r) => `${charName(r.chars.p1)} + ${charName(r.chars.p2)}`;
  const progStr = (r) => `第 ${r.act || 1} 幕 第 ${r.floor} 层 · ${teamStr(r)}`;
  if (singleSv) {
    cards.push(card('单人双控', '单人存档', progStr(singleSv), btn('继续单人', 'contSingle', null, { kind: 'pri', sm: true })));
  }
  if (lanSv) {
    const codeStr = lanSv.code ? `房间 ${lanSv.code}` : '局域网主机';
    cards.push(card('局域网主机', codeStr, progStr(lanSv.run), btn('重开房间续档', 'contLanHost', null, { kind: 'pri', sm: true })));
  }
  if (lanCopy) {
    const codeStr = lanCopy.code ? `房间 ${lanCopy.code}` : '2P 副本';
    const acts = btn('重连房间', 'contLanJoin', null, { kind: 'pri', sm: true }) + btn('转为单人继续', 'contLanToSingle', null, { sm: true });
    cards.push(card('局域网 2P', codeStr, progStr(lanCopy.run), acts));
  }
  const body = cards.length
    ? `<div style="display:flex;flex-direction:column;gap:10px">${cards.join('')}</div>`
    : `<p class="rn-dim">还没有可用存档</p>`;
  return `<div class="rn-ov"><div class="rn-ovp rn-panel" data-ts="runContPick" style="left:50%;right:auto;top:50%;bottom:auto;transform:translate(-50%,-50%);width:min(560px,92vw);max-height:none;overflow:visible;padding:20px 24px">`
    + `<h3>选择继续的旅程</h3>${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '关闭（Esc）' })}`
    + `${body}</div></div>`;
}

function deckHTML(A, o) {
  // 行囊（局内查看岗 2026-11-21，制作人 #3 / #22）：一块面板 = 人物切换（两人都能看）+ 牌组 / 遗物 / 物资三页签 + 翻页（不滚动）。
  // 地图、局内各页（topBar 的"行囊"）、头像小卡、战斗右上都打开它；o = {t: 'deck', pid, tab: 'cards' | 'relic' | 'sup', page, sort}
  const run = A.run, P = run.P[o.pid] || run.P.p1;
  if (!run.P[o.pid]) o.pid = 'p1';
  if (!BAG_TABS.some(([k]) => k === o.tab)) o.tab = 'cards';
  const sups = supplyItems(P);
  let body, pages = 1;
  if (o.tab === 'relic') {
    pages = Math.max(1, Math.ceil(P.relics.length / PER_R));
    o.page = Math.max(0, Math.min(o.page, pages - 1));
    body = P.relics.length ? `<div class="pv-bag-list" data-ts="bagRelics">${P.relics.slice(o.page * PER_R, o.page * PER_R + PER_R).map((r) => bagRow(r, relicMeta(r), inventoryRelicText(r))).join('')}</div>`
      : `<div class="pv-bag-empty">${ic('rock', 40)}<span>还没有遗物：星匣、精英、首领、商店柜台都能拿到</span></div>`;
  } else if (o.tab === 'sup') {
    pages = Math.max(1, Math.ceil(sups.length / PER_S));
    o.page = Math.max(0, Math.min(o.page, pages - 1));
    const hpLabel = run.step?.t === 'battle' ? '入战生命' : '生命';
    const stats = [['heart', hpLabel, `${P.hp}<small> / ${P.maxHp}</small>`], ['coin', '金币', P.gold], ['deck', '牌组', `${P.deck.length}<small> 张 · 已升级 ${P.deck.filter((c) => c.up).length}</small>`]];
    body = `<div class="pv-bag-stats" data-ts="bagStats">${stats.map(([icon, k, v]) => `<span class="pv-bag-stat">${ic(icon, 24)}<i>${k}</i><b>${v}</b></span>`).join('')}</div>`
      + (sups.length ? `<div class="pv-bag-list is-sup" data-ts="bagSupplies">${sups.slice(o.page * PER_S, o.page * PER_S + PER_S).map((x) => bagRow(x.r, x.meta, x.text, x.item)).join('')}</div>`
        : `<div class="pv-bag-empty is-sup">${ic('chest', 40)}<span>身上没有常驻物资或临时增益（金币、最大生命这类物资拿到时就用掉了）</span></div>`);
  } else {
    let list = P.deck.slice();
    if (o.sort === 'type') list.sort((a, b) => TYPE_ORDER.indexOf((cardDef(a.id) || {}).type) - TYPE_ORDER.indexOf((cardDef(b.id) || {}).type));
    if (o.sort === 'cost') list.sort((a, b) => String((cardDef(a.id) || {}).cost).localeCompare(String((cardDef(b.id) || {}).cost)));
    pages = Math.max(1, Math.ceil(list.length / PER));
    o.page = Math.max(0, Math.min(o.page, pages - 1));
    const skm = flow.loadMeta();   // 星绘卡面：已拥有的卡下方挂一个"星绘 / 程序"小开关（2026-11-22）
    body = `<div class="rn-dk-grid pv-bag-cards">${list.slice(o.page * PER, o.page * PER + PER).map((c) => { const chip = skinChipHTML(c.id, skm); const card = cardHTML(c.id, c.up, { s: 0.86, for: o.pid }); return chip ? `<div class="sk-dw">${card}${chip}</div>` : card; }).join('')}</div>`;
  }
  const n = { cards: P.deck.length, relic: P.relics.length, sup: sups.length };
  // 人物切换 = 取值（胶囊分段，UI v2）；页签 = 下划线文字（同设置页）
  const who = `<div class="ui-seg pv-bag-who" role="tablist" aria-label="看谁的行囊">${['p1', 'p2'].map((q) => `<button type="button" class="ts-${q}${o.pid === q ? ' is-on' : ''}" data-act="ovTab" data-arg="${q}:${o.tab}" data-ts="bagWho" data-pid="${q}">${bustHTML(run.P[q].ch, charName(run.P[q].ch), 28, 'pv-bag-av')}<span>${esc(charName(run.P[q].ch))}</span><small>${q === 'p1' ? '1P' : '2P'}</small></button>`).join('')}</div>`;
  const tabs = BAG_TABS.map(([k, name]) => `<button type="button" class="rn-set-tab${o.tab === k ? ' is-on' : ''}" data-act="ovTab" data-arg="${o.pid}:${k}" data-ts="bagTab" data-tab="${k}"><span>${name} <b class="pv-bag-n">${n[k]}</b></span></button>`).join('');
  const sorts = o.tab === 'cards' ? `<div class="ui-seg pv-bag-sort">${[['get', '获得顺序'], ['type', '类型'], ['cost', '费用']].map(([k, nm]) => `<button type="button" class="${o.sort === k ? 'is-on' : ''}" data-act="ovSort" data-arg="${k}"><span>${nm}</span></button>`).join('')}</div>` : '';
  const pager = pagerHTML(o.page, pages, 'ovPage', { ts: 'bagPager' });
  return `<div class="rn-ov"><div class="rn-ovp rn-panel pv-bagp ts-${o.pid}" data-ts="runDeck" data-pid="${o.pid}" data-tab="${o.tab}"><div class="pv-bag-h"><h3>行囊</h3>${who}</div>${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '关闭（Esc）' })}
<div class="rn-set-tabs pv-bag-tabs">${tabs}<span class="rn-sp"></span>${sorts}</div><div class="pv-bag-body">${body}</div><div class="pv-bag-foot">${pager}</div></div></div>`;
}
const PER_R = 10, PER_S = 8;
const BAG_TABS = [['cards', '牌组'], ['relic', '遗物'], ['sup', '物资']];
/** 遗物一行的小字：品级 · 来源 · 共鸣。 */
function relicMeta(r) {
  const src = r.boss ? '首领' : r.start ? '起始' : r.supply ? '着陆物资' : '';
  return [rarityName(r.rarity || 'common'), src, r.once ? '拾取时已生效' : r.res ? '共鸣：两人都生效' : ''].filter(Boolean).join(' · ');
}
/** 物资页的条目：身上的着陆物资（常驻效果的那些，也算遗物）+ 临时增益（还剩几场）。金币 / 最大生命 / 删打击这类物资拿到时就用掉了，不列。 */
function supplyItems(P) {
  // 星露（v1.8）列在最前：瓶位里的每一瓶（行里图标换成瓶子）
  const out = slotsOf(P.items, ITEM_SLOTS).map((id, i) => (id ? { r: { name: itemView(id).name, rarity: itemView(id).rarity }, item: id, meta: `星露 · 第 ${i + 1} 瓶 · ${rarityName(itemView(id).rarity)} · ${itemView(id).targetName}`, text: itemView(id).text + (itemView(id).canAlly ? '（投给搭档 +50%）' : '') } : null)).filter(Boolean);
  out.push(...P.relics.filter((r) => r.supply && !r.once).map((r) => ({ r, meta: `着陆物资 · ${rarityName(r.rarity || 'common')} · 常驻（也在遗物页）`, text: inventoryRelicText(r) })));
  for (const t of P.temp || []) {
    const d = relicDef(t.id) || {};
    out.push({ r: Object.assign({}, d, { id: t.id, name: t.name || d.name, rarity: d.rarity || 'common' }), meta: `临时增益 · 还剩 ${t.n} 场战斗`, text: d.text || '' });
  }
  return out;
}
/** 列表一行（遗物 / 物资）：图标章 + 名字 + 小字 + 效果全文（2 行内放得下：最长约 61 字）。 */
function bagRow(r, meta, text, item) {
  return `<div class="pv-bag-row ts-r-${r.rarity || 'common'}${r.res ? ' is-res' : ''}" data-ts="bagRow"${item ? ' data-item="' + esc(item) + '"' : ''}><span class="pv-bag-ic${item ? '' : ' is-medal'}">${item ? itemIcon(item, { size: 40 }) : relicMedal(r, { size: 56 })}</span>`
    + `<span class="pv-bag-tx"><span class="pv-bag-nm"><b>${esc(r.name)}</b><i>${esc(meta)}</i></span><span class="pv-bag-t">${esc(text || '')}</span></span></div>`;
}

/* ---------- 星露（v1.8，局内 UI 岗 2026-11-22）：局内点瓶位 / 满了替换 ---------- */
const otherP = (p) => (p === 'p1' ? 'p2' : 'p1');
/** 局域网里只能动自己的瓶；规则没接上时一律说明原因（按钮照样可点，点了在提示条说）。 */
function itemOff(A, pid) {
  if (!itemsLive()) return '星露还没接入（规则岗在做）';
  if (A.run.mode === 'net' && A.net && A.net.pid && A.net.pid !== pid) return '这是搭档的星露：由搭档自己用';
  return '';
}
function itemHTML(A, o) {
  const run = A.run, P = run.P[o.pid], id = P ? slotsOf(P.items, ITEM_SLOTS)[o.slot] : null;
  if (!id) return '';
  const v = itemView(id), off = itemOff(A, o.pid), q = otherP(o.pid), rar = rarityName(v.rarity);
  const use = v.outOfBattle && v.canAlly
    ? btn(`给${esc(charName(P.ch))}自己用`, 'itemUseOut', `${o.pid}:${o.slot}:${o.pid}`, { off }) + btn(`投给${esc(charName(run.P[q].ch))}（+50%）`, 'itemUseOut', `${o.pid}:${o.slot}:${q}`, { kind: 'pri', off })
    : v.outOfBattle ? btn('现在用', 'itemUseOut', `${o.pid}:${o.slot}:${o.pid}`, { kind: 'pri', off }) : '';
  return `<div class="rn-ov"><div class="rn-ovp rn-panel pv-itp ts-${o.pid}" data-ts="itemPanel" data-pid="${o.pid}" data-slot="${o.slot}">${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '关闭（Esc）' })}`
    + `<div class="pv-itp-h"><span class="pv-itc-ic">${itemIcon(id, { size: 48 })}</span><span><b>${esc(v.name)}</b><i>${esc(charName(P.ch))}的第 ${o.slot + 1} 瓶 · ${esc(rar)} · 目标：${esc(v.targetName)}</i></span></div>`
    + `<p class="pv-itp-t">${esc(v.text)}</p>${v.canAlly && v.allyText ? `<p class="pv-itp-a">${esc(/^投给搭档/.test(v.allyText) ? v.allyText : '投给搭档 +50%：' + v.allyText)}</p>` : ''}`
    + `<p class="pv-itp-n">${v.outOfBattle ? '战斗内外都能用；不耗能量、不算出牌' : '只能在战斗里用：战斗中点顶栏的这一瓶，再选目标'}</p>`
    + `<div class="rn-row">${btn('丢弃', 'itemDrop', `${o.pid}:${o.slot}`, { cls: 'is-danger', off: off && !/搭档/.test(off) ? '' : off })}${use}</div></div></div>`;
}
/** 11.27 #9：是否属于战斗外可喝的回血星露。 */
function isHealDew(id) {
  const d = itemDef(id);
  return !!(d && d.outOfBattle && d.fx && d.fx.heal);
}
function healDropHTML(A, o) {
  const run = A.run, p = o.pid, q = otherP(p), P = run.P[p], Q = run.P[q];
  const v = itemView(o.id);
  const selfFx = core.itemFx ? core.itemFx(o.id, false) : { heal: 12 };
  const allyFx = core.itemFx ? core.itemFx(o.id, true) : { heal: 18 };
  const verb = o.mode === 'replace' ? '替换掉' : o.mode === 'abandon' ? '放弃' : '丢弃';
  return `<div class="rn-ov"><div class="rn-ovp rn-panel pv-itp ts-${p}" data-ts="healDropPanel" data-pid="${p}">${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '取消（Esc）' })}`
    + `<div class="pv-itp-h"><span class="pv-itc-ic">${itemIcon(o.id, { size: 48 })}</span><span><b>${verb}「${esc(v.name)}」前先喝掉？</b><i>可以选择给自己或搭档喝，再完成${verb}</i></span></div>`
    + `<p class="pv-itp-t">${esc(charName(P.ch))} 当前生命 <b>${P.hp}/${P.maxHp}</b> · ${esc(charName(Q.ch))} 当前生命 <b>${Q.hp}/${Q.maxHp}</b></p>`
    + `<p class="pv-itp-a">给自己回复 +${selfFx.heal} 生命；投给搭档享受 +50% 回复 +${allyFx.heal} 生命</p>`
    + `<div class="rn-row">${btn(`不喝，直接${verb}`, 'healDropGo', 'none', { cls: 'is-danger' })}${btn(`给${esc(charName(P.ch))}喝 (+${selfFx.heal})`, 'healDropGo', p)}${btn(`投给${esc(charName(Q.ch))}喝 (+${allyFx.heal})`, 'healDropGo', q, { kind: 'pri' })}</div></div></div>`;
}
function itemTakeHTML(A, o) {
  const run = A.run, P = run.P[o.pid], slots = slotsOf(P.items, ITEM_SLOTS), v = itemView(o.id);
  const pick = slots.map((id, i) => `<button type="button" data-act="itemTakeAt" data-arg="${i}" data-ts="itemReplace" data-slot="${i}" title="丢掉这一瓶，换成「${esc(v.name)}」"><span class="pv-itp-lab">现在的第 ${i + 1} 瓶</span>${id ? itemCardHTML(id) : ''}<span>换掉第 ${i + 1} 瓶</span></button>`).join('');
  return `<div class="rn-ov"><div class="rn-ovp rn-panel pv-itp is-swap ts-${o.pid}" data-ts="itemTakePanel" data-pid="${o.pid}"><div class="pv-itp-h"><span><b>瓶位满了</b><i>先看新的和现在带着的效果，再决定换哪一瓶</i></span></div>`
    + `<div class="pv-itp-swap"><div class="pv-itp-new"><span class="pv-itp-lab">新的 · ${esc(v.name)}</span>${itemCardHTML(o.id)}</div><div class="pv-itp-pick">${pick}</div></div>`
    + `<p class="pv-itp-n">被换掉的那瓶就没了；也可以放弃新的这瓶。</p>`
    + `<div class="rn-row">${btn('放弃新的这瓶', 'itemTakeNo', null, {})}</div></div></div>`;
}
/** 拿到一瓶星露（奖励 / 商店 / 事件都走这里）：有空位直接放；满了弹"替换哪一瓶 / 放弃"。规则指令 itemTake（replace：空位 null、替换的下标、放弃 −1）。 */
export function offerItem(A, pid, id, opt) {
  if (!A.run || !id) return;
  const P = A.run.P[pid], cmd = Object.assign({ t: 'itemTake', pid, id }, (opt && opt.cmd) || {});   // opt.cmd：别的指令带 replace（商店 = buy）
  if (!itemsLive()) { A.toast('星露还没接入（规则岗在做）', true); return; }
  if (slotsOf(P.items, ITEM_SLOTS).some((x) => !x)) { A.cmd(Object.assign({}, cmd, { replace: null })); return; }
  A.ov = { t: 'itemTake', pid, id, cmd, back: A.ov || null };
  A.renderOv();
}

const SET_ROWS = {
  // 省电模式：战斗角色待机静止（只在出手 / 受击时动），默认关；存 localStorage（cast.js setPowerSave），正在打的战斗立即切换
  // UI 视觉系统 v2：每行"名称 + 一句说明"在左、分段开关在右（说明从页底长句拆到各行）
  show: [['演出速度', 'speed', ['1×', '1.5×', '2×'], '战斗演出的播放倍率；阅读类提示不受影响（原型只记录选择）'], ['减少动态', 'motion', ['关', '开'], '关掉震屏、闪白和循环动画，改为直接出现（原型只记录选择）'], ['切入演出', 'cutin', CUTIN_MODES.map((m) => CUTIN_MODE_LABEL[m]), '双人卡、稀有卡、合体技、首领登场的特写；精简 = 只留合体技、首领与双人卡首次；演出中点击或按 Esc / 空格跳过'],
    // 流派星座（2026-11-21）：选卡时的星座徽章 / 点亮进度 / "拿了它就成型"、卡面的星座徽章；默认开，存 localStorage 'ts.cst'，局内随时生效（只改 <html data-cst>）
    ['星座成型提醒', 'cst', ['关', '开'], '选卡时显示这张卡属于哪个星座、点亮了几颗，卡面也显示星座徽章；星录里的星座筛选不受影响']],
  // 声音（音频岗 2026-11-21 接上效果；音效补完 2026-11-21 加音乐 + 音色细项）：五条滑条 [data-aset]（input 事件由 src/audio/run_audio.js 接，写 localStorage 'ts.audio'）+ 静音
  sound: [['总音量', 'master'], ['音效', 'sfx'], ['界面', 'ui'], ['环境', 'amb'], ['音乐', 'music']],
  ctl: [],
};
const segOf = (k, vals, cur) => `<span class="rn-segc">${vals.map((v) => btn(v, 'setVal', k + ':' + v, { sm: true, on: cur === v })).join('')}</span>`;
const setRow = (label, desc, ctl) => `<div class="rn-set-row"><div class="rn-set-lb"><b>${label}</b>${desc ? `<span>${desc}</span>` : ''}</div>${ctl}</div>`;
/* 设置 → 画质（UI 美术 2026-11-21）：高 / 中 / 低三档接全局舞台 setQuality（立即生效、存 localStorage 'ts.render.quality'）；省电模式从"显示"挪过来，和画质并排说清"各管什么"。
 * 每档实际差别（数值来自 src/render/stage.js QUALITY、vfx_recipes TIER、cutin settings、敌人变体）写进说明区；低档时战场上的血条 / 意图牌 / 跳字退回界面层（DOM）画。 */
const Q_LABEL = { high: '高', mid: '中', low: '低' };
const Q_KEY = { 高: 'high', 中: 'mid', 低: 'low' };
const Q_NOTE = {
  high: '全分辨率环境 · 泛光与颗粒 · 战斗中景 / 前景装饰 · 特效粒子全量 · 切入演出带形变与光扫',
  mid: '环境 3/4 分辨率 · 泛光与颗粒 · 不画中景 / 前景装饰 · 特效粒子 7 成 · 切入演出用平面立绘',
  low: '环境半分辨率 · 关泛光与颗粒 · 特效粒子 4 成半 · 敌人不画花纹装饰；战场血条 / 意图牌 / 伏星位 / 跳字改由界面层（DOM）画：读数不变，不吃场景光、不跟镜头推拉',
};
function gfxHTML(A) {
  const gs = getGlobalStage();
  const on = !!(gs && gs.ok), cur = on ? gs.quality : null;
  let stored = null;
  try { stored = localStorage.getItem(QUALITY_KEY); } catch (e) { stored = null; }
  const auto = !stored || stored === 'auto';
  const seg = on ? `<span class="rn-segc">${['high', 'mid', 'low'].map((q) => btn(Q_LABEL[q], 'setVal', 'quality:' + Q_LABEL[q], { sm: true, on: cur === q })).join('')}</span>`
    : `<span class="rn-segc">${['high', 'mid', 'low'].map((q) => btn(Q_LABEL[q], null, null, { sm: true, off: '当前是旧画面（这台电脑没有 WebGL2，或网址带了 ?render=legacy）：画质档不起作用' })).join('')}</span>`;
  const qDesc = on ? `${auto ? `按这台电脑自动选了「${Q_LABEL[cur]}」` : '你手动选的档'}；切换立即生效，保存在本机；觉得卡就降一档` : '当前是旧画面，没有画质档';
  const qRow = setRow('画质', qDesc, `<span class="rn-row">${seg}${on && !auto ? btn('恢复自动', 'setVal', 'quality:auto', { sm: true, title: '按这台电脑的显卡重新自动选档' }) : ''}</span>`);
  const psRow = setRow('省电模式', '画质管画多精细，省电管不动时画不画：开了以后待机时角色与背景都停住（零动画帧），环境底噪和音乐也关掉', segOf('powerSave', ['关', '开'], A.settings.powerSave));
  // 全屏游玩（玩法系统 · 进度保护批 2026-11-21，【暂定】）：默认关；开 = 这次进入全屏，下次打开不会自动全屏
  const fsRow = setRow('全屏游玩', fsSupported(A.doc) ? '开 = 这次进入全屏；下次打开不会自动全屏，要再点主菜单「全屏游玩」或退出后的「回到全屏」。Esc 照常关弹层（Chrome / Edge 长按 Esc 退出全屏）' : '这个浏览器不支持全屏', segOf('fs', ['关', '开'], fsPref() ? '开' : '关'));
  const notes = on ? `<div class="rn-set-qnote ui-well" data-ts="qualityNote">${['high', 'mid', 'low'].map((q) => `<p class="${cur === q ? 'is-on' : ''}"><b>${Q_LABEL[q]}</b><span>${Q_NOTE[q]}</span></p>`).join('')}</div>` : '';
  return `<div class="rn-set-rows">${qRow}${psRow}${fsRow}</div>${notes}`;
}
function settingsHTML(A, o) {
  A.settings = A.settings || { speed: '1×', motion: '关', vol: '80' };
  A.settings.powerSave = getPowerSave() ? '开' : '关';
  A.settings.cst = cstRemindOn() ? '开' : '关';
  A.settings.cutin = CUTIN_MODE_LABEL[getCutinMode()];
  const keys = [['Tab', '战斗：切换操作的角色 · 商店：切换柜台付钱的人'], ['E', '结束回合（战斗）'], ['Esc', '关闭弹层 / 取消选中'], ['← →', '地图左右卷动（也可以拖动、滚轮）']];
  let body, foot = '';
  if (o.tab === 'run') {
    body = A.run ? `<div class="rn-set-rows">${(A.run.mode === 'net' ? setRow('模式', '局域网：两台电脑各控一名角色（主机定序与存档）', `<span class="rn-chip">局域网 · ${A.net && A.net.pid === 'p1' ? '主机 1P' : '2P'}</span>`) : setRow('模式', '单人双控：一人操控两名角色（战斗里 Tab 切换）', `<span class="rn-chip">单人双控</span>`))}${setRow('归途星图', '首次击败每幕首领点亮一段', `<b class="rn-num">${A.run.frags || 0} / 4</b>`)}${restartRow(A)}${setRow('放弃本局', '按已到达的层数结算成星图点，不能撤销', btn('放弃本局', 'abandon', null, { cls: 'is-danger', off: A.run.mode === 'net' ? '局域网：放弃要两人都同意；先"回到主页"离开房间' : A.run.step && A.run.step.t === 'battle' ? '战斗中不能放弃本局：先回到主页，或打完这一场' : '' }))}</div>` : '<p class="rn-dim">不在局内</p>';
  } else if (o.tab === 'gfx') {
    body = gfxHTML(A);
    foot = '画质与省电都保存在本机；局域网里两人各自设置';
  } else if (o.tab === 'sound') {
    const a = audioSettings();
    body = `<div class="rn-set-rows is-dense">${SET_ROWS.sound.map(([label, k]) => { const v = Math.round(a[k] * 100); return setRow(label, '', `<input type="range" class="rn-set-range" min="0" max="100" step="5" value="${v}" data-aset="${k}" aria-label="${label}"><b class="rn-num" data-aval>${v}</b>`); }).join('')}`
      + setRow('静音', '', segOf('mute', ['关', '开'], a.mute ? '开' : '关'))
      + setRow('音色细项', '16 个关键音效各有 A / B 两版：试听后选一版，保存在本机', btn('打开', 'setTab', 'soundAB', { sm: true })) + '</div>';
    foot = '立即生效并保存在本机；省电模式下环境底噪和音乐会关掉，音效照常';
  } else if (o.tab === 'soundAB') {
    // 音色细项（音效补完 2026-11-21）：16 项 × 试听 A / 试听 B / 选用（abSet → localStorage 'ts.audio.ab'）；两列 8 行，不滚动
    const rows = audioVariants().map((x) => `<div class="rn-ab-row"><b title="${esc(x.label)}">${esc(x.label.replace(/（[^）]*）/g, ''))}</b><span class="rn-ab-ctl">${btn('▶ A', 'abPlay', x.id + ':a', { sm: true, cls: 'is-chip', title: '试听 A 版' })}${btn('▶ B', 'abPlay', x.id + ':b', { sm: true, cls: 'is-chip', title: '试听 B 版' })}<span class="rn-segc">${['a', 'b'].map((v) => btn(v.toUpperCase(), 'abSet', x.id + ':' + v, { sm: true, on: x.v === v })).join('')}</span></span></div>`).join('');
    body = `<div class="rn-ab-head">${btn('◀ 返回声音', 'setTab', 'sound', { sm: true })}<span class="rn-dim">▶ 试听，A / B 选用（立即生效）</span>${btn('全部恢复 A', 'abReset', null, { sm: true })}</div><div class="rn-ab-grid">${rows}</div>`;
    foot = '选择保存在本机（localStorage）；制作人定稿后会写回音色库的默认值';
  } else if (o.tab === 'story') {
    // 剧情演出（剧情演出岗 2026-11-21）：完整 / 精简 / 跳过（localStorage 'ts.story'）、文字逐字 / 整句（'ts.story.type'）、本机达成过的结局
    A.settings.story = STORY_MODE_LABEL[getStoryMode()];
    A.settings.storyType = STORY_TYPE_LABEL[getStoryTyping()];
    let got = [];
    try { got = (JSON.parse(localStorage.getItem(STORY_META) || 'null') || { endings: [] }).endings || []; } catch (e) { got = []; }
    body = `<div class="rn-set-rows">${setRow('剧情', '开场、着陆、首领战前后、虫洞过场与结局。精简 = 只留关键句；跳过 = 不放剧情（结局投票照常）。剧情中 Esc 跳过、L 回看、F 快进', segOf('story', STORY_MODES.map((m) => STORY_MODE_LABEL[m]), A.settings.story))}`
      + setRow('文字', '台词逐字出现，或整句一次出现（点击都能直接补全）', segOf('storyType', STORY_TYPES.map((m) => STORY_TYPE_LABEL[m]), A.settings.storyType))
      + setRow('已达成的结局', '第一次达成某个结局时记在本机（只解锁剧情，不加数值）', `<span class="rn-row">${['home', 'stay', 'pact'].map((k) => `<span class="rn-chip${got.includes(k) ? ' is-ind' : ''}">${got.includes(k) ? ic('check', 14) : ''}${esc(ENDING_NAME[k])}</span>`).join('')}</span>`) + '</div>';
    foot = '只影响本机怎么看；局域网里两人各自设置，进度仍然一起走';
  } else if (o.tab === 'ctl') {
    // 新手提示（新手教学岗 2026-11-21）：开 / 关 + 重置（存局外存档 ts_run_meta_v1.tut；显示放不下第 6 行，放在"操作"页第一行）
    A.settings.tips = tipsMode() === 'off' ? '关' : '开';
    const tipRow = setRow('新手提示', `啾比在新东西第一次出现时指一下，每条只说一次（已说过 ${seenCount()} 条）`, `<span class="rn-row">${segOf('tips', ['关', '开'], A.settings.tips)}${btn('重置', 'tipsReset', null, { sm: true, title: '全部提示重新说一遍' })}</span>`);
    body = `<div class="rn-set-rows">${tipRow}${keys.map(([k, d]) => setRow(esc(d), '', `<span class="rn-key">${esc(k)}</span>`)).join('')}</div>`;
  } else {
    body = `<div class="rn-set-rows">${(SET_ROWS[o.tab] || []).map(([label, k, vals, desc]) => setRow(label, desc, segOf(k, vals, A.settings[k]))).join('')}</div>`;
  }
  const tabs = [['show', '显示'], ['gfx', '画质'], ['sound', '声音'], ['story', '剧情'], ['ctl', '操作'], ['run', '本局']].map(([k, n]) => `<button type="button" class="rn-set-tab${o.tab === k || (k === 'sound' && o.tab === 'soundAB') ? ' is-on' : ''}" data-act="setTab" data-arg="${k}"><span>${n}</span></button>`).join('');   // 字包 span：64 命中区的 ::after 不再被体检算成文字溢出（坑 VS10）
  return `<div class="rn-ov"><div class="rn-ovp rn-panel is-set" data-ts="runSettings"><h3>设置</h3>${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '关闭（Esc）' })}<div class="rn-set-tabs">${tabs}</div>${body}<div class="rn-set-foot"><span class="rn-dim">${foot}</span></div></div></div>`;
}

/** 设置 · 本局的"重打本局"一行：局域网里有自己发起、等搭档确认的请求时换成"等待 + 撤回"。 */
function restartRow(A) {
  const run = A.run, lan = run.mode === 'net', me = lan && A.net ? A.net.pid : 'p1';
  // 回到主页（普通次按钮，防 SL v1 · 2026-11-21）：每一步都已存档，直接回主菜单；战斗中也能点（回来按指令日志重放到原处）
  const homeTip = lan ? (me === 'p1' ? '双方都回主页、房间保留；之后"继续上一局局域网存档"恢复' : '自己退出房间回主页；重新加入同一个房间码就能回来') : '进度已自动保存，可在主菜单「继续旅程」回来';
  const home = btn('回到主页', 'saveQuit', null, { title: homeTip });
  const desc = lan ? `每一步都自动存档（主机存）。回到主页：${homeTip}` : '每一步都自动存档：回到主页后在主菜单「继续旅程」接着这一步（战斗回到离开前那一刻）';
  if (lan && run.rst && run.rst.by === me) return setRow('本局', `重打本局：等${esc(flow.nameOf(run, me === 'p1' ? 'p2' : 'p1'))}确认（30 秒内不回应就取消）`, `<span class="rn-row">${home}${btn('撤回重打', 'rstUndo', null, { sm: true })}</span>`);
  const off = run.step && run.step.t === 'battle' ? '战斗中不能重打本局：打完这一场再说' : '';
  return setRow('本局', desc, `<span class="rn-row">${home}${btn('重打本局', 'restart', null, { cls: 'is-danger', off, title: '放弃当前进度，用同一张星图、同样的角色和进阶从第一幕开头重来；这一局不结算星图点' })}</span>`);
}

/** 覆盖层的操作；处理了返回 true。 */
export function overlayAct(A, act, arg) {
  if (codexAct(A, act, arg)) return true;   // 星录：codex（打开）/ cxTab / cxSet / cxUp / cxPage / cxCard
  const o = A.ov;
  switch (act) {
    case 'ovClose': A.ov = o ? o.back || null : null; A.renderOv(); return true;
    case 'ovTab': { const [p, tab] = String(arg).split(':'); o.pid = p; o.tab = tab; o.page = 0; A.renderOv(); return true; }
    case 'ovPage': o.page += Number(arg); A.renderOv(); return true;
    case 'ovSort': o.sort = arg; o.page = 0; A.renderOv(); return true;
    case 'setTab': o.tab = arg; A.renderOv(); return true;
    case 'abPlay': return true;   // 试听由 src/audio/run_audio.js 的点击委托播放（不改选择、不重画）
    case 'abSet': { const i = String(arg).lastIndexOf(':'); setAudioVariant(String(arg).slice(0, i), String(arg).slice(i + 1)); A.renderOv(); return true; }
    case 'abReset': resetAudioVariants(); A.renderOv(); return true;
    case 'setVal': {
      const i = String(arg).indexOf(':'), k = arg.slice(0, i), v = arg.slice(i + 1);
      A.settings[k] = v;
      if (k === 'powerSave') setPowerSave(v === '开');   // 写 localStorage + 通知当前战斗的演员渲染器
      if (k === 'quality') { const gs = getGlobalStage(); if (gs && gs.ok) gs.setQuality(v === 'auto' ? 'auto' : Q_KEY[v] || 'high'); }   // 全局舞台：写 localStorage 'ts.render.quality' + 立即换档（世界层在低档自动退回 DOM）
      if (k === 'cutin') setCutinMode(CUTIN_MODES.find((m) => CUTIN_MODE_LABEL[m] === v) || 'all');   // 切入演出档（localStorage 'ts.cutin'）
      if (k === 'mute') setAudio('mute', v === '开');     // 写 localStorage 'ts.audio' + 立即生效
      if (k === 'cst') setCstRemind(v === '开', A.doc);   // 写 localStorage 'ts.cst' + <html data-cst>：卡面 / 选卡徽章立即藏起或出现
      if (k === 'story') setStoryMode(STORY_MODES.find((m) => STORY_MODE_LABEL[m] === v) || 'full');   // 剧情档（localStorage 'ts.story'）
      if (k === 'storyType') setStoryTyping(STORY_TYPES.find((m) => STORY_TYPE_LABEL[m] === v) || 'char');
      if (k === 'tips') { setTipsMode(v === '开'); if (v === '关' && A.tutor) A.tutor.hide(); }   // 新手提示开关（局外存档）
      if (k === 'fs') setFsPref(v === '开', A.doc);   // 全屏游玩：写 localStorage 'ts.fullscreen'，点击当场进入 / 退出（Fullscreen API 要用户手势）
      A.renderOv();
      return true;
    }
    case 'tipsReset': resetTips(); A.renderOv(); A.toast('新手提示已重置：之后每条会重新说一次'); return true;
    // 回到主页（act 名沿用 saveQuit，老场景照常点得到）：app.js A.goHome（单人存档已是这一步；局域网主机 = 双方回主页、房间保留；客户端 = 自己退出房间）
    case 'saveQuit': if (A.goHome) A.goHome(); else { flow.saveRun(A.run); A.ov = null; A.go('title'); } return true;
    // 重打本局（防 SL v1，【暂定】同一种子重来、不结算局外进度）：二次确认 → 单人直接重来；局域网发请求，搭档同意才执行
    case 'restart': {
      const lan = A.run.mode === 'net';
      A.ov = { t: 'cf', text: '重打本局？当前进度会丢失，从第一幕开头用同一张星图重新开始。', sub: `同样的角色、同样的进阶；这一局不结算星图点，星录已录入的保留${lan ? '。局域网：要搭档同意才会执行' : ''}`, yes: 'restartYes', yesLabel: lan ? '发起重打' : '重打本局', back: o };
      A.renderOv();
      return true;
    }
    case 'restartYes': {
      const lan = A.run.mode === 'net';
      A.ov = lan ? (o && o.back) || null : null;
      A.renderOv();
      A.cmd({ t: 'rstAsk', pid: 'p1' });   // 局域网的 pid 由会话按本机座位改写
      return true;
    }
    case 'rstYes': case 'rstNo': A.ov = null; A.renderOv(); A.cmd({ t: 'rstAns', pid: 'p1', yes: act === 'rstYes' }); return true;
    case 'rstUndo': A.cmd({ t: 'rstCancel', pid: 'p1' }); return true;
    // 星露（v1.8）：战斗外喝 / 投给搭档、丢弃（二次确认）、满了替换 / 放弃（规则指令在 commands.js，主数值岗 P4）
    case 'itemUseOut': { const [p, s, t] = String(arg).split(':'); A.ov = o && o.back ? o.back : null; A.renderOv(); A.cmd({ t: 'itemUseOut', pid: p, slot: +s, target: t }); return true; }
    case 'itemDrop': {
      const [p, s] = String(arg).split(':');
      const id = slotsOf(A.run.P[p].items, ITEM_SLOTS)[+s];
      if (isHealDew(id) && !(A.run.step && A.run.step.t === 'battle')) {
        A.ov = { t: 'healDrop', pid: p, id, mode: 'drop', cmd: { t: 'itemDrop', pid: p, slot: +s }, back: o && o.t === 'item' ? null : o };
      } else {
        A.ov = { t: 'cf', text: `丢弃「${itemView(id).name}」？丢掉就没了。`, yes: 'itemDropYes', drop: { p, s: +s }, yesLabel: '丢弃', back: o && o.t === 'item' ? null : o };
      }
      A.renderOv();
      return true;
    }
    case 'itemDropYes': { const d = o && o.drop; A.ov = o ? o.back || null : null; A.renderOv(); if (d) A.cmd({ t: 'itemDrop', pid: d.p, slot: d.s }); return true; }
    case 'itemTakeAt': if (o && o.t === 'itemTake') {
      const slot = +arg, oldId = slotsOf(A.run.P[o.pid].items, ITEM_SLOTS)[slot];
      const baseCmd = Object.assign({}, o.cmd || { t: 'itemTake', pid: o.pid, id: o.id }, { replace: slot });
      if (isHealDew(oldId) && !(A.run.step && A.run.step.t === 'battle')) {
        A.ov = { t: 'healDrop', pid: o.pid, id: oldId, mode: 'replace', cmd: baseCmd, back: o.back || null };
        A.renderOv();
      } else {
        A.ov = o.back || null; A.renderOv(); A.cmd(baseCmd);
      }
    } return true;
    case 'itemTakeNo': if (o && o.t === 'itemTake') {
      const isBuy = o.cmd && o.cmd.t !== 'itemTake';
      if (!isBuy && isHealDew(o.id) && !(A.run.step && A.run.step.t === 'battle')) {
        const baseCmd = Object.assign({}, o.cmd || { t: 'itemTake', pid: o.pid, id: o.id }, { replace: -1 });
        A.ov = { t: 'healDrop', pid: o.pid, id: o.id, mode: 'abandon', cmd: baseCmd, back: o.back || null };
        A.renderOv();
      } else {
        A.ov = o.back || null; A.renderOv();
        if (!isBuy) A.cmd(Object.assign({}, o.cmd || { t: 'itemTake', pid: o.pid, id: o.id }, { replace: -1 }));
      }
    } return true;   // 商店里放弃 = 不买
    case 'healDropGo': if (o && o.t === 'healDrop') {
      const cmd = Object.assign({}, o.cmd);
      if (arg === 'p1' || arg === 'p2') cmd.drinkTarget = arg;
      A.ov = o.back || null; A.renderOv(); A.cmd(cmd);
    } return true;
    case 'abandon': A.ov = { t: 'cf', text: '放弃本局？这一局按已到达的层数结算成星图点，不能撤销。', yes: 'abandonYes', yesLabel: '放弃本局', back: o }; A.renderOv(); return true;
    case 'abandonYes': A.ov = null; flow.finishRun(A.run, false); A.render(); return true;
    case 'contSingle': {
      const sv = flow.loadSave();
      A.ov = null;
      if (sv && !sv.result) A.startRun(sv);
      else { A.renderOv(); A.toast('单人存档不存在', true); }
      return true;
    }
    case 'contLanHost': {
      const raw = loadLanSave();
      A.ov = null;
      if (raw && raw.run && !raw.run.result && A.net) { A.net.host({ resume: raw }); A.render(); }
      else { A.renderOv(); A.toast('局域网主机存档不存在', true); }
      return true;
    }
    case 'contLanJoin': {
      const copy = loadLanCopy();
      A.ov = null;
      if (copy) A.go('lobbyJoin', { addr: copy.addr || '', code: copy.code || '', auto: true });
      else { A.renderOv(); A.toast('局域网 2P 副本不存在', true); }
      return true;
    }
    case 'contLanToSingle': {
      const copy = loadLanCopy();
      A.ov = null;
      if (copy && A.resumeLanCopyAsSingle) A.resumeLanCopyAsSingle(copy);
      else { A.renderOv(); A.toast('局域网 2P 副本不存在', true); }
      return true;
    }
    default: return false;
  }
}
