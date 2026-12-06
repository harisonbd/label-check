"""Builds data/names-food.json: plain food ingredient names in several languages (for "does the app know this name?").
Source: Open Food Facts taxonomies (ingredients.txt and additives.txt), licence ODbL: https://world.openfoodfacts.org/data
Run:  python tools/build_names.py <openfoodfacts-server>/taxonomies  data/names-food.json  [--add-only bg]
Names are normalised exactly like norm() in db.js."""
import sys, json, re, unicodedata, os
LANGS = ['en', 'de', 'bg', 'fr', 'it', 'es', 'hr', 'cs', 'sk', 'sl', 'hu', 'ro', 'pl', 'sr', 'mk']
# v2.97: a word with Latin and Cyrillic letters is a typing mistake in the source ("mариноване"): one alphabet, as fixScript() in db.js
LAT2CYR = dict(zip('ABCEHKMOPTXYacexopyk' + 'm', 'АВСЕНКМОРТХУасехорук' + 'м'))
CYR2LAT = dict(zip('АВСЕНКМОРТХУасеорхук', 'ABCEHKMOPTXYaceopxyk'))
def fix_script(s):
    def one(m):
        w = m.group(0)
        c = sum(1 for ch in w if '\u0400' <= ch <= '\u04ff'); l = sum(1 for ch in w if ch.isascii() and ch.isalpha())
        if not c or not l: return w
        oc = sum(1 for ch in w if '\u0400' <= ch <= '\u04ff' and ch not in CYR2LAT); ol = sum(1 for ch in w if ch.isascii() and ch.isalpha() and ch not in LAT2CYR)
        side = 1 if oc > ol else -1 if ol > oc else (1 if c > l else -1 if l > c else 0)
        if not side: return w
        mp = LAT2CYR if side > 0 else CYR2LAT
        return ''.join(mp.get(ch, ch) for ch in w)
    return re.sub(r'[^\W\d_]+', one, s)
def norm(s):                       # same rule as norm() in db.js
    s = fix_script(s).lower().replace('ß', 'ss').replace('ё', 'е')
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9а-я]+', ' ', s).strip()
def read(path, langs=None):
    out = set()
    for line in open(path, encoding='utf-8'):
        m = re.match(r'^([a-z]{2,3}):\s*(.+)$', line.rstrip('\n'))
        if not m or m.group(1) not in (langs or LANGS): continue
        for part in m.group(2).split(','):
            part = re.sub(r'\s*\(.*?\)\s*', ' ', part)         # no "(note)" parts
            n = norm(part)
            if len(n) >= 4 and not re.fullmatch(r'[\d ]+', n) and len(n.split()) <= 5 and not re.match(r'^e\d{3}', n):
                out.add(n)
    return out
# v2.97: "--add-only bg" keeps the names already in <dst> and adds only the names of these languages (a full rebuild with a newer
# taxonomy changes the names of all 15 languages; test the photo reader on the photo sets before that)
args = sys.argv[1:]; only = None
if '--add-only' in args:
    k = args.index('--add-only'); only = set(args[k + 1].split(',')); args = args[:k] + args[k + 2:]
src, dst = args[0], args[1]
ing = os.path.join(src, 'food', 'ingredients.txt') if os.path.exists(os.path.join(src, 'food', 'ingredients.txt')) else os.path.join(src, 'ingredients.txt')
names = read(ing, only) | read(os.path.join(src, 'additives.txt'), only)
# v2.97: nutrient names (minerals, vitamins, amino acids, nucleotides, other substances) are ingredient names too
for f in ['minerals.txt', 'vitamins.txt', 'amino_acids.txt', 'nucleotides.txt', 'other_nutritional_substances.txt']:
    if os.path.exists(os.path.join(src, f)): names |= read(os.path.join(src, f), only)
if only and os.path.exists(dst):
    names |= {norm(n) for n in json.load(open(dst, encoding='utf-8'))['names']}
extra = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'names-food-extra.txt')   # v2.66: frequent names from product texts
if os.path.exists(extra):
    names |= {norm(l) for l in open(extra, encoding='utf-8') if l.strip() and not l.startswith('#')}
names = sorted(names)
json.dump({'v': 1, 'source': 'Open Food Facts ingredients and additives taxonomies, plus frequent names from Open Food Facts product texts (ODbL)', 'n': len(names), 'names': names}, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(names), 'names', os.path.getsize(dst), 'bytes')
