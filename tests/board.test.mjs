// 周训练盘 + 训练卡 + 基地设施联动 测试（node:test，纯逻辑）
// 覆盖：14+ 格子类型 / 白蓝紫金品质 / 6—8 格生成 / 设施影响池子与品质 / 选格→周结算→成长 /
//       训练卡持续与递减 / 最多 2—3 张 / 队伍训练重点影响卡池 / 基地升级扣款与训练盘解锁 /
//       旧 campaign 周循环兼容 / 存档 round-trip / UI 渲染接口
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { newGame, getPilot } from '../js/core/state.js';
import { STAT_KEYS } from '../js/core/util.js';

import * as Board from '../js/sim/board.js';
import * as Cards from '../js/sim/training_cards.js';
import * as Base from '../js/sim/base.js';
import * as Campaign from '../js/sim/campaign.js';

// ============================================================
// 工具
// ============================================================
function advanceOne(state, battleResult = { win: true, kills: 3, data: 6, deaths: 0, injuries: 0, lostUnits: 0 }) {
  const r = Campaign.advanceWeek(state);
  let summary = null;
  if (r && (r.battleDue || r.battle)) {
    summary = Campaign.finishBattle(
      state,
      { ...battleResult, grade: (r.mission && r.mission.grade) || battleResult.grade },
      r.battle
    );
  }
  return { r, summary };
}

function setAllFacilities(state, lv) {
  for (const k of Base.FACILITY_KEYS) state.base.facilities[k] = lv;
}

function avgQuality(state, rounds = 24) {
  let sum = 0, n = 0;
  for (let i = 0; i < rounds; i++) {
    const board = Board.generateBoard(state);
    for (const t of board.tiles) { sum += Cards.qualityIndex(t.quality); n++; }
  }
  return n ? sum / n : 0;
}

function statSnapshot(state) {
  const pilots = (state.pilots || []).map(p => ({
    id: p.id, exp: Number(p.exp) || 0, fatigue: Number(p.fatigue) || 0, stress: Number(p.stress) || 0,
    stats: Object.fromEntries(STAT_KEYS.map(k => [k, Number(p.stats && p.stats[k]) || 0])),
    trainXp: JSON.stringify(p.trainXp || {})
  }));
  return { pilots, resources: JSON.stringify(state.resources), units: JSON.stringify((state.units || []).map(u => [u.id, u.hp, u.status])) };
}

function changedSince(snap, state) {
  const now = statSnapshot(state);
  if (now.resources !== snap.resources) return 'resources';
  if (now.units !== snap.units) return 'units';
  for (let i = 0; i < snap.pilots.length; i++) {
    const a = snap.pilots[i], b = now.pilots[i];
    if (!b) continue;
    if (a.exp !== b.exp || a.fatigue !== b.fatigue || a.stress !== b.stress || a.trainXp !== b.trainXp) return 'pilot';
    for (const k of STAT_KEYS) if (a.stats[k] !== b.stats[k]) return 'pilot';
  }
  return null;
}

// ============================================================
// 1. 格子类型清单 / 品质
// ============================================================
test('board：20 种格子类型（覆盖 §2.3 全部清单）+ 白蓝紫金 4 品质', () => {
  assert.ok(Board.TILE_TYPES.length >= 14, `至少 14 种格子（实有 ${Board.TILE_TYPES.length}）`);
  const required = [
    '普通训练', '专项特训', '模拟器特训', '实机演习', '恢复/疗养', '医疗', '事件', '科研', '数据分析',
    '经济/拨款', '补给', '机库整备', '改装工坊', '情报', '外交', '战术研习', '士气/宣传',
    '危险高收益', 'BETA 残骸回收', '联合演习'
  ];
  for (const name of required) {
    assert.ok(Board.TILE_TYPES.some(t => t.name === name), `缺少格子类型：${name}`);
  }
  const ids = new Set();
  for (const type of Board.TILE_TYPES) {
    assert.ok(!ids.has(type.id), `格子 id 重复：${type.id}`);
    ids.add(type.id);
    assert.ok(type.variants.length >= 1 && type.variants.length <= 3, `${type.name} 变体 1—3 种`);
    for (const v of type.variants) {
      assert.ok(v.id && v.name && v.desc && v.effects, `${type.name}/${v.id} 字段完整`);
    }
  }
  assert.deepEqual(Cards.QUALITIES.map(q => q.id), ['white', 'blue', 'purple', 'gold']);
  assert.deepEqual(Cards.QUALITIES.map(q => q.label), ['白', '蓝', '紫', '金']);
  // 设施映射一致性：base.js 基地页数据 ↔ board.js 格子定义
  for (const type of Board.TILE_TYPES) {
    const link = Base.FACILITY_BOARD_LINK[type.facility];
    assert.ok(link, `${type.name} 的设施 ${type.facility} 在 FACILITY_BOARD_LINK 中`);
    const hit = link.unlocks.find(u => u.type === type.id);
    assert.ok(hit, `基地页缺少 ${type.name}(${type.id}) 的解锁记录`);
    assert.equal(hit.minLevel, type.minLevel, `${type.name} 解锁等级一致`);
  }
  for (const [key, link] of Object.entries(Base.FACILITY_BOARD_LINK)) {
    for (const u of link.unlocks) {
      assert.ok(Board.TILE_TYPES.some(t => t.id === u.type), `基地页映射的 ${u.type} 在 board.js 中有定义（${key}）`);
    }
  }
});

