/* 星露端到端（卡牌与数值岗 2026-11-22，v1.8）：局内瓶位 → core_adapter.battleConfig → 战斗控制器（normalize 白名单）→ 战斗里用掉 → 战果写回 run。
 * 补"规则单测 / 模拟都绕过 controller"的缺口（controller.normalize 曾漏了 items，星露进不了战斗）。
 * 运行（工程根目录）：node tools/run/test_items_e2e.mjs   SELFCHECK=1 故意造一条失败。 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as core from '../../src/core/index.js';
import { createController } from '../../src/battle/controller.js';
import { createStage } from '../../src/battle/stage/index.js';
import { createHud } from '../../src/battle/hud/index.js';
import { createCards } from '../../src/battle/cards/index.js';
import { createConstView } from '../../src/battle/constellation/index.js';
import { makeDom, readTokens } from '../integ/domstub.mjs';
import * as flow from '../../src/run/flow.js';
import { battleConfig } from '../../src/run/core_adapter.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
const ok = (c, msg, extra) => { if (c) { pass++; return true; } fail++; console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + String(JSON.stringify(extra)).slice(0, 300) : '')); return false; };
if (process.env.SELFCHECK) ok(false, '故意失败（自检）');

const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
run.P.p1.items = ['stoneDew', 'burnDew'];
run.P.p2.items = ['lightDew', null];
const cfg = battleConfig(run, 'E1', 1);
ok(cfg.items && cfg.items.p1[0] === 'stoneDew' && cfg.items.p2[0] === 'lightDew', '开战配置带上两人瓶位（core_adapter）', cfg.items);

const dom = makeDom({ tokens: readTokens(join(ROOT, 'src/ui/tokens.css')), timeScale: 1 });
const app = dom.doc.createElement('div'); app.id = 'app'; dom.doc.body.appendChild(app);
const errors = [];
const ctrl = createController({ core, root: app, doc: dom.doc, win: dom.win, views: [createStage(), createHud(), createCards(), createConstView()], mode: 'hotseat', speed: 0,
  report: (w, e) => errors.push(w + ': ' + (e && e.message || e)) });
ctrl.start(cfg);
const api = ctrl.testApi();
let S = api.state();
ok(Array.isArray(S.players.p1.items) && S.players.p1.items[0] === 'stoneDew' && S.players.p1.items[1] === 'burnDew', '经控制器进战斗：战斗状态里有 1P 的瓶位（normalize 白名单带 items）', S.players.p1.items);
ok(Array.isArray(S.players.p2.items) && S.players.p2.items[0] === 'lightDew', '经控制器进战斗：2P 的瓶位', S.players.p2.items);

// 战斗里用掉：1P 把磐星露投给 2P（+50%）、焚星露打第一个敌人
const b0 = S.players.p2.block;
let r = api.dispatch({ type: 'useItem', pid: 'p1', slot: 0, target: 'p2' });
S = api.state();
ok(r && r.ok !== false && S.players.p1.items[0] === null && S.players.p2.block === b0 + Math.floor(core.ITEMS.stoneDew.fx.block * core.ITEM_ALLY_MUL), '战斗里用掉：磐星露投给搭档 +50% 格挡、瓶位清空', { r, items: S.players.p1.items, block: S.players.p2.block });
const foe = S.enemies.find((e) => e.alive);
r = api.dispatch({ type: 'useItem', pid: 'p1', slot: 1, target: foe.id });
S = api.state();
ok(S.players.p1.items[1] === null && S.enemies.find((e) => e.id === foe.id).burn >= core.ITEMS.burnDew.fx.burn, '战斗里用掉：焚星露灼烧敌人', S.enemies.find((e) => e.id === foe.id).burn);
r = api.dispatch({ type: 'useItem', pid: 'p1', slot: 0, target: 'p1' });
ok(r && r.ok === false && r.reason === 'empty', '空瓶位：拒绝 empty', r);
ok(api.replayCheck ? api.replayCheck().ok !== false : true, '控制器回放核对一致（同一配置 + 指令序列）');

// 战后写回（battle_bridge 的口径：战果带上战斗状态里的瓶位）
const res = { won: true, hp: { p1: S.players.p1.hp, p2: S.players.p2.hp }, down: { p1: false, p2: false }, passed: cfg.hp,
  items: { p1: S.players.p1.items.slice(), p2: S.players.p2.items.slice() } };
run.step = { t: 'battle', enc: 'E1', kind: 'fight' };
flow.battleWon(run, res, { toast() {}, gain() {} });
ok(run.P.p1.items.every((x) => x === null) && run.P.p2.items[0] === 'lightDew', '战后写回 run：1P 两瓶都用掉了、2P 的回光星露还在', run.P);
ok(!errors.length, '控制器 / 视图没有报错', errors.slice(0, 3));

console.log(`${fail ? 'FAIL' : 'PASS'} 星露端到端：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
