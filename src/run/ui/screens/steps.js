/* 局内步骤界面（一）：开局物资 / 星匣（共享桌面）、战后奖励（各自三选一 + 赠予）、宝箱、选牌器、归途星图碎片、虫洞、结算。
 * 三种双人结构三种版式（主流程 §7）：各自决定 = 两栏（奖励）；共享桌面 = 一排物件 + 归属（星匣）；共同决定 = 单列（事件，见 camp_event.js）。
 * 单人双控口径（主流程 §3）：星匣直接给两人各分一件；奖励两栏都能操作，"送给 X"= 成为对方的第 4 个选项；选择到"继续"前都能改，继续时才入组。 */
import { esc, btn, ic, cardHTML, relicHTML, topBar, teamBadges, nameChip, charName } from '../widgets.js';
import { cardDef, cardName, relicDef, isCurse, isLinked, transferWhy, plainText } from '../../core_adapter.js';
import * as flow from '../../flow.js';
import { actOf } from '../../acts.js';
import { bustHTML } from '../portraits.js';
import { CRASHED_SHIP_BANNER } from '../event_art.js';
import { svg as isvg, relicIcon } from '../../../ui/icons.js';
import { CHARS, ECON } from '../../data/run_data.js';
import { ENDING_NAME } from '../../../story/gate.js';   // 结算页写结局名（剧情演出岗 2026-11-21）
import { resultAccountHTML, ascWormNote } from '../../../menu/meta_screen.js';   // 结算「账」：星图点明细、进阶加成、新解锁（局外成长岗 2026-11-21）

const { other, PIDS } = flow;
const nm = (A, p) => flow.nameOf(A.run, p);
/** 发"两人都要"的指令时用本机座位（局域网）；单人双控代表两人，记成 1P。 */
const me = (A) => (A.net && A.net.active() && A.net.pid) || 'p1';
const veil = () => '<div class="rn-pagebg"></div>';   // 背景 = 全局舞台 page 场景（app.js 切）；无 WebGL 时兜底渐变（pages.css）
const hdr = (title, sub, cls) => `<div class="rn-hdr is-light ${cls || ''}"><h2>${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`;

/* ======================= 开局物资 / 星匣 ======================= */
function boxItem(it) {
  if (it.supply) { const s = flow.supplyDef(it.supply); return Object.assign({ supply: true }, s); }
  return flow.relicItem(it.id);
}
export const box = {
  render(A) {
    const run = A.run, st = run.step;
    // 共享桌面（选角与局内页背景，2026-11-21 重排）：一件 = 一块瓷卡（一层框）：大图标做主视觉 → 名字 → 品级 · 来源 → 效果一句；
    // 卡底两枚"给 X"B2 按钮（胸像小标记 = 识别色，不靠彩字；可点区 ≥ 64）；给了谁 = 卡挂谁的识别色环 + 按钮转靛
    const tiles = st.items.map((it, i) => {
      const r = boxItem(it), ownBy = PIDS.find((p) => st.own[p] === i);
      const give = (p) => {
        const on = st.own[p] === i, off = ownBy && ownBy !== p ? `这件已经给了${nm(A, ownBy)}` : '';
        return `<button type="button" class="ui-b2 bx-give ts-${p}${on ? ' is-on' : ''}${off ? ' is-off' : ''}" data-act="boxGive" data-arg="${p}:${i}"${off ? ` data-off="${esc(off)}"` : ''}>${bustHTML(A.run.P[p].ch, nm(A, p), 26, 'bx-av')}<span>${on ? ic('check', 16) : '给'}${esc(nm(A, p))}</span></button>`;
      };
      return `<div class="rn-bx bx-card ui-p1${ownBy ? ' is-taken ts-' + ownBy : ''}">${relicHTML(r, { cls: 'is-box', icon: 56 })}<div class="bx-btns">${PIDS.map(give).join('')}</div></div>`;
    }).join('');
    const bonus = st.bonus ? `<div class="rn-bx bx-card ui-p1 is-bonus">${relicHTML(flow.relicItem(st.bonus), { cls: 'is-box', icon: 56 })}<div class="bx-btns"><span class="bx-note">附赠 · 两人都得到（不占名额）</span></div></div>` : '';
    const done = st.own.p1 != null && st.own.p2 != null;
    // 坠毁的星舟插图只属于第一幕开局；第二幕起的着陆（st.landing）没有专属插图，顶栏写着陆点名（acts.js landing.title 去掉"第 0 层 · "）
    const ban = st.supply && !st.landing ? `<div class="bx-banner" data-ts="runBoxArt"><img src="${CRASHED_SHIP_BANNER}" alt="" draggable="false"></div>` : '';
    const where = st.landing ? String(st.title || '').replace(/^第 0 层 · /, '') : st.supply ? '坠毁的星舟' : '星匣';
    return `${veil()}${topBar(run, where)}${ban}${hdr(st.title, esc(st.sub), ban ? 'bx-hdr' : '')}
<div class="rn-box-row bx-row${ban ? ' has-ban' : ''}" data-ts="runBox">${tiles}${bonus}</div>
<div class="bx-foot${ban ? ' has-ban' : ''}">${done ? '' : '<span class="bx-hint">两个人各拿一件</span>'}${btn('收下，继续 →', 'boxTake', null, { kind: 'pri', off: done ? '' : '两个人各要指定一件' })}</div>${teamBadges(run)}`;
  },
  act: {
    // 规则在 src/run/commands.js（单人直接分配；局域网各放意向、撞车看优先星）；这里只发指令
    boxGive(A, a) { const [p, i] = a.split(':'); A.cmd({ t: 'boxGive', pid: p, who: p, i: +i }); },
    boxTake(A) { A.cmd({ t: 'boxTake', pid: me(A) }); },
  },
};

