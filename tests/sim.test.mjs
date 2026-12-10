// 模拟层测试：周循环 / 训练 / 基地 / 科技 / 编成（node:test，纯逻辑）
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { newGame, teamGrade, unitStats, saveGame, loadGame } from '../js/core/state.js';
import { SEATS, STAT_KEYS, RES_KEYS } from '../js/core/util.js';
import { DATA } from '../js/data/index.js';

import * as Campaign from '../js/sim/campaign.js';
import * as Training from '../js/sim/training.js';
import * as Base from '../js/sim/base.js';
import * as Tech from '../js/sim/tech.js';
import * as Mecha from '../js/sim/mecha.js';

// 推进一周；遇到固定赛事则用“胜利”结果走战后结算，避免卡在战斗周
function advanceOne(state, battleResult = { win: true, kills: 3, data: 6, deaths: 0, injuries: 0, lostUnits: 0 }) {
  const r = Campaign.advanceWeek(state);
  let summary = null;
  if (r && (r.battleDue || r.battle)) {
    summary = Campaign.finishBattle(state, { ...battleResult, grade: (r.mission && r.mission.grade) || battleResult.grade }, r.battle);
  }
  return { r, summary };
}

function aliveUnits(state) {
  return (state.units || []).filter(u => u && u.status !== 'destroyed');
}

test('newGame：12 单位 / 12 机师 / 9 席 + 3 预备 / 8 资源', () => {
  const s = newGame(12345);
  assert.equal(s.units.length, 12);
  assert.equal(s.pilots.length, 12);
  assert.equal(SEATS.filter(k => s.seats[k]).length, 9);
  assert.equal(s.reserves.length, 3);
  for (const k of RES_KEYS) assert.ok(Number.isFinite(s.resources[k]), `${k} 存在`);
  for (const k of RES_KEYS) assert.ok(s.resources[k] >= 0, `${k} 非负`);
  assert.ok(Object.keys(s.tech.nodes).length >= 18, '科技节点 >=18');
  const tg = teamGrade(s);
  assert.ok(tg.label && tg.filled === 9, '团队等级可计算且 9 席满');
  for (const seat of SEATS) {
    const u = s.units.find(x => x.id === s.seats[seat]);
    const st = unitStats(s, u);
    for (const k of STAT_KEYS) assert.ok(st[k] >= 0 && st[k] <= 20, `${seat} ${k} 在 0—20`);
  }
});

test('campaign：推进 52 周不崩、资源非负、单位仍 12、日期前进一年', () => {
  const s = newGame(20241207);
  const startYear = s.year;
  for (let i = 0; i < 52; i++) {
    const { r } = advanceOne(s);
    assert.ok(r && typeof r === 'object', 'advanceWeek 返回对象');
    for (const k of RES_KEYS) assert.ok(s.resources[k] >= 0, `${k} 非负（第 ${i} 周）`);
    assert.ok(s.week >= 1 && s.week <= 52, '周号合法');
  }
  assert.equal(aliveUnits(s).length, 12, '无损失时 12 单位');
  assert.equal(s.units.length, 12, '单位数组仍 12');
  assert.equal(s.year, startYear + 1, '推进 52 周跨年');
  assert.ok(s.stats.weeks >= 52, '累计周数 >=52');
  assert.ok(Array.isArray(s.log) && s.log.length > 0, '有日志');
});

test('campaign：固定战斗日程按 front.battlesPerYear 生成并可结算', () => {
  const s = newGame(4242);
  const front = (DATA.fronts || []).find(f => f.id === s.frontId);
  assert.ok(front, '有当前战线');
  const next = Campaign.nextBattleWeek(s);
  assert.ok(next, '有下一场固定赛事');
  assert.ok(next.week >= 1 && next.week <= 52);
  assert.ok(['S', 'A', 'B', 'C'].includes(next.grade));
  assert.equal(next.scale_enemy, 12, '敌方固定 12 单位');

  // 强制推进到战斗周并结算
  let guard = 0;
  let summary = null;
  while (!summary && guard++ < 60) {
    const { summary: sm } = advanceOne(s);
    summary = sm;
  }
  assert.ok(summary, '打了一场固定赛事');
  assert.ok(s.stats.battles >= 1, '战斗场次 +1');
  assert.ok(s.stats.kills >= 0);
  assert.ok(s.lastBattleWeek >= 0, '记录上一场战斗周');
});

