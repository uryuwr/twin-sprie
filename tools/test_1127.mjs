// 11.27 反馈与新增需求专项回归测试（纯 Node）
// 覆盖：#1 菲尔 G2 回调与迎击回合清零、#2 星盘同环去重、#3 首领跳过升级 + 精英/首领单张刷新互斥、
//       #4 凛凝锋优化与上限显示、#5 星匣遗物池可用性保底与角色专属拦截、#6 映月重做、
//       #7 功能重复遗物重做、#8 局域网并行跳过升级、#9 回血药丢弃/替换/放弃喝药选择、
//       方案 B 精英降血提压与召唤物 AOE 考点。
import * as core from '../src/core/index.js';
import { intentHit } from '../src/core/engine.js';
import * as flow from '../src/run/flow.js';
import * as SH from '../src/run/shop.js';
import { rngOf } from '../src/run/rng.js';
import { genMap } from '../src/run/map.js';
import { rollRelics } from '../src/run/rules_local.js';
import { applyRunCmd, viewOf, laneOf, aheadOf } from '../src/run/commands.js';
import { actOf, mapOpts } from '../src/run/acts.js';
import { SCREENS } from '../src/run/ui/screens/index.js';
import { overlayAct, renderOverlay } from '../src/run/ui/overlays.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };

let pass = 0, fail = 0;
const ok = (c, msg, extra) => {
  if (c) { pass++; return; }
  fail++;
  console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + String(JSON.stringify(extra)).slice(0, 300) : ''));
};
const fx = { toast() {}, gain() {} };
const endBoth = (S) => {
  const ev = [];
  for (const pid of ['p1', 'p2']) ev.push(...core.apply(S, { type: 'endTurn', pid }).events);
  return ev;
};
const playCard = (S, pid, id, target = null, up = false) => {
  const p = S.players[pid];
  const uid = 'c' + S.nextUid++;
  p.hand.push({ uid, id, ...(up ? { up: 1 } : {}) });
  p.energy = 10;
  return core.apply(S, { type: core.CARDS[id].trap ? 'setTrap' : 'playCard', pid, uid, ...(core.CARDS[id].trap ? { owner: target } : { target }) });
};

// 1. 星盘同环去重（200 张第一/二/三幕地图）
{
  let bad = 0;
  for (let act = 1; act <= 3; act++) {
    for (let s = 1; s <= 70; s++) {
      const m = genMap(rngOf({ seed: act * 1000 + s, rs: {} }), mapOpts(act));
      const fixed = actOf(act).fixed;
      for (let c = 1; c <= m.cols; c++) {
        if (fixed[c]) continue;
        const ks = m.nodes.filter((k) => +k.split(',')[0] === c);
        if (ks.length < 3) continue;
        const cnt = {};
        for (const k of ks) cnt[m.type[k]] = (cnt[m.type[k]] || 0) + 1;
        if (Math.max(...Object.values(cnt)) >= 3) bad++;
        if (ks.length >= 4 && Object.keys(cnt).length < 3) bad++;
      }
    }
  }
  ok(bad === 0, '#2 星盘同环去重：210 张 1–3 幕地图零违规（无 3 连同类、≥4 槽环至少 3 种类型）', bad);
}