/* ======================= 战后奖励 ======================= */
export const reward = {
  render(A) {
    const run = A.run, st = run.step, L = st.kind === 'card';
    const item = (id, p, owner, given) => (L ? cardHTML(id, flow.rewardUp(st, owner || p, id), { for: p, cst: !given }) : relicHTML(flow.relicItem(id), { cls: 'is-card' }));   // 第二幕起有已升级的奖励卡
    const unit = L ? '张' : '件';
    // UI 视觉系统 v2：卡直接放在场景上；点卡 = 选（再点取消）；"送给搭档"只在悬停 / 聚焦时出现；第 4 格只在真有赠予时出现
    const okMark = `<span class="rn-slot-ok"><span class="rn-okc">${ic('check', 16)}</span>已选 · 再点取消</span>`;
    const col = (p, x) => {
      const c = st.cols[p], o = other(p), c2 = st.cols[o];
      const pickedName = c.pick && c.pick !== 'skip' ? (L ? cardName(c.pick) : (relicDef(c.pick) || {}).name) : '';
      const status = c.none ? '本次没有奖励' : c.done ? (c.pick === 'skip' ? '已跳过' : '已选：' + pickedName) + ' · 继续前可改' : `选 1 ${unit}，或跳过`;
      const gaveAny = c.opts.some((y) => y.gave);
      const slots = c.opts.map((x, i) => {
        if (x.gave) {
          return `<div class="rn-slot is-given" data-ts="rewardSlot" data-pid="${p}" data-i="${i}"><div class="rn-slot-c">${item(x.id, o, null, true)}<span class="rn-givenmark ts-${o}"><i class="rn-dot"></i>送给${esc(nm(A, o))}</span></div>
<div class="rn-slot-b">${btn('撤回', 'ungift', p, { sm: true, off: c2.pick === x.id ? `${nm(A, o)}已经选了它，撤回不了` : '' })}</div></div>`;
        }
        const isPick = c.pick === x.id;
        const gOff = L && transferWhy(x.id, 'gift') ? transferWhy(x.id, 'gift') : c2.none ? `${nm(A, o)}这次没有奖励，不能送` : gaveAny ? '每次奖励每人最多送 1 个' : isPick ? `这${unit}你自己选了` : '';
        const tip = isPick ? '再点取消' : (c.done ? '改选这' : '选这') + unit;
        return `<div class="rn-slot${isPick ? ' is-sel' : ''}" data-ts="rewardSlot" data-pid="${p}" data-i="${i}"><div class="rn-slot-c" role="button" data-act="rpick" data-arg="${p}:${i}" title="${tip}">${item(x.id, p)}</div>
<div class="rn-slot-b">${isPick ? okMark : btn(`送给${esc(nm(A, o))}`, 'rgift', p + ':' + i, { kind: o, sm: true, off: gOff, cls: 'rn-alt' })}</div></div>`;
      });
      if (c.recv) {
        const isPick = c.pick === c.recv.id, swap = c.done && !isPick && c.pick !== 'skip';
        slots.push(`<div class="rn-slot is-gift${isPick ? ' is-sel' : ''}" data-ts="rewardSlot" data-pid="${p}" data-i="r"><div class="rn-slot-c ts-${c.recv.from}" role="button" data-act="rpick" data-arg="${p}:r" title="${isPick ? '再点取消' : swap ? '换成这' + unit : '选这' + unit}"><span class="rn-giftframe"></span>${item(c.recv.id, p)}</div>
<div class="rn-slot-b">${isPick ? okMark : `<span class="rn-slot-tag ts-${c.recv.from}"><i class="rn-dot"></i>${swap ? `${esc(nm(A, c.recv.from))}送来的：点它换成这${unit}` : `${esc(nm(A, c.recv.from))}送来的`}</span>`}</div></div>`);
      }
      return `<div class="rn-rcol rn-onscene ts-${p}" style="left:${x}px" data-ts="rewardCol" data-pid="${p}"><div class="rn-rcol-h">${nameChip(p, nm(A, p), p === 'p1' ? '1P' : '2P')}<span class="rn-rstatus${c.done ? ' is-done' : ''}">${esc(status)}</span></div>
<div class="rn-rslots">${slots.join('')}</div><div class="rn-rcol-f">${c.none ? '' : btn(c.pick === 'skip' ? '已跳过 · 再点取消' : '跳过', 'rskip', p, { sm: true, on: c.pick === 'skip' })}${c.none || c.pick === 'skip' ? '' : '<span class="rn-dim">无补偿</span>'}</div></div>`;
    };
    const ready = PIDS.every((p) => st.cols[p].done || st.cols[p].none);
    const waiting = PIDS.filter((p) => !st.cols[p].done && !st.cols[p].none).map((p) => nm(A, p)).join('、');
    return `${veil()}${topBar(run, '战后奖励')}<div class="rn-rw-title"><b>${esc(st.title)}</b><i>${st.gold ? `金币 <span class="rn-num">+${st.gold}</span> 已入账（两人同额）` : `各自选 1 ${unit}`}</i></div>
${col('p1', 56)}${col('p2', 824)}<div class="rn-foot" style="top:640px">${btn('继续', 'rnext', null, { kind: 'pri', off: ready ? '' : `${waiting}还没选：选一${unit}或跳过` })}</div>${teamBadges(run)}`;
  },
  act: {
    // 规则在 src/run/commands.js（选择到屏障前都能改；局域网每人点一次"继续"，两人都点才入组）
    rpick(A, a) { const [p, ref] = a.split(':'); A.cmd({ t: 'rpick', pid: p, who: p, ref: ref === 'r' ? 'r' : +ref }); },
    rskip(A, p) { A.cmd({ t: 'rskip', pid: p, who: p }); },
    rgift(A, a) { const [p, si] = a.split(':'); A.cmd({ t: 'rgift', pid: p, who: p, i: +si }); },
    ungift(A, p) { A.cmd({ t: 'ungift', pid: p, who: p }); },
    rnext(A) { A.cmd({ t: 'rnext', pid: me(A) }); },
  },
};

