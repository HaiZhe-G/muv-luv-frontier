// 周训练盘 UI v4 —— 训练月（4 周 × 7 天 = 28 天）＋训练卡手牌，合并原「年度日历」到月盘
// 依据：docs/BOARD_EIKAN_SPEC.md
//   · 训练卡上的数字 = 推进天数 1—5；出卡后棋子沿 7 天日程前进；每 7 天结算一个游戏周，
//     4 周（28 天）= 一个训练月后换月（与 campaign 每 4 周一次的月结对齐）。
//   · 主视图 = 当前训练月的 4 周 × 7 天月盘（当前周展开真实格子，其它周为预测/已过）+
//     底部手牌 + 右侧预览/落格结算；远月与全年赛程在「年度赛程」悬浮窗里看，不靠页面纵向滚动。
//   · 悬停预览只更新右侧预览 DOM（固定高度，不参与左侧布局），并做幂等 + 防抖，
//     不再整体重渲染 / 不重建手牌 → 修复「鼠标放上手牌疯狂闪烁」。
//
// 与 sim/board.js 的契约（保持）：
//   ensureBoard(state) / boardSummary(state) / playCard(state, cardId) / previewCard(state, cardId)
//   boardSummary 新增 month（28 天月盘）、yearSchedule（13 个训练月）、monthDay/monthProgress
//   playCard → { ok, moved, days, path, landing, events, weekEnded, battleDue, mission, enemy,
//                cards:{hand,deckCount,drawn}, efficiency, board, weekResult }
//   previewCard → { ok, steps, moved, path, landing, efficiency, expMult, effectLines,
//                   totalEffects, totalLines, willEndWeek, willTriggerBattle }
import { escapeHtml as esc } from '../core/util.js';
import * as Board from '../sim/board.js';

/* ============================================================
 * 常量
 * ========================================================== */
const STAT_LABEL = { ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行' };
const STAT_ORDER = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE'];
const QUALITY = {
  white: { label: '白', name: '普通', cls: 'white', tone: 'white' },
  blue: { label: '蓝', name: '精良', cls: 'blue', tone: 'blue' },
  purple: { label: '紫', name: '稀有', cls: 'purple', tone: 'purple' },
  gold: { label: '金', name: '卓越', cls: 'gold', tone: 'gold' }
};
const QUALITY_ORDER = ['white', 'blue', 'purple', 'gold'];
const SOURCE_ICON = { 设施: '▣', 队伍重点: '★', 事件: '❗', 特训: '✦', 商店: '¤', 保底: '◇', 基地: '⌂' };

// 格子类型外观（与 board.js TILE_TYPES 的 id 对齐，同时兼容旧 id）
const TILE_META = {
  start: { label: '周初', icon: '始', tone: 'green', hint: '周初已结算：简报 / 点检' },
  white: { label: '白格', icon: '白', tone: 'white', hint: '随机小事件（多数好、少量坏）' },
  blue: { label: '好事件蓝格', icon: '蓝', tone: 'blue', hint: '确定的好事件' },
  red: { label: '坏事件红格', icon: '红', tone: 'red', hint: '确定的坏事件' },
  green: { label: '回复绿格', icon: '绿', tone: 'green', hint: '疲劳 / 压力回复，伤员恢复' },
  yellow: { label: '训练效率黄格', icon: '黄', tone: 'yellow', hint: '下一张训练卡经验效率提升' },
  train: { label: '训练格', icon: '訓', tone: 'orange', hint: '专项训练 / 属性成长' },
  training: { label: '训练格', icon: '訓', tone: 'orange', hint: '专项训练 / 属性成长' },
  special: { label: '专项特训格', icon: '特', tone: 'orange', hint: '特训 / 高价值训练' },
  person: { label: '人物格', icon: '人', tone: 'purple', hint: '对应人物事件' },
  research: { label: '科研格', icon: '研', tone: 'blue', hint: '科研 / DATA' },
  analysis: { label: '分析格', icon: '析', tone: 'blue', hint: '战训数据分析' },
  economy: { label: '经济格', icon: '资', tone: 'yellow', hint: '资金 / 拨款' },
  supply: { label: '补给格', icon: '补', tone: 'green', hint: '物资 / 备件补给' },
  hangar: { label: '机库整备格', icon: '库', tone: 'blue', hint: '机体整备 / 维修' },
  refit: { label: '改装格', icon: '改', tone: 'purple', hint: '武器 / 装甲改装' },
  intel: { label: '情报格', icon: '情', tone: 'blue', hint: '情报 / 索敌经验' },
  diplomacy: { label: '外交格', icon: '交', tone: 'purple', hint: '外交 / 政治资本' },
  tactics: { label: '战术研习格', icon: '战', tone: 'orange', hint: '战术 / 指挥成长' },
  morale: { label: '士气格', icon: '宣', tone: 'green', hint: '士气 / 压力回复' },
  risky: { label: '危险高收益格', icon: '险', tone: 'red', hint: '高收益、伴随受伤风险' },
  salvage: { label: 'BETA 残骸格', icon: '骸', tone: 'blue', hint: 'BETA 残骸 / 备件' },
  joint: { label: '联合演习格', icon: '联', tone: 'purple', hint: '联合演习 / 多国协同' },
  battle: { label: '固定战斗大格', icon: '戰', tone: 'red', hint: '固定大格：不可越过，到达即触发战斗' },
  fixed_event: { label: '固定事件大格', icon: '式', tone: 'purple', hint: '固定大格：不可越过，到达即触发剧情' },
  event: { label: '固定事件', icon: '事', tone: 'purple', hint: '固定大格：不可越过，到达即触发剧情' },
  study: { label: '学习格', icon: '学', tone: 'blue', hint: '学习 / 进路' },
  meal: { label: '食事会', icon: '食', tone: 'green', hint: '食事会 / 士气回复' },
  scout: { label: '侦察格', icon: '偵', tone: 'blue', hint: '侦察 / 情报' },
  rest: { label: '休整格', icon: '憩', tone: 'green', hint: '休整 / 回复' },
  past: { label: '已结束', icon: '済', tone: 'white', hint: '该周日程已结束' },
  pre: { label: '未进行', icon: '—', tone: 'white', hint: '战役开始前的周（未进行）' },
  empty: { label: '空白格', icon: '·', tone: 'white', hint: '空白日程格' }
};
const TILE_ALIAS = {
  normal: 'white', event_white: 'white', random: 'white', good: 'blue', good_event: 'blue',
  bad: 'red', bad_event: 'red', heal: 'green', recovery: 'green', rest: 'green',
  eff: 'yellow', efficiency: 'yellow', boost: 'yellow', fixed_battle: 'battle',
  fixed_event: 'event', character: 'person', data: 'research', tech: 'research',
  supply_event: 'supply', economy_event: 'economy', training_tile: 'training'
};

// 基地设施→训练盘联动兜底表（boardSummary 未提供 facilities 时使用；标注“倾向”）
const FACILITY_FALLBACK = [
  { key: 'training', label: '训练场', cards: '射击 / 机动 / 火力 / 近战 / 体能', tiles: '普通训练 / 专项特训 / 实机演习' },
  { key: 'simulator', label: '模拟器', cards: '模拟器战术包 / 高强度对抗 / 战术研习', tiles: '模拟器特训 / 战术研习' },
  { key: 'rnd', label: '研发', cards: '研发数据研习 / 学习 / 情报', tiles: '科研 / 数据分析' },
  { key: 'medical', label: '医疗', cards: '医疗康复 / 休整', tiles: '医疗 / 恢复' },
  { key: 'barracks', label: '宿舍', cards: '宿舍休整 / 食事会', tiles: '恢复 / 疗养' },
  { key: 'supply', label: '补给库', cards: '后勤调度 / 补给', tiles: '经济 / 补给' },
  { key: 'hangar', label: '机库', cards: '装甲维护 / 维修', tiles: '机库整备 / 残骸回收' },
  { key: 'repair', label: '维修厂', cards: '改装工坊实训 / 武器调校', tiles: '改装工坊' },
  { key: 'command', label: '指挥', cards: '指挥协同 / 进路相谈 / 联合演习', tiles: '士气 / 事件 / 情报 / 外交 / 联合演习', handCap: 1 }
];

/* ============================================================
 * 小工具
 * ========================================================== */
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, num(v)));
const pad2 = n => String(num(n)).padStart(2, '0');
const isFn = v => typeof v === 'function';
const arr = v => (Array.isArray(v) ? v : []);
function namesOf(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    return v.map(x => (x && typeof x === 'object') ? (x.name || x.label || x.title || x.id || '') : String(x))
      .filter(Boolean).join(' / ');
  }
  if (typeof v === 'object') return v.name || v.label || v.id || '';
  return String(v);
}
function tryCall(fn, fallback) {
  try { return isFn(fn) ? fn() : fallback; } catch (err) { console.warn('[board-ui] API 调用失败', err); return fallback; }
}
function qMeta(id) { return QUALITY[id] || QUALITY.white; }
function qIdx(id) { const i = QUALITY_ORDER.indexOf(id); return i < 0 ? 0 : i; }
function statName(k) { return STAT_LABEL[k] || k; }
function sourceIcon(src) {
  const s = String(src || '');
  for (const k of Object.keys(SOURCE_ICON)) if (s.includes(k)) return SOURCE_ICON[k];
  return '▣';
}
function tileMeta(type) {
  const key = TILE_ALIAS[type] || type;
  return TILE_META[key] || { label: String(type || '格'), icon: '·', tone: 'white', hint: '' };
}
function round3(x) { return Math.round(num(x) * 1000) / 1000; }

// 本地效果行（board.describeEffects 不可用时的兜底）
function describeEffectsLocal(effects) {
  const eff = effects || {};
  const lines = [];
  if (eff.stats) for (const [k, v] of Object.entries(eff.stats)) if (num(v)) lines.push(`${statName(k)} ${num(v) > 0 ? '+' : ''}${round3(v)}`);
  if (num(eff.fatigue)) lines.push(`疲劳 ${num(eff.fatigue) > 0 ? '+' : ''}${Math.round(num(eff.fatigue))}`);
  if (num(eff.stress)) lines.push(`压力 ${num(eff.stress) > 0 ? '+' : ''}${Math.round(num(eff.stress))}`);
  if (eff.res) for (const [k, v] of Object.entries(eff.res)) if (num(v)) lines.push(`${k} ${num(v) > 0 ? '+' : ''}${Math.round(num(v))}`);
  if (num(eff.data)) lines.push(`DATA +${Math.round(num(eff.data))}`);
  if (num(eff.exp)) lines.push(`经验 +${round3(eff.exp)}`);
  if (num(eff.repair)) lines.push(`修复 +${Math.round(num(eff.repair))} HP`);
  if (num(eff.heal)) lines.push(`康复 +${round3(eff.heal)} 周`);
  if (num(eff.injury)) lines.push(`⚠ 受伤风险 ${Math.round(num(eff.injury))} 人`);
  if (num(eff.card)) lines.push('抽训练卡');
  if (num(eff.efficiency)) lines.push(`训练效率 ×${round3(eff.efficiency)}`);
  return lines;
}
function effectLinesOf(obj) {
  if (!obj) return [];
  if (Array.isArray(obj.effectLines) && obj.effectLines.length) return obj.effectLines.map(String);
  if (obj.effects) return describeEffectsLocal(obj.effects);
  if (obj.weekly) return describeEffectsLocal(obj.weekly);
  return [];
}
function lineSignClass(line) {
  const s = String(line);
  if (/疲劳|压力|伤/.test(s)) return /[-−]\s*\d/.test(s) ? 'is-gain' : 'is-cost';
  if (/[-−]\s*\d/.test(s)) return 'is-cost';
  return 'is-gain';
}

