/* ═══ API katmanı — Overpass · OSRM · Open-Meteo · Nominatim ═══ */
window.API = (function () {
  const C = window.CFG;

  /* ── geometri yardımcıları ── */
  const R = 6371;
  const rad = d => d * Math.PI / 180;

  function haversine(a, b) {                       // [lat,lon] → km
    const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
    const s = Math.sin(dLat / 2) ** 2 +
              Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
    const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) -
              Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  /* ── 1 · MAĞAZA VERİSİ ───────────────────────────────────────
     Önce Overpass aynaları (canlı OSM), olmazsa Nominatim,
     o da olmazsa gömülü yedek veri seti.                        */

  const RX = {
    migros:    /migros|macrocenter|maccenter/i,
    bim:       /^b[iİı]m\b|^bim/i,
    a101:      /a\s?101/i,
    sok:       /^[şs]ok\b/i,
    carrefour: /carrefour/i
  };

  function classify(name) {
    if (!name) return null;
    const n = name.trim();
    for (const k of ['migros', 'carrefour', 'a101', 'bim', 'sok'])
      if (RX[k].test(n)) return k;
    return null;
  }

  function overpassQuery() {
    const b = C.WIDE, bb = `${b.s},${b.w},${b.n},${b.e}`;
    return `[out:json][timeout:60];
(
 nwr["name"~"[Mm]igros|MIGROS|Macrocenter",i](${bb});
 nwr["shop"]["name"~"B[İIi]M|A101|A 101|[ŞS]OK|[Şş]ok|Carrefour",i](${bb});
);
out center tags;`;
  }

  function parseOverpass(j) {
    const out = [];
    for (const e of (j.elements || [])) {
      const t = e.tags || {};
      const chain = classify(t.name || t.brand);
      if (!chain) continue;
      const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (lat == null || lon == null) continue;
      out.push({
        id: e.type + '/' + e.id, name: t.name || C.CHAINS[chain].label,
        chain, lat, lon, district: t['addr:district'] || t['addr:city'] || '',
        street: t['addr:street'] || '', kind: t.shop || ''
      });
    }
    return out;
  }

  // Tüm aynalara aynı anda sorar, ilk geçerli yanıtı alır.
  function fromOverpass(onTry, timeoutMs = 25000) {
    const q = overpassQuery();
    const ctrls = [];
    const attempts = C.OVERPASS.map(url => {
      const ctrl = new AbortController();
      ctrls.push(ctrl);
      const to = setTimeout(() => ctrl.abort(), timeoutMs);
      onTry && onTry(url);
      return fetch(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(q),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: ctrl.signal
      })
        .then(r => { clearTimeout(to); if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(j => {
          const out = parseOverpass(j);
          if (out.filter(s => s.chain === 'migros').length < 20) throw new Error('yetersiz');
          return { stores: out, source: 'Overpass API · canlı OSM', host: new URL(url).host };
        });
    });

    const any = Promise.any
      ? Promise.any(attempts)
      : new Promise((res, rej) => {
          let left = attempts.length;
          attempts.forEach(p => p.then(res, () => { if (!--left) rej(); }));
        });

    return any
      .then(r => { ctrls.forEach(c => { try { c.abort(); } catch (_) {} }); return r; })
      .catch(() => null);
  }

  async function fromNominatim() {
    const b = C.WIDE, out = [], seen = new Set();
    const vb = `${b.w},${b.n},${b.e},${b.s}`;
    for (const q of ['Migros İzmir', 'BİM İzmir', 'A101 İzmir']) {
      try {
        const u = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}` +
                  `&format=jsonv2&limit=50&bounded=1&viewbox=${vb}`;
        const r = await fetch(u);
        if (!r.ok) continue;
        for (const x of await r.json()) {
          const chain = classify(x.name);
          const key = x.osm_type + '/' + x.osm_id;
          if (!chain || seen.has(key)) continue;
          seen.add(key);
          out.push({ id: key, name: x.name, chain,
                     lat: +x.lat, lon: +x.lon, district: '', kind: x.type });
        }
        await new Promise(r2 => setTimeout(r2, 1100));
      } catch (_) {}
    }
    return out.length > 30 ? { stores: out, source: 'Nominatim · canlı OSM', host: 'nominatim.openstreetmap.org' } : null;
  }

  function fromSeed() {
    return {
      stores: (window.SEED_STORES || []).map(s => ({ ...s })),
      source: 'Yerel yedek · OSM/ODbL', host: 'offline'
    };
  }

  // Canlı kaynaklar: önce paralel Overpass aynaları, olmazsa Nominatim.
  async function loadLive(onTry) {
    const live = await fromOverpass(onTry);
    if (live) return { ...live, live: true };
    onTry && onTry('https://nominatim.openstreetmap.org');
    const nom = await fromNominatim();
    return nom ? { ...nom, live: true } : null;
  }

  /* ── 2 · OSRM ROTALAMA ─────────────────────────────────────── */

  const routeCache = new Map();
  let inflight = 0;
  const MAXP = 3;
  const queue = [];

  function pump() {
    while (inflight < MAXP && queue.length) {
      const job = queue.shift();
      inflight++;
      job().finally(() => { inflight--; pump(); });
    }
  }
  const schedule = fn => new Promise((res, rej) => {
    queue.push(() => fn().then(res, rej));
    pump();
  });

  function straightLine(a, b) {
    const km = haversine(a, b) * 1.32;              // yol dolambaç katsayısı
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return { coords: pts, km, min: km / 26 * 60, fallback: true };
  }

  async function route(a, b) {
    const key = [a, b].map(p => p.map(v => v.toFixed(4)).join(',')).join('|');
    if (routeCache.has(key)) return routeCache.get(key);

    const p = schedule(async () => {
      try {
        const u = `${C.OSRM}${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`;
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 11000);
        const r = await fetch(u, { signal: ctrl.signal });
        clearTimeout(to);
        if (!r.ok) throw 0;
        const j = await r.json();
        if (j.code !== 'Ok' || !j.routes?.length) throw 0;
        const rt = j.routes[0];
        return {
          coords: rt.geometry.coordinates.map(c => [c[1], c[0]]),
          km: rt.distance / 1000,
          min: rt.duration / 60,
          fallback: false
        };
      } catch (_) {
        return straightLine(a, b);
      }
    });
    routeCache.set(key, p);
    return p;
  }

  /* Birden çok hedef için tek seferde süre matrisi (OSRM table) */
  async function table(from, tos) {
    const pts = [from, ...tos].map(p => `${p[1]},${p[0]}`).join(';');
    try {
      const u = `https://router.project-osrm.org/table/v1/driving/${pts}` +
                `?sources=0&annotations=duration,distance`;
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(u, { signal: ctrl.signal });
      clearTimeout(to);
      if (!r.ok) throw 0;
      const j = await r.json();
      if (j.code !== 'Ok') throw 0;
      return {
        min: j.durations[0].slice(1).map(s => s == null ? Infinity : s / 60),
        km:  (j.distances ? j.distances[0].slice(1).map(s => s == null ? Infinity : s / 1000) : null),
        fallback: false
      };
    } catch (_) {
      return {
        min: tos.map(t => haversine(from, t) * 1.32 / 26 * 60),
        km:  tos.map(t => haversine(from, t) * 1.32),
        fallback: true
      };
    }
  }

  /* ── 2b · İZOKRON (Valhalla) ───────────────────────────────
     Gerçek yol ağı üzerinde n dakikalık sürüş erişim poligonu. */
  const isoCache = new Map();
  async function isochrone(lat, lon, minutes = [5, 10, 15], costing = 'auto') {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)},${costing},${minutes.join('-')}`;
    if (isoCache.has(key)) return isoCache.get(key);
    const p = (async () => {
      const body = {
        locations: [{ lat, lon }], costing,
        contours: minutes.map(t => ({ time: t })),
        polygons: true, denoise: 0.4, generalize: 60
      };
      const url = 'https://valhalla1.openstreetmap.de/isochrone?json=' +
                  encodeURIComponent(JSON.stringify(body));
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 22000);
      const r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(to);
      if (!r.ok) throw new Error('valhalla ' + r.status);
      const j = await r.json();
      if (!j.features?.length) throw new Error('bos izokron');
      return j;                      // en büyük konturdan küçüğe sıralı gelir
    })();
    isoCache.set(key, p);
    p.catch(() => isoCache.delete(key));
    return p;
  }

  /* ── 3 · HAVA DURUMU ───────────────────────────────────────── */
  async function weather() {
    const u = `${C.METEO}?latitude=38.4237&longitude=27.1428` +
              `&current=temperature_2m,precipitation,wind_speed_10m,weather_code&timezone=Europe%2FIstanbul`;
    const r = await fetch(u);
    if (!r.ok) throw new Error('meteo');
    const j = await r.json();
    const c = j.current;
    return {
      t: Math.round(c.temperature_2m),
      rain: c.precipitation,
      wind: c.wind_speed_10m,
      code: c.weather_code,
      // yağış ve rüzgâr teslimat süresini uzatır
      penalty: 1 + Math.min(c.precipitation, 6) * 0.055 + Math.max(0, c.wind_speed_10m - 22) * 0.004
    };
  }

  const WX = {
    0: 'açık', 1: 'az bulutlu', 2: 'parçalı bulutlu', 3: 'kapalı',
    45: 'sisli', 48: 'kırağılı sis',
    51: 'çisenti', 53: 'çisenti', 55: 'yoğun çisenti',
    61: 'hafif yağmur', 63: 'yağmur', 65: 'kuvvetli yağmur',
    71: 'kar', 73: 'kar', 75: 'yoğun kar',
    80: 'sağanak', 81: 'sağanak', 82: 'kuvvetli sağanak',
    95: 'gök gürültülü', 96: 'dolulu fırtına', 99: 'şiddetli fırtına'
  };

  /* ── 4 · TERS JEOKODLAMA (sipariş adresi) ──────────────────── */
  const geoCache = new Map();
  async function reverse(lat, lon) {
    const k = lat.toFixed(4) + ',' + lon.toFixed(4);
    if (geoCache.has(k)) return geoCache.get(k);
    const p = (async () => {
      try {
        const u = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}` +
                  `&format=jsonv2&zoom=17&accept-language=tr`;
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 8000);
        const r = await fetch(u, { signal: ctrl.signal });
        clearTimeout(to);
        const j = await r.json();
        const a = j.address || {};
        const road = a.road || a.pedestrian || a.neighbourhood || '';
        const q = a.suburb || a.quarter || a.village || a.town || '';
        const d = a.city_district || a.county || a.city || '';
        return [road, q, d].filter(Boolean).slice(0, 2).join(', ') || 'İzmir';
      } catch (_) { return 'İzmir'; }
    })();
    geoCache.set(k, p);
    return p;
  }

  return { haversine, bearing, loadLive, fromSeed, route, table, isochrone,
           weather, reverse, WX, classify };
})();
