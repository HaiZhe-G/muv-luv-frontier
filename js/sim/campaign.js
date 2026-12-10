// 战役周循环：推进一周 / 选战线 / 战后结算 / 固定战斗日程 / 随机事件（纯逻辑，不碰 DOM）
// 依据：docs/SPEC.md §1/§2/§3/§9；讨论稿 07 §2.3（固定赛事 6—10 场/年）、11 §4/§6（周经济、
// 月拨 6,000→14,000 kCR）、12 §2.1（8 资源、月结）、14 §8（无失败，全灭→重建）。
import { clamp, ri, rng, pick, weightedPick, dateLabel, SEATS } from '../core/util.js';
import { log, addRes, getPilot, getUnit, dateStr, recruitPilot } from '../core/state.js';
import { DATA } from '../data/index.js';
import { trainWeek } from './training.js';
import { resourceTick, repairTick } from './base.js';
import { techTick } from './tech.js';
import { createUnit, autoAssign } from './mecha.js';

const START_YEAR = 1974;
const END_YEAR = 2001;

// 赛事奖励档位（kCR，12 唯一源；11 §9.1）
export const GRADE_REWARD = {
  S: { CR: 800, SUP: 60, PART: 3, REP: 5, DATA: 11 },
  A: { CR: 500, SUP: 40, PART: 2, REP: 3, DATA: 8 },
  B: { CR: 300, SUP: 25, PART: 1, REP: 2, DATA: 5 },
  C: { CR: 150, SUP: 12, PART: 1, REP: 1, DATA: 3 }
};

const GRADE_NAME = { S: '历史节点战', A: '战线主作战', B: '防卫支援战', C: '例行交战' };
const TERRAINS = ['平原', '城市', '山地', '海岸', '巢穴内部', '遮蔽'];
const HISTORIC_S_YEARS = new Set([1978, 1983, 1998, 1999, 2001]);

function fronts() { return DATA.fronts || []; }
function eventsData() { return DATA.events || []; }

export function getFront(state) {
  return fronts().find(f => f && f.id === state.frontId) || fronts()[0] || null;
}

function absWeek(year, week) { return (Number(year) - START_YEAR) * 52 + (Number(week) - 1); }

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function intField(result, keys, fallback = 0) {
  for (const k of keys) {
    if (result && result[k] !== undefined && result[k] !== null && Number.isFinite(Number(result[k]))) return Math.max(0, Math.round(Number(result[k])));
  }
  return fallback;
}

// 「年份 → 周号」分区：1974 序章 W27 建队，先 8 周训练再打首战（W35 起）；1975 起按春/夏/秋三段
function seasonWeeks(year) {
  if (Number(year) <= 1974) return [[35, 41], [42, 47], [48, 51]];
  return [[3, 12], [23, 30], [41, 49]];
}

// 构造成绩单（纯函数：只依赖 seed/year/front，可复现）
export function buildScheduleForYear(state, year) {
  const y = Number(year) || Number(state.year) || START_YEAR;
  const front = getFront(state) || { id: 'FR-01', battlesPerYear: 6, intensity: 5, funding: 1.0 };
  const h = hashStr(`${state.seed >>> 0}:${y}:${front.id}`);
  const seasons = seasonWeeks(y);
  let count = clamp(Math.round(Number(front.battlesPerYear) || 6), 4, 8);
  if (y <= 1974) count = 3;       // 序章只有半年
  if (y >= END_YEAR) count = Math.min(5, count); // 终局年上限 5 场（07 §2.3.2）

  // 级别分配：1974 序章为 C/B/C（07 §2.3.2）；历史节点年 1 场 S；1—2 场 A；其余 B/C
  const grades = [];
  if (y <= 1974) {
    grades.push('C', 'B', 'C');
  } else {
    if (HISTORIC_S_YEARS.has(y)) grades.push('S');
    const aCount = y >= 1978 ? Math.max(1, Math.min(2, count - grades.length)) : 0;
    for (let i = 0; i < aCount; i++) grades.push('A');
    while (grades.length < count) grades.push(((h >>> grades.length) & 1) ? 'B' : 'C');
  }

  const used = new Set();
  const out = [];
  for (let i = 0; i < count; i++) {
    const [lo, hi] = seasons[i % seasons.length];
    const span = hi - lo + 1;
    let week = lo + (((h >>> ((i * 4) % 24)) + i * 11) % span);
    if (y <= 1974 && week < 28) week = 28 + (week % (51 - 28 + 1));
    let guard = 0;
    while (used.has(week) && guard++ < 40) { week++; if (week > hi) week = lo; }
    if (used.has(week)) continue;
    used.add(week);
    const grade = grades[i] || 'C';
    out.push({
      id: `MSC-${y}-W${String(week).padStart(2, '0')}`,
      missionId: `MSC-${y}-W${String(week).padStart(2, '0')}`,
      mission_type: grade,
      year: y, week, grade,
      name: `${y} ${GRADE_NAME[grade] || '作战'}`,
      frontId: front.id,
      intensity: clamp(num(front.intensity) || 5, 1, 10),
      enemyGrade: grade === 'S' ? 2 : grade === 'A' ? 1 : grade === 'B' ? 0 : -1,
      scale_own: 12, scale_enemy: 12,
      terrain: TERRAINS[(h >>> (i + 3)) % TERRAINS.length],
      reward: GRADE_REWARD[grade] || GRADE_REWARD.B,
      done: false
    });
  }
  out.sort((a, b) => a.week - b.week);
  return out;
}

