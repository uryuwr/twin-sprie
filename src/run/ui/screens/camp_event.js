/* 局内步骤界面（三）：营地（休憩 / 锻星 / 守夜 / 共修）与 ？事件（四种双人结构）。
 * 营地（主流程 #13）：两栏各选一项、选择公开；一方守夜 → 另一方四个选项置灰，改选"两件事"（休憩 / 锻星任意组合）；
 *   共修两人都选才成立（各替对方升 1 张联动牌 + 各回 10%），只有一人选按锻星结算。结算条件按"甲 × 乙"组合写（坑 F2）。
 * 事件（主流程 #15）：左侧插图位（生图）、右侧标题 + 结构徽记 + 一句规则 + 正文 + 选项；结果框每人得失分行写。 */
import { svg as isvg, relicIcon, relicMedal } from '../../../ui/icons.js';
import { itemView, itemIcon } from '../../../ui/items.js';   // 星露（v1.8）
import { eventArt } from '../event_art.js';
import { bustHTML } from '../portraits.js';
import { esc, btn, ic, topBar, teamBadges, nameChip } from '../widgets.js';
import * as flow from '../../flow.js';
import { EVENTS, EV_ST, eventById, resolveEvent, optLabel, optDesc, eventText, needWhy, talkLines, eventRelicItem } from '../../events.js';
import { ECON } from '../../data/run_data.js';

const { other, PIDS } = flow;
const nm = (A, p) => flow.nameOf(A.run, p);
const me = (A) => (A.net && A.net.active() && A.net.pid) || 'p1';   // 局域网 = 本机座位；单人双控记成 1P
const veil = () => '<div class="rn-pagebg"></div>';   // 背景 = 全局舞台 page 场景（app.js 切）；无 WebGL 时兜底渐变（pages.css）

/* ======================= 营地 ======================= */
const CAMP_IC = { rest: 'hp', smith: 'engrave', watch: 'block', cotrain: 'link' };   // 营地四个选项的图标（icons.js）
export const camp = {
  sceneParams: (A) => ({ V: [800, 470], warm: A.run && A.run.step && A.run.step.fire ? 0.85 : 0.55 }),   // 页面底：篝火的暖光聚在两栏中间（虫洞门前的营地更暖）
  render(A) {
    const run = A.run, st = run.step;
    const col = (p, x) => {
      const o = other(p), mine = st.ch[p], his = st.ch[o], P = run.P[p], heal = flow.healOf(P, flow.restPctOf(run)), watched = his === 'watch';
      const opt = (k, title, desc, off) => {
        off = watched ? `${nm(A, o)}在为你守夜：在下面选两件事` : off || flow.campWhy(run, st, p, k);
        return `<div class="rn-copt${mine === k ? ' is-on' : ''}" data-act="camp" data-arg="${p}:${k}"${off ? ` data-off="${esc(off)}"` : ''}><span class="pg-cico">${isvg(CAMP_IC[k], { size: 32 })}</span><b>${title}</b><span>${desc}</span>${mine === k ? `<i>${ic('check', 16)}${esc(nm(A, p))}选了这个${k === 'cotrain' && his !== 'cotrain' ? `（等${esc(nm(A, o))}也选共修；没凑成按锻星结算）` : ''}</i>` : ''}</div>`;
      };
      const two = watched ? `<div class="rn-two"><b>${esc(nm(A, o))}为你守夜：你可以做两件事</b><div class="rn-row">${[0, 1].map((j) => ['rest', 'smith'].map((k) => btn(`${j + 1} · ${k === 'rest' ? '休憩' : '锻星'}${st.two[p][j] === k ? ' ✓' : ''}`, 'two', `${p}:${j}:${k}`, { sm: true, kind: st.two[p][j] === k ? p : '', off: k === 'rest' ? flow.restWhy(run, p) : '' })).join('')).join('<i class="pv-vsep"></i>')}</div></div>` : '';
      const doneP = watched ? st.two[p].filter(Boolean).length === 2 : !!mine;
      return `<div class="rn-rcol rn-panel ts-${p} is-camp" style="left:${x}px" data-ts="campCol" data-pid="${p}"><div class="rn-rcol-h">${bustHTML(P.ch, nm(A, p), 56, 'pg-col-av')}${nameChip(p, nm(A, p), `生命 ${P.hp} / ${P.maxHp}`)}<span class="rn-rstatus${doneP ? ' is-done' : ''}">${doneP ? `${ic('check', 16)}已选` : watched ? '选两件事' : '选一项'}</span></div>
<div class="rn-copts">${opt('rest', '休憩', `回复 ${Math.round(flow.restPctOf(run) * 100)}% 最大生命：+${heal}（${P.hp} → ${P.hp + heal}）`)}${opt('smith', '锻星', '升级自己的 1 张牌（升级前 / 后并排比较）')}
${opt('watch', '守夜（双人）', `我这次不行动（下一场战斗第 1 回合 +8 格挡）；${esc(nm(A, o))}可以做两件事（休憩 / 锻星任意组合，可重复）`)}
${opt('cotrain', '共修（双人）', `两人都选才成立：替${esc(nm(A, o))}升 1 张联动牌（不升自己的），两人各回 ${Math.round(flow.cotrainPctOf(run) * 100)}% 生命`)}</div>${two}</div>`;
    };
    const ok = flow.campReady(st);
    return `${veil()}${topBar(run, '空间补给站')}<div class="rn-hdr is-light"><h2>${st.fire ? '空间补给站 · 虫洞门前（最后一层）' : '空间补给站'}</h2><p>各选一项；对方的选择是公开的，方便凑共修${st.fire ? ' · 首领战前最后一次休整' : ''}</p></div>
${col('p1', 56)}${col('p2', 824)}<div class="rn-foot" style="top:742px">${st.fire && !st.talked && !run.story ? btn('篝火夜谈（不占行动，可跳过）', 'talk') : ''}${btn('结算 →', 'campGo', null, { kind: 'pri', off: ok ? '' : '两人都要选好（被守夜的一方要选好两件事）' })}</div>${teamBadges(run)}`;
  },
  act: {
    // 规则在 src/run/commands.js → flow.campWhy / resolveCamp（组合表、伊瑟之心、守夜者的警觉）；局域网两人都点"结算"才结算
    camp(A, a) { const [p, k] = a.split(':'); A.cmd({ t: 'camp', pid: p, who: p, k }); },
    two(A, a) { const [p, j, k] = a.split(':'); A.cmd({ t: 'two', pid: p, who: p, j: +j, k }); },
    talk(A) { A.cmd({ t: 'talk', pid: me(A) }); },
    campGo(A) { A.cmd({ t: 'campGo', pid: me(A) }); },
  },
};

