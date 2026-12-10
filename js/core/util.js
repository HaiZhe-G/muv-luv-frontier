// 通用工具：随机数、等级、格式化、DOM 辅助
export const N_MAX = 20;
export const GRADE_LABELS = ['G-','G','G+','F-','F','F+','E-','E','E+','D-','D','D+','C-','C','C+','B-','B','B+','A-','A','A+'];
const TIER_COLORS = ['#6e7681','#6e7681','#8b949e','#8b949e','#8b949e','#a5a5a5','#58a6ff','#58a6ff','#58a6ff','#3fb950','#3fb950','#3fb950','#d29922','#d29922','#d29922','#f0883e','#f0883e','#f0883e','#f85149','#f85149','#f85149'];

export function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
export function avg(arr) { if (!arr.length) return 0; return arr.reduce((s, x) => s + x, 0) / arr.length; }
export function sum(arr) { return arr.reduce((s, x) => s + x, 0); }
export function fmt(n) { return Math.round(n).toLocaleString('zh-CN'); }
export function uid(prefix = 'id') { return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }
export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function grade(n) {
  const i = clamp(Math.round(n), 0, N_MAX);
  return { n: i, label: GRADE_LABELS[i], color: TIER_COLORS[i], tier: i };
}
export function gradeColor(n) { return grade(n).color; }

// mulberry32
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 基于 state.rng 的随机流：每调用一次都推进 state.rng（可序列化）
export function rng(state) {
  const f = makeRng(state.rng >>> 0);
  const v = f();
  state.rng = Math.floor(v * 4294967296) >>> 0;
  return v;
}
export function ri(state, a, b) { return a + Math.floor(rng(state) * (b - a + 1)); }
export function chance(state, p) { return rng(state) < p; }
export function pick(state, arr) { if (!arr || !arr.length) return null; return arr[Math.floor(rng(state) * arr.length)]; }
export function shuffle(state, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng(state) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function weightedPick(state, items, weightFn = x => 1) {
  if (!items || !items.length) return null;
  const ws = items.map(x => Math.max(0, weightFn(x)));
  const total = ws.reduce((s, x) => s + x, 0);
  if (total <= 0) return items[0];
  let r = rng(state) * total;
  for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

export function dateLabel(year, week) { return `${year} 年 W${String(week).padStart(2, '0')}`; }
export function seasonOf(week) {
  if (week <= 13) return '冬末';
  if (week <= 26) return '春';
  if (week <= 39) return '夏';
  return '秋';
}
export function resourceLabel(key) {
  return ({ CR: '资金', SUP: '物资', GE: 'G 元素', FUEL: '燃料', PART: '备件', DATA: '数据', REP: '声望', POL: '政治资本' })[key] || key;
}
export function statLabel(key) {
  return ({ ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥力', EXE: '执行力' })[key] || key;
}
export function seatLabel(seat) {
  return ({
    P1: '火力管制机', P2: '指挥机', P3: '盾卫机', P4: '突击手', P5: '重火力手',
    P6: '机动突击', P7: '侧翼机', P8: '侦察机', P9: '狙击机'
  })[seat] || seat;
}
export const SEATS = ['P1','P2','P3','P4','P5','P6','P7','P8','P9'];
export const STAT_KEYS = ['ACC','PWR','MOB','RNG','SNS','CMD','EXE'];
export const RES_KEYS = ['CR','SUP','GE','FUEL','PART','DATA','REP','POL'];
