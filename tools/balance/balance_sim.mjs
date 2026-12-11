// ============================================================
// tools/balance/balance_sim.mjs — 《Muv-Luv 前线部队》战斗平衡采样脚本
// 目的：用真实 newGame() + campaign 敌人池，分 1974/1985/1995/2001 四个年代、
//       3 档战线烈度、3 档玩家练度，跑大量战斗并输出可复现的统计（JSON + Markdown）。
//
// 只读游戏源码；本脚本只写 tools/balance/ 下的临时数据文件。
//
// 运行：node tools/balance/balance_sim.mjs
// 输出：tools/balance/balance_data.json
//
// 说明（重要的建模假设，报告 §0 同步）：
//   · 玩家状态一律从真实 newGame(seed) 出发；年代状态 = 同一存档在 1974 年建立后，
//     用真实 trainWeek() 训练 N 周 + 把 12 台机体换成该年代可列装的底盘。
//     - 新兵 rookie：0 周训练、F-4（真实 1974 初始状态）
//     - 常规 normal：80 周训练（≈18 个月黄金期）、同期主力底盘
//     - 精锐 ace：300 周训练（≈6 年黄金期，接近训练软上限）、同期顶配底盘
//   · 敌人一律走 campaign.makeEnemy(state, mission)：任务等级/敌人池/年份缩放/烈度
//     全部是真实游戏链路（app.js 的 startBattle 即如此构造敌人）。
//   · 战斗内玩家侧决策用引擎自带 autoPickCard（与 autoBattle 相同），确保结果可复现。
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newGame } from '../../js/core/state.js';
import { createBattle, battleStep, BATTLE_CONST, BATTLE_TUNING } from '../../js/sim/battle.js';
import { makeEnemy, buildScheduleForYear } from '../../js/sim/campaign.js';
import { trainWeek } from '../../js/sim/training.js';
import { createUnitFromChassis } from '../../js/core/state.js';
import { autoAssign } from '../../js/sim/mecha.js';
import { addRes } from '../../js/core/state.js';
import { DATA } from '../../js/data/index.js';
import { SEATS, avg } from '../../js/core/util.js';
import * as Campaign from '../../js/sim/campaign.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_JSON = path.join(HERE, 'balance_data.json');

const SEAT_PRIMARY = { P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR', P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG' };
const ERAS = [1974, 1985, 1995, 2001];
const INTENSITIES = [4, 7, 10];
const SEEDS = [2024, 777, 12345, 555];
const BATTLES_PER_CELL = 20;            // 4 seeds × 20 = 80 场/单元格
const VAT = { dmgScale: BATTLE_TUNING.dmgScale, maxRounds: BATTLE_CONST.MAX_ROUNDS, minRounds: BATTLE_CONST.MIN_ROUNDS };

// 与游戏内战线对应：FR-05 烈度 4 / FR-07 烈度 7 / FR-03 烈度 10
const FRONT_BY_INTENSITY = { 4: 'FR-05', 7: 'FR-07', 10: 'FR-03' };

// ---------- 训练与底盘 ----------
// 训练向性：按「机师所在机体席位」决定主训练项（真实 UI 里玩家看到的是席位）。
// 注：newGame() 只写 unit.pilotId，不写 pilot.seat；因此这里从 p.mechId → unit.seat 反查。
function seatOfPilot(state, p) {
  if (p.seat) return p.seat;
  if (p.mechId) {
    const u = (state.units || []).find(x => x && x.id === p.mechId);
    if (u && u.seat) return u.seat;
  }
  return null;
}
function focusPolicy(state) {
  for (const p of state.pilots) {
    if (!p || p.status === 'dead' || p.status === 'retired') continue;
    const seat = seatOfPilot(state, p);
    const primary = seat ? (SEAT_PRIMARY[seat] || 'ACC') : 'ACC';
    const want = seat ? [primary, 'ACC'] : ['ACC', 'MOB'];
    if (!p.focus || p.focus.join() !== want.join()) p.focus = want;
  }
}
function trainState(state, weeks) {
  for (let i = 0; i < weeks; i++) { focusPolicy(state); trainWeek(state); }
}
function chassisFor(year, archetype) {
  const pick = (id) => DATA.mecha.find(m => m && m.id === id);
  // rookie = 新兵下限：始终 F-4（1974 初始机体），用于观察“不成长/不换装”的下限
  if (archetype === 'rookie' || year <= 1979) return pick('F-4');
  // normal = 同期主力机（落后半代）；ace = 同期顶配（当年最优）
  if (year <= 1989) return archetype === 'normal' ? pick('F-14') : pick('F-15');
  if (year <= 1999) return archetype === 'normal' ? pick('F-16') : pick('Type-94');
  return archetype === 'normal' ? pick('Type-94') : pick('F-22');
}
function setChassis(state, m) {
  if (!m) return;
  for (const u of state.units) {
    if (!u) continue;
    u.chassisId = m.id; u.name = m.name; u.gen = m.gen || 1;
    u.maxHp = Number(m.hp) || 170; u.hp = u.maxHp;
    u.stats = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...(m.stats || {}) };
    u.traits = Array.isArray(m.traits) ? m.traits.slice() : [];
    u.slots = (m.slots || []).map((s, i) => ({ id: 's' + (i + 1), size: s.size, type: s.type, weaponId: null }));
  }
}
const ARCH_TRAIN = { rookie: 0, normal: 80, ace: 300 };

const stateCache = new Map();
function eraState(seed, year, archetype) {
  const key = `${seed}|${year}|${archetype}`;
  if (stateCache.has(key)) return stateCache.get(key);
  const s = newGame(seed);
  trainState(s, ARCH_TRAIN[archetype] || 0);
  setChassis(s, chassisFor(year, archetype));
  s.year = year; s.week = 1; s.frontId = 'FR-01';
  stateCache.set(key, s);
  return s;
}

// ---------- 敌人任务池（真实赛程等级） ----------
function missionPool(state, year) {
  const sched = buildScheduleForYear(state, year);
  if (!sched || !sched.length) return [{ id: `fallback-${year}`, grade: 'B', enemyGrade: 0, intensity: 8 }];
  return sched.map(m => ({ ...m }));
}

