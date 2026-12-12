// 战术机底盘（SPEC §2.3 / 讨论稿 09 §3.3、§3.4；v3：远行星号式槽位 + 变体折叠）
// ─────────────────────────────────────────────────────────────
// stats：机体 6 项加值（N 点，0—4）：ACC/PWR/MOB/RNG/SNS/ANT
//   ACC 攻击精度 / PWR 火力 / MOB 机动 / RNG 射程 / SNS 索敌 / ANT 通讯天线（→CMD/EXE）
// HP 按代际带（05 §11 v17）：一代/1.5 代 150—190、二代/2.5 代 191—265、三代 266—365
// slots：{ id, size:S|M|L|XL, type: BALLISTIC|ENERGY|MISSILE|MELEE|UTILITY|ARMOR|SPECIAL|ANY }
//   · 大小必须相等（S 只能装 S，L 只能装 L），类型必须匹配；ANY 槽接受任意类型
//   · 不同机体槽位数量/组合差异极大：F-4 5 槽、F-5/MiG-21 4—5 槽、重装/后期 7—8 槽
// 变体：每台基础机 2—4 个变体，字段
//   { id, name, baseId, variantOf, variantTag:'标准'|'特化'|'改装', stats, slots, year, techNode }
//   变体与基础机同为可创建底盘（sim/mecha.createUnit 接受任意 id），科技树 UI 折叠在基础卡内。
// ─────────────────────────────────────────────────────────────
const makeSlots = (...defs) => defs.map((d, i) => ({ id: 's' + (i + 1), size: d[0], type: d[1] }));
function hpBand(gen) {
  const g = Number(gen) || 1;
  if (g >= 3) return 320;
  if (g >= 2) return 230;
  return 170;
}

