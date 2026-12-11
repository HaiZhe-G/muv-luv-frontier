// tools/balance/tune_verify.mjs — 战斗调参验证脚本（battle-tuner）
// 用途：真实 campaign.makeEnemy 链路的 500 场、跨年份曲线、等级曲线、
//       真实战役长跑（阵亡/年）、autoPick 卡牌选择率、空席/交火统计。
// 运行：node tools/balance/tune_verify.mjs [--quick]
// 只读源码；不改任何源码文件。
import { newGame } from '../../js/core/state.js';
import {
  createBattle, battleStep, autoBattle,
  BATTLE_TUNING, ENEMY_SCALING, BATTLE_CONST,
} from '../../js/sim/battle.js';
import { makeEnemy, buildScheduleForYear } from '../../js/sim/campaign.js';
import * as Campaign from '../../js/sim/campaign.js';
import { trainWeek } from '../../js/sim/training.js';
import { DATA } from '../../js/data/index.js';

const QUICK = process.argv.includes('--quick');
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const pct = (n, d) => (100 * n / Math.max(1, d)).toFixed(1);
const round1 = n => Math.round(n * 10) / 10;

const SEAT_PRIMARY = { P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR', P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG' };
function seatOf(s, p) { if (p.seat) return p.seat; const u = s.units.find(x => x.id === p.mechId); return u ? u.seat : null; }
function focus(s) { for (const p of s.pilots) { const st = seatOf(s, p); const pr = st ? SEAT_PRIMARY[st] : 'ACC'; p.focus = st ? [pr, 'ACC'] : ['ACC', 'MOB']; } }
const cache = new Map();
function eraState(seed, year, weeks, chassisId) {
  const key = `${seed}|${year}|${weeks}|${chassisId}`;
  if (cache.has(key)) return cache.get(key);
  const s = newGame(seed);
  for (let i = 0; i < weeks; i++) { focus(s); trainWeek(s); }
  const m = DATA.mecha.find(x => x.id === chassisId);
  if (m) {
    for (const u of s.units) {
      u.chassisId = m.id; u.name = m.name; u.gen = m.gen; u.maxHp = m.hp; u.hp = m.hp;
      u.stats = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...m.stats };
    }
  }
  s.year = year; s.week = 1; s.frontId = 'FR-01';
  s.ident = 0;
  cache.set(key, s);
  return s;
}
function gradeOf(g) { return g === 'S' ? 2 : g === 'A' ? 1 : g === 'B' ? 0 : -1; }
function realMissions(state, year, count, salt = 0) {
  const sched = buildScheduleForYear(state, year);
  const list = [];
  const grades = sched.map(m => m.grade);
  while (list.length < count) list.push(grades[(list.length + salt) % Math.max(1, grades.length)] || 'B');
  return list;
}
function runOne(state, enemy, opts = {}) {
  const b = createBattle(state, enemy);
  let steps = 0, zero = 0, engagements = 0, specials = { atk: 0, def: 0, atkSpecial: 0, defSpecial: 0 };
  while (!b.result && steps < 600) {
    if (opts.track) {
      const p = b.pending;
      if (p) {
        const ap = (p.atkParticipants || []).filter(u => u && u.present && u.alive).length;
        const dp = (p.defParticipants || []).filter(u => u && u.present && u.alive).length;
        if (ap === 0 || dp === 0) zero++;
      }
    }
    battleStep(state, b, null);
    steps++;
    if (opts.track && b.last) {
      engagements++;
      const last = b.last;
      specials.atk++; specials.def++;
      if (last.atkSpecial) specials.atkSpecial++;
      if (last.defSpecial) specials.defSpecial++;
      if (last.atkCard) window_atkPick[last.atkCard.id] = (window_atkPick[last.atkCard.id] || 0) + 1;
      if (last.defCard) window_defPick[last.defCard.id] = (window_defPick[last.defCard.id] || 0) + 1;
    }
  }
  return { b, r: b.result, steps, zero, engagements, specials };
}
const window_atkPick = {};
const window_defPick = {};

function summarize(rows = {}) {
  const n = rows.win;
  return {
    n,
    win: +pct(rows.win, n),
  };
}