// ---------- 单场战斗（手动 step，采集交火级数据） ----------
function runBattle(state, mission, intensity, enemyOverride) {
  const enemy = enemyOverride !== undefined ? enemyOverride : makeEnemy(state, { ...mission, intensity });
  const b = createBattle(state, enemy);
  const rec = {
    seed: state.seed, year: state.year, intensity,
    grade: mission.grade, enemyGrade: mission.enemyGrade,
    winner: null, type: null, roundsReal: 1, roundsLabeled: 0, pitches: 0,
    typeBattles: '',
    outcomes: { breakthrough: 0, countered: 0, clash: 0, disengage: 0 },
    dmgP: 0, dmgE: 0, killsP: 0, killsE: 0, lostP: 0, lostE: 0,
    deathsP: 0, deathsE: 0, injuredP: 0, injuredE: 0,
    coreStrikes: 0, coreStrikeDmg: 0, coreBattles: 0,
    advR: { 1: 0, 2: 0, 3: 0, 4: 0 }, advBlocked: 0, advR4Core: 0, advBandCore: 0,
    specialEngagements: { atk: 0, def: 0 }, engagements: 0,
    playerSpecialPicked: 0, playerPicks: 0, playerHandAppear: {}, playerPickCount: {},
    specialUse: {}, specialFail: {},
    reservesDeployed: 0,
    playerHpLeft: 0, enemyHpLeft: 0, playerHpMax: 0, enemyHpMax: 0,
    handSizes: [],
  };
  let steps = 0;
  let lastRound = b.round;
  while (!b.result && steps < 500) {
    // 本交火开始前，玩家手牌（attachPreviews 已写入 battle.hand）
    const hand = (b.hand || []).slice();
    for (const c of hand) rec.playerHandAppear[c.id] = (rec.playerHandAppear[c.id] || 0) + 1;
    rec.handSizes.push(hand.length);
    lastRound = b.round;
    const out = battleStep(state, b, null);
    steps++;
    const L = b.last;
    if (L) {
      rec.engagements++;
      rec.outcomes[L.outcome] = (rec.outcomes[L.outcome] || 0) + 1;
      if (L.atkSpecial) rec.specialEngagements.atk++;
      if (L.defSpecial) rec.specialEngagements.def++;
      for (const [who, special] of [['atk', L.atkSpecial], ['def', L.defSpecial]]) {
        if (!special) continue;
        rec.specialUse[special] = (rec.specialUse[special] || 0) + 1;
        const notes = (L.specialNotes || []).join(' ');
        if (/未生效|不足/.test(notes)) rec.specialFail[special] = (rec.specialFail[special] || 0) + 1;
      }
      const playerRole = L.atkSide === 'player' ? 'atk' : 'def';
      const picked = playerRole === 'atk' ? L.atkCard : L.defCard;
      if (picked) { rec.playerPicks++; if (picked.special) rec.playerSpecialPicked++; rec.playerPickCount[picked.id] = (rec.playerPickCount[picked.id] || 0) + 1; }
      if (L.advance && L.advance.R > 0) rec.advR[L.advance.R] = (rec.advR[L.advance.R] || 0) + 1;
      if (L.advance && L.advance.blocked) rec.advBlocked++;
      if (L.coreStrike && L.coreStrike.length) {
        rec.coreStrikes += L.coreStrike.length;
        rec.coreBattles = 1;
        const evs = L.coreStrikeEvents || [];
        rec.coreStrikeDmg += evs.reduce((a, e) => a + (e.dmg || 0), 0);
        const moves = L.breakerMoves || [];
        if (moves.some(m => m.type === 'full')) rec.advR4Core += L.coreStrike.length;
        if (moves.some(m => m.type === 'core')) rec.advBandCore += L.coreStrike.length;
      }
      if (L.atkSuccess || L.defSuccess) {
        const atkEv = (L.damageEvents || []).filter(e => e.fromRole === 'atk');
        const defEv = (L.damageEvents || []).filter(e => e.fromRole === 'def');
        rec.dmgP += atkEv.reduce((a, e) => a + (e.dmg || 0) + (e.transfer ? e.transfer.dmg : 0), 0);
        rec.dmgE += defEv.reduce((a, e) => a + (e.dmg || 0), 0);
      }
    }
    if (out.done) break;
  }
  const r = b.result;
  if (!r) return null;
  rec.winner = r.winner; rec.type = r.type;
  rec.roundsReal = lastRound; rec.roundsLabeled = r.rounds; rec.pitches = r.pitches;
  rec.dmgP = r.stats.player.damage; rec.dmgE = r.stats.enemy.damage;
  rec.killsP = r.kills.player; rec.killsE = r.kills.enemy;
  rec.lostP = r.player.destroyed; rec.lostE = r.enemy.destroyed;
  rec.deathsP = r.deaths.player; rec.deathsE = r.deaths.enemy;
  rec.injuredP = r.injured.player; rec.injuredE = r.injured.enemy;
  rec.playerHpLeft = r.player.hp; rec.enemyHpLeft = r.enemy.hp;
  rec.playerHpMax = r.player.maxHp; rec.enemyHpMax = r.enemy.maxHp;
  rec.typeBattles = r.type;
  rec.reservesDeployed = (b.log || []).filter(l => l.type === 'deploy').length;
  // 保留四结果（以引擎统计为准，补齐）
  rec.outcomes = { ...{ breakthrough: 0, countered: 0, clash: 0, disengage: 0 }, ...(r.stats.outcomes || {}) };
  return rec;
}

