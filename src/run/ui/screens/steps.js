/* 局内步骤界面（一）：开局物资 / 星匣（共享桌面）、战后奖励（各自三选一 + 赠予）、宝箱、选牌器、归途星图碎片、虫洞、结算。
 * 三种双人结构三种版式（主流程 §7）：各自决定 = 两栏（奖励）；共享桌面 = 一排物件 + 归属（星匣）；共同决定 = 单列（事件，见 camp_event.js）。
 * 单人双控口径（主流程 §3）：星匣直接给两人各分一件；奖励两栏都能操作，"送给 X"= 成为对方的第 4 个选项；选择到"继续"前都能改，继续时才入组。 */
import { esc, btn, ic, cardHTML, relicHTML, topBar, teamBadges, nameChip, charName, pagerHTML } from '../widgets.js';
import { itemCardHTML, itemView } from '../../../ui/items.js';   // 星露（v1.8）
import { offerItem } from '../overlays.js';   // 星露：拿取 / 满了替换
import { cardDef, cardName, relicDef, isCurse, isLinked, transferWhy, plainText, upgradeDiff, UP_NUM_NAME } from '../../core_adapter.js';
import * as flow from '../../flow.js';
import { actOf } from '../../acts.js';
import { pickPair, pairCan } from '../../commands.js';   // 单人双控共修的两栏选牌器（规则判定在指令层）
import { bustHTML } from '../portraits.js';
import { CRASHED_SHIP_BANNER } from '../event_art.js';
import { chestMarkup, chestAnimate } from '../chest_fx.js';   // 宝箱双锁的版式与演出（开锁交互 v1）
import { svg as isvg, relicIcon, relicFrame, rarityTier } from '../../../ui/icons.js';
import { CHARS, ECON } from '../../data/run_data.js';
import { ENDING_NAME } from '../../../story/gate.js';   // 结算页写结局名（剧情演出岗 2026-11-21）
import { resultAccountHTML, ascWormNote } from '../../../menu/meta_screen.js';
import { claimForScreen, skinDropHTML, playSkinDrop } from '../skin_ui.js';   // 星绘卡面（局外收藏）掉落演出（2026-11-22）   // 结算「账」：星图点明细、进阶加成、新解锁（局外成长岗 2026-11-21）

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
    const tile = (it, i) => {
      const r = boxItem(it), ownBy = PIDS.find((p) => st.own[p] === i);
      const give = (p) => {
        const on = st.own[p] === i;
        const wrongChar = r && r.char && !r.res && r.char !== A.run.P[p].ch ? `仅${charName(r.char)}可用` : '';
        const off = wrongChar || (ownBy && ownBy !== p ? `这件已经给了${nm(A, ownBy)}` : '');
        const label = st.mine ? (on ? '已选' : '选这件') : esc(nm(A, p));   // 首局第 0 层：每件只有主人一个按钮
        return `<button type="button" class="ui-b2 bx-give ts-${p}${on ? ' is-on' : ''}${off ? ' is-off' : ''}" data-act="boxGive" data-arg="${p}:${i}"${off ? ` data-off="${esc(off)}"` : ''}>${bustHTML(A.run.P[p].ch, nm(A, p), 26, 'bx-av')}<span>${on ? ic('check', 16) : st.mine ? '' : '给'}${label}</span></button>`;
      };
      const who = st.mine ? PIDS.filter((p) => (st.mine[p] || []).includes(i)) : PIDS;
      const t = rarityTier(r.rarity || 'common');   // 遗物品级 v1：整块瓷卡挂分档外框（relicFrame），卡里的遗物块不再自带框
      return `<div class="rn-bx bx-card ui-p1 rf-host ts-r-${r.rarity || 'common'}${ownBy ? ' is-taken ts-' + ownBy : ''}" data-tier="${t}">${relicFrame(t, r.rarity || 'common')}${relicHTML(r, { cls: 'is-box', icon: 56, noFrame: true })}<div class="bx-btns">${who.map(give).join('')}</div></div>`;
    };
    // 首局第 0 层（局内流程 §1.7）：每人面前 2 件、只从自己的里挑 → 两组并排，组底一层靛釉 + 角上名签（优先星、撞车这时都不会出现）
    const tiles = st.mine
      ? PIDS.map((p) => `<div class="bx-grp ts-${p}" data-ts="boxMine" data-pid="${p}"><span class="bx-grp-h ui-p3 is-pc">${esc(nm(A, p))} · 挑 1 件</span>${(st.mine[p] || []).map((i) => tile(st.items[i], i)).join('')}</div>`).join('')
      : st.items.map(tile).join('');
    const bri = st.bonus ? flow.relicItem(st.bonus) : null, brt = bri ? rarityTier(bri.rarity || 'common') : 0;
    const bonus = st.bonus ? `<div class="rn-bx bx-card ui-p1 is-bonus rf-host ts-r-${bri.rarity || 'common'}" data-tier="${brt}">${relicFrame(brt, bri.rarity || 'common')}${relicHTML(bri, { cls: 'is-box', icon: 56, noFrame: true })}<div class="bx-btns"><span class="bx-note">附赠 · 两人都得到（不占名额）</span></div></div>` : '';
    const done = st.own.p1 != null && st.own.p2 != null;
    // 坠毁的星舟插图只属于第一幕开局；第二幕起的着陆（st.landing）没有专属插图，顶栏写着陆点名（acts.js landing.title 去掉"第 0 层 · "）
    const ban = st.supply && !st.landing ? `<div class="bx-banner" data-ts="runBoxArt"><img src="${CRASHED_SHIP_BANNER}" alt="" draggable="false"></div>` : '';
    const where = st.landing ? String(st.title || '').replace(/^第 0 层 · /, '') : st.supply ? '坠毁的星舟' : '星匣';
    return `${veil()}${topBar(run, where)}${ban}${hdr(st.title, esc(st.sub), ban ? 'bx-hdr' : '')}
<div class="rn-box-row bx-row${ban ? ' has-ban' : ''}${st.mine ? ' is-mine' : ''}" data-ts="runBox">${tiles}${bonus}</div>
<div class="bx-foot${ban ? ' has-ban' : ''}">${done ? '' : `<span class="bx-hint">${st.mine ? '每人从自己面前的 2 件里挑 1 件' : '两个人各拿一件'}</span>`}${btn('收下，继续 →', 'boxTake', null, { kind: 'pri', off: done ? '' : st.mine ? '两个人各要从自己面前挑一件' : '两个人各要指定一件' })}</div>${teamBadges(run)}`;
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
    const IT = st.kind === 'item';   // 星露奖励（v1.8，形状按方案页：kind 'item'、cols[pid].opts = [{id}]；拿取 / 满了替换走 itemTake，规则在 commands.js）
    const item = (id, p, owner, given) => (L ? cardHTML(id, flow.rewardUp(st, owner || p, id), { for: p, cst: !given }) : IT ? itemCardHTML(id, { pid: p }) : relicHTML(flow.relicItem(id), { cls: 'is-card' }));   // 第二幕起有已升级的奖励卡
    const unit = L ? '张' : IT ? '瓶' : '件';
    // UI 视觉系统 v2：卡直接放在场景上；点卡 = 选（再点取消）；"送给搭档"只在悬停 / 聚焦时出现；第 4 格只在真有赠予时出现
    const okMark = `<span class="rn-slot-ok"><span class="rn-okc">${ic('check', 16)}</span>${IT ? '已收下（放进瓶位）' : '已选 · 再点取消'}</span>`;   // 星露拿了就进瓶位，不能再改
    const col = (p, x) => {
      const c = st.cols[p], o = other(p), c2 = st.cols[o];
      const canReroll = !!(L && st.reroll && !c.locked && !c.none);
      const skipUpgrade = !!(L && st.skipUp && !c.rerolled && run.P[p].deck.some((card) => flow.upgradable(run, card)));
      const skipLabel = skipUpgrade ? '跳过 · 改为升级一张牌' : (L && st.skipUp && c.rerolled ? '跳过（已刷新，无锻星）' : '跳过');
      const pickedName = c.pick && c.pick !== 'skip' ? (L ? cardName(c.pick) : IT ? itemView(c.pick).name : (relicDef(c.pick) || {}).name) : '';   // 星露：名字读 ui/items.js itemView（规则 selectors.itemView）
      const status = c.none ? '本次没有奖励' : c.done ? (c.pick === 'skip' ? (skipUpgrade ? '已跳过 · 结算后锻星' : '已跳过') : (IT ? '已收下：' : '已选：') + pickedName) + (IT ? '' : ' · 继续前可改') : IT ? '点星露收下（瓶位满了会让你选换哪一瓶），或跳过' : `选 1 ${unit}，或跳过`;
      const gaveAny = c.opts.some((y) => y.gave);
      const slots = c.opts.map((x, i) => {
        if (x.gave) {
          return `<div class="rn-slot is-given" data-ts="rewardSlot" data-pid="${p}" data-i="${i}"><div class="rn-slot-c">${item(x.id, o, null, true)}<span class="rn-givenmark ts-${o}"><i class="rn-dot"></i>送给${esc(nm(A, o))}</span></div>
<div class="rn-slot-b">${btn('撤回', 'ungift', p, { sm: true, off: c2.pick === x.id ? `${nm(A, o)}已经选了它，撤回不了` : '' })}</div></div>`;
        }
        const isPick = c.pick === x.id;
        const gOff = L && transferWhy(x.id, 'gift', A.run.P[o].ch) ? transferWhy(x.id, 'gift', A.run.P[o].ch) : c2.none ? `${nm(A, o)}这次没有奖励，不能送` : gaveAny ? '每次奖励每人最多送 1 个' : isPick ? `这${unit}你自己选了` : '';
        const rrOff = c.rerolled ? '本次奖励已刷新过 1 张牌' : c.pick === 'skip' ? '已选跳过锻星，取消跳过后可刷新' : '';
        const rrBtn = canReroll && !c.rerolled ? btn('刷新', 'rreroll', p + ':' + i, { sm: true, off: rrOff, cls: 'rn-alt rn-rr', title: '将这张牌重抽为新卡（使用后本次跳过不再锻星）' }) : '';
        const tip = isPick ? '再点取消' : (c.done ? '改选这' : '选这') + unit;
        return `<div class="rn-slot${isPick ? ' is-sel' : ''}" data-ts="rewardSlot" data-pid="${p}" data-i="${i}"><div class="rn-slot-c" role="button" data-act="rpick" data-arg="${p}:${i}" title="${tip}">${item(x.id, p)}</div>
<div class="rn-slot-b">${isPick ? okMark : btn(`送给${esc(nm(A, o))}`, 'rgift', p + ':' + i, { kind: o, sm: true, off: gOff, cls: 'rn-alt' })}${isPick ? '' : rrBtn}</div></div>`;
      });
      if (c.recv) {
        const isPick = c.pick === c.recv.id, swap = c.done && !isPick && c.pick !== 'skip';
        slots.push(`<div class="rn-slot is-gift${isPick ? ' is-sel' : ''}" data-ts="rewardSlot" data-pid="${p}" data-i="r"><div class="rn-slot-c ts-${c.recv.from}" role="button" data-act="rpick" data-arg="${p}:r" title="${isPick ? '再点取消' : swap ? '换成这' + unit : '选这' + unit}"><span class="rn-giftframe"></span>${item(c.recv.id, p)}</div>
<div class="rn-slot-b">${isPick ? okMark : `<span class="rn-slot-tag ts-${c.recv.from}"><i class="rn-dot"></i>${swap ? `${esc(nm(A, c.recv.from))}送来的：点它换成这${unit}` : `${esc(nm(A, c.recv.from))}送来的`}</span>`}</div></div>`);
      }
      const footHint = c.none ? '' : c.pick === 'skip' ? '' : (canReroll ? (c.rerolled ? '<span class="rn-dim">已用刷新 · 跳过无锻星</span>' : '<span class="rn-dim">刷新 1 张与跳过锻星二选一</span>') : (skipUpgrade ? '' : '<span class="rn-dim">无补偿</span>'));
      return `<div class="rn-rcol rn-onscene ts-${p}" style="left:${x}px" data-ts="rewardCol" data-pid="${p}"><div class="rn-rcol-h">${nameChip(p, nm(A, p), p === 'p1' ? '1P' : '2P')}<span class="rn-rstatus${c.done ? ' is-done' : ''}">${esc(status)}</span></div>
<div class="rn-rslots">${slots.join('')}</div><div class="rn-rcol-f">${c.none ? '' : btn(c.pick === 'skip' ? '已跳过 · 再点取消' : skipLabel, 'rskip', p, { sm: true, on: c.pick === 'skip' })}${footHint}</div></div>`;
    };
    const ready = PIDS.every((p) => st.cols[p].done || st.cols[p].none);
    const waiting = PIDS.filter((p) => !st.cols[p].done && !st.cols[p].none).map((p) => nm(A, p)).join('、');
    return `${veil()}${topBar(run, '战后奖励')}<div class="rn-rw-title"><b>${esc(st.title)}</b><i>${st.gold ? `金币 <span class="rn-num">+${st.gold}</span> 已入账（两人同额）` : `各自选 1 ${unit}`}</i></div>
${col('p1', 56)}${col('p2', 824)}<div class="rn-foot" style="top:640px">${btn('继续', 'rnext', null, { kind: 'pri', off: ready ? '' : `${waiting}还没选：选一${unit}或跳过` })}</div>${skinDropHTML(claimForScreen(A))}${teamBadges(run)}`;   // 星绘卡面：精英 / 首领胜利后本机领一次（src/run/skins.js），底部居中一块获得演出
  },
  after(A, el) { playSkinDrop(A, el); },   // 星绘卡面获得演出：翻卡 + 品级光，一次性、每把钥匙只播一次
  act: {
    // 规则在 src/run/commands.js（选择到屏障前都能改；局域网每人点一次"继续"，两人都点才入组）
    rpick(A, a) {
      const [p, ref] = a.split(':'), st = A.step ? A.step() : A.run.step;
      // 星露奖励（v1.8）：点 = 收下（itemTake）；瓶位满了先弹"替换哪一瓶 / 放弃"（overlays.offerItem）
      if (st && st.kind === 'item') { const c = st.cols[p], x = ref === 'r' ? c.recv : c.opts[+ref]; if (c.locked) { A.toast('这一栏已经收下了', true); return; } if (x) offerItem(A, p, x.id); return; }
      A.cmd({ t: 'rpick', pid: p, who: p, ref: ref === 'r' ? 'r' : +ref });
    },
    rskip(A, p) { A.cmd({ t: 'rskip', pid: p, who: p }); },
    rreroll(A, a) { const [p, si] = a.split(':'); A.cmd({ t: 'rreroll', pid: p, who: p, i: +si }); },
    rgift(A, a) { const [p, si] = a.split(':'); A.cmd({ t: 'rgift', pid: p, who: p, i: +si }); },
    ungift(A, p) { A.cmd({ t: 'ungift', pid: p, who: p }); },
    rnext(A) { A.cmd({ t: 'rnext', pid: me(A) }); },
  },
};

