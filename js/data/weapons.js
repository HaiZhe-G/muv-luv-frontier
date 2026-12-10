// 战术机武装（SPEC §2.3 / 讨论稿 09 §3.7 精选）
// size ∈ S/M/L/XL；type ∈ BALLISTIC/ENERGY/MISSILE/MELEE/UTILITY/ARMOR/SPECIAL
// stats 为武装提供的属性加值（N 点），tags 为换装/卡池可用标签
export const weapons = [
  // ── 实弹·突击炮 ──
  {
    id: 'WS-16A', name: 'WS-16A 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '一代'],
    desc: '20mm 同轴炮 + 105mm 主炮的一代早期组合。弹量少、后坐大，但足以撬开兵士级的壳。'
  },
  {
    id: 'WS-16B', name: 'WS-16B 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '通用'],
    desc: '36mm + 120mm 的全行业标准型。从美日到中欧都以它作为火力基线，坏了随便找个仓库都能修。'
  },
  {
    id: 'WS-16C', name: 'WS-16C 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 2 }, tags: ['突击炮', '二代'],
    desc: 'WS 系最终型，加强药室与供弹链。2001 年停产前，几乎所有二代机的腕部都挂过它。'
  },
  {
    id: 'Type-87', name: 'Type-87 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '日本'],
    desc: 'RG-36 + GG-120 的日本标准组合。帝国卫士闭着眼也能完成分解结合。'
  },
  {
    id: 'AMWS-21', name: 'AMWS-21 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 2, PWR: 1 }, tags: ['突击炮', '激光联动', '二代'],
    desc: 'F-15 系的激光联动突击炮，有效射程三公里以上。与机载火控同步时，弹着点会自己找上门。'
  },
  {
    id: 'A-97', name: 'A-97 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '苏联'],
    desc: 'WS-16C 的苏联再设计。更粗糙、更耐冻、更容易在野战条件下粗暴使用。'
  },
  {
    id: 'GWS-9', name: 'GWS-9 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '欧盟'],
    desc: '比 WS-16C 轻小两成的欧盟通用炮。装在台风与狮鹫上时，重心几乎感觉不到。'
  },
  {
    id: 'FWS-G1', name: 'FWS-G1 突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '法国'],
    desc: '法国达索配套的紧凑型突击炮，弹道平直，适合三角翼机体的高速掠过式射击。'
  },
  {
    id: 'Type-82C', name: 'Type-82C 短托突击炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['突击炮', '中国'],
    desc: 'WS 系缩短枪托的授权改型，为歼-8 的机体重心重新配平。精度稍差，但便宜得惊人。'
  },
  {
    id: 'Mk57-105', name: 'Mk.57 105mm 模块炮', size: 'M', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 1 }, tags: ['支援火炮', '欧盟'],
    desc: 'ETCSF 计划的 105mm 模块，曲射与直射两用。一个模块打光就换一个，像换弹匣一样。'
  },
  {
    id: 'Mk57-220', name: 'Mk.57 220mm 模块炮', size: 'L', type: 'BALLISTIC',
    stats: { PWR: 2, RNG: 1 }, tags: ['支援火炮', '欧盟'],
    desc: '射程二十公里的重型支援炮。需要前方观察员校射，一旦命中，要塞级的关节也会裂开。'
  },
  {
    id: 'GAU-8', name: 'GAU-8 双联装炮', size: 'L', type: 'BALLISTIC',
    stats: { PWR: 2 }, tags: ['突击炮', '固定武装', 'A-10专用'],
    desc: 'A-10 专用的双联七管无壳弹机炮。为击穿战车级背甲而生，开火时整台机体都在后退。'
  },
  {
    id: 'WS-16C-L', name: 'WS-16C 长身管型', size: 'L', type: 'BALLISTIC',
    stats: { ACC: 1, PWR: 2 }, tags: ['突击炮', '三代'],
    desc: '三代机腕部挂载的长身管改型，牺牲射速换取穿深，配高初速弹时能打穿突进级的正面。'
  },
  // ── 近战·长刀 ──
  {
    id: 'Type-74', name: 'Type-74 PB 长刀', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 1 }, tags: ['近战长刀', '日本'],
    desc: '日本帝国标准长刀，美方编号 CIWS-2A。近战流的入门核心件，刀身配重经过几代卫士的手感校正。'
  },
  {
    id: 'CIWS-2A', name: 'CIWS-2A 长刀', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 1 }, tags: ['近战长刀', '通用'],
    desc: 'Type-74 的美方编号版本，日美通用。刀柄末端可以接上抛绳，用于在巢穴里回收。'
  },
  {
    id: 'Type-77-B', name: 'Type-77 大刀', size: 'M', type: 'MELEE',
    stats: { PWR: 2 }, tags: ['近战长刀', '中国'],
    desc: '中华战线的大刀，重心靠近刀尖。挥下去就是一次重击，代价是初动比别人慢半拍。'
  },
  {
    id: 'BWS-8', name: 'BWS-8 Flugelberte', size: 'M', type: 'MELEE',
    stats: { ACC: 1, PWR: 2 }, tags: ['近战长刀', '德国'],
    desc: '德制单手战斧，台风的标志性近战件。斧刃角度专为劈开要击级的前臂甲设计。'
  },
  {
    id: 'Falcate', name: 'Falcate 镰尖剑', size: 'M', type: 'MELEE',
    stats: { ACC: 2 }, tags: ['近战长刀', '法国'],
    desc: '镰刀形刀尖，专破要击级的格挡前臂。阵风的卫士管它叫“开罐器”。'
  },
  {
    id: 'SU-HEAVY', name: '苏制重长刀', size: 'L', type: 'MELEE',
    stats: { PWR: 2 }, tags: ['近战长刀', '苏联'],
    desc: '《全史》未载苏制长刀，按同期标准推定的重刃。刀背厚得可以当盾牌用。'
  },
  {
    id: 'BWS-3', name: 'BWS-3 Great Sword', size: 'L', type: 'MELEE',
    stats: { PWR: 2 }, tags: ['近战长刀', '德国'],
    desc: '双手大剑，长度超过机体身高的一半。EF-2000 用它贯穿要塞级的关节缝隙。'
  },
  {
    id: 'XCIWS-2B', name: 'XCIWS-2B 试作长刀', size: 'L', type: 'MELEE',
    stats: { ACC: 1, PWR: 1 }, tags: ['近战长刀', '试作'],
    desc: '为测试机准备的直刃长刀，刀身更直、锁栓更复杂。可靠性一般，但斩击手感极佳。'
  },
  // ── 近战·短刀 ──
  {
    id: 'Type-65', name: 'Type-65 PB 短刀', size: 'S', type: 'MELEE',
    stats: { ACC: 1 }, tags: ['近战短刀', '日本'],
    desc: '腕鞘短刀，与 CIWS-1 同型。贴身被兵士级抱住时，它比长刀更快。'
  },
  {
    id: 'CIWS-1A', name: 'CIWS-1A 短刀', size: 'S', type: 'MELEE',
    stats: { ACC: 1 }, tags: ['近战短刀', '通用'],
    desc: '多用途短刀，F-4 与 MiG-21 的标配。切线缆、撬舱门、捅关节，什么都能干。'
  },
  // ── 导弹吊舱 ──
  {
    id: 'SRML', name: '短程导弹吊舱', size: 'S', type: 'MISSILE',
    stats: { PWR: 1 }, tags: ['导弹吊舱', '一代'],
    desc: '一代机肩部外挂的小型齐射弹。没有制导，胜在数量与便宜。'
  },
  {
    id: 'AIM-54', name: 'AIM-54 不死鸟', size: 'L', type: 'MISSILE',
    stats: { PWR: 2, RNG: 1 }, tags: ['导弹吊舱', '海军'],
    desc: '集束战斗部的重型远程导弹。F-14 可挂六发，一次齐射足以清空一条走廊。'
  },
  {
    id: 'AIM-54SU', name: 'AIM-54 苏授权型', size: 'L', type: 'MISSILE',
    stats: { PWR: 2, RNG: 1 }, tags: ['导弹吊舱', '苏联'],
    desc: '苏联授权生产的版本，MiG-31 最多能挂十发。它存在的意义就是让整片空域同时安静。'
  },
  {
    id: 'ATACMS', name: 'MGM-140 ATACMS', size: 'M', type: 'MISSILE',
    stats: { PWR: 2 }, tags: ['导弹吊舱', '二代'],
    desc: 'Type-92 派生、雷达前置的战术导弹。F-16 与 F-18 的常见挂载，专拆集群。'
  },
  {
    id: 'T92MSL', name: 'Type-92 自律多用途弹', size: 'M', type: 'MISSILE',
    stats: { ACC: 1, PWR: 1 }, tags: ['导弹吊舱', '日本'],
    desc: '相控阵制导的自律弹，十六发一次性。使命只有一个：在激光级点亮防线之前打掉它。'
  },
  {
    id: 'CNPOD', name: '统一中华战线吊舱', size: 'M', type: 'MISSILE',
    stats: { PWR: 1, RNG: 1 }, tags: ['导弹吊舱', '中国'],
    desc: '为 F-CK-1 与歼-10 系准备的兼容吊舱，能挂 F-16 系的弹药，后勤上省了大事。'
  },
  {
    id: 'VLS-12', name: '12 连装 VLS', size: 'L', type: 'MISSILE',
    stats: { PWR: 2, RNG: 1 }, tags: ['导弹吊舱', '试作'],
    desc: 'A-12 的主武装，垂直发射后转向俯冲。一次齐射覆盖一个街区，代价是整备班要通宵。'
  },
  {
    id: 'TORPEDO', name: '鱼雷发射模块', size: 'M', type: 'MISSILE',
    stats: { PWR: 1 }, tags: ['导弹吊舱', 'TSA'],
    desc: 'TSA 水下运用模块。从海水里浮起的 BETA 集群，对它是没有防备的。'
  },
  // ── 装甲 ──
  {
    id: 'ADDARMOR', name: '附加装甲块', size: 'S', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '通用'],
    desc: '通用螺栓固定的附加装甲，便宜、脏、但真能多挨一发。'
  },
  {
    id: 'REACTIVE', name: '反应装甲块', size: 'S', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '爆炸反应'],
    desc: '对 HEAT 与爆炸类伤害特别有效的反应装甲。被激光级照射时它救不了你。'
  },
  {
    id: 'LASERCOAT', name: '抗激光涂层', size: 'S', type: 'ARMOR',
    stats: {}, tags: ['抗激光涂层'],
    desc: '能部分反射激光能量的涂层。涂一次要三天，但激光级时代的三天很值。'
  },
  {
    id: 'T92ARMOR', name: 'Type-92 追加装甲', size: 'M', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '日本'],
    desc: '日系标志性的追加装甲。与长刀配重一起调校，不会让机体重心偏太多。'
  },
  {
    id: 'DS-3', name: 'DS-3 Schürzen', size: 'M', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '苏联'],
    desc: '斜面反应装甲加超碳刃的苏东德组件。挨打时它会先炸，然后你才有机会还手。'
  },
  {
    id: 'BUCKLER', name: '圆盾 Round Buckler', size: 'M', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '中国'],
    desc: '中华战线的圆盾，兼作近战砸击件。盾面凹进去的地方，都是替卫士挡下来的战绩。'
  },
  {
    id: 'HEAVYARMOR', name: '重型复合装甲', size: 'L', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', '重型'],
    desc: '为重型机设计的整体式复合装甲。装上之后机动会变差，但突进级得咬两次才咬得穿。'
  },
  {
    id: 'PRESSURE', name: '潜水耐压组件', size: 'L', type: 'ARMOR',
    stats: {}, tags: ['附加装甲', 'TSA'],
    desc: 'TSA 的水下运用组件。深海里的 BETA 巢穴，比陆地上更难被常规部队发现。'
  },
  // ── 辅助/电子 ──
  {
    id: 'ANTENNA', name: '通讯天线强化组件', size: 'S', type: 'UTILITY',
    stats: { ANT: 2 }, tags: ['电子战', '指挥'],
    desc: '加装天线阵列，同时提升指挥力与执行力。编队指挥机最爱的改装。'
  },
  {
    id: 'SMOKE', name: '烟雾/干扰弹', size: 'S', type: 'UTILITY',
    stats: {}, tags: ['电子战'],
    desc: '吊舱诱饵与烟幕。不改命中率，但能让对方的索敌读数变成一片雪花。'
  },
  {
    id: 'XM3', name: 'XM3 火控系统', size: 'S', type: 'UTILITY',
    stats: { MOB: 1 }, tags: ['相控阵雷达', 'UN'],
    desc: '联合国主导的下一代火控。操作逻辑反直觉，但适应之后机体像是长在身上。'
  },
  {
    id: 'FUELTANK', name: '外挂燃料箱', size: 'M', type: 'UTILITY',
    stats: {}, tags: ['Mount Pylon'],
    desc: '航程增加三成的外挂箱，可以抛投。撤退时它比任何武器都重要。'
  },
  {
    id: 'SUBARM', name: '副臂 Sub-arm', size: 'M', type: 'UTILITY',
    stats: { ACC: 1 }, tags: ['副臂'],
    desc: '可向正后方开火的副臂。被夹击时，它能把“背后”变成“正面”。'
  },
  {
    id: 'VGJUMP', name: '可变翼跳跃单元', size: 'M', type: 'UTILITY',
    stats: { MOB: 1 }, tags: ['跳跃单元'],
    desc: '可变翼跳跃组件。转场更快、落地更稳，是二代机与一代机之间最直观的差距。'
  },
  {
    id: 'TVC', name: '推力矢量喷口', size: 'M', type: 'UTILITY',
    stats: { MOB: 2 }, tags: ['跳跃单元'],
    desc: '三元矢量喷口。换向不计惩罚，缠斗时能把对手绕进自己的节奏里。'
  },
  {
    id: 'T91JUMP', name: 'Type-91 跳跃单元', size: 'M', type: 'UTILITY',
    stats: { MOB: 1 }, tags: ['跳跃单元', '日本'],
    desc: '日系三代标准跳跃单元。整备班喜欢它，因为坏了只需要换三个模块。'
  },
  {
    id: 'EWPOD', name: '电子战吊舱', size: 'M', type: 'UTILITY',
    stats: { SNS: 1 }, tags: ['电子战'],
    desc: '对敌方指挥链注入噪声的吊舱。战争里最常见的一句话是“刚才那是什么”。'
  },
  // ── 能量/特殊 ──
  {
    id: 'EML-99X', name: 'EML-99X 电磁诱导炮', size: 'L', type: 'ENERGY',
    stats: { ACC: 2, PWR: 2 }, tags: ['支援火炮', 'EML', '专用'],
    desc: '800 发/分的电磁诱导炮，带独立冷却槽。仅 Type-94-1C、Type-00R 等少数机体能有效运用。'
  },
  {
    id: 'S-11', name: 'S-11 自毁系统', size: 'S', type: 'SPECIAL',
    stats: {}, tags: ['自毁装置'],
    desc: '威力接近战术核的自毁装置。能取出投掷，也能平端引爆——这是卫士最后的体面。'
  },
  {
    id: 'TACTICALNUKE', name: '大型战术核导弹', size: 'XL', type: 'SPECIAL',
    stats: { PWR: 3 }, tags: ['导弹吊舱', '战役层'],
    desc: '不进单场卡池的战略手段。按下发射钮的人，通常不会出现在庆功名单上。'
  },
  {
    id: '1200MM', name: '1200mm 超视距炮', size: 'XL', type: 'SPECIAL',
    stats: { RNG: 3, PWR: 2 }, tags: ['支援火炮', '试作'],
    desc: '射程五百公里的超视距炮，依赖前方观察与卫星。三发之后必须过热冷却。'
  }
];
