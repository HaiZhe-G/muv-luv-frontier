// 战术机武装（SPEC §2.3 / 讨论稿 09 §3.7，远行星号式槽位挂载件）
// ─────────────────────────────────────────────────────────────
// 字段说明（v3）：
//   id/name      唯一 ID / 显示名
//   class        武器大类（8 类，每类 5—10 件）：ASSAULT_GUN 突击炮 / BLADE 近战
//                MISSILE 导弹 / SUPPORT_GUN 支援火炮 / ARMOR 装甲
//                ELECTRONIC 辅助电子 / ENERGY 能量 / SPECIAL 特殊
//   size         S/M/L/XL（必须等于槽位大小）
//   type         BALLISTIC/ENERGY/MISSILE/MELEE/UTILITY/ARMOR/SPECIAL/ANY（槽位类型匹配）
//   stats        属性加值 → loadout.weaponStats() 汇总后进入 unitStats；键：
//                ACC/PWR/MOB/RNG/SNS（参与最终属性；可为负，负重件扣机动）
//                ANT（通讯天线，仅 UI/CMD·EXE 提示，不参与 5 项主判定）
//   effects      非属性类战斗效果（供 weaponCards / tooltip 显示）：
//                {type:'battle', key:'chance'|'damage'|'tl'|'ignore'|'self', value, note}
//   cardFamilies 生成战术卡用的卡族（ASSAULT/FIRE/SNIPE/GUARD/RECON/C2/MOB/SPC）
//   special      特殊机制代码（只允许对得上 sim/battle.js SPECIAL_META 的键，或 null）
//   tags         换装/特性协同标签（保留旧标签，供 traits/cards 使用）
//   desc         图鉴风味文本
// ─────────────────────────────────────────────────────────────
export const WEAPON_CLASSES = Object.freeze([
  { id: 'ASSAULT_GUN', label: '突击炮', desc: '腕部/腿部主炮，火力基线' },
  { id: 'BLADE', label: '近战兵装', desc: '长刀、短刀、斧、大剑' },
  { id: 'MISSILE', label: '导弹吊舱', desc: '肩部/背部外挂齐射弹' },
  { id: 'SUPPORT_GUN', label: '支援火炮', desc: '模块炮、机炮、超视距炮' },
  { id: 'ARMOR', label: '装甲', desc: '附加装甲、反应装甲、涂层' },
  { id: 'ELECTRONIC', label: '辅助电子', desc: '跳跃单元、副臂、火控、电子战' },
  { id: 'ENERGY', label: '能量兵装', desc: '电磁诱导炮、粒子/激光兵装' },
  { id: 'SPECIAL', label: '特殊装备', desc: '自毁、诱饵、轨道/战役层装备' }
]);

// 默认填充：effects/cardFamilies 可省略
const W = (o) => ({
  effects: [],
  cardFamilies: [],
  special: null,
  tags: [],
  ...o
});