/* ======================= 宝箱：艾瑟拉星舟残骸（两把锁） ======================= */
export const chest = {
  render(A) {
    const run = A.run, st = run.step, open = st.locks.p1 && st.locks.p2;
    const lock = (p) => `<div class="rn-lock ts-${p}${st.locks[p] ? ' is-open' : ''}"><span class="rn-lock-ring">${st.locks[p] ? ic('check', 40) : ic('lock', 40)}</span><b>${st.locks[p] ? '已打开 ✓' : esc(nm(A, p)) + '的锁'}</b>${st.locks[p] ? '' : btn(`打开${esc(nm(A, p))}的锁`, 'unlock', p, { kind: p })}</div>`;
    return `${veil()}${topBar(run, '宝箱')}${hdr(`第 ${run.floor} 层 · 艾瑟拉星舟残骸`, '另一艘艾瑟拉星舟——我们不是第一批迷失的星行者。残骸里的星匣有两把锁，两人各开自己颜色的那把。')}
<div class="rn-locks">${lock('p1')}<span class="rn-chest-art pg-emblem"><span class="pg-emb-ic">${isvg('n-chest', { size: 96 })}</span><i>星匣</i></span>${lock('p2')}</div>
<div class="rn-foot" style="top:600px">${open ? `<div class="rn-res rn-panel">星盘日志：“……第 3 次跃迁失败。我们把坐标留在这里，给后来的人。”<br>两人各 +${st.gold} 金币</div>` : btn('一次点开（单人双控）', 'unlock', 'both')}</div>
<div class="rn-foot" style="top:720px">${open ? btn('打开星匣 →', 'chestGo', null, { kind: 'pri' }) : ''}</div>${teamBadges(run)}`;
  },
  act: {
    // 金币、星匣名字与品级按幕（acts.js）都在 commands.js
    unlock(A, p) { A.cmd({ t: 'unlock', pid: p === 'both' ? me(A) : p, who: p }); },
    chestGo(A) { A.cmd({ t: 'chestGo', pid: me(A) }); },
  },
};

