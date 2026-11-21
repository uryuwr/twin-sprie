/* 开发用调试面板（整合岗；只在 import.meta.env.DEV 下由 main.js 动态加载，构建产物里没有它）。
 * 位置：#ts-ui 里单独一层 ts-dbg，折叠成顶栏空位（HUD.gold，原型不用）上的"调试"小钮；展开后在其下方（x 916 起，敌人意图之上）。
 * 功能：换遭遇 / 种子重开、演出速度、特效慢放、当前局面信息（回合 / 阶段 / 指令数 / 校验和）、回放校验、复制复现信息。
 * 性能：没有循环和计时器；信息只在开局与队列播完时（ctrl.onIdle）刷新，值没变不写。键盘：输入框里按键不会触发游戏快捷键（控制器跳过可编辑元素）。 */
import './debug.css';
import { HUD } from './layout.js';

export function mountDebug(ctrl, core) {
  const ui = ctrl.ctx.dom.ui;
  const doc = ui.ownerDocument;
  const mk = (tag, cls, parent, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const noFocus = (e) => { if (e.target.closest('button')) e.preventDefault(); };

  const layer = mk('div', 'ts-dbg', ui);
  layer.setAttribute('data-ts', 'debug');
  const chip = mk('button', 'ts-dbg-chip', layer, '调试');
  chip.type = 'button';
  Object.assign(chip.style, { left: HUD.gold.x + 'px', top: HUD.gold.y + 'px', width: HUD.gold.w + 'px', height: HUD.gold.h + 'px' });
  const panel = mk('div', 'ts-dbg-panel', layer);
  panel.style.display = 'none';
  layer.addEventListener('mousedown', noFocus);

  // —— 第 1 行：遭遇 + 种子 + 开始 ——
  const r1 = mk('div', 'ts-dbg-row', panel);
  mk('span', 'ts-dbg-lb', r1, '遭遇');
  const encSel = mk('select', 'ts-dbg-in', r1);
  for (const id of core.PROTO_ENCOUNTERS) {
    const o = mk('option', null, encSel, id + ' ' + ((core.ENCOUNTERS[id] && core.ENCOUNTERS[id].name) || ''));
    o.value = id;
  }
  mk('span', 'ts-dbg-lb', r1, '种子');
  const seedIn = mk('input', 'ts-dbg-in ts-dbg-seed', r1);
  seedIn.type = 'number'; seedIn.min = '0'; seedIn.step = '1';
  const goBtn = mk('button', 'ts-dbg-btn', r1, '开始');
  goBtn.type = 'button';

  // —— 第 2 行：演出速度 + 特效慢放 ——
  const r2 = mk('div', 'ts-dbg-row', panel);
  mk('span', 'ts-dbg-lb', r2, '演出');
  const spSel = mk('select', 'ts-dbg-in', r2);
  for (const v of [0, 0.25, 0.5, 1, 2, 4]) { const o = mk('option', null, spSel, v === 0 ? '跳过' : '×' + v); o.value = String(v); }
  const fx = ctrl.views.find((v) => typeof v.setSlowmo === 'function') || null;
  const slowLb = mk('label', 'ts-dbg-lb ts-dbg-ck', r2);
  const slowCk = mk('input', null, slowLb);
  slowCk.type = 'checkbox';
  mk('span', null, slowLb, '特效慢放 ×4');
  if (!fx) slowLb.style.display = 'none';

  // —— 第 3 行：局面信息 ——
  const info = mk('div', 'ts-dbg-info', panel);
  // —— 第 4 行：操作 ——
  const r4 = mk('div', 'ts-dbg-row', panel);
  const againBtn = mk('button', 'ts-dbg-btn', r4, '同种子重开');
  const replayBtn = mk('button', 'ts-dbg-btn', r4, '回放校验');
  const copyBtn = mk('button', 'ts-dbg-btn', r4, '复制复现信息');
  for (const b of [againBtn, replayBtn, copyBtn]) b.type = 'button';
  const note = mk('div', 'ts-dbg-note', panel);

  const api = ctrl.testApi();
  let open = false, lastInfo = '';

  function refresh() {
    const c = api.config();
    if (!c) return;
    if (doc.activeElement !== encSel) encSel.value = c.enc;
    if (doc.activeElement !== seedIn) seedIn.value = String(c.seed);
    const sp = String(api.speed());
    if (spSel.value !== sp) spSel.value = sp;
    if (!open) return;
    const s = ctrl.vm().state;
    const txt = s
      ? '第 ' + s.turn + ' 回合 · ' + s.phase + ' · 指令 ' + api.log().length + ' · 校验和 ' + api.checksum() + ' · ' + api.version()
      : '—';
    if (txt !== lastInfo) { lastInfo = txt; info.textContent = txt; }
  }

  chip.addEventListener('click', () => {
    open = !open;
    panel.style.display = open ? '' : 'none';
    chip.classList.toggle('is-on', open);
    lastInfo = '';
    refresh();
  });
  goBtn.addEventListener('click', () => {
    const seed = /^\d+$/.test(seedIn.value) ? Number(seedIn.value) : api.config().seed;
    note.textContent = '';
    api.restart({ enc: encSel.value, seed });
  });
  againBtn.addEventListener('click', () => { note.textContent = ''; api.restart({}); });
  spSel.addEventListener('change', () => { api.speed(Number(spSel.value)); });
  slowCk.addEventListener('change', () => { if (fx) fx.setSlowmo(slowCk.checked ? 4 : 1); });
  replayBtn.addEventListener('click', () => {
    const r = api.replayCheck();
    note.textContent = (r.ok ? '一致' : '不一致！') + '：' + r.cmds + ' 条指令，回放 ' + r.replay + ' / 实际 ' + r.live;
    note.classList.toggle('is-bad', !r.ok);
  });
  copyBtn.addEventListener('click', () => {
    const data = JSON.stringify({ config: api.config(), log: api.log(), checksum: api.checksum(), version: api.version() });
    const ok = () => { note.textContent = '已复制（' + api.log().length + ' 条指令）'; note.classList.remove('is-bad'); };
    try {
      navigator.clipboard.writeText(data).then(ok, () => { console.log(data); note.textContent = '剪贴板不可用，已打印到控制台'; });
    } catch (e) { console.log(data); note.textContent = '剪贴板不可用，已打印到控制台'; }
  });

  ctrl.onStart(() => { lastInfo = ''; Promise.resolve().then(refresh); });
  ctrl.onIdle(refresh);
  refresh();
}
