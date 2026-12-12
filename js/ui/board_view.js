// 周训练盘 UI（栄冠式）—— 7 天日程板 + 训练卡手牌 + 棋子前进/落格动效
// 依据：docs/BOARD_EIKAN_SPEC.md
//   · 训练卡上的数字 = 推进天数 1—5；选卡后棋子沿 7 天日程格前进；踩到的格子结算；卡面写训练内容 + 持续时间。
//   · 顶部：年/周、剩余天数、手牌数、下一次训练效率；中央 7 天板；底部手牌；右侧事件/结算/卡详情。
//
// 本模块只负责 UI，不改 sim/*。与 board-rewrite 的契约（js/sim/board.js）：
//   ensureBoard(state) / boardSummary(state) / playCard(state, cardId) / previewCard(state, cardId)
//   cardView 字段：id,name,content,steps,focus,quality,qualityLabel,source,sourceType,effects,effectLines,desc
//   playCard → { ok, moved, days, path:[tile], landing:tile, events:[{type,title,text}], weekEnded,
//               cards:{hand,deckCount,drawn}, efficiency, battleDue, mission, board, weekResult }；
//               失败 { ok:false, error|reason }
//   previewCard → { ok, steps, moved, path:[{day,type,title,icon,fixed}], landing, efficiency, expMult,
//                   effectLines, willEndWeek, willTriggerBattle }
//   boardSummary → { year, week, date, day, days, remainingDays, tiles:[tileView], hand:[cardView],
//                    deckCount, handSize, efficiency, teamFocus, history, finished, battleDue, canPlay,
//                    spec, facilities? }
//
// 为了在 board.js 改版过渡期仍可渲染，本文件用 `import * as Board`（缺导出不会拖垮模块），
// 并对旧版 boardSummary（cards/selected/canSelect）做兼容降级。
// 静态演示：页面 URL 加 ?boarddemo=1（或 window.__BOARD_DEMO__=true）时使用内置 7 天 mock，
// 仅用于 UI/动效自测，不写回游戏存档。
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
const SOURCE_ICON = { 设施: '▣', 队伍重点: '★', 事件: '❗', 特训: '✦', 商店: '¤' };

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
  battle: { label: '固定战斗大格', icon: '战', tone: 'red', hint: '固定大格：不可越过，到达即触发战斗' },
  fixed_event: { label: '固定事件大格', icon: '式', tone: 'purple', hint: '固定大格：不可越过，到达即触发剧情' },
  event: { label: '固定事件', icon: '事', tone: 'purple', hint: '固定大格：不可越过，到达即触发剧情' },
  study: { label: '学习格', icon: '学', tone: 'blue', hint: '学习 / 进路' },
  meal: { label: '食事会', icon: '食', tone: 'green', hint: '食事会 / 士气回复' },
  scout: { label: '侦察格', icon: '偵', tone: 'blue', hint: '侦察 / 情报' },
  rest: { label: '休整格', icon: '憩', tone: 'green', hint: '休整 / 回复' },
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
// 设施面板字段可能是字符串 / 名字数组 / {id,name} 对象数组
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

// 本地效果行（board.describeEffects 不可用时的兜底；与旧版文案一致）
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
  // 旧版训练卡：weekly 效果
  if (obj.weekly) return describeEffectsLocal(obj.weekly);
  return [];
}
function lineSignClass(line) {
  const s = String(line);
  // 疲劳 / 压力 / 伤员的“下降”是收益；资源 / 数据的“下降”是成本
  if (/疲劳|压力|伤/.test(s)) return /[-−]\s*\d/.test(s) ? 'is-gain' : 'is-cost';
  if (/[-−]\s*\d/.test(s)) return 'is-cost';
  return 'is-gain';
}

/* ============================================================
 * 演示模式（?boarddemo=1）：仅用于 UI / 动效自测，不写游戏存档
 * ========================================================== */
const DEMO_FORCE = (() => {
  try {
    if (typeof location === 'undefined') return false;
    return /(?:\?|&)boarddemo=1\b/.test(location.search) || window.__BOARD_DEMO__ === true;
  } catch (err) { return false; }
})();
const DEMO = { st: null };