/* ======================= 选牌器（升级 / 删卡 / 交换）：10 张一页，不滚动 ======================= */
const PER = 10;
function okCard(st, it) {
  if (st.mode === 'upgrade') return !it.up && !isCurse(it.id) && (!st.linked || isLinked(it.id));
  if (st.mode === 'give') return !transferWhy(it.id, 'trade');
  if (st.mode === 'swap') { const d = cardDef(it.id); return !!(d && !d.starter && !isCurse(it.id) && d.char === st.ch); }   // 以物易物：本角色的非起始牌
  return true;
}
function offWhy(st, it) {
  if (it.up && st.mode === 'upgrade') return '这张已经升级过了';
  if (st.mode === 'upgrade' && isCurse(it.id)) return '诅咒不能升级';
  if (st.linked) return '共修只能选联动牌（刻印、引爆、伏星、给搭档格挡、挺身等）';
  if (st.mode === 'give') return transferWhy(it.id, 'trade') || '这张不能交';
  if (st.mode === 'swap') return '只收你自己的非起始牌';
  return '这张不能选';
}
export const pick = {
  render(A) {
    const run = A.run, st = A.step ? A.step() : run.step, P = run.P[st.pid], list = P.deck;   // 局域网：选牌可能在自己的车道里（A.step = 本机当前步骤）
    const pages = Math.max(1, Math.ceil(list.length / PER));
    st.page = Math.max(0, Math.min(st.page || 0, pages - 1));
    const grid = list.slice(st.page * PER, st.page * PER + PER).map((it) => {
      const ok = okCard(st, it);
      return `<div class="rn-pk-c${ok ? '' : ' is-dis'}${st.sel === it.u ? ' is-sel' : ''}" data-act="pkSel" data-arg="${it.u}"${ok ? '' : ` data-off="${esc(offWhy(st, it))}"`}>${cardHTML(it.id, it.up, { s: 0.78, for: st.pid })}</div>`;
    }).join('');
    const sel = list.find((c) => c.u === st.sel);
    let cmp = '<div class="rn-pk-ph">从左边选一张</div>';
    if (sel) {
      if (st.mode === 'upgrade') cmp = `<div class="rn-pk-two"><div><span>升级前（现在）</span>${cardHTML(sel.id, false, { s: 0.92 })}</div>${ic('arrowR', 30)}<div><span>升级后</span>${cardHTML(sel.id, true, { s: 0.92 })}</div></div>`;
      else if (st.mode === 'give') cmp = `<div class="rn-pk-two"><div><span>交出去</span>${cardHTML(sel.id, sel.up, { s: 0.92 })}</div>${ic('arrowR', 30)}<div><span>到${esc(nm(A, other(st.pid)))}牌组时（自动升级）</span>${cardHTML(sel.id, true, { s: 0.92 })}</div></div>`;
      else cmp = `<div class="rn-pk-two"><div><span>移除这张</span>${cardHTML(sel.id, sel.up, { s: 0.92 })}</div></div>`;
    }
    const verb = { upgrade: '确认升级', remove: '确认删除', give: '交给' + nm(A, other(st.pid)), swap: '换掉这张' }[st.mode];
    return `${veil()}${topBar(run, '选牌')}<div class="rn-hdr is-light is-left"><h2>${esc(st.title)}</h2><p>${esc(st.sub || '')} · ${esc(nm(A, st.pid))}的牌组 ${list.length} 张</p></div>
<div class="rn-pk-grid" data-ts="runPick">${grid}</div>
<div class="rn-pager rn-pk-pg">${btn('◀ 上一页', 'pkPage', -1, { sm: true, off: st.page > 0 ? '' : '已经是第一页' })}<span class="rn-num">${st.page + 1} / ${pages}</span>${btn('下一页 ▶', 'pkPage', 1, { sm: true, off: st.page < pages - 1 ? '' : '已经是最后一页' })}<span class="rn-dim">每页 10 张，不滚动</span></div>
<div class="rn-pk-cmp rn-panel ts-${st.by}"><h3>${{ upgrade: '升级比较', remove: '删除', give: '信物交换', swap: '以物易物' }[st.mode]}</h3>${cmp}
<div class="rn-row">${btn(esc(verb), 'pkGo', null, { kind: 'pri', off: sel ? '' : '先在左边选一张' })}${st.optional ? btn(st.mode === 'give' ? '不交' : '不选了', 'pkSkip') : ''}</div></div>${teamBadges(run)}`;
  },
  act: {
    // 操作者 = st.by（缺省牌组主人）；结算在 flow.applyPick（commands.js pkGo 调）
    pkSel(A, u) { A.cmd({ t: 'pkSel', pid: pickBy(A), u: +u }); },
    pkPage(A, d) { A.cmd({ t: 'pkPage', pid: pickBy(A), d: +d }); },
    pkGo(A) { A.cmd({ t: 'pkGo', pid: pickBy(A) }); },
    pkSkip(A) { A.cmd({ t: 'pkSkip', pid: pickBy(A) }); },
  },
};
const pickStep = (A) => (A.step ? A.step() : A.run.step);
const pickBy = (A) => pickStep(A).by || pickStep(A).pid;
/** 选牌步骤。mode：upgrade / remove / give；by = 谁在操作（颜色）；linked = 只列联动牌（共修）。 */
export function mkPick(o) { return Object.assign({ t: 'pick', page: 0, sel: null, optional: true, linked: false }, o); }

