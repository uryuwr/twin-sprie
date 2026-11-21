/* 流派星座（局内）的纯 Node 单测：node tools/run/test_constellation.mjs（约 1 秒，不开浏览器、不占槽位）。
 * 覆盖：constellationProgress（点亮 / 重复卡只算一颗 / 升级版同本体 / 快成型 / 成型 = REWARD.formedAt）、pickPreview（会点亮哪颗星、
 *   已有不加星、拿了就成型）、最顺配对；界面：奖励 / 商店的选卡徽章（有流派才画、数字与预览对、"成型"小字只在拿了就成型时出现、
 *   起始牌 / 双人卡没有、赠出去的那格没有、命中区 ≥ 64 的写法）、星座盘内容、卡牌浮签的星座行、头像小卡的三枚星座；
 *   卡面徽章（card.js：完整卡面有、精简卡没有、opts.cst=false 不画）；设置开关（默认开、写 localStorage、写 <html data-cst>、设置页有这一行）。
 * 输出逐条 FAIL，最后一行 PASS|FAIL；有失败退出码 1。SELFCHECK=1 故意造一条失败（UI设计/坑.md #51）。 */
const mem = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
globalThis.localStorage = mem;
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
class E {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.kids = []; this._html = null; this._text = null; this.style = {}; this.className = ''; this.title = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(c) { this.kids.push(c); return c; }
  set innerHTML(v) { this._html = String(v); this.kids = []; }
  get innerHTML() { return this._html || ''; }
  set textContent(v) { this._text = String(v); this.kids = []; }
  get outerHTML() {
    const a = Object.assign({}, this.attrs);
    if (this.className) a.class = this.className;
    const st = Object.entries(this.style).map(([k, v]) => k + ':' + v).join(';');
    if (st) a.style = st;
    const at = Object.entries(a).map(([k, v]) => ` ${k}="${escA(v)}"`).join('');
    const inner = this._html != null ? this._html : this._text != null ? this._text : this.kids.map((k) => k.outerHTML).join('');
    return `<${this.tag}${at}>${inner}</${this.tag}>`;
  }
}
const htmlEl = new E('html');
globalThis.document = { createElement: (t) => new E(t), getElementById: () => null, documentElement: htmlEl };

const core = await import('../../src/core/index.js');
const flow = await import('../../src/run/flow.js');
const CS = await import('../../src/run/constellation.js');
const G = await import('../../src/ui/constellations.js');
const W = await import('../../src/run/ui/widgets.js');
const { SCREENS } = await import('../../src/run/ui/screens/index.js');
const { renderOverlay, overlayAct } = await import('../../src/run/ui/overlays.js');
const { buildCard } = await import('../../src/battle/cards/card.js');

let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : String(typeof info === 'object' ? JSON.stringify(info) : info).slice(0, 300)); } };
if (process.env.SELFCHECK) check('自检：故意失败', false);