function demoEnabled() {
  return DEMO_FORCE || !isFn(Board.playCard) && DEMO_FORCE;
}
function demoRandFactory(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const DEMO_TILE_TITLES = {
  white: ['临时整备', '补给延误', '训练场小事故'], yellow: ['训练效率提升', '教官临时指导', '模拟器状态良好'],
  green: ['温泉疗养', '轮换休假', '医疗检查'], blue: ['联合演习邀请', '追加拨款', '技术交流'],
  training: ['精度强化班', '机动特训班', '火力特训班'], red: ['士气低落', '装备故障', '训练事故'],
  train: ['基础射击演练', '体能强化', '白兵基础'], battle: ['固定战斗：BETA 混成群'], event: ['固定事件：军部视察']
};
const DEMO_CARD_POOL = [
  { name: '精准射击课程', content: '移动靶与弹道修正训练，稳步提高射击精度。', steps: 2, focus: ['ACC'], quality: 'blue', source: '设施·训练场', effects: { stats: { ACC: 0.03 }, fatigue: 2, stress: 0.5 }, desc: '训练场标准课程，适合稳定提升精度。' },
  { name: '机动规避特训', content: '低空变向与紧急闪避，磨炼机动本能。', steps: 4, focus: ['MOB'], quality: 'purple', source: '设施·训练场', effects: { stats: { MOB: 0.045 }, fatigue: 4 }, desc: '高强度机动课程，4 天连训。' },
  { name: '联合高强度演习', content: '多国联合高强度对抗，指挥与协同全面提升。', steps: 5, focus: ['CMD', 'MOB'], quality: 'gold', source: '队伍重点', effects: { stats: { CMD: 0.04, MOB: 0.03, ACC: 0.02 }, fatigue: 5, res: { REP: 2 }, exp: 5 }, desc: '为期 5 天的联合演习，收益极高、消耗也大。' },
  { name: '宿舍休整周', content: '轮换休整，恢复疲劳与压力。', steps: 1, focus: [], quality: 'white', source: '设施·宿舍', effects: { fatigue: -14, stress: -8 }, desc: '1 天休整，不产生训练成长。' },
  { name: '模拟器战术包', content: '预设战场数据的战术推演，提升指挥与索敌。', steps: 3, focus: ['CMD', 'SNS'], quality: 'blue', source: '设施·模拟器', effects: { stats: { CMD: 0.02, SNS: 0.015 }, exp: 2 }, desc: '模拟器课程，3 天推演。' },
  { name: '练习指示', content: '重新安排本周训练重点，不移动棋子。', steps: 0, focus: ['ACC'], quality: 'white', source: '特训', effects: { stats: { ACC: 0.01 } }, desc: '不移动的特殊卡：只调整训练重点。' },
  { name: '医疗康复程序', content: '系统康复训练，加速伤员归队。', steps: 1, focus: [], quality: 'white', source: '设施·医疗', effects: { heal: 0.6, fatigue: -10 }, desc: '1 天医疗康复。' },
  { name: '后勤调度实习', content: '参与补给调度，提升后勤效率。', steps: 2, focus: [], quality: 'blue', source: '设施·补给库', effects: { res: { SUP: 8, CR: 30 } }, desc: '2 天后勤实习。' }
];

function demoSummary() {
  const st = ensureDemo();
  return {
    demo: true,
    year: st.year, week: st.week, date: `${st.year} 年 W${pad2(st.week)}`,
    day: st.day, days: st.days, remainingDays: Math.max(0, st.days - st.day),
    tiles: st.tiles.map((t, i) => ({ ...t, day: i + 1, selected: false })),
    hand: st.hand.map(c => ({ ...c })),
    deckCount: st.deckCount, handSize: st.handSize, efficiency: st.efficiency,
    teamFocus: st.teamFocus.slice(), history: st.history.slice(-8),
    finished: st.finished, battleDue: st.battleDue, canPlay: !st.finished && !st.battleDue,
    spec: { tileCount: 7, maxCards: st.handSize, focusCap: 3 },
    startEvent: { title: '周初点检', desc: '周初例行点检与简报，全队进入状态。', effectLines: ['疲劳 -1', '机体修复 +6 HP'] },
    facilities: demoFacilities()
  };
}

function demoFacilities() {
  return FACILITY_FALLBACK.map(f => ({ key: f.key, label: f.label, level: (f.key === 'training' ? 3 : f.key === 'command' ? 2 : 2), cards: f.cards, tiles: f.tiles, qualityShift: f.key === 'training' || f.key === 'command' ? 0.55 : 0.0, handCap: f.handCap || 0, source: 'tendency' }));
}

function demoCardFromTpl(tpl, seq) {
  const q = qMeta(tpl.quality);
  return {
    id: `demo_card_${seq}_${Math.floor(Math.random() * 1e6)}`,
    name: tpl.name, content: tpl.content, steps: tpl.steps, focus: tpl.focus.slice(),
    quality: q.cls, qualityLabel: q.label, source: tpl.source,
    effects: tpl.effects, effectLines: describeEffectsLocal(tpl.effects), desc: tpl.desc,
    stepsLabel: `训练持续时间：${tpl.steps} 天`
  };
}
function demoTile(type, day) {
  const meta = tileMeta(type);
  const titles = DEMO_TILE_TITLES[type] || ['训练日程'];
  const title = type === 'battle' ? '固定战斗：BETA 混成群' : titles[(day + type.length) % titles.length];
  const q = type === 'battle' || type === 'event' ? 'gold' : QUALITY_ORDER[(day + type.length) % 4];
  const effects = type === 'battle'
    ? { res: { REP: 3 }, exp: 6 }
    : type === 'yellow' ? { efficiency: 1.5 }
      : type === 'green' ? { fatigue: -12, stress: -8 }
        : type === 'blue' ? { res: { CR: 120, REP: 1 } }
          : type === 'red' ? { stress: 6, fatigue: 3 }
            : { stats: { ACC: 0.02, MOB: 0.01 }, fatigue: 2 };
  return {
    day, idx: day - 1, type, typeName: meta.label, title,
    desc: meta.hint, icon: meta.icon, quality: q, qualityLabel: qMeta(q).label,
    fixed: type === 'battle' || type === 'event', resolved: false,
    effects, effectLines: describeEffectsLocal(effects)
  };
}
function demoWeekTiles(week) {
  const fixed = week % 2 === 0;
  const types = fixed
    ? ['white', 'yellow', 'green', 'blue', 'training', 'red', 'battle']
    : ['white', 'yellow', 'green', 'blue', 'training', 'red', 'train'];
  return types.map((t, i) => demoTile(t, i + 1));
}
function demoDrawCard(st) {
  if (st.deckCount <= 0) return null;
  const tpl = DEMO_CARD_POOL[Math.floor(Math.random() * DEMO_CARD_POOL.length)];
  st.deckCount--;
  return demoCardFromTpl(tpl, ++st.cardSeq);
}
function ensureDemo() {
  if (DEMO.st) return DEMO.st;
  const rand = demoRandFactory(19740727);
  const hand = [];
  for (let i = 0; i < 4; i++) hand.push(demoCardFromTpl(DEMO_CARD_POOL[(rand() * DEMO_CARD_POOL.length) | 0], i + 1));
  DEMO.st = {
    year: 1974, week: 27, day: 2, days: 7, handSize: 4, efficiency: 1.5,
    fixedDay: null, finished: false, battleDue: false, turn: 0, cardSeq: hand.length,
    deckCount: 14, teamFocus: ['ACC', 'MOB'], history: [],
    tiles: demoWeekTiles(27), hand
  };
  return DEMO.st;
}
function demoPreview(st, cardId) {
  const card = st.hand.find(c => c && c.id === cardId);
  if (!card) return null;
  const fixedDay = st.fixedDay || null;
  const cap = Math.min(st.days, fixedDay || st.days);
  const target = Math.min(st.day + num(card.steps), cap);
  const path = [];
  for (let d = st.day + 1; d <= target; d++) path.push({ ...st.tiles[d - 1], day: d });
  const landing = num(card.steps) > 0 && path.length ? path[path.length - 1] : null;
  return {
    ok: true, steps: card.steps, moved: Math.max(0, target - st.day),
    path, landing, efficiency: st.efficiency, expMult: st.efficiency,
    effectLines: effectLinesOf(card),
    willEndWeek: !!landing && (landing.day >= (fixedDay || st.days)) && !landing.fixed,
    willTriggerBattle: !!(landing && landing.type === 'battle')
  };
}
function demoPlay(st, cardId) {
  const idx = st.hand.findIndex(c => c && c.id === cardId);
  if (idx < 0) return { ok: false, error: '手牌中没有这张训练卡' };
  if (st.finished) return { ok: false, error: '本周日程已结束，请推进一周' };
  if (st.battleDue) return { ok: false, error: '固定战斗待出击，无法继续训练' };
  const card = st.hand[idx];
  const beforeDay = st.day;
  const beforeWeek = st.week;
  const fixedDay = st.fixedDay || null;
  const cap = Math.min(st.days, fixedDay || st.days);
  const target = Math.min(st.day + num(card.steps), cap);
  const moved = Math.max(0, target - st.day);
  const path = [];
  for (let d = st.day + 1; d <= target; d++) path.push({ ...st.tiles[d - 1], day: d });
  const landing = moved > 0 ? path[path.length - 1] : null;
  const usedMult = st.efficiency;
  st.day = moved > 0 ? target : st.day;
  st.turn++;
  st.hand.splice(idx, 1);
  const drawn = demoDrawCard(st);
  if (drawn) st.hand.push(drawn);
  let efficiency = st.efficiency;
  if (landing && landing.type === 'yellow') efficiency = 1.5;
  else efficiency = 1;
  st.efficiency = efficiency;
  let weekEnded = false, battleDue = false, weekResult = null;
  if (landing && landing.type === 'battle') {
    st.finished = true; st.battleDue = true; battleDue = true;
  } else if (moved > 0 && landing && landing.day >= cap) {
    weekEnded = true;
    weekResult = { year: st.year, week: st.week, messages: [`W${pad2(st.week)} 日程结束，周结算完成。`] };
    advanceDemoWeek(st);
  }
  st.history.push({
    year: weekEnded ? (weekResult.year) : beforeWeek, week: beforeWeek, day: landing ? landing.day : beforeDay,
    cardName: card.name, steps: card.steps, moved, landingTitle: landing ? landing.title : null,
    landingType: landing ? landing.type : null, gains: effectLinesOf(card).slice(0, 3), fixed: !!(landing && landing.fixed)
  });
  return {
    ok: true, beforeDay, beforeWeek, moved, days: card.steps, path, landing,
    events: landing ? [{ type: landing.type, title: landing.title, text: (landing.effectLines || []).join('；') }] : [],
    weekEnded, battleDue, efficiency, appliedMult: usedMult,
    cards: { hand: st.hand.slice(), deckCount: st.deckCount, drawn: drawn ? [drawn] : [], played: card },
    board: weekEnded ? { year: st.year, week: st.week } : null,
    weekResult, demo: true
  };
}
function advanceDemoWeek(st) {
  st.week++;
  if (st.week > 52) { st.week = 1; st.year++; }
  st.day = 1; st.days = 7; st.turn = 0;
  st.fixedDay = st.fixedDayParity === false ? null : (st.week % 2 === 0 ? 7 : null);
  st.finished = false; st.battleDue = false; st.efficiency = 1;
  st.tiles = demoWeekTiles(st.week);
  while (st.hand.length < st.handSize) { const c = demoDrawCard(st); if (!c) break; st.hand.push(c); }
}
function demoAdvanceWeek(st) {
  const weekResult = { year: st.year, week: st.week, messages: [`W${pad2(st.week)} 剩余天数由系统自动训练完成，周结算完成。`] };
  advanceDemoWeek(st);
  return { ok: true, weekEnded: true, battleDue: false, weekResult };
}

/* ============================================================
 * API 适配层
 * ========================================================== */
function apiSummary(state) {
  if (demoEnabled()) return demoSummary();
  return tryCall(() => Board.boardSummary(state), null);
}
function apiPreview(state, cardId) {
  if (demoEnabled()) return demoPreview(ensureDemo(), cardId);
  if (isFn(Board.previewCard)) return tryCall(() => Board.previewCard(state, cardId), null) || localPreviewFallback(state, cardId);
  return localPreviewFallback(state, cardId);
}
function apiPlay(state, cardId) {
  if (demoEnabled()) return demoPlay(ensureDemo(), cardId);
  if (isFn(Board.playCard)) return tryCall(() => Board.playCard(state, cardId), null);
  return { ok: false, error: '训练盘逻辑升级中（board.playCard 未就绪），请稍后再试' };
}
function isLegacySummary(raw) {
  return !!(raw && !Array.isArray(raw.hand) && Array.isArray(raw.cards) && (raw.day == null));
}

// 无 previewCard 时用 summary 本地推算（棋盘可预览）
function localPreviewFallback(state, cardId) {
  const raw = apiSummary(state);
  if (!raw) return null;
  const cards = Array.isArray(raw.hand) ? raw.hand : arr(raw.cards);
  const card = cards.find(c => c && c.id === cardId);
  if (!card) return null;
  const days = clamp(num(raw.days) || 7, 1, 14);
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
    willTriggerBattle: !!(landing && (landing.type === 'battle' || landing.fixed) && String(landing.type).indexOf('battle') >= 0)
  };
}

