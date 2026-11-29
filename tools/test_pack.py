"""Checks tools/build_pack.py on a small made-up export (same columns as the real CSV). Run: python3 tools/test_pack.py"""
import gzip, json, os, subprocess, sys, tempfile
HEAD = ['code', 'url', 'creator', 'created_t', 'product_name', 'abbreviated_product_name', 'generic_name', 'quantity', 'brands', 'brands_tags',
        'categories', 'categories_tags', 'countries', 'countries_tags', 'countries_en', 'ingredients_text', 'ingredients_tags', 'allergens', 'allergens_en',
        'traces', 'traces_tags', 'traces_en', 'additives_n', 'additives', 'additives_tags', 'additives_en', 'main_category',
        'energy-kj_100g', 'energy-kcal_100g', 'energy_100g', 'fat_100g', 'saturated-fat_100g', 'carbohydrates_100g', 'sugars_100g', 'proteins_100g', 'salt_100g']
def row(**k):
    return '\t'.join(k.get(h, '') for h in HEAD)
fails = []
def ok(c, m):
    print(('  ok   ' if c else '  FAIL ') + m)
    if not c: fails.append(m)
with tempfile.TemporaryDirectory() as d:
    off = os.path.join(d, 'off.csv.gz'); obf = os.path.join(d, 'obf.csv.gz'); out = os.path.join(d, 'out')
    rows = [
        row(code='9001234567890', product_name='Kekse  Vollkorn', brands='Manner, Neapolitaner', countries_tags='en:austria,en:germany',
            ingredients_text='Weizenmehl, Zucker,\n Palmfett, Emulgator: Lecithine (Soja)', allergens='en:gluten,en:soybeans', traces_tags='en:milk,en:nuts',
            additives_tags='en:e322,en:e322i'),
        row(code='3800123456789', product_name='Лютеница', countries_tags='en:bulgaria'),                                  # name only
        # v2.56: nutrition per 100 g (kcal, or kJ / 4.184; impossible values left out)
        row(code='9001234567906', product_name='Haferkekse', countries_tags='en:austria', ingredients_text='Haferflocken, Zucker', **{
            'energy-kcal_100g': '472', 'fat_100g': '19.50', 'saturated-fat_100g': '9.8', 'carbohydrates_100g': '63.24', 'sugars_100g': '21.4', 'proteins_100g': '8.1', 'salt_100g': '0.625'}),
        row(code='9001234567913', product_name='Saft', quantity='1,5 l', countries_tags='en:austria', ingredients_text='Apfelsaft', **{
            'energy-kj_100g': '192', 'carbohydrates_100g': '10.5', 'sugars_100g': '150', 'fat_100g': 'abc'}),
        row(code='4000000000017', product_name='Brot', countries_tags='en:germany', ingredients_text='Roggenmehl, Wasser, Salz'),
        row(code='4000000000024', product_name='Nur Name DE', countries_tags='en:germany'),                               # DE without ingredients: left out
        row(code='12ab', product_name='bad code', countries_tags='en:austria', ingredients_text='x'),
        row(code='5900000000000', product_name='Polish only', countries_tags='en:poland', ingredients_text='mąka'),
        row(code='5940000000001', product_name='Biscuiți', countries_tags='en:romania', ingredients_text='făină de grâu, zahăr, ouă', allergens='en:gluten,en:eggs'),
        # v2.44: more countries
        row(code='8000000000016', product_name='Grissini', countries_tags='en:italy,en:germany', ingredients_text='farina di grano, olio, sale'),
        row(code='5990000000013', product_name='Pick szalámi', countries_tags='en:hungary', ingredients_text='sertéshús, só, fűszerek'),
        row(code='8590000000011', product_name='Jen jméno', countries_tags='en:czech-republic'),                            # CZ without ingredients: left out
        row(code='8590000000028', product_name='Tatranky', countries_tags='en:czech-republic', ingredients_text='pšeničná mouka, cukr'),
        row(code='3850000000019', product_name='Ajvar', countries_tags='en:croatia', ingredients_text='paprika, patlidžan, ulje'),
        row(code='8000000000023', product_name='Pasta AT IT', countries_tags='en:austria,en:italy', ingredients_text='semola di grano duro'),
        # v2.59: more countries; the USA only for sports food and supplements
        row(code='3830000000015', product_name='Kekse SI', countries_tags='en:slovenia', ingredients_text='pšenična moka, sladkor'),
        row(code='5200000000017', product_name='Feta', countries_tags='en:greece', ingredients_text='γάλα, αλάτι'),
        row(code='8690000000011', product_name='Lokum', countries_tags='en:turkiye', ingredients_text='şeker, nişasta'),
        row(code='0631656703405', product_name='Whey Protein', countries_tags='en:united-states', categories_tags='en:dietary-supplements,en:bodybuilding-supplements,en:protein-powders',
            ingredients_text='whey protein isolate, cocoa, sucralose'),
        row(code='0044000000001', product_name='US Cookies', countries_tags='en:united-states', categories_tags='en:snacks,en:biscuits', ingredients_text='flour, sugar'),
        'only\tthree\tfields',
    ]
    with gzip.open(off, 'wt', encoding='utf-8') as f:
        f.write('\t'.join(HEAD) + '\n' + '\n'.join(r.replace('\n ', ' ') for r in rows) + '\n')
    with gzip.open(obf, 'wt', encoding='utf-8') as f:
        f.write('\t'.join(HEAD) + '\n' + row(code='9008700000000', product_name='Duschgel', countries_tags='en:austria', ingredients_text='Aqua, Sodium Laureth Sulfate, Parfum, Limonene') + '\n')
    env = dict(os.environ, PACK_DATE='2026-12-02')
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'build_pack.py'), off, obf, out], capture_output=True, text=True, env=env)
    ok(r.returncode == 0, 'build_pack.py runs (%s)' % r.stderr.strip()[-200:])
    info = json.load(open(os.path.join(out, 'pack-info.json')))
    ok(info['date'] == '2026-12-02' and 'ODbL' in info['source'], 'pack-info.json: date and licence')
    def load(fn):
        with gzip.open(os.path.join(out, fn), 'rt', encoding='utf-8') as f:
            lines = [json.loads(l) for l in f if l.strip()]
        return lines[0], {x[0]: x for x in lines[1:]}
    hm, main = load('pack-main.ndjson.gz'); hd, de = load('pack-de.ndjson.gz')
    ok(main['9001234567906'][8] == '472,19.5,9.8,63.2,21.4,8.1,0.63' and main['9001234567913'][8] == '46,,,10.5,,,,ml',
       'v2.56: nutrition per 100 g at the end; kcal from kJ; impossible (150 g sugar) and non-numbers left out; a drink (1,5 l) gets ",ml" (%s / %s)' % (main['9001234567906'][8], main['9001234567913'][8]))
    ok(len(main['9001234567890']) == 8 and info['parts']['main']['nn'] == 2, 'no nutrition: no extra field; pack-info counts products with nutrition (%s)' % info['parts']['main'].get('nn'))
    for c in ('9001234567906', '9001234567913'): del main[c]
    hm['n'] -= 2
    ok(hm == {'v': 1, 'part': 'main', 'date': '2026-12-02', 'n': 5} and sorted(main) == ['3800123456789', '5940000000001', '8000000000023', '9001234567890', '9008700000000'], 'main pack: AT, BG, RO + the cosmetic (%s)' % sorted(main))
    k = main['9001234567890']
    ok(k == ['9001234567890', 'f', 'Kekse Vollkorn', 'Manner', 'Weizenmehl, Zucker, Palmfett, Emulgator: Lecithine (Soja)', 'gluten,soybeans', 'milk,nuts', 'e322,e322i'], 'record: spaces tidied, first brand, allergens, traces, additives (%s)' % k)
    ok(main['3800123456789'] == ['3800123456789', 'f', 'Лютеница'], 'name-only product: short record, Cyrillic kept')
    ok(main['9008700000000'][1] == 'c', 'cosmetic from Open Beauty Facts has kind "c"')
    ok(sorted(de) == ['4000000000017', '8000000000016'] and hd['n'] == 2, 'Germany pack: only German products with ingredients, not those already in the main pack (%s)' % sorted(de))
    _, it = load('pack-it.ndjson.gz'); _, hu = load('pack-hu.ndjson.gz'); _, cz = load('pack-cz.ndjson.gz'); _, hr = load('pack-hr.ndjson.gz')
    ok(sorted(it) == ['8000000000016'] and sorted(hu) == ['5990000000013'] and sorted(cz) == ['8590000000028'] and sorted(hr) == ['3850000000019'],
       'v2.44: one file per country; a product sold in IT and DE is in both; AT+IT only in main; no name-only products (%s %s %s %s)' % (sorted(it), sorted(hu), sorted(cz), sorted(hr)))
    ok('8000000000023' in main and sorted(info['parts']) == ['ch', 'cz', 'de', 'gr', 'hr', 'hu', 'it', 'main', 'pl', 'rs', 'si', 'tr', 'us'] and info['parts']['it']['file'] == 'pack-it.ndjson.gz',
       'v2.44/v2.59: pack-info.json lists all 13 parts (%s)' % sorted(info['parts']))
    _, si = load('pack-si.ndjson.gz'); _, gr = load('pack-gr.ndjson.gz'); _, tr = load('pack-tr.ndjson.gz'); _, us = load('pack-us.ndjson.gz'); _, pl = load('pack-pl.ndjson.gz')
    ok(sorted(si) == ['3830000000015'] and sorted(gr) == ['5200000000017'] and gr['5200000000017'][4] == 'γάλα, αλάτι' and sorted(tr) == ['8690000000011'] and sorted(pl) == ['5900000000000'],
       'v2.59: Slovenia, Greece (Greek letters kept), Turkey (en:turkiye), Poland each in their own file')
    ok(sorted(us) == ['0631656703405'], 'v2.59: USA: only sports food and supplements (the protein powder), not the cookies (%s)' % sorted(us))
    ok(info['parts']['main']['n'] == 7 and info['parts']['main']['ni'] == 6 and info['parts']['main']['bytes'] > 0 and info['parts']['main']['cosmetic'] == 1, 'pack-info counts (%s)' % info['parts']['main'])
    ok('"bad": 1' in r.stdout, 'a broken line is counted and skipped')
    ok('ODbL' in open(os.path.join(out, 'README.md')).read(), 'README.md names the licence')
print('ALL PASSED' if not fails else '%d FAILED' % len(fails))
sys.exit(1 if fails else 0)
