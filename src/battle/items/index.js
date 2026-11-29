/* 星露 · 战斗视图（局内 UI 岗 2026-11-22；方案 doc/twin-spire/design/构筑改版_v1.8.html「星露」页）。
 * createItemView() → ViewModule { mount, update, play, destroy, stats }，排在星位盘视图之后、切入之前。
 *   选目标：顶栏瓶位（局内战斗桥 battle_bridge 的遗物排）点一瓶 → UI 消息 itemPick {pid, slot, rect} → 这里接管：
 *     全屏透明挡板（手牌 / 结束回合暂时点不到）+ 每个候选目标头顶一枚签（搭档那枚写"效果 +50%"；不能选的灰掉并写原因）+ 底部一条提示和"取消"；
 *     点签 = dispatch {type: 'useItem', pid, slot, target}；Esc / 右键 / 取消 = 退出（进控制器的弹层栈，Esc 只关这一层）。
 *     合法目标：core.selectors.itemTargets(state, pid, slot) 有就用（规则单一来源）；规则还没落地时按 ITEMS.target 粗分（自己 / 搭档 / 敌人 / 星位 / 两人）。
 *   演出：事件 itemUse {pid, slot, id, target, ally} → 一只小瓶从出手的人飞向目标（一次性 WAAPI，t4）；投给搭档时在搭档头顶浮一行"X 投来「…」· 效果 +50%"
 *     （局域网两端都播：对方那边看到的就是"搭档投给我"）。拒绝原因（UI.DENY，cmd.type = useItem）贴在点的那一瓶下面。
 * 性能：没有常驻循环；不选目标时整层 display:none；只在打开 / 关闭时写 DOM。 */
import { UI, REJECT_TEXT } from '../contracts.js';
import { itemView, itemIcon, itemDef } from '../../ui/items.js';
import { BOARD_ANCHOR } from '../constellation/index.js';

const SAY = { empty: '这个瓶位是空的', badTarget: '这个目标不行', phase: '只能在你们的回合用', down: '倒下时不能用', ready: '已经准备结束回合了：先取消准备', badCmd: '星露还没接入（规则岗在做）', busy: '演出播完再用' };
const sayOf = (r) => SAY[r] || REJECT_TEXT[r] || '现在不能用';