// 玩家可见属性数值统一 ×10（与机师页/编成/机体页一致）：内部设计值 0—20 → 显示 0—200。
// 只改显示文案，不改结算。训练卡/格子的「属性成长」也是同一量纲，按同样口径 ×10。
const STAT_GAIN_RE = /(精度|火力|机动|射程|索敌|指挥|执行)(\s*)([+\-−])\s*([0-9]*\.?[0-9]+)/g;
function fmtDisplayNum(v) {
  const a = Math.abs(v);
  if (a >= 10) return String(Math.round(v));
  return String(Math.round(v * 100) / 100);
}
function scaleStatLine(line) {
  const s = String(line == null ? '' : line);
  return s.replace(STAT_GAIN_RE, (m, name, sp, sign, numStr) => {
    const v = Number(numStr);
    if (!Number.isFinite(v)) return m;
    const signOut = sign === '−' ? '-' : sign;
    return `${name}${sp}${signOut}${fmtDisplayNum(v * 10)}`;
  });
}
// 批量：只处理「属性成长」行（经验/资源/疲劳等原样）
function dispStatLines(lines) {
  return arr(lines).map(l => scaleStatLine(l));
}

/* ============================================================
 * API 适配层
 * ========================================================== */
function apiSummary(state) { return tryCall(() => Board.boardSummary(state), null); }
function apiPreview(state, cardId) {
  if (isFn(Board.previewCard)) return tryCall(() => Board.previewCard(state, cardId), null) || localPreviewFallback(state, cardId);
  return localPreviewFallback(state, cardId);
}
function apiPlay(state, cardId) {
  if (isFn(Board.playCard)) return tryCall(() => Board.playCard(state, cardId), null);
  return { ok: false, error: '训练盘逻辑升级中（board.playCard 未就绪），请稍后再试' };
}
function isLegacySummary(raw) {
  return !!(raw && !Array.isArray(raw.hand) && Array.isArray(raw.cards) && (raw.day == null));
}
function localPreviewFallback(state, cardId) {
  const raw = apiSummary(state);
  if (!raw) return null;
  const cards = Array.isArray(raw.hand) ? raw.hand : arr(raw.cards);
  const card = cards.find(c => c && c.id === cardId);
  if (!card) return null;
  const days = clamp(num(raw.days) || 7, 1, 7);
  const day = clamp(num(raw.day) || 1, 1, days);
  const steps = clamp(num(card.steps) || 1, 0, 5);
  const tiles = arr(raw.tiles);
  const fixed = tiles.find(t => t && t.fixed && num(t.day) > day);
  const cap = Math.min(days, fixed ? num(fixed.day) : days);
  const target = Math.min(day + steps, cap);
  const path = [];
  for (let d = day + 1; d <= target; d++) {
    const t = tiles.find(x => num(x.day) === d) || tiles[d - 1] || {};
    path.push({ ...t, day: d });
  }
  const landing = steps > 0 && path.length ? path[path.length - 1] : null;
  return {
    ok: true, steps, moved: Math.max(0, target - day), path, landing,
    efficiency: num(raw.efficiency) || 1, expMult: num(raw.efficiency) || 1,
    effectLines: effectLinesOf(card),
    willEndWeek: !!landing && landing.day >= cap && !landing.fixed,
    willTriggerBattle: !!(landing && (landing.type === 'battle' || String(landing.type).indexOf('battle') >= 0))
  };
}

/* ============================================================
 * 只读模型（统一 boardSummary → 月盘模型）
 * ========================================================== */
let LAST_PLAY = null; // 最近一次落格结算（模块缓存，跨重渲染保留）
let PREVIEW = { cardId: null, tileDay: null, wday: null, data: null, pinned: false, at: 0 }; // 当前预览
function emptyPreview() { return { cardId: null, tileDay: null, wday: null, data: null, pinned: false, at: 0 }; }
function resetUiCache() { LAST_PLAY = null; PREVIEW = emptyPreview(); }

function normalizeTile(t, day, model) {
  const type = t && t.type ? String(t.type) : 'empty';
  const meta = tileMeta(type);
  const q = t && t.quality && QUALITY[t.quality] ? t.quality : 'white';
  const effLines = t ? dispStatLines(effectLinesOf(t)) : [];
  const last = LAST_PLAY;
  const landingHere = !!(last && last.landing && last.year === model.year && last.week === model.week && num(last.landing.day) === day);
  return {
    day,
    type,
    typeName: (t && (t.typeName || t.typeLabel)) || meta.label,
    title: (t && (t.title || t.name)) || meta.label,
    desc: (t && t.desc) || meta.hint,
    icon: (t && t.icon) || meta.icon,
    tone: meta.tone,
    quality: q,
    qualityLabel: (t && t.qualityLabel) || qMeta(q).label,
    qualityColor: (t && t.qualityColor) || '',
    qualityMult: t && t.qualityMult ? num(t.qualityMult) : 1,
    fixed: !!(t && t.fixed),
    effects: (t && t.effects) || null,
    effectLines: effLines,
    passed: day < model.day,
    current: day === model.day,
    landing: landingHere,
    empty: !t,
    placeholder: false,
    isStart: !!(t && (t.isStart || type === 'start')),
    isYellow: !!(t && (t.isYellow || type === 'yellow')),
    isBattle: !!(t && (t.isBattle || type === 'battle')),
    isFixedEvent: !!(t && (t.isFixedEvent || type === 'fixed_event')),
    resolved: !!(t && t.resolved),
    efficiencyBoost: t && t.efficiencyBoost != null ? num(t.efficiencyBoost) : null,
    cardCount: t ? num(t.cardCount) : 0,
    missionId: (t && t.missionId) || null,
    grade: (t && t.grade) || null
  };
}

function normalizeCard(c, i) {
  const steps = clamp(Math.round(num(c && (c.steps != null ? c.steps : c.durationWeeks))), 0, 5);
  const q = c && c.quality && QUALITY[c.quality] ? c.quality : 'white';
  const focus = arr(c && c.focus).filter(k => STAT_LABEL[k]);
  return {
    id: (c && (c.id || `card_${i}`)) || `card_${i}`,
    name: (c && (c.name || c.title)) || '训练卡',
    content: (c && (c.content || c.desc)) || '',
    desc: (c && c.desc) || '',
    steps,
    stepsLabel: (c && (c.stepsLabel || (c.content ? `训练持续时间：${steps} 天` : ''))) || `训练持续时间：${steps} 天`,
    focus,
    quality: q,
    qualityLabel: (c && c.qualityLabel) || qMeta(q).label,
    qualityMult: c && c.qualityMult ? num(c.qualityMult) : 1,
    source: (c && (c.source || c.sourceType)) || '设施',
    effects: (c && c.effects) || null,
    effectLines: dispStatLines(effectLinesOf(c)),
    totalLines: dispStatLines(arr(c && c.totalLines)),
    kind: (c && (c.kind || 'training')) || 'training',
    kindLabel: (c && c.kindLabel) || '',
    training: !(c && c.training === false),
    mobile: !(c && c.mobile === false),
    bailout: !!(c && c.bailout),
    raw: c || {}
  };
}

function normalizeFacilities(raw) {
  const out = [];
  if (raw && Array.isArray(raw.facilities) && raw.facilities.length) {
    for (const f of raw.facilities) {
      if (!f) continue;
      out.push({
        key: f.key || f.id || f.label, label: f.label || f.name || f.key || '设施',
        level: clamp(num(f.level), 1, 5),
        cards: namesOf(f.cards || f.cardNames || f.cardPool),
        tiles: namesOf(f.tiles || f.tileNames || f.unlockedNames),
        next: namesOf(f.next || f.nextNames || f.nextCards || f.nextTiles),
        qualityShift: num(f.qualityShift),
        handCap: num(f.handCap),
        handCapLabel: f.handCapLabel || '',
        note: f.note || '',
        source: 'api'
      });
    }
    return out;
  }
  if (raw && raw.facility && raw.facility.facilities) {
    for (const key of Object.keys(raw.facility.facilities)) {
      const f = raw.facility.facilities[key] || {};
      const fb = FACILITY_FALLBACK.find(x => x.key === key) || { label: f.label || key };
      out.push({
        key, label: f.label || fb.label || key, level: clamp(num(f.level), 1, 5),
        cards: fb.cards || '', tiles: namesOf(f.unlockedNames) || fb.tiles || '',
        next: namesOf(f.nextNames) || '', qualityShift: num(f.qualityShift), handCap: 0,
        handCapLabel: '', note: '', source: 'legacy'
      });
    }
    return out;
  }
  return null;
}

const WEEKS_PER_MONTH = 4;
const DAYS_PER_WEEK = 7;
const DAYS_PER_MONTH = WEEKS_PER_MONTH * DAYS_PER_WEEK;
function monthIndexOfWeek(week) {
  const w = clamp(Math.round(num(week)) || 1, 1, 52);
  return Math.floor((w - 1) / WEEKS_PER_MONTH) + 1; // 1—13
}
function monthRangeOfWeek(week) {
  const index = monthIndexOfWeek(week);
  const startWeek = (index - 1) * WEEKS_PER_MONTH + 1;
  return { index, startWeek, endWeek: startWeek + WEEKS_PER_MONTH - 1 };
}

// 非当前周的日程格（board.js monthPlan 给出占位 / 预测）
function normalizeMonthCell(d, day) {
  const type = d && d.type ? String(d.type) : 'training';
  const meta = tileMeta(type);
  const q = d && d.quality && QUALITY[d.quality] ? d.quality : 'white';
  return {
    day: num(d && d.day != null ? d.day : day),
    idx: day - 1,
    type,
    typeName: (d && d.typeName) || meta.label,
    title: (d && d.title) || meta.label,
    desc: (d && d.desc) || meta.hint,
    icon: (d && d.icon) || meta.icon,
    tone: meta.tone,
    quality: q,
    qualityLabel: (d && d.qualityLabel) || qMeta(q).label,
    fixed: !!(d && d.fixed),
    passed: !!(d && (d.passed || type === 'past')),
    current: false,
    pre: !!(d && d.pre) || type === 'pre',
    placeholder: !!(d && (d.placeholder || d.planned)) || type !== 'past',
    planned: !!(d && (d.placeholder || d.planned)),
    isStart: !!(d && d.isStart) || type === 'start',
    isBattle: !!(d && d.isBattle) || type === 'battle',
    isFixedEvent: !!(d && d.isFixedEvent) || type === 'fixed_event',
    isYellow: !!(d && d.isYellow) || type === 'yellow',
    effectLines: dispStatLines(effectLinesOf(d)),
    efficiencyBoost: d && d.efficiencyBoost != null ? num(d.efficiencyBoost) : null,
    cardCount: num(d && d.cardCount),
    missionId: (d && d.missionId) || null,
    grade: (d && d.grade) || null,
    resolved: !!(d && d.resolved)
  };
}