// ---------- 1) 1974 真实 makeEnemy 链路 500 场 ----------
function realChain1974(N) {
  const seeds = [2024, 777, 12345, 555, 909];
  const rows = [];
  let zero = 0, zeroBattles = 0, engagements = 0;
  const atkSpecialUse = { n: 0, hit: 0 }, defSpecialUse = { n: 0, hit: 0 };
  for (const seed of seeds) {
    const s = newGame(seed);
    const grades = realMissions(s, 1974, Math.ceil(N / seeds.length) + 1);
    for (let i = 0; i < Math.ceil(N / seeds.length) && rows.length < Math.min(N, 500); i++) {
      const grade = grades[i % grades.length];
      const mission = { id: `T74-${seed}-${i}`, grade, enemyGrade: gradeOf(grade), intensity: 8 };
      const out = runOne(s, makeEnemy(s, mission), { track: true });
      if (!out.r) continue;
      rows.push(out.r);
      if (out.zero > 0) zeroBattles++;
      zero += out.zero;
      engagements += out.engagements;
    }
  }
  const n = rows.length;
  const rounds = rows.map(r => r.rounds);
  const in58 = rounds.filter(r => r >= 5 && r <= 8).length;
  return {
    n,
    win: +pct(rows.filter(r => r.winner === 'player').length, n),
    meanRounds: +mean(rounds).toFixed(2),
    r58: +pct(in58, n),
    r10: +pct(rounds.filter(r => r >= 10).length, n),
    dmgP: Math.round(mean(rows.map(r => r.stats.player.damage))),
    dmgE: Math.round(mean(rows.map(r => r.stats.enemy.damage))),
    lostP: round1(mean(rows.map(r => r.player.destroyed))),
    lostE: round1(mean(rows.map(r => r.enemy.destroyed))),
    deaths: round1(mean(rows.map(r => r.deaths.player))),
    deathsE: round1(mean(rows.map(r => r.deaths.enemy))),
    zero, zeroBattles, meanEngagements: round1(engagements / n),
    specialUseAtk: +pct(rows.reduce((s, r) => s + 0, 0), 1), // 占位，见全局卡统计
  };
}

// ---------- 2) 跨年份曲线：1974/1985/2001 各 100 场（真实战役玩家强度参考） ----------
function crossYear(N) {
  const plan = [
    { year: 1974, weeks: 0, chassis: 'F-4', label: '1974 新编成 F-4' },
    { year: 1985, weeks: 20, chassis: 'F-4', label: '1985 常规 F-4/20w' },
    { year: 2001, weeks: 20, chassis: 'Type-94', label: '2001 常规 Type-94/20w' },
  ];
  const seeds = [2024, 777, 12345];
  const out = [];
  for (const p of plan) {
    const rows = [];
    for (const seed of seeds) {
      const st = eraState(seed, p.year, p.weeks, p.chassis);
      const grades = realMissions(st, p.year, Math.ceil(N / seeds.length) + 1);
      for (let i = 0; i < Math.ceil(N / seeds.length) && rows.length < N; i++) {
        const grade = grades[i % grades.length];
        const mission = { id: `TY-${p.year}-${seed}-${i}`, grade, enemyGrade: gradeOf(grade), intensity: 8 };
        const r = runOne(st, makeEnemy(st, mission)).r;
        if (r) rows.push(r);
      }
    }
    const n = rows.length;
    const rounds = rows.map(r => r.rounds);
    out.push({
      label: p.label,
      n,
      win: +pct(rows.filter(r => r.winner === 'player').length, n),
      meanRounds: +mean(rounds).toFixed(2),
      r58: +pct(rounds.filter(r => r >= 5 && r <= 8).length, n),
      r10: +pct(rounds.filter(r => r >= 10).length, n),
      dmgP: Math.round(mean(rows.map(r => r.stats.player.damage))),
      dmgE: Math.round(mean(rows.map(r => r.stats.enemy.damage))),
      lostP: round1(mean(rows.map(r => r.player.destroyed))),
      deaths: round1(mean(rows.map(r => r.deaths.player))),
      deathsE: round1(mean(rows.map(r => r.enemy.deaths))),
    });
  }
  return out;
}

