/* 自动通关机器人 · 决策（纯 node，不碰页面；测试开发岗 2026-11-21）。
 * tools/scenarios/autoplay.mjs 读页面状态（__run.state() / __ts.state() / 界面上可点的 data-act 清单），交给这里决定"下一步点什么"，
 * 再由 tools/autoplay/ui.mjs 换算成真鼠标 / 键盘操作。这里只做决定，不推进任何流程。
 *   - 战斗：复用模拟机器人（tools/sim/loop.mjs 的 botBestAction：clone + apply 预演估值），外加星魂之助 / 唤醒 / 合体技 / 选弃牌 / 结束回合。
 *   - 局内：每种界面一个小策略；地图按"路线偏好 + 本轮还没覆盖的节点类型"选路，保证多个种子把节点类型都走到。
 *   - 单人双控 seats = ['p1','p2']；局域网每端只管自己的座位，"两人都要点"的步骤（屏障）各点各的。 */
import * as core from '../../src/core/index.js';
import { botBestAction, botPickDiscard, botBestItem } from '../sim/loop.mjs';
import { colOf } from '../../src/run/map.js';

export const PIDS = ['p1', 'p2'];
const other = (p) => (p === 'p1' ? 'p2' : 'p1');
const PROF = { bw: 0.8, noCoop: false };   // 模拟画像"激进配合"（tools/sim/run.mjs PROFILES.激进）
const RAR = { common: 1, uncommon: 2, rare: 3 };
const cardDef = (id) => core.CARDS[id] || null;
export const cardName = (id) => (cardDef(id) || {}).name || id;

/* ============================== 战斗 ============================== */
/**
 * 下一条战斗指令（null = 本端现在没事可做，例如局域网里自己已准备）。
 * @param S      真状态（__ts.state()，已是副本）
 * @param seats  本端控制的座位
 * @param mem    本场记忆 { next: 'p1'|'p2' }（两人交替出牌，同模拟机器人的顺序）
 */
export function battleDecide(S, seats, mem) {
  if (!S || S.phase !== 'player') return null;
  const sel = core.selectors, mine = (pid) => seats.includes(pid);
  const ps = PIDS.map((id) => S.players[id]);
  const down = ps.find((p) => p.down), up = ps.find((p) => !p.down);
  if (down && up) {
    if (mine(down.id) && !down.ready && !down.soulAidUsed) { const c = { type: 'soulAid', pid: down.id, kind: 'guard', target: null }; if (sel.check(S, c).ok) return { cmd: c, why: '星魂之助 · 护佑' }; }
    if (mine(up.id) && !up.ready && !(S.flags && S.flags.revived)) { const c = { type: 'revive', pid: up.id }; if (sel.check(S, c).ok) return { cmd: c, why: '唤醒搭档' }; }
  }
  const st = S.const;
  if (st && st.unlocked && !st.used) {
    const need = ps.filter((p) => !p.down && !st.ready[p.id]);
    if (need.length && need.every((p) => { const v = sel.comboView(S, p.id); return v && v.ok; })) {
      const m = need.find((p) => mine(p.id));
      if (m) return { cmd: { type: 'combo', pid: m.id, on: true }, why: '合体技', combo: true };
    }
  }
  const order = mem.next === 'p2' ? ['p2', 'p1'] : ['p1', 'p2'];
  for (const pid of order) {
    if (!mine(pid)) continue;
    const p = S.players[pid];
    if (p.ready) continue;
    if (p.pickDiscard > 0 && p.hand.length) return { cmd: { type: 'discard', pid, uid: botPickDiscard(S, p) }, why: '选弃牌' };
    if (p.down) continue;
    const it = botBestItem(S, PROF, p);   // v1.8 星露：和模拟机器人同一套估值（够门槛才用）
    if (it) { mem.next = other(pid); return { cmd: it.cmd, why: `星露 估值 ${it.v.toFixed(1)}` }; }
    const b = botBestAction(S, PROF, p);
    if (b) { mem.next = other(pid); return { cmd: b.cmd, why: `估值 ${b.v.toFixed(1)}` }; }
  }
  for (const pid of order) if (mine(pid) && !S.players[pid].ready) return { cmd: { type: 'endTurn', pid }, why: '没有值得打的牌' };
  return null;
}
/** 指令一行说明（日志用）。 */
export function cmdText(S, c) {
  if (!c) return '';
  const nm = (u, pid) => { const P = S && S.players[pid]; const h = P && P.hand.find((x) => x.uid === u); return h ? cardName(h.id) + (h.up ? '+' : '') : '#' + u; };
  const en = (r) => { const e = S && S.enemies.find((x) => x.id === r); return e ? (e.name || e.key) + '(' + r + ')' : r; };
  switch (c.type) {
    case 'playCard': return `${c.pid} 打出 ${nm(c.uid, c.pid)}${c.target ? ' → ' + (c.target[0] === 'e' ? en(c.target) : c.target) : ''}`;
    case 'setTrap': return `${c.pid} 伏星 ${nm(c.uid, c.pid)} → ${c.owner}`;
    case 'discard': return `${c.pid} 弃 ${nm(c.uid, c.pid)}`;
    case 'endTurn': return `${c.pid} 结束回合`;
    case 'combo': return `${c.pid} 合体技`;
    case 'useItem': { const P = S && S.players[c.pid], id = P && P.items ? P.items[c.slot] : null; return `${c.pid} 用星露 ${id ? (core.ITEMS[id] || {}).name || id : '#' + c.slot}${c.target ? ' → ' + c.target : ''}`; }
    case 'soulAid': return `${c.pid} 星魂之助（${c.kind}）`;
    case 'revive': return `${c.pid} 唤醒搭档`;
    default: return JSON.stringify(c);
  }
}
/** 浏览器日志里新出现的指令是不是我想发的那条（combo 热座一键两条，按 type 认）。 */
export function sameCmd(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'combo') return true;
  if (a.pid !== b.pid) return false;
  if (a.type === 'playCard') return a.uid === b.uid && (a.target || null) === (b.target || null);
  if (a.type === 'setTrap') return a.uid === b.uid && a.owner === b.owner;
  if (a.type === 'discard') return a.uid === b.uid;
  if (a.type === 'useItem') return a.slot === b.slot && (a.target || null) === (b.target || null);
  return true;
}

