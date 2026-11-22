// 特效规范的逐卡配方表 / 母题清单生成器（VFX 岗 2026-11-21）：从游戏源码现读，写进 doc/twin-spire/art/特效规范_v2.md 的标记块里（不手抄）。
// 用法（在 twin-spire 下）：node tools/vfx_spec.mjs        → 改写规范里 <!--VFX-RECIPES-BEGIN-->…<!--VFX-RECIPES-END--> 与 <!--VFX-MOTIFS-BEGIN-->…END 两块
//       node tools/vfx_spec.mjs --check → 只比对，过期退出码 1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS } from '../src/core/data/cards.js';
import { CHARACTERS } from '../src/core/data/characters.js';
import { RARITY } from '../src/core/rarity.js';
import { specOf, RECIPE_IDS, recipeFor } from '../src/battle/fx/vfx_recipes.js';
import { MOTIF_GROUP } from '../src/battle/fx/vfx_motifs.js';
import { ENEMY_FX, FOE_PHASE, foeRecipe } from '../src/battle/fx/vfx_enemy.js';
import { ENEMIES, ENCOUNTERS } from '../src/core/data/enemies.js';
import { TIER } from '../src/battle/fx/vfx_recipes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MD = path.resolve(ROOT, '..', 'doc', 'twin-spire', 'art', '特效规范_v2.md');
const GROUP_NAMES = { any: '共有', colorless: '通用', duo: '双人', token: '衍生', curse: '诅咒', status: '状态' };
const TYPE = { attack: '攻击', skill: '技能', power: '能力', trap: '伏星', curse: '诅咒', status: '状态' };
const displayOrder = ['any', 'lutia', 'gunner', 'rin', 'duo', 'colorless', 'nova', 'token', 'curse'];
const cardGroups = new Set([...displayOrder, ...Object.values(CARDS).map(c => c.char)]);
const groupName = key => CHARACTERS[key]?.name ?? GROUP_NAMES[key] ?? key;

const esc = (t) => String(t).replace(/\|/g, '\\|');   // 表格单元里的竖线要转义（GFM 表格在代码段里也会按 | 分列）
function fmt(spec) {
  if (spec == null) return '（缺省：按类型 + 角色）';
  if (typeof spec === 'object') return Object.entries(spec).map(([k, v]) => (k === '_' ? '其他' : groupName(k)) + '：`' + esc(v) + '`').join('<br>');
  return spec ? '`' + esc(spec) + '`' : '（无：不能打出）';
}
const rows = [];
let n = 0;
for (const ch of cardGroups) {
  const ids = Object.keys(CARDS).filter((id) => CARDS[id].char === ch).sort((a, b) => (RARITY[CARDS[a].rarity].order - RARITY[CARDS[b].rarity].order) || (CARDS[a].starter === CARDS[b].starter ? 0 : CARDS[a].starter ? -1 : 1));
  if (!ids.length) continue;
  rows.push('', `**${groupName(ch)}（${ids.length} 张）**`, '', '| 卡 | 类型 | 品级 | 主题 | 配方（母题组合 + 参数） |', '|---|---|---|---|---|');
  for (const id of ids) {
    const c = CARDS[id];
    const theme = ch === 'any'
      ? Object.values(CHARACTERS).map(actor => `${actor.name} ${recipeFor(c, actor.key).theme}`).join(' / ')
      : recipeFor(c, ch).theme;
    rows.push(`| ${c.name}（${id}）${c.starter ? ' · 起始' : ''} | ${TYPE[c.type] || c.type} | ${RARITY[c.rarity].name} | ${theme} | ${fmt(specOf(id))} |`);
    n++;
  }
}
const extra = RECIPE_IDS.filter((id) => id[0] === '_');
rows.unshift(`> 由 \`node tools/vfx_spec.mjs\` 从 \`src/battle/fx/vfx_recipes.js\` + \`src/core/data/cards.js\` 生成（${n} 张卡；另有小样机制演示配方 ${extra.join(' / ')}）。改配方改源码，再跑脚本，不要手改这一块。`);
const recipesMd = rows.join('\n');

const groups = {};
for (const [m, g] of Object.entries(MOTIF_GROUP)) (groups[g] = groups[g] || []).push('`' + m + '`');
const motifsMd = ['| 分组 | 母题（vfx_motifs.js 的函数名） |', '|---|---|', ...Object.entries(groups).map(([g, ms]) => `| ${g} | ${ms.join(' · ')} |`)].join('\n');