export function createItemView() {
  let ctx = null, doc = null, mounted = false;
  let layer = null, catcher = null, chips = null, bar = null, barT = null, say = null, fly = null, note = null;
  let pick = null;   // {pid, slot, id}
  const stats = { writes: 0 };

  function el(tag, cls, parent, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; }

  function mount(c) {
    ctx = c; doc = c.dom.stage.ownerDocument; mounted = true;
    layer = el('div', 'ts-item', c.dom.ui);
    layer.setAttribute('data-ts', 'itemPicker');
    layer.style.display = 'none';
    catcher = el('div', 'ts-item-catch', layer);
    catcher.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); cancel(); });
    catcher.addEventListener('click', (e) => e.stopPropagation());
    chips = el('div', 'ts-item-chips', layer);
    chips.addEventListener('click', onChip);
    bar = el('div', 'ts-item-bar', layer);
    barT = el('span', 'ts-item-bar-t', bar);
    const cx = el('button', 'ts-item-x', bar);
    cx.type = 'button';
    cx.setAttribute('data-ts', 'itemCancel');
    el('span', '', cx, '取消');
    cx.addEventListener('click', (e) => { e.stopPropagation(); cancel(); });
    say = el('div', 'ts-item-say', c.dom.ui);
    say.setAttribute('data-ts', 'itemSay');
    say.style.display = 'none';
    fly = el('div', 'ts-item-fly', c.dom.ui);
    fly.style.display = 'none';
    note = el('div', 'ts-item-note', c.dom.ui);
    note.setAttribute('data-ts', 'itemNote');
    note.style.display = 'none';
    c.on('itemPick', start);
    c.on(UI.HOTKEY, (p) => { if (p && p.key === 'cancel' && pick) cancel(); });
    c.on(UI.DENY, (p) => { if (p && p.cmd && p.cmd.type === 'useItem') tell(sayOf(p.reason), lastRect); });
  }

  let lastRect = null;
  /** 贴一句原因（点的那一瓶下面；一次性淡出，不留计时器）。 */
  function tell(text, rect) {
    if (!say) return;
    say.textContent = text;
    const r = rect || { x: 24, y: 8, w: 200, h: 44 };
    say.style.left = Math.round(r.x) + 'px';
    say.style.top = Math.round(r.y + r.h + 8) + 'px';
    say.style.display = '';
    stats.writes++;
    if (say.animate) {
      for (const a of say.getAnimations()) a.cancel();
      const a = say.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1800 });
      a.finished.then(() => { say.style.display = 'none'; }, () => {});
    }
  }

  const nameOf = (S, ref) => {
    if (ref === 'p1' || ref === 'p2') { const p = S.players[ref]; return (p && p.name) || (ref === 'p1' ? '1P' : '2P'); }
    const e = S.enemies && S.enemies.find((x) => x.id === ref);
    const d = e && ctx.data && ctx.data.ENEMIES ? ctx.data.ENEMIES[e.key] : null;
    return (e && e.name) || (d && d.name) || '敌人';
  };

  /** 候选目标：规则有 itemTargets 就用它；没有时按目标类型粗分（只决定"能点哪几个"，真正能不能用由规则校验）。 */
  function targetsOf(S, pid, slot, v) {
    const R = ctx.rules || {};
    if (typeof R.itemTargets === 'function' && Array.isArray(S.players[pid] && S.players[pid].items)) {
      // 规则单一来源：[{ref, ok, reason(键), ally}]；ref null = 星位盘 / 全体敌人 / 两人同享（target 也给 null）
      try { const t = R.itemTargets(S, pid, slot); if (Array.isArray(t)) return t.map((x) => Object.assign({}, x, { reason: x.reason ? sayOf(x.reason) : '', board: x.ref == null && v.target === 'board', allEnemies: x.ref == null && v.target === 'allEnemies', both: x.ref == null && v.target !== 'board' && v.target !== 'allEnemies' })); } catch (e) { if (ctx.report) ctx.report('items.itemTargets', e); }
    }
    if (v.target === 'self' || v.target === 'ally') return ['p1', 'p2'].map((q) => { const p = S.players[q]; const dn = !p || p.down || p.hp <= 0; return { ref: q, ok: !dn, reason: dn ? '已经倒下' : '', ally: q !== pid }; });
    if (v.target === 'enemy') return (S.enemies || []).filter((e) => e.hp > 0 && !e.dead).map((e) => ({ ref: e.id, ok: true, reason: '' }));
    if (v.target === 'allEnemies') return [{ ref: null, ok: (S.enemies || []).some((e) => e.hp > 0 && !e.dead), allEnemies: true, reason: '没有存活敌人' }];
    if (v.target === 'board') {   // 规则口径（core/data/items.js）：target 给 null，作用在整张星位盘上；合体技已用过不能用
      const bv = R.constellationView ? R.constellationView(S) : null;
      if (!bv) return [];
      return [{ ref: null, board: true, ok: !bv.used, reason: bv.used ? '合体技已经放过了' : '' }];
    }
    if (v.target === 'both') return [{ ref: null, ok: true, both: true }];
    return [];
  }
  /** 签的位置（设计坐标）：单位 = 头顶；星位 = 星位盘几何（与星位盘视图同一算法：首领胸口 −30、半径 RING_R）；两人一起 = 两人胸口中点上方；全体敌人 = 存活敌人中点上方。 */
  function posOf(S, t) {
    const sv = ctx.services || {}, P = { x: 0, y: 0 };
    if (t.allEnemies) {
      const live = (S.enemies || []).filter((e) => e.alive && e.hp > 0);
      let sx = 0, minY = 9999, cnt = 0;
      for (const e of live) {
        const q = { x: 0, y: 0 };
        if (sv.anchor && sv.anchor(e.id, 'head', q)) { sx += q.x; if (q.y < minY) minY = q.y; cnt++; }
      }
      return cnt ? { x: sx / cnt, y: minY - 64 } : { x: 1180, y: 300 };
    }
    if (t.both) {
      const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
      if (sv.anchor && sv.anchor('p1', 'head', a) && sv.anchor('p2', 'head', b)) return { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 70 };
      return { x: 420, y: 300 };
    }
    if (t.board) {   // 星位盘：签贴在天穹日晷正中
      return { x: BOARD_ANCHOR.x, y: BOARD_ANCHOR.y };
    }
    if (sv.anchor && sv.anchor(t.ref, 'head', P)) return { x: P.x, y: P.y - 54 };
    return null;
  }

  function start(p) {
    if (!mounted || !p) return;
    lastRect = p.rect || null;
    const vm = ctx.vm(), S = vm && vm.state;
    if (pick) cancel();
    if (!S || !S.players) return;
    // 瓶里是什么：战斗状态有 items 就读它（规则单一来源）；规则还没把 items 带进战斗时，用瓶位上写的 id（局内存档）
    const P = S.players[p.pid], items = P && Array.isArray(P.items) ? P.items : null, id = items ? items[p.slot] : p.id || null;
    if (!id) return tell(SAY.empty, lastRect);
    if (!itemDef(id)) return tell(SAY.badCmd, lastRect);
    if (vm.mode === 'lan' && p.pid !== vm.local) return tell('这是搭档的星露：只能看，由搭档自己用', lastRect);
    if (S.phase !== 'player') return tell(SAY.phase, lastRect);
    if (vm.busy) return tell(SAY.busy, lastRect);
    if (P.down || P.hp <= 0) return tell(SAY.down, lastRect);
    if (P.ready) return tell(SAY.ready, lastRect);
    const v = itemView(id), ts = targetsOf(S, p.pid, p.slot, v);
    if (!ts.length) return tell(v.target === 'board' ? '这场没有星位盘：只能在首领的星位盘上用' : '现在没有能选的目标', lastRect);
    pick = { pid: p.pid, slot: p.slot, id };
    chips.replaceChildren();
    for (const t of ts) {
      const xy = posOf(S, t);
      if (!xy) continue;
      const b = el('button', 'ts-item-chip' + (t.ok ? '' : ' is-off') + (t.ally ? ' is-ally ts-' + t.ref : ''), chips);
      b.type = 'button';
      b.setAttribute('data-ts', 'itemTarget');
      b.setAttribute('data-ref', t.board ? 'board' : t.allEnemies ? 'allEnemies' : t.ref == null ? 'both' : String(t.ref));
      if (!t.ok) b.setAttribute('data-off', t.reason || '不能选');
      b.style.left = Math.round(xy.x) + 'px';
      b.style.top = Math.round(xy.y) + 'px';
      const label = t.allEnemies ? '全体敌人 · 释放' : t.both ? '两人一起 · 释放' : t.board ? '用在星位盘上' : t.ref === p.pid ? `${nameOf(S, t.ref)}（自己）` : t.ally ? nameOf(S, t.ref) : nameOf(S, t.ref);
      el('span', 'ts-item-chip-n', b, label);
      if (t.ally && t.ok) el('em', 'ts-item-chip-a', b, '投给搭档 · 效果 +50%');
      if (!t.ok) el('em', 'ts-item-chip-r', b, t.reason || '不能选');
    }
    barT.textContent = `「${v.name}」选一个目标${v.canAlly ? ' · 投给搭档效果 +50%' : ''} · Esc / 右键取消`;
    layer.style.display = '';
    stats.writes++;
    if (ctx.services && ctx.services.layers) ctx.services.layers.push(layer, () => end());
    const tip = ctx.services && ctx.services.tip; if (tip) tip.hide();
  }
  function onChip(e) {
    const b = e.target.closest('[data-ts="itemTarget"]');
    e.stopPropagation();
    if (!b || !pick) return;
    if (b.hasAttribute('data-off')) { const r = b.getBoundingClientRect(), sv = ctx.services, a = sv.toDesign(r.left, r.top), z = sv.toDesign(r.right, r.bottom); tell(b.getAttribute('data-off'), { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y }); return; }
    const ref = b.getAttribute('data-ref');
    const target = ref === 'both' || ref === 'board' || ref === 'allEnemies' ? null : ref;
    const cmd = { type: 'useItem', pid: pick.pid, slot: pick.slot, target };
    end();
    ctx.dispatch(cmd);
  }
  function end() {
    if (!pick && layer.style.display === 'none') return;
    pick = null;
    layer.style.display = 'none';
    chips.replaceChildren();
    stats.writes++;
    if (ctx.services && ctx.services.layers) ctx.services.layers.pop(layer);
  }
  function cancel() { end(); }

  function update(vm) {
    if (!mounted || !pick) return;
    const S = vm && vm.state, P = S && S.players && S.players[pick.pid];
    if (!S || S.phase !== 'player' || !P || P.down || (Array.isArray(P.items) && P.items[pick.slot] !== pick.id)) end();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function play(ev, vm) {
    if (!mounted || !ev || ev.type !== 'itemUse' || !vm || vm.speed === 0) return;
    const k = 1 / (vm.speed || 1), sv = ctx.services || {}, S = vm.state;
    const A = { x: 0, y: 0 }, B = { x: 0, y: 0 };
    const hasA = sv.anchor && sv.anchor(ev.pid, 'chest', A);
    const tRef = ev.target === 'p1' || ev.target === 'p2' || (typeof ev.target === 'string' && ev.target) ? ev.target : null;
    const hasB = tRef && sv.anchor && sv.anchor(tRef, 'chest', B);
    if (hasA) {
      fly.innerHTML = itemIcon(ev.id, { size: 40 });
      fly.style.left = Math.round(A.x - 20) + 'px'; fly.style.top = Math.round(A.y - 20) + 'px';
      fly.style.display = '';
      const dx = hasB ? B.x - A.x : 0, dy = hasB ? B.y - A.y : -60;
      if (fly.animate) {
        const a = fly.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 0 }, { transform: `translate(${dx / 2}px,${dy / 2 - 60}px) scale(1.1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(.8)`, opacity: 0 }], { duration: 420 * k, easing: 'ease-out' });
        a.finished.then(() => { fly.style.display = 'none'; }, () => { fly.style.display = 'none'; });
      } else fly.style.display = 'none';
    }
    if (ev.ally && hasB) {
      const v = itemView(ev.id), who = S && S.players[ev.pid] ? S.players[ev.pid].name : '搭档';
      note.textContent = `${who}投来「${v.name}」· 效果 +50%`;
      note.className = 'ts-item-note ts-' + ev.pid + (vm.local === tRef ? ' is-me' : '');
      note.style.left = Math.round(B.x) + 'px'; note.style.top = Math.round(B.y - 150) + 'px';
      note.style.display = '';
      stats.writes++;
      if (note.animate) {
        const a = note.animate([{ opacity: 0, transform: 'translate(-50%, 8px)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.15 }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.8 }, { opacity: 0, transform: 'translate(-50%, -6px)' }], { duration: 1800 * k });
        a.finished.then(() => { note.style.display = 'none'; }, () => { note.style.display = 'none'; });
      }
    }
    return sleep(300 * k);
  }

  function destroy() {
    mounted = false;
    if (pick) end();
    for (const e of [layer, say, fly, note]) if (e) e.remove();
  }

  return { mount, update, play, destroy, stats, test: () => ({ pick, chips: chips ? chips.children.length : 0 }) };
}
