// 特效规范的逐卡配方表 / 母题清单生成器（VFX 岗 2026-11-21）：从游戏源码现读，写进 doc/twin-spire/art/特效规范_v2.md 的标记块里（不手抄）。
// 用法（在 twin-spire 下）：node tools/vfx_spec.mjs        → 改写规范里 <!--VFX-RECIPES-BEGIN-->…<!--VFX-RECIPES-END--> 与 <!--VFX-MOTIFS-BEGIN-->…END 两块
//       node tools/vfx_spec.mjs --check → 只比对，过期退出码 1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS } from '../src/core/data/cards.js';
import { RARITY } from '../src/core/rarity.js';
import { specOf, RECIPE_IDS, recipeFor } from '../src/battle/fx/vfx_recipes.js';
import { MOTIF_GROUP } from '../src/battle/fx/vfx_motifs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MD = path.resolve(ROOT, '..', 'doc', 'twin-spire', 'art', '特效规范_v2.md');
const CHAR = { any: '共有', lutia: '露缇亚', gunner: '菲儿', nova: '诺瓦', colorless: '通用', duo: '双人', token: '衍生', curse: '诅咒' };
const TYPE = { attack: '攻击', skill: '技能', power: '能力', trap: '伏星', curse: '诅咒' };
const ORDER = ['any', 'lutia', 'gunner', 'duo', 'colorless', 'nova', 'token', 'curse'];

const esc = (t) => String(t).replace(/\|/g, '\\|');   // 表格单元里的竖线要转义（GFM 表格在代码段里也会按 | 分列）
function fmt(spec) {
  if (spec == null) return '（缺省：按类型 + 角色）';
  if (typeof spec === 'object') return Object.entries(spec).map(([k, v]) => (k === '_' ? '其他' : CHAR[k] || k) + '：`' + esc(v) + '`').join('<br>');
  return spec ? '`' + esc(spec) + '`' : '（无：不能打出）';
}
const rows = [];
let n = 0;
for (const ch of ORDER) {
  const ids = Object.keys(CARDS).filter((id) => CARDS[id].char === ch).sort((a, b) => (RARITY[CARDS[a].rarity].order - RARITY[CARDS[b].rarity].order) || (CARDS[a].starter === CARDS[b].starter ? 0 : CARDS[a].starter ? -1 : 1));
  if (!ids.length) continue;
  rows.push('', `**${CHAR[ch]}（${ids.length} 张）**`, '', '| 卡 | 类型 | 品级 | 主题 | 配方（母题组合 + 参数） |', '|---|---|---|---|---|');
  for (const id of ids) {
    const c = CARDS[id], r = recipeFor(c, ch === 'gunner' ? 'gunner' : 'lutia');
    rows.push(`| ${c.name}（${id}）${c.starter ? ' · 起始' : ''} | ${TYPE[c.type] || c.type} | ${RARITY[c.rarity].name} | ${ch === 'any' ? '按出牌人' : r.theme} | ${fmt(specOf(id))} |`);
    n++;
  }
}
const extra = RECIPE_IDS.filter((id) => id[0] === '_');
rows.unshift(`> 由 \`node tools/vfx_spec.mjs\` 从 \`src/battle/fx/vfx_recipes.js\` + \`src/core/data/cards.js\` 生成（${n} 张卡；另有小样机制演示配方 ${extra.join(' / ')}）。改配方改源码，再跑脚本，不要手改这一块。`);
const recipesMd = rows.join('\n');

const groups = {};
for (const [m, g] of Object.entries(MOTIF_GROUP)) (groups[g] = groups[g] || []).push('`' + m + '`');
const motifsMd = ['| 分组 | 母题（vfx_motifs.js 的函数名） |', '|---|---|', ...Object.entries(groups).map(([g, ms]) => `| ${g} | ${ms.join(' · ')} |`)].join('\n');

let md = fs.readFileSync(MD, 'utf8');
const put = (tag, body) => {
  const re = new RegExp(`(<!--${tag}-BEGIN-->)[\\s\\S]*?(<!--${tag}-END-->)`);
  if (!re.test(md)) throw new Error('规范里找不到标记块 ' + tag);
  md = md.replace(re, `$1\n${body}\n$2`);
};
const before = md;
put('VFX-RECIPES', recipesMd);
put('VFX-MOTIFS', motifsMd);
if (process.argv.includes('--check')) { if (md !== before) { console.log('FAIL 规范里的配方表过期：node tools/vfx_spec.mjs'); process.exit(1); } console.log('PASS 规范配方表是最新的'); process.exit(0); }
fs.writeFileSync(MD, md);
console.log(`写入 ${MD}：${n} 张卡、${Object.keys(MOTIF_GROUP).length} 个母题`);
