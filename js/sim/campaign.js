// 战役周循环：推进一周 / 选战线 / 战后结算 / 固定战斗日程 / 随机事件（纯逻辑，不碰 DOM）
// 依据：docs/SPEC.md §1/§2/§3/§9；讨论稿 07 §2.3（固定作战 6—10 场/年）、11 §4/§6（周经济、
// 月拨 6,000→14,000 kCR）、12 §2.1（8 资源、月结）、14 §8（无失败，全灭→重建）。
import { clamp, ri, rng, pick, weightedPick, dateLabel, SEATS, STAT_KEYS } from '../core/util.js';
import { log, addRes, getPilot, getUnit, dateStr, recruitPilot } from '../core/state.js';
import { DATA } from '../data/index.js';
import { resourceTick, repairTick } from './base.js';
import { techTick } from './tech.js';
import { ensureBoard, generateWeekBoard, playCard, finishWeek, boardSummary, boardSpec } from './board.js';
import {
  createUnit, autoAssign, pilotFitForDuty, clearStaleAssignments, fillVacantSeats
} from './mecha.js';

const START_YEAR = 1974;
const END_YEAR = 2001;

// ============================================================
// P0 死亡螺旋 / 人事 / 重建 / 经济 参数（BALANCE_BATTLE.md §2.11 R1/R10）
// ============================================================
export const P0 = Object.freeze({
  CADET_GRAD_WEEKS: 8,      // 学员训练满 8 周可转正（R1：训练/周数通道）
  CADET_GRAD_STATS: 8,      // 转正最低平均属性（初始新兵约 7）
  CADET_MAX_WEEKS: 16,      // 最长学制：成绩再差也会毕业，保证 12 席可补满
  ROSTER_TARGET: 12,        // 目标在役机师（9 席 + 3 预备）
  PILOT_ROSTER_CAP: 24,     // 机师池上限（含学员）
  RECRUIT_CR: 1200,         // 自动招生费用（UI 手动招募 1500）
  RECRUIT_GAP_WEEKS: 2,     // 自动招生最小间隔
  REBUILD_BASE_CR: 3000,    // 重建后基地保底资金（R10：8000→3000）
  REBUILD_RECRUIT_CR: 600,  // 重建征召新兵的人均费用
  DEATH_PER_BATTLE: 2,      // 单场阵亡上限，超出转重伤（R1）
  DEATH_PER_YEAR: 2,        // 每年阵亡上限，超出转长期重伤
  STORY_PROTECT: 0.5,       // 每年 1 次“剧情保护/紧急抢救”成功改写死亡的概率
  DEATH_COMP_CR: 320        // 每名阵亡抚恤（kCR，按年代通胀）
});

// 作战奖励档位（kCR，12 唯一源；11 §9.1）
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

// 保证当前年份已有作战日程
export function ensureSchedule(state) {
  if (!Array.isArray(state.battleSchedule)) state.battleSchedule = [];
  const has = state.battleSchedule.some(m => m && Number(m.year) === Number(state.year));
  if (!has) state.battleSchedule = buildScheduleForYear(state, state.year);
  return state.battleSchedule;
}

// 当前周是否有未打完的固定作战
export function currentMission(state) {
  const list = ensureSchedule(state);
  return list.find(m => m && Number(m.year) === Number(state.year) && Number(m.week) === Number(state.week) && !m.done) || null;
}

// 敌方集群池：按作战级别从 DATA.enemies 取 3—5 种集群模板（05 §7：BETA 与人类同构、9 席 + 3 预备）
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

// 下一次固定作战（用于 UI 提示）。返回 {year, week, grade, ...} 或 null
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

// ============================================================
// 人事：学员转正 / 自动招生 / 编成整备（P0 死亡螺旋修复）
// 设计：R1「学员完成 N 周训练/实战后 active」+「重伤机师限制出击」+「12 席可补满」
// ============================================================

