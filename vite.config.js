import { defineConfig } from "vite";
import { lanPlugin } from "./tools/lan/vite_plugin.mjs";
// lanPlugin：局域网联机中继挂在开发服务器 / vite preview 上（同端口 5299 的 /lan-ws），npm run dev 就能两台电脑联机（联机岗 2026-11-21）
export default defineConfig({ plugins: [lanPlugin()], server: { host: true, port: 5299, strictPort: true, watch: { ignored: ["**/work/**"] } }, preview: { host: true, port: 5299, strictPort: true }, build: { outDir: "dist", assetsInlineLimit: 0 } });
