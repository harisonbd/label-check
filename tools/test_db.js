// Label Check v2 – database tests. Run from the repo root:  node tools/test_db.js
const fs = require('fs');
const path = require('path');
const LCDB = require(path.join(__dirname, '..', 'db.js'));

const base = path.join(__dirname, '..', 'data') + path.sep;
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  FAIL: ' + msg); } };

(async () => {
  const info = await LCDB.load(base, async f => JSON.parse(fs.readFileSync(f, 'utf8')));
  console.log('Loaded', info);

  const cos = (label, lang) => {
    const rows = LCDB.checkCosmetic(label, lang);
    for (const r of rows) {
      console.log(`  #${r.pos} ${r.level} ${r.found ? r.name : '(not found) ' + r.text}${r.fragrance ? ' [fragrance]' : ''}${r.allergen ? ' [allergen ' + r.allergenRef + ']' : ''}${r.nano ? ' [nano]' : ''}${r.mayContain ? ' [may contain]' : ''}`
        + (r.reasons && r.reasons[0] ? '\n      ' + r.reasons[0].text : ''));
    }
    const by = n => rows.find(r => r.name === n);
    return { rows, by };
  };
  const food = (label, lang) => {
    const res = LCDB.checkFood(label, lang);
    for (const a of res.additives) console.log(`  #${a.pos} ${a.level} ${a.e} ${a.name} (matched "${a.matched}")` + (a.reasons[0] ? '\n      ' + a.reasons[0].text : ''));
    console.log('  allergens:', res.allergens.map(a => a.id + ' ("' + a.matched + '")').join(', '));
    console.log('  rules:', res.rules.map(r => r.id + ' ("' + r.matched + '")').join(', '));
    const e = code => res.additives.find(a => a.e === code);
    return { res, e, al: id => res.allergens.some(a => a.id === id) };
  };

  console.log('\n1 Shower gel (EN)');
  let t = cos('Ingredients: Aqua (Water), Sodium Laureth Sulfate, Cocamidopropyl Betaine, Sodium Chloride, Parfum (Fragrance), Glycerin, Citric Acid, Sodium Benzoate, Limonene, Linalool, CI 19140, CI 42090, Methylisothiazolinone, Butylphenyl Methylpropional', 'en');
  ok(t.by('AQUA') && t.by('AQUA').level === 'n', 'aqua found, no concerns');
  ok(t.by('PARFUM') && t.by('PARFUM').fragrance, 'parfum = fragrance');
  ok(t.by('LIMONENE') && t.by('LIMONENE').allergen && t.by('LIMONENE').level === 'r', 'limonene = labelled allergen, restricted');
  ok(t.by('METHYLISOTHIAZOLINONE').level === 'c', 'MI = concern');
  ok(t.by('BUTYLPHENYL METHYLPROPIONAL').level === 'b', 'lilial = banned');
  ok(t.rows.every(r => r.found), 'all 14 found');
  ok(t.by('CITRIC ACID').level === 'n', 'citric acid not restricted (silver citrate entry skipped)');

  console.log('\n1b Nano-only bans');
  t = cos('Aqua, Styrene/Acrylates Copolymer, Colloidal Gold', 'en');
  ok(t.by('STYRENE/ACRYLATES COPOLYMER').level !== 'b' && t.by('COLLOIDAL GOLD').level !== 'b', 'normal forms not banned');
  t = cos('Aqua, Styrene/Acrylates Copolymer (nano), Colloidal Gold [nano]', 'en');
  ok(t.by('STYRENE/ACRYLATES COPOLYMER').level === 'b' && t.by('COLLOIDAL GOLD').level === 'b', 'nano forms banned');

  console.log('\n2 Sunscreen (EN, nano, comma inside a name)');
  t = cos('AQUA, HOMOSALATE, ETHYLHEXYL SALICYLATE, BUTYL METHOXYDIBENZOYLMETHANE, OCTOCRYLENE, TITANIUM DIOXIDE (NANO), CYCLOPENTASILOXANE, 2-BROMO-2-NITROPROPANE-1,3-DIOL, TALC, PROPYLPARABEN, BHT, ALCOHOL DENAT., TOCOPHEROL', 'en');
  ok(t.rows.length === 13, '13 ingredients (1,3-diol not split), got ' + t.rows.length);
  ok(t.by('TITANIUM DIOXIDE') && t.by('TITANIUM DIOXIDE').nano && t.by('TITANIUM DIOXIDE').level === 'c', 'TiO2 nano, concern');
  ok(t.by('CYCLOPENTASILOXANE').level === 'u', 'D5 under review');
  ok(t.by('2-BROMO-2-NITROPROPANE-1,3-DIOL').level === 'c', 'bronopol concern');
  ok(t.by('PROPYLPARABEN').level === 'u', 'propylparaben under review');
  ok(t.by('ALCOHOL DENAT.').level === 'n', 'alcohol denat. no IARC beverage flag');

  console.log('\n3 Cream (DE label word, may contain)');
  t = cos('Inhaltsstoffe: Aqua, Paraffinum Liquidum, Cetearyl Alcohol, Glycerin, Petrolatum, Phenoxyethanol, Ethylhexylglycerin, Parfum, Benzyl Alcohol, Citral, Hexyl Cinnamal [+/- CI 77891, CI 77491]', 'de');
  ok(t.by('AQUA'), 'label word removed');
  ok(t.by('PETROLATUM').level === 'r', 'petrolatum restricted (refined only)');
  ok(t.by('CI 77891') && t.by('CI 77891').mayContain, 'CI 77891 may contain');
  ok(t.by('CITRAL').allergen, 'citral allergen');
  ok(t.by('PHENOXYETHANOL').reasons[0].text.includes('Anhang V'), 'German reason text');

  console.log('\n4 Shampoo (BG label word, alias, unknown)');
  t = cos('Състав: Aqua, Sodium Lauryl Sulfate, Prunus Amygdalus Dulcis (Sweet Almond) Oil, Zinc Pyrithione, Lilial, Unknownium Extract', 'bg');
  ok(t.by('AQUA'), 'BG label word removed');
  ok(t.rows.filter(r => r.level === 'b').length === 2, 'zinc pyrithione + lilial banned');
  ok(t.by('PRUNUS AMYGDALUS DULCIS OIL'), 'sweet almond oil found');
  ok(t.rows.some(r => !r.found && /unknownium/i.test(r.text)), 'unknown kept as not found');
  ok(/Приложение/.test(t.by('ZINC PYRITHIONE').reasons[0].text), 'Bulgarian reason text');

  console.log('\n5 Biscuits (EN)');
  let f = food('Ingredients: Sugar, wheat flour (gluten), palm oil, cocoa butter, whole milk powder, emulsifier (soy lecithin), E471, raising agents (E450, E500), colour: E129, E102, preservative: sodium nitrite, sweetener: aspartame, partially hydrogenated vegetable oil, titanium dioxide', 'en');
  ok(f.e('E129').level === 'c' && f.e('E102').level === 'c', 'southampton colours concern');
  ok(f.e('E250') && f.e('E250').level === 'c', 'sodium nitrite by name');
  ok(f.e('E951') && f.e('E951').level === 'c', 'aspartame concern');
  ok(f.e('E171') && f.e('E171').level === 'b', 'titanium dioxide banned in food');
  ok(f.e('E450') && f.e('E450').reasons.some(r => r.text.includes('EFSA')), 'E450 EFSA note');
  ok(f.res.rules.some(r => r.id === 'trans-fat'), 'trans fat rule');
  ok(f.al('gluten') && f.al('milk') && f.al('soybeans'), 'allergens gluten, milk, soy');
  ok(f.e('E322'), 'lecithin is E322 (variant merged)');

  console.log('\n6 Sausage (DE)');
  f = food('Zutaten: Schweinefleisch, Nitritpökelsalz (Speisesalz, Konservierungsstoff Natriumnitrit), Dextrose, Antioxidationsmittel: Ascorbinsäure, Gewürze, Senfsaat, Sellerie, Säuerungsmittel Citronensäure, Farbstoff E 120, Geschmacksverstärker Mononatriumglutamat, teilweise gehärtetes Pflanzenfett', 'de');
  ok(f.e('E250') && f.e('E250').level === 'c', 'Natriumnitrit');
  ok(f.e('E300') && f.e('E330') && f.e('E120') && f.e('E621'), 'Ascorbinsäure, Citronensäure, E 120, Glutamat');
  ok(f.al('mustard') && f.al('celery'), 'Senf + Sellerie allergens');
  ok(f.res.rules.some(r => r.id === 'trans-fat'), 'teilweise gehärtet rule');

  console.log('\n7 Chocolate wafer (BG)');
  f = food('Съставки: захар, пшенично брашно, растителна мазнина (палмова), сухо мляко, емулгатор: соев лецитин, лимонена киселина, консервант: калиев сорбат, оцветител: тартразин, подсладител: аспартам, частично хидрогенирани мазнини, лешници', 'bg');
  ok(f.e('E102') && f.e('E102').level === 'c', 'тартразин');
  ok(f.e('E951'), 'аспартам');
  ok(f.e('E202') && f.e('E202').level === 'n', 'калиев сорбат, no concerns (EFSA 2019)');
  ok(f.e('E330'), 'лимонена киселина');
  ok(f.res.rules.some(r => r.id === 'trans-fat'), 'частично хидрогенирани');
  ok(f.al('milk') && f.al('nuts'), 'мляко + лешници');

  console.log('\n8 Plant butters are not milk; Bulgarian cow butter is milk');
  f = food('sugar, cocoa butter, shea butter, peanut butter', 'en');
  ok(!f.al('milk') && f.al('peanuts'), 'cocoa/shea butter not milk, peanut butter = peanuts');
  f = food('захар, какаово масло, краве масло', 'bg');
  ok(f.al('milk'), 'краве масло = milk');
  f = food('Zucker, Butter', 'de');
  ok(f.al('milk'), 'Butter = milk');

  console.log('\n9 Search one ingredient');
  const hit = (q, kind, name) => LCDB.search(q, 10).some(h => h.kind === kind && h.name === name);
  ok(hit('phenoxy', 'cosmetic', 'PHENOXYETHANOL'), 'phenoxy -> PHENOXYETHANOL');
  ok(LCDB.search('e 250', 5)[0].id === 'e250', 'e 250 -> E250 first');
  ok(LCDB.search('e 250', 10).length === 1, 'e 250 -> only E250 (no cosmetic name that contains "e250")');
  ok(hit('natriumnitrit', 'food', 'E250') && hit('аспартам', 'food', 'E951'), 'German and Bulgarian names');
  ok(LCDB.search('a', 5).length === 0, 'one letter -> no search');

  console.log('\n10 Supplement (BG, names from a real label)');
  f = food('СЪСТАВКИ: Цинков цитрат, магнезиев л-аспартат дихидрат, вит Б6, л-теанин, титаниев диоксид, хипромелоза, магнезиев стеарат, силиконов диоксид.', 'bg');
  ok(f.e('E171') && f.e('E171').level === 'b', 'титаниев диоксид = E171, banned');
  ok(f.e('E464') && f.e('E551') && f.e('E572'), 'хипромелоза = E464, силиконов диоксид = E551, магнезиев стеарат = E572');
  ok(LCDB.search('хипромелоза', 5)[0].id === 'e464', 'search хипромелоза -> E464');

  console.log('\n13 German compound words, traces, no double finds (v2.9)');
  const tr = (r, id) => (r.res.allergens.find(a => a.id === id) || {}).trace;
  f = food('Hartweizengrieß. Kann Spuren von Soja, Senf und Lupinen enthalten.', 'de');
  ok(f.al('gluten') && tr(f, 'gluten') === false, 'Hartweizengrieß = gluten, in the ingredients');
  ok(f.al('soybeans') && tr(f, 'soybeans') === true && tr(f, 'mustard') === true && tr(f, 'lupin') === true, 'Kann Spuren von Soja, Senf, Lupinen = traces');
  f = food('Vollmilchschokolade 60% (Rohrzucker, Kakaobutter, Vollmilchpulver, Kakaomasse), _Schlagsahne_, Haselnusskerne, Volleipulver, Sojalecithin', 'de');
  ok(f.al('milk') && f.al('nuts') && f.al('eggs') && f.al('soybeans') && f.e('E322'), 'Vollmilchpulver, Schlagsahne, Haselnusskerne, Volleipulver, Sojalecithin');
  f = food('Buchweizenmehl, Kokosmilch, Kakaobutter, Erbsenfasern, Joghurtkulturen, Milchsäure, laktosefreier Hüttenkäse aus Mandelmilch', 'de');
  ok(!f.al('gluten') && !f.al('mustard') && !f.al('eggs'), 'Buchweizen, Erbsenfasern, laktosefreier: no gluten / mustard / eggs');
  f = food('Buchweizenmehl, Kokosmilch, Kakaobutter, Erbsenfasern, Joghurtkulturen, Milchsäure', 'de');
  ok(!f.al('milk'), 'Kokosmilch, Kakaobutter, Joghurtkulturen, Milchsäure: not milk');
  f = food('sugar, milk powder, wheat flour. May contain nuts and milk.', 'en');
  ok(tr(f, 'milk') === false && tr(f, 'nuts') === true && tr(f, 'gluten') === false, 'EN: milk in the ingredients wins over "may contain milk"; nuts = traces');
  f = food('Съставки: захар, брашно. Може да съдържа следи от фъстъци и сусам.', 'bg');
  ok(tr(f, 'peanuts') === true && tr(f, 'sesame-seeds') === true, 'BG: може да съдържа следи от фъстъци и сусам = traces');
  f = food('raising agents (sodium hydrogen carbonate, ammonium carbonates), Mono- und Diglyceride von Speisefettsäuren', 'en');
  ok(f.e('E500') && f.e('E503') && f.e('E471') && !f.e('E502') && !f.e('E949') && !f.e('E570'), 'no E502 / E949 / E570 inside longer names');
  ok(LCDB.labelSegments('Zucker, Mehl. Kann Spuren von Nüssen enthalten.').traceFrom === 3, 'labelSegments: traces start at piece 3');

  console.log('\n11 Label languages HU / CS / SK / SL (v2.8)');
  f = food('Összetevők: búzaliszt, cukor, pálmaolaj, tejpor, emulgeálószer: szójalecitin, citromsav, tartósítószer: nátrium-nitrit, mogyoró', 'en');
  ok(f.e('E250') && f.e('E330') && f.e('E322') && f.al('milk') && f.al('gluten') && f.al('soybeans') && f.al('nuts'), 'HU: E250 E330 E322, milk gluten soy nuts');
  f = food('Složení: pšeničná mouka, cukr, sušené mléko, emulgátor: sójový lecitin, kyselina citronová, konzervant: dusitan sodný, lískové ořechy', 'en');
  ok(f.e('E250') && f.e('E330') && f.e('E322') && f.al('milk') && f.al('gluten') && f.al('soybeans') && f.al('nuts'), 'CS: E250 E330 E322, milk gluten soy nuts');
  f = food('Zloženie: pšeničná múka, sušené mlieko, kyselina citrónová, dusitan sodný, lieskové orechy, čiastočne stužený tuk', 'en');
  ok(f.e('E250') && f.e('E330') && f.al('milk') && f.al('nuts') && f.res.rules.some(r => r.id === 'trans-fat'), 'SK: E250 E330, milk nuts, trans fat');
  f = food('Sestavine: pšenična moka, mleko v prahu, citronska kislina, natrijev nitrit, lešniki', 'en');
  ok(f.e('E250') && f.e('E330') && f.al('milk') && f.al('gluten'), 'SL: E250 E330, milk gluten');
  f = food('Zutaten: Schweinefleisch, Nitritpökelsalz (Speisesalz, Natriumnitrit), Dextrose, Senfsaat, Sellerie', 'de');
  ok(f.e('E250') && f.al('mustard') && f.al('celery') && !f.al('milk') && !f.al('gluten'), 'DE label: no new false finds from the new languages');

  console.log('\n12 Fragrance that the EU list does not mark (v2.8)');
  const frag = (n, lang) => { const r = LCDB.checkCosmetic('Aqua, ' + n + ', Glycerin', lang)[1]; return !!(r.fragrance || r.allergen); };
  ok(['Rosmarinus Officinalis Leaf Oil', 'Melaleuca Alternifolia Leaf Oil', 'Citrus Bergamia Peel Oil', 'Natural fragrance', 'Essential oil'].every(n => frag(n, 'en')), 'essential oils + EN fragrance words');
  ok(['Duftstoffe', 'Ätherisches Öl', 'Lavendelöl'].every(n => frag(n, 'de')), 'DE: Duftstoffe, Ätherisches Öl, Lavendelöl');
  ok(['парфюм', 'аромат', 'етерично масло', 'лавандулово масло'].every(n => frag(n, 'bg')), 'BG: парфюм, аромат, етерично масло');
  ok(!['Helianthus Annuus Seed Oil', 'Olea Europaea Fruit Oil', 'Cocos Nucifera Oil', 'Parfümfrei', 'Olivenöl', 'лимонена киселина'].some(n => frag(n, 'en')), 'fatty oils, "parfümfrei", citric acid: not fragrance');

  console.log('\n14 Fix suggestions for misread cosmetic names (v2.11)');
  const sug = s => { const r = LCDB.suggestCosmetic(s); return r ? r.inci : null; };
  ok(sug('GLYCERN') === 'GLYCERIN' && sug('Phenoxyetanol') === 'PHENOXYETHANOL' && sug('SODIUM LAURETH SULFAT') === 'SODIUM LAURETH SULFATE', 'one or two letters off: GLYCERIN, PHENOXYETHANOL, SODIUM LAURETH SULFATE');
  ok(sug('CEIL ALCOHOL') === 'CETYL ALCOHOL' && sug('CAPRYLHYDROMMLACID') === 'CAPRYLHYDROXAMIC ACID', 'Balea photo: CEIL ALCOHOL, CAPRYLHYDROMMLACID');
  ok(!sug('Natriumchlorid') && !sug('Natriumsulfat') && !sug('Kaliumsorbat') && !sug('Natriumhydroxid'), 'v2.18.1: German salt names get no wrong English guess (was Barium Chloride, Barium Sulfate, Calcium Sorbate)');
  ok(['Natriumchlorid', 'Natriumhydroxid', 'Salzsäure', 'Zitronensäure', 'Kaliumsorbat', 'Gereinigtes Wasser'].every(n => LCDB.checkCosmetic(n, 'de')[0].found), 'v2.19: common German names are known (Natriumchlorid, Salzsäure, Kaliumsorbat ...)');
  ok(sug('150- mopyL MYRISTATE') === 'ISOPROPYL MYRISTATE', 'digits read for letters: 150- mopyL = ISOPROPYL');
  ok(LCDB.suggestCosmetic('Tocopheryl Acetat (Vitamin E)').from === 'Tocopheryl Acetat', 'only the name before the bracket is replaced');
  ok(['Glycerin', 'BANANA', 'Wasser', 'Kann Spuren enthalten', 'Hergestellt in Deutschland', 'CI 77481', 'захар', 'Aqua'].every(s => !sug(s)), 'no suggestion: known names, short or other words, unclear numbers, Cyrillic');

  console.log('\n15 Teach the app: a food additive name leads to the cosmetic name (v2.12)');
  const f2c = e => LCDB.foodToCosmetic(e).join('|');
  ok(f2c('e901') === 'BEESWAX' && f2c('E330') === 'CITRIC ACID' && f2c('e422') === 'GLYCERIN', 'E901 -> BEESWAX, E330 -> CITRIC ACID, E422 -> GLYCERIN');
  ok(LCDB.search('Bienenwachs', 5).some(h => h.id === 'e901') && LCDB.search('пчелен восък', 5).some(h => h.id === 'e901'), '"Bienenwachs" and "пчелен восък" find E901 (then BEESWAX)');
  ok(f2c('e999') === '' && f2c('') === '', 'unknown E-number: nothing');

  console.log('\n16 Plain food names in many languages (v2.21, Open Food Facts names file)');
  ok(info.foodNames > 40000, 'the names file is loaded (' + info.foodNames + ' names)');
  ok(['Weizenmehl (45 %)', 'Zucker', 'Sonnenblumenöl', 'Магермилчпулвер'.length ? 'Magermilchpulver' : '', 'Манитол', 'Лимонена киселина', 'Мента'].every(s => LCDB.knownFood(s)), 'German and Bulgarian food names are known');
  ok(['Pantuene', 'Zzyzx', 'ab', ''].every(s => !LCDB.knownFood(s)), 'misreads, nonsense and tiny pieces are not known');


  // v2.25: known names inside running text
  {
    const fn = LCDB.findNames('Denkmit WC-Duftstein Gefahr. SODIUM C14-16 OLEFIN SULFONATE, SODIUM C10-13 ALKYL BENZENESULFONATE. Enthält MENTHA ARVENSIS LEAF OIL. allergene: Menthol.');
    ok(fn.length === 4 && fn.includes('SODIUM C14-16 OLEFIN SULFONATE') && fn.includes('MENTHA ARVENSIS LEAF OIL') && fn.includes('MENTHOL'), 'v2.25 findNames: 4 known names found inside a sentence block (' + fn + ')');
    ok(LCDB.findNames('Nach Gebrauch Hände gründlich waschen. Darf nicht in die Hände von Kindern gelangen.').length === 0, 'v2.25 findNames: a sentence without names gives nothing');
  }
  console.log('\n17 v2.35: sulphites, cheese, short food words, suggestions while typing');
  {
    const al = (t, lang) => LCDB.checkFood(t, lang || 'bg').allergens.map(a => a.id + (a.trace ? '(trace)' : '')).join(',');
    ok(['E220', 'E221', 'E222', 'E223', 'E224', 'E226', 'E227', 'E228'].every(e => al(e) === 'sulphur-dioxide-and-sulphites'), 'E220-E228 count as the allergen "sulphur dioxide and sulphites" (Reg. 1333/2008 group E 220-228)');
    ok(al('агент за обработка на брашна (натриев МЕТАБИСУЛФИТ)') === 'sulphur-dioxide-and-sulphites' && al('Zucker. Kann Spuren von E220 enthalten', 'de') === 'sulphur-dioxide-and-sulphites(trace)', 'by name too; in the traces line it is a trace');
    ok(al('карамел E150d') === '' && al('E150b') === '', 'sulphite caramels E150b/E150d are not the sulphites allergen');
    ok(al('СИРЕНЕ на прах 0,1%') === 'milk' && al('кашкавал') === 'milk' && al('сиренец') === '', 'Bulgarian cheese words are milk (crackers label)');
    ok(['сол', 'мед', 'мая', 'лук', 'Öl', 'oil', 'soľ', 'apă'].every(w => LCDB.knownFood(w)), 'short common food words are known (сол, мед, Öl, oil, soľ, apă)');
    const sg = (q, k) => LCDB.suggestNames(q, k || 'food', 5, 'bg');
    ok(sg('пше')[0].name === 'Пшеница' && sg('пше').every(x => /^пш/i.test(x.name)), 'typing "пше" suggests Пшеница first, all start with the letters');
    ok(sg('e22').map(x => x.e).join() === 'E220,E221,E222,E223,E224', 'typing "e22" suggests E220-E224 with their names');
    ok(sg('метаб').every(x => x.e) && sg('сол')[0].name === 'Сол', 'additive names keep their E-number; the exact name comes first ("Сол")');
    ok(sg('glyc', 'cosmetic').some(x => x.name === 'GLYCERIN') && sg('g').length === 0, 'cosmetics: CosIng names; one letter gives nothing');
    const ro = LCDB.checkFood('Ingrediente: făină de grâu, zahăr, lapte praf, acid citric, metabisulfit de sodiu. Poate conține urme de ouă și soia.', 'en');
    ok(ro.additives.map(a => a.e).join() === 'E330,E223' && ro.allergens.map(a => a.id + (a.trace ? '(trace)' : '')).sort().join() === 'eggs(trace),gluten,milk,soybeans(trace),sulphur-dioxide-and-sulphites',
      'Romanian label: E330, E223; wheat, milk, sulphites; eggs and soy as traces (' + ro.allergens.map(a => a.id).join() + ')');
  }

  console.log('\n18 v2.47: fixes from the 25 photo reads');
  {
    const adds = t => LCDB.checkFood(t, 'bg').additives.map(a => a.e).join();
    ok(adds('овкусители (Е621, Е627, Е631)') === 'E621,E627,E631' && adds('е-621') === 'E621', 'Cyrillic "Е621" / "е-621" is E621 (' + adds('овкусители (Е621, Е627, Е631)') + ')');
    ok(LCDB.knownFood('Ечемик') !== undefined && adds('Ечемик, вода') === '', 'a Cyrillic word that starts with Е is not changed');
    const mk = LCDB.checkFood('Zutaten: Zucker, Magermilchpulver, Kakaobutter, Vollmilchpulver. Kann Spuren von Erdnüssen enthalten.', 'de').allergens.find(a => a.id === 'milk');
    ok(mk && !mk.trace && mk.posAll.length === 2 && mk.posAll.includes(2) && mk.posAll.includes(4), 'milk keeps every place: Magermilchpulver (2) and Vollmilchpulver (4) (' + (mk && mk.posAll) + ')');
    const pe = LCDB.checkFood('Zutaten: Haferflocken, Kakaomasse. Kann Gerste, Milch und Erdnüsse enthalten.', 'de').allergens;
    ok(pe.filter(a => a.trace).map(a => a.id).sort().join() === 'milk,peanuts' && pe.find(a => a.id === 'gluten' && !a.trace), '"Kann … enthalten" (no word "Spuren") is a traces line; oats stay gluten (' + pe.map(a => a.id + (a.trace ? '(t)' : '')) + ')');
    const sp = t => LCDB.splitIngredients(t);
    ok(sp('AQUA, GLYCERIN, CAPRYLHYDROXAMIC ACID. Fără parfum, parabeni și coloranți. Ohne Parfum.').join('|') === 'AQUA|GLYCERIN|CAPRYLHYDROXAMIC ACID', 'free-from claims ("Fără parfum …", "Ohne Parfum") are not ingredients (' + sp('AQUA, GLYCERIN, CAPRYLHYDROXAMIC ACID. Fără parfum, parabeni și coloranți. Ohne Parfum.').join('|') + ')');
    ok(sp('AQUA, GLYCERIN. Parfümfrei.').join('|') === 'AQUA|GLYCERIN' && sp('Wasser, Sonnenblumenöl, glutenfrei').join('|') === 'Wasser|Sonnenblumenöl', 'one-word claims ("Parfümfrei", "glutenfrei") are not ingredients');
    ok(sp('N,N-Bis(2-hydroxyethyl)cocosfettsäureamid, Citronensäure').length === 2 && sp("1,1'-Methylenbis[3-(3-hydroxymethyl-2,5-dioxoimidazolidin-4-yl)harnstoff], Wasser").length === 2, '"N,N-…" and "1,1\'-…" are not split at their first comma');
    ok(sp('Dodecylpoly(oxyethylen)-2-hydrogensulfat, Natriumsalz; Wasser')[0].includes('Natriumsalz'), '"…, Natriumsalz" stays with its name');
    const cos = t => LCDB.checkCosmetic(t, 'de').map(r => r.found ? r.name : '?' + r.text);
    const de = cos('Ketoconazol 20 mg/g; Dodecylpoly(oxyethylen)-2-hydrogensulfat, Natriumsalz; Dinatriumdodecylpoly(oxyethylen)-3-hydrogensulfosuccinat; Macrogolglycerolcocoate (Ph.Eur.) [7 EO-Einheiten]; 1,1\'-Methylenbis[3-(3-hydroxymethyl-2,5-dioxoimidazolidin-4-yl)harnstoff]; N,N-Bis(2-hydroxyethyl)cocosfettsäureamid; Ponceau 4R (E124); Salzsäure 10%; Citronensäure; gereinigtes Wasser');
    ['SODIUM LAURETH SULFATE', 'DISODIUM LAURETH SULFOSUCCINATE', 'PEG-7 GLYCERYL COCOATE', 'IMIDAZOLIDINYL UREA', 'COCAMIDE DEA', 'CI 16255', 'CITRIC ACID']
      .forEach(n => ok(de.includes(n), 'German medicine (Ph.Eur.) name -> ' + n + ' (' + de.join(' | ') + ')'));
    ok(!de.includes('CI 16150') && !de.includes('CI 14700'), 'Ponceau 4R (E124) is not Ponceau SX / 2R');
  }

  console.log('\n19 v2.48: supplement doses vs. EU upper limits (EFSA, adults)');
  {
    const dz = (t, lang) => LCDB.checkDoses(t, lang || 'en').map(x => x.id + ':' + x.amount + x.unit + (x.over ? '!' : '')).sort().join(' ');
    ok(dz('Pro Tagesdosis (1 Kapsel): Magnesium 375 mg (100 %*), Vitamin D3 (Cholecalciferol) 25 µg (500 %*). Zutaten: Magnesiumcitrat, Gelatine') === 'magnesium:375mg! vitD:25µg', 'Magnesium 375 mg is over 250 mg; vitamin D3 25 µg is not; "Magnesiumcitrat" (no number) is ignored (' + dz('Pro Tagesdosis (1 Kapsel): Magnesium 375 mg (100 %*), Vitamin D3 (Cholecalciferol) 25 µg (500 %*). Zutaten: Magnesiumcitrat, Gelatine') + ')');
    ok(dz('4 TABLETS (2000 MG): 1000 MG MAGNESIUM BISGLYCINATE (PROVIDING 14% ELEMENTAL MAGNESIUM, 140 MG), 1000 MG MAGNESIUM LACTATE (PROVIDING 10% ELEMENTAL MAGNESIUM, 100 MG)') === 'magnesium:140mg', 'salt weights (1000 mg bisglycinate) are not magnesium; the elemental amount counts (Magnemix)');
    ok(dz('Magnesiumcitrat 1000 mg (entspricht 150 mg Magnesium)') === 'magnesium:150mg', '"150 mg Magnesium" (amount before the name) counts, the citrate weight does not');
    ok(dz('Vitamin B6 50 mg, Vitamin B12 500 µg, Folsäure 400 µg, Niacin 160 mg NE') === 'folate:400µg niacin:160mg vitB6:50mg!', 'B6 50 mg is over 12 mg; B12 has no limit; niacin compares with 900 mg (nicotinamide)');
    ok(dz('Nicotinic acid 50 mg, Vitamin C 500 mg') === 'niacin:50mg!', 'niacin as nicotinic acid: limit 10 mg');
    ok(dz('Vitamin D3 4000 I.E. täglich, Zink 25 mg, Selen 200 µg') === 'selenium:200µg vitD:100µg zinc:25mg', '4000 I.E. = 100 µg vitamin D (at the limit, not over); zinc 25 mg not over');
    ok(dz('Vitamin A (als Beta-Carotin) 1600 µg, Vitamin E 400 IE') === 'vitE:268mg', 'vitamin A as beta-carotene has no limit; vitamin E 400 IU = 268 mg');
    ok(dz('Протеин. На 100 г: магнезий 300 mg, витамин B6 1,4 mg') === '', 'a "per 100 g" table is not compared');
    ok(dz('Хранителна добавка. Една таблетка съдържа: Витамин C 1000 mg, Цинк 15 mg, Мед 2 mg, Желязо 14 mg.', 'bg') === 'copper:2mg iron:14mg zinc:15mg', 'Bulgarian names: цинк, мед, желязо');
    ok(dz('Vitamina D 25 µg') === 'vitD:25µg', '"Vitamina D" (Italian) is vitamin D, not vitamin A');
    ok(dz('Zutaten: Zucker, Magnesium, Zink') === '', 'no number, no dose');
    ok(LCDB.checkDoses('Magnesium 400 mg, Vitamin B6 1,4 mg', 'de').find(x => x.id === 'magnesium').pct === 160, 'percent of the limit (400 / 250 = 160 %)');
  }

  console.log('\n20 v2.50: medicine fillers with a known effect (EMA list, revision 5)');
  {
    const ex = (t, r, lang) => LCDB.checkExcipients(t, r, lang || 'en').map(x => x.id + (x.al.length ? '[' + x.al.join('+') + ']' : '')).join(' ');
    ok(LCDB.emaSource().includes('revision 5'), 'the EMA list is loaded (revision 5)');
    ok(LCDB.isMedicine('Wirkstoff: Ketoconazol 20 mg/g. Sonstige Bestandteile: Wasser') && LCDB.isMedicine('Kalium phosphoricum D6 250 mg; помощни вещества: лактоза монохидрат')
      && LCDB.isMedicine('Each film-coated tablet contains 400 mg ibuprofen. Excipients: lactose') && LCDB.isMedicine('Ketoconazol 20 mg/g; Macrogolglycerolcocoate (Ph.Eur.)'), 'medicine labels are seen (Wirkstoff, помощни вещества, excipients, 20 mg/g, Ph.Eur.)');
    ok(!LCDB.isMedicine('Zutaten: Zucker, Weizenmehl, Milchpulver') && !LCDB.isMedicine('Ingredients: Aqua, Glycerin, Parfum') && !LCDB.isMedicine('Nahrungsergänzungsmittel. Magnesium 400 mg'), 'food, cosmetics and supplements are no medicine');
    ok(ex('Sonstige Bestandteile: Arachidis oleum raffinatum, Cetylstearylalkohol (Ph.Eur.), Wollwachs, Propylenglycol', 't') === 'peanutOil[peanuts+soybeans] cetostearyl lanolin propyleneGlycol', 'a cream: peanut oil (Latin name, your allergens peanuts + soy), cetostearyl alcohol, wool fat, propylene glycol (' + ex('Arachidis oleum raffinatum, Cetylstearylalkohol (Ph.Eur.), Wollwachs, Propylenglycol', 't') + ')');
    ok(ex('Excipients: lactose monohydrate, sucrose, wheat starch, E 110, sodium metabisulfite', 'o') === 'lactose[milk] sucrose wheatStarch[gluten] azo sulphites[sulphur-dioxide-and-sulphites]', 'tablets (by mouth): lactose, sucrose, wheat starch, azo dye E 110, sulphites');
    ok(ex('Ponceau 4R (E124), Natriummetabisulfit', 't') === '' && ex('Kaliumsorbat, Methylparaben', 'o') === 'parabens', 'the route counts: azo dyes and sulphites only by mouth, sorbates only on the skin; parabens by mouth and on the skin');
    ok(ex('Kaliumsorbat; Methylparaben, Propyl-4-hydroxybenzoat', 't') === 'sorbic parabens', 'compound names: Kaliumsorbat, Methylparaben, Propyl-4-hydroxybenzoat');
    ok(ex('Wirkstoff: X. Paraben-free. Ohne Parabene. Free from lactose. Parfum', 't') === 'fragrance', 'claims are no fillers ("Paraben-free", "Ohne Parabene", "Free from lactose")');
    ok(ex('Benzyl benzoate, Cetostearyl alcohol', 't') === 'cetostearyl' && ex('Ethanol 96 %', 'o') === '', 'benzyl benzoate is no benzoate; ethanol by mouth has no plain warning (amount-only)');
    const de = LCDB.checkExcipients('Sonstige Bestandteile: Lactose-Monohydrat', 'o', 'de')[0], bg = LCDB.checkExcipients('помощни вещества: лактоза монохидрат', 'o', 'bg')[0];
    ok(de && de.name === 'Lactose' && de.warn.startsWith('Bitte nehmen Sie dieses Arzneimittel erst nach Rücksprache') && bg && bg.name === 'Лактоза' && bg.warn.startsWith('Ако Вашият лекар Ви е казал'), 'the EU warning in German and Bulgarian');
    ok(LCDB.splitIngredients('Wirkstoff: Dexpanthenol 50 mg/g. Sonstige Bestandteile: Arachidis oleum raffinatum, Wollwachs').join('|') === 'Dexpanthenol 50 mg/g|Arachidis oleum raffinatum|Wollwachs', '"Wirkstoff:" and "Sonstige Bestandteile:" are headings, not part of a name');
    const cz = LCDB.checkCosmetic('Dexpanthenol 50 mg/g; Arachidis oleum raffinatum; Wollwachs', 'de').map(r => r.found ? r.name : '?');
    ok(cz.join('|') === 'PANTHENOL|ARACHIS HYPOGAEA OIL|LANOLIN', 'medicine names: Dexpanthenol 50 mg/g = PANTHENOL, Arachidis oleum = ARACHIS HYPOGAEA OIL, Wollwachs = LANOLIN (' + cz + ')');
  }

  console.log('\n21 v2.51: supplement forms (EU list), "[ ]" sub-lists, E160d');
  {
    const fm = t => LCDB.checkSupplementForms(t).map(x => x.form).join('|');
    ok(fm('Zutaten: Magnesiumcitrat, Magnesiumoxid, Magnesiumstearat, Zinkgluconat, Eisen(II)-fumarat, Kupfer(II)-oxid, Natriumselenit, Chrom(III)-chlorid, trimagnesium dicitrate, magnesium glycinate, zinc picolinate') === '',
      'forms on the EU list (and the filler magnesium stearate) give nothing (' + fm('Magnesiumcitrat, Magnesiumoxid, Magnesiumstearat') + ')');
    ok(fm('MAGNESIUM BISGLYCINATE (PROVIDING 14% ELEMENTAL MAGNESIUM, 140 MG), MAGNESIUM LACTATE') === '', 'the Magnemix forms (bisglycinate, lactate) are on the list');
    ok(fm('Magnesium orotate, zinc orotate, chromium polynicotinate, boron citrate, lithium orotate, Magnesiumaspartat, benfotiamine, calcium folinate') === 'Magnesium orotate|zinc orotate|chromium polynicotinate|boron citrate|lithium orotate|Magnesiumaspartat|benfotiamine|calcium folinate',
      'forms not on the EU list are named (' + fm('Magnesium orotate, zinc orotate, chromium polynicotinate, boron citrate, lithium orotate, Magnesiumaspartat, benfotiamine, calcium folinate') + ')');
    ok(fm('магнезиев оксид, магнезиев оротат, цинков пиколинат, железен бисглицинат') === 'магнезиев оротат', 'Bulgarian: only "магнезиев оротат"');
    const sp = t => LCDB.splitIngredients(t).join('|');
    ok(sp('olive oil, flavouring blend 6% [sugar, sea salt, spices (paprika, cayenne), acidity regulator: citric acid]. Packed in a protective atmosphere.') === 'olive oil|flavouring blend 6%|sugar|sea salt|spices (paprika, cayenne)|acidity regulator: citric acid|Packed in a protective atmosphere.',
      '"[ … ]" with a list inside: the blend and each name are pieces (' + sp('olive oil, flavouring blend 6% [sugar, sea salt, spices (paprika, cayenne), acidity regulator: citric acid]. Packed.') + ')');
    ok(sp('Aqua [Water], Parfum [Fragrance], Titanium Dioxide [nano]') === 'Aqua [Water]|Parfum [Fragrance]|Titanium Dioxide [nano]' && sp("1,1'-Methylenbis[3-(3-hydroxymethyl-2,5-dioxoimidazolidin-4-yl)harnstoff], Wasser").split('|').length === 2,
      '"Aqua [Water]" and a chemical name with "[…]" stay one piece');
    ok(LCDB.checkFood('tomato powder', 'en').additives.length === 0 && LCDB.checkFood('lycopene', 'en').additives.map(a => a.e).join() === 'E160D', '"tomato powder" is no E160d; "lycopene" still is');
  }

  console.log('\n22 v2.63: Italian label (Lindor, 29 Nov)');
  {
    const sp = t => LCDB.splitIngredients(t).join('|');
    ok(sp('Ingredienti: zucchero, burro di cacao') === 'zucchero|burro di cacao', '"Ingredienti:" is a heading, not part of the first name (' + sp('Ingredienti: zucchero, burro di cacao') + ')');
    const it = LCDB.labelSegments('zucchero, burro di cacao, aromi naturali. Può contenere nocciole ed altra frutta a guscio.');
    const it2 = LCDB.labelSegments('zucchero, emulsionante (lecitina di soiaaromi naturali Puc contenere nocciole ed altra frutta a guscio.');
    ok(it.traceFrom === 4 && it2.traceFrom === 3, '"Può contenere" (also read as "Puc contenere") starts the traces: they are not a name (' + it.traceFrom + ', ' + it2.traceFrom + ')');
  }

  console.log('\n23 v2.66: names the app did not know (Almdudler, 30 Nov)');
  {
    const k = s => LCDB.knownFood(s);
    ok(['Alpenkräuterextrakte', 'Kräuter* aus biologischer Landwirtschaft', 'getrocknete Feigen', 'Tomatenpulver', 'Vitamin B6', 'Pantothensäure', 'eau', 'sel', 'zout'].every(k),
      'joined words, label words around a name, frequent names and short French words are known');
    ok(['Guaranaextrakt', 'Xyzabcdefgextrakt', 'zonnebloemolie', 'magere melkpoeder', 'Johanniskrautextrakt', 'Pantuene'].every(s => !k(s)),
      'a bare "…extrakt" ending, foreign oils and milk names, and misreads stay unknown');
    ok(LCDB.splitIngredients('Wasser, Sonnenblumenöl&quot;, Salz').length === 3, '"&quot;" in an Open Food Facts text is no extra name (' + LCDB.splitIngredients('Wasser, Sonnenblumenöl&quot;, Salz').join('|') + ')');
  }

  console.log('\n24 v2.67: allergen names the data missed, plant words, colours (30 Nov)');
  {
    const al = t => LCDB.checkFood(t, 'de').allergens.filter(a => !a.trace).map(a => a.id).sort().join(',');
    const cases = [['Mozzarella', 'milk'], ['schnittfester Mozzarella', 'milk'], ['Schlagobers', 'milk'], ['Jogurt mild', 'milk'], ['magere melkpoeder', 'milk'],
      ['skummjölkspulver', 'milk'], ['smør', 'milk'], ['lait écrémé en poudre', 'milk'], ['tarwebloem', 'gluten'], ['hvetemel', 'gluten'], ['oatmeal', 'gluten'],
      ['mąka pszenna', 'gluten'], ["blanc d'œuf en poudre", 'eggs'], ['uova intere', 'eggs'], ["pâte d'arachides", 'peanuts'], ['pindakaas', 'peanuts'],
      ['Pistachios', 'nuts'], ['hazelnoten', 'nuts'], ['nocciole', 'nuts'], ['Lachsforelle', 'fish'], ['Heringshappen', 'fish'], ['saumon fumé', 'fish'],
      ['mosterd', 'mustard'], ['céleri', 'celery'], ['tahini', 'sesame-seeds'], ['crevettes', 'crustaceans'], ['cozze', 'molluscs']];
    const bad = cases.filter(([t, id]) => al(t) !== id);
    ok(!bad.length, 'cheese, cream, fish and nut names and FR/IT/NL/PL/Nordic words give the allergen (' + (bad.map(([t]) => t + '=' + al(t)).join('; ') || 'all ' + cases.length) + ')');
    const none = ['lait de coco', 'latte di cocco', 'noix de coco râpée', 'noix de muscade', 'beurre de cacao', 'burro di cacao', 'masło kakaowe', 'coconut milk',
      'Kokosmilch', 'Lachsschinken', 'Oberseite', 'Kala namak', 'Meersalz aus Sardinien', 'Arachidonsäure', 'Buchweizen', 'blé noir',
      'Kümmelkörner', 'Flachsmehl', 'Bokhvetemel', 'Arachidyl Alcohol', 'Ammoniumsulfit-Zuckerkulör', 'leche de coco en polvo'];
    const wrong = none.filter(t => al(t));
    ok(!wrong.length, 'plant "milk" and "butter", coconut, nutmeg, Lachsschinken, buckwheat give no allergen (' + (wrong.map(t => t + '=' + al(t)).join('; ') || 'none') + ')');
    ok(al('chocolate (sugar, cocoa butter, soy, milk powder)') === 'milk,soybeans' && al('beurre de cacahuètes') === 'peanuts' && al('latte di avena') === 'gluten',
      '"soy, milk powder" stays milk; peanut butter is peanuts (no milk); oat drink is gluten');
    const e = t => LCDB.checkFood(t, 'de').additives.map(a => a.e).join(',');
    ok(e('Farbstoff: Paprikaextrakt') === 'E160C' && e('Natriumcitrat') === 'E331' && e('Kaliumlactat') === 'E326' && e('Calciumphosphat') === 'E341',
      'Paprikaextrakt, Natriumcitrat, Kaliumlactat, Calciumphosphat are found');
    ok(e('färbendes Lebensmittel: Paprikaextrakt') === '' && e('färbendes Lebensmittel: Paprikaextrakt (E160c)') === 'E160C',
      '"färbendes Lebensmittel: Paprikaextrakt" is a colouring food (no E160c), unless the E number is written');
  }

  console.log('\n25 v2.68: supplement names, bare dairy words (Magne Amino Armour, Baileys, 30 Nov)');
  {
    const k = s => LCDB.knownFood(s);
    ok(['Цинков цитрат', 'магнезиев л-аспартат дихидрат', 'вит Б6', 'Vit. B12', 'витамин D3', 'л-теанин', 'L-Theanin', 'Zinkgluconat', 'Eisen(II)-fumarat', 'Magnesium orotate'].every(k),
      'mineral forms (also with "дихидрат"), vitamins by letter and L-theanine are known names');
    ok(!k('Magnesium Xyzat') && !k('вит Ж9') && LCDB.checkSupplementForms('Magnesium orotate').length === 1 && LCDB.checkSupplementForms('Цинков цитрат').length === 0,
      'a made-up form stays unknown; a form not on the EU list is known but still named by the forms check');
    const al = t => LCDB.checkFood(t, 'de').allergens.map(a => a.id).join(',');
    ok(['Sahne', 'Rahm', 'Molke', 'Topfen', 'Likör (Sahne, Schokolade)', 'млечни протеини', 'суроватка'].every(t => al(t) === 'milk') && al('кокосово мляко') === '',
      'bare "Sahne", "Rahm", "Molke", "Topfen" and Bulgarian "млечни протеини" are milk; "кокосово мляко" is not (' + ['Sahne', 'Rahm', 'Molke', 'Topfen', 'млечни протеини', 'кокосово мляко'].map(t => t + '=' + al(t)).join(' ') + ')');
    ok(LCDB.checkFood('регулатор на киселинността: натриев цитрат', 'bg').additives.map(a => a.e).join() === 'E331', '"натриев цитрат" = E331');
  }

  console.log('\n26 v2.69: French and other additive names, "Ce produit", full stops (Tuc, Baileys, 30 Nov)');
  {
    const e = t => LCDB.checkFood(t, 'de').additives.map(a => a.e).join(',');
    ok(e('acide citrique') === 'E330' && e('lactate de calcium') === 'E327' && e('lecitina di soia') === 'E322' && e('goma xantana') === 'E415' && e('citroenzuur') === 'E330'
      && e('Kohlensäure') === 'E290' && e('Sojalecithin') === 'E322' && e('Johannisbrotkernmehl') === 'E410',
      'FR / IT / ES / NL additive names are found; the German and Hungarian names stay (' + ['acide citrique', 'Kohlensäure', 'Sojalecithin'].map(e).join(' ') + ')');
    const ls = LCDB.labelSegments('sel, acidifiants (acide citrique, lactate de calcium).Ce produit peut contenir des traces de soja.');
    ok(ls.segs.length === 3 && ls.traceFrom === 3 && /^Ce produit/.test(ls.segs[2]), '"Ce produit peut contenir…" is one traces piece, not part of the last name (' + ls.segs.join(' | ') + ')');
    const sp = t => LCDB.splitIngredients(t).join('|');
    ok(sp('стабилизатор: гума джелан. Съдържа мляко.') === 'стабилизатор: гума джелан|Съдържа мляко.' && sp('salt. Contains: milk') === 'salt|Contains: milk'
      && sp('Vit. B12, Zink') === 'Vit. B12|Zink' && sp('Salz. Kühl lagern') === 'Salz. Kühl lagern',
      'a "contains …" sentence after a full stop is its own piece; other sentences stay where they were');
  }

  console.log('\n27 v2.73: headings inside a list, " | " / " - " separators, two names without a comma, "B6" alone (1 Dec)');
  {
    const sp = t => LCDB.splitIngredients(t).join('|');
    ok(sp('Gel Ingredients: AQUA, GLYCERIN') === 'AQUA|GLYCERIN' && sp('INGREDIENTS/SASTOJCI/СЪСТАВКИ: AQUA, PARFUM') === 'AQUA|PARFUM'
      && sp('Talc, CI 77891 Powder: INGREDIENTS: MICA') === 'Talc|CI 77891|MICA' && sp('Ingredients Seifenmantel: Stearic Acid') === 'Stearic Acid'
      && sp('Weizenmehl, Zucker. Ingredients: wheat flour, sugar') === 'Weizenmehl|Zucker|wheat flour|sugar' && sp('Ingredients Aqua, Glycerin') === 'Aqua|Glycerin',
      'a heading inside a piece is cut off; the name before it stays (' + sp('Talc, CI 77891 Powder: INGREDIENTS: MICA') + ')');
    ok(sp('50% FRUIT CONFETTURA Ingredienti: frutti di bosco, zucchero') === 'frutti di bosco|zucchero' && sp('Zucker, Füllung (Zutaten: Kakao, Zucker), Salz') === 'Zucker|Füllung (Zutaten: Kakao, Zucker)|Salz'
      && sp('Parfum. Please be aware that ingredient lists are updated') === 'Parfum. Please be aware that ingredient lists are updated' && sp('Backzutaten, Salz') === 'Backzutaten|Salz',
      'not cut: a heading inside brackets, "ingredient lists …" (small letter), "Backzutaten"; the product name before the first heading is dropped');
    const cs = t => LCDB.checkCosmetic(t, 'en').map(r => (r.found ? '+' : '-') + r.text).join('|');
    ok(cs('AQUA | GLYCERIN | PARFUM | TALC') === '+AQUA|+GLYCERIN|+PARFUM|+TALC' && cs('DIMETHICONE - AQUA - ISODODECANE - TALC') === '+DIMETHICONE|+AQUA|+ISODODECANE|+TALC'
      && cs('Aqua, Glyce - rin, Limo - nene') === '+Aqua|+Glyce - rin|+Limo - nene' && cs('HYDROGENATED CASTOR OIL，POLYHYDROXYSTEARIC ACID') === '+HYDROGENATED CASTOR OIL|+POLYHYDROXYSTEARIC ACID',
      '" | " and " - " split only when the list uses them (3 or more); a full-width comma splits (' + cs('Aqua, Glyce - rin, Limo - nene') + ')');
    ok(cs('LIMONENE LINALOOL') === '+LIMONENE|+LINALOOL' && cs('Linalool. Limonene') === '+Linalool|+Limonene' && cs('Citronellol** Geraniol***') === '+Citronellol|+Geraniol'
      && cs('PEG-40 Hydrogenated Castor Oil') === '+PEG-40 Hydrogenated Castor Oil' && cs('Xyzzy Glycerin') === '-Xyzzy Glycerin',
      'two known names without a comma are two names; a known long name and an unknown half stay one piece');
    ok(['B6', 'b12', 'D3', 'K2', 'Б6'].every(LCDB.knownFood) && !LCDB.knownFood('B4') && !LCDB.knownFood('K9'), '"B6", "B12", "D3", "K2" alone are vitamins; "B4" is not');
  }

  console.log('\n28 v2.74: additive and allergen names in FR IT ES NL PL HR PT SR MK from the Open Food Facts lists, names that mean something else (1 Dec)');
  {
    const ids = r => r.res.additives.map(a => a.e).join(' ') + ' / ' + r.res.allergens.filter(a => !a.trace).map(a => a.id).join(' ');
    const fr = food('Farine de froment, sucre, sirop de glucose, émulsifiant : lécithines de soja, acidifiant : acide citrique, conservateur : sorbate de potassium, dioxyde de soufre');
    ok(fr.e('E330') && fr.e('E202') && fr.e('E220') && fr.al('gluten') && fr.al('soybeans') && fr.al('sulphur-dioxide-and-sulphites'), 'French list: citric acid, potassium sorbate, sulphur dioxide, wheat, soya (' + ids(fr) + ')');
    const pl = food('Mąka pszenna, cukier, emulgator: lecytyny (z soi), regulator kwasowości: kwas cytrynowy, gorczyca, jaja, żelatyna wieprzowa');
    ok(pl.e('E330') && pl.e('E322') && pl.al('soybeans') && pl.al('mustard') && pl.al('eggs'), 'Polish list: "z soi", "gorczyca", "jaja" (' + ids(pl) + ')');
    const hr = food('Pšenično brašno, ječmeni slad, sojino brašno, konzervans: kalijev sorbat, sumporni dioksid, sjemenke gorušice');
    ok(hr.e('E202') && hr.al('gluten') && hr.al('soybeans') && hr.al('mustard') && hr.al('sulphur-dioxide-and-sulphites'), 'Croatian list: barley malt, soya flour, mustard seeds (' + ids(hr) + ')');
    const sr = food('Pirinač, mononatrijum glutaminat, natrijum hidrogenkarbonat, kalijum sorbat, seme susama, žumance');
    ok(sr.e('E621') && sr.e('E500') && sr.e('E202') && sr.al('sesame-seeds') && sr.al('eggs'), 'Serbian (Latin) list: MSG, baking soda, sesame, egg yolk (' + ids(sr) + ')');
    const it = food('Farina di frumento, zucchero, colorante: caramello semplice, acido ascorbico, glutine di frumento, nocciole');
    ok(it.e('E150A') && it.e('E300') && it.al('gluten') && it.al('nuts'), 'Italian list (' + ids(it) + ')');
    // names in the Open Food Facts lists that mean something else on a label (ALLERGEN_SKIP / ADDITIVE_SKIP in tools/build_db.py)
    const neg = [
      ['Papryka ostra, sól, cukier', r => !r.al('molluscs'), 'Polish "ostra" (spicy) is no oyster'],
      ['Acide lactique, sucre, sel', r => !r.al('milk') && r.e('E270'), '"acide lactique" is lactic acid (E270), not milk'],
      ['Grano saraceno, riso, mais', r => !r.al('gluten'), '"grano saraceno" (buckwheat) is no gluten'],
      ['Ulei de floarea-soarelui, sare. Țara de origine: UE', r => !r.e('E417'), 'Romanian "țara de origine" is no tara gum (E417)'],
      ['Choco chips (sugar, cocoa butter), salt', r => !r.al('molluscs'), '"choco" is chocolate, not cuttlefish'],
      ['Grassi 12 g, di cui grassi saturi 3 g', r => !r.e('E570'), 'Italian "grassi saturi" (nutrition table) is no E570'],
      ['Citrate de magnésium, citrate de zinc', r => !r.e('E330'), '"citrate" alone is no citric acid (E330)'],
      ['Aromat karmelowy, cukier', r => !r.e('E150A') && !r.e('E150'), '"aromat karmelowy" is a flavour, not the colour E150a'],
      ['Bleu brillant FCF, sucre', r => !r.al('milk') && r.e('E133'), '"bleu brillant" is the colour E133, not blue cheese'],
      ['Crème de cacao, sucre', r => !r.al('milk'), '"crème" alone is not milk'],
      ['Magnesium, Citrat, Zink', r => !r.e('E330'), 'German "Citrat" alone is no citric acid'],
      ['Rožmarinov izvleček, sol', r => !r.e('E306'), 'Slovene "izvleček" (extract) is no E306']
    ];
    for (const [label, test, msg] of neg) { const r = food(label); ok(test(r), msg + ' (' + ids(r) + ')'); }
    ok(LCDB.addName('e330', 'fr') === 'Acide citrique' && LCDB.addName('e330', 'en') === 'Citric acid', 'the app-language name stays first (' + LCDB.addName('e330', 'fr') + ')');
    const sw = t => { const s = LCDB.suggestCosmetic(t); return s ? s.inci + ' ' + s.d : '-'; };
    ok(sw('Famesol') === 'FARNESOL 1' && sw('Camosine') === 'CARNOSINE 1' && sw('Hydrolyzed Com Protein') === 'HYDROLYZED CORN PROTEIN 1',
      '"rn" read as "m" is a one-letter fix (' + [sw('Famesol'), sw('Camosine'), sw('Hydrolyzed Com Protein')].join(', ') + ')');
    const nm = (t, l) => (LCDB.checkFood(t, l).additives[0] || {}).name;
    ok(nm('E440a', 'de') && nm('E342', 'bg') && nm('E1100', 'bg'), 'every additive row has a name (E440a in German was empty: ' + nm('E440a', 'de') + ')');
  }

  console.log('\n29 v2.75: "free from" next to an allergen word cancels only that word; Bulgarian cereal word forms; "ядки" (2 Dec)');
  {
    const al = t => LCDB.checkFood(t, 'en').allergens.filter(a => !a.trace).map(a => a.id).sort().join(' ') || '-';
    const T = [
      ['Rice flour, sugar. Gluten free.', '-'], ['Разтворимо кафе Без глутен. Дозировка 1,3 гр', '-'], ['Prodotto senza glutine: farina di mais, zucchero', '-'],
      ['Pirinčano brašno, šećer. Ne sadrži gluten.', '-'], ['Riso, zucchero. Non contiene latte.', '-'], ['Farine de riz, sucre. Ne contient pas de lait.', '-'],
      ['Mąka ryżowa, cukier. Nie zawiera mleka.', '-'], ['Farinha de arroz, açúcar. Sem glúten.', '-'], ['Riso, zucchero, senza latte e uova', '-'],
      ['Rice, sugar, does not contain milk or eggs', '-'], ['Kukuruzna krupica. Neobsahuje lepek.', '-'], ['Pileće meso grudi bez kožice, voda', '-'],
      // these stay
      ['Haselnüsse ohne Schale, Zucker', 'nuts'], ['Burro senza lattosio, zucchero', 'milk'], ['Latte senza lattosio', 'milk'], ['Crème sans lactose', 'milk'],
      ['Gluten free oats, honey', 'gluten'], ['Пшенични влакнини без глутен, сол', 'gluten'], ['Sojabohnen ohne Gentechnik, Salz', 'soybeans'],
      ['Senza glutine. Farina di frumento, latte', 'gluten milk'], ['Mąka pszenna, mleko, bez konserwantów', 'gluten milk'],
      // Bulgarian word forms of the gluten cereals; "ядки" after a seed or oat word is no nut
      ['Пшенични трици, пшенична мая', 'gluten'], ['ръжено брашно, ръжен-малц', 'gluten'], ['ечемичен малц', 'gluten'], ['овесени ядки, мед', 'gluten'],
      ['тиквени ядки, слънчогледови ядки, сол', '-'], ['орехови ядки, захар', 'nuts'], ['Да се изхвърли в одобрено съоръжение', '-']
    ];
    for (const [t, want] of T) ok(al(t) === want, '"' + t + '" -> ' + al(t) + (al(t) === want ? '' : ' (want ' + want + ')'));
    const es = t => LCDB.checkFood(t, 'en').additives.map(a => a.e).sort().join(' ');
    ok(es('sweeteners (aspartame, acesulfame-k)') === 'E950 E951' && es('Süßungsmittel (Aspartam, Acesulfam K)') === 'E950 E951' && es('Salt of aspartame-acesulfame') === 'E962',
      'a comma inside brackets is a border: "(aspartame, acesulfame-k)" = E951 + E950, not E962 (' + es('sweeteners (aspartame, acesulfame-k)') + ')');
    ok(es('Säureregulator (Natriumcitrate, Citronensäure), 1,2-Propandiol').includes('E330'), 'a comma between digits is no border (1,2-Propandiol)');
    ok(LCDB.splitIngredients('Rice flour, sugar. Gluten free.').join('|') === 'Rice flour|sugar', '"Gluten free." is a claim, no ingredient row (' + LCDB.splitIngredients('Rice flour, sugar. Gluten free.').join('|') + ')');
  }

  {
    console.log('\n30 v2.76: the aspartame warning "Enthält eine Phenylalaninquelle" is no ingredient row (Spezi Zero, 2 Dec)');
    const sp = t => LCDB.splitIngredients(t).join('|');
    const T = [
      ['Zutaten: Wasser, Aspartam; Stabilisator E436. Enthält eine Phenylalaninquelle. Ohne Konservierungsmittel.', 'Wasser|Aspartam|Stabilisator E436'],
      ['Ingredients: water, sweetener (aspartame), contains a source of phenylalanine, flavouring.', 'water|sweetener (aspartame)|flavouring'],
      ['Състав: вода, подсладител аспартам. Съдържа източник на фенилаланин.', 'вода|подсладител аспартам'],
      ['Összetevők: víz, aszpartám. Fenilalanin-forrást tartalmaz.', 'víz|aszpartám'],
      ['Ingredients: L-Phenylalanine, L-Leucine, maltodextrin', 'L-Phenylalanine|L-Leucine|maltodextrin'],
      ['Zutaten: Zucker, Aspartam, enthält eine Phenylalaninquelle', 'Zucker|Aspartam'],
    ];
    for (const [t, want] of T) ok(sp(t) === want, '"' + t.slice(0, 50) + '…" -> ' + sp(t) + (sp(t) === want ? '' : ' (want ' + want + ')'));
  }

  console.log('\n31 v2.82: marks that are not part of a name: _underscores_, a lost comma between two marked names, a stray apostrophe (3 Dec)');
  {
    const sp = t => LCDB.splitIngredients(t).join('|');
    const T = [
      ["Zucker, Kakaobutter, Kakaomasse', _Vollmilchpulver_, _Haselnüsse_, _Magermilchpulver, Butter_", 'Zucker|Kakaobutter|Kakaomasse|Vollmilchpulver|Haselnüsse|Magermilchpulver|Butter'],
      ['Melisse*, Kamille*, Erdbeerblätter* Ringelblumenblüten*, Anis*', 'Melisse*|Kamille*|Erdbeerblätter*|Ringelblumenblüten*|Anis*'],
      ['Kokosraspel* 3%, gepoppter Amaranth’ Zimt* 0,5%', 'Kokosraspel* 3%|gepoppter Amaranth*|Zimt* 0,5%'],
      ["Nature's Way, l'eau, dell'olio", "Nature's Way|l'eau|dell'olio"],
      ['Hafervollkornflocken* 62 %, Weizenmehl Type 550', 'Hafervollkornflocken* 62 %|Weizenmehl Type 550'],
    ];
    for (const [t, want] of T) ok(sp(t) === want, '"' + t.slice(0, 50) + '…" -> ' + sp(t) + (sp(t) === want ? '' : ' (want ' + want + ')'));
    const cs = t => LCDB.checkCosmetic(t, 'en').map(r => (r.found ? '+' : '-') + r.text).join('|');
    ok(cs('Citronellol** Geraniol***') === '+Citronellol|+Geraniol', 'different marks stay with the cosmetic check (' + cs('Citronellol** Geraniol***') + ')');
    ok(["Cat's Claw (Uncaria tomentosa) bark", 'Katzenkralle', 'котешки нокът'].every(x => LCDB.knownFood(x)), "Cat's Claw is a known name (NOW supplement, 3 Dec)");
  }

  console.log('\n32 v2.83: gaps in products Claude checked (4 Dec): every name known');
  {
    const known = ['Erdbeerblätter*', 'Rum', 'POMODORI CILIEGINO', 'Pomodori datterini interi non pelati', 'Natürliche Zitronen- und Limettenaromen',
      'Natürliches Orangen-Aroma mit anderen natürlichen Aromen', 'Zitronenaromen'];
    for (const x of known) ok(LCDB.knownFood(x), x + ' is known');
    ok(!LCDB.knownFood('Salz- und Pfefferstreuer') && !LCDB.knownFood('Guaranaextrakt'), 'not every "X- und Y" or "…extrakt" is known');
    const f = LCDB.checkFood('Rapsöl, Antioxidationsmittel: tocopherolhaltige Extrakte', 'de');
    ok(f.additives.some(a => a.e === 'E306'), 'tocopherolhaltige Extrakte = E306');
    ok(LCDB.splitIngredients('Duftstoffe, Allergene: Menthol. SODIUM C14-16 OLEFIN SULFONATE').join('|') === 'Duftstoffe|Menthol|SODIUM C14-16 OLEFIN SULFONATE',
      '"Allergene: Menthol. SODIUM …" = Menthol + the next name');
  }

  console.log('\n33 v2.84: Bulgarian word forms of allergens (Meg Nuts 4 Dec), a colour alone after a comma, currants');
  {
    const al = t => LCDB.checkFood(t, 'bg').allergens.map(a => a.id || a).sort().join(',');
    const T = [['Царевичен грис, растително олио (слънчогледово олио), фъстъчена паста (34%), лешникова паста (0,5%), сол', 'nuts,peanuts'],
      ['яйчен прах, сол', 'eggs'], ['соев лецитин', 'soybeans'], ['сусамово масло', 'sesame-seeds'], ['бадемово брашно', 'nuts'], ['шам фъстък, сол', 'nuts'],
      ['индийски орех', 'nuts'], ['кокосов орех, кокосово мляко', ''], ['без яйца', ''], ['не съдържа фъстъци', '']];
    for (const [t, want] of T) ok(al(t) === want, '"' + t.slice(0, 40) + '" -> [' + al(t) + ']' + (al(t) === want ? '' : ' (want ' + want + ')'));
    const sp = LCDB.splitIngredients('Zutaten: Apfelsaft (64%), Traubensaft (14%), Erdbeermark (11%), Sauerkirschmark (7%), Johannisbeermark, rot.');
    ok(sp[sp.length - 1] === 'Johannisbeermark rot' && sp.length === 5, '"Johannisbeermark, rot." = one name: ' + sp.join(' | '));
    ok(['Johannisbeermark rot', 'Johannisbeeren', 'Ribisel', 'Paprika rot'].every(x => LCDB.knownFood(x)), 'currants and colour words are known');
  }

  console.log('\n34 v2.85: notes and footnotes are not names, parts in brackets (Mozzarella Sticks UK list, 4 Dec), "may also contain", yolk, corn');
  {
    const lab = t => LCDB.labelSegments(t).map(s => s.text || s).join('|');
    const st = t => t;   // the notes are taken out inside splitIngredients
    const T = [
      ['Gurken, Wasser, Zucker, Essig, 1,5% Honig, Salz unjodiert, gelbe Senfsamen. Fett gedruckte Zutaten enthalten allergene Inhaltsstoffe.', 'fett'],
      ['wheat flour, sugar. Allergy Advice: for allergens, including cereals containing gluten, see ingredients in bold.', 'bold'],
      ['Weizenmehl, Zucker. Allergiker: siehe fett gedruckte Zutaten.', 'fett'],
    ];
    for (const [t, bad] of T) { const r = LCDB.splitIngredients(st(t)).join('|'); ok(!r.toLowerCase().includes(bad) && r.length > 10, '"' + t.slice(-45) + '" -> ' + r); }
    const keep = LCDB.splitIngredients('Zutaten: Milchfett, Zucker, Butterreinfett. Allergiker: kann Spuren von Nüssen enthalten.').join('|');
    ok(/Milchfett/.test(keep) && /Butterreinfett/.test(keep), '"…fett" names stay: ' + keep);
    const ls = t => LCDB.labelSegments(t);
    const a1 = ls('Zucker, Kakaobutter. Allergiker: kann Spuren von Nüssen enthalten.');
    ok(a1.traceFrom === 3 && /Spuren von Nüssen/.test(a1.segs[2]), 'an "Allergiker:" line with no bold word stays (traces): ' + JSON.stringify(a1));
    const a2 = ls('Weizenmehl, Zucker. Allergiker: siehe fett gedruckte Zutaten. Kann Spuren von Soja enthalten.');
    ok(a2.segs.join('|') === 'Weizenmehl|Zucker|Kann Spuren von Soja enthalten.' && a2.traceFrom === 3, '"Allergiker: siehe fett gedruckte Zutaten." goes whole: ' + JSON.stringify(a2));
    const k = LCDB.splitIngredients(st('Karottensaft*¹. *aus biologisch-dynamischer Landwirtschaft, ¹milchsauer vergoren'), true).filter(x => !LCDB.isHead(x));
    ok(k.length >= 1 && /^Karottensaft/.test(k[0]), 'Karotte: the first name is the juice: ' + k.join(' | '));
    const g = LCDB.splitIngredients('80% Mozzarella Cheese Sticks in Breadcrumbs (41% Mozzarella Cheese (Milk), Wheat Flour, Water, Rapeseed Oil, Salt), 20% Chilli Dip (Sugar, Water, Red Pepper, Apple Juice, Salt)', true);
    const heads = g.filter(x => LCDB.isHead(x));
    ok(heads.length === 2 && LCDB.headCount(heads[0]) === 5 && LCDB.unHead(heads[0]) === '80% Mozzarella Cheese Sticks in Breadcrumbs' && LCDB.headCount(heads[1]) === 5,
      'two parts in brackets: 2 heads with 5 names each: ' + g.map(x => LCDB.isHead(x) ? '[' + LCDB.unHead(x) + ' ' + LCDB.headCount(x) + ']' : x).join(' | '));
    ok(LCDB.splitIngredients('Mehl (Weizen, Roggen, Reis), Wasser').join('|') === 'Mehl (Weizen, Roggen, Reis)|Wasser', 'without "parts" the old split stays: ' + LCDB.splitIngredients('Mehl (Weizen, Roggen, Reis), Wasser').join('|'));
    // v3.21 (user's muesli, 10 Dec): a lost comma inside a bracket ("cane sugo cocoa butter" = cane sugar + cocoa butter): 3 names that are
    // really 4 are a group, so the misread gets its own row (to fix); a 3-name bracket of plain names or "in variable proportions" stays one
    const mu = LCDB.labelSegments('Ingredients: 46 % oat flakes, 7 % chocolate pieces dark (cocoa mass, cane sugo cocoa butter, emulsifier. lecithins), salt.').segs.map(x => LCDB.unHead(x));
    ok(mu.includes('cane sugo cocoa butter') && mu.includes('cocoa mass') && mu.includes('7 % chocolate pieces dark'), 'v3.21: a lost comma in a bracket: each name its own row: ' + mu.join(' | '));
    const vo = LCDB.labelSegments('Ingredients: vegetable oils (rapeseed, sunflower, linseed in variable proportions), water, salt.').segs;
    const ml = LCDB.labelSegments('Ingredients: Mehl (Weizen, Roggen, Reis), Wasser, Salz.').segs;
    ok(vo.length === 3 && /^vegetable oils \(/.test(vo[0]) && ml.length === 3 && /^Mehl \(/.test(ml[0]), 'v3.21: "(rapeseed, sunflower, linseed in variable proportions)" and "Mehl (Weizen, Roggen, Reis)" stay one row: ' + JSON.stringify([vo, ml]));
    const tr = LCDB.labelSegments('sugar, salt. May also contain egg');
    ok(tr.traceFrom === 3 && tr.segs[2] === 'May also contain egg', '"May also contain Egg" = traces: ' + JSON.stringify(tr));
    ok(LCDB.checkFood('flour, egg yolk', 'en').allergens.some(a => (a.id || a) === 'eggs'), 'egg yolk = eggs');
    ok(['cukrová kukurica v zrnách', 'cukrová kukuřice v zrnech', 'kukurica', 'sladká kukurica'].every(x => LCDB.knownFood(x)), 'Slovak and Czech corn names are known');
  }

  {
    console.log('\n35 v2.89: guesses for misread food names (Fix N names list)');
    const g1 = x => (LCDB.guessFood(x, 3)[0] || '');
    const want = { Weizenmehi: 'Weizenmehl', Zuckcr: 'Zucker', Saiz: 'Salz', 'Sonnenbiumenöl': 'Sonnenblumenöl', Magermiichpulver: 'Magermilchpulver',
      Kakaobuttcr: 'Kakaobutter', 'Rapsöi': 'Rapsöl', 'Salz unjodierl': 'Salz unjodiert', 'Weizenmehi Type 550': 'Weizenmehl Type 550', Sojalecithln: 'Sojalecithin',
      'Glukose-Fruklosesirup': 'Glukose-Fruktosesirup', 'пшенично брашио': 'пшенично брашно', 'слънчогледово олно': 'слънчогледово олио',
      Emuigator: 'Emulgator', 'Kartoffelslärke': 'Kartoffelstärke', 'WEIZENMEHI (37 %)': 'WEIZENMEHL (37 %)', 'Emuigator: Sojalecithln': 'Emulgator: Sojalecithin', 'Kakaomase': 'Kakaomasse' };
    const bad = Object.keys(want).filter(k => g1(k) !== want[k]);
    ok(!bad.length, 'the best guess is right for ' + (Object.keys(want).length - bad.length) + ' of ' + Object.keys(want).length + (bad.length ? ': ' + bad.map(k => k + ' -> ' + g1(k)).join(', ') : ''));
    ok(LCDB.norm('захap') === 'захар' && LCDB.knownFood('захap') && LCDB.guessFood('захap', 3).length === 0, 'v2.97: "захap" (Latin a, p) is the known "захар", no guess needed');
    ok(LCDB.guessFood('Weizenmehl', 3).length === 0 && LCDB.guessFood('Haselnüsse 9 %', 3).length === 0 && LCDB.guessFood('ab', 3).length === 0, 'no guesses for a known name or a very short piece');
    ok(LCDB.guessFood('Kakaomase', 3).every(x => !/ /.test(x)), 'one word stays one word ("Kakao masa" is not offered): ' + LCDB.guessFood('Kakaomase', 3).join(' | '));
    ok(LCDB.guessFood('Glukosesirnp', 3).every(x => x !== 'Glukossirap'), 'only guesses about as close as the best one: ' + LCDB.guessFood('Glukosesirnp', 3).join(' | '));
    ok(LCDB.closestFood('WEZENGLUTEN', 4).includes('weizengluten'), 'closestFood (used by the reading rules) is unchanged: ' + LCDB.closestFood('WEZENGLUTEN', 4).join(' | '));
    const t0 = Date.now(); for (const x of ['Zuckcr', 'Natriumhydrogencarbonal', 'Butterreinfelt', 'Salz unjodierl']) LCDB.guessFood(x, 2);
    ok(Date.now() - t0 < 1500, 'fast enough on a PC: 4 guesses in ' + (Date.now() - t0) + ' ms');
  }

  {
    console.log('\n36 v3.08: German short forms ("Milch- und Citronensäure"), Austrian names, BG allergen word forms');
    const sp = x => LCDB.splitIngredients(x).join(' | ');
    const want = {
      'Säuerungsmittel Milch- und Citronensäure': 'Säuerungsmittel Milchsäure | Citronensäure',
      'Säuerungsmittel: Milch - und Citronensäure': 'Säuerungsmittel: Milchsäure | Citronensäure',
      'Natrium- und Kaliumcitrat': 'Natriumcitrat | Kaliumcitrat',
      'Milch-, Wein- und Citronensäure': 'Milchsäure | Weinsäure | Citronensäure',
      'Sonnenblumen- und Rapsöl': 'Sonnenblumenöl | Rapsöl',
      'Palmkern - und Sojabohnenöl': 'Palmkernöl | Sojabohnenöl',
      'Gersten - und Weizenmalzmehl': 'Gerstenmalzmehl | Weizenmalzmehl',
      'Milchsäuerungs - und Reifungskulturen': 'Milchsäuerungskulturen | Reifungskulturen',
      'Biskuit - und Schokobiskuit': 'Biskuit - und Schokobiskuit',
      'Emulgator (Soja - und Sonnenblumen - lecithin)': 'Emulgator (Soja - und Sonnenblumen - lecithin)',
      'Schweine - und Rindfleisch': 'Schweine - und Rindfleisch',   // the data has this name whole
      'Emulgator: Mono- und Diglyceride von Speisefettsäuren': 'Emulgator: Mono- und Diglyceride von Speisefettsäuren',
      'Emulgator: Mono - und Diglyceride von Speisefettsäuren': 'Emulgator: Mono - und Diglyceride von Speisefettsäuren',
      'gluten - und laktosefrei': 'gluten - und laktosefrei' };
    const bad = Object.keys(want).filter(k => sp(k) !== want[k]);
    ok(!bad.length, 'short forms: ' + (bad.length ? bad.map(k => k + ' -> ' + sp(k)).join(' || ') : Object.keys(want).length + ' right'));
    const k = LCDB.checkFood('Zutaten: Tomaten (165 g pro 100 g Ketchup), modifizierte Stärke, Salz, Säureessig (CH, D: Säuerungsmittel Essigsäure), Rote Rüben Saftkonzentrat, Gewürze, Gewürzextrakte, Säuerungsmittel Milch- und Citronensäure, Süßungsmittel Sucralose.', 'de');
    ok(!k.allergens.length && ['E270', 'E330', 'E955'].every(e => k.additives.some(a => a.e === e)), 'Felix ketchup: no milk (lactic acid is no milk), E270 + E330 + E955: ' + k.allergens.map(a => a.id) + ' / ' + k.additives.map(a => a.e));
    const ms = LCDB.checkFood('mit Milch - und Sojaeiweiß', 'de').allergens.map(a => a.id).sort().join('+');
    ok(ms === 'milk+soybeans', '"Milch - und Sojaeiweiß" stays milk + soy: ' + ms);
    const at = ['Rote Rüben Saftkonzentrat', 'Rote-Rüben-Saftkonzentrat', 'Paradeiser', 'Paradeismark', 'Erdäpfelstärke', 'Karfiol', 'Marillenmark', 'Kren', 'Kukuruz', 'Melanzani', 'Zwetschken', 'Topfen', 'Staubzucker', 'Semmelbrösel', 'Vogerlsalat', 'Eierschwammerl', 'Fisolen', 'Faschiertes'];
    ok(at.every(n => LCDB.knownFood(n)), 'Austrian names are known: ' + at.filter(n => !LCDB.knownFood(n)).join(', '));
    const alg = (t, lang) => LCDB.checkFood('x, ' + t + ', y', lang).allergens.map(a => a.id);
    const yes = [['синапено семе', 'mustard'], ['синапени зърна', 'mustard'], ['горчично семе', 'mustard'], ['горчичен прах', 'mustard'], ['рибен сос', 'fish'], ['рибно брашно', 'fish'],
      ['скумрия', 'fish'], ['сьомга', 'fish'], ['хек', 'fish'], ['филе от минтай', 'fish'], ['скариди', 'crustaceans'], ['раци', 'crustaceans'], ['калмари', 'molluscs'], ['миди', 'molluscs'],
      ['октопод', 'molluscs'], ['кус-кус', 'gluten'], ['булгур', 'gluten'], ['Bulgur', 'gluten'], ['Semmelbrösel', 'gluten'], ['Paniermehl', 'gluten'], ['Seitan', 'gluten'], ['Octopus', 'molluscs'], ['Austernsauce', 'molluscs']];
    const miss = yes.filter(([t, id]) => !alg(t, /[а-я]/i.test(t) ? 'bg' : 'de').includes(id));
    ok(!miss.length, 'BG / DE / EN allergen words found: ' + (miss.length ? miss.map(x => x[0]).join(', ') : yes.length));
    const no = [['слънчогледов тахан', 'sesame-seeds'], ['лешников тахан', 'sesame-seeds'], ['рибофлавин', 'fish'], ['динатриеви рибонуклеотиди', 'fish'], ['Austern - pilze', 'molluscs'], ['Austernpilze', 'molluscs'], ['царевичен грис', 'gluten'], ['горчив шоколад', 'mustard']];
    const wrong = no.filter(([t, id]) => alg(t, /[а-я]/i.test(t) ? 'bg' : 'de').includes(id));
    ok(!wrong.length, 'no wrong allergens: ' + (wrong.length ? wrong.map(x => x[0]).join(', ') : no.length + ' right'));
  }

  console.log('\nv3.26 Allergens in Danish, Swedish, Finnish, Estonian, Latvian, Lithuanian (all EU without Greece and Cyprus)');
  {
    const C = [
      ['et', 'Koostisosad: nisujahu, suhkur, piim, munad, sool. Võib sisaldada pähkleid.', 'eggs+gluten+milk', 'nuts'],
      ['lv', 'Sastāvdaļas: kviešu milti, cukurs, piens, olas, sāls. Var saturēt riekstus.', 'eggs+gluten+milk', 'nuts'],
      ['lt', 'Sudedamosios dalys: kvietiniai miltai, cukrus, pienas, kiaušiniai, druska. Gali būti riešutų.', 'eggs+gluten+milk', 'nuts'],
      ['fi', 'Ainesosat: vehnäjauho, sokeri, maitoa, kananmunaa, suola. Saattaa sisältää pähkinöitä.', 'eggs+gluten+milk', 'nuts'],
      ['sv', 'Ingredienser: vetemjöl, socker, mjölk, ägg, salt. Kan innehålla spår av nötter.', 'eggs+gluten+milk', 'nuts'],
      ['da', 'Ingredienser: hvedemel, sukker, mælk, æg, salt. Kan indeholde spor af nødder.', 'eggs+gluten+milk', 'nuts'],
      ['lt free', 'Ryžių trapučiai. Be glitimo.', '', ''],
      ['et free', 'Riisigaletid, gluteeni vaba.', '', ''],
      ['de "oder"', 'Zutaten: Reis, Zucker oder Glukosesirup, Salz.', '', ''],
      ['de "Korn"', 'Zutaten: 4-Korn-Mischung (Reis, Mais, Hirse), Salz.', '', ''],
      ['it "pieno"', 'Succo di frutta pieno di vitamine, zucchero.', '', ''],
      ['lt "pieno rūgštis"', 'Sudedamosios dalys: ryžiai, druska, rūgštis: pieno rūgštis.', '', ''],
      ['en "can be egg" (a misread "may contain")', 'Ingredients: starch, sugar, salt, can be egg, celery.', 'celery+eggs', ''],
      ['ro fish words (v3.27)', 'Ingrediente: 15% somon sarat și afumat, file de macrou, hamsii marinate, păstrăv, sare.', 'fish', ''],
      ['de "Haselnüsse. FRI"', 'Zutaten: Zucker, Weizenmehl. Kann enthalten: Erdnüsse, Haselnüsse. FRI Biscuits avec', 'gluten', 'nuts+peanuts']];
    for (const [name, text, ing, tr] of C) {
      const al = LCDB.checkFood(text, 'en').allergens;
      const got = al.filter(a => !a.trace).map(a => a.id).sort().join('+'), gotTr = al.filter(a => a.trace).map(a => a.id).sort().join('+');
      ok(got === ing && gotTr === tr, name + ': ingredients "' + got + '" (want "' + ing + '"), may contain "' + gotTr + '" (want "' + tr + '")');
    }
  }

  // v3.27 (shop photos 12 Dec, Kelly's Mini Fritts): a vegetable oil or fat named by its plants in brackets gives that plant's oil names
  {
    const has = (t, n) => LCDB.oilNames(t).includes(n);
    const C = [
      ['de Kelly\'s', 'pflanzliche Öle (Sonnenblume, Raps in veränderlichen Anteilen)', ['sonnenblumenöl', 'rapsöl'], []],
      ['de colon', 'Pflanzenöl: Sonnenblume', ['sonnenblumenöl'], []],
      ['en', 'vegetable oils (sunflower, rapeseed in varying proportions)', ['sunflower oil', 'rapeseed oil'], []],
      ['bg', 'растително масло (слънчогледово)', ['слънчогледово масло'], []],
      ['fr', 'huiles végétales (tournesol, colza)', ['sunflower oil', 'rapeseed oil'], []],
      ['pl', 'oleje roślinne (słonecznikowy, rzepakowy)', ['sunflower oil', 'rapeseed oil'], []],
      ['nested in chocolate', 'Schokolade (Zucker, Pflanzenfett (Palm, Raps), Kakao)', ['rapsöl'], ['sonnenblumenöl']],
      ['palm and coconut only', 'Pflanzenöl (Palm, Kokos)', [], ['sunflower oil', 'rapsöl', 'sojaöl']],
      ['palm, shea, sal, mango', 'vegetable fat (palm, shea, sal, mango)', [], ['sunflower oil', 'rapeseed oil']],
      ['emulsifier is no oil', 'Emulgator (Sojalecithin)', [], ['sojaöl', 'soybean oil']],
      ['trace sentence is no oil', 'Zitronengrasöl. Kann enthalten (Soja)', [], ['sojaöl']],
      ['sauce is no oil', 'Sojasauce (Wasser, Soja)', [], ['sojaöl']]];
    for (const [name, text, yes, no] of C) {
      const got = LCDB.oilNames(text);
      ok(yes.every(n => has(text, n)) && no.every(n => !has(text, n)), 'oil names (v3.27) ' + name + ': ' + JSON.stringify(got.slice(0, 4)));
    }
  }

  // v3.28 (user 12 Dec): partly hardened / hydrogenated fat = Annex III Part B (trans fat, Regulation (EU) 2019/649); fully hardened = no
  {
    const tf = t => LCDB.checkAnnex3(t, false).some(x => x.id === 'transfat' && x.part === 'B');
    const C = [
      ['de baklava', 'pflanzliche Öle und Fette (Palmöl, Rapsöl, teilweise gehärtetes Palmöl)', true],
      ['de in brackets', 'pflanzliche Fette (Palm, Kokos, gehärtet)', true],
      ['en partly', 'palm fat partly hydrogenated', true],
      ['en unspecified', 'cocoa topping (sugar, hydrogenated vegetable fat)', true],
      ['fr', 'huile de palme partiellement hydrogénée', true],
      ['bg', 'частично хидрогенирани растителни мазнини', true],
      ['hu partly and fully', 'részben és teljes mértékben hidrogénezett pálmamazsír', true],
      ['de fully', 'ganz gehärtetes Kokosfett', false],
      ['en fully', 'vegetable oils (palm, rapeseed, fully hydrogenated palm)', false],
      ['bg fully', 'напълно хидрогенирано палмово масло', false],
      ['sweetener syrup', 'hydrogenated glucose syrup', false],
      ['starch hydrolysate', 'Maltitsirup, hydriertes Stärkehydrolysat', false],
      ['non-hydrogenated', 'non-hydrogenated vegetable fat', false],
      ['claim', 'Enthält kein gehärtetes Pflanzenöl', false],
      ['it claim', 'Non contiene conservanti, coloranti e grassi idrogenati.', false],
      ['cosmetic name', 'PEG-200 Hydrogenated Glyceryl Palmate', false],
      ['sugar is no fat', 'Zucker, gehärtet', false]];
    for (const [name, text, want] of C) ok(tf(text) === want, 'trans fat (v3.28) ' + name + ': ' + want);
    // v3.28 (Lane Sticks "pflanzliche Fette (Palm, Shea, Sal, Mangokern)"): mango kernel is a known plant fat source
    ok(['Mangokern', 'Mangokernfett', 'mango kernel fat', 'Kokum'].every(w => LCDB.knownFood(w)) && !LCDB.knownFood('Mangokerm'), 'mango kernel names are known (v3.28), "Mangokerm" is not');
  }

  // v3.29 (kickoff 12 Dec: our list still asked "to fix"): the allergy lead-in goes with the traces; the chocolate statement and
  // "soybean flour" are known
  {
    const segs = t => LCDB.labelSegments(t);
    const L = [
      ['de Munchmallow', 'Konservierungsstoff: Kaliumsorbat, Aroma. Info für Allergiker: Kann Spuren von Mandel, Milch und Erdnüsse enthalten.', 'Aroma.'],
      ['de Hinweis', 'Reismehl. Hinweis für Allergiker: Kann Spuren von Schalenfrüchten enthalten.', 'Reismehl.'],
      ['de no colon', 'Landwirtschaft. Hinweis für Allergiker Kann Spuren von Gluten enthalten.', 'Landwirtschaft.'],
      ['de joined', 'Salz, Hefe, Allergikerhinweis: Kann Spuren von Haselnüssen enthalten.', 'Hefe'],
      ['en advice', 'Firming Agent: Calcium Chloride. ALLERGY ADVICE: May contain nuts, peanuts.', 'Firming Agent: Calcium Chloride.'],
      ['bg', 'сол, ароматизант. Информация за алергици: Може да съдържа следи от фъстъци.', 'ароматизант.']];
    for (const [name, text, last] of L) {
      const { segs: sg, traceFrom } = segs(text), main = sg.slice(0, traceFrom - 1);
      ok(main[main.length - 1] === last && !sg.some(x => /allerg|алерг/i.test(x) && !/(kann|may|може)/i.test(x)), 'allergy lead-in (v3.29) ' + name + ': ' + JSON.stringify(sg));
    }
    const V = [['en', 'Contains vegetable fats in addition to cocoa butter.', true], ['de', 'Enthält neben Kakaobutter auch andere pflanzliche Fette', true],
      ['fr', 'contient des matières grasses végétales en plus du beurre de cacao', true], ['ro', 'conţine şi alte grăsimi vegetale pe lângă untul de cacao', true],
      ['nl', 'bevat naast cacaoboter ook andere plantaardige vetten', true], ['bg', 'съдържа растителни мазнини в допълнение към какаовото масло', true],
      ['an ingredient', 'vegetable fat (palm, shea), cocoa butter', false], ['a claim', 'contains no vegetable fats', false]];
    for (const [name, text, want] of V) ok(LCDB.knownFood(text) === want, 'chocolate statement (v3.29) ' + name + ': ' + want);
    ok(['soybean flour', 'Soya bean flour'].every(w => LCDB.knownFood(w)), 'soybean flour is known (v3.29)');
  }

  // v3.32 (loss study 13 Dec, gold 1000): rule A "bracket repair" (a "(" left open in a name with commas -> split at the commas),
  // rule B "comma lost at a line break" (2-3 known names glued where the read has a line break -> split there), and the name index
  // for the Fix names card (nearName / nearWord / nearFlat / joinedName)
  {
    const segs = t => LCDB.labelSegments(t).segs;
    const A = [
      ['ro chocolate (no ")")', '6,5% ciocolată cu lapte (zahăr, lapte integral, unt de cacao, masă de cacao, emulsifiant: lecitine', ['lapte integral', 'unt de cacao', 'masă de cacao', 'emulsifiant: lecitine']],
      ['it chocolate', 'cioccolato 10% (zucchero, pasta di cacao, burro di cacao, emulsionante: lecitina di soia', ['pasta di cacao', 'burro di cacao', 'emulsionante: lecitina di soia']],
      ['ro "[" and "(" left open', '19 % fulgi de cereale în glazu cu ciocolatã [11% ciocolatã cu lapte (zahăr, masã de cacao, lapte praf integral, unt de cacao]', ['masã de cacao', 'lapte praf integral', 'unt de cacao']],
      ['de vitamin mix', 'Vitamin- und Mineralstoff- Zubereitung (Mineralstoffe (Kalium, Calcium, Magnesium, Kupfer', ['Calcium', 'Magnesium', 'Kupfer']]];
    for (const [name, text, want] of A) { const sg = segs(text); ok(want.every(w => sg.includes(w)), 'rule A (v3.32) ' + name + ': ' + JSON.stringify(sg)); }
    const keepA = [
      ['closed bracket', 'Wheat flour, cocoa (10%), salt', ['Wheat flour', 'cocoa (10%)', 'salt']],
      ['small closed group', 'Vitamine (C, E, B6, B12), Salz', ['Vitamine (C, E, B6, B12)', 'Salz']],
      ['closed group of 2', 'Mehl (Weizen, Roggen), Zucker', ['Mehl (Weizen, Roggen)', 'Zucker']],
      ['open bracket, no comma', 'Zucker, Wasser (aus Quelle', ['Zucker', 'Wasser (aus Quelle']],
      ['a comma between digits stays', '6,5% Kakao (Zucker', ['6,5% Kakao (Zucker']]];
    for (const [name, text, want] of keepA) { const sg = segs(text); ok(JSON.stringify(sg) === JSON.stringify(want), 'rule A (v3.32) must not change: ' + name + ': ' + JSON.stringify(sg)); }
    const tr = LCDB.labelSegments('Zucker, Kakao (Salz, Öl. Kann Spuren von Nüssen enthalten.');
    ok(tr.segs.slice(0, tr.traceFrom - 1).join('|') === 'Zucker|Kakao (Salz|Öl.' && tr.segs[tr.traceFrom - 1] === 'Kann Spuren von Nüssen enthalten.', 'rule A (v3.32): the "may contain" part stays after the split names: ' + JSON.stringify(tr));
    const ls = (t, r) => LCDB.lineSplit(t, r);
    const B = [
      ['en class word', 'Water, Sea Salt Emulsifier: Lecithins, Sugar', 'Water, Sea Salt\nEmulsifier: Lecithins, Sugar', 'Water, Sea Salt, Emulsifier: Lecithins, Sugar'],
      ['en 2 names', 'Vinegar Vegetable Oil, Salt', 'Vinegar\nVegetable Oil, Salt', 'Vinegar, Vegetable Oil, Salt'],
      ['de', 'mikrobielles Lab Konservierungsstoff: Natamycin*', 'mikrobielles Lab\nKonservierungsstoff: Natamycin*', 'mikrobielles Lab, Konservierungsstoff: Natamycin*'],
      ['bg', 'млечнокисели култури регулатор на киселинността: калциев хлорид, сол', 'млечнокисели култури\nрегулатор на киселинността: калциев хлорид, сол', 'млечнокисели култури, регулатор на киселинността: калциев хлорид, сол'],
      ['hu', 'füstaroma tartósítószer: nátrium-nitrit.', 'füstaroma\ntartósítószer: nátrium-nitrit.', 'füstaroma, tartósítószer: nátrium-nitrit.']];
    for (const [name, text, raw, want] of B) { const got = ls(text, raw); ok(got === want, 'rule B (v3.32) ' + name + ': ' + got); }
    const keepB = [
      ['no line break between them', 'Water, Sea Salt Emulsifier: Lecithins', 'Water, Sea Salt Emulsifier:\nLecithins'],
      ['typed text (no line breaks)', 'Vinegar Vegetable Oil, Salt', 'Vinegar Vegetable Oil, Salt'],
      ['a percent before the first name', '5% Mascarpone Soft Cheese (Milk), Salt', '5% Mascarpone\nSoft Cheese (Milk), Salt'],
      ['one known name over 2 lines', 'Sunflower Oil, Salt', 'Sunflower\nOil, Salt'],
      ['a line break elsewhere only', 'Salt Acidity Regulator: Citric Acid', 'Salt Acidity\nRegulator: Citric Acid']];
    for (const [name, text, raw] of keepB) { const got = ls(text, raw); ok(got === text, 'rule B (v3.32) must not change: ' + name + ': ' + got); }
    const top = (r) => (r[0] || [])[1];
    ok(top(LCDB.nearName('paprlkapulver')) === 'paprikapulver', 'name index (v3.32): "Paprlkapulver" -> paprikapulver first');
    ok(top(LCDB.nearName('comflour')) === 'cornflour', 'name index (v3.32): "Comflour" -> cornflour (rn / m look alike)');
    ok(top(LCDB.nearFlat('unfloeroil')) === 'sunflower oil' && top(LCDB.nearFlat('маямебна')) === 'мая хлебна', 'name index (v3.32): lost spaces: "unfloerOil" -> sunflower oil, "маямебна" -> мая хлебна');
    ok(top(LCDB.nearWord('garfic')) === 'garlic' && LCDB.nearName('gtric acid').some(x => x[1] === 'citric acid'), 'name index (v3.32): word "Garfic" -> garlic; "Gtric Acid" -> citric acid among the close names');
    ok(LCDB.joinedName('sunfloweroil') === 'sunflower oil' && LCDB.joinedName('zzqx') === null, 'name index (v3.32): a known name written without its space');
    ok(LCDB.nearName('salz').length === 0 || LCDB.nearName('salz').every(x => x[1] !== 'salz'), 'name index (v3.32): a known name is never its own guess');
  }

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
