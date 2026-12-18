"""Türkiye'deki kayak merkezlerini OSM'den bulur.
Girdi: osm.json (Overpass, pist/lift/kış sporları alanı). Çıktı: snowboard/harita/merkezler/<id>.geojson,
merkezler.json (dizin) ve kesitler.txt (id bbox satırları; pmtiles kesimi için)."""
import json, math, re, os, sys

HEDEF = 'snowboard/harita/merkezler'
# Bilinen merkezler: ad ve il için (koordinat yaklaşık; isim eşleştirmede kullanılır)
BILINEN = [
    ('sarikamis', 'Sarıkamış', 'Kars', 40.31, 42.58), ('palandoken', 'Palandöken', 'Erzurum', 39.85, 41.27),
    ('konakli', 'Konaklı', 'Erzurum', 39.78, 41.21), ('uludag', 'Uludağ', 'Bursa', 40.10, 29.12),
    ('kartalkaya', 'Kartalkaya', 'Bolu', 40.62, 31.75), ('erciyes', 'Erciyes', 'Kayseri', 38.53, 35.48),
    ('kartepe', 'Kartepe', 'Kocaeli', 40.66, 30.08), ('ilgaz', 'Ilgaz', 'Kastamonu', 41.05, 33.72),
    ('davraz', 'Davraz', 'Isparta', 37.78, 30.74), ('saklikent', 'Saklıkent', 'Antalya', 36.87, 30.33),
    ('zigana', 'Zigana', 'Gümüşhane', 40.63, 39.40), ('ergan', 'Ergan Dağı', 'Erzincan', 39.70, 39.52),
    ('yildizdagi', 'Yıldız Dağı', 'Sivas', 39.88, 36.95), ('keltepe', 'Keltepe', 'Karabük', 41.08, 32.47),
    ('salda', 'Salda', 'Burdur', 37.55, 29.68), ('bozdag', 'Bozdağ', 'İzmir', 38.33, 28.08),
    ('elmadag', 'Elmadağ', 'Ankara', 39.82, 33.02), ('mergabutan', 'Mergabütan', 'Hakkari', 37.60, 43.70),
    ('ladik', 'Ladik Akdağ', 'Samsun', 40.95, 36.02), ('cambasi', 'Çambaşı', 'Ordu', 40.63, 37.94),
    ('denizli', 'Denizli', 'Denizli', 37.31, 29.19), ('hesarek', 'Hesarek', 'Bingöl', 38.88, 40.29),
]

def km(a, b):
    dy = (a[1] - b[1]) * 111.2; dx = (a[0] - b[0]) * 111.2 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, dy)

def uzunluk(c):
    return sum(km(c[i], c[i + 1]) for i in range(len(c) - 1))

def slug(s):
    t = s.lower().translate(str.maketrans('çğıöşüâî', 'cgiosuai'))
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')[:30] or 'merkez'

d = json.load(open('osm.json'))
keep = ('name', 'piste:type', 'piste:difficulty', 'piste:name', 'aerialway', 'ref')
ogeler, alanlar = [], []
for e in d['elements']:
    t = e.get('tags', {})
    yollar = []
    if e['type'] == 'way' and 'geometry' in e: yollar = [e['geometry']]
    elif e['type'] == 'relation': yollar = [m['geometry'] for m in e.get('members', []) if m.get('type') == 'way' and 'geometry' in m]
    for g in yollar:
        c = [[round(p['lon'], 6), round(p['lat'], 6)] for p in g]
        if len(c) < 2: continue
        if t.get('landuse') == 'winter_sports':
            alanlar.append((t.get('name'), c)); continue
        if t.get('aerialway') in ('station', 'pylon', 'goods', 'zip_line'): continue
        kapali = len(c) > 3 and c[0] == c[-1] and t.get('area') == 'yes'
        geo = {'type': 'Polygon', 'coordinates': [c]} if kapali else {'type': 'LineString', 'coordinates': c}
        ogeler.append({'f': {'type': 'Feature', 'properties': {k: t[k] for k in keep if k in t}, 'geometry': geo},
                       'm': [sum(p[0] for p in c) / len(c), sum(p[1] for p in c) / len(c)], 'c': c,
                       'uz': 0 if kapali else uzunluk(c), 'lift': 'aerialway' in t})
