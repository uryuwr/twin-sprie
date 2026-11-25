/* 卡面 C · 部件库键。角色卡用自己的库；三人共有 / 通用 / 衍生走中性库；双人走双人库；状态 / 诅咒走状态库。 */
export function kitKeyOf(c, KITS) {
  if (c.type === 'status' || c.type === 'curse' || c.char === 'status' || c.char === 'curse') return 'status';
  if (c.duo || c.char === 'duo') return 'duo';
  if (KITS[c.char]) return c.char;
  return 'neutral';
}