// 保证当前年份已有赛程
export function ensureSchedule(state) {
  if (!Array.isArray(state.battleSchedule)) state.battleSchedule = [];
  const has = state.battleSchedule.some(m => m && Number(m.year) === Number(state.year));
  if (!has) state.battleSchedule = buildScheduleForYear(state, state.year);
  return state.battleSchedule;
}

// 当前周是否有未打完的固定赛事
export function currentMission(state) {
  const list = ensureSchedule(state);
  return list.find(m => m && Number(m.year) === Number(state.year) && Number(m.week) === Number(state.week) && !m.done) || null;
}

// 敌方集群池：按赛事级别从 DATA.enemies 取 3—5 种集群模板（05 §7：BETA 与人类同构、9 席 + 3 预备）
function enemyPoolForGrade(list, grade, h) {
  if (!list.length) return [];
  const byId = (id) => list.find(e => e && e.id === id);
  const plans = {
    '-1': ['BETA-SOLDIER', 'BETA-TANK'],
    '0': ['BETA-SOLDIER', 'BETA-TANK', 'BETA-DESTROYER'],
    '1': ['BETA-TANK', 'BETA-DESTROYER', 'BETA-GRAPPLER', 'BETA-LASER'],
    '2': ['BETA-DESTROYER', 'BETA-GRAPPLER', 'BETA-LASER', 'BETA-BARRIER', 'BETA-HEAVY-LASER'],
    '3': ['BETA-GRAPPLER', 'BETA-FORTRESS', 'BETA-HEAVY-LASER', 'BETA-BARRIER', 'BETA-DESTROYER']
  };
  const plan = plans[String(grade)] || plans['0'];
  let pool = plan.map(byId).filter(Boolean);
  if (!pool.length) {
    // 数据缺少预期 ID 时按 HP 分档兜底：C 低阶 / B 中阶 / A 高阶 / S 顶级
    const sorted = list.slice().sort((a, b) => num(a.hp) - num(b.hp));
    const lo = grade <= -1 ? 0 : grade === 0 ? 0.2 : grade === 1 ? 0.4 : grade === 2 ? 0.55 : 0.7;
    const hi = grade <= -1 ? 0.45 : grade === 0 ? 0.65 : grade === 1 ? 0.85 : 1;
    pool = sorted.slice(Math.floor(sorted.length * lo), Math.max(1, Math.ceil(sorted.length * hi)));
  }
  // 低烈度再掺一点最弱集群，避免 12 台全是高端种
  if (grade <= 0) {
    const weak = list.slice().sort((a, b) => num(a.hp) - num(b.hp))[0];
    if (weak && !pool.includes(weak)) pool.unshift(weak);
  }
  // 打乱后返回 3—5 种（确定性：由任务 hash 决定顺序）
  pool.sort((a, b) => (hashStr(String(a.id) + ':' + h) % 97) - (hashStr(String(b.id) + ':' + h) % 97));
  return pool.slice(0, 5);
}

// 敌方信息（交给 battle.createBattle(state, enemy)）：
// 返回 templates 数组，battle.js 会把它铺成 12 个敌方集群（9 席 + 3 预备）。
export function makeEnemy(state, mission) {
  const list = DATA.enemies || [];
  const m = mission || {};
  const h = hashStr(`${state.seed >>> 0}:${m.id || (state.year + '-' + state.week)}`);
  const grade = clamp(num(m.enemyGrade), -1, 3);
  const pool = enemyPoolForGrade(list, grade, h);
  const primary = pool.length ? pool[pool.length - 1] : null;
  return {
    id: (primary && primary.id) || 'BETA-CLUSTER',
    name: mission && mission.grade === 'S' ? 'BETA 巢穴集群' : 'BETA 集群',
    nation: 'BETA',
    hp: num(primary && primary.hp) || 170,
    stats: { ACC: 2, PWR: 2, MOB: 1, RNG: 1, SNS: 1, ANT: 1, ...((primary && primary.stats) || {}) },
    traits: (primary && primary.traits) || [],
    grade, enemyGrade: grade,
    intensity: num(m.intensity) || 5,
    count: 12,
    missionId: m.id || null,
    terrain: m.terrain || '平原',
    templates: pool,
    template: primary || null
  };
}

// 下一次固定赛事（用于 UI 提示）。返回 {year, week, grade, ...} 或 null
export function nextBattleWeek(state) {
  const list = ensureSchedule(state);
  const cur = absWeek(state.year, state.week);
  const all = list.concat(buildScheduleForYear(state, Number(state.year) + 1));
  const upcoming = all
    .filter(m => m && !m.done && absWeek(m.year, m.week) >= cur)
    .sort((a, b) => absWeek(a.year, a.week) - absWeek(b.year, b.week));
  if (!upcoming.length) return null;
  const m = upcoming[0];
  return { ...m, due: absWeek(m.year, m.week) === cur };
}

// 随机事件：按年份/战线过滤，返回事件对象数组（不直接改属性，效果由 chooseEvent 结算）
function eventEligible(state, e) {
  if (!e || !e.id) return false;
  const y = Number(state.year);
  if (e.minYear && y < Number(e.minYear)) return false;
  if (e.maxYear && y > Number(e.maxYear)) return false;
  // once 事件：兼容 app.js 的 'ev_<id>' 与 campaign.chooseEvent 的 'event_<id>' 两套 flag
  if (e.once && state.flags && (state.flags['event_' + e.id] || state.flags['ev_' + e.id])) return false;
  const f = e.front;
  if (f && f !== 'ALL' && f !== 'all') {
    if (Array.isArray(f)) {
      if (!f.includes(state.frontId) && !f.includes('ALL')) return false;
    } else if (f !== state.frontId) return false;
  }
  return true;
}

