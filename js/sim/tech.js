// 科技树推进（纯逻辑，不碰 DOM）
// 依据：讨论稿 09 §2.3/§3.12（NPC 自动研发 + 数据加速 ≤156 周）；11 §7（各国自动进度、DP 汇率）。
// 约定：state.tech.nodes[mechaId] = { progress: 玩家进度 0—100, npc: NPC 进度 0—100, unlocked }
import { clamp } from '../core/util.js';
import { log } from '../core/state.js';
import { DATA } from '../data/index.js';

export const EARLY_WEEK_CAP = 156; // 最多提前 3 年（156 周）
export const DP_PER_PROGRESS = 5;  // 5 DP = 1 点进度（09 §3.12 固定汇率）

function mechaList() { return DATA.mecha || []; }
function nodeYear(m) { return Number(m && m.year) || 1974; }

// 绝对周序号（1974 W1 = 0）
export function absWeek(year, week) {
  return (Number(year) - 1974) * 52 + (Number(week) - 1);
}

function ensureNode(state, m) {
  if (!state.tech) state.tech = { nodes: {}, dataByNation: {} };
  if (!state.tech.nodes) state.tech.nodes = {};
  let node = state.tech.nodes[m.id];
  if (!node || typeof node !== 'object') {
    node = { progress: 0, npc: 0, unlocked: false };
    state.tech.nodes[m.id] = node;
  }
  if (!Number.isFinite(node.progress)) node.progress = 0;
  if (!Number.isFinite(node.npc)) node.npc = 0;
  if (typeof node.unlocked !== 'boolean') node.unlocked = false;
  return node;
}

function unlockNode(state, m, node, reason) {
  if (node.unlocked) return false;
  node.unlocked = true;
  node.progress = 100;
  node.npc = 100;
  node.unlockYear = state.year;
  log(state, `科技解锁：${m.name || m.id}（${m.nation || ''} ${m.gen || ''}代）${reason ? ' —— ' + reason : ''}。`, 'tech');
  return true;
}

// 每周科技推进：
// - NPC 各国按历史年表自动研发（不可改写，11 §7.1）
// - 研发设施每周产出 DATA（12 §2.2.3：100×Lv DATA/周在这里按 1×Lv 折算成玩家可用的加速点）
// - 年份到达服役年 → 自动解锁；玩家数据进度满 → 最多提前 156 周解锁
export function techTick(state) {
  const nodes = (state.tech && state.tech.nodes) || {};
  const report = { unlocked: [], npcProgressed: 0, dataGain: 0 };
  const nowAbs = absWeek(state.year, state.week);

  for (const m of mechaList()) {
    const node = ensureNode(state, m);
    if (node.unlocked) continue;
    const releaseAbs = absWeek(nodeYear(m), 1);
    const preStart = releaseAbs - EARLY_WEEK_CAP; // 预研期 3 年
    // NPC 进度：预研开始后线性涨到 100（156 周）
    const npc = clamp(((nowAbs - preStart) / EARLY_WEEK_CAP) * 100, 0, 100);
    node.npc = Math.round(npc);
    if (node.npc > 0) report.npcProgressed++;

    // 年份到达服役年：NPC 自动解锁（历史不可改写）
    if (state.year >= nodeYear(m)) {
      if (unlockNode(state, m, node, 'NPC 按历史服役年列装')) report.unlocked.push(m.id);
      continue;
    }
    // 玩家数据加速满进度，且不早于服役年 −3 年
    if (node.progress >= 100 && nowAbs >= preStart) {
      if (unlockNode(state, m, node, '数据加速')) report.unlocked.push(m.id);
    } else if (node.progress >= 100) {
      node.progress = 99; // 太早，卡在最后 1 点等待最早解锁窗口
    }
  }

  // 研发设施：每周产出通用 DATA（Lv1—5 → 1—5 点/周）
  const rndLv = clamp(Number(state.base && state.base.facilities && state.base.facilities.rnd) || 1, 1, 5);
  const gain = rndLv;
  if (!state.research || typeof state.research !== 'object') state.research = { points: 0 };
  state.research.points = (Number(state.research.points) || 0) + gain;
  if (!state.resources) state.resources = {};
  state.resources.DATA = (Number(state.resources.DATA) || 0) + gain;
  report.dataGain = gain;

  return report;
}

