/* 第一幕 · 翠澜星（设计：design/故事与第一幕_v2.md、第一幕_首领扩充_v1.md、地图事件_第一幕_v1.md）。
 * 口吻：露缇亚 沉稳认真；菲尔 活泼傲娇（自称"本小姐"）；诺瓦 天才、嘴上嫌麻烦、外冷内热；啾比 导航星盘，话多、爱报数。
 * 每个 P(...) 三种组合都要写（tools/run/test_story.mjs 校验）。K / NK = 精简档也保留的关键句。 */
import { L, K, N, NK, P, B, W, C, CUT, SET, T } from '../script.js';

const open = {
  title: '坠落', where: '翠澜星 · 坠落草原', set: 'path',
  steps: [
    T('第一幕 · 翠澜星', '星径勘探 · 第 37 次跃迁'),
    CUT('a1_path', '艾瑟拉观星庭，一次例行的星径勘探：两名星行者，一艘小型星舟，一只导航星盘「啾比」。', { set: 'path', k: 1 }),
    NK('第三次跃迁时，星径被什么东西从中间撕开了。'),
    CUT('a1_crash', '星舟坠进一片陌生的草原，冒着烟。', { set: 'crash', k: 1 }),
    SET('crash'),
    W({ pair: 'gunner+rin' }, [W({ flag: 'rinBond', is: 'mended' }, [K('rin', '菲尔，手给我。', 'calm')], [K('gunner', '我的搭档……偏偏是你？', 'surprised'), L('rin', '能走吗？', 'calm')])]),
    W({ pair: 'lutia+rin' }, [K('lutia', '凛，环有没有伤到你？', 'worried'), L('rin', '没事。我能走。', 'calm')]),
    K('chubi', '啾、啾比——重启完成！两位星行者，生命体征……都还在！'),
    P({
      'lutia+gunner': [
        L('lutia', '……菲尔？能动吗？', 'worried'),
        L('gunner', '咳、咳——本小姐当然能动！刚才那一下只是……只是落地姿势不太优雅。', 'hurt'),
        L('lutia', '你的手在抖。', 'calm'),
        K('gunner', '那是冷的！……你呢，没摔坏吧？', 'tsundere'),
      ],
      'lutia+nova': [
        L('lutia', '诺瓦，醒醒。', 'worried'),
        L('nova', '……醒着。只是在算我们刚才掉了多高。', 'calm'),
        L('lutia', '结果呢？', 'calm'),
        K('nova', '高到不该活着。所以——运气不错。', 'smile'),
      ],
      'gunner+nova': [
        L('gunner', '喂！星图师！别装死！', 'surprised'),
        L('nova', '……你再晃一下，就真的要死了。', 'calm'),
        L('gunner', '哼，还会顶嘴，看来没事。', 'tsundere'),
        K('nova', '你也没事。不然你没这么吵。', 'calm'),
      ],
      'gunner+rin': [
        L('gunner', '咳咳——本小姐摔得这么帅，某块冰疙瘩都不扶一下？', 'tsundere'),
        L('rin', '刚才伸手了。你拍开的。', 'calm'),
        L('gunner', '那、那是你的手太冰了！冷得本小姐条件反射！', 'surprised'),
        K('rin', '嗯。声音这么响，骨头没断。', 'calm'),
      ],
    }),
    K('chubi', '坏消息：星门核心碎了。好消息：星盘还在我肚子里。更坏的消息——星图上，没有这个地方。'),
    P({
      'lutia+gunner': [
        L('gunner', '没有？什么叫没有！啾比你再好好找找！', 'surprised'),
        L('chubi', '啾……找了三遍了。'),
        K('lutia', '那就先活下去，再找回去的路。', 'resolute'),
        L('gunner', '……你说得这么平静，我都不好意思慌了。', 'tsundere'),
      ],
      'lutia+nova': [
        L('nova', '没有记录的星系。星径被撕开，不是事故。', 'serious'),
        L('lutia', '你是说，有东西把我们拉过来的？', 'surprised'),
        K('nova', '还不确定。确定之前，先别死。', 'calm'),
        L('lutia', '嗯。先活下去。', 'resolute'),
      ],
      'gunner+nova': [
        L('gunner', '那我们怎么回去？你不是星图师吗！', 'surprised'),
        K('nova', '星图师需要星图。现在我们有的，是一只会说话的星盘。', 'calm'),
        L('chubi', '啾！我很有用的！'),
        L('gunner', '……行吧。本小姐勉强相信你们俩。', 'tsundere'),
      ],
      'gunner+rin': [
        L('gunner', '连星图都没有？！这下可好，被困在荒郊野外陪大冰块喝风！', 'surprised'),
        L('rin', '放心。冻住前，我会先替你点把火。', 'calm'),
        K('gunner', '谁要你点火啊！本小姐自己浑身都是火气！', 'tsundere'),
        L('rin', '看出来了。离我半步，省得把雪烤化。', 'calm'),
      ],
    }),
    C('first', '星舟残骸还在冒烟。先做什么？', [
      { k: 'salvage', t: '先抢修物资', then: [
        P({
          'lutia+gunner': [L('lutia', '火势不大。趁现在把能用的搬出来。', 'resolute'), L('gunner', '搬东西这种活——好啦，本小姐力气大！', 'smug')],
          'lutia+nova': [L('lutia', '先把能用的东西搬出来。', 'resolute'), L('nova', '左舱。右舱的燃料管快撑不住了。', 'calm')],
          'gunner+nova': [L('gunner', '我去左边！快点快点！', 'happy'), L('nova', '右边有燃料管。……算了，跟着她。', 'calm')],
          'gunner+rin': [L('gunner', '重的放着本小姐来搬，你这冰块可别碎了！', 'smug'), L('rin', '我已经搬完两箱了。你还在叉腰。', 'calm')],
        }),
      ] },
      { k: 'disk', t: '先听星盘', then: [
        L('chubi', '啾……星盘在收一个很弱的信号。很旧，很远，频率是——艾瑟拉的。'),
        P({
          'lutia+gunner': [L('lutia', '艾瑟拉的？在这里？', 'surprised'), L('gunner', '说不定是救援！……对吧？', 'surprised')],
          'lutia+nova': [L('nova', '旧频段。至少几十年前的。', 'serious'), L('lutia', '记下它。我们迟早要找到它。', 'resolute')],
          'gunner+nova': [L('gunner', '有人比我们先到？', 'surprised'), L('nova', '或者，比我们先迷路。', 'serious')],
          'gunner+rin': [L('gunner', '听见没，艾瑟拉的信号！说不定是来接本小姐的！', 'happy'), L('rin', '几十年前的频段。真来接你，也太早了。', 'calm')],
        }),
      ] },
    ]),
    K('chubi', '还有一件事：草原尽头有一扇巨大的门。我的星盘……在对着它发热。'),
    P({
      'lutia+gunner': [K('lutia', '那就往门走。', 'resolute'), L('gunner', '走就走！谁先到谁赢！', 'happy')],
      'lutia+nova': [L('nova', '门的结构不是自然形成的。有人造了它。', 'serious'), K('lutia', '那就去问问它，怎么回家。', 'resolute')],
      'gunner+nova': [L('gunner', '一扇门！说不定一推就回家了！', 'happy'), K('nova', '……要是那么简单，这里就不会没有星图。', 'calm')],
      'gunner+rin': [L('gunner', '比赛谁先走到大门！输的人今晚不许板着脸！', 'smug'), K('rin', '你跑反了。门在东边。', 'calm')],
    }),
  ],
};

