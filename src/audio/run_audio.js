/* 局外（主菜单 / 选角 / 地图 / 事件 / 商店 / 奖励 / 结算）的声音。
 * - 按钮统一委托：挂在局外舞台 A.stage 上（悬停 mouseover、点击 click），按 data-act 归类成 悬停 / 点击 / 确认 / 取消 / 翻页 / 面板。
 *   带 data-off 的按钮点了会弹警告提示条 → 由 toast 钩子出"错误"声，这里不重复。
 * - app.js 的钩子 onEvent(type, payload, A)：screen（换屏 → 切环境 + 按幕懒加载）、toast（warn → 错误；联机的"催了你一下"）、
 *   gain（金币 / 遗物）、battle（进战斗 → 跃迁）、ovClose（Esc 关覆盖层）、net（联机：搭档加入 / 断线 / 催一下，A.cue 发）。
 * - 设置页「声音」：五条滑条 [data-aset] 的 input 事件在这里接（写 localStorage + 立即生效），静音走 overlays 的 setVal；
 *   「音色细项」的试听 [data-act="abPlay"] 在这里接（切换 abSet 在 overlays）。
 * - v2（音效补完 2026-11-21）：每幕的地图 / 战斗环境（map2 / fold2 …），第三幕暗域"亮一列"，星录打开 / 新收录，流派星座成型，联机提示；
 *   换屏时 notify('scene') 给配乐岗。
 * 分类表是纯函数 classifyAct / sceneOf，node 单测直接测。 */
import * as audio from './index.js';
import { unlockedSet } from '../run/codex.js';

const PANEL_OPEN = new Set(['deck', 'settings']);
const PANEL_CLOSE = new Set(['ovClose']);
const PAGE = new Set(['ovPage', 'ovTab', 'ovSort', 'setTab', 'pkPage', 'mapScroll', 'pkSel', 'cxTab', 'cxSet', 'cxPage', 'cxUp']);
const CANCEL = new Set(['toTitle', 'rskip', 'pkSkip', 'offerNo', 'leaveShop', 'splitLeave', 'ungift', 'abandon']);
const CONFIRM = new Set(['startRun', 'go', 'continue', 'pickChar', 'seat', 'mode', 'rpick', 'rnext', 'boxTake', 'boxGive', 'buy', 'cobuy', 'splitBuy',
  'evPick', 'evNext', 'evEachGo', 'unlock', 'bendGo', 'offerYes', 'saveQuit', 'abandonYes', 'again', 'toMeta', 'rgift', 'camp', 'two', 'talk', 'splitJoin', 'splitCamp', 'abSet']);
/** 自己出声的按钮（试听 / 星录打开）：委托不再加点击声 */
const SELF = new Set(['abPlay', 'codex']);

/** data-act → 音效 id（is-pri 的主按钮一律算确认）；null = 不出点击声（按钮自己会出声） */
export function classifyAct(act, pri) {
  if (!act) return 'ui.click';
  if (SELF.has(act)) return null;
  if (PANEL_OPEN.has(act)) return 'ui.panelOpen';
  if (PANEL_CLOSE.has(act)) return 'ui.panelClose';
  if (PAGE.has(act) || /(Page|Tab|Sort)$/.test(act)) return 'ui.page';
  if (CANCEL.has(act) || /(Skip|No|Leave|Close|Back)$/.test(act)) return 'ui.cancel';
  if (CONFIRM.has(act) || /(Go|Yes)$/.test(act) || pri) return 'ui.confirm';
  return 'ui.click';
}
/** 界面名 + 幕 → 环境场景（不在局内 = 主菜单；战斗 = 本幕折隙；局内其余 = 本幕地图）。第一幕沿用 v1 的 map / fold。 */
export function sceneOf(name, inRun, act) {
  if (!inRun) return 'menu';
  const a = act >= 2 && act <= 4 ? act : 1, sfx = a === 1 ? '' : String(a);
  return (name === 'battle' ? 'fold' : 'map') + sfx;
}
/** 联机提示条文字 → 声音（app_net 的 toast：被催 / 催了对方；搭档加入 / 断线由 A.cue('net') 发，这里不重复） */
export function netToastSfx(msg) {
  const m = String(msg || '');
  if (/催了你一下/.test(m)) return 'net.nudge';
  if (/已经催过了/.test(m)) return 'nudgeSent';
  return null;
}

