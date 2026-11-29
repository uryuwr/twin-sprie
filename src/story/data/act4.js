/* 终幕 · 织星者核心（设计：design/终幕_v1.md §1、§3、§4）。史诗厚重 → 真相 → 回家还是留下。
 * 结局投票（END）：两人各投 回家 / 留下 → 归途（都回家）/ 双股（都留下）/ 约定（一人一个，{stay} 留下、{go} 回去）。三种都算通关。
 * 终幕的守关首领与最终首领 id 还没进 core：守关按名字认（gate.guardKey：loomGuard / tide / shuttle），最终首领用 default 分支。 */
import { L, K, N, NK, P, B, W, CUT, SET, T, END } from '../script.js';

const land = {
  title: '星径终点', where: '织星者核心 · 星径终点', set: 'void4',
  steps: [
    T('终幕 · 织星者核心', '所有门的源头'),
    CUT('a4_event_pathEnd', '星径把两人送进一片寂静的星界。一圈圈白瓷巨环，悬在没有昼夜的地方。', { set: 'void4', k: 1 }),
    K('chubi', '星盘……在发热。它认得这里。'),
    L('chubi', '还有——这里有一封信。写信的人，留了"维迦"这个名字。'),
    K('vegaRec', '"给后来的人：织机需要两股线。我只有一股。如果你们是两个人，请往里走。"'),
    P({
      'lutia+gunner': [L('gunner', '"如果你们是两个人"……她早就知道？', 'surprised'), L('lutia', '她在等我们。', 'resolute')],
      'lutia+nova': [L('nova', '织机。所有星径都是从这里织出去的。', 'serious'), L('lutia', '那回家的路，也在这里。', 'resolute')],
      'gunner+nova': [L('gunner', '两股线……说的是我们吗？', 'calm'), L('nova', '大概是。……往里走吧。', 'smile')],
      'gunner+rin': [L('gunner', '两股线？那咱俩这冰火线搓一块，岂不是最结实！', 'smug'), L('rin', '嗯。至少打结的时候很热闹。', 'happy')],
    }),
  ],
};

const camp1 = {
  title: '星界宽台', where: '织星者核心 · 星界宽台', set: 'loom4',
  steps: [
    SET('loom4'),
    P({
      'lutia+gunner': [
        L('gunner', '露缇亚，要是真的能回家……你第一件事想做什么？', 'calm'),
        L('lutia', '去观星庭报到，把这一路写成报告。', 'calm'),
        L('gunner', '无聊死了！', 'tsundere'),
        K('lutia', '然后请你吃饭。这一路，谢谢你。', 'happy'),
        L('gunner', '……这还差不多。', 'tsundere'),
      ],
      'lutia+nova': [
        L('lutia', '诺瓦，回去以后，你还会出来勘探吗？', 'calm'),
        L('nova', '会。', 'calm'),
        L('lutia', '为什么？', 'surprised'),
        K('nova', '外面的星图还没画完。……而且，你也会出来。', 'smile'),
      ],
      'gunner+nova': [
        L('gunner', '星图师，回去以后，我们还会一组吗？', 'worried'),
        L('nova', '看排班。', 'calm'),
        L('gunner', '……哼。', 'tsundere'),
        K('nova', '我会去改排班。', 'smile'),
      ],
      'gunner+rin': [
        L('gunner', '喂，回去以后我给你买条新缎带！粉的，不准再冻褪色了！', 'smug'),
        L('rin', '旧的还没坏。', 'calm'),
        L('gunner', '那也得换新的！再敢躲着本小姐，我就天天去敲你门！', 'tsundere'),
        K('rin', '不用敲。门本来就给你留着。', 'happy'),
      ],
    }),
  ],
};

