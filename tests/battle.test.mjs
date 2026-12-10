// ============================================================
// tests/battle.test.mjs — 战斗引擎单元/模拟测试（node:test）
// 运行：node --test tests/battle.test.mjs
// 使用自带 fixture state（不依赖 js/data 的数据内容；数据模块存在时自动走 DATA）
// 覆盖：createBattle / battleStep / autoBattle / battleLog 的接口与不变量，
//       200 场自动战斗的局数分布、同档胜率、HP/死亡非负、日志非空、确定性等。
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createBattle, battleStep, autoBattle, battleLog,
  BATTLE_CONST, R4_TABLE, currentHand, snapshot,
} from '../js/sim/battle.js';
// 真实 newGame（用于 Lead 要求的 1974 新兵基准校准；数据模块已就绪）
import { newGame } from '../js/core/state.js';

const SEATS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];

// ---------- fixture：12 机师（全 N=7，Δ=0）+ 12 台一代机（HP 170） ----------
function makePilot(i, n = 7) {
  const stats = {};
  for (const k of ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE']) stats[k] = n;
  const general = {};
  for (let g = 1; g <= 9; g++) general['G' + g] = n;
  return {
    id: 'p' + i,
    name: '卫士' + i,
    nation: ['US', 'SU', 'JP', 'EU'][i % 4],
    gender: i % 2 ? 'M' : 'F',
    age: 22,
    stats, general,
    personal: [], preferred: 'RANGED',
    stress: 0, fatigue: 0, injuryWeeks: 0,
    status: 'active', exp: 0, missions: 0, kills: 0,
    focus: ['ACC', 'MOB'], mechId: null, seat: null, bornYear: 1952, note: '',
  };
}

function makeUnit(i, hp = 170) {
  return {
    id: 'u' + i,
    chassisId: 'F-4',
    name: 'F-4 幽灵',
    nation: 'US',
    gen: 1,
    hp, maxHp: hp,
    stats: { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0 },
    traits: [],
    slots: [],
    status: 'ready',
    pilotId: 'p' + i,
    seat: null,
    repairWeeks: 0,
  };
}

function makeState(seed = 12345) {
  const pilots = [];
  const units = [];
  const seats = {};
  for (let i = 1; i <= 12; i++) pilots.push(makePilot(i));
  for (let i = 1; i <= 12; i++) units.push(makeUnit(i));
  SEATS.forEach((seat, i) => {
    seats[seat] = units[i].id;
    units[i].seat = seat;
    pilots[i].mechId = units[i].id;
    pilots[i].seat = seat;
  });
  return {
    version: 1, seed: seed >>> 0, rng: seed >>> 0,
    year: 1974, week: 27, frontId: 'FR-01',
    seats,
    reserves: [units[9].id, units[10].id, units[11].id],
    units, pilots,
    resources: { CR: 12000, SUP: 400, GE: 5, FUEL: 300, PART: 120, DATA: 0, REP: 50, POL: 50 },
    base: { facilities: {} },
    tech: { nodes: {}, dataByNation: {} },
    flags: {}, log: [],
    stats: { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 },
    battle: null, pendingEvents: [],
    settings: { autoBattle: true, fast: false }, tutorial: {},
  };
}

// 同档敌方模板：7 项 N=7、HP 170（与上面玩家侧完全同档，用于胜率校准）
// noScale：显式模板跳过战斗层年度缩放，保证「同档」严格对称
function makeEnemy(overrides = {}) {
  return {
    id: 'BETA-TEST',
    name: 'BETA 测试集群',
    gen: 1,
    hp: 170,
    noScale: true,
    stats: { ACC: 7, PWR: 7, MOB: 7, RNG: 7, SNS: 7, CMD: 7, EXE: 7 },
    ...overrides,
  };
}

function runBattle(seed, battleIndex = 0, enemy = makeEnemy()) {
  const state = makeState(seed);
  state.stats.battles = battleIndex;
  const battle = createBattle(state, enemy);
  const out = autoBattle(state, battle);
  return { state, battle, result: out.result, out };
}

// ============================================================
// 1. 结构 / 接口
// ============================================================
test('createBattle：双方各 12 单位（9 席 + 3 预备），battle 对象字段齐全', () => {
  const state = makeState(1001);
  const battle = createBattle(state, makeEnemy());

  assert.ok(battle, 'createBattle 应返回 battle 对象');
  assert.equal(battle.units.player.length, 12, '我方 12 个单位槽');
  assert.equal(battle.units.enemy.length, 12, '敌方 12 个单位槽');
  // 顶层别名（app.js / 集成测试约定）
  assert.equal(battle.playerUnits.length, 12);
  assert.equal(battle.enemyUnits.length, 12);

  // battle 必须含 SPEC 要求的字段
  for (const key of ['innings', 'half', 'outs', 'runners', 'units', 'log', 'hand', 'phase']) {
    assert.ok(key in battle, `battle 应含字段 ${key}`);
  }
  assert.equal(typeof battle.innings, 'number');
  assert.ok(battle.innings >= 1);
  assert.ok(['top', 'bottom'].includes(battle.half));
  assert.equal(battle.outs, 0);
  assert.ok(Array.isArray(battle.runners.player) && Array.isArray(battle.runners.enemy));
  assert.ok(Array.isArray(battle.log) && battle.log.length > 0, '开局日志非空');
  // 首打席已准备好手牌（3—5 张）供 UI 选牌
  assert.equal(battle.phase, 'select');
  assert.ok(battle.pending, '应准备好首个打席');
  assert.ok(battle.hand.length >= 3 && battle.hand.length <= 5, `手牌应为 3—5 张，实际 ${battle.hand.length}`);
  // 出击席 9 / 预备 3
  const playerField = battle.playerUnits.slice(0, 9);
  const playerRes = battle.playerUnits.slice(9);
  assert.equal(playerField.filter(u => u.present).length, 9);
  assert.equal(playerRes.filter(u => u.present).length, 3);
  // 敌我名称 / HP 基本合法
  for (const u of [...battle.playerUnits, ...battle.enemyUnits]) {
    assert.ok(u.maxHp >= 0);
    assert.ok(u.hp >= 0 && u.hp <= u.maxHp, `HP 应在 [0, maxHp]：${u.hp}/${u.maxHp}`);
    assert.ok(u.present ? u.maxHp > 0 : true);
  }
});

test('battleStep：手动选牌结算一个打席，不修改 state 持久字段', () => {
  const state = makeState(2002);
  state.stats.battles = 0;
  const battle = createBattle(state, makeEnemy());
  // createBattle 会推进一次随机流 state.rng（连战不重复），此后 battleStep 不得再改 state
  const before = JSON.stringify(state);
  const hand = currentHand(battle);
  assert.ok(hand.length >= 3 && hand.length <= 5);

  const out = battleStep(state, battle, hand[0].uid);
  assert.equal(typeof out.done, 'boolean');
  if (!out.done) {
    assert.equal(battle.pitch, 1, '应结算了 1 个打席');
    assert.ok(battle.log.length > 0);
    assert.ok(battle.pending, '应准备好下一打席');
    assert.ok(battle.hand.length >= 3 && battle.hand.length <= 5);
  }
  // battleStep 不得改 state 的持久字段
  assert.equal(JSON.stringify(state), before, 'battleStep 不应修改 state');
});

test('battleStep 手动跑完整场：返回 done + result，result 字段完整', () => {
  const state = makeState(3003);
  const battle = createBattle(state, makeEnemy());
  let guard = 0;
  let out = { done: false };
  while (!out.done && guard++ < 500) {
    const cardId = battle.hand && battle.hand.length ? battle.hand[0].uid : null;
    out = battleStep(state, battle, cardId);
  }
  assert.ok(out.done, '手动打席循环应结束');
  assert.ok(out.result, '结束后应返回 result');
  assert.ok(['player', 'enemy', 'draw'].includes(out.result.winner));
  assert.ok(['annihilation', 'decision', 'retreat'].includes(out.result.type));
  assert.equal(out.result.innings, battle.innings);
  assert.ok(out.result.pitches > 0);
  assert.equal(out.result.playerUnits.length, 12);
  assert.equal(out.result.enemyUnits.length, 12);
  assert.ok(Array.isArray(out.result.pilotOutcomes));
  assert.ok(typeof out.result.summary === 'string' && out.result.summary.length > 0);
});

test('autoBattle 缺省敌人模板（不传 enemy）也能完成 12v12 战斗', () => {
  // 不传 enemy：内部走 DATA.enemies 或内置兜底 BETA 模板
  const state = makeState(4004);
  const battle = createBattle(state);
  assert.equal(battle.enemyUnits.length, 12);
  assert.equal(battle.enemyUnits.filter(u => u.present).length, 12);
  const out = autoBattle(state, battle);
  assert.ok(out.done);
  assert.ok(out.result);
  assert.ok(out.result.innings >= 1);
  assert.ok(battleLog(battle).length > 0);
});

// ============================================================
// 2. v17 常数 / R4 表
// ============================================================
test('v17 常数与 R4 表：命中斜率 0.006、伤害基准 20、R4 表 7 档且概率和为 100', () => {
  assert.equal(BATTLE_CONST.HIT_BASE, 0.50);
  assert.equal(BATTLE_CONST.HIT_SLOPE, 0.006);
  assert.equal(BATTLE_CONST.HIT_MIN, 0.10);
  assert.equal(BATTLE_CONST.HIT_MAX, 0.95);
  assert.equal(BATTLE_CONST.DMG_BASE, 20);
  assert.equal(BATTLE_CONST.DMG_PWR_SLOPE, 0.005);
  assert.equal(BATTLE_CONST.DMG_G1_SLOPE, 0.12);
  assert.equal(BATTLE_CONST.DMG_VAR_LO, 0.75);
  assert.equal(BATTLE_CONST.DMG_VAR_HI, 1.25);
  assert.equal(BATTLE_CONST.INJ_BASE, 0.65);
  assert.equal(BATTLE_CONST.DEATH_BASE, 0.08);
  assert.equal(BATTLE_CONST.SOFT_INNINGS, 10);
  assert.equal(BATTLE_CONST.MIN_INNINGS, 3, 'v17 最低局数保护：单场至少 3 局');
  assert.equal(BATTLE_CONST.OUTS_PER_HALF, 3);

  assert.equal(R4_TABLE.length, 7, 'R4 表应有 7 个 Δ2 区段');
  for (const row of R4_TABLE) {
    assert.equal(row.p.length, 4, '每行 R1—R4 四个概率');
    const sum = row.p.reduce((s, x) => s + x, 0);
    assert.equal(sum, 100, `R4 表每行概率和应为 100，实际 ${sum}`);
    assert.ok(row.p[3] >= 4 && row.p[3] <= 8, 'R4 全垒打概率应在 4%—8%（垫底 7/削顶 8）');
  }
  // 区间边界：≤−6 / (−6,−2] / … / >+11
  assert.equal(R4_TABLE[0].max, -6);
  assert.equal(R4_TABLE[R4_TABLE.length - 1].max, Infinity);
});

// ============================================================
// 3. 单项一致性 / 确定性
// ============================================================
test('确定性：相同种子 + 相同状态 → 相同结果', () => {
  const a = runBattle(7777, 0);
  const b = runBattle(7777, 0);
  assert.equal(a.result.winner, b.result.winner);
  assert.equal(a.result.innings, b.result.innings);
  assert.equal(a.result.pitches, b.result.pitches);
  assert.equal(a.battle.log.length, b.battle.log.length);
  assert.equal(battleLog(a.battle)[0], battleLog(b.battle)[0]);
});

test('snapshot：返回局势快照（UI 用）', () => {
  const state = makeState(8888);
  const battle = createBattle(state, makeEnemy());
  const snap = snapshot(battle);
  assert.ok(snap);
  assert.equal(snap.innings, battle.innings);
  assert.ok(snap.player.total === 12);
  assert.ok(snap.enemy.total === 12);
  assert.ok(Array.isArray(snap.hand));
});

// ============================================================
// 3b. 敌方年份分级 / 年度缩放 / 连战种子推进（Lead 反馈）
// ============================================================
test('敌方分级：1974 只出早期集群，2001 出现高级集群且 HP 显著更高', () => {
  const s74 = makeState(7001);
  s74.year = 1974;
  const b74 = createBattle(s74, {});
  assert.equal(b74.enemyUnits.length, 12);
  for (const u of b74.enemyUnits) {
    assert.ok(u.tier <= 1, `1974 敌方档位应 ≤1，实际 ${u.templateName} tier=${u.tier}`);
  }
  const avgHp = arr => arr.reduce((a, u) => a + u.maxHp, 0) / arr.length;
  const hp74 = avgHp(b74.enemyUnits);

  const s01 = makeState(7002);
  s01.year = 2001;
  const b01 = createBattle(s01, {});
  const hp01 = avgHp(b01.enemyUnits);
  assert.ok(b01.enemyUnits.some(u => u.tier >= 2), '2001 应出现 1990s+ 高级集群');
  assert.ok(hp01 > hp74 * 1.8, `2001 敌 HP(${Math.round(hp01)}) 应显著高于 1974(${Math.round(hp74)})`);

  // 高年份允许的敌人 ID 只来自当年档位
  const ids74 = new Set(b74.enemyUnits.map(u => u.chassisId));
  assert.ok(!ids74.has('BETA-FORTRESS') && !ids74.has('BETA-HEAVY-LASER'), '1974 不应出现要塞/重激光');
});

test('createBattle：推进 state.rng，同一存档连战种子不重复', () => {
  const state = makeState(6006);
  const seeds = [];
  for (let i = 0; i < 5; i++) {
    const b = createBattle(state, {});
    seeds.push(b.seed);
    autoBattle(state, b);
  }
  assert.equal(new Set(seeds).size, 5, '连续 5 场战斗的种子应互不相同');
  assert.ok(Number.isFinite(state.rng), 'state.rng 应保持数值（可存档）');
});

test('createBattle：显式 noScale 模板跳过年度缩放（同档对称校准用）', () => {
  const s = makeState(6007);
  const b = createBattle(s, makeEnemy());
  // 敌方 12 单位 HP 全为 170（noScale），与玩家一代机同档
  assert.ok(b.enemyUnits.every(u => u.maxHp === 170));
  assert.ok(b.enemyUnits.every(u => u.stats.ACC === 7));
});

// ============================================================
// 4. 200 场自动战斗：无崩溃 / 局数 / 胜率 / HP / 死亡 / 日志
// ============================================================
test('200 场 autoBattle：无崩溃、双方 12 单位、局数分布、同档胜率约 50%、HP/死亡非负', () => {
  const N = 200;
  const results = [];
  const t0 = Date.now();

  for (let i = 0; i < N; i++) {
    const state = makeState(10000 + i * 37);
    state.stats.battles = i;
    let battle, out;
    // 断言 1：不崩溃
    assert.doesNotThrow(() => {
      battle = createBattle(state, makeEnemy());
      out = autoBattle(state, battle);
    }, `第 ${i} 场战斗崩溃`);

    assert.ok(out && out.done, `第 ${i} 场未结束`);
    assert.ok(out.result, `第 ${i} 场无 result`);
    const r = out.result;

    // 断言 2：双方各 12 单位槽（战斗对象与结果对象）
    assert.equal(battle.units.player.length, 12);
    assert.equal(battle.units.enemy.length, 12);
    assert.equal(r.playerUnits.length, 12);
    assert.equal(r.enemyUnits.length, 12);

    // 断言 3：日志非空
    assert.ok(battle.log.length >= 10, `第 ${i} 场日志过少：${battle.log.length}`);
    assert.ok(battleLog(battle).length === battle.log.length);
    assert.ok(battleLog(battle).every(line => typeof line === 'string' && line.length > 0));

    // 断言 4：HP / 死亡 / 重伤非负且自洽
    for (const side of ['player', 'enemy']) {
      const sr = r[side];
      assert.ok(sr.hp >= 0, `${side} 剩余 HP 非负`);
      assert.ok(sr.alive >= 0 && sr.alive <= 12);
      assert.ok(sr.destroyed >= 0 && sr.destroyed <= 12);
      assert.equal(sr.alive + sr.destroyed, 12, `${side} 存活 + 毁坏 = 12`);
      assert.ok(sr.deaths >= 0 && sr.injured >= 0 && sr.survived >= 0);
      assert.equal(sr.deaths + sr.injured + sr.survived, sr.destroyed,
        `${side} 生还/重伤/死亡之和应等于击坠数`);
      for (const u of sr.units) {
        assert.ok(u.hp >= 0, `${side} 单位 HP 非负`);
        assert.ok(u.hp <= u.maxHp || u.destroyed, `${side} 单位 HP 不超过 maxHp（未被击坠时）`);
        if (u.destroyed) assert.ok(['生还', '重伤', '死亡'].includes(u.outcome), '被击坠单位应有击坠判定结果');
      }
    }

    // 断言 5：胜者 / 结束类型合法
    assert.ok(['player', 'enemy', 'draw'].includes(r.winner));
    assert.ok(['annihilation', 'decision', 'retreat'].includes(r.type));
    assert.equal(r.innings, battle.innings);
    assert.ok(battle.innings >= 1 && battle.innings <= 11, `局数越界：${battle.innings}`);
    assert.ok(r.pitches > 0);
    // 10 局软上限：不应超过 10 局
    assert.ok(battle.innings <= BATTLE_CONST.SOFT_INNINGS,
      `局数超过 10 局软上限：${battle.innings}`);

    results.push(r);
  }

  // 统计
  const innings = results.map(r => r.innings);
  const mean = arr => arr.reduce((s, x) => s + x, 0) / arr.length;
  const meanInnings = mean(innings);
  const wins = results.filter(r => r.winner === 'player').length;
  const loss = results.filter(r => r.winner === 'enemy').length;
  const draws = results.filter(r => r.winner === 'draw').length;
  const winRate = wins / N;
  const inRange = innings.filter(x => x >= 3 && x <= 10).length;
  const ann = results.filter(r => r.type === 'annihilation').length;

  console.log(`\n[200 场自动战斗统计] 用时 ${Date.now() - t0}ms`);
  console.log(`  局数均值 ${meanInnings.toFixed(2)}（最短 ${Math.min(...innings)} / 最长 ${Math.max(...innings)}）`);
  console.log(`  3—10 局占比 ${(inRange / N * 100).toFixed(1)}%`);
  console.log(`  打席均值 ${mean(results.map(r => r.pitches)).toFixed(1)}`);
  console.log(`  胜率：我方 ${(winRate * 100).toFixed(1)}% / 败 ${(loss / N * 100).toFixed(1)}% / 平 ${(draws / N * 100).toFixed(1)}%`);
  console.log(`  结束方式：全灭 ${ann} 场 / 10 局软上限判定 ${N - ann} 场\n`);

  // 局数：v17 目标 4—10 局（同档约 6.7 局）；引擎有 3 局最低保护 + 10 局软上限，
  // 因此每场必落在 3—10 局，并要求均值落在 4—10 局。
  assert.ok(Math.min(...innings) >= 3, `局数不应小于 3（实际 ${Math.min(...innings)}）`);
  assert.ok(Math.max(...innings) <= 10, '局数不应超过 10 局软上限');
  assert.ok(inRange / N >= 0.95,
    `应有 ≥95% 的战斗在 3—10 局内，实际 ${(inRange / N * 100).toFixed(1)}%`);
  assert.ok(meanInnings >= 4 && meanInnings <= 10,
    `局数均值应在 4—10 局（SPEC §10 / v17 目标），实际 ${meanInnings.toFixed(2)}`);

  // 胜率：同档 12v12、相同构筑 → 约 50%（40%—60% 允许偏差）
  assert.ok(winRate >= 0.40 && winRate <= 0.60,
    `同档胜率应在 40%—60%，实际 ${(winRate * 100).toFixed(1)}%`);
  // 不应出现大量平局（软上限按剩余战力判定，平局极罕见）
  assert.ok(draws / N <= 0.05, `平局过多：${draws}`);
}, { timeout: 120000 });

// ============================================================
// 4b. 真实 newGame 校准（Lead 要求）：1974 新兵 F-4 vs 1974 年 BETA 分级池
//     目标：胜率约 40—60%，局数 5—9；并输出双方伤害/击坠证据。
// ============================================================
test('真实 newGame：1974 新兵 F-4 vs 1974 BETA 分级池，胜率 40—60%、局数 5—9', () => {
  const seeds = [2024, 777, 12345];
  const N = 200;
  let battles = 0, wins = 0, draws = 0;
  const innings = [];
  let dmgP = 0, dmgE = 0, killsP = 0, killsE = 0, deathsP = 0, deathsE = 0, ann = 0;
  for (const seed of seeds) {
    const s = newGame(seed);
    for (let i = 0; i < Math.ceil(N / seeds.length); i++) {
      if (battles >= N) break;
      const b = createBattle(s, {});
      assert.equal(b.units.player.length, 12);
      assert.equal(b.units.enemy.length, 12);
      const r = autoBattle(s, b).result;
      assert.ok(r && typeof r.winner === 'string');
      assert.ok(battleLog(b).length > 0);
      battles++;
      if (r.winner === 'player') wins++; else if (r.winner === 'draw') draws++;
      innings.push(r.innings);
      dmgP += r.stats.player.damage; dmgE += r.stats.enemy.damage;
      killsP += r.kills.player; killsE += r.kills.enemy;
      deathsP += r.deaths.player; deathsE += r.deaths.enemy;
      if (r.type === 'annihilation') ann++;
      for (const u of [...r.playerUnits, ...r.enemyUnits]) assert.ok(u.hp >= 0, 'HP 非负');
    }
  }
  const mean = arr => arr.reduce((a, x) => a + x, 0) / arr.length;
  const winRate = wins / battles;
  const meanI = mean(innings);
  console.log(`\n[真实 newGame 1974 校准] ${battles} 场（seeds ${seeds.join('/')}）`);
  console.log(`  胜率 ${(winRate * 100).toFixed(1)}% / 平 ${(draws / battles * 100).toFixed(1)}%；局数均值 ${meanI.toFixed(2)}（${Math.min(...innings)}—${Math.max(...innings)}）`);
  console.log(`  双方伤害均值：我方 ${Math.round(dmgP / battles)} / BETA ${Math.round(dmgE / battles)}`);
  console.log(`  双方击坠均值：我方 ${(killsP / battles).toFixed(1)} / BETA ${(killsE / battles).toFixed(1)}；阵亡均值 我方 ${(deathsP / battles).toFixed(2)} / BETA ${(deathsE / battles).toFixed(2)}`);
  console.log(`  结束方式：全灭 ${ann} / 10 局软上限 ${battles - ann}\n`);

  assert.ok(winRate >= 0.40 && winRate <= 0.60, `1974 新兵胜率应在 40%—60%，实际 ${(winRate * 100).toFixed(1)}%`);
  assert.ok(meanI >= 5 && meanI <= 9, `1974 战斗局数均值应在 5—9，实际 ${meanI.toFixed(2)}`);
  assert.ok(killsP > 0 && killsE > 0, '双方都应造成击坠');
}, { timeout: 120000 });

// ============================================================
// 5. 空席 debuff / 预备补位（结构不变量）
// ============================================================
test('空席与补位：抽中空席会触发 debuff 日志，预备会被投入并计 12 单位', () => {
  // 9 席中有 3 席缺编、只有 3 台预备：开战后很快会出现空席抽签
  const state = makeState(9100);
  state.seats.P7 = null;
  state.seats.P8 = null;
  state.seats.P9 = null;
  state.units = state.units.filter(u => !['u7', 'u8', 'u9'].includes(u.id));
  state.units.forEach(u => { if (u.seat == null) u.seat = null; });
  // 保留 12 槽语义需要 12 个单位；这里用 u1..u6 + u10..u12 共 9 个，其余槽位由引擎记为空席
  const battle = createBattle(state, makeEnemy());
  assert.equal(battle.units.player.length, 12);
  const out = autoBattle(state, battle);
  assert.ok(out.done);
  assert.ok(battle.log.some(e => e.text.includes('空席')), '应记录空席相关日志');
  assert.equal(out.result.playerUnits.length, 12);
  for (const u of out.result.playerUnits) assert.ok(u.hp >= 0);
});

// ============================================================
// 6. UI 模块导出（不依赖 DOM 即可 import）
// ============================================================
test('js/ui/battle.js 导出 renderBattle / openBattleModal（Node 可 import）', async () => {
  const mod = await import('../js/ui/battle.js');
  assert.equal(typeof mod.renderBattle, 'function');
  assert.equal(typeof mod.openBattleModal, 'function');
  // 无 battle 时渲染不应抛错（用假 root 验证入参校验分支）
  const fakeRoot = { innerHTML: '' };
  assert.doesNotThrow(() => mod.renderBattle(fakeRoot, null, null, {}));
  assert.ok(fakeRoot.innerHTML.length > 0);
});