// ============================================================
// 2. 生成规则：6—8 格 / 保底普通训练 / 品质合法
// ============================================================
test('board：generateBoard 生成 6—8 格、保底普通训练格、字段完整', () => {
  for (const seed of [1, 7, 42, 2024, 99999]) {
    const s = newGame(seed);
    const board = Board.generateBoard(s);
    assert.ok(board.tiles.length >= 6 && board.tiles.length <= 8, `6—8 格（实有 ${board.tiles.length}）`);
    assert.ok(board.tiles.some(t => t.type === 'train'), '每盘保底 1 个普通训练格');
    assert.equal(board.year, s.year);
    assert.equal(board.week, s.week);
    assert.equal(board.selected, null);
    const tileIds = new Set();
    for (const t of board.tiles) {
      assert.ok(!tileIds.has(t.id), '格 id 唯一');
      tileIds.add(t.id);
      assert.ok(Cards.QUALITIES.some(q => q.id === t.quality), `品质合法：${t.quality}`);
      assert.ok(t.title && t.desc && t.type && t.icon, '格字段完整');
      assert.ok(t.effects && Object.keys(t.effects).length > 0, '格有效果');
      assert.ok(Array.isArray(Board.describeEffects(t.effects)) && Board.describeEffects(t.effects).length > 0, '效果可读');
      // 格子必须来自当前设施等级已解锁的类型
      const unlocked = Board.unlockedTileTypes(s);
      assert.ok(unlocked.includes(t.type), `${t.type} 已解锁`);
    }
    // 6—8 格（boardSpec 也约束范围）
    const spec = Base.boardSpec(s);
    assert.equal(spec.tileCount, board.tiles.length);
    assert.ok(spec.tileCount >= 6 && spec.tileCount <= 8);
    assert.ok(spec.maxCards >= 2 && spec.maxCards <= 3);
  }
});

// ============================================================
// 3. 设施影响：解锁池子 + 品质偏移
// ============================================================
test('board：设施等级决定格子池（Lv1 只出已解锁类型；Lv5 解锁全部 20 种）', () => {
  // Lv1：union 只应含有 Lv1 解锁的类型
  const s1 = newGame(101);
  const lv1Unlocked = Base.boardFacilityBonus(s1).unlockedTypes;
  assert.equal(lv1Unlocked.length, 11, `Lv1 解锁 11 种（实有 ${lv1Unlocked.length}）`);
  const seen1 = new Set();
  for (let i = 0; i < 40; i++) for (const t of Board.generateBoard(s1).tiles) seen1.add(t.type);
  for (const t of seen1) assert.ok(lv1Unlocked.includes(t), `Lv1 不应出现未解锁类型 ${t}`);
  assert.ok(!seen1.has('joint') && !seen1.has('livefire') && !seen1.has('salvage'), 'Lv1 未解锁高级格子');

  // Lv5：40 盘内应能见到全部 20 种类型
  const s5 = newGame(102);
  setAllFacilities(s5, 5);
  const lv5Unlocked = Base.boardFacilityBonus(s5).unlockedTypes;
  assert.equal(lv5Unlocked.length, Board.TILE_TYPES.length, 'Lv5 解锁全部格子类型');
  const seen5 = new Set();
  for (let i = 0; i < 80; i++) for (const t of Board.generateBoard(s5).tiles) seen5.add(t.type);
  for (const t of seen5) assert.ok(lv5Unlocked.includes(t), `Lv5 格子 ${t} 已解锁`);
  for (const high of ['livefire', 'tactics', 'salvage', 'intel', 'diplomacy', 'risky', 'joint']) {
    assert.ok(seen5.has(high), `Lv5 多盘中应出现高级格子 ${high}`);
  }
});