/* ============================== 地图选路 ============================== */
export const NODE_NAME = { F: '普通战', E: '精英', Q: '？事件', D: '分头行动', S: '商店', C: '营地', T: '宝箱', B: '首领', V: '星蚀之夜' };
// 三种路线偏好（按种子序号轮换）：A 事件 / 商店 / 分头，B 精英 / 分头 / 营地，C 商店 / 营地 / 事件。普通战、宝箱常常是固定列，权重低一些。
const PREF = [
  { F: 0.4, E: 0.6, Q: 3, D: 2.4, S: 2.2, C: 1.2, T: 1, V: 1.5 },
  { F: 0.5, E: 2.6, Q: 1.8, D: 3, S: 1, C: 1.8, T: 1, V: 2.4 },
  { F: 0.5, E: 1.2, Q: 2.6, D: 1.6, S: 2.8, C: 2.4, T: 1, V: 1.5 },
];
if (typeof process !== 'undefined' && process.env.AP_PREF) Object.assign(PREF, JSON.parse(process.env.AP_PREF));   // 调试：换路线偏好
/**
 * 从 pos 出发选下一步：枚举到首领的全部路线，按"偏好 + 本轮没覆盖的类型 + 血线"打分，取最好那条的第一个节点。
 * cov = { types: Set }（整轮测试共享），hpFrac = 两人里较低的生命比例；act / elitesAct = 第几幕、本幕已打过几场精英。
 */
export function chooseNode(map, pos, seedIdx, cov, hpFrac, act = 1, elitesAct = 0) {
  const kids = map.kids[pos] || [];
  if (!kids.length) return { node: null, path: [] };
  const W = Object.assign({}, PREF[seedIdx % PREF.length]);
  if (cov && cov.evSt && cov.evSt.size < 4) W.Q += 1.6;   // 事件的四种结构（共同决定 / 一人付出 / 暗选 / 各选各的）还没见全：多走 ？
  if (hpFrac < 0.5) { W.E -= 2.2; W.V = (W.V || 0) - 2.2; W.C += 2.5; W.F -= 0.3; }
  if (hpFrac < 0.3) { W.E -= 4; W.V = (W.V || 0) - 4; W.C += 3; W.T += 0.5; }
  // 第二幕起精英明显更疼（2026-11-21 第二幕验收：种子 1 打完一场精英 19/32 血又被地图逼进第二场精英，团灭在第 7 层、没见到首领）：
  // 本幕见过一场精英就不再主动找，血线不满时多找营地——目标是把流程走到首领，精英覆盖一场就够
  if (act >= 2) { if (elitesAct >= 1) W.E -= 2.5; if (hpFrac < 0.8) { W.E -= 1.2; W.C += 0.8; } }
  let best = null, bs = -Infinity, n = 0;
  const walk = (k, path) => {
    if (n > 6000) return;
    if (k === 'B') { n++; const s = score(path); if (s > bs) { bs = s; best = path.slice(); } return; }
    for (const c of map.kids[k] || []) { path.push(c); walk(c, path); path.pop(); }
  };
  const score = (path) => {
    let s = 0;
    const seen = {};
    for (let i = 0; i < path.length; i++) {
      const t = map.type[path[i]];
      if (t === 'B') continue;
      seen[t] = (seen[t] || 0) + 1;
      s += (W[t] || 0) / seen[t] * (i === 0 ? 1.15 : 1);   // 同类递减；近处略重
      if (seen[t] === 1 && cov && !cov.types.has(t)) s += 2.2;   // 本轮还没走到过的类型
      // 第二幕起：整条路线里"本幕第 2 场及以后的精英"每场扣 3（种子 1 在第 2 层选的 ？→ 普通战路线后面被地图强制连两场精英，满血时看不出来）
      if (t === 'E' && act >= 2 && elitesAct + seen.E >= 2) s -= 3;
    }
    // 连续两个精英、血线紧时走精英：扣分
    for (let i = 1; i < path.length; i++) if (map.type[path[i]] === 'E' && map.type[path[i - 1]] === 'E') s -= 1.5;
    return s;
  };
  for (const k of kids) walk(k, [k]);
  return best ? { node: best[0], path: best } : { node: kids[0], path: [kids[0]] };
}

