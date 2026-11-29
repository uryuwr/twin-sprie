/* 第三幕 · 渊冰星（设计：design/第三幕_v1.md §1、§3.6、§4）。转暗：孤独、悬疑；地图暗、NPC 少、台词短。唯一的暖光是灯窟和澜。
 * "回家还是留下"在这里第一次摆上桌（不在本幕做选择；澜的问题留给终幕结局回应：选择支 a3.camp#lan）。 */
import { L, K, N, NK, P, B, W, C, CUT, SET, T } from '../script.js';

const land = {
  title: '冰面上的信标', where: '渊冰星 · 冰面', set: 'ice3',
  steps: [
    T('第三幕 · 渊冰星', '极夜 · 冰壳海洋'),
    CUT('a3_cut_landing', '星径的出口开在冰盖上空。黑、冷、静。远处有一下一下的光。', { set: 'ice3', k: 1 }),
    K('chubi', '啾……我把灯调到最亮了。远处那个闪的——是艾瑟拉的求救信标，还在响。'),
    P({
      'lutia+gunner': [L('gunner', '好、好冷……露缇亚，你那边暖和吗？', 'worried'), L('lutia', '不暖和。但你可以靠过来。', 'calm'), L('gunner', '……就靠一下。', 'tsundere')],
      'lutia+nova': [L('lutia', '好安静。', 'worried'), L('nova', '冰下有东西在游。不是安静，是在听。', 'serious'), L('lutia', '那我们说话小声点。', 'calm')],
      'gunner+nova': [L('gunner', '这里也太黑了吧！', 'worried'), L('nova', '极夜。太阳要很久以后才会出来。', 'calm'), L('gunner', '……那本小姐就是这里的太阳。', 'smug')],
      'gunner+rin': [L('gunner', '阿嚏！谁、谁发抖了，本小姐这是在热身！', 'tsundere'), L('rin', '牙齿打架也算热身？', 'calm'), L('gunner', '要你管！……不过你外套怎么还暖呼呼的？', 'surprised')],
    }),
    W({ pair: 'gunner+rin' }, [N('凛把外套搭在菲尔肩上。'), K('rin', '……穿上。', 'calm')]),
    W({ pair: 'lutia+rin' }, [K('lutia', '这里比白穹岛还冷。', 'worried'), L('rin', '……嗯。像家。', 'calm')]),
    K('chubi', '信标的编号……是前辈们的船。'),
  ],
};

const shop = {
  title: '拾冰人', where: '渊冰星 · 冰棱脊', set: 'ice3',
  steps: [
    SET('ice3'),
    K('trader3', '上面的东西？我收。金币、力气，或者一张牌——这里什么都缺，就是不缺冰。'),
    P({
      'lutia+gunner': [L('gunner', '你说话的口音……好像艾瑟拉老家的爷爷。', 'surprised'), L('trader3', '我爷爷的爷爷，就是从上面来的。')],
      'lutia+nova': [L('nova', '古艾瑟拉语。七十年前的口音。', 'serious'), L('lutia', '……七十年？', 'surprised')],
      'gunner+nova': [L('gunner', '他听得懂我们说话！', 'surprised'), L('nova', '因为他们本来就说我们的话。', 'serious')],
      'gunner+rin': [L('gunner', '听见没，这里什么都缺就不缺冰！某人要失业咯！', 'smug'), L('rin', '正好。火枪手倒是稀罕货，记得多付点小费。', 'calm')],
    }),
  ],
};

