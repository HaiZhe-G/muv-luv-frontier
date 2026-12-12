// 个人/机体特性池（SPEC §2.3 / 讨论稿 08 §8、09 §3.5 精选 90 条 + v4 机制特性 30 条）
// rarity ∈ 普通/稀有/金/传说/负面；tag 为领域标签
// effects 只使用 SPEC §2.3 的效果原子：stat / res / stress / fatigue / repair / data / injury / trait / flag
// 数值口径：stat 为 N 点加值；stress/fatigue 为百分比点；res 为资源增减
// score：1—100 特性评分（按 rarity + 效果强度；负面特性低分，供 tooltip / rating 使用）
//
// mechanics（v4 机制特性）：条件触发型特性用结构化字段描述，引擎由 js/sim/trait_effects.js 读取执行。
//   {
//     kind: 'firstStrike',   // trait_effects.js 内实现的行为类型（唯一键）
//     hook: 'engage',        // 引擎触发点：battle_start / engage / attack_success / defense_success /
//                            //   breakthrough / core_strike / unit_destroyed / damage /
//                            //   weekly_training / training_card / yellow_tile / base_repair / economy / event
//     timing: '战斗第 1 次交火',      // 触发时机（tooltip 展示）
//     condition: '担任进攻方且本场尚未交火', // 触发条件（tooltip 展示）
//     effect: '进攻成功率 +8pp、伤害 ×1.12', // 正面效果（tooltip 展示）
//     negative: '第 2 次交火起完全失效',      // 负面 / 限制（tooltip 展示）
//     scope: 'self',         // self / team / enemy / collection
//     params: { chance: 0.08, dmgMult: 1.12 } // 引擎实际使用的数值
//   }
// 机制特性同时保留 effects（基础小幅数值，供 rating/tooltip 数值条），
// 并在 desc 末尾带【机制】摘要，保证现有 tooltip 不改 UI 也能看到触发条件。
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
    desc: '手比脑子快。连续命中之后，他的射击节奏反而更稳。【机制】触发：进攻判定成功、结算伤害时；条件：担任进攻方且进攻成功；效果：本交火伤害 ×1.12；负面：进攻失败时无加成，也不提升防御。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }],
    mechanics: {
      kind: 'precisionStreak', hook: 'attack_success', scope: 'self',
      timing: '进攻判定成功、结算伤害时',
      condition: '担任进攻方且进攻判定成功',
      effect: '本交火伤害 ×1.12',
      negative: '进攻失败时无加成，也不提升防御',
      params: { dmgMult: 1.12 }
    }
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
    desc: '八分钟之后，还活着。第一次击坠判定时，他会比任何人都更晚放弃。【机制】触发：被击坠、进行生还判定时；条件：本机被击毁；效果：阵亡判定概率 ×0.5（更容易重伤生还）；负面：不减免被击坠前的伤害，重伤仍需康复。',
    effects: [{ type: 'repair', value: 20 }],
    mechanics: {
      kind: 'survivor', hook: 'crash', scope: 'self',
      timing: '被击坠、进行生还判定时',
      condition: '本机被击毁并进入两段生还判定',
      effect: '阵亡概率 ×0.5（更容易重伤生还）',
      negative: '不减免被击坠前的伤害；重伤仍需康复',
      params: { deathMult: 0.5 }
    }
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
    id: 'T-087', name: '编队指挥', rarity: '稀有', tag: '指挥', score: 62,
    desc: '一句话让全队同频。他在指挥席上，执行效率会自己上涨。【机制】触发：战斗开始时（整场光环）；条件：自身存活且在场；效果：本方全体单位 CMD +1（战斗中生效）；负面：只提升指挥属性，不提升火力与机动。',
    effects: [{ type: 'stat', stat: 'EXE', value: 1 }],
    mechanics: {
      kind: 'captain', hook: 'battle_start', scope: 'team',
      timing: '战斗开始时（整场光环）',
      condition: '自身存活且在场',
      effect: '本方全体单位 CMD +1（战斗中生效）',
      negative: '只提升指挥属性，不提升火力与机动',
      params: { cmdBonus: 1 }
    }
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
    id: 'T-107', name: '电子干扰', rarity: '稀有', tag: '侦察', score: 60,
    desc: '让他们的频道全是雪花。看不见的电磁频谱，也是战场。【机制】触发：战斗开始时（整场光环）；条件：自身存活且在场；效果：敌方战术等级 −1（整场）；负面：不降低敌方成功率，多台不叠加（上限 −1）。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }],
    mechanics: {
      kind: 'jammer', hook: 'battle_start', scope: 'enemy',
      timing: '战斗开始时（整场光环）',
      condition: '自身存活且在场',
      effect: '敌方战术等级 −1（整场）',
      negative: '不降低敌方成功率；多台不叠加（上限 −1）',
      params: { tlDebuff: 1 }
    }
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
    desc: '一个人飞得更快，也更容易死。编队里的他像一根拔不掉的刺。【机制】触发：每次交火结算时；条件：担任防御方；效果：防御成功率 −3pp（不服从队形）；负面：负面特性，进攻时无影响。',
    effects: [{ type: 'stat', stat: 'CMD', value: -1 }],
    mechanics: {
      kind: 'maverick', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '担任防御方',
      effect: '防御成功率 −3pp（不服从队形）',
      negative: '负面特性；进攻时无影响',
      params: { chance: -0.03 }
    }
  },
  {
    id: 'T-065', name: '疲劳积累', rarity: '负面', tag: '机动', score: 11,
    desc: '腿比脑子先累。连续出击三场之后，他的机动会开始走形。',
    effects: [{ type: 'stat', stat: 'MOB', value: -1 }]
  },
  {
    id: 'T-073', name: '旧伤', rarity: '负面', tag: '防御', score: 10,
    desc: '阴天会疼。医学上它已经痊愈，身体却不同意。【机制】触发：本场第 3 次交火起；条件：本场交火数 ≥ 3；效果：成功率 −2pp（旧伤在久战里发作）；负面：负面特性，短期交火无影响。',
    effects: [{ type: 'stat', stat: 'MOB', value: -1 }],
    mechanics: {
      kind: 'oldWound', hook: 'engage', scope: 'self',
      timing: '本场第 3 次交火起',
      condition: '本场交火数 ≥ 3',
      effect: '成功率 −2pp（旧伤在久战里发作）',
      negative: '负面特性；短期交火无影响',
      params: { minPitch: 2, chance: -0.02 }
    }
  },
  {
    id: 'T-104', name: '战场抗命', rarity: '负面', tag: '指挥', score: 8,
    desc: '他有自己的想法。命令传到他这里时，总会先被过滤一遍。',
    effects: [{ type: 'stat', stat: 'CMD', value: -1 }]
  },
  {
    id: 'T-122', name: '恐慌', rarity: '负面', tag: '心理', score: 6,
    desc: '枪一响就想跑。那不是懦弱，是身体先记住了上一次的爆炸。【机制】触发：队友被击毁后（本场持续）；条件：本场己方已有单位被击毁；效果：成功率 −2pp；负面：负面特性，队友未损失时无影响。',
    effects: [{ type: 'stress', value: 8 }],
    mechanics: {
      kind: 'panic', hook: ['unit_destroyed', 'engage'], scope: 'self',
      timing: '队友被击毁后（本场持续）',
      condition: '本场己方已有单位被击毁',
      effect: '成功率 −2pp',
      negative: '负面特性；队友未损失时无影响',
      params: { chance: -0.02 }
    }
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
  },
  // ── 机制特性 v4：战斗（条件触发，trait_effects.js 执行） ──
  {
    id: 'T-201', name: '逆境反击', rarity: '稀有', tag: '射击', score: 64,
    desc: '弹链见底、装甲冒烟的时候，他反而安静下来。残血不是终点，是扳机。【机制】触发：每次交火结算时；条件：自身 HP < 50% 且担任进攻方；效果：进攻成功率 +5pp、伤害 ×1.15；负面：防御方或满血时不生效。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }],
    mechanics: {
      kind: 'lastStand', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '自身 HP < 50% 且担任进攻方',
      effect: '进攻成功率 +5pp、伤害 ×1.15',
      negative: '担任防御方或 HP ≥ 50% 时不生效',
      params: { hpBelow: 0.5, chance: 0.05, chanceDef: 0.02, dmgMult: 1.15 }
    }
  },
  {
    id: 'T-202', name: '先手必胜', rarity: '金', tag: '机动', score: 78,
    desc: '开局第一枪决定后面十分钟的呼吸。他喜欢先把对方的节奏打乱。【机制】触发：战斗第 1 次交火；条件：担任进攻方且本场尚未交火；效果：进攻成功率 +8pp、伤害 ×1.12；负面：第 2 次交火起完全失效。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }],
    mechanics: {
      kind: 'firstStrike', hook: 'engage', scope: 'self',
      timing: '战斗第 1 次交火（首次交火）',
      condition: '担任进攻方且本场交火数为 0',
      effect: '进攻成功率 +8pp、伤害 ×1.12',
      negative: '第 2 次交火起完全失效（一次性）',
      params: { chance: 0.08, dmgMult: 1.12 }
    }
  },
  {
    id: 'T-203', name: '铁壁', rarity: '稀有', tag: '防御', score: 60,
    desc: '第一次冲击永远最重。他把最厚的装甲留给了那一秒。【机制】触发：每场战斗首次受到伤害时；条件：本场未触发过，对核心打击同样生效；效果：该次伤害 −35%（最低 1 点）；负面：每场仅一次，之后不再减伤。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }],
    mechanics: {
      kind: 'ironWall', hook: 'damage', scope: 'self',
      timing: '每场战斗首次受到伤害时',
      condition: '本场未触发过该机制（含核心打击）',
      effect: '该次伤害 ×0.65（最低 1 点）',
      negative: '每场仅一次，之后无减伤',
      params: { ratio: 0.65 }
    }
  },
  {
    id: 'T-204', name: '伏击专家', rarity: '稀有', tag: '防御', score: 63,
    desc: '等的就是它还手的瞬间。防御不是缩起来，是让对手先露出破绽。【机制】触发：防御判定成功、结算反击伤害时；条件：担任防御方且防御成功；效果：反击伤害 ×1.25；负面：防御失败或担任进攻方时无效。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }],
    mechanics: {
      kind: 'ambusher', hook: 'defense_success', scope: 'self',
      timing: '防御判定成功后结算反击伤害时',
      condition: '担任防御方且防御判定成功',
      effect: '反击伤害 ×1.25',
      negative: '防御失败或担任进攻方时无效',
      params: { dmgMult: 1.25 }
    }
  },
  {
    id: 'T-205', name: '诱饵大师', rarity: '稀有', tag: '指挥', score: 60,
    desc: '把一架当诱饵，换整条防线少挨一轮。他算得清这笔账。【机制】触发：每场首次被命中时；条件：己方仍有存活预备单位；效果：该次伤害的 45% 转移给预备单位；负面：预备单位实际承受伤害，无预备则失效。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }],
    mechanics: {
      kind: 'decoyMaster', hook: 'damage', scope: 'self',
      timing: '每场战斗首次被命中时',
      condition: '己方仍有存活预备单位且本场未触发过',
      effect: '该次伤害的 45% 转移给一名预备单位',
      negative: '预备单位实际承受等量伤害；无预备时失效',
      params: { ratio: 0.45 }
    }
  },
  {
    id: 'T-208', name: '幸运', rarity: '金', tag: '心理', score: 76,
    desc: '有些人的弹道就是会莫名偏半米。战友说那是运气，他说那是还没用完的命。【机制】触发：交火掷骰失败时；条件：本方本场尚未使用过重掷；效果：失败判定重掷一次并采用新结果；负面：每场仅一次，重掷仍可能失败。',
    effects: [{ type: 'stat', stat: 'EXE', value: 1 }],
    mechanics: {
      kind: 'lucky', hook: 'engage', scope: 'team',
      timing: '交火掷骰失败时',
      condition: '本方本场尚未使用过重掷',
      effect: '失败判定重掷一次，采用新结果',
      negative: '每场仅一次；重掷仍可能失败',
      params: { reroll: true }
    }
  },
  {
    id: 'T-209', name: '复仇', rarity: '稀有', tag: '心理', score: 62,
    desc: '频道里少了一个声音之后，他的射击节奏反而更稳。【机制】触发：队友被击毁后（本场持续）；条件：本场己方有单位被击毁；效果：进攻成功率 +5pp、伤害 ×1.12；负面：队友未被击毁时不触发，且不减免自身受到的伤害。',
    effects: [{ type: 'stress', value: -3 }],
    mechanics: {
      kind: 'revenge', hook: ['unit_destroyed', 'engage'], scope: 'self',
      timing: '队友被击毁后（本场持续）',
      condition: '本场己方已有单位被击毁',
      effect: '进攻成功率 +5pp、伤害 ×1.12',
      negative: '队友未被击毁时不触发；不减免自身伤害',
      params: { chance: 0.05, dmgMult: 1.12 }
    }
  },
  {
    id: 'T-210', name: '突击队长', rarity: '金', tag: '指挥', score: 79,
    desc: '他冲在最前面，也最清楚什么时候该把整条线压上去。【机制】触发：本方达成突破 / 核心打击时；条件：担任突破单位或核心打击执行者；效果：核心打击伤害 ×1.25，突破战果写入战报；负面：未达成突破时无效果，核心打击仍会承受反击。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }],
    mechanics: {
      kind: 'assaultLeader', hook: ['breakthrough', 'core_strike'], scope: 'self',
      timing: '本方达成突破 / 核心打击时',
      condition: '担任突破单位或核心打击执行者',
      effect: '核心打击伤害 ×1.25，突破战果写入战报',
      negative: '未达成突破时无效果；核心打击仍会承受反击',
      params: { coreDmgMult: 1.25 }
    }
  },
  {
    id: 'T-215', name: '反激光机动', rarity: '稀有', tag: '机动', score: 58,
    desc: '激光照射有半秒的预热。那半秒，就是他翻滚的窗口。【机制】触发：每次交火结算时；条件：敌方场上存在激光级或重激光级集群；效果：成功率 +4pp；负面：敌方无激光单位时不生效。',
    effects: [{ type: 'stat', stat: 'MOB', value: 1 }],
    mechanics: {
      kind: 'antiLaser', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '敌方场上存在激光级 / 重激光级集群',
      effect: '成功率 +4pp',
      negative: '敌方无激光单位时不生效',
      params: { chance: 0.04 }
    }
  },
  {
    id: 'T-216', name: '夜战专家', rarity: '稀有', tag: '侦察', score: 62,
    desc: '夜里看不见的东西，他靠声音和热源就能补全。【机制】触发：战斗开始时（整场光环）；条件：夜战环境（state.flags.nightBattle 或天气为夜）；效果：本方全程成功率 +6pp；负面：白天作战时完全无效。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }],
    mechanics: {
      kind: 'nightOwl', hook: 'battle_start', scope: 'team',
      timing: '战斗开始时（整场光环）',
      condition: '夜战环境（导航 / 天气判定为夜）',
      effect: '本方全程成功率 +6pp',
      negative: '白天作战时完全无效',
      params: { chance: 0.06 }
    }
  },
  {
    id: 'T-217', name: '联军协调', rarity: '金', tag: '团队', score: 74,
    desc: '把三种语言、四套战术手册拧成一条命令。多国部队里，这种人比王牌值钱。【机制】触发：战斗开始时（整场光环）；条件：出战名单包含 ≥3 个国家；效果：本方全程成功率 +3pp；负面：单一国家部队无加成。',
    effects: [{ type: 'stat', stat: 'CMD', value: 1 }],
    mechanics: {
      kind: 'coalitionAce', hook: 'battle_start', scope: 'team',
      timing: '战斗开始时（整场光环）',
      condition: '出战名单包含 ≥3 个国家',
      effect: '本方全程成功率 +3pp',
      negative: '单一国家部队无加成',
      params: { chance: 0.03, minNations: 3 }
    }
  },
  {
    id: 'T-218', name: '死守', rarity: '稀有', tag: '防御', score: 61,
    desc: '没有预备队了。那就用最后一排人把阵地钉在地上。【机制】触发：每次交火结算时；条件：担任防御方且无存活预备单位；效果：防御成功率 +6pp；负面：有预备队时无加成。',
    effects: [{ type: 'stat', stat: 'SNS', value: 1 }],
    mechanics: {
      kind: 'holdLine', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '担任防御方且无存活预备单位',
      effect: '防御成功率 +6pp',
      negative: '有预备队时无加成',
      params: { chance: 0.06 }
    }
  },
  {
    id: 'T-219', name: '破釜沉舟', rarity: '稀有', tag: '心理', score: 67,
    desc: '退路被自己炸掉之后，扣扳机的手就不会再犹豫。【机制】触发：每次交火结算时；条件：自身 HP < 40% 且无存活预备单位；效果：造成伤害 ×1.2；负面：有预备或 HP ≥ 40% 时无加成。',
    effects: [{ type: 'stat', stat: 'PWR', value: 1 }],
    mechanics: {
      kind: 'desperate', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '自身 HP < 40% 且无存活预备单位',
      effect: '造成伤害 ×1.2',
      negative: '有预备或 HP ≥ 40% 时无加成',
      params: { hpBelow: 0.4, dmgMult: 1.2 }
    }
  },
  {
    id: 'T-221', name: '老兵节奏', rarity: '普通', tag: '心理', score: 42,
    desc: '前两轮先摸清对手的节奏，第三轮开始，他按自己的拍子打。【机制】触发：本场第 3 次交火起；条件：本场交火数 ≥ 3；效果：成功率 +2pp；负面：前两次交火无加成。',
    effects: [{ type: 'stress', value: -2 }],
    mechanics: {
      kind: 'veteranRhythm', hook: 'engage', scope: 'self',
      timing: '本场第 3 次交火起',
      condition: '本场交火数 ≥ 3',
      effect: '成功率 +2pp',
      negative: '前两次交火无加成',
      params: { minPitch: 2, chance: 0.02 }
    }
  },
  {
    id: 'T-222', name: '协同射击', rarity: '普通', tag: '射击', score: 45,
    desc: '三个人的弹道重叠成一个点，火力才真正成立。【机制】触发：每次交火结算时；条件：担任进攻方且本方参战单位 ≥ 3；效果：进攻成功率 +3pp；负面：参战不足 3 时无效。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }],
    mechanics: {
      kind: 'coordinatedFire', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '担任进攻方且本方参战单位 ≥ 3',
      effect: '进攻成功率 +3pp',
      negative: '参战不足 3 时无效',
      params: { minParticipants: 3, chance: 0.03 }
    }
  },
  {
    id: 'T-214', name: '激光恐惧', rarity: '负面', tag: '心理', score: 8,
    desc: '激光预热的声音会让他手心出汗。那是上一场留下的后遗症。【机制】触发：每次交火结算时；条件：敌方场上存在激光级或重激光级集群；效果：成功率 −3pp；负面：负面特性——敌方无激光时也白占一条特性。',
    effects: [{ type: 'stress', value: 6 }],
    mechanics: {
      kind: 'laserAllergy', hook: 'engage', scope: 'self',
      timing: '每次交火结算时',
      condition: '敌方场上存在激光级 / 重激光级集群',
      effect: '成功率 −3pp',
      negative: '负面特性；敌方无激光时也白占一条特性',
      params: { chance: -0.03 }
    }
  },
  // ── 机制特性 v4：训练 / 后勤 / 经济 / 事件 ──
  {
    id: 'T-223', name: '训练狂', rarity: '稀有', tag: '训练', score: 58,
    desc: '别人收操了，他还在靶场。天赋不够，训练量来凑。【机制】触发：每周训练结算时；条件：正常参训（非伤病 / 休整）；效果：周训练经验 ×1.12；负面：疲劳增长不变，过度训练时压力照样累积。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }],
    mechanics: {
      kind: 'trainingFanatic', hook: 'weekly_training', scope: 'self',
      timing: '每周训练结算时',
      condition: '正常参训（非伤病 / 休整）',
      effect: '周训练经验 ×1.12',
      negative: '疲劳增长不变，过度训练时压力照样累积',
      params: { xpMult: 1.12 }
    }
  },
  {
    id: 'T-224', name: '卡片吸收', rarity: '稀有', tag: '训练', score: 57,
    desc: '同一张训练卡，他能比别人多榨出两成东西。【机制】触发：训练卡经验结算时；条件：训练卡产生经验值；效果：训练卡经验 ×1.2；负面：卡片带来的疲劳不受影响。',
    effects: [{ type: 'stat', stat: 'EXE', value: 1 }],
    mechanics: {
      kind: 'cardAbsorb', hook: 'training_card', scope: 'self',
      timing: '训练卡经验结算时',
      condition: '训练卡产生经验值',
      effect: '训练卡经验 ×1.2',
      negative: '卡片带来的疲劳不受影响',
      params: { cardXpMult: 1.2 }
    }
  },
  {
    id: 'T-225', name: '黄格嗅觉', rarity: '普通', tag: '训练', score: 40,
    desc: '一眼就能看出哪块训练位今天最值钱。【机制】触发：训练盘踩到黄格时；条件：本周训练效率被黄格提升；效果：黄格效率倍率 ×1.15；负面：不改变白格与其他格子的收益。',
    effects: [{ type: 'stat', stat: 'ACC', value: 1 }],
    mechanics: {
      kind: 'yellowSense', hook: 'yellow_tile', scope: 'self',
      timing: '训练盘踩到黄格（训练效率格）时',
      condition: '本周训练效率被黄格提升',
      effect: '黄格效率倍率 ×1.15',
      negative: '不改变白格与其他格子的收益',
      params: { yellowMult: 1.15 }
    }
  },
  {
    id: 'T-226', name: '维修直觉', rarity: '稀有', tag: '后勤', score: 59,
    desc: '听声音就知道是哪个关节先坏。整备班最喜欢也最怕这种人。【机制】触发：每周基地维修结算时；条件：所在单位进入维修名单；效果：维修速度 ×1.25、维修费用 ×0.85；负面：不减少备件消耗，对医疗无效。',
    effects: [{ type: 'repair', value: 5 }],
    mechanics: {
      kind: 'repairIntuition', hook: 'base_repair', scope: 'self',
      timing: '每周基地维修结算时',
      condition: '所在单位进入维修名单',
      effect: '维修速度 ×1.25、维修费用 ×0.85',
      negative: '不减少备件消耗；对医疗无效',
      params: { speedMult: 1.25, costMult: 0.85 }
    }
  },
  {
    id: 'T-227', name: '军需家', rarity: '稀有', tag: '后勤', score: 54,
    desc: '预算表上的每一行他都背得下来。省下来的钱，会变成前线的备件。【机制】触发：每月资源结算时；条件：部队存在且非崩溃状态；效果：月收入 ×1.03；负面：只增加收入，不减少支出。',
    effects: [{ type: 'res', key: 'CR', value: 200 }],
    mechanics: {
      kind: 'quartermaster', hook: 'economy', scope: 'collection',
      timing: '每月资源结算时',
      condition: '部队存在且非崩溃状态',
      effect: '月收入 ×1.03',
      negative: '只增加收入，不减少支出',
      params: { incomeMult: 1.03 }
    }
  },
  {
    id: 'T-228', name: '事件老手', rarity: '普通', tag: '心理', score: 41,
    desc: '军部、记者、盟军、黑市——什么场面他都见过，什么话都接得住。【机制】触发：事件结算时；条件：事件产生压力变化且目标包含该机师；效果：事件压力增加量 ×0.7；负面：只压制压力，不增加事件收益。',
    effects: [{ type: 'stress', value: -4 }],
    mechanics: {
      kind: 'eventVeteran', hook: 'event', scope: 'self',
      timing: '事件结算时',
      condition: '事件产生压力变化且目标包含该机师',
      effect: '事件压力增加量 ×0.7',
      negative: '只压制压力，不增加事件收益',
      params: { stressMult: 0.7 }
    }
  },
  {
    id: 'T-229', name: '士气家', rarity: '普通', tag: '心理', score: 38,
    desc: '每周都能把班里的气氛往上抬一点。士气是消耗品，他会补。【机制】触发：每周训练结算时；条件：正常参训；效果：额外恢复 2 点压力；负面：不恢复疲劳。',
    effects: [{ type: 'stress', value: -4 }],
    mechanics: {
      kind: 'morale', hook: 'weekly_training', scope: 'self',
      timing: '每周训练结算时',
      condition: '正常参训',
      effect: '额外恢复 2 点压力',
      negative: '不恢复疲劳',
      params: { stressDelta: -2 }
    }
  },
  {
    id: 'T-230', name: '完美主义', rarity: '负面', tag: '训练', score: 12,
    desc: '一张卡要练到每个动作都对齐才肯翻页。效率，就是这么丢的。【机制】触发：训练卡经验结算时；条件：训练卡产生经验值；效果：训练卡经验 ×0.85；负面：负面特性，越高强度的卡损失越大。',
    effects: [{ type: 'stat', stat: 'ACC', value: -1 }],
    mechanics: {
      kind: 'perfectionist', hook: 'training_card', scope: 'self',
      timing: '训练卡经验结算时',
      condition: '训练卡产生经验值',
      effect: '训练卡经验 ×0.85',
      negative: '负面特性；越高强度的卡损失越大',
      params: { cardXpMult: 0.85 }
    }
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
 * 由存档种子 + 新兵的稳定字段派生本机师的特性随机流种子。
 * 背景：createPilot 生成的 pilot.id 含 Math.random()，若以 id 的哈希做随机源，
 * 同一 seed 的新档每次都会抽到不同特性 —— 战斗机制接入后会让平衡不可复现。
 * 有 state.seed 时走确定性路径（v4 可复现性修复）；没有 seed 的临时 state 保持原行为。
 */
function stableTraitSeed(state, pilot) {
  const st = state || {};
  if (!Number.isFinite(Number(st.seed))) return null;
  let h = 2166136261 >>> 0;
  const mix = (v) => {
    const s = String(v == null ? '' : v);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  };
  mix(Number(st.seed) >>> 0);
  mix(pilot && pilot.name);
  mix(pilot && pilot.nation);
  mix(pilot && pilot.bornYear);
  mix(pilot && pilot.age);
  mix(pilot && pilot.gender);
  mix(pilot && pilot.preferred);
  mix(Array.isArray(pilot && pilot.focus) ? pilot.focus.join(',') : '');
  mix(st.year);
  mix(st.week);
  mix(Array.isArray(st.pilots) ? st.pilots.length : 0);
  mix(Array.isArray(pilot && pilot.personal) ? pilot.personal.join(',') : '');
  return (h >>> 0) || 1;
}

/**
 * 为新兵随机 0—3 条个人特性 ID。
 * 由 createPilot 接线：`pilot.personal = rollStartingTraits(state, pilot)`。
 * - 有 state.seed：以「seed + 新兵稳定字段」派生本地随机流 → 同 seed 同结果（可存档 / 可复现）；
 * - 无 state.seed（临时 state / 工具）：沿用 state.rng 随机流；
 * - 会跳过 pilot 已有的特性（便于重抽）。
 * @param {object} state 需要 state.seed 或 state.rng
 * @param {object} [pilot] 新兵（用 preferred/personal 做去重）
 * @returns {string[]} 特性 ID 数组（长度 0—3，无重复）
 */
export function rollStartingTraits(state, pilot) {
  const st = state || {};
  const seed = stableTraitSeed(st, pilot);
  const rollState = seed == null ? st : { rng: seed };
  const existing = new Set(Array.isArray(pilot && pilot.personal) ? pilot.personal : []);
  const picked = [];
  const count = Math.min(3, rollCount(rollState));
  const jackpot = rng(rollState) < STARTING_TRAIT_CONFIG.jackpotRate;

  if (jackpot) {
    const useLegendary = rng(rollState) < STARTING_TRAIT_CONFIG.jackpotLegendaryRate;
    const leg = useLegendary ? pickFrom(rollState, POOL_BY_RARITY['传说'], existing) : null;
    if (leg) { picked.push(leg.id); existing.add(leg.id); }
    // 双稀有路线；传说池被抽空 / 抽到双稀有分支时保底两条稀有及以上
    if (!leg) {
      while (picked.length < 2) {
        const rare = pickFrom(rollState, RARE_PLUS_POOL, existing);
        if (!rare) break;
        picked.push(rare.id); existing.add(rare.id);
      }
    }
    const target = Math.max(count, picked.length, 1);
    while (picked.length < Math.min(3, target)) {
      const t = rollNormalTrait(rollState, existing, false);
      if (!t) break;
      picked.push(t.id); existing.add(t.id);
    }
    if (seed != null) st.rng = rollState.rng >>> 0;
    return picked.slice(0, 3);
  }

  while (picked.length < count) {
    const t = rollNormalTrait(rollState, existing, true);
    if (!t) break;
    picked.push(t.id); existing.add(t.id);
  }
  if (seed != null) st.rng = rollState.rng >>> 0;
  return picked;
}
