/* ═══ KURYE SİMÜLASYONU — gerçek yol ağı üzerinde teslimat ═══ */
window.SIM = (function () {
  const C = window.CFG, A = window.API;

  const SPEED = 60;            // 1 gerçek saniye = 60 simülasyon saniyesi
  const PREP  = 6;             // mağazada hazırlık/toplama süresi (dk)
  const DROP  = 2;             // her durakta teslim süresi (dk)
  let ctx = null;              // { map, layer, stores, log, onUpdate, opts }
  let seq = 0, flowTimer = null, raf = null, running = false;

  const orders = [];           // bekleyen / yolda
  const couriers = [];
  const stats = {
    done: 0, km: 0, minSum: 0,
    opt:   { n: 0, km: 0, min: 0 },
    naive: { n: 0, km: 0, min: 0 }
  };

  // Kurye işareti — yön gösteren sade bir ok; emoji kullanılmaz
  const ICON = `<svg class="courier" width="16" height="16" viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="7" fill="#0B0E13" stroke="#4C8DF6" stroke-width="1.4"/>
    <path d="M8 3.6 L11.4 11.6 L8 9.6 L4.6 11.6 Z" fill="#4C8DF6"/></svg>`;

  function init(c) { ctx = c; }

  // Zaman makinesi: opts.hour >= 0 ise o saat, değilse gerçek saat
  function hourNow() {
    const h = ctx.opts.hour;
    return (h != null && h >= 0) ? h : new Date().getHours();
  }
  function trafficFactor() {
    if (!ctx.opts.traffic) return 1;
    const w = ctx.opts.weather?.penalty || 1;
    return C.TRAFFIC[hourNow()] * w;
  }
  const demandFactor = () => C.DEMAND[hourNow()];

  /* ── mağaza seçimi ──────────────────────────────────────── */
  async function pickStore(dest) {
    const mig = ctx.stores.filter(s => s.chain === 'migros');
    if (!mig.length) return null;

    const byAir = mig
      .map(s => ({ s, km: A.haversine(dest, [s.lat, s.lon]) }))
      .sort((a, b) => a.km - b.km);

    if (ctx.opts.mode === 'naive')
      return { store: byAir[0].s, how: 'kuş uçuşu en yakın', alt: byAir.slice(0, 5) };

    // optimize: en yakın 5 aday için OSRM sürüş süresi matrisi
    const cands = byAir.slice(0, 5);
    const t = await A.table(dest, cands.map(c => [c.s.lat, c.s.lon]));
    let bi = 0;
    for (let i = 1; i < cands.length; i++) if (t.min[i] < t.min[bi]) bi = i;
    return {
      store: cands[bi].s,
      how: t.fallback ? 'süre tahmini (OSRM yok)' : 'gerçek sürüş süresi',
      airRank: bi,
      alt: cands
    };
  }

  /* ── en yakın komşu ile çok duraklı sıralama ────────────── */
  function nnOrder(start, pts) {
    const left = [...pts], seqArr = [];
    let cur = start;
    while (left.length) {
      let bi = 0, bd = Infinity;
      left.forEach((p, i) => {
        const d = A.haversine(cur, [p.lat, p.lon]);
        if (d < bd) { bd = d; bi = i; }
      });
      cur = [left[bi].lat, left[bi].lon];
      seqArr.push(left.splice(bi, 1)[0]);
    }
    return seqArr;
  }

  /* ── sipariş oluştur ────────────────────────────────────── */
  async function addOrder(latlng) {
    const dest = [latlng.lat, latlng.lng];
    const id = 'S' + String(++seq).padStart(3, '0');
    const o = { id, dest, created: Date.now(), addr: 'adres çözülüyor…', state: 'queued' };
    orders.push(o);
    ctx.onUpdate();
    ctx.log(`<span class="inf">${id}</span> sipariş alındı`, 'inf');

    o.marker = L.marker(dest, {
      icon: L.divIcon({ className: '', html: '<div class="pin-order"></div>', iconSize: [9, 9], iconAnchor: [5, 5] })
    }).addTo(ctx.layer.orders).bindPopup(`<div class="pp-t">${id}</div><div class="pp-r">durum<b>sırada</b></div>`);

    A.reverse(dest[0], dest[1]).then(a => {
      o.addr = a; ctx.onUpdate();
      o.marker.setPopupContent(`<div class="pp-t">${id}</div><div class="pp-r"><span>adres</span><b>${a}</b></div>`);
    });

    const pick = await pickStore(dest);
    if (!pick) { ctx.log('mağaza verisi yok', 'er'); return; }
    o.store = pick.store; o.how = pick.how;

    // toplu teslimat: aynı mağazadan bekleyen siparişleri birleştir
    if (ctx.opts.batch) {
      const mates = orders.filter(x => x !== o && x.state === 'queued' && x.store &&
                                        x.store.id === o.store.id);
      if (mates.length) {
        const group = [o, ...mates].slice(0, 3);
        group.forEach(g => g.state = 'assigned');
        return dispatch(o.store, group, true);
      }
    }
    // tek sipariş — kısa bir pencere bekleyip gruplanabilir mi diye bak
    o.state = 'assigned';
    setTimeout(() => { if (!o.courier) dispatch(o.store, [o], false); }, ctx.opts.batch ? 1400 : 0);
  }

  /* ── kurye gönder ───────────────────────────────────────── */
  async function dispatch(store, group, batched) {
    group = group.filter(g => !g.courier);
    if (!group.length) return;

    const cid = 'K' + String(couriers.length + 1).padStart(2, '0');
    const start = [store.lat, store.lon];
    const stops = group.length > 1 ? nnOrder(start, group) : group;

    const legs = [];
    let cur = start;
    for (const s of stops) {
      const r = await A.route(cur, s.dest);
      legs.push({ order: s, ...r });
      cur = s.dest;
    }

    const coords = [];
    legs.forEach((l, i) => coords.push(...(i ? l.coords.slice(1) : l.coords)));
    const km = legs.reduce((a, b) => a + b.km, 0);
    const baseMin = legs.reduce((a, b) => a + b.min, 0);
    const tf = trafficFactor();
    const drive = baseMin * tf;
    const min = PREP + drive + DROP * stops.length;   // hazırlık + sürüş + teslim
    const fallback = legs.some(l => l.fallback);

    const c = {
      id: cid, store, stops, coords, km, min, legs,
      t0: performance.now(), dur: min * 60000 / SPEED,
      batched: stops.length > 1, mode: ctx.opts.mode, done: false, fallback
    };

    // kümülatif mesafe tablosu — düzgün hareket için
    c.cum = [0];
    for (let i = 1; i < coords.length; i++)
      c.cum.push(c.cum[i - 1] + A.haversine(coords[i - 1], coords[i]));
    c.total = c.cum[c.cum.length - 1] || 1;

    c.line = L.polyline(coords, {
      color: ctx.opts.mode === 'naive' ? '#6B7684' : '#2E5F9E',
      weight: 2.2, opacity: .55, dashArray: fallback ? '5,6' : null
    }).addTo(ctx.layer.routes);
    c.trail = L.polyline([coords[0]], {
      color: ctx.opts.mode === 'naive' ? '#B8871F' : '#4C8DF6', weight: 2.6, opacity: .9
    }).addTo(ctx.layer.routes);

    c.marker = L.marker(coords[0], {
      icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8], html: ICON }),
      zIndexOffset: 800
    }).addTo(ctx.layer.couriers);

    stops.forEach(s => { s.courier = c; s.state = 'enroute'; });
    couriers.push(c);

    ctx.log(
      `<span class="hi">${cid}</span> → ${store.name} · ${stops.length} durak · ` +
      `<u>${km.toFixed(1)} km</u> · ${Math.round(min)} dk ` +
      `<span style="opacity:.6">(hazırlık ${PREP} + sürüş ${Math.round(drive)} + teslim ${DROP * stops.length})</span>` +
      (fallback ? ' <span class="wr">[tahmini]</span>' : '') +
      (c.batched ? ' <span class="ok">[toplu]</span>' : ''), 'hi');

    ctx.onUpdate();
    if (!raf) raf = requestAnimationFrame(tick);
  }

  /* ── animasyon döngüsü ──────────────────────────────────── */
  function tick(now) {
    let alive = false;
    for (const c of couriers) {
      if (c.done) continue;
      alive = true;
      const p = Math.min(1, (now - c.t0) / c.dur);
      const want = p * c.total;

      let i = c.i || 1;
      while (i < c.cum.length - 1 && c.cum[i] < want) i++;
      c.i = i;
      const seg = c.cum[i] - c.cum[i - 1] || 1;
      const f = Math.max(0, Math.min(1, (want - c.cum[i - 1]) / seg));
      const a = c.coords[i - 1], b = c.coords[i];
      const pos = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

      c.marker.setLatLng(pos);
      const el = c.marker.getElement()?.firstChild;
      if (el) el.style.transform = `rotate(${A.bearing(a, b).toFixed(0)}deg)`;
      c.trail.setLatLngs([...c.coords.slice(0, i), pos]);
      c.progress = p;

      // ara duraklar teslim edildi mi?
      let travelled = want, acc = 0, li = 0;
      for (const leg of c.legs) {
        acc += leg.km; li++;
        if (!leg.delivered && travelled >= acc - 0.02) {
          leg.delivered = true;
          leg.order.state = 'delivered';
          leg.order.marker?.setIcon(L.divIcon({
            className: '', iconSize: [9, 9], iconAnchor: [5, 5],
            html: '<div class="pin-done"></div>'
          }));
          const mins = PREP + (c.min - PREP - DROP * c.stops.length) * (acc / (c.km || 1)) + DROP * li;
          stats.done++; stats.minSum += mins;
          ctx.log(`<span class="ok">✔</span> ${leg.order.id} teslim · ${Math.round(mins)} dk · ${leg.order.addr}`, 'ok');
        }
      }

      if (p >= 1) {
        c.done = true;
        stats.km += c.km;
        const m = c.mode === 'naive' ? stats.naive : stats.opt;
        m.n += c.stops.length; m.km += c.km; m.min += c.min;
        c.marker.getElement()?.style.setProperty('opacity', '.25');
        setTimeout(() => {
          ctx.layer.couriers.removeLayer(c.marker);
          c.line.setStyle({ opacity: .16 });
          c.trail.setStyle({ opacity: .22, weight: 1.6 });
        }, 900);
        ctx.log(`<span class="ok">${c.id}</span> görev tamam · ${c.km.toFixed(1)} km`, 'ok');
      }
      ctx.onUpdate();
    }
    raf = alive ? requestAnimationFrame(tick) : null;
  }

  /* ── rastgele sipariş noktası (nüfusa orantılı, karada) ─── */
  function randomDest() {
    const D = C.DISTRICTS.filter(d => d.lat > 38.25 && d.lat < 38.60 && d.lon > 26.90 && d.lon < 27.40);
    const tot = D.reduce((a, b) => a + b.p, 0);
    let r = Math.random() * tot, pick = D[0];
    for (const d of D) { r -= d.p; if (r <= 0) { pick = d; break; } }
    for (let k = 0; k < 24; k++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * pick.r * 0.72;
      const lat = pick.lat + (rad * Math.cos(ang)) / 111.32;
      const lon = pick.lon + (rad * Math.sin(ang)) / (111.32 * Math.cos(pick.lat * Math.PI / 180));
      // karada mı? en yakın market 1.6 km'den yakın olsun
      const ok = ctx.stores.some(s => A.haversine([lat, lon], [s.lat, s.lon]) < 1.6);
      if (ok) return { lat, lng: lon };
    }
    return { lat: pick.lat, lng: pick.lon };
  }

  /* ── akış kontrolü ──────────────────────────────────────── */
  const RATE = [0, 6500, 4200, 2800, 1800, 1100];
  function startFlow() {
    if (running) return stopFlow();
    running = true;
    const loop = () => {
      if (!running) return;
      addOrder(randomDest());
      const d = Math.max(0.15, demandFactor());        // saat dilimi talebi
      flowTimer = setTimeout(loop,
        RATE[ctx.opts.rate] / d * (0.65 + Math.random() * 0.7));
    };
    loop();
    ctx.log('otomatik sipariş akışı <span class="ok">AÇIK</span>', 'inf');
    return true;
  }
  function stopFlow() {
    running = false; clearTimeout(flowTimer);
    ctx.log('otomatik sipariş akışı <span class="wr">DURDU</span>', 'wr');
    return false;
  }

  function reset() {
    stopFlow();
    cancelAnimationFrame(raf); raf = null;
    couriers.length = 0; orders.length = 0; seq = 0;
    Object.assign(stats, { done: 0, km: 0, minSum: 0,
      opt: { n: 0, km: 0, min: 0 }, naive: { n: 0, km: 0, min: 0 } });
    ctx.layer.routes.clearLayers();
    ctx.layer.couriers.clearLayers();
    ctx.layer.orders.clearLayers();
    ctx.log('simülasyon sıfırlandı', 'wr');
    ctx.onUpdate();
  }

  return {
    init, addOrder, startFlow, stopFlow, reset, randomDest,
    orders, couriers, stats, trafficFactor, demandFactor, hourNow,
    isRunning: () => running,
    active: () => couriers.filter(c => !c.done).length
  };
})();