function fallbackMonth(model) {
  const range = monthRangeOfWeek(model.week);
  const weekOfMonth = clamp(model.week - range.startWeek + 1, 1, WEEKS_PER_MONTH);
  const weeks = [];
  for (let i = 0; i < WEEKS_PER_MONTH; i++) {
    const week = range.startWeek + i;
    const current = week === model.week;
    const days = [];
    for (let d = 1; d <= DAYS_PER_WEEK; d++) {
      if (current) days.push(model.tiles[d - 1] || normalizeTile(null, d, model));
      else days.push(normalizeMonthCell({ type: week < model.week ? 'past' : 'training', day: d, passed: week < model.week, placeholder: week > model.week }, d));
    }
    weeks.push({ week, weekOfMonth: i + 1, current, past: week < model.week, pre: false, future: week > model.week, mission: null, fixedEvent: null, days });
  }
  const dayOfMonth = (weekOfMonth - 1) * DAYS_PER_WEEK + model.day;
  return {
    index: range.index,
    label: `训练月 ${range.index}`,
    year: model.year,
    startWeek: range.startWeek,
    endWeek: range.endWeek,
    weeks: WEEKS_PER_MONTH,
    days: DAYS_PER_MONTH,
    dayOfMonth,
    weekOfMonth,
    day: model.day,
    currentWeek: model.week,
    progress: round3(dayOfMonth / DAYS_PER_MONTH),
    weeksData: weeks
  };
}
function normalizeMonth(raw, model) {
  if (!raw || !Array.isArray(raw.weeksData) || !raw.weeksData.length) return fallbackMonth(model);
  const weeksData = raw.weeksData.map((w, wi) => {
    const current = !!w.current;
    return {
      week: num(w.week) || (num(raw.startWeek) + wi),
      weekOfMonth: wi + 1,
      current,
      past: !!w.past,
      pre: !!w.pre,
      future: !!w.future,
      mission: w.mission || null,
      fixedEvent: w.fixedEvent || null,
      fixed: !!((w.mission && !w.past && !w.pre) || (w.fixedEvent && !w.past && !w.pre)),
      days: current && model.tiles.length
        ? model.tiles.map(t => ({ ...t }))
        : arr(w.days).map((d, i) => normalizeMonthCell(d, i + 1))
    };
  });
  const curWeekOfMonth = clamp(num(raw.weekOfMonth) || (weeksData.findIndex(w => w.current) + 1), 1, WEEKS_PER_MONTH);
  const dayOfMonth = clamp(num(raw.dayOfMonth) || ((curWeekOfMonth - 1) * DAYS_PER_WEEK + num(raw.day) || model.day), 1, DAYS_PER_MONTH);
  return {
    index: num(raw.index) || monthIndexOfWeek(model.week),
    label: raw.label || `训练月 ${num(raw.index) || monthIndexOfWeek(model.week)}`,
    year: num(raw.year) || model.year,
    startWeek: num(raw.startWeek) || (monthRangeOfWeek(model.week).startWeek),
    endWeek: num(raw.endWeek) || (monthRangeOfWeek(model.week).endWeek),
    weeks: num(raw.weeks) || WEEKS_PER_MONTH,
    days: num(raw.days) || DAYS_PER_MONTH,
    dayOfMonth,
    weekOfMonth: curWeekOfMonth,
    day: num(raw.day) || model.day,
    currentWeek: num(raw.currentWeek) || model.week,
    progress: num(raw.progress) || round3(dayOfMonth / DAYS_PER_MONTH),
    weeksData,
    futureWeeks: arr(raw.futureWeeks).map(w => ({
      week: num(w.week),
      current: false, past: false, pre: false, future: true, futureOfMonth: true,
      mission: w.mission || null,
      fixedEvent: w.fixedEvent || null,
      fixed: !!(w.mission || w.fixedEvent),
      days: arr(w.days).map((d, i) => normalizeMonthCell(d, i + 1))
    }))
  };
}

function normalizeYearSchedule(raw, model) {
  if (raw && Array.isArray(raw.months) && raw.months.length) {
    return {
      year: num(raw.year) || model.year,
      currentWeek: num(raw.currentWeek) || model.week,
      missions: arr(raw.missions).map(m => ({
        id: m.id, name: m.name || '战线作战', grade: m.grade || 'C',
        week: num(m.week), intensity: num(m.intensity), terrain: m.terrain || '', done: !!m.done
      })),
      nextBattle: raw.nextBattle || null,
      months: raw.months.map(m => ({
        index: num(m.index), label: m.label || `训练月 ${num(m.index)}`,
        startWeek: num(m.startWeek), endWeek: num(m.endWeek), current: !!m.current,
        weeks: arr(m.weeks).map(w => ({
          week: num(w.week), current: !!w.current, past: !!w.past, pre: !!w.pre,
          mission: w.mission || null, fixedEvent: w.fixedEvent || null
        }))
      }))
    };
  }
  const months = [];
  const cur = clamp(num(model.week) || 1, 1, 52);
  for (let i = 1; i <= Math.ceil(52 / WEEKS_PER_MONTH); i++) {
    const startWeek = (i - 1) * WEEKS_PER_MONTH + 1;
    const weeks = [];
    for (let w = startWeek; w < startWeek + WEEKS_PER_MONTH && w <= 52; w++) {
      weeks.push({ week: w, current: w === cur, past: w < cur, mission: null, fixedEvent: null });
    }
    months.push({ index: i, label: `训练月 ${i}`, startWeek, endWeek: startWeek + WEEKS_PER_MONTH - 1, current: cur >= startWeek && cur < startWeek + WEEKS_PER_MONTH, weeks });
  }
  return { year: model.year, currentWeek: cur, missions: [], nextBattle: null, months };
}

export function boardModel(state) {
  const raw = apiSummary(state);
  if (!raw) return null;
  const legacy = isLegacySummary(raw);
  const days = clamp(num(raw.days) || (legacy ? arr(raw.tiles).length : 7) || 7, 1, DAYS_PER_WEEK);
  const day = clamp(num(raw.day) || 1, 1, days);
  const rawTiles = arr(raw.tiles);
  const model = {
    raw, legacy, days, day,
    year: num(raw.year), week: num(raw.week),
    date: raw.date || `${num(raw.year)} 年 W${pad2(raw.week)}`,
    remainingDays: raw.remainingDays != null ? num(raw.remainingDays) : Math.max(0, days - day),
    tiles: [],
    hand: [],
    deckCount: num(raw.deckCount != null ? raw.deckCount : (raw.deck && raw.deck.length)),
    handSize: num(raw.handSize || raw.maxCards || raw.handMax || (raw.spec && raw.spec.handSize) || (legacy ? raw.maxCards : 4)) || 4,
    efficiency: num(raw.efficiency) || 1,
    teamFocus: arr(raw.teamFocus).filter(k => STAT_LABEL[k]),
    focusCap: num(raw.teamFocusCap || (raw.spec && raw.spec.focusCap) || tryCall(() => Board.TEAM_FOCUS_MAX, 3)) || 3,
    history: arr(raw.history),
    finished: raw.finished != null ? !!raw.finished : (raw.canPlay === false),
    battleDue: !!raw.battleDue,
    canPlay: raw.canPlay != null ? !!raw.canPlay : !(raw.finished || raw.battleDue),
    spec: raw.spec || {},
    facilities: normalizeFacilities(raw),
    lastPlay: raw.lastPlay || null,
    pendingEvents: arr(raw.pendingEvents),
    startEvent: raw.startEvent || null,
    handCapSource: raw.handCapSource || '',
    efficiencyLabel: raw.efficiencyLabel || '',
    fixedType: raw.fixedType || null,
    battleMission: raw.battleMission || null,
    battleEnemy: raw.battleEnemy || null,
    cardHint: '',
    monthDay: num(raw.monthDay),
    monthDays: num(raw.monthDays) || DAYS_PER_MONTH
  };
  for (let d = 1; d <= days; d++) {
    const t = rawTiles.find(x => x && num(x.day) === d) || rawTiles[d - 1];
    model.tiles.push(normalizeTile(t, d, model));
  }
  const rawHand = Array.isArray(raw.hand) ? raw.hand : arr(raw.cards);
  model.hand = rawHand.map(normalizeCard);
  if (legacy) model.cardHint = '旧版训练卡（周结算型）→ 新版将改为「持续时间 = 推进天数」';
  model.month = normalizeMonth(raw.month, model);
  model.yearSchedule = normalizeYearSchedule(raw.yearSchedule, model);
  model.monthDay = model.month.dayOfMonth;
  model.monthDays = model.month.days;
  return model;
}

/* ============================================================
 * 渲染小部件
 * ========================================================== */
function qualityBadge(q, extra = '') {
  const m = qMeta(q);
  return `<span class="bd-q bd-q--${m.cls}${extra ? ' ' + extra : ''}" title="品质：${m.name}">${esc(m.label)}</span>`;
}
function dayPips(steps, max = 5) {
  return Array.from({ length: max }, (_, i) => `<i class="${i < steps ? 'is-on' : ''}"></i>`).join('');
}
function statLabelShort(k) { return (STAT_LABEL[k] || k).slice(0, 2); }
function focusChips(model) {
  return STAT_ORDER.map(k => {
    const on = model.teamFocus.includes(k);
    const full = !on && model.teamFocus.length >= model.focusCap;
    return `<button type="button" class="bd-fchip${on ? ' is-on' : ''}${full ? ' is-full' : ''}"
      data-bd-focus="${k}" title="队伍训练重点：${statName(k)}（1—${model.focusCap} 项，影响卡池与品质）"
      aria-pressed="${on ? 'true' : 'false'}"><b>${esc(k)}</b><span>${esc(statLabelShort(k))}</span></button>`;
  }).join('');
}

function statusText(model) {
  if (model.battleDue) {
    const name = model.battleMission && (model.battleMission.name || model.battleMission.id);
    return `DAY ${model.day} 固定战斗待出击${name ? `「${name}」` : ''}：本周日程已结束，先完成战斗。`;
  }
  if (model.finished) return `本周日程已结束（DAY ${model.day}/${model.days}），出下一张卡 / 等待周结算。`;
  if (model.legacy) return '旧版训练盘：点击手牌推进日程。';
  return `DAY ${model.day} / ${model.days} · 卡面数字 = 训练持续时间（推进 1—5 天）；落点格结算，中间格仅经过。`;
}

/* ---------- 顶部 ---------- */
function headHtml(model) {
  const eff = model.efficiency;
  const effTxt = eff > 1 ? `×${eff.toFixed(2)}` : '×1.00';
  const monthDay = model.monthDay;
  const pct = clamp(Math.round(model.month.progress * 100), 0, 100);
  const battle = model.battleDue
    ? `<button type="button" class="btn btn-sm btn-primary bd-hbtn bd-hbtn--battle" data-bd-battle="1">出击 ▶</button>`
    : '';
  // 正常推进只靠出卡（不依赖「推进一周」按钮）；仅在【手牌为空 / 本周已结束但未结算】等
  // 异常兜底状态才显示结算按钮，避免出现可跳过日程的捷径。
  const advanceFallback = (!model.battleDue && (model.finished || model.hand.length === 0))
    ? `<button type="button" class="btn btn-sm btn-ghost bd-hbtn" data-bd-advance="1" title="兜底：手牌为空或本周已结束但待结算时使用">结算本周</button>`
    : '';
  return `<header class="bd-head">
    <div class="bd-head-main">
      <span class="bd-kicker">栄冠 · 月間トレーニング</span>
      <h2 class="bd-title">训练盘</h2>
      <span class="bd-date">${esc(model.date)} · <b>${esc(model.month.label)}</b> · DAY <b>${model.day}</b>/${model.days}</span>
    </div>
    <div class="bd-head-stats">
      <span class="bd-stat bd-stat--month" title="训练月进度：4 周 × 7 天 = 28 天，满 28 天换月">
        <em>本月进度</em><b>${monthDay}</b><span class="bd-stat-unit">/${model.monthDays} 天</span>
        <span class="bd-mpbar" aria-hidden="true"><i style="width:${pct}%"></i></span>
      </span>
      <span class="bd-stat bd-stat--left"><em>本周剩余</em><b>${model.remainingDays}</b><span class="bd-stat-unit">天</span></span>
      <span class="bd-stat bd-stat--hand" title="${esc(model.handCapSource || '手牌上限由指挥设施决定')}"><em>手牌数</em><b>${model.hand.length}<span class="bd-stat-sub">/${model.handSize}</span></b></span>
      <span class="bd-stat bd-stat--eff${eff > 1 ? ' is-boost' : ''}" title="${esc(model.efficiencyLabel || '下一次训练卡的经验倍率')}"><em>训练效率</em><b>${effTxt}</b></span>
    </div>
    <div class="bd-head-actions">
      <button type="button" class="btn btn-sm bd-hbtn" data-bd-year="1" title="打开全年 13 个训练月赛程（悬浮窗）">📅 年度赛程</button>
      ${battle}${advanceFallback}
    </div>
  </header>
  <div class="bd-status${model.canPlay ? '' : ' is-locked'}">
    <span class="bd-status-dot" aria-hidden="true"></span>${esc(statusText(model))}
  </div>`;
}