function livingPilots(state) {
  return (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired');
}

function activePilots(state) {
  return (state.pilots || []).filter(p => p && p.status === 'active');
}

function pilotAvgStats(p) {
  if (!p || !p.stats) return 0;
  let s = 0;
  for (const k of STAT_KEYS) s += Number(p.stats[k]) || 0;
  return s / STAT_KEYS.length;
}

// 学员转正：状态改 active，保留训练成果，清除“学员”标记与席位归属
export function promoteCadet(state, p, reason = '训练期满') {
  if (!state || !p || p.status !== 'cadet') return false;
  if (Number(p.injuryWeeks) > 0) return false;
  p.status = 'active';
  p.cadetWeeks = Math.max(Number(p.cadetWeeks) || 0, P0.CADET_GRAD_WEEKS);
  p.wasCadet = false;
  if (!p.mechId) p.seat = null;
  log(state, `${p.name} 学员转正（${reason}），正式入列战术机部队。`, 'personnel');
  return true;
}

// 每周人事：学员累计训练周数 → 转正判定。返回本周转正名单。
// 通道 1（训练/周数）：满 8 周且平均属性 >= 8；通道 2（保底）：满 16 周强制毕业。
export function cadetTick(state) {
  const out = { graduated: [] };
  if (!state || !Array.isArray(state.pilots)) return out;
  for (const p of state.pilots) {
    if (!p || p.status !== 'cadet') continue;
    if (Number(p.injuryWeeks) > 0) continue; // 养伤周不计训练
    p.cadetWeeks = Math.max(0, Number(p.cadetWeeks) || 0) + 1;
    const avg = pilotAvgStats(p);
    if (p.cadetWeeks >= P0.CADET_GRAD_WEEKS && avg >= P0.CADET_GRAD_STATS) {
      if (promoteCadet(state, p, `训练 ${p.cadetWeeks} 周、平均属性 ${avg.toFixed(1)}`)) out.graduated.push(p.id);
    } else if (p.cadetWeeks >= P0.CADET_MAX_WEEKS) {
      if (promoteCadet(state, p, `满 ${P0.CADET_MAX_WEEKS} 周学制`)) out.graduated.push(p.id);
    }
  }
  return out;
}

// 自动招生：在役+在校不足 12 时补充学员（花 CR）；机师缺口导致 9 席都填不满时紧急征召（免费）。
export function recruitTick(state) {
  if (!state || !Array.isArray(state.pilots)) return 0;
  state.flags = state.flags || {};
  const abs = absWeek(state.year, state.week);
  const last = Number(state.flags.lastRecruitAbs);
  if (Number.isFinite(last) && abs - last < P0.RECRUIT_GAP_WEEKS) return 0;
  const active = activePilots(state).length;
  const cadets = state.pilots.filter(p => p && p.status === 'cadet').length;
  const want = P0.ROSTER_TARGET - (active + cadets);
  if (want <= 0) return 0;
  if (livingPilots(state).length >= P0.PILOT_ROSTER_CAP) return 0;
  const infl = 1 + 0.045 * Math.max(0, Number(state.year) - 1975);
  const cost = Math.round(P0.RECRUIT_CR * infl);
  const emergency = active < 9; // 连 9 席都填不满：先保命
  let made = 0;
  for (let i = 0; i < Math.min(2, want); i++) {
    const canPay = (Number(state.resources.CR) || 0) >= cost;
    if (!canPay && !emergency) break;
    if (canPay) addRes(state, 'CR', -cost);
    const p = recruitPilot(state, null);
    if (!p) break;
    p.status = 'cadet';
    p.cadetWeeks = canPay ? 0 : 3; // 紧急征召压缩基础训练
    p.age = 17 + ri(state, 0, 2);
    p.bornYear = Number(state.year) - Number(p.age);
    made++;
    log(state, canPay
      ? `招募学员 ${p.name}（${cost} kCR）。`
      : `紧急征召 ${p.name} 补充兵员（军费拮据，免招募费）。`, 'personnel');
  }
  if (made) state.flags.lastRecruitAbs = abs;
  return made;
}

// 编成整备（开战前/每周调用）：
// 1) 清理死亡/重伤/退役机师与不可出击机体；2) 可出击机师 < 9 时紧急转正学员；
// 3) 用 ready 机体与可用预备顶上空席（伤员/阵亡不会导致空席崩溃）。
export function ensureLineup(state) {
  if (!state || !Array.isArray(state.units)) return { seats: 0, reserves: 0 };
  if (!Array.isArray(state.pilots)) state.pilots = [];
  clearStaleAssignments(state);
  let fit = state.pilots.filter(pilotFitForDuty);
  if (fit.length < 9) {
    const cadets = state.pilots
      .filter(p => p && p.status === 'cadet' && !(Number(p.injuryWeeks) > 0))
      .sort((a, b) => (Number(b.cadetWeeks) || 0) - (Number(a.cadetWeeks) || 0) || pilotAvgStats(b) - pilotAvgStats(a));
    while (fit.length < 9 && cadets.length) {
      promoteCadet(state, cadets.shift(), '战前紧急转正');
      fit = state.pilots.filter(pilotFitForDuty);
    }
  }
  return fillVacantSeats(state);
}

// 周结算（荣冠训练盘版）：不再执行旧 trainWeek 大增长 —— 训练经验由训练卡「逐日」提供。
// 顺序：人事/学员 → 整备 →（战斗周则维修/科技/月结后返回 battleDue，日期等战后推进）
//       → 维修/医疗 → 科技 → 月结（week%4===0）→ 随机事件 → 日期 +1 → 生成下一周 7 天盘。
// opts.skipBattle=true：本场战斗已经警示过（玩家选择回避 / 继续推进），标记回避并正常结算。
export function settleWeek(state, opts = {}) {
  const out = {
    ok: true, weekEnded: true, battleDue: false, mission: null, enemy: null,
    events: [], log: [], month: null, year: state && state.year, week: state && state.week,
    report: null, reportNextBoard: null, skippedBattle: null, settlement: true
  };
  if (!state || typeof state !== 'object') return out;
  if (!state.stats) state.stats = { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 };
  if (!state.flags) state.flags = {};
  if (!state.resources) state.resources = {};

  // ---- 每周人事/整备（P0）：学员周数→转正、补员、伤员下机、预备顶空席 ----
  const abs = absWeek(state.year, state.week);
  if (state.flags.lastPersonnelAbs !== abs) {
    const grad = cadetTick(state);
    const recruited = recruitTick(state);
    if (graduateCount(grad)) out.log.push(`本周 ${graduateCount(grad)} 名学员转正。`);
    if (recruited) out.log.push(`本周招收 ${recruited} 名学员。`);
    state.flags.lastPersonnelAbs = abs;
  }
  ensureLineup(state);
  if (!livingPilots(state).length) {
    rebuildArmy(state, { reason: '兵员耗尽' });
    out.log.push('部队机师全数损失，启动重建程序。');
  }

  // 终局保护
  if (state.flags.campaignEnd) {
    out.weekEnded = false;
    out.log.push('战役已结束（樱花作战之后）。');
    return out;
  }

  const mission = currentMission(state);
  const alreadyDue = state.flags.dueWeek === abs;

  // ---- 战斗周：day7 固定大格已触发；先做本周维修/科技/月结，返回 battleDue（日期待战后推进）----
  if (mission && !opts.skipBattle && !alreadyDue) {
    const repair = repairTick(state);
    const tech = techTick(state);
    ensureLineup(state);
    if (Number(state.week) % 4 === 0) out.month = resourceTick(state);
    out.battleDue = true;
    out.mission = mission;
    out.enemy = makeEnemy(state, mission);
    state.flags.dueWeek = abs;
    state.flags.activeMission = mission;
    out.log.push(`接到 ${mission.grade} 级作战命令：${mission.name}（${dateStr(state)}）。`);
    log(state, `${dateStr(state)} ${mission.grade} 级作战：${mission.name}。`, 'battle');
    out.report = { repair, tech, battle: mission.id || null };
    return out;
  }

  if (mission) {
    // ---- 回避战斗（已警示过 / 主动跳过）：声望 −3，日程记为已过，继续普通周 ----
    const m = Array.isArray(state.battleSchedule) ? state.battleSchedule.find(x => x && x.id === mission.id) : null;
    if (m) m.done = true;
    state.flags.dueWeek = null;
    state.flags.activeMission = null;
    addRes(state, 'REP', -3);
    out.skippedBattle = mission.id;
    out.log.push(`部队回避了 ${mission.name}，声望 −3。`);
    log(state, `部队回避了 ${mission.name}，声望 −3。`, 'warn');
  }

  // ---- 普通周结算（不做 trainWeek 大增长；训练经验已由训练卡提供）----
  const repair = repairTick(state);
  const tech = techTick(state);
  const lineup = ensureLineup(state);
  if (Number(state.week) % 4 === 0) out.month = resourceTick(state);
  out.events = rollEvents(state);
  for (const e of out.events) out.log.push(`事件：${e.title || e.id}`);

  // 日期推进 + 生成下一周 7 天训练盘
  const prevYear = state.year, prevWeek = state.week;
  stepDate(state);
  if (!state.flags.campaignEnd && (state.year !== prevYear || state.week !== prevWeek)) {
    const next = generateWeekBoard(state);
    out.reportNextBoard = next ? { year: next.year, week: next.week, tiles: next.tiles.length, day: next.day } : null;
    if (next) out.log.push(`下周训练盘已生成（${next.year} 年 W${String(next.week).padStart(2, '0')}，${next.tiles.length} 天日程）。`);
  }
  out.year = state.year;
  out.week = state.week;
  out.report = { repair, tech, lineup, board: boardSummary(state) };
  return out;
}

// 自动选卡（玩家不手动选时）：优先训练卡，保证推进天数
function pickAutoCard(state) {
  const board = state && state.board;
  if (!board || !Array.isArray(board.hand)) return null;
  const hand = board.hand;
  const mobileTraining = hand.find(c => c && c.training && Number(c.steps) > 0);
  if (mobileTraining) return mobileTraining;
  const mobile = hand.find(c => c && Number(c.steps) > 0);
  if (mobile) return mobile;
  return hand.find(Boolean) || null;
}

// 推进一周（保持旧返回字段兼容）：
// - 当前周训练盘未走完 → 自动用训练卡把剩余天数走完（逐日经验 + 落格），再走周结算；
// - 战斗周 day7 固定大格 → 返回 battleDue + enemy（由 app 调 battle.createBattle；打完调 finishBattle）；
// - 已警示过战斗而玩家继续推进 → 回避战斗、声望 −3、正常进入下一周。
export function advanceWeek(state) {
  const out = {
    year: state && state.year, week: state && state.week,
    battle: null, battleDue: false, enemy: null, mission: null,
    events: [], log: [], report: null, month: null,
    monthReport: null, reportNextBoard: null
  };
  if (!state || typeof state !== 'object') return out;
  if (!state.stats) state.stats = { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 };
  if (!state.flags) state.flags = {};
  if (!state.resources) state.resources = {};

  if (state.flags.campaignEnd) {
    out.log.push('战役已结束（樱花作战之后）。');
    return out;
  }

  let board = ensureBoard(state);
  let final = null;

  if (board && board.finished) {
    // 上一次已把本周推到 day7 / 固定大格（例如 playCard 结束时）：这里处理战斗警示 / 回避
    const abs = absWeek(state.year, state.week);
    final = finishWeek(state, { skipBattle: state.flags.dueWeek === abs });
  } else {
    // 自动把本周剩余天数用训练卡走完（逐日经验 → 落格 → 周结算）
    let guard = 0;
    while (board && !board.finished && guard++ < 16) {
      const card = pickAutoCard(state);
      if (!card) break;
      const pr = playCard(state, card.id);
      if (!pr || !pr.ok) break;
      final = pr;
      if (pr.weekEnded || pr.battleDue) break;
      board = state.board;
    }
    board = state.board;
    // 兜底：手牌异常无法推进时，直接把本周强制推到 day7/固定大格并结算
    if (board && !board.finished && (!final || !final.weekEnded)) final = finishWeek(state, { force: true });
  }

  const settled = final && (final.weekResult || final.settlement) ? (final.weekResult || final.settlement) : null;

  // ---- 战斗周：返回 battleDue（日期不推进，等 finishBattle）----
  if (final && final.battleDue) {
    out.battleDue = true;
    out.mission = final.mission || null;
    out.enemy = (settled && settled.enemy) || null;
    out.year = state.year;
    out.week = state.week;
    out.log = ((settled && (settled.log || settled.messages)) || (settled && settled.settlement && settled.settlement.log) || final.messages || []).slice();
    out.board = boardSummary(state);
    out.report = { board: out.board, battle: out.mission ? out.mission.id : null };
    return out;
  }

  // ---- 普通周：日期已推进、下一周盘已生成 ----
  out.year = state.year;
  out.week = state.week;
  out.events = (settled && settled.events) || (final && final.events) || [];
  out.month = (settled && settled.month) || (final && final.month) || null;
  out.monthReport = out.month;
  out.skippedBattle = (settled && settled.skippedBattle) || null;
  out.log = ((settled && (settled.log || settled.messages)) || (settled && settled.settlement && settled.settlement.log) || (final && final.messages) || []).slice();
  out.board = boardSummary(state);
  out.reportNextBoard = (settled && settled.reportNextBoard) || (state.board ? { year: state.board.year, week: state.board.week, tiles: state.board.tiles.length, day: state.board.day } : null);
  out.report = {
    train: null, // 荣冠模式：训练经验由训练卡逐日提供，advanceWeek 不再跑 trainWeek 大增长
    board: out.board,
    repair: settled && settled.report ? settled.report.repair : null,
    tech: settled && settled.report ? settled.report.tech : null,
    lineup: settled && settled.report ? settled.report.lineup : null,
    nextBoard: out.reportNextBoard
  };
  return out;
}

function graduateCount(personnel) {
  return Array.isArray(personnel && personnel.graduated) ? personnel.graduated.length : 0;
}

// 日期 +1 周；年末处理换年/年龄/退役/新年度作战日程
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
  // 新年度作战日程（历史不可改写：S 级由年份决定）
  state.battleSchedule = buildScheduleForYear(state, state.year);
  state.flags.activeMission = null;
  // 退役/调离后重新整备，避免空席带到下一年
  ensureLineup(state);
  // 新年度阵亡配额重置
  state.flags.deathYear = state.year;
  state.flags.deathYearCount = 0;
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
// result.playerUnits / battle.units.player 才是真实战损；兼容新版/旧版 result：
// { winner:'player'|'enemy'|'draw', type:'collapse'|'annihilation'|'decision', collapse,
//   rounds, innings, kills:{player,enemy}, deaths:{player,enemy}, player:{alive,destroyed,...},
//   playerUnits:[{id,hp,destroyed,present,pilotId,pilotOutcomeType}],
//   pilotOutcomes:[{pilotId,type:'dead'|'injured'|'survived'}] }
function battleFacts(result, battle) {
  result = result || {};
  const facts = {
    unitList: [], outcomes: [], kills: 0, lostCount: 0, aliveEnd: null,
    deadIds: [], injuredIds: [], winner: null, type: '', collapseSide: null, rounds: 0
  };
  const pu = (Array.isArray(result.playerUnits) && result.playerUnits.length)
    ? result.playerUnits
    : (battle && battle.units && Array.isArray(battle.units.player) ? battle.units.player : []);
  // 只保留真实机体（空席 id 为 null）；battle.units 的元素也含 id/空席标记
  if (pu.length) facts.unitList = pu.filter(x => x && x.id);

  // 胜负
  if (result.win !== undefined) facts.winner = result.win ? 'player' : 'enemy';
  else if (result.victory !== undefined) facts.winner = result.victory ? 'player' : 'enemy';
  else if (result.winner !== undefined) facts.winner = String(result.winner);
  else if (typeof result.result === 'string') facts.winner = /win|victory|胜/i.test(result.result) ? 'player' : 'enemy';
  if (facts.winner) {
    const w = facts.winner.toLowerCase();
    facts.winner = /player|我方|玩家|win/.test(w) ? 'player' : /draw|平/.test(w) ? 'draw' : 'enemy';
  }

  // 结束方式（新版 type/collapse；旧版可能没有）
  const typeRaw = String(result.type || result.endType || result.end || '').toLowerCase();
  facts.type = typeRaw;
  if (['collapse', 'annihilation', 'decision', 'retreat'].includes(typeRaw)) facts.type = typeRaw;
  const collapseRaw = result.collapse;
  if (collapseRaw === 'player' || collapseRaw === 'enemy') facts.collapseSide = collapseRaw;
  else if (collapseRaw === true) facts.collapseSide = facts.winner === 'player' ? 'enemy' : 'player';
  else if (typeRaw === 'collapse') facts.collapseSide = facts.winner === 'player' ? 'enemy' : 'player';
  facts.rounds = intField(result, ['rounds', 'innings'], 0);

  // 击坠数（我方击坠敌机）：result.kills.player 或 result.player.kills
  if (result.kills && typeof result.kills === 'object' && !Array.isArray(result.kills)) {
    facts.kills = intField(result.kills, ['player'], 0);
  } else if (result.player && typeof result.player === 'object') {
    facts.kills = intField(result.player, ['kills'], 0);
  } else {
    facts.kills = intField(result, ['kills', 'enemyKills', 'enemyDestroyed', 'destroyedEnemies'], 0);
  }

  // 我方存活/损失：优先 result.player 的 alive，其次 unitList 实际统计
  if (result.player && typeof result.player === 'object' && Number.isFinite(Number(result.player.alive))) {
    facts.aliveEnd = Math.max(0, Math.round(Number(result.player.alive)));
  }
  let destroyedActual = 0;
  if (facts.unitList.length) {
    for (const u of facts.unitList) {
      if (u.destroyed || (u.hp !== undefined && Number(u.hp) <= 0)) destroyedActual++;
    }
    if (facts.aliveEnd === null) {
      facts.aliveEnd = facts.unitList.filter(u => u.present !== false && !u.destroyed && !(Number(u.hp) <= 0)).length;
    }
  }
  if (result.player && typeof result.player === 'object') {
    facts.lostCount = Math.max(facts.lostCount, intField(result.player, ['destroyed', 'losses'], 0));
  }
  facts.lostCount = Math.max(facts.lostCount, intField(result, ['lostUnits', 'unitsLost', 'destroyedOwn'], 0));
  // 以 unitList 的真实 destroyed 数为准（result.player.destroyed 会把开局空席也算成损失）
  facts.lostCount = facts.unitList.length ? destroyedActual : facts.lostCount;
  if (facts.aliveEnd === null) {
    facts.aliveEnd = (battle && battle.units && Array.isArray(battle.units.player))
      ? battle.units.player.filter(u => u && u.present && u.alive).length : 12;
  }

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

// 把战斗引擎导致的 HP/击毁同步回 state.units。
// 设计：只有“单位损毁（hp≤0）”才退出编成（status=repair，逐周付费修复）；
// 轻伤/中破保持 ready，可带伤出击（战斗引擎按当前 HP 结算），由 repairTick 逐周修复。
// 这样“战后不再免费全修”就不会变成“每次战斗后半个部队消失”的维修雪崩。
function applyUnitDamage(state, facts) {
  if (!Array.isArray(state.units)) state.units = [];
  for (const pu of facts.unitList) {
    if (!pu || !pu.id) continue;
    const u = getUnit(state, pu.id);
    if (!u) continue;
    const maxHp = Math.max(1, Number(pu.maxHp) > 0 ? Number(pu.maxHp) : (Number(u.maxHp) || Number(u.hp) || 170));
    u.maxHp = maxHp;
    if (pu.hp !== undefined) u.hp = clamp(num(pu.hp), 0, maxHp);
    const wrecked = pu.destroyed || num(u.hp) <= 0;
    if (wrecked) {
      u.status = 'repair';
      u.hp = 0;
      u.repairWeeks = Math.max(3, num(u.repairWeeks) || 0);
      u.destroyedInBattle = true;
    } else if (num(u.hp) < maxHp) {
      // 轻微/中度损伤：保持 ready，记维修周数，回厂由 repairTick 处理
      u.repairWeeks = Math.max(1, Math.ceil((maxHp - num(u.hp)) / maxHp * 6));
    }
    if (pu.pilotId && !u.pilotId) u.pilotId = pu.pilotId;
  }
  // 战斗引擎没有提供 playerUnits 时，才用 lostCount 兜底标记损失
  if (!facts.unitList.length && facts.lostCount > 0) {
    const pooled = (state.units || []).filter(u => u && u.status === 'ready' && u.seat);
    for (const u of pooled.slice(0, facts.lostCount)) {
      u.status = 'repair'; u.hp = 0; u.repairWeeks = Math.max(3, num(u.repairWeeks) || 0);
      u.destroyedInBattle = true;
    }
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

// 重建选型：优先当年代可用（≤ 当年、科技已解锁）且 12 台买得起的底盘；
// 资金不足退回一代机。避免“重建后仍开 F-4 打 2001 年 BETA”导致的连续重建。
function pickRebuildChassis(state, budget) {
  const year = Number(state.year) || START_YEAR;
  const nodes = (state.tech && state.tech.nodes) || {};
  const pool = (DATA.mecha || [])
    .filter(m => m && Number(m.year) <= year)
    .sort((a, b) => (Number(b.year) - Number(a.year)) || (Number(b.gen) - Number(a.gen)) || (num(b.hp) - num(a.hp)));
  for (const m of pool) {
    const node = nodes[m.id];
    if (node && node.unlocked === false) continue;
    const cost = 800 + (Number(m.gen) || 1) * 900;
    if (12 * cost <= budget) return m;
  }
  return (DATA.mecha || []).find(m => m && m.id === 'F-4')
    || (DATA.mecha || []).find(m => m && Number(m.gen) <= 1)
    || (DATA.mecha || [])[0] || null;
}

// 重建（R1/R10）：保留设施/科技/外交与存活机师（阵亡/退役不变），
// 机队重编为 12 台当年代可用机体，并把可出击机师补足到 12 —— 保证重建后不是 0 机师。
// 重建真正花钱：机体采购 + 新兵征召；资金不足时基地保底 3000 kCR（不会破产）。
export function rebuildArmy(state, opts = {}) {
  if (!state || typeof state !== 'object') return false;
  state.stats = state.stats || {};
  state.flags = state.flags || {};
  if (!state.resources) state.resources = {};
  if (!Array.isArray(state.pilots)) state.pilots = [];
  if (!Array.isArray(state.units)) state.units = [];
  const year = Number(state.year) || START_YEAR;
  const infl = 1 + 0.045 * Math.max(0, year - 1975);

  // 1) 人员：阵亡/退役/调离保持；在役/学员/伤员保留（重建不等于清零养成）
  for (const p of state.pilots) {
    if (!p) continue;
    if (p.status === 'dead' || p.status === 'retired') { p.mechId = null; p.seat = null; }
  }

  // 2) 机队重建：清空旧机，按预算买 12 台当年代机体
  const budget = (Number(state.resources.CR) || 0) + P0.REBUILD_BASE_CR;
  const chassis = pickRebuildChassis(state, budget);
  state.units = [];
  state.seats = Object.fromEntries(SEATS.map(s => [s, null]));
  state.reserves = [];
  state.battle = null;
  const chassisCost = chassis ? 800 + (Number(chassis.gen) || 1) * 900 : 1700;
  if (chassis) for (let i = 0; i < 12; i++) createUnit(state, chassis.id, chassis.nation);

  // 3) 兵员补足：现存可出击机师不足 12 时征召新兵（直接 active，含基础训练），
  //    保证重建后 9 席 + 3 预备全部有人，不会出现“0 机师空机”。
  const activeBefore = state.pilots.filter(pilotFitForDuty).length;
  const need = Math.max(0, P0.ROSTER_TARGET - activeBefore);
  for (let i = 0; i < need; i++) {
    const p = recruitPilot(state, null);
    if (!p) break;
    p.status = 'active';
    p.age = 18 + ri(state, 0, 2);
    p.bornYear = year - Number(p.age);
    p.cadetWeeks = P0.CADET_GRAD_WEEKS;
    p.wasCadet = false;
  }

  // 4) 重建费用：机体采购 + 新兵征召（按年代通胀）；先扣现有资金，再由基地保底
  const wantCR = Math.round(12 * chassisCost * infl + need * P0.REBUILD_RECRUIT_CR * infl);
  const pay = Math.min(num(state.resources.CR), wantCR);
  if (pay > 0) addRes(state, 'CR', -pay);
  if (num(state.resources.CR) < P0.REBUILD_BASE_CR) {
    addRes(state, 'CR', P0.REBUILD_BASE_CR - num(state.resources.CR));
  }
  // 重建也消耗物资/备件
  addRes(state, 'SUP', -Math.min(60, num(state.resources.SUP)));
  addRes(state, 'PART', -Math.min(40, num(state.resources.PART)));
  if (num(state.resources.SUP) < 150) addRes(state, 'SUP', 150 - num(state.resources.SUP));
  if (num(state.resources.PART) < 40) addRes(state, 'PART', 40 - num(state.resources.PART));
  state.resources.POL = Math.max(num(state.resources.POL), 10);

  state.stats.rebuilt = num(state.stats.rebuilt) + 1;
  state.flags.rebuild = true;
  state.flags.rebuildYear = state.year;
  log(state, `部队重编（${opts.reason || '全灭重建'}）：${chassis ? chassis.name : '一代机'} ×12，` +
    `新兵 +${need}（现有可出击 ${activeBefore}），费用约 ${wantCR} kCR。`, 'story');
  try { autoAssign(state); } catch (e) { /* 编成失败不阻塞重建 */ }
  ensureLineup(state);
  return true;
}

// 战线崩溃后的紧急整备（“崩溃重建”）：把受损机体按加急费（约 1.5× 常规维修）当场修复，
// 资金/备件不足的机体继续留厂。保证崩溃后建制仍在、不会退化成“2 台残机 + 空席”的死循环；
// 与全量重建（rebuildArmy）区分：这里保留机体型号与机师养成，只花钱换时间。
export function rebuildAfterCollapse(state, opts = {}) {
  if (!state || typeof state !== 'object') return { ok: false, repaired: 0, recruits: 0, spentCR: 0, spentPART: 0, skipped: 0 };
  state.flags = state.flags || {};
  if (!state.resources) state.resources = {};
  if (!Array.isArray(state.pilots)) state.pilots = [];
  if (!Array.isArray(state.units)) state.units = [];
  const year = Number(state.year) || START_YEAR;
  const infl = 1 + 0.045 * Math.max(0, year - 1975);
  let repaired = 0, spentCR = 0, spentPART = 0, skipped = 0;
  const damaged = (state.units || [])
    .filter(u => u && u.status !== 'destroyed' && (u.status === 'repair' || Number(u.hp) < Number(u.maxHp)))
    .sort((a, b) => (Number(a.maxHp) - Number(a.hp)) - (Number(b.maxHp) - Number(b.hp)));
  for (const u of damaged) {
    const maxHp = Math.max(1, Number(u.maxHp) || 1);
    const missing = Math.max(0, maxHp - Number(u.hp));
    if (missing <= 0) { u.hp = maxHp; u.status = 'ready'; u.repairWeeks = 0; continue; }
    // 加急维修：常规单价 1.6 → 2.4（1.5×），另加固定出动费
    const crCost = Math.round((missing * 2.4 + 40) * infl);
    const partCost = Math.max(1, Math.ceil(missing / 30));
    if ((Number(state.resources.CR) || 0) < crCost || (Number(state.resources.PART) || 0) < partCost) {
      skipped++;
      continue;
    }
    addRes(state, 'CR', -crCost);
    addRes(state, 'PART', -partCost);
    spentCR += crCost; spentPART += partCost;
    u.hp = maxHp; u.status = 'ready'; u.repairWeeks = 0; u.destroyedInBattle = false;
    repaired++;
  }
  // 崩溃后若可出击机师不足 9 席，紧急转正/征召（不占用常规培养节奏）
  let recruits = 0;
  let fit = (state.pilots || []).filter(pilotFitForDuty).length;
  if (fit < 9) {
    const cadets = (state.pilots || [])
      .filter(p => p && p.status === 'cadet' && !(Number(p.injuryWeeks) > 0))
      .sort((a, b) => (Number(b.cadetWeeks) || 0) - (Number(a.cadetWeeks) || 0));
    while (fit < 9 && cadets.length) {
      if (promoteCadet(state, cadets.shift(), '战损后紧急补位')) fit++;
    }
    while (fit < 9 && livingPilots(state).length < P0.PILOT_ROSTER_CAP) {
      const p = recruitPilot(state, null);
      if (!p) break;
      p.status = 'active';
      p.age = 18 + ri(state, 0, 2);
      p.bornYear = year - Number(p.age);
      p.cadetWeeks = P0.CADET_GRAD_WEEKS;
      fit++; recruits++;
    }
  }
  state.stats = state.stats || {};
  state.stats.emergency = num(state.stats.emergency) + 1;
  ensureLineup(state);
  log(state, `战线崩溃后紧急整备（${opts.reason || '战损恢复'}）：修复 ${repaired} 台（${spentCR} kCR / ${spentPART} 备件）` +
    `${skipped ? `，${skipped} 台因资源不足继续留厂` : ''}${recruits ? `，紧急征召 ${recruits} 人` : ''}。`, 'story');
  return { ok: true, repaired, recruits, spentCR, spentPART, skipped };
}

// 战后结算：经验/击杀/数据/资源/伤亡（含阵亡上限）/损伤入厂/重建判定/日程推进
// P0 修复：① collapse/大损/存活≤2 进入重建流程（真正打光才全量重建，否则紧急整备）；
// ② 战后不再免费全修（维修按周计费）；③ 阵亡受单场/年度上限约束（R1 目标 0.5—1.5/年）；
// ④ 伤员禁止出击、空席由可用预备补位。
export function finishBattle(state, result = {}, battle = null) {
  result = result || {};
  battle = battle || state.battle || null;
  if (!state || typeof state !== 'object') return null;
  state.stats = state.stats || { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 };
  state.flags = state.flags || {};
  if (!state.resources) state.resources = {};
  if (!Array.isArray(state.pilots)) state.pilots = [];
  if (!Array.isArray(state.units)) state.units = [];
  const mission = currentMission(state) || state.flags.activeMission || null;
  const gradeRaw = String(result.grade || (battle && battle.grade) || (mission && mission.grade) || 'B').toUpperCase();
  const grade = GRADE_REWARD[gradeRaw] ? gradeRaw : 'B';
  const facts = battleFacts(result, battle);
  const win = facts.winner === 'player';
  const kills = facts.kills;
  const year = Number(state.year) || START_YEAR;
  const inflation = 1 + 0.04 * (year - 1975);
  const reward = { ...(GRADE_REWARD[grade] || GRADE_REWARD.B) };
  const rewardCR = Math.round(reward.CR * inflation);
  const medLv = clamp(num(state.base && state.base.facilities && state.base.facilities.medical) || 1, 1, 5);

  const pilotIds = collectPilotIds(state, result, battle);
  // 战斗引擎在单位副本上结算：先把 HP/击毁同步回 state（毁伤入厂，待周维修）
  for (const k of ['lostUnitIds', 'destroyedUnitIds']) {
    if (Array.isArray(result[k])) {
      for (const raw of result[k]) {
        const u = getUnit(state, (raw && typeof raw === 'object') ? raw.id : raw);
        if (u && u.status === 'ready') { u.status = 'repair'; u.hp = 0; u.repairWeeks = Math.max(3, num(u.repairWeeks)); }
      }
    }
  }
  applyUnitDamage(state, facts);

  const summary = {
    grade, win, kills, xp: 0, type: facts.type || null, collapse: facts.collapseSide,
    losses: facts.lostCount, alive: facts.aliveEnd, rounds: facts.rounds,
    reward: { CR: rewardCR, SUP: reward.SUP, PART: reward.PART, REP: 0, DATA: 0 },
    dead: [], injured: [], unitsLost: 0, rebuilt: false, fullRebuild: false, data: 0, deathComp: 0,
    rawDeaths: 0
  };

  // ---- 阵亡：战斗引擎 pilotOutcomes 优先；带单场/年度上限（超出转重伤） ----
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
  if (state.flags.protectYear !== year) { state.flags.protectYear = year; state.flags.protectLeft = 1; }
  if (state.flags.deathYear !== year) { state.flags.deathYear = year; state.flags.deathYearCount = 0; }
  summary.rawDeaths = (deadIds || []).length;
  let battleDeathBudget = P0.DEATH_PER_BATTLE;

  const injurePilot = (p, weeks, reason) => {
    p.wasCadet = p.status === 'cadet';
    p.status = 'injured';
    p.injuryWeeks = Math.max(Number(p.injuryWeeks) || 0, weeks);
    p.mechId = null; p.seat = null;
    for (const u of (state.units || [])) if (u && u.pilotId === p.id) u.pilotId = null;
    summary.injured.push(p.id);
    log(state, `${p.name} ${reason}（康复 ${Math.ceil(p.injuryWeeks)} 周）。`, 'injury');
  };

  for (const id of (deadIds || [])) {
    const p = getPilot(state, id);
    if (!p || p.status === 'dead' || p.status === 'retired') continue;
    // 每年 1 次剧情保护/紧急抢救：按 STORY_PROTECT 概率把死亡改写为重伤
    if (Number(state.flags.protectLeft) > 0) {
      state.flags.protectLeft -= 1;
      if (rng(state) < P0.STORY_PROTECT) {
        injurePilot(p, 4 + ri(state, 1, 3), '本应阵亡，被剧情保护改写为重伤');
        continue;
      }
    }
    // 单场/年度阵亡上限：超出者经医疗后送改写为长期重伤（保证 0.5—1.5 阵亡/年）
    if (battleDeathBudget <= 0 || num(state.flags.deathYearCount) >= P0.DEATH_PER_YEAR) {
      injurePilot(p, 5 + ri(state, 1, 4), '阵亡判定经医疗后送改写为重伤');
      continue;
    }
    battleDeathBudget -= 1;
    state.flags.deathYearCount = num(state.flags.deathYearCount) + 1;
    p.status = 'dead';
    p.mechId = null; p.seat = null;
    for (const u of (state.units || [])) if (u && u.pilotId === id) u.pilotId = null;
    summary.dead.push(id);
    log(state, `${p.name} 阵亡。`, 'death');
  }

  // ---- 重伤：战斗引擎 injured / 结果列表 → 康复周数按医疗等级 ----
  let injuredIds = facts.injuredIds.filter(id => { const p = getPilot(state, id); return p && p.status !== 'dead' && !summary.injured.includes(id); });
  if (!injuredIds.length) {
    for (const k of ['injuredPilotIds', 'injuredIds', 'woundedIds']) {
      if (Array.isArray(result[k]) && result[k].length) {
        injuredIds = result[k].map(x => (x && typeof x === 'object') ? x.id : x)
          .filter(id => { const p = getPilot(state, id); return p && p.status !== 'dead' && !summary.injured.includes(id); });
        break;
      }
    }
  }
  if (!injuredIds.length) {
    let injCount = 0;
    if (result.injured && typeof result.injured === 'object') injCount = intField(result.injured, ['player'], 0);
    else injCount = intField(result, ['injuries', 'injured', 'wounded'], 0);
    if (injCount > 0 && pilotIds.length) {
      injuredIds = pickRandom(state, pilotIds.filter(id => {
        const p = getPilot(state, id); return p && p.status !== 'dead' && p.status !== 'injured' && !summary.injured.includes(id);
      }), injCount);
    }
  }
  for (const id of injuredIds) {
    const p = getPilot(state, id);
    if (!p || p.status === 'dead') continue;
    const weeks = Math.max(1, Math.round((2 + ri(state, 1, 5)) * (1 - 0.1 * medLv)));
    injurePilot(p, weeks, '重伤');
  }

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
    p.fatigue = clamp(num(p.fatigue) + 25, 0, 100);   // 小战斗 +25 / 作战 +35（取中位）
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

  // ---- 阵亡抚恤（真实花钱；R10 经济闭环）----
  const deathComp = Math.round(summary.dead.length * P0.DEATH_COMP_CR * inflation);
  if (deathComp > 0) { addRes(state, 'CR', -deathComp); summary.deathComp = deathComp; }

  // ---- 机体损失统计（战斗引擎标记 destroyed / hp≤0 的单位）----
  summary.unitsLost = facts.lostCount;
  summary.aliveEnd = facts.aliveEnd;

  // ---- 战绩统计 ----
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
  log(state, `战斗结束：${win ? '胜利' : '失败'}（${grade} 级），击坠 ${kills}，` +
    `我方损失 ${facts.lostCount} 台 / 阵亡 ${summary.dead.length} / 重伤 ${summary.injured.length}，` +
    `奖金 ${rewardCR} kCR，数据 +${dp}。`, 'battle');

  // ---- 重建判定（P0）：战线崩溃 / 单场损失 ≥10 台 / 存活 ≤2 → 进入重建流程 ----
  // 两层：
  //   ① 真正打光（损失 ≥10 台、或整备后已凑不出 3 台可用机、或 0 机师）→ 全量重建
  //      （新机体 + 补足 12 名可出击机师 + 基地保底资金），统计为 stats.rebuilt；
  //   ② 战线崩溃但建制尚存（存活 ≤2 / collapse）→ 紧急整备：加急修好受损机体、补机师，
  //      保留机体型号与机师养成，统计为 stats.emergency（避免每次失败都把养成清零）。
  const collapsed = facts.collapseSide === 'player' || (facts.type === 'collapse' && !win);
  const readyAfter = (state.units || []).filter(u => u && u.status === 'ready').length;
  const wiped = facts.lostCount >= 10 || facts.aliveEnd <= 0 || readyAfter <= 2 || !livingPilots(state).length;
  if (wiped) {
    const reason = facts.lostCount >= 10 ? '机队全损' : readyAfter <= 2 ? '可用兵力不足' : '兵员耗尽';
    summary.rebuilt = rebuildArmy(state, { reason });
    summary.fullRebuild = true;
    log(state, `部队战损过重（${reason}），启动全量重建程序。`, 'story');
  } else if (collapsed) {
    summary.collapse = 'player';
    summary.emergency = rebuildAfterCollapse(state, { reason: '战线崩溃' });
    summary.rebuilt = true;          // 已进入重建流程（保留建制的紧急重建）
    summary.fullRebuild = false;
  }
  // 战后不再免费全修：受损/损毁机体保持 repair 状态，由 repairTick 逐周付费修复；
  // 这里只整理编成（伤员/大破机撤席，可用预备顶上空席）。
  clearStaleAssignments(state);
  ensureLineup(state);

  // 战后第 1 周为普通周（07 §2.3.4：战后不再给缓冲周），日期 +1
  stepDate(state);
  summary.date = dateStr(state);

  // 战后进入新的一周：生成该周 7 天训练盘，保证概况页回基地即可选卡
  if (!state.flags.campaignEnd) {
    const board = generateWeekBoard(state);
    summary.board = board ? {
      year: board.year, week: board.week, day: board.day, days: board.days,
      tiles: board.tiles.length, hand: board.hand.length, handSize: board.handSize,
      maxCards: boardSpec(state).maxCards
    } : null;
  } else {
    summary.board = boardSummary(state);
  }
  return summary;
}

// 当前战役状态摘要（UI 概况页用）
export function campaignSummary(state) {
  const mission = currentMission(state);
  const next = nextBattleWeek(state);
  const front = getFront(state);
  // 训练盘惰性初始化（旧存档/刚开局时保证概况页有本周盘可显示）
  const board = ensureBoard(state);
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
    campaignEnd: !!state.flags.campaignEnd,
    board: board ? {
      year: board.year, week: board.week, day: board.day, days: board.days,
      tiles: board.tiles.length, hand: (board.hand || []).length, handSize: board.handSize,
      efficiency: board.efficiency, finished: !!board.finished, battleDue: !!board.battleDue,
      maxCards: boardSpec(state).maxCards, teamFocus: (state.teamFocus || []).slice()
    } : null,
    teamFocus: (state.teamFocus || []).slice()
  };
}
