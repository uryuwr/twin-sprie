/* 合体技配方：入口条常驻在战场上方，悬停或键盘焦点才在它上方展开，移开就收起。切换招式只切换本机预览，发动仍由星位盘原有按钮走规则指令。 */
export function createRecipeCard(panel) {
  const doc = panel.ownerDocument;
  function node(tag, cls, parent, text) {
    const el = doc.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  const dock = node('div', 'ts-recipe-dock', panel.parentNode || panel);
  dock.setAttribute('data-ts', 'comboRecipeDock');
  const peek = node('button', 'ts-recipe-peek', dock);
  peek.type = 'button';
  peek.setAttribute('data-ts', 'comboRecipePeek');
  peek.setAttribute('aria-expanded', 'false');
  node('b', 'ts-recipe-peek-k', peek, '合体技配方');
  const peekHint = node('span', 'ts-recipe-peek-h', peek, '悬停展开');
  const card = node('section', 'ts-recipe', dock);
  card.setAttribute('data-ts', 'comboRecipe');
  card.setAttribute('aria-label', '合体技配方');
  const tabs = node('div', 'ts-recipe-tabs', card);
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '查看招式配方');
  const body = node('div', 'ts-recipe-body', card);
  const ward = node('span', 'ts-recipe-ward', panel.querySelector('.ts-const-head'));
  let selected, model, board, players, local, lan, signature;
  let buttons = [];
  function syncPeek() {
    const open = dock.hasAttribute('data-open');
    peek.setAttribute('aria-expanded', open ? 'true' : 'false');
    const next = open ? '移开收起' : '悬停展开';
    if (peekHint.textContent !== next) peekHint.textContent = next;
  }
  function openDock() { dock.setAttribute('data-open', ''); syncPeek(); }
  function closeDock() { if (!dock.hasAttribute('data-open')) return; dock.removeAttribute('data-open'); syncPeek(); }
  dock.addEventListener('pointerenter', openDock);
  dock.addEventListener('pointerleave', closeDock);
  dock.addEventListener('focusin', openDock);
  dock.addEventListener('focusout', (e) => { if (!dock.contains(e.relatedTarget)) closeDock(); });
  function onDocPointer(e) { if (!dock.contains(e.target)) closeDock(); }
  doc.addEventListener('pointerdown', onDocPointer);

  function draw() {
    if (!model) return;
    const kinds = model.kinds;
    const current = kinds.find(k => k.now) || kinds[0];
    const goal = kinds.find(k => k.kind === selected) || current;
    for (const [i, btn] of buttons.entries()) {
      const k = kinds[i];
      btn.setAttribute('aria-pressed', String(k === goal));
      const flag = btn.childNodes[1];
      flag.textContent = k === current && !model.used ? (model.unlocked ? '现在会放' : '照现在打') : '';
    }
    body.replaceChildren();
    if (model.used) {
      node('strong', 'ts-recipe-title', body, '本场合体技已发动');
      return;
    }
    const working = !model.unlocked || goal !== current;
    if (working && goal.shape && goal.reachable) {
      const shape = board.shapes.find(s => s.id === goal.shape.id);
      const heading = node('div', 'ts-recipe-heading', body);
      node('strong', 'ts-recipe-title', heading, (goal.when === 'next' ? '下回合' : '下一组') + ' · ' + goal.shape.name);
      node('span', 'ts-recipe-progress', heading, '已亮 ' + goal.progress.lit + ' / ' + goal.progress.need);
      for (const pid of ['p1', 'p2']) {
        const row = node('div', 'ts-recipe-player ts-' + pid, body);
        row.setAttribute('data-pid', pid);
        node('b', 'ts-recipe-who', row, (pid === 'p1' ? '1P ' : '2P ') + players[pid].name);
        const lights = shape ? shape.slots.filter(i => board.slots[i].lit === pid).length : 0;
        if (lights) node('span', 'ts-recipe-lit', row, '已点 ' + lights + ' 颗');
        const canSee = !lan || pid === local || players[pid].revealed;
        for (const item of goal.perPlayer[pid]) {
          const label = item.label === '?' ? '未显形' : item.label;
          const chip = node('span', 'ts-recipe-chip', row, label + ' ×' + item.n);
          if (item.have == null || !canSee) continue;
          const missing = Math.max(0, item.n - item.have);
          node('small', 'ts-recipe-hand', chip, missing ? '缺 ' + missing : '手中够');
        }
        if (!goal.perPlayer[pid].length) node('span', 'ts-recipe-muted', row, '无需补牌');
      }
      if (goal.order) node('div', 'ts-recipe-order', body, goal.order);
      if (shape && board.only != null && !shape.only) {
        node('div', 'ts-recipe-muted', body, '本回合指定其他图形，等待此组开放');
      }
    }
    if (working) {
      const text = goal.hint || (model.more ? '还差 ' + model.more + ' 个连星解锁' : '');
      if (text) node('div', 'ts-recipe-hint', body, text);
    }
    if (model.unlocked && goal !== current && goal.alt) {
      const alt = goal.alt;
      node('div', 'ts-recipe-order', body, players[alt.who].name + '再点 ' + alt.n + ' 颗可改放' + goal.name);
    }
    const fx = node('div', 'ts-recipe-effect', body);
    node('b', 'ts-recipe-damage', fx, goal.name + (goal.dmg != null ? ' · 伤害 ' + goal.dmg : ''));
    for (const line of goal.fx || []) {
      // 全量说明还包括两人角色名与乘区。配方已按实际座位计算，避免沿用关键词里的默认角色名。
      const effect = line.replace(/^合体技（[^）]*）：/, '').replace(/^伤害\s*×\s*[\d.]+[，、]/, '')
        .replace(/。(在首领出最重一招的回合放最值|放完接大伤害的牌|当场最大的一下)。$/, '。');
      if (effect) node('span', 'ts-recipe-result', fx, effect);
    }
  }
  function reset() {
    selected = undefined;
    signature = null;
    model = null;
    closeDock();
    dock.hidden = true;
    ward.hidden = true;
  }
  reset();
  return {
    reset,
    dock,
    destroy() { doc.removeEventListener('pointerdown', onDocPointer); dock.remove(); },
    update(data, v, vm) {
      if (!data?.kinds?.length) { reset(); return; }
      const playerState = vm.state.players;
      const key = JSON.stringify([data, v.only, v.slots.map(s => s.lit), vm.mode, vm.local,
        ...['p1', 'p2'].map(pid => [playerState[pid].name, playerState[pid].revealed])]);
      if (key === signature) return;
      signature = key;
      model = data; board = v; players = playerState; local = vm.local; lan = vm.mode === 'lan';
      dock.hidden = false;
      ward.hidden = !data.tally;
      ward.textContent = '星障 ' + data.ward + '%';
      if (data.kinds.length !== buttons.length || data.kinds.some((k, i) => buttons[i].getAttribute('data-kind') !== (k.kind || 'classic') || buttons[i].firstElementChild.textContent !== k.name)) {
        tabs.replaceChildren();
        buttons = data.kinds.map(k => {
          const b = node('button', 'ts-recipe-tab', tabs);
          b.type = 'button'; b.setAttribute('data-kind', k.kind || 'classic');
          node('b', '', b, k.name);
          node('span', 'ts-recipe-tag', b);
          b.addEventListener('click', () => { selected = k.kind; draw(); });
          return b;
        });
      }
      tabs.hidden = data.used || buttons.length < 2;
      draw();
    },
  };
}
