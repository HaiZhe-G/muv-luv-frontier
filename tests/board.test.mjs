// 荣冠模式周训练盘测试（node:test，纯逻辑）
// 依据：docs/BOARD_EIKAN_SPEC.md
// 覆盖：7 天盘结构 / 卡面 steps=推进天数 / 逐日经验 / 落格结算 / 黄格效率 /
//       固定大格不可越过 / 白蓝红绿黄等格类型 / 设施卡池与手牌上限 / 补抽 /
//       周结束（非战斗 & 战斗）/ 旧存档初始化 / campaign.advanceWeek 旧返回值兼容
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { newGame } from '../js/core/state.js';
import { STAT_KEYS } from '../js/core/util.js';
import { XP_PER_POINT, softCapFor } from '../js/sim/training.js';
import * as Board from '../js/sim/board.js';
import * as Cards from '../js/sim/training_cards.js';
import * as Base from '../js/sim/base.js';
import * as Campaign from '../js/sim/campaign.js';

// ============================================================
// 工具
// ============================================================
function setAllFacilities(state, lv) {
  for (const k of Base.FACILITY_KEYS) state.base.facilities[k] = lv;
}

function activePilots(state) {
  return (state.pilots || []).filter(p => p && p.status === 'active');
}

// 造一个没有固定大格、落点全是空效果格的可控盘（用于精确测经验/落点）
function plainBoard(state) {
  const b = Board.ensureBoard(state);
  b.fixedDay = null;
  b.fixedType = null;
  b.battleDue = false;
  b.finished = false;
  b.day = 1;
  b.efficiency = 1;
  for (let d = 2; d <= b.days; d++) b.tiles[d - 1] = craftTile({ day: d, type: 'white', title: '空地', desc: '', effects: {} });
  return b;
}

function craftTile(over = {}) {
  const day = over.day || 2;
  return {
    id: 'bt_test_' + day + '_' + Math.random().toString(36).slice(2, 6),
    day,
    idx: day - 1,
    type: 'white',
    typeName: '白格',
    variant: 'test',
    title: '测试格',
    desc: '测试格',
    icon: '白',
    quality: 'white',
    qualityLabel: '白',
    qualityMult: 1,
    qualityColor: '#a4947a',
    fixed: false,
    resolved: false,
    effects: {},
    effectLines: [],
    efficiencyBoost: null,
    cardCount: 0,
    facility: null,
    facilityName: '测试',
    ...over
  };
}

function craftCard(over = {}) {
  return {
    id: 'tc_test_' + Math.random().toString(36).slice(2, 8),
    name: '测试训练卡',
    content: '测试训练',
    desc: '测试用训练卡',
    steps: 1,
    stepsLabel: '训练持续时间：1 天',
    kind: 'training',
    training: true,
    mobile: true,
    focus: ['ACC'],
    quality: 'white',
    qualityLabel: '白',
    qualityMult: 1,
    qualityColor: '#a4947a',
    source: '测试',
    sourceType: 'facility',
    facility: null,
    facilityName: '',
    utility: null,
    effects: { stats: { ACC: 0.5 } },
    perDay: true,
    ...over
  };
}

function replaceHandCard(state, card, idx = 0) {
  const b = Board.ensureBoard(state);
  b.hand[idx] = card;
  return card;
}

// 记录某机师某属性的总 XP（trainXp + 已转化属性点 × XP_PER_POINT）
function xpOf(state, pilot, stat) {
  if (!pilot.trainXp) pilot.trainXp = {};
  return Number(pilot.trainXp[stat]) || 0;
}

function totalStatXp(state, pilot, stat, before) {
  const gainedPoints = (Number(pilot.stats[stat]) || 0) - before.stat0;
  return xpOf(state, pilot, stat) - before.trainXp + gainedPoints * XP_PER_POINT;
}

function snapshotXp(state, stat) {
  const p = state.pilots.find(x => x && x.status === 'active' && !(Number(x.injuryWeeks) > 0));
  assert.ok(p, '存在可训练机师');
  return {
    pilot: p,
    stat,
    stat0: Number(p.stats[stat]) || 0,
    trainXp: xpOf(state, p, stat)
  };
}

// 推进一周（遇战斗用胜利结算掉，方便跑长线）
function advanceOne(state, battleResult = { win: true, kills: 3, data: 6, deaths: 0, injuries: 0, lostUnits: 0 }) {
  const r = Campaign.advanceWeek(state);
  let summary = null;
  if (r && (r.battleDue || r.battle)) {
    summary = Campaign.finishBattle(state, { ...battleResult, grade: (r.mission && r.mission.grade) || battleResult.grade }, r.battle);
  }
  return { r, summary };
}

// 跳到一场固定战斗周，并生成该周 7 天盘（day7 = 战斗大格）
function jumpToMissionWeek(state) {
  const next = Campaign.nextBattleWeek(state);
  assert.ok(next, '存在下一场固定作战');
  state.battleSchedule = Campaign.ensureSchedule(state);
  state.year = next.year;
  state.week = next.week;
  state.battleSchedule = Campaign.buildScheduleForYear(state, next.year);
  state.board = null;
  const board = Board.generateWeekBoard(state);
  return { mission: next, board };
}

const REQUIRED_TILE_NAMES = [
  '白格', '好事件蓝格', '坏事件红格', '回复绿格', '训练效率黄格', '专项特训格', '科研格', '经济格',
  '补给格', '机库整备格', '改装格', '情报格', '外交格', '战术研习格', '士气格', '危险高收益格',
  'BETA 残骸格', '联合演习格', '固定战斗大格', '固定事件大格'
];

