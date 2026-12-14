const puppeteer = require('puppeteer-core');
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE='http://127.0.0.1:8777/index.html', OUT='C:/Users/kurti/migros-gis/tools/shots/';
const w=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await puppeteer.launch({executablePath:EDGE,headless:'new',
   args:['--no-sandbox','--window-size=1920,1080','--hide-scrollbars'],
   defaultViewport:{width:1920,height:1080,deviceScaleFactor:1}});

 // 05 — format: once oneriler, sonra format sekmesi
 let p=await b.newPage();
 await p.goto(BASE+'?x=1',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(9000);
 await p.evaluate(()=>document.querySelector('#btn-rec').click()); await w(14000);
 await p.evaluate(()=>document.querySelector('.tab[data-pane="p-ops"]').click()); await w(800);
 await p.evaluate(()=>document.querySelector('#btn-fmt').click()); await w(14000);
 await p.screenshot({path:OUT+'05-format.png'});
 console.log('05:',(await p.evaluate(()=>document.querySelector('#p-ops').innerText)).split('\n').slice(0,10).join(' · '));
 await p.close();

 // 06 — model dogrulugu
 p=await b.newPage();
 await p.goto(BASE+'?y=1',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(9000);
 await p.evaluate(()=>{document.querySelectorAll('.drawer').forEach(d=>{
   if(d.querySelector('summary').textContent.includes('Model doğruluğu')) d.open=true;});});
 await w(500);
 await p.evaluate(()=>document.querySelector('#btn-val').click()); await w(35000);
 await p.screenshot({path:OUT+'06-dogruluk.png'});
 console.log('06:',(await p.evaluate(()=>document.querySelector('#val-out')?.innerText||'yok')).split('\n').slice(0,12).join(' · '));
 await p.close();
 await b.close();
})();