/* ---------- 训练月 4 周 × 7 天月盘 ---------- */
function tileHtml(t, model, weekInfo) {
  const cls = [
    'bd-tile',
    `bd-tile--tone-${t.tone}`,
    `bd-tile--${qMeta(t.quality).cls}`,
    t.fixed ? 'is-fixed' : '',
    t.passed ? 'is-passed' : '',
    t.current ? 'is-current' : '',
    t.landing ? 'is-landing' : '',
    t.isStart ? 'is-start' : ''
  ].filter(Boolean).join(' ');
  const effLines = t.effectLines.slice(0, 4).map(l => `<span class="bd-tile-eff ${lineSignClass(l)}">${esc(l)}</span>`).join('');
  const pawn = t.current
    ? `<span class="bd-pawn" aria-label="当前位置 DAY ${t.day}" title="当前位置"><i>機</i><em>現在地</em></span>`
    : '';
  const lock = t.fixed ? `<span class="bd-tile-lock" title="固定大格：无法越过">🔒</span>` : '';
  const boost = t.isYellow && t.efficiencyBoost
    ? `<span class="bd-tile-boost" title="到达后：下一张训练卡经验效率提升">效率 ×${Number(t.efficiencyBoost).toFixed(2)}</span>`
    : '';
  const cardBadge = t.cardCount > 0 ? `<span class="bd-tile-cardbadge" title="到达后抽训练卡">抽卡 ×${t.cardCount}</span>` : '';
  const stamp = t.passed ? `<span class="bd-tile-stamp" aria-hidden="true">済</span>` : (t.landing ? `<span class="bd-tile-stamp bd-tile-stamp--land" aria-hidden="true">落格</span>` : '');
  const foot = t.current ? '现在位置'
    : (t.landing ? '本次落格'
      : (t.passed ? '已走过'
        : (t.fixed ? (t.isBattle ? `${t.grade || ''} 级作战` : '到达即触发') : '未到达')));
  return `<button type="button" class="${cls}" data-bd-day="${t.day}" data-bd-tiletype="${esc(t.type)}"
      role="gridcell" aria-label="DAY ${t.day} ${esc(t.typeName)} ${esc(t.title)}${t.fixed ? '（固定大格，不可越过）' : ''}${t.current ? '（当前位置）' : ''}">
    <span class="bd-tile-top">
      <span class="bd-tile-day">D<b>${t.day}</b></span>
      <span class="bd-tile-badges">${lock}${qualityBadge(t.quality)}</span>
    </span>
    <span class="bd-tile-icon" aria-hidden="true">${esc(t.icon)}</span>
    <b class="bd-tile-title">${esc(t.title)}</b>
    <span class="bd-tile-type">${esc(t.typeName)}</span>
    <span class="bd-tile-effects">${boost}${cardBadge}${effLines || '<span class="bd-tile-eff is-none">—</span>'}</span>
    ${stamp}${pawn}
    <span class="bd-tile-foot">${esc(foot)}</span>
  </button>`;
}

// 非当前周：紧凑日格（预测 / 已过 / 未进行）
function wdayHtml(cell, weekInfo) {
  const meta = tileMeta(cell.type);
  const pre = !!cell.pre || cell.type === 'pre';
  const cls = [
    'bd-wday',
    `bd-wday--tone-${meta.tone}`,
    cell.passed ? 'is-past' : '',
    pre ? 'is-pre' : '',
    cell.fixed ? 'is-fixed' : '',
    cell.isBattle ? 'is-battle' : '',
    cell.isFixedEvent ? 'is-event' : '',
    cell.isStart ? 'is-start' : ''
  ].filter(Boolean).join(' ');
  const ico = pre ? '—' : cell.isBattle ? '戰' : cell.isFixedEvent ? '式' : cell.passed ? '済' : cell.isStart ? '始' : '训';
  const title = pre ? '未进行' : cell.isBattle ? '固定战斗' : cell.isFixedEvent ? '固定事件' : cell.passed ? '已结束' : (cell.typeName || '训练日');
  const sub = (!pre && !cell.passed && cell.title && cell.title !== title) ? cell.title : '';
  return `<button type="button" class="${cls}" data-bd-wday="${weekInfo.week}:${cell.day}" role="gridcell"
      title="W${pad2(weekInfo.week)} DAY${cell.day} · ${esc(cell.typeName || '')}${cell.title ? ' · ' + esc(cell.title) : ''}${cell.desc ? ' · ' + esc(cell.desc) : ''}${cell.fixed ? '（固定大格）' : ''}">
    <span class="bd-wday-day">D${cell.day}</span>
    <span class="bd-wday-ico" aria-hidden="true">${ico}</span>
    <span class="bd-wday-t">${esc(title)}</span>
    ${sub ? `<span class="bd-wday-sub">${esc(sub)}</span>` : ''}
  </button>`;
}

function weekRowHtml(weekInfo, model) {
  const current = weekInfo.current;
  const pre = !!weekInfo.pre;
  const cls = ['bd-weekrow', current ? 'bd-weekrow--current' : 'bd-weekrow--other', weekInfo.past ? 'is-past' : '', pre ? 'is-pre' : '', weekInfo.future ? 'is-future' : ''].filter(Boolean).join(' ');
  const missionBadge = weekInfo.mission
    ? `<span class="bd-wl-mission bd-wl-mission--${esc(weekInfo.mission.grade || 'C')}" title="${esc(weekInfo.mission.name)}">${esc(weekInfo.mission.grade || 'C')} 级作战</span>`
    : '';
  const fixedBadge = !weekInfo.mission && weekInfo.fixedEvent
    ? `<span class="bd-wl-event" title="${esc(weekInfo.fixedEvent.name)}">固定事件 D${weekInfo.fixedEvent.day}</span>` : '';
  const label = `<div class="bd-weeklabel">
    <b>W${pad2(weekInfo.week)}</b>
    <em>${current ? '本周' : pre ? '未进行' : weekInfo.past ? '已过' : '预计'}</em>
    ${missionBadge}${fixedBadge}
  </div>`;
  const cells = weekInfo.days.map((c, i) => current
    ? tileHtml(c, model, weekInfo)
    : wdayHtml(c, weekInfo)).join('');
  return `<div class="${cls}" data-bd-week="${weekInfo.week}" role="row" aria-label="第 ${weekInfo.week} 周${current ? '（本周）' : ''}">
    ${label}${cells}
  </div>`;
}

function nextWeeksHtml(m) {
  const list = arr(m.futureWeeks);
  if (!list.length) return '';
  const rows = list.map(w => {
    const cells = arr(w.days).map(c => wdayHtml(c, w)).join('');
    return `<div class="bd-nextweek" data-bd-future-week="${w.week}">
      <div class="bd-nextweek-head"><b>W${pad2(w.week)}</b><em>下周</em>${w.mission ? `<span class="bd-wl-mission bd-wl-mission--${esc(w.mission.grade || 'C')}">${esc(w.mission.grade || 'C')} 级作战</span>` : ''}${w.fixedEvent ? `<span class="bd-wl-event">固定事件 D${w.fixedEvent.day}</span>` : ''}</div>
      <div class="bd-nextweek-days">${cells}</div>
    </div>`;
  }).join('');
  return `<div class="bd-nextweeks"><div class="bd-nextweeks-head">未来两周日程 <em>到达时生成真实盘；点击格子可预览</em></div>${rows}</div>`;
}

function monthHtml(model) {
  const m = model.month;
  const rows = m.weeksData.map(w => weekRowHtml(w, model)).join('');
  return `<section class="bd-month" aria-label="训练月日程（4 周 × 7 天）">
    <div class="bd-month-head">
      <div class="bd-month-title">
        <b>${esc(m.label)}</b>
        <span>${m.year} 年 · W${pad2(m.startWeek)}—W${pad2(m.endWeek)} · 4 周 × 7 天 = ${m.days} 天 · 第 ${m.weekOfMonth} 周</span>
      </div>
      <div class="bd-month-legend" aria-hidden="true">
        <span><i class="bd-dot bd-dot--cur"></i>今天/本周</span>
        <span><i class="bd-dot bd-dot--fixed"></i>固定大格</span>
        <span><i class="bd-dot bd-dot--past"></i>已过</span>
      </div>
    </div>
    <div class="bd-month-scroll" tabindex="0" aria-label="训练月日程，可横向滚动">
      <div class="bd-month-grid" role="grid" aria-rowcount="${m.weeks}">${rows}</div>
    </div>
    ${nextWeeksHtml(m)}
  </section>`;
}

/* ---------- 手牌 ---------- */
function cardHtml(c, model) {
  const q = qMeta(c.quality);
  const isZero = c.steps === 0;
  const previewed = PREVIEW.cardId === c.id;
  const dis = !model.canPlay || model.legacy;
  return `<button type="button" class="bd-card bd-card--${q.cls}${isZero ? ' is-special' : ''}${previewed ? ' is-preview' : ''}${dis ? ' is-disabled' : ''}${c.bailout ? ' is-bailout' : ''}"
      data-bd-card="${esc(c.id)}" ${dis ? 'aria-disabled="true"' : ''}
      aria-label="训练卡 ${esc(c.name)}，训练持续时间 ${c.steps} 天，品质 ${q.name}，来源 ${esc(c.source)}">
    <span class="bd-card-dur${isZero ? ' is-zero' : ''}">
      <em>训练持续时间</em>
      <span class="bd-card-durnum"><b>${c.steps}</b><i>天</i></span>
      <span class="bd-card-pips" aria-hidden="true">${dayPips(c.steps)}</span>
      ${isZero ? '<span class="bd-card-special">特殊 · 不移动</span>' : ''}
    </span>
    <span class="bd-card-body">
      <span class="bd-card-top">
        <span class="bd-card-src" title="来源">${sourceIcon(c.source)} ${esc(c.source)}</span>
        <span class="bd-card-qwrap">${qualityBadge(c.quality)}<span class="bd-card-qname">${esc(q.name)}</span></span>
      </span>
      <b class="bd-card-name">${esc(c.name)}</b>
      <span class="bd-card-content">${esc(c.content || c.desc || '—')}</span>
      ${c.focus.length ? `<span class="bd-card-focus">${c.focus.map(k => `<i>${esc(STAT_LABEL[k])}</i>`).join('')}</span>` : ''}
      <span class="bd-card-eff">${c.effectLines.slice(0, 4).map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">—</em>'}</span>
      <span class="bd-card-foot">
        <span class="bd-card-steps">${isZero ? '使用后不移动' : `棋子前进 <b>${c.steps}</b> 天`}</span>
        <span class="bd-card-click">${dis ? '不可用' : '点击执行 ▶'}</span>
      </span>
    </span>
  </button>`;
}

function handHtml(model) {
  const cards = model.hand.length
    ? model.hand.map(c => cardHtml(c, model)).join('')
    : `<div class="bd-hand-empty">手牌为空……出卡 / 触发事件后会自动补抽；若整手无功卡则自动补入保底训练卡。</div>`;
  return `<section class="bd-hand" aria-label="训练卡手牌">
    <div class="bd-hand-head">
      <span class="bd-sechead">训练卡手牌 <em>${model.hand.length}/${model.handSize}</em></span>
      <span class="bd-hand-rules">卡面大数字 = <b>训练持续时间（推进天数）</b> · 悬停预览 / 点击执行</span>
      <span class="bd-hand-deck">牌库 ${model.deckCount} · 本周已出 ${arr(model.history).length} 张</span>
    </div>
    <div class="bd-handlist" role="list" aria-label="训练卡手牌">${cards}</div>
  </section>`;
}