/* ---------- 1. 进度与预览（纯函数） ---------- */
const FORM = core.REWARD.formedAt;
check('成型阈值 = REWARD.formedAt', CS.FORM_AT === FORM && FORM === 4, FORM);
const L1 = G.cstStars('L1').map((s) => s.id), N1 = L1.length;
const SUP = G.cstStars('L1').findIndex((s) => s.role === 'sup'), NF = G.cstStars('L1').filter((s) => s.role === 'fin').length, NS = N1 - 3 - NF;   // 第一颗辅星的星位、终星 / 辅星个数   // 星数从 CORE_PIECES 现算（卡池扩充会改）
const deck0 = core.starterConfig('lutia').deck.map((id) => ({ id, up: false }));
let P = CS.constellationProgress(deck0, 'lutia');
check('起始牌组：三个星座都是 0 颗', P.length === 3 && P.every((x) => x.have === 0 && !x.formed && !x.near) && P.map((x) => x.code).join() === 'L1,L2,L3', P.map((x) => [x.code, x.have]));
check('星数 = 核心件数', P.every((x) => x.total === core.CORE_PIECES.lutia[x.code].length));
const deck3 = deck0.concat([{ id: L1[0], up: false }, { id: L1[0], up: true }, { id: L1[1], up: true }, { id: L1[SUP], up: false }]);
P = CS.constellationProgress(deck3, 'lutia');
const p1 = P.find((x) => x.code === 'L1');
check('同名卡多份只算一颗、升级版同本体', p1.have === 3 && p1.lit[0] && p1.lit[1] && p1.lit[SUP] && !p1.lit[2], p1.lit);
check('差 1 颗 = 快成型', p1.near && !p1.formed);
check('分组计数：主星 2 / 3、辅星 1', p1.roles.core.have === 2 && p1.roles.core.total === 3 && p1.roles.sup.have === 1 && p1.roles.fin.total === NF && p1.roles.sup.total === NS, p1.roles);
let pv = CS.pickPreview(deck3, L1[2]);
check('预览：没拿过的星 → 点亮第 2 颗、拿了就成型', pv.length === 1 && pv[0].code === 'L1' && pv[0].star === 2 && !pv[0].already && pv[0].after === FORM && pv[0].formsNow, pv);
pv = CS.pickPreview(deck3, L1[0]);
check('预览：已有的星 → 不加星、不算成型', pv[0].already && pv[0].after === 3 && !pv[0].formsNow);
const noKey = ['starRing', 'meteorSlash', 'starDance', 'starChase'];
check('4 星缺质变件时仍未成型', !CS.cstProgress(noKey, 'L1').formed && CS.cstProgress(noKey, 'L1').near);
check('补普通核心仍未成型，补质变件才成型', !CS.pickPreview(noKey, 'starBrand')[0].formsNow && CS.pickPreview(noKey, 'starSea')[0].formsNow);
pv = CS.pickPreview(deck0, L1[3]);
check('预览：0 颗时拿一张不成型', !pv[0].formsNow && pv[0].after === 1);
const deck5 = deck3.concat([{ id: L1[2] }, { id: L1[3] }]);
const p5 = CS.cstProgress(deck5, 'L1');
check('5 颗 = 已成型（不再是快成型）', p5.formed && !p5.near && p5.have === 5);
check('已成型时再拿也不报"成型"', !CS.pickPreview(deck5, L1[SUP + 1])[0].formsNow);
check('起始牌 / 双人卡 / 通用卡没有星座', CS.pickPreview(deck0, 'strike').length === 0 && CS.pickPreview(deck0, 'concert').length === 0 && CS.pickPreview(deck0, 'starWall').length === 0);
check('别人角色的卡按卡所属星座算（送来的菲尔卡）', CS.pickPreview(deck0, 'blastShell')[0].code === 'G3');
check('名字取星录文案', CS.cstName('L2') === '星盾守誓' && CS.cstName('G3') === '引爆火' && CS.cstName('XX') === '星座');
check('最顺配对：L1×G3、L2×G2，L3 没有', CS.cstPartner('L1') === 'G3' && CS.cstPartner('G2') === 'L2' && CS.cstPartner('L3') === null);