export const weapons = [
  // ═══════════════════ 突击炮（10）═══════════════════
  W({
    id: 'WS-16A', name: 'WS-16A 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '一代', '美国'],
    effects: [{ type: 'battle', key: 'chance', value: -0.01, note: '弹量少，持续压制弱' }],
    desc: '20mm 同轴炮 + 105mm 主炮的一代早期组合。弹量少、后坐大，但足以撬开兵士级的壳。'
  }),
  W({
    id: 'WS-16B', name: 'WS-16B 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, RNG: 1 }, cardFamilies: ['FIRE', 'GUARD'], tags: ['突击炮', '通用'],
    effects: [{ type: 'battle', key: 'chance', value: 0.01, note: '全行业标准弹道，校射容易' }],
    desc: '36mm + 120mm 的全行业标准型。从美日到中欧都以它作为火力基线，坏了随便找个仓库都能修。'
  }),
  W({
    id: 'WS-16C', name: 'WS-16C 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 2 }, cardFamilies: ['FIRE', 'ASSAULT'], tags: ['突击炮', '二代'],
    desc: 'WS 系最终型，加强药室与供弹链。2001 年停产前，几乎所有二代机的腕部都挂过它。'
  }),
  W({
    id: 'Type-87', name: 'Type-87 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, MOB: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '日本'],
    effects: [{ type: 'battle', key: 'damage', value: 0.03, note: '日制弹药对关节部有针对性' }],
    desc: 'RG-36 + GG-120 的日本标准组合。帝国卫士闭着眼也能完成分解结合。'
  }),
  W({
    id: 'AMWS-21', name: 'AMWS-21 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 2, PWR: 1, RNG: 1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['突击炮', '激光联动', '二代'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '与机载火控同步，弹着点自寻' }],
    desc: 'F-15 系的激光联动突击炮，有效射程三公里以上。与机载火控同步时，弹着点会自己找上门。'
  }),
  W({
    id: 'A-97', name: 'A-97 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, MOB: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '苏联'],
    effects: [{ type: 'battle', key: 'chance', value: -0.01, note: '粗糙工艺，精射略差' }],
    desc: 'WS-16C 的苏联再设计。更粗糙、更耐冻、更容易在野战条件下粗暴使用。'
  }),
  W({
    id: 'GWS-9', name: 'GWS-9 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, MOB: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '欧盟'],
    desc: '比 WS-16C 轻小两成的欧盟通用炮。装在台风与狮鹫上时，重心几乎感觉不到。'
  }),
  W({
    id: 'FWS-G1', name: 'FWS-G1 突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, RNG: 1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['突击炮', '法国', '欧盟'],
    desc: '法国达索配套的紧凑型突击炮，弹道平直，适合三角翼机体的高速掠过式射击。'
  }),
  W({
    id: 'Type-82C', name: 'Type-82C 短托突击炮', class: 'ASSAULT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '中国'],
    desc: 'WS 系缩短枪托的授权改型，为歼-8 的机体重心重新配平。精度稍差，但便宜得惊人。'
  }),
  W({
    id: 'WS-16C-L', name: 'WS-16C 长身管型', class: 'ASSAULT_GUN', size: 'L', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 2, RNG: 1, MOB: -1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['突击炮', '三代'],
    effects: [{ type: 'battle', key: 'chance', value: 0.01, note: '高初速弹穿深好' }],
    desc: '三代机腕部挂载的长身管改型，牺牲射速换取穿深，配高初速弹时能打穿突进级的正面。'
  }),

  // ═══════════════════ 近战兵装（10）═══════════════════
  W({
    id: 'Type-74', name: 'Type-74 PB 长刀', class: 'BLADE', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['ASSAULT'], tags: ['近战长刀', '日本'],
    desc: '日本帝国标准长刀，美方编号 CIWS-2A。近战流的入门核心件，刀身配重经过几代卫士的手感校正。'
  }),
  W({
    id: 'CIWS-2A', name: 'CIWS-2A 长刀', class: 'BLADE', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['ASSAULT'], tags: ['近战长刀', '通用'],
    desc: 'Type-74 的美方编号版本，日美通用。刀柄末端可以接上抛绳，用于在巢穴里回收。'
  }),
  W({
    id: 'Type-77-B', name: 'Type-77 大刀', class: 'BLADE', size: 'M', type: 'MELEE',
    stats: { PWR: 2, MOB: -1 }, cardFamilies: ['ASSAULT'], tags: ['近战长刀', '中国'],
    effects: [{ type: 'battle', key: 'chance', value: -0.02, note: '初动慢半拍' }],
    desc: '中华战线的大刀，重心靠近刀尖。挥下去就是一次重击，代价是初动比别人慢半拍。'
  }),
  W({
    id: 'BWS-8', name: 'BWS-8 Flugelberte', class: 'BLADE', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 2 }, cardFamilies: ['ASSAULT'], tags: ['近战长刀', '德国', '欧盟'],
    effects: [{ type: 'battle', key: 'damage', value: 0.05, note: '斧刃角度专破前臂甲' }],
    desc: '德制单手战斧，台风的标志性近战件。斧刃角度专为劈开要击级的前臂甲设计。'
  }),
  W({
    id: 'Falcate', name: 'Falcate 镰尖剑', class: 'BLADE', size: 'M', type: 'MELEE',
    stats: { ACC: 2 }, cardFamilies: ['ASSAULT', 'SNIPE'], tags: ['近战长刀', '法国', '欧盟'],
    effects: [{ type: 'battle', key: 'ignore', value: 1, note: '镰形刀尖专破格挡前臂' }],
    desc: '镰刀形刀尖，专破要击级的格挡前臂。阵风的卫士管它叫“开罐器”。'
  }),
  W({
    id: 'SU-HEAVY', name: '苏制重长刀', class: 'BLADE', size: 'L', type: 'MELEE',
    stats: { PWR: 2, MOB: -2 }, cardFamilies: ['ASSAULT', 'GUARD'], tags: ['近战长刀', '苏联'],
    effects: [{ type: 'battle', key: 'damage', value: 0.06, note: '刀背厚可当盾用' }],
    desc: '《全史》未载苏制长刀，按同期标准推定的重刃。刀背厚得可以当盾牌用。'
  }),
  W({
    id: 'BWS-3', name: 'BWS-3 Great Sword', class: 'BLADE', size: 'L', type: 'MELEE',
    stats: { PWR: 2, ACC: 1, MOB: -1 }, cardFamilies: ['ASSAULT'], tags: ['近战长刀', '德国', '欧盟'],
    desc: '双手大剑，长度超过机体身高的一半。EF-2000 用它贯穿要塞级的关节缝隙。'
  }),
  W({
    id: 'XCIWS-2B', name: 'XCIWS-2B 试作长刀', class: 'BLADE', size: 'L', type: 'MELEE',
    stats: { ACC: 1, PWR: 1, MOB: 1 }, cardFamilies: ['ASSAULT', 'MOB'], tags: ['近战长刀', '试作'],
    desc: '为测试机准备的直刃长刀，刀身更直、锁栓更复杂。可靠性一般，但斩击手感极佳。'
  }),
  W({
    id: 'Type-65', name: 'Type-65 PB 短刀', class: 'BLADE', size: 'S', type: 'MELEE',
    stats: { ACC: 1, MOB: 1 }, cardFamilies: ['ASSAULT', 'MOB'], tags: ['近战短刀', '日本'],
    desc: '腕鞘短刀，与 CIWS-1 同型。贴身被兵士级抱住时，它比长刀更快。'
  }),
  W({
    id: 'CIWS-1A', name: 'CIWS-1A 短刀', class: 'BLADE', size: 'S', type: 'MELEE',
    stats: { ACC: 1 }, cardFamilies: ['ASSAULT'], tags: ['近战短刀', '通用'],
    desc: '多用途短刀，F-4 与 MiG-21 的标配。切线缆、撬舱门、捅关节，什么都能干。'
  }),

  // ═══════════════════ 导弹吊舱（10）═══════════════════
  W({
    id: 'SRML', name: '短程导弹吊舱', class: 'MISSILE', size: 'S', type: 'MISSILE',
    stats: { PWR: 1, RNG: 1 }, cardFamilies: ['FIRE'], tags: ['导弹吊舱', '一代'],
    effects: [{ type: 'battle', key: 'chance', value: 0.01, note: '无制导，靠数量覆盖' }],
    desc: '一代机肩部外挂的小型齐射弹。没有制导，胜在数量与便宜。'
  }),
  W({
    id: 'AIM-9X', name: 'AIM-9X 响尾蛇', class: 'MISSILE', size: 'S', type: 'MISSILE',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['FIRE', 'ASSAULT'], tags: ['导弹吊舱', '美国'],
    desc: '红外成像格斗弹，能大离轴发射。肩部吊舱里塞两发，近战前先给对方一个下马威。'
  }),
  W({
    id: 'ATACMS', name: 'MGM-140 ATACMS', class: 'MISSILE', size: 'M', type: 'MISSILE',
    stats: { PWR: 2, RNG: 1, MOB: -1 }, cardFamilies: ['FIRE'], tags: ['导弹吊舱', '二代', '美国'],
    effects: [{ type: 'battle', key: 'damage', value: 0.04, note: '破片战斗部专拆集群' }],
    desc: 'Type-92 派生、雷达前置的战术导弹。F-16 与 F-18 的常见挂载，专拆集群。'
  }),
  W({
    id: 'T92MSL', name: 'Type-92 自律多用途弹', class: 'MISSILE', size: 'M', type: 'MISSILE',
    stats: { ACC: 1, PWR: 1, RNG: 1, MOB: -1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['导弹吊舱', '日本'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '相控阵制导，十六发一次性' }],
    desc: '相控阵制导的自律弹，十六发一次性。使命只有一个：在激光级点亮防线之前打掉它。'
  }),
  W({
    id: 'CNPOD', name: '统一中华战线吊舱', class: 'MISSILE', size: 'M', type: 'MISSILE',
    stats: { PWR: 1, RNG: 1, MOB: -1 }, cardFamilies: ['FIRE'], tags: ['导弹吊舱', '中国'],
    desc: '为 F-CK-1 与歼-10 系准备的兼容吊舱，能挂 F-16 系的弹药，后勤上省了大事。'
  }),
  W({
    id: 'TORPEDO', name: '鱼雷发射模块', class: 'MISSILE', size: 'M', type: 'MISSILE',
    stats: { PWR: 2, MOB: -2 }, cardFamilies: ['FIRE'], tags: ['导弹吊舱', 'TSA'],
    desc: 'TSA 水下运用模块。从海水里浮起的 BETA 集群，对它是没有防备的。'
  }),
  W({
    id: 'AIM-120', name: 'AIM-120 中距弹', class: 'MISSILE', size: 'M', type: 'MISSILE',
    stats: { ACC: 2, PWR: 1, RNG: 2, MOB: -1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['导弹吊舱', '美国'],
    desc: '主动雷达制导中距弹。发射后不管，是防线中段最常见的“安静的答案”。'
  }),
  W({
    id: 'AIM-54', name: 'AIM-54 不死鸟', class: 'MISSILE', size: 'L', type: 'MISSILE',
    stats: { PWR: 2, RNG: 2, SNS: 1, MOB: -1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['导弹吊舱', '海军', '美国'],
    effects: [{ type: 'battle', key: 'damage', value: 0.08, note: '集束战斗部清空走廊' }],
    desc: '集束战斗部的重型远程导弹。F-14 可挂六发，一次齐射足以清空一条走廊。'
  }),
  W({
    id: 'AIM-54SU', name: 'AIM-54 苏授权型', class: 'MISSILE', size: 'L', type: 'MISSILE',
    stats: { PWR: 2, RNG: 2, SNS: 1, MOB: -1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['导弹吊舱', '苏联'],
    desc: '苏联授权生产的版本，MiG-31 最多能挂十发。它存在的意义就是让整片空域同时安静。'
  }),
  W({
    id: 'VLS-12', name: '12 连装 VLS', class: 'MISSILE', size: 'L', type: 'MISSILE',
    stats: { PWR: 3, RNG: 1, MOB: -2 }, cardFamilies: ['FIRE'], tags: ['导弹吊舱', '试作'],
    special: 'BARRAGE',
    desc: 'A-12 的主武装，垂直发射后转向俯冲。一次齐射覆盖一个街区，代价是整备班要通宵。'
  }),

  // ═══════════════════ 支援火炮 / 固定武装（7）═══════════════════
  W({
    id: 'Mk57-105', name: 'Mk.57 105mm 模块炮', class: 'SUPPORT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, RNG: 1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['支援火炮', '欧盟'],
    desc: 'ETCSF 计划的 105mm 模块，曲射与直射两用。一个模块打光就换一个，像换弹匣一样。'
  }),
  W({
    id: 'Mk57-155', name: 'Mk.57 155mm 模块炮', class: 'SUPPORT_GUN', size: 'L', type: 'BALLISTIC',
    stats: { PWR: 2, RNG: 2, MOB: -1 }, cardFamilies: ['FIRE'], tags: ['支援火炮', '欧盟'],
    effects: [{ type: 'battle', key: 'damage', value: 0.05, note: '152/155 级榴弹对集群' }],
    desc: '105mm 模块的放大版。曲射时靠前方观察员校射，落点覆盖整条散兵线。'
  }),
  W({
    id: 'T92-105', name: 'Type-92 105mm 支援炮', class: 'SUPPORT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1, RNG: 1 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['支援火炮', '日本'],
    desc: '帝国炮兵为战术机改装的短管榴弹炮，主要用来在防线后方点名要击级关节。'
  }),
  W({
    id: 'Mk57-220', name: 'Mk.57 220mm 模块炮', class: 'SUPPORT_GUN', size: 'L', type: 'BALLISTIC',
    stats: { PWR: 2, RNG: 3, MOB: -2 }, cardFamilies: ['FIRE', 'SNIPE'], tags: ['支援火炮', '欧盟'],
    effects: [{ type: 'battle', key: 'chance', value: -0.02, note: '需前方观察员校射' }],
    desc: '射程二十公里的重型支援炮。需要前方观察员校射，一旦命中，要塞级的关节也会裂开。'
  }),
  W({
    id: 'GAU-8', name: 'GAU-8 双联装炮', class: 'SUPPORT_GUN', size: 'L', type: 'BALLISTIC',
    stats: { PWR: 2, ACC: 1, MOB: -1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '固定武装', 'A-10专用', '美国'],
    special: 'BARRAGE',
    desc: 'A-10 专用的双联七管无壳弹机炮。为击穿战车级背甲而生，开火时整台机体都在后退。'
  }),
  W({
    id: 'GAU-22', name: 'GAU-22 三管机炮', class: 'SUPPORT_GUN', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, cardFamilies: ['FIRE'], tags: ['突击炮', '固定武装', '美国'],
    desc: '内置三管 25mm 机炮的吊舱型。弹道密集，适合在近距离把兵士级打成两截。'
  }),
  W({
    id: '1200MM', name: '1200mm 超视距炮', class: 'SUPPORT_GUN', size: 'XL', type: 'SPECIAL',
    stats: { RNG: 3, PWR: 2, MOB: -2 }, cardFamilies: ['SNIPE', 'FIRE'], tags: ['支援火炮', '试作', '战役层'],
    effects: [{ type: 'battle', key: 'chance', value: 0.03, note: '依赖前方观察与卫星校射' }],
    desc: '射程五百公里的超视距炮，依赖前方观察与卫星。三发之后必须过热冷却。'
  }),

  // ═══════════════════ 装甲（9）═══════════════════
  W({
    id: 'ADDARMOR', name: '附加装甲块', class: 'ARMOR', size: 'S', type: 'ARMOR',
    stats: {}, cardFamilies: ['GUARD'], tags: ['附加装甲', '通用'],
    desc: '通用螺栓固定的附加装甲，便宜、脏、但真能多挨一发。'
  }),
  W({
    id: 'REACTIVE', name: '反应装甲块', class: 'ARMOR', size: 'S', type: 'ARMOR',
    stats: {}, cardFamilies: ['GUARD'], tags: ['附加装甲', '爆炸反应'],
    effects: [{ type: 'battle', key: 'damage', value: 0.04, note: '对爆炸类/HEAT 特别有效' }],
    desc: '对 HEAT 与爆炸类伤害特别有效的反应装甲。被激光级照射时它救不了你。'
  }),
  W({
    id: 'LASERCOAT', name: '抗激光涂层', class: 'ARMOR', size: 'S', type: 'ARMOR',
    stats: {}, cardFamilies: ['GUARD'], tags: ['抗激光涂层'],
    special: 'SMOKE',
    effects: [{ type: 'battle', key: 'chance', value: 0.03, note: '部分反射激光能量' }],
    desc: '能部分反射激光能量的涂层。涂一次要三天，但激光级时代的三天很值。'
  }),
  W({
    id: 'COLDKIT', name: '极寒地区组件', class: 'ARMOR', size: 'S', type: 'ARMOR',
    stats: {}, cardFamilies: ['GUARD'], tags: ['附加装甲', '极寒'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '极寒战线不减速' }],
    desc: '寒区整备套件：保温蒙皮、低温润滑与座舱加热。在阿拉斯加，它比一门炮更能保命。'
  }),
  W({
    id: 'T92ARMOR', name: 'Type-92 追加装甲', class: 'ARMOR', size: 'M', type: 'ARMOR',
    stats: { MOB: -1 }, cardFamilies: ['GUARD'], tags: ['附加装甲', '日本'],
    desc: '日系标志性的追加装甲。与长刀配重一起调校，不会让机体重心偏太多。'
  }),
  W({
    id: 'DS-3', name: 'DS-3 Schürzen', class: 'ARMOR', size: 'M', type: 'ARMOR',
    stats: { MOB: -1 }, cardFamilies: ['GUARD', 'ASSAULT'], tags: ['附加装甲', '苏联'],
    effects: [{ type: 'battle', key: 'damage', value: 0.03, note: '倾斜反应装甲先炸后还手' }],
    desc: '斜面反应装甲加超碳刃的苏东德组件。挨打时它会先炸，然后你才有机会还手。'
  }),
  W({
    id: 'BUCKLER', name: '圆盾 Round Buckler', class: 'ARMOR', size: 'M', type: 'ARMOR',
    stats: { MOB: -1 }, cardFamilies: ['GUARD', 'ASSAULT'], tags: ['附加装甲', '中国'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '盾面可兼作砸击' }],
    desc: '中华战线的圆盾，兼作近战砸击件。盾面凹进去的地方，都是替卫士挡下来的战绩。'
  }),
  W({
    id: 'HEAVYARMOR', name: '重型复合装甲', class: 'ARMOR', size: 'L', type: 'ARMOR',
    stats: { MOB: -2, SNS: -1 }, cardFamilies: ['GUARD'], tags: ['附加装甲', '重型'],
    effects: [{ type: 'battle', key: 'damage', value: 0.10, note: '突进级要咬两次才咬得穿' }],
    desc: '为重型机设计的整体式复合装甲。装上之后机动会变差，但突进级得咬两次才咬得穿。'
  }),
  W({
    id: 'PRESSURE', name: '潜水耐压组件', class: 'ARMOR', size: 'L', type: 'ARMOR',
    stats: { MOB: -2 }, cardFamilies: ['GUARD'], tags: ['附加装甲', 'TSA'],
    desc: 'TSA 的水下运用组件。深海里的 BETA 巢穴，比陆地上更难被常规部队发现。'
  }),

  // ═══════════════════ 辅助电子（10）═══════════════════
  W({
    id: 'ANTENNA', name: '通讯天线强化组件', class: 'ELECTRONIC', size: 'S', type: 'UTILITY',
    stats: { SNS: 1, ANT: 2 }, cardFamilies: ['C2'], tags: ['电子战', '指挥'],
    desc: '加装天线阵列，同时提升指挥力与执行力。编队指挥机最爱的改装。'
  }),
  W({
    id: 'SMOKE', name: '烟雾/干扰弹', class: 'ELECTRONIC', size: 'S', type: 'UTILITY',
    stats: {}, cardFamilies: ['GUARD'], tags: ['电子战'], special: 'SMOKE',
    desc: '吊舱诱饵与烟幕。不改命中率，但能让对方的索敌读数变成一片雪花。'
  }),
  W({
    id: 'XM3', name: 'XM3 火控系统', class: 'ELECTRONIC', size: 'S', type: 'UTILITY',
    stats: { ACC: 1, MOB: 1 }, cardFamilies: ['C2', 'RECON'], tags: ['相控阵雷达', 'UN'],
    special: 'DATALINK',
    effects: [{ type: 'battle', key: 'chance', value: 0.03, note: '学习型火控越打越顺' }],
    desc: '联合国主导的下一代火控。操作逻辑反直觉，但适应之后机体像是长在身上。'
  }),
  W({
    id: 'FWJUMP', name: '前掠翼跳跃单元', class: 'ELECTRONIC', size: 'S', type: 'UTILITY',
    stats: { MOB: 1 }, cardFamilies: ['MOB'], tags: ['跳跃单元', '试作'],
    desc: '前掠翼配套的小型跳跃组件。低速机动近乎离谱，落地时却意外地稳。'
  }),
  W({
    id: 'FUELTANK', name: '外挂燃料箱', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { RNG: 1 }, cardFamilies: ['C2'], tags: ['Mount Pylon'],
    desc: '航程增加三成的外挂箱，可以抛投。撤退时它比任何武器都重要。'
  }),
  W({
    id: 'SUBARM', name: '副臂 Sub-arm', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { ACC: 1 }, cardFamilies: ['GUARD', 'C2'], tags: ['副臂'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '可向正后方开火' }],
    desc: '可向正后方开火的副臂。被夹击时，它能把“背后”变成“正面”。'
  }),
  W({
    id: 'VGJUMP', name: '可变翼跳跃单元', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { MOB: 1 }, cardFamilies: ['MOB'], tags: ['跳跃单元'],
    desc: '可变翼跳跃组件。转场更快、落地更稳，是二代机与一代机之间最直观的差距。'
  }),
  W({
    id: 'TVC', name: '推力矢量喷口', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { MOB: 2 }, cardFamilies: ['MOB'], tags: ['跳跃单元'], special: 'FEIGN',
    desc: '三元矢量喷口。换向不计惩罚，缠斗时能把对手绕进自己的节奏里。'
  }),
  W({
    id: 'T91JUMP', name: 'Type-91 跳跃单元', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { MOB: 1 }, cardFamilies: ['MOB'], tags: ['跳跃单元', '日本'],
    desc: '日系三代标准跳跃单元。整备班喜欢它，因为坏了只需要换三个模块。'
  }),
  W({
    id: 'EWPOD', name: '电子战吊舱', class: 'ELECTRONIC', size: 'M', type: 'UTILITY',
    stats: { SNS: 1 }, cardFamilies: ['C2', 'RECON'], tags: ['电子战'], special: 'JAM',
    desc: '对敌方指挥链注入噪声的吊舱。战争里最常见的一句话是“刚才那是什么”。'
  }),

  // ═══════════════════ 能量兵装（6）═══════════════════
  W({
    id: 'LASER-CIWS', name: '激光近防系统', class: 'ENERGY', size: 'S', type: 'ENERGY',
    stats: { ACC: 1, SNS: 1 }, cardFamilies: ['GUARD'], tags: ['能量', '近防'],
    effects: [{ type: 'battle', key: 'chance', value: 0.03, note: '点防御拦截小型目标' }],
    desc: '短距激光点防御。打不穿要塞级，但能把扑上来的兵士级一枚枚点掉。'
  }),
  W({
    id: 'PLC-01', name: 'PLC-01 粒子炮', class: 'ENERGY', size: 'S', type: 'ENERGY',
    stats: { ACC: 1, PWR: 1, MOB: 1 }, cardFamilies: ['FIRE'], tags: ['能量', '试作'],
    desc: '肩载粒子手枪，弹道笔直无下坠。功率小，但没有任何弹药后勤负担。'
  }),
  W({
    id: 'EML-99S', name: 'EML-99S 短管电磁炮', class: 'ENERGY', size: 'M', type: 'ENERGY',
    stats: { ACC: 1, PWR: 1, RNG: 1 }, cardFamilies: ['SNIPE'], tags: ['能量', 'EML'],
    desc: '电磁诱导炮的紧凑型，供中型槽使用。初速高、后坐小，穿深略逊于长管型。'
  }),
  W({
    id: 'EML-99X', name: 'EML-99X 电磁诱导炮', class: 'ENERGY', size: 'L', type: 'ENERGY',
    stats: { ACC: 2, PWR: 2, RNG: 1 }, cardFamilies: ['SNIPE', 'FIRE'], tags: ['支援火炮', 'EML', '专用'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '800 发/分，带独立冷却槽' }],
    desc: '800 发/分的电磁诱导炮，带独立冷却槽。仅 Type-94-1C、Type-00R 等少数机体能有效运用。'
  }),
  W({
    id: 'EML-99X2', name: 'EML-99X2 改良电磁炮', class: 'ENERGY', size: 'L', type: 'ENERGY',
    stats: { ACC: 2, PWR: 3, RNG: 2, MOB: -1 }, cardFamilies: ['SNIPE'], tags: ['支援火炮', 'EML', '试作'],
    special: 'AP',
    desc: '加长加速段的试作型。一发就能撕开要塞级的正面甲，代价是散热系统几乎占满背部。'
  }),
  W({
    id: 'RAILGUN', name: '磁轨炮', class: 'ENERGY', size: 'L', type: 'ENERGY',
    stats: { ACC: 1, PWR: 2, RNG: 3, MOB: -2 }, cardFamilies: ['SNIPE'], tags: ['支援火炮', '试作'],
    special: 'AP',
    effects: [{ type: 'battle', key: 'chance', value: -0.02, note: '充能期间无法机动' }],
    desc: 'A-12 背部主炮，弹丸以数倍音速出膛。发射时的电磁噪声能让方圆一公里的通讯停摆。'
  }),

  // ═══════════════════ 特殊装备（7）═══════════════════
  W({
    id: 'ORBITAL-PACK', name: '轨道降下装备', class: 'SPECIAL', size: 'XL', type: 'SPECIAL',
    stats: { MOB: 1 }, cardFamilies: ['C2'], tags: ['轨道装备', 'UN'],
    effects: [{ type: 'battle', key: 'chance', value: 0.02, note: '轨道投送，抢占先手' }],
    desc: '联合国轨道降下模块。挂在背部时可以当指挥中继，也能把整台机体塞进大气层。'
  }),
  W({
    id: 'DECOY-S', name: '小型诱饵荚舱', class: 'SPECIAL', size: 'S', type: 'SPECIAL',
    stats: {}, cardFamilies: ['C2'], tags: ['诱饵'], special: 'DECOY',
    desc: '一次性假目标荚舱。放出三个热信号之后，敌人会有一小段时间不知道该打谁。'
  }),
  W({
    id: 'DECOY-CN', name: '中华战线诱饵组', class: 'SPECIAL', size: 'M', type: 'SPECIAL',
    stats: {}, cardFamilies: ['C2'], tags: ['诱饵', '中国'], special: 'DECOY',
    desc: '统一中华战线的诱饵与假阵地套装。便宜、量大，能把一整条进攻路线都装满假目标。'
  }),
  W({
    id: 'S-11', name: 'S-11 自毁系统', class: 'SPECIAL', size: 'S', type: 'SPECIAL',
    stats: {}, cardFamilies: ['SPC'], tags: ['自毁装置'], special: 'OVERLOAD',
    effects: [{ type: 'battle', key: 'self', value: 25, note: '引爆自身换取一次核心打击' }],
    desc: '威力接近战术核的自毁装置。能取出投掷，也能平端引爆——这是卫士最后的体面。'
  }),
  W({
    id: 'NBC-POD', name: 'NBC 洗消吊舱', class: 'SPECIAL', size: 'S', type: 'SPECIAL',
    stats: { SNS: 1 }, cardFamilies: ['SPC', 'RECON'], tags: ['电子战', 'NBC'], special: 'SMOKE',
    desc: '核生化洗消与烟幕两用吊舱。BETA 体液污染区里，它是比枪更重要的装备。'
  }),
  W({
    id: 'OBL-POD', name: 'Operation By Light 组件', class: 'SPECIAL', size: 'L', type: 'SPECIAL',
    stats: { ACC: 1, SNS: 1 }, cardFamilies: ['C2', 'SPC'], tags: ['试作', 'UN'], special: 'DATALINK',
    desc: '联合国“以光作战”计划的地面节点。把整条防线的火控数据压进一台机体里。'
  }),
  W({
    id: 'TACTICALNUKE', name: '大型战术核导弹', class: 'SPECIAL', size: 'XL', type: 'SPECIAL',
    stats: { PWR: 3 }, cardFamilies: ['SPC'], tags: ['导弹吊舱', '战役层'], special: 'DECAP',
    effects: [{ type: 'battle', key: 'damage', value: 0.25, note: '战役层手段，不进常规单场卡池' }],
    desc: '不进单场卡池的战略手段。按下发射钮的人，通常不会出现在庆功名单上。'
  })
];

export default weapons;
