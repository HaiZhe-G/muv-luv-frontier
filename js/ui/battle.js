// ============================================================
// js/ui/battle.js — 战斗界面（原生 DOM + 模板字符串，深色军事风）
// 导出：renderBattle(root, state, battle, actions)
//       openBattleModal(state, battle, actions)
// actions（app.js 提供）：{ pickCard(cardId), auto(), finish(result) }
// 不依赖其它 UI 模块；仅复用 css/style.css 的基础类（panel/btn/bar/tag/modal-*）。
// ============================================================
import { escapeHtml, clamp, seatLabel } from '../core/util.js';

const FAMILY_LABEL = {
  CHG: '突进', FIR: '火力压制', SNP: '狙击点杀', REC: '侦察索敌',
  GRD: '阵形拦截', C2: '指挥支援', SPC: '特殊',
};
const STAT_LABEL = {
  ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程',
  SNS: '索敌', CMD: '指挥力', EXE: '执行力',
};
const SIDE_CN = { player: '我方', enemy: 'BETA' };
const HALF_CN = { top: '上半局', bottom: '下半局' };
const TYPE_CLASS = {
  start: 'blue', draw: 'muted', cards: 'blue', calc: 'muted', out: 'red',
  result: 'gold', damage: 'orange', crash: 'red', hp: 'muted', deploy: 'green',
  half: 'blue', pitch: 'blue',
};
const LOG_LIMIT = 240;

