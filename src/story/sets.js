/* 剧情演出 · 程序舞台（场景剪影）与 NPC 程序剪影。纯字符串（node 可测），静态 SVG：没有滤镜、没有循环动画。
 * 场景只占远景带与两侧（y 300–690），中间留给立绘、下方留给对话框；颜色只用 story.css 里的类（借令牌：深空靛 / 白瓷 / 泥金 / 靛上次要字），
 * 不用识别色和品级色（保护色）。插画到位前，过场插画页也用这些场景代替（assets.ART.set）。
 * 有脸的东西不画：剪影都是轮廓（UI 方法论：代码不画人脸）。 */

const ground = (d) => `<path class="ss-gnd" d="${d}"/>`;
const hills = (y) => ground(`M0 ${y} C220 ${y - 34} 420 ${y - 10} 640 ${y - 26} S1080 ${y - 4} 1300 ${y - 28} S1520 ${y - 12} 1600 ${y - 20} V900 H0Z`);
const stars = (seed, n, y0, y1) => {
  let s = seed >>> 0, out = '';
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < n; i++) out += `<circle cx="${(rnd() * 1600).toFixed(0)}" cy="${(y0 + rnd() * (y1 - y0)).toFixed(0)}" r="${(0.8 + rnd() * 1.8).toFixed(1)}"/>`;
  return `<g class="ss-star">${out}</g>`;
};
const moons = `<circle class="ss-moon" cx="1290" cy="150" r="54"/><circle class="ss-moon is-far" cx="1400" cy="214" r="24"/>`;
const ring = (cx, cy, rx, ry, cls) => `<ellipse class="${cls || 'ss-ring'}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`;

