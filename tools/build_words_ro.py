"""v3.10: Romanian label words (tools/words-ro.txt) and the reader's Romanian letter fixes (data/ro-letters.txt).
The photo reader's Latin letter list (ocr-paddle/dict-latin.txt) has no ă, ș, ț (it has â, î, ş). On a Romanian label the reader
leaves these letters out: "apă" -> "ap", "conservanți" -> "conservani", "și" -> "i" (8 Dec: 0 of 540 ă in the 100 Romanian gold
photos). data/lexicon.txt had almost no Romanian words either. Sources, all free:
  1. the Romanian words of the Open Food Facts taxonomies (ODbL): ingredients, additives, allergens, processing words …
  2. frequent words of Romanian ingredient texts on Open Food Facts (ODbL; products sold in Romania, field ingredients_text_ro):
     seen in 3+ products and a real Romanian word (LibreOffice Romanian Hunspell list ro_RO, used here only as a check, nothing of it
     is shipped), or seen in 10+ products and not a typo of a much more frequent word. The test products are left out (--exclude).
  3. the other forms of these words that Hunspell knows (singular and plural forms: "conservant" -> "conservanți", "gras" -> "grași").
Outputs:
  tools/words-ro.txt    the Romanian words with their letters. NOT in data/lexicon.txt yet: measured 8 Dec on gold 550 with the reader
                        reading again with them, +1 name of 4,912 (113 reads changed), so the reader's word list stays as it is.
  data/ro-letters.txt   "read<TAB>word": a form the reader gives when it leaves out ă/ș/ț (each one left out or read as a/s/t, at least
                        one left out) -> the Romanian word. Kept when one word is clearly behind it (3 times more frequent in the texts than
                        the next) and the form is no real word itself (Hunspell, without accents) or that word is 10 times rarer.
Run: python3 tools/build_words_ro.py <openfoodfacts-server>/taxonomies <ro-texts> ro_RO.aff ro_RO.dic [--exclude codes.txt]
     <ro-texts> = JSON {code: ingredients_text_ro} or TSV "word<TAB>products" (the same count, made where the texts are);
     get the texts with: python3 tools/build_words_ro.py --fetch ro-texts.json   (Open Food Facts search API, ~16 pages)
Data used for v3.10: 4,818 Romanian texts (16 search pages, 8 Dec 2026; the 550 gold products left out), counted in a browser tab
(same rule as counts()): _proposals/goldset/ro-text-words-2026-12-08.tsv."""
import collections, json, os, re, sys, time, unicodedata, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RO_LET = 'a-zăâîșț'
SHORT_OTHER = {'gum', 'can', 'far', 'fil', 'pan', 'und', 'mal', 'tra', 'nar', 'mas', 'sup', 'rou', 'fin', 'pr', 'fr', 'ra', 'mr', 'oil', 'tea'}   # en / de / fr / it / es / hr
def ro(s):
    """lower case, the cedilla letters ş ţ as the comma letters ș ț (both are seen on labels; the reader has ş)."""
    return s.lower().replace('ş', 'ș').replace('ţ', 'ț')
def plain(s):
    """as norm() in db.js: no accents, letters and digits only."""
    s = s.lower().replace('ß', 'ss')
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9а-я]+', ' ', s).strip()
def words(text):
    return re.findall('[' + RO_LET + ']+', ro(text))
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
        forms.add(ro(w))
        for f in fl:
            for strip, add, cond in rules.get(f, ()):
                if (cond and not cond.search(w)) or (strip and not w.endswith(strip)): continue
                forms.add(ro((w[:-len(strip)] if strip else w) + add))
    return forms