const BATTLE_CSS = `
<style>
.bt-wrap { display: flex; flex-direction: column; gap: 10px; }
.bt-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  background: linear-gradient(180deg, #1b2636, #141c28); border: 1px solid var(--line, #2a3644);
  border-radius: 8px; padding: 8px 12px; }
.bt-top .bt-inning { font-size: 20px; font-weight: 800; color: #58a6ff; letter-spacing: .5px; }
.bt-top .bt-chip { font-size: 12px; color: var(--muted, #8b98a8); }
.bt-top .bt-chip b { color: var(--text, #d7dee8); font-size: 14px; }
.bt-badge { padding: 2px 9px; border-radius: 999px; font-size: 12px; border: 1px solid #2d4b6b;
  color: #9ecbff; background: rgba(88,166,255,.08); }
.bt-badge.red { border-color: #6b2a2a; color: #ff9d97; background: rgba(248,81,73,.08); }
.bt-badge.gold { border-color: #6b5622; color: #e3b341; background: rgba(210,153,34,.08); }
.bt-main { display: grid; grid-template-columns: minmax(0,1.05fr) minmax(280px,.9fr) minmax(0,1.05fr); gap: 10px; align-items: start; }
.bt-col { background: var(--panel, #161d27); border: 1px solid var(--line, #2a3644); border-radius: 8px; overflow: hidden; }
.bt-col-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; font-size: 12px;
  background: var(--panel-2, #1c2532); border-bottom: 1px solid var(--line, #2a3644); color: var(--muted, #8b98a8); }
.bt-col-head b { color: var(--text, #d7dee8); font-size: 13px; }
.bt-col-body { padding: 6px 8px; display: flex; flex-direction: column; gap: 4px; max-height: 430px; overflow: auto; }
.bt-unit { display: grid; grid-template-columns: 72px minmax(0,1fr) 72px; gap: 8px; align-items: center;
  padding: 3px 6px; border-radius: 6px; border: 1px solid transparent; }
.bt-unit:hover { background: rgba(255,255,255,.025); }
.bt-unit.destroyed { opacity: .42; border-color: #432424; background: rgba(248,81,73,.04); }
.bt-unit.runner { border-color: #6b5622; background: rgba(210,153,34,.06); }
.bt-unit.empty { opacity: .5; }
.bt-seat { font-size: 11px; color: var(--muted, #8b98a8); white-space: nowrap; }
.bt-name { font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bt-name small { color: #6f7d8d; font-size: 10px; }
.bt-hpbar { height: 6px; border-radius: 4px; background: #0c1117; border: 1px solid #222c38; overflow: hidden; }
.bt-hpbar i { display: block; height: 100%; }
.bt-hpnum { font-size: 10px; text-align: right; color: var(--muted, #8b98a8); font-variant-numeric: tabular-nums; }
.bt-center { display: flex; flex-direction: column; gap: 10px; }
.bt-panel { background: var(--panel, #161d27); border: 1px solid var(--line, #2a3644); border-radius: 8px; padding: 8px 10px; }
.bt-panel h4 { margin: 0 0 6px; font-size: 12px; color: var(--muted, #8b98a8); font-weight: 600; display: flex; align-items: center; gap: 6px; }
.bt-bases { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.bt-base { border: 1px dashed #33455a; border-radius: 6px; padding: 6px; min-height: 52px; text-align: center; font-size: 11px; color: var(--muted, #8b98a8); }
.bt-base.on { border-style: solid; border-color: #6b5622; background: rgba(210,153,34,.07); color: var(--text, #d7dee8); }
.bt-base .bt-base-label { font-size: 10px; color: #6f7d8d; }
.bt-base .bt-runner-name { font-weight: 700; display: block; margin-top: 3px; }
.bt-hand { display: flex; flex-direction: column; gap: 6px; }
.bt-card { text-align: left; cursor: pointer; background: linear-gradient(180deg, #1d2938, #16202c);
  border: 1px solid #2f4358; border-radius: 7px; padding: 7px 9px; color: var(--text, #d7dee8); transition: .12s; }
.bt-card:hover { border-color: #58a6ff; transform: translateY(-1px); }
.bt-card:disabled { cursor: not-allowed; opacity: .55; transform: none; }
.bt-card .bt-card-title { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
.bt-card .bt-card-meta { font-size: 11px; color: var(--muted, #8b98a8); margin-top: 2px; }
.bt-card .bt-card-boost { font-size: 11px; color: #7ee787; margin-top: 2px; }
.bt-card .bt-card-desc { font-size: 10px; color: #6f7d8d; margin-top: 2px; }
.bt-log { height: 190px; overflow: auto; font-size: 11.5px; line-height: 1.5; }
.bt-log .bt-l { padding: 1px 4px; border-left: 2px solid transparent; }
.bt-log .bt-l.gold { border-left-color: #d29922; color: #e3b341; }
.bt-log .bt-l.red { border-left-color: #f85149; color: #ff9d97; }
.bt-log .bt-l.orange { border-left-color: #f0883e; color: #ffb77d; }
.bt-log .bt-l.blue { border-left-color: #58a6ff; color: #9ecbff; }
.bt-log .bt-l.green { border-left-color: #3fb950; color: #7ee787; }
.bt-log .bt-i { color: #55606e; margin-right: 5px; }
.bt-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.bt-result { border: 1px solid #6b5622; background: linear-gradient(180deg, rgba(210,153,34,.10), rgba(22,29,39,.6));
  border-radius: 8px; padding: 12px 14px; }
.bt-result h3 { margin: 0 0 6px; font-size: 16px; color: #e3b341; }
.bt-result .bt-res-grid { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px; margin-top: 8px; }
.bt-res-cell { background: rgba(0,0,0,.25); border: 1px solid var(--line, #2a3644); border-radius: 6px; padding: 6px 8px; text-align: center; }
.bt-res-cell .k { font-size: 10px; color: var(--muted, #8b98a8); }
.bt-res-cell .v { font-size: 16px; font-weight: 800; }
.bt-last { font-size: 11px; color: var(--muted, #8b98a8); }
.bt-last b { color: var(--text, #d7dee8); }
.bt-hint { font-size: 11px; color: #6f7d8d; }
@media (max-width: 1080px) { .bt-main { grid-template-columns: 1fr 1fr; } .bt-center { grid-column: 1 / -1; order: -1; } }
@media (max-width: 700px) {
  .bt-main { grid-template-columns: 1fr; }
  .bt-result .bt-res-grid { grid-template-columns: repeat(2, minmax(0,1fr)); }
}
</style>`;

// ---------- 渲染小件 ----------
function hpColor(pct, destroyed) {
  if (destroyed) return '#5a2a2a';
  if (pct > 66) return 'linear-gradient(90deg,#2f7d3a,#3fb950)';
  if (pct > 33) return 'linear-gradient(90deg,#8a6a1f,#d29922)';
  return 'linear-gradient(90deg,#8a2a2a,#f85149)';
}

