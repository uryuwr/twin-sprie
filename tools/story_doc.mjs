// 剧本导出：把 src/story/data/act*.js 渲染成 Markdown（给 doc/twin-spire/design/剧情演出_v1.md 的"全部剧本"一节；数据是唯一来源，文档由它生成）。
// 用法（工程根目录）：node tools/story_doc.mjs > work/story/script.md；--write 直接替换设计文档里 <!-- SCRIPT-BEGIN --> 与 <!-- SCRIPT-END --> 之间的内容。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
const { STORY } = await import('../src/story/data/index.js');
const A = await import('../src/story/assets.js');
const core = await import('../src/core/index.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = path.resolve(ROOT, '..', 'doc', 'twin-spire', 'design', '剧情演出_v1.md');
const CH = { lutia: '露缇亚', gunner: '菲儿', nova: '诺瓦' };
const FACE = { calm: '平静', happy: '开心', resolute: '坚定', surprised: '惊讶', hurt: '吃痛', worried: '担心', smug: '得意', tsundere: '傲娇', smile: '微笑', serious: '认真' };
const PAIRN = { 'lutia+gunner': '露缇亚 + 菲儿', 'lutia+nova': '露缇亚 + 诺瓦', 'gunner+nova': '菲儿 + 诺瓦', any: '任意组合' };
const BOSSN = { default: '其他首领', loomGuard: '织机守卫·回响', tide: '星潮·无昼', shuttle: '梭长·考线者' };
const bossName = (k) => BOSSN[k] || (core.ENCOUNTERS[k] && core.ENCOUNTERS[k].name) || k;
const who = (s) => CH[s] || (s === '@1P' ? '1P' : s === '@2P' ? '2P' : s === '@stay' ? '留下的人' : s === '@go' ? '回去的人' : s === 'boss' ? '首领' : (A.NPC[s] && A.NPC[s].name) || s);
const cond = (c) => {
  if (c.pick) return `选择支 ${c.pick} = ${c.is}`;
  if (c.flag) return `标记 ${c.flag}`;
  if (c.ending) return `结局 = ${{ home: '归途', stay: '双股', pact: '约定' }[c.ending]}`;
  if (c.pair) return `组合 = ${PAIRN[c.pair]}`;
  if (c.has) return `队里有 ${CH[c.has]}`;
  if (c.met) return `遇见过 ${c.met}`;
  if (c.ev != null) return `本局见过事件 ${c.ev}`;
  if (c.actBoss) return `第 ${c.actBoss[0]} 幕首领是 ${bossName(c.actBoss[1])}`;
  return JSON.stringify(c);
};
function render(steps, ind, out) {
  const pad = '  '.repeat(ind);
  for (const it of steps || []) {
    if (!it) continue;
    if (it.pair) { for (const k of Object.keys(it.pair)) { out.push(`${pad}- 【${PAIRN[k] || k}】`); render(it.pair[k], ind + 1, out); } continue; }
    if (it.boss) { for (const k of Object.keys(it.boss)) { out.push(`${pad}- 【首领：${bossName(k)}】`); render(it.boss[k], ind + 1, out); } continue; }
    if (it.when) { out.push(`${pad}- （若 ${cond(it.when)}）`); render(it.then, ind + 1, out); if (it.els && it.els.length) { out.push(`${pad}- （否则）`); render(it.els, ind + 1, out); } continue; }
    if (it.choice) { out.push(`${pad}- **选择支「${it.prompt}」**（${it.choice}）`); for (const o of it.opts) { out.push(`${pad}  - 选「${o.t}」（${o.k}）`); render(o.then, ind + 2, out); } continue; }
    if (it.ending) { out.push(`${pad}- **〔结局投票：两人各选 回家 / 留下〕**`); continue; }
    if (it.title !== undefined) { out.push(`${pad}- **【标题卡】${it.title}**${it.sub ? ' · ' + it.sub : ''}`); continue; }
    if (it.cut !== undefined) { out.push(`${pad}- 〔插画页 ${it.cut}${A.ART[it.cut] && A.ART[it.cut].src ? '' : '（暂用程序舞台 ' + (A.ART[it.cut] ? A.ART[it.cut].set : '?') + '）'}〕${it.cap ? it.cap : ''}${it.k ? ' ★' : ''}`); continue; }
    if (it.set !== undefined && !it.s) continue;
    if (it.in || it.out) continue;
    if (it.s) { const n = it.s === 'narr' ? '（旁白）' : `**${who(it.s)}**${it.e ? `（${FACE[it.e] || it.e}）` : ''}`; out.push(`${pad}- ${n}：${it.t}${it.k ? ' ★' : ''}`); }
  }
}
const KIND = { open: '开场（新的旅程，坠毁的星舟之前）', land: '着陆', shop: '商人登场（本幕第一家商店）', chest: '宝箱（前人的线索）', camp: '门前营地 · 篝火夜谈', camp1: '星界宽台（终幕第 1 层营地）', bossPre: '首领战前', guard: '守关首领战前（终幕第 3 层）', bossPost: '首领战后（奖励之前）', worm: '幕末虫洞过场', end: '结局（终幕虫洞 / 通关结算之前）' };
const ACTN = { 1: '第一幕 · 翠澜星', 2: '第二幕 · 暮阶星', 3: '第三幕 · 渊冰星', 4: '终幕 · 织星者核心' };
const out = [];
out.push('> 由 `node tools/story_doc.mjs --write` 从 `twin-spire/src/story/data/act1–4.js` 生成，改剧本请改数据再重跑。★ = 精简档也保留的关键句；（表情）= 立绘表情。', '');
for (const n of [1, 2, 3, 4]) {
  const D = STORY[n];
  out.push(`### ${ACTN[n]}`, '');
  for (const [k, b] of Object.entries(D.beats)) {
    out.push(`#### a${n}.${k} · ${b.title} —— ${KIND[k] || k}`, `地点：${b.where}；程序舞台：${b.set}`, '');
    render(b.steps, 0, out);
    out.push('');
  }
  for (const [name, b] of Object.entries(D.events || {})) {
    out.push(`#### 事件「${name}」· ${b.title}（选项之前的 NPC 对话）`, `地点：${b.where}`, '');
    render(b.steps, 0, out);
    out.push('');
  }
}
const md = out.join('\n');
if (process.argv.includes('--write')) {
  const doc = fs.readFileSync(DOC, 'utf8');
  const a = doc.indexOf('<!-- SCRIPT-BEGIN -->'), z = doc.indexOf('<!-- SCRIPT-END -->');
  if (a < 0 || z < 0) { console.error('文档里没有 SCRIPT-BEGIN / SCRIPT-END 标记'); process.exit(1); }
  fs.writeFileSync(DOC, doc.slice(0, a + '<!-- SCRIPT-BEGIN -->'.length) + '\n' + md + '\n' + doc.slice(z));
  console.log('写入', DOC, md.length, '字符');
} else process.stdout.write(md + '\n');
process.exit(0);