print(len(ogeler), 'pist/lift öğesi,', len(alanlar), 'kış sporu alanı')

# 6 km'den yakın öğeleri aynı merkeze topla (birleşim-bul)
ata = list(range(len(ogeler)))
def bul(i):
    while ata[i] != i: ata[i] = ata[ata[i]]; i = ata[i]
    return i
for i in range(len(ogeler)):
    for j in range(i + 1, len(ogeler)):
        if km(ogeler[i]['m'], ogeler[j]['m']) < 6: ata[bul(i)] = bul(j)
kume = {}
for i, o in enumerate(ogeler): kume.setdefault(bul(i), []).append(o)

merkezler, kullanilan = [], set()
for oo in sorted(kume.values(), key=lambda x: -sum(o['uz'] for o in x)):
    pist_km = sum(o['uz'] for o in oo if not o['lift'])
    if pist_km < 0.4: continue
    xs = [p[0] for o in oo for p in o['c']]; ys = [p[1] for o in oo for p in o['c']]
    orta = [(min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2]
    ad, il, mid = None, '', None
    # isim: önce bilinen listeden en yakın (25 km), yoksa OSM kış sporu alanı adı
    yakin = sorted(BILINEN, key=lambda b: km(orta, [b[4], b[3]]))
    if yakin and km(orta, [yakin[0][4], yakin[0][3]]) < 25 and yakin[0][0] not in kullanilan:
        mid, ad, il = yakin[0][0], yakin[0][1], yakin[0][2]
    else:
        for n, c in alanlar:
            if n and any(min(xs) - .03 <= p[0] <= max(xs) + .03 and min(ys) - .03 <= p[1] <= max(ys) + .03 for p in c): ad = n; break
        ad = ad or 'Kayak alanı %.2f, %.2f' % (orta[1], orta[0])
        mid = slug(ad)
        if yakin and km(orta, [yakin[0][4], yakin[0][3]]) < 40: il = yakin[0][2]
    while mid in kullanilan: mid += '-2'
    kullanilan.add(mid)
    # kesit sınırı: öğelerin çevresi + ~3 km, en az ~9 km genişlik
    pad = 0.035
    w, e_, s, n = min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad
    if e_ - w < 0.11: c0 = (w + e_) / 2; w, e_ = c0 - 0.055, c0 + 0.055
    if n - s < 0.08: c0 = (s + n) / 2; s, n = c0 - 0.04, c0 + 0.04
    bbox = [round(w, 4), round(s, 4), round(e_, 4), round(n, 4)]
    os.makedirs(HEDEF, exist_ok=True)
    json.dump({'type': 'FeatureCollection', 'features': [o['f'] for o in oo]}, open(f'{HEDEF}/{mid}.geojson', 'w'), ensure_ascii=False, separators=(',', ':'))
    merkezler.append({'id': mid, 'ad': ad, 'il': il, 'bbox': bbox, 'pist': sum(1 for o in oo if not o['lift']),
                      'lift': sum(1 for o in oo if o['lift']), 'km': round(pist_km, 1)})

merkezler.sort(key=lambda m: m['ad'])
json.dump(merkezler, open('merkezler-taslak.json', 'w'), ensure_ascii=False)
with open('kesitler.txt', 'w') as f:
    for m in merkezler: f.write('%s %s\n' % (m['id'], ','.join(map(str, m['bbox']))))
for m in merkezler: print(m['id'], m['ad'], m['il'], m['pist'], 'pist', m['lift'], 'lift', m['km'], 'km', m['bbox'])