function renderUnit(u, battle) {
  if (!u) return '';
  const hpPct = u.maxHp > 0 ? clamp((u.hp / u.maxHp) * 100, 0, 100) : 0;
  const destroyed = !u.alive || u.destroyed;
  const cls = destroyed ? 'bt-unit destroyed' : (u.runner ? 'bt-unit runner' : 'bt-unit');
  let statusTag = '';
  if (destroyed) {
    statusTag = `<span class="bt-hpnum" style="color:#ff9d97">${escapeHtml(u.pilotOutcome || '击坠')}</span>`;
  } else if (u.runner) {
    statusTag = `<span class="bt-hpnum" style="color:#e3b341">垒上 R${u.runner}</span>`;
  } else if (u.adapt > 0) {
    statusTag = `<span class="bt-hpnum">适配中</span>`;
  } else if (u.reserveIndex >= 0) {
    statusTag = `<span class="bt-hpnum">预备</span>`;
  } else {
    statusTag = `<span class="bt-hpnum">${Math.max(0, Math.round(u.hp))}/${u.maxHp}</span>`;
  }
  const name = u.present ? `${escapeHtml(u.name)}${u.sub && u.sub !== u.name ? ` <small>${escapeHtml(u.sub)}</small>` : ''}` : '空席';
  return `<div class="${cls}" title="${escapeHtml(u.label)}">
    <div class="bt-seat">${escapeHtml(u.label || '')}</div>
    <div class="bt-name">${name}
      <div class="bt-hpbar"><i style="width:${hpPct}%;background:${hpColor(hpPct, destroyed)}"></i></div>
    </div>
    <div>${statusTag}</div>
  </div>`;
}

function renderSideRoster(battle, side) {
  const units = battle.units[side] || [];
  const field = units.slice(0, 9);
  const reserves = units.slice(9, 12);
  const alive = units.filter(u => u && u.present && u.alive);
  const hp = alive.reduce((s, u) => s + Math.max(0, u.hp), 0);
  const maxHp = alive.reduce((s, u) => s + Math.max(0, u.maxHp), 0) || 1;
  return `<div class="bt-col">
    <div class="bt-col-head"><b>${SIDE_CN[side]}</b>
      <span>出击 ${field.filter(u => u && u.present && u.alive).length}/9</span>
      <span>预备 ${reserves.filter(u => u && u.present && u.alive).length}/3</span>
      <span class="spacer" style="flex:1"></span>
      <span class="mono">HP ${Math.round(hp)}/${Math.round(maxHp)}</span>
    </div>
    <div class="bt-col-body">
      ${field.map(u => renderUnit(u, battle)).join('')}
      <div class="bt-hint" style="margin:4px 6px 2px">— 预备 —</div>
      ${reserves.map(u => renderUnit(u, battle)).join('')}
    </div>
  </div>`;
}

function renderBases(battle, side) {
  const list = (battle.runners && battle.runners[side]) || [];
  const at = lvl => list.find(r => r.level === lvl);
  const cell = (lvl, name) => {
    const r = at(lvl);
    return `<div class="bt-base ${r ? 'on' : ''}">
      <div class="bt-base-label">${name}</div>
      ${r ? `<span class="bt-runner-name">${escapeHtml(r.name || 'RUNNER')}</span>` : '<span>—</span>'}
    </div>`;
  };
  return `<div class="bt-bases">${cell(1, '一垒 R1')}${cell(2, '二垒 R2')}${cell(3, '三垒 R3')}</div>`;
}

function renderHand(battle, actions) {
  if (battle.result) return '';
  const cards = battle.hand || [];
  if (!cards.length) return `<div class="bt-hint">本打席无手牌（无可用单位）。</div>`;
  const role = battle.handRole === 'DEF' ? '防守' : '进攻';
  const hint = battle.handRole === 'DEF'
    ? '本半局我方防守：选择一张防御战术牌（守方 P2 战术）。'
    : '本半局我方进攻：选择一张进攻战术牌（攻方 P1 战术）。';
  return `<div class="bt-hand">
    <div class="bt-hint">${hint}</div>
    ${cards.map(c => {
      const b = c.boost && typeof c.boost === 'object'
        ? (typeof c.boost.stat === 'string' ? c.boost : { stat: Object.keys(c.boost)[0], val: c.boost[Object.keys(c.boost)[0]] })
        : null;
      const statName = b && b.stat ? (STAT_LABEL[b.stat] || b.stat) : '—';
      const val = b && b.val != null ? b.val : 0;
      return `<button class="bt-card" data-card="${escapeHtml(c.uid)}" title="${escapeHtml(c.desc || '')}">
        <div class="bt-card-title"><span class="tag ${battle.handRole === 'DEF' ? 'blue' : 'orange'}">${role}</span>${escapeHtml(c.name || '战术')}</div>
        <div class="bt-card-meta">${FAMILY_LABEL[c.family] || c.family || '战术'} · TL ${c.tl ? c.tl[0] : '?'}—${c.tl ? c.tl[1] : '?'} · 主判定 ${escapeHtml(STAT_LABEL[c.primary] || c.primary || '—')}</div>
        <div class="bt-card-boost">加成：${escapeHtml(statName)} ${val > 0 ? '+' : ''}${val}Δ</div>
        <div class="bt-card-desc">${escapeHtml(c.desc || '')}</div>
      </button>`;
    }).join('')}
  </div>`;
}