// ---------- 聚合 ----------
const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
const pct = (n, d) => (d ? (100 * n / d) : 0);
const median = (arr) => {
  if (!arr.length) return 0;
  const a = arr.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
function aggregate(rows) {
  const n = rows.length;
  if (!n) return { n: 0 };
  const types = {}, out = { breakthrough: 0, countered: 0, clash: 0, disengage: 0 };
  const specialUse = {}, specialFail = {};
  let engagements = 0, atkSpec = 0, defSpec = 0;
  for (const r of rows) {
    types[r.type] = (types[r.type] || 0) + 1;
    for (const k of Object.keys(out)) out[k] += r.outcomes[k] || 0;
    engagements += r.engagements;
    atkSpec += r.specialEngagements.atk; defSpec += r.specialEngagements.def;
    for (const [k, v] of Object.entries(r.specialUse)) specialUse[k] = (specialUse[k] || 0) + v;
    for (const [k, v] of Object.entries(r.specialFail)) specialFail[k] = (specialFail[k] || 0) + v;
  }
  const rounds = rows.map(r => r.roundsReal);
  const outTot = sum(Object.values(out));
  return {
    n,
    winRate: pct(rows.filter(r => r.winner === 'player').length, n),
    drawRate: pct(rows.filter(r => r.winner === 'draw').length, n),
    type: types,
    typeShare: Object.fromEntries(Object.entries(types).map(([k, v]) => [k, +pct(v, n).toFixed(1)])),
    roundsMean: +avg(rounds).toFixed(2), roundsMedian: median(rounds),
    roundBuckets: {
      '1-2': +pct(rounds.filter(x => x <= 2).length, n).toFixed(1),
      '3-4': +pct(rounds.filter(x => x >= 3 && x <= 4).length, n).toFixed(1),
      '5-8': +pct(rounds.filter(x => x >= 5 && x <= 8).length, n).toFixed(1),
      '9-10': +pct(rounds.filter(x => x >= 9).length, n).toFixed(1),
    },
    maxRoundShare: +pct(rounds.filter(x => x >= 10).length, n).toFixed(1),
    decisionShare: +pct(types.decision || 0, n).toFixed(1),
    pitchesMean: +avg(rows.map(r => r.pitches)).toFixed(1),
    dmgP: Math.round(avg(rows.map(r => r.dmgP))),
    dmgE: Math.round(avg(rows.map(r => r.dmgE))),
    killsP: +avg(rows.map(r => r.killsP)).toFixed(2),
    killsE: +avg(rows.map(r => r.killsE)).toFixed(2),
    lostP: +avg(rows.map(r => r.lostP)).toFixed(2),
    lostE: +avg(rows.map(r => r.lostE)).toFixed(2),
    deathsP: +avg(rows.map(r => r.deathsP)).toFixed(2),
    deathsE: +avg(rows.map(r => r.deathsE)).toFixed(2),
    injuredP: +avg(rows.map(r => r.injuredP)).toFixed(2),
    hpLeftP: +pct(avg(rows.map(r => r.playerHpLeft)), avg(rows.map(r => r.playerHpMax))).toFixed(1),
    hpLeftE: +pct(avg(rows.map(r => r.enemyHpLeft)), avg(rows.map(r => r.enemyHpMax))).toFixed(1),
    coreStrikes: +avg(rows.map(r => r.coreStrikes)).toFixed(2),
    coreBattlesShare: +pct(rows.filter(r => r.coreStrikes > 0).length, n).toFixed(1),
    coreStrikeDmg: Math.round(avg(rows.map(r => r.coreStrikeDmg))),
    coreDmgShare: +pct(sum(rows.map(r => r.coreStrikeDmg)), sum(rows.map(r => r.dmgP))).toFixed(1),
    advR: { 1: 0, 2: 0, 3: 0, 4: 0 }, advBlocked: sum(rows.map(r => r.advBlocked)),
    advR4Core: sum(rows.map(r => r.advR4Core)), advBandCore: sum(rows.map(r => r.advBandCore)),
    outcomeShare: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +pct(v, outTot).toFixed(1)])),
    engagements: Math.round(engagements / n),
    specialAtkRate: +pct(atkSpec, engagements).toFixed(1),
    specialDefRate: +pct(defSpec, engagements).toFixed(1),
    specialUse, specialFail,
    playerSpecialPickRate: +pct(sum(rows.map(r => r.playerSpecialPicked)), sum(rows.map(r => r.playerPicks))).toFixed(1),
    reservesDeployed: +avg(rows.map(r => r.reservesDeployed)).toFixed(2),
    handSizes: [...new Set(rows.flatMap(r => r.handSizes))],
  };
}
function advAgg(rows) {
  const r = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const row of rows) for (const k of [1, 2, 3, 4]) r[k] += row.advR[k];
  const t = r[1] + r[2] + r[3] + r[4] || 1;
  return { counts: r, share: Object.fromEntries([1, 2, 3, 4].map(k => [k, +pct(r[k], t).toFixed(1)])) };
}

// ============================================================
// 1. 年代 × 练度 × 烈度 主矩阵
// ============================================================
const matrixRaw = [];
const matrixByCell = new Map(); // key -> rows
const eraArch = new Map();
console.log('== 主矩阵：年代 × 练度 × 烈度 ==');
for (const era of ERAS) {
  for (const arch of ['rookie', 'normal', 'ace']) {
    const state = eraState(SEEDS[0], era, arch);
    const missions = missionPool(state, era);
    for (const intensity of INTENSITIES) {
      const cellKey = `${era}|${arch}|${intensity}`;
      const rows = [];
      for (const seed of SEEDS) {
        const st = eraState(seed, era, arch);
        st.frontId = FRONT_BY_INTENSITY[intensity];
        for (let i = 0; i < BATTLES_PER_CELL; i++) {
          const mission = missions[i % missions.length];
          const rec = runBattle(st, mission, intensity);
          if (!rec) continue;
          rec.era = era; rec.arch = arch; rec.cellKey = cellKey;
          rows.push(rec); matrixRaw.push(rec);
        }
      }
      matrixByCell.set(cellKey, rows);
      const a = aggregate(rows);
      console.log(`  ${era} ${arch} I${intensity}: win ${a.winRate.toFixed(1)}% | R ${a.roundsMean} | dmg ${a.dmgP}/${a.dmgE} | deaths ${a.deathsP}/${a.deathsE} | core ${a.coreStrikes} | decision ${a.decisionShare}%`);
      const ark = `${era}|${arch}`;
      if (!eraArch.has(ark)) eraArch.set(ark, []);
      eraArch.get(ark).push(...rows);
    }
  }
}

