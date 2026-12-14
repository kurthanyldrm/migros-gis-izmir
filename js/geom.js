/* ────────────────────────────────────────────────────────────────
   Geometri — Turf.js yerine.
   Turf 6.5 "new Function" ile kod üretiyor; bu da içerik güvenlik
   politikasında 'unsafe-eval' açmayı zorunlu kılıyordu. Kullandığımız
   dört işlev burada, dışarıdan kod çalıştırmadan.
   ──────────────────────────────────────────────────────────────── */
window.GEOM = (() => {
  'use strict';
  const R = 6371008.8;                     // Dünya'nın ortalama yarıçapı, m
  const rad = d => d * Math.PI / 180;

  /* Küresel çokgen alanı (m²) — Chamberlain & Duquette, NASA JPL 2007,
     "Some Algorithms for Polygons on a Sphere", denklem 5. */
  function ringArea(ring) {
    if (ring.length < 3) return 0;
    let t = 0;
    for (let i = 0; i < ring.length; i++) {
      const p1 = ring[i],
            p2 = ring[(i + 1) % ring.length],
            p3 = ring[(i + 2) % ring.length];
      t += (rad(p3[0]) - rad(p1[0])) * Math.sin(rad(p2[1]));
    }
    return Math.abs(t * R * R / 2);
  }

  /* GeoJSON Feature / Geometry alanı (m²); delikler çıkarılır. */
  function area(f) {
    const g = f && f.geometry ? f.geometry : f;
    if (!g) return 0;
    if (g.type === 'Polygon')
      return g.coordinates.reduce((s, r, i) => s + (i ? -ringArea(r) : ringArea(r)), 0);
    if (g.type === 'MultiPolygon')
      return g.coordinates.reduce((s, p) =>
        s + p.reduce((q, r, i) => q + (i ? -ringArea(r) : ringArea(r)), 0), 0);
    if (g.type === 'FeatureCollection')
      return g.features.reduce((s, x) => s + area(x), 0);
    return 0;
  }

  /* Bir çokgeni yarı düzlemle kırpma — Sutherland & Hodgman, 1974.
     half(p) ≥ 0 olan taraf tutulur. */
  function clipHalf(poly, half) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = half(a), db = half(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    return out;
  }

  /* Voronoi — her nokta için, diğer her noktayla arasındaki orta dikmeyle
     sınır kutusunu kırparak. Tanım gereği doğru: bir hücre, o noktaya
     diğerlerinden daha yakın olan yerlerin kesişimidir.
     points: [{lon, lat, ...}], bbox: [batı, güney, doğu, kuzey] */
  function voronoi(points, bbox) {
    const [w, s, e, n] = bbox;
    const box = [[w, s], [e, s], [e, n], [w, n]];
    /* Enlem derecesi boylamdan ~1/cos(φ) kadar uzun; orta dikmeler
       bu ölçekle kurulur, yoksa hücreler doğu-batı yönünde kayar. */
    const kx = Math.cos(rad((s + n) / 2));
    return points.map((p, i) => {
      let cell = box;
      for (let j = 0; j < points.length && cell.length; j++) {
        if (j === i) continue;
        const q = points[j];
        const dx = (q.lon - p.lon) * kx, dy = q.lat - p.lat;
        if (!dx && !dy) continue;
        const mx = (p.lon + q.lon) / 2, my = (p.lat + q.lat) / 2;
        cell = clipHalf(cell, pt =>
          -(dx * ((pt[0] - mx) * kx) + dy * (pt[1] - my)));
      }
      if (cell.length < 3) return null;
      return {
        type: 'Feature',
        properties: { name: p.name, id: p.id },
        geometry: { type: 'Polygon', coordinates: [[...cell, cell[0]]] }
      };
    }).filter(Boolean);
  }

  return { area, voronoi, ringArea };
})();
