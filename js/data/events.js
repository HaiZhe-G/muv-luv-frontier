// 随机/固定事件池（SPEC §2.3 / 讨论稿 07 附录 A 改编，共 60 条）
// 字段：id,title,text,minYear,maxYear,front(可选),once,weight,choices[{text,desc,effects}]
// effects 原子：res / stat / stress / fatigue / trait / flag / repair / injury / data
export const events = [
  {
    id: 'EV-001', title: 'F-4「幽灵」列装', minYear: 1974, maxYear: 1975, once: true, weight: 12,
    text: '联合国配给的首批 F-4「幽灵」抵达基地。地勤围着这些铁灰色巨物打转，卫士们第一次听说「八分钟」这个词。',
    choices: [
      { text: '全力接收', desc: '立刻形成战斗力，但烧掉一大笔预算。', effects: [{ type: 'res', key: 'CR', value: -400 }, { type: 'data', nation: 'US', value: 20 }] },
      { text: '谨慎试装', desc: '先让测试班摸透机体脾气。', effects: [{ type: 'repair', value: 15 }, { type: 'res', key: 'PART', value: 20 }] },
      { text: '优先配给王牌', desc: '把好机交给最会打的人。', effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'res', key: 'REP', value: 2 }] }
    ]
  },
  {
    id: 'EV-002', title: '专项加练', minYear: 1974, maxYear: 2001, once: false, weight: 14,
    text: '训练场的灯还亮着。有人主动申请加练，靶机在夜色里被打成筛子。',
    choices: [
      { text: '加练到底', desc: '属性成长，但疲劳累积。', effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'fatigue', value: 12 }] },
      { text: '标准课程', desc: '稳扎稳打，不留后患。', effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'fatigue', value: 5 }] },
      { text: '恢复性训练', desc: '这周以放松为主。', effects: [{ type: 'stress', value: -6 }, { type: 'fatigue', value: -8 }] }
    ]
  },
  {
    id: 'EV-003', title: '模拟器故障', minYear: 1974, maxYear: 2001, once: false, weight: 9,
    text: '模拟器的液压伺服发出不祥的摩擦声。维修班说，再跑一次就可能直接报废。',
    choices: [
      { text: '抢修', desc: '花钱换零件，进度延误。', effects: [{ type: 'res', key: 'CR', value: -300 }, { type: 'res', key: 'PART', value: -10 }] },
      { text: '照常用', desc: '赌一把，事故概率自己扛。', effects: [{ type: 'injury', value: 1 }, { type: 'stress', value: 5 }] },
      { text: '改地面训练', desc: '效率低一点，但安全。', effects: [{ type: 'fatigue', value: 10 }, { type: 'stat', stat: 'MOB', value: 1 }] }
    ]
  },
  {
    id: 'EV-004', title: '训练事故', minYear: 1975, maxYear: 2001, once: false, weight: 7,
    text: '一声闷响，跳跃单元在落地前熄了火。机体跪在训练场中央，座舱盖自己弹开了。',
    choices: [
      { text: '送医', desc: '伤者休整两周，医疗费自理。', effects: [{ type: 'injury', value: 2 }, { type: 'res', key: 'CR', value: -200 }] },
      { text: '压下来', desc: '声望受损，但不用停训。', effects: [{ type: 'res', key: 'REP', value: -5 }, { type: 'flag', key: '事故隐瞒', value: true }] },
      { text: '停训彻查', desc: '本周作废，之后四周更安全。', effects: [{ type: 'stress', value: -4 }, { type: 'res', key: 'DATA', value: 30 }] }
    ]
  },
  {
    id: 'EV-005', title: '新兵入队', minYear: 1975, maxYear: 2001, once: false, weight: 11,
    text: '运输机放下十几张年轻的脸。他们敬礼的姿势很标准，手却在抖。',
    choices: [
      { text: '办欢迎会', desc: '花点钱，换新兵安心。', effects: [{ type: 'res', key: 'CR', value: -100 }, { type: 'stress', value: -8 }] },
      { text: '直接编队', desc: '战争不等人。', effects: [{ type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '冷处理', desc: '让他们自己熬过去。', effects: [{ type: 'res', key: 'REP', value: -2 }, { type: 'stress', value: 4 }] }
    ]
  },
  {
    id: 'EV-006', title: '温泉疗养', minYear: 1976, maxYear: 2001, once: false, weight: 10,
    text: '后方的温泉旅馆还开着。老板娘说，你们是今年第一批还活着的客人。',
    choices: [
      { text: '全员去', desc: '花钱换士气，值。', effects: [{ type: 'res', key: 'CR', value: -300 }, { type: 'stress', value: -20 }, { type: 'fatigue', value: -30 }] },
      { text: '只去伤病员', desc: '把有限的温柔留给最需要的人。', effects: [{ type: 'stress', value: -10 }, { type: 'fatigue', value: -20 }] },
      { text: '不去', desc: '战备第一。', effects: [{ type: 'stress', value: 5 }] }
    ]
  },
  {
    id: 'EV-007', title: '战友之死', minYear: 1977, maxYear: 2001, once: false, weight: 6,
    text: '阵亡名单上多了一个熟悉的名字。通讯频道里沉默了很久，然后有人开始骂脏话。',
    choices: [
      { text: '复仇', desc: '把悲痛变成火力。', effects: [{ type: 'trait', id: 'T-124' }, { type: 'stress', value: 12 }] },
      { text: '崩溃', desc: '有人再也扣不动扳机。', effects: [{ type: 'trait', id: 'T-122' }, { type: 'stress', value: 15 }] },
      { text: '冷静', desc: '把名字记进本子，继续值班。', effects: [{ type: 'stress', value: -5 }, { type: 'stat', stat: 'CMD', value: 1 }] }
    ]
  },
  {
    id: 'EV-008', title: '苏联技术援助', minYear: 1975, maxYear: 1985, once: true, weight: 6,
    text: '莫斯科派来一队技术军官，带来 MiG-21 的维护手册与一箱伏特加。他们说，只要政治交换到位。',
    choices: [
      { text: '接受', desc: '拿到苏系技术，欠一份人情。', effects: [{ type: 'data', nation: 'SU', value: 30 }, { type: 'res', key: 'POL', value: -3 }] },
      { text: '婉拒', desc: '保持独立，声望加分。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'res', key: 'POL', value: 2 }] },
      { text: '等价交换', desc: '用手里的数据换他们的图纸。', effects: [{ type: 'res', key: 'DATA', value: -50 }, { type: 'data', nation: 'SU', value: 40 }, { type: 'flag', key: '技术互换', value: true }] }
    ]
  },
  {
    id: 'EV-009', title: '首次巢穴突入', minYear: 1976, maxYear: 1982, once: true, weight: 5,
    text: '侦察兵在喀什外围发现一个尚未成型的小型巢穴。这是人类第一次有机会活着走进去再走出来。',
    choices: [
      { text: '强攻', desc: '抢在它长大之前掐死。', effects: [{ type: 'injury', value: 1 }, { type: 'res', key: 'REP', value: 6 }, { type: 'data', nation: 'UN', value: 20 }] },
      { text: '先侦察', desc: '用时间换情报。', effects: [{ type: 'data', nation: 'CN', value: 25 }, { type: 'stress', value: 5 }] },
      { text: '围困观察', desc: '研究它的呼吸，但不进去。', effects: [{ type: 'data', nation: 'UN', value: 35 }, { type: 'res', key: 'SUP', value: -80 }] }
    ]
  },
  {
    id: 'EV-010', title: '激光级空袭', minYear: 1978, maxYear: 2001, once: false, weight: 8,
    text: '地平线上亮起几道白线。下一秒，基地北侧的机库像纸一样被切开。',
    choices: [
      { text: '疏散', desc: '设施有损，人没事。', effects: [{ type: 'res', key: 'CR', value: -400 }, { type: 'repair', value: 10 }] },
      { text: '硬扛', desc: '用机体和命去挡。', effects: [{ type: 'injury', value: 2 }, { type: 'res', key: 'REP', value: 4 }] },
      { text: '启用预警网', desc: '提前发现，零损失。', effects: [{ type: 'stat', stat: 'SNS', value: 1 }, { type: 'flag', key: '预警网', value: true }] }
    ]
  },
  {
    id: 'EV-011', title: '军费削减', minYear: 1979, maxYear: 2001, once: false, weight: 6,
    text: '预算表被红笔划掉了一大截。参谋说，各国议会认为「前线已经没有希望」。',
    choices: [
      { text: '接受', desc: '勒紧腰带。', effects: [{ type: 'res', key: 'CR', value: -800 }] },
      { text: '抗议', desc: '在联合国会议上拍桌子。', effects: [{ type: 'res', key: 'POL', value: -5 }, { type: 'res', key: 'REP', value: 3 }] },
      { text: '自筹', desc: '黑市与民间捐款。', effects: [{ type: 'res', key: 'CR', value: 500 }, { type: 'res', key: 'REP', value: -3 }] }
    ]
  },
  {
    id: 'EV-012', title: '黑市交易', minYear: 1976, maxYear: 2001, once: false, weight: 9,
    text: '港口仓库的角落里，一个商人愿意用「合适的价钱」出手一批战术机备件。',
    choices: [
      { text: '买', desc: '备件到手，留下把柄。', effects: [{ type: 'res', key: 'CR', value: -500 }, { type: 'res', key: 'PART', value: 30 }, { type: 'flag', key: '黑市', value: true }] },
      { text: '举报', desc: '声望与政治资本。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'res', key: 'POL', value: 2 }] },
      { text: '只打听消息', desc: '不花钱，留条线索。', effects: [{ type: 'flag', key: '黑市线索', value: true }, { type: 'data', nation: 'UN', value: 10 }] }
    ]
  },
  {
    id: 'EV-013', title: '随军记者', minYear: 1976, maxYear: 2001, once: false, weight: 7,
    text: '一名记者带着相机住进了营地。他说，全世界都需要看到前线真实的模样。',
    choices: [
      { text: '配合', desc: '正面报道。', effects: [{ type: 'res', key: 'REP', value: 6 }, { type: 'stress', value: 3 }] },
      { text: '拒绝', desc: '军事机密优先。', effects: [{ type: 'res', key: 'POL', value: 2 }, { type: 'res', key: 'REP', value: -2 }] },
      { text: '安排摆拍', desc: '好看的画面，不一定真实。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'flag', key: '宣传摆拍', value: true }] }
    ]
  },
  {
    id: 'EV-014', title: '教官的特训', minYear: 1975, maxYear: 1995, once: false, weight: 10,
    text: '老兵教官把新兵们叫到机库，说今天不上模拟器，直接上实机对练。',
    choices: [
      { text: '全员跟练', desc: '成长快，但大家都会累趴。', effects: [{ type: 'stat', stat: 'EXE', value: 1 }, { type: 'fatigue', value: 10 }] },
      { text: '只挑一人', desc: '集中资源培养。', effects: [{ type: 'stat', stat: 'ACC', value: 2 }, { type: 'fatigue', value: 8 }] },
      { text: '拒绝', desc: '太危险，不批。', effects: [{ type: 'stress', value: 3 }, { type: 'stat', stat: 'CMD', value: 1 }] }
    ]
  },
  {
    id: 'EV-015', title: '极地适应训练', minYear: 1977, maxYear: 2001, once: false, weight: 7,
    text: '寒地战线的调动命令下来了。参谋提醒：在那里，液压油会先于卫士冻住。',
    choices: [
      { text: '适应性训练', desc: '提升机动，消耗体力。', effects: [{ type: 'stat', stat: 'MOB', value: 1 }, { type: 'fatigue', value: 12 }] },
      { text: '采购极寒件', desc: '花钱买可靠。', effects: [{ type: 'res', key: 'CR', value: -350 }, { type: 'repair', value: 10 }] },
      { text: '跳过', desc: '到了再说。', effects: [{ type: 'stat', stat: 'MOB', value: -1 }, { type: 'stress', value: 4 }] }
    ]
  },
  {
    id: 'EV-016', title: 'F-14「雄猫」到货', minYear: 1982, maxYear: 1987, once: true, weight: 6,
    text: '海军把两架 F-14 送上岸，附带一句「别摔了」。地勤看着可变翼结构，集体沉默了十秒。',
    choices: [
      { text: '争取配给', desc: '花大钱，拿好机。', effects: [{ type: 'res', key: 'CR', value: -600 }, { type: 'data', nation: 'US', value: 30 }, { type: 'stat', stat: 'RNG', value: 1 }] },
      { text: '谦让', desc: '让给更需要的战线。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'POL', value: 2 }] },
      { text: '拒绝', desc: '可变翼太娇气，修不起。', effects: [{ type: 'res', key: 'CR', value: 300 }] }
    ]
  },
  {
    id: 'EV-017', title: '欧洲战线告急', minYear: 1980, maxYear: 1990, once: false, weight: 6, front: 'FR-01',
    text: '巴尔干防线被撕开一道口子。巴黎的求援电报比往常短了一半，说明情况比文字严重。',
    choices: [
      { text: '增援', desc: '调人调机，掏空家底。', effects: [{ type: 'res', key: 'CR', value: -500 }, { type: 'res', key: 'REP', value: 6 }, { type: 'fatigue', value: 10 }] },
      { text: '保存实力', desc: '我们也有自己的防线。', effects: [{ type: 'res', key: 'REP', value: -6 }, { type: 'res', key: 'POL', value: 2 }] },
      { text: '派小队', desc: '意思到了，风险自担。', effects: [{ type: 'stress', value: 5 }, { type: 'data', nation: 'EU', value: 15 }] }
    ]
  },
  {
    id: 'EV-018', title: '沙漠补给线', minYear: 1981, maxYear: 1995, once: false, weight: 7, front: 'FR-02',
    text: '一支运输队在中东的沙暴里失去联系。车上的燃料够全队打两场硬仗。',
    choices: [
      { text: '派机护送', desc: '耗油，但保住物资。', effects: [{ type: 'res', key: 'FUEL', value: -60 }, { type: 'res', key: 'SUP', value: 120 }] },
      { text: '就地征用', desc: '从当地人手里拿。', effects: [{ type: 'res', key: 'SUP', value: 100 }, { type: 'res', key: 'REP', value: -5 }] },
      { text: '收缩防线', desc: '放弃运输队。', effects: [{ type: 'res', key: 'SUP', value: -50 }, { type: 'stress', value: 5 }] }
    ]
  },
  {
    id: 'EV-019', title: 'Type-82「瑞鹤」测试', minYear: 1982, maxYear: 1986, once: true, weight: 5, front: 'FR-04',
    text: '帝国送来两架 Type-82 预生产型。测试数据要交给本国，机体可以留下。',
    choices: [
      { text: '认真测试', desc: '拿到数据，机体留下。', effects: [{ type: 'data', nation: 'JP', value: 30 }, { type: 'stat', stat: 'MOB', value: 1 }] },
      { text: '保守使用', desc: '别把测试机摔了。', effects: [{ type: 'repair', value: 10 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '转卖数据', desc: '换钱。', effects: [{ type: 'res', key: 'CR', value: 600 }, { type: 'res', key: 'REP', value: -4 }] }
    ]
  },
  {
    id: 'EV-020', title: '联合国视察', minYear: 1982, maxYear: 2001, once: false, weight: 6,
    text: '联合国视察团的车队开进基地。他们穿着干净的制服，脚上连泥都没有。',
    choices: [
      { text: '全力展示', desc: '让他们看到真实的战斗力。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'POL', value: 3 }] },
      { text: '低调', desc: '不露家底。', effects: [{ type: 'res', key: 'POL', value: 1 }] },
      { text: '隐瞒伤亡', desc: '数字好看，风险自留。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'flag', key: '隐瞒伤亡', value: true }] }
    ]
  },
  {
    id: 'EV-021', title: '疫情', minYear: 1983, maxYear: 2001, once: false, weight: 5,
    text: '营区里开始有人持续低烧。军医说不是 BETA 的病原，但传播得比子弹还快。',
    choices: [
      { text: '隔离', desc: '停下训练两周。', effects: [{ type: 'fatigue', value: 12 }, { type: 'stress', value: -5 }] },
      { text: '硬撑', desc: '继续出勤，赌没人倒下。', effects: [{ type: 'injury', value: 2 }, { type: 'stress', value: 5 }] },
      { text: '请军医', desc: '花钱买安心。', effects: [{ type: 'res', key: 'CR', value: -300 }, { type: 'repair', value: 10 }] }
    ]
  },
  {
    id: 'EV-022', title: '机库火灾', minYear: 1983, maxYear: 2001, once: false, weight: 5,
    text: '机库西侧突然起火。整备班抱着灭火器冲进去，先抢的是战机还是人，没人记得。',
    choices: [
      { text: '抢修', desc: '花钱保住机体。', effects: [{ type: 'res', key: 'CR', value: -500 }, { type: 'repair', value: 15 }] },
      { text: '弃机', desc: '人没事就好。', effects: [{ type: 'res', key: 'PART', value: -25 }, { type: 'stress', value: -3 }] },
      { text: '紧急疏散', desc: '机体与设施各有损失。', effects: [{ type: 'repair', value: 8 }, { type: 'res', key: 'SUP', value: -60 }] }
    ]
  },
  {
    id: 'EV-023', title: '恋爱', minYear: 1984, maxYear: 2001, once: false, weight: 9,
    text: '两名卫士在机库后面接吻，被值班的地勤撞见。条例里没写这一条。',
    choices: [
      { text: '允许', desc: '人需要一点念想。', effects: [{ type: 'stress', value: -5 }, { type: 'flag', key: '恋情', value: true }] },
      { text: '禁止', desc: '纪律优先。', effects: [{ type: 'stress', value: 8 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '调离', desc: '把他们分到不同单位。', effects: [{ type: 'res', key: 'REP', value: -2 }, { type: 'stress', value: 4 }] }
    ]
  },
  {
    id: 'EV-024', title: '竞争对手', minYear: 1984, maxYear: 2001, once: false, weight: 9,
    text: '两名机师在训练记录上互相压了一头。教官说，这是好事，只要别把对方当敌人。',
    choices: [
      { text: '立约竞争', desc: '成长更快，也更容易累。', effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'fatigue', value: 10 }] },
      { text: '化解', desc: '让他们学会并肩。', effects: [{ type: 'stress', value: -6 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '公开数据', desc: '用成绩说话。', effects: [{ type: 'res', key: 'DATA', value: 40 }, { type: 'stress', value: 4 }] }
    ]
  },
  {
    id: 'EV-025', title: '缴获 BETA 部件', minYear: 1985, maxYear: 2001, once: false, weight: 7,
    text: '回收班从击坠的突进级残骸里拖出一块还在发光的组织。它不该还活着。',
    choices: [
      { text: '上交联合国', desc: '按规矩来。', effects: [{ type: 'data', nation: 'UN', value: 25 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '秘密送本国', desc: '换政治资本。', effects: [{ type: 'data', nation: 'US', value: 30 }, { type: 'res', key: 'POL', value: 5 }, { type: 'flag', key: '秘密逆向', value: true }] },
      { text: '卖黑市', desc: '钱最实在。', effects: [{ type: 'res', key: 'CR', value: 800 }, { type: 'res', key: 'REP', value: -8 }] }
    ]
  },
  {
    id: 'EV-026', title: '派系对立', minYear: 1985, maxYear: 2001, once: false, weight: 7,
    text: '营区食堂的两张长桌已经一个月没坐满过同一批人。有人开始按国别打饭。',
    choices: [
      { text: '调解', desc: '把话说开。', effects: [{ type: 'stress', value: -6 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '站队', desc: '政治资本上升，人心分裂。', effects: [{ type: 'res', key: 'POL', value: 4 }, { type: 'res', key: 'REP', value: -3 }, { type: 'stress', value: 5 }] },
      { text: '无视', desc: '让时间解决。', effects: [{ type: 'stress', value: 6 }] }
    ]
  },
  {
    id: 'EV-027', title: 'F-15「鹰」到货', minYear: 1984, maxYear: 1990, once: true, weight: 6,
    text: '二代机性能标杆终于进了机库。飞过它的卫士下机后只说了一句：原来机动可以这么轻。',
    choices: [
      { text: '配给顶级王牌', desc: '即战力拉满。', effects: [{ type: 'stat', stat: 'ACC', value: 1 }, { type: 'res', key: 'CR', value: -400 }] },
      { text: '平均分配', desc: '人人摸一遍，人人有手感。', effects: [{ type: 'res', key: 'REP', value: 4 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '封存研究', desc: '先让工程师拆一遍。', effects: [{ type: 'data', nation: 'US', value: 35 }] }
    ]
  },
  {
    id: 'EV-028', title: '流亡科学家', minYear: 1985, maxYear: 1999, once: false, weight: 5,
    text: '一名从东方集团出逃的 BETA 生物学专家请求政治庇护。他带着一箱手稿和一身麻烦。',
    choices: [
      { text: '接纳', desc: '研究加速，政治有风险。', effects: [{ type: 'res', key: 'DATA', value: 120 }, { type: 'res', key: 'POL', value: -4 }] },
      { text: '上交联合国', desc: '换声望与盟友。', effects: [{ type: 'data', nation: 'UN', value: 30 }, { type: 'res', key: 'REP', value: 4 }] },
      { text: '拒绝', desc: '不想惹麻烦。', effects: [{ type: 'res', key: 'POL', value: 2 }] }
    ]
  },
  {
    id: 'EV-029', title: '医疗兵与伤员', minYear: 1986, maxYear: 2001, once: false, weight: 7,
    text: '野战医院的血浆快用完了。医疗兵说，他可以教每个人在座舱里给自己包扎。',
    choices: [
      { text: '配专属医护', desc: '伤员恢复更快。', effects: [{ type: 'repair', value: 15 }, { type: 'res', key: 'CR', value: -250 }] },
      { text: '轮换陪护', desc: '互相照顾，感情变好。', effects: [{ type: 'stress', value: -6 }, { type: 'fatigue', value: 5 }] },
      { text: '常规处理', desc: '按流程办。', effects: [{ type: 'res', key: 'SUP', value: -40 }] }
    ]
  },
  {
    id: 'EV-030', title: '条约与停战传闻', minYear: 1990, maxYear: 2001, once: false, weight: 6,
    text: '收音机里说，几个大国正在秘密谈判「以空间换时间」的停战方案。没人知道真假。',
    choices: [
      { text: '相信', desc: '也许真的快结束了。', effects: [{ type: 'stress', value: -8 }, { type: 'flag', key: '松懈', value: true }] },
      { text: '不信', desc: '继续按最坏情况准备。', effects: [{ type: 'stat', stat: 'CMD', value: 1 }, { type: 'stress', value: 3 }] },
      { text: '搜集情报', desc: '用情报判断真伪。', effects: [{ type: 'res', key: 'POL', value: 3 }, { type: 'data', nation: 'UN', value: 15 }] }
    ]
  },
  {
    id: 'EV-031', title: 'MiG-29 交付', minYear: 1994, maxYear: 1998, once: true, weight: 5,
    text: '苏联人把 MiG-29 从运输机上卸下来时，机体上还带着草原的泥土。他们坚持要当场演示机动。',
    choices: [
      { text: '接收', desc: '苏系高机动入列。', effects: [{ type: 'stat', stat: 'MOB', value: 1 }, { type: 'data', nation: 'SU', value: 25 }] },
      { text: '当测试机', desc: '拆开研究。', effects: [{ type: 'res', key: 'DATA', value: 100 }, { type: 'res', key: 'PART', value: -15 }] },
      { text: '拒绝', desc: '后勤已经够乱了。', effects: [{ type: 'res', key: 'POL', value: -3 }, { type: 'res', key: 'CR', value: 200 }] }
    ]
  },
  {
    id: 'EV-032', title: 'XM3 系统测试', minYear: 1995, maxYear: 2001, once: true, weight: 5,
    text: '联合国运来一套 XM3 火控原型。操作手册第一页写着：本系统会学习驾驶员，请勿频繁更换机师。',
    choices: [
      { text: '选拔适格者', desc: '有人天生适合它。', effects: [{ type: 'stat', stat: 'MOB', value: 1 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '稳守数据', desc: '只做记录，不上战场。', effects: [{ type: 'res', key: 'DATA', value: 80 }, { type: 'data', nation: 'UN', value: 20 }] },
      { text: '拒绝', desc: '把系统还给联合国。', effects: [{ type: 'res', key: 'POL', value: 3 }, { type: 'res', key: 'REP', value: -2 }] }
    ]
  },
  {
    id: 'EV-033', title: '轨道降下兵团', minYear: 1996, maxYear: 2001, once: false, weight: 6,
    text: '轨道降下兵团的招募官来了。他说，从大气层外扔进巢穴中心的部队，存活率三成。',
    choices: [
      { text: '派员参加', desc: '获得空降经验。', effects: [{ type: 'trait', id: 'T-155' }, { type: 'stress', value: 8 }] },
      { text: '拒绝', desc: '不拿人命赌。', effects: [{ type: 'res', key: 'POL', value: -3 }, { type: 'stress', value: -4 }] },
      { text: '观摩学习', desc: '学流程，不派人。', effects: [{ type: 'data', nation: 'UN', value: 25 }] }
    ]
  },
  {
    id: 'EV-034', title: 'Type-94「不知火」列装', minYear: 1994, maxYear: 1999, once: true, weight: 6, front: 'FR-04',
    text: '帝国把最早一批 Type-94 交给前线。卫士长摸着座舱边缘说，这不像机器，像一把刀。',
    choices: [
      { text: '优先换装', desc: '花钱，换三代战力。', effects: [{ type: 'res', key: 'CR', value: -700 }, { type: 'stat', stat: 'MOB', value: 1 }, { type: 'data', nation: 'JP', value: 20 }] },
      { text: '逐步替换', desc: '老机不退役，混编着用。', effects: [{ type: 'repair', value: 15 }, { type: 'res', key: 'SUP', value: 80 }] },
      { text: '让给近卫', desc: '政治资本到手。', effects: [{ type: 'res', key: 'POL', value: 6 }, { type: 'res', key: 'REP', value: -2 }] }
    ]
  },
  {
    id: 'EV-035', title: '反应炉冲刺', minYear: 1997, maxYear: 2001, once: false, weight: 5,
    text: '侦察确认巢穴深处有一个反应炉。指挥部问：有没有人愿意在 BETA 回防之前冲进去。',
    choices: [
      { text: '突入', desc: '九死一生，战果巨大。', effects: [{ type: 'injury', value: 2 }, { type: 'res', key: 'REP', value: 10 }, { type: 'data', nation: 'UN', value: 40 }] },
      { text: '先撤', desc: '活着比战果重要。', effects: [{ type: 'stress', value: 5 }, { type: 'res', key: 'REP', value: -4 }] },
      { text: '远程测绘', desc: '用数据换下一次机会。', effects: [{ type: 'data', nation: 'UN', value: 30 }] }
    ]
  },
  {
    id: 'EV-036', title: 'F-22A「猛禽」测试', minYear: 2000, maxYear: 2001, once: true, weight: 4,
    text: '一架全身漆黑的战术机在跑道上滑行，雷达屏幕上什么都没有。地勤开始怀疑自己的眼睛。',
    choices: [
      { text: '争取测试权', desc: '拿到三代顶点。', effects: [{ type: 'res', key: 'CR', value: -900 }, { type: 'data', nation: 'US', value: 40 }, { type: 'stat', stat: 'SNS', value: 1 }] },
      { text: '谦让', desc: '让美国空军先玩。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'POL', value: 3 }] },
      { text: '拒绝', desc: '油钱都出不起。', effects: [{ type: 'res', key: 'CR', value: 200 }] }
    ]
  },
  {
    id: 'EV-037', title: 'Su-47「金雕」接触', minYear: 1999, maxYear: 2001, once: false, weight: 5,
    text: '苏联邀请我们参加联合演习，对手是那架前掠翼的怪物。它在低速下的转向，像是不遵守空气动力学。',
    choices: [
      { text: '联合演习', desc: '学到苏系机动的精髓。', effects: [{ type: 'data', nation: 'SU', value: 30 }, { type: 'stat', stat: 'MOB', value: 1 }, { type: 'fatigue', value: 10 }] },
      { text: '只观察', desc: '看，不打。', effects: [{ type: 'data', nation: 'SU', value: 20 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '拒绝', desc: '不想被摸清底细。', effects: [{ type: 'res', key: 'POL', value: -3 }, { type: 'stat', stat: 'SNS', value: 1 }] }
    ]
  },
  {
    id: 'EV-038', title: '战场恐惧', minYear: 1980, maxYear: 2001, once: false, weight: 7,
    text: '一名老兵在出击前把自己锁进了储物间。他隔着门说：我不是怕死，我是怕又只有我活下来。',
    choices: [
      { text: '心理干预', desc: '慢慢把他拉回来。', effects: [{ type: 'stress', value: -20 }, { type: 'res', key: 'CR', value: -200 }] },
      { text: '硬扛', desc: '让他继续上阵。', effects: [{ type: 'trait', id: 'T-122' }, { type: 'stress', value: 12 }] },
      { text: '调后方', desc: '战力损失，但保住人。', effects: [{ type: 'res', key: 'REP', value: -3 }, { type: 'stress', value: -10 }] }
    ]
  },
  {
    id: 'EV-039', title: '掩护撤退', minYear: 1980, maxYear: 2001, once: false, weight: 7,
    text: '友军被 BETA 集群咬住，撤退路线只剩一条。要有人留下来断后。',
    choices: [
      { text: '亲自断后', desc: '声望飙升，风险极高。', effects: [{ type: 'injury', value: 1 }, { type: 'res', key: 'REP', value: 10 }, { type: 'stress', value: 6 }] },
      { text: '派小队', desc: '正常处置。', effects: [{ type: 'stress', value: 3 }, { type: 'res', key: 'REP', value: 4 }] },
      { text: '各自撤退', desc: '保命要紧。', effects: [{ type: 'res', key: 'REP', value: -10 }] }
    ]
  },
  {
    id: 'EV-040', title: '战功授勋', minYear: 1980, maxYear: 2001, once: false, weight: 9,
    text: '一名机师在上一场战斗里单机击坠了三个集群。授勋仪式的场地，是刚修好的机库。',
    choices: [
      { text: '公开授勋', desc: '榜样能提振士气。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'POL', value: 2 }, { type: 'stat', stat: 'CMD', value: 1 }] },
      { text: '婉拒宣传', desc: '把荣誉分给死者。', effects: [{ type: 'stress', value: -6 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '追认入编年史', desc: '让名字留下来。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'res', key: 'DATA', value: 20 }] }
    ]
  },
  {
    id: 'EV-041', title: '间谍嫌疑', minYear: 1985, maxYear: 2001, once: false, weight: 5,
    text: '反情报部门在基地里转了一圈，带走了一名外籍机师的全部个人物品。',
    choices: [
      { text: '自查', desc: '清白比面子重要。', effects: [{ type: 'stress', value: 5 }, { type: 'res', key: 'POL', value: 2 }] },
      { text: '护短', desc: '保人，但风险很大。', effects: [{ type: 'res', key: 'REP', value: -3 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '移交', desc: '按程序办。', effects: [{ type: 'res', key: 'POL', value: 4 }, { type: 'stress', value: 6 }] }
    ]
  },
  {
    id: 'EV-042', title: '心理辅导', minYear: 1980, maxYear: 2001, once: false, weight: 8,
    text: '军医在周报里写道：整支部队的压力指数已经连续三周超过警戒线。',
    choices: [
      { text: '安排辅导', desc: '专业介入。', effects: [{ type: 'stress', value: -18 }, { type: 'res', key: 'CR', value: -200 }] },
      { text: '同伴互助', desc: '让老兵去聊。', effects: [{ type: 'stress', value: -8 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '不管', desc: '打仗哪有不累的。', effects: [{ type: 'stress', value: 8 }] }
    ]
  },
  {
    id: 'EV-043', title: '补给中断', minYear: 1982, maxYear: 2001, once: false, weight: 6,
    text: '运输船在海上被 BETA 击沉。仓库管理员摊开账本：物资只够撑两周。',
    choices: [
      { text: '动用储备', desc: '花钱买时间。', effects: [{ type: 'res', key: 'CR', value: -600 }, { type: 'res', key: 'SUP', value: 100 }] },
      { text: '就地征用', desc: '从平民手里拿。', effects: [{ type: 'res', key: 'SUP', value: 120 }, { type: 'res', key: 'REP', value: -6 }] },
      { text: '缩减配给', desc: '全员省着用。', effects: [{ type: 'fatigue', value: 15 }, { type: 'stress', value: 6 }] }
    ]
  },
  {
    id: 'EV-044', title: '巢穴突袭基地', minYear: 1983, maxYear: 2001, once: false, weight: 5,
    text: '警报在凌晨三点响起。一队兵士级从基地外围的排水渠里钻了出来，离机库只有四百米。',
    choices: [
      { text: '全灭迎击', desc: '打一场近距离防守战。', effects: [{ type: 'repair', value: 8 }, { type: 'injury', value: 1 }, { type: 'res', key: 'REP', value: 4 }] },
      { text: '撤退保人', desc: '设施会被破坏。', effects: [{ type: 'res', key: 'SUP', value: -80 }, { type: 'stress', value: -5 }] },
      { text: '诱敌深入', desc: '考验指挥与索敌。', effects: [{ type: 'stat', stat: 'CMD', value: 1 }, { type: 'data', nation: 'UN', value: 20 }] }
    ]
  },
  {
    id: 'EV-045', title: '全灭边缘', minYear: 1990, maxYear: 2001, once: false, weight: 4,
    text: '可用机师跌破八人。参谋把重建预案放在桌上，又默默收了回去。',
    choices: [
      { text: '休整重建', desc: '花时间与资源换一支新部队。', effects: [{ type: 'res', key: 'CR', value: -900 }, { type: 'res', key: 'REP', value: -8 }, { type: 'repair', value: 25 }] },
      { text: '强行出击', desc: '用疲劳换机会。', effects: [{ type: 'fatigue', value: 25 }, { type: 'stress', value: 10 }] },
      { text: '申请撤退', desc: '保住种子。', effects: [{ type: 'res', key: 'REP', value: -10 }, { type: 'stress', value: -8 }] }
    ]
  },
  {
    id: 'EV-046', title: '老战友葬礼', minYear: 1990, maxYear: 2001, once: false, weight: 7,
    text: '葬礼在雨里举行。墓碑上刻着名字、生卒年和一句「他守住了自己的位置」。',
    choices: [
      { text: '全员参加', desc: '悲伤，但让人更团结。', effects: [{ type: 'stress', value: -8 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '不参加', desc: '战备不能停。', effects: [{ type: 'stress', value: 5 }] },
      { text: '全队默哀', desc: '用自己的方式记住。', effects: [{ type: 'stress', value: -4 }, { type: 'stat', stat: 'CMD', value: 1 }] }
    ]
  },
  {
    id: 'EV-047', title: '部队旗传承', minYear: 1990, maxYear: 2001, once: false, weight: 5,
    text: '那面旗从 1974 年挂到现在，边缘已经被硝烟烧焦。有人提议换一面新的。',
    choices: [
      { text: '传承', desc: '旧旗进荣誉室，新旗继续打。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'POL', value: 2 }, { type: 'stat', stat: 'CMD', value: 1 }] },
      { text: '埋掉', desc: '让过去结束。', effects: [{ type: 'stress', value: -6 }] },
      { text: '封存', desc: '不换，也不挂。', effects: [{ type: 'res', key: 'REP', value: 2 }, { type: 'res', key: 'DATA', value: 20 }] }
    ]
  },
  {
    id: 'EV-048', title: '三十岁', minYear: 1995, maxYear: 2001, once: false, weight: 6,
    text: '一名机师在出击记录上写满第三十岁。他对着镜子说，原来我比大多数 BETA 都活得久。',
    choices: [
      { text: '保持状态', desc: '靠经验弥补身体。', effects: [{ type: 'fatigue', value: 8 }, { type: 'stat', stat: 'ACC', value: 1 }] },
      { text: '转教学', desc: '把经验传下去。', effects: [{ type: 'res', key: 'DATA', value: 40 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '承认衰老', desc: '慢一点，但更稳。', effects: [{ type: 'stress', value: -6 }, { type: 'stat', stat: 'MOB', value: -1 }] }
    ]
  },
  {
    id: 'EV-049', title: '退役申请', minYear: 1995, maxYear: 2001, once: false, weight: 5,
    text: '一份退役申请书放在桌上。申请人写道：我想看看没有 BETA 的天空是什么颜色。',
    choices: [
      { text: '批准', desc: '让他走。', effects: [{ type: 'stress', value: -10 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '挽留', desc: '他还有用。', effects: [{ type: 'stress', value: 10 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '强制留任', desc: '战争没结束。', effects: [{ type: 'res', key: 'REP', value: -3 }, { type: 'stress', value: 12 }] }
    ]
  },
  {
    id: 'EV-050', title: '1998 日本本土登陆', minYear: 1998, maxYear: 1998, once: true, weight: 20, front: 'FR-04',
    text: 'BETA 在九州与四国同时登陆。帝国发布本土决战令，所有战术机部队向海岸线集结。这是 1974 年以来最坏的一天。',
    choices: [
      { text: '全员参战', desc: '不计代价守住海岸。', effects: [{ type: 'injury', value: 1 }, { type: 'res', key: 'REP', value: 8 }, { type: 'stress', value: 10 }, { type: 'data', nation: 'JP', value: 30 }] },
      { text: '保存实力', desc: '把种子留到明天。', effects: [{ type: 'res', key: 'REP', value: -10 }, { type: 'res', key: 'POL', value: -3 }, { type: 'repair', value: 15 }] },
      { text: '抗命救援平民', desc: '声望与政治资本的反向操作。', effects: [{ type: 'res', key: 'REP', value: 12 }, { type: 'res', key: 'POL', value: -6 }, { type: 'stress', value: 8 }] }
    ]
  },
  {
    id: 'EV-051', title: '樱花作战前夜', minYear: 2001, maxYear: 2001, once: true, weight: 20, front: 'FR-08',
    text: '人类把所有还能飞的东西集中到横滨。作战代号「樱花」。有人在机库墙上写下：这次不是防守，是反击。',
    choices: [
      { text: '全员动员', desc: '把一切压上赌桌。', effects: [{ type: 'res', key: 'REP', value: 8 }, { type: 'stress', value: 12 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '保留种子', desc: '留几台机，留几条命。', effects: [{ type: 'res', key: 'REP', value: -5 }, { type: 'repair', value: 20 }, { type: 'stress', value: -5 }] },
      { text: '让部队自选', desc: '不强迫任何人。', effects: [{ type: 'stress', value: 5 }, { type: 'res', key: 'REP', value: 4 }, { type: 'stat', stat: 'CMD', value: 1 }] }
    ]
  },
  {
    id: 'EV-052', title: '因果导体', minYear: 2000, maxYear: 2001, once: true, weight: 3,
    text: '一名卫士在击坠判定后醒来，说自己看见了另一条世界线。医务官把报告锁进了保险柜。',
    choices: [
      { text: '相信并上报', desc: '也许那真的不是幻觉。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'flag', key: '因果导体', value: true }, { type: 'stress', value: 5 }] },
      { text: '密档封存', desc: '不要惊动上层。', effects: [{ type: 'res', key: 'POL', value: 3 }, { type: 'res', key: 'DATA', value: 30 }] },
      { text: '当作应激反应', desc: '让他休息就好。', effects: [{ type: 'stress', value: -8 }] }
    ]
  },
  {
    id: 'EV-053', title: '时间悖论预感', minYear: 2001, maxYear: 2001, once: true, weight: 3,
    text: '一名机师在梦中反复看见同一片海岸。醒来后他说：我知道下一波 BETA 会从哪里来。',
    choices: [
      { text: '相信预感', desc: '按他的判断布防。', effects: [{ type: 'stat', stat: 'SNS', value: 1 }, { type: 'flag', key: '预感', value: true }] },
      { text: '不信', desc: '作战计划不能靠梦。', effects: [{ type: 'stress', value: 4 }, { type: 'stat', stat: 'CMD', value: 1 }] },
      { text: '记进日记', desc: '无论真假，都值得留档。', effects: [{ type: 'res', key: 'DATA', value: 40 }] }
    ]
  },
  {
    id: 'EV-054', title: '秘密任务', minYear: 1988, maxYear: 2001, once: false, weight: 6,
    text: '联合国送来一份没有编号的作战命令：目标在巢穴深处，任务内容不上报，伤亡不计入战报。',
    choices: [
      { text: '接下', desc: '高危高回报。', effects: [{ type: 'injury', value: 1 }, { type: 'res', key: 'REP', value: 10 }, { type: 'data', nation: 'UN', value: 35 }] },
      { text: '拒绝', desc: '不接无号令。', effects: [{ type: 'res', key: 'POL', value: -5 }, { type: 'res', key: 'REP', value: 2 }] },
      { text: '派小队试探', desc: '低伤亡，情报有限。', effects: [{ type: 'stress', value: 4 }, { type: 'data', nation: 'UN', value: 15 }] }
    ]
  },
  {
    id: 'EV-055', title: '战线调动命令', minYear: 1980, maxYear: 2001, once: false, weight: 6,
    text: '调令来了。新的战线在另一个大洲，转移需要数周，而 BETA 不会等你。',
    choices: [
      { text: '服从', desc: '按命令转移。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'fatigue', value: 12 }] },
      { text: '申请延期', desc: '给部队喘口气。', effects: [{ type: 'res', key: 'POL', value: -5 }, { type: 'stress', value: -6 }] },
      { text: '抗命', desc: '留在原地，但要担责任。', effects: [{ type: 'res', key: 'REP', value: -8 }, { type: 'res', key: 'POL', value: 3 }] }
    ]
  },
  {
    id: 'EV-056', title: '喷气燃料短缺', minYear: 1985, maxYear: 2001, once: false, weight: 6,
    text: '油库的读数比账本少了三分之一。有人深夜用卡车拉走了几桶，去向不明。',
    choices: [
      { text: '紧急采购', desc: '花钱补窟窿。', effects: [{ type: 'res', key: 'CR', value: -500 }, { type: 'res', key: 'FUEL', value: 200 }] },
      { text: '配给制', desc: '省着飞，训练打折。', effects: [{ type: 'fatigue', value: 10 }, { type: 'res', key: 'FUEL', value: 80 }] },
      { text: '向盟军借用', desc: '欠一个人情。', effects: [{ type: 'res', key: 'FUEL', value: 120 }, { type: 'res', key: 'POL', value: -3 }] }
    ]
  },
  {
    id: 'EV-057', title: 'BETA 集群适应', minYear: 1990, maxYear: 2001, once: false, weight: 6,
    text: '侦察报告显示，BETA 正在改变集群编成。十九天，它们就能学会一种新战术。',
    choices: [
      { text: '加强研究', desc: '用数据对抗进化。', effects: [{ type: 'res', key: 'DATA', value: 80 }, { type: 'data', nation: 'UN', value: 20 }] },
      { text: '调整战术', desc: '改打法，比改装备快。', effects: [{ type: 'stat', stat: 'CMD', value: 1 }, { type: 'stress', value: 3 }] },
      { text: '无视', desc: '照原计划打。', effects: [{ type: 'stress', value: 5 }] }
    ]
  },
  {
    id: 'EV-058', title: '战地祭祀', minYear: 1996, maxYear: 2001, once: false, weight: 5,
    text: '当地的神社在废墟里留了一角没塌。几个卫士在那里放了一瓶酒，站了很久。',
    choices: [
      { text: '参加', desc: '让心静下来。', effects: [{ type: 'stress', value: -10 }, { type: 'fatigue', value: -8 }] },
      { text: '给家属寄信', desc: '替死者报个平安。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'stress', value: -4 }] },
      { text: '独自待着', desc: '不需要仪式。', effects: [{ type: 'stress', value: -5 }] }
    ]
  },
  {
    id: 'EV-059', title: '速成班', minYear: 1995, maxYear: 2001, once: false, weight: 5,
    text: '兵员不足。训练总监提出把八周课程压成四周。他说，前线的空缺等不了。',
    choices: [
      { text: '开速成班', desc: '人数补上，质量下降。', effects: [{ type: 'res', key: 'REP', value: -3 }, { type: 'injury', value: 1 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '正常培养', desc: '宁可缺人，不送废人。', effects: [{ type: 'stress', value: 4 }, { type: 'stat', stat: 'EXE', value: 1 }] },
      { text: '招雇佣兵', desc: '花钱买人头。', effects: [{ type: 'res', key: 'CR', value: -900 }, { type: 'flag', key: '雇佣兵', value: true }] }
    ]
  },
  {
    id: 'EV-060', title: '白银武归乡', minYear: 2001, maxYear: 2001, once: true, weight: 20, front: 'FR-08',
    text: '樱花作战结束。横滨的机库空了三分之一，活着的人站在跑道上，谁都没有说话。远处，一个少年把战术机的头盔抱在怀里。',
    choices: [
      { text: '部队存续', desc: '按战果与声望评价这支无名部队。', effects: [{ type: 'res', key: 'REP', value: 10 }, { type: 'stress', value: -10 }] },
      { text: '部队改编', desc: '换个名字，继续下一段历史。', effects: [{ type: 'res', key: 'REP', value: 3 }, { type: 'res', key: 'POL', value: 5 }] },
      { text: '转入史册', desc: '把一切交给记录者。', effects: [{ type: 'res', key: 'REP', value: 5 }, { type: 'res', key: 'DATA', value: 60 }] }
    ]
  }
];
