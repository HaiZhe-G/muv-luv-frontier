// ============================================================
// js/ui/battle.js — 《Muv-Luv 前线部队》战场交战界面 v3
// BATTLE_REDESIGN v2：集结/对比 → 8 张战术手牌（来源徽章 + 悬停战术简报）
//   → 双方独立掷骰（进攻/防御成功率）→ 双方伤害光束 → 突破推进/受挫/核心打击
//   → 战线态势图（真实战场美术：战场照片 + 地貌/烟雾/光束叠层 + 五段战线）
//   → 结算。
// 中央「战线态势图」不再使用战术屏/雷达风：底图为战场照片
//   （battle1 / battle2 / base / hive，按年份与战线切换），上叠天空、尘土、
//   山脊剪影、战场烟柱、战术机/BETA 剪影与双方突入梯队标记。
// 接口保持：renderBattle(root,state,battle,actions) / openBattleModal /
//   closeBattleModal / default；只读 battle.pending.compare / atkDraw / defDraw /
//   atkCards / defCards / hand 与 battle.last / result。
// actions：{ step(cardId)->{done,result}|null, finish(result), auto(), pickCard() }。
// 只依赖 js/core/util.js、js/data/assets.js、js/data/fronts.js 与
// js/sim/battle.js 的只读常量。
// ============================================================
import { escapeHtml, clamp, seatLabel } from '../core/util.js';
import { mechaArt, betaArt, pilotPortrait, scene } from '../data/assets.js';
import { fronts } from '../data/fronts.js';
import { SPECIAL_META, OUTCOME_LABEL, BATTLE_CONST } from '../sim/battle.js';

/* global document, window */

const CSS_ID = 'btv-css';
const CSS_HREF = 'css/battle.css';
const MAX_AUTO_STEPS = 400;

