/* 第二幕 · 暮阶星（设计：design/第二幕_v1.md §1、§3.6、§4）。拂晓会不是脸谱反派；台词从"好奇"走到"愧疚"，给两人一个共同的责任。 */
import { L, K, N, NK, P, B, W, CUT, SET, T } from '../script.js';

const land = {
  title: '永远的黄昏', where: '暮阶星 · 城外驿站', set: 'city2',
  steps: [
    T('第二幕 · 暮阶星', '晨昏带 · 环阶城'),
    CUT('a2_cut_landing', '虫洞把两人丢在城外的驿站旁。天边挂着一颗不会落下的太阳。', { set: 'city2', k: 1 }),
    K('chubi', '星盘说……这里的"傍晚"，已经持续了几百年。'),
    L('lampkeeper', '又是带着黄铜星盘的客人……'),
    K('lampkeeper', '铜衣客。很久没见过你们这样的人了。'),
    P({
      'lutia+gunner': [L('gunner', '铜……什么客？我们第一次来啊。', 'surprised'), L('lutia', '他说的是"你们这样的人"。在我们之前，有人来过。', 'calm')],
      'lutia+nova': [L('nova', '黄铜星盘。他认得我们的东西。', 'serious'), L('lutia', '第一幕那艘星舟的人……走到这里来了。', 'resolute')],
      'gunner+nova': [L('gunner', '他盯着啾比看，怪吓人的。', 'tsundere'), L('nova', '他在看星盘。这里有人见过一样的东西。', 'serious')],
      'gunner+rin': [L('gunner', '晒不完的太阳！这下看你这冰疙瘩化不化！', 'smug'), L('rin', '晒不化。倒是你，再嚷下去先中暑。', 'calm')],
    }),
    L('lampkeeper', '驿站里还剩几件旧物。拿去吧，长暮祭快到了，城里会很热闹。'),
  ],
};

const shop = {
  title: '阶城商队', where: '暮阶星 · 阶城商队', set: 'city2',
  steps: [
    SET('city2'),
    K('merchant2', '持灯人的规矩：灯不灭，买卖不停。客人想看点什么？'),
    P({
      'lutia+gunner': [L('gunner', '有没有亮晶晶的？本小姐喜欢亮晶晶的。', 'smug'), L('merchant2', '灯都是亮的，客人。')],
      'lutia+nova': [L('lutia', '这里的东西，好多都刻着光纹。', 'calm'), L('nova', '仿织星者的。手艺不错。', 'calm')],
      'gunner+nova': [L('gunner', '星图师，帮我砍价。', 'smug'), L('nova', '……你自己砍。我只负责算你被坑了多少。', 'calm')],
      'gunner+rin': [L('gunner', '凛，板着脸站在我旁边！老板一怕就会打折！', 'smug'), L('rin', '上次这么干，老板多收了你两成。', 'calm')],
    }),
  ],
};

const chest = {
  title: '铜衣客的旧仓', where: '暮阶星 · 铜衣客的旧仓', set: 'vault2',
  steps: [
    CUT('a2_vault', '台地边缘一间落满灰的仓库。门轴上，挂着一枚生锈的观星庭徽记。', { set: 'vault2', k: 1 }),
    L('chubi', '日志！又是一本前人的日志！'),
    K('disk', '"我们把归途星图的一段刻进了静日门。门的守护者认得我们的星盘……可它不肯开。"'),
    K('disk', '"我们太着急了。门没有开，城差点毁了。"'),
    P({
      'lutia+gunner': [L('gunner', '他们……搞砸了？', 'worried'), K('lutia', '所以持灯人才对我们这么客气，又这么小心。', 'resolute')],
      'lutia+nova': [L('nova', '强行开门。和我们第一幕做的事差不多。', 'serious'), K('lutia', '区别是，我们不能再让这座城受伤。', 'resolute')],
      'gunner+nova': [L('gunner', '前辈们也会失败啊。', 'worried'), K('nova', '会。所以才留下日志，让后面的人别犯一样的错。', 'calm')],
      'gunner+rin': [L('gunner', '前辈也太心急了，跟某人一样不会商量！', 'tsundere'), K('rin', '刚才差点一枪轰开门锁的，是谁？', 'calm')],
    }),
  ],
};

