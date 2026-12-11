"""Регіони США на мапі поясів (2026-12-11): суходіл США кожного поясу в `data/zonemap.json` → шматки регіонів
(`data/prelaunch/regions.json`) за межами штатів.

  python -X utf8 scripts/zonemap-v2/us_regions.py <states-10m.json>

`states-10m.json` — us-atlas@3.0.1 (межі штатів Бюро перепису США, публічне надбання; `npm pack us-atlas@3.0.1`).
Межі поясів беремо з самої мапи (шлях США в поясі вже обрізаний по офіційних межах поясів), штати лише ділять його:
шматок поясу → регіон, чиї штати його покривають; узбережжя, де стара мапа й межі штатів не збігаються, — до
найближчого регіону. Регіон може бути в поясі, лише якщо це його пояс або пояс його `splitStates` (частина штату
в сусідньому поясі); дрібні обрізки інших регіонів від неточності меж — до сусіднього дозволеного регіону.

Пише в `data/zonemap.json`: у поясі шлях США замінено шматками `{iso: 'US', region, d}` (порядок — як у regions.json);
`regionLines` — межі між регіонами всередині суходолу, крім тих, що вже є межами поясів. Ідемпотентний: шматки
регіонів спершу склеюються назад у шлях США.
"""
import json, math, re, sys
from pathlib import Path
from shapely.geometry import Polygon, MultiPolygon, LineString, MultiLineString, Point
from shapely.ops import unary_union, linemerge

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / 'data' / 'zonemap.json'
REG = json.loads((ROOT / 'data' / 'prelaunch' / 'regions.json').read_text(encoding='utf8'))['regions']
ATLAS = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
M = json.loads(MAP.read_text(encoding='utf8'))
meta = M['meta']

FIPS = {
    '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL',
    '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME',
    '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH',
    '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI',
    '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI',
    '56': 'WY',
}
SLIVER = 25.0  # px²: менше — обрізок від неточності меж, а не справжня частина регіону в поясі


def project(lon, lat):
    d = (((lon - meta['lon0']) % 360) + 360) % 360
    r = meta['pxPerDeg'] * 180 / math.pi
    phi = lat * math.pi / 180
    return d * meta['pxPerDeg'], meta['equatorY'] - r * 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * phi))


# --- TopoJSON → shapely (у кадрі мапи)
tr = ATLAS['transform']
arcs = []
for a in ATLAS['arcs']:
    x = y = 0
    pts = []
    for dx, dy in a:
        x += dx
        y += dy
        pts.append((x * tr['scale'][0] + tr['translate'][0], y * tr['scale'][1] + tr['translate'][1]))
    arcs.append(pts)


def ring(ids):
    out = []
    for i in ids:
        pts = arcs[i] if i >= 0 else list(reversed(arcs[~i]))
        out.extend(pts if not out else pts[1:])
    # Розрив через антимеридіан (Алеутські острови): шматок по той бік 180° — у своїй системі довгот.
    xs = [project(lon, lat) for lon, lat in out]
    if max(p[0] for p in xs) - min(p[0] for p in xs) > meta['width'] / 2:
        xs = [(px if px > meta['width'] / 2 else px + meta['width'], py) for px, py in xs]
    return xs


states = {}
for g in ATLAS['objects']['states']['geometries']:
    code = FIPS.get(g['id'])
    if not code:
        continue
    polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]
    parts = []
    for p in polys:
        shell = ring(p[0])
        holes = [ring(h) for h in p[1:]]
        q = Polygon(shell, holes).buffer(0)
        # Повернути в кадр те, що вийшло за правий край (див. `ring`).
        if q.bounds[0] >= meta['width']:
            from shapely.affinity import translate
            q = translate(q, -meta['width'])
        parts.append(q)
    states[code] = unary_union(parts)

region_shape = {r['id']: unary_union([states[s] for s in r['states']]) for r in REG}
allowed = {r['id']: {r['zoneId'], *(s['zoneId'] for s in r['splitStates'])} for r in REG}
# Алеутські острови на захід від 169° з.д. — UTC−10 (America/Adak): частина Аляски.
allowed['alaska'].add('utc-1000')
order = {r['id']: r['order'] for r in REG}


# --- Шлях мапи (M x,y l dx,dy … z) ↔ shapely
def parse(d):
    g = Polygon()
    for sub in re.findall(r'M[^M]+', d):
        m = re.match(r'M([-\d.]+),([-\d.]+)(?:l([^z]*))?', sub)
        x, y = float(m.group(1)), float(m.group(2))
        pts = [(x, y)]
        for p in (m.group(3) or '').split():
            dx, dy = map(float, p.split(','))
            x, y = x + dx, y + dy
            pts.append((x, y))
        if len(pts) > 2:
            q = Polygon(pts).buffer(0)
            if not q.is_empty:
                g = g.symmetric_difference(q)
    return g


def num(v):
    t = f'{round(v, 1):.1f}'.rstrip('0').rstrip('.')
    return '0' if t in ('-0', '') else t


def rings_of(g):
    for p in getattr(g, 'geoms', [g]):
        if p.is_empty or p.geom_type != 'Polygon':
            continue
        yield list(p.exterior.coords)
        for h in p.interiors:
            yield list(h.coords)


