/* 测试接口：网址 ?runseed=N 固定"新开一局"的局种子（测试开发岗 2026-11-21，自动通关测试 tools/scenarios/autoplay.mjs 用）。
 * 只在两处开局读：单人双控的"出发"（src/menu/screens.js）与局域网主机的"出发"（src/net/session.js）。
 * 正式玩家不带这个参数 → 返回 null → 照旧随机种子，行为不变。node 里没有 location → null。 */
export function testRunSeed() {
  try {
    if (typeof location === 'undefined') return null;
    const v = new URLSearchParams(location.search).get('runseed');
    if (!v || !/^\d{1,9}$/.test(v)) return null;
    const n = Number(v) >>> 0;
    return n > 0 ? n : null;
  } catch (e) {
    return null;
  }
}