/* ============================================================
 * 只读模型（统一新旧 boardSummary）
 * ========================================================== */
let LAST_PLAY = null; // 最近一次落格结算（模块缓存，跨重渲染保留）
let PREVIEW = { cardId: null, data: null, at: 0 }; // 当前预览的卡

function resetUiCache() { LAST_PLAY = null; PREVIEW = { cardId: null, data: null, at: 0 }; }

function normalizeTile(t, day, model) {
  const type = t && t.type ? String(t.type) : 'empty';
  const meta = tileMeta(type);
  const q = t && t.quality && QUALITY[t.quality] ? t.quality : 'white';
  const effLines = t ? effectLinesOf(t) : [];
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
    fixed: !!(t && t.fixed),
    effects: (t && t.effects) || null,
    effectLines: effLines,
    passed: day < model.day,
    current: day === model.day,
    landing: landingHere,
    empty: !t,
    isStart: !!(t && (t.isStart || type === 'start')),
    isYellow: !!(t && (t.isYellow || type === 'yellow')),
    isBattle: !!(t && (t.isBattle || type === 'battle')),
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
    source: (c && (c.source || c.sourceType)) || '设施',
    effects: (c && c.effects) || null,
    effectLines: effectLinesOf(c),
    totalLines: arr(c && c.totalLines).map(String),
    kind: (c && (c.kind || 'training')) || 'training',
    kindLabel: (c && c.kindLabel) || '',
    training: !(c && c.training === false),
    mobile: !(c && c.mobile === false),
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

export function boardModel(state) {
  const raw = apiSummary(state);
  if (!raw) return null;
  const legacy = isLegacySummary(raw);
  const days = clamp(num(raw.days) || (legacy ? arr(raw.tiles).length : 7) || 7, 1, 14);
  const day = clamp(num(raw.day) || (legacy ? 1 : 1), 1, days);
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
    demo: !!raw.demo,
    lastPlay: raw.lastPlay || null,
    pendingEvents: arr(raw.pendingEvents),
    startEvent: raw.startEvent || null,
    handCapSource: raw.handCapSource || '',
    efficiencyLabel: raw.efficiencyLabel || '',
    fixedType: raw.fixedType || null,
    battleMission: raw.battleMission || null,
    battleEnemy: raw.battleEnemy || null,
    cardHint: ''
  };
  for (let d = 1; d <= days; d++) {
    const t = rawTiles.find(x => x && num(x.day) === d) || rawTiles[d - 1];
    model.tiles.push(normalizeTile(t, d, model));
  }
  const rawHand = Array.isArray(raw.hand) ? raw.hand : arr(raw.cards);
  model.hand = rawHand.map(normalizeCard);
  if (legacy) model.cardHint = '旧版训练卡（周结算型）→ 新版将改为「持续时间 = 推进天数」';
  return model;
}

/* ============================================================
 * 渲染：小部件
 * ========================================================== */
function qualityBadge(q, extra = '') {
  const m = qMeta(q);
  return `<span class="bd-q bd-q--${m.cls}${extra ? ' ' + extra : ''}" title="品质：${m.name}">${esc(m.label)}</span>`;
}

function dayPips(steps, max = 5) {
  return Array.from({ length: max }, (_, i) => `<i class="${i < steps ? 'is-on' : ''}"></i>`).join('');
}

function focusChips(model) {
  return STAT_ORDER.map(k => {
    const on = model.teamFocus.includes(k);
    const full = !on && model.teamFocus.length >= model.focusCap;
    return `<button type="button" class="bd-fchip${on ? ' is-on' : ''}${full ? ' is-full' : ''}"
      data-bd-focus="${k}" title="队伍训练重点：${statName(k)}（${1}—${model.focusCap} 项，影响卡池与品质）"
      aria-pressed="${on ? 'true' : 'false'}"><b>${esc(k)}</b><span>${esc(statLabelShort(k))}</span></button>`;
  }).join('');
}
function statLabelShort(k) { return (STAT_LABEL[k] || k).slice(0, 2); }

function statusText(model) {
  if (model.battleDue) {
    const name = model.battleMission && (model.battleMission.name || model.battleMission.id);
    return `DAY ${model.day} 固定战斗待出击${name ? `「${name}」` : ''}：本周日程已结束，先完成战斗。`;
  }
  if (model.finished) return `本周日程已结束（DAY ${model.day}/${model.days}），点击「推进一周」生成下一周日程板。`;
  if (model.legacy) return '旧版训练盘：点击格子选择训练；新版将改为「点击手牌 → 棋子沿 7 天日程前进」。';
  return `DAY ${model.day} / ${model.days} · 每张训练卡的数字 = 棋子推进天数；落点格结算，中间格仅经过。`;
}

/* ============================================================
 * 渲染：顶部
 * ========================================================== */
