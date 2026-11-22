/* 演员系统 v1 · 接口契约（只放常量与 JSDoc 类型，不写实现）
 * 规格文档：D:\workspace\html\doc\twin-spire\dev\演员系统_v1.md（先读它）。
 * 本文件归架构岗：四个并行岗位（A 运行时 / B 火枪少女 / C 露缇亚 / D 敌人）只读；要改先找架构 / 主管。
 *
 * 一句话架构：一页一个 ActorRenderer（一块画布 + 一个 WebGL2 上下文 + 一个限帧循环）→ 每个演员 = 模板（rig.json + 纹理 + 静态网格，同 id 共用）
 *   + 实例（姿势、顶点）；姿势 = 待机层 + 动作层（动作模块，时间的纯函数）+ 弹簧 / 贴地 / 表情 / 闪白（运行时统一做）。
 * 与战斗原型的衔接只走 stage_adapter.js（给 createStage({ actorFactory }) 一个灰盒同接口的工厂），src/actors 不 import src/battle。
 * 坐标：rig.json 里一律是 ref 像素（生图源图像素）；对外（place / getAnchor / bounds / dx dy aim）一律是 1600×900 设计坐标。
 */

/* ======================================================================
 * 1. 标识与常量
 * ====================================================================== */

/** 原型的演员 id = assets/actors/<id>/ 目录名。敌人 id = core 敌人 key = stage ENEMY_LOOK 的 shape 键。 */
export const ACTOR_IDS = Object.freeze({
  heroes: Object.freeze(['gunner', 'lutia', 'rin']),
  enemies: Object.freeze(['crystal', 'stalker', 'spore']),
});

/** 资源位置（相对游戏工程根；Vite 开发服务器下 URL = '/assets/actors/<id>/'）。 */
export const ASSET_ROOT = 'assets/actors/';
export const RIG_FILE = 'rig.json';
export const RIG_VERSION = 1;

/** 动作名。前 7 个每个演员都必须有（rig.json actions + 动作模块各一份）；windup / move 可选（缺了由运行时退化：windup → cast 的前 40%，move → 待机姿势平移）。 */
export const ACTION = Object.freeze({
  IDLE: 'idle',       // 待机（循环；playAction('idle') = 打断当前动作回待机，立即兑现）
  ATTACK: 'attack',   // 攻击：近战前冲到 dx/dy 命中；远程原地瞄 aim 开火。有 hit
  HIT: 'hit',         // 受击：opts.heavy / opts.blocked 改幅度；blocked 不闪白
  CAST: 'cast',       // 施放 / 射击牌 / 盖伏星：原地。有 hit（= 释放帧）
  DOWN: 'down',       // 倒下成星魂：上浮 + 半透明 + 偏冷色，结束后停在 down 状态（待机换成 down 的漂浮）
  REVIVE: 'revive',   // 从 down 复原，结束回 idle
  DEATH: 'death',     // 死亡：结束后 dead（不画，槽位保留）
  WINDUP: 'windup',   // 可选：出手前蓄势（"凝视：？"揭晓前）
  MOVE: 'move',       // 可选：前冲后回位的移动姿势（不要贴地平移，坑 V1）
});
export const REQUIRED_ACTIONS = Object.freeze(['idle', 'attack', 'hit', 'cast', 'down', 'revive', 'death']);

/** 静止状态（setState）。 */
export const STATE = Object.freeze({ IDLE: 'idle', DOWN: 'down', DEAD: 'dead' });

