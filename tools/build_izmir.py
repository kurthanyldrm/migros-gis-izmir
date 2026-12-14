"""İzmir Büyükşehir açık verisini birleştirip js/izmir-data.js üretir.

Mahalle nüfusu (nüfus kayıtları) ile muhtarlık koordinatları (CBS) ayrı
veri setleri; (ilçe, mahalle) anahtarıyla eşleştirilir. Eşleşmeyenler
raporlanır — sessizce atılmaz.
"""
import csv, json, re, sys, unicodedata
from collections import defaultdict

sys.stdout.reconfigure(encoding="utf-8")
D = "data/izmir/"


def norm(s):
    """Eşleştirme anahtarı: büyük/küçük, Türkçe karakter ve noktalama farkını siler."""
    s = (s or "").strip().upper()
    for a, b in (("İ", "I"), ("Ş", "S"), ("Ğ", "G"), ("Ü", "U"), ("Ö", "O"), ("Ç", "C"), ("I", "I")):
        s = s.replace(a, b)
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\b(MAHALLESI|MAHALLES|MAH|MH)\b", "", s)
    s = re.sub(r"[^A-Z0-9]+", "", s)
    return s


def tr_title(s):
    """Türkçe'ye uygun başlık biçimi: BARIŞ -> Barış, İZMİR -> İzmir."""
    out = []
    for w in (s or "").split():
        if not w:
            continue
        first = w[0]
        rest = w[1:]
        rest = rest.replace("I", "ı").replace("İ", "i")
        out.append(first + rest.lower())
    return " ".join(out)


def rows(fn):
    with open(D + fn, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f, delimiter=";")


def num(s):
    """'38,4544' → 38.4544"""
    try:
        return float(str(s).strip().replace(",", "."))
    except Exception:
        return None


