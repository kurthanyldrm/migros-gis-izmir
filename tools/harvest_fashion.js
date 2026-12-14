/* OpenFreeMap vektör döşemelerinden İzmir POI ve mahalle verisi.
   Overpass aynaları çalışmadığı için veri doğrudan döşemelerden çözülür.
   Kaynak: OpenStreetMap (ODbL), OpenMapTiles şeması. */
const { VectorTile } = require('@mapbox/vector-tile');
const { PbfReader } = require('pbf');
const fs = require('fs');

const TPL = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';
const Z = 14;
const BBOX = { s: 38.17, w: 26.82, n: 38.68, e: 27.52 };   // İzmir metropol + çevre

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => Math.floor(
  (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);

/* Döşeme içi koordinat → WGS84 */
function unproject(x, y, z, px, py, extent) {
  const n = 2 ** z;
  const lon = (x + px / extent) / n * 360 - 180;
  const k = Math.PI - 2 * Math.PI * (y + py / extent) / n;
  const lat = 180 / Math.PI * Math.atan(0.5 * (Math.exp(k) - Math.exp(-k)));
  return [+lat.toFixed(5), +lon.toFixed(5)];
}

/* İlgilendiğimiz POI grupları — OpenMapTiles subclass değerleri */
const GROUPS = {
  // EVDE tüketim için satış yapan noktalar — tekel bayi, şarapçı.
  // Migros'tan alkol alan müşteriyle aynı satın alma anı.
  offtrade: new Set(['alcohol', 'wine', 'beverages']),
  // DIŞARIDA tüketim — bar, meyhane, gece kulübü. Farklı bir talep.
  ontrade:  new Set(['bar', 'pub', 'nightclub', 'biergarten']),
  hosp:     new Set(['restaurant', 'cafe', 'fast_food', 'hotel', 'hostel', 'guest_house', 'resort']),
  parking:  new Set(['parking']),
  transit:  new Set(['bus_stop', 'bus_station', 'tram_stop', 'subway', 'station', 'halt', 'ferry_terminal']),
  market:   new Set(['marketplace']),
  edu:      new Set(['school', 'kindergarten', 'college', 'university', 'library']),
  health:   new Set(['pharmacy', 'doctors', 'clinic', 'hospital', 'dentist']),
  money:    new Set(['bank', 'atm']),
  retail:   new Set(['supermarket', 'convenience', 'greengrocer', 'butcher', 'bakery']),
  /* Karşılaştırmalı alışveriş (comparison goods): giyim, ayakkabı,
     mücevher, AVM, çok katlı mağaza. Bu zincirler şehrin en ulaşılabilir
     noktalarını seçer — perakende coğrafyasında merkezîliğin klasik
     vekili. Market rekabetiyle karışmasın diye ayrı tutulur. */
  fashion:  new Set(['clothes', 'shoes', 'jewelry', 'bag', 'department_store',
                     'mall', 'fashion', 'boutique', 'chemist', 'perfumery'])
};

async function getTile(z, x, y, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(TPL.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length) return null;
      return new VectorTile(new PbfReader(buf));
    } catch (e) {
      if (i === tries - 1) { console.error('  atlandi', x, y, e.message); return null; }
      await new Promise(r2 => setTimeout(r2, 1200 * (i + 1)));
    }
  }
}

(async () => {
  const x0 = lon2x(BBOX.w, Z), x1 = lon2x(BBOX.e, Z);
  const y0 = lat2y(BBOX.n, Z), y1 = lat2y(BBOX.s, Z);
  const total = (x1 - x0 + 1) * (y1 - y0 + 1);
  console.log(`z${Z} · ${x1 - x0 + 1} x ${y1 - y0 + 1} = ${total} döşeme`);

  const out = {};
  for (const g of Object.keys(GROUPS)) out[g] = [];
  const places = [];
  const seen = new Set();
  let done = 0, withPoi = 0;

  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const t = await getTile(Z, x, y);
      done++;
      if (done % 25 === 0) console.log(`  ${done}/${total} · POI ${Object.values(out).reduce((a, b) => a + b.length, 0)} · mahalle ${places.length}`);
      if (!t) continue;

      const P = t.layers.poi;
      if (P) {
        withPoi++;
        for (let i = 0; i < P.length; i++) {
          const f = P.feature(i), pr = f.properties;
          let grp = null;
          for (const [g, set] of Object.entries(GROUPS))
            if (set.has(pr.subclass) || set.has(pr.class)) { grp = g; break; }
          if (!grp) continue;
          const geo = f.loadGeometry()[0][0];
          const [lat, lon] = unproject(x, y, Z, geo.x, geo.y, f.extent);
          const key = grp + lat + lon;
          if (seen.has(key)) continue;
          seen.add(key);
          out[grp].push([lat, lon]);
        }
      }

      // mahalle / semt adları
      const PL = t.layers.place;
      if (PL) {
        for (let i = 0; i < PL.length; i++) {
          const f = PL.feature(i), pr = f.properties;
          if (!['suburb', 'quarter', 'neighbourhood', 'village', 'town'].includes(pr.class)) continue;
          const nm = pr['name:tr'] || pr.name;
          if (!nm) continue;
          const geo = f.loadGeometry()[0][0];
          const [lat, lon] = unproject(x, y, Z, geo.x, geo.y, f.extent);
          const key = 'p' + nm + lat.toFixed(3);
          if (seen.has(key)) continue;
          seen.add(key);
          places.push({ n: nm, lat, lon, k: pr.class, r: pr.rank || null });
        }
      }
    }
  }

  const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]));
  console.log('\nPOI:', counts, '\nmahalle/semt:', places.length, '| POI içeren döşeme:', withPoi);

  fs.writeFileSync('js/places-data3.js',
    '// OpenStreetMap (ODbL) · OpenFreeMap vektör döşemelerinden çözüldü, 2026-11-22 anlık görüntüsü.\n' +
    '// POI yoğunlukları ve mahalle/semt adları. Nüfus sayımı değildir.\n' +
    'window.POI = ' + JSON.stringify(out) + ';\n' +
    'window.PLACES = ' + JSON.stringify(places) + ';\n');
  console.log('js/places-data3.js yazıldı');
})();
