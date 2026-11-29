/* fx 模块纯 node 单测 + 假 DOM 空跑（不启动浏览器 / Vite）。
 * 运行：node src/battle/fx/test/fx.test.mjs     （FX_TEST_SELFCHECK=1 时故意加一条失败，确认 FAIL 能报出来）
 * 覆盖：
 *   ① paths：零分配贝塞尔与 layout.qpt 逐点一致；回响轨迹连续、终点 = 搭档胸口
 *   ② pool：seq 句柄、池满复用最早、迟到的归还作废
 *   ③ clock：只有计时器时不开 rAF；画布特效结束即停；页面隐藏冻结、显示续上；慢放
 *   ④ particles：寿命到期全灭、落地炸点、坐标有限
 *   ⑤ timing：节拍预算（契约 §7）、震屏档、浮字规则
 *   ⑥ index：假 DOM 全事件空跑——节拍时长 = beatOf / speed、播完后零循环零计时器零写入、speed 0 不放、
 *      隐藏暂停、慢放、池上限、清场不落迟到特效、销毁撤层
 */
import { scene, qpt, enemyFig, PLAN } from '../../layout.js';
import { EV } from '../../contracts.js';
import { qptInto, travPos, TP, T_SPLIT, T_TEND, T_L, quadInto } from '../paths.js';
import { createPool } from '../pool.js';
import { createScheduler } from '../clock.js';
import { createParticles, PRESET } from '../particles.js';
import { T, beatOf, shakeLevel, statusShown, statusTone, numOffset, isHeavy, cardFxKind, damageKind, markStars, isEnemyRef } from '../timing.js';
import { createFx } from '../index.js';

let fails = 0, passes = 0;
function check(ok, msg, val) {
  if (ok) { passes++; console.log('PASS ' + msg); }
  else { fails++; console.log('FAIL ' + msg + (val !== undefined ? '  (值: ' + JSON.stringify(val) + ')' : '')); }
}
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);
const tick = () => new Promise((r) => setImmediate(r));
async function flushMicro() { for (let i = 0; i < 4; i++) await tick(); }