/* ============================== 局内界面 ============================== */
/** 界面清单的查询：inv = [{act, arg, off, vis, ts, k}]（只含 #rn-stage 里看得见的）。 */
function Q(inv) {
  const on = (e) => e.vis && !e.off;
  return {
    all: (act, re) => inv.filter((e) => e.act === act && on(e) && (re == null || (re instanceof RegExp ? re.test(e.arg || '') : e.arg === String(re)))),
    any: (act, re) => inv.some((e) => e.act === act && e.vis && (re == null || (re instanceof RegExp ? re.test(e.arg || '') : e.arg === String(re)))),
    get: (act, re) => inv.find((e) => e.act === act && on(e) && (re == null || (re instanceof RegExp ? re.test(e.arg || '') : e.arg === String(re)))) || null,
    /** 悬停才出现的按钮（代付 / 送给搭档）：不要求现在看得见，点之前先悬停所在格子。 */
    hov: (act, re) => inv.find((e) => e.act === act && !e.off && (re == null || (re instanceof RegExp ? re.test(e.arg || '') : e.arg === String(re)))) || null,
  };
}
const actSel = (act, arg) => `#rn-stage [data-act="${act}"]` + (arg != null ? `[data-arg="${String(arg).replace(/"/g, '\\"')}"]` : '');
const click = (act, arg, why, o) => Object.assign({ kind: 'click', sel: actSel(act, arg), act, arg, why }, o || {});
const wait = (why) => ({ kind: 'wait', why });

/** 卡牌拿取打分：品级 + 联动 + 攻击 + 角色专属（不拿别人角色的牌）。 */
function cardScore(id, ch) {
  const c = cardDef(id);
  if (!c) return 0;
  return (RAR[c.rarity] || 1) + (c.linked ? 0.5 : 0) + (c.type === 'attack' ? 0.3 : 0) + (c.char && c.char !== ch && !c.duo ? -2 : 0) + (c.type === 'curse' ? -9 : 0);
}
function relicScore(id, ch) {
  const r = core.RELICS[id];
  if (!r) return 0;
  return (RAR[r.rarity] || 1) * 2 + (r.char === ch ? 3 : r.char ? -5 : 0);
}

/**
 * 局内一步。返回 {kind:'click', sel, why} | {kind:'key', key, why} | {kind:'type', sel, text, why} | {kind:'wait', why} | {kind:'done', why}。
 * o = { screen, run, view（本端看到的步骤）, inv, dom（额外的 DOM 读数）, seats, lan, me（局域网本端座位）, role（'host'|'client'|null）,
 *       seedIdx, chars, cov（整轮覆盖统计）, mem（本局记忆）, acts（要打几幕） }
 */
export function runDecide(o) {
  const { screen, run, inv, dom, seats, lan, seedIdx, mem } = o;
  const q = Q(inv), mine = (p) => seats.includes(p), me = o.me || 'p1';
  const st = o.view;
  const barred = (s) => !!(lan && s && s.bar && s.bar[me]);
  switch (screen) {
    case 'title': return { kind: 'click', sel: '#rn-stage [data-ts="runMenu"][data-k="new"]', why: '主菜单 · 新的旅程' };
    case 'mode': return click('mode', !lan ? 'single' : o.role === 'host' ? 'host' : 'join', '选模式');
    case 'lobbyHost':
      if (!dom.lanCode) return q.get('lanOpen') ? click('lanOpen', null, '开新房间') : wait('等房间');
      return q.get('lanToSelect') ? click('lanToSelect', null, '搭档已加入 · 进入选角') : wait('等搭档加入');
    case 'lobbyJoin':
      if (dom.lanJoined) return wait('已入座 · 等主机进入选角');
      if (!o.lanCode) return wait('等主机开房拿到房间码');
      if ((dom.codeIn || '') !== o.lanCode) return { kind: 'type', sel: '#rn-stage [data-ts="lanCodeIn"]', text: o.lanCode, why: '输入房间码' };
      return click('lanJoin', null, '加入');
    case 'select': {
      const M = dom.menu || {};
      const ch = M.chars || {};
      for (const p of PIDS) if (!ch[p]) {
        if (M.seat !== p) return click('seat', p, `切到 ${p} 选角`);
        return { kind: 'click', sel: `#rn-stage [data-ts="runChar"][data-ch="${o.chars[p]}"]`, why: `${p} 选 ${o.chars[p]}` };
      }
      return click('startRun', null, '出发');
    }
    case 'lanSelect': {
      if (!dom.by[me]) return { kind: 'click', sel: `#rn-stage [data-ts="runChar"][data-ch="${o.chars[me]}"]`, why: `${me} 选 ${o.chars[me]}` };
      if (o.role === 'host' && dom.by.p1 && dom.by.p2) return { kind: 'click', sel: '#rn-stage .sl-go', why: '主机出发' };
      return wait('等搭档选角 / 主机出发');
    }
    case 'box': return boxStep(o, q, st, mine, barred);
    case 'reward': return rewardStep(o, q, st, mine, barred);
    case 'chest': {
      if (!(st.locks.p1 && st.locks.p2)) {
        if (!lan && seedIdx % 2 === 1 && q.get('unlock', 'both')) return click('unlock', 'both', '宝箱 · 一次点开两把锁');
        for (const p of PIDS) if (mine(p) && !st.locks[p] && q.get('unlock', p)) return click('unlock', p, `宝箱 · 打开 ${p} 的锁`);
        return wait('等搭档开锁');
      }
      if (barred(st)) return wait('等搭档');
      return click('chestGo', null, '打开星匣');
    }
    case 'pick': return pickStep(o, q, st, mine);
    case 'shop': return shopStep(o, q, st, mine);
    case 'split': return splitStep(o, q, st, mine, barred);
    case 'camp': return campStep(o, q, st, mine, barred);
    case 'event': return eventStep(o, q, st, mine, barred);
    case 'frag': return barred(st) ? wait('等搭档') : click('fragGo', null, '归途星图碎片 · 穿越虫洞');
    case 'worm': return barred(st) ? wait('等搭档') : click('wormGo', null, '虫洞 · 跳过过场');
    case 'map': return mapStep(o, q);
    case 'result': return { kind: 'done', why: '结算' };
    case 'meta': return { kind: 'done', why: '局外星图' };
    case 'story': return wait('剧情 · 等播放器 / 等搭档看完');
    default: return wait('未知界面 ' + screen);
  }
}

