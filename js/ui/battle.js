// ============================================================
// js/ui/battle.js — 《Muv-Luv 前线部队》可视化战斗界面
//  - 全屏战场：assets 场景背景 + 双方 TSF/BETA 立绘 + 机师头像 + HP 条
//  - 中央棒球钻石垒包（R1/R2/R3 跑者），直击中枢时本垒闪烁
//  - 每打席动画：攻守卡牌对撞 → 命中光束/爆炸/伤害浮动/屏幕震动；未命中 OUT 印章
//  - R1—R4 大号结果牌；底部战术手牌；战报滚动条；结算画面
//  - 自动战斗由本模块循环 actions.step(null) 实现（逐打席播放动画）
//
// 对外接口（保持）：
//   renderBattle(root, state, battle, actions)
//   openBattleModal(state, battle, actions)
//   closeBattleModal()
//   default { renderBattle, openBattleModal, closeBattleModal }
//
// actions 约定（app.js 提供）：{ step(cardId)->{done,result}|null, finish(result), auto(), pickCard() }
// 只依赖 js/core/util.js 与 js/data/assets.js；素材全部本地，无外网请求。
// ============================================================
import { escapeHtml, clamp, seatLabel } from '../core/util.js';
import { mechaArt, betaArt, pilotPortrait, scene } from '../data/assets.js';

/* global document, window */

const CSS_ID = 'btv-css';
const CSS_HREF = 'css/battle.css';
const MAX_AUTO_STEPS = 420;
const SIDE_CN = { player: '我方', enemy: 'BETA' };
const HALF_CN = { top: '上半局', bottom: '下半局' };
const FAMILY_LABEL = {
  CHG: '突进', FIR: '火力压制', SNP: '狙击点杀', REC: '侦察索敌',
  GRD: '阵形拦截', C2: '指挥支援', SPC: '特殊',
  // 数据层备用键（03 v1 命名）
  ASSAULT: '突进', FIRE: '火力压制', SNIPE: '狙击点杀', GUARD: '阵形拦截', RECON: '侦察索敌', MOB: '机动',
};
const STAT_LABEL = {
  ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程',
  SNS: '索敌', CMD: '指挥力', EXE: '执行力', TL: '战术等级',
};
const LOG_CLASS = {
  start: 'blue', draw: 'muted', cards: 'blue', calc: 'muted', out: 'red',
  result: 'gold', damage: 'orange', crash: 'red', hp: 'muted', deploy: 'green',
  half: 'blue', pitch: 'blue', route: 'blue',
};
const RESULT_NAME = { 1: '局部渗入', 2: '中央突破', 3: '斩首威胁', 4: '直击中枢' };

// 当前打开的战斗控制器（同一时间只允许一个全屏战斗）
let active = null;
let uidSeed = 0;

// ---------- 素材 / 小工具 ----------
function esc(s) { return escapeHtml(s == null ? '' : String(s)); }
const reducedMotion = () => {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
};

function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = CSS_HREF;
  document.head.appendChild(link);
}