/* ======================= 假环境（时钟 / rAF / setTimeout / DOM / WAAPI） ======================= */
function fakeEnv() {
  let t = 1000, nextId = 1;
  const timeouts = new Map();
  const rafs = new Map();
  const anims = new Set();
  const lis = { doc: {}, win: {} };
  const tokens = {
    '--fx-shake': ' 6px', '--fx-shake-big': '10px', '--c-p1': '#7fe0f0', '--c-p2': '#f0b45a',
    '--fx-spark': '#fff8e6', '--fx-hit': '#fff6e0', '--soul': 'rgba(200, 220, 255, 0.55)',
    '--debuff': '#ff9b8b', '--buff': '#8be3a8', '--block': '#8fb6ff',
  };
  const env = { anims, timeouts, rafs, styleWrites: 0, draws: 0, created: 0 };
  const guardStyle = () => new Proxy({}, {
    set(o, k, v) {
      const s = String(v);
      if (/NaN|undefined|Infinity/.test(s)) throw new Error('style.' + String(k) + ' = ' + s);
      env.styleWrites++;
      o[k] = v; return true;
    },
  });
  function fakeCtx() {
    let fs = 'rgba(0, 0, 0, 0)';
    return {
      globalAlpha: 1, globalCompositeOperation: 'source-over',
      get fillStyle() { return fs; },
      set fillStyle(v) {
        if (typeof v !== 'string') { fs = v; return; }
        if (v === 'transparent') fs = 'rgba(0, 0, 0, 0)';
        else if (/^#[0-9a-f]{6}$/i.test(v) || /^rgba?\(/.test(v)) fs = v;   // 无效颜色保持原值（与浏览器一致）
      },
      clearRect(x, y, w, h) { if (![x, y, w, h].every(Number.isFinite)) throw new Error('clearRect NaN'); },
      drawImage(img, x, y, w, h) { if (![x, y, w, h].every(Number.isFinite)) throw new Error('drawImage NaN'); env.draws++; },
      setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, quadraticCurveTo() {}, arc() {}, fill() {},
      createRadialGradient() { return { addColorStop(o, c) { if (!(o >= 0 && o <= 1) || /NaN/.test(c)) throw new Error('stop ' + o + ' ' + c); } }; },
    };
  }
  class FakeAnim {
    constructor(el, kf, opt) {
      if (!Array.isArray(kf) || kf.length < 2) throw new Error('keyframes');
      if (opt.fill) throw new Error('fx 动画不应写 fill');
      if (!(opt.duration > 0) || opt.duration !== opt.duration) throw new Error('duration ' + opt.duration);
      for (const f of kf) for (const k in f) if (k !== 'transform' && k !== 'opacity' && k !== 'offset') throw new Error('只动 transform / opacity：' + k);
      this.el = el; this.total = opt.duration + (opt.delay || 0); this.elapsed = 0;
      this.playState = 'running'; this.playbackRate = 1; this.onfinish = null; this.oncancel = null;
      this.composite = opt.composite || 'replace';
      anims.add(this);
    }
    pause() { if (this.playState === 'running') this.playState = 'paused'; }
    play() { if (this.playState === 'paused') this.playState = 'running'; }
    updatePlaybackRate(r) { this.playbackRate = r; }
    cancel() {
      if (this.playState === 'idle') return;
      this.playState = 'idle'; anims.delete(this);
      env.setTimeout(() => { if (this.oncancel) this.oncancel({}); }, 0);
    }
  }
  class El {
    constructor(tag) {
      this.tagName = tag; this.style = guardStyle(); this.children = []; this.parentNode = null;
      this.className = ''; this.attrs = {}; this.textContent = ''; this.innerHTML = ''; this.width = 0; this.height = 0;
      env.created++;
    }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) {
      c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1;
      if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c;
    }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { if (v === undefined || v !== v) throw new Error('attr ' + k); this.attrs[k] = String(v); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 1600, height: 900 }; }
    getContext(type) { return this.tagName === 'canvas' && type === '2d' ? (this._g || (this._g = fakeCtx())) : null; }
    animate(kf, opt) { return new FakeAnim(this, kf, opt); }
  }
  const doc = {
    hidden: false, documentElement: {},
    createElement: (tag) => new El(tag),
    addEventListener(ty, fn) { (lis.doc[ty] || (lis.doc[ty] = [])).push(fn); },
    removeEventListener(ty, fn) { const a = lis.doc[ty] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
  };
  const win = {
    devicePixelRatio: 1, location: { search: '' },
    getComputedStyle: () => ({ getPropertyValue: (n) => tokens[n] || '' }),
    matchMedia: () => ({ matches: false }),
    addEventListener(ty, fn) { (lis.win[ty] || (lis.win[ty] = [])).push(fn); },
    removeEventListener(ty, fn) { const a = lis.win[ty] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
  };
  Object.assign(env, {
    doc, win, lis, El,
    now: () => t,
    raf: (fn) => { const id = nextId++; rafs.set(id, fn); return id; },
    caf: (id) => { rafs.delete(id); },
    setTimeout: (fn, ms) => { const id = nextId++; timeouts.set(id, { at: t + Math.max(0, ms || 0), fn }); return id; },
    clearTimeout: (id) => { timeouts.delete(id); },
    time: () => t,
    setHidden(h) { doc.hidden = h; for (const fn of (lis.doc.visibilitychange || []).slice()) fn(); },
    /** 推进 ms 毫秒（1ms 一步）：动画、到期计时器、每 16ms 一帧 rAF（隐藏时浏览器不给帧）。 */
    advance(ms) {
      const end = t + ms;
      while (t < end) {
        t += 1;
        for (const a of [...anims]) {
          if (a.playState !== 'running') continue;
          a.elapsed += a.playbackRate;
          if (a.elapsed >= a.total) { a.playState = 'finished'; anims.delete(a); if (a.onfinish) a.onfinish({}); }
        }
        for (;;) {
          let best = null;
          for (const [id, v] of timeouts) if (v.at <= t && (!best || v.at < best.v.at)) best = { id, v };
          if (!best) break;
          timeouts.delete(best.id); best.v.fn();
        }
        if (t % 16 === 0 && !doc.hidden && rafs.size) {
          const list = [...rafs]; rafs.clear();
          for (const [, fn] of list) fn(t);
        }
      }
    },
  });
  return env;
}

/* ======================= ① paths ======================= */
{
  const sc = scene(PLAN, '1P');
  const l = sc.link, o = { x: 0, y: 0 };
  let maxd = 0;
  for (let i = 0; i <= 20; i++) { const t = i / 20, a = qpt(l, t); qptInto(l, t, o); maxd = Math.max(maxd, Math.abs(a.x - o.x), Math.abs(a.y - o.y)); }
  check(maxd < 1e-9, 'paths：qptInto 与 layout.qpt 逐点一致', maxd);

  // 回响：a = 敌人胸口 → 连线中点 → p2 胸口
  const f = new Float32Array(TP), mid = qpt(l, 0.5);
  f[0] = 1000; f[1] = 500; f[4] = mid.x; f[5] = mid.y; f[2] = (1000 + mid.x) / 2; f[3] = Math.min(500, mid.y) - 120;
  f[T_SPLIT] = 0.55; f[T_L] = l.x0; f[T_L + 1] = l.y0; f[T_L + 2] = l.cx; f[T_L + 3] = l.cy; f[T_L + 4] = l.x1; f[T_L + 5] = l.y1; f[T_TEND] = 1;
  const p0 = travPos(1, f, 0, 0, { x: 0, y: 0 });
  const pA = travPos(1, f, 0, 0.55 - 1e-6, { x: 0, y: 0 }), pB = travPos(1, f, 0, 0.55 + 1e-6, { x: 0, y: 0 });
  const p1 = travPos(1, f, 0, 1, { x: 0, y: 0 });
  check(near(p0.x, 1000, 0.01) && near(p0.y, 500, 0.01), 'paths：回响起点 = 目标胸口', p0);
  check(Math.hypot(pA.x - pB.x, pA.y - pB.y) < 0.5, 'paths：回响在并入连线处连续', [pA, pB]);
  check(near(p1.x, l.x1, 0.01) && near(p1.y, l.y1, 0.01), 'paths：回响终点 = p2 胸口（连线 t = 1）', [p1, l.x1, l.y1]);
  f[T_TEND] = 0;
  const q1 = travPos(1, f, 0, 1, { x: 0, y: 0 });
  check(near(q1.x, l.x0, 0.01) && near(q1.y, l.y0, 0.01), 'paths：飞向 p1 时终点 = p1 胸口（连线 t = 0）', q1);
  const q = quadInto(0, 0, 50, -100, 100, 0, 0.5, { x: 0, y: 0 });
  check(near(q.x, 50) && near(q.y, -50), 'paths：quadInto 中点', q);
}

/* ======================= ② pool ======================= */
{
  const evicted = [];
  const p = createPool((i) => ({ id: i }), 3, (s) => evicted.push(s.item.id));
  const a = p.take(), sa = a.seq, b = p.take(), c = p.take();
  check(p.made() === 3 && p.inUse() === 3, 'pool：按需建到上限', [p.made(), p.inUse()]);
  const d = p.take();   // 池满 → 复用最早的 a
  check(d === a && evicted[0] === 0 && p.made() === 3, 'pool：池满复用最早取出的、先通知 onEvict', evicted);
  check(p.give(a, sa) === false, 'pool：被复用后旧句柄的归还作废（seq 不同）');
  check(p.give(d, d.seq) === true && p.inUse() === 2, 'pool：正确的 seq 能归还');
  check(p.give(d, d.seq) === false, 'pool：重复归还作废');
  const e = p.take();
  check(e === d && p.made() === 3, 'pool：归还后优先复用空闲槽，不新建');
  void b; void c;
}

/* ======================= ③ clock ======================= */
await (async () => {
  const env = fakeEnv();
  const s = createScheduler(env);
  let done = 0;
  s.wait(100).then(() => { done = env.time(); });
  const t0 = env.time();
  check(env.rafs.size === 0 && env.timeouts.size === 1, 'clock：只有计时器时不开 rAF，只挂一个 setTimeout', [env.rafs.size, env.timeouts.size]);
  env.advance(99); await flushMicro();
  check(done === 0, 'clock：未到时不 resolve');
  env.advance(2); await flushMicro();
  check(done > 0 && done - t0 >= 100 && done - t0 <= 101, 'clock：100ms 后 resolve', done - t0);
  check(env.timeouts.size === 0 && s.pending() === 0, 'clock：计时器清空后不留 setTimeout');

  // 帧循环：消费者活 5 帧后停
  let left = 5, calls = 0, stopped = 0;
  s.setConsumer(() => { calls++; return --left > 0; });
  s.hooks.stop = () => { stopped++; };
  s.kick(); s.kick();
  check(env.rafs.size === 1, 'clock：kick 两次只挂一个 rAF');
  env.advance(200);
  check(calls === 5 && stopped === 1 && env.rafs.size === 0 && !s.running(), 'clock：消费者报告结束即停循环、不再挂 rAF', [calls, stopped, env.rafs.size]);

  // 隐藏冻结
  let d2 = 0;
  const t1 = env.time();
  s.wait(100).then(() => { d2 = env.time(); });
  left = 1000; calls = 0; s.kick();
  env.advance(50);
  s.pause();
  check(env.rafs.size === 0 && env.timeouts.size === 0, 'clock：暂停时取消 rAF 与 setTimeout', [env.rafs.size, env.timeouts.size]);
  const c0 = calls;
  env.advance(1000); await flushMicro();
  check(d2 === 0 && calls === c0, 'clock：隐藏期间节拍不走、帧不跑', [d2, calls - c0]);
  s.resume();
  env.advance(48); await flushMicro();
  check(d2 === 0, 'clock：显示后从暂停处续上（还差约 50ms）');
  env.advance(4); await flushMicro();
  check(d2 > 0 && near(d2 - t1 - 1000, 100, 2), 'clock：节拍总时长不含隐藏时间', d2 - t1 - 1000);
  check(env.rafs.size === 1, 'clock：显示后画布循环续上');
  s.halt();
  check(env.rafs.size === 0 && !s.running(), 'clock：halt 立即停循环');

  // 慢放：速率 0.25 → 100ms 节拍要 400ms
  let d3 = 0; const t2 = env.time();
  s.setRate(0.25);
  s.wait(100).then(() => { d3 = env.time(); });
  env.advance(398); await flushMicro();
  check(d3 === 0, 'clock：慢放 4 倍时 398ms 未到');
  env.advance(4); await flushMicro();
  check(d3 > 0 && near(d3 - t2, 400, 2), 'clock：慢放 4 倍 → 400ms', d3 - t2);
  s.setRate(1);

  // flush
  let d4 = 0; s.wait(5000).then(() => { d4 = 1; });
  s.flush(); await flushMicro();
  check(d4 === 1 && env.timeouts.size === 0, 'clock：flush 立刻结束全部节拍');
  check(s.wait(0) === s.wait(-1), 'clock：零节拍返回同一个已完成的 Promise（不分配）');

  // 一个延时回调出错，不能挡住后面的节拍
  let d5 = 0, threw = false;
  s.at(10, () => { throw new Error('boom'); });
  s.wait(20).then(() => { d5 = 1; });
  try { env.advance(12); } catch (e) { threw = true; }
  env.advance(20); await flushMicro();
  check(threw && d5 === 1, 'clock：回调出错照样挂好后面的节拍（错误照常抛出）', [threw, d5]);
  // 帧消费者出错：循环停下，下次 kick 还能重启
  let boom = true, frames2 = 0;
  s.setConsumer(() => { frames2++; if (boom) { boom = false; throw new Error('frame'); } return frames2 < 3; });
  s.kick();
  let threw2 = false;
  try { env.advance(20); } catch (e) { threw2 = true; }
  check(threw2 && !s.running() && env.rafs.size === 0, 'clock：帧里出错就停循环', [threw2, s.running()]);
  s.kick(); env.advance(100);
  check(frames2 === 3 && !s.running(), 'clock：出错后能再次启动并正常停下', frames2);
})();

/* ======================= ④ particles ======================= */
{
  const ps = createParticles({ cap: 64, travCap: 4 });
  ps.burst(500, 400, 20, PRESET.spark, 3, 1, 1);
  ps.line(100, 100, 300, 100, 40, 200, 0, 1, 18, 5);
  check(ps.count() === 20 && ps.travelers() === 1, 'particles：生成粒子与旅行者', [ps.count(), ps.travelers()]);
  const g = { globalAlpha: 1, globalCompositeOperation: '', n: 0, drawImage(i, x, y, w, h) { if (![x, y, w, h].every(Number.isFinite)) throw new Error('NaN'); this.n++; } };
  const spr = []; for (let i = 0; i < 16; i++) spr.push({});
  let t = 0, landed = false;
  while (ps.alive() && t < 3000) {
    const before = ps.travelers();
    ps.step(16); t += 16;
    if (before === 1 && ps.travelers() === 0) landed = ps.count() > 0;
    ps.draw(g, spr);
  }
  check(!ps.alive() && t <= 800, 'particles：寿命到期全部消失（≤ 800ms）', t);
  check(landed, 'particles：旅行者落地时就地炸一簇');
  check(g.n > 50 && g.globalCompositeOperation === 'source-over' && g.globalAlpha === 1, 'particles：draw 画了、并复原合成模式与透明度', g.n);
  // 满了覆盖，不越界
  for (let i = 0; i < 10; i++) ps.burst(0, 0, 20, PRESET.shard, 1, 1, 1);
  check(ps.count() === 64, 'particles：超出上限时覆盖，不扩容', ps.count());
  ps.clear();
  check(!ps.alive(), 'particles：clear 清空');
  // speed 换算：kd = 0.5（2 倍速）寿命减半
  ps.burst(0, 0, 10, PRESET.rise, 1, 0.5, 1);
  let t2 = 0; while (ps.alive()) { ps.step(16); t2 += 16; }
  check(t2 <= PRESET.rise.lMax * 0.5 + 16, '2 倍速时粒子寿命减半', t2);
}

/* ======================= ⑤ timing ======================= */
{
  const FLY = 180, WIND = 260;   // cards 的出牌飞行、stage 的敌人前摇（契约 §7 节拍预算）
  const dmg = (o) => Object.assign({ type: 'damage', src: 'p1', target: 'e1', amount: 6, blocked: 0, hpLoss: 6, hp: 30, block: 0, hit: 1, hits: 1, kind: 'attack' }, o);
  // 星落斩：cardPlay → damage(slash) → mark(card) → cardMove
  const strike = FLY + beatOf({ type: 'cardPlay' }) + beatOf(dmg({}), 'slash') + beatOf({ type: 'mark', cause: 'card' }) + beatOf({ type: 'cardMove' });
  check(strike <= 600, '预算：星落斩一张牌 ≤ 600ms', strike);
  // 定位射击（引爆）：detonate → mark consume → mark echo → damage(shot)
  const shot = FLY + beatOf({ type: 'detonate' }) + beatOf({ type: 'mark', cause: 'consume' }) + beatOf({ type: 'mark', cause: 'echo' }) + beatOf(dmg({ src: 'p2' }), 'shot');
  check(shot <= 600, '预算：定位射击引爆 + 回响 ≤ 600ms', shot);
  // 三段斩击
  const tri = FLY + 3 * beatOf(dmg({ hits: 3 }), 'slash');
  check(tri <= 600, '预算：三段攻击牌 ≤ 600ms', tri);
  // 防御给搭档（星芒飞过去 + 盾）
  const guard = FLY + beatOf({ type: 'block', cause: 'card', src: 'p1', target: 'p2', delta: 5 });
  check(guard <= 600, '预算：给搭档加格挡 ≤ 600ms', guard);
  // 敌人出手：前摇 + 伏星翻开 + 格挡到账 + 三段
  const ed = (o) => dmg(Object.assign({ src: 'e1', target: 'p2', hits: 3 }, o));
  const enemy = WIND + beatOf({ type: 'enemyAct' }) + beatOf({ type: 'trapFlip', cause: 'trigger' }) + beatOf({ type: 'block', cause: 'trap', src: 'p1', target: 'p2', delta: 8 }) + 3 * beatOf(ed({}));
  check(enemy <= 900, '预算：敌人三段攻击 + 伏星 ≤ 900ms', enemy);
  const reveal = WIND + beatOf({ type: 'targetReveal' }) + 2 * beatOf(ed({ hits: 2 })) + beatOf({ type: 'status', key: 'weakNext', delta: 1, target: 'p1', src: 'e1' });
  check(reveal <= 900, '预算：凝视：？ 揭晓 + 两段 + 附带虚弱 ≤ 900ms', reveal);
  check(beatOf({ type: 'mark', cause: 'decay' }) === 0 && beatOf({ type: 'mark', cause: 'consume' }) === 0, '衰减 / 消耗不占节拍');
  check(beatOf({ type: 'draw' }) === 0 && beatOf({ type: 'intent' }) === 0 && beatOf({ type: 'phase' }) === 0, '与 fx 无关的事件节拍为 0');

  check(shakeLevel(dmg({ hpLoss: 0, blocked: 6 }), 40) === 0, '震屏：全挡住不震');
  check(shakeLevel(dmg({}), 40) === 1, '震屏：敌人普通掉血 = 轻抖');
  check(shakeLevel(dmg({ amount: 16, hpLoss: 16 }), 40) === 2, '震屏：敌人重击 = 震');
  check(shakeLevel(dmg({ hp: 0 }), 40) === 2, '震屏：打死 = 震');
  check(shakeLevel(dmg({ src: 'e1', target: 'p1' }), 75) === 2, '震屏：你掉血 = 震');
  check(shakeLevel(dmg({ src: 'e1', target: 'p1', amount: 24, hpLoss: 24 }), 75) === 3, '震屏：你挨重击 = 大震');
  check(isHeavy(dmg({ amount: 5, hpLoss: 5 }), 12) && !isHeavy(dmg({ amount: 5, hpLoss: 3 }), 75), '重击：按最大生命比例');

  check(statusShown({ key: 'vuln', delta: 2 }) && !statusShown({ key: 'vuln', delta: -1 }), '浮字：只出获得，不出每回合 −1');
  check(statusShown({ key: 'str', delta: -2 }) && statusShown({ key: 'lock', delta: null, value: 'p1' }) && !statusShown({ key: 'lock', value: null }), '浮字：力量减少、锁定例外');
  check(statusTone('str', 2) === 'buff' && statusTone('weak', 1) === 'debuff' && statusTone('plating', 3) === 'buff', '浮字：增益 / 减益着色');
  const o1 = numOffset(1, {}), o2 = numOffset(2, {}), o3 = numOffset(3, {}), o4 = numOffset(4, {});
  check(o1.x !== o2.x && o2.x !== o3.x && o1.y !== o3.y && o4.x === o1.x, '跳字：多段错开、三段一循环', [o1, o2, o3]);
  check(o1.x - 26 >= -40 && o3.x <= 70 && o3.y >= -80, '跳字：在胸口右上 70×80 区附近', [o1, o3]);
  check(cardFxKind({ type: 'attack' }) === 'slash' && cardFxKind({ type: 'skill' }) === 'cast' && cardFxKind({ type: 'attack', fx: 'shot' }) === 'shot', '卡 → 演出类型（缺省：攻击 = 斩击）');
  check(damageKind({ src: 'e1', kind: 'attack' }, 'slash') === 'impact' && damageKind({ src: 'p1', kind: 'thorns' }) === 'thorns', '敌人攻击 = 冲击；荆棘单列');
  check(markStars(2) === 2 && markStars(9) === 4 && markStars(0) === 0, '刻印星芒数 1–4');
  check(isEnemyRef('e3') && !isEnemyRef('p1') && !isEnemyRef('p1#t0') && !isEnemyRef(null), 'isEnemyRef');
}

/* ======================= ⑥ index：假 DOM 全事件空跑 ======================= */
await (async () => {
  const env = fakeEnv();
  const sc = scene(PLAN, '1P');
  const efig = { e1: enemyFig(sc.eslots[0], 'M'), e2: enemyFig(sc.eslots[1], 'S') };
  const world = new env.El('div'), ui = new env.El('div');
  const anchor = (ref, part) => {
    if (ref.indexOf('#') > 0) { const r = sc.players[ref.slice(0, 2)].traps[+ref.slice(4)]; return { x: r.cx, y: r.cy }; }
    const f = sc.players[ref] || efig[ref];
    if (!f) return null;
    return part === 'head' ? { x: f.head.x, y: f.head.y } : part === 'foot' ? { x: f.x, y: f.y } : { x: f.chest.x, y: f.chest.y };
  };
  const ctx = {
    dom: { stage: new env.El('div'), world, ui },
    services: { anchor, figOf: (ref) => sc.players[ref] || efig[ref] || null },
    data: {
      CARDS: {
        strike: { id: 'strike', name: '打击', type: 'attack' },
        starfall: { id: 'starfall', name: '星落斩', type: 'attack' },
        aim: { id: 'aim', name: '定位射击', type: 'attack', fx: 'shot' },
        defend: { id: 'defend', name: '防御', type: 'skill' },
        guard: { id: 'guard', name: '护星', type: 'trap' },
      },
      KEYWORDS: { str: { name: '力量' }, vuln: { name: '易伤' }, weak: { name: '虚弱' }, weakNext: { name: '虚弱' }, block: { name: '格挡' } },
    },
    rules: { keyword: () => ({ name: '' }) },
    emit() {}, on() { return () => {}; }, dispatch() {},
  };
  const errs = globalThis.__errors = [];
  const fx = createFx({ env, enabled: true });
  fx.mount(ctx);
  const layer = world.children[0];
  check(layer && layer.className === 'ts-fx' && ui.children.length === 0, 'index：mount 只建 ts-fx（world）一层（界面闪光归 hud，契约 LAYERS）');
  const state = {
    players: { p1: { id: 'p1', maxHp: 75 }, p2: { id: 'p2', maxHp: 75 } },
    enemies: [{ id: 'e1', maxHp: 40 }, { id: 'e2', maxHp: 12 }],
  };
  const vm = { speed: 1, scene: sc, state, local: 'p1', partner: 'p2' };

  const seq = [
    // 露缇亚：星落斩打 e1（斩击 + 刻印 2）
    { type: EV.CARD_PLAY, pid: 'p1', uid: 'c9', id: 'starfall', target: 'e1', cost: 1 },
    { type: EV.ENERGY, pid: 'p1', value: 2, max: 3 },
    { type: EV.DAMAGE, src: 'p1', target: 'e1', amount: 5, blocked: 0, hpLoss: 5, hp: 35, block: 0, hit: 1, hits: 1, kind: 'attack' },
    { type: EV.MARK, target: 'e1', color: 'p1', delta: 2, value: 2, by: 'p1', cause: 'card' },
    { type: EV.CARD_MOVE, pid: 'p1', uid: 'c9', id: 'starfall', to: 'discard' },
    // 诺瓦：定位射击引爆（爆点 + 消耗 + 回响 + 弹道）
    { type: EV.CARD_PLAY, pid: 'p2', uid: 'c20', id: 'aim', target: 'e1', cost: 0 },
    { type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 2, bonus: 6 },
    { type: EV.MARK, target: 'e1', color: 'p1', delta: -2, value: 0, by: 'p2', cause: 'consume' },
    { type: EV.MARK, target: 'e1', color: 'p2', delta: 1, value: 1, by: 'p2', cause: 'echo' },
    { type: EV.DAMAGE, src: 'p2', target: 'e1', amount: 9, blocked: 2, hpLoss: 7, hp: 28, block: 0, hit: 1, hits: 1, kind: 'attack' },
    { type: EV.STATUS, target: 'e1', key: 'vuln', delta: 1, value: 1, src: 'p2' },
    { type: EV.CARD_MOVE, pid: 'p2', uid: 'c20', id: 'aim', to: 'discard' },
    // 防御给搭档、施放微光
    { type: EV.CARD_PLAY, pid: 'p1', uid: 'c5', id: 'defend', target: 'p2', cost: 1 },
    { type: EV.BLOCK, target: 'p2', delta: 5, value: 5, src: 'p1', cause: 'card' },
    { type: EV.CARD_MOVE, pid: 'p1', uid: 'c5', id: 'defend', to: 'discard' },
    // 盖伏星
    { type: EV.CARD_PLAY, pid: 'p1', uid: 'c8', id: 'guard', target: 'p2', cost: 1, slot: 0 },
    { type: EV.TRAP_SET, by: 'p1', owner: 'p2', slot: 0, uid: 'c8', id: 'guard' },
    { type: EV.CARD_MOVE, pid: 'p1', uid: 'c8', id: 'guard', to: 'trap' },
    // 敌方回合：e1 凝视：？ 揭晓 → 伏星翻开 → 三段攻击 p2（第一段被格挡吃掉一部分）
    { type: EV.PHASE, phase: 'enemy' },
    { type: EV.ENEMY_ACT, eid: 'e1', move: 'm', label: '扑击', kind: 'attack' },
    { type: EV.TARGET_REVEAL, eid: 'e1', target: 'p2' },
    { type: EV.TRAP_FLIP, owner: 'p2', slot: 0, uid: 'c8', id: 'guard', by: 'p1', cause: 'trigger', src: 'e1' },
    { type: EV.BLOCK, target: 'p2', delta: 8, value: 13, src: 'p1', cause: 'trap' },
    { type: EV.TRAP_CLEAR, owner: 'p2', slot: 0, uid: 'c8', id: 'guard', by: 'p1' },
    { type: EV.CARD_MOVE, pid: 'p1', uid: 'c8', id: 'guard', to: 'discard', from: 'p2#t0' },
    { type: EV.DAMAGE, src: 'e1', target: 'p2', amount: 9, blocked: 9, hpLoss: 0, hp: 75, block: 4, hit: 1, hits: 3, kind: 'attack' },
    { type: EV.DAMAGE, src: 'e1', target: 'p2', amount: 9, blocked: 4, hpLoss: 5, hp: 70, block: 0, hit: 2, hits: 3, kind: 'attack' },
    { type: EV.DAMAGE, src: 'e1', target: 'p2', amount: 30, blocked: 0, hpLoss: 30, hp: 40, block: 0, hit: 3, hits: 3, kind: 'attack' },
    { type: EV.INTENT, eid: 'e1', intent: null },
    { type: EV.ENEMY_ACT_END, eid: 'e1' },
    // e2 孢爆：死亡被动从 e2 飞向 p1
    { type: EV.DEATH, target: 'e2' },
    { type: EV.STATUS, target: 'p1', key: 'weakNext', delta: 1, value: 1, src: 'e2' },
    { type: EV.STATUS, target: 'p1', key: 'vuln', delta: -1, value: 0 },
    { type: EV.MARK, target: 'e1', color: 'p2', delta: -1, value: 0, by: null, cause: 'decay' },
    // 倒下 → 星魂之助 → 唤醒
    { type: EV.DOWN, pid: 'p2' },
    { type: EV.SOUL_AID, pid: 'p2', kind: 'guard', target: 'p1', amount: 3 },
    { type: EV.BLOCK, target: 'p1', delta: 3, value: 3, src: 'p2', cause: 'soul' },
    { type: EV.SOUL_AID, pid: 'p2', kind: 'mark', target: 'e1', amount: 1 },
    { type: EV.MARK, target: 'e1', color: 'p2', delta: 1, value: 1, by: 'p2', cause: 'soul' },
    { type: EV.REVIVE, pid: 'p2', by: 'p1', hp: 15, cost: 2 },
    { type: EV.TRAP_FLIP, owner: 'p1', slot: 1, uid: 'c7', id: 'guard', by: 'p2', cause: 'fallback' },
    { type: EV.STATUS, target: 'e1', key: 'str', delta: 2, value: 2, src: 'e2' },
    { type: EV.INTENT_BROKEN, eid: 'e1', from: 'a', to: 'b' },
    { type: EV.VICTORY, turn: 3 },
  ];

  // 像控制器一样串行：play → 等节拍
  let worst = 0, badBeat = null, cardFx = null, sawHurt = false;
  for (const ev of seq) {
    if (ev.type === EV.CARD_PLAY) cardFx = cardFxKind(ctx.data.CARDS[ev.id]);
    const expect = beatOf(ev, ev.type === EV.DAMAGE && ev.src && ev.src[0] === 'p' ? cardFx : null);
    if (ev.type === EV.CARD_MOVE) cardFx = null;
    const p = fx.play(ev, vm);
    let done = false; p.then(() => { done = true; });
    await flushMicro();
    const t0 = env.time();
    let guard = 0;
    while (!done && guard < 3000) { env.advance(1); guard++; if (guard % 8 === 0) await flushMicro(); }
    await flushMicro();
    const took = env.time() - t0;
    if (!done || Math.abs(took - expect) > 9) badBeat = badBeat || { type: ev.type, took, expect, done };
    worst = Math.max(worst, took);
    // 跳字时长落到五档（t5 700）后，后面的事件会把这枚池化的掉血数复用掉：在它活着的时候记一笔（UI 动效统一 2026-11-21）
    if (!sawHurt && layer.children.some((c) => /is-hurt/.test(c.className))) sawHurt = true;
  }
  check(!badBeat, 'index：每个事件的节拍 = beatOf / speed（±9ms）', badBeat);
  check(errs.length === 0, 'index：全事件空跑无错误', errs);

  const nums = layer.children.filter((c) => /ts-fx-num/.test(c.className)).length;
  check(nums > 0 && layer.children.some((c) => /ts-fx-slash/.test(c.className)) && layer.children.some((c) => /ts-fx-beam/.test(c.className)), 'index：放出了跳字、斩击、弹道', nums);
  check(layer.children.some((c) => /ts-fx-flip/.test(c.className)) && layer.children.some((c) => /ts-fx-glint/.test(c.className)), 'index：放出了伏星翻开、刻印星芒');
  check(env.draws > 0 && layer.children[0].tagName === 'canvas', 'index：画布粒子画过（画布在层的最底下）', env.draws);
  const blockNum = layer.children.find((c) => /is-block/.test(c.className));
  check(blockNum && blockNum.children[0].textContent === '格挡', 'index：格挡数带"格挡"小字');
  check(sawHurt, 'index：玩家掉血用 is-hurt');

  // 播完：零动画、零循环、零计时器
  env.advance(2500); await flushMicro();
  const a1 = fx.active();
  check(a1.anims === 0 && a1.particles === 0 && a1.travelers === 0 && a1.timers === 0 && !a1.loop && !a1.raf, 'index：尾巴播完后零动画 / 零粒子 / 零循环 / 零计时器', a1);
  check(env.rafs.size === 0 && env.timeouts.size === 0 && env.anims.size === 0, 'index：环境里没有残留的 rAF / setTimeout / 动画', [env.rafs.size, env.timeouts.size, env.anims.size]);
  const canvas = layer.children[0];
  check(canvas.style.visibility === 'hidden', 'index：画布在粒子播完后隐藏');
  const divs = layer.children.filter((c) => c.tagName === 'div');
  const hidden = divs.length > 10 && divs.every((c) => c.style.display === 'none');
  check(hidden, 'index：池化元素全部还回（display: none）');
  const w0 = fx.stats.writes, sw0 = env.styleWrites, f0 = fx.stats.frames;
  fx.update(vm); fx.update(vm);
  env.advance(2000); await flushMicro();
  check(fx.stats.writes === w0 && env.styleWrites === sw0 && fx.stats.frames === f0, 'index：静止 2 秒 writes / 样式写入 / 帧数都不增长', [fx.stats.writes - w0, env.styleWrites - sw0, fx.stats.frames - f0]);
  let idled = false; fx.idle().then(() => { idled = true; }); await flushMicro();
  check(idled, 'index：idle() 在空闲时立即 resolve');

  // speed 0：不放任何演出
  const created0 = env.created;
  const r0 = fx.play(seq[2], Object.assign({}, vm, { speed: 0 }));
  check(env.created === created0 && fx.active().anims === 0 && r0 === fx.play({ type: 'draw' }, vm), 'index：speed 0 不放演出、直接返回已完成的 Promise');

  // 2 倍速：节拍减半
  {
    const p = fx.play(seq[2], Object.assign({}, vm, { speed: 2 }));
    let d = false; p.then(() => { d = true; });
    const t0 = env.time();
    while (!d && env.time() - t0 < 1000) { env.advance(1); if ((env.time() - t0) % 4 === 0) await flushMicro(); }
    check(d && near(env.time() - t0, T.hit / 2, 5), 'index：speed 2 时命中节拍减半', env.time() - t0);
  }

  // 隐藏：引爆放到一半切走 → 动画暂停、节拍冻结；切回续上
  {
    env.advance(1500); await flushMicro();
    const ev = { type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 4, bonus: 12 };
    const p = fx.play(ev, vm);
    let d = false; p.then(() => { d = true; });
    env.advance(40); await flushMicro();
    env.setHidden(true);
    const a = fx.active();
    const allPaused = env.anims.size > 0 && [...env.anims].every((x) => x.playState === 'paused');
    check(a.paused && !a.raf && env.timeouts.size === 0 && allPaused, 'index：页面隐藏 → 动画暂停、帧循环与计时器取消', a);
    env.advance(3000); await flushMicro();
    check(!d && fx.active().anims > 0, 'index：隐藏期间节拍不结束、特效不播完');
    env.setHidden(false);
    const t0 = env.time();
    while (!d && env.time() - t0 < 1000) { env.advance(1); if ((env.time() - t0) % 4 === 0) await flushMicro(); }
    check(d && near(env.time() - t0, T.detonate - 40, 6), 'index：切回后从暂停处续上', env.time() - t0);
    env.advance(2000); await flushMicro();
    check(!fx.active().loop && env.rafs.size === 0, 'index：续上后照常播完即停');
  }

  // 引爆两套（v1.8，director.DET）：配合引爆之后那段 = 大号跳字 × 1.2 + 顿帧 / 命中档下限 3 档（stage 经 services 读）；自爆之后 = 小号跳字、浮签小号；只算紧跟引爆的那一段
  {
    env.advance(2500); await flushMicro();
    const runEv = async (ev) => { const p = fx.play(ev, vm); let d = false; p.then(() => { d = true; }); let g = 0; while (!d && g < 3000) { env.advance(1); g++; if (g % 8 === 0) await flushMicro(); } };
    const dmg = (src) => ({ type: EV.DAMAGE, src, target: 'e1', amount: 9, blocked: 0, hpLoss: 9, hp: 20, block: 0, hit: 1, hits: 1, kind: 'attack' });
    const numOf = (re) => layer.children.filter((c) => /ts-fx-num/.test(c.className) && re.test(c.className)).length;
    const sv = ctx.services;
    await runEv({ type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 3 });
    check(sv.vfxTierMin(dmg('p2')) === 3 && sv.vfxStopMin(dmg('p2')) >= 120 && sv.vfxTierMin(dmg('p1')) === 0, 'index：配合引爆之后那段伤害命中档 / 顿帧下限 3 档（只认同一出手者）', [sv.vfxTierMin(dmg('p2')), sv.vfxStopMin(dmg('p2'))]);
    await runEv(dmg('p2'));
    check(numOf(/is-det-co/) === 1 && sv.vfxTierMin(dmg('p2')) === 0, 'index：配合引爆之后跳字大号（is-det-co），用掉就清', numOf(/is-det-co/));
    env.advance(2500); await flushMicro();
    await runEv({ type: EV.DETONATE, by: 'p1', target: 'e1', color: 'p1', layers: 2 });
    check(layer.children.some((c) => /is-label/.test(c.className) && /is-small/.test(c.className) && /ts-p1/.test(c.className)), 'index：自爆的"引爆 ×N"浮签用小号');
    check(sv.vfxTierMin(dmg('p1')) === 0 && sv.vfxStopMin(dmg('p1')) === 0, 'index：自爆之后不抬命中档');
    await runEv(dmg('p1'));
    check(numOf(/is-det-self/) === 1, 'index：自爆之后跳字小号（is-det-self）');
    env.advance(2500); await flushMicro();
  }

  {
    await fx.play({ type: 'thornsHit', pid: 'p1', eid: 'e1', dmg: 5 }, vm);
    const label = layer.children.find((c) => /is-label/.test(c.className) && [...c.children].some((s) => s.textContent === '荆棘回刺'));
    check(!!label, '反击时在出手者身旁标出荆棘回刺');
    env.advance(2500); await flushMicro();
  }

  // v1.8 迎击：对撞点跳"迎击 −N"（格挡色），节拍 220 ms
  {
    const p = fx.play({ type: 'intercept', pid: 'p2', eid: 'e1', dmg: 5 }, vm);
    let d = false; p.then(() => { d = true; });
    const lab = layer.children.find((c) => /ts-fx-num/.test(c.className) && /is-block/.test(c.className) && c.children[0] && c.children[0].textContent === '迎击');
    check(!!lab && lab.children[1] && lab.children[1].textContent === '−5', 'index：迎击跳"迎击 −N"（格挡色）', lab && lab.children[1] && lab.children[1].textContent);
    const t0 = env.time(); while (!d && env.time() - t0 < 1000) { env.advance(1); if ((env.time() - t0) % 4 === 0) await flushMicro(); }
    check(d && near(env.time() - t0, 220, 6), 'index：迎击节拍 220 ms', env.time() - t0);
    env.advance(2500); await flushMicro();
  }

  // fx 慢放 4 倍：节拍 ×4，在播的动画跟着变慢
  {
    fx.setSlowmo(4);
    const p = fx.play(seq[2], vm);
    let d = false; p.then(() => { d = true; });
    const rates = [...env.anims].map((x) => x.playbackRate);
    check(rates.length > 0 && rates.every((r) => r === 0.25), 'index：慢放时新动画 playbackRate = 1/4', rates);
    const t0 = env.time();
    while (!d && env.time() - t0 < 2000) { env.advance(1); if ((env.time() - t0) % 4 === 0) await flushMicro(); }
    check(d && near(env.time() - t0, T.hit * 4, 6), 'index：慢放 4 倍时命中节拍 ×4', env.time() - t0);
    fx.setSlowmo(1);
    env.advance(4000); await flushMicro();
  }

  // 池上限：短时间 40 段伤害，跳字元素不超过 32 个
  {
    for (let i = 0; i < 40; i++) fx.play(Object.assign({}, seq[2], { hit: i + 1 }), vm);
    const n = layer.children.filter((c) => /ts-fx-num/.test(c.className)).length;
    check(n <= 32, 'index：跳字池封顶 32', n);
    check(errs.length === 0, 'index：池满复用不报错', errs);
    env.advance(3000); await flushMicro();
    check(fx.active().anims === 0, 'index：被复用的旧动画也正确结束计数', fx.active());
  }

  // 清场：弹道的命中落点还没落（延时中），clear 后节拍立刻结束、不再落迟到的跳字
  {
    fx.play(seq[5], vm);   // cardPlay aim → cur.fx = shot
    const before = layer.children.filter((c) => /ts-fx-num/.test(c.className) && c.style.display === 'block').length;
    const p = fx.play(seq[9], vm);
    let d = false; p.then(() => { d = true; });
    env.advance(10);
    fx.clear(); await flushMicro();
    check(d, 'index：clear 让等待中的节拍立即结束');
    env.advance(200); await flushMicro();
    const after = layer.children.filter((c) => /ts-fx-num/.test(c.className) && c.style.display === 'block').length;
    check(after === before, 'index：clear 后不落迟到的命中跳字', [before, after]);
    env.advance(500); await flushMicro();
    const a = fx.active();
    check(a.anims === 0 && !a.loop && a.timers === 0, 'index：clear 后回到空闲', a);
  }

  // 缺锚点（stage 还没挂服务、也没有 scene）：不报错、照样给节拍
  {
    const bare = Object.assign({}, vm, { scene: null });
    const saved = ctx.services; ctx.services = {};
    const p = fx.play({ type: EV.DAMAGE, src: 'e9', target: 'e9', amount: 3, blocked: 0, hpLoss: 3, hp: 1, block: 0, hit: 1, hits: 1, kind: 'attack' }, bare);
    ctx.services = saved;
    check(p instanceof Promise && errs.length === 0, 'index：找不到锚点时跳过特效、不报错');
    env.advance(500); await flushMicro();
  }

  // ?fx=0：整体关闭
  {
    const env2 = fakeEnv(); env2.win.location.search = '?enc=E1&fx=0';
    const fx2 = createFx({ env: env2 });
    const w2 = new env2.El('div');
    fx2.mount(Object.assign({}, ctx, { dom: { world: w2, ui: new env2.El('div') } }));
    const c0 = env2.created;
    fx2.play(seq[2], vm);
    check(!fx2.enabled() && env2.created === c0, 'index：?fx=0 时不放任何特效');
    fx2.destroy();
  }

  // mount 之前就设了慢放：DOM 动画也要跟上
  {
    const env3 = fakeEnv();
    const fx3 = createFx({ env: env3, enabled: true });
    fx3.setSlowmo(2);
    fx3.mount(Object.assign({}, ctx, { dom: { world: new env3.El('div'), ui: new env3.El('div') } }));
    fx3.play(seq[2], vm);
    const rs = [...env3.anims].map((x) => x.playbackRate);
    check(rs.length > 0 && rs.every((r) => r === 0.5), 'index：mount 前设的慢放对 DOM 动画也生效', rs);
    fx3.destroy();
    check(env3.rafs.size === 0 && env3.anims.size === 0, 'index：销毁时取消在播的动画与帧循环', [env3.rafs.size, env3.anims.size]);
  }

  // 凛的冰系状态（特效美术 2026-11-23）：没有 GPU 舞台（世界层不在画）时走 DOM 回退——冻伤霜斑 / 冻结冰壳 / 霜铠冰片；值不变零写入，清掉就收起
  {
    const st2 = { players: { p1: { id: 'p1', maxHp: 75, armor: 3 }, p2: { id: 'p2', maxHp: 75 } }, enemies: [{ id: 'e1', maxHp: 40, alive: true, frost: 5, frozen: 1 }, { id: 'e2', maxHp: 12, alive: true }] };
    const vm2 = Object.assign({}, vm, { state: st2 });
    fx.update(vm2);
    const sh = fx.iceShown();
    check(sh.length === 2 && sh.some((u) => u.ref === 'e1' && u.spots === 3 && u.frozen === 1) && sh.some((u) => u.ref === 'p1' && u.plates === 2), 'index：冰系状态 DOM 回退（冻伤 5 层 = 3 处霜斑 + 冻结冰壳；霜铠 3 层 = 2 片）', sh);
    const w1 = fx.stats.writes, s1 = env.styleWrites;
    fx.update(vm2); fx.update(vm2);
    check(fx.stats.writes === w1 && env.styleWrites === s1, 'index：冰系状态值不变时零写入', [fx.stats.writes - w1, env.styleWrites - s1]);
    st2.enemies[0].frost = 0; st2.enemies[0].frozen = 0; fx.update(vm2);
    check(fx.iceShown().length === 1, 'index：冻伤 / 冻结清掉后敌人的回退收起', fx.iceShown());
    st2.players.p1.armor = 0; fx.update(vm2);
    check(fx.iceShown().length === 0, 'index：霜铠清掉后收起');
  }

  // 凛换到哪个席位，备用路径的剑弧刃口 / 施法环都取冰色类（is-ice），不取席位色 ts-p1 / ts-p2（审核_凛特效卡面演员_1123 第 7 项）
  for (const seat of ['p1', 'p2']) {
    const env4 = fakeEnv(), w4 = new env4.El('div');
    const fx4 = createFx({ env: env4, enabled: true });
    const chars = seat === 'p1' ? { p1: 'rin', p2: 'gunner' } : { p1: 'lutia', p2: 'rin' };
    fx4.mount(Object.assign({}, ctx, { dom: { world: w4, ui: new env4.El('div') }, config: { chars } }));
    const lay = w4.children[0];
    fx4.play({ type: EV.CARD_PLAY, pid: seat, uid: 'r1', id: 'defend', target: seat, cost: 1 }, vm);
    fx4.play({ type: EV.CARD_MOVE, pid: seat, uid: 'r1', id: 'defend', to: 'discard' }, vm);
    fx4.play({ type: EV.CARD_PLAY, pid: seat, uid: 'r2', id: 'strike', target: 'e1', cost: 1 }, vm);
    fx4.play({ type: EV.DAMAGE, src: seat, target: 'e1', amount: 6, blocked: 0, hpLoss: 6, hp: 30, block: 0, hit: 1, hits: 1, kind: 'attack' }, vm);
    const ring = lay.children.find((c) => /ts-fx-ring/.test(c.className)), slash = lay.children.find((c) => /ts-fx-slash/.test(c.className));
    check(ring && slash && /is-ice/.test(ring.className) && /is-ice/.test(slash.className) && !/ts-p[12]/.test(ring.className + slash.className),
      'index：凛坐 ' + seat + ' 时备用路径的施法环 / 剑弧取冰色', [ring && ring.className, slash && slash.className]);
    fx4.destroy();
  }

  // 销毁：撤层、撤监听
  fx.destroy();
  check(world.children.length === 0 && ui.children.length === 0, 'index：destroy 撤掉两层');
  check((env.lis.doc.visibilitychange || []).length === 0 && (env.lis.win.resize || []).length === 0, 'index：destroy 撤掉监听');
  check(env.rafs.size === 0, 'index：destroy 后没有 rAF');
  void worst;
})();

/* ======================= ⑦ GPU 冰火并存 & clear() 重置缓存 ======================= */
{
  const env = fakeEnv();
  const unitCalls = [];
  const cueThemes = [];
  let clearUnitsCalled = 0;
  const prevStage = globalThis.__tsStage;
  globalThis.__tsStage = {
    ok: true,
    disposed: false,
    world: { active: () => false, clearNums() {} },
    vfx: {
      q: { k: 1 },
      palette: {
        ink: [0.1, 0.1, 0.2], star0: [1, 1, 1], star1: [0.5, 0.9, 1], star2: [0.3, 0.7, 1],
        starDeep: [0.1, 0.3, 0.6], starGold: [1, 0.8, 0.3], ice1: [0.7, 0.95, 1], ice2: [0.4, 0.8, 1], ice3: [0.2, 0.5, 0.8],
        fire1: [1, 0.9, 0.5], fire2: [1, 0.5, 0.2], fire3: [0.9, 0.2, 0.2], fire4: [0.6, 0.1, 0.2],
        hit: [1, 1, 1], neutral: [0.8, 0.8, 0.9], slash: [1, 0.9, 0.7], slashD: [0.7, 0.5, 0.3],
        p1: [0.4, 0.8, 1], p1D: [0.2, 0.4, 0.7], p2: [1, 0.5, 0.3], p2D: [0.7, 0.2, 0.1],
      },
      setAnchor() {},
      setScale() {},
      setUnit(id, st) { unitCalls.push({ id, st: st ? { ...st } : null }); return !!st; },
      clear() {},
      clearUnits() { clearUnitsCalled++; },
      group() { return 1; },
      groupLive() { return 0; },
      spawn() {},
      cue(c) { if (c && c.theme) cueThemes.push(c.theme); },
      ignite() {},
      rim() {},
    },
    kick() {},
    light() {},
  };
  try {
    let curChars = { p1: 'lutia', p2: 'gunner' };
    const ctx5 = {
      dom: { stage: new env.El('div'), world: new env.El('div'), ui: new env.El('div') },
      config: () => ({ chars: curChars }),
      services: {},
      data: { CARDS: { strike: { id: 'strike', name: '打击', type: 'attack', char: 'any' } }, KEYWORDS: {} },
      rules: {},
      emit() {}, on() { return () => {}; }, dispatch() {},
    };
    const fx5 = createFx({ env, enabled: true });
    fx5.mount(ctx5);
    const vmLow = {
      speed: 1,
      scene: scene(PLAN, '1P'),
      local: 'p1',
      partner: 'p2',
      state: {
        rules: {},
        players: {
          p1: { id: 'p1', name: '露缇亚', maxHp: 75, block: 0, vuln: 0, weak: 0, armor: 2 },
          p2: { id: 'p2', name: '菲尔', maxHp: 75, block: 0, vuln: 0, weak: 0, armor: 0 },
        },
        enemies: [{ id: 'e1', alive: true, maxHp: 40, burn: 3, frost: 4, frozen: 0, marks: { p1: 0, p2: 0 }, vuln: 0, weak: 0, block: 0 }],
      },
    };
    fx5.update(vmLow);
    const e1Call = unitCalls.find((x) => x.id === 'e1' && x.st);
    const p1Call = unitCalls.find((x) => x.id === 'p1' && x.st);
    check(!!e1Call && e1Call.st.burn === 3 && e1Call.st.frost === 4 && fx5.iceShown().length === 0,
      'low 画质（world_ui.active() === false）且 GPU 激活时仍同步传 burn 与 frost，不走 DOM 回退', e1Call && e1Call.st);
    check(!!p1Call && p1Call.st.armor === 2, 'low 画质且 GPU 激活时同步传 armor', p1Call && p1Call.st);

    // clear() 清空 charCache / knownUnits / gsv.clearUnits()，换角色不串台
    fx5.play({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', cost: 1 }, vmLow);
    fx5.clear();
    check(clearUnitsCalled >= 1, 'fx.clear() 调用 gsv.clearUnits()', clearUnitsCalled);
    curChars = { p1: 'rin', p2: 'lutia' };
    const vmSwapped = {
      ...vmLow,
      state: {
        ...vmLow.state,
        rules: { rinPid: 'p1' },
        players: {
          p1: { id: 'p1', name: '凛', maxHp: 75, block: 0, vuln: 0, weak: 0, armor: 2 },
          p2: { id: 'p2', name: '露缇亚', maxHp: 75, block: 0, vuln: 0, weak: 0, armor: 0 },
        },
      },
    };
    fx5.update(vmSwapped);
    fx5.play({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c2', id: 'strike', target: 'e1', cost: 1 }, vmSwapped);
    check(cueThemes.length >= 2 && cueThemes[0] !== 'ice' && cueThemes[cueThemes.length - 1] === 'ice',
      'fx.clear() 后 p1 从露缇亚换为凛不再读脏 charCache', cueThemes);
    fx5.destroy();
  } finally {
    globalThis.__tsStage = prevStage;
  }
}

if (process.env.FX_TEST_SELFCHECK === '1') check(false, '自检：这一条应当 FAIL');
console.log((fails ? 'FAILED ' : 'ALL PASS ') + passes + ' pass, ' + fails + ' fail');
process.exit(fails ? 1 : 0);