function headHtml(model) {
  const eff = model.efficiency;
  const effTxt = eff > 1 ? `×${eff.toFixed(2)}` : '×1.00';
  return `<header class="bd-head">
    <div class="bd-head-main">
      <span class="bd-kicker">栄冠 · 週間トレーニング</span>
      <h2 class="bd-title">周训练盘</h2>
      <span class="bd-date">${esc(model.date)} · DAY <b>${model.day}</b> / ${model.days}</span>
    </div>
    <div class="bd-head-stats">
      <span class="bd-stat bd-stat--date"><em>年 / 周</em><b>${model.year} / W${pad2(model.week)}</b></span>
      <span class="bd-stat bd-stat--left"><em>剩余天数</em><b>${model.remainingDays}</b><span class="bd-stat-unit">天</span></span>
      <span class="bd-stat bd-stat--hand" title="${esc(model.handCapSource || '手牌上限由指挥设施决定')}"><em>手牌数</em><b>${model.hand.length}<span class="bd-stat-sub">/${model.handSize}</span></b></span>
      <span class="bd-stat bd-stat--eff${eff > 1 ? ' is-boost' : ''}" title="${esc(model.efficiencyLabel || '下一次训练卡的经验倍率')}"><em>下一次训练效率</em><b>${effTxt}</b></span>
    </div>
  </header>
  <div class="bd-status${model.canPlay ? '' : ' is-locked'}">
    <span class="bd-status-dot" aria-hidden="true"></span>${esc(statusText(model))}
  </div>`;
}

/* ============================================================
 * 渲染：7 天日程板
 * ========================================================== */
function tileHtml(t, model) {
  const cls = [
    'bd-tile',
    `bd-tile--tone-${t.tone}`,
    `bd-tile--${qMeta(t.quality).cls}`,
    t.fixed ? 'is-fixed' : '',
    t.passed ? 'is-passed' : '',
    t.current ? 'is-current' : '',
    t.landing ? 'is-landing' : '',
    t.empty ? 'is-empty' : ''
  ].filter(Boolean).join(' ');
  const effLines = t.effectLines.slice(0, 3).map(l => `<span class="bd-tile-eff ${lineSignClass(l)}">${esc(l)}</span>`).join('');
  const pawn = t.current
    ? `<span class="bd-pawn" aria-label="当前位置 DAY ${t.day}" title="当前位置"><i>機</i><em>現在地</em></span>`
    : '';
  const lock = t.fixed ? `<span class="bd-tile-lock" title="固定大格：无法越过">🔒 不可越过</span>` : '';
  const boost = t.isYellow && t.efficiencyBoost
    ? `<span class="bd-tile-boost" title="到达后：下一张训练卡经验效率提升">效率 ×${Number(t.efficiencyBoost).toFixed(2)}</span>`
    : '';
  const cardBadge = t.cardCount > 0 ? `<span class="bd-tile-cardbadge" title="到达后抽训练卡">抽卡 ×${t.cardCount}</span>` : '';
  const stamp = t.passed ? `<span class="bd-tile-stamp" aria-hidden="true">済</span>` : (t.landing ? `<span class="bd-tile-stamp bd-tile-stamp--land" aria-hidden="true">落格</span>` : '');
  const foot = t.current ? '现在位置'
    : (t.landing ? '本次落格'
      : (t.passed ? '已走过'
        : (t.fixed ? (t.isBattle ? `${t.grade || ''} 级固定作战`.trim() : '到达即触发') : '未到达')));
  return `<button type="button" class="${cls}" data-bd-day="${t.day}" data-bd-tiletype="${esc(t.type)}"
      role="listitem" aria-label="DAY ${t.day} ${esc(t.typeName)} ${esc(t.title)}${t.fixed ? '（固定大格，不可越过）' : ''}${t.current ? '（当前位置）' : ''}">
    <span class="bd-tile-top">
      <span class="bd-tile-day">DAY<b>${t.day}</b></span>
      <span class="bd-tile-badges">${lock}${qualityBadge(t.quality)}</span>
    </span>
    <span class="bd-tile-icon" aria-hidden="true">${esc(t.icon)}</span>
    <b class="bd-tile-title">${esc(t.title)}</b>
    <span class="bd-tile-type">${esc(t.typeName)}${t.isStart ? ' · 已结算' : ''}</span>
    <span class="bd-tile-effects">${boost}${cardBadge}${effLines || '<span class="bd-tile-eff is-none">—</span>'}</span>
    ${stamp}${pawn}
    <span class="bd-tile-foot">${esc(foot)}</span>
  </button>`;
}

function trackHtml(model) {
  const hasFixed = model.tiles.some(t => t.fixed);
  const track = `<div class="bd-track" role="list" aria-label="7 天日程板（横向）">${model.tiles.map(t => tileHtml(t, model)).join('')}</div>`;
  const fixedNote = hasFixed
    ? `<div class="bd-fixednote">⚠ 本周含 <b>${model.tiles.filter(t => t.fixed).length}</b> 个固定大格：无论卡面天数多大，棋子到达即停下并触发。</div>`
    : '';
  return `<div class="bd-trackwrap">
    ${fixedNote}
    <div class="bd-track-scroll" tabindex="0" aria-label="7 天日程板，可横向滚动">${track}</div>
    <div class="bd-scrollhint" aria-hidden="true">← 左右滑动查看 7 天日程 →</div>
  </div>`;
}

function focusBarHtml(model) {
  return `<div class="bd-focusbar">
    <span class="bd-focus-label">队伍训练重点<em>（1—${model.focusCap} 项，影响卡池 / 品质）</em></span>
    <div class="bd-focus-chips">${focusChips(model)}</div>
    <span class="bd-focus-current">当前：<b>${model.teamFocus.map(statName).join(' / ') || '未设置'}</b></span>
  </div>`;
}

/* ============================================================
 * 渲染：预览区
 * ========================================================== */
function previewIdleHtml(model) {
  if (model.battleDue) return `<div class="bd-preview-idle bd-preview-idle--danger">⚠ 固定战斗待出击：完成战斗后本周日程结算。</div>`;
  if (model.finished) return `<div class="bd-preview-idle">本周日程已结束。点击右下「推进一周」生成下一周 7 天日程板。</div>`;
  return `<div class="bd-preview-idle">
    <b>选卡前预览</b>：把鼠标移到手牌上（或点一下卡片），这里会显示棋子会走几天、经过哪些格、预计经验与落格效果。
    <span class="bd-preview-idle-tip">训练卡数字 = 推进天数（1—5 天）</span>
  </div>`;
}

function pathChips(preview, model) {
  const startDay = model.day;
  if (!preview || !preview.moved) return '<span class="bd-pv-step bd-pv-step--none">不移动</span>';
  const chips = [];
  chips.push(`<span class="bd-pv-step bd-pv-step--start">起点 DAY${startDay}</span>`);
  for (const t of arr(preview.path)) {
    const meta = tileMeta(t.type);
    const q = t.quality && QUALITY[t.quality] ? t.quality : 'white';
    chips.push(`<span class="bd-pv-step bd-pv-step--${meta.tone}${t.fixed ? ' is-fixed' : ''}${preview.landing && num(preview.landing.day) === num(t.day) ? ' is-landing' : ''}">
      <i>DAY${num(t.day)}</i><b>${esc(t.title || meta.label)}</b>${qualityBadge(q)}
    </span>`);
  }
  return chips.join('<span class="bd-pv-arrow" aria-hidden="true">›</span>');
}