/* ======================= 归途星图碎片 / 虫洞 ======================= */
export const frag = {
  render(A) {
    const run = A.run, n = actOf(run.act).frag, left = ['', '三', '两', '一', ''][n] || '';   // 本幕点亮第 n 段（acts.js frag）
    return `${veil()}${topBar(run, '归途星图')}${hdr(`归途星图碎片 ${n} / 4`, '守门者倒下后，虫洞门里飘出一段归途星图（两人共享这一片；同时点亮局外的归途星图）')}
<div class="rn-segs is-big">${[1, 2, 3, 4].map((i) => `<span class="rn-seg${i <= n ? ' is-lit' : ''}"><i>${i <= n ? esc(actOf(i).name) : '？'}</i></span>`).join('')}</div>
<div class="rn-foot" style="top:520px"><div class="rn-res rn-panel">${n >= 4 ? '“星图拼完整了。回家的星径，就在眼前。”' : `“……还差${left}段。下一颗星球，在虫洞的那一头。”`}</div></div>
<div class="rn-foot" style="top:680px">${btn('穿越虫洞 →', 'fragGo', null, { kind: 'pri' })}</div>${teamBadges(run)}`;
  },
  act: { fragGo(A) { A.cmd({ t: 'fragGo', pid: me(A) }); } },   // flow.takeFrag（commands.js）；局域网两人都点才走
};
export const worm = {
  render(A) {
    const run = A.run, W = actOf(run.act).worm, next = flow.hasNextAct(run);   // 过场文案按幕（acts.js worm）
    return `${veil()}${topBar(run, '虫洞')}<div class="rn-worm rn-panel"><span class="rn-worm-ring"></span><b>穿越虫洞${next ? ` · 前往第 ${run.act + 1} 幕` : ''}</b>${W.lines.map((t) => `<p>${esc(t)}</p>`).join('')}<p class="rn-dim">${PIDS.map((p) => `${esc(nm(A, p))} +${flow.wormholeHealOf(run, p)}`).join(' · ')} 生命（${flow.wormholeHealOf && run.asc && ascWormNote(run) ? ascWormNote(run) : '穿越时回满'}；持有伊瑟之心只回已损失的 50%）</p></div>
<div class="rn-foot" style="top:680px">${btn('跳过过场 →', 'wormGo', null, { kind: 'pri' })}</div>${teamBadges(run)}`;
  },
  act: {
    wormGo(A) { A.cmd({ t: 'wormGo', pid: me(A) }); },   // 回血 → 有下一幕就进着陆，否则通关结算（flow.leaveWorm，commands.js）；局域网两人都点才走
  },
};

