/* 统一 import 全部样式（契约 §3：模块的 JS 里不 import CSS，纯 node 桩才能直接 import 模块；由整合入口统一引入）。
 * 顺序：设计令牌 → 全局基础 → stage → hud → cards → fx（与 mount 顺序一致；各模块类名都带前缀，互不覆盖）。 */
import '../ui/tokens.css';
import '../ui/fonts/fonts.css';   // UI 视觉系统 v2：随包 OFL 字体子集（TS Sans / TS Serif / TS Num）
import '../ui/base.css';
import '../ui/components.css';    // UI 视觉系统 v2：P1–P3 / B1–B4 配方（ui- 前缀）
import './stage/stage.css';
import './hud/hud.css';
import './cards/cards.css';
import '../ui/constellations.css';   // 流派星座：卡面徽章 / 选卡徽章 / 星座盘 / 星录筛选（2026-11-21）
import './fx/fx.css';
import './constellation/constellation.css';
import './items/items.css';   // 星露（v1.8）：战斗里选目标 / 投给搭档的提示（.ts-item-*）   // 首领星位盘 + 合体技面板（.ts-const-*）
import './sheath/sheath.css';   // 凛 · 霜剑鞘（.ts-sh-*）
import '../render/render.css';   // 统一渲染 v1：全局舞台透出时各页面让出底色（按 #app[data-gstage]）
import '../render/cutin/cutin.css';   // 切入演出（.ts-ci-*；压在 #ts-ui 之上，只在演出期间显示）