const shop = {
  title: '风铃商人', where: '翠澜星 · 牧风人商队', set: 'camp1',
  steps: [
    SET('camp1'),
    K('windTrader', '外来的星行者？天眼在你们来的那晚眨了眼。……要换东西，就拿亮的来。'),
    P({
      'lutia+gunner': [L('gunner', '亮的？本小姐的金币够不够亮？', 'smug'), L('windTrader', '够亮。风也喜欢亮的东西。'), L('lutia', '那就打扰了。', 'calm')],
      'lutia+nova': [L('nova', '"天眼"，是那扇门。', 'calm'), L('lutia', '他们看着我们来的。', 'calm'), L('windTrader', '整片草原都看着呢。')],
      'gunner+nova': [L('gunner', '他们管那扇门叫眼睛？好怪。', 'surprised'), L('nova', '对不认识的东西，人总要起个名字。', 'calm'), L('windTrader', '你们不也给自己的星盘起了名字？')],
      'gunner+rin': [L('gunner', '要亮的？本小姐的金币跟焰弹一样亮闪闪！', 'smug'), L('rin', '霜晶也亮。而且不会把摊子点着。', 'calm'), L('gunner', '喂！谁在摊子上开过枪了！', 'tsundere')],
    }),
    L('chubi', '啾！我的名字是自己挑的！'),
  ],
};

