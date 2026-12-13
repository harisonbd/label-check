/* Label Check v2 – offline ingredient database lookup.
   Data: data/db-meta.json, data/db-cosmetics.json, data/db-food.json (built by tools/build_db.py).
   Use:  await LCDB.load('data/');
         LCDB.checkCosmetic(labelText, 'de')  -> rows in label order
         LCDB.checkFood(labelText, 'bg')      -> { additives, allergens, rules }
   Levels: b Banned in EU · c Concern · u Under review · r Restricted · n No concerns found. Never "safe". */
(function (root) {
  'use strict';
  const SEV = { b: 5, c: 4, u: 3, r: 2, n: 1 };
  const COSING_URL = 'https://ec.europa.eu/growth/tools-databases/cosing/reference/annexes/list/';
  let META = null, COS = null, FOOD = null, FOODNAMES = null;
  let cosIndex = null, eIndex = null, foodNames = null, allergenNames = null, EMA = null;

  // Lower case, ß -> ss, no accents, keep a-z, 0-9 and Cyrillic. Same rule on both sides of a match.
  // v2.47: Bulgarian labels often write E-numbers with the Cyrillic letter ("Е621"): it becomes the Latin "e621".
  // Capital "Е" also with a space ("Е 621"); small "е" only right before the digits ("е621"), because "е 100 г" is normal Bulgarian.
  const latinE = s => String(s || '').replace(/(^|[^\p{L}\p{N}])Е(?=[\s‐-―-]?\d{3})/gu, '$1E').replace(/(^|[^\p{L}\p{N}])е(?=-?\d{3})/gu, '$1e');
  // v2.97 (reader research 6 Dec): a word with Latin AND Cyrillic letters is a reader (or typing) mistake: "Brлexидpaти",
  // "kuceлuHa", "satиrates". Bulgarian uses one alphabet. The letters that exist in one alphabet only decide ("л", "д", "s", "t");
  // a word of look-alikes only (a/а, e/е, p/р …) takes the alphabet of the text around it ("Pа" in a Bulgarian text = "Ра").
  // ocr = photo text: the Bulgarian letter forms of т, и, д, г, п look like m, u, g, r, n ("проgykm" = продукт); m and u can
  // also be м and у ("Kaлиym" = Калиум): the form that is a known word wins (food names + the reader's word list), else м / и.
  // Equal and unclear words stay as they are ("ВG"). E-numbers ("Е621") are latinE's job. Replaces the v2.33 rule in app.js.
  const LAT2CYR = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У',
    a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м' };
  const LAT2CYR_OCR = Object.assign({}, LAT2CYR, { u: 'и', g: 'д', r: 'г', n: 'п' });
  const OCR_ALT = { m: 'т', u: 'у' };
  const CYR2LAT = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y',
    а: 'a', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', к: 'k' };
  const CYR2LAT_OCR = Object.assign({}, CYR2LAT, { и: 'u', т: 'm', м: 'm', п: 'n' });
  const HAS_LAT = /[A-Za-z]/, HAS_CYR = /[\u0400-\u04FF]/, IS_CYR = /\p{Script=Cyrillic}/u, IS_LAT = /\p{Script=Latin}/u;
  const SHORT_BG = new Set(['от', 'до', 'по', 'на', 'за', 'се', 'да', 'не', 'при', 'със', 'без', 'или', 'към', 'след', 'като', 'през']);
  const cyrKnown = w => { const k = w.toLowerCase().replace(/й/g, 'и').replace(/ё/g, 'е'); return !!(SHORT_BG.has(k) || (cyrWords && cyrWords.has(k)) || cyrExtra.has(k) || (FOODNAMES && FOODNAMES.has(k))); };
  function fixScript(s, ocr) {
    s = String(s == null ? '' : s);
    if (!HAS_LAT.test(s) || !HAS_CYR.test(s)) return s;
    const toC = ocr ? LAT2CYR_OCR : LAT2CYR, toL = ocr ? CYR2LAT_OCR : CYR2LAT;
    let tc = 0, tl = 0;
    for (const ch of s) { if (IS_CYR.test(ch)) tc++; else if (IS_LAT.test(ch)) tl++; }
    const textSide = tc >= 2 * tl ? 1 : tl >= 2 * tc ? -1 : 0;
    return s.replace(/\p{L}+/gu, w => {
      let c = 0, l = 0, oc = 0, ol = 0;
      for (const ch of w) {
        if (IS_CYR.test(ch)) { c++; if (!toL[ch]) oc++; } else if (IS_LAT.test(ch)) { l++; if (!toC[ch]) ol++; }
      }
      if (!c || !l) return w;
      const chars = [...w], alt = ocr ? chars.map((ch, i) => (OCR_ALT[ch] ? i : -1)).filter(i => i >= 0).slice(0, 3) : [];
      const make = mask => chars.map((ch, i) => { const k = alt.indexOf(i); return k >= 0 && (mask >> k) & 1 ? OCR_ALT[ch] : toC[ch] || ch; }).join('');
      const latin = () => { let out = ''; for (const ch of w) out += toL[ch] || ch; return out; };
      const known = () => { for (let mask = 0; mask < (1 << alt.length); mask++) { const v = make(mask); if (cyrKnown(v)) return v; } return null; };
      if (oc === ol) {   // only look-alikes: a known word decides, then the text around it
        const kc = known(); if (kc) return kc;
        const lw = latin(); if (FOODNAMES && FOODNAMES.has(lw.toLowerCase())) return lw;
      }
      const side = oc > ol ? 1 : ol > oc ? -1 : textSide || (c > l ? 1 : l > c ? -1 : 0);
      if (!side) return w;
      if (side < 0) return latin();
      return known() || make(0);
    });
  }
  function norm(s) {
    return latinE(fixScript(s)).toLowerCase().replace(/ß/g, 'ss').replace(/ё/g, 'е')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9а-я]+/g, ' ').trim();
  }
  const key = s => norm(s).replace(/ /g, '');
  const worst = (a, b) => (SEV[b] > SEV[a] ? b : a);
  const tr = (obj, lang) => (obj && (obj[lang] || obj.en)) || '';
  // Display names where the first synonym in the data is not the usual word (data from Open Food Facts).
  const ALLERGEN_LABEL = { bg: { milk: 'мляко' } };
  // Names missing in the Open Food Facts data (move into build_db.py later).
  const EXTRA_ALLERGEN_NAMES = {
    milk: ['краве масло', 'масло от краве мляко', 'сирене', 'кашкавал', 'извара', 'сметана',
      'мляко', 'млека', 'млечни протеини', 'млечен протеин', 'млечна мазнина', 'суроватка', 'суроватъчен протеин', 'лактоза', 'казеин', 'казеинат', 'йогурт', 'кисело мляко', 'масло (мляко)'],   // v2.68: Baileys label   // v2.35: Bulgarian cheese words (crackers label: "СИРЕНЕ на прах")
    'sesame-seeds': ['сусам', 'сусамово семе', 'сусамови семена'],
    // HU / CS / SK / SL word forms seen on labels that the data lists only in another form
    gluten: ['búzaliszt', 'pšeničná mouka', 'pšeničná múka', 'pšenična moka', 'pšeničný', 'pšeničná', 'pšenična', 'pšenični'],
    soybeans: ['szója', 'szójalecitin', 'sójový', 'sójová', 'sójový lecitin', 'sójový lecitín', 'sojin', 'sojin lecitin']
  };
  // v2.67 (user OK 30 Nov): names the data missed. Cheese, cream and fish names need no "milk"/"fish" word on an EU label,
  // and products in Austria often carry FR / IT / ES / NL / PL / HR / Nordic text. Short words that mean something else in
  // another language (ost, ser, sir, voi, room, creme, ovo, tun) are left out on purpose.
  // v2.74: the data now has the Open Food Facts allergen names in FR IT ES NL PL HR PT SR MK (tools/build_db.py, with its
  // ALLERGEN_SKIP list); the names it already has were taken out here. What is left: cheese names, Nordic, words OFF lacks.
  const MORE_ALLERGEN_NAMES = {
    milk: ['piimapulber', 'täispiimapulber', 'lõssipulber', 'vadak', 'vadakupulber', 'vadakuvalk', 'juust', 'juustupulber', 'hapukoor', 'kohupiim', 'sviests', 'siers', 'sūkalas', 'sūkalu', 'krējums', 'biezpiens', 'sūris', 'sūrio', 'išrūgos', 'grietinė', 'varškė',   // v3.26: ET / LV / LT label words
      'parmigiano', 'pecorino', 'feta', 'brie', 'halloumi', 'paneer', 'ghee', 'kefir', 'quark', 'curd', 'casein', 'caseinates', 'sodium caseinate',
      'skyr', 'schlagobers', 'obers', 'kaffeeobers', 'schmand', 'laits', 'fromages', 'caséinates', 'yoghourt', 'crème liquide', 'crème entière',
      'crème légère', 'matière grasse lactique', 'burro', 'formaggio', 'formaggi', 'caseina', 'caseinato', 'siero di latte', 'yogur', 'caseinato',
      'roomboter', 'slagroom', 'zure room', 'wei', 'weipoeder', 'weiproduct', 'weiproducten', 'mlekiem', 'serwatki', 'kazeina', 'kazeinian',
      'mliječni', 'sirutke', 'kazein', 'mjölk', 'mjölkpulver', 'skummjölkspulver', 'grädde', 'smör', 'vassle', 'vasslepulver', 'laktos', 'mælk',
      'mælkepulver', 'skummetmælkspulver', 'fløde', 'vallepulver', 'melkepulver', 'fløte', 'myse', 'mysepulver', 'smør', 'maito', 'maitojauhe',
      'kerma', 'juusto', 'herajauhe', 'laktoosi'],
    eggs: ['munapulber', 'munakollane', 'munavalge', 'olu pulveris', 'olas dzeltenums', 'kiaušinių milteliai',   // v3.26: ET / LV / LT label words
      'ovoproduits', 'tuorlo', 'albume', 'yema', 'eigeel', 'kippenei', 'kippeneieren', 'volei', 'żółtko', 'jajima', 'ägg', 'äggula', 'äggvita', 'æg',
      'æggeblomme', 'æggehvide', 'eggeplomme', 'eggehvite', 'kananmuna'],
    gluten: ['nisujahu', 'täisteranisujahu', 'nisutärklis', 'nisukliid', 'rukkijahu', 'täisterarukkijahu', 'odrajahu', 'odralinnased', 'kaerahelbed', 'kaerajahu', 'speltanisujahu', 'rudzu', 'rudzu milti', 'manų kruopos',   // v3.26: ET / LV / LT label words
      'oat', 'oatmeal', 'rolled oats', 'semolina', 'durum', 'durum wheat', 'couscous', 'malt extract', 'barley malt', 'malz', 'malzextrakt',
      'bulgur', 'seitan', 'paniermehl', 'semmelbrösel', 'кус-кус', 'кускус', 'булгур', 'сейтан', 'галета',   // v3.08 (wheat products)
      'avoine', 'farina di grano', 'grano tenero', 'grano duro', 'semola di grano duro', 'avena', 'zob', 'vete', 'vetemjöl', 'vetegluten',
      'vetestärkelse', 'hvede', 'hvedemel', 'hvete', 'hvetemel', 'råg', 'havre', 'vehnä', 'vehnäjauho', 'ruis', 'ohra', 'kaura'],
    nuts: ['pähkleid', 'sarapuupähkleid', 'mandleid', 'india pähkleid', 'kreeka pähkleid', 'lazdu rieksti', 'mandeles',   // v3.26: ET / LV / LT label words
      'шам фъстък', 'шам фъстъци', 'шамфъстък', 'шамфъстъци', 'кашу', 'бадеми', 'лешници', 'орехи', 'бразилски орех', 'бразилски ядки', 'индийски орех', 'макадамия',   // v2.84 Bulgarian
      'almond', 'hazelnut', 'walnut', 'pecans', 'brazil nut', 'macadamias', 'cashew nut', 'cashew nuts', 'noisette', 'amande', 'nocciola',
      'mandorla', 'noce', 'pistacchio', 'anacardi', 'avellana', 'almendra', 'anacardo', 'orzech', 'orzechów', 'nerkowca', 'hasselnöt',
      'hasselnötter', 'mandlar', 'mandler', 'valnöt', 'nötter', 'hasselnød', 'hasselnødder', 'nødder', 'nøtter', 'manteli', 'pähkinä', 'pähkinät'],
    peanuts: ['maapähkleid', 'maapähkel',   // v3.26: ET / LV / LT label words
      'maní', 'pindakaas', 'orzeszków ziemnych', 'jordnöt', 'jordnötter', 'jordnød', 'jordnødder', 'peanøtter', 'maapähkinä'],
    soybeans: ['sojat', 'sojaletsitiin', 'sojas lecitīns', 'sojų lecitinas', 'sojų',   // v3.26: ET / LV / LT label words
      'sojowej', 'soija', 'soijalesitiini'],
    fish: ['somon', 'macrou', 'hamsii', 'păstrăv',   // v3.27: RO label words (not "ton": FR "ton")
      'kalast', 'kalaõli', 'zivju', 'lasis', 'tuncis',   // v3.26: ET / LV / LT label words
      'хек', 'anchovy', 'anchovies', 'herring', 'pollock', 'hake', 'plaice', 'sprat', 'sprats', 'salmone', 'tonno', 'merluzzo', 'acciughe', 'alici',
      'sgombro', 'aringa', 'trota', 'bacalao', 'anchoas', 'caballa', 'arenque', 'trucha', 'merluza', 'zalm', 'tonijn', 'kabeljauw', 'ansjovis',
      'makreel', 'haring', 'forel', 'tuńczyk', 'dorsz', 'pstrąg', 'sardynki', 'riblji', 'bakalar', 'inćuni', 'srdela', 'srdele', 'haringa',
      'pastrva', 'fisk', 'lax', 'tonfisk', 'torsk', 'sill', 'makrill', 'sild', 'laks', 'makrel', 'ansjos', 'lohi', 'tonnikala', 'turska', 'silli',
      'silakka', 'anchova'],
    crustaceans: ['krevetid', 'koorikloomi', 'garneles', 'krevetės',   // v3.26: ET / LV / LT label words
      'prawns', 'shrimps', 'scampi', 'krill', 'langoustines', 'gamberi', 'gamberetti', 'granchio', 'aragosta', 'langostinos', 'camarones',
      'garnalen', 'garnaal', 'krab', 'kreeft', 'krewetki', 'škampi', 'rakovi', 'kozice', 'räkor', 'kräftdjur', 'krabba', 'rejer', 'reker',
      'katkarapu', 'katkaravut', 'äyriäiset', 'раци'],
    molluscs: ['molluskeid', 'rannakarbid', 'kalmaar', 'mīdijas', 'kalmāri', 'midijos', 'kalmarai',   // v3.26: ET / LV / LT label words
      'calamars', 'cozze', 'vongole', 'ostriche', 'calamari', 'seppia', 'polpo', 'calamares', 'pulpo', 'mosselen', 'oesters', 'inktvis', 'małże',
      'ostrygi', 'kalmary', 'dagnje', 'kamenice', 'lignje', 'hobotnica', 'školjke', 'mekušci', 'musslor', 'ostron', 'bläckfisk', 'blötdjur',
      'muslinger', 'østers', 'blæksprutte', 'bløddyr', 'simpukka', 'osteri', 'mustekala', 'nilviäiset',
      // v3.08: octopus, oyster sauce, snails; BG mussels (not "Austern" alone: "Austern - pilze" on a mushroom mix)
      'octopus', 'oktopus', 'austernsauce', 'austernsoße', 'oyster sauce', 'oysters', 'snails', 'escargots', 'weinbergschnecken', 'миди', 'мида', 'мидите'],
    celery: ['sellerit', 'sellerijuur',   // v3.26: ET / LV / LT label words
      'selder', 'knolselderij', 'selleri'],
    mustard: ['sinepit', 'sinepiseemned',   // v3.26: ET / LV / LT label words
      'musztarda', 'gorušica', 'senap', 'sennep', 'sinappi'],
    'sesame-seeds': ['seesamiseemneid', 'sezams', 'sezamai',   // v3.26: ET / LV / LT label words
      'seesami', 'tahini', 'tahin', 'tahina'],   // BG "тахан" is not always sesame ("слънчогледов тахан", "лешников тахан")
    lupin: ['lupino', 'lupiini'],
    'sulphur-dioxide-and-sulphites': ['sulfitid', 'sēra dioksīds', 'sulfīti', 'sieros dioksidas', 'sulfitai',   // v3.26: ET / LV / LT label words
      'sumporov dioksid', 'svaveldioxid', 'svovldioxid', 'rikkidioksidi']
  };
  // v2.67: æ ø œ are no accent marks: "mælk" -> "maelk", "smør" -> "smor", "œuf" -> "oeuf" (before norm, allergen check only)
  const lig = t => String(t || '').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE').replace(/[øØ]/g, 'o').replace(/ł/g, 'l').replace(/Ł/g, 'L');
  // Additive names seen on real labels but missing in the data. v2.74: the data now has the Open Food Facts additive names
  // in FR IT ES NL PL HR PT SR MK (tools/build_db.py); only names that the Open Food Facts lists do not have are left here.
  const EXTRA_ADDITIVE_NAMES = {
    e464: { bg: ['хипромелоза'] }, e551: { bg: ['силиконов диоксид', 'силициев двуокис'] },
    e306: { de: ['tocopherolhaltige extrakte', 'tocopherolhaltiger extrakt'] },   // v2.83 (HOLIE'S: without "stark")
    e160c: { de: ['paprikaextrakt', 'paprika-extrakt'] }, e326: { de: ['kaliumlactat'] },
    e331: { de: ['natriumcitrat'], bg: ['натриев цитрат'] }, e341: { de: ['calciumphosphat', 'calciumorthophosphat'] },
    e343: { de: ['magnesiumorthophosphat'] },
    e322: { hu: ['szójalecitin', 'napraforgó-lecitin'], de: ['sojalecithin', 'sojalecithine', 'sonnenblumenlecithin', 'sonnenblumenlecithine', 'rapslecithin', 'rapslecithine'], fr: ['lécithine de soja', 'lécithines de soja', 'lécithine de tournesol'], it: ['lecitina di soia', 'lecitina di girasole'], es: ['lecitina de soja', 'lecitina de girasol'], nl: ['sojalecithine', 'zonnebloemlecithine'], pl: ['lecytyna sojowa', 'lecytyna słonecznikowa'], hr: ['sojin lecitin'] },
    e415: { it: ['gomma xantana'], es: ['goma xantano'] },
    e410: { de: ['johannisbrotkernmehl'], fr: ['farine de graines de caroube'], it: ['farina di semi di carrube'], nl: ['johannesbroodpitmeel'], pl: ['mączka chleba świętojańskiego'] },
    e414: { hr: ['arapska guma'] }, e290: { de: ['kohlensäure'], nl: ['koolzuur'] }
  };
  // German compound words (v2.9): "Hartweizengrieß", "Vollmilchpulver", "Haselnusskerne" hold an allergen word inside.
  // [stem, words to skip (regex), mode]: 'in' = anywhere in a longer word (default), 'start' = word starts with it,
  // 'edge' = word starts or ends with it. Whole words are found by the normal names (with PLANT_BUTTER).
  // Measured on 342 German Open Food Facts products: missed allergens 95 -> 55, no new wrong finds.
  const ALLERGEN_STEMS = {
    gluten: [['weizen', 'buchweizen'], ['dinkel'], ['roggen'], ['gerste'], ['hafer'], ['grunkern'], ['emmer'], ['kamut'], ['einkorn'], ['triticale'],
      ['tarwe'], ['rogge'], ['hvete', 'bokhvete'], ['hvede', 'boghvede'], ['havre'], ['haver'], ['pszen'], ['psenic'], ['jeczmien'], ['owsian'], ['orkisz'], ['vehna'], ['kaura', 'blackaur'],
      // v2.75: Bulgarian word forms ("пшенични трици", "пшенична мая", "ръжено брашно", "ечемичен малц", "овесени ядки") were missed
      ['пшенич'], ['пшениц'], ['ръжен', '', 'start'], ['ечемик'], ['ечемичн'], ['ечемичен'], ['овес', '', 'start'], ['лимец']],   // "ръжен" not in "съоръжение"
    milk: [['milch', 'kokosmilch|mandelmilch|hafermilch|sojamilch|reismilch|cashewmilch|milchsaure'], ['sahne'], ['rahm'],
      ['butter', 'kakaobutter|cacaobutter|sheabutter|erdnussbutter|mandelbutter|nussbutter|kokosbutter|mangobutter'], ['molke'],
      ['kase', 'kasein'], ['kasein'], ['joghurt', 'sojajoghurt|kokosjoghurt|joghurtkultur'], ['quark'], ['laktose', 'laktosefrei'],
      ['lactose', 'lactosefrei'], ['topfen'],
      // v2.67: Austrian and foreign words
      ['jogurt', 'sojajogurt|kokosjogurt|jogurtkultur'], ['obers', '', 'end'], ['kefir'], ['caseinat'], ['kaseinat'], ['mozzarella'],
      ['melk', 'kokosmelk|amandelmelk|havermelk|sojamelk|rijstmelk|melkzuur|melkesyre|melkdistel|melkfett', 'edge'], ['mjolk', 'kokosmjolk|havremjolk|sojamjolk|mandelmjolk|rismjolk|mjolksyra'],
      ['maelk', 'kokosmaelk|havremaelk|sojamaelk|maelkesyre'], ['maito', 'kookosmaito|kauramaito|soijamaito|maitohappo|maitodext', 'edge'], ['mlecz'], ['mlek'], ['mlijec'], ['mlijek'],
      ['lattosi', 'galattos'], ['lactosa', 'galactos'], ['laktoz', 'galaktoz'], ['млечн'], ['мляк', 'кокосово|бадемово|овесено|соево|оризово'], ['суроватк']],
    soybeans: [['soja'], ['sojow'], ['soija'], ['соев'], ['соя', '', 'start']],   // v2.84: Bulgarian "соев лецитин", "соя"
    eggs: [['eigelb'], ['eiklar'], ['eidotter'], ['vollei'], ['huhnerei'], ['eipulver'], ['trockenei'], ['flussigei'], ['eier', '', 'start'],
      ['eigeel'], ['kippenei'], ['jajeczn'], ['jajk'], ['aggul'], ['aggvit'], ['aeggeblomme'], ['aeggehvide'], ['eggeplomme'], ['eggehvite'],
      ['яиц', '', 'start'], ['яич', '', 'start'], ['yolk']],   // v2.85: "chicken yolk" (salad labels); v2.84: "яйца", "яйчен прах", "яйчни жълтъци" (norm folds й to и)
    nuts: [['haselnuss'], ['mandel'], ['walnuss'], ['cashew'], ['pistazie'], ['pekannuss'], ['paranuss'], ['macadamia'], ['schalenfrucht'],
      ['hazelno'], ['walno'], ['pecanno'], ['hasselno'], ['valnot'], ['valnod'], ['nocciol'], ['avellan'], ['mandorl'], ['almendr'], ['amande'],
      ['pistach'], ['pistacj'], ['pistacij'], ['migdal'], ['orzech'], ['ljesnja'], ['noisette'], ['nodder', 'jordnodder|kokosnodder'], ['notter', 'peanotter|jordnotter|kokosnotter'], ['pahkina', 'maapahkina|kookospahkina'],
      ['лешни', '', 'start'], ['бадем', '', 'start'], ['орехов', '', 'start'], ['кашу', '', 'start'], ['пекан', '', 'start'], ['макадами', '', 'start'], ['шамфъст']],   // v2.84: "лешникова паста", "бадемово брашно"
    peanuts: [['erdnuss'], ['pinda'], ['arachid', 'arachidon|arachidic|arachidyl'], ['cacahu'], ['jordnot'], ['jordnod'], ['peanot'], ['maapahkina'], ['amendoim'], ['kikiriki'],
      ['фъстъч', '', 'start']],   // v2.84: "фъстъчена паста", "фъстъчено масло" (not "шам фъстък" = pistachio: a separate word)
    celery: [['sellerie'], ['selleri'], ['selder'], ['celeri'], ['целин', '', 'start']], mustard: [['senf', '', 'edge'], ['moutard'], ['mosterd'], ['senap'], ['sennep'], ['sinapp'], ['mostaz'], ['горчиц', '', 'start'],
      // v3.08 (BG pretzel, 8 Dec): "синапено семе", "горчично семе", "горчичен прах" (mustard seed / powder) were missed
      ['синап', '', 'start'], ['горчич', '', 'start']],
    'sesame-seeds': [['sesam'], ['sezam'], ['сусам', '', 'start']], lupin: [['lupine'], ['лупин', '', 'start']],
    fish: [['fisch', 'tintenfisch'], ['lachs', 'lachsschinken|lachsfarben|lachsrosa|flachs'], ['hering', 'anthering'], ['makrele'], ['forelle'], ['sardell'], ['sardin', 'sardinien|sardinia|sardegna'], ['kabeljau'],
      ['dorsch'], ['zander'], ['karpfen'], ['seehecht'], ['pangasius'], ['tilapia'], ['anchov'], ['ansjovis'], ['saumon'], ['zalm'], ['tonijn'], ['makreel'],
      ['tunczyk'], ['sardyn'], ['fisk', 'fiskal|fiskars', 'start'],
      // v3.08: BG fish words ("рибен сос", "рибно брашно", "сьомга", "скумрия" …); not "рибофлавин", "рибонуклеотиди"
      ['рибн', '', 'start'], ['рибен', '', 'start'], ['сьомг', '', 'start'], ['скумри', '', 'start'], ['треск', '', 'start'], ['сардин', '', 'start'],
      ['херинг', '', 'start'], ['пъстърв', '', 'start'], ['аншоа', '', 'start'], ['пангасиус', '', 'start'], ['тилапи', '', 'start'], ['шаран', '', 'start'],
      ['лаврак', '', 'start'], ['ципур', '', 'start'], ['сафрид', '', 'start'], ['минтаи', '', 'start']],
    crustaceans: [['garnele'], ['krabbe'], ['krebs'], ['hummer'], ['garnal'], ['crevett'], ['krewet'], ['gamber'], ['langost'], ['camaron'],
      ['скарид', '', 'start'], ['лангуст', '', 'start'], ['омар', '', 'start'], ['краб', '', 'start']],   // v3.08: BG
    molluscs: [['muschel'], ['tintenfisch'], ['kalmar'],
      ['калмар', '', 'start'], ['октопод', '', 'start'], ['охлюв', '', 'start'], ['стрид', '', 'start'], ['сепи', '', 'start'], ['миден', '', 'start']],   // v3.08: BG
    'sulphur-dioxide-and-sulphites': [['sulfit', 'ammon\\w*sulfit|sulfitlauge|sulfitzuckerkul|sulfitkaramel'], ['solfit'], ['sulfiet']]   // not the caramel colours E150b / E150d
  };
  const STEM_LIST = Object.entries(ALLERGEN_STEMS).flatMap(([id, list]) => list.map(([s, ex, mode]) => ({ id, s, ex: ex ? new RegExp(ex) : null, mode: mode || 'in' })));
  function stemAllergen(word) {
    for (const x of STEM_LIST) {
      if (word.length < x.s.length) continue;           // v2.68: the whole word counts too ("Sahne", "Rahm", "Molke" were missed)
      const ok = x.mode === 'start' ? word.startsWith(x.s) : x.mode === 'end' ? word.endsWith(x.s) : x.mode === 'edge' ? (word.startsWith(x.s) || word.endsWith(x.s)) : word.includes(x.s);
      if (ok && !(x.ex && x.ex.test(word))) return x;
    }
    return null;
  }
  // "May contain traces" (v2.9): the part of a label after these words lists traces, not ingredients.
  const TRACES_RE = /(kann\s+spuren|kann\s+[^.;]{0,40}?spuren|kann\s+(?=[^.;]{0,300}?\benthalten\b)|spuren\s+von|may\s*(?:also\s*)?c[oóòö0]ntain|traces\s+of|can\s+contain\s+traces|може\s*(?:също\s*)?да\s*с\S{0,3}ржа|следи\s+от|nyomokban|tartalmazhat|(?<!\p{L})(?:art|rt|t)?almazhat|m\S{1,2}[žz]e\s+(?:\S\s+)?obsahova[tťf]|mo\S{1,2}e\s*da\s*sadr|lahko\s+vsebuje|sledi|poate\s*con[tțţ]ine|urme\s+de|pu\S?\s+contenere|tracce\s+di|peut\s+contenir|traces?\s+(?:[ée]ventuelles?\s+|possibles?\s+)?(?:de|d['’]|du|des)(?=[\s\p{L}])|puede\s+contener|trazas\s+de|pode\s+conter|kan\s+sporen|sporen\s+van|kan\s+[^.;]{0,40}?bevatten|mo\S{1,2}e\s+zawiera|\S?ladowe\s+ilo|mo\S{1,2}e\s*sadr|tragove|kan\s+inneh\S{1,2}lla|kan\s+indeholde|kan\s+inneholde|sp\S{1,2}r\s+a[fv]\b|voi\s+sis\S+|saattaa\s+sis\S+|v\S?ib\s+sisaldada|var\s+satur\S*|gali\s+(?:b\S{1,2}ti|tur\S*))/iu;   // v3.26: + FI "saattaa sisältää", ET "võib sisaldada", LV "var saturēt", LT "gali būti / turėti"   // v2.35: + Romanian; v2.63: + Italian ("Può contenere", also read as "Puc"); v2.67: + FR ES PT NL PL HR Nordic FI; v3.16: "Může" read as "Muže" / "Müže" (cs sk), "može da sadrži" (hr sr), as the app's list rules; v3.17 (gold 1000): a missing space ("Можеда съдържа", "Možesadržavati", "POATECONTINE"), "MAY CÓNTAIN", "Möže obsahovaf", a stray letter ("Müže X obsahovat"), "tartalmazhat" read without its start ("almazhat") and "Може също да съдържа" (may also contain)
  // v2.51: words split off "Lycopene (synthetic, tomato, …)" in the data are no names of E160d ("tomato powder" is no colour)
  const BAD_ADDITIVE_NAMES = new Set(['tomato', 'synthetic']);
  const additiveNames = (a, lang) => (a.n[lang] || []).concat((EXTRA_ADDITIVE_NAMES[a.e] || {})[lang] || []).filter(n => !BAD_ADDITIVE_NAMES.has(String(n).trim().toLowerCase()));
  // Plant fats called "butter" are not milk: "cocoa butter" -> "cocoa" before the allergen check.
  const PLANT_BUTTER = / (cocoa|cacao|shea|mango|kokum|illipe|sal|peanut|almond|cashew|hazelnut|nut|seed) butter(?= )/g;
  // v2.67: the same in other languages, plant "milks", coconut, nutmeg and buckwheat: "lait de coco", "burro di cacao",
  // "masło kakaowe", "noix de coco", "noce moscata", "blé noir" -> only the plant word is left for the allergen check.
  const PLANT_W = '(?:coco|cocco|coconut|kokos\\w*|amandes?|mandorl[ae]|almendras?|almond|amendoa|soja|soia|soy|soya|sojow\\w*|riz|riso|arroz|rice|ryzow\\w*|' +
    'avoine|avena|aveia|oat|owsian\\w*|migdalow\\w*|cacao|cacau|kakao\\w*|karite|shea|cacahuetes?|arachides?|arachidi|noisettes?|nocciol[ae]|mani)';
  const NOT_ALLERGEN = [
    [new RegExp(' (?:lait|latte|leche|leite|beurre|burro|manteca|mantequilla|manteiga) (?:de|di|d|du|a base de) (?=' + PLANT_W + ' )', 'g'), ' '],
    [/ (?:mleko|mleczko|maslo|napoj) (?=(?:kokosow|owsian|sojow|migdalow|ryzow|kakaow)\w* )/g, ' '],
    [/ (coconut|almond|oat|rice|soy|soya|cashew|kokosov\w*|zobeno|sojino|bademovo|rizino|кокосово|бадемово|овесено|соево|оризово) (?:milk|drink|mlijeko|napitak|мляко|напитка)(?= )/g, ' $1'],
    [/ (kakao|cacao) (?:maslac|maslo|boter|smor)(?= )/g, ' $1'],
    [/ (?:noix|noci|noce|nuez|noz) (?:(?:de|di|du) )?(coco|cocco|muscade|moscata|moscada)(?= )/g, ' $1'],
    [/ orzech kokosowy(?= )/g, ' kokos'], [/ ble noir(?= )/g, ' sarrasin'], [/ trigo sarraceno(?= )/g, ' sarraceno'],
    // v2.75: Bulgarian "ядки" = nuts, but "овесени ядки" = oat flakes, "тиквени / слънчогледови ядки" = seeds, "кедрови ядки" = pine nuts (no EU nut)
    [/ (овесени|слънчогледови|тиквени|ленени|конопени|кедрови|пиниеви) ядки(?= )/g, ' $1']
  ];
  const plantOnly = t => NOT_ALLERGEN.reduce((x, [re, to]) => x.replace(re, to), t.replace(PLANT_BUTTER, ' $1'));
  // v2.67: the rewrites work inside one name: "(sugar, soy, milk powder)" must not become "soy milk powder" -> "soy powder"
  const allergenText = raw => ' ' + String(raw || '').split(/[,;:()[\]{}]/).map(p => plantOnly(' ' + norm(lig(p)) + ' ')).join('|') + ' ';
  // v2.75: "free from" words in the label languages (after norm: no accents, lower case). Before the allergen word:
  // "senza glutine", "ne contient pas de lait", "nie zawiera mleka"; after it: "gluten free", "gluten frei", "gluten mentes".
  const NEG_BEFORE = new RegExp('(?:^| )(?:senza|sans|sin|sem|bez|brez|без|ohne|without|zonder|fara|no|free from|frei von|does not contain|not manufactured with|manufactured without|made without|' +
    'do not contain|contains no|non contiene|no contiene|nao contem|ne contient pas(?: de| d)?|nie zawiera|ne sadrzi|не съдържа|не садржи|' +
    'be(?= (?:glitimo|laktozes|pieno|kiausiniu|riesutu|zemes riesutu|soju|sezamo|garstyciu|salieru) )|utan|uden|ilma|ei sisalla|ei sisalda|nesatur|' +   // v3.26: LT "be glitimo" (only before a Lithuanian allergen word: English "can be egg" stays egg), SV "utan", DA "uden", ET "ilma", FI / ET "ei sisällä / sisalda", LV "nesatur"
    'не содржи|nu contine|neobsahuje|ne vsebuje|bevat geen|enthalt keine?n?) (?=[^ |])', 'g');
  const NEG_AFTER = /^ (?:free|frei|vrij|mentes|nem tartalmaz|vaba)(?= )/;   // v3.26: ET "gluteeni vaba" (not "fri": "Haselnüsse. FRI Biscuits" on a FR/IT label)
  const NEG_CONJ = new Set(['and', 'und', 'e', 'et', 'y', 'i', 'и', 'a', 'es', 'en', 'oraz', 'si', 'ili', 'or', 'oder', 'o', 'ou', 'nor', 'или']);
  const LACTOSE_RE = /^(?:lact|lakt|latto|лакт)/;   // lactose-free is not milk-free: "burro senza lattosio" is still milk
  const FREE_END_RE = /(?:frei|free|vrij|mentes)$/;
  function negatedSpans(s) {
    const out = [];
    for (const m of s.matchAll(NEG_BEFORE)) {
      let p = m.index + m[0].length - 1;   // the space before the next word
      for (;;) {   // allergen word, then "and" + allergen word, ...
        const hit = allergenNames.find(([t]) => s.startsWith(' ' + t + ' ', p));
        if (!hit || LACTOSE_RE.test(hit[0])) break;
        out.push([p + 1, p + 1 + hit[0].length]);
        p += 1 + hit[0].length;
        const nx = s.slice(p + 1).split(' ')[0];
        if (!NEG_CONJ.has(nx)) break;
        p += 1 + nx.length;
      }
    }
    if (/ (?:free|frei|vrij|mentes|nem tartalmaz|vaba) /.test(s)) {
      for (const [t] of allergenNames) {
        if (LACTOSE_RE.test(t)) continue;
        for (let j = s.indexOf(' ' + t + ' '); j >= 0; j = s.indexOf(' ' + t + ' ', j + 1)) if (NEG_AFTER.test(s.slice(j + t.length + 1))) out.push([j + 1, j + 1 + t.length]);
      }
    }
    return out;
  }
  // Fragrance that the EU list does not mark (move into build_db.py later):
  // essential oils (leaf, flower, peel, bark, root, wood … oil with a fragrance function) and fragrance words on labels.
  const ESSENTIAL_OIL = /\b(LEAF|LEAVES|FLOWER|PEEL|HERB|BARK|ROOT|WOOD|NEEDLE|TWIG|BUD|RESIN|GUM|RHIZOME|STEM|PLANT|TIP|CONE|BRANCH)\b[^,]*\bOIL$/;
  const FATTY_OIL = /\b(SEED|KERNEL|NUT|FRUIT|GERM|BUTTER|BRAN|SPROUT|PULP)\b/;
  const FRAG_FREE = /(^| )(frei|free|ohne|without|без|no|fara|bez|senza|sans|sin|zonder|uten|nincs)( |$)|frei$|free$/;   // v2.47: + RO/HR/CS/IT/FR/ES/NL/NO/HU
  const FRAG_WORDS = new RegExp('(^| )(' + [
    'fragrance', 'fragrances', 'perfume', 'parfum', 'natural fragrance', 'masking fragrance', 'essential oil', 'essential oils',
    'duftstoff', 'duftstoffe', 'parfum', 'atherisches ol', 'atherische ol', 'atherische ole', 'atherischen ole', 'parfumol', 'parfumole',
    'парфюм', 'парфюмна композиция', 'парфюмни композиции', 'аромат', 'ароматизант', 'ароматизатор', 'ароматизатори',
    'етерично масло', 'етерични масла'
  ].join('|') + ')( |$)');
  const PLANT_OIL_WORDS = /(^| )(lavendel|lavendin|zitronen|zitrus|orangen|bergamott|bergamotte|rosmarin|teebaum|pfefferminz|minz|eukalyptus|rosen|ylang ylang|lemongras|patschuli|sandelholz|zedernholz|kamillen|neroli|geranien)ol(e)?( |$)|(^| )(lavender|lemon|orange|bergamot|rosemary|tea tree|peppermint|mint|eucalyptus|rose|ylang ylang|lemongrass|patchouli|sandalwood|cedarwood|chamomile|neroli|geranium) oil( |$)|(^| )(лавандулово|лимоново|портокалово|бергамотово|розмариново|ментово|евкалиптово|розово|иланг иланг|пачули|сандалово|кедрово|лайково) масло( |$)|(^| )масло от (лавандула|лимон|портокал|бергамот|розмарин|чаено дърво|мента|евкалипт|роза|иланг иланг|пачули|сандалово дърво|лайка)( |$)/;
  // Older INCI names seen on labels (move into build_db.py later)
  // v2.19: German names of common ingredients (label text in German -> the INCI name the data knows)
  const DE_COS_ALIASES = { 'NATRIUMCHLORID': 'SODIUM CHLORIDE', 'NATRIUMHYDROXID': 'SODIUM HYDROXIDE', 'KALIUMHYDROXID': 'POTASSIUM HYDROXIDE', 'NATRIUMSULFAT': 'SODIUM SULFATE', 'KALIUMSORBAT': 'POTASSIUM SORBATE', 'NATRIUMBENZOAT': 'SODIUM BENZOATE', 'NATRIUMCITRAT': 'SODIUM CITRATE', 'NATRIUMCARBONAT': 'SODIUM CARBONATE', 'NATRIUMHYDROGENCARBONAT': 'SODIUM BICARBONATE', 'NATRIUMLACTAT': 'SODIUM LACTATE', 'NATRIUMSALICYLAT': 'SODIUM SALICYLATE', 'MAGNESIUMSULFAT': 'MAGNESIUM SULFATE', 'CALCIUMCARBONAT': 'CALCIUM CARBONATE', 'KALIUMCHLORID': 'POTASSIUM CHLORIDE', 'ZINKOXID': 'ZINC OXIDE', 'TITANDIOXID': 'TITANIUM DIOXIDE', 'SALZSÄURE': 'HYDROCHLORIC ACID', 'ZITRONENSÄURE': 'CITRIC ACID', 'MILCHSÄURE': 'LACTIC ACID', 'BENZOESÄURE': 'BENZOIC ACID', 'SORBINSÄURE': 'SORBIC ACID', 'SALICYLSÄURE': 'SALICYLIC ACID', 'ASCORBINSÄURE': 'ASCORBIC ACID', 'ESSIGSÄURE': 'ACETIC ACID', 'STEARINSÄURE': 'STEARIC ACID', 'PALMITINSÄURE': 'PALMITIC ACID', 'ÖLSÄURE': 'OLEIC ACID', 'HYALURONSÄURE': 'HYALURONIC ACID', 'PHOSPHORSÄURE': 'PHOSPHORIC ACID', 'GLYCOLSÄURE': 'GLYCOLIC ACID', 'GEREINIGTES WASSER': 'AQUA', 'GLYCEROL': 'GLYCERIN', 'ETHANOL': 'ALCOHOL', 'ALKOHOL': 'ALCOHOL', 'ISOPROPANOL': 'ISOPROPYL ALCOHOL', 'PROPYLENGLYKOL': 'PROPYLENE GLYCOL', 'BUTYLENGLYKOL': 'BUTYLENE GLYCOL', 'PARAFFINÖL': 'PARAFFINUM LIQUIDUM', 'VASELIN': 'PETROLATUM', 'HARNSTOFF': 'UREA', 'VITAMIN E': 'TOCOPHEROL', 'VITAMIN C': 'ASCORBIC ACID', 'KOFFEIN': 'CAFFEINE', 'CAMPHER': 'CAMPHOR', 'BENZYLALKOHOL': 'BENZYL ALCOHOL', 'CETYLALKOHOL': 'CETYL ALCOHOL', 'CETYLSTEARYLALKOHOL': 'CETEARYL ALCOHOL', 'STEARYLALKOHOL': 'STEARYL ALCOHOL', 'DIMETICON': 'DIMETHICONE', 'KOKOSÖL': 'COCOS NUCIFERA OIL', 'SONNENBLUMENÖL': 'HELIANTHUS ANNUUS SEED OIL', 'JOJOBAÖL': 'SIMMONDSIA CHINENSIS SEED OIL', 'SHEABUTTER': 'BUTYROSPERMUM PARKII BUTTER', 'NATRIUMLAURYLSULFAT': 'SODIUM LAURYL SULFATE', 'NATRIUMLAURETHSULFAT': 'SODIUM LAURETH SULFATE', 'COCAMIDOPROPYLBETAIN': 'COCAMIDOPROPYL BETAINE', 'KETOCONAZOL': 'KETOCONAZOLE', 'LIMONEN': 'LIMONENE', 'CUMARIN': 'COUMARIN', 'CITRONELLOL': 'CITRONELLOL', 'MACROGOLGLYCEROLCOCOATE': 'PEG-7 GLYCERYL COCOATE', };
  // v2.47: German medicine labels (Ph.Eur. names, e.g. a ketoconazole shampoo) and food colour E-numbers on cosmetics
  const PHEUR_COS_ALIASES = {
    'DODECYLPOLY(OXYETHYLEN)-2-HYDROGENSULFAT, NATRIUMSALZ': 'SODIUM LAURETH SULFATE', 'DODECYLPOLY(OXYETHYLEN)-2-HYDROGENSULFAT': 'SODIUM LAURETH SULFATE',
    'NATRIUMDODECYLPOLY(OXYETHYLEN)-2-HYDROGENSULFAT': 'SODIUM LAURETH SULFATE', 'NATRIUMDODECYLSULFAT': 'SODIUM LAURYL SULFATE',
    'DODECYLPOLY(OXYETHYLEN)-3-HYDROGENSULFOSUCCINAT, DINATRIUMSALZ': 'DISODIUM LAURETH SULFOSUCCINATE', 'DINATRIUMDODECYLPOLY(OXYETHYLEN)-3-HYDROGENSULFOSUCCINAT': 'DISODIUM LAURETH SULFOSUCCINATE', 'DODECYLPOLY(OXYETHYLEN)-3-HYDROGENSULFOSUCCINAT': 'DISODIUM LAURETH SULFOSUCCINATE',
    'POLY(OXYETHYLEN)-120-METHYL(D-GLUCOPYRANOSID)DIOLEAT': 'PEG-120 METHYL GLUCOSE DIOLEATE', 'MACROGOLGLYCEROLCOCOATE': 'PEG-7 GLYCERYL COCOATE',
    "1,1'-METHYLENBIS[3-(3-HYDROXYMETHYL-2,5-DIOXOIMIDAZOLIDIN-4-YL)HARNSTOFF]": 'IMIDAZOLIDINYL UREA',
    'N,N-BIS(2-HYDROXYETHYL)COCOSFETTSÄUREAMID': 'COCAMIDE DEA', 'COCOSFETTSÄUREDIETHANOLAMID': 'COCAMIDE DEA',
    'WOLLWACHS': 'LANOLIN', 'WOLLWACHSALKOHOLE': 'LANOLIN ALCOHOL', 'ARACHIDIS OLEUM': 'ARACHIS HYPOGAEA OIL', 'ARACHIDIS OLEUM RAFFINATUM': 'ARACHIS HYPOGAEA OIL',   // v2.50: medicine labels
    'ERDNUSSÖL': 'ARACHIS HYPOGAEA OIL', 'RAFFINIERTES ERDNUSSÖL': 'ARACHIS HYPOGAEA OIL', 'SOJAÖL': 'GLYCINE SOJA OIL', 'SESAMÖL': 'SESAMUM INDICUM SEED OIL', 'DEXPANTHENOL': 'PANTHENOL',
    'CITRONENSÄURE': 'CITRIC ACID', 'NATRIUMEDETAT': 'DISODIUM EDTA', 'DINATRIUMEDETAT': 'DISODIUM EDTA', 'POLYSORBAT 80': 'POLYSORBATE 80',
    'BUTYLHYDROXYTOLUOL': 'BHT', 'METHYL-4-HYDROXYBENZOAT': 'METHYLPARABEN', 'PROPYL-4-HYDROXYBENZOAT': 'PROPYLPARABEN',
    'HOCHDISPERSES SILICIUMDIOXID': 'SILICA', 'WEISSES VASELIN': 'PETROLATUM', 'DICKFLÜSSIGES PARAFFIN': 'PARAFFINUM LIQUIDUM',
    'DÜNNFLÜSSIGES PARAFFIN': 'PARAFFINUM LIQUIDUM', 'XANTHANGUMMI': 'XANTHAN GUM', 'TROMETAMOL': 'TROMETHAMINE', 'TOCOPHEROLACETAT': 'TOCOPHERYL ACETATE',
    'PONCEAU 4R': 'CI 16255', 'E102': 'CI 19140', 'E104': 'CI 47005', 'E110': 'CI 15985', 'E120': 'CI 75470', 'E122': 'CI 14720', 'E124': 'CI 16255',
    'E127': 'CI 45430', 'E129': 'CI 16035', 'E131': 'CI 42051', 'E132': 'CI 73015', 'E133': 'CI 42090', 'E141': 'CI 75810', 'E151': 'CI 28440',
    'E153': 'CI 77266', 'E160A': 'CI 75130', 'E171': 'CI 77891', 'E172': 'CI 77491'
  };
  // v2.71 (user 30 Nov, chose "Cosmetics name check"): the most frequent names the app did not know in the offline pack's
  // 3,442 cosmetics (Open Beauty Facts): Italian and German label names and other spellings of INCI names (no typos: the
  // guesser handles those; "Duftstoffe" stays a fragrance word, see isFragranceWord).
  const MORE_COS_ALIASES = {
    'ACQUA': 'AQUA', 'PROFUMO': 'PARFUM', 'GLICERINA': 'GLYCERIN', 'GLICERINA VEGETALE': 'GLYCERIN', 'ACIDO CITRICO': 'CITRIC ACID', 'TOCOFEROLO': 'TOCOPHEROL',
    'BENZOATO DI SODIO': 'SODIUM BENZOATE', 'LINALOLO': 'LINALOOL', 'ALCOL BENZILICO': 'BENZYL ALCOHOL', 'FENOSSIETANOLO': 'PHENOXYETHANOL',
    'SORBATO DI POTASSIO': 'POTASSIUM SORBATE', 'DIMETICONE': 'DIMETHICONE', 'CLORURO DI SODIO': 'SODIUM CHLORIDE', 'IDROSSIDO DI SODIO': 'SODIUM HYDROXIDE',
    'ALCOL CETEARILICO': 'CETEARYL ALCOHOL', 'ALCOL CETILICO': 'CETYL ALCOHOL', 'COCAMIDOPROPIL BETAINA': 'COCAMIDOPROPYL BETAINE',
    'SODIO LAURETH SOLFATO': 'SODIUM LAURETH SULFATE', 'SODIO LAURIL SOLFATO': 'SODIUM LAURYL SULFATE', 'ACIDO LATTICO': 'LACTIC ACID',
    'IALURONATO DI SODIO': 'SODIUM HYALURONATE', 'ACIDO IALURONICO': 'HYALURONIC ACID', 'SILICE': 'SILICA', 'BURRO DI KARITÉ': 'BUTYROSPERMUM PARKII BUTTER',
    'TRIGLICERIDE CAPRILICO/CAPRICO': 'CAPRYLIC/CAPRIC TRIGLYCERIDE', 'GLICERIL STEARATO': 'GLYCERYL STEARATE', 'POLISORBATO 20': 'POLYSORBATE 20',
    'POLISORBATO 80': 'POLYSORBATE 80', 'LECITINA': 'LECITHIN', 'DISODIO EDTA': 'DISODIUM EDTA', 'CLORURO DI CETRIMONIO': 'CETRIMONIUM CHLORIDE',
    'BENZIL SALICILATO': 'BENZYL SALICYLATE', 'ESIL CINNAMALE': 'HEXYL CINNAMAL', 'CITRONELLOLO': 'CITRONELLOL', 'GERANIOLO': 'GERANIOL',
    'PANTENOLO': 'PANTHENOL', 'GLICOLE PROPILENICO': 'PROPYLENE GLYCOL', 'CAPRILIL GLICOLE': 'CAPRYLYL GLYCOL', 'ETILESILGLICERINA': 'ETHYLHEXYLGLYCERIN',
    'OLIO DI COCCO': 'COCOS NUCIFERA OIL', 'OLIO DI SEMI DI GIRASOLE': 'HELIANTHUS ANNUUS SEED OIL', 'OLIO DI MANDORLE DOLCI': 'PRUNUS AMYGDALUS DULCIS OIL',
    'GOMMA XANTANA': 'XANTHAN GUM', 'ACIDO SALICILICO': 'SALICYLIC ACID', 'BIOSSIDO DI TITANIO': 'TITANIUM DIOXIDE', 'OSSIDO DI ZINCO': 'ZINC OXIDE',
    'PARFÜM': 'PARFUM', 'GLYZERIN': 'GLYCERIN', 'GLYCERINE': 'GLYCERIN', 'PFLANZLICHES GLYCERIN': 'GLYCERIN',
    'XANTHAN': 'XANTHAN GUM', 'D-PANTHENOL': 'PANTHENOL', 'D-LIMONENE': 'LIMONENE', 'NATRIUMFLUORID': 'SODIUM FLUORIDE', 'PENTYLENGLYKOL': 'PENTYLENE GLYCOL',
    'LEVULINSÄURE': 'LEVULINIC ACID', 'MEERSALZ': 'MARIS SAL', 'COCONUT OIL': 'COCOS NUCIFERA OIL', 'CASTOR OIL': 'RICINUS COMMUNIS SEED OIL',
    'ALUMINIUM CHLOROHYDRATE': 'ALUMINUM CHLOROHYDRATE', 'ALUMINIUM SESQUICHLOROHYDRATE': 'ALUMINUM SESQUICHLOROHYDRATE', 'ALUMINIUM HYDROXIDE': 'ALUMINUM HYDROXIDE',
    'HYDROLYSED KERATIN': 'HYDROLYZED KERATIN', 'LYSINE HCI': 'LYSINE HCL'
  };
  const EXTRA_COS_ALIASES = { ...DE_COS_ALIASES, ...PHEUR_COS_ALIASES, ...MORE_COS_ALIASES, 'CITRUS BERGAMIA PEEL OIL': 'CITRUS AURANTIUM BERGAMIA PEEL OIL', 'CITRUS BERGAMIA FRUIT OIL': 'CITRUS AURANTIUM BERGAMIA FRUIT OIL' };
  const isFragranceWord = seg => { const n = norm(seg); return !FRAG_FREE.test(n) && (FRAG_WORDS.test(n) || PLANT_OIL_WORDS.test(n)); };
  const allergenName = (al, lang) => (ALLERGEN_LABEL[lang] && ALLERGEN_LABEL[lang][al.id]) || (al.n[lang] || al.n.en)[0];

  async function load(base, fetchFn) {
    const get = fetchFn || (async u => (await fetch(u)).json());
    [META, COS, FOOD] = await Promise.all(['db-meta.json', 'db-cosmetics.json', 'db-food.json'].map(f => get(base + f)));
    // v2.50: EU list of medicine fillers with a known effect (EMA). Optional: without it the app works as before.
    try {
      EMA = await get(base + 'ema-excipients.json');
      for (const it of EMA.items) it.rx = new RegExp('(^|[^\\p{L}\\p{N}])(?:' + it.re + ')(?![\\p{L}\\p{N}])', 'iu');
    } catch (e) { EMA = null; }
    cosIndex = new Map();
    const fragFn = new Set(META.functions.map((f, i) => (/^(Fragrance|Perfuming)$/.test(f.en) ? i : -1)).filter(i => i >= 0));
    for (const it of COS.items) {
      const fl = it[3] || '';
      if (!fl.includes('f') && / OIL$/.test(it[0]) && ESSENTIAL_OIL.test(it[0]) && !FATTY_OIL.test(it[0]) && (it[1] || []).some(i => fragFn.has(i))) {
        while (it.length < 4) it.push(it.length === 2 ? 'n' : '');
        it[3] = fl + 'f';
      }
      const k = key(it[0]);
      if (!cosIndex.has(k) || (it[3] || '').includes('o') === false) cosIndex.set(k, it);
    }
    for (const [alias, inci] of Object.entries(Object.assign({}, COS.aliases, EXTRA_COS_ALIASES))) {
      const k = key(alias), target = cosIndex.get(key(inci));
      if (target && !cosIndex.has(k)) cosIndex.set(k, target);
    }
    eIndex = new Map(FOOD.additives.map(a => [a.e, a]));
    foodNames = [];
    for (const a of FOOD.additives) {
      for (const lang of new Set(Object.keys(a.n).concat(Object.keys(EXTRA_ADDITIVE_NAMES[a.e] || {})))) {   // the data's languages + v2.69 extra ones
        for (const n of additiveNames(a, lang)) {
          const t = norm(n);
          if (t.length >= 4) foodNames.push([t, a]);
        }
      }
    }
    foodNames.sort((x, y) => y[0].length - x[0].length);
    allergenNames = [];
    for (const al of FOOD.allergens) {
      const extra = (EXTRA_ALLERGEN_NAMES[al.id] || []).concat(MORE_ALLERGEN_NAMES[al.id] || []);
      for (const n of [...Object.values(al.n).flat(), ...extra]) {
        const t = norm(lig(n));
        if (t.length >= 3) allergenNames.push([t, al]);
      }
    }
    allergenNames.sort((x, y) => y[0].length - x[0].length);
    // v2.21: plain food names in many languages (Open Food Facts, ODbL). Optional: without the file the app works as before.
    try { const nf = await get(base + 'names-food.json'); FOODNAMES = new Set((nf && nf.names) || []); } catch (e) { FOODNAMES = null; }
    SHORT_FOOD_N = new Set(SHORT_FOOD.map(norm));
    if (FOODNAMES) for (const w of SHORT_FOOD_N) FOODNAMES.add(w);
    return { version: META.version, cosmetics: COS.items.length, additives: FOOD.additives.length, foodNames: FOODNAMES ? FOODNAMES.size : 0 };
  }
  // v3.05: a percent with the word that says what it is ("Vollmilch 3,5 % Fett", "Schokolade 12 % Kakao", "мляко 3,6 % масленост")
  // is no part of the name: the name is the words before it. Same words as PCT_AFTER_NO in app.js (only those that fit a food name).
  const PCT_OF = /\d+[.,]?\d*\s*%\s+(?:fett(?:gehalt|anteil|stufe)?|milchfett|fat|kakao(?:anteil|gehalt|bestandteile|trockenmasse)?|cocoa|protein|eiwei(?:ß|ss)(?:gehalt)?|frucht(?:anteil|gehalt)?|fruit|trockenmasse|trockensubstanz|масленост|мазнини?|протеини?)(?!\p{L})/giu;
  // Is this label name a plain food ingredient the app knows ("Weizenmehl (45 %)", "Манитол")?
  function knownFood(seg) {
    if (!FOODNAMES) return false;
    if (vegFatNote(seg)) return true;   // v3.29: the chocolate statement
    // v2.83 (Sprite): "Zitronen- und Limettenaromen" = Zitronenaromen + Limettenaromen: both known -> known
    const sh = String(seg || '').match(/^(.*?)(\p{L}{3,})-\s+(?:und|oder|and|or|и|или|e|et|y)\s+(\p{L}{4,})(.*)$/u);
    if (sh && knownFood(sh[1] + sh[3] + sh[4]))
      for (let i = 1; i <= sh[3].length - 4; i++) if (knownFood(sh[1] + sh[2] + sh[3].slice(i) + sh[4])) return true;
    let s0 = String(seg || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    const s1 = s0.replace(PCT_OF, ' '); if (/\p{L}{3}/u.test(s1)) s0 = s1;   // v3.05: "Vollmilch 3,5 % Fett" = Vollmilch
    const base = norm(s0.replace(/\d+[.,]?\d*\s*%/g, ' '));
    if (VIT_CODE.test(base)) return true;   // v2.73: "Vitamin C, B6, B12" -> "B6" alone is a vitamin
    if ((base.length >= 4 || SHORT_FOOD_N.has(base)) && (FOODNAMES.has(base) || knownCore(base) || VIT_NAME.test(base) || knownForm(seg))) return true;
    const at = atName(base);   // v3.08: Austrian names
    return at !== base && (FOODNAMES.has(at) || knownCore(at));
  }
  // v3.08 (Felix ketchup "Rote Rüben Saftkonzentrat", user 8 Dec: "add Austrian names like Rote Rüben"): Austrian food words are
  // read as the German ones they stand for, also at the start of a joined word ("Paradeismark" = Tomatenmark). Written as after
  // norm(). It only marks a name as known; allergens in these words are found by ALLERGEN_STEMS (Topfen, Obers …).
  const AT_DE = [['rote ruben', 'rote bete'], ['rote rube', 'rote bete'], ['gelbe ruben', 'karotten'], ['paradeiser', 'tomaten'], ['paradeis', 'tomaten'],
    ['erdapfel', 'kartoffel'], ['karfiol', 'blumenkohl'], ['marillen', 'aprikosen'], ['marille', 'aprikose'], ['ribiseln', 'johannisbeeren'], ['ribisel', 'johannisbeer'],
    ['fisolen', 'grune bohnen'], ['kren', 'meerrettich', 1], ['kukuruz', 'mais'], ['melanzani', 'auberginen'], ['zwetschken', 'pflaumen'], ['zwetschke', 'pflaume'],
    ['topfen', 'quark'], ['schlagobers', 'schlagsahne'], ['kaffeeobers', 'kaffeesahne'], ['obers', 'sahne', 1], ['staubzucker', 'puderzucker'],
    ['semmelbrosel', 'paniermehl'], ['vogerlsalat', 'feldsalat'], ['kohlsprossen', 'rosenkohl'], ['eierschwammerl', 'pfifferlinge'], ['schwammerl', 'pilze'],
    ['weichseln', 'sauerkirschen'], ['weichsel', 'sauerkirsch'], ['faschiertes', 'hackfleisch'], ['rindsuppe', 'rinderbruhe'], ['grammeln', 'grieben'],
    ['powidl', 'pflaumenmus'], ['maroni', 'esskastanien'], ['germ', 'hefe', 1]];   // 1 = the whole word only
  function atName(b) {
    let out = ' ' + b + ' ';
    for (const [at, de, whole] of AT_DE) {
      if (!out.includes(' ' + at.split(' ')[0])) continue;
      out = out.split(' ' + at + ' ').join(' ' + de + ' ');
      if (!whole) out = out.replace(new RegExp(' ' + at + '([a-z]{3,})', 'g'), (m, rest) => ' ' + de + (at.includes(' ') ? ' ' : '') + rest);
    }
    return out.trim();
  }
  // v2.68 (user 30 Nov: "Цинков цитрат, магнезиев л-аспартат дихидрат, вит Б6" were "not recognised"): a vitamin by its
  // letter ("вит Б6", "Vit. B12", "витамин D3") and a mineral form ("Zinkcitrat", "магнезиев л-аспартат дихидрат"), with
  // "dihydrate" / "дихидрат" / "wasserfrei" around it. Whether the form is on the EU list is checkSupplementForms' job.
  const VIT_NAME = /^(?:vitamin[ae]?|vit|витамин[иа]?|вит) (?:a|b ?\d{1,2}|c|d ?\d?|e|k ?\d?|h|а|б ?\d{1,2}|ц|д ?\d?|е|к ?\d?)$/;
  const VIT_CODE = /^(?:b ?(?:1|2|3|5|6|7|9|12)|d ?[23]|k ?[12]|б ?(?:1|2|3|5|6|7|9|12)|д ?[23]|к ?[12])$/;   // v2.73: the code alone
  const HYDRATE_N = /(?:^| )(?:(?:mono|di|tri|tetra|penta|hexa|hepta|semi|hemi|моно|ди|три|тетра|хекса|хепта)?(?:hydrat|hydrate|хидрат)|wasserfrei|anhydrous|безводен|l|л)(?= |$)/g;
  function knownForm(seg) {
    const t = String(seg || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\d+[.,]?\d*\s*%/g, ' ').trim();
    for (const f of FORM_RX) {
      f.rx.lastIndex = 0;
      const m = f.rx.exec(t);
      if (!m) continue;
      const an = Object.keys(ANION).find(k => new RegExp('^(?:' + ANION[k] + ')$', 'iu').test(m[2]));
      if (!an) continue;   // a form not on the EU list is still a known name: checkSupplementForms names it
      if (!norm(t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(HYDRATE_N, ' ').trim()) return true;
    }
    return false;
  }
  // v2.66: a known name with label words around it ("getrocknete Feigen", "Kräuter aus biologischer Landwirtschaft"), or a
  // joined word that ends in a known name ("Alpenkräuterextrakte" -> "kräuterextrakt"). A bare ending like "extrakt" or
  // "pulver" does not count: "Guaranaextrakt" stays unknown. It only marks a name as known; it adds or hides no warning.
  const WRAP_HEAD = /^(?:(?:bio|(?:gefrier)?getrocknete?[nrs]?|naturliche?[nrs]?|gemahlene?[nrs]?|geschalte?[nrs]?|gerostete?[nrs]?|geraucherte?[nrs]?|frische?[nrs]?|ganze?[nrs]?|devitalisierte?[nrs]?|deaktivierte?[nrs]?|inaktive?[nrs]?|braune?[nrs]?|schwarze?[nrs]?|weiss?e?[nrs]?|goldene?[nrs]?|helle?[nrs]?|dunkle?[nrs]?|rote?[nrs]?|gelbe?[nrs]?|grune?[nrs]?|brown|golden|black|white|red|yellow|green|dried|fresh|natural|organic|ground|roasted|smoked|whole|rozpustn[aey]|susen[aey]|instantn[aiey]) )+/;
  const WRAP_TAIL = / (?:(?:gefrier)?getrocknet|gemahlen|gerostet|gerauchert|gegart|gekocht|bio|dried|organic|braun|schwarz|weiss?|gold|golden|hell|dunkel|rot|gelb|grun|brown|black|white|red|yellow|green|aus (?:kontrolliert )?(?:biologische[mnr]?|okologische[mnr]?) (?:anbau|landwirtschaft)|interi non pelati|non pelati|interi|pelati|mit anderen naturlichen aromen|with other natural flavou?rings?|с други натурални аромати)$/;   // v2.83: + Datterini, Spezi
  const GENERIC_END = new Set(['extrakt', 'extrakte', 'pulver', 'konzentrat', 'saftkonzentrat', 'mischung', 'zubereitung', 'granulat', 'flocken', 'aroma', 'aromen',
    'puree', 'stucke', 'stuckchen', 'wurfel', 'paste', 'sirup', 'essig', 'extract', 'powder', 'blatter', 'samen', 'kerne']);
  // v2.83 (gaps in products Claude checked): plural "…aromen" = "…aroma" (Zitronenaromen); a known name after each step of
  // taking words off (Natürliches Orangen-Aroma mit anderen natürlichen Aromen: only the head word was known with "natürliches").
  const aromaOne = x => x.replace(/aromen$/, 'aroma');
  // v2.97: Bulgarian words around a known name (from the Open Food Facts processing taxonomy, ODbL): "сушени домати",
  // "печени белени чушки", "варена шунка", "мая хлебна пресована", "доматено пюре на прах". Written as after norm() (й -> и).
  const BG_PROC = ('био|натурален|натурална|натурално|натурални|пресен|пресна|пресно|пресни|прясно|прясна|свеж|свежа|свежо|свежи|цял|цяла|цяло|цели|' +
    'сух|суха|сухо|сухи|бял|бяла|бяло|бели|черен|черна|черно|черни|червен|червена|червено|червени|зелен|зелена|зелено|зелени|жълт|жълта|жълто|жълти|' +
    'кафяв|кафява|кафяво|кафяви|тъмен|тъмна|тъмно|тъмни|' +
    ['ароматизиран', 'белен', 'варен', 'възстановен', 'дестилиран', 'дехидратиран', 'екструдиран', 'замразен', 'захаросан', 'изсушен', 'карамелизиран',
      'кристализиран', 'лактоферментиран', 'маринован', 'модифициран', 'нарязан', 'настърган', 'натрошен', 'обезкостен', 'обезмаслен', 'обезсолен',
      'обелен', 'опушен', 'пастьоризиран', 'печен', 'подсладен', 'пресован', 'пушен', 'пържен', 'рафиниран', 'реконституиран', 'рехидратиран',
      'сготвен', 'смлян', 'млян', 'стерилизиран', 'суров', 'сушен', 'хидратиран', 'хидрогениран', 'хомогенизиран', 'нехидрогениран',
      'непастьоризиран', 'нефилтриран', 'кондензиран', 'смлян', 'мляно', 'млени', 'смлени', 'ферментирал', 'полуобезмаслен', 'пълномаслен', 'нискомаслен']
      .map(w => w.endsWith('ал') ? w + '|' + w + 'а|' + w + 'о|' + w.slice(0, -2) + 'али' : w + '|' + w + 'а|' + w + 'о|' + w + 'и').join('|'));
  const WRAP_HEAD_BG = new RegExp('^(?:(?:' + BG_PROC + ') )+');
  const WRAP_TAIL_BG = new RegExp(' (?:' + BG_PROC + '|на прах|на гранули|на кубчета|на пюре|от концентрат|без костилка|без кости и кожа|' +
    '(?:от )?(?:контролирано )?биологично (?:земеделие|производство))$');
  // v2.97: a Bulgarian plural or "the" form of a known name: "лимони" (лимон), "ябълки" (ябълка), "доматите", "захарта"
  function bgOne(b) {
    const m = b.match(/^(.*?)([а-я]{4,})$/); if (!m) return [];
    const [, pre, w] = m, out = [];
    for (const [end, adds] of [['ите', ['', 'а', 'я']], ['ове', ['']], ['еве', ['']], ['ета', ['е']], ['ът', ['']], ['ят', ['', 'я']], ['та', ['']], ['то', ['']], ['и', ['', 'а', 'я', 'о']]])
      if (w.endsWith(end) && w.length - end.length >= 3) for (const a of adds) out.push(pre + w.slice(0, -end.length) + a);
    return out;
  }
  function knownCore(base) {
    if (/aromen$/.test(base) && FOODNAMES.has(aromaOne(base))) return true;
    const hit = x => x !== base && x.length >= 4 && (FOODNAMES.has(x) || FOODNAMES.has(aromaOne(x)));
    let b = base, prev;
    if (/[а-я]/.test(base)) {   // v2.97: Bulgarian
      const one = x => x !== base && (FOODNAMES.has(x) && (x.length >= 4 || SHORT_FOOD_N.has(x)));
      let c = base, p;
      do { p = c; for (const rx of [WRAP_TAIL_BG, WRAP_HEAD_BG]) { c = c.replace(rx, ''); if (one(c)) return true; } } while (c !== p && c);
      for (const x of new Set([base, c])) if (x.length >= 5) for (const y of bgOne(x)) if (one(y)) return true;
    }
    do { prev = b; for (const rx of [WRAP_TAIL, WRAP_HEAD]) { b = b.replace(rx, ''); if (hit(b)) return true; } } while (b !== prev && b);
    if (!/^[a-z]{9,}$/.test(b)) return false;
    for (const w of new Set([b, b.replace(/(?:en|e|n|s)$/, '')])) for (let i = 3; i <= w.length - 6; i++) {
      const tail = w.slice(i);
      if (FOODNAMES.has(tail)) { if (!GENERIC_END.has(tail)) return true; break; }
    }
    return false;
  }
  // v2.35: common food words shorter than 4 letters (the names file has none): salt, honey, yeast, onion, soy, oil, tea, egg …
  const SHORT_FOOD = ['сол', 'мед', 'мая', 'лук', 'соя', 'чай', 'öl', 'ei', 'tee', 'oil', 'tea', 'egg', 'soy', 'rye', 'apă', 'ouă', 'unt', 'ou', 'soľ', 'med', 'čaj', 'sůl', 'sol', 'só',
    'eau', 'sel', 'sal', 'ail', 'riz',   // v2.66: water, salt, garlic, rice (French, Spanish)
    'rum', 'ром',   // v2.83 (Ritter Sport Rum Trauben Nuss)
    'боб', 'нар', 'чиа',   // v2.97: beans, pomegranate, chia (Bulgarian)
    'lab',   // v2.94 (Spar Carbonara "Hartkäse (Milch, Salz, Lab, …)": rennet in German)
    // v3.28 (Lane Sticks "pflanzliche Fette (Palm, Shea, Sal, Mangokern)"): plant fat sources the name list did not have
    'soybean flour', 'soya bean flour', 'soy bean flour',   // v3.29 (Lane Sticks)
    'mangokern', 'mangokernfett', 'mango kernel', 'mango kernel fat', 'mango kernel oil', 'ядка от манго', 'масло от ядки на манго', 'illipe', 'kokum'];
  let SHORT_FOOD_N = new Set();

  // ---------- label splitting
  // v2.47: "free from" claims are no ingredients ("Fără parfum, parabeni și coloranți.", "Ohne Parfum", "parfümfrei", "fragrance-free").
  // The claim runs to the end of its sentence. Before, "parfum" in such a claim counted as fragrance.
  // v2.75: + the "does not contain" sentences ("Non contiene latte.", "Ne sadrži gluten.", "Nie zawiera mleka.", "Не съдържа глутен.")
  const CLAIM_RE = /(^|[.;,]\s*)(?:fără|fara|ohne|frei\s+von|без|bez|senza|sans|sin|free\s+from|without|no\s+added|not\s+manufactured\s+with|manufactured\s+without|made\s+without|nicht\s+hergestellt\s+mit|hergestellt\s+ohne|non\s+contiene|no\s+contiene|n[ãa]o\s+cont[ée]m|ne\s+contient\s+pas|nie\s+zawiera|ne\s+sadr[žz]i|не\s+съдържа|не\s+садржи|не\s+содржи|nu\s+con[țţt]ine|neobsahuje|ne\s+vsebuje|bevat\s+geen|enth[äa]lt\s+kein\w*|does\s+not\s+contain|contains\s+no)\s+[^.;]*/giu;
  const CLAIM_WORD_RE = /(^|[.;,]\s*)[\p{L}-]+(?:frei|-free|\s+free|vrij|mentes)(?=\s*(?:[.;,]|$))/giu;   // v2.75: + "Gluten free", "glutenvrij", "gluténmentes"
  // v2.76 (Spezi Zero): "Enthält eine Phenylalaninquelle" (the aspartame warning) is a note, not an ingredient. Both words in
  // one piece (no comma), so an amino acid in a list ("L-Phenylalanin") stays.
  const PHE_RE = /(^|[.;,]\s*)(?=[^.;,]*?(?:ph[ée]nylalanin|fenilalanin|fenylalanin|fenyloalanin|фенилаланин|φαινυλαλανίν))(?=[^.;,]*?(?:quelle|source|fonte|fuente|bron|źródło|zdroj|forr[áa]s|surs[ăa]|izvor|vir\s|vir$|източник|извор|πηγή|kilde|källa))[^.;,]*/giu;
  // v2.85 (user batch 4 Dec): notes about the label, not ingredients: "Fett gedruckte Zutaten enthalten allergene Inhaltsstoffe."
  // (SPAR Cornichons), "Allergy Advice For allergens, including Cereals containing Gluten, see ingredients in bold." (Mozzarella
  // Sticks), "Bei der Aufzählung mehrerer Herkunftsländer werden die Rohwaren … je nach Verfügbarkeit … bezogen." (dmBio).
  // The whole sentence goes; an allergen sentence only when it also speaks of bold / highlighted print.
  const NOTE_RE = new RegExp(String.raw`(^|[.;,!\n]\s*)(?:(?:fett\s*gedruckte?|in\s+fett(?:druck|schrift)|allergene\s+zutaten\s+sind)[^.;\n]*|(?:allergy\s+(?:advice|information)|for\s+allergens|allergiker|allergen(?:e|s)?(?:hinweis)?\s*[:,]?\s*(?=siehe|see\b|including|einschlie))[^.;\n]*?(?:\bbold|\bbole\b|fett\p{L}*|\bgras\b|grassetto|negrita|vetgedrukt)\p{L}*(?:\s+(?:gedruckt\p{L}*|geschrieben\p{L}*|markiert\p{L}*|hervorgehoben\p{L}*|dargestellt\p{L}*|zutaten|inhaltsstoffe|beachten|type|print(?:ed)?|letters))*|bei\s+der\s+aufz[äa]hlung[^.;]*)`, 'giu');
  const stripClaims = t => {
    const s = String(t || ''), r = s.replace(CLAIM_RE, '$1').replace(CLAIM_WORD_RE, '$1').replace(PHE_RE, '$1').replace(NOTE_RE, '$1');
    return r === s ? s : r.replace(/([.;,])(?:\s*[.;,])+/g, '$1').replace(/[\s.;,]+$/, '');   // no ". . ." left where a claim was
  };
  function stripLabelWord(text) {
    return String(text || '').replace(/^\s*(ingredients?|ingr[eé]dients?|inci|zutaten|inhaltsstoffe|bestandteile|hilfsstoffe|excipients?|съставки|състав|помощни вещества|други вещества|composition|összetevők|složení|zloženie|sestavine|ingrediente|ingredienti|ingredientes|sastojci|składniki)\s*[:：]\s*/i, '');   // v2.63: + it, es, hr, pl ("Ingredienti: zucchero" was row 1)
  }
  // Split at , ; • · and new lines that are not inside brackets. A comma between digits (1,3-diol) does not split.
  // v2.50: medicine labels: "Wirkstoff: X 50 mg/g. Sonstige Bestandteile: A, B" -> "X 50 mg/g; A, B" (the headings are no names)
  const MED_HEAD_RE = /(^|[.;]\s*)(?:wirkstoff(?:e)?|arzneilich wirksame bestandteile|active (?:substance|ingredient)s?|активн(?:о|ото|и|ите) веществ(?:о|а)|sonstige bestandteile|hilfsstoffe|excipients?|помощни вещества|други съставки)\s*[:：]\s*/giu;
  const medHeads = t => String(t || '').replace(MED_HEAD_RE, (m, pre, off) => (off === 0 && !pre ? '' : '; '));
  // v2.66: "Sonnenblumenöl&quot;" in some Open Food Facts texts: the ";" of an HTML code is no separator
  const ENT = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', '#39': "'" };
  const unEnt = t => String(t || '').replace(/&(quot|amp|lt|gt|apos|nbsp|#39);?/g, (m, k) => ENT[k]);
  // v2.73 (30,000-product check): a list heading inside a piece, after a section name or another language:
  // "Gel Ingredients: AQUA", "INGREDIENTS/SASTOJCI/СЪСТАВКИ: AQUA", "CI 77891 Powder: INGREDIENTS: TALC", "Ingredients: water".
  // Not inside brackets ("Füllung (Zutaten: …)" stays as it is).
  const PIECE_HEAD = /^(.*?)(?:^|(?<=[\s.:;]))(?:\p{L}+[\s:]+)?(?:n?gredients?|ingr[eé]dients?|ingredienti|ingredientes|zutaten|inhaltsstoffe|sastojci|sestavine|složení|składniki|összetevők|съставки)(?:\s*\/\s*\p{L}+)*((?:\s+\p{L}+)?\s*[:：]\s*|\s+)([^\s:].*)$/iu;
  // v2.85: a group heading piece (see splitPieces; only with groups = food rows): HEAD + n + HEAD + name, n = how many of the
  // next pieces belong to it (0 = all to the end: a part like "Chili-Dip. Zutaten: …")
  const HEAD = '\u2063';
  const isHead = x => String(x || '').startsWith(HEAD);
  const unHead = x => String(x || '').replace(/^\u2063\d*\u2063?/, '');
  const headCount = x => +((String(x || '').match(/^\u2063(\d+)\u2063/) || [])[1] || 0);
  function dehead(piece, first, groups) {
    const m = PIECE_HEAD.exec(piece);
    // without a colon only before a capital letter: "Ingredients Aqua", not "ingredient lists for …"
    if (!m || /[(\[]/.test(m[1]) || (!/[:：]/.test(m[2]) && m[3][0] === m[3][0].toLowerCase())) return [piece];
    let before = m[1].replace(/[\s.:;-]+$/, '').trim(), sec = '';   // "CI 77891" before "Powder: INGREDIENTS: …"
    // v2.85 (Culinea Mozzarella Sticks: "… Gewürzextrakte. Chili-Dip. Zutaten: Zucker, …"): a short part name after the last
    // full stop starts a new part; the name before it stays an ingredient
    const dot = before.match(/^(.*\S)\.\s+(\p{L}[^.]{0,30})$/u);
    if (dot && dot[2].split(/\s+/).length <= 4) { before = dot[1].trim(); sec = dot[2].trim(); }
    // in the first piece the text before the heading is the product name or a claim, not an ingredient
    return (before && !first ? [before] : []).concat(sec && groups ? [HEAD + '0' + HEAD + sec] : [], [m[3].trim()]);
  }
  // only the plain form after the name ("Johannisbeermark, rot", "Bienenwachs, gelb"); "rote , grüne Paprika" is a word before a name
  const LONE_COLOUR = /^(?:rot|weiss|weiß|schwarz|gelb|grün|grun|red|white|black|yellow|green)\.?$/i;
  function splitIngredients(text, groups) {
    const out = splitPieces(text, groups).flatMap((x, i) => (isHead(x) ? [x] : dehead(x, i === 0, groups)));
    for (let i = out.length - 1; i > 0; i--) if (LONE_COLOUR.test(out[i].trim())) { out[i - 1] = out[i - 1] + ' ' + out[i].trim().replace(/\.$/, ''); out.splice(i, 1); }   // v2.84
    return out;
  }
  // v2.82 (user's History file, 3 Dec): marks that are not part of a name.
  // - Open Food Facts marks allergens with underscores: "_Vollmilchpulver_, _Laktose_" -> "Vollmilchpulver, Laktose" (Ritter Sport)
  // - a comma missing between two marked names: "Erdbeerblätter* Ringelblumenblüten*" -> two names (Halsfreund tea); the
  //   reader also reads the mark as an apostrophe ("gepoppter Amaranth’ Zimt*", Basismüsli)
  // - a stray apostrophe at a name's end: "Kakaomasse'," -> "Kakaomasse,"
  function unMarks(text) {
    return String(text || '')
      .replace(/(^|[,;]\s*)(?:allergene|allergens?|алергени)\s*:\s*([^.,;:]{3,60})\.\s+(?=\p{Lu}{2})/giu, '$1$2, ')   // v2.83 (Denkmit WC)
      .replace(/(^|[^\p{L}\p{N}_])_+(?=\p{L})/gu, '$1').replace(/(?<=[\p{L}\p{N})\]%])_+(?![\p{L}\p{N}])/gu, '')
      .replace(/(\p{L}{3,})(\*+)\s+(?=\p{Lu}\p{Ll}+(?:[ -]\p{L}+){0,2}\2(?!\*))/gu, '$1$2, ')   // the same mark on both (not "Citronellol** Geraniol***": the cosmetic check splits those)
      .replace(/(\p{L}{3,})['’]+\s+(?=\p{Lu}\p{Ll}+(?:[ -]\p{L}+){0,2}\*)/gu, '$1*, ')
      .replace(/(\p{L}{3,})['’]+(?=\s*(?:[,;)\]]|$))/gu, '$1');
  }
  // v2.85 (user 4 Dec, Mozzarella Sticks showed 4 rows; chose "Yes, each name a row"): in food rows a round bracket with 4 or
  // more names (each with 3+ letters) is a group: "80% Mozzarella Cheese Sticks in Breadcrumbs (41% Mozzarella Cheese, Wheat
  // Flour, Water, …)" -> a heading piece (HEAD + the name before the bracket) and each name its own piece. "Mehl (Weizen,
  // Roggen, Reis)", "Vitamine (C, E, B6, B12)" and E-number brackets stay one piece.
  function bigGroup(s, i) {
    let d = 0, j = i;
    for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && --d === 0) break; }
    if (j >= s.length) return -1;
    const items = [];
    let dd = 0, cur = '';
    for (const ch of s.slice(i + 1, j)) {
      if ('([{'.includes(ch)) dd++; else if (')]}'.includes(ch)) dd = Math.max(0, dd - 1);
      if (dd === 0 && /[,;]/.test(ch)) { items.push(cur); cur = ''; } else cur += ch;
    }
    items.push(cur);
    // v3.21 (user's muesli, 10 Dec: "chocolate pieces dark (cocoa mass, cane sugo cocoa butter, emulsifier. lecithins)": the reader lost a
    // comma, 4 names looked like 3, the bracket stayed one row behind its known name and the misread was not marked to fix): 3 names where
    // one is 3+ words the data does not know, made of 2 names: the start known or a look-alike of a known name ("cane sugo" ~ cane
    // sugar), the end known ("cocoa butter") = a lost comma: a group too. Not "linseed in variable proportions" (gold 750: these stay)
    const glued = x => {
      const y = x.replace(/\([^()]*\)/g, '').trim(), w = y.split(/\s+/).filter(Boolean);
      if (w.filter(v => /\p{L}{2}/u.test(v)).length < 3 || knownFood(y)) return false;
      for (let k = 1; k < w.length; k++) {
        const head = w.slice(0, k).join(' '), tail = w.slice(k).join(' ');
        if (head.replace(/[^\p{L}]/gu, '').length >= 4 && tail.replace(/[^\p{L}]/gu, '').length >= 5 && knownFood(tail) && (knownFood(head) || closestFood(head).length)) return true;
      }
      return false;
    };
    return (items.length >= 4 || (items.length === 3 && items.some(glued))) && items.every(x => /\p{L}{3}/u.test(x.replace(/\([^()]*\)/g, ''))) ? j : -1;
  }
  // v3.08 (Felix ketchup, user 8 Dec): a German short form with a hyphen holds two names: "Säuerungsmittel Milch- und
  // Citronensäure" = Milchsäure + Citronensäure ("Milch-" alone was found as the allergen milk; lactic acid is no milk),
  // "Sonnenblumen- und Rapsöl", "Natrium- und Kaliumcitrat", "Milch-, Wein- und Citronensäure". Split only when every full
  // name is known; a name the data knows whole stays whole ("Mono- und Diglyceride von Speisefettsäuren" = E471).
  // Open Food Facts writes "Milch - und" (a space before the hyphen).
  const ELLIPSIS_RE = /(?<![\p{L}\d-])((?:\p{L}{2,} ?-,\s*)*)(\p{L}{2,}) ?-\s+(und|oder|bzw\.?|sowie|u\.|&|en|of)\s+(\p{L}{3,})/gu;
  const knownWhole = n => knownFood(n) || foodNames.some(([t]) => t === norm(n));
  const ELL_HEADS = new Set(['saure', 'ol', 'ole', 'fett', 'fette', 'mehl', 'citrat', 'phosphat', 'phosphate', 'carbonat', 'carbonate', 'fleisch', 'leber', 'extrakt', 'extrakte',
    'aroma', 'aromen', 'konzentrat', 'konzentrate', 'saftkonzentrat', 'saft', 'safte', 'pulver', 'starke', 'eiweiss', 'protein', 'proteine', 'lecithin', 'mischung', 'stucke',
    'flocken', 'kerne', 'schalen', 'essig', 'sirup', 'milch', 'zucker', 'salz', 'kulturen', 'malz', 'gries', 'fasern', 'faser', 'granulat', 'paste', 'puree', 'mark',
    'sauce', 'sosse', 'gewurze', 'blatter', 'bluten', 'samen', 'nusse', 'ester', 'glyceride', 'nussen', 'beeren', 'gemuse', 'fruchte', 'kase', 'butter', 'sahne', 'joghurt']);
  function shortInName(ph) {
    for (const [t] of foodNames) if ((' ' + t + ' ').includes(' ' + ph + ' ')) return true;
    if (FOODNAMES) for (const t of FOODNAMES) if ((' ' + t + ' ').includes(' ' + ph + ' ')) return true;
    return false;
  }
  function unEllipsis(text) {
    if (!FOODNAMES || !/\p{L} ?-\s+(?:und|oder|bzw|sowie|u\.|&|en|of)\s/u.test(text)) return text;
    return text.replace(ELLIPSIS_RE, (all, more, a, conj, w) => {
      const firsts = (more ? more.split(/ ?-,\s*/).filter(Boolean) : []).concat(a);
      if (shortInName(norm(firsts.join(' ') + ' ' + conj + ' ' + w))) return all;
      // The longest common end first ("Gersten- und Weizenmalzmehl" = Gerstenmalzmehl when known, else Gerstenmehl); the end must
      // be a word part ("säure", "öl", "citrat", "fleisch" or a known name), not "lumen" ("Soja - und Sonnenblumen - lecithin"),
      // and not a word the first part already ends in ("Biskuit - und Schokobiskuit" = Biskuit + Schokobiskuit).
      if (!knownWhole(w)) return all;
      for (let k = 1; k <= w.length - 2; k++) {
        const tail = w.slice(k), tn = norm(tail);
        if (!/^\p{Ll}/u.test(tail) || !(ELL_HEADS.has(tn) || FOODNAMES.has(tn) || foodNames.some(([t]) => t === tn))) continue;
        if (firsts.some(f => norm(f).endsWith(tn))) continue;
        if (firsts.every(f => knownWhole(f + tail))) return firsts.map(f => f + tail).concat(w).join(', ');
      }
      return all;
    });
  }
  function splitPieces(text, groups) {
    const s = stripClaims(medHeads(stripLabelWord(unEllipsis(unMarks(unEnt(text)))))), out = [];
    let depth = 0, cur = '';
    let afterSub = false;
    // v2.81 (Balea med: "DICAPRYLYL ETHER - {S60- PROPYL MYRISTATE, ALLANTOIN, …"): a "{" that never closes is reading noise
    // (lists do not use curly brackets); it must not hold the rest of the list together as one name. Round and square
    // brackets stay as they were (a list cut off inside a bracket keeps its last part together, as before).
    const lone = new Set(), stack = [];
    for (let i = 0; i < s.length; i++) { if ('([{'.includes(s[i])) stack.push(i); else if (')]}'.includes(s[i]) && stack.length) stack.pop(); }
    stack.forEach(i => { if (s[i] === '{') lone.add(i); });
    const grpAt = new Map();   // v2.85: end of a big round bracket -> index after its heading piece
    const subEnd = new Set();   // v2.51: "flavouring blend [sugar, salt, spices (…)]" -> the blend and each of its names are pieces
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '[' && depth === 0 && /\s/.test(s[i - 1] || ' ')) {   // not "Methylenbis[3-(…-2,5-dioxo…)]" (one chemical name)
        let d = 0, j = i;
        for (; j < s.length; j++) { if (s[j] === '[') d++; else if (s[j] === ']' && --d === 0) break; }
        const inner = s.slice(i + 1, j).replace(/\([^()]*\)/g, '');
        if (j < s.length && /[,;]\s*\p{L}/u.test(inner)) {
          if (cur.trim()) out.push(cur.trim());
          cur = ''; subEnd.add(j); continue;
        }
      }
      if (groups && ch === '(' && depth === 0 && /\p{L}{3}/u.test(cur) && !/\d\s*$/.test(cur)) {
        const j = bigGroup(s, i);
        if (j > 0) { out.push(cur.trim()); grpAt.set(j, out.length); cur = ''; subEnd.add(j); continue; }
      }
      if (subEnd.has(i)) {
        if (cur.trim()) out.push(cur.trim());
        if (grpAt.has(i)) { const h = grpAt.get(i); out[h - 1] = HEAD + (out.length - h) + HEAD + out[h - 1]; }
        cur = ''; afterSub = true; continue;
      }
      if (afterSub && !cur.trim() && /[.:\s]/.test(ch)) continue;   // ". Packed in …" after the sub-list: no leading dot
      afterSub = false;
      if ('([{'.includes(ch) && !lone.has(i)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      const digitComma = ch === ',' && /\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '');
      // v2.47: "N,N-Bis(…)", "O,O'-…": a single N/O/S before and after the comma, then a hyphen = one chemical name
      const atomComma = ch === ',' && /(^|[^\p{L}])[NOS]['’′]?$/u.test(cur) && /^\s?[NOS]['’′]?(,\s?[NOS]['’′]?)*-/.test(s.slice(i + 1));
      // v2.47: "…-hydrogensulfat, Natriumsalz;" (German medicine labels): the salt word belongs to the name before it
      const saltComma = ch === ',' && /^\s*(di|tri)?(natrium|kalium|calcium|magnesium|ammonium|zink)salz\b/i.test(s.slice(i + 1));
      // v2.69 (Baileys: "стабилизатор: гума джелан. Съдържа мляко."): a "contains …" sentence is its own piece, not part of the
      // last name (its allergen still counts). Only this sentence: other label sentences are handled where they were.
      const stop = ch === '.' && depth === 0 && /^\s*(?:contains|enth[äa]lt|съдържа|contient|contiene|bevat|zawiera|sadr[žz]i|obsahuje|vsebuje|tartalmaz|con[tțţ]ine)(?![\p{L}])/iu.test(s.slice(i + 1));
      if (stop) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
      if (depth === 0 && !digitComma && !atomComma && !saltComma && /[,;•·\n]/.test(ch)) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // ---------- reasons
  function src(label, url) { return { label, url }; }
  function reasonsFor(refs, flags, lang, extra) {
    const R = META.reasons, out = [];
    const add = (lv, text, source, details) => out.push({ lv, text, source, details });
    for (const ref of refs || []) {
      if (ref.startsWith('CUR:')) {
        const c = META.curated[ref.slice(4)];
        if (c) add(c.lv, tr(c, lang), c.src);
      } else if (ref.startsWith('ED:')) {
        const e = META.ed[ref.slice(3)];
        if (e) add(e.lv, tr(R[e.k], lang), src('EU endocrine disruptor lists (' + e.l.join(', ') + ')', e.url || 'https://edlists.org/the-ed-lists'),
          { name: e.n, status: e.st, year: e.y });
      } else if (ref.startsWith('IARC:')) {
        const g = META.iarc[ref.slice(5)];
        if (g) {
          let text = tr(R['iarc.' + g.g], lang);
          if (g.ctx) text += ' ' + tr(META.context[g.ctx], lang);
          add('c', text + ' ' + tr(R['iarc.note'], lang), src('IARC Monographs vol. ' + g.vol + ' (' + g.y + '): ' + g.agent, 'https://monographs.iarc.who.int/list-of-classifications/'));
        }
      } else if (ref === 'FOOD:noteu') {
        add('b', tr(R['food.noteu'], lang), src('EU food additives database', 'https://ec.europa.eu/food/food-feed-portal/screen/food-additives/search'));
      } else {
        const adv = ref.startsWith('?'), nanoOnly = ref.startsWith('N:');
        if (nanoOnly && !(extra && extra.nano)) continue;   // nano-only ban: applies only when the label says (nano)
        const r = adv ? ref.slice(1) : nanoOnly ? ref.slice(2) : ref, an = r.split('/')[0], no = r.split('/')[1];
        const a = META.annex[r];
        if (!a) continue;
        const k = nanoOnly ? 'ann.nano' : adv ? 'ann.II.adv' : (an === 'II' ? 'ann.II.' + a.k : 'ann.' + an);
        add(adv ? 'n' : nanoOnly ? 'b' : a.k, tr(R[k], lang).replace('{ref}', no), src('EU CosIng, Annex ' + an + ' entry ' + no + (a.reg ? ' – ' + a.reg : ''), COSING_URL + an),
          { entry: a.t, products: a.pt, max: a.max, conditions: a.cond, warning: a.warn, date: a.d, expert: a.sccs });
      }
    }
    if ((flags || '').includes('a')) add('r', tr(R.allergen, lang), src('Regulation (EU) 2023/1545', 'https://eur-lex.europa.eu/eli/reg/2023/1545/oj'));
    if ((flags || '').includes('h') && extra && extra.efsa) add('n', tr(R['efsa.high'], lang).replace('{y}', (extra.efsa[0] || '').slice(0, 4)), src('EFSA opinion', extra.efsa[1]));
    out.sort((x, y) => SEV[y.lv] - SEV[x.lv]);
    return out;
  }

  // ---------- cosmetics
  function resolveCosmetic(seg) {
    let s = seg.replace(/[*°¹²³†‡]+/g, ' ').trim();
    let nano = false;
    s = s.replace(/[\[(]\s*nano\s*[\])]/ig, () => { nano = true; return ' '; }).trim();
    const tries = [s];
    const outside = s.replace(/\([^)]*\)/g, ' ').trim();
    if (outside && outside !== s) tries.push(outside);
    const bare = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();   // v2.47: also without [ … ]
    if (bare && bare !== s && bare !== outside) tries.push(bare);
    const noPct = bare.replace(/\s*\d+(?:[.,]\d+)?\s*(?:%|(?:mg|g|µg|mcg)(?:\/(?:g|ml))?(?![\p{L}]))/gu, ' ').trim();   // v2.47: "Salzsäure 10%" -> "Salzsäure"; v2.50: "Dexpanthenol 50 mg/g"
    if (noPct && noPct !== bare) tries.push(noPct);
    for (const m of s.matchAll(/\(([^)]*)\)/g)) tries.push(m[1]);
    for (const t of tries.slice()) if (t.includes('/')) tries.push(...t.split('/'));
    for (const t of tries.slice()) if (/^cl\s?\d{5}\b/i.test(t)) tries.push(t.replace(/^cl\s?/i, 'CI '));   // v2.71: "Cl 77891" (a small L) = CI 77891
    for (const t of tries) {
      const it = cosIndex.get(key(t));
      if (it) return { it, nano };
    }
    return { it: null, nano };
  }

  function checkCosmetic(text, lang) {
    lang = lang || 'en';
    const parts = String(text || '').split(/(\[?\(?\+\s*\/\s*-\)?\]?|\bmay contain\b|\bkann enthalten\b|\bpeut contenir\b|може да съдържа)/i);
    const rows = [];
    let mayContain = false, pos = 0;
    for (const p of parts) {
      if (/^(\[?\(?\+\s*\/\s*-\)?\]?|may contain|kann enthalten|peut contenir|може да съдържа)$/i.test(p.trim())) { mayContain = true; continue; }
      // v2.73: " | ", " - " and "，" separate names in some database lists ("AQUA | GLYCERIN", "DIMETHICONE - AQUA / WATER")
      // Only when the list uses them as separators (3 or more, more than commas): OCR texts break words as "Limo - nene".
      const sepN = re => (p.match(re) || []).length, commas = sepN(/,/g);
      let p2 = p.replace(/，/g, ', ');
      if (sepN(/\s[|¦]\s/g) >= 3 && sepN(/\s[|¦]\s/g) > commas) p2 = p2.replace(/\s+[|¦]\s+/g, ', ');
      if (sepN(/\s[-–]\s/g) >= 3 && sepN(/\s[-–]\s/g) > commas) p2 = p2.replace(/\s[-–]\s(?=\p{L}|\{)/gu, ', ');
      for (const seg0 of splitIngredients(p2)) {
        if (!key(seg0)) continue;
        for (const seg of gluedCos(seg0)) {
        pos++;
        const { it, nano } = resolveCosmetic(seg);
        if (!it) { rows.push({ pos, text: seg, found: false, level: 'n', mayContain, nano, fragrance: isFragranceWord(seg) }); continue; }
        const [name, fns, baseLevel = 'n', flags = '', refs = []] = it;
        const level = nano && refs.some(r => r.startsWith('N:')) ? 'b' : baseLevel;
        rows.push({
          pos, text: seg, found: true, name, level, mayContain, nano,
          fragrance: flags.includes('f'), allergen: flags.includes('a'), oldName: flags.includes('o'), envNote: flags.includes('e'),
          allergenRef: flags.includes('a') ? refs.find(r => r.startsWith('III/')) : null,
          functions: fns.map(i => tr(META.functions[i], lang)),
          reasons: reasonsFor(refs, flags, lang, { nano })
        });
        }
      }
    }
    return rows;
  }
  // v2.73: two names without a comma ("LIMONENE LINALOOL", "Linalool. Limonene", "Citronellol** Geraniol***"):
  // split only when the piece is unknown and both halves are names the app knows exactly.
  function gluedCos(seg) {
    if (resolveCosmetic(seg).it) return [seg];
    const t = seg.replace(/[*°¹²³†‡]+/g, ' ').replace(/\.\s+/g, ' ').replace(/\s+/g, ' ').trim(), w = t.split(' ');
    if (w.length < 2 || w.length > 8) return [seg];
    for (let i = 1; i < w.length; i++) {
      const a = w.slice(0, i).join(' '), b = w.slice(i).join(' ');
      if (resolveCosmetic(a).it && resolveCosmetic(b).it) return [a, b];
    }
    return [seg];
  }

  // ---------- v2.48: supplement doses vs. the EU upper limits for adults
  // EFSA "Overview on Tolerable Upper Intake Levels", version 11 (August 2025): ULs, and "safe levels" where no UL was set
  // (iron, manganese, fluoride). Only nutrients with a number. Amounts on an EU supplement label are per daily dose
  // (Directive 2002/46/EC, Art. 8); with two columns (1 capsule / daily dose) the highest number is the daily dose.
  const VIT = '(?:vitamine?|vitamina|vitamín|vit\\.?|витамин)[\\s-]+';
  const NB = '(?![\\p{L}\\p{N}])';
  const DOSE = [
    // id, names (regex), limit, unit (mg | ug), EFSA kind ('ul' | 'safe'), mineral (salt words right after the name = a compound weight)
    ['vitA', VIT + 'a' + NB + '|retinol|ретинол', 3000, 'ug', 'ul', false],
    ['vitD', VIT + 'd\\s?[23]?' + NB + '|cholecalciferol|colecalciferol|холекалциферол|ergocalciferol', 100, 'ug', 'ul', false],
    ['vitE', VIT + 'e' + NB + '|(?:d-|dl-)?(?:alpha|α)-?tocopherol|токоферол', 300, 'mg', 'ul', false],
    ['vitB6', VIT + 'b\\s?6' + NB + '|pyridoxin(?:e|hydrochlorid|e hydrochloride)?|пиридоксин', 12, 'mg', 'ul', false],
    ['niacin', VIT + 'b\\s?3' + NB + '|niacin(?:amid(?:e)?)?|nicotinamid(?:e)?|nikotinamid|ниацин|никотинамид|nicotinic acid|nikotinsäure|никотинова киселина', 900, 'mg', 'ul', false],
    ['folate', VIT + 'b\\s?9' + NB + '|fol(?:ic acid|säure|sav|ová kyselina|na kiselina|ato|at|ate)|фолиева киселина|фолат', 1000, 'ug', 'ul', false],
    ['calcium', 'calcium|kalzium|kalcium|калций|vápník|kalcij|calcio', 2500, 'mg', 'ul', true],
    ['magnesium', 'magnesium|magnézium|магнезий|hořčík|magnezij|magnesio', 250, 'mg', 'ul', true],
    ['zinc', 'zinc|zink|цинк|cink|zinek|zinco', 25, 'mg', 'ul', true],
    ['iron', 'iron|eisen|желязо|vas|železo|željezo|ferro', 40, 'mg', 'safe', true],
    ['selenium', 'selenium|selen|селен|szelén|selenio', 255, 'ug', 'ul', true],
    ['iodine', 'iodine|jod|йод|jód|iodio', 600, 'ug', 'ul', true],
    ['copper', 'copper|kupfer|мед|réz|měď|bakar|rame', 5, 'mg', 'ul', true],
    ['manganese', 'manganese|mangan|манган|mangán', 8, 'mg', 'safe', true],
    ['molybdenum', 'molybdenum|molybdän|молибден|molibdén|molybden|molibden|molibdeno', 600, 'ug', 'ul', true],
    ['boron', 'boron|bor|бор|bór|boro', 10, 'mg', 'ul', true],
    ['fluoride', 'fluorid(?:e)?|флуор(?:ид)?|fluor', 3.3, 'mg', 'safe', true]
  ].map(([id, names, limit, unit, kind, mineral]) => ({ id, re: new RegExp('(^|[^\\p{L}\\p{N}])(?:' + names + ')' + NB, 'giu'), limit, unit, kind, mineral }));
  const DOSE_NAMES = {
    vitA: { en: 'Vitamin A', de: 'Vitamin A', bg: 'Витамин A' }, vitD: { en: 'Vitamin D', de: 'Vitamin D', bg: 'Витамин D' },
    vitE: { en: 'Vitamin E', de: 'Vitamin E', bg: 'Витамин E' }, vitB6: { en: 'Vitamin B6', de: 'Vitamin B6', bg: 'Витамин B6' },
    niacin: { en: 'Niacin', de: 'Niacin', bg: 'Ниацин' }, folate: { en: 'Folic acid', de: 'Folsäure', bg: 'Фолиева киселина' },
    calcium: { en: 'Calcium', de: 'Calcium', bg: 'Калций' }, magnesium: { en: 'Magnesium', de: 'Magnesium', bg: 'Магнезий' },
    zinc: { en: 'Zinc', de: 'Zink', bg: 'Цинк' }, iron: { en: 'Iron', de: 'Eisen', bg: 'Желязо' }, selenium: { en: 'Selenium', de: 'Selen', bg: 'Селен' },
    iodine: { en: 'Iodine', de: 'Jod', bg: 'Йод' }, copper: { en: 'Copper', de: 'Kupfer', bg: 'Мед' }, manganese: { en: 'Manganese', de: 'Mangan', bg: 'Манган' },
    molybdenum: { en: 'Molybdenum', de: 'Molybdän', bg: 'Молибден' }, boron: { en: 'Boron', de: 'Bor', bg: 'Бор' }, fluoride: { en: 'Fluoride', de: 'Fluorid', bg: 'Флуорид' }
  };
  const AMT = '(\\d+(?:[.,]\\d+)?)\\s*(mg|µg|μg|mcg|ug|i\\.\\s?e\\.|iu|ie|ме)(?![\\p{L}])';
  const SALT_AFTER = /^[\s-]*(?:citr|oxid|oxide|carbon|lact|lakt|bisglycin|glycin|glucon|picolin|sulfat|sulphat|chlorid|malat|orot|taurat|threon|fumar|aspart|phosph|acetat|ascorb|pidolat|цитрат|оксид|карбонат|лактат|бисглицинат|глицинат|глюконат|пиколинат|сулфат|хлорид|малат|аспартат|фосфат)/i;
  const PER100_RE = /(?:pro|per|je|на|за|na|per)\s*100\s?(?:g|ml|г|мл)(?![\p{L}])/iu;
  function toUnit(n, unit, id, to) {
    const u = unit.toLowerCase().replace(/[\s.]/g, '');
    if (u === 'iu' || u === 'ie' || u === 'ме') {   // international units -> µg / mg (vitamin D 40 IU = 1 µg; A 1 IU = 0.3 µg retinol; E 1 IU = 0.67 mg)
      if (id === 'vitD') return to === 'ug' ? n / 40 : n / 40000;
      if (id === 'vitA') return to === 'ug' ? n * 0.3 : n * 0.0003;
      if (id === 'vitE') return to === 'mg' ? n * 0.67 : n * 670;
      return null;
    }
    const ug = u === 'mg' ? n * 1000 : n;   // µg, μg, mcg, ug
    return to === 'ug' ? ug : ug / 1000;
  }
  // -> [{ id, name, amount (in the limit unit), unit, limit, kind, pct, over }] or [] (no numbers, or a per-100 g table)
  function checkDoses(text, lang) {
    const s = String(text || '');
    if (!s || PER100_RE.test(s)) return [];
    const nicotinic = /nicotinic acid|nikotinsäure|никотинова киселина|kyselina nikotinová/i.test(s);
    const found = new Map();
    const take = (d, n, unit) => {
      const v = toUnit(parseFloat(n.replace(',', '.')), unit, d.id, d.unit);
      if (v == null || !(v > 0)) return;
      const old = found.get(d.id);
      if (!old || v > old) found.set(d.id, v);
    };
    for (const d of DOSE) {
      d.re.lastIndex = 0;
      let m;
      while ((m = d.re.exec(s))) {
        const after = s.slice(m.index + m[0].length, m.index + m[0].length + 60);
        if (d.mineral && SALT_AFTER.test(after)) continue;                     // "Magnesium citrate 500 mg" is the salt, not the magnesium
        if (d.id === 'vitA' && /carot|каротин/i.test(after.slice(0, 30))) continue;   // beta-carotene: no UL
        // name -> amount: "Magnesium 375 mg", "Vitamin D3 (Cholecalciferol) 25 µg", "ELEMENTAL MAGNESIUM, 140 MG"
        const a = new RegExp('^[^\\d;\\n]{0,30}?' + AMT, 'iu').exec(after);
        if (a) { take(d, a[1], a[2]); continue; }
        // amount -> name: "150 mg Magnesium", "25 µg Vitamin D3"
        const before = s.slice(Math.max(0, m.index - 24), m.index + m[1].length);
        const b = new RegExp(AMT + '\\s*(?:elementa\\p{L}*\\s+)?$', 'iu').exec(before);
        if (b) take(d, b[1], b[2]);
      }
    }
    const out = [];
    for (const d of DOSE) {
      if (!found.has(d.id)) continue;
      const limit = d.id === 'niacin' && nicotinic ? 10 : d.limit;
      const amount = Math.round(found.get(d.id) * 100) / 100;
      out.push({ id: d.id, name: (DOSE_NAMES[d.id][lang] || DOSE_NAMES[d.id].en), amount, unit: d.unit === 'ug' ? 'µg' : 'mg', limit, kind: d.kind,
        pct: Math.round(amount / limit * 100), over: amount > limit });
    }
    return out;
  }

  // ---------- v2.51: food supplements: forms of minerals and vitamins on the EU list (Directive 2002/46/EC, Annex II,
  // consolidated 26.11.2025). Only a form the app can name (mineral + a known salt word) is checked; an unknown word is
  // never flagged. Technological additives (magnesium stearate …) have salt words outside the list below and are ignored.
  const ANION = {
    acetate: 'acetat(?:e)?|ацетат', ascorbate: '(?:l-)?ascorbat(?:e)?|(?:л-)?аскорбат', aspartate: '(?:l-)?aspartat(?:e)?|(?:л-)?аспартат',
    bisglycinate: '(?:bis)?glycinat(?:e)?|(?:бис)?глицинат', carbonate: 'carbonat(?:e)?|karbonat|карбонат', chloride: 'chlorid(?:e)?|хлорид',
    citrate: '(?:di|tri)?citrat(?:e)?|цитрат', gluconate: 'gluconat(?:e)?|glukonat|глюконат', glycerophosphate: 'glycerophosphat(?:e)?|глицерофосфат',
    lactate: 'lactat(?:e)?|laktat|лактат', pyruvate: 'pyruvat(?:e)?|пируват', phosphate: '(?:ortho|di|pyro)?phosphat(?:e)?|фосфат',
    succinate: 'succinat(?:e)?|сукцинат', hydroxide: 'hydroxid(?:e)?|хидроксид', lysinate: '(?:l-)?lysinat(?:e)?|(?:л-)?лизинат', malate: '(?:l-)?malat(?:e)?|(?:л-)?малат',
    oxide: 'oxid(?:e)?|оксид', pidolate: '(?:l-)?pidolat(?:e)?|(?:л-)?пидолат', threonate: '(?:l-)?threonat(?:e)?|(?:л-)?треонат', sulphate: 'sul(?:ph|f)at(?:e)?|сулфат',
    taurate: '(?:acetyl ?)?taurat(?:e)?|таурат', orotate: 'orotat(?:e)?|оротат', picolinate: 'picolinat(?:e)?|pikolinat|пиколинат', fumarate: 'fumarat(?:e)?|фумарат',
    saccharate: 'saccharat(?:e)?', nitrate: 'nitrat(?:e)?|нитрат', polynicotinate: 'polynicotinat(?:e)?|полиникотинат', histidinate: 'histidinat(?:e)?|хистидинат',
    arginate: 'arginat(?:e)?', fructoborate: 'fructoborat(?:e)?', methionine: '(?:mono-?l-)?methionin(?:e)?(?: sul(?:ph|f)ate)?', diphosphate: 'diphosphat(?:e)?|pyrophosphat(?:e)?'
  };
  const MINERAL = {
    calcium: ['calcium|kalzium|calcium|калциев|калций', 'acetate ascorbate bisglycinate carbonate chloride citrate gluconate glycerophosphate lactate pyruvate phosphate succinate hydroxide lysinate malate oxide pidolate threonate sulphate'],
    magnesium: ['magnesium|magnézium|магнезиев|магнезий', 'acetate ascorbate bisglycinate carbonate chloride citrate gluconate glycerophosphate phosphate lactate lysinate hydroxide malate oxide pidolate pyruvate succinate sulphate taurate threonate'],
    iron: ['ferrous|ferric|iron|eisen(?:\\s?\\((?:ii|iii)\\))?|железен|железн[оа]', 'carbonate citrate gluconate fumarate lactate sulphate diphosphate phosphate saccharate bisglycinate pidolate taurate'],
    copper: ['cupric|copper|kupfer(?:\\s?\\(ii\\))?|меден', 'carbonate citrate gluconate sulphate aspartate bisglycinate lysinate oxide'],
    zinc: ['zinc|zink|цинков|цинк', 'acetate ascorbate aspartate bisglycinate chloride citrate gluconate lactate lysinate malate methionine oxide carbonate pidolate picolinate sulphate'],
    manganese: ['manganese|mangan|манганов|манган', 'ascorbate aspartate bisglycinate carbonate chloride citrate gluconate glycerophosphate pidolate sulphate'],
    chromium: ['chromium|chrom(?:\\s?\\(iii\\))?|хромов|хром', 'chloride lactate nitrate picolinate sulphate'],
    boron: ['boron|бор', ''],
    lithium: ['lithium|литиев|литий', ''], strontium: ['strontium|стронциев', ''], vanadium: ['vanadium|vanadyl|ванадиев', '']
  };
  const FORM_RX = Object.entries(MINERAL).map(([m, [names, ok]]) => ({
    m, ok: new Set(ok.split(' ').filter(Boolean)),
    rx: new RegExp('(^|[^\\p{L}])(?:mono|di|tri|tetra)?(?:' + names + ')[\\s-]*(?:\\((?:ii|iii)\\)[\\s-]*)?(' + Object.values(ANION).join('|') + ')(?![\\p{L}])', 'giu')
  }));
  const VIT_FORM_BAD = /(^|[^\p{L}])(benfotiamin(?:e)?|sulbutiamin(?:e)?|folins[äa]ure|folinic acid|(?:calcium|kalzium)[\s-]?folinat(?:e)?|фолинова киселина)(?![\p{L}])/giu;
  // -> [{ form, kind: 'mineral' | 'vitamin' }]: forms that are not on the EU list
  function checkSupplementForms(text) {
    const s = String(text || ''), out = [], seen = new Set();
    for (const f of FORM_RX) {
      f.rx.lastIndex = 0;
      let m;
      while ((m = f.rx.exec(s))) {
        const an = Object.keys(ANION).find(k => new RegExp('^(?:' + ANION[k] + ')$', 'iu').test(m[2]));
        if (!an || f.ok.has(an) || (an === 'diphosphate' && f.ok.has('phosphate'))) continue;
        const form = m[0].replace(/^[^\p{L}]+/u, '').trim(), k = form.toLowerCase();
        if (!seen.has(k)) { seen.add(k); out.push({ form, kind: 'mineral', at: m.index }); }
      }
    }
    VIT_FORM_BAD.lastIndex = 0;
    let v;
    while ((v = VIT_FORM_BAD.exec(s))) { const k = v[2].toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push({ form: v[2], kind: 'vitamin', at: v.index }); } }
    return out.sort((x, y) => x.at - y.at);
  }

  // ---------- v2.72: Regulation (EC) No 1925/2006, Annex III: substances banned (Part A), limited (Part B) or under EU
  // review (Part C) in food. Small fixed list, checked 1 Dec 2026 (EUR-Lex; monacolins: Part B since 2022/860, EU vote of
  // 13 May 2026 to move them to Part A). Names in EN / DE / BG and the Latin plant names that labels use.
  // -> [{ id, part, name, at }] in label order; one entry per id
  const A3B = '(?<![\\p{L}])', A3E = '(?![\\p{L}])';
  const ANNEX3 = [
    { id: 'ephedra', part: 'A', rx: A3B + '(?:ephedra|ephedrae|ephedrin|ephedrine|ephedrakraut|ma[\\s-]?huang|ефедра|ефедрин)' + A3E },
    { id: 'yohimbe', part: 'A', rx: A3B + '(?:yohimbe|yohimbin|yohimbine|johimbe|johimbin|pausinystalia(?:\\s+(?:yohimbe|johimbe))?|corynanthe\\s+johimbe|йохимбе|йохимбин)' + A3E },
    { id: 'had', part: 'A', rx: A3B + '(?:aloe[\\s-]?emodin|emodin|danthron|dantron|aloe[\\s-]?latex|алое[\\s-]?емодин|емодин|дантрон)' + A3E },
    { id: 'ryr', part: 'B', rx: A3B + '(?:red\\s+yeast\\s+rice|fermented\\s+red\\s+rice|monascus(?:\\s+purpureus)?|monacolin(?:e|s)?(?:\\s+k)?|monakolin(?:e)?(?:\\s+k)?|rotschimmelreis|roter\\s+(?:fermentierter|hefe)\\s*reis|монаколин(?:\\s+k)?|червен\\s+(?:ферментирал|дрождев|мая)\\s+ориз|ферментирал\\s+червен\\s+ориз)' + A3E },
    { id: 'egcg', part: 'B', rx: A3B + '(?:egcg|epigallocatechin(?:[\\s-]?3[\\s-]?gallat(?:e)?)?|green\\s+tea(?:\\s+leaf)?\\s+extract|gr[üu]ntee[\\s-]?(?:blatt)?extrakt|gr[üu]ner[\\s-]tee[\\s-]extrakt|camellia\\s+sinensis(?:\\s+leaf)?\\s+extract|екстракт\\s+(?:от\\s+)?зелен\\s+чай|зелен\\s+чай\\s+екстракт)' + A3E, supp: true },
    { id: 'hadplants', part: 'C', rx: A3B + '(?:senna|sennes(?:bl[äa]tter|fr[üu]chte|schoten)?|cassia\\s+(?:angustifolia|acutifolia|senna)|frangula|faulbaum(?:rinde)?|cascara(?:\\s+sagrada)?|rhamnus(?:\\s+\\p{L}+)?|rhubarb\\s+root|rhabarberwurzel|rheum\\s+(?:palmatum|officinale)|сена|зърнастец|кора\\s+от\\s+зърнастец|корен\\s+от\\s+ревен)' + A3E }
  ].map(x => Object.assign(x, { rx: new RegExp(x.rx, 'giu') }));
  // v3.28 (user 12 Dec, Sunday Baklava "teilweise gehärtetes Palmöl"): a partly hardened (hydrogenated) fat is the main source of
  // industrial trans fat, Annex III Part B since Regulation (EU) 2019/649 (max 2 g per 100 g fat). "Fully hardened" has almost no
  // trans fat: no flag. A hardened word counts only next to an oil/fat word, not "hydrogenated glucose syrup", not "non-hydrogenated".
  const TF_HYD = /(?<![\p{L}])(?:(?:partially|partly)\s+)?(?:hydrogenated|hydrogenised|hardened|teilgehärtet\p{L}*|gehärtet\p{L}*|hydriert\p{L}*|hydrogéné\p{L}*|idrogenat\p{L}*|hidrogenad\p{L}*|hidrogenat\p{L}*|gehydrogeneerd\p{L}*|gehard\p{L}*|хидрогенира\p{L}*|хидрирана?\p{L}*|uwodornion\p{L}*|utwardzon\p{L}*|hydrogenovan\p{L}*|ztužen\p{L}*|stužen\p{L}*|hidrogénezett|hidrogenira\p{L}*|härdad\p{L}*|hærdet|kovetettu|hüdrogeenitud|hidrogenēt\p{L}*|hidrogenint\p{L}*)(?![\p{L}])/giu;
  const TF_FULL = /(?<![\p{L}])(?:fully|all|teljes mértékben|completely|totally|entirely|ganz|vollständig|völlig|voll|totalement|entièrement|totalmente|completamente|integralmente|interamente|volledig|напълно|изцяло|total|complet|całkowicie|w pełni|plně|úplně|plne|úplne|teljesen|potpuno|v celoti|popolnoma|helt|fuldt|täysin|täielikult|pilnībā|visiškai|non|nicht|not|no|un|без|ohne|frei von|free from|sans|senza|fără|bez|nem|ei)[\s-]*$/iu;
  const TF_NOTFAT = /^[\s-]*(?:glucose|glukose|starch|stärke|sirup|syrup|sirop|sciroppo|jarabe|maltose|polydextrose|isomalt|castor|rizinus|ricin|lanolin|\p{L}*\s*glycer|\p{L}*\s*palmate|\p{L}*\s*stearate|polyisobutene|polydecene)/iu;
  const TF_PART = /(?<![\p{L}])(?:partially|partly|teilweise|teil|partiellement|parzialmente|parcialmente|gedeeltelijk|частично|parțial|częściowo|částečně|čiastočne|részben|djelomično|delno|delvis|delvist|osittain)(?![\p{L}])/iu;
  const TF_NOT = /(?<![\p{L}])(?:kein\p{L}*|ohne|frei von|free (?:from|of)|without|non contiene|senza|sans|sin|без|fără|bez|nem tartalmaz|zonder|uden|utan|ilman)(?![\p{L}])/iu;   // "enthält kein gehärtetes Öl"
  const TF_FAT = /(?:öl|öle|oil|fett|fat|масл|мазнин|олио|huile|graisse|olio|oli|grass|aceite|grasa|olie|vet|ulei|grăsim|olej|tłuszcz|olaj|zsír|ulj|mast|tuk|olj|fedt|rasv|öljy|eļļ|aliej|margarin|palm|kokos|coco|soja|soy|raps|rapeseed|colza|sunflower|sonnenblum|палм|кокос)/iu;
  function transFat(s) {
    TF_HYD.lastIndex = 0;
    let m;
    while ((m = TF_HYD.exec(s))) {
      const before = s.slice(Math.max(0, m.index - 45), m.index), after = s.slice(m.index + m[0].length, m.index + m[0].length + 30);
      const part = /^(?:partially|partly)/i.test(m[0]) || TF_PART.test(before.split(/[,;(]/).pop());   // "részben és teljes mértékben" = partly
      if (!part && TF_FULL.test(before)) continue;
      if (TF_NOTFAT.test(after) || /peg-?\d*\s*$/i.test(before) || TF_NOT.test(before.split(/[.!]/).pop())) continue;
      const open = before.lastIndexOf('('), head = open > before.lastIndexOf(')') ? before.slice(0, open).split(/[,;(]/).pop() : '';   // "Fette (Palm, gehärtet)"
      const near = before.split(/[,;(]/).pop() + ' ' + head + ' ' + after.split(/[,;)]/)[0];
      if (!TF_FAT.test(near) && !TF_FAT.test(m[0])) continue;
      return { id: 'transfat', part: 'B', name: m[0].replace(/\s+/g, ' ').trim(), at: m.index };
    }
    return null;
  }
  function checkAnnex3(text, supplement) {
    const s = String(text || ''), out = [];
    for (const x of ANNEX3) {
      if (x.supp && !supplement) continue;
      x.rx.lastIndex = 0;
      const m = x.rx.exec(s);
      if (m) out.push({ id: x.id, part: x.part, name: m[0].replace(/\s+/g, ' ').trim(), at: m.index });
    }
    const tf = transFat(s);
    if (tf) out.push(tf);
    return out.sort((a, b) => a.at - b.at);
  }

  // ---------- v2.50: medicines: fillers (excipients) with a known effect, EMA list
  const MEDICINE_RE = /wirkstoff|sonstige bestandteile|hilfsstoff|arzneimittel|gebrauchsinformation|zul\.?-?nr|ph\.? ?eur|excipient|active (?:substance|ingredient)|each (?:tablet|capsule|film-coated tablet|lozenge|sachet|ml) contains|помощн(?:и|о) веществ|активн(?:о|и|ото) веществ|лекарствен|всяка таблетка съдържа|homöopath|хомеопат|\d\s?mg\/(?:g|ml)(?![\p{L}])/iu;
  const isMedicine = text => MEDICINE_RE.test(String(text || ''));
  // route: 'o' = by mouth (food type), 't' = on the skin or in the mouth (cosmetic / household type)
  // -> [{ id, name, warn, al }] in label order
  function checkExcipients(text, route, lang) {
    if (!EMA) return [];
    const s = String(text || ''), out = [];
    for (const it of EMA.items) {
      if (!it.r.includes(route)) continue;
      const m = it.rx.exec(s);
      if (!m) continue;
      const end = m.index + m[0].length;   // a claim is no filler: "paraben-free", "ohne Parabene", "free from lactose"
      if (/^[\s-]*(?:free|frei|freie?s?)(?![\p{L}])/iu.test(s.slice(end, end + 8))) continue;
      if (/(?:free from|without|ohne|frei von|без|sans|senza|fără|bez|no)\s+(?:[\p{L}-]+,?\s+){0,3}$/iu.test(s.slice(Math.max(0, m.index - 40), m.index + m[1].length))) continue;
      const txt = (route === 't' && it.wt) ? it.wt : it.w || null;
      if (!txt && !(it.al && it.al.length)) continue;
      out.push({ id: it.id, at: m.index, name: it.n[lang] || it.n.en, warn: txt ? (txt[lang] || txt.en) : '', al: it.al || [] });
    }
    return out.sort((x, y) => x.at - y.at);
  }

  // ---------- food
  function termRegex(term) {
    const t = norm(term.replace(/\*/g, ' zzstarzz ')).replace(/ ?zzstarzz/g, '*');
    const body = t.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9\\u0430-\\u044f]*');
    return new RegExp('(?:^| )' + body + '(?= |$)');
  }
  // Label -> ingredient pieces. The text from the first "may contain traces" words on is cut off first
  // ("Hartweizengrieß. Kann Spuren von Soja …"), so pieces from traceFrom on are traces. The app uses the same pieces.
  // v3.29: "Info für Allergiker:", "Allergy advice:", "Информация за алергици:" right before "may contain" (no ingredient)
  const ALLERGY_LEAD = /(?:(?:info(?:rmation(?:en)?)?|hinweise?)\s+f(?:ü|ue|u)r\s+allergiker|allergiker[-\s]?(?:info(?:rmation(?:en)?)?|hinweise?)|allerg(?:y|en|ens|ie)\s+(?:advice|information|info)|информация\s+за\s+алергици)\s*[:.\-–]?\s*$/iu;
  // v3.29 (Lane Sticks "Contains vegetable fats in addition to cocoa butter."): the chocolate statement of EU Directive 2000/36/EC is a
  // known text, not a name to fix (the fats are in the list by name). A short piece with "contains" + a vegetable-fat word + a
  // cocoa-butter word. It stays in the list: in the pack 2 of 76 such pieces have a real name glued on ("sojalecithin … haselnuss").
  const VF_COCOA = /cocoa\s+butter|kakaobutter|beurre\s+de\s+cacao|burro\s+di\s+cacao|manteca\s+de\s+cacao|cacaoboter|какаово(?:то)?\s+масло|unt(?:ul)?\s+de\s+cacao|t\S?uszcz\S*\s+kakaow|kakaov\S*\s+m\S{1,2}sl|kaka\S?vaj|kakavov\S*\s+masl/iu;
  const VF_FAT = /vegetable\s+fats?|pflanzliche\s+fette|mati\S{1,2}res\s+grasses\s+v\S{1,2}g\S{1,2}tales|grassi\s+vegetali|grasas\s+vegetales|plantaardige\s+vetten|растителни\s+мазнини|gr\S{1,2}simi\s+vegetale|t\S?uszcze\s+ro\S{1,2}linne|biljne\s+masti|r[ao]stlinn\S{1,2}\s+tuky|n\S{1,2}v\S{1,2}nyi\s+zs\S{1,2}r|rastlinske\s+ma\S{1,3}obe/iu;
  const VF_HAS = /contains|enth\S{1,2}lt|contient|contiene|bevat|съдържа|con\S{1,2}ine|zawiera|sadr\S{1,2}i|obsahuje|tartalmaz|vsebuje/iu;
  const vegFatNote = x => String(x).length <= 120 && VF_HAS.test(x) && VF_FAT.test(x) && VF_COCOA.test(x);
  function labelSegments(text) {
    // v2.80 (Halsfreund tea): the footnote of the marks ("Süßholz*. *aus biologischer Landwirtschaft") is no ingredient
    const s = String(text || '').replace(/([.;])\s*[*¹²³†‡]+\s*(?:=\s*)?\p{L}[^.*\d]{1,80}(?:\.|$)/gu, '$1 ').trim(), m0 = TRACES_RE.exec(s);
    // v2.69 (Tuc: "…lactate de calcium).Ce produit peut contenir…"): "Ce produit" / "This product" / "Dieses Produkt" go with the traces
    const subj = m0 && s.slice(Math.max(0, m0.index - 30), m0.index).match(/(?:ce produit|this product|dieses produkt|das produkt|questo prodotto|il prodotto|este producto|el producto|dit product|ten produkt|ovaj proizvod|proizvod|този продукт|продуктът)\s*$/iu);
    let m = m0 && subj ? { index: m0.index - subj[0].length } : m0;
    // v3.29 (Munchmallow "Aroma. Info für Allergiker: Kann Spuren …" became one name "Aroma. Info für Allergiker:"): the allergy
    // lead-in goes with the traces too
    const lead = m && s.slice(Math.max(0, m.index - 50), m.index).match(ALLERGY_LEAD);
    if (lead) m = { index: m.index - lead[0].length };
    // v2.21.3: a piece that is only an amount ("500 MG", "48%", "100 MG)") is a dose table, no ingredient
    const amount = x => /^[\s(\[]*[\d.,]+\s*(mg|mcg|µg|μg|g|kg|ml|l|kcal|kj|iu|ie|%)?[\s)\]]*$/i.test(x);
    // v2.85 (dmBio Karotte: "Karottensaft*,1. *aus biologisch-dynamischer Landwirtschaft, 1 milchsauer vergoren"): a piece that
    // starts with a footnote mark (* ¹ or a small number) and is a farming / process note is no ingredient
    const note = x => /^\s*(?:[*¹²³⁴†‡]+|[1-4][.)]?\s)\s*[*¹²³⁴†‡]*\s*(?:(?:aus|from|of|issu\s+de|da|de|от|z|ze|iz|uit|van)\s+(?:\p{L}+[\s-]+){0,2}(?:biolog|ökolog|organic|bio\b|kontroll|контрол|биолог|ekolog|ecolog)|milchsauer|lactic|vergoren|fermented)/iu.test(x);
    const keep = x => !amount(x) && !note(x);
    const main = splitIngredients(m ? s.slice(0, m.index) : s, true).flatMap(openSplit).filter(keep);
    const traces = m ? splitIngredients(s.slice(m.index), true).flatMap(openSplit).filter(keep) : [];
    return { segs: main.concat(traces), traceFrom: m ? main.length + 1 : Infinity };
  }
  // v3.32 (loss study 13 Dec, gold 1000, rule A "bracket repair"): the reader lost a ")" (or read it as another sign), so a "(" or "["
  // never closes and pulls every name after it into one long name ("6,5% ciocolată cu lapte (zahăr, lapte integral, unt de cacao, …"
  // = 1 name instead of 6). A name with more "(" / "[" than ")" / "]" and a comma or ";" is split at them, like a closed group (a
  // comma before a digit stays: "6,5%"). Measured on the 1000 stored reads: +48 names, 0 lost.
  function openSplit(seg) {
    if (isHead(seg)) return [seg];
    const o = (seg.match(/[(\[]/g) || []).length, c = (seg.match(/[)\]]/g) || []).length;
    if (o <= c || !/[,;]/.test(seg)) return [seg];
    const parts = seg.split(/[,;](?!\d)/).map(x => x.trim()).filter(Boolean);
    return parts.length > 1 ? parts : [seg];
  }
  // v3.32 (loss study rule B "comma lost at a line break"): a name the data does not know, made of 2 or 3 names it knows, where the
  // read has a line break between them, is 2-3 names: the reader lost the comma at the line end ("Sea Salt" + line break +
  // "Emulsifier: Lecithins"). Only for a photo read: raw = the read with its line breaks. A comma goes into the text there.
  // Not when the first part starts with a percent ("5% Mascarpone" + "Soft Cheese (Milk)": one name over 2 lines).
  // Measured on the 1000 stored reads: +18 names, -1 (the percent rule takes that 1 away).
  const nnb = s => norm(String(s).replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').replace(/\d+(?:[.,]\d+)?\s*%/g, ' ').replace(/[*]/g, ' ')).replace(/^(?:\d+\s+)+|(?:\s+\d+)+$/g, '').trim();
  // the app's name key (app.js crossKey): no brackets, amounts, class word before a colon, marks
  const nameKey = s => norm(unHead(String(s)).replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').replace(/\d+(?:[.,]\d+)?\s*(?:%|g|mg|kg|ml)(?!\p{L})/gu, ' ').replace(/^[^:：(]{2,40}[:：]\s*/, '').replace(/[*¹²³†‡]/g, ' '))
    .replace(/^(?:\d+\s+)+|(?:\s+\d+)+$/g, '').trim();
  function lineSplit(text, raw) {
    text = String(text || ''); raw = String(raw || '');
    if (!FOODNAMES || !FOOD || !/\n/.test(raw) || !text) return text;
    const memo = new Map();
    const exactKnown = s => {
      const k = nameKey(s);
      if (!k) return false;
      if (FOODNAMES.has(k)) return true;
      try { const a = checkFood(s, 'en').additives; return a.length === 1 && (norm(a[0].matched || '') === k || (/^e\s?\d{3}/.test(k) && k.replace(/\s/g, '').length <= 6)); } catch (e) { return false; }
    };
    const wholeKnown = s => { const c = 'w|' + s; if (memo.has(c)) return memo.get(c); const k = nnb(s); const v = !!k && (FOODNAMES.has(k) || (!/:/.test(s) && exactKnown(s))); memo.set(c, v); return v; };
    const letters = x => x.replace(/[^\p{L}]/gu, '').length;
    function splitKnown(s, depth) {
      if (wholeKnown(s)) return null;
      const w = s.trim().split(/\s+/);
      if (w.length < 2) return null;
      const cands = [];
      for (let k = 1; k < w.length; k++) {
        const h = w.slice(0, k).join(' '), tl = w.slice(k).join(' ');
        if (letters(h) < 3 || letters(tl) < 3 || /:/.test(h) || !wholeKnown(h)) continue;
        let parts = null;
        if (wholeKnown(tl) || (/:/.test(tl) && exactKnown(tl))) parts = [h, tl];
        else if (depth > 0) { const r2 = splitKnown(tl, depth - 1); if (r2) parts = [h, ...r2]; }
        if (parts) cands.push({ parts, pre: /:/.test(parts[1]) ? parts[1].split(':')[0].trim().split(/\s+/).length : 0 });
      }
      if (!cands.length) return null;
      cands.sort((a, b) => a.pre - b.pre);
      return cands[0].parts;
    }
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const edge = (x, last) => { const ws = x.trim().split(/\s+/); return (last ? ws[ws.length - 1] : ws[0]).replace(/[^\p{L}\p{N}]/gu, ''); };
    let out = text;
    for (const seg of labelSegments(text).segs) {
      if (isHead(seg) || seg.split(/\s+/).length < 2) continue;
      const r = splitKnown(seg, 1);
      if (!r || /^\s*\d+(?:[.,]\d+)?\s*%/.test(r[0])) continue;
      let lined = true;
      for (let j = 0; j < r.length - 1 && lined; j++) {
        const a = edge(r[j], true), b = edge(r[j + 1], false);
        if (!a || !b || !new RegExp(esc(a) + '[^\\p{L}\\n]*\\n\\s*[^\\p{L}]*' + esc(b), 'u').test(raw)) lined = false;
      }
      if (!lined) continue;
      const at = out.indexOf(seg);
      if (at < 0) continue;
      // the commas go after the last word of each part but the last (the words of the name, in order)
      const ws = [...seg.matchAll(/\S+/g)];
      let cut = 0, piece = seg, shift = 0;
      for (let j = 0; j < r.length - 1; j++) {
        cut += r[j].trim().split(/\s+/).length;
        const w = ws[cut - 1], end = w.index + w[0].length + shift;
        if (/[,;]$/.test(w[0])) continue;
        piece = piece.slice(0, end) + ',' + piece.slice(end); shift++;
      }
      if (piece !== seg) out = out.slice(0, at) + piece + out.slice(at + seg.length);
    }
    return out;
  }

  function checkFood(text, lang) {
    lang = lang || 'en';
    const { segs: rawSegs, traceFrom } = labelSegments(text);
    const segs = rawSegs.map(x => norm(lig(x)));
    // v2.75: a comma inside brackets is a border too: "sweeteners (aspartame, acesulfame-k)" is E951 + E950, not E962
    // "aspartame-acesulfame" (no additive name has a comma; a comma between digits is no border)
    const whole = ' ' + rawSegs.map(x => String(x).split(/,(?!\d)/).map(y => norm(lig(y))).filter(Boolean).join(' | ')).join(' | ') + ' ';
    const posOf = t => { const i = segs.findIndex(s => (' ' + s + ' ').includes(' ' + t + ' ')); return i >= 0 ? i + 1 : null; };
    const found = new Map();
    const raw = latinE(text).toLowerCase();
    for (const m of raw.matchAll(/(?:^|[^a-z0-9])e\s?-?\s?(\d{3,4})\s?([a-z])?(?![a-z0-9])/g)) {
      const k = 'e' + m[1] + (m[2] || '');
      const a = eIndex.get(k) || eIndex.get('e' + m[1]);
      if (a && !found.has(a.e)) found.set(a.e, { a, by: 'e' + m[1] + (m[2] || ''), pos: posOf('e' + m[1] + (m[2] || '')) || posOf(norm(m[0])) });
    }
    // Longest names first. A shorter name that lies fully inside an already matched name is not found again
    // ("sodium hydrogen carbonate" is E500, not also E502 "carbonate" and E949 "hydrogen"). Names that only
    // overlap still count ("Kupferkomplexe der Chlorophylle und Chlorophylline" = E141 and E140).
    const spans = [];
    for (const [t, a] of foodNames) {
      const needle = ' ' + t + ' ';
      let i = whole.indexOf(needle), hit = false;
      while (i >= 0) {
        const s = i + 1, e = i + needle.length - 1;
        if (!spans.some(([s0, e0]) => s >= s0 && e <= e0)) { spans.push([s, e]); hit = true; }
        i = whole.indexOf(needle, i + 1);
      }
      if (hit && !found.has(a.e)) found.set(a.e, { a, by: t, pos: posOf(t) });
    }
    // v2.67: "färbendes Lebensmittel: Paprikaextrakt" is a colouring food, not the colour E160c (unless the label writes the E number)
    const colourFood = new Set(segs.map((x, i) => (/(?:^| )(?:farbende?[nrs]?|colou?ring foods?|colou?ring foodstuffs?)(?= |$)/.test(x) ? i + 1 : 0)).filter(Boolean));
    const additives = [...found.values()].filter(({ a, by, pos }) => !(/^e1\d\d/.test(a.e) && !/^e\d/.test(by) && pos && colourFood.has(pos))).map(({ a, by, pos }) => {
      const reasons = reasonsFor(a.refs, a.fl, lang, a);
      if (a.eu && a.lv === 'n') reasons.push({ lv: 'n', text: tr(META.reasons['food.eu'], lang), source: { label: 'EU food additives database', url: 'https://ec.europa.eu/food/food-feed-portal/screen/food-additives/search' } });
      return {
        e: a.e.toUpperCase(), name: (a.n[lang] || a.n.en || [a.e])[0], level: a.lv, matched: by, pos,
        classes: (a.cl || []).map(i => tr(META.foodClasses[i], lang)), vegan: a.vg || null, reasons
      };
    }).sort((x, y) => (x.pos || 999) - (y.pos || 999));
    const allergens = new Map();
    const alById = new Map(FOOD.allergens.map(al => [al.id, al]));
    const addAl = (al, t, pos) => {
      const trace = pos !== null && pos >= traceFrom;
      const old = allergens.get(al.id);
      // An allergen in the ingredients wins over the same allergen in the traces line.
      if (!old || (old.trace && !trace)) allergens.set(al.id, { id: al.id, name: allergenName(al, lang), matched: t, pos, trace, posAll: (old ? old.posAll : []).concat(pos ? [pos] : []) });
      else if (pos && !old.posAll.includes(pos)) old.posAll.push(pos);   // v2.47: every place ("Vollmilchpulver" and "Butterreinfett" are both milk)
    };
    const segsA = rawSegs.map(allergenText);
    // v2.75 (user OK 2 Dec): a "free from" word right next to an allergen word cancels only that word
    // ("Gluten free", "senza glutine", "без глутен", "ne sadrži gluten", "non contiene latte", "senza latte e uova").
    // Other words still count ("gluten-free oats": the oats; "Haselnüsse ohne Schale": the hazelnuts). Lactose is never cancelled.
    const negAt = segsA.map(negatedSpans);
    const inNeg = (sp, a, b) => sp.some(([s0, e0]) => a >= s0 && b <= e0);
    for (const [t, al] of allergenNames) {
      segsA.forEach((s, i) => {
        let j = s.indexOf(' ' + t + ' ');
        while (j >= 0 && inNeg(negAt[i], j + 1, j + 1 + t.length)) j = s.indexOf(' ' + t + ' ', j + 1);
        if (j >= 0) addAl(al, t, i + 1);
      });
    }
    // German compound words ("glutenfrei", "bezglutenowy", "безглутенов" are claims, not ingredients)
    segsA.forEach((s, i) => {
      for (const m of s.matchAll(/[^ |]+/g)) {
        const w = m[0];
        if (inNeg(negAt[i], m.index, m.index + w.length) || (!LACTOSE_RE.test(w) && (FREE_END_RE.test(w) || /^(?:bez|без)./.test(w)))) continue;
        const x = stemAllergen(w); if (x && alById.has(x.id)) addAl(alById.get(x.id), w, i + 1);
      }
    });
    const rules = [];
    for (const r of FOOD.rules) {
      const terms = Object.values(r.terms).flat();
      const hit = terms.find(t => termRegex(t).test(segs.join(' ')));
      if (hit) rules.push({ id: r.id, level: r.lv, matched: hit, reasons: reasonsFor(r.refs, '', lang) });
    }
    // v2.35: sulphur dioxide - sulphites (E 220-228, Regulation (EC) 1333/2008 Annex II Part C(5)(g)) are the EU allergen
    // "sulphur dioxide and sulphites" (Regulation (EU) 1169/2011 Annex II, point 12). The data had the allergen only for E220 by name.
    const sulph = alById.get('sulphur-dioxide-and-sulphites');
    if (sulph) for (const a of additives) if (/^E22[0-8]$/.test(a.e)) addAl(sulph, a.matched, a.pos);
    return { additives, allergens: [...allergens.values()].sort((x, y) => (x.pos || 999) - (y.pos || 999)), rules, traceFrom };
  }

  // ---------- tick lists for the allergen profile
  // Cosmetics: one entry per EU fragrance-allergen annex entry (Annex III), with all INCI names that point to it.
  function cosAllergens() {
    const byRef = new Map();
    for (const it of COS.items) {
      const flags = it[3] || '';
      if (!flags.includes('a')) continue;
      const ref = (it[4] || []).find(r => r.startsWith('III/'));
      if (!ref) continue;
      const e = byRef.get(ref) || { ref, names: [], main: null, mainOld: true };
      e.names.push(it[0]);
      const old = flags.includes('o');
      if (!e.main || (e.mainOld && !old) || (e.mainOld === old && it[0].length < e.main.length)) { e.main = it[0]; e.mainOld = old; }
      byRef.set(ref, e);
    }
    return [...byRef.values()].map(e => ({ ref: e.ref, name: e.main, names: e.names })).sort((a, b) => a.name.localeCompare(b.name));
  }
  function foodAllergens(lang) {
    return FOOD.allergens.map(a => ({ id: a.id, name: allergenName(a, lang) }));
  }

  // ---------- fix suggestions: a cosmetic name the photo reader got a little wrong ("GLYCERN" -> GLYCERIN)
  // Edit distance to all INCI names and aliases of about the same length. Only one clear best name, never a guess between two.
  let fuzzyByLen = null;
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const OCR_DIGIT = { 0: 'o', 1: 'i', 5: 's', 8: 'b' };   // the reader sees O as 0, I as 1 ("150PROPYL" = ISOPROPYL)
  function ensureFuzzy() {
    if (!fuzzyByLen) {
      fuzzyByLen = new Map();
      const seen = new Set();
      const add = name => {
        const nk = key(name);
        if (nk.length < 4 || nk.length > 60 || seen.has(nk)) return;
        seen.add(nk);
        if (!fuzzyByLen.has(nk.length)) fuzzyByLen.set(nk.length, []);
        fuzzyByLen.get(nk.length).push([nk, name]);
      };
      for (const it of COS.items) add(it[0]);
      // v2.71: the Italian / German label names (MORE_COS_ALIASES) are no guess targets: "Glycery ate" must stay GLYCERYL STEARATE
      for (const a of Object.keys(Object.assign({}, COS.aliases, EXTRA_COS_ALIASES))) if (!(a in MORE_COS_ALIASES)) add(a);
    }
  }
  function suggestCosmetic(seg, all) {
    if (!cosIndex) return null;
    // The name before a bracket, without marks like * or °
    const from = String(seg || '').replace(/\s*[\[(].*$/, '').replace(/[\s*°¹²³†‡.:]+$/, '').replace(/^[\s*°.:\-–]+/, '');
    const k = key(from);
    if (k.length < 6 || /[а-я]/.test(k) || cosIndex.has(k)) return null;
    // v2.74: "rn" read as "m" (photo reader, some database lists): "Famesol", "Camosine", "Hydrolyzed Com Protein".
    // One swap that gives exactly one known name counts as a one-letter fix.
    const swaps = new Set();
    for (let i = 0; i < k.length; i++) {
      const v = k[i] === 'm' ? k.slice(0, i) + 'rn' + k.slice(i + 1) : k.startsWith('rn', i) ? k.slice(0, i) + 'm' + k.slice(i + 2) : null;
      if (v && cosIndex.has(v)) swaps.add(cosIndex.get(v));
    }
    if (swaps.size === 1) { const it = [...swaps][0]; return { from, to: it[0], inci: it[0], d: 1 }; }
    ensureFuzzy();
    const max = k.length <= 8 ? 1 : Math.max(2, Math.floor(k.length * 0.25));
    const tries = [k];
    const kd = k.replace(/[0158]/g, d => OCR_DIGIT[d]);
    if (kd !== k) tries.push(kd);
    let best = null, tie = false, ties = [];
    for (const q of tries) {
      for (let len = q.length - max; len <= q.length + max; len++) {
        for (const [nk, name] of fuzzyByLen.get(len) || []) {
          if (nk[0] !== q[0]) continue;   // v2.18.1: the first letter must be right (Natriumchlorid -> Barium Chloride was a wrong guess)
          const d = lev(q, nk, best ? Math.min(max, best.d) : max);
          if (d > max) continue;
          const it = cosIndex.get(nk);
          if (!best || d < best.d) { best = { d, name, it }; tie = false; ties = [it]; }
          else if (d === best.d && it !== best.it) { tie = true; if (it && !ties.includes(it)) ties.push(it); }
        }
      }
    }
    if (!best || !best.it) return null;
    // all: also the case of two or more equally close names (v2.13: the app asks which one it is)
    if (tie) return all ? { from, tie: true, d: best.d, choices: ties.filter(Boolean).slice(0, 3).map(it => it[0]) } : null;
    return { from, to: best.name, inci: best.it[0], d: best.d };
  }


  // v2.22: the closest known names for a name the app could not match (for the "tap the right one" list). [] when nothing is close.
  function closest(seg, n) {
    if (!cosIndex) return [];
    const from = String(seg || '').replace(/\s*[\[(].*$/, '').replace(/[\s*°¹²³†‡.:]+$/, '').replace(/^[\s*°.:\-–]+/, '');
    const k = key(from);
    if (k.length < 6 || /[а-я]/.test(k) || cosIndex.has(k)) return [];
    ensureFuzzy();
    const max = Math.max(2, Math.floor(k.length * 0.3));
    const kd = k.replace(/[0158]/g, c => OCR_DIGIT[c]);
    const best = new Map();   // INCI name -> distance
    for (const q of (kd !== k ? [k, kd] : [k])) {
      for (let len = q.length - max; len <= q.length + max; len++) {
        for (const [nk, name] of fuzzyByLen.get(len) || []) {
          if (nk[0] !== q[0]) continue;
          const dd = lev(q, nk, max);
          if (dd > max) continue;
          const it = cosIndex.get(nk);
          if (!it) continue;
          if (!best.has(it[0]) || best.get(it[0]) > dd) best.set(it[0], dd);
        }
      }
    }
    return [...best.entries()].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, n || 3).map(x => x[0]);
  }

  // v2.33: two Cyrillic words the reader glued together ("лактозамонохидрат" -> "лактоза монохидрат"): split only when the
  // word is not a known word and both parts are known words of the food names (4+ letters each). Not for Latin letters:
  // German joins words on purpose (Weizenmehl).
  // v2.97 (6 Dec, study of 48 Bulgarian Open Food Facts photos: "хлебнамая", "отлимец", "набрашно", "исоя"): the reader often loses
  // the space in tight Bulgarian print. Known words now also come from data/lexicon.txt (addWords: the photo reader's word list,
  // with the frequent Bulgarian label words), short food words (сол, мая, соя …) may end a split, and the small joining words
  // (от, на, за, и, до, със, без) may start one. The fewest pieces win; a word that is itself known is never split.
  let cyrWords = null;
  const cyrExtra = new Set(), GLUE_FUNC = new Set(['от', 'на', 'за', 'и', 'до', 'със', 'без']);
  const cyrKey = w => w.toLowerCase().replace(/й/g, 'и').replace(/ё/g, 'е');
  function addWords(list) { for (const w of list || []) if (/^[а-я]{3,}$/.test(w)) cyrExtra.add(w); }
  function splitGlued(text) {
    if (!FOODNAMES) return String(text || '');
    if (!cyrWords) { cyrWords = new Set(); for (const n of FOODNAMES) for (const w of n.split(' ')) if (w.length >= 4 && /^[а-я]+$/.test(w)) cyrWords.add(w); }
    const known = x => (x.length >= 4 && (cyrWords.has(x) || cyrExtra.has(x))) || SHORT_FOOD_N.has(x);
    return String(text || '').replace(/[а-яА-ЯёЁйЙ]{4,}/g, w => {
      const k = cyrKey(w);
      if (known(k) || cyrExtra.has(k)) return w;
      if (k.length >= 8) for (let i = k.length - 4; i >= 4; i--) if (cyrWords.has(k.slice(0, i)) && cyrWords.has(k.slice(i))) return w.slice(0, i) + ' ' + w.slice(i);
      if (!cyrExtra.size) return w;
      // best[i] = fewest pieces for k.slice(0, i); a joining word never ends the word, at most 3 pieces
      const best = [[]];
      for (let i = 1; i <= k.length; i++) {
        best[i] = null;
        for (let j = Math.max(0, i - 30); j < i; j++) {
          if (!best[j] || best[j].length >= 3) continue;
          const part = k.slice(j, i), func = GLUE_FUNC.has(part);
          if (!(func && i < k.length) && !known(part)) continue;
          const cand = best[j].concat(i);
          if (!best[i] || cand.length < best[i].length) best[i] = cand;
        }
      }
      const cut = best[k.length];
      if (!cut || cut.length < 2) return w;
      let out = '', at = 0; for (const e of cut) { out += (at ? ' ' : '') + w.slice(at, e); at = e; }
      return out;
    });
  }
  // v2.33: names the reader broke into pieces: a word cut short, a word lost in the middle ("Helianthu us sed oil" ->
  // HELIANTHUS ANNUUS SEED OIL, "Caprylic/Capri erde" -> CAPRYLIC/CAPRIC TRIGLYCERIDE). Word by word: the first word must fit
  // well, every read word must fit a later word of the name (the same, 1-2 letters wrong, its start or its end), at most
  // one word of the name may be missing. When two names fit the same, the common one comes first (COMMON_INCI).
  const COMMON_INCI = ('aqua|glycerin|cetearyl alcohol|glyceryl stearate|glyceryl stearate se|cetyl alcohol|stearyl alcohol|stearic acid|dimethicone|' +
    'cyclopentasiloxane|caprylic/capric triglyceride|paraffinum liquidum|petrolatum|isopropyl myristate|isopropyl palmitate|butylene glycol|' +
    'propylene glycol|pentylene glycol|caprylyl glycol|phenoxyethanol|ethylhexylglycerin|sodium benzoate|potassium sorbate|benzyl alcohol|' +
    'dehydroacetic acid|sodium hydroxide|citric acid|lactic acid|sodium chloride|sodium citrate|disodium edta|tetrasodium edta|' +
    'tetrasodium glutamate diacetate|carbomer|xanthan gum|sodium polyacrylate|acrylates/c10-30 alkyl acrylate crosspolymer|' +
    'ammonium acryloyldimethyltaurate/vp copolymer|hydroxyethylcellulose|tocopherol|tocopheryl acetate|panthenol|allantoin|niacinamide|' +
    'sodium hyaluronate|hyaluronic acid|urea|bisabolol|aloe barbadensis leaf juice|butyrospermum parkii butter|cocos nucifera oil|' +
    'helianthus annuus seed oil|prunus amygdalus dulcis oil|simmondsia chinensis seed oil|olea europaea fruit oil|argania spinosa kernel oil|' +
    'ricinus communis seed oil|glycine soja oil|persea gratissima oil|theobroma cacao seed butter|cera alba|lanolin|squalane|triethanolamine|' +
    'peg-100 stearate|peg-40 hydrogenated castor oil|peg-7 glyceryl cocoate|polysorbate 20|polysorbate 60|polysorbate 80|sorbitan stearate|' +
    'sorbitan olivate|cetearyl olivate|ceteareth-20|steareth-2|steareth-21|glyceryl oleate|glycol distearate|glycol stearate|' +
    'sodium laureth sulfate|sodium lauryl sulfate|cocamidopropyl betaine|coco-glucoside|decyl glucoside|lauryl glucoside|' +
    'sodium cocoyl isethionate|disodium laureth sulfosuccinate|sodium lauroyl sarcosinate|cocamide mea|cocamide dea|' +
    'peg-120 methyl glucose dioleate|polyquaternium-10|polyquaternium-7|guar hydroxypropyltrimonium chloride|behentrimonium chloride|' +
    'cetrimonium chloride|amodimethicone|dimethiconol|parfum|limonene|linalool|citronellol|geraniol|coumarin|hexyl cinnamal|' +
    'alpha-isomethyl ionone|benzyl salicylate|benzyl benzoate|citral|eugenol|butylphenyl methylpropional|hydroxycitronellal|isoeugenol|' +
    'cinnamal|farnesol|amyl cinnamal|titanium dioxide|zinc oxide|ci 77891|ci 77491|ci 77492|ci 77499|mica|silica|talc|kaolin|' +
    'magnesium stearate|zinc stearate|ethylhexyl methoxycinnamate|butyl methoxydibenzoylmethane|octocrylene|ethylhexyl salicylate|homosalate|' +
    'bis-ethylhexyloxyphenol methoxyphenyl triazine|diethylamino hydroxybenzoyl hexyl benzoate|ethylhexyl triazone|methylparaben|' +
    'propylparaben|ethylparaben|methylisothiazolinone|methylchloroisothiazolinone|chlorphenesin|sodium pca|betaine|sorbitol|trehalose|' +
    'maltodextrin|hydrolyzed wheat protein|hydrolyzed collagen|retinyl palmitate|ascorbic acid|sodium ascorbyl phosphate|ascorbyl palmitate|' +
    'ceramide np|cholesterol|phytosphingosine|sodium lauroyl lactylate|lecithin|hydrogenated lecithin|caprylyl/capryl glucoside|isohexadecane|' +
    'isononyl isononanoate|dicaprylyl carbonate|dicaprylyl ether|coco-caprylate/caprate|octyldodecanol|c12-15 alkyl benzoate|' +
    'hydrogenated polyisobutene|cyclohexasiloxane|dimethicone crosspolymer|polymethyl methacrylate|nylon-12|aluminum starch octenylsuccinate|' +
    'tapioca starch|zea mays starch|sodium gluconate|sodium phytate|trisodium ethylenediamine disuccinate|pentasodium pentetate|' +
    'aminomethyl propanol|stearamide amp|triolein|hydroxystearic acid|palmitic acid|myristic acid|lauric acid|behenyl alcohol|' +
    'myristyl alcohol|glyceryl caprylate|glyceryl laurate|polyglyceryl-3 diisostearate|sucrose stearate|arachidyl alcohol|' +
    'arachidyl glucoside|cetyl palmitate|hydrogenated castor oil|candelilla cera|copernicia cerifera cera|ozokerite|paraffin|menthol|' +
    'camphor|salicylic acid|glycolic acid|sodium lactate|potassium hydroxide|ammonium lauryl sulfate|sodium myreth sulfate|' +
    'sodium c14-16 olefin sulfonate|lauryl betaine|sodium cocoamphoacetate|disodium cocoamphodiacetate|glyceryl glucoside|propanediol|' +
    'hexylene glycol|dipropylene glycol|1,2-hexanediol|alcohol denat|alcohol|isopropyl alcohol|caprylyl glycol|stearyl alcohol').split('|');
  let byFirst = null, commonKeys = null;
  const words = s => norm(s).split(' ').filter(Boolean);
  function ensureFirst() {
    if (byFirst) return;
    byFirst = new Map(); commonKeys = new Map(COMMON_INCI.map((x, i) => [key(x), COMMON_INCI.length - i]));   // earlier in the list = more common
    for (const it of COS.items) {
      if ((it[3] || '').includes('o')) continue;          // old names are no guess
      const w = words(it[0]);
      if (w.length < 2 || w[0].length < 3) continue;
      const p = w[0].slice(0, 3);
      if (!byFirst.has(p)) byFirst.set(p, []);
      byFirst.get(p).push([w, it[0]]);
    }
  }
  function wordFit(r, t) {
    if (r === t) return 1;
    const m = t.length <= 5 ? 1 : Math.max(1, Math.floor(t.length * 0.25));
    if (r.length >= 3 && lev(r, t, m) <= m) return 0.9;
    if (r.length >= 3 && t.startsWith(r)) return 0.8;
    if (r.length >= 2 && t.length > r.length && t.endsWith(r)) return r.length >= 3 ? 0.7 : 0.5;
    if (r.length >= 4 && t.length > r.length + 1 && Math.min(lev(r, t.slice(-r.length), 1), lev(r, t.slice(-r.length - 1), 1)) <= 1) return 0.6;
    return 0;
  }
  function wordGuess(seg, n) {
    if (!cosIndex) return [];
    const from = String(seg || '').replace(/\s*[\[(].*$/, '').replace(/[\s*°¹²³†‡.:]+$/, '').replace(/^[\s*°.:\-–]+/, '');
    const k = key(from), r = words(from.replace(/[0158]/g, c => OCR_DIGIT[c]));
    if (r.length < 2 || r.length > 8 || k.length < 6 || /[а-я]/.test(k) || cosIndex.has(k) || r[0].length < 3) return [];
    ensureFirst();
    const hits = [];
    for (const [w, name] of byFirst.get(r[0].slice(0, 3)) || []) {
      if (w.length < r.length || w.length > r.length + 1) continue;
      const f0 = wordFit(r[0], w[0]);
      if (f0 < 0.8) continue;
      let sum = f0, j = 1, ok = true;
      for (let i = 1; i < r.length && ok; i++) {
        let best = 0, bj = -1;
        for (let jj = j; jj <= Math.min(w.length - 1, j + (w.length - r.length)); jj++) { const f = wordFit(r[i], w[jj]); if (f > best) { best = f; bj = jj; } }
        if (!best) ok = false; else { sum += best; j = bj + 1; }
      }
      if (!ok || r.join('').length < 0.4 * w.join('').length) continue;
      hits.push({ name, score: sum / w.length, common: commonKeys.get(key(name)) || 0 });
    }
    hits.sort((a, b) => b.score - a.score || b.common - a.common || a.name.length - b.name.length);
    return hits.filter(h => h.score >= 0.6).slice(0, n || 3).map(h => h.name);
  }
  // v2.33: the best guesses for an unclear cosmetic name: close spelling first (closest), then the word-by-word fit.
  // Among equally close spellings the common name comes first.
  function guessCosmetic(seg, n) {
    n = n || 3;
    let a = closest(seg, 6);
    if (a.length > 1) { ensureFirst(); const i = a.findIndex(x => commonKeys.has(key(x))); if (i > 0) a = [a[i]].concat(a.filter((x, j) => j !== i)); }
    const out = [];
    for (const x of a.concat(wordGuess(seg, n))) if (!out.includes(x)) out.push(x);
    return out.slice(0, n);
  }
  // v2.33: a food name the app does not know: the closest food names (Open Food Facts names, any language). [] when nothing is close.
  let foodByLen = null;
  function closestFood(seg, n) {
    if (!FOODNAMES) return [];
    const base = norm(String(seg || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\d+[.,]?\d*\s*%/g, ' '));
    if (base.length < 5 || FOODNAMES.has(base) || /\d/.test(base)) return [];
    if (!foodByLen) {
      foodByLen = new Map();
      for (const f of FOODNAMES) { if (f.length < 4 || /\d/.test(f)) continue; if (!foodByLen.has(f.length)) foodByLen.set(f.length, []); foodByLen.get(f.length).push(f); }
    }
    const max = base.length <= 7 ? 1 : Math.max(2, Math.floor(base.length * 0.2));
    const best = [];
    for (let len = base.length - max; len <= base.length + max; len++) {
      for (const f of foodByLen.get(len) || []) {
        if (f[0] !== base[0]) continue;
        const d = lev(base, f, max);
        if (d <= max) best.push([f, d]);
      }
    }
    return best.sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, n || 3).map(x => x[0]);
  }

  // v2.89 (user 5 Dec: "quick suggestions popping out so you can choose the one … make it 100%"): better guesses for a misread
  // food name, for the "Fix N names" list. Not used by the reading rules (capsNear keeps closestFood).
  // - Letters the photo reader mixes up cost 0.4, other changes 1: l/i/1, o/0, c/e, s/5, b/8, h/b, n/u, t/l, f/t, a/o, e/o, r/n, k/x,
  //   rn/m, and Cyrillic letters that look like Latin ones (захap -> захар).
  // - Names: Open Food Facts food names, additive names in all label languages, additive classes (Emulgator, Säuerungsmittel …).
  // - A name of several words is also fixed word by word ("Salz unjodierl" -> "Salz unjodiert"); that guess must be a known name.
  // - The guess keeps the label's own letters where they match (umlauts, capitals) and the text around the name ("(37 %)").
  const OCR_LOOK = new Set();
  ['li', 'l1', 'i1', 'o0', 'ce', 's5', 'b8', 'hb', 'nu', 'tl', 'ft', 'ao', 'eo', 'rn', 'kx', 'аa', 'еe', 'оo', 'рp', 'сc', 'хx', 'уy', 'иn', 'пn', 'шщ', 'ьъ', 'б6', 'з3', 'лп', 'ин', 'пн']
    .forEach(x => { OCR_LOOK.add(x); OCR_LOOK.add(x[1] + x[0]); });
  const ocrCost = (a, b) => (a === b ? 0 : OCR_LOOK.has(a + b) ? 0.4 : 1);
  function ocrDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= a.length; i++) {
      const cur = [i], pr = rows[i - 1];
      let mn = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(pr[j] + 1, cur[j - 1] + 1, pr[j - 1] + ocrCost(a[i - 1], b[j - 1]));
        if (i > 1 && a[i - 2] === 'r' && a[i - 1] === 'n' && b[j - 1] === 'm') v = Math.min(v, rows[i - 2][j - 1] + 0.4);
        if (j > 1 && b[j - 2] === 'r' && b[j - 1] === 'n' && a[i - 1] === 'm') v = Math.min(v, pr[j - 2] + 0.4);
        cur[j] = v;
        if (v < mn) mn = v;
      }
      if (mn > max) return max + 1;
      rows.push(cur);
    }
    return rows[a.length][b.length];
  }
  let guessIdx = null;
  function ensureGuessIdx() {
    if (guessIdx) return guessIdx;
    const names = new Set(), words = new Set();
    const add = n => { const k = norm(n); if (k.length < 3 || k.length > 50 || /^\d+$/.test(k)) return; names.add(k); for (const w of k.split(' ')) if (w.length >= 3 && !/\d/.test(w)) words.add(w); };
    if (FOODNAMES) for (const f of FOODNAMES) add(f);
    if (FOOD) for (const a of FOOD.additives) for (const l of Object.keys(a.n || {})) for (const nm of a.n[l]) add(nm);
    if (META && META.foodClasses) for (const c of META.foodClasses) for (const l of Object.keys(c)) add(c[l]);
    const byLen = set => { const m = new Map(); for (const k of set) { if (!m.has(k.length)) m.set(k.length, []); m.get(k.length).push(k); } return m; };
    guessIdx = { names, words, nameLen: byLen(names), wordLen: byLen(words) };
    return guessIdx;
  }
  const guessMax = n => (n <= 4 ? 0.8 : n <= 7 ? 1.4 : Math.max(2, n * 0.22));
  // v3.32 (Fix names card, measured 13 Dec on gold 1000): the names (and their words) the app knows, for the chips "tap the right name".
  // nameIndex(lex): the guess index + how many names hold each word (wf), names without their spaces (flat: "sunfloweroil"), and the
  // photo reader's word list (lex, data/lexicon.txt) as known words. nearName / nearWord / nearFlat: the closest by look-alike letters
  // (ocrDist); the first letter is right or a look-alike, or the last 3 letters are the same.
  let nameIx = null;
  const nameMax = n => (n <= 4 ? 0.8 : n <= 7 ? 1.4 : n * 0.25);
  const byLength = set => { const m = new Map(); for (const k of set) { if (!m.has(k.length)) m.set(k.length, []); m.get(k.length).push(k); } return m; };
  function nameIndex(lex) {
    if (!nameIx) {
      const g = ensureGuessIdx(), wf = new Map(), flat = new Map(), flatAll = new Map();
      for (const k of g.names) {
        const ws = k.split(' ');
        for (const w of new Set(ws)) wf.set(w, (wf.get(w) || 0) + 1);
        const f = k.replace(/ /g, '');
        if (!flatAll.has(f)) flatAll.set(f, k);
        if (ws.length > 1 && !flat.has(f)) flat.set(f, k);
      }
      nameIx = { names: g.names, nameLen: g.nameLen, words: g.words, allW: new Set(g.words), wordLen: g.wordLen, wf, flat, flatAll, flatLen: byLength(flatAll.keys()), lex: false };
    }
    if (lex && !nameIx.lex) {                                   // the reader's word list, once it is loaded
      for (const w of lex) if (w && w.length >= 3 && !/\d/.test(w)) nameIx.allW.add(w);
      nameIx.wordLen = byLength(nameIx.allW); nameIx.lex = true;
    }
    return nameIx;
  }
  const startOk = (q, k) => ocrCost(q[0], k[0]) < 1 || (q.length >= 3 && k.length >= 3 && q.slice(-3) === k.slice(-3));
  function nearIn(q, byLen, max, lim, wf) {
    const out = [];
    for (let L = q.length - Math.ceil(max); L <= q.length + Math.ceil(max); L++) for (const k of byLen.get(L) || []) {
      if (k === q || !startOk(q, k)) continue;
      const d = ocrDist(q, k, max);
      if (d <= max) out.push([d, k]);
    }
    return out.sort((a, b) => a[0] - b[0] || (wf.get(b[1]) || 0) - (wf.get(a[1]) || 0)).slice(0, lim || 4);
  }
  const nearName = (q, max, lim) => { const ix = nameIndex(); return nearIn(q, ix.nameLen, max == null ? nameMax(q.length) : max, lim || 12, ix.wf); };
  const nearWord = (q, max, lim) => { const ix = nameIndex(); return nearIn(q, ix.wordLen, max == null ? nameMax(q.length) : max, lim || 4, ix.wf); };
  const nearFlat = (q, max, lim) => { const ix = nameIndex(); return nearIn(q, ix.flatLen, max == null ? Math.max(1.4, q.length * 0.25) : max, lim || 4, ix.wf).map(([d, f]) => [d, ix.flatAll.get(f)]); };
  const joinedName = q => { const ix = nameIndex(); return ix.flat.get(String(q || '').replace(/ /g, '')) || null; };
  function nearKeys(q, byLen, max, lim) {
    const out = [];
    for (let len = q.length - Math.ceil(max); len <= q.length + Math.ceil(max); len++) {
      for (const k of byLen.get(len) || []) {
        if (ocrCost(q[0], k[0]) >= 1 && !(q.length > 1 && ocrCost(q[1], k[0]) === 0)) continue;   // the first letter is right or a look-alike (or lost)
        const d = ocrDist(q, k, max);
        if (d <= max) out.push([d, k]);
      }
    }
    return out.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, lim);
  }
  // the label's word with the guess's letters: matching letters stay as on the label ("Sonnenbiumenöl" -> "Sonnenblumenöl")
  function keepLetters(orig, k) {
    const src = [];
    for (const ch of orig) {
      if (ch === 'ß') { src.push(['s', 'ß'], ['s', '']); continue; }
      const m = ch.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ё/g, 'е');
      if (/^[a-z0-9а-я]$/.test(m)) src.push([m, ch]);
    }
    const A = src.map(x => x[0]), B = [...k], D = [Array.from({ length: B.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= A.length; i++) { D.push([i]); for (let j = 1; j <= B.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)); }
    const caps = (orig.match(/\p{Lu}/gu) || []).length > (orig.match(/\p{Ll}/gu) || []).length;
    const out = [];
    let i = A.length, j = B.length;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)) {
        out.push(A[i - 1] === B[j - 1] ? src[i - 1][1] : caps ? B[j - 1].toUpperCase() : B[j - 1]); i--; j--;
      } else if (j > 0 && (i === 0 || D[i][j] === D[i][j - 1] + 1)) { out.push(caps ? B[j - 1].toUpperCase() : B[j - 1]); j--; }
      else i--;
    }
    let w = out.reverse().join('');
    if (!caps && /^\p{Lu}/u.test(orig)) w = w.charAt(0).toUpperCase() + w.slice(1);
    return w;
  }
  // put the guessed words in place of the label's words; brackets, percentages and marks around them stay
  function rebuildGuess(seg, from, to) {
    const toks = [], rx = /[\p{L}\p{N}]+/gu;
    let m;
    while ((m = rx.exec(seg))) toks.push({ s: m.index, e: m.index + m[0].length, w: m[0], k: norm(m[0]) });
    const fw = from.split(' '), tw = to.split(' ');
    for (let i = 0; i + fw.length <= toks.length; i++) {
      if (!fw.every((w, j) => toks[i + j].k === w)) continue;
      const span = toks.slice(i, i + fw.length);
      let mid;
      if (fw.length === tw.length) mid = span.map((t0, j) => keepLetters(t0.w, tw[j])).reduce((acc, w, j) => acc + (j ? seg.slice(span[j - 1].e, span[j].s) : '') + w, '');
      else mid = keepLetters(seg.slice(span[0].s, span[span.length - 1].e), to);
      return seg.slice(0, span[0].s) + mid + seg.slice(span[span.length - 1].e);
    }
    return /^\p{Lu}/u.test(String(seg).trim()) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
  }
  function guessFood(seg, n) {
    n = n || 3;
    if (!FOODNAMES || !FOOD) return [];
    const base = norm(String(seg || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\d+[.,]?\d*\s*%/g, ' '));
    if (base.replace(/[\s\d]/g, '').length < 3) return [];
    const ix = ensureGuessIdx(), knownName = s => knownFood(s) || checkFood(s, 'en').additives.length > 0;
    if (ix.names.has(base) || knownName(base)) return [];
    let c = /\d/.test(base) ? [] : nearKeys(base, ix.nameLen, guessMax(base.length), 6).map(([d, k]) => ({ d, k }));
    const ws = base.split(' ');
    if (ws.length > 1 && ws.length <= 6) {
      const alts = ws.map(w => (ix.words.has(w) || w.length < 3 || /\d/.test(w) ? [[0, w]] : nearKeys(w, ix.wordLen, guessMax(w.length), 3)));
      if (alts.every(a => a.length)) {
        let cur = [[0, []]];
        for (const a of alts) { const nx = []; for (const [d, p] of cur) for (const [d2, w] of a) nx.push([d + d2, p.concat(w)]); cur = nx.sort((x, y) => x[0] - y[0]).slice(0, 12); }
        for (const [d, p] of cur) { const k = p.join(' '); if (d > 0 && knownName(k)) c.push({ d, k }); }
      }
    }
    const seen = new Set(), out = [];
    c.sort((a, b) => a.d - b.d || a.k.length - b.k.length);
    const sameWords = c.length && c[0].k.split(' ').length === ws.length;
    for (const x of c) {
      const flat = x.k.replace(/ /g, '');
      if (seen.has(flat) || x.d > c[0].d + 1) continue;   // only guesses about as close as the best one ("Glukossirap" is not)
      if (sameWords && x.k.split(' ').length !== ws.length) continue;   // "Kakaomase": "Kakaomasse", not "Kakao masa"
      seen.add(flat);
      out.push(rebuildGuess(String(seg), base, x.k));
      if (out.length === n) break;
    }
    return out;
  }

  // v2.25: known names that stand inside running text ("... Gefahr. SODIUM C14-16 OLEFIN SULFONATE. Enthält MENTHA ARVENSIS LEAF OIL. ..."),
  // exact matches only. Long names (12+ letters) count alone; a regulated allergen (Menthol, Limonene) counts from 6 letters.
  function findNames(seg) {
    if (!cosIndex) return [];
    const words = String(seg || '').split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
    const keys = words.map(w => key(w)), out = [];
    for (let i = 0; i < words.length;) {
      let hit = null;
      for (let j = Math.min(words.length - 1, i + 5); j >= i && !hit; j--) {
        const k = keys.slice(i, j + 1).join('');
        const rec = k.length >= 6 ? cosIndex.get(k) : null;
        if (rec && (k.length >= 12 || String(rec[3] || '').includes('a'))) hit = { j, name: rec[0] };
      }
      if (hit) { if (!out.includes(hit.name)) out.push(hit.name); i = hit.j + 1; } else i++;
    }
    return out;
  }

  // v2.21.1: a block of text that holds one or more known names with a little noise around them ("ALLA SODIUM CETEARYL SULFF MIC ACID").
  // Returns [{ from, to }] for the names found inside, and "rest" pieces that stay as they are. null when nothing clear is inside.
  function findInside(seg) {
    if (!cosIndex) return null;
    ensureFuzzy();
    const words = String(seg || '').trim().split(/\s+/).filter(Boolean);
    if (words.length < 2) return null;
    const keys = words.map(w => key(w));
    const used = new Array(words.length).fill(false), found = [];
    const tryWin = (i, j) => {
      const k = keys.slice(i, j + 1).join('');
      if (k.length < 8) return null;
      if (cosIndex.has(k)) return cosIndex.get(k)[0];                                  // exact
      const max = k.length >= 15 ? Math.max(2, Math.floor(k.length * 0.18)) : k.length >= 10 ? 1 : 0;
      let best = null, tie = false;
      for (let len = k.length - max; len <= k.length + max; len++) {
        for (const [nk, name] of fuzzyByLen.get(len) || []) {
          if (max && (nk[0] === k[0] || k.length >= 15)) {
            const d = lev(k, nk, max);
            if (d <= max) { const it = cosIndex.get(nk); if (!best || d < best.d) { best = { d, it }; tie = false; } else if (d === best.d && it !== best.it) tie = true; }
          }
        }
      }
      if (best && !tie && best.it) return best.it[0];
      if (k.length >= 10) {                                                            // the start or the end of a name is cut off at the edge of the photo
        const hits = new Set();
        for (const [len, arr] of fuzzyByLen) if (len > k.length) for (const [nk] of arr) if (nk.endsWith(k) || nk.startsWith(k)) { const it = cosIndex.get(nk); if (it) hits.add(it[0]); }
        if (hits.size === 1) return [...hits][0];
      }
      return null;
    };
    for (let len = Math.min(5, words.length); len >= 1; len--) {
      for (let i = 0; i + len <= words.length; i++) {
        if (used.slice(i, i + len).some(Boolean)) continue;
        const to = tryWin(i, i + len - 1);
        if (to) { for (let x = i; x < i + len; x++) used[x] = true; found.push({ at: i, to, from: words.slice(i, i + len).join(' ') }); }
      }
    }
    if (!found.length) return null;
    const total = keys.join('').length, got = found.reduce((n, f) => n + f.from.replace(/[^\p{L}\p{N}]/gu, '').length, 0);
    if (got / Math.max(1, total) < 0.6) return null;
    found.sort((a, b) => a.at - b.at);
    const out = []; let w = 0;
    const rest = (a, b) => { const r = words.slice(a, b).join(' '); if ((r.match(/\p{L}/gu) || []).length >= 5) out.push({ rest: r }); };
    for (const f of found) { rest(w, f.at); out.push({ from: f.from, to: f.to }); w = f.at + f.from.split(/\s+/).length; }
    rest(w, words.length);
    return out;
  }

  // ---------- search one ingredient (name, alias or E-number)
  let cosKeys = null;
  // v2.70 (user 30 Nov: typed "Натриев" and got English names, "I want to see it in German too if I start typing"):
  // a food hit also says WHICH name matched (hit) and in which language (lang). Languages are tried in the order
  // uiLang, en, de, bg, then the rest, so on a tie the app language wins. A side name ("натриев хлорофилин" of E140)
  // ranks after a main name ("Натриев бензоат" of E211): + 0.5.
  function search(q, limit, uiLang) {
    limit = limit || 30;
    const nq = norm(q), kq = nq.replace(/ /g, '');
    if (kq.length < 2) return [];
    if (!cosKeys) {
      cosKeys = COS.items.map(it => [key(it[0]), it[0], it[2] || 'n']);
      for (const [alias, inci] of Object.entries(COS.aliases)) {
        const it = cosIndex.get(key(inci));
        if (it) cosKeys.push([key(alias), it[0], it[2] || 'n']);
      }
    }
    const hits = new Map();
    const add = (score, id, kind, name, level, hit, lang) => {
      const k = kind + ':' + id, old = hits.get(k);
      if (!old || score < old.score) hits.set(k, { score, id, kind, name, level, hit, lang });
    };
    const firstLangs = [uiLang, 'en', 'de', 'bg'].filter(Boolean);
    const em = kq.match(/^e(\d{3,4}[a-z]?)$/);
    if (em) { const a = eIndex.get('e' + em[1]); if (a) add(0, a.e, 'food', a.e.toUpperCase(), a.lv); }
    for (const a of FOOD.additives) {
      const langs = [...new Set(Object.keys(a.n).concat(Object.keys(EXTRA_ADDITIVE_NAMES[a.e] || {})))]
        .sort((x, y) => ((firstLangs.indexOf(x) + 99) % 99) - ((firstLangs.indexOf(y) + 99) % 99));
      for (const lang of langs) additiveNames(a, lang).forEach((n, idx) => {
        const t = norm(n), i = t.indexOf(nq);
        if (i >= 0) add((t === nq ? 1 : i === 0 ? 2 : 4) + (idx ? 0.5 : 0), a.e, 'food', a.e.toUpperCase(), a.lv, n, lang);
      });
    }
    // A full E-number ("e 250") means a food additive: no cosmetic names that only contain the letters ("…peptide-250")
    if (!em) for (const [k, name, level] of cosKeys) {
      const i = k.indexOf(kq);
      if (i >= 0) add(k === kq ? 1 : i === 0 ? 2 : 4, name, 'cosmetic', name, level);
    }
    return [...hits.values()].sort((x, y) => (x.score - y.score) || (x.name.length - y.name.length)).slice(0, limit);
  }

  // ---------- v2.35: suggestions while typing ("Type the ingredients")
  // Exact name first, then names that start with the letters, then names with a word that starts with them; the alphabet
  // of the typed letters first, shorter names first. Food: E-numbers, additive names (all label languages in the data) and the
  // Open Food Facts food names (names-food.json). Cosmetics / household: CosIng names and aliases.
  // Returns [{ name, e }] (e = "E223" for an additive).
  function suggestNames(q, kind, limit, lang) {
    limit = limit || 5;
    const nq = norm(q), kq = nq.replace(/ /g, '');
    if (kq.length < 2 || !FOOD) return [];
    const cyr = /[Ѐ-ӿ]/.test(q), c = [];
    const sc = t => (t === nq ? 0 : t.startsWith(nq) ? 1 : t.includes(' ' + nq) ? 3 : -1);
    const alpha = t => (/[Ѐ-ӿ]/.test(t) === cyr ? 0 : 2);
    if (kind === 'cosmetic' || kind === 'household') {
      for (const h of search(q, 200)) if (h.kind === 'cosmetic') c.push({ name: h.name, s: h.score + h.name.length / 1000 });
    } else {
      const em = kq.match(/^e(\d{0,4}[a-z]?)$/);
      for (const a of FOOD.additives) {
        if (em) {
          if (a.e.startsWith('e' + em[1])) c.push({ name: (a.n[lang] || a.n.en || [a.e])[0], e: a.e.toUpperCase(), s: a.e.length });
          continue;
        }
        let best = null;
        for (const l of Object.keys(a.n)) for (const nm of a.n[l]) {
          const x = sc(norm(nm));
          if (x >= 0 && (!best || x + alpha(nm) < best.s)) best = { name: nm, e: a.e.toUpperCase(), s: x + alpha(nm) + 0.5 };
        }
        if (best) c.push(best);
      }
      if (!em && FOODNAMES) for (const nm of FOODNAMES) {
        const x = sc(nm);
        if (x >= 0) c.push({ name: nm.charAt(0).toUpperCase() + nm.slice(1), s: x + alpha(nm) + nm.length / 1000 });
      }
    }
    const best = new Map();
    for (const x of c) {
      const k = norm(x.name), o = best.get(k);
      if (!o) best.set(k, x);
      else { if (x.s < o.s) { o.s = x.s; o.name = x.name; } if (x.e && !o.e) o.e = x.e; }
    }
    return [...best.values()].sort((a, b) => a.s - b.s).slice(0, limit).map(x => ({ name: x.name, e: x.e || null }));
  }

  // ---------- a food additive -> the cosmetic name with the same English name (E901 "beeswax" -> BEESWAX)
  // Used when you teach the app a name: "Bienenwachs" or "пчелен восък" are additive names, and lead to the cosmetic entry.
  function foodToCosmetic(e) {
    const a = eIndex && eIndex.get(String(e || '').toLowerCase());
    if (!a || !cosIndex) return [];
    const out = [];
    for (const n of (a.n && a.n.en) || []) {
      const it = cosIndex.get(key(n));
      if (it && !out.includes(it[0])) out.push(it[0]);
    }
    return out;
  }

  // v3.27 (shop photos 12 Dec, Kelly's Mini Fritts "pflanzliche Öle (Sonnenblume, Raps in veränderlichen Anteilen)"): a vegetable
  // oil or fat named by its plants in brackets IS that plant's oil. oilNames(text) gives the usual oil names (EN/DE/BG/RO, the
  // languages of "your list") for every "oil/fat head (plants)" in the text, so the list finds "sunflower oil" in "vegetable oil
  // (sunflower)", "Pflanzenöl: Raps", "растително масло (слънчогледово)", "huiles végétales (tournesol, colza)". Only for matching.
  const OIL_HEAD = /(?:^|[^\p{L}])(?:\p{L}*öle?|\p{L}*oel|oils?|\p{L}*fette?|fats?|масл[оа]|мазнин\p{L}*|huiles?|graisses?|oli[oe]?|grassi|ulei(?:uri)?|grăsimi|olej[ea]?|tłuszcz[eya]?|olaj(?:ok)?|zsír(?:ok)?|ulj[ea]|masti?|aceites?|grasas?|olien?|vetten|vet|olj[ae]r?|öljy[t]?|rasvad?|tuky?|eļļas?|aliej(?:ai|us))(?!\p{L})/iu;
  const OIL_SRC = {
    sunflower: [/sonnenblum|sunflower|сл[ъь]нчоглед|подсолнеч|tournesol|girasol|floarea.soarelui|słonecznik|slunecnic|slnecnic|napraforg|suncokret|soncnic|zonnebloem|solsikke|solros|auringonkuk|paevalill|saulespuk|saulegraz/,
      ['sunflower oil', 'sunflower seed oil', 'sonnenblumenöl', 'слънчогледово масло', 'ulei de floarea-soarelui']],
    rapeseed: [/(?<![a-z])raps|rapeseed|canola|рапи[цч]|рапс|colza|rapit|rzepak|repk|repce|repic|koolzaad|rypsi/,
      ['rapeseed oil', 'canola oil', 'rapsöl', 'рапично масло', 'рапицово масло', 'ulei de rapiță']],
    soy: [/(?<![a-z])(?:soj|soy|soia|szoja)|(?<![а-я])со[яе]/, ['soybean oil', 'soya oil', 'soy oil', 'sojaöl', 'соево масло', 'ulei de soia']],
    corn: [/(?<![a-z])(?:mais|corn|maize|majs)|царевич|porumb|kukurydz|kukuric|kukoric|kukuruz|koruz/,
      ['corn oil', 'maize oil', 'maiskeimöl', 'maisöl', 'царевично масло', 'ulei de porumb']],
    cotton: [/baumwoll|cotton|памуч|coton|bumbac|bawełn|bavln/, ['cottonseed oil', 'baumwollsaatöl', 'памучно масло', 'ulei din semințe de bumbac']],
    grape: [/traubenkern|grape ?seed|гроздов|pepins de raisin|vinacciol|seminte de struguri|druivenpit/,
      ['grapeseed oil', 'grape seed oil', 'traubenkernöl', 'гроздово масло', 'ulei din semințe de struguri']],
    safflower: [/distel|saflor|safflower|шафранк|carthame|cartamo|sofranel/, ['safflower oil', 'distelöl', 'масло от шафранка', 'ulei de șofrănel']],
    ricebran: [/reiskeim|reiskleie|rice bran|оризов|son de riz|crusca di riso/, ['rice bran oil', 'reiskeimöl', 'оризово масло', 'ulei de tărâțe de orez']]
  };
  const fold = s => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
  function oilNames(text) {
    const out = new Set(), tx = String(text || '');
    const take = (head, src) => {
      if (!OIL_HEAD.test(head) || /\.(?!\d)/.test(head) || head.trim().split(/\s+/).length > 4) return;   // "Zitronengrasöl. Kann enthalten (Soja)" = no
      const f = fold(src);
      if (/kann|enth|may |contain|spur|trace|peut|може|следи|urme/.test(f)) return;
      for (const k in OIL_SRC) if (OIL_SRC[k][0].test(f)) OIL_SRC[k][1].forEach(n => out.add(n));
    };
    for (const m of tx.matchAll(/([^,;:()[\]]{1,40})[([]([^()[\]]{1,200})[)\]]/gu)) take(m[1], m[2]);
    for (const m of tx.matchAll(/([^,;:()[\]]{1,40}):\s*([^,;:()[\]]{1,60})/gu)) take(m[1], m[2]);
    return [...out];
  }

  const api = { load, norm, splitIngredients, labelSegments, isHead, unHead, headCount, checkCosmetic, checkDoses, checkSupplementForms, isMedicine, oilNames, checkExcipients, emaSource: () => EMA && EMA.source,
    addName: (e, lang) => { const a = eIndex && eIndex.get(String(e).toLowerCase()); return (a && additiveNames(a, lang)[0]) || null; },   // v2.71
    checkAnnex3, excipientMatch: (id, s) => { const it = EMA && EMA.items.find(x => x.id === id); return !!(it && it.rx.test(String(s || ''))); }, suggestCosmetic, closest, wordGuess, guessCosmetic, closestFood, guessFood, splitGlued, findInside, ocrDist, rebuildGuess,
    foodExact: s => !!FOODNAMES && FOODNAMES.has(norm(s)), cosExact: s => !!cosIndex && cosIndex.has(key(s)),   // v2.80: exact names only
    findNames, checkFood, knownFood, suggestNames, cosAllergens, foodAllergens, search, foodToCosmetic, meta: () => META, SEV,
    fixScript, addWords,   // v2.97
    lineSplit, nameIndex, nearName, nearWord, nearFlat, joinedName, nameMax };   // v3.32
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCDB = api;
})(typeof window !== 'undefined' ? window : globalThis);
