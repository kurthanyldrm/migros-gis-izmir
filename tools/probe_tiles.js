/* OpenFreeMap vektör döşemelerinden POI sınıflarını sayar — hangi veri var? */
const { VectorTile } = require('@mapbox/vector-tile');
const { PbfReader } = require('pbf');   // pbf 5.x adlandirilmis disa aktarim

const TPL = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';
const Z = 14;

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => Math.floor(
  (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);

async function tile(z, x, y) {
  const r = await fetch(TPL.replace('{z}', z).replace('{x}', x).replace('{y}', y));
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) return null;
  return new VectorTile(new PbfReader(buf));
}

(async () => {
  // Konak / Alsancak çevresi birkaç döşeme
  const xs = [lon2x(27.12, Z), lon2x(27.15, Z)];
  const ys = [lat2y(38.43, Z), lat2y(38.44, Z)];
  const cls = new Map(), sub = new Map(), layers = new Set();

  for (const x of xs) for (const y of ys) {
    const t = await tile(Z, x, y);
    if (!t) { console.log('bos', x, y); continue; }
    Object.keys(t.layers).forEach(l => layers.add(l));
    const L = t.layers.poi;
    if (!L) continue;
    for (let i = 0; i < L.length; i++) {
      const p = L.feature(i).properties;
      cls.set(p.class, (cls.get(p.class) || 0) + 1);
      sub.set(p.subclass, (sub.get(p.subclass) || 0) + 1);
    }
  }
  const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28);
  console.log('katmanlar:', [...layers].join(', '));
  console.log('\nclass:', JSON.stringify(top(cls)));
  console.log('\nsubclass:', JSON.stringify(top(sub)));
})();