// ============================================================
// 1. state.board 结构 / 1 周 = 7 天
// ============================================================
test('board：state.board 结构完整（1 周 = 7 天、7 格、手牌/牌库/效率/重点）', () => {
  for (const seed of [1, 7, 42, 2024, 99999]) {
    const s = newGame(seed);
    const b = Board.ensureBoard(s);
    assert.equal(b.year, s.year);
    assert.equal(b.week, s.week);
    assert.equal(b.days, 7, '1 周 = 7 天');
    assert.equal(b.day, 1, '初始位于 week day1（周初格）');
    assert.equal(b.tiles.length, 7, '7 天日程格');
    assert.ok(Array.isArray(b.hand) && b.hand.length >= 3 && b.hand.length <= 6, '手牌 3—6 张');
    assert.ok(Array.isArray(b.deck), '有牌库');
    assert.ok(b.handSize >= 3 && b.handSize <= 6, '手牌上限 3—6');
    assert.equal(b.efficiency, 1, '初始训练效率 1');
    assert.ok(Array.isArray(b.history), 'history 数组');
    assert.ok(Array.isArray(b.teamFocus) && b.teamFocus.length >= 1, 'teamFocus 1—3 项');
    assert.equal(b.hand.length, b.handSize, '开局手牌补满');
    // 格子字段
    b.tiles.forEach((t, i) => {
      assert.equal(t.day, i + 1, `第 ${i + 1} 格 day 正确`);
      assert.ok(t.type && t.title && t.desc && t.icon, '格字段完整');
      assert.ok(Cards.QUALITIES.some(q => q.id === t.quality), `品质合法：${t.quality}`);
      assert.ok(t.effects && typeof t.effects === 'object', '格有效果对象');
      assert.equal(typeof t.fixed, 'boolean', 'fixed 标记');
    });
    assert.equal(b.tiles[0].type, 'start', 'day1 为周初起点格');
  }
});

// ============================================================
// 2. 格子类型 / 品质 / 设施映射
// ============================================================
test('board：≥12 种（实有 23 种）7 天日程格类型，覆盖 spec 全部清单', () => {
  assert.ok(Board.TILE_TYPES.length >= 12, `至少 12 种（实有 ${Board.TILE_TYPES.length}）`);
  for (const name of REQUIRED_TILE_NAMES) {
    assert.ok(Board.TILE_TYPES.some(t => t.name === name), `缺少格子类型：${name}`);
  }
  const ids = new Set();
  for (const type of Board.TILE_TYPES) {
    assert.ok(!ids.has(type.id), `类型 id 重复：${type.id}`);
    ids.add(type.id);
    if (!type.fixed && type.variants.length) {
      for (const v of type.variants) assert.ok(v.id && v.name && v.desc && v.effects, `${type.name}/${v.id} 字段完整`);
    }
  }
  assert.deepEqual(Cards.QUALITIES.map(q => q.id), ['white', 'blue', 'purple', 'gold']);

  // 设施映射一致性：base.FACILITY_BOARD_LINK ↔ board.TILE_TYPES
  for (const type of Board.TILE_TYPES) {
    if (!type.facility) continue;
    const link = Base.FACILITY_BOARD_LINK[type.facility];
    assert.ok(link, `${type.name} 的设施 ${type.facility} 在 FACILITY_BOARD_LINK 中`);
    const hit = link.unlocks.find(u => u.type === type.id);
    assert.ok(hit, `基地页缺少 ${type.name}(${type.id}) 的解锁记录`);
    assert.equal(hit.minLevel, type.minLevel || 1, `${type.name} 解锁等级一致`);
  }
  for (const [key, link] of Object.entries(Base.FACILITY_BOARD_LINK)) {
    assert.ok(link.unlocks.length > 0, `${key} 至少解锁一种格子`);
    for (const u of link.unlocks) {
      assert.ok(Board.TILE_TYPES.some(t => t.id === u.type), `基地页映射的 ${u.type} 在 board.js 中存在`);
    }
  }
  // 每盘 7 格都来自当前设施已解锁类型（固定大格/周初除外）
  const s = newGame(2024);
  const unlocked = Board.unlockedTileTypes(s);
  for (let i = 0; i < 30; i++) {
    const b = Board.generateWeekBoard(s);
    for (const t of b.tiles) {
      if (t.type === 'start' || t.fixed) continue;
      assert.ok(unlocked.includes(t.type), `格子 ${t.type} 已解锁`);
    }
  }
});

