// 探机位静帧拼图：node tools/trailer/sheet.mjs <镜头名> [列=4] [宽=480] → work/trailer/tmp/<镜头>_probe.jpg（每格左上角标秒数）
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { WORK, ffmpegPath } from "./lib.mjs";

const [name, cols = "4", w = "480"] = process.argv.slice(2);
const dir = path.join(WORK, "clips", "probe");
const files = fs.readdirSync(dir).filter((f) => f.startsWith(name + "_") && f.endsWith(".jpg")).sort();
if (!files.length) throw new Error("没有探机位静帧 " + name);
const list = path.join(dir, `_${name}.txt`);
fs.writeFileSync(list, files.map((f) => `file '${f}'\nduration 1`).join("\n") + `\nfile '${files[files.length - 1]}'\n`);
const out = path.join(WORK, "tmp", `${name}_probe.jpg`);
fs.mkdirSync(path.dirname(out), { recursive: true });
const rows = Math.ceil(files.length / +cols);
const r = spawnSync(ffmpegPath(), ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-vf", `scale=${w}:-1,drawtext=text='%{n}':x=6:y=6:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.5,tile=${cols}x${rows}`, "-frames:v", "1", out], { encoding: "utf8" });
if (r.status) console.log(r.stderr);
console.log(out, files.length + " 帧（格号 × 1.5 = 秒）");