/* ---------- 右侧：预览 / 结算 / 记录 ---------- */
function previewIdleHtml(model) {
  if (model.battleDue) return `<div class="bd-pv-idle bd-pv-idle--danger">⚠ 固定战斗待出击：完成战斗后本周日程结算。</div>`;
  if (model.finished) return `<div class="bd-pv-idle">本周日程已结束，出下一张卡或等待周结算生成下一周。</div>`;
  const next = model.yearSchedule && model.yearSchedule.nextBattle;
  const battleLine = next
    ? `<span class="bd-pv-idle-row">下一场固定作战：<b>W${pad2(next.week)} · ${esc(next.grade || 'C')} 级</b>${next.name ? ' · ' + esc(next.name) : ''}${next.due ? '（本周）' : ''}</span>`
    : '<span class="bd-pv-idle-row">本年度固定作战日程已完结。</span>';
  return `<div class="bd-pv-idle">
    <b>选卡预览</b>
    <span>鼠标移到手牌上（或点一下卡片），这里会显示棋子走几天、经过哪些格、落点结算与预计收益。</span>
    <span class="bd-pv-idle-row">训练月 <b>${esc(model.month.label.replace('训练月 ', '') || '')}</b> · 本月第 <b>${model.monthDay}/${model.monthDays}</b> 天 · 本周 DAY <b>${model.day}/${model.days}</b></span>
    ${battleLine}
    <span class="bd-pv-idle-tip">卡面数字 = 推进天数（1—5 天）</span>
  </div>`;
}

function pathChips(preview, model) {
  if (!preview || !preview.moved) return '<span class="bd-pv-step bd-pv-step--none">不移动</span>';
  const chips = [`<span class="bd-pv-step bd-pv-step--start">起点 D${model.day}</span>`];
  for (const t of arr(preview.path)) {
    const meta = tileMeta(t.type);
    const q = t.quality && QUALITY[t.quality] ? t.quality : 'white';
    chips.push(`<span class="bd-pv-step bd-pv-step--${meta.tone}${t.fixed ? ' is-fixed' : ''}${preview.landing && num(preview.landing.day) === num(t.day) ? ' is-landing' : ''}">
      <i>D${num(t.day)}</i><b>${esc(t.title || meta.label)}</b>${qualityBadge(q)}
    </span>`);
  }
  return chips.join('<span class="bd-pv-arrow" aria-hidden="true">›</span>');
}