// ============================================================
// 1b. 测试路径 vs 真实游戏链路（同一存档）
// ============================================================
// 现有验收测试用 createBattle(state, {})：无敌人模板 → 引擎内部走「按角色选 common 池 +
// 14% 稀有强敌」路径；真实游戏 app.js 用 campaign.makeEnemy() 传模板数组，不走那条路径。
const pathCompare = {};
console.log('\n== 测试路径 vs 真实链路（同存档，I8，每项 100 场）==');
for (const [era, arch] of [[1974, 'rookie'], [1985, 'normal'], [2001, 'ace']]) {
  const st = eraState(SEEDS[0], era, arch);
  st.frontId = 'FR-01';
  const missions = missionPool(st, era);
  for (const path of ['testPath_createBattle_empty', 'realPath_makeEnemy']) {
    const rows = [];
    for (const seed of SEEDS) {
      const s = eraState(seed, era, arch);
      s.frontId = 'FR-01';
      for (let i = 0; i < 25; i++) {
        const mission = missions[i % missions.length];
        const rec = runBattle(s, mission, 8, path === 'testPath_createBattle_empty' ? {} : undefined);
        if (rec) rows.push(rec);
      }
    }
    const a = aggregate(rows);
    pathCompare[`${era}|${arch}|${path}`] = a;
    console.log(`  ${era} ${arch} ${path}: win ${a.winRate.toFixed(1)}% | R ${a.roundsMean} | dmg ${a.dmgP}/${a.dmgE}`);
  }
}


function extreme(name, year, arch, grade, intensity, N = 100, seedList = SEEDS) {
  const enemyGrade = grade === 'S' ? 2 : grade === 'A' ? 1 : grade === 'B' ? 0 : -1;
  const rows = [];
  for (let i = 0; i < N; i++) {
    const seed = seedList[i % seedList.length];
    const st = eraState(seed, year, arch);
    st.frontId = FRONT_BY_INTENSITY[intensity] || 'FR-01';
    const mission = { id: `ext-${name}-${i}`, grade, enemyGrade, intensity };
    const rec = runBattle(st, mission, intensity);
    if (rec) rows.push(rec);
  }
  return { name, ...aggregate(rows), adv: advAgg(rows) };
}
console.log('\n== 极端对局 ==');
const extremes = [
  extreme('newbie2001_vs_S10', 2001, 'rookie', 'S', 10, 120),
  extreme('newbie2001_vs_C1', 2001, 'rookie', 'C', 1, 120),
  extreme('newbie1974_vs_C1', 1974, 'rookie', 'C', 1, 120),
  extreme('ace2001_vs_C1', 2001, 'ace', 'C', 1, 120),
  extreme('ace2001_vs_S10', 2001, 'ace', 'S', 10, 120),
  extreme('ace1995_vs_S10', 1995, 'ace', 'S', 10, 120),
];
for (const e of extremes) console.log(`  ${e.name}: win ${e.winRate.toFixed(1)}% | R ${e.roundsMean} | 1-2回合 ${e.roundBuckets['1-2']}% | 10回合 ${e.maxRoundShare}% | type ${JSON.stringify(e.typeShare)} | dmg ${e.dmgP}/${e.dmgE} | lost ${e.lostP}/${e.lostE}`);

// ============================================================
// 3. 空席 / 预备影响
// ============================================================
function vacancySeries(year, arch, label) {
  const out = [];
  const variants = [
    { tag: '满编12', killField: 0, killReserve: 0 },
    { tag: '空2席', killField: 2, killReserve: 0 },
    { tag: '空4席', killField: 4, killReserve: 0 },
    { tag: '空6席', killField: 6, killReserve: 0 },
    { tag: '满编无预备', killField: 0, killReserve: 3 },
  ];
  for (const v of variants) {
    const rows = [];
    for (const seed of SEEDS) {
      const base = eraState(seed, year, arch);
      const st = structuredClone(base);
      st.frontId = 'FR-07';
      let k = 0;
      for (let i = 0; i < 9 && k < v.killField; i++) {
        const u = st.units.find(x => x.id === st.seats[SEATS[i]]);
        if (u) { u.status = 'destroyed'; u.hp = 0; k++; }
      }
      for (let i = 0; i < Math.min(3, v.killReserve); i++) {
        const u = st.units.find(x => x.id === st.reserves[i]);
        if (u) { u.status = 'destroyed'; u.hp = 0; }
      }
      for (let i = 0; i < 10; i++) {
        const mission = { id: `vac-${year}-${arch}-${v.tag}-${i}`, grade: 'B', enemyGrade: 0, intensity: 7 };
        const rec = runBattle(st, mission, 7);
        if (rec) rows.push(rec);
      }
    }
    out.push({ variant: v.tag, ...aggregate(rows) });
  }
  console.log(`\n== 空席/预备 ${label}（${year} ${arch}，B 级 I7）==`);
  for (const o of out) console.log(`  ${o.variant}: win ${o.winRate.toFixed(1)}% | R ${o.roundsMean} | dmg ${o.dmgP}/${o.dmgE} | lost ${o.lostP}/${o.lostE} | deaths ${o.deathsP}`);
  return out;
}
const vacancy = {
  '1974_rookie': vacancySeries(1974, 'rookie', '新兵'),
  '1995_normal': vacancySeries(1995, 'normal', '常规'),
  '2001_ace': vacancySeries(2001, 'ace', '精锐'),
};

