/* 战斗原型 v1 · 模块契约（只放常量与 JSDoc 类型，不写实现）
 * 契约文档：D:\workspace\html\doc\twin-spire\dev\战斗原型契约_v1.md（先读它）。
 * 本文件、src/battle/layout.js、src/ui/tokens.css 是五个岗位共用的契约文件：各岗位只读；要改先找架构 / 主管。
 *
 * 一句话架构：视图 → ctx.dispatch(指令) → 控制器 → core.apply(state, cmd) → 事件流 →
 *             控制器逐个事件：applyEvent(呈现状态) → 各视图 play(ev)（只演出）→ 各视图 update(vm)（只写值）。
 * 视图永远不直接改规则状态；规则核心永远不碰 DOM、不读"当前操作的是谁"。
 * 屏幕上停留的样子 = f(vm)：演出结束后还留在屏幕上的一切都能从 vm.state + vm 推出来（update 画）；play 只放会自己消失的东西。
 * 联机只做局域网（制作人 2026-11-20）：主机权威 + 局域网 WebSocket 转发指令，各端用同一份 core 同序 apply 重算（§8）。
 * 变更记录：2026-11-21 音频岗（主管批准）：视图列表末尾加第 5 个 audio（src/audio/battle_view.js：只 play 出声，update 不写 DOM，无 idle），见 §6。
 *          2026-11-21 卡牌与数值岗：REJECT 加 UNPLAYABLE（诅咒牌不能打出）与对应文案（只追加，不改已有项）。
 *          2026-11-21 卡牌与数值岗（v1.4.1）：selectors.preview 每个单位多返回可选的 parts / calc / overkill（伤害来源分解与算式）、blockParts / blockCalc（格挡来源），旧字段不变。
 *          2026-11-21 星座 / 合体技岗：CMD 加 COMBO（合体按钮按下 / 取消）、REJECT 加 COMBO_LOCKED 与文案（只追加）；星座事件在 core 的 EV_EXTRA（src/core/constellation.js CONST_EV）。
 */

/* ======================================================================
 * 1. 标识
 * ====================================================================== */

/** 玩家 id（即 playerId，指令里的 pid）固定两个；颜色跟玩家走（p1 青、p2 琥珀，见 tokens.css --c-p1 / --c-p2），不跟角色。
 *  原型：p1 = 露缇亚，p2 = 诺瓦（男主 2026-11-20 由"赛恩"改名，见 design/故事与第一幕_v2.md）；名字只在 core。 */
export const PIDS = Object.freeze(['p1', 'p2']);

/**
 * Ref：场上可指向的东西，统一用字符串 id。
 *   'p1' | 'p2'      玩家
 *   'e1' 'e2' …      敌人（按生成顺序编号，死亡后 id 不复用）
 *   'p1#t0' 'p1#t1'  某名玩家身前的伏星位（命中测试 / 拖放 / 悬停 / 事件里的 cardMove.from；不出现在规则状态里，状态用 traps[slot]）
 * 卡牌实例 uid：'c1' 'c2' …（createBattle 时按 p1 牌组、p2 牌组的列表顺序分配，之后新生成的牌继续递增）。
 * @typedef {string} Ref
 */

/* ======================================================================
 * 2. 指令（视图 → 规则核心的唯一入口；联机时就是网络上传的东西）
 *    每条指令都是纯 JSON，必须带 pid（发出者，即 playerId）。同一初始状态 + 同一 seed + 同一指令序列 → 完全相同的事件流与结果。
 *    热座（一人操控两名角色）同样走这条通道：视图用 vm.local 作 pid。局域网里主机把 pid 绑定到连接，冒名指令一律 badCmd。
 *    字段只限下表（另可带 cid：客户端自增编号，只用来对应拒绝 / 回包，规则不读）；不需要的 target 必须给 null，否则拒绝 target。
 * ====================================================================== */

export const CMD = Object.freeze({
  PLAY_CARD: 'playCard',     // { type, pid, uid, target: Ref|null }      打出非伏星牌；target 按卡的 target 类型给（player 类只能指向存活角色），不需要的给 null
  SET_TRAP: 'setTrap',       // { type, pid, uid, owner: 'p1'|'p2' }      把伏星牌盖到 owner 身前（自己或搭档，不能是星魂），占第一个空位；费用由 pid 付
  END_TURN: 'endTurn',       // { type, pid }                             准备结束回合；所有玩家（含星魂）都准备后敌方立即行动
  UNREADY: 'unready',        // { type, pid }                             取消准备（敌方行动前都可以）
  SOUL_AID: 'soulAid',       // { type, pid, kind: 'guard'|'draw'|'mark', target?: Ref }   星魂之助（pid 是星魂本人，每回合一次；mark 要给敌人 target）
  REVIVE: 'revive',          // { type, pid }                             pid（存活者）付能量唤醒星魂状态的搭档，每场一次
  REVEAL_HAND: 'revealHand', // { type, pid, on: boolean }                主动亮牌 / 收起（只影响搭档能不能看到这名玩家的手牌）；只在己方回合；每个己方回合开始自动收起
  DISCARD: 'discard',        // { type, pid, uid }                        选弃牌（v1.3 规则核心岗）：玩家状态 pickDiscard > 0 时（星径跃迁"抽 2 弃 1"），从手牌选 1 张弃掉；
                             //   待弃期间其它花费行动与准备一律拒绝 pickDiscard。事件：discardHand{pid, uids:[uid]} → status{pickDiscard}
  COMBO: 'combo',            // { type, pid, on: boolean }                合体技（星座 / 合体技岗 2026-11-21，只在首领星座盘解锁后）：on = 按下（付合体技代价能量）/ 取消（退回）；
                             //   两人都按下（星魂视为已按下）的那条指令当场发动。事件见 src/core/constellation.js CONST_EV（comboReady / comboFire）
  USE_ITEM: 'useItem',      // { type, pid, slot: 瓶位下标, target: Ref|null }   用星露（v1.8，src/core/data/items.js）：不耗能量、不算出牌，只在己方回合；
                             //   target 按星露类型：ally = 'p1'|'p2'（选搭档 = 投给搭档 +50%）、enemy = 敌人 id、board / both = null。事件 itemUse{pid, slot, id, target, ally} → 效果事件
  SHEATH: 'sheath',          // { type, pid, uid }                           凛专属 · 入鞘：把 1 张手牌攻击牌收入霜剑鞘（0 费、每回合 1 次、不算出牌）
  UNSHEATH: 'unsheath',      // { type, pid, target: Ref|null }              凛专属 · 拔鞘：打出霜剑鞘中的牌（每层鞘霜 −1 费，命中额外附带冻伤）
});

