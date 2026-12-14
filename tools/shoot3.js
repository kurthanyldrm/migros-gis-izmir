const puppeteer=require('puppeteer-core');
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE='http://127.0.0.1:8777/index.html',OUT='C:/Users/kurti/migros-gis/tools/shots/';
const w=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await puppeteer.launch({executablePath:EDGE,headless:'new',
  args:['--no-sandbox','--window-size=1920,1080','--hide-scrollbars'],
  defaultViewport:{width:1920,height:1080,deviceScaleFactor:1}});
 const p=await b.newPage();
 p.on('console',m=>{const t=m.text(); if(/AUC|kalib/i.test(t))console.log('   >',t)});
 await p.goto(BASE+'?z=1',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(9000);
 await p.evaluate(()=>{document.querySelectorAll('.drawer').forEach(d=>{
   if(d.querySelector('summary').textContent.includes('Model doğruluğu'))d.open=true;});});
 await w(400);
 console.log('--- kalibrasyon oncesi ---');
 await p.evaluate(()=>document.querySelector('#btn-val').click()); await w(30000);
 console.log(await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,3).join(' ')));
 console.log('--- agirliklari veriden ogren ---');
 await p.evaluate(()=>document.querySelector('#btn-cal').click()); await w(90000);
 console.log(await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,40).join(' · ')));
 await p.screenshot({path:OUT+'06-dogruluk.png'});
 // oneriler kalibre agirliklarla
 await p.evaluate(()=>document.querySelector('.tab[data-pane="p-site"]')?.click()); await w(600);
 await p.evaluate(()=>document.querySelector('#btn-rec').click()); await w(15000);
 console.log('--- kalibre sonrasi en iyi saha ---');
 console.log(await p.evaluate(()=>document.querySelector('.rec-hero')?.innerText.split('\n').slice(0,8).join(' | ')));
 await p.screenshot({path:OUT+'07-kalibre-oneri.png'});
 await p.close(); await b.close();
})();