const camp = {
  title: '守阶祭司营', where: '暮阶星 · 守阶祭司营', set: 'city2',
  steps: [
    SET('city2'),
    W({ pair: 'gunner+rin' }, [K('rin', '……别靠近……会炸……', 'worried'), L('gunner', '你那天……是在跟我说话？', 'surprised')]),
    W({ pair: 'lutia+rin' }, [K('lutia', '你看，三年的环纹记录，一笔都没变过。', 'calm')]),
    L('mahe', '坐吧，铜衣客的后来人。拂晓会把门叫醒了——不，是你们的星盘先叫醒它的。'),
    P({
      'lutia+gunner': [L('gunner', '我们的？可我们什么都没做！', 'surprised'), L('lutia', '我们来了。这就够了。', 'worried')],
      'lutia+nova': [L('nova', '星盘的信号和门同频。它一靠近，门就醒。', 'serious'), L('lutia', '……原来是我们。', 'worried')],
      'gunner+nova': [L('gunner', '所以都是啾比的错？', 'surprised'), L('nova', '是我们带着它来的。错算我们的。', 'serious')],
      'gunner+rin': [L('gunner', '哈？这锅凭什么扣我们头上，明明是啾比太亮了！', 'surprised'), L('rin', '你昨天还拿它当手电筒照糖罐。', 'calm')],
    }),
    B({
      B2: [K('mahe', '静日门前的守护者叫"衡"。它称的是昼与夜。强行开门，秤就会倾覆。')],
      B2b: [K('mahe', '静日门的石柱上盘着环暮。持灯人说，是它把世界的黄昏"盘"住了。')],
      B2c: [K('mahe', '城里供奉了几百年的灯，被门的能量聚成了千灯。它守的，是每一户人家的灯火。')],
      default: [K('mahe', '门前的守护者醒了。它守的是这座城的平衡。')],
    }),
    K('mahe', '记住：真正的门，只为"两个人一起"打开。'),
    W({ ev: 211 }, [
      L('soren', '我把师傅带回来了！……谢谢你们。明天，我在门外替你们点灯。'),
    ], [W({ met: 'soren' }, [L('soren', '师傅还没找到……不过明天，我会在门外替你们点灯。')])]),
    L('mahe', '还有——执灯使托我带句话："铜衣客也想回家。他们最后，去了冰的那边。"'),
    P({
      'lutia+gunner': [
        L('gunner', '露缇亚……要是我们也把这里弄坏了怎么办？', 'worried'),
        L('lutia', '那就不弄坏。', 'resolute'),
        L('gunner', '说得轻巧！', 'tsundere'),
        K('lutia', '我们是两个人。前辈们没做到的，我们分着扛。', 'calm'),
      ],
      'lutia+nova': [
        L('nova', '你在想那座差点毁掉的城。', 'calm'),
        L('lutia', '嗯。我们来，是为了回家，不是为了让别人失去家。', 'worried'),
        K('nova', '那明天就慢一点打。秤要摆平，不是要砸碎。', 'smile'),
        L('lutia', '……你这句话，我记住了。', 'resolute'),
      ],
      'gunner+nova': [
        L('gunner', '诺瓦，你说门要是只为两个人开……', 'calm'),
        L('nova', '嗯？', 'calm'),
        L('gunner', '那本小姐勉强算你一个。', 'tsundere'),
        K('nova', '……荣幸。别勉强。', 'smile'),
      ],
      'gunner+rin': [
        L('gunner', '听见没，门只为两个人开！明天你可不许擅自逞强！', 'tsundere'),
        L('rin', '彼此彼此。你少冲进火海就行。', 'calm'),
        L('gunner', '本小姐那是战术突进！……行吧，拉钩，谁乱来谁请客。', 'happy'),
        K('rin', '嗯。拉钩。', 'happy'),
      ],
    }),
  ],
};

const bossPre = {
  title: '静日门前', where: '暮阶星 · 静日门', set: 'gate2',
  steps: [
    SET('gate2'),
    L('lampbearer', '让开！只要门开了，夜面就能见到太阳——'),
    B({
      B2: [K('boss', '日……夜……失衡。……称量。'), L('chubi', '秤杆两头都醒了！它要称我们！')],
      B2b: [K('boss', '（巨蛇松开石柱，昼鳞与夜鳞同时睁开）……昼……夜……交……换……'), L('chubi', '它的一面朝着你，一面朝着你搭档——每回合都会换！')],
      B2c: [K('boss', '（万盏灯一齐亮起，巨像在门前站直）……灯……不……灭……'), L('chubi', '每熄一盏灯，它就弱一点！')],
      default: [K('boss', '……失衡。')],
    }),
    L('lampbearer', '……它、它不听我的？'),
    P({
      'lutia+gunner': [K('lutia', '菲尔，这一仗是替这座城打的。', 'resolute'), K('gunner', '知道啦！本小姐会打得很温柔的！', 'smug')],
      'lutia+nova': [K('nova', '别砸碎它。摆平它。', 'serious'), K('lutia', '嗯。一起。', 'resolute')],
      'gunner+nova': [K('gunner', '它比上一个大好多！', 'surprised'), K('nova', '大的东西，倒下的时候才好看。', 'smile')],
      'gunner+rin': [K('gunner', '一冰一火，刚好给它配平！本小姐真聪明！', 'smug'), K('rin', '少说一句，出枪更快。上。', 'resolute')],
    }),
  ],
};