function artFor(unit) {
  if (!unit) return mechaArt('F-4');
  if (unit.side === 'enemy') return betaArt(unit.chassisId);
  return mechaArt(unit.chassisId || 'F-4');
}
function portraitFor(unit) {
  if (!unit || unit.side === 'enemy') return null;
  const pilot = unit.pilot || { id: unit.pilotId || unit.id, name: unit.pilotName || unit.name, gender: 'F' };
  try { return pilotPortrait(pilot); } catch (e) { return pilotPortrait({ id: unit.id, name: unit.name, gender: 'F' }); }
}
function unitLabel(unit) {
  if (!unit) return '空席';
  if (!unit.present) return '空席';
  return unit.name || '单位';
}
function seatCn(unit) {
  if (!unit) return '';
  if (unit.label) return unit.label;
  if (unit.seat) { try { return seatLabel(unit.seat); } catch (e) { return unit.seat; } }
  return unit.reserveIndex >= 0 ? `预备 ${unit.reserveIndex + 1}` : '';
}
function pct(hp, maxHp) {
  if (!maxHp || maxHp <= 0) return 0;
  return clamp((hp / maxHp) * 100, 0, 100);
}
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
function hpSnapshot(battle) {
  const map = new Map();
  for (const side of ['player', 'enemy']) {
    battle.units[side].forEach((u, idx) => {
      if (!u || !u.id) return;
      map.set(u.id, {
        side,
        hp: Math.max(0, u.hp || 0),
        maxHp: u.maxHp || 0,
        field: idx < 9,
        present: !!u.present,
        alive: !!u.alive,
        name: u.name,
      });
    });
  }
  return map;
}
function currentHp(battle, uid) {
  for (const side of ['player', 'enemy']) {
    const u = battle.units[side].find(x => x && x.id === uid);
    if (u) return Math.max(0, u.hp || 0);
  }
  return 0;
}
function cardBoostInfo(card) {
  const b = card && card.boost;
  if (!b) return { stat: card && card.primary ? card.primary : 'ACC', val: 1 };
  if (typeof b === 'object' && typeof b.stat === 'string') return { stat: b.stat, val: Number(b.val) || 1 };
  if (typeof b === 'object') {
    const keys = Object.keys(b);
    if (keys.length) {
      // 优先显示 TL / 判定属性
      const preferred = keys.find(k => k === 'TL') || keys.find(k => ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'].includes(k)) || keys[0];
      return { stat: preferred, val: Number(b[preferred]) || 1 };
    }
  }
  return { stat: card && card.primary ? card.primary : 'ACC', val: 1 };
}

// ---------- 计时器（关闭时统一清理） ----------
function makeUI(root, state, battle, actions) {
  const ui = {
    root, state, battle, actions: actions || {},
    busy: false, auto: false, closed: false, fast: false,
    timers: new Set(), resolvers: new Map(),
    sceneName: 'battle1',
    created: Date.now(),
  };
  return ui;
}
function sleep(ui, ms) {
  if (reducedMotion()) ms = Math.min(ms, 60);
  if (ui.fast) ms = Math.min(ms, 50);
  if (ui.closed) return Promise.resolve();
  return new Promise(resolve => {
    const id = setTimeout(() => { ui.timers.delete(id); ui.resolvers.delete(id); resolve(); }, Math.max(0, ms));
    ui.timers.add(id);
    ui.resolvers.set(id, resolve);
  });
}
function clearTimers(ui) {
  for (const id of Array.from(ui.timers)) {
    clearTimeout(id);
    const r = ui.resolvers.get(id);
    if (r) { try { r(); } catch (e) { /* ignore */ } }
  }
  ui.timers.clear();
  ui.resolvers.clear();
}

// ---------- 渲染：单位 ----------
function renderUnitTags(u) {
  const tags = [];
  if (u.runner) tags.push(`<span class="btv-tag gold">垒上 R${u.runner}</span>`);
  if (u.adapt > 0 && u.present && u.alive) tags.push('<span class="btv-tag">适配期</span>');
  if (u.destroyed || !u.alive) {
    tags.push(`<span class="btv-tag red">击坠${u.pilotOutcome ? '·' + esc(u.pilotOutcome) : ''}</span>`);
  } else if (u.maxHp > 0 && u.hp / u.maxHp < 0.35) {
    tags.push('<span class="btv-tag orange">大破</span>');
  }
  if (!tags.length) return '';
  return `<div class="btv-unit-tags">${tags.join('')}</div>`;
}

function renderFieldUnit(u, side) {
  if (!u) return '';
  const isEnemy = side === 'enemy';
  const destroyed = !u.present || u.destroyed || !u.alive;
  const cls = ['btv-unit', isEnemy ? 'beta' : 'my'];
  if (!u.present) cls.push('empty');
  if (u.present && (u.destroyed || !u.alive)) cls.push('destroyed');
  if (u.runner) cls.push('runner');
  const hp = Math.max(0, Math.round(u.hp || 0));
  const maxHp = Math.max(0, Math.round(u.maxHp || 0));
  const width = destroyed ? 0 : pct(hp, maxHp);
  const art = u.present ? artFor(u) : '';
  const portrait = !isEnemy && u.present ? portraitFor(u) : null;
  const tierBadge = isEnemy && u.tier != null && u.present ? `<span class="btv-badge-tier">T${Number(u.tier) + 1}</span>` : '';
  const seat = seatCn(u);
  const seatCode = u.seat || (u.reserveIndex >= 0 ? `R${u.reserveIndex + 1}` : '');
  const seatLine = isEnemy ? '集群' : seat;
  const sub = u.sub && u.sub !== u.name ? `<small>${esc(u.sub)}</small>` : '';
  const hpText = destroyed ? (u.present ? '击坠' : '—') : `${hp}/${maxHp}`;
  return `<div class="${cls.join(' ')}" data-uid="${esc(u.id || '')}" data-side="${side}" title="${esc(unitLabel(u) + ' · ' + seat)}">
    <div class="btv-unit-art">
      ${u.present ? `<img class="btv-mech" src="${art}" alt="">` : '<div class="btv-empty-mark">空席</div>'}
      ${portrait ? `<img class="btv-portrait" src="${portrait}" alt="">` : ''}
      ${tierBadge}
      ${renderUnitTags(u)}
    </div>
    <div class="btv-unit-meta">
      <div class="btv-unit-seat"><b>${esc(seatCode)}</b>${esc(seatLine)}</div>
      <div class="btv-unit-name">${esc(unitLabel(u))} ${sub}</div>
      <div class="btv-unit-hprow">
        <div class="btv-hpbar"><i style="width:${width}%"></i></div>
        <span class="btv-hpnum">${hpText}</span>
      </div>
    </div>
  </div>`;
}

function renderReserveUnit(u, side) {
  if (!u) return '';
  const isEnemy = side === 'enemy';
  const cls = ['btv-res-unit'];
  if (!u.present) cls.push('deployed');
  else if (u.destroyed || !u.alive) cls.push('destroyed');
  const art = u.present ? artFor(u) : '';
  return `<div class="${cls.join(' ')}" title="${esc(unitLabel(u))}">
    ${u.present ? `<img src="${art}" alt="">` : '<span style="width:26px"></span>'}
    <span class="btv-res-info">
      <span>预备 ${u.reserveIndex >= 0 ? u.reserveIndex + 1 : ''}</span>
      <b>${u.present ? esc(unitLabel(u)) : '空'}</b>
    </span>
  </div>`;
}

function renderSidePanel(ui, side) {
  const b = ui.battle;
  const units = b.units[side] || [];
  const c = sideCounts(b)[side];
  const isEnemy = side === 'enemy';
  const field = units.slice(0, 9);
  const reserves = units.slice(9, 12);
  const headLabel = isEnemy ? 'BETA 集群' : '我方部队';
  const hpPctVal = c.maxHp > 0 ? (c.hp / c.maxHp) * 100 : 0;
  return `<section class="btv-side ${isEnemy ? 'beta' : 'my'}">
    <div class="btv-side-head">
      <b>${headLabel}</b>
      <span class="btv-side-stat">${c.alive}/12 在队</span>
      <span class="btv-flex"></span>
      <span class="btv-side-stat">HP ${Math.round(c.hp)}/${Math.round(c.maxHp)}</span>
    </div>
    <div class="btv-squad">${field.map(u => renderFieldUnit(u, side)).join('')}</div>
    <div class="btv-hpbar ${isEnemy ? 'beta' : ''}"><i style="width:${hpPctVal}%"></i></div>
    <div class="btv-reserves">
      <div class="btv-reserves-label">预备 · ${reserves.filter(u => u && u.present && u.alive).length}/3</div>
      <div class="btv-reserve-row">${reserves.map(u => renderReserveUnit(u, side)).join('')}</div>
    </div>
  </section>`;
}

// ---------- 渲染：中央钻石 / 垒包 ----------
function renderRunnerChip(ui, side, level) {
  const b = ui.battle;
  const run = (b.runners && b.runners[side] || []).find(r => r.level === level);
  if (!run) return '';
  const unit = (b.units[side] || []).find(u => u && u.id === run.unitId) || null;
  const isEnemy = side === 'enemy';
  const img = isEnemy ? betaArt(unit ? unit.chassisId : 'BETA-SOLDIER') : (unit ? portraitFor(unit) : null);
  const name = run.name || (unit ? unit.name : 'RUNNER');
  return `<div class="btv-runner-chip">
    <img src="${img || mechaArt('F-4')}" alt="">
    <span class="btv-runner-name">${esc(name)}</span>
  </div>`;
}

function renderDiamond(ui) {
  const b = ui.battle;
  const atkSide = (b.pending && b.pending.atkSide) || b.attackerSide || b.firstSide || 'player';
  const bases = [
    { base: 'home', label: '本垒', left: 50, top: 88, level: 0 },
    { base: '1b', label: '一垒 R1', left: 84, top: 57, level: 1 },
    { base: '2b', label: '二垒 R2', left: 50, top: 24, level: 2 },
    { base: '3b', label: '三垒 R3', left: 16, top: 57, level: 3 },
  ];
  return `<div class="btv-diamond-wrap">
    <svg class="btv-diamond-svg" viewBox="0 0 200 200" preserveAspectRatio="none" aria-hidden="true">
      <path class="btv-outfield" d="M100 178 L4 82 A150 150 0 0 1 196 82 Z"></path>
      <path class="btv-infield" d="M100 168 L14 82 Q100 8 186 82 Z"></path>
      <path class="btv-infield" d="M100 78 L40 120 L100 162 L160 120 Z"></path>
    </svg>
    ${bases.map(pos => {
      const chip = pos.level > 0 ? renderRunnerChip(ui, atkSide, pos.level) : '';
      return `<div class="btv-base ${chip ? 'on' : ''}" data-base="${pos.base}" style="left:${pos.left}%;top:${pos.top}%">
        ${chip}
        <span class="btv-base-line"></span>
        <span class="btv-base-label">${pos.label}</span>
      </div>`;
    }).join('')}
    <div class="btv-home-flash" id="btv-home-flash"></div>
    <div class="btv-batter-flag ${atkSide === 'enemy' ? 'beta' : ''}">
      ${SIDE_CN[atkSide] || atkSide} 进攻 · 第 ${b.pitch + 1} 打席
      ${(b.runners && b.runners[atkSide === 'player' ? 'enemy' : 'player'] || []).length
        ? ` · 对方垒上 ${(b.runners[atkSide === 'player' ? 'enemy' : 'player'] || []).length}` : ''}
    </div>
  </div>`;
}

function renderNews(ui) {
  const logs = (ui.battle.log || []).slice(-5);
  if (!logs.length) return '';
  return `<div class="btv-news">
    <div class="btv-news-title">战 报 · 实时</div>
    <div class="btv-news-list">
      ${logs.map((e, i) => `<div class="btv-news-line ${LOG_CLASS[e.type] || ''} ${i === logs.length - 1 ? 'new' : ''}">${esc(e.text)}</div>`).join('')}
    </div>
  </div>`;
}

// ---------- 渲染：顶栏 ----------
function renderTop(ui) {
  const b = ui.battle;
  const counts = sideCounts(b);
  const atkSide = (b.pending && b.pending.atkSide) || b.attackerSide || b.firstSide || 'player';
  const outs = b.outs || 0;
  const halfCn = b.half === 'top' ? '上半局' : '下半局';
  const halfSide = b.firstSide === 'player'
    ? (b.half === 'top' ? 'player' : 'enemy')
    : (b.half === 'top' ? 'enemy' : 'player');
  const dots = [0, 1, 2].map(i => `<span class="btv-out-dot ${i < outs ? 'on' : ''}"></span>`).join('');
  const myPct = counts.player.maxHp > 0 ? counts.player.hp / counts.player.maxHp * 100 : 0;
  const enPct = counts.enemy.maxHp > 0 ? counts.enemy.hp / counts.enemy.maxHp * 100 : 0;
  return `<header class="btv-top">
    <div class="btv-scoreboard">
      <div class="btv-flag my">
        <div>
          <div>我方 <span class="btv-flag-sub">UN 混成部队</span></div>
        </div>
        <div style="margin-left:auto;text-align:right">
          <div class="btv-flag-num">${counts.player.alive}</div>
          <div class="btv-flag-sub">在队 / 12</div>
        </div>
      </div>
      <div class="btv-mid">
        <div class="btv-inning">第 ${b.innings} 局<span class="btv-half ${halfSide === 'enemy' ? 'beta' : ''}">${halfCn} · ${SIDE_CN[halfSide]}进攻</span></div>
        <div class="btv-meta">
          <span class="btv-outs">出局 ${dots}</span>
          <span>打席 <b>${(b.pitch || 0) + 1}</b></span>
          <span>进攻方 <b>${SIDE_CN[atkSide] || atkSide}</b></span>
          <span>先攻 <b>${SIDE_CN[b.firstSide] || '—'}</b></span>
        </div>
        <div class="btv-hpline">
          <div class="btv-hp-side">
            <div class="btv-hp-label"><span>我方剩余 HP</span><b>${Math.round(counts.player.hp)} / ${Math.round(counts.player.maxHp)}</b></div>
            <div class="btv-hpbar"><i style="width:${myPct}%"></i></div>
          </div>
          <div class="btv-hp-side">
            <div class="btv-hp-label"><span>BETA 剩余 HP</span><b>${Math.round(counts.enemy.hp)} / ${Math.round(counts.enemy.maxHp)}</b></div>
            <div class="btv-hpbar beta"><i style="width:${enPct}%"></i></div>
          </div>
        </div>
      </div>
      <div class="btv-flag beta">
        <div style="text-align:left">
          <div class="btv-flag-num">${counts.enemy.alive}</div>
          <div class="btv-flag-sub">集群 / 12</div>
        </div>
        <div>BETA <span class="btv-flag-sub">集团军</span></div>
      </div>
      <button class="btv-close" id="btv-close" title="收起战斗界面（战斗保留）">×</button>
    </div>
  </header>`;
}

// ---------- 渲染：手牌 ----------
function playerDraw(battle) {
  const p = battle.pending;
  if (!p) return null;
  return p.atkSide === 'player' ? p.atkDraw : p.defDraw;
}

function renderHand(ui) {
  const b = ui.battle;
  if (b.result) return '';
  const cards = b.hand || [];
  const roleTxt = b.handRole === 'DEF' ? '我方防守 · 选择防御战术' : '我方进攻 · 选择进攻战术';
  if (!cards.length) {
    return `<div class="btv-hand-wrap">
      <div class="btv-hand-head"><b>手牌</b><span>${roleTxt}</span></div>
      <div class="btv-hand"><div class="btv-card-empty">本打席无手牌（无可用单位）</div></div>
    </div>`;
  }
  const draw = playerDraw(b);
  const n = cards.length;
  const html = cards.map((card, i) => {
    const entry = draw && draw.draws ? draw.draws[i] : null;
    const unit = entry && entry.unit ? entry.unit : null;
    const art = unit ? artFor(unit) : mechaArt('F-4');
    const bi = cardBoostInfo(card);
    const boostTxt = bi.stat === 'TL'
      ? `战术等级 ${bi.val > 0 ? '+' : ''}${bi.val} TL`
      : `${STAT_LABEL[bi.stat] || bi.stat} ${bi.val > 0 ? '+' : ''}${bi.val}Δ`;
    const rot = (i - (n - 1) / 2) * 2.4;
    const tl0 = card.tl ? card.tl[0] : '?';
    const tl1 = card.tl ? card.tl[1] : '?';
    const fam = FAMILY_LABEL[card.family] || card.family || '战术';
    return `<button class="btv-card ${card.side === 'DEF' ? 'def' : ''}" data-card="${esc(card.uid)}"
      style="transform:rotate(${rot.toFixed(2)}deg);z-index:${10 + i};animation-delay:${i * 40}ms"
      title="${esc(card.desc || '')}">
      <div class="btv-card-art">
        <span class="btv-card-side">${card.side === 'DEF' ? '防守' : '进攻'}</span>
        <img src="${art}" alt="">
      </div>
      <div class="btv-card-body">
        <div class="btv-card-title">${esc(card.name || '战术')}</div>
        <div class="btv-card-sub"><span>${esc(fam)}</span><span>TL <b>${tl0}—${tl1}</b></span></div>
        <div class="btv-card-boost">${esc(boostTxt)}</div>
      </div>
    </button>`;
  }).join('');
  return `<div class="btv-hand-wrap">
    <div class="btv-hand-head"><b>手牌</b><span>${roleTxt}</span><span class="btv-hint">点击卡牌结算本打席 · 共 ${cards.length} 张</span></div>
    <div class="btv-hand">${html}</div>
  </div>`;
}

function renderActions(ui) {
  const b = ui.battle;
  if (b.result) return '';
  const autoTxt = ui.auto ? '自动战斗中…' : '自动战斗';
  return `<div class="btv-actions-col">
    <button class="btv-btn primary" id="btv-auto" ${ui.busy ? 'disabled' : ''}>${autoTxt}</button>
    <button class="btv-btn ghost" id="btv-fast" title="跳过大部分动画">${ui.fast ? '动画：关' : '动画：开'}</button>
    <div class="btv-actions-hint">点击手牌结算一个打席；自动战斗会逐打席播放动画。</div>
  </div>`;
}

// ---------- 渲染：结算 ----------
function renderResult(ui) {
  const b = ui.battle;
  const r = b.result;
  if (!r) return '';
  const win = r.winner === 'player';
  const lose = r.winner === 'enemy';
  const cls = win ? 'win' : lose ? 'lose' : 'draw';
  const big = win ? '胜 利' : lose ? '败 北' : '双方脱离';
  const summary = r.summary || '';
  const p = r.player || {};
  const e = r.enemy || {};
  return `<div class="btv-result">
    <div class="btv-result-card ${cls}">
      <div class="btv-result-kicker">BATTLE RESULT · ${esc(b.createdAt ? `${b.createdAt.year} 年 W${b.createdAt.week}` : '')}</div>
      <div class="btv-result-big">${big}</div>
      <div class="btv-result-sub">${esc(summary)}</div>
      <div class="btv-res-grid">
        <div class="btv-res-cell"><div class="k">局数 / 打席</div><div class="v">${r.innings || b.innings} <small>/ ${r.pitches || b.pitch}</small></div></div>
        <div class="btv-res-cell"><div class="k">我方 毁 / 阵亡</div><div class="v">${p.destroyed || 0} <small>/ ${p.deaths || 0}</small></div></div>
        <div class="btv-res-cell"><div class="k">BETA 毁 / 阵亡</div><div class="v">${e.destroyed || 0} <small>/ ${e.deaths || 0}</small></div></div>
        <div class="btv-res-cell"><div class="k">我方 重伤 / 生还</div><div class="v">${p.injured || 0} <small>/ ${p.survived || 0}</small></div></div>
      </div>
      <div class="btv-result-actions">
        <button class="btv-btn primary" id="btv-return">返回战后结算</button>
      </div>
    </div>
  </div>`;
}

// ---------- 总绘制 ----------
function renderScreen(ui) {
  const b = ui.battle;
  const busyCls = ui.busy ? 'btv-busy' : '';
  return `<div class="btv ${busyCls}" data-phase="${b.result ? 'result' : 'battle'}">
    <div class="btv-bg" style="background-image:url('${scene(ui.sceneName)}')"></div>
    <div class="btv-vignette"></div>
    <div class="btv-scanlines"></div>
    ${renderTop(ui)}
    <main class="btv-field">
      ${renderSidePanel(ui, 'player')}
      <section class="btv-center">${renderDiamond(ui)}${renderNews(ui)}</section>
      ${renderSidePanel(ui, 'enemy')}
    </main>
    <footer class="btv-bottom">
      ${renderHand(ui)}
      ${renderActions(ui)}
    </footer>
    <div class="btv-fx"></div>
    ${renderResult(ui)}
  </div>`;
}

function paint(ui) {
  if (!ui || ui.closed) return;
  ui.root.innerHTML = renderScreen(ui);
  bindEvents(ui);
}

// ---------- 事件绑定 ----------
function bindEvents(ui) {
  const q = sel => ui.root.querySelector(sel);
  const close = q('#btv-close');
  if (close) close.addEventListener('click', () => closeBattleModal());
  const ret = q('#btv-return');
  if (ret) ret.addEventListener('click', () => finishBattle(ui));
  const fast = q('#btv-fast');
  if (fast) fast.addEventListener('click', () => {
    if (ui.busy) return;
    ui.fast = !ui.fast;
    paint(ui);
  });
  const autoBtn = q('#btv-auto');
  if (autoBtn) autoBtn.addEventListener('click', () => startAuto(ui));
  ui.root.querySelectorAll('[data-card]').forEach(btn => {
    btn.addEventListener('click', () => onCardClick(ui, btn.getAttribute('data-card'), btn));
  });
}

function applyBusy(ui, on) {
  ui.busy = on === undefined ? ui.busy : !!on;
  const btv = ui.root.querySelector('.btv');
  if (btv) btv.classList.toggle('btv-busy', ui.busy);
  ui.root.querySelectorAll('[data-card],#btv-auto,#btv-fast').forEach(el => {
    if (el.id === 'btv-fast') return;
    el.disabled = ui.busy;
  });
  const autoBtn = ui.root.querySelector('#btv-auto');
  if (autoBtn && ui.busy) autoBtn.textContent = ui.auto ? '自动战斗中…' : '结算中…';
}

// ---------- 结算入口 ----------
function stepBattle(ui, cardId) {
  const fn = ui.actions && (typeof ui.actions.step === 'function' ? ui.actions.step : null);
  if (!fn) return null;
  try { return fn(cardId); } catch (e) { console.error('[battle-ui] step 失败', e); return null; }
}

function finishBattle(ui) {
  if (!ui) return;
  const r = (ui.battle && ui.battle.result) || {};
  if (ui.actions && typeof ui.actions.finish === 'function') {
    try { ui.actions.finish(r); return; } catch (e) { console.error('[battle-ui] finish 失败', e); }
  }
  closeBattleModal();
}

// ---------- 手动选牌 ----------
async function onCardClick(ui, cardId, btn) {
  if (!ui || ui.closed || ui.busy || (ui.battle && ui.battle.result)) return;
  // 兼容旧接口：只有 actions.pickCard 时交由 app 重新打开界面
  if (!(ui.actions && typeof ui.actions.step === 'function')) {
    if (typeof ui.actions.pickCard === 'function') {
      applyBusy(ui, true);
      btn.classList.add('selected');
      await sleep(ui, 160);
      ui.actions.pickCard(cardId);
    }
    return;
  }
  ui.busy = true;
  applyBusy(ui, true);
  btn.classList.add('selected');
  await sleep(ui, 170);
  if (ui.closed) return;
  const before = hpSnapshot(ui.battle);
  const res = stepBattle(ui, cardId);
  if (!res) { ui.busy = false; applyBusy(ui, false); return; }
  const last = ui.battle.last;
  await animatePitch(ui, before, last);
  if (ui.closed) return;
  ui.busy = false;
  paint(ui);
}

// ---------- 自动战斗（逐打席动画） ----------
async function startAuto(ui) {
  if (!ui || ui.closed || ui.busy || (ui.battle && ui.battle.result)) return;
  if (!(ui.actions && typeof ui.actions.step === 'function')) {
    if (typeof ui.actions.auto === 'function') { ui.actions.auto(); return; }
    return;
  }
  ui.auto = true;
  ui.busy = true;
  applyBusy(ui, true);
  let guard = 0;
  while (!ui.closed && !ui.battle.result && guard++ < MAX_AUTO_STEPS) {
    await sleep(ui, 360 + Math.random() * 220);
    if (ui.closed) break;
    if (ui.battle.result) break;
    const before = hpSnapshot(ui.battle);
    const res = stepBattle(ui, null);
    if (!res) break;
    const last = ui.battle.last;
    await animatePitch(ui, before, last);
    if (ui.closed) break;
    if (ui.battle.result || res.done) break;
    paint(ui); // 刷新界面，保持 busy 状态继续自动
  }
  ui.auto = false;
  ui.busy = false;
  if (!ui.closed) paint(ui);
}

// ---------- 动画基础 ----------
function fx(ui) { return ui.root.querySelector('.btv-fx'); }
function unitEl(ui, uid) {
  if (!uid) return null;
  return ui.root.querySelector(`[data-uid="${uid}"]`);
}
function centerOf(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r || r.width === 0 || r.height === 0) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, rect: r };
}
function addFx(ui, el, ms) {
  const layer = fx(ui);
  if (!layer) return null;
  layer.appendChild(el);
  if (ms) setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, ms);
  return el;
}
function shake(ui, ms = 380) {
  const btv = ui.root.querySelector('.btv');
  if (!btv) return;
  btv.classList.remove('btv-shake');
  void btv.offsetWidth;
  btv.classList.add('btv-shake');
  setTimeout(() => btv.classList.remove('btv-shake'), ms);
}
function flashScreen(ui) {
  const el = document.createElement('div');
  el.className = 'btv-flash';
  addFx(ui, el, 380);
}
function flashHome(ui) {
  const el = ui.root.querySelector('#btv-home-flash');
  if (!el) return;
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
}