const chest = {
  title: '霜港殖民塔', where: '渊冰星 · 霜港殖民塔', set: 'tower3',
  steps: [
    CUT('a3_vegaRecording', '冰棱山脊之间，半埋着深灰石板的殖民塔。塔里的终端，还亮着一盏小灯。', { set: 'tower3', k: 1 }),
    K('vegaRec', '"我是船长维迦。我们穿过冰下的门，去找所有门的源头。"'),
    L('vegaRec', '"我们走后，门的守护者会冻住这片海。殖民地……就拜托你们了。"'),
    W({ has: 'rin' }, [K('chubi', '找到了，第七训练厅封存报告。爆燃前的冰墙，是围着菲尔长出来的。'), K('rin', '我只求过一件事。别让她从此不敢开枪。', 'worried')]),
    K('vegaRec', '"归途星图的第三段，我们留给了孩子们。"'),
    P({
      'lutia+gunner': [L('gunner', '七十年……可我们离开艾瑟拉才几个月啊。', 'worried'), K('lutia', '虫洞两头的时间不一样。他们在这里，过了一辈子。', 'worried')],
      'lutia+nova': [K('nova', '时间不同步。我们离开几个月，这里过了七十年。', 'serious'), L('lutia', '那如果我们回去……艾瑟拉又过了多久？', 'worried'), L('nova', '……别现在算。', 'calm')],
      'gunner+nova': [L('gunner', '七十年？那个船长……', 'worried'), K('nova', '还活着的可能性，我不想算。', 'serious'), L('gunner', '……那就别算。我们直接去找她。', 'resolute')],
      'gunner+rin': [L('gunner', '喂，笨蛋凛……干嘛把话憋三年都不说！', 'tsundere'), K('rin', '怕你听了要哭。', 'calm'), L('gunner', '谁会哭啊！本小姐眼睛只是进冰碴了！', 'hurt')],
    }),
  ],
};

const camp = {
  title: '灯窟', where: '渊冰星 · 霜裔的灯窟', set: 'cave3',
  steps: [
    SET('cave3'),
    W({ met: 'lan' }, [], [L('lan', '我叫澜。猎手们嘴里的"冰鬼"……原来就是你们。', 'surprised')]),
    L('lan', '这是我们的灯窟。藻光很暗，但很暖。', 'calm'),
    K('ige', '回家？孩子们，我们的家就在这里。前人来过、走了，我们留下了。'),
    P({
      'lutia+gunner': [L('gunner', '……他们不想走？', 'surprised'), L('lutia', '对他们来说，这里就是家。', 'calm')],
      'lutia+nova': [L('lutia', '留下来，也是一种回家。', 'calm'), L('nova', '……嗯。', 'serious')],
      'gunner+nova': [L('gunner', '换我，我肯定想走。', 'tsundere'), L('nova', '换你，你在这里长大，也会舍不得。', 'calm')],
      'gunner+rin': [L('gunner', '连冰洞都能住成家，你不会也想赖在这不走吧？', 'surprised'), L('rin', '有暖炉和吵闹的人，在哪都像家。', 'happy')],
    }),
    K('lan', '这片贝壳上刻着第三段星图。前人说，留给"后来的人"——就是你们吧。'),
    K('lan', '如果你们找到了回家的路……能不能，也告诉我们？'),
    C('lan', '澜在等你们的回答。', [
      { k: 'tell', t: '找到路，一定告诉你们', then: [L('lan', '……嗯。我等着。')] },
      { k: 'back', t: '我们会回来看你们', then: [L('lan', '那我就把灯一直点着。', 'happy')] },
    ]),
    P({
      'lutia+gunner': [
        L('gunner', '露缇亚。要是回家的路只有一条……我们还会回来吗？', 'worried'),
        L('lutia', '我不知道。', 'worried'),
        L('gunner', '你也有不知道的时候啊。', 'tsundere'),
        K('lutia', '有。可我知道，不管去哪，我都不想一个人去。', 'resolute'),
      ],
      'lutia+nova': [
        L('nova', '你在想伊格长老的话。', 'calm'),
        L('lutia', '嗯。我一直以为，回家是唯一的答案。', 'worried'),
        K('nova', '答案不止一个。我们到时候一起选。', 'smile'),
        L('lutia', '……一起。', 'resolute'),
      ],
      'gunner+nova': [
        L('gunner', '诺瓦，你想家吗？', 'calm'),
        L('nova', '想。', 'calm'),
        L('gunner', '……没想到你会直接说。', 'surprised'),
        K('nova', '在这里说谎，太冷了。', 'smile'),
      ],
      'gunner+rin': [
        L('gunner', '喂，手伸过来，你的指尖都冻得发白了！', 'tsundere'),
        L('rin', '你不是最怕我手冰？', 'calm'),
        L('gunner', '本小姐火力足，借你暖三秒……就三秒！', 'happy'),
        K('rin', '好。现在开始数。……一。', 'happy'),
      ],
    }),
  ],
};