/** 命名锚点。必备 4 个；可选的按角色需要加。名字只用这里的（旧口径 feet 一律写 foot，与 stage anchors() 同名）。 */
export const ANCHOR = Object.freeze({
  FOOT: 'foot',       // 必备：两鞋底中点 / 怪的着地中点（挂 root）
  CHEST: 'chest',     // 必备：受击点、跳字、星痕牌
  HEAD: 'head',       // 必备：头顶上方约 12 设计 px（意图牌、凝视线终点）
  HIT: 'hit',         // 必备：命中特效中心（缺省可与 chest 同点）
  MUZZLE: 'muzzle',   // 可选：主枪口（火枪少女举起、朝敌的那把，骨骼 gunL；按"主枪 / 副枪"认，不按左右手——v4 新图里举枪的是近侧手臂）
  MUZZLE2: 'muzzle2', // 可选：副枪口（火枪少女垂下的那把，骨骼 gunR）
  HAND: 'hand',       // 可选：施放光点
  TIP: 'tip',         // 可选：剑尖
});
export const REQUIRED_ANCHORS = Object.freeze(['foot', 'chest', 'head', 'hit']);

/** 敌人"单张图 + 网格变形"档的骨骼名（2–4 根；root、body 必备）。root 不进网格权重。 */
export const BEAST_BONES = Object.freeze(['root', 'body', 'front', 'back']);

/** 体型 → 纹理身高目标（PNG 像素，scale = 目标 / (fit.foot.y − fit.top)）与网格分辨率（敌人单图档）。figH 本身以 layout.js 的 CHIBI / ECLS 为准。 */
export const TEX_TARGET = Object.freeze({
  hero: Object.freeze({ texH: 480 }),
  S: Object.freeze({ texH: 280, cols: 6, rows: 6 }),
  M: Object.freeze({ texH: 480, cols: 8, rows: 8 }),
  L: Object.freeze({ texH: 640, cols: 10, rows: 10 }),
  B: Object.freeze({ texH: 1024, cols: 12, rows: 12 }),
});
/** 单张 PNG 边长上限、单个演员纹理总像素上限。 */
export const TEX_LIMIT = Object.freeze({ side: 1024, totalPx: 1200000 });

/** 循环与画布口径（性能硬规则，见规格 §7）。 */
export const LOOP = Object.freeze({
  FPS_ACT: 30,        // 有动作 / 眨眼 / 表情轨道收尾 / 弹簧收尾时
  FPS_IDLE: 15,       // 只有待机呼吸时；idleMode 'still' 或 prefers-reduced-motion 时为 0（画完停）
  SETTLE_S: 0.6,      // 动作结束后保持 30fps 的秒数（弹簧收尾）
  SLOT_LEAD_MS: 5,    // setTimeout 提前多少毫秒挂 rAF（落在时间槽开头的 vsync 上）
  MAX_DT_S: 0.1,      // 单帧时间步上限（掉帧不追帧）
  DPR_MAX: 2,
  CANVAS_MAX_PX: 3200000,
});

/** 画布缺省覆盖的设计坐标矩形（战斗带：最高的后排头顶 + 跳起 + 星魂上浮，到前排脚下影子）。 */
export const DEFAULT_VIEW_RECT = Object.freeze({ x: 0, y: 200, w: 1600, h: 480 });

/** 演示页打包输出的全局名（tools/bundle_actors.mjs）。 */
export const GLOBALS = Object.freeze({ lib: 'TSActors', data: 'TS_ACTOR_DATA' });

/* ======================================================================
 * 2. 资产：rig.json（= 骨骼试水 manifest.json 的超集，同名字段语义不变）
 * ====================================================================== */

/**
 * @typedef {Object} RigBone
 * @property {string} name
 * @property {string|null} parent        父骨骼名；父必须排在前面
 * @property {number} x  @property {number} y     关节（ref 像素）
 * @property {number} tx @property {number} ty    末端（ref 像素；敌人自动权重的线段 = 关节 → 末端）
 * @property {number[]} [spring]         [刚度, 阻尼, 平移惯性增益, 角度上限(弧度)]（后发 / 马尾 / 披肩 / 裙摆）
 * @property {number[][]} [contact]      鞋底接触点（脚掌骨骼；贴地反解用）
 */