// ---------- 动画：攻守卡牌对撞 ----------
function clashCardHtml(last, which) {
  const isAtk = which === 'atk';
  const card = isAtk ? last.atkCard : last.defCard;
  const sideCn = isAtk ? (last.atkSide === 'player' ? '我方·进攻' : 'BETA·进攻') : (last.defSide === 'player' ? '我方·防守' : 'BETA·防守');
  const art = isAtk ? artFor(last.__atkArtUnit) : artFor(last.__defArtUnit);
  const tl = isAtk ? last.atkTL : last.defTL;
  const fam = card ? (FAMILY_LABEL[card.family] || card.family || '战术') : '战术';
  return `<div class="btv-clash-card ${isAtk ? 'atk' : 'def'}">
    <div class="btv-clash-art"><img src="${art}" alt=""></div>
    <div class="btv-clash-side">${esc(sideCn)}</div>
    <div class="btv-clash-name">${esc(card ? card.name : '战术')}</div>
    <div class="btv-clash-tl">${esc(fam)} · TL <b>${tl}</b></div>
  </div>`;
}

async function showClash(ui, last) {
  const layer = fx(ui);
  if (!layer || !last) return;
  const b = ui.battle;
  const unitsOf = side => b.units[side] || [];
  const atkUnits = unitsOf(last.atkSide);
  const defUnits = unitsOf(last.defSide);
  last.__atkArtUnit = atkUnits[0] || atkUnits[1] || null;
  last.__defArtUnit = defUnits[1] || defUnits[0] || null;
  const el = document.createElement('div');
  el.className = 'btv-clash';
  el.innerHTML = `${clashCardHtml(last, 'atk')}
    <div class="btv-clash-vs">VS</div>
    ${clashCardHtml(last, 'def')}
    <div class="btv-clash-delta">A = TL ${last.atkTL} − TL ${last.defTL} + K ${last.K >= 0 ? '+' : ''}${last.K} = <b>${last.A > 0 ? '+' : ''}${last.A}</b> · 加成 ×${last.factor}</div>`;
  layer.appendChild(el);
  await sleep(ui, ui.fast ? 60 : 430);
  try { el.remove(); } catch (e) { /* ignore */ }
}

