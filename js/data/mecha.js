// 战术机底盘（SPEC §2.3 / 讨论稿 09 §3.3 精选 21 台）
// stats 为机体加值（N 点，0—4）：ACC/PWR/MOB/RNG/SNS/ANT
// HP 按代际：一代 170 / 二代（含 1.5、2.5）230 / 三代 320
// slots: size ∈ S/M/L/XL，type ∈ BALLISTIC/ENERGY/MISSILE/MELEE/UTILITY/ARMOR/SPECIAL
const sk = (...slots) => slots.map((s, i) => ({ id: 's' + (i + 1), size: s[0], type: s[1] }));

// 槽位骨架（09 §3.4 简化）
const A = () => sk(['M', 'BALLISTIC'], ['M', 'MELEE'], ['S', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR']);
const B = () => sk(['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']);
const C = () => sk(['M', 'BALLISTIC'], ['M', 'MELEE'], ['L', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR']);
const D = () => sk(['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']);
const E = () => sk(['M', 'BALLISTIC'], ['M', 'MELEE'], ['L', 'MELEE'], ['L', 'ARMOR'], ['S', 'UTILITY']);
const F = () => sk(['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']);
const G = () => sk(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']);
const H = () => sk(['M', 'BALLISTIC'], ['L', 'ENERGY'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']);
const J = () => sk(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY']);

export const mecha = [
  {
    id: 'F-4', name: 'F-4 幽灵', nation: 'US', gen: 1, year: 1974, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 1, RNG: 1, SNS: 1, ANT: 1 },
    slots: A(), traits: ['MT-10'],
    desc: '人类第一代量产战术机的代名词。装甲厚、火力猛、机动笨重，八分钟作战时限的传说就来自它。1974 年起作为联合国标准配备铺开。'
  },
  {
    id: 'F-5', name: 'F-5 自由斗士', nation: 'US', gen: 1, year: 1976, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 1, SNS: 1, ANT: 1 },
    slots: D(), traits: ['MT-13', 'MT-11'],
    desc: '廉价、可靠、易于量产的一代轻量机。用机动性弥补装甲不足，是中小国家与殖民地驻军的主力。'
  },
  {
    id: 'F-14', name: 'F-14 雄猫', nation: 'US', gen: 2, year: 1982, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 4, ANT: 3 },
    slots: C(), traits: ['MT-05', 'MT-20'],
    desc: '海军重型远程战术机。可变翼与 AIM-54 不死鸟的组合让它成为防线上最远的眼睛与最重的拳头。'
  },
  {
    id: 'F-15', name: 'F-15 鹰', nation: 'US', gen: 2, year: 1984, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: B(), traits: ['MT-04', 'MT-08'],
    desc: '二代机性能标杆。雷达、火控与机动全面均衡，副臂让它能在近战中翻出意想不到的刀。'
  },
  {
    id: 'F-16', name: 'F-16 战隼', nation: 'US', gen: 2, year: 1986, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: D(), traits: ['MT-13', 'MT-11'],
    desc: '低成本高机动的二代机。生产线上下来就能打，是联合国配给清单里最常出现的名字。'
  },
  {
    id: 'F-18', name: 'F-18 大黄蜂', nation: 'US', gen: 2, year: 1987, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: C(), traits: ['MT-33', 'MT-08'],
    desc: '舰载多用途战术机。海上战线的耐弹射结构与副臂让它在甲板与巢穴里同样可靠。'
  },
  {
    id: 'F-22', name: 'F-22A 猛禽', nation: 'US', gen: 3, year: 2001, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 4 },
    slots: J(), traits: ['MT-17', 'MT-03'],
    desc: '三代机顶点。隐身修形与复合复眼传感器让它先看见、先开火，也先被所有国家盯着要。2001 年才少量投入实战。'
  },
  {
    id: 'MiG-21', name: 'MiG-21 巴拉莱卡', nation: 'SU', gen: 1, year: 1975, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 1, SNS: 1, ANT: 1 },
    slots: D(), traits: ['MT-09', 'MT-13'],
    desc: '苏联版一代机。结构简单到可以在野战机场用扳手修，头部线切器是它对付贴身兵士级的最后手段。'
  },
  {
    id: 'MiG-29', name: 'MiG-29 拉斯托奇卡', nation: 'SU', gen: 2, year: 1994, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 3, ANT: 3 },
    slots: E(), traits: ['MT-32'],
    desc: '苏系二代高机动战术机。四肢皆刃，近距离缠斗时像一把会飞的刀架。'
  },
  {
    id: 'Su-27', name: 'Su-27 朱拉夫利克', nation: 'SU', gen: 2, year: 1992, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: E(), traits: ['MT-32', 'MT-35'],
    desc: '苏系重型制空战术机。航程与滞空时间出色，肩刃与腿刃让它能把制空权带到地面。'
  },
  {
    id: 'Su-47', name: 'Su-47 金雕', nation: 'SU', gen: 3, year: 1999, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: J(), traits: ['MT-06', 'MT-32'],
    desc: '前掠翼验证机转正的苏系三代机。低速机动近乎离谱，尾旋改出只需要一次交火。'
  },
  {
    id: 'Type-77', name: 'Type-77 击震', nation: 'JP', gen: 1, year: 1977, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 1, SNS: 1, ANT: 1 },
    slots: F(), traits: ['MT-42', 'MT-27'],
    desc: '日本帝国授权生产的 F-4J。为近战重新配平过重心，长刀与短刀是标配而不是选配。'
  },
  {
    id: 'Type-82', name: 'Type-82 瑞鹤', nation: 'JP', gen: 1.5, year: 1982, hp: 170,
    stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 2, SNS: 2, ANT: 2 },
    slots: F(), traits: ['MT-32', 'MT-39'],
    desc: '在一代机框架上硬塞二代火控的过渡型号。帝国近卫部队用它撑过了最难的十年。'
  },
  {
    id: 'Type-89', name: 'Type-89 阳炎', nation: 'JP', gen: 2, year: 1989, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: B(), traits: ['MT-04', 'MT-08'],
    desc: 'F-15J 的帝国仕样。电子战套件与副臂让它在多国混编时格外好用，也是帝国第一批真正意义上的二代机。'
  },
  {
    id: 'Type-94', name: 'Type-94 不知火', nation: 'JP', gen: 3, year: 1994, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 4 },
    slots: F(), traits: ['MT-18', 'MT-40'],
    desc: '帝国三代机，XM3 火控的最初载体。性能极佳但几乎没有改装余裕，每一个槽位都被算计到了极限。'
  },
  {
    id: 'Type-97', name: 'Type-97 吹雪', nation: 'JP', gen: 3, year: 1997, hp: 320,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 4, ANT: 3 },
    slots: F(), traits: ['MT-29'],
    desc: '为量产而生的三代机。零件通用、维修便宜，是帝国把三代机铺满防线的答案。'
  },
  {
    id: 'Type-00', name: 'Type-00 武御雷', nation: 'JP', gen: 3, year: 2000, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: H(), traits: ['MT-32', 'MT-18'],
    desc: '帝国近卫专属的晚期三代机。全身刃化与 Blade Edge Armor 让它成为人类近战能力的上限，也是五摄家政治的象征。'
  },
  {
    id: 'Mirage-2000', name: 'Mirage 2000', nation: 'EU', gen: 1.5, year: 1981, hp: 170,
    stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 2, SNS: 2, ANT: 2 },
    slots: A(), traits: ['MT-34', 'MT-02'],
    desc: '法国达索的三角翼战术机。高速突入与抗激光涂层让它在欧洲战线的激光网下活得比别人久一点。'
  },
  {
    id: 'EF-2000', name: 'EF-2000 台风', nation: 'EU', gen: 3, year: 2000, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 4, SNS: 4, ANT: 4 },
    slots: G(), traits: ['MT-18', 'MT-30'],
    desc: '欧盟联合研制的三代机。BWS-3 大剑与指挥通信强化并重，既能当矛也能当神经中枢。'
  },
  {
    id: 'J-8', name: '歼-8', nation: 'CN', gen: 1, year: 1976, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 1, SNS: 1, ANT: 2 },
    slots: A(), traits: ['MT-21', 'MT-32'],
    desc: '统一中华战线的一代机。相控阵雷达在一代机里是奢侈配置，歼-8 的卫士靠它提前一秒看见敌人。'
  },
  {
    id: 'J-10', name: '歼-10', nation: 'CN', gen: 2, year: 1994, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 3, ANT: 3 },
    slots: D(), traits: ['MT-32', 'MT-38'],
    desc: '中华战线的二代高机动战术机。鸭翼布局带来惊人的转向速度，反应装甲补上了轻量化的血线。'
  }
];
