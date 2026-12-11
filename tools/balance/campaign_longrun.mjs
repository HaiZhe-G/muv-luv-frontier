// 战役长跑探针（临时工具，不属于游戏本体）：真实链路 1974—2001
//   newGame(seed) → Campaign.advanceWeek → (battleDue) Battle.createBattle → Battle.autoBattle
//   → Campaign.finishBattle → 循环，直到 campaignEnd。
// 玩家侧只模拟“年初换装”（与 app.js buyMecha / 报告 campaignRun 同口径），其余后勤（补员/维修/
// 重建/转正）全部由模拟层自动处理，确保测到的是游戏真实自动链路。
//
// 用法：
//   node tools/balance/campaign_longrun.mjs                 # 默认 2 个种子、全 27 年、带换装
//   node tools/balance/campaign_longrun.mjs --seeds 4 --no-buy
//   node tools/balance/campaign_longrun.mjs --json out.json
//   node tools/balance/campaign_longrun.mjs --quiet         # 只打表
import { newGame, addRes, createUnitFromChassis } from '../../js/core/state.js';
import { SEATS } from '../../js/core/util.js';
import { DATA } from '../../js/data/index.js';
import * as Campaign from '../../js/sim/campaign.js';
import * as Battle from '../../js/sim/battle.js';
import * as Mecha from '../../js/sim/mecha.js';

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : def;
};
const flag = name => argv.includes('--' + name);
const SEED_COUNT = Math.max(1, Number(arg('seeds', 2)) || 2);
const BUY = !flag('no-buy');
const JSON_OUT = arg('json', null);
const QUIET = flag('quiet');
const MAX_YEARS = Math.max(0, Number(arg('maxYears', 0)) || 0); // 0 = 全 27 年
const SEEDS = Array.from({ length: SEED_COUNT }, (_, i) => [20241207, 4242, 777, 31415, 99, 12345][i] || 1000 + i);

function sum(o) { return Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0); }

// 年初换装：买 1—2 台“当年代已解锁、综合最强、买得起”的底盘（对齐 app.js buyMecha 价格），
// 并把超过 14 台的旧机退役（模拟玩家用新机体替换旧机体，而不是无限囤积）。
function yearlyRefit(state) {
  if (!BUY) return 0;
  const unlocked = (DATA.mecha || []).filter(m => m && Number(m.year) <= Number(state.year) &&
    (!state.tech || !state.tech.nodes || !state.tech.nodes[m.id] || state.tech.nodes[m.id].unlocked));
  if (!unlocked.length) return 0;
  unlocked.sort((a, b) => (Number(b.gen) - Number(a.gen)) || (sum(b.stats) - sum(a.stats)));
  let bought = 0;
  for (let n = 0; n < 2; n++) {
    const cost = 800 + (Number(unlocked[0].gen) || 1) * 900;
    if (Number(state.resources.CR) < cost + 2500) break;
    addRes(state, 'CR', -cost);
    state.units.push(createUnitFromChassis(state, unlocked[0], 0));
    bought++;
  }
  // 退役旧机：把最旧/最弱的机体移出部队（12 席 + 少量备用足够）
  const MAX_UNITS = 14;
  if (state.units.length > MAX_UNITS) {
    const keep = new Set([...Object.values(state.seats || {}), ...(state.reserves || [])].filter(Boolean));
    const extra = state.units
      .filter(u => u && !keep.has(u.id))
      .sort((a, b) => (Number(a.gen) - Number(b.gen)) || (sum(a.stats) - sum(b.stats)));
    const need = state.units.length - MAX_UNITS;
    const remove = new Set(extra.slice(0, need).map(u => u.id));
    if (remove.size) {
      for (const u of state.units) {
        if (!remove.has(u.id)) continue;
        if (u.pilotId) { const p = state.pilots.find(x => x && x.id === u.pilotId); if (p) { p.mechId = null; p.seat = null; } }
      }
      state.units = state.units.filter(u => !remove.has(u.id));
    }
  }
  if (bought) { try { Mecha.autoAssign(state); } catch (e) { /* ignore */ } }
  return bought;
}

