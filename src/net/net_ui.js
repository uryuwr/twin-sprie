/* 局域网联机 · 界面浮层（状态胶囊、等待 / 分歧条、报价确认、断线遮罩）。
 * 不改各屏的 render：这些都是联机才有的东西，单独一层挂在 #app 最上面（position: fixed），两块舞台（局内 / 战斗）都看得见。
 * 胶囊和等待条放在 .net-band 里：一块 1600×900 的设计坐标层，和舞台同一套"等比缩放 + 取整偏移"（A.fit），固定在设计坐标 y 806–896 的底边带，
 *   页面主按钮一律在 y ≤ 800（营地"结算"、物资"收下"…），窄屏 / 低高度 / 文字折行时也不会盖住（零碎交互岗 2026-11-21，修页面落地岗报的遮挡）：
 *   等待条最宽 1040、文字最多两行（line-clamp），按钮命中区 64 只在条里；头像小卡 / 牌组等覆盖层打开时等待条让开（不和它们抢底边）。
 * 只在值变化时写 DOM（缓存上一次的 HTML）；分歧倒计时只在有分歧时挂一个 500ms 的 setTimeout 链，分歧结束即停（待机零计时器）。
 * 按钮走事件委托 data-net="动作[:参数]"。
 * 每人自己的当前步骤（commands.viewOf）：先到地图上的人看到"X 还在选奖励 · 可以先投票"；车道里搭档在挑牌时看到"X 在挑牌"。 */
import { esc } from '../run/ui/widgets.js';
import { barState, offersFor, pendingSplit, viewOf, aheadOf, onMap, laneOf } from '../run/commands.js';
import * as flow from '../run/flow.js';
import { eventById } from '../run/events.js';
import { cardName, relicDef } from '../run/core_adapter.js';
import { NODE_INFO } from '../run/data/run_data.js';
import { PARTNER_FIRST } from '../tutorial/tips.js';

const SCR_TEXT = { map: '在地图上', reward: '选卡中', box: '在分东西', shop: '在逛商店', camp: '在营地', pick: '在挑牌', event: '在看事件', chest: '在开宝箱', split: '分头行动中',
  frag: '在看星图碎片', worm: '在看虫洞过场', result: '在看结算', battle: '战斗中', lanSelect: '在选角色', lobbyHost: '在房间里', lobbyJoin: '在房间里', title: '在主菜单' };
const OV_TEXT = { deck: '在看牌组', set: '在看设置', codex: '在看星录' };
/** 先完成的人"已经做完了什么"、还在这一步的人"在做什么"（屏障步骤，见 commands.AHEAD）。 */
const DONE_TEXT = { reward: '选完奖励', box: '选好物资', shop: '离开商队', event: '看完事件' };
const DOING_TEXT = { reward: '还在选奖励', box: '还在挑物资', shop: '还在逛商店', event: '还在看事件', camp: '还在营地', frag: '还在看星图碎片', worm: '还在看虫洞过场', chest: '还在开宝箱', split: '还在分头行动' };
const BAND_W = 1600, BAND_H = 900;

