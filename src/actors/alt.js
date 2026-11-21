/* 演员资产版本切换（程序演员岗 2026-11-21：菲尔 Q 版换成 v4 新图（约 3 头身）作缺省，旧 4.4 头身资产留作回退）。纯计算，node 可测。
 *
 * rig.json 写法（只写在缺省目录的 rig.json 里）：
 *   "alt": { "self": "v4", "use": null, "dirs": { "v2": "gunner_v2" } }
 *     self  本目录这一版的名字（覆盖成它 = 不切换）
 *     use   缺省用哪一版：null / self = 本目录；写 "v2" = 整体回退到 dirs.v2 目录（提交前改这一个键即可全局回退）
 *     dirs  版本名 → assets/actors 下的目录名。被切到的目录按原 id 加载（rig.id 改回原 id），动作模块、锚点名、表情键都照旧。
 * 运行时覆盖（只在加载模板时读一次）：URL ?gunnerSd=v2（菲尔专用简写）、?actorAlt=gunner:v2（通用，多个用逗号）
 *   > localStorage 'ts.actors.alt'（同 actorAlt 格式，例 'gunner:v2'）> globalThis.__tsActorAlt（{ gunner: 'v2' }，测试用）> rig.alt.use。
 * 未知的版本名：忽略（按本目录），由调用方 warn。
 */

/** 'gunner:v2,lutia:x' → { gunner: 'v2', lutia: 'x' }。 */
export function parseAltOverride(s) {
  const out = Object.create(null);
  if (typeof s !== 'string' || !s) return out;
  for (const kv of s.split(',')) {
    const i = kv.indexOf(':');
    if (i <= 0) continue;
    const id = kv.slice(0, i).trim(), key = kv.slice(i + 1).trim();
    if (id && key) out[id] = key;
  }
  return out;
}

/** 当前页面的覆盖表（URL > localStorage > globalThis.__tsActorAlt）。 */
export function altOverrides(g = globalThis) {
  const out = Object.create(null);
  const merge = (m) => { if (m && typeof m === 'object') for (const k in m) if (!(k in out) && typeof m[k] === 'string' && m[k]) out[k] = m[k]; };
  try {
    const q = g.location && g.location.search;
    if (q) {
      const u = new URLSearchParams(q), sd = u.get('gunnerSd');
      if (sd) merge({ gunner: sd });
      merge(parseAltOverride(u.get('actorAlt') || ''));
    }
  } catch (e) { /* 没有 location */ }
  try { const ls = g.localStorage && g.localStorage.getItem('ts.actors.alt'); if (ls) merge(parseAltOverride(ls)); } catch (e) { /* 没有 localStorage */ }
  merge(g.__tsActorAlt);
  return out;
}

/**
 * 这份 rig 要不要换目录。返回 { dir, key } 或 null（= 用本目录）；key 不认识时返回 { dir: null, key, unknown: true }。
 * @param {object} rig        缺省目录的 rig.json
 * @param {object} [overrides] altOverrides() 的结果
 */
export function resolveAlt(rig, overrides) {
  const A = rig && rig.alt;
  if (!A || typeof A !== 'object') return null;
  const ov = overrides && rig.id in overrides ? overrides[rig.id] : undefined;
  const key = ov !== undefined ? ov : A.use;
  if (!key || key === A.self) return null;
  const dir = A.dirs && A.dirs[key];
  if (!dir) return { dir: null, key, unknown: true };
  return { dir, key };
}
