// 8 条战线（SPEC §3）
// intensity 1-10 烈度、funding 0.8-1.4 拨款系数、supply 0.8-1.4 补给系数、
// recruit 1-5 生源档、battlesPerYear 4-8 场/年
export const fronts = [
  {
    id: 'FR-01',
    name: '欧洲战线',
    desc: '从巴尔干到莱茵河的焦土防线。BETA 巢穴群在喀尔巴阡山南麓连成一片，英法德意的战术机部队轮番填线。拨款充足、装备精良，但每一座城市都在反复易手。',
    intensity: 8,
    funding: 1.2,
    supply: 1.1,
    recruit: 3,
    mechaNations: ['EU', 'US', 'UN'],
    battlesPerYear: 6
  },
  {
    id: 'FR-02',
    name: '中东战线',
    desc: '苏伊士以东的沙漠与炼油带。BETA 沿幼发拉底河谷推进，以色列与阿拉伯部队在联合国旗帜下勉强并肩。油料便宜、备件昂贵，沙漠昼夜温差是第二条敌人。',
    intensity: 6,
    funding: 1.0,
    supply: 0.9,
    recruit: 3,
    mechaNations: ['IL', 'US', 'EU', 'UN'],
    battlesPerYear: 5
  },
  {
    id: 'FR-03',
    name: '亚洲大陆战线',
    desc: '人类与 BETA 正面相撞的第一条战线。喀什登陆点周围已化为巨大的巢穴群，苏联与中国用数量填补防线缺口。烈度最高、补给最差，能活过三年的卫士都会被写进教范。',
    intensity: 10,
    funding: 0.9,
    supply: 0.9,
    recruit: 4,
    mechaNations: ['CN', 'SU', 'UN'],
    battlesPerYear: 8
  },
  {
    id: 'FR-04',
    name: '西太平洋—日本战线',
    desc: '从佐渡岛到九州的海岸防线。日本帝国把最精锐的战术机放在这里，美第七舰队提供跳跃单元与舰载支援。生源优秀、装备优先，但国土纵深只有一条海岸线那么长。',
    intensity: 9,
    funding: 1.1,
    supply: 1.2,
    recruit: 4,
    mechaNations: ['JP', 'US', 'UN'],
    battlesPerYear: 7
  },
  {
    id: 'FR-05',
    name: '北美—阿拉斯加战线',
    desc: '白令海与育空冻土上的前哨网。BETA 尚未大规模登陆，这里是测试机与新型战术机的猎场，也是全人类最安静的一条战线。拨款最多，实战机会最少。',
    intensity: 4,
    funding: 1.4,
    supply: 1.3,
    recruit: 2,
    mechaNations: ['US', 'UN'],
    battlesPerYear: 4
  },
  {
    id: 'FR-06',
    name: '苏伊士—非洲战线',
    desc: '从红海沿岸到东非高原的漫长补给线。BETA 的推进被尼罗河三角洲的水网拖慢，但物资也永远送不到最前线。适合练兵，不适合立功。',
    intensity: 5,
    funding: 0.9,
    supply: 0.8,
    recruit: 2,
    mechaNations: ['SU', 'EU', 'UN'],
    battlesPerYear: 5
  },
  {
    id: 'FR-07',
    name: '东南亚—大洋洲战线',
    desc: '热带雨林、岛链与珊瑚海。BETA 从马六甲与南海多个方向渗透，澳大利亚把本土防空圈一路推到印尼。地形吃掉一半射程，也吃掉一半编制。',
    intensity: 7,
    funding: 1.0,
    supply: 1.0,
    recruit: 3,
    mechaNations: ['EU', 'CN', 'US', 'UN'],
    battlesPerYear: 6
  },
  {
    id: 'FR-08',
    name: '联合国特别任务战线',
    desc: '不属于任何国家的直辖部队：巢穴深部侦察、轨道降下突击、Hive 反应炉破坏。全世界的测试机、怪才与政治犯都往这里送。生源最好，也最没人指望你活着回来。',
    intensity: 9,
    funding: 1.3,
    supply: 1.4,
    recruit: 5,
    mechaNations: ['UN', 'US', 'SU', 'JP', 'EU', 'CN', 'IL'],
    battlesPerYear: 6
  }
];