/**
 * 网格参数。缺省（不写 mesh）= 刚体：1×1 格、挂 part.bone。
 * @typedef {Object} RigMesh
 * @property {number} cols @property {number} rows
 * @property {string[]} [chain]          骨骼链（chainWeights，例：['legR','shinR','footR']）
 * @property {number|number[]} [band] @property {number|number[]} [spread] @property {string} [limb]
 * @property {boolean} [auto]            分叉自动权重（segmentWeights，用除 root 外全部骨骼的关节 → 末端线段）
 * @property {number} [falloff]          缺省 0.12 × min(部件宽, 高)（ref 像素）
 * @property {number} [power]            缺省 4
 * 全透明格子在加载时按 alpha 剔除（cellsFromAlpha），rig.json 不存格子表。
 */

/**
 * @typedef {Object} RigPart
 * @property {string} name               PNG 文件名 = name + '.png'
 * @property {number} x @property {number} y @property {number} w @property {number} h   绑定姿势下的部件框（ref 像素）；PNG 尺寸 = round(w·scale) × round(h·scale)
 * @property {number} z                  越大越靠前
 * @property {string} bone
 * @property {number} [alpha]            缺省 1
 * @property {boolean} [afterimage]      残影里画不画（缺省 true）
 * @property {boolean} [flash]           闪白里画不画（缺省 true）
 * @property {RigMesh} [mesh]
 */

/** @typedef {{ bone: string, x: number, y: number }} RigAnchor  绑定姿势下的点（ref 像素），跟着 bone 的世界矩阵走 */

/**
 * @typedef {Object} RigFaces
 * @property {string} part                缺省换哪个部件（通常 head）
 * @property {Object|null} blink          { min, range, dur, fps, frames:[[表情,帧数]…], double, gap }；没有闭眼图时 null
 * @property {Object} [regions]
 * @property {Object<string,{file:string, part?:string, dx:number, dy:number, s:number}>} items   可以为空对象（火枪少女 v1）
 */

/**
 * 一个动作的数据（时长单位：秒，姿势时间）。
 * @typedef {Object} RigAction
 * @property {number} dur                 动作本身时长（不含顿帧）
 * @property {number} [hit]               命中 / 释放帧（Promise 在这一刻兑现）；没有则结束时兑现
 * @property {number} [stop]              命中顿帧（墙钟另加；期间攻击者姿势时间冻结）
 * @property {Array<[number, string|null]>} [face]   表情轨道 [姿势时间, 表情名 | null=常态]；跨过结尾的部分在待机里走完
 * @property {'idle'|'down'|'dead'} [end] 结束后的状态（缺省 idle；down → 'down'，death → 'dead'）
 * @property {Object} [p]                 动作模块自己解释的参数（幅度、关键姿势表等）
 */

/**
 * @typedef {Object} RigJson
 * @property {1} v
 * @property {string} id @property {string} name
 * @property {'hero'|'enemy'} kind
 * @property {'hero'|'S'|'M'|'L'|'B'} cls
 * @property {string} ref @property {number[]} refSize
 * @property {number} scale               PNG 像素 / ref 像素
 * @property {1|-1} faceDrawn             图里朝向（人物 1；敌人生图 -1）
 * @property {{ foot: number[], top: number, k?: number }} fit   定尺：身高 (foot.y − top) 对到 figH × s × k
 * @property {'melee'|'ranged'} range
 * @property {string} motion              动作模块名：'gunner' | 'lutia' | 'beast'
 * @property {RigBone[]} bones
 * @property {RigPart[]} parts
 * @property {Object<string,RigAnchor>} anchors
 * @property {RigFaces} faces
 * @property {{ guard: number[], tip: number[] }} [blade]
 * @property {{ w: number, a: number }} shadow   脚下软影宽度（ref 像素）与浓度
 * @property {Object<string,RigAction>} actions  键 ⊇ REQUIRED_ACTIONS
 */

/* ======================================================================
 * 3. 动作模块（src/actors/motions/<名>.js 导出；A 岗的 motions/index.js 登记）
 * ====================================================================== */