test('board：设施等级提高训练盘品质（Lv5 平均品质明显高于 Lv1）', () => {
  const s1 = newGame(555);
  const low = avgQuality(s1, 24);
  const s5 = newGame(555);
  setAllFacilities(s5, 5);
  const high = avgQuality(s5, 24);
  assert.ok(high > low + 0.15, `Lv5 平均品质 ${high.toFixed(2)} 应明显高于 Lv1 ${low.toFixed(2)}`);
});

test('base：boardSpec / boardFacilityBonus 随设施变化（格数 / 卡位 / 品质 / 解锁）', () => {
  const s = newGame(303);
  let bonus = Base.boardFacilityBonus(s);
  let spec = Base.boardSpec(s);
  assert.equal(spec.tileCount, 6);
  assert.equal(spec.maxCards, 2, '指挥 Lv1 同时最多 2 张训练卡');
  assert.equal(bonus.facilities.training.qualityShift, 0);
  assert.deepEqual(bonus.facilities.training.unlockedTypes, ['train']);

  s.base.facilities.command = 3;
  spec = Base.boardSpec(s);
  assert.equal(spec.maxCards, 3, '指挥 Lv3 解锁第 3 张训练卡');
  assert.equal(spec.tileCount, 7, '指挥 Lv3 格数 +1');
  s.base.facilities.simulator = 4;
  spec = Base.boardSpec(s);
  assert.equal(spec.tileCount, 8, '模拟器 Lv4 格数再 +1');

  bonus = Base.boardFacilityBonus(s);
  assert.ok(bonus.facilities.training.qualityShift === 0, '训练场 Lv1 品质偏移 0');
  s.base.facilities.training = 5;
  bonus = Base.boardFacilityBonus(s);
  assert.ok(bonus.facilities.training.qualityShift > 0, '训练场 Lv5 品质偏移 > 0');
  assert.deepEqual(bonus.facilities.training.unlockedTypes, ['train', 'special', 'livefire'], 'Lv5 训练场解锁 3 类格子');
  assert.ok(bonus.facilities.command.unlockedTypes.includes('risky'), '指挥 Lv3 解锁危险高收益');
  assert.ok(bonus.unlockedTypes.length >= 18, '全基地解锁格子类型足够多');
  // 基地页所需 notes 存在且可读
  assert.ok(Array.isArray(bonus.notes) && bonus.notes.length === 9, '9 设施均有训练盘说明');
  for (const n of bonus.notes) assert.ok(n.label && n.text, '说明文案完整');
});

// ============================================================
// 4. 选格：效果立即应用 / 只能选 1 格 / 抽训练卡
// ============================================================
test('board：selectTile 立即结算且每周只能选 1 格', () => {
  const s = newGame(404);
  const board = Board.generateBoard(s);
  const before = statSnapshot(s);
  const target = board.tiles[0];
  const r = Board.selectTile(s, target.id);
  assert.equal(r.ok, true);
  assert.equal(s.board.selected, target.id);
  assert.ok(r.applied.length > 0, '有可读的结算结果');
  assert.ok(changedSince(before, s), '选择后立即发生了效果（属性/资源/HP 等）');
  const again = Board.selectTile(s, board.tiles[1].id);
  assert.equal(again.ok, false, '本周不能重复选择');
  assert.equal(Board.selectTile(s, 'no-such-tile').ok, false);
});

test('board：抽卡格子选择后获得 1—3 周训练卡', () => {
  const s = newGame(405);
  setAllFacilities(s, 5);
  let found = null;
  for (let i = 0; i < 60 && !found; i++) {
    const body = Board.generateBoard(s);
    found = body.tiles.find(t => t.card && t.card.count > 0) || null;
  }
  assert.ok(found, '训练盘中存在抽训练卡的格子');
  const r = Board.selectTile(s, found.id);
  assert.equal(r.ok, true);
  assert.ok(r.card, '选择后抽到训练卡');
  assert.ok(r.card.durationWeeks >= 1 && r.card.durationWeeks <= 3, '持续 1—3 周');
  assert.equal(r.card.remainingWeeks, r.card.durationWeeks);
  assert.ok(['设施', '队伍重点', '事件'].some(src => String(r.card.source).includes(src)), `来源合法：${r.card.source}`);
  assert.equal(Cards.activeCards(s).length, 1);
});