// 2. 星匣遗物可用性保底 + 角色专属禁用（含凛新增 2 件专属遗物）
{
  const rinRelics = Object.values(core.RELICS).filter((r) => r.char === 'rin' && r.source === 'pool');
  ok(rinRelics.length >= 4 && core.RELICS.rimeEdge && core.RELICS.frostMantle, '#5 凛星匣池专属遗物补齐至 ≥4 件（含霜锋刃/霜寒披肩）', rinRelics.map((r) => r.id));
  let lockout = 0, dupChar = 0;
  for (const chars of [{ p1: 'rin', p2: 'gunner' }, { p1: 'lutia', p2: 'gunner' }, { p1: 'lutia', p2: 'rin' }]) {
    for (let s = 1; s <= 100; s++) {
      const run = flow.newRun(s, chars, 'single');
      run.act = (s % 3) + 1;
      const items = rollRelics(run, rngOf(run), 3, [50, 35, 15], 0, []);
      const p1Usable = items.some((id) => { const r = core.RELICS[id]; return !r.char || r.shared || r.char === chars.p1; });
      const p2Usable = items.some((id) => { const r = core.RELICS[id]; return !r.char || r.shared || r.char === chars.p2; });
      if (!p1Usable || !p2Usable) lockout++;
      for (const ch of [chars.p1, chars.p2]) {
        if (items.filter((id) => core.RELICS[id].char === ch && !core.RELICS[id].shared).length > 1) dupChar++;
      }
    }
  }
  ok(lockout === 0 && dupChar === 0, '#5 300 次星匣抽取：双方可用性锁死 0 次、同角色专属重复 0 次', { lockout, dupChar });

  // boxGive 与商店 buyWhy 拦截跨角色专属遗物
  const run = flow.newRun(11, { p1: 'rin', p2: 'gunner' }, 'single');
  run.step = { t: 'box', items: [{ id: 'spareMag' }, { id: 'rimeEdge' }, { id: 'floatAmulet' }], own: { p1: null, p2: null } };
  ok(!applyRunCmd(run, { t: 'boxGive', pid: 'p1', who: 'p1', i: 0 }, fx).ok, '#5 星匣拒绝把菲尔专属「备用弹匣」给凛');
  ok(applyRunCmd(run, { t: 'boxGive', pid: 'p2', who: 'p2', i: 0 }, fx).ok, '#5 星匣允许菲尔拿「备用弹匣」');
  ok(!applyRunCmd(run, { t: 'boxGive', pid: 'p2', who: 'p2', i: 1 }, fx).ok, '#5 星匣拒绝把凛专属「霜锋刃」给菲尔');
  const boxHtml = SCREENS.box.render({ run, ov: null });
  ok(boxHtml.includes('仅菲尔可用') && boxHtml.includes('仅凛可用'), '#5 星匣界面禁用跨角色专属遗物按钮');
  run.P.p1.gold = 999; run.P.p2.gold = 999;
  const sh = { cr: [{ id: 'spareMag', price: 150, sold: false }], cc: [], shelf: { p1: [], p2: [] }, it: { p1: [], p2: [] }, gave: { p1: false, p2: false } };
  ok(SH.buyWhy(run, sh, 'cr', 0, 'p1', 'p1').includes('仅菲尔可用'), '#5 商店拒绝凛购买菲尔专属遗物');
  ok(SH.buyWhy(run, sh, 'cr', 0, 'p2', 'p2') === '', '#5 商店允许菲尔购买自己专属遗物');
}

