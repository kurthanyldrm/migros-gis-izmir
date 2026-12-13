"""Alkol ruhsatli mekan yogunlugu icin POI toplar (Nominatim).

Mahallelerin inanc veya siyasi egilimi hakkinda cikarim YAPILMAZ.
Olculen sey dogrudan gozlemlenebilir olan sudur: bir bolgede alkol
servisi yapan / alkol satan isletme var mi, ne yogunlukta. Bu, geniş
sepetin (alkol, sarapli sarkuteri vb.) yerel talebinin vekil gostergesidir.
"""
import json, sys, time, urllib.parse, urllib.request

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, "tools")
from harvest import DISTRICTS, fetch  # ayni Nominatim yardimcisi

# aranan terimler -> kabul edilen OSM tipleri
TERMS = ["bar", "pub", "nightclub", "birahane", "meyhane", "sarap evi", "kokteyl bar"]
OK_TYPES = {"bar", "pub", "nightclub", "alcohol", "wine", "biergarten"}
# ayrica otel/restoran yogunlugu: alkol servisli mekan olasiligini artirir
TERMS2 = ["hotel", "restoran"]
OK_TYPES2 = {"hotel", "restaurant", "resort"}


def harvest(terms, ok_types, label):
    seen, pts = set(), []
    total = len(DISTRICTS) * len(terms)
    i = 0
    for dname, (lat, lon) in DISTRICTS.items():
        for t in terms:
            i += 1
            try:
                rows = fetch(f"{t} {dname}", lat, lon)
            except Exception as e:
                print(f"  [{i}/{total}] {dname}/{t} hata {e}")
                time.sleep(2)
                continue
            add = 0
            for r in rows:
                key = (r.get("osm_type"), r.get("osm_id"))
                if key in seen or r.get("type") not in ok_types:
                    continue
                seen.add(key)
                pts.append([round(float(r["lat"]), 4), round(float(r["lon"]), 4)])
                add += 1
            if add:
                print(f"  [{i}/{total}] {dname}/{t}: +{add} (toplam {len(pts)})")
            time.sleep(1.15)
    print(f"{label}: {len(pts)} nokta")
    return pts


def main():
    out = {}
    print("— alkol servisi / satisi yapan mekanlar")
    out["alcohol"] = harvest(TERMS, OK_TYPES, "alcohol")
    print("— otel ve restoran")
    out["hosp"] = harvest(TERMS2, OK_TYPES2, "hosp")

    # daha once Overpass'tan alinan universite/kutuphane katmanini koru
    try:
        old = open("js/demo-data.js", encoding="utf-8").read()
        j = json.loads(old[old.index("=") + 1:].rstrip().rstrip(";"))
        if j.get("young"):
            out["young"] = j["young"]
            print("young katmani korundu:", len(out["young"]))
    except Exception:
        pass

    with open("js/demo-data.js", "w", encoding="utf-8") as f:
        f.write("// OSM (ODbL) — genis sepet talebi icin vekil gostergeler.\n")
        f.write("// Mahallelerin inanc/siyasi egilimi hakkinda cikarim YAPILMAZ;\n")
        f.write("// olculen sey alkol ruhsatli isletme yogunlugudur.\n")
        f.write("window.DEMO_POI = " + json.dumps(out, separators=(",", ":")) + ";\n")
    print("\ntoplam:", {k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
