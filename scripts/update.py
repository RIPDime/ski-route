"""Refresh data for the app: OpenStreetMap lifts/runs (weekly) and Heavenly lift status (every run)."""
import datetime, json, os, sys, urllib.parse, urllib.request

B = "38.895,-119.990,38.990,-119.855"  # Heavenly Mountain Resort area
QUERY = (f'[out:json][timeout:120];(way["aerialway"]({B});way["piste:type"="downhill"]({B}););out geom;'
         f'relation["piste:type"="downhill"]({B});out body;nwr["name"~"Lodge"]({B});out center;'
         f'nwr["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court)$"]({B});out center;nwr["amenity"="parking"]({B});out center;')
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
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


OFFICIAL_URL = "https://www.skiheavenly.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx"
VAIL_STATUS = {0: "closed", 1: "open", 2: "hold", 3: "scheduled"}


def official_status():
    """Heavenly's public lift status page embeds the lift feed as `TerrainStatusFeed = {...};`."""
    html = get(OFFICIAL_URL).decode("utf-8", "replace")
    i = html.find("TerrainStatusFeed")
    if i < 0:
        raise ValueError("TerrainStatusFeed not in page")
    start = html.find("{", i)
    feed, _ = json.JSONDecoder().raw_decode(html[start:])
    lifts, hours, trails = {}, {}, {}

    def walk(o, key=""):
        # trails sit somewhere below the feed (e.g. GroomingAreas -> Trails); collect {Name: IsOpen}
        if isinstance(o, dict):
            if key != "Lifts" and isinstance(o.get("Name"), str) and isinstance(o.get("IsOpen"), bool):
                trails[o["Name"].strip()] = o["IsOpen"]
            for k, v in o.items():
                if k != "Lifts":
                    walk(v, k)
        elif isinstance(o, list):
            for v in o:
                walk(v, key)

    walk(feed)
    for l in feed.get("Lifts") or []:
        name = l.get("Name")
        if not name:
            continue
        st = l.get("Status")
        st = st.lower().replace(" ", "") if isinstance(st, str) else VAIL_STATUS.get(st, str(st))
        lifts[name] = st.replace("onhold", "hold")
        o, c = l.get("OpenTime"), l.get("CloseTime")
        if o or c:
            hours[name] = f"{o or '?'}-{c or '?'}"
    if not lifts:
        raise ValueError("no lifts in TerrainStatusFeed")
    return lifts, hours, trails, sorted(feed.keys())


def update_status():
    prev = load("data/status.json") or {}
    try:
        lifts, hours, trails, keys = official_status()
        save("data/status.json", {"fetched": NOW, "source": "skiheavenly.com", "lifts": lifts, "hours": hours,
                                  "trails": trails, "feed_keys": keys})
        print(f"status: {len(lifts)} lifts, {len(trails)} trails ({sum(trails.values())} open)", lifts, hours)
    except Exception as e:
        # If the site does not serve this request, the app just links to the official page.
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