function previewHtml(model) {
  const data = PREVIEW.data;
  if (data && data.ok === false) {
    return `<div class="bd-preview-idle bd-preview-idle--danger">${esc(data.error || data.reason || '当前无法预览这张训练卡')}</div>`;
  }
  const card = data && PREVIEW.cardId ? model.hand.find(c => c.id === PREVIEW.cardId) : null;
  if (!data || !card) return previewIdleHtml(model);
  const eff = num(data.expMult || data.efficiency || model.efficiency) || 1;
  const landing = data.landing;
  const landingMeta = landing ? tileMeta(landing.type) : null;
  const landLines = landing ? effectLinesOf(landing).slice(0, 4) : [];
  const expLines = effectLinesOf(card).slice(0, 4);
  const battle = data.willTriggerBattle || (landing && (landing.type === 'battle' || (landing.fixed && String(landing.type).includes('battle'))));
  const endWeek = data.willEndWeek;
  const moved = data.moved != null ? num(data.moved) : card.steps;
  const daysText = moved > 0 ? `棋子推进 <b>${moved}</b> 天` : (card.steps > 0 ? '剩余天数不足 · 不移动' : '特殊卡 · 不移动');
  return `<div class="bd-preview-card">
    <div class="bd-preview-head">
      <b class="bd-preview-name">「${esc(card.name)}」</b>
      <span class="bd-preview-days">${daysText}</span>
      <span class="bd-preview-eff${eff > 1 ? ' is-boost' : ''}">经验效率 ×${eff.toFixed(2)}</span>
    </div>
    <div class="bd-preview-path">${pathChips(data, model)}</div>
    <div class="bd-preview-cols">
      <div class="bd-preview-col">
        <span class="bd-preview-k">训练内容</span>
        <span class="bd-preview-v">${esc(card.content || '—')}</span>
        <span class="bd-preview-k">预计收益</span>
        <span class="bd-preview-effects">${expLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">—</em>'}</span>
        <span class="bd-preview-k">预计经验</span>
        <span class="bd-preview-v">累计 ${moved} 天 · 经验效率 ×${eff.toFixed(2)}${data.expBonusText ? `（${esc(data.expBonusText)}）` : ''}</span>
      </div>
      <div class="bd-preview-col bd-preview-col--land">
        <span class="bd-preview-k">落格结算</span>
        ${landing
      ? `<span class="bd-preview-v"><b>DAY${num(landing.day)} ${esc(landing.title || landingMeta.label)}</b>${landingMeta ? ` · ${esc(landingMeta.label)}` : ''}${landing.fixed ? ' · 固定大格' : ''}</span>
             <span class="bd-preview-effects">${landLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">无额外效果</em>'}</span>`
      : '<span class="bd-preview-v bd-preview-v--none">本卡不移动，不触发落格</span>'}
        ${battle ? '<span class="bd-preview-warn">⚠ 落点为固定战斗大格：到达后触发战斗确认</span>' : ''}
        ${endWeek && !battle ? '<span class="bd-preview-warn">⚠ 本周剩余天数不足：棋子最多走到 DAY' + model.days + '，到达后本周结算</span>' : ''}
      </div>
    </div>
    <div class="bd-preview-foot">
      <span>来源：${sourceIcon(card.source)} ${esc(card.source)} · ${qualityBadge(card.quality)}</span>
      <button type="button" class="btn btn-sm btn-primary bd-preview-play" data-bd-play="${esc(card.id)}">执行训练 ▶</button>
    </div>
  </div>`;
}

function tileDetailHtml(model, day) {
  const t = model.tiles[day - 1];
  if (!t) return previewIdleHtml(model);
  const meta = tileMeta(t.type);
  return `<div class="bd-preview-card bd-preview-card--tile">
    <div class="bd-preview-head">
      <b class="bd-preview-name">DAY${t.day} · ${esc(t.title)}</b>
      <span class="bd-preview-days">${esc(t.typeName)}</span>
      ${qualityBadge(t.quality)}
      ${t.fixed ? '<span class="bd-preview-warn">🔒 固定大格 · 不可越过</span>' : ''}
    </div>
    <p class="bd-preview-desc">${esc(t.desc || meta.hint || '')}</p>
    <div class="bd-preview-effects">${t.effectLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('') || '<em class="is-none">无额外效果</em>'}</div>
    <div class="bd-preview-foot"><span>${t.passed ? '已走过' : (t.current ? '当前位置' : '未到达')} · 棋子只结算落点格</span>
      <button type="button" class="btn btn-sm bd-preview-play" data-bd-close-preview="1">返回选卡</button></div>
  </div>`;
}

/* ============================================================
 * 渲染：手牌
 * ========================================================== */
function cardHtml(c, model) {
  const q = qMeta(c.quality);
  const isZero = c.steps === 0;
  const previewed = PREVIEW.cardId === c.id;
  const dis = !model.canPlay || model.legacy;
  return `<button type="button" class="bd-card bd-card--${q.cls}${isZero ? ' is-special' : ''}${previewed ? ' is-preview' : ''}${dis ? ' is-disabled' : ''}"
      data-bd-card="${esc(c.id)}" ${dis ? 'aria-disabled="true"' : ''}
      aria-label="训练卡 ${esc(c.name)}，训练持续时间 ${c.steps} 天，品质 ${q.name}">
    <span class="bd-card-dur${isZero ? ' is-zero' : ''}">
      <em>训练持续时间</em>
      <span class="bd-card-durnum"><b>${c.steps}</b><i>天</i></span>
      <span class="bd-card-pips" aria-hidden="true">${dayPips(c.steps)}</span>
      ${isZero ? '<span class="bd-card-special">特殊 · 不移动</span>' : ''}
    </span>
    <span class="bd-card-body">
      <span class="bd-card-top">
        <span class="bd-card-src">${sourceIcon(c.source)} ${esc(c.source)}</span>
        ${qualityBadge(c.quality)}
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
    : `<div class="bd-hand-empty">手牌为空……推进一周或触发事件后补抽。</div>`;
  return `<div class="bd-hand">
    <div class="bd-hand-head">
      <span class="bd-sechead">训练卡手牌 <em>${model.hand.length}/${model.handSize}</em></span>
      <span class="bd-hand-rules">卡面大数字 = <b>训练持续时间（推进天数）</b> · 点卡执行，先悬停预览</span>
      <span class="bd-hand-deck">牌库剩余 ${model.deckCount}</span>
    </div>
    <div class="bd-handlist" role="list" aria-label="训练卡手牌">${cards}</div>
  </div>`;
}

/* ============================================================
 * 渲染：右侧栏（本周事件 / 结算 / 卡详情 / 记录）
 * ========================================================== */
function messageLines(v, depth = 0) {
  if (v == null || depth > 3) return [];
  if (typeof v === 'string') return v ? [v] : [];
  if (typeof v === 'number' || typeof v === 'boolean') return [String(v)];
  if (Array.isArray(v)) return v.flatMap(x => messageLines(x, depth + 1)).slice(0, 8);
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
    return [...new Set(out)].slice(0, 8);
  }
  return [];
}

