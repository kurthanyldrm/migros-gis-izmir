/* ═══ 3D ŞEHİR GÖRÜNÜMÜ — MapLibre GL + OpenFreeMap ═══
   Binalar yükseltilir, uygunluk/Huff yüzeyi veri sütunlarına dönüşür,
   kuryeler gerçek rotaları üzerinde 3D sahnede ilerler. */
window.VIEW3D = (function () {
  const C = window.CFG;
  let map = null, ready = false, visible = false, spin = null, onPick = null;

  const EMPTY = { type: 'FeatureCollection', features: [] };
  const src = id => map && map.getSource(id);

  function init(containerId, center, zoom, pickHandler) {
    onPick = pickHandler;
    if (map) return Promise.resolve(map);
    map = new maplibregl.Map({
      container: containerId,
      style: 'https://tiles.openfreemap.org/styles/dark',
      center: [center[1], center[0]],
      zoom: Math.max(11.5, zoom),
      pitch: 58, bearing: -22, antialias: true, attributionControl: false
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({
      compact: true,
      customAttribution: 'Altlık: OpenFreeMap · © OpenMapTiles · © OpenStreetMap katkıcıları'
    }), 'bottom-left');

    return new Promise(resolve => {
      map.on('load', () => {
        buildLayers();
        ready = true;
        resolve(map);
      });
    });
  }

  function buildLayers() {
    // ── yükseltilmiş binalar ──
    map.addLayer({
      id: '3d-buildings', source: 'openmaptiles', 'source-layer': 'building',
      type: 'fill-extrusion', minzoom: 13,
      paint: {
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
          0, '#16202c', 30, '#1d2d3e', 80, '#27405a'
        ],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.82
      }
    });

    // ── analiz yüzeyi: veri sütunları ──
    map.addSource('surface', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'surface-ext', source: 'surface', type: 'fill-extrusion',
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.55
      }
    });

    // ── izokron poligonları ──
    map.addSource('iso', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'iso-fill', source: 'iso', type: 'fill',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 }
    });
    map.addLayer({
      id: 'iso-line', source: 'iso', type: 'line',
      paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.75 }
    });

    // ── rotalar ──
    map.addSource('routes', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'routes-line', source: 'routes', type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 16, 4],
        'line-opacity': ['get', 'op'],
        'line-blur': 0.4
      }
    });

    // ── mağazalar ──
    map.addSource('stores', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'stores-glow', source: 'stores', type: 'circle',
      filter: ['==', ['get', 'own'], true],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 7, 16, 18],
        'circle-color': '#F36B21', 'circle-opacity': 0.18, 'circle-blur': 1
      }
    });
    map.addLayer({
      id: 'stores-dot', source: 'stores', type: 'circle',
      paint: {
        // Tek bir zoom tabanlı interpolate; koşul değerin içinde kalır
        'circle-radius': ['interpolate', ['linear'], ['zoom'],
          10, ['case', ['get', 'own'], 3.4, 1.8],
          16, ['case', ['get', 'own'], 7, 3.6]],
        'circle-color': ['get', 'color'],
        'circle-stroke-width': ['case', ['get', 'own'], 1, 0],
        'circle-stroke-color': '#FFD9BC',
        'circle-opacity': ['case', ['get', 'own'], 0.95, 0.5]
      }
    });

    // ── siparişler + kuryeler ──
    map.addSource('orders', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'orders-dot', source: 'orders', type: 'circle',
      paint: {
        'circle-radius': 5, 'circle-color': ['get', 'color'],
        'circle-stroke-width': 1.4, 'circle-stroke-color': '#06080d'
      }
    });

    map.addSource('couriers', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'couriers-halo', source: 'couriers', type: 'circle',
      paint: { 'circle-radius': 13, 'circle-color': '#00E5FF', 'circle-opacity': 0.22, 'circle-blur': 0.9 }
    });
    map.addLayer({
      id: 'couriers-dot', source: 'couriers', type: 'circle',
      paint: {
        'circle-radius': 5.5, 'circle-color': '#00FFA3',
        'circle-stroke-width': 1.6, 'circle-stroke-color': '#04150f'
      }
    });

    // ── sanal (senaryo) mağazalar ──
    map.addSource('virtual', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'virtual-pillar', source: 'virtual', type: 'circle',
      paint: {
        'circle-radius': 9, 'circle-color': '#FFC53D',
        'circle-stroke-width': 2, 'circle-stroke-color': '#2a1d00', 'circle-opacity': 0.9
      }
    });

    map.on('click', e => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['stores-dot'] })[0];
      onPick && onPick({ lat: e.lngLat.lat, lng: e.lngLat.lng }, f ? f.properties : null);
    });
    map.on('mouseenter', 'stores-dot', () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', 'stores-dot', () => map.getCanvas().style.cursor = '');
  }

  /* ── veri besleme ───────────────────────────────────────── */

  function setStores(stores) {
    if (!ready) return;
    src('stores').setData({
      type: 'FeatureCollection',
      features: stores.map(s => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: {
          own: s.chain === 'migros',
          color: (C.CHAINS[s.chain] || {}).color || '#7D90A6',
          name: s.name, id: s.id, lat: s.lat, lon: s.lon
        }
      }))
    });
  }

  /* cells: {bounds, value 0–1}; maxH metre cinsinden sütun yüksekliği */
  function setSurface(cells, ramp, maxH = 1400) {
    if (!ready) return;
    src('surface').setData({
      type: 'FeatureCollection',
      features: cells.map(c => {
        const [[s, w], [n, e]] = c.bounds;
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
          properties: { h: Math.max(12, c.value * maxH), color: ramp(c.value) }
        };
      })
    });
  }
  const clearSurface = () => ready && src('surface').setData(EMPTY);

  function setIso(features) {
    if (!ready) return;
    src('iso').setData({ type: 'FeatureCollection', features: features || [] });
  }

  function setVirtual(list) {
    if (!ready) return;
    src('virtual').setData({
      type: 'FeatureCollection',
      features: (list || []).map(v => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
        properties: { name: v.name }
      }))
    });
  }

  /* SIM durumunu sahneye aktarır */
  function syncSim(sim) {
    if (!ready || !visible) return;
    const routes = [], couriers = [], orders = [];
    for (const c of sim.couriers) {
      routes.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: c.coords.map(p => [p[1], p[0]]) },
        properties: {
          color: c.mode === 'naive' ? '#FFC53D' : '#00E5FF',
          op: c.done ? 0.16 : 0.6
        }
      });
      if (!c.done) {
        const ll = c.marker && c.marker.getLatLng();
        if (ll) couriers.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] },
          properties: { id: c.id }
        });
      }
    }
    for (const o of sim.orders)
      orders.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [o.dest[1], o.dest[0]] },
        properties: { color: o.state === 'delivered' ? '#00FFA3' : '#FF2D78' }
      });

    src('routes').setData({ type: 'FeatureCollection', features: routes });
    src('couriers').setData({ type: 'FeatureCollection', features: couriers });
    src('orders').setData({ type: 'FeatureCollection', features: orders });
  }

  /* ── görünürlük ve kamera ───────────────────────────────── */

  function show(center, zoom) {
    visible = true;
    if (map) {
      map.resize();
      map.jumpTo({ center: [center[1], center[0]], zoom: Math.max(11.5, zoom) });
    }
  }
  function hide() { visible = false; stopSpin(); }
  const isVisible = () => visible;
  const getView = () => map
    ? { center: [map.getCenter().lat, map.getCenter().lng], zoom: map.getZoom() }
    : null;

  function toggleSpin() {
    if (spin) return stopSpin(), false;
    const step = () => {
      if (!map) return;
      map.setBearing((map.getBearing() + 0.09) % 360);
      spin = requestAnimationFrame(step);
    };
    spin = requestAnimationFrame(step);
    return true;
  }
  function stopSpin() { if (spin) cancelAnimationFrame(spin); spin = null; }

  function flyTo(lat, lon, zoom = 14.5) {
    if (map) map.flyTo({ center: [lon, lat], zoom, pitch: 60, duration: 1600 });
  }

  return { init, show, hide, isVisible, getView, setStores, setSurface, clearSurface,
           setIso, setVirtual, syncSim, toggleSpin, flyTo, ready: () => ready };
})();
