"""Refresh data for the app: OpenStreetMap lifts/runs (weekly) and Heavenly lift status (every run)."""
import datetime, json, os, sys, urllib.parse, urllib.request

B = "38.895,-119.990,38.990,-119.855"  # Heavenly Mountain Resort area
QUERY = (f'[out:json][timeout:120];(way["aerialway"]({B});way["piste:type"="downhill"]({B}););out geom;'
         f'relation["piste:type"="downhill"]({B});out body;nwr["name"~"Lodge"]({B});out center;'
         f'nwr["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court)$"]({B});out center;nwr["amenity"="parking"]({B});out center;')
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
STATUS_URL = "https://liftie.info/api/resort/heavenly"
UA = {"User-Agent": "ski-route personal trip app (GitHub Pages)"}
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()


def load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return None


def save(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)


def update_osm(force):
    old = load("data/osm.json")
    if old and not force:
        age = datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(old["fetched"])
        if age.days < 6 and old.get("v") == 2:
            print("osm: fresh, skip")
            return
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    for server in OVERPASS:
        try:
            raw = json.loads(get(server, body))
            lifts = sum(1 for e in raw.get("elements", []) if e.get("tags", {}).get("aerialway"))
            runs = sum(1 for e in raw.get("elements", []) if e.get("tags", {}).get("piste:type") == "downhill")
            if lifts:
                raw["fetched"] = NOW
                raw["v"] = 2
                save("data/osm.json", raw)
                print(f"osm: {lifts} lifts, {runs} runs from {server}")
                return
        except Exception as e:
            print("osm error", server, e)
    print("osm: no data")


def update_status():
    prev = load("data/status.json") or {}
    try:
        j = json.loads(get(STATUS_URL))
        lifts = (j.get("lifts") or {}).get("status") or {}
        if not lifts:
            raise ValueError("no lift statuses in response: " + ",".join(j.keys()))
        save("data/status.json", {"fetched": NOW, "source": "liftie.info", "lifts": lifts})
        print(f"status: {len(lifts)} lifts", lifts)
    except Exception as e:
        prev.update({"error": str(e), "error_at": NOW})
        prev.setdefault("lifts", {})
        save("data/status.json", prev)
        print("status error", e)


if __name__ == "__main__":
    os.makedirs("data", exist_ok=True)
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("all", "osm"):
        update_osm(force=os.environ.get("FORCE_OSM") == "1")
    if mode in ("all", "status"):
        update_status()