/* ======================= 宝箱：艾瑟拉星舟残骸（两把锁） ======================= */
/* 开锁交互 v1（UI 交互 + 美术 2026-11-21，方案 A「双钥合匣」；版式与演出在 ../chest_fx.js）：
 * 点自己颜色的锁芯 = 转开自己的锁（局域网搭档的锁芯挂 data-off，显示点线环 + "等 X 转开"）；单人双控点星匣 / Enter / 空格 = 两把一起转开。
 * 两把都开 → 星匣开启演出（约 1.3 秒，点任意处跳过）→ 自动"打开星匣"进遗物三选（单人 / 局域网由主机发 chestGo；客户端也能点按钮）。规则与指令不变（commands.js unlock / chestGo）。 */
const CHEST_LOG = '“……第 3 次跃迁失败。我们把坐标留在这里，给后来的人。”';
const netOn = (A) => !!(A.net && A.net.active && A.net.active() && A.run && A.run.mode === 'net');
const chestKey = (run) => run.seed + ':' + run.path.length + ':' + (run.battleSeq || 0);
export const chest = {
  // 页面底：隙光帷幕 + 中间一扇透镜门（星匣就悬在门里，UI 美术 2026-11-21：不再是靛色方块 + 三层圆环的锁）
  sceneParams: () => ({ V: [800, 360], dial: [800, 352, 0], plate: 132, lens: 1, halo: 1 }),
  render(A) {
    const run = A.run, st = run.step, open = !!(st.locks.p1 && st.locks.p2), net = netOn(A), mine = net ? A.net.pid : null;
    const seats = {};
    for (const p of PIDS) seats[p] = { name: esc(nm(A, p)), bust: bustHTML(run.P[p].ch, nm(A, p), 64, 'ck-av'), open: !!st.locks[p], state: st.locks[p] ? 'done' : net && p !== mine ? 'wait' : 'go' };
    return `${veil()}${topBar(run, '宝箱')}${hdr(`第 ${run.floor} 层 · 艾瑟拉星舟残骸`, '另一艘艾瑟拉星舟——我们不是第一批迷失的星行者。残骸里的星匣有两把锁，两人各转开自己颜色的那把。')}
${chestMarkup({ seats, both: !net, open, gold: st.gold, log: CHEST_LOG })}
<div class="rn-foot ck-foot">${open ? btn('打开星匣 →', 'chestGo', null, { kind: 'pri' }) : ''}</div>${teamBadges(run)}`;
  },
  /** 每次重绘后：和上一次看到的锁比，新开的播演出（两端各播各的）；两把都开且演出播完 → 自动打开星匣（单人 / 主机）。读档回来已经全开的不播、不自动走。 */
  after(A, el) {
    const run = A.run, st = run && run.step;
    if (!st || st.t !== 'chest') return;
    const key = chestKey(run), cur = { p1: !!st.locks.p1, p2: !!st.locks.p2 };
    const S = A.ckSeen && A.ckSeen.key === key ? A.ckSeen : (A.ckSeen = { key, seen: Object.assign({}, cur), go: false });
    const prev = S.seen; S.seen = cur;
    const root = el && el.querySelector('.ck');
    if (!(cur.p1 && cur.p2) || (prev.p1 && prev.p2)) { chestAnimate(root, prev, cur, null); return; }
    const auto = !netOn(A) || A.net.role === 'host';   // 局域网只由主机自动发，客户端点按钮也行（先到的生效）
    chestAnimate(root, prev, cur, () => {
      const r = A.run, s = r && r.step;
      if (A.ckSeen !== S || S.go || !auto || !s || s.t !== 'chest' || chestKey(r) !== key) return;
      S.go = true; A.cmd({ t: 'chestGo', pid: me(A) });
    });
  },
  leave(A) { A.ckSeen = null; },   // 同种子重打会遇到同一宝箱，防重标志只属于本次进入。
  key(A, e) {
    if (e.key === 'Tab') { e.preventDefault(); return; }
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
    const st = A.run && A.run.step; if (!st || st.t !== 'chest') return;
    e.preventDefault();
    if (st.locks.p1 && st.locks.p2) chest.act.chestGo(A);
    else if (netOn(A)) { if (!st.locks[A.net.pid]) A.cmd({ t: 'unlock', pid: A.net.pid, who: A.net.pid }); }
    else A.cmd({ t: 'unlock', pid: me(A), who: 'both' });
  },
  act: {
    // 金币、星匣名字与品级按幕（acts.js）都在 commands.js
    unlock(A, p) { const st = A.run.step; if (st && st.locks && p !== 'both' && st.locks[p]) return; A.cmd({ t: 'unlock', pid: p === 'both' ? me(A) : p, who: p }); },
    chestGo(A) { const S = A.ckSeen; if (S && S.key === chestKey(A.run)) { if (S.go) return; S.go = true; } A.cmd({ t: 'chestGo', pid: me(A) }); },   // 跳过演出时自动那一下已经发过，这里不重复发
  },
};