function fixedPanelHtml(model) {
  const fixed = model.tiles.filter(t => t.fixed);
  const rows = fixed.map(t => `<li class="bd-fixedrow${t.current ? ' is-current' : ''}">
    <span class="bd-fixedrow-day">DAY${t.day}</span>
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
      <span>DAY${model.day} 固定大格触发战斗；完成战斗后本周结算并进入下一周。</span>
      <button type="button" class="btn btn-sm btn-primary bd-alert-btn" data-bd-battle="1">出击 ▶</button>
    </div>`;
  } else if (model.finished) {
    alert = `<div class="bd-alert bd-alert--done">
      <b>本周日程结束</b>
      <span>生成下一周 7 天日程板并结算本周（资源 / 事件 / 疲劳）。</span>
      <button type="button" class="btn btn-sm btn-primary bd-alert-btn" data-bd-advance="1">推进一周 ▶</button>
    </div>`;
  }
  return `<section class="bd-panel">
    <div class="bd-sechead">本周固定日程 <em>${fixed.length ? fixed.length + ' 个大格' : '无固定大格'}</em></div>
    ${alert}
    ${fixed.length ? `<ul class="bd-fixedlist">${rows}</ul>` : '<p class="bd-muted">本周无固定战斗 / 剧情大格：DAY7 结束后进入周结算。</p>'}
  </section>`;
}

