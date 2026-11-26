/* 局内步骤界面（二）：商店（牧风人商队）与分头行动（店∥营）。
 * 商店（主流程 #12，v1.1 单人双控）：两个人的个人货架（各 5 张，1 张半价）+ 共享柜台（2 张通用 / 双人卡、2 件个人遗物、1 件共鸣遗物、删卡）。
 *   UI 视觉系统 v2（2026-11-21，口径 design/商店与经济_v1.md §6）：点卡 = 货架主人买；"代付"（算"替搭档付钱"的 1 件，每店每人 1 件）悬停才出现；
 *   "柜台付钱的人"= 点队伍条头像或 Tab 切换，只管共享柜台、遗物和删卡；共鸣遗物 = 点了合购（两人各付一半）；遗物说明进浮签。
 * 分头行动（v1.2）：先定"谁逛店、谁扎营"，两边各做一件事，下一层汇合；升级 / 删卡的选牌在汇合时依次进行。 */
import { esc, btn, ic, cardHTML, relicHTML, topBar, teamBadges, nameChip, priceTag } from '../widgets.js';
import { cardName, transferWhy, plainText } from '../../core_adapter.js';
import { removePrice } from '../../rules_local.js';
import * as SH from '../../shop.js';
import * as flow from '../../flow.js';
import { ECON } from '../../data/run_data.js';
import { relicIcon, relicMedal, svg as isvg } from '../../../ui/icons.js';
import { bustHTML } from '../portraits.js';
import { itemSlotHTML } from '../../../ui/items.js';   // 星露（v1.8）
import { offerItem } from '../overlays.js';

const { other, PIDS } = flow;
const nm = (A, p) => flow.nameOf(A.run, p);
const veil = () => '<div class="rn-pagebg"></div>';   // 背景 = 全局舞台 page 场景（app.js 切）；无 WebGL 时兜底渐变（pages.css）
const lack = (A, who, n) => `${nm(A, who)}的金币不够：还差 ${n - A.run.P[who].gold}（普通战一场约 14–18）`;

