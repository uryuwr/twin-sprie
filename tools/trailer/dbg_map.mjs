// 调试：星图点节点 + 开始推进后为什么不出发（逐帧模式）
import { launch, Rec } from "./lib.mjs";
import { pointOf } from "../autoplay/ui.mjs";
import { tripRuns } from "./shots_xingtu.mjs";
const S = await launch();
const tab = await S.open({});
const R = new Rec(S, tab, "work/trailer/tmp");
await R.go("tips=0&story=skip&resume=0&guard=0");
const T = tripRuns();
await R.ev((run) => window.__run.app.startRun(run), T.ev);
await R.real(1500);
await R.begin();
const p = await pointOf(R.page, `#rn-nodes [data-node="${T.evNode}"] .hit`);
console.log("node pt", JSON.stringify(p));
await R.mouseTo(p.x, p.y, 10); await R.frames(5); await R.click(null, null, { dwell: 0 });
await R.frames(30);
const go = await pointOf(R.page, '#rn-stage [data-act="mapGo"]');
console.log("go", JSON.stringify(go));
if (!go.err) { await R.mouseTo(go.x, go.y, 10); await R.click(null, null, { dwell: 0 }); }
for (let i = 0; i < 12; i++) {
  await R.frames(60);
  const st = await R.ev(() => { const A = window.__run.app; return { scr: window.__run.screen(), mapGo: !!A.mapGo, busy: !!(A.mapCtl && A.mapCtl.busy), pos: A.run && A.run.pos, vt: window.__vt.stats() }; });
  console.log(i, JSON.stringify(st).slice(0, 700));
}
await R.ev(() => window.__vt.end());
await R.real(3000);
console.log("real", await R.ev(() => window.__run.screen()));
console.log(S.logs.slice(0, 10).join("\n"));
await S.close();