const bossPre = {
  title: '冰下的门', where: '渊冰星 · 冰下虫洞门', set: 'gate3',
  steps: [
    SET('gate3'),
    B({
      B3: [K('boss', '……封……住……'), L('chubi', '它不是在攻击我们……它在给门止血！可它冻住了整片海！')],
      B3b: [K('boss', '（暗海里的触须一根根亮起冷蓝的光，喙口在门环上张开）'), L('chubi', '小心！被它的须缠住，就会被拖进深喉！')],
      B3c: [K('hawk', '又是从门里来的人……回去吧。这片海，我替她守着。'), L('chubi', '他……他穿着观星庭的制服！')],
      default: [K('boss', '……封住。')],
    }),
    P({
      'lutia+gunner': [K('gunner', '本小姐冷得发抖，可不是因为怕！', 'tsundere'), K('lutia', '我知道。站到我身边来。', 'resolute')],
      'lutia+nova': [K('lutia', '诺瓦。', 'resolute'), K('nova', '嗯。这次，我在你左边。', 'serious')],
      'gunner+nova': [K('nova', '别冲太快。冰面会裂。', 'serious'), K('gunner', '那你跟紧点，裂了你拉我！', 'smug')],
      'gunner+rin': [K('gunner', '这回本小姐开火融冰，你来冻住它的破绽！', 'smug'), K('rin', '配合不错。别踩滑了。', 'resolute')],
    }),
  ],
};

const bossPost = {
  title: '冰化开了', where: '渊冰星 · 冰下虫洞门', set: 'gate3',
  steps: [
    SET('gate3'),
    B({
      B3: [N('冰壳一圈圈化开。缄胸口的冷光暗下去，像是终于可以松手了。')],
      B3b: [N('千须收拢触须，缓缓沉回暗海深处。')],
      B3c: [K('hawk', '……她一个人去了核心。告诉她……我守住了。'), N('霍克放下了冰化的长枪。')],
      default: [N('守门者安静下来。')],
    }),
    P({
      'lutia+gunner': [L('gunner', '……我们赢了，可我不太想欢呼。', 'worried'), L('lutia', '嗯。安静地走吧。', 'calm')],
      'lutia+nova': [L('nova', '它守了七十年。', 'serious'), L('lutia', '现在可以休息了。', 'calm')],
      'gunner+nova': [L('gunner', '诺瓦……这里好安静。', 'worried'), L('nova', '嗯。让它安静一会儿。', 'calm')],
      'gunner+rin': [L('gunner', '奇怪，打赢了怎么一点都吵不起来……', 'worried'), L('rin', '那就不吵。靠着走一会儿。', 'calm')],
    }),
    K('chubi', '归途星图第三段……和前两段，连上了。'),
  ],
};

const worm = {
  title: '光照进海里', where: '渊冰星 · 冰下虫洞门', set: 'gate3',
  steps: [
    CUT('a3_cut_breakIce', '合体技的光穿过冰壳。白矮星的冷光，第一次照进了暗海。', { set: 'gate3', k: 1 }),
    N('海里成千上万的冷蓝光点，一起亮了起来。'),
    W({ pick: 'a3.camp#lan', is: 'back' }, [L('lan', '我会把灯一直点着！')], [L('lan', '记得告诉我们！')]),
    L('ige', '去吧。……替我们看看外面。'),
    K('vegaRec', '"这里不是终点，是起点。"'),
    K('chubi', '三段星图连成了一条线——指向星系的中心。'),
    P({
      'lutia+gunner': [L('gunner', '最后一段了吧？', 'worried'), L('lutia', '嗯。最后一段。', 'resolute')],
      'lutia+nova': [L('nova', '星系中心。所有门的源头。', 'serious'), L('lutia', '维迦船长在那里等着。', 'resolute')],
      'gunner+nova': [L('gunner', '走吧，星图师。', 'resolute'), L('nova', '……嗯，走吧。', 'smile')],
      'gunner+rin': [L('gunner', '走啦！最后一段，赢完回去兑现双倍辣烤肉！', 'happy'), L('rin', '嗯。还有你的冰沙。', 'happy')],
    }),
    CUT('a1_path', '两人跃入星径。', { set: 'path', k: 1 }),
  ],
};