function previewCardHtml(model) {
  const data = PREVIEW.data;
  if (data && data.ok === false) {
    return `<div class="bd-pv-idle bd-pv-idle--danger">${esc(data.error || data.reason || '当前无法预览这张训练卡')}</div>`;
  }
  const card = PREVIEW.cardId ? model.hand.find(c => c.id === PREVIEW.cardId) : null;
  if (!data || !card) return previewIdleHtml(model);
  const eff = num(data.expMult || data.efficiency || model.efficiency) || 1;
  const landing = data.landing;
  const landingMeta = landing ? tileMeta(landing.type) : null;
  const landLines = landing ? dispStatLines(effectLinesOf(landing).slice(0, 3)) : [];
  const expLines = effectLinesOf(card).slice(0, 3);
  const battle = data.willTriggerBattle || (landing && (landing.type === 'battle' || (landing.fixed && String(landing.type).includes('battle'))));
  const endWeek = data.willEndWeek;
  const moved = data.moved != null ? num(data.moved) : card.steps;
  const totalLines = arr(card.totalLines).slice(0, 4);
  const daysText = moved > 0 ? `推进 <b>${moved}</b> 天` : (card.steps > 0 ? '剩余天数不足 · 不移动' : '特殊卡 · 不移动');
  return `<div class="bd-pv-card">
    <div class="bd-pv-head">
      <b class="bd-pv-name">「${esc(card.name)}」</b>
      <span class="bd-pv-days">${daysText}</span>
      <span class="bd-pv-eff${eff > 1 ? ' is-boost' : ''}">效率 ×${eff.toFixed(2)}</span>
    </div>
    <div class="bd-pv-path">${pathChips(data, model)}</div>
    <div class="bd-pv-grid">
      <div class="bd-pv-col">
        <span class="bd-pv-k">训练内容</span>
        <span class="bd-pv-v">${esc(card.content || '—')}</span>
        <span class="bd-pv-k">预计收益${moved > 1 ? `（${moved} 天累计）` : ''}</span>
        <span class="bd-pv-effects">${(totalLines.length && moved > 1 ? totalLines : expLines).map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">—</em>'}</span>
      </div>
      <div class="bd-pv-col bd-pv-col--land">
        <span class="bd-pv-k">落格结算</span>
        ${landing
      ? `<span class="bd-pv-v"><b>D${num(landing.day)} ${esc(landing.title || landingMeta.label)}</b>${landing.fixed ? ' · 固定大格' : ''}</span>
             <span class="bd-pv-effects">${landLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">无额外效果</em>'}</span>`
      : '<span class="bd-pv-v bd-pv-v--none">本卡不移动，不触发落格</span>'}
        ${battle ? '<span class="bd-pv-warn">⚠ 落点为固定战斗大格：到达后触发战斗确认</span>' : ''}
        ${endWeek && !battle ? `<span class="bd-pv-warn">⚠ 到达 D${model.days} 后本周结算并生成下一周</span>` : ''}
      </div>
    </div>
    <div class="bd-pv-foot">
      <span>${sourceIcon(card.source)} ${esc(card.source)} · ${qualityBadge(card.quality)}</span>
      <button type="button" class="btn btn-sm btn-primary bd-pv-play" data-bd-play="${esc(card.id)}">执行训练 ▶</button>
    </div>
  </div>`;
}

function tilePreviewHtml(model, day) {
  const t = model.tiles[day - 1];
  if (!t) return previewIdleHtml(model);
  const meta = tileMeta(t.type);
  return `<div class="bd-pv-card bd-pv-card--tile">
    <div class="bd-pv-head">
      <b class="bd-pv-name">DAY${t.day} · ${esc(t.title)}</b>
      ${qualityBadge(t.quality)}
      ${t.fixed ? '<span class="bd-pv-warn">🔒 固定大格 · 不可越过</span>' : ''}
    </div>
    <p class="bd-pv-desc">${esc(t.desc || meta.hint || '')}</p>
    <div class="bd-pv-effects">${t.effectLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">无额外效果</em>'}</div>
    <div class="bd-pv-foot"><span>${t.passed ? '已走过' : (t.current ? '当前位置' : '未到达')} · 棋子只结算落点格</span>
      <button type="button" class="btn btn-sm bd-pv-play" data-bd-close-preview="1">返回选卡</button></div>
  </div>`;
}

function wdayPreviewHtml(model, week, day) {
  const w = arr(model.month.weeksData).concat(arr(model.month.futureWeeks)).find(x => num(x.week) === num(week));
  const cell = w && arr(w.days).find(c => num(c.day) === num(day));
  if (!cell) return previewIdleHtml(model);
  const kind = cell.pre || cell.type === 'pre' ? '未进行（战役开始前）'
    : cell.isBattle ? '固定战斗大格'
      : cell.isFixedEvent ? '固定事件大格'
        : cell.passed ? '已结束日程' : '预计训练日';
  return `<div class="bd-pv-card bd-pv-card--tile">
    <div class="bd-pv-head">
      <b class="bd-pv-name">W${pad2(week)} · DAY${cell.day}</b>
      ${qualityBadge(cell.quality)}
      ${cell.fixed ? '<span class="bd-pv-warn">🔒 固定大格</span>' : ''}
    </div>
    <p class="bd-pv-desc">${esc(kind)}：${esc(cell.typeName || '')}${cell.title ? ` · ${esc(cell.title)}` : ''}${cell.mission ? ` · ${esc(cell.mission.name)}（${esc(cell.mission.grade)} 级）` : ''}</p>
    ${w && w.fixedEvent ? `<p class="bd-pv-desc">预测固定事件：${esc(w.fixedEvent.name)}（D${w.fixedEvent.day}）</p>` : ''}
    ${cell.effectLines.length ? `<div class="bd-pv-effects">${cell.effectLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('')}</div>` : '<div class="bd-pv-effects"><em class="is-none">到达该周时自动生成具体日程与结算</em></div>'}
    <div class="bd-pv-foot"><span>${w && w.current ? '本周真实日程' : '未来周为预测，到达时生成'}</span>
      <button type="button" class="btn btn-sm bd-pv-play" data-bd-close-preview="1">返回选卡</button></div>
  </div>`;
}

function previewHtml(model) {
  if (PREVIEW.cardId) return previewCardHtml(model);
  if (PREVIEW.tileDay) return tilePreviewHtml(model, PREVIEW.tileDay);
  if (PREVIEW.wday) return wdayPreviewHtml(model, PREVIEW.wday.week, PREVIEW.wday.day);
  return previewIdleHtml(model);
}

function fixedPanelHtml(model) {
  const fixed = model.tiles.filter(t => t.fixed);
  const rows = fixed.map(t => `<li class="bd-fixedrow${t.current ? ' is-current' : ''}">
    <span class="bd-fixedrow-day">D${t.day}</span>
    <span class="bd-fixedrow-ico">${esc(t.icon)}</span>
    <span class="bd-fixedrow-main"><b>${esc(t.title)}</b><em>${esc(t.typeName)} · 不可越过</em></span>
    <span class="bd-fixedrow-state">${t.passed ? '已过' : (t.current ? '到达' : '未到')}</span>
  </li>`).join('');
  let alert = '';
  if (model.battleDue) {
    const mission = model.battleMission || (LAST_PLAY && LAST_PLAY.mission) || null;
    const mName = mission && (mission.name || mission.id);
    alert = `<div class="bd-alert bd-alert--danger">
      <b>固定战斗待出击${mName ? `：${esc(mName)}` : ''}</b>
      <span>D${model.day} 固定大格触发战斗；完成战斗后本周结算并进入下一周。</span>
      <button type="button" class="btn btn-sm btn-primary bd-alert-btn" data-bd-battle="1">出击 ▶</button>
    </div>`;
  } else if (model.finished) {
    alert = `<div class="bd-alert bd-alert--done">
      <b>本周日程结束</b>
      <span>本周训练已结算，等待周结算/战斗。</span>
      <button type="button" class="btn btn-sm bd-alert-btn" data-bd-advance="1">结算本周 ▶</button>
    </div>`;
  }
  return `<section class="bd-panel">
    <div class="bd-sechead">本周固定日程 <em>${fixed.length ? fixed.length + ' 个大格' : '无固定大格'}</em></div>
    ${alert}
    ${fixed.length ? `<ul class="bd-fixedlist">${rows}</ul>` : '<p class="bd-muted">本周无固定战斗 / 剧情大格：D7 结束后进入周结算。</p>'}
  </section>`;
}

function lastPlayPanelHtml(model) {
  const lp = LAST_PLAY;
  if (!lp) {
    const hist = model.history.length ? model.history[0] : null;
    if (!hist) return `<section class="bd-panel"><div class="bd-sechead">落格 / 结算</div><p class="bd-muted">本周还没有出卡。选一张训练卡，棋子会沿日程前进并在落点结算。</p></section>`;
  }
  if (!lp) return '';
  const landing = lp.landing;
  const events = arr(lp.events);
  const weekLines = messageLines(lp.weekResult);
  const gainLines = lp.dayGains ? dispStatLines(describeEffectsLocal(lp.dayGains).slice(0, 4)) : [];
  return `<section class="bd-panel bd-panel--result">
    <div class="bd-sechead">上次落格结算 <em>W${pad2(lp.week)} · D${lp.landing && lp.landing.day ? lp.landing.day : '—'}</em></div>
    <div class="bd-result">
      <div class="bd-result-head">
        <b>「${esc(lp.cardName)}」</b>
        <span class="bd-result-moved">推进 <b>${lp.moved}</b> 天</span>
      </div>
      ${landing ? `<div class="bd-result-land">
        <span class="bd-result-day">D${num(landing.day)}</span>
        <span class="bd-result-title">${esc(landing.title || tileMeta(landing.type).label)}</span>
        <ul class="bd-result-eff">${dispStatLines(effectLinesOf(landing).slice(0, 4)).map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('') || '<li class="is-none">无额外效果</li>'}</ul>
      </div>` : '<div class="bd-result-land is-none">本卡不移动，未触发落格。</div>'}
      ${events.length ? `<ul class="bd-result-events">${events.slice(0, 3).map(e => `<li><b>${esc(e.title || tileMeta(e.type).label)}</b><span>${esc(e.text || '')}</span></li>`).join('')}</ul>` : ''}
      ${gainLines.length ? `<div class="bd-result-gains"><b>本次收益（${lp.moved} 天累计）</b><ul>${gainLines.map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('')}</ul></div>` : ''}
      ${weekLines.length ? `<div class="bd-result-week"><b>周结算</b><ul>${weekLines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}
    </div>
  </section>`;
}

function historyPanelHtml(model) {
  const list = arr(model.history).slice(0, 6);
  if (!list.length) return '';
  const rows = list.map(h => {
    const title = h.cardName || h.title || h.tileTitle || '—';
    const moved = h.moved != null ? h.moved : h.steps;
    const land = h.landingTitle || h.landingType || '';
    return `<li class="bd-histrow">
      <span class="bd-histrow-day">D${num(h.day) || '—'}</span>
      <b class="bd-histrow-name">${esc(title)}</b>
      <span class="bd-histrow-moved">${moved != null ? `推进 ${moved} 天` : ''}</span>
      <span class="bd-histrow-land">${land ? '落格 ' + esc(tileMeta(h.landingType).label) : ''}</span>
    </li>`;
  }).join('');
  return `<section class="bd-panel">
    <div class="bd-sechead">本周选卡记录 <em>${list.length}</em></div>
    <ul class="bd-histlist">${rows}</ul>
  </section>`;
}

function startEventPanelHtml(model) {
  const ev = model.startEvent;
  if (!ev) return '';
  const lines = dispStatLines(arr(ev.effectLines).map(String));
  return `<section class="bd-panel bd-panel--start">
    <div class="bd-sechead">周初事件 <em>D1 已结算</em></div>
    <b class="bd-panel-title-inline">${esc(ev.title || '周初事件')}</b>
    ${ev.desc ? `<p class="bd-pv-desc">${esc(ev.desc)}</p>` : ''}
    <ul class="bd-result-eff">${lines.map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('') || '<li class="is-none">无额外效果</li>'}</ul>
  </section>`;
}

function pendingEventsPanelHtml(model) {
  const list = arr(model.pendingEvents);
  if (!list.length) return '';
  return `<section class="bd-panel bd-panel--events">
    <div class="bd-sechead">本周落格事件 <em>${list.length} 件</em></div>
    <ul class="bd-result-events">${list.slice(0, 4).map(e => `<li>
      <b>${esc(e.title || e.cardName || tileMeta(e.type).label)}</b>
      <span>${esc(e.text || e.desc || '')}</span>
    </li>`).join('')}</ul>
  </section>`;
}

function focusPanelHtml(model) {
  return `<section class="bd-panel bd-panel--focus">
    <div class="bd-sechead">队伍训练重点 <em>1—${model.focusCap} 项</em></div>
    <div class="bd-focus-chips">${focusChips(model)}</div>
    <p class="bd-muted">当前：<b>${model.teamFocus.map(statName).join(' / ') || '未设置'}</b> · 影响卡池权重与品质</p>
  </section>`;
}

function sideHtml(model) {
  return `<aside class="bd-side${PREVIEW.cardId || PREVIEW.tileDay || PREVIEW.wday ? ' is-active' : ''}" aria-label="预览与结算">
    <div class="bd-pv" data-bd-preview aria-live="polite">${previewHtml(model)}</div>
    <button type="button" class="bd-side-close" data-bd-close-preview="1" aria-label="关闭预览">✕</button>
    <div class="bd-side-scroll">
      ${fixedPanelHtml(model)}
      ${lastPlayPanelHtml(model)}
      ${startEventPanelHtml(model)}
      ${pendingEventsPanelHtml(model)}
      ${historyPanelHtml(model)}
      ${focusPanelHtml(model)}
    </div>
  </aside>`;
}

function messageLines(v, depth = 0) {
  if (v == null || depth > 3) return [];
  if (typeof v === 'string') return v ? [v] : [];
  if (typeof v === 'number' || typeof v === 'boolean') return [String(v)];
  if (Array.isArray(v)) return v.flatMap(x => messageLines(x, depth + 1)).slice(0, 6);
  if (typeof v === 'object') {
    const out = [];
    if (v.messages) out.push(...messageLines(v.messages, depth + 1));
    if (v.summary) out.push(...messageLines(v.summary, depth + 1));
    if (v.text) out.push(String(v.text));
    if (v.title) out.push(String(v.title));
    if (v.events) out.push(...messageLines(v.events, depth + 1));
    if (v.gains && typeof v.gains === 'object' && !Array.isArray(v.gains)) {
      for (const [k, n] of Object.entries(v.gains)) if (num(n)) out.push(`${k} +${round3(n)}`);
    }
    if (!out.length) {
      for (const k of ['year', 'week', 'day', 'exp', 'battleDue']) if (v[k] != null && typeof v[k] !== 'object') out.push(`${k}: ${v[k]}`);
    }
    return [...new Set(out)].slice(0, 6);
  }
  return [];
}

/* ---------- 年度赛程悬浮窗 ---------- */
function yearModalContentHtml(model) {
  const ys = model.yearSchedule;
  if (!ys) return '<p class="bd-muted">年度赛程不可用。</p>';
  const monthCards = ys.months.map(m => {
    const weeks = m.weeks.map(w => {
      const cls = ['bd-ys-week', w.current ? 'is-current' : '', w.past ? 'is-past' : '', w.pre ? 'is-pre' : '', w.mission ? 'is-battle' : '', w.fixedEvent ? 'is-event' : ''].filter(Boolean).join(' ');
      const tag = w.pre ? '未进行' : w.mission ? `${esc(w.mission.grade || 'C')}级作战` : w.fixedEvent ? `固定事件D${w.fixedEvent.day}` : '训练周';
      return `<div class="${cls}" title="W${pad2(w.week)} · ${tag}${w.mission ? ' · ' + esc(w.mission.name) : ''}${w.fixedEvent ? ' · ' + esc(w.fixedEvent.name) : ''}">
        <b>W${pad2(w.week)}</b><em>${tag}</em>${w.current ? '<i class="bd-ys-now">本周</i>' : ''}
      </div>`;
    }).join('');
    return `<div class="bd-ys-month${m.current ? ' is-current' : ''}">
      <div class="bd-ys-mhead"><b>${esc(m.label)}</b><span>W${pad2(m.startWeek)}—W${pad2(m.endWeek)}</span>${m.current ? '<em>本月</em>' : ''}</div>
      <div class="bd-ys-weeks">${weeks}</div>
    </div>`;
  }).join('');
  const missionRows = ys.missions.length
    ? ys.missions.map(m => `<li class="${m.done ? 'is-done' : ''}${m.week === ys.currentWeek ? ' is-current' : ''}">
        <span class="bd-ys-mweek">W${pad2(m.week)}</span>
        <b class="bd-ys-mgrade">${esc(m.grade || 'C')}</b>
        <span class="bd-ys-mname">${esc(m.name)}</span>
        <span class="bd-ys-mterrain">${esc(m.terrain || '')}</span>
        <span class="bd-ys-mstate">${m.done ? '已结束' : m.week === ys.currentWeek ? '本周' : '待命'}</span>
      </li>`).join('')
    : '<li class="bd-muted">本年度暂无固定作战日程。</li>';
  const next = ys.nextBattle;
  const nextHtml = next
    ? `<div class="bd-ys-next"><b>下一场固定作战</b><span>${next.year} 年 W${pad2(next.week)} · ${esc(next.grade || 'C')} 级 · ${esc(next.name || '战线作战')}</span>${next.due ? '<em>本周出战</em>' : ''}</div>`
    : '<div class="bd-ys-next"><b>下一场固定作战</b><span>本年度作战日程已完结</span></div>';
  return `<div class="bd-modal-head">
      <div><b>年度赛程</b><span>${ys.year} 年 · 52 周 = 13 个训练月（每月 4 周 × 7 天 = 28 天）· 当前 W${pad2(ys.currentWeek)}</span></div>
      <button type="button" class="btn btn-sm bd-modal-close" data-bd-year-close="1" aria-label="关闭">✕ 关闭</button>
    </div>
    <div class="bd-modal-body">
      ${nextHtml}
      <div class="bd-ys-grid">${monthCards}</div>
      <div class="bd-ys-missions">
        <div class="bd-sechead">年度作战日程 <em>${ys.missions.length} 场</em></div>
        <ul class="bd-ys-mlist">${missionRows}</ul>
      </div>
      <p class="bd-muted bd-ys-note">远月/全年赛程在悬浮窗查看：月盘只展示当前训练月；固定大格（战斗/剧情）不可越过。预测事件由种子确定性生成，到达该周时生成真实日程。</p>
    </div>`;
}

function yearModalHtml() {
  return `<div class="bd-modal" data-bd-year-modal hidden>
    <div class="bd-modal-mask" data-bd-year-close="1"></div>
    <div class="bd-modal-panel" role="dialog" aria-modal="true" aria-label="年度赛程">${''}</div>
  </div>`;
}

/* ============================================================
 * 主渲染
 * ========================================================== */
export function renderBoard(state, actions = {}) {
  const model = boardModel(state);
  if (!model) return '<div class="bd-board bd-board--empty">训练盘尚未生成（boardSummary 不可用）。</div>';
  // boardSummary.lastPlay：刷新页面后也能看到上一次落格结算
  if (!LAST_PLAY && model.lastPlay) {
    const lp = model.lastPlay;
    LAST_PLAY = {
      year: num(lp.year != null ? lp.year : model.year),
      week: num(lp.week != null ? lp.week : model.week),
      cardId: lp.cardId || null, cardName: lp.cardName || '训练卡', steps: num(lp.steps),
      moved: num(lp.moved != null ? lp.moved : lp.days),
      landing: lp.landing || null, events: arr(lp.events),
      efficiency: num(lp.efficiency) || model.efficiency,
      appliedMult: num(lp.expMult) || 1,
      weekEnded: !!lp.weekEnded, battleDue: !!lp.battleDue,
      weekResult: lp.weekResult || null, mission: lp.mission || null,
      enemy: lp.enemy || null, dayGains: lp.dayGains || null, at: 0
    };
  }
  // 预览目标若已失效（卡被打出 / 点别的格子），清空
  if (PREVIEW.cardId && !model.hand.some(c => c.id === PREVIEW.cardId)) PREVIEW = emptyPreview();
  if (PREVIEW.tileDay && !model.tiles[PREVIEW.tileDay - 1]) PREVIEW = emptyPreview();
  const battleBtn = actions && actions.startBattle ? ' data-bd-has-battle="1"' : '';
  return `<section class="bd-board" data-bd-board${battleBtn}>
    ${headHtml(model)}
    <div class="bd-main">
      <div class="bd-stage">
        ${monthHtml(model)}
        ${handHtml(model)}
      </div>
      ${sideHtml(model)}
    </div>
    ${yearModalHtml()}
  </section>`;
}

/* ============================================================
 * 事件绑定
 * ========================================================== */
const BOUND = new WeakSet();

function rerenderFor(root, state, actions) {
  if (actions && isFn(actions.rerender)) { actions.rerender(); return; }
  root.innerHTML = renderBoard(state, actions);
}
function toastFor(actions, text, type) {
  try { if (actions && isFn(actions.toast)) actions.toast(text, type || 'info'); } catch (err) { /* ignore */ }
}

export function bindBoard(root, state, actions = {}) {
  if (!root || typeof root.addEventListener !== 'function') return () => {};
  if (BOUND.has(root)) return () => {};
  BOUND.add(root);

  let lastPointerType = 'mouse';
  let hoverTimer = 0;
  let hoverPending = null;
  const touchMode = () => lastPointerType === 'touch';

  /* ---------- 预览绘制：只改右侧预览区 + 类名，不重建手牌 / 不整体重渲染 ---------- */
  const paintPreview = () => {
    const zone = root.querySelector('[data-bd-preview]');
    if (!zone) return;
    let model = null;
    try { model = boardModel(state); } catch (err) { model = null; }
    if (!model) return;
    zone.innerHTML = previewHtml(model);
    const active = !!(PREVIEW.cardId || PREVIEW.tileDay || PREVIEW.wday);
    const side = root.querySelector('.bd-side');
    if (side) side.classList.toggle('is-active', active);
    // 卡面预览态（只切 class，不改尺寸 → 不会引发 hover 抖动）
    root.querySelectorAll('[data-bd-card]').forEach(el => {
      el.classList.toggle('is-preview', !!PREVIEW.cardId && el.getAttribute('data-bd-card') === PREVIEW.cardId);
    });
    // 路径高亮（outline/box-shadow，不参与布局）
    root.querySelectorAll('[data-bd-day]').forEach(el => el.classList.remove('is-path', 'is-path-land'));
    const data = PREVIEW.cardId ? PREVIEW.data : null;
    if (data && arr(data.path).length) {
      for (const t of data.path) {
        const el = root.querySelector(`[data-bd-day="${num(t.day)}"]`);
        if (el) el.classList.add('is-path');
      }
      if (data.landing) {
        const el = root.querySelector(`[data-bd-day="${num(data.landing.day)}"]`);
        if (el) { el.classList.remove('is-path'); el.classList.add('is-path-land'); }
      }
    }
  };

  const showCardPreview = (id, opts = {}) => {
    if (!id) return;
    if (PREVIEW.cardId === id && !PREVIEW.tileDay && !PREVIEW.wday && (!opts.force)) return;
    const data = apiPreview(state, id);
    PREVIEW = { cardId: id, tileDay: null, wday: null, data: data || null, pinned: !!opts.pin, at: Date.now() };
    paintPreview();
  };
  const showTilePreview = day => {
    const d = clamp(Math.round(num(day)), 1, DAYS_PER_WEEK);
    PREVIEW = { cardId: null, tileDay: d, wday: null, data: null, pinned: true, at: Date.now() };
    paintPreview();
  };
  const showWdayPreview = (week, day) => {
    PREVIEW = { cardId: null, tileDay: null, wday: { week: num(week), day: num(day) }, data: null, pinned: true, at: Date.now() };
    paintPreview();
  };
  const clearPreview = () => {
    if (!PREVIEW.cardId && !PREVIEW.tileDay && !PREVIEW.wday) return;
    PREVIEW = emptyPreview();
    paintPreview();
  };
  const scheduleHover = id => {
    if (!id) return;
    if (PREVIEW.cardId === id) return;
    if (hoverPending === id && hoverTimer) return;
    hoverPending = id;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      hoverTimer = 0;
      if (hoverPending !== id) return;
      hoverPending = null;
      if (!root.isConnected) return;
      showCardPreview(id);
    }, 60);
  };
  const cancelHover = () => { clearTimeout(hoverTimer); hoverTimer = 0; hoverPending = null; };

  /* ---------- 年度赛程悬浮窗 ---------- */
  const openYear = () => {
    const modal = root.querySelector('[data-bd-year-modal]');
    if (!modal) return;
    let model = null;
    try { model = boardModel(state); } catch (err) { model = null; }
    if (!model) return;
    const panel = modal.querySelector('.bd-modal-panel');
    if (panel) panel.innerHTML = yearModalContentHtml(model);
    modal.hidden = false;
    modal.classList.add('is-open');
    root.dataset.yearOpen = '1';
    const closeBtn = modal.querySelector('.bd-modal-close');
    if (closeBtn && closeBtn.focus) closeBtn.focus({ preventScroll: true });
  };
  const closeYear = () => {
    const modal = root.querySelector('[data-bd-year-modal]');
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.hidden = true;
    delete root.dataset.yearOpen;
  };

  /* ---------- 出卡 ---------- */
  const play = cardId => {
    if (root.dataset.animating === '1') return;
    const model = boardModel(state);
    if (!model) { toastFor(actions, '训练盘未生成', 'warn'); return; }
    const card = model.hand.find(c => c.id === cardId);
    if (!card) { toastFor(actions, '手牌中没有这张训练卡', 'warn'); return; }
    if (!model.canPlay) {
      toastFor(actions, model.battleDue ? '固定战斗待出击，无法继续训练' : '本周日程已结束，请出下一张卡或等待周结算', 'warn');
      return;
    }
    if (model.legacy) {
      toastFor(actions, '旧版训练盘：请点击手牌推进（新版手牌逻辑升级中）', 'info');
      return;
    }
    emitCardCast(root, cardId);
    const before = { day: model.day, year: model.year, week: model.week };
    const result = apiPlay(state, cardId);
    if (!result || result.ok === false) {
      const msg = (result && (result.error || result.reason)) || '执行训练失败';
      toastFor(actions, msg, 'warn');
      rerenderFor(root, state, actions);
      return;
    }
    const moved = clamp(num(result.moved != null ? result.moved : result.days), 0, model.days);
    const path = arr(result.path).length
      ? arr(result.path)
      : (() => { const out = []; for (let d = before.day + 1; d <= before.day + moved; d++) { const t = model.tiles[d - 1] || {}; out.push({ ...t, day: d }); } return out; })();
    const landing = result.landing || (moved > 0 ? path[path.length - 1] : null);
    const weekResult = result.weekResult || null;
    LAST_PLAY = {
      year: before.year, week: before.week,
      cardId, cardName: card.name, steps: card.steps,
      moved, landing, events: arr(result.events),
      efficiency: num(result.efficiency) || model.efficiency,
      appliedMult: num(result.expMult) || 1,
      weekEnded: !!result.weekEnded, battleDue: !!result.battleDue,
      weekResult, mission: result.mission || null, enemy: result.enemy || null,
      dayGains: result.dayGains || null,
      at: Date.now()
    };
    PREVIEW = emptyPreview();
    animatePlay(root, model, path, landing, moved, done => {
      if (root.isConnected) {
        root.dataset.animating = '';
        root.classList.remove('is-animating');
      }
      const landingTitle = landing ? (landing.title || tileMeta(landing.type).label) : '不移动';
      const effLine = LAST_PLAY.efficiency > 1 ? ` · 下一张训练卡效率 ×${num(LAST_PLAY.efficiency).toFixed(2)}` : '';
      if (moved > 0) toastFor(actions, `训练「${card.name}」推进 ${moved} 天，落格 D${num(landing.day)}「${landingTitle}」${effLine}`, 'success');
      else toastFor(actions, `使用「${card.name}」：${(effectLinesOf(card)[0] || '效果已结算')}`, 'success');
      if (result.weekEnded) toastFor(actions, LAST_PLAY.battleDue ? '固定战斗大格到达：本周日程结束，等待出击。' : '7 天日程结束 → 本周结算完成，已生成下一周日程板', 'info');
      if (actions && isFn(actions.handleBoardPlayResult)) {
        try { actions.handleBoardPlayResult(result, { card, board: boardModel(state) }); } catch (err) { console.warn('[board-ui] handleBoardPlayResult', err); }
      }
      rerenderFor(root, state, actions);
      if (LAST_PLAY.battleDue && actions && isFn(actions.startBattle)) {
        toastFor(actions, '固定战斗待出击：点右上「出击」进入战斗', 'battle');
      }
    });
  };

  const advanceWeek = () => {
    if (actions && isFn(actions.advanceWeek)) { actions.advanceWeek(); return; }
    toastFor(actions, '推进接口未就绪', 'warn');
  };

  const toggleFocus = stat => {
    const model = boardModel(state);
    if (!model) return;
    const current = model.teamFocus.slice();
    let next;
    if (current.includes(stat)) {
      if (current.length <= 1) { toastFor(actions, '训练重点至少保留 1 项', 'warn'); return; }
      next = current.filter(k => k !== stat);
    } else {
      if (current.length >= model.focusCap) { toastFor(actions, `训练重点最多 ${model.focusCap} 项`, 'warn'); return; }
      next = [...current, stat];
    }
    if (actions && isFn(actions.setBoardTeamFocus)) { actions.setBoardTeamFocus(next); return; }
    if (isFn(Board.setTeamFocus)) {
      const r = tryCall(() => Board.setTeamFocus(state, next), null);
      if (r && r.ok === false) { toastFor(actions, r.reason || '设置失败', 'warn'); return; }
      toastFor(actions, `队伍训练重点：${next.map(statName).join(' / ')}`, 'info');
      rerenderFor(root, state, actions);
    }
  };

  /* ---------- 事件 ---------- */
  const onPointerDown = ev => { lastPointerType = (ev && ev.pointerType) || 'mouse'; };

  const onPointerOver = ev => {
    if ((ev && ev.pointerType) === 'touch') return;
    const target = ev.target && ev.target.closest ? ev.target : null;
    if (!target) return;
    const cardEl = target.closest('[data-bd-card]');
    if (cardEl) { scheduleHover(cardEl.getAttribute('data-bd-card')); return; }
  };
  const onPointerOut = ev => {
    if ((ev && ev.pointerType) === 'touch') return;
    const target = ev.target && ev.target.closest ? ev.target : null;
    if (!target) return;
    const cardEl = target.closest('[data-bd-card]');
    if (!cardEl) return;
    const to = ev.relatedTarget;
    if (to && cardEl.contains && cardEl.contains(to)) return;
    const nextCard = to && to.closest ? to.closest('[data-bd-card]') : null;
    if (nextCard) return; // 交给下一张卡的 pointerover
    cancelHover();
    // 悬停预览离开卡片即清空；点击固定的预览保留
    if (PREVIEW.cardId && !PREVIEW.pinned) clearPreview();
  };

  const onClick = ev => {
    const target = ev.target && ev.target.closest ? ev.target : null;
    if (!target || !root.contains(target)) return;
    // 年度悬浮窗关闭
    if (target.closest('[data-bd-year-close]')) { ev.preventDefault(); closeYear(); return; }
    const playBtn = target.closest('[data-bd-play]');
    if (playBtn) { ev.preventDefault(); closeYear(); play(playBtn.getAttribute('data-bd-play')); return; }
    const cardEl = target.closest('[data-bd-card]');
    if (cardEl) {
      ev.preventDefault();
      const id = cardEl.getAttribute('data-bd-card');
      if (!id) return;
      const model = boardModel(state);
      if (!model || model.legacy || !model.canPlay) { play(id); return; }
      if (touchMode()) {
        if (PREVIEW.cardId !== id) { showCardPreview(id, { pin: true, force: true }); toastFor(actions, '已预览：再点一次执行这张训练卡', 'info'); return; }
        play(id); return;
      }
      play(id);
      return;
    }
    const focusEl = target.closest('[data-bd-focus]');
    if (focusEl) {
      ev.preventDefault();
      if (focusEl.classList.contains('is-off')) return;
      toggleFocus(focusEl.getAttribute('data-bd-focus'));
      return;
    }
    const closeBtn = target.closest('[data-bd-close-preview]');
    if (closeBtn) { ev.preventDefault(); clearPreview(); return; }
    const wdayEl = target.closest('[data-bd-wday]');
    if (wdayEl) {
      ev.preventDefault();
      const parts = String(wdayEl.getAttribute('data-bd-wday') || '').split(':');
      if (parts.length === 2) showWdayPreview(num(parts[0]), num(parts[1]));
      return;
    }
    const tileEl = target.closest('[data-bd-day]');
    if (tileEl) { ev.preventDefault(); showTilePreview(num(tileEl.getAttribute('data-bd-day'))); return; }
    const yearBtn = target.closest('[data-bd-year]');
    if (yearBtn) { ev.preventDefault(); openYear(); return; }
    const closeYearBtn = target.closest('[data-bd-year-modal]');
    if (closeYearBtn && !target.closest('.bd-modal-panel')) { ev.preventDefault(); closeYear(); return; }
    const advanceBtn = target.closest('[data-bd-advance]');
    if (advanceBtn) { ev.preventDefault(); advanceWeek(); return; }
    const battleBtn = target.closest('[data-bd-battle]');
    if (battleBtn) {
      ev.preventDefault();
      if (actions && isFn(actions.startBattle)) {
        const m = boardModel(state);
        const enemy = (m && m.battleEnemy) || (LAST_PLAY && LAST_PLAY.enemy) || null;
        const mission = (m && m.battleMission) || (LAST_PLAY && LAST_PLAY.mission) || null;
        actions.startBattle(enemy || mission || {});
      } else toastFor(actions, '战斗接口未就绪', 'warn');
    }
  };

  const onKeyDown = ev => {
    if (ev.key === 'Escape') {
      const modal = root.querySelector('[data-bd-year-modal]');
      if (modal && !modal.hidden) { ev.preventDefault(); closeYear(); return; }
      if (PREVIEW.cardId || PREVIEW.tileDay || PREVIEW.wday) { ev.preventDefault(); clearPreview(); return; }
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    if (root.dataset.animating === '1') return;
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (cardEl) { ev.preventDefault(); play(cardEl.getAttribute('data-bd-card')); }
  };
  const onFocusIn = ev => {
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (!cardEl) return;
    const id = cardEl.getAttribute('data-bd-card');
    if (id && id !== PREVIEW.cardId) showCardPreview(id);
  };

  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerout', onPointerOut);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('focusin', onFocusIn);

  return () => {
    cancelHover();
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('pointerover', onPointerOver);
    root.removeEventListener('pointerout', onPointerOut);
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('focusin', onFocusIn);
  };
}

/* ============================================================
 * 动效：棋子逐日前进 + 落格提示（只操作 class / 追加小节点）
 * ========================================================== */
function tileElOf(root, day) { return root.querySelector(`[data-bd-day="${num(day)}"]`); }
function reduceMotion() {
  try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) { return false; }
}
function emitCardCast(root, cardId) {
  const el = root.querySelector(`[data-bd-card="${cardId}"]`);
  if (!el) return;
  el.classList.add('is-casting');
  setTimeout(() => el.classList.remove('is-casting'), 320);
}
function landPopHtml(landing, moved) {
  const meta = tileMeta(landing.type);
  const lines = dispStatLines(effectLinesOf(landing).slice(0, 2));
  return `<span class="bd-landpop" role="status">
    <em>落格 · 前进 ${moved} 天</em>
    <b>D${num(landing.day)} ${esc(landing.title || meta.label)}</b>
    <span>${esc((lines[0] || meta.hint || ''))}</span>
  </span>`;
}
function landPopEl(landing, moved) {
  const wrap = document.createElement('span');
  wrap.innerHTML = landPopHtml(landing, moved);
  return wrap.firstElementChild || wrap;
}
function animatePlay(root, model, path, landing, moved, done) {
  const finish = () => { if (typeof done === 'function') done(); };
  if (root && root.isConnected === false) { setTimeout(finish, 200); return; }
  const reduce = reduceMotion();
  if (!root || reduce || moved <= 0 || !arr(path).length) {
    if (root && landing) {
      const el = tileElOf(root, landing.day);
      if (el) { el.classList.add('is-landing'); el.appendChild(landPopEl(landing, Math.max(1, moved))); }
    }
    setTimeout(finish, moved > 0 ? 620 : 360);
    return;
  }
  root.dataset.animating = '1';
  root.classList.add('is-animating');
  root.querySelectorAll('.bd-tile.is-path, .bd-tile.is-path-land').forEach(el => el.classList.remove('is-path', 'is-path-land'));
  const pawn = root.querySelector('.bd-pawn');
  const currentEl = root.querySelector('.bd-tile.is-current');
  if (currentEl) currentEl.classList.remove('is-current');
  const list = arr(path).map(t => num(t.day)).filter(d => d > 0);
  const stepMs = Math.max(120, Math.min(220, Math.round(780 / Math.max(1, list.length))));
  let i = 0;
  const step = () => {
    if (i >= list.length) {
      const landEl = tileElOf(root, landing && landing.day);
      if (landEl) {
        landEl.classList.add('is-landing');
        landEl.appendChild(landPopEl(landing, moved));
      }
      setTimeout(finish, 950);
      return;
    }
    const day = list[i];
    const el = tileElOf(root, day);
    if (el) {
      el.classList.add('is-walked');
      el.classList.add('is-current');
      if (pawn) el.appendChild(pawn);
      setTimeout(() => el.classList.remove('is-walked'), 360);
    }
    i += 1;
    setTimeout(step, stepMs);
  };
  setTimeout(step, 140);
}