export const shop = {
  render(A) {
    // UI 视觉系统 v2 重排（交互口径 design/商店与经济_v1.md §6）：点卡 = 货架主人买；柜台 / 遗物 / 删卡 = "付钱的人"买（点队伍条头像或 Tab 切换）；
    // "代付 / 送给搭档 / 替搭档删"悬停才出现；按钮上不写角色名（归属由位置和栏头名签表达，名字在 title 里）；离开 = 右上 B1。
    const run = A.run, st = run.step, o = run.op || 'p1', t = other(o), who = (q) => nm(A, q);
    const sold = (w) => `<span class="rn-price is-off"><small>已售出 → ${esc(nm(A, w.to))}</small></span>`;
    const shelfWare = (p, i, w) => {
      const q = other(p), pay = SH.payPrice(run, w, p), off = w.sold ? '已售出' : SH.buyWhy(run, st, 'sh' + p, i, p, p, who);
      const card = `<div class="rn-ware-c" role="button" data-act="buy" data-arg="sh${p}:${i}:${p}:${p}"${off ? ` data-off="${esc(off)}"` : ''} title="${esc(nm(A, p))}买：${pay}${w.half ? '（半价）' : ''}">${cardHTML(w.id, false, { s: 0.762, for: p, cst: 1 })}</div>`;
      const alt = w.sold ? '' : btn('代付', 'buy', `sh${p}:${i}:${q}:${p}`, { kind: q, sm: true, cls: 'rn-alt', off: SH.buyWhy(run, st, 'sh' + p, i, q, p, who), title: `${nm(A, q)}替${nm(A, p)}付 ${SH.payPrice(run, w, q)}（每店每人 1 件）` });
      return `<div class="rn-ware${w.sold ? ' is-sold' : ''}">${w.half && !w.sold ? '<span class="rn-half">半价</span>' : ''}${card}${w.sold ? sold(w) : priceTag(pay, { off: !!off, was: w.half ? pay * 2 : 0 })}${alt}</div>`;
    };
    // 货架栏头（局内查看岗 2026-11-21，制作人 #4）：名签旁常驻"这个人现在有多少钱"；说明只留一句（"半价"由卡顶小签自己说）
    const purse = (p, cls, ts) => `<span class="pv-purse ${cls || ''}" data-ts="${ts || 'shopGold'}" data-pid="${p}" title="${esc(nm(A, p))}现在的金币">${ic('coin', 20)}<b>${run.P[p].gold}</b></span>`;
    const shelf = (p, x) => `<div class="rn-shelf rn-onscene ts-${p}" style="left:${x}px" data-ts="shopShelf" data-pid="${p}"><div class="rn-shelf-h">${nameChip(p, nm(A, p) + '的货架', '')}${purse(p)}<span class="rn-dim">点卡就买 · ${esc(nm(A, other(p)))}可代付</span><span class="rn-sp"></span>
${btn(`刷新 ${SH.refreshPrice(run, p)}`, 'shopRefresh', p, { sm: true, icon: 'swap', off: SH.refreshWhy(run, st, p, who), title: `${nm(A, p)}付 ${SH.refreshPrice(run, p)}：换掉没卖出的货（每店 1 次）` })}</div>
<div class="rn-wares">${st.shelf[p].map((w, i) => shelfWare(p, i, w)).join('')}</div></div>`;
    // 共享柜台"意向 + 优先星"（局内流程 §3.1 v1.1；规则 shop.js wantWhy / clashWhy）：局域网里柜台的卡 / 个人遗物点一下 = 挂"想买"（搭档看得见），再点 = 买下；
    // 两人都想要同一件时优先星在谁手上谁能买，买下后优先星交出去。单人双控一个人决定，点了直接买（不挂意向）。
    const lan = run.mode === 'net';
    const wantTag = (where, i) => {
      const ws = SH.wantersOf(st, where, i);
      if (!ws.length) return '';
      if (ws.length === 2) { const h = run.prio || 'p1'; return `<span class="rn-want is-both" data-ts="shopWant" data-who="both" title="两人都想买：优先星在${esc(nm(A, h))}手上，${esc(nm(A, h))}先买，买下后优先星交给${esc(nm(A, other(h)))}">${ic('prio', 16)}都想买 · ${esc(nm(A, h))}先</span>`; }   // 小签要短（柜台第一格贴着面板左边）：全文进 title
      return `<span class="rn-want ts-${ws[0]}" data-ts="shopWant" data-who="${ws[0]}"><i class="rn-dot"></i>${esc(nm(A, ws[0]))}想买</span>`;
    };
    /** 柜台一件的主点击：单人 = 付钱的人直接买；局域网 = 先"想买"、再"买下"。 */
    const cpick = (where, i, pay) => {
      const mine = lan && SH.wantsOf(st, o).includes(SH.wantKey(where, i));
      if (lan && !mine) return { act: 'want', arg: `${where}:${i}:${o}`, off: SH.wantWhy(run, st, where, i, o), title: `想买（${nm(A, t)}看得见）：再点一次买下 ${pay}`, mine };
      return { act: 'buy', arg: `${where}:${i}:${o}:${o}`, off: SH.buyWhy(run, st, where, i, o, o, who), title: `${nm(A, o)}买下：${pay}`, mine };
    };
    const unwant = (where, i, k) => (k.mine ? btn('撤掉想买', 'want', `${where}:${i}:${o}`, { sm: true, cls: 'rn-alt', title: '撤掉"想买"：让给搭档（想送给搭档也先撤掉）' }) : '');   // 挂了想买 = 给自己买：这一格换成"撤掉"（柜台竖向只放得下一颗次按钮）
    const ccWare = (i, w) => {
      const pay = SH.payPrice(run, w, o), k = w.sold ? { act: 'buy', arg: '', off: '已售出', title: '', mine: false } : cpick('cc', i, pay), off = k.off;
      return `<div class="rn-ware${w.sold ? ' is-sold' : ''}${k.mine ? ' is-want' : ''}">${w.sold ? '' : wantTag('cc', i)}<div class="rn-ware-c" role="button" data-act="${k.act}" data-arg="${k.arg}"${off ? ` data-off="${esc(off)}"` : ''} title="${esc(k.title)}">${cardHTML(w.id, false, { s: 0.762, for: o, cst: 1 })}</div>
${w.sold ? sold(w) : priceTag(pay, { off: !!off, note: k.mine ? '再点买下' : '' })}${w.sold ? '' : k.mine ? unwant('cc', i, k) : btn('送给搭档', 'buy', `cc:${i}:${o}:${t}`, { kind: t, sm: true, cls: 'rn-alt', off: SH.buyWhy(run, st, 'cc', i, o, t, who), title: `${nm(A, o)}付 ${pay}，给${nm(A, t)}` })}</div>`;
    };
    const crWare = (i, w) => {
      const r = flow.relicItem(w.id), rar = r.rarity || 'common';
      const tile = (act, arg, off, title, icon) => `<div class="rn-thing ts-r-${rar}" role="button" data-act="${act}" data-arg="${arg}"${off ? ` data-off="${esc(off)}"` : ''} data-tipr="${esc(r.id || r.key || r.name)}" title="${esc(title)}"><span class="rn-thing-ic is-medal">${relicMedal(r, { size: 64 })}</span><b>${esc(r.name)}</b></div>`;   // 一件一图（icon 参数留着兼容旧调用，不再使用）
      if (w.sold) return `<div class="rn-ware is-relic is-sold">${tile('', '', '已售出', r.name, r.res ? 'swap' : 'rock')}${sold(w)}</div>`;
      if (r.res) {
        const off = SH.coBuyWhy(run, st, i, who);
        return `<div class="rn-ware is-relic">${tile('cobuy', i, off, `共鸣遗物 ${w.price}：${nm(A, 'p1')}付 ${SH.coHalf(run, w, 'p1')}、${nm(A, 'p2')}付 ${SH.coHalf(run, w, 'p2')}，两人都得到`, 'swap')}${priceTag(Math.ceil(w.price / 2), { off: !!off, note: '各付' })}</div>`;
      }
      const pay = SH.payPrice(run, w, o), k = cpick('cr', i, pay), off = k.off;
      return `<div class="rn-ware is-relic${k.mine ? ' is-want' : ''}">${wantTag('cr', i)}${tile(k.act, k.arg, off, k.title, 'rock')}${priceTag(pay, { off: !!off, note: k.mine ? '再点买下' : '' })}
${k.mine ? unwant('cr', i, k) : btn('送给搭档', 'buy', `cr:${i}:${o}:${t}`, { kind: t, sm: true, cls: 'rn-alt', off: SH.buyWhy(run, st, 'cr', i, o, t, who), title: `${nm(A, o)}付 ${pay}，给${nm(A, t)}` })}</div>`;
    };
    const rmSelf = SH.removeWhy(run, st, o, o, who), rmPt = SH.removeWhy(run, st, o, t, who);
    const rm = `<div class="rn-ware is-rm rn-rmv"><div class="rn-thing" role="button" data-act="rm" data-arg="self"${rmSelf ? ` data-off="${esc(rmSelf)}"` : ''} title="从${esc(nm(A, o))}的牌组删 1 张（每店每副牌组 1 次）"><span class="rn-thing-ic">${ic('deck', 30)}</span><b>删卡</b></div>
${priceTag(removePrice(run, o, o), { off: !!rmSelf })}${btn(`替搭档删 ${removePrice(run, t, o)}`, 'rm', 'pt', { kind: t, sm: true, cls: 'rn-alt', off: rmPt, title: `${nm(A, o)}付钱，从${nm(A, t)}的牌组删 1 张` })}</div>`;
    const head = lan
      ? `你付钱 · 点一下 = 想买（${esc(nm(A, t))}看得见），再点 = 买下 · 两人想要同一件时优先星在谁手上谁先买 · 替搭档付钱 ${st.gave[o]}/1`
      : `付钱的人：<b>${esc(nm(A, o))}</b>（点下方头像或 Tab 切换）· 替搭档付钱 ${esc(nm(A, 'p1'))} ${st.gave.p1}/1 · ${esc(nm(A, 'p2'))} ${st.gave.p2}/1`;
    // 星露（v1.8；形状按方案页：st.items[pid] = [{id, price, sold}]，买 = buy 指令 where 'it' + pid，满了先选替换哪一瓶）：柜台里两人各一行、每行两瓶，点瓶 = 那个人买给自己
    const itemWares = st.items ? `<span class="ui-vrule"></span><div class="pv-shop-its" data-ts="shopItems">${PIDS.map((p) => `<span class="ui-p3 is-pc ts-${p}"><i class="rn-dot"></i>${esc(nm(A, p))}</span>${(st.items[p] || []).slice(0, 2).map((w, i) => {
      const P = run.P[p], off = w.sold ? '已售出' : P.gold < w.price ? lack(A, p, w.price) : '';
      return `<span class="pv-shop-it${w.sold ? ' is-sold' : ''}">${itemSlotHTML(w.id, { pid: p, slot: i, size: 48, act: 'buyItem', off, ts: 'shopItem' })}${w.sold ? '<span class="rn-price is-off"><small>已售出</small></span>' : priceTag(w.price, { off: !!off })}</span>`;
    }).join('')}`).join('')}</div>` : '';
    const discTag = st.discount && st.discount < 1 ? `<span class="rn-chip is-ind">✦ 星辉 ${Math.round(st.discount * 100)} 折</span>` : '';
    const counter = `<div class="rn-counter rn-panel" data-ts="shopCounter"><div class="rn-counter-h"><span class="rn-ptitle">共享柜台</span>${discTag}${purse(o, 'is-light', 'shopGoldPay')}<span class="rn-dim">${head}</span></div>
<div class="rn-wares">${st.cc.map((w, i) => ccWare(i, w)).join('')}<span class="ui-vrule"></span>${st.cr.map((w, i) => crWare(i, w)).join('')}${itemWares}${rm}</div></div>`;
    // "离开商队"并进右上一组（topBar o.right）：原来单独放在 y 80，压住 2P 货架栏头的"刷新"（制作人 #4 错位遮盖）
    return `${veil()}${topBar(run, '星际行商', { right: btn('离开行商', 'leaveShop', null, { kind: 'pri', icon: 'arrowR', cls: 'pv-leave' }) })}
${shelf('p1', 56)}${shelf('p2', 824)}${counter}${teamBadges(run, { payer: o })}`;
  },
  act: {
    op(A, p) { A.run.op = p; A.render(); },
    // 规则在 src/run/commands.js → shop.js（价格、代付上限、合购、删卡、刷新）；局域网的买给搭档 / 合购变成"等对方收下"的报价
    buy(A, a) { const [where, si, payer, to] = a.split(':'); A.cmd({ t: 'buy', pid: payer, where, i: +si, to }); },
    // 星露：瓶位有空 = 直接买；满了先弹"替换哪一瓶 / 放弃"，选完把 replace 带进 buy 指令
    buyItem(A, a) { const [p, si] = a.split(':'), w = (A.run.step.items && A.run.step.items[p] || [])[+si]; if (w) offerItem(A, p, w.id, { cmd: { t: 'buy', pid: p, where: 'it' + p, i: +si, to: p } }); },
    want(A, a) { const [where, si, p] = a.split(':'); A.cmd({ t: 'want', pid: p, where, i: +si }); },   // 共享柜台"想买"（局域网；切换）
    cobuy(A, si) { A.cmd({ t: 'cobuy', pid: A.run.op || 'p1', i: +si }); },
    shopRefresh(A, p) { A.cmd({ t: 'shopRefresh', pid: p, who: p }); },
    rm(A, who) { A.cmd({ t: 'rm', pid: A.run.op || 'p1', who }); },
    leaveShop(A) { A.cmd({ t: 'leaveShop', pid: (A.net && A.net.active() && A.net.pid) || 'p1' }); },
  },
  key(A, e) {
    if (e.key === 'Tab') { e.preventDefault(); if (!e.repeat) { A.run.op = other(A.run.op || 'p1'); A.render(); } }
  },
};

