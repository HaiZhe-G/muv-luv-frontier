// 简易 CDP e2e：真实浏览器打开游戏，点击推进/页签/战斗，检查 console 错误
const CDP = process.argv[2] || 'http://127.0.0.1:9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8123/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const list = await (await fetch(CDP + '/json')).json();
let page = list.find(t => t.type === 'page');
if (!page) {
  const r = await fetch(CDP + '/json/new?' + encodeURIComponent(URL_), { method: 'PUT' });
  page = await r.json();
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
let seq = 0;
const errors = [], consoleErrors = [];

function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    if (m.error) p.rej(new Error(JSON.stringify(m.error))); else p.res(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    errors.push(m.params.exceptionDetails?.exception?.description || JSON.stringify(m.params));
  } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    errors.push(m.params.entry.text);
  } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push((m.params.args || []).map(a => a.value || a.description || '').join(' '));
  }
});
await new Promise(r => ws.addEventListener('open', r, { once: true }));

async function evalIn(expr, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
  return r.result?.value;
}
const wait = ms => sleep(ms);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Page.navigate', { url: URL_ });
await wait(1500);
await evalIn('localStorage.clear()');
await send('Page.reload');
await wait(3000);

const out = { url: URL_, errors, consoleErrors, steps: [], advance: [] };
out.boot = await evalIn(`(() => {
  const g = window.__GAME__;
  if (!g) return { ok:false, body: document.body.innerText.slice(0,300) };
  const s = g.state;
  return { ok:true, year:s.year, week:s.week, units:s.units.length, pilots:s.pilots.length, seats:Object.values(s.seats).filter(Boolean).length, grade: (document.querySelector('#top-grade')||{}).innerText };
})()`);

for (const tab of ['overview','pilots','mecha','formation','base','fronts','tech','log']) {
  const r = await evalIn(`(() => {
    const btn=document.querySelector('.tab[data-tab="${tab}"]'); if(!btn) return {ok:false, why:'no tab'};
    btn.click();
    const sc=document.querySelector('#screen');
    return { ok:true, len: sc.innerText.length, sample: sc.innerText.slice(0,40), broken: /渲染出错|未就绪|启动失败/.test(sc.innerText) };
  })()`);
  out.steps.push({ tab, ...r });
  await wait(100);
}

async function clickModalOnce() {
  return await evalIn(`(() => {
    const ov = document.querySelector('.sc-overlay, .modal-mask');
    if (!ov) return { clicked:false };
    const text = ov.innerText.slice(0,200);
    const autoEl = document.querySelector('#bt-auto'); if (autoEl) { autoEl.click(); return { clicked:'auto', text }; }
    const finEl = document.querySelector('#bt-finish'); if (finEl) { finEl.click(); return { clicked:'finish', text }; }
    // 事件选项优先
    let evBtn = ov.querySelector('.choice-card');
    if (evBtn) { evBtn.click(); return { clicked:'event', text }; }
    // 优先战斗界面的自动按钮
    let btn = [...ov.querySelectorAll('button')].find(b => /自动战斗|自动结算|自动/.test(b.textContent));
    if (btn) { btn.click(); return { clicked:'auto', text }; }
    btn = ov.querySelector('[data-sc-ok]');
    if (btn) { btn.click(); return { clicked:'ok', text }; }
    btn = [...ov.querySelectorAll('button')].find(b => /出击|开始战斗|确定|确认/.test(b.textContent));
    if (btn) { btn.click(); return { clicked:'go', text }; }
    return { clicked:false, text };
  })()`);
}

for (let i = 0; i < 30; i++) {
  await evalIn(`document.querySelector('#btn-advance').click()`);
  await wait(500);
  const snap = await evalIn(`(() => {
    const g=window.__GAME__; const s=g&&g.state;
    return { overlay:!!document.querySelector('.sc-overlay, .modal-mask'), year:s&&s.year, week:s&&s.week,
      battles:s&&s.stats.battles, wins:s&&s.stats.wins, deaths:s&&s.stats.deaths,
      units:s&&s.units.length, battle: !!(s&&s.battle) };
  })()`);
  out.advance.push(snap);
  for (let k = 0; k < 4; k++) {
    const c = await clickModalOnce();
    if (!c.clicked) { await wait(250); break; }
    out.advance.push({ modal: c.clicked, text: c.text.slice(0, 80) });
    await wait(900);
  }
  await wait(200);
}

out.final = await evalIn(`(() => { const g=window.__GAME__; const s=g&&g.state; return s ? { year:s.year, week:s.week, battles:s.stats.battles, wins:s.stats.wins, deaths:s.stats.deaths, cr:s.resources.CR, units:s.units.length, grade:(document.querySelector('#top-grade')||{}).innerText } : null; })()`);
out.screenSample = await evalIn(`document.querySelector('#screen').innerText.slice(0,240)`);

// 存档测试
await evalIn(`document.querySelector('#btn-save').click()`);
out.save = await evalIn(`(() => { const raw=localStorage.getItem('muvluv_frontier_save_v1'); return raw ? { ok:true, len:raw.length } : { ok:false }; })()`);
out.errors = errors;
out.consoleErrors = consoleErrors;
console.log(JSON.stringify(out, null, 2));
ws.close();
process.exit(0);