/* ======================= 选牌器（升级 / 删卡 / 交换）：10 张一页，不滚动 ======================= */
const PER = 10;
function okCard(st, it) {
  if (st.mode === 'upgrade') return !it.up && !isCurse(it.id) && (!st.linked || isLinked(it.id));
  if (st.mode === 'give') return !transferWhy(it.id, 'trade', st.toCh);   // toCh：收牌人角色（卡的 notFor）
  if (st.mode === 'swap') { const d = cardDef(it.id); return !!(d && !d.starter && !isCurse(it.id) && d.char === st.ch); }   // 以物易物：本角色的非起始牌
  return true;
}
function offWhy(st, it) {
  if (it.up && st.mode === 'upgrade') return '这张已经升级过了';
  if (st.mode === 'upgrade' && isCurse(it.id)) return '诅咒不能升级';
  if (st.linked) return '共修只能选联动牌（刻印、引爆、伏星、给搭档格挡、挺身等）';
  if (st.mode === 'give') return transferWhy(it.id, 'trade', st.toCh) || '这张不能交';
  if (st.mode === 'swap') return '只收你自己的非起始牌';
  return '这张不能选';
}
/** 锻星对照（CORE_REV 25：升级比较原来只并排两张卡面）：质变标签（靛底，selectors.upgradeDiff.tags）+ 数值变化（素底，nums，"伤害 7→10"）；
 *  起始打击 / 防御（basic）只有数值，写明"只加数值"。没有升级版 → 空。cls 'is-col'：共修两栏的窄列，只放质变标签（数值看卡面）。 */