/** 局外 app 的钩子（传给 createRunApp 的 onEvent） */
export function createRunAudio() {
  let prev = null, prevCol = null, prevAct = null;
  const hook = (type, p, A) => {
    if (type === 'screen') {
      const run = A && A.run, inRun = !!run, act = (run && run.act) || 1;
      if (inRun && act !== prevAct) { audio.need('act' + act); audio.need('const'); prevAct = act; }
      if (inRun && (p.name === 'worm' || p.name === 'frag') && act < 4) audio.need('act' + (act + 1));   // 幕末虫洞过场时预渲染下一幕（过场本来就在动，不落进待机窗口）
      const sc = sceneOf(p.name, inRun, act);
      audio.ambience(sc);
      if (inRun && prev === 'map' && p.name !== 'map' && p.name !== 'battle') audio.play('ui.confirm', null, 'enter ' + p.name);
      // 第三幕暗域：走一列亮一列（回到地图且列号前进时）
      const col = run && Array.isArray(run.path) ? run.path.length : null;
      if (inRun && act === 3 && p.name === 'map' && prevCol != null && col != null && col > prevCol) audio.play('a3.darkReveal', { when: 0.25 }, 'dark reveal');
      if (p.name === 'map') prevCol = col;
      // 冰裂事件（第三幕 #6）：事件页打开时一声
      const st = run && run.step;
      if (st && st.t === 'event' && prev !== p.name && /ice|crack|冰裂/i.test(String(st.ev || ''))) audio.play('a3.iceCrack', { gain: 0.8 }, 'event iceCrack');
      prev = p.name;
      audio.notify('scene', { scene: sc, screen: p.name, act: inRun ? act : null, inRun, battle: null });
    } else if (type === 'toast') {
      const n = netToastSfx(p.msg);
      if (n === 'nudgeSent') audio.play('net.nudge', { gain: 0.6, pitch: 1.12 }, 'toast net nudge sent');
      else if (n) audio.play(n, null, 'toast net');
      else if (p.warn) audio.play('ui.error', null, 'toast warn');
    } else if (type === 'gain') {
      const k = String(p.kind || '');
      if (k === '金币') audio.play('ui.gold', null, 'gain gold');
      else if (k.indexOf('遗物') >= 0) audio.play('ui.relic', null, 'gain relic');
      else audio.play('ui.confirm', { gain: 0.7 }, 'gain ' + k);
    } else if (type === 'battle') {
      if (p.from) { audio.play('sh.warp', { offset: 0.6 }, 'warp'); audio.hold(1.25); }   // 游戏的跃迁 1.8 s：从 0.6 s 处起播，穿出点对齐约 1.3 s
      const run = A && A.run, act = (run && run.act) || 1;
      audio.notify('scene', { scene: sceneOf('battle', true, act), screen: 'battle', act, inRun: !!run, battle: { enc: p.enc || null, tier: p.kind || null } });
    } else if (type === 'ovClose') {
      audio.play('ui.panelClose', null, 'ovClose key');
    } else if (type === 'net') {
      const k = p && p.kind;
      if (k === 'join') audio.play('net.join', null, 'net join');
      else if (k === 'drop' || k === 'lost') audio.play('net.drop', null, 'net drop');
      else if (k === 'nudge') audio.play('net.nudge', null, 'net nudge');
      else if (k === 'nudgeSent') audio.play('net.nudge', { gain: 0.6, pitch: 1.12 }, 'net nudge sent');
    }
  };
  /** 挂按钮委托与设置滑条（A = createRunApp 的返回值） */
  hook.attach = (A) => {
    const st = A.stage;
    st.addEventListener('mouseover', (e) => {
      const t = e.target, el = t && t.closest ? t.closest('button,[data-act],[data-node]') : null;
      if (el && !el.contains(e.relatedTarget) && !el.disabled) audio.play('ui.hover', null, 'hover');
    });
    st.addEventListener('click', (e) => {
      const t = e.target, el = t && t.closest ? t.closest('[data-act],[data-off]') : null;
      if (!el || el.dataset.off) return;                    // data-off：toast 钩子出错误声
      const act = el.dataset.act;
      if (act === 'abPlay') { const [id, v] = String(el.dataset.arg || '').split(':'); audio.preview(id, v === 'b' ? 'b' : 'a'); return; }
      if (act === 'codex') { audio.play('cx.open', null, 'click codex'); return; }
      if (act === 'noop' || act === 'setVal') { audio.play('ui.click', null, 'click ' + act); return; }
      const n = classifyAct(act, el.classList.contains('is-pri'));
      if (n) audio.play(n, null, 'click ' + act);
      if (act === 'rpick' && !el.closest('.is-sel')) pickExtras(el);   // 选中（不是"再点取消"）时
    });
    st.addEventListener('input', (e) => {
      const el = e.target;
      if (!el || !el.dataset || !el.dataset.aset) return;
      const k = el.dataset.aset, v = Math.max(0, Math.min(100, +el.value || 0));
      audio.setSetting(k, v / 100);
      const lab = el.parentNode && el.parentNode.querySelector('[data-aval]');
      if (lab && lab.textContent !== String(v)) lab.textContent = String(v);
    });
    st.addEventListener('change', (e) => {
      const el = e.target;
      if (el && el.dataset && el.dataset.aset && el.dataset.aset !== 'amb' && el.dataset.aset !== 'music') audio.play(el.dataset.aset === 'sfx' ? 'card.play' : 'ui.confirm', null, 'preview ' + el.dataset.aset);
    });
    /** 选奖励卡：拿了它就成型 → 流派星座成型；星录里还没有的卡 → 新收录 */
    function pickExtras(el) {
      if (el.querySelector('.cst-chip.is-forms')) audio.play('ui.cstForm', { when: 0.15 }, 'cst form');
      const c = el.querySelector('[data-tipc]'), id = c && String(c.dataset.tipc || '').replace(/\+$/, '');
      try {
        const seen = unlockedSet();
        if (id && seen && !seen.has(id)) audio.play('cx.unlock', { when: 0.35, gain: 0.8 }, 'codex new');
      } catch (e2) { /* 星录不可用：不响 */ }
    }
  };
  return hook;
}