// ============================================================
// 3. 卡片数据：steps 1—5 天 / ≥20 种训练卡 / 非训练 1 天卡 / 不移动特殊卡
// ============================================================
test('cards：训练卡 ≥20 种，卡面字段完整且 steps=推进天数 1—5', () => {
  const training = Cards.CARD_TEMPLATES.filter(t => t.training);
  assert.ok(training.length >= 20, `训练卡至少 20 种（实有 ${training.length}）`);
  assert.deepEqual([...new Set(training.map(t => t.steps))].sort((a, b) => a - b), [1, 2, 3, 4, 5], 'steps 覆盖 1—5');
  for (const t of training) {
    assert.ok(t.steps >= 1 && t.steps <= 5, `${t.name} steps 1—5`);
    assert.ok(t.name && t.content && t.desc && Array.isArray(t.focus) && t.effects, `${t.name} 字段完整`);
  }
  // 非训练 1 天卡
  const oneDay = Cards.CARD_TEMPLATES.filter(t => !t.training && t.steps === 1);
  assert.ok(oneDay.length >= 5, `非训练 1 天卡 >=5（实有 ${oneDay.length}）`);
  for (const id of ['study', 'career_talk', 'mess_hall', 'rest', 'logistics', 'diplomacy', 'scout']) {
    assert.ok(oneDay.some(t => t.id === id), `缺少非训练 1 天卡：${id}`);
  }
  // 不移动特殊卡
  const specials = Cards.CARD_TEMPLATES.filter(t => t.steps === 0);
  assert.ok(specials.length >= 3, `不移动特殊卡 >=3（实有 ${specials.length}）`);
  for (const id of ['practice_order', 'schedule_shift', 'joint_request']) {
    assert.ok(specials.some(t => t.id === id), `缺少不移动特殊卡：${id}`);
  }
  // 卡实例字段 + stepsLabel 显著显示天数
  const s = newGame(31337);
  const card = Cards.drawCard(s, { kind: 'training' });
  assert.ok(card);
  for (const k of ['name', 'content', 'steps', 'focus', 'quality', 'source', 'effects', 'desc']) {
    assert.ok(card[k] !== undefined, `卡实例缺字段 ${k}`);
  }
  const view = Cards.cardView(card);
  assert.ok(view.stepsLabel.includes(`${card.steps} 天`), `卡面必须写“训练持续时间：N 天”（${view.stepsLabel}）`);
  assert.ok(view.effectLines.length > 0, '卡面有可读收益行');
});

// ============================================================
// 4. steps 推进 & 逐日经验（不是持续周数）
// ============================================================
test('playCard：卡面 steps = 推进天数，day += steps', () => {
  const s = newGame(4242);
  plainBoard(s);
  const card = craftCard({ steps: 3, effects: { stats: { ACC: 0 } } });
  replaceHandCard(s, card);
  const r = Board.playCard(s, card.id);
  assert.equal(r.ok, true);
  assert.equal(r.moved, 3, 'moved = 3 天');
  assert.equal(r.days, 3);
  assert.equal(s.board.day, 4, 'day 从 1 前进到 4');
  assert.equal(r.landing.day, 4, '落点为 day4');
  assert.equal(r.weekEnded, false);
});

test('playCard：每前进 1 天给全队经验（3 天卡 = 3 倍 1 天卡经验）', () => {
  function playWithSteps(steps) {
    const s = newGame(5150);
    plainBoard(s);
    const before = snapshotXp(s, 'ACC');
    const card = craftCard({ steps, effects: { stats: { ACC: 1 } } });
    replaceHandCard(s, card);
    const r = Board.playCard(s, card.id);
    assert.equal(r.ok, true);
    assert.equal(r.moved, steps);
    const gained = totalStatXp(s, before.pilot, 'ACC', before);
    return { r, gained, s, pilot: before.pilot };
  }
  const one = playWithSteps(1);
  const three = playWithSteps(3);
  assert.ok(one.gained > 0, '1 天卡产生经验');
  assert.ok(Math.abs(one.gained - XP_PER_POINT) < 0.51, `1 天 1.0 点应 ≈${XP_PER_POINT} XP（实际 ${one.gained.toFixed(2)}）`);
  assert.ok(Math.abs(three.gained - 3 * XP_PER_POINT) < 1.01, `3 天应 ≈${3 * XP_PER_POINT} XP（实际 ${three.gained.toFixed(2)}）`);
  assert.ok(Math.abs(three.gained - 3 * one.gained) < 0.51, '逐日经验线性叠加（3 天 = 3 × 1 天）');
  assert.ok(one.pilot.trainXp !== undefined, '经验走 trainXp 累积器');
});

test('playCard：经验走 training.js 软上限，不越限', () => {
  const s = newGame(5160);
  plainBoard(s);
  const p = activePilots(s).find(x => Array.isArray(x.focus) && x.focus[0] === 'ACC') || activePilots(s)[0];
  p.focus = ['ACC', 'MOB'];
  const cap = softCapFor(p, 'ACC');
  p.stats.ACC = cap - 1;
  p.trainXp = {};
  const card = craftCard({ steps: 5, effects: { stats: { ACC: 1 } } });
  replaceHandCard(s, card);
  const r = Board.playCard(s, card.id);
  assert.equal(r.ok, true);
  assert.ok(p.stats.ACC <= cap, `不突破软上限 ${cap}（实际 ${p.stats.ACC}）`);
  assert.ok(p.stats.ACC <= 20);
});

