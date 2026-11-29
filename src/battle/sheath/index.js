/* 凛 · 霜剑鞘战斗视图（独立视图模块，架构同 src/battle/items/index.js）
 * createSheathView() → ViewModule { mount, update, play, destroy, stats, test }。
 *   - 位置在能量球右侧（HUD.sheath），以凛风霜结晶剑鞘 + 入鞘冰剑立绘呈现，不遮挡角色立绘与状态栏；
 *   - 支持直接从手牌拖拽攻击牌入鞘（0 费，不计出牌）；有剑时按住剑鞘可直接拖向敌人拔鞘释放；
 *   - 拔鞘后当回合剑鞘呈冰封冷却态（不可入鞘），下个己方回合开始恢复；入鞘/拔鞘播放冰剑进出特效；
 *   - 悬浮或点击剑鞘可查看当前温养状态（鞘霜层数、折后费、附加冻伤与充能说明），也可点按钮选牌/选敌。
 * 性能：待机零 rAF / 零计时器 / 零 infinite 动画；update 只在签名变化时写 DOM；WAAPI 特效播完自动收起。 */
import { CMD, EV, UI, REJECT_TEXT } from '../contracts.js';
import { HUD, W, H } from '../layout.js';
import { EV_EXTRA } from '../../core/index.js';

const NS = 'http://www.w3.org/2000/svg';
const SHEATH_ART_SRC = new URL('../../../assets/ui/rin_frost_sheath.png', import.meta.url).href;
const BLADE_ART_SRC = new URL('../../../assets/ui/rin_frost_blade.png', import.meta.url).href;
const DRAG_START = 10;

const SAY = {
  noSheath: REJECT_TEXT.noSheath,
  sheathFull: REJECT_TEXT.sheathFull,
  sheathEmpty: REJECT_TEXT.sheathEmpty,
  phase: '只能在你们的回合使用霜剑鞘',
  down: '星魂状态无法操作霜剑鞘',
  ready: '已准备结束回合：先取消准备',
  pickDiscard: REJECT_TEXT.pickDiscard,
  used: '剑鞘冷却中（刚拔鞘或已入鞘），下回合开始恢复',
  wrongKind: '只有攻击牌可以收入霜剑鞘',
  energy: REJECT_TEXT.energy,
  busy: '演出播完再操作',
};
const sayOf = (r) => SAY[r] || REJECT_TEXT[r] || '现在不能使用霜剑鞘';

