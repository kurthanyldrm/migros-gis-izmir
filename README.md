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
| **OpenFreeMap vektör döşemeleri** | POI ve mahalle verisi — Overpass çalışmadığında birincil kaynak | Evet, anahtarsız |
| **Valhalla** | 5/10/15 dakikalık gerçek sürüş izokronları | Evet, anahtarsız |
| **OpenFreeMap** | 3D görünüm için vektör döşemeler ve bina yükseklikleri | Evet, anahtarsız |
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

### 01 · Şube açma önerileri — ana çıktı
Tek düğme: sistem uygunluk yüzeyini çözer, aday sahaları çıkarır, her biri için Huff
talebini paraya çevirir ve **0–100 başarı skoru** üretir. Skorun beş bileşeni ayrı ayrı
gösterilir, kapalı kutu değildir: talep gücü (%25), finansal getiri (%30), geri dönüş
hızı (%20), risk payı (%15), rekabet konumu (%10).

Çıktı: en iyi saha, başarı yüzdesi, **yıllık net kâr**, geri ödeme süresi, IRR ve net
yeni müşteri sayısı; altında bütün adaylar sıralı.

### 02 · İzokron — gerçek sürüş erişimi
Valhalla yol ağı motorundan **5 / 10 / 15 dakikalık sürüş poligonları**. Voronoi'nin
kuş uçuşu varsayımının aksine gerçek servis alanını gösterir; araç, kurye ve yaya
modları ayrı hesaplanır.

### 03 · Uygunluk analizi (ağırlıklı çakıştırma)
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

### 04 · Model doğrulama ve kalibrasyon — projenin omurgası
Hocanın soracağı ilk soru: *"Modelin doğru olduğunu nereden biliyorsun?"*

Model işe yarıyorsa mevcut Migros mağazaları yüksek skorlu hücrelere düşmeli.
Sistem, gerçek mağaza hücrelerinin skor dağılımını boş hücrelerle karşılaştırıp
**AUC** (Mann-Whitney U) hesaplar: *rastgele bir gerçek mağaza hücresinin skoru,
rastgele bir boş hücreden kaç olasılıkla yüksek?* 0,50 kör tahmindir.