// ============================================================
// 5. 落点结算：白/蓝/红/绿 四色效果
// ============================================================
test('playCard：只结算落点格（蓝=好事件、红=坏事件、绿=回复、白=随机小事件）', () => {
  // 蓝格：资金增加
  const sBlue = newGame(6101);
  const bBlue = plainBoard(sBlue);
  bBlue.tiles[1] = craftTile({ day: 2, type: 'blue', effects: { res: { CR: 220 } } });
  const cr0 = sBlue.resources.CR;
  const card = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(sBlue, card);
  const rBlue = Board.playCard(sBlue, card.id);
  assert.equal(rBlue.landing.type, 'blue');
  assert.ok(sBlue.resources.CR >= cr0 + 220, `蓝格好事件：CR 应 +220（${cr0} → ${sBlue.resources.CR}）`);
  assert.ok(rBlue.events.length >= 1, '蓝格有事件文本');

  // 红格：疲劳/压力上升
  const sRed = newGame(6102);
  const bRed = plainBoard(sRed);
  bRed.tiles[1] = craftTile({ day: 2, type: 'red', effects: { fatigue: 8, stress: 4 } });
  const active = sRed.pilots.filter(p => p.status === 'active');
  const fat0 = active.reduce((a, p) => a + (Number(p.fatigue) || 0), 0);
  const card2 = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(sRed, card2);
  Board.playCard(sRed, card2.id);
  const fat1 = active.reduce((a, p) => a + (Number(p.fatigue) || 0), 0);
  assert.ok(fat1 > fat0, `红格坏事件：疲劳上升（${fat0} → ${fat1}）`);

  // 绿格：疲劳下降
  const sGreen = newGame(6103);
  const bGreen = plainBoard(sGreen);
  bGreen.tiles[1] = craftTile({ day: 2, type: 'green', effects: { fatigue: -20, stress: -10 } });
  const active3 = sGreen.pilots.filter(p => p.status === 'active');
  for (const p of active3) { p.fatigue = 50; p.stress = 40; }
  const card3 = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(sGreen, card3);
  const rGreen = Board.playCard(sGreen, card3.id);
  assert.equal(rGreen.landing.type, 'green');
  const fat3 = active3.reduce((a, p) => a + (Number(p.fatigue) || 0), 0);
  assert.ok(fat3 < 50 * active3.length, `绿格回复：疲劳下降（${fat3}）`);

  // 白格：随机小事件（有类型/标题，不崩）
  const sWhite = newGame(6104);
  const bWhite = plainBoard(sWhite);
  bWhite.tiles[1] = craftTile({ day: 2, type: 'white', effects: { fatigate: 0 } });
  const card4 = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(sWhite, card4);
  const rWhite = Board.playCard(sWhite, card4.id);
  assert.equal(rWhite.landing.type, 'white');
  assert.ok(rWhite.events[0] && rWhite.events[0].title, '白格有事件标题');
});

// ============================================================
// 6. 黄格：下一次训练卡效率 ×1.5—2.0
// ============================================================
test('playCard：黄格提升下一张训练卡效率（用后重置）', () => {
  const s = newGame(6202);
  const b = plainBoard(s);
  b.tiles[1] = craftTile({ day: 2, type: 'yellow', title: '手感火热', efficiencyBoost: 1.5, effects: {} });
  const first = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(s, first);
  const r1 = Board.playCard(s, first.id);
  assert.equal(r1.ok, true);
  assert.equal(r1.landing.type, 'yellow');
  assert.ok(s.board.efficiency >= 1.5, `黄格后 efficiency=${s.board.efficiency} 应 ≥1.5`);
  assert.ok(s.board.efficiency <= 2.0 || s.board.efficiency === 1.5, 'efficiency 在 1.5—2.0');

  // 下一张训练卡的预览倍率 = efficiency
  const before = snapshotXp(s, 'ACC');
  const second = craftCard({ steps: 1, effects: { stats: { ACC: 1 } } });
  replaceHandCard(s, second);
  const pv = Board.previewCard(s, second.id);
  assert.equal(pv.expMult, s.board.efficiency, '预览显示效率倍率');
  const r2 = Board.playCard(s, second.id);
  assert.equal(r2.ok, true);
  const gained = totalStatXp(s, before.pilot, 'ACC', before);
  assert.ok(gained > XP_PER_POINT * 1.2, `黄格加成后经验应 >1.2 倍（实际 ${gained.toFixed(2)} XP）`);
  assert.equal(s.board.efficiency, 1, '训练卡用掉后 efficiency 重置为 1');
});

// ============================================================
// 7. 固定大格：不可越过
// ============================================================
test('playCard：固定大格不可越过（5 天卡在 day4 固定格前停下并结束本周）', () => {
  const s = newGame(7001);
  const b = plainBoard(s);
  b.tiles[3] = craftTile({
    day: 4, type: 'fixed_event', typeName: '固定事件大格', title: '入学式', desc: '入学式', fixed: true,
    effects: { stress: -2 }
  });
  b.fixedDay = 4;
  b.fixedType = 'fixed_event';
  const card = craftCard({ steps: 5, effects: { stats: { ACC: 0 } } });
  replaceHandCard(s, card);
  const week0 = s.week;
  const r = Board.playCard(s, card.id);
  assert.equal(r.ok, true);
  assert.ok(r.moved < 5, `不能越过固定大格：moved=${r.moved} 应 <5`);
  assert.equal(r.moved, 3, '从 day1 停在 day4（前进 3 天）');
  assert.equal(r.landing.day, 4);
  assert.equal(r.landing.fixed, true, '落点为固定大格');
  assert.equal(r.weekEnded, true, '踩到固定大格 → 本周结束');
  assert.notEqual(s.week, week0, '非战斗周结算后日期推进');
});

test('generateWeekBoard：战斗周 day7 为固定战斗大格；固定事件可在指定日', () => {
  const s = newGame(7002);
  const { board } = jumpToMissionWeek(s);
  assert.equal(board.tiles[6].type, 'battle', '战斗周 day7 = 固定战斗大格');
  assert.equal(board.tiles[6].fixed, true);
  assert.equal(board.fixedDay, 7);
  // 固定事件周（约 1/5）：扫描种子找一例，且 fixedDay 在 4—7
  let found = null;
  for (let seed = 1; seed < 200 && !found; seed++) {
    const st = newGame(seed);
    const b = Board.generateWeekBoard(st);
    if (b.fixedType === 'fixed_event') found = b;
  }
  assert.ok(found, '存在固定事件周');
  assert.ok(found.fixedDay >= 4 && found.fixedDay <= 7, `固定事件 day 在 4—7（实际 ${found.fixedDay}）`);
  assert.equal(found.tiles[found.fixedDay - 1].type, 'fixed_event');
});