function boxStep(o, q, st, mine, barred) {
  const { run, seedIdx } = o;
  for (const p of PIDS) {
    if (!mine(p) || st.own[p] != null) continue;
    const taken = new Set(PIDS.filter((x) => x !== p && st.own[x] != null).map((x) => st.own[x]));
    const cand = st.items.map((it, i) => ({ it, i })).filter(({ i }) => !taken.has(i) && q.get('boxGive', `${p}:${i}`));
    if (!cand.length) continue;
    let pick;
    if (st.supply || st.landing) pick = cand[(seedIdx + (p === 'p2' ? 1 : 0)) % cand.length];   // 物资：按种子轮换，覆盖不同物资
    else pick = cand.slice().sort((a, b) => relicScore(b.it.id, run.P[p].ch) - relicScore(a.it.id, run.P[p].ch))[0];
    return click('boxGive', `${p}:${pick.i}`, `${st.boss ? '首领遗物' : st.supply ? '开局物资' : '星匣'} · ${p} 拿第 ${pick.i + 1} 件`);
  }
  if (PIDS.some((p) => !o.lan && st.own[p] == null)) return wait('还有人没拿（没有可拿的）');
  if (o.lan && st.own[o.me] == null) return wait('没有可拿的');
  if (barred(st)) return wait('等搭档收下');
  return click('boxTake', null, '收下，继续');
}

function rewardStep(o, q, st, mine, barred) {
  const { run, mem, seedIdx, lan } = o;
  const n = (mem.rewardN = mem.rewardN || 0);
  const key = run.floor + '|' + run.pos + '|' + st.title;
  if (mem.rewardKey !== key) { mem.rewardKey = key; mem.rewardN = n + 1; mem.rw = { gave: false }; }
  const k = mem.rewardN;
  // 赠予：第 2、5、8… 次奖励由 1P 把一张送给 2P（局域网同样主机送）；2P 收下送来的那张
  const giver = 'p1', recv = 'p2';
  const wantGift = st.kind === 'card' && k % 3 === 2 && !mem.rw.gave;
  if (wantGift && mine(giver) && !st.cols[giver].done && !st.cols[recv].none && !st.cols[recv].done) {
    const g = st.cols[giver].opts.findIndex((x, i) => !x.gave && o.inv.some((e) => e.act === 'rgift' && e.arg === `${giver}:${i}` && !e.off));
    if (g >= 0) { mem.rw.gave = true; return click('rgift', `${giver}:${g}`, `赠予 · ${giver} 把第 ${g + 1} 张送给 ${recv}`, { hover: `#rn-stage [data-ts="rewardSlot"][data-pid="${giver}"][data-i="${g}"]` }); }
    mem.rw.gave = true;
  }
  // v1.8 星露：瓶位满了点了收下 → 浮层"替换哪一瓶 / 放弃"：轮流覆盖（第 1、3、5… 次替换第 1 瓶，其余放弃）
  if (q.get('itemTakeAt') || q.get('itemTakeNo')) {
    mem.itemTake = (mem.itemTake || 0) + 1;
    if (mem.itemTake % 2 && q.get('itemTakeAt', '0')) return click('itemTakeAt', '0', '星露 · 满了：替换第 1 瓶');
    if (q.get('itemTakeNo')) return click('itemTakeNo', null, '星露 · 满了：放弃新的这瓶');
  }
  for (const p of PIDS) {
    if (!mine(p)) continue;
    const c = st.cols[p];
    if (c.none) continue;
    if (c.recv && c.pick !== c.recv.id && q.get('rpick', `${p}:r`)) return click('rpick', `${p}:r`, `${p} 收下搭档送来的 ${cardName(c.recv.id)}`);
    if (c.done) continue;
    // 跳过：每局第 4 次奖励的 2P（覆盖"跳过"），或牌组已经很厚
    if (st.kind === 'card' && ((k === 4 && p === 'p2') || run.P[p].deck.length >= 24) && q.get('rskip', p)) return click('rskip', p, `${p} 跳过`);
    // v1.8 星露：瓶位满了——每 3 次里 1 次直接跳过，其余点收下进"替换 / 放弃"浮层
    if (st.kind === 'item' && Array.isArray(run.P[p].items) && run.P[p].items.every(Boolean) && (mem.itemFull = (mem.itemFull || 0) + 1) % 3 === 0 && q.get('rskip', p)) return click('rskip', p, `${p} 瓶位满了 · 跳过星露`);
    const opts = c.opts.map((x, i) => ({ x, i })).filter(({ x, i }) => !x.gave && q.get('rpick', `${p}:${i}`));
    if (!opts.length) { if (q.get('rskip', p)) return click('rskip', p, `${p} 没得选 · 跳过`); continue; }
    const best = st.kind === 'card' ? opts.slice().sort((a, b) => cardScore(b.x.id, run.P[p].ch) - cardScore(a.x.id, run.P[p].ch))[0]
      : opts.slice().sort((a, b) => relicScore(b.x.id, run.P[p].ch) - relicScore(a.x.id, run.P[p].ch))[0];
    return click('rpick', `${p}:${best.i}`, `${p} 选 ${st.kind === 'card' ? cardName(best.x.id) : ((core.RELICS[best.x.id] || {}).name || best.x.id)}`);
  }
  if (lan && !PIDS.every((p) => st.cols[p].done || st.cols[p].none)) {
    const c = st.cols[o.me];
    if (!(c.done || c.none)) return wait('自己还没选');
  }
  if (!lan && !PIDS.every((p) => st.cols[p].done || st.cols[p].none)) return wait('还有人没选');
  if (barred(st)) return wait('等搭档点继续');
  return click('rnext', null, '奖励 · 继续');
}