export function upDiffHTML(id, cls) {
  const d = upgradeDiff(id);
  if (!d) return '';
  const tags = d.tags.map((t) => `<span class="rn-chip is-ind" data-k="${esc(t.k)}">${esc(t.label)}</span>`);
  if (d.before.cost !== d.after.cost && !d.tags.some((t) => t.k === 'cost')) tags.push(`<span class="rn-chip is-ind" data-k="cost">费用 ${d.before.cost}→${d.after.cost}</span>`);
  const nums = cls === 'is-col' ? [] : d.nums.map((n) => `<span class="rn-chip" data-k="${esc(n.k)}">${esc(UP_NUM_NAME[n.k] || n.k)} ${n.from}→${n.to}</span>`);
  if (!tags.length && !nums.length) return '';
  return `<div class="rn-pk-diff ${cls || ''}" data-ts="upDiff" data-big="${d.big ? 1 : 0}">${tags.join('')}${!d.big ? '<span class="rn-chip" data-k="basic">只加数值</span>' : ''}${nums.join('')}</div>`;
}
export const pick = {
  render(A) {
    const run = A.run, st = A.step ? A.step() : run.step, P = run.P[st.pid], list = P.deck;   // 局域网：选牌可能在自己的车道里（A.step = 本机当前步骤）
    const pr = pickPair(run, st);
    if (pr) return pairHTML(A, st, pr);   // 单人双控的共修：两栏同屏
    const pages = Math.max(1, Math.ceil(list.length / PER));
    st.page = Math.max(0, Math.min(st.page || 0, pages - 1));
    const grid = list.slice(st.page * PER, st.page * PER + PER).map((it) => {
      const ok = okCard(st, it);
      return `<div class="rn-pk-c${ok ? '' : ' is-dis'}${st.sel === it.u ? ' is-sel' : ''}" data-act="pkSel" data-arg="${it.u}"${ok ? '' : ` data-off="${esc(offWhy(st, it))}"`}>${cardHTML(it.id, it.up, { s: 0.78, for: st.pid, own: true })}</div>`;
    }).join('');
    const sel = list.find((c) => c.u === st.sel);
    let cmp = `<div class="rn-pk-ph pv-pk-ph">${isvg('deck', { size: 48 })}<span>从左边选一张</span></div>`;
    if (sel) {
      if (st.mode === 'upgrade') cmp = `<div class="rn-pk-two"><div><span>升级前（现在）</span>${cardHTML(sel.id, false, { s: 0.92, for: st.pid })}</div>${ic('arrowR', 30)}<div><span>升级后</span>${cardHTML(sel.id, true, { s: 0.92, for: st.pid })}</div></div>${upDiffHTML(sel.id)}`;
      else if (st.mode === 'give') cmp = `<div class="rn-pk-two"><div><span>交出去</span>${cardHTML(sel.id, sel.up, { s: 0.92, for: st.pid })}</div>${ic('arrowR', 30)}<div><span>到${esc(nm(A, other(st.pid)))}牌组时（自动升级）</span>${cardHTML(sel.id, true, { s: 0.92, for: other(st.pid), own: true })}</div></div>${sel.up ? '' : upDiffHTML(sel.id)}`;
      else cmp = `<div class="rn-pk-two"><div><span>移除这张</span>${cardHTML(sel.id, sel.up, { s: 0.92, for: st.pid })}</div></div>`;
    }
    const verb = { upgrade: '确认升级', remove: '确认删除', give: '交给' + nm(A, other(st.pid)), swap: '换掉这张' }[st.mode];
    return `${veil()}${topBar(run, '选牌')}<div class="rn-hdr is-light is-left"><h2>${esc(st.title)}</h2><p>${esc(st.sub || '')} · ${esc(nm(A, st.pid))}的牌组 ${list.length} 张</p></div>
<div class="rn-pk-grid" data-ts="runPick">${grid}</div>
${pagerHTML(st.page, pages, 'pkPage', { dark: true, cls: 'rn-pk-pg', ts: 'pickPager' })}
<div class="rn-pk-cmp rn-panel ts-${st.by}"><h3>${{ upgrade: '升级比较', remove: '删除', give: '信物交换', swap: '以物易物' }[st.mode]}</h3>${cmp}
<div class="rn-row">${btn(esc(verb), 'pkGo', null, { kind: 'pri', off: sel ? '' : '先在左边选一张' })}${st.optional ? btn(st.mode === 'give' ? '不交' : '不选了', 'pkSkip') : ''}</div></div>${teamBadges(run)}`;
  },
  act: {
    // 操作者 = st.by（缺省牌组主人）；结算在 flow.applyPick（commands.js pkGo 调）。共修两栏：第二栏的 data-arg 带 "1:" 前缀，确认 / 不选了带 both
    pkSel(A, u) { const s = String(u), k = s.startsWith('1:'); A.cmd(Object.assign({ t: 'pkSel', pid: pickBy(A), u: +(k ? s.slice(2) : s) }, k ? { k: 1 } : {})); },
    pkPage(A, d) { const s = String(d), k = s.startsWith('1:'); A.cmd(Object.assign({ t: 'pkPage', pid: pickBy(A), d: +(k ? s.slice(2) : s) }, k ? { k: 1 } : {})); },
    pkGo(A, a) { A.cmd(Object.assign({ t: 'pkGo', pid: pickBy(A) }, a === 'both' ? { both: true } : {})); },
    pkSkip(A, a) { A.cmd(Object.assign({ t: 'pkSkip', pid: pickBy(A) }, a === 'both' ? { both: true } : {})); },
  },
};
/* —— 单人双控的共修：两栏选牌器（主流程 §5 灰盒未做项）。两人各替对方升 1 张联动牌，同屏各挑一张、一次确认；只列能升级的联动牌，每栏 8 张一页 ——
 * 局域网里两张选牌各进各的车道（各在自己的电脑上挑），不走这里。 */