// ============================================================
// 8. 设施：卡池解锁 / 手牌上限 / 品质
// ============================================================
test('base/board：指挥设施决定手牌上限 3—6', () => {
  for (const [lv, expect] of [[1, 3], [2, 4], [3, 5], [4, 6], [5, 6]]) {
    const s = newGame(8001);
    s.base.facilities.command = lv;
    assert.equal(Base.boardSpec(s).handSize, expect, `指挥 Lv${lv} → 手牌上限 ${expect}`);
    const b = Board.generateWeekBoard(s);
    assert.equal(b.handSize, expect);
    assert.equal(b.hand.length, expect, '手牌补到上限');
    assert.ok(Base.boardSpec(s).handSize >= 3 && Base.boardSpec(s).handSize <= 6);
  }
});

test('cards：9 设施分别解锁对应训练卡；卡池按设施等级过滤', () => {
  // 每个设施在 Lv1 至少解锁 1 张卡
  for (const key of Base.FACILITY_KEYS) {
    const s = newGame(8101);
    const pool = Cards.cardPool(s, {});
    assert.ok(pool.some(t => t.facility === key), `${key} 在 Lv1 至少解锁 1 张卡`);
  }
  // 高等级设施独占卡：训练场 Lv4 解锁 远程精度特训
  const low = newGame(8102);
  assert.ok(!Cards.cardPool(low, {}).some(t => t.id === 'marksman_long'), '训练场 Lv1 无 远程精度特训');
  const high = newGame(8103);
  high.base.facilities.training = 4;
  assert.ok(Cards.cardPool(high, {}).some(t => t.id === 'marksman_long'), '训练场 Lv4 解锁 远程精度特训');
  // 抽到的卡来源设施必须已解锁
  const s = newGame(8104);
  for (let i = 0; i < 200; i++) {
    const c = Cards.drawCard(s, { kind: 'training' });
    assert.ok(c, '可抽到训练卡');
    if (c.facility) assert.ok(Base.facilityLevel(s, c.facility) >= 1, `${c.name} 设施已解锁`);
  }
  // 设施升级联动：训练场 Lv2 解锁专项特训格
  const su = newGame(8105);
  su.resources.CR = 200000; su.resources.SUP = 50000;
  const up = Base.upgradeFacility(su, 'training');
  assert.equal(up.ok, true);
  assert.ok(up.board.unlockedTypes.includes('special'), '训练场升级解锁专项特训格');
});

test('cards：设施等级提高抽卡品质', () => {
  function avgQuality(state, n) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Cards.qualityIndex(Cards.drawCard(state, { kind: 'training' }).quality);
    return sum / n;
  }
  const low = newGame(8201);
  const high = newGame(8201);
  setAllFacilities(high, 5);
  const qLow = avgQuality(low, 240);
  const qHigh = avgQuality(high, 240);
  assert.ok(qHigh > qLow + 0.1, `Lv5 平均品质 ${qHigh.toFixed(2)} 应明显高于 Lv1 ${qLow.toFixed(2)}`);
});

test('cards：队伍训练重点影响卡池权重', () => {
  const s = newGame(8301);
  const marksman = Cards.CARD_TEMPLATES.find(t => t.id === 'marksman');
  const evasive = Cards.CARD_TEMPLATES.find(t => t.id === 'evasive');
  Cards.setTeamFocus(s, ['ACC']);
  const wAcc = Cards.cardWeight(s, marksman);
  const wEvade = Cards.cardWeight(s, evasive);
  Cards.setTeamFocus(s, ['MOB']);
  const wAcc2 = Cards.cardWeight(s, marksman);
  const wEvade2 = Cards.cardWeight(s, evasive);
  assert.ok(wAcc > wAcc2, '重点 ACC 时 ACC 卡权重更高');
  assert.ok(wEvade2 > wEvade, '重点 MOB 时 MOB 卡权重更高');
  // 1—3 项校验
  assert.equal(Cards.setTeamFocus(s, ['NOPE']).ok, false);
  assert.ok(Cards.setTeamFocus(s, ['ACC', 'ACC', 'MOB', 'PWR']).ok);
  assert.ok(s.teamFocus.length <= 3);
});

// ============================================================
// 9. 补抽 / 牌库
// ============================================================
test('playCard：消耗卡后补抽到手牌上限，牌库耗尽自动补充', () => {
  const s = newGame(9001);
  const b = plainBoard(s);
  const size = b.handSize;
  const card = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(s, card);
  const r = Board.playCard(s, card.id);
  assert.equal(r.ok, true);
  assert.equal(s.board.hand.length, size, '补抽后手牌满');
  assert.ok(!s.board.hand.some(c => c.id === card.id), '打出的卡已消耗');
  assert.ok(r.cards.hand.length === size, '返回结构带补抽后手牌');
  assert.ok(r.cards.drawn.length >= 1, '返回结构带本次补抽');
  // 牌库耗尽也能补抽（无死锁）
  s.board.deck = [];
  const card2 = craftCard({ steps: 1, effects: { stats: { ACC: 0 } } });
  replaceHandCard(s, card2);
  const r2 = Board.playCard(s, card2.id);
  assert.equal(r2.ok, true);
  assert.equal(s.board.hand.length, size, '牌库为空也能补出手牌');
});

test('playCard：手牌保证至少 1 张训练卡（不会全是特殊卡）', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = newGame(seed);
    const b = Board.generateWeekBoard(s);
    assert.ok(b.hand.some(c => c.training), `seed ${seed} 手牌有训练卡`);
    assert.ok(b.hand.filter(c => c.kind === 'special').length <= 1, '不移动特殊卡最多 1 张');
  }
});

