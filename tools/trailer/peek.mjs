// 片段抽帧拼图：node tools/trailer/peek.mjs <片段名|视频路径> <起秒> <止秒> [步长=0.25] [列=6] [宽=320] → work/trailer/tmp/peek_<名>_<起>.jpg（每格标片段内秒数）
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { WORK, ffmpegPath } from "./lib.mjs";
const [name, a, b, step = "0.25", cols = "6", w = "320"] = process.argv.slice(2);
const file = fs.existsSync(name) ? name : path.join(WORK, "clips", name + ".mp4");
const t0 = +a, dur = +b - +a, n = Math.max(1, Math.round(dur / +step)), rows = Math.ceil(n / +cols);
const out = path.join(WORK, "tmp", `peek_${path.basename(name, ".mp4")}_${a}.jpg`);
const r = spawnSync(ffmpegPath(), ["-y", "-hide_banner", "-loglevel", "error", "-ss", String(t0), "-t", String(dur), "-i", file, "-vf", `fps=1/${step},scale=${w}:-1,drawtext=text='%{pts\\:flt\\:${t0}}':x=4:y=4:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.6,tile=${cols}x${rows}`, "-frames:v", "1", out], { encoding: "utf8" });
if (r.status) console.log(r.stderr.split("\n").filter((l) => !/Fontconfig/.test(l)).join("\n"));
console.log(out);