const PER2 = 8;
function pairCol(A, s, k, x) {
  const P = A.run.P[s.pid], list = P.deck.filter((it) => okCard(s, it)), pre = k ? '1:' : '';
  const pages = Math.max(1, Math.ceil(list.length / PER2));
  s.page = Math.max(0, Math.min(s.page || 0, pages - 1));
  const grid = list.slice(s.page * PER2, s.page * PER2 + PER2).map((it) => `<div class="rn-pk-c pk2-c${s.sel === it.u ? ' is-sel' : ''}" data-act="pkSel" data-arg="${pre}${it.u}">${cardHTML(it.id, it.up, { s: 0.66, for: s.pid, own: true })}</div>`).join('');
  const sel = P.deck.find((c) => c.u === s.sel);
  const after = sel ? `<div class="pk2-after"><span>升级后</span>${cardHTML(sel.id, true, { s: 0.8, for: s.pid })}${upDiffHTML(sel.id, 'is-col')}</div>` : `<div class="pk2-after is-empty"><span>${list.length ? '点左边一张，这里看升级后' : '这一栏不用选'}</span></div>`;
  const pager = pagerHTML(s.page, pages, 'pkPage', { pre, cls: 'pk2-pg', ts: 'pickPager' });   // 翻页条同一个组件（局内查看岗 2026-11-21）
  const status = sel ? '已选：' + cardName(sel.id) : list.length ? `可选 ${list.length} 张` : '没有能升级的联动牌';
  return `<div class="pk2-col rn-panel ts-${s.by}" style="left:${x}px" data-ts="pickCol" data-pid="${s.by}"><div class="rn-rcol-h">${nameChip(s.by, nm(A, s.by), `替${nm(A, s.pid)}升级`)}<span class="rn-rstatus${sel ? ' is-done' : ''}">${esc(status)}</span></div>
<div class="pk2-body"><div class="pk2-grid">${grid || `<p class="pk2-none">${esc(nm(A, s.pid))}的牌组里没有能升级的联动牌</p>`}</div>${after}</div>${pager}</div>`;
}
function pairHTML(A, st, pr) {
  const run = A.run, need = [st, pr].filter((s) => s.sel == null && pairCan(run, s));
  return `${veil()}${topBar(run, '共修')}<div class="rn-hdr is-light"><h2>共修 · 两人各替对方升级 1 张联动牌</h2><p>只列能升级的联动牌（刻印、引爆、伏星、给搭档格挡、连携、挺身、呼应、输送、双人卡）· 两栏各挑一张，一起确认</p></div>
${pairCol(A, st, 0, 56)}${pairCol(A, pr, 1, 824)}<div class="rn-foot" style="top:742px">${btn('确认两人的升级', 'pkGo', 'both', { kind: 'pri', off: need.length ? `${need.map((s) => nm(A, s.by)).join('、')}还没选` : '' })}${st.optional && pr.optional ? btn('都不升了', 'pkSkip', 'both') : ''}</div>${teamBadges(run)}`;
}
const pickStep = (A) => (A.step ? A.step() : A.run.step);
const pickBy = (A) => pickStep(A).by || pickStep(A).pid;
/** 选牌步骤。mode：upgrade / remove / give；by = 谁在操作（颜色）；linked = 只列联动牌（共修）。 */
export function mkPick(o) { return Object.assign({ t: 'pick', page: 0, sel: null, optional: true, linked: false }, o); }