const PICK_PRI = {
  remove: (id) => (id === 'curse1' ? 0 : id === 'strike' ? 1 : id === 'defend' ? 2 : (cardDef(id) || {}).starter ? 3 : 9),
  upgrade: (id, up) => { const c = cardDef(id) || {}; if (up || !c.up) return 99; return c.starter ? (id === 'strike' || id === 'defend' ? 6 : 3) : 1 - (RAR[c.rarity] || 1) * 0.1; },
  give: (id) => { const c = cardDef(id) || {}; return c.starter ? 9 : 2 - (RAR[c.rarity] || 1) * 0.1; },
  swap: (id) => { const c = cardDef(id) || {}; return 2 - (RAR[c.rarity] || 1) * 0.1; },
};
function pickStep(o, q, st, mine) {
  const by = st.by || st.pid;
  if (!mine(by)) return wait('等搭档选牌');
  const deck = o.run.P[st.pid].deck, f = PICK_PRI[st.mode] || PICK_PRI.swap;
  // 单人双控的共修两栏（commands.pickPair，玩法系统兼联机岗 2026-11-21）：两栏各挑一张（第二栏 data-arg 带 "1:"），再点"确认两人的升级"（data-arg both）
  if (q.get('pkGo', 'both') || q.all('pkSel', /^1:/).length) {
    const pr = o.run.steps && o.run.steps[0], deck2 = pr ? o.run.P[pr.pid].deck : [];
    const best2 = (list, dk, pre) => list.map((e) => { const it = dk.find((d) => pre + d.u === e.arg); return it ? { arg: e.arg, s: f(it.id, it.up), id: it.id } : null; }).filter(Boolean).sort((a, b) => a.s - b.s)[0];
    if (st.sel == null) { const b = best2(q.all('pkSel', /^\d+$/), deck, ''); if (b) return click('pkSel', b.arg, `共修两栏 · 左栏点 ${cardName(b.id)}`); }
    if (pr && pr.sel == null) { const b = best2(q.all('pkSel', /^1:/), deck2, '1:'); if (b) return click('pkSel', b.arg, `共修两栏 · 右栏点 ${cardName(b.id)}`); }
    if (q.get('pkGo', 'both')) return click('pkGo', 'both', '共修两栏 · 一起确认');
    if (q.get('pkSkip', 'both')) return click('pkSkip', 'both', '共修两栏 · 都不升了');
    return wait('共修两栏 · 没有可点的');
  }
  const vis = q.all('pkSel').map((e) => { const it = deck.find((d) => String(d.u) === e.arg); return it ? { u: e.arg, s: f(it.id, it.up), id: it.id } : null; }).filter(Boolean).sort((a, b) => a.s - b.s);
  const cur = deck.find((d) => d.u === st.sel);
  const best = vis[0];
  if (st.sel != null && cur && (!best || f(cur.id, cur.up) <= best.s + 0.001)) return click('pkGo', null, `选牌 · ${st.mode} ${cardName(cur.id)}`);
  if (best && best.s < 50) return click('pkSel', best.u, `选牌 · 点 ${cardName(best.id)}`);
  const pages = Math.max(1, Math.ceil(deck.length / 10));
  if ((st.page || 0) < pages - 1 && q.get('pkPage', '1')) return click('pkPage', '1', '选牌 · 下一页');
  if (q.get('pkSkip')) return click('pkSkip', null, '选牌 · 没有合适的，不选了');
  if (st.sel != null) return click('pkGo', null, '选牌 · 确认');
  return wait('选牌 · 没有可点的牌');
}