test('campaign：chooseFront 校验与转移成本', () => {
  const s = newGame(11);
  const other = (DATA.fronts || []).find(f => f.id !== s.frontId);
  assert.ok(other, '有其它战线');
  const before = s.resources.CR;
  const r = Campaign.chooseFront(s, other.id);
  assert.equal(r.ok, true);
  assert.equal(s.frontId, other.id);
  assert.ok(s.resources.CR < before, '扣除转移资金');
  assert.equal(Campaign.chooseFront(s, 'FR-NOT-EXIST').ok, false);
});

test('campaign：随机事件返回数组，选择可结算并清除待处理', () => {
  const s = newGame(555);
  let found = 0;
  for (let i = 0; i < 52 && found === 0; i++) {
    const { r } = advanceOne(s);
    assert.ok(Array.isArray(r.events), 'events 是数组');
    if (r.events.length) {
      found = r.events.length;
      const ev = r.events[0];
      const res = Campaign.chooseEvent(s, ev.id, 0);
      assert.equal(res.ok, true, '事件可结算');
      assert.ok(!s.pendingEvents.includes(ev.id), 'pendingEvents 已清除');
      assert.ok(s.flags['event_' + ev.id] === true, '事件 flag 已写入');
    }
  }
  // 即便随机没触发，也直接验证数据里第一个事件的结算路径
  if (!found) {
    const ev = (DATA.events || [])[0];
    assert.ok(ev, '数据里有事件');
    const res = Campaign.chooseEvent(s, ev.id, 0);
    assert.equal(res.ok, true);
  }
});

test('training：训练有成长、经验增加、不越软上限', () => {
  const s = newGame(777);
  const active = s.pilots.filter(p => p.status === 'active');
  const before = active.map(p => ({ id: p.id, stats: { ...p.stats }, exp: p.exp || 0 }));
  for (let i = 0; i < 8; i++) Training.trainWeek(s);
  const after = s.pilots.filter(p => p.status === 'active');
  let grew = 0;
  for (const b of before) {
    const p = after.find(x => x.id === b.id);
    if (!p) continue;
    for (const k of STAT_KEYS) if (p.stats[k] > b.stats[k]) grew++;
  }
  assert.ok(grew > 0, '8 周内属性有成长');
  assert.ok(after.some(p => (p.exp || 0) > 0), '训练经验增加');
  for (const p of after) {
    for (const k of STAT_KEYS) {
      const cap = Training.softCapFor(p, k);
      assert.ok(p.stats[k] <= cap, `${k} 不超过软上限 ${cap}`);
      assert.ok(p.stats[k] <= 20);
    }
  }
});

test('training：软上限 18/17/16 生效', () => {
  const s = newGame(888);
  const p = s.pilots.find(x => x.status === 'active');
  assert.ok(p);
  Training.setFocus(s, p.id, ['ACC']);
  p.stats.ACC = 17;
  p.fatigue = 0; p.stress = 0;
  for (let i = 0; i < 60; i++) { p.fatigue = 0; Training.trainWeek(s); }
  assert.ok(p.stats.ACC <= 18, '主倾向软上限 18');
  Training.setFocus(s, p.id, ['ACC', 'MOB']);
  p.stats.MOB = 16;
  for (let i = 0; i < 60; i++) { p.fatigue = 0; Training.trainWeek(s); }
  assert.ok(p.stats.MOB <= 17, '副倾向软上限 17');
  p.stats.RNG = 15;
  for (let i = 0; i < 60; i++) { p.fatigue = 0; Training.trainWeek(s); }
  assert.ok(p.stats.RNG <= 16, '非倾向软上限 16');
});

test('training：高强度疲劳会强制休整，restPilot 可主动休整', () => {
  const s = newGame(999);
  const p = s.pilots.find(x => x.status === 'active');
  p.fatigue = 95;
  Training.trainWeek(s);
  assert.ok(p.fatigue < 95, '强制休整降低疲劳');
  assert.ok(p.restRequested !== true);
  p.fatigue = 50;
  const r = Training.restPilot(s, p.id);
  assert.equal(r.ok, true);
  Training.trainWeek(s);
  assert.ok(p.fatigue < 50, '手动休整降低疲劳');
});