/* ======================= 分头行动（店∥营） ======================= */
export const split = {
  render(A) {
    const run = A.run, st = run.step;
    let body;
    if (!st.shopPid) {
      // 先定谁去商店（UI 美术 2026-11-21）：两张可点的瓷卡，每张 = 两枚胸像各带去处图标（商店 / 营地），不再是两个名签 + "＋"
      const who = (p, k) => `<span class="pv-sw ts-${p}">${bustHTML(run.P[p].ch, nm(A, p), 64, 'pv-sw-av')}<b>${esc(nm(A, p))}</b><i>${isvg(k === 'shop' ? 'n-shop' : 'n-camp', { size: 24 })}${k === 'shop' ? '逛星际行商' : '留空间补给站'}</i></span>`;
      body = `<div class="rn-split-pick pv-split-pick">${PIDS.map((p) => `<div class="rn-split-opt pv-split-opt ui-p1" role="button" data-act="splitAssign" data-arg="${p}"><div class="rn-split-who pv-split-who">${who(p, 'shop')}${who(other(p), 'camp')}</div><p>${esc(nm(A, p))}去星际行商：自己的货架、删卡；${esc(nm(A, other(p)))}留在空间补给站：休憩、锻星或守夜</p></div>`).join('')}</div>`;
    } else {
      const buyer = st.shopPid, camper = other(buyer), B = run.P[buyer], price = removePrice(run, buyer);
      const wares = st.shop.shelf[buyer].map((w, i) => {
        const sig = transferWhy(w.id, 'buy');
        const b = w.sold ? btn(`已售出 → ${esc(nm(A, w.to))}`, null, null, { sm: true, off: '已售出' })
          : btn(`买 ${SH.payPrice(run, w, buyer)}`, 'splitBuy', `${i}:${buyer}`, { kind: buyer, sm: true, off: st.done[buyer] ? '已经离店了' : B.gold < SH.payPrice(run, w, buyer) ? lack(A, buyer, SH.payPrice(run, w, buyer)) : '' })
            + btn('买给搭档', 'splitBuy', `${i}:${camper}`, { kind: camper, sm: true, title: `${nm(A, buyer)}付钱，给${nm(A, camper)}`, off: st.done[buyer] ? '已经离店了' : sig || st.gave ? '这次只能替搭档付 1 件' : B.gold < SH.payPrice(run, w, buyer) ? lack(A, buyer, SH.payPrice(run, w, buyer)) : '' });
        return `<div class="rn-ware${w.sold ? ' is-sold' : ''}">${w.half && !w.sold ? '<span class="rn-half">半价</span>' : ''}${cardHTML(w.id, false, { s: 0.8, for: buyer, cst: 1 })}<div class="rn-ware-b">${b}</div></div>`;
      }).join('');
      const C = run.P[camper], heal = flow.healOf(C, flow.restPctOf(run));
      const SPLIT_IC = { rest: 'hp', smith: 'engrave', watch: 'block' };
      const campOpt = (k, title, desc) => `<div class="rn-copt pv-copt${st.camp === k ? ' is-on' : ''}" data-act="splitCamp" data-arg="${k}"${st.done[camper] && st.camp !== k ? ' data-off="已经完成营地行动"' : ''}><span class="pg-cico">${isvg(SPLIT_IC[k], { size: 28 })}</span><span class="pv-copt-t"><b>${title}</b><span>${desc}</span></span>${st.camp === k ? `<i>${ic('check', 16)}已选</i>` : ''}</div>`;
      const head = (p, where, done, doneTxt, extra) => `<div class="rn-shelf-h pv-split-h">${bustHTML(run.P[p].ch, nm(A, p), 40, 'pv-sw-av')}<span class="ui-p3 is-pc ts-${p}">${esc(nm(A, p))}</span><b>${where}</b>${extra || ''}${done ? `<span class="pv-done">${ic('check', 16)}${doneTxt}</span>` : ''}</div>`;
      body = `<div class="rn-split-shop rn-panel ts-${buyer}">${head(buyer, '星际行商', st.done[buyer], '已离开', `<span class="pv-purse is-light" data-ts="shopGold" data-pid="${buyer}" title="${esc(nm(A, buyer))}现在的金币">${ic('coin', 20)}<b>${B.gold}</b></span>`)}<div class="rn-wares">${wares}</div>
<div class="rn-row">${st.rm ? btn(st.rm === true ? '删一张牌 · 汇合后挑' : `删一张牌 · 已付 ${st.rm}`, 'splitRemove', null, { sm: true, off: st.rm === true ? '汇合后挑要删的那张' : '已付钱：汇合后挑要删的那张' }) : btn(`删一张牌（${price}）`, 'splitRemove', null, { sm: true, off: st.done[buyer] ? '已经离店了' : B.gold < price ? lack(A, buyer, price) : '' })}${btn('离开', 'splitLeave', null, { sm: true, off: st.done[buyer] ? '已经离开了' : '' })}</div></div>
<div class="rn-split-camp rn-panel ts-${camper}">${head(camper, '空间补给站', st.done[camper], '已完成')}<div class="rn-copts">
${campOpt('rest', '休憩', `回复 ${Math.round(flow.restPctOf(run) * 100)}% 最大生命：+${heal}（${C.hp} → ${C.hp + heal}）`)}${campOpt('smith', '锻星', '升级自己的 1 张牌（汇合时挑）')}${campOpt('watch', '守夜（双人）', `我不行动；${esc(nm(A, buyer))}回来后休憩并锻星`)}</div></div>`;
    }
    const join = st.shopPid && st.done.p1 && st.done.p2;
    return `${veil()}${topBar(run, '分头行动')}<div class="rn-hdr is-light"><h2>分头行动 · 店∥营</h2><p>${st.shopPid ? '各去一处，下一层汇合' : '先定谁去商店、谁留在营地'}${st.note ? ' · ' + esc(st.note) : ''}</p></div>
<div class="rn-split" data-ts="runSplit">${body}</div><div class="rn-foot" style="top:742px">${st.shopPid ? btn('汇合并继续 →', 'splitJoin', null, { kind: 'pri', off: join ? '' : '两边都完成后才能汇合（商店点"离店"，营地选一项）' }) : ''}</div>${teamBadges(run)}`;
  },
  act: {
    // 规则在 src/run/commands.js（谁逛店谁扎营、买 / 删 / 离店、营地、汇合）
    splitAssign(A, p) { A.cmd({ t: 'splitAssign', pid: (A.net && A.net.active() && A.net.pid) || p, who: p }); },
    splitBuy(A, a) { const [si, to] = a.split(':'); A.cmd({ t: 'splitBuy', pid: A.run.step.shopPid, i: +si, to }); },
    splitRemove(A) { A.cmd({ t: 'splitRemove', pid: A.run.step.shopPid }); },
    splitLeave(A) { A.cmd({ t: 'splitLeave', pid: A.run.step.shopPid }); },
    splitCamp(A, k) { A.cmd({ t: 'splitCamp', pid: other(A.run.step.shopPid), k }); },
    splitJoin(A) { A.cmd({ t: 'splitJoin', pid: (A.net && A.net.active() && A.net.pid) || 'p1' }); },
  },
};
