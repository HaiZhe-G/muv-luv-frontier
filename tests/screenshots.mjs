import fs from 'node:fs';
const CDP='http://127.0.0.1:9333', URL_='http://127.0.0.1:8123/';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const list=await (await fetch(CDP+'/json')).json(); const page=list.find(t=>t.type==='page');
const ws=new WebSocket(page.webSocketDebuggerUrl); let seq=0; const pend=new Map();
const send=(m,p={})=>{const id=++seq;ws.send(JSON.stringify({id,method:m,params:p}));return new Promise((res,rej)=>pend.set(id,{res,rej}));};
ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}});
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
const ev=async x=>(await send('Runtime.evaluate',{expression:x,returnByValue:true})).result?.value;
const shot=async name=>{const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(name,Buffer.from(r.data,'base64'));console.log('shot',name);};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:URL_});await sleep(1500);
await ev('localStorage.clear()');await send('Page.reload');await sleep(3000);
await shot('_final_overview.png');
// 推进直到事件弹窗
for(let i=0;i<24;i++){
  await ev(`document.querySelector('#btn-advance').click()`);await sleep(400);
  const has=await ev(`!!document.querySelector('.sc-overlay')`);
  if(has){ const t=await ev(`document.querySelector('.sc-overlay').innerText.slice(0,80)`); if(/事件|特训|故障|列装|加练/.test(t)){await sleep(900);await shot('_final_event.png');await ev(`document.querySelector('.ei-vn-choice')?.click()`);await sleep(700);} else {await ev(`document.querySelector('[data-sc-ok]')?.click()`);await sleep(700);} }
  const battle=await ev(`!!document.querySelector('.btv')`); if(battle){await sleep(900);await shot('_final_battle.png');break;}
}
// 直接起一场战斗截动画/结算
await ev(`window.__GAME__.actions.startBattle({})`);await sleep(2200);await shot('_final_battle.png');
await sleep(2500);await shot('_final_battle_anim.png');
await ev(`document.querySelector('#btv-auto')?.click()`);
for(let i=0;i<90;i++){await sleep(800); if(await ev(`!!document.querySelector('#btv-return')`))break;}
await shot('_final_result.png');
// 手机端
await send('Emulation.setDeviceMetricsOverride',{width:480,height:900,deviceScaleFactor:1,mobile:true});
await send('Page.reload');await sleep(2800);await shot('_final_mobile.png');
ws.close();process.exit(0);