const bossPost = {
  title: '秤回到了平衡', where: '暮阶星 · 静日门', set: 'gate2',
  steps: [
    SET('gate2'),
    B({
      B2: [N('秤杆慢慢回到水平。日衡与夜衡合拢，低下了头。')],
      B2b: [N('环暮松开了自己的尾巴，沿着石柱滑下来，像是睡着了。')],
      B2c: [N('巨像身上的灯一盏一盏飞回城里，阶城的每一层都亮了。')],
      default: [N('守门者安静下来。')],
    }),
    L('lampbearer', '……原来门不是这样开的。'),
    P({
      'lutia+gunner': [L('gunner', '城……还好好的吧？', 'worried'), L('lutia', '好好的。你看，灯都还亮着。', 'happy')],
      'lutia+nova': [L('lutia', '我们没有让它倾覆。', 'calm'), L('nova', '嗯。这次没有。', 'smile')],
      'gunner+nova': [L('gunner', '本小姐这次很温柔吧？', 'smug'), L('nova', '温柔得我都快认不出你了。', 'smile')],
      'gunner+rin': [L('gunner', '完美收工！连一盏街灯都没磕破！', 'happy'), L('rin', '嗯。你最后那发没打歪，进步了。', 'happy')],
    }),
    K('chubi', '归途星图第二段！门里刻着的，就是前辈们留下的那一段！'),
  ],
};

const worm = {
  title: '静日亮起', where: '暮阶星 · 静日门', set: 'gate2',
  steps: [
    CUT('a2_cut_gateOpen', '静日门第一次亮起，像一枚升起的太阳。环阶城的灯，被门光一层一层点亮。', { set: 'gate2', k: 1 }),
    W({ met: 'soren' }, [L('soren', '一路小心！我会一直替你们点着灯！')], [L('mahe', '去吧。别让秤再倾斜。')]),
    K('chubi', '第二段解析完成。下一段……指向一颗冰封的星。'),
    P({
      'lutia+gunner': [L('gunner', '冰？本小姐最怕冷了……', 'worried'), L('lutia', '那就靠近我一点。', 'calm')],
      'lutia+nova': [L('nova', '冰封的星。前辈们最后去的地方。', 'serious'), L('lutia', '那就去接他们。', 'resolute')],
      'gunner+nova': [L('gunner', '冷死了冷死了还没到就冷死了！', 'tsundere'), L('nova', '……星径里没有温度。是你心理作用。', 'calm')],
      'gunner+rin': [L('gunner', '冰封的星？！喂，那岂不是你的主场！', 'surprised'), L('rin', '嗯。怕冷就躲我风衣后面，不收你钱。', 'happy')],
    }),
    CUT('a1_path', '两人跃入星径。', { set: 'path', k: 1 }),
  ],
};

