# İZMİR GIS COMMAND
### Migros Ticaret A.Ş. — CBS Tabanlı Mağaza Yeri Planlama ve Teslimat Rotası Optimizasyonu

MIS 4402 / GIS in Business · Yaşar Üniversitesi
Bora Kalfaoğlu · Kurthan Yıldırım · Kadir Berk Yörük

Sunumdaki öneriyi çalışan bir karar destek sistemine dönüştüren tek sayfalık web uygulaması.
Tamamı ücretsiz ve açık API'lerle çalışır; hiçbir API anahtarı gerekmez.

---

## Çalıştırma

**`baslat.cmd` dosyasına çift tıklayın.** Yerel sunucu açılır ve tarayıcı
`http://127.0.0.1:8777` adresine gider. Kapatmak için konsol penceresini kapatın.

Python yoksa `index.html` doğrudan açılabilir; harita ve API'ler yine çalışır.

Sunumda internet olmasa bile uygulama açılır — 411 noktalı yerel veri seti devreye girer.

---

## Kullanılan veri kaynakları

| Kaynak | Ne için | Ücretsiz mi |
|---|---|---|
| **Overpass API** (OpenStreetMap) | Migros ve rakip mağaza konumları, canlı sorgu | Evet, anahtarsız |
| **Nominatim** (OpenStreetMap) | Yedek mağaza araması + sipariş adreslerinin ters jeokodlanması | Evet, anahtarsız |
| **OSRM** (Open Source Routing Machine) | Gerçek karayolu ağı üzerinde rota geometrisi, mesafe ve sürüş süresi; çok hedefli süre matrisi | Evet, anahtarsız |
| **Open-Meteo** | İzmir canlı hava durumu — teslimat süresi katsayısını etkiler | Evet, anahtarsız |
| **Esri World Dark Gray Canvas** | Harita altlığı | Evet, anahtarsız |
| **TÜİK ADNKS** | İlçe nüfusları (koda gömülü, yaklaşık değerler) | — |
| **Leaflet · Turf.js · Leaflet.heat** | Harita motoru ve mekânsal geometri | Açık kaynak |

Mağaza verisi ODbL lisanslıdır (© OpenStreetMap katkıcıları).

### Veri stratejisi — üç kademeli
1. Sayfa açılır açılmaz **yerel anlık görüntü** (411 nokta) çizilir, bekleme yok.
2. Arka planda **dört Overpass aynası paralel** sorgulanır; ilk geçerli yanıt kazanır.
3. Overpass yanıt vermezse **Nominatim**'e düşülür. Gelen canlı kayıtlar yerel veriyle
   birleştirilir (aynı OSM kimliği veya 70 m içindeki aynı zincir tekrar sayılmaz).

---

## Modüller

### 01 · Veri katmanları
Migros mağazaları, rakip marketler (BİM / A101 / ŞOK / CarrefourSA), rekabet ısı haritası,
Voronoi etki alanları, önerilen dağıtım merkezleri ve mağaza→DM tahsis ağı.

