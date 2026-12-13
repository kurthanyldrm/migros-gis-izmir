"""Nominatim'den Izmir market verisi toplar. Tek seferlik; sonucu data/seed.json'a yazar."""
import json, time, urllib.parse, urllib.request, sys, os

sys.stdout.reconfigure(encoding="utf-8")
UA = "izmir-gis-student-project/1.0 (academic coursework)"
BASE = "https://nominatim.openstreetmap.org/search"

DISTRICTS = {
    "Konak":        (38.4189, 27.1287),
    "Karsiyaka":    (38.4600, 27.1100),
    "Bornova":      (38.4700, 27.2200),
    "Buca":         (38.3900, 27.1700),
    "Bayrakli":     (38.4620, 27.1700),
    "Cigli":        (38.4960, 27.0680),
    "Gaziemir":     (38.3230, 27.1200),
    "Balcova":      (38.3900, 27.0500),
    "Narlidere":    (38.3920, 27.0000),
    "Guzelbahce":   (38.3700, 26.8900),
    "Karabaglar":   (38.3700, 27.1200),
    "Menemen":      (38.6050, 27.0700),
    "Torbali":      (38.1550, 27.3600),
    "Urla":         (38.3230, 26.7660),
    "Seferihisar":  (38.1970, 26.8380),
    "Menderes":     (38.2520, 27.1340),
    "Aliaga":       (38.8000, 26.9700),
    "Kemalpasa":    (38.4260, 27.4160),
    "Foca":         (38.6690, 26.7570),
    "Cesme":        (38.3230, 26.3060),
}

BRANDS = [
    ("Migros", "migros"),
    ("Macrocenter", "migros"),
    ("BIM", "bim"),
    ("A101", "a101"),
    ("SOK Market", "sok"),
    ("CarrefourSA", "carrefour"),
]


def fetch(q, lat, lon, span=0.11):
    vb = f"{lon-span},{lat+span},{lon+span},{lat-span}"
    url = BASE + "?" + urllib.parse.urlencode({
        "q": q, "format": "jsonv2", "limit": 50,
        "viewbox": vb, "bounded": 1, "extratags": 1, "addressdetails": 1,
    })
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main():
    seen, out = set(), []
    total = len(DISTRICTS) * len(BRANDS)
    i = 0
    for dname, (lat, lon) in DISTRICTS.items():
        for label, chain in BRANDS:
            i += 1
            try:
                rows = fetch(f"{label} {dname}", lat, lon)
            except Exception as e:
                print(f"[{i}/{total}] {dname}/{label} HATA {e}")
                time.sleep(2)
                continue
            added = 0
            for r in rows:
                key = (r.get("osm_type"), r.get("osm_id"))
                if key in seen:
                    continue
                name = (r.get("name") or "").strip()
                if not name:
                    continue
                low = name.lower().replace("i̇", "i")
                if chain == "migros" and not ("migros" in low or "macrocenter" in low or "maccenter" in low):
                    continue
                if chain == "bim" and "bim" not in low.replace("İ", "i").replace("ı", "i"):
                    continue
                if chain == "a101" and "a101" not in low.replace(" ", ""):
                    continue
                if chain == "sok" and not (low.startswith("şok") or low.startswith("sok")):
                    continue
                if chain == "carrefour" and "carrefour" not in low:
                    continue
                seen.add(key)
                added += 1
                out.append({
                    "id": f"{r.get('osm_type')}/{r.get('osm_id')}",
                    "name": name,
                    "chain": chain,
                    "lat": round(float(r["lat"]), 6),
                    "lon": round(float(r["lon"]), 6),
                    "district": dname,
                    "kind": r.get("type"),
                })
            print(f"[{i}/{total}] {dname}/{label}: +{added} (toplam {len(out)})")
            time.sleep(1.15)

    os.makedirs("data", exist_ok=True)
    with open("data/seed.json", "w", encoding="utf-8") as f:
        json.dump({"source": "OpenStreetMap / Nominatim", "count": len(out), "stores": out},
                  f, ensure_ascii=False, indent=1)
    from collections import Counter
    print("\nZINCIR DAGILIMI:", Counter(s["chain"] for s in out))
    print("TOPLAM:", len(out))


if __name__ == "__main__":
    main()
