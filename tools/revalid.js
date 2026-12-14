const puppeteer=require('puppeteer-core');
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const w=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await puppeteer.launch({executablePath:EDGE,headless:'new',
   args:['--no-sandbox','--window-size=1920,1080','--hide-scrollbars'],
   defaultViewport:{width:1920,height:1080,deviceScaleFactor:1}});
 const p=await b.newPage();
 await p.goto('http://127.0.0.1:8777/index.html?rv=2',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(11000);
 await p.evaluate(()=>{document.querySelectorAll('.drawer').forEach(d=>{
   if(d.querySelector('summary').textContent.includes('Model doğruluğu'))d.open=true;});});
 await w(400);
 await p.evaluate(()=>document.querySelector('#btn-val').click()); await w(32000);
 console.log('ONCE :', (await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,2).join(' ')))||'-');
 await p.evaluate(()=>document.querySelector('#btn-cal').click()); await w(100000);
 console.log('SONRA:', (await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,46).join(' · ')))||'-');
 await p.evaluate(()=>document.querySelector('.tab[data-pane="p-site"]')?.click()); await w(500);
 await p.evaluate(()=>document.querySelector('#btn-rec').click()); await w(16000);
 console.log('ONERI:', (await p.evaluate(()=>document.querySelector('.rec-hero')?.innerText.split('\n').slice(0,9).join(' | ')))||'-');
 await p.screenshot({path:'C:/Users/kurti/migros-gis/tools/shots/06-dogruluk.png'});
 await p.close(); await b.close();
})();
