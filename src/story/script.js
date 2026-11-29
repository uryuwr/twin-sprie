/* 剧情脚本：数据写法（DSL）+ 展开器（纯函数，node 可测）。设计：doc/twin-spire/design/剧情演出_v1.md；落地：dev/剧情演出_落地_v1.md §3。
 *
 * 一段剧情（beat）= { title?, where?, set?, steps: [节点…] }。节点：
 *   L(说话人, 台词, 表情?)      一句台词。说话人 = 角色键（lutia / gunner / nova）、'chubi'、NPC 键（assets.NPC）、
 *                               'narr'（旁白，无名字）、'boss'（本幕首领，名字现取）、'@1P' / '@2P'（按座位）、'@stay' / '@go'（结局"约定"里留下 / 回去的人）
 *   K(说话人, 台词, 表情?)      同 L，但"精简"档也保留（关键句）
 *   N(旁白)                     旁白（精简档保留用 NK）
 *   P({ 'lutia+gunner': [...], 'lutia+nova': [...], 'gunner+nova': [...] })   按"当前这一对"分支（键按 PAIR_ORDER 排序，与座位无关）
 *   B({ B1: [...], B1b: [...], default: [...] })   按本幕抽到的首领分支
 *   W(条件, [是], [否]?)        条件：{ pick: '选择支键', is: 'k' } | { flag: 'run.flags 键' } | { ending: 'home'|'stay'|'pact' } | { pair: 'lutia+gunner' } | { has: '角色键' }
 *                               | { met: 'soren' }（run.met）| { ev: 事件 id }（本局见过）| { actBoss: [幕, 首领遭遇 id] }（那一幕抽到的首领）
 *   C(id, 提示, [{ k, t, then: [...] }…])   选择支（联机两人投票；单人直接选）
 *   CUT(插画键, 字幕?, { set, k })           过场插画页（插画键见 assets.ART；没有图时用程序舞台 set 代替）
 *   SET(舞台键)                 换程序舞台（sets.js）；IN(谁, 位置 'L'|'R'|'C') / OUT(谁) 站位与退场
 *   T(标题, 副标题?)            标题卡（幕名、结局名）
 *   END()                       结局投票（回家 / 留下，两人各投；见 cmds.js storyEnd）
 * 文本占位：{1P} {2P} = 两个座位的角色名；{boss} = 首领名；{stay} {go} = 结局"约定"里留下 / 回去的人。 */

export const PAIR_ORDER = Object.freeze(['lutia', 'gunner', 'nova', 'rin']);
export const PAIRS = Object.freeze(['lutia+gunner', 'lutia+nova', 'gunner+nova', 'gunner+rin']);
/** 两个角色键 → 组合键（与座位无关；不认识的角色排在最后）。 */
export function pairKey(a, b) {
  const r = (x) => { const i = PAIR_ORDER.indexOf(x); return i < 0 ? 99 : i; };
  return [a, b].sort((x, y) => r(x) - r(y) || (x < y ? -1 : 1)).join('+');
}

/* ---------- DSL ---------- */
export const L = (s, t, e) => ({ s, t, e: e || null });
export const K = (s, t, e) => ({ s, t, e: e || null, k: 1 });
export const N = (t) => ({ s: 'narr', t });
export const NK = (t) => ({ s: 'narr', t, k: 1 });
export const P = (map) => ({ pair: map });
export const B = (map) => ({ boss: map });
export const W = (cond, then, els) => ({ when: cond, then: then || [], els: els || [] });
export const C = (id, prompt, opts) => ({ choice: id, prompt, opts });
export const CUT = (art, cap, o) => Object.assign({ cut: art, cap: cap || '' }, o || {});
export const SET = (set) => ({ set });
export const IN = (who, at) => ({ in: who, at: at || 'C' });
export const OUT = (who) => ({ out: who });
export const T = (t, sub) => ({ title: t, sub: sub || '' });
export const END = () => ({ ending: 1 });

/* ---------- 展开 ---------- */
/**
 * 展开上下文：
 *   chars { p1, p2 }   当前两人的角色键
 *   names { p1, p2 }   两人的显示名
 *   boss / bossName    本幕首领遭遇 id / 名字
 *   picks              已定的选择支（run.story.picks：'beatId#choiceId' → k）
 *   flags              run.flags
 *   ending             { end: 'home'|'stay'|'pact', stay: 'p1'|'p2'|null }（结局投票之后）
 *   mode               'full' | 'brief'（精简：只留 K / NK 关键句、带 k 的插画、标题、选择支与结局）
 *   beat               本段 id（选择支键的前缀）
 */