/* ======================= 归途星图碎片 / 虫洞 ======================= */
/* 归途星图碎片 / 虫洞（UI 美术 2026-11-21）：页面底的透镜门就是"虫洞门"，碎片与过场文字直接站在场景上（不再是靛色大面板 + 四个描边圆）。
 * 星图四段 = 透镜门外一圈四段弧（同归途星图页 meta_screen 的星盘语言）：点亮 = 泥金弧 + 柔光，未点亮 = 淡瓷白点线。 */
const FRAG_C = [800, 400], FRAG_R = 190;
function fragRing(n) {
  const [cx, cy] = FRAG_C, R = FRAG_R;
  const pt = (r, a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)].map((v) => v.toFixed(1));
  const arc = (r, a0, a1) => { const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1); return `M${x0},${y0}A${r},${r} 0 0 1 ${x1},${y1}`; };
  return `<svg class="pv-fring" viewBox="0 0 1600 900" aria-hidden="true">${[1, 2, 3, 4].map((i) => {
    const a0 = -135 + (i - 1) * 90 + 7, a1 = a0 + 76, mid = (a0 + a1) / 2, lit = i <= n, [lx, ly] = pt(R + 46, mid);
    return `<g class="pv-fseg${lit ? ' is-lit' : ''}${i === n ? ' is-new' : ''}" data-seg="${i}"><path class="g" d="${arc(R, a0, a1)}"/><path class="l" d="${arc(R, a0, a1)}"/>`
      + `<text x="${lx}" y="${(+ly + 7).toFixed(1)}">${lit ? esc(actOf(i).name) : `第 ${i} 段`}</text></g>`;
  }).join('')}</svg>`;
}
export const frag = {
  sceneParams: () => ({ V: FRAG_C, dial: [FRAG_C[0], FRAG_C[1], 0], plate: 132, lens: 1, halo: 1 }),
  render(A) {
    const run = A.run, n = actOf(run.act).frag, left = ['', '三', '两', '一', ''][n] || '';   // 本幕点亮第 n 段（acts.js frag）
    return `${veil()}${topBar(run, '归途星图')}${hdr('归途星图碎片', '守门者倒下后，虫洞门里飘出一段归途星图（两人共享这一片；同时点亮局外的归途星图）')}
${fragRing(n)}<div class="pv-fcore" data-ts="runFrag"><span class="ui-t-eyebrow">归途星图</span><b class="ui-num">${n}<span class="of"> / 4</span></b><i>${esc(actOf(n).name)} · 已点亮</i></div>
<p class="pv-quote">${n >= 4 ? '“星图拼完整了。回家的星径，就在眼前。”' : `“……还差${left}段。下一颗星球，在虫洞的那一头。”`}</p>
<div class="rn-foot" style="top:716px">${btn('穿越虫洞 →', 'fragGo', null, { kind: 'pri' })}</div>${teamBadges(run)}`;
  },
  act: { fragGo(A) { A.cmd({ t: 'fragGo', pid: me(A) }); } },   // flow.takeFrag（commands.js）；局域网两人都点才走
};
export const worm = {
  sceneParams: () => ({ V: [800, 300], dial: [800, 300, 0], plate: 196, lens: 1, halo: 1 }),
  render(A) {
    const run = A.run, W = actOf(run.act).worm, next = flow.hasNextAct(run);   // 过场文案按幕（acts.js worm）
    const note = flow.wormholeHealOf && run.asc && ascWormNote(run) ? ascWormNote(run) : '穿越时回满';
    const heal = PIDS.map((p) => `<span class="pv-heal ts-${p}">${bustHTML(run.P[p].ch, nm(A, p), 32, 'pv-heal-av')}<span>${esc(nm(A, p))}</span><b class="ui-num">+${flow.wormholeHealOf(run, p)}</b>${ic('heart', 18)}</span>`).join('');
    return `${veil()}${topBar(run, '虫洞')}<div class="rn-worm pv-worm" data-ts="runWorm"><b class="pv-worm-t">穿越虫洞${next ? ` · 前往第 ${run.act + 1} 幕` : ''}</b>${W.lines.map((t) => `<p>${esc(t)}</p>`).join('')}
<div class="pv-heals">${heal}</div><p class="pv-worm-n">生命：${esc(note)}；持有伊瑟之心只回已损失的 50%</p></div>
<div class="rn-foot" style="top:740px">${btn(next ? `抵达第 ${run.act + 1} 幕 →` : '走出虫洞 →', 'wormGo', null, { kind: 'pri' })}</div>${teamBadges(run)}`;
  },
  act: {
    wormGo(A) { A.cmd({ t: 'wormGo', pid: me(A) }); },   // 回血 → 有下一幕就进着陆，否则通关结算（flow.leaveWorm，commands.js）；局域网两人都点才走
  },
};

