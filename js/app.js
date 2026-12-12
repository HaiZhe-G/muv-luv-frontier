// 应用入口：状态、路由、动作、事件/战斗集成
import * as State from './core/state.js';
import * as U from './core/util.js';
import { DATA } from './data/index.js';

// 智能体模块用动态导入：缺失时页面仍可打开并提示
let Campaign = {}, Training = {}, Base = {}, Tech = {}, Mecha = {}, Battle = {}, Board = {};
let Screens = {}, Modals = {}, BattleUI = {}, TraitTip = {};

const app = {
  state: null,
  tab: 'overview',
  els: {},
  eventQueue: []
};

const RES_SHORT = { CR: '资金', SUP: '物资', GE: 'G元素', FUEL: '燃料', PART: '备件', DATA: '数据', REP: '声望', POL: '政治' };

// 玩家可见属性数字统一 ×10（设计值 1 → 显示 10，6 → 60，20 → 200）；
// 只改显示，不改任何内部数值 / 公式 / 进度条比例。
const STAT_SCALE = 10;
function dispStat(v) { return Math.round((Number(v) || 0) * STAT_SCALE); }
function fmtDelta(v, scale = 1) {
  const n = Number(v) || 0;
  const s = n < 0 ? '−' : '+';
  return s + U.fmt(Math.abs(n) * scale);
}
function traitNameOf(id) {
  const t = (DATA.traits || []).find(x => x && x.id === id);
  return t ? (t.name || id) : (id || '未知特性');
}

async function loadModules() {
  const tries = [
    ['sim/campaign.js', m => Campaign = m],
    ['sim/training.js', m => Training = m],
    ['sim/base.js', m => Base = m],
    ['sim/tech.js', m => Tech = m],
    ['sim/mecha.js', m => Mecha = m],
    ['sim/battle.js', m => Battle = m],
    ['sim/board.js', m => Board = m],
    ['ui/screens.js', m => Screens = m],
    ['ui/modals.js', m => Modals = m],
    ['ui/trait_tip.js', m => TraitTip = m],
    ['ui/battle.js', m => BattleUI = m]
  ];
  for (const [path, set] of tries) {
    try { set(await import('./' + path)); }
    catch (e) { console.warn('[模块缺失]', path, e); }
  }
}