/**
 * 运行时每帧传给动作模块的上下文（同一个对象反复复用；模块不得持有、不得分配）。
 * @typedef {Object} MotionCtx
 * @property {RigJson} rig
 * @property {Object<string,number>} B    骨骼名 → 下标；P 里第 k 根骨骼从 k*5 开始
 * @property {any} K                      setup() 的返回值（预计算的关键姿势等）
 * @property {number} phase               本实例的相位偏移（秒，按 ref 取；同种怪不同步）
 * @property {number} dx                  到目标的前向距离（ref 像素，已按朝向换成"朝前为正"）；没有目标为 0
 * @property {number} dy                  到目标的纵向位移（ref 像素）
 * @property {number} aimX @property {number} aimY   远程瞄准点（ref 像素，演员局部、朝前为正 x）；没有为 NaN
 * @property {boolean} heavy @property {boolean} blocked
 * @property {'idle'|'down'|'dead'} state
 * @property {{ air: number, flash: number, alpha: number, ghost0: number, ghost1: number }} out
 *   动作模块本帧可写：air 离地高度（ref 像素，贴地求解之后叠加）、flash 0..1、alpha 0..1、ghost0/1 残影不透明度（0 = 不画；残影姿势由运行时按时间回溯求）
 */

/**
 * 一个动作的姿势函数：在待机层之上往 P 叠加。t = 姿势时间（秒，顿帧时冻结），0 ≤ t ≤ dur。必须是 t 的纯函数，不分配。
 * @callback PoseFn
 * @param {Float32Array} P     每根骨骼 [转角, 平移x, 平移y, 缩放x, 缩放y]（ref 像素；缩放是绝对值，单位姿势 = 1）
 * @param {number} t
 * @param {MotionCtx} c
 * @returns {void}
 */

/**
 * @typedef {Object} MotionDef
 * @property {string} id                                     与 rig.json motion 同名
 * @property {(rig: RigJson, B: Object<string,number>) => any} [setup]   加载模板时调一次（预计算关键姿势 Float32Array 等）
 * @property {PoseFn} idle                                   待机层（t = 待机时钟；state 'down' 时也调，用 c.state 区分）
 * @property {Object<string, PoseFn>} actions               键 = 动作名（windup / move 可省）
 */

/* ======================================================================
 * 4. 运行时（A 岗实现；index.js 导出 createActorRenderer / loadActor / urlSource / globalSource / validateRig / createSkeletalActorFactory）
 * ====================================================================== */

/**
 * 资源加载源。
 * @typedef {Object} ActorSource
 * @property {(id: string) => Promise<RigJson>} rig
 * @property {(id: string, file: string) => Promise<ImageBitmap|HTMLImageElement>} image   纹理要预乘 alpha（ImageBitmap 用 premultiplyAlpha: 'premultiply'）
 */

/**
 * @typedef {Object} RendererOpts
 * @property {ActorSource} [source]      缺省：有 window.TS_ACTOR_DATA 用 globalSource，否则 urlSource('/assets/actors/')
 * @property {'breathe'|'still'} [idleMode]   缺省 still，动作演示可指定 breathe
 * @property {boolean} [followSystemMotion]   默认跟随系统「减少动态」。独立动作预览可用页面播放开关控制待机。
 * @property {boolean} [smoothPlayback]   动作预览按屏幕刷新排帧，目标待机 30fps、动作 60fps。
 * @property {{x:number,y:number,w:number,h:number}} [rect]   缺省 DEFAULT_VIEW_RECT
 */