export function mountBoard(root, state, actions = {}) {
  if (!root) return () => {};
  if (isFn(Board.ensureBoard)) tryCall(() => Board.ensureBoard(state), null);
  root.innerHTML = renderBoard(state, actions);
  return bindBoard(root, state, actions);
}

/* ============================================================
 * 基地页：设施 → 训练卡 / 格子 / 品质 / 手牌上限
 * ========================================================== */
export function renderBoardFacilityPanel(state) {
  const raw = apiSummary(state);
  const model = raw ? boardModel(state) : null;
  if (!raw) return '';
  const spec = (raw && raw.spec) || {};
  const rowsData = (model && model.facilities) || null;
  const fallbackLevel = key => {
    const f = state && state.base && state.base.facilities ? state.base.facilities[key] : 1;
    return clamp(num(f) || 1, 1, 5);
  };
  let rows;
  if (rowsData && rowsData.length) {
    rows = rowsData.map(f => {
      const fb = FACILITY_FALLBACK.find(x => x.key === f.key) || {};
      const cards = typeof f.cards === 'string' ? f.cards : (Array.isArray(f.cards) ? f.cards.join(' / ') : '');
      const tiles = typeof f.tiles === 'string' ? f.tiles : (Array.isArray(f.tiles) ? f.tiles.join(' / ') : '');
      return `<div class="bd-frow">
        <span class="bd-frow-name">${esc(f.label)}<em class="bd-frow-src">${f.source === 'api' ? '' : '倾向'}</em></span>
        <span class="bd-frow-lv">Lv${f.level}</span>
        <span class="bd-frow-cells" title="${esc(f.next ? '下级解锁：' + f.next : '')}">
          <span class="bd-frow-line"><em>训练卡</em>${esc(cards || fb.cards || '通用训练卡')}</span>
          <span class="bd-frow-line"><em>格子</em>${esc(tiles || fb.tiles || '普通训练')}</span>
        </span>
        <span class="bd-frow-q" title="该设施对训练盘品质的加成">品质 ${f.qualityShift ? '+' + Number(f.qualityShift).toFixed(2) : '±0.00'}</span>
        <span class="bd-frow-hand">${f.handCap ? esc(f.handCapLabel || ('手牌上限 ' + f.handCap)) : '—'}</span>
      </div>`;
    }).join('');
  } else {
    rows = FACILITY_FALLBACK.map(f => `<div class="bd-frow">
      <span class="bd-frow-name">${esc(f.label)}<em class="bd-frow-src">倾向</em></span>
      <span class="bd-frow-lv">Lv${fallbackLevel(f.key)}</span>
      <span class="bd-frow-cells">
        <span class="bd-frow-line"><em>训练卡</em>${esc(f.cards)}</span>
        <span class="bd-frow-line"><em>格子</em>${esc(f.tiles)}</span>
      </span>
      <span class="bd-frow-q">品质 +${(0.55 * Math.max(0, fallbackLevel(f.key) - 1)).toFixed(2)}</span>
      <span class="bd-frow-hand">${f.handCap ? '手牌上限 +1' : '—'}</span>
    </div>`).join('');
  }
  const handMax = (model && model.handSize) || spec.maxCards || 4;
  const tileCount = spec.tileCount || (model && model.tiles.length) || 7;
  const focus = (model && model.teamFocus) || [];
  return `<div class="bd-fpanel">
    <div class="bd-fpanel-head">
      <div class="bd-sechead">设施 → 训练卡 / 格子 / 品质 / 手牌上限</div>
      <div class="bd-fpanel-spec">
        <span>每周 <b>${tileCount}</b> 格 × 7 天 · 每月 <b>28</b> 天</span>
        <span>手牌上限 <b>${handMax}</b>${model && model.handCapSource ? `（${esc(model.handCapSource.replace(/（[^）]*）/g, '').trim())}）` : '（指挥设施决定）'}</span>
        <span>下次训练效率 <b>×${(model && model.efficiency ? model.efficiency.toFixed(2) : '1.00')}</b></span>
      </div>
    </div>
    <div class="bd-frows">${rows}</div>
    <div class="bd-fpanel-focus">
      <span class="bd-fpanel-focus-k">队伍训练重点</span>
      <div class="bd-focus-chips">${STAT_ORDER.map(k => `<span class="bd-fchip${focus.includes(k) ? ' is-on' : ''}${focus.includes(k) ? '' : ' is-off'}" aria-pressed="${focus.includes(k) ? 'true' : 'false'}"><b>${esc(k)}</b><span>${esc(statLabelShort(k))}</span></span>`).join('')}</div>
      <span class="bd-fpanel-focus-note">重点影响卡池权重与品质；可在概况页训练盘直接切换。</span>
    </div>
    <p class="bd-fnote">设施等级提升对应格子的品质偏移并解锁新格子类型；训练场 / 模拟器 / 研发等设施决定可出的训练卡渠道。标「倾向」的是设施渠道倾向表，精确卡池以实际抽卡为准。</p>
  </div>`;
}