def main():
    # 1 · mahalle nüfusu
    pop, gizli = {}, []
    for r in rows("mahalle_nufus.csv"):
        k = (norm(r["ILCE_ADI"]), norm(r["MAHALLE_ADI"]))
        vals = [str(r.get("NUFUS_ERKEK_TOPLAM") or "").strip(),
                str(r.get("NUFUS_KADIN_TOPLAM") or "").strip()]
        # 'C' = TÜİK gizlilik işareti (çok küçük nüfus). Sıfır sayılmaz, atlanır.
        if not all(v.isdigit() for v in vals):
            gizli.append(f'{r["ILCE_ADI"]}/{r["MAHALLE_ADI"]}')
            continue
        pop[k] = pop.get(k, 0) + int(vals[0]) + int(vals[1])
    if gizli:
        print(f"gizlilik işaretli    : {len(gizli):5d}  ({', '.join(gizli[:4])}…)")
    print(f"mahalle nüfus kaydı : {len(pop):5d}  · toplam {sum(pop.values()):,}".replace(",", "."))

    # 2 · muhtarlık koordinatları
    coord = {}
    for r in rows("muhtarliklar.csv"):
        lat, lon = num(r.get("ENLEM")), num(r.get("BOYLAM"))
        if lat is None or lon is None:
            continue
        if not (37.5 < lat < 39.5 and 26.0 < lon < 29.0):
            continue
        k = (norm(r["ILCE"]), norm(r["MAHALLE"]))
        coord.setdefault(k, (round(lat, 5), round(lon, 5), r["ILCE"].strip(), r["MAHALLE"].strip()))
    print(f"muhtarlık koordinatı: {len(coord):5d}")

    # 3 · bina sayıları (hane yoğunluğu vekili)
    bina = {}
    try:
        for r in rows("bina_sayilari.csv"):
            kk = {norm(x): x for x in r}
            ilce = r.get(kk.get("ILCEADI") or kk.get("ILCE") or "", "")
            mah = r.get(kk.get("MAHALLEADI") or kk.get("MAHALLE") or "", "")
            n = next((r[c] for c in r if "BINA" in norm(c) or "SAYI" in norm(c)), 0)
            try:
                bina[(norm(ilce), norm(mah))] = int(float(str(n).replace(",", ".")))
            except Exception:
                pass
    except Exception as e:
        print("bina sayıları okunamadı:", e)

    # 3b · su aboneliği: hane sayısı ve hane başına tüketim (refah vekili)
    su = {}
    try:
        raw = json.load(open(D + "su_ozet.json", encoding="utf-8"))
        for k, v in raw.items():
            a, b = k.split("|")
            su[(a, b)] = v
        print(f"su verisi mahalle   : {len(su):5d}")
    except Exception as e:
        print("su verisi yok:", e)

    # 4 · birleştir
    out, miss_c, miss_p = [], [], []
    for k, p in pop.items():
        if k in coord:
            lat, lon, ilce, mah = coord[k]
            sv = su.get(k) or {}
            out.append({"n": tr_title(mah), "d": tr_title(ilce), "p": p,
                        "lat": lat, "lon": lon, "b": bina.get(k),
                        "h": sv.get("hane"), "w": sv.get("tuk")})
        else:
            miss_c.append(k)
    for k in coord:
        if k not in pop:
            miss_p.append(k)

    matched = sum(o["p"] for o in out)
    total = sum(pop.values())
    print(f"\neşleşen mahalle     : {len(out):5d}  · nüfus {matched:,}".replace(",", "."))
    print(f"koordinatı yok      : {len(miss_c):5d}  · nüfus "
          f"{sum(pop[k] for k in miss_c):,}".replace(",", "."))
    print(f"nüfusu yok (koord.) : {len(miss_p):5d}")
    print(f"kapsama             : %{matched / total * 100:.1f}")

    if miss_c[:8]:
        print("\neşleşmeyen örnekler:", ", ".join("/".join(k) for k in miss_c[:8]))

    # 5 · semt pazarları
    pazar = []
    for r in rows("pazar_yerleri.csv"):
        lat, lon = num(r.get("ENLEM")), num(r.get("BOYLAM"))
        if lat is None or lon is None or not (37.5 < lat < 39.5 and 26.0 < lon < 29.0):
            continue
        gun = ""
        m = re.search(r"(Pazartesi|Salı|Çarşamba|Perşembe|Cuma|Cumartesi|Pazar)",
                      r.get("ACIKLAMA") or "", re.I)
        if m:
            gun = m.group(1).title()
        pazar.append({"n": (r.get("ADI") or "").strip(), "d": tr_title((r.get("ILCE") or "").strip()),
                      "lat": round(lat, 5), "lon": round(lon, 5), "g": gun})
    print(f"semt pazarı         : {len(pazar):5d}")
    withH = sum(1 for o in out if o.get("h"))
    print(f"hane verisi eşleşen : {withH:5d} / {len(out)}")

    # 6 · SEGE-2022 ilçe sosyo-ekonomik gelişmişlik endeksi
    sege = []
    try:
        sege = json.load(open(D + "sege.json", encoding="utf-8"))
        print(f"SEGE ilçe           : {len(sege):5d}")
    except Exception as e:
        print("SEGE yok:", e)

    with open("js/izmir-data.js", "w", encoding="utf-8") as f:
        f.write("// İzmir Büyükşehir Belediyesi Açık Veri Portalı (acikveri.bizizmir.com)\n")
        f.write("// Mahalle nüfusu: 'Cinsiyete Göre Mahalle Nüfus Bilgileri'\n")
        f.write("// Koordinatlar  : 'Muhtarlıklar' (İZBB CBS)\n")
        f.write("// Semt pazarları: 'Semt Pazar Yerleri'\n")
        f.write(f"window.IZ_MAHALLE = {json.dumps(out, ensure_ascii=False, separators=(',', ':'))};\n")
        f.write(f"window.IZ_PAZAR = {json.dumps(pazar, ensure_ascii=False, separators=(',', ':'))};\n")
        f.write("// SEGE-2022: Sanayi ve Teknoloji Bakanlığı, İlçelerin Sosyo-Ekonomik\n")
        f.write("// Gelişmişlik Sıralaması 2022 — ilçe bazlı resmî endeks.\n")
        f.write(f"window.IZ_SEGE = {json.dumps(sege, ensure_ascii=False, separators=(',', ':'))};\n")
        f.write(f"window.IZ_META = {json.dumps({'matched': len(out), 'pop': matched, 'coverage': round(matched / total * 100, 1), 'pazar': len(pazar)}, ensure_ascii=False)};\n")
    print("\njs/izmir-data.js yazıldı")


if __name__ == "__main__":
    main()
