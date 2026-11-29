"""Build the offline product packs from the Open Food Facts / Open Beauty Facts CSV exports.

Runs once a month in GitHub Actions (.github/workflows/pack.yml). It can also run on a PC:
    python3 tools/build_pack.py off.csv.gz obf.csv.gz out/

Input: the CSV exports (gzip, tab separated, UTF-8), see https://world.openfoodfacts.org/data
Output (in out/):
    pack-main.ndjson.gz  products sold in Austria, Bulgaria, Romania or Slovakia (with and without ingredients)
    pack-de.ndjson.gz    products sold in Germany and not in the main pack (only those with ingredients, to keep it small)
    pack-hu/cz/hr/it.ndjson.gz  the same for Hungary, Czechia, Croatia, Italy (v2.44); v2.59: si/rs/gr/pl/ch/tr (Slovenia, Serbia,
                         Greece, Poland, Switzerland, Turkey) and us (USA, only sports food and supplements). A product sold in two of these countries is
                         in both files, so each country file is complete without the others.
    pack-info.json       date, file sizes and counts (the app reads this first)
    README.md            source and licence (ODbL)
File format: line 1 = {"v":1,"part":...,"date":...,"n":...}; every other line = one product:
    [code, kind ("f" food / "c" cosmetic), name, brand, ingredients, allergens, traces, additives, nutrition]
    allergens / traces = tag ids without "en:" (milk,gluten), additives = e-numbers (e330,e322). Empty fields at the end are left out.
    nutrition (v2.56) = per 100 g "kcal,fat,saturated,carbohydrates,sugars,protein,salt", empty where unknown (472,19.5,9.8,63.2,21.4,8.1,0.62);
    drinks (sold in ml / l) get ",ml" at the end: the values are per 100 ml.
    Older app versions ignore it.
"""
import csv, gzip, io, json, os, re, sys, time
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

MAIN = {'en:austria', 'en:bulgaria', 'en:romania', 'en:slovakia'}
# v2.44: one file per extra country (only products with ingredients, and not those already in the main pack)
EXTRA = {'de': {'en:germany'}, 'hu': {'en:hungary'}, 'cz': {'en:czech-republic', 'en:czechia'}, 'hr': {'en:croatia'}, 'it': {'en:italy'},
         # v2.59 (user 29 Nov): more countries; the USA only for sports food and supplements (all US food = about 460,000 products)
         'si': {'en:slovenia'}, 'rs': {'en:serbia'}, 'gr': {'en:greece'}, 'pl': {'en:poland'}, 'ch': {'en:switzerland'},
         'tr': {'en:turkey', 'en:turkiye'}, 'us': {'en:united-states'}}
# a part with a category list keeps only products in one of these categories (categories_tags has the parent categories too)
ONLY_CATS = {'us': {'en:dietary-supplements', 'en:bodybuilding-supplements', 'en:protein-powders', 'en:protein-bars',
                    'en:sports-nutrition', 'en:protein-shakes'}}
MAX_INGR = 3000
CODE_RE = re.compile(r'^\d{8,14}$')
TAG_RE = re.compile(r'en:([a-z0-9-]+)')
E_RE = re.compile(r'en:(e\d{3,4}[a-z]?)\b')
WS_RE = re.compile(r'\s+')


def col(header, *names):
    for n in names:
        if n in header:
            return header.index(n)
    return None


def tags(value, rx=TAG_RE):
    seen = []
    for m in rx.findall(value or ''):
        if m not in seen:
            seen.append(m)
    return ','.join(seen)


def num(value, most, places):
    """A number from the export, rounded; '' when empty, not a number or impossible (more than `most`)."""
    try:
        v = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        return ''
    if not v.is_finite() or v < 0 or v > most:
        return ''
    r = v.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)    # half up, like Math.round in the app
    return format(r, 'f').rstrip('0').rstrip('.') if places else format(r, 'f')


def nutrition(get):
    """v2.56: "kcal,fat,saturated,carbohydrates,sugars,protein,salt" per 100 g; '' when nothing is known."""
    kcal = num(get('kcal'), 1000, 0)
    if kcal == '':
        kj = num(get('kj'), 4200, 1)
        kcal = format((Decimal(kj) / Decimal('4.184')).quantize(Decimal(1), rounding=ROUND_HALF_UP), 'f') if kj != '' else ''
    vals = [kcal, num(get('fat'), 100, 1), num(get('sat'), 100, 1), num(get('carb'), 100, 1), num(get('sugar'), 100, 1),
            num(get('prot'), 100, 1), num(get('salt'), 100, 2)]
    if not any(vals):
        return ''
    return ','.join(vals) + (',ml' if liquid(get('quantity'), get('cats')) else '')


LIQUID = re.compile(r'\d\s*(?:ml|cl|dl|l|ltr|liter|litre|мл|л)(?![^\W\d_])', re.I)
SOLID = re.compile(r'\d\s*(?:g|kg|gr|гр|г|кг)(?![^\W\d_])', re.I)
DRINK_CATS = {'en:beverages', 'en:drinks', 'en:waters', 'en:juices', 'en:sodas', 'en:soft-drinks', 'en:plant-based-beverages'}


def liquid(quantity, cats):
    """v2.56: sold in ml / cl / l (or a drinks category when the amount is not known): nutrition is per 100 ml."""
    if LIQUID.search(quantity or ''):
        return True
    if SOLID.search(quantity or ''):
        return False
    return bool(DRINK_CATS & set((cats or '').split(',')))