/* ---------- 2. 界面：选卡徽章 / 星座盘 / 浮签行 / 头像小卡 ---------- */
const run = flow.newRun(777, { p1: 'lutia', p2: 'gunner' }, 'single');
run.P.p1.deck.push({ u: 900, id: L1[0], up: false }, { u: 901, id: L1[1], up: false }, { u: 902, id: L1[SUP], up: false });
W.setCardDeck((pid) => run.P[pid].deck);
W.setCardOwner((pid) => run.P[pid].ch);
const chip = W.cardHTML(L1[2], false, { for: 'p1', cst: 1 });
check('选卡徽章：有流派的卡才画（cst + for）', /class="cst-chips cst-rm"/.test(chip) && /data-act="cst" data-arg="L1" data-cstp="L1"/.test(chip), chip.slice(-600));
check(`选卡徽章：点亮数 3/${N1}、预览金圈`, chip.includes(`>3<i>/${N1}</i></span>`) && /class="cst-pv"/.test(chip));
check('选卡徽章：拿了就成型 → 星芒 + "成型"小字', /<em><svg class="cst-fs"[^>]*>.*?<\/svg><span>成型<\/span><\/em>/.test(chip) && chip.includes('is-forms'));
check('选卡徽章：不写 title（悬停有星座盘，避免双重提示）', !/class="cst-chip[^"]*"[^>]* title=/.test(chip));
const chipHave = W.cardHTML(L1[0], false, { for: 'p1', cst: 1 });
check('已有的星：没有预览圈、没有"成型"', !chipHave.includes('cst-pv') && !chipHave.includes('<em>'));
check('不开 cst 不画（牌组查看、选牌器）', !W.cardHTML(L1[2], false, { for: 'p1' }).includes('cst-chip'));
check('起始牌 / 双人卡没有选卡徽章', !W.cardHTML('strike', false, { for: 'p1', cst: 1 }).includes('cst-chip') && !W.cardHTML('concert', false, { for: 'p1', cst: 1 }).includes('cst-chip'));
const pan = W.cstPanelHTML(run, 'p1', 'L1', L1[2]);
check('星座盘：名字、点亮数、快成型、选这张会点亮哪颗星、成型', pan.includes('流星连斩') && pan.includes(`>3<i> / ${N1}</i>`) && pan.includes('再点亮 1 颗就成型') && pan.includes(`点亮主星「${core.CARDS[L1[2]].name}」，星座成型`), pan);
check('星座盘：分组计数一行', pan.includes('主星<b>2/3</b>') && pan.includes(`终星<b>0/${NF}</b>`) && pan.includes(`辅星<b>1/${NS}</b>`), pan);
check('星座盘：最顺搭档星座（菲尔 · 引爆火）', pan.includes('最顺的搭档星座') && pan.includes('引爆火') && pan.includes('cst-G3'));
check('星座盘：L3 没有最顺搭档行', !W.cstPanelHTML(run, 'p1', 'L3').includes('最顺的搭档星座'));
check('星座盘：无 undefined / NaN', !/undefined|NaN/.test(pan + W.cstPanelHTML(run, 'p2', 'G2', 'fullBarrage')));
check('卡牌浮签的星座行', W.cstTipLine(run, 'p1', L1[2]).includes(`流星连斩星座 3/${N1}，拿了它就成型`) && W.cstTipLine(run, 'p1', 'strike') === '');
const tb = W.teamBadges(run);
check('头像小卡：两人各三枚星座（L1–L3 / G1–G3）', (tb.match(/data-ts="cstMini"/g) || []).length === 6 && tb.includes('data-code="L1"') && tb.includes('data-code="G3"'));
const miniL1 = (tb.match(/data-code="L1"[\s\S]*?<\/button>/) || [''])[0];
check('头像小卡：点亮数', miniL1.includes(`<b>3<i>/${N1}</i></b>`), miniL1);
check('头像小卡的星座不属于"提醒"（关掉设置也保留，查询用）', !/tm-cst[^"]*cst-rm/.test(tb));

/* ---------- 3. 奖励 / 商店屏 ---------- */
const A = { run, menu: { screen: null }, ov: null, R: () => ({ ri: () => 1, rnd: () => 0.5 }), render() {}, renderOv() {}, toast() {}, gain() {}, screenName: () => (run.step ? run.step.t : 'map') };
run.step = flow.mkReward('战斗胜利', 'card', 10, { p1: [L1[2], 'strike', 'concert'], p2: ['blastShell', 'twinBurst', 'starWall'] });
let rh = SCREENS.reward.render(A);
check('奖励屏：有流派的候选卡带徽章（p1 一张、p2 两张）', (rh.match(/data-ts="cstChip"/g) || []).length === 3, (rh.match(/data-ts="cstChip"/g) || []).length);
run.step.cols.p1.opts[0].gave = true; run.step.cols.p2.recv = { id: L1[2], from: 'p1' };
rh = SCREENS.reward.render(A);
const givenSlot = (rh.match(/<div class="rn-slot is-given"[\s\S]*?<div class="rn-slot-b">/) || [''])[0];
check('奖励屏：送出去的那格不画徽章', givenSlot && !givenSlot.includes('cst-chip'), givenSlot.slice(0, 200));
const recvSlot = (rh.match(/<div class="rn-slot is-gift[\s\S]*?<div class="rn-slot-b">/) || [''])[0];
check('奖励屏：送来的卡按收到的人的牌组算（菲尔牌组里 L1 为 0）', recvSlot.includes('cst-L1') && recvSlot.includes(`>0<i>/${N1}</i>`), recvSlot.slice(-500));
run.step = { t: 'shop', shelves: null };
check('商店货架 / 柜台的 cardHTML 都开了 cst', (await import('node:fs')).readFileSync(new URL('../../src/run/ui/screens/shop.js', import.meta.url), 'utf8').match(/for: (p|o|buyer), cst: 1/g).length === 3);
run.step = null;

/* ---------- 4. 卡面徽章（card.js） ---------- */
const D = { RARITY: core.RARITY, CARD_TYPES: core.CARD_TYPES, CARDS: core.CARDS };
const v = core.selectors.cardView(null, 'p1', { id: L1[3] }) || { id: L1[3], name: 'x', type: 'attack', rarity: 'rare', cost: 2, text: '' };
const face = buildCard(document, v, { size: 'hand' }, D).root.outerHTML;
check('卡面：完整卡面有星座徽章，强调自己那颗星', face.includes('class="ts-card-cst"') && face.includes('cst-L1') && face.includes(' me'));
check('卡面：精简卡（prep / mini）没有', !buildCard(document, v, { size: 'mini' }, D).root.outerHTML.includes('ts-card-cst'));
check('卡面：opts.cst === false 不画', !buildCard(document, v, { size: 'hand', cst: false }, D).root.outerHTML.includes('ts-card-cst'));
const vs = core.selectors.cardView(null, 'p1', { id: 'strike' }) || { id: 'strike', name: 'x', type: 'attack', rarity: 'common', cost: 1, text: '' };
check('卡面：起始牌没有', !buildCard(document, vs, { size: 'hand' }, D).root.outerHTML.includes('ts-card-cst'));

/* ---------- 5. 设置：星座成型提醒 ---------- */
mem._m = {};
check('默认开', CS.cstRemindOn());
CS.applyCstAttr(document);
check('启动写 <html data-cst="on">', htmlEl.getAttribute('data-cst') === 'on');
const SA = { run, menu: { screen: null }, ov: { t: 'set', tab: 'show' }, doc: document, renderOv() {}, render() {} };
let sh = renderOverlay(SA);
check('设置 → 显示：有"星座成型提醒"一行，当前"开"', sh.includes('星座成型提醒') && /data-arg="cst:开"[^>]*>|is-on[^"]*" data-act="setVal" data-arg="cst:开"/.test(sh) && /class="rn-btn is-sm is-on" data-act="setVal" data-arg="cst:开"/.test(sh), (sh.match(/.{80}cst:开.{20}/) || [])[0]);
overlayAct(SA, 'setVal', 'cst:关');
check('关掉：写 localStorage ts.cst = off、<html data-cst="off">', mem._m['ts.cst'] === 'off' && htmlEl.getAttribute('data-cst') === 'off' && !CS.cstRemindOn());
sh = renderOverlay(SA);
check('关掉后设置页显示"关"', /class="rn-btn is-sm is-on" data-act="setVal" data-arg="cst:关"/.test(sh));
overlayAct(SA, 'setVal', 'cst:开');
check('再打开', mem._m['ts.cst'] === 'on' && htmlEl.getAttribute('data-cst') === 'on' && CS.cstRemindOn());
const css = (await import('node:fs')).readFileSync(new URL('../../src/ui/constellations.css', import.meta.url), 'utf8');
check('CSS：关掉时藏卡面徽章与选卡提醒，星录筛选不在藏的范围', /html\[data-cst="off"\] \.ts-card-cst, html\[data-cst="off"\] \.cst-rm \{ display: none; \}/.test(css) && !/data-cst="off"\][^{]*cst-f/.test(css));
check('CSS：不写字面色值、没有 infinite / 动画', !/#[0-9a-fA-F]{3,6}\b|rgba?\(/.test(css) && !/infinite|@keyframes|animation:/.test(css));

console.log(`${fails ? 'FAIL' : 'PASS'} test_constellation：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);   // overlays → audio 模块在 node 里留着一个 MessagePort，不显式退出会挂住（同 test_codex）