/**
 * @typedef {Object} Command
 * @property {string} type   CMD 之一
 * @property {'p1'|'p2'} pid 发出者（playerId）
 * @property {number} [cid]  客户端自增编号（只用于对应 reject / 回包；规则不读，不影响结果）
 * @property {string} [uid]
 * @property {Ref|null} [target]
 * @property {'p1'|'p2'} [owner]
 * @property {'guard'|'draw'|'mark'} [kind]
 * @property {boolean} [on]
 */

/**
 * apply 拒绝指令时的原因。拒绝时 state 不变、events 为空。
 * 校验顺序（selectors.canPlay / check 与 apply 同序，提示的原因 = 真拒绝的原因）：
 *   出牌 / 盖伏星：badCmd → phase → down → ready → notInHand → wrongKind → energy → target → trapFull
 *   星魂之助：badCmd → phase → notSoul → ready → used → target
 *   唤醒：    badCmd → phase → down → ready → noSoul → used → energy
 *   准备 / 取消准备 / 亮牌：badCmd → phase（重复准备、没准备却取消 = badCmd）
 */
export const REJECT = Object.freeze({
  BAD_CMD: 'badCmd',         // 格式错误 / 未知指令 / 未知玩家 / 冒名（局域网）/ 多余字段
  PHASE: 'phase',            // 不在己方回合，或战斗已结束
  READY: 'ready',            // 已准备结束回合，先取消准备（任何花费行动都要先取消准备）
  DOWN: 'down',              // 星魂状态不能出牌 / 不能唤醒别人
  NOT_IN_HAND: 'notInHand',  // 这张牌不在该玩家手里
  ENERGY: 'energy',          // 能量不足
  TARGET: 'target',          // 目标不合法（死了、类型不对、星魂不能被盖伏星 / 不能被选作"任选一名角色"）
  WRONG_KIND: 'wrongKind',   // 伏星牌要用 setTrap；非伏星牌不能 setTrap
  TRAP_FULL: 'trapFull',     // 目标的两个伏星位都满了
  USED: 'used',              // 星魂之助本回合已用 / 唤醒本场已用过
  NO_SOUL: 'noSoul',         // 搭档不在星魂状态（不能唤醒）
  NOT_SOUL: 'notSoul',       // 自己不是星魂（不能用星魂之助）
  PICK: 'pickDiscard',       // 还有牌要弃（先发 discard 选牌）；校验位置：出牌 / 盖伏星 / 唤醒在 ready 之后，准备在 phase 之后（v1.3）
  UNPLAYABLE: 'unplayable',  // 这张牌不能打出（诅咒；v1.4）；校验位置：notInHand 之后、wrongKind 之前
  TRAP_LOCKED: 'trapLocked',  // 这回合你不能盖伏星（缄之心：每场第 1 回合；第三幕首领遗物）；校验位置：盖伏星的 trapFull 之前
  EMPTY: 'empty',            // 这个瓶位是空的（v1.8 星露）；用星露校验：badCmd → phase → down → ready → pickDiscard → empty → badTarget
  BAD_TARGET: 'badTarget',    // 这瓶星露不能用在这个目标上（类型不对 / 已倒下 / 没有星位盘）
  COMBO_LOCKED: 'comboLocked', // 合体技还没解锁（不是首领星座战 / 星座数不够）；合体指令校验：badCmd → phase → comboLocked → used → down → ready → pickDiscard → badCmd（重复）→ energy
  NO_SHEATH: 'noSheath',       // 只有凛能使用霜剑鞘
  SHEATH_FULL: 'sheathFull',   // 霜剑鞘里已有牌
  SHEATH_EMPTY: 'sheathEmpty', // 霜剑鞘是空的
});

/** 拒绝原因的玩家可读文案：唯一一份，cards / hud 都从这里取，不另写。 */
export const REJECT_TEXT = Object.freeze({
  badCmd: '操作无效', phase: '现在不能行动', ready: '已准备（按 E 取消）', down: '星魂状态不能这样做',
  notInHand: '这张牌不在手里', energy: '能量不足', target: '目标无效', wrongKind: '伏星牌要盖到角色身前',
  trapFull: '伏星位已满', used: '已经用过了', noSoul: '搭档不在星魂状态', notSoul: '只有星魂能用星魂之助',
  pickDiscard: '先点一张手牌弃掉', unplayable: '这张牌不能打出', comboLocked: '合体技还没解锁', empty: '这个瓶位是空的', badTarget: '这瓶星露不能用在这里', trapLocked: '第 1 回合不能盖伏星（缄之心）',
  noSheath: '只有凛能使用霜剑鞘', sheathFull: '霜剑鞘里已有牌', sheathEmpty: '霜剑鞘是空的',
});

/* ======================================================================
 * 3. 事件流（core.apply / createBattle 的输出；视图按顺序播放）
 *    载荷一律带"之后的绝对值"（value / hp / block …），呈现状态靠它推进，视图不需要自己累加。
 *    事件是纯 JSON；Ref 规则见 §1。各指令的标准事件序列见契约文档 §7（core 必须照那个顺序发）。
 *    值没变的不发（0 费牌不发 energy、0 层衰减不发 mark）；例外：每段 damage 总发（全挡住也发），
 *    引爆后的 consume / echo 两条 mark 总是成对发（delta 可为 0，回响演出靠它）。
 * ====================================================================== */