// 玩家用 DATA 加速某节点：5 DP = 1 点进度 = 1.56 周提前（上限 156 周）
// data 可为数字（消耗通用 DATA 点数）或 { points, nation }
export function accelerate(state, nodeId, data) {
  const m = mechaList().find(x => x && x.id === nodeId);
  if (!m) return { ok: false, reason: '未知科技节点' };
  const node = ensureNode(state, m);
  if (node.unlocked) return { ok: false, reason: '该机体已解锁' };

  let points = 0;
  let nation = null;
  if (data === undefined || data === null) {
    // 默认（UI 直接点「加速」）：每次投入最多 25 点可用数据
    points = Math.min(25, Number(state.resources && state.resources.DATA) || 0);
  } else if (typeof data === 'number' && Number.isFinite(data)) points = data;
  else if (typeof data === 'object') {
    points = Number(data.points) || 0;
    nation = data.nation || null;
    if (!points) points = Math.min(25, Number(state.resources && state.resources.DATA) || 0);
  }
  // 优先扣指定国别的数据，再扣通用 DATA
  if (nation && state.tech && state.tech.dataByNation && Number(state.tech.dataByNation[nation]) > 0) {
    const useNation = Math.min(Math.floor(state.tech.dataByNation[nation]), Math.max(0, points));
    state.tech.dataByNation[nation] -= useNation;
    points -= useNation;
  }
  const available = Number(state.resources && state.resources.DATA) || 0;
  points = Math.min(Math.max(0, Math.floor(points)), Math.floor(available));
  if (points <= 0) return { ok: false, reason: '没有可用数据点' };

  if (!state.research) state.research = { points: 0 };
  state.research.points = Math.max(0, (Number(state.research.points) || 0) - points);
  state.resources.DATA = available - points;

  const before = node.progress;
  node.progress = clamp(before + points / DP_PER_PROGRESS, 0, 100);
  const nowAbs = absWeek(state.year, state.week);
  const preStart = absWeek(nodeYear(m), 1) - EARLY_WEEK_CAP;
  let unlocked = false;
  if (node.progress >= 100) {
    if (nowAbs >= preStart) unlocked = unlockNode(state, m, node, '玩家数据加速');
    else node.progress = 99;
  }
  log(state, `投入 ${points} 点数据加速「${m.name || m.id}」：${before.toFixed(1)} → ${node.progress.toFixed(1)}。`, 'tech');
  return {
    ok: true, nodeId, progress: Math.round(node.progress * 10) / 10,
    unlocked, spent: points, weeksEarly: Math.round(node.progress * 1.56)
  };
}

// 直接解锁（UN 配给 / 援助 / 测试机 / 事件获得）：不走数据进度
export function unlockMecha(state, nodeId) {
  const m = mechaList().find(x => x && x.id === nodeId);
  if (!m) return { ok: false, reason: '未知机体' };
  const node = ensureNode(state, m);
  if (node.unlocked) return { ok: false, reason: '该机体已解锁' };
  unlockNode(state, m, node, '配给/事件解锁');
  return { ok: true, nodeId };
}

// 查询某节点状态（UI 用）
export function getTechNode(state, nodeId) {
  const m = mechaList().find(x => x && x.id === nodeId);
  if (!m) return null;
  const node = ensureNode(state, m);
  return {
    ...node, id: m.id, name: m.name, nation: m.nation, gen: m.gen, year: m.year,
    earliestYear: nodeYear(m) - 3
  };
}

// 按年份可解锁的机体（科技树 UI 用）
export function techByYear(state) {
  const rows = [];
  for (const m of mechaList()) {
    const node = ensureNode(state, m);
    rows.push({
      id: m.id, name: m.name, nation: m.nation, gen: m.gen, year: m.year,
      unlocked: node.unlocked, progress: node.progress, npc: node.npc
    });
  }
  rows.sort((a, b) => (a.year - b.year) || String(a.id).localeCompare(String(b.id)));
  return rows;
}