/** 场景：键 → SVG 内容（viewBox 0 0 1600 900）。 */
export const SETS = Object.freeze({
  /* 星径：向中心汇聚的星丝（只在两侧），一圈圈椭圆 */
  path: () => `${stars(7, 70, 40, 860)}<g class="ss-thr">${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${-40 + i * 30} ${120 + i * 120} Q520 ${330 + i * 30} 800 430"/><path d="M${1640 - i * 30} ${120 + i * 120} Q1080 ${330 + i * 30} 800 430"/>`).join('')}</g>${ring(800, 430, 420, 170)}${ring(800, 430, 250, 100)}${ring(800, 430, 90, 36, 'ss-ring is-hot')}`,
  /* 坠落草原：起伏草坡 + 冒烟的星舟 + 两轮月 */
  crash: () => `${moons}${hills(560)}<g class="ss-mid"><path d="M330 548 L520 470 C600 440 680 452 700 486 C716 514 690 540 640 556 L420 600Z"/><path class="ss-cut" d="M470 520 L540 500 M560 492 L620 480"/></g><g class="ss-smoke"><path d="M610 470 C590 400 650 360 620 300 C600 260 640 220 660 190"/><path d="M650 470 C680 410 640 370 690 320"/></g><g class="ss-grass">${[60, 180, 900, 1040, 1180, 1460].map((x) => `<path d="M${x} 600 q8 -40 4 -70 M${x + 14} 600 q-6 -30 6 -56"/>`).join('')}</g>`,
  meadow: () => `${moons}${hills(570)}<g class="ss-far"><ellipse cx="300" cy="300" rx="120" ry="26"/><ellipse cx="1180" cy="260" rx="80" ry="18"/></g><g class="ss-grass">${[80, 260, 420, 1100, 1260, 1480].map((x) => `<path d="M${x} 610 q8 -46 4 -80 M${x + 16} 610 q-6 -34 6 -60"/>`).join('')}</g>`,
  /* 前人的星舟：半埋的大船身（右） */
  wreck: () => `${moons}${hills(565)}<g class="ss-mid"><path d="M960 560 C1000 470 1140 420 1300 430 C1420 438 1500 480 1530 540 L1530 600 L960 600Z"/><path class="ss-cut" d="M1060 500 L1110 470 M1180 452 L1260 446 M1320 450 L1400 468"/><circle class="ss-emb" cx="1240" cy="510" r="16"/></g><g class="ss-grass">${[920, 1000, 1500, 120, 260].map((x) => `<path d="M${x} 612 q8 -46 4 -80"/>`).join('')}</g>`,
  /* 牧风人营地：帐篷、篝火、风铃、远处浮岩 */
  camp1: () => `${moons}<g class="ss-far"><path d="M200 250 l90 -14 l40 22 l-30 30 l-80 4z"/><path d="M1120 210 l70 -10 l30 18 l-26 22 l-60 2z"/></g>${hills(575)}<g class="ss-mid"><path d="M180 590 L300 470 L420 590Z"/><path d="M1180 590 L1290 480 L1400 590Z"/><path d="M1380 590 L1460 510 L1540 590Z"/></g><circle class="ss-fire" cx="800" cy="584" r="22"/><g class="ss-line">${[260, 1290].map((x) => `<path d="M${x} 470 v40 M${x - 8} 488 v20 M${x + 8} 488 v24"/>`).join('')}</g>`,
  /* 虫洞门（第一幕）：白瓷环门 + 门心星光 */
  gate1: () => `${stars(11, 40, 40, 420)}${hills(590)}<g class="ss-gate">${ring(800, 400, 300, 280, 'ss-gring')}${ring(800, 400, 252, 236, 'ss-gring is-in')}<circle class="ss-core" cx="800" cy="400" r="120"/></g><g class="ss-mid"><path d="M420 600 l40 -50 l60 10 l30 40z"/><path d="M1100 600 l30 -36 l70 6 l20 30z"/></g>`,
  /* 暮阶星：阶梯台地、灯火、斜挂的光环巨行星 */
  city2: () => `<g class="ss-far"><circle cx="260" cy="120" r="150"/><ellipse class="ss-ring" cx="260" cy="120" rx="250" ry="40"/></g>${ground('M0 600 H1600 V900 H0Z')}<g class="ss-mid">${[0, 1, 2, 3, 4].map((i) => `<path d="M${880 + i * 70} ${600 - i * 52} h${720 - i * 70} v${52} h-${720 - i * 70}z"/>`).join('')}<path d="M0 600 v-60 h160 v-50 h140 v110z"/></g><g class="ss-lamp">${[[930, 540], [1010, 488], [1100, 436], [1200, 384], [1330, 436], [1460, 488], [90, 530], [220, 480]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5"/>`).join('')}</g>`,
  vault2: () => `${ground('M0 640 H1600 V900 H0Z')}<g class="ss-mid">${[160, 520, 880, 1240].map((x) => `<path d="M${x} 640 V380 Q${x + 100} 300 ${x + 200} 380 V640 h-30 V400 Q${x + 100} 340 ${x + 30} 400 V640z"/>`).join('')}</g><circle class="ss-lamp" cx="800" cy="360" r="8"/>`,
  gate2: () => `<g class="ss-far"><circle cx="260" cy="120" r="150"/></g>${ground('M0 610 H1600 V900 H0Z')}<g class="ss-gate">${ring(800, 400, 300, 280, 'ss-gring')}<circle class="ss-sun" cx="800" cy="400" r="150"/></g><g class="ss-mid">${[0, 1, 2].map((i) => `<path d="M${440 + i * 40} ${610 - i * 22} h${720 - i * 80} v22 h-${720 - i * 80}z"/>`).join('')}</g>`,
  /* 渊冰星：冰原、冰棱脊、信标（全图唯一的暖点） */
  ice3: () => `${stars(23, 90, 30, 460)}<circle class="ss-moon is-cold" cx="1260" cy="130" r="20"/>${ground('M0 580 L1600 570 V900 H0Z')}<g class="ss-mid"><path d="M0 580 L90 470 L150 540 L230 430 L300 560 L380 500 L440 578Z"/><path d="M1160 572 L1240 480 L1290 540 L1370 420 L1430 548 L1510 470 L1600 566Z"/></g><g class="ss-far"><path d="M700 572 v-70 h20 v-20 h14 v90z"/></g><circle class="ss-fire is-beacon" cx="724" cy="476" r="6"/>`,
  tower3: () => `${stars(29, 60, 30, 420)}${ground('M0 600 H1600 V900 H0Z')}<g class="ss-mid"><path d="M180 600 V320 h120 V600z"/><path d="M1240 600 V280 h150 V600z"/><path d="M1080 600 V400 h90 V600z"/></g><g class="ss-line">${[190, 214, 238, 262, 286, 1250, 1280, 1310, 1340, 1370].map((x, i) => `<path d="M${x} ${i < 5 ? 320 : 280} v${14 + (i % 3) * 10}"/>`).join('')}</g><g class="ss-cold">${[[600, 640], [660, 680], [980, 660], [1040, 700], [820, 720]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g>`,
  cave3: () => `<path class="ss-mid" d="M0 0 H1600 V900 H1440 C1440 500 1300 260 800 240 C300 260 160 500 160 900 H0Z"/>${ground('M160 640 H1440 V900 H160Z')}<g class="ss-cold">${[[300, 420], [340, 470], [1260, 400], [1300, 460], [1220, 520], [420, 360], [1180, 340]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4"/>`).join('')}</g><circle class="ss-fire" cx="800" cy="626" r="18"/>`,
  gate3: () => `<g class="ss-cold">${[[200, 200], [340, 300], [1300, 260], [1460, 340], [700, 160], [980, 180]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g><g class="ss-gate">${ring(800, 410, 300, 270, 'ss-gring is-cold')}<circle class="ss-core is-cold" cx="800" cy="410" r="110"/></g><g class="ss-mid"><path d="M300 640 L380 560 L420 620 L520 540 L560 640Z"/><path d="M1060 640 L1120 570 L1180 620 L1260 530 L1320 640Z"/></g>${ground('M0 640 H1600 V900 H0Z')}`,
  /* 终幕：星界、白瓷宽台、同心环（不画尖棱） */
  void4: () => `${stars(41, 120, 30, 640)}<g class="ss-mid"><ellipse cx="800" cy="640" rx="640" ry="60"/><ellipse class="ss-plat" cx="800" cy="626" rx="600" ry="46"/></g>${ring(800, 330, 520, 150)}${ring(800, 330, 360, 104)}`,
  loom4: () => `${stars(43, 90, 30, 560)}<g class="ss-gate">${ring(800, 380, 380, 300, 'ss-gring')}${ring(800, 380, 300, 236, 'ss-gring is-in')}${ring(800, 380, 210, 166, 'ss-gring is-in')}<circle class="ss-core" cx="800" cy="380" r="60"/></g><g class="ss-thr"><path d="M0 300 Q400 360 800 380 T1600 300"/><path d="M0 460 Q400 400 800 380 T1600 460"/></g><g class="ss-mid"><ellipse cx="800" cy="660" rx="660" ry="56"/><ellipse class="ss-plat" cx="800" cy="646" rx="620" ry="42"/></g>`,
  vault4: () => `${stars(47, 50, 30, 400)}${ground('M0 640 H1600 V900 H0Z')}<g class="ss-mid">${[140, 420, 1060, 1340].map((x) => `<path d="M${x} 640 V360 h120 V640z"/>`).join('')}</g>${ring(800, 420, 180, 160, 'ss-gring is-in')}`,
  camp4: () => `${stars(53, 110, 30, 600)}<g class="ss-mid"><ellipse cx="800" cy="660" rx="560" ry="54"/><ellipse class="ss-plat" cx="800" cy="646" rx="520" ry="40"/></g><circle class="ss-fire" cx="800" cy="630" r="22"/>${ring(800, 320, 600, 160)}`,
  /* 结局 */
  home: () => `${stars(61, 80, 30, 380)}<g class="ss-thr"><path d="M0 200 Q800 120 1600 210"/></g><g class="ss-mid"><path d="M200 520 c80 -30 220 -30 300 0 c-40 40 -80 90 -150 110 c-70 -20 -110 -70 -150 -110z"/><path d="M300 520 v-120 h24 v-40 h20 v160z"/><path d="M980 470 c120 -40 320 -40 440 0 c-60 60 -120 120 -220 140 c-100 -20 -160 -80 -220 -140z"/><path d="M1120 470 v-150 h30 v-50 h26 v200z"/><path d="M1280 470 v-110 h24 v110z"/></g>`,
  promise: () => `${stars(67, 100, 30, 700)}<g class="ss-mid"><ellipse cx="300" cy="600" rx="200" ry="30"/><ellipse cx="1300" cy="600" rx="200" ry="30"/></g><path class="ss-thr is-one" d="M300 560 Q800 380 1300 560"/><g class="ss-mid"><path d="M290 570 v-50 a10 10 0 0 1 20 0 v50z"/><path d="M1290 570 v-50 a10 10 0 0 1 20 0 v50z"/></g>`,
  ensemble: () => `${stars(71, 90, 30, 800)}<path class="ss-thr is-one" d="M200 460 C420 300 620 300 800 420 S1180 560 1400 400"/><g class="ss-planet"><circle cx="200" cy="460" r="46"/><circle cx="560" cy="330" r="38"/><circle cx="1000" cy="500" r="42"/><circle cx="1400" cy="400" r="54"/></g>`,
});
export const SET_KEYS = Object.freeze(Object.keys(SETS));
/** 场景 SVG（不认识的键退回星径）。 */
export function setSVG(key) {
  const f = SETS[key] || SETS.path;
  return `<svg class="st-set" data-set="${SETS[key] ? key : 'path'}" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${f()}</svg>`;
}

/* ---------- NPC 程序剪影（400×480，与立绘框同尺寸；只有轮廓，没有五官） ---------- */
export const SIL = Object.freeze({
  hood: 'M200 70C152 70 120 108 118 150C116 176 124 196 132 210C96 228 78 262 74 300L60 480H340L326 300C322 262 304 228 268 210C276 196 284 176 282 150C280 108 248 70 200 70Z',
  elder: 'M200 96C164 96 140 124 140 160C140 182 148 198 158 210C120 228 100 268 96 310L84 480H316L304 310C300 268 280 228 242 210C252 198 260 182 260 160C260 124 236 96 200 96ZM330 120L318 480',
  youth: 'M200 92C160 92 132 120 132 160C132 186 144 206 160 218C124 232 104 266 100 304L90 480H310L300 304C296 266 276 232 240 218C256 206 268 186 268 160C268 120 240 92 200 92ZM140 150C160 140 240 140 260 150L262 164C240 158 160 158 138 164Z',
  girl: 'M200 90C158 90 128 122 128 164C128 190 140 210 156 222C120 236 100 270 96 308L86 480H314L304 308C300 270 280 236 244 222C260 210 272 190 272 164C272 122 242 90 200 90ZM128 170C120 230 124 290 140 330L150 320C138 280 136 230 142 180Z',
  captain: 'M200 104C164 104 140 130 140 166C140 190 150 208 164 220C126 234 104 268 100 306L90 480H310L300 306C296 268 274 234 236 220C250 208 260 190 260 166C260 130 236 104 200 104ZM128 116H272L262 92C230 80 170 80 138 92Z',
  merchant: 'M200 120C166 120 144 146 144 180C144 202 154 218 166 228C130 242 110 274 106 310L96 480H304L294 310C290 274 270 242 234 228C246 218 256 202 256 180C256 146 234 120 200 120ZM104 128C150 96 250 96 296 128L280 140C240 120 160 120 120 140ZM300 250H360V400H300Z',
  lantern: 'M200 96C164 96 140 124 140 160C140 182 150 200 162 212C124 228 104 266 100 306L84 480H316L300 306C296 266 276 228 238 212C250 200 260 182 260 160C260 124 236 96 200 96ZM60 140A18 18 0 1 0 60.1 140ZM340 140A18 18 0 1 0 340.1 140ZM90 80A14 14 0 1 0 90.1 80ZM310 80A14 14 0 1 0 310.1 80Z',
  machine: 'M200 150A110 110 0 1 0 200.1 150ZM80 250C40 230 20 200 18 170C50 180 76 200 90 230ZM320 250C360 230 380 200 382 170C350 180 324 200 310 230Z',
});
export function silSVG(shape) {
  const d = SIL[shape];
  if (!d) return '';
  return `<svg class="st-sil" data-sil="${shape}" viewBox="0 0 400 480" aria-hidden="true"><path class="b" d="${d}"/></svg>`;
}
