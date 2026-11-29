/* 局内 + 菜单的界面外壳（主流程 · 第一幕闭环）。
 * - 自己的舞台 #rn-stage（1600×900 设计坐标，等比缩放、留黑居中，与战斗 #ts-stage 同一套算法）；战斗时藏起本舞台、亮出战斗舞台。
 * - 渲染：每个界面模块 render(A) 返回 HTML 串，只在操作后整屏重写一次（无 rAF、无常驻计时器；待机 CPU ≈ 0）。
 * - 输入：事件委托 data-act / data-arg；带 data-off 的元素照样可点，点了在提示条说原因（hud 坑 H2）。
 *         键盘装在 window 捕获阶段、只装一次（UI设计/坑.md #35）：Esc 关覆盖层、Tab 商店切付钱的人、←/→ 卷地图。
 * - 覆盖层（牌组查看、设置、确认）分页不滚动；Esc 只关栈顶一层。
 * 界面模块：src/menu/*（主菜单、模式、建房 / 加入占位、选角、局外星图）与 src/run/ui/screens/*（局内各步骤）。 */
import { rngOf } from '../rng.js';
import * as flow from '../flow.js';
import { relicDef, battleConfig, kindOf, coreRelicId, rarityName } from '../core_adapter.js';
import { actOf } from '../acts.js';
import { SUPPLIES } from '../data/run_data.js';
import { FAWN_RELIC } from '../events.js';
import { esc, cardTipHTML, relicTipHTML, mixHint, KINDS, setCardOwner, setCardDeck, cstPanelHTML, cstTipLine, relicBarHTML } from './widgets.js';
import { applyCstAttr } from '../constellation.js';
import { relicIcon, relicIconKey, relicMedal } from '../../ui/icons.js';
import { itemTipHTML, itemTipLines } from '../../ui/items.js';
import { defsSVG } from '../../battle/cards/card.js';
import * as core from '../../core/index.js';
import { renderOverlay, overlayAct } from './overlays.js';
import { MO, EASE4 } from '../../battle/shared.js';
import { safeInsets } from '../../battle/director.js';
import { getGlobalStage } from '../../render/stage.js';
/** 页面底的缺省参数（page 场景 = 隙光帷幕）：聚光在内容身后偏上、光从左上来、无透镜门、无暖光。 */
const PAGE_PARAMS = Object.freeze({ V: [800, 430], L: [-80, -120], warm: 0, lens: 0, plate: 0, halo: 0, dial: [0, 0, 0] });
const PAGE_SCENE = (() => { try { return /(?:^|[?&])pagebg=fold(?:&|$)/.test(String(globalThis.location && globalThis.location.search).slice(1)) ? 'pagefold' : 'page'; } catch (e) { return 'page'; } })();
import { applyRunCmd, viewOf, unlane } from '../commands.js';
import { clearLanCopy } from '../../net/app_net.js';

const W = 1600, H = 900;

/**
 * @param {Object} o
 * @param {HTMLElement} o.root     #app
 * @param {Object} o.screens       { 名字: {render(A), act?: {…}, after?(A, el), key?(A, e)} }
 * @param {Object} o.battle        battle_bridge（enter(cfg, onEnd) / hide()）
 * @param {Function} [o.onEvent]   旁路钩子 (type, payload, A)：screen / toast / gain / battle / ovClose；声音用（src/audio/run_audio.js，音频岗 2026-11-21）
 */