// ============================================================
// 5. 训练卡：持续 / 每周递减 / 成长 / 最多 2—3 张
// ============================================================
test('cards：训练卡持续 1—3 周，每周递减并应用成长，到期移除', () => {
  const s = newGame(501);
  Board.generateBoard(s);
  const drawn = Cards.drawTrainingCard(s, { channel: 'facility', facility: 'training' });
  assert.ok(drawn, '可抽到训练卡');
  assert.ok(drawn.durationWeeks >= 1 && drawn.durationWeeks <= 3);
  assert.ok(drawn.name && drawn.desc && drawn.source && Array.isArray(drawn.focus));
  Cards.addTrainingCard(s, drawn);
  const duration = drawn.durationWeeks;
  const beforeAcc = s.pilots.filter(p => p.status === 'active').reduce((a, p) => a + (p.stats.ACC || 0), 0);
  const accBefore = Object.fromEntries(s.pilots.map(p => [p.id, p.stats.ACC || 0]));
  let ticks = 0;
  while (Cards.activeCards(s).length && ticks < 6) {
    const rep = Cards.tickTrainingCards(s);
    ticks++;
    assert.equal(rep.cards.length, 1, '每周结算 1 张卡');
    if (Cards.activeCards(s).length) assert.equal(Cards.activeCards(s)[0].remainingWeeks, duration - ticks);
  }
  assert.equal(ticks, duration, '持续周数 = durationWeeks');
  assert.equal(Cards.activeCards(s).length, 0, '到期后移除');
  // 成长可见：属性点或 XP 累积器有变化
  const grew = s.pilots.some(p => (p.stats.ACC || 0) > (accBefore[p.id] || 0) || Number(p.trainXp && p.trainXp.ACC) > 0 || Number(p.exp) > 0);
  assert.ok(grew, '训练卡每周产生了成长/经验');
  assert.ok(beforeAcc >= 0);
});

test('cards：属性成长走 XP 累积器且不突破训练软上限', () => {
  const s = newGame(502);
  Board.generateBoard(s);
  const p = s.pilots.find(x => x.status === 'active');
  assert.ok(p);
  // 合成一张强成长卡直接验证引擎
  Cards.addTrainingCard(s, {
    id: 'tc_synth', name: '合成测试卡', desc: '测试', focus: ['ACC'], quality: 'gold', qualityLabel: '金',
    source: '设施', sourceType: 'facility', durationWeeks: 1, remainingWeeks: 1,
    weekly: { stats: { ACC: 2.0 } }
  });
  const before = p.stats.ACC;
  Cards.tickTrainingCards(s);
  assert.ok(p.stats.ACC > before, `强成长卡应提升属性（${before} → ${p.stats.ACC}）`);
  // 软上限：把属性顶到上限后不再增长
  p.stats.ACC = 20;
  p.fatigue = 0; p.stress = 0;
  Cards.addTrainingCard(s, {
    id: 'tc_synth2', name: '合成测试卡2', desc: '测试', focus: ['ACC'], quality: 'gold', qualityLabel: '金',
    source: '设施', sourceType: 'facility', durationWeeks: 1, remainingWeeks: 1,
    weekly: { stats: { ACC: 5.0 } }
  });
  Cards.tickTrainingCards(s);
  assert.ok(p.stats.ACC <= 20, '不突破 20 上限');
});

