/* 覆盖层：牌组查看（两人 × 牌组 / 遗物，16 张一页，分页不滚动）、设置（页签；本局：保存并回主菜单 / 放弃本局）、确认框。
 * Esc / 右键空白 / "关闭"只关栈顶一层（A.ov.back = 下面那层）。 */
import { esc, btn, cardHTML, relicHTML, charName } from './widgets.js';
import { cardDef } from '../core_adapter.js';
import * as flow from '../flow.js';
import { getPowerSave, setPowerSave } from '../../battle/stage/cast.js';
import { getCutinMode, setCutinMode, CUTIN_MODES, CUTIN_MODE_LABEL } from '../../render/cutin/settings.js';
import { getSettings as audioSettings, setSetting as setAudio, variants as audioVariants, setVariant as setAudioVariant, resetVariants as resetAudioVariants } from '../../audio/index.js';
import { codexOverlayHTML, codexAct } from '../../menu/codex.js';
import { cstRemindOn, setCstRemind } from '../constellation.js';
import { tipsMode, setTipsMode, resetTips, seenCount } from '../../tutorial/store.js';
import { getStoryMode, setStoryMode, STORY_MODES, STORY_MODE_LABEL, getStoryTyping, setStoryTyping, STORY_TYPES, STORY_TYPE_LABEL } from '../../story/settings.js';
import { STORY_META } from '../../story/settings.js';
import { ENDING_NAME } from '../../story/gate.js';

const PER = 16;
const TYPE_ORDER = ['attack', 'skill', 'power', 'trap', 'curse'];

export function renderOverlay(A) {
  const o = A.ov;
  if (o.t === 'cf') {
    return `<div class="rn-ov"><div class="rn-cf rn-panel"><b>${esc(o.text)}</b><div class="rn-row">${btn('取消', 'ovClose')}${btn(esc(o.yesLabel || '确认'), o.yes, null, { kind: 'pri' })}</div></div></div>`;
  }
  if (o.t === 'set') return settingsHTML(A, o);
  if (o.t === 'codex' || o.t === 'cxCard') return codexOverlayHTML(A, o);   // 星录（图鉴）与卡牌详情：src/menu/codex.js
  return deckHTML(A, o);
}

function deckHTML(A, o) {
  const run = A.run, P = run.P[o.pid];
  let body;
  if (o.tab === 'relic') {
    body = `<div class="rn-dk-grid is-relic">${P.relics.map((r) => relicHTML(r)).join('') || '<p class="rn-dim">还没有遗物</p>'}</div>`;
  } else {
    let list = P.deck.slice();
    if (o.sort === 'type') list.sort((a, b) => TYPE_ORDER.indexOf((cardDef(a.id) || {}).type) - TYPE_ORDER.indexOf((cardDef(b.id) || {}).type));
    if (o.sort === 'cost') list.sort((a, b) => String((cardDef(a.id) || {}).cost).localeCompare(String((cardDef(b.id) || {}).cost)));
    const pages = Math.max(1, Math.ceil(list.length / PER));
    o.page = Math.max(0, Math.min(o.page, pages - 1));
    body = `<div class="rn-dk-grid">${list.slice(o.page * PER, o.page * PER + PER).map((c) => cardHTML(c.id, c.up, { s: 0.86, for: o.pid })).join('')}</div>
<div class="rn-pager">${btn('◀ 上一页', 'ovPage', -1, { sm: true, off: o.page > 0 ? '' : '已经是第一页' })}<span class="rn-num">${o.page + 1} / ${pages}</span>${btn('下一页 ▶', 'ovPage', 1, { sm: true, off: o.page < pages - 1 ? '' : '已经是最后一页' })}<span class="rn-dim">每页 16 张，分页不滚动</span></div>`;
  }
  const tabs = ['p1', 'p2'].map((q) => btn(`${esc(charName(run.P[q].ch))}的牌组 ${run.P[q].deck.length}`, 'ovTab', q + ':cards', { kind: q, sm: true, on: o.pid === q && o.tab === 'cards' })
    + btn(`${esc(charName(run.P[q].ch))}的遗物 ${run.P[q].relics.length}`, 'ovTab', q + ':relic', { kind: q, sm: true, on: o.pid === q && o.tab === 'relic' })).join('');
  const sorts = o.tab === 'cards' ? [['get', '获得顺序'], ['type', '类型'], ['cost', '费用']].map(([k, n]) => btn(n, 'ovSort', k, { sm: true, on: o.sort === k, cls: 'is-chip' })).join('') : '';
  return `<div class="rn-ov"><div class="rn-ovp rn-panel" data-ts="runDeck"><h3>牌组查看</h3>${btn('关闭 Esc', 'ovClose', null, { sm: true, cls: 'rn-ovx' })}
<div class="rn-tabs">${tabs}<span class="rn-sp"></span>${sorts}</div>${body}</div></div>`;
}

