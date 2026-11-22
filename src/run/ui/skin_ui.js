/* 星绘卡面 · 局内界面一侧（技术美术 + 玩法系统 2026-11-22）：战后奖励页领取掉落 + 获得演出；行囊 / 星录里逐张切换。
 * 规则在 src/run/skins.js；卡面偏好在 src/battle/cards/art/skins.js（flow.loadMeta / saveMeta 会同步，切换后卡面缓存按 skinRev 失效）。
 * 演出：一次性 WAAPI（只动 transform / opacity，约 0.9 秒），每把钥匙只播一次（A._skPlayed）；刷新回来只静态显示，不重播。
 * 局域网：各自给自己的座位领（A.net.pid）；单人双控：一台机器一份收藏，领 'p1' 那一份。 */
import * as flow from '../flow.js';
import { claimSkinDrop, pendingDrop, skinProgress, toggleSkin, skinInUse, SKIN_NAME, SKIN_TAB, migrateSkins } from '../skins.js';
import { hasSkin } from '../../battle/cards/art/skins.js';
import { esc, cardHTML } from './widgets.js';
import { cardName, rarityName } from '../core_adapter.js';

/** 本机座位：局域网 = 自己的座位；单人双控 = 'p1'（一台机器一份收藏）。 */
export const skinSeat = (A) => (A && A.net && A.net.active && A.net.active() && A.run && A.run.mode === 'net' && A.net.pid) || 'p1';

/** 奖励页：领取这一场的星绘卡面（幂等：领过就返回那条记录）。没有可领的返回 null。 */
export function claimForScreen(A) {
  const run = A && A.run;
  if (!run || !pendingDrop(run)) return null;
  const meta = flow.loadMeta();
  const rec = claimSkinDrop(meta, run, skinSeat(A));
  if (rec && rec.fresh) flow.saveMeta(meta);
  if (rec) rec.prog = skinProgress(meta.skins);
  return rec;
}

/** 获得演出的版式（放在奖励页底部居中；没掉就不画）。 */
export function skinDropHTML(rec) {
  if (!rec || !rec.drop) return '';
  const r = rec.rarity || 'common', name = cardName(rec.id), rn = rarityName(r);
  const line = rec.dup ? `已经有这张了 · 转为 <b class="rn-num">${rec.pts}</b> 星图点` : `已收进星录「${SKIN_TAB}」 · <b class="rn-num">${rec.prog ? rec.prog.got : ''}</b><span class="sk-of"> / ${rec.prog ? rec.prog.total : ''}</span>`;
  return `<div class="sk-drop ts-r-${r}${rec.dup ? ' is-dup' : ''}" data-ts="skinDrop" data-id="${esc(rec.id)}" data-r="${r}" data-dup="${rec.dup ? 1 : 0}" data-key="${esc(rec.key)}">
<div class="sk-dcard"><i class="sk-glow" aria-hidden="true"></i><div class="sk-flip">${cardHTML(rec.id, false, { s: 0.56, skin: 'fig' }).replace(/ data-tipc="[^"]*"/, '')}</div></div>
<div class="sk-dtx"><span class="sk-k">${esc(SKIN_NAME)} · <span class="sk-r">${esc(rn)}</span>${rec.pity ? ' · 保底' : ''}</span><b class="sk-name">${esc(name)}</b><span class="sk-line">${line}</span></div></div>`;
}

/** 获得演出：翻卡 + 品级光（一次性；同一把钥匙只播一次）。el = 界面根。 */
export function playSkinDrop(A, el) {
  const box = el && el.querySelector && el.querySelector('[data-ts="skinDrop"]');
  if (!box || !box.animate) return;
  const key = box.getAttribute('data-key');
  const seen = A._skPlayed || (A._skPlayed = new Set());
  if (seen.has(key)) return;
  seen.add(key);
  const flip = box.querySelector('.sk-flip'), glow = box.querySelector('.sk-glow'), tx = box.querySelector('.sk-dtx');
  const rare = box.getAttribute('data-r') === 'rare';
  try { const w = box.ownerDocument.defaultView; if (w && w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { /* 照常 */ }
  box.animate([{ opacity: 0, transform: 'translate(-50%, 18px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  if (flip) flip.animate([{ transform: 'perspective(600px) rotateY(90deg) scale(.82)' }, { transform: 'perspective(600px) rotateY(-12deg) scale(1.06)', offset: 0.65 }, { transform: 'perspective(600px) rotateY(0deg) scale(1)' }], { duration: 620, delay: 120, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
  if (glow) glow.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.45 }, { opacity: rare ? 0.55 : 0.35, transform: 'scale(1)' }], { duration: rare ? 1100 : 860, delay: 260, easing: 'ease-out', fill: 'backwards' });
  if (tx) tx.animate([{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 520, easing: 'ease-out', fill: 'backwards' });
}

/* ---------- 逐张切换（行囊 / 星录） ---------- */
/** 这张卡有没有已拥有的星绘卡面。 */
export function skinOwned(id, meta) { const m = meta || flow.loadMeta(); return hasSkin(id) && !!(m.skins && m.skins.own && m.skins.own.includes(id)); }
/** 切换一张（写局外进度 + 同步偏好）；返回切换后是否在用星绘卡面，没拥有返回 null。 */
export function toggleSkinUse(id) {
  const m = flow.loadMeta();
  m.skins = migrateSkins(m.skins);
  if (!m.skins.own.includes(id)) return null;
  const on = toggleSkin(m.skins, id);
  flow.saveMeta(m);
  return on;
}
/** 行囊里卡下方的小开关（只给已拥有星绘卡面的卡）。 */
export function skinChipHTML(id, meta) {
  if (!skinOwned(id, meta)) return '';
  const m = meta || flow.loadMeta(), on = skinInUse(m.skins, id);
  return `<button type="button" class="sk-chip${on ? ' is-on' : ''}" data-act="skinUse" data-arg="${esc(id)}" data-ts="skinChip" data-id="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? '正在用星绘卡面：点一下换回程序卡面' : '有星绘卡面：点一下换上'}"><i class="sk-chip-dot"></i><span>${on ? '星绘' : '程序'}</span></button>`;
}
