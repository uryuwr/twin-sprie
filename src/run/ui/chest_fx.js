/* 宝箱双锁（开锁交互 v1，UI 交互 + 美术 2026-11-21；草图 doc/twin-spire/ui/地图位置_遗物品级_开锁_v1 ⑪，方案 A「双钥合匣」）。
 * 版式：星匣悬在页面场景的透镜门里（门心 800, 352），两把锁芯挂在门的左右（1P 左 / 2P 右，局域网本机也按座位放），各连一道识别色光丝；
 *   锁芯下面是"谁的锁"：胸像 + 名字 + 一句状态（点锁芯转开 / 等 X 转开 / 已转开）。点锁芯 = 开自己的锁；单人双控点星匣 = 两把一起转开（Enter / 空格同）。
 * 演出（UI 动效统一 v1：5 档时长 + 4 条缓动；导演节拍 预兆 → 出手 → 命中 → 数字 → 收尾）：
 *   单把锁：锁芯钥孔转 90°（t3 · charge）+ 锁芯一顿（t2 · impact）+ 光丝从锁芯射向星匣（t3 · enter，迟 t2）。
 *   两把都开（星匣开启，共约 1.3 秒）：预兆 星匣收紧（t2 · charge）→ 出手 匣盖弹开（t3 · impact）→ 命中 闪白（t1 起 / t3 落）+ 顿 80ms + 六颗星芒迸出（t4 · enter）
 *     → 数字 "+N 金币" 弹出（t2 · impact），两枚金币飞向两人的头像徽章（t4 · exit）→ 收尾 星盘日志淡入（t3）。播完由调用方自动"打开星匣"（steps.js）；点画面任意处 = 跳过。
 * 只用一次性 WAAPI（只给起点关键帧，终点 = 元素的静止样式；不写 fill），只动 transform / opacity；静止时零动画、零计时器。
 * 纯 DOM、不读局内状态：steps.js chest 喂数据 + 发指令；草图用 esbuild 打包同一份。样式在 src/run/ui/pages_v2.css「宝箱双锁」。 */
import { svg as isvg } from '../../ui/icons.js';
import { MO, EASE4 } from '../../battle/shared.js';

/** 设计坐标：门心、锁芯离门心的横距、两枚头像徽章中心（金币飞去的地方，widgets.teamBadges 的位置）。 */
export const CK = Object.freeze({ cx: 800, cy: 352, dx: 262, badge: { p1: [66, 834], p2: [1534, 834] } });
const PIDS = ['p1', 'p2'];
const KEYHOLE = '<svg class="ck-kh" viewBox="-24 -24 48 48" aria-hidden="true"><circle class="ck-khr" r="20.5"/><g class="ck-khg"><circle cx="0" cy="-4.6" r="5.4"/><path d="M-2.8 -1L-5.2 11H5.2L2.8 -1Z"/></g></svg>';
// 星匣：n-chest 的同形放大（匣身 + 匣盖分组，匣盖绕左后铰链弹开），匣里一颗星芒
const CHEST = '<svg class="ck-chest" viewBox="0 0 120 120" aria-hidden="true"><g class="ck-in"><path class="ck-star" d="M60 50L63.6 62.4L76 66L63.6 69.6L60 82L56.4 69.6L44 66L56.4 62.4Z"/></g>'
  + '<g class="ck-body"><path d="M23 55H97L93 98H27Z"/><path class="ck-h" d="M47 55V98M73 55V98"/><circle class="ck-dot ts-p1" cx="41" cy="76" r="4.2"/><circle class="ck-dot ts-p2" cx="79" cy="76" r="4.2"/></g>'
  + '<g class="ck-lid"><path d="M23 55C23 37 35 27 48 27H72C85 27 97 37 97 55Z"/><path class="ck-h" d="M47 28V55M73 28V55"/></g></svg>';

/**
 * 页面主体（不含页头 / 徽章 / 页脚按钮）。
 * o = { seats: { p1: { name, bust, open, state: 'go' | 'wait' | 'done' }, p2: {…} }, both: 单人双控（点星匣 = 两把一起开）, open: 两把都开了, gold: 每人金币, log: 开匣后的一句星盘日志（已转义） }
 *   state：go = 本机能开（显示"点锁芯转开"）；wait = 搭档的锁、还没开（点线环 + "等 X 转开"）；done = 已转开。
 */