Doğrulamada iki düzeltme yapılır: yamyamlaşma cezası çıkarılır (o terim "mevcutlara
göre YENİ mağaza nereye" sorusuna aittir, her gerçek mağazayı haksız cezalandırırdı)
ve erişilebilirlik yalnızca rakiplerden hesaplanır (yoksa mağaza kendi varlığıyla
skorunu şişirir).

**Kalibrasyon** düğmesi ağırlıkları elle seçmek yerine, Migros'un gerçek yerleşimini
en iyi açıklayan kombinasyonu 400 denemelik rastgele aramayla bulur. Kriterlerin
**işareti de serbesttir**, yani bir kriterin yönü veriden öğrenilir.

**Bulgu:** elle seçilen ağırlıklarla AUC 0,60 (zayıf). Kalibrasyon sonrası **0,77
(güçlü)** — ve bulduğu ağırlıklar rekabet terimini **negatif** çeviriyor. Yani veri,
Migros'un rakiplerden kaçmadığını, tam tersine **rakiplerin yoğun olduğu ticari
koridorlara yerleştiğini** söylüyor (perakende aglomerasyonu). Tek başına
açıklayıcılıkta erişilebilirlik 0,75, nüfus 0,64, "rakipten uzaklık" ise 0,25 —
yani tersine çevrildiğinde 0,75. Bu, sunumun "yakındaki BİM/A101/ŞOK talebi
olumsuz etkiler" varsayımını verinin reddettiği anlamına geliyor.

### 05 · Kapsama boşlukları
Nüfuslu olup en yakın Migros'a eşik mesafeden uzak hücreler — hizmet açığı olan alanlar.
Eşik 0,5–6,0 km arasında ayarlanabilir.

### 06 · Huff modeli (1963) — pazar payı
Sunumun kaynakçasındaki Huff modeli burada çalışıyor. Müşterinin j mağazasını seçme
olasılığı = çekicilik ÷ mesafe^β, **tüm rakipler dahil** normalize edilir. Çekicilik
mağaza türünden türetilir (Macrocenter > AVM içi > süpermarket > büfe formatı).

Çıktı: her hücrede **Migros pazar payı** (ıraksak renk ölçeği: rakip güçlü ↔ nötr ↔
Migros güçlü) ve mağaza başına yakalanan talep payı. β kaydırıcısı mesafe duyarlılığını
değiştirir, yüzey anında yeniden çözülür.

### 07 · Duyarlılık analizi (Monte Carlo)
*"Ağırlıkları siz seçtiniz"* itirazının cevabı. Ağırlıklar yüzlerce kez rastgele
seçilir; her senaryoda ilk 8'e giren sahalar sayılır. Denemelerin ≥%60'ında listede
kalan sahalar **ağırlık seçiminden bağımsız olarak sağlam** adaylardır.

### 08 · Senaryo — "buraya mağaza açarsak ne olur?"
Haritaya sanal mağaza koyun. Sistem Huff'u ve kapsamayı yeniden çözüp öncesi/sonrası
farkı raporlar: Migros pazar payındaki puan değişimi, nüfus ağırlıklı ortalama
mesafedeki düşüş, kapanan hizmet açığı hücresi ve **hangi mevcut mağazadan ne kadar
pay çalındığı** (yamyamlaşma). Projeyi bir haritadan karar aracına çeviren modül.

### 09 · Rakip konumlandırma — sepet bazlı rekabet
Migros ile sert indirimciler aynı sepette yarışmaz. **BİM, A101 ve ŞOK** dar ürün
yelpazesiyle çalışır ve mağazalarının büyük kısmında **alkol satış ruhsatı yoktur**.
Model talebi ikiye ayırır:

| Sepet | Kapsam | Rakipler |
|---|---|---|
| **Temel** | ekmek, süt, temel gıda | bütün zincirler |
| **Geniş** | alkol, şarküteri, taze ürün, marka çeşidi | yalnız Migros ve CarrefourSA |

Huff her sepet için ayrı çözülür, sonuçlar harcama payıyla ağırlıklandırılır.

**Bulgu:** tek sepetli klasik Huff Migros'a **%31,1** pay verirken, geniş sepet payı
%38 alındığında birleşik pay **%52,3**'e çıkıyor — **21 puanlık yapısal avantaj**.
Bu fark ürün yelpazesinden ve alkol ruhsatından gelir ve indirimcilerin yoğun olduğu
mahallelerde büyür. Sunumun "yakındaki BİM/A101/ŞOK talebi olumsuz etkiler"
varsayımının neden fazla karamsar olduğunu da açıklar.

### 10 · Yatırım değerlendirme — kâr eder mi?
Her aday saha için talep paraya çevrilir. Üç yapısal karar modeli savunulabilir kılar:

1. **Ciro tahmin edilmez, çapalanır.** Kişi başı harcama uydurmak yerine, modeldeki
   ortalama Migros mağazasının yakaladığı müşteri sayısı Migros'un yayımladığı ortalama
   mağaza cirosuna eşitlenir; müşteri başına ciro buradan türetilir. Bu, OSM'nin eksik
   mağaza kapsamasından gelen ölçek hatasını da düzeltir.
2. **Yamyamlaşma düşülür.** Yakalanan talebin bir kısmı mevcut Migros mağazalarından
   çalınır; o kısım yeni ciro değildir. Bu düzeltme yapılmazsa model her yatırımı
   sistematik olarak olduğundan kârlı gösterir.
3. **Kapasite tavanı.** Bir mağaza alanının elverdiğinden fazlasını satamaz; büyük
   mağazalarda m² verimi düşer, personel alanla birlikte artar.

Çıktı: yıllık EBITDA, geri ödeme süresi, 10 yıllık NPV, IRR, başabaş müşteri sayısı ve
güvenlik payı; ayrıca **bu saha için en kârlı mağaza boyutu** ve hangi varsayımın kararı
tersine çevirebileceğini gösteren tornado grafiği.

### 11 · Kurye simülasyonu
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

Harita altındaki **zaman makinesi** ile saati kaydırın: trafik katsayısı ve sipariş
yoğunluğu saat dilimine göre değişir, 24 saati oynatıp yoğun saat davranışını izleyin.

### 10 · Filo boyutlandırma
Poisson varışlı kesikli olay kuyruğu. Her filo büyüklüğü için SLA aşım oranı, kurye
doluluğu ve bekleme süreleri simüle edilir; hedefi tutturan **en küçük kararlı filo**
önerilir. Hizmet süresi, çalıştırdığınız kurye simülasyonundan ölçülür.

### 11 · 3D şehir görünümü
MapLibre GL + OpenFreeMap vektör döşemeleri. Binalar gerçek yüksekliğiyle yükselir,
analiz yüzeyi **veri sütunlarına** dönüşür, kuryeler 3D sahnede rotaları üzerinde
ilerler. `R` tuşu otomatik dönüş.

---

## Klavye kısayolları
`S` akışı başlat/durdur · `O` tek sipariş · `A` uygunluk analizi · `H` Huff ·
`D` 3D görünüm · `R` 3D'de otomatik dönüş


## Finansal modelin çapaları — Migros 2025 raporlanan rakamları

Bu projenin en zayıf noktası finansal varsayımlar olabilirdi. Bütün büyük kalemler
Migros'un yayımladığı 2025 rakamlarından türetildi; tahmin edilen tek şey paylaşım
oranları ve bunlar arayüzde açıkça işaretli.

| Girdi | Nasıl türetildi | Değer |
|---|---|---|
| Ortalama mağaza cirosu | 412,8 milyar ₺ net satış ÷ ~3.662 ortalama mağaza | ~113 mn ₺/yıl |
| Ciro yoğunluğu | 412,8 milyar ₺ ÷ ~2,06 milyon m² ortalama satış alanı | ~200.000 ₺/m²/yıl |
| Ortalama mağaza alanı | 2,06 milyon m² ÷ 3.662 mağaza | ~563 m² |
| Personel | 55.872 kişi ÷ 2,089 milyon m² | 0,027 kişi/m² |
| Mağaza başı yatırım | 13,8 milyar ₺ capex, 259 yeni mağaza, **%50 paylaşım varsayımı** | ~26,6 mn ₺ (~47.000 ₺/m²) |
| Diğer giderler | Ortalama mağaza **%6,6 FAVÖK marjını** üretecek şekilde kalibre | cironun ~%8'i |

Önceki sürümde ciro yoğunluğu 120.000 ₺/m² varsayılmıştı; gerçek değer 200.000 çıktı,
yani model ciroyu sistematik olarak %40 eksik hesaplıyordu.


### Rakip zincirlerin gerçek verisi
Huff çekicilik katsayıları artık tahmin değil, zincirlerin yayımladığı 2025
rakamlarından türetiliyor:

| Zincir | 2025 cirosu | Mağaza | Mağaza başına | Ham oran | Çekicilik |
|---|---|---|---|---|---|
| Migros | 412,8 mlr ₺ | 3.662 | 113 mn ₺ | 1,00 | **1,00** |
| CarrefourSA | 83,6 mlr ₺ | ~1.250 | 67 mn ₺ | 0,59 | **0,77** |
| BİM | 721 mlr ₺ | 14.473 | 50 mn ₺ | 0,44 | **0,66** |
| ŞOK | 279 mlr ₺ | 11.074 | 25 mn ₺ | 0,22 | **0,47** |
| A101 | ~300 mlr ₺ | ~13.550 | 22 mn ₺ | 0,20 | **0,44** |

Önceki sürümde indirimciler için 0,80 yazıyordu — gerçeğin yaklaşık iki katı.

**Neden ham oran değil, karekökü?** Mağaza başına ciroyu doğrudan çekicilik yapmak
ağ yoğunluğunu iki kez sayar: BİM'in mağaza başına cirosu düşüktür çünkü 14.473
mağazası vardır ve her birinin hizmet alanı küçüktür — Huff bu küçük alanı zaten
mesafe terimiyle cezalandırır. Bu yüzden 0,5 üssü uygulanır (0 = bütün zincirler eşit,
1 = ham oran).

*Not: A101'in cirosu ikincil kaynaktan, teyit edilemedi. BİM'in cirosu Mısır ve Fas
operasyonlarını da içeriyor. A101'in sahibi Yeni Mağazacılık, 2025'te CarrefourSA'nın
%89,28'ini satın aldı.*

### İlçe konum değeri endeksi
Kira endeksi de elle yazılmış bir tahmindi. Dört ilçe için ödenen medyan kira/m²
verisi bulundu (İzmir geneli 275 ₺/m² = 1,00): Karşıyaka 1,08 · Konak 1,04 ·
Buca 0,97 · Bornova 0,96.

Ölçülen fark (0,96–1,08), ilk tahminimden (0,65–1,70) **çok daha dar**. Veri olmayan
ilçeler bu gözleme göre sıkıştırıldı ve arayüzde her ilçenin endeksi `veri` ya da
`tahmin` etiketiyle gösteriliyor.

*Sınır: bu veri ağırlıklı olarak konut kirasıdır. Mağaza kirası için doğrudan
kullanılmaz; ilçenin göreli konum değerini temsil eder ve ticari kira farklılaşması
daha geniştir.*

### Geniş sepet talebi mekânsal olarak değişir
Alkol ve geniş yelpaze avantajı her mahallede aynı değildir. Model bunu ölçer ama
**mahallelerin inanç ya da siyasi eğilimi hakkında çıkarım yapmaz** — doğrudan
gözlemlenebilir olanı sayar: alkol servisi yapan ya da alkol satan işletme yoğunluğu
(%70) ve yeme-içme yoğunluğu (%30).

Hücrenin geniş sepet payı = şehir tabanı × (0,45 … 1,55).

| Mahalle | Geniş sepet payı |
|---|---|
| Kılıç Reis, Ali Reis, Fevzi Paşa (Alsancak–Konak) | %59 |
| Efemçukuru, Belenbaşı, Kavacık (kırsal) | %17 |

Yani aynı büyüklükte iki mağazadan Alsancak'takinin indirimcilere karşı yapısal
avantajı, kırsaldakinin üç katından fazla.

*Sınır: İzmir genelinde OSM'de 120 alkol mekânı kayıtlı — gerçekte çok daha fazla.
Bu yüzden daha yoğun olan yeme-içme katmanı (1.849 nokta) destekleyici sinyal olarak
kullanılıyor. Ölçek göreli, mutlak değil.*

### Modellenmeyen rekabet — en kritik düzeltme
Veride yalnızca 414 zincir mağaza var. Bakkallar, yerel zincirler ve semt pazarları
yok. Bu yüzden Huff modeli Migros'a **%52** pay veriyor, açılan her yeni mağaza
**%61 yamyamlaşma** gösteriyor ve bütün yatırımlar zararda çıkıyordu.

Huff'a *artık seçenek* terimi eklendi: her hücrede mevcut seçeneklerin toplam
faydasının k katı kadar modellenmeyen arz varsayılır, k da Migros'un bölgedeki
gerçekçi payı (varsayılan %15) hedefine göre çözülür. Çok terimli seçim modellerinde
yeni bir seçenek diğerlerinden paylarıyla orantılı çaldığı için **yamyamlaşma oranı
matematiksel olarak Migros'un yerel payına eşittir** — %61 değil %15.

### Model kendini sınıyor
Karar kartı, modelin ürettiği mağaza EBITDA marjını Migros'un yayımladığı konsolide
FAVÖK marjıyla karşılaştırır. Tutmuyorsa maliyet varsayımları gerçekçi değildir.
Mevcut durumda model %7,2, Migros %6,6 — tutarlı.

### Aday seçimi artan değere göre
Adaylar ham talebe göre değil **artan değere** göre seçilir: 30 sahalık havuz tam
finansal değerlendirmeden geçirilip NPV'ye göre sıralanır. En yoğun hücre genelde
mevcut bir Migros'a yakındır; talep sıralamasında birinci, yatırım sıralamasında
geride olabilir.

**Örnek çıktı:** Karabağlar — başarı skoru %61, yıllık 11,6 milyon ₺ katkı,
3,2 yıl geri ödeme, %28 IRR.

## Erişilebilirlik ve arayüz
- **Kontrast:** bütün metin renkleri en koyu yüzeyde bile WCAG 2.2 AA eşiğinin
  (4,5:1) üzerinde; değerler `tools` ile ölçülerek seçildi.
- **Hedef boyutu:** WCAG 2.2 SC 2.5.8 uyarınca tüm tıklanabilir öğeler en az 24×24 CSS
  pikseli; kaydırıcı tutamakları 20 px + 24 px isabet alanı, sekmeler 44 px.
- **Ters piramit:** cevap en üstte, detaylar katlanabilir modüllerde (ilerlemeli
  açığa çıkarma) — bilgi yükünü azaltmak için.
- **Boş durumlar:** hiçbir panel boş başlamaz; ne yapılacağını ve ne çıkacağını anlatır.
- Katlanabilir başlıklar klavyeyle açılır, `aria-expanded` bildirir.

## Tasarım notu
Grafikler ve renk ölçekleri belirli kurallara göre kurulmuştur: sıralı büyüklük için
**tek tonlu** ölçek (gökkuşağı değil), kutupluluk için nötr gri orta noktalı **ıraksak**
ölçek, kategoriler için renk körlüğü ayrımı sayısal olarak doğrulanmış sabit sıralı
palet. Her grafikte eksen, birim ve referans çizgisi vardır; noktalara imleçle
gelince değer okunur.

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
├── js/models.js          Huff (sepet bazlı), doğrulama, kalibrasyon, duyarlılık,
│                        senaryo, yatırım değerlendirme, filo
├── js/view3d.js          MapLibre 3D sahne
├── js/sim.js             kurye simülasyon motoru
├── js/ui.js              telemetri, günlük, açılış dizisi
├── js/app.js             harita ve olay bağlantıları
├── js/seed-data.js       411 noktalı yerel OSM anlık görüntüsü
├── data/seed.json        aynı veri, JSON olarak
└── tools/harvest.py      veri setini yeniden üretmek için (Nominatim)
```

---

## Sınırlar ve dürüst notlar

- **Erişilebilirlik iki yerde farklı tanımlıdır.** Izgara analizinde perakende yoğunluğu
  vekil değişken olarak kullanılır; gerçek sürüş erişimi için ayrı izokron modülü vardır.
  Vekil değişken, rekabet kriteriyle kısmen aynı şeyi ölçer (ikisi de yakındaki mağaza
  sayısına dayanır) — kalibrasyonun elle seçilen ağırlıklardan daha iyi sonuç vermesinin
  sebeplerinden biri budur.
- **Huff çekiciliği mağaza alanı değil, tür vekilidir.** OSM'de satış alanı verisi
  güvenilir biçimde bulunmadığından format üzerinden atanmıştır.
- **Finansal çapalar rapordan, paylaşım oranları varsayım.** Ciro, satış alanı,
  personel ve toplam capex Migros'un 2025 raporundan alındı. Capex'in yeni mağazalara
  giden payı (%50) raporda yok, bizim varsayımımız — sonuca en çok etki eden tek
  varsayım budur ve tornado grafiğinde görünür.
- **Migros'un bölgedeki gerçek pazar payı (%15) bir varsayımdır** ve yamyamlaşma
  oranını doğrudan belirler. İzmir için yayımlanmış bir rakam bulunamadı.
- **Kira endeksi** ilçelerin göreli ticari cazibesine dayanan kendi tahminimizdir.
- **Sepet ayrımı bir modelleme varsayımıdır.** İndirimcilerin alkol ruhsatı ve ürün
  yelpazesi mağaza bazında değişir; model bunu zincir düzeyinde basitleştirir.
- **Kalibrasyon aynı veriyle hem eğitilir hem ölçülür.** Ayrı bir test kümesi yoktur;
  AUC değeri bu yüzden iyimser taraftadır. Rapora yazarken bunu belirtin.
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
