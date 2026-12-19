"""Kayak merkezleri için yükseklik (3B kabartma) kesitleri.
Kaynak: AWS Open Data "Terrain Tiles" (terrarium; mavi kanal atılıp kayıpsız WebP'ye çevrilir; SRTM, GMTED vb. açık veriler, Mapzen).
Kullanım: python3 kayak_dem.py merkezler.json hedef_klasor [id ...]
Her merkez için <id>-dem.pmtiles (z8-13, merkezin çevresi +~6 km) yazar."""
import json, math, sys, os, io, urllib.request, concurrent.futures as cf
from PIL import Image
import numpy as np, cv2
from pmtiles.writer import Writer
from pmtiles.tile import zxy_to_tileid, TileType, Compression

KAYNAK = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
ZMIN, ZMAX, PAD = 8, 13, 0.06

def tile(lon, lat, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y

def indir(zxy):
    z, x, y = zxy
    for _ in range(3):
        try:
            with urllib.request.urlopen(KAYNAK.format(z=z, x=x, y=y), timeout=30) as c: veri = c.read()
            # Hafif yumuşatma (σ=1 piksel) + 0,5 m adım: kabartmada basamak/dalga izi kalmaz, kayıpsız WebP ~5 kat küçülür.
            a = np.asarray(Image.open(io.BytesIO(veri)).convert('RGB')).astype(np.float64)
            e = cv2.GaussianBlur(a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256, (0, 0), 1.0, borderType=cv2.BORDER_REPLICATE)
            q = np.round(e * 2) / 2
            r = np.floor(q / 256); g = np.floor(q - r * 256); bl = np.round((q - np.floor(q)) * 256)
            b = io.BytesIO(); Image.fromarray(np.stack([r, g, bl], -1).clip(0, 255).astype(np.uint8)).save(b, 'WEBP', lossless=True, method=6)
            return zxy, b.getvalue()
        except Exception: pass
    raise RuntimeError(f'indirilemedi {zxy}')

def merkez_dem(m, hedef):
    w, s, e, n = m['bbox']; w -= PAD; s -= PAD; e += PAD; n += PAD
    liste = []
    for z in range(ZMIN, ZMAX + 1):
        x0, y0 = tile(w, n, z); x1, y1 = tile(e, s, z)
        liste += [(z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    with cf.ThreadPoolExecutor(8) as h: veriler = dict(h.map(indir, liste))
    yol = os.path.join(hedef, m['id'] + '-dem.pmtiles')
    with open(yol, 'wb') as f:
        wr = Writer(f)
        for (z, x, y) in sorted(liste, key=lambda t: zxy_to_tileid(*t)): wr.write_tile(zxy_to_tileid(z, x, y), veriler[(z, x, y)])
        wr.finalize({'tile_type': TileType.WEBP, 'tile_compression': Compression.NONE, 'min_zoom': ZMIN, 'max_zoom': ZMAX,
                     'min_lon_e7': int(w * 1e7), 'min_lat_e7': int(s * 1e7), 'max_lon_e7': int(e * 1e7), 'max_lat_e7': int(n * 1e7),
                     'center_zoom': 12, 'center_lon_e7': int((w + e) / 2 * 1e7), 'center_lat_e7': int((s + n) / 2 * 1e7)},
                    {'name': m['ad'] + ' yükseklik', 'attribution': 'Terrain Tiles (AWS Open Data, Mapzen)', 'encoding': 'terrarium'})
    return len(liste), os.path.getsize(yol)

if __name__ == '__main__':
    merkezler = json.load(open(sys.argv[1])); hedef = sys.argv[2]; sec = set(sys.argv[3:])
    for m in merkezler:
        if sec and m['id'] not in sec: continue
        print(m['id'], *merkez_dem(m, hedef), flush=True)