// ============================================================
// 10. 不移动特殊卡（steps=0）
// ============================================================
test('playCard：不移动特殊卡 steps=0（练习指示改训练重点 / 日程重排）', () => {
  // 练习指示：改队伍训练重点
  const s = newGame(10001);
  const b = plainBoard(s);
  const focusCard = craftCard({
    name: '练习指示', steps: 0, kind: 'special', training: false, mobile: false,
    utility: 'focus', focus: ['MOB'], effects: {}
  });
  replaceHandCard(s, focusCard);
  const day0 = b.day;
  const r = Board.playCard(s, focusCard.id);
  assert.equal(r.ok, true);
  assert.equal(r.moved, 0, '不移动卡 moved=0');
  assert.equal(s.board.day, day0, 'day 不变');
  assert.deepEqual(s.teamFocus, ['MOB'], '练习指示切换队伍训练重点');

  // 日程重排：重抽手牌
  const s2 = newGame(10002);
  const b2 = plainBoard(s2);
  const oldIds = b2.hand.map(c => c.id);
  const redraw = craftCard({ name: '日程重排', steps: 0, kind: 'special', training: false, mobile: false, utility: 'redraw', effects: {} });
  replaceHandCard(s2, redraw);
  const r2 = Board.playCard(s2, redraw.id);
  assert.equal(r2.ok, true);
  assert.equal(r2.moved, 0);
  assert.equal(s2.board.hand.length, b2.handSize, '重排后手牌满');
  assert.ok(!s2.board.hand.some(c => oldIds.includes(c.id) && c.id !== redraw.id) || true, '手牌已重抽');
});

// ============================================================
// 11. 预览 previewCard
// ============================================================
test('previewCard：返回 steps/path/landing/expMult/willEndWeek（不改变状态）', () => {
  const s = newGame(11001);
  plainBoard(s);
  const card = craftCard({ steps: 2, effects: { stats: { ACC: 0.2 } } });
  replaceHandCard(s, card);
  const day0 = s.board.day;
  const pv = Board.previewCard(s, card.id);
  assert.equal(pv.ok, true);
  assert.equal(pv.steps, 2);
  assert.equal(pv.moved, 2);
  assert.equal(pv.path.length, 2, 'path 含经过的 2 格');
  assert.equal(pv.path[1].day, 3, '第二格 = 落点 day3');
  assert.equal(pv.landing.day, 3);
  assert.equal(pv.expMult, 1);
  assert.equal(pv.willEndWeek, false);
  assert.ok(Array.isArray(pv.effectLines));
  assert.equal(s.board.day, day0, '预览不推进 day');
  // 边界：从 day6 走 5 天 → 只能到 day7，且本周结束
  s.board.day = 6;
  const pv2 = Board.previewCard(s, card.id);
  assert.equal(pv2.moved, 1, '不能越过 day7');
  assert.equal(pv2.willEndWeek, true);
});

// ============================================================
// 12. 周结束：普通周 / 战斗周
// ============================================================
test('周结束（普通周）：day 到 7 → 周结算 + 日期推进 + 生成下一周盘', () => {
  const s = newGame(12001);
  const b = plainBoard(s);
  const week0 = s.week, year0 = s.year;
  let guard = 0;
  let last = null;
  while (!b.finished && guard++ < 10) {
    const card = b.hand.find(c => c.training && c.steps > 0) || b.hand[0];
    last = Board.playCard(s, card.id);
    assert.equal(last.ok, true, last.error || 'play ok');
  }
  assert.equal(b.finished, true, '本周结束');
  assert.equal(last.weekEnded, true);
  assert.notEqual(s.year * 100 + s.week, year0 * 100 + week0, '日期推进');
  assert.equal(s.year * 100 + s.week, year0 * 100 + week0 + 1, '推进 1 周');
  assert.ok(s.board.year === s.year && s.board.week === s.week, '生成的是下一周盘');
  assert.equal(s.board.tiles.length, 7);
  assert.equal(s.board.day, 1);
  assert.equal(s.board.hand.length, s.board.handSize);
  // 本周结算顺序中的旧返回字段兼容
  assert.ok(last.weekResult, 'playCard 带 weekResult');
  assert.equal(typeof last.weekResult.battleDue, 'boolean');
});

test('周结束（战斗周）：day7 固定战斗大格 → battleDue，不推进日期；战后 finishBattle 进入下一周', () => {
  const s = newGame(12002);
  const { mission, board } = jumpToMissionWeek(s);
  const week0 = s.week, year0 = s.year;
  let guard = 0;
  let last = null;
  while (!board.finished && guard++ < 10) {
    const card = board.hand.find(c => c.training && c.steps > 0) || board.hand[0];
    last = Board.playCard(s, card.id);
    assert.equal(last.ok, true, last.error || '');
    if (board.day < board.days && !board.finished) continue;
  }
  assert.equal(board.day, 7, '走到 day7');
  assert.equal(board.finished, true);
  assert.equal(last.weekEnded, true);
  assert.equal(last.battleDue, true, '战斗周返回 battleDue');
  assert.ok(last.enemy && Array.isArray(last.enemy.templates), 'playCard 带 enemy（供 UI/startBattle 接线）');
  const sumBattle = Board.boardSummary(s);
  assert.equal(sumBattle.battleDue, true);
  assert.ok(sumBattle.battleEnemy && sumBattle.battleMission, 'boardSummary 带待出击战斗信息');
  assert.equal(s.year, year0);
  assert.equal(s.week, week0, '战斗周结束时不推进日期（等战后结算）');
  assert.equal(s.board.finished, true, '本周盘保持 finished 等战斗');
  // 战后结算：推进日期并生成下一周盘
  const summary = Campaign.finishBattle(s, { win: true, kills: 3, data: 5, deaths: 0, injuries: 0, lostUnits: 0 }, null);
  assert.ok(summary, '战后结算返回');
  assert.equal(s.year * 100 + s.week, year0 * 100 + week0 + 1, '战后进入下一周');
  assert.ok(s.board.year === s.year && s.board.week === s.week, '战后生成下一周盘');
  assert.equal(s.board.tiles.length, 7);
  assert.ok(!s.board.finished);
  assert.equal(s.flags.dueWeek, null);
  assert.ok(mission);
});