test('cards：同时最多 2 张（指挥 Lv1）/ 3 张（指挥 Lv3+），满员替换', () => {
  const s = newGame(503);
  Board.generateBoard(s);
  const mk = i => ({ id: 'c' + i, name: '卡' + i, desc: '', focus: ['ACC'], quality: 'white', qualityLabel: '白', source: '设施', durationWeeks: 2, remainingWeeks: 2 - i, weekly: {} });
  let added = Cards.addTrainingCard(s, mk(0));
  assert.equal(added.cap, 2);
  Cards.addTrainingCard(s, mk(1));
  assert.equal(Cards.activeCards(s).length, 2);
  added = Cards.addTrainingCard(s, mk(2));
  assert.equal(Cards.activeCards(s).length, 2, '超过上限时保持 2 张');
  assert.ok(added.replaced, '满员时替换一张');
  assert.equal(Cards.activeCards(s).length, Cards.maxActiveCards(s));

  const s3 = newGame(504);
  Board.generateBoard(s3);
  s3.base.facilities.command = 3;
  assert.equal(Cards.maxActiveCards(s3), 3, '指挥 Lv3 解锁第 3 张');
  Cards.addTrainingCard(s3, mk(0));
  Cards.addTrainingCard(s3, mk(1));
  Cards.addTrainingCard(s3, mk(2));
  assert.equal(Cards.activeCards(s3).length, 3);
});

// ============================================================
// 6. 队伍训练重点：1—3 项、影响卡池/品质
// ============================================================
test('cards：state.teamFocus 1—3 项校验 + 影响抽卡权重', () => {
  const s = newGame(601);
  Board.generateBoard(s);
  // 惰性初始化
  const init = Cards.ensureTeamFocus(s);
  assert.ok(init.length >= 1 && init.length <= 3, '旧存档惰性初始化 1—3 项');
  // 校验
  assert.ok(Cards.setTeamFocus(s, ['ACC']).ok);
  assert.deepEqual(s.teamFocus, ['ACC']);
  assert.ok(Cards.setTeamFocus(s, ['ACC', 'ACC', 'MOB', 'PWR', 'CMD']).ok);
  assert.ok(s.teamFocus.length <= 3, '最多 3 项');
  assert.equal(Cards.setTeamFocus(s, ['NOPE']).ok, false);
  assert.equal(Cards.setTeamFocus(s, []).ok, false);

  // 权重：训练重点匹配的卡权重更高
  const marksman = Cards.CARD_TEMPLATES.find(t => t.id === 'marksman');
  const evasive = Cards.CARD_TEMPLATES.find(t => t.id === 'evasive');
  Cards.setTeamFocus(s, ['ACC']);
  const wAcc = Cards.cardWeight(s, marksman);
  const wEvasiveUnderAcc = Cards.cardWeight(s, evasive);
  Cards.setTeamFocus(s, ['MOB']);
  const wAccUnderMob = Cards.cardWeight(s, marksman);
  const wEvasive = Cards.cardWeight(s, evasive);
  assert.ok(wAcc > wAccUnderMob, '重点 ACC 时 ACC 卡权重更高');
  assert.ok(wEvasive > wEvasiveUnderAcc, '重点 MOB 时 MOB 卡权重更高');

  // 抽取分布：重点 ACC 时抽到 ACC 卡的比例高于重点 PWR
  function countAccFocus(focus) {
    const st = newGame(9876);
    Cards.setTeamFocus(st, [focus]);
    let hits = 0;
    for (let i = 0; i < 160; i++) {
      const c = Cards.drawTrainingCard(st, { channel: 'facility' });
      if (c && (c.focus || []).includes('ACC')) hits++;
    }
    return hits;
  }
  const accHits = countAccFocus('ACC');
  const pwrHits = countAccFocus('PWR');
  assert.ok(accHits > pwrHits, `重点 ACC 时 ACC 卡出现更多（${accHits} > ${pwrHits}）`);
});

// ============================================================
// 7. advanceWeek 集成：选格→周结算→成长 / 未选自动普通格 / 生成下一周盘
// ============================================================
test('campaign：advanceWeek 接入训练盘（未选自动普通格 + 下一周盘生成）', () => {
  const s = newGame(701);
  Board.ensureBoard(s);
  assert.ok(s.board && s.board.tiles.length >= 6);
  assert.equal(s.board.selected, null);
  const beforeWeek = s.week;
  const { r } = advanceOne(s);
  assert.ok(r.report && r.report.board, 'advanceWeek 返回 report.board');
  assert.equal(r.report.board.auto, true, '未选格自动执行普通训练格');
  assert.ok(r.report.board.tile && r.report.board.tile.type, '自动格可读');
  assert.ok((r.report.board.messages || []).some(m => m.includes('自动')), '日志说明自动选格');
  assert.equal(s.week, beforeWeek + 1, '周推进 1 周');
  assert.ok(s.board, '推进后仍有训练盘');
  assert.equal(s.board.year, s.year);
  assert.equal(s.board.week, s.week, '生成的是下一周的训练盘');
  assert.ok(s.board.tiles.length >= 6 && s.board.tiles.length <= 8);
});

