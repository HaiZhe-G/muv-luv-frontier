// board v4：训练月（4 周 × 7 天 = 28 天）月盘 / 全年赛程 / 出卡进度保证 测试
// 只测纯逻辑（js/sim/board.js），不碰 DOM。
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from '../js/core/state.js';
import * as Board from '../js/sim/board.js';
import { settleWeek } from '../js/sim/campaign.js';

function freshState(seed = 20261212) {
  const s = newGame(seed);
  s.seed = seed;
  Board.generateWeekBoard(s);
  return s;
}

// 让手牌里所有卡都不能推进（steps=0 / mobile=false）
function poisonHand(state) {
  const b = state.board;
  for (const c of b.hand) { c.steps = 0; c.mobile = false; c.training = false; }
  return b;
}

test('trainingMonthOf：1 年 52 周 = 13 个训练月，每月 4 周 × 7 天 = 28 天', () => {
  for (let w = 1; w <= 52; w++) {
    const tm = Board.trainingMonthOf(w);
    assert.equal(tm.index, Math.floor((w - 1) / 4) + 1, `W${w} 月序号`);
    assert.equal(tm.startWeek, (tm.index - 1) * 4 + 1, `W${w} 月开始周`);
    assert.equal(tm.endWeek - tm.startWeek + 1, 4, `W${w} 每月 4 周`);
    assert.equal(tm.days, 28, `W${w} 每月 28 天`);
    assert.ok(tm.weekOfMonth >= 1 && tm.weekOfMonth <= 4);
  }
  assert.equal(Board.trainingMonthOf(1).index, 1);
  assert.equal(Board.trainingMonthOf(4).index, 1);
  assert.equal(Board.trainingMonthOf(5).index, 2);
  assert.equal(Board.trainingMonthOf(27).index, 7);
  assert.deepEqual([Board.trainingMonthOf(27).startWeek, Board.trainingMonthOf(27).endWeek], [25, 28]);
  assert.equal(Board.trainingMonthOf(52).index, 13);
});

test('monthPlan：当前训练月 = 4 周 × 7 天 = 28 格，当前周 7 个真实格，其余周 7 个预测格', () => {
  const s = freshState();
  s.week = 27;
  s.stats.weeks = 0;
  Board.generateWeekBoard(s);
  const m = Board.monthPlan(s);
  assert.ok(m, 'monthPlan 可用');
  assert.equal(m.index, 7);
  assert.equal(m.label, '训练月 7');
  assert.equal(m.weeksData.length, 4, '月盘 4 周');
  assert.equal(m.days, 28, '月盘 28 天');
  for (const w of m.weeksData) {
    assert.equal(w.days.length, 7, `W${w.week} 7 天`);
  }
  const total = m.weeksData.reduce((n, w) => n + w.days.length, 0);
  assert.equal(total, 28, '月盘合计 28 格');
  const cur = m.weeksData.find(w => w.current);
  assert.ok(cur, '存在当前周');
  assert.equal(cur.week, 27);
  assert.ok(cur.days.every(d => d.day >= 1 && d.day <= 7));
  // 当前周来自真实 board.tiles（有标题/类型/品质），不是占位
  assert.ok(cur.days.every(d => !d.placeholder), '当前周为真实日程格');
  assert.deepEqual(cur.days.map(d => d.day), [1, 2, 3, 4, 5, 6, 7]);
  // 其它周为预测/未进行占位
  for (const w of m.weeksData.filter(x => !x.current)) {
    assert.ok(w.days.every(d => d.placeholder || d.passed || d.type === 'past' || d.type === 'pre'), `W${w.week} 非当前周为占位/预测`);
  }
  // 28 天进度：W27 是本月第 3 周，day1 → 第 15/28 天
  assert.equal(m.dayOfMonth, 15);
  assert.equal(m.days, 28);
  assert.ok(Math.abs(m.progress - 15 / 28) < 0.001);
});

test('monthPlan：战役开始前的同月周标记为「未进行」而不是「已过」', () => {
  const s = freshState();
  s.year = 1974; s.week = 27; s.stats.weeks = 0; s.board = null;
  Board.generateWeekBoard(s);
  const m = Board.monthPlan(s);
  const w25 = m.weeksData.find(w => w.week === 25);
  const w26 = m.weeksData.find(w => w.week === 26);
  assert.equal(w25.pre, true, 'W25 战役开始前 → 未进行');
  assert.equal(w25.past, false);
  assert.equal(w26.pre, true);
  assert.ok(w25.days.every(d => d.type === 'pre'), '未进行的周所有日格为 pre 占位');
  // 已进行过的周才显示「已过」
  s.week = 30; s.stats.weeks = 3; s.board = null;
  Board.generateWeekBoard(s);
  const m2 = Board.monthPlan(s);
  const w29 = m2.weeksData.find(w => w.week === 29);
  assert.equal(w29.past, true, '进行过的 W29 → 已过');
  assert.equal(w29.pre, false);
});

test('monthPlan：战斗周固定大格在月盘里标记（D7 = 固定战斗大格）', () => {
  const s = freshState();
  const mission = (s.battleSchedule || []).find(x => x && !x.done) || null;
  assert.ok(mission, '新战役有固定作战日程');
  s.week = mission.week * 1;
  s.board = null;
  const b = Board.generateWeekBoard(s);
  assert.equal(b.tiles[6].type, 'battle', '战斗周 D7 为固定战斗大格');
  const m = Board.monthPlan(s);
  const cur = m.weeksData.find(w => w.current);
  assert.equal(cur.days[6].type, 'battle', '月盘当前周 D7 显示固定战斗大格');
  assert.equal(cur.days[6].fixed, true, '固定大格不可越过');
  assert.equal(cur.mission && cur.mission.week, mission.week, '当前周赛程任务可见');
});

