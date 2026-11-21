// 统一渲染的色板数据生成器：把 tools/bg_palette.json（主基调色板，唯一来源）+ assets/backgrounds/backgrounds.json（每幕折隙 / 运行时参数、雾色）
// 收成运行时用的 src/render/palette_data.js（生成文件，勿手改）。
// 用法（在 twin-spire 下）：node tools/sync_render_palette.mjs          → 重写 src/render/palette_data.js
//                         node tools/sync_render_palette.mjs --check  → 只比对，不一致退出码 1（src/render/test/render.test.mjs 也会调）
// 为什么生成而不是运行时 fetch：tools/ 不进构建产物；JSON import 在 node 单测与 Vite 里写法不一致。生成文件 + 一致性单测 = 一份来源、两处可用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src', 'render', 'palette_data.js');

const PALKEY = { 天空顶: 'skyTop', 天空近地: 'skyLow', 地点雾: 'locFog', 地点带: 'loc', 地面: 'ground', 地面暗部: 'groundDark', 手牌带: 'hand', 雾: 'fog', 主光: 'main', 阴影: 'shadow', 台面: 'plat', 台面包裹: 'platWrap', 点缀: 'accent' };
const GKEY = { 深空靛影: 'deep', 星丝: 'thread', 织星淡金线: 'gold', 白瓷: 'porc', 台前沿: 'edge', 边缘光: 'rim', 隙口核: 'core', 主光: 'main' };

export function buildPaletteData() {
  const SYNC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'bg_palette.json'), 'utf8'));
  const BG = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'backgrounds', 'backgrounds.json'), 'utf8'));
  const global = {};
  for (const [k, v] of Object.entries(SYNC.global)) if (GKEY[k]) global[GKEY[k]] = v;
  const acts = {};
  for (const n of Object.keys(BG.acts).sort()) {
    const a = BG.acts[n], src = SYNC.acts[a.palKey];
    if (!src) throw new Error(`backgrounds.json 第 ${n} 幕的 palKey ${a.palKey} 在 bg_palette.json 里没有`);
    const pal = {};
    for (const [k, v] of Object.entries(src.pal)) if (PALKEY[k]) pal[PALKEY[k]] = v;
    acts[n] = {
      name: src.name, palKey: a.palKey, pal,
      fold: { bleed: a.fold.bleed, innerTint: a.fold.innerTint, wallAlpha: a.fold.wallAlpha, threadAlpha: a.fold.threadAlpha },
      runtime: Object.assign({}, a.runtime),
      fogColor: (a.fog && a.fog.color) || pal.fog,
    };
  }
  return { version: SYNC.version, global, acts };
}

export function renderModule(data) {
  return '/* 生成文件，勿手改：node tools/sync_render_palette.mjs（来源 tools/bg_palette.json + assets/backgrounds/backgrounds.json）。\n' +
    ' * 一致性由 src/render/test/render.test.mjs 核对（改了 JSON 忘了重跑生成就会失败）。 */\n' +
    'export const PALETTE = Object.freeze(' + JSON.stringify(data, null, 1) + ');\n';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const text = renderModule(buildPaletteData());
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (process.argv.includes('--check')) {
    if (cur !== text) { console.log('FAIL src/render/palette_data.js 与色板 JSON 不一致：重跑 node tools/sync_render_palette.mjs'); process.exit(1); }
    console.log('PASS palette_data.js 与色板 JSON 一致');
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
    console.log('写出', path.relative(ROOT, OUT), (text.length / 1024).toFixed(1) + ' KB');
  }
}
