/* ═══ UYGULAMA — harita, katmanlar, modeller, olaylar ═══ */
(function () {
  const C = window.CFG, A = window.API, AN = window.ANALYSIS, M = window.MODELS,
        V3 = window.VIEW3D, U = window.UI;
  const $ = U.$;
  const $o = s => document.querySelector(s);          // olmayabilir
  const setHTML = (s, html) => { const e = $o(s); if (e) { e.innerHTML = html; e.hidden = false; } };
  const hide = s => { const e = $o(s); if (e) e.hidden = true; };

  let map, STORES = [], SRC = {}, weather = null;
  let gridDrawn = false, huffDrawn = false;
  let clickMode = 'order';            // order | iso | scenario
  /* Canvas ile çizilen işaretçilerde stopPropagation haritanın kendi
     tıklamasını durdurmuyor: önce mağaza paneli açılıyor, hemen ardından
     harita tıklaması üstüne yazıyordu. Zaman damgası ikisini ayırır. */
  let lastMarkerClick = 0;
  let isoCosting = 'auto';
  const VIRTUAL = [];                 // senaryo mağazaları
  const L_ = {};
  const canvas = L.canvas({ padding: .4 });

  /* OSM, Nominatim ve belediye verisindeki adlar üçüncü taraf içeriktir
     ve doğrudan innerHTML'e yazılıyordu. Bir mağaza adının içine HTML
     konursa sayfada çalışırdı. Dışarıdan gelen her metin kaçırılır. */
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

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
      /* Telif bilgisi dar ekranda iki satıra taşıp haritayı kapatıyordu.
         Kısa biçim her yerde görünür kalır, tamamı "Veri künyesi"nde. */
      attribution:
        '<span class="atr-full">Altlık: Esri · HERE · Garmin · ' +
        '&copy; OpenStreetMap katkıcıları · POI: OSM/Overpass (ODbL) · ' +
        'Rota: OSRM · İzokron: Valhalla · Hava: Open-Meteo</span>' +
        '<span class="atr-short">&copy; OpenStreetMap · Esri · ' +
        '<a href="#" id="atr-more">kaynaklar</a></span>',
      maxZoom: 18, maxNativeZoom: 16
    }).addTo(map);

    ['grid', 'huff', 'gaps', 'iso', 'vor', 'alloc', 'heat', 'comp', 'migros',
     'dc', 'cands', 'labels', 'lead', 'robust', 'virtual']
      .forEach(k => { L_[k] = L.layerGroup(); L_[k].addTo(map); });

    L.tileLayer(ESRI + 'World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, maxNativeZoom: 16, opacity: .9, pane: 'shadowPane'
    }).addTo(map);

    map.on('mousemove', e =>
      $('#hud-coord').textContent = `${e.latlng.lat.toFixed(4)} N · ${e.latlng.lng.toFixed(4)} E`);
    map.on('zoomend', () => {
      $('#hud-zoom').textContent = 'z' + map.getZoom();
      document.body.classList.toggle('far', map.getZoom() < 13);
    });
    map.on('click', e => handleClick(e.latlng));
  }

  /* Katman tıklaması: normal modda bilgi penceresi açar, izokron veya
     senaryo modundayken tıklamayı o moda yönlendirir — analiz yüzeyleri
     haritanın tıklamasını yutmaz. */
  function bindInfo(layer, html, altHandler) {
    layer.on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (clickMode === 'order') {
        /* Analiz yüzeyleri (uygunluk, pazar payı, baskın zincir, hizmet
           açığı) dikdörtgen hücrelerden oluşur ve bütün haritayı kaplar.
           Kendi balonlarını açtıklarında tıklamayı yutuyorlardı: analizden
           sonra haritada nereye tıklanırsa tıklansın küçük bir balon
           çıkıyor, sağ panel ilk adayda takılı kalıyordu.
           Artık tıklamayı ana işleyiciye devrediyorlar: mağazaysa mağaza
           raporu, boş noktaysa oraya açmanın analizi panele gelir.
           Hücrenin değişkenleri panelde ayrıca gösteriliyor. */
        if (layer instanceof L.Rectangle) { handleClick(e.latlng); return; }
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
      hideTip();
      if (Date.now() - lastMarkerClick < 350) return;
      /* Canvas ile çizilen daireler tıklamayı güvenilir yakalamıyor.
         Ekranda ~16 piksel içinde mağaza varsa o mağaza kastedilmiştir;
         bu aynı zamanda kullanıcıya nokta atışı tıklama zorunluluğu
         getirmez. */
      const near = nearestStoreOnScreen(latlng, 16);
      if (near) inspectStore(near); else inspectPoint(latlng);
    }
  }

  /* Tıklanan noktaya ekran üzerinde en yakın mağaza (piksel toleransıyla) */
  function nearestStoreOnScreen(latlng, tolPx) {
    if (!STORES.length) return null;
    const p0 = map.latLngToContainerPoint(latlng);
    let best = null, bd = Infinity;
    for (const s of STORES) {
      const p = map.latLngToContainerPoint([s.lat, s.lon]);
      const d = Math.hypot(p.x - p0.x, p.y - p0.y);
      // kendi mağazalarımız biraz daha büyük çizildiği için önceliklidir
      const t = s.chain === 'migros' ? tolPx : tolPx * 0.7;
      if (d <= t && d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /* Haritada herhangi bir noktaya tıklanınca orası aday saha gibi
     değerlendirilir — listedeki 30 adayla sınırlı kalmamak için. */
  let POINT_MARK = null;
  async function inspectPoint(latlng) {
    if (!STORES.length || !AN.grid().length) return;
    const site = { lat: latlng.lat, lon: latlng.lng };
    const p = finParams(), wide = wideShare();
    U.log(`nokta değerlendiriliyor: ${site.lat.toFixed(4)}, ${site.lon.toFixed(4)}`, 'inf');
    let r;
    try { r = M.appraiseBest(STORES, site, p, 2.0, wide); }
    catch (err) { U.log('nokta değerlendirilemedi: ' + err.message, 'wr'); return; }
    const cell = AN.nearestCell(site.lat, site.lon);
    const s = successScore(r, cell);
    if (POINT_MARK) map.removeLayer(POINT_MARK);
    POINT_MARK = L.marker([site.lat, site.lon], {
      icon: L.divIcon({ className: '', iconSize: [26, 26],
        html: '<div class="pin-point"></div>' }), zIndexOffset: 1000
    }).addTo(map);
    showAdHoc({ r, s, cell });
    openRight();
  }

  /* Mevcut bir mağazaya tıklanınca: "buraya açsak" değil, "burası ne
     kazanıyor". Rakip mağazada ise zincirin oradaki durumu. */
  function inspectStore(s) {
    if (!STORES.length || !AN.grid().length) return;
    if (POINT_MARK) { map.removeLayer(POINT_MARK); POINT_MARK = null; }
    if (s.chain === 'migros') {
      let rep;
      try { rep = M.storeReport(STORES, s, finParams(), 2.0, wideShare(), finParams().targetShare); }
      catch (err) { U.log('mağaza raporu alınamadı: ' + err.message, 'wr'); return; }
      showStore(rep);
    } else {
      showRival(s);
    }
    openRight();
  }

  /* Sağ panel kapalıysa açar — tıklamanın sonucu görünmeden kalmasın. */
  function openRight() {
    const p = $('#right');
    if (!p || !p.classList.contains('hide')) return;
    $('#toggle-right').click();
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
  const THEMATIC = ['grid', 'huff', 'gaps', 'lead'];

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
      legend: () => ramp('Migros pazar payı', AN.rampDiv, ['rakip güçlü', 'Migros güçlü'])
    },
    lead: {
      t: 'Baskın zincir',
      sub: () => 'her hücrede en yüksek paya sahip zincir',
      layers: ['lead'],
      run: () => drawLeader(),
      legend: () => Object.keys(C.CHAINS).map(k => {
        const ch = C.CHAINS[k];
        return `<div class="lg-r"><i style="background:${ch.color}"></i>${ch.label}</div>`;
      }).join('')
    },
    gaps: {
      t: 'Hizmet açığı',
      sub: () => L_.gaps.getLayers().length
        ? `${L_.gaps.getLayers().length} hücrede açık` : 'henüz hesaplanmadı',
      layers: ['gaps'],
      run: () => { if (!L_.gaps.getLayers().length) runGaps(); },
      legend: () => swatches('Hizmet açığı', [['#D1495B', 'nüfuslu ama en yakın Migros eşikten uzak']])
    },
  };

  function ramp(title, fn, ends, note) {
    const stops = Array.from({ length: 24 }, (_, i) => fn(i / 23)).join(',');
    return `<div class="lg-t">${title}</div>
      <div class="lg-ramp" style="background:linear-gradient(90deg,${stops})"></div>
      <div class="lg-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>
      `;
  }
  function swatches(title, rows, note) {
    return `<div class="lg-t">${title}</div>` +
      rows.map(([c, l]) => `<div class="lg-r"><i style="background:${c}"></i>${l}</div>`).join('') +
      '';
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
        renderer: canvas, radius: own ? 6 : 3.2,
        color: own ? '#FFC9A3' : col, weight: own ? 1.2 : .9,
        fillColor: col, fillOpacity: own ? .92 : .62
      });
      mk.on('click', ev => {
        if (clickMode !== 'order') return;
        lastMarkerClick = Date.now();
        L.DomEvent.stopPropagation(ev);
        inspectStore(s);
      });
      /* Balon kaldırıldı: tıklayınca sağ panel aynı bilgiyi ve fazlasını
         gösteriyor, balon ise haritanın yarısını kapatıyordu. İzokron ve
         senaryo modları tıklamayı kendi işlerine yönlendirmeye devam eder. */
      if (own) mk.on('click', e => {
        if (clickMode === 'iso') { L.DomEvent.stopPropagation(e); runIsochrone(s); }
      });
      if (own) {
        const f = C.formatOfName(s.name);
        if (f) mk.bindTooltip(f, { permanent: true, direction: 'right',
                                   className: 'fmt-badge', offset: [6, 0] });
      }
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
        `<div class="pp-t">${esc(d.n)}</div>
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
        `<div class="pp-t">${esc(f.properties.name || 'Migros')}</div>
         <div class="pp-r"><span>etki alanı</span><b>${(GEOM.area(f) / 1e6).toFixed(1)} km²</b></div>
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
          html: `<span class="plabel${i < 3 ? ' top' : ''}">${esc(g.place.n)}</span>` })
      }).addTo(L_.labels);
    });
  }

  /* Her hücreyi en yüksek paya sahip zincirin marka rengiyle boyar */
  function drawLeader() {
    const beta = +$('#beta').value / 10;
    const k = M.sinkFor(STORES, beta, wideShare(), finParams().targetShare);
    const r = M.huff(STORES, beta, wideShare(), k);
    L_.lead.clearLayers();
    for (const c of AN.grid()) {
      if (!c.land || !c.leadChain) continue;
      const ch = C.CHAINS[c.leadChain] || {};
      bindInfo(L.rectangle(c.bounds, { renderer: canvas, stroke: false,
        fillColor: ch.color || '#7E8894', fillOpacity: .18 + (c.leadShare || 0) * .6 }),
        `<div class="pp-t">${esc(c.place ? c.place.n : 'Hücre')}</div>` +
        (c.chainShares || []).slice(0, 5).map(x =>
          `<div class="pp-r"><span>${(C.CHAINS[x.chain] || {}).label || x.chain}</span>` +
          `<b>%${(x.share * 100).toFixed(1)}</b></div>`).join('')
      ).addTo(L_.lead);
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
      ).on('click', () => { if (SCORED[i]) showInspector(i); }).addTo(L_.cands);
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
    if (V3.ready()) V3.setSurface(surf, AN.ramp);

    drawPlaceLabels();
    const top = AN.candidates(8, 2.5);
    drawCandidates(top);
    if (V3.ready()) V3.setCands(top);

    $('#suit-out').hidden = false;
    $('#suit-list').innerHTML = top.map((c, i) =>
      `<li data-lat="${c.lat}" data-lon="${c.lon}" data-scn="1">
         <span class="rk">${i + 1}</span>
         <span class="nm">${esc(placeName(c))}</span>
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
        <div class="cal-list">
          ${list.map(x => `<div class="cal-r"><span>${x.label}</span>
             <i><b class="${x.v >= 0 ? '' : 'neg'}"
                style="width:${Math.min(100, Math.abs(x.v) * 3.2).toFixed(0)}%"></b></i>
             <u class="${x.v >= 0 ? '' : 'neg'}">${sign(x.v)}</u></div>`).join('')}
        </div>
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
    if (V3.ready()) V3.setSurface(surf, HUFF_RAMP);

    setHTML('#huff-kpi',
      `β = <b>${beta.toFixed(1)}</b> · <u>${r.cells}</u> hücre · ` +
      `seçim kümesi <u>${STORES.length + VIRTUAL.length}</u> mağaza<br>` +
      `nüfus ağırlıklı <b>Migros pazar payı: %${(r.share * 100).toFixed(1)}</b>`);
    const capSum = r.ranked.reduce((a, b) => a + b.capture, 0) || 1;
    setHTML('#huff-list', r.ranked.slice(0, 10).map((x, i) =>
      `<li data-lat="${x.store.lat}" data-lon="${x.store.lon}">
         <span class="rk">${i + 1}</span>
         <span class="nm">${esc(storeLabel(x.store))}</span>
         <span class="sc">%${(x.capture / capSum * 100).toFixed(1)}</span></li>`).join(''));
    $o('#huff-list')?.querySelectorAll('li').forEach(li => li.onclick = () =>
      map.flyTo([+li.dataset.lat, +li.dataset.lon], 14, { duration: .9 }));

    huffDrawn = true;
    U.log(`Huff çözüldü (${Math.round(performance.now() - t0)} ms) · β=${beta.toFixed(1)} · ` +
          `Migros pazar payı <b>%${(r.share * 100).toFixed(1)}</b> · ` +
          `lider: ${esc(r.ranked[0] ? storeLabel(r.ranked[0].store) : '—')}`, 'hi');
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
         <span class="nm">${esc(placeName(x.cell))}</span>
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
  /* Karar rozetinin rengi — appraise'in verdiği karar sınıfı ile skor
     bandının sınıfı farklı adlandırılmıştı; kahramanda "GÜÇLÜ", panelde
     "DEĞERLENDİR" yazıp çelişkili görünüyordu. Artık ikisi de kararı
     gösteriyor, skor ayrıca sayı olarak duruyor. */
  const VC = { go: 'go', maybe: 'q', no: 'wr' };

  function successScore(r, cell) {
    /* Sayı olmayan hiçbir şey skora sızmamalı: ağırlıklar henüz
       uygulanmamışsa cell.score tanımsız olur ve skor NaN çıkardı. */
    const clamp = v => Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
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
    /* Canlı sunumda hız önemli: 30 saha / 1,5 km. Aday sayısını düşürmek
       kapsamı daraltmıyor, çünkü haritada herhangi bir noktaya tıklayıp
       orayı tek tek değerlendirmek mümkün. */
    const pool = AN.candidates(30, 1.5);
    /* Her saha kendi en kârlı büyüklüğünde değerlendirilir. Sabit alanla
       çalışınca talebi yüksek sahaların hepsi kapasite tavanına dayanıp
       aynı kârı gösteriyordu. */
    const all = await M.appraiseAll(STORES, pool, p, beta,
      f => step(.4 + f * .55), wideShare(), true);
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
    /* Sıralama YARATILAN DEĞERE (10 yıllık NPV) göre. Başarı skoruna göre
       sıralamak, her saha kendi en kârlı büyüklüğünde değerlendirildikten
       sonra yanıltıcı oluyordu: küçük ve sermaye verimi yüksek bir saha
       birinci çıkıp, iki katı kâr eden büyük sahanın üstünde görünüyordu.
       Skor kalite rozeti olarak kalıyor. */
    const scored = res.map(r => ({ r, s: successScore(r, cellOf(r)) }))
                      .sort((a, b) => b.r.npv - a.r.npv);

    step(1);
    prog.hidden = true; btn.disabled = false;
    $('#rec-empty').hidden = true;
    $('#rec-out').hidden = false;

    const top = scored[0];
    const rows = scored.map((x, i) => `
      <li class="rec-row" data-i="${i}">
        <span class="rk">${i + 1}</span>
        <span class="nm">${esc(placeName(x.r.site))}<small>${esc(x.r.district)}</small></span>
        <span class="rec-sc ${x.s.band[1]}">%${x.s.score.toFixed(0)}</span>
        <span class="rec-pf">${TL(x.r.ebitda)}<small>${x.r.area ? C.formatFor(x.r.area).n + ' · ' + NUM(x.r.area) + ' m²' : 'yıllık'}</small></span>
      </li>`).join('');

    $('#rec-out').innerHTML = `
      <div class="rec-hero ${top.s.band[1]}">
        <div class="rec-hl">EN İYİ SAHA</div>
        <div class="rec-loc">${esc(placeName(top.r.site))}</div>
        <div class="rec-coord">${esc(top.r.district)} · ${top.r.site.lat.toFixed(4)}, ${top.r.site.lon.toFixed(4)}</div>
        <div class="rec-ring">
          <div class="rec-pct"><b>%${top.s.score.toFixed(0)}</b><span>başarı skoru</span></div>
          <div class="rec-band ${VC[top.r.verdict[1]] || 'q'}">${esc(top.r.verdict[0])}</div>
        </div>
        <div class="rec-kpis">
          <div><b>${TL(top.r.ebitda)}</b><span>yıllık net kâr</span></div>
          <div><b>${top.r.payback === Infinity ? '—' : fmt(top.r.payback) + ' yıl'}</b><span>geri ödeme</span></div>
          <div><b>${top.r.irr == null ? '—' : '%' + top.r.irr.toFixed(0)}</b><span>IRR</span></div>
          <div><b>${NUM(top.r.net)}</b><span>net yeni müşteri</span></div>
          ${top.r.area ? `<div><b>${esc(C.formatFor(top.r.area).n)}</b><span>${NUM(top.r.area)} m² önerilen</span></div>` : ''}
        </div>
        <div class="rec-parts">
          ${top.s.parts.map(p2 => `<div class="rec-part"><span>${p2.k}</span>
             <i><b style="width:${(p2.v * 100).toFixed(0)}%"></b></i>
             <u>%${(p2.v * 100).toFixed(0)}</u></div>`).join('')}
        </div>
      </div>
      <div class="fin-lh">Tüm aday sahalar · yaratılan değere göre</div>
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
      showInspector(+li.dataset.i);
    });
    $('#rec-detail').onclick = () => {
      const dr = $o('#dr-fin');
      if (dr) { dr.open = true; dr.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      if ($o('#fin-out')?.hidden !== false) runFinance();
    };
    $('#rec-export').onclick = exportGeoJSON;

    setView('suit');
    SCORED = scored;
    showInspector(0);
    document.querySelectorAll('.step').forEach((s, i) => {
      s.classList.toggle('done', i < 2); s.classList.toggle('active', i === 2);
    });
    map.flyTo([top.r.site.lat, top.r.site.lon], 12.5, { duration: 1.1 });
    U.log(`öneriler hazır · en iyi saha <b>${top.r.district}</b> · başarı ` +
          `<b>%${top.s.score.toFixed(0)}</b> (${top.r.verdict[0]}) · yıllık net kâr ` +
          `<b>${TL(top.r.ebitda)}</b> · geri ödeme ` +
          `${top.r.payback === Infinity ? '—' : fmt(top.r.payback) + ' yıl'}`, 'ok');
  }

  /* ═══════════ 09 · RAKİP KONUMLANDIRMA ═══════════ */
  const wideShare = () => +$('#wide').value / 100;

  function runCompetition() {
    const beta = +$('#beta').value / 10;
    const w = wideShare(), tgt = finParams().targetShare;
    /* Modellenmeyen perakende hesaba katılmadan (sink = 0) çalıştırılıyordu;
       bu, Migros'un payını da bütün zincirlerin payını da şişiriyordu. */
    const kB = M.sinkFor(STORES, beta, 0, tgt);
    const kS = M.sinkFor(STORES, beta, w, tgt);
    const basic = M.huff(STORES, beta, 0, kB);       // tek sepet
    const seg   = M.huff(STORES, beta, w, kS);       // iki sepet

    const mB = basic.chains.find(c => c.chain === 'migros');
    const mS = seg.chains.find(c => c.chain === 'migros');
    const lift = (mS.share - mB.share) * 100;

    const bar = (c, ref) => {
      const cc = C.CHAINS[c.chain] || { label: c.chain, color: '#7E8894' };
      const d = ref ? (c.share - (ref.find(x => x.chain === c.chain)?.share || 0)) * 100 : null;
      return `<div class="cmp-r">
        <span class="cmp-n"><b class="chip" style="background:${cc.color};color:${cc.ink || '#fff'}">${cc.short || cc.label}</b></span>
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
    if (V3.ready()) V3.setSurface(surf, AN.rampDiv);
    huffDrawn = true;

    hide('#comp-empty');
    $('#comp-out').hidden = false;
    $('#comp-out').innerHTML = `
      <div class="cmp-hero">
        <div><b>%${(mB.share * 100).toFixed(1)}</b><span>tüm zincirlere karşı</span></div>
        <div class="cmp-arrow">→</div>
        <div><b class="ok">%${(mS.share * 100).toFixed(1)}</b><span>alkol ve geniş ürün dahil</span></div>
        <div class="cmp-lift ok">+${lift.toFixed(1)} puan</div>
      </div>
      <div class="fin-sec">Tüm zincirler rakip</div>
      ${basic.chains.map(c => bar(c)).join('')}
      <div class="fin-sec">Alkol ve geniş ürün dahil</div>
      ${seg.chains.map(c => bar(c, basic.chains)).join('')}
      <div class="fin-sec">Model kendini sınıyor</div>
      ${chainCheck()}`;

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
        <span class="nm">${esc(r.district)} · ${r.site.lat.toFixed(3)}, ${r.site.lon.toFixed(3)}</span>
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
      <ol class="suit-list fin-list">${rows}</ol>`;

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
      <div class="fin-ct">${esc(placeName(r.site))}<small>${esc(r.district)} · ${r.site.lat.toFixed(4)}, ${r.site.lon.toFixed(4)}</small></div>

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

  /* İkinci kendi kendini sınama: modelin beş zincir arasında ürettiği
     pazar payı, zincirlerin YAYIMLADIĞI ciro paylarına yakın mı?

     Bu bir hedef değil, bağımsız bir kontrol: paylar yayımlanan ciroya
     göre AYARLANMIYOR; yalnızca mağaza sayılarından türeyen kapsama
     düzeltmesi uygulanıyor. İkisinin tutması, düzeltmenin doğru yönde
     olduğunu gösterir. */
  function chainCheck() {
    const k = M.sinkFor(STORES, 2.0, wideShare(), finParams().targetShare);
    const h = M.huff(STORES, 2.0, wideShare(), k);
    const F = C.CHAINS_FY2025;
    let rt = 0; for (const n in F) rt += F[n].rev;
    const rows = h.chains.map(x => {
      const c = C.CHAINS[x.chain] || { label: x.chain, color: '#888' };
      const pub = F[x.chain] ? F[x.chain].rev / rt * 100 : 0;
      const mine = x.share * 100;
      const d = mine - pub;
      return `<div class="cc-r">
        <span class="cc-n"><b class="chip" style="background:${c.color};color:${c.ink || '#fff'}">${esc(c.short || c.label)}</b></span>
        <span class="cc-v">%${mine.toFixed(1)}</span>
        <span class="cc-s">yayımlanan %${pub.toFixed(1)}</span>
        <span class="cc-d ${Math.abs(d) <= 7 ? 'ok' : 'wr'}">${d > 0 ? '+' : ''}${d.toFixed(1)}</span>
      </div>`;
    }).join('');
    const err = h.chains.reduce((s, x) => {
      const pub = F[x.chain] ? F[x.chain].rev / rt * 100 : 0;
      return s + Math.abs(x.share * 100 - pub);
    }, 0) / h.chains.length;
    return `<div class="ccheck">
      <div class="cc-t">Model pazar payı · yayımlanan ciro payı</div>
      ${rows}
      <div class="cc-f ${err <= 7 ? 'ok' : 'wr'}">ortalama sapma ${err.toFixed(1)} puan —
        paylar yayımlanan ciroya göre ayarlanmadı, yalnızca mağaza
        sayılarından gelen kapsama düzeltmesi uygulandı</div>
    </div>`;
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
       </svg>`;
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
    }).bindPopup(`<div class="pp-t">${esc(v.name)}</div>
      <div class="pp-r"><span>durum</span><b>senaryo — sanal mağaza</b></div>`).addTo(L_.virtual);
    if (V3.ready()) V3.setVirtual(VIRTUAL);
    U.log(`senaryo: <b>${esc(v.name)}</b> eklendi (${v.lat.toFixed(4)}, ${v.lon.toFixed(4)})`, 'hi');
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
      r.gains.map(g => `<div class="scn-g"><span>${esc(g.store.name)}</span>
          <b>%${(g.capture / (r.captureAfter || 1) * 100).toFixed(1)}</b></div>`).join('') +
      (r.losers.length
        ? `<div class="scn-sub warn">Yamyamlaşma — en çok pay kaybeden mevcut mağazalar</div>` +
          r.losers.slice(0, 5).map(l => `<div class="scn-g">
             <span>${esc(storeLabel(l.store))}</span>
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
    U.log(`izokron isteniyor: ${esc(store.name)} · ${esc(isoCosting)}`, 'inf');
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
          `<div class="pp-t">${esc(store.name)}</div>
           <div class="pp-r"><span>erişim süresi</span><b>${t} dakika</b></div>
           <div class="pp-r"><span>alan</span><b>${(GEOM.area(f) / 1e6).toFixed(1)} km²</b></div>
           <div class="pp-r"><span>mod</span><b>${isoCosting}</b></div>`
        ).addTo(L_.iso);
      });
      if (V3.ready()) V3.setIso(feats);

      const areas = j.features.map(f => ({ t: f.properties.contour, a: GEOM.area(f) / 1e6 }))
                              .sort((a, b) => a.t - b.t);
      $('#iso-out').hidden = false;
      $('#iso-out').innerHTML = `<b>${esc(store.name)}</b><br>` +
        areas.map(x => `${x.t} dk erişim → <u>${x.a.toFixed(1)} km²</u>`).join('<br>');
      U.feed('iso', 'on'); syncStatus();
      U.log(`izokron çizildi · ${areas.map(x => `${x.t}dk=${x.a.toFixed(0)}km²`).join(' · ')}`, 'ok');
    } catch (e) {
      U.feed('iso', 'err'); syncStatus();
      U.log('Valhalla izokron servisi yanıt vermedi — Voronoi katmanı yedek olarak kullanılabilir', 'er');
    }
  }

  /* ═══════════ FORMAT VE REKABET MANTIĞI ═══════════ */

  function renderBands() {
    const tot = C.FORMATS.reduce((s, f) => s + f.count, 0);
    $('#fmt-bands').innerHTML = C.FORMATS.map((f, i) => {
      const lo = i ? C.FORMATS[i - 1].max + 1 : 0;
      const hi = f.max > 1e8 ? '2.500+' : f.max.toLocaleString('tr-TR');
      return `<div class="band">
        <span class="band-n">${f.n}</span>
        <span class="band-a">${lo.toLocaleString('tr-TR')}–${hi} m²</span>
        <span class="band-b"><i style="width:${(f.count / tot * 100).toFixed(0)}%"></i></span>
        <span class="band-c">${f.count.toLocaleString('tr-TR')}</span>
        <small>${f.note}</small></div>`;
    }).join('');
  }

  async function runFormat() {
    if (!FIN_RESULTS.length) {
      showTip('önce "Şube aç" sekmesinde önerileri hesaplayın', true);
      return U.log('format analizi için önce şube önerileri gerekli', 'wr');
    }
    const btn = $('#btn-fmt'), prog = $('#fmt-prog');
    btn.disabled = true; prog.hidden = false;
    const step = f => prog.firstElementChild.style.width = (f * 100) + '%';
    U.log('format ve rekabet mantığı çözülüyor…', 'inf');

    const p = finParams(), beta = +$('#beta').value / 10, w = wideShare();

    // 1 · her aday için kârı en yükseğe çıkaran alan
    const rows = [];
    for (let i = 0; i < FIN_RESULTS.length; i++) {
      const r = FIN_RESULTS[i];
      const { best } = M.optimalArea(STORES, r.site, p, beta, w);
      rows.push({ r, best, fmt: C.formatFor(best.area) });
      step(i / FIN_RESULTS.length * 0.6);
      await new Promise(res => setTimeout(res, 0));
    }
    step(.65);
    await new Promise(res => setTimeout(res, 20));

    // 2 · Migros ve indirimcilerin yerleşim mantığı
    const cmp = M.compareSiting(STORES, 300);
    step(1); prog.hidden = true; btn.disabled = false;

    const bar = (v) => `<i><b class="${v >= 0 ? '' : 'neg'}"
        style="width:${Math.min(100, Math.abs(v) * 3.2).toFixed(0)}%"></b></i>`;
    const sg = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(0);

    $('#fmt-empty').hidden = true;
    $('#fmt-out').hidden = false;
    $('#fmt-out').innerHTML = `
      <div class="fin-lh">Aday sahalar · kârı en yükseğe çıkaran format</div>
      <ol class="suit-list fmt-list">
        ${rows.map((x, i) => `<li data-i="${i}">
          <span class="rk">${i + 1}</span>
          <span class="nm">${esc(placeName(x.r.site))}<small>${esc(x.fmt.note)}</small></span>
          <span class="fmt-f">${x.fmt.n}<small>${x.best.area.toLocaleString('tr-TR')} m²</small></span>
          <span class="rec-pf">${TL(x.best.npv)}<small>NPV</small></span>
        </li>`).join('')}
      </ol>

      <div class="fin-lh" style="margin-top:14px">Yerleşim mantığı · Migros vs sert indirimciler</div>
      <div class="cmp-auc">
        <span>Migros modeli <b>AUC ${cmp.migros.auc.toFixed(3)}</b> · ${cmp.migros.n} mağaza</span>
        <span>İndirimci modeli <b>AUC ${cmp.discount.auc.toFixed(3)}</b> · ${cmp.discount.n} mağaza</span>
      </div>
      <div class="cmp-tab">
        <div class="cmp-head"><span>Kriter</span><em>Migros</em><em>İndirimci</em><u>fark</u></div>
        ${cmp.diff.map(d => `<div class="cmp-row">
          <span>${d.label}</span>
          <em class="${d.migros >= 0 ? '' : 'neg'}">${sg(d.migros)}</em>
          <em class="${d.discount >= 0 ? '' : 'neg'}">${sg(d.discount)}</em>
          <u class="${Math.abs(d.gap) > 12 ? 'big' : ''}">${sg(d.gap)}</u>
        </div>`).join('')}
      </div>`;

    $('#fmt-out').querySelectorAll('.fmt-list li').forEach(li => li.onclick = () => {
      const x = rows[+li.dataset.i];
      map.flyTo([x.r.site.lat, x.r.site.lon], 14.5, { duration: .9 });
      showTip(`${placeName(x.r.site)} · ${x.fmt.n} · ${x.best.area.toLocaleString('tr-TR')} m²`, true);
    });

    const top3 = cmp.diff.slice(0, 3).map(d => `${d.label} ${sg(d.gap)}`).join(' · ');
    U.log(`format analizi · en iyi saha için <b>${rows[0].fmt.n}</b> ` +
          `(${rows[0].best.area.toLocaleString('tr-TR')} m²) · ` +
          `Migros ile indirimcinin en çok ayrıştığı kriterler: ${top3}`, 'hi');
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
    if (window.__CANDS) V3.setCands(window.__CANDS);
    if (huffDrawn) {
      const s = AN.grid().filter(x => x.land && x.huff != null && x.nPop >= 0.02)
                         .map(x => ({ bounds: x.bounds, value: x.huff }));
      V3.setSurface(s, HUFF_RAMP);
    } else if (gridDrawn) {
      const s = AN.grid().filter(x => x.land && x.nPop >= 0.04)
                         .map(x => ({ bounds: x.bounds, value: x.score }));
      V3.setSurface(s, AN.ramp);
    }
    // seçili ya da en iyi sahaya odaklan: 3D'nin anlamı orada
    const focus = (SCORED[0] && SCORED[0].r.site) || { lat: c.lat, lon: c.lng };
    V3.show([focus.lat, focus.lon ?? focus.lng], 15.2);
    $('#map3d').classList.add('on');
    btn.disabled = false; btn.classList.add('on'); btn.textContent = '3D AÇIK';
    U.log('3D görünüm açık · binalar ve analiz yüzeyi', 'ok');
    showTip('sağ tık + sürükle: döndür · R: otomatik dönüş', true);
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
    /* Ağırlıklar hep uygulanmış olsun: haritada bir noktaya tıklandığında
       talep bileşeni hazır gelsin diye yüzey çizilmese de skor hesaplanır. */
    AN.score(weights());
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
        `canlı bağlantı <b>${esc(live.host)}</b> · ${live.stores.length} kayıt, ` +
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
    $o('#btn-data2') && ($o('#btn-data2').onclick = () => { md.hidden = false; });
    $('#md-close').onclick = () => { md.hidden = true; };
    md.onclick = e => { if (e.target === md) md.hidden = true; };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') md.hidden = true; });

    // sekmeler
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
      document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
      document.querySelectorAll('.pane').forEach(p =>
        p.classList.toggle('active', p.id === t.dataset.pane));
      const sc = $('#left').querySelector('.panel-scroll');
      sc.scrollTop = 0; $('#to-top').hidden = true;
      // sekme değişince haritayı o sekmenin görünümüne al
      const want = { 'p-site': 'suit', 'p-market': 'share', 'p-ops': 'suit' }[t.dataset.pane];
      if (want && VIEWS[want] && gridDrawn) setView(want);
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
    $('#btn-fmt').onclick = runFormat;
    renderBands();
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
      $('#btn-scn').textContent = on ? 'Deneme mağazası: haritaya tıklayın' : 'Haritaya deneme mağazası koy';
      $('#btn-scn').classList.toggle('live', on);
      const sh = $o('#scn-hint'); if (sh) sh.hidden = !on;
      if (on) { $('#btn-iso').classList.remove('live'); $('#btn-iso').textContent = 'Erişim alanını göster'; const x = $o('#iso-hint'); if (x) x.hidden = true; }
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
      $('#btn-iso').textContent = on ? 'Bir Migros mağazasına tıklayın' : 'Erişim alanını göster';
      $('#btn-iso').classList.toggle('live', on);
      const ih = $o('#iso-hint'); if (ih) ih.hidden = !on;
      if (on) { $('#btn-scn').classList.remove('live'); $('#btn-scn').textContent = 'Haritaya deneme mağazası koy'; const x = $o('#scn-hint'); if (x) x.hidden = true; }
      showTip(on ? 'bir Migros mağazasına tıkla → 5/10/15 dk erişim alanı' : 'haritaya tıkla → sipariş oluştur', on);
    };
    $('#btn-iso-clear').onclick = () => {
      L_.iso.clearLayers(); $('#iso-out').hidden = true;
      if (V3.ready()) V3.setIso([]);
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
      row('Formatı bilinen Migros',
          STORES.filter(s => s.chain === 'migros' && C.formatOfName(s.name)).length + ' / ' + mig,
          'OSM kaydında format yazanlar') +
      row('POI yoğunluk verisi', NUM(poi), 'durak, otopark, okul, eczane, alkol…') +
      row('Semt pazarı', (AN.pazar ? AN.pazar().length : 0), 'İZBB açık verisi') +
      row('Finansal çapa', NUM(M.revPerStore / 1e6) + ' mn ₺', 'Migros 2025 raporu · mağaza başına');
  }

  /* Sağ panel — seçilen sahanın detayı (inspector) */
  let SCORED = [];

  /* ═══════════ SAĞ PANEL — üç ayrı konu ═══════════
     1) listeden seçilen aday saha   2) haritada tıklanan nokta
     3) mevcut mağaza (Migros ya da rakip)                          */

  const ibRow = (l, v, c) =>
    `<div class="ib-row"><span>${esc(l)}</span><b class="${c || ''}">${v}</b></div>`;

  function inspHead(title, sub, tag) {
    $('.insp-h').classList.add('on');
    $('#insp-t').textContent = title;
    $('#insp-s').innerHTML = (tag ? `<span class="insp-tag ${tag[1]}">${esc(tag[0])}</span>` : '') + esc(sub);
  }

  /* Aday sahanın / tıklanan noktanın finansal kartı — ikisinde de aynı. */
  function siteCard(r, s) {
    const cb = r.costs || {};
    return `
      <div class="ib ib-hero">
        <div class="ib-big">
          <div><b>%${s.score.toFixed(0)}</b><span>başarı skoru</span></div>
          <div class="${r.ebitda > 0 ? 'go' : 'wr'}"><b>${TL(r.ebitda)}</b><span>yıllık net kâr</span></div>
          <div><b>${r.payback === Infinity ? '—' : fmt(r.payback) + ' yıl'}</b><span>geri ödeme</span></div>
          <div><b>${r.irr == null ? '—' : '%' + r.irr.toFixed(0)}</b><span>IRR</span></div>
        </div>
        <div class="ib-vwrap"><span class="ib-verdict ${r.verdict[1]}">${esc(r.verdict[0])}</span>
          ${r.area ? `<span class="ib-size">${C.formatFor(r.area).n} · ${NUM(r.area)} m²</span>` : ''}</div>
      </div>
      <div class="ib">
        <div class="ib-t">MÜŞTERİ</div>
        ${r.ceilHit ? `<div class="ib-warn">Tahmin, şehirdeki en iyi mevcut
           Migros'un (${NUM(r.obsMax)} müşteri) 1,2 katıyla sınırlandı.</div>` : ''}
        ${ibRow('Toplam çekilen', NUM(r.gross))}
        ${ibRow('Mevcut Migros\'tan alınan', '−' + NUM(r.cannib) + ' (%' + r.cannibPct.toFixed(0) + ')', 'wr')}
        ${ibRow('Gerçekten yeni müşteri', NUM(r.net), 'ok')}
      </div>
      <div class="ib">
        <div class="ib-t">YILLIK HESAP</div>
        ${ibRow('Ciro', TL(r.revenue))}
        ${ibRow('Brüt kâr', TL(r.grossProfit))}
        ${ibRow('Kira', '−' + TL(cb.rent || 0), 'wr')}
        ${ibRow('Personel', '−' + TL(cb.staff || 0), 'wr')}
        ${ibRow('İşletme', '−' + TL(cb.opex || 0), 'wr')}
        ${ibRow('Diğer', '−' + TL(cb.other || 0), 'wr')}
        ${ibRow('Lojistik', '−' + TL(cb.logistics || 0), 'wr')}
        ${ibRow('Net kâr (EBITDA)', TL(r.ebitda), r.ebitda > 0 ? 'go' : 'wr')}
      </div>
      <div class="ib">
        <div class="ib-t">YATIRIM</div>
        ${ibRow('İlk yatırım', TL(r.capex))}
        ${ibRow('10 yıllık bugünkü değer', TL(r.npv), r.npv > 0 ? 'go' : 'wr')}
        ${ibRow('Başabaş müşteri', r.breakEvenPeople === Infinity ? '—' : NUM(r.breakEvenPeople))}
        ${ibRow('Güvenlik payı', (r.safety > 0 ? '+' : '') + r.safety.toFixed(0) + '%',
                r.safety > 0 ? 'go' : 'wr')}
      </div>`;
  }

  /* Hücrenin ham değişkenleri — eskiden haritada balonda gösteriliyordu */
  function cellCard(c) {
    if (!c) return '';
    const pct = v => v == null ? '—' : '%' + Math.round(v * 100);
    return `
      <div class="ib">
        <div class="ib-t">SAHA DEĞİŞKENLERİ</div>
        ${ibRow('Uygunluk skoru', c.score == null ? '—' : Math.round(c.score * 100) + ' / 100')}
        ${ibRow('Çevre nüfus (1 km²)', NUM(c.pop || 0))}
        ${ibRow('Nüfus yoğunluğu', pct(c.nPop))}
        ${ibRow('Ticari yoğunluk', pct(c.nAccC))}
        ${ibRow('Merkezîlik (giyim/AVM)', pct(c.nFashion))}
        ${ibRow('Otopark erişimi', pct(c.nPark))}
        ${ibRow('Toplu taşıma erişimi', pct(c.nTransit))}
        ${ibRow('Rakip yoğunluğu', pct(c.nComp))}
        ${ibRow('En yakın Migros', c.dMig == null ? '—' : c.dMig.toFixed(2) + ' km')}
        ${ibRow('Buradaki Migros payı', c.huff == null ? '—' : '%' + (c.huff * 100).toFixed(1))}
      </div>`;
  }

  /* Haritada tıklanan nokta */
  function showAdHoc(x) {
    const r = x.r;
    inspHead(placeName(r.site) || 'Seçilen nokta',
             `${r.district} · ${r.site.lat.toFixed(4)}, ${r.site.lon.toFixed(4)}`,
             ['BURAYA AÇARSAK', 'q']);
    $('#insp-body').innerHTML = siteCard(r, x.s) + cellCard(x.cell);
  }

  /* Mevcut Migros mağazası */
  function showStore(rep) {
    const s = rep.store;
    const ort = rep.vsAvg;
    const dur = ort >= 1.25 ? ['ORTALAMANIN ÜSTÜNDE', 'go']
              : ort >= 0.8  ? ['ORTALAMA CİVARI', 'q']
                            : ['ORTALAMANIN ALTINDA', 'wr'];
    inspHead(s.name || 'Migros',
             `${placeName({ lat: s.lat, lon: s.lon })} · Migros mağazası`, dur);
    const pay = (rep.chainShares || []).slice(0, 5).map(cs => {
      const c = C.CHAINS[cs.chain] || { label: cs.chain, color: '#888' };
      return `<div class="bar-r">
        <span class="bn"><b class="chip" style="background:${c.color};color:${c.ink || '#fff'}">${esc(c.short || c.label)}</b></span>
        <span class="bt"><i style="width:${(cs.share * 100).toFixed(1)}%;background:${c.color}"></i></span>
        <span class="bv">%${(cs.share * 100).toFixed(1)}</span></div>`;
    }).join('');
    $('#insp-body').innerHTML = `
      <div class="ib ib-hero">
        <div class="ib-big">
          <div><b>${NUM(rep.customers)}</b><span>yakaladığı müşteri</span></div>
          <div><b>${TL(rep.revenue)}</b><span>tahmini yıllık ciro</span></div>
          <div><b>${rep.rank}. / ${rep.ofTotal}</b><span>Migros içinde sıra</span></div>
          <div class="${ort >= 1 ? 'go' : 'wr'}"><b>${(ort * 100).toFixed(0)}%</b><span>ortalamaya göre</span></div>
        </div>
        <div class="ib-vwrap"><span class="ib-verdict ${dur[1]}">${dur[0]}</span></div>
      </div>
      <div class="ib">
        <div class="ib-t">BULUNDUĞU MAHALLEDE PAZAR PAYI</div>
        ${pay || '<div class="ib-empty">—</div>'}
      </div>
      <div class="ib">
        <div class="ib-t">1,5 KM İÇİNDE</div>
        ${ibRow('Kendi mağazamız', rep.ownMigros.length + ' Migros',
                rep.ownMigros.length > 1 ? 'wr' : '')}
        ${ibRow('Rakip', rep.rivals.length + ' mağaza')}
        ${rep.near.slice(0, 6).map(n => {
            const c = C.CHAINS[n.store.chain] || { label: n.store.chain, color: '#888' };
            const nm = (n.store.name || '').trim();
            const kisa = (c.short || c.label || '').trim();
            // "BİM BİM" gibi tekrarları önle
            const ek = nm && nm.toLowerCase() !== kisa.toLowerCase()
                     && !nm.toLowerCase().startsWith(kisa.toLowerCase()) ? ' ' + esc(nm) : '';
            return `<div class="ib-row"><span><b class="chip sm" style="background:${c.color};color:${c.ink || '#fff'}">${esc(kisa)}</b>${ek}</span><b>${n.km.toFixed(2)} km</b></div>`;
          }).join('')}
      </div>
      <div class="ib ib-note">
        Ciro, Migros'un yayımladığı ortalama mağaza cirosuna çapalanmış
        Huff payından türetilir; mağazanın gerçek cirosu değildir.
      </div>`;
  }

  /* Rakip mağaza */
  function showRival(s) {
    const c = C.CHAINS[s.chain] || { label: s.chain, color: '#888' };
    const cell = AN.nearestCell(s.lat, s.lon);
    const pay = (cell && cell.chainShares || []).slice(0, 5).map(cs => {
      const cc = C.CHAINS[cs.chain] || { label: cs.chain, color: '#888' };
      return `<div class="bar-r">
        <span class="bn"><b class="chip" style="background:${cc.color};color:${cc.ink || '#fff'}">${esc(cc.short || cc.label)}</b></span>
        <span class="bt"><i style="width:${(cs.share * 100).toFixed(1)}%;background:${cc.color}"></i></span>
        <span class="bv">%${(cs.share * 100).toFixed(1)}</span></div>`;
    }).join('');
    const mig = STORES.filter(x => x.chain === 'migros')
      .map(x => ({ x, km: A.haversine([x.lat, x.lon], [s.lat, s.lon]) }))
      .sort((p, q) => p.km - q.km)[0];
    inspHead(s.name || c.label,
             `${placeName({ lat: s.lat, lon: s.lon })} · rakip mağaza`,
             [(c.short || c.label).toUpperCase(), 'q']);
    $('#insp-body').innerHTML = `
      <div class="ib ib-hero">
        <div class="ib-big">
          <div><b style="color:${c.color}">${esc(c.short || c.label)}</b><span>zincir</span></div>
          <div><b>${mig ? mig.km.toFixed(2) + ' km' : '—'}</b><span>en yakın Migros</span></div>
          <div><b>%${cell ? (cell.huff * 100).toFixed(1) : '—'}</b><span>burada Migros payı</span></div>
          <div><b>${cell ? NUM(cell.pop) : '—'}</b><span>çevre nüfus</span></div>
        </div>
      </div>
      <div class="ib">
        <div class="ib-t">BU MAHALLEDE PAZAR PAYI</div>
        ${pay || '<div class="ib-empty">—</div>'}
      </div>
      <div class="ib ib-note">
        Haritada boş bir yere tıklayarak oraya mağaza açmanın hesabını
        görebilirsiniz.
      </div>`;
  }

  function showInspector(i) {
    const x = SCORED[i];
    const H = $('#insp-t'), S2 = $('#insp-s'), B = $('#insp-body');
    if (!x) {
      $('.insp-h').classList.remove('on');
      H.textContent = 'Seçili saha yok';
      S2.textContent = SCORED.length ? 'listeden veya haritadan bir saha seçin'
                                     : 'önce şube önerilerini hesaplayın';
      B.innerHTML = '<div class="ib-empty">—</div>';
      return;
    }
    const r = x.r, s = x.s, cb = r.costs;
    $('.insp-h').classList.add('on');
    H.textContent = placeName(r.site);
    S2.textContent = `${r.district} · sıra ${i + 1} / ${SCORED.length}`;
    const row = (l, v, c) => `<div class="ib-row"><span>${l}</span><b class="${c || ''}">${v}</b></div>`;
    B.innerHTML = `
      <div class="ib">
        <div class="ib-big">
          <div><b>%${s.score.toFixed(0)}</b><span>başarı skoru</span></div>
          <div class="${r.ebitda > 0 ? 'go' : 'wr'}"><b>${TL(r.ebitda)}</b><span>yıllık net kâr</span></div>
          <div><b>${r.payback === Infinity ? '—' : fmt(r.payback) + ' yıl'}</b><span>geri ödeme</span></div>
          <div><b>${r.irr == null ? '—' : '%' + r.irr.toFixed(0)}</b><span>IRR</span></div>
        </div>
        <div style="margin-top:11px"><span class="ib-verdict ${r.verdict[1]}">${r.verdict[0]}</span></div>
      </div>
      <div class="ib">
        <div class="ib-t">TALEP</div>
        ${row('Brüt yakalanan müşteri', NUM(r.gross))}
        ${row('Mevcut Migros\'tan çalınan', '−' + NUM(r.cannib) + ' (%' + r.cannibPct.toFixed(0) + ')', 'wr')}
        ${row('Net yeni müşteri', NUM(r.net), 'ok')}
      </div>
      <div class="ib">
        <div class="ib-t">YILLIK</div>
        ${row('Net yeni ciro', TL(r.revenue))}
        ${row('Brüt kâr', TL(r.grossProfit))}
        ${row('Kira', '−' + TL(cb.rent))}
        ${row('Personel', '−' + TL(cb.staff))}
        ${row('İşletme gideri', '−' + TL(cb.opex))}
        ${row('Diğer', '−' + TL(cb.other))}
        ${row('Lojistik', '−' + TL(cb.logistics))}
        ${row('EBITDA', TL(r.ebitda), r.ebitda > 0 ? 'ok' : 'wr')}
      </div>
      <div class="ib">
        <div class="ib-t">YATIRIM</div>
        ${row('İlk yatırım', TL(r.capex))}
        ${row('10 yıllık NPV', TL(r.npv), r.npv > 0 ? 'ok' : 'wr')}
        ${row('Başabaş müşteri', NUM(r.breakEvenPeople))}
        ${row('Güvenlik payı', (r.safety >= 0 ? '+' : '') + r.safety.toFixed(0) + '%', r.safety > 0 ? 'ok' : 'wr')}
      </div>
      <div class="ib">
        <div class="ib-t">SKOR BİLEŞENLERİ</div>
        ${s.parts.map(p => row(p.k, '%' + (p.v * 100).toFixed(0))).join('')}
      </div>`;
  }

  /* ═══════════ BAŞLAT ═══════════ */
  function start() {
    initMap(); drawDCs(); wire(); setView('network');


    showInspector(-1); syncStatus();
    U.log('sistem başlatıldı · v2 · Huff · doğrulama · izokron · 3D', 'ok');
    loadData(false); loadWeather(); pingOSRM();
    setInterval(loadWeather, 10 * 60 * 1000);
    showTip('Şube önerilerini hesapla ile başlayın · A uygunluk · H pazar payı · D 3D');
  }

  function throttle(fn, ms) {
    let last = 0, t;
    return (...a) => {
      const now = Date.now();
      if (now - last > ms) { last = now; fn(...a); }
      else { clearTimeout(t); t = setTimeout(() => { last = Date.now(); fn(...a); }, ms); }
    };
  }

  // doğrulama ve hata ayıklama için
  window.__DBG = { stores: () => STORES, params: () => finParams(), map: () => map,
                   wide: () => wideShare(), scored: () => SCORED };

  /* ?oto=1 — açılışta analizi kendi çalıştırır. Canlı sunumda ekranın
     hazır gelmesi ve ekran görüntüsü almak için. ?oto=pazar / =format
     o sekmeyi çalıştırır. */
  const oto = new URLSearchParams(location.search).get('oto');
  if (oto) {
    const b = oto === 'pazar' ? '#btn-comp' : oto === 'format' ? '#btn-fmt' : '#btn-rec';
    /* Izgara hazır olmadan tıklamanın anlamı yok; hazır olunca çalışır. */
    const bekle = () => {
      if (STORES.length && AN.grid().length) { const el = $(b); if (el) el.click(); }
      else setTimeout(bekle, 300);
    };
    setTimeout(bekle, 400);
  }

  setInterval(U.clock, 1000); U.clock();
  window.addEventListener('load', () => U.boot(start));
})();