export function createRunApp(o) {
  const doc = o.root.ownerDocument, win = doc.defaultView;
  const stage = doc.createElement('div');
  stage.id = 'rn-stage';
  stage.innerHTML = `<div class="rn-screen" id="rn-scr"></div><div class="rn-ovl" id="rn-ovl"></div><div class="rn-tip" id="rn-tip"></div>`
    + `<div class="rn-toast" id="rn-toast"></div><div class="rn-gain" id="rn-gain"></div>`;
  if (!doc.getElementById('ts-card-rg-common')) {
    const box = doc.createElement('div'); box.className = 'ts-card-defsbox'; box.innerHTML = defsSVG(core.RARITY); stage.appendChild(box);
  }
  o.root.appendChild(stage);
  const scr = stage.querySelector('#rn-scr'), ovl = stage.querySelector('#rn-ovl'), tip = stage.querySelector('#rn-tip');
  const toastEl = stage.querySelector('#rn-toast'), gainEl = stage.querySelector('#rn-gain');
  const fit = { k: 1, x: 0, y: 0 };
  const fire = (t, p) => { if (typeof o.onEvent === 'function') { try { o.onEvent(t, p, A); } catch (e) { report('onEvent ' + t, e); } } };

  const A = {
    run: null, menu: { screen: 'title' }, ov: null, gen: 0, writes: 0,
    screens: o.screens, battle: o.battle, doc, stage, scr,
    R: () => rngOf(A.run),
    flow,
    render, toast, gain,
    /** 菜单界面切换（不在局内）。 */
    go(screen, extra) { if (battleOn) { battleOn = false; A.battle.hide(); showSelf(); } A.run = null; A.menu = Object.assign({ screen }, extra || {}); A.ov = null; render(); },
    /** 开始 / 读入一局（之后由 run.step 决定界面）。 */
    startRun(run) { if (battleOn) { battleOn = false; A.battle.hide(); showSelf(); } A.run = run; A.ov = null; A.menu = { screen: null }; savedJ = ''; render(); },
    /** 当前步骤走完 → 下一个步骤（没有就回地图）。 */
    next() { flow.nextStep(A.run); render(); },
    /** 局内指令（commands.js）：界面 act 一律调它。单人双控直接执行并重绘；局域网交给 A.net（主机执行后广播 / 客户端发给主机），重绘由联机层在结果回来时做。 */
    cmd(c) {
      if (A.net && A.net.active() && A.run && A.run.mode === 'net') return A.net.cmd(c);
      const r = applyRunCmd(A.run, c, A);
      if (!r.ok && r.reason) toast(r.reason, true);
      render();
      return r;
    },
    /** 局域网：战斗画面收起回到局内（after(run) 先改 run，再重绘；noRender = 只收起，调用方自己切界面）。 */
    battleDone(after, noRender) {
      battleOn = false;
      A.battle.hide();
      showSelf();
      if (after && A.run) { try { after(A.run); } catch (e) { report('battleDone', e); } }
      if (!noRender) render();
    },
    toDesign,
    fit,
  };

  // 卡面"给谁"→ 角色键（局内卡面的打击按角色显示剑痕 / 弹道）
  setCardOwner((pid) => (A.run && A.run.P && A.run.P[pid] ? A.run.P[pid].ch : null));
  // 流派星座：选卡徽章按"卡给谁"的当前牌组算点亮数；<html data-cst> 按设置"星座成型提醒"写一次（默认开，设置里随时改）
  setCardDeck((pid) => (A.run && A.run.P && A.run.P[pid] ? A.run.P[pid].deck : null));
  applyCstAttr(doc);

  /** 本机现在看到的步骤（null = 地图）。单人 = run.step；局域网每人有自己的当前步骤（commands.viewOf：车道里的选牌、先到地图投票）。界面模块读它，不直接读 run.step。 */
  A.step = () => (!A.run ? null : A.net && A.net.active() && A.run.mode === 'net' ? viewOf(A.run, A.net.pid) : A.run.step);
  function screenName() {
    if (A.run) {
      const st = A.step();
      // 剧情门（src/story）：共享步骤前面有一段没看过的剧情 → 先放剧情（局域网：本机看的正是共享步骤时）
      if (st && st === A.run.step && A.story && A.story.active()) return 'story';
      return st ? st.t : 'map';
    }
    return A.menu.screen || 'title';
  }
  A.screenName = screenName;
  A.cue = (t, p) => fire(t, p || {});   // 旁路提示（声音）：联机等模块直接发，例如 A.cue('net', { kind: 'join' })（音效补完岗 2026-11-21）

  /* ---------- 渲染 ---------- */
  /* ---------- 存档（防 SL v1）：每次重绘前存一次（内容没变不写）；战斗每接受一条指令、分出胜负时另存（enterBattle） ----------
   * 只存单人双控（局域网由主机会话存，src/net/session.js）。sessionStorage ts.runLive = 本标签页正在一局里（刷新 / 被回收后自动接着走，main.js）。 */
  let savedJ = '', liveOn = null;
  function persist() {
    const run = A.run, live = !!(run && run.mode === 'single' && !run.result);
    if (live) savedJ = flow.saveRun(run, savedJ) || savedJ;
    if (live !== liveOn) { liveOn = live; try { const ss = win.sessionStorage; if (live) ss.setItem('ts.runLive', '1'); else ss.removeItem('ts.runLive'); } catch (e) { /* 存储被禁用 */ } }
  }
  A.persist = persist;

  function render() {
    A.gen++;
    persist();
    if (A.net && A.net.beforeRender) A.net.beforeRender();
    hideTip();
    // 战斗舞台仍在前景（含局域网胜负已先结算 battleEnd、玩家仍在看战斗结算面板期间）：
    // 绝不切走全局 WebGL2 战场场景、不触发切屏音效 / 剧情 / 新手气泡，只刷新战斗上的浮层（如设置 / 行囊 / 重打确认）；
    // 等玩家点「领取奖励 / 查看结算」走 battleDone() 置 battleOn = false 后再统一切屏渲染。
    if (battleOn) { renderOv(); return; }
    if (A.story) { try { A.story.preRender(); } catch (e) { report('story.preRender', e); } }   // 剧情"跳过 / 精简"档：能直接看完的段落当场记看过（单人）
    const name = screenName();
    fire('screen', { name });
    if (A.story) { try { A.story.sync(name); } catch (e) { report('story.sync', e); } }   // 剧情播放器是常驻层：在 story 界面建 / 同步，离开就拆
    // 界面离开钩子（页面落地 · 主页人物 v2）：换到别的界面时调上一个界面的 leave(A)（主页借用的骨骼演员在这里还回去）
    if (A.lastScreen && A.lastScreen !== name) { const L = A.screens[A.lastScreen]; if (L && L.leave) { try { L.leave(A); } catch (e) { report('leave ' + A.lastScreen, e); } } }
    A.lastScreen = name;
    if (name === 'battle') { scr.innerHTML = ''; ovl.innerHTML = ''; enterBattle(); return; }
    showSelf();
    const S = A.screens[name];
    // 全局舞台（页面落地 v1）：界面模块带 stage: true 的（主页、地图）自己在 after() 里切场景；其余界面若还停在页面场景（home / astro）就收掉（零循环）
    // 其余界面统一用 page 场景（选角与局内页背景，2026-11-21：不再用 act1.webp 生图地表）；界面模块可用 scene / sceneParams(A) 指定别的场景
    if (!(S && S.stage)) {
      const gs = getGlobalStage();
      if (gs && gs.ok) {
        // 页面底 = page 场景（隙光帷幕，src/render/shaders_pages.js FS_VEIL）：每页从同一组缺省参数起（透镜门 / 暖光 / 聚光点不会从上一页带过来），模块的 sceneParams 只写自己要改的
        // ?pagebg=fold：回旧的折隙页面底（只给对比用）
        const pg = !(S && S.scene) || S.scene === 'page';
        const want = pg ? PAGE_SCENE : S.scene;
        const P = Object.assign({ act: (A.run && A.run.act) || 1 }, pg ? PAGE_PARAMS : null, S && S.sceneParams ? S.sceneParams(A) : null);
        if (gs.scene !== want) gs.setScene(want, P, { transition: 'fade', dur: 0.5 }); else gs.setParams(P, { dur: 0.3 });
      }
    }
    let html;
    try { html = S ? S.render(A) : `<div class="rn-hdr"><h2>未知界面 ${esc(name)}</h2></div>`; } catch (e) { report('render ' + name, e); html = `<div class="rn-hdr"><h2>界面出错：${esc(name)}</h2><p>${esc(e.message)}</p></div>`; }
    const prev = scr.getAttribute('data-screen');
    scr.setAttribute('data-screen', name);
    scr.innerHTML = html;
    A.writes++;
    if (prev && prev !== name) curtain();
    if (S && S.after) { try { S.after(A, scr); } catch (e) { report('after ' + name, e); } }
    renderOv();
    // 星露（v1.8）：拿到时瓶位满了 → 规则把它放进 run.P[p].itemOffer（待处理），这里自动弹"替换哪一瓶 / 放弃"（局域网只弹自己的）
    if (!A.ov && A.run && !battleOn) { const me = A.net && A.net.active() && A.run.mode === 'net' ? A.net.pid : null; for (const p of ['p1', 'p2']) { const off = (!me || me === p) && A.run.P[p] && A.run.P[p].itemOffer; if (off && off.length) { A.ov = { t: 'itemTake', pid: p, id: off[0], cmd: { t: 'itemTake', pid: p, id: off[0] } }; renderOv(); break; } } }
    if (A.net && A.net.gate) { try { A.net.gate(scr, name); } catch (e) { report('net.gate', e); } }   // 局域网：搭档的按钮挂 data-off、presence
    if (A.tutor) { try { A.tutor.afterRender(name); } catch (e) { report('tutor', e); } }   // 新手提示（src/tutorial/run_tutor.js）：首次出现时啾比指一下
  }
  /* 换屏淡入（仅淡入，不画横穿屏心的星丝、不缩放，保证转场期间卡片视觉干净且命中区稳定；减少动态时不播）。 */
  function reducedMotion() { try { return !!(win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function curtain() {
    if (typeof scr.animate !== 'function') return;
    if (reducedMotion()) return;
    if (typeof scr.getAnimations === 'function') for (const a of scr.getAnimations()) a.cancel();
    scr.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: MO.t4, easing: EASE4.enter });
  }
  let ovWas = false;
  function renderOv() {
    ovl.innerHTML = A.ov ? renderOverlay(A) : '';
    // 战斗里打开的浮层（战斗右上角"设置"）：局内舞台整体藏着，只把浮层层亮出来盖在战斗上；开着时战斗不收键盘 / 右键
    ovl.style.visibility = battleOn && A.ov ? 'visible' : '';
    if (battleOn && A.battle.setInput) A.battle.setInput(!A.ov);
    if (A.net && A.net.overlayChanged) A.net.overlayChanged();   // 局域网：搭档胶囊里显示"在看牌组"
    // 弹层"长出来"（UI 动效统一 §7）：刚打开时面板 .92 → 1 + 淡入（t3 · enter）；之后在弹层里翻页 / 切页签不重播
    const opened = !!A.ov && !ovWas; ovWas = !!A.ov;
    if (opened && !reducedMotion()) { const p = ovl.querySelector('.rn-ovp'); if (p && typeof p.animate === 'function') p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MO.t3, easing: EASE4.enter }); }   // 只淡入：位置稳定（同上）
  }
  A.renderOv = renderOv;

  /* ---------- 战斗 ---------- */
  let battleOn = false;
  // 战斗右上角"设置"：打开设置浮层的"本局"页签（回到主页 / 重打本局 …），盖在战斗上
  if (A.battle && A.battle.onMenu) A.battle.onMenu(() => { if (!battleOn || !A.run) return; A.ov = { t: 'set', tab: 'run' }; renderOv(); });
  // 战斗右上"行囊"（局内查看岗 2026-11-21，制作人 #3）：同一个行囊浮层盖在战斗上，先看当前操作的角色（pid 由战斗桥给）
  if (A.battle && A.battle.onBag) A.battle.onBag((pid, tab) => { if (!battleOn || !A.run) return; A.ov = { t: 'deck', pid: pid === 'p2' ? 'p2' : 'p1', tab: tab === 'relic' || tab === 'sup' ? tab : 'cards', page: 0, sort: 'get' }; renderOv(); });
  // 战斗左上的遗物排（局内 UI 岗 2026-11-21）：幕 · 层小签 + 两人遗物章（章 28、每人至多 5 枚，多了"+N"）；本场计数来自 core.selectors.relicCounters（呈现状态）
  if (A.battle && A.battle.setBar) A.battle.setBar({
    html(state) {
      const run = A.run;
      if (!run) return '';
      const counters = state ? { p1: core.selectors.relicCounters(state, 'p1'), p2: core.selectors.relicCounters(state, 'p2') } : null;
      const I = actOf(run.act);
      const items = state && state.players ? { p1: state.players.p1 && state.players.p1.items, p2: state.players.p2 && state.players.p2.items } : null;   // 星露：战斗里读战斗状态（用掉一瓶就空）
      return relicBarHTML(run, { max: 4, size: 26, counters, items, idOf: coreRelicId, cls: 'is-battle', lead: `<span class="ui-p3 pv-rb-act" data-ts="battleFloor" title="${esc(I.name)} · 第 ${run.floor} 层">${esc(I.roman)}<span>第 ${run.floor} 层</span></span>` });
    },
    tip(pid, key, state, note, kind) {
      if (kind === 'item') return itemTipLines(key);   // 星露瓶位
      const r = findRelic(key, pid) || {};
      if (!r.name) return null;
      const src = r.boss ? '首领' : r.start ? '起始' : r.supply ? '着陆物资' : '';
      const lines = [{ name: [rarityName(r.rarity || 'common'), src, r.res ? '共鸣：两人都生效' : ''].filter(Boolean).join(' · '), text: esc(r.text || '') }];
      if (note) lines.push(/^临时增益 · /.test(note) ? { name: '临时增益', text: esc(note.replace(/^临时增益 · /, '')) } : { name: '本场', text: esc(note) });
      return { title: r.name, lines };
    },
  });
  /**
   * 回到主页（设置 → 本局；防 SL v1 · 2026-11-21）：每一步都已存档，直接回主菜单，"继续旅程"接着这一步（战斗按指令日志重放回原处）。
   * 局域网：主机 = 双方都回主页、房间保留（主机"继续上一局局域网存档"恢复，搭档自动回来）；客户端 = 自己退出房间回主页，主机按断线处理。
   * 回到主页后不在局内：防误触拦截自动解除（session_guard.inRun）。
   */
  A.goHome = () => {
    if (!A.run) return;
    const lan = !!(A.net && A.net.active() && A.run.mode === 'net');
    let host = false;
    if (lan) host = !!A.net.goHome();
    else if (!A.run.result) savedJ = flow.saveRun(A.run) || '';
    if (battleOn || (A.battle.active && A.battle.active())) { battleOn = false; if (A.battle.abort) A.battle.abort(); else A.battle.hide(); }   // 战斗中离开：丢掉这一场的回调（读档时按指令日志重放回来）
    A.ov = null;
    A.go('title');
    toast(!lan ? '进度已自动保存：可在主菜单「继续旅程」回来'
      : host ? '已回到主页（房间保留），可在主页「继续旅程」或「继续上一局局域网存档」重开。'
        : '已退出房间回到主页：主机还在的话，重新加入同一个房间码就能回来');
  };
  /** 将局域网 2P 副本转为单人双控存档并继续。 */
  A.resumeLanCopyAsSingle = (copy) => {
    if (!copy || !copy.run) return;
    const r = JSON.parse(JSON.stringify(copy.run));
    unlane(r);
    r.mode = 'single';
    r.mv = null;
    r.rst = null;
    if (r.step && typeof r.step === 'object' && r.step.bar) r.step.bar = null;
    const migrated = flow.migrateRun ? flow.migrateRun(r) : r;
    if (!migrated || migrated.result) return;
    savedJ = flow.saveRun(migrated) || '';
    clearLanCopy();
    A.ov = null;
    A.startRun(migrated);
  };
  function enterBattle() {
    const st = A.run.step;
    if (A.net && A.net.active() && A.run.mode === 'net') {
      // 局域网：开战配置由主机定（客户端等主机的 bstart），通道换成联机通道；战斗结束由联机层收起（A.battleDone）
      if (battleOn) return;
      const from = scr.getAttribute('data-screen') === 'map' && Number.isFinite(A.mapX) ? { mapX: A.mapX, node: A.run.pos, gate: A.mapGate || null } : null;
      hideSelf();
      battleOn = true;
      fire('battle', { from: !!from, kind: st.kind, enc: st.enc });
      A.net.enterBattle(st, from);
      return;
    }
    if (st.started) return;          // 已在战斗中（重复 render）
    st.started = true;
    const run = A.run;
    run.battleSeq = (run.battleSeq || 0) + 1;   // 只给界面用（地图的渲染键）；种子只看规则字段（flow.battleSeed：读档重进同一场种子不变）
    const seed = flow.battleSeed(run);
    const cfg = battleConfig(run, st.enc, seed);
    // 从地图点进来的（地图卷动量已知）：交给全局舞台放跃迁转场（统一渲染 v1）
    const from = scr.getAttribute('data-screen') === 'map' && Number.isFinite(A.mapX) ? { mapX: A.mapX, node: A.run.pos, gate: A.mapGate || null } : null;   // gate = 星图上被点的节点（页面落地 v1：跃迁从当前画面快照起）
    hideSelf();
    battleOn = true;
    fire('battle', { from: !!from, kind: st.kind, enc: st.enc });
    // 防 SL v1：胜负一出来就结算并存档（提示先攒着，点"领取奖励 / 查看结算"回到局内时再放）；每接受一条指令追加进 st.blog 并存档
    const q = [];
    let settled = false;
    const settle = (res) => {
      if (settled || A.run !== run || run.step !== st) return;
      settled = true;
      const qfx = { toast: (...a) => q.push(['toast', a]), gain: (...a) => q.push(['gain', a]) };
      if (res.won) flow.battleWon(run, res, qfx);
      else flow.finishRun(run, false, res);
      persist();
    };
    const onCmd = (cmd) => { if (A.run !== run || run.step !== st) return; (st.blog || (st.blog = [])).push(cmd); persist(); };
    A.battle.enter(cfg, st, (res) => {
      battleOn = false;
      A.battle.hide();
      showSelf();
      settle(res);
      for (const [k, a] of q) A[k](...a);
      render();
    }, from, { log: st.blog || null, onResult: settle, onCmd, revivePct: flow.revivePctOf(run) });
  }
  function hideSelf() { stage.style.visibility = 'hidden'; stage.setAttribute('aria-hidden', 'true'); }
  function showSelf() { if (battleOn) return; stage.style.visibility = ''; stage.removeAttribute('aria-hidden'); }

  /* ---------- 提示条 / 获得提示（F1：提示条固定在顶栏中心偏左；获得提示浮在获得者那半边队伍条上方、不挡点击） ---------- */
  let toastT = 0;
  function toast(msg, warn) {
    fire('toast', { warn: !!warn, msg: String(msg || '') });
    toastEl.textContent = msg;
    toastEl.className = 'rn-toast is-on' + (warn ? ' is-warn' : '');
    clearTimeout(toastT);
    toastT = setTimeout(() => { toastEl.className = 'rn-toast'; }, 2600);
  }
  const gainQ = [];
  let gainOn = false;
  /** 获得卡片。item（可选）= 遗物 / 物资条目 {id|key, rarity}：卡片左侧画它的专属图标（relicIcon）。 */
  function gain(p, kind, name, text, res, item) { gainQ.push({ p, kind, name, text, res, item }); if (!gainOn) gainNext(); }
  function gainNext() {
    const g = gainQ.shift();
    for (const a of gainEl.getAnimations()) a.cancel();
    if (!g) { gainOn = false; gainEl.className = 'rn-gain'; return; }
    gainOn = true;
    fire('gain', { p: g.p, kind: g.kind });
    const gic = !!(g.item && relicIconKey(g.item));
    gainEl.className = 'rn-gain is-on ts-' + g.p + (gic ? ' has-ic' : '');
    gainEl.style.left = (g.p === 'p2' ? 960 : 160) + 'px';
    const who = A.run ? flow.nameOf(A.run, g.p) : '';
    gainEl.innerHTML = (gic ? `<span class="rn-gain-ic">${relicMedal(g.item, { size: 48 })}</span>` : '') + `<h4><i class="rn-dot"></i>${g.res ? '两人' : esc(who)} 获得${esc(g.kind)}</h4><b>${esc(g.name)}</b><p>${esc(g.text || '')}</p>`;
    gainEl.animate([{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: MO.t2, easing: EASE4.enter });   // 动效统一：t2 · enter
    setTimeout(() => {
      const a = gainEl.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(90px) scale(.3)', opacity: 0 }], { duration: MO.t3, easing: EASE4.exit });   // t3 · exit
      a.finished.then(() => { gainEl.className = 'rn-gain'; gainNext(); }, () => { gainOn = false; });
    }, gainQ.length > 2 ? 350 : gainQ.length ? 650 : 1100);
  }

  /* ---------- 浮窗（卡牌 / 遗物） ---------- */
  function findRelic(key, pid) {
    if (A.run) for (const p of pid && A.run.P[pid] ? [pid, pid === 'p1' ? 'p2' : 'p1'] : ['p1', 'p2']) for (const r of A.run.P[p].relics) if ((r.id || r.key || r.name) === key) return r;
    const d = relicDef(key);
    if (d) return { id: key, name: d.name, text: d.text, rarity: d.rarity, res: !!d.res };   // 带 id：还没拿到的遗物浮签也能找到专属图标（relicIcon 按 id 查，测试开发岗报）
    const s = SUPPLIES.find((x) => x.key === key);
    if (s) return s;
    if (key === FAWN_RELIC.key) return FAWN_RELIC;
    return null;
  }
  let pinned = null;   // 点按钉住的星座盘（触屏：悬停信息的点按入口）
  function showTip(el) {
    let h = '', forP = null, kid = null, cst = false;
    if (el.dataset.cstp) {
      // 流派星座盘（选卡徽章 / 头像小卡的星座）：data-cstp = 流派代号，data-cid = 正在看的候选卡（可缺），data-for = 谁的牌组
      const fe = el.closest('[data-for]');
      if (A.run && fe) h = cstPanelHTML(A.run, fe.dataset.for, el.dataset.cstp, el.dataset.cid || null);
      cst = true;
    } else if (el.dataset.tipc) {
      const up = el.dataset.tipc.endsWith('+'), id = el.dataset.tipc.replace(/\+$/, '');
      const fe = el.closest('[data-for]');
      forP = fe && A.run ? fe.dataset.for : null;
      kid = id;
      h = cardTipHTML(id, up, forP ? mixHint(A.run, id, forP) : '');
      const cl = forP ? cstTipLine(A.run, forP, id) : '';
      if (cl) h += `<div class="rn-tip-h cst-rm">星座：${esc(cl)}</div>`;
    } else if (el.dataset.tipi) {
      h = itemTipHTML(el.dataset.tipi);   // 星露（v1.8）：名字 · 品级 · 目标 · 效果全文 · 投给搭档 +50%
    } else if (el.dataset.tipr) {
      const r = findRelic(el.dataset.tipr, el.dataset.for);
      if (r) h = relicTipHTML(r) + (el.dataset.tipn ? `<div class="rn-tip-u">${esc(el.dataset.tipn)}</div>` : '');   // 顶栏遗物排：临时增益还剩几场 / 战斗计数
    }
    if (!h) return;
    tip.innerHTML = h;
    tip.className = 'rn-tip is-on' + (cst ? ' is-cst' : '');
    const r = rectOf(el), w = 300, th = tip.offsetHeight;
    let x = r.x + r.w + 10;
    if (x + w > W - 8) x = r.x - w - 10;
    if (x < 8) x = 8;
    const y = Math.max(56, Math.min(r.y, H - th - 8));
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(y) + 'px';
    mixHl(forP, kid);
  }
  function hideTip() { tip.className = 'rn-tip'; mixHl(null); if (pinned) { pinned.classList.remove('is-pin'); pinned = null; } }
  function mixHl(p, id) {
    for (const e of scr.querySelectorAll('.rn-mix i.is-hl')) e.classList.remove('is-hl');
    if (!p || !id) return;
    const k = kindOf(id), box = scr.querySelector(`.rn-mix[data-mix="${p}"]`);
    if (!box) return;
    for (const [key] of KINDS) if (k[key]) { const e = box.querySelector(`[data-k="${key}"]`); if (e) e.classList.add('is-hl'); }
  }

  /* ---------- 坐标 ---------- */
  function refit() {
    const r = o.root.getBoundingClientRect();
    const sa = safeInsets(win, o.root);   // 触屏预留：安全区内缩（桌面 0；规范 §9.6）
    const vw = (r.width || win.innerWidth) - sa.l - sa.r, vh = (r.height || win.innerHeight) - sa.t - sa.b;
    const k = Math.min(vw / W, vh / H);
    const ox = Math.round((vw - W * k) / 2 + sa.l), oy = Math.round((vh - H * k) / 2 + sa.t);
    fit.k = k; fit.x = r.left + ox; fit.y = r.top + oy;
    stage.style.transform = `translate(${ox}px,${oy}px) scale(${k})`;
  }
  function toDesign(cx, cy) { return { x: (cx - fit.x) / fit.k, y: (cy - fit.y) / fit.k }; }
  function rectOf(el) {
    const r = el.getBoundingClientRect(), a = toDesign(r.left, r.top);
    return { x: a.x, y: a.y, w: r.width / fit.k, h: r.height / fit.k };
  }
  A.rectOf = rectOf;

  /* ---------- 输入 ---------- */
  function onClick(e) {
    const el = e.target.closest('[data-act],[data-off]');
    if (pinned && el !== pinned) hideTip();   // 点别处 = 收起钉住的星座盘
    if (!el || !stage.contains(el)) return;
    if (el.dataset.off) { toast(el.dataset.off, true); return; }
    const act = el.dataset.act, arg = el.dataset.arg;
    if (overlayAct(A, act, arg, el)) return;
    const S = A.screens[screenName()];
    const f = (S && S.act && S.act[act]) || GLOBAL_ACT[act];
    if (f) { try { f(A, arg, el, e); } catch (err) { report('act ' + act, err); } }
  }
  const GLOBAL_ACT = {
    // 行囊（局内查看岗 2026-11-21）：arg = 'p1' / 'p2' / 'me'（= 本机座位；单人双控 = 1P），可带 ':relic' / ':sup' 直接开到那一页
    deck(A2, arg) { if (!A2.run) return; let [p, tab] = String(arg || 'me').split(':'); if (p === 'me') p = (A2.net && A2.net.active() && A2.run.mode === 'net' && A2.net.pid) || 'p1'; A2.ov = { t: 'deck', pid: p, tab: tab || 'cards', page: 0, sort: 'get' }; renderOv(); },
    settings(A2) { A2.ov = { t: 'set', tab: A2.run ? 'run' : 'show' }; renderOv(); },
    // 头像徽章（widgets.teamBadges）：点开 / 收起小卡，只切类名（不重写页面，选择状态不丢）
    team(A2, p) {
      const box = scr.querySelector('.pg-badges'); if (!box) return;
      const card = box.querySelector(`.sm-team[data-for="${p}"]`), on = !!card && !card.classList.contains('is-on');
      box.querySelectorAll('.sm-team').forEach((e) => e.classList.toggle('is-on', on && e === card));
      box.querySelectorAll('.sm-badge').forEach((e) => e.classList.toggle('is-open', on && e.dataset.team === p));
    },
    toTitle(A2) { A2.run = null; A2.menu = { screen: 'title' }; A2.ov = null; render(); },
    // 星露瓶位（v1.8）：局内点一瓶 = 小浮层（看效果、战斗外能喝的喝 / 投给搭档、丢弃）；战斗里的点击由战斗桥转给星露视图（选目标）
    itemSlot(A2, arg) { if (!A2.run) return; const [p, s] = String(arg || '').split(':'); A2.ov = { t: 'item', pid: p === 'p2' ? 'p2' : 'p1', slot: +s || 0 }; renderOv(); },
    // 流派星座徽章（选卡徽章 / 头像小卡）：点按 = 钉住星座盘，再点收起（鼠标悬停也会出现；触屏只有这一个入口）
    cst(A2, code, el) {
      if (!el) return;
      if (pinned === el) { hideTip(); return; }
      hideTip();
      showTip(el);
      if (tip.classList.contains('is-on')) { pinned = el; el.classList.add('is-pin'); }
    },
  };
  function onOver(e) {
    const el = e.target.closest('[data-cstp],[data-tipc],[data-tipr],[data-tipi]');
    if (el && !pinned && !el.contains(e.relatedTarget)) showTip(el);
    const S = A.screens[screenName()];
    if (S && S.over) S.over(A, e);
  }
  function onOut(e) {
    const el = e.target.closest('[data-cstp],[data-tipc],[data-tipr],[data-tipi]');
    if (el && !pinned && !el.contains(e.relatedTarget)) hideTip();
    const S = A.screens[screenName()];
    if (S && S.out) S.out(A, e);
  }
  function onKey(e) {
    if (battleOn && A.ov) {   // 战斗里开着的设置浮层：Esc 只关它，其余键都不给战斗
      if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) { A.ov = A.ov.back || null; renderOv(); fire('ovClose', {}); } }
      else if (e.key === 'Tab') e.preventDefault();
      return;
    }
    if (battleOn || stage.style.visibility === 'hidden') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = t && t.tagName ? t.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (A.ov) { A.ov = A.ov.back || null; renderOv(); fire('ovClose', {}); }
      else { const S0 = A.screens[screenName()]; if (S0 && S0.esc) S0.esc(A, e); }   // 没有覆盖层时交给界面（剧情：Esc = 跳过 / 关回看）
      return;
    }
    if (A.ov) { if (e.key === 'Tab') e.preventDefault(); return; }
    const S = A.screens[screenName()];
    if (S && S.key) S.key(A, e);
    else if (e.key === 'Tab') e.preventDefault();
  }
  stage.addEventListener('click', onClick);
  stage.addEventListener('mouseover', onOver);
  stage.addEventListener('mouseout', onOut);
  stage.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }, true);
  stage.addEventListener('contextmenu', (e) => { e.preventDefault(); if (A.ov) { A.ov = A.ov.back || null; renderOv(); fire('ovClose', {}); } });
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('resize', refit);
  refit();

  function report(where, e) {
    const msg = '[run] ' + where + ': ' + (e && e.message ? e.message : String(e));
    console.error(msg, e);
    if (Array.isArray(win.__errors) && win.__errors.length < 100) win.__errors.push(msg);
  }
  A.report = report;
  return A;
}