function rollEvents(state) {
  const all = eventsData();
  if (!all.length) return [];
  if (!state.flags || typeof state.flags !== 'object') state.flags = {};
  if (!Array.isArray(state.pendingEvents)) state.pendingEvents = [];
  const abs = absWeek(state.year, state.week);
  if (abs - num(state.flags.lastEventAbs || -99) < 3) return []; // 事件间隔至少 3 周
  if (rng(state) >= 0.20) return [];                          // 决策密度 ~18.5%（11 §10.2）
  const pool = all.filter(e => eventEligible(state, e));
  if (!pool.length) return [];
  const ev = weightedPick(state, pool, e => num(e.weight) || 10);
  if (!ev) return [];
  if (!state.pendingEvents.includes(ev.id)) state.pendingEvents.push(ev.id);
  // 兼容 app.js 不消费 pendingEvents 的情况：只保留最近 50 条记录
  if (state.pendingEvents.length > 50) state.pendingEvents.splice(0, state.pendingEvents.length - 50);
  state.flags.lastEventAbs = abs;
  return [ev];
}

// 目标解析（effects.target）
function effectTargets(state, effect) {
  const t = effect && effect.target;
  const alive = (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired');
  if (!t || t === 'all' || t === 'active') return alive;
  if (Array.isArray(t)) return t.map(id => getPilot(state, id)).filter(Boolean);
  if (t === 'random') { const p = pick(state, alive); return p ? [p] : []; }
  if (t === 'random-active') { const p = pick(state, alive.filter(x => x.status === 'active')); return p ? [p] : []; }
  const p = getPilot(state, t);
  return p ? [p] : [];
}

// 统一 effects 结算（SPEC §2.3；事件/选择共用）
export function applyEffects(state, effects, context = {}) {
  const list = Array.isArray(effects) ? effects : [];
  const applied = [];
  for (const eff of list) {
    if (!eff || !eff.type) continue;
    const value = num(eff.value);
    switch (eff.type) {
      case 'res':
      case 'resource':
        if (eff.key) { addRes(state, eff.key, value); applied.push({ ...eff }); }
        break;
      case 'stat': {
        for (const p of effectTargets(state, eff)) {
          if (!p.stats || !(eff.stat in p.stats)) continue;
          p.stats[eff.stat] = clamp(num(p.stats[eff.stat]) + value, 0, 20);
        }
        applied.push({ ...eff });
        break;
      }
      case 'stress':
        for (const p of effectTargets(state, eff)) p.stress = clamp(num(p.stress) + value, 0, 100);
        applied.push({ ...eff });
        break;
      case 'fatigue':
        for (const p of effectTargets(state, eff)) p.fatigue = clamp(num(p.fatigue) + value, 0, 100);
        applied.push({ ...eff });
        break;
      case 'injury':
        for (const p of effectTargets(state, eff)) {
          if (p.status === 'dead' || value <= 0) continue;
          p.wasCadet = p.status === 'cadet';
          p.status = 'injured';
          p.injuryWeeks = Math.max(Number(p.injuryWeeks) || 0, value);
        }
        applied.push({ ...eff });
        break;
      case 'trait':
        for (const p of effectTargets(state, eff)) {
          if (!eff.id) continue;
          if (!Array.isArray(p.personal)) p.personal = [];
          if (!p.personal.includes(eff.id)) p.personal.push(eff.id);
        }
        applied.push({ ...eff });
        break;
      case 'flag':
        if (eff.key) state.flags[eff.key] = eff.value === undefined ? true : eff.value;
        applied.push({ ...eff });
        break;
      case 'repair':
        for (const u of (state.units || [])) {
          if (!u || u.status === 'destroyed') continue;
          u.hp = clamp(num(u.hp) + value, 0, num(u.maxHp));
          if (u.hp >= num(u.maxHp)) { u.hp = num(u.maxHp); u.status = 'ready'; u.repairWeeks = 0; }
        }
        applied.push({ ...eff });
        break;
      case 'data': {
        if (!state.tech) state.tech = { nodes: {}, dataByNation: {} };
        if (!state.tech.dataByNation) state.tech.dataByNation = {};
        const nation = eff.nation || 'UN';
        state.tech.dataByNation[nation] = num(state.tech.dataByNation[nation]) + value;
        state.resources.DATA = num(state.resources.DATA) + value;
        if (!state.research) state.research = { points: 0 };
        state.research.points = num(state.research.points) + value;
        applied.push({ ...eff });
        break;
      }
      case 'exp':
        for (const p of effectTargets(state, eff)) p.exp = Math.round((num(p.exp) + value) * 100) / 100;
        applied.push({ ...eff });
        break;
      case 'gold': // 别名防御
      default:
        break;
    }
  }
  return applied;
}

// 处理事件选择：结算 effects、写 flag、清 pendingEvents
export function chooseEvent(state, eventId, choiceIndex = 0) {
  const ev = eventsData().find(e => e && e.id === eventId);
  if (!ev) return { ok: false, reason: '找不到该事件' };
  const choices = Array.isArray(ev.choices) ? ev.choices : [];
  const choice = choices[Number(choiceIndex) || 0];
  if (!choice) return { ok: false, reason: '无效选项' };
  const applied = applyEffects(state, choice.effects, { state, event: ev, choice });
  state.flags['event_' + ev.id] = true;
  state.flags['ev_' + ev.id] = true; // 与 app.js 的 once 标记兼容
  state.pendingEvents = (state.pendingEvents || []).filter(id => id !== ev.id);
  log(state, `事件「${ev.title || ev.id}」：${choice.text || '已选择'}。`, 'event');
  return { ok: true, eventId, choice: Number(choiceIndex) || 0, applied, text: choice.text || '' };
}

// 空缺席位/预备自动补位（只补空位，不覆盖玩家手动编成）
function fillVacantSeats(state) {
  if (!state.seats || !Array.isArray(state.units)) return;
  const used = new Set([
    ...Object.values(state.seats).filter(Boolean),
    ...(Array.isArray(state.reserves) ? state.reserves : [])
  ]);
  const ready = state.units.filter(u => u && u.status === 'ready' && !u.seat && !used.has(u.id));
  const idlePilots = (state.pilots || []).filter(p => p && p.status === 'active' && !p.mechId);
  let pi = 0;
  for (const seat of SEATS) {
    if (state.seats[seat]) continue;
    if (!ready.length) break;
    const u = ready.shift();
    state.seats[seat] = u.id;
    u.seat = seat;
    if (!u.pilotId && idlePilots[pi]) {
      const p = idlePilots[pi++];
      p.mechId = u.id; p.seat = seat; u.pilotId = p.id;
    }
  }
  if (!Array.isArray(state.reserves)) state.reserves = [];
  while (state.reserves.length < 3 && ready.length) {
    const u = ready.shift();
    u.seat = null;
    state.reserves.push(u.id);
    if (!u.pilotId && idlePilots[pi]) {
      const p = idlePilots[pi++];
      p.mechId = u.id; p.seat = null; u.pilotId = p.id;
    }
  }
}

// 兜底编成：新开局 state.newGame 只建单位不派机师，首次推进时自动派机
function ensureCrewed(state) {
  if (!Array.isArray(state.units) || !state.units.length) return;
  if (!Array.isArray(state.pilots) || !state.pilots.length) return;
  const hasCrew = state.units.some(u => u && u.pilotId);
  if (hasCrew) return;
  try { autoAssign(state); } catch (e) { /* 编成失败不阻塞周循环 */ }
}

// 推进一周：
// - 非战斗周：训练/恢复 → 维修医疗 → 科技 → 月结（week%4===0）→ 随机事件 → 日期 +1
// - 战斗周：不训练/不事件，返回 battleDue + enemy（由 app 调 battle.createBattle；打完调 finishBattle）
export function advanceWeek(state) {
  if (!state || typeof state !== 'object') return { battle: null, battleDue: false, events: [], log: [] };
  const out = {
    year: state.year, week: state.week,
    battle: null, battleDue: false, enemy: null, mission: null,
    events: [], log: [], report: null, month: null
  };
  if (!state.stats) state.stats = { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 };
  state.stats.weeks = num(state.stats.weeks);
  if (!state.flags) state.flags = {};

  // 兜底：若开局未派机师上机（state.newGame 不自动配人），首次推进时自动编成一次
  ensureCrewed(state);
  // 战后/损失后：空缺席位与预备自动补位（只补空位）
  fillVacantSeats(state);

  // 终局保护
  if (state.flags.campaignEnd) {
    out.log.push('战役已结束（樱花作战之后）。');
    return out;
  }

  const mission = currentMission(state);

  // ---- 比赛周：整周被战斗占用（07 §2.3.4） ----
  // 同一周被再次推进（玩家在确认框里点了"暂避"）→ 视为回避：声望 −3，日程记为已过，继续普通周。
  if (mission) {
    const dueKey = absWeek(state.year, state.week);
    const alreadyDue = state.flags.dueWeek === dueKey;
    if (!alreadyDue) {
      const repair = repairTick(state);
      const tech = techTick(state);
      if (Number(state.week) % 4 === 0) out.month = resourceTick(state);
      out.battleDue = true;
      out.mission = mission;
      out.enemy = makeEnemy(state, mission);
      out.missionDue = true;
      state.flags.dueWeek = dueKey;
      state.flags.activeMission = mission;
      out.log.push(`接到 ${mission.grade} 级作战命令：${mission.name}（${dateStr(state)}）。`);
      log(state, `${dateStr(state)} ${mission.grade} 级作战：${mission.name}。`, 'battle');
      out.report = { repair, tech };
      return out;
    }
    // 回避战斗
    mission.done = true;
    state.flags.dueWeek = null;
    state.flags.activeMission = null;
    addRes(state, 'REP', -3);
    log(state, `部队回避了 ${mission.name}，声望 −3。`, 'warn');
    out.skippedBattle = mission.id;
  }

  // ---- 普通周 ----
  const report = { train: trainWeek(state), repair: repairTick(state), tech: techTick(state) };

  // 月结算（W4/8/…/48；12 §2.8）
  if (Number(state.week) % 4 === 0) out.month = resourceTick(state);

  // 随机事件（返回数组，不直接弹窗）
  out.events = rollEvents(state);
  for (const e of out.events) out.log.push(`事件：${e.title || e.id}`);

  // 日期推进
  stepDate(state);

  const gains = report.train.gains || [];
  if (gains.length) {
    out.log.push(`本周训练：${gains.length} 项属性成长，${report.train.trained} 名机师有成长。`);
  }
  out.report = report;
  out.year = state.year;
  out.week = state.week;
  return out;
}

// 日期 +1 周；年末处理换年/年龄/退役/新赛程
function stepDate(state) {
  if (Number(state.year) >= END_YEAR && Number(state.week) >= 52) {
    state.flags.campaignEnd = true;
    log(state, '2001 年 W52：樱花作战终局。战役完成。', 'story');
    return false;
  }
  state.week = Number(state.week) + 1;
  state.stats.weeks = num(state.stats.weeks) + 1;
  if (state.week > 52) {
    state.week = 1;
    state.year = Number(state.year) + 1;
    onNewYear(state);
  }
  return true;
}

function onNewYear(state) {
  log(state, `进入 ${state.year} 年。`, 'story');
  // 机师年龄 +1、退役判定（11 §5.1：30 衰退 / 35 转教官 / 38 申请 / 40 强制 / 42 教官上限）
  for (const p of (state.pilots || [])) {
    if (!p || p.status === 'dead' || p.status === 'retired') continue;
    p.age = num(p.age) + 1;
    if (p.age >= 35 && p.instructor !== true) p.instructorEligible = true;
    if (p.age >= 42) {
      p.status = 'retired';
      p.restRequested = false;
      unassignPilot(state, p);
      log(state, `${p.name} 达 42 岁教官上限，正式退役。`, 'personnel');
    } else if (p.age >= 40 || (p.age >= 38 && rng(state) < 0.35)) {
      p.status = 'retired';
      unassignPilot(state, p);
      log(state, `${p.name}（${p.age} 岁）退役。`, 'personnel');
    }
  }
  // 新年度赛程（历史不可改写：S 级由年份决定）
  state.battleSchedule = buildScheduleForYear(state, state.year);
  state.flags.activeMission = null;
}

function unassignPilot(state, p) {
  if (!p) return;
  if (p.mechId) {
    const u = getUnit(state, p.mechId);
    if (u && u.pilotId === p.id) { u.pilotId = null; u.seat = u.seat || null; }
  }
  p.mechId = null;
  p.seat = null;
}

// 选战线（年初整备；换线按 12 §2.2.4 收取转移成本）
export function chooseFront(state, frontId) {
  const target = fronts().find(f => f && f.id === frontId);
  if (!target) return { ok: false, reason: '未知战线' };
  if (state.frontId === frontId) return { ok: true, changed: false, front: target };
  const COST_CR = 2400;
  const COST_FUEL = 60;
  if (num(state.resources.CR) < COST_CR) return { ok: false, reason: `转移资金不足（需 ${COST_CR} kCR）` };
  if (num(state.resources.FUEL) < COST_FUEL) return { ok: false, reason: `转移燃料不足（需 ${COST_FUEL} 桶）` };
  addRes(state, 'CR', -COST_CR);
  addRes(state, 'FUEL', -COST_FUEL);
  const from = state.frontId;
  state.frontId = frontId;
  state.battleSchedule = buildScheduleForYear(state, state.year);
  log(state, `部队由 ${from} 转移至 ${target.name || frontId}（花费 ${COST_CR} kCR / ${COST_FUEL} 桶燃料）。`, 'front');
  return { ok: true, changed: true, from, to: frontId, front: target, cost: { CR: COST_CR, FUEL: COST_FUEL } };
}

// 解析战斗引擎（js/sim/battle.js）的输出。battle.js 在单位副本上战斗，
// result.playerUnits / battle.units.player 才是真实战损；result 结构：
// { winner:'player'|'enemy'|'draw', kills:{player,enemy}, deaths:{player,enemy},
//   injured:{player,enemy}, player:{destroyed,...}, playerUnits:[{id,hp,destroyed,pilotOutcomeType}],
//   pilotOutcomes:[{pilotId,type:'dead'|'injured'|'survived'}] }
function battleFacts(result, battle) {
  result = result || {};
  const facts = {
    unitList: [], outcomes: [], kills: 0, lostCount: 0,
    deadIds: [], injuredIds: [], winner: null
  };
  const pu = (Array.isArray(result.playerUnits) && result.playerUnits.length)
    ? result.playerUnits
    : (battle && battle.units && Array.isArray(battle.units.player) ? battle.units.player : []);
  if (pu.length) facts.unitList = pu;

  // 胜负
  if (result.win !== undefined) facts.winner = result.win ? 'player' : 'enemy';
  else if (result.victory !== undefined) facts.winner = result.victory ? 'player' : 'enemy';
  else if (result.winner !== undefined) facts.winner = String(result.winner);
  else if (typeof result.result === 'string') facts.winner = /win|victory|胜/i.test(result.result) ? 'player' : 'enemy';

  // 击坠数（我方击坠敌机）：result.kills.player 或 result.player.kills
  if (result.kills && typeof result.kills === 'object' && !Array.isArray(result.kills)) {
    facts.kills = intField(result.kills, ['player'], 0);
  } else if (result.player && typeof result.player === 'object') {
    facts.kills = intField(result.player, ['kills'], 0);
  } else {
    facts.kills = intField(result, ['kills', 'enemyKills', 'enemyDestroyed', 'destroyedEnemies'], 0);
  }
  // 我方损失台数
  if (result.player && typeof result.player === 'object') facts.lostCount = intField(result.player, ['destroyed', 'losses'], 0);
  facts.lostCount = Math.max(facts.lostCount, intField(result, ['lostUnits', 'unitsLost', 'destroyedOwn'], 0));

  // 机师结局
  const raw = Array.isArray(result.pilotOutcomes) ? result.pilotOutcomes.slice() : [];
  for (const u of facts.unitList) {
    if (!u || !u.pilotId) continue;
    if (u.pilotOutcomeType || u.outcomeType) {
      raw.push({ pilotId: u.pilotId, type: u.pilotOutcomeType || u.outcomeType, outcome: u.pilotOutcome || u.outcome });
    }
  }
  for (const o of raw) {
    const id = (o && typeof o === 'object') ? (o.pilotId || o.id) : o;
    if (!id) continue;
    const type = (o && o.type) || (o && o.outcomeType) || '';
    facts.outcomes.push({ pilotId: id, type, outcome: (o && o.outcome) || '' });
    if (type === 'dead' || (o && o.outcome === '死亡')) facts.deadIds.push(id);
    else if (type === 'injured' || (o && o.outcome === '重伤')) facts.injuredIds.push(id);
  }
  facts.deadIds = [...new Set(facts.deadIds)];
  facts.injuredIds = [...new Set(facts.injuredIds)];
  return facts;
}

// 把战斗引擎导致的 HP/击毁同步回 state.units
function applyUnitDamage(state, facts) {
  for (const pu of facts.unitList) {
    if (!pu || !pu.id) continue;
    const u = getUnit(state, pu.id);
    if (!u) continue;
    if (Number(pu.maxHp) > 0) { u.maxHp = Number(pu.maxHp); u.hp = clamp(Number(u.hp), 0, u.maxHp); }
    if (pu.hp !== undefined) u.hp = clamp(num(pu.hp), 0, num(u.maxHp));
    if (pu.destroyed || num(u.hp) <= 0) { u.status = 'repair'; u.hp = 0; u.repairWeeks = Math.max(2, u.repairWeeks || 4); }
    if (pu.pilotId && !u.pilotId) u.pilotId = pu.pilotId;
  }
  // 明确损毁但不在列表中的
  if (facts.lostCount > 0) {
    const aliveSeatUnits = (state.units || []).filter(u => u && u.seat && u.status !== 'destroyed' && num(u.hp) > 0);
    const already = (state.units || []).filter(u => u && u.status === 'destroyed').length;
    const need = Math.max(0, facts.lostCount - already);
    for (const u of aliveSeatUnits.slice(0, need)) { u.status = 'destroyed'; u.hp = 0; }
  }
}

function collectPilotIds(state, result, battle) {
  const fromArr = (arr) => (Array.isArray(arr) ? arr.map(x => (x && typeof x === 'object') ? x.id : x) : []);
  let ids = fromArr(result && (result.pilotIds || result.participants));
  if (!ids.length && battle) ids = fromArr(battle.pilotIds || battle.participants);
  if (!ids.length) {
    for (const u of (state.units || [])) if (u && u.pilotId) ids.push(u.pilotId);
  }
  return [...new Set(ids)].filter(id => !!getPilot(state, id));
}

function pickRandom(state, arr, n) {
  const pool = arr.slice();
  const out = [];
  while (pool.length && out.length < n) {
    const i = Math.floor(rng(state) * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

// 全灭重建：保留设施/科技/外交，在役机师与出击机体全损，新兵 + 基础配给重开（12 §2.7 / 14 §8#4）
export function rebuildArmy(state) {
  // 全灭重建：在役机师强制退役/调离（不额外计为阵亡），学员保留
  for (const p of (state.pilots || [])) {
    if (p && p.status !== 'cadet' && p.status !== 'retired' && p.status !== 'dead') {
      p.status = 'retired'; p.mechId = null; p.seat = null;
    }
  }
  state.seats = Object.fromEntries(SEATS.map(s => [s, null]));
  state.reserves = [];
  state.units = [];
  state.battle = null;
  // 新兵（12 §2.7.3：新兵 15 名）
  for (let i = 0; i < 15; i++) {
    const p = recruitPilot(state, null);
    if (p) { p.status = 'active'; p.age = 18; p.bornYear = Number(state.year) - 18; }
  }
  // 12 台基础机体
  const chassis = (DATA.mecha || []).find(m => m && m.id === 'F-4')
    || (DATA.mecha || []).find(m => m && Number(m.gen) <= 1)
    || (DATA.mecha || [])[0];
  if (chassis) {
    for (let i = 0; i < 12; i++) createUnit(state, chassis.id, chassis.nation); // createUnit 内部已 push
  }
  // 基础配给
  state.resources.CR = Math.max(num(state.resources.CR), 8000);
  state.resources.SUP = Math.max(num(state.resources.SUP), 300);
  state.resources.PART = Math.max(num(state.resources.PART), 80);
  state.resources.POL = Math.max(num(state.resources.POL), 20);
  state.stats = state.stats || {};
  state.stats.rebuilt = num(state.stats.rebuilt) + 1;
  state.flags.rebuild = true;
  state.flags.rebuildYear = state.year;
  log(state, '部队全灭：启动重建程序。保留设施/科技/外交，新兵与基础机体重新编成。', 'story');
  try { autoAssign(state); } catch (e) { /* 编成失败不阻塞重建 */ }
  return true;
}

// 战后结算：经验/击杀/数据/资源/伤亡/日程推进/重建判定
export function finishBattle(state, result = {}, battle = null) {
  result = result || {};
  battle = battle || state.battle || null;
  const mission = currentMission(state) || state.flags.activeMission || null;
  const gradeRaw = String(result.grade || (battle && battle.grade) || (mission && mission.grade) || 'B').toUpperCase();
  const grade = GRADE_REWARD[gradeRaw] ? gradeRaw : 'B';
  const facts = battleFacts(result, battle);
  const win = facts.winner === null ? true : facts.winner === 'player';
  const kills = facts.kills;
  const inflation = 1 + 0.04 * (Number(state.year) - 1975);
  const reward = { ...(GRADE_REWARD[grade] || GRADE_REWARD.B) };
  const rewardCR = Math.round(reward.CR * inflation);

  const pilotIds = collectPilotIds(state, result, battle);
  // 战斗引擎在单位副本上结算：把 HP/击毁/机师结局同步回 state
  applyUnitDamage(state, facts);
  const summary = {
    grade, win, kills, xp: 0,
    reward: { CR: rewardCR, SUP: reward.SUP, PART: reward.PART, REP: 0, DATA: 0 },
    dead: [], injured: [], unitsLost: 0, rebuilt: false, data: 0
  };

  // ---- 经验（07 §3.3：生还 +8、击坠 +2/上限 +10、全灭胜 +4/败 +3）----
  const xp = 8 + Math.min(10, kills * 2) + (win ? 4 : 3);
  summary.xp = xp;
  const killsByPilot = (result.killsByPilot && typeof result.killsByPilot === 'object') ? result.killsByPilot : null;
  const perKill = killsByPilot ? 0 : Math.floor(kills / Math.max(1, pilotIds.length));
  const remainder = killsByPilot ? 0 : kills % Math.max(1, pilotIds.length);
  let idx = 0;
  for (const id of pilotIds) {
    const p = getPilot(state, id);
    if (!p || p.status === 'dead') continue;
    p.exp = Math.round((num(p.exp) + xp) * 100) / 100;
    p.missions = num(p.missions) + 1;
    const pk = killsByPilot ? num(killsByPilot[id]) : perKill + (idx < remainder ? 1 : 0);
    p.kills = num(p.kills) + pk;
    p.fatigue = clamp(num(p.fatigue) + 25, 0, 100);   // 小战斗 +25 / 赛事 +35（取中位）
    p.stress = clamp(num(p.stress) + (win ? 15 : 25), 0, 100);
    idx++;
  }

  // ---- 资源/数据奖励（12 §2.1.2 / 11 §9.1，含 +4%/年通胀）----
  addRes(state, 'CR', rewardCR);
  addRes(state, 'SUP', reward.SUP);
  addRes(state, 'PART', reward.PART);
  addRes(state, 'REP', win ? reward.REP : 1);
  const dp = intField(result, ['data', 'dataPoints', 'DP'], reward.DATA + kills);
  summary.data = dp;
  summary.reward.DATA = dp;
  summary.reward.REP = win ? reward.REP : 1;
  if (dp > 0) {
    const nations = [...new Set((state.units || []).filter(u => u && u.pilotId).map(u => u.nation).filter(Boolean))];
    const share = Math.max(1, Math.round(dp / Math.max(1, nations.length)));
    state.tech = state.tech || { nodes: {}, dataByNation: {} };
    if (!state.tech.dataByNation) state.tech.dataByNation = {};
    for (const n of (nations.length ? nations : ['UN'])) state.tech.dataByNation[n] = num(state.tech.dataByNation[n]) + share;
    state.resources.DATA = num(state.resources.DATA) + dp;
    if (!state.research) state.research = { points: 0 };
    state.research.points = num(state.research.points) + dp;
  }

  // ---- 伤亡：死亡（优先战斗引擎的 pilotOutcomes）----
  let deadIds = facts.deadIds.slice();
  if (!deadIds.length) {
    for (const k of ['deadPilotIds', 'deadIds']) {
      if (Array.isArray(result[k]) && result[k].length) { deadIds = result[k].map(x => (x && typeof x === 'object') ? x.id : x); break; }
    }
  }
  if (!deadIds.length) {
    let deathCount = 0;
    if (result.deaths && typeof result.deaths === 'object') deathCount = intField(result.deaths, ['player'], 0);
    else deathCount = intField(result, ['deaths', 'dead'], 0);
    if (deathCount > 0 && pilotIds.length) {
      deadIds = pickRandom(state, pilotIds.filter(id => { const p = getPilot(state, id); return p && p.status !== 'dead'; }), deathCount);
    }
  }
  if (!state.flags) state.flags = {};
  if (state.flags.protectYear !== state.year) { state.flags.protectYear = state.year; state.flags.protectLeft = 1; }
  for (const id of deadIds) {
    const p = getPilot(state, id);
    if (!p || p.status === 'dead') continue;
    if (Number(state.flags.protectLeft) > 0) {
      // 剧情保护：每年 1 次死亡改写为重伤
      state.flags.protectLeft -= 1;
      p.status = 'injured';
      p.injuryWeeks = 4 + Math.floor(Math.random() * 4);
      log(state, `${p.name} 本应阵亡，剧情保护改写为重伤（康复 ${p.injuryWeeks} 周）。`, 'story');
      summary.injured.push(id);
      continue;
    }
    p.status = 'dead';
    p.mechId = null; p.seat = null;
    for (const u of (state.units || [])) if (u && u.pilotId === id) { u.pilotId = null; }
    summary.dead.push(id);
    log(state, `${p.name} 阵亡。`, 'death');
  }

  // ---- 伤亡：重伤 ----
  let injuredIds = facts.injuredIds.filter(id => { const p = getPilot(state, id); return p && p.status !== 'dead'; });
  if (!injuredIds.length) {
    for (const k of ['injuredPilotIds', 'injuredIds', 'woundedIds']) {
      if (Array.isArray(result[k]) && result[k].length) { injuredIds = result[k].map(x => (x && typeof x === 'object') ? x.id : x); break; }
    }
  }
  if (!injuredIds.length) {
    let injCount = 0;
    if (result.injured && typeof result.injured === 'object') injCount = intField(result.injured, ['player'], 0);
    else injCount = intField(result, ['injuries', 'injured', 'wounded'], 0);
    if (injCount > 0 && pilotIds.length) {
      injuredIds = pickRandom(state, pilotIds.filter(id => { const p = getPilot(state, id); return p && p.status !== 'dead' && p.status !== 'injured'; }), injCount);
    }
  }
  const medLv = clamp(num(state.base && state.base.facilities && state.base.facilities.medical) || 1, 1, 5);
  for (const id of injuredIds) {
    const p = getPilot(state, id);
    if (!p || p.status === 'dead') continue;
    p.wasCadet = p.status === 'cadet';
    p.status = 'injured';
    const weeks = Math.round((2 + ri(state, 1, 5)) * (1 - 0.1 * medLv));
    p.injuryWeeks = Math.max(1, weeks);
    summary.injured.push(id);
    log(state, `${p.name} 重伤，需 ${p.injuryWeeks} 周康复。`, 'injury');
  }

  // ---- 机体损失：战斗引擎标记 destroyed / hp≤0 / result.lostUnitIds ----
  const lostIds = [];
  for (const k of ['lostUnitIds', 'destroyedUnitIds']) {
    if (Array.isArray(result[k])) lostIds.push(...result[k].map(x => (x && typeof x === 'object') ? x.id : x));
  }
  for (const id of lostIds) {
    const u = getUnit(state, id);
    if (!u || u.status === 'destroyed') continue;
    u.status = 'repair'; u.hp = 0; u.repairWeeks = Math.max(3, u.repairWeeks || 4);
  }
  for (const u of (state.units || [])) {
    if (!u) continue;
    if (u.status === 'destroyed' || num(u.hp) <= 0) {
      // 非全灭：机体大破入厂，机师保留（修复期间该席位空置）
      u.status = 'repair'; u.hp = 0;
      u.repairWeeks = Math.max(2, u.repairWeeks || 3);
    } else if (num(u.hp) < num(u.maxHp) && u.status === 'ready') {
      u.status = 'repair';
      u.repairWeeks = clamp(Math.ceil((num(u.maxHp) - num(u.hp)) / Math.max(1, num(u.maxHp)) * 6), 1, 8);
    }
  }
  summary.unitsLost = (state.units || []).filter(u => u && u.status === 'destroyed').length;

  // ---- 战绩统计 ----
  state.stats = state.stats || {};
  state.stats.battles = num(state.stats.battles) + 1;
  if (win) state.stats.wins = num(state.stats.wins) + 1;
  else state.stats.losses = num(state.stats.losses) + 1;
  state.stats.kills = num(state.stats.kills) + kills;
  state.stats.deaths = (state.pilots || []).filter(p => p && p.status === 'dead').length;
  state.stats.weeks = num(state.stats.weeks);

  // ---- 日程推进 ----
  if (mission && Array.isArray(state.battleSchedule)) {
    const m = state.battleSchedule.find(x => x && x.id === mission.id);
    if (m) m.done = true;
  }
  state.flags.activeMission = null;
  state.flags.dueWeek = null;
  state.battle = null;
  state.lastBattleWeek = absWeek(state.year, state.week);
  log(state, `战斗结束：${win ? '胜利' : '失败'}（${grade} 级），击坠 ${kills}，奖金 ${rewardCR} kCR，数据 +${dp}。`, 'battle');

  // ---- 重建判定：整场 12 机全毁 → 部队重建（无失败结局）；否则按大修恢复 ----
  const destroyedCount = Math.max(
    num(facts.lostCount),
    num(result.player && result.player.destroyed),
    num(result.playerUnits && result.playerUnits.filter(u => u && u.destroyed).length)
  );
  const aliveUnits = (state.units || []).filter(u => u && u.status !== 'destroyed');
  if (destroyedCount >= 12 || !aliveUnits.length) {
    summary.rebuilt = rebuildArmy(state);
  } else {
    // 网页版简化：战后基地整备，全部大破机在下一场前修复（花 CR/PART，不占玩家操作）
    for (const u of (state.units || [])) {
      if (u && u.status === 'repair') { u.hp = u.maxHp; u.status = 'ready'; u.repairWeeks = 0; }
    }
    addRes(state, 'CR', -Math.min(400, num(state.resources.CR)));
    addRes(state, 'PART', -Math.min(8, num(state.resources.PART)));
  }

  // 战后第 1 周为普通周（07 §2.3.4：赛后不再给缓冲周），日期 +1
  stepDate(state);
  summary.date = dateStr(state);
  return summary;
}

// 当前战役状态摘要（UI 概况页用）
export function campaignSummary(state) {
  const mission = currentMission(state);
  const next = nextBattleWeek(state);
  const front = getFront(state);
  return {
    year: state.year, week: state.week, date: dateLabel(state.year, state.week),
    frontId: state.frontId, frontName: front ? front.name : state.frontId,
    teams: {
      units: (state.units || []).filter(u => u && u.status !== 'destroyed').length,
      pilots: (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired').length
    },
    battleDue: !!mission,
    mission,
    nextBattle: next,
    campaignEnd: !!state.flags.campaignEnd
  };
}