function lastPlayPanelHtml(model) {
  const lp = LAST_PLAY;
  if (!lp) {
    const hist = model.history.length ? model.history[model.history.length - 1] : null;
    if (!hist) return `<section class="bd-panel"><div class="bd-sechead">落格 / 结算</div><p class="bd-muted">本周还没有出卡。选一张训练卡，棋子会沿日程前进并在落点结算。</p></section>`;
  }
  if (!lp) return '';
  const landing = lp.landing;
  const events = arr(lp.events);
  const weekLines = messageLines(lp.weekResult);
  const gainLines = lp.dayGains ? describeEffectsLocal(lp.dayGains).filter(l => !/^全队\s/.test(l) || /\d/.test(l)).slice(0, 4) : [];
  return `<section class="bd-panel bd-panel--result">
    <div class="bd-sechead">上次落格结算 <em>W${pad2(lp.week)} · DAY${lp.landing && lp.landing.day ? lp.landing.day : '—'}</em></div>
    <div class="bd-result">
      <div class="bd-result-head">
        <b>「${esc(lp.cardName)}」</b>
        <span class="bd-result-moved">推进 <b>${lp.moved}</b> 天</span>
      </div>
      ${landing ? `<div class="bd-result-land">
        <span class="bd-result-day">DAY${num(landing.day)}</span>
        <span class="bd-result-title">${esc(landing.title || tileMeta(landing.type).label)}</span>
        <span class="bd-result-type">${esc(landing.typeName || tileMeta(landing.type).label)}${landing.fixed ? ' · 固定大格' : ''}</span>
        <ul class="bd-result-eff">${effectLinesOf(landing).slice(0, 6).map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('') || '<li class="is-none">无额外效果</li>'}</ul>
      </div>` : '<div class="bd-result-land is-none">本卡不移动，未触发落格。</div>'}
      ${events.length ? `<ul class="bd-result-events">${events.slice(0, 5).map(e => `<li><b>${esc(e.title || tileMeta(e.type).label)}</b><span>${esc(e.text || '')}</span></li>`).join('')}</ul>` : ''}
      ${gainLines.length ? `<div class="bd-result-gains"><b>本次训练收益（${lp.moved} 天累计 · 全队合计）</b><ul>${gainLines.map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('')}</ul></div>` : ''}
      <div class="bd-result-chips">
        ${lp.appliedMult > 1 ? `<span class="bd-result-effchip">本次经验效率 ×${num(lp.appliedMult).toFixed(2)}</span>` : ''}
        ${lp.efficiency > 1 ? `<span class="bd-result-effchip">下一张训练卡经验效率 ×${num(lp.efficiency).toFixed(2)}</span>` : ''}
      </div>
      ${weekLines.length ? `<div class="bd-result-week"><b>周结算</b><ul>${weekLines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}
    </div>
  </section>`;
}

function cardDetailPanelHtml(model) {
  const card = PREVIEW.cardId ? model.hand.find(c => c.id === PREVIEW.cardId) : null;
  if (!card) {
    return `<section class="bd-panel">
      <div class="bd-sechead">训练卡详情</div>
      <p class="bd-muted">悬停 / 点选一张训练卡查看：训练内容、持续时间（推进天数）、属性收益、来源与品质。</p>
    </section>`;
  }
  const q = qMeta(card.quality);
  return `<section class="bd-panel bd-panel--card">
    <div class="bd-sechead">训练卡详情 <em>${esc(q.name)}</em></div>
    <div class="bd-detail">
      <div class="bd-detail-dur">
        <span class="bd-detail-dur-k">训练持续时间</span>
        <span class="bd-detail-dur-v"><b>${card.steps}</b><i>天</i></span>
        <span class="bd-detail-dur-note">${card.steps === 0 ? '不移动，只结算效果' : `选择后棋子前进 ${card.steps} 格`}</span>
      </div>
      <div class="bd-detail-main">
        <div class="bd-detail-name"><b>${esc(card.name)}</b>${qualityBadge(card.quality)}</div>
        <div class="bd-detail-src">${sourceIcon(card.source)} ${esc(card.source)}</div>
        <div class="bd-detail-row"><span>训练内容</span><b>${esc(card.content || '—')}</b></div>
        ${card.focus.length ? `<div class="bd-detail-row"><span>训练重点</span><b>${card.focus.map(k => esc(STAT_LABEL[k])).join(' / ')}</b></div>` : ''}
        <ul class="bd-detail-eff">${card.effectLines.map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('') || '<li class="is-none">无直接属性收益</li>'}</ul>
        ${card.totalLines.length ? `<div class="bd-detail-total"><span>合计收益</span>${card.totalLines.map(l => `<em class="${lineSignClass(l)}">${esc(l)}</em>`).join('')}</div>` : ''}
        ${card.desc ? `<p class="bd-detail-desc">${esc(card.desc)}</p>` : ''}
        <button type="button" class="btn btn-sm btn-primary bd-detail-play" data-bd-play="${esc(card.id)}" ${model.canPlay ? '' : 'disabled'}>执行此训练 ▶</button>
      </div>
    </div>
  </section>`;
}

function historyPanelHtml(model) {
  const list = arr(model.history).slice(-8).reverse();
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
  const lines = arr(ev.effectLines).map(String);
  const report = ev.report && typeof ev.report === 'object' ? ev.report : null;
  return `<section class="bd-panel bd-panel--start">
    <div class="bd-sechead">周初事件 <em>DAY1 已结算</em></div>
    <div class="bd-result">
      <div class="bd-result-head"><b>${esc(ev.title || '周初事件')}</b></div>
      ${ev.desc ? `<p class="bd-preview-desc">${esc(ev.desc)}</p>` : ''}
      <ul class="bd-result-eff">${lines.map(l => `<li class="${lineSignClass(l)}">${esc(l)}</li>`).join('') || (report ? '' : '<li class="is-none">无额外效果</li>')}</ul>
    </div>
  </section>`;
}

function pendingEventsPanelHtml(model) {
  const list = arr(model.pendingEvents);
  if (!list.length) return '';
  return `<section class="bd-panel bd-panel--events">
    <div class="bd-sechead">本周落格事件 <em>${list.length} 件待确认</em></div>
    <ul class="bd-result-events">${list.slice(0, 6).map(e => `<li>
      <b>${esc(e.title || e.cardName || tileMeta(e.type).label)}</b>
      <span>${esc(e.text || e.desc || '')}</span>
    </li>`).join('')}</ul>
  </section>`;
}

function sideHtml(model) {
  return `<aside class="bd-side" aria-label="本周事件与结算">
    ${fixedPanelHtml(model)}
    ${startEventPanelHtml(model)}
    ${pendingEventsPanelHtml(model)}
    ${lastPlayPanelHtml(model)}
    ${cardDetailPanelHtml(model)}
    ${historyPanelHtml(model)}
  </aside>`;
}

/* ============================================================
 * 主渲染
 * ========================================================== */
export function renderBoard(state, actions = {}) {
  const model = boardModel(state);
  if (!model) return '<div class="bd-board bd-board--empty">训练盘尚未生成（boardSummary 不可用）。</div>';
  // boardSummary.lastPlay：刷新页面后也能看到上一次落格结算（board.lastPlay 跨周清空）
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
  // 预览的卡若已不在手牌（被打出），清空预览
  if (PREVIEW.cardId && !model.hand.some(c => c.id === PREVIEW.cardId)) {
    PREVIEW = { cardId: null, data: null, at: 0 };
  }
  const battleBtn = actions && actions.startBattle ? ' data-bd-has-battle="1"' : '';
  return `<section class="bd-board" data-bd-board data-bd-mode="${demoEnabled() ? 'demo' : 'real'}"${battleBtn}>
    ${headHtml(model)}
    <div class="bd-main">
      <div class="bd-main-col">
        ${focusBarHtml(model)}
        ${trackHtml(model)}
        <div class="bd-preview" data-bd-preview aria-live="polite">${previewHtml(model)}</div>
        ${handHtml(model)}
      </div>
      ${sideHtml(model)}
    </div>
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
  const touchMode = () => lastPointerType === 'touch';

  const showPreview = cardId => {
    const data = apiPreview(state, cardId);
    if (!data) return;
    PREVIEW = { cardId, data, at: Date.now() };
    paintPreview(root, state);
  };
  const clearPreview = () => {
    if (!PREVIEW.cardId) return;
    PREVIEW = { cardId: null, data: null, at: 0 };
    paintPreview(root, state);
  };

  const paintPreview = () => {
    const model = boardModel(state);
    if (!model) return;
    const zone = root.querySelector('[data-bd-preview]');
    if (zone) zone.innerHTML = PREVIEW.cardId ? previewHtml(model) : previewIdleHtml(model);
    // 卡面预览态
    root.querySelectorAll('[data-bd-card]').forEach(el => el.classList.toggle('is-preview', el.getAttribute('data-bd-card') === PREVIEW.cardId));
    // 路径高亮
    root.querySelectorAll('[data-bd-day]').forEach(el => el.classList.remove('is-path', 'is-path-land'));
    const data = PREVIEW.data;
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
    // 详情面板同步
    const side = root.querySelector('.bd-side');
    if (side) side.innerHTML = (() => {
      const m = boardModel(state);
      return m ? fixedPanelHtml(m) + startEventPanelHtml(m) + pendingEventsPanelHtml(m) + lastPlayPanelHtml(m) + cardDetailPanelHtml(m) + historyPanelHtml(m) : '';
    })();
  };

  const play = cardId => {
    if (root.dataset.animating === '1') return;
    const model = boardModel(state);
    if (!model) { toastFor(actions, '训练盘未生成', 'warn'); return; }
    const card = model.hand.find(c => c.id === cardId);
    if (!card) { toastFor(actions, '手牌中没有这张训练卡', 'warn'); return; }
    if (!model.canPlay) {
      toastFor(actions, model.battleDue ? '固定战斗待出击，无法继续训练' : '本周日程已结束，请推进一周', 'warn');
      return;
    }
    if (model.legacy) {
      toastFor(actions, '旧版训练盘：请点击格子选择训练（新版手牌逻辑升级中）', 'info');
      return;
    }
    emitCardCast(root, cardId);
    const before = { day: model.day, year: model.year, week: model.week };
    // 优先直接调用 board.playCard（保证棋子动画由 UI 掌控节拍）；
    // 旧逻辑未导出 playCard 时才回退 actions.playBoardCard。
    const result = (demoEnabled() || isFn(Board.playCard))
      ? apiPlay(state, cardId)
      : (actions && isFn(actions.playBoardCard) ? actions.playBoardCard(cardId) : apiPlay(state, cardId));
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
    const weekResult = result.weekResult || ((result.cards && result.cards.weekResult) || null);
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
    PREVIEW = { cardId: null, data: null, at: 0 };
    animatePlay(root, model, path, landing, moved, () => {
      if (root.isConnected) {
        root.dataset.animating = '';
        root.classList.remove('is-animating');
      }
      const landingTitle = landing ? (landing.title || tileMeta(landing.type).label) : '不移动';
      const effLine = LAST_PLAY.efficiency > 1 ? ` · 下一张训练卡效率 ×${num(LAST_PLAY.efficiency).toFixed(2)}` : '';
      if (moved > 0) toastFor(actions, `训练「${card.name}」推进 ${moved} 天，落格 DAY${num(landing.day)}「${landingTitle}」${effLine}`, 'success');
      else toastFor(actions, `使用「${card.name}」：${(effectLinesOf(card)[0] || '效果已结算')}`, 'success');
      // app.js 钩子：周结算事件 / 战斗确认 / 存档（可选）
      if (actions && isFn(actions.handleBoardPlayResult)) {
        try { actions.handleBoardPlayResult(result, { card, board: boardModel(state) }); } catch (err) { console.warn('[board-ui] handleBoardPlayResult', err); }
      }
      rerenderFor(root, state, actions);
      if (LAST_PLAY.battleDue && actions && isFn(actions.startBattle)) {
        // 战斗确认交给 app 的流程（战斗周 day7 固定大格）：这里只提示，不自动开战
        toastFor(actions, '固定战斗待出击：点右侧「出击」或底部推进按钮进入战斗', 'battle');
      }
    });
  };

  const advanceWeek = () => {
    if (demoEnabled()) {
      const st = ensureDemo();
      demoAdvanceWeek(st);
      LAST_PLAY = { year: st.year, week: st.week, cardName: '系统自动训练', moved: 0, landing: null, events: [], efficiency: st.efficiency, weekEnded: true, weekResult: null, at: Date.now() };
      toastFor(actions, '已推进一周（演示）', 'info');
      rerenderFor(root, state, actions);
      return;
    }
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

  const onPointerDown = ev => { lastPointerType = (ev && ev.pointerType) || 'mouse'; };
  const onPointerOver = ev => {
    if ((ev && ev.pointerType) === 'touch') return; // 触屏用点击预览
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (!cardEl) return;
    const id = cardEl.getAttribute('data-bd-card');
    if (!id || id === PREVIEW.cardId) return;
    showPreview(id);
  };
  const onPointerOut = ev => {
    if ((ev && ev.pointerType) === 'touch') return;
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (!cardEl) return;
    const to = ev.relatedTarget;
    if (to && cardEl.contains && cardEl.contains(to)) return;
    // 移到另一张卡时由 pointerover 接管；移出卡片则清空
    const nextCard = to && to.closest ? to.closest('[data-bd-card]') : null;
    if (nextCard) return;
    clearPreview();
  };

  const onClick = ev => {
    const target = ev.target && ev.target.closest ? ev.target : null;
    if (!target) return;
    const playBtn = target.closest('[data-bd-play]');
    if (playBtn) { ev.preventDefault(); play(playBtn.getAttribute('data-bd-play')); return; }
    const cardEl = target.closest('[data-bd-card]');
    if (cardEl) {
      ev.preventDefault();
      const id = cardEl.getAttribute('data-bd-card');
      if (!id) return;
      const model = boardModel(state);
      if (!model || model.legacy) { play(id); return; }
      if (!model.canPlay) { play(id); return; }
      if (touchMode()) {
        if (PREVIEW.cardId !== id) { showPreview(id); toastFor(actions, '已预览：再点一次执行这张训练卡', 'info'); return; }
        play(id); return;
      }
      play(id);
      return;
    }
    const focusEl = target.closest('[data-bd-focus]');
    if (focusEl) { ev.preventDefault(); toggleFocus(focusEl.getAttribute('data-bd-focus')); return; }
    const tileEl = target.closest('[data-bd-day]');
    if (tileEl) {
      ev.preventDefault();
      const day = num(tileEl.getAttribute('data-bd-day'));
      const model = boardModel(state);
      if (!model) return;
      if (model.legacy && isFn(Board.selectTile)) {
        const id = (model.tiles[day - 1] && model.raw.tiles && model.raw.tiles[day - 1] && model.raw.tiles[day - 1].id) || null;
        if (id) {
          const r = tryCall(() => Board.selectTile(state, id), null);
          toastFor(actions, r && r.ok ? `已选择「${r.tile && r.tile.title || model.tiles[day - 1].title}」` : ((r && r.reason) || '无法选择'), r && r.ok ? 'success' : 'warn');
          rerenderFor(root, state, actions);
        }
        return;
      }
      const zone = root.querySelector('[data-bd-preview]');
      if (zone) zone.innerHTML = tileDetailHtml(model, day);
      return;
    }
    const closeBtn = target.closest('[data-bd-close-preview]');
    if (closeBtn) { ev.preventDefault(); paintPreview(); return; }
    const advanceBtn = target.closest('[data-bd-advance]');
    if (advanceBtn) { ev.preventDefault(); advanceWeek(); return; }
    const battleBtn = target.closest('[data-bd-battle]');
    if (battleBtn) {
      ev.preventDefault();
      if (demoEnabled()) {
        // 演示模式：不启动真实战斗，直接模拟战斗结算并推进一周
        const st = ensureDemo();
        demoAdvanceWeek(st);
        toastFor(actions, '演示：固定战斗结算完成，进入下一周', 'info');
        rerenderFor(root, state, actions);
        return;
      }
      if (actions && isFn(actions.startBattle)) {
        // 战斗周：boardSummary.battleEnemy 是给 createBattle 的敌人模板；battleMission 是日程任务
        const m = boardModel(state);
        const enemy = (m && m.battleEnemy) || (LAST_PLAY && LAST_PLAY.enemy) || null;
        const mission = (m && m.battleMission) || (LAST_PLAY && LAST_PLAY.mission) || null;
        actions.startBattle(enemy || mission || {});
      } else {
        toastFor(actions, '战斗接口未就绪', 'warn');
      }
    }
  };

  const onKeyDown = ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (cardEl) { ev.preventDefault(); play(cardEl.getAttribute('data-bd-card')); }
  };
  const onFocusIn = ev => {
    const cardEl = ev.target && ev.target.closest ? ev.target.closest('[data-bd-card]') : null;
    if (!cardEl) return;
    const id = cardEl.getAttribute('data-bd-card');
    if (id && id !== PREVIEW.cardId) showPreview(id);
  };

  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerout', onPointerOut);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('focusin', onFocusIn);

  return () => {
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('pointerover', onPointerOver);
    root.removeEventListener('pointerout', onPointerOut);
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('focusin', onFocusIn);
  };
}