const shop = {
  title: '遗赠库', where: '织星者核心 · 遗赠库', set: 'vault4',
  steps: [
    CUT('a4_event_legacyVault', '遗赠库深处，一只又大又旧、浑身齿痕的星盘机器慢慢飞了过来。', { set: 'vault4', k: 1 }),
    K('oldChubi', '啾——啾——访客。很久……很久没有访客了。'),
    L('chubi', '啾？！它、它长得……和我一模一样？'),
    K('oldChubi', '你是我的……仿制品。艾瑟拉的档案里，有我们的图纸。'),
    P({
      'lutia+gunner': [L('gunner', '噗——啾比原来是山寨的！', 'happy'), L('lutia', '……所以艾瑟拉的星门技术，是从这里学来的。', 'surprised')],
      'lutia+nova': [L('nova', '原来如此。图纸是织星者的。', 'serious'), L('lutia', '我们的家，和这里早就连在一起了。', 'calm')],
      'gunner+nova': [L('gunner', '诺瓦，你知道吗？', 'surprised'), L('nova', '不知道。……观星庭的档案，原来藏着这种东西。', 'serious')],
      'gunner+rin': [L('gunner', '哈哈哈哈！啾比快叫太爷爷！', 'happy'), L('rin', '它比你话少，倒是正版风范。', 'calm')],
    }),
    L('oldChubi', '要换东西吗？遗赠库什么都有，就是没有新的访客。'),
  ],
};

const guard = {
  title: '织机的看守', where: '织星者核心 · 织机前', set: 'loom4',
  steps: [
    SET('loom4'),
    B({
      loomGuard: [K('boss', '……回响。你们一路打倒的守门者，织机都记得。'), L('chubi', '它在用第一颗星球的守门者的样子出招！')],
      tide: [K('boss', '（星界之海涌起巨浪，浪头凝成一个戴着光冠的人形）'), L('chubi', '涨潮、退潮——要看准时机！')],
      shuttle: [K('boss', '你们，是两股线吗？——作答。'), L('chubi', '它每回合出一道考题！答对了，它就不出手！')],
      default: [K('boss', '……考验。')],
    }),
    P({
      'lutia+gunner': [K('gunner', '最后的考试是吧？本小姐最擅长考试了！', 'smug'), K('lutia', '……你上次考试是补考过的。', 'calm')],
      'lutia+nova': [K('lutia', '它在问我们是不是两个人。', 'resolute'), K('nova', '那就回答它。', 'serious')],
      'gunner+nova': [K('nova', '考题我来读，你来答。', 'serious'), K('gunner', '那你可别念错题！', 'smug')],
      'gunner+rin': [K('gunner', '哼，搭档默契考题？咱俩可是满分选手！', 'smug'), K('rin', '只要你别抢答抢错题。上吧。', 'resolute')],
    }),
  ],
};

const camp = {
  title: '最后一夜', where: '织星者核心 · 最后一夜', set: 'camp4',
  steps: [
    CUT('a4_event_lastNight', '最后的篝火。火光照不到星界的尽头。', { set: 'camp4', k: 1 }),
    W({ pair: 'gunner+rin' }, [W({ flag: 'rinBond', is: 'mended' }, [K('gunner', '别动。蝴蝶结歪了……还是我来系吧。', 'happy'), K('rin', '好。', 'happy'), W({ flag: 'rinBacklashPerRing', is: 0 }, [NK('暖意落进三道环纹。凛的环不再反噬。')])])]),
    W({ flag: 'rinBacklashPerRing', is: 1 }, [K('lutia', '把手搭在星盘上。我和你一起稳住它。', 'resolute'), NK('三道环纹渐渐平静，反噬减半。')]),
    L('chubi', '啾……我去给织机站岗。你们聊。'),
    P({
      'lutia+gunner': [
        L('gunner', '露缇亚。', 'calm'),
        L('lutia', '嗯？', 'calm'),
        L('gunner', '要是……明天打赢了，织机说只能回去一个人，怎么办？', 'worried'),
        L('lutia', '那就听你的。', 'calm'),
        L('gunner', '笨蛋！这种事怎么能听本小姐的！', 'tsundere'),
        K('lutia', '因为这一路，你每次都选了站在我旁边。我信你。', 'resolute'),
      ],
      'lutia+nova': [
        L('nova', '我算了一晚上。', 'calm'),
        L('lutia', '算什么？', 'calm'),
        L('nova', '回家和留下，哪个对。', 'serious'),
        L('lutia', '结果呢？', 'calm'),
        K('nova', '算不出来。这种题，要两个人一起答。', 'smile'),
        L('lutia', '……那明天，我们一起答。', 'resolute'),
      ],
      'gunner+nova': [
        L('gunner', '诺瓦，你说维迦船长一个人在这里……是什么感觉？', 'worried'),
        L('nova', '大概很安静。', 'calm'),
        L('gunner', '本小姐受不了安静。', 'tsundere'),
        K('nova', '我知道。所以我一直让你吵。', 'smile'),
        L('gunner', '……这算情话吗？', 'surprised'),
        L('nova', '算数据。', 'calm'),
      ],
      'gunner+rin': [
        L('gunner', '喂，明天过后不管去哪，你都不许再一声不吭就走！', 'tsundere'),
        L('rin', '那你也不许把转轮打空了还往前冲。', 'calm'),
        L('gunner', '成交！本小姐一言为定！……哎，你刚刚是不是偷笑了？', 'surprised'),
        K('rin', '没有。火光晃的。', 'happy'),
      ],
    }),
  ],
};