export const EV = Object.freeze({
  // —— 流程 ——
  BATTLE_START: 'battleStart',   // { snapshot: BattleState }        洗好牌、生成敌人、定好意图、第 1 回合还没开始时的完整状态；
                                 //   applyEvent(null, battleStart) = clone(snapshot)，控制器用它初始化呈现状态
  TURN_START: 'turnStart',       // { turn }                          己方回合开始：两人（含星魂）ready / soulAidUsed / revealed 一并清零（applyEvent 照做，不另发 ready / reveal）
                                 //   随后每名存活玩家依次 blockReset / energy / status / trap* / shuffle / draw
  PHASE: 'phase',                // { phase: 'enemy'|'player' }      阶段切换（横幅、锁输入）；呈现状态 phase 随它变（真状态静止时不会停在 'enemy'）
  READY: 'ready',                // { pid, ready }
  REVEAL: 'reveal',              // { pid, on }
  VICTORY: 'victory',            // { turn }
  DEFEAT: 'defeat',              // { turn }
  // —— 牌 ——
  DRAW: 'draw',                  // { pid, cards: [{uid, id}], drawN, discardN }   一次抽多张合成一条（合批）；手牌满 10 张时停止抽
  SHUFFLE: 'shuffle',            // { pid, n, order }                 弃牌堆 n 张洗回抽牌堆（在需要它的 draw 之前）；order = 洗好后的 uid 顺序（applyEvent 用，视图不展示）
  CARD_PLAY: 'cardPlay',         // { pid, uid, id, target: Ref|null, cost, slot? }   牌离开手牌；伏星牌也先发这条（target = owner，slot = 将占的伏星位）
  CARD_MOVE: 'cardMove',         // { pid, uid, id, up?, to: 'discard'|'exhaust'|'power'|'trap', from?: Ref }   up：实例带升级等信息时才有（draw.cards / trapSet 同）
                                 //   v1.5 追加：fromHand: true = 牌直接从手牌移走（拂除状态牌 / 诅咒，to: 'exhaust'；之前没有 cardPlay）
                                 //   CORE_REV 20：能力牌打出后发 to: 'exhaust', power: true（同时登记进 powers，副本进消耗堆；不算"消耗"）；不再发 to: 'power'
                                 //   pid = 牌的主人（伏星翻开后 = 盖牌人）；from 只在从伏星位离开时给（'p1#t0'）；一张牌的结算以它结束
  DISCARD_HAND: 'discardHand',   // { pid, uids }                     回合结束弃掉整手
  ENERGY: 'energy',              // { pid, value, max }
  // —— 数值 ——
  DAMAGE: 'damage',              // { src: Ref|null, target: Ref, amount, blocked, hpLoss, hp, block, hit, hits, kind: 'attack'|'thorns'|'direct' }
                                 //   amount = 格挡前（已含易伤）；hit 从 1 起；多段攻击每段一条；hp 向下截到 0
  BLOCK: 'block',                // { target: Ref, delta, value, src: Ref|null, cause: 'card'|'trap'|'soul'|'enemy'|'passive' }
  BLOCK_RESET: 'blockReset',     // { targets: Ref[] }                格挡清零（己方回合开始逐个清玩家，敌方回合开始清敌人）
  STATUS: 'status',              // { target: Ref, key: StatusKey, delta, value, src?: Ref }   src：来源（孢爆的孢子菇、虚弱来自谁），给演出用
  DEATH: 'death',                // { target: Ref }                   敌人死亡（玩家倒下见 DOWN）；星痕一并清零（applyEvent 照做）；随后是死亡被动（孢爆 status、掠食者 status）
  // —— 星痕（刻印 / 引爆 / 回响 / 衰减）——
  MARK: 'mark',                  // { target: Ref, color: 'p1'|'p2', delta, value, by: 'p1'|'p2'|null, cause: 'card'|'echo'|'soul'|'consume'|'decay', lethal? }
                                 //   星光连线只在 cause = card / echo / soul 与 detonate 时亮；consume / decay 不亮
                                 //   lethal: true 只出现在 echo 上：这次引爆把目标打死了（随后的 death 会清零它的星痕）→ 不放回响飞行、不亮连线
  DETONATE: 'detonate',          // { by, target, color, layers, bonus }   引爆（先于它造成的 damage；随后 consume 与 echo 两条 mark）
  // —— 伏星 ——（owner = 伏星位所在的角色 / 被保护者；by = 盖牌人 = 牌的主人、付费者、边框颜色）
  TRAP_SET: 'trapSet',           // { by, owner, slot: 0|1, uid, id }
  TRAP_AGE: 'trapAge',           // { owner, slot, age }              没触发，保留到下回合
  TRAP_FLIP: 'trapFlip',         // { owner, slot, uid, id, by, cause: 'trigger'|'fallback', src?: Ref }   翻开（src = 触发它的敌人；出手后 / 敌方回合开始时类 = 伏星开火的目标敌人，菲尔 v2）；其效果紧随其后（block 等）
  TRAP_CLEAR: 'trapClear',       // { owner, slot, uid, id, by }      离开伏星位（翻开后、或持有者倒下时）；随后 cardMove{pid: by, from: 'owner#tslot'} 进弃牌堆
  // —— 敌人 ——
  INTENT: 'intent',              // { eid, intent: IntentView|null }  意图显示变化：新回合意图、改指向、数值变化（力量 / 虚弱 / 倒地 ×0.7）、出手完置空
  ENEMY_ACT: 'enemyAct',         // { eid, move, label, kind }        开始出手（前摇；kind 同 IntentView.kind，决定前冲还是施放）；呈现状态 acting = eid
  TARGET_REVEAL: 'targetReveal', // { eid, target: 'p1'|'p2' }        "凝视：？"揭晓；applyEvent 把该敌人 intent.target 改成被打者（cands 保留）
  INTENT_BROKEN: 'intentBroken', // { eid, from, to }                 蓄力被打断（原型的普通怪没有，留口）
  ENEMY_ACT_END: 'enemyActEnd',  // { eid }                           呈现状态 acting = null
  // —— 倒下与星魂 ——
  DOWN: 'down',                  // { pid }                           倒下进入星魂（hp 0、block 0、energy 0：当回合坐着不动）；随后其身前伏星 trapClear、各敌人 intent 变化
  SOUL_AID: 'soulAid',           // { pid, kind, target: Ref, amount }   随后是效果事件（block / draw / mark）
  REVIVE: 'revive',              // { pid, by, hp, cost }             pid = 被唤醒者；之前是付费者的 energy，之后是 intent 变化（撤掉 ×0.7）
});
/* 契约外、只在精英 / 首领出现的事件（原型界面不开放精英 / 首领）：定义在 core 的 EV_EXTRA（src/core/engine.js），applyEvent 已处理：
 *   spawn{ enemy }（战斗中生成敌人，下标 = enemy.idx）、enemyPhase{ eid, phase, hp, maxHp, block }（首领转阶段）。
 *   以后界面开放精英 / 首领时，视图直接引用 core 的 EV_EXTRA，并补上 stage 的编队、hud 的血条重建。（整合 2026-11-20） */

/**
 * 状态键（STATUS 事件与 selectors.statusList 用；显示名与说明在 core 的 KEYWORDS）。
 * 键名 = 状态里的字段名：applyEvent 对 STATUS 直接做 unit[key] = value。
 * 玩家：'str' 力量 | 'weak' 虚弱（本回合）| 'weakNext' 虚弱（下回合生效）| 'vuln' 易伤 | 'clog' 下回合少抽
 * 敌人：'str' | 'weak' | 'vuln' | 'plating' 晶簇（晶背甲兽）| 'lock' 锁定（value = 'p1'|'p2'|null，草原掠食者）
 * @typedef {string} StatusKey
 */

/**
 * @typedef {Object} BattleEvent
 * @property {string} type  EV 之一；其余字段见 EV 各行注释
 */