const chest = {
  title: '另一艘星舟', where: '翠澜星 · 星舟残骸', set: 'wreck',
  steps: [
    W({ pair: 'gunner+rin' }, [K('gunner', '这串封存编号……第七训练厅？', 'surprised'), L('rin', '先收好。', 'worried')]),
    W({ pair: 'lutia+rin' }, [K('lutia', '这张监护登记表上，是我的签名。', 'surprised')]),
    CUT('a1_wreck', '草丛里半埋着一艘星舟。船身上褪色的徽记——是观星庭的。', { set: 'wreck', k: 1 }),
    P({
      'lutia+gunner': [L('gunner', '这、这是我们的船？', 'surprised'), L('lutia', '不是我们的。比我们的旧得多。', 'worried')],
      'lutia+nova': [L('lutia', '观星庭的徽记……', 'surprised'), L('nova', '老型号。至少早了两代。', 'serious')],
      'gunner+nova': [L('gunner', '诺瓦！是艾瑟拉的船！', 'surprised'), L('nova', '我看见了。……别乱碰，先看日志。', 'serious')],
      'gunner+rin': [L('gunner', '这船比本小姐的脾气还老旧，一碰不会散架吧？', 'surprised'), L('rin', '比你脾气安静多了。手别乱戳。', 'calm')],
    }),
    L('chubi', '舰载日志……还能读出一段。'),
    K('disk', '"……第 3 次跃迁失败。我们把坐标留在这里，给后来的人。"'),
    P({
      'lutia+gunner': [K('lutia', '我们不是第一批迷失在这里的人。', 'resolute'), L('gunner', '那他们……后来去哪了？', 'worried'), L('lutia', '我们会找到答案的。', 'calm')],
      'lutia+nova': [K('nova', '我们不是第一批。', 'serious'), L('lutia', '他们留下坐标，是希望有人接着走下去。', 'resolute'), L('nova', '那就接着走。', 'calm')],
      'gunner+nova': [K('gunner', '原来……我们不是第一批。', 'worried'), L('nova', '"给后来的人"。他们在等我们。', 'calm'), L('gunner', '哼，那本小姐可不能让前辈失望。', 'tsundere')],
      'gunner+rin': [K('gunner', '前辈都留了坐标，本小姐可不能输给他们！', 'smug'), L('rin', '那先把你顺手揣走的零件放回去。', 'calm'), L('gunner', '那叫战术回收！懂不懂啊！', 'tsundere')],
    }),
    W({ pick: 'a1.open#first', is: 'disk' }, [L('chubi', '啾——落地时星盘收到的旧信号，就是这艘船发的！')]),
  ],
};

const camp = {
  title: '天眼前的最后一夜', where: '翠澜星 · 虫洞门前的牧风人营地', set: 'camp1',
  steps: [
    SET('camp1'),
    W({ pair: 'gunner+rin' }, [W({ flag: 'rinBond', is: 'rift' }, [K('gunner', '那晚我冻了一夜。你连一句话都没留。', 'worried'), L('rin', '……嗯。', 'hurt')])]),
    W({ pair: 'lutia+rin' }, [K('rin', '不用每天查环。', 'calm'), L('lutia', '规定。……也是我想看。', 'calm')]),
    L('windElder', '外来的孩子，坐吧。明天，你们就要站到天眼底下了。'),
    B({
      B1: [K('windElder', '天眼前那位白色的守卫，几百年都没动过。这几天，它的心口亮了。')],
      B1b: [K('windElder', '今晚天上的风不对。苍翼在门前盘旋了一整天，角上的风铃一直在响。')],
      B1c: [K('windElder', '菌林在发烧。孢子都在往门前飘，像是有谁在叫它们。')],
      default: [K('windElder', '门醒了。守着门的东西，也醒了。')],
    }),
    L('windElder', '它不是恶。它只是……很久没见过外来的线。'),
    P({
      'lutia+gunner': [
        L('gunner', '喂，露缇亚。你就一点都不怕？', 'worried'),
        L('lutia', '怕。可是你在旁边吵吵闹闹的，我就没空怕了。', 'happy'),
        L('gunner', '……这算夸我还是骂我？', 'tsundere'),
        K('lutia', '算谢谢你。', 'calm'),
        L('gunner', '哼。明天本小姐打头阵。', 'smug'),
      ],
      'lutia+nova': [
        L('lutia', '你在算什么？', 'calm'),
        L('nova', '明天的胜率。', 'calm'),
        L('lutia', '多少？', 'calm'),
        K('nova', '我不告诉你。告诉你，你会更拼命。', 'smile'),
        L('lutia', '……那你就站在我后面，帮我把它算高一点。', 'resolute'),
      ],
      'gunner+nova': [
        L('gunner', '星图师，回去以后你第一件事想干嘛？', 'calm'),
        L('nova', '睡觉。', 'calm'),
        L('gunner', '无聊！', 'tsundere'),
        L('nova', '……然后，把这片星系画进观星庭的星图里。', 'smile'),
        K('gunner', '那本小姐要在旁边签名。这一路可是我护着你的。', 'smug'),
      ],
      'gunner+rin': [
        L('gunner', '喂，别光盯着火发呆，明天打完你打算请本小姐吃什么？', 'smug'),
        L('rin', '冰沙。', 'calm'),
        L('gunner', '谁要在草原上吃冰沙啊！我要烤肉，加双倍辣！', 'tsundere'),
        K('rin', '……行。那明天别先倒下。', 'happy'),
        L('gunner', '切，本小姐连头发丝都不会少一根！', 'smug'),
      ],
    }),
    L('chubi', '啾。睡吧。我守夜——我又不用睡觉。'),
  ],
};

