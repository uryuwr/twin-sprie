// 浏览器槽位锁：与墨途共用 xianxia/work/.runslots，全机同时最多两个浏览器（用户对 CPU 占满敏感）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const slotDir = path.resolve(ROOT, "..", "xianxia", "work", ".runslots");
const alive = (pid) => { try { return process.kill(pid, 0), true; } catch (e) { return e.code === "EPERM"; } };

export async function acquireSlot() {
  fs.mkdirSync(slotDir, { recursive: true });
  let slotFile = null;
  while (!slotFile) {
    for (let i = 1; i >= 0 && !slotFile; i--) {
      const f = path.join(slotDir, `${i}.lock`);
      try { fs.writeFileSync(f, String(process.pid), { flag: "wx" }); slotFile = f; }
      catch { try { const pid = Number(fs.readFileSync(f, "utf8")); if (pid && !alive(pid)) fs.rmSync(f, { force: true }); } catch {} }
    }
    if (!slotFile) await new Promise((r) => setTimeout(r, 2000));
  }
  process.on("exit", () => { try { fs.rmSync(slotFile, { force: true }); } catch {} });
}

const pinnedChrome = path.join(process.env.LOCALAPPDATA || "", "ms-playwright", "chromium-1243", "chrome-win64", "chrome.exe");
const systemChrome = path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe");
export const chromeExe = fs.existsSync(pinnedChrome) ? pinnedChrome : systemChrome;
