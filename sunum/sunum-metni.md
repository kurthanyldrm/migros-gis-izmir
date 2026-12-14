# Sunum metni — MIS 4412 GIS in Business
**Migros Mağaza Yeri Karar Destek Sistemi · İzmir**
Bora Kalfaoğlu · Kurthan Yıldırım · Kadir Berk Yörük

Toplam 26 slayt, yaklaşık **20 dakika** + soru. Slaytlar İngilizce olduğu için
konuşma metni de İngilizce yazıldı; *italik* satırlar sahne yönergesidir, okunmaz.

| Kim | Slayt | Süre | Konu |
|---|---|---|---|
| **Bora** | 1 – 8 | ~6 dk | Problem, Migros, neden CBS, kapsamın değişmesi |
| **Kurthan** | 9 – 15 | ~8 dk | Araçlar, veri, **canlı demo**, model, doğrulama |
| **Kadir Berk** | 16 – 26 | ~7 dk | Bulgular, öneri, sınırlar, röportaj, sonuç |

**Demodan önce:** siteyi sunumdan ÖNCE aç, bir kez çalıştır, sekmeyi açık bırak.
Yedek: slayt 12'deki ekran görüntüsü. İnternet yoksa demo atlanır, metinde yazıyor.

---

## BORA KALFAOĞLU — slayt 1 → 8

### Slayt 1 — Başlık
Good morning. We are Bora, Kurthan and Kadir Berk, and this is our GIS in Business
project on Migros store location planning in İzmir.

One thing before we start: this is not a proposal any more. We built it. The address
is on the screen and the QR code opens it — you can follow along on your own phone
while we talk.

*Duraksa, hoca telefonunu çıkarsın diye 2 saniye bekle.*

### Slayt 2 — Project aim
Our question was simple: how can GIS help Migros make better decisions? We set out
to work on store locations, delivery routes and a spatial database for İzmir.

### Slayt 3 — About Migros
Some scale first. Migros ended 2025 with 3,792 stores, 2,103 of them serving online
orders, and opened 259 new stores in a single year. That is five new stores a week.

Every one of those 259 openings is an investment decision. That is the decision we
wanted to help with.

### Slayt 4 — Business problems
Growth makes those decisions harder. A badly chosen site has low demand, or it sits
so close to an existing Migros that it just moves customers around. Competitors
affect demand. Distances drive cost.

### Slayt 5 — Digital services and GIS
Migros already runs Sanal Market, Hemen and Yemek. These are public facts. What we
list underneath are GIS methods that *could* support them — we are not claiming to
know Migros's internal systems.

### Slayt 6 — Store location planning
This was our original plan for site selection: population, competition,
accessibility, then a weighted overlay to rank candidates.

### Slayt 7 — From proposal to a working system
And this is where we changed course.

We dropped delivery routing. Not because it is uninteresting, but because the store
location decision is where the money is actually committed, and because public data
supports it properly while realistic order data does not exist publicly.

So instead of describing four analyses, we built one of them properly. It runs in a
browser, it is live at that address, and it answers four questions: where to open,
how large to build, how much profit to expect, and how much of that profit is just
taken from Migros's own nearby stores.

### Slayt 8 — Proposed GIS solution
The four connected analyses, with the fourth now being financial appraisal rather
than vehicle routing.

Kurthan will show you what it actually does.

*Yerini Kurthan'a bırak.*

---

## KURTHAN YILDIRIM — slayt 9 → 15

### Slayt 9 — Software and hardware
We proposed QGIS or ArcGIS. We ended up using neither.

Everything runs in the browser: Leaflet for the 2D map, MapLibre GL for the 3D view,
and the analysis itself written in JavaScript. Data comes from OpenStreetMap,
OpenFreeMap, Nominatim, OSRM, Valhalla and Open-Meteo — no API keys, no accounts.
It is hosted on GitHub Pages, so there is no server and no running cost.