const events = {
  '索伦的机关偶': {
    title: '年轻的灯匠', where: '暮阶星 · 灯市街区', set: 'city2',
    steps: [
      K('soren', '让一让！我的机关偶卡住了——喂，你们手上那个，是黄铜星盘？'),
      P({
        'lutia+gunner': [L('lutia', '是。我们是从门那边来的。', 'calm'), L('gunner', '你的机关偶冒烟了！', 'surprised')],
        'lutia+nova': [L('nova', '第三组齿轮反了。', 'calm'), L('soren', '……你怎么一眼就看出来的？')],
        'gunner+nova': [L('gunner', '要帮忙吗？本小姐身手最灵活了！', 'smug'), L('nova', '她的意思是：她想钻进去玩。', 'calm')],
        'gunner+rin': [L('gunner', '本小姐身手最灵巧，钻进去修正合适！', 'smug'), L('rin', '你上次拆钟表，装完多出六个螺丝。', 'calm')],
      }),
      L('soren', '我叫索伦。我的师傅失踪了……她最后在找的，就是"铜衣客的星图"。'),
    ],
  },
  '铜衣客的传说': {
    title: '茶棚里的说书人', where: '暮阶星 · 外城茶棚', set: 'city2',
    steps: [
      K('storyteller', '话说很久以前，几个穿铜衣的客人从门里来，想把门打开回家——想听结局？先付茶钱。'),
      P({
        'lutia+gunner': [L('gunner', '吊胃口！本小姐最讨厌吊胃口了！', 'tsundere'), L('lutia', '……我想听。', 'calm')],
        'lutia+nova': [L('lutia', '铜衣客……是我们的前辈吗？', 'calm'), L('nova', '黄铜星盘。是我们的人。', 'serious')],
        'gunner+nova': [L('gunner', '付就付！本小姐倒要听听！', 'smug'), L('nova', '你确定不是想听完再赖账？', 'calm')],
        'gunner+rin': [L('gunner', '气人！竟然卡在关键处要钱！', 'tsundere'), L('rin', '给吧。你脸都快贴到茶壶上了。', 'calm')],
      }),
    ],
  },
  '天秤法庭': {
    title: '天秤法庭', where: '暮阶星 · 上城阶台', set: 'city2',
    steps: [
      K('mahe', '天秤法庭只问一件事：你们各自，舍得放下什么？'),
      P({
        'lutia+gunner': [L('lutia', '我放上去的，会是我真正舍得的东西。', 'resolute'), L('gunner', '……本小姐也舍得！大概。', 'tsundere')],
        'lutia+nova': [L('nova', '两边的分量要一样。', 'calm'), L('lutia', '我懂你的意思。', 'calm')],
        'gunner+nova': [L('gunner', '砝码？哼，本小姐的牌可重了！', 'smug'), L('nova', '重不重，秤说了算。', 'calm')],
        'gunner+rin': [L('gunner', '比谁更有魄力？本小姐绝不会输给你！', 'smug'), L('rin', '这是平秤，不是压垮对面。', 'calm')],
      }),
    ],
  },
  '拂晓会的招募': {
    title: '暗巷里的提灯人', where: '暮阶星 · 上城暗巷', set: 'city2',
    steps: [
      K('lampbearer', '铜衣客的后来人。拂晓会需要你们的星盘——夜面的人，几百年没见过太阳了。'),
      P({
        'lutia+gunner': [L('gunner', '听起来……也不像坏人？', 'worried'), L('lutia', '想法不坏。可强行开门，前辈们已经试过了。', 'resolute')],
        'lutia+nova': [L('nova', '他们想要的结果没错。方法错了。', 'serious'), L('lutia', '那我们得找到对的方法。', 'resolute')],
        'gunner+nova': [L('gunner', '要不要假装入会，打探一下？', 'smug'), L('nova', '……你演技太差。', 'calm')],
        'gunner+rin': [L('gunner', '我去当卧底！本小姐演坏人最像了！', 'smug'), L('rin', '你一紧张就爱转枪，三秒露馅。', 'calm')],
      }),
    ],
  },
  '祭司的祝福': {
    title: '祭司的祝福', where: '暮阶星 · 守阶祭司营外', set: 'city2',
    steps: [
      K('mahe', '我能替你们之中的一人祈一次福。秤的两端，由你们自己决定。'),
      P({
        'lutia+gunner': [L('gunner', '给露缇亚！她总是挡在前面。', 'tsundere'), L('lutia', '……菲尔也常常挡在我前面。', 'calm')],
        'lutia+nova': [L('lutia', '给诺瓦吧。', 'calm'), L('nova', '我算过了，给你收益更高。……不过我听你的。', 'smile')],
        'gunner+nova': [L('gunner', '当然是给本小姐！', 'smug'), L('nova', '嗯，给她。不然她会吵一路。', 'calm')],
        'gunner+rin': [L('gunner', '给凛吧！她那个环动不动就反噬，怪让人操心的。', 'tsundere'), L('rin', '……谢谢。那下回换你先挑。', 'happy')],
      }),
    ],
  },
  '失踪的灯匠师傅': {
    title: '机关迷宫', where: '暮阶星 · 改建遗迹', set: 'vault2',
    steps: [
      K('soren', '师傅留下的记号……就在这座机关迷宫里。我需要一个人进去，一个人在外面报方位。'),
      P({
        'lutia+gunner': [L('gunner', '我进去！你在外面喊我。', 'smug'), L('lutia', '我会一直喊。别走丢了。', 'calm')],
        'lutia+nova': [L('nova', '我在外面算路线。', 'calm'), L('lutia', '那我进去。你说往哪，我就往哪。', 'resolute')],
        'gunner+nova': [L('gunner', '星图师，你进去？', 'smug'), L('nova', '……你进去。你方向感是零，但你跑得快。', 'calm')],
        'gunner+rin': [L('gunner', '迷宫小菜一碟！本小姐靠直觉就能走穿！', 'smug'), L('rin', '你上次连观星庭食堂都走反。乖乖听我报路。', 'calm')],
      }),
    ],
  },
};

export default { act: 2, beats: { land, shop, chest, camp, bossPre, bossPost, worm }, events };
