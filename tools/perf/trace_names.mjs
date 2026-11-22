// 用法：node tools/perf/trace_names.mjs <trace.json> <page|pid> <起秒> <止秒>：某进程在 [起, 止) 秒内（相对页面标记 pile-diag-start）按"线程 :: 事件名"汇总耗时
import fs from 'node:fs';
const [f, pidS, b0S, b1S] = process.argv.slice(2);
const ev = JSON.parse(fs.readFileSync(f, 'utf8')).traceEvents;
const names = {}; for (const e of ev) if (e.ph === 'M' && e.name === 'thread_name') names[e.pid + ':' + e.tid] = e.args.name;
const mark = ev.find((e) => e.name === 'pile-diag-start'); const t0 = mark.ts;
const pid = pidS === 'page' ? mark.pid : Number(pidS);
const agg = {};
for (const e of ev) {
  if (e.pid !== pid || e.ph !== 'X' || e.dur == null) continue;
  const s = (e.ts - t0) / 1e6; if (s < Number(b0S) || s >= Number(b1S)) continue;
  const k = (names[e.pid + ':' + e.tid] || e.tid) + ' :: ' + e.name + (e.args && e.args.data && e.args.data.type ? '(' + e.args.data.type + ')' : '');
  agg[k] = agg[k] || [0, 0]; agg[k][0] += e.dur / 1000; agg[k][1]++;
}
for (const [k, [ms, n]] of Object.entries(agg).sort((a, b) => b[1][0] - a[1][0]).slice(0, 40)) console.log(ms.toFixed(1).padStart(8), String(n).padStart(5), k);