test('campaign：主动选格后推进一周 → 训练卡递减、report.board.auto=false', () => {
  const s = newGame(702);
  Board.generateBoard(s);
  // 注入 3 周合成卡，验证跨 advanceWeek 的递减
  Cards.addTrainingCard(s, {
    id: 'tc_week3', name: '三周课程', desc: '', focus: ['ACC'], quality: 'blue', qualityLabel: '蓝',
    source: '设施', sourceType: 'facility', durationWeeks: 3, remainingWeeks: 3,
    weekly: { stats: { ACC: 0.3 }, fatigue: 1 }
  });
  const target = s.board.tiles.find(t => !t.card) || s.board.tiles[0];
  const sel = Board.selectTile(s, target.id);
  assert.equal(sel.ok, true);
  const { r } = advanceOne(s);
  assert.equal(r.report.board.auto, false, '已选格不是自动');
  assert.equal(Cards.activeCards(s).length, 1);
  assert.equal(Cards.activeCards(s)[0].remainingWeeks, 2, '训练卡每周递减 1 周');
  assert.equal(Cards.activeCards(s)[0].name, '三周课程');
  // 结算顺序：训练卡成长在 report 中可见
  assert.ok(r.report.board.cards && Array.isArray(r.report.board.cards.cards));
});

test('campaign：训练卡跨多周结算、到期移除（经 advanceWeek）', () => {
  const s = newGame(703);
  Board.generateBoard(s);
  Cards.addTrainingCard(s, {
    id: 'tc_expire', name: '两周课程', desc: '', focus: ['MOB'], quality: 'white', qualityLabel: '白',
    source: '设施', sourceType: 'facility', durationWeeks: 2, remainingWeeks: 2,
    weekly: { stats: { MOB: 0.2 } }
  });
  advanceOne(s);
  advanceOne(s);
  assert.equal(Cards.activeCards(s).some(c => c.id === 'tc_expire'), false, '2 周后到期移除');
});

// ============================================================
// 8. 基地升级：扣款 + 训练盘解锁联动
// ============================================================
test('base：设施升级扣款并联动训练盘（品质偏移 / 解锁新格子）', () => {
  const s = newGame(801);
  s.resources.CR = 200000;
  s.resources.SUP = 50000;
  s.resources.POL = 100;
  const cr0 = s.resources.CR;
  const lv0 = s.base.facilities.training;

  // 训练场 1→2：解锁「专项特训」
  const up1 = Base.upgradeFacility(s, 'training');
  assert.equal(up1.ok, true);
  assert.equal(s.base.facilities.training, lv0 + 1);
  assert.ok(s.resources.CR < cr0, '升级扣款');
  assert.ok(up1.board, '升级结果带训练盘影响');
  assert.ok(up1.board.unlockedTypes.includes('special'), '升级解锁专项特训');
  assert.ok(up1.board.qualityShiftDelta > 0, '升级提高训练盘品质偏移');
  assert.equal(Base.facilityBoardBonus(s, 'training').unlockedTypes.includes('special'), true);

  // 指挥 1→2→3：解锁第 3 张训练卡 + 新格子类型
  const up2 = Base.upgradeFacility(s, 'command');
  assert.ok(up2.ok && up2.board.unlockedTypes.includes('intel'), '指挥 Lv2 解锁情报格');
  const up3 = Base.upgradeFacility(s, 'command');
  assert.equal(up3.ok, true);
  assert.equal(s.base.facilities.command, 3);
  assert.equal(Base.boardSpec(s).maxCards, 3, '指挥 Lv3 → 3 张训练卡');
  assert.ok(up3.board.unlockedTypes.includes('risky') || up3.board.unlockedTypes.includes('joint'), '指挥 Lv3 升级解锁训练盘格子');

  // 每月经济结算仍可跑（不重写经济大表）
  const inc = Base.monthlyIncome(s);
  const exp = Base.monthlyExpense(s);
  assert.ok(inc.total > 0 && exp.total > 0, '月度收支仍正常');
  for (let i = 0; i < 3; i++) Base.resourceTick(s);
  assert.ok(Number.isFinite(s.resources.CR) && s.resources.CR >= 0, '资源结算后仍非负');
});