test('yearSchedulePlan：全年 13 个训练月 / 52 周 / 当前周高亮 / 作战日程', () => {
  const s = freshState();
  s.week = 27;
  Board.generateWeekBoard(s);
  const y = Board.yearSchedulePlan(s);
  assert.ok(y);
  assert.equal(y.year, 1974);
  assert.equal(y.currentWeek, 27);
  assert.equal(y.months.length, 13, '13 个训练月');
  assert.equal(y.months.reduce((n, m) => n + m.weeks.length, 0), 52, '52 周');
  assert.ok(y.months.some(m => m.current && m.index === 7), '当前训练月标记');
  assert.equal(y.months.flatMap(m => m.weeks).filter(w => w.current).length, 1, '只有一个当前周');
  assert.ok(Array.isArray(y.missions), '作战日程列表');
  assert.equal(y.missions.length, (s.battleSchedule || []).length);
});

test('进度保证：整手牌都无法推进时自动补入保底训练卡（1 天），出卡仍能推进', () => {
  const s = freshState();
  const b = poisonHand(s);
  assert.ok(b.hand.every(c => c.steps === 0), '构造：整手牌 steps=0');
  const r = Board.drawHand(s);
  assert.ok(r.ok);
  const mobile = s.board.hand.filter(c => c.steps > 0);
  assert.ok(mobile.length >= 1, '补抽后至少有 1 张能推进天数的卡');
  assert.equal(s.board.hand.length <= s.board.handSize, true, '补入保底卡后不超手牌上限');
  const bail = mobile[0];
  assert.ok(bail.bailout || bail.steps === 1, '保底卡为 1 天训练卡');
  const day0 = s.board.day;
  const play = Board.playCard(s, bail.id);
  assert.ok(play.ok, '保底卡可打出');
  assert.ok(s.board.day > day0 || s.board.week !== b.week, '保底卡推进了日程');
});

test('ensureBoard：旧存档（无 month 字段）能补全训练月信息且不破坏手牌', () => {
  const s = freshState();
  delete s.board.monthIndex;
  delete s.board.monthWeek;
  delete s.board.monthDays;
  const b = Board.ensureBoard(s);
  assert.equal(b.monthIndex, Board.trainingMonthOf(s.week).index);
  assert.equal(b.monthWeek, Board.trainingMonthOf(s.week).weekOfMonth);
  assert.equal(b.monthDays, 28);
  const sm = Board.boardSummary(s);
  assert.equal(sm.monthIndex, b.monthIndex);
  assert.ok(sm.month && sm.month.weeksData.length === 4);
  assert.ok(sm.yearSchedule && sm.yearSchedule.months.length === 13);
  assert.equal(sm.monthDay, ((Board.trainingMonthOf(s.week).weekOfMonth - 1) * 7 + b.day));
});

test('出卡自然推进：一周 7 天结算、4 周（28 天）换月，不依赖推进按钮', () => {
  const s = freshState();
  s.year = 1974; s.week = 27; s.stats.weeks = 0; s.board = null;
  Board.generateWeekBoard(s);
  let guard = 0;
  const weekLog = [];
  let lastMonth = Board.monthPlan(s).index;
  while (s.week < 30 && guard++ < 30) {
    const before = { week: s.week, monthIndex: Board.monthPlan(s).index, monthDay: Board.monthPlan(s).dayOfMonth };
    const card = s.board.hand.find(c => c && c.steps > 0);
    assert.ok(card, '每周都有可推进的卡（不卡死）');
    const r = Board.playCard(s, card.id);
    assert.ok(r.ok);
    if (s.week !== before.week) {
      const m = Board.monthPlan(s);
      weekLog.push({ from: before.week, to: s.week, monthIndex: m.index, monthDay: m.dayOfMonth });
      lastMonth = m.index;
    }
  }
  assert.ok(weekLog.length >= 2, `出卡自然推进多个游戏周（实际 ${weekLog.length}）`);
  assert.ok(weekLog.every(w => w.to === w.from + 1), '每次周结算只 +1 周');
  assert.ok(weekLog.some(w => w.monthDay === 1), '跨月后训练月进度回到第 1 天');
  assert.equal(lastMonth, 8, 'W29 起进入训练月 8');
  assert.equal(Board.monthPlan(s).index, 8);
});

test('周结算沿用 campaign.settleWeek（28 天训练月与 4 周一次的月结对齐）', () => {
  const s = freshState();
  s.week = 28; s.board = null;
  Board.generateWeekBoard(s);
  const beforeWeek = s.week;
  const r = settleWeek(s, { skipBattle: true });
  assert.ok(r && r.weekEnded, 'settleWeek 正常返回');
  assert.equal(s.week, beforeWeek + 1, '周结算推进 1 周');
  assert.ok(r.month !== null && r.month !== undefined, 'W28（4 的倍数）触发月结');
  assert.equal(Board.trainingMonthOf(s.week).index, 8, 'W29 = 训练月 8（28 天后换月）');
  assert.ok(r.reportNextBoard, '结算后生成下一周盘');
});
