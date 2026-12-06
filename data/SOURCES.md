# Label Check – ingredient database (v2)

Built 2026-12-02 by `tools/build_db.py`. Works offline. Test: `node tools/test_db.js`.

## Files

| File | Size | What is in it |
|---|---|---|
| db-cosmetics.json | 1.7 MB (330 KB zipped) | 33,602 INCI names from EU CosIng: function, level, flags, links to the sources. 1,417 extra names (US INCI names, WATER→AQUA, Lilial…). |
| db-food.json | 0.16 MB (32 KB zipped) | 541 E-numbers with names in EN/DE/BG, the 14 EU food allergens (EN/DE/BG), 1 food rule (trans fat). |
| recalls.json | 0.18 MB (30 KB zipped) | v2.72: about 2,900 barcodes with an EU Safety Gate alert (cosmetics, chemical products): date, alert id, substance, risk. Rebuilt every week; the app reads it like an app file (no new cache VERSION). |
| db-meta.json | 0.38 MB (63 KB zipped) | Level names and reason texts in EN/DE/BG, 82 function names, EU annex entries (limits, conditions, expert opinion links), ED and IARC entries, sources. |

## Sources (all free)

- **names-food.json** (v2.21): plain food ingredient names (about 48,000, 15 languages) from the Open Food Facts taxonomies (ingredients.txt, additives.txt), licence ODbL. Build: `python tools/build_names.py <openfoodfacts-server>/taxonomies data/names-food.json`. Used only to know a name; it adds no warnings. v2.66: plus 642 frequent names from the offline pack's product texts (tools/names-food-extra.txt, picked by hand: no allergens, oils, additive classes or cosmetic names). v2.72: plus 99 vitamin and mineral names (EN/DE/BG).
- **v2.97 (Bulgarian)**: names-food.json also gets the Bulgarian names of the Open Food Facts minerals, vitamins, amino acids, nucleotides and other-substances taxonomies (`build_names.py … --add-only bg`) and 101 frequent Bulgarian names from the offline pack (names-food-extra.txt, same rules). data/lexicon.txt (the photo reader's word list) also gets tools/words-bg.txt: the Bulgarian words of the Open Food Facts taxonomies plus frequent words of Bulgarian ingredient texts in the offline pack (ODbL), built by tools/build_words_bg.py. The LibreOffice Bulgarian Hunspell list is used there only as a "real word?" check at build time; nothing of it is shipped.

| Source | Used for | Downloaded |
|---|---|---|
| [EU CosIng](https://ec.europa.eu/growth/tools-databases/cosing/) – all 33,656 ingredients + Annexes II–VI (2,389 entries) | cosmetics: function, banned / restricted, fragrance allergens | 2026-10-20 |
| [EU endocrine disruptor lists I–III](https://edlists.org/the-ed-lists) | concern / under review | 2026-10-20 |
| [IARC list of classifications](https://monographs.iarc.who.int/list-of-classifications/) (Groups 1, 2A, 2B) | concern | 2026-10-20 |
| [EU food additives database](https://ec.europa.eu/food/food-feed-portal/screen/food-additives/search) | which E-numbers are allowed in the EU | 2026-10-20 |
| [Open Food Facts taxonomies](https://github.com/openfoodfacts/openfoodfacts-server/tree/main/taxonomies) (ODbL) | additive and allergen names in EN/DE/BG, EFSA links, vegan flags | 2026-10-20 |
| Regulation (EU) 1169/2011, Annex II | the 14 food allergens | – |
| [EMA / European Commission: Annex to the guideline "Excipients in the labelling and package leaflet of medicinal products for human use" (SANTE-2017-11668), revision 5](https://www.ema.europa.eu/en/annex-european-commission-guideline-excipients-labelling-package-leaflet-medicinal-products-human) – all-languages XLSX, sheets EN/DE/BG | medicines: 45 fillers with a known effect and their package-leaflet warnings → `ema-excipients.json` (built by `tools/build_ema.py`) | 2026-11-28 |
| [EFSA: Overview on Tolerable Upper Intake Levels](https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf), version 11 (Aug 2025) | supplements: upper limits for adults (in `db.js`, checkDoses) | 2026-11-28 |
| [Regulation (EC) 1925/2006, Annex III](https://eur-lex.europa.eu/eli/reg/2006/1925/oj) (Part A banned, Part B limited, Part C under EU review; monacolins: EU vote of 13 May 2026 for a ban) | food: ephedra, yohimbe, aloe-emodin / emodin / danthron = red; red yeast rice, senna / cascara / frangula / rhubarb root = orange; green tea extract (EGCG) in supplements = blue i (in `db.js`, checkAnnex3; v2.72) | 2026-12-01 |
| [EU Safety Gate](https://ec.europa.eu/safety-gate-alerts/screen/webReport) weekly reports (XML; (c) European Union, reuse authorised, Decision 2011/833/EU) | cosmetics and chemical products with an EU safety alert, by barcode → `recalls.json` (built every Saturday by `tools/build_recalls.py`, workflow recalls.yml; last 3 years; v2.72) | weekly |

Credit in the app: "Ingredient data: European Commission (CosIng, food additives database), edlists.org, IARC/WHO, Open Food Facts (ODbL)."

## Levels (most severe first) – never "safe"

| Code | Level | Colour | Comes from |
|---|---|---|---|
| b | Banned in EU | red | CosIng Annex II without conditions · E-number not on the EU additive list · E171 · nano-only bans when the label says (nano) |
| c | Concern | orange | EU ED list I (health) · IARC 1 / 2A / 2B · curated: formaldehyde releasers, MI/MCI, Southampton colours, nitrite/nitrate, trans fat |
| u | Under review | orange | EU ED list II or III (health) |
| r | Restricted | info | CosIng Annex III–VI · Annex II with conditions ("except…", "when used in hair dye…") · D4/D5/D6 (REACH) · EU label warnings (aspartame, polyols) |
| n | No concerns found | green | none of the above |

Flags: `f` fragrance · `a` fragrance allergen that must be on the label (Regulation (EU) 2023/1545) · `e` endocrine finding for the environment only (note, no colour change) · `o` old CosIng name · `h` EFSA exposure note (food, note only).

## Decisions (change them in `tools/build_db.py`)

1. **Research papers do not set a level.** Only official lists and reviews. The app shows a "Find studies" link (Europe PMC) on the detail screen.
2. **Environment-only endocrine findings** (e.g. nonoxynols) are a note, not orange.
3. **IARC matches skipped when the route does not apply:** ethanol and acetaldehyde in drinks, ginkgo extract (eaten), attapulgite (fibre length unknown), talc and E153 in food (evidence is about powder/inhalation). TiO2, carbon black, quartz and talc in cosmetics get a short "breathing in powder" note.
4. **Vitamin D3** is on ED list I only as a rat poison → skipped.
5. **EFSA "may exceed the daily intake"** (Open Food Facts data) is a dated note only. Skipped for E200/E202: EFSA raised the sorbate ADI to 11 mg/kg in 2019.
6. **"Please consider…" notes** in CosIng (e.g. tallow from high-risk animal material) are notes, not levels.
7. **Not on the EU additive list ≠ banned.** Only 53 hand-checked E-numbers (old colours, bromates, flour bleaches, antibiotics, BVO…) are "Banned in EU". Others (enzymes, dextrin, gelatine…) are simply not EU additives.
8. **Nano-only bans** (styrene/acrylates copolymer, gold, platinum, Regulation (EU) 2024/858) apply only when the label says "(nano)".
9. **v1 rules kept as curated rules** with their sources: E171, trans fat, Southampton colours, nitrite, MI, formaldehyde releasers. Banned parabens, Lilial, zinc pyrithione and triclosan now come from CosIng/ED data directly.

## Limits

- CosIng texts (annex entries, conditions) are English only. Level names, reasons and functions are EN/DE/BG.
- The app cannot know if a product is leave-on or rinse-off, or the amount. "Restricted" means "allowed with limits", not "too much".
- Food: names are matched as whole words; a few allergen synonyms are broad (e.g. "butter" → milk).
- Update: re-download with `tools/FETCH.md`, then run the build and the test.