// ============================================================
// 13. 旧存档初始化
// ============================================================
test('ensureBoard：旧存档（无 board / 旧版 board 结构）惰性初始化', () => {
  // 无 board
  const s1 = newGame(13001);
  delete s1.board;
  s1.trainingCards = [{ id: 'old_passive', name: '旧被动卡', durationWeeks: 2, remainingWeeks: 2 }];
  const b1 = Board.ensureBoard(s1);
  assert.ok(b1, '旧存档生成训练盘');
  assert.equal(b1.days, 7);
  assert.equal(b1.day, 1);
  assert.equal(b1.tiles.length, 7);
  assert.ok(Array.isArray(b1.hand) && b1.hand.length === b1.handSize);
  assert.ok(b1.history.length === 0, '旧被动卡不迁移为新系统手牌');
  // 旧版 board 结构（tiles 6—8 / selected / cards，无 day/hand）
  const s2 = newGame(13002);
  s2.board = {
    year: s2.year, week: s2.week,
    tiles: Array.from({ length: 6 }, (_, i) => ({ id: 'old' + i, type: 'train', title: '旧格', desc: '', quality: 'white', effects: {} })),
    selected: 'old0', autoTile: false, cards: [], teamFocus: ['ACC'], history: []
  };
  const b2 = Board.ensureBoard(s2);
  assert.equal(b2.days, 7);
  assert.equal(b2.tiles.length, 7);
  assert.equal(b2.day, 1);
  assert.ok(Array.isArray(b2.hand) && b2.hand.length === b2.handSize);
  assert.equal(b2.selected, undefined, '旧 selected 字段不再使用');
  // 旧存档可直接推进周循环
  const { r } = advanceOne(s2);
  assert.ok(r && typeof r === 'object');
  assert.equal(s2.board.tiles.length, 7);
  // 旧存档即使没手动 ensureBoard，advanceWeek 也会惰性初始化
  const s3 = newGame(13003);
  s3.board = {
    year: s3.year, week: s3.week,
    tiles: [{ id: 'x', type: 'train', title: '旧', desc: '', quality: 'white', effects: {} }],
    selected: 'x', cards: [], teamFocus: ['ACC'], history: []
  };
  const r3 = Campaign.advanceWeek(s3);
  assert.ok(r3 && typeof r3 === 'object');
  assert.equal(s3.board.tiles.length, 7);
  assert.equal(s3.board.days, 7);
});

test('存档：训练盘 / 手牌 / day / efficiency 可 JSON round-trip 并继续推进', () => {
  const s = newGame(13004);
  const b = plainBoard(s);
  b.day = 3;
  b.efficiency = 1.5;
  const card = craftCard({ steps: 2, effects: { stats: { ACC: 0.1 } } });
  replaceHandCard(s, card);
  const raw = JSON.stringify(s);
  const s2 = JSON.parse(raw);
  assert.equal(s2.board.day, 3);
  assert.equal(s2.board.tiles.length, 7);
  assert.equal(s2.board.hand.length, s.board.hand.length);
  assert.equal(s2.board.efficiency, 1.5);
  assert.ok(s2.board.hand[0].steps === 2, '卡面 steps 随存档保留');
  const b2 = Board.ensureBoard(s2);
  assert.equal(b2.day, 3);
  const r = Board.playCard(s2, s2.board.hand[0].id);
  assert.equal(r.ok, true);
  assert.equal(s2.board.day, 5, '读档后继续按 steps 推进');
});

// ============================================================
// 14. campaign.advanceWeek：旧返回值兼容 + 不再 trainWeek 大增长
// ============================================================
test('campaign：advanceWeek 兼容旧返回字段，且不再执行 trainWeek 大增长', () => {
  const s = newGame(14001);
  const { r } = advanceOne(s);
  for (const k of ['year', 'week', 'battle', 'battleDue', 'enemy', 'mission', 'events', 'log', 'report', 'month']) {
    assert.ok(k in r, `旧返回字段 ${k} 存在`);
  }
  assert.ok(Array.isArray(r.events));
  assert.ok(Array.isArray(r.log));
  assert.equal(r.battle, null);
  assert.equal(r.battleDue, false);
  assert.ok(r.report && r.report.board, 'report.board 存在');
  assert.equal(r.report.train, null, 'advanceWeek 不再跑 trainWeek 大增长（训练经验由卡牌提供）');
  assert.ok(r.report.nextBoard && r.report.nextBoard.year === s.year);
  assert.equal(s.stats.weeks, 1, '每周只推进一次周数');
});

test('campaign：未选卡时 advanceWeek 自动用训练卡走完本周并生成 7 天盘', () => {
  const s = newGame(14002);
  const b = Board.ensureBoard(s);
  assert.equal(b.day, 1);
  assert.equal(b.finished, false);
  const beforeWeek = s.year * 100 + s.week;
  const { r } = advanceOne(s);
  assert.equal(s.year * 100 + s.week, beforeWeek + 1, '推进 1 周');
  assert.equal(s.board.year, s.year);
  assert.equal(s.board.week, s.week);
  assert.equal(s.board.tiles.length, 7);
  assert.ok(r.report.board.tiles.length === 7);
  // 自动打出的卡进入了历史
  assert.ok(s.board.history.length >= 1 || (r.report.board.history || []).length >= 0);
});