const bossPre = {
  title: '经纬', where: '织星者核心 · 织机之心', set: 'loom4',
  steps: [
    SET('loom4'),
    K('loom', '……两股线，还是一股？'),
    L('chubi', '织机醒了……星盘烫得厉害！'),
    P({
      'lutia+gunner': [K('lutia', '菲尔，最后一次——', 'resolute'), K('gunner', '跟紧我！对吧？本小姐都会背了！', 'smug')],
      'lutia+nova': [K('nova', '我数到三。', 'serious'), K('lutia', '……这次，你数吧。', 'happy')],
      'gunner+nova': [K('gunner', '星图师，这次你先！', 'smug'), K('nova', '……一起。', 'smile')],
      'gunner+rin': [K('gunner', '最后一战！输给它就罚你笑一整天！', 'smug'), K('rin', '赢了我也笑给你看。出剑了。', 'resolute')],
    }),
  ],
};

const bossPost = {
  title: '纬·维迦', where: '织星者核心 · 织机之心', set: 'loom4',
  steps: [
    SET('loom4'),
    N('织机的线收拢成一个人。褪色的观星庭制服，手里一柄光织成的星剑。'),
    K('vega', '……你们，是两个人一起来的。', 'surprised'),
    L('vega', '我叫维迦。六十年了……我一个人维持不住它。', 'calm'),
    W({ actBoss: [3, 'B3c'] }, [
      P({
        'lutia+gunner': [L('lutia', '霍克让我们带句话：他守住了。', 'calm')],
        'lutia+nova': [L('nova', '霍克说，他守住了。', 'calm')],
        'gunner+nova': [L('gunner', '那个……冰上的霍克，说他守住了！', 'worried')],
        'gunner+rin': [L('gunner', '霍克那家伙托我们带话——他说他守住了！', 'worried'), L('rin', '一直守到了最后。', 'calm')],
      }),
      K('vega', '……那个笨蛋。谢谢你们。'),
    ]),
    P({
      'lutia+gunner': [L('gunner', '你就一直……一个人？', 'worried'), L('vega', '一个人。所以我知道，你们走到这里有多难。')],
      'lutia+nova': [L('lutia', '我们来接您回家。', 'resolute'), L('vega', '……先听我说完。')],
      'gunner+nova': [L('nova', '六十年。比渊冰星少十年。', 'serious'), L('vega', '时间在这里也不老实。')],
      'gunner+rin': [L('gunner', '一个人守六十年？连个拌嘴的人都没有，那多闷啊！', 'worried'), L('rin', '所以现在，有我们两个了。', 'calm')],
    }),
    K('chubi', '归途星图，四段——全部连上了！'),
  ],
};

