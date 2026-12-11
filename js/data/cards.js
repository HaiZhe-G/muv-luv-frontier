// 战术卡池（SPEC §2.3 / §5；BATTLE_REDESIGN §3 扩展）
// side ∈ ATK/DEF/GEN；family ∈ ASSAULT/FIRE/SNIPE/GUARD/RECON/C2/MOB
// tl 为战术等级窗口 [lo,hi]；primary 为主判定属性
// boost 为属性加成（单卡 ≤1 点）；counter 为克制族→加成（保留字段）
// source ∈ '装备' | '职阶' | '通用'；sourceDetail 为来源名
// special 为特殊机制代码（见 BATTLE_REDESIGN §3.3，引擎与 UI 用）
// 单卡摆动预算：≤1Δ / ≤1TL / ≤4pp
const SRC_EQUIP = '装备';
const SRC_ROLE = '职阶';
const SRC_GEN = '通用';

export const cards = [
  // ── ATK 进攻战术 ──
  {
    id: 'ATK-001', name: '突击楔形', side: 'ATK', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '突击手',
    tl: [4, 7], primary: 'MOB', boost: { MOB: 1 }, counter: { FIRE: 2 },
    desc: '“楔形不是队形，是把九台机体压成一个拳头。”'
  },
  {
    id: 'ATK-002', name: '跃升突入', side: 'ATK', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '机动突击',
    tl: [5, 8], primary: 'MOB', boost: { MOB: 1 }, counter: { GUARD: 2 },
    desc: '“从天花板下来的刀，比从正面来的快半秒。”'
  },
  {
    id: 'ATK-003', name: '快速突击', side: 'ATK', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '突击手',
    tl: [4, 7], primary: 'ACC', boost: { ACC: 1 }, counter: { SNIPE: 1 },
    desc: '“站着不动的人先死。”'
  },
  {
    id: 'ATK-004', name: '全弹发射', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '120mm 滑膛炮',
    tl: [5, 8], primary: 'PWR', boost: { PWR: 1 }, counter: { GUARD: 2 },
    desc: '“把弹链打空，问题就少一半。”'
  },
  {
    id: 'ATK-005', name: '弹幕压进', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '弹链供弹',
    tl: [4, 7], primary: 'PWR', boost: { PWR: 1 }, counter: { ASSAULT: 1 },
    desc: '“弹幕不杀人，弹幕让人不敢抬头。”'
  },
  {
    id: 'ATK-006', name: '远距点杀', side: 'ATK', family: 'SNIPE',
    source: SRC_ROLE, sourceDetail: '狙击机',
    tl: [5, 8], primary: 'RNG', boost: { RNG: 1 }, counter: { C2: 2 },
    desc: '“一枪一个，剩下的交给算法。”'
  },
  {
    id: 'ATK-007', name: '要击级猎杀', side: 'ATK', family: 'SNIPE',
    source: SRC_EQUIP, sourceDetail: '长射程狙击炮',
    tl: [6, 9], primary: 'RNG', boost: { ACC: 1 }, counter: { RECON: 1 },
    desc: '“先打会指挥的那只。”'
  },
  {
    id: 'ATK-008', name: '广域索敌', side: 'ATK', family: 'RECON',
    source: SRC_ROLE, sourceDetail: '侦察机',
    tl: [3, 6], primary: 'SNS', boost: { SNS: 1 }, counter: { C2: 1 },
    desc: '“看得见，才打得到。”'
  },
  {
    id: 'ATK-009', name: '目标指示', side: 'ATK', family: 'RECON',
    source: SRC_ROLE, sourceDetail: '侦察机',
    tl: [4, 7], primary: 'SNS', boost: { ACC: 1 }, counter: { SNIPE: 1 },
    desc: '“给炮兵一双眼睛，他们就能写诗。”'
  },
  {
    id: 'ATK-010', name: '阵线撞击', side: 'ATK', family: 'GUARD',
    source: SRC_ROLE, sourceDetail: '盾卫机',
    tl: [4, 7], primary: 'MOB', boost: { MOB: 1 }, counter: { ASSAULT: 1 },
    desc: '“盾牌也可以是武器——如果你推得够快。”'
  },
  {
    id: 'ATK-011', name: '指挥链压制', side: 'ATK', family: 'C2',
    source: SRC_ROLE, sourceDetail: '火力管制机',
    tl: [5, 8], primary: 'CMD', boost: { TL: 1 }, counter: { RECON: 2 },
    desc: '“让对面先乱，我们就赢了一半。”'
  },
  {
    id: 'ATK-012', name: '号令齐射', side: 'ATK', family: 'C2',
    source: SRC_ROLE, sourceDetail: '指挥机',
    tl: [4, 7], primary: 'CMD', boost: { CMD: 1 }, counter: { FIRE: 1 },
    desc: '“同一秒开火，才叫齐射。”'
  },
  {
    id: 'ATK-013', name: '拔刀冲锋', side: 'ATK', family: 'MOB',
    source: SRC_EQUIP, sourceDetail: '近战长刀',
    tl: [4, 7], primary: 'MOB', boost: { MOB: 1 }, counter: { FIRE: 1 },
    desc: '“刀出鞘的声音，是帝国卫士的军号。”'
  },
  {
    id: 'ATK-014', name: 'S-11 特攻', side: 'ATK', family: 'MOB',
    source: SRC_EQUIP, sourceDetail: 'S-11 特殊弹',
    tl: [1, 4], primary: 'PWR', boost: { PWR: 1 }, counter: { GUARD: 2 },
    desc: '“裙子里的那枚，是给回不去的人准备的。”'
  },
  {
    id: 'ATK-015', name: '破甲弹链', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '破甲弹链',
    tl: [5, 8], primary: 'PWR', boost: { PWR: 1 }, counter: { ASSAULT: 1 },
    desc: '“装甲后面也是肉。”'
  },
  {
    id: 'ATK-016', name: '垂直包抄', side: 'ATK', family: 'MOB',
    source: SRC_ROLE, sourceDetail: '机动突击',
    tl: [6, 9], primary: 'MOB', boost: { ACC: 1 }, counter: { RECON: 2 },
    desc: '“他们盯着左手，右手就到了。”'
  },
  // ── DEF 防御战术 ──
  {
    id: 'DEF-001', name: '阻拦线', side: 'DEF', family: 'GUARD',
    source: SRC_ROLE, sourceDetail: '盾卫机',
    tl: [3, 6], primary: 'SNS', boost: { SNS: 1 }, counter: { ASSAULT: 2 },
    desc: '“线不是画出来的，是站出来的。”'
  },
  {
    id: 'DEF-002', name: '交叉火网', side: 'DEF', family: 'GUARD',
    source: SRC_ROLE, sourceDetail: '盾卫机',
    tl: [4, 7], primary: 'SNS', boost: { SNS: 1 }, counter: { FIRE: 1 },
    special: 'CROSSFIRE',
    desc: '“交叉火网里没有安全区，只有先后。”'
  },
  {
    id: 'DEF-003', name: '盾墙推进', side: 'DEF', family: 'GUARD',
    source: SRC_ROLE, sourceDetail: '盾卫机',
    tl: [3, 6], primary: 'MOB', boost: { MOB: 1 }, counter: { MOB: 1 },
    desc: '“盾墙往前一步，后方就多活一秒。”'
  },
  {
    id: 'DEF-004', name: '面杀伤扫射', side: 'DEF', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '120mm 滑膛炮',
    tl: [3, 6], primary: 'PWR', boost: { PWR: 1 }, counter: { ASSAULT: 1 },
    desc: '“密林里没有精确射击，只有覆盖。”'
  },
  {
    id: 'DEF-005', name: '压制射击', side: 'DEF', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '弹链供弹',
    tl: [4, 7], primary: 'PWR', boost: { PWR: 1 }, counter: { C2: 1 },
    desc: '“不用打倒，按住就行。”'
  },
  {
    id: 'DEF-006', name: '定点拦截', side: 'DEF', family: 'GUARD',
    source: SRC_ROLE, sourceDetail: '狙击机',
    tl: [3, 6], primary: 'SNS', boost: { ACC: 1 }, counter: { SNIPE: 1 },
    desc: '“守住那一个点，整条线就还在。”'
  },
  {
    id: 'DEF-007', name: '反冲击', side: 'DEF', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '突击手',
    tl: [4, 7], primary: 'MOB', boost: { MOB: 1 }, counter: { FIRE: 1 },
    desc: '“最好的防守是在他准备第二次之前打断他。”'
  },
  {
    id: 'DEF-008', name: '精确拦射', side: 'DEF', family: 'SNIPE',
    source: SRC_ROLE, sourceDetail: '狙击机',
    tl: [4, 7], primary: 'RNG', boost: { RNG: 1 }, counter: { ASSAULT: 1 },
    desc: '“让他停在起跑线上。”'
  },
  {
    id: 'DEF-009', name: '反狙击', side: 'DEF', family: 'SNIPE',
    source: SRC_EQUIP, sourceDetail: '长射程狙击炮',
    tl: [5, 8], primary: 'RNG', boost: { SNS: 1 }, counter: { RECON: 2 },
    desc: '“找到对面那个不说话的。”'
  },
  {
    id: 'DEF-010', name: '广域警戒', side: 'DEF', family: 'RECON',
    source: SRC_ROLE, sourceDetail: '侦察机',
    tl: [2, 5], primary: 'SNS', boost: { SNS: 1 }, counter: { MOB: 1 },
    desc: '“警报响得越早，死人越少。”'
  },
  {
    id: 'DEF-011', name: '目标指示', side: 'DEF', family: 'RECON',
    source: SRC_ROLE, sourceDetail: '侦察机',
    tl: [3, 6], primary: 'SNS', boost: { ACC: 1 }, counter: { C2: 1 },
    desc: '“把敌人写进坐标里。”'
  },
  {
    id: 'DEF-012', name: '重整旗鼓', side: 'DEF', family: 'C2',
    source: SRC_ROLE, sourceDetail: '指挥机',
    tl: [4, 7], primary: 'CMD', boost: { TL: 1 }, counter: { ASSAULT: 2 },
    desc: '“旗不倒，团队就不散。”'
  },
  {
    id: 'DEF-013', name: '指挥链备份', side: 'DEF', family: 'C2',
    source: SRC_ROLE, sourceDetail: '火力管制机',
    tl: [3, 6], primary: 'CMD', boost: { CMD: 1 }, counter: { RECON: 1 },
    desc: '“死了一条线，还有三条。”'
  },
  {
    id: 'DEF-014', name: '自毁封锁', side: 'DEF', family: 'MOB',
    source: SRC_EQUIP, sourceDetail: 'S-11 特殊弹',
    tl: [1, 4], primary: 'PWR', boost: { PWR: 1 }, counter: { ASSAULT: 2 },
    desc: '“通道太窄，一台就够了。”'
  },
  // ── GEN 通用战术 ──
  {
    id: 'GEN-001', name: '战场补给', side: 'GEN', family: 'C2',
    source: SRC_GEN, sourceDetail: '补给班',
    tl: [2, 5], primary: 'EXE', boost: { EXE: 1 }, counter: { MOB: 1 },
    desc: '“弹链和燃料，比勇气耐用。”'
  },
  {
    id: 'GEN-002', name: '通信中继', side: 'GEN', family: 'C2',
    source: SRC_GEN, sourceDetail: '通信班',
    tl: [3, 6], primary: 'CMD', boost: { TL: 1 }, counter: { RECON: 1 },
    desc: '“在竖井里，声音比子弹先到。”'
  },
  {
    id: 'GEN-003', name: '士气号令', side: 'GEN', family: 'C2',
    source: SRC_GEN, sourceDetail: '指挥链',
    tl: [3, 6], primary: 'CMD', boost: { CMD: 1 }, counter: { FIRE: 1 },
    desc: '“喊出来，手就不抖了。”'
  },
  {
    id: 'GEN-004', name: '地形利用', side: 'DEF', family: 'RECON',
    source: SRC_GEN, sourceDetail: '地形组',
    tl: [2, 5], primary: 'SNS', boost: { SNS: 1 }, counter: { FIRE: 1 },
    special: 'TERRAIN',
    desc: '“城市会替你挡子弹，只要你知道往哪躲。”'
  },
  {
    id: 'GEN-005', name: '抗压整备', side: 'GEN', family: 'C2',
    source: SRC_GEN, sourceDetail: '整备班',
    tl: [2, 5], primary: 'EXE', boost: { EXE: 1 }, counter: { MOB: 1 },
    desc: '“深呼吸，检查保险，然后开火。”'
  },
  {
    id: 'GEN-006', name: '预备投入', side: 'GEN', family: 'C2',
    source: SRC_GEN, sourceDetail: '预备队',
    tl: [3, 6], primary: 'CMD', boost: { TL: 1 }, counter: { ASSAULT: 1 },
    desc: '“第十二台不是备胎，是第二次机会。”'
  },
  {
    id: 'GEN-007', name: '情报共享', side: 'GEN', family: 'RECON',
    source: SRC_GEN, sourceDetail: '情报组',
    tl: [3, 6], primary: 'SNS', boost: { ACC: 1 }, counter: { C2: 1 },
    desc: '“一个人看见，等于所有人看见。”'
  },
  {
    id: 'GEN-008', name: '佯动欺敌', side: 'GEN', family: 'MOB',
    source: SRC_GEN, sourceDetail: '欺敌组',
    tl: [3, 6], primary: 'MOB', boost: { MOB: 1 }, counter: { RECON: 2 },
    desc: '“让他以为你要打左边。”'
  },
  {
    id: 'GEN-009', name: '拼死一搏', side: 'GEN', family: 'MOB',
    source: SRC_GEN, sourceDetail: '死战令',
    tl: [4, 7], primary: 'PWR', boost: { PWR: 1 }, counter: { GUARD: 1 },
    desc: '“没有退路的时候，路就在前面。”'
  },
  {
    id: 'GEN-010', name: '弹幕掩护', side: 'GEN', family: 'FIRE',
    source: SRC_GEN, sourceDetail: '掩护组',
    tl: [2, 5], primary: 'PWR', boost: { PWR: 1 }, counter: { SNIPE: 1 },
    desc: '“掩护不是保证打不到，是保证打偏。”'
  },

  // ============================================================
  // 特殊机制卡（BATTLE_REDESIGN §3.3；special 字段由引擎结算）
  // counter 对全部特殊卡同样生效（引擎按对方本交火战术族读取）
  // ============================================================
  {
    id: 'ATK-017', name: '斩首行动', side: 'ATK', family: 'SNIPE',
    source: SRC_ROLE, sourceDetail: '狙击机', special: 'DECAP',
    tl: [5, 8], primary: 'ACC', boost: { ACC: 1 }, counter: { C2: 2 },
    desc: '“先把会指挥的那台敲掉，剩下的群龙无首。”'
  },
  {
    id: 'ATK-018', name: '钳形攻势', side: 'ATK', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '机动突击', special: 'PINCER',
    tl: [4, 7], primary: 'MOB', boost: { MOB: 1 }, counter: { GUARD: 1 },
    desc: '“两翼一起合拢，缺口就变成了口袋。”'
  },
  {
    id: 'ATK-019', name: '弹幕覆盖', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '多联装火箭巢', special: 'BARRAGE',
    tl: [4, 7], primary: 'PWR', boost: { PWR: 1 }, counter: { ASSAULT: 1 },
    desc: '“不挑目标，整片区域一起犁一遍。”'
  },
  {
    id: 'ATK-020', name: '破甲弹', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: 'APFSDS 穿甲弹', special: 'AP',
    tl: [4, 7], primary: 'PWR', boost: { PWR: 1 }, counter: { GUARD: 2 },
    desc: '“对方的机动优势，在穿甲弹面前不作数。”'
  },
  {
    id: 'ATK-021', name: '超载射击', side: 'ATK', family: 'FIRE',
    source: SRC_EQUIP, sourceDetail: '过载电容', special: 'OVERLOAD',
    tl: [3, 6], primary: 'PWR', boost: { PWR: 1 }, counter: { FIRE: 1 },
    desc: '“把保险推到红线，多打一瞬也好。”'
  },
  {
    id: 'ATK-022', name: '定点清除', side: 'ATK', family: 'SNIPE',
    source: SRC_ROLE, sourceDetail: '狙击机', special: 'SNIPEX',
    tl: [5, 8], primary: 'ACC', boost: { ACC: 1 }, counter: { C2: 2 },
    desc: '“只打一个目标，但必须打穿。”'
  },
  {
    id: 'ATK-023', name: '电磁脉冲', side: 'ATK', family: 'C2',
    source: SRC_EQUIP, sourceDetail: 'EMP 战斗部', special: 'EMP',
    tl: [3, 6], primary: 'CMD', boost: { CMD: 1 }, counter: { C2: 1 },
    desc: '“先让它们的电子设备闭嘴。”'
  },
  {
    id: 'ATK-024', name: '电子干扰', side: 'ATK', family: 'C2',
    source: SRC_EQUIP, sourceDetail: '电子战吊舱', special: 'JAM',
    tl: [3, 6], primary: 'CMD', boost: { CMD: 1 }, counter: { C2: 1 },
    desc: '“听不见命令的集群，只是一堆靶子。”'
  },
  {
    id: 'ATK-025', name: '数据链', side: 'ATK', family: 'C2',
    source: SRC_GEN, sourceDetail: '数据链网络', special: 'DATALINK',
    tl: [4, 7], primary: 'CMD', boost: { TL: 1 }, counter: { RECON: 1 },
    desc: '“把所有人的眼睛接成一张网。”'
  },
  {
    id: 'DEF-015', name: '伏击', side: 'DEF', family: 'ASSAULT',
    source: SRC_ROLE, sourceDetail: '突击手', special: 'AMBUSH',
    tl: [3, 6], primary: 'MOB', boost: { MOB: 1 }, counter: { ASSAULT: 2 },
    desc: '“让他们走进射程，再一起开火。”'
  },
  {
    id: 'DEF-016', name: '烟幕规避', side: 'DEF', family: 'GUARD',
    source: SRC_EQUIP, sourceDetail: '烟幕发射器', special: 'SMOKE',
    tl: [2, 5], primary: 'SNS', boost: { SNS: 1 }, counter: { FIRE: 1 },
    desc: '“看不见的战线，才是最好的战线。”'
  },
  {
    id: 'DEF-017', name: '诱饵', side: 'DEF', family: 'C2',
    source: SRC_GEN, sourceDetail: '假目标', special: 'DECOY',
    tl: [3, 6], primary: 'CMD', boost: { CMD: 1 }, counter: { SNIPE: 1 },
    desc: '“他们打中的，是愿意被看见的那台。”'
  },
  {
    id: 'DEF-018', name: '佯退', side: 'DEF', family: 'MOB',
    source: SRC_ROLE, sourceDetail: '侧翼机', special: 'FEIGN',
    tl: [3, 6], primary: 'MOB', boost: { MOB: 1 }, counter: { ASSAULT: 1 },
    desc: '“退半步，是为了让他们多走半步。”'
  },
  {
    id: 'DEF-019', name: '维修无人机', side: 'DEF', family: 'C2',
    source: SRC_EQUIP, sourceDetail: '维修无人机', special: 'DRONE',
    tl: [2, 5], primary: 'EXE', boost: { EXE: 1 }, counter: { FIRE: 1 },
    desc: '“战场上最贵的，是还能起飞的那一台。”'
  },
  {
    id: 'GEN-011', name: '交叉火网', side: 'GEN', family: 'GUARD',
    source: SRC_GEN, sourceDetail: '火力协同', special: 'CROSSFIRE',
    tl: [4, 7], primary: 'SNS', boost: { SNS: 1 }, counter: { ASSAULT: 1 },
    desc: '“两个方向的火线交叉，就没有安全角。”'
  },
  {
    id: 'GEN-012', name: '地形利用', side: 'DEF', family: 'RECON',
    source: SRC_GEN, sourceDetail: '地形组', special: 'TERRAIN',
    tl: [2, 5], primary: 'SNS', boost: { SNS: 1 }, counter: { FIRE: 1 },
    desc: '“废墟不是障碍，是免费的掩体。”'
  }
];

export default cards;
