// 局域网联机挂到 Vite 开发服务器上（同一个端口 5299：npm run dev 就能联机，不用另开服务）。
// 只接 WS_PATH 的升级与 INFO_PATH 的查询；Vite 自己的 HMR 升级不受影响。
import { attachLan, lanAddresses } from './ws.mjs';

export function lanPlugin() {
  return {
    name: 'twin-spire-lan',
    configureServer(server) {
      if (!server.httpServer) return;   // 中间件模式（node 自测的 SSR）没有 http 服务器：不挂
      const lan = attachLan(server.httpServer, { log: () => {} });
      server.middlewares.use((req, res, next) => { if (!lan.handleInfo(req, res)) next(); });
      server.httpServer.once('close', () => lan.close());
      server.httpServer.once('listening', () => {
        const a = server.httpServer.address(), ips = lanAddresses().map((x) => x.ip);
        if (a && ips.length && !process.env.VITEST) server.config.logger.info(`  局域网联机：搭档浏览器打开 http://${ips[0]}:${a.port}/ ，主机页面里有房间码`);
      });
    },
    configurePreviewServer(server) {
      if (!server.httpServer) return;
      const lan = attachLan(server.httpServer, { log: () => {} });
      server.middlewares.use((req, res, next) => { if (!lan.handleInfo(req, res)) next(); });
    },
  };
}