const bossPre = {
  title: '天眼之下', where: '翠澜星 · 虫洞门', set: 'gate1',
  steps: [
    SET('gate1'),
    B({
      B1: [K('boss', '……星盘。识别。外来的线。……封门。'), L('chubi', '它、它在跟我的星盘说话！')],
      B1b: [K('boss', '（四翼压下狂风，角上的风铃一齐炸响）'), L('chubi', '苍翼的身体里全是门的能量……它停不下来！')],
      B1c: [K('boss', '（伞盖缓缓张开，孢丝像呼吸一样起伏）……回……去……'), L('chubi', '整片菌林的星辉，都被它吸过来了！')],
      default: [K('boss', '……外来的线。止步。')],
    }),
    P({
      'lutia+gunner': [K('lutia', '菲尔，跟紧我。', 'resolute'), K('gunner', '是你跟紧我！', 'smug')],
      'lutia+nova': [K('nova', '我数到三。', 'serious'), K('lutia', '不用数。我知道你什么时候出手。', 'resolute')],
      'gunner+nova': [K('gunner', '星图师，算好了没？', 'smug'), K('nova', '算好了。你往前，我收尾。', 'serious')],
      'gunner+rin': [K('gunner', '大冰块，别把本小姐的火顺手冻灭了！', 'smug'), K('rin', '你准头够的话，就撞不到我的剑。', 'resolute')],
    }),
  ],
};

const bossPost = {
  title: '门让开了', where: '翠澜星 · 虫洞门', set: 'gate1',
  steps: [
    SET('gate1'),
    B({
      B1: [N('伊瑟心口的光慢慢暗下来。悬浮的肢体一节一节落回原位，像是终于放下了什么。'), L('boss', '……线。……两股。……放行。')],
      B1b: [N('苍翼收起四翼，落在浮岩上。风铃不再乱响了。'), L('windElder', '它只是累了。我们会把它送回浮岩之巅。')],
      B1c: [N('孢冠的伞盖收拢，菌林的荧光一点点恢复成柔和的样子。'), L('chubi', '孢子……都散开了。它睡着了。')],
      default: [N('守门者安静下来。')],
    }),
    P({
      'lutia+gunner': [L('gunner', '赢、赢了……？本小姐赢了！', 'happy'), L('lutia', '是我们赢了。', 'happy')],
      'lutia+nova': [L('lutia', '……结束了？', 'calm'), L('nova', '这一段结束了。', 'smile')],
      'gunner+nova': [L('gunner', '看见没？本小姐那一枪！', 'smug'), L('nova', '看见了。打偏了，不过角度刚好。', 'smile')],
      'gunner+rin': [L('gunner', '哈！看见没，最后一枪是本小姐收的尾！', 'happy'), L('rin', '嗯。因为我把路先替你冻平了。', 'happy')],
    }),
    K('chubi', '啾！门里飘出来一段星图——是回家的路，第一段！'),
  ],
};

