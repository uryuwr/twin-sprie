/* 局内 ↔ 战斗的桥（主流程 · 第一幕闭环）。
 * 进战斗：亮出战斗舞台 #ts-stage（挂 .ts-runmode）、controller.setActive(true)、controller.start(局内配置)。
 * 出战斗：controller.onIdle 里看到 phase = won / lost（演出播完）→ 约 0.7 秒后在战斗界面层弹"胜利 · 继续 / 结算"小面板 → 点了回调局内。
 * 局内模式下藏起 hud 自带的结算面板与"重开 / 下一场"（只用本模块的 CSS，不改 hud）。
 * 不读规则内部数据：只读呈现状态的 phase / players[pid].hp / down（契约显示字段）。
 * 跃迁转场（统一渲染 v1）：从地图进战斗时，地图交给全局舞台的画布——同一张地图绕被点的节点旋入虫洞、中心移到隙口、展开成战斗的折隙；
 *   战斗的 DOM（HUD、意图牌、血条）在后段淡入（一次性 opacity）。没有全局舞台（?render=legacy / 没有 WebGL2）就直接切。 */
import { encName } from './core_adapter.js';
import { esc } from './ui/widgets.js';
import { getGlobalStage } from '../render/stage.js';
import { ACT1_MAP, MAP_VIEW, MAP_K } from './data/act1_map.js';
import { nodeXY } from './map.js';
import { MO } from '../battle/shared.js';

const MAP_URL = new URL('../../assets/maps/act1.webp', import.meta.url).href;
const WARP_S = 1.8;

export function createBattleBridge(ctrl) {
  const dom = ctrl.ctx.dom;
  const doc = dom.stage.ownerDocument;
  let cur = null;                 // {cfg, step, onEnd, shown}
  let panelT = 0;

  const panel = doc.createElement('div');
  panel.className = 'rn-bend';
  panel.setAttribute('data-ts', 'runBattleEnd');
  panel.hidden = true;
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="bendGo"]');
    if (!b || !cur || !cur.result) return;
    const fn = cur.onEnd, res = cur.result;
    cur = null;
    panel.hidden = true;
    fn(res);
  });
  panel.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

  /* 局内信息条（顶栏空位 HUD.relics 处）：第几层 · 什么战斗 */
  const info = doc.createElement('div');
  info.className = 'rn-binfo';
  info.hidden = true;

  ctrl.onIdle(() => {
    if (!cur || cur.result) return;
    const s = ctrl.vm().state;
    if (!s || (s.phase !== 'won' && s.phase !== 'lost')) return;
    const won = s.phase === 'won';
    const hp = {}, down = {};
    for (const pid of ['p1', 'p2']) { const p = s.players[pid]; hp[pid] = p ? Math.max(0, p.hp) : 0; down[pid] = !!(p && (p.down || p.hp <= 0)); }
    cur.result = { won, hp, down, passed: Object.assign({}, cur.cfg.hp || {}), turns: s.turn };
    clearTimeout(panelT);
    panelT = setTimeout(() => showPanel(), MO.t5);   // 等战斗的胜负演出（消散 t5）播完再展开（UI 动效统一 §6.2 ③）
  });

  function showPanel() {
    if (!cur || !cur.result) return;
    const r = cur.result, names = cur.cfg.names || {};
    const line = (pid) => `<span class="rn-bend-p ts-${pid}"><i class="rn-dot"></i>${esc(names[pid] || pid)} ${r.down[pid] ? '倒下过 → 战后以 20% 生命复活' : `生命 ${r.hp[pid]}`}</span>`;
    panel.innerHTML = `<b class="rn-bend-t${r.won ? '' : ' is-lost'}">${r.won ? '胜利' : '两人都化作了星魂'}</b>
<p>${r.won ? `第 ${r.turns} 回合 · ${esc(encName(cur.cfg.enc))}` : '旅程在这里中断'}</p><div class="rn-bend-ps">${line('p1')}${line('p2')}</div>
<button type="button" class="rn-btn is-pri" data-act="bendGo"><span>${r.won ? '领取奖励 →' : '查看结算 →'}</span></button>`;
    panel.hidden = false;
  }

  function warpIn(cfg, from) {
    const gs = getGlobalStage();
    if (!gs || !gs.ok || !from || !Number.isFinite(from.mapX) || !from.node) return;
    try {
      if (from.gate && Number.isFinite(from.gate.x)) {   // 页面落地 v1：地图 A 的背景本身就在全局舞台上 → 用当前画面快照当跃迁贴图，绕被点的节点旋入虫洞
        gs.setScene('battle', { act: cfg.act || 1 }, { transition: 'warp', dur: WARP_S, from: { snapshot: true, gate: from.gate } });
        if (dom.stage.animate) dom.stage.animate([{ opacity: 0 }, { opacity: 0, offset: 0.72 }, { opacity: 1 }], { duration: WARP_S * 1000 });
        return;
      }
      const [nx, ny] = nodeXY(from.node), iw = ACT1_MAP.img.w, ih = ACT1_MAP.img.h;
      // 设计坐标 → 地图贴图 uv（地图区 y 48 起、按高度缩放 MAP_K、横向卷动 mapX）
      const xf = [from.mapX / (MAP_K * iw), -MAP_VIEW.top / (MAP_K * ih), 1 / (MAP_K * iw), 1 / (MAP_K * ih)];
      gs.setScene('battle', { act: cfg.act || 1 }, { transition: 'warp', dur: WARP_S, from: { src: MAP_URL, xf, gate: { x: nx - from.mapX, y: ny + MAP_VIEW.top } } });
      if (dom.stage.animate) dom.stage.animate([{ opacity: 0 }, { opacity: 0, offset: 0.72 }, { opacity: 1 }], { duration: WARP_S * 1000 });
    } catch (e) { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[warp] ' + ((e && e.message) || e)); }
  }

  return {
    /** 开一场局内战斗。cfg = core_adapter.battleConfig；step = 局内战斗步骤（kind / enc / tag）；onEnd(result)。
     *  from = { mapX（地图卷动量，显示 px）, node（被点的节点键）}：从地图进来时给，放跃迁转场。 */
    enter(cfg, step, onEnd, from) {
      if (!panel.parentNode) dom.ui.appendChild(panel);
      if (!info.parentNode) dom.ui.appendChild(info);
      cur = { cfg, step, onEnd, result: null };
      panel.hidden = true;
      const kind = { fight: '普通战', elite: '精英', boss: '首领', anomaly: '异变战' }[step.kind] || '战斗';   // anomaly：星蚀之夜 / 蚀光裂隙（亚种分布岗 2026-11-21）
      info.textContent = kind + (step.tag ? ' · ' + step.tag : '');
      info.hidden = false;
      dom.stage.classList.add('ts-runmode');
      warpIn(cfg, from);
      dom.stage.style.visibility = '';
      ctrl.setActive(true);
      ctrl.start(cfg);
    },
    hide() {
      clearTimeout(panelT);
      panel.hidden = true;
      info.hidden = true;
      ctrl.setActive(false);
      dom.stage.style.visibility = 'hidden';
    },
    /** 启动时：战斗舞台先藏起来（局内从主菜单开始）。 */
    park() {
      dom.stage.classList.add('ts-runmode');
      ctrl.setActive(false);
      dom.stage.style.visibility = 'hidden';
    },
    active: () => !!cur,
  };
}