const SIDE_CN = { player: '我方', enemy: 'BETA' };
const PHASE_CN = { first: '先手阶段', second: '后手阶段' };
const OUTCOME_CN = OUTCOME_LABEL;
const OUTCOME_CLASS = { breakthrough: 'breakthrough', countered: 'countered', clash: 'clash', disengage: 'disengage' };
const STAT_LABEL = {
  ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程',
  SNS: '索敌', CMD: '指挥力', EXE: '执行力', TL: '战术等级',
};
const STAT_SHORT = { ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行', TL: '战术' };
const FAMILY_LABEL = {
  CHG: '突进', FIR: '火力压制', SNP: '点杀', REC: '侦察索敌', GRD: '阵形拦截', C2: '指挥支援', SPC: '特殊',
  ASSAULT: '突进', FIRE: '火力压制', SNIPE: '点杀', GUARD: '阵形拦截', RECON: '侦察索敌', MOB: '机动',
};
const SOURCE_CLASS = { '装备': 'equip', '职阶': 'role', '通用': 'gen' };
const ROMAN = ['', 'I', 'II', 'III', 'IV'];

// 五段战线：我方防线 → 接触线 → 敌方前沿 → 敌方纵深 → 敌方核心
const MAP_NODES = [
  { key: 'mine', label: '我方防线', sub: '战壕与据点', x: 12 },
  { key: 'contact', label: '接触线', sub: '交火地带', x: 32 },
  { key: 'front', label: '敌方前沿', sub: '焦土与残骸', x: 52 },
  { key: 'depth', label: '敌方纵深', sub: '巢穴前哨', x: 72 },
  { key: 'core', label: '敌方核心', sub: '母巢中枢', x: 90 },
];
// 战场剪影站位（百分比：left / bottom）
const PLAYER_FIELD_POS = [[13, 13, 1.05], [24, 20, 0.85], [34, 15, 1.12], [8, 23, 0.78]];
const ENEMY_FIELD_POS = [[87, 12, 1.0], [76, 19, 0.88], [66, 15, 1.14], [92, 23, 0.78]];
const TRACERS = [
  { l: 27, t: 47, w: 17, r: -7, d: 0 },
  { l: 30, t: 57, w: 21, r: -4, d: 1.25 },
  { l: 22, t: 40, w: 15, r: -10, d: 2.15 },
  { l: 35, t: 52, w: 19, r: -5, d: 2.85 },
];
const LOG_CLASS = {
  start: 'blue', draw: 'muted', compare: 'blue', cards: 'blue', calc: 'muted', roll: 'blue',
  damage: 'orange', hit: 'muted', setback: 'red', breakthrough: 'green', advance: 'green',
  core: 'orange', crash: 'red', hp: 'muted', deploy: 'green', phase: 'blue', round: 'blue',
  collapse: 'red', heal: 'green', result: 'gold',
};

let active = null;

// ---------- 基础工具 ----------
function esc(s) { return escapeHtml(s == null ? '' : String(s)); }
function pct1(v) { const n = Math.round((Number(v) || 0) * 1000) / 10; return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`; }
function pct0(v) { return `${(clamp(Number(v) || 0, 0, 1) * 100).toFixed(1)}%`; }
function roman(n) { return ROMAN[clamp(Number(n) || 0, 0, 4)]; }
// 引擎日志中的缩写统一成中文（只影响界面展示，不改引擎数据）
function cnLog(text) {
  return String(text == null ? '' : text)
    .replace(/\bCMD\b/g, '指挥')
    .replace(/\bHP\b/g, '战力')
    .replace(/\bTL\b/g, '战术等级')
    .replace(/\bW(\d{1,2})\b/g, '第 $1 周')
    .replace(/\bP([1-9])\b\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID; link.rel = 'stylesheet'; link.href = CSS_HREF;
  document.head.appendChild(link);
}
function reducedMotion() {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
}
function unitArt(u) {
  if (!u) return mechaArt('F-4');
  return u.side === 'enemy' ? betaArt(u.chassisId) : mechaArt(u.chassisId || 'F-4');
}
function unitPortrait(u) {
  if (!u || u.side === 'enemy') return null;
  const pilot = u.pilot || { id: u.pilotId || u.id, name: u.pilotName || u.name, gender: 'F' };
  try { return pilotPortrait(pilot); } catch (e) { return pilotPortrait({ id: u.id, name: u.name, gender: 'F' }); }
}
function unitName(u) { return (u && u.present) ? (u.name || '单位') : '空席'; }
function seatCN(seat) { if (!seat) return ''; try { return seatLabel(seat) || seat; } catch (e) { return seat; } }
function unitSeat(u) {
  if (!u) return '';
  if (u.label) return u.label;
  if (u.seat) return seatCN(u.seat);
  return u.reserveIndex >= 0 ? `预备 ${u.reserveIndex + 1}` : '';
}
function hpPct(hp, maxHp) { return maxHp > 0 ? clamp((hp / maxHp) * 100, 0, 100) : 0; }
function sideCounts(battle) {
  const out = {};
  for (const side of ['player', 'enemy']) {
    let alive = 0, hp = 0, maxHp = 0;
    for (const u of battle.units[side]) {
      if (!u || !u.present) continue;
      if (u.alive && u.hp > 0) { alive++; hp += Math.max(0, u.hp); maxHp += Math.max(0, u.maxHp); }
    }
    out[side] = { alive, hp, maxHp };
  }
  return out;
}
function frontInfo(battle) {
  const id = battle && battle.frontId;
  try {
    const f = (fronts || []).find(x => x && x.id === id);
    if (f) return f;
  } catch (e) { /* ignore */ }
  return { id: id || '', name: id ? `战线 ${id}` : '未标注战线', intensity: 0 };
}
function cardBoost(card) {
  const b = card && card.boost;
  if (!b) return null;
  let stat = card.primary || 'ACC', val = 1;
  if (typeof b === 'object' && typeof b.stat === 'string') { stat = b.stat; val = Number(b.val) || 1; }
  else if (typeof b === 'object') { const k = Object.keys(b)[0]; if (k) { stat = k; val = Number(b[k]) || 1; } }
  return { stat, label: stat === 'TL' ? '战术等级' : (STAT_LABEL[stat] || stat), val };
}
// 手牌快速加值：基础加成 / 成功率变化 / 伤害倍率
function cardQuickChips(card) {
  const out = [];
  const b = cardBoost(card);
  if (b && b.val) out.push({ text: `${b.label} ${b.val > 0 ? '+' : ''}${b.val}`, tone: b.val > 0 ? 'up' : 'down' });
  const m = (card.preview && card.preview.mods) || {};
  if (m.atkChance) out.push({ text: `进攻 ${pct1(m.atkChance)}`, tone: m.atkChance > 0 ? 'up' : 'down' });
  if (m.defChance) out.push({ text: `防御 ${pct1(m.defChance)}`, tone: m.defChance > 0 ? 'up' : 'down' });
  if (m.dmgAtk && m.dmgAtk !== 1) out.push({ text: `伤害 ×${m.dmgAtk}`, tone: m.dmgAtk > 1 ? 'up' : 'down' });
  if (m.dmgDef && m.dmgDef !== 1) out.push({ text: `反击 ×${m.dmgDef}`, tone: m.dmgDef > 1 ? 'up' : 'down' });
  if (!out.length) out.push({ text: '基础战术 · 无额外加成', tone: '' });
  return out;
}
function previewRows(card) {
  const pv = card && card.preview;
  if (!pv || !pv.mods) return { stats: [], chances: [], dmg: [] };
  const m = pv.mods;
  const stats = [];
  for (const k of ['A1', 'D1', 'A2', 'D2']) {
    if (m[k]) stats.push({ k, label: `${k} ${k[0] === 'A' ? '进攻' : '防御'}${k[1] === '1' ? '命中' : '火力'}`, val: m[k] });
  }
  if (m.TL) stats.push({ k: 'TL', label: '战术等级', val: m.TL });
  const chances = [];
  chances.push({ k: 'atkChance', label: '进攻成功率', val: m.atkChance || 0 });
  chances.push({ k: 'defChance', label: '防御成功率', val: m.defChance || 0 });
  const dmg = [];
  if (m.dmgAtk && m.dmgAtk !== 1) dmg.push({ k: 'dmgAtk', label: '进攻伤害', val: `×${m.dmgAtk}` });
  if (m.dmgDef && m.dmgDef !== 1) dmg.push({ k: 'dmgDef', label: '反击伤害', val: `×${m.dmgDef}` });
  return { stats, chances, dmg };
}

// ---------- 控制器 ----------
function makeUI(root, state, battle, actions) {
  return {
    root, state, battle, actions: actions || {},
    busy: false, auto: false, autoStop: false, autoStartedAt: 0,
    closed: false, fast: false, handOpen: false,
    pendingKey: '', timers: new Set(), resolvers: new Map(),
    tip: null, baseCompare: null,
  };
}
function wait(ui, ms) {
  if (reducedMotion()) ms = Math.min(ms, 40);
  if (ui.closed) return Promise.resolve();
  return new Promise(resolve => {
    const id = setTimeout(() => { ui.timers.delete(id); ui.resolvers.delete(id); resolve(); }, Math.max(0, ms));
    ui.timers.add(id); ui.resolvers.set(id, resolve);
  });
}
function clearTimers(ui) {
  for (const id of Array.from(ui.timers)) {
    clearTimeout(id);
    const r = ui.resolvers.get(id);
    if (r) { try { r(); } catch (e) { /* ignore */ } }
  }
  ui.timers.clear(); ui.resolvers.clear();
}
function pendingKey(battle) {
  const p = battle.pending;
  if (!p) return '';
  return `${battle.round}:${battle.phase}:${battle.pitch}:${p.atkSide}`;
}
function syncBriefingState(ui) {
  const key = pendingKey(ui.battle);
  if (key && key !== ui.pendingKey) { ui.pendingKey = key; ui.handOpen = false; }
  if (!ui.battle.pending) ui.handOpen = false;
}
function noContact(pending) {
  if (!pending || !pending.compare) return false;
  return (pending.compare.atkCount | 0) === 0 || (pending.compare.defCount | 0) === 0;
}

// ---------- 渲染：单位 ----------
function renderUnitTags(u) {
  const tags = [];
  if (u.runner) tags.push(`<span class="btv-tag gold">突入 ${roman(u.runner)}</span>`);
  if (u.present && u.alive && u.adapt > 0) tags.push('<span class="btv-tag">适配期</span>');
  if (u.destroyed || !u.alive) {
    tags.push(`<span class="btv-tag red">损毁${u.pilotOutcome ? '·' + esc(u.pilotOutcome) : ''}</span>`);
  } else if (u.maxHp > 0 && u.hp / u.maxHp < 0.35) {
    tags.push('<span class="btv-tag orange">重创</span>');
  }
  return tags.length ? `<div class="btv-unit-tags">${tags.join('')}</div>` : '';
}
function renderFieldUnit(u, side, vanguardSet) {
  if (!u) return '';
  const isEnemy = side === 'enemy';
  const destroyed = !u.present || u.destroyed || !u.alive;
  const cls = ['btv-unit', isEnemy ? 'beta' : 'my'];
  if (!u.present) cls.push('empty');
  if (u.present && (u.destroyed || !u.alive)) cls.push('destroyed');
  if (u.runner) cls.push('runner');
  if (vanguardSet && u.id && vanguardSet.has(u.id)) cls.push('vanguard');
  else if (vanguardSet && u.present && u.alive) cls.push('spectate');
  const hp = Math.max(0, Math.round(u.hp || 0));
  const maxHp = Math.max(0, Math.round(u.maxHp || 0));
  const width = destroyed ? 0 : hpPct(hp, maxHp);
  const art = u.present ? unitArt(u) : '';
  const portrait = !isEnemy && u.present ? unitPortrait(u) : null;
  const tier = isEnemy && u.tier != null && u.present ? `<span class="btv-badge-tier">${Number(u.tier) + 1} 级</span>` : '';
  const seatLine = isEnemy ? '集群' : unitSeat(u);
  const sub = u.sub && u.sub !== u.name ? `<small>${esc(u.sub)}</small>` : '';
  const hpText = destroyed ? (u.present ? '损毁' : '—') : `${hp}/${maxHp}`;
  return `<div class="${cls.join(' ')}" data-uid="${esc(u.id || '')}" data-side="${side}" title="${esc(unitName(u) + ' · ' + unitSeat(u))}">
    <div class="btv-unit-art">
      ${u.present ? `<img class="btv-mech" src="${art}" alt="">` : '<div class="btv-empty-mark">缺编</div>'}
      ${portrait ? `<img class="btv-portrait" src="${portrait}" alt="">` : ''}
      ${tier}
      ${renderUnitTags(u)}
    </div>
    <div class="btv-unit-meta">
      <div class="btv-unit-seat">${esc(seatLine)}</div>
      <div class="btv-unit-name">${esc(unitName(u))} ${sub}</div>
      <div class="btv-unit-hprow">
        <div class="btv-hpbar"><i style="width:${width}%"></i></div>
        <span class="btv-hpnum">${hpText}</span>
      </div>
    </div>
  </div>`;
}
function renderReserveUnit(u) {
  if (!u) return '';
  const cls = ['btv-res-unit'];
  if (!u.present) cls.push('deployed');
  else if (u.destroyed || !u.alive) cls.push('destroyed');
  return `<div class="${cls.join(' ')}" data-uid="${esc(u.id || '')}" title="${esc(unitName(u))}">
    ${u.present ? `<img src="${unitArt(u)}" alt="">` : '<span class="btv-res-blank"></span>'}
    <span class="btv-res-info"><span>预备 ${u.reserveIndex >= 0 ? u.reserveIndex + 1 : ''}</span><b>${u.present ? esc(unitName(u)) : '空'}</b></span>
  </div>`;
}
function vanguardOf(battle, side) {
  const p = battle.pending;
  if (!p) return new Set();
  const draw = p.atkSide === side ? p.atkDraw : p.defDraw;
  if (!draw || !draw.draws) return new Set();
  return new Set(draw.draws.filter(d => d.unit).map(d => d.unit.id));
}
function renderSidePanel(ui, side) {
  const b = ui.battle;
  const c = sideCounts(b)[side];
  const isEnemy = side === 'enemy';
  const units = b.units[side] || [];
  const vanguard = vanguardOf(b, side);
  const hpVal = c.maxHp > 0 ? (c.hp / c.maxHp) * 100 : 0;
  return `<section class="btv-side ${isEnemy ? 'beta' : 'my'}">
    <div class="btv-side-head">
      <b>${isEnemy ? 'BETA 集群' : '我方部队'}</b>
      <span class="btv-side-stat">${c.alive}/12 在队</span>
      <span class="btv-flex"></span>
      <span class="btv-side-stat">战力 ${Math.round(c.hp)}/${Math.round(c.maxHp)}</span>
    </div>
    <div class="btv-squad">${units.slice(0, 9).map(u => renderFieldUnit(u, side, vanguard)).join('')}</div>
    <div class="btv-hpbar ${isEnemy ? 'beta' : ''}"><i style="width:${hpVal}%"></i></div>
    <div class="btv-reserves">
      <div class="btv-reserves-label">预备队 · ${units.slice(9, 12).filter(u => u && u.present && u.alive).length}/3</div>
      <div class="btv-reserve-row">${units.slice(9, 12).map(u => renderReserveUnit(u)).join('')}</div>
    </div>
  </section>`;
}

// ---------- 渲染：战况板 ----------
function lastOutcomeChip(battle) {
  const last = battle && battle.last;
  if (!last) return '<span class="btv-chip">等待首次交火</span>';
  const dmg = (last.damageEvents || []).reduce((s, e) => s + (e.dmg || 0) + (e.transfer ? e.transfer.dmg : 0), 0);
  const oc = OUTCOME_CLASS[last.outcome] || '';
  return `<span class="btv-chip last ${oc}">上次交火 ${esc(OUTCOME_CN[last.outcome] || '')} · 伤害 ${Math.round(dmg)}</span>`;
}
function renderWarboard(ui) {
  const b = ui.battle;
  const counts = sideCounts(b);
  const atkSide = b.pending ? b.pending.atkSide : b.attackerSide;
  const compare = b.pending ? b.pending.compare : null;
  const dots = [0, 1, 2].map(i => `<span class="btv-break-dot ${i < (b.breaks || 0) ? 'on' : ''}"></span>`).join('');
  const myPct = counts.player.maxHp > 0 ? counts.player.hp / counts.player.maxHp * 100 : 0;
  const enPct = counts.enemy.maxHp > 0 ? counts.enemy.hp / counts.enemy.maxHp * 100 : 0;
  const atkChip = compare ? `<span class="btv-chip atk">进攻成功率 <b>${pct0(compare.atkChance)}</b></span>` : '';
  const defChip = compare ? `<span class="btv-chip def">防御成功率 <b>${pct0(compare.defChance)}</b></span>` : '';
  const emptyNow = b.pending && noContact(b.pending);
  const chips = emptyNow
    ? '<span class="btv-chip off">接触中断 · 等待重新调度</span><span class="btv-chip">本交火无接触</span>'
    : `${atkChip}${defChip}<span class="btv-chip">双方独立掷骰</span>`;
  return `<header class="btv-top">
    <div class="btv-warboard">
      <div class="btv-flag my">
        <div class="btv-flag-main"><div>我方 <span class="btv-flag-sub">UN 混成部队</span></div></div>
        <div class="btv-flag-hp"><div class="btv-hpbar"><i style="width:${myPct}%"></i></div></div>
        <div class="btv-flag-num">${counts.player.alive}</div>
      </div>
      <div class="btv-war-mid">
        <div class="btv-war-title">第 ${b.round} 回合<span class="btv-phase ${b.phase === 'second' ? 'second' : ''}">${PHASE_CN[b.phase] || ''} · ${SIDE_CN[atkSide] || ''} 进攻</span></div>
        <div class="btv-war-meta">
          <span class="btv-breaks">受挫 ${dots}</span>
          <span>交火 <b>${(b.pitch || 0) + 1}</b></span>
          <span>先手 <b>${SIDE_CN[b.firstSide] || '—'}</b></span>
          <span>突入单位 <b>${(b.runners.player || []).length + (b.runners.enemy || []).length}</b></span>
          ${ui.auto ? '<span class="btv-chip auto">自动交战进行中</span>' : ''}
        </div>
        <div class="btv-chance-chips">${chips}</div>
      </div>
      <div class="btv-flag beta">
        <div class="btv-flag-num">${counts.enemy.alive}</div>
        <div class="btv-flag-hp"><div class="btv-hpbar beta"><i style="width:${enPct}%"></i></div></div>
        <div class="btv-flag-main" style="text-align:right"><div>BETA <span class="btv-flag-sub">集团军</span></div></div>
      </div>
    </div>
    <button class="btv-close" id="btv-close" title="收起界面（战斗保留）">×</button>
  </header>`;
}

// ---------- 渲染：集结/对比条 ----------
function cmpCell(key, label, value, cls) {
  return `<div class="btv-cmp-cell ${cls || ''}" data-cmp="${key}"><div class="k">${label}</div><div class="v" data-cmp-val="${key}">${value}</div></div>`;
}
function renderCompare(ui) {
  const b = ui.battle;
  const p = b.pending;
  if (!p || !p.compare) return '';
  const c = p.compare;
  const atk = (c.atkChance * 100).toFixed(1);
  const def = (c.defChance * 100).toFixed(1);
  const empty = noContact(p);
  return `<div class="btv-compare ${empty ? 'no-contact' : ''}" id="btv-compare">
    <div class="btv-compare-head">
      <b>集结与对比</b>
      <span>第 ${b.round} 回合 · ${PHASE_CN[b.phase] || ''} · 第 ${b.pitch + 1} 次交火</span>
      <span class="btv-flex"></span>
      <span>进攻方 ${SIDE_CN[p.atkSide]}</span>
    </div>
    <div class="btv-cmp-grid">
      ${cmpCell('A1', 'A1 进攻', c.A1.toFixed(2), 'atk')}
      ${cmpCell('D1', 'D1 防御', c.D1.toFixed(2), 'def')}
      ${cmpCell('A2', 'A2 火力', c.A2.toFixed(2), 'atk')}
      ${cmpCell('D2', 'D2 防御', c.D2.toFixed(2), 'def')}
      ${cmpCell('cmdDiff', '指挥差', `${c.cmdDiff >= 0 ? '+' : ''}${c.cmdDiff}`)}
      ${cmpCell('count', '参战', `${c.atkCount}/${c.defCount}`)}
    </div>
    ${empty
      ? `<div class="btv-chance-bars off"><div class="btv-chance atk"><div class="btv-chance-label"><span>进攻成功率</span><b>——</b></div></div><div class="btv-chance def"><div class="btv-chance-label"><span>防御成功率</span><b>——</b></div></div></div>
         <div class="btv-no-contact">接触中断 · 本交火未抽调出可用单位，战场重新调度中</div>`
      : `<div class="btv-chance-bars">
          <div class="btv-chance atk" data-chance-side="atk">
            <div class="btv-chance-label"><span>进攻成功率</span><b data-chance-val="atk">${atk}%</b></div>
            <div class="btv-hpbar"><i data-chance-bar="atk" style="width:${atk}%"></i></div>
            <div class="btv-dice-chips" data-dice="atk"></div>
          </div>
          <div class="btv-chance def" data-chance-side="def">
            <div class="btv-chance-label"><span>防御成功率</span><b data-chance-val="def">${def}%</b></div>
            <div class="btv-hpbar"><i data-chance-bar="def" style="width:${def}%"></i></div>
            <div class="btv-dice-chips" data-dice="def"></div>
          </div>
        </div>`}
    <div class="btv-compare-foot"><span class="btv-cmp-last">${lastOutcomeChip(b)}</span><span class="btv-cmp-hint">悬停手牌：预览战术对成功率的影响</span></div>
  </div>`;
}

// ---------- 渲染：战线态势图（真实战场美术） ----------
function mapScene(ui) {
  const b = ui.battle;
  const year = (b.createdAt && b.createdAt.year) || 1974;
  const front = b.frontId || '';
  if (front === 'FR-08') return scene('hive');
  if (front === 'FR-04' || front === 'FR-07') return scene('battle2');
  if (front === 'FR-02' || front === 'FR-06' || front === 'FR-05') return scene('base');
  if (front === 'FR-01' || front === 'FR-03') return scene('battle1');
  return year >= 1990 ? scene('battle2') : scene('battle1');
}
function mapAtmosClass(ui) {
  const front = ui.battle.frontId || '';
  if (front === 'FR-02' || front === 'FR-06') return 'dust';
  if (front === 'FR-05') return 'snow';
  if (front === 'FR-01' || front === 'FR-03') return 'burning';
  if (front === 'FR-04' || front === 'FR-07') return 'coastal';
  return 'burning';
}
function reachedNodes(battle) {
  const set = new Set();
  const playerPath = ['', 'contact', 'front', 'depth'];
  const enemyPath = ['', 'contact', 'mine', 'mine'];
  for (const side of ['player', 'enemy']) {
    const path = side === 'player' ? playerPath : enemyPath;
    for (const r of (battle.runners && battle.runners[side]) || []) {
      const st = clamp(Number(r.stage) || 1, 1, 3);
      set.add(path[st] || 'core');
    }
  }
  return set;
}
function markerPosition(side, stage) {
  const table = side === 'player'
    ? { 1: 32, 2: 52, 3: 72 }
    : { 1: 32, 2: 14, 3: 5 };
  return table[stage] != null ? table[stage] : (side === 'player' ? 92 : 3);
}
function renderMapMarkers(ui, side) {
  const b = ui.battle;
  const list = (b.runners && b.runners[side]) || [];
  return list.map((r, i) => {
    const u = (b.units[side] || []).find(x => x && x.id === r.unitId) || null;
    const stage = clamp(Number(r.stage) || 1, 1, 3);
    const pos = markerPosition(side, stage);
    const isEnemy = side === 'enemy';
    const img = isEnemy ? betaArt(u ? u.chassisId : 'BETA-SOLDIER') : (u ? unitPortrait(u) : null);
    const name = (u && u.name) || (r && r.name) || '突入单位';
    const top = 50 + ((i % 3) - 1) * 26;
    return `<div class="btv-adv-marker ${isEnemy ? 'enemy' : ''}" data-uid="${esc(r.unitId)}" style="left:${pos}%;top:${top}%">
      <span class="btv-adv-stage">${roman(stage)}</span>
      <div class="btv-adv-avatar"><img src="${img || mechaArt('F-4')}" alt=""></div>
      <span class="btv-adv-name">${esc(name)}</span>
    </div>`;
  }).join('');
}
function fieldSilhouettes(ui) {
  const b = ui.battle;
  const playerAlive = (b.units.player || []).filter(u => u && u.present && u.alive);
  const enemyAlive = (b.units.enemy || []).filter(u => u && u.present && u.alive);
  const p = Math.min(PLAYER_FIELD_POS.length, Math.max(2, Math.min(4, playerAlive.length)));
  const e = Math.min(ENEMY_FIELD_POS.length, Math.max(2, Math.min(4, enemyAlive.length)));
  const pHtml = playerAlive.slice(0, p).map((u, i) => {
    const [left, bottom, scale] = PLAYER_FIELD_POS[i];
    return `<div class="btv-funit my" style="left:${left}%;bottom:${bottom}%;--s:${scale}"><img src="${unitArt(u)}" alt=""></div>`;
  }).join('');
  const eHtml = enemyAlive.slice(0, e).map((u, i) => {
    const [left, bottom, scale] = ENEMY_FIELD_POS[i];
    return `<div class="btv-funit beta" style="left:${left}%;bottom:${bottom}%;--s:${scale}"><img src="${unitArt(u)}" alt=""></div>`;
  }).join('');
  return pHtml + eHtml;
}
function renderTracers(atkSide) {
  const toLeft = atkSide === 'enemy';
  return TRACERS.map((t, i) => {
    const left = toLeft ? 100 - t.l - t.w : t.l;
    const deg = toLeft ? -t.r : t.r;
    return `<span class="btv-tracer" style="left:${left}%;top:${t.t}%;width:${t.w}%;--rot:${deg}deg;--dur:${2.6 + (i % 2) * 0.7}s;--delay:-${t.d}s"></span>`;
  }).join('');
}
function renderMapTip(ui) {
  const b = ui.battle;
  const p = b.pending;
  if (noContact(p)) return '接触中断 · 战场重新调度中';
  const atkSide = p ? p.atkSide : b.attackerSide;
  const adv = (b.runners && b.runners[atkSide]) || [];
  const front = frontInfo(b);
  if (adv.length) {
    const names = adv.slice(0, 3).map(r => {
      const u = (b.units[atkSide] || []).find(x => x && x.id === r.unitId);
      return (u && u.name) || r.name || '单位';
    }).join('、');
    const maxStage = adv.reduce((m, r) => Math.max(m, Number(r.stage) || 1), 1);
    return `进攻方 ${SIDE_CN[atkSide]} 突入单位 ${adv.length}：${names}（推进带 ${roman(maxStage)}）`;
  }
  const participants = p && p.compare ? `${p.compare.atkCount} 对 ${p.compare.defCount}` : '';
  return `${front.name}接触线交火中 · 双方 ${participants} 个作战单位在接触带展开；突破后突入标记向敌纵深推进`;
}
function renderNews(ui) {
  const logs = (ui.battle.log || []).slice(-3);
  if (!logs.length) return '';
  return `<div class="btv-news">
    <div class="btv-news-title">战报 · 实时</div>
    <div class="btv-news-list">
      ${logs.map((e, i) => `<div class="btv-news-line ${LOG_CLASS[e.type] || ''} ${i === logs.length - 1 ? 'new' : ''}">${esc(cnLog(e.text))}</div>`).join('')}
    </div>
  </div>`;
}
function renderMap(ui) {
  const b = ui.battle;
  const atkSide = b.pending ? b.pending.atkSide : b.attackerSide;
  const front = frontInfo(b);
  const year = (b.createdAt && b.createdAt.year) || 1974;
  const week = (b.createdAt && b.createdAt.week) || 1;
  const reached = reachedNodes(b);
  const dir = atkSide === 'player' ? 'right' : 'left';
  return `<div class="btv-map ${mapAtmosClass(ui)}" id="btv-map" data-atk="${atkSide}" data-dir="${dir}" data-front="${esc(b.frontId || '')}">
    <div class="btv-map-bg" style="background-image:url('${mapScene(ui)}')"></div>
    <div class="btv-map-atmos"></div>
    <div class="btv-map-ridge far"></div>
    <div class="btv-map-ridge near"></div>
    <div class="btv-map-smoke s1"></div>
    <div class="btv-map-smoke s2"></div>
    <div class="btv-map-burst b1"></div>
    <div class="btv-map-burst b2"></div>
    <div class="btv-map-tracers">${renderTracers(atkSide)}</div>
    <div class="btv-map-field">${fieldSilhouettes(ui)}</div>
    <div class="btv-map-zones">
      ${MAP_NODES.map(n => `<div class="btv-zone z-${n.key} ${reached.has(n.key) ? 'reached' : ''}" style="left:${n.x}%">
        <span class="btv-zone-line"></span>
        <span class="btv-zone-pin" data-node="${n.key}"><i></i></span>
        <span class="btv-zone-label">${n.label}<small>${n.sub}</small></span>
      </div>`).join('')}
    </div>
    <div class="btv-advance-arrow ${dir}" style="left:${dir === 'right' ? 34 : 50}%;top:33%">
      <span>进攻方向</span><i></i><i></i><i></i>
    </div>
    <div class="btv-lane player" id="btv-lane-player">${renderMapMarkers(ui, 'player')}</div>
    <div class="btv-lane enemy" id="btv-lane-enemy">${renderMapMarkers(ui, 'enemy')}</div>
    <div class="btv-core-node mine" id="btv-core-player"><div class="btv-core-gem">◈</div><span>我方核心</span></div>
    <div class="btv-core-node foe" id="btv-core-enemy"><div class="btv-core-gem">◈</div><span>敌方核心</span></div>
    <div class="btv-map-head"><b>战线态势图</b><span>${esc(front.name)} · ${year} 年第 ${week} 周</span></div>
    <div class="btv-map-flanks"><span>北翼</span><span>中央</span><span>南翼</span></div>
    ${renderNews(ui)}
    <div class="btv-map-tip">${esc(renderMapTip(ui))}</div>
  </div>`;
}

// ---------- 渲染：战术手牌 ----------
function playerDraw(battle) {
  const p = battle.pending;
  if (!p) return null;
  return p.atkSide === 'player' ? p.atkDraw : p.defDraw;
}
function cardArt(ui, card, index) {
  const b = ui.battle;
  const draw = playerDraw(b);
  const entry = draw && draw.draws ? draw.draws[index] : null;
  if (entry && entry.unit) return unitArt(entry.unit);
  if (draw && draw.draws && draw.draws.length) {
    const first = draw.draws.find(d => d.unit);
    if (first) return unitArt(first.unit);
  }
  return unitArt((b.units.player || []).find(u => u && u.present && u.alive));
}
function renderCard(ui, card, index) {
  const srcCls = SOURCE_CLASS[card.source] || 'gen';
  const tl = card.tl ? `${card.tl[0]}—${card.tl[1]}` : '?';
  const specialName = card.special && SPECIAL_META[card.special] ? SPECIAL_META[card.special].name : '';
  const chips = cardQuickChips(card).slice(0, 4);
  return `<button class="btv-card ${card.special ? 'special' : ''} src-${srcCls}" data-card="${esc(card.uid)}" data-index="${index}"
    style="--i:${index}" title="${esc(card.desc || '')}">
    <span class="btv-src-badge ${srcCls}">${esc(card.source || '通用')}${card.sourceDetail ? ' · ' + esc(card.sourceDetail) : ''}</span>
    <span class="btv-card-art"><img src="${cardArt(ui, card, index)}" alt=""></span>
    <span class="btv-card-title">${esc(card.name || '战术')}</span>
    <span class="btv-card-meta"><span class="btv-card-family">${esc(FAMILY_LABEL[card.family] || card.family || '战术')}</span><span class="btv-card-tl">战术等级 <b>${tl}</b></span></span>
    <span class="btv-card-mods">${chips.map(t => `<span class="btv-mod ${t.tone}">${esc(t.text)}</span>`).join('')}</span>
    <span class="btv-card-special ${specialName ? '' : 'hidden'}">${specialName ? '特殊 · ' + esc(specialName) : ''}</span>
  </button>`;
}
function renderHandMeter() {
  return '<div class="btv-hand-meter" id="btv-hand-meter"><i></i><span>左右滑动查看全部 8 张</span></div>';
}
function renderHand(ui) {
  const b = ui.battle;
  if (ui.auto) return renderAutoPanel(ui);
  if (b.result || !b.pending) return `<div class="btv-hand-wrap"><div class="btv-hand-head"><b>战术手牌</b><span class="btv-hint">战斗已结束</span></div><div class="btv-hand"><div class="btv-card-empty">战场已沉寂</div></div></div>`;
  const cards = b.hand || [];
  const roleTxt = b.handRole === 'DEF' ? '我方防御 · 选择防御战术' : '我方进攻 · 选择进攻战术';
  const head = `<div class="btv-hand-head"><b>战术手牌 · ${cards.length} 张</b><span>${roleTxt}</span><span class="btv-hint">${ui.handOpen ? '悬停预览战术效果 · 点击卡牌结算本次交火' : '先确认集结与对比，再选择战术'}</span></div>`;
  if (!ui.handOpen) {
    return `<div class="btv-hand-wrap">${head}<div class="btv-hand btv-hand-locked"><div class="btv-card-empty">确认「集结与对比」后展开手牌</div></div>${renderHandMeter()}</div>`;
  }
  return `<div class="btv-hand-wrap">${head}<div class="btv-hand" id="btv-hand">${cards.map((c, i) => renderCard(ui, c, i)).join('')}</div>${renderHandMeter()}</div>`;
}

// ---------- 渲染：自动交战进度 ----------
function outcomeCounts(b) { return b.outcomeCounts || {}; }
function autoPhaseText(ui) {
  const b = ui.battle;
  if (b.result) return '已结束';
  const atkSide = b.pending ? b.pending.atkSide : b.attackerSide;
  return `第 ${b.round} / ${BATTLE_CONST.MAX_ROUNDS} 回合 · ${PHASE_CN[b.phase] || ''} · ${SIDE_CN[atkSide] || ''} 进攻`;
}
function renderAutoPanel(ui) {
  const b = ui.battle;
  const rounds = BATTLE_CONST.MAX_ROUNDS;
  const fire = b.pitch || 0;
  const last = b.last;
  const oc = outcomeCounts(b);
  const roundPct = clamp(((b.round - 1) + (b.phase === 'second' ? 0.55 : 0)) / rounds * 100, 0, 100);
  const lastText = last
    ? `上次交火：${OUTCOME_CN[last.outcome] || ''} · 进攻 ${pct0(last.atkChance)} / 防御 ${pct0(last.defChance)}`
    : '正在集结与对比…';
  return `<div class="btv-hand-wrap btv-hand-wrap-auto">
    <div class="btv-hand-head"><b>自动交战</b><span data-auto-phase>${esc(autoPhaseText(ui))}</span><span class="btv-hint">${ui.fast ? '动画：关 · 快速推演' : '动画：开 · 逐次演出'}</span></div>
    <div class="btv-auto-box">
      <div class="btv-auto-progress">
        <div class="btv-auto-progress-top"><span data-auto-round>第 ${b.round} / ${rounds} 回合</span><span data-auto-fire>已交火 ${fire} 次</span><span data-auto-time>0 秒</span></div>
        <div class="btv-auto-meter"><i data-auto-bar style="width:${roundPct}%"></i></div>
        <div class="btv-auto-dots">${Array.from({ length: rounds }, (_, i) => `<span class="${i + 1 < b.round ? 'done' : i + 1 === b.round ? 'cur' : ''}"></span>`).join('')}</div>
      </div>
      <div class="btv-auto-last" data-auto-last>${esc(lastText)}</div>
      <div class="btv-auto-stats">
        <span>突破 <b>${oc.breakthrough || 0}</b></span>
        <span>受挫 <b>${oc.countered || 0}</b></span>
        <span>交锋 <b>${oc.clash || 0}</b></span>
        <span>脱战 <b>${oc.disengage || 0}</b></span>
        <span>突入 <b>${(b.runners.player || []).length + (b.runners.enemy || []).length}</b></span>
      </div>
    </div>
  </div>`;
}
function updateAutoPanel(ui) {
  if (!ui || ui.closed) return;
  const b = ui.battle;
  const rounds = BATTLE_CONST.MAX_ROUNDS;
  const oc = outcomeCounts(b);
  const set = (sel, text) => { const el = ui.root.querySelector(sel); if (el) el.textContent = text; };
  const q = sel => ui.root.querySelector(sel);
  set('[data-auto-phase]', autoPhaseText(ui));
  set('[data-auto-round]', `第 ${b.round} / ${rounds} 回合`);
  set('[data-auto-fire]', `已交火 ${b.pitch || 0} 次`);
  set('[data-auto-time]', `${Math.max(0, Math.round((Date.now() - (ui.autoStartedAt || Date.now())) / 1000))} 秒`);
  const last = b.last;
  if (last) set('[data-auto-last]', `上次交火：${OUTCOME_CN[last.outcome] || ''} · 进攻 ${pct0(last.atkChance)} / 防御 ${pct0(last.defChance)}`);
  const bar = q('[data-auto-bar]');
  if (bar) bar.style.width = `${clamp(((b.round - 1) + (b.phase === 'second' ? 0.55 : 0)) / rounds * 100, 0, 100)}%`;
  const stats = q('.btv-auto-stats');
  if (stats) stats.innerHTML = `<span>突破 <b>${oc.breakthrough || 0}</b></span><span>受挫 <b>${oc.countered || 0}</b></span><span>交锋 <b>${oc.clash || 0}</b></span><span>脱战 <b>${oc.disengage || 0}</b></span><span>突入 <b>${(b.runners.player || []).length + (b.runners.enemy || []).length}</b></span>`;
}

// ---------- 渲染：操作栏 ----------
function renderActions(ui) {
  const b = ui.battle;
  if (b.result) return '';
  if (ui.auto) {
    return `<div class="btv-actions-col btv-actions-auto">
      <button class="btv-btn primary" id="btv-stop">停止自动</button>
      <button class="btv-btn ghost" id="btv-fast" disabled>${ui.fast ? '动画：关' : '动画：开'}</button>
      <div class="btv-actions-hint">自动交战按双方最优战术推演；动画：关为快速推演。</div>
    </div>`;
  }
  return `<div class="btv-actions-col">
    <button class="btv-btn primary" id="btv-auto" ${ui.busy ? 'disabled' : ''}>自动交战</button>
    <button class="btv-btn ghost" id="btv-fast" title="动画：关 = 快速推演，不再播放逐次光束">${ui.fast ? '动画：关（快进）' : '动画：开'}</button>
    <div class="btv-actions-hint">每次交火双方独立掷进攻/防御成功；突破推进，受挫累计 3 次交换阶段。</div>
  </div>`;
}

// ---------- 渲染：集结/对比面板 ----------
function briefSeatOf(entry) {
  if (!entry) return '';
  return entry.seat ? seatCN(entry.seat) : '';
}
function briefUnitHtml(side, drawEntry) {
  if (!drawEntry || !drawEntry.unit) {
    return `<div class="btv-brief-unit empty"><img src="${mechaArt('F-4')}" alt=""><div class="btv-brief-info"><b>${esc(briefSeatOf(drawEntry) || '该席')} 缺编</b><span>本交火无法参战</span></div></div>`;
  }
  const u = drawEntry.unit;
  const isAtk = side === 'atk';
  const isEnemy = u.side === 'enemy';
  const img = isEnemy ? betaArt(u.chassisId) : (unitPortrait(u) || mechaArt(u.chassisId));
  const stat1 = isAtk ? `${STAT_SHORT.ACC} ${u.stats.ACC}` : `${STAT_SHORT.RNG} ${u.stats.RNG}`;
  const stat2 = isAtk ? `${STAT_SHORT.MOB} ${u.stats.MOB}` : `${STAT_SHORT.SNS} ${u.stats.SNS}`;
  const seatPrefix = isEnemy ? '' : briefSeatOf(drawEntry);
  const title = isEnemy ? u.name : `${seatPrefix} ${u.name}`.trim();
  return `<div class="btv-brief-unit">
    <img src="${img}" alt="">
    <div class="btv-brief-info"><b>${esc(title)}</b><span>${stat1} · ${stat2} · 火力 ${u.stats.PWR}</span></div>
  </div>`;
}
function renderBriefing(ui) {
  const b = ui.battle;
  const p = b.pending;
  if (ui.auto) return '';
  if (!p || b.result || ui.handOpen) return '';
  const c = p.compare;
  const empty = noContact(p);
  const atkUnits = p.atkDraw.draws.map(d => briefUnitHtml('atk', d)).join('');
  const defUnits = p.defDraw.draws.map(d => briefUnitHtml('def', d)).join('');
  return `<div class="btv-briefing" id="btv-briefing">
    <div class="btv-brief-card">
      <div class="btv-brief-title">集结与对比<span>第 ${b.round} 回合 · ${PHASE_CN[b.phase] || ''} · 第 ${b.pitch + 1} 次交火</span></div>
      <div class="btv-brief-sub">战场调度结果：双方各抽中 ${p.atkDraw.draws.length} / ${p.defDraw.draws.length} 个出击席；未被抽中的单位不参与本次交火。</div>
      ${empty ? '<div class="btv-brief-alert">接触中断：本交火未抽调出可用单位，战场正在重新调度。</div>' : ''}
      <div class="btv-brief-teams">
        <div class="btv-brief-team atk">
          <h4>进攻方 · ${SIDE_CN[p.atkSide]}<span>${c.atkCount} 单位参战${p.atkEmpty ? ' · 缺编' : ''}</span></h4>
          <div class="btv-brief-units">${atkUnits}</div>
        </div>
        <div class="btv-brief-vs">对</div>
        <div class="btv-brief-team def">
          <h4>防御方 · ${SIDE_CN[p.defSide]}<span>${c.defCount} 单位参战${p.defEmpty ? ' · 缺编' : ''}</span></h4>
          <div class="btv-brief-units">${defUnits}</div>
        </div>
      </div>
      <div class="btv-brief-cmp">
        <div class="btv-brief-cell atk"><div class="k">A1 进攻</div><div class="v">${c.A1.toFixed(2)}</div></div>
        <div class="btv-brief-cell def"><div class="k">D1 防御</div><div class="v">${c.D1.toFixed(2)}</div></div>
        <div class="btv-brief-cell atk"><div class="k">A2 火力</div><div class="v">${c.A2.toFixed(2)}</div></div>
        <div class="btv-brief-cell def"><div class="k">D2 防御</div><div class="v">${c.D2.toFixed(2)}</div></div>
        <div class="btv-brief-cell cmd"><div class="k">指挥差</div><div class="v">${c.cmdDiff >= 0 ? '+' : ''}${c.cmdDiff}</div></div>
        <div class="btv-brief-cell"><div class="k">参战</div><div class="v">${c.atkCount}/${c.defCount}</div></div>
      </div>
      ${empty
        ? '<div class="btv-brief-note">双方都在等待战场重新调度；下一次交火会重新抽取出击席。</div>'
        : `<div class="btv-brief-chances">
            <div class="btv-brief-chance btv-chance atk">
              <div class="btv-chance-label"><span>进攻成功率（我方掷骰）</span><b>${pct0(c.atkChance)}</b></div>
              <div class="btv-hpbar"><i style="width:${c.atkChance * 100}%"></i></div>
            </div>
            <div class="btv-brief-chance btv-chance def">
              <div class="btv-chance-label"><span>防御成功率（对方掷骰）</span><b>${pct0(c.defChance)}</b></div>
              <div class="btv-hpbar"><i style="width:${c.defChance * 100}%"></i></div>
            </div>
          </div>
          <div class="btv-brief-note">成功不是确定的：双方各自独立掷骰，可能出现突破、激烈交火、进攻受挫或脱离接触；双方都会造成伤害。</div>`}
      <div class="btv-brief-actions">
        <button class="btv-btn primary" id="btv-enter">${empty ? '查看战术选择（手牌 ' + (b.hand || []).length + ' 张）' : '进入战术选择（手牌 ' + (b.hand || []).length + ' 张）'}</button>
      </div>
    </div>
  </div>`;
}

// ---------- 渲染：结算 ----------
function resultReason(result) {
  const type = result && result.type;
  if (type === 'collapse') return '战线崩溃';
  if (type === 'annihilation') return '一方全灭';
  if (type === 'decision') return '回合上限 · 按剩余战力判定';
  return '交战结束';
}
function renderResult(ui) {
  const r = ui.battle.result;
  if (!r) return '';
  const win = r.winner === 'player';
  const lose = r.winner === 'enemy';
  const p = r.player || {}, e = r.enemy || {};
  const oc = (r.stats && r.stats.outcomes) || {};
  const created = ui.battle.createdAt || {};
  const front = frontInfo(ui.battle);
  return `<div class="btv-result">
    <div class="btv-result-card ${win ? 'win' : lose ? 'lose' : 'draw'}">
      <div class="btv-result-kicker">战斗结算 · ${esc(front.name)} · ${created.year || '—'} 年第 ${created.week || '—'} 周</div>
      <div class="btv-result-big">${win ? '胜 利' : lose ? '败 北' : '双方脱离'}</div>
      <div class="btv-result-reason">结束方式：${esc(resultReason(r))}</div>
      <div class="btv-result-sub">${esc(r.summary || '')}</div>
      <div class="btv-res-grid">
        <div class="btv-res-cell"><div class="k">回合 / 交火</div><div class="v">${r.rounds} <small>/ ${r.pitches}</small></div></div>
        <div class="btv-res-cell"><div class="k">我方 损毁 / 阵亡</div><div class="v">${p.destroyed} <small>/ ${p.deaths}</small></div></div>
        <div class="btv-res-cell"><div class="k">BETA 损毁 / 阵亡</div><div class="v">${e.destroyed} <small>/ ${e.deaths}</small></div></div>
        <div class="btv-res-cell"><div class="k">我方 重伤 / 生还</div><div class="v">${p.injured} <small>/ ${p.survived}</small></div></div>
      </div>
      <div class="btv-res-grid">
        <div class="btv-res-cell"><div class="k">突破</div><div class="v">${oc.breakthrough || 0}</div></div>
        <div class="btv-res-cell"><div class="k">进攻受挫</div><div class="v">${oc.countered || 0}</div></div>
        <div class="btv-res-cell"><div class="k">激烈交火</div><div class="v">${oc.clash || 0}</div></div>
        <div class="btv-res-cell"><div class="k">脱离接触</div><div class="v">${oc.disengage || 0}</div></div>
      </div>
      <div class="btv-result-actions"><button class="btv-btn primary" id="btv-return">返回战后结算</button></div>
    </div>
  </div>`;
}

// ---------- 总绘制 ----------
function renderScreen(ui) {
  const b = ui.battle;
  const cls = ['btv'];
  if (ui.busy) cls.push('btv-busy');
  if (ui.fast) cls.push('btv-fast');
  if (ui.auto) cls.push('btv-auto');
  const atkSide = b.pending ? b.pending.atkSide : b.attackerSide;
  return `<div class="${cls.join(' ')}" data-phase="${b.result ? 'result' : 'battle'}" data-atk="${atkSide}">
    <div class="btv-bg" style="background-image:url('${pickBg(ui)}')"></div>
    <div class="btv-vignette"></div>
    <div class="btv-grain"></div>
    ${renderWarboard(ui)}
    <main class="btv-field">
      ${renderSidePanel(ui, 'player')}
      <section class="btv-center">${renderCompare(ui)}${renderMap(ui)}</section>
      ${renderSidePanel(ui, 'enemy')}
    </main>
    <footer class="btv-bottom">${renderHand(ui)}${renderActions(ui)}</footer>
    ${renderBriefing(ui)}
    <div class="btv-fx"></div>
    ${renderResult(ui)}
  </div>`;
}
function pickBg(ui) {
  try {
    const battle = ui.battle;
    const year = battle.createdAt ? battle.createdAt.year : 1974;
    const front = battle.frontId || '';
    if (front === 'FR-08') return scene('hive');
    if (front === 'FR-04' || front === 'FR-07') return scene('battle2');
    if (front === 'FR-02' || front === 'FR-05' || front === 'FR-06') return scene('base');
    if (year >= 1990) return scene('battle2');
    return scene('battle1');
  } catch (e) { return scene('battle1'); }
}

function paint(ui) {
  if (!ui || ui.closed) return;
  syncBriefingState(ui);
  ui.root.innerHTML = renderScreen(ui);
  bindEvents(ui);
  resetCompare(ui);
  updateHandMeter(ui);
  const news = ui.root.querySelector('.btv-news-list');
  if (news) news.scrollTop = news.scrollHeight;
}

// ---------- 手牌横向滚动指示 ----------
function updateHandMeter(ui) {
  const hand = ui.root.querySelector('#btv-hand');
  const meter = ui.root.querySelector('#btv-hand-meter');
  if (!hand || !meter) return;
  const overflow = hand.scrollWidth - hand.clientWidth;
  const show = overflow > 6;
  meter.classList.toggle('show', show);
  const thumb = meter.querySelector('i');
  if (!thumb) return;
  if (!show) { thumb.style.width = '100%'; thumb.style.transform = 'none'; return; }
  const ratio = hand.clientWidth / hand.scrollWidth;
  const widthPct = Math.max(14, ratio * 100);
  const maxShift = (100 / widthPct - 1) * 100;
  const pct = overflow > 0 ? hand.scrollLeft / overflow : 0;
  thumb.style.width = `${widthPct}%`;
  thumb.style.transform = `translateX(${pct * maxShift}%)`;
}

// ---------- 事件绑定 ----------
function bindEvents(ui) {
  const q = s => ui.root.querySelector(s);
  const close = q('#btv-close');
  if (close) close.addEventListener('click', () => closeBattleModal());
  const ret = q('#btv-return');
  if (ret) ret.addEventListener('click', () => finishBattle(ui));
  const enter = q('#btv-enter');
  if (enter) enter.addEventListener('click', () => {
    if (ui.busy) return;
    ui.handOpen = true;
    paint(ui);
  });
  const fast = q('#btv-fast');
  if (fast) fast.addEventListener('click', () => { if (!ui.busy && !ui.auto) { ui.fast = !ui.fast; paint(ui); } });
  const autoBtn = q('#btv-auto');
  if (autoBtn) autoBtn.addEventListener('click', () => startAuto(ui));
  const stop = q('#btv-stop');
  if (stop) stop.addEventListener('click', () => { if (ui.auto) { ui.autoStop = true; stop.disabled = true; stop.textContent = '正在停止…'; } });
  ui.root.querySelectorAll('[data-card]').forEach(btn => {
    btn.addEventListener('click', () => onCardClick(ui, btn.getAttribute('data-card'), btn));
    btn.addEventListener('mouseenter', () => onCardHover(ui, btn.getAttribute('data-card'), btn));
    btn.addEventListener('mouseleave', () => onCardLeave(ui));
  });
  const hand = q('#btv-hand');
  if (hand) hand.addEventListener('scroll', () => { updateHandMeter(ui); hideCardTip(ui); }, { passive: true });
  if (autoBtn) autoBtn.addEventListener('mouseenter', () => onCardLeave(ui));
}

// ---------- 卡牌悬停：叠加对比面板 + 战术简报浮层 ----------
function compareBase(ui) {
  const c = ui.battle.pending && ui.battle.pending.compare;
  if (!c) return null;
  return {
    A1: c.A1, D1: c.D1, A2: c.A2, D2: c.D2,
    cmdDiff: c.cmdDiff, atkCount: c.atkCount, defCount: c.defCount,
    atkChance: c.atkChance, defChance: c.defChance,
  };
}
function setCmpVal(ui, key, value, delta) {
  const el = ui.root.querySelector(`[data-cmp-val="${key}"]`);
  if (!el) return;
  let html = value;
  if (delta != null && Math.abs(delta) > 0.0001) {
    html += `<span class="btv-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${delta.toFixed(2)}</span>`;
  }
  el.innerHTML = html;
}
function setChance(ui, side, value, delta) {
  const val = ui.root.querySelector(`[data-chance-val="${side}"]`);
  const bar = ui.root.querySelector(`[data-chance-bar="${side}"]`);
  if (val) val.innerHTML = `${(value * 100).toFixed(1)}%${delta ? `<span class="btv-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${(delta * 100).toFixed(1)}%</span>` : ''}`;
  if (bar) bar.style.width = `${clamp(value * 100, 0, 100)}%`;
}
function onCardHover(ui, cardUid, btn) {
  if (ui.closed || ui.busy || !ui.handOpen) return;
  const b = ui.battle;
  const card = (b.hand || []).find(c => c.uid === cardUid);
  if (!card || !card.preview || !b.pending) return;
  if (noContact(b.pending)) return;
  const base = compareBase(ui);
  if (!base) return;
  ui.baseCompare = base;
  const m = card.preview.mods || {};
  const isAtkCard = b.pending.atkSide === 'player';
  const A1 = base.A1 + (isAtkCard ? (m.A1 || 0) : 0);
  const A2 = base.A2 + (isAtkCard ? (m.A2 || 0) : 0);
  const D1 = base.D1 + (!isAtkCard ? (m.D1 || 0) : 0);
  const D2 = base.D2 + (!isAtkCard ? (m.D2 || 0) : 0);
  setCmpVal(ui, 'A1', A1.toFixed(2), A1 - base.A1);
  setCmpVal(ui, 'A2', A2.toFixed(2), A2 - base.A2);
  setCmpVal(ui, 'D1', D1.toFixed(2), D1 - base.D1);
  setCmpVal(ui, 'D2', D2.toFixed(2), D2 - base.D2);
  const atkChance = clamp(base.atkChance + (m.atkChance || 0), BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  const defChance = clamp(base.defChance + (m.defChance || 0), BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  setChance(ui, 'atk', atkChance, atkChance - base.atkChance);
  setChance(ui, 'def', defChance, defChance - base.defChance);
  const cmp = ui.root.querySelector('#btv-compare');
  if (cmp) cmp.classList.add('focus');
  showCardTip(ui, card, btn);
}
function resetCompare(ui) {
  const base = ui.baseCompare || compareBase(ui);
  if (base && ui.root.querySelector('[data-chance-val="atk"]')) {
    setCmpVal(ui, 'A1', base.A1.toFixed(2));
    setCmpVal(ui, 'A2', base.A2.toFixed(2));
    setCmpVal(ui, 'D1', base.D1.toFixed(2));
    setCmpVal(ui, 'D2', base.D2.toFixed(2));
    setChance(ui, 'atk', base.atkChance);
    setChance(ui, 'def', base.defChance);
  }
  const cmp = ui.root.querySelector('#btv-compare');
  if (cmp) cmp.classList.remove('focus');
  ui.baseCompare = null;
  hideCardTip(ui);
}
function onCardLeave(ui) { resetCompare(ui); }
function tipRow(label, value, tone) {
  return `<div class="btv-tip-row"><span class="btv-tip-k">${esc(label)}</span><b class="btv-tip-v ${tone || ''}">${esc(value)}</b></div>`;
}
function showCardTip(ui, card, btn) {
  hideCardTip(ui);
  if (typeof document === 'undefined') return;
  const rows = previewRows(card);
  const boost = cardBoost(card);
  const srcCls = SOURCE_CLASS[card.source] || 'gen';
  const special = card.special && SPECIAL_META[card.special] ? SPECIAL_META[card.special] : null;
  const specialText = (card.preview && card.preview.specialText) || (special ? `${special.name}：${special.desc}` : (card.desc || ''));
  const tip = document.createElement('div');
  tip.className = 'btv-card-tip';
  tip.setAttribute('role', 'tooltip');
  tip.innerHTML = `
    <div class="btv-tip-head">
      <span class="btv-tip-title">${esc(card.name || '战术')}</span>
      <span class="btv-src-badge ${srcCls}">${esc(card.source || '通用')}${card.sourceDetail ? ' · ' + esc(card.sourceDetail) : ''}</span>
    </div>
    <div class="btv-tip-meta"><span>${esc(FAMILY_LABEL[card.family] || card.family || '战术')}</span><span>战术等级 <b>${card.tl ? `${card.tl[0]}—${card.tl[1]}` : '?'}</b></span>${boost ? `<span>基础加成 <b>${esc(boost.label)} ${boost.val > 0 ? '+' : ''}${boost.val}</b></span>` : ''}</div>
    <div class="btv-tip-section">属性加值</div>
    <div class="btv-tip-rows">
      ${rows.stats.length ? rows.stats.map(r => tipRow(r.label, `${r.val > 0 ? '+' : ''}${r.val}`, r.val > 0 ? 'up' : 'down')).join('') : '<div class="btv-tip-row"><span class="btv-tip-k">属性</span><b class="btv-tip-v">无额外加成</b></div>'}
      ${rows.dmg.map(r => tipRow(r.label, r.val, 'up')).join('')}
    </div>
    <div class="btv-tip-section">成功率变化</div>
    <div class="btv-tip-rows">
      ${rows.chances.map(r => tipRow(r.label, Math.abs(r.val) < 0.0005 ? '不变' : pct1(r.val), r.val > 0 ? 'up' : r.val < 0 ? 'down' : '')).join('')}
    </div>
    <div class="btv-tip-section">${special ? '特殊效果' : '战术说明'}</div>
    <div class="btv-tip-special ${specialText ? '' : 'muted'}">${esc(specialText || '该战术没有特殊机制，只提供属性加成。')}</div>
    <div class="btv-tip-note">悬停已把增益叠加到上方「集结与对比」；点击后结算本次交火。</div>`;
  document.body.appendChild(tip);
  const vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
  const cmp = ui.root.querySelector('#btv-compare');
  const cr = cmp ? cmp.getBoundingClientRect() : null;
  const tw = Math.min(336, Math.max(240, (cr ? cr.width : 336) - 8));
  tip.style.width = `${tw}px`;
  const th = tip.offsetHeight || 240;
  let left = cr ? cr.left + 4 : 16;
  left = clamp(left, 8, vw - tw - 8);
  let top;
  if (cr) {
    // 浮层压在「集结与对比」面板下沿：既贴着对比数据，又高于地图/手牌/底栏
    top = cr.bottom - 10;
    if (top + th > vh - 8) {
      if (cr.top + th <= vh - 8) top = cr.top; // 下方放不下：直接盖在对比面板上
      else top = Math.max(8, cr.top - th + 8);  // 面板也放不下：翻到面板上方
    }
  } else {
    const rect = btn.getBoundingClientRect();
    top = rect.top - th - 10;
  }
  top = clamp(top, 8, Math.max(8, vh - th - 8));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  ui.tip = tip;
}
function hideCardTip(ui) {
  if (ui.tip) { try { ui.tip.remove(); } catch (e) { /* ignore */ } ui.tip = null; }
}

// ---------- 交互：手动选牌 ----------
function applyBusy(ui, on) {
  if (!ui) return;
  ui.busy = !!on;
  const root = ui.root;
  if (!root) return;
  const shell = root.querySelector('.btv');
  if (shell) shell.classList.toggle('btv-busy', ui.busy);
  root.querySelectorAll('[data-card], #btv-auto, #btv-enter, #btv-fast').forEach(el => {
    el.disabled = ui.busy;
  });
  if (ui.busy) hideCardTip(ui);
}
function stepBattle(ui, cardId) {
  const fn = ui.actions && (typeof ui.actions.step === 'function' ? ui.actions.step : null);
  if (!fn) return null;
  try { return fn(cardId); } catch (e) { console.error('[battle-ui] step 失败', e); return null; }
}
function finishBattle(ui) {
  if (!ui) return;
  const result = (ui.battle && ui.battle.result) || {};
  if (ui.actions && typeof ui.actions.finish === 'function') {
    try { ui.actions.finish(result); return; } catch (e) { console.error('[battle-ui] finish 失败', e); }
  }
  closeBattleModal();
}
async function onCardClick(ui, cardUid, btn) {
  if (!ui || ui.closed || ui.busy || (ui.battle && ui.battle.result)) return;
  if (!(ui.actions && typeof ui.actions.step === 'function')) {
    if (typeof ui.actions.pickCard === 'function') {
      applyBusy(ui, true);
      btn.classList.add('selected');
      await wait(ui, 150);
      ui.actions.pickCard(cardUid);
    }
    return;
  }
  ui.busy = true;
  applyBusy(ui, true);
  hideCardTip(ui);
  btn.classList.add('selected');
  await wait(ui, ui.fast ? 0 : 120);
  if (ui.closed) return;
  const before = hpSnapshot(ui.battle);
  const res = stepBattle(ui, cardUid);
  if (!res) { ui.busy = false; applyBusy(ui, false); paint(ui); return; }
  await animateEngagement(ui, before);
  if (ui.closed) return;
  ui.busy = false;
  applyBusy(ui, false);
  paint(ui);
}

// ---------- 自动交战 ----------
async function startAuto(ui) {
  if (!ui || ui.closed || ui.busy || (ui.battle && ui.battle.result)) return;
  if (!(ui.actions && typeof ui.actions.step === 'function')) {
    if (typeof ui.actions.auto === 'function') { ui.actions.auto(); }
    return;
  }
  ui.auto = true;
  ui.autoStop = false;
  ui.autoStartedAt = Date.now();
  ui.busy = true;
  hideCardTip(ui);
  paint(ui);
  let guard = 0;
  while (!ui.closed && !ui.battle.result && guard++ < MAX_AUTO_STEPS) {
    if (ui.autoStop) break;
    const before = hpSnapshot(ui.battle);
    const res = stepBattle(ui, null);
    if (!res) break;
    await animateEngagement(ui, before);
    if (ui.closed) break;
    if (ui.battle.result || res.done) break;
    paint(ui);
    updateAutoPanel(ui);
    await wait(ui, ui.fast ? 0 : 90);
  }
  ui.auto = false;
  ui.autoStop = false;
  ui.busy = false;
  if (!ui.closed) paint(ui);
}

// ---------- 快照/定位 ----------
function hpSnapshot(battle) {
  const map = new Map();
  for (const side of ['player', 'enemy']) {
    battle.units[side].forEach((u, idx) => {
      if (!u || !u.id) return;
      map.set(u.id, { side, hp: Math.max(0, u.hp || 0), field: idx < 9, name: u.name, present: !!u.present, alive: !!u.alive });
    });
  }
  return map;
}

// ---------- 动画基础 ----------
function fxLayer(ui) { return ui.root.querySelector('.btv-fx'); }
function elByUid(ui, uid) {
  if (!uid) return null;
  return ui.root.querySelector(`.btv-side [data-uid="${uid}"]`) || ui.root.querySelector(`[data-uid="${uid}"]`);
}
function centerOf(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r || r.width === 0 || r.height === 0) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function addFx(ui, el, ms) {
  const layer = fxLayer(ui);
  if (!layer) return null;
  layer.appendChild(el);
  if (ms) setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, ms);
  return el;
}
function shake(ui, ms = 360) {
  const btv = ui.root.querySelector('.btv');
  if (!btv) return;
  btv.classList.remove('btv-shake'); void btv.offsetWidth; btv.classList.add('btv-shake');
  setTimeout(() => btv.classList.remove('btv-shake'), ms);
}
function flashScreen(ui, core) {
  const el = document.createElement('div');
  el.className = `btv-flash ${core ? 'core' : ''}`;
  addFx(ui, el, 380);
}
function spawnBoom(layer, x, y, scale = 1) {
  const boom = document.createElement('div');
  boom.className = 'btv-boom';
  boom.style.left = `${x}px`; boom.style.top = `${y}px`;
  layer.appendChild(boom);
  if (boom.animate) {
    boom.animate([
      { transform: `translate(-50%,-50%) scale(${0.25 * scale})`, opacity: 1 },
      { transform: `translate(-50%,-50%) scale(${2.6 * scale})`, opacity: 0.85, offset: 0.45 },
      { transform: `translate(-50%,-50%) scale(${3.6 * scale})`, opacity: 0 },
    ], { duration: 420, easing: 'ease-out' }).onfinish = () => boom.remove();
  } else setTimeout(() => boom.remove(), 420);
  for (let i = 0; i < 5; i++) {
    const p = document.createElement('div');
    p.className = 'btv-boom';
    p.style.width = '6px'; p.style.height = '6px';
    p.style.left = `${x}px`; p.style.top = `${y}px`;
    p.style.background = 'radial-gradient(circle,#fff,#ffb84d 50%,rgba(248,81,73,0))';
    layer.appendChild(p);
    const ang = Math.random() * Math.PI * 2;
    const dist = 24 + Math.random() * 40;
    const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
    if (p.animate) {
      p.animate([
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.4)`, opacity: 0 },
      ], { duration: 380 + Math.random() * 160, easing: 'ease-out' }).onfinish = () => p.remove();
    } else setTimeout(() => p.remove(), 420);
  }
}
function spawnFloat(layer, x, y, text, cls = '') {
  const el = document.createElement('div');
  el.className = `btv-float ${cls}`;
  el.textContent = text;
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  layer.appendChild(el);
  setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, 1150);
}
function spawnBeam(layer, from, to, kind) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const beam = document.createElement('div');
  beam.className = `btv-beam ${kind || ''}`;
  beam.style.left = `${from.x}px`; beam.style.top = `${from.y}px`;
  beam.style.width = `${dist}px`;
  beam.style.transform = `rotate(${ang}rad)`;
  layer.appendChild(beam);
  if (beam.animate) {
    beam.animate([
      { opacity: 0, transform: `rotate(${ang}rad) scaleX(0.05)` },
      { opacity: 1, transform: `rotate(${ang}rad) scaleX(1)`, offset: 0.3 },
      { opacity: 0.9, transform: `rotate(${ang}rad) scaleX(1)`, offset: 0.6 },
      { opacity: 0, transform: `rotate(${ang}rad) scaleX(1)` },
    ], { duration: 360, easing: 'ease-out' }).onfinish = () => beam.remove();
  } else setTimeout(() => beam.remove(), 380);
}

// ---------- 动画：一次交战 ----------
async function animateEngagement(ui, before) {
  const last = ui.battle.last;
  if (!last) return;
  const brief = ui.root.querySelector('#btv-briefing');
  if (brief) brief.remove();
  if (ui.fast) {
    // 快速推演：跳过逐次演出，只把掷骰结果写进对比条（下一次 paint 会显示战果）
    showDice(ui, last);
    return;
  }
  await showClash(ui, last);
  if (ui.closed) return;
  showDice(ui, last);
  await wait(ui, 300);
  showOutcome(ui, last);
  await wait(ui, 320);
  await playDamage(ui, before, last);
  if (ui.closed) return;
  if (last.advance && last.advance.R > 0) await playAdvance(ui, last);
  if (last.coreStrikeEvents && last.coreStrikeEvents.length) await playCoreStrike(ui, last);
  await wait(ui, 200);
}
function showClash(ui, last) {
  const layer = fxLayer(ui);
  if (!layer || !last) return Promise.resolve();
  const b = ui.battle;
  const atkUnits = b.units[last.atkSide] || [];
  const atkArt = unitArt(atkUnits.find(u => u && u.present && u.alive));
  const defArt = unitArt((b.units[last.defSide] || []).find(u => u && u.present && u.alive));
  const el = document.createElement('div');
  el.className = 'btv-clash';
  const cardHtml = (card, side, art) => card ? `<div class="btv-clash-card ${side === 'def' ? 'def' : ''}">
      <div class="btv-clash-art"><img src="${art}" alt=""></div>
      <div class="btv-clash-side">${side === 'def' ? '防御战术' : '进攻战术'} · ${esc(SIDE_CN[side === 'def' ? last.defSide : last.atkSide])}</div>
      <div class="btv-clash-name">${esc(card.name || '战术')}</div>
      <div class="btv-clash-src">${esc(card.source || '通用')}${card.sourceDetail ? ' · ' + esc(card.sourceDetail) : ''}</div>
      <div class="btv-clash-tl">战术等级 <b>${side === 'def' ? last.defTL : last.atkTL}</b></div>
    </div>` : '';
  el.innerHTML = `${cardHtml(last.atkCard, 'atk', atkArt)}<div class="btv-clash-vs">对</div>${cardHtml(last.defCard, 'def', defArt)}
    <div class="btv-clash-delta">进攻 ${pct0(last.atkChance)} · 防御 ${pct0(last.defChance)} · 指挥差 ${last.cmdDiff >= 0 ? '+' : ''}${last.cmdDiff}</div>`;
  layer.appendChild(el);
  if (reducedMotion()) el.style.animationDuration = '0.08s';
  return wait(ui, reducedMotion() ? 60 : 430).then(() => { try { el.remove(); } catch (e) { /* ignore */ } });
}
function showDice(ui, last) {
  if (!last) return;
  const atk = ui.root.querySelector('[data-dice="atk"]');
  const def = ui.root.querySelector('[data-dice="def"]');
  const chip = (ok, roll, chance) => `<span class="btv-dice-chip ${ok ? 'ok' : 'fail'}">掷 ${(roll * 100).toFixed(1)} ≤ ${(chance * 100).toFixed(1)}% → ${ok ? '成功' : '失败'}</span>`;
  if (atk) atk.innerHTML = chip(last.atkSuccess, last.atkRoll, last.atkChance);
  if (def) def.innerHTML = chip(last.defSuccess, last.defRoll, last.defChance);
  if (last.atkSuccess) { const el = ui.root.querySelector('[data-chance-side="atk"]'); if (el) el.classList.add('ok'); }
  if (last.defSuccess) { const el = ui.root.querySelector('[data-chance-side="def"]'); if (el) el.classList.add('ok'); }
}
function showOutcome(ui, last) {
  const layer = fxLayer(ui);
  if (!layer) return;
  const name = OUTCOME_CN[last.outcome] || last.outcome;
  const sub = last.outcome === 'breakthrough' ? '推进带前进' : last.outcome === 'clash' ? '双方交火' : '受挫 +1';
  const el = document.createElement('div');
  el.className = `btv-outcome-banner ${OUTCOME_CLASS[last.outcome] || ''}`;
  el.innerHTML = `<div class="btv-oc-code">${esc(name)}</div><div class="btv-oc-name">${sub}</div>`;
  addFx(ui, el, 1400);
}
async function playDamage(ui, before, last) {
  const layer = fxLayer(ui);
  if (!layer) return;
  flashScreen(ui, false);
  shake(ui, 380);
  const events = (last.damageEvents || []).filter(e => e.dmg > 0);
  for (const ev of events) {
    if (ui.closed) return;
    const fromEl = elByUid(ui, ev.fromId);
    const toEl = elByUid(ui, ev.toId);
    const from = centerOf(fromEl) || centerOf(ui.root.querySelector('#btv-compare'));
    const to = centerOf(toEl);
    if (!from || !to) continue;
    const kind = ev.fromRole === 'def' ? 'def' : (ev.fromRole === 'self' ? 'core' : '');
    spawnBeam(layer, from, to, kind);
    await wait(ui, 30);
    spawnBoom(layer, to.x, to.y, ev.fromRole === 'atk' ? 1 : 0.9);
    const dmg = Math.max(1, Math.round(ev.dmg));
    spawnFloat(layer, to.x, to.y - 4, `-${dmg}`, ev.fromRole === 'atk' ? '' : 'crit');
    if (ev.transfer) {
      const resEl = elByUid(ui, ev.transfer.toId);
      const rc = centerOf(resEl);
      if (rc) { spawnBoom(layer, rc.x, rc.y, 0.8); spawnFloat(layer, rc.x, rc.y, `-${ev.transfer.dmg}`, 'crit'); }
    }
    if (toEl && toEl.classList) toEl.classList.add('hit');
  }
  for (const d of (last.destroyed || [])) {
    const el = elByUid(ui, d.id);
    const c = centerOf(el);
    if (c) spawnFloat(layer, c.x, c.y - 16, '损毁！', 'kill');
  }
  if (last.heal) {
    const el = elByUid(ui, last.heal.unitId);
    const c = centerOf(el);
    if (c) { spawnFloat(layer, c.x, c.y - 8, `+${last.heal.heal} 战力`, 'heal'); spawnBoom(layer, c.x, c.y, 0.6); }
  }
  await wait(ui, 320);
}
function nodeCenter(ui, key) {
  return centerOf(ui.root.querySelector(`[data-node="${key}"]`));
}
async function playAdvance(ui, last) {
  const layer = fxLayer(ui);
  if (!layer || !last.advance) return;
  const atkSide = last.atkSide;
  const stage = last.advance.R;
  const nodeKey = stage >= 4 ? 'core' : (['', 'contact', 'front', 'depth'][stage] || 'core');
  const nodeMine = atkSide === 'player' ? nodeKey : { contact: 'contact', front: 'mine', depth: 'mine', core: 'core' }[nodeKey] || 'contact';
  const c = nodeCenter(ui, nodeMine);
  if (c) {
    if (last.advance.R >= 4) spawnFloat(layer, c.x, c.y, '全面突破！', 'advance');
    else spawnFloat(layer, c.x, c.y, `推进至${stage === 1 ? '接触线' : stage === 2 ? '敌方前沿' : '敌方纵深'}`, 'advance');
  }
  const map = ui.root.querySelector('#btv-map');
  if (map) { map.classList.remove('retreat'); void map.offsetWidth; map.classList.add('retreat'); }
  await wait(ui, 260);
}
async function playCoreStrike(ui, last) {
  const layer = fxLayer(ui);
  if (!layer) return;
  const coreKey = last.atkSide === 'player' ? 'foe' : 'mine';
  const coreEl = ui.root.querySelector(`#btv-core-${coreKey === 'foe' ? 'enemy' : 'player'}`);
  const coreCenter = centerOf(coreEl);
  if (coreEl) { coreEl.classList.remove('hit'); void coreEl.offsetWidth; coreEl.classList.add('hit'); }
  flashScreen(ui, true);
  shake(ui, 500);
  spawnFloat(layer, coreCenter ? coreCenter.x : window.innerWidth * 0.9, coreCenter ? coreCenter.y - 30 : window.innerHeight * 0.42, '核心打击', 'crit');
  for (const ev of (last.coreStrikeEvents || [])) {
    if (ui.closed) return;
    const toEl = elByUid(ui, ev.toId);
    const to = centerOf(toEl);
    const from = coreCenter || to;
    if (!from || !to) continue;
    spawnBeam(layer, from, to, 'core');
    await wait(ui, 24);
    spawnBoom(layer, to.x, to.y, 1.3);
    spawnFloat(layer, to.x, to.y, `-${Math.round(ev.dmg)}`, 'crit');
  }
  await wait(ui, 360);
}

// ---------- 绘制入口 ----------
export function renderBattle(root, state, battle, actions = {}) {
  if (!root) return;
  if (!battle || !battle.units) {
    root.innerHTML = `<div class="btv-host-empty">暂无战斗数据。请在推进战役时等待战斗触发。</div>`;
    return;
  }
  ensureStyles();
  if (active && active.root === root) closeBattleModal();
  const ui = makeUI(root, state, battle, actions);
  active = ui;
  paint(ui);
  return ui;
}
export function openBattleModal(state, battle, actions = {}) {
  ensureStyles();
  if (typeof document === 'undefined') return null;
  let root = document.getElementById('modal-root');
  if (!root) { root = document.createElement('div'); root.id = 'modal-root'; document.body.appendChild(root); }
  if (active) closeBattleModal();
  root.innerHTML = '';
  const host = document.createElement('div');
  host.className = 'btv-host';
  root.appendChild(host);
  if (document.body) document.body.classList.add('btv-open');
  renderBattle(host, state, battle, actions);
  return host;
}
export function closeBattleModal() {
  if (active) { active.closed = true; clearTimers(active); hideCardTip(active); active = null; }
  if (typeof document === 'undefined') return;
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  if (document.body) document.body.classList.remove('btv-open');
}
export default { renderBattle, openBattleModal, closeBattleModal };