export function chestMarkup(o) {
  const S = o.seats, open = !!o.open;
  const lock = (p, i) => {
    const s = S[p], x = CK.cx + (i ? CK.dx : -CK.dx);
    const st = s.open ? '已转开' : s.state === 'wait' ? `等${s.name}转开` : open ? '' : o.both ? '点锁芯转开' : '点锁芯，转开你的锁';
    return `<i class="ck-beam ts-${p}${s.open ? ' is-on' : ''}" data-pid="${p}" style="left:${i ? CK.cx + 132 : x + 50}px;width:${CK.dx - 182}px"></i>`
      + `<button type="button" class="ck-lock ts-${p}${s.open ? ' is-open' : ''}${s.state === 'wait' ? ' is-wait' : ''}" data-act="unlock" data-arg="${p}" data-ts="chestLock" data-pid="${p}" style="left:${x - 56}px" aria-label="${s.name}的锁：${st}"><span class="ck-core">${KEYHOLE}</span></button>`
      + `<div class="ck-seat ts-${p}${s.open ? ' is-open' : ''}" style="left:${x - 110}px">${s.bust}<b>${s.name}的锁</b><span class="ck-st">${s.open ? isvg('check', { size: 20 }) : isvg('lock', { size: 20 })}<span>${st}</span></span></div>`;
  };
  const sub = open ? '两把锁都开了' : o.both ? '点星匣 = 两把一起转开' : '两把锁 · 两人各转开自己颜色的一把';
  const tag = o.both && !open ? 'button type="button" data-act="unlock" data-arg="both"' : 'div';
  const sp = '<i></i>'.repeat(6);
  return `<div class="ck${open ? ' is-open' : ''}" data-ts="chest">${PIDS.map(lock).join('')}`
    + `<${tag} class="ck-box${o.both && !open ? ' is-both' : ''}" data-ts="chestBox">${CHEST}<b>星匣</b><span>${sub}</span></${tag.split(' ')[0]}>`
    + `<i class="ck-flash"></i><span class="ck-sp">${sp}</span>`
    + `<span class="ck-fly ts-p1"></span><span class="ck-fly ts-p2"></span>`
    + (open ? `<span class="ck-gold">${isvg('coin', { size: 20 })}<b>+${o.gold}</b><span>金币 · 两人各得</span></span>` : '')
    + (open && o.log ? `<p class="ck-log"><span>星盘日志</span>${o.log}</p>` : '')
    + '</div>';
}