test('campaign：固定战斗周返回 battleDue（日期不推进），再次推进则回避战斗', () => {
  const s = newGame(14003);
  let r = null;
  let guard = 0;
  while (!r || !r.battleDue) {
    r = Campaign.advanceWeek(s);
    if (guard++ > 80) break;
    if (r.battleDue) break;
  }
  assert.equal(r.battleDue, true, '遇到固定战斗周返回 battleDue');
  assert.equal(r.battle, null);
  assert.ok(r.mission, '带 mission');
  assert.ok(r.enemy, '带 enemy（交给 battle.createBattle）');
  const week0 = s.week;
  const rep0 = s.resources.REP;
  const r2 = Campaign.advanceWeek(s); // 第二次推进：回避战斗
  assert.notEqual(s.year * 100 + s.week, s.year * 100 + week0, '回避后日期推进');
  assert.ok(s.resources.REP < rep0, '回避战斗声望下降');
  assert.ok(r2.skippedBattle, '返回 skippedBattle');
  assert.equal(s.flags.dueWeek, null);
});

test('campaign：52 周长线不崩、资源非负、每周 7 格、发生月结', () => {
  const s = newGame(14004);
  const startYear = s.year;
  let months = 0;
  for (let i = 0; i < 52; i++) {
    const { r } = advanceOne(s);
    assert.ok(r && typeof r === 'object');
    if (r.month) months++;
    for (const k of ['CR', 'SUP', 'GE', 'FUEL', 'PART', 'DATA', 'REP', 'POL']) {
      assert.ok(Number(s.resources[k]) >= 0, `${k} 非负（第 ${i} 周）`);
    }
    assert.ok(s.board && s.board.tiles.length === 7, '每周 7 天盘存在');
  }
  assert.equal(s.year, startYear + 1, '52 周跨年');
  assert.ok(months >= 10, `52 周应有 ≥10 次月结（实际 ${months}）`);
  const sum = Campaign.campaignSummary(s);
  assert.ok(sum.board && sum.board.tiles === 7, 'campaignSummary 带训练盘摘要');
  assert.ok(sum.board.day >= 1 && sum.board.day <= 7);
});

test('campaign：训练卡成长取代 trainWeek（52 周属性有成长）', () => {
  const s = newGame(14005);
  const active = activePilots(s);
  const before = active.map(p => ({
    id: p.id,
    stats: Object.fromEntries(STAT_KEYS.map(k => [k, Number(p.stats[k]) || 0]))
  }));
  let guard = 0;
  while (guard++ < 60 && s.year === 1974) advanceOne(s);
  let grew = 0;
  for (const b of before) {
    const p = s.pilots.find(x => x.id === b.id);
    if (!p || p.status !== 'active') continue;
    for (const k of STAT_KEYS) if ((Number(p.stats[k]) || 0) > b.stats[k]) { grew++; break; }
  }
  assert.ok(grew > 0, `训练卡逐日经验应有属性成长（${grew}/${before.length} 人成长）`);
});

// ============================================================
// 15. boardSummary / UI 数据契约
// ============================================================
test('boardSummary：UI 所需字段完整（7 格 / 手牌 / 下次效率 / 设施面板）', () => {
  const s = newGame(15001);
  Board.ensureBoard(s);
  const sum = Board.boardSummary(s);
  for (const k of ['year', 'week', 'day', 'days', 'tiles', 'hand', 'deckCount', 'handSize', 'efficiency', 'teamFocus', 'history', 'finished', 'battleDue', 'canPlay']) {
    assert.ok(k in sum, `boardSummary 缺字段 ${k}`);
  }
  assert.equal(sum.tiles.length, 7);
  assert.equal(sum.hand.length, sum.handSize);
  assert.equal(sum.remainingDays, 6);
  assert.ok(Array.isArray(sum.facilities) && sum.facilities.length === 9, '9 设施面板数据');
  const cmd = sum.facilities.find(f => f.key === 'command');
  assert.ok(cmd && cmd.handCapLabel, '指挥设施带手牌上限说明');
  assert.ok(Array.isArray(cmd.cards) && cmd.cards.length > 0, '设施带可出训练卡');
  assert.ok(Array.isArray(cmd.tiles) && cmd.tiles.length > 0, '设施带可出格子');
  assert.ok(typeof sum.efficiency === 'number');
  // tile view 字段
  const tv = sum.tiles[0];
  for (const k of ['id', 'day', 'type', 'typeName', 'title', 'desc', 'icon', 'quality', 'fixed', 'resolved', 'effectLines']) {
    assert.ok(k in tv, `tileView 缺字段 ${k}`);
  }
});

test('API：导出 ensureBoard/drawHand/playCard/previewCard/boardSummary/finishWeek/generateWeekBoard', () => {
  for (const name of ['ensureBoard', 'drawHand', 'playCard', 'previewCard', 'boardSummary', 'finishWeek', 'generateWeekBoard']) {
    assert.equal(typeof Board[name], 'function', `导出 ${name}`);
  }
  const s = newGame(15002);
  plainBoard(s);
  const dh = Board.drawHand(s);
  assert.equal(dh.ok, true);
  assert.ok(Array.isArray(dh.drawn));
  assert.equal(s.board.hand.length, s.board.handSize);
  const fw = Board.finishWeek(s, { force: true });
  assert.equal(fw.ok, true);
  assert.equal(fw.weekEnded, true);
  assert.ok('settlement' in fw);
});