function renderLast(battle) {
  const l = battle.last;
  if (!l) return '<div class="bt-hint">尚无打席记录。</div>';
  const evText = (l.events || []).map(e => {
    if (e.type === 'miss') return `未命中（${(e.pHit * 100).toFixed(0)}%）`;
    return `直击 ${e.dmg} ×${e.targets} 目标`;
  }).join('；') || '—';
  return `<div class="bt-last">
    第 ${l.inning} 局${HALF_CN[l.half] || ''} #${l.pitch}：${SIDE_CN[l.atkSide] || l.atkSide}进攻
    ${l.batter ? `· 打者 <b>${escapeHtml(l.batter.name)}</b>` : ''}<br>
    攻 ${escapeHtml(l.atkCard.name)}（TL${l.atkTL}） vs 守 ${escapeHtml(l.defCard.name)}（TL${l.defTL}）；
    K ${l.K >= 0 ? '+' : ''}${l.K} / A ${l.A} / ×${l.factor}<br>
    判定① A1 ${l.A1} − D1 ${l.D1} → 命中率 ${(l.pHit * 100).toFixed(1)}% ${l.hit ? '→ 命中' : '→ 未命中'}
    ${l.R ? `<br>判定② Δ2 ${l.delta2} → <b>R${l.R}</b>；${evText}` : ''}
  </div>`;
}

function renderResult(battle, actions) {
  const r = battle.result;
  if (!r) return '';
  const win = r.winner === 'player' ? '胜利' : r.winner === 'enemy' ? '败北' : '双方脱离';
  return `<div class="bt-result">
    <h3>战斗结束 · ${win}</h3>
    <div>${escapeHtml(r.summary || '')}</div>
    <div class="bt-res-grid">
      <div class="bt-res-cell"><div class="k">局数 / 打席</div><div class="v">${r.innings} / ${r.pitches}</div></div>
      <div class="bt-res-cell"><div class="k">我方毁 / 阵亡</div><div class="v">${r.player.destroyed} / ${r.player.deaths}</div></div>
      <div class="bt-res-cell"><div class="k">BETA 毁 / 阵亡</div><div class="v">${r.enemy.destroyed} / ${r.enemy.deaths}</div></div>
      <div class="bt-res-cell"><div class="k">击坠判定（我方伤/亡）</div><div class="v">${r.player.injured} / ${r.player.deaths}</div></div>
    </div>
    <div class="bt-actions" style="margin-top:10px">
      <button class="btn btn-primary" id="bt-finish">战后结算</button>
    </div>
  </div>`;
}