/* ======================= 结算（按幕显示：到达第几幕第几层、打倒了几个首领） ======================= */
const CN = ['', '一', '二', '三', '四'];
const actName = (n) => (n >= 4 ? '终幕' : `第${CN[n] || n}幕`);   // 第四幕对玩家叫"终幕"（同主菜单"继续旅程"）
export const result = {
  render(A) {
    const run = A.run, R = run.result || { win: false, floors: 0, pts: 0 }, S = run.st;
    // 结算（UI 美术 2026-11-21，设计系统 v2）：每人一块瓷面板 = 头（胸像 + 名签 + 到达）+ 四个读数 → 生命曲线（靛嵌片里的面积图）→ 最近入组 / 遗物（平底标签，不再是描边小方块）
    const CW = 824, CH = 92;
    const spark = (p) => {
      const P = run.P[p], l0 = P.hpLog, l = l0.length > 1 ? l0 : [l0[0] != null ? l0[0] : P.hp, l0[0] != null ? l0[0] : P.hp], mx = Math.max(...l, P.maxHp);
      const xy = l.map((v, i) => [Math.round((i * CW) / Math.max(1, l.length - 1)), Math.round(CH - 6 - (v / mx) * (CH - 14))]);
      const line = xy.map((q) => q.join(',')).join(' '), area = `0,${CH} ${line} ${CW},${CH}`, last = xy[xy.length - 1];
      return `<div class="pv-spark ts-${p}"><span class="pv-spark-k">生命曲线 · 每场战斗 / 营地后</span><svg viewBox="0 0 ${CW} ${CH}" width="${CW}" height="${CH}" aria-hidden="true"><polygon class="a" points="${area}"/><polyline class="l" points="${line}"/><circle class="d" cx="${last[0]}" cy="${last[1]}" r="4"/></svg></div>`;
    };
    const stat = (k, v) => `<span class="pv-rstat"><i>${k}</i><b class="ui-num">${v}</b></span>`;
    const per = (p) => {
      const P = run.P[p], last = P.deck.slice(-6).reverse();
      const cards = last.map((c) => `<span class="ui-tag pv-ctag ts-r-${(cardDef(c.id) || {}).rarity || 'common'}"><i class="pv-rdot"></i>${esc(cardName(c.id, c.up))}</span>`).join('');
      const relics = P.relics.slice(-3).reverse().map((r) => `<span class="ui-tag pv-rtag ts-r-${r.rarity || 'common'}" data-tipr="${esc(r.id || r.key || r.name)}">${relicIcon(r, { size: 20 })}<span>${esc(r.name)}</span>${r.res ? '<em>共鸣</em>' : ''}</span>`).join('');
      return `<div class="rn-res-p pv-res-p ui-p1 ts-${p}"><div class="pv-res-h">${bustHTML(P.ch, nm(A, p), 56, 'pg-res-av')}<div class="pv-res-id"><span class="ui-p3 is-pc">${esc(nm(A, p))} <small>${p === 'p1' ? '1P' : '2P'}</small></span><i>到达 ${actName(R.act || run.act)} · 第 ${R.floor != null ? R.floor : run.floor} 层</i></div>`
        + `<div class="pv-rstats">${stat('生命', `${P.hp}<span class="of">/${P.maxHp}</span>`)}${stat('倒下', S.downs[p])}${stat('牌组', P.deck.length)}${stat('遗物', P.relics.length)}</div></div>${spark(p)}`
        + `<div class="pv-res-row"><span class="pv-res-k">最近入组</span><div class="pv-tags">${cards || '<span class="pv-none">没有新牌</span>'}</div></div>`
        + `<div class="pv-res-row"><span class="pv-res-k">最近遗物</span><div class="pv-tags">${relics || '<span class="pv-none">没有遗物</span>'}</div>${btn('查看行囊', 'deck', p + ':relic', { sm: true, icon: 'deck', title: '查看' + nm(A, p) + '的全部遗物、牌组和物资' })}</div></div>`;
    };
    const title = R.win ? (R.allClear ? `通关 · 已走完全部 ${R.act} 幕 · ${esc(flow.bossName(run))}倒下了` : `第${CN[R.act] || R.act}幕通过 · ${esc(flow.bossName(run))}倒下了`) : `旅程中断 · ${actName(R.act || run.act)} 第 ${R.floor != null ? R.floor : run.floor} 层`;
    const sub = `${run.story && run.story.ending ? `结局 · ${esc(ENDING_NAME[run.story.ending.end] || '')} · ` : ''}${R.allClear ? '这是当前版本的最后一幕 · ' : ''}星图点已记进归途星图${R.rinLoss ? ' · 心结已解，下一次一起赢回来。' : run.flags.rinBossWin ? ' · 成就「冰释」' : ''}`;
    const coop = [['赠予出去 / 被搭档收下', `${S.gifts.p1 + S.gifts.p2} / ${S.giftTaken.p1 + S.giftTaken.p2}`], ['替搭档付钱', S.buyFor.p1 + S.buyFor.p2], ['合购共鸣遗物', S.coBuy], ['守夜 / 共修', `${S.watch} / ${S.cotrain}`]];
    return `${veil()}<div class="rn-hdr is-light pv-res-hdr${R.win ? ' is-win' : ''}"><h2>${title}</h2><p>${sub}</p></div>
<div class="rn-res-l pv-res-l" data-ts="runResult">${per('p1')}${per('p2')}</div>
<div class="rn-res-r pv-res-r"><div class="rn-panel rn-res-box"><h3>配合</h3><div class="rn-stat">${coop.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('')}</div><p class="pv-res-note">只展示，不评分</p></div>
${resultAccountHTML(run, R)}<div class="rn-foot pv-res-f">${btn('归途星图', 'toMeta')}${btn('主菜单', 'toTitle')}${btn('再来一局', 'again', null, { kind: 'pri' })}</div></div>`;
  },
  act: {
    toMeta(A) { A.go('meta'); },
    again(A) {
      if (A.net && A.net.active() && A.run.mode === 'net') { A.go('lanSelect'); return; }   // 局域网（主机）：房间还在，同一个房间直接进选角；客户端按主机的 presence 跟进（app_net.js）
      const chars = Object.assign({}, A.run.chars); A.go('select', { chars, seat: 'p1' });
    },
  },
};

export { CHARS };