function showStamp(ui, text) {
  const el = document.createElement('div');
  el.className = 'btv-stamp';
  el.textContent = text;
  addFx(ui, el, 1000);
}

function showResultBadge(ui, R) {
  const el = document.createElement('div');
  el.className = `btv-result-badge r${R}`;
  el.innerHTML = `<div class="btv-r-code">R${R}</div><div class="btv-r-name">${RESULT_NAME[R] || ''}</div>`;
  addFx(ui, el, 1500);
}

function spawnBoom(layer, x, y, scale = 1) {
  const boom = document.createElement('div');
  boom.className = 'btv-boom';
  boom.style.left = `${x}px`;
  boom.style.top = `${y}px`;
  layer.appendChild(boom);
  if (boom.animate) {
    boom.animate([
      { transform: `translate(-50%,-50%) scale(${0.25 * scale})`, opacity: 1 },
      { transform: `translate(-50%,-50%) scale(${2.6 * scale})`, opacity: 0.85, offset: 0.45 },
      { transform: `translate(-50%,-50%) scale(${3.6 * scale})`, opacity: 0 },
    ], { duration: 420, easing: 'ease-out' }).onfinish = () => boom.remove();
  } else setTimeout(() => boom.remove(), 420);
  // 爆炸粒子
  const count = 5;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'btv-boom';
    p.style.width = '6px';
    p.style.height = '6px';
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.background = 'radial-gradient(circle,#fff,#ffb84d 50%,rgba(248,81,73,0))';
    layer.appendChild(p);
    const ang = Math.random() * Math.PI * 2;
    const dist = 26 + Math.random() * 42;
    const dx = Math.cos(ang) * dist;
    const dy = Math.sin(ang) * dist;
    if (p.animate) {
      p.animate([
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.4)`, opacity: 0 },
      ], { duration: 380 + Math.random() * 180, easing: 'ease-out' }).onfinish = () => p.remove();
    } else setTimeout(() => p.remove(), 420);
  }
}

function spawnFloat(layer, x, y, text, cls = '') {
  const el = document.createElement('div');
  el.className = `btv-float ${cls}`;
  el.textContent = text;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  layer.appendChild(el);
  setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, 1150);
}

function spawnBeam(layer, from, to, isEnemy) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const beam = document.createElement('div');
  beam.className = `btv-beam ${isEnemy ? 'beta' : ''}`;
  beam.style.left = `${from.x}px`;
  beam.style.top = `${from.y}px`;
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

// ---------- 动画：一个打席 ----------
async function animatePitch(ui, before, last) {
  if (!last || ui.closed) return;
  await showClash(ui, last);
  if (ui.closed) return;
  if (!last.hit) {
    showStamp(ui, 'OUT');
    shake(ui, 260);
    await sleep(ui, ui.fast ? 80 : 520);
    return;
  }
  // 命中：结果牌 + 本垒闪烁
  showResultBadge(ui, last.R);
  if ((last.events && last.events.length) || last.R === 4) flashHome(ui);
  await sleep(ui, ui.fast ? 60 : 180);
  await playHitFx(ui, before, last);
  await sleep(ui, ui.fast ? 60 : 220);
}

async function playHitFx(ui, before, last) {
  const layer = fx(ui);
  if (!layer) return;
  const atkSide = last.atkSide;
  const defSide = last.defSide;
  const b = ui.battle;
  // 发射源：本打席打者所在单位（找不到则攻方第一个参战单位）
  let originEl = last.batter ? unitEl(ui, last.batter.id) : null;
  if (!originEl && last.participants && last.participants.length) originEl = unitEl(ui, last.participants[0].id);
  if (!originEl) {
    const atkUnits = b.units[atkSide] || [];
    const any = atkUnits.find(u => u && u.present && u.alive);
    originEl = any ? unitEl(ui, any.id) : null;
  }
  const origin = centerOf(originEl);
  const from = origin || { x: window.innerWidth * (atkSide === 'player' ? 0.3 : 0.7), y: window.innerHeight * 0.42 };
  // 目标：本打席前仍在场的守方出击席单位
  const targets = [];
  if (before) {
    for (const [uid, snap] of before) {
      if (snap.side !== defSide) continue;
      if (!snap.field || !snap.present || !snap.alive) continue;
      targets.push(uid);
    }
  }
  const destroyedList = Array.isArray(last.destroyed) ? last.destroyed : [];
  const outcomeByName = new Map();
  for (const d of destroyedList) outcomeByName.set(`${d.side}|${d.name}`, d.outcome || '击坠');
  flashScreen(ui);
  shake(ui, 420);
  let hitCount = 0;
  for (const uid of targets) {
    if (ui.closed) return;
    const el = unitEl(ui, uid);
    if (!el) continue;
    const c = centerOf(el);
    if (!c) continue;
    const hpBefore = before.get(uid) ? before.get(uid).hp : 0;
    const hpAfter = currentHp(b, uid);
    const dmg = Math.max(0, hpBefore - hpAfter);
    if (dmg <= 0) continue;
    hitCount++;
    spawnBeam(layer, from, c, atkSide === 'enemy');
    await sleep(ui, ui.fast ? 8 : 34);
    spawnBoom(layer, c.x, c.y, 1);
    const snap = before.get(uid);
    const outcome = outcomeByName.get(`${defSide}|${snap ? snap.name : ''}`);
    if (outcome) {
      spawnFloat(layer, c.x, c.y - 6, '击坠', 'kill');
      spawnFloat(layer, c.x, c.y - 3, `-${dmg}`, 'crit');
      spawnBoom(layer, c.x, c.y, 1.7);
    } else {
      spawnFloat(layer, c.x, c.y, `-${dmg}`, '');
    }
  }
  if (!hitCount) {
    // 未造成实际伤害（例如空席/全灭瞬间）：仍显示一次命中提示
    spawnFloat(layer, from.x, from.y - 30, 'HIT', 'crit');
  }
  // 直击中枢：垒包本垒再闪一次
  if (last.R === 4) flashHome(ui);
}

// ---------- 对外渲染 ----------
export function renderBattle(root, state, battle, actions = {}) {
  if (!root) return;
  if (!battle || !battle.units) {
    root.innerHTML = `<div class="empty">暂无战斗数据。请在推进战役时等待战斗触发。</div>`;
    return;
  }
  ensureStyles();
  if (active && active.root === root) closeBattleModal();
  const ui = makeUI(root, state, battle, actions);
  ui.sceneName = pickScene(battle);
  active = ui;
  paint(ui);
  return ui;
}

function pickScene(battle) {
  // 全部为本地场景；按战线/年份做一点风味变化
  const front = battle.frontId || '';
  if (front === 'FR-08') return 'hive';
  if (front === 'FR-04') return 'battle2';
  if (battle.createdAt && battle.createdAt.year >= 1995) return 'warrior';
  return 'battle1';
}

export function openBattleModal(state, battle, actions = {}) {
  ensureStyles();
  if (typeof document === 'undefined') return null;
  let root = document.getElementById('modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'modal-root';
    document.body.appendChild(root);
  }
  if (active) closeBattleModal();
  root.innerHTML = '';
  const host = document.createElement('div');
  host.className = 'btv-host';
  root.appendChild(host);
  if (typeof document !== 'undefined' && document.body) document.body.classList.add('btv-open');
  renderBattle(host, state, battle, actions);
  return host;
}

export function closeBattleModal() {
  if (active) {
    active.closed = true;
    clearTimers(active);
    active = null;
  }
  if (typeof document === 'undefined') return;
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  if (document.body) document.body.classList.remove('btv-open');
}

export default { renderBattle, openBattleModal, closeBattleModal };