That matters for a student project, but it also matters for a real one: anyone in
the company can open it without installing anything or buying a licence.

### Slayt 10 — Data sources
This is the part we are most pleased with, because none of it is invented.

Population comes from TÜİK ADNKS 2025 for the districts, and from İzmir Metropolitan
Municipality's open data for 1,212 individual neighbourhoods. Household counts come
from İZSU water subscriptions — 1.2 million of them. Affluence comes from the
Ministry's SEGE-2022 index. Retail geography comes from OpenStreetMap: 109 Migros
stores and 302 competitors, plus 11,309 points of interest.

And every financial number is anchored to Migros's own published FY2025 results.
We did not guess what a store earns; we started from 412.8 billion lira of net sales
across 3,792 stores.

### Slayt 11 — The system
One screen. Decision on the left, map in the middle, money on the right.

### Slayt 12 — The system in use  ·  **CANLI DEMO**
*Tarayıcıya geç. Hazır sekme açık olsun.*

Rather than talk about it, let me run it.

*"Şube önerilerini hesapla" düğmesine bas. Beş saniye bekle.*

That is the whole province scored, thirty candidate sites appraised, in about five
seconds. The best site is Barış in Karabağlar.

*Haritada 1 numaralı elması göster.*

On the left, the ranked sites. In the middle, the suitability surface — notice the
sea and the empty hills are excluded, because we mask out anything with no
settlement around it. On the right, the complete profit and loss: revenue, rent,
staff, logistics, EBITDA, payback, IRR, net present value.

*Harita görünümlerinden "Baskın zincir"e tıkla.*

And this layer shows who actually owns each neighbourhood — orange is Migros, red is
BİM, yellow is Şok. You can see immediately where we are weak.

*Mevcut bir Migros'a tıkla (Bostanlı iyi örnek).*

You are not limited to our shortlist. Click an existing store and you get that store:
what it captures, what it earns, where it ranks among the 109, and who is around it.
This one in Bostanlı is a perfectly average store — and look at this line: eight other
Migros stores within a kilometre and a half. That is why our model scores a *new* store
here poorly. It is not saying Bostanlı is a bad area. It is saying we are already there.

*Haritada boş bir yere tıkla.*

And click anywhere on the map, and it appraises that exact spot. Any point in İzmir,
in about a second.

*Slayta dön.*

### Slayt 13 — How the model decides
Four steps. A suitability surface on a one-square-kilometre grid. Then the Huff
model from 1963 — each neighbourhood splits its spending between all nearby stores
according to their size and distance. Then cannibalisation: a new Migros also takes
customers from existing Migros stores, and we subtract that. Then the profit and
loss, calibrated so that an average store reproduces Migros's published 6.6 per cent
EBITDA margin.

That last point is the discipline: if our model cannot reproduce the margin Migros
actually reports, it has no business predicting a new store's margin.

### Slayt 14 — Does the model work?
This is the question we think matters most, and it is the one we could actually test.

Migros has already opened 109 stores in İzmir. If our model is any good, it should
score those locations highly without ever being told where they are.

With weights we chose ourselves, it scored 0.769 on the AUC statistic. Better than
chance, but it was our opinion.

So we let the model learn the weights from the real store locations. It reached
0.890. Fifty-one of the sixty-two real store cells land in the best-scoring twenty
per cent of the map. Random guessing would put twenty per cent there.

### Slayt 15 — Validation result
You can see the separation. Real store cells score high, empty cells score low.

So when the model recommends a new site, it is recommending it with the same logic
that reproduces decisions Migros already made.

*Yerini Kadir Berk'e bırak.*

---

## KADİR BERK YÖRÜK — slayt 16 → 26

### Slayt 16 — What the data taught us
Three things surprised us.

First, and this contradicts our own proposal: distance from competitors got a
**negative** weight, minus thirteen. Migros does not avoid BİM and A101. It opens next
to them. Retail clusters, because footfall clusters.