/* —— 敌人 / 首领出招（vfx_enemy.js）：按幕 → 遭遇 → 敌人 → 招式 —— */
const FAMN = { warn: '机械警示 · 洋红绯', void: '虚空紫', frost: '霜 · 淡紫蓝', flame: '冥灯焰 · 梅紫', earth: '岩 · 灰紫', sun: '日 · 朱红', spore: '孢 · 品红', wind: '风 · 靛蓝', abyss: '渊 · 荧紫', smoke: '烟灰' };
const TIERN = { common: '普通', uncommon: '罕见', rare: '稀有（大招）' };
const foeRows = [];
let nFoe = 0;
const seenFoe = new Set();
const actOf = (enc) => enc.act || 1;
const PART_OF = { heraldLantern: 'dawnHerald', snowfang: 'hawk3', iceArmor: 'jian', rock: 'behemoth', sporePod: 'sporeQueen' };
const encs = Object.values(ENCOUNTERS).filter((e) => e.tier === 'elite' || e.tier === 'boss').sort((a, b) => (actOf(a) - actOf(b)) || ((a.tier === 'boss') - (b.tier === 'boss')));
let lastAct = 0;
for (const enc of encs) {
  const keys = [...enc.list, ...(enc.phase2List || []), ...(enc.phase3List || [])].map(([k]) => k);
  for (const k of keys.slice()) for (const pk in PART_OF) if (PART_OF[pk] === k && !keys.includes(pk)) keys.push(pk);   // 部件敌人（召唤 / 开场生成）跟在本体后面
  for (const k of keys) {
    if (seenFoe.has(k) || !ENEMY_FX[k]) continue;
    seenFoe.add(k);
    const def = ENEMIES[k], ent = ENEMY_FX[k], mvs = Object.keys(def.moves || {});
    if (!mvs.length) continue;
    if (actOf(enc) !== lastAct) { lastAct = actOf(enc); foeRows.push('', `**第${['', '一', '二', '三', '四'][lastAct]}幕**`, '', '| 敌人 | 色系 / 点缀 | 招式 | 伤害 | 档 | 配方（tell 预兆 · self 施放 · aoe 全场 · shot 出手 · hit 冲击 · after 余韵） |', '|---|---|---|---|---|---|'); }
    mvs.forEach((mv, i) => {
      const m = def.moves[mv], r = foeRecipe(k, mv, ENEMIES);
      const dmg = m.dmg ? m.dmg + (m.hits > 1 ? '×' + m.hits : '') + (m.target === 'all' ? ' 全体' : '') : (m.block ? '格挡 ' + m.block : '—');
      foeRows.push(`| ${i ? '' : (def.name || k) + '（' + k + '）' + (def.boss ? ' · 首领' : def.elite ? ' · 精英' : def.part ? ' · 部件' : '')} | ${i ? '' : FAMN[ent.fam] + ' / ' + FAMN[ent.acc]} | ${(m.name || m.label || mv)}（${mv}） | ${dmg} | ${TIERN[r.tier]} | \`${esc(r.spec || '')}\` |`);
      nFoe++;
    });
  }
}
foeRows.unshift(`> 由 \`node tools/vfx_spec.mjs\` 从 \`src/battle/fx/vfx_enemy.js\` + \`src/core/data/enemies*.js\` 生成（${seenFoe.size} 只敌人、${nFoe} 个招式；预算档：精英 / 首领普通招 = 罕见档 ${TIER.uncommon.parts} 粒子，大招 = 稀有档 ${TIER.rare.parts}，部件 = 普通档 ${TIER.common.parts}，再 × 画质）。改配方改源码，再跑脚本。`);
const foeMd = foeRows.join('\n');
const PHN = { tell: '预兆（敌人身上）', self: '施放', aoe: '全场一次', shot: '出手（返回飞行秒）', hit: '冲击（玩家身上）', after: '余韵', any: '预兆 / 冲击通用' };
const fg = {};
for (const [m, ph] of Object.entries(FOE_PHASE)) (fg[ph] = fg[ph] || []).push('`' + m + '`');
const foeMotifMd = ['| 阶段 | 母题（vfx_enemy.js FOE 的函数名） |', '|---|---|', ...Object.entries(fg).map(([g, ms]) => `| ${PHN[g] || g} | ${ms.join(' · ')} |`)].join('\n');

let md = fs.readFileSync(MD, 'utf8');
const put = (tag, body) => {
  const re = new RegExp(`(<!--${tag}-BEGIN-->)[\\s\\S]*?(<!--${tag}-END-->)`);
  if (!re.test(md)) throw new Error('规范里找不到标记块 ' + tag);
  md = md.replace(re, `$1\n${body}\n$2`);
};
const before = md;
put('VFX-RECIPES', recipesMd);
put('VFX-MOTIFS', motifsMd);
put('VFX-FOE', foeMd);
put('VFX-FOEMOTIFS', foeMotifMd);
if (process.argv.includes('--check')) { if (md !== before) { console.log('FAIL 规范里的配方表过期：node tools/vfx_spec.mjs'); process.exit(1); } console.log('PASS 规范配方表是最新的'); process.exit(0); }
fs.writeFileSync(MD, md);
console.log(`写入 ${MD}：${n} 张卡、${Object.keys(MOTIF_GROUP).length} 个母题；敌人 ${seenFoe.size} 只、${nFoe} 个招式、${Object.keys(FOE_PHASE).length} 个敌人母题`);