function renderLog(battle) {
  const logs = (battle.log || []).slice(-LOG_LIMIT);
  return `<div class="bt-panel"><h4>战斗日志 <span class="spacer" style="flex:1"></span>
      <span class="bt-hint">共 ${battle.log ? battle.log.length : 0} 条</span></h4>
    <div class="bt-log">${logs.map(e =>
      `<div class="bt-l ${TYPE_CLASS[e.type] || ''}"><span class="bt-i">${e.inning}局${e.half === 'top' ? '上' : '下'}·#${e.pitch}</span>${escapeHtml(e.text)}</div>`
    ).join('')}</div></div>`;
}

// ---------- 主渲染 ----------
export function renderBattle(root, state, battle, actions = {}) {
  if (!root) return;
  if (!battle || !battle.units) {
    root.innerHTML = `<div class="empty">暂无战斗。请在推进战役时等待战斗触发。</div>`;
    return;
  }
  const atkSide = (battle.pending && battle.pending.atkSide) || battle.attackerSide || battle.firstSide || 'player';
  const defSide = atkSide === 'player' ? 'enemy' : 'player';
  const halfCn = HALF_CN[battle.half] || '';
  const outs = battle.outs || 0;
  const innings = battle.innings || 1;
  const topStatus = battle.result
    ? `<div class="bt-inning">战斗结束</div>
       <span class="bt-badge gold">${battle.result.winner === 'player' ? '我方胜利' : battle.result.winner === 'enemy' ? '我方败北' : '双方脱离'}</span>
       <span class="bt-chip">共 <b>${battle.result.innings}</b> 局 / <b>${battle.result.pitches}</b> 打席</span>`
    : `<div class="bt-inning">第 ${innings} 局 ${halfCn}</div>
       <span class="bt-badge">${SIDE_CN[atkSide]}进攻</span>
       <span class="bt-chip">出局 <b>${outs}</b> / 3</span>
       <span class="bt-chip">打席 <b>${(battle.pitch || 0) + 1}</b></span>
       <span class="bt-chip">先攻 <b>${SIDE_CN[battle.firstSide] || '—'}</b></span>
       ${battle.pending && (battle.pending.atkEmpty || battle.pending.defEmpty)
         ? `<span class="bt-badge red">空席 debuff：${battle.pending.atkEmpty ? SIDE_CN[atkSide] : ''}${battle.pending.defEmpty ? SIDE_CN[defSide] : ''} −3Δ / TL−2</span>`
         : ''}`;
  const html = `${BATTLE_CSS}
  <div class="bt-wrap">
    <div class="bt-top">${topStatus}
      <span class="spacer" style="flex:1"></span>
      <span class="bt-hint">抽 3—5 席位 · 半局 3 出局 · R1—R4 棒球 · 10 局软上限</span>
    </div>
    <div class="bt-main">
      ${renderSideRoster(battle, 'player')}
      <div class="bt-center">
        <div class="bt-panel">
          <h4>垒包 · ${SIDE_CN[atkSide]}进攻</h4>
          ${renderBases(battle, atkSide)}
          <div class="bt-hint" style="margin-top:6px">对方垒包：${((battle.runners && battle.runners[defSide]) || []).length
            ? ((battle.runners[defSide]) || []).map(r => `${escapeHtml(r.name || '?')}→R${r.level}`).join('、')
            : '空'}</div>
        </div>
        <div class="bt-panel">
          <h4>上一打席</h4>
          ${renderLast(battle)}
        </div>
      </div>
      ${renderSideRoster(battle, 'enemy')}
    </div>
    ${battle.result ? renderResult(battle, actions) : ''}
    ${battle.result ? '' : `<div class="bt-panel"><h4>手牌 · 选择战术</h4>${renderHand(battle, actions)}</div>`}
    ${renderLog(battle)}
    <div class="bt-actions">
      ${battle.result
        ? `<button class="btn btn-primary" id="bt-finish">战后结算</button>`
        : `<button class="btn btn-primary" id="bt-auto">⚡ 自动战斗</button>
           <span class="bt-hint">自动战斗会立即结算本场剩余打席。</span>`}
    </div>
  </div>`;
  root.innerHTML = html;

  // 事件绑定
  root.querySelectorAll('[data-card]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-card');
      if (actions.pickCard) actions.pickCard(uid);
    });
  });
  const autoBtn = root.querySelector('#bt-auto');
  if (autoBtn) autoBtn.addEventListener('click', () => {
    autoBtn.disabled = true;
    autoBtn.textContent = '自动战斗中…';
    if (actions.auto) actions.auto();
  });
  const finishBtn = root.querySelector('#bt-finish');
  if (finishBtn) finishBtn.addEventListener('click', () => {
    if (actions.finish) actions.finish(battle.result);
  });
  // 日志滚动到底部
  const logEl = root.querySelector('.bt-log');
  if (logEl) logEl.scrollTop = logEl.scrollHeight;
}

/** 关闭战斗模态框 */
export function closeBattleModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

/**
 * 以模态框打开战斗界面。
 * @param {object} state 当前游戏状态
 * @param {object} battle 战斗对象
 * @param {object} actions { pickCard, auto, finish }
 */
export function openBattleModal(state, battle, actions = {}) {
  let root = document.getElementById('modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'modal-root';
    document.body.appendChild(root);
  }
  const title = battle && battle.result
    ? '战斗结算'
    : `战斗 · 第 ${(battle && battle.innings) || 1} 局${HALF_CN[(battle && battle.half) || 'top']}`;
  root.innerHTML = `<div class="modal-mask" id="bt-mask">
    <div class="modal" style="max-width:1280px;width:min(1280px,96vw)">
      <div class="modal-head">
        <span class="modal-title">⚔ ${escapeHtml(title)}</span>
        <span class="bt-hint" style="margin-left:10px">${SIDE_CN.player} 12 单位 vs ${SIDE_CN.enemy} 12 集群</span>
        <button class="modal-close" id="bt-close" title="收起界面（战斗保留）">×</button>
      </div>
      <div class="modal-body" id="bt-body"></div>
    </div>
  </div>`;
  const body = root.querySelector('#bt-body');
  renderBattle(body, state, battle, actions);
  const close = () => closeBattleModal();
  const closeBtn = root.querySelector('#bt-close');
  if (closeBtn) closeBtn.addEventListener('click', close);
  const mask = root.querySelector('#bt-mask');
  if (mask) mask.addEventListener('click', e => { if (e.target === mask) close(); });
  return root;
}

export default { renderBattle, openBattleModal, closeBattleModal };