def fetch(out):
    texts = {}
    for p in range(1, 40):
        u = ('https://world.openfoodfacts.org/api/v2/search?countries_tags_en=romania&states_tags=en:ingredients-completed'
             '&fields=code,ingredients_text_ro&page_size=500&page=%d' % p)
        j = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'LabelCheck-build/1.0'}), timeout=120))
        for x in j.get('products', []):
            if (x.get('ingredients_text_ro') or '').strip(): texts[x['code']] = x['ingredients_text_ro']
        if p * 500 >= j.get('count', 0): break
        time.sleep(3)
    json.dump(texts, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    print(len(texts), 'Romanian texts in', out)
def counts(src, exclude):
    if src.endswith('.tsv'):
        wc = collections.Counter()
        for line in open(src, encoding='utf-8'):
            w, _, c = line.rstrip('\n').partition('\t')
            if w and c.isdigit(): wc[w] = int(c)
        return wc
    wc = collections.Counter()
    for code, text in json.load(open(src, encoding='utf-8')).items():
        if code in exclude or code.lstrip('0') in exclude: continue
        for w in set(words(text)): wc[w] += 1
    return wc
def main(tax, src, aff, dic, exclude):
    H = hunspell(aff, dic)
    HP = {plain(w) for w in H}
    taxw = set()
    for f in ['food/ingredients.txt', 'additives.txt', 'allergens.txt', 'ingredients_processing.txt', 'minerals.txt', 'vitamins.txt', 'amino_acids.txt',
              'additives_classes.txt', 'nucleotides.txt', 'other_nutritional_substances.txt', 'preservation.txt']:
        for line in open(os.path.join(tax, f), encoding='utf-8'):
            m = re.match(r'^(?:ro|stopwords:ro):\s*(.+)$', line.rstrip('\n'))
            if m: taxw |= {w for w in words(m.group(1)) if len(w) >= 2 and w in H}
    wc = counts(src, exclude)
    bylen = collections.defaultdict(list)
    for w in wc: bylen[len(w)].append(w)
    def ed1(a, b):
        if len(a) == len(b): return sum(x != y for x, y in zip(a, b)) == 1
        if len(a) > len(b): a, b = b, a
        return any(b[:k] + b[k + 1:] == a for k in range(len(b)))
    def typo(w):
        return any(v != w and wc[v] >= 3 * wc[w] and ed1(w, v) for L in (len(w) - 1, len(w), len(w) + 1) for v in bylen.get(L, ()))
    # a word without ă/ș/ț whose form with them is a real word ("zahar" for "zahăr", typed without the letters) is not a word of its own
    lettered = collections.defaultdict(set)
    for w in H: lettered[plain(w)].add(w)
    def unlettered(w): return w not in H and any(x != w for x in lettered.get(plain(w), ()))
    mined = {w for w, c in wc.items() if len(w) >= 2 and not unlettered(w) and ((c >= 3 and w in H) or w in taxw or (c >= 10 and len(w) >= 4 and not typo(w)))}
    base = taxw | mined
    def sib(w):
        # the singular / plural and masculine / feminine forms of a noun or adjective (no article forms, no verb forms)
        out = set()
        if re.search('(?:ul|ului|lor)$', w): return out     # an article form ("acidul", "laptelui") has no other forms here
        if w[-1] not in 'ăeiauâî':
            out |= {w + e for e in ('ă', 'e', 'i', 'uri')}
            for a, b in (('t', 'ț'), ('s', 'ș'), ('st', 'șt'), ('d', 'z')):
                if w.endswith(a): out.add(w[:-len(a)] + b + 'i')
        elif w[-1] in 'ăe':
            out |= {w[:-1] + e for e in ('ă', 'e', 'i')} | ({w[:-1]} if w[-1] == 'ă' else set())   # "albă" -> "alb"; not "dulce" -> "dulc"
        elif w[-1] == 'i' and len(w) > 4:
            s = w[:-1]
            out |= {s, s + 'ă', s + 'e'}
            for pl, sg in (('ț', 't'), ('ș', 's'), ('z', 'd')):
                if s.endswith(pl): out |= {s[:-1] + sg, s[:-1] + sg + 'ă', s[:-1] + sg + 'e'}
        return {x for x in out if x != w and len(x) >= 3}
    forms = {x for w in base if w in H for x in sib(w) if x in H} - base
    allw = sorted(base | forms)
    hdr = ['# v3.10: Romanian label words for data/lexicon.txt (tools/build_words_ro.py). Source: Open Food Facts taxonomies and Romanian',
           '# ingredient texts (ODbL); checked against the LibreOffice Romanian Hunspell list (not shipped).',
           '# %d taxonomy words, %d frequent words (3+ products), %d other forms (Hunspell), %d together.' % (len(taxw), len(mined - taxw), len(forms), len(allw))]
    open(os.path.join(ROOT, 'tools', 'words-ro.txt'), 'w', encoding='utf-8').write('\n'.join(hdr + allw) + '\n')
    # the reader's forms -> the word
    weight = lambda w: wc.get(w, 0) + (1 if w in taxw else 0)
    cand = collections.defaultdict(set)
    for w in allw:
        pos = [i for i, ch in enumerate(w) if ch in 'ășț']
        if not pos or len(pos) > 4: continue
        for m in range(1, 1 << len(pos)):          # bit set = left out, else read as the plain letter; at least one left out
            out, drop = [], {pos[j] for j in range(len(pos)) if m >> j & 1}
            for i, ch in enumerate(w):
                if i not in drop: out.append(ch)
            v = plain(''.join(out))
            if len(v) >= 2 and ' ' not in v: cand[v].add(w)
    same = collections.Counter()                   # how often the form itself stands in the texts as a word ("fina" = fină, "fin")
    for w, c in wc.items(): same[plain(w)] = max(same[plain(w)], c)
    rows = []
    for v, ws in sorted(cand.items()):
        ws = sorted(ws, key=lambda w: (-weight(w), w))
        if len({plain(w) for w in ws}) > 1 and weight(ws[0]) < 3 * max(1, weight(ws[1])): continue
        # a form that is a real word itself stays, unless the word behind it is 10 times more frequent ("finã" on a label is făină
        # 904 : 13 against fină)
        if v in HP and weight(ws[0]) < 10 * max(1, same[v]): continue
        # short forms ("ap" = apă) only for frequent words, and never a short word of another label language ("gum", "und", "can")
        if len(v) <= 3 and (weight(ws[0]) < 30 or v in HP or v in SHORT_OTHER): continue
        rows.append(v + '\t' + ws[0])
    hdr2 = ['# v3.10: the photo reader leaves out ă, ș, ț (its letter list has no such letters). "read<TAB>word": a form it gives on a Romanian',
            '# label -> the Romanian word (tools/build_words_ro.py; words from Open Food Facts, ODbL). The app uses a line only for a word that',
            '# is not a known word, on a label with Romanian text. %d lines.' % len(rows)]
    open(os.path.join(ROOT, 'data', 'ro-letters.txt'), 'w', encoding='utf-8').write('\n'.join(hdr2 + rows) + '\n')
    print(len(taxw), 'taxonomy words,', len(mined - taxw), 'frequent words,', len(forms), 'other forms,', len(allw), 'in tools/words-ro.txt;',
          len(rows), 'lines in data/ro-letters.txt')
if __name__ == '__main__':
    a = sys.argv[1:]; ex = set()
    if a and a[0] == '--fetch': fetch(a[1]); sys.exit()
    if '--exclude' in a:
        k = a.index('--exclude'); ex = set(open(a[k + 1]).read().split()); a = a[:k] + a[k + 2:]
    main(*a, ex)
