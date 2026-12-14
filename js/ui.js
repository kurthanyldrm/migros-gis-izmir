/* ═══ ARAYÜZ — günlük, açılış, saat, telemetri ═══ */
window.UI = (function () {

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ── sistem günlüğü ── */
  const logEl = $('#log');
  function log(html, cls = '') {
    const t = new Date().toTimeString().slice(0, 8);
    const d = document.createElement('div');
    d.innerHTML = `<span class="t">${t}</span><span class="${cls}">${html}</span>`;
    logEl.prepend(d);
    while (logEl.children.length > 160) logEl.lastChild.remove();
  }

  /* ── bağlantı rozetleri ── */
  function feed(name, state) {
    const el = $('#feed-' + name);
    if (el) el.className = 'feed ' + state;
  }

  /* ── saat ── */
  const AY = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
  function clock() {
    const d = new Date();
    $('#tb-time').textContent = d.toTimeString().slice(0, 8);
    $('#tb-date').textContent = `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}`.toUpperCase();
  }

  /* ── açılış: kısa ve gerçek; sahte terminal akışı yok ── */
  const BOOT = [
    'mekânsal motor hazırlanıyor',
    'perakende noktaları okunuyor',
    'analiz ızgarası kuruluyor'
  ];
  function boot(onDone) {
    const st = $('#boot-status'), bar = $('#boot-bar-fill');
    let i = 0, killed = false;
    const finish = () => {
      if (killed) return; killed = true;
      $('#boot').classList.add('gone');
      setTimeout(onDone, 120);
    };
    $('#boot-skip').onclick = finish;
    (function step() {
      if (killed) return;
      if (i >= BOOT.length) return setTimeout(finish, 260);
      st.textContent = BOOT[i];
      bar.style.width = ((i + 1) / BOOT.length * 100) + '%';
      i++;
      setTimeout(step, 300);
    })();
    return { finish };
  }

  /* ── zincir dağılım çubukları ── */
  function chains(stores) {
    const C = window.CFG.CHAINS;
    const cnt = {};
    stores.forEach(s => cnt[s.chain] = (cnt[s.chain] || 0) + 1);
    const max = Math.max(1, ...Object.values(cnt));
    $('#chain-bars').innerHTML = Object.keys(C)
      .filter(k => cnt[k])
      .sort((a, b) => cnt[b] - cnt[a])
      .map(k => `<div class="bar-r"><span class="bn"><b class="chip" style="background:${C[k].color};color:${C[k].ink || '#fff'}">${esc(C[k].short || C[k].label)}</b></span>
        <span class="bt"><i style="--c:${C[k].color};width:${cnt[k] / max * 100}%"></i></span>
        <span class="bv">${cnt[k]}</span></div>`).join('');

    const mig = stores.filter(s => s.chain === 'migros').length;
    const comp = stores.length - mig;
    const share = stores.length ? (mig / stores.length * 100) : 0;
    $('#top-dist').innerHTML =
      `toplam nokta <b>${stores.length}</b><br>` +
      `Migros payı <b>%${share.toFixed(1)}</b> · rakip <b>${comp}</b><br>` +
      `Migros başına rakip <b>${mig ? (comp / mig).toFixed(1) : '—'}</b>`;
    $('#n-migros').textContent = mig;
    $('#n-comp').textContent = comp;
  }

  /* ── telemetri + görev listesi ── */
  function telemetry() {
    const S = window.SIM, st = S.stats;
    $('#k-act').textContent = S.active();
    $('#k-done').textContent = st.done;
    $('#k-km').textContent = st.km.toFixed(1);
    $('#k-avg').textContent = st.done ? Math.round(st.minSum / st.done) + ' dk' : '—';
    $('#k-co2').textContent = (st.km * window.CFG.CO2_PER_KM).toFixed(1);

    const live = S.couriers.filter(c => !c.done);
    const eta = live.length
      ? Math.min(...live.map(c => c.min * (1 - (c.progress || 0))))
      : null;
    $('#k-eta').textContent = eta == null ? '—' : Math.max(0, Math.round(eta)) + ' dk';

    // optimize vs naif
    const o = st.opt, n = st.naive;
    if (o.n && n.n) {
      const oAvg = o.km / o.n, nAvg = n.km / n.n;
      const gain = (nAvg - oAvg) / nAvg * 100;
      $('#k-gain').textContent = (gain >= 0 ? '%' : '%') + gain.toFixed(1);
      $('#gain-bar').style.width = Math.max(0, Math.min(100, Math.abs(gain) * 4)) + '%';
      $('#gain-note').innerHTML =
        `optimize <b>${oAvg.toFixed(2)} km/sipariş</b> · naif <b>${nAvg.toFixed(2)} km/sipariş</b> ` +
        `(${o.n}/${n.n} sipariş)`;
    } else {
      const miss = !o.n ? 'Optimize' : 'Naif';
      $('#gain-note').textContent = `${miss} modunda da sipariş tamamlanınca karşılaştırma açılır`;
    }

    // görev kartları
    const box = document.getElementById('tasks');
    const rows = [...S.orders].reverse().slice(0, 14);
    if (!rows.length) { box.innerHTML = '<p class="empty">görev yok — haritaya tıklayın</p>'; return; }
    box.innerHTML = rows.map(o => {
      const c = o.courier;
      const p = c ? Math.round((c.progress || 0) * 100) : 0;
      const stt = o.state === 'delivered' ? 'TESLİM'
               : o.state === 'enroute'   ? 'YOLDA'
               : o.state === 'assigned'  ? 'ATANDI' : 'SIRADA';
      return `<div class="task ${o.state === 'delivered' ? 'done' : ''}">
        <div class="task-h"><span class="task-id">${o.id}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${o.addr}</span>
          <span class="st">${stt}</span></div>
        <div class="task-m">
          <span>${esc(o.store ? o.store.name.slice(0, 18) : '—')}</span>
          <span>${c ? c.km.toFixed(1) + ' km' : ''}</span>
          <span>${c ? Math.round(c.min) + ' dk' : ''}</span>
          ${c && c.batched ? '<span style="color:#00FFA3">toplu</span>' : ''}
        </div>
        <i class="task-p" style="width:${o.state === 'delivered' ? 100 : p}%"></i>
      </div>`;
    }).join('');
  }

  return { $, log, feed, clock, boot, chains, telemetry };
})();