/* ======================= 结算（按幕显示：到达第几幕第几层、打倒了几个首领） ======================= */
const CN = ['', '一', '二', '三', '四'];
const actName = (n) => `第${CN[n] || n}幕`;
export const result = {
  render(A) {
    const run = A.run, R = run.result || { win: false, floors: 0, pts: 0 }, S = run.st;
    const spark = (p) => {
      const l0 = run.P[p].hpLog, l = l0.length > 1 ? l0 : [l0[0] != null ? l0[0] : run.P[p].hp, l0[0] != null ? l0[0] : run.P[p].hp], mx = Math.max(...l, run.P[p].maxHp);
      const pts = l.map((v, i) => `${Math.round((i * 440) / Math.max(1, l.length - 1))},${Math.round(60 - (v / mx) * 56)}`).join(' ');
      return `<svg class="rn-spark ts-${p}" width="440" height="62" viewBox="0 0 440 62" aria-hidden="true"><polyline points="${pts}"/></svg>`;
    };
    const per = (p) => {
      const P = run.P[p], last = P.deck.slice(-6).reverse();
      return `<div class="rn-res-p rn-panel ts-${p}"><div class="pg-res-h">${bustHTML(P.ch, nm(A, p), 56, 'pg-res-av')}${nameChip(p, nm(A, p), p === 'p1' ? '1P' : '2P', true)}</div>
<p>到达：<b>${actName(R.act || run.act)} 第 ${R.floor != null ? R.floor : run.floor} 层</b> · 生命 <b>${P.hp} / ${P.maxHp}</b> · 倒下 <b>${S.downs[p]}</b> 次</p><p class="rn-dim">生命曲线（每场战斗 / 营地后）</p>${spark(p)}
<p>牌组 <b>${P.deck.length}</b> 张 · 最近入组</p><div class="rn-mchips">${last.map((c) => `<span class="ts-r-${(cardDef(c.id) || {}).rarity || 'common'}">${esc(cardName(c.id, c.up))}</span>`).join('')}</div>
<p>遗物 <b>${P.relics.length}</b></p><div class="rn-mchips">${P.relics.map((r) => `<span class="ts-r-${r.rarity || 'common'}" data-tipr="${esc(r.id || r.key || r.name)}">${relicIcon(r, { size: 16 })}${esc(r.name)}${r.res ? ' ✦✦' : ''}</span>`).join('')}</div></div>`;
    };
    return `${veil()}<div class="rn-hdr is-light" style="top:20px"><h2>${R.win ? (R.allClear ? `通关 · 已走完全部 ${R.act} 幕（当前版本） · ${esc(flow.bossName(run))}倒下了` : `第${CN[R.act] || R.act}幕通过 · ${esc(flow.bossName(run))}倒下了`) : `旅程中断 · ${actName(R.act || run.act)} 第 ${R.floor != null ? R.floor : run.floor} 层`}</h2><p>${run.story && run.story.ending ? `结局 · ${esc(ENDING_NAME[run.story.ending.end] || '')} · ` : ''}失败与胜利同一个页面 · 人 / 所得 / 配合 / 账</p></div>
<div class="rn-res-l" data-ts="runResult">${per('p1')}${per('p2')}</div>
<div class="rn-res-r"><div class="rn-panel rn-res-box"><h3>配合（只展示，不评分）</h3><div class="rn-stat">
<span>赠予出去 / 被搭档收下</span><b>${S.gifts.p1 + S.gifts.p2} / ${S.giftTaken.p1 + S.giftTaken.p2}</b><span>替搭档付钱</span><b>${S.buyFor.p1 + S.buyFor.p2}</b><span>合购共鸣遗物</span><b>${S.coBuy}</b><span>守夜 / 共修</span><b>${S.watch} / ${S.cotrain}</b></div></div>
${resultAccountHTML(run, R)}</div>
<div class="rn-foot" style="top:800px">${btn('归途星图（局外成长）', 'toMeta')}${btn('再来一局', 'again', null, { kind: 'pri' })}${btn('主菜单', 'toTitle')}</div>`;
  },
  act: {
    toMeta(A) { A.go('meta'); },
    again(A) { const chars = Object.assign({}, A.run.chars); A.go('select', { chars, seat: 'p1' }); },
  },
};

export { CHARS };