// ============================================================
// 4. 卡牌效用（同一交火内强制 8 张手牌对照；配对法消除基准差）
// ============================================================
// 对同一交火，克隆战斗并分别强制玩家侧 8 张手牌各结算一次；用「本手牌 8 张的均值」
// 作为基准，算每张卡的 Δscore / Δdmg，从而消除年代/敌我/攻防基准差。
// 评分：进攻方 突破=+1/交火=+0.4/脱离=-0.6/受挫=-1；防御方符号相反。
const CARD_SCORE = {
  atk: { breakthrough: 1, clash: 0.4, disengage: -0.6, countered: -1 },
  def: { countered: 1, clash: 0.4, disengage: -0.6, breakthrough: -1 },
};
const DEAD_STAT = new Set(['CMD', 'TL', 'EXE']);
function cardIsDeadStat(id) {
  const raw = (DATA.cards || []).find(c => c && c.id === id);
  if (!raw || raw.special) return false;
  const keys = raw.boost ? Object.keys(raw.boost) : [];
  return keys.length > 0 && keys.every(k => DEAD_STAT.has(String(k).toUpperCase()));
}
const cardStats = new Map();
const cardAppear = new Map(), cardPicked = new Map();
function recCard(card, side, deltaScore, deltaDmg, failed) {
  const key = card.id + '|' + side;
  if (!cardStats.has(key)) cardStats.set(key, { id: card.id, name: card.name, side, special: card.special || null, n: 0, dScore: 0, dDmg: 0, fails: 0 });
  const s = cardStats.get(key);
  s.n++; s.dScore += deltaScore; s.dDmg += deltaDmg; if (failed) s.fails++;
}
function forcedSamples(st, nBattles, role) {
  const sched = missionPool(st, st.year);
  for (let i = 0; i < nBattles; i++) {
    const mission = sched[i % sched.length];
    const enemy = makeEnemy(st, { ...mission, intensity: 8 });
    const b = createBattle(st, enemy);
    if (!b.pending) continue;
    if (role === 'atk') {
      if (b.pending.atkSide !== 'player') continue;
    } else {
      // 快进到后手阶段，让玩家成为防御方；再取该交火的手牌
      let guard = 0;
      while (!b.result && guard++ < 60 && !(b.phase === 'second' && b.pending && b.pending.atkSide === 'enemy')) {
        battleStep(st, b, null);
      }
      if (b.result || !b.pending || b.pending.atkSide !== 'enemy') continue;
    }
    const hand = (b.hand || []).slice();
    if (!hand.length) continue;
    for (const c of hand) cardAppear.set(c.id, (cardAppear.get(c.id) || 0) + 1);
    // autoPick 基准（与 autoBattle 相同）
    try {
      const clone0 = structuredClone(b);
      battleStep(st, clone0, null);
      const L0 = clone0.last;
      const picked = L0 ? (role === 'atk' ? L0.atkCard : L0.defCard) : null;
      if (picked) cardPicked.set(picked.id, (cardPicked.get(picked.id) || 0) + 1);
    } catch (e) {}
    const results = [];
    for (const card of hand) {
      let L = null;
      try { const clone = structuredClone(b); battleStep(st, clone, card.uid); L = clone.last; } catch (e) { continue; }
      if (!L) continue;
      const dmg = (L.damageEvents || []).filter(e => e.fromRole === role).reduce((a, e) => a + (e.dmg || 0) + (e.transfer ? e.transfer.dmg : 0), 0);
      const failed = (L.specialNotes || []).some(t => /未生效|不足/.test(t));
      results.push({ card, score: CARD_SCORE[role][L.outcome] ?? 0, dmg, failed });
    }
    if (!results.length) continue;
    const meanScore = avg(results.map(x => x.score)), meanDmg = avg(results.map(x => x.dmg));
    for (const x of results) recCard(x.card, role, x.score - meanScore, x.dmg - meanDmg, x.failed);
  }
}
console.log('\n== 卡牌效用采样 ==');
for (const [era, arch] of [[1974, 'rookie'], [1985, 'normal'], [1995, 'normal'], [2001, 'ace']]) {
  for (const seed of SEEDS) {
    const st = eraState(seed, era, arch);
    forcedSamples(st, 10, 'atk');
    forcedSamples(st, 10, 'def');
  }
}
const cardUtility = [...cardStats.values()].map(s => ({
  id: s.id, name: s.name, side: s.side, special: s.special,
  deadStat: cardIsDeadStat(s.id),
  samples: s.n,
  deltaScore: +(s.dScore / s.n).toFixed(3), deltaDmg: +(s.dDmg / s.n).toFixed(2),
  failRate: +pct(s.fails, s.n).toFixed(1),
  appear: cardAppear.get(s.id) || 0,
  picked: cardPicked.get(s.id) || 0,
  pickRate: +pct(cardPicked.get(s.id) || 0, cardAppear.get(s.id) || 0).toFixed(1),
})).sort((a, b) => b.deltaScore - a.deltaScore);
const specialUtility = {};
for (const c of cardUtility) {
  if (!c.special) continue;
  if (!specialUtility[c.special]) specialUtility[c.special] = { special: c.special, n: 0, dScore: 0, dDmg: 0, fails: 0, appear: 0, picked: 0 };
  const s = specialUtility[c.special];
  s.n += c.samples; s.dScore += c.deltaScore * c.samples; s.dDmg += c.deltaDmg * c.samples;
  s.fails += c.failRate * c.samples / 100;
  s.appear += c.appear; s.picked += c.picked;
}
const specialRows = Object.values(specialUtility).map(s => ({
  special: s.special, samples: s.n,
  deltaScore: +(s.dScore / s.n).toFixed(3), deltaDmg: +(s.dDmg / s.n).toFixed(2),
  failRate: +pct(s.fails, s.n).toFixed(1),
  pickRate: +pct(s.picked, s.appear).toFixed(1),
})).sort((a, b) => b.deltaScore - a.deltaScore);
const normalCards = cardUtility.filter(c => !c.special);
const specialCards = cardUtility.filter(c => c.special);
const avgD = arr => arr.length ? +(arr.reduce((a, c) => a + c.deltaScore, 0) / arr.length).toFixed(3) : 0;
const cardSummary = {
  normalAvgDelta: avgD(normalCards), specialAvgDelta: avgD(specialCards),
  normalAvgDmgDelta: +(normalCards.reduce((a, c) => a + c.deltaDmg, 0) / Math.max(1, normalCards.length)).toFixed(2),
  specialAvgDmgDelta: +(specialCards.reduce((a, c) => a + c.deltaDmg, 0) / Math.max(1, specialCards.length)).toFixed(2),
  deadStatCards: cardUtility.filter(c => c.deadStat).map(c => `${c.name}(${c.id}/${c.side})`),
  deadStatAvgDelta: avgD(cardUtility.filter(c => c.deadStat)),
  unconditional: cardUtility.filter(c => c.samples >= 20),
};
console.log(`  普通卡 Δscore 均值 ${cardSummary.normalAvgDelta} / 特殊卡 ${cardSummary.specialAvgDelta}`);
console.log(`  强卡: ${cardUtility.filter(c => c.samples >= 20).slice(0, 5).map(c => `${c.name}[${c.side}](Δ${c.deltaScore})`).join(', ')}`);
console.log(`  弱卡: ${cardUtility.filter(c => c.samples >= 20).slice(-5).map(c => `${c.name}[${c.side}](Δ${c.deltaScore})`).join(', ')}`);
console.log(`  死属性卡(${cardSummary.deadStatCards.length}): Δ均值 ${cardSummary.deadStatAvgDelta}`);