/* ======================= ？事件 ======================= */
/* 规则与文案都在 src/run/events.js（resolveEvent）；这里只收集选择。单人双控：共同决定直接选，一人付出点"谁来"，默契只选一次（视为默契），各选各的两栏。 */
const optLabelA = (A, o) => optLabel(A.run, o);
/* 事件里的遗物（一件一图，src/ui/icons.js relicIcon）：选项里会给遗物的，标题前画它的图标；结算后结果框下方列出得到的遗物（st.relics = resolveEvent 的 out.relics）。 */
const evRelic = (key) => Object.assign({ key }, eventRelicItem(key));
const optRelicIc = (o) => { const f = (o.fx || []).find((x) => x.op === 'relic'); return f ? `<span class="rn-ev-ric" data-tipr="${esc(f.key)}">${relicIcon(evRelic(f.key), { size: 20 })}</span>` : ''; };
const gotRelics = (st) => ((st.relics || []).length || (st.items || []).length ? `<div class="rn-ev-got">${(st.relics || []).map((k) => { const r = evRelic(k); return `<span class="ts-r-${r.rarity || 'common'}" data-tipr="${esc(k)}">${relicMedal(r, { size: 40 })}<b>${esc(r.name || '')}</b></span>`; }).join('')}`
  + (st.items || []).map((k) => `<span class="ts-r-${itemView(k).rarity}" data-tipi="${esc(k)}" data-ts="evItem"><span class="pv-it ts-r-${itemView(k).rarity}" style="width:40px;height:40px">${itemIcon(k, { size: 28 })}</span><b>${esc(itemView(k).name)}</b></span>`).join('') + '</div>' : '');   // 星露（v1.8）：事件给的星露（形状按方案页：结果字段 items）
const optDescA = (A, o) => optDesc(A.run, o);

