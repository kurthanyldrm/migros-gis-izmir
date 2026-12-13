/* ═══ UYGULAMA — harita, katmanlar, olaylar ═══ */
(function () {
  const C = window.CFG, A = window.API, AN = window.ANALYSIS, S = window.SIM, U = window.UI;
  const $ = U.$;

  let map, STORES = [], SRC = {}, weather = null;
  const L_ = {};                       // katmanlar
  const canvas = L.canvas({ padding: .4 });

  /* ───────── harita kurulumu ───────── */
  function initMap() {
    map = L.map('map', {
      center: C.CENTER, zoom: 11, zoomControl: false,
      preferCanvas: true, worldCopyJump: false, minZoom: 8, maxZoom: 18
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/';
    L.tileLayer(ESRI + 'World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Altlık: Esri · HERE · Garmin · &copy; OpenStreetMap katkıcıları · ' +
                   'POI: OSM/Overpass (ODbL) · Rota: OSRM · Hava: Open-Meteo',
      maxZoom: 18, maxNativeZoom: 16
    }).addTo(map);

    ['grid', 'gaps', 'vor', 'alloc', 'heat', 'comp', 'migros', 'dc',
     'cands', 'routes', 'orders', 'couriers'].forEach(k => L_[k] = L.layerGroup());

    L.tileLayer(ESRI + 'World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, maxNativeZoom: 16, opacity: .9, pane: 'shadowPane'
    }).addTo(map);

    L_.grid.addTo(map); L_.gaps.addTo(map); L_.vor.addTo(map); L_.alloc.addTo(map);
    L_.heat.addTo(map); L_.comp.addTo(map); L_.migros.addTo(map); L_.dc.addTo(map);
    L_.cands.addTo(map); L_.routes.addTo(map); L_.orders.addTo(map); L_.couriers.addTo(map);

    map.on('mousemove', e =>
      $('#hud-coord').textContent =
        `${e.latlng.lat.toFixed(4)} N · ${e.latlng.lng.toFixed(4)} E`);
    map.on('zoomend', () => $('#hud-zoom').textContent = 'z' + map.getZoom());
    map.on('click', e => { S.addOrder(e.latlng); hideTip(); });
  }

  let tipTimer;
  function hideTip() {
    clearTimeout(tipTimer);
    $('#map-tip').classList.add('hide');
  }
  function showTip(txt, hot) {
    const t = $('#map-tip');
    t.textContent = txt;
    t.classList.toggle('hot', !!hot);
    t.classList.remove('hide');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => t.classList.add('hide'), 4200);
  }

  /* ───────── mağaza katmanları ───────── */
  function drawStores() {
    L_.migros.clearLayers(); L_.comp.clearLayers();
    const heatPts = [];

    for (const s of STORES) {
      const own = s.chain === 'migros';
      const col = C.CHAINS[s.chain]?.color || '#7D90A6';
      const m = L.circleMarker([s.lat, s.lon], {
        renderer: canvas,
        radius: own ? 5.4 : 3.1,
        color: own ? '#FFD9BC' : col,
        weight: own ? 1.3 : .8,
        fillColor: col,
        fillOpacity: own ? .92 : .5
      });
      m.bindPopup(
        `<div class="pp-t">${s.name}</div>
         <div class="pp-r"><span>zincir</span><b>${C.CHAINS[s.chain]?.label || '—'}</b></div>
         <div class="pp-r"><span>konum</span><b>${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</b></div>
         ${s.district ? `<div class="pp-r"><span>bölge</span><b>${s.district}</b></div>` : ''}
         <div class="pp-r"><span>kaynak</span><b>OSM ${s.id}</b></div>`);
      m.addTo(own ? L_.migros : L_.comp);
      if (!own) heatPts.push([s.lat, s.lon, .85]);
    }

    L_.heat.clearLayers();
    L_.heat.addLayer(L.heatLayer(heatPts, {
      radius: 26, blur: 20, maxZoom: 14, minOpacity: .25,
      gradient: { .2: '#1b2a52', .45: '#2d6fa8', .65: '#CFD93B', .85: '#FF9248', 1: '#FF2D78' }
    }));

    U.chains(STORES);
  }

  /* ───────── dağıtım merkezleri ───────── */
  function drawDCs() {
    L_.dc.clearLayers();
    for (const d of C.DCS) {
      L.marker([d.lat, d.lon], {
        icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8],
          html: '<div class="mk mk-dc" style="width:16px;height:16px"></div>' })
      }).bindPopup(
        `<div class="pp-t">${d.n}</div>
         <div class="pp-r"><span>tür</span><b>önerilen dağıtım merkezi</b></div>
         <div class="pp-r"><span>kapasite</span><b>${d.cap} mağaza</b></div>`
      ).addTo(L_.dc);
    }
    $('#n-dc').textContent = C.DCS.length;
  }

  function drawAlloc() {
    L_.alloc.clearLayers();
    const mig = STORES.filter(s => s.chain === 'migros');
    const { links, load, totalKm } = AN.allocate(mig, C.DCS);
    for (const l of links)
      L.polyline([[l.s.lat, l.s.lon], [l.d.lat, l.d.lon]], {
        renderer: canvas, color: '#00FFA3', weight: .8, opacity: .33
      }).addTo(L_.alloc);
    U.log(`konum-tahsis: ${links.length} mağaza → ${C.DCS.length} DM · ` +
          `toplam bağlantı <u>${Math.round(totalKm)} km</u> · ` +
          `ort. <u>${(totalKm / links.length).toFixed(1)} km</u>`, 'inf');
    [...load].forEach(([k, v]) => U.log(`&nbsp;&nbsp;${k}: <b>${v}</b> mağaza`, ''));
  }

  /* ───────── Voronoi ───────── */
  function drawVoronoi() {
    L_.vor.clearLayers();
    const mig = STORES.filter(s => s.chain === 'migros');
    let v;
    try { v = AN.voronoi(mig); } catch (e) { U.log('Voronoi hesaplanamadı', 'er'); return; }
    L.geoJSON(v, {
      renderer: canvas,
      style: () => ({ color: '#00E5FF', weight: .7, opacity: .4, fillOpacity: .035, fillColor: '#00E5FF' }),
      onEachFeature: (f, lyr) => {
        const km2 = (turf.area(f) / 1e6).toFixed(1);
        lyr.bindPopup(
          `<div class="pp-t">${f.properties.name || 'Migros'}</div>
           <div class="pp-r"><span>etki alanı</span><b>${km2} km²</b></div>
           <div class="pp-r"><span>yöntem</span><b>Voronoi / en yakın mağaza</b></div>`);
      }
    }).addTo(L_.vor);
    U.log(`etki alanı poligonları: <u>${mig.length}</u> Migros için Voronoi çözümlendi`, 'inf');
  }

  /* ───────── uygunluk analizi ───────── */
  let gridDrawn = false;
  function runSuitability() {
    const w = {
      pop:  +$('#w1').value, comp: +$('#w2').value,
      acc:  +$('#w3').value, can:  +$('#w4').value
    };
    AN.score(w);
    const cells = AN.grid();

    L_.grid.clearLayers();
    for (const c of cells) {
      if (!c.land || c.nPop < 0.04) continue;
      L.rectangle(c.bounds, {
        renderer: canvas, stroke: false,
        fillColor: AN.ramp(c.score),
        fillOpacity: .13 + c.score * .46
      }).addTo(L_.grid);
    }

    const top = AN.candidates(8, 2.5);
    L_.cands.clearLayers();
    top.forEach((c, i) => {
      L.marker([c.lat, c.lon], {
        icon: L.divIcon({ className: '', iconSize: [16, 14], iconAnchor: [8, 14],
          html: '<div class="pin-cand"></div>' }), zIndexOffset: 700
      }).bindPopup(
        `<div class="pp-t">Aday Saha #${i + 1}</div>
         <div class="pp-r"><span>uygunluk skoru</span><b>${(c.score * 100).toFixed(1)} / 100</b></div>
         <div class="pp-r"><span>nüfus potansiyeli</span><b>${(c.nPop * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>rekabet baskısı</span><b>${(c.nComp * 100).toFixed(0)} · ${c.compN} rakip ≤2km</b></div>
         <div class="pp-r"><span>erişilebilirlik</span><b>${(c.nAcc * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>en yakın Migros</span><b>${c.dMig.toFixed(2)} km</b></div>
         <div class="pp-r"><span>koordinat</span><b>${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}</b></div>`
      ).addTo(L_.cands);
      L.marker([c.lat, c.lon], {
        icon: L.divIcon({ className: '', iconSize: [20, 12], iconAnchor: [-6, 16],
          html: `<span class="lbl-rank">#${i + 1}</span>` }), interactive: false
      }).addTo(L_.cands);
    });

    $('#suit-out').hidden = false;
    $('#suit-list').innerHTML = top.map((c, i) =>
      `<li data-lat="${c.lat}" data-lon="${c.lon}">
         <span class="rk">${i + 1}</span>
         <span class="nm">${c.lat.toFixed(3)}, ${c.lon.toFixed(3)} · ${nearestDistrict(c)}</span>
         <span class="sc">${(c.score * 100).toFixed(1)}</span></li>`).join('');
    $('#suit-list').querySelectorAll('li').forEach(li =>
      li.onclick = () => map.flyTo([+li.dataset.lat, +li.dataset.lon], 14, { duration: .9 }));

    window.__CANDS = top;
    gridDrawn = true;
    U.log(`uygunluk analizi: <u>${cells.filter(c => c.land).length}</u> hücre · ` +
          `ağırlık ${w.pop}/${w.comp}/${w.acc}/${w.can} · en iyi skor ` +
          `<b>${(top[0]?.score * 100).toFixed(1)}</b>`, 'hi');
  }

  function nearestDistrict(c) {
    let best = null, bd = Infinity;
    for (const d of C.DISTRICTS) {
      const km = A.haversine([c.lat, c.lon], [d.lat, d.lon]);
      if (km < bd) { bd = km; best = d; }
    }
    return best ? best.n : '—';
  }

  /* ───────── kapsama boşlukları ───────── */
  function runGaps() {
    const km = +$('#gapkm').value / 10;
    const g = AN.gaps(km);
    L_.gaps.clearLayers();
    for (const c of g.cells)
      L.rectangle(c.bounds, {
        renderer: canvas, color: '#FF2D78', weight: .5, opacity: .5,
        fillColor: '#FF2D78', fillOpacity: .13 + Math.min(.35, c.nPop * .4)
      }).bindPopup(
        `<div class="pp-t">Hizmet açığı</div>
         <div class="pp-r"><span>en yakın Migros</span><b>${c.dMig.toFixed(2)} km</b></div>
         <div class="pp-r"><span>nüfus potansiyeli</span><b>${(c.nPop * 100).toFixed(0)}/100</b></div>
         <div class="pp-r"><span>rakip ≤2 km</span><b>${c.compN}</b></div>`
      ).addTo(L_.gaps);

    $('#gap-out').hidden = false;
    $('#gap-out').innerHTML =
      `eşik <u>${km.toFixed(1)} km</u><br>` +
      `açık hücre <b>${g.cells.length}</b> · yaklaşık <b>${g.area.toFixed(0)} km²</b><br>` +
      `en uzak nokta <b>${Math.max(0, ...g.cells.map(c => c.dMig)).toFixed(1)} km</b>`;
    U.log(`kapsama analizi: <b>${g.cells.length}</b> hücrede açık (> ${km.toFixed(1)} km)`, 'wr');
  }

  /* ───────── GeoJSON dışa aktarım ───────── */
  function exportGeoJSON() {
    const top = window.__CANDS || [];
    if (!top.length) return;
    const fc = {
      type: 'FeatureCollection',
      properties: {
        title: 'Migros İzmir — uygunluk analizi aday sahaları',
        method: 'Ağırlıklı çakıştırma, 1 km² ızgara',
        generated: new Date().toISOString(),
        source: SRC.source
      },
      features: top.map((c, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [+c.lon.toFixed(6), +c.lat.toFixed(6)] },
        properties: {
          rank: i + 1, score: +(c.score * 100).toFixed(2),
          population_index: +(c.nPop * 100).toFixed(1),
          competition_index: +(c.nComp * 100).toFixed(1),
          accessibility_index: +(c.nAcc * 100).toFixed(1),
          nearest_migros_km: +c.dMig.toFixed(3),
          competitors_within_2km: c.compN,
          district: nearestDistrict(c)
        }
      }))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(fc, null, 1)],
      { type: 'application/geo+json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'migros-izmir-aday-sahalar.geojson'; a.click();
    URL.revokeObjectURL(url);
    U.log('aday sahalar GeoJSON olarak indirildi', 'ok');
  }

  /* ───────── veri yükleme ───────── */
  function apply(res, note) {
    STORES = res.stores; SRC = res;
    $('#src-label').textContent = 'kaynak: ' + res.host;
    drawStores();
    const t0 = performance.now();
    AN.compute(STORES);
    U.log(note, res.live ? 'ok' : 'wr');
    U.log(`1 km² ızgara hesaplandı (${Math.round(performance.now() - t0)} ms) · ` +
          'nüfus · rekabet · erişilebilirlik · yamyamlaşma katmanları hazır', 'inf');
    if (gridDrawn) runSuitability();
    if (map.hasLayer(L_.vor))   drawVoronoi();
    if (map.hasLayer(L_.alloc)) drawAlloc();
  }

  /* Canlı sonuçla yerel anlık görüntüyü birleştirir.
     Aynı OSM kimliği ya da 70 m içinde aynı zincir → tek nokta sayılır. */
  function merge(base, live) {
    const out = [...base];
    const byId = new Set(base.map(s => s.id));
    let added = 0;
    for (const s of live) {
      if (byId.has(s.id)) continue;
      const dup = out.some(o => o.chain === s.chain &&
                                A.haversine([o.lat, o.lon], [s.lat, s.lon]) < 0.07);
      if (dup) continue;
      byId.add(s.id); out.push(s); added++;
    }
    return { list: out, added };
  }

  // İki aşamalı: gömülü veri hemen çizilir, canlı veri gelince birleştirilir.
  async function loadData(rescan) {
    if (!rescan) {
      const seed = A.fromSeed();
      apply(seed, `<b>${seed.stores.length}</b> perakende noktası yerel veri setinden yüklendi`);
    }
    $('#scan').hidden = false;
    setTimeout(() => $('#scan').hidden = true, 2600);   // tarama efekti kısa tutulur
    U.feed('osm', 'busy');
    U.log(rescan ? 'canlı yeniden tarama…' : 'canlı OSM kaynakları paralel sorgulanıyor…', 'inf');

    const live = await A.loadLive(host =>
      U.log(`&nbsp;&nbsp;↗ <u>${String(host).replace(/^https?:\/\//, '').split('/')[0]}</u>`, ''));

    $('#scan').hidden = true;
    if (live) {
      U.feed('osm', 'on');
      const base = STORES.length ? STORES : A.fromSeed().stores;
      const { list, added } = merge(base, live.stores);
      apply({ stores: list, source: live.source, host: live.host, live: true },
        `canlı bağlantı <b>${live.host}</b> · ${live.stores.length} kayıt geldi, ` +
        `<b>+${added}</b> yeni nokta birleştirildi → toplam <b>${list.length}</b>`);
    } else {
      U.feed('osm', 'warn');
      U.log('canlı Overpass/Nominatim yanıt vermedi → yerel OSM anlık görüntüsü kullanılıyor', 'wr');
      if (!STORES.length) {
        const seed = A.fromSeed();
        apply(seed, `<b>${seed.stores.length}</b> nokta · yerel yedek`);
      }
    }
  }

  /* ───────── hava ───────── */
  async function loadWeather() {
    U.feed('meteo', 'busy');
    try {
      weather = await A.weather();
      const [ico, txt] = A.WX[weather.code] || ['◌', '—'];
      $('#tb-wx').innerHTML =
        `<span class="wx-ico">${ico}</span><span class="wx-t">${weather.t}°</span>` +
        `<span class="wx-d">${txt} · ${Math.round(weather.wind)} km/sa</span>`;
      U.feed('meteo', 'on');
      U.log(`hava: ${txt}, ${weather.t}°C, rüzgâr ${Math.round(weather.wind)} km/sa, ` +
            `yağış ${weather.rain} mm → teslimat katsayısı <u>×${weather.penalty.toFixed(2)}</u>`, 'inf');
    } catch (e) {
      U.feed('meteo', 'err');
      $('#tb-wx').innerHTML = '<span class="wx-ico">◌</span><span class="wx-t">—</span><span class="wx-d">bağlanamadı</span>';
      U.log('Open-Meteo erişilemedi', 'er');
    }
    opts.weather = weather;
  }

  async function pingOSRM() {
    U.feed('osrm', 'busy');
    try {
      const r = await A.route([38.4237, 27.1428], [38.4600, 27.2100]);
      if (r.fallback) { U.feed('osrm', 'warn'); U.log('OSRM yanıt vermedi → kuş uçuşu tahminine düşüldü', 'wr'); }
      else { U.feed('osrm', 'on'); U.log(`OSRM bağlandı · test rotası ${r.km.toFixed(1)} km / ${Math.round(r.min)} dk`, 'ok'); }
    } catch (e) { U.feed('osrm', 'err'); }
  }

  /* ───────── simülasyon ayarları ───────── */
  const opts = { mode: 'opt', batch: true, traffic: true, rate: 3, weather: null };
  const RATE_LBL = ['', 'çok düşük', 'düşük', 'orta', 'yüksek', 'çok yüksek'];

  /* ───────── olaylar ───────── */
  function wire() {
    const bind = (id, layer) => {
      const el = $(id);
      const sync = () => {
        if (el.checked) { if (!map.hasLayer(L_[layer])) map.addLayer(L_[layer]); }
        else map.removeLayer(L_[layer]);
      };
      el.addEventListener('change', () => {
        sync();
        if (el.checked && layer === 'vor'   && !L_.vor.getLayers().length)   drawVoronoi();
        if (el.checked && layer === 'alloc' && !L_.alloc.getLayers().length) drawAlloc();
      });
      sync();
    };
    bind('#ly-migros', 'migros'); bind('#ly-comp', 'comp'); bind('#ly-heat', 'heat');
    bind('#ly-vor', 'vor'); bind('#ly-dc', 'dc'); bind('#ly-alloc', 'alloc');

    $('#btn-rescan').onclick = () => loadData(true);

    ['w1', 'w2', 'w3', 'w4'].forEach((id, i) => {
      const el = $('#' + id), out = $('#' + id + 'v');
      el.addEventListener('input', () => {
        out.textContent = el.value;
        if (gridDrawn) { clearTimeout(el._t); el._t = setTimeout(runSuitability, 130); }
      });
    });
    $('#btn-suit').onclick = () => { runSuitability(); showTip('uygunluk yüzeyi çizildi — sarı üçgenler aday sahalar', true); };
    $('#btn-suit-off').onclick = () => {
      L_.grid.clearLayers(); L_.cands.clearLayers();
      $('#suit-out').hidden = true; gridDrawn = false;
      U.log('uygunluk katmanı temizlendi', '');
    };
    $('#btn-export').onclick = exportGeoJSON;

    $('#gapkm').addEventListener('input', e => {
      const v = (+e.target.value / 10).toFixed(1);
      $('#gapv').textContent = v + ' km'; $('#gap-km-l').textContent = v;
    });
    $('#btn-gap').onclick = () => { runGaps(); showTip('kırmızı hücreler: nüfuslu ama Migros\'a uzak', true); };

    $('#mode-opt').onclick = () => {
      opts.mode = 'opt';
      $('#mode-opt').classList.add('active'); $('#mode-naive').classList.remove('active');
      U.log('atama stratejisi: <b>optimize</b> (OSRM gerçek sürüş süresi)', 'hi');
    };
    $('#mode-naive').onclick = () => {
      opts.mode = 'naive';
      $('#mode-naive').classList.add('active'); $('#mode-opt').classList.remove('active');
      U.log('atama stratejisi: <b>naif</b> (kuş uçuşu en yakın mağaza)', 'wr');
    };
    $('#batch').onchange   = e => opts.batch = e.target.checked;
    $('#traffic').onchange = e => opts.traffic = e.target.checked;
    $('#rate').addEventListener('input', e => {
      opts.rate = +e.target.value; $('#rate-v').textContent = RATE_LBL[opts.rate];
    });

    $('#btn-sim').onclick = () => {
      const on = S.isRunning() ? S.stopFlow() : S.startFlow();
      $('#btn-sim').textContent = on ? '■ Akışı durdur' : '▶ Akışı başlat';
      $('#btn-sim').classList.toggle('live', !!on);
    };
    $('#btn-order').onclick = () => S.addOrder(S.randomDest());
    $('#btn-clear').onclick = () => {
      S.reset();
      $('#btn-sim').textContent = '▶ Akışı başlat';
      $('#btn-sim').classList.remove('live');
    };

    $('#toggle-left').onclick = () => {
      $('#left').classList.toggle('hide'); $('#toggle-left').classList.toggle('off');
      $('#mapwrap').classList.toggle('l-hide');
      $('#toggle-left').textContent = $('#left').classList.contains('hide') ? '›' : '‹';
      setTimeout(() => map.invalidateSize(), 340);
    };
    $('#toggle-right').onclick = () => {
      $('#right').classList.toggle('hide'); $('#toggle-right').classList.toggle('off');
      $('#mapwrap').classList.toggle('r-hide');
      $('#toggle-right').textContent = $('#right').classList.contains('hide') ? '‹' : '›';
      setTimeout(() => map.invalidateSize(), 340);
    };

    document.addEventListener('keydown', e => {
      if (e.target.matches('input')) return;
      if (e.key === 's' || e.key === 'S') $('#btn-sim').click();
      if (e.key === 'o' || e.key === 'O') $('#btn-order').click();
      if (e.key === 'a' || e.key === 'A') $('#btn-suit').click();
    });
  }

  /* ───────── başlat ───────── */
  function start() {
    initMap();
    drawDCs();
    wire();

    S.init({
      map, layer: L_, log: U.log, onUpdate: throttle(U.telemetry, 220),
      opts, get stores() { return STORES; }
    });
    U.log('komuta merkezi başlatıldı', 'ok');
    loadData(false);
    loadWeather();
    pingOSRM();
    setInterval(loadWeather, 10 * 60 * 1000);
    showTip('haritaya tıkla → sipariş oluştur  ·  S: akış  O: tek sipariş  A: analiz');
  }

  function throttle(fn, ms) {
    let last = 0, t;
    return (...a) => {
      const now = Date.now();
      if (now - last > ms) { last = now; fn(...a); }
      else { clearTimeout(t); t = setTimeout(() => { last = Date.now(); fn(...a); }, ms); }
    };
  }

  setInterval(U.clock, 1000); U.clock();
  window.addEventListener('load', () => U.boot(start));
})();