const worm = {
  title: '天眼睁开', where: '翠澜星 · 虫洞门', set: 'gate1',
  steps: [
    CUT('a1_gateOpen', '合体技的光打进门心。虫洞门第一次，为外来的人睁开。', { set: 'gate1', k: 1 }),
    CUT('a1_skyEye', '远处，牧风人举起风铃。他们说：天眼认得你们了。', { set: 'gate1' }),
    K('chubi', '归途星图，第一段解析完成！下一段……在门的那一头。'),
    P({
      'lutia+gunner': [L('lutia', '走吧。', 'resolute'), L('gunner', '这次换本小姐先跳！', 'smug')],
      'lutia+nova': [L('nova', '星径稳定。可以跳。', 'calm'), L('lutia', '一起。', 'resolute')],
      'gunner+nova': [L('gunner', '一、二——', 'happy'), L('nova', '……不用数，跳。', 'smile')],
      'gunner+rin': [L('gunner', '这次不许走散！抓住本小姐的衣角也行！', 'tsundere'), L('rin', '抓手腕比较牢。跳吧。', 'resolute')],
    }),
    CUT('a1_path', '两人跃入星径。', { set: 'path', k: 1 }),
  ],
};

/* —— 事件里的 NPC 对话（按事件名匹配，只加演出；规则在 src/run/events.js）—— */
const events = {
  '迷路的牧风人孩子': {
    title: '风把我吹丢了', where: '翠澜星 · 牧风人营地', set: 'camp1',
    steps: [
      K('windChild', '风把我吹丢了……阿妈的风铃，你们听见了吗？'),
      P({
        'lutia+gunner': [L('lutia', '别怕。我们帮你找。', 'calm'), L('gunner', '喂，别哭了……本小姐最怕小孩哭了。', 'tsundere')],
        'lutia+nova': [L('lutia', '你记得是从哪边来的吗？', 'calm'), L('nova', '风从东边来。往东找。', 'calm')],
        'gunner+nova': [L('gunner', '真麻烦……喂，你叫什么名字？', 'tsundere'), L('nova', '先别问名字。先问风铃的声音从哪来。', 'calm')],
        'gunner+rin': [L('gunner', '别哭啦，你看旁边这个姐姐，再哭她要冻成冰雕了！', 'tsundere'), L('rin', '我只是在听风铃声。东边。', 'calm')],
      }),
    ],
  },
  '啾比的故障': {
    title: '啾比冒烟了', where: '星径途中', set: 'path',
    steps: [
      K('chubi', '啾——啾啾——检测到、检测到……我、我好像在冒烟？'),
      P({
        'lutia+gunner': [L('gunner', '喂喂喂！别冲着我的牌冒烟！', 'surprised'), L('lutia', '啾比，慢点……会烫到的。', 'worried')],
        'lutia+nova': [L('lutia', '诺瓦，它这样正常吗？', 'worried'), L('nova', '……我没写过这个程序。随它吧。', 'calm')],
        'gunner+nova': [L('gunner', '星图师！你的星盘坏了！', 'surprised'), L('nova', '它不是我的。……它也没坏，只是在长东西。', 'serious')],
        'gunner+rin': [L('gunner', '快快快！大冰块，给啾比降个温！', 'surprised'), L('rin', '冻坏了你负责修？', 'calm')],
      }),
      L('chubi', '啾！我感觉……我好像多学会了一点东西？'),
    ],
  },
  '天眼的低语': {
    title: '星盘收到的信号', where: '翠澜星 · 织星者外环', set: 'gate1',
    steps: [
      L('chubi', '星盘收到一段异常信号……从门里来的。'),
      K('disk', '"……线……松了……谁……在……拉……"'),
      P({
        'lutia+gunner': [L('gunner', '鬼、鬼故事？', 'surprised'), L('lutia', '不。是有人在求救。', 'resolute')],
        'lutia+nova': [L('nova', '编码很古老。比艾瑟拉的星门还古老。', 'serious'), L('lutia', '你解得开吗？', 'calm')],
        'gunner+nova': [L('gunner', '听着就头疼。要听你听。', 'tsundere'), L('nova', '……我听。你帮我挡着点。', 'calm')],
        'gunner+rin': [L('gunner', '喂，阴森森的，你不会真信这是鬼吧？', 'surprised'), L('rin', '我不信。但你的枪口在抖。', 'calm')],
      }),
    ],
  },
};

export default { act: 1, beats: { open, shop, chest, camp, bossPre, bossPost, worm }, events };