const events = {
  '澜的潜冰': {
    title: '冰下的贝灯', where: '渊冰星 · 暗海裂隙', set: 'ice3',
    steps: [
      K('lan', '冰下有一枚贝灯，我要潜下去取。上面得有人帮我拉绳。'),
      P({
        'lutia+gunner': [L('gunner', '我来拉！本小姐力气大！', 'smug'), L('lutia', '我下去陪她。', 'resolute')],
        'lutia+nova': [L('nova', '冰层厚度够，绳子够长。', 'calm'), L('lutia', '那我来拉。你看着冰。', 'calm')],
        'gunner+nova': [L('gunner', '冰下好黑……', 'worried'), L('nova', '我拉绳。你不用下去。', 'calm')],
        'gunner+rin': [L('gunner', '水这么冰，本小姐在上面拉绳最稳！', 'smug'), L('rin', '行。那你别光顾着喊加油忘了收绳。', 'calm')],
      }),
    ],
  },
  '维迦的录音': {
    title: '冻坏的录音', where: '渊冰星 · 霜港殖民塔', set: 'tower3',
    steps: [
      K('vegaRec', '"……如果有人听到这段录音……我们……去了……"'),
      L('chubi', '最后一句被冻坏了。要修，得用星盘的星辉。'),
      P({
        'lutia+gunner': [L('gunner', '修！本小姐想知道她说了什么。', 'resolute'), L('lutia', '……我也想。', 'calm')],
        'lutia+nova': [L('nova', '修复的代价不小。', 'serious'), L('lutia', '但这可能是她最后想说的话。', 'resolute')],
        'gunner+nova': [L('gunner', '诺瓦，你能修吗？', 'worried'), L('nova', '能。只是……贵。', 'serious')],
        'gunner+rin': [L('gunner', '修好它！本小姐最受不了话只听一半！', 'resolute'), L('rin', '跟我一样。听完。', 'calm')],
      }),
    ],
  },
  '灯窟的晚餐': {
    title: '冰鱼汤', where: '渊冰星 · 灯窟外', set: 'cave3',
    steps: [
      K('ige', '吃吧，冰鱼汤。上面来的人，总是瘦得让人心疼。'),
      P({
        'lutia+gunner': [L('gunner', '……好好喝。', 'happy'), L('lutia', '谢谢您。', 'happy')],
        'lutia+nova': [L('lutia', '好暖。', 'happy'), L('nova', '……再来一碗。', 'smile')],
        'gunner+nova': [L('gunner', '诺瓦你喝慢点！', 'surprised'), L('nova', '……很久没喝到热的了。', 'smile')],
        'gunner+rin': [L('gunner', '吸溜——真香！凛你别吹那么久，再吹成冰鱼冻了！', 'happy'), L('rin', '刚才是谁烫得直吐舌头？', 'happy')],
      }),
    ],
  },
  '冰封的星舟舱': {
    title: '冰封的逃生舱', where: '渊冰星 · 霜港外围', set: 'tower3',
    steps: [
      L('chubi', '冰里冻着一个前辈们的逃生舱。舱门只够一个人钻进去。'),
      P({
        'lutia+gunner': [L('gunner', '我个子小，我进去！', 'smug'), L('lutia', '小心冰碴。', 'worried')],
        'lutia+nova': [L('lutia', '我进去。', 'resolute'), L('nova', '……别碰舱里的东西太久。冷。', 'calm')],
        'gunner+nova': [L('nova', '你进去。', 'calm'), L('gunner', '凭什么是我！……好啦。', 'tsundere')],
        'gunner+rin': [L('gunner', '缝这么窄，本小姐钻进去一秒搞定！', 'smug'), L('rin', '卡住了我就用冰把舱门撬大。', 'calm')],
      }),
    ],
  },
  '孩子们的画': {
    title: '墙上的画', where: '渊冰星 · 冰封殖民地', set: 'tower3',
    steps: [
      N('学校的墙上冻着孩子们画的画：两颗星、冰海，还有一座谁也没见过的家。'),
      P({
        'lutia+gunner': [L('gunner', '这两颗星……画得像我们。', 'happy'), L('lutia', '嗯。是两颗挨在一起的星。', 'happy')],
        'lutia+nova': [L('nova', '他们画的"家"，是艾瑟拉的浮岛。', 'serious'), L('lutia', '……他们没见过，却记得。', 'worried')],
        'gunner+nova': [L('gunner', '这个"家"画得歪歪扭扭的。', 'tsundere'), L('nova', '可是一眼就认得出来。', 'smile')],
        'gunner+rin': [L('gunner', '哇，这两颗星一颗蓝一颗橙，简直像画咱俩！', 'happy'), L('rin', '嗯。橙的那颗画得特别圆。', 'happy')],
      }),
    ],
  },
};

export default { act: 3, beats: { land, shop, chest, camp, bossPre, bossPost, worm }, events };