/* ============================================================
 * 动效：棋子逐日前进 + 落格提示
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
  const lines = effectLinesOf(landing).slice(0, 2);
  return `<span class="bd-landpop" role="status">
    <em>落格 · 前进 ${moved} 天</em>
    <b>DAY${num(landing.day)} ${esc(landing.title || meta.label)}</b>
    <span>${esc((lines[0] || meta.hint || ''))}</span>
  </span>`;
}
function animatePlay(root, model, path, landing, moved, done) {
  // 若 app 侧已重渲染导致节点脱离文档（例如 actions.playBoardCard 自行 render），
  // 不再尝试在旧节点上播放动画，直接收尾（结算仍会通过右侧面板展示）。
  if (root && root.isConnected === false) { setTimeout(done, 200); return; }
  const reduce = reduceMotion();
  if (!root || reduce || moved <= 0 || !arr(path).length) {
    if (root && landing) {
      const el = tileElOf(root, landing.day);
      if (el) { el.classList.add('is-landing'); el.appendChild(landPopEl(landing, Math.max(1, moved))); }
    }
    setTimeout(done, moved > 0 ? 620 : 380);
    return;
  }
  root.dataset.animating = '1';
  root.classList.add('is-animating');
  // 清掉预览态的路径高亮，避免和棋子移动混淆
  root.querySelectorAll('.bd-tile.is-path, .bd-tile.is-path-land').forEach(el => el.classList.remove('is-path', 'is-path-land'));
  const pawn = root.querySelector('.bd-pawn');
  const currentEl = root.querySelector('.bd-tile.is-current');
  if (currentEl) currentEl.classList.remove('is-current');
  const list = arr(path).map(t => num(t.day)).filter(d => d > 0);
  const stepMs = Math.max(120, Math.min(220, Math.round(780 / Math.max(1, list.length))));
  let i = 0;
  const step = () => {
    if (i >= list.length) {
      // 落格
      const landEl = tileElOf(root, landing && landing.day);
      if (landEl) {
        landEl.classList.add('is-landing');
        landEl.appendChild(landPopEl(landing, moved));
      }
      setTimeout(done, 950);
      return;
    }
    const day = list[i];
    const el = tileElOf(root, day);
    if (el) {
      el.classList.add('is-walked');
      el.classList.add('is-current');
      if (pawn) el.appendChild(pawn);
      setTimeout(() => el.classList.remove('is-walked'), 360);
      // 走过的格子给一个“已过”感：动画结束后整体重渲染会统一
    }
    i += 1;
    setTimeout(step, stepMs);
  };
  setTimeout(step, 140);
}
function landPopEl(landing, moved) {
  const wrap = document.createElement('span');
  wrap.innerHTML = landPopHtml(landing, moved);
  return wrap.firstElementChild || wrap;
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
        <span>本周 <b>${tileCount}</b> 格 × 7 天</span>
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
    <div class="bd-mini-head"><b>周训练盘</b><span>${esc(model.date)}</span></div>
    <div class="bd-mini-row"><span>日程</span><b>DAY ${model.day}/${model.days} · 剩余 ${model.remainingDays} 天</b></div>
    <div class="bd-mini-row"><span>手牌</span><b>${model.hand.length}/${model.handSize}</b></div>
    <div class="bd-mini-row"><span>下次训练效率</span><b>×${model.efficiency.toFixed(2)}</b></div>
    ${cards ? `<ul class="bd-mini-cards">${cards}</ul>` : ''}
  </div>`;
}

// 测试/调试钩子（只读 + 演示控制；不写游戏存档）
export function getBoardUiState() {
  return {
    mode: demoEnabled() ? 'demo' : 'real',
    apiReady: isFn(Board.playCard),
    lastPlay: LAST_PLAY,
    previewCardId: PREVIEW.cardId,
    preview: PREVIEW.data
  };
}
export function setBoardDemo(on) {
  try { window.__BOARD_DEMO__ = !!on; } catch (err) { /* ignore */ }
  DEMO.st = null;
  LAST_PLAY = null;
  PREVIEW = { cardId: null, data: null, at: 0 };
}

export const BOARD_VIEW_EXPORTS = Object.freeze([
  'renderBoard', 'bindBoard', 'mountBoard', 'renderBoardFacilityPanel', 'renderBoardMini',
  'boardModel', 'getBoardUiState', 'setBoardDemo'
]);
