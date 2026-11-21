/* 剧情播放器（DOM）：程序舞台 + 立绘站位 / 进退场 / 表情切换 + 对话框（逐字、快进、跳过、回看）+ 过场插画页 + 标题卡 + 选择支 + 结局投票。
 * 脚本推进在 script.js（纯函数）；进度同步走局内指令（cmds.js：storyDone / storyVote / storyEnd / storyForce），本文件只负责"怎么演"。
 * 全部动画一次性（WAAPI / CSS transition，不写无限循环、不挂 rAF）；快进是一串一次性 setTimeout，遇到选择 / 结局 / 段末即停。
 * 测试属性：根 [data-ts=story][data-id][data-kind]；推进 [data-ts=storyNext]（点根元素任意空白处、空格 / Enter / → 同效）；
 *   整段跳过 [data-ts=storySkip]（两步确认：第一次变"确认跳过"）；选项 [data-ts=storyOpt][data-k]；结局 [data-ts=storyEnd][data-pid][data-k]；
 *   回看 [data-ts=storyLog]（L / ↑）；快进 [data-ts=storyFast]（F，再按停）；主机代跳 [data-ts=storyForce]。 */
import { createScript } from './script.js';
import { createBox, bustInner } from './dialog.js';
import { setSVG } from './sets.js';
import { artOf, speakerName, NPC, isChar } from './assets.js';
import { ENDING_NAME } from './gate.js';
import { story as sound } from '../audio/index.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MO = { t2: 160, t3: 240, t4: 400, t5: 700 };
const EASE = { enter: 'cubic-bezier(0.16, 0.84, 0.3, 1)', exit: 'cubic-bezier(0.5, 0, 0.84, 0.3)' };
const LOG_PER = 7;
import { STORY_META } from './settings.js';
export { STORY_META };