const SET_ROWS = {
  // 省电模式：战斗角色待机静止（只在出手 / 受击时动），默认关；存 localStorage（cast.js setPowerSave），正在打的战斗立即切换
  // UI 视觉系统 v2：每行"名称 + 一句说明"在左、分段开关在右（说明从页底长句拆到各行）
  show: [['演出速度', 'speed', ['1×', '1.5×', '2×'], '战斗演出的播放倍率；阅读类提示不受影响（原型只记录选择）'], ['减少动态', 'motion', ['关', '开'], '关掉震屏、闪白和循环动画，改为直接出现（原型只记录选择）'], ['省电模式', 'powerSave', ['关', '开'], '战斗里角色待机时不动，只在出手和受击时动；环境底噪和音乐也会关掉'], ['切入演出', 'cutin', CUTIN_MODES.map((m) => CUTIN_MODE_LABEL[m]), '双人卡、稀有卡、合体技、首领登场的特写；精简 = 只留合体技、首领与双人卡首次；演出中点击或按 Esc / 空格跳过'],
    // 流派星座（2026-11-21）：选卡时的星座徽章 / 点亮进度 / "拿了它就成型"、卡面的星座徽章；默认开，存 localStorage 'ts.cst'，局内随时生效（只改 <html data-cst>）
    ['星座成型提醒', 'cst', ['关', '开'], '选卡时显示这张卡属于哪个星座、点亮了几颗，卡面也显示星座徽章；星录里的星座筛选不受影响']],
  // 声音（音频岗 2026-11-21 接上效果；音效补完 2026-11-21 加音乐 + 音色细项）：五条滑条 [data-aset]（input 事件由 src/audio/run_audio.js 接，写 localStorage 'ts.audio'）+ 静音
  sound: [['总音量', 'master'], ['音效', 'sfx'], ['界面', 'ui'], ['环境', 'amb'], ['音乐', 'music']],
  ctl: [],
};
const segOf = (k, vals, cur) => `<span class="rn-segc">${vals.map((v) => btn(v, 'setVal', k + ':' + v, { sm: true, on: cur === v })).join('')}</span>`;
const setRow = (label, desc, ctl) => `<div class="rn-set-row"><div class="rn-set-lb"><b>${label}</b>${desc ? `<span>${desc}</span>` : ''}</div>${ctl}</div>`;
function settingsHTML(A, o) {
  A.settings = A.settings || { speed: '1×', motion: '关', vol: '80' };
  A.settings.powerSave = getPowerSave() ? '开' : '关';
  A.settings.cst = cstRemindOn() ? '开' : '关';
  A.settings.cutin = CUTIN_MODE_LABEL[getCutinMode()];
  const keys = [['Tab', '战斗：切换操作的角色 · 商店：切换柜台付钱的人'], ['E', '结束回合（战斗）'], ['Esc', '关闭弹层 / 取消选中'], ['← →', '地图左右卷动（也可以拖动、滚轮）']];
  let body, foot = '';
  if (o.tab === 'run') {
    body = A.run ? `<div class="rn-set-rows">${(A.run.mode === 'net' ? setRow('模式', '局域网：两台电脑各控一名角色（主机定序与存档）', `<span class="rn-chip">局域网 · ${A.net && A.net.pid === 'p1' ? '主机 1P' : '2P'}</span>`) : setRow('模式', '单人双控：一人操控两名角色（战斗里 Tab 切换）', `<span class="rn-chip">单人双控</span>`))}${setRow('归途星图', '首次击败每幕首领点亮一段', `<b class="rn-num">${A.run.frags || 0} / 4</b>`)}${setRow('本局', '每回到地图都会自动存档；"继续旅程"从最近一次回到地图时接着走', `<span class="rn-row">${btn('保存并回主菜单', 'saveQuit')}${btn('放弃本局', 'abandon', null, { cls: 'is-danger', off: A.run.mode === 'net' ? '局域网：放弃要两人都同意；先"保存并回主菜单"离开房间' : '' })}</span>`)}</div>` : '<p class="rn-dim">不在局内</p>';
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
      + setRow('已达成的结局', '第一次达成某个结局时记在本机（只解锁剧情，不加数值）', `<span class="rn-row">${['home', 'stay', 'pact'].map((k) => `<span class="rn-chip${got.includes(k) ? ' is-ind' : ''}">${esc(ENDING_NAME[k])}${got.includes(k) ? ' ✓' : ''}</span>`).join('')}</span>`) + '</div>';
    foot = '只影响本机怎么看；局域网里两人各自设置，进度仍然一起走';
  } else if (o.tab === 'ctl') {
    // 新手提示（新手教学岗 2026-11-21）：开 / 关 + 重置（存局外存档 ts_run_meta_v1.tut；显示放不下第 6 行，放在"操作"页第一行）
    A.settings.tips = tipsMode() === 'off' ? '关' : '开';
    const tipRow = setRow('新手提示', `啾比在新东西第一次出现时指一下，每条只说一次（已说过 ${seenCount()} 条）`, `<span class="rn-row">${segOf('tips', ['关', '开'], A.settings.tips)}${btn('重置', 'tipsReset', null, { sm: true, title: '全部提示重新说一遍' })}</span>`);
    body = `<div class="rn-set-rows">${tipRow}${keys.map(([k, d]) => setRow(esc(d), '', `<span class="rn-key">${esc(k)}</span>`)).join('')}</div>`;
  } else {
    body = `<div class="rn-set-rows">${(SET_ROWS[o.tab] || []).map(([label, k, vals, desc]) => setRow(label, desc, segOf(k, vals, A.settings[k]))).join('')}</div>`;
  }
  const tabs = [['show', '显示'], ['sound', '声音'], ['story', '剧情'], ['ctl', '操作'], ['run', '本局']].map(([k, n]) => `<button type="button" class="rn-set-tab${o.tab === k || (k === 'sound' && o.tab === 'soundAB') ? ' is-on' : ''}" data-act="setTab" data-arg="${k}"><span>${n}</span></button>`).join('');   // 字包 span：64 命中区的 ::after 不再被体检算成文字溢出（坑 VS10）
  return `<div class="rn-ov"><div class="rn-ovp rn-panel is-set" data-ts="runSettings"><h3>设置</h3>${btn('', 'ovClose', null, { icon: 'close', cls: 'rn-ovx is-icon', title: '关闭（Esc）' })}<div class="rn-set-tabs">${tabs}</div>${body}<div class="rn-set-foot"><span class="rn-dim">${foot}</span></div></div></div>`;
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
      if (k === 'cutin') setCutinMode(CUTIN_MODES.find((m) => CUTIN_MODE_LABEL[m] === v) || 'all');   // 切入演出档（localStorage 'ts.cutin'）
      if (k === 'mute') setAudio('mute', v === '开');     // 写 localStorage 'ts.audio' + 立即生效
      if (k === 'cst') setCstRemind(v === '开', A.doc);   // 写 localStorage 'ts.cst' + <html data-cst>：卡面 / 选卡徽章立即藏起或出现
      if (k === 'story') setStoryMode(STORY_MODES.find((m) => STORY_MODE_LABEL[m] === v) || 'full');   // 剧情档（localStorage 'ts.story'）
      if (k === 'storyType') setStoryTyping(STORY_TYPES.find((m) => STORY_TYPE_LABEL[m] === v) || 'char');
      if (k === 'tips') { setTipsMode(v === '开'); if (v === '关' && A.tutor) A.tutor.hide(); }   // 新手提示开关（局外存档）
      A.renderOv();
      return true;
    }
    case 'tipsReset': resetTips(); A.renderOv(); A.toast('新手提示已重置：之后每条会重新说一次'); return true;
    case 'saveQuit': {
      const atMap = !A.run.step;
      if (A.net && A.net.active() && A.run.mode === 'net') {   // 局域网：离开房间（主机的局域网存档在每次回到地图时已经存好，联机岗 2026-11-21）
        const host = A.net.role === 'host';
        A.net.leave(); A.ov = null; A.go('title');
        A.toast(host ? '已离开房间：新的旅程 → 局域网 · 建房 →"继续上一局局域网存档"用原房间码重开' : '已离开房间：主机还在的话，重新加入同一个房间码就能回来');
        return true;
      }
      if (atMap) flow.saveRun(A.run);
      A.ov = null; A.go('title');
      A.toast(atMap ? '已保存：主菜单"继续旅程"从这里接着走' : '已回主菜单："继续旅程"从最近一次回到地图时接着走');
      return true;
    }
    case 'abandon': A.ov = { t: 'cf', text: '放弃本局？这一局按已到达的层数结算成星图点，不能撤销。', yes: 'abandonYes', yesLabel: '放弃本局', back: o }; A.renderOv(); return true;
    case 'abandonYes': A.ov = null; flow.finishRun(A.run, false); A.render(); return true;
    default: return false;
  }
}
