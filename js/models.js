/* ═══ MODELLER — Huff · doğrulama · duyarlılık · senaryo ═══
   Hepsi ANALYSIS.grid() üzerinde çalışır; compute() önce çağrılmış olmalı. */
window.MODELS = (function () {
  const AN = window.ANALYSIS, A = window.API, C = window.CFG;

  /* ─────────────────────────────────────────────────────────
     1 · HUFF (1963) OLASILIK MODELİ
     P(i→j) = (A_j / d_ij^β) / Σ_k (A_k / d_ik^β)
     Seçim kümesine rakipler de girer; Migros'un hücredeki
     yakalama olasılığı kendi mağazalarının toplamıdır.
     ───────────────────────────────────────────────────────── */

  const MAX_KM = 10;        // seçim kümesi yarıçapı
  const D_MIN  = 0.25;      // sıfıra bölünmeyi önleyen taban mesafe

  /* Çekicilik (A_j) = zincirin mağaza başına gerçekleşen cirosu (Migros = 1.00)
     × mağazanın format çarpanı. Zincir tabanı artık tahmin değil, şirketlerin
     yayımladığı 2025 rakamlarından geliyor. Format çarpanı, aynı zincir
     içindeki büyük/küçük format farkını temsil eder. */
  /* ── OSM kapsama düzeltmesi ───────────────────────────────────
     OpenStreetMap zincirleri eşit kaydetmiyor. Türkiye genelinde BİM'in
     14.473, Migros'un 3.662 mağazası var — yani BİM 3,95 kat fazla. Ama
     OSM'de İzmir'de ikisi de 109 nokta. İndirimciler sistematik olarak
     eksik kayıtlı.

     Düzeltme: her gözlenen mağaza, kendi zincirinden kaç gerçek mağazayı
     temsil ediyorsa o kadar ağırlık alır. Migros = 1 kabul edilir, çünkü
     mutlak kapsama oranı bilinemez; bilinen, zincirler ARASINDAKİ farktır.

       w(zincir) = (ulusal_zincir / ulusal_Migros) ÷ (gözlenen_zincir / gözlenen_Migros)

     Huff'ta aynı noktadaki N mağazanın toplam faydası N×u olduğundan,
     faydayı w ile çarpmak w adet mağazaya denktir. Yaklaşıklık şurada:
     gerçekte eksik mağazalar aynı noktada değil, çevreye dağılmıştır. */
  let COV = null, COV_KEY = '';
  function coverage(stores) {
    /* Yalnızca GERÇEK mağazalar sayılır. Senaryoda veya değerlendirmede
       eklenen sanal mağaza sayıma girerse Migros'un gözlenen sayısı artar,
       bütün rakiplerin ağırlığı kayar ve il genelinde sahte yamyamlaşma
       çıkar — aday başına 3 kat fazla. */
    const real = stores.filter(s => !s.virtual);
    const key = real.length + ':' + (real[0] && real[0].id);
    if (COV && COV_KEY === key) return COV;
    const obs = {};
    for (const s of real) obs[s.chain] = (obs[s.chain] || 0) + 1;
    const nat = C.CHAINS_FY2025;
    const oM = obs.migros || 1, nM = nat.migros.stores;
    const w = {};
    for (const k in nat) {
      const o = obs[k] || 0;
      w[k] = o > 0 ? (nat[k].stores / nM) / (o / oM) : 1;
    }
    w.migros = 1;
    COV = w; COV_KEY = key;
    return w;
  }
  function clearCoverage() { COV = null; COV_KEY = ''; }

  function attractiveness(s, cov) {
    if (s.attr != null) return s.attr * ((cov && cov[s.chain]) || 1);
    const base = (C.CHAINS_FY2025[s.chain] || {}).attract ?? 0.5;
    const n = (s.name || '').toLowerCase();
    let fmt = 1.0;
    if (/macrocenter|maccenter/.test(n)) fmt = 1.60;
    else if (s.kind === 'mall' || /avm|mall|park|forum|point/.test(n)) fmt = 1.40;
    else if (s.kind === 'convenience' || /jet|hemen|express|kiosk/.test(n)) fmt = 0.70;
    return base * fmt * ((cov && cov[s.chain]) || 1);
  }

  /* Tam yelpazeli formatlar. Sert indirimciler (BİM, A101, ŞOK) dar
     ürün yelpazesiyle çalışır ve mağazalarının büyük kısmında alkol
     satış ruhsatı yoktur; dolayısıyla geniş sepette rakip değildirler.
     Bu, Migros'un indirimci yoğun mahallelerdeki yapısal avantajıdır. */
  const FULL_RANGE = new Set(['migros', 'carrefour']);

  /* wideShare: harcamanın geniş sepete (alkol, şarküteri, taze ürün,
     marka çeşidi) giden payı. 0 verilirse tek sepetli klasik Huff. */
  /* sink: modellenmeyen perakende arzı. OSM'deki 414 zincir mağaza,
     İzmir'deki gıda satış noktalarının küçük bir kısmıdır — bakkallar,
     yerel zincirler, semt pazarları ve kasap/manav veride yoktur.
     Bunlar modele girmezse Migros'un payı olduğundan çok yüksek çıkar
     ve açılan her yeni mağaza "kendi ağından çalıyor" gibi görünür.
     Her hücrede mevcut seçeneklerin toplam faydasının k katı kadar
     bir artık seçenek eklenir. */
  /* Hücre–mağaza mesafeleri her çağrıda yeniden hesaplanıyordu.
     Mağaza listesi değerlendirme boyunca sabit olduğundan komşuluk
     tablosu bir kez kurulup tekrar kullanılır. Tek aday değerlendirmesi
     30 kez Huff çözdüğü için bu en büyük maliyetti. */
  let NB = null, NB_KEY = '';
  function neighbours(stores) {
    const key = stores.length + '|' + (stores[0] && stores[0].id) + '|' +
                (stores[stores.length - 1] && stores[stores.length - 1].id);
    if (NB && NB_KEY === key) return NB;
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);
    const cov = coverage(stores);
    const pool = stores.map(s => ({ s, a: attractiveness(s, cov), full: FULL_RANGE.has(s.chain) }));
    NB = grid.map(c => {
      const p = [c.lat, c.lon], list = [];
      for (const o of pool) {
        const d = A.haversine(p, [o.s.lat, o.s.lon]);
        if (d <= MAX_KM) list.push([o.s, o.a / Math.pow(Math.max(d, D_MIN), 2), o.full, d]);
      }
      return { c, list };
    });
    NB_KEY = key;
    NB.beta = 2;
    return NB;
  }
  const clearNB = () => { NB = null; NB_KEY = ''; clearCoverage(); };

  function huff(stores, beta = 2.0, wideShare = 0, sinkK = 0, extra = null) {
    const nb = neighbours(extra ? stores.slice(0, stores.length) : stores);
    const useCache = Math.abs(beta - 2) < 1e-9;
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);
    const cov = coverage(stores);
    const pool = stores.map(s => ({ s, a: attractiveness(s, cov), full: FULL_RANGE.has(s.chain) }));
    const capture = new Map();            // store.id → yakalanan nüfus endeksi
    const byChain = new Map();            // zincir → toplam yakalama

    let migTotal = 0, allTotal = 0;

    for (let gi = 0; gi < grid.length; gi++) {
      const c = grid[gi];
      const p = [c.lat, c.lon];
      const util = [];
      let sumAll = 0, sumWide = 0;
      if (useCache && nb[gi] && nb[gi].c === c) {
        for (const [s, u, full] of nb[gi].list) {
          util.push([s, u, full]); sumAll += u; if (full) sumWide += u;
        }
      } else {
        for (const o of pool) {
          const d = A.haversine(p, [o.s.lat, o.s.lon]);
          if (d > MAX_KM) continue;
          const u = o.a / Math.pow(Math.max(d, D_MIN), beta);
          util.push([o.s, u, o.full]);
          sumAll += u;
          if (o.full) sumWide += u;
        }
      }
      if (!sumAll) { c.huff = 0; continue; }
      /* Modellenmeyen perakende: bakkal, yerel zincir, semt pazarı, manav,
         kasap, tekel. Terimin büyüklüğü toplam perakende yoğunluğuyla
         (sumAll) ölçeklenir ve HER İKİ sepette de aynı büyüklüktedir.

         Geniş sepette (alkol, şarküteri, taze ürün) indirimciler rakip
         değildir — ama küçük bağımsız perakende tam da orada en güçlüdür.
         Geniş sepeti Migros-Carrefour tekeli saymak Migros'u gerçekte
         olmadığı kadar baskın gösteriyordu. */
      const sink = sumAll * sinkK;
      const denomAll = sumAll + sink;
      const denomWide = sumWide + sink;

      /* Geniş sepet payı hücreye göre değişir: alkol ve yeme-içme
         yoğunluğu düşük mahallede Migros'un yapısal avantajı da azalır. */
      const wide = wideShare ? AN.wideAt(c, wideShare) : 0;
      const wBasic = 1 - wide;
      c.wideLocal = wide;

      let mig = 0;
      for (const [s, u, full] of util) {
        // temel sepet: herkes rakip · geniş sepet: yalnız tam yelpaze
        const prB = u / denomAll;
        const prW = (full && denomWide) ? u / denomWide : 0;
        const pr = wBasic * prB + wide * prW;
        byChain.set(s.chain, (byChain.get(s.chain) || 0) + pr * c.pop);
        if (s.chain === 'migros') {
          mig += pr;
          capture.set(s.id, (capture.get(s.id) || 0) + pr * c.pop);
        }
      }
      c.huff = mig;                       // 0–1, hücredeki Migros pazar payı
      /* Tek mağaza eklemenin etkisi kapalı formülle hesaplanabilsin diye
         hücre bazlı toplamlar saklanır: yeni mağaza eklendiğinde tüm
         model baştan çözülmek yerine paydalar güncellenir. */
      c._sumAll = denomAll; c._sumWide = denomWide; c._sink = sink;
      c._migB = 0; c._migW = 0;
      for (const [s, u, full] of util) if (s.chain === 'migros') {
        c._migB += u / denomAll;
        if (full && denomWide) c._migW += u / denomWide;
      }
      // hücredeki zincir payları — "baskın zincir" görünümü için
      const ps = {};
      for (const [s, u, full] of util) {
        const prB = u / denomAll;
        const prW = (full && denomWide) ? u / denomWide : 0;
        ps[s.chain] = (ps[s.chain] || 0) + wBasic * prB + wide * prW;
      }
      c.chainShares = Object.entries(ps).map(([chain, share]) => ({ chain, share }))
        .sort((x, y) => y.share - x.share);
      c.leadChain = c.chainShares[0] ? c.chainShares[0].chain : null;
      c.leadShare = c.chainShares[0] ? c.chainShares[0].share : 0;
      c.huffBasic = wide ? (() => {
        let m = 0;
        for (const [s, u] of util) if (s.chain === 'migros') m += u / denomAll;
        return m;
      })() : mig;
      migTotal += mig * c.pop;
      allTotal += c.pop;
    }

    const ranked = [...capture.entries()]
      .map(([id, v]) => ({ store: stores.find(s => s.id === id), capture: v }))
      .filter(x => x.store)
      .sort((a, b) => b.capture - a.capture);

    const chainTotal = [...byChain.values()].reduce((a, b) => a + b, 0) || 1;
    const chains = [...byChain.entries()]
      .map(([chain, v]) => ({ chain, capture: v, share: v / chainTotal }))
      .sort((a, b) => b.share - a.share);

    return {
      share: allTotal ? migTotal / allTotal : 0,   // ağırlıklı toplam pazar payı
      ranked, capture, chains, beta, wideShare, cells: grid.length
    };
  }

  /* ─────────────────────────────────────────────────────────
     2 · MODEL DOĞRULAMA
     Soru: talep modeli, Migros'un GERÇEKTE nerede olduğunu
     açıklıyor mu? Gerçek mağaza hücrelerinin skoru, rastgele
     yerleşim hücrelerinden anlamlı biçimde yüksek olmalı.

     Doğrulama skoru yer seçim skorundan iki noktada ayrılır:
      · yamyamlaşma cezası çıkarılır — o terim "mevcutlara göre
        YENİ mağaza nereye" sorusuna aittir, burada her gerçek
        mağazayı haksız yere cezalandırırdı;
      · erişilebilirlik yalnızca rakiplerden hesaplanır (accC),
        yoksa mağaza kendi varlığıyla skorunu şişirir.
     ───────────────────────────────────────────────────────── */

  /* Ağırlıklar işaretli olabilir: kalibrasyon, bir kriterin yönünü de
     veriden öğrenir. Normalizasyon mutlak değer toplamıyla yapılır. */
  /* Doğrulama ve kalibrasyonda kullanılan değişken seti.
     Hepsi ölçülmüş veriden gelir; ağırlıkları veriden öğrenilir.      */
  const VARS = [
    ['pop',     'Nüfus yoğunluğu',       c => c.nPop],
    ['hane',    'Hane yoğunluğu',        c => c.nHane ?? 0],
    ['comp',    'Rekabetten uzaklık',    c => 1 - c.nComp],
    ['transit', 'Toplu taşıma erişimi',  c => c.nTransit ?? 0],
    ['park',    'Otopark erişimi',       c => c.nPark ?? 0],
    ['sege',    'SEGE gelişmişlik',      c => c.nSege ?? .5],
    ['water',   'Su tüketimi (refah)',   c => c.nAfflu ?? .5],
    ['pazar',   'Semt pazarı yakınlığı', c => c.nPazar ?? 0],
    ['acc',     'Ticari yoğunluk',       c => c.nAccC],
    ['fashion', 'Merkezîlik (giyim/AVM)', c => c.nFashion ?? 0]
  ];

  function vScore(c, w) {
    let s = 0, t = 0;
    for (const [k, , get] of VARS) {
      const wk = w[k];
      if (!wk) continue;
      s += wk * get(c); t += Math.abs(wk);
    }
    return t ? s / t : 0;
  }

  // Mağaza hücreleri bir kez bulunur, sonraki çağrılar için saklanır
  let CELLS = null;
  function splitCells(stores) {
    const land = AN.grid().filter(c => c.land);
    const mig = stores.filter(s => s.chain === 'migros');
    const hit = new Set();
    for (const s of mig) {
      let best = null, bd = Infinity;
      for (const c of land) {
        const d = A.haversine([s.lat, s.lon], [c.lat, c.lon]);
        if (d < bd) { bd = d; best = c; }
      }
      if (best && bd < 1.2) hit.add(best);
    }
    CELLS = { store: [...hit], bg: land.filter(c => !hit.has(c)) };
    return CELLS;
  }

  /* AUC — Mann-Whitney U. P(rastgele mağaza hücresi > rastgele boş hücre) */
  function aucOf(sScores, bScores) {
    const sorted = [...bScores].sort((a, b) => a - b);
    let auc = 0;
    for (const v of sScores) {
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
      let eq = 0;
      for (let i = lo; i < sorted.length && sorted[i] === v; i++) eq++;
      auc += (lo + eq / 2) / sorted.length;
    }
    return auc / sScores.length;
  }

  function validate(stores, w, cells) {
    const cl = cells || splitCells(stores);
    if (cl.store.length < 10) return null;

    const sScores = cl.store.map(c => vScore(c, w));
    const bScores = cl.bg.map(c => vScore(c, w));
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const auc = aucOf(sScores, bScores);

    // tek tek kriterlerin açıklayıcılığı
    const solo = {};
    for (const [k, label, get] of VARS)
      solo[k] = { label, auc: aucOf(cl.store.map(get), cl.bg.map(get)) };

    const sorted = [...bScores].sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * 0.80)];
    const inTop = sScores.filter(v => v >= cut).length;

    // histogram için 0–1 aralığına çek
    const lo = Math.min(...sScores, ...bScores), hi = Math.max(...sScores, ...bScores);
    const rng = (hi - lo) || 1;
    const hist = arr => {
      const h = new Array(10).fill(0);
      for (const v of arr) h[Math.min(9, Math.floor((v - lo) / rng * 10))]++;
      return h.map(x => x / arr.length);
    };

    const sM = mean(sScores), bM = mean(bScores);
    return {
      n: sScores.length, nBg: bScores.length,
      storeMean: (sM - lo) / rng, bgMean: (bM - lo) / rng,
      lift: bM !== 0 ? sM / bM : 0,
      auc, solo, inTop, topPct: inTop / sScores.length,
      histStore: hist(sScores), histBg: hist(bScores)
    };
  }

  /* ─────────────────────────────────────────────────────────
     2b · KALİBRASYON
     "Ağırlıkları siz seçtiniz" itirazının cevabı: ağırlıkları
     seçmek yerine, Migros'un gerçek yerleşimini en iyi açıklayan
     kombinasyonu rastgele arama ile BULURUZ. Kriterlerin işareti
     de serbesttir — rekabet teriminin yönü veriden öğrenilir.
     ───────────────────────────────────────────────────────── */
  function calibrate(stores, iters = 400, onProgress) {
    const cl = splitCells(stores);
    if (cl.store.length < 10) return Promise.resolve(null);

    const sCache = cl.store, bCache = cl.bg;
    let best = null;
    const base = validate(stores, { pop: 40, comp: 25, acc: 20 }, cl);

    return new Promise(resolve => {
      let i = 0;
      const step = () => {
        const until = Math.min(iters, i + 25);
        for (; i < until; i++) {
          // nüfus pozitif kabul edilir, diğerlerinin yönü veriden öğrenilir
          const w = { pop: Math.random() };
          for (const [k] of VARS) if (k !== 'pop') w[k] = Math.random() * 2 - 1;
          const auc = aucOf(sCache.map(c => vScore(c, w)), bCache.map(c => vScore(c, w)));
          if (!best || auc > best.auc) best = { w, auc };
        }
        onProgress && onProgress(i / iters);
        if (i < iters) setTimeout(step, 0);
        else {
          let t = 0;
          for (const [k] of VARS) t += Math.abs(best.w[k] || 0);
          t = t || 1;
          const pct = {};
          for (const [k, label] of VARS) pct[k] = { label, v: (best.w[k] || 0) / t * 100 };
          resolve({
            weights: best.w, auc: best.auc, pct,
            baseline: base ? base.auc : null,
            full: validate(stores, best.w, cl),
            iters
          });
        }
      };
      step();
    });
  }

  /* ─────────────────────────────────────────────────────────
     3 · DUYARLILIK ANALİZİ (Monte Carlo)
     Ağırlıklar rastgele seçildiğinde hangi sahalar ilk N'de
     kalmayı sürdürüyor? Sık çıkanlar "ağırlıktan bağımsız
     sağlam" adaylardır.
     ───────────────────────────────────────────────────────── */

  function sensitivity(runs = 150, topN = 8, minSep = 2.5, onProgress) {
    const grid = AN.grid();
    const pool = grid.filter(c => c.land && c.nPop > 0.08);
    const tally = new Map();

    return new Promise(resolve => {
      let i = 0;
      const step = () => {
        const until = Math.min(runs, i + 15);
        for (; i < until; i++) {
          const w = { pop: Math.random(), comp: Math.random(),
                      acc: Math.random(), can: Math.random() };
          const t = w.pop + w.comp + w.acc + w.can;
          for (const c of pool)
            c._s = (w.pop * c.nPop + w.comp * (1 - c.nComp) +
                    w.acc * c.nAcc + w.can * (1 - c.nCan)) / t;

          const sorted = [...pool].sort((a, b) => b._s - a._s);
          const picked = [];
          for (const c of sorted) {
            if (picked.length >= topN) break;
            if (picked.every(o => A.haversine([c.lat, c.lon], [o.lat, o.lon]) >= minSep))
              picked.push(c);
          }
          for (const c of picked) tally.set(c, (tally.get(c) || 0) + 1);
        }
        onProgress && onProgress(i / runs);
        if (i < runs) setTimeout(step, 0);
        else {
          const out = [...tally.entries()]
            .map(([cell, n]) => ({ cell, freq: n / runs }))
            .sort((a, b) => b.freq - a.freq);
          resolve({ runs, results: out, robust: out.filter(x => x.freq >= 0.6) });
        }
      };
      step();
    });
  }

  /* ─────────────────────────────────────────────────────────
     4 · SENARYO — "buraya mağaza açarsak ne olur?"
     Sanal mağaza eklenir, Huff ve kapsama yeniden çözülür,
     öncesi/sonrası farkı raporlanır.
     ───────────────────────────────────────────────────────── */

  function scenario(stores, virtuals, beta = 2.0, wide = 0, targetPct = 15) {
    const k = sinkFor(stores, beta, wide, targetPct);
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);

    const before = huff(stores, beta, wide, k);
    const bCap = new Map(before.capture);
    const bCell = new Map(grid.map(c => [c, c.huff]));

    const withNew = [...stores, ...virtuals];
    const after = huff(withNew, beta, wide, k);

    // kapsama: nüfus ağırlıklı ortalama "en yakın Migros" mesafesi
    const migB = stores.filter(s => s.chain === 'migros');
    const migA = [...migB, ...virtuals];
    const avgDist = (list) => {
      let num = 0, den = 0;
      for (const c of grid) {
        let d = Infinity;
        for (const s of list) {
          const k = A.haversine([c.lat, c.lon], [s.lat, s.lon]);
          if (k < d) d = k;
        }
        num += d * c.pop; den += c.pop;
      }
      return den ? num / den : 0;
    };
    const dB = avgDist(migB), dA = avgDist(migA);

    // 2 km'den uzak nüfuslu hücreler (hizmet açığı)
    const gapCount = (list) => grid.filter(c => {
      if (c.nPop <= 0.10) return false;
      let d = Infinity;
      for (const s of list) {
        const k = A.haversine([c.lat, c.lon], [s.lat, s.lon]);
        if (k < d) d = k;
      }
      return d > 2.0;
    }).length;
    const gB = gapCount(migB), gA = gapCount(migA);

    // mevcut mağazalardan en çok etkilenenler (yamyamlaşma)
    const losers = migB.map(s => {
      const b = bCap.get(s.id) || 0, a = after.capture.get(s.id) || 0;
      return { store: s, before: b, after: a, deltaPct: b ? (a - b) / b * 100 : 0 };
    }).filter(x => x.deltaPct < -0.3).sort((a, b) => a.deltaPct - b.deltaPct);

    // yeni mağazaların kendi yakalaması
    const gains = virtuals.map(v => ({ store: v, capture: after.capture.get(v.id) || 0 }));

    // kazanılan yeni nüfus payı (toplam Migros payındaki artış)
    const capTotal = [...after.capture.values()].reduce((a, b) => a + b, 0);
    const capTotalB = [...bCap.values()].reduce((a, b) => a + b, 0);

    for (const c of grid) c.huffBefore = bCell.get(c);

    return {
      shareBefore: before.share, shareAfter: after.share,
      avgDistBefore: dB, avgDistAfter: dA,
      gapBefore: gB, gapAfter: gA,
      captureBefore: capTotalB, captureAfter: capTotal,
      losers, gains, after
    };
  }

  /* ─────────────────────────────────────────────────────────
     5 · FİLO BOYUTLANDIRMA
     M/M/c benzeri kesikli olay kuyruğu. Siparişler Poisson
     gelir, c kurye hizmet verir, SLA aşım oranı ölçülür.
     ───────────────────────────────────────────────────────── */

  function fleet(ordersPerHour, serviceMin, slaMin = 45, maxC = 30, hours = 6) {
    const out = [];
    const lambda = ordersPerHour / 60;                 // sipariş / dakika
    for (let c = 1; c <= maxC; c++) {
      // kesikli olay simülasyonu
      const free = new Array(c).fill(0);
      let t = 0, n = 0, late = 0, waitSum = 0, cycleSum = 0, busyMin = 0, maxQ = 0;
      const horizon = hours * 60;
      while (t < horizon) {
        t += -Math.log(1 - Math.random()) / lambda;    // üstel aralık
        if (t >= horizon) break;
        let bi = 0;
        for (let i = 1; i < c; i++) if (free[i] < free[bi]) bi = i;
        const start = Math.max(t, free[bi]);
        const wait = start - t;
        // hizmet süresi: ortalama serviceMin, %25 değişkenlik
        const svc = Math.max(4, serviceMin * (0.75 + Math.random() * 0.5));
        free[bi] = start + svc;
        busyMin += Math.max(0, Math.min(start + svc, horizon) - Math.min(start, horizon));
        const cycle = wait + svc;
        n++; waitSum += wait; cycleSum += cycle;
        if (wait > maxQ) maxQ = wait;
        if (cycle > slaMin) late++;
      }
      out.push({
        couriers: c, orders: n,
        avgWait: n ? waitSum / n : 0,
        avgCycle: n ? cycleSum / n : 0,
        maxWait: maxQ,
        lateRate: n ? late / n : 0,
        utilization: Math.min(1, busyMin / (c * horizon))
      });
      // doyum noktasının epey ötesine geçince dur
      const last = out[out.length - 1];
      if (last.lateRate < 0.01 && last.utilization < 0.80 && c > 2) break;
    }
    // SLA'yı tutan VE doluluğu %90'ın altında kalan (kararlı) en küçük filo
    const ok = out.find(r => r.lateRate <= 0.05 && r.utilization <= 0.90)
            || out.find(r => r.lateRate <= 0.05);
    return { curve: out, recommended: ok || out[out.length - 1], slaMin, ordersPerHour };
  }

  /* ─────────────────────────────────────────────────────────
     6 · YATIRIM DEĞERLENDİRME
     "Buraya açarsak para kazanır mıyız?"

     Zincir şu şekilde kurulur:
       Huff yakalama olasılığı → yakalanan kişi sayısı
       → market harcaması → organize perakende payı → ciro
       → brüt marj → işletme giderleri → yıllık katkı (EBITDA)
       → geri ödeme süresi, NPV, başabaş noktası

     Kritik nokta: yakalanan talebin bir kısmı MEVCUT Migros
     mağazalarından çalınır. O kısım yeni ciro değildir ve
     düşülür. Net artan talep hesaplanmadan yapılan değerlendirme
     yatırımı sistematik olarak olduğundan kârlı gösterir.
     ───────────────────────────────────────────────────────── */

  // Göreli nüfus yüzeyini gerçek kişi sayısına ölçekler
  let PEOPLE_SCALE = null;
  function peopleScale() {
    if (PEOPLE_SCALE) return PEOPLE_SCALE;
    const b = C.CORE;
    /* Çekirdek alandaki gerçek nüfus: mahalle verisi varsa ondan,
       yoksa ilçe toplamlarından. */
    const mah = (AN.mahalle && AN.mahalle()) || [];
    const inCore = mah.length
      ? mah.filter(m2 => m2.lat >= b.s && m2.lat <= b.n && m2.lon >= b.w && m2.lon <= b.e)
      : C.DISTRICTS.filter(d => d.lat >= b.s && d.lat <= b.n && d.lon >= b.w && d.lon <= b.e);
    const totalPop = inCore.reduce((a, d) => a + d.p, 0);
    const surface = AN.grid().filter(c => c.land).reduce((a, c) => a + c.pop, 0);
    PEOPLE_SCALE = surface ? totalPop / surface : 0;
    return PEOPLE_SCALE;
  }

  function districtOf(lat, lon) {
    let best = null, bd = Infinity;
    for (const d of C.DISTRICTS) {
      const km = A.haversine([lat, lon], [d.lat, d.lon]);
      if (km < bd) { bd = km; best = d; }
    }
    return best;
  }

  /* Tek bir saha için tam değerlendirme */
  let BEFORE = null, BEFORE_KEY = '';
  function baseHuff(stores, beta, wide, k) {
    const key = [stores.length, beta, wide, k].join('|');
    if (BEFORE && BEFORE_KEY === key) return BEFORE;
    BEFORE = huff(stores, beta, wide, k);
    BEFORE_KEY = key;
    return BEFORE;
  }

  function appraise(stores, site, p, beta = 2.0, wide = 0) {
    const k = sinkFor(stores, beta, wide, p.targetShare ?? 15);
    const scale = peopleScale();
    const REF_AREA = 800;                     // referans mağaza alanı (m²)
    const virt = {
      id: 'appraise/' + site.lat.toFixed(4) + ',' + site.lon.toFixed(4),
      name: 'Aday saha', chain: 'migros',
      lat: site.lat, lon: site.lon, kind: 'supermarket', virtual: true,
      // Huff'un özgün formülasyonunda çekicilik satış alanıdır
      attr: Math.sqrt(p.area / REF_AREA)
    };

    const before = baseHuff(stores, beta, wide, k);

    /* Yeni mağazanın etkisi kapalı formülle:
       çok terimli seçim modelinde bir seçenek eklendiğinde diğerlerinin
       payı denomB/denomA oranında küçülür. Bütün modeli yeniden çözmeye
       gerek yok — 30 aday için 30 kez çözmek en büyük maliyetti.       */
    const grid0 = AN.grid().filter(c => c.land && c.nPop > 0.02);
    const aV = virt.attr, wB = 1 - wide, sinkK = k;
    let gross = 0, cannib = 0;
    for (const c of grid0) {
      if (!c._sumAll) continue;
      const d = A.haversine([c.lat, c.lon], [site.lat, site.lon]);
      if (d > MAX_KM) continue;
      const u = aV / Math.pow(Math.max(d, D_MIN), beta);
      /* Artık seçenek terimi mevcut faydaların k katıdır; yeni mağaza
         eklenince o da büyür. Paydaya u değil u*(1+k) eklenir. */
      const du = u * (1 + sinkK);
      const dA = c._sumAll + du, dW = c._sumWide + du;
      const prNew = wB * (u / dA) + wide * (u / dW);
      gross += prNew * c.pop;
      // mevcut Migros mağazalarının kaybı
      const migAfterB = c._migB * (c._sumAll / dA);
      const migAfterW = c._sumWide ? c._migW * (c._sumWide / dW) : 0;
      const lostB = (c._migB - migAfterB) * wB;
      const lostW = (c._migW - migAfterW) * wide;
      cannib += (lostB + lostW) * c.pop;
    }
    gross *= scale; cannib *= scale;

    const mig = stores.filter(s => s.chain === 'migros');
    let capSum = 0, capN = 0;
    for (const s of mig) {
      const b = before.capture.get(s.id) || 0;
      if (b > 0) { capSum += b; capN++; }
    }

    /* GÖZLENEN TAVAN — modelin kendini frenlemesi.
       Model, hiçbir mevcut Migros'un ulaşamadığı müşteri sayılarını
       öngörebiliyordu: İzmir'in en iyi mağazası ~13.800 kişi çekerken
       yeni bir saha için 19.000–40.000 çıkıyordu. Bunun başlıca sebebi
       mevcut mağazaların GERÇEK BÜYÜKLÜĞÜNÜN bilinmemesi: 109 Migros'un
       94'ünün formatı OSM'de yazmıyor, hepsi ortalama boy sayılıyor,
       dolayısıyla büyük mağazaların rekabeti eksik modelleniyor.

       Tahmin uydurmak yerine model gözlemle sınırlanıyor: bir yeni
       mağaza, şehirdeki en iyi mevcut mağazanın en fazla 1,2 katını
       çekebilir. Sınır devreye girdiğinde kullanıcıya bildiriliyor. */
    const obsMax = maxObservedCapture(stores, before, scale);
    const demandCeil = obsMax > 0 ? obsMax * 1.2 : Infinity;
    const ceilHit = gross > demandCeil;
    if (ceilHit) {
      const f = demandCeil / gross;
      gross *= f; cannib *= f;
    }

    const net = Math.max(0, gross - cannib);
    const cannibPct = gross > 0 ? cannib / gross * 100 : 0;

    /* ── gelir ──
       Kişi başı harcama tahmin etmek yerine model, Migros'un YAYIMLADIĞI
       ortalama mağaza cirosuna çapalanır: modeldeki ortalama Migros
       mağazasının yakaladığı müşteri sayısı o ciroya eşitlenir ve
       müşteri başına ciro buradan türetilir. Böylece OSM'nin eksik
       mağaza kapsamasından kaynaklanan ölçek hatası da düzelir.       */
    const avgCapture = capN ? (capSum / capN) * scale : 1;
    const revPerPerson = avgCapture > 0 ? p.avgStoreRevenue / avgCapture : 0;
    const demandRevenue = net * revPerPerson;

    /* Kapasite sınırı: bir mağaza alanının elverdiğinden fazlasını satamaz.
       Büyük mağazalarda m² verimliliği düşer (geniş reyonlar, depo payı),
       bu yüzden referans alana göre hafif azalan bir üs uygulanır.      */
    const densityDecay = Math.pow(REF_AREA / p.area, 0.15);
    const capacityRevenue = p.area * p.salesPerM2 * densityDecay;
    const revenue = Math.min(demandRevenue, capacityRevenue);
    const capped = demandRevenue > capacityRevenue;
    const grossProfit = revenue * (p.margin / 100);

    // ── giderler ──
    const d = districtOf(site.lat, site.lon);
    const ri     = C.rentIdx(d.n);
    const rentIdx = ri.v;
    const rent   = p.area * p.rentBase * rentIdx * 12;
    /* Personel alanla birlikte artar; ölçek ekonomisi nedeniyle
       doğrusalın altında (üs 0,8). Sabit tutulursa model, büyük
       mağazayı yapay olarak kârlı gösterir. */
    const staffN = p.staff * Math.pow(p.area / REF_AREA, 0.8);
    const staff  = staffN * p.staffCost * 12;
    const opex   = p.area * p.opexM2 * 12;

    // lojistik: en yakın dağıtım merkezine uzaklık
    let dcKm = Infinity, dc = null;
    for (const x of C.DCS) {
      const km = A.haversine([site.lat, site.lon], [x.lat, x.lon]);
      if (km < dcKm) { dcKm = km; dc = x; }
    }
    const logistics = dcKm * 2 * 310 * 24;      // günde 1 sefer gidiş-dönüş, ₺24/km

    /* Kalan işletme giderleri — amortisman, pazarlama, fire, kart komisyonu,
       merkez payı. Tek tek tahmin edilmez: ortalama bir Migros mağazası
       şirketin YAYIMLADIĞI FAVÖK marjını üretecek şekilde kalibre edilir.
       Böylece konuma göre değişen kalemler (kira, lojistik, alan) serbest
       kalırken toplam maliyet yapısı gerçek ekonomiyle tutarlı olur.     */
    const other = revenue * otherCostPct(p);
    const costs = rent + staff + opex + logistics + other;
    const ebitda = grossProfit - costs;

    // ── yatırım ölçütleri ──
    const capex = p.area * p.capexM2;
    const payback = ebitda > 0 ? capex / ebitda : Infinity;
    const r = p.discount / 100;
    let npv = -capex;
    for (let y = 1; y <= p.years; y++) npv += ebitda / Math.pow(1 + r, y);

    // IRR — ikili arama (sabit yıllık nakit akışı)
    let irr = null;
    if (ebitda > 0) {
      let lo = -0.9, hi = 5;
      for (let i = 0; i < 60; i++) {
        const m = (lo + hi) / 2;
        let v = -capex;
        for (let y = 1; y <= p.years; y++) v += ebitda / Math.pow(1 + m, y);
        if (v > 0) lo = m; else hi = m;
      }
      irr = lo * 100;
    }

    // ── başabaş: kârlılık için gereken en düşük net müşteri sayısı ──
    /* Başabaş: müşteri başına KATKI, ciroyla değişmeyen giderleri
       karşılayana kadar. "Diğer" gideri ciroya oranlı olduğu için zaten
       katkı payından düşülüyor; bir de sabit maliyetlere eklenince iki
       kez sayılıyor ve başabaş noktası ~%80 şişiyordu. Sabit kalemler
       yalnızca kira, personel, işletme ve lojistiktir. */
    const fixedCosts = rent + staff + opex + logistics;
    const contribPerPerson = revPerPerson * (p.margin / 100 - otherCostPct(p));
    const breakEvenPeople = contribPerPerson > 0 ? fixedCosts / contribPerPerson : Infinity;
    const safety = breakEvenPeople > 0 ? (net / breakEvenPeople - 1) * 100 : -100;

    const verdict = npv > capex * 0.5 && payback <= 5 ? ['AÇ', 'go']
                  : npv > 0 && payback <= 8          ? ['DEĞERLENDİR', 'maybe']
                  : ['AÇMA', 'no'];

    return {
      site, district: d.n, rentIdx, rentSrc: ri.src,
      gross, cannib, cannibPct, net,
      avgCapture, revPerPerson, demandRevenue, capacityRevenue, capped,
      revenue, grossProfit, salesPerM2Real: p.area ? revenue / p.area : 0,
      costs: { rent, staff, opex, logistics, other, total: costs },
      otherPct: otherCostPct(p) * 100, staffN, densityDecay,
      dcKm, dc: dc ? dc.n : '—',
      ebitda, capex, payback, npv, irr,
      breakEvenPeople, safety, verdict, ceilHit, obsMax
    };
  }

  /* Artık seçenek katsayısı: Migros'un bölge genelindeki modellenmiş payı
     hedeflenen gerçekçi paya inecek şekilde çözülür. Ölçekleme her hücrede
     aynı oranda uygulandığından tek adımda tam sonuç verir. */
  let SINK = null, SINK_KEY = '';
  /* Modellenmeyen rekabetin şiddetini, Migros'un alan geneli payı hedefe
     oturacak şekilde çözer.

     Kapalı formül (k = ham/hedef − 1) yalnızca tek sepetli modelde
     geçerli; iki sepette terim temel sepetin toplamıyla ölçeklendiği
     için pay, k'nin doğrusal olmayan fonksiyonu. Pay k'de kesin azalan
     olduğundan ikiye bölme güvenle yakınsıyor. */
  function sinkFor(stores, beta, wide, targetPct) {
    const key = [stores.length, beta, wide, targetPct].join('|');
    if (SINK != null && SINK_KEY === key) return SINK;
    const t = Math.max(0.005, targetPct / 100);
    const shareAt = k => huff(stores, beta, wide, k).share;

    let k = 0;
    if (shareAt(0) > t) {
      let lo = 0, hi = 1;
      while (shareAt(hi) > t && hi < 4096) hi *= 2;      // üst sınırı bul
      for (let i = 0; i < 40 && hi - lo > 1e-4; i++) {   // ikiye bölme
        const mid = (lo + hi) / 2;
        if (shareAt(mid) > t) lo = mid; else hi = mid;
      }
      k = (lo + hi) / 2;
    }
    SINK = k;
    SINK_KEY = key;
    return SINK;
  }

  /* Kalan gider oranının kalibrasyonu — referans mağaza üzerinden tek sefer */
  let OTHER_PCT = null, OTHER_KEY = '';
  function otherCostPct(p) {
    const key = [p.margin, p.rentBase, p.staff, p.staffCost, p.opexM2, p.salesPerM2].join('|');
    if (OTHER_PCT != null && OTHER_KEY === key) return OTHER_PCT;
    const F = C.MIGROS_FY2025;
    const A0 = F.areaPerStore;                       // ~563 m² ortalama mağaza
    const rev0 = F.revPerStore;                      // ~113 mn ₺
    const gp0 = rev0 * (p.margin / 100);
    const rent0 = A0 * p.rentBase * 1.0 * 12;        // ortalama kira endeksi
    const staff0 = p.staff * Math.pow(A0 / 800, 0.8) * p.staffCost * 12;
    const opex0 = A0 * p.opexM2 * 12;
    const log0 = 15 * 2 * 310 * 24;                  // ortalama DM mesafesi ~15 km
    const target = rev0 * (F.ebitdaMargin / 100);
    OTHER_PCT = Math.max(0, (gp0 - rent0 - staff0 - opex0 - log0 - target) / rev0);
    OTHER_KEY = key;
    return OTHER_PCT;
  }
  const otherPctOf = p => otherCostPct(p);

  /* Zincirlerin yerleşim mantığını karşılaştırır.
     Aynı değişken seti, aynı yöntem; pozitif sınıf olarak sırayla
     Migros ve sert indirimciler alınır. Öğrenilen ağırlıklardaki fark,
     iki iş modelinin saha seçiminde neye baktığını gösterir. */
  function compareSiting(stores, iters = 300, onProgress) {
    const land = AN.grid().filter(c => c.land);
    const cellsOf = (pred) => {
      const hit = new Set();
      for (const s of stores.filter(pred)) {
        let best = null, bd = Infinity;
        for (const c of land) {
          const d = A.haversine([s.lat, s.lon], [c.lat, c.lon]);
          if (d < bd) { bd = d; best = c; }
        }
        if (best && bd < 1.2) hit.add(best);
      }
      return { store: [...hit], bg: land.filter(c => !hit.has(c)) };
    };

    const sets = {
      migros:   cellsOf(s => s.chain === 'migros'),
      discount: cellsOf(s => ['bim', 'a101', 'sok'].includes(s.chain))
    };

    const fit = (cl) => {
      let best = null;
      for (let i = 0; i < iters; i++) {
        const w = { pop: Math.random() };
        for (const [k] of VARS) if (k !== 'pop') w[k] = Math.random() * 2 - 1;
        const auc = aucOf(cl.store.map(c => vScore(c, w)), cl.bg.map(c => vScore(c, w)));
        if (!best || auc > best.auc) best = { w, auc };
      }
      let t = 0;
      for (const [k] of VARS) t += Math.abs(best.w[k] || 0);
      const pct = {};
      for (const [k, label] of VARS) pct[k] = { label, v: (best.w[k] || 0) / (t || 1) * 100 };
      return { auc: best.auc, pct, n: cl.store.length };
    };

    const out = { migros: fit(sets.migros), discount: fit(sets.discount) };
    out.diff = VARS.map(([k, label]) => ({
      k, label,
      migros: out.migros.pct[k].v,
      discount: out.discount.pct[k].v,
      gap: out.migros.pct[k].v - out.discount.pct[k].v
    })).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
    return out;
  }

  /* Birden çok adayı değerlendirip NPV'ye göre sıralar */
  /* Sahanın KENDİ en kârlı büyüklüğünde değerlendirilmesi.

     Sabit 800 m² ile çalışmak modeli köreltiyordu: talebi tavanı aşan her
     saha aynı cironun (alan × m² verimi) üstünü çöpe atıyor, maliyetler de
     alana bağlı olduğu için sabit kalıyordu. Sonuç: iyi sahaların hepsi
     aynı kârı gösteriyordu. Talep fazlaysa doğru cevap kârı kesmek değil,
     mağazayı büyütmektir.

     Önce kaba tarama, sonra en iyinin çevresinde ince tarama. */
  const SIZE_COARSE = [450, 800, 1200, 1700, 2300];
  function appraiseBest(stores, site, p, beta = 2.0, wide = 0) {
    let best = null;
    for (const a of SIZE_COARSE) {
      const r = appraise(stores, site, { ...p, area: a }, beta, wide);
      if (!best || r.npv > best.npv) { best = r; best.area = a; }
    }
    const a0 = best.area;
    for (const a of [a0 - 200, a0 + 200]) {
      if (a < 250 || a > 2500) continue;
      const r = appraise(stores, site, { ...p, area: a }, beta, wide);
      if (r.npv > best.npv) { best = r; best.area = a; }
    }
    return best;
  }

  /* Şehirdeki en iyi mevcut Migros'un çektiği müşteri (ölçek uygulanmış) */
  let OBSMAX = null, OBSMAX_KEY = '';
  function maxObservedCapture(stores, h, scale) {
    const key = stores.length + '|' + h.beta + '|' + h.wideShare;
    if (OBSMAX != null && OBSMAX_KEY === key) return OBSMAX;
    let mx = 0;
    for (const s of stores) {
      if (s.chain !== 'migros' || s.virtual) continue;
      const v = (h.capture.get(s.id) || 0) * scale;
      if (v > mx) mx = v;
    }
    OBSMAX = mx; OBSMAX_KEY = key;
    return mx;
  }

  function appraiseAll(stores, sites, p, beta = 2.0, onProgress, wide = 0, bestSize = false) {
    return new Promise(resolve => {
      const out = [];
      let i = 0;
      const step = () => {
        if (i >= sites.length) {
          out.sort((a, b) => b.npv - a.npv);
          return resolve(out);
        }
        out.push(bestSize ? appraiseBest(stores, sites[i], p, beta, wide)
                          : appraise(stores, sites[i], p, beta, wide));
        i++;
        onProgress && onProgress(i / sites.length);
        setTimeout(step, 0);
      };
      step();
    });
  }

  /* Bu saha için en kârlı mağaza boyutu.
     Alan büyüdükçe çekicilik (dolayısıyla talep) ve kapasite artar,
     ama kira, personel ve yatırım da artar. NPV'yi en büyük yapan
     alan taranarak bulunur. */
  function optimalArea(stores, site, p, beta = 2.0, wide = 0) {
    const sizes = [];
    for (let a = 300; a <= 2500; a += 100) sizes.push(a);
    let best = null;
    const curve = sizes.map(a => {
      const r = appraise(stores, site, { ...p, area: a }, beta, wide);
      const pt = { area: a, npv: r.npv, ebitda: r.ebitda, payback: r.payback,
                   capped: r.capped, revenue: r.revenue };
      if (!best || r.npv > best.npv) best = pt;
      return pt;
    });
    return { best, curve };
  }

  /* Duyarlılık: hangi varsayım sonucu en çok değiştiriyor?
     Her parametre ±%25 oynatılır, NPV'deki değişim ölçülür. */
  function finSensitivity(stores, site, p, beta = 2.0, wide = 0) {
    const base = appraise(stores, site, p, beta, wide).npv;
    const keys = [
      ['avgStoreRevenue', 'Ortalama mağaza cirosu'], ['margin', 'Brüt marj'],
      ['salesPerM2', 'm² başına satış'], ['rentBase', 'Kira'],
      ['staffCost', 'Personel maliyeti'], ['staff', 'Personel sayısı'],
      ['area', 'Mağaza alanı'], ['capexM2', 'Yatırım maliyeti'],
      ['opexM2', 'İşletme gideri']
    ];
    return keys.map(([k, label]) => {
      const lo = appraise(stores, site, { ...p, [k]: p[k] * 0.75 }, beta, wide).npv;
      const hi = appraise(stores, site, { ...p, [k]: p[k] * 1.25 }, beta, wide).npv;
      return { key: k, label, lo, hi, base, swing: Math.abs(hi - lo) };
    }).sort((a, b) => b.swing - a.swing);
  }

  /* ── Mevcut bir mağazanın kendi performansı ────────────────────
     Haritada bir mağazaya tıklandığında "buraya açarsak" değil, "burası
     ne kazanıyor" sorusunun cevabı gerekir. Yakalanan müşteri Huff'tan,
     ciro ise aday sahalarla AYNI çapadan gelir: modeldeki ortalama Migros
     mağazasının yakaladığı müşteri, Migros'un yayımladığı ortalama mağaza
     cirosuna eşitlenir.                                                */
  function storeReport(stores, s, p, beta = 2.0, wide = 0, targetPct = 15) {
    const k = sinkFor(stores, beta, wide, targetPct);
    const h = baseHuff(stores, beta, wide, k);
    const scale = peopleScale();
    const mig = stores.filter(x => x.chain === 'migros');

    let capSum = 0, capN = 0;
    for (const x of mig) {
      const b = h.capture.get(x.id) || 0;
      if (b > 0) { capSum += b; capN++; }
    }
    const avgCapture = capN ? (capSum / capN) * scale : 1;
    const revPerPerson = avgCapture > 0 ? p.avgStoreRevenue / avgCapture : 0;

    const own = (h.capture.get(s.id) || 0) * scale;
    const revenue = own * revPerPerson;

    // Migros mağazaları arasındaki sırası
    const sıra = mig.map(x => ({ id: x.id, v: h.capture.get(x.id) || 0 }))
                    .sort((a, b) => b.v - a.v);
    const rank = sıra.findIndex(x => x.id === s.id) + 1;

    // mağazanın bulunduğu hücrede zincir payları
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);
    let cell = null, cd = Infinity;
    for (const c of grid) {
      const d = A.haversine([c.lat, c.lon], [s.lat, s.lon]);
      if (d < cd) { cd = d; cell = c; }
    }

    // 1,5 km içindeki rakipler
    const near = stores
      .filter(x => x.id !== s.id && A.haversine([x.lat, x.lon], [s.lat, s.lon]) <= 1.5)
      .map(x => ({ store: x, km: A.haversine([x.lat, x.lon], [s.lat, s.lon]) }))
      .sort((a, b) => a.km - b.km);

    const ownMigros = near.filter(x => x.store.chain === 'migros');
    const rivals    = near.filter(x => x.store.chain !== 'migros');

    return {
      store: s, customers: own, revenue, rank, ofTotal: mig.length,
      avgCustomers: avgCapture, vsAvg: avgCapture > 0 ? own / avgCapture : 0,
      cell, localShare: cell ? cell.huff : 0,
      chainShares: cell ? cell.chainShares : [],
      near, ownMigros, rivals, revPerPerson
    };
  }

  const resetScale = () => { PEOPLE_SCALE = null; SINK = null; SINK_KEY = '';
    OBSMAX = null; OBSMAX_KEY = '';
    BEFORE = null; BEFORE_KEY = ''; clearNB(); };

  return { huff, attractiveness, coverage, FULL_RANGE, otherPctOf, sinkFor, VARS, compareSiting, clearNB, validate, calibrate, vScore, aucOf,
           sensitivity, scenario, fleet,
           appraise, appraiseAll, appraiseBest, storeReport, finSensitivity, optimalArea, peopleScale, resetScale };
})();