function anim(el, kf, o) { try { return el && el.animate ? el.animate(kf, o) : null; } catch (e) { return null; } }
function reduced(win) { try { return !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }

/**
 * @param {Object} o
 *   doc, host（挂载容器：#rn-stage）, gate（storyAt 的结果）, ctx（gate.storyCtx）, run（当前局，只读）
 *   net { on, me: 'p1'|'p2', host: bool }   局域网（单人时 on = false，本机代表两人）
 *   cmd(c)                                  发局内指令（A.cmd）
 *   names { p1, p2 }
 * @returns { el, sync(run), next(), skip(), key(e), act(name, arg), destroy(), info() }
 */
export function createPlayer(o) {
  const { doc, host, gate } = o;
  const win = doc.defaultView;
  const ctx = o.ctx;
  const sm = createScript(gate.beat.steps, ctx);
  const me = o.net && o.net.on ? o.net.me : null;
  const total = estimate(gate.beat.steps, ctx);
  let node = null, dead = false, localDone = false, armed = 0, fastT = 0, fast = false, logOn = false, logPg = 0, revealShown = false, endingRevealed = null;
  let curSet = null, castNow = { L: null, R: null, C: null }, facesNow = {}, lastSpeaker = null;

  const el = doc.createElement('div');
  el.className = 'st-layer';
  el.setAttribute('data-ts', 'story');
  el.setAttribute('data-id', gate.id);
  el.innerHTML = `<div class="st-scene"><div class="st-setwrap"></div><div class="st-cast">${['L', 'C', 'R'].map((k) => `<div class="st-actor" data-slot="${k}"><div class="st-fig"></div></div>`).join('')}</div><div class="st-cut" hidden><div class="st-cutin"></div></div></div>
<div class="st-where" aria-hidden="true"></div>
<div class="st-title" hidden><b></b><i></i></div>
<div class="st-panel" hidden></div>
<div class="st-ctrl"><button type="button" class="ui-b2 ui-on-dark st-cb" data-act="storyLog" data-ts="storyLog" title="回看最近的台词（L）"><span>回看</span></button><button type="button" class="ui-b2 ui-on-dark st-cb" data-act="storyFast" data-ts="storyFast" title="快进到下一个选择（F，再按停）"><span>快进</span></button><button type="button" class="ui-b2 ui-on-dark st-cb" data-act="storySkip" data-ts="storySkip" title="跳过这一段（Esc，再按一次确认）"><span>跳过</span></button><button type="button" class="ui-b2 ui-on-dark st-cb" data-act="settings" title="设置"><span>设置</span></button></div>
<div class="st-log ui-p1" hidden></div>`;
  const $ = (s) => el.querySelector(s);
  const setwrap = $('.st-setwrap'), cutEl = $('.st-cut'), cutIn = $('.st-cutin'), titleEl = $('.st-title'), panel = $('.st-panel'), logEl = $('.st-log'), whereEl = $('.st-where');
  const box = createBox(doc, { pos: 'bottom', bust: false });
  const nextBtn = doc.createElement('button');
  nextBtn.type = 'button'; nextBtn.className = 'st-next'; nextBtn.setAttribute('data-act', 'storyNext'); nextBtn.setAttribute('data-ts', 'storyNext'); nextBtn.title = '继续（点击 / 空格）';
  nextBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5L16 12L8 19"/></svg>';
  box.el.appendChild(nextBtn);
  el.appendChild(box.el);
  // 挂在 #rn-scr 之后、覆盖层之前：设置 / 牌组覆盖层仍盖在剧情上面
  const ovl = host.querySelector('#rn-ovl');
  if (ovl) host.insertBefore(el, ovl); else host.appendChild(el);
  anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: MO.t4, easing: EASE.enter });
  try { sound.open(); } catch (e) { /* 声音不拦剧情 */ }
  whereEl.textContent = gate.beat.where || '';
  el.addEventListener('click', (e) => {
    if (dead) return;
    if (e.target.closest('[data-act],[data-off],button,.st-log,.st-panel')) return;
    next();
  });

  /* ---------- 舞台 ---------- */
  function setScene(key, push) {
    const k = key || gate.beat.set || 'path';
    if (k === curSet && !push) return;
    curSet = k;
    setwrap.innerHTML = setSVG(k);
    if (!reduced(win)) anim(setwrap, [{ opacity: 0.4 }, { opacity: 1 }], { duration: MO.t4, easing: EASE.enter });
  }
  function slotOf(who) { for (const k of ['L', 'R', 'C']) if (castNow[k] === who) return k; return null; }
  function seatOf(who) { return who === ctx.chars.p1 ? 'p1' : who === ctx.chars.p2 ? 'p2' : null; }
  function visible(who) { if (!who || who === 'narr' || who === 'boss') return false; if (isChar(who)) return true; const n = NPC[who]; return !!(n && (n.img || (n.sil && n.sil !== 'voice'))); }
  function figHTML(who, face) {
    const n = NPC[who];
    return bustInner(who, face) + (n && n.holo ? '<i class="st-holo"></i>' : '');
  }
  function applyCast(speaker) {
    const want = sm.stage.cast;
    for (const k of ['L', 'R', 'C']) {
      const who = visible(want[k]) ? want[k] : null, slot = el.querySelector(`.st-actor[data-slot="${k}"]`), fig = slot.firstChild;
      const face = who ? sm.stage.faces[who] || null : null;
      if (who !== castNow[k]) {
        castNow[k] = who; facesNow[k] = face;
        if (who) {
          fig.innerHTML = figHTML(who, face);
          slot.className = 'st-actor is-in' + (NPC[who] && NPC[who].big ? ' is-big' : '') + (seatOf(who) ? ' ts-' + seatOf(who) : '');
          slot.setAttribute('data-who', who);
          const dx = k === 'L' ? -40 : k === 'R' ? 40 : 0;
          if (!reduced(win)) anim(slot, [{ opacity: 0, transform: `translateX(${dx}px)` }, { opacity: 1, transform: 'translateX(0px)' }], { duration: MO.t4, easing: EASE.enter });
        } else {
          slot.className = 'st-actor'; slot.removeAttribute('data-who');
          fig.innerHTML = '';
        }
      } else if (who && face !== facesNow[k]) {
        facesNow[k] = face;
        fig.innerHTML = figHTML(who, face);
        if (!reduced(win)) anim(fig, [{ opacity: 0.55 }, { opacity: 1 }], { duration: MO.t2, easing: EASE.enter });
      }
      slot.classList.toggle('is-on', !!who && who === speaker);
      slot.classList.toggle('is-off', !!who && who !== speaker);
    }
  }
  function hideCast(on) { el.classList.toggle('is-cutting', !!on); }

  /* ---------- 节点 ---------- */
  function kind(k) { el.setAttribute('data-kind', k); }
  function show(n) {
    if (dead) return;
    node = n;
    titleEl.hidden = true;
    if (n.type !== 'choice' && n.type !== 'ending') panel.hidden = true;
    if (n.type === 'line') {
      kind('line');
      cutEl.hidden = true; hideCast(false);
      setScene(sm.stage.set);
      const who = n.who, narr = who === 'narr', boss = who === 'boss' || !!(NPC[who] && NPC[who].boss);
      applyCast(narr ? null : who);
      lastSpeaker = who;
      box.el.hidden = false;
      box.show({ name: narr ? '' : speakerName(who, ctx.bossName), who, face: n.e, text: n.t, seat: seatOf(who), boss, narr });
      return;
    }
    if (n.type === 'cut') {
      kind('cut');
      const A = artOf(n.art) || {};
      setScene(n.set || A.set || sm.stage.set);
      hideCast(true);
      cutEl.hidden = false;
      cutIn.className = 'st-cutin' + (A.src ? ' is-art is-' + (A.fit || 'subject') : ' is-set');
      cutIn.innerHTML = A.src ? `<img src="${esc(A.src)}" alt="" draggable="false">` : setSVG(n.set || A.set || 'path');
      if (!reduced(win)) {
        anim(cutIn, [{ opacity: 0, transform: 'scale(1)' }, { opacity: 1, transform: 'scale(1.012)', offset: 0.12 }, { opacity: 1, transform: 'scale(1.04)' }], { duration: 6400, easing: 'linear', fill: 'forwards' });
      }
      if (n.cap) { box.el.hidden = false; box.show({ name: '', narr: true, text: n.cap }); } else { box.el.hidden = true; }
      return;
    }
    if (n.type === 'title') {
      kind('title');
      cutEl.hidden = true; hideCast(true);
      box.el.hidden = true;
      titleEl.hidden = false;
      titleEl.firstChild.textContent = n.t; titleEl.lastChild.textContent = n.sub || '';
      if (!reduced(win)) anim(titleEl, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0px)' }], { duration: MO.t5, easing: EASE.enter });
      return;
    }
    if (n.type === 'choice') { kind('choice'); cutEl.hidden = true; hideCast(false); setScene(sm.stage.set); applyCast(null); box.el.hidden = false; box.show({ name: '', narr: true, text: n.prompt }); renderChoice(); return; }
    if (n.type === 'ending') { kind('ending'); cutEl.hidden = true; hideCast(true); box.el.hidden = true; renderEnding(); return; }
    if (n.type === 'end') { kind('end'); finishLocal(); }
  }
  function next() {
    if (dead) return;
    if (logOn) { toggleLog(false); return; }
    if (localDone) return;
    if (node && (node.type === 'line' || node.type === 'cut') && !box.el.hidden && box.complete()) return;
    if (node && node.type === 'ending' && endingRevealed && !revealShown) { revealShown = true; }
    if (sm.waiting && !(node && node.type === 'ending' && endingRevealed)) return;   // 在等选择 / 结局投票
    show(sm.next());
  }
  /** 整段跳过：脚本一路走到底；遇到结局投票停下（那是两人的决定，不能跳）。 */
  function skip() {
    if (dead || localDone) return;
    stopFast();
    if (node && node.type === 'ending' && !endingRevealed) return;
    const n = sm.skipAll();
    applyCast(null);
    if (n.type === 'ending') { show(n); return; }
    finishLocal();
  }
  function finishLocal() {
    if (localDone || dead) return;
    localDone = true;
    stopFast();
    box.el.hidden = true;
    kind('end');
    o.cmd({ t: 'storyDone', pid: me || 'p1', id: gate.id });
    if (!dead) renderWait();
  }

  /* ---------- 选择支 ---------- */
  function renderChoice() {
    const n = sm.waiting;
    if (!n || n.type !== 'choice') return;
    const S = (o.run() || {}).story || {}, v = (S.votes || {})[n.key] || {}, split = S.split === n.key;
    const mine = me ? v[me] : null, mate = me ? v[me === 'p1' ? 'p2' : 'p1'] : null;
    panel.hidden = false;
    panel.className = 'st-panel st-choice ui-p1';
    panel.innerHTML = `<h3>${esc(n.prompt)}</h3><div class="st-opts">${n.opts.map((op) => {
      const tags = me ? `${mine === op.k ? `<em class="ts-${me}">你</em>` : ''}${mate === op.k ? `<em class="ts-${me === 'p1' ? 'p2' : 'p1'}">${esc(o.names[me === 'p1' ? 'p2' : 'p1'])}</em>` : ''}` : '';
      return `<button type="button" class="ui-b2 st-opt${mine === op.k ? ' is-on' : ''}" data-act="storyOpt" data-arg="${esc(n.id + ':' + op.k)}" data-ts="storyOpt" data-k="${esc(op.k)}"><span>${esc(op.t)}</span>${tags}</button>`;
    }).join('')}</div>${me ? `<p class="st-note">${split ? '意见不一致 · 几秒后由星盘裁决（与地图投票共用补偿）' : mine ? `等${esc(o.names[me === 'p1' ? 'p2' : 'p1'])}选` : '两人投票；一致就定'}</p>` : ''}`;
  }
  function vote(arg) {
    const n = sm.waiting;
    if (!n || n.type !== 'choice') return;
    const [cid, k] = String(arg).split(':');
    if (cid !== n.id) return;
    o.cmd({ t: 'storyVote', pid: me || 'p1', id: gate.id, c: cid, k });
  }

  /* ---------- 结局投票 ---------- */
  function renderEnding() {
    const S = (o.run() || {}).story || {}, E = S.end || {}, done = S.ending;
    panel.hidden = false;
    panel.className = 'st-panel st-ending' + (done ? ' is-done' : '');
    const col = (p) => {
      const ch = ctx.chars[p], mine = !me || me === p, v = E[p];
      const hideVote = me && !mine && !done;
      const opt = (k, t) => `<button type="button" class="ui-b2 st-eopt${v === k && !hideVote ? ' is-on' : ''}" data-act="storyEnd" data-arg="${p}:${k}" data-ts="storyEnd" data-pid="${p}" data-k="${k}"${mine && !done ? '' : ` data-off="${done ? '已经决定了' : '这是搭档的决定'}"`}><span>${t}</span></button>`;
      return `<div class="st-ecol ui-p1 ts-${p}"><div class="st-ebust">${bustInner(ch, 'calm')}</div><b class="ui-p3 is-pc">${esc(o.names[p])}</b>${hideVote ? `<p class="st-note">${v ? '已决定 ✓（揭晓前不显示）' : '思考中…'}</p>` : ''}<div class="st-eopts">${opt('home', '回家')}${opt('stay', '留下')}</div></div>`;
    };
    const res = done ? `<div class="st-eres"><b>结局 · ${esc(ENDING_NAME[done.end] || '')}</b><span>${esc(o.names.p1)}：${done.votes.p1 === 'home' ? '回家' : '留下'} · ${esc(o.names.p2)}：${done.votes.p2 === 'home' ? '回家' : '留下'}</span><button type="button" class="ui-b1" data-act="storyNext" data-ts="storyNext"><span>继续</span></button></div>` : `<p class="st-note">${me ? '各自决定，两人都选好后一起揭晓' : '单人双控：替两人各选一项'}</p>`;
    panel.innerHTML = `<h3>回家，还是留下？</h3><div class="st-ecols">${col('p1')}${col('p2')}</div>${res}`;
  }
  function endVote(arg) {
    const [p, k] = String(arg).split(':');
    o.cmd({ t: 'storyEnd', pid: me || 'p1', who: p, k });
  }
  function noteEnding(e) {
    try { const ls = win.localStorage, m = JSON.parse(ls.getItem(STORY_META) || 'null') || { endings: [] }; if (!m.endings.includes(e.end)) { m.endings.push(e.end); ls.setItem(STORY_META, JSON.stringify(m)); } } catch (err) { /* 存储被禁用 */ }
  }

  /* ---------- 等搭档（局域网） ---------- */
  function renderWait() {
    if (dead) return;
    if (!me) return;   // 单人：storyDone 之后界面直接换走
    const S = (o.run() || {}).story || {}, bar = S.bar || {};
    const mate = me === 'p1' ? 'p2' : 'p1';
    panel.hidden = false;
    panel.className = 'st-panel st-wait ui-p1';
    panel.innerHTML = `<p>你已看完${bar[mate] ? '' : ` · 等${esc(o.names[mate])}看完`}</p>${o.net.host ? `<button type="button" class="ui-b2" data-act="storyForce" data-ts="storyForce"><span>替两人跳过</span></button>` : ''}<button type="button" class="ui-b2" data-act="storyLog" data-ts="storyLog"><span>回看</span></button>`;
  }

  /* ---------- 回看 ---------- */
  function toggleLog(on) {
    logOn = on == null ? !logOn : !!on;
    logEl.hidden = !logOn;
    if (logOn) { logPg = 0; renderLog(); }
  }
  function renderLog() {
    const L = sm.log.slice().reverse(), pages = Math.max(1, Math.ceil(L.length / LOG_PER));
    logPg = Math.max(0, Math.min(logPg, pages - 1));
    const rows = L.slice(logPg * LOG_PER, logPg * LOG_PER + LOG_PER).reverse();
    logEl.innerHTML = `<div class="st-log-h"><b>回看</b><span>最近 ${L.length} 句 · ${logPg + 1} / ${pages}</span></div><div class="st-log-rows">${rows.map((r) => `<p><b class="${seatOf(r.who) ? 'ui-p3 is-pc ts-' + seatOf(r.who) : r.who === 'narr' ? 'is-narr' : 'ui-p3'}">${esc(r.who === 'narr' ? '旁白' : speakerName(r.who, ctx.bossName))}</b><span>${esc(r.t)}</span></p>`).join('') || '<p><span>还没有台词</span></p>'}</div>
<div class="st-log-f"><button type="button" class="ui-b2" data-act="storyLogPg" data-arg="1"${logPg < pages - 1 ? '' : ' data-off="已经是最早的了"'}><span>更早</span></button><button type="button" class="ui-b2" data-act="storyLogPg" data-arg="-1"${logPg > 0 ? '' : ' data-off="已经是最近的了"'}><span>更近</span></button><button type="button" class="ui-b2" data-act="storyLog"><span>关闭（Esc）</span></button></div>`;
  }

  /* ---------- 快进 ---------- */
  function stopFast() { fast = false; clearTimeout(fastT); fastT = 0; el.classList.remove('is-fast'); }
  function fastStep() {
    fastT = 0;
    if (!fast || dead || localDone) { stopFast(); return; }
    if (sm.waiting && !(node && node.type === 'ending' && endingRevealed)) { stopFast(); return; }
    box.complete();
    next();
    fastT = setTimeout(fastStep, 110);
  }
  function startFast() { if (fast || localDone) return; fast = true; el.classList.add('is-fast'); fastStep(); }

  /* ---------- 对外 ---------- */
  const api = {
    el,
    get id() { return gate.id; },
    next, skip,
    /** app 每次重绘都调：把联机 / 单人刚定下的选择支、结局、屏障状态接进来。 */
    sync(run) {
      if (dead || !run || !run.story) return;
      const S = run.story;
      Object.assign(ctx.picks, S.picks || {});
      const w = sm.waiting;
      if (w && w.type === 'choice') {
        if (S.picks[w.key] != null) { sm.choose(S.picks[w.key]); panel.hidden = true; show(sm.next()); } else renderChoice();
      } else if (w && w.type === 'ending') {
        if (S.ending && !endingRevealed) { endingRevealed = Object.assign({}, S.ending); ctx.ending = Object.assign({}, S.ending); sm.resolveEnding(ctx.ending); noteEnding(S.ending); renderEnding(); }
        else if (!S.ending) renderEnding();
      } else if (node && node.type === 'ending' && endingRevealed) {
        // 揭晓页停着：等玩家点继续
      }
      if (localDone) renderWait();
    },
    /** 键盘（app 的 screen.key / screen.esc 转进来）。 */
    key(e) {
      if (dead) return false;
      const k = e.key;
      if (k === 'Escape') { if (logOn) { toggleLog(false); return true; } api.act('storySkip'); return true; }
      if (k === ' ' || k === 'Enter' || k === 'ArrowRight') { e.preventDefault(); if (!e.repeat) next(); return true; }
      if (k === 'l' || k === 'L' || k === 'ArrowUp') { e.preventDefault(); toggleLog(); return true; }
      if (k === 'f' || k === 'F') { e.preventDefault(); if (!e.repeat) { if (fast) stopFast(); else startFast(); } return true; }
      return false;
    },
    /** 按钮（app 的事件委托经 screen.act 转进来）。 */
    act(name, arg) {
      if (dead) return;
      if (name === 'storyNext') {
        if (node && node.type === 'ending' && endingRevealed) { revealShown = true; panel.hidden = true; show(sm.next()); return; }
        next(); return;
      }
      if (name === 'storySkip') {
        const now = Date.now();
        if (armed && now - armed < 2400) { armed = 0; skip(); return; }
        armed = now;
        const b = el.querySelector('[data-ts="storySkip"] span'); if (b) b.textContent = '确认跳过';
        setTimeout(() => { if (!dead && armed === now) { armed = 0; const b2 = el.querySelector('[data-ts="storySkip"] span'); if (b2) b2.textContent = '跳过'; } }, 2400);
        return;
      }
      if (name === 'storyLog') { toggleLog(); return; }
      if (name === 'storyLogPg') { logPg += +arg || 0; renderLog(); return; }
      if (name === 'storyFast') { if (fast) stopFast(); else startFast(); return; }
      if (name === 'storyOpt') { vote(arg); return; }
      if (name === 'storyEnd') { endVote(arg); return; }
      if (name === 'storyForce') { o.cmd({ t: 'storyForce', pid: 'p1', id: gate.id }); }
    },
    info() { return { id: gate.id, kind: el.getAttribute('data-kind') || 'line', page: sm.shown, pages: total, waiting: sm.waiting ? sm.waiting.type : null, done: localDone }; },
    destroy() {
      if (dead) return;
      dead = true; stopFast();
      try { sound.close(); } catch (e) { /* */ }
      box.destroy();
      for (const a of (el.getAnimations ? el.getAnimations({ subtree: true }) : [])) { try { a.cancel(); } catch (e) { /* */ } }
      el.remove();
    },
    /** 开演：skip 档直接跳到底（遇到结局投票停下）。 */
    start(mode) {
      // skip 档：推迟到本轮渲染结束再跳（局域网主机执行自己的 storyDone 会同步触发重绘，不能在 render 里重入）
      if (mode === 'skip') { kind('end'); box.el.hidden = true; Promise.resolve().then(() => { if (!dead) skip(); }); } else show(sm.next());
    },
  };
  return api;
}

/** 估一段剧情会显示多少页（台词 + 插画 + 标题；选择支按第一项走）。 */
function estimate(steps, ctx) {
  const s = createScript(steps, Object.assign({}, ctx, { picks: Object.assign({}, ctx.picks || {}), ending: ctx.ending || { end: 'home', stay: null } }));
  let n = 0;
  for (let g = 0; g < 2000; g++) {
    const x = s.next();
    if (x.type === 'end') break;
    if (x.type === 'choice') { s.choose(x.opts[0].k, x); continue; }
    if (x.type === 'ending') continue;
    n++;
  }
  return n;
}