// ── 槽位骨架（按机体定位区分；每台机的槽位组合都不同）──
const SK = {
  // 标准多用途（F-4 / J-8）：5 槽
  A_STD: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MELEE'], ['S', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR']),
  // 轻量廉价（F-5）：4 槽，无装甲槽
  D_LIGHT4: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MISSILE'], ['S', 'MELEE'], ['S', 'UTILITY']),
  // 海军远程（F-14）：7 槽，双 L 导弹 + XL 特殊
  C_NAVY: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MISSILE'], ['L', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['S', 'UTILITY'], ['XL', 'SPECIAL']),
  // 重火力（F-15 / Type-89）：7 槽，L 实弹 + L 近战
  B_HEAVY: () => makeSlots(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY'], ['S', 'ARMOR']),
  // 轻量高机动（F-16）：5 槽
  D_LIGHT: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'UTILITY'], ['S', 'ARMOR']),
  // 舰载多用途（F-18）：7 槽
  C_NAVY2: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MISSILE'], ['M', 'MELEE'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['S', 'UTILITY'], ['XL', 'SPECIAL']),
  // 三代特装（F-22 / Su-47）：8 槽，含 ANY 万能槽
  J_SPECIAL: () => makeSlots(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']),
  // 苏系轻量（MiG-21）：5 槽，背部自毁/特殊槽
  D_SOVIET: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MELEE'], ['S', 'MISSILE'], ['S', 'SPECIAL'], ['S', 'ARMOR']),
  // 苏系近战（MiG-29）：6 槽，双近战 + L 装甲
  E_SOVIET: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['L', 'ARMOR'], ['S', 'UTILITY'], ['M', 'UTILITY']),
  // 苏系重型制空（Su-27）：6 槽
  E_HEAVY: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']),
  // 日系近战（Type-77/94）：6 槽
  F_IMPERIAL: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']),
  // 日系均衡（Type-82）：6 槽
  F_82: () => makeSlots(['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']),
  // 日系量产（Type-97）：5 槽
  F_LIGHT: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'UTILITY'], ['S', 'ARMOR']),
  // 三代特装·近卫（Type-00）：8 槽，双 L 近战 + M 能量 + ANY
  J2_IMPERIAL: () => makeSlots(['L', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']),
  // 欧系均衡（Mirage 2000）：6 槽
  G_EURO: () => makeSlots(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']),
  // 欧系重装（EF-2000）：7 槽
  G_HEAVY: () => makeSlots(['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']),
  // 中国制空（J-8）：5 槽
  A_CN: () => makeSlots(['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']),
  // 中国高机动（J-10）：5 槽
  D_CN: () => makeSlots(['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']),
  // 支援狙击（Type-94-1C）：7 槽，L 能量 + L 实弹
  H_SUPPORT: () => makeSlots(['M', 'BALLISTIC'], ['L', 'ENERGY'], ['L', 'BALLISTIC'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY'])
};

// ── 21 台基础机体 ──
const bases = [
  // ═══════ 美国（7）═══════
  {
    id: 'F-4', name: 'F-4 幽灵', nation: 'US', gen: 1, year: 1974, hp: 170,
    stats: { ACC: 1, PWR: 2, MOB: 1, RNG: 1, SNS: 1, ANT: 1 },
    slots: SK.A_STD(), traits: ['MT-10'],
    role: 'P4', roleAlt: ['P5', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-4', variants: ['F-4J', 'F-4E', 'F-4EJ'],
    desc: '人类第一代量产战术机的代名词。装甲厚、火力猛、机动笨重，八分钟作战时限的传说就来自它。1974 年起作为联合国标准配备铺开。'
  },
  {
    id: 'F-5', name: 'F-5 自由斗士', nation: 'US', gen: 1, year: 1976, hp: 162,
    stats: { ACC: 1, PWR: 2, MOB: 3, RNG: 1, SNS: 1, ANT: 1 },
    slots: SK.D_LIGHT4(), traits: ['MT-13', 'MT-11'],
    role: 'P6', roleAlt: ['P7', 'P8'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-5', variants: ['F-5E', 'F-5F', 'F-20'],
    desc: '廉价、可靠、易于量产的一代轻量机。用机动性弥补装甲不足，是中小国家与殖民地驻军的主力。'
  },
  {
    id: 'F-14', name: 'F-14 雄猫', nation: 'US', gen: 2, year: 1982, hp: 248,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 4, SNS: 4, ANT: 3 },
    slots: SK.C_NAVY(), traits: ['MT-05', 'MT-20'],
    role: 'P1', roleAlt: ['P5', 'P8', 'P9'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-14', variants: ['F-14B', 'F-14D', 'F-14AN3'],
    desc: '海军重型远程战术机。可变翼与 AIM-54 不死鸟的组合让它成为防线上最远的眼睛与最重的拳头。'
  },
  {
    id: 'F-15', name: 'F-15 鹰', nation: 'US', gen: 2, year: 1984, hp: 238,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: SK.B_HEAVY(), traits: ['MT-04', 'MT-08'],
    role: 'P2', roleAlt: ['P4', 'P7', 'P9'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-15', variants: ['F-15J', 'F-15E', 'F-15SMTD'],
    desc: '二代机性能标杆。雷达、火控与机动全面均衡，副臂让它能在近战中翻出意想不到的刀。'
  },
  {
    id: 'F-16', name: 'F-16 战隼', nation: 'US', gen: 2, year: 1986, hp: 230,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 2, SNS: 3, ANT: 2 },
    slots: SK.D_LIGHT(), traits: ['MT-13', 'MT-11'],
    role: 'P6', roleAlt: ['P7', 'P8'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-16', variants: ['F-16C', 'F-16XL', 'F-16I'],
    desc: '低成本高机动的二代机。生产线上下来就能打，是联合国配给清单里最常出现的名字。'
  },
  {
    id: 'F-18', name: 'F-18 大黄蜂', nation: 'US', gen: 2, year: 1987, hp: 232,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: SK.C_NAVY2(), traits: ['MT-33', 'MT-08'],
    role: 'P5', roleAlt: ['P4', 'P7', 'P8'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-18', variants: ['F-18D', 'F-18EF', 'F-18G'],
    desc: '舰载多用途战术机。海上战线的耐弹射结构与副臂让它在甲板与巢穴里同样可靠。'
  },
  {
    id: 'F-22', name: 'F-22A 猛禽', nation: 'US', gen: 3, year: 2001, hp: 330,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 4 },
    slots: SK.J_SPECIAL(), traits: ['MT-17', 'MT-03'],
    role: 'P2', roleAlt: ['P8', 'P9', 'P1'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'F-22', variants: ['XF-22', 'F-22A2'],
    desc: '三代机顶点。隐身修形与复合复眼传感器让它先看见、先开火，也先被所有国家盯着要。2001 年才少量投入实战。'
  },
  // ═══════ 苏联（4）═══════
  {
    id: 'MiG-21', name: 'MiG-21 巴拉莱卡', nation: 'SU', gen: 1, year: 1975, hp: 162,
    stats: { ACC: 1, PWR: 2, MOB: 3, RNG: 1, SNS: 1, ANT: 1 },
    slots: SK.D_SOVIET(), traits: ['MT-09', 'MT-13'],
    role: 'P4', roleAlt: ['P6', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'MiG-21', variants: ['MiG-21U', 'MiG-21bis', 'MiG-21-93'],
    desc: '苏联版一代机。结构简单到可以在野战机场用扳手修，头部线切器是它对付贴身兵士级的最后手段。'
  },
  {
    id: 'MiG-29', name: 'MiG-29 拉斯托奇卡', nation: 'SU', gen: 2, year: 1994, hp: 240,
    stats: { ACC: 3, PWR: 4, MOB: 4, RNG: 2, SNS: 3, ANT: 2 },
    slots: SK.E_SOVIET(), traits: ['MT-32'],
    role: 'P4', roleAlt: ['P6', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'MiG-29', variants: ['MiG-29M', 'MiG-29OVT', 'MiG-29K'],
    desc: '苏系二代高机动战术机。四肢皆刃，近距离缠斗时像一把会飞的刀架。'
  },
  {
    id: 'Su-27', name: 'Su-27 朱拉夫利克', nation: 'SU', gen: 2, year: 1992, hp: 250,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: SK.E_HEAVY(), traits: ['MT-32', 'MT-35'],
    role: 'P4', roleAlt: ['P6', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Su-27', variants: ['Su-27UB', 'Su-27M', 'Su-37'],
    desc: '苏系重型制空战术机。航程与滞空时间出色，肩刃与腿刃让它能把制空权带到地面。'
  },
  {
    id: 'Su-47', name: 'Su-47 金雕', nation: 'SU', gen: 3, year: 1999, hp: 335,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: SK.J_SPECIAL(), traits: ['MT-06', 'MT-32'],
    role: 'P4', roleAlt: ['P6', 'P9', 'P2'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Su-47', variants: ['Su-47M', 'Su-47B'],
    desc: '前掠翼验证机转正的苏系三代机。低速机动近乎离谱，尾旋改出只需要一次交火。'
  },
  // ═══════ 日本帝国（6）═══════
  {
    id: 'Type-77', name: 'Type-77 击震', nation: 'JP', gen: 1, year: 1977, hp: 171,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 1, SNS: 1, ANT: 1 },
    slots: SK.F_IMPERIAL(), traits: ['MT-42', 'MT-27'],
    role: 'P4', roleAlt: ['P5', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-77', variants: ['Type-77KAI', 'Type-77MELEE', 'Type-77TRAIN'],
    desc: '日本帝国授权生产的 F-4J。为近战重新配平过重心，长刀与短刀是标配而不是选配。'
  },
  {
    id: 'Type-82', name: 'Type-82 瑞鹤', nation: 'JP', gen: 1.5, year: 1982, hp: 182,
    stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 2, SNS: 2, ANT: 2 },
    slots: SK.F_82(), traits: ['MT-32', 'MT-39'],
    role: 'P4', roleAlt: ['P6', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-82', variants: ['Type-82KAI', 'Type-82CMD', 'Type-82PROTO'],
    desc: '在一代机框架上硬塞二代火控的过渡型号。帝国近卫部队用它撑过了最难的十年。'
  },
  {
    id: 'Type-89', name: 'Type-89 阳炎', nation: 'JP', gen: 2, year: 1989, hp: 244,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: SK.B_HEAVY(), traits: ['MT-04', 'MT-08'],
    role: 'P2', roleAlt: ['P4', 'P7', 'P9'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-89', variants: ['Type-89KAI', 'Type-89EW', 'Type-89NIGHT'],
    desc: 'F-15J 的帝国仕样。电子战套件与副臂让它在多国混编时格外好用，也是帝国第一批真正意义上的二代机。'
  },
  {
    id: 'Type-94', name: 'Type-94 不知火', nation: 'JP', gen: 3, year: 1994, hp: 320,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 4 },
    slots: SK.F_IMPERIAL(), traits: ['MT-18', 'MT-40'],
    role: 'P2', roleAlt: ['P8', 'P4', 'P6'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-94', variants: ['Type-94PROTO', 'Type-94KAI', 'Type-94-1C'],
    desc: '帝国三代机，XM3 火控的最初载体。性能极佳但几乎没有改装余裕，每一个槽位都被算计到了极限。'
  },
  {
    id: 'Type-97', name: 'Type-97 吹雪', nation: 'JP', gen: 3, year: 1997, hp: 304,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: SK.F_LIGHT(), traits: ['MT-29'],
    role: 'P6', roleAlt: ['P8', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-97', variants: ['Type-97KAI', 'Type-97MELEE', 'Type-02KAI'],
    desc: '为量产而生的三代机。零件通用、维修便宜，是帝国把三代机铺满防线的答案。'
  },
  {
    id: 'Type-00', name: 'Type-00 武御雷', nation: 'JP', gen: 3, year: 2000, hp: 352,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: SK.J2_IMPERIAL(), traits: ['MT-32', 'MT-18'],
    role: 'P2', roleAlt: ['P4', 'P6'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Type-00', variants: ['Type-00C', 'Type-00R', 'Type-00UN'],
    desc: '帝国近卫专属的晚期三代机。全身刃化与 Blade Edge Armor 让它成为人类近战能力的上限，也是五摄家政治的象征。'
  },
  // ═══════ 欧洲（2）═══════
  {
    id: 'Mirage-2000', name: 'Mirage 2000', nation: 'EU', gen: 1.5, year: 1981, hp: 185,
    stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 3, SNS: 2, ANT: 2 },
    slots: SK.G_EURO(), traits: ['MT-34', 'MT-02'],
    role: 'P4', roleAlt: ['P6', 'P8', 'P1'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'Mirage-2000', variants: ['Mirage-2000-5', 'Mirage-2000N', 'Mirage-2000D'],
    desc: '法国达索的三角翼战术机。高速突入与抗激光涂层让它在欧洲战线的激光网下活得比别人久一点。'
  },
  {
    id: 'EF-2000', name: 'EF-2000 台风', nation: 'EU', gen: 3, year: 2000, hp: 342,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 4, SNS: 4, ANT: 4 },
    slots: SK.G_HEAVY(), traits: ['MT-18', 'MT-30'],
    role: 'P2', roleAlt: ['P4', 'P5', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'EF-2000', variants: ['EF-2000PROTO', 'EF-2000T', 'EF-2000G'],
    desc: '欧盟联合研制的三代机。BWS-3 大剑与指挥通信强化并重，既能当矛也能当神经中枢。'
  },
  // ═══════ 中国（2）═══════
  {
    id: 'J-8', name: '歼-8', nation: 'CN', gen: 1, year: 1976, hp: 171,
    stats: { ACC: 1, PWR: 2, MOB: 2, RNG: 2, SNS: 1, ANT: 2 },
    slots: SK.A_CN(), traits: ['MT-21', 'MT-32'],
    role: 'P1', roleAlt: ['P5', 'P8'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'J-8', variants: ['J-8II', 'J-8D', 'J-8X'],
    desc: '统一中华战线的一代机。相控阵雷达在一代机里是奢侈配置，歼-8 的卫士靠它提前一秒看见敌人。'
  },
  {
    id: 'J-10', name: '歼-10', nation: 'CN', gen: 2, year: 1994, hp: 238,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 2, SNS: 3, ANT: 2 },
    slots: SK.D_CN(), traits: ['MT-32', 'MT-38'],
    role: 'P4', roleAlt: ['P6', 'P7'],
    baseId: null, variantOf: null, variantTag: '标准', techNode: 'J-10', variants: ['J-10A', 'J-10B', 'J-10X'],
    desc: '中华战线的二代高机动战术机。鸭翼布局带来惊人的转向速度，反应装甲补上了轻量化的血线。'
  }
];

// ── 变体工厂：base 继承 + 覆盖 ──
function makeVariant(base, def) {
  const slots = def.slots ? makeSlots(...def.slots) : base.slots.map(s => ({ id: s.id, size: s.size, type: s.type }));
  const gen = def.gen != null ? def.gen : base.gen;
  return {
    id: def.id,
    name: def.name,
    nation: def.nation || base.nation,
    gen,
    year: def.year != null ? def.year : base.year,
    hp: def.hp || hpBand(gen),
    stats: { ...base.stats, ...(def.stats || {}) },
    slots,
    traits: (def.traits || base.traits).slice(),
    role: def.role || base.role,
    roleAlt: (def.roleAlt || base.roleAlt || []).slice(),
    baseId: base.id,
    variantOf: base.id,
    variantTag: def.tag,
    techNode: base.id,
    variants: [],
    desc: def.desc || `${base.name}的${def.tag}型。`
  };
}

const variantDefs = {
  // ═══ F-4 ═══
  'F-4J': {
    id: 'F-4J', name: 'F-4J 幽灵（海军型）', tag: '特化', gen: 1, year: 1976,
    stats: { ACC: 2, RNG: 2, SNS: 2 },
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['S', 'MELEE'], ['M', 'UTILITY'], ['S', 'ARMOR']],
    role: 'P1', roleAlt: ['P5', 'P8'],
    desc: '海军重弹型幽灵：拆掉一条近战臂、换上一具 L 导弹挂架。防空截击比陆基型强，缠斗则全靠短刀。'
  },
  'F-4E': {
    id: 'F-4E', name: 'F-4E 幽灵 E', tag: '改装', gen: 1.5, year: 1979, hp: 185,
    stats: { ACC: 2, PWR: 3, MOB: 2, ANT: 2 }, traits: ['MT-10', 'MT-27'],
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P5', 'P3'],
    desc: '内置机炮与加强火控的陆基改型。槽位从 5 扩到 6，代价是机动几乎没有改善——它本来也不靠机动吃饭。'
  },
  'F-4EJ': {
    id: 'F-4EJ', name: 'F-4EJ 改 幽灵（帝国授权）', tag: '改装', gen: 1.5, year: 1980, hp: 183,
    nation: 'JP', stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 2, SNS: 2, ANT: 2 }, traits: ['MT-10', 'MT-42'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P5', 'P7'],
    desc: '帝国授权生产的幽灵改。为长刀重新配平腕部，近战槽位比原版多一个，是日系近战流的起点。'
  },
  // ═══ F-5 ═══
  'F-5E': {
    id: 'F-5E', name: 'F-5E 虎 II', tag: '改装', gen: 1.5, year: 1979, hp: 178,
    stats: { ACC: 2, PWR: 2, MOB: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P6', roleAlt: ['P7', 'P8'],
    desc: '加装火控与装甲的虎 II。从 4 槽扩到 5 槽，终于有了能装导弹的正经挂点。'
  },
  'F-5F': {
    id: 'F-5F', name: 'F-5F 双座指挥型', tag: '特化', gen: 1.5, year: 1979, hp: 175,
    stats: { ACC: 2, MOB: 2, SNS: 2, ANT: 3 }, traits: ['MT-11', 'MT-30'],
    slots: [['M', 'BALLISTIC'], ['M', 'MISSILE'], ['S', 'MELEE'], ['S', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P2', roleAlt: ['P8'],
    desc: '后座加装指挥席的教练/指挥型。两个小槽全给了通讯与电子战，是廉价编队的神经节点。'
  },
  'F-20': {
    id: 'F-20', name: 'F-20 虎鲨', tag: '标准', gen: 2, year: 1986, hp: 205,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 2, SNS: 2, ANT: 2 }, traits: ['MT-13', 'MT-29'],
    slots: [['M', 'BALLISTIC'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'UTILITY'], ['S', 'ARMOR']],
    role: 'P6', roleAlt: ['P7', 'P8'],
    desc: 'F-5 血统的二代出口型。单发轻型机的性能极限，便宜到可以当消耗品用。'
  },
  // ═══ F-14 ═══
  'F-14B': {
    id: 'F-14B', name: 'F-14B 雄猫改', tag: '改装', gen: 2, year: 1985, hp: 252,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 4, SNS: 4 },
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['L', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['S', 'UTILITY'], ['M', 'ANY']],
    role: 'P1', roleAlt: ['P5', 'P8', 'P9'],
    desc: '换发与升级火控的雄猫改。背部 XL 槽换成万能接口，能塞雷达也能塞电子战吊舱。'
  },
  'F-14D': {
    id: 'F-14D', name: 'F-14D 超级雄猫', tag: '特化', gen: 2.5, year: 1991, hp: 260,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 4, SNS: 4, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['L', 'MISSILE'], ['M', 'ENERGY'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['XL', 'SPECIAL']],
    role: 'P1', roleAlt: ['P5', 'P8', 'P9'],
    desc: '换装数字火控与能量兵装接口的后期型。双 L 导弹加一门能量炮，远程截击几乎没有对手。'
  },
  'F-14AN3': {
    id: 'F-14AN3', name: 'F-14AN3 读心者', tag: '改装', gen: 2.5, year: 2001, hp: 265,
    nation: 'UN', stats: { ACC: 4, PWR: 3, MOB: 3, RNG: 4, SNS: 4, ANT: 3 }, traits: ['MT-05', 'MT-21'],
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['M', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['S', 'UTILITY'], ['XL', 'SPECIAL']],
    role: 'P1', roleAlt: ['P8', 'P9'],
    desc: '联合国直辖的雄猫衍生型，背部换成天线与数据链。没有不死鸟，但整条防线的火控都听它的。'
  },
  // ═══ F-15 ═══
  'F-15J': {
    id: 'F-15J', name: 'F-15J 鹰（帝国授权）', tag: '标准', gen: 2, year: 1987, hp: 244,
    nation: 'JP', stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 }, traits: ['MT-04', 'MT-08'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY'], ['S', 'ARMOR']],
    role: 'P2', roleAlt: ['P4', 'P7', 'P9'],
    desc: '帝国授权生产的鹰。与美版几乎同规格，只是每个关节都按帝国整备班的习惯重新标注过。'
  },
  'F-15E': {
    id: 'F-15E', name: 'F-15E 打击鹰', tag: '特化', gen: 2.5, year: 1995, hp: 262,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 3, SNS: 3, ANT: 3 }, traits: ['MT-12', 'MT-08'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P1', roleAlt: ['P5', 'P9'],
    desc: '双座重打击型鹰。多出的一个 M 导弹槽与更强的火控，让它成为防线上最重的拳头。'
  },
  'F-15SMTD': {
    id: 'F-15SMTD', name: 'F-15S/MTD 高机动验证机', tag: '改装', gen: 3, year: 1998, hp: 300,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 }, traits: ['MT-04', 'MT-32'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'UTILITY'], ['S', 'UTILITY'], ['M', 'ANY']],
    role: 'P4', roleAlt: ['P2', 'P6'],
    desc: '矢量喷口与鸭翼验证机。把一台重型制空机硬拗成缠斗机，槽位也随之为近战让路。'
  },
  // ═══ F-16 ═══
  'F-16C': {
    id: 'F-16C', name: 'F-16C block50', tag: '改装', gen: 2, year: 1991, hp: 234,
    stats: { ACC: 4, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 2 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P6', roleAlt: ['P8', 'P7'],
    desc: '换装先进火控的 block50。原本的装甲槽改成第二个辅助槽，走的是纯机动路线。'
  },
  'F-16XL': {
    id: 'F-16XL', name: 'F-16XL 试验型', tag: '改装', gen: 2.5, year: 1994, hp: 245,
    stats: { ACC: 3, PWR: 4, MOB: 3, RNG: 3, SNS: 3 },
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['L', 'MISSILE'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P5', roleAlt: ['P7', 'P9'],
    desc: '曲柄箭翼验证机。挂载能力翻倍，代价是机动掉回二代平均水平。'
  },
  'F-16I': {
    id: 'F-16I', name: 'F-16I 苏法', tag: '特化', gen: 2.5, year: 1997, hp: 250,
    nation: 'IL', stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 4, ANT: 3 }, traits: ['MT-13', 'MT-38'],
    slots: [['M', 'BALLISTIC'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P7', roleAlt: ['P6', 'P8'],
    desc: '以色列的沙漠特化型。保形油箱与双导弹槽，让它能独自在沙暴里巡逻一整天。'
  },
  // ═══ F-18 ═══
  'F-18D': {
    id: 'F-18D', name: 'F-18D 双座指挥型', tag: '特化', gen: 2, year: 1993, hp: 236,
    stats: { ACC: 3, MOB: 3, SNS: 3, ANT: 4 }, traits: ['MT-33', 'MT-30'],
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['M', 'MELEE'], ['M', 'UTILITY'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['XL', 'SPECIAL']],
    role: 'P2', roleAlt: ['P5', 'P8'],
    desc: '后座指挥席版大黄蜂。牺牲一个装甲槽换两个辅助槽，是舰载编队最好用的空中指挥部。'
  },
  'F-18EF': {
    id: 'F-18EF', name: 'F-18E/F 超级大黄蜂', tag: '改装', gen: 2.5, year: 1994, hp: 262,
    stats: { ACC: 4, PWR: 3, MOB: 3, RNG: 4, SNS: 3, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['M', 'MELEE'], ['M', 'UTILITY'], ['M', 'ARMOR'], ['S', 'UTILITY'], ['XL', 'SPECIAL']],
    role: 'P4', roleAlt: ['P5', 'P7', 'P9'],
    desc: '放大版大黄蜂。航程、挂载与装甲全面上调，是二代半舰载机的标准答案。'
  },
  'F-18G': {
    id: 'F-18G', name: 'F-18G 咆哮者', tag: '特化', gen: 2.5, year: 1999, hp: 255,
    stats: { ACC: 3, MOB: 3, SNS: 4, ANT: 4 }, traits: ['MT-04', 'MT-33'],
    slots: [['M', 'BALLISTIC'], ['L', 'MISSILE'], ['M', 'UTILITY'], ['M', 'UTILITY'], ['M', 'SPECIAL'], ['S', 'ARMOR'], ['XL', 'SPECIAL']],
    role: 'P7', roleAlt: ['P2', 'P8'],
    desc: '专用电子战型。拆掉近战与部分火力，塞满干扰吊舱与特殊装备——它不负责击坠，负责让对方无法击坠。'
  },
  // ═══ F-22 ═══
  'XF-22': {
    id: 'XF-22', name: 'XF-22 试作机', tag: '标准', gen: 3, year: 1999, hp: 315,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 }, traits: ['MT-17'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']],
    role: 'P2', roleAlt: ['P8', 'P9'],
    desc: '猛禽的试作一号机。性能已被验证，但传感器与火控还没有调校到量产状态。'
  },
  'F-22A2': {
    id: 'F-22A2', name: 'F-22A 满配', tag: '改装', gen: 3, year: 2001, hp: 358,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 4, SNS: 4, ANT: 4 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ENERGY']],
    role: 'P2', roleAlt: ['P8', 'P9', 'P1'],
    desc: '满配的猛禽：ANY 槽换成能量兵装接口，装上一门试验电磁炮就能当狙击机用。'
  },
  // ═══ MiG-21 ═══
  'MiG-21U': {
    id: 'MiG-21U', name: 'MiG-21U 双座教练', tag: '标准', gen: 1, year: 1976, hp: 158,
    stats: { ACC: 1, PWR: 2, MOB: 2 },
    slots: [['M', 'BALLISTIC'], ['S', 'MELEE'], ['S', 'MISSILE'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6'],
    desc: '双座教练型。拆掉装甲与一个挂点，换来后座教员与更高的出勤率。'
  },
  'MiG-21bis': {
    id: 'MiG-21bis', name: 'MiG-21bis 改', tag: '改装', gen: 1.5, year: 1977, hp: 172,
    stats: { ACC: 2, PWR: 2, MOB: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['S', 'MISSILE'], ['S', 'SPECIAL'], ['S', 'ARMOR']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '换发与加强结构的 bis 型。背部的特殊槽终于能塞进正经的干扰或自毁装置。'
  },
  'MiG-21-93': {
    id: 'MiG-21-93', name: 'MiG-21-93 特化', tag: '特化', gen: 2.5, year: 1991, hp: 225,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P8', roleAlt: ['P7', 'P6'],
    desc: '冷战末期的一代机终极改装：新雷达、新导弹、新火控。机体还是那台机体，脑子全换了。'
  },
  // ═══ MiG-29 ═══
  'MiG-29M': {
    id: 'MiG-29M', name: 'MiG-29M 改', tag: '改装', gen: 2, year: 1997, hp: 245,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P4', roleAlt: ['P5', 'P6'],
    desc: '多用途化的支点改。L 装甲槽换成导弹挂点，从纯缠斗机变成什么都能干一点。'
  },
  'MiG-29OVT': {
    id: 'MiG-29OVT', name: 'MiG-29OVT 矢量验证', tag: '特化', gen: 2.5, year: 1998, hp: 258,
    stats: { ACC: 3, PWR: 3, MOB: 4, SNS: 3 }, traits: ['MT-32'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P6', roleAlt: ['P4'],
    desc: '全向矢量喷口验证机。能在失速边缘改出并反咬，是苏系机动哲学最极端的表达。'
  },
  'MiG-29K': {
    id: 'MiG-29K', name: 'MiG-29K 舰载型', tag: '特化', gen: 2.5, year: 1999, hp: 252,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 3 }, traits: ['MT-32', 'MT-33'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '折叠翼舰载型。耐弹射结构挤占了一个辅助槽，换来的是能从任何一条残破跑道上起飞。'
  },
  // ═══ Su-27 ═══
  'Su-27UB': {
    id: 'Su-27UB', name: 'Su-27UB 双座指挥', tag: '特化', gen: 2, year: 1994, hp: 255,
    stats: { ACC: 3, MOB: 3, SNS: 3, ANT: 4 }, traits: ['MT-32', 'MT-30'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY'], ['M', 'UTILITY']],
    role: 'P2', roleAlt: ['P4', 'P7'],
    desc: '双座指挥型侧卫。后座指挥官能看到整片空域，代价是少了一个导弹挂点。'
  },
  'Su-27M': {
    id: 'Su-27M', name: 'Su-27M 改', tag: '改装', gen: 2.5, year: 1995, hp: 260,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 3, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY'], ['M', 'MISSILE']],
    role: 'P4', roleAlt: ['P5', 'P7'],
    desc: '三翼面改型。前翼让它在低速时依然听话，背部多出的挂架则让重击更疼。'
  },
  'Su-37': {
    id: 'Su-37', name: 'Su-37 终结者', tag: '特化', gen: 2.5, year: 1997, hp: 265,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4 }, traits: ['MT-32', 'MT-35'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MISSILE'], ['L', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']],
    role: 'P4', roleAlt: ['P6', 'P9'],
    desc: '矢量推力终极侧卫。双 L 近战槽加一个万能槽，既能在视距外发射，也能贴上去把对手拆开。'
  },
  // ═══ Su-47 ═══
  'Su-47M': {
    id: 'Su-47M', name: 'Su-47M 改', tag: '改装', gen: 3, year: 2001, hp: 345,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 4, SNS: 4, ANT: 3 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['L', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']],
    role: 'P4', roleAlt: ['P6', 'P9', 'P2'],
    desc: '金雕的改进型。装甲与火控一起上调，前掠翼的怪异机动仍然是它的招牌。'
  },
  'Su-47B': {
    id: 'Su-47B', name: 'Su-47B 舰载试验', tag: '特化', gen: 3, year: 2001, hp: 330,
    stats: { ACC: 4, PWR: 3, MOB: 4, RNG: 3, SNS: 4, ANT: 3 }, traits: ['MT-06', 'MT-32'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ENERGY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '舰载化试验机。加强起落架与尾钩，ANY 槽换成能量接口，为下一代舰载机试路。'
  },
  // ═══ Type-77 ═══
  'Type-77KAI': {
    id: 'Type-77KAI', name: 'Type-77 改 击震改', tag: '改装', gen: 1.5, year: 1979, hp: 180,
    stats: { ACC: 2, PWR: 2, MOB: 2, ANT: 2 }, traits: ['MT-42', 'MT-27'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P5', 'P7'],
    desc: '帝国对击震的第一次大改：新火控、新配重、新刀。数字上提升不大，手感却完全不同。'
  },
  'Type-77MELEE': {
    id: 'Type-77MELEE', name: 'Type-77 近战特化', tag: '特化', gen: 1.5, year: 1980, hp: 175,
    stats: { ACC: 1, PWR: 2, MOB: 3 }, traits: ['MT-42', 'MT-32'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6'],
    desc: '为近战拆掉导弹槽的极端改型。三个近战挂点，是帝国“刀比弹快”信条的实物化。'
  },
  'Type-77TRAIN': {
    id: 'Type-77TRAIN', name: 'Type-77 训练型', tag: '标准', gen: 1, year: 1978, hp: 160,
    stats: { ACC: 1, PWR: 1, MOB: 2, ANT: 3 }, traits: ['MT-27'],
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P8'],
    desc: '双座训练型。武备减半、通讯加倍，专门用来把新兵活着送上第一场战斗。'
  },
  // ═══ Type-82 ═══
  'Type-82KAI': {
    id: 'Type-82KAI', name: 'Type-82 改 瑞鹤改', tag: '改装', gen: 1.5, year: 1985, hp: 188,
    stats: { ACC: 2, PWR: 2, MOB: 3, RNG: 2, SNS: 3, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '过渡型的最终改。火控追上二代标准，机动性也终于不再拖后腿。'
  },
  'Type-82CMD': {
    id: 'Type-82CMD', name: 'Type-82 指挥型', tag: '特化', gen: 1.5, year: 1984, hp: 185,
    stats: { ACC: 2, MOB: 2, SNS: 3, ANT: 4 }, traits: ['MT-32', 'MT-30'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'UTILITY']],
    role: 'P2', roleAlt: ['P4', 'P8'],
    desc: '帝国近卫的指挥型瑞鹤。多出的一组通讯与火控让整个编队像一个大脑。'
  },
  'Type-82PROTO': {
    id: 'Type-82PROTO', name: 'Type-82 试作', tag: '标准', gen: 1.5, year: 1981, hp: 176,
    stats: { ACC: 2, PWR: 2, MOB: 2, RNG: 2, SNS: 2 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P7'],
    desc: '瑞鹤的试作一号机。只装了 5 个槽就送去测试，剩下的空间留给了配重与数据记录仪。'
  },
  // ═══ Type-89 ═══
  'Type-89KAI': {
    id: 'Type-89KAI', name: 'Type-89 改 阳炎改', tag: '改装', gen: 2, year: 1991, hp: 250,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY'], ['S', 'ARMOR']],
    role: 'P2', roleAlt: ['P4', 'P7', 'P9'],
    desc: '阳炎的帝国后期改。火控与装甲都做了强化，是帝国二代机队真正的中坚。'
  },
  'Type-89EW': {
    id: 'Type-89EW', name: 'Type-89 电子战型', tag: '特化', gen: 2, year: 1992, hp: 245,
    stats: { ACC: 3, MOB: 3, SNS: 4, ANT: 4 }, traits: ['MT-04', 'MT-08'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'UTILITY'], ['M', 'UTILITY'], ['S', 'ARMOR'], ['XL', 'SPECIAL']],
    role: 'P7', roleAlt: ['P2', 'P8'],
    desc: '电子战仕样。双辅助槽加背部特殊槽，用干扰和诱饵把整条防线藏起来。'
  },
  'Type-89NIGHT': {
    id: 'Type-89NIGHT', name: 'Type-89 夜战型', tag: '特化', gen: 2, year: 1990, hp: 240,
    stats: { ACC: 3, MOB: 3, SNS: 4, ANT: 3 }, traits: ['MT-04'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P8', roleAlt: ['P9', 'P2'],
    desc: '夜战仕样。拆掉一层装甲换装低光传感器，在巢穴里比 BETA 先看见对方。'
  },
  // ═══ Type-94 ═══
  'Type-94PROTO': {
    id: 'Type-94PROTO', name: 'Type-94 试作', tag: '标准', gen: 3, year: 1993, hp: 305,
    stats: { ACC: 3, PWR: 3, MOB: 3, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P2', roleAlt: ['P4', 'P6'],
    desc: '不知火的试作机。XM3 火控只在纸面上通过验收，试飞员靠手感把它飞出了数据。'
  },
  'Type-94KAI': {
    id: 'Type-94KAI', name: 'Type-94 改 不知火改', tag: '改装', gen: 3, year: 1997, hp: 330,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P2', roleAlt: ['P8', 'P4', 'P6'],
    desc: '解开一部分槽位限制的不知火改。性能没变，但终于能换装了——这对帝国来说已经是奢侈。'
  },
  'Type-94-1C': {
    id: 'Type-94-1C', name: 'Type-94-1C 壹型丙', tag: '特化', gen: 3, year: 1998, hp: 338,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 4, SNS: 4, ANT: 4 }, traits: ['MT-18', 'MT-40'],
    slots: [['M', 'BALLISTIC'], ['L', 'ENERGY'], ['L', 'BALLISTIC'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P9', roleAlt: ['P1', 'P5'],
    desc: '电磁诱导炮的专用载机。L 能量槽与 L 实弹槽并存，是帝国唯一能稳定运用 EML 的量产型。'
  },
  // ═══ Type-97 ═══
  'Type-97KAI': {
    id: 'Type-97KAI', name: 'Type-97 改 吹雪改', tag: '改装', gen: 3, year: 1999, hp: 315,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'UTILITY'], ['S', 'ARMOR']],
    role: 'P6', roleAlt: ['P8', 'P7'],
    desc: '吹雪的改进型。还是那台便宜耐用的量产机，只是每个零件都好了半档。'
  },
  'Type-97MELEE': {
    id: 'Type-97MELEE', name: 'Type-97 近战型', tag: '特化', gen: 3, year: 1998, hp: 310,
    stats: { ACC: 3, PWR: 3, MOB: 4 }, traits: ['MT-29', 'MT-32'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '近战仕样吹雪。多装一柄长刀，把“性价比”三个字写进了刀锋里。'
  },
  'Type-02KAI': {
    id: 'Type-02KAI', name: 'Type-02 吹雪改（实战化）', tag: '改装', gen: 3, year: 2001, hp: 323,
    stats: { ACC: 4, PWR: 3, MOB: 4, RNG: 3, SNS: 4 }, traits: ['MT-29'],
    slots: [['M', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P6', roleAlt: ['P7', 'P8'],
    desc: '吹雪系的实战化最终型。把试验机上的好东西都拆下来，只留下能大量生产的那部分。'
  },
  // ═══ Type-00 ═══
  'Type-00C': {
    id: 'Type-00C', name: 'Type-00C 武御雷（量产型）', tag: '改装', gen: 3, year: 2000, hp: 338,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4 }, traits: ['MT-29', 'MT-18'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['M', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '武御雷的量产仕样。去掉一个万能槽，换来能下线的成本——对五摄家来说已经是让步。'
  },
  'Type-00R': {
    id: 'Type-00R', name: 'Type-00R 武御雷（近卫特装）', tag: '特化', gen: 3, year: 2000, hp: 362,
    stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 4, SNS: 4, ANT: 4 }, traits: ['MT-32', 'MT-18'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'ANY']],
    role: 'P2', roleAlt: ['P4', 'P6'],
    desc: '近卫专属特装。全身刃化、Blade Edge Armor 与 EML 接口全开，是帝国近战能力的上限。'
  },
  'Type-00UN': {
    id: 'Type-00UN', name: 'Type-00 UN Spec', tag: '特化', gen: 3, year: 2001, hp: 365,
    nation: 'UN', stats: { ACC: 4, PWR: 4, MOB: 4, RNG: 4, SNS: 4, ANT: 4 }, traits: ['MT-32', 'MT-18'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['XL', 'SPECIAL']],
    role: 'P2', roleAlt: ['P4', 'P6'],
    desc: '联合国规格的武御雷。装上了轨道降下与极寒组件，是樱花作战前最后一张底牌。'
  },
  // ═══ Mirage 2000 ═══
  'Mirage-2000-5': {
    id: 'Mirage-2000-5', name: 'Mirage 2000-5', tag: '改装', gen: 2, year: 1995, hp: 228,
    stats: { ACC: 4, PWR: 3, MOB: 3, RNG: 4, SNS: 4, ANT: 2 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P1', roleAlt: ['P8', 'P9'],
    desc: '换装多目标火控的后期幻影。一个 L 炮槽加两个导弹槽，是欧洲防线最省心的截击配置。'
  },
  'Mirage-2000N': {
    id: 'Mirage-2000N', name: 'Mirage 2000N 核打击型', tag: '特化', gen: 2, year: 1988, hp: 235,
    stats: { ACC: 3, PWR: 4, MOB: 3, RNG: 3, SNS: 3 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['XL', 'SPECIAL'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P5', roleAlt: ['P1'],
    desc: '核打击仕样。背部 XL 槽只为一件东西存在——那件东西平时不会挂在机上。'
  },
  'Mirage-2000D': {
    id: 'Mirage-2000D', name: 'Mirage 2000D 常规攻击型', tag: '特化', gen: 2, year: 1993, hp: 232,
    stats: { ACC: 3, PWR: 4, MOB: 3, RNG: 3, SNS: 3, ANT: 2 },
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P5', roleAlt: ['P4', 'P9'],
    desc: '常规攻击仕样。放弃部分近战换双导弹挂点，是欧洲战线最常见的对地火力节点。'
  },
  // ═══ EF-2000 ═══
  'EF-2000PROTO': {
    id: 'EF-2000PROTO', name: 'EF-2000 试作 DA1', tag: '标准', gen: 3, year: 1999, hp: 320,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 },
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P2', roleAlt: ['P4', 'P7'],
    desc: '台风的 DA1 试作机。飞控还没完全放开，但已经能看出三代机该有的样子。'
  },
  'EF-2000T': {
    id: 'EF-2000T', name: 'EF-2000 双座型', tag: '特化', gen: 3, year: 2001, hp: 345,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 4, SNS: 4, ANT: 4 }, traits: ['MT-18', 'MT-30'],
    slots: [['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['M', 'UTILITY']],
    role: 'P2', roleAlt: ['P4', 'P5'],
    desc: '双座指挥型台风。多出的辅助槽全给了通讯与数据链，是欧盟联军的空中神经中枢。'
  },
  'EF-2000G': {
    id: 'EF-2000G', name: 'EF-2000 对地型', tag: '改装', gen: 3, year: 2001, hp: 348,
    stats: { ACC: 4, PWR: 4, MOB: 3, RNG: 4, SNS: 3 },
    slots: [['L', 'BALLISTIC'], ['L', 'BALLISTIC'], ['L', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['M', 'UTILITY'], ['S', 'UTILITY']],
    role: 'P5', roleAlt: ['P1', 'P9'],
    desc: '对地仕样台风。双 L 实弹槽把重炮与支援炮一起背上，专拆要塞级关节。'
  },
  // ═══ J-8 ═══
  'J-8II': {
    id: 'J-8II', name: '歼-8II', tag: '改装', gen: 2, year: 1984, hp: 220,
    stats: { ACC: 2, PWR: 3, MOB: 3, RNG: 2, SNS: 3, ANT: 3 },
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P1', roleAlt: ['P5', 'P8'],
    desc: '两侧进气的大改型。雷达更大、腿更长，是中华战线撑过八十年代的主力。'
  },
  'J-8D': {
    id: 'J-8D', name: '歼-8D 受油型', tag: '特化', gen: 2, year: 1990, hp: 226,
    stats: { ACC: 2, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 4 },
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'MISSILE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P8', roleAlt: ['P1', 'P9'],
    desc: '加装受油管的远程型。多出一个导弹槽，能在防线上空待更久。'
  },
  'J-8X': {
    id: 'J-8X', name: '歼-8X 特化', tag: '特化', gen: 2.5, year: 1996, hp: 245,
    stats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 4, ANT: 4 },
    slots: [['L', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['S', 'ARMOR'], ['M', 'UTILITY']],
    role: 'P9', roleAlt: ['P1', 'P8'],
    desc: '歼-8 系列的终点。换了能量兵装接口与新雷达，老机体终于有了打三代机的资格。'
  },
  // ═══ J-10 ═══
  'J-10A': {
    id: 'J-10A', name: '歼-10A', tag: '改装', gen: 2, year: 1996, hp: 240,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P7'],
    desc: '量产型歼-10。鸭翼加矢量喷口的组合让它在近距缠斗里几乎不讲道理。'
  },
  'J-10B': {
    id: 'J-10B', name: '歼-10B', tag: '特化', gen: 2.5, year: 1999, hp: 252,
    stats: { ACC: 3, PWR: 3, MOB: 4, RNG: 3, SNS: 4, ANT: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'ENERGY'], ['M', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P4', roleAlt: ['P6', 'P9'],
    desc: '换装相控阵雷达与能量接口的改进型。静不稳定布局配新火控，是中华战线最锋利的刀。'
  },
  'J-10X': {
    id: 'J-10X', name: '歼-10X 高机动验证机', tag: '特化', gen: 2.5, year: 1998, hp: 248,
    stats: { ACC: 3, PWR: 3, MOB: 4, SNS: 3 },
    slots: [['M', 'BALLISTIC'], ['M', 'MELEE'], ['M', 'MISSILE'], ['M', 'MELEE'], ['S', 'ARMOR'], ['S', 'UTILITY']],
    role: 'P6', roleAlt: ['P4', 'P7'],
    desc: '高机动验证机。双近战槽加矢量喷口，专门验证“在巢穴里贴脸打”的战术。'
  }
};

const variants = [];
for (const base of bases) {
  const defs = (base.variants || []).map(id => variantDefs[id]).filter(Boolean);
  for (const def of defs) variants.push(makeVariant(base, def));
}

// 基础机统一补 baseName；变体补 baseName
for (const m of bases) m.baseName = m.name;

export const mechaBase = bases;
export const mechaVariants = variants;
export const mecha = [...bases, ...variants];

const CHASSIS_MAP = new Map(mecha.map(m => [m.id, m]));
export function chassisById(id) { return CHASSIS_MAP.get(id) || null; }
export function baseOf(m) { return m && m.baseId ? (CHASSIS_MAP.get(m.baseId) || null) : (m || null); }
export function variantsOf(baseId) { return variants.filter(v => v.baseId === baseId); }
export function isVariant(m) { return !!(m && m.baseId); }

export default mecha;