function condOk(c, ctx) {
  if (!c) return true;
  if (c.pick) return (ctx.picks || {})[ctx.beat + '#' + c.pick] === c.is || (ctx.picks || {})[c.pick] === c.is;
  if (c.flag) return c.is !== undefined ? ctx.flags?.[c.flag] === c.is : !!ctx.flags?.[c.flag];
  if (c.ending) return !!(ctx.ending && ctx.ending.end === c.ending);
  if (c.pair) return pairKey(ctx.chars.p1, ctx.chars.p2) === c.pair;
  if (c.has) return ctx.chars.p1 === c.has || ctx.chars.p2 === c.has;
  if (c.met) return (ctx.met || []).includes(c.met);
  if (c.ev != null) return (ctx.evUsed || []).includes(c.ev);
  if (c.actBoss) return (ctx.actBosses || {})[c.actBoss[0]] === c.actBoss[1];
  return false;
}
/** 说话人别名 → 角色键 / NPC 键。 */
export function speakerOf(s, ctx) {
  if (s === '@1P') return ctx.chars.p1;
  if (s === '@2P') return ctx.chars.p2;
  if (s === '@stay' || s === '@go') {
    const st = ctx.ending && ctx.ending.stay;
    if (!st) return ctx.chars.p1;
    const go = st === 'p1' ? 'p2' : 'p1';
    return ctx.chars[s === '@stay' ? st : go];
  }
  return s;
}
/** 占位符替换。 */
export function fillText(t, ctx) {
  const st = ctx.ending && ctx.ending.stay, go = st ? (st === 'p1' ? 'p2' : 'p1') : null;
  return String(t || '')
    .replace(/\{1P\}/g, (ctx.names && ctx.names.p1) || '')
    .replace(/\{2P\}/g, (ctx.names && ctx.names.p2) || '')
    .replace(/\{boss\}/g, ctx.bossName || '守门者')
    .replace(/\{stay\}/g, st ? ctx.names[st] : '')
    .replace(/\{go\}/g, go ? ctx.names[go] : '');
}
/** 一个节点在本上下文里展开成什么（子列表）；不是容器返回 null。 */
function expand(it, ctx) {
  if (it.pair) return it.pair[pairKey(ctx.chars.p1, ctx.chars.p2)] || it.pair.any || [];
  if (it.boss) return it.boss[ctx.boss] || it.boss.default || [];
  if (it.when) return condOk(it.when, ctx) ? it.then : it.els;
  return null;
}
const isLine = (it) => typeof it.t === 'string' && !!it.s;

/**
 * 脚本状态机（不碰 DOM）：next() 逐个吐出"要显示的东西"，舞台指令随之累积在 stage 里。
 * 吐出的节点：{ type: 'line', s, who, t, e, key } | { type: 'cut', art, cap, set } | { type: 'title', t, sub }
 *             | { type: 'choice', id, key, prompt, opts } | { type: 'ending' } | { type: 'end' }
 * choice / ending 之后要调 choose(k) / resolveEnding(ending) 才能继续（next() 在等待时原样返回同一个节点）。
 */
