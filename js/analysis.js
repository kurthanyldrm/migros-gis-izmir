/* ═══ MEKÂNSAL ANALİZ — ızgara, nüfus yüzeyi, ağırlıklı çakıştırma ═══ */
window.ANALYSIS = (function () {
  const C = window.CFG, { haversine } = window.API;

  let GRID = null;   // hücre dizisi, bir kez kurulur
  let PLACE_LIST = null;

  /* Tüm POI'ler tek listede — yerleşim maskesi ve yoğunluk için */
  function allPoi() {
    const P = window.POI || {};
    const out = [];
    for (const k in P) for (const p of P[k]) out.push(p);
    return out;
  }

  /* ── 1 km'lik analiz ızgarası ──────────────────────────────── */
  function buildGrid() {
    const b = C.CORE;
    const latStep = C.GRID_KM / 111.32;
    const midLat = (b.s + b.n) / 2;
    const lonStep = C.GRID_KM / (111.32 * Math.cos(midLat * Math.PI / 180));
    const cells = [];
    for (let lat = b.s; lat < b.n; lat += latStep)
      for (let lon = b.w; lon < b.e; lon += lonStep)
        cells.push({
          lat: lat + latStep / 2, lon: lon + lonStep / 2,
          bounds: [[lat, lon], [lat + latStep, lon + lonStep]]
        });
    return cells;
  }

  /* ── nüfus yüzeyi ──────────────────────────────────────────
     Birincil kaynak: İzmir Büyükşehir açık verisi — 1.212 mahallenin
     GERÇEK nüfusu, muhtarlık koordinatlarına bağlı (kapsama %94,1).
     Her mahallenin nüfusu kendi noktası etrafında dar bir Gauss
     çekirdeğiyle (σ = 600 m) yayılır; bu yalnızca mahalle sınırı
     olmadığı için yapılan yumuşatmadır, nüfusun kendisi ölçülmüştür.
     Mahalle verisi yoksa ilçe merkezli eski yönteme düşülür.        */
  const SIG = 0.6, SIG2 = 2 * SIG * SIG;
  function populationAt(lat, lon) {
    if (MAH && MAH.length) {
      let v = 0;
      for (const m of MAH) {
        if (Math.abs(m.lat - lat) > 0.022 || Math.abs(m.lon - lon) > 0.028) continue;
        const km = haversine([lat, lon], [m.lat, m.lon]);
        if (km > 2.2) continue;
        v += m.p * Math.exp(-(km * km) / SIG2);
      }
      return v;
    }
    let v = 0;
    for (const d of C.DISTRICTS) {
      const km = haversine([lat, lon], [d.lat, d.lon]);
      const s = d.r * 0.62;
      v += d.p * Math.exp(-(km * km) / (2 * s * s));
    }
    return v;
  }

  /* ── ızgarayı mağaza verisiyle besle ──────────────────────── */
  let POIS = [], ALC = [], HOS = [], MAH = null, PAZAR = [], TRANSIT = [], PARK = [], FASHION = [];
  let SEGE_BY = {};
  function nearestDistrictName(lat, lon) {
    let best = null, bd = Infinity;
    for (const d of C.DISTRICTS) {
      const km = haversine([lat, lon], [d.lat, d.lon]);
      if (km < bd) { bd = km; best = d.n; }
    }
    return best;
  }
  function compute(stores) {
    if (!GRID) GRID = buildGrid();
    if (!PLACE_LIST) PLACE_LIST = (window.PLACES || []).slice();
    if (!MAH) {
      MAH = window.IZ_MAHALLE || []; PAZAR = window.IZ_PAZAR || [];
      for (const s of (window.IZ_SEGE || [])) SEGE_BY[s.n] = s.score;
    }
    if (!POIS.length) {
      POIS = allPoi();
      TRANSIT = (window.POI || {}).transit || [];
      PARK = (window.POI || {}).parking || [];
      /* Karşılaştırmalı alışveriş: giyim, ayakkabı, AVM, çok katlı mağaza.
         Bu zincirler (Zara, LCW, Boyner…) yer seçerken şehrin en kolay
         ulaşılan noktalarını arar; konumları merkezîliğin vekilidir. */
      FASHION = (window.POI || {}).fashion || [];
    }
    if (!ALC.length) { ALC = (window.POI || {}).alcohol || []; HOS = (window.POI || {}).hosp || []; }
    const mig  = stores.filter(s => s.chain === 'migros');
    const comp = stores.filter(s => s.chain !== 'migros');

    for (const c of GRID) {
      const p = [c.lat, c.lon];

      c.pop = populationAt(c.lat, c.lon);

      // rekabet baskısı — 2 km içindeki rakipler mesafeyle sönümlenir
      let cp = 0, near = 0;
      for (const s of comp) {
        const d = haversine(p, [s.lat, s.lon]);
        if (d < 2.0) { cp += 1 / (0.35 + d); near++; }
      }
      c.comp = cp; c.compN = near;

      // erişilebilirlik vekili — 1.5 km içindeki toplam perakende yoğunluğu
      // (ticari sokak varlığı = araç/yaya erişimi göstergesi)
      // accC: yalnızca rakiplerden hesaplanan sürüm. Model doğrulamada kullanılır;
      // Migros'un kendisi terime girmediği için mağaza hücreleri kendi skorunu şişirmez.
      let acc = 0, accC = 0;
      for (const s of stores) {
        const d = haversine(p, [s.lat, s.lon]);
        if (d < 1.5) {
          const w = 1 / (0.45 + d);
          acc += w;
          if (s.chain !== 'migros') accC += w;
        }
      }
      c.acc = acc; c.accC = accC;

      // en yakın Migros — yamyamlaşma ve kapsama için
      let dmin = Infinity, who = null;
      for (const s of mig) {
        const d = haversine(p, [s.lat, s.lon]);
        if (d < dmin) { dmin = d; who = s; }
      }
      c.dMig = dmin; c.nearest = who;

      /* Yerleşim maskesi. Önceki sürüm yalnızca 414 market noktasına
         bakıyordu ve deniz ile boş kırsal hücreler eleyemiyordu.
         Artık OSM'den çözülmüş ~11.000 POI (durak, okul, eczane, otopark,
         kafe…) kullanılıyor: bir hücrede 900 m içinde en az 3 POI yoksa
         orası yerleşim sayılmaz. */
      let poiNear = 0;
      for (const q of POIS) {
        if (Math.abs(q[0] - c.lat) > 0.012 || Math.abs(q[1] - c.lon) > 0.016) continue;
        if (haversine(p, q) < 0.9) { poiNear++; if (poiNear >= 3) break; }
      }
      c.poiN = poiNear;
      c.land = POIS.length ? poiNear >= 3
             : stores.some(s => haversine(p, [s.lat, s.lon]) < 1.25);

      /* Geniş sepet talep endeksi.
         Mahallelerin inanç ya da siyasi eğilimi hakkında çıkarım YAPILMAZ.
         Ölçülen şey doğrudan gözlemlenebilir olandır: alkol servisi yapan
         ya da alkol satan işletme yoğunluğu. Migros'un alkol ruhsatı ve
         geniş ürün yelpazesi, indirimcilerin olmadığı bu talebe hitap eder;
         talebin zayıf olduğu yerde yapısal avantaj da zayıflar.
         Alkol kayıtları seyrek (120 nokta) olduğundan, daha yoğun olan
         yeme-içme/konaklama katmanı (1.849 nokta) destekleyici sinyal
         olarak düşük ağırlıkla eklenir. */
      let alc = 0, hos = 0;
      for (const q of ALC) {
        const d = haversine(p, q);
        if (d < 2.5) alc += Math.exp(-(d * d) / (2 * 1.1 * 1.1));
      }
      for (const q of HOS) {
        if (Math.abs(q[0] - c.lat) > 0.016 || Math.abs(q[1] - c.lon) > 0.021) continue;
        const d = haversine(p, q);
        if (d < 1.6) hos += Math.exp(-(d * d) / (2 * 0.8 * 0.8));
      }
      c.alc = alc; c.hos = hos;

      /* Semt pazarı yakınlığı — haftada bir iki gün kurulan pazar
         meyve-sebzeyi marketten alır. Taze ürün kategorisi cironun
         önemli bir kısmı olduğundan yakınlık ciroyu aşağı çeker. */
      let pz = 0;
      for (const q of PAZAR) {
        if (Math.abs(q.lat - c.lat) > 0.012 || Math.abs(q.lon - c.lon) > 0.016) continue;
        const d = haversine(p, [q.lat, q.lon]);
        if (d < 1.2) pz = Math.max(pz, Math.exp(-(d * d) / (2 * 0.5 * 0.5)));
      }
      c.pazar = pz;

      /* ── Yeni değişkenler: hepsi ölçülmüş veriden ──
         Erişilebilirlik artık perakende yoğunluğu vekili değil, GERÇEK
         toplu taşıma durağı ve otopark yoğunluğu. Bu, eski modeldeki
         "rekabet" ile "erişilebilirlik" arasındaki örtüşmeyi de bitirir. */
      let tr = 0, pk = 0;
      for (const q of TRANSIT) {
        if (Math.abs(q[0] - c.lat) > 0.010 || Math.abs(q[1] - c.lon) > 0.013) continue;
        const d = haversine(p, q);
        if (d < 0.9) tr += 1;
      }
      for (const q of PARK) {
        if (Math.abs(q[0] - c.lat) > 0.012 || Math.abs(q[1] - c.lon) > 0.016) continue;
        const d = haversine(p, q);
        if (d < 1.1) pk += 1;
      }
      /* Karşılaştırmalı alışveriş yoğunluğu — merkezîlik vekili.
         1,3 km, giyim mağazası kümelerinin yürüme yarıçapı. */
      let fsh = 0;
      for (const q of FASHION) {
        if (Math.abs(q[0] - c.lat) > 0.014 || Math.abs(q[1] - c.lon) > 0.019) continue;
        if (haversine(p, q) < 1.3) fsh += 1;
      }
      c.transit = tr; c.park = pk; c.fashion = fsh;

      /* Hane yoğunluğu ve harcama gücü — İZSU konut aboneliği verisinden.
         Abone adedi = hane sayısı; hane başına tüketim refah vekilidir
         (büyük konut, bahçe, havuz daha çok su demektir).
         Dağılım çok çarpık olduğundan logaritmik alınır. */
      let hane = 0, afl = 0, aw = 0;
      for (const m of MAH) {
        if (Math.abs(m.lat - c.lat) > 0.022 || Math.abs(m.lon - c.lon) > 0.028) continue;
        const d = haversine(p, [m.lat, m.lon]);
        if (d > 2.2) continue;
        const k = Math.exp(-(d * d) / SIG2);
        if (m.h) hane += m.h * k;
        if (m.w) { afl += Math.log1p(m.w) * k; aw += k; }
      }
      c.hane = hane;
      c.afflu = aw ? afl / aw : 0;

      /* SEGE-2022 ilçe sosyo-ekonomik gelişmişlik endeksi (resmî).
         İlçe düzeyinde harcama gücü; mahalle düzeyindeki su tüketimi
         ile birlikte "yerel harcama gücü" bileşenini oluşturur. */
      c.sege = SEGE_BY[nearestDistrictName(c.lat, c.lon)] ?? 0;

      // en yakın mahalle — önce resmî mahalle listesi
      if (MAH && MAH.length) {
        let bm = null, bd = Infinity;
        for (const m of MAH) {
          if (Math.abs(m.lat - c.lat) > 0.03 || Math.abs(m.lon - c.lon) > 0.04) continue;
          const d = haversine(p, [m.lat, m.lon]);
          if (d < bd) { bd = d; bm = m; }
        }
        if (bm && bd < 2.5) { c.place = { n: bm.n, lat: bm.lat, lon: bm.lon }; c.mah = bm; c.placeKm = bd; }
      }
      if (!c.place && PLACE_LIST && PLACE_LIST.length) {
        let bp = null, bd = Infinity;
        for (const pl of PLACE_LIST) {
          if (Math.abs(pl.lat - c.lat) > 0.045 || Math.abs(pl.lon - c.lon) > 0.06) continue;
          const d = haversine(p, [pl.lat, pl.lon]);
          if (d < bd) { bd = d; bp = pl; }
        }
        c.place = bd < 3.0 ? bp : c.place || null;
        if (bd < 3.0) c.placeKm = bd;
      }
    }

    // 0–1 normalizasyon (yüzde 98'lik dilimle uç değer kırpması)
    const q = (arr, t) => { const a = [...arr].sort((x, y) => x - y); return a[Math.floor(a.length * t)] || 1; };
    const land = GRID.filter(c => c.land);
    const mPop = q(land.map(c => c.pop), .98) || 1;
    const mCmp = q(land.map(c => c.comp), .98) || 1;
    const mAcc = q(land.map(c => c.acc), .98) || 1;
    const mAccC = q(land.map(c => c.accC), .98) || 1;
    const mFsh  = q(land.map(c => c.fashion || 0), .98) || 1;
    const mAlc = q(land.map(c => c.alc), .95) || 1;
    const mHos = q(land.map(c => c.hos), .95) || 1;
    const mTr = q(land.map(c => c.transit), .95) || 1;
    const mPk = q(land.map(c => c.park), .95) || 1;
    const mHane = q(land.map(c => c.hane), .98) || 1;
    const aflV = land.map(c => c.afflu).filter(v => v > 0);
    const aLo = aflV.length ? q(aflV, .05) : 0, aHi = aflV.length ? q(aflV, .95) : 1;
    const sgV = land.map(c => c.sege);
    const sLo = Math.min(...sgV), sHi = Math.max(...sgV);

    for (const c of GRID) {
      c.nPop = Math.min(1, c.pop / mPop);
      c.nComp = Math.min(1, c.comp / mCmp);
      c.nAcc = Math.min(1, c.acc / mAcc);
      c.nAccC = Math.min(1, c.accC / mAccC);
      // %70 alkol mekânı + %30 yeme-içme yoğunluğu
      c.nTransit = Math.min(1, c.transit / mTr);
      c.nPark    = Math.min(1, c.park / mPk);
      c.nFashion = Math.min(1, (c.fashion || 0) / mFsh);
      c.nHane    = Math.min(1, c.hane / mHane);
      c.nAfflu   = aHi > aLo ? Math.max(0, Math.min(1, (c.afflu - aLo) / (aHi - aLo))) : 0.5;
      c.nPazar   = c.pazar || 0;
      c.nSege    = sHi > sLo ? (c.sege - sLo) / (sHi - sLo) : 0.5;
      /* Yerel harcama gücü: ilçe SEGE'si (%50) + mahalle su tüketimi (%50).
         Biri resmî ilçe endeksi, diğeri mahalle düzeyinde ölçüm. */
      /* SEGE (ilçe) ile su tüketimi (mahalle) birbiriyle r = −0,11,
         yani aynı şeyi ölçmüyorlar. Ortalamalarını almak yerine ikisi
         de ayrı değişken olarak modele verilir, ağırlıklarını veri seçer. */
      c.nSpend   = c.nSege;
      // 1.2 km'den yakın mevcut Migros → yamyamlaşma riski
      c.nCan = Math.exp(-(c.dMig * c.dMig) / (2 * 1.2 * 1.2));
    }
    return GRID;
  }

  /* ── ağırlıklı çakıştırma skoru ───────────────────────────── */
  function score(w) {
    const t = (w.pop + w.comp + w.acc + w.can) || 1;
    const W = { p: w.pop / t, c: w.comp / t, a: w.acc / t, k: w.can / t };
    for (const c of GRID)
      c.score = W.p * c.nPop + W.c * (1 - c.nComp) + W.a * c.nAcc + W.k * (1 - c.nCan);
    return GRID;
  }

  /* ── aday sahalar: en yüksek skorlu, birbirinden ≥2.5 km ──── */
  function candidates(n = 8, minSep = 2.5) {
    const pool = GRID.filter(c => c.land && c.nPop > 0.08)
                     .sort((a, b) => b.score - a.score);
    const out = [];
    for (const c of pool) {
      if (out.length >= n) break;
      if (out.every(o => haversine([c.lat, c.lon], [o.lat, o.lon]) >= minSep)) out.push(c);
    }
    return out;
  }

  /* Bir koordinata en yakın ızgara hücresi — haritada tıklanan noktanın
     talep değişkenlerini okumak için. */
  function nearestCell(lat, lon) {
    let best = null, bd = Infinity;
    for (const c of GRID) {
      if (!c.land) continue;
      const d = haversine([c.lat, c.lon], [lat, lon]);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /* ── kapsama boşlukları ───────────────────────────────────── */
  function gaps(thresholdKm) {
    const g = GRID.filter(c => c.land && c.dMig > thresholdKm && c.nPop > 0.10);
    const pop = g.reduce((s, c) => s + c.pop, 0);
    return { cells: g, area: g.length * C.GRID_KM * C.GRID_KM, popIndex: pop };
  }

  /* ── En yakın mağaza alanları (Voronoi) ───────────────────── */
  function voronoi(mig) {
    const b = C.WIDE;
    const cells = GEOM.voronoi(mig, [b.w, b.s, b.e, b.n]);
    cells.forEach((f, i) => { f.properties = { ...(mig[i] || {}) }; });
    return { type: 'FeatureCollection', features: cells };
  }

  /* ── konum-tahsis: mağaza → dağıtım merkezi (kapasiteli açgözlü) ── */
  function allocate(mig, dcs) {
    const pairs = [];
    for (const s of mig)
      for (const d of dcs)
        pairs.push({ s, d, km: haversine([s.lat, s.lon], [d.lat, d.lon]) });
    pairs.sort((a, b) => a.km - b.km);

    const load = new Map(dcs.map(d => [d.n, 0]));
    const assigned = new Map();
    for (const p of pairs) {
      if (assigned.has(p.s.id)) continue;
      if (load.get(p.d.n) >= p.d.cap) continue;
      assigned.set(p.s.id, p);
      load.set(p.d.n, load.get(p.d.n) + 1);
    }
    // kapasite dolduysa kalanları en yakına zorla ata
    for (const s of mig) {
      if (assigned.has(s.id)) continue;
      let best = null;
      for (const d of dcs) {
        const km = haversine([s.lat, s.lon], [d.lat, d.lon]);
        if (!best || km < best.km) best = { s, d, km };
      }
      assigned.set(s.id, best);
      load.set(best.d.n, load.get(best.d.n) + 1);
    }
    const links = [...assigned.values()];
    return { links, load, totalKm: links.reduce((a, b) => a + b.km, 0) };
  }

  /* ── renk ölçekleri ──────────────────────────────────────
     Sıralı (magnitude): TEK renk tonu, koyudan açığa. Gökkuşağı değil.
     Iraksak (kutupluluk): iki ton + nötr gri orta nokta.             */

  function interp(stops, t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
        const f = (t1 - t0) ? (t - t0) / (t1 - t0) : 0;
        return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`;
      }
    }
    const last = stops[stops.length - 1][1];
    return `rgb(${last.join(',')})`;
  }

  // Uygunluk skoru — tek tonlu kehribar ölçeği (koyu altlıkta okunur)
  const SEQ = [
    [0.00, [34, 40, 49]], [0.22, [62, 47, 28]], [0.45, [94, 67, 24]],
    [0.68, [138, 90, 22]], [0.86, [186, 118, 24]], [1.00, [236, 154, 51]]
  ];
  const ramp = t => interp(SEQ, t);

  // Huff pazar payı — ıraksak: rakip güçlü (teal) ↔ nötr gri ↔ Migros güçlü (turuncu)
  const DIV = [
    [0.00, [42, 123, 145]], [0.25, [78, 148, 164]], [0.50, [85, 93, 104]],
    [0.75, [194, 122, 42]], [1.00, [243, 107, 33]]
  ];
  const rampDiv = t => interp(DIV, t);

  /* Hücreleri mahalleye göre toplar. Harita 1 km'lik kareler yerine
     semt semt okunur hale gelir. */
  function byPlace(minCells = 1) {
    const m = new Map();
    for (const c of GRID) {
      if (!c.land || !c.place) continue;
      const k = c.place.n + '|' + c.place.lat.toFixed(3);
      if (!m.has(k)) m.set(k, { place: c.place, cells: [], score: 0, pop: 0, dMig: 0, huff: 0 });
      m.get(k).cells.push(c);
    }
    const out = [];
    for (const g of m.values()) {
      if (g.cells.length < minCells) continue;
      const n = g.cells.length;
      g.score = g.cells.reduce((a, c) => a + (c.score || 0), 0) / n;
      g.huff  = g.cells.reduce((a, c) => a + (c.huff || 0), 0) / n;
      g.pop   = g.cells.reduce((a, c) => a + c.pop, 0);
      g.dMig  = g.cells.reduce((a, c) => a + c.dMig, 0) / n;
      g.lat   = g.cells.reduce((a, c) => a + c.lat, 0) / n;
      g.lon   = g.cells.reduce((a, c) => a + c.lon, 0) / n;
      g.area  = n;
      g.best  = g.cells.reduce((a, c) => (c.score || 0) > (a.score || 0) ? c : a, g.cells[0]);
      out.push(g);
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /* Geniş sepet payı ŞEHİR GENELİNDE SABİTTİR.

     Önceki sürümde alkol servisi yapan işletme yoğunluğundan mahalle
     bazında türetiliyordu. Bu vekil değişken test edildi ve bırakıldı:
       · hane alkol tüketimiyle ilişkisi doğrulanamadı — ilçe bazında
         tüketim verisi yayımlanmıyor;
       · ölçülen korelasyonlar vekilin aslında başka bir şeyi ölçtüğünü
         gösterdi: ticari yoğunlukla r = 0,56, refahla r = 0,09;
       · bar yoğunluğu dışarıda tüketimi ölçer, markette satılan alkol
         ise evde tüketim içindir — Alsancak'ın bar yoğunluğu oranın
         sakinlerini değil, şehrin tamamına hizmet ettiğini gösterir;
       · evde tüketimin doğru vekili tekel bayi yoğunluğu olurdu, ama
         OSM'de tüm İzmir için yalnızca 24 kayıt var.
     Doğrulanamayan bir değişkeni modelde tutmaktansa çıkarmak yeğlendi. */
  function wideAt(cell, base) { return base; }

  const places = () => PLACE_LIST || [];
  const grid = () => GRID;
  return { compute, score, candidates, nearestCell, gaps, voronoi, allocate, byPlace, places, wideAt, mahalle: () => MAH || [], pazar: () => PAZAR,
           ramp, rampDiv, grid, populationAt };
})();
