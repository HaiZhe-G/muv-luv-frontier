// 个人/机体特性池（SPEC §2.3 / 讨论稿 08 §8、09 §3.5 精选 90 条）
// rarity ∈ 普通/稀有/金/传说/负面；tag 为领域标签
// effects 只使用 SPEC §2.3 的效果原子：stat / res / stress / fatigue / repair / data / injury / trait / flag
// 数值口径：stat 为 N 点加值；stress/fatigue 为百分比点；res 为资源增减
// score：1—100 特性评分（按 rarity + 效果强度；负面特性低分，供 tooltip / rating 使用）
import { rng, weightedPick } from '../core/util.js';

export const traits = [
  // ── 射击 ──
  {
    id: 'T-001', name: '弹着观测', rarity: '普通', tag: '射击', score: 32,
    desc: '用曳光弹修正自己弹道的老手。同一条弹道，他第二次一定打得更准。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-002', name: '提前量直觉', rarity: '稀有', tag: '射击', score: 56,
    desc: '看机体姿态就能算出提前量。移动中的兵士级在他眼里像慢放的靶。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-004', name: '长点射', rarity: '普通', tag: '射击', score: 32,
    desc: '弹链不空，火力不断。比起精度，他更相信密度。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-005', name: '火力管制', rarity: '稀有', tag: '指挥', score: 55,
    desc: '把弹幕当乐谱指挥。坐在火力管制席上时，整条防线的节奏由他决定。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }]
  },
  {
    id: 'T-006', name: '弹幕缝补', rarity: '稀有', tag: '射击', score: 58,
    desc: '打空的那一发，下一发补回来。他从不允许同一条缝存在两次。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-007', name: '破甲弹道', rarity: '稀有', tag: '射击', score: 58,
    desc: '知道甲壳的缝在哪里。要塞级与突进级在他面前都像被拆开过。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-009', name: '弹药管理', rarity: '普通', tag: '射击', score: 34,
    desc: '不会在最后一发卡壳。他清楚每一匣弹该在什么时候打光。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-010', name: '冷枪', rarity: '稀有', tag: '射击', score: 62,
    desc: '第一枪最安静，也最贵。他往往一枪就把对方的指挥集群打哑。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-011', name: '三连射', rarity: '稀有', tag: '射击', score: 60,
    desc: '三发一个点。别人打一个弹着区，他打一个弹着孔。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-013', name: '狙击手呼吸', rarity: '稀有', tag: '射击', score: 65,
    desc: '心跳两拍之间扣扳机。他能在机体失速的瞬间把弹道修正过来。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-014', name: '破片预判', rarity: '普通', tag: '射击', score: 33,
    desc: '知道它们会从哪片废墟涌出来。预先打好的引信，比事后补的枪更值钱。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-015', name: '速射本能', rarity: '稀有', tag: '射击', score: 61,
    desc: '手比脑子快。连续命中之后，他的射击节奏反而更稳。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-016', name: '重炮校射', rarity: '稀有', tag: '射击', score: 57,
    desc: '一发校射，一发命中。重火力手席位上，他从不浪费第二发。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-018', name: '座舱瞄准', rarity: '普通', tag: '射击', score: 26,
    desc: '只盯着瞄准线，别的都不看。视野窄是他的代价，也是他的准星。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'stat', stat: 'SNS', value: -1 }]
  },
  {
    id: 'T-021', name: '穿甲燃烧弹', rarity: '稀有', tag: '射击', score: 59,
    desc: '装甲后面也是肉。他的弹链里永远压着一半燃烧弹。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-022', name: '压制射击', rarity: '稀有', tag: '指挥', score: 56,
    desc: '弹幕压得对方抬不起头。压制成立时，他的声音会出现在所有人的频道里。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }]
  },
  {
    id: 'T-024', name: '单发决胜', rarity: '金', tag: '射击', score: 78,
    desc: '一枪定胜负。王牌教官说过：真正的射手，每一场只需要一次机会。',
    effects: [{ type: 'stat', stat: 'PWR', value: 2 }]
  },
  // ── 近战 ──
  {
    id: 'T-027', name: '白刃突入', rarity: '普通', tag: '近战', score: 30,
    desc: '先冲进去，再想怎么活。近战偏好者的第一课。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-028', name: '长刀重心', rarity: '稀有', tag: '近战', score: 54,
    desc: '刀尖比刀柄更懂重心。他挥出的每一刀都落在甲壳最薄的那条线上。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-029', name: '短刀贴身', rarity: '普通', tag: '近战', score: 31,
    desc: '贴到怀里，它的大颚就没用了。短刀比长刀更考验胆子。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-030', name: '斩铁', rarity: '稀有', tag: '近战', score: 57,
    desc: '一刀两断，断的是关节。要塞级的背甲挡不住他找缝的那一刀。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-031', name: '拔刀术', rarity: '稀有', tag: '近战', score: 55,
    desc: '拔刀比眨眼快。帝国剑术的第一式，也是最后式。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-032', name: '二刀流', rarity: '金', tag: '近战', score: 82,
    desc: '一手长刀，一手短刀。剑术师范把两把刀的距离感教成了一个人的本能。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-033', name: 'Blade Edge 习惯', rarity: '稀有', tag: '近战', score: 53,
    desc: '用肩甲和头冠去切，不浪费动作。刃化装甲在他身上不是装备，是器官。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'T-163', name: '帝国刀术', rarity: '稀有', tag: '近战', score: 54,
    desc: '一刀入魂。帝国卫士的刀法讲究以最小的动作换最大的断面。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-180', name: '战车级群杀', rarity: '稀有', tag: '近战', score: 55,
    desc: '一脚一个。战车级的集群冲击在近战老手眼里，只是一排会动的靶。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  // ── 机动 ──
  {
    id: 'T-035', name: '突进惯性', rarity: '稀有', tag: '机动', score: 54,
    desc: '冲起来就停不下。成为突入单位之后，他的速度反而变成优势。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'T-049', name: '矢量推力感', rarity: '普通', tag: '机动', score: 33,
    desc: '用腰而不是用手去转弯。把机体当成身体的延伸，而不是一台机器。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'T-051', name: '低空机动', rarity: '稀有', tag: '机动', score: 53,
    desc: '贴着天花板飞。城市与巢穴的低空，是他熟悉的地形。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'T-055', name: '空间把握', rarity: '稀有', tag: '机动', score: 55,
    desc: '闭着眼也知道墙在哪。突入巢穴深处时，他从不撞上承重柱。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'T-066', name: '空战本能', rarity: '金', tag: '机动', score: 83,
    desc: '天空才是他熟悉的地形。轨道降下与空中战里，他比所有人早半步进入状态。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'T-155', name: '轨道降下经验', rarity: '稀有', tag: '身份', score: 50,
    desc: '从天上掉下来过的人。落地那一刻的冲击，他已经学会了怎么卸掉。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  // ── 防御 ──
  {
    id: 'T-067', name: '盾构本能', rarity: '稀有', tag: '防御', score: 50,
    desc: '把机体当成一面墙。盾卫机不是被动挨打，是主动选择被打的位置。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'T-069', name: '八分钟余烬', rarity: '传说', tag: '防御', score: 90,
    desc: '八分钟之后，还活着。第一次击坠判定时，他会比任何人都更晚放弃。',
    effects: [{ type: 'repair', value: 20 }]
  },
  {
    id: 'T-078', name: '断臂继续', rarity: '稀有', tag: '防御', score: 52,
    desc: '少一条胳膊也能扣扳机。重伤对他而言只是多了一道勋章。',
    effects: [{ type: 'stress', value: -6 }]
  },
  {
    id: 'T-085', name: '钢之意志', rarity: '金', tag: '心理', score: 80,
    desc: '压不垮的人。压力越接近上限，他的呼吸反而越平稳。',
    effects: [{ type: 'stress', value: -10 }]
  },
  // ── 指挥 ──
  {
    id: 'T-087', name: '编队指挥', rarity: '稀有', tag: '指挥', score: 55,
    desc: '一句话让全队同频。他在指挥席上，执行效率会自己上涨。',
    effects: [{ type: 'stat', stat: 'EXE', value: 1 }]
  },
  {
    id: 'T-090', name: '反制读心', rarity: '稀有', tag: '指挥', score: 57,
    desc: '先看牌，再出牌。他总能比对手早一次交火做出决定。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }]
  },
  {
    id: 'T-096', name: '撤退指挥', rarity: '金', tag: '指挥', score: 73,
    desc: '活着回去才算赢。撤退命令下达时，整支部队的脚步会变得更快。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  // ── 侦察 ──
  {
    id: 'T-107', name: '电子干扰', rarity: '稀有', tag: '侦察', score: 54,
    desc: '让他们的频道全是雪花。看不见的电磁频谱，也是战场。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'T-108', name: 'BETA 嗅觉', rarity: '稀有', tag: '侦察', score: 68,
    desc: '闻到甲壳下的味道。BETA 的集群还没露头，他已经标好了坐标。',
    effects: [{ type: 'stat', stat: 'SNS', value: 2 }]
  },
  {
    id: 'T-115', name: '激光预警', rarity: '稀有', tag: '侦察', score: 56,
    desc: '光比声音快，但预警比光快。激光级锁定前一秒，他会把全队按进掩体。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  // ── 心理/团队 ──
  {
    id: 'T-121', name: '老兵直觉', rarity: '稀有', tag: '心理', score: 60,
    desc: '知道什么时候该退半步。那不是怯懦，是活得够久的人才会有的判断。',
    effects: [{ type: 'stress', value: -8 }]
  },
  {
    id: 'T-124', name: '血气', rarity: '稀有', tag: '心理', score: 48,
    desc: '越疼越来劲。代价是准头，收获是让对面先怕。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }, { type: 'stat', stat: 'ACC', value: -1 }]
  },
  {
    id: 'T-139', name: '编队之友', rarity: '普通', tag: '团队', score: 35,
    desc: '跟熟人一起打，手不抖。有些默契不需要通信频道。',
    effects: [{ type: 'stat', stat: 'EXE', value: 1 }]
  },
  {
    id: 'T-146', name: '部队偶像', rarity: '普通', tag: '团队', score: 38,
    desc: '看到他就觉得能赢。偶像的作用不是鼓舞，是让每个人想起自己为什么还站着。',
    effects: [{ type: 'stress', value: -3 }]
  },
  {
    id: 'T-151', name: '五摄家血统', rarity: '传说', tag: '身份', score: 94,
    desc: '姓氏就是命令。帝国五摄家的血脉在军中意味着一种不讲道理的权威。',
    effects: [{ type: 'stat', stat: 'CMD', value: 2 }]
  },
  {
    id: 'T-152', name: '帝国之盾', rarity: '传说', tag: '身份', score: 93,
    desc: '脚下的土地不能丢。日本本土防卫战里，这个名字会让整条防线多站一个小时。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-158', name: '因果导体', rarity: '传说', tag: '身份', score: 99,
    desc: '世界的线在他手里打了个结。他偶尔会梦见自己已经死过一次——然后第二次活下来。',
    effects: [{ type: 'repair', value: 20 }, { type: 'stress', value: -8 }]
  },
  {
    id: 'T-200', name: '卫士之魂', rarity: '传说', tag: '身份', score: 92,
    desc: '八个字：守卫、前进、活着、回家。把这八个字做到的人，本身就是传说。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }, { type: 'stat', stat: 'EXE', value: 1 }]
  },
  {
    id: 'T-179', name: '障壁级对策', rarity: '稀有', tag: '射击', score: 58,
    desc: '打它关节的缝。障壁级的正面是无敌的，侧面不是。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'T-182', name: '要塞级猎手', rarity: '金', tag: '射击', score: 79,
    desc: '它的关节在下面。击破要塞级的战功，是用几十条人命换来的经验。',
    effects: [{ type: 'stat', stat: 'PWR', value: 2 }]
  },
  // ── 负面 ──
  {
    id: 'T-025', name: '弹壳堆积', rarity: '负面', tag: '射击', score: 12,
    desc: '弹壳堆到脚踝，手也慢了。连续作战会磨掉一个射手最宝贵的那零点几秒。',
    effects: [{ type: 'stat', stat: 'ACC', value: -1 }]
  },
  {
    id: 'T-039', name: '刀身冷却', rarity: '负面', tag: '近战', score: 12,
    desc: '刀红了，手也烫了。连续近战之后，他的刀会先于身体发出警告。',
    effects: [{ type: 'stat', stat: 'PWR', value: -1 }]
  },
  {
    id: 'T-048', name: '拔刀延迟', rarity: '负面', tag: '近战', score: 12,
    desc: '手腕记得疼。旧伤让他的第一刀总比别人慢半拍。',
    effects: [{ type: 'stat', stat: 'ACC', value: -1 }]
  },
  {
    id: 'T-060', name: '独走癖', rarity: '负面', tag: '机动', score: 10,
    desc: '一个人飞得更快，也更容易死。编队里的他像一根拔不掉的刺。',
    effects: [{ type: 'stat', stat: 'CMD', value: -1 }]
  },
  {
    id: 'T-065', name: '疲劳积累', rarity: '负面', tag: '机动', score: 11,
    desc: '腿比脑子先累。连续出击三场之后，他的机动会开始走形。',
    effects: [{ type: 'stat', stat: 'MOB', value: -1 }]
  },
  {
    id: 'T-073', name: '旧伤', rarity: '负面', tag: '防御', score: 10,
    desc: '阴天会疼。医学上它已经痊愈，身体却不同意。',
    effects: [{ type: 'stat', stat: 'MOB', value: -1 }]
  },
  {
    id: 'T-104', name: '战场抗命', rarity: '负面', tag: '指挥', score: 8,
    desc: '他有自己的想法。命令传到他这里时，总会先被过滤一遍。',
    effects: [{ type: 'stat', stat: 'CMD', value: -1 }]
  },
  {
    id: 'T-122', name: '恐慌', rarity: '负面', tag: '心理', score: 6,
    desc: '枪一响就想跑。那不是懦弱，是身体先记住了上一次的爆炸。',
    effects: [{ type: 'stress', value: 8 }]
  },
  {
    id: 'T-123', name: '白刃恐惧', rarity: '负面', tag: '心理', score: 9,
    desc: '刀光一闪就手软。近身战对他而言，是必须被拖过去的门槛。',
    effects: [{ type: 'stat', stat: 'PWR', value: -1 }]
  },
  {
    id: 'T-128', name: '战斗疲劳', rarity: '负面', tag: '心理', score: 10,
    desc: '打到后面，手会抖。第 3 次交火之后，他的准头会先崩。',
    effects: [{ type: 'stat', stat: 'ACC', value: -1 }]
  },
  {
    id: 'NG-01', name: '战场休克', rarity: '负面', tag: '心理', score: 4,
    desc: '耳朵里一直是那声爆炸。惨败之后，他的指挥频道里只剩下杂音。',
    effects: [{ type: 'stress', value: 10 }, { type: 'stat', stat: 'CMD', value: -1 }]
  },
  {
    id: 'NG-05', name: '酗酒', rarity: '负面', tag: '心理', score: 7,
    desc: '一杯下去就不想了。问题是第二天早上，手还是会抖。',
    effects: [{ type: 'stat', stat: 'ACC', value: -1 }, { type: 'stress', value: 5 }]
  },
  {
    id: 'NG-08', name: '视线恐惧', rarity: '负面', tag: '指挥', score: 9,
    desc: '所有人都在看他。被指定为指挥者时，他会本能地想躲开那些目光。',
    effects: [{ type: 'stat', stat: 'CMD', value: -1 }]
  },
  // ── 机体特性（MT 系） ──
  {
    id: 'MT-02', name: '抗激光涂层', rarity: '稀有', tag: '机体', score: 52,
    desc: '涂层在激光照射下会发白、剥落，然后替你挡下第二发。整备班要为此多加班三天。',
    effects: [{ type: 'repair', value: 8 }]
  },
  {
    id: 'MT-03', name: '复合复眼传感器', rarity: '稀有', tag: '机体', score: 68,
    desc: '多光谱复眼把战场拆成十几个图层。F-22 与 F-14AN3 用它来定义“先看见”三个字。',
    effects: [{ type: 'stat', stat: 'SNS', value: 2 }]
  },
  {
    id: 'MT-04', name: '电子战套件', rarity: '稀有', tag: '机体', score: 55,
    desc: '吊舱一开，敌方指挥链就会开始怀疑自己。电磁权也是制空权的一部分。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'MT-05', name: '可变翼跳跃单元', rarity: '普通', tag: '机体', score: 36,
    desc: '机翼角度随速度变化，转场更快、落地更稳。一代机与二代机之间最直观的差距。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'MT-06', name: '前掠翼', rarity: '金', tag: '机体', score: 74,
    desc: '反着长的翅膀，正着飞的心。失速改出只需要一次交火，尾巴先于机头说话。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'MT-08', name: '副臂', rarity: '稀有', tag: '机体', score: 56,
    desc: '能向正后方开火的机械副臂。被夹击时，它把“背后”变成“正面”。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'MT-09', name: '头部线切器', rarity: '普通', tag: '机体', score: 35,
    desc: '保护主光学系统的同时能切钢缆。被兵士级抱住时，它是最后的刀。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'MT-10', name: '八分钟死亡', rarity: '普通', tag: '机体', score: 18,
    desc: '早期 F-4 的散热与供电撑不过八分钟。它教会了人类什么叫“珍贵的时间”。',
    effects: [{ type: 'res', key: 'PART', value: -15 }]
  },
  {
    id: 'MT-11', name: '高低搭配', rarity: '普通', tag: '机体', score: 30,
    desc: '廉价机与高端机混编，采购与维修都便宜。战争最终是后勤的算术。',
    effects: [{ type: 'res', key: 'CR', value: 400 }]
  },
  {
    id: 'MT-12', name: '重打击挂架', rarity: '稀有', tag: '机体', score: 60,
    desc: '为双座重打击任务加固的挂架与火控线路。多出来的每一个挂点，都是往敌人防线上钉的一颗钉子。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'MT-13', name: '极限轻量', rarity: '普通', tag: '机体', score: 33,
    desc: '拆掉一切能拆的东西。机动上去了，装甲薄了，卫士只能靠不被打中来活着。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'MT-17', name: '隐身修形', rarity: '稀有', tag: '机体', score: 56,
    desc: '雷达截面被压到一只鸟的大小。对 BETA 激光级无效，对人类同行非常有效。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'MT-18', name: 'Blade Edge Armor', rarity: '金', tag: '机体', score: 72,
    desc: '头冠、指尖与腿缘全部锐化。机体本身就是一件近战武器。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }]
  },
  {
    id: 'MT-20', name: 'AIM-54 挂架', rarity: '稀有', tag: '机体', score: 56,
    desc: '为不死鸟准备的专用挂架。一次齐射，能把整条走廊清空。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'MT-21', name: '相控阵雷达', rarity: '稀有', tag: '机体', score: 58,
    desc: '扫描不再需要转动天线。索敌与导弹引导同时进行，信息就是先手。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'MT-27', name: '限定器', rarity: '普通', tag: '机体', score: 22,
    desc: '把引擎与关节的极限锁死，换来寿命与维修的下降。粗暴运用也会被它温柔地接住。',
    effects: [{ type: 'stat', stat: 'MOB', value: -1 }, { type: 'res', key: 'CR', value: 300 }]
  },
  {
    id: 'MT-29', name: '量产型', rarity: '普通', tag: '机体', score: 28,
    desc: '零件通用、维修便宜。它存在的意义不是当英雄，而是让防线永远不会空。',
    effects: [{ type: 'res', key: 'CR', value: 300 }]
  },
  {
    id: 'MT-30', name: '指挥通信强化', rarity: '稀有', tag: '机体', score: 65,
    desc: '天线阵列同时加指挥力与执行力。编队里有一台这种机，所有人的命令都会变清楚。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }, { type: 'stat', stat: 'EXE', value: 1 }]
  },
  {
    id: 'MT-32', name: '全身刃', rarity: '金', tag: '机体', score: 84,
    desc: '四肢皆刃、战戟与臂刀。苏系与帝国机的近战哲学：没有不能砍的地方。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'stat', stat: 'PWR', value: 1 }]
  },
  {
    id: 'MT-33', name: '多用途平台', rarity: '普通', tag: '机体', score: 34,
    desc: '换装只需要一周。多用途意味着没有专精，也意味着永远有活干。',
    effects: [{ type: 'stat', stat: 'ANT', value: 1 }]
  },
  {
    id: 'MT-34', name: '高速突入', rarity: '普通', tag: '机体', score: 35,
    desc: '推进与贴地滑行是它的本能。从云层到巢穴口，只需要一次俯冲。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  },
  {
    id: 'MT-35', name: '重滞空', rarity: '稀有', tag: '机体', score: 48,
    desc: '油箱大、滞空久，代价是转身变慢。它适合守住一条线，不适合追一个目标。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }, { type: 'stat', stat: 'MOB', value: -1 }]
  },
  {
    id: 'MT-38', name: '反应装甲', rarity: '普通', tag: '机体', score: 30,
    desc: '爆炸反应块在命中瞬间炸开，把射流带偏。整备班每场都要重新贴一遍。',
    effects: [{ type: 'repair', value: 6 }]
  },
  {
    id: 'MT-39', name: '干扰弹', rarity: '稀有', tag: '机体', score: 54,
    desc: '箔条与热焰弹。对方索敌里会多出几十个不值得开火的假目标。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }]
  },
  {
    id: 'MT-40', name: '无改装余裕', rarity: '普通', tag: '机体', score: 14,
    desc: '每一克重量都被算计过。想加一件东西，就得先拆掉另一件。',
    effects: [{ type: 'res', key: 'CR', value: -300 }]
  },
  {
    id: 'MT-42', name: '驱动强化', rarity: '普通', tag: '机体', score: 36,
    desc: '引擎与腕关节经过强化，动作更干脆。维护工时也跟着涨。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }]
  }
];

/* ============================================================
 * 特性查询 / 新兵随机特性（供 createPilot 接线）
 * ========================================================== */

export const TRAIT_RARITIES = ['普通', '稀有', '金', '传说', '负面'];

/** 各稀有度的评分区间（用于校验 / tooltip 说明） */
export const TRAIT_SCORE_RANGE = Object.freeze({
  普通: [10, 50],
  稀有: [45, 75],
  金: [65, 90],
  传说: [85, 100],
  负面: [1, 25]
});

const TRAIT_MAP = new Map(traits.map(t => [t.id, t]));

/** 按 ID 取特性定义；找不到返回 null（UI 侧自会做占位） */
export function traitById(id) { return TRAIT_MAP.get(id) || null; }

/** 人物特性池（排除机体特性） */
export function personalTraitPool() {
  return traits.filter(t => t.tag !== '机体' && !String(t.id).startsWith('MT-'));
}

export function isRarePlus(t) {
  return !!t && (t.rarity === '稀有' || t.rarity === '金' || t.rarity === '传说');
}

/** 判定一组特性是否为“大奖”（含传说，或至少两条稀有及以上） */
export function isStartingJackpot(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(traitById).filter(Boolean);
  if (list.some(t => t.rarity === '传说')) return true;
  return list.filter(t => t.rarity === '稀有' || t.rarity === '金').length >= 2;
}

/**
 * 新兵随机特性的权重配置（§4.1）。
 * - countWeights：0/1/2/3 条的概率（合计 100）
 * - jackpotRate：约 2% 的“大奖”名额，保底 传说 或 双稀有
 * - negativeRate：普通抽取时抽到负面特性的概率
 * - rarityWeights：普通抽取的稀有度权重（传说权重极低，主要来源仍是 2% 大奖）
 */
export const STARTING_TRAIT_CONFIG = Object.freeze({
  countWeights: [35, 40, 20, 5],
  jackpotRate: 0.015,
  jackpotLegendaryRate: 0.55,
  negativeRate: 0.10,
  rarityWeights: Object.freeze({ 普通: 90.8, 稀有: 7.5, 金: 1.5, 传说: 0.2 })
});

const PERSONAL_POOL = personalTraitPool();
const POOL_BY_RARITY = TRAIT_RARITIES.reduce((m, r) => {
  m[r] = PERSONAL_POOL.filter(t => t.rarity === r);
  return m;
}, {});
const RARE_PLUS_POOL = [...POOL_BY_RARITY['稀有'], ...POOL_BY_RARITY['金'], ...POOL_BY_RARITY['传说']];

function pickFrom(state, pool, exclude) {
  if (!Array.isArray(pool) || !pool.length) return null;
  const avail = exclude && exclude.size ? pool.filter(t => !exclude.has(t.id)) : pool;
  if (!avail.length) return null;
  return avail[Math.floor(rng(state) * avail.length)];
}

function rollCount(state) {
  const w = STARTING_TRAIT_CONFIG.countWeights;
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng(state) * total;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return w.length - 1;
}

function rollNormalTrait(state, exclude, allowNegative) {
  if (allowNegative && rng(state) < STARTING_TRAIT_CONFIG.negativeRate) {
    const neg = pickFrom(state, POOL_BY_RARITY['负面'], exclude);
    if (neg) return neg;
  }
  const rarity = weightedPick(state, TRAIT_RARITIES, r => STARTING_TRAIT_CONFIG.rarityWeights[r] || 0);
  return pickFrom(state, POOL_BY_RARITY[rarity] || [], exclude) ||
    pickFrom(state, POOL_BY_RARITY['普通'], exclude);
}

/**
 * 为新兵随机 0—3 条个人特性 ID。
 * 由 number-dev 在 createPilot 里接线：`pilot.personal = rollStartingTraits(state, pilot)`。
 * 使用 state.rng 随机流，可存档 / 可复现；会跳过 pilot 已有的特性（便于重抽）。
 * @param {object} state 需要 state.rng
 * @param {object} [pilot] 新兵（用 preferred/personal 做去重）
 * @returns {string[]} 特性 ID 数组（长度 0—3，无重复）
 */
export function rollStartingTraits(state, pilot) {
  const st = state || {};
  const existing = new Set(Array.isArray(pilot && pilot.personal) ? pilot.personal : []);
  const picked = [];
  const count = Math.min(3, rollCount(st));
  const jackpot = rng(st) < STARTING_TRAIT_CONFIG.jackpotRate;

  if (jackpot) {
    const useLegendary = rng(st) < STARTING_TRAIT_CONFIG.jackpotLegendaryRate;
    const leg = useLegendary ? pickFrom(st, POOL_BY_RARITY['传说'], existing) : null;
    if (leg) { picked.push(leg.id); existing.add(leg.id); }
    // 双稀有路线；传说池被抽空 / 抽到双稀有分支时保底两条稀有及以上
    if (!leg) {
      while (picked.length < 2) {
        const rare = pickFrom(st, RARE_PLUS_POOL, existing);
        if (!rare) break;
        picked.push(rare.id); existing.add(rare.id);
      }
    }
    const target = Math.max(count, picked.length, 1);
    while (picked.length < Math.min(3, target)) {
      const t = rollNormalTrait(st, existing, false);
      if (!t) break;
      picked.push(t.id); existing.add(t.id);
    }
    return picked.slice(0, 3);
  }

  while (picked.length < count) {
    const t = rollNormalTrait(st, existing, true);
    if (!t) break;
    picked.push(t.id); existing.add(t.id);
  }
  return picked;
}