/**
 * @typedef {Object} ActorRenderer
 * @property {(id: string, opts?: SpawnOpts) => Promise<Actor>} loadActor
 * @property {(ids: string[]) => Promise<void>} preload
 * @property {(id: string, opts?: SpawnOpts) => Actor} spawn          模板须已加载，否则抛错
 * @property {(v: { rect?: {x:number,y:number,w:number,h:number}, k: number, dpr?: number }) => void} setView   只在 resize 时调
 * @property {(on: boolean) => void} setActive       false：停循环，进行中的动作快进到结束（Promise 全部兑现）
 * @property {(s: number) => void} setSpeed          = vm.speed；0 = 不演，playAction 立即兑现
 * @property {(m: 'breathe'|'still') => void} setIdleMode
 * @property {() => void} redraw                     补画一帧（不启动循环）
 * @property {(ids?: string[]) => void} release      释放模板（不传 = 全部没有实例的模板）
 * @property {() => RendererStats} stats
 * @property {() => void} dispose
 */

/** @typedef {{ fps: number, frameMs: number, draws: number, actors: number, textures: number, running: boolean, fpsTarget: number }} RendererStats */

/** @typedef {{ ref?: string, seed?: number }} SpawnOpts  ref 写进 actor.ref（适配器传 'p1' / 'e1'），seed 决定眨眼与待机相位 */

/**
 * @typedef {Object} PlayOpts
 * @property {number} [dx] @property {number} [dy]    到目标的位移（设计 px）；近战真冲过去（运行时扣掉动作自带的前移量）
 * @property {{x:number,y:number}} [aim]               远程瞄准点（设计坐标）
 * @property {boolean} [heavy] @property {boolean} [blocked]
 * @property {number} [rate]                           本次动作的额外倍速（缺省 1；整体速度走 setSpeed）
 * @property {(a: Actor) => void} [onHit]              命中 / 释放帧回调（与 Promise 同一刻；没有 hit 的动作在结束时）
 * @property {(a: Actor) => void} [onEnd]
 */

/**
 * @typedef {Object} Actor
 * @property {string} id @property {string} ref
 * @property {(p: { x: number, y: number, s: number, face?: 1|-1, figH: number }) => void} place   脚底设计坐标 + 槽位缩放 + 体型身高
 * @property {(name: string, opts?: PlayOpts) => Promise<'hit'|'end'|'cut'>} playAction
 *   命中帧兑现 'hit'（没有 hit 的动作结束时兑现 'end'）；被打断 / 销毁 / dispose / setActive(false) 时兑现 'cut'——绝不悬空。
 * @property {(s: 'idle'|'down'|'dead') => void} setState      静止切换，不播动画
 * @property {(name: string, out: {x:number,y:number}) => ({x:number,y:number}|null)} getAnchor   当前姿势下的设计坐标，写进 out；未知名字返回 null
 * @property {(f: 1|-1) => void} setFacing
 * @property {(r: number, g: number, b: number, a: number) => void} setTint   a = 0 关闭
 * @property {(peak?: number, dur?: number) => void} flash     缺省 0.75 / 0.1 秒
 * @property {(a: number) => void} setAlpha
 * @property {(on: boolean) => void} setVisible
 * @property {(name: string|null) => void} setFace           强制表情（null = 交还给动作轨道）；缺图回常态
 * @property {(out: {x:number,y:number,w:number,h:number}) => {x:number,y:number,w:number,h:number}} bounds
 * @property {() => Promise<void>} whenIdle
 * @property {() => void} destroy
 */

/* ======================================================================
 * 5. 战斗原型适配器（stage_adapter.js）
 * ====================================================================== */

/**
 * createSkeletalActorFactory(renderer, opts) → (o) => 灰盒同接口的 Actor（el / place / setPose / act / playAction / setHighlight / anchors / lunged / destroy）。
 * o = stage 传的 { doc, ref, kind, pid, shape, dims, w, soulLift, ease }。
 * @typedef {Object} AdapterOpts
 * @property {{ p1: string, p2: string }} heroes        例 { p1: 'lutia', p2: 'gunner' }
 * @property {Object<string,string>} [enemies]         shape → 演员 id 的覆盖表（缺省演员 id = shape）
 * @property {(o: Object) => Object} fallback           模板没预载 / 没有这个演员时用（集成岗传 stage 的 createGreyActor）
 */