export function createSheathView() {
  let ctx = null, doc = null, win = null, mounted = false;
  let layer = null, slotBtn = null, figureEl = null, bladeClip = null, bladeImg = null, artImg = null, sealSvg = null;
  let fxWrap = null, fxClip = null, fxBlade = null, fxRing = null, fxSlash = null, fxShards = null;
  let wingEl = null, nameEl = null, metaEl = null, dropHintEl = null, pipsEl = null;
  let pipEls = [], pipsNumEl = null;
  let pop = null, popBody = null, popOpen = false;
  let aimSvg = null, aimLine = null, aimHead = null, aimTag = null, aimTagMain = null, aimTagSub = null;
  let picker = null, catcher = null, tray = null, chips = null, bar = null, barT = null, sayEl = null;
  let pickMode = null;   // null | 'sheath' | 'unsheath'
  let dragDrop = { active: false, can: false, over: false };
  let dragOut = null;
  let suppressClick = false;
  let lastSig = '';
  let lastCooldown = false;
  let hovering = false;
  const activeAnims = new Set();
  const stats = { writes: 0 };

  const el = (tag, cls, parent, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const svgEl = (tag, cls, parent) => {
    const e = doc.createElementNS(NS, tag);
    if (cls) e.setAttribute('class', cls);
    if (parent) parent.appendChild(e);
    return e;
  };
  const r1 = (v) => Math.round(v * 10) / 10;

  function placeRect(e, r) {
    e.style.left = r.x + 'px';
    e.style.top = r.y + 'px';
    e.style.width = r.w + 'px';
    e.style.height = r.h + 'px';
  }
  function trackAnim(a) {
    if (!a) return a;
    activeAnims.add(a);
    const done = () => activeAnims.delete(a);
    if (a.finished) a.finished.then(done, done);
    return a;
  }

  function mount(c) {
    ctx = c;
    doc = c.dom.stage.ownerDocument;
    win = doc.defaultView || globalThis;
    mounted = true;
    layer = el('div', 'ts-sh-layer', c.dom.ui);
    layer.setAttribute('data-owner', 'sheath');
    layer.style.display = 'none';

    // 拖出剑鞘瞄准 SVG 箭头（仅拖动拔鞘时显示）
    aimSvg = svgEl('svg', 'ts-sh-aim-svg', layer);
    aimSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    aimSvg.style.display = 'none';
    aimLine = svgEl('path', 'ts-sh-aim-line', aimSvg);
    aimHead = svgEl('polygon', 'ts-sh-aim-head', aimSvg);

    aimTag = el('div', 'ts-sh-aim-tag', layer);
    aimTag.style.display = 'none';
    aimTagMain = el('b', '', aimTag);
    aimTagSub = el('span', '', aimTag);

    slotBtn = el('button', 'ts-sh-slot', layer);
    slotBtn.type = 'button';
    slotBtn.setAttribute('data-ts', 'frostSheath');
    placeRect(slotBtn, HUD.sheath);

    // 左侧剑鞘本体区（0..66）：剑鞘底层 + 鞘口前唇裁切容器（压在剑鞘之上严密封口）+ 冷却纹章 + 出入鞘特效
    figureEl = el('div', 'ts-sh-figure', slotBtn);

    artImg = el('img', 'ts-sh-art', figureEl);
    artImg.src = SHEATH_ART_SRC;
    artImg.alt = '霜剑鞘';
    artImg.draggable = false;

    bladeClip = el('div', 'ts-sh-blade-clip', figureEl);
    bladeImg = el('img', 'ts-sh-blade', bladeClip);
    bladeImg.src = BLADE_ART_SRC;
    bladeImg.alt = '';
    bladeImg.draggable = false;

    // 拔鞘冷却封锁纹章（当回合不可再次入鞘时显现）
    sealSvg = svgEl('svg', 'ts-sh-seal', figureEl);
    sealSvg.setAttribute('viewBox', '0 0 66 168');
    sealSvg.setAttribute('aria-hidden', 'true');
    const bar1 = svgEl('path', 'ts-sh-seal-bar', sealSvg);
    bar1.setAttribute('d', 'M11 38 L55 74');
    const bar2 = svgEl('path', 'ts-sh-seal-bar', sealSvg);
    bar2.setAttribute('d', 'M55 38 L11 74');
    const sealRing = svgEl('circle', 'ts-sh-seal-ring', sealSvg);
    sealRing.setAttribute('cx', '33'); sealRing.setAttribute('cy', '56'); sealRing.setAttribute('r', '12');
    const sealCore = svgEl('polygon', 'ts-sh-seal-core', sealSvg);
    sealCore.setAttribute('points', '33,47 40,56 33,65 26,56');

    // 一次性入鞘 / 拔鞘 VFX 层
    fxWrap = el('div', 'ts-sh-fx', figureEl);
    fxClip = el('div', 'ts-sh-fx-clip', fxWrap);
    fxBlade = el('img', 'ts-sh-fx-blade', fxClip);
    fxBlade.src = BLADE_ART_SRC;
    fxBlade.alt = '';
    fxBlade.draggable = false;
    const fxSvg = svgEl('svg', 'ts-sh-fx-svg', fxWrap);
    fxSvg.setAttribute('viewBox', '-24 -24 114 176');
    fxRing = svgEl('circle', 'ts-sh-fx-ring', fxSvg);
    fxRing.setAttribute('cx', '33'); fxRing.setAttribute('cy', '55'); fxRing.setAttribute('r', '18');
    fxSlash = svgEl('path', 'ts-sh-fx-slash', fxSvg);
    fxSlash.setAttribute('d', 'M10 68 Q33 34 56 6');
    fxShards = svgEl('g', 'ts-sh-fx-shards', fxSvg);
    for (const [x, y, rot] of [[14, 46, -32], [52, 46, 32], [8, 62, -65], [58, 62, 65], [22, 34, -14], [44, 34, 14]]) {
      const sh = svgEl('polygon', 'ts-sh-fx-shard', fxShards);
      sh.setAttribute('points', '0,-7 3.5,0 0,7 -3.5,0');
      sh.setAttribute('transform', `translate(${x},${y}) rotate(${rot})`);
    }

    // 右侧集成状态翼牌（64..128）：鞘霜晶格 / 剑名 / 费与冻伤，零遮挡剑鞘本体
    wingEl = el('div', 'ts-sh-wing', slotBtn);
    pipsEl = el('div', 'ts-sh-pips', wingEl);
    pipsEl.setAttribute('data-ts', 'sheathPips');
    pipEls = [0, 1].map(() => el('i', 'ts-sh-pip', pipsEl));
    pipsNumEl = el('span', 'ts-sh-pips-n', pipsEl, '0/2');
    nameEl = el('div', 'ts-sh-name', wingEl, '空鞘');
    metaEl = el('div', 'ts-sh-meta', wingEl);

    dropHintEl = el('div', 'ts-sh-drop-hint', slotBtn, '拖入剑鞘');
    dropHintEl.style.display = 'none';

    slotBtn.addEventListener('pointerdown', onSlotDown);
    slotBtn.addEventListener('click', onSlotClick);
    slotBtn.addEventListener('mouseenter', () => { hovering = true; if (!popOpen && !(dragOut && dragOut.active)) showTip(); });
    slotBtn.addEventListener('mouseleave', () => { hovering = false; hideTip(); });

    // 点击查看温养状态浮卡（挂到 c.dom.ui 最上层避免被扇形手牌遮挡）
    pop = el('div', 'ts-sh-pop', c.dom.ui);
    pop.setAttribute('data-ts', 'sheathStatusPop');
    pop.style.display = 'none';
    pop.style.left = HUD.switch.x + 'px';
    pop.style.bottom = Math.max(24, H - HUD.switch.y + 12) + 'px';
    popBody = el('div', 'ts-sh-pop-body', pop);
    pop.addEventListener('click', (e) => e.stopPropagation());

    picker = el('div', 'ts-sh-pick', c.dom.ui);
    picker.setAttribute('data-ts', 'sheathPicker');
    picker.style.display = 'none';
    catcher = el('div', 'ts-sh-catch', picker);
    catcher.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); closePicker(); });
    catcher.addEventListener('click', (e) => { e.stopPropagation(); closePicker(); });
    chips = el('div', 'ts-sh-chips', picker);
    chips.addEventListener('click', onChipClick);
    tray = el('div', 'ts-sh-tray', picker);
    tray.style.display = 'none';
    bar = el('div', 'ts-sh-bar', picker);
    barT = el('span', 'ts-sh-bar-t', bar);
    const cx = el('button', 'ts-sh-x', bar, '取消');
    cx.type = 'button';
    cx.setAttribute('data-ts', 'sheathCancel');
    cx.addEventListener('click', (e) => { e.stopPropagation(); closePicker(); });

    sayEl = el('div', 'ts-sh-say', c.dom.ui);
    sayEl.setAttribute('data-ts', 'sheathSay');
    sayEl.style.display = 'none';

    c.on(UI.HOTKEY, (p) => {
      if (!p || p.key !== 'cancel') return;
      if (pickMode) closePicker();
      if (popOpen) closePop();
      if (dragOut) cancelDragOut();
    });
    c.on(UI.DENY, (p) => {
      if (p && p.cmd && (p.cmd.type === CMD.SHEATH || p.cmd.type === CMD.UNSHEATH)) tell(sayOf(p.reason));
    });
    c.on('sheath:drag', (p) => {
      dragDrop = { active: !!(p && p.active), can: !!(p && p.can), over: !!(p && p.over) };
      if (dragDrop.active && popOpen) closePop();
      syncDropVisual();
    });
  }

  function syncDropVisual() {
    if (!slotBtn || !dropHintEl) return;
    const active = dragDrop.active && dragDrop.can;
    if (active) slotBtn.setAttribute('data-drop', '1');
    else slotBtn.removeAttribute('data-drop');
    if (active && dragDrop.over) slotBtn.setAttribute('data-drop-over', '1');
    else slotBtn.removeAttribute('data-drop-over');
    dropHintEl.style.display = active ? '' : 'none';
    if (active) dropHintEl.textContent = dragDrop.over ? '松手入鞘' : '拖入剑鞘';
    stats.writes++;
  }

  function rinPidOf(S) {
    return S && S.rules && S.rules.rinPid ? S.rules.rinPid : null;
  }

  function hideTip() {
    const tip = ctx && ctx.services && ctx.services.tip;
    if (tip) tip.hide();
  }

  function showTip() {
    const vm = ctx && ctx.vm(), S = vm && vm.state, rinPid = rinPidOf(S);
    const tip = ctx && ctx.services && ctx.services.tip;
    if (!tip || !rinPid || !ctx.rules || typeof ctx.rules.sheathView !== 'function') return;
    const sv = ctx.rules.sheathView(S, rinPid);
    if (!sv) return;
    const chargeDesc = `每轮至多 1 次（共用）：你或搭档的霜铠抵消攻击或搭档引爆你的星痕 +1 鞘霜（未满层不减费，满 ${sv.maxCharge} 层 −1 费）`;
    if (!sv.has || !sv.card) {
      const stateStr = sv.down ? '星魂状态不能使用'
        : sv.used ? '剑鞘冷却中（刚拔鞘或已入鞘）：本回合不可再入鞘，下回合开始恢复'
        : '可将手牌攻击牌直接拖入剑鞘，或点击选牌（0 费，不计出牌）';
      tip.show(HUD.sheath, ['sheath', 'sheathFrost'], {
        title: sv.used && !sv.down ? '霜剑鞘 · 冷却中' : '霜剑鞘 · 空鞘',
        lines: [
          { name: '温养状态', text: stateStr },
          { name: '规则说明', text: chargeDesc },
        ],
      });
    } else {
      const card = sv.card;
      const cutDesc = sv.cost < sv.baseCost ? `原 ${sv.baseCost} 费 → 现 ${sv.cost} 费` : `${sv.cost} 费（尚未减费）`;
      const frostText = sv.extraFrost > 0 ? (card.aoe ? `，拔鞘全体各额外冻伤 +${sv.extraFrost}` : `，拔鞘命中额外冻伤 +${sv.extraFrost}`) : '，非冻伤牌拔鞘不额外附带冻伤';
      const keys = [...new Set(['sheathFrost', ...(card.kw || [])])];
      tip.show(HUD.sheath, keys, {
        title: `${card.name} · 温养 ${sv.charge}/${sv.maxCharge}`,
        lines: [
          { name: '温养状态', text: `鞘霜 ${sv.charge}/${sv.maxCharge} 层 · ${cutDesc}${frostText}` },
          { name: '拔鞘效果', text: card.text },
          { name: '操作提示', text: '按住剑鞘拖向敌人直接释放（拔鞘后本回合冷却）；点击剑鞘查看详卡/选敌' },
        ],
      });
    }
  }

  function onOutsidePop(e) {
    if (!popOpen) return;
    if ((pop && pop.contains(e.target)) || (slotBtn && slotBtn.contains(e.target))) return;
    closePop();
  }
  function closePop() {
    if (!popOpen) return;
    popOpen = false;
    if (win) win.removeEventListener('pointerdown', onOutsidePop, true);
    if (pop) pop.style.display = 'none';
    if (ctx && ctx.services && ctx.services.layers && pop) ctx.services.layers.pop(pop);
    stats.writes++;
  }

  function renderPop(S, vm, rinPid, sv) {
    if (!popBody || !sv) return;
    const isRinLocal = vm.local === rinPid;
    popBody.replaceChildren();
    const head = el('div', 'ts-sh-pop-h', popBody);
    el('strong', '', head, sv.has && sv.card ? `霜剑鞘 · ${sv.card.name}` : sv.cooldown ? '霜剑鞘 · 冷却封鞘中' : '霜剑鞘 · 温养状态');
    const closeBtn = el('button', 'ts-sh-pop-x', head, '×');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closePop(); });

    const pipsBar = el('div', 'ts-sh-pop-pips', popBody);
    el('span', 'lbl', pipsBar, '鞘霜温养');
    const dots = el('span', 'dots', pipsBar);
    for (let i = 0; i < sv.maxCharge; i++) {
      el('i', 'ts-sh-pip' + (i < sv.charge ? ' is-on' : ''), dots);
    }
    el('b', 'val', pipsBar, `${sv.charge} / ${sv.maxCharge} 层`);

    if (sv.has && sv.card) {
      const card = sv.card;
      const statsRow = el('div', 'ts-sh-pop-stats', popBody);
      const costStr = sv.cost < sv.baseCost ? `${sv.cost} 费（原 ${sv.baseCost} 费）` : `${sv.cost} 费`;
      el('span', 'tag' + (sv.cost < sv.baseCost ? ' is-cut' : ''), statsRow, `拔鞘 ${costStr}`);
      el('span', 'tag is-frost', statsRow, `额外冻伤 +${sv.extraFrost}`);
      const fxBox = el('div', 'ts-sh-pop-fx', popBody);
      fxBox.innerHTML = card.text || '';
    } else {
      const stateStr = sv.down ? '星魂状态暂时无法使用霜剑鞘'
        : sv.used ? '刚出鞘或本回合已入鞘：剑鞘冷却中（本回合不可再入鞘），下个己方回合开始自动解封。'
        : '当前为空鞘：可从手牌直接拖入 1 张攻击牌（0 费，不计出牌）。';
      el('div', 'ts-sh-pop-empty', popBody, stateStr);
    }

    el('div', 'ts-sh-pop-rule', popBody, `温养与冷却：剑鞘有牌时回合末 +1 霜铠；每轮至多 1 次（共用）通过你或搭档的霜铠抵消攻击或搭档引爆你的星痕 +1 鞘霜；满 ${sv.maxCharge} 层拔鞘 −1 费（未满层不减费）；仅冻结/冻伤牌拔鞘附带额外冻伤（全体牌固定 +1）；拔鞘后本回合冷却，下回合解锁。`);

    const acts = el('div', 'ts-sh-pop-acts', popBody);
    if (!isRinLocal) {
      el('span', 'ts-sh-pop-note', acts, '当前视角：只读明牌（切至凛可操作）');
    } else if (S.phase !== 'player') {
      el('span', 'ts-sh-pop-note', acts, '敌方回合中');
    } else if (sv.down) {
      el('span', 'ts-sh-pop-note', acts, '星魂状态不可操作');
    } else if (!sv.has) {
      if (!sv.used) {
        const b = el('button', 'ts-sh-pop-btn', acts, '选择手牌入鞘');
        b.type = 'button';
        b.setAttribute('data-ts', 'sheathOpenPick');
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          closePop();
          openSheathPicker(S, rinPid);
        });
      } else {
        el('span', 'ts-sh-pop-note', acts, '冷却中 · 下回合开始可再次入鞘');
      }
    } else {
      if (sv.canUnsheath) {
        const b = el('button', 'ts-sh-pop-btn is-primary', acts, '选目标拔鞘释放（或直接拖向敌人）');
        b.type = 'button';
        b.setAttribute('data-ts', 'sheathOpenTargets');
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          closePop();
          openUnsheathPicker(S, rinPid, sv);
        });
      } else {
        const chk = ctx.rules.canUnsheath(S, rinPid);
        el('span', 'ts-sh-pop-note', acts, sayOf(chk && chk.reason));
      }
    }
    stats.writes++;
  }

  function openPop(S, vm, rinPid, sv) {
    renderPop(S, vm, rinPid, sv);
    popOpen = true;
    pop.style.display = '';
    hideTip();
    if (win) win.addEventListener('pointerdown', onOutsidePop, true);
    if (ctx && ctx.services && ctx.services.layers) ctx.services.layers.push(pop, closePop);
    stats.writes++;
  }

  function tell(text) {
    if (!sayEl) return;
    const r = HUD.sheath;
    sayEl.textContent = text;
    sayEl.style.left = Math.round(r.x) + 'px';
    sayEl.style.top = Math.round(r.y - 42) + 'px';
    sayEl.style.display = '';
    stats.writes++;
    if (sayEl.animate) {
      for (const a of sayEl.getAnimations()) a.cancel();
      const a = sayEl.animate(
        [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
        { duration: 1800 },
      );
      a.finished.then(() => { sayEl.style.display = 'none'; }, () => {});
    }
  }

  function enemyName(S, ref) {
    const e = S.enemies && S.enemies.find((x) => x.id === ref);
    const d = e && ctx.data && ctx.data.ENEMIES ? ctx.data.ENEMIES[e.key] : null;
    return (e && e.name) || (d && d.name) || '敌人';
  }

  function openSheathPicker(S, rinPid) {
    const p = S.players[rinPid], R = ctx.rules;
    const cands = (p.hand || []).filter((inst) => R.canSheath(S, rinPid, inst.uid).ok);
    if (!cands.length) {
      const firstFail = p.hand && p.hand[0] ? R.canSheath(S, rinPid, p.hand[0].uid) : null;
      return tell(firstFail && firstFail.reason ? sayOf(firstFail.reason) : '手牌里没有可收入霜剑鞘的攻击牌');
    }
    pickMode = 'sheath';
    chips.replaceChildren();
    tray.replaceChildren();
    el('div', 'ts-sh-tray-h', tray, '选择 1 张手牌攻击牌收入霜剑鞘（0 费，不计出牌）');
    const list = el('div', 'ts-sh-tray-list', tray);
    for (const inst of cands) {
      const cv = R.cardView(S, rinPid, inst.uid);
      if (!cv) continue;
      const b = el('button', 'ts-sh-cardbtn', list);
      b.type = 'button';
      b.setAttribute('data-ts', 'sheathPickCard');
      b.setAttribute('data-uid', inst.uid);
      el('span', '', b, cv.name);
      el('small', '', b, `${cv.cost} 费 · 攻击`);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const uid = b.getAttribute('data-uid');
        closePicker();
        ctx.dispatch({ type: CMD.SHEATH, pid: rinPid, uid });
      });
    }
    tray.style.display = '';
    barT.textContent = '选择收入霜剑鞘的攻击牌 · Esc / 右键取消';
    picker.style.display = '';
    stats.writes++;
    if (ctx.services && ctx.services.layers) ctx.services.layers.push(picker, closePicker);
    hideTip();
  }

  function openUnsheathPicker(S, rinPid, sv) {
    const R = ctx.rules, tg = R.sheathTargets(S, rinPid), svs = ctx.services || {};
    const check = R.canUnsheath(S, rinPid);
    if (!check.ok) return tell(sayOf(check.reason));
    pickMode = 'unsheath';
    tray.style.display = 'none';
    tray.replaceChildren();
    chips.replaceChildren();

    const refs = tg.kind === 'enemy' ? tg.refs : [null];
    for (const ref of refs) {
      const pv = R.preview(S, { type: CMD.UNSHEATH, pid: rinPid, target: ref });
      let xy = null;
      if (ref) {
        const P = { x: 0, y: 0 };
        if (svs.anchor && svs.anchor(ref, 'head', P)) xy = { x: P.x, y: P.y - 54 };
      } else {
        const alive = (tg.refs || []);
        let sx = 0, sy = 0, n = 0;
        for (const eid of alive) {
          const P = { x: 0, y: 0 };
          if (svs.anchor && svs.anchor(eid, 'head', P)) { sx += P.x; sy = Math.min(sy || P.y, P.y); n++; }
        }
        xy = n ? { x: sx / n, y: sy - 64 } : { x: 1180, y: 360 };
      }
      if (!xy) continue;
      const b = el('button', 'ts-sh-chip', chips);
      b.type = 'button';
      b.setAttribute('data-ts', 'unsheathTarget');
      b.setAttribute('data-ref', ref || 'all');
      b.style.left = Math.round(xy.x) + 'px';
      b.style.top = Math.round(xy.y) + 'px';

      let main = ref ? enemyName(S, ref) : '全体敌人 · 拔鞘';
      let sub = '';
      if (ref && pv && pv[ref]) {
        const d = pv[ref];
        main += ` · ${d.dmg} 伤`;
        if (d.lethal) sub = '击败';
      } else if (!ref) {
        const sumDmg = Object.values(pv || {}).reduce((acc, o) => acc + (o && o.dmg ? o.dmg : 0), 0);
        if (sumDmg) sub = `预计合计 ${sumDmg} 伤`;
      }
      if (sv.extraFrost > 0 && !(ref && pv && pv[ref] && pv[ref].lethal)) {
        sub = (sub ? sub + ' · ' : '') + `冻伤 +${sv.extraFrost}`;
      }
      el('span', 'ts-sh-chip-n', b, main);
      if (sub) el('em', 'ts-sh-chip-sub' + (sub === '击败' ? ' ts-sh-chip-kill' : ''), b, sub);
    }

    barT.textContent = `拔鞘「${sv.card.name}」（${sv.cost} 费${sv.extraFrost ? ` · 冻伤 +${sv.extraFrost}` : ''}）· 点目标出鞘 · Esc 取消`;
    picker.style.display = '';
    stats.writes++;
    if (ctx.services && ctx.services.layers) ctx.services.layers.push(picker, closePicker);
    hideTip();
  }

  function onChipClick(e) {
    const b = e.target.closest('[data-ts="unsheathTarget"]');
    e.stopPropagation();
    if (!b || pickMode !== 'unsheath') return;
    const vm = ctx.vm(), S = vm && vm.state, rinPid = rinPidOf(S);
    if (!rinPid) return closePicker();
    const ref = b.getAttribute('data-ref');
    const target = !ref || ref === 'all' ? null : ref;
    closePicker();
    ctx.dispatch({ type: CMD.UNSHEATH, pid: rinPid, target });
  }

  function closePicker() {
    if (!pickMode && (!picker || picker.style.display === 'none')) return;
    pickMode = null;
    picker.style.display = 'none';
    tray.style.display = 'none';
    tray.replaceChildren();
    chips.replaceChildren();
    stats.writes++;
    if (ctx && ctx.services && ctx.services.layers) ctx.services.layers.pop(picker);
  }

  /* —— 从剑鞘直接拖向敌人拔鞘释放 —— */
  function toDesign(ev) {
    const td = ctx && ctx.services && ctx.services.toDesign;
    return td ? td(ev.clientX, ev.clientY) : { x: ev.clientX, y: ev.clientY };
  }
  function drawAimArrow(x1, y1, on) {
    const x0 = HUD.sheath.x + 33, y0 = HUD.sheath.y + 52;
    const cx = (x0 + x1) / 2, cy = Math.min(y0, y1) - Math.max(48, Math.abs(x1 - x0) * 0.16);
    aimLine.setAttribute('d', `M${r1(x0)},${r1(y0)} Q${r1(cx)},${r1(cy)} ${r1(x1)},${r1(y1)}`);
    const ang = Math.atan2(y1 - cy, x1 - cx), sz = 11, s = 0.45;
    const p1x = x1 - sz * Math.cos(ang - s), p1y = y1 - sz * Math.sin(ang - s);
    const p2x = x1 - sz * Math.cos(ang + s), p2y = y1 - sz * Math.sin(ang + s);
    aimHead.setAttribute('points', `${r1(x1)},${r1(y1)} ${r1(p1x)},${r1(p1y)} ${r1(p2x)},${r1(p2y)}`);
    aimSvg.classList.toggle('is-armed', !!on);
    aimSvg.style.display = '';
  }
  function onSlotDown(e) {
    if (e.button !== 0 || dragOut) return;
    const vm = ctx && ctx.vm(), S = vm && vm.state, rinPid = rinPidOf(S);
    if (!S || !rinPid || vm.local !== rinPid || S.phase !== 'player' || vm.busy) return;
    const sv = ctx.rules.sheathView(S, rinPid);
    if (!sv || !sv.has || !sv.canUnsheath) return;
    if (e.preventDefault) e.preventDefault();
    const p0 = toDesign(e);
    const tg = ctx.rules.sheathTargets(S, rinPid);
    dragOut = { rinPid, sv, tg, x0: p0.x, y0: p0.y, active: false, armed: false, target: null };
    win.addEventListener('pointermove', onDragOutMove, true);
    win.addEventListener('pointerup', onDragOutUp, true);
    win.addEventListener('pointercancel', cancelDragOut, true);
    win.addEventListener('blur', cancelDragOut);
  }
  function onDragOutMove(e) {
    if (!dragOut || !mounted) return;
    if (e.buttons === 0) { onDragOutUp(e); return; }
    const p = toDesign(e), d = dragOut;
    if (!d.active) {
      const dx = p.x - d.x0, dy = p.y - d.y0;
      if (dx * dx + dy * dy < DRAG_START * DRAG_START) return;
      d.active = true;
      suppressClick = true;
      closePop();
      hideTip();
      slotBtn.setAttribute('data-dragging-out', '1');
    }
    const vm = ctx.vm(), S = vm && vm.state, svs = ctx.services || {};
    if (!S || S.phase !== 'player') { cancelDragOut(); return; }

    let target = null, armed = false, endX = p.x, endY = p.y;
    if (d.tg.kind === 'enemy') {
      const hit = svs.hitTest ? svs.hitTest(p.x, p.y) : null;
      if (hit && d.tg.refs.includes(hit)) {
        target = hit;
        armed = true;
        const P = { x: 0, y: 0 };
        if (svs.anchor && svs.anchor(hit, 'chest', P)) { endX = P.x; endY = P.y; }
      }
    } else if (d.tg.kind === 'allEnemies') {
      const inSheath = p.x >= HUD.sheath.x - 10 && p.x <= HUD.sheath.x + HUD.sheath.w + 10 && p.y >= HUD.sheath.y - 10;
      if (!inSheath && p.y < HUD.hand.y) {
        armed = true;
        let sx = 0, sy = 0, n = 0;
        for (const eid of d.tg.refs || []) {
          const P = { x: 0, y: 0 };
          if (svs.anchor && svs.anchor(eid, 'chest', P)) { sx += P.x; sy += P.y; n++; }
        }
        if (n) { endX = sx / n; endY = sy / n; }
      }
    }
    d.target = target;
    d.armed = armed;
    drawAimArrow(endX, endY, armed);

    if (armed) {
      const pv = ctx.rules.preview(S, { type: CMD.UNSHEATH, pid: d.rinPid, target });
      let main = '', sub = '';
      if (target && pv && pv[target]) {
        const info = pv[target];
        main = `${enemyName(S, target)} · 拔鞘 ${info.dmg} 伤`;
        if (info.lethal) sub = '击败';
      } else if (!target) {
        const sumDmg = Object.values(pv || {}).reduce((acc, o) => acc + (o && o.dmg ? o.dmg : 0), 0);
        main = `全体拔鞘 · 合计 ${sumDmg} 伤`;
      }
      if (d.sv.extraFrost > 0 && sub !== '击败') sub = (sub ? sub + ' · ' : '') + `冻伤 +${d.sv.extraFrost}`;
      aimTagMain.textContent = main;
      aimTagSub.textContent = sub;
      aimTagSub.style.display = sub ? '' : 'none';
      aimTag.style.transform = `translate(${r1(endX)}px, ${r1(endY - 56)}px)`;
      aimTag.style.display = '';
    } else {
      aimTag.style.display = 'none';
    }
  }
  function finishDragOutCleanup() {
    if (win) {
      win.removeEventListener('pointermove', onDragOutMove, true);
      win.removeEventListener('pointerup', onDragOutUp, true);
      win.removeEventListener('pointercancel', cancelDragOut, true);
      win.removeEventListener('blur', cancelDragOut);
    }
    if (slotBtn) slotBtn.removeAttribute('data-dragging-out');
    if (aimSvg) aimSvg.style.display = 'none';
    if (aimTag) aimTag.style.display = 'none';
    dragOut = null;
  }
  function onDragOutUp() {
    if (!dragOut) return;
    const d = dragOut;
    finishDragOutCleanup();
    if (!d.active) return;
    setTimeout(() => { suppressClick = false; }, 0);
    if (d.armed) {
      ctx.dispatch({ type: CMD.UNSHEATH, pid: d.rinPid, target: d.target });
    }
  }
  function cancelDragOut() {
    if (!dragOut) return;
    const wasActive = dragOut.active;
    finishDragOutCleanup();
    if (wasActive) setTimeout(() => { suppressClick = false; }, 0);
  }

  function onSlotClick(e) {
    e.stopPropagation();
    if (suppressClick) { suppressClick = false; return; }
    const vm = ctx && ctx.vm(), S = vm && vm.state, rinPid = rinPidOf(S);
    if (!S || !rinPid) return;
    const sv = ctx.rules.sheathView(S, rinPid);
    if (!sv) return;
    if (vm.local === rinPid && S.phase === 'player' && !vm.busy && !sv.down && !sv.has && !sv.used) {
      const prep = vm.prep && vm.prep[rinPid];
      if (prep && prep.uid && ctx.rules.canSheath(S, rinPid, prep.uid).ok) {
        ctx.emit(UI.SELECT, { pid: rinPid, uid: null });
        ctx.dispatch({ type: CMD.SHEATH, pid: rinPid, uid: prep.uid });
        return;
      }
    }
    if (popOpen) closePop();
    else openPop(S, vm, rinPid, sv);
  }

  function syncPipsDom(maxC) {
    if (pipEls.length === maxC) return;
    pipsEl.replaceChildren();
    pipEls = [];
    for (let i = 0; i < maxC; i++) pipEls.push(el('i', 'ts-sh-pip', pipsEl));
    pipsNumEl = el('span', 'ts-sh-pips-n', pipsEl, `0/${maxC}`);
  }

  function update(vm) {
    if (!mounted) return;
    const S = vm && vm.state, rinPid = rinPidOf(S);
    if (!rinPid) {
      if (pickMode) closePicker();
      if (popOpen) closePop();
      if (dragOut) cancelDragOut();
      if (lastSig !== 'off') {
        lastSig = 'off';
        layer.style.display = 'none';
        stats.writes++;
      }
      return;
    }
    const sv = ctx.rules && typeof ctx.rules.sheathView === 'function' ? ctx.rules.sheathView(S, rinPid) : null;
    if (!sv) return;

    const isRinLocal = vm.local === rinPid;
    const prep = isRinLocal && vm.prep ? vm.prep[rinPid] : null;
    const quickReady = !!(isRinLocal && !sv.has && !sv.used && !sv.down && S.phase === 'player' && prep && prep.uid && ctx.rules.canSheath(S, rinPid, prep.uid).ok);
    const prepName = quickReady && prep.id && ctx.data && ctx.data.CARDS && ctx.data.CARDS[prep.id] ? ctx.data.CARDS[prep.id].name : '';

    if (pickMode && (!isRinLocal || S.phase !== 'player' || sv.down || (pickMode === 'sheath' && sv.has) || (pickMode === 'unsheath' && !sv.has))) {
      closePicker();
    }

    const isCooldown = !sv.has && !!sv.cooldown && !sv.down;
    lastCooldown = isCooldown;
    const sig = [
      rinPid, vm.local, S.phase, sv.has ? 1 : 0, sv.used ? 1 : 0, isCooldown ? 1 : 0, sv.down ? 1 : 0,
      sv.charge, sv.maxCharge, sv.cost, sv.baseCost, sv.canUnsheath ? 1 : 0,
      sv.card ? sv.card.id + (sv.card.upgraded ? '+' : '') : '',
      quickReady ? prep.uid : '',
    ].join('|');
    if (sig === lastSig) return;
    lastSig = sig;

    layer.style.display = '';
    slotBtn.setAttribute('data-has', sv.has ? '1' : '0');
    slotBtn.setAttribute('data-can', sv.has && sv.canUnsheath && isRinLocal ? '1' : '0');
    if (sv.has && sv.charge >= (sv.maxCharge || 2)) slotBtn.setAttribute('data-full', '1');
    else slotBtn.removeAttribute('data-full');
    if (isCooldown) slotBtn.setAttribute('data-cooldown', '1');
    else slotBtn.removeAttribute('data-cooldown');
    if (quickReady) slotBtn.setAttribute('data-ready-sheath', '1');
    else slotBtn.removeAttribute('data-ready-sheath');

    const off = !isRinLocal ? null : (sv.down ? 'down' : S.phase !== 'player' ? 'phase' : isCooldown ? 'used' : (sv.has && !sv.canUnsheath) ? 'off' : null);
    if (off) slotBtn.setAttribute('data-off', off);
    else slotBtn.removeAttribute('data-off');

    if (sv.has && sv.card) {
      nameEl.textContent = sv.card.name;
      metaEl.replaceChildren();
      const costSpan = el('span', 'ts-sh-cost' + (sv.cost < sv.baseCost ? ' is-cut' : ''), metaEl, sv.cost + '费');
      if (sv.cost === 'X') costSpan.textContent = 'X费';
      if (sv.extraFrost > 0) el('span', 'ts-sh-frost', metaEl, `冻+${sv.extraFrost}`);
    } else if (quickReady) {
      nameEl.textContent = '入鞘·' + prepName;
      metaEl.replaceChildren();
      el('span', '', metaEl, '点此收入');
    } else if (isCooldown) {
      nameEl.textContent = '冷却中';
      metaEl.replaceChildren();
      el('span', 'ts-sh-cd-txt', metaEl, '下回合解');
    } else {
      nameEl.textContent = sv.down ? '星魂' : '空鞘';
      metaEl.replaceChildren();
      el('span', '', metaEl, !isRinLocal ? '凛明牌' : sv.down ? '暂不可用' : '拖入/点击');
    }

    syncPipsDom(sv.maxCharge || 2);
    for (let i = 0; i < pipEls.length; i++) {
      pipEls[i].className = 'ts-sh-pip' + (i < sv.charge ? ' is-on' : '');
    }
    pipsNumEl.textContent = `${sv.charge}/${sv.maxCharge}`;
    stats.writes++;
    if (hovering && !popOpen && !(dragOut && dragOut.active)) showTip();
    if (popOpen) renderPop(S, vm, rinPid, sv);
  }

  function play(ev, vm) {
    if (!mounted || !ev || !vm) return;
    if (ev.type === 'battleStart') { closePicker(); closePop(); cancelDragOut(); lastSig = ''; lastCooldown = false; return; }
    if (!(vm.speed > 0)) return;
    const k = 1 / (vm.speed || 1);
    if (ev.type === EV.TURN_START && lastCooldown && fxRing && fxRing.animate) {
      trackAnim(fxRing.animate(
        [{ transform: 'scale(0.65)', opacity: 0.85 }, { transform: 'scale(1.45)', opacity: 0 }],
        { duration: 280 * k, easing: 'ease-out' },
      ));
      return;
    }
    if (ev.type === EV_EXTRA.SHEATH) {
      if (fxBlade && fxBlade.animate) {
        trackAnim(fxBlade.animate(
          [
            { transform: 'translateY(-54px) scale(1.04)', opacity: 0 },
            { transform: 'translateY(-36px) scale(1.03)', opacity: 1, offset: 0.22 },
            { transform: 'translateY(0px) scale(1)', opacity: 1, offset: 0.78 },
            { transform: 'translateY(0px) scale(1)', opacity: 0 },
          ],
          { duration: 280 * k, easing: 'cubic-bezier(0.22, 0.8, 0.35, 1)' },
        ));
      }
      if (fxRing && fxRing.animate) {
        trackAnim(fxRing.animate(
          [
            { transform: 'scale(0.35)', opacity: 0, offset: 0 },
            { transform: 'scale(0.55)', opacity: 0.95, offset: 0.35 },
            { transform: 'scale(1.55)', opacity: 0 },
          ],
          { duration: 360 * k, easing: 'ease-out' },
        ));
      }
      if (fxShards && fxShards.animate) {
        trackAnim(fxShards.animate(
          [
            { transform: 'scale(0.45)', opacity: 0, offset: 0 },
            { transform: 'scale(0.6)', opacity: 0.95, offset: 0.35 },
            { transform: 'scale(1.48)', opacity: 0 },
          ],
          { duration: 360 * k, easing: 'ease-out' },
        ));
      }
      if (slotBtn && slotBtn.animate) {
        trackAnim(slotBtn.animate(
          [{ transform: 'translateY(0)' }, { transform: 'translateY(6px) scale(0.97)', offset: 0.5 }, { transform: 'translateY(0)' }],
          { duration: 240 * k, easing: 'ease-out' },
        ));
      }
      return;
    }
    if (ev.type === EV_EXTRA.UNSHEATH) {
      if (fxBlade && fxBlade.animate) {
        trackAnim(fxBlade.animate(
          [
            { transform: 'translateY(0px) scale(1)', opacity: 1 },
            { transform: 'translateY(-40px) scale(1.05)', opacity: 0.96, offset: 0.5 },
            { transform: 'translateY(-64px) scale(1.08)', opacity: 0 },
          ],
          { duration: 300 * k, easing: 'cubic-bezier(0.18, 0.86, 0.32, 1)' },
        ));
      }
      if (fxSlash && fxSlash.animate) {
        trackAnim(fxSlash.animate(
          [
            { strokeDashoffset: 130, opacity: 0 },
            { strokeDashoffset: 36, opacity: 0.98, offset: 0.35 },
            { strokeDashoffset: -110, opacity: 0 },
          ],
          { duration: 300 * k, easing: 'ease-out' },
        ));
      }
      if (fxShards && fxShards.animate) {
        trackAnim(fxShards.animate(
          [
            { transform: 'translateY(0) scale(0.55)', opacity: 0.95 },
            { transform: 'translateY(-18px) scale(1.55)', opacity: 0 },
          ],
          { duration: 300 * k, easing: 'ease-out' },
        ));
      }
      if (slotBtn && slotBtn.animate) {
        trackAnim(slotBtn.animate(
          [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px) scale(1.06)', offset: 0.35 }, { transform: 'translateY(0)' }],
          { duration: 240 * k, easing: 'ease-out' },
        ));
      }
      return;
    }
    if (ev.type === EV_EXTRA.SHEATH_CHARGE && slotBtn && slotBtn.animate) {
      trackAnim(slotBtn.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }],
        { duration: 180 * k, easing: 'ease-out' },
      ));
    }
  }

  function destroy() {
    mounted = false;
    cancelDragOut();
    closePicker();
    closePop();
    hideTip();
    for (const a of activeAnims) a.cancel();
    activeAnims.clear();
    for (const e of [slotBtn, sayEl]) if (e && e.getAnimations) for (const a of e.getAnimations()) a.cancel();
    for (const e of [layer, pop, picker, sayEl]) if (e) e.remove();
  }

  return {
    mount, update, play, destroy, stats,
    test: () => ({ pickMode, popOpen, cooldown: lastCooldown, has: slotBtn ? slotBtn.getAttribute('data-has') === '1' : false }),
  };
}
