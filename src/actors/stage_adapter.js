/* 战斗原型适配器（A 运行时岗）：给 createStage({ actorFactory }) 一个与灰盒 Actor 同接口的工厂，画面全在共享画布里。
 * 规格：doc/twin-spire/dev/演员系统_v1.md §5；灰盒接口：src/battle/stage/actor.js（本文件不 import src/battle）。
 *
 * createSkeletalActorFactory(renderer, { heroes: { p1, p2 }, enemies?, fallback, aimOf? }) → actorFactory(o)
 *   o = stage 传的 { doc, ref, kind, pid, key, shape, dims, w, soulLift, ease }（key = core 的敌人 key）。
 *   演员 id：玩家 heroes[o.pid]；敌人先查 enemies[o.key]（表里写 null = 明确没有资产），再退回 enemies[o.shape] || o.shape；
 *   模板没预载 / 渲染器不可用 → fallback(o)（集成岗传 createGreyActor）。
 * DOM：保留透明根 div.ts-stg-actor[data-ts=actor][data-ref][data-kind] > div.ts-stg-a-frame（高亮框、data-pose、data-down、测试选择器不变），
 *   不放 SVG；位置 / 尺寸经 o.w 写入器（值不变不写）。时长：忽略 opts.dur，速度统一走 renderer.setSpeed(vm.speed)。
 * 映射：place → actor.place；setPose idle/ready → setState('idle')、down → 'down'、dead → 'dead'；act lunge → playAction('attack', {dx,dy})
 *   （命中帧兑现；远程原地开火，aim = op.aim（stage 给目标胸口）或估算）；return → 等攻击演完、开始回位（playAction('move')）时兑现
 *   ——回位本身不占节拍，下一个动作会打断它并停在当前位置。若回位已经点过名、打断它的又不是新的前冲
 *   （cast / hit / windup / transform / revive），这次动作演完再从当前位置把没走完的回位补上；新的 lunge 取消旧回位。die / soul 不拉回。
 *   cast / windup / revive 同名（cast 带 fx:'shot' 时远程演员原地开火）；
 *   hit 透传 heavy / blocked；die → death；soul → down；anchors() → { foot, chest, head }；anchorInto(k, out) 零分配。
 * 首领姿态（2026-11-21）：lunge 带 op.move 且 rig 有 attack_<招式> 时播它（苍翼俯冲）；act('transform') 有就播、没有退回 cast；
 *   setMode(name) → actor.react('mode')（苍翼高空），值没变不写。setLevel(v, snap?) → actor.react('level')（千灯灯数 / 衡的秤倾，第二幕 2026-11-21），值没变不写。
 */

const noop = () => {};

/**
 * @param {object} renderer  createActorRenderer 的结果
 * @param {object} opts      AdapterOpts（contracts.js §5）另加 aimOf(ref, op) → {x,y}|null（远程瞄准点；缺省按 lungeOffset 反推目标胸口）
 */