### 02 · Uygunluk analizi (ağırlıklı çakıştırma)
İzmir metropol çekirdeği **1 km² hücrelik ızgaraya** bölünür. Her hücre için dört kriter
hesaplanır, 0–1 aralığına normalize edilir (%98'lik dilimle uç değer kırpması) ve
kaydırıcılardaki ağırlıklarla birleştirilir:

| Kriter | Nasıl hesaplanıyor |
|---|---|
| **Nüfus potansiyeli** | İlçe merkezlerinden Gauss çekirdekli yoğunluk yüzeyi (σ = ilçe yarıçapı × 0,62) |
| **Rekabet baskısı** (ters) | 2 km içindeki rakip marketler, mesafeyle sönümlenmiş: Σ 1/(0,35 + d) |
| **Erişilebilirlik** | 1,5 km içindeki toplam perakende yoğunluğu — *ticari sokak varlığı vekil değişkeni* |
| **Yamyamlaşma cezası** | En yakın mevcut Migros'a Gauss yakınlık cezası (σ = 1,2 km) |

Skor değişince harita anında yeniden çizilir. En yüksek skorlu, birbirinden **en az 2,5 km**
uzak 8 aday saha işaretlenir ve **GeoJSON** olarak dışa aktarılabilir (QGIS/ArcGIS'te açılır).

**Kara/yerleşim maskesi:** 1,25 km içinde hiç perakende noktası olmayan hücreler analiz
dışıdır. Marketler yalnızca karada ve yerleşim içinde bulunduğundan bu, İzmir Körfezi'ni
ve boş kırsal alanları ayrı bir kıyı verisi gerektirmeden eler.

### 03 · Kapsama boşlukları
Nüfuslu olup en yakın Migros'a eşik mesafeden uzak hücreler — hizmet açığı olan alanlar.
Eşik 0,5–6,0 km arasında ayarlanabilir.

### 04 · Kurye simülasyonu
Haritaya tıklayın ya da otomatik akışı başlatın:

1. Sipariş noktası **Nominatim ile ters jeokodlanır** (gerçek mahalle/cadde adı).
2. **Mağaza ataması** — iki strateji karşılaştırmalı:
   - *Optimize:* en yakın 5 mağaza için OSRM süre matrisi çekilir, en kısa sürüşlü seçilir.
   - *Naif:* yalnızca kuş uçuşu en yakın mağaza.
3. **Rotalama** — OSRM'den gerçek yol geometrisi alınır, kurye bu çizgi üzerinde hareket eder.
4. **Toplu teslimat** — aynı mağazadan en fazla 3 sipariş birleştirilir, duraklar
   *en yakın komşu* sezgiseliyle sıralanır.
5. **Süre modeli:** hazırlık 6 dk + (sürüş süresi × saat dilimi trafik katsayısı × hava
   katsayısı) + durak başına 2 dk teslim.

Sağ paneldeki **Optimize vs Naif** göstergesi iki stratejinin sipariş başına km değerini
karşılaştırır — ölçülen kazanım tipik olarak **%20–30** aralığındadır.

---

## Klavye kısayolları
`S` akışı başlat/durdur · `O` tek sipariş · `A` uygunluk analizi

---

## Dosya yapısı

```
migros-gis/
├── index.html            arayüz iskeleti
├── baslat.cmd            tek tıkla çalıştırma
├── css/app.css           komuta merkezi teması
├── js/config.js          ilçe nüfusları, dağıtım merkezleri, uç noktalar
├── js/api.js             Overpass · Nominatim · OSRM · Open-Meteo katmanı
├── js/analysis.js        ızgara, nüfus yüzeyi, ağırlıklı çakıştırma, Voronoi, tahsis
├── js/sim.js             kurye simülasyon motoru
├── js/ui.js              telemetri, günlük, açılış dizisi
├── js/app.js             harita ve olay bağlantıları
├── js/seed-data.js       411 noktalı yerel OSM anlık görüntüsü
├── data/seed.json        aynı veri, JSON olarak
└── tools/harvest.py      veri setini yeniden üretmek için (Nominatim)
```

---

## Sınırlar ve dürüst notlar

- **Erişilebilirlik vekil değişkendir.** Gerçek erişilebilirlik için yol ağı üzerinde
  isokron (servis alanı) analizi gerekir; burada perakende yoğunluğu vekil olarak kullanıldı.
- **Nüfus yüzeyi yaklaşıktır.** İlçe merkezlerinden Gauss dağıtımla türetilmiştir;
  mahalle düzeyinde TÜİK verisi veya nüfus ızgarası daha doğru sonuç verir.
  Rapora yazmadan önce ilçe nüfuslarını TÜİK'ten güncel değerlerle doğrulayın.
- **Dağıtım merkezleri önerilmiştir**, Migros'un gerçek tesisleri değildir.
- **OSM veri bütünlüğü sınırlıdır** — özellikle ŞOK ve CarrefourSA eksik temsil ediliyor
  olabilir. Bu, rekabet katmanını bir miktar eksik gösterir.
- **OSRM açık demo sunucusu** hız sınırlıdır; yanıt vermezse sistem kuş uçuşu × 1,32
  tahminine düşer ve rotayı kesikli çizgiyle gösterir.
- Bu akademik bir çalışmadır. Migros'un kurumsal sistemleriyle bağlantısı yoktur,
  hiçbir iç veri kullanılmamıştır.
