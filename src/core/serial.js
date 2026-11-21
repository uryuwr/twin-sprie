/* 序列化与校验和（联机对账、回放测试）。状态是纯 JSON：clone / serialize / load 都走 JSON。
 * 注意：clone 会复制 rng（预览、呈现状态不推进真随机流）；模拟要共用随机流时用 config.rng 传同一个对象。 */

export const clone = (S) => JSON.parse(JSON.stringify(S));
export const serialize = (S) => JSON.stringify(S);
export const load = (json) => JSON.parse(json);

/** FNV-1a 32 位（按 UTF-16 码元），8 位十六进制。只用 Math.imul，各浏览器结果一致。 */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** checksum = FNV-1a(serialize(state))。 */
export const checksum = (S) => fnv1a(serialize(S));