// ---------- 工具 ----------
function $(sel) { return document.querySelector(sel); }
function esc(s) { return U.escapeHtml(s); }
function toast(text, type = 'info') {
  if (Modals.toast) return Modals.toast(text, type);
  const root = $('#toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : '');
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
function front(state) { return DATA.fronts.find(f => f.id === state.frontId) || DATA.fronts[0]; }
function log(state, text, type = 'info') { State.log(state, text, type); }

// ---------- 渲染 ----------
function renderTopbar() {
  const s = app.state;
  app.els.date.textContent = `${s.year} 年 W${String(s.week).padStart(2, '0')} · ${front(s).name}`;
  app.els.resources.innerHTML = U.RES_KEYS.map(k => {
    const warn = (k === 'CR' && s.resources[k] < 2000) ? ' style="color:#f85149"' : '';
    return `<span class="res" title="${U.resourceLabel(k)}"><span>${RES_SHORT[k]}</span><b${warn} class="mono">${U.fmt(s.resources[k])}</b></span>`;
  }).join('');
  const tg = State.teamGrade(s);
  app.els.grade.innerHTML = `部队等级 <b>${tg.label}</b> <span class="muted small">(${tg.filled}/9 席 · 平均 ${dispStat(tg.n).toFixed(0)})</span>`;
  app.els.footStatus.textContent = `第 ${s.stats.weeks} 周 · 战斗 ${s.stats.battles} 场 · 胜 ${s.stats.wins} · 阵亡 ${s.stats.deaths}`;
  const oldResume = document.getElementById('btn-resume-battle');
  if (oldResume) oldResume.remove();
  if (s.battle && !s.battle.result) {
    const actionsEl = document.querySelector('#topbar .top-actions');
    if (actionsEl) {
      const b = document.createElement('button');
      b.id = 'btn-resume-battle';
      b.className = 'btn btn-sm btn-primary';
      b.textContent = '返回战斗';
      b.onclick = () => openBattleUI();
      actionsEl.insertBefore(b, actionsEl.firstChild);
    }
  }
}

function renderTabs() {
  document.querySelectorAll('#tabs .tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === app.tab);
  });
}

function renderScreen() {
  const root = app.els.screen;
  if (!Screens.renderScreen) {
    root.innerHTML = `<div class="panel"><h3 class="panel-title">界面模块未就绪</h3><p class="muted">js/ui/screens.js 尚未加载。请刷新或等待开发完成。</p>
      <p class="small muted">当前存档：${app.state.year} 年 W${app.state.week}，${app.state.units.length} 单位。</p></div>`;
    return;
  }
  try { Screens.renderScreen(root, app.state, actions, app.tab); }
  catch (e) {
    console.error(e);
    root.innerHTML = `<div class="panel"><h3 class="panel-title">界面渲染出错</h3><pre class="small muted" style="white-space:pre-wrap">${esc(String(e && e.stack || e))}</pre></div>`;
  }
}

function render() {
  renderTopbar();
  renderTabs();
  renderScreen();
}

// ---------- 动作 ----------
const actions = {
  getState: () => app.state,
  rerender: render,
  toast,
  setTab(tab) { app.tab = tab; renderTabs(); renderScreen(); },

  // v3：周训练盘（board.js）
  selectBoardTile,
  setBoardTeamFocus,
  handleBoardPlayResult,

  advanceWeek,
  advanceToEvent,
  advanceToEventOrBattle: advanceToEvent,
  showNextQueuedEvent,
  save() {
    const ok = State.saveGame(app.state);
    toast(ok ? '已保存' : '保存失败（浏览器存储不可用）', ok ? 'success' : 'error');
  },
  newGame() { confirmNewGame(); },
  startBattle,
  pickCard,
  autoBattle,
  finishBattle,
  chooseEvent,
  setPilotFocus,
  restPilot,
  recruitPilot,
  dismissPilot,
  chooseFront,
  selectFront: chooseFront,
  upgradeFacility,
  accelerateTech,
  equipWeapon,
  assignSeat,
  autoAssign,
  buyMecha,
  repairUnit,
  openMenu
};

function advanceWeek() {
  const s = app.state;
  if (s.battle) { toast('战斗进行中，请先结束战斗'); return; }
  if (s.year > 2001 || (s.year === 2001 && s.week >= 52)) { endCampaign(); return; }
  let r = null;
  try {
    r = Campaign.advanceWeek ? Campaign.advanceWeek(s) : fallbackAdvance(s);
  } catch (e) {
    console.error(e); toast('推进出错：' + e.message, 'error'); return;
  }
  if (r && r.events && r.events.length) app.eventQueue.push(...r.events);
  render();
  State.saveGame(s);
  if (s.battle) return;
  if (r && r.battleDue && !r.battle) { confirmBattle(r.enemy || r); return; }
  if (app.eventQueue.length) { const ev = app.eventQueue.shift(); showEvent(ev); return; }
  if (r && r.battle) { startBattle(r.enemy || {}); return; }
}

function fallbackAdvance(s) {
  // 核心模拟模块缺失时的兜底：训练 + 月结 + 年份推进
  try { Training.trainWeek && Training.trainWeek(s); } catch (e) { console.error(e); }
  if (s.week % 4 === 0) { try { Base.resourceTick && Base.resourceTick(s); } catch (e) { console.error(e); } }
  try { Tech.techTick && Tech.techTick(s); } catch (e) { console.error(e); }
  s.week++;
  if (s.week > 52) { s.week = 1; s.year++; }
  return { events: [], battleDue: false };
}

function advanceToEvent() {
  const s = app.state;
  for (let i = 0; i < 52; i++) {
    advanceWeek();
    if (s.battle || app.eventQueue.length) return;
    if (s.year > 2001) return;
  }
  toast('推进了 52 周，没有遇到事件或战斗');
}

// ---------- v3：周训练盘 ----------
// 选格：效果立即生效（成长/资源/训练卡），随后重渲染
function selectBoardTile(tileId) {
  const s = app.state;
  if (!Board || typeof Board.selectTile !== 'function') { toast('训练盘模块未就绪', 'error'); return; }
  let r;
  try { r = Board.selectTile(s, tileId); }
  catch (e) { console.error(e); toast('选择训练格失败：' + e.message, 'error'); return; }
  if (!r || !r.ok) { toast((r && r.reason) || '无法选择该训练格', 'warn'); return; }
  const gained = (r.applied || []).slice(0, 3).join('；');
  toast(`已选择「${r.tile.title}」${gained ? '：' + gained : ''}`, 'success');
  render();
  State.saveGame(s);
}
// 队伍训练重点：1—3 项，影响训练盘卡池/品质
function handleBoardPlayResult(result) {
  const s = app.state;
  if (!result) return;
  const events = (result.weekResult && Array.isArray(result.weekResult.events)) ? result.weekResult.events : [];
  if (events.length) app.eventQueue.push(...events);
  try { State.saveGame(s); } catch (e) { /* ignore */ }
  render();
  if (app.eventQueue.length) setTimeout(() => { const ev = app.eventQueue.shift(); showEvent(ev); }, 180);
}

function setBoardTeamFocus(list) {
  const s = app.state;
  if (!Board || typeof Board.setTeamFocus !== 'function') { toast('训练盘模块未就绪', 'error'); return; }
  const next = (Array.isArray(list) ? list : []).filter(Boolean).slice(0, 3);
  let r;
  try { r = Board.setTeamFocus(s, next); }
  catch (e) { console.error(e); toast('设置训练重点失败：' + e.message, 'error'); return; }
  if (!r || !r.ok) { toast((r && r.reason) || '训练重点设置失败', 'warn'); return; }
  toast('队伍训练重点：' + next.join(' / '), 'info');
  render();
  State.saveGame(s);
}

function confirmBattle(enemy) {
  const s = app.state;
  const body = `<p>战线：<b>${esc(front(s).name)}</b>　烈度：<b>${front(s).intensity}</b>/10</p>
    <p class="muted">BETA 集群正在接近，部队已进入战斗位置。是否出击？</p>
    <p class="small muted">敌方：${esc((enemy && enemy.name) || 'BETA 混成群')}</p>`;
  if (Modals.openModal) {
    Modals.openModal(body, {
      title: '战斗警报', okText: '出击', cancelText: '暂避（声望 −5）',
      onOk: () => { Modals.closeModal(); startBattle(enemy); },
      onCancel: () => { Modals.closeModal(); State.addRes(s, 'REP', -5); log(s, '部队暂避战斗，声望下降。', 'warn'); render(); }
    });
  } else {
    startBattle(enemy);
  }
}

function openBattleUI() {
  const s = app.state;
  if (!s.battle || !BattleUI.openBattleModal) return false;
  BattleUI.openBattleModal(s, s.battle, {
    pickCard,
    step: stepBattle,
    auto: () => { autoBattle(); },
    finish: finishBattle,
    resume: openBattleUI
  });
  return true;
}

function startBattle(enemy) {
  const s = app.state;
  if (!Battle.createBattle) { toast('战斗模块未就绪', 'error'); return; }
  let battle;
  try { battle = Battle.createBattle(s, enemy || {}); }
  catch (e) { console.error(e); toast('战斗创建失败：' + e.message, 'error'); return; }
  s.battle = battle;
  if (!BattleUI.openBattleModal) { autoBattle(); return; }
  openBattleUI();
}

function stepBattle(cardId) {
  const s = app.state;
  if (!s.battle || !Battle.battleStep) return null;
  try { return Battle.battleStep(s, s.battle, cardId); }
  catch (e) { console.error(e); toast('结算失败：' + e.message, 'error'); return null; }
}

function pickCard(cardId) {
  const r = stepBattle(cardId);
  if (!r) return;
  if (r.done) { finishBattle(r.result || app.state.battle.result); return; }
  if (BattleUI.renderBattle && BattleUI.openBattleModal) {
    BattleUI.openBattleModal(app.state, app.state.battle, { pickCard, step: stepBattle, auto: () => autoBattle(), finish: finishBattle });
  }
}

function autoBattle() {
  const s = app.state;
  if (!s.battle) return;
  if (!Battle.autoBattle) { toast('战斗模块未就绪', 'error'); return; }
  let result = null;
  try { result = Battle.autoBattle(s, s.battle); }
  catch (e) { console.error(e); toast('自动战斗失败：' + e.message, 'error'); return; }
  finishBattle((result && result.result) || (s.battle && s.battle.result) || { winner: 'draw' });
}

function finishBattle(result) {
  const s = app.state;
  const battle = s.battle || {};
  try {
    if (Campaign.finishBattle) Campaign.finishBattle(s, result || {}, battle);
    else {
      s.stats.battles++;
      if ((result || {}).winner === 'player') s.stats.wins++;
      State.addRes(s, 'REP', (result || {}).winner === 'player' ? 3 : 0);
    }
  } catch (e) { console.error(e); toast('战后结算出错：' + e.message, 'error'); }
  s.battle = null;
  if (Modals.closeModal) Modals.closeModal();
  try { if (BattleUI.closeBattleModal) BattleUI.closeBattleModal(); } catch (e) { console.warn(e); }
  const mr = document.getElementById('modal-root');
  if (mr && mr.querySelector('.modal-mask')) mr.innerHTML = '';
  log(s, `战斗结束：${(result || {}).winner === 'player' ? '我方胜利' : (result || {}).winner === 'enemy' ? '我方败北' : '双方脱离'}。`, 'battle');
  render();
  State.saveGame(s);
  const msg = (result || {}).winner === 'player' ? '战斗胜利' : (result || {}).winner === 'enemy' ? '战斗结束：我方失利' : '战斗结束';
  toast(msg, (result || {}).winner === 'player' ? 'success' : 'info');
  if (app.eventQueue.length) { const ev = app.eventQueue.shift(); showEvent(ev); }
}

// ---------- 事件 ----------
function showEvent(ev) {
  const s = app.state;
  const id = typeof ev === 'string' ? ev : ev && ev.id;
  const data = (typeof ev === 'object' && ev.title) ? ev : (DATA.events || []).find(e => e.id === id);
  if (!data) return;
  // 新 UI：视觉小说式事件弹窗（左立绘/场景，右对话框+选项），选择后在同一弹窗展示结果
  if (Screens.openEventModal) { Screens.openEventModal(s, data, actions); return; }
  // 兜底：Screens 模块缺失时用 modals 直接渲染，且保留结果反馈
  const choices = data.choices || [];
  const body = `<div class="event-text">${esc(data.text || '')}</div>
    <div class="hr"></div>
    <div class="event-choices">${choices.map((c, i) => `
      <button class="choice-card" data-choice="${i}">
        <b>${esc(c.text || ('选项 ' + (i + 1)))}</b>
        <div class="small muted">${esc(c.desc || '')}</div>
      </button>`).join('')}</div>`;
  if (!Modals.openModal) {
    // 最后兜底：直接结算第一个选项，并把结果用 toast 展示
    const r = chooseEvent(data.id, 0, { keepOpen: true });
    if (r && r.changes && r.changes.length) toast(`事件「${data.title}」：${r.changes.slice(0, 3).join('；')}`, 'success');
    return;
  }
  const overlay = Modals.openModal(body, { title: data.title || '事件', noFoot: true });
  const finish = () => {
    if (Modals.closeModal) Modals.closeModal();
    showNextQueuedEvent();
  };
  const doChoice = (i) => {
    const r = chooseEvent(data.id, i, { keepOpen: true });
    if (!r || r.ok === false) return;
    const dialog = overlay.querySelector('.event-choices');
    const box = overlay.querySelector('.modal-body') || overlay.querySelector('.sc-modal-body') || overlay;
    if (box) {
      box.innerHTML = `${renderChoiceResultHtml(r)}
        <div class="row" style="justify-content:flex-end;margin-top:10px">
          <button type="button" class="btn btn-primary" data-result-continue="1">${r.hasNext ? '继续（下一个事件）' : '确定'}</button>
        </div>`;
      box.querySelector('[data-result-continue]')?.addEventListener('click', finish);
    } else finish();
  };
  setTimeout(() => {
    (overlay || document).querySelectorAll('.choice-card').forEach(btn => {
      btn.addEventListener('click', () => doChoice(Number(btn.dataset.choice)));
    });
  }, 0);
}

// 事件选择结果 HTML（供 app 兜底 / 其他模块复用）
function renderChoiceResultHtml(r) {
  const changes = (r && r.changes) || [];
  return `<div class="event-result">
    <div class="event-result-head">选择结果</div>
    <p class="event-result-choice">你选择了「<b>${esc(r.choiceText || '继续')}</b>」</p>
    ${changes.length
      ? `<ul class="event-result-changes">${changes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`
      : '<p class="muted small">没有立即变化，但部队记录了这次决定。</p>'}
    <p class="event-result-log muted small">日志：${esc(r.logText || '')}</p>
  </div>`;
}

function showNextQueuedEvent() {
  if (!app.eventQueue.length) return false;
  const ev = app.eventQueue.shift();
  showEvent(ev);
  return true;
}

/** 选择事件选项：结算并返回结构化结果（供 screens.js 在弹窗内展示反馈）。
 *  opts.keepOpen=true 时不关闭弹窗，由 UI 负责展示结果后再决定何时关闭。 */
function chooseEvent(eventId, choiceIndex, opts = {}) {
  const s = app.state;
  const ev = (DATA.events || []).find(e => e.id === eventId);
  if (!ev) return { ok: false, reason: '事件数据缺失：' + eventId };
  const c = (ev.choices || [])[choiceIndex];
  const changes = (c && c.effects) ? applyEffects(c.effects, c) : [];
  if (ev.once) s.flags['ev_' + ev.id] = true;
  const logText = `事件「${ev.title}」：${c ? (c.text || '继续') : '继续'}`;
  log(s, logText, 'event');
  render();
  State.saveGame(s);
  const result = {
    ok: true, kind: 'event',
    eventId, eventTitle: ev.title || '事件',
    choiceIndex,
    choiceText: c ? (c.text || '继续') : '继续',
    changes,
    logText,
    hasNext: app.eventQueue.length > 0
  };
  if (opts.keepOpen !== true) {
    if (Modals.closeModal) Modals.closeModal();
    if (app.eventQueue.length) { const next = app.eventQueue.shift(); setTimeout(() => showEvent(next), 200); }
  }
  return result;
}

/** 应用事件效果，返回“玩家可读的变化列表”（资源 / 属性 / 特性 / 状态 / 日志）。
 *  属性类显示值统一 ×10，内部数值与公式不变。 */
function applyEffects(effects, choice) {
  const s = app.state;
  const lines = [];
  const targetPilot = (list) => (list && list.length ? list[Math.floor(Math.random() * list.length)] : null);
  const active = s.pilots.filter(p => p.status === 'active');
  const targets = ef => (ef && ef.target === 'all' ? active.slice() : [targetPilot(active)].filter(Boolean));
  for (const ef of effects || []) {
    if (!ef) continue;
    switch (ef.type) {
      case 'res': {
        if (!(ef.key in s.resources)) s.resources[ef.key] = 0;
        const before = Number(s.resources[ef.key]) || 0;
        State.addRes(s, ef.key, ef.value);
        const after = Number(s.resources[ef.key]) || 0;
        lines.push(`${U.resourceLabel(ef.key)} ${fmtDelta(ef.value)}（${U.fmt(before)} → ${U.fmt(after)}）`);
        break;
      }
      case 'data': {
        const before = Number(s.tech.dataByNation[ef.nation]) || 0;
        s.tech.dataByNation[ef.nation] = before + (Number(ef.value) || 0);
        lines.push(`${ef.nation} 数据分析 ${fmtDelta(ef.value)}（${U.fmt(before)} → ${U.fmt(s.tech.dataByNation[ef.nation])}）`);
        break;
      }
      case 'stress':
        targets(ef).forEach(p => {
          const before = Math.round(Number(p.stress) || 0);
          p.stress = U.clamp(before + (Number(ef.value) || 0), 0, 100);
          const diff = Math.round(p.stress) - before;
          if (diff !== 0) lines.push(`${p.name || '机师'} 压力 ${fmtDelta(diff)}（${before} → ${Math.round(p.stress)}）`);
        });
        break;
      case 'fatigue':
        targets(ef).forEach(p => {
          const before = Math.round(Number(p.fatigue) || 0);
          p.fatigue = U.clamp(before + (Number(ef.value) || 0), 0, 100);
          const diff = Math.round(p.fatigue) - before;
          if (diff !== 0) lines.push(`${p.name || '机师'} 疲劳 ${fmtDelta(diff)}（${before} → ${Math.round(p.fatigue)}）`);
        });
        break;
      case 'stat':
        targets(ef).forEach(p => {
          const before = Number(p.stats[ef.stat]) || 0;
          p.stats[ef.stat] = U.clamp(before + (Number(ef.value) || 0), 0, 20);
          const diff = p.stats[ef.stat] - before;
          if (diff !== 0) lines.push(`${p.name || '机师'} ${U.statLabel(ef.stat)} ${fmtDelta(diff, STAT_SCALE)}（${dispStat(before)} → ${dispStat(p.stats[ef.stat])}）`);
        });
        break;
      case 'injury': {
        const p = targetPilot(active);
        if (p) { p.injuryWeeks = Math.max(p.injuryWeeks || 0, ef.value || 1); p.status = 'injured'; lines.push(`${p.name || '机师'} 负伤 ${p.injuryWeeks} 周`); }
        break;
      }
      case 'trait': {
        const p = targetPilot(active);
        if (p) { p.personal.push(ef.id); lines.push(`${p.name || '机师'} 获得个人特性「${traitNameOf(ef.id)}」`); }
        break;
      }
      case 'flag':
        s.flags[ef.key] = ef.value;
        lines.push(`剧情标记已记录（${ef.key}）`);
        break;
      case 'repair': {
        let healed = 0;
        s.units.forEach(u => { const before = Number(u.hp) || 0; u.hp = Math.min(u.maxHp, before + (Number(ef.value) || 0)); healed += u.hp - before; });
        lines.push(`全队机体 HP +${U.fmt(healed)}`);
        break;
      }
      default: break;
    }
  }
  return lines;
}


// ---------- 机师/机体/基地/战线/科技动作 ----------
function setPilotFocus(pilotId, stats) {
  const p = State.getPilot(app.state, pilotId);
  if (!p) return;
  if (!Array.isArray(stats) || !stats.length) return;
  p.focus = stats.slice(0, 3);
  render(); State.saveGame(app.state);
  toast('训练倾向已更新');
}
function restPilot(pilotId) {
  const p = State.getPilot(app.state, pilotId);
  if (!p) return;
  p.fatigue = U.clamp(p.fatigue - 35, 0, 100);
  p.stress = U.clamp(p.stress - 10, 0, 100);
  render(); State.saveGame(app.state);
  toast(p.name + ' 休整完毕');
}
function recruitPilot(nation) {
  const s = app.state;
  const cost = 1500;
  if (s.resources.CR < cost) { toast('资金不足（需要 ' + cost + '）', 'error'); return; }
  State.addRes(s, 'CR', -cost);
  const p = State.recruitPilot(s, nation);
  log(s, `招募新学员 ${p.name}（${p.nation}）。`, 'info');
  render(); State.saveGame(s);
  toast('已招募 ' + p.name, 'success');
}
function dismissPilot(pilotId) {
  const s = app.state;
  const p = State.getPilot(s, pilotId);
  if (!p) return;
  const unit = s.units.find(u => u.pilotId === p.id);
  if (unit) { unit.pilotId = null; unit.seat = null; }
  p.status = 'retired'; p.mechId = null; p.seat = null;
  State.addRes(s, 'REP', -2);
  log(s, `${p.name} 退役/调离。`, 'warn');
  render(); State.saveGame(s);
}
function chooseFront(frontId) {
  const s = app.state;
  if (!DATA.fronts.find(f => f.id === frontId)) return;
  if (s.week > 6 && s.year > 1974) { toast('战线只能在每年年初（W1—W6）更换', 'error'); return; }
  if (frontId === s.frontId) return;
  const cost = 20;
  if (s.resources.POL < cost) { toast('政治资本不足（需要 ' + cost + '）', 'error'); return; }
  State.addRes(s, 'POL', -cost);
  s.frontId = frontId;
  s.battleSchedule = [];
  log(s, `部队转隶至 ${front(s).name} 战线。`, 'story');
  render(); State.saveGame(s);
  toast('已转隶 ' + front(s).name);
}
function upgradeFacility(key) {
  const s = app.state;
  let r = null;
  try { r = Base.upgradeFacility(s, key); } catch (e) { console.error(e); toast('升级失败', 'error'); return; }
  if (!r || !r.ok) { toast((r && r.reason) || '升级失败：条件不足', 'warn'); render(); return; }
  render(); State.saveGame(s);
  const facName = { hangar: '机库', repair: '维修厂', training: '训练场', simulator: '模拟器', medical: '医疗', rnd: '研发', barracks: '宿舍', command: '指挥', supply: '补给库' };
  toast('设施升级：' + (facName[key] || (r && r.label) || key));
}
function accelerateTech(nodeId) {
  const s = app.state;
  try { Tech.accelerate(s, nodeId, Math.min(25, Number(s.resources.DATA) || 0)); } catch (e) { console.error(e); toast('加速失败', 'error'); return; }
  render(); State.saveGame(s);
}
function equipWeapon(unitId, slotId, weaponId) {
  const s = app.state;
  try { Mecha.equipWeapon(s, unitId, slotId, weaponId); } catch (e) { console.error(e); toast('改装失败', 'error'); return; }
  render(); State.saveGame(s);
  toast('改装完成');
}
function assignSeat(unitId, seat) {
  const s = app.state;
  const unit = State.getUnit(s, unitId);
  if (!unit) return;
  // 预备席 R1—R3
  if (seat && /^R[1-3]$/.test(seat)) {
    const idx = Number(seat[1]) - 1;
    Object.keys(s.seats).forEach(k => { if (s.seats[k] === unitId) s.seats[k] = null; });
    s.reserves = s.reserves.filter(id => id !== unitId);
    while (s.reserves.length < 3) s.reserves.push(null);
    s.reserves[idx] = unitId;
    unit.seat = null;
    render(); State.saveGame(s);
    return;
  }
  // 若该席位已有单位，与其交换
  const oldId = s.seats[seat];
  if (oldId && oldId !== unitId) {
    const old = State.getUnit(s, oldId);
    const oldSeat = unit.seat;
    if (old && oldSeat) { s.seats[oldSeat] = oldId; old.seat = oldSeat; }
  }
  // 从预备/其他席位移除
  Object.keys(s.seats).forEach(k => { if (s.seats[k] === unitId) s.seats[k] = null; });
  s.reserves = s.reserves.filter(id => id !== unitId);
  s.seats[seat] = unitId; unit.seat = seat;
  render(); State.saveGame(s);
}
function autoAssign() {
  const s = app.state;
  try { Mecha.autoAssign && Mecha.autoAssign(s); }
  catch (e) { console.error(e); }
  if (!Mecha.autoAssign) {
    const ready = s.units.filter(u => u.status === 'ready' && u.pilotId);
    U.SEATS.forEach((seat, i) => { s.seats[seat] = ready[i] ? ready[i].id : null; if (ready[i]) ready[i].seat = seat; });
    s.reserves = ready.slice(9).map(u => u.id);
  }
  render(); State.saveGame(s);
  toast('已自动编成');
}
function buyMecha(chassisId) {
  const s = app.state;
  const chassis = DATA.mecha.find(m => m.id === chassisId);
  if (!chassis) return;
  const cost = 800 + (chassis.gen || 1) * 900;
  if (s.resources.CR < cost) { toast('资金不足（需要 ' + U.fmt(cost) + '）', 'error'); return; }
  State.addRes(s, 'CR', -cost);
  const unit = State.createUnitFromChassis(s, chassis, 0);
  s.units.push(unit);
  log(s, `接收新机体 ${unit.name}。`, 'info');
  render(); State.saveGame(s);
  toast('已接收 ' + unit.name, 'success');
}
function repairUnit(unitId) {
  const s = app.state;
  const u = State.getUnit(s, unitId);
  if (!u) return;
  const cost = Math.ceil((u.maxHp - u.hp) * 0.6);
  if (s.resources.CR < cost || s.resources.PART < 10) { toast('资金或备件不足', 'error'); return; }
  State.addRes(s, 'CR', -cost); State.addRes(s, 'PART', -10);
  u.hp = u.maxHp; u.status = 'ready'; u.repairWeeks = 0;
  render(); State.saveGame(s);
  toast('维修完成');
}

// ---------- 菜单/新游戏/结束 ----------
function openMenu() {
  const body = `<div class="row" style="flex-direction:column;align-items:stretch;gap:8px">
    <button class="btn" id="m-save">保存进度</button>
    <button class="btn" id="m-export">导出存档 JSON</button>
    <button class="btn" id="m-import">导入存档 JSON</button>
    <button class="btn btn-danger" id="m-new">重新开始（覆盖存档）</button>
    <p class="small muted">游戏为纯静态网页，存档保存在浏览器 localStorage。导出 JSON 可备份/转移。</p>
  </div>`;
  if (Modals.openModal) Modals.openModal(body, { title: '菜单' });
  setTimeout(() => {
    const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    bind('m-save', () => { actions.save(); });
    bind('m-export', exportSave);
    bind('m-import', importSave);
    bind('m-new', () => { if (Modals.closeModal) Modals.closeModal(); confirmNewGame(); });
  }, 0);
}
function confirmNewGame() {
  const body = `<p>确定要重新开始吗？当前进度会被覆盖。</p>`;
  if (Modals.openModal) {
    Modals.openModal(body, { title: '新游戏', okText: '重新开始', cancelText: '取消',
      onOk: () => { Modals.closeModal(); State.wipeSave(); app.state = State.newGame(Date.now()); if (window.__GAME__) window.__GAME__.state = app.state; app.tab = 'overview'; app.eventQueue = []; render(); State.saveGame(app.state); toast('新的战役开始', 'success'); } });
  } else if (confirm('确定重新开始？')) { State.wipeSave(); app.state = State.newGame(Date.now()); render(); }
}
function exportSave() {
  const blob = new Blob([JSON.stringify(app.state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `muvluv-frontier-save-${app.state.year}W${app.state.week}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function importSave() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = () => {
    const f = input.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const s = JSON.parse(String(r.result));
        if (!s || !s.version) throw new Error('不是有效存档');
        app.state = s; if (window.__GAME__) window.__GAME__.state = s; app.eventQueue = []; render(); State.saveGame(s);
        if (Modals.closeModal) Modals.closeModal();
        toast('存档已导入', 'success');
      } catch (e) { toast('导入失败：' + e.message, 'error'); }
    };
    r.readAsText(f);
  };
  input.click();
}
function endCampaign() {
  const s = app.state;
  const body = `<h3>战役结束：2001 年</h3>
    <p>部队存续至樱花作战。最终评价：</p>
    <p>部队等级：<b>${State.teamGrade(s).label}</b>　战斗：${s.stats.battles} 场　胜利：${s.stats.wins}　阵亡：${s.stats.deaths}</p>
    <p class="muted">历史的洪流不会因一支部队而改道，但你们的名字留在了前线。</p>`;
  if (Modals.openModal) Modals.openModal(body, { title: '战役结束', okText: '继续经营', cancelText: '新游戏',
    onOk: () => Modals.closeModal(), onCancel: () => { Modals.closeModal(); confirmNewGame(); } });
}

// ---------- 启动 ----------
// 全局绑定：全部容错，HTML 中缺失的元素不再导致空引用。
function bindGlobal() {
  const bindClick = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  };
  // 「推进一周 / 到事件·战斗」按钮已移除：推进由周训练盘（训练卡）承担。
  // advanceWeek / advanceToEvent 仍保留在 actions 上，供训练盘 / 战役模块内部使用。
  bindClick('btn-save', () => actions.save());
  bindClick('btn-menu', openMenu);
  const tabs = document.getElementById('tabs');
  if (tabs) {
    tabs.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.tab') : null;
      if (btn && btn.dataset.tab) actions.setTab(btn.dataset.tab);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && Modals.closeModal) Modals.closeModal();
    // 空格键不再推进一周（避免误触，训练盘是唯一推进手段）；保留给按钮/输入框原生行为。
  });
}

async function boot() {
  app.els = {
    date: document.getElementById('top-date'),
    resources: document.getElementById('top-resources'),
    grade: document.getElementById('top-grade'),
    screen: document.getElementById('screen'),
    footStatus: document.getElementById('foot-status')
  };
  await loadModules();
  app.state = State.loadGame() || State.newGame(Date.now());
  if (!State.loadGame()) State.saveGame(app.state);
  bindGlobal();
  render();
  // v3：特性悬浮窗（事件委托 + MutationObserver，挂在 body 上覆盖主屏/弹窗/战斗界面）
  try {
    if (TraitTip && typeof TraitTip.attachTraitTips === 'function') TraitTip.attachTraitTips(document.body);
  } catch (e) { console.warn('[特性提示] 挂载失败', e); }
  if (app.state.battle && !app.state.battle.result) setTimeout(() => openBattleUI(), 500);
  setInterval(() => { try { if (app.state && app.state.battle && !document.getElementById('btn-resume-battle')) renderTopbar(); } catch (e) { /* ignore */ } }, 800);
  window.__GAME__ = { state: app.state, actions, app };
}

boot().catch(e => {
  console.error(e);
  const screen = document.getElementById('screen');
  if (screen) screen.innerHTML = `<div class="panel"><h3 class="panel-title">启动失败</h3><pre style="white-space:pre-wrap" class="small">${esc(String(e && e.stack || e))}</pre></div>`;
});