/* 结局：结局投票前后（终幕 worm；或通关结算之前） */
const end = {
  title: '回家，还是留下', where: '织星者核心 · 织机之心', set: 'loom4',
  steps: [
    CUT('a4_loom', '合体技织出了一条通往艾瑟拉的星径。它稳稳地亮着，像一根拉紧的线。', { set: 'loom4', k: 1 }),
    K('vega', '星径织好了，它会一直在。可是织机这一头，总要有人看着——两个人。'),
    L('vega', '我守了六十年。现在，轮到你们选。'),
    P({
      'lutia+gunner': [L('gunner', '露缇亚……', 'worried'), L('lutia', '各自想好。不用商量——这一路，我们已经商量得够多了。', 'resolute')],
      'lutia+nova': [L('nova', '各自选吧。', 'calm'), L('lutia', '嗯。我相信你的答案。', 'resolute')],
      'gunner+nova': [L('gunner', '不、不许偷看本小姐选什么！', 'tsundere'), L('nova', '……我闭上眼。', 'smile')],
      'gunner+rin': [L('gunner', '不准偷瞄本小姐的答案！要是默契满分，回去你请吃烤肉！', 'tsundere'), L('rin', '好。不偷瞄。', 'happy')],
    }),
    END(),
    W({ ending: 'home' }, [
      T('结局 · 归途', '两人都选了回家'),
      P({
        'lutia+gunner': [K('gunner', '……原来你也选了回家。', 'happy'), K('lutia', '我说过，请你吃饭。', 'happy')],
        'lutia+nova': [K('lutia', '回家吧。', 'happy'), K('nova', '嗯。报告我来写。', 'smile')],
        'gunner+nova': [K('gunner', '回家！回家！', 'happy'), K('nova', '……嗯。回家。', 'smile')],
        'gunner+rin': [K('gunner', '耶！满分默契！双倍辣烤肉不许赖账！', 'happy'), K('rin', '不赖账。记得把我的冰沙也点上。', 'happy')],
      }),
      K('vega', '我留下。这一次，我不是一个人——星径连着四颗星球，谁都能来看我。', 'happy'),
      W({ has: 'rin' }, [K('rin', '……回家。一起。', 'happy')]),
      CUT('a4_end_homeward', '两人回到了艾瑟拉。观星庭的新星图上，多了一条连起四颗星球的星径。', { set: 'home', k: 1 }),
    ]),
    W({ ending: 'stay' }, [
      T('结局 · 双股', '两人都选了留下'),
      P({
        'lutia+gunner': [K('lutia', '你也留下？', 'surprised'), K('gunner', '你一个人守，本小姐不放心！', 'tsundere')],
        'lutia+nova': [K('nova', '织机需要两股线。', 'calm'), K('lutia', '正好，我们是两个人。', 'happy')],
        'gunner+nova': [K('gunner', '你留我也留！', 'smug'), K('nova', '……我本来就打算留下。', 'smile')],
        'gunner+rin': [K('gunner', '哇，大冰块你也留下来陪本小姐啦？', 'happy'), K('rin', '嗯。省得你把织机点着。', 'happy')],
      }),
      K('vega', '……谢谢你们。我替你们，把六十年的日志带回艾瑟拉。'),
      W({ has: 'rin' }, [K('rin', '我握住这一股。你牵另一股。', 'resolute')]),
      CUT('a4_end_twinThread', '两人成了新的守线人。四颗星球的门，一扇接一扇稳稳地亮起。', { set: 'loom4', k: 1 }),
    ]),
    W({ ending: 'pact' }, [
      T('结局 · 约定', '一人回家，一人留下'),
      K('@stay', '我留下。你回去，从那一头守着星径。'),
      K('@go', '……下一次，换我来。'),
      P({
        'lutia+gunner': [L('gunner', '说好了！不许反悔！', 'tsundere'), L('lutia', '不反悔。', 'resolute')],
        'lutia+nova': [L('nova', '两头一起守，比一头稳。', 'smile'), L('lutia', '嗯。两头。', 'resolute')],
        'gunner+nova': [L('gunner', '你要是敢忘了换班……', 'tsundere'), L('nova', '我会准时。', 'smile')],
        'gunner+rin': [L('gunner', '敢迟到换班，本小姐就跨着星径去抓你！', 'tsundere'), L('rin', '不会迟到。记得带点热乎的过来。', 'happy')],
      }),
      K('vega', '织机的这一头，又是两股线了。'),
      W({ has: 'rin' }, [K('rin', '这一次，你知道我为什么留下这道环了。', 'calm')]),
      CUT('a4_end_promise', '星径的两端，各有一个人举起星盘。', { set: 'promise', k: 1 }),
    ]),
    W({ pick: 'a3.camp#lan', is: 'tell' }, [L('chubi', '啾——第一件事，把路告诉澜！')], [W({ pick: 'a3.camp#lan', is: 'back' }, [L('chubi', '啾——说好要回去看澜的！')])]),
    CUT('a4_end_ensemble', '牧风人、持灯人、霜裔……四颗星球的人，第一次能沿着同一条星径来往。', { set: 'ensemble', k: 1 }),
  ],
};

export default { act: 4, beats: { land, camp1, shop, guard, camp, bossPre, bossPost, end }, events: {} };