export function createScript(steps, ctx) {
  const stack = [{ list: steps || [], i: 0 }];
  const stage = { set: null, cast: { L: null, R: null, C: null }, faces: {} };
  let wait = null, done = false, shown = 0;
  const log = [];
  function placeOf(who) {
    if (who === ctx.chars.p1) return 'L';
    if (who === ctx.chars.p2) return 'R';
    return 'C';
  }
  function step() {
    while (stack.length) {
      const f = stack[stack.length - 1];
      if (f.i >= f.list.length) { stack.pop(); continue; }
      const it = f.list[f.i++];
      if (!it) continue;
      const sub = expand(it, ctx);
      if (sub) { stack.push({ list: sub, i: 0 }); continue; }
      if (it.set !== undefined && !isLine(it) && it.cut === undefined) { stage.set = it.set; continue; }
      if (it.in) { const who = speakerOf(it.in, ctx); const at = it.at === 'C' ? 'C' : it.at || placeOf(who); stage.cast[at] = who; continue; }
      if (it.out) { const who = speakerOf(it.out, ctx); for (const k of ['L', 'R', 'C']) if (stage.cast[k] === who) stage.cast[k] = null; continue; }
      if (it.title !== undefined) return { type: 'title', t: fillText(it.title, ctx), sub: fillText(it.sub, ctx) };
      if (it.cut !== undefined) {
        if (ctx.mode === 'brief' && !it.k) continue;
        if (it.set) stage.set = it.set;
        return { type: 'cut', art: it.cut, cap: fillText(it.cap, ctx), set: it.set || stage.set };
      }
      if (it.choice) { const key = ctx.beat + '#' + it.choice; return { type: 'choice', id: it.choice, key, prompt: fillText(it.prompt, ctx), opts: it.opts.map((o) => ({ k: o.k, t: fillText(o.t, ctx) })), raw: it }; }
      if (it.ending) return { type: 'ending' };
      if (isLine(it)) {
        if (ctx.mode === 'brief' && !it.k) continue;
        const who = speakerOf(it.s, ctx);
        if (who !== 'narr' && who !== 'boss') {
          if (!['L', 'R', 'C'].some((k) => stage.cast[k] === who)) stage.cast[placeOf(who)] = who;
          if (it.e) stage.faces[who] = it.e;
        }
        const node = { type: 'line', s: it.s, who, t: fillText(it.t, ctx), e: it.e || stage.faces[who] || null, key: !!it.k };
        return node;
      }
    }
    return { type: 'end' };
  }
  const api = {
    stage, log, ctx,
    get waiting() { return wait; },
    get done() { return done; },
    get shown() { return shown; },
    /** 下一个要显示的节点（在等选择 / 结局时原样返回那个节点）。 */
    next() {
      if (wait) return wait;
      if (done) return { type: 'end' };
      const n = step();
      if (n.type === 'choice' || n.type === 'ending') {
        // 已经定了的选择支（读档 / 重播 / 联机迟到）：直接走分支
        if (n.type === 'choice' && ctx.picks && ctx.picks[n.key] != null) { api.choose(ctx.picks[n.key], n); return api.next(); }
        if (n.type === 'ending' && ctx.ending && ctx.ending.end) return api.next();
        wait = n;
      }
      if (n.type === 'end') done = true;
      if (n.type === 'line') { shown++; log.push({ who: n.who, s: n.s, t: n.t }); if (log.length > 40) log.shift(); }
      return n;
    },
    /** 选择支定了：把分支接上。 */
    choose(k, n) {
      const node = n || wait;
      if (!node || node.type !== 'choice') return false;
      const o = node.raw.opts.find((x) => x.k === k) || node.raw.opts[0];
      if (ctx.picks) ctx.picks[node.key] = o.k;
      if (o.then && o.then.length) stack.push({ list: o.then, i: 0 });
      if (wait === node) wait = null;
      return true;
    },
    /** 结局定了（ctx.ending 已写好）：继续。 */
    resolveEnding(e) { if (e) ctx.ending = e; if (wait && wait.type === 'ending') wait = null; },
    /** 跳过：一路走到底；途中的选择支按已定的 / 第一项走（只为舞台状态）；遇到结局投票停下返回它。 */
    skipAll() {
      for (let g = 0; g < 2000; g++) {
        const n = api.next();
        if (n.type === 'end') return n;
        if (n.type === 'ending') return n;
        if (n.type === 'choice') api.choose(ctx.picks && ctx.picks[n.key] != null ? ctx.picks[n.key] : n.opts[0].k, n);
      }
      return { type: 'end' };
    },
  };
  return api;
}

/** 一段剧情在本上下文里会不会显示任何东西（精简档下没有关键句的段落 = 空，直接算看完）。 */
export function beatEmpty(steps, ctx) {
  const s = createScript(steps, Object.assign({}, ctx, { picks: Object.assign({}, ctx.picks || {}) }));
  for (let g = 0; g < 2000; g++) {
    const n = s.next();
    if (n.type === 'end') return true;
    if (n.type !== 'choice') return false;
    s.choose(n.opts[0].k, n);
  }
  return true;
}

/** 遍历一段剧情的全部节点（不分支取舍，测试与校验用）：fn(节点, 路径) 。 */
export function walkSteps(steps, fn, path) {
  path = path || [];
  (steps || []).forEach((it, i) => {
    if (!it) return;
    const p = path.concat(i);
    fn(it, p);
    if (it.pair) for (const k of Object.keys(it.pair)) walkSteps(it.pair[k], fn, p.concat(k));
    if (it.boss) for (const k of Object.keys(it.boss)) walkSteps(it.boss[k], fn, p.concat(k));
    if (it.when) { walkSteps(it.then, fn, p.concat('then')); walkSteps(it.els, fn, p.concat('els')); }
    if (it.choice) it.opts.forEach((o) => walkSteps(o.then, fn, p.concat('opt:' + o.k)));
  });
}