// ============================================================
// 5. 真实战役长跑（1974—2001 周循环链路）
// ============================================================
function campaignRun(seed) {
  const state = newGame(seed);
  state.frontId = 'FR-01';
  const rows = [];
  const yearly = [];
  let lastYear = state.year;
  let battles = 0, wins = 0, rebuilds = 0, totalDeaths = 0;
  let guard = 0;
  while (!(state.flags && state.flags.campaignEnd) && guard++ < 2000) {
    focusPolicy(state);
    const step = Campaign.advanceWeek(state);
    // 年初采购：买 1—2 台当年代最强已解锁机体（模拟玩家换装）
    if (state.year !== lastYear) {
      lastYear = state.year;
      for (let i = 0; i < 2; i++) {
        const avail = DATA.mecha.filter(m => m && Number(m.year) <= state.year && state.tech.nodes[m.id] && state.tech.nodes[m.id].unlocked);
        if (!avail.length) break;
        avail.sort((a, b) => (b.gen - a.gen) || (sum(Object.values(b.stats)) - sum(Object.values(a.stats))));
        const m = avail[0];
        const cost = 800 + (m.gen || 1) * 900;
        if (Number(state.resources.CR) < cost + 4000) break;
        addRes(state, 'CR', -cost);
        const u = createUnitFromChassis(state, m, 0);
        state.units.push(u);
      }
      try { autoAssign(state); } catch (e) {}
      yearly.push({
        year: state.year, battles, wins, rebuilds, deaths: state.pilots.filter(p => p.status === 'dead').length,
        active: state.pilots.filter(p => p.status === 'active').length,
        cr: Math.round(state.resources.CR), units: state.units.length,
        readyUnits: state.units.filter(u => u && u.status === 'ready').length,
      });
    }
    if (step.battleDue) {
      const enemy = step.enemy || makeEnemy(state, step.mission);
      const b = createBattle(state, enemy);
      const rec = (() => {
        // 采集真实对局（与 autoBattle 等价）
        let lr = b.round, st = 0;
        while (!b.result && st < 500) { lr = b.round; const o = battleStep(state, b, null); st++; if (o.done) break; }
        return { realRound: lr };
      })();
      const r = b.result;
      const recruitBefore = state.pilots.filter(p => p.status === 'active').length;
      const sm = Campaign.finishBattle(state, r, b);
      battles++; if (r.winner === 'player') wins++;
      rebuilds += sm.rebuilt ? 1 : 0;
      totalDeaths += (sm.dead || []).length;
      rows.push({
        year: state.year, grade: step.mission ? step.mission.grade : 'B', intensity: step.mission ? step.mission.intensity : 8,
        winner: r.winner, type: r.type, roundsReal: rec.realRound, rounds: r.rounds, pitches: r.pitches,
        lostP: r.player.destroyed, lostE: r.enemy.destroyed, killsP: r.kills.player, killsE: r.kills.enemy,
        deathsP: r.deaths.player, deathsE: r.deaths.enemy,
        deathsSummary: (sm.dead || []).length, injuredSummary: (sm.injured || []).length,
        rebuilt: !!sm.rebuilt, activeBefore: recruitBefore,
        activeAfter: state.pilots.filter(p => p.status === 'active').length,
        pilotlessSeats: (() => {
          let n = 0;
          for (const seat of SEATS) {
            const u = state.units.find(x => x && x.id === state.seats[seat]);
            if (!u || !u.pilotId) n++;
          }
          return n;
        })(),
        dmgP: r.stats.player.damage, dmgE: r.stats.enemy.damage,
        cr: Math.round(state.resources.CR),
      });
    }
  }
  return { rows, yearly, battles, wins, rebuilds, totalDeaths };
}
console.log('\n== 真实战役长跑 ==');
const campaign = [];
for (const seed of SEEDS) {
  const c = campaignRun(seed);
  campaign.push({ seed, ...c });
  console.log(`  seed ${seed}: ${c.battles} 场 / 胜 ${c.wins} (${(100 * c.wins / Math.max(1, c.battles)).toFixed(1)}%) | 重建 ${c.rebuilds} | 阵亡 ${c.totalDeaths} | 终局 active ${c.yearly.length ? c.yearly[c.yearly.length - 1].active : '?'}`);
}
function campaignBucket(rows, from, to) {
  const rr = rows.filter(r => r.year >= from && r.year <= to);
  const n = rr.length;
  if (!n) return { n: 0 };
  return {
    n,
    winRate: +pct(rr.filter(r => r.winner === 'player').length, n).toFixed(1),
    roundsMean: +avg(rr.map(r => r.roundsReal)).toFixed(2),
    fast12: +pct(rr.filter(r => r.roundsReal <= 2).length, n).toFixed(1),
    max10: +pct(rr.filter(r => r.roundsReal >= 10).length, n).toFixed(1),
    lostP: +avg(rr.map(r => r.lostP)).toFixed(2),
    deathsP: +avg(rr.map(r => r.deathsSummary)).toFixed(2),
    rebuilt: rr.filter(r => r.rebuilt).length,
    pilotlessSeats: +avg(rr.map(r => r.pilotlessSeats)).toFixed(2),
    crMean: Math.round(avg(rr.map(r => r.cr))),
  };
}
const campaignBuckets = {};
for (const [a, b] of [[1974, 1977], [1978, 1984], [1985, 1994], [1995, 2001]]) {
  campaignBuckets[`${a}-${b}`] = campaignBucket(campaign.flatMap(c => c.rows), a, b);
}
const campaignByYear = {};
for (const c of campaign) {
  for (const y of [...new Set(c.rows.map(r => r.year))].sort((a, b) => a - b)) {
    const rr = c.rows.filter(r => r.year === y);
    if (!campaignByYear[y]) campaignByYear[y] = { n: 0, win: 0, rounds: [], lostP: [], deaths: [], pilotless: [], rebuilt: 0, active: [] };
    const o = campaignByYear[y];
    o.n += rr.length; o.win += rr.filter(r => r.winner === 'player').length;
    o.rounds.push(...rr.map(r => r.roundsReal));
    o.lostP.push(...rr.map(r => r.lostP));
    o.deaths.push(...rr.map(r => r.deathsSummary));
    o.pilotless.push(...rr.map(r => r.pilotlessSeats));
    o.rebuilt += rr.filter(r => r.rebuilt).length;
    const yRec = c.yearly.find(x => x.year === y);
    o.active.push(yRec ? yRec.active : (rr[0] ? rr[0].activeAfter : 0));
  }
}
for (const y of Object.keys(campaignByYear)) {
  const o = campaignByYear[y];
  o.winRate = +pct(o.win, o.n).toFixed(1);
  o.roundsMean = +avg(o.rounds).toFixed(2);
  o.lostP = +avg(o.lostP).toFixed(2);
  o.deathsP = +avg(o.deaths).toFixed(2);
  o.pilotlessSeats = +avg(o.pilotless).toFixed(2);
  o.activeMean = +avg(o.active).toFixed(1);
}

