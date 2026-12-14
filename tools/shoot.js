/* Sunum için ekran görüntüsü — kurulu Edge'i puppeteer-core ile sürer. */
const puppeteer = require('puppeteer-core');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:8777/index.html';
const OUT  = 'C:/Users/kurti/migros-gis/tools/shots/';

const SHOTS = [
  { f: '01-ag.png',       q: 'a=1' },
  { f: '02-oneri.png',    q: 'b=1', tab: null,       run: '#btn-rec'  },
  { f: '03-pazar.png',    q: 'c=1', tab: 'p-market', run: '#btn-comp', view: 'Pazar payı' },
  { f: '04-baskin.png',   q: 'd=1', tab: 'p-market', run: '#btn-comp', view: 'Baskın zincir' },
  { f: '05-format.png',   q: 'e=1', tab: 'p-ops',    run: '#btn-fmt'  },
  { f: '06-dogruluk.png', q: 'f=1', tab: null,       run: '#btn-val', open: 'Model doğruluğu' },
];
const bekle = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--no-sandbox', '--window-size=1920,1080', '--hide-scrollbars'],
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  });
  for (const s of SHOTS) {
    const p = await b.newPage();
    await p.goto(`${BASE}?${s.q}`, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
    // ızgara hazır olana kadar bekle
    await p.waitForFunction(
      () => window.ANALYSIS && ANALYSIS.grid && ANALYSIS.grid().length > 0,
      { timeout: 60000 }).catch(() => console.log('  ızgara beklemesi aştı'));
    await bekle(1500);
    if (s.tab) { await p.evaluate(t =>
        document.querySelector(`.tab[data-pane="${t}"]`).click(), s.tab); await bekle(600); }
    if (s.open) { await p.evaluate(t => document.querySelectorAll('.drawer>summary')
        .forEach(x => { if (x.textContent.includes(t)) x.parentElement.open = true; }), s.open);
      await bekle(400); }
    if (s.run) { await p.evaluate(r => document.querySelector(r).click(), s.run);
      await bekle(s.run === '#btn-val' ? 30000 : 12000); }
    if (s.view) { await p.evaluate(v => document.querySelectorAll('.mv-b')
        .forEach(x => { if (x.textContent.trim().startsWith(v)) x.click(); }), s.view);
      await bekle(5000); }
    await p.screenshot({ path: OUT + s.f });
    const ozet = await p.evaluate(() => (document.querySelector('.rec-hero, .cmp-hero, #fmt-out')
      || {}).innerText || document.querySelector('#right .insp-h')?.innerText || '');
    console.log('✓', s.f, '|', ozet.split('\n').slice(0, 3).join(' · '));
    await p.close();
  }
  await b.close();
})();
