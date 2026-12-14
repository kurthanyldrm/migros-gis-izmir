/* ═══ CONFIG — sabitler, ilçe nüfusları, uç noktalar ═══ */
window.CFG = (function () {

  // İzmir metropol çekirdeği — analiz ızgarasının sınırları
  const CORE = { s: 38.250, w: 26.930, n: 38.560, e: 27.370 };

  // Tüm veri setinin kapsadığı alan (Çeşme–Aliağa–Torbalı dahil)
  const WIDE = { s: 38.10, w: 26.25, n: 38.92, e: 27.48 };

  /* İlçe nüfusları: TÜİK ADNKS 2025. Toplam 4.504.185 — açıklanan
     İzmir il toplamıyla birebir uyuşuyor (çapraz kontrol edildi).
     lat/lon ilçe merkezi, r ise nüfusun yayıldığı etki yarıçapı (km) —
     r bir MODELLEME SEÇİMİdir, ölçülmüş değildir; nüfus yüzeyi bu
     yarıçapla Gauss çekirdeği kullanılarak türetilir.
     Analiz ızgarasının dışında kalan uzak ilçelerin çekirdek alana
     katkısı sıfıra yakındır; toplam nüfusun doğru olması için listede
     tutulurlar. */
  const DISTRICTS = [
    { n: 'Buca',        p: 520941, lat: 38.3900, lon: 27.1700, r: 6.0 },
    { n: 'Karabağlar',  p: 467572, lat: 38.3700, lon: 27.1200, r: 5.0 },
    { n: 'Bornova',     p: 452479, lat: 38.4700, lon: 27.2200, r: 6.0 },
    { n: 'Karşıyaka',   p: 339624, lat: 38.4600, lon: 27.1100, r: 4.0 },
    { n: 'Konak',       p: 317399, lat: 38.4189, lon: 27.1287, r: 4.0 },
    { n: 'Bayraklı',    p: 296481, lat: 38.4620, lon: 27.1700, r: 3.8 },
    { n: 'Torbalı',     p: 224133, lat: 38.1550, lon: 27.3600, r: 7.0 },
    { n: 'Menemen',     p: 220510, lat: 38.6050, lon: 27.0700, r: 7.0 },
    { n: 'Çiğli',       p: 216430, lat: 38.4960, lon: 27.0680, r: 5.5 },
    { n: 'Gaziemir',    p: 137220, lat: 38.3230, lon: 27.1200, r: 4.0 },
    { n: 'Ödemiş',      p: 132548, lat: 38.2290, lon: 27.9690, r: 7.0 },
    { n: 'Kemalpaşa',   p: 122840, lat: 38.4260, lon: 27.4160, r: 6.5 },
    { n: 'Menderes',    p: 112853, lat: 38.2520, lon: 27.1340, r: 7.0 },
    { n: 'Aliağa',      p: 110892, lat: 38.8000, lon: 26.9700, r: 6.5 },
    { n: 'Bergama',     p: 107549, lat: 39.1200, lon: 27.1800, r: 7.0 },
    { n: 'Tire',        p:  87571, lat: 38.0890, lon: 27.7350, r: 6.0 },
    { n: 'Urla',        p:  82021, lat: 38.3230, lon: 26.7660, r: 6.0 },
    { n: 'Balçova',     p:  75743, lat: 38.3900, lon: 27.0500, r: 2.6 },
    { n: 'Seferihisar', p:  63712, lat: 38.1970, lon: 26.8380, r: 6.0 },
    { n: 'Narlıdere',   p:  61320, lat: 38.3920, lon: 27.0000, r: 3.0 },
    { n: 'Çeşme',       p:  51902, lat: 38.3230, lon: 26.3060, r: 6.0 },
    { n: 'Dikili',      p:  49138, lat: 39.0710, lon: 26.8900, r: 6.0 },
    { n: 'Kiraz',       p:  43340, lat: 38.2300, lon: 28.2040, r: 7.0 },
    { n: 'Bayındır',    p:  39971, lat: 38.2200, lon: 27.6500, r: 7.0 },
    { n: 'Güzelbahçe',  p:  39474, lat: 38.3700, lon: 26.8900, r: 4.0 },
    { n: 'Selçuk',      p:  38578, lat: 37.9510, lon: 27.3680, r: 6.0 },
    { n: 'Foça',        p:  37711, lat: 38.6690, lon: 26.7570, r: 5.0 },
    { n: 'Kınık',       p:  28604, lat: 39.0870, lon: 27.3830, r: 6.0 },
    { n: 'Karaburun',   p:  13725, lat: 38.6380, lon: 26.5120, r: 6.0 },
    { n: 'Beydağ',      p:  11904, lat: 38.0840, lon: 28.2100, r: 5.0 }
  ];


  /* Önerilen dağıtım merkezi konumları — ana karayolu koridorlarına göre
     bu çalışma kapsamında belirlenmiştir, Migros'un gerçek tesisleri değildir. */
  const DCS = [
    { n: 'DM-01 Kemalpaşa Koridoru', lat: 38.4310, lon: 27.3650, cap: 70 },
    { n: 'DM-02 Çiğli / Menemen',    lat: 38.5250, lon: 27.0350, cap: 60 },
    { n: 'DM-03 Gaziemir / Havaalanı', lat: 38.3050, lon: 27.1480, cap: 55 },
    { n: 'DM-04 Torbalı Lojistik',   lat: 38.1750, lon: 27.3480, cap: 40 }
  ];

  /* Kategorik palet — sabit sıra, asla döngüye sokulmaz.
     Zincirlerin kendi marka renkleri birbirine çok yakın (dört ayrı kırmızı-sarı)
     olduğundan ayırt edilebilir bir kategorik set kullanılır; satırlar zaten
     doğrudan etiketli. Renk körlüğü ayrımı doğrulanmıştır. */
  /* Zincirler marka renkleriyle gösterilir. Logo dosyası kullanılmaz;
     ad her zaman renkle birlikte yazılır, böylece renk tek başına
     bilgi taşımaz (renk körlüğü için de gerekli). */
  const CHAINS = {
    migros:    { label: 'Migros',      short: 'Migros', color: '#F36B21', ink: '#160800', own: true },
    bim:       { label: 'BİM',         short: 'BİM',    color: '#E4002B', ink: '#FFFFFF' },
    a101:      { label: 'A101',        short: 'A101',   color: '#F2A900', ink: '#1A1200' },
    sok:       { label: 'ŞOK',         short: 'ŞOK',    color: '#FFD500', ink: '#1A1600' },
    carrefour: { label: 'CarrefourSA', short: 'Carrefour', color: '#2E72C8', ink: '#FFFFFF' }
  };


  // Overpass aynaları — sırayla denenir
  const OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
  ];

  const OSRM   = 'https://router.project-osrm.org/route/v1/driving/';
  const METEO  = 'https://api.open-meteo.com/v1/forecast';
  const CENTER = [38.4237, 27.1428];

  // Saat dilimine göre trafik çarpanı (1.0 = serbest akış)
  const TRAFFIC = [
    1.00, 0.95, 0.92, 0.92, 0.95, 1.05, 1.20, 1.45, 1.62, 1.40,
    1.22, 1.18, 1.25, 1.22, 1.18, 1.25, 1.48, 1.70, 1.66, 1.42,
    1.22, 1.12, 1.06, 1.02
  ];

  // Saat dilimine göre online sipariş talep çarpanı (1.0 = gün ortalaması)
  const DEMAND = [
    0.18, 0.10, 0.06, 0.05, 0.05, 0.08, 0.18, 0.35, 0.55, 0.78,
    0.95, 1.25, 1.45, 1.20, 1.00, 1.05, 1.30, 1.70, 2.05, 1.95,
    1.55, 1.05, 0.62, 0.32
  ];

  /* Finansal model varsayılanları.
     HEPSİ VARSAYIMDIR — arayüzdeki kaydırıcılardan değiştirilebilir.
     Migros'un gerçek maliyet veya ciro verisi kullanılmamıştır; model,
     rakamlar değiştirildiğinde sonucun nasıl döndüğünü göstermek üzere
     kurulmuştur. Rapora geçmeden önce kendi kaynaklarınızla güncelleyin. */
  const FIN = {
    area:            800,          // m² satış alanı
    avgStoreRevenue: 113000000,    // ₺/yıl — ÇAPA, Migros 2025 raporundan türetildi
    salesPerM2:      200000,       // ₺/m²/yıl — Migros 2025 ölçülen ciro yoğunluğu
    margin:          25,           // % brüt marj
    rentBase:        450,          // ₺/m²/ay, ilçe endeksi ile çarpılır
    staff:           21,           // kişi — 2025 personel/m² oranından
    staffCost:       35000,        // ₺/kişi/ay toplam maliyet
    opexM2:          220,          // ₺/m²/ay enerji, bakım, pazarlama, amortisman
    capexM2:         47000,        // ₺/m² — 2025 yatırım harcamasından türetildi
    targetShare:     15,           // % Migros'un bölgedeki gerçekçi pazar payı
    discount:        12,           // % reel iskonto oranı
    years:           10            // NPV ufku
  };

  /* Migros 2025 Entegre Faaliyet Raporu'ndan alınan gerçek rakamlar.
     Finansal modelin çapası ve doğrulama ölçütü bunlardan türetilir. */
  const MIGROS_FY2025 = {
    netSales:   412.8e9,   // ₺ konsolide net satış geliri (TMS 29)
    ebitda:     27.3e9,    // ₺ FAVÖK
    stores:     3792,      // yıl sonu mağaza sayısı
    opened:     259,       // yıl içinde açılan
    onlineShare: 21.0,     // % ciro payı (tütün ve alkol hariç)
    salesArea:  2.089e6,   // m² yıl sonu toplam satış alanı
    salesAreaPrev: 2.032e6,// m² önceki yıl sonu
    staffCount: 55872,     // kişi (bağlı ortaklıklar dahil, Eylül 2025)
    get avgArea()     { return (this.salesArea + this.salesAreaPrev) / 2; },
    get revPerM2()    { return this.netSales / this.avgArea; },        // ~200 bin ₺
    get areaPerStore(){ return this.avgArea / this.avgStores; },       // ~563 m²
    get staffPerM2()  { return this.staffCount / this.salesArea; },    // ~0,027
    capex:       13.8e9,   // ₺ 2025 toplam yatırım harcaması (cironun %3,3'ü)
    capexEffPct: 20,       // % verimlilik yatırımları (e-etiket, self-checkout)
    newStoreCapexPct: 50,  // % kalanın yeni mağazalara giden payı — BU BİR VARSAYIM
    get capexPerNewStore() { return this.capex * (this.newStoreCapexPct / 100) / this.opened; },
    get capexPerM2() { return this.capexPerNewStore / this.areaPerStore; },
    get avgStores()   { return this.stores - this.opened / 2; },      // ~3.662
    get revPerStore() { return this.netSales / this.avgStores; },     // ~113 mn ₺
    get ebitdaMargin(){ return this.ebitda / this.netSales * 100; }   // ~%6,6
  };

  /* Migros format bantları. Mağaza sayıları 2025 raporundan (resmî);
     alan aralıkları formatların bilinen ölçeklerine göre BİZİM
     eşlemelerimizdir — rapor format başına m² vermiyor. Optimum alan
     taraması bir m² üretir, bu tablo onu format adına çevirir.        */
  const FORMATS = [
    { n: 'Migros Jet',    max:  250, count: 1191, note: 'yaya trafiği, sık ve küçük sepet' },
    { n: 'M Migros',      max:  600, count: 1434, note: 'mahalle marketi' },
    { n: 'MM Migros',     max: 1200, count:  563, note: 'haftalık alışveriş' },
    { n: 'MMM Migros',    max: 2500, count:  170, note: 'otoparklı, geniş yelpaze' },
    { n: 'Hipermarket',   max: 1e9,  count:   52, note: 'bölgesel çekim' }
  ];
  const formatFor = m2 => FORMATS.find(f => m2 <= f.max) || FORMATS[FORMATS.length - 1];

  /* Mevcut mağazanın formatı yalnızca ADINDAN okunabiliyor. OSM'de
     109 Migros'un 94'ü düz "Migros" olarak kayıtlı; o mağazalar için
     format bilinmiyor ve tahmin edilmiyor. */
  function formatOfName(name) {
    const x = (name || '').toLowerCase();
    if (/macrocenter|maccenter/.test(x)) return 'Macrocenter';
    if (/\bmmm\b/.test(x)) return 'MMM';
    if (/\bmm\b/.test(x)) return 'MM';
    if (/jet/.test(x)) return 'Jet';
    if (/^m\s+migros|\bm\s+migros/.test(x)) return 'M';
    return null;
  }

  /* Rakip zincirlerin 2025 yayımlanmış rakamları.
     Huff çekicilik katsayıları artık tahmin değil, mağaza başına yıllık
     cirodan türetiliyor: gerçekleşen ciro, mağazanın çekim gücünün
     doğrudan ölçüsüdür.
       BİM   : 721 mlr ₺ / 14.473 mağaza  (ciro Mısır ve Fas'ı da içerir)
       ŞOK   : 279 mlr ₺ / 11.074 mağaza  (KAP)
       A101  : ~300 mlr ₺ / ~13.550 mağaza (ikincil kaynak, teyit edilemedi)
       CRFSA : 83,6 mlr ₺ / ~1.250 mağaza (KAP; 2025'te 6,54 mlr ₺ zarar)
     Not: A101'in sahibi Yeni Mağazacılık, 2025'te CarrefourSA'nın %89,28'ini
     satın aldı; markalar ayrı yürüyor.                                     */
  const CHAINS_FY2025 = {
    migros:    { rev: 412.8e9, stores: 3662,  src: 'Entegre Faaliyet Raporu' },
    carrefour: { rev:  83.6e9, stores: 1250,  src: 'KAP' },
    bim:       { rev: 721.0e9, stores: 14473, src: 'ikincil kaynak' },
    a101:      { rev: 300.0e9, stores: 13550, src: 'ikincil, teyitsiz' },
    sok:       { rev: 279.0e9, stores: 11074, src: 'KAP' }
  };
  /* Mağaza başına ciro → göreli çekicilik (Migros = 1.00).

     YUMUŞATMA: ham oran kullanılamaz, çünkü ağ yoğunluğunu iki kez sayar.
     BİM'in mağaza başına cirosu düşüktür çünkü 14.473 mağazası vardır ve
     her birinin hizmet alanı küçüktür — ama Huff bu küçük alanı zaten
     mesafe terimiyle hesaba katar. Ham oranı doğrudan çekicilik yapmak,
     aynı etkiyi ikinci kez cezalandırır. Bu yüzden üs uygulanır:
       0.0 = bütün zincirler eşit çekici (mesafe tek belirleyici)
       1.0 = ham ciro oranı (ağ yoğunluğu iki kez sayılır)
       0.5 = varsayılan, ikisinin geometrik ortası                        */
  const ATTRACT_EXP = 0.5;
  (function () {
    const base = CHAINS_FY2025.migros.rev / CHAINS_FY2025.migros.stores;
    for (const k in CHAINS_FY2025) {
      const c2 = CHAINS_FY2025[k];
      c2.revPerStore = c2.rev / c2.stores;
      c2.ratio   = c2.revPerStore / base;
      c2.attract = Math.pow(c2.ratio, ATTRACT_EXP);
    }
  })();

  /* İlçe konum değeri endeksi — kira ve yerel harcama gücü vekili.
     'veri' işaretli ilçeler kirametre.com'un ÖDENEN medyan kira/m²
     verisinden türetildi (İzmir geneli 275 ₺/m² = 1.00):
        Karşıyaka 297 · Konak 286 · Buca 267 · Bornova 263
     Bu veri ağırlıklı olarak KONUT kirasıdır; mağaza kirası için
     doğrudan kullanılmaz, ilçenin göreli konum değerini temsil eder.
     Ölçülen fark (0,96–1,08) elle yapılan ilk tahminden (0,65–1,70)
     çok daha dardır; 'tahmin' işaretli ilçeler bu gözleme göre
     sıkıştırıldı: yeni = 1 + (eski − 1) × 0,35.                      */
  const RENT_IDX = {
    'Karşıyaka':   { v: 1.08, src: 'veri' },
    'Konak':       { v: 1.04, src: 'veri' },
    'Buca':        { v: 0.97, src: 'veri' },
    'Bornova':     { v: 0.96, src: 'veri' },
    'Alsancak':    { v: 1.25, src: 'tahmin' },
    'Bayraklı':    { v: 1.09, src: 'tahmin' },
    'Balçova':     { v: 1.05, src: 'tahmin' },
    'Gaziemir':    { v: 1.02, src: 'tahmin' },
    'Narlıdere':   { v: 1.04, src: 'tahmin' },
    'Güzelbahçe':  { v: 1.02, src: 'tahmin' },
    'Karabağlar':  { v: 0.98, src: 'tahmin' },
    'Çiğli':       { v: 0.97, src: 'tahmin' },
    'Urla':        { v: 1.04, src: 'tahmin' },
    'Çeşme':       { v: 1.12, src: 'tahmin' },
    'Foça':        { v: 0.97, src: 'tahmin' },
    'Seferihisar': { v: 0.95, src: 'tahmin' },
    'Menemen':     { v: 0.91, src: 'tahmin' },
    'Torbalı':     { v: 0.91, src: 'tahmin' },
    'Menderes':    { v: 0.91, src: 'tahmin' },
    'Aliağa':      { v: 0.93, src: 'tahmin' },
    'Kemalpaşa':   { v: 0.90, src: 'tahmin' },
    'Dikili':      { v: 0.91, src: 'tahmin' },
    'Bergama':     { v: 0.88, src: 'tahmin' },
    'Ödemiş':      { v: 0.88, src: 'tahmin' },
    'Tire':        { v: 0.88, src: 'tahmin' }
  };
  const rentIdx = d => (RENT_IDX[d] || { v: 1.0, src: 'varsayılan' });


  const CO2_PER_KM = 0.192;          // kg CO₂ / km, hafif ticari araç
  const GRID_KM    = 1.0;            // analiz hücre boyu

  return { CORE, WIDE, DISTRICTS, DCS, CHAINS, OVERPASS, OSRM, METEO,
           CENTER, TRAFFIC, DEMAND, FIN, RENT_IDX, rentIdx, MIGROS_FY2025, CHAINS_FY2025, ATTRACT_EXP, FORMATS, formatFor, formatOfName, CO2_PER_KM, GRID_KM };
})();
