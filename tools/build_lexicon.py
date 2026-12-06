"""v2.95: data/lexicon.txt = the words the photo reader may choose from when a word is misread (paddle-worker-7.js).
One word per line, normalised like norm() in db.js (lower case, no accents, ß -> ss), letters only, 4+ letters.
Sources (already in the app): data/names-food.json (Open Food Facts names, ODbL), data/db-cosmetics.json (EU CosIng INCI names),
data/db-food.json (additive names in all label languages), data/db-meta.json (additive classes).
Run: python3 tools/build_lexicon.py"""
import json, re, unicodedata, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
def norm(s):
    s = s.lower().replace('ß', 'ss').replace('ё', 'е')
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9а-я]+', ' ', s).strip()
words = set()
def add(name):
    for w in norm(str(name)).split():
        if len(w) >= 4 and not re.search(r'\d', w): words.add(w)
for n in json.load(open(P('data', 'names-food.json'), encoding='utf-8'))['names']: add(n)
cos = json.load(open(P('data', 'db-cosmetics.json'), encoding='utf-8'))
for it in cos['items']: add(it[0])
food = json.load(open(P('data', 'db-food.json'), encoding='utf-8'))
for a in food.get('additives', []):
    for l, names in (a.get('n') or {}).items():
        for n in names: add(n)
meta = json.load(open(P('data', 'db-meta.json'), encoding='utf-8'))
for c in meta.get('foodClasses', []):
    for l, n in c.items(): add(n)
# v2.97: Bulgarian label words (tools/build_words_bg.py: Open Food Facts taxonomies + frequent words of Bulgarian ingredient texts)
wb = P('tools', 'words-bg.txt')
if os.path.exists(wb):
    for line in open(wb, encoding='utf-8'):
        if line.strip() and not line.startswith('#'): add(line.strip())
# label words that are no ingredients but stand in every list (so they are never "fixed" into a name)
for w in ['zutaten', 'enthalten', 'enthalt', 'spuren', 'kann', 'anteil', 'mindestens', 'ingredients', 'contain', 'contains', 'traces',
          'съставки', 'съдържа', 'следи', 'може', 'ingredienti', 'contenere', 'sastojci', 'sestavine', 'ingrédients', 'peut', 'contenir']: add(w)
out = sorted(words)
open(P('data', 'lexicon.txt'), 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print(len(out), 'words', os.path.getsize(P('data', 'lexicon.txt')), 'bytes')
