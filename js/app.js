/* ═══ UYGULAMA — harita, katmanlar, modeller, olaylar ═══ */
(function () {
  const C = window.CFG, A = window.API, AN = window.ANALYSIS, M = window.MODELS,
        S = window.SIM, V3 = window.VIEW3D, U = window.UI;
  const $ = U.$;
  const $o = s => document.querySelector(s);          // olmayabilir
  const setHTML = (s, html) => { const e = $o(s); if (e) { e.innerHTML = html; e.hidden = false; } };
  const hide = s => { const e = $o(s); if (e) e.hidden = true; };

  let map, STORES = [], SRC = {}, weather = null;
  let gridDrawn = false, huffDrawn = false;
  let clickMode = 'order';            // order | iso | scenario
  let isoCosting = 'auto';
  const VIRTUAL = [];                 // senaryo mağazaları
  const L_ = {};
  const canvas = L.canvas({ padding: .4 });

  const fmt = (v, d = 1) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

  /* ═══════════ HARİTA ═══════════ */
  function initMap() {
    map = L.map('map', {
      center: C.CENTER, zoom: 11, zoomControl: false,
      preferCanvas: true, worldCopyJump: false, minZoom: 8, maxZoom: 18
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/';
    L.tileLayer(ESRI + 'World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Altlık: Esri · HERE · Garmin · &copy; OpenStreetMap katkıcıları · ' +
                   'POI: OSM/Overpass (ODbL) · Rota: OSRM · İzokron: Valhalla · Hava: Open-Meteo',
      maxZoom: 18, maxNativeZoom: 16
    }).addTo(map);

    ['grid', 'huff', 'gaps', 'iso', 'vor', 'alloc', 'heat', 'comp', 'migros',
     'dc', 'cands', 'labels', 'wide', 'robust', 'virtual', 'routes', 'orders', 'couriers']
      .forEach(k => { L_[k] = L.layerGroup(); L_[k].addTo(map); });

    L.tileLayer(ESRI + 'World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, maxNativeZoom: 16, opacity: .9, pane: 'shadowPane'
    }).addTo(map);

    map.on('mousemove', e =>
      $('#hud-coord').textContent = `${e.latlng.lat.toFixed(4)} N · ${e.latlng.lng.toFixed(4)} E`);
    map.on('zoomend', () => $('#hud-zoom').textContent = 'z' + map.getZoom());
    map.on('click', e => handleClick(e.latlng));
  }

  /* Katman tıklaması: normal modda bilgi penceresi açar, izokron veya
     senaryo modundayken tıklamayı o moda yönlendirir — analiz yüzeyleri
     haritanın tıklamasını yutmaz. */
  function bindInfo(layer, html, altHandler) {
    layer.on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (clickMode === 'order') {
        L.popup().setLatLng(e.latlng).setContent(html).openOn(map);
      } else if (altHandler) {
        altHandler(e.latlng);
      } else {
        handleClick(e.latlng);
      }
    });
    return layer;
  }

  function handleClick(latlng) {
    if (clickMode === 'iso') {
      // en yakın Migros'a yapış
      let best = null, bd = Infinity;
      for (const s of STORES.filter(x => x.chain === 'migros')) {
        const d = A.haversine([latlng.lat, latlng.lng], [s.lat, s.lon]);
        if (d < bd) { bd = d; best = s; }
      }
      if (best && bd < 3) runIsochrone(best);
      else U.log('yakında Migros yok — mağazaya daha yakın tıklayın', 'wr');
    } else if (clickMode === 'scenario') {
      addVirtual(latlng);
    } else {
      S.addOrder(latlng);
      hideTip();
    }
  }

  let tipTimer;
  const hideTip = () => { clearTimeout(tipTimer); $('#map-tip').classList.add('hide'); };
  function showTip(txt, hot) {
    const t = $('#map-tip');
    t.textContent = txt; t.classList.toggle('hot', !!hot); t.classList.remove('hide');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => t.classList.add('hide'), 5200);
  }

  /* ═══════════ HARİTA GÖRÜNÜMLERİ ═══════════
     Aynı anda tek tematik katman. Katmanları üst üste yığmak yerine
     görünüm seçilir; başlık ve lejant neye bakıldığını söyler.     */

  let VIEW = 'network';
  let SHOW_TOP = 0.25;        // uygunluk yüzeyinde gösterilen en iyi dilim
  let SUIT_CUT = 0;
  const THEMATIC = ['grid', 'huff', 'gaps', 'wide'];

  const VIEWS = {
    network: {
      t: 'Mağaza ağı',
      sub: () => `${STORES.filter(s => s.chain === 'migros').length} Migros · ` +
                 `${STORES.length - STORES.filter(s => s.chain === 'migros').length} rakip nokta`,
      layers: [], legend: () => null
    },
    suit: {
      t: 'Uygunluk yüzeyi',
      sub: () => gridDrawn
        ? `en uygun %${Math.round(SHOW_TOP * 100)} · ${L_.grid.getLayers().length} hücre`
        : 'henüz hesaplanmadı',
      layers: ['grid', 'cands'],
      run: () => { if (!gridDrawn) runSuitability(); },
      legend: () => ramp('Uygunluk skoru', AN.ramp,
        [`eşik ${(SUIT_CUT * 100).toFixed(0)}`, '100'],
        `Yalnızca <b>en uygun %${Math.round(SHOW_TOP * 100)}</b> gösteriliyor; ` +
        'eşiğin altındaki hücreler boş bırakılır. Üçgenler aday sahalar.')
    },
    share: {
      t: 'Pazar payı',
      sub: () => huffDrawn ? 'Huff · sepet ağırlıklı Migros payı' : 'henüz hesaplanmadı',
      layers: ['huff'],
      run: () => { if (!huffDrawn) runCompetition(); },
      legend: () => ramp('Migros pazar payı', AN.rampDiv, ['rakip güçlü', 'Migros güçlü'],
        'Gri orta nokta başa baş. Huff olasılık modeliyle çözülür.')
    },
    wide: {
      t: 'Geniş sepet talebi',
      sub: () => 'alkol ve yeme-içme yoğunluğundan türetildi',
      layers: ['wide'],
      run: () => drawWide(),
      legend: () => ramp('Geniş sepet payı', AN.ramp, ['düşük', 'yüksek'],
        'Alkol servisi yapan işletme yoğunluğu (%70) ve yeme-içme yoğunluğu (%30). ' +
        'Yüksek olduğu yerde Migros\'un alkol ruhsatı ve geniş yelpazesi indirimcilere ' +
        'karşı avantaj sağlar.')
    },
    gaps: {
      t: 'Hizmet açığı',
      sub: () => L_.gaps.getLayers().length
        ? `${L_.gaps.getLayers().length} hücrede açık` : 'henüz hesaplanmadı',
      layers: ['gaps'],
      run: () => { if (!L_.gaps.getLayers().length) runGaps(); },
      legend: () => swatches('Hizmet açığı',
        [['#D1495B', 'nüfuslu ama en yakın Migros eşikten uzak']],
        'Koyuluk nüfus potansiyeliyle artar.')
    },
    ops: {
      t: 'Teslimat',
      sub: () => `${S.active()} aktif kurye · ${S.stats.done} teslim`,
      layers: [],
      legend: () => swatches('Teslimat',
        [['#5B93F0', 'optimize rota — OSRM gerçek yol'],
         ['#C7941F', 'naif rota — kuş uçuşu atama'],
         ['#E2596B', 'bekleyen sipariş'], ['#45B47B', 'teslim edildi']])
    }
  };

  function ramp(title, fn, ends, note) {
    const stops = Array.from({ length: 24 }, (_, i) => fn(i / 23)).join(',');
    return `<div class="lg-t">${title}</div>
      <div class="lg-ramp" style="background:linear-gradient(90deg,${stops})"></div>
      <div class="lg-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>
      ${note ? `<p class="lg-n">${note}</p>` : ''}`;
  }
  function swatches(title, rows, note) {
    return `<div class="lg-t">${title}</div>` +
      rows.map(([c, l]) => `<div class="lg-r"><i style="background:${c}"></i>${l}</div>`).join('') +
      (note ? `<p class="lg-n">${note}</p>` : '');
  }

  function setView(v) {
    VIEW = v;
    const cfg = VIEWS[v];
    document.querySelectorAll('.mv-b').forEach(b =>
      b.classList.toggle('active', b.dataset.view === v));
    cfg.run && cfg.run();

    // tematik katmanlardan yalnızca bu görünüme ait olanlar haritada kalır
    for (const k of THEMATIC) {
      if (cfg.layers.includes(k)) { if (!map.hasLayer(L_[k])) map.addLayer(L_[k]); }
      else map.removeLayer(L_[k]);
    }
    if (cfg.layers.includes('cands')) { if (!map.hasLayer(L_.cands)) map.addLayer(L_.cands); }
    else if (v !== 'suit') map.removeLayer(L_.cands);
    if (['suit', 'gaps', 'share'].includes(v)) { if (!map.hasLayer(L_.labels)) map.addLayer(L_.labels); }
    else map.removeLayer(L_.labels);

    // Zaman makinesi yalnızca teslimat görünümünde anlamlı
    $('#tm').hidden = (v !== 'ops');
    $('#maptitle-t').textContent = cfg.t;
    $('#maptitle-sub').textContent = cfg.sub();
    const lg = cfg.legend();
    $('#legend').hidden = !lg;
    if (lg) $('#legend').innerHTML = lg;
  }
  const refreshView = () => { if (VIEWS[VIEW]) $('#maptitle-sub').textContent = VIEWS[VIEW].sub(); };

  /* ═══════════ MAĞAZA KATMANLARI ═══════════ */
  function drawStores() {
    L_.migros.clearLayers(); L_.comp.clearLayers();
    const heatPts = [];
    for (const s of STORES) {
      const own = s.chain === 'migros';
      const col = C.CHAINS[s.chain]?.color || '#7D90A6';
      const mk = L.circleMarker([s.lat, s.lon], {
        renderer: canvas, radius: own ? 5 : 2.8,
        color: own ? '#FFC9A3' : col, weight: own ? 1.2 : .7,
        fillColor: col, fillOpacity: own ? .9 : .42
      });
      bindInfo(mk,
        `<div class="pp-t">${s.name}</div>
         <div class="pp-r"><span>zincir</span><b>${C.CHAINS[s.chain]?.label || '—'}</b></div>
         <div class="pp-r"><span>çekicilik A<sub>j</sub></span><b>${M.attractiveness(s).toFixed(2)}</b></div>
         <div class="pp-r"><span>konum</span><b>${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</b></div>
         <div class="pp-r"><span>kaynak</span><b>OSM ${s.id}</b></div>`,
        own ? (ll) => clickMode === 'iso' ? runIsochrone(s) : handleClick(ll) : null);
      mk.addTo(own ? L_.migros : L_.comp);
      if (!own) heatPts.push([s.lat, s.lon, .85]);
    }
    L_.heat.clearLayers();
    L_.heat.addLayer(L.heatLayer(heatPts, {
      radius: 26, blur: 20, maxZoom: 14, minOpacity: .25,
      gradient: { .25: '#2A3340', .5: '#4A5C70', .75: '#8A6A3A', 1: '#F36B21' }
    }));
    U.chains(STORES);
    refreshView();
    if (V3.ready()) V3.setStores(STORES);
  }

  function drawDCs() {
    L_.dc.clearLayers();
    for (const d of C.DCS)
      L.marker([d.lat, d.lon], {
        icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8],
          html: '<div class="mk-dc"></div>' })
      }).bindPopup(
        `<div class="pp-t">${d.n}</div>
         <div class="pp-r"><span>tür</span><b>önerilen dağıtım merkezi</b></div>
         <div class="pp-r"><span>kapasite</span><b>${d.cap} mağaza</b></div>`
      ).addTo(L_.dc);
    $('#n-dc').textContent = C.DCS.length;
  }

  function drawAlloc() {
    L_.alloc.clearLayers();
    const mig = STORES.filter(s => s.chain === 'migros');
    const { links, load, totalKm } = AN.allocate(mig, C.DCS);
    for (const l of links)
      L.polyline([[l.s.lat, l.s.lon], [l.d.lat, l.d.lon]],
        { renderer: canvas, color: '#199077', weight: .8, opacity: .35 }).addTo(L_.alloc);
    U.log(`konum-tahsis: ${links.length} mağaza → ${C.DCS.length} DM · toplam ` +
          `<u>${Math.round(totalKm)} km</u> · ort. <u>${fmt(totalKm / links.length)} km</u>`, 'inf');
  }

  function drawVoronoi() {
    L_.vor.clearLayers();
    const mig = STORES.filter(s => s.chain === 'migros');
    let v; try { v = AN.voronoi(mig); } catch (e) { return U.log('Voronoi hesaplanamadı', 'er'); }
    L.geoJSON(v, {
      renderer: canvas,
      style: () => ({ color: '#5B93F0', weight: .7, opacity: .35, fillOpacity: .03, fillColor: '#5B93F0' }),
      onEachFeature: (f, lyr) => lyr.bindPopup(
        `<div class="pp-t">${f.properties.name || 'Migros'}</div>
         <div class="pp-r"><span>etki alanı</span><b>${(turf.area(f) / 1e6).toFixed(1)} km²</b></div>
         <div class="pp-r"><span>yöntem</span><b>Voronoi / kuş uçuşu</b></div>`)
    }).addTo(L_.vor);
    U.log(`Voronoi: <u>${mig.length}</u> mağaza için etki alanı çözüldü`, 'inf');
  }

  /* En iyi mahallelerin adını haritaya yazar — 1 km'lik kareler tek
     başına "neresi burası" sorusunu cevaplamıyordu. */
  function drawPlaceLabels(metric = 'score', n = 12) {
    L_.labels.clearLayers();
    const groups = AN.byPlace(2).filter(g => g[metric] > 0);
    groups.sort((x, y) => y[metric] - x[metric]);
    groups.slice(0, n).forEach((g, i) => {
      L.marker([g.lat, g.lon], {
        interactive: false, zIndexOffset: 650,
        icon: L.divIcon({ className: '', iconSize: [120, 16], iconAnchor: [60, 8],
          html: `<span class="plabel${i < 3 ? ' top' : ''}">${g.place.n}</span>` })
      }).addTo(L_.labels);
    });
  }

  /* Geniş sepet talebi yüzeyi */
  function drawWide() {
    L_.wide.clearLayers();
    const base = wideShare();
    for (const c of AN.grid()) {
      if (!c.land || c.wideIdx == null) continue;
      const w = AN.wideAt(c, base);
      bindInfo(L.rectangle(c.bounds, { renderer: canvas, stroke: false,
        fillColor: AN.ramp(c.wideIdx), fillOpacity: .18 + c.wideIdx * .45 }),
        `<div class="pp-t">${c.place ? c.place.n : 'Geniş sepet talebi'}</div>
         <div class="pp-r"><span>yerel geniş sepet payı</span><b>%${(w * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>şehir tabanı</span><b>%${(base * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>alkol mekânı yoğunluğu</span><b>${c.alc.toFixed(2)}</b></div>
         <div class="pp-r"><span>yeme-içme yoğunluğu</span><b>${c.hos.toFixed(1)}</b></div>`
      ).addTo(L_.wide);
    }
    drawPlaceLabels('score', 10);
  }

  /* Aday saha işaretleri */
  function drawCandidates(list) {
    L_.cands.clearLayers();
    list.forEach((c, i) => {
      L.marker([c.lat, c.lon], {
        icon: L.divIcon({ className: '', iconSize: [16, 14], iconAnchor: [8, 14],
          html: '<div class="pin-cand"></div>' }), zIndexOffset: 700
      }).bindPopup(
        `<div class="pp-t">#${i + 1} · ${placeName(c)}</div>
         <div class="pp-r"><span>uygunluk skoru</span><b>${((c.score || 0) * 100).toFixed(1)} / 100</b></div>
         <div class="pp-r"><span>nüfus potansiyeli</span><b>${((c.nPop || 0) * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>rakip ≤2 km</span><b>${c.compN ?? '—'}</b></div>
         <div class="pp-r"><span>en yakın Migros</span><b>${c.dMig != null ? fmt(c.dMig, 2) + ' km' : '—'}</b></div>`
      ).addTo(L_.cands);
      L.marker([c.lat, c.lon], {
        icon: L.divIcon({ className: '', iconSize: [20, 12], iconAnchor: [-6, 16],
          html: `<span class="lbl-rank">#${i + 1}</span>` }), interactive: false
      }).addTo(L_.cands);
    });
  }

  /* ═══════════ 04 · UYGUNLUK ═══════════ */
  const weights = () => ({ pop: +$('#w1').value, comp: +$('#w2').value,
                           acc: +$('#w3').value, can: +$('#w4').value });

  function runSuitability(quiet) {
    const w = weights();
    AN.score(w);
    const cells = AN.grid();

    /* Yüzeyin tamamını boyamak "her yer uygun" izlenimi veriyordu.
       Yalnızca en iyi dilim çizilir; eşik lejantta yazılıdır. */
    const pool = cells.filter(c => c.land && c.nPop >= 0.04).map(c => c.score).sort((x, y) => x - y);
    const cut = pool.length ? pool[Math.floor(pool.length * (1 - SHOW_TOP))] : 0;
    SUIT_CUT = cut;
    L_.grid.clearLayers();
    const surf = [];
    for (const c of cells) {
      if (!c.land || c.nPop < 0.04 || c.score < cut) continue;
      bindInfo(L.rectangle(c.bounds, { renderer: canvas, stroke: false,
        fillColor: AN.ramp((c.score - cut) / Math.max(0.001, 1 - cut)),
        fillOpacity: .22 + (c.score - cut) / Math.max(0.001, 1 - cut) * .45 }),
        `<div class="pp-t">Uygunluk hücresi</div>
         <div class="pp-r"><span>skor</span><b>${(c.score * 100).toFixed(1)}</b></div>
         <div class="pp-r"><span>nüfus</span><b>${(c.nPop * 100).toFixed(0)}</b></div>
         <div class="pp-r"><span>rakip ≤2 km</span><b>${c.compN}</b></div>
         <div class="pp-r"><span>en yakın Migros</span><b>${fmt(c.dMig, 2)} km</b></div>`
      ).addTo(L_.grid);
      surf.push({ bounds: c.bounds, value: c.score });
    }
    if (V3.ready()) V3.setSurface(surf, AN.ramp, 1500);

    drawPlaceLabels();
    const top = AN.candidates(8, 2.5);
    drawCandidates(top);

    $('#suit-out').hidden = false;
    $('#suit-list').innerHTML = top.map((c, i) =>
      `<li data-lat="${c.lat}" data-lon="${c.lon}" data-scn="1">
         <span class="rk">${i + 1}</span>
         <span class="nm">${placeName(c)}</span>
         <span class="sc">${(c.score * 100).toFixed(1)}</span></li>`).join('');
    $('#suit-list').querySelectorAll('li').forEach(li => li.onclick = () => {
      const ll = { lat: +li.dataset.lat, lng: +li.dataset.lon };
      if (clickMode === 'scenario') addVirtual(ll);
      else map.flyTo([ll.lat, ll.lng], 14, { duration: .9 });
    });

    window.__CANDS = top;
    gridDrawn = true;
    if (!quiet)
      U.log(`uygunluk: <u>${cells.filter(c => c.land).length}</u> hücre · ağırlık ` +
            `${w.pop}/${w.comp}/${w.acc}/${w.can} · en iyi <b>${(top[0]?.score * 100).toFixed(1)}</b>`, 'hi');
  }

  // OSM'de mağazaların çoğu yalnızca "Migros" adını taşır; ilçe ile ayırt edilir
  function storeLabel(s) {
    const d = nearestDistrict({ lat: s.lat, lon: s.lon });
    const n = (s.name || 'Migros').replace(/\s+/g, ' ').trim();
    return n.toLowerCase() === 'migros' ? `Migros · ${d}` : `${n} · ${d}`;
  }

  /* Koordinat yerine okunabilir yer adı: "Bozyaka, Karabağlar" */
  function placeName(c) {
    const cell = c.lat != null && c.place !== undefined ? c
      : AN.grid().find(g => Math.abs(g.lat - c.lat) < 0.006 && Math.abs(g.lon - c.lon) < 0.008);
    const d = nearestDistrict(c);
    const n = cell && cell.place ? cell.place.n : null;
    return n && n !== d ? `${n}, ${d}` : d;
  }

  function nearestDistrict(c) {
    let best = null, bd = Infinity;
    for (const d of C.DISTRICTS) {
      const km = A.haversine([c.lat, c.lon], [d.lat, d.lon]);
      if (km < bd) { bd = km; best = d; }
    }
    return best ? best.n : '—';
  }

  /* ═══════════ 05 · KAPSAMA BOŞLUKLARI ═══════════ */
  function runGaps() {
    const km = +$('#gapkm').value / 10;
    const g = AN.gaps(km);
    L_.gaps.clearLayers();
    for (const c of g.cells) {
      const gc = L.rectangle(c.bounds, {
        renderer: canvas, color: '#D1495B', weight: .5, opacity: .45,
        fillColor: '#D1495B', fillOpacity: .13 + Math.min(.35, c.nPop * .4)
      });
      bindInfo(gc,
        `<div class="pp-t">Hizmet açığı</div>
         <div class="pp-r"><span>en yakın Migros</span><b>${fmt(c.dMig, 2)} km</b></div>
         <div class="pp-r"><span>nüfus potansiyeli</span><b>${(c.nPop * 100).toFixed(0)}/100</b></div>
         <div class="pp-r"><span>rakip ≤2 km</span><b>${c.compN}</b></div>`
      ).addTo(L_.gaps);
    }

    $('#gap-out').hidden = false;
    $('#gap-out').innerHTML =
      `eşik <u>${km.toFixed(1)} km</u> · açık hücre <b>${g.cells.length}</b><br>` +
      `yaklaşık <b>${g.area.toFixed(0)} km²</b> · en uzak nokta ` +
      `<b>${fmt(Math.max(0, ...g.cells.map(c => c.dMig)))} km</b>`;
    drawPlaceLabels('dMig', 10);
    U.log(`kapsama analizi: <b>${g.cells.length}</b> hücrede açık (> ${km.toFixed(1)} km)`, 'wr');
  }

  /* ═══════════ 06 · MODEL DOĞRULAMA ═══════════ */
  function runValidation(res, calInfo) {
    const r = res || M.validate(STORES, weights());
    if (!r) return U.log('doğrulama için yeterli mağaza eşleşmedi', 'er');

    const verdict = r.auc >= 0.75 ? ['GÜÇLÜ', 'ok']
                  : r.auc >= 0.65 ? ['KABUL EDİLEBİLİR', 'inf']
                  : r.auc >= 0.55 ? ['ZAYIF', 'wr'] : ['AÇIKLAYICI DEĞİL', 'er'];

    const bars = (store, bg) => distChart(store, bg);

    $('#val-out').hidden = false;
    $('#val-out').innerHTML = `
      <div class="val-head"><span>AUC</span><b class="${verdict[1]}">${r.auc.toFixed(3)}</b>
        <em class="${verdict[1]}">${verdict[0]}</em></div>
      <p class="val-x">Rastgele seçilen bir <b>gerçek Migros hücresinin</b> skoru, rastgele bir
         boş hücreden <b>%${(r.auc * 100).toFixed(1)}</b> olasılıkla yüksek. 0,50 = kör tahmin.</p>
      ${bars(r.histStore, r.histBg)}
      <div class="val-leg"><i style="background:#FF6B1A"></i>gerçek mağaza hücreleri (${r.n})
        <i style="background:#2d4357"></i>boş hücreler (${r.nBg})</div>
      <div class="solo">
        <div class="solo-h">Her değişkenin tek başına açıklayıcılığı (AUC)</div>
        ${Object.values(r.solo).sort((x, y) => Math.abs(y.auc - .5) - Math.abs(x.auc - .5))
            .map(s => soloRow(s.label, s.auc)).join('')}
      </div>
      <div class="kpi-mini">
        ilk %20'lik dilimde <b>${r.inTop}/${r.n}</b> mağaza
        (%${(r.topPct * 100).toFixed(0)}) · rastgelede beklenen %20
      </div>` + (calInfo || '');
    const strongest = Object.values(r.solo)
      .sort((x, y) => Math.abs(y.auc - .5) - Math.abs(x.auc - .5)).slice(0, 3)
      .map(s => `${s.label} ${s.auc.toFixed(2)}`).join(' · ');
    U.log(`model doğrulama: AUC <b>${r.auc.toFixed(3)}</b> (${verdict[0]}) · ` +
          `en açıklayıcı: ${strongest} · ilk %20'de ${r.inTop}/${r.n}`, verdict[1]);
  }

  /* ── grafikler ──────────────────────────────────────────
     Eksenli, etiketli, referans çizgili. Her çubuk kendi
     <title>'ı ile imleç üzerine gelince değerini söyler. */

  // İki dağılımın karşılaştırması (gruplu çubuk)
  function distChart(store, bg) {
    const W = 276, H = 118, mL = 26, mR = 6, mT = 8, mB = 20;
    const pw = W - mL - mR, ph = H - mT - mB;
    const mx = Math.max(...store, ...bg) || 1;
    const yTick = Math.ceil(mx * 100 / 10) * 10 / 100;       // üst eksen değeri
    const y = v => mT + ph - (v / yTick) * ph;
    const bw = (pw / store.length - 2) / 2;                  // 2px ayraç

    let g = '';
    for (let i = 0; i <= 2; i++) {
      const v = yTick * i / 2, py = y(v);
      g += `<line class="gl" x1="${mL}" y1="${py.toFixed(1)}" x2="${W - mR}" y2="${py.toFixed(1)}"/>` +
           `<text x="${mL - 4}" y="${(py + 3).toFixed(1)}" font-size="7.5" text-anchor="end">` +
           `%${(v * 100).toFixed(0)}</text>`;
    }
    let b = '';
    store.forEach((v, i) => {
      const x0 = mL + i * (pw / store.length) + 1;
      const hB = Math.max(0, ph - (y(bg[i]) - mT)), hS = Math.max(0, ph - (y(v) - mT));
      b += `<rect x="${x0.toFixed(1)}" y="${y(bg[i]).toFixed(1)}" width="${bw.toFixed(1)}" ` +
           `height="${hB.toFixed(1)}" fill="#49535F"><title>boş hücreler · ` +
           `%${(bg[i] * 100).toFixed(1)}</title></rect>` +
           `<rect x="${(x0 + bw + 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" ` +
           `height="${hS.toFixed(1)}" fill="#F36B21"><title>mağaza hücreleri · ` +
           `%${(v * 100).toFixed(1)}</title></rect>`;
    });
    const ax = `<line class="ax" x1="${mL}" y1="${mT + ph}" x2="${W - mR}" y2="${mT + ph}"/>` +
      `<text x="${mL}" y="${H - 7}" font-size="7.5">düşük skor</text>` +
      `<text x="${W - mR}" y="${H - 7}" font-size="7.5" text-anchor="end">yüksek skor</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" ` +
           `aria-label="Gerçek mağaza hücreleri ile boş hücrelerin skor dağılımı">` +
           g + b + ax + `</svg>`;
  }

  // Filo büyüklüğü – SLA aşım oranı eğrisi
  function fleetChart(all, rec, sla) {
    const W = 276, H = 124, mL = 28, mR = 8, mT = 10, mB = 22;
    const pw = W - mL - mR, ph = H - mT - mB;

    /* Az kuryede aşım oranı %100'e dayanır ve asıl karar aralığını
       eksenin tepesine sıkıştırır. Grafik, oranın ilk kez %60'ın altına
       indiği noktadan başlatılarak anlamlı bölgeye odaklanır. */
    let from = all.findIndex(c => c.lateRate < 0.60);
    from = from < 0 ? 0 : Math.max(0, from - 1);
    const curve = all.slice(from);
    const maxRate = Math.max(0.08, ...curve.map(c => c.lateRate));
    const x = i => mL + (curve.length < 2 ? 0 : i / (curve.length - 1) * pw);
    const y = v => mT + ph - v / maxRate * ph;

    let g = '';
    for (let i = 0; i <= 2; i++) {
      const v = maxRate * i / 2, py = y(v);
      g += `<line class="gl" x1="${mL}" y1="${py.toFixed(1)}" x2="${W - mR}" y2="${py.toFixed(1)}"/>` +
           `<text x="${mL - 4}" y="${(py + 3).toFixed(1)}" font-size="7.5" text-anchor="end">` +
           `%${(v * 100).toFixed(0)}</text>`;
    }
    // %5 hedef çizgisi
    const ty = y(0.05);
    const target = ty > mT ? `<line class="ref" x1="${mL}" y1="${ty.toFixed(1)}" ` +
      `x2="${W - mR}" y2="${ty.toFixed(1)}"/>` +
      `<text x="${W - mR}" y="${(ty - 3).toFixed(1)}" font-size="7.5" text-anchor="end" ` +
      `fill="#98A3AF">hedef %5</text>` : '';

    const pts = curve.map((c, i) => `${x(i).toFixed(1)},${y(c.lateRate).toFixed(1)}`).join(' ');
    const ri = curve.indexOf(rec);
    const mark = ri >= 0 ? `<line class="ax" x1="${x(ri).toFixed(1)}" y1="${mT}" ` +
      `x2="${x(ri).toFixed(1)}" y2="${mT + ph}" stroke="#F36B21"/>` +
      `<circle cx="${x(ri).toFixed(1)}" cy="${y(rec.lateRate).toFixed(1)}" r="3.4" ` +
      `fill="#F36B21" stroke="#0B0E13" stroke-width="1.5"/>` +
      `<text x="${Math.min(W - mR - 2, x(ri) + 6).toFixed(1)}" y="${(mT + 9).toFixed(1)}" ` +
      `font-size="8" fill="#E4E9EF">${rec.couriers} kurye</text>` : '';

    const dots = curve.map((c, i) =>
      `<circle cx="${x(i).toFixed(1)}" cy="${y(c.lateRate).toFixed(1)}" r="5" fill="transparent">` +
      `<title>${c.couriers} kurye · aşım %${(c.lateRate * 100).toFixed(1)} · ` +
      `doluluk %${(c.utilization * 100).toFixed(0)}</title></circle>`).join('');

    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" ` +
      `aria-label="Kurye sayısına göre SLA aşım oranı">` + g + target +
      `<polyline points="${pts}" fill="none" stroke="#5B93F0" stroke-width="2" ` +
      `stroke-linejoin="round"/>` + mark + dots +
      `<line class="ax" x1="${mL}" y1="${mT + ph}" x2="${W - mR}" y2="${mT + ph}"/>` +
      `<text x="${mL}" y="${H - 7}" font-size="7.5">${curve[0].couriers} kurye</text>` +
      `<text x="${(mL + pw / 2).toFixed(0)}" y="${H - 7}" font-size="7.5" text-anchor="middle">` +
      `SLA ${sla} dk aşım oranı</text>` +
      `<text x="${W - mR}" y="${H - 7}" font-size="7.5" text-anchor="end">` +
      `${curve[curve.length - 1].couriers}</text>` +
      `</svg>`;
  }

  function soloRow(label, auc) {
    const w = Math.max(0, Math.min(1, (auc - 0.5) / 0.4)) * 100;
    const neg = auc < 0.5;
    return `<div class="solo-r"><span>${label}</span>
      <i class="solo-t"><b style="width:${neg ? Math.min(100, (0.5 - auc) / 0.4 * 100) : w}%;
        background:${neg ? '#FF2D78' : '#00E5FF'}"></b></i>
      <u class="${neg ? 'wr' : ''}">${auc.toFixed(3)}</u></div>`;
  }

  /* kalibrasyon — ağırlıkları gerçek yerleşime göre öğren */
  async function runCalibration() {
    const prog = $('#cal-prog');
    prog.hidden = false; $('#btn-cal').disabled = true;
    U.log('kalibrasyon: ağırlık uzayında rastgele arama başladı…', 'inf');

    const r = await M.calibrate(STORES, 400, p => prog.firstElementChild.style.width = (p * 100) + '%');
    prog.hidden = true; $('#btn-cal').disabled = false;
    if (!r) return U.log('kalibrasyon başarısız', 'er');

    const sign = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(0);
    const list = Object.values(r.pct).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
    const compDir = r.pct.comp.v >= 0
      ? 'rakipten <b>uzak durmak</b> lehine'
      : 'rakibin <b>yanında olmak</b> lehine — ticari aglomerasyon';

    const info = `
      <div class="cal-box">
        <div class="cal-h">KALİBRASYON SONUCU<b>AUC ${r.auc.toFixed(3)}</b></div>
        <p class="val-x">${r.iters} rastgele ağırlık kombinasyonu denendi. Elle seçilen
          ağırlıkların AUC'si <u>${r.baseline.toFixed(3)}</u> iken, veriye en iyi uyan
          kombinasyon <b>${r.auc.toFixed(3)}</b>.</p>
        <div class="cal-list">
          ${list.map(x => `<div class="cal-r"><span>${x.label}</span>
             <i><b class="${x.v >= 0 ? '' : 'neg'}"
                style="width:${Math.min(100, Math.abs(x.v) * 3.2).toFixed(0)}%"></b></i>
             <u class="${x.v >= 0 ? '' : 'neg'}">${sign(x.v)}</u></div>`).join('')}
        </div>
        <p class="val-x">Ağırlıklar elle seçilmedi; Migros'un gerçek yerleşimini en iyi
          açıklayan kombinasyon arandı. İşaretler de serbest bırakıldı, yani her
          kriterin yönü veriden öğrenildi. Model rekabet terimini ${compDir} buluyor.</p>
      </div>`;

    runValidation(r.full, info);
    U.log(`kalibrasyon tamam · AUC ${r.baseline.toFixed(3)} → <b>${r.auc.toFixed(3)}</b> · ` +
          `en güçlü: ${list.slice(0, 3).map(x => x.label + ' ' + sign(x.v)).join(' · ')}`, 'ok');
  }

  /* ═══════════ 06 · HUFF ═══════════ */
  const HUFF_RAMP = t => AN.rampDiv(t);
  function runHuff() {
    const beta = +$('#beta').value / 10;
    const t0 = performance.now();
    const r = M.huff(STORES.concat(VIRTUAL), beta);

    L_.huff.clearLayers();
    const surf = [];
    for (const c of AN.grid()) {
      if (!c.land || c.huff == null || c.nPop < 0.02) continue;
      bindInfo(L.rectangle(c.bounds, { renderer: canvas, stroke: false,
        fillColor: HUFF_RAMP(c.huff), fillOpacity: .12 + c.huff * .52 }),
        `<div class="pp-t">Huff pazar payı</div>
         <div class="pp-r"><span>Migros payı</span><b>%${(c.huff * 100).toFixed(1)}</b></div>
         <div class="pp-r"><span>nüfus endeksi</span><b>${(c.nPop * 100).toFixed(0)}</b></div>`
      ).addTo(L_.huff);
      surf.push({ bounds: c.bounds, value: c.huff });
    }
    if (V3.ready()) V3.setSurface(surf, HUFF_RAMP, 1200);

    setHTML('#huff-kpi',
      `β = <b>${beta.toFixed(1)}</b> · <u>${r.cells}</u> hücre · ` +
      `seçim kümesi <u>${STORES.length + VIRTUAL.length}</u> mağaza<br>` +
      `nüfus ağırlıklı <b>Migros pazar payı: %${(r.share * 100).toFixed(1)}</b>`);
    const capSum = r.ranked.reduce((a, b) => a + b.capture, 0) || 1;
    setHTML('#huff-list', r.ranked.slice(0, 10).map((x, i) =>
      `<li data-lat="${x.store.lat}" data-lon="${x.store.lon}">
         <span class="rk">${i + 1}</span>
         <span class="nm">${storeLabel(x.store)}</span>
         <span class="sc">%${(x.capture / capSum * 100).toFixed(1)}</span></li>`).join(''));
    $o('#huff-list')?.querySelectorAll('li').forEach(li => li.onclick = () =>
      map.flyTo([+li.dataset.lat, +li.dataset.lon], 14, { duration: .9 }));

    huffDrawn = true;
    U.log(`Huff çözüldü (${Math.round(performance.now() - t0)} ms) · β=${beta.toFixed(1)} · ` +
          `Migros pazar payı <b>%${(r.share * 100).toFixed(1)}</b> · ` +
          `lider: ${r.ranked[0] ? storeLabel(r.ranked[0].store) : '—'}`, 'hi');
    return r;
  }

  /* ═══════════ 07 · DUYARLILIK ═══════════ */
  async function runSensitivity() {
    const runs = +$('#runs').value;
    const prog = $('#sens-prog');
    prog.hidden = false;
    $('#btn-sens').disabled = true;
    U.log(`duyarlılık analizi: ${runs} rastgele ağırlık kombinasyonu deneniyor…`, 'inf');

    const r = await M.sensitivity(runs, 8, 2.5, p =>
      prog.firstElementChild.style.width = (p * 100) + '%');

    prog.hidden = true; $('#btn-sens').disabled = false;
    L_.robust.clearLayers();
    r.results.slice(0, 14).forEach(x => {
      L.circleMarker([x.cell.lat, x.cell.lon], {
        renderer: canvas, radius: 5 + x.freq * 9,
        color: x.freq >= .6 ? '#199077' : '#B8871F', weight: 1.3,
        fillColor: x.freq >= .6 ? '#199077' : '#B8871F', fillOpacity: .12
      }).bindPopup(
        `<div class="pp-t">Sağlamlık ${(x.freq * 100).toFixed(0)}%</div>
         <div class="pp-r"><span>ilk 8'de çıkma</span><b>${Math.round(x.freq * r.runs)}/${r.runs}</b></div>
         <div class="pp-r"><span>konum</span><b>${x.cell.lat.toFixed(4)}, ${x.cell.lon.toFixed(4)}</b></div>`
      ).addTo(L_.robust);
    });

    $('#sens-out').hidden = false;
    $('#sens-kpi').innerHTML =
      `<u>${r.runs}</u> rastgele ağırlık denemesi<br>` +
      `her senaryonun ≥%60'ında ilk 8'de kalan: <b>${r.robust.length} saha</b><br>` +
      `bu sahalar ağırlık seçiminden bağımsız olarak güçlü`;
    $('#sens-list').innerHTML = r.results.slice(0, 10).map((x, i) =>
      `<li data-lat="${x.cell.lat}" data-lon="${x.cell.lon}">
         <span class="rk">${i + 1}</span>
         <span class="nm">${placeName(x.cell)}</span>
         <span class="sc">%${(x.freq * 100).toFixed(0)}</span></li>`).join('');
    $('#sens-list').querySelectorAll('li').forEach(li => li.onclick = () =>
      map.flyTo([+li.dataset.lat, +li.dataset.lon], 14, { duration: .9 }));

    U.log(`duyarlılık tamam: <b>${r.robust.length}</b> saha denemelerin ≥%60'ında ilk 8'de kaldı`, 'ok');
  }

  /* ═══════════ 04 · ŞUBE AÇMA ÖNERİLERİ (ana çıktı) ═══════════
     Bütün zinciri tek düğmede çalıştırır ve cevabı en üste koyar:
     nerede, ne kadar kâr, ne kadar sürede, ne kadar güvenle.      */

  /* Başarı skoru — beş bileşenin ağırlıklı ortalaması, 0–100.
     Bileşenler kartta tek tek gösterilir; kapalı kutu değildir. */
  function successScore(r, cell) {
    const clamp = v => Math.max(0, Math.min(1, v));
    const parts = [
      { k: 'Talep gücü',        w: .25, v: clamp(cell ? cell.score : 0) },
      { k: 'Finansal getiri',   w: .30, v: clamp(r.npv / r.capex) },
      { k: 'Geri dönüş hızı',   w: .20, v: clamp((8 - r.payback) / 5.5) },
      { k: 'Risk payı',         w: .15, v: clamp(r.safety / 150) },
      /* Hücredeki Migros payı, bölge hedef payının iki katına göre
         normalize edilir: hedefin iki katı = tam puan. */
      { k: 'Rekabet konumu',    w: .10,
        v: clamp(cell && cell.huff != null
            ? cell.huff / Math.max(0.05, (finParams().targetShare / 100) * 2) : .5) }
    ];
    const score = parts.reduce((a, p) => a + p.w * p.v, 0) * 100;
    const band = score >= 75 ? ['ÇOK GÜÇLÜ', 'go'] : score >= 58 ? ['GÜÇLÜ', 'go']
               : score >= 42 ? ['ORTA', 'maybe'] : ['ZAYIF', 'no'];
    return { score, band, parts };
  }

  async function runRecommendations() {
    const btn = $('#btn-rec'), prog = $('#rec-prog');
    btn.disabled = true; prog.hidden = false;
    const step = f => prog.firstElementChild.style.width = (f * 100) + '%';

    U.log('şube önerileri hesaplanıyor…', 'inf');
    step(.1);
    runSuitability(true);                       // uygunluk yüzeyi + aday sahalar
    step(.25);
    await new Promise(r => setTimeout(r, 30));
    runCompetition();                           // sepet bazlı rekabet konumu
    step(.4);

    /* Aday arama havuzu talebe göre degil ARTAN DEGERE gore elenir.
       En yogun hucre genelde mevcut Migros'a yakindir ve acilan magaza
       cironun buyuk kismini kendi agindan calar; o saha talep siralamasinda
       birinci, yatirim siralamasinda sonuncu olabilir. Bu yuzden genis bir
       havuz (30 saha) tam finansal degerlendirmeden gecirilip NPV'ye gore
       siralanir. */
    const p = finParams(), beta = +$('#beta').value / 10;
    M.resetScale();
    const pool = AN.candidates(30, 1.8);
    const all = await M.appraiseAll(STORES, pool, p, beta,
      f => step(.4 + f * .55), wideShare());
    const res = all.slice(0, 8);
    FIN_RESULTS = res;
    window.__CANDS = res.map(r => pool.find(c =>
      Math.abs(c.lat - r.site.lat) < 1e-9 && Math.abs(c.lon - r.site.lon) < 1e-9) || r.site);
    drawCandidates(window.__CANDS);
    U.log(`aday havuzu: <u>${pool.length}</u> saha değerlendirildi, ` +
          `artan değere göre ilk <b>8</b> seçildi · ` +
          `havuzun <u>${all.filter(x => x.npv > 0).length}</u> tanesinde NPV pozitif`, 'inf');

    const cellOf = r => AN.grid().find(c =>
      Math.abs(c.lat - r.site.lat) < 1e-6 && Math.abs(c.lon - r.site.lon) < 1e-6) || r.site;
    const scored = res.map(r => ({ r, s: successScore(r, cellOf(r)) }))
                      .sort((a, b) => b.s.score - a.s.score);

    step(1);
    prog.hidden = true; btn.disabled = false;
    $('#rec-empty').hidden = true;
    $('#rec-out').hidden = false;

    const top = scored[0];
    const rows = scored.map((x, i) => `
      <li class="rec-row" data-i="${i}">
        <span class="rk">${i + 1}</span>
        <span class="nm">${placeName(x.r.site)}<small>${x.r.district}</small></span>
        <span class="rec-sc ${x.s.band[1]}">%${x.s.score.toFixed(0)}</span>
        <span class="rec-pf">${TL(x.r.ebitda)}<small>yıllık</small></span>
      </li>`).join('');

    $('#rec-out').innerHTML = `
      <div class="rec-hero ${top.s.band[1]}">
        <div class="rec-hl">EN İYİ SAHA</div>
        <div class="rec-loc">${placeName(top.r.site)}</div>
        <div class="rec-coord">${top.r.district} · ${top.r.site.lat.toFixed(4)}, ${top.r.site.lon.toFixed(4)}</div>
        <div class="rec-ring">
          <div class="rec-pct"><b>%${top.s.score.toFixed(0)}</b><span>başarı skoru</span></div>
          <div class="rec-band ${top.s.band[1]}">${top.s.band[0]}</div>
        </div>
        <div class="rec-kpis">
          <div><b>${TL(top.r.ebitda)}</b><span>yıllık net kâr</span></div>
          <div><b>${top.r.payback === Infinity ? '—' : fmt(top.r.payback) + ' yıl'}</b><span>geri ödeme</span></div>
          <div><b>${top.r.irr == null ? '—' : '%' + top.r.irr.toFixed(0)}</b><span>IRR</span></div>
          <div><b>${NUM(top.r.net)}</b><span>net yeni müşteri</span></div>
        </div>
        <div class="rec-parts">
          ${top.s.parts.map(p2 => `<div class="rec-part"><span>${p2.k}</span>
             <i><b style="width:${(p2.v * 100).toFixed(0)}%"></b></i>
             <u>%${(p2.v * 100).toFixed(0)}</u></div>`).join('')}
        </div>
      </div>
      <div class="fin-lh">Tüm aday sahalar · başarı skoruna göre</div>
      <ol class="suit-list rec-list">${rows}</ol>
      <div class="rec-foot">
        <button class="btn btn-ghost sm" id="rec-detail" type="button">Finansal detayı aç</button>
        <button class="btn btn-ghost sm" id="rec-export" type="button">GeoJSON indir</button>
      </div>`;

    $('#rec-out').querySelectorAll('.rec-row').forEach(li => li.onclick = () => {
      const x = scored[+li.dataset.i];
      map.flyTo([x.r.site.lat, x.r.site.lon], 14.5, { duration: .9 });
      $('#rec-out').querySelectorAll('.rec-row').forEach(o => o.classList.remove('on'));
      li.classList.add('on');
      showTip(`${x.r.district} · başarı %${x.s.score.toFixed(0)} · yıllık ${TL(x.r.ebitda)}`, true);
    });
    $('#rec-detail').onclick = () => {
      const dr = $o('#dr-fin');
      if (dr) { dr.open = true; dr.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      if ($o('#fin-out')?.hidden !== false) runFinance();
    };
    $('#rec-export').onclick = exportGeoJSON;

    setView('suit');
    renderSummary(top);
    document.querySelectorAll('.step').forEach((s, i) => {
      s.classList.toggle('done', i < 2); s.classList.toggle('active', i === 2);
    });
    map.flyTo([top.r.site.lat, top.r.site.lon], 12.5, { duration: 1.1 });
    U.log(`öneriler hazır · en iyi saha <b>${top.r.district}</b> · başarı ` +
          `<b>%${top.s.score.toFixed(0)}</b> (${top.s.band[0]}) · yıllık net kâr ` +
          `<b>${TL(top.r.ebitda)}</b> · geri ödeme ` +
          `${top.r.payback === Infinity ? '—' : fmt(top.r.payback) + ' yıl'}`, 'ok');
  }

  /* ═══════════ 09 · RAKİP KONUMLANDIRMA ═══════════ */
  const wideShare = () => +$('#wide').value / 100;

  function runCompetition() {
    const beta = +$('#beta').value / 10;
    const basic = M.huff(STORES, beta, 0);          // tek sepet
    const seg   = M.huff(STORES, beta, wideShare()); // iki sepet
    const w = wideShare();

    const mB = basic.chains.find(c => c.chain === 'migros');
    const mS = seg.chains.find(c => c.chain === 'migros');
    const lift = (mS.share - mB.share) * 100;

    const bar = (c, ref) => {
      const cc = C.CHAINS[c.chain] || { label: c.chain, color: '#7E8894' };
      const d = ref ? (c.share - (ref.find(x => x.chain === c.chain)?.share || 0)) * 100 : null;
      return `<div class="cmp-r">
        <span class="cmp-n"><i style="background:${cc.color}"></i>${cc.label}</span>
        <span class="cmp-t"><b style="width:${(c.share * 100).toFixed(1)}%;
          background:${cc.color}"></b></span>
        <span class="cmp-v">%${(c.share * 100).toFixed(1)}</span>
        ${d == null ? '' : `<span class="cmp-d ${d >= 0 ? 'ok' : 'wr'}">${d >= 0 ? '+' : ''}${d.toFixed(1)}</span>`}
      </div>`;
    };

    // sepet bazlı yüzey: haritada göster
    L_.huff.clearLayers();
    const surf = [];
    for (const c of AN.grid()) {
      if (!c.land || c.huff == null || c.nPop < 0.02) continue;
      bindInfo(L.rectangle(c.bounds, { renderer: canvas, stroke: false,
        fillColor: AN.rampDiv(c.huff), fillOpacity: .12 + c.huff * .52 }),
        `<div class="pp-t">Sepet bazlı pazar payı</div>
         <div class="pp-r"><span>Migros · birleşik</span><b>%${(c.huff * 100).toFixed(1)}</b></div>
         <div class="pp-r"><span>temel sepet</span><b>%${((c.huffBasic ?? c.huff) * 100).toFixed(1)}</b></div>
         <div class="pp-r"><span>yapısal avantaj</span><b>+${((c.huff - (c.huffBasic ?? c.huff)) * 100).toFixed(1)} puan</b></div>`
      ).addTo(L_.huff);
      surf.push({ bounds: c.bounds, value: c.huff });
    }
    if (V3.ready()) V3.setSurface(surf, AN.rampDiv, 1200);
    huffDrawn = true;

    hide('#comp-empty');
    $('#comp-out').hidden = false;
    $('#comp-out').innerHTML = `
      <div class="cmp-hero">
        <div><b>%${(mB.share * 100).toFixed(1)}</b><span>temel sepet payı</span></div>
        <div class="cmp-arrow">→</div>
        <div><b class="ok">%${(mS.share * 100).toFixed(1)}</b><span>birleşik pay</span></div>
        <div class="cmp-lift ok">+${lift.toFixed(1)} puan</div>
      </div>
      <p class="val-x">Geniş sepet payı <b>%${(w * 100).toFixed(0)}</b> alındığında Migros'un
        pazar payı <b>${lift.toFixed(1)} puan</b> artıyor. Bu fark ürün yelpazesinden
        ve alkol ruhsatından gelen <b>yapısal avantajdır</b>; indirimcilerin yoğun
        olduğu mahallelerde daha da büyür.</p>
      <div class="fin-sec">Temel sepet · herkes rakip</div>
      ${basic.chains.map(c => bar(c)).join('')}
      <div class="fin-sec">Birleşik · sepet ağırlıklı</div>
      ${seg.chains.map(c => bar(c, basic.chains)).join('')}
      <p class="ch-cap">Haritadaki yüzey birleşik payı gösterir: turuncu Migros güçlü,
        teal rakip güçlü, gri başa baş.</p>`;

    U.log(`rakip konumlandırma: temel sepet payı <b>%${(mB.share * 100).toFixed(1)}</b> → ` +
          `birleşik <b>%${(mS.share * 100).toFixed(1)}</b> (+${lift.toFixed(1)} puan yapısal avantaj) · ` +
          `en yakın rakip ${(C.CHAINS[seg.chains.filter(c => c.chain !== 'migros')[0]?.chain] || {}).label || '—'}`,
          'hi');
  }

  /* ═══════════ 11 · YATIRIM DEĞERLENDİRME ═══════════ */

  const TL = v => {
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' milyar ₺';
    if (a >= 1e6) return (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' milyon ₺';
    if (a >= 1e3) return Math.round(v / 1e3).toLocaleString('tr-TR') + ' bin ₺';
    return Math.round(v).toLocaleString('tr-TR') + ' ₺';
  };
  const NUM = v => Math.round(v).toLocaleString('tr-TR');

  function finParams() {
    return {
      area:            +$('#f-area').value,
      avgStoreRevenue: +$('#f-anchor').value * 1e6,
      salesPerM2:      +$('#f-spm').value,
      margin:          +$('#f-margin').value,
      rentBase:        +$('#f-rent').value,
      staff:           +$('#f-staff').value,
      staffCost:       +$('#f-sc').value,
      opexM2:          +$('#f-opex').value,
      capexM2:         +$('#f-capex').value,
      targetShare:     +($o('#f-share')?.value ?? 15),
      discount:        +$('#f-disc').value,
      years:           C.FIN.years
    };
  }

  const VERDICT_TXT = {
    go:    ['AÇ', 'NPV yatırımın yarısından büyük ve geri ödeme 5 yılın altında'],
    maybe: ['DEĞERLENDİR', 'NPV pozitif ama geri ödeme uzun — pazarlık payı belirleyici'],
    no:    ['AÇMA', 'Bu varsayımlarla yatırım kendini çıkarmıyor']
  };

  let FIN_RESULTS = [];
  async function runFinance() {
    const sites = window.__CANDS;
    if (!sites || !sites.length) {
      U.log('önce uygunluk analizini çalıştırın — aday saha yok', 'wr');
      return showTip('önce ANALİZ → Uygunluk analizini çalıştırın', true);
    }
    const p = finParams(), beta = +$('#beta').value / 10;
    const prog = $('#fin-prog');
    prog.hidden = false; $('#btn-fin').disabled = true;
    U.log(`yatırım değerlendirmesi: ${sites.length} aday saha hesaplanıyor…`, 'inf');

    M.resetScale();
    const res = await M.appraiseAll(STORES, sites, p, beta,
      f => prog.firstElementChild.style.width = (f * 100) + '%', wideShare());
    FIN_RESULTS = res;
    prog.hidden = true; $('#btn-fin').disabled = false;

    const best = res[0];
    const rows = res.map((r, i) => `
      <li data-i="${i}" class="fin-row ${r.verdict[1]}">
        <span class="rk">${i + 1}</span>
        <span class="nm">${r.district} · ${r.site.lat.toFixed(3)}, ${r.site.lon.toFixed(3)}</span>
        <span class="fin-npv">${TL(r.npv)}</span>
        <span class="fin-vd ${r.verdict[1]}">${r.verdict[0]}</span>
      </li>`).join('');

    $('#fin-out').hidden = false;
    $('#fin-out').innerHTML = `
      <div class="fin-head">
        <span>En iyi saha</span>
        <b class="${best.verdict[1]}">${best.verdict[0]}</b>
      </div>
      ${detailCard(best)}
      <div class="fin-lh">Tüm adaylar · 10 yıllık net bugünkü değere göre</div>
      <ol class="suit-list fin-list">${rows}</ol>
      <p class="ch-cap">Satıra tıklayın: haritada o sahaya gider, kartı günceller.</p>`;

    $('#fin-out').querySelectorAll('.fin-row').forEach(li => li.onclick = () => {
      const r = FIN_RESULTS[+li.dataset.i];
      map.flyTo([r.site.lat, r.site.lon], 14, { duration: .9 });
      $('#fin-out').querySelector('.fin-card').outerHTML = detailCard(r);
      $('#fin-out').querySelector('.fin-head b').className = r.verdict[1];
      $('#fin-out').querySelector('.fin-head b').textContent = r.verdict[0];
      $('#fin-out').querySelector('.fin-head span').textContent =
        `${r.district} · sıra ${FIN_RESULTS.indexOf(r) + 1}`;
      bindOptimal(r);
      bindTornado(r);
    });

    bindOptimal(best);
    bindTornado(best);
    U.log(`yatırım değerlendirmesi tamam · en iyi saha <b>${best.district}</b> · ` +
          `net ${NUM(best.net)} müşteri · yıllık katkı <b>${TL(best.ebitda)}</b> · ` +
          `geri ödeme ${best.payback === Infinity ? '—' : fmt(best.payback) + ' yıl'} · ` +
          `NPV <b>${TL(best.npv)}</b> → ${best.verdict[0]}`,
          best.verdict[1] === 'go' ? 'ok' : best.verdict[1] === 'maybe' ? 'wr' : 'er');
  }

  function detailCard(r) {
    const [vt, vx] = VERDICT_TXT[r.verdict[1]];
    const row = (l, v, cls) => `<div class="fin-r"><span>${l}</span><b class="${cls || ''}">${v}</b></div>`;
    const cb = r.costs;
    return `<div class="fin-card ${r.verdict[1]}">
      <div class="fin-ct">${placeName(r.site)}<small>${r.district} · ${r.site.lat.toFixed(4)}, ${r.site.lon.toFixed(4)}</small></div>

      <div class="fin-sec">Talep</div>
      ${row('Brüt yakalanan müşteri', NUM(r.gross) + ' kişi')}
      ${row('Mevcut Migros\'tan çalınan', '−' + NUM(r.cannib) + ' kişi (%' +
            r.cannibPct.toFixed(0) + ')', 'wr')}
      ${row('Net yeni müşteri', NUM(r.net) + ' kişi', 'ok')}

      <div class="fin-sec">Gelir ve gider · yıllık</div>
      ${row('Müşteri başına ciro <small>(çapadan)</small>', TL(r.revPerPerson))}
      ${row('Talepten gelen ciro', TL(r.demandRevenue))}
      ${row('Kapasite tavanı · ' + NUM(r.capacityRevenue / 1e6) + ' mn',
            r.capped ? 'SINIRLADI' : 'bağlayıcı değil', r.capped ? 'wr' : '')}
      ${row('Net yeni ciro', TL(r.revenue), 'ok')}
      ${row('m² başına satış', NUM(r.salesPerM2Real) + ' ₺')}
      ${row('Brüt kâr', TL(r.grossProfit), 'ok')}
      ${row('Kira · endeks ×' + r.rentIdx.toFixed(2) + ' <small>(' + r.rentSrc + ')</small>', '−' + TL(cb.rent))}
      ${row('Personel · ' + Math.round(r.staffN) + ' kişi', '−' + TL(cb.staff))}
      ${row('Enerji, bakım, diğer', '−' + TL(cb.opex))}
      ${row('Lojistik · ' + r.dc + ' (' + fmt(r.dcKm) + ' km)', '−' + TL(cb.logistics))}
      ${row('Diğer gider <small>(amortisman, pazarlama, fire, merkez)</small>',
            '−' + TL(cb.other) + ' · %' + r.otherPct.toFixed(1))}
      ${row('Yıllık katkı (EBITDA)', TL(r.ebitda), r.ebitda > 0 ? 'ok' : 'wr')}
      ${marginCheck(r)}

      <div class="fin-sec">Yatırım ölçütleri</div>
      ${row('İlk yatırım', TL(r.capex))}
      ${row('Geri ödeme süresi', r.payback === Infinity ? 'kendini çıkarmıyor'
            : fmt(r.payback) + ' yıl', r.payback <= 5 ? 'ok' : 'wr')}
      ${row('10 yıllık NPV', TL(r.npv), r.npv > 0 ? 'ok' : 'wr')}
      ${row('İç verim oranı (IRR)', r.irr == null ? '—' : '%' + r.irr.toFixed(1),
            r.irr > r.discount ? 'ok' : 'wr')}

      <div class="fin-sec">Başabaş</div>
      ${row('Kâra geçmek için gereken', NUM(r.breakEvenPeople) + ' kişi')}
      ${row('Güvenlik payı', (r.safety >= 0 ? '+' : '') + r.safety.toFixed(0) + '%',
            r.safety > 0 ? 'ok' : 'wr')}

      <div class="fin-verdict ${r.verdict[1]}"><b>${vt}</b><span>${vx}</span></div>
      <div class="fin-opt" id="fin-opt"></div>
      <div class="fin-tor" id="fin-tor"></div>
    </div>`;
  }

  /* Modelin kendi kendini sınaması: mağaza düzeyinde çıkan EBITDA marjı,
     Migros'un yayımladığı konsolide FAVÖK marjıyla aynı mertebede mi?
     Tutmuyorsa maliyet varsayımları gerçekçi değil demektir. */
  function marginCheck(r) {
    const F = C.MIGROS_FY2025;
    const mine = r.revenue > 0 ? r.ebitda / r.revenue * 100 : 0;
    const real = F.ebitdaMargin;
    const diff = Math.abs(mine - real);
    const verdict = diff <= 2 ? ['tutarlı', 'ok'] : diff <= 4 ? ['kabul edilebilir', ''] : ['sapma var', 'wr'];
    return `<div class="mcheck ${verdict[1]}">
      <span>Model EBITDA marjı <b>%${mine.toFixed(1)}</b> ·
        Migros 2025 konsolide FAVÖK marjı <b>%${real.toFixed(1)}</b></span>
      <em>${verdict[0]}</em></div>`;
  }

  /* Bu saha için en kârlı mağaza boyutu */
  function bindOptimal(r) {
    const box = $('#fin-opt');
    if (!box) return;
    const p = finParams(), beta = +$('#beta').value / 10;
    const { best, curve } = M.optimalArea(STORES, r.site, p, beta, wideShare());
    const cur = curve.find(c => Math.abs(c.area - p.area) < 50) || curve[0];
    const gain = best.npv - (cur ? cur.npv : 0);

    const W = 252, H = 72, mL = 6, mR = 6, mT = 8, mB = 16;
    const pw = W - mL - mR, ph = H - mT - mB;
    const lo = Math.min(...curve.map(c => c.npv)), hi = Math.max(...curve.map(c => c.npv));
    const rng = (hi - lo) || 1;
    const x = i => mL + i / (curve.length - 1) * pw;
    const y = v => mT + ph - (v - lo) / rng * ph;
    const pts = curve.map((c, i) => `${x(i).toFixed(1)},${y(c.npv).toFixed(1)}`).join(' ');
    const bi = curve.indexOf(curve.find(c => c.area === best.area));
    const zero = lo < 0 && hi > 0
      ? `<line class="ref" x1="${mL}" y1="${y(0).toFixed(1)}" x2="${W - mR}" y2="${y(0).toFixed(1)}"/>` : '';

    box.innerHTML =
      `<div class="fin-sec">Bu saha için en kârlı mağaza boyutu</div>
       <div class="opt-big"><b>${best.area.toLocaleString('tr-TR')} m²</b>
         <span>NPV ${TL(best.npv)} · geri ödeme ${best.payback === Infinity ? '—'
            : fmt(best.payback) + ' yıl'}</span></div>
       <svg viewBox="0 0 ${W} ${H}" class="chart" role="img"
            aria-label="Mağaza alanına göre net bugünkü değer">
         ${zero}
         <polyline points="${pts}" fill="none" stroke="#5B93F0" stroke-width="2"/>
         <circle cx="${x(bi).toFixed(1)}" cy="${y(best.npv).toFixed(1)}" r="3.4"
                 fill="#F36B21" stroke="#0B0E13" stroke-width="1.5"/>
         <line class="ax" x1="${mL}" y1="${mT + ph}" x2="${W - mR}" y2="${mT + ph}"/>
         <text x="${mL}" y="${H - 5}" font-size="7.5">300 m²</text>
         <text x="${(mL + pw / 2).toFixed(0)}" y="${H - 5}" font-size="7.5"
               text-anchor="middle">alana göre NPV</text>
         <text x="${W - mR}" y="${H - 5}" font-size="7.5" text-anchor="end">2.500 m²</text>
       </svg>
       <p class="ch-cap">${Math.abs(gain) < 1e5
          ? 'Seçili alan zaten en iyiye yakın.'
          : `Seçili ${p.area.toLocaleString('tr-TR')} m² yerine
             <b>${best.area.toLocaleString('tr-TR')} m²</b> açmak NPV'yi
             <b>${TL(gain)}</b> artırıyor.`}</p>`;
  }

  /* Hangi varsayım kararı en çok oynatıyor? */
  function bindTornado(r) {
    const box = $('#fin-tor');
    if (!box) return;
    const p = finParams(), beta = +$('#beta').value / 10;
    const t = M.finSensitivity(STORES, r.site, p, beta, wideShare()).slice(0, 5);
    const mx = Math.max(...t.map(x => x.swing)) || 1;
    box.innerHTML = `<div class="fin-sec">Hangi varsayım kararı değiştirir? <small>±%25</small></div>` +
      t.map(x => {
        const flips = (x.lo < 0) !== (x.hi < 0);
        return `<div class="tor-r"><span>${x.label}</span>
          <i class="tor-t"><b style="width:${(x.swing / mx * 100).toFixed(0)}%;
            background:${flips ? '#D1495B' : '#5B93F0'}"></b></i>
          <u>${TL(x.swing)}</u></div>`;
      }).join('') +
      `<p class="ch-cap">Kırmızı: tek başına bu varsayım kararı tersine çevirebiliyor.</p>`;
  }

  /* ═══════════ 10 · SENARYO ═══════════ */
  function addVirtual(latlng) {
    const id = 'virtual/' + (VIRTUAL.length + 1);
    const v = { id, name: `Yeni Migros #${VIRTUAL.length + 1}`, chain: 'migros',
                lat: latlng.lat, lon: latlng.lng, kind: 'supermarket', virtual: true };
    VIRTUAL.push(v);
    L.marker([v.lat, v.lon], {
      icon: L.divIcon({ className: '', iconSize: [20, 20], iconAnchor: [10, 10],
        html: '<div class="pin-virtual">+</div>' }), zIndexOffset: 900
    }).bindPopup(`<div class="pp-t">${v.name}</div>
      <div class="pp-r"><span>durum</span><b>senaryo — sanal mağaza</b></div>`).addTo(L_.virtual);
    if (V3.ready()) V3.setVirtual(VIRTUAL);
    U.log(`senaryo: <b>${v.name}</b> eklendi (${v.lat.toFixed(4)}, ${v.lon.toFixed(4)})`, 'hi');
    runScenario();
  }

  function runScenario() {
    if (!VIRTUAL.length) return;
    const beta = +$('#beta').value / 10;
    const t0 = performance.now();
    const r = M.scenario(STORES, VIRTUAL, beta, wideShare(), finParams().targetShare);

    const dShare = (r.shareAfter - r.shareBefore) * 100;
    const dDist = r.avgDistBefore - r.avgDistAfter;
    const dGap = r.gapBefore - r.gapAfter;

    const row = (lbl, before, after, delta, good) =>
      `<div class="scn-r"><span>${lbl}</span>
         <u>${before}</u><i>→</i><b>${after}</b>
         <em class="${good ? 'ok' : 'wr'}">${delta}</em></div>`;

    $('#scn-out').hidden = false;
    $('#scn-out').innerHTML =
      `<div class="scn-h">${VIRTUAL.length} sanal mağaza · öncesi → sonrası</div>` +
      row('Migros pazar payı', '%' + (r.shareBefore * 100).toFixed(1),
          '%' + (r.shareAfter * 100).toFixed(1),
          (dShare >= 0 ? '+' : '') + dShare.toFixed(2) + ' puan', dShare >= 0) +
      row('Ort. mesafe (nüfus ağ.)', fmt(r.avgDistBefore, 2) + ' km',
          fmt(r.avgDistAfter, 2) + ' km',
          (dDist >= 0 ? '−' : '+') + fmt(Math.abs(dDist), 2) + ' km', dDist >= 0) +
      row('Hizmet açığı (>2 km)', r.gapBefore + ' hücre', r.gapAfter + ' hücre',
          (dGap >= 0 ? '−' : '+') + Math.abs(dGap), dGap >= 0) +
      `<div class="scn-sub">Yeni mağazaların Migros talebinden aldığı pay</div>` +
      r.gains.map(g => `<div class="scn-g"><span>${g.store.name}</span>
          <b>%${(g.capture / (r.captureAfter || 1) * 100).toFixed(1)}</b></div>`).join('') +
      (r.losers.length
        ? `<div class="scn-sub warn">Yamyamlaşma — en çok pay kaybeden mevcut mağazalar</div>` +
          r.losers.slice(0, 5).map(l => `<div class="scn-g">
             <span>${storeLabel(l.store)}</span>
             <b class="wr">−%${Math.abs(l.deltaPct).toFixed(1)}</b></div>`).join('')
        : `<div class="scn-sub">Mevcut mağazalarda kayda değer pay kaybı yok.</div>`);

    if (huffDrawn) runHuff();
    U.log(`senaryo çözüldü (${Math.round(performance.now() - t0)} ms) · pazar payı ` +
          `${dShare >= 0 ? '+' : ''}${dShare.toFixed(2)} puan · açık ${dGap >= 0 ? '−' : '+'}` +
          `${Math.abs(dGap)} hücre · ort. mesafe ${dDist >= 0 ? '−' : '+'}${fmt(Math.abs(dDist), 2)} km`,
          'hi');
  }

  function clearScenario() {
    VIRTUAL.length = 0;
    L_.virtual.clearLayers();
    if (V3.ready()) V3.setVirtual([]);
    $('#scn-out').hidden = true;
    if (huffDrawn) runHuff();
    U.log('senaryo sıfırlandı', '');
  }

  /* ═══════════ 02 · İZOKRON ═══════════ */
  const ISO_COL = { 5: '#F36B21', 10: '#B8871F', 15: '#5F6A77' };
  async function runIsochrone(store) {
    U.feed('iso', 'busy');
    U.log(`izokron isteniyor: ${store.name} · ${isoCosting}`, 'inf');
    try {
      const j = await A.isochrone(store.lat, store.lon, [5, 10, 15], isoCosting);
      const feats = [];
      // büyükten küçüğe gelir → büyük olan altta kalsın
      j.features.forEach(f => {
        const t = f.properties.contour;
        const col = ISO_COL[t] || '#00E5FF';
        f.properties.color = col;
        feats.push(f);
        L.geoJSON(f, {
          renderer: canvas,
          style: { color: col, weight: 1.6, opacity: .85, fillColor: col, fillOpacity: .10 }
        }).bindPopup(
          `<div class="pp-t">${store.name}</div>
           <div class="pp-r"><span>erişim süresi</span><b>${t} dakika</b></div>
           <div class="pp-r"><span>alan</span><b>${(turf.area(f) / 1e6).toFixed(1)} km²</b></div>
           <div class="pp-r"><span>mod</span><b>${isoCosting}</b></div>`
        ).addTo(L_.iso);
      });
      if (V3.ready()) V3.setIso(feats);

      const areas = j.features.map(f => ({ t: f.properties.contour, a: turf.area(f) / 1e6 }))
                              .sort((a, b) => a.t - b.t);
      $('#iso-out').hidden = false;
      $('#iso-out').innerHTML = `<b>${store.name}</b><br>` +
        areas.map(x => `${x.t} dk erişim → <u>${x.a.toFixed(1)} km²</u>`).join('<br>');
      U.feed('iso', 'on'); syncStatus();
      U.log(`izokron çizildi · ${areas.map(x => `${x.t}dk=${x.a.toFixed(0)}km²`).join(' · ')}`, 'ok');
    } catch (e) {
      U.feed('iso', 'err'); syncStatus();
      U.log('Valhalla izokron servisi yanıt vermedi — Voronoi katmanı yedek olarak kullanılabilir', 'er');
    }
  }

  /* ═══════════ 10 · FİLO ═══════════ */
  function runFleet() {
    const rate = +$('#frate').value, sla = +$('#fsla').value;
    const st = S.stats;
    const svc = st.done ? st.minSum / st.done : 22;     // gözlenen ort. teslimat
    const r = M.fleet(rate, svc, sla, 30, 6);

    $('#fleet-out').hidden = false;
    $('#fleet-out').innerHTML = `
      <div class="fl-head">Önerilen filo<b>${r.recommended.couriers} kurye</b></div>
      ${fleetChart(r.curve, r.recommended, sla)}
      <p class="ch-cap">Her nokta bir filo büyüklüğü; imleci üzerine getirin.
         Turuncu çizgi, <b>%5 SLA aşım hedefini</b> doluluk %90'ın altında kalarak
         tutturan en küçük filo.</p>
      <div class="kpi-mini">
        saatlik <u>${rate}</u> sipariş · hizmet süresi <u>${fmt(svc, 0)} dk</u>
        ${st.done ? '(simülasyondan ölçüldü)' : '(varsayılan)'}<br>
        <b>${r.recommended.couriers} kurye</b> ile SLA aşımı
        <b>%${(r.recommended.lateRate * 100).toFixed(1)}</b> ·
        doluluk <u>%${(r.recommended.utilization * 100).toFixed(0)}</u><br>
        ort. bekleme <u>${fmt(r.recommended.avgWait, 1)} dk</u> ·
        ort. döngü <u>${fmt(r.recommended.avgCycle, 1)} dk</u> ·
        en kötü bekleme <u>${fmt(r.recommended.maxWait, 0)} dk</u><br>
        teorik alt sınır <u>${Math.ceil(rate * svc / 60)} kurye</u>
        (${rate}×${fmt(svc, 0)} dk ÷ 60)
      </div>`;
    U.log(`filo boyutlandırma: ${rate} sipariş/saat · ${fmt(svc, 0)} dk hizmet → ` +
          `<b>${r.recommended.couriers} kurye</b> (SLA ${sla} dk, aşım %` +
          `${(r.recommended.lateRate * 100).toFixed(1)})`, 'hi');
  }

  /* ═══════════ ZAMAN MAKİNESİ ═══════════ */
  let tmPlay = null;
  function tmApply() {
    const h = opts.hour;
    const hh = h < 0 ? new Date().getHours() : h;
    $('#tm-hour').textContent = h < 0 ? 'şu an · ' + String(hh).padStart(2, '0') + ':00'
                                      : String(hh).padStart(2, '0') + ':00';
    const tf = C.TRAFFIC[hh], df = C.DEMAND[hh];
    const lvl = df > 1.6 ? 'zirve' : df > 1.1 ? 'yoğun' : df > 0.6 ? 'normal' : 'sakin';
    $('#tm-state').innerHTML =
      `trafik <b>×${tf.toFixed(2)}</b> · talep <b>×${df.toFixed(2)}</b> · ${lvl}`;
    $('#tm').classList.toggle('peak', df > 1.6);
    $('#tm-now').classList.toggle('on', h < 0);
  }
  function tmToggle() {
    if (tmPlay) { clearInterval(tmPlay); tmPlay = null; $('#tm-play').textContent = '▶'; return; }
    $('#tm-play').textContent = '❙❙';
    tmPlay = setInterval(() => {
      let h = opts.hour < 0 ? new Date().getHours() : opts.hour;
      h = (h + 1) % 24;
      opts.hour = h; $('#tm-slider').value = h; tmApply();
    }, 1300);
  }

  /* ═══════════ 3D ═══════════ */
  async function toggle3D() {
    const btn = $('#btn-3d');
    if (V3.isVisible()) {
      V3.hide();
      $('#map3d').classList.remove('on');
      btn.classList.remove('on'); btn.textContent = '3D';
      map.invalidateSize();
      U.log('2D harita görünümüne dönüldü', '');
      return;
    }
    btn.disabled = true; btn.textContent = 'yükleniyor…';
    const c = map.getCenter();
    await V3.init('map3d', [c.lat, c.lng], map.getZoom(), handleClick);
    V3.setStores(STORES);
    V3.setVirtual(VIRTUAL);
    if (huffDrawn) {
      const s = AN.grid().filter(x => x.land && x.huff != null && x.nPop >= 0.02)
                         .map(x => ({ bounds: x.bounds, value: x.huff }));
      V3.setSurface(s, HUFF_RAMP, 1200);
    } else if (gridDrawn) {
      const s = AN.grid().filter(x => x.land && x.nPop >= 0.04)
                         .map(x => ({ bounds: x.bounds, value: x.score }));
      V3.setSurface(s, AN.ramp, 1500);
    }
    V3.show([c.lat, c.lng], map.getZoom());
    $('#map3d').classList.add('on');
    btn.disabled = false; btn.classList.add('on'); btn.textContent = '3D AÇIK';
    U.log('3D şehir görünümü etkin · bina yükseklikleri OpenMapTiles · ' +
          'analiz yüzeyi veri sütunlarına dönüştürüldü', 'ok');
    showTip('3D: sağ tık + sürükle ile döndür · R tuşu otomatik dönüş');
  }

  /* ═══════════ VERİ ═══════════ */
  function apply(res, note) {
    STORES = res.stores; SRC = res;
    $('#src-label').textContent = 'kaynak: ' + res.host;
    drawStores();
    const t0 = performance.now();
    AN.compute(STORES);
    U.log(note, res.live ? 'ok' : 'wr');
    U.log(`1 km² ızgara hesaplandı (${Math.round(performance.now() - t0)} ms) · ` +
          'nüfus · rekabet · erişilebilirlik · yamyamlaşma katmanları hazır', 'inf');
    renderDataQuality();
    if (gridDrawn) runSuitability(true);
    if (huffDrawn) runHuff();
    if (map.hasLayer(L_.vor) && L_.vor.getLayers().length) drawVoronoi();
    if (map.hasLayer(L_.alloc) && L_.alloc.getLayers().length) drawAlloc();
  }

  function merge(base, live) {
    const out = [...base], byId = new Set(base.map(s => s.id));
    let added = 0;
    for (const s of live) {
      if (byId.has(s.id)) continue;
      if (out.some(o => o.chain === s.chain && A.haversine([o.lat, o.lon], [s.lat, s.lon]) < 0.07)) continue;
      byId.add(s.id); out.push(s); added++;
    }
    return { list: out, added };
  }

  async function loadData(rescan) {
    if (!rescan) {
      const seed = A.fromSeed();
      apply(seed, `<b>${seed.stores.length}</b> perakende noktası yerel veri setinden yüklendi`);
    }
    U.feed('osm', 'busy');
    U.log(rescan ? 'canlı yeniden tarama…' : 'canlı OSM kaynakları paralel sorgulanıyor…', 'inf');

    const live = await A.loadLive(h =>
      U.log(`&nbsp;&nbsp;deneniyor: <u>${String(h).replace(/^https?:\/\//, '').split('/')[0]}</u>`, ''));

    if (live) {
      U.feed('osm', 'on');
      const base = STORES.length ? STORES : A.fromSeed().stores;
      const { list, added } = merge(base, live.stores);
      apply({ stores: list, source: live.source, host: live.host, live: true },
        `canlı bağlantı <b>${live.host}</b> · ${live.stores.length} kayıt, ` +
        `<b>+${added}</b> yeni nokta → toplam <b>${list.length}</b>`);
    } else {
      U.feed('osm', 'warn');
      U.log('canlı kaynaklar yanıt vermedi → yerel OSM anlık görüntüsü kullanılıyor', 'wr');
      if (!STORES.length) {
        const seed = A.fromSeed();
        apply(seed, `<b>${seed.stores.length}</b> nokta · yerel yedek`);
      }
    }
  }

  async function loadWeather() {
    U.feed('meteo', 'busy');
    try {
      weather = await A.weather();
      const txt = A.WX[weather.code] || '—';
      $('#tb-wx').innerHTML = `<span class="wx-t">${weather.t}°C</span>` +
        `<span class="wx-d">${txt} · rüzgâr ${Math.round(weather.wind)} km/sa</span>`;
      U.feed('meteo', 'on'); syncStatus();
      U.log(`hava: ${txt}, ${weather.t}°C, rüzgâr ${Math.round(weather.wind)} km/sa → ` +
            `teslimat katsayısı <u>×${weather.penalty.toFixed(2)}</u>`, 'inf');
    } catch (e) {
      U.feed('meteo', 'err'); syncStatus();
      $('#tb-wx').innerHTML = '<span class="wx-t">—</span><span class="wx-d">hava verisi yok</span>';
    }
    opts.weather = weather;
    tmApply();
  }

  async function pingOSRM() {
    U.feed('osrm', 'busy');
    try {
      const r = await A.route([38.4237, 27.1428], [38.4600, 27.2100]);
      if (r.fallback) { U.feed('osrm', 'warn'); syncStatus(); U.log('OSRM yanıt vermedi → kuş uçuşu tahminine düşüldü', 'wr'); }
      else { U.feed('osrm', 'on'); syncStatus(); U.log(`OSRM bağlandı · test rotası ${fmt(r.km)} km / ${Math.round(r.min)} dk`, 'ok'); }
    } catch (e) { U.feed('osrm', 'err'); syncStatus(); }
  }

  /* ═══════════ DIŞA AKTARIM ═══════════ */
  function exportGeoJSON() {
    const top = window.__CANDS || [];
    if (!top.length) return;
    const fc = {
      type: 'FeatureCollection',
      properties: {
        title: 'Migros İzmir — uygunluk analizi aday sahaları',
        method: 'Ağırlıklı çakıştırma, 1 km² ızgara',
        weights: weights(), generated: new Date().toISOString(), source: SRC.source
      },
      features: top.map((c, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [+c.lon.toFixed(6), +c.lat.toFixed(6)] },
        properties: {
          rank: i + 1, score: +(c.score * 100).toFixed(2),
          population_index: +(c.nPop * 100).toFixed(1),
          competition_index: +(c.nComp * 100).toFixed(1),
          accessibility_index: +(c.nAcc * 100).toFixed(1),
          huff_share: c.huff != null ? +(c.huff * 100).toFixed(1) : null,
          nearest_migros_km: +c.dMig.toFixed(3),
          competitors_within_2km: c.compN, district: nearestDistrict(c)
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

  /* ═══════════ AYARLAR ═══════════ */
  const opts = { mode: 'opt', batch: true, traffic: true, rate: 3, weather: null, hour: -1 };
  const RATE_LBL = ['', 'çok düşük', 'düşük', 'orta', 'yüksek', 'çok yüksek'];

  /* ═══════════ OLAYLAR ═══════════ */
  function wire() {
    /* Çekmeceler akordeon gibi davranır: yeni biri açılınca diğerleri
       kapanır ve açılan başlık görünür alana kaydırılır. Yoksa kullanıcı
       uzun panelde nerede olduğunu kaybediyordu. */
    document.querySelectorAll('.drawer').forEach(d => {
      if (d.classList.contains('drawer-flat')) return;
      d.addEventListener('toggle', () => {
        if (!d.open) return;
        d.closest('.pane, #right')?.querySelectorAll('.drawer[open]').forEach(o => {
          if (o !== d && !o.classList.contains('drawer-flat')) o.open = false;
        });
        setTimeout(() => d.querySelector('summary')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      });
    });

    /* Uzun panelde yukarı dönüş — çekmece açınca sonuç kartı gözden
       kayboluyordu. */
    const scroller = $('#left').querySelector('.panel-scroll');
    const toTop = $('#to-top');
    scroller.addEventListener('scroll', () => { toTop.hidden = scroller.scrollTop < 240; });
    toTop.onclick = () => {
      document.querySelectorAll('.pane.active .drawer[open]').forEach(d => d.open = false);
      scroller.scrollTo({ top: 0, behavior: 'smooth' });
    };

    // künye penceresi
    const md = $('#modal-data');
    $('#btn-data').onclick = () => { md.hidden = false; };
    $('#md-close').onclick = () => { md.hidden = true; };
    md.onclick = e => { if (e.target === md) md.hidden = true; };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') md.hidden = true; });

    // sunum modu
    $('#btn-present').onclick = () => {
      const on = document.body.classList.toggle('present');
      $('#btn-present').classList.toggle('on', on);
      $('#btn-present').textContent = on ? 'Normal görünüm' : 'Sunum modu';
      try { localStorage.setItem('mgis.present', on ? '1' : '0'); } catch (_) {}
      setTimeout(() => map.invalidateSize(), 240);
    };
    try { if (localStorage.getItem('mgis.present') === '1') $('#btn-present').click(); } catch (_) {}

    // sekmeler
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
      document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
      document.querySelectorAll('.pane').forEach(p =>
        p.classList.toggle('active', p.id === t.dataset.pane));
      const sc = $('#left').querySelector('.panel-scroll');
      sc.scrollTop = 0; $('#to-top').hidden = true;
      // sekme değişince haritayı o sekmenin görünümüne al
      $('#sec-telemetry').hidden = t.dataset.pane !== 'p-ops';
      const want = { 'p-site': 'suit', 'p-market': 'share', 'p-ops': 'ops' }[t.dataset.pane];
      if (want && VIEWS[want]) setView(gridDrawn || want === 'ops' ? want : 'network');
    });

    const bind = (id, layer, after) => {
      const el = $(id);
      const sync = () => el.checked
        ? (!map.hasLayer(L_[layer]) && map.addLayer(L_[layer]))
        : map.removeLayer(L_[layer]);
      el.addEventListener('change', () => { sync(); if (el.checked && after) after(); });
      if (!el.checked) map.removeLayer(L_[layer]);
    };
    bind('#ly-migros', 'migros'); bind('#ly-comp', 'comp');
    bind('#ly-heat', 'heat'); bind('#ly-dc', 'dc');
    bind('#ly-vor', 'vor', () => !L_.vor.getLayers().length && drawVoronoi());
    bind('#ly-alloc', 'alloc', () => !L_.alloc.getLayers().length && drawAlloc());

    document.querySelectorAll('.mv-b').forEach(b =>
      b.onclick = () => setView(b.dataset.view));
    $('#btn-rescan').onclick = () => loadData(true);

    // uygunluk
    ['w1', 'w2', 'w3', 'w4'].forEach(id => {
      const el = $('#' + id), out = $('#' + id + 'v');
      el.addEventListener('input', () => {
        out.textContent = el.value;
        if (gridDrawn) { clearTimeout(el._t); el._t = setTimeout(() => runSuitability(true), 130); }
      });
    });
    $('#btn-suit').onclick = () => { runSuitability(); setView('suit'); };
    $('#btn-suit-off').onclick = () => {
      L_.grid.clearLayers(); L_.cands.clearLayers();
      $('#suit-out').hidden = true; gridDrawn = false;
      if (V3.ready()) V3.clearSurface();
    };
    $('#btn-export').onclick = exportGeoJSON;

    // kapsama boşlukları
    $('#gapkm').addEventListener('input', e => {
      const v = (+e.target.value / 10).toFixed(1);
      $('#gapv').textContent = v + ' km';
      const l = $o('#gap-km-l'); if (l) l.textContent = v;
    });
    $('#btn-gap').onclick = () => { runGaps(); setView('gaps'); };
    $('#btn-gap-off').onclick = () => { L_.gaps.clearLayers(); $('#gap-out').hidden = true; };

    $('#btn-val').onclick = () => runValidation();
    $('#btn-cal').onclick = runCalibration;

    // yatırım değerlendirme
    const finLbl = {
      'f-area':   v => v + ' m²',
      'f-anchor': v => v + ' mn ₺',
      'f-spm':    v => (+v).toLocaleString('tr-TR') + ' ₺',
      'f-margin': v => '%' + v,
      'f-rent':   v => (+v).toLocaleString('tr-TR') + ' ₺',
      'f-staff':  v => v,
      'f-sc':     v => (+v).toLocaleString('tr-TR') + ' ₺',
      'f-opex':   v => (+v).toLocaleString('tr-TR') + ' ₺',
      'f-capex':  v => (+v).toLocaleString('tr-TR') + ' ₺',
      'f-share':  v => '%' + v,
      'f-disc':   v => '%' + v
    };
    Object.keys(finLbl).forEach(id => {
      const el = $('#' + id), out = $('#' + id + '-v');
      el.addEventListener('input', () => {
        out.textContent = finLbl[id](el.value);
        if (FIN_RESULTS.length) { clearTimeout(el._t); el._t = setTimeout(runFinance, 260); }
      });
    });
    $('#btn-fin').onclick = runFinance;
    $('#btn-rec').onclick = runRecommendations;
    $('#wide').addEventListener('input', e => {
      $('#wide-v').textContent = '%' + e.target.value;
      if (!$('#comp-out').hidden) { clearTimeout(e.target._t); e.target._t = setTimeout(runCompetition, 240); }
    });
    $('#btn-comp').onclick = () => { runCompetition(); setView('share'); };

    // Huff
    $('#beta').addEventListener('input', e => {
      $('#beta-v').textContent = (+e.target.value / 10).toFixed(1);
      if (huffDrawn) { clearTimeout(e.target._t); e.target._t = setTimeout(runCompetition, 240); }
    });

    // duyarlılık
    $('#runs').addEventListener('input', e => $('#runs-v').textContent = e.target.value);
    $('#btn-sens').onclick = runSensitivity;

    // senaryo
    $('#btn-scn').onclick = () => {
      const on = clickMode !== 'scenario';
      clickMode = on ? 'scenario' : 'order';
      $('#btn-scn').textContent = on ? 'Mağaza açma modu — AÇIK' : 'Mağaza açma modu — kapalı';
      $('#btn-scn').classList.toggle('live', on);
      const sh = $o('#scn-hint'); if (sh) sh.hidden = !on;
      if (on) { $('#btn-iso').classList.remove('live'); $('#btn-iso').textContent = 'İzokron modu — kapalı'; const x = $o('#iso-hint'); if (x) x.hidden = true; }
      showTip(on ? 'haritaya tıkla → oraya sanal Migros aç' : 'haritaya tıkla → sipariş oluştur', on);
    };
    $('#btn-scn-clear').onclick = clearScenario;

    // izokron
    document.querySelectorAll('[data-iso]').forEach(b => b.onclick = () => {
      document.querySelectorAll('[data-iso]').forEach(x => x.classList.toggle('active', x === b));
      isoCosting = b.dataset.iso;
    });
    $('#btn-iso').onclick = () => {
      const on = clickMode !== 'iso';
      clickMode = on ? 'iso' : 'order';
      $('#btn-iso').textContent = on ? 'İzokron modu — AÇIK' : 'İzokron modu — kapalı';
      $('#btn-iso').classList.toggle('live', on);
      const ih = $o('#iso-hint'); if (ih) ih.hidden = !on;
      if (on) { $('#btn-scn').classList.remove('live'); $('#btn-scn').textContent = 'Mağaza açma modu — kapalı'; const x = $o('#scn-hint'); if (x) x.hidden = true; }
      showTip(on ? 'bir Migros mağazasına tıkla → 5/10/15 dk erişim alanı' : 'haritaya tıkla → sipariş oluştur', on);
    };
    $('#btn-iso-clear').onclick = () => {
      L_.iso.clearLayers(); $('#iso-out').hidden = true;
      if (V3.ready()) V3.setIso([]);
    };

    // simülasyon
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
    $('#batch').onchange = e => opts.batch = e.target.checked;
    $('#traffic').onchange = e => opts.traffic = e.target.checked;
    $('#rate').addEventListener('input', e => {
      opts.rate = +e.target.value; $('#rate-v').textContent = RATE_LBL[opts.rate];
    });
    $('#btn-sim').onclick = () => {
      const on = S.isRunning() ? S.stopFlow() : S.startFlow();
      if (on) setView('ops');
      $('#btn-sim').textContent = on ? 'Akışı durdur' : 'Akışı başlat';
      $('#btn-sim').classList.toggle('live', !!on);
    };
    $('#btn-order').onclick = () => S.addOrder(S.randomDest());
    $('#btn-clear').onclick = () => {
      S.reset();
      $('#btn-sim').textContent = 'Akışı başlat'; $('#btn-sim').classList.remove('live');
    };

    // filo
    $('#frate').addEventListener('input', e => $('#frate-v').textContent = e.target.value);
    $('#fsla').addEventListener('input', e => $('#fsla-v').textContent = e.target.value + ' dk');
    $('#btn-fleet').onclick = runFleet;

    // zaman makinesi
    $('#tm-slider').addEventListener('input', e => { opts.hour = +e.target.value; tmApply(); });
    $('#tm-play').onclick = tmToggle;
    $('#tm-now').onclick = () => {
      if (tmPlay) tmToggle();
      opts.hour = -1; $('#tm-slider').value = -1; tmApply();
    };

    // 3D
    $('#btn-3d').onclick = toggle3D;

    // paneller
    const setPanel = (side, hidden) => {
      const p = $('#' + side), t = $('#toggle-' + side);
      p.classList.toggle('hide', hidden);
      t.classList.toggle('off', hidden);
      $('#mapwrap').classList.toggle(side === 'left' ? 'l-hide' : 'r-hide', hidden);
      t.textContent = side === 'left' ? (hidden ? '\u203a' : '\u2039')
                                      : (hidden ? '\u2039' : '\u203a');
      setTimeout(() => map.invalidateSize(), 320);
    };
    $('#toggle-left').onclick  = () => setPanel('left',  !$('#left').classList.contains('hide'));
    $('#toggle-right').onclick = () => setPanel('right', !$('#right').classList.contains('hide'));

    // Dar ekranda paneller haritanin ustune biner: sag panel kapali baslar,
    // cok darsa sol panel de kapanir ki harita gorunur kalsin.
    const fitPanels = () => {
      const w = innerWidth;
      setPanel('right', w <= 980);
      setPanel('left', w <= 620);
    };
    fitPanels();
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(fitPanels, 200); });

    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea')) return;
      const k = e.key.toLowerCase();
      if (k === 's') $('#btn-sim').click();
      if (k === 'o') $('#btn-order').click();
      if (k === 'a') $('#btn-suit').click();
      if (k === 'h') $('#btn-huff').click();
      if (k === 'd') $('#btn-3d').click();
      if (k === 'r' && V3.isVisible()) V3.toggleSpin();
    });
  }

  /* ═══════════ ÜRÜN KABUĞU ═══════════ */

  /* Üst bardaki tek durum göstergesi — dört ayrı LED yerine özet */
  function syncStatus() {
    const f = ['osm', 'osrm', 'iso', 'meteo'].map(k => $o('#feed-' + k)?.className || '');
    const err = f.filter(c => c.includes('err')).length;
    const warn = f.filter(c => c.includes('warn')).length;
    const on = f.filter(c => c.includes(' on') || c.endsWith('on')).length;
    const el = $('#tb-status'), t = $('#tb-status-t');
    if (err >= 2) { el.className = 'tb-status err'; t.textContent = 'veri kaynakları sınırlı'; }
    else if (warn || err) { el.className = 'tb-status warn'; t.textContent = 'kısmen çevrimdışı'; }
    else if (on >= 2) { el.className = 'tb-status ok'; t.textContent = 'canlı veri bağlı'; }
    else { el.className = 'tb-status'; t.textContent = 'bağlanıyor…'; }
  }

  /* Sağ panel — veri kalitesi künyesi */
  function renderDataQuality() {
    const M = C.MIGROS_FY2025;
    const mah = AN.mahalle ? AN.mahalle() : [];
    const meta = window.IZ_META || {};
    const poi = Object.values(window.POI || {}).reduce((a, b) => a + b.length, 0);
    const mig = STORES.filter(s => s.chain === 'migros').length;
    const row = (l, v, s) => `<div class="dq-r"><span>${l}${s ? `<small>${s}</small>` : ''}</span><b>${v}</b></div>`;
    $('#dq').innerHTML =
      row('Mahalle nüfusu', NUM(meta.pop || 0), `${meta.matched || 0} mahalle · kapsama %${meta.coverage || 0}`) +
      row('Perakende noktası', STORES.length, `${mig} Migros · ${STORES.length - mig} rakip`) +
      row('POI yoğunluk verisi', NUM(poi), 'durak, otopark, okul, eczane, alkol…') +
      row('Semt pazarı', (AN.pazar ? AN.pazar().length : 0), 'İZBB açık verisi') +
      row('Finansal çapa', NUM(M.revPerStore / 1e6) + ' mn ₺', 'Migros 2025 raporu · mağaza başına');
  }

  /* Sağ panel — analiz özeti */
  function renderSummary(top) {
    const b = $('#summary-b');
    if (!top) {
      b.innerHTML = `<p class="empty">Analiz çalıştırılmadı.</p>
        <button class="btn btn-prim" id="sum-run" type="button">Şube önerilerini hesapla</button>`;
      $o('#sum-run') && ($o('#sum-run').onclick = () => {
        document.querySelector('.tab[data-pane="p-site"]')?.click();
        $('#btn-rec').click();
      });
      return;
    }
    b.innerHTML = `<div class="sum-card">
      <div class="sum-t">ÖNERİLEN SAHA</div>
      <div class="sum-v">${placeName(top.r.site)}</div>
      <div class="sum-r"><span>Başarı skoru</span><b>%${top.s.score.toFixed(0)}</b></div>
      <div class="sum-r"><span>Yıllık net kâr</span><b>${TL(top.r.ebitda)}</b></div>
      <div class="sum-r"><span>Geri ödeme</span><b>${top.r.payback === Infinity ? '—' : fmt(top.r.payback) + ' yıl'}</b></div>
      <div class="sum-r"><span>Yamyamlaşma</span><b>%${top.r.cannibPct.toFixed(0)}</b></div>
      <div class="sum-when">${new Date().toLocaleString('tr-TR')} · ${FIN_RESULTS.length} aday değerlendirildi</div>
    </div>`;
  }

  /* ═══════════ BAŞLAT ═══════════ */
  function start() {
    initMap(); drawDCs(); wire(); tmApply(); setView('network');

    S.init({
      map, layer: L_, log: U.log, opts,
      onUpdate: throttle(() => { U.telemetry(); refreshView(); if (V3.isVisible()) V3.syncSim(S); }, 220),
      get stores() { return STORES; }
    });

    renderSummary(null); syncStatus();
    U.log('sistem başlatıldı · v2 · Huff · doğrulama · izokron · 3D', 'ok');
    loadData(false); loadWeather(); pingOSRM();
    setInterval(loadWeather, 10 * 60 * 1000);
    setInterval(() => { if (V3.isVisible()) V3.syncSim(S); }, 110);
    showTip('haritaya tıkla → sipariş · S akış · A uygunluk · H Huff · D 3D');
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