// ---------- 3) 等级曲线 C/B/A/S × 1974/1985/1995/2001（真实战役玩家强度参考） ----------
function gradeCurve(N) {
  const plan = [
    { year: 1974, weeks: 0, chassis: 'F-4', label: '1974 新编成' },
    { year: 1974, weeks: 20, chassis: 'F-4', label: '1974 训练20w' },
    { year: 1985, weeks: 20, chassis: 'F-4', label: '1985 常规' },
    { year: 1995, weeks: 20, chassis: 'Type-89', label: '1995 常规' },
    { year: 2001, weeks: 20, chassis: 'Type-94', label: '2001 常规' },
  ];
  const seeds = QUICK ? [2024, 777] : [2024, 777, 12345];
  const out = [];
  for (const p of plan) {
    const row = { label: p.label, grades: {} };
    for (const g of ['C', 'B', 'A', 'S']) {
      const rows = [];
      for (const seed of seeds) {
        const st = eraState(seed, p.year, p.weeks, p.chassis);
        for (let i = 0; i < Math.ceil(N / seeds.length); i++) {
          const mission = { id: `TC-${p.year}-${p.weeks}-${g}-${seed}-${i}`, grade: g, enemyGrade: gradeOf(g), intensity: 8 };
          const r = runOne(st, makeEnemy(st, mission)).r;
          if (r) rows.push(r);
        }
      }
      const n = rows.length;
      row.grades[g] = {
        n,
        win: Math.round(100 * rows.filter(r => r.winner === 'player').length / n),
        rounds: +mean(rows.map(r => r.rounds)).toFixed(2),
        hp: Math.round(mean(rows.map(r => r.enemy.maxHp))),
      };
    }
    out.push(row);
  }
  return out;
}

// ---------- 4) 真实战役长跑：engine 阵亡/实际阵亡/重建 ----------
function campaignRun(seed, maxWeeks = 2000) {
  const s = newGame(seed);
  const perYear = {};
  let battles = 0, wins = 0, rebuilds = 0, guard = 0;
  let prevDead = 0;
  while (!s.flags.campaignEnd && guard++ < maxWeeks) {
    const y = s.year;
    const out = Campaign.advanceWeek(s);
    if (out.battleDue && out.enemy) {
      const b = createBattle(s, out.enemy);
      const r = autoBattle(s, b).result || (s.battle && s.battle.result);
      let sum = null;
      try { sum = Campaign.finishBattle(s, r || {}, b); } catch (e) { return { seed, battles, wins, perYear, rebuilds, error: String(e && e.message || e) }; }
      battles++;
      if (r && r.winner === 'player') wins++;
      const deadNow = s.pilots.filter(p => p.status === 'dead').length;
      const engineDeaths = (r && r.deaths && Number(r.deaths.player)) || 0;
      const yr = perYear[y] || (perYear[y] = { battles: 0, wins: 0, engineDeaths: 0, realDeaths: 0, rebuilt: 0 });
      yr.battles++; if (r && r.winner === 'player') yr.wins++;
      yr.engineDeaths += engineDeaths;
      yr.realDeaths += Math.max(0, deadNow - prevDead);
      prevDead = deadNow;
      if (sum && sum.rebuilt) { rebuilds++; yr.rebuilt++; }
    }
  }
  return { seed, battles, wins, perYear, rebuilds, guard };
}

// ---------- 5) autoPick 卡牌使用率 ----------
function cardUsage(N) {
  const seeds = [2024, 777, 12345];
  let atkTotal = 0, atkSpecial = 0, defTotal = 0, defSpecial = 0;
  const pickCount = {};
  const specialCount = {};
  for (const seed of seeds) {
    const st = eraState(seed, 1985, 80, 'F-14');
    for (let i = 0; i < Math.ceil(N / seeds.length); i++) {
      const mission = { id: `CU-${seed}-${i}`, grade: 'B', enemyGrade: 0, intensity: 7 };
      const b = createBattle(st, makeEnemy(st, mission));
      let steps = 0;
      while (!b.result && steps < 600) {
        battleStep(st, b, null);
        steps++;
        const last = b.last;
        if (!last) continue;
        const playerCard = last.atkSide === 'player' ? last.atkCard : last.defCard;
        const playerSpecial = last.atkSide === 'player' ? last.atkSpecial : last.defSpecial;
        if (last.atkSide === 'player') { atkTotal++; if (last.atkSpecial) atkSpecial++; }
        else { defTotal++; if (last.defSpecial) defSpecial++; }
        if (playerCard) pickCount[playerCard.id] = (pickCount[playerCard.id] || 0) + 1;
        if (playerSpecial) specialCount[playerSpecial] = (specialCount[playerSpecial] || 0) + 1;
      }
    }
  }
  return { atkTotal, atkSpecial, defTotal, defSpecial, pickCount, specialCount };
}

console.log('===== 常数快照 =====');
console.log('BATTLE_TUNING', JSON.stringify(BATTLE_TUNING));
console.log('ENEMY_SCALING', JSON.stringify(ENEMY_SCALING));
console.log('CHANCE', BATTLE_CONST.CHANCE_BASE, BATTLE_CONST.CHANCE_SLOPE, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX,
  '| INJ', BATTLE_CONST.INJ_BASE, '| DEATH', BATTLE_CONST.DEATH_BASE,
  '| phaseCap', BATTLE_CONST.MAX_ENGAGEMENTS_PER_PHASE);

