// 简易 CDP e2e：真实浏览器推进 30 周，处理事件/战斗/结算
const CDP = process.argv[2] || 'http://127.0.0.1:9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8123/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const list = await (await fetch(CDP + '/json')).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map(); let seq = 0; const errors = [], consoleErrors = [], badReq = [];
const send = (m, p = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method: m, params: p })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || JSON.stringify(m.params));
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push((m.params.args || []).map(a => a.value || a.description || '').join(' '));
  else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) badReq.push(m.params.response.status + ' ' + m.params.response.url);
});
await new Promise(r => ws.addEventListener('open', r, { once: true }));
const ev = async (expr, aw = false) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: aw }); return r.result?.value; };
const wait = sleep;
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Page.navigate', { url: URL_ }); await wait(1500);
await ev('localStorage.clear()'); await send('Page.reload'); await wait(3000);
const out = { url: URL_, boot: null, steps: [], final: null, errors, consoleErrors, badReq };
out.boot = await ev(`(()=>{const g=window.__GAME__;const s=g&&g.state;return s?{ok:true,year:s.year,week:s.week,units:s.units.length,pilots:s.pilots.length,grade:(document.querySelector('#top-grade')||{}).innerText}:{ok:false}})()`);

async function clickModalOnce() {
  return await ev(`(() => {
    const ov = document.querySelector('.sc-overlay, .modal-mask, .btv');
    if (!ov) return { clicked: false };
    const text = ov.innerText.slice(0, 240);
    const fastBtn = ov.querySelector('#btv-fast'); if (fastBtn && fastBtn.textContent.includes('开')) fastBtn.click();
    let b = ov.querySelector('#btv-auto'); if (b) { b.click(); return { clicked: 'auto', text }; }
    b = ov.querySelector('#btv-return'); if (b) { b.click(); return { clicked: 'battle-return', text }; }
    b = ov.querySelector('.ei-vn-choice'); if (b) { b.click(); return { clicked: 'event', text }; }
    b = ov.querySelector('.choice-card'); if (b) { b.click(); return { clicked: 'event', text }; }
    b = ov.querySelector('[data-sc-ok]'); if (b) { b.click(); return { clicked: 'ok', text }; }
    b = ov.querySelector('[data-confirm-ok]'); if (b) { b.click(); return { clicked: 'confirm', text }; }
    return { clicked: false, text };
  })()`);
}

for (let i = 0; i < 30; i++) {
  await ev(`document.querySelector('#btn-advance').click()`);
  await wait(500);
  const snap = await ev(`(()=>{const g=window.__GAME__;const s=g&&g.state;return{overlay:!!document.querySelector('.sc-overlay,.modal-mask,.btv'),year:s&&s.year,week:s&&s.week,battles:s&&s.stats.battles,wins:s&&s.stats.wins,units:s&&s.units.length}})()`);
  out.steps.push({ week: i, ...snap });
  for (let k = 0; k < 8; k++) {
    const c = await clickModalOnce();
    if (!c.clicked) { await wait(200); break; }
    out.steps.push({ modal: c.clicked, text: c.text.slice(0, 90) });
    if (c.clicked === 'auto') {
      // 自动战斗逐打席播完，最多等 30s
      for (let n = 0; n < 40; n++) { await wait(800); if (await ev(`!!document.querySelector('#btv-return')`)) break; }
      await ev(`document.querySelector('#btv-return')?.click()`); await wait(800);
    } else {
      await wait(700);
    }
  }
  await wait(200);
}
out.final = await ev(`(()=>{const s=window.__GAME__.state;return{year:s.year,week:s.week,battles:s.stats.battles,wins:s.stats.wins,losses:s.stats.losses,deaths:s.stats.deaths,units:s.units.length,grade:(document.querySelector('#top-grade')||{}).innerText}})()`);
out.errors = errors; out.consoleErrors = consoleErrors; out.badReq = [...new Set(badReq)];
console.log(JSON.stringify(out, null, 2));
ws.close(); process.exit(0);


