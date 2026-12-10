// BETA 集群模板（SPEC §2.3 / 讨论稿 05 §7：与人类同构，只换名字）
// 8 种基础集群：兵士/战车/突进/要击/要塞/激光/重激光/障壁
// 每个单位 = 一个执行单一行为的集群；stats 为 N 0—20，role 为对应人类席位
export const enemies = [
  {
    id: 'BETA-SOLDIER', name: '兵士级集群', role: 'P7', hp: 120,
    stats: { ACC: 8, PWR: 7, MOB: 9, RNG: 4, SNS: 6, CMD: 4, EXE: 6 },
    desc: '数量最多的基础集群，像潮水一样从废墟里涌出。单个兵士级并不可怕，可怕的是它们从不单独出现。'
  },
  {
    id: 'BETA-TANK', name: '战车级集群', role: 'P6', hp: 170,
    stats: { ACC: 9, PWR: 10, MOB: 10, RNG: 5, SNS: 7, CMD: 5, EXE: 7 },
    desc: '重装甲突击集群，擅长从侧翼高速包抄。被它贴上机体时，长刀比炮更可靠。'
  },
  {
    id: 'BETA-DESTROYER', name: '突进级集群', role: 'P4', hp: 260,
    stats: { ACC: 10, PWR: 14, MOB: 11, RNG: 6, SNS: 7, CMD: 6, EXE: 8 },
    desc: '以巨大前肢撕开防线的主力突击种。正面冲击力足以掀翻一代机，关节是它唯一的弱点。'
  },
  {
    id: 'BETA-GRAPPLER', name: '要击级集群', role: 'P5', hp: 300,
    stats: { ACC: 11, PWR: 15, MOB: 9, RNG: 8, SNS: 8, CMD: 6, EXE: 8 },
    desc: '近身格斗特化集群，习惯先钳住战术机再补上致命一击。与它缠斗的卫士，大多没能再站起来。'
  },
  {
    id: 'BETA-FORTRESS', name: '要塞级集群', role: 'P2', hp: 420,
    stats: { ACC: 8, PWR: 16, MOB: 5, RNG: 12, SNS: 10, CMD: 7, EXE: 6 },
    desc: '移动的堡垒，承担巢穴外围的指挥与压制。击破它需要整支小队配合，而不是一个英雄。'
  },
  {
    id: 'BETA-LASER', name: '激光级集群', role: 'P1', hp: 140,
    stats: { ACC: 12, PWR: 16, MOB: 4, RNG: 18, SNS: 16, CMD: 8, EXE: 9 },
    desc: '把光变成防线的集群。它不需要移动，只要还活着，天空与跑道就都是禁区。'
  },
  {
    id: 'BETA-HEAVY-LASER', name: '重激光级集群', role: 'P9', hp: 200,
    stats: { ACC: 11, PWR: 18, MOB: 3, RNG: 20, SNS: 18, CMD: 7, EXE: 10 },
    desc: '射程覆盖整条战线的狙击集群。它一次照射能贯穿三台战术机，是人类最优先的击杀目标。'
  },
  {
    id: 'BETA-BARRIER', name: '障壁级集群', role: 'P3', hp: 380,
    stats: { ACC: 7, PWR: 12, MOB: 6, RNG: 10, SNS: 12, CMD: 14, EXE: 11 },
    desc: '以甲壳与群体协同筑起防线的守护集群。它不追求击杀，只负责让其他集群活着推进。'
  }
];