/* ============================================================
 * 概况页侧栏：紧凑摘要（可选）
 * ========================================================== */
export function renderBoardMini(state) {
  const model = boardModel(state);
  if (!model) return '';
  const cards = model.hand.slice(0, 3).map(c => `<li><b>${esc(c.name)}</b><em>推进 ${c.steps} 天 · ${esc(qMeta(c.quality).label)}</em></li>`).join('');
  return `<div class="bd-mini">
    <div class="bd-mini-head"><b>训练盘</b><span>${esc(model.date)}</span></div>
    <div class="bd-mini-row"><span>训练月</span><b>${esc(model.month.label)} · 第 ${model.monthDay}/${model.monthDays} 天</b></div>
    <div class="bd-mini-row"><span>本周</span><b>DAY ${model.day}/${model.days} · 剩余 ${model.remainingDays} 天</b></div>
    <div class="bd-mini-row"><span>手牌</span><b>${model.hand.length}/${model.handSize}</b></div>
    <div class="bd-mini-row"><span>训练效率</span><b>×${model.efficiency.toFixed(2)}</b></div>
    ${cards ? `<ul class="bd-mini-cards">${cards}</ul>` : ''}
  </div>`;
}

// 测试/调试钩子（只读）
export function getBoardUiState() {
  return {
    apiReady: isFn(Board.playCard),
    lastPlay: LAST_PLAY,
    previewCardId: PREVIEW.cardId,
    previewTileDay: PREVIEW.tileDay,
    previewWday: PREVIEW.wday,
    preview: PREVIEW.data
  };
}
export function setBoardDemo() { resetUiCache(); }

export const BOARD_VIEW_EXPORTS = Object.freeze([
  'renderBoard', 'bindBoard', 'mountBoard', 'renderBoardFacilityPanel', 'renderBoardMini',
  'boardModel', 'getBoardUiState', 'setBoardDemo'
]);