def read_export(path, kind, packs, stats):
    csv.field_size_limit(1 << 30)
    with gzip.open(path, 'rt', encoding='utf-8', errors='replace', newline='') as f:
        rd = csv.reader(f, delimiter='\t', quoting=csv.QUOTE_NONE)
        header = next(rd)
        c = {k: col(header, *v) for k, v in {
            'code': ('code',), 'name': ('product_name',), 'generic': ('generic_name',), 'brand': ('brands',),
            'countries': ('countries_tags', 'countries'), 'ingr': ('ingredients_text',),
            'allergens': ('allergens_tags', 'allergens'), 'traces': ('traces_tags', 'traces'), 'additives': ('additives_tags', 'additives'),
            # v2.56: nutrition per 100 g
            'kcal': ('energy-kcal_100g',), 'kj': ('energy-kj_100g', 'energy_100g'), 'fat': ('fat_100g',), 'sat': ('saturated-fat_100g',),
            'carb': ('carbohydrates_100g',), 'sugar': ('sugars_100g',), 'prot': ('proteins_100g',), 'salt': ('salt_100g',),
            'quantity': ('quantity',), 'cats': ('categories_tags',)}.items()}
        missing = [k for k in ('code', 'countries', 'ingr') if c[k] is None]
        if missing:
            sys.exit('%s: columns missing: %s\nHeader: %s' % (path, missing, header))
        width = len(header)
        get = lambda row, k: row[c[k]] if c[k] is not None and c[k] < len(row) else ''
        for row in rd:
            stats['rows'] += 1
            if len(row) != width:             # a broken line (stray tab or newline in a field): the columns would be wrong
                stats['bad'] += 1
                continue
            countries = set(TAG_RE.findall(get(row, 'countries')))
            countries = {'en:' + x for x in countries}
            cats = set(get(row, 'cats').split(','))
            parts = ['main'] if countries & MAIN else [p for p, tags_ in EXTRA.items()
                                                       if tags_ & countries and (p not in ONLY_CATS or ONLY_CATS[p] & cats)]
            if not parts:
                continue
            code = get(row, 'code').strip()
            if not CODE_RE.match(code):
                continue
            ingr = WS_RE.sub(' ', get(row, 'ingr')).strip()[:MAX_INGR]
            name = WS_RE.sub(' ', get(row, 'name') or get(row, 'generic')).strip()[:120]
            if parts != ['main'] and not ingr:
                continue
            if not ingr and not name:
                continue
            rec = [code, kind, name, get(row, 'brand').split(',')[0].strip()[:60], ingr,
                   tags(get(row, 'allergens')), tags(get(row, 'traces')), tags(get(row, 'additives'), E_RE),
                   nutrition(lambda k: get(row, k)) if kind == 'f' else '']
            while rec and rec[-1] == '':
                rec.pop()
            for part in parts:
                old = packs[part].get(code)
                # the same barcode twice (food and cosmetic export): keep the one with ingredients
                if old is None or (not (len(old) > 4 and old[4]) and ingr):
                    packs[part][code] = rec
    return stats


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    off, obf, out = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(out, exist_ok=True)
    date = os.environ.get('PACK_DATE') or time.strftime('%Y-%m-%d', time.gmtime())
    packs = dict([('main', {})] + [(p, {}) for p in EXTRA])
    stats = {'rows': 0, 'bad': 0}
    read_export(off, 'f', packs, stats)
    if obf and obf != '-' and os.path.exists(obf):
        read_export(obf, 'c', packs, stats)
    for part in EXTRA:
        for code in list(packs[part]):
            if code in packs['main']:
                del packs[part][code]
    info = {'v': 1, 'date': date, 'source': 'Open Food Facts and Open Beauty Facts, Open Database License (ODbL) 1.0', 'parts': {}}
    for part, items in packs.items():
        fn = 'pack-%s.ndjson.gz' % part
        path = os.path.join(out, fn)
        recs = sorted(items.values())
        with gzip.open(path, 'wt', encoding='utf-8', compresslevel=9) as f:
            f.write(json.dumps({'v': 1, 'part': part, 'date': date, 'n': len(recs)}, ensure_ascii=False) + '\n')
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
        info['parts'][part] = {'file': fn, 'bytes': os.path.getsize(path), 'n': len(recs), 'ni': sum(1 for r in recs if len(r) > 4 and r[4]),
                               'nn': sum(1 for r in recs if len(r) > 8 and r[8]),
                               'cosmetic': sum(1 for r in recs if r[1] == 'c')}
    with open(os.path.join(out, 'pack-info.json'), 'w', encoding='utf-8') as f:
        json.dump(info, f, ensure_ascii=False, indent=1)
    with open(os.path.join(out, 'README.md'), 'w', encoding='utf-8') as f:
        f.write('# Label Check offline product pack (%s)\n\nBuilt by .github/workflows/pack.yml on the main branch. This branch is replaced every month.\n\n'
                'Contains data from Open Food Facts (https://world.openfoodfacts.org) and Open Beauty Facts (https://world.openbeautyfacts.org), '
                'available under the Open Database License (ODbL) 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). '
                'Individual contents: Database Contents License (DbCL) 1.0. This pack is a derived database and is shared under the same licence.\n' % date)
    print(json.dumps({'stats': stats, 'parts': info['parts']}, indent=1))


if __name__ == '__main__':
    main()
