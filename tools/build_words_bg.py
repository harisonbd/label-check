"""v2.97: tools/words-bg.txt = Bulgarian label words for data/lexicon.txt (the photo reader's word list) and for joining glued words.
The Bulgarian part of the word list was small (2,343 words against 36,113 Latin ones), so the reader could not repair Bulgarian words
("киселинността", "стабилизатори", "набухватели" were missing). Two sources, both Open Food Facts (ODbL):
  1. the Bulgarian words of the taxonomies: processing words ("пастьоризирано"), additive classes, allergens, minerals, vitamins …
  2. frequent words of the Bulgarian ingredient texts in the offline pack: seen in 5+ products, and a real Bulgarian word (LibreOffice
     Bulgarian Hunspell list, used here only as a check, nothing of it is shipped) or a taxonomy word, or seen in 10+ products and not
     a typo of a much more frequent word ("киселиността" next to "киселинността"). The test products are left out (--exclude).
Run: python3 tools/build_words_bg.py <openfoodfacts-server>/taxonomies pack-main.ndjson.gz bg_BG.aff bg_BG.dic [--exclude codes.txt]
Then: python3 tools/build_lexicon.py"""
import collections, gzip, json, os, re, sys, unicodedata
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def norm(s):
    s = s.lower().replace('ß', 'ss').replace('ё', 'е')
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9а-я]+', ' ', s).strip()
def hunspell(aff, dic):
    rules = collections.defaultdict(list)
    for line in open(aff, encoding='utf-8'):
        p = line.split()
        if len(p) >= 5 and p[0] == 'SFX':
            rules[p[1]].append(('' if p[2] == '0' else p[2], '' if p[3] == '0' else p[3].split('/')[0], None if p[4] == '.' else re.compile('(?:' + p[4] + ')$')))
    forms = set()
    for i, line in enumerate(open(dic, encoding='utf-8')):
        w, _, fl = line.strip().partition('/')
        if i == 0 or not w: continue
        forms.add(norm(w))
        for f in fl:
            for strip, add, cond in rules.get(f, ()):
                if (cond and not cond.search(w)) or (strip and not w.endswith(strip)): continue
                forms.add(norm((w[:-len(strip)] if strip else w) + add))
    return forms
def main(tax, pack, aff, dic, exclude):
    H = hunspell(aff, dic)
    taxw = set()
    for f in ['food/ingredients.txt', 'additives.txt', 'allergens.txt', 'ingredients_processing.txt', 'minerals.txt', 'vitamins.txt', 'amino_acids.txt',
              'additives_classes.txt', 'nucleotides.txt', 'other_nutritional_substances.txt', 'preservation.txt']:
        for line in open(os.path.join(tax, f), encoding='utf-8'):
            m = re.match(r'^(?:bg|stopwords:bg):\s*(.+)$', line.rstrip('\n'))
            if m: taxw |= {w for w in norm(m.group(1)).split() if len(w) >= 4 and re.fullmatch('[а-я]+', w)}
    wc = collections.Counter()
    for i, line in enumerate(gzip.open(pack, 'rt', encoding='utf-8')):
        if i == 0: continue
        p = json.loads(line); ing = p[4] if len(p) > 4 else ''
        if not ing or p[0] in exclude or p[0].lstrip('0') in exclude: continue
        letters = len(re.findall(r'[^\W\d_]', ing)); cyr = len(re.findall('[а-яА-ЯёЁ]', ing))
        if cyr < 0.6 * max(1, letters): continue
        for w in set(norm(ing).split()):
            if len(w) >= 4 and re.fullmatch('[а-я]+', w): wc[w] += 1
    bylen = collections.defaultdict(list)
    for w in wc: bylen[len(w)].append(w)
    def ed1(a, b):
        if len(a) == len(b): return sum(x != y for x, y in zip(a, b)) == 1
        if len(a) > len(b): a, b = b, a
        return any(b[:k] + b[k + 1:] == a for k in range(len(b)))
    def typo(w):
        return any(v != w and wc[v] >= 3 * wc[w] and ed1(w, v) for L in (len(w) - 1, len(w), len(w) + 1) for v in bylen.get(L, ()))
    NOT_BG = {'молоко', 'борошно', 'порошок', 'сахар', 'масло'}   # Russian / Ukrainian label words (масло is Bulgarian too but already known)
    mined = {w for w, c in wc.items() if c >= 5 and w not in NOT_BG and (w in H or w in taxw or (c >= 10 and not typo(w))) and not (w not in H and typo(w))}
    # the other forms of each Bulgarian word that Hunspell knows ("бананов" -> "бананово", "бананова"): a correct form that is not in the
    # list could otherwise be "repaired" by the reader into a near known form
    app = set()   # the Bulgarian words build_lexicon.py takes from the app's own data (not from this file, so a second run gives the same file)
    for n in json.load(open(os.path.join(ROOT, 'data', 'names-food.json'), encoding='utf-8'))['names']: app |= set(norm(n).split())
    for a in json.load(open(os.path.join(ROOT, 'data', 'db-food.json'), encoding='utf-8')).get('additives', []):
        for names in (a.get('n') or {}).values(): app |= {w for n in names for w in norm(n).split()}
    base = taxw | mined | {w for w in app if len(w) >= 4 and re.fullmatch('[а-я]+', w)}
    def sib(w):
        stems = {w} | ({w[:-1]} if len(w) > 4 and w[-1] in 'аоияе' else set())
        out = {s + e for s in stems for e in ('', 'а', 'о', 'и')}
        out |= {s[:-2] + e for s in stems if s.endswith('ен') for e in ('на', 'но', 'ни')}
        return {x for x in out if x != w and len(x) >= 4}
    forms = {x for w in base for x in sib(w) if x in H} - base
    out = sorted(taxw | mined | forms)
    hdr = ['# v2.97: Bulgarian label words for data/lexicon.txt (tools/build_words_bg.py). Source: Open Food Facts taxonomies and the',
           '# Bulgarian ingredient texts of the offline pack (ODbL); checked against the LibreOffice Bulgarian Hunspell list (not shipped).',
           '# %d taxonomy words, %d frequent words (5+ products), %d other forms of the Bulgarian words (Hunspell), %d together.' % (len(taxw), len(mined), len(forms), len(out))]
    open(os.path.join(ROOT, 'tools', 'words-bg.txt'), 'w', encoding='utf-8').write('\n'.join(hdr + out) + '\n')
    print(len(taxw), 'taxonomy words,', len(mined), 'frequent words,', len(forms), 'other forms,', len(out), 'in tools/words-bg.txt')
if __name__ == '__main__':
    a = sys.argv[1:]; ex = set()
    if '--exclude' in a:
        k = a.index('--exclude'); ex = set(open(a[k + 1]).read().split()); a = a[:k] + a[k + 2:]
    main(*a, ex)
