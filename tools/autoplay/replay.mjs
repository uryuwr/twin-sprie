/* 自动通关 · 战斗重放（子进程，每次都从磁盘重新加载规则核心）：stdin = {config, log}，stdout = {version, checksum, bad}。
 * 用途：场景进程里 import 的 core 是开跑时的版本，并行岗位中途改了数据后会和浏览器对不上；
 *       战斗结束时用一个新进程按"现在磁盘上的 core"重放，版本和浏览器一致就比校验和。 */
import * as core from '../../src/core/index.js';

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { buf += d; });
process.stdin.on('end', () => {
  const { config, log } = JSON.parse(buf);
  const { state } = core.createBattle(config);
  let bad = null;
  for (let i = 0; i < log.length; i++) { const r = core.apply(state, log[i]); if (!r.ok) { bad = { i, cmd: log[i], reason: r.reason }; break; } }
  process.stdout.write(JSON.stringify({ version: core.VERSION, checksum: core.checksum(state), bad }));
});