Second, Migros and the discounters site differently. Population matters far more to
Migros — plus twenty against plus three. Parking matters to Migros and actively
works against the discounters. Commercial density matters more to them than to us.

Third, the strongest learned weights are parking access, commercial density and
household water use — all at plus fifteen, all ahead of raw population at plus seven.

And fourth, a suggestion that paid off: clothing chains and malls pick the most
accessible points in a city, so we used their locations as a centrality measure. On its
own it scores 0.789, and it lifted the whole model from 0.883 to 0.890.

And one honest negative: we tested alcohol retail density as a proxy for affluence.
It turned out to track commercial density, not income, and removing it barely
changed accuracy. So we removed it. A variable that does not earn its place does not
stay.

### Slayt 17 — A bias we found in our own data
This is the slide we are most proud of, because it is the one where we caught
ourselves being wrong.

Our first working version said Migros was the leading chain for 82 per cent of İzmir's
population. We did not believe it. Migros's own published figures put it at 23 per cent
of the five chains' revenue.

The cause was in the data, not the maths. OpenStreetMap does not record the chains
equally. Nationally BİM has 14,473 stores to Migros's 3,662 — four times as many. In
İzmir, OpenStreetMap lists 109 of each. The discounters are systematically under-mapped,
and our model read that as Migros dominance.

So we weighted each mapped store by how many real stores of its chain it stands for:
Migros one, CarrefourSA 1.9, A101 3.5, BİM 4.0, ŞOK 5.8. Leadership became BİM 44 per
cent, Migros 28, A101 15, ŞOK 12.

And here is the part that matters: that correction uses only store counts. It was never
fitted to the revenue figures. Yet it lands close to the published revenue split. Two
independent sources agreeing is the strongest evidence we have that the model is sound.

*Slaytta "model kendini sınıyor" bölümünü gösterebilirsin — uygulamada canlı duruyor.*

### Slayt 18 — The recommendation
Here is the answer the system gives.

Barış, in Karabağlar — and the model also tells us what to build there: an MMM Migros
of about 1,700 square metres. It tests every size from 450 to 2,300 square metres at
every site and keeps the most profitable one.

Twenty-one million lira of net profit a year on 304 million lira of sales. Payback in
3.8 years, 23 per cent IRR, 39 million lira of net present value on a 80 million lira
investment.

And the number we think is the most useful one on this slide: of the 16,570
customers it captures, 2,683 come out of existing Migros stores. Only 13,887 are
genuinely new. A model that did not subtract that would make every site look good.

It breaks even at 8,052 customers, so it has a 72 per cent margin of safety.

And one more thing, which we think is the most important sentence on this slide: the
model's own verdict is *evaluate*, not *open*. The net present value falls just short of
half the capital cost, which is the threshold we set for an unqualified yes. We are
showing you a model that is willing to say "not quite" about its own best answer.

### Slayt 18 — How large should it be?
The system also answers the size question. It tries every Migros format — Jet, M,
MM, MMM — and keeps the most profitable. The top five sites get MMM stores of 1,400 to 1,700
square metres; the quieter ones in Buca and Gaziemir get MM stores of 1,000 to 1,200. Bigger stores attract more customers, but they also pay
more rent and more staff, so profit peaks and then falls.

### Slayt 19 — What we can and cannot claim
We want to be straight about the limits.

The revenue and margin assumptions are anchored to published results. The siting
model is validated against 109 real stores. Those two we stand behind.

But rents are data-backed for only four districts; the other twenty-one are our
estimates, and the system marks which is which. And only fifteen of the 109 Migros
stores publish their format, so we show those fifteen and we do not guess the other
ninety-four.

We would rather tell you what we do not know than hide it in an average.

### Slayt 20 — Live demo
The address is on the screen and on the QR code on the first slide. It works on any
browser, desktop or phone, with nothing to install.

