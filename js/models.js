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

  // Çekicilik (A_j) — OSM alan verisi güvenilir olmadığından tür vekili
  function attractiveness(s) {
    const n = (s.name || '').toLowerCase();
    if (/macrocenter|maccenter/.test(n)) return 1.60;
    if (s.kind === 'mall' || /avm|mall|park|forum|point/.test(n)) return 1.40;
    if (s.kind === 'convenience' || /jet|hemen|express/.test(n)) return 0.70;
    if (s.chain === 'carrefour') return 1.25;
    if (s.chain === 'bim' || s.chain === 'a101' || s.chain === 'sok') return 0.80;
    return 1.00;            // standart süpermarket
  }

  function huff(stores, beta = 2.0) {
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);
    const pool = stores.map(s => ({ s, a: attractiveness(s) }));
    const capture = new Map();          // store.id → yakalanan nüfus endeksi
    let migTotal = 0, allTotal = 0;

    for (const c of grid) {
      const p = [c.lat, c.lon];
      const util = [];
      let sum = 0;
      for (const o of pool) {
        const d = A.haversine(p, [o.s.lat, o.s.lon]);
        if (d > MAX_KM) continue;
        const u = o.a / Math.pow(Math.max(d, D_MIN), beta);
        util.push([o.s, u]);
        sum += u;
      }
      if (!sum) { c.huff = 0; continue; }

      let mig = 0;
      for (const [s, u] of util) {
        const pr = u / sum;
        if (s.chain === 'migros') {
          mig += pr;
          capture.set(s.id, (capture.get(s.id) || 0) + pr * c.pop);
        }
      }
      c.huff = mig;                      // 0–1, hücredeki Migros pazar payı
      migTotal += mig * c.pop;
      allTotal += c.pop;
    }

    const ranked = [...capture.entries()]
      .map(([id, v]) => ({ store: stores.find(s => s.id === id), capture: v }))
      .filter(x => x.store)
      .sort((a, b) => b.capture - a.capture);

    return {
      share: allTotal ? migTotal / allTotal : 0,   // ağırlıklı toplam pazar payı
      ranked, capture, beta, cells: grid.length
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
  function vScore(c, w) {
    const t = (Math.abs(w.pop) + Math.abs(w.comp) + Math.abs(w.acc)) || 1;
    return (w.pop * c.nPop + w.comp * (1 - c.nComp) + w.acc * c.nAccC) / t;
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
    const solo = {
      pop:  aucOf(cl.store.map(c => c.nPop),      cl.bg.map(c => c.nPop)),
      comp: aucOf(cl.store.map(c => 1 - c.nComp), cl.bg.map(c => 1 - c.nComp)),
      acc:  aucOf(cl.store.map(c => c.nAccC),     cl.bg.map(c => c.nAccC))
    };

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
          const w = {
            pop:  Math.random(),                       // nüfus daima pozitif
            comp: Math.random() * 2 - 1,               // işaret serbest
            acc:  Math.random() * 2 - 1
          };
          const auc = aucOf(sCache.map(c => vScore(c, w)), bCache.map(c => vScore(c, w)));
          if (!best || auc > best.auc) best = { w, auc };
        }
        onProgress && onProgress(i / iters);
        if (i < iters) setTimeout(step, 0);
        else {
          const t = Math.abs(best.w.pop) + Math.abs(best.w.comp) + Math.abs(best.w.acc);
          resolve({
            weights: best.w, auc: best.auc,
            pct: { pop:  best.w.pop / t * 100,
                   comp: best.w.comp / t * 100,
                   acc:  best.w.acc / t * 100 },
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

  function scenario(stores, virtuals, beta = 2.0) {
    const grid = AN.grid().filter(c => c.land && c.nPop > 0.02);

    const before = huff(stores, beta);
    const bCap = new Map(before.capture);
    const bCell = new Map(grid.map(c => [c, c.huff]));

    const withNew = [...stores, ...virtuals];
    const after = huff(withNew, beta);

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

  return { huff, attractiveness, validate, calibrate, vScore, aucOf,
           sensitivity, scenario, fleet };
})();
