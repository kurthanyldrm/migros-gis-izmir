const puppeteer=require('puppeteer-core');
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT='C:/Users/kurti/migros-gis/tools/shots/';
const w=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await puppeteer.launch({executablePath:EDGE,headless:'new',
  args:['--no-sandbox','--window-size=1920,1080','--hide-scrollbars'],
  defaultViewport:{width:1920,height:1080,deviceScaleFactor:1}});
 const p=await b.newPage();
 await p.goto('http://127.0.0.1:8777/index.html?son=1',{waitUntil:'networkidle2',timeout:60000}).catch(()=>{});
 await w(13000);
 await p.evaluate(()=>document.querySelector('#btn-rec').click()); await w(16000);
 console.log('HERO::', await p.evaluate(()=>document.querySelector('.rec-hero')?.innerText.split('\n').filter(x=>x.trim()).join(' | ')));
 console.log('DETAY::', await p.evaluate(()=>document.querySelector('#insp-body')?.innerText.split('\n').filter(x=>x.trim()).slice(0,42).join(' | ')));
 console.log('LISTE::', await p.evaluate(()=>[...document.querySelectorAll('.rec-row')].map(x=>x.innerText.replace(/\n/g,' ')).join('  ||  ')));
 await p.screenshot({path:OUT+'02-oneri.png'});
 await p.evaluate(()=>{document.querySelector('.tab[data-pane="p-ops"]').click();document.querySelector('#btn-fmt').click();});
 await w(16000);
 console.log('FORMAT::', await p.evaluate(()=>document.querySelector('#p-ops')?.innerText.split('\n').filter(x=>x.trim()).slice(0,14).join(' · ')));
 await p.screenshot({path:OUT+'05-format.png'});
 await p.close(); await b.close();
})();