function shopStep(o, q, st, mine) {
  const { mem, lan, dom, seedIdx } = o, me = o.me || 'p1';
  const key = 'shop|' + o.run.act + '|' + o.run.pos;
  if (mem.shopKey !== key) { mem.shopKey = key; mem.shop = {}; }
  const D = mem.shop, op = dom.op || 'p1';
  const tryDo = (id, fn) => { if (D[id]) return null; D[id] = 1; return fn(); };
  const plan = lan
    ? [
      ['card', () => { const e = q.get('buy', new RegExp(`^sh${me}:\\d+:${me}:${me}$`)); return e && click('buy', e.arg, `商店 · ${me} 买自己货架的卡`); }],
      ['op', () => (op !== me ? { kind: 'key', key: 'Tab', why: '商店 · Tab 切换付钱的人' } : null)],
      // 局域网的柜台：先挂"想买"、再点买下（共享柜台"意向 + 优先星"，玩法系统兼联机岗 2026-11-21）
      ['want', () => { const e = q.get('want', new RegExp(`^cr:\\d+:${me}$`)); return e && click('want', e.arg, `商店 · ${me} 柜台遗物挂"想买"`); }],
      ['relic', () => { const e = q.get('buy', new RegExp(`^cr:\\d+:${me}:${me}$`)); return e && click('buy', e.arg, `商店 · ${me} 买遗物`); }],
      ['rm', () => (op === me && q.get('rm', 'self') ? click('rm', 'self', `商店 · ${me} 删卡`) : null)],
    ]
    : [
      ['card1', () => { const e = q.get('buy', /^shp1:\d+:p1:p1$/); return e && click('buy', e.arg, '商店 · 1P 买自己货架的卡'); }],
      ['card2', () => { const e = q.get('buy', /^shp2:\d+:p2:p2$/); return e && click('buy', e.arg, '商店 · 2P 买自己货架的卡'); }],
      ['daifu', () => { const e = q.hov('buy', /^shp1:\d+:p2:p1$/); if (!e) return null; const i = e.arg.split(':')[1]; return click('buy', e.arg, '商店 · 2P 代付 1P 货架上的卡', { hover: `#rn-stage [data-ts="shopShelf"][data-pid="p1"] .rn-ware:nth-child(${+i + 1})` }); }],
      ['relic1', () => { const e = q.get('buy', /^cr:\d+:p1:p1$/); return op === 'p1' && e && click('buy', e.arg, '商店 · 1P 买遗物'); }],
      ['tab', () => (op === 'p1' ? { kind: 'key', key: 'Tab', why: '商店 · Tab 切换付钱的人（→ 2P）' } : null)],
      ['relic2', () => { const e = q.get('buy', /^cr:\d+:p2:p2$/); return op === 'p2' && e && click('buy', e.arg, '商店 · 2P 买遗物'); }],
      ['rm', () => (q.get('rm', 'self') ? click('rm', 'self', `商店 · ${op} 删卡`) : null)],
      ['gift', () => { const e = q.hov('buy', new RegExp(`^cc:\\d+:${op}:${other(op)}$`)); if (!e) return null; const i = +e.arg.split(':')[1]; return click('buy', e.arg, `商店 · ${op} 买柜台卡送给搭档`, { hover: `#rn-stage [data-ts="shopCounter"] .rn-ware:nth-child(${i + 1})` }); }],
      ['cobuy', () => { const e = q.get('cobuy'); return e && click('cobuy', e.arg, '商店 · 合购共鸣遗物'); }],
    ];
  // 单人双控：按种子 + 第几家店轮换先做哪件（钱不够买全套，轮换才能把买卡 / 代付 / 买遗物 / 删卡都覆盖到）
  if (!lan) {
    if (D.order == null) { mem.shopRunN = (mem.shopRunN || 0) + 1; D.order = (seedIdx * 2 + mem.shopRunN) % 3; }   // 第 1 个种子先代付、第 2 个先买卡、第 3 个先买遗物（后面的店依次轮换）
    const ORD = [['card1', 'card2', 'daifu', 'relic1', 'tab', 'relic2', 'rm', 'gift', 'cobuy'], ['daifu', 'tab', 'rm', 'relic2', 'card1', 'card2', 'gift', 'cobuy'], ['relic1', 'tab', 'relic2', 'gift', 'rm', 'cobuy', 'card1', 'card2', 'daifu']][D.order];
    plan.sort((a, b) => ORD.indexOf(a[0]) - ORD.indexOf(b[0]));
    // 买得起柜台遗物（150 金起）的店不多：买得起就先买（覆盖"买遗物"），其余按轮换
    if (q.get('buy', /^cr:\d+:p1:p1$/) && op === 'p1') plan.unshift(['relicNow', () => { const e = q.get('buy', /^cr:\d+:p1:p1$/); return e && click('buy', e.arg, '商店 · 1P 买遗物（买得起先买）'); }]);
  }
  for (const [id, fn] of plan) { const a = tryDo(id, fn); if (a) return a; }
  if (lan && st.left && st.left[me]) return wait('已离店 · 等搭档');
  return click('leaveShop', null, '离开商队');
}