export const event = {
  render(A) {
    const run = A.run, st = run.step, ev = eventById(st.ev), S = EV_ST[ev.st];
    const talk = talkLines(run, ev).map((t) => `<br><b>${esc(t.name)}</b>：“${esc(t.line)}”`).join('');
    let body = '';
    if (st.phase === 'done') {
      body = `<div class="rn-ev-res rn-panel">${st.res.map(esc).join('<br>')}${gotRelics(st)}</div>`;
      if (st.offer) body += `<div class="rn-row">${btn('收下（自动升级）', 'offerYes', null, { kind: 'pri' })}${btn('婉拒', 'offerNo')}</div>`;
      body += `<div class="rn-row">${btn('继续 →', 'evNext', null, { kind: 'pri', off: st.offer ? '先决定收下还是婉拒' : '' })}</div>`;
    } else if (ev.st === 'joint' || ev.st === 'claim') {
      body = ev.opts.map((o) => {
        const need = needWhy(run, o);
        const bs = o.who ? PIDS.map((p) => btn(`${esc(nm(A, p))}${esc(o.whoTxt || '来')}`, 'evPick', `${o.k}:${p}`, { kind: p, sm: true })).join('') : btn('选这个', 'evPick', o.k, { sm: true, off: need });
        return `<div class="rn-ev-opt rn-panel"><span class="rn-ev-k">${esc(o.k)}</span><div class="rn-ev-d"><b>${optRelicIc(o)}${esc(optLabelA(A, o))}</b><span>${esc(optDescA(A, o))}</span></div><div class="rn-ev-b">${bs}</div></div>`;
      }).join('');
    } else if (ev.st === 'secret') {
      body = ev.opts.map((o) => `<div class="rn-ev-opt rn-panel"><span class="rn-ev-k">${esc(o.k[0])}</span><div class="rn-ev-d"><b>${optRelicIc(o)}${esc(o.label)}</b><span>${esc(o.desc)}</span></div><div class="rn-ev-b">${btn(ev.secret === 'same' ? '选这朵' : '选这个', 'evSecret', o.k, { sm: true })}</div></div>`).join('')
        + `<p class="rn-dim">${esc(ev.same ? ev.same.desc : Object.values(ev.combo || {}).find((c) => c.best)?.desc || '')} · 单人双控：只选一次，视为默契</p>`;
    } else if (ev.st === 'each') {
      body = `<div class="rn-ev-each">${PIDS.map((p) => `<div class="rn-ev-col rn-panel ts-${p}"><div class="rn-rcol-h">${nameChip(p, nm(A, p), '')}<span class="rn-rstatus${st.each[p] ? ' is-done' : ''}">${st.each[p] ? `${ic('check', 16)}已选` : '选一项'}</span></div>
${ev.opts.map((o) => { const off = needWhy(run, o, p); const selected = st.each[p] === o.k && (!ev.hiddenVotes || run.mode !== 'net' || A.net?.pid === p); return `<div class="rn-ev-opt is-sm"><div class="rn-ev-d"><b>${optRelicIc(o)}${esc(o.labels?.[run.chars[p]] || o.label)}</b><span>${esc(optDescA(A, o))}</span></div>${btn(selected ? '✓' : '选', 'evEach', `${p}:${o.k}`, { sm: true, kind: selected ? p : '', off })}</div>`; }).join('')}</div>`).join('')}</div>
<div class="rn-row">${btn('结算 →', 'evEachGo', null, { kind: 'pri', off: st.each.p1 && st.each.p2 ? '' : '两人都要选好' })}</div>`;
    }
    return `${veil()}${topBar(run, '事件')}${eventArt(ev.id) ? `<div class="rn-ev-art pg-evart" data-ts="runEvArt"><img src="${eventArt(ev.id)}" alt="" draggable="false"><b>${esc(ev.loc)}</b></div>` : `<div class="rn-ev-art pg-emblem"><span class="pg-emb-ic">${isvg(ev.icon || 'n-unknown', { size: 96 })}</span><b>${esc(ev.loc)}</b><i>事件</i></div>`}
<div class="rn-ev-main" data-ts="runEvent"><h2>${esc(ev.name)}</h2><div class="rn-ev-tag"><span class="rn-chip is-ind">${esc(S[0])}</span><span class="rn-dim">${esc(S[1])} · ${esc(ev.loc)}</span></div>
<p class="rn-ev-text">${esc(eventText(run, ev))}${talk}</p>${body}</div>${teamBadges(run)}`;
  },
  act: {
    // 规则在 src/run/commands.js → events.resolveEvent；局域网：共同决定 / 认领 = 两人投票（不一致 5 秒后星盘），默契 = 各自暗选、都选了才翻开，各选各的 = 两人都点"结算"
    evPick(A, key) { const [k, p] = key.split(':'); A.cmd({ t: 'evPick', pid: me(A), k, who: p || undefined }); },
    evSecret(A, k) { A.cmd({ t: 'evSecret', pid: me(A), k }); },
    evEach(A, a) { const [p, k] = a.split(':'); A.cmd({ t: 'evEach', pid: p, who: p, k }); },
    evEachGo(A) { A.cmd({ t: 'evEachGo', pid: me(A) }); },
    offerYes(A) { A.cmd({ t: 'offerYes', pid: me(A) }); },
    offerNo(A) { A.cmd({ t: 'offerNo', pid: me(A) }); },
    evNext(A) { A.cmd({ t: 'evNext', pid: me(A) }); },
  },
};

export { EVENTS };
