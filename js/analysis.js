/* ═══ MEKÂNSAL ANALİZ — ızgara, nüfus yüzeyi, ağırlıklı çakıştırma ═══ */
window.ANALYSIS = (function () {
  const C = window.CFG, { haversine } = window.API;

  let GRID = null;   // hücre dizisi, bir kez kurulur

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

  /* ── nüfus potansiyel yüzeyi (Gauss çekirdekli yoğunluk) ──── */
  function populationAt(lat, lon) {
    let v = 0;
    for (const d of C.DISTRICTS) {
      const km = haversine([lat, lon], [d.lat, d.lon]);
      const s = d.r * 0.62;
      v += d.p * Math.exp(-(km * km) / (2 * s * s));
    }
    return v;
  }

  /* ── ızgarayı mağaza verisiyle besle ──────────────────────── */
  function compute(stores) {
    if (!GRID) GRID = buildGrid();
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
      let acc = 0;
      for (const s of stores) {
        const d = haversine(p, [s.lat, s.lon]);
        if (d < 1.5) acc += 1 / (0.45 + d);
      }
      c.acc = acc;

      // en yakın Migros — yamyamlaşma ve kapsama için
      let dmin = Infinity, who = null;
      for (const s of mig) {
        const d = haversine(p, [s.lat, s.lon]);
        if (d < dmin) { dmin = d; who = s; }
      }
      c.dMig = dmin; c.nearest = who;

      // Kara/yerleşim maskesi vekili: 1.25 km içinde en az bir perakende noktası.
      // Marketler yalnızca karada ve yerleşim içinde bulunduğundan körfez ve
      // boş kırsal hücreler analiz dışında kalır.
      let anyPoi = false;
      for (const s of stores) {
        if (haversine(p, [s.lat, s.lon]) < 1.25) { anyPoi = true; break; }
      }
      c.land = anyPoi;
    }

    // 0–1 normalizasyon (yüzde 98'lik dilimle uç değer kırpması)
    const q = (arr, t) => { const a = [...arr].sort((x, y) => x - y); return a[Math.floor(a.length * t)] || 1; };
    const land = GRID.filter(c => c.land);
    const mPop = q(land.map(c => c.pop), .98) || 1;
    const mCmp = q(land.map(c => c.comp), .98) || 1;
    const mAcc = q(land.map(c => c.acc), .98) || 1;

    for (const c of GRID) {
      c.nPop = Math.min(1, c.pop / mPop);
      c.nComp = Math.min(1, c.comp / mCmp);
      c.nAcc = Math.min(1, c.acc / mAcc);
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

  /* ── kapsama boşlukları ───────────────────────────────────── */
  function gaps(thresholdKm) {
    const g = GRID.filter(c => c.land && c.dMig > thresholdKm && c.nPop > 0.10);
    const pop = g.reduce((s, c) => s + c.pop, 0);
    return { cells: g, area: g.length * C.GRID_KM * C.GRID_KM, popIndex: pop };
  }

  /* ── Voronoi etki alanları ────────────────────────────────── */
  function voronoi(mig) {
    const b = C.WIDE;
    const pts = turf.featureCollection(
      mig.map(s => turf.point([s.lon, s.lat], { name: s.name, id: s.id }))
    );
    const v = turf.voronoi(pts, { bbox: [b.w, b.s, b.e, b.n] });
    // turf, giriş noktalarıyla aynı sırada poligon döndürür
    (v.features || []).forEach((f, i) => { if (f) f.properties = { ...(mig[i] || {}) }; });
    return v;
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

  /* ── skor → renk (viridis benzeri, koyu arka plana uygun) ── */
  const RAMP = [
    [0.00, [27, 42, 82]], [0.25, [45, 111, 168]], [0.45, [53, 179, 160]],
    [0.65, [207, 217, 59]], [0.82, [255, 146, 72]], [1.00, [255, 45, 120]]
  ];
  function ramp(t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < RAMP.length; i++) {
      if (t <= RAMP[i][0]) {
        const [t0, c0] = RAMP[i - 1], [t1, c1] = RAMP[i];
        const f = (t - t0) / (t1 - t0);
        return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`;
      }
    }
    return 'rgb(255,45,120)';
  }

  const grid = () => GRID;
  return { compute, score, candidates, gaps, voronoi, allocate, ramp, grid, populationAt };
})();
