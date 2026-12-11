// 真实浏览器整合测试：8 页 + 战斗可视化 + 自动结算 + 返回
import fs from 'node:fs';
const CDP = process.argv[2] || 'http://127.0.0.1:9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8123/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const list = await (await fetch(CDP + '/json')).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0; const pending = new Map(); const errors = []; const badReq = []; const consoleErrors = [];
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
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ + (URL_.includes('?') ? '&' : '?') + 'cb=' + Date.now() }); await wait(2500);
await ev('localStorage.clear()'); await send('Page.reload'); await wait(3000);
const out = { url: URL_, boot: null, tabs: [], battle: null, result: null, errors, consoleErrors, badReq };
out.boot = await ev(`(()=>{const g=window.__GAME__;const s=g&&g.state;return s?{ok:true,year:s.year,week:s.week,units:s.units.length,pilots:s.pilots.length,grade:(document.querySelector('#top-grade')||{}).innerText}:{ok:false,body:document.body.innerText.slice(0,200)}})()`);
for (const tab of ['overview', 'pilots', 'mecha', 'formation', 'base', 'fronts', 'tech', 'log']) {
  const r = await ev(`(()=>{const b=document.querySelector('.tab[data-tab="${tab}"]');if(!b)return{ok:false};b.click();const s=document.querySelector('#screen');return{ok:true,len:s.innerText.length,sample:s.innerText.slice(0,30),broken:/渲染出错|未就绪|启动失败/.test(s.innerText)}})()`);
  out.tabs.push({ tab, ...r }); await wait(150);
}
// 启动一场真实战斗
await ev(`window.__GAME__.actions.startBattle({})`); await wait(2200);
out.battle = await ev(`(()=>{const b=document.querySelector('.btv');if(!b)return{ok:false};
  const imgs=[...document.querySelectorAll('.btv img')];
  return {ok:true, briefing:!!document.querySelector('#btv-enter'),
    units:document.querySelectorAll('.btv-unit,.btv-unit-card,.btv-side-unit').length,
    imgs:imgs.length, loaded:imgs.filter(i=>i.complete&&i.naturalWidth>0).length,
    compare:document.querySelectorAll('[data-cmp-val]').length,
    hand:document.querySelectorAll('.btv-card').length,
    text:document.querySelector('.btv')?.innerText.slice(0,120)};})()`);
await send('Page.captureScreenshot', { format: 'png' }).then(r => fs.writeFileSync('_shot_battle_briefing.png', Buffer.from(r.data, 'base64')));
// 进入战术选择：8 张手牌 + 来源 + tooltip
await ev(`document.querySelector('#btv-enter')?.click()`); await wait(600);
out.hand = await ev(`(()=>{const cards=[...document.querySelectorAll('.btv-card')];
  const first=cards[0];
  if(first) first.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));
  return {count:cards.length, sources:cards.map(c=>c.innerText.match(/装备|职阶|通用/)?.[0]||''),
    special:cards.filter(c=>c.classList.contains('special')).length,
    tip:document.querySelector('.btv-card-tip')?.innerText.slice(0,160)||''};})()`);
await send('Page.captureScreenshot', { format: 'png' }).then(r => fs.writeFileSync('_shot_battle_hand.png', Buffer.from(r.data, 'base64')));
await ev(`document.querySelector('[data-card]')?.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}))`);
await send('Page.captureScreenshot', { format: 'png' }).then(r => fs.writeFileSync('_shot_battle.png', Buffer.from(r.data, 'base64')));
// 关动画 + 自动
await ev(`document.querySelector('#btv-fast')?.click()`); await wait(300);
await ev(`document.querySelector('#btv-auto')?.click()`);
let resultReady = false;
for (let i = 0; i < 180; i++) {
  await wait(1000);
  resultReady = await ev(`!!document.querySelector('#btv-return')`);
  if (resultReady) break;
}
out.result = await ev(`(()=>{const r=document.querySelector('.btv-result');if(!r)return{ok:false,auto:!!document.querySelector('#btv-auto')};return{ok:true,text:r.innerText.slice(0,280)}})()`);
await send('Page.captureScreenshot', { format: 'png' }).then(r => fs.writeFileSync('_shot_battle_result.png', Buffer.from(r.data, 'base64')));
// 返回结算
if (resultReady) {
  await ev(`document.querySelector('#btv-return').click()`); await wait(1500);
}
out.after = await ev(`(()=>{const s=window.__GAME__.state;return{battle:!!s.battle,overlay:!!document.querySelector('.btv'),stats:s.stats,units:s.units.length,deadPilots:s.pilots.filter(p=>p.status==='dead').length}})()`);
// 移动端
await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 900, deviceScaleFactor: 1, mobile: true });
await send('Page.reload'); await wait(3000);
out.mobile = await ev(`(()=>({overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2,scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,text:document.querySelector('#screen')?.innerText.slice(0,40)}))()`);
await send('Page.captureScreenshot', { format: 'png' }).then(r => fs.writeFileSync('_shot_mobile.png', Buffer.from(r.data, 'base64')));
out.errors = errors; out.consoleErrors = consoleErrors; out.badReq = [...new Set(badReq)];
console.log(JSON.stringify(out, null, 2));
ws.close(); process.exit(0);