/**
 * 敌人意图的显示形态（存在 EnemyState.intent，由 core 维护；selectors.intentOf 与 INTENT 事件共用）。数值全部是最终值，视图不再算。
 * core 在每条指令结算完、每个敌人出手后、倒下 / 唤醒后比对所有存活敌人的 IntentView，有变化就补发 INTENT。
 * @typedef {Object} IntentView
 * @property {string} move                         招式 id
 * @property {string} label                        招式名（"放电"）
 * @property {'attack'|'defend'|'buff'|'debuff'|'special'|'none'} kind   主类（决定图标）
 * @property {number} [dmg]                        每段伤害（已计力量 / 虚弱 / 倒地 ×0.7；不含目标易伤）
 * @property {number} [hits]                       段数
 * @property {'p1'|'p2'|'both'|'?'|null} target
 *   点名谁 / 'both' 横扫（打所有存活者，一人星魂时只画存活者）/ '?' 凝视：？（只在两人都活着时出现，只剩一人时直接显示为他）/ 无。
 *   '?' 揭晓后（TARGET_REVEAL）改成被打者，cands 保留，stage 据此画"收成实线"。
 * @property {Array<'p1'|'p2'>} [cands]            '?' 的候选
 * @property {boolean} [charged]                   ✦ 蓄力重击（不做弹反；只表示提前一回合预告、可被伏星响应的重击）
 * @property {number} [block]                      格挡类意图的数值
 * @property {string[]} [extra]                    附带效果的状态键（'weakNext' 'clog' 'lock' 'str' 'plating' …）
 */

/* ======================================================================
 * 4. 规则状态（core 拥有；纯 JSON；视图只读文档列出的"显示字段"，算出来的东西走 selectors）
 *    显示字段 = applyEvent 会随事件正确推进的字段（契约 §4）；其余是规则内部数据，视图不要读。
 * ====================================================================== */

/**
 * @typedef {Object} BattleState
 * @property {1} v                  格式版本
 * @property {number} seed
 * @property {{s: number}} rng      mulberry32 的内部状态（只由 core 推进；模拟多场共用时是同一个对象，core 直接引用不复制）
 * @property {Object} rules         本场生效的规则参数（RULES + config.rules 覆盖后的完整副本）
 * @property {Object} [cardDefs]    【仅模拟】config.cardDefs 的副本（影响结算的 config 都进 state，load 后能接着跑）
 * @property {string} enc           遭遇 id；@property {'normal'|'elite'|'boss'} tier
 * @property {number} turn          第几回合（1 起）【显示】
 * @property {'player'|'enemy'|'won'|'lost'} phase   【显示】真状态静止时不会停在 'enemy'（敌方回合在 apply 内一次算完）；呈现状态里随 PHASE 事件变
 * @property {string|null} acting   【显示】正在出手的敌人 id（真状态静止时恒为 null；呈现状态随 enemyAct / enemyActEnd 变）
 * @property {number} nextUid
 * @property {{p1: PlayerState, p2: PlayerState}} players
 * @property {EnemyState[]} enemies 按生成顺序；死亡的保留（alive = false，槽位不重排）
 * @property {{revived: boolean}} flags   唤醒每场一次（两人合计）
 * @property {Object} stats         与 tools/sim 的 ctx.stats 同字段（模拟读它）
 */

/**
 * @typedef {Object} PlayerState     （除注明外都是显示字段）
 * @property {'p1'|'p2'} id
 * @property {string} name
 * @property {number} hp
 * @property {number} maxHp
 * @property {number} block
 * @property {number} energy
 * @property {number} maxEnergy
 * @property {CardInst[]} hand      顺序 = 抽到的顺序（扇形从左到右）
 * @property {CardInst[]} draw      顺序 = 抽牌顺序（末尾先抽）；视图不得展示顺序（牌堆查看走 selectors.pile）
 * @property {CardInst[]} discard
 * @property {CardInst[]} exhaust
 * @property {CardInst[]} powers    已打出的能力牌
 * @property {Array<TrapState|null>} traps   身前两个伏星位（下标 = slot）
 * @property {boolean} down         星魂状态（星魂没有手牌：倒下只发生在敌方回合，那时手牌已弃；星魂不抽牌）
 * @property {boolean} ready        已准备结束回合
 * @property {boolean} revealed     已亮牌（每个己方回合开始自动收起）
 * @property {boolean} soulAidUsed  本回合星魂之助已用
 * @property {number} str           状态字段（与 StatusKey 同名）：str / weak / weakNext / vuln / clog；显示一律走 selectors.statusList
 */

/** @typedef {{uid: string, id: string, up?: number}} CardInst  卡牌实例；定义按 id 查 core 的 CARDS。up 等实例信息随牌走（事件载荷里也带）*/
/** @typedef {{uid: string, id: string, by: 'p1'|'p2', age: number, up?: number}} TrapState  盖着的伏星；by = 盖牌人（牌的主人、边框颜色）；对两人都是明牌；
 *  age = 已经过的敌方回合数（显示字段，剩余回合走 selectors.trapView） */

/**
 * @typedef {Object} EnemyState
 * @property {string} id            'e1'…
 * @property {string} key           敌人种类（'jelly' 'spore' 'crystal' 'stalker' 'drone' …）
 * @property {string} name
 * @property {number} hp
 * @property {number} maxHp
 * @property {number} block
 * @property {boolean} alive
 * @property {boolean} [part]       部件（不计胜负）
 * @property {{p1: number, p2: number}} marks   星痕层数（颜色 = 刻印者）
 * @property {IntentView|null} intent           当前意图的显示形态（core 维护；出手完置 null，回合末重定）
 * @property {number} str           状态字段（与 StatusKey 同名）：str / weak / vuln / plating / lock；显示走 statusList
 * 其余字段（step / intentId / tgt / lastTgt / chargeDmg …）是规则内部数据，视图不要读。
 */

/**
 * 卡牌定义（core 的 CARDS 表；效果字段与 tools/sim/cards.mjs 同名，同一个解释器结算，文案也从这些字段生成）。
 * @typedef {Object} CardDef
 * @property {string} id
 * @property {string} name
 * @property {'attack'|'skill'|'power'|'trap'} type          trap = 伏星
 * @property {'common'|'uncommon'|'rare'} rarity             唯一品级定义在 src/core/rarity.js；颜色只在 tokens.css
 * @property {boolean} [starter]                             起始牌（品级仍是 common，不另起档位）
 * @property {boolean} [duo]                                 双人卡标记
 * @property {number} cost
 * @property {'enemy'|'allEnemies'|'player'|'self'|'none'} target   player = 任选一名存活角色（含自己）
 * @property {string} art                                    代码纹章 key（cards 模块据此画占位卡图）
 * @property {'slash'|'shot'|'cast'} [fx]                    演出类型（stage 前冲还是施放、fx 斩击还是弹道；缺省：攻击 = slash，其余 = cast）
 * @property {string[]} kw                                   关键词 id（说明浮窗）
 * @property {{when: 'attacked', block?: number, fallback?: number}} [trap]
 *   伏星条件与效果。原型只实现 when = 'attacked'；讨论稿的其余条件词预留：'charged'（被 ✦ 点名）| 'debuffed' | 'enemyDeath' | 'allyAttack' | 'turnStart'。
 *   fallback = 兜底效果的明确数值（护星 = 3），不在代码里按百分比现算。
 * 效果字段：dmg hits aoe block blockAny blockAlly blockAllyHi draw vuln weak str linkAtk mark det power exhaust
 */

