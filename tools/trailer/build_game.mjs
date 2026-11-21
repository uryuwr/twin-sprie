// 「星途」宣传片：现场生产构建一份快照到 work/trailer/dist（不动 dist/，别的岗位的 battle_build / 打包不受影响）。
// 用法：node tools/trailer/build_game.mjs        （约 30–60 秒；先核对字体子集，和 npm run build 的 prebuild 一样）
// 录制全程用这份快照：别的岗位中途改 src 不会让同一支片子前后镜头不一致；录完记下构建时刻（work/trailer/dist/BUILD.json）。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { build } from "vite";
import { ROOT, DIST } from "./lib.mjs";

const chk = spawnSync(process.execPath, [path.join(ROOT, "tools", "fonts", "check.mjs")], { cwd: ROOT, stdio: "inherit" });
if (chk.status !== 0) console.log("[build_game] ⚠ 字体子集缺字（见上）：游戏里会退回系统字体，报主管；继续构建");
const t0 = Date.now();
await build({ root: ROOT, logLevel: "warn", build: { outDir: DIST, emptyOutDir: true } });
const core = await import("../../src/core/index.js");
fs.writeFileSync(path.join(DIST, "BUILD.json"), JSON.stringify({ at: new Date().toISOString(), core: core.VERSION || null, ms: Date.now() - t0 }, null, 2));
console.log(`[build_game] ✓ ${path.relative(ROOT, DIST)}（${((Date.now() - t0) / 1000).toFixed(0)}s，core ${core.VERSION}）`);