function rate() {
  try { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mo-k')); return Number.isFinite(v) ? v : 1; } catch (e) { return 1; }
}
function anim(el, kf, o) { try { if (el && el.animate) return el.animate(kf, o); } catch (e) { /* */ } return null; }

/**
 * 按"上一次看到的锁"与"现在的锁"之差播演出（每次重绘后调用；两端各自播，局域网也一样）。
 * root = .ck；prev / cur = {p1, p2}（布尔）；onOpen() = 星匣开启演出播完（或被跳过）时调一次。返回 { skip() }。
 */
export function chestAnimate(root, prev, cur, onOpen) {
  const k = rate(), list = [];
  const T = (ms) => ms * k;
  const go = (el, kf, o) => { const a = anim(el, kf, Object.assign({}, o, { duration: T(o.duration), delay: T(o.delay || 0) })); if (a) list.push(a); return a; };
  const fresh = PIDS.filter((p) => cur[p] && !prev[p]);
  if (!root || !fresh.length) return { skip() {} };
  // 单把锁：钥孔转 90°（终点 = .is-open 的静止样式）、锁芯一顿、光丝射向星匣；单人双控一次开两把时第二把晚一拍
  fresh.forEach((p, i) => {
    const d = i * MO.t2, L = root.querySelector(`.ck-lock[data-pid="${p}"]`), B = root.querySelector(`.ck-beam[data-pid="${p}"]`);
    if (L) {
      go(L.querySelector('.ck-khg'), [{ transform: 'rotate(0deg)', offset: 0 }], { duration: MO.t3, delay: d, easing: EASE4.charge });
      go(L.querySelector('.ck-core'), [{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: MO.t2, delay: d + MO.t2, easing: EASE4.impact });
    }
    if (B) go(B, [{ transform: 'scaleX(0)', opacity: 0.4, offset: 0 }], { duration: MO.t3, delay: d + MO.t2, easing: EASE4.enter });
  });
  let done = false;
  const doc = root.ownerDocument;
  const finish = () => { if (done) return; done = true; doc.removeEventListener('pointerdown', skip, true); if (onOpen) onOpen(); };
  function skip() { for (const a of list) { try { a.finish(); } catch (e) { /* */ } } finish(); }
  if (!(cur.p1 && cur.p2)) return { skip() { for (const a of list) { try { a.finish(); } catch (e) { /* */ } } } };
  // 星匣开启：等锁的演出走完（最后一把锁的光丝到门边）再起
  const t0 = (fresh.length - 1) * MO.t2 + MO.t2 + MO.t3;
  const chest = root.querySelector('.ck-chest'), lid = root.querySelector('.ck-lid'), star = root.querySelector('.ck-in');
  const tHit = t0 + MO.t2 + MO.t3;
  go(chest, [{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: 0.4 }, { transform: 'scale(1.1)', offset: 0.75 }, { transform: 'scale(1.1)', offset: 0.85 }, { transform: 'scale(1)' }],
    { duration: MO.t2 + MO.t3 + 80 + MO.t3, delay: t0, easing: EASE4.charge });   // 预兆收紧 → 出手放大 → 顿 80ms → 落回
  go(lid, [{ transform: 'rotate(0deg) translateY(0px)', offset: 0 }], { duration: MO.t3, delay: t0 + MO.t2, easing: EASE4.impact });
  go(star, [{ transform: 'translateY(10px) scale(.4)', opacity: 0, offset: 0 }], { duration: MO.t4, delay: t0 + MO.t2, easing: EASE4.enter });
  go(root.querySelector('.ck-flash'), [{ opacity: 0 }, { opacity: 0.85, offset: 0.27 }, { opacity: 0 }], { duration: MO.t1 + MO.t3, delay: tHit, easing: 'linear' });
  root.querySelectorAll('.ck-sp i').forEach((el, i) => go(el, [{ transform: `rotate(${i * 60 + 30}deg) translateY(-40px) scale(1)`, opacity: 1 }, { transform: `rotate(${i * 60 + 30}deg) translateY(-150px) scale(.4)`, opacity: 0 }],
    { duration: MO.t4, delay: tHit + i * 12, easing: EASE4.enter }));
  const gold = root.querySelector('.ck-gold');
  if (gold) go(gold, [{ transform: 'translateY(10px) scale(.7)', opacity: 0, offset: 0 }], { duration: MO.t2, delay: tHit + MO.t1, easing: EASE4.impact });
  PIDS.forEach((p) => {
    const f = root.querySelector(`.ck-fly.ts-${p}`); if (!f) return;
    const [bx, by] = CK.badge[p];
    go(f, [{ transform: 'translate(0px, 0px) scale(1)', opacity: 1 }, { transform: `translate(${bx - CK.cx}px, ${by - CK.cy}px) scale(.5)`, opacity: 0.9, offset: 0.9 }, { transform: `translate(${bx - CK.cx}px, ${by - CK.cy}px) scale(.3)`, opacity: 0 }],
      { duration: MO.t4, delay: tHit + MO.t2, easing: EASE4.exit });
  });
  const log = root.querySelector('.ck-log');
  if (log) go(log, [{ opacity: 0, offset: 0 }], { duration: MO.t3, delay: tHit + MO.t4, easing: EASE4.enter });
  const end = tHit + MO.t2 + MO.t4;
  doc.addEventListener('pointerdown', skip, true);   // 点画面任意处 = 跳过（播完 / 跳过即摘掉）
  if (k <= 0) { finish(); return { skip }; }
  const last = go(root, [{ opacity: 1 }, { opacity: 1 }], { duration: end, easing: 'linear' });   // 收尾计时：一条空动画（不另挂计时器）
  if (last) last.finished.then(finish, () => { doc.removeEventListener('pointerdown', skip, true); }); else finish();
  return { skip };
}