// 3. 精英 & 首领跳过升级 + 刷新单张互斥 + 局域网并行跳过升级
{
  const run = flow.newRun(22, { p1: 'rin', p2: 'gunner' }, 'net');
  run.steps = [];
  run.step = { t: 'battle', kind: 'boss', enc: 'B1', bonus: 0 };
  flow.battleWon(run, { won: true, hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, fx);
  const rw = run.step;
  ok(rw && rw.t === 'reward' && rw.skipUp === true && rw.reroll === true && rw.rollKind === 'boss', '#3/额外1 首领奖励同时开启跳过锻星与刷新单张', rw);

  // p1 刷新第 0 张卡 → 卡面更换、已刷新标记为 true、跳过锻星变为普通跳过且不能再刷
  const old0 = rw.cols.p1.opts[0].id;
  const r1 = applyRunCmd(run, { t: 'rreroll', pid: 'p1', who: 'p1', i: 0 }, fx);
  ok(r1.ok && rw.cols.p1.rerolled === true && rw.cols.p1.opts[0].id !== old0, '额外1 刷新单张牌生效且不重复原卡', [old0, rw.cols.p1.opts[0].id]);
  ok(!applyRunCmd(run, { t: 'rreroll', pid: 'p1', who: 'p1', i: 1 }, fx).ok, '额外1 每人每场精英/首领限刷新 1 次');

  // p2 不刷新、点跳过锻星 → 点跳过后不可刷新；两人都跳过后，只有未刷新的 p2 进升级车道
  ok(applyRunCmd(run, { t: 'rskip', pid: 'p2', who: 'p2' }, fx).ok, '额外1 p2 选择跳过锻星');
  ok(!applyRunCmd(run, { t: 'rreroll', pid: 'p2', who: 'p2', i: 0 }, fx).ok, '额外1 已选跳过锻星时拒绝刷新（互斥）');
  ok(applyRunCmd(run, { t: 'rskip', pid: 'p1', who: 'p1' }, fx).ok, '额外1 p1 刷新后可普通跳过');
  applyRunCmd(run, { t: 'rnext', pid: 'p2' }, fx);
  ok(!aheadOf(run, 'p2'), '#8 选了跳过锻星的人不提前跳地图');
  applyRunCmd(run, { t: 'rnext', pid: 'p1' }, fx);
  ok(laneOf(run, 'p2').length === 1 && laneOf(run, 'p2')[0].mode === 'upgrade' && laneOf(run, 'p1').length === 0, '额外1 互斥生效：未刷新的 p2 获得锻星升级，已刷新的 p1 不获得锻星升级', { l1: laneOf(run, 'p1').length, l2: laneOf(run, 'p2').length });

  // 局域网两人都跳过锻星 → 同时进入各自车道并行挑牌
  const run2 = flow.newRun(23, { p1: 'lutia', p2: 'gunner' }, 'net');
  run2.steps = [];
  run2.step = { t: 'battle', kind: 'elite', enc: 'L2', bonus: 0 };
  flow.battleWon(run2, { won: true, hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, fx);
  // 精英战先出星匣，过掉星匣到奖励
  if (run2.step.t === 'box') flow.nextStep(run2);
  ok(run2.step.t === 'reward' && run2.step.skipUp === true, '#8 精英奖励开启跳过升级');
  applyRunCmd(run2, { t: 'rskip', pid: 'p1', who: 'p1' }, fx);
  applyRunCmd(run2, { t: 'rskip', pid: 'p2', who: 'p2' }, fx);
  applyRunCmd(run2, { t: 'rnext', pid: 'p1' }, fx);
  applyRunCmd(run2, { t: 'rnext', pid: 'p2' }, fx);
  ok(viewOf(run2, 'p1')?.t === 'pick' && viewOf(run2, 'p1')?.pid === 'p1' && viewOf(run2, 'p2')?.t === 'pick' && viewOf(run2, 'p2')?.pid === 'p2', '#8 局域网两人同时跳过升级时，各进各的车道并行挑牌', [viewOf(run2, 'p1'), viewOf(run2, 'p2')]);
}

// 4. 回血星露丢弃/替换/放弃触发喝药选择（指令 + 覆盖层 UI）
{
  const run = flow.newRun(33, { p1: 'rin', p2: 'gunner' }, 'single');
  run.step = null; run.steps = [];
  run.P.p1.hp = 40; run.P.p2.hp = 40;
  run.P.p1.items = ['lightDew', 'stoneDew'];
  // 丢弃回光星露时顺手给搭档喝（+50% = +18）
  const r = applyRunCmd(run, { t: 'itemDrop', pid: 'p1', who: 'p1', slot: 0, drinkTarget: 'p2' }, fx);
  ok(r.ok && run.P.p1.items[0] === null && run.P.p2.hp === 58, '#9 丢弃回光星露并选择给搭档喝：搭档回复 18 且瓶位清空', [run.P.p1.items, run.P.p2.hp]);
  // 覆盖层拦截测试：点击丢弃回光星露时弹出 healDrop 选择弹窗
  run.P.p1.items = ['lightDew', 'stoneDew'];
  const A = { run, ov: { t: 'bag', who: 'p1' }, renders: 0, ovRenders: 0, cmd(c) { return applyRunCmd(run, c, fx); }, render() { A.renders++; }, renderOv() { A.ovRenders++; }, toast() {} };
  overlayAct(A, 'itemDrop', 'p1:0');
  ok(A.ov && A.ov.t === 'healDrop' && A.ov.mode === 'drop', '#9 界面丢弃回光星露自动弹出喝药选择弹窗', A.ov);
  const modalHtml = renderOverlay(A);
  ok(modalHtml.includes('给凛喝') && modalHtml.includes('投给菲尔喝') && modalHtml.includes('不喝，直接丢弃'), '#9 喝药选择弹窗包含自己喝 / 投给搭档(+50%) / 直接丢弃三个选项');
  overlayAct(A, 'healDropGo', 'p1');
  ok(run.P.p1.hp === 52 && run.P.p1.items[0] === null, '#9 点击给凛喝后回复 12 并清空瓶位', [run.P.p1.hp, run.P.p1.items]);
}

// 5. 凛「凝锋」优化 + HUD 显示当前凝锋上限 + 「映月」重做 + 新专属遗物
{
  const cfg = core.battleConfig({ enc: 'E1', seed: 9, chars: { p1: 'rin', p2: 'gunner' }, relics: { p1: ['sealRing', 'rimeEdge', 'frostMantle'], p2: ['tracerWheel'] } });
  const S = core.createBattle(cfg).state;
  const p = S.players.p1, e = S.enemies[0];
  e.hp = e.maxHp = 200; e.block = 0; p.edge = 0;
  playCard(S, 'p1', 'coldEdge', e.id, false);
  ok(p.edge === 1, '#4 寒锋基础提供 1 层凝锋', p.edge);
  playCard(S, 'p1', 'coldEdge', e.id, true);
  ok(p.edge === 3, '#4 寒锋+ 提供 2 层凝锋', p.edge);
  const chip = core.selectors.statusList(S, 'p1').find((x) => x.key === 'edge');
  ok(chip && chip.show === '3/6' && chip.lines[0].text.includes('当前 3 / 上限 6'), '#4 HUD 凝锋状态标显示 当前/上限 (3/6)', chip);
  p.bc.edgeCap = 2;
  const chip2 = core.selectors.statusList(S, 'p1').find((x) => x.key === 'edge');
  ok(chip2 && chip2.show === '3/8', '#4 凝锋上限提高后 HUD 实时显示 3/8', chip2);
  // 映月重做：+2 凝锋，本回合下一张重斩不消耗凝锋
  playCard(S, 'p1', 'moonReservoir', null, false);
  ok(p.edge === 5 && p.tc.nextHeavyFree === 1, '#6 映月：获得 2 层凝锋并激活下张重斩免耗', [p.edge, p.tc.nextHeavyFree]);
  const hp0 = e.hp;
  playCard(S, 'p1', 'cleaveMountain', e.id, false);
  ok(hp0 - e.hp >= 12 + 5 * 2 && p.edge === 5 && !p.tc.nextHeavyFree, '#6 映月后打劈山：吃满 5 层凝锋加成且保留全部 5 层凝锋', [hp0 - e.hp, p.edge]);
  // 凛冽剑铭：碎冰每层额外 +2 且获得 1 层凝锋
  e.frost = 3; const hp1 = e.hp; const ed0 = p.edge;
  playCard(S, 'p1', 'shatter', e.id, false);
  ok(p.edge === Math.min(8, ed0 + 1) && hp1 - e.hp >= core.CARDS.shatter.dmg + 3 * (core.CARDS.shatter.shatter + 2), '#5 凛冽剑铭：碎冰每层 +2 伤害并获 1 凝锋', [hp1 - e.hp, p.edge]);
  // 霜寒披肩：敌方回合霜铠抵消反击 4 伤害
  p.armor = 4; e.hp = 100; const hp2 = e.hp;
  e.intentId = 'zap'; e.tgt = 'p1';
  endBoth(S);
  ok(hp2 - e.hp >= 4, '#5 霜寒披肩：霜铠抵消敌方攻击时反震 4 点伤害', hp2 - e.hp);
}

// 6. 重做遗物（双生星位 / 师傅的星规 / 索伦的发条钥匙 / 双子星画 / 冻原星图）
{
  // 双生星位：回手后下回合免费盖 1 张伏星（不再与风铃重复 freeTraps）
  ok(!core.RELICS.twinSlots.freeTraps && core.RELICS.twinSlots.trapReturnFree === true, '#7 双生星位去除重复 freeTraps，改回手赠下回合免费伏星');
  const S = core.createBattle({ seed: 1, enc: 'E1', decks: core.STARTER_DECK, relics: { p1: ['twinSlots', 'masterRule'], p2: [], shared: ['sorenKey', 'twinPicture'] } }).state;
  const p1 = S.players.p1, p2 = S.players.p2, e = S.enemies[0];
  // 师傅的星规：前 2 次引爆让搭档抽 1 张
  e.marks.p2 = 2; const h20 = p2.hand.length;
  playCard(S, 'p1', 'pinShot', e.id, false);
  ok(p2.hand.length === h20 + 1, '#7 师傅的星规：引爆让搭档抽 1 张', [h20, p2.hand.length]);
  // 双子星画：每回合首次连携攻击第一段 +4
  p1.attacks = 1; e.hp = 100; e.block = 0; const hp0 = e.hp;
  playCard(S, 'p2', 'strike', e.id, false);
  ok(hp0 - e.hp === core.CARDS.strike.dmg + 4, '#7 双子星画：连携首击第一段 +4', hp0 - e.hp);
  // 索伦的发条钥匙：第 2 回合开始两人各 +1 能量
  endBoth(S);
  ok(S.turn === 2 && p1.energy === p1.maxEnergy + 1 && p2.energy === p2.maxEnergy + 1, '#7 索伦的发条钥匙：第 2 回合开始两人各 +1 能量', [S.turn, p1.energy, p2.energy]);
}

// 7. 方案 B 精英重构：浮岩主动攻击 + 碎岩反震；渊幕光雨不被 3 层冻伤归零 + 光点反震；检定失败加力量
{
  const S = core.createBattle({ seed: 1, enc: 'L2', decks: core.STARTER_DECK }).state;
  const beh = S.enemies.find((x) => x.key === 'behemoth');
  const rock = S.enemies.find((x) => x.key === 'rock');
  ok(rock && rock.intent && rock.intent.dmg === 3, '方案B 浮岩主动攻击（3 伤）', rock && rock.intent);
  const bHp0 = beh.hp;
  playCard(S, 'p1', 'strike', rock.id, false);
  playCard(S, 'p1', 'strike', rock.id, false);
  playCard(S, 'p1', 'strike', rock.id, false);
  ok(!rock.alive && beh.hp === bHp0 - 8, '方案B 击碎浮岩反震浮岩巨兽 8 伤害', [rock.alive, bHp0 - beh.hp]);

  const S3 = core.createBattle({ seed: 1, enc: 'LB3', decks: core.STARTER_DECK }).state;
  const veil = S3.enemies.find((x) => x.key === 'abyssVeil');
  const motes = S3.enemies.filter((x) => x.key === 'veilMote');
  ok(motes.length === 4 && motes.every((m) => m.intent && m.intent.dmg === 3), '方案B 渊幕 4 光点每回合主动射出 3 伤光矢');
  veil.intentId = 'rain'; veil.frost = 3;
  const rainHit = intentHit(S3, veil, core.ENEMIES.abyssVeil.moves.rain);
  ok(rainHit === 20 - 3, '方案B 渊幕光雨改为单段 8+3×光点数(20)，3 层冻伤后仍打 17 不被归零', rainHit);

  // 检定失败加力量（sentinel cannon 没打断）
  const S1 = core.createBattle({ seed: 1, enc: 'L1', decks: core.STARTER_DECK }).state;
  const sen = S1.enemies.find((x) => x.key === 'sentinel');
  sen.intentId = 'cannon'; sen.lock = 'p1'; sen.str = 0;
  endBoth(S1);
  ok(sen.rage === 1 && sen.str === 1, '方案B 失控哨兵核心光炮检定失败：狂暴 +1 且永久获得 +1 力量', [sen.rage, sen.str]);
}

console.log(`${fail ? 'FAIL' : 'PASS'} 11.27 专项回归：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