// ============================================================
// 9. 旧 campaign 链路兼容 / 存档 round-trip
// ============================================================
test('campaign：接入训练盘后旧周循环仍稳定（52 周无异常、资源非负）', () => {
  const s = newGame(901);
  for (let i = 0; i < 52; i++) {
    const { r } = advanceOne(s);
    assert.ok(r && typeof r === 'object');
    for (const k of ['CR', 'SUP', 'GE', 'FUEL', 'PART', 'DATA', 'REP', 'POL']) {
      assert.ok(Number(s.resources[k]) >= 0, `${k} 非负（第 ${i} 周）`);
    }
    assert.ok(s.board && s.board.tiles.length >= 6, '每周训练盘存在');
  }
  assert.equal(s.year, 1975);
  const sum = Campaign.campaignSummary(s);
  assert.ok(sum.board && sum.board.tiles >= 6, 'campaignSummary 带训练盘摘要');
  assert.ok(Array.isArray(sum.teamFocus) && sum.teamFocus.length >= 1, 'campaignSummary 带队伍重点');
  assert.ok(s.trainingCards.length <= Base.boardSpec(s).maxCards, '训练卡不超上限');
});

test('campaign：训练盘状态可 JSON 存档 round-trip 并继续推进', () => {
  const s = newGame(902);
  Board.generateBoard(s);
  Cards.addTrainingCard(s, {
    id: 'tc_save', name: '存档卡', desc: '', focus: ['ACC'], quality: 'blue', qualityLabel: '蓝',
    source: '设施', sourceType: 'facility', durationWeeks: 2, remainingWeeks: 2, weekly: { stats: { ACC: 0.2 } }
  });
  Board.selectTile(s, s.board.tiles[0].id);
  const raw = JSON.stringify(s);
  const s2 = JSON.parse(raw);
  assert.equal(s2.board.tiles.length, s.board.tiles.length);
  assert.equal(s2.board.selected, s.board.selected);
  assert.equal(Cards.activeCards(s2).length, 1, '训练卡随存档保留');
  const b = Board.ensureBoard(s2);
  assert.ok(b && b.tiles.length === s.board.tiles.length, '读档后训练盘可用');
  const { r } = advanceOne(s2);
  assert.ok(r.report.board, '读档后 advanceWeek 正常');
  // 训练卡继续递减
  assert.ok(!Cards.activeCards(s2).length || Cards.activeCards(s2)[0].remainingWeeks === 1);
});

// ============================================================
// 10. UI 模块接口（renderBoard / bindBoard 纯字符串，Node 无 DOM 也可渲染）
// ============================================================
test('ui：board_view 导出 renderBoard / bindBoard / 基地面板，渲染无 undefined', async () => {
  const ui = await import('../js/ui/board_view.js');
  assert.equal(typeof ui.renderBoard, 'function');
  assert.equal(typeof ui.bindBoard, 'function');
  assert.equal(typeof ui.mountBoard, 'function');
  assert.equal(typeof ui.renderBoardFacilityPanel, 'function');
  assert.equal(typeof ui.renderBoardMini, 'function');
  const s = newGame(1001);
  setAllFacilities(s, 4);
  Board.generateBoard(s);
  Cards.addTrainingCard(s, Cards.drawTrainingCard(s, { channel: 'facility', facility: 'training' }));
  const html = ui.renderBoard(s, {});
  assert.ok(html.includes('bd-board'), '训练盘根节点');
  assert.ok(html.includes('data-bd-tile'), '格子按钮');
  const tileCount = (html.match(/data-bd-tile="/g) || []).length;
  assert.equal(tileCount, s.board.tiles.length, '渲染格数 = 数据格数');
  assert.ok(!/undefined|NaN/.test(html), '渲染结果无 undefined/NaN');
  assert.ok(html.includes('bd-tile--'), '品质样式类');
  assert.ok(html.includes('data-bd-focus'), '队伍重点按钮');
  const panel = ui.renderBoardFacilityPanel(s);
  assert.ok(panel.length > 0 && panel.includes('bd-frow'));
  assert.ok(ui.renderBoardMini(s).includes('bd-mini'));
  // bindBoard 在无 DOM 环境安全返回
  const cleanup = ui.bindBoard(null, s, {});
  assert.equal(typeof cleanup, 'function');
});
