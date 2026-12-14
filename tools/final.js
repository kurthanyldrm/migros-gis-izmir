const puppeteer=require('puppeteer-core');
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT='C:/Users/kurti/migros-gis/tools/shots/';
const w=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await puppeteer.launch({executablePath:EDGE,headless:'new',
  args:['--no-sandbox','--window-size=1920,1080','--hide-scrollbars'],
  defaultViewport:{width:1920,height:1080,deviceScaleFactor:1}});
 const p=await b.newPage();
 await p.goto('http://127.0.0.1:8777/index.html?fin=1',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(12000);

 // 1) dogrulama + kalibrasyon
 await p.evaluate(()=>{document.querySelectorAll('.drawer').forEach(d=>{
   if(d.querySelector('summary').textContent.includes('Model doğruluğu'))d.open=true;});});
 await w(400);
 await p.evaluate(()=>document.querySelector('#btn-val').click()); await w(32000);
 console.log('VAL_ONCE::', await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,2).join(' ')));
 await p.evaluate(()=>document.querySelector('#btn-cal').click()); await w(105000);
 console.log('VAL_SONRA::', await p.evaluate(()=>document.querySelector('#val-out')?.innerText.split('\n').slice(0,50).join(' · ')));
 await p.screenshot({path:OUT+'06-dogruluk.png'});

 // 2) oneriler
 await p.evaluate(()=>document.querySelector('.tab[data-pane="p-site"]')?.click()); await w(600);
 await p.evaluate(()=>document.querySelector('#btn-rec').click()); await w(18000);
 console.log('ONERI::', await p.evaluate(()=>document.querySelector('.rec-hero')?.innerText.split('\n').join(' | ')));
 console.log('DETAY::', await p.evaluate(()=>document.querySelector('#insp-body')?.innerText.split('\n').filter(x=>x.trim()).slice(0,34).join(' | ')));
 await p.screenshot({path:OUT+'02-oneri.png'});

 // 3) pazar + oz denetim
 await p.evaluate(()=>{document.querySelector('.tab[data-pane="p-market"]').click();document.querySelector('#btn-comp').click();});
 await w(14000);
 console.log('PAZAR::', await p.evaluate(()=>document.querySelector('#comp-out')?.innerText.split('\n').filter(x=>x.trim()).join(' | ')));
 await p.evaluate(()=>document.querySelectorAll('.mv-b').forEach(x=>{if(x.textContent.trim().startsWith('Baskın'))x.click()}));
 await w(5000);
 await p.screenshot({path:OUT+'04-baskin.png'});

 // 4) format
 await p.evaluate(()=>{document.querySelector('.tab[data-pane="p-ops"]').click();document.querySelector('#btn-fmt').click();});
 await w(14000);
 console.log('FORMAT::', await p.evaluate(()=>document.querySelector('#p-ops')?.innerText.split('\n').filter(x=>x.trim()).slice(0,12).join(' · ')));
 await p.screenshot({path:OUT+'05-format.png'});
 await p.close(); await b.close();
})();
