"""Demografik profil cikarimi icin OSM POI'lerini toplar (Overpass).
Tek seferlik; sonucu js/demo-data.js dosyasina yazar."""
import json, subprocess, sys, time

sys.stdout.reconfigure(encoding="utf-8")
EP = "https://overpass.monicz.dev/api/interpreter"
BBOX = "38.10,26.25,38.92,27.48"          # Izmir genel

# kategori -> Overpass filtreleri
CATS = {
    # yasli nufus vekili
    "health": ['["amenity"~"^(pharmacy|doctors|clinic|hospital|social_facility|nursing_home)$"]',
               '["healthcare"]'],
    # genc aile / cocuk
    "family": ['["amenity"~"^(kindergarten|school|childcare)$"]',
               '["leisure"="playground"]',
               '["shop"~"^(toys|baby_goods)$"]'],
    # ogrenci / genc yetiskin
    "young":  ['["amenity"~"^(university|college|library)$"]',
               '["building"="university"]'],
    # gece hayati ve alkol talebi
    "alcohol": ['["amenity"~"^(bar|pub|nightclub)$"]',
                '["shop"~"^(alcohol|wine|beverages)$"]'],
    # harcama gucu vekili
    "afflu":  ['["amenity"="bank"]',
               '["shop"~"^(jewelry|boutique|optician|perfumery|furniture|car)$"]',
               '["leisure"="fitness_centre"]'],
    # genel ticari canlilik
    "retail": ['["amenity"~"^(cafe|restaurant|fast_food)$"]'],
}


def fetch(filters):
    """curl kullanilir: Overpass 307 ile yonlendiriyor ve urllib POST'u
    yonlendirmede tasimiyor."""
    body = "".join(f"nwr{f}({BBOX});" for f in filters)
    q = f"[out:json][timeout:180];({body});out center;"
    p = subprocess.run(
        ["curl", "-sL", "--max-time", "280", "-A",
         "izmir-gis-student-project/1.0 (academic coursework)",
         "-G", "--data-urlencode", "data=" + q, EP],
        capture_output=True, timeout=300)
    return json.loads(p.stdout.decode("utf-8"))


def main():
    out = {}
    for cat, filters in CATS.items():
        for attempt in range(3):
            try:
                j = fetch(filters)
                pts = []
                for e in j.get("elements", []):
                    lat = e.get("lat") or (e.get("center") or {}).get("lat")
                    lon = e.get("lon") or (e.get("center") or {}).get("lon")
                    if lat is None or lon is None:
                        continue
                    pts.append([round(lat, 4), round(lon, 4)])
                out[cat] = pts
                print(f"{cat:9s} {len(pts):6d} nokta")
                break
            except Exception as e:
                print(f"{cat:9s} deneme {attempt+1} hata: {e}")
                time.sleep(8)
        time.sleep(4)

    with open("js/demo-data.js", "w", encoding="utf-8") as f:
        f.write("// OSM / Overpass (ODbL) — demografik profil cikarimi icin POI yogunluklari.\n")
        f.write("// Nufus sayimi DEGILDIR; mahalle profili POI bilesiminden cikarilir.\n")
        f.write("window.DEMO_POI = " + json.dumps(out, separators=(",", ":")) + ";\n")
    print("\ntoplam:", sum(len(v) for v in out.values()))


if __name__ == "__main__":
    main()