/* ======================================================================
 * 5. core 对外接口（src/core/index.js；视图只许用 selectors 与只读数据，apply 只有控制器调用）
 * ====================================================================== */

/**
 * @typedef {Object} BattleConfig
 * @property {number} seed
 * @property {string} enc                         遭遇 id（第一幕普通：'E1'…'E3'、'H1'…'H4'）
 * @property {{p1: Array<string|{id: string, up?: number}>, p2: Array<string|{id: string, up?: number}>}} decks 卡牌 id 列表（项也可以是 {id, up}：带实例信息）
 * @property {{p1?: string, p2?: string}} [names]
 * @property {{p1?: number, p2?: number}} [hp]    开场生命（模拟的整幕串联、测试用）
 * @property {Object} [rules]                     覆盖 RULES（例：{ noCoop: true } 不配合对照组）
 * @property {{s: number}} [rng]                  【仅模拟】共享的随机流状态对象（多场战斗连续消耗同一条流）：core 直接引用为 state.rng、不复制；
 *                                                模拟里的 r()、整幕选遭遇、伊瑟星座近似都用 simapi.rngNext 推进同一个对象
 * @property {Object} [cardDefs]                  【仅模拟】额外卡定义（如"护星按任选一人 8 格挡"的近似版），id 不得与 CARDS 重名；整份存进 state
 */

/**
 * @typedef {Object} CoreAPI
 * @property {(config: BattleConfig) => {state: BattleState, events: BattleEvent[]}} createBattle   events 以 battleStart{snapshot} 开头
 * @property {(state: BattleState, cmd: Command) => {ok: boolean, reason?: string, events: BattleEvent[]}} apply   原地修改；先校验后修改，拒绝时不动 state
 * @property {(shown: BattleState|null, ev: BattleEvent) => BattleState} applyEvent   呈现状态推进：只按载荷赋值，不跑规则、不碰 rng；
 *   必须让全部显示字段正确推进（契约 §4；core 自测 ③ 覆盖）。battleStart 时 shown 可为 null
 * @property {(state: BattleState) => BattleState} clone
 * @property {(state: BattleState) => string} serialize
 * @property {(json: string) => BattleState} load
 * @property {(state: BattleState) => string} checksum   FNV-1a(serialize)；联机对账、回放测试
 * @property {Selectors} selectors
 * 另导出只读数据：RULES CARDS ENEMIES ENCOUNTERS RARITY CARD_TYPES KEYWORDS STARTER_DECK
 * 【仅模拟】src/core/simapi.js：incoming / intentHit / intentTotal / perHitOf / detExtra … 与 rngNext(rng)（推进 {s}、返回 [0,1)，与 mulberry32 逐位一致）；视图不得 import。
 */

/**
 * 只读查询（src/core/selectors.js）：纯函数，不改 state、不推进 rng。界面要"预览规则结果"一律调这里（UI设计/坑.md #44）。
 * 显示类（只读显示字段，任何时候都能对呈现状态 vm.state 调）：canPlay cardTargets cardView intentOf statusList incoming soulOptions canRevive pile keyword passives trapView
 * 结算类（读规则内部数据，只在空闲时调，此时呈现状态 = 真状态）：check preview
 * @typedef {Object} Selectors
 * @property {(s, pid, uid) => {ok: boolean, reason?: string}} canPlay            不看目标：阶段 / 星魂 / 准备 / 能量（顺序同 REJECT 的校验顺序）
 * @property {(s, pid, uid) => {kind: string, refs: Ref[], slots?: Object<Ref, number>}} cardTargets
 *   可选目标（kind 同 CardDef.target；伏星为 'trapOwner'，refs 只含存活且有空位的角色，slots = {owner: 将占的伏星位}，界面不另算"第一个空位"）
 * @property {(s, cmd) => {ok: boolean, reason?: string}} check                    完整校验（= apply 的校验部分）；界面要"为什么不行"时拼好指令调它
 * @property {(s, cmd) => Object<Ref, {dmg: number, blocked: number, hpLoss: number, lethal: boolean, blockGain: number, det: number, markGain: number, parts?: Array<{k: string, label: string, v: number, n: number}>, calc?: string, overkill?: number, blockParts?: Array<{label: string, v: number}>, blockCalc?: string}>} preview
 *   clone + apply 实现，保证预览 = 结算；det = 引爆了几层（没引爆为 0），markGain = 这张牌刻下的层数（cause card）
 * @property {(s, pid, uidOrId) => {id, name, type, rarity, starter, duo, cost, text, kw, art, fx}} cardView   text 是带 <b> 的富文本，数字已按当前力量 / 虚弱现算（被修正的数加 class up/down）
 * @property {(s, eid) => IntentView|null} intentOf                               = 该敌人的 intent 字段
 * @property {(s, ref) => Array<{key: StatusKey, value: number|string, label: string, kind: 'buff'|'debuff'}>} statusList
 * @property {(s, pid) => number} incoming                                       本回合预计受到的伤害（按 IntentView 现算，格挡前、含自身易伤；'?' 两边都算）
 * @property {(s, pid) => {sure: number, maybe: number}} trapGuard                 伏星在即将到来的敌方回合会给该角色的格挡：sure = 按当前意图必定翻开的，maybe = 只有"？"点到才翻开的（HUD"将受 N"把 sure 算进格挡、maybe 单独标出）
 * @property {(s, pid) => Array<{kind: string, label: string, amount: number, needTarget: boolean}>} soulOptions
 * @property {(s, pid) => {ok: boolean, reason?: string, cost: number}} canRevive
 * @property {(s, pid, which: 'draw'|'discard'|'exhaust'|'power') => Array<{id: string, up: boolean, uid: string}>} pile   牌堆查看用的实例摘要（抽牌堆按 id 排序，不暴露顺序）；up 留给卡面显示强化，不能只传 id；CORE_REV 20 起打出过的能力牌也在消耗堆里
 * @property {(s, pid) => Array<{id, name, n, up, stack, vals, text, src}>} powerList   已生效的能力（脚下能力小标 + 悬停）：同名合成一项，n = 张数（层数），text = 合计后的效果富文本，stack false = 含"不可叠加"开关项（CORE_REV 20）
 * @property {(id: string) => {name: string, text: string}} keyword               缺词时返回通用词并 console.warn，绝不把键名给玩家（UI设计/坑.md #43）
 * @property {(s, ref) => Array<{key: string, name: string, text: string}>} passives   敌人的被动（常驻显示）；玩家 / 未知 ref → []
 * @property {(s, ref: string) => ({id, by, age, left: number, when: string, dawn?: string, dawnShort?: string, both?: boolean, fired?: boolean}|null)} trapView   伏星位 'p1#t0' 的显示信息；left = 还能被触发的敌方回合数（之后兜底翻开；带开局兑现的 = 下个己方回合开局兑现）；when = 触发条件（'enemyTurn' 必定在这个敌方回合翻开）；dawn / dawnShort = 开局兑现的收益（全文 / 短文），both = 兼得，fired = 兼得已触发、只等开局
 */