def compact_poly(g, tol=0.3):
    out = []
    for pts in rings_of(g.simplify(tol, preserve_topology=True)):
        pts = pts[:-1]
        if len(pts) < 3:
            continue
        x0, y0 = round(pts[0][0], 1), round(pts[0][1], 1)
        seg, px, py = [f'M{num(x0)},{num(y0)}'], x0, y0
        rel = []
        for x, y in pts[1:]:
            x, y = round(x, 1), round(y, 1)
            if abs(x - px) < 0.05 and abs(y - py) < 0.05:
                continue
            rel.append(f'{num(x - px)},{num(y - py)}')
            px, py = x, y
        out.append(seg[0] + ('l' + ' '.join(rel) if rel else '') + 'z')
    return ''.join(out)


def compact_lines(g, tol=0.3):
    out = []
    lines = getattr(g, 'geoms', [g])
    for ln in lines:
        if ln.is_empty or ln.geom_type != 'LineString':
            continue
        pts = list(ln.simplify(tol).coords)
        if len(pts) < 2:
            continue
        x0, y0 = round(pts[0][0], 1), round(pts[0][1], 1)
        px, py, rel = x0, y0, []
        for x, y in pts[1:]:
            x, y = round(x, 1), round(y, 1)
            if abs(x - px) < 0.05 and abs(y - py) < 0.05:
                continue
            rel.append(f'{num(x - px)},{num(y - py)}')
            px, py = x, y
        if rel:
            out.append(f'M{num(x0)},{num(y0)}l' + ' '.join(rel))
    return ''.join(out)


def polys(g):
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and not p.is_empty]


# --- Розрізати суходіл США в кожному поясі
all_pieces = {}  # region → [polygon]
report = []
for z in M['zones']:
    us = [c for c in z['countries'] if c['iso'] == 'US']
    if not us:
        continue
    land = unary_union([parse(c['d']) for c in us]).buffer(0)
    zid = z['zoneId']
    cand = [r for r in region_shape if land.intersects(region_shape[r].buffer(1))]
    if not cand:
        continue  # Самоа, Бейкер і Гауленд — не регіони
    cells = {}
    for r in cand:
        part = land.intersection(region_shape[r]).buffer(0)
        if part.area > 0:
            cells[r] = part
    # Чужі регіони в поясі: дрібне — до сусіда, велике — помилка даних.
    for r in list(cells):
        if zid in allowed[r]:
            continue
        if cells[r].area > SLIVER:
            report.append(f'!! {zid}: {r} займає {cells[r].area:.0f} px² — не його пояс')
        del cells[r]
    ok = [r for r in cells if zid in allowed[r]]
    if not ok:
        report.append(f'!! {zid}: жодного дозволеного регіону ({cand})')
        continue
    # Залишок (узбережжя, обрізки) — кожен шматок до регіону з найдовшою спільною межею, інакше — найближчого.
    rest = land.difference(unary_union(list(cells.values()))).buffer(0)
    for p in polys(rest):
        best = max(ok, key=lambda r: (p.buffer(0.4).intersection(cells[r]).area, -p.distance(cells[r])))
        cells[best] = unary_union([cells[best], p]).buffer(0)
    # Прибрати щілини між шматками й межу «точно по суходолу».
    pieces = []
    for r in sorted(cells, key=lambda r: order[r]):
        g = cells[r].buffer(0.05).buffer(-0.05).intersection(land).buffer(0)
        d = compact_poly(g)
        if d:
            pieces.append({'iso': 'US', 'region': r, 'd': d})
            all_pieces.setdefault(r, []).append(g)
            report.append(f'{zid}: {r} {g.area:.0f} px²')
    idx = z['countries'].index(us[0])
    rest_c = [c for c in z['countries'] if c['iso'] != 'US']
    z['countries'] = rest_c[:idx] + pieces + rest_c[idx:]

# --- Межі регіонів: спільні межі шматків різних регіонів, крім меж поясів (вони вже намальовані).
zone_land = {}
for z in M['zones']:
    zone_land[z['zoneId']] = unary_union([parse(c['d']) for c in z['countries'] if c['iso'] == 'US' and 'region' in c])
segs = []
regs = sorted(all_pieces)
shapes = {r: unary_union(all_pieces[r]) for r in regs}
zone_edges = unary_union([g.boundary for g in zone_land.values() if not g.is_empty])
for i, a in enumerate(regs):
    for b in regs[i + 1:]:
        shared = shapes[a].buffer(0.15).intersection(shapes[b].buffer(0.15))
        if shared.is_empty:
            continue
        # Осьова лінія смужки перетину ≈ межа між регіонами (з точністю до 0.15 px).
        line = shapes[a].boundary.intersection(shapes[b].buffer(0.3))
        line = line.difference(zone_edges.buffer(0.6))
        if not line.is_empty:
            segs.append(line)
lines = linemerge(unary_union([s for s in segs if s.geom_type in ('LineString', 'MultiLineString')]))
lines = [l for l in getattr(lines, 'geoms', [lines]) if l.length > 1.5]
M['regionLines'] = compact_lines(MultiLineString(lines)) if lines else ''

MAP.write_text(json.dumps(M, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
print('\n'.join(report))
print('regionLines', len(M['regionLines']), 'bytes;', 'zonemap.json', MAP.stat().st_size, 'bytes')