function pilotStats(state) {
  const pilots = state.pilots || [];
  const by = s => pilots.filter(p => p && p.status === s).length;
  const seats = SEATS.filter(s => state.seats && state.seats[s]).length;
  let crewed = 0;
  for (const s of SEATS) {
    const u = (state.units || []).find(x => x && x.id === state.seats[s]);
    if (u && u.pilotId) crewed++;
  }
  const alive = pilots.filter(p => p && p.status !== 'dead' && p.status !== 'retired').length;
  return {
    active: by('active'), cadet: by('cadet'), injured: by('injured'),
    retired: by('retired'), dead: by('dead'),
    alivePilots: alive, seats, crewed,
    units: (state.units || []).length,
    readyUnits: (state.units || []).filter(u => u && u.status === 'ready').length,
    repairUnits: (state.units || []).filter(u => u && u.status === 'repair').length,
  };
}

function run(seed) {
  const state = newGame(seed);
  const rows = [];
  const yearly = [];
  let lastYear = state.year;
  let battles = 0, wins = 0, rebuilds = 0, totalDeaths = 0, totalInjured = 0, totalLosses = 0;
  let fullRebuilds = 0, emergencies = 0;
  // 经济流水（kCR）
  const econ = { repairCR: 0, repairPART: 0, emergencyCR: 0, emergencyPART: 0, recruit: 0, battleReward: 0, deathComp: 0, minCR: Infinity, maxCR: 0 };
  const types = {};
  const winners = {};
  let pendingStart = null;
  let guard = 0;
  // 年初快照（记录上一年的增量）
  let prev = { battles: 0, wins: 0, rebuilds: 0, fullRebuilds: 0, emergencies: 0, deaths: 0, injured: 0 };
  const snapshot = (year, cur) => ({
    year,
    battles: cur.battles - prev.battles,
    wins: cur.wins - prev.wins,
    rebuilds: cur.rebuilds - prev.rebuilds,
    fullRebuilds: cur.fullRebuilds - prev.fullRebuilds,
    emergencies: cur.emergencies - prev.emergencies,
    deaths: cur.deaths - prev.deaths,
    injured: cur.injured - prev.injured,
    ...pilotStats(state),
    cr: Math.round(Number(state.resources.CR) || 0),
    pilotlessSeats: SEATS.filter(s => {
      const u = (state.units || []).find(x => x && x.id === state.seats[s]);
      return !u || !u.pilotId;
    }).length,
  });
  const startYear = state.year;
  while (!(state.flags && state.flags.campaignEnd) && guard++ < 2200) {
    if (MAX_YEARS && state.year >= startYear + MAX_YEARS) break;
    const step = Campaign.advanceWeek(state);
    if (step.report && step.report.repair) {
      econ.repairCR += Number(step.report.repair.spentCR) || 0;
      econ.repairPART += Number(step.report.repair.spentPART) || 0;
    }
    if (step.personnel && step.personnel.recruited) econ.recruit += step.personnel.recruited;
    const crNow = Number(state.resources.CR) || 0;
    if (crNow < econ.minCR) econ.minCR = crNow;
    if (crNow > econ.maxCR) econ.maxCR = crNow;
    if (state.year !== lastYear) {
      yearly.push(snapshot(lastYear, { battles, wins, rebuilds, fullRebuilds, emergencies, deaths: totalDeaths, injured: totalInjured }));
      prev = { battles, wins, rebuilds, fullRebuilds, emergencies, deaths: totalDeaths, injured: totalInjured };
      lastYear = state.year;
      if (state.year <= 2001) yearlyRefit(state);
    }
    if (step.battleDue) {
      const enemy = step.enemy || Campaign.makeEnemy(state, step.mission);
      pendingStart = pilotStats(state);
      const b = Battle.createBattle(state, enemy);
      const r0 = Battle.autoBattle(state, b); // 与 app.js autoBattle 同一条真实链路
      const result = (r0 && r0.result) || (b && b.result) || { winner: 'draw' };
      const sm = Campaign.finishBattle(state, result, b);
      battles++;
      if (sm.emergency) {
        econ.emergencyCR += Number(sm.emergency.spentCR) || 0;
        econ.emergencyPART += Number(sm.emergency.spentPART) || 0;
      }
      econ.battleReward += Number(sm.reward && sm.reward.CR) || 0;
      econ.deathComp += Number(sm.deathComp) || 0;
      if (result.winner === 'player') wins++;
      rebuilds += sm.rebuilt ? 1 : 0;
      fullRebuilds += sm.fullRebuild ? 1 : 0;
      emergencies += sm.emergency ? 1 : 0;
      totalDeaths += (sm.dead || []).length;
      totalInjured += (sm.injured || []).length;
      const lost = (result.playerUnits || []).filter(u => u && u.destroyed).length;
      totalLosses += lost;
      types[result.type || '?'] = (types[result.type || '?'] || 0) + 1;
      winners[result.winner || '?'] = (winners[result.winner || '?'] || 0) + 1;
      rows.push({
        year: state.year, week: state.week,
        grade: step.mission ? step.mission.grade : 'B',
        winner: result.winner, type: result.type,
        rounds: result.rounds, pitches: result.pitches,
        lost, aliveEnd: result.player ? result.player.alive : null,
        deaths: (sm.dead || []).length, injured: (sm.injured || []).length, rawDeaths: sm.rawDeaths || 0,
        rebuilt: !!sm.rebuilt, fullRebuild: !!sm.fullRebuild, emergency: !!sm.emergency,
        seatsBefore: state.pilots.filter(p => p.status === 'dead').length,
        pilotlessBefore: pendingStart ? pendingStart.seats - pendingStart.crewed : null,
        activeAfter: pilotStats(state).active,
        cr: Math.round(Number(state.resources.CR) || 0),
      });
    }
  }
  // 最后一个年份（若跨年后已无新战斗，避免追加一条空行）
  const finalSnap = snapshot(lastYear, { battles, wins, rebuilds, fullRebuilds, emergencies, deaths: totalDeaths, injured: totalInjured });
  if (finalSnap.battles > 0 || !yearly.length) yearly.push(finalSnap);
  return { seed, rows, yearly, battles, wins, rebuilds, fullRebuilds, emergencies, totalDeaths, totalInjured, totalLosses, types, winners, state, econ };
}