function splitStep(o, q, st, mine, barred) {
  const { mem, seedIdx, lan } = o;
  if (!st.shopPid) {
    if (lan && o.role !== 'host') return wait('等主机分工');
    const p = seedIdx % 2 ? 'p2' : 'p1';
    return click('splitAssign', q.get('splitAssign', p) ? p : 'p1', `分头行动 · ${p} 去商店`);
  }
  const buyer = st.shopPid, camper = other(buyer);
  const key = 'split|' + o.run.pos;
  if (mem.splitKey !== key) { mem.splitKey = key; mem.split = {}; }
  if (mine(buyer) && !st.done[buyer]) {
    if (!mem.split.buy) { mem.split.buy = 1; const e = q.get('splitBuy', new RegExp(`^\\d+:${buyer}$`)); if (e) return click('splitBuy', e.arg, `分头 · ${buyer} 买卡`); }
    if (!mem.split.rm && seedIdx % 2 === 0) { mem.split.rm = 1; if (q.get('splitRemove')) return click('splitRemove', null, `分头 · ${buyer} 删卡`); }
    return click('splitLeave', null, `分头 · ${buyer} 离店`);
  }
  if (mine(camper) && !st.done[camper]) {
    const P = o.run.P[camper], low = P.hp / P.maxHp < 0.6;
    const ks = low ? ['rest', 'smith'] : [['smith', 'watch', 'rest'][seedIdx % 3], 'rest', 'smith'];
    for (const k of ks) if (q.get('splitCamp', k)) return click('splitCamp', k, `分头 · ${camper} 营地 ${k}`);
  }
  if (!(st.done.p1 && st.done.p2)) return wait('等搭档');
  if (barred(st)) return wait('等搭档汇合');
  return click('splitJoin', null, '分头 · 汇合');
}

function campStep(o, q, st, mine, barred) {
  const { run, mem, lan, cov } = o;
  const key = 'camp|' + run.act + '|' + run.pos;
  if (mem.campKey !== key) {
    mem.campKey = key;
    const n = (cov.campN = (cov.campN || 0) + 1);
    const low = PIDS.some((p) => run.P[p].hp / run.P[p].maxHp < 0.5);
    // 组合轮换：0 都休憩 / 1 守夜 + 两件事 / 2 共修 / 3 锻星 + 休憩；血线紧时都休憩；局域网只做各自的休憩 / 锻星
    mem.campPlan = low ? { p1: 'rest', p2: 'rest' } : lan ? { p1: n % 2 ? 'smith' : 'rest', p2: 'rest' } : [{ p1: 'rest', p2: 'smith' }, { p1: 'watch', p2: 'two' }, { p1: 'cotrain', p2: 'cotrain' }, { p1: 'smith', p2: 'rest' }][n % 4];
    mem.talk = !!st.fire && n % 2 === 1;
  }
  if (st.fire && !st.talked && mem.talk && q.get('talk') && (!lan || o.role === 'host')) { mem.talk = false; return click('talk', null, '营地 · 篝火夜谈'); }
  let twoBlocked = null;
  for (const p of PIDS) {
    if (!mine(p)) continue;
    const watched = st.ch[other(p)] === 'watch';
    if (watched) {
      for (const j of [0, 1]) if (!st.two[p][j]) {
        const want = j === 0 ? 'rest' : 'smith';
        for (const k of [want, 'smith', 'rest']) if (q.get('two', `${p}:${j}:${k}`)) return click('two', `${p}:${j}:${k}`, `营地 · ${p} 被守夜：第 ${j + 1} 件 ${k}`);
        twoBlocked = other(p);   // 两件事点不到（界面问题已另记失败）：让守夜的人改选，免得整局停在这里
      }
      continue;
    }
    if (st.ch[p]) continue;
    const want = mem.campPlan[p] === 'two' ? 'rest' : mem.campPlan[p];
    for (const k of [want, 'rest', 'smith']) if (q.get('camp', `${p}:${k}`)) return click('camp', `${p}:${k}`, `营地 · ${p} ${k}`);
  }
  if (twoBlocked && mine(twoBlocked)) for (const k of ['rest', 'smith']) if (q.get('camp', `${twoBlocked}:${k}`)) return click('camp', `${twoBlocked}:${k}`, `营地 · ${twoBlocked} 改选 ${k}（搭档的两件事点不到）`);
  if (!q.get('campGo')) return wait('营地 · 还没选好');
  if (barred(st)) return wait('等搭档结算');
  return click('campGo', null, '营地 · 结算');
}

function eventStep(o, q, st, mine, barred) {
  const { run, mem, lan, seedIdx } = o;
  const key = 'ev|' + run.act + '|' + run.pos + '|' + st.ev;
  if (mem.evKey !== key) { mem.evKey = key; mem.evN = (mem.evN || 0) + 1; }
  if (st.phase === 'done') {
    if (st.offer) return (mem.evN + seedIdx) % 2 ? click('offerYes', null, '事件 · 收下') : click('offerNo', null, '事件 · 婉拒');
    if (barred(st)) return wait('等搭档');
    return click('evNext', null, '事件 · 继续');
  }
  const rot = mem.evN + seedIdx;
  const picks = q.all('evPick');
  if (picks.length) {
    if (lan && st.votes && st.votes[o.me]) return wait('已投 · 等搭档');
    if (lan && o.role === 'client' && st.votes && st.votes.p1) {
      const v = String(st.votes.p1), e = picks.find((x) => x.arg === v) || picks.find((x) => x.arg.split(':')[0] === v.split(':')[0]);
      if (e) return click('evPick', e.arg, `事件 · 跟主机投 ${e.arg}`);
    }
    // 选项按 k 分组（"谁来"的选项每人一个按钮）；轮换选第几个选项；"谁来"选生命比例高的人
    const ks = [...new Set(picks.map((e) => e.arg.split(':')[0]))];
    const k = ks[rot % ks.length];
    const bs = picks.filter((e) => e.arg.split(':')[0] === k);
    let e = bs[0];
    if (bs.length > 1) { const hi = PIDS.slice().sort((a, b) => run.P[b].hp / run.P[b].maxHp - run.P[a].hp / run.P[a].maxHp)[0]; e = bs.find((x) => x.arg.endsWith(':' + hi)) || e; }
    return click('evPick', e.arg, `事件 · 选 ${e.arg}`);
  }
  const sec = q.all('evSecret');
  if (sec.length) {
    if (lan && st.secret && st.secret[o.me]) return wait('已暗选 · 等搭档');
    const e = sec[rot % sec.length];
    return click('evSecret', e.arg, `事件 · 暗选 ${e.arg}`);
  }
  const each = q.all('evEach');
  if (each.length || q.any('evEachGo')) {
    for (const p of PIDS) {
      if (!mine(p) || st.each[p]) continue;
      const mineE = each.filter((x) => x.arg.startsWith(p + ':'));
      if (mineE.length) { const e = mineE[(rot + (p === 'p2' ? 1 : 0)) % mineE.length]; return click('evEach', e.arg, `事件 · ${p} 选 ${e.arg.split(':')[1]}`); }
    }
    if (barred(st)) return wait('等搭档');
    if (q.get('evEachGo')) return click('evEachGo', null, '事件 · 结算');
    return wait('事件 · 等两人选好');
  }
  return wait('事件 · 没有可点的选项');
}