export function createSkeletalActorFactory(renderer, opts = {}) {
  const heroes = opts.heroes || {}, enemies = opts.enemies || {};
  const fallback = typeof opts.fallback === 'function' ? opts.fallback : null;

  return function actorFactory(o) {
    const id = actorIdOf(o, heroes, enemies);
    if (!id || !renderer || renderer.disposed || !renderer.has(id)) {
      if (fallback) return fallback(o);
      throw new Error('[actors] 演员 ' + id + ' 没预载，也没有 fallback');
    }
    const actor = renderer.spawn(id, { ref: o.ref, seed: opts.seed, vseed: o.vseed, vslot: o.vslot, vn: o.vn });   // vseed / vslot / vn：敌人变体的个体微差（stage 给）
    const doc = o.doc, w = o.w, dims = o.dims || {};
    const ranged = renderer.rangeOf(id) === 'ranged';

    const root = doc.createElement('div');
    root.setAttribute('class', 'ts-stg-actor' + (o.pid ? ' ts-' + o.pid : ''));
    root.setAttribute('data-ts', 'actor');
    root.setAttribute('data-ref', o.ref);
    root.setAttribute('data-kind', o.kind);
    root.setAttribute('data-skel', id);
    const frame = doc.createElement('div');
    frame.setAttribute('class', 'ts-stg-a-frame');
    root.appendChild(frame);

    let fig = null, lunged = false, curPose = 'idle', lgen = 0, phase = 1, rate = 1;

    function place(f) {
      fig = f;
      lunged = false;
      const b = f.box;
      w.style(root, 'left', b.x + 'px');
      w.style(root, 'top', b.y + 'px');
      w.style(root, 'width', b.w + 'px');
      w.style(root, 'height', b.h + 'px');
      w.style(root, 'z-index', String(Math.round(f.y)));
      actor.place({ x: f.x, y: f.y, s: f.s || 1, face: f.face || 1, figH: dims.figH });
    }

    function setPose(p) {
      curPose = p;
      w.attr(root, 'data-pose', p);
      w.attr(root, 'data-down', p === 'down' ? '' : null);
      actor.setState(p === 'down' ? 'down' : p === 'dead' ? 'dead' : 'idle');
    }

    function setHighlight(h) { w.attr(root, 'data-hl', h || null); }

    const tmp = { x: 0, y: 0 };
    /** 静止站位下的锚点（不跟动作走）：stage 摆意图牌 / 星痕牌用。 */
    function restInto(k, out) {
      if (!fig || !actor.restAnchor(k, out)) return false;
      // HUD 贴在静态轮廓上方。画动作和特效时仍可直接取骨骼挂点。
      if (k === 'head' && Number.isFinite(actor.restTop)) out.y = Math.min(out.y, actor.restTop);
      return true;
    }
    function anchorInto(k, out) {
      if (!fig) return false;
      if (actor.getAnchor(k, out)) return true;
      if (k !== 'foot' && k !== 'head' && k !== 'chest') return false;
      if (k === 'foot') { out.x = fig.x; out.y = fig.y; } else { const p = k === 'head' ? fig.head : fig.chest; out.x = p.x; out.y = p.y; }
      return true;
    }
    function anchors() {
      if (!fig) return null;
      const r = {};
      for (const k of ['foot', 'chest', 'head']) { anchorInto(k, tmp); r[k] = { x: tmp.x, y: tmp.y }; }
      return r;
    }

    function aimFor(op) {
      if (op.aim && Number.isFinite(op.aim.x) && Number.isFinite(op.aim.y)) return op.aim;
      const a = opts.aimOf ? opts.aimOf(o.ref, op) : null;
      if (a) return a;
      if (!fig) return null;
      const dx = +op.dx || 0, dy = +op.dy || 0, dir = Math.sign(dx) || fig.face || 1;
      return { x: fig.x + dx + dir * 135, y: fig.y + dy - 105 };   // lungeOffset 的 50 + 中型半宽 85；胸口约 105
    }

    /** 首领阶段（core 的 e.phase）：阶段二 = 暖色辉光（着色）+ 动作加速 1.25×。stage 每次 update 调，值没变不写。 */
    function setPhase(n) {
      n = n >= 2 ? 2 : 1;
      if (n === phase) return;
      phase = n;
      rate = n === 2 ? 1.25 : 1;
      if (n === 2) actor.setTint(1, 0.84, 0.52, 0.2); else actor.setTint(0, 0, 0, 0);
    }

    /** 持续姿态（core 状态驱动，例 苍翼 e.high → 'high'）：值没变不写；rig 没写这个姿态时动作模块自己忽略。 */
    let mode = null;
    function setMode(m) {
      m = m || null;
      if (m === mode) return;
      mode = m;
      actor.react('mode', { name: m });
    }

    /** 连续量（core 状态驱动，例 千灯灯数、衡的秤倾；第二幕技术美术 2026-11-21）：值没变不写；rig 没写 idle.p.levels 时动作模块自己忽略。 */
    let level = 0;
    function setLevel(v, snap) {
      v = Number.isFinite(+v) ? +v : 0;
      if (v === level && !snap) return;
      level = v;
      root.setAttribute('data-level', String(v));   // 测试 / 调试读数（值变了才写）
      actor.react('level', { v, snap: !!snap });
    }

    /** 回位已点名、人还在前面：等眼前的动作演完再走回去。不占节拍。
     *  新的前冲（lgen 变了）、已经到家、倒地 / 死亡，都不再拉。眼前若已经在演别的动作，等那次演完再试。 */
    function resumeHome() {
      const g = lgen;
      actor.whenIdle().then(() => {
        if (g !== lgen || !actor.lunged) return;
        if (actor.state === 'dead' || actor.state === 'down') return;
        if (actor.action) { resumeHome(); return; }
        actor.playAction('move', { rate });
      });
    }

    /** 只有「已经要求回位、身体却还没回去」才补约。出手过程中（标志仍为 true）停在前面，等 cardMove。 */
    function armResume() {
      if (lunged || !actor.lunged) return;
      resumeHome();
    }

    function act(name, op) {
      op = op || {};
      switch (name) {
        case 'lunge': {
          lgen++;
          // 按招式选动作：rig 里有 attack_<招式>（例 苍翼 attack_dive 俯冲）就播它，否则通用 attack
          const an = op.move && actor.hasAction && actor.hasAction('attack_' + op.move) ? 'attack_' + op.move : 'attack';
          if (ranged) return actor.playAction(an, { aim: aimFor(op), rate }).then(noop);
          lunged = true;
          return actor.playAction(an, { dx: +op.dx || 0, dy: +op.dy || 0, rate }).then(noop);
        }
        case 'return': {
          if (!lunged) return Promise.resolve();
          lunged = false;
          const g = lgen;
          // 只等攻击收势演完；回位（move）不占节拍。期间又出了一次手（lgen 变了）就不再回位，由那次出手自己的 return 负责
          return actor.whenIdle().then(() => {
            if (g !== lgen || !actor.lunged) return;
            if (actor.state === 'dead' || actor.state === 'down') return;
            if (actor.action) { resumeHome(); return; }
            actor.playAction('move', { rate });
          });
        }
        case 'cast': {
          const p = ranged && op.fx === 'shot'
            ? actor.playAction('attack', { aim: aimFor(op), rate })
            : actor.playAction('cast', { rate });
          armResume();
          return p.then(noop);
        }
        case 'windup': {
          const p = actor.playAction('windup', { rate });
          armResume();
          return p.then(noop);
        }
        // 变身（首领阶段二换造型后补播一次）：rig 有 transform 就播（孢冠伞盖展开），没有退回 cast
        case 'transform': {
          const p = actor.playAction(actor.hasAction && actor.hasAction('transform') ? 'transform' : 'cast', { rate });
          armResume();
          return p.then(noop);
        }
        case 'hit': {
          const p = actor.playAction('hit', { heavy: !!op.heavy, blocked: !!op.blocked });
          armResume();
          return p.then(noop);
        }
        case 'die': return actor.playAction('death').then(noop);
        case 'soul': return actor.playAction('down').then(noop);
        case 'revive': {
          const p = actor.playAction('revive').then(noop);
          armResume();
          return p;
        }
        default: return Promise.resolve();
      }
    }

    /** 灰盒的任务书口径别名：'idle' | 'attack'（前冲 → 回位）| 'hit' | 'soul'。 */
    function playAction(name, op) {
      op = op || {};
      if (name === 'idle') { setPose('idle'); return Promise.resolve(); }
      if (name === 'attack') return act('lunge', op).then(() => act('return', op));
      if (name === 'soul') { const p = act('soul', op); setPose('down'); return p; }
      return act(name, op);
    }

    function destroy() {
      actor.destroy();
      root.remove();
    }

    return {
      el: root,
      ref: o.ref,
      skel: true,
      actor,
      get lunged() { return lunged; },
      get pose() { return curPose; },
      place, setPose, setHighlight, anchors, anchorInto, restInto, setPhase, setMode, setLevel, act, playAction, destroy,
      /** 生动性反应（统一渲染 v1）：'aim' {on, x, y} 备战前倾 / 'glance' {x, y} 看一眼点头 / 'vitals' {low} 呼吸变重。值没变不重画。 */
      react: (kind, op) => actor.react(kind, op),
      /** 远程演员（火枪少女）：出手时枪口点光挂在 muzzle 锚点。 */
      ranged,
    };
  };
}

/** stage 传来的单位 → 演员 id（没有资产返回 null）。o.actorId 显式给了就用它；玩家按席位查 heroes；敌人：先按 core 的敌人 key 查表（值为 null = 明确没有资产），再按灰盒形状键。 */
export function actorIdOf(o, heroes, enemies) {
  if (!o) return null;
  if (o.actorId !== undefined) return o.actorId || null;   // stage 按角色指定（null = 明确没有资产）
  if (o.kind === 'player') return (heroes && heroes[o.pid]) || null;
  const E = enemies || {};
  if (o.key != null && Object.prototype.hasOwnProperty.call(E, o.key)) return E[o.key];
  return E[o.shape] || o.shape || null;
}
