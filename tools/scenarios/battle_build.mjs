/* 战斗原型 v1 · 生产构建冒烟（测试岗 2026-11-20；修复第 1 轮 #35：场景自己先构建）
 * 运行：node tools/run.mjs battle_build
 *       （run.mjs 先照常开开发服；本场景先用 vite 的 build() API 现场构建到 work/tmp/dist（emptyOutDir，不会拿旧产物判 PASS），
 *        再起 vite preview 指向它、把页面导航过去）
 *        构建产物里正式入口是主菜单：用 window.__run.quickBattle('H1') 进一场局内战斗（?enc= 只在开发模式）。
 * 覆盖：构建产物能启动（__ready、__errors 为空）、没有调试面板、模块 mount 时读得到令牌
 *       （dist 里 <script type=module> 在 <link rel=stylesheet> 前面：用 init script 记录每次读 --xxx 令牌的返回值，空串 = 当时样式表还没到）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { build, preview } from 'vite';
import { check, warn, summary, idle, state, checkErrors } from './battle_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** src / index.html 里最新的修改时间（产物要比它新）。 */
function newestSrc() {
  let t = fs.statSync(path.join(ROOT, 'index.html')).mtimeMs;
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else t = Math.max(t, fs.statSync(p).mtimeMs); } };
  walk(path.join(ROOT, 'src'));
  return t;
}

export default async function (page, c) {
  // 现场构建（logLevel error：只在出错时说话）；构建完核对产物比 src 新
  const out = path.join(ROOT, 'work', 'tmp', 'dist');
  // run.mjs 先开了开发服，进程里 NODE_ENV 已是 development：不改回来，build() 会照它把 import.meta.env.DEV 当 true，
  // 调试面板被打进产物（测试岗第 2 轮实测；命令行 npx vite build 没有这个问题）。构建期间临时设成 production，构建完还原。
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ root: ROOT, mode: 'production', logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = nodeEnv;
  }
  const distT = fs.statSync(path.join(out, 'index.html')).mtimeMs;
  if (!check('构建产物是刚构建的（比 src 新）', distT >= newestSrc(), { dist: new Date(distT).toISOString(), src: new Date(newestSrc()).toISOString() })) { summary('battle_build'); return; }
  const srv = await preview({ root: ROOT, logLevel: 'error', build: { outDir: 'work/tmp/dist' }, preview: { port: 6400 + Math.floor(Math.random() * 300), strictPort: false } });
  const url = srv.resolvedUrls.local[0];
  try {
    await page.addInitScript(() => {
      const R = (window.__tokReads = { n: 0, empty: 0, names: [] });
      const orig = CSSStyleDeclaration.prototype.getPropertyValue;
      CSSStyleDeclaration.prototype.getPropertyValue = function (name) {
        const v = orig.call(this, name);
        if (typeof name === 'string' && name.startsWith('--')) {
          R.n++;
          if (!String(v).trim()) { R.empty++; if (R.names.length < 12) R.names.push(name); }
        }
        return v;
      };
    });
    // 正式入口是主菜单，构建产物不认 ?enc=（只在开发模式）：用局内测试接口 __run.quickBattle 开一场 H1（测试岗 2026-11-20 第一幕闭环）
    await page.goto(url + '?speed=1');
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 60000 });
    const scr0 = await page.evaluate(() => window.__run && window.__run.screen());
    check('构建产物启动进主菜单', scr0 === 'title', scr0);
    await page.evaluate(() => window.__run.quickBattle('H1', { seed: 2 }));
    await page.waitForFunction(() => window.__ts && window.__ts.state() && window.__ts.state().phase === 'player', null, { timeout: 30000 });
    const boot = await page.evaluate(() => ({ fatal: window.__fatal || null, errors: window.__errors, dbg: !!document.querySelector('[data-ts="debug"]'), tok: window.__tokReads, cp1: getComputedStyle(document.documentElement).getPropertyValue('--c-p1').trim() }));
    check('构建产物启动：无 __fatal', !boot.fatal, boot.fatal);
    check('构建产物没有调试面板', !boot.dbg);
    check('构建产物里令牌可读（--c-p1）', !!boot.cp1, boot.cp1);
    check(`模块启动期读令牌 ${boot.tok.n} 次，没有读到空值`, boot.tok.n > 0 && boot.tok.empty === 0, boot.tok);
    await idle(page);
    // 出一张牌、过一个敌方回合：特效第一次读颜色令牌也算进去
    const S = await state(page);
    const u = (S.players.p1.hand.find((h) => h.id === 'strike') || S.players.p1.hand.find((h) => h.id === 'breakStar')).uid;
    await page.evaluate((u) => window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: u, target: 'e1' }), u);
    await idle(page);
    await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p1' }));
    await idle(page);
    await page.evaluate(() => window.__ts.dispatch({ type: 'endTurn', pid: 'p2' }));
    await idle(page, 30000);
    const after = await page.evaluate(() => ({ tok: window.__tokReads, turn: window.__ts.state().turn, rc: window.__ts.replayCheck() }));
    check('构建产物：出牌 + 敌方回合正常，回放校验一致', after.turn === 2 && after.rc.ok, { turn: after.turn, rc: after.rc });
    check(`全程读令牌 ${after.tok.n} 次，没有空值`, after.tok.empty === 0, after.tok);
    await c.shot('dist_turn2');
    await checkErrors(page, '构建产物');
  } finally {
    await new Promise((r) => srv.httpServer.close(r));
  }
  summary('battle_build');
}