function mapStep(o, q) {
  const { run, dom, mem, seedIdx, cov, lan } = o;
  if (dom.mapBusy || (!lan && dom.pins)) return wait('地图 · 转场 / 已投票');   // 局域网的针可能是搭档的票（下面按 run.mv 判断）
  mem.mapN = mem.mapN || 0;
  const act = run.act || 1;
  // 每幕第一次进地图：总览里点一个推荐芯片 → 采用推荐（钉计划）→ 开始推进
  if (dom.planMode) {
    mem.plan = mem.plan || {};
    if (!mem.plan[act] && !(lan && o.role === 'client')) {
      if (!dom.chipOn) { const chips = q.all('mapChip'); if (chips.length) return click('mapChip', chips[(seedIdx + act) % chips.length].arg, '地图 · 点推荐路线'); }
      else if (q.get('mapAdopt')) { mem.plan[act] = 1; return click('mapAdopt', null, '地图 · 采用推荐（钉进计划）'); }
      mem.plan[act] = 1;
    }
    if (mem.pinNode && !mem.pinned) {
      mem.pinned = 1;
      return { kind: 'click', sel: `#rn-nodes [data-node="${mem.pinNode}"] .hit`, why: `地图 · 总览里点 ${mem.pinNode} 钉进计划`, node: mem.pinNode };
    }
    if (mem.pinned === 1 && mem.pinNode) { mem.pinned = 2; return { kind: 'key', key: 'm', why: '地图 · M 键回推进视图' }; }
    return click('mapGo', null, '地图 · 开始推进');
  }
  // 第 3 次进地图：头像徽章 → 牌组查看 → Esc（覆盖层与 Esc）
  if (!mem.deckSeen && mem.mapN >= 2 && !lan) {
    if (!dom.teamOpen) return click('mapTeam', 'p1', '地图 · 点 1P 头像徽章');
    if (!dom.ov) { mem.deckOpened = 1; return { kind: 'click', sel: '#rn-stage .sm-team.is-on [data-act="deck"][data-arg="p1"]', why: '地图 · 打开牌组查看' }; }
  }
  if (dom.ov) { mem.deckSeen = 1; return { kind: 'key', key: 'Escape', why: '地图 · Esc 关牌组' }; }
  if (lan && o.role === 'client') {
    const mv = run.mv && run.mv.at === run.pos ? run.mv : null;
    if (mv && mv.p1 && !mv.p2) return { kind: 'click', sel: `#rn-nodes [data-node="${mv.p1}"] .hit`, why: `地图 · 跟主机投 ${mv.p1}`, node: mv.p1, vote: true };
    return wait('地图 · 等主机投票');
  }
  if (lan && run.mv && run.mv.at === run.pos && run.mv[o.me]) return wait('地图 · 已投 · 等搭档');
  const hpFrac = Math.min(...PIDS.map((p) => run.P[p].hp / run.P[p].maxHp));
  const elitesAct = Math.max(0, (run.elitesDone || 0) - ((run.actStart && run.actStart.elites) || 0));
  const ch = chooseNode(run.map, run.pos, seedIdx, cov, hpFrac, run.act || 1, elitesAct);
  if (!ch.node) return wait('地图 · 没有可达节点');
  // 第 2 次进地图：M 打开总览、点路线上更远的一个节点钉进计划，再 M 回来（键盘 + 钉计划）
  if (mem.mapN >= 1 && !mem.pinNode && ch.path.length >= 3 && !lan) { mem.pinNode = ch.path[2]; return { kind: 'key', key: 'm', why: '地图 · M 键打开星图总览' }; }
  return { kind: 'click', sel: `#rn-nodes [data-node="${ch.node}"] .hit`, why: `地图 · 投 ${ch.node}（${NODE_NAME[run.map.type[ch.node]]}；路线 ${ch.path.map((k) => run.map.type[k]).join('')}）`, node: ch.node, vote: true };
}
export { colOf };
