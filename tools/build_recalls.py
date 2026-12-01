"""Builds data/recalls.json: EU Safety Gate alerts for cosmetics and chemical products, by barcode (v2.72).

Source: EU Safety Gate, the EU rapid alert system for dangerous non-food products (European Commission).
Weekly reports as XML: https://ec.europa.eu/safety-gate-alerts/api/download/weeklyReport/list/xml/en
Reuse: (c) European Union, reuse authorised with acknowledgement (Commission Decision 2011/833/EU).

Run:  python3 -I tools/build_recalls.py data/recalls.json [--weeks 156]
GitHub runs it every week (.github/workflows/recalls.yml). Only the Python standard library is used.

Output (one entry per barcode, the newest alert wins):
  {"v": 1, "built": "YYYY-MM-DD", "weeks": N, "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "n": count,
   "r": {"<barcode>": ["YYYY-MM-DD", "<alert id>", "<substance or ''>", ["chem", ...], "c"|"h", 0|1]}}
  c = cosmetic, h = chemical / household product; the last number is 1 when the alert is about fakes (counterfeit).
The app links an alert as https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/<alert id>.
"""
import sys, re, json, time, datetime, urllib.request, xml.etree.ElementTree as ET

LIST_URL = 'https://ec.europa.eu/safety-gate-alerts/api/download/weeklyReport/list/xml/en'
UA = 'label-check-recalls/1.0 (+https://github.com/harisonbd/label-check)'
CATS = {'cosmetics': 'c', 'chemical products': 'h'}
OTHER = re.compile(r'cosmetic|hygien|chemical|clean|detergent|soap|lamp oil', re.I)   # "Other - Hygiene products" etc.
RISK = {'chemical': 'chem', 'microbiological': 'micro', 'health risk / other': 'health', 'burns': 'burns', 'fire': 'fire',
        'choking': 'choke', 'environment': 'env', 'damage to sight': 'sight', 'injuries': 'injury'}
STOP = {'CLP', 'SPF', 'EU', 'EC', 'REACH', 'POP', 'POPS', 'CE', 'UV', 'UVA', 'UVB', 'CFU', 'GHS', 'PH', 'ID'}


def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/xml'})
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as e:                                   # network hiccup: wait and try again
            if i == tries - 1:
                raise
            print('  retry', i + 1, url[:90], e)
            time.sleep(5 * (i + 1))


def text(node, tag):
    x = node.find(tag)
    return (x.text or '').strip() if x is not None and x.text else ''


def ymd(s):                                                       # "29-10-2026" or "27/11/2026" -> "2026-10-29"
    m = re.match(r'^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})', s or '')
    return '%s-%02d-%02d' % (m.group(3), int(m.group(2)), int(m.group(1))) if m else ''


def codes(raw):
    """Barcodes from the free-text field: "123…, 456…", "5 901234 123457", "EAN: 123…/456…"."""
    out = []
    for part in re.split(r'[,;/|\n]+|\s{2,}', raw or ''):
        t = part.strip()
        if re.fullmatch(r'[\d \.-]+', t) and 8 <= len(re.sub(r'\D', '', t)) <= 14:
            out.append(re.sub(r'\D', '', t))                      # one code written in groups
        else:
            out += re.findall(r'(?<!\d)(\d{8}|\d{12,14})(?!\d)', t)
    norm = []
    for c in out:
        if len(c) == 14 and c[0] == '0':
            c = c[1:]                                              # GTIN-14 with a leading 0 = the EAN-13 on the pack
        if len(c) == 12:
            c = '0' + c                                            # UPC-A -> EAN-13 (the app also tries both)
        if len(c) in (8, 13, 14) and c not in norm and not re.fullmatch(r'0+', c):
            norm.append(c)
    return norm


def substance(danger):
    """The short name of the substance, when the text gives one in brackets: "... (BMHCA), which is prohibited ..."."""
    for m in re.finditer(r'\(([^()]{2,40})\)', danger or ''):
        x = re.split(r'\s+[-–/]\s+|/', m.group(1))[0].strip()
        if re.fullmatch(r'[A-Za-zΔ0-9][A-Za-z0-9Δ\-]{1,15}', x) and sum(ch.isupper() for ch in x) >= 2 \
                and x.upper() not in STOP and not re.match(r'(?i)measured|max|min', x):
            return x
    return ''


def risks(raw):
    out = []
    for p in re.split(r'\s*,\s*', raw or ''):
        if p:
            k = RISK.get(p.lower(), 'other')
            if k not in out:
                out.append(k)
    return out or ['other']


def main():
    if len(sys.argv) < 2:
        sys.exit('usage: build_recalls.py OUT.json [--weeks N]')
    out_path = sys.argv[1]
    weeks = int(sys.argv[sys.argv.index('--weeks') + 1]) if '--weeks' in sys.argv else 156
    lst = ET.fromstring(get(LIST_URL))
    reports = []
    for w in lst.iter('weeklyReport'):
        d, u = ymd(text(w, 'publicationDate')), text(w, 'URL')
        if d and u.startswith('https://ec.europa.eu/'):
            reports.append((d, u))
    reports.sort(reverse=True)
    if len(reports) < 100:
        sys.exit('The Safety Gate list has only %d reports: something is wrong, nothing written.' % len(reports))
    reports = reports[:weeks]
    best, done, failed, alerts = {}, 0, 0, 0
    for d, u in reports:
        try:
            root = ET.fromstring(get(u))
        except Exception as e:
            failed += 1
            print('  FAILED', d, e)
            continue
        done += 1
        for n in root.iter('notifications'):
            cat = text(n, 'category')
            kind = CATS.get(cat.lower()) or (('c' if 'cosmetic' in cat.lower() else 'h') if cat.lower().startswith('other') and OTHER.search(cat) else None)
            if not kind:
                continue
            cs = codes(text(n, 'barcode'))
            m = re.search(r'alertDetail/(\d+)', text(n, 'reference'))
            date = ymd(text(n, 'publicationDate')) or d
            if not cs or not m:
                continue
            alerts += 1
            words = ' '.join(text(n, k) for k in ('danger', 'description', 'name', 'measures', 'type'))
            rec = [date, m.group(1), substance(text(n, 'danger')), risks(text(n, 'riskType')), kind,
                   1 if re.search(r'counterfeit', words, re.I) else 0]
            for c in cs:
                if c not in best or best[c][0] < date:
                    best[c] = rec
        time.sleep(0.5)                                            # be polite to the EU server
    if done < 0.8 * len(reports):
        sys.exit('Only %d of %d weekly reports could be read: nothing written.' % (done, len(reports)))
    data = {'v': 1, 'source': 'EU Safety Gate (European Commission), weekly reports; (c) European Union, reuse authorised (Commission Decision 2011/833/EU)',
            'built': datetime.date.today().isoformat(), 'weeks': len(reports), 'from': reports[-1][0], 'to': reports[0][0],
            'n': len(best), 'r': dict(sorted(best.items()))}
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('%d weekly reports (%d failed), %d alerts with a barcode, %d barcodes, %s to %s' % (done, failed, alerts, len(best), data['from'], data['to']))


if __name__ == '__main__':
    main()