export function createNetUi(o) {
  const { doc, N, A } = o;
  const win = doc.defaultView || globalThis;
  const root = doc.createElement('div');
  root.className = 'net-ui';
  root.setAttribute('data-ts', 'netUi');
  root.innerHTML = '<div class="net-band" data-ts="netBand"><div class="net-cap" data-ts="netCap"></div><div class="net-bar" data-ts="netBar"></div></div>'
    + '<div class="net-prompt" data-ts="netPrompt"></div><div class="net-block" data-ts="netBlock"></div>';
  (o.mount || doc.body).appendChild(root);
  const band = root.children[0];
  const el = { cap: band.children[0], bar: band.children[1], prompt: root.children[1], block: root.children[2] };
  const last = { cap: null, bar: null, prompt: null, block: null };
  let tickT = 0, bandKey = '';
  const put = (k, html) => {
    if (last[k] === html) return;
    last[k] = html;
    el[k].innerHTML = html;
    el[k].classList.toggle('is-on', !!html);
  };
  /** 底边带跟舞台同一套缩放（A.fit：resize 时由外壳算好）；值没变不写。 */
  function place() {
    const f = A.fit || { k: 1, x: 0, y: 0 };
    const k = f.k > 0 ? f.k : 1, key = Math.round(f.x) + ',' + Math.round(f.y) + ',' + k;
    if (key === bandKey) return;
    bandKey = key;
    band.style.width = BAND_W + 'px';
    band.style.height = BAND_H + 'px';
    band.style.transform = `translate(${Math.round(f.x)}px,${Math.round(f.y)}px) scale(${k})`;
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-net]');
    if (!b) return;
    const [k, arg] = b.getAttribute('data-net').split(':');
    N.uiAction(k, arg);
  });
  root.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  // 外壳的 resize 先算 A.fit（它先注册），这里跟着挪；头像小卡开合只切类名、不重绘页面：点完再看一次要不要让开
  const onResize = () => place();
  if (win && win.addEventListener) win.addEventListener('resize', onResize);
  const onStageClick = () => update();
  if (A.stage && A.stage.addEventListener) A.stage.addEventListener('click', onStageClick);

  const nm = (p) => (A.run ? flow.nameOf(A.run, p) : p === 'p1' ? '1P' : '2P');
  const btn = (label, act, cls) => `<button type="button" class="net-btn${cls ? ' ' + cls : ''}" data-net="${act}"><span>${esc(label)}</span></button>`;
  const say = (html) => `<span class="net-say">${html}</span>`;
  /** 头像小卡 / 覆盖层（牌组、设置、星录）开着：等待条让开（它们也用底边，等待条在最上层会压住它们的按钮）。 */
  const covered = () => !!A.ov || !!(A.stage && A.stage.querySelector && A.stage.querySelector('.sm-team.is-on'));

  function partnerStatus() {
    const p = N.partnerPres;
    if (!N.peer) return '离线';
    if (!p) return '在线';
    const base = (p.ov && OV_TEXT[p.ov]) || SCR_TEXT[p.scr] || '在线';
    return !p.ov && p.tip && PARTNER_FIRST[p.tip] ? PARTNER_FIRST[p.tip] : base;   // 主流程 §9：搭档第一次遇到某个概念 → 本机胶囊一行小字
  }

  function capHTML() {
    if (!N.active()) return '';
    if (N.battleOn() && N.linkState === 'open' && N.peer) return '';   // 战斗里收起：战斗 HUD 的搭档面板已经写着"思考中 / 预备 / 已准备"
    const me = N.pid, mate = me === 'p1' ? 'p2' : 'p1';
    const link = N.linkState === 'open' ? '' : N.linkState === 'retry' || N.linkState === 'connecting' ? ' · 连接中…' : N.linkState === 'failed' ? ' · 连接失败' : '';
    const code = N.info.code ? `房间 <b>${esc(N.info.code)}</b>` : '建房中…';
    const mateName = A.run ? nm(mate) : mate === 'p1' ? '主机' : '搭档';
    return `<span class="net-dot${N.peer && N.linkState === 'open' ? ' is-on' : ''}"></span><span>局域网 · ${code} · 你是 ${me === 'p1' ? '1P（主机）' : '2P'}${link}</span>`
      + `<span class="net-mate ts-${mate}">${esc(mateName)}：${esc(partnerStatus())}</span>`;
  }

  function barHTML() {
    const run = A.run;
    if (N.active() && N.role === 'client' && N.hostLost && !run) return `${say(`主机断开了 · 房间 ${esc(N.info.code)} · 等待主机恢复（主机"继续上一局局域网存档"后会自动回到这一局）`)}${btn('不等了', 'giveup')}`;
    if (!N.active() || !run || run.mode !== 'net' || N.battleOn() || covered()) return '';
    const me = N.pid, mate = me === 'p1' ? 'p2' : 'p1', st = run.step, parts = [];
    const view = viewOf(run, me), mateView = viewOf(run, mate);
    const split = pendingSplit(run);
    const v = run.mv && run.mv.at === run.pos ? run.mv : null;
    const lab = (k) => (k ? (NODE_INFO[run.map.type[k]] || [''])[0] : '');
    const mateVote = v && v[mate] ? `（投了「${esc(lab(v[mate]))}」）` : '';
    // —— 地图投票（本机在地图上：两人都回来了，或自己先到） ——
    if (!view && v) {
      if (split === 'map') {
        const left = Math.ceil(N.splitLeft() / 1000);
        parts.push(`${say(`意见不一致：你投「${esc(lab(v[me]))}」，${esc(nm(mate))}投「${esc(lab(v[mate]))}」· ${left > 0 ? left + ' 秒后星盘裁决' : '星盘裁决中…'}`)}${btn('跟' + nm(mate) + '走', 'follow', 'is-pri')}`);
      } else if (v[me] && !v[mate]) parts.push(`${say(`你投了「${esc(lab(v[me]))}」✓ · 等${esc(nm(mate))}${mateView ? '回到地图再投' : '投票'}`)}${btn('催一下', 'nudge')}`);
      else if (!v[me] && v[mate]) parts.push(`${say(`${esc(nm(mate))}投了「${esc(lab(v[mate]))}」· 点同一个节点就一起出发`)}${onMap(run) ? btn('跟' + nm(mate) + '走', 'follow', 'is-pri') : ''}`);
    }
    // —— 先完成的人：自己先到地图，搭档还在这一步 / 还在挑牌 ——
    if (aheadOf(run, me)) {
      parts.push(`${say(`你已${DONE_TEXT[st.t] || '完成'} ✓ · ${esc(nm(mate))}${DOING_TEXT[st.t] || '还没好'}：可以先投票、看计划路线`)}${btn(st.t === 'shop' ? '回商店' : '回去改选', 'unbar')}${v && v[me] ? '' : btn('催一下', 'nudge')}`);
    } else if (!view && st == null && laneOf(run, mate).length) {
      const L = laneOf(run, mate)[0];
      parts.push(`${say(`${esc(nm(mate))}在挑牌：${esc(L.title || '')} · 可以先投票、看计划路线`)}${v && v[me] ? '' : btn('催一下', 'nudge')}`);
    }
    // —— 搭档先到地图了，自己还在这一步 ——
    if (view && view === st && aheadOf(run, mate)) parts.push(say(`${esc(nm(mate))}已${DONE_TEXT[st.t] || '完成'}，先去地图了${mateVote} · 你选好点"继续"就过去`));
    else if (view && view.t === 'pick' && (view.by || view.pid) === me && !mateView && v && v[mate]) parts.push(say(`${esc(nm(mate))}已在地图上${mateVote} · 挑完就过去`));
    // —— 事件：投票 / 默契暗选（本机在事件这一步） ——
    if (view && view.t === 'event' && view.phase === 'choose') {
      const ev = eventById(view.ev);
      if (view.votes) {
        const lab2 = (key) => { if (!key) return ''; const [k, who] = key.split(':'); return k + (who ? `（${nm(who)}来）` : ''); };
        if (split === 'event') {
          const left = Math.ceil(N.splitLeft() / 1000);
          parts.push(`${say(`意见不一致：你选 ${esc(lab2(view.votes[me]))}，${esc(nm(mate))}选 ${esc(lab2(view.votes[mate]))} · ${left > 0 ? left + ' 秒后星盘裁决' : '星盘裁决中…'}`)}${btn('跟' + nm(mate) + '选', 'evFollow', 'is-pri')}`);
        } else if (view.votes[me] && !view.votes[mate]) parts.push(`${say(`你选了 ${esc(lab2(view.votes[me]))} ✓ · 等${esc(nm(mate))}`)}${btn('催一下', 'nudge')}`);
        else if (!view.votes[me] && view.votes[mate]) parts.push(`${say(`${esc(nm(mate))}选了 ${esc(lab2(view.votes[mate]))}：选同一个就结算`)}${btn('跟' + nm(mate) + '选', 'evFollow', 'is-pri')}`);
      }
      if (ev.st === 'secret') {
        const s = view.secret || {};
        parts.push(say(`默契暗选：你${s[me] ? '已暗选 ✓' : '还没选'} · ${esc(nm(mate))}${s[mate] ? '已暗选 ✓（看不到选了什么）' : '还没选'}`));
      }
    }
    // —— 屏障（两人都在同一步：营地结算 / 碎片 / 虫洞 / 后面还有步骤的物资与奖励） ——
    if (view && view === st && !aheadOf(run, me) && !aheadOf(run, mate)) {
      const b = barState(run);
      if (b[me] && !b[mate]) parts.push(`${say(`你已点"继续" ✓ · 等${esc(nm(mate))}（改了选择会取消准备）`)}${btn('取消', 'unbar')}${btn('催一下', 'nudge')}`);
      else if (!b[me] && b[mate]) parts.push(say(`${esc(nm(mate))}已经好了，等你`));
    }
    // —— 旁观搭档挑牌（选牌器只有操作者能点；战斗等两人都挑完一起开） ——
    if (view && view.t === 'pick' && (view.by || view.pid) !== me) parts.push(say(`${esc(nm(view.by || view.pid))}在挑牌：${esc(view.title || '')}${st && st.t === 'battle' ? ' · 挑完一起进入战斗' : ''}`));
    if (view && view.t === 'battle') parts.push(say('等待开战…'));
    return parts.join('<i class="net-sep"></i>');
  }

  function promptHTML() {
    const run = A.run;
    if (!N.active() || !run || run.mode !== 'net' || N.battleOn()) return '';
    const list = offersFor(run, N.pid);
    const st = run.step;
    if (list.length) {
      const o2 = list[0];
      let what = '';
      if (o2.kind === 'rm') what = `${nm(o2.from)}想替你付一次删卡（${o2.price} 金，${nm(o2.from)}付）：收下后你自己挑删哪张`;
      else if (o2.kind === 'cobuy') { const r = relicDef(st.cr[o2.i].id) || {}; what = `${nm(o2.from)}发起合购共鸣遗物「${r.name || ''}」：两人各付一半（你付约 ${o2.price}）`; }
      else {
        const w = o2.where === 'cc' ? st.cc[o2.i] : o2.where === 'cr' ? st.cr[o2.i] : st.shelf[o2.where.slice(2)][o2.i];
        const name = o2.where === 'cr' ? (relicDef(w.id) || {}).name : cardName(w.id);
        what = `${nm(o2.from)}想送你「${name || ''}」（${o2.price} 金，${nm(o2.from)}付）`;
      }
      // 对方已离店（局内流程 §3.1 对照表）："收下 / 婉拒"弹在他当前所在的界面（多半是地图）；不回应先挂着，商店这一步结束（两人都离店）时视为婉拒、不扣钱
      const away = st && st.t === 'shop' && aheadOf(run, N.pid) ? '<small data-ts="netOfferAway">你已离开商队：在这里收下也算数；两人都离店前不回应 = 婉拒，不扣钱</small>' : '';
      return `<div class="net-pcard" data-ts="netOffer"><p>${esc(what)}</p><div class="net-row">${btn(o2.kind === 'cobuy' ? '同意合购' : '收下', 'offerY:' + o2.id, 'is-pri')}${btn(o2.kind === 'cobuy' ? '不了' : '婉拒', 'offerN:' + o2.id)}</div>${away}${list.length > 1 ? `<small>还有 ${list.length - 1} 份等你回应</small>` : ''}</div>`;
    }
    // 先到地图上的人收到迟到的赠予（局内流程 §2.2："已经离开的一方在他当前所在的界面问'换成这张？'，出发前不回应 = 不换"）
    if (st && st.t === 'reward' && aheadOf(run, N.pid)) {
      const col = st.cols[N.pid];
      if (col && col.recv && col.pick !== col.recv.id) {
        const key = col.recv.id + '|' + col.recv.from;
        if (N.giftSeen !== key) {
          const name = st.kind === 'card' ? cardName(col.recv.id) : (relicDef(col.recv.id) || {}).name || '';
          return `<div class="net-pcard" data-ts="netLateGift"><p>${esc(nm(col.recv.from))}送来「${esc(name)}」：换成这张？（不回应 = 保留你原来选的）</p><div class="net-row">${btn('换成这张', 'rtake', 'is-pri')}${btn('不换', 'rkeep:' + key)}</div></div>`;
        }
      }
    }
    return '';
  }

  function blockHTML() {
    if (!N.active()) return '';
    if (N.role === 'host' && A.run && !N.peer && N.everPeer) {
      return `<div class="net-bcard"><b>搭档断线了</b><p>等待重连…（搭档重新打开页面或网络恢复后会自动回到这里）</p><p class="net-dim">回不来也可以把这一局转为单人双控继续：规则不变，一人操控两名角色。</p><div class="net-row">${btn('转为单人继续', 'single', 'is-pri')}</div></div>`;
    }
    if (N.role === 'client' && A.run && (N.linkState === 'retry' || N.linkState === 'connecting')) {
      return `<div class="net-bcard"><b>和主机的连接断了</b><p>正在重连…</p><div class="net-row">${btn('回主菜单', 'giveup')}</div></div>`;
    }
    return '';
  }

  function update() {
    place();
    put('cap', capHTML());
    put('bar', barHTML());
    put('prompt', promptHTML());
    put('block', blockHTML());
    // 分歧倒计时：只在有分歧时挂一个短计时器，分歧结束即停
    const need = N.active() && A.run && pendingSplit(A.run) && !N.battleOn();
    if (need && !tickT) tickT = setTimeout(() => { tickT = 0; update(); }, 500);
    else if (!need && tickT) { clearTimeout(tickT); tickT = 0; }
  }

  return {
    update,
    destroy() {
      if (tickT) clearTimeout(tickT); tickT = 0;
      if (win && win.removeEventListener) win.removeEventListener('resize', onResize);
      if (A.stage && A.stage.removeEventListener) A.stage.removeEventListener('click', onStageClick);
      root.remove();
    },
    el: root,
  };
}