const t0 = Date.now();
const r74 = realChain1974(QUICK ? 120 : 500);
console.log('\n===== 1) 1974 真实 makeEnemy 链路 =====');
console.log(JSON.stringify(r74, null, 1));

const cy = crossYear(QUICK ? 40 : 100);
console.log('\n===== 2) 跨年份曲线（真实 makeEnemy） =====');
console.log('| 场景 | N | 胜率% | 回合 | 5-8回合% | 10回合% | 我伤 | 敌伤 | 我损失 | 我阵亡 | 敌阵亡 |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of cy) console.log(`| ${r.label} | ${r.n} | ${r.win} | ${r.meanRounds} | ${r.r58} | ${r.r10} | ${r.dmgP} | ${r.dmgE} | ${r.lostP} | ${r.deaths} | ${r.deathsE} |`);

const gc = gradeCurve(QUICK ? 40 : 80);
console.log('\n===== 3) 等级曲线（C/B/A/S，真实 makeEnemy，I8） =====');
console.log('| 场景 | C 胜率/回合 | B 胜率/回合 | A 胜率/回合 | S 胜率/回合 | 敌方HP C/B/A/S |');
console.log('|---|---|---|---|---|---|');
for (const row of gc) {
  const g = row.grades;
  console.log(`| ${row.label} | ${g.C.win}/${g.C.rounds} | ${g.B.win}/${g.B.rounds} | ${g.A.win}/${g.A.rounds} | ${g.S.win}/${g.S.rounds} | ${g.C.hp}/${g.B.hp}/${g.A.hp}/${g.S.hp} |`);
}

const seeds = QUICK ? [2024] : [2024, 777];
console.log('\n===== 4) 真实战役长跑（engine 阵亡/实际阵亡/重建） =====');
for (const seed of seeds) {
  const cr = campaignRun(seed);
  if (cr.error) { console.log(`seed ${seed}: ERROR ${cr.error}`); continue; }
  let engineDeaths = 0, realDeaths = 0;
  console.log(`seed ${seed}: ${cr.battles} 场 / 胜率 ${pct(cr.wins, cr.battles)}% / 重建 ${cr.rebuilds} 次 / guard ${cr.guard}`);
  for (const y of Object.keys(cr.perYear).sort()) {
    const yr = cr.perYear[y];
    engineDeaths += yr.engineDeaths; realDeaths += yr.realDeaths;
    console.log(`  ${y}: 场次 ${yr.battles} 胜率 ${pct(yr.wins, yr.battles)}% 引擎阵亡 ${yr.engineDeaths} 实际阵亡 ${yr.realDeaths} 重建 ${yr.rebuilt}`);
  }
  console.log(`  合计 engine 阵亡 ${engineDeaths} => ${(engineDeaths / Math.max(1, cr.battles)).toFixed(2)}/场`);
  console.log(`  合计 实际阵亡 ${realDeaths} => ${(realDeaths / Math.max(1, cr.battles)).toFixed(2)}/场`);
}

const cu = cardUsage(QUICK ? 90 : 180);
console.log('\n===== 5) 玩家 autoPick 卡牌使用率 =====');
console.log(`玩家进攻交火 ${cu.atkTotal} 次，特殊卡 ${cu.atkSpecial} 次（${pct(cu.atkSpecial, cu.atkTotal)}%）；防御交火 ${cu.defTotal} 次，特殊卡 ${cu.defSpecial} 次（${pct(cu.defSpecial, cu.defTotal)}%）`);
const picks = Object.entries(cu.pickCount).sort((a, b) => b[1] - a[1]);
const totalPicks = picks.reduce((s, x) => s + x[1], 0);
console.log('玩家选牌 Top12: ' + picks.slice(0, 12).map(([id, n]) => `${id} ${pct(n, totalPicks)}%`).join(' | '));
const normalPick = picks.filter(([id]) => !String(id).includes('SP')).reduce((s, x) => s + x[1], 0);
console.log(`特殊卡占玩家选牌 ${pct(picks.filter(([id]) => String(id).startsWith('SP')).reduce((s, x) => s + x[1], 0), totalPicks)}%`);
console.log('特殊机制次数: ' + Object.entries(cu.specialCount).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}`).join(' '));
console.log(`\n耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