/* ======================================================================
 * 6. 视图层约定（stage / cards / hud / fx 四个模块统一）
 * ====================================================================== */

/**
 * 每个模块的 index.js 导出一个工厂：createStage() / createCards() / createHud() / createFx() → ViewModule。
 * 状态放在工厂闭包里（每次 create 一份），不放模块级单例（UI设计/坑.md #37）。
 * 样式固定放 src/battle/<模块>/<模块>.css，由整合入口统一 import；模块的 JS 里不 import CSS（纯 node 桩要能直接 import index.js）。
 * 控制器固定按 stage → hud → cards → fx（→ audio）的顺序调用 mount / play / update（stage 先算好站位，别人用 figOf 取）。
 * audio 视图排最后：只按事件出声、不返回节拍、不写 DOM、不实现 idle（控制器按 idle() 找 fx，不能混淆）。
 * 屏幕上停留的样子 = f(vm)：凡是演出结束后还留在屏幕上的（血量、意图、凝视线粗细、出手白框、伏星立牌、星魂姿态……）都由 update 按 vm 画；
 * play 只放会自己消失的东西，改过的元素在节拍结束前恢复原样或交还给 update。
 * @typedef {Object} ViewModule
 * @property {(ctx: Ctx) => void} mount            建自己的层（见 LAYERS）与 DOM、注册自己提供的服务；只调用一次
 * @property {(vm: VM) => void} update             幂等；只写变化了的值（缓存上次写入）；不放演出。vm.local 变了要整体重排
 * @property {(ev: BattleEvent, vm: VM) => (Promise<void>|void)} play
 *   只放演出、不写数值（数值由紧随其后的 update 写）。同步部分先于本事件的 update 执行，可以先抓住即将被 update 移除的元素
 *   （例：cardPlay 时把手里那张牌接管过来飞走）。返回"节拍"Promise：下一事件要等的部分；尾巴（浮字飘散）可以继续跑。
 *   vm.speed === 0 时不放任何演出、直接返回。播放期间不要读 vm.state 里会被后续事件改变的数值，只用事件载荷。
 * @property {() => void} destroy                  撤掉自己的 DOM、监听、动画、循环
 * @property {{writes: number}} stats              DOM 写入计数（静止 2 秒应不增长）
 */

/**
 * 视图模型（控制器每次 update 前组装；视图只读）。
 * @typedef {Object} VM
 * @property {BattleState} state                   呈现状态：随事件推进；队列播完后 = 真状态的副本
 * @property {'p1'|'p2'} local                      当前操作的角色（热座 = 当前切换到的；联机 = 本机玩家）
 * @property {'p1'|'p2'} partner
 * @property {'hotseat'|'lan'} mode
 * @property {Object} scene                         layout.scene(PLAN, local === 'p1' ? '1P' : '2P') 的结果；站位只从这里取
 * @property {{p1: Prep|null, p2: Prep|null}} prep  "预备中"：各角色当前选中的牌与目标。**选中状态的唯一来源**：cards 发 SELECT / AIM，
 *                                                  控制器写这里，cards 的 update 按 prep[local] 画选中、按 prep[partner] 画头顶迷你牌；
 *                                                  那张牌离开手牌、该角色准备或倒下时控制器清掉
 * @property {Aim|null} aim                         本机正在瞄准（选中了牌、指着某个目标；或星魂之助·星印选敌 kind = 'soulMark'）；busy 时 preview 为 null
 * @property {Ref|null} hover                       指针下的单位或伏星位
 * @property {{pid: string, uid: string|null, cid: number}|null} pending   已 dispatch、还没等到结果的指令（热座里几乎瞬时；局域网要等主机回包）
 * @property {Array<{pid: string, uid: string|null, cid: number}>} queued  演出期间排队、还没发出的指令（先进先出；对应的牌照样压暗）
 * @property {boolean} busy                         事件队列在播（此时规则指令按顺序排队，播完逐条发；切换 / 重开延后到播完）
 * @property {number} speed                         演出速度倍率：时长 = 基准 / speed；0 = 跳过全部演出（测试）
 * @property {number} rev                           每次 update 前 +1
 */
/** @typedef {{uid: string, id: string, target: Ref|null}} Prep */
/** @typedef {{pid: string, uid: string|null, id: string|null, target: Ref|null, legal: Ref[], preview: Object|null, kind?: string, slots?: Object}} Aim
 *  出牌瞄准：kind = cardTargets 的 kind（伏星带 slots）；星魂之助·星印选敌：kind = 'soulMark'，uid / id = null，legal = 存活敌人 */

/**
 * mount 时拿到的上下文。
 * @typedef {Object} Ctx
 * @property {{stage: HTMLElement, world: HTMLElement, ui: HTMLElement}} dom   world：战场（屏幕震动只作用于它）；ui：界面（不震）
 * @property {(cmd: Command) => void} dispatch      发规则指令（控制器缓冲、交给 core 校验与结算、播放事件；拒绝时广播 UI.DENY）
 * @property {(type: string, payload?: any) => void} emit   发 UI 消息（UI 表）
 * @property {(type: string, fn: Function) => Function} on  订阅 UI 消息，返回取消函数
 * @property {Selectors} rules                      core 的只读查询
 * @property {Object} data                          core 的只读数据（CARDS / KEYWORDS / RARITY / CARD_TYPES）
 * @property {Services} services                    跨模块同步服务（提供方在 mount 时挂上；调用前判空）
 * @property {() => VM} vm                          取当前 vm（回调里用，不要缓存旧 vm）
 * @property {(where: string, err: any) => void} report   运行错误上报（控制台 + window.__errors，去重、封顶 100 条）；模块 catch 之后先 report 再降级，不静默吞
 * @property {{dur: {xs, s, m, l, banner: number}, ease: {in, out, pop: string}, fx: Object}} tokens
 *   控制器在 mount 前读一次的动效令牌（src/battle/shared.js readTokens：时长统一换算成毫秒，ms / s 都认）；模块只取值、不自己读
 */

