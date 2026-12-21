"""Download USGS satellite imagery tiles (public domain) for the resort so the app works offline."""
import concurrent.futures, json, math, os, time, urllib.request

S, W, N, E = 38.895, -119.990, 38.990, -119.855   # Heavenly + base areas, small margin
ZOOMS = range(13, 17)
URL = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"
UA = {"User-Agent": "ski-route personal trip app (GitHub Pages; one-time download, cached)"}


def tile(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def all_tiles():
    for z in ZOOMS:
        x0, y0 = tile(N, W, z)
        x1, y1 = tile(S, E, z)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                yield z, x, y


def get(t):
    z, x, y = t
    path = f"tiles/{z}/{x}/{y}.jpg"
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return f"{z}/{x}/{y}"
    for attempt in range(3):
        try:
            req = urllib.request.Request(URL.format(z=z, x=x, y=y), headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
                if not r.headers.get("Content-Type", "").startswith("image") or len(body) < 100:
                    return None
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(body)
            return f"{z}/{x}/{y}"
        except Exception as e:
            time.sleep(2 * (attempt + 1))
    return None


if __name__ == "__main__":
    tiles = list(all_tiles())
    print("tiles wanted:", len(tiles))
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        done = [t for t in ex.map(get, tiles) if t]
    size = sum(os.path.getsize(f"tiles/{t}.jpg") for t in done)
    os.makedirs("tiles", exist_ok=True)
    with open("tiles/index.json", "w") as f:
        json.dump({"source": "USGS The National Map, USGSImageryOnly (public domain)", "zooms": list(ZOOMS),
                   "bytes": size, "tiles": done}, f, separators=(",", ":"))
    print(f"tiles ok: {len(done)}/{len(tiles)}, {size/1e6:.1f} MB")
