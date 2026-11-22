// 用法：node tools/perf/trace_split.mjs <trace.json> [桶,桶]：按"进程 | 线程"、按 1 秒桶（相对页面标记 pile-diag-start）拆顶层任务耗时，再列指定桶里的前 25 项（性能岗 2026-11-22）
// 按线程、按 1 秒桶拆 trace 的自身耗时（只看 X 事件的顶层：同线程嵌套不重复计）
import fs from 'node:fs';
const f = process.argv[2]; const T = JSON.parse(fs.readFileSync(f, 'utf8'));
const ev = T.traceEvents || T;
const names = {}, pnames = {};
for (const e of ev) { if (e.ph === 'M' && e.name === 'thread_name') names[e.pid + ':' + e.tid] = e.args.name; if (e.ph === 'M' && e.name === 'process_name') pnames[e.pid] = e.args.name; }
const mark = ev.find((e) => e.name === 'pile-diag-start');
const t0 = mark ? mark.ts : Math.min(...ev.filter((e) => e.ts).map((e) => e.ts));
console.log('mark', !!mark, 'pid', mark && mark.pid);
// 每线程按时间排序，取不嵌套的顶层 X
const by = {};
const xs = ev.filter((e) => e.ph === 'X' && e.dur != null).sort((a, b) => a.ts - b.ts);
const lastEnd = {};
const topNames = {};
for (const e of xs) {
  const k = e.pid + ':' + e.tid;
  if (lastEnd[k] && e.ts < lastEnd[k]) continue;
  lastEnd[k] = e.ts + e.dur;
  const b = Math.floor((e.ts - t0) / 1e6);
  if (b < -1 || b > 12) continue;
  const key = (pnames[e.pid] || e.pid) + ' | ' + (names[k] || e.tid);
  (by[key] ||= {})[b] = ((by[key] || {})[b] || 0) + e.dur / 1000;
  const nk = key + ' :: ' + e.name;
  (topNames[b] ||= {})[nk] = (topNames[b][nk] || 0) + e.dur / 1000;
}
const rows = Object.entries(by).map(([k, v]) => [k, v, Object.values(v).reduce((a, b) => a + b, 0)]).sort((a, b) => b[2] - a[2]).slice(0, 25);
for (const [k, v, s] of rows) console.log(s.toFixed(1).padStart(8), k.padEnd(60), Array.from({ length: 10 }, (_, i) => (v[i] || 0).toFixed(0).padStart(5)).join(''));
const want = (process.argv[3] || '2,3').split(',').map(Number);
for (const b of want) {
  console.log('--- 桶', b);
  for (const [k, ms] of Object.entries(topNames[b] || {}).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(ms.toFixed(1).padStart(8), k);
}