/**
 * @typedef {Object} Services
 * @property {(ref: Ref) => Object|null} figOf     【stage】单位的静止站位（layout.fig 结果：脚底 / 框 / 胸口 / 头顶 / hpW / s）；敌人排在哪个槽由 stage 的编队决定，
 *                                                 hud 的血条、cards 的预备中牌都按它摆。stage 必须先于其他模块 update（local 切换后站位会变）。
 *                                                 死亡的敌人仍返回原槽位；伏星位与未知 ref 返回 null（调用方判空）
 * @property {(ref: Ref, part: 'foot'|'chest'|'head', out?: {x, y}) => ({x: number, y: number}|null)} anchor   【stage】当前锚点（含前冲、星魂漂浮的位移），设计坐标；
 *                                                 ref 也可以是伏星位（'p1#t0'，part 忽略，返回立牌中心）；未知 ref 返回 null（fx / cards 判空跳过）；
 *                                                 给了 out 就写进 out 并返回它（指针热路径零分配）
 * @property {(x: number, y: number) => Ref|null} hitTest      【stage】设计坐标命中的单位或伏星位（'p1#t0'）；拖放用，只算缓存的矩形，不读布局
 * @property {(clientX: number, clientY: number) => {x: number, y: number}} toDesign   【控制器】屏幕坐标 → 设计坐标（舞台缩放 / 留黑都算进去）
 * @property {{show: (rect: {x,y,w,h}, keys: string[], opts?: Object) => void, hide: () => void}} tip   【hud】关键词说明浮窗（rect 用设计坐标）
 * @property {(key: string, opts?: {size?: number}) => Element} icon   【hud】状态键（StatusKey）与意图主类（IntentView.kind）的图标：唯一一套，
 *                                                 hud 的状态行、stage 的意图牌都用它（返回新的 SVG 元素，调用方缓存，不在热路径里反复建）
 * @property {{push: (el: HTMLElement, onClose: Function) => void, pop: (el?: HTMLElement) => void}} layers   【控制器】弹层栈：Esc 只关栈顶
 * @property {(id: string, opts?: CardRenderOpts) => HTMLElement} renderCard   【cards】卡牌 DOM 工厂（牌堆查看、亮牌条、详情、伏星悬停共用一个组件；
 *                                                 根元素 data-ts="cardView"，只有手牌外层才是 data-ts="card"）
 * @property {() => void} endTurn                   【控制器】结束回合 / 取消准备（E 键与 hud 按钮共用一份：准备后搭档没准备就自动切过去）
 */

/**
 * @typedef {Object} CardRenderOpts
 * @property {'hand'|'mini'|'prep'|'detail'} [size]   hand 168×236 / mini 46×64 / prep 66×92 / detail 1.8×
 * @property {'p1'|'p2'} [pid]                         归属（预备中、亮牌描边用识别色）
 * @property {CardInst} [inst]                         有实例时显示升级等实例信息
 * @property {boolean} [dim]
 */

/**
 * UI 消息（不是规则事件，不进联机；只在本机的模块之间流动）。生产者 → 消费者。
 * 视图之间只通过这些消息和 Services 交流，不互相 import 实现（renderCard 走服务）。
 */
export const UI = Object.freeze({
  HOVER: 'hover',          // stage → 控制器 / cards：{ ref: Ref|null }       指向单位或伏星位（伏星位时 cards 在立牌上方显示那张牌：明牌）
  PICK: 'pick',            // stage → cards / hud：{ ref, button: 0|2 }    点了单位或伏星位（cards 只在有选中牌时处理；hud 只在"星魂之助·刻印"选敌时处理）
  SELECT: 'select',        // cards → 控制器：{ pid, uid: string|null }      选中 / 取消（= 该角色的"预备中"，写进 vm.prep）
  AIM: 'aim',              // cards → 控制器：{ pid, uid, target: Ref|null } 瞄准目标变化（控制器空闲时调 selectors.preview 写进 vm.aim）
  DENY: 'deny',            // 控制器 / cards → cards / hud：{ cmd: Command|null, pid, uid?, reason }
                           //   控制器：指令被 core 拒绝；cards：点了打不出的牌，按 canPlay 的原因自己发（不 dispatch）。卡牌抖动 + 原因字；reason = energy 时能量球闪
  SWITCH: 'switch',        // hud / 键盘 → 控制器：{ pid }                   热座切换当前操作角色（busy 时延后到播完；联机时无效）
  SOUL_AIM: 'soulAim',     // hud → 控制器：{ pid, on: boolean }              星魂之助·星印进入 / 退出选敌：控制器写 vm.aim = {kind:'soulMark', legal: 存活敌人}，
                           //   之后 HOVER 指着合法敌人时更新 aim.target（stage 照常画可选框与聚焦圈；hud 只发指令，不私存选敌状态）
  RESTART: 'restart',      // hud → 控制器：{ next: boolean, enc?: string }   换种子重开（同遭遇、下一个种子）/ 下一场（开放列表里的下一个遭遇）/ enc = 切换到指定遭遇；
                           //   busy 时延后到播完；开新一场时控制器用进入序号作废未完成的演出链（UI设计/坑.md #40、#67）
  HOTKEY: 'hotkey',        // 控制器 → 各模块：{ key: 'cancel' }              Esc / 右键在弹层栈为空时的"取消选择"（Tab 切换、E 结束回合由控制器自己处理）
});

/* ======================================================================
 * 7. DOM 层级（每个模块在 mount 里自己创建自己的层；z-index 只用 tokens.css 的变量）
 *    #ts-stage（1600×900，控制器负责等比缩放）
 *      ├ #ts-world  isolation:isolate；屏幕震动只改它的 transform（fx 独占），别的模块不得给它设 transform
 *      └ #ts-ui     isolation:isolate；永远不震
 * ====================================================================== */

export const LAYERS = Object.freeze([
  { cls: 'ts-l0',     in: 'world', owner: 'stage', z: '--z-l0',     what: '背景（纯色 / 代码虫洞渐变，静态）' },
  { cls: 'ts-l2',     in: 'world', owner: 'stage', z: '--z-l2',     what: '战斗平台（灰盒）' },
  { cls: 'ts-l3',     in: 'world', owner: 'stage', z: '--z-l3',     what: 'Actor 灰盒（玩家 / 敌人）' },
  { cls: 'ts-l4',     in: 'world', owner: 'stage', z: '--z-l4',     what: '凝视线 / ？分叉 / 横扫 / 星光连线 / 伏星立牌 / 星痕层数 / 聚焦圈' },
  { cls: 'ts-l5',     in: 'world', owner: 'stage', z: '--z-l5',     what: '前景（原型留空）' },
  { cls: 'ts-fx',     in: 'world', owner: 'fx',    z: '--z-fx',     what: '战场特效（斩击、命中、星芒飞行、伏星翻开、跳字）pointer-events:none' },
  { cls: 'ts-unit',   in: 'world', owner: 'hud',   z: '--z-unit',   what: '单位身上的血条 / 格挡 / 状态行 / 唤醒按钮' },
  { cls: 'ts-intent', in: 'world', owner: 'stage', z: '--z-intent', what: '敌人意图牌（头顶）' },
  { cls: 'ts-hud',    in: 'ui',    owner: 'hud',   z: '--z-hud',    what: '顶栏、能量、牌堆、结束回合、搭档面板、亮牌条、切换页签、星魂之助（与手牌区重叠：手牌层容器必须 pointer-events:none）' },
  { cls: 'ts-cards',  in: 'ui',    owner: 'cards', z: '--z-cards',  what: '手牌扇形、预备中迷你牌与虚线、瞄准箭头、放大牌、拖拽中的牌、伏星悬停卡面；容器 pointer-events:none，只有牌本身接收指针' },
  // 原来的 ts-fxui（界面层特效）已删（修复第 1 轮）：能量球闪、牌堆计数跳这类界面闪光由 hud 在 ts-hud 层自己用 WAAPI 做
  { cls: 'ts-over',   in: 'ui',    owner: 'hud',   z: '--z-over',   what: '横幅、牌堆查看、关键词浮窗' },
  { cls: 'ts-detail', in: 'ui',    owner: 'cards', z: '--z-detail', what: '卡牌详情（右键）' },
]);