const runs = [];
for (const seed of SEEDS) {
  const t0 = Date.now();
  const r = run(seed);
  runs.push(r);
  if (!QUIET) {
    console.log(`seed ${seed}: ${r.battles} 场 / 胜率 ${(100 * r.wins / Math.max(1, r.battles)).toFixed(1)}% / 全量重建 ${r.fullRebuilds} / 紧急整备 ${r.emergencies} / 阵亡 ${r.totalDeaths} / 终局 active ${r.yearly.at(-1).active} / ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}

const years = [...new Set(runs.flatMap(r => r.yearly.map(y => y.year)))].sort((a, b) => a - b);
const perYear = [];
for (const y of years) {
  const ys = runs.map(r => r.yearly.find(x => x.year === y)).filter(Boolean);
  if (!ys.length) continue;
  const totBattles = ys.reduce((a, x) => a + x.battles, 0);
  const totWins = ys.reduce((a, x) => a + x.wins, 0);
  const deaths = ys.reduce((a, x) => a + x.deaths, 0);
  perYear.push({
    year: y,
    battles: Math.round(totBattles / ys.length * 10) / 10,
    winRate: totBattles ? +(100 * totWins / totBattles).toFixed(1) : null,
    deaths: Math.round(deaths / ys.length * 100) / 100,
    rebuilt: +(ys.reduce((a, x) => a + x.rebuilds, 0) / ys.length).toFixed(2),
    fullRebuilds: +(ys.reduce((a, x) => a + x.fullRebuilds, 0) / ys.length).toFixed(2),
    emergencies: +(ys.reduce((a, x) => a + x.emergencies, 0) / ys.length).toFixed(2),
    active: +(ys.reduce((a, x) => a + x.active, 0) / ys.length).toFixed(1),
    cadet: +(ys.reduce((a, x) => a + x.cadet, 0) / ys.length).toFixed(1),
    injured: +(ys.reduce((a, x) => a + x.injured, 0) / ys.length).toFixed(1),
    crewed: +(ys.reduce((a, x) => a + x.crewed, 0) / ys.length).toFixed(1),
    readyUnits: +(ys.reduce((a, x) => a + x.readyUnits, 0) / ys.length).toFixed(1),
    cr: Math.round(ys.reduce((a, x) => a + x.cr, 0) / ys.length),
    pilotlessSeats: +(ys.reduce((a, x) => a + x.pilotlessSeats, 0) / ys.length).toFixed(2),
  });
}

const totalDeaths = runs.reduce((a, r) => a + r.totalDeaths, 0);
const totalBattles = runs.reduce((a, r) => a + r.battles, 0);
const firstYear = runs[0].yearly[0].year, lastYear = years.at(-1);
const span = Math.max(1, lastYear - firstYear + 1);
const summary = {
  seeds: SEEDS, battles: totalBattles, winRate: +(100 * runs.reduce((a, r) => a + r.wins, 0) / Math.max(1, totalBattles)).toFixed(1),
  rebuilds: runs.reduce((a, r) => a + r.rebuilds, 0),
  fullRebuilds: runs.reduce((a, r) => a + r.fullRebuilds, 0),
  emergencies: runs.reduce((a, r) => a + r.emergencies, 0),
  deathsPerYear: +(totalDeaths / runs.length / span).toFixed(2),
  deaths: totalDeaths,
  endActive: runs.map(r => r.yearly.at(-1).active),
  endCr: runs.map(r => r.yearly.at(-1).cr),
  maxCr: Math.max(...runs.flatMap(r => r.yearly.map(y => y.cr))),
  types: runs.reduce((a, r) => { for (const [k, v] of Object.entries(r.types)) a[k] = (a[k] || 0) + v; return a; }, {}),
  winners: runs.reduce((a, r) => { for (const [k, v] of Object.entries(r.winners)) a[k] = (a[k] || 0) + v; return a; }, {}),
  years: span,
  econ: (() => {
    const sum = (k) => Math.round(runs.reduce((a, r) => a + (r.econ[k] || 0), 0) / runs.length);
    return {
      repairCR: sum('repairCR'), repairPART: sum('repairPART'),
      emergencyCR: sum('emergencyCR'), emergencyPART: sum('emergencyPART'),
      recruit: runs.reduce((a, r) => a + r.econ.recruit, 0) / runs.length,
      battleReward: sum('battleReward'), deathComp: sum('deathComp'),
      minCR: Math.min(...runs.map(r => r.econ.minCR)), maxCR: Math.max(...runs.map(r => r.econ.maxCR)),
    };
  })(),
};

if (!QUIET) {
  console.log('\n年度表（多种子均值）');
  console.log('年份 场次 胜率% 阵亡 全量重建 紧急整备 在役 学员 伤员 上机席 可用机 空席 CR');
  for (const y of perYear) {
    console.log([y.year, y.battles, y.winRate, y.deaths, y.fullRebuilds, y.emergencies, y.active, y.cadet, y.injured, y.crewed, y.readyUnits, y.pilotlessSeats, y.cr].join(' '));
  }
  console.log('\n汇总', JSON.stringify(summary));
}

if (JSON_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(JSON_OUT, JSON.stringify({ perYear, summary, runs: runs.map(r => ({ seed: r.seed, yearly: r.yearly, rows: r.rows })) }, null, 2));
  console.log('已写出', JSON_OUT);
}