test('training：setFocus 校验（1—3 项、去重、非法返回 false）', () => {
  const s = newGame(1010);
  const p = s.pilots[0];
  assert.equal(Training.setFocus(s, p.id, ['ACC', 'MOB']).ok, true);
  assert.deepEqual(p.focus, ['ACC', 'MOB']);
  assert.equal(Training.setFocus(s, p.id, ['ACC', 'ACC', 'PWR', 'CMD']).ok, true);
  assert.equal(p.focus.length, 3, '最多 3 项');
  assert.equal(Training.setFocus(s, p.id, ['NOPE']).ok, false);
  assert.equal(Training.setFocus(s, 'no-such-pilot', ['ACC']).ok, false);
});

test('base：月收入/支出结算，资源变化且非负', () => {
  const s = newGame(1212);
  const inc = Base.monthlyIncome(s);
  const exp = Base.monthlyExpense(s);
  assert.ok(inc.total > 0, '月收入 > 0');
  assert.ok(exp.total > 0, '月支出 > 0');
  const before = s.resources.CR;
  const tick = Base.resourceTick(s);
  assert.ok(Number.isFinite(tick.net));
  assert.ok(s.resources.CR >= 0);
  assert.notEqual(s.resources.CR, before, '资金结算后变化');
  for (const k of RES_KEYS) assert.ok(s.resources[k] >= 0);
});

test('base：升级设施扣款、等级 +1；资源不足/前置不足时报错', () => {
  const s = newGame(1313);
  s.resources.CR = 20000;
  s.resources.SUP = 5000;
  const beforeLevel = s.base.facilities.training;
  const beforeCR = s.resources.CR;
  const r = Base.upgradeFacility(s, 'training');
  assert.equal(r.ok, true);
  assert.equal(s.base.facilities.training, beforeLevel + 1);
  assert.ok(s.resources.CR < beforeCR, '扣除升级资金');
  assert.equal(Base.upgradeFacility(s, 'no-such').ok, false);
  // 资金不足：清空 CR 后升级失败
  s.resources.CR = 0;
  assert.equal(Base.upgradeFacility(s, 'medical').ok, false);
  // 物资不足：清空 SUP 后升级失败
  s.resources.CR = 20000;
  s.resources.SUP = 0;
  assert.equal(Base.upgradeFacility(s, 'medical').ok, false);
});

test('base：repairTick 修复机体并治疗伤员', () => {
  const s = newGame(1414);
  const u = s.units[0];
  u.hp = Math.floor(u.maxHp / 3);
  u.status = 'repair';
  u.repairWeeks = 3;
  const p = s.pilots[0];
  p.status = 'injured';
  p.injuryWeeks = 2;
  for (let i = 0; i < 20; i++) Base.repairTick(s);
  assert.ok(u.hp >= u.maxHp, '机体修复完成');
  assert.equal(u.status, 'ready');
  assert.equal(p.injuryWeeks, 0, '伤员康复');
  assert.equal(p.status, 'active');
});

test('tech：NPC 按年份推进（1975 年解锁新机体）', () => {
  const s = newGame(1515);
  const initialUnlocked = Object.values(s.tech.nodes).filter(n => n.unlocked).length;
  assert.ok(initialUnlocked >= 1, '1974 已有初始机体解锁');
  for (let i = 0; i < 52; i++) advanceOne(s);
  const unlockedAfter = Object.entries(s.tech.nodes).filter(([, n]) => n.unlocked);
  assert.ok(unlockedAfter.length > initialUnlocked, '一年后有新科技解锁');
  const byId = new Map((DATA.mecha || []).map(m => [m.id, m]));
  for (const [id, n] of unlockedAfter) {
    const m = byId.get(id);
    assert.ok(m, `${id} 是机体节点`);
    assert.ok(n.progress >= 0 && n.progress <= 100);
    // NPC 解锁不应早于服役年 −3 年
    assert.ok(s.year >= Number(m.year) - 3, `${id} 未提前超过 3 年`);
  }
});