*İsteyen varsa burada ikinci kez açtır; yoksa geç.*

### Slayt 21 — Interview target
Our interview target is Alper Şerif Koçak, who directs investment development and
real estate at Migros — the department that makes exactly this decision. We
identified him from public sources; the interview is not completed.

### Slayt 22 — Interview questions (1/2)
These are our questions with research-based preliminary answers. They are our
answers, not his testimony.

### Slayt 23 — Interview questions (2/2)
The same for the remaining questions.

### Slayt 24 — What this gives Migros
To close: we started with a proposal to describe four GIS analyses. We finished with
a working system that produces a ranked shortlist of thirty sites, an honest profit
figure for each, and a method tested against Migros's own decisions.

The next step is not more code. It is confirming the rent and capital assumptions
with someone inside the company, and then running the same model on a second
province.

### Slayt 25 — References
Our sources. All public, all checked this month, and no internal company data used.

Thank you — we are happy to take questions, and the system is live if you would like
us to test a specific neighbourhood.

---

## Muhtemel sorular ve kısa cevaplar

**"Veriler gerçek mi?"**
Nüfus TÜİK ve İzmir Büyükşehir açık verisi, hane sayısı İZSU abonelikleri, gelişmişlik
SEGE-2022, mağazalar OpenStreetMap, finansallar Migros FY2025. Kira tahminleri hariç
hepsi kaynaklı; uygulamadaki "Veri künyesi" düğmesi her satırın kaynağını gösteriyor.

**"AUC nedir?"**
Rastgele bir gerçek mağaza hücresi ile rastgele bir boş hücre seçsek, modelin gerçek
olana daha yüksek puan verme olasılığı. 0,5 yazı tura demek; bizimki 0,882.

**"Neden kurye/rota kısmını yaptınız da sildiniz?"**
Gerçek sipariş verisi kamuya açık değil. Uydurma siparişle rota optimize etmek
gösterişli ama hiçbir şey kanıtlamaz. Yatırım kararı ise açık veriyle gerçekten
desteklenebiliyor.

**"Demoda sayılar slayttakinden farklı çıktı"**
Mağaza listesi OSM'den canlı çekiliyor, her yüklemede birkaç nokta oynayabiliyor.
Birkaç yüz müşterilik fark bundan. Kusur değil, canlı veriyle çalışmanın sonucu.

**"Rakamlar niye bu kadar iyi?"**
İyi değil, ortalama: modelin ürettiği marj %7,2, Migros'un açıkladığı %6,6. Fark
%0,6 puan ve bunu uygulama ekranda gösteriyor.

**"Bir rakip oraya açarsa?"**
Haritaya deneme mağazası koyma özelliği var; rakip zinciri seçip aynı noktaya
koyarsanız bizim mağazanın payı ve kârı yeniden hesaplanıyor.

**"Neden 'AÇ' değil de 'DEĞERLENDİR' diyor?"**
NPV 39,1 mn ₺, yatırım 79,9 mn ₺. Koyduğumuz eşik: NPV sermayenin yarısını geçmeli.
39,1 < 40,0, yani kıl payı altında. Eşiği gevşetip "AÇ" yazdırabilirdik, yazmadık.

**"Mağaza boyutlarını bilmiyorsanız model nasıl güvenilir olsun?"**
Bilmediğimizi saklamıyoruz. 109 Migros'un 94'ünün formatı kamuya açık değil, hepsi
ortalama boy sayılıyor. Bunun yan etkisi modelin yeni mağazalara fazla iyimser
bakmasıydı; biz de tahmini İzmir'in en iyi mağazasının 1,2 katıyla sınırladık.
Uydurma bir sayı koymaktansa gözlemle frenlemeyi tercih ettik.

**"Kaç kişi ne yaptı?"**
*Bunu kendiniz cevaplayın — gerçek dağılımı söyleyin.*
