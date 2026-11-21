// 「星途」宣传片：占住一个浏览器槽位 xianxia/work/.runslots/<0|1>.lock（与 twin-spire/tools/run.mjs、墨途共用同一个目录，全机最多 2 个），直到本进程被结束。
// 复制自墨途 tools/trailer/hold_slot.mjs（2026-11-21），只改了槽位目录。
// 用途：一整段录制会话（探机位 → 改脚本 → 重探 → 正式录）期间不让别的岗位插进来开浏览器（用户对 CPU 占满敏感）。
//   node tools/trailer/hold_slot.mjs &          → 打印 "[slot] held <pid>"；之后 record.mjs 带 TRAILER_SLOT_PID=<pid> 直接用这个槽
//   结束：kill <pid>（退出时删锁文件）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "xianxia", "work", ".runslots");
let f = null;
fs.mkdirSync(dir, { recursive: true });
const alive = (pid) => { try { return process.kill(pid, 0), true; } catch (e) { return e.code === "EPERM"; } };
const t0 = Date.now();
// 两个槽哪个空占哪个（先 1 后 0）；持有者已退出视为空槽
for (; !f; ) {
  for (const i of [1, 0]) {   // 优先占高位（tools/run.mjs：单槽回归只用 0）
    const g = path.join(dir, `${i}.lock`);
    try { fs.writeFileSync(g, String(process.pid), { flag: "wx" }); f = g; break; } catch {
      try { const pid = Number(fs.readFileSync(g, "utf8").trim() || 0); if (pid && !alive(pid)) fs.rmSync(g, { force: true }); } catch {}
    }
  }
  if (!f) await new Promise((r) => setTimeout(r, 1000));
}
console.log(`[slot] held ${process.pid} ${path.basename(f)}（排队 ${((Date.now() - t0) / 1000).toFixed(0)}s）`);
const free = () => { try { if (fs.readFileSync(f, "utf8").trim() === String(process.pid)) fs.rmSync(f, { force: true }); } catch {} };
process.on("exit", free);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(s, () => (free(), process.exit(0)));
// 看门狗：最长占 3 小时
setTimeout(() => process.exit(0), 3 * 3600 * 1000);
setInterval(() => {}, 60000);