/* ======================================================================
 * 8. 指令通道（联机预留，只做局域网；原型由控制器实现 LocalChannel，局域网版以后实现 LanChannel，视图与 core 都不用改）
 * ====================================================================== */

/**
 * 主机权威 + 指令转发：客户端只发指令、不本地预执行；主机按收到顺序 apply、编号广播；各端按 seq 顺序用同一份 core 重算，checksum 对账。
 * 传输：局域网 WebSocket（Vite 开发服务器的自定义 ws 事件，或手写极简中继；都不引新依赖）。不做公网、匹配、延迟补偿、反作弊。
 * 线上报文：
 *   { k: 'hello', v: 1, ver, config }        ver = core 版本 / 数据表哈希，两端不一致拒绝开局；config = BattleConfig（seed、enc、decks）
 *   { k: 'cmd', cmd }                        客户端 → 主机（cmd.pid 必须是该连接绑定的玩家，否则 reject badCmd）
 *   { k: 'cmd', seq, cmd, sum }              主机 → 各端：已接受的指令；sum = 主机 apply 后的 checksum
 *   { k: 'reject', cid, reason }             主机 → 发起方
 *   { k: 'sync', seq, state }                主机 → 客户端：checksum 不一致或重连时下发 serialize(state)，客户端 load 后接着走
 *   { k: 'presence', pid, prep }             "预备中"（10 Hz 限频，不进规则、不进日志）
 * 两端都持有完整状态（含搭档手牌与抽牌顺序）："搭档手牌只看张数"只在视图层做；合作局域网不防作弊。
 * @typedef {Object} Channel
 * @property {(cmd: Command) => void} send
 * @property {(fn: (seq: number, cmd: Command, events: BattleEvent[]) => void) => void} onCommit   本端 apply 后回调（events 来自本端重算）
 * @property {(fn: (cmd: Command|null, reason: string, cid?: number) => void) => void} onReject
 * @property {(fn: (seq: number, state: BattleState) => void) => void} onSync                    整份覆盖：控制器清队列、shown = clone(state)、全部 update
 * @property {(p: {pid: string, prep: Prep|null}) => void} sendPresence
 * @property {(fn: (p: {pid: string, prep: Prep|null}) => void) => void} onPresence
 */

/* ======================================================================
 * 9. 测试约定（控制器挂到 window；子 agent 只写场景，不启动浏览器）
 * ====================================================================== */

/**
 * window.__ready = true（首个 update 完成后）；window.__errors：运行错误。
 * window.__ts = {（实现：src/battle/controller.js testApi()；返回值都是副本）
 *   state()  真状态副本 | shown() 呈现状态 | vm() | log() 已接受的指令序列 | events() 本场全部事件 | config() 本场 {seed, enc, decks}
 *   dispatch(cmd) → {ok, reason}（busy 时缓冲：{ok: null, buffered: true}）| emit(type, payload) 发 UI 消息（模拟 SELECT / AIM / PICK）
 *   switchTo(pid) | speed(x)（时长 = 基准 / x；0 = 跳过演出）| idle() → Promise（队列播完、无延后输入、fx 尾巴播完）
 *   writes() → 四个模块 stats.writes 之和 | restart({seed, enc}) → Promise（新一场开局演出播完）
 *   checksum() 真状态校验和 | version() core 版本串 | replayCheck() → {ok, replay, live, cmds}（按 config + log 重算比对）
 * }
 * URL 参数：?enc=E1（只开放 E1–E3、H1–H4）&seed=1（缺省随机，开局后写回地址栏）&speed=0 &deck=S0（只有起始牌组 S0）&fx=0（关特效）
 */

/** 稳定的测试选择器：data-ts 写在根元素上，类名可以随便改，这些不许改。 */
export const TEST_ATTR = Object.freeze({
  card: '[data-ts="card"][data-uid][data-pid]',      // 手牌（cards；只有手牌外层用 card）；不可打出加 data-off="energy|ready|…"，等回包加 data-pending
  cardView: '[data-ts="cardView"][data-id]',         // renderCard 产出的卡面（牌堆查看、亮牌条、详情、伏星悬停）
  prep: '[data-ts="prep"][data-pid]',                // 预备中迷你牌（cards）
  actor: '[data-ts="actor"][data-ref]',              // 单位（stage）；星魂加 data-down
  trap: '[data-ts="trap"][data-ref]',                // 伏星位 'p1#t0'（stage）；有牌时 data-card="id" data-by="p2"
  intent: '[data-ts="intent"][data-ref]',            // 意图牌（stage）；data-target = p1|p2|both|?
  gaze: '[data-ts="gaze"][data-ref]',                // 凝视线 / 分叉 / 横扫（stage）；data-target 同上
  marks: '[data-ts="marks"][data-ref]',              // 星痕层数（stage）；data-p1 / data-p2 = 层数
  hp: '[data-ts="hp"][data-ref]',                    // 血条（hud）
  energy: '[data-ts="energy"]',                      // 能量球（hud）
  endTurn: '[data-ts="endTurn"]',                    // 结束回合 / 取消准备（hud）
  switchTab: '[data-ts="switch"][data-pid]',         // 热座切换页签（hud）
  pile: '[data-ts="pile"][data-pile]',               // draw / discard / exhaust（hud）
  reveal: '[data-ts="reveal"]',                      // 亮牌按钮（hud）
  revealStrip: '[data-ts="revealStrip"][data-pid]',  // 搭档亮出的手牌条（hud）
  partner: '[data-ts="partner"]',                    // 搭档面板（hud）
  soulOpt: '[data-ts="soulOpt"][data-kind]',         // 星魂之助（hud）
  revive: '[data-ts="revive"]',                      // 唤醒按钮（hud）
  banner: '[data-ts="banner"]',                      // 回合横幅（hud；胜负不用横幅，见 result）
  result: '[data-ts="result"][data-outcome]',        // 胜负结算面板（hud）：data-outcome = won|lost；按钮 [data-ts="again"] [data-ts="next"] [data-ts="enc"][data-enc]
});