test('tech：accelerate 消耗 DATA 推进进度，unlockMecha 直接解锁', () => {
  const s = newGame(1616);
  const locked = (DATA.mecha || []).find(m => !s.tech.nodes[m.id] || !s.tech.nodes[m.id].unlocked);
  assert.ok(locked, '存在未解锁机体');
  s.resources.DATA = 500;
  s.research.points = 500;
  const r = Tech.accelerate(s, locked.id, 100);
  assert.equal(r.ok, true);
  assert.ok(r.progress > 0, '进度增加');
  assert.ok(s.resources.DATA < 500, '消耗数据');
  const r2 = Tech.unlockMecha(s, locked.id);
  assert.ok(r2.ok || s.tech.nodes[locked.id].unlocked, '可直接解锁');
  assert.equal(Tech.accelerate(s, 'NOPE', 10).ok, false);
});

test('mecha：createUnit / equipWeapon / assignSeat / autoAssign / unitPower', () => {
  const s = newGame(1717);
  const chassis = (DATA.mecha || []).find(m => m.id === 'F-4') || DATA.mecha[0];
  const unit = Mecha.createUnit(s, chassis.id, chassis.nation);
  assert.ok(unit, '创建单位成功');
  assert.equal(s.units.length, 13);
  assert.ok(unit.slots.length > 0, '有槽位');
  assert.ok(Mecha.unitPower(s, unit) > 0, '战力 > 0');

  // 换装：找同尺寸/类型兼容的武装
  const slot = unit.slots[0];
  const weapon = (DATA.weapons || []).find(w => w.size === slot.size && (w.type === slot.type || w.type === 'ANY')) || (DATA.weapons || [])[0];
  const eq = Mecha.equipWeapon(s, unit.id, slot.id, weapon.id);
  assert.ok(eq.ok || eq.reason, '换装有明确结果');
  assert.equal(Mecha.equipWeapon(s, unit.id, 'no-slot', weapon.id).ok, false);
  assert.equal(Mecha.equipWeapon(s, unit.id, slot.id, 'no-weapon').ok, false);

  // 编成：占 P1，原 P1 回预备
  const oldP1 = s.seats.P1;
  const as = Mecha.assignSeat(s, unit.id, 'P1');
  assert.equal(as.ok, true);
  assert.equal(s.seats.P1, unit.id);
  assert.ok(s.reserves.includes(oldP1) || oldP1 === unit.id, '原席位单位回预备');
  assert.equal(Mecha.assignSeat(s, unit.id, 'P99').ok, false);

  // 自动编成：9 席满、预备 >=3、全部上机单位有战力
  const auto = Mecha.autoAssign(s);
  assert.equal(auto.ok, true);
  assert.equal(SEATS.filter(k => s.seats[k]).length, 9, '9 席填满');
  assert.ok(s.reserves.length >= 3, '至少 3 预备');
  for (const k of SEATS) {
    const u = s.units.find(x => x.id === s.seats[k]);
    assert.ok(u, `${k} 有单位`);
    assert.ok(Mecha.unitPower(s, u) > 0);
  }
});

test('存档 round-trip：JSON 序列化后状态合法', () => {
  const s = newGame(31415);
  for (let i = 0; i < 6; i++) advanceOne(s);
  const raw = JSON.stringify(s);
  const s2 = JSON.parse(raw);
  assert.equal(s2.units.length, s.units.length);
  assert.equal(s2.pilots.length, s.pilots.length);
  assert.equal(s2.version, s.version);
  assert.equal(s2.year, s.year);
  assert.equal(s2.week, s.week);
  for (const k of RES_KEYS) assert.ok(Number.isFinite(s2.resources[k]) && s2.resources[k] >= 0);
  assert.equal(SEATS.filter(k => s2.seats[k]).length, 9);
  // 读档后可继续推进不崩
  const r = Campaign.advanceWeek(s2);
  assert.ok(r && typeof r === 'object');
  // Node 无 localStorage 时应安全返回 false/null
  if (typeof localStorage === 'undefined') {
    assert.equal(saveGame(s2), false);
    assert.equal(loadGame(), null);
  }
});