// ============================================================
// 6. 汇总数据 & Markdown 表
// ============================================================
const matrixAgg = {};
for (const [key, rows] of matrixByCell) matrixAgg[key] = aggregate(rows);
const eraArchAgg = {};
for (const [key, rows] of eraArch) eraArchAgg[key] = { ...aggregate(rows), adv: advAgg(rows) };
const eraAgg = {};
for (const era of ERAS) {
  const rows = matrixRaw.filter(r => r.era === era);
  eraAgg[era] = { ...aggregate(rows), adv: advAgg(rows) };
}
const byIntensity = {};
for (const I of INTENSITIES) {
  const rows = matrixRaw.filter(r => r.intensity === I);
  byIntensity[I] = aggregate(rows);
}

const md = [];
const P = (s) => md.push(s);
P('# balance_sim 输出（自动生成，供 docs/BALANCE_BATTLE.md 引用）');
P('');
P(`模拟配置：年代 ${ERAS.join('/')}；烈度 ${INTENSITIES.join('/')}；练度 rookie/normal/ace；每格 ${SEEDS.length * BATTLES_PER_CELL} 场；主矩阵 ${matrixRaw.length} 场；dmgScale=${VAT.dmgScale}；MAX_ROUNDS=${VAT.maxRounds}。`);
P('');
P('## 表 A 胜率（%）');
P('| 年代 | 练度 | I4 | I7 | I10 |');
P('|---|---|---|---|---|');
for (const era of ERAS) for (const arch of ['rookie', 'normal', 'ace']) {
  const cells = INTENSITIES.map(I => matrixAgg[`${era}|${arch}|${I}`].winRate.toFixed(1));
  P(`| ${era} | ${arch} | ${cells.join(' | ')} |`);
}
P('');
P('## 表 B 回合均值 / 分布（各年代练度，合并烈度）');
P('| 年代 | 练度 | 回合均值 | 1-2 回合% | 3-4% | 5-8% | 9-10% | 10 回合% | 判定% | 崩溃% | 全灭% |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
for (const era of ERAS) for (const arch of ['rookie', 'normal', 'ace']) {
  const a = eraArchAgg[`${era}|${arch}`];
  P(`| ${era} | ${arch} | ${a.roundsMean} | ${a.roundBuckets['1-2']} | ${a.roundBuckets['3-4']} | ${a.roundBuckets['5-8']} | ${a.roundBuckets['9-10']} | ${a.maxRoundShare} | ${a.decisionShare} | ${a.typeShare.collapse || 0} | ${a.typeShare.annihilation || 0} |`);
}
P('');
P('## 表 C 双方伤害 / 击坠 / 阵亡 / 核心打击（合并烈度）');
P('| 年代 | 练度 | 我方伤害 | BETA 伤害 | 我方击坠 | 我方损失 | 我方阵亡 | BETA 阵亡 | 核心打击/场 | 有核心打击场% | 核心伤害占比% |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
for (const era of ERAS) for (const arch of ['rookie', 'normal', 'ace']) {
  const a = eraArchAgg[`${era}|${arch}`];
  P(`| ${era} | ${arch} | ${a.dmgP} | ${a.dmgE} | ${a.killsP} | ${a.lostP} | ${a.deathsP} | ${a.deathsE} | ${a.coreStrikes} | ${a.coreBattlesShare} | ${a.coreDmgShare} |`);
}
P('');
P('## 表 D 四结果占比（%，合并烈度）');
P('| 年代 | 练度 | 突破 | 进攻受挫 | 激烈交火 | 脱离接触 | 每场交火数 | 特殊卡使用率(攻/防)% |');
P('|---|---|---|---|---|---|---|---|');
for (const era of ERAS) for (const arch of ['rookie', 'normal', 'ace']) {
  const a = eraArchAgg[`${era}|${arch}`];
  P(`| ${era} | ${arch} | ${a.outcomeShare.breakthrough} | ${a.outcomeShare.countered} | ${a.outcomeShare.clash} | ${a.outcomeShare.disengage} | ${a.engagements} | ${a.specialAtkRate}/${a.specialDefRate} |`);
}
P('');
P('## 表 E 突破阶段 I—IV 分布（合并烈度，仅统计突破）');
P('| 年代 | 练度 | R1% | R2% | R3% | R4% | 核心打击来源(IV 直击/梯队推进) | 烟幕阻挡次数 |');
P('|---|---|---|---|---|---|---|---|');
for (const era of ERAS) for (const arch of ['rookie', 'normal', 'ace']) {
  const a = eraArchAgg[`${era}|${arch}`];
  P(`| ${era} | ${arch} | ${a.adv.share[1]} | ${a.adv.share[2]} | ${a.adv.share[3]} | ${a.adv.share[4]} | ${a.advR4Core}/${a.advBandCore} | ${a.advBlocked} |`);
}
P('');
P('## 表 F 极端对局');
P('| 对局 | 胜率% | 回合均值 | 1-2回合% | 10回合% | 判定% | 我方伤害 | BETA伤害 | 我方损失 | BETA损失 | 我方阵亡 |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
for (const e of extremes) P(`| ${e.name} | ${e.winRate.toFixed(1)} | ${e.roundsMean} | ${e.roundBuckets['1-2']} | ${e.maxRoundShare} | ${e.decisionShare} | ${e.dmgP} | ${e.dmgE} | ${e.lostP} | ${e.lostE} | ${e.deathsP} |`);
P('');
P('## 表 G 空席 / 预备影响');
P('| 场景 | 变体 | 胜率% | 回合均值 | 我方伤害 | BETA伤害 | 我方损失 | 我方阵亡 |');
P('|---|---|---|---|---|---|---|---|');
for (const [k, list] of Object.entries(vacancy)) for (const o of list) P(`| ${k} | ${o.variant} | ${o.winRate.toFixed(1)} | ${o.roundsMean} | ${o.dmgP} | ${o.dmgE} | ${o.lostP} | ${o.deathsP} |`);
P('');
P('## 表 H 卡牌效用（同一交火内强制对照，Δ = 与「本手牌 8 张均值」之差）');
P('| 卡 | 侧 | 特殊 | 死属性 | 样本 | Δscore | Δdmg | 生效失败% | 出现 | autoPick | pickRate% |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
for (const c of cardUtility) P(`| ${c.name}(${c.id}) | ${c.side} | ${c.special || ''} | ${c.deadStat ? '是' : ''} | ${c.samples} | ${c.deltaScore} | ${c.deltaDmg} | ${c.failRate} | ${c.appear} | ${c.picked} | ${c.pickRate} |`);
P('');
P('## 表 H2 特殊机制实测优劣（Δ 相对本手牌均值）');
P('| 特殊 | 样本 | Δscore | Δdmg | 条件未生效% | autoPick 选择率% |');
P('|---|---|---|---|---|---|');
for (const s of specialRows) P(`| ${s.special} | ${s.samples} | ${s.deltaScore} | ${s.deltaDmg} | ${s.failRate} | ${s.pickRate} |`);
P('');
P('## 表 I 真实战役长跑（1974—2001 周循环 + 真实 finishBattle）');
P('| 年段 | 场次 | 胜率% | 回合均值 | 1-2回合% | 10回合% | 我方损失/场 | 阵亡/场 | 重建次数 | 无机师席位/场 | CR 均值 |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
for (const [k, v] of Object.entries(campaignBuckets)) {
  if (!v.n) { P(`| ${k} | 0 | - | - | - | - | - | - | - | - | - |`); continue; }
  P(`| ${k} | ${v.n} | ${v.winRate} | ${v.roundsMean} | ${v.fast12} | ${v.max10} | ${v.lostP} | ${v.deathsP} | ${v.rebuilt} | ${v.pilotlessSeats} | ${v.crMean} |`);
}
P('');
P('## 表 I2 真实战役逐年（4 个种子合并）');
P('| 年份 | 场次 | 胜率% | 回合均值 | 我方损失/场 | 阵亡/场 | 无机师席位/场 | 重建 | 当年 active 机师(4 种子均值) |');
P('|---|---|---|---|---|---|---|---|---|');
for (const [y, v] of Object.entries(campaignByYear)) {
  P(`| ${y} | ${v.n} | ${v.winRate} | ${v.roundsMean} | ${v.lostP} | ${v.deathsP} | ${v.pilotlessSeats} | ${v.rebuilt} | ${v.activeMean} |`);
}
P('');
P('## 表 J 烈度汇总（全部练度合并）');
P('| 烈度 | 胜率% | 回合均值 | 我方伤害 | BETA伤害 | 我方损失 | 核心打击/场 | 判定% |');
P('|---|---|---|---|---|---|---|---|');
for (const I of INTENSITIES) { const a = byIntensity[I]; P(`| ${I} | ${a.winRate.toFixed(1)} | ${a.roundsMean} | ${a.dmgP} | ${a.dmgE} | ${a.lostP} | ${a.coreStrikes} | ${a.decisionShare} |`); }
P('');
P('## 表 K 特殊机制使用与失败率');
P('| 特殊 | 使用次数 | 条件未生效次数 | 未生效% |');
P('|---|---|---|---|');
const allSpecial = {};
for (const key of Object.keys(eraArchAgg)) {
  const a = eraArchAgg[key];
  for (const [k, v] of Object.entries(a.specialUse)) {
    if (!allSpecial[k]) allSpecial[k] = { use: 0, fail: 0 };
    allSpecial[k].use += v;
    allSpecial[k].fail += (a.specialFail[k] || 0);
  }
}
for (const [k, v] of Object.entries(allSpecial).sort((a, b) => b[1].use - a[1].use)) P(`| ${k} | ${v.use} | ${v.fail} | ${(100 * v.fail / v.use).toFixed(1)} |`);
P('');
P('## 表 L 测试路径 vs 真实游戏链路（同存档、I8）');
P('| 年代 | 练度 | 路径 | 胜率% | 回合均值 | 我方伤害 | BETA伤害 |');
P('|---|---|---|---|---|---|---|');
for (const [k, a] of Object.entries(pathCompare)) {
  const [era, arch, path] = k.split('|');
  P(`| ${era} | ${arch} | ${path} | ${a.winRate.toFixed(1)} | ${a.roundsMean} | ${a.dmgP} | ${a.dmgE} |`);
}
P('');

const output = {
  generatedAt: new Date().toISOString(),
  config: { ERAS, INTENSITIES, SEEDS, BATTLES_PER_CELL, ARCH_TRAIN, matrixBattles: matrixRaw.length, dmgScale: VAT.dmgScale, maxRounds: VAT.maxRounds },
  matrixAgg, eraArchAgg, eraAgg, byIntensity, adv: Object.fromEntries(Object.entries(eraArchAgg).map(([k, v]) => [k, v.adv])),
  pathCompare,
  extremes, vacancy, cardUtility, cardSummary, specialRows, campaignBuckets, campaignByYear,
  campaignYearly: campaign.map(c => ({ seed: c.seed, battles: c.battles, wins: c.wins, rebuilds: c.rebuilds, yearly: c.yearly.slice(0, 40) })),
  campaignBattles: campaign.flatMap(c => c.rows),
  markdown: md.join('\n'),
};
fs.writeFileSync(OUT_JSON, JSON.stringify(output, null, 2));
fs.writeFileSync(path.join(HERE, 'balance_tables.md'), md.join('\n'));
console.log(`\n已写出：${OUT_JSON}`);
console.log(`已写出：${path.join(HERE, 'balance_tables.md')}`);
