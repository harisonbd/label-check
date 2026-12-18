/* Label Check v2 – app logic. Plain JavaScript, no libraries.
   Uses LCDB (db.js) for the ingredient database and LC_TEXT (i18n.js) for the screen texts.
   Parts: settings, storage, texts, matching, analysis, product lookup, screens, detail, lists, camera, start. */
'use strict';

(() => {
  // ---------- Settings ----------
  const OFF = 'https://world.openfoodfacts.org';
  const OBF = 'https://world.openbeautyfacts.org';
  const FIELDS = [
    'code', 'product_name', 'product_name_de', 'product_name_en', 'product_name_bg', 'generic_name', 'brands',
    'image_front_small_url', 'image_small_url', 'image_ingredients_small_url',
    'ingredients_text', 'ingredients_text_de', 'ingredients_text_en', 'ingredients_text_bg',
    'ingredients_tags', 'additives_tags', 'allergens_tags', 'traces_tags', 'ingredients_analysis_tags',
    'nutriscore_grade', 'nova_group', 'last_modified_t', 'nutriments', 'categories_tags', 'quantity'
  ].join(',');
  const CACHE_DAYS = 7;
  const MAX_PRODUCTS = 1000;     // v2.28 (was 300)
  const MAX_HISTORY = 100;
  const PROMPT =
    'Read the ingredient list on this product label.\n' +
    'Reply with the ingredients only, as plain text, separated by commas, in the language on the label.\n' +
    'If the label is not in English, add one more line that starts with "EN:" and gives the English translation.';

  // v2.22: the first lines of the one file the user sends to Claude (Claude reads this note, then the JSON below it)
  // v2.65: for a product found by barcode (no photos): ask Claude to check the database list and the verdict
  const CLAUDE_NOTE_DB =
    'NOTE FOR CLAUDE: This file comes from the Label Check app (one product found by barcode in a product database). The JSON below has the list from the database ("text"), how the app split and checked it ("rows"), and its verdict.\n' +
    'Please: 1) check the list and the verdict, 2) tell me what looks wrong and why (also a wrong product name). Keep the answer short. Plain English.\n\n';
  const CLAUDE_NOTE =
    'NOTE FOR CLAUDE: This file comes from the Label Check app (one product scan). The JSON below has: what the app read ("text", "rows", "frames"), its verdict, and the label photos ("photos", base64 JPEG).\n' +
    'Please: 1) read the ingredient list from the photos yourself, 2) compare it with "text" and "rows", 3) tell me which names the app missed or misread and why, 4) give the correct list.\n' +
    'Keep the answer short. Plain English.\n\n';

  const QUICK_PICKS = [
    'palm oil, palm fat, palm kernel*, palmöl, palmfett, palmkern*, палмово масло, палмова мазнина, палмов*' +
      // v2.69 (user 30 Nov, Tuc: "graisse de palme" was not found): FR IT ES NL PL HR CS SK SL HU RO Nordic FI PT, palm olein / stearin
      ', palm olein, palmolein, palm stearin, palmstearin, palm nuts, huile de palme, graisse de palme, palmiste*, huile de palmiste, olio di palma, grasso di palma, palmisti, olio di palmisto' +
      ', aceite de palma, grasa de palma, aceite de palmiste, palmolie, palmvet, palmpitolie, palmpitvet, olej palmowy, tłuszcz palmowy, palmino ulje, palmina mast, palmový olej, palmový tuk' +
      ', palmovo olje, palmova maščoba, pálmaolaj, pálmazsír, ulei de palmier, grăsime de palmier, palmolja, palmeolie, palmefedt, palmeolje, palmuöljy, palmurasva, óleo de palma, gordura de palma',
    'glucose-fructose syrup, glukose-fruktose-sirup, isoglucose, глюкозо-фруктозен сироп',
    'alcohol denat, alkohol denat',
    'silicones, dimethicone, *methicone, *siloxane',
    'sodium lauryl sulfate, sodium laureth sulfate, sls, sles'
  ];

  // v2.41: profile chips. One tap adds or removes a whole group of names in your avoid list (EN / DE / BG / RO names).
  const PRESETS = {
    food: [
      { key: 'seed', name: { en: 'Seed oils', de: 'Saatenöle', bg: 'Семенни масла' }, terms: 'sunflower oil, sunflower seed oil, rapeseed oil, canola oil, soybean oil, soya oil, soya bean oil, corn oil, maize oil, cottonseed oil, grapeseed oil, grape seed oil, safflower oil, rice bran oil, sonnenblumenöl, rapsöl, sojaöl, maiskeimöl, maisöl, baumwollsaatöl, traubenkernöl, distelöl, reiskeimöl, слънчогледово масло, рапично масло, рапицово масло, соево масло, царевично масло, памучно масло, гроздово масло, шафраново масло, оризово масло, ulei de floarea-soarelui, ulei de rapiță, ulei de soia, ulei de porumb' +
        // v2.67: more languages (labels in Austria often have FR / IT / ES / NL / PL / HR / CZ / SK / SL / HU / Nordic text)
        ', sojabohnenöl, sonnenblumenkernöl, rapssaatöl, safloröl, färberdistelöl, huile de tournesol, huile de colza, huile de soja, huile de maïs, huile de coton, huile de pépins de raisin, huile de carthame, huile de son de riz' +
        ', olio di girasole, olio di semi di girasole, olio di colza, olio di soia, olio di semi di soia, olio di mais, olio di semi di mais, olio di semi di cotone, olio di vinaccioli, olio di cartamo, olio di riso, olio di semi, olio di semi vari' +
        ', aceite de girasol, aceite de colza, aceite de soja, aceite de maíz, aceite de algodón, aceite de semilla de uva, aceite de pepita de uva, aceite de cártamo, aceite de salvado de arroz, aceite de semillas' +
        ', zonnebloemolie, koolzaadolie, raapzaadolie, sojaolie, maisolie, katoenzaadolie, druivenpitolie, saffloerolie, rijstzemelolie' +
        ', olej słonecznikowy, olej rzepakowy, olej sojowy, olej kukurydziany, olej z pestek winogron, olej bawełniany, suncokretovo ulje, ulje suncokreta, repičino ulje, ulje repice, sojino ulje, kukuruzno ulje' +
        ', slunečnicový olej, řepkový olej, sójový olej, kukuřičný olej, slnečnicový olej, repkový olej, kukuričný olej, sončnično olje, repično olje, sojino olje, koruzno olje' +
        ', napraforgóolaj, napraforgó olaj, repceolaj, repce olaj, szójaolaj, kukoricaolaj, solrosolja, rapsolja, sojaolja, majsolja, solsikkeolie, rapsolie, sojaolie, majsolie' +
        ', solsikkeolje, rapsolje, soyaolje, maisolje, auringonkukkaöljy, rypsiöljy, rapsiöljy, soijaöljy, maissiöljy, óleo de girassol, óleo de colza, óleo de soja, óleo de milho' },
      { key: 'palm', legacy: 'palm oil', name: { en: 'Palm oil', de: 'Palmöl', bg: 'Палмово масло' }, terms: QUICK_PICKS[0] },
      { key: 'sugar', name: { en: 'Added sugar', de: 'Zugesetzter Zucker', bg: 'Добавена захар' }, terms: 'sugar, cane sugar, brown sugar, glucose syrup, glucose-fructose syrup, fructose-glucose syrup, dextrose, fructose, invert sugar, corn syrup, zucker, rohrzucker, glukosesirup, glucosesirup, glukose-fruktose-sirup, fruktose, invertzucker, захар, тръстикова захар, кафява захар, глюкозен сироп, глюкозо-фруктозен сироп, фруктозо-глюкозен сироп, декстроза, фруктоза, инвертна захар, zahăr, sirop de glucoză' },
      { key: 'sweet', name: { en: 'Sweeteners', de: 'Süßstoffe', bg: 'Подсладители' }, terms: 'aspartame, acesulfame*, sucralose, saccharin*, cyclamat*, steviol*, sorbitol, maltitol, xylitol, erythritol, isomalt, mannitol, lactitol, neotame, aspartam, acesulfam*, sorbit, maltit, xylit, erythrit, аспартам, ацесулфам*, сукралоза, захарин, цикламат*, стевиол*, сорбитол, малтитол, ксилитол, еритритол, изомалт, манитол, лактитол' },
      { key: 'msg', name: { en: 'Glutamate (E621)', de: 'Glutamat (E621)', bg: 'Глутамат (E621)' }, terms: 'e621, monosodium glutamate, mononatriumglutamat, natriumglutamat, мононатриев глутамат, натриев глутамат, glutamat monosodic' },
      { key: 'nitrite', name: { en: 'Nitrites and nitrates', de: 'Nitrite und Nitrate', bg: 'Нитрити и нитрати' }, terms: 'e249, e250, e251, e252, sodium nitrite, potassium nitrite, sodium nitrate, potassium nitrate, natriumnitrit, kaliumnitrit, natriumnitrat, kaliumnitrat, nitritpökelsalz, натриев нитрит, калиев нитрит, натриев нитрат, калиев нитрат, nitrit de sodiu, nitrat de potasiu' }
    ],
    cos: [
      { key: 'alcohol', legacy: 'alcohol denat', name: { en: 'Alcohol (denat.)', de: 'Alkohol (denat.)', bg: 'Алкохол (денат.)' }, terms: QUICK_PICKS[2] },
      { key: 'silicones', legacy: 'silicones', name: { en: 'Silicones', de: 'Silikone', bg: 'Силикони' }, terms: QUICK_PICKS[3] },
      { key: 'sls', legacy: 'sodium lauryl sulfate', name: { en: 'SLS / SLES', de: 'SLS / SLES', bg: 'SLS / SLES' }, terms: QUICK_PICKS[4] },
      { key: 'parabens', name: { en: 'Parabens', de: 'Parabene', bg: 'Парабени' }, terms: 'parabens, *paraben, parabene, парабен*' }
    ]
  };
  // v3.42 (user 17 Dec: "the foods I think have more stuff we might want to avoid", "Diet other options? Keto?"): groups.js has 18 more
  // food groups and 3 diets (names in 15 label languages, built by tools/build_groups.js). They count for food only, not for traces.
  const GROUPS2 = window.LC_GROUPS || { food: [], diet: [], words: '' };
  const FOOD_ORDER = ['sugar', 'gfs', 'sweet', 'malto', 'palm', 'seed', 'hard', 'msg', 'yeast', 'flav', 'colour', 'pres', 'nitrite', 'emul', 'phos', 'carr', 'starch', 'bha', 'caff', 'alc', 'pork', 'gel', 'insect', 'onion'];
  PRESETS.food = PRESETS.food.concat(GROUPS2.food).sort((a, b) => FOOD_ORDER.indexOf(a.key) - FOOD_ORDER.indexOf(b.key));
  PRESETS.diet = GROUPS2.diet;
  const ALL_PRESETS = PRESETS.food.concat(PRESETS.cos, PRESETS.diet), presetBy = key => ALL_PRESETS.find(x => x.key === key) || null;
  const inLang = o => (o ? o[LANG] || o.en : '');
  const POLYOLS = new Set(['e420', 'e421', 'e953', 'e964', 'e965', 'e966', 'e967', 'e968']);   // sugar alcohols: on the label they count as carbohydrates
  const ALG_TOP = ['gluten', 'milk', 'eggs', 'nuts', 'peanuts', 'soybeans', 'sesame-seeds', 'fish'];

  // Vegan check (food): allergens that always come from animals, and animal ingredient words (EN / DE / BG).
  const ANIMAL_ALLERGENS = ['milk', 'eggs', 'fish', 'crustaceans', 'molluscs'];
  const ANIMAL_TERMS = [
    'meat', 'pork', 'beef', 'veal', 'lamb', 'mutton', 'chicken', 'turkey', 'duck', 'bacon', 'ham', 'salami', 'gelatin', 'gelatine',
    'lard', 'tallow', 'suet', 'honey', 'beeswax', 'anchovy', 'anchovies', 'tuna', 'salmon', 'cod', 'collagen', 'carmine', 'cochineal',
    'shellac', 'isinglass', 'bone*', 'whey', 'casein*', 'cheese',
    'fleisch', 'fleisch*', 'schweinefleisch', 'rindfleisch', 'kalbfleisch', 'lammfleisch', 'putenfleisch', 'hühnerfleisch',
    'geflügelfleisch', 'hackfleisch', 'hähnchen*', 'huhn', 'pute', 'speck', 'schinken', 'schmalz', 'schweineschmalz', 'talg', 'rindertalg',
    'honig', 'bienenwachs', 'sardelle*', 'thunfisch', 'lachs', 'kollagen', 'schellack', 'karmin', 'molke*', 'käse', 'kase',
    'месо', 'свинско', 'свинска', 'телешко', 'говеждо', 'пилешко', 'пилешки', 'пуешко', 'агнешко', 'бекон', 'шунка', 'салам',
    'желатин', 'свинска мас', 'лой', 'пчелен мед', 'пчелен восък', 'аншоа', 'риба тон', 'сьомга', 'колаген', 'кармин', 'суроватка', 'сирене', 'масло краве'
  ];

  // One order and one colour everywhere: tiles, strip and groups.
  const GROUPS = ['red', 'orange', 'info', 'nodata', 'green'];   // nodata (grey): a cosmetic name the app does not know
  const LEVEL_GROUP = { b: 'red', c: 'orange', u: 'orange', r: 'info', n: 'green' };
  const SEV = { b: 5, c: 4, u: 3, r: 2, n: 1 };
  const VERDICT_DOT = { avoid: 'g-red', check: 'g-orange', ok: 'g-green', okyou: 'g-acc', partial: 'g-grey', unknown: 'g-grey' };
  // v2.85 (user 4 Dec: "its like the Spezi is good"; mockup "OK for me", chose "B · OK for you"): a product that is Clear only
  // because you accepted its attention points shows "OK for you" (blue), not "Clear". Only the shown word: a.verdict stays 'ok'.
  const accN = a => (a && a.rows ? a.rows.filter(r => r.accepted).length : 0);
  const shownV = a => (a.verdict === 'ok' && accN(a) ? 'okyou' : a.verdict);
  const PARTIAL_MIN = 0.7;   // cosmetics: fewer known names than this share = "Incomplete result" instead of "No warnings"
  const LOCALE = { en: 'en-GB', de: 'de-AT', bg: 'bg-BG' };
  const KINDS = ['food', 'cosmetic', 'household'];
  const kindKey = k => 'kind.' + (KINDS.includes(k) ? k : 'food');

  // ---------- Storage (stays on this phone) ----------
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('lc.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      if (BACKED.has(key)) try { ghSoon(); } catch (e) { /* the app is still starting */ }             // v2.44: a change -> the GitHub backup (if set up) runs within a minute, at most once a day
      try { localStorage.setItem('lc.' + key, JSON.stringify(value)); return true; }
      catch (e) { toast(t('toast.saveFail')); return false; }
    },
    trySet(key, value) {                       // v2.28: no toast (the caller makes room and tries again)
      if (BACKED.has(key)) try { ghSoon(); } catch (e) { /* the app is still starting */ }
      try { localStorage.setItem('lc.' + key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
  };
  const BACKED = new Set(['avoid', 'history', 'products', 'favs', 'names', 'taught', 'allergens', 'avoidFragrance', 'vegan', 'typedNames']);

  const state = {
    avoid: store.get('avoid', []),           // [{id, text}]
    history: store.get('history', []),       // [{code, name, brand, kind, verdict, time}]
    products: store.get('products', {}),     // {code: product}
    favs: store.get('favs', []),             // [code]
    names: store.get('names', {}),           // {code: name you gave the product}
    taught: store.get('taught', {}),         // {key of a label name: {from, to}} – names you taught the app (v2.12)
    allergens: Object.assign({ food: [], cos: [] }, store.get('allergens', {})), // ticked ids / annex refs
    avoidFragrance: store.get('avoidFragrance', false),
    vegan: store.get('vegan', false),
    lang: store.get('lang', 'auto'),
    theme: store.get('theme', 'auto'),
    bigText: store.get('bigText', false),
    vibrate: store.get('vibrate', true),        // v2.13: buzz on a new result (1 = no warnings, 2 = check, 3 = avoid)
    current: null,   // { p, a } shown on the scan tab
    detailsOpen: false, // "Details" under the answer card
    filter: null,    // group shown alone, or null
    open: null       // which groups are open
  };

  // ---------- Texts ----------
  const TEXT = window.LC_TEXT || { en: {} };
  let LANG = 'en';

  function pickLang() {
    if (state.lang !== 'auto' && TEXT[state.lang]) return state.lang;
    for (const l of navigator.languages || [navigator.language || 'en']) {
      const c = String(l).slice(0, 2).toLowerCase();
      if (TEXT[c]) return c;
    }
    return 'en';
  }

  function t(key, vars) {
    let s = TEXT[LANG] && TEXT[LANG][key];
    if (s === undefined) s = TEXT.en[key];
    if (s === undefined) s = key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return s;
  }
  const tn = (key, n, vars) => t(key + (n === 1 ? '.one' : '.other'), Object.assign({ n }, vars));
  const tr = obj => (obj && (obj[LANG] || obj.en)) || '';
  const levelName = lv => tr(META() && META().levels[lv]);
  const cap = s => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

  // A text with {placeholders} filled by nodes (e.g. links).
  function tNodes(key, nodes) {
    return t(key).split(/(\{\w+\})/).map(part => {
      const m = part.match(/^\{(\w+)\}$/);
      return m && nodes[m[1]] ? nodes[m[1]] : part;
    });
  }

  function applyTexts() {
    document.documentElement.lang = LANG;
    document.querySelectorAll('[data-t]').forEach(n => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll('[data-t-ph]').forEach(n => { n.placeholder = t(n.dataset.tPh); });
    renderLegal();   // v2.52
    document.querySelectorAll('[data-t-aria]').forEach(n => { n.setAttribute('aria-label', t(n.dataset.tAria)); n.title = t(n.dataset.tAria); });
    document.querySelector('.tabbar').setAttribute('aria-label', [t('tab.scan'), t('tab.list'), t('tab.history')].join(', '));
    if ($('offState')) renderOffline();
    $('langSwitch').setAttribute('aria-label', t('set.lang'));
    $('langSwitch').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === LANG)));
    if ($('labelTitle')) setLabelTitle();
    renderCredit();
    renderSources();
  }

  // ---------- Text matching (your list) ----------
  // Same rule as the database: lower case, no accents, Cyrillic kept. "E 250" -> "e250".
  // v2.47: also the Cyrillic "Е621" / "Е 621" of Bulgarian labels (small "е" only right before the digits: "е 100 г" is a normal word)
  const joinE = s => String(s || '').replace(/(^|[^\p{L}\p{N}])Е(?=[\s‐-―-]?\d{3})/gu, '$1E').replace(/(^|[^\p{L}\p{N}])е(?=-?\d{3})/gu, '$1e')
    .replace(/\b[eE][\s\-‐-―]*(\d{3,4}[a-zA-Z]?)\b/g, 'e$1');
  const nrm = s => (window.LCDB ? LCDB.norm(joinE(s)) : String(s || '').toLowerCase());

  const reCache = new Map(), listCache = new Map();
  function termBody(term) {
    const tt = nrm(String(term).replace(/\*/g, ' zzstarzz ')).replace(/ ?zzstarzz ?/g, '*');
    return tt.replace(/\*/g, '').trim() ? tt.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9\\u0430-\\u044f]*') : '';
  }
  // Whole-word match. A * allows any letters there ("palm kernel*", "*siloxane").
  function termRe(term) {
    if (reCache.has(term)) return reCache.get(term);
    const body = termBody(term), re = body ? new RegExp('(?:^| )' + body + '(?= |$)') : null;
    reCache.set(term, re);
    return re;
  }
  // v3.42: all names of one list item in one expression (Keto has about 1,000): most rows need 1 test, not 1,000
  function listRe(text, flag) {
    const k = flag + '|' + text;
    if (!listCache.has(k)) {
      if (listCache.size > 300) listCache.clear();
      const b = String(text).split(',').map(x => termBody(x.trim())).filter(Boolean);
      listCache.set(k, b.length ? new RegExp('(?:^| )(?:' + b.join('|') + ')(?= |$)', flag) : null);
    }
    const re = listCache.get(k); if (re) re.lastIndex = 0;
    return re;
  }

  const termsOf = item => item.text.split(',').map(s => s.trim()).filter(Boolean);
  const itemTerms = item => { const ps = item.preset && presetBy(item.preset); return ps && ps.only ? ps.terms : item.text; };   // groups.js: the names stay there, not in your data
  // does one list item match? hay = the normalised texts; o: { kind, trace, allergens } -> { item, term, name } or null
  function matchItem(item, hay, o) {
    const ps = item.preset ? presetBy(item.preset) : null, name = termsOf(item)[0];
    if (ps && ps.only && ((o.kind && ps.only !== o.kind) || o.trace)) return null;
    const not = ps && ps.not ? listRe(ps.not, 'g') : null, h = not ? hay.map(x => x.replace(not, ' | ')) : hay;
    const text = itemTerms(item), all = listRe(text, '');
    if (all && h.some(x => all.test(x))) {
      const term = text.split(',').map(x => x.trim()).find(x => { const re = termRe(x); return re && h.some(y => re.test(y)); });
      if (term) return { item, term, name };
    }
    const al = ps && ps.alg && (o.allergens || []).find(a => ps.alg.includes(a.id) && !a.trace);
    return al ? { item, term: al.name, name } : null;
  }
  // First item of your list that matches one of the texts -> { item, term, name }. o.skip = groups that are decided another way.
  function matchAvoid(texts, o) {
    const hay = texts.filter(Boolean).map(nrm); o = o || {};
    for (const item of state.avoid) {
      if (o.skip && o.skip.includes(item.preset)) continue;
      const m = matchItem(item, hay, o);
      if (m) return m;
    }
    return null;
  }
  const dietOf = m => { const ps = m && m.item && m.item.preset ? presetBy(m.item.preset) : null; return ps && ps.hit ? ps : null; };   // "Not keto", "Not vegetarian"
  // v3.42: the correct spelling of a name from the links file (it has no ä, ö, ü, ß, й): "mohren" -> "Möhren"
  let SHOW = null;
  function showName(n) {
    if (!SHOW) SHOW = new Map(String(GROUPS2.words || '').split(' ').filter(Boolean).map(w => [LCDB.norm(w), w]));
    return cap(String(n || '').split(' ').map(w => SHOW.get(w) || w).join(' '));
  }

  // ---------- Names ----------
  const ACRONYMS = new Set(('CI PEG PPG BHT BHA EDTA DMDM MEA DEA TEA MIPA PVP PCA HCL HC DNA UV II III IV VP VA TDI HDI IPDI ' +
    'MDI SD PG TBHQ PABA MI MCI AHA PHA EO PO PHB HEDP GLDA MGDA DTPA PET PTFE PVA PVC PE PP PU SLS SLES ALS TIPA AMP DMAE').split(' '));
  // "SODIUM BENZOATE" -> "Sodium Benzoate", "CI 77891" stays, "PEG-40" stays.
  function niceName(s) {
    return String(s || '').toLowerCase().replace(/[a-z]+/g, w => {
      const u = w.toUpperCase();
      return ACRONYMS.has(u) || w.length === 1 ? u : w[0].toUpperCase() + w.slice(1);
    });
  }
  const cleanSeg = s => cap(String(s || '').replace(/\s+/g, ' ').replace(/[.\s*¹²³†‡]+$/u, '').trim());   // v2.80: no footnote mark ("Pfefferminze*")

  // ---------- Database ----------
  let DBINFO = null;   // null = loading, false = failed, object = ready
  const META = () => (DBINFO ? LCDB.meta() : null);
  // v2.97: the photo reader's word list (data/lexicon.txt, with the frequent Bulgarian label words) also tells which Cyrillic words
  // are known when the reader glued two together (LCDB.splitGlued) and which Latin words may stay in a Bulgarian list (latinOk)
  let LEXLAT = null, LEXALL = null;   // v3.00: LEXALL = every word of the list (fixMisreads)
  const lexWords = () => fetch('data/lexicon.txt').then(r => (r.ok ? r.text() : '')).then(txt => {
    const w = txt.split('\n'); LCDB.addWords(w.filter(x => /^[а-я]{3,}$/.test(x))); LEXLAT = new Set(w.filter(x => /^[a-z]{3,}$/.test(x)));
    LEXALL = new Set(w.filter(Boolean));
  }).catch(() => { /* offline before the first visit: the old rules */ }).then(() => misreadsLoad());
  const dbReady = (window.LCDB ? LCDB.load('data/') : Promise.reject(new Error('db.js missing')))
    .then(info => (LCDB.addWords ? lexWords().then(() => info) : info))
    .then(info => { DBINFO = info; setTimeout(() => { try { LCDB.suggestCosmetic('Warmup index'); } catch (e) { /* ignore */ } }, 2500); setTimeout(() => { try { if (LCDB.guessFood) LCDB.guessFood('Warmupx'); } catch (e) { /* ignore */ } }, 4000); setTimeout(() => { try { if (LCDB.nameIndex) LCDB.nameIndex(LEXALL); } catch (e) { /* ignore */ } }, 5500); return info; })   // v2.18.1: build the fix-suggestion index while idle, not on the first Cosmetic tap
    .catch(() => { DBINFO = false; return null; });

  // ---------- Our product list (data/products.json): products the online databases do not have ----------
  // Checked first when a barcode is scanned; works offline. Products without a barcode are found with Search.
  let OWN = [];
  const ownReady = fetch('data/products.json').then(r => r.json())
    .then(j => { OWN = (j.products || []).filter(o => o && o.id && o.ingredients); })
    .catch(() => { OWN = []; });
  // v2.72: EU Safety Gate alerts (cosmetics and chemical products) by barcode. data/recalls.json is built every week by
  // tools/build_recalls.py (GitHub). Missing file = no check (the app works as before).
  let RECALLS = null;
  const recallsReady = fetch('data/recalls.json').then(r => (r.ok ? r.json() : null)).then(j => { RECALLS = j && j.r ? j : null; }).catch(() => { RECALLS = null; });
  function recallOf(code) {
    if (!RECALLS || !/^\d{8,14}$/.test(String(code || ''))) return null;
    for (const c of codeForms(String(code))) {
      const x = RECALLS.r[c];
      if (x) return { code: c, date: x[0], id: x[1], subst: x[2] || '', risks: x[3] || [], kind: x[4], fake: x[5] === 1 };
    }
    return null;
  }
  const isBarcode = c => /^\d{8,14}$/.test(String(c || ''));
  // v2.80: GS1 prefix 2: a code the shop makes itself (price or weight inside). Not a product barcode.
  const storeCode = c => /^2\d{7}$|^2\d{12}$/.test(String(c || ''));
  const ownCode = o => (isBarcode(o.code) ? o.code : 'own-' + o.id);
  function ownProduct(o) {
    return {
      code: ownCode(o), kind: KINDS.includes(o.kind) ? o.kind : 'food', source: 'own',
      name: o.name || '', brand: o.brand || '', image: '', use: o.use || undefined,
      ingredientsText: o.ingredients, texts: [o.ingredients], tags: [], allergens: [], analysis: [],
      nutriscore: null, nova: null, updated: null, added: Date.parse(o.added) || null, fetchedAt: Date.now(), url: ''
    };
  }
  function ownBy(code) {
    const o = OWN.find(x => ownCode(x) === code);
    if (!o) return null;
    // v2.68: a product from our list keeps the picture (from the list, or from the copy you scanned before)
    const q = ownProduct(o), c = state.products[code];
    q.image = o.image || (c && c.image) || '';
    // v2.85 (Spezi Zero, 4 Dec): your "OK for me" stays on a product from our list (History and the next open showed "Check" again)
    if (c && c.accepted && c.accepted.length) q.accepted = c.accepted.slice();
    return q;
  }
  // A saved product; for products from our list, the newest copy of the list.
  function productBy(code) {
    const p = state.products[code], o = ownBy(code);
    // v2.68: our list wins over a database copy (History showed the Spanish Coca-Cola list again); your own read wins over our list
    // v2.82 (user 3 Dec: "Cat's Claw wasn't fixed on the newest run?"): only a read you typed, marked as correct, fixed yourself or
    // that Claude checked wins; a plain photo read gives way to our list (there Claude checked the label)
    const fixedByYou = q => q.readOk || q.claude || (q.readEdited || []).some(e => !e.by) || (q.read && q.read.typed) || ['readFixed', 'readDropped', 'readAdded'].some(k => (q[k] || []).length) ||
      (q.readKept || []).some(k => !(q.readKeptYou || []).includes(k));   // v3.25: a name kept from an earlier label is no check of this one
    const mine = p && (p.source === 'label' ? !o || fixedByYou(p) : p.readOk || p.claude);
    return applyName(o && !mine ? o : (p || o || null));
  }
  // v2.68: a product from our list has no picture of its own: the Open Food Facts picture comes quietly (our list stays)
  function ownPicture(own) {
    const had = own && state.products[own.code] && state.products[own.code].offInfo;
    if (!own || (own.image && had) || navigator.onLine === false || !isBarcode(own.code)) return;
    fetchProduct(own.code).then(q => {
      const info = q ? q.offInfo : { none: true, at: Date.now() };   // v2.91: what Open Food Facts has (or "not there yet")
      let c = state.products[own.code];
      if (!c && q) { saveProduct(q); c = q; } else if (c && q && q.image && !c.image) c.image = q.image;
      if (c) { c.offInfo = info; saveProduct(c); }
      own.offInfo = info;
      const cur = state.current && state.current.p;
      if (q && q.image && !own.image) { own.image = q.image; if (cur && cur.code === own.code) { cur.image = q.image; afterFront(cur); } }
      if (cur && cur.code === own.code) { cur.offInfo = info; const o = $('offLine'), n = offLine(cur); if (o && n) o.replaceWith(n); else if (n && $('answer') && $('answer').classList.contains('v-unknown')) $('answer').append(n); }   // v3.07: in G2 the line is in the ⋯ menu
    }).catch(() => { /* offline: no picture */ });
  }
  // A name you gave a product wins over the name from the databases (kept on the phone and in the backup).
  function applyName(p) {
    if (p && p.code && state.names[p.code]) p.name = state.names[p.code];
    return p;
  }

  // ---------- Analysis ----------
  // Every ingredient becomes a row with a level (b c u r n) and a group (red orange info green).
  // v2.72 (database check, 1 Dec): pieces of a database list that are no ingredient. Found in 30,000 Open Food Facts lists:
  // one or two letters, "quot" / "lt" (broken HTML), web and phone pieces, addresses, storage notes, "pasteurised" etc.
  const NOISE_PIECE = new RegExp('^(?:' + [
    '\\p{L}{1,2}\\.?', 'quot', 'lt', 'gt', 'amp', 'www', 'org', 'com', 'tel', 'fax', 'str', 'nr', 'no', 'reg', 'rep', 'jud', 'kg', 'unknown',
    '(?:sector|etaj|jud\\.?|str\\.?|mun\\.?)\\s.*', '.*\\d{5,}.*', '\\p{L}{1,2}-\\d{4,5}.*', '[\\d\\s:+/.-]+',
    '(?:once|after) open(?:ed|ing).*', 'store .*', '.*dry place.*', '.*cool place.*', '.*protective atmosphere.*', 'suitable for vegetarians',
    'de preferin.*', 'a se p[aă]stra.*', 'nach dem [öo]ffnen.*', 'k[üu]hl (?:und trocken )?lagern.*', 'trocken lagern.*', 'съхранява.*', 'след отваряне.*',
    '(?:ultra)?hocherhitzt', 'homogeni[sz]ie?r?t', 'homogeni[sz]ed', 'pasteuri[sz]ie?r?t', 'pasteuri[sz]ed', 'länger haltbar', 'frisch', 'gegart',
    'getrocknet', 'gemahlen', 'handelsklasse \\p{L}', 'standardi[sz]ed', 'standardizat',
    'romania', 'rom[aâ]nia', 'bulgaria', 'българия', 'moldova', 'bucure[sşș]ti', 'bucharest', 'chi[sşș]in[aă]u', 'hamburg', 'wien', 'sofia', 'софия'
  ].join('|') + ')$', 'iu');
  function noisePiece(text) {
    const s = String(text || '').replace(/[*_"'„“”«»]/g, '').replace(/^[\s.,;:()\[\]-]+|[\s.,;:()\[\]-]+$/g, '').trim();
    return !s || NOISE_PIECE.test(s);
  }
  function analyze(p) {
    const text = p.ingredientsText || '';
    let rows = p.kind === 'cosmetic' || p.kind === 'household' ? analyzeCosmetic(text, p.use, p.kind === 'household') : analyzeFood(p, text);

    // Your list: also look in the other texts (e.g. the "EN:" line from Claude).
    const extraTexts = (p.texts || []).filter(x => x && x !== text);
    if (extraTexts.length) {
      for (const item of state.avoid) {
        if (rows.some(r => r.mine && r.mine.item.id === item.id)) continue;
        const hit = matchAvoidItem(item, extraTexts);
        if (hit) rows.push(personalRow(hit));
      }
    }

    // v2.47 (user OK): "may contain" (traces) are no ingredients. They leave the rows; your allergens among them give one line
    // "May contain" (orange dot with the person mark) and the verdict "Check"; Details lists all traces.
    let traces = null;
    if (p.kind !== 'cosmetic' && p.kind !== 'household') {
      const tr = rows.filter(r => r.trace && r.pos);
      if (tr.length) {
        rows = rows.filter(r => !(r.trace && r.pos));
        const inIngr = new Set(rows.flatMap(r => (r.allergens || []).map(x => x.id)));
        const seen = new Map();
        for (const r of tr) for (const x of r.allergens || []) if (!inIngr.has(x.id) && !seen.has(x.id)) seen.set(x.id, x);
        const all = [...seen.values()];
        traces = { all, mine: all.filter(x => state.allergens.food.includes(x.id)), n: tr.length };
      }
      // v2.51: a product from the database (barcode) has its own "may contain" list (Open Food Facts traces)
      const dbTr = (Array.isArray(p.traces) ? p.traces : []).map(x => String(x).replace(/^en:/, ''));
      if (dbTr.length) {
        const names = new Map(LCDB.foodAllergens(LANG).map(x => [x.id, x.name]));
        const inIngr = new Set(rows.flatMap(r => (r.allergens || []).map(x => x.id)));
        const add = dbTr.filter(id => names.has(id) && !inIngr.has(id) && !(traces && traces.all.some(x => x.id === id))).map(id => ({ id, name: names.get(id), trace: true, fromDb: true }));
        if (add.length) {
          traces = traces || { all: [], mine: [], n: 0 };
          traces.all = traces.all.concat(add);
          traces.mine = traces.all.filter(x => state.allergens.food.includes(x.id));
        }
      }
    }
    // v2.48: a food supplement: a daily dose above the EU upper limit for adults (EFSA) is a concern (orange !)
    let doses = null;
    const doseText = [text].concat(p.readDropped || []).join('. ');   // a dose table you took out of the list still counts
    if (p.kind !== 'cosmetic' && p.kind !== 'household' && isSupplementText(doseText)) {
      doses = LCDB.checkDoses(doseText, LANG).sort((x, y) => y.pct - x.pct);
      for (const d of doses) if (d.over || d.pct >= DOSE_NEAR) rows.push(doseRow(d));   // user 28 Nov: also "close" (blue i)
      // v2.51: a mineral or vitamin form that is not on the EU list for food supplements (blue i, information)
      for (const f of LCDB.checkSupplementForms(doseText)) rows.push(formRow(f));
    }
    // v2.72: Regulation (EC) 1925/2006, Annex III: banned in food (red), limited or under EU review (orange); EGCG in a
    // supplement = blue i (the limit is a daily amount)
    if (p.kind !== 'cosmetic' && p.kind !== 'household') {
      for (const x of LCDB.checkAnnex3(doseText, isSupplementText(doseText))) rows.push(annexRow(x));
      const lq = String(doseText || '').match(LIQUORICE);   // v2.80
      if (lq) rows.push(liqRow(lq[0]));
    }
    // v2.72: an EU Safety Gate alert has this barcode (orange; a fake of the product = blue i)
    const recall = recallOf(p.code);
    if (recall) rows.push(recallRow(recall));
    // v2.50: a medicine: fillers with a known effect (EU list, EMA). Your allergens among them = a red person row
    // (only when no row has that allergen yet); every filler with its EU warning is in Details.
    let meds = null;
    if (LCDB.isMedicine(doseText)) {
      meds = LCDB.checkExcipients(doseText, p.kind === 'cosmetic' || p.kind === 'household' ? 't' : 'o', LANG);
      const have = new Set(rows.flatMap(r => (r.allergens || []).concat(r.tickedAllergens || []).map(x => x.id)));
      const alName = new Map(LCDB.foodAllergens(LANG).map(x => [x.id, x.name]));
      for (const m of meds) {
        const hit = m.al.filter(id => state.allergens.food.includes(id) && !have.has(id));
        if (!hit.length) continue;
        const row = medRow(m, hit.map(id => ({ id, name: alName.get(id) || id })));
        const at = rows.findIndex(r => r.pos && LCDB.excipientMatch(m.id, r.text || r.label));   // the ingredient itself turns red, at its place
        if (at >= 0) rows[at] = Object.assign(row, { pos: rows[at].pos, text: rows[at].text, label: cap(cleanSeg(rows[at].text || rows[at].label)) });
        else rows.push(row);
        hit.forEach(id => have.add(id));
      }
      // user 28 Nov ("both"): every other filler with an EU warning also gets a blue "i" row on the main screen,
      // unless that ingredient is already red or orange
      for (const m of meds) {
        if (!m.warn || rows.some(r => r.med && r.med.id === m.id)) continue;
        if (rows.some(r => r.pos && (r.group === 'red' || r.group === 'orange') && LCDB.excipientMatch(m.id, r.text || r.label))) continue;
        rows.push(medInfoRow(m));
      }
    }
    rows.sort((x, y) => (x.pos || 999) - (y.pos || 999));
    rows.forEach((r, i) => { r.i = i; });
    // v2.39 (user 27 Nov, "only on this product"): an orange name you accepted in THIS product is shown for information, not as a concern
    const acc = new Set(p.accepted || []);
    if (acc.size) for (const r of rows) if (r.group === 'orange' && acc.has(accKey(r))) { r.accepted = true; r.group = 'info'; }

    const counts = { red: 0, orange: 0, info: 0, nodata: 0, green: 0 };
    for (const r of rows) counts[r.group]++;
    // Cosmetics / household: how many names the app knows. With many unknown names "No warnings" would say too much.
    const typedFood = !!(p.read && p.read.typed) && p.kind !== 'cosmetic' && p.kind !== 'household';   // v2.35: typed food names count too
    const listed = rows.filter(r => r.pos && (r.kind === 'cosmetic' || typedFood || (r.med && (p.kind === 'cosmetic' || p.kind === 'household'))));   // v2.50: a medicine filler row is a known name
    const unknown = listed.filter(isUnknown).length, known = listed.length - unknown;
    const partial = listed.length >= 3 && known / listed.length < PARTIAL_MIN;
    // v2.13: text read from a photo where the app found no ingredients heading ("Zutaten:", "Съставки:" …) may be the
    // wrong text (a nutrition table, another language, no list at all). It is never shown as "No warnings".
    // v2.82 (user 3 Dec, Cat's Claw stayed "incomplete" after the answer file): a list Claude checked is not judged as a photo read
    const fromPhoto = !!(p.read && p.read.photo && !p.claude);
    const noList = fromPhoto && !p.read.list;
    // v2.15: a photo read is "No warnings" only with proof of a full list: at least 3 names and an end that is not cut off.
    const total = rows.filter(r => r.pos).length;
    const garbledN = rows.filter(r => r.garbled).length;
    // v2.76: a one-ingredient pack found by its country blocks ("100% Orangensaft aus Orangensaftkonzentrat") is not "few names"
    const weak = (fromPhoto && !noList ? weakRead(text, p.read.single && total === 1 ? 3 : total + (traces ? traces.n : 0), p.read.conf) : '') || (garbledN >= 2 && garbledN / Math.max(1, total) >= 0.2 ? 'Blur' : '');
    const verdict0 = counts.red ? 'avoid' : counts.orange || (traces && traces.mine.length) ? 'check' : rows.length ? (partial || noList || weak ? 'partial' : 'ok') : 'unknown';
    // v2.66 (user 30 Nov, "do all 3"): a photo read with names the app did not recognise is not "Clear" until you fix them,
    // keep them ("All correct") or Claude checked it (the misread Lindor: 6 of 9 recognised was a green "Clear")
    let unrec = verdict0 === 'ok' && p.source === 'label' && p.read && p.read.photo && !p.readOk && !p.claude
      ? readItems(p, { rows }).filter(x => x.state === 'q' || x.state === 'none').length : 0;
    // v2.71 (user 30 Nov: "Yes, fix it"): a list from a database is "Clear" only when at least half of its names are
    // recognised ("S" or letters from a scan showed a green "Clear · 0 of 1 checked"); else "Incomplete result"
    if (!unrec && verdict0 === 'ok' && (p.source === 'off' || p.source === 'obf') && !p.readOk && !p.claude) {
      // v2.72: pieces that are no ingredient (an address, "once opened", "pasteurised", one letter) do not count
      const unk = x => x.state === 'q' || x.state === 'none';
      const all = readItems(p, { rows }), its = all.filter(x => !(unk(x) && noisePiece(x.r.text))), u = its.filter(unk).length;
      if (its.length && u * 2 > its.length) unrec = u;
      else if (!its.length && all.some(unk)) unrec = all.filter(unk).length;   // only noise ("S"): nothing could be read
    }
    // v2.75 (user 2 Dec, review item 4 "many unknown names"): text typed or pasted in the label box (no photo: no "read") with
    // fewer than 70 % known names (PARTIAL_MIN, as for typed cosmetics) is "Incomplete result" until you fix the names or tap
    // "All correct" ("Weizenmehl, Xyloquatsch, Zucker, Blorbitol …": 3 of 6 not recognised was a big green "Clear"). Shared products stay.
    if (!unrec && verdict0 === 'ok' && p.source === 'label' && !p.read && !p.shared && !p.readOk && !p.claude) {
      const unk = x => x.state === 'q' || x.state === 'none';
      const its = readItems(p, { rows }).filter(x => !(unk(x) && noisePiece(x.r.text))), u = its.filter(unk).length;
      if (its.length && u > its.length * (1 - PARTIAL_MIN)) unrec = u;
    }
    const verdict = unrec ? 'partial' : verdict0;
    return {
      verdict, rows, counts, known, unknown, unrec, noList, weak, traces, doses, meds, supplement: p.kind !== 'cosmetic' && p.kind !== 'household' && isSupplementText(text),
      summary: summarize(verdict, rows, counts, unrec ? { n: total - unrec, of: total, total } : { n: known, of: listed.length, noList, weak, total }, traces)
        + (rows.some(r => r.accepted) ? ' ' + t('sum.accepted', { names: rows.filter(r => r.accepted).map(r => r.label).join(', ') }) : ''),
      total,
      fragrance: rows.filter(r => r.fragrance || r.allergen).length
    };
  }

  // v2.43 (user 27 Nov: "the icons are fine"): colour = what to do, a small mark in the dot = why.
  // ✕ not allowed · person = because of your profile · ! concern · ? under review · i information · ✓ accepted by you · – no data
  const PERSONAL = new Set(['mine', 'allergen', 'vegan', 'fragrance']);
  function markOf(r, g) {
    g = g || (r && r.group);
    if (!r) return g === 'nodata' ? '–' : '';
    if (g === 'red') return PERSONAL.has(r.why) || r.mine ? 'p' : '✕';
    if (g === 'orange') return r.why && PERSONAL.has(r.why) ? 'p' : r.level === 'u' || r.ask ? '?' : '!';   // v2.47: "may contain" your allergen
    if (g === 'info') return r.accepted ? '✓' : 'i';
    if (g === 'nodata') return '–';
    return '';
  }
  const PERSON_SVG = 'M12 11.2a3.2 3.2 0 1 0 0-6.4a3.2 3.2 0 0 0 0 6.4zM5.5 19.5c.8-3.2 3.3-5 6.5-5s5.7 1.8 6.5 5';
  function rdot(r, g) {
    g = g || (r ? r.group : 'nodata');
    const m = markOf(r, g);
    return el('i', { class: 'dot g-' + g + (m ? ' mk' : ''), 'data-m': m || null, 'aria-hidden': 'true' }, m === 'p' ? icon(PERSON_SVG) : null);   // text marks come from CSS (attr), so names stay clean
  }

  // v2.39: the key of a name for "accepted in this product\" (the E-number when there is one, else the shown name)
  const accKey = r => {
    const es = (r.additives || []).map(x => x && x.e).filter(Boolean);
    return String(es.length ? es.join('+') : (r.src && r.src.inci) || r.label || r.text || '').toLowerCase().trim();
  };
  function acceptRow(p, r, on) {
    const k = accKey(r), list = (p.accepted || []).filter(x => x !== k);
    p.accepted = on ? list.concat(k) : list;
    if (!p.accepted.length) delete p.accepted;
    saveProduct(p);
    const a = renderResult(p);
    addHistory(p, a.verdict);
    if (on) toast(t('toast.accepted'));
  }

  // v2.16: the reader's own confidence for the text. Good reads gave 73-95, garbled ones (Ketozolin) 50-63.
  const READ_SURE = 66;
  function weakRead(text, total, conf) {
    if (total < 3) return 'Few';
    if (typeof conf === 'number' && conf < READ_SURE) return 'Blur';
    const tx = String(text || '').trim();
    const open = (tx.match(/[(\[]/g) || []).length > (tx.match(/[)\]]/g) || []).length;
    return open || /[,;(\[:\-–]$/.test(tx) ? 'Cut' : '';
  }

  // ---------- v3.31 (user 13 Dec "go with that plan and build it"; curve + blur measure on gold 1000, 12 Dec; mockup "Ask for a 2nd photo") ----------
  // Words cut off at the edges of the list box (a round pack, or a photo too close). A read line inside the list box (its middle inside)
  // whose FIRST word touches the left edge of the box (within 1 line height), has 3+ letters, no digit, does not end with "-" (a word split
  // at the line end) and is not a known word = cut left; the LAST word at the right edge = cut right. EDGE_K or more cut lines on BOTH sides
  // = the answer asks for a 2nd photo (gold 1000: 106 photos = 10.6 %, names right 67.6 % against 76.3 % on the rest).
  // Known = in data/lexicon.txt (LEXALL, after the app's accent folding), a small word of the label languages (EDGE_SMALL), 2-3 lexicon
  // parts glued ("schokoladenfettglasur"), every part of a word with "-" or "." known, or a known ingredient name (nameKnown).
  const EDGE_K = 3;
  let EDGE_SMALL = null;
  const EDGE_SMALL_TX = 'and the for may can not are has its per from with this that some made also been into than one use see best before keep store ' +
    'contain contains trace traces product und mit aus von der die das den dem des ein eine einer eines zum zur bei bis für auf ist nur pro hat ' +
    'wie als oder sowie mehr kann können enthält enthalten spur spuren durch nach über unter ohne siehe mindestens haltbar les des une aux avec ' +
    'pour par sur dans sans peut contenir est con per del della dei delle gli che può contenere tracce senza los las por para sin puede contener ' +
    'trazas van het een met voor bevatten sporen zonder może zawierać śladowe ilości oraz bez dla jest może obsahovat stopy nebo môže obsahovať ' +
    'pre alebo lahko vsebuje sledi brez ali može sadržavati sadrži tragove din pentru poate conține contine urme fără sau care és vagy ' +
    'tartalmazhat nyomokban със при без или към най може следи съдържа добър срок годност';
  const edgeSmall = () => EDGE_SMALL || (EDGE_SMALL = new Set(EDGE_SMALL_TX.split(' ').map(w => LCDB.norm(w).replace(/ /g, '')).filter(Boolean)));
  function edgeParts(k, n) {   // k = 2 or 3 known words of 4+ letters glued together
    for (let i = 4; i <= k.length - 4; i++) if (LEXALL.has(k.slice(0, i)) && (LEXALL.has(k.slice(i)) || (n > 2 && edgeParts(k.slice(i), n - 1)))) return true;
    return false;
  }
  const edgeLex = k => edgeSmall().has(k) || LEXALL.has(k) || edgeParts(k, 3);
  function edgeKnown(w) {
    const n = LCDB.norm(w), k = n.replace(/ /g, '');
    if (!k || edgeLex(k)) return true;
    const ps = n.split(' ').filter(x => x.length >= 3);
    if (ps.length > 1 && ps.every(edgeLex)) return true;
    return nameKnown(w);
  }
  function edgeCut(raw) {      // a word at the edge that looks cut off
    const t = String(raw || '');
    if (/\d/.test(t) || /-$/.test(t)) return false;
    const w = t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    if (!/^[\p{L}'’.\-]+$/u.test(w) || (w.match(/\p{L}/gu) || []).length < 3) return false;
    return !edgeKnown(w);
  }
  // lines = the reader's lines (words {t, x, y, w, h}); box = [x0, y0, x1, y1] of the list in the same pixels -> { l, r, n } (n = lines in the box)
  function edgeCuts(lines, box) {
    let l = 0, r = 0, n = 0;
    if (!LEXALL || !box) return null;                  // no word list yet (offline before the first visit): no count
    for (const line of lines) {
      const ws = line.filter(w => w && isFinite(w.x) && isFinite(w.w)).sort((a, b) => a.x - b.x);
      if (!ws.length) continue;
      const x0 = Math.min(...ws.map(w => w.x)), x1 = Math.max(...ws.map(w => w.x + w.w)), y0 = Math.min(...ws.map(w => w.y)), y1 = Math.max(...ws.map(w => w.y + w.h));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (cx < box[0] || cx > box[2] || cy < box[1] || cy > box[3]) continue;
      n++;
      const hs = ws.map(w => w.h).sort((a, b) => a - b), lh = hs[hs.length >> 1], a = ws[0], z = ws[ws.length - 1];
      if (a.x - box[0] <= lh && edgeCut(a.t)) l++;
      if (box[2] - (z.x + z.w) <= lh && edgeCut(z.t)) r++;
    }
    return { l, r, n };
  }
  // the ask on the answer: 'cut' (EDGE_K+ cut lines on both sides), 'blur' (the reader was unsure: READ_SURE, the "Blur" weak read) or ''
  function askOf(p) {
    const rd = p.read || {}, e = rd.edge;
    const cut = navigator.webdriver && window.LC_CUT != null ? !!window.LC_CUT : !!(e && e.l >= EDGE_K && e.r >= EDGE_K);   // tests: LC_CUT
    return cut ? 'cut' : typeof rd.conf === 'number' && rd.conf < READ_SURE ? 'blur' : '';
  }

  const matchAvoidItem = (item, texts) => matchItem(item, texts.filter(Boolean).map(nrm), {});

  const numL = x => String(x).replace('.', LANG === 'en' ? '.' : ',');
  const DOSE_NEAR = 80;   // % of the EU limit from which a dose shows as "close to the limit"
  function doseRow(d) {   // v2.48: above the limit = orange !, 80-100 % = blue i (information, no warning)
    const near = !d.over;
    return {
      pos: null, kind: 'extra', label: d.name, text: '', level: near ? 'r' : 'c', group: near ? 'info' : 'orange', why: near ? 'doseNear' : 'dose', dose: d,
      sub: { lvl: { text: t(near ? 'tag.doseNear' : 'tag.dose'), g: near ? 'info' : 'orange' }, parts: [t('dose.line', { n: numL(d.amount), u: d.unit, max: numL(d.limit) })] }
    };
  }
  function medRow(m, ticked) {   // v2.50: a medicine filler that is one of your allergens (EMA list: peanut oil, lactose, wheat starch …)
    return {
      pos: null, kind: 'extra', label: m.name, text: '', level: 'n', group: 'red', why: 'allergen', med: m, allergens: ticked, tickedAllergens: ticked,
      sub: { lvl: { text: t('tag.allergenYours'), g: 'red' }, parts: ticked.map(x => cap(x.name)).concat([t('med.filler')]) }
    };
  }
  function formRow(f) {   // v2.51: a supplement form that is not on the EU list (Directive 2002/46/EC, Annex II)
    return { pos: null, kind: 'extra', label: cap(f.form), text: '', level: 'r', group: 'info', why: 'formNotEU', form: f, sub: { lvl: { text: t('tag.formNotEU'), g: 'info' }, parts: [t('form.src')] } };
  }
  function annexRow(x) {   // v2.72: Regulation (EC) 1925/2006, Annex III
    const g = x.part === 'A' ? 'red' : x.id === 'egcg' ? 'info' : 'orange';
    return { pos: null, kind: 'extra', label: t('annex.n.' + x.id), text: '', level: g === 'red' ? 'b' : g === 'info' ? 'r' : 'c', group: g,
      why: g === 'red' ? 'b' : g === 'info' ? 'annexInfo' : 'annex', annex: x,
      sub: { lvl: { text: t(g === 'red' ? 'chip.b' : g === 'info' ? 'tag.annexInfo' : 'tag.annex' + x.part), g }, parts: [t('annex.w.' + x.id)] } };
  }
  // v2.80 (user 3 Dec, Willi Dungl "Halsfreund" tea): liquorice root: blue i. Glycyrrhizin in large amounts can raise the blood
  // pressure. EU: a drink from 50 mg/l or a sweet from 4 g/kg must warn people with high blood pressure (Regulation (EU)
  // 1169/2011, Annex III, point 3); about 100 mg a day is unlikely to harm most adults (SCF 2003, JECFA 2005).
  const LIQUORICE = /(?<!\p{L})(?:s[üu](?:ß|ss)holz(?:wurzel|extrakt|saft)?|lakritz(?:e|extrakt|wurzel|saft)?|liquorice(?:\s+(?:root|extract))?|licorice(?:\s+(?:root|extract))?|glycyrrhiz\p{L}*|сладник(?:ов(?:\s+корен)?)?|женско\s+биле)(?!\p{L})/iu;
  const LIQ_URL = 'https://eur-lex.europa.eu/eli/reg/2011/1169/oj';
  function liqRow(name) {
    return { pos: null, kind: 'extra', label: t('liq.n'), text: '', level: 'r', group: 'info', why: 'liqInfo', liq: { name },
      sub: { lvl: { text: t('tag.liq'), g: 'info' }, parts: [t('liq.w')] } };
  }
  function recallRow(rc) {   // v2.72: EU Safety Gate alert for this barcode
    const g = rc.fake ? 'info' : 'orange';
    const risk = rc.risks.map(k => t('recall.rt.' + k)).join(', ');
    return { pos: null, kind: 'extra', label: t(rc.fake ? 'recall.nFake' : 'recall.n'), text: '', level: rc.fake ? 'r' : 'c', group: g,
      why: rc.fake ? 'recallFake' : 'recall', recall: rc,
      sub: { lvl: { text: t('tag.recall'), g }, parts: [fmtDate(Date.parse(rc.date)), rc.subst, risk].filter(Boolean) } };
  }
  const SAFETY_GATE = id => 'https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/' + encodeURIComponent(id);
  const ANNEX3_URL = 'https://eur-lex.europa.eu/eli/reg/2006/1925/oj';
  function medInfoRow(m) {   // v2.50: a medicine filler with an EU warning (blue i, information)
    const first = (m.warn.match(/^.*?(?<![\s(.]\p{L})[.!?](?=\s+\p{Lu}\p{Ll})/u) || [m.warn])[0];   // first sentence; "e.g.", "z. B.", "напр." do not end it
    return { pos: null, kind: 'extra', label: m.name, text: '', level: 'r', group: 'info', why: 'medInfo', med: m, sub: { lvl: { text: t('tag.medInfo'), g: 'info' }, parts: [first] } };
  }
  function personalRow(mine) {
    return {
      pos: null, kind: 'extra', label: cap(mine.name), text: '', level: 'n', group: 'red', why: 'mine', mine,
      sub: { lvl: { text: t('tag.mine'), g: 'red' }, parts: [t('tag.fromData')] }
    };
  }

  // An EU entry that allows the ingredient only in products that are washed off (rinse-off).
  function rinseOnly(rs) {
    const d = rs.details || {};
    const txt = (d.products || '') + ' ' + (d.max || '');
    return /rinse[- ]?off/i.test(txt) && !/leave[- ]?on|other products|\(b\)|\bb\)/i.test(txt);
  }

  // Household products (dish soap, detergents): EU labels name groups with a % range ("5–15 % anionic surfactants").
  const DET_TERMS = [
    ['anionic', /anionisch\S* tensid|anionic surfactant|анионн\S* (пав|повърхностно)/],
    ['nonionic', /nicht ?ionisch\S* tensid|non ?ionic surfactant|нейонн\S* (пав|повърхностно)/],
    ['cationic', /kationisch\S* tensid|cationic surfactant|катионн\S* (пав|повърхностно)/],
    ['amphoteric', /amphoter\S* tensid|amphoteric surfactant|амфотерн\S* (пав|повърхностно)/],
    ['soap', /^(seife|soap|сапун)$/],
    ['phosphonates', /phosphonat|фосфонат/],
    ['polycarboxylates', /polycarboxylat|поликарбоксилат/],
    ['zeolites', /zeolit|зеолит/],
    ['enzymes', /^(enzyme|enzymes|ензими)$/],
    ['brighteners', /optische\S* aufheller|optical brightener|оптичн\S* избелител/],
    ['oxygenBleach', /bleichmittel auf sauerstoffbasis|oxygen ?based bleach|белин\S* на кислородна основа|кислородн\S* белин/],
    ['chlorineBleach', /bleichmittel auf chlorbasis|chlorine ?based bleach|белин\S* на хлорна основа|хлорн\S* белин/],
    ['disinfectants', /desinfektionsmittel|disinfectant|дезинфектант/]
  ];
  const DET_RANGE = /(?:<|>|≤|≥|unter|weniger als|less than|under|под|по-малко от)?\s*\d+(?:[.,]\d+)?\s*(?:[-–]\s*\d+(?:[.,]\d+)?)?\s*%/i;
  function detergentTerm(seg) {
    const m = String(seg || '').match(DET_RANGE);
    const name = nrm(String(seg || '').replace(DET_RANGE, ' ')).replace(/^(und|and|и|unter|weniger als|less than|under)\s+/, '');
    const hit = DET_TERMS.find(([, re]) => re.test(name));
    return hit ? { key: hit[0], range: m ? m[0].replace(/\s+/g, ' ').replace(/\s*([-–])\s*/, '–').trim() : '' } : null;
  }

  let cosMed = false;   // v3.27: the cosmetic text is a medicine ("20 mg/g", "Ph.Eur.", "Wirkstoff" …)
  function analyzeCosmetic(text, use, household) {
    cosMed = !household && LCDB.isMedicine(text);
    return LCDB.checkCosmetic(text, LANG).map(r => {
      const det = household && !r.found ? detergentTerm(r.text) : null;
      if (det) r = Object.assign({}, r, { found: true, name: null, functions: [t('det.fn') + (det.range ? ' · ' + det.range : '')], reasons: [] });
      // A name you taught the app ("GLYCERN" = Glycerin): checked as that ingredient, the label text stays as it is.
      // An entry without "to" means: you said the app's correction is wrong, so it stays unknown.
      const taught = !r.found && !det ? taughtFor(r.text) : null;
      const asIngredient = name => {
        const k = LCDB.checkCosmetic(name + (r.nano ? ' (nano)' : ''), LANG).find(x => x.found);
        return k ? Object.assign({}, k, { pos: r.pos, text: r.text, mayContain: r.mayContain }) : null;
      };
      if (taught && taught.to) { const k = asIngredient(taught.to); if (k) r = k; }
      const row = cosRow(r, use, household, det);
      row.taught = taught && taught.to && r.found ? taught : null;
      // v2.13: names the photo reader got a little wrong. EU cosmetic labels must use the EU / INCI names, so an
      // unknown name with one clear close name is almost always that name.
      if (isUnknown(row) && !taught) {
        const sug = LCDB.suggestCosmetic(r.text, true);
        if (sug && sug.choices) row.choices = sug.choices;                    // (c) two or more close names: you choose
        else if (sug && sug.inci) {
          const k = asIngredient(sug.inci);
          const cand = k ? cosRow(k, use, household, null) : null;
          const near = sug.d <= (sug.from.replace(/[^\p{L}]/gu, '').length >= 12 ? 2 : 1);   // v2.21.1: only a small spelling fix is done alone; a bigger one is a question
          if (cand && cand.group !== 'red' && cand.group !== 'orange' && near) {    // (a) no warning, small fix: the app corrects it
            cand.auto = { from: sug.from, to: sug.inci };
            cand.sub = cosmeticSub(cand);
            return cand;
          }
          if (cand) {                                                        // (b) a warning, or a big fix: never decided alone
            row.ask = { from: sug.from, to: sug.inci, group: cand.group, level: cand.level, why: cand.why, src: cand.src };
            row.group = 'orange';
            row.label = niceName(sug.inci) + '?';
            row.sub = cosmeticSub(row);
          }
        }
      }
      return row;
    });
  }

  function cosRow(r, use, household, det) {
    // Household: an EU cosmetics ban is shown as orange "not in cosmetics" (detergents have other EU rules).
    const banCos = household && r.level === 'b';
    const level = banCos ? 'c' : r.level;
    // v3.27 (user 12 Dec, audit: a pharmacy shampoo was "banned in the EU"): in a medicine, a substance on the EU cosmetics ban list
    // (Annex II) is the active substance: blue information, not red
    const medActive = !household && cosMed && r.level === 'b';
    const mine = matchAvoid([r.text, r.found && r.name ? r.name : ''], { kind: 'cosmetic' });
    const tickedAllergen = !!(r.allergen && state.allergens.cos.includes(r.allergenRef));
    const fragAvoid = !!(state.avoidFragrance && (r.fragrance || r.allergen));
    const useHit = !household && use === 'leave' && (r.reasons || []).some(rinseOnly);
    const why = level === 'b' && !medActive ? 'b' : useHit ? 'use' : mine ? 'mine' : tickedAllergen ? 'allergen' : fragAvoid ? 'fragrance' : null;
    const row = {
      pos: r.pos, kind: 'cosmetic', text: r.text, household, banCos, det,
      label: det ? t('det.' + det.key) : r.found ? niceName(r.name) : cleanSeg(r.text),
      level, why, mine, tickedAllergen, fragAvoid, useHit,
      fragrance: r.fragrance, allergen: r.allergen, nano: r.nano, mayContain: r.mayContain, found: r.found, src: r
    };
    // Grey "No data": the app knows nothing about the name. Green: a known name with nothing on the EU lists.
    row.group = why ? 'red' : isUnknown(row) ? 'nodata' : LEVEL_GROUP[level] || 'green';
    row.sub = cosmeticSub(row);
    if (medActive && !why) { row.why = 'medActive'; row.group = 'info'; row.sub = { lvl: { text: t('tag.medActive'), g: 'info' }, parts: [t('why.medActive')] }; }
    return row;
  }

  // A cosmetic name on the label that is not in our data (fragrance words count as known: the app knows they are fragrance)
  function isUnknown(r) { return !!r.typedUnknown || (r.kind === 'cosmetic' && !!r.pos && !r.found && !r.fragrance); }

  // ---------- Names you taught the app (v2.12, only on this phone) ----------
  // Key = the name before a bracket, without marks like * or ° (the same cut as the fix suggestions in db.js)
  function teachName(seg) {
    return String(seg || '').replace(/\s*[\[(].*$/, '').replace(/[\s*°¹²³†‡.:]+$/, '').replace(/^[\s*°.:\-–]+/, '').trim();
  }
  function teachKey(seg) { return nrm(teachName(seg)); }
  function taughtFor(seg) {
    const k = teachKey(seg);
    return k && Object.prototype.hasOwnProperty.call(state.taught, k) ? state.taught[k] : null;
  }

  function cosmeticTags(row) {
    const tags = [];
    if (row.taught) tags.push(t('tag.taught'));
    if (row.auto) tags.push(t('tag.auto'));
    if (row.allergen) tags.push(t('tag.allergen'));
    else if (row.fragrance) tags.push(t('tag.fragrance'));
    if (row.nano) tags.push(t('tag.nano'));
    if (row.mayContain) tags.push(t('tag.may'));
    if (!row.found) tags.push(t('tag.notFound'));
    return tags;
  }

  function cosmeticSub(row) {
    const r = row.src, tags = cosmeticTags(row);
    const firstReason = r.reasons && r.reasons[0] ? r.reasons[0].text : '';
    if (row.ask) return { lvl: { text: t('chip.ask'), g: 'orange' }, parts: [t('ask.maybe', { name: niceName(row.ask.to) })] };
    if (row.why === 'b') return { lvl: { text: levelName('b'), g: 'red' }, parts: tags.length ? tags : (r.functions || []).slice(0, 1) };
    if (row.why === 'use') return { lvl: { text: t('chip.use'), g: 'red' }, parts: [t('use.why')] };
    if (row.why === 'mine') return { lvl: { text: t('tag.mine'), g: 'red' }, parts: tags };
    if (row.why === 'allergen') return { lvl: { text: t('tag.allergenYours'), g: 'red' }, parts: tags };
    if (row.why === 'fragrance') return { lvl: { text: t('tag.fragranceAvoid'), g: 'red' }, parts: tags };
    if (row.banCos) return { lvl: { text: t('chip.banCos'), g: 'orange' }, parts: [t('why.banCos')] };
    if (row.group === 'orange') return { lvl: { text: levelName(row.level), g: 'orange' }, parts: [firstReason] };
    if (row.group === 'info') return { lvl: { text: levelName(row.level), g: 'info' }, parts: tags.length ? tags : [firstReason] };
    return { lvl: null, parts: [...new Set(tags.concat((r.functions || []).slice(0, 1)))] };
  }

  const ALLERGEN_TAG = /^en:(gluten|crustaceans|eggs|fish|peanuts|soybeans|milk|nuts|celery|mustard|sesame-seeds|sulphur-dioxide-and-sulphites|lupin|molluscs)$/;

  // A piece of text that cannot be an ingredient name: a word with a digit inside it, an odd mix of cases, or marks like ® | { }.
  function garbledName(txt) {
    const s = String(txt || '');
    if (/[©®™|\\{}<>~^_]/.test(s)) return true;
    return s.split(/[\s,;]+/).some(w => {
      const x = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (x.length < 5 || /^E\d{3,4}[a-z]{0,2}$/i.test(x)) return false;
      return /\p{L}\d+\p{L}/u.test(x) || (x.length >= 5 && /^\p{Lu}+\p{Ll}\p{Lu}+$/u.test(x));
    });
  }
  // v2.21.3: a food supplement shows doses (mg, µg, IU) or says so. Only its "other ingredients" are checked, not the vitamins and minerals.
  const SUPP_RE = /food supplement|dietary supplement|nahrungsergänzung|nahrungserg|complément alimentaire|integratore|хранителна добавка|\d\s*(mg|µg|μg|mcg|iu)\b[^,;]{0,40}(\d\s*(mg|µg|μg|mcg|iu)\b|%)/i;
  const isSupplementText = txt => SUPP_RE.test(String(txt || ''));
  function analyzeFood(p, text) {
    const { segs, traceFrom } = LCDB.labelSegments(text);   // pieces from traceFrom on are "may contain traces"
    const segN = segs.map(nrm);
    const res = LCDB.checkFood(text, LANG);
    const blank = (pos, txt, label) => ({ pos, kind: 'food', text: txt, label, additives: [], rules: [], allergens: [] });
    // Name = the part before any bracket ("Nitritpökelsalz (Speisesalz, …)" -> "Nitritpökelsalz"); full text on the detail screen.
    const shortSeg = s => cleanSeg(s.replace(/\s*[([][^)\]]*[)\]]/g, ' ')) || cleanSeg(s);
    const rows = segs.map((s, i) => Object.assign(blank(i + 1, s, shortSeg(s)), { trace: i + 1 >= traceFrom }));
    const extra = [];
    const at = pos => (pos && rows[pos - 1]) || null;

    for (const a of res.additives) {
      const row = at(a.pos);
      if (row) row.additives.push(a);
      else { const x = blank(null, a.e + ' ' + a.name, cap(a.name) + ' (' + a.e + ')'); x.additives.push(a); extra.push(x); }
    }
    for (const r of res.rules) {
      const re = termRe(r.matched);
      const i = re ? segN.findIndex(s => re.test(s)) : -1;
      if (i >= 0) rows[i].rules.push(r);
      else { const x = blank(null, r.matched, cap(r.matched.replace(/\*/g, ''))); x.rules.push(r); extra.push(x); }
    }
    for (const al of res.allergens) {
      for (const ps of new Set([al.pos].concat(al.posAll || []))) {   // v2.47: every row with the allergen, not only the first
        const row = at(ps);
        if (row) row.allergens.push(al);
      }
    }

    // Product data from Open Food Facts: additives and allergens the text did not show.
    const seenE = new Set(res.additives.map(a => a.e.toLowerCase()));
    for (const tag of p.tags || []) {
      const m = String(tag).match(/^en:(e\d{3,4}[a-z]?)$/);
      if (!m || seenE.has(m[1])) continue;
      const a = LCDB.checkFood(m[1].toUpperCase(), LANG).additives[0];
      if (!a || seenE.has(a.e.toLowerCase())) continue;
      seenE.add(a.e.toLowerCase());
      const x = blank(null, a.e, cap(a.name) + ' (' + a.e + ')');
      x.additives.push(a); x.fromData = true;
      extra.push(x);
    }
    const foundAl = new Set(res.allergens.map(a => a.id));
    const names = Object.fromEntries(LCDB.foodAllergens(LANG).map(a => [a.id, a.name]));
    for (const tag of p.allergens || []) {
      const m = String(tag).match(ALLERGEN_TAG);
      if (!m || foundAl.has(m[1]) || !state.allergens.food.includes(m[1])) continue;
      foundAl.add(m[1]);
      const x = blank(null, names[m[1]] || m[1], cap(names[m[1]] || m[1]));
      x.allergens.push({ id: m[1], name: names[m[1]] || m[1] }); x.fromData = true;
      extra.push(x);
    }

    // v2.85 (user 4 Dec: Mozzarella Sticks showed 4 rows; chose "Yes, each name a row"): a group heading ("80% Mozzarella Cheese
    // Sticks in Breadcrumbs", "Chili-Dip") is no ingredient. Its names are rows that say which part they belong to (r.part);
    // what was found only in the heading text stays as an extra row (no number).
    if (rows.some(r => LCDB.isHead(r.text))) {
      const named = [], heads = [];
      let part = '', left = 0;
      for (const r of rows) {
        if (LCDB.isHead(r.text)) { left = LCDB.headCount(r.text) || Infinity; r.text = LCDB.unHead(r.text); r.label = shortSeg(r.text); part = r.label; heads.push(r); continue; }
        if (part && left > 0) { r.part = part; left--; } else part = '';
        named.push(r);
      }
      const ids = new Set(named.flatMap(r => r.allergens.map(a => a.id)));
      for (const h of heads) if (h.additives.length || h.rules.length || h.allergens.some(a => !ids.has(a.id))) { h.pos = null; extra.push(h); }
      named.forEach((r, i) => { r.pos = i + 1; });
      rows.splice(0, rows.length, ...named);
    }
    // v3.42: Keto: the carbohydrates per 100 g decide when the product data has them; without them, names like sugar, starch, flour
    const keto = state.avoid.find(i => i.preset === 'keto'), kp = keto ? presetBy('keto') : null, carb = kp && p.nut && typeof p.nut.carb === 'number' ? p.nut.carb : null;
    const opt = { kind: 'food', skip: carb === null ? [] : ['keto'] };
    const out = rows.concat(extra).map(row => {
      let level = 'n';
      for (const x of [...row.additives, ...row.rules]) if (SEV[x.level] > SEV[level]) level = x.level;
      // v3.27: "Pflanzenöl (Sonnenblume)" = sunflower oil. v3.28: the label's own words first, so "Rapsöl" inside brackets stays the term
      // (the chip "Rapsöl (in Pflanzliche Öle und Fette)", not the whole group)
      const o = Object.assign({ trace: !!row.trace, allergens: row.allergens }, opt);
      const mine = matchAvoid([row.text, ...row.additives.map(a => a.e + ' ' + a.name)], o) || matchAvoid(LCDB.oilNames(row.text), opt);
      const ticked = row.allergens.filter(a => state.allergens.food.includes(a.id));
      row.traceOnly = row.allergens.length > 0 && row.allergens.every(a => a.trace);   // allergens only from "may contain traces"
      const vg = veganOf(row);
      const veganHit = state.vegan && vg.no.length > 0;
      const why = level === 'b' ? 'b' : mine ? 'mine' : ticked.length ? 'allergen' : veganHit ? 'vegan' : null;
      row.level = level;
      row.mine = mine;
      row.tickedAllergens = ticked;
      row.vegan = vg;
      row.why = why;
      // v3.27 (user 12 Dec, audit: "60% Sultaninen" was red, the reason was the oil inside): a red "your list" hit that is only
      // inside the brackets names that item: "Sonnenblumenöl (in Sultaninen)"
      if (why === 'mine' && /\(/.test(row.text || '')) {
        const main = String(row.text).replace(/\(.*$/s, '').replace(/^\s*\d+[.,]?\d*\s*%\s*/, '').replace(/[\s:]+$/, '').trim(), re = termRe(mine.term);
        if (main && re && !re.test(nrm(main))) {
          const hit = ((String(row.text).match(/\(([^)]*)\)/) || [])[1] || '').split(/[,;]/).map(x => x.trim()).find(x => re.test(nrm(x)));
          if (hit) row.inLabel = t('row.inParent', { a: cap(cleanSeg(hit)), b: main });
        }
      }
      row.group = why ? 'red' : level === 'c' || level === 'u' ? 'orange'
        : level === 'r' || row.allergens.length || (state.vegan && vg.maybe.length) ? 'info' : 'green';
      // v2.21.2: text that is no ingredient name (letters mixed with digits and marks: "N03A", "CbCTAB", "VH®OPM") is never "nothing found"
      if (row.group === 'green' && row.pos && garbledName(row.text)) { row.group = 'nodata'; row.garbled = true; }
      // v2.35: a name typed by the person that the data does not know is "no data" (grey), never "nothing found"
      else if (row.group === 'green' && row.pos && p.read && p.read.typed && !row.additives.length && !row.rules.length && !row.allergens.length && !LCDB.knownFood(row.text)) { row.group = 'nodata'; row.typedUnknown = true; }
      row.sub = foodSub(row);
      return row;
    });
    const dietRow = (item, label) => {   // a diet row that no single ingredient shows (the numbers or the product data say it)
      const x = blank(null, '', label), ps = presetBy(item.preset);
      Object.assign(x, { level: 'n', mine: { item, term: label, name: inLang(ps.name) }, tickedAllergens: [], vegan: { no: [], maybe: [] }, why: 'mine', group: 'red', fromData: true });
      x.sub = { lvl: { text: inLang(ps.hit), g: 'red' }, parts: [t('tag.fromData')] };
      out.push(x);
    };
    if (carb !== null && carb > (p.nut.ml ? kp.carbMl : kp.carb)) {
      const has = out.some(r => !r.trace && r.text && matchItem(keto, [nrm(r.text)], {})), polyol = out.some(r => r.additives.some(a => POLYOLS.has(String(a.e).toLowerCase())));
      if (has || !polyol) dietRow(keto, t('diet.carb', { n: numL(carb), u: p.nut.ml ? 'ml' : 'g' }));   // only sugar alcohols (chewing gum): no keto warning
    }
    const veg = state.avoid.find(i => i.preset === 'vegetarian'), vp = veg ? presetBy('vegetarian') : null;
    if (vp && (p.analysis || []).includes(vp.data) && !out.some(r => !r.trace && r.text && matchItem(veg, [nrm(r.text), ...r.additives.map(a => nrm(a.e))], { allergens: r.allergens }))) dietRow(veg, inLang(vp.hit));
    // Open Food Facts says "not vegan", but no single ingredient showed it.
    if (state.vegan && (p.analysis || []).includes('en:non-vegan') && !out.some(r => r.vegan && r.vegan.no.length)) {
      const x = blank(null, '', t('tag.notVeganData'));
      Object.assign(x, { level: 'n', mine: null, tickedAllergens: [], vegan: { no: [t('tag.fromData')], maybe: [] }, why: 'vegan', group: 'red', fromData: true });
      x.sub = { lvl: { text: t('chip.vegan'), g: 'red' }, parts: [t('tag.fromData')] };
      out.push(x);
    }
    return out;
  }

  // What in this row comes from animals (no) or may come from animals (maybe).
  function veganOf(row) {
    const no = [], maybe = [];
    if (row.trace) return { no, maybe };   // traces are not ingredients
    for (const a of row.additives) {
      if (a.vegan === 'no') no.push(cap(a.name));
      else if (a.vegan === 'maybe') maybe.push(cap(a.name));
    }
    for (const al of row.allergens) if (ANIMAL_ALLERGENS.includes(al.id)) no.push(cap(al.name));
    if (state.vegan && row.text) {
      const hay = [nrm(row.text)];
      for (const term of ANIMAL_TERMS) {
        const re = termRe(term);
        if (re && hay.some(h => re.test(h))) { no.push(cap(term.replace(/\*/g, ''))); break; }
      }
    }
    return { no: [...new Set(no)], maybe: [...new Set(maybe)] };
  }

  function foodSub(row) {
    const parts = [];
    for (const a of row.additives) parts.push(a.e + ' ' + a.name);
    const al = row.allergens.map(a => t('tag.foodAllergen', { name: cap(a.name) }));
    if (row.fromData) parts.push(t('tag.fromData'));
    if (row.why === 'b') return { lvl: { text: levelName('b'), g: 'red' }, parts };
    if (row.why === 'mine') return { lvl: { text: dietOf(row.mine) ? inLang(dietOf(row.mine).hit) : t('tag.mine'), g: 'red' }, parts: parts.concat(al) };
    if (row.why === 'allergen') return { lvl: { text: t(row.traceOnly ? 'tag.tracesYours' : 'tag.allergenYours'), g: 'red' }, parts: row.tickedAllergens.map(a => cap(a.name)).concat(parts) };
    if (row.why === 'vegan') {
      const what = row.vegan.no.filter(n => n.toLowerCase() !== row.label.toLowerCase());
      return { lvl: { text: t('chip.vegan'), g: 'red' }, parts: (what.length ? what : [t('tag.animal')]).concat(parts.filter(x => !row.vegan.no.some(n => x.includes(n)))) };
    }
    if (row.group === 'orange' || (row.group === 'info' && row.level === 'r')) {
      const reason = !row.additives.length && row.rules[0] && row.rules[0].reasons[0] ? [row.rules[0].reasons[0].text] : [];
      return { lvl: { text: levelName(row.level), g: row.group }, parts: parts.concat(al, reason) };
    }
    if (row.group === 'info') return { lvl: null, parts: al.concat(parts, state.vegan && row.vegan.maybe.length ? [t('tag.maybeVegan')] : []) };
    const classes = row.additives.flatMap(a => a.classes || []).slice(0, 1);
    return { lvl: null, parts: parts.concat(classes) };
  }

  // The name used in the one-line summary.
  function shortName(row) {
    if (row.why === 'mine') {   // v3.28: a group from the ready lists in your language ("Семенни масла", not "Seed oils")
      const ps = row.mine.item && row.mine.item.preset ? presetBy(row.mine.item.preset) : null;
      return ps && ps.hit ? row.label : ps ? inLang(ps.name) : cap(row.mine.name);
    }
    if (row.why === 'allergen' && row.kind === 'food') return cap(row.tickedAllergens[0].name);
    if (row.why === 'vegan') return row.label;
    if (row.kind === 'food') {
      const a = row.additives.slice().sort((x, y) => SEV[y.level] - SEV[x.level])[0];
      if (a && a.level === row.level) return cap(a.name) + ' (' + a.e + ')';
    }
    return row.label;
  }

  function summarize(verdict, rows, counts, kn, traces) {
    if (verdict === 'unknown') return t('sum.unknown');
    if (verdict === 'partial' && kn.weak && !kn.noList && !(kn.of && kn.n < kn.of)) return t('sum.weak' + kn.weak, kn);
    if (verdict === 'partial') return t(kn.noList && !(kn.of && kn.n < kn.of) ? 'sum.noList' : 'sum.partial', kn);
    if (verdict === 'avoid') {
      if (counts.red > 1) return redText(rows) + '.';
      const r = rows.find(x => x.group === 'red');
      const key = { b: 'sum.red1.b', mine: 'sum.red1.mine', allergen: 'sum.red1.allergen', fragrance: 'sum.red1.fragrance', vegan: 'sum.red1.vegan', use: 'sum.red1.use' }[r.why];
      if (r.why === 'mine' && dietOf(r.mine)) return r.label === inLang(dietOf(r.mine).hit) ? r.label + '.' : r.label + ': ' + inLang(dietOf(r.mine).hit) + '.';   // v3.42
      return t(key, { name: shortName(r) });
    }
    if (verdict === 'check') {
      if (!counts.orange && traces && traces.mine.length) return t('sum.may', { names: traces.mine.map(x => cap(x.name)).join(', ') });   // v2.47
      if (counts.orange > 1) return t('sum.orN', { n: counts.orange });
      const r = rows.find(x => x.group === 'orange');
      if (r.why === 'dose') return t('sum.dose', { name: r.label });   // v2.48
      if (r.why === 'annex') return t('sum.annex', { name: r.label });   // v2.72
      if (r.why === 'recall') return t('sum.recall');
      if (r.ask) return t('sum.ask', { name: niceName(r.ask.to) });
      return t(r.level === 'u' ? 'sum.or1.u' : 'sum.or1.c', { name: shortName(r) });
    }
    return counts.info ? t('sum.okInfo', { n: counts.info }) : t('sum.ok');
  }

  // ---------- Product lookup ----------
  async function fetchJson(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || 9000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 404) return { status: 0 };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // v2.66 (user 30 Nov: "do all 3"): the brand in front when the database name does not have it ("Original" -> "Almdudler Original")
  function withBrand(name, brand) {
    name = String(name || '').trim(); brand = String(brand || '').trim();
    const k = x => x.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
    if (!name || k(brand).length < 2 || k(name).includes(k(brand))) return name;
    // v2.68 (user 30 Nov: "COCA-COLA SERVICES SA/NV Coca-Cola Original"): a company is no brand, and a name that has the
    // brand's first word already has the brand
    if (/(?:^|[\s,.])(?:s\.?a|n\.?v|gmbh|ag|kg|ltd|limited|inc|llc|plc|corp|s\.?r\.?l|s\.?p\.?a|b\.?v|sas|sarl|oy|ab|a\/s|ood|eood|ead|services|company|group|holding|ООД|ЕООД|ЕАД|АД)\.?(?=$|[\s,./])/iu.test(brand)) return name;
    const first = k(brand.split(/[\s,/]+/)[0]);
    if (first.length >= 4 && k(name).includes(first)) return name;
    return (brand + ' ' + name).slice(0, 160);
  }
  // v2.75 (user 2 Dec, chose "B · List switch"): the ingredient list can differ by country (Coca-Cola Zero: cyclamate in the
  // German and Bulgarian list, not in the English one). When the lists name different additives, allergens or words of your
  // lists, the result shows "Lists differ by country" with a button for each list; the list in the app language opens first,
  // a tap checks the product again with that list (remembered for the barcode). A list cut short ("sugar, palm oil") is no choice.
  const CL_LANGS = ['en', 'de', 'bg'];
  const clCache = new Map();
  function langTexts(p) {
    const o = {};
    for (const l of CL_LANGS) { const x = String(p['ingredients_text_' + l] || '').trim(); if (x) o[l] = x; }
    return Object.keys(o).length ? o : undefined;
  }
  function clSig(text) {
    const r = LCDB.checkFood(text, LANG), m = new Map();
    for (const a of r.additives) m.set('e:' + a.e, cap(a.name || a.e) + ' (' + a.e + ')');
    for (const a of r.allergens) if (!a.trace) m.set('a:' + a.id, a.name);
    for (const item of state.avoid) { const h = matchAvoidItem(item, [text]); if (h) m.set('m:' + item.id, h.name); }
    return { m, n: LCDB.splitIngredients(text).length };
  }
  function countryLists(p) {
    if (!p || p.source !== 'off' || p.kind !== 'food' || !p.listTexts || !window.LCDB || !DBINFO) return null;
    const key = [p.code, LANG, state.avoid.map(x => x.id).join(','), CL_LANGS.map(l => (p.listTexts[l] || '').length).join(',')].join('|');
    if (clCache.has(key)) return clCache.get(key);
    const sigs = {};
    for (const l of CL_LANGS) if (p.listTexts[l]) sigs[l] = clSig(p.listTexts[l]);
    const maxN = Math.max(0, ...Object.values(sigs).map(x => x.n));
    const langs = CL_LANGS.filter(l => sigs[l] && sigs[l].n >= 3 && sigs[l].n >= maxN * 0.6);
    const keys = l => [...sigs[l].m.keys()].sort().join('|');
    const res = langs.length >= 2 && new Set(langs.map(keys)).size > 1 ? { langs, sigs } : null;
    clCache.set(key, res);
    return res;
  }
  // Before a check: the list you picked for this barcode, else the list in the app language (only when the lists differ)
  function applyListPick(p) {
    const cl = countryLists(p);
    if (!cl) return;
    const pick = (store.get('listPick', {}) || {})[p.code];
    const l = cl.langs.includes(pick) ? pick : cl.langs.includes(LANG) ? LANG : null;
    if (l && p.ingredientsText !== p.listTexts[l]) { p.ingredientsText = p.listTexts[l]; saveProduct(p); verdictCache.delete(p.code); }
  }
  function pickList(p, l) {
    const m = store.get('listPick', {}) || {};
    m[p.code] = l; store.set('listPick', m);
    p.ingredientsText = p.listTexts[l]; saveProduct(p); verdictCache.delete(p.code);
    showProduct(p);
  }
  function countryBox(p) {
    const cl = countryLists(p);
    if (!cl) return null;
    const cur = cl.langs.find(l => p.listTexts[l] === p.ingredientsText) || null;
    let only = [], not = [];
    if (cur) {
      const mine = cl.sigs[cur].m, others = cl.langs.filter(l => l !== cur);
      only = [...mine.entries()].filter(([k]) => others.some(l => !cl.sigs[l].m.has(k))).map(([, v]) => v);
      not = [...new Map(others.flatMap(l => [...cl.sigs[l].m.entries()])).entries()].filter(([k]) => !mine.has(k)).map(([, v]) => v);
    }
    return el('div', { class: 'qcountry', id: 'qCountry' },
      el('p', { class: 'qcountry-h', text: '⚠ ' + t('cl.differ') }),
      only.length ? el('p', { class: 'qcountry-d', text: t('cl.only', { x: only.slice(0, 4).join(', ') }) }) : null,
      not.length ? el('p', { class: 'qcountry-d', text: t('cl.not', { x: not.slice(0, 4).join(', ') }) }) : null,
      el('div', { class: 'qcountry-b', role: 'group', 'aria-label': t('cl.pick') }, cl.langs.map(l =>
        el('button', { type: 'button', class: l === cur ? 'on' : null, 'aria-pressed': l === cur ? 'true' : 'false', 'data-l': l, text: t('cl.' + l), onclick: () => pickList(p, l) }))));
  }
  function fromApi(p, kind0, base, code) {
    const text = p.ingredients_text || p.ingredients_text_de || p.ingredients_text_bg || p.ingredients_text_en || '';
    const brand = String(p.brands || '').split(',')[0].trim();
    const kind = dbKind(kind0, text);   // v2.72: a cream filed as food is checked as a cosmetic
    const nut = kind === 'food' ? nutOf(p.nutriments, isLiquid(p.quantity, p.categories_tags)) : null;
    return {
      code,
      kind,
      source: kind0 === 'food' ? 'off' : 'obf',
      name: withBrand(p.product_name || p.product_name_de || p.product_name_bg || p.product_name_en || p.generic_name || '', brand),
      brand,
      image: p.image_front_small_url || p.image_small_url || '',
      ingredientsText: text,
      texts: [text, p.ingredients_text_de, p.ingredients_text_bg, p.ingredients_text_en].filter((x, i, all) => x && all.indexOf(x) === i),
      listTexts: kind0 === 'food' ? langTexts(p) : undefined,   // v2.75: for "Lists differ by country"
      tags: [].concat(p.ingredients_tags || [], p.additives_tags || []),
      allergens: p.allergens_tags || [],
      traces: kind0 === 'food' ? (Array.isArray(p.traces_tags) ? p.traces_tags : []) : undefined,   // v2.51: "may contain" from the database (v2.72: kind0, else a re-kinded cream is fetched again on each visit)
      analysis: p.ingredients_analysis_tags || [],
      nutriscore: /^[a-e]$/.test(p.nutriscore_grade || '') ? p.nutriscore_grade : null,
      nova: p.nova_group || null,
      nut,
      // v2.91 (user 5 Dec: "I dont really get to understand if what I scanned is known by the OFF or not"): what the database has
      offInfo: { db: kind0 === 'food' ? 'off' : 'obf', list: !!text, nut: !!nut, pic: !!(p.image_front_small_url || p.image_small_url), listPic: !!p.image_ingredients_small_url, at: Date.now() },
      cats: catsOf(p.categories_tags),
      updated: p.last_modified_t ? p.last_modified_t * 1000 : null,
      fetchedAt: Date.now(),
      url: base + '/product/' + code
    };
  }

  // v2.29: the product's categories from the database, general -> specific (e.g. spreads > sweet spreads > hazelnut spreads).
  // Only the English taxonomy tags, at most the 8 most specific. Always a list: [] = "asked, the database has none".
  function catsOf(tags) {
    return (Array.isArray(tags) ? tags : []).filter(x => typeof x === 'string' && /^en:[a-z0-9-]+$/.test(x)).slice(-8);
  }

  // Per 100 g (only when Open Food Facts has them): energy (kcal), fat, saturated fat, carbohydrates, sugars,
  // protein, salt (v2.54: kcal, carbs, sugar and salt added).
  // v2.56 (review): values that cannot be (more than 100 g in 100 g, more than 1000 kcal) are left out;
  // drinks (sold in ml / l) are per 100 ml.
  function nutOf(n, liquid) {
    if (!n || typeof n !== 'object') return null;
    const num = (k, d = 10, most = 100) => { const v = Number(n[k]); return n[k] !== '' && n[k] !== null && n[k] !== undefined && isFinite(v) && v >= 0 && v <= most ? Math.round(v * d) / d : null; };
    let kcal = num('energy-kcal_100g', 10, 1000);
    if (kcal === null && num('energy-kj_100g', 10, 4200) !== null) kcal = num('energy-kj_100g', 10, 4200) / 4.184;
    const o = { kcal: kcal === null ? null : Math.round(kcal), fat: num('fat_100g'), sat: num('saturated-fat_100g'), carb: num('carbohydrates_100g'),
      sugar: num('sugars_100g'), prot: num('proteins_100g'), salt: num('salt_100g', 100) };
    if (Object.values(o).every(v => v === null)) return null;
    if (liquid) o.ml = true;
    return o;
  }
  // Sold in ml / cl / l (or a drinks category when the amount is not known).
  function isLiquid(quantity, cats) {
    const q = String(quantity || '');
    if (/\d\s*(?:ml|cl|dl|l|ltr|liter|litre|мл|л)(?!\p{L})/iu.test(q)) return true;
    if (/\d\s*(?:g|kg|gr|гр|г|кг)(?!\p{L})/iu.test(q)) return false;
    return (Array.isArray(cats) ? cats : []).some(c => /^en:(?:beverages|drinks|waters|juices|sodas|soft-drinks|plant-based-beverages)$/.test(c));
  }

  // Asks both databases at the same time. Returns a product, null (not found) or throws (no connection).
  async function fetchProduct(code) {
    const sources = [['food', OFF], ['cosmetic', OBF]];
    const results = await Promise.allSettled(
      sources.map(([, base]) => fetchJson(base + '/api/v2/product/' + code + '.json?fields=' + FIELDS))
    );
    let reached = false;
    for (let i = 0; i < sources.length; i++) {
      const r = results[i];
      if (r.status !== 'fulfilled') continue;
      reached = true;
      const d = r.value;
      if (d && (d.status === 1 || d.status === 'success') && d.product) {
        return fromApi(d.product, sources[i][0], sources[i][1], code);
      }
    }
    if (!reached) throw new Error('offline');
    return null;
  }

  // v2.90 (plan step 2 "OFF text first", user 5 Dec): a product on Open Food Facts / Open Beauty Facts with a photo of its list
  // but no typed list. Open Food Facts keeps the text it read from each photo (Google Cloud Vision, <imgid>.json next to the
  // photo). That text is checked like your own photo: names to fix, "Send to Claude", Claude types it into Open Food Facts.
  // Only online; the photo and its text: © Open Food Facts contributors (CC-BY-SA).
  const IMG_HOST = { off: 'https://images.openfoodfacts.org', obf: 'https://images.openbeautyfacts.org' };
  const imgPath = c => (c.length > 8 ? c.padStart(13, '0').replace(/^(\d{3})(\d{3})(\d{3})(\d+)$/, '$1/$2/$3/$4') : c);
  async function offPhotoRead(p) {
    if (!p || p.ingredientsText || !isBarcode(p.code) || !IMG_HOST[p.source]) return null;
    const d = await fetchJson((p.source === 'off' ? OFF : OBF) + '/api/v2/product/' + p.code + '.json?fields=images,lang');
    const im = (d && d.product && d.product.images) || {}, lang = (d && d.product && d.product.lang) || '';
    const keys = Object.keys(im).filter(k => /^ingredients_[a-z]{2}$/.test(k) && im[k] && /^\d+$/.test(String(im[k].imgid)));
    const pick = ['ingredients_' + LANG, 'ingredients_' + lang, 'ingredients_en', 'ingredients_de', 'ingredients_bg'].find(k => keys.includes(k)) || keys[0];
    if (!pick) return null;
    const j = await fetchJson(IMG_HOST[p.source] + '/images/products/' + imgPath(p.code) + '/' + im[pick].imgid + '.json', 12000);
    const res = j && Array.isArray(j.responses) ? j.responses[0] : null;
    const raw = String((res && res.fullTextAnnotation && res.fullTextAnnotation.text) || '');
    let text = raw ? repairNames(cleanOcr(raw)) : '';
    if (text.replace(/[^\p{L}]/gu, '').length < 4) return null;
    const cross = await crossRead(text, listBlocks(raw));                // v2.94: the other languages on that photo check the list
    if (cross && cross.fixes.length) text = cross.text;
    const words = visionWords(res);                                      // v2.94: frames on the Open Food Facts photo
    const offRec = words ? { list: [offImgUrl(p.source, p.code, im[pick].imgid) + '.jpg'], boxes: [words], off: true } : null;
    offRecs.set(p.code, Promise.resolve(offRec));   // no boxes: not asked again
    if (offRec) offRecNow.set(p.code, offRec);      // v3.37
    const q = Object.assign({}, p, { source: 'label', ingredientsText: text, texts: [text], fetchedAt: Date.now(),
      read: Object.assign({ photo: true, off: pick.slice(12), offImg: String(im[pick].imgid), offSrc: p.source, list: new RegExp(HEAD_RE.source, 'iu').test(raw) }, cross ? { cross: { langs: cross.langs, fixes: cross.fixes } } : {}),
      readLeft: leftOut([{ read: raw }], text) });
    crossMarks(q, cross ? cross.fixes : [], text);
    yourPicks(q);                                                         // v3.25: your fixes from earlier labels
    autoPicks(q);                                                         // v2.96
    return q;
  }

  // v2.94 (plan item 3): the Open Food Facts photo of the list with the same frames as your own photo. The word boxes come from the
  // text Open Food Facts read (Google Cloud Vision: pages -> blocks -> paragraphs -> words, each with its corners in pixels).
  // Kept in memory only (not in the photo store: those photos go to Claude as yours); after a restart they are loaded again.
  const offRecs = new Map(), offRecNow = new Map();   // v3.37: offRecNow = the ones already fetched (the check card's map draws at once)
  const offImgUrl = (src, code, imgid) => (IMG_HOST[src] || IMG_HOST.off) + '/images/products/' + imgPath(code) + '/' + imgid;
  function visionWords(res) {
    const pg = res && res.fullTextAnnotation && Array.isArray(res.fullTextAnnotation.pages) ? res.fullTextAnnotation.pages[0] : null;
    if (!pg || !pg.width || !pg.height) return null;
    const out = [];
    for (const b of pg.blocks || []) for (const pa of b.paragraphs || []) for (const w of pa.words || []) {
      const tx = (w.symbols || []).map(x => x.text || '').join(''), v = (w.boundingBox && w.boundingBox.vertices) || [];
      if (!tx || v.length < 4 || out.length >= 1500) continue;
      const xs = v.map(q => q.x || 0), ys = v.map(q => q.y || 0), x0 = Math.min(...xs), y0 = Math.min(...ys);
      out.push([tx, r4(x0 / pg.width), r4(y0 / pg.height), r4((Math.max(...xs) - x0) / pg.width), r4((Math.max(...ys) - y0) / pg.height)]);
    }
    return out.length ? out : null;
  }
  function offPhotoRec(p) {
    if (!p || !p.read || !p.read.off || !p.read.offImg || !isBarcode(p.code)) return Promise.resolve(null);
    if (!offRecs.has(p.code)) {
      const u = offImgUrl(p.read.offSrc, p.code, p.read.offImg);
      offRecs.set(p.code, fetchJson(u + '.json', 12000).then(j => {
        const words = visionWords(j && Array.isArray(j.responses) ? j.responses[0] : null);
        const rec = words ? { list: [u + '.jpg'], boxes: [words], off: true } : null;   // asked once per app start, also when it failed
        if (rec) offRecNow.set(p.code, rec);
        return rec;
      }).catch(() => null));
    }
    return offRecs.get(p.code);
  }
  // the changes the other languages made: shown as changed, with Undo and "from the list in …" (your own fixes stay apart: e.by)
  function crossMarks(p, fixes, main) {
    const ed = (fixes || []).filter(f => !f.drop && main.includes(f.to)).map(f => ({ from: cleanSeg(f.from), to: f.to, by: f.lang }));
    const dr = (fixes || []).filter(f => f.drop && !main.includes(f.from)).map(f => cleanSeg(f.from));
    if (ed.length) p.readEdited = ed;
    if (dr.length) p.readDropped = dr;
  }

  // v3.25 (user 11 Dec, "Fixes teach the app"): a food name you fixed or kept on one label is fixed the same way on every later label
  // (the same words as read; numbers may differ: "Haselnusskeme 13%" fixed once = "Haselnusskeme 20%" fixed too). Only a name the app does
  // not know; shown as changed ("your fix from an earlier label"), one tap undoes it on this product; My lists > Taught names forgets it.
  // "Not an ingredient" is not learned (a word that is junk on one label can be a real name on another).
  const wordsOf = s => String(s || '').split(/\s+/).filter(w => /\p{L}/u.test(w));
  const foodKey = seg => { const k = nrm(wordsOf(cleanSeg(seg)).join(' ').replace(/[^\p{L}\s]/gu, ' ')).replace(/\s+/g, ' ').trim(); return k ? 'food:' + k : ''; };
  function taughtText(seg, tg) {      // the name on this label, changed the way you changed it on the earlier label (its own numbers stay)
    if (cleanSeg(seg) === tg.from) return tg.to;
    const a = wordsOf(tg.from), b = wordsOf(tg.to);
    if (a.length !== b.length) return null;                       // a split or a longer change: only the same text letter for letter
    let j = 0;
    const out = String(seg).split(/(\s+)/).map(w => { if (!/\p{L}/u.test(w)) return w; const k = j++; return a[k] !== b[k] ? b[k] : w; });
    return j === a.length ? out.join('') : null;
  }
  function foodTaught(seg) { const k = foodKey(seg); return k && Object.prototype.hasOwnProperty.call(state.taught, k) ? state.taught[k] : null; }
  function teachFood(seg, v) {      // v = { to } or { keep: true }; saved by the caller (fxAfter)
    const k = foodKey(seg);
    if (!k || (!v.keep && !String(v.to || '').replace(/[.\s]+$/, '').trim())) return false;
    state.taught[k] = Object.assign({ from: cleanSeg(seg), food: true }, v.keep ? { keep: true } : { to: String(v.to).replace(/[.\s]+$/, '').trim() });   // the list end (.) is this label's
    return true;
  }
  function yourPicks(p) {
    if ((p.kind && p.kind !== 'food') || !Object.keys(state.taught).some(k => k.startsWith('food:'))) return;
    let a; try { a = analyze(p); } catch (e) { return; }
    let txt = p.ingredientsText || '';
    const ed = [], kept = [];
    for (const it of readItems(p, a)) {
      if (it.r.kind !== 'food' || (it.state !== 'q' && it.state !== 'none')) continue;   // a name the app knows is never changed
      const tg = foodTaught(it.r.text);
      if (!tg) continue;
      if (tg.keep) { kept.push(keptKey(it.r)); continue; }
      const i = txt.indexOf(it.r.text);
      let to = tg.to ? taughtText(it.r.text, tg) : null;
      if (to && /\.\s*$/.test(it.r.text) && !/[.!?]\s*$/.test(to)) to += '.';   // the end of the list stays
      if (i < 0 || !to || to === it.r.text) continue;
      txt = sepBefore(txt, i) + to + txt.slice(i + it.r.text.length);
      ed.push({ from: cleanSeg(it.r.text), to, by: 'you' });
    }
    if (ed.length) { setText(p, txt); p.readEdited = (p.readEdited || []).concat(ed); }
    if (kept.length) { p.readKept = (p.readKept || []).concat(kept); p.readKeptYou = (p.readKeptYou || []).concat(kept); }
    if (ed.length || kept.length) verdictCache.delete(p.code);
  }

  // v2.96 (user 6 Dec: "if two things are possible it is usually the most likely one ... for safe stuff we can save the extra
  // check"): a name the photo reader got a little wrong takes its first guess by itself when the name as read and every guess
  // are plain names (green: no allergen, no additive with a concern, no rule, nothing on your list). Only a small change (OCR distance 2 or less).
  // Shown as changed ("chosen by the app"), one tap undoes it. Anything with a warning stays a question for you.
  let autoPickOn = true;   // tests that need the questions switch it off (LC.autoPickOff)
  function autoPicks(p) {
    if (!autoPickOn || (p.kind && p.kind !== 'food')) return;
    let a; try { a = analyze(p); } catch (e) { return; }
    // plain = the same answer as any harmless name: green (no allergen, no additive with a concern, no rule, not your list, not vegan-unsure)
    const plain = s => { try { const rows = analyzeFood(Object.assign({}, p, { ingredientsText: s, texts: [s] }), s); return rows.length > 0 && rows.every(r => r.group === 'green'); } catch (e) { return false; } };
    const letters = s => LCDB.norm(String(s)).replace(/[^\p{L}]/gu, '');
    const picks = [];
    for (const it of readItems(p, a)) {
      if (it.state !== 'q' || it.r.kind !== 'food' || it.r.garbled || !it.guesses.length) continue;
      const from = letters(it.r.text), to = letters(it.guesses[0]);
      if (!from || !to || from === to || LCDB.ocrDist(from, to, 2) > 2) continue;
      if (!plain(it.r.text) || !it.guesses.every(plain)) continue;
      picks.push({ text: it.r.text, to: it.guesses[0] });
    }
    let txt = p.ingredientsText || '';
    const ed = [];
    for (const k of picks) { const i = txt.indexOf(k.text); if (i < 0) continue; txt = sepBefore(txt, i) + k.to + txt.slice(i + k.text.length); ed.push({ from: cleanSeg(k.text), to: k.to, by: 'auto' }); }
    if (!ed.length) return;
    setText(p, txt);
    p.readEdited = (p.readEdited || []).concat(ed);
    verdictCache.delete(p.code);
  }

  const isOwn = q => !!q && (q.source === 'label' || q.readOk || q.claude || q.front || q.capture || (q.accepted && q.accepted.length));
  function saveProduct(p) {
    state.products[p.code] = p;
    verdictCache.delete(p.code);
    // v2.43: products you checked yourself are never removed by the limit; only copies from the internet / the pack go
    const codes = Object.keys(state.products).filter(c => !state.favs.includes(c) && !isOwn(state.products[c]));
    const extra = Object.keys(state.products).length - MAX_PRODUCTS;
    if (extra > 0) {
      codes
        .sort((a, b) => {
          const pa = state.products[a], pb = state.products[b];
          const la = pa.source === 'label' ? 1 : 0, lb = pb.source === 'label' ? 1 : 0;
          return (la - lb) || (pa.fetchedAt - pb.fetchedAt);
        })
        .slice(0, extra)
        .forEach(c => delete state.products[c]);
    }
    // v2.28: the phone storage is full before the limit: drop the oldest products (first those from the online lists, then the read ones;
    // favourites stay) until it fits.
    let guard = 0;
    while (!store.trySet('products', state.products) && guard++ < 40) {
      const drop = Object.keys(state.products).filter(c => c !== p.code && !state.favs.includes(c))
        .sort((x, y) => ((state.products[x].source === 'label' ? 1 : 0) - (state.products[y].source === 'label' ? 1 : 0)) || (state.products[x].fetchedAt - state.products[y].fetchedAt))
        .slice(0, 25);
      if (!drop.length) { store.set('products', state.products); break; }
      drop.forEach(c => delete state.products[c]);
    }
  }

  function addHistory(p, verdict) {
    state.history = state.history.filter(h => h.code !== p.code);
    state.history.unshift({ code: p.code, name: p.name, brand: p.brand, kind: p.kind, verdict, time: Date.now() });
    state.history = state.history.slice(0, MAX_HISTORY);
    store.set('history', state.history);
    renderHistory();
  }

  async function lookup(raw, forceOnline) {
    const code = String(raw || '').replace(/\D/g, '');
    if (code.length < 8 || code.length > 14) {
      toast(t('err.digits'));
      return;
    }
    if (linkFor && Date.now() - linkFor.at < 5 * 60e3) { const p = linkFor.p; linkFor = null; linkToBarcode(p, code); return; }   // v2.43
    linkFor = null;
    if (!forceOnline) scanStart('barcode', code);   // v3.27: scan log
    if (!(camFor === code && camSheetOk())) showChecking(code);   // v3.15: from the camera the found sign stays
    await ownReady;

    const cached = state.products[code];
    const own = !forceOnline && !(cached && cached.source === 'label') && ownBy(code);
    if (own) { showProduct(own); ownPicture(own); return; }
    const noCats = cached && !cached.claude && (cached.source === 'off' || cached.source === 'obf') && navigator.onLine !== false
      && (!Array.isArray(cached.cats) || (cached.source === 'off' && !Array.isArray(cached.traces)));   // v2.51: once more for the "may contain" list
    const fresh = cached && !forceOnline && !noCats &&
      (cached.source === 'label' || cached.claude || Date.now() - cached.fetchedAt < CACHE_DAYS * 864e5);   // v2.82: a list Claude fixed is not loaded again over the fix
    if (fresh) { await showProduct(cached); if (isOwn(cached)) showKnown(cached); return; }
    // v2.37: the offline pack answers at once; online data follows quietly (pictures, categories, newer text)
    const pk = forceOnline ? null : await packFind(code);
    if (pk && pk.ingredientsText) { saveProduct(pk); showProduct(pk); packRefresh(code); return; }

    try {
      let p = await fetchProduct(code);
      // v2.90 ("OFF text first"): no typed list, but a photo of the list: the text Open Food Facts read from that photo
      if (p && !p.ingredientsText) { const q = await offPhotoRead(p).catch(() => null); if (q) p = q; }
      if (p) { saveProduct(p); showProduct(p); }
      else if (cached) showProduct(cached, t('status.notOnline'));
      else if (pk) { saveProduct(pk); showProduct(pk); }       // the pack knows the name, not the ingredients
      else showNotFound(code);
    } catch (e) {
      if (cached) showProduct(cached, t('status.noConn'));
      else if (pk) { saveProduct(pk); showProduct(pk); }
      else showOffline(code);
    }
  }

  // ---------- Small helpers for the screens ----------
  const $ = id => document.getElementById(id);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return n;
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function icon(d, cls) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
    return s;
  }
  const ICON = {
    chev: 'M9 6l6 6-6 6',
    back: 'M15 5l-7 7 7 7',
    cam: 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z',
    info: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0zM12 11v6M12 7.5h.01',
    again: 'M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7',
    bar: 'M4 6v12M7 6v12M11 6v12M14 6v12M17 6v12M20 6v12',                    // v3.18: Scan another
    home: 'M4 11.5 12 5l8 6.5M6.5 10v9h11v-9M10 19v-5h4v5',                  // v3.18: Home
    heart: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z',
    share: 'M12 15V4M8 8l4-4 4 4M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13',
    close: 'M6 6l12 12M18 6L6 18',
    tag: 'M3.5 12.5v-8a1 1 0 0 1 1-1h8l8 8-9 9zM8 8h.01',
    pen: 'M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3zM14.5 7.5l2 2',
    ok: 'M5 12.5l4.5 4.5L19 7.5',
    warn: 'M12 4l9 16H3zM12 10v4M12 17.5v.01',   // v2.83: a triangle with ! (list changed)
    plus: 'M12 6v12M6 12h12',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    scan: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 12h8',
    globe: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0zM3.5 9h17M3.5 15h17M12 3c-2.5 3-2.5 15 0 18M12 3c2.5 3 2.5 15 0 18',
    send: 'M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4',
    code: 'M4 6v12M7 6v12M11 6v12M14 6v12M17 6v12M20 6v12',
    kbd: 'M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M7 14h10',
    food: 'M7 3v8a2 2 0 0 0 4 0V3M9 11v10M16 21V3c-2 1.5-3 4-3 7h3',
    bottle: 'M10 3h4M10.5 3v3.5L8 9v10.5A1.5 1.5 0 0 0 9.5 21h5a1.5 1.5 0 0 0 1.5-1.5V9l-2.5-2.5V3M8 13h8',
    spray: 'M9 8h6v12a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1zM10 8V5h4v3M14 5h3M17 3v4',
    zoom: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',   // v2.70: open the picture big
    trash: 'M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13',
    shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',   // v2.70: Settings rows
    doc: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3',
    lock: 'M7 10h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM8.5 10V7a3.5 3.5 0 0 1 7 0v3'
  };
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener', text });

  function fmtDate(ms) {
    try { return new Date(ms).toLocaleDateString(LOCALE[LANG], { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

  // v2.36 typing mode: the app bar, the tab bar and the type screen's title, help text, buttons and Save fold away
  function setTyping(on) {
    document.body.classList.toggle('kbtype', on);
    $('typePanel').classList.toggle('typing', on);
  }

  function hideAll() {
    closeMore(true);
    setTyping(false);
    $('result').hidden = true;
    $('labelPanel').hidden = true;
    $('searchPanel').hidden = true;
    $('typePanel').hidden = true;
    $('checkPanel').hidden = true;
    $('nfPanel').hidden = true;                                          // v3.13
    clearInterval(nfRetryT);
    sheetOff();                                                          // v3.15
    $('status').hidden = true;
  }

  function showScanner() {
    hideAll();
    $('scanner').hidden = false;
    renderToCheckRow();
    state.current = null;
    window.scrollTo({ top: 0 });
    fitSoon();
  }

  // Label reading and ingredient search open as their own screen (phone Back returns).
  function showPanel(id) {
    hideAll();
    stopCamera();
    $('scanner').hidden = true;
    $(id).hidden = false;
    window.scrollTo({ top: 0 });
  }

  function closePanel() {
    const v = history.state && history.state.view;
    if (v === 'label' || v === 'search' || v === 'type' || v === 'check' || v === 'nf') { try { history.back(); return; } catch (e) { /* fall through */ } }
    // v2.76: photos read from the in-app camera: the step under the camera is the label screen, so 2 steps back = the start screen
    if (v === 'cam' && history.length > 2) { try { closeCam(true); history.go(-2); return; } catch (e) { /* fall through */ } }
    showScanner();
  }

  function showStatus(text, buttons) {
    const s = $('status');
    s.className = 'status';
    s.replaceChildren(el('p', { text, class: 'status-text' }));
    if (buttons && buttons.length) s.append(el('div', { class: 'row' }, buttons));
    s.hidden = false;
  }

  // Big "Checking …" card in the place of the result, while a barcode is looked up.
  function showChecking(code) {
    hideAll();
    $('scanner').hidden = true;
    const s = $('status');
    s.className = 'status busy';
    s.replaceChildren(
      el('span', { class: 'spin', 'aria-hidden': 'true' }),
      el('div', {},
        el('strong', { text: t('status.checking') }),
        el('p', { text: t('status.barcode', { code }) }),
        el('p', { class: 'src', text: t('status.searching') })));
    s.hidden = false;
    window.scrollTo({ top: 0 });
  }

  // ---------- History (Back button) ----------
  // States: { tab } · { tab: 'scan', view: 'result', code } · same + { detail: i }.
  function pushState(st, hash) {
    try {
      const cur = history.state || {};
      // v2.49 (user 28 Nov): a result after "Read a label" / "Type the list" takes that step's place, so one Back = the start screen
      // v2.60: the camera screen and the number box too
      if (st.view === 'result' && !st.detail && !st.sheet && ((cur.view === 'result' && !cur.detail) || ['label', 'type', 'scan', 'code', 'nf'].includes(cur.view))) history.replaceState(st, '');   // v3.13: + 'nf'
      else history.pushState(st, '', hash || undefined);
    } catch (e) { /* ignore */ }
  }

  // ---------- Result screen ----------
  // v2.13: a new result can be felt without looking: 1 short buzz = no warnings, 2 = check, 3 = avoid (Android).
  let buzzNext = false;
  function buzz(verdict) {
    const pat = { ok: [70], check: [70, 90, 70], avoid: [70, 90, 70, 90, 70] }[verdict];
    if (!pat || !state.vibrate || !navigator.vibrate) return;
    try { navigator.vibrate(pat); } catch (e) { /* not allowed here */ }
  }
  async function showProduct(p, note) {
    if (readDone && readDone.code === p.code) { readDone = null; renderReadRow(); }   // v2.85
    fixOn = null; closePhotoView(true);                                // v3.06
    if (DBINFO === null) {
      showStatus(t('status.dbLoading'));
      await dbReady;
    }
    if (!DBINFO) {
      hideAll();
      $('scanner').hidden = false;
      showStatus(t('status.dbFail'));
      return;
    }
    applyName(p);
    applyListPick(p);   // v2.75
    // v3.15: a code found by the camera, or a list photographed in the camera: the result is a sheet over the camera
    const sheet = (camFor === p.code || camReadFor === p.code) && (camSheetOk() || (camReadFor === p.code && history.state && history.state.view === 'label'));
    const fromRead = camReadFor === p.code;
    camFor = null; camReadFor = null;
    if (sheet && fromRead) { try { history.replaceState({ tab: 'scan', view: 'result', code: p.code, sheet: 1 }, ''); } catch (e) { /* ignore */ } }
    else pushState(sheet ? { tab: 'scan', view: 'result', code: p.code, sheet: 1 } : { tab: 'scan', view: 'result', code: p.code });
    state.filter = null;
    state.open = null;
    state.detailsOpen = false;
    readShown.clear();                                                  // v3.41
    const a = renderResult(p, note);
    addHistory(p, a.verdict);
    scanDone(p, a);   // v3.27: scan log
    if (buzzNext) { buzzNext = false; buzz(a.verdict); }
    if (sheet) { if (fromRead) camUnderSheet(); }
    else $('result').scrollIntoView({ behavior: smooth(), block: 'start' });
    claudeWatch(p);   // v2.83: once a month for a list Claude fixed
  }

  function renderResult(p, note) {
    applyName(p);
    const a = analyze(p);
    state.current = { p, a };
    if (!state.open) state.open = { red: true, orange: true, info: false, nodata: false, green: false };
    hideAll();
    $('scanner').hidden = true;
    if (note) showStatus(note);

    const r = $('result');
    r.classList.remove('v-ing', 'v-read');
    r.classList.toggle('ans', !(fixOn && fixOn.code === p.code));            // v3.41: the bar at the bottom stays at the same place
    if (fixOn && fixOn.code === p.code) { r.replaceChildren(...fixScreen(p, a)); r.hidden = false; return a; }   // v3.06: "Fix names" screen
    const known = a.verdict !== 'unknown';
    const grey = a.verdict === 'partial' || a.verdict === 'unknown';
    const photo = !!(p.read && p.read.photo), typedP = !!(p.read && p.read.typed);
    // v2.34 (new look, result B): answer, what the app read, "Show all N ingredients", tip (grey), use question, details, and the two buttons at the bottom.
    // Heart, share, 2nd photo, type, "Send to Claude" and "Look up online" are in the ⋯ menu (moreMenu).
    // v3.18 (user 10 Dec, market test: "an easier way back to the main menu, or to scan another product"; mockup line "5=A · Scan tab=Home on"):
    // every result ends with "Scan another" (the barcode camera) and "Home" (the start screen). "Photo again" / "Photo the label" /
    // "Change the list" is a link above them on an incomplete result, and always in the ⋯ menu.
    const again = el('button', { class: 'linkbtn qagainbtn', id: 'againBtn', type: 'button', onclick: () => (typedP ? openType(p) : openLabel(p)) },
      icon(typedP ? ICON.pen : ICON.cam), el('span', { text: t(againKey(p)) }));
    const next = el('button', { class: 'btn ' + (a.verdict === 'unknown' ? 'btn-ghost' : 'btn-primary'), id: 'nextBtn', type: 'button', onclick: scanNext }, icon(ICON.bar), el('span', { text: t('btn.nextProduct') }));
    const home = el('button', { class: 'btn btn-ghost sq', id: 'homeBtn', type: 'button', 'aria-label': t('btn.home'), title: t('btn.home'), onclick: goHome }, icon(ICON.home));   // v3.41: an icon
    const rc = known && !typedP ? readCard(p, a) : null;
    if (!rc) readShown.delete(p.code);
    const view = resView(p);                                            // v3.41: '' the answer · 'ing' Ingredients · 'read' What the app read
    if (view) r.classList.add('v-' + view);
    // v3.04 (user 7 Dec "yes go"; multi-photo study): a list read from ONE photo with orange names, or cut off, asks for a 2nd photo of
    // the same list; the two lists are then lined up and the check card asks only about the names they do not agree on
    const orangeN = rc && !okedBy(p) ? readItems(p, a).filter(unkState).length : 0;
    const ask2 = photo && p.source === 'label' && known && !marksOn(p) && !((p.read && p.read.photos) >= 2) && (orangeN > 0 || a.weak === 'Cut');
    // v3.31 (user 13 Dec, mockup "Ask for a 2nd photo"): a list read from ONE photo with words cut off at both edges, or read with low
    // confidence, gets a card "2nd photo" in place of the small link (never instead of the answer); not for a list you or Claude checked
    const askK = photo && p.source === 'label' && known && !typedP && !marksOn(p) && !((p.read && p.read.photos) >= 2) && !okedBy(p) ? askOf(p) : '';
    // v2.70 (user 30 Nov: "If it's all clear and checked why do we need the photo the label option?"; chose "Hide on Clear"):
    // a Clear result from a database or our list shows only "Next product"; "Photo the label" is in the ⋯ menu.
    const side = known ? sideOf(p, a) : '';                            // v3.44: the photo shows the wrong side of the pack
    r.replaceChildren(...[
      // v2.49 (user 28 Nov): a visible Back on the result, like the other screens. Everything here is saved at once.
      // v3.07 (G2): the top bar has the product (thumb, name, brand · kind) and the ⋯ menu; under it the ring, the word and the tiles.
      // "Fix N names" is the "✎ N names to fix" line and tile; "Ingredients" and the Open Food Facts line are in the ⋯ menu.
      g2Bar(p),
      known ? g2Card(p, a, rc, ask2, askK, side) : answerCard(p, a),   // "No ingredients": today's card (no list = no ring)
      view === 'read' ? rc : null,   // v2.33: "What the app read" (v3.41: its own screen, from the ⋯ menu or "See all N names")
      photo && p.source === 'label' && a.weak && !typedP && !side ? edgeAgainRow(p) : null,   // v3.15
      (grey && photo && !a.unrec && !known) ? el('div', { class: 'qtip', id: 'capHint' }, icon(ICON.scan), el('p', { text: t('cap.' + (a.weak || (a.unknown ? 'Glare' : 'Few'))) })) : null,
      p.kind === 'cosmetic' && known && !side && needsUse(p, a) ? useBar(p) : null,
      el('div', { id: 'details', class: 'details', hidden: known ? !state.detailsOpen : null }, ...[
        known ? detailsTop(p, a) : null,
        productChips(p, a),
        el('div', { id: 'groups' }),
        p.ingredientsText
          ? el('details', { class: 'ingr' },
              el('summary', { text: t('ingredientsTitle') }),
              el('p', { class: 'ingredients', text: p.ingredientsText.replace(/^\s*[\p{L} ]{2,20}[:：]\s*/u, '') }))
          : null,
        dbWarn()
      ].filter(Boolean)),
      grey && known && !side ? el('p', { class: 'qagain', id: 'qAgain' }, again) : null,
      el('div', { class: 'qbar qhome' + (grey ? ' grey' : ''), id: 'qBar' }, next, home)
    ].filter(Boolean));
    renderGroups();
    r.hidden = false;
    if ($('fxInline')) fxiFill();                                       // v3.32: the chips come after the answer
    if (history.state && history.state.sheet && history.state.code === p.code) sheetDress(r);   // v3.15
    againNote();                                                       // v3.20
    return a;
  }

  // v2.71 (user 30 Nov, chose "A · Clear + note"): a database list with only 1 ingredient that is not in the product name
  // (Baileys "Likör (Sahne, Schokolade)"; 5 % of the offline pack's food lists) stays "Clear", with a note and "Photo the label".
  const words4 = s => LCDB.norm(s || '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 4);
  function shortDbList(p, a) {
    if (a.verdict !== 'ok' || !(p.source === 'off' || p.source === 'obf') || !p.ingredientsText) return false;
    const parts = LCDB.splitIngredients(p.ingredientsText);
    if (parts.length !== 1) return false;
    const nw = words4([p.name, p.brand].join(' ')), iw = words4(parts[0]);
    return !!nw.length && !iw.some(w => nw.some(n => n.includes(w.slice(0, 5)) || w.includes(n.slice(0, 5))));
  }
  const labelInMenu = (p, a) => a.verdict === 'ok' && !(p.read && (p.read.photo || p.read.typed)) && p.source !== 'label' && !shortDbList(p, a);
  const againKey = p => (p.read && p.read.typed ? 'type.edit' : p.source === 'label' ? 'btn.again' : 'btn.photoLabel');   // v3.18
  // v3.41: "Ingredients" and "What the app read" are own screens over the answer, each with its own history step (Back = the answer)
  const resView = p => {
    const a = state.current && state.current.p === p ? state.current.a : null;
    return !a || a.verdict === 'unknown' ? '' : state.detailsOpen ? 'ing' : readShown.has(p.code) ? 'read' : '';
  };
  let viewBack = false, nextAfter = false;                               // our own step back (the screen is already drawn)
  function viewStep(k, on) {
    const st = history.state || {};
    try {
      if (on) history.pushState(Object.assign({}, st, { [k]: 1 }), '');
      else if (st[k]) { viewBack = true; history.back(); }
    } catch (e) { viewBack = false; }
  }
  function toggleDetails(open) {
    const p = state.current && state.current.p, on = open === undefined ? !state.detailsOpen : !!open;
    if (!p || on === !!state.detailsOpen) return;
    state.detailsOpen = on;
    viewStep('ing', on);
    renderResult(p);
    window.scrollTo({ top: 0 });
  }
  function openRead(p) {
    if (readShown.has(p.code)) return;
    readShown.add(p.code); readOpen.add(p.code);                         // a checked list opens in full
    viewStep('rd', true);
    renderResult(p);
    window.scrollTo({ top: 0 });
  }
  function closeRead(p) {
    readShown.delete(p.code); readPick = null; readEdit = false; readAll = null; readAddOpen = null;
    viewStep('rd', false);
    renderResult(p);
    window.scrollTo({ top: 0 });
  }

  // The answer: one word, why, "instead" and the colour strip. Everything else is under "Details".
  const QA_ICON = {
    avoid: 'M7 7l10 10M17 7L7 17', check: 'M12 6.5v7M12 17.5h.01', ok: 'M6 12.5l4 4L18 8',
    unknown: 'M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.4M12 17.5h.01'
  };
  QA_ICON.partial = QA_ICON.unknown; QA_ICON.okyou = QA_ICON.ok;   // v2.85
  // v2.65 (user 30 Nov: "when a food is found by barcode it should indicate it so you know it's fully checked"; then
  // "what I lack is seeing how many ingredients there are and how many are checked"; chose "Count: B" + "Source mark: A"):
  // a bar with one block per ingredient (striped = not recognised), "6 of 9 checked", and where the list came from.
  // v2.68 (user 30 Nov: "All correct" changed nothing on a typed list): after "All correct" the names the app does not know
  // are "checked by you" (grey), not "not recognised" (amber). The app still has no data on them.
  const unkState = x => x.state === 'q' || x.state === 'none';
  // v2.84 (user 4 Dec: "Why does this say unrecognised even after u have checked it?", chose "Yes, grey"): a name the app does
  // not know yet in a list Claude checked is "checked by Claude" (grey), not "not recognised"; it gets data with the next build
  // v3.29 (kickoff 12 Dec: Lane Sticks, Baklava, Munchmallow from our list showed "to fix"): a product of our list (data/products.json)
  // was checked from the label by Claude: a name the app does not know yet is "checked by Claude" (grey), never "to fix"
  const okedBy = p => p && p.readOk ? 'you' : p && (p.claude || p.source === 'own') ? 'claude' : '';
  function countLine(items, a, p) {
    const by = okedBy(p), kept = items.filter(x => x.state === 'kept').length;   // v2.89: names you kept as read count as checked by you
    const you = (by ? items.filter(unkState).length : 0) + kept;
    const miss = by ? 0 : items.filter(unkState).length, done = items.length - miss - you;
    const bar = el('div', { class: 'qseg', 'aria-hidden': 'true' }, items.map(x => {
      const unk = unkState(x) || x.state === 'kept', g = x.r.accepted ? 'orange' : x.r.group;   // v2.85: an accepted point stays orange in the bar
      return el('i', { class: unk && g !== 'red' && g !== 'orange' ? (by || x.state === 'kept' ? 'you' : 'unk') : g === 'green' ? null : 'g-' + g });
    }));
    return el('div', { class: 'qcount' + (miss || you ? '' : ' all'), id: 'qCount' }, bar,
      el('p', { class: 'qcnt' }, el('b', { text: t('cnt.of', { n: done, of: items.length }) }), miss || you ? null : ' ✓'),
      // v2.81 (user 3 Dec: "I don't see a way where I can press and see which was the unrecognised item"): a tap opens
      // Ingredients at the first one (its strip block marked, its row flashes)
      miss ? el('p', { class: 'qmiss' }, el('button', { class: 'qmissbtn', id: 'qMiss', type: 'button', text: tn('cnt.miss', miss) + ' ›',
        onclick: () => {
          const x = items.find(y => unkState(y));
          if (!x) return;
          toggleDetails(true);
          jumpTo(x.r.i);
        } })) : null,
      you ? el('p', { class: 'qyou', text: tn(by === 'claude' ? 'cnt.claude' : 'cnt.you', you) }) : null);
  }
  // v2.91 (user 5 Dec, mockup 3): does Open Food Facts / Open Beauty Facts know this barcode, and what does it have (list,
  // nutrition, photo); the main nutrition values. v3.28: plain rows; "Quick capture for Claude" and the web search are gone.
  function offLine(p, menu) {
    if (!p || !isBarcode(p.code)) return null;
    const saved = state.products[p.code] || {}, info = p.offInfo || saved.offInfo;
    if (!info) return null;
    const db = info.db === 'obf' ? 'Open Beauty Facts' : 'Open Food Facts', kids = [];
    if (info.none) kids.push(el('p', { class: 'odh' }, icon(ICON.info), el('span', { text: t('odb.none') })));
    else {
      // v3.28 (user 12 Dec: "no list, no photo, what does that mean"): plain rows "Ingredient list · no", "Nutrition · yes · fat …"
      const n = p.nut || saved.nut, f = x => String(x).replace('.', LANG === 'en' ? '.' : ','), has = x => x !== null && x !== undefined;
      const parts = n ? [has(n.fat) ? t('odb.fat', { g: f(n.fat) }) : null, has(n.sugar) ? t('odb.sugar', { g: f(n.sugar) }) : null, has(n.salt) ? t('odb.salt', { g: f(n.salt) }) : null].filter(Boolean) : [];
      const row = (k, on, more) => el('p', { class: 'odrow' }, el('b', { text: t(k) }), el('span', { class: on ? 'yes' : 'no', text: t(on ? 'odb.yes' : 'odb.no') + (on && more ? ' · ' + more : '') }));
      kids.push(el('p', { class: 'odh odlab', text: t('odb.has', { db }) }),
        row('odb.rList', info.list),
        info.db !== 'obf' ? row('odb.rNut', info.nut, parts.length ? parts.join(' · ') + ' ' + t(n.ml ? 'odb.per100ml' : 'odb.per100g') : '') : null,
        row('odb.rPic', info.pic));
    }
    return el('div', { class: 'odinfo' + (menu ? ' inmenu' : ''), id: 'offLine' }, ...kids);
  }
  const dayMonth = ms => { try { return new Date(ms).toLocaleDateString(LOCALE[LANG], { day: 'numeric', month: 'short' }); } catch (e) { return ''; } };
  const chgLine = p => (p.claude && p.claude.changed ? el('p', { class: 'qchg', id: 'qChg' }, icon(ICON.warn), el('span', { text: t(p.claude.changed.sent ? 'chg.sent' : 'chg.line') })) : null);
  function sourceMark(p, menu) {
    let ic = 'code', txt = 'src.barcode', sub = '', db = true, hint = '';
    const when = p.claude && p.claude.at > 1e12 ? dayMonth(p.claude.at) + ' · ' : '';   // v2.83 (mockup "date on"): "3 Dec · "
    if (p.source === 'off' || p.source === 'obf') {
      sub = p.pack ? t('src.offline') : p.source === 'obf' ? 'Open Beauty Facts' : 'Open Food Facts';
      if (p.claude) { ic = 'ok'; txt = 'src.claude'; sub = when + sub; }   // v2.83: a database list Claude fixed says so
    }
    else if (p.source === 'own') { txt = isBarcode(p.code) ? 'src.barcode' : 'src.list'; sub = isBarcode(p.code) ? t('src.ourList') : ''; }
    else if (p.claude) { ic = 'ok'; txt = 'src.claude'; sub = when + t('src.fromPhoto'); }
    else if (p.read && p.read.photo && p.read.off) { ic = 'cam'; txt = 'src.offPhoto'; db = false; hint = t('src.offCredit'); if (p.readOk) sub = t('src.byYou'); }   // v2.90
    else if (p.read && p.read.photo) { ic = 'cam'; txt = 'src.photo'; db = false; if (p.readOk) sub = t('src.byYou'); }   // v2.65 tidy: no hint line (the count shows it)
    else { ic = 'kbd'; txt = 'src.typed'; db = false; }
    // v2.83 (mockup "result A"): the database list changed since Claude's check -> one orange line under it
    const chg = menu ? null : chgLine(p);   // v3.07: in the ⋯ menu the orange line stays on the screen (under the tiles)
    return el('div', { class: 'qsrc' + (menu ? ' inmenu' : ''), id: 'qSrc' },
      el('span', { class: 'qsrc-chip' + (db ? ' db' : '') }, icon(ICON[ic]), el('span', {}, t(txt), sub ? el('small', { text: ' · ' + sub }) : null)),
      hint ? el('small', { class: 'qsrc-hint', text: hint }) : null, chg);
  }
  // v2.70 (user 30 Nov: "show the picture central and bigger"; chose "B · picture with ring"): with a product picture the
  // picture is big, framed in the answer colour, with the mark on its corner; a tap opens it full size (openPhoto).
  function qWord(p, v) {
    const word = t('v.' + v), src = picOf(p);
    const mark = el('span', { class: 'qi' + (src ? ' qbadge' : '') }, icon(QA_ICON[v]));
    return el('div', { class: 'qw' + (src ? ' haspic' : '') },
      src ? el('div', { class: 'qpicw' },
        el('button', { class: 'qpic', type: 'button', id: 'frontBtn', 'aria-label': t('front.view'), onclick: () => openPhoto(p) },
          el('img', { src, alt: '', onerror: () => { if (src === p.image) badPics.add(src); afterFront(p); } }),
          el('span', { class: 'qzoom', 'aria-hidden': 'true' }, icon(ICON.zoom))),
        mark) : mark,
      el('b', { class: word.length > 12 ? 'long' : null, text: word }));
  }
  // v2.70 (user 30 Nov: "I'm lacking the option to see a bigger picture of the product when I press on it"): the picture
  // full size, with "New photo" and (for your own photo) "Remove". It uses the ⋯ menu's place (#moreMenu), so the phone's
  // Back closes it like the menu.
  function openPhoto(p) {
    closeMore();
    const src = picOf(p), own = !!frontOf(p.code);
    if (!src) { askFront(p); return; }
    const act = (id, ic, text, fn, cls) => el('button', { class: 'pvbtn' + (cls ? ' ' + cls : ''), type: 'button', id, onclick: () => closeMore().then(fn) }, icon(ic), el('span', { text }));
    const sheet = el('div', { class: 'msheet pview', id: 'moreMenu', role: 'dialog', 'aria-modal': 'true', 'aria-label': p.name || t('ph.unnamed') },
      el('div', { class: 'pvbar' },
        el('button', { class: 'iconbtn round', type: 'button', id: 'pvClose', 'aria-label': t('more.close'), onclick: () => closeMore() }, icon(ICON.close)),
        el('div', { class: 'pvname' }, el('strong', { text: p.name || t('ph.unnamed') }), el('small', { text: t(own ? 'front.yours' : 'front.fromDb') }))),
      el('div', { class: 'pvimg' }, el('img', { src, alt: p.name || '' })),
      el('div', { class: 'pvacts' },
        act('pvNew', ICON.cam, t('front.new'), () => askFront(p)),
        own ? act('pvRm', ICON.trash || ICON.close, t('front.remove'), () => removeFront(p), 'danger') : null));
    try { history.pushState(Object.assign({}, history.state || {}, { menu: 1 }), ''); } catch (e) { /* ignore */ }
    document.body.append(sheet);
    document.documentElement.classList.add('noscroll');
    $('pvClose').focus();
  }
  // v2.76 (review item 2, A): a food row with one additive: the title is its name in the app language + E-number
  // ("Tartrazine · E102"); the words of the label move to the small line ("on the label: Оцветител: тартразин").
  function rowTitle(r) {
    if (r.inLabel) return { title: r.inLabel, why: whyOf(r) };   // v3.27
    const ad = r.kind === 'food' && r.additives && r.additives.length === 1 ? r.additives[0] : null;
    if (!ad || !ad.name || !ad.e) return { title: r.label, why: whyOf(r) };
    const key = ad.e + ' ' + ad.name, k = x => String(x).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const rest = r.sub ? r.sub.parts.filter(x => x && x !== key) : [];
    const onLabel = r.pos && k(r.label) !== k(ad.name) && k(r.label) !== k(ad.e) ? t('qa.onLabel', { text: r.label }) : null;
    return { title: cap(ad.name) + ' · ' + ad.e, why: [...rest, onLabel].filter(Boolean).join(' · ') };
  }
  function answerCard(p, a) {
    const v = shownV(a), word = t('v.' + v), acc = accN(a);
    const items = v === 'unknown' ? [] : readItems(p, a);
    // v2.65: the count replaces "N ingredients checked" (green) and "N of M recognised" (grey); other lines stay
    const fl = v === 'okyou' ? el('p', { class: 'qy one acc', id: 'oneLine', text: tn('qa.accN', acc) })
      : items.length && (v === 'ok' || (v === 'partial' && (a.unknown || a.unrec) && !a.noList && !a.weak)) ? null : frontLine(a);
    // v3.28 (user 12 Dec, mockup "No list: today and new"): "No list yet" with its reason beside the "?", then one big button
    // "Photo the ingredient list" (it was a small link under the card); the Open Food Facts lines are plain words
    const nolist = v === 'unknown', qw = qWord(p, v);
    if (nolist && fl && a.summary !== t('sum.unknown'))   // v3.41: the button says what to do; only another reason is written
      { const b = qw.querySelector(':scope > b'), w = el('div', { class: 'qwt' }); b.replaceWith(w); w.append(b, fl); }
    const typedP = !!(p.read && p.read.typed);
    const card = el('section', { class: 'qa v-' + v + (nolist ? ' nolist' : ''), id: 'answer', 'aria-label': word },
      qw,   // v3.07: the name is in the top bar (g2Bar); this card is only for "No ingredients" now
      nolist ? el('button', { class: 'btn btn-primary qphoto', id: 'againBtn', type: 'button', onclick: () => (typedP ? openType(p) : openLabel(p)) },
        icon(typedP ? ICON.pen : ICON.cam), el('span', { text: t(againKey(p)) })) : fl,   // v2.34: one short line under the word
      items.length ? countLine(items, a, p) : null,
      shortDbList(p, a) ? el('div', { class: 'qshort', id: 'qShort' }, icon(ICON.info), el('p', { text: t('short.note') })) : null
    );
    // v2.34: the colour counts as chips; a tap opens "Details" at that colour (v2.65: not green or grey: the count says them)
    const cnt = g => a.counts[g] - (g === 'info' ? acc : 0);   // v2.85: accepted points have their own chip
    const chipGroups = v !== 'unknown' && a.rows.length ? GROUPS.filter(g => cnt(g) && g !== 'green' && !(g === 'nodata' && items.length)) : [];   // nodata = "not recognised" in the count
    if (chipGroups.length || acc) {
      card.append(el('div', { class: 'qchips', id: 'qChips', role: 'group', 'aria-label': t('strip.aria') },
        chipGroups.map(g => el('button', { type: 'button', class: 'qchip g-' + g, 'data-g': g, onclick: () => openGroup(g) },
          el('i', { 'aria-hidden': 'true' }), el('span', {}, el('b', { text: String(cnt(g)) }), ' ' + t('legend.' + g)))),
        acc ? el('button', { type: 'button', class: 'qchip acc', 'data-g': 'acc', onclick: () => { const q = $('qAcc'); if (q) q.scrollIntoView({ block: 'center', behavior: smooth() }); } },
          el('i', { 'aria-hidden': 'true' }), el('span', {}, el('b', { text: String(acc) }), ' ' + t('legend.acc'))) : null));
    }
    if (v !== 'unknown' && a.rows.length) { card.append(sourceMark(p)); const cb = countryBox(p); if (cb) card.append(cb); }
    const ol = offLine(p); if (ol) card.append(ol);   // v2.91: what Open Food Facts has
    if (p.capture && !(p.claude && p.claude.at > p.capture.at)) card.append(el('p', { class: 'qtip capwait', id: 'capWait', text: t('qc.waiting', { n: p.capture.n || 1 }) }));   // v2.91
    // v2.34: the red and orange names, each with a short "why"; a tap opens the ingredient
    const hot = a.rows.filter(r => r.group === 'red').concat(a.rows.filter(r => r.group === 'orange'), a.rows.filter(r => r.why === 'doseNear' || r.why === 'medInfo' || r.why === 'medActive' || r.why === 'formNotEU' || r.why === 'annexInfo' || r.why === 'liqInfo' || r.why === 'recallFake'));   // v2.48: + doses close to the limit; v2.50: + medicine fillers
    if (hot.length) {
      const shown = hot.slice(0, HOT_MAX);
      card.append(el('ul', { class: 'qlist', id: 'qList' },
        shown.map(r => {
          const rt = rowTitle(r), title = rt.title + (r.why === 'allergen' && r.traceOnly ? ' (' + t('qa.traceMark') + ')' : '');
          const why = [...new Set([chipOf(r), rt.why].filter(Boolean))].join(' · ');
          // v2.76 (review item 1, A): a long name gets the full width, "OK for me" goes under it
          return el('li', { class: r.group === 'orange' ? 'qacc-li' + (title.length > 20 ? ' mlong' : '') : null }, el('button', { type: 'button', class: 'qrow', onclick: e => openDetail(r.i, e.currentTarget) },
            rdot(r),
            el('span', { class: 'qtx' },
              el('strong', { text: title }),
              why ? el('small', { text: why }) : null),
            icon(ICON.chev, 'chev')),
            // v2.39: "Приемам" = OK for me in this product only (orange only; red = your list / your allergens / not allowed)
            r.group === 'orange' ? el('button', { type: 'button', class: 'qaccbtn', text: t('qa.accept'), 'aria-label': t('qa.acceptAria', { name: rt.title }),
              onclick: () => acceptRow(p, r, true) }) : null);
        }),
        hot.length > shown.length ? el('li', {}, el('button', { type: 'button', class: 'qrow more', onclick: () => openGroup(hot[shown.length].group),
          text: t('qa.more', { n: hot.length - shown.length }) })) : null));
    }
    // v2.47: your allergens in "may contain" - one row each, like the names above (orange dot with the person mark)
    if (a.traces && a.traces.mine.length) card.append(el('ul', { class: 'qlist', id: 'qMay' }, a.traces.mine.map(x => el('li', {},
      el('button', { type: 'button', class: 'qrow', onclick: () => { toggleDetails(true); const m = $('mayAll'); if (m) m.scrollIntoView({ block: 'center', behavior: smooth() }); } },
        rdot({ why: 'allergen', group: 'orange' }),
        el('span', { class: 'qtx' }, el('strong', { text: cap(x.name) }), el('small', { text: t('may.small') })),
        icon(ICON.chev, 'chev'))))));
    // v2.39: what you accepted in this product, with "Върни"
    const accRows = a.rows.filter(r => r.accepted);
    if (accRows.length) card.append(el('ul', { class: 'qlist qacc', id: 'qAcc' }, accRows.map(r => el('li', { class: 'qacc-li' },
      el('div', { class: 'qrow done' }, el('i', { class: 'dot acc mk', 'data-m': '✓', 'aria-hidden': 'true' }),   // v2.85: orange ring, the name as in the list above
        el('span', { class: 'qtx' }, el('strong', { text: r.kind === 'food' && r.additives && r.additives.length === 1 ? rowTitle(r).title : r.label }), el('small', { text: t('qa.acceptedLine') }))),
      el('button', { type: 'button', class: 'qaccbtn undo', text: t('qa.undoAccept'), 'aria-label': t('qa.undoAria', { name: r.label }), onclick: () => acceptRow(p, r, false) })))));
    // v2.77 (user 3 Dec: "these are eggs and I get the cheese instead?"): no "Instead" line any more (it was v2.8-v2.30)
    // v2.34: the type line only when the app is not sure about the type (the ⋯ menu can always change it)
    if (p.ingredientsText && v !== 'unknown' && kindUnsure(p)) card.append(typeChip(p));
    // v2.43: a label product without a barcode can get one, so the next scan finds it (v2.65: the "+ Barcode" step button)
    return card;
  }
  // ---------- v3.07: the result screen "G2" (UX walk 7-8 Dec, point 4 "result screen too busy"; user's mockup line
  // "A · fix look Stripes · ring 120px · zero shown on · why rows off"; mockup artifact SV36sDJqBbusD2xF3rYP3u, version 3) ----------
  // Top bar: ‹ + the product (thumb, name, "brand · kind"; a tap = sheet Name / Product photo / Barcode / Kind) + ⋯.
  // Hero: a ring with one part per name in label order (a name to fix = a striped part that sticks out) and "done/n checked";
  // beside it the answer word, the red + orange names as chips (tap = why + "OK for me"), "✎ N names to fix", the allergens.
  // Tiles: [✎ to fix] avoid · check · info · clear [· no data], always in this order; each opens the list at its group.
  // Under them: "May contain", the 2nd-photo link, the rare small lines; the bottom bar as before.
  let ringSeen = null;                                      // the code whose ring parts faded in (once per opening)
  const fixOf = (p, items) => (okedBy(p) ? [] : items.filter(it => doubtOf(p, it)));
  function ringOf(items, fx) {                              // o clear · i info · c check · r avoid · n no data / checked by you · f to fix
    const fs = new Set(fx);
    return items.map(it => {
      if (fs.has(it)) return 'f';
      if (unkState(it) || it.state === 'kept') return 'n';
      const g = it.r.group;
      return g === 'red' ? 'r' : g === 'orange' ? 'c' : g === 'info' ? 'i' : g === 'nodata' ? 'n' : 'o';
    });
  }
  // filled sectors, every part r 41-49, a gap of 2 degrees (1.2 above 30 names); a name to fix = r 37.5-52.5 with stripes
  function ringSvg(seg, anim) {
    const n = seg.length, X = 50, gap = (n > 30 ? 1.2 : 2) * Math.PI / 180;
    const P = (r, a) => (X + r * Math.cos(a)).toFixed(2) + ' ' + (X + r * Math.sin(a)).toFixed(2);
    const sector = (r0, r1, a0, a1) => {
      const big = a1 - a0 > Math.PI ? 1 : 0;
      return 'M' + P(r1, a0) + ' A' + r1 + ' ' + r1 + ' 0 ' + big + ' 1 ' + P(r1, a1) + ' L' + P(r0, a1) + ' A' + r0 + ' ' + r0 + ' 0 ' + big + ' 0 ' + P(r0, a0) + ' Z';
    };
    let s = '<svg class="g2r' + (anim ? ' mo' : '') + '" viewBox="-4 -4 108 108" aria-hidden="true"><defs><pattern id="g2hz" patternUnits="userSpaceOnUse" width="3.2" height="3.2" patternTransform="rotate(45)">'
      + '<rect class="hz0" width="3.2" height="3.2"/><rect class="hz1" width="1.5" height="3.2"/></pattern></defs>';
    seg.forEach((c, i) => {
      const a0 = (i / n) * 2 * Math.PI - Math.PI / 2 + gap / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2 - gap / 2;
      const d = c === 'f' ? sector(37.5, 52.5, a0 - gap * 0.15, a1 + gap * 0.15) : sector(41, 49, a0, a1);
      s += '<path class="seg s-' + c + '" d="' + d + '"/>';   // the fade-in delays are set after (CSP: no style attributes)
    });
    return s + '</svg>';
  }
  // the names to fix: the "Fix names" screen; a typed list has no such screen: the list opens at the first one (as "N not recognised ›" did)
  function fixOpen(p, a, rc) {
    if (rc) { openFix(p); return; }
    const x = readItems(p, a).find(unkState);
    if (!x) return;
    toggleDetails(true);
    jumpTo(x.r.i);
  }
  // ---------- v3.41 (user 17 Dec, mockup 3, line "Answer B · other allergens on · Home icon · pictures 1-9 OK"): the answer screen ----------
  // Top bar: ‹ + the product (thumb, name, type; a tap = the product sheet) + ⋯. Then the ring ("10 checked"; "8/10" with names to fix) and
  // the big word; ONE list with one row per reason (name | why; a tap opens that name, with "OK for me"); "Check N names"; the number tiles
  // without the zeros; "Scan another" and Home (icon) always at the same place at the bottom. Each fact once, no help text.
  // "Ingredients" and "What the app read" are own screens over the answer, each with its own history step ({ ing } / { rd }).
  function g2Bar(p) {
    const view = resView(p);
    const back = el('button', { class: 'iconbtn panel-back round', id: 'resBack', type: 'button', 'aria-label': t('d.back'),
      onclick: view === 'ing' ? () => toggleDetails(false) : view === 'read' ? () => closeRead(p) : resultBack }, icon(ICON.back));
    if (view) return el('div', { class: 'appbar g2bar' }, back, el('h2', { class: 'g2h', id: 'resTitle', text: t(view === 'ing' ? 'step.ingr' : 'read.title') }));
    const src = picOf(p), kind = t(kindKey(p.kind)), n = x => LCDB.norm(x || '');
    const brand = p.brand && !n(p.name).includes(n(p.brand)) ? p.brand : '';   // "Example Cola zero": the brand is in the name
    return el('div', { class: 'appbar g2bar' }, back,
      el('button', { class: 'g2prod', id: 'prodBtn', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': t('g2.this') + ': ' + (p.name || t('g2.noName')), onclick: () => openProd(p) },
        el('span', { class: 'g2th' + (src ? '' : ' none') }, src ? el('img', { src, alt: '', onerror: () => { if (src === p.image) { badPics.add(src); afterFront(p); } } }) : icon(ICON.cam)),
        el('span', { class: 't' },
          el('b', { id: 'prodName', class: p.name ? null : 'add', text: p.name || t('ans.addName') }),
          el('small', { id: 'prodSub', text: [brand, kind].filter(Boolean).join(' · ') }))),
      el('button', { class: 'iconbtn morebtn', type: 'button', id: 'moreBtn', 'aria-haspopup': 'dialog', 'aria-label': t('more.title'), title: t('more.title'),
        onclick: () => openMore(p) }, icon(ICON.dots)));
  }
  // one row of the list: dot | name (+ a 2nd small name) | why | ›. No fn = plain text with no arrow (nothing more to show)
  function ansRow(g, dot, name, sub, why, fn, id) {
    const kids = [dot, el('span', { class: 'n' }, name, sub ? el('i', { text: sub }) : null), el('span', { class: 'w', text: why || '' }), fn ? icon(ICON.chev, 'chev') : null];
    return fn ? el('button', { type: 'button', class: 'ansr g-' + g, id: id || null, onclick: fn }, ...kids) : el('div', { class: 'ansr plain g-' + g, id: id || null }, ...kids);
  }
  // the allergens that are not yours: a tap on ONE ingredient = its own screen; on more = a short list of only these (user 17 Dec: "the red
  // and yellow ones opened only that")
  function openAlgs(rows, from) {
    if (rows.length === 1) { openDetail(rows[0].i, from); return; }
    closeMore();
    msheet('algSheet', t('ans.algs'), el('h3', { class: 'msh', text: t('ans.algs') }), el('div', { class: 'ansrows' }, rows.map(r =>
      ansRow('info', rdot(null, 'info'), rowTitle(r).title, '', [...new Set((r.allergens || []).filter(x => !x.trace).map(x => cap(x.name)))].join(', '), () => closeMore().then(() => openDetail(r.i))))));
  }
  // ---------- v3.43 (user 18 Dec, mockup 6: "Answer C · in it on · 100 g on · most off · checked on | Strip C") ----------
  // Under the tiles: "In it" = what the names are, by kind (the 11 "info" of a shower gel = 6 fragrance allergens, 3 preservatives,
  // 2 colours; the fragrance; food: the additives), "Per 100 g" for food with numbers (Nutri-Score, NOVA, fat, saturates, sugars,
  // salt: low / medium / high by the UK front-of-pack limits), "Checked with" (EU lists, your allergens, your lists; a tap = My lists).
  const GRANK = { red: 4, orange: 3, info: 2, green: 1, nodata: 0 };
  function inItBox(p, a) {
    const rows = a.rows, out = [], cos = p.kind === 'cosmetic' || p.kind === 'household';
    const annex = r => JSON.stringify(((r.src && r.src.reasons) || []).map(x => x.source && x.source.label));
    const top = list => list.reduce((g, r) => (GRANK[r.accepted ? 'orange' : r.group] > GRANK[g] ? (r.accepted ? 'orange' : r.group) : g), 'nodata');
    const names = (list, n) => { const xs = [...new Set(list.map(r => r.label))]; return xs.slice(0, n).join(', ') + (xs.length > n ? ' +' + (xs.length - n) : ''); };
    const add = (key, list, n) => { if (list.length) out.push([top(list), tn(key, list.length), names(list, n || 3), list]); };
    if (cos) {
      const fa = rows.filter(r => r.fragrance && r.allergen), used = new Set(fa);
      const of = test => { const l = rows.filter(r => !used.has(r) && test(r)); l.forEach(r => used.add(r)); return l; };
      const pr = of(r => /Annex V\b/.test(annex(r))), co = of(r => /Annex IV\b/.test(annex(r)) || /^CI \d{5}\b/i.test(r.label)), uv = of(r => /Annex VI\b/.test(annex(r)));
      const rest = rows.filter(r => !used.has(r) && (r.group === 'info'));
      add('ans.fa', fa); add('ans.pres', pr); add('ans.col', co); add('ans.uv', uv); add('ans.oth', rest);
      const fr = rows.filter(r => r.fragrance && !r.allergen);
      if (fr.length) out.push([top(fr), t('ans.frag'), names(fr, 3), fr]);
    } else {
      const ad = rows.filter(r => r.additives && r.additives.length);
      const codes = [...new Set(ad.flatMap(r => r.additives.map(x => String(x.code || x.e || '').replace(/^E(\d+)([A-Z])$/, (m, d, l) => 'E' + d + l.toLowerCase()))).filter(Boolean))];
      if (ad.length) out.push([top(ad), tn('ans.add', codes.length || ad.length), codes.slice(0, 6).join(', ') + (codes.length > 6 ? ' +' + (codes.length - 6) : ''), ad]);
    }
    if (!out.length) return null;
    return el('div', { class: 'g2more', id: 'qInIt' }, el('h3', { class: 'g2h', text: t('ans.inIt') }),
      el('div', { class: 'ansrows' }, out.map(([g, n, s, list]) => ansRow(g, rdot(null, g), n, s, '', e => (list.length === 1 ? openDetail(list[0].i, e.currentTarget) : openGroup(g))))));
  }
  function per100Box(p) {
    if (p.kind === 'cosmetic' || p.kind === 'household') return null;
    const n = p.nut || {}, has = v => v !== null && v !== undefined && v !== '' && isFinite(+v), ml = !!n.ml;
    // UK front-of-pack limits per 100 g (drinks per 100 ml): low ≤ the first number, high > the second
    const L = [['ans.fat', n.fat, ml ? [1.5, 8.75] : [3, 17.5]], ['ans.sat', n.sat, ml ? [0.75, 2.5] : [1.5, 5]], ['ans.sug', n.sugar, ml ? [2.5, 11.25] : [5, 22.5]], ['ans.salt', n.salt, ml ? [0.3, 0.75] : [0.3, 1.5]]].filter(x => has(x[1]));
    const ns = /^[a-e]$/i.test(p.nutriscore || '') ? p.nutriscore.toLowerCase() : '', nova = [1, 2, 3, 4].includes(+p.nova) ? +p.nova : 0;
    if (!L.length && !ns && !nova) return null;
    const f = x => String(+(+x).toFixed(x >= 10 ? 0 : x >= 1 ? 1 : 2)).replace('.', LANG === 'en' ? '.' : ',');
    return el('div', { class: 'g2more', id: 'qPer100' }, el('h3', { class: 'g2h', text: t(ml ? 'ans.per100ml' : 'ans.per100') }),
      el('div', { class: 'g2card' },
        ns || nova ? el('div', { class: 'g2badges' },
          ns ? el('span', { class: 'nscore', role: 'img', 'aria-label': t('chip.nutri', { g: ns.toUpperCase() }) }, ...'abcde'.split('').map(c => el('i', { class: c === ns ? 'on' : null, text: c.toUpperCase() }))) : null,
          nova ? el('span', { class: 'nova', text: 'NOVA ' + nova + ' · ' + t('nova.' + nova) }) : null) : null,
        L.length ? el('div', { class: 'nlev n' + L.length }, L.map(([k, v, [lo, hi]]) => {
          const lv = +v <= lo ? 0 : +v > hi ? 2 : 1;
          return el('div', { class: 'nl l' + lv }, el('small', { text: t(k) }), el('b', { text: f(v) + '\u00a0g' }), el('span', { class: 'lv', text: t('ans.lv' + lv) }));
        })) : null));
  }
  function checkedBox(p) {
    const cos = p.kind === 'cosmetic' || p.kind === 'household', parts = [t('ans.chkEU')];
    if (cos) { const n = state.allergens.cos.length; if (n) parts.push(t('ans.chkFa', { n })); }
    else {
      const nm = new Map(LCDB.foodAllergens(LANG).map(x => [x.id, x.name]));
      const mine = state.allergens.food.map(id => cap(nm.get(id) || id));
      parts.push(mine.length ? t('ans.chkAlg', { x: mine.join(', ') }) : t('ans.chkNoAlg'));
    }
    const words = state.avoid.filter(i => (cos ? kOf(i) !== 'food' : kOf(i) !== 'cos')).length;
    if (words) parts.push(t('ans.chkLists', { n: words }));
    return el('button', { type: 'button', class: 'g2card g2chk', id: 'qChecked', onclick: () => { const b = document.querySelector('.tabbar button[data-go=list]'); if (b) b.click(); } },
      el('div', {}, el('span', { class: 'g2h', text: t('ans.chk') }), el('ul', {}, parts.map(x => el('li', { text: x })))), icon(ICON.chev, 'chev'));
  }

  // v3.43 (mockup 6 "Strip C"): the colour strip had no words (user 18 Dec: "this random string of colors without context gives no info");
  // a switch "Groups | Label order" takes its place. Label order = every name in the order of the label, with its colour; a tap = its screen.
  function orderSwitch(a) {
    if (a.verdict === 'unknown' || !a.rows.length || a.noList) return null;
    const b = (on, k) => el('button', { type: 'button', class: 'seg', 'aria-pressed': String(!!state.ingOrder === on), text: t(k), onclick: () => setOrder(on) });
    return el('div', { class: 'ordsegs', id: 'ordSegs', role: 'group', 'aria-label': t('ord.aria') }, b(false, 'ord.groups'), b(true, 'ord.label'));
  }
  function setOrder(on) {
    state.ingOrder = !!on;
    document.querySelectorAll('#ordSegs .seg').forEach((x, i) => x.setAttribute('aria-pressed', String(!!i === state.ingOrder)));
    const d = $('details'); if (d) d.classList.toggle('lo', state.ingOrder && !!$('lorder'));
  }
  function orderList(p, a, fx) {
    if (a.verdict === 'unknown' || !a.rows.length || a.noList) return null;
    // the names the app did not recognise are striped, as in the count bar on the answer card (v2.81)
    const unk = new Set(p && !okedBy(p) ? readItems(p, a).filter(x => unkState(x) && x.r.group !== 'red' && x.r.group !== 'orange').map(x => x.r) : []);
    return el('ol', { class: 'lorder', id: 'lorder', 'aria-label': t('ord.label') }, a.rows.map(r => {
      const g = r.accepted ? 'orange' : r.group, title = (r.pos ? '#' + r.pos + ' ' : '') + r.label + (r.part ? ' · ' + t('d.part', { name: r.part }) : '');
      return el('li', { 'data-i': r.i }, el('button', { type: 'button', class: 'g-' + g + (unk.has(r) ? ' unk' : '') + (fx.has(r) ? ' fx' : ''), title, 'aria-label': title + ', ' + t('g.' + r.group),
        onclick: e => openDetail(r.i, e.currentTarget) },
        el('span', { class: 'pos', text: r.pos ? '#' + r.pos : '–' }), el('i', { class: 'dot g-' + g, 'aria-hidden': 'true' }),
        el('span', { class: 'nm' }, r.label, r.part ? el('small', { text: t('d.part', { name: r.part }) }) : null)));
    }));
  }
  // ---------- v3.44 (user 18 Dec: "a safeguard ... the user in a hurry makes a picture of the description of the product not the
  // ingredients? ... but also not to close out users who photograph new items"; mockup 7, line "Wrong side B") ----------
  // Only when the app found NO list heading ("Ingredients:", "Zutaten:", "Съставки:" …) on a label photo: does the text look like a list?
  // By the shape of the text, not by known names alone, so new names in a list shape stay a list. Measured 18 Dec
  // (_proposals/wrong-side-2026-12): 941 printed gold lists without a heading = 1 card; made-up wrong-side texts = 59 of 66.
  // The answer then says "Not the list?" with the photo and 2 buttons; "Use this photo" shows the normal answer (kept per product).
  const SIDE_FW = new Set(('the your you is are this our it its use can will be not more than into every each day after before until ' +
    'die der das ist sind sie ihre ihr unsere wird werden kann nicht sich auch dies diese dieser jeden täglich nach vor bis bitte ' +
    'е са се това този тази нашите нашият вашата вашия ви си които който която може ще не след преди до всеки ' +
    'este sunt se nu acest această noastre voastră vă poate după înainte ' +
    'est sont votre vos notre nos peut pas ce cette è sono il lo gli questo questa può non ' +
    'je jsou tento tato může není jest są się ten może nie').split(' '));
  const SIDE_USE = /(?<![\p{L}])(apply|applying|massage|rinse|lather|absorb\w*|store|keep|use|directions|preparation|warning|recycle|produced|manufactured|packed|best before|enjoy|discover|auftragen|einmassieren|abspülen|einziehen|lagern|aufbewahren|anwendung|zubereitung|achtung|hergestellt|genießen|entdecke\w*|mindestens haltbar|entsorgen|нанесете|нанасяйте|масажирайте|изплакнете|съхранява|употреба|приготвяне|внимание|произведено|опаковано|годен до|открийте|насладете|aplică|masează|clătește|păstra\w*|utilizare|atenție|fabricat|ambalat)(?![\p{L}])/giu;
  const SIDE_NUT = new RegExp('(?<![\\p{L}])(?:kcal|kj|energ\\w*|brennwert|fett|fat|saturates|gesättigte\\w*|carbohydrates?|kohlenhydrate|sugars|zucker|protein|eiweiß|salt|salz|fibre|ballaststoffe|мазнини|въглехидрати|захари|белтъчини|наситени|сол|grăsimi|glucide|zaharuri|proteine|sare)(?![\\p{L}])[^\\d\\n,;]{0,25}<?\\s?\\d', 'giu');
  const SIDE_UNIT = /\d\s?(?:g|mg|µg|mcg|kcal|kj|ml|г|мг|мл|кг|kg)(?![\p{L}])/giu;
  const SIDE_PACK = /(?<![\d.,])\d{2,4}\s?(?:g|kg|ml|l|г|кг|мл|л)(?![\p{L}])/iu;
  const SIDE_MAY = /[^.]*(spuren|may contain|kann\b[^.]*enthalten|може да съдържа|следи от|poate conține|traces?|allerg)[^.]*\.?/giu;
  function sideFeats(text) {
    const t0 = String(text || ''), t1 = t0.replace(/(\d)\s?[,.]\s?(\d)/g, '$1d$2');   // decimal commas are no separators
    const flat = t1.replace(/\s+/g, ' ').trim(), core = flat.replace(SIDE_MAY, ' ');   // a "may contain" sentence ends many lists
    const ws = core.match(/\p{L}[\p{L}'’\-]*/gu) || [], W = ws.filter(w => w.length >= 2).length;
    const pieces = core.split(/[,;]|\s[•·]\s/).map(s => s.trim()).filter(s => /\p{L}{2}/u.test(s));
    const pw = pieces.map(s => (s.match(/\p{L}[\p{L}'’\-]*/gu) || []).length), short = pw.filter(n => n >= 1 && n <= 5).length;
    let run = 0, best = 0;
    pw.forEach((n, i) => { const ok = n >= 1 && n <= 4 && !(pieces[i].match(/\p{L}+/gu) || []).some(w => SIDE_FW.has(w.toLowerCase())); run = ok ? run + 1 : 0; best = Math.max(best, run); });
    return { W, P: pieces.length, short, run: best, use: (core.match(SIDE_USE) || []).length,
      codes: (flat.match(/(?<![\p{L}\d])(E ?\d{3}[a-z]?|CI ?\d{5})(?![\p{L}\d])/giu) || []).length,
      fw: W ? ws.filter(w => SIDE_FW.has(w.toLowerCase())).length / W : 0, nut: (flat.match(SIDE_NUT) || []).length, units: (flat.match(SIDE_UNIT) || []).length,
      sent: (core.match(/[.!?]\s+\p{Lu}/gu) || []).length, water: /mg\s?\/\s?l\b/i.test(flat), pack: SIDE_PACK.test(t0) };
  }
  // '' = a list (or not sure) · 'text' = sentences (description, how to use) · 'table' = nutrition / mineral table · 'front' = a name + a pack size
  function wrongSide(f, kn, n) {
    const ks = n ? kn / n : 0;
    if (f.codes >= 2 || (kn >= 2 && ks >= 0.5) || (kn >= 4 && ks >= 0.35)) return '';
    if (f.water || f.nut >= 3 || f.units >= 4) return 'table';
    if (f.P >= 3 && f.short / f.P >= 0.6 && f.fw < 0.12) return '';
    if (f.short >= 6 && f.fw < 0.15) return '';
    if (f.run >= 4) return '';
    if ((f.fw >= 0.1 && f.W >= 8) || (f.sent >= 2 && f.W >= 12) || (f.use >= 1 && f.W >= 8)) return 'text';
    if (f.pack && f.W <= 8 && kn <= 1 && f.P <= 2) return 'front';
    return '';
  }
  function sideOf(p, a) {
    if (p.source !== 'label' || !p.read || !p.read.photo || p.read.list || p.read.typed || p.claude || p.readOk || p.sideOk || okedBy(p)) return '';
    if ((p.readFixed && p.readFixed.length) || a.counts.red || !p.ingredientsText) return '';
    const items = readItems(p, a);
    return wrongSide(sideFeats(p.ingredientsText), items.filter(x => !unkState(x)).length, items.length);
  }
  function sideCard(p, ring, side) {
    const word = t('side.word');
    const hero = el('div', { class: 'g2hero' }, ring, el('div', { class: 'g2tx' },
      el('div', { class: 'qw' }, el('b', { text: word })), el('p', { class: 'g2sum', id: 'qSum', text: t('side.' + side) })));
    // the photo as the camera took it, the part the app read in a dashed box
    const ph = el('div', { class: 'sideph', id: 'sidePh', hidden: true });
    getPhotoRec(p.code).then(rec => {
      if (!rec || !rec.list || !rec.list[0] || !ph.isConnected) return;
      ph.append(el('img', { alt: t('ph.alt'), src: rec.list[0] }));
      const ws = rec.boxes && rec.boxes[0];
      if (ws && ws.length) {
        const x0 = Math.min(...ws.map(w => w[1])), y0 = Math.min(...ws.map(w => w[2])), x1 = Math.max(...ws.map(w => w[1] + w[3])), y1 = Math.max(...ws.map(w => w[2] + w[4]));
        const b = el('i', { class: 'sidebox', 'aria-hidden': 'true' }), pc = v => (Math.round(Math.max(0, Math.min(1, v)) * 10000) / 100) + '%';
        b.style.left = pc(x0 - 0.02); b.style.top = pc(y0 - 0.02); b.style.width = pc(x1 - x0 + 0.04); b.style.height = pc(y1 - y0 + 0.04);
        ph.append(b);
      }
      ph.hidden = false;
    }).catch(() => { /* no photo store */ });
    const again = el('button', { type: 'button', class: 'btn btn-primary', id: 'sideAgain', onclick: () => { openLabel(p); if (cgAuto()) openCam(); } },
      icon(ICON.cam), el('span', { text: t('side.again') }));
    const use = el('button', { type: 'button', class: 'btn btn-ghost', id: 'sideUse', text: t('side.use'),
      onclick: () => { p.sideOk = true; saveProduct(p); const a2 = renderResult(p); addHistory(p, a2.verdict); } });
    return el('section', { class: 'qa g2 v-partial side', id: 'answer', 'aria-label': word }, hero,
      el('div', { class: 'sidecard', id: 'qSide' }, ph, el('p', { class: 'sidesub', text: t('side.sub') }), el('p', { class: 'sidelook', text: t('side.look') }),
        el('div', { class: 'sidebtns' }, again, use)));
  }
  function g2Card(p, a, rc, ask2, askK, side) {
    const v = shownV(a), word = t('v.' + v), items = readItems(p, a), fx = fixOf(p, items), seg = ringOf(items, fx);
    const nOf = c => seg.filter(x => x === c).length, fixN = fx.length, go = () => fixOpen(p, a, rc);
    let ring = null;
    if (seg.length) {
      const anim = ringSeen !== p.code && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      ringSeen = p.code;
      const w = el('div', { class: 'g2ring', id: 'qCount', role: 'img', 'aria-label': t('cnt.of', { n: seg.length - fixN, of: seg.length }) });
      w.innerHTML = ringSvg(seg, anim);
      if (anim) w.querySelectorAll('.seg').forEach((x, i) => { x.style.animationDelay = (i * (seg.length > 30 ? 0.015 : 0.03)).toFixed(3) + 's'; });
      w.append(el('div', { class: 'g2c' + (fixN && seg.length > 9 ? ' long' : '') }, el('b', { text: fixN ? (seg.length - fixN) + '/' + seg.length : String(seg.length) }), el('small', { text: t('g2.checked') })));
      ring = w;
    }
    if (side) return sideCard(p, ring, side);                         // v3.44: "Not the list?"
    // red, then orange, then the blue points that had their own row before (doses close to the limit, medicine fillers, …)
    const hot = a.rows.filter(r => r.group === 'red').concat(a.rows.filter(r => r.group === 'orange'),
      a.rows.filter(r => r.group === 'info' && !r.accepted && ['doseNear', 'medInfo', 'medActive', 'formNotEU', 'annexInfo', 'liqInfo', 'recallFake'].includes(r.why)));
    const mineA = x => state.allergens.food.includes(x.id), same = (x, y) => LCDB.norm(String(x || '')) === LCDB.norm(String(y || ''));
    const rows = hot.slice(0, HOT_MAX).map(r => {
      const rt = rowTitle(r), alg = r.why === 'allergen', al = alg ? [...new Set((r.allergens || []).filter(mineA).map(x => cap(x.name)))].join(', ') : '';
      return ansRow(r.group, rdot(r), rt.title, al && !same(al, rt.title) ? al : '', alg ? t(r.traceOnly ? 'ans.may' : 'chip.yourAlg') : chipOf(r, rt.title), e => openDetail(r.i, e.currentTarget));
    });
    if (hot.length > HOT_MAX) rows.push(el('button', { type: 'button', class: 'ansr more', id: 'qMore', text: '+' + (hot.length - HOT_MAX), onclick: () => openGroup(hot[HOT_MAX].group) }));
    const tr = a.traces && a.traces.all.length ? a.traces.all : [], trMine = tr.filter(mineA), trO = tr.filter(x => !mineA(x));
    if (trMine.length) rows.push(ansRow('orange', rdot({ why: 'allergen', group: 'orange' }), trMine.map(x => cap(x.name)).join(', '), '', t('ans.may'), null, 'qMayMine'));
    if (p.kind !== 'cosmetic' && p.kind !== 'household') {
      const names = new Map(LCDB.foodAllergens(LANG).map(x => [x.id, x.name])), red = new Set(), ids = [];
      a.rows.forEach(r => { if (r.group === 'red') (r.allergens || []).forEach(x => red.add(x.id)); });
      const free = r => (r.allergens || []).filter(x => !x.trace && !red.has(x.id));
      a.rows.forEach(r => free(r).forEach(x => { if (!ids.includes(x.id)) ids.push(x.id); }));
      const of = a.rows.filter(r => free(r).length);
      if (ids.length) rows.push(ansRow('info', rdot(null, 'info'), ids.map(id => cap(names.get(id) || id)).join(', '), '', t(ids.length > 1 ? 'ans.algs' : 'ans.alg'), e => openAlgs(of, e.currentTarget), 'qAlg'));
    }
    if (trO.length) rows.push(ansRow('none', el('i', { class: 'dot none', 'aria-hidden': 'true' }), trO.map(x => cap(x.name)).join(', '), '', t('ans.may'), null, 'qMay'));
    const card = fxiCard(p, items, go);                                    // v3.32: "Check N names"
    const accRows = a.rows.filter(r => r.accepted);
    // the line under the word: only when no row and no card says it
    const line = hot.length || trMine.length || accRows.length ? null : v === 'ok' ? t('ans.none') : v === 'partial' && card && a.unrec ? null : a.summary;
    const hero = el('div', { class: 'g2hero' }, ring, el('div', { class: 'g2tx' },
      el('div', { class: 'qw' }, el('b', { class: word.length > 12 ? 'long' : null, text: word })), line ? el('p', { class: 'g2sum', id: 'qSum', text: line }) : null));
    // the tiles: avoid · look closer · info · clear (· no data), always in this order, without the zeros; each opens its own group
    const tile = (g, n) => (n ? el('button', { type: 'button', class: 'g2t g-' + g, id: 'tile-' + g, 'data-g': g, onclick: () => openGroup(g === 'nodata' && !a.counts.nodata ? 'green' : g) },
      el('span', { class: 'num', text: String(n) }), el('small', { text: t('g2.t.' + g) })) : null);
    const tiles = [
      fixN && !card ? el('button', { type: 'button', class: 'g2t fix', id: 'fixTile', 'aria-label': tn('g2.fixN', fixN), onclick: go },
        icon(ICON.pen), el('span', { class: 'num', text: String(fixN) }), el('small', { text: t('g2.t.fix') })) : null,
      tile('red', a.counts.red), tile('orange', a.counts.orange), tile('info', a.counts.info),
      tile('green', seg.length ? nOf('o') : a.counts.green), tile('nodata', seg.length ? nOf('n') : 0)].filter(Boolean);
    const tileRow = tiles.length ? el('div', { class: 'g2tiles n' + tiles.length, id: 'qTiles', role: 'group', 'aria-label': t('strip.aria') }, ...tiles) : null;
    if (tileRow) tileRow.style.gridTemplateColumns = 'repeat(' + tiles.length + ', minmax(0, 1fr))';   // CSP: set through the style object
    // the 2nd photo: the v3.04 rule (orange or cut names) = a button; a photo with no list or a weak read keeps its reason as a small line
    const photo = !!(p.read && p.read.photo), grey2 = (a.verdict === 'partial') && photo && !a.unrec && !ask2;
    const why2 = askK || !photo || a.verdict !== 'partial' ? null : a.noList ? t('qa.recheckLine') : a.weak ? t('cap.' + a.weak) : grey2 ? t('cap.' + (a.unknown ? 'Glare' : 'Few')) : null;
    const two = marksOn(p) || (p.read && p.read.photos) >= 2;   // v3.32: a list joined from 2+ photos has its 2nd photo
    const second = askK ? ask2Card(p, askK) : ask2 || (why2 && !two) ? el('button', { class: 'btn btn-ghost g2second', id: 'secondBtn', type: 'button', onclick: () => secondPhoto(p) }, icon(ICON.cam), el('span', { text: t('rdb.second') })) : null;
    // what you accepted in this product, with "Undo"
    const acc = accRows.length ? el('ul', { class: 'qlist qacc', id: 'qAcc' }, accRows.map(r => el('li', { class: 'qacc-li' },
      el('div', { class: 'qrow done' }, el('i', { class: 'dot acc mk', 'data-m': '✓', 'aria-hidden': 'true' }),
        el('span', { class: 'qtx' }, el('strong', { text: r.kind === 'food' && r.additives && r.additives.length === 1 ? rowTitle(r).title : r.label }), el('small', { text: t('qa.acceptedLine') }))),
      el('button', { type: 'button', class: 'qaccbtn undo', text: t('qa.undoAccept'), 'aria-label': t('qa.undoAria', { name: r.label }), onclick: () => acceptRow(p, r, false) })))) : null;
    return el('section', { class: 'qa g2 v-' + v, id: 'answer', 'aria-label': word }, ...[
      hero, rows.length ? el('div', { class: 'ansrows', id: 'qList' }, rows) : null, card, second, tileRow,
      inItBox(p, a), per100Box(p), a.rows.length ? checkedBox(p) : null,   // v3.43 (mockup 6, Answer C)
      why2 ? el('p', { class: 'g2small', id: 'capHint', text: why2 }) : null,
      shortDbList(p, a) ? el('div', { class: 'qshort', id: 'qShort' }, icon(ICON.info), el('p', { text: t('short.note') })) : null,
      chgLine(p),
      p.capture && !(p.claude && p.claude.at > p.capture.at) ? el('p', { class: 'qtip capwait', id: 'capWait', text: t('qc.waiting', { n: p.capture.n || 1 }) }) : null,
      countryBox(p),
      acc,
      p.ingredientsText && kindUnsure(p) ? typeChip(p) : null
    ].filter(Boolean));
  }
  // v3.31: "Words cut off at the edges" / "Hard to read" + "2nd photo" (= the 2nd photo of the reading screen: the camera opens and
  // keeps photo 1; the app joins both)
  function ask2Card(p, k) {
    return el('div', { class: 'g2ask', id: 'ask2Card', role: 'group', 'aria-labelledby': 'ask2T', 'data-k': k },
      el('div', { class: 'g2askx' }, el('strong', { id: 'ask2T', text: t('ask2.' + k + 'T') }), el('span', { id: 'ask2B', text: t('ask2.' + k + 'B') })),
      el('button', { class: 'btn btn-primary g2askb', id: 'ask2Btn', type: 'button', onclick: () => secondPhoto(p) }, icon(ICON.plus), el('span', { text: t('rdb.second') })));
  }
  // the sheet of the product: Name / Product photo / Barcode / Kind
  function sheetOpen(sheet) {
    sheet.addEventListener('click', e => { if (e.target === sheet) closeMore(); });
    try { history.pushState(Object.assign({}, history.state || {}, { menu: 1 }), ''); } catch (e) { /* ignore */ }
    document.body.append(sheet);
    document.documentElement.classList.add('noscroll');
    const first = sheet.querySelector('.mitem, .ansr');
    if (first) first.focus();
  }
  const kindSegs = (p, k) => el('div', { class: 'mkind', role: 'group', 'aria-label': t('label.kind') },
    el('div', { class: 'segs typesegs' }, ['food', 'cosmetic', 'household'].map(v => el('button', { type: 'button', class: 'seg', 'aria-pressed': String(v === k),
      text: t(kindKey(v)), onclick: () => closeMore().then(() => { if (v !== k) setKind(p, v); }) }))));
  // v3.41: a bottom sheet: a handle, ✕, its content. A tap outside or Back closes it too
  function msheet(cls, label, ...kids) {
    sheetOpen(el('div', { class: 'msheet ' + cls, id: 'moreMenu', role: 'dialog', 'aria-modal': 'true', 'aria-label': label },
      el('div', { class: 'mbox' }, el('div', { class: 'mgrab', 'aria-hidden': 'true' }), ...kids.filter(Boolean),
        el('button', { class: 'iconbtn mx', type: 'button', id: 'moreClose', 'aria-label': t('more.close'), onclick: () => closeMore() }, icon(ICON.close)))));
  }
  // the sheet of the product (a tap on its name): Name · Photo · Barcode · type · where the list comes from · what the open database has
  function openProd(p) {
    closeMore();
    const row = (id, b, s, fn, small) => {
      const x = el('span', { class: 't k' }, el('small', { text: b }), el('b', { text: s }), small ? el('i', { text: small }) : null);
      return fn ? el('button', { class: 'mitem g2row', type: 'button', id, onclick: () => closeMore().then(fn) }, x, icon(ICON.chev, 'chev')) : el('div', { class: 'mitem g2row static', id }, x);
    };
    const code = isBarcode(p.code) ? p.code : '', cur = state.current && state.current.p === p ? state.current.a : null;
    msheet('prodSheet', t('g2.this'),
      row('pName', t('g2.name'), p.name || t('ans.addName'), () => editName(p), p.name && p.nameFrom === 'photo' ? t('name.fromPhoto') : ''),
      row('pPhoto', t('ans.pic'), picOf(p) ? '✓' : '+', () => (picOf(p) ? openPhoto(p) : askFront(p))),
      code ? row('pCode', t('g2.code'), code) : needsLink(p) ? row('pCode', t('g2.code'), '+', () => startLink(p)) : null,
      kindSegs(p, p.kind || 'food'),
      cur && cur.verdict !== 'unknown' && cur.rows.length ? sourceMark(p, true) : null,
      offShort(p));
  }
  // "✓ List ✕ Nutrition ✕ Photo": what Open Food Facts / Open Beauty Facts has (the long rows stay on "No list yet")
  function offShort(p) {
    if (!p || !isBarcode(p.code)) return null;
    const info = p.offInfo || (state.products[p.code] || {}).offInfo;
    if (!info) return null;
    if (info.none) return el('p', { class: 'offs', id: 'offShort', text: t('odb.none') });
    const x = (on, k) => el('span', { class: on ? 'yes' : 'no' }, el('i', { 'aria-hidden': 'true', text: on ? '✓ ' : '✕ ' }), t(k), el('span', { class: 'sr-only', text: ': ' + t(on ? 'odb.yes' : 'odb.no') }));
    return el('p', { class: 'offs', id: 'offShort', 'aria-label': null }, x(info.list, 'ans.list'), info.db !== 'obf' ? x(info.nut, 'odb.rNut') : null, x(info.pic, 'ans.pic'));
  }
  const needsLink = p => p.source === 'label' && !isBarcode(p.code) && p.code !== 'type-preview' && !!p.ingredientsText;
  // v2.65 (user 30 Nov: "the main screen still looks cluttered, I don't know where to start"; chose "Result tidy: C"):
  // one row of next steps under the answer instead of three boxes: "Fix N names" (opens "What the app read"),
  // "+ Barcode" (was the "No barcode. Add it …" box), "Ingredients" (was "Show all N ingredients"). Nothing is removed.
  const readShown = new Set();                                     // codes whose "What the app read" card you opened
  function nextSteps(p, a, rc, known) {
    const items = rc ? readItems(p, a) : [];
    const miss = okedBy(p) ? 0 : items.filter(it => doubtOf(p, it)).length, open = readShown.has(p.code);   // v3.03: + photos disagree / 1 photo   // v2.68: after "All correct" nothing to fix (v2.84: or Claude's check)
    // v2.77 (user 3 Dec: "format it so it fits the screen and looks better"; chose B): full-width rows with an icon and an arrow
    const row = (ic, text, more) => [icon(ic), el('span', { class: 'grow', text }), icon(ICON.chev, 'chev' + (more ? ' more' : ''))];
    const steps = [
      // v3.06: "Fix N names" opens its own screen (one name at a time); "Check the names" opens "What the app read" as before
      rc ? el('button', { class: 'btn btn-ghost' + (miss ? ' hot' : ''), type: 'button', id: 'fixBtn', 'aria-expanded': miss ? null : String(open), 'aria-controls': miss ? null : 'readCard',
        onclick: () => { if (miss) { openFix(p); return; } if (open) readShown.delete(p.code); else readShown.add(p.code); renderResult(p); if (!open) { const c = $('readCard'); if (c) c.scrollIntoView({ behavior: smooth(), block: 'nearest' }); } } },
        ...row(ICON.pen, miss ? tn('step.fix', miss) : t('step.check'), !miss)) : null,   // v3.06: an arrow to the screen (not the fold arrow)
      needsLink(p) ? el('button', { class: 'btn btn-ghost', type: 'button', id: 'linkBtn', onclick: () => startLink(p) }, ...row(ICON.plus, t('step.barcode'))) : null,
      known ? el('button', { class: 'btn btn-ghost', type: 'button', id: 'detBtn', 'aria-expanded': String(state.detailsOpen), 'aria-controls': 'details',
        onclick: () => toggleDetails(undefined, true) }, ...row(ICON.doc, t('step.ingr'), true)) : null
    ].filter(Boolean);
    return steps.length ? el('div', { class: 'qsteps', id: 'qSteps' }, ...steps) : null;
  }
  const HOT_MAX = 6;

  // v2.34: open "Ingredients" at one colour group (a tile, "+N"). v3.41: only that group is open
  function openGroup(g) {
    state.filter = null;
    state.open = { [g]: true, nut: !!(state.open && state.open.nut) };
    toggleDetails(true);
  }

  // v2.34: is the type of a label product a guess the app is not sure about?
  function kindUnsure(p) {
    if (p.source !== 'label' || !p.ingredientsText || p.kindSet) return false;
    let g = null;
    try { g = guessKind(p.ingredientsText); } catch (e) { return true; }
    if (!g) return true;
    if (g.kind !== (p.kind || 'food')) return true;
    if (g.skin || g.kind === 'household') return false;
    const share = g.of ? g.n / g.of : 0;
    return g.kind === 'cosmetic' ? share < 0.75 : share > 0.3;
  }

  // v2.15: "Food ▾ tap if wrong" on every card – change the type and the product is checked again.
  function typeChip(p) {
    const k = p.kind || 'food', wrap = el('div', { class: 'typerow', id: 'typeRow' });
    const chip = el('button', { class: 'typechip', type: 'button', id: 'typeChip', 'aria-expanded': 'false' },
      el('b', { text: t(kindKey(k)) + ' ▾' }), el('small', { text: t('qa.typeHint') }));
    chip.onclick = () => {
      chip.setAttribute('aria-expanded', 'true');
      wrap.replaceChildren(el('div', { class: 'segs typesegs', role: 'group', 'aria-label': t('label.kind') },
        ['food', 'cosmetic', 'household'].map(v => el('button', { type: 'button', class: 'seg', 'aria-pressed': String(v === k),
          text: t(kindKey(v)), onclick: () => v === k ? renderResult(p) : setKind(p, v) }))));
    };
    wrap.append(chip);
    return wrap;
  }
  function setKind(p, k) {
    p.kind = k;
    p.kindSet = true;   // v2.34: chosen by the person, so the type line is not shown again
    if (k !== 'cosmetic') delete p.use;
    if (state.products[p.code]) saveProduct(p);
    verdictCache.delete(p.code);
    const a = renderResult(p);
    state.history.forEach(h => { if (h.code === p.code) h.verdict = a.verdict; });
    store.set('history', state.history);
    renderHistory();
    renderFavs();
  }

  // v2.34: the one line under the word. Red / orange: how many (the names are in the list under it); green: how many were checked; grey: what is missing.
  // v2.77 (user 3 Dec: "it says banned OR on your list - say which one"): red rows counted by where the rule comes from
  function redText(rows) {
    const red = rows.filter(r => r.group === 'red'), n = f => red.filter(f).length;
    const mine = n(r => r.why === 'mine'), alg = n(r => r.why === 'allergen'), set = n(r => r.why === 'vegan' || r.why === 'fragrance');
    const eu = red.length - mine - alg - set;
    return [mine && tn('red.mine', mine), alg && tn('red.alg', alg), set && tn('red.set', set), eu && tn('red.eu', eu)].filter(Boolean).join(' · ');
  }
  function frontLine(a) {
    let text = null;
    if (a.verdict === 'avoid') text = redText(a.rows) || tn('qa.redN', a.counts.red);
    else if (a.verdict === 'check') text = a.counts.orange ? tn('qa.orangeN', a.counts.orange) : a.traces && a.traces.mine.length ? tn('may.front', a.traces.mine.length) : null;   // v2.47
    else if (a.verdict === 'ok') text = a.total ? tn('qa.checkedN', a.total) : null;
    else if (a.verdict === 'partial') text = a.noList ? t('qa.recheckLine') : a.unknown ? t('qa.known', { n: a.known, of: a.known + a.unknown }) : a.weak ? t('sum.weak' + a.weak, { total: a.total }) : t('qa.recheckLine');
    else if (a.verdict === 'unknown') text = a.summary;
    return text ? el('p', { class: 'qy one', id: 'oneLine', text }) : null;
  }

  // v2.14: the top of "Подробности": why, what was checked, how many names are known, what the colours mean.
  function detailsTop(p, a) {
    // v2.48: every dose the app found, against the EU upper limit (adults)
    const doseAll = a.doses && a.doses.length ? el('p', { class: 'qk1', id: 'doseAll', text: t('dose.all', { list: a.doses.map(d => d.name + ' ' + numL(d.amount) + ' ' + d.unit + ' (' + d.pct + ' %)').join(', ') }) }) : null;
    // v2.50: a medicine: every filler with a known effect and its EU warning (EMA list)
    const medAll = a.meds ? el('div', { class: 'qk1 medall', id: 'medAll' },
      el('strong', { text: t(a.meds.some(m => m.warn) ? 'med.head' : 'med.none') }),
      a.meds.some(m => m.warn) ? el('ul', {}, a.meds.filter(m => m.warn).map(m => el('li', {}, el('b', { text: m.name + ': ' }), m.warn))) : null) : null;
    // v3.41: the answer says what and why; here only what it does not say
    return el('div', { class: 'dtop', id: 'dtop' }, ...(a.verdict === 'partial' ? answerLines(a, p) : []), knownLine(p, a), doseAll, medAll, a.supplement ? el('p', { class: 'qk1', id: 'suppNote', text: t('note.supp') }) : null, orderSwitch(a));   // v3.43: the switch in place of the strip
  }

  // v3.41: only for "Not sure yet": what is missing and "Fix the text" (the rows of the answer say the rest)
  function answerLines(a, p) {
    if (a.verdict === 'partial' && a.noList && !a.unknown) {
      return [el('p', { class: 'qy', text: t('qa.noListLine') }),
        p ? el('p', { class: 'qkl' }, el('button', { class: 'linkbtn inline', type: 'button', id: 'fixTextBtn2', text: t('qa.fixText'), onclick: () => fixText(p) })) : null];
    }
    if (a.verdict === 'partial' && a.weak && !a.unknown) return [el('p', { class: 'qy', text: t('qa.weak' + a.weak, { n: a.total }) })];
    if (a.verdict === 'partial') return [el('p', { class: 'qy', text: t(a.noList ? 'qa.noListLine' : 'qa.partialLine') })];
    return [el('p', { class: 'qy', text: a.summary })];
  }

  // Cosmetics / household: "11 of 14 ingredients recognised", with "See 3 unknown" and "Fix the text".
  function knownLine(p, a) {
    const taughtN = a.rows.filter(r => r.taught).length, autoN = a.rows.filter(r => r.auto).length;
    if (!a.unknown && !taughtN && !autoN) return null;
    // Two causes: the photo reader got a name wrong (the app has a close name), or the name is not in the data.
    const unk = a.rows.filter(isUnknown), mis = unk.filter(misreadOf).length, nod = unk.length - mis;
    const parts = [mis ? tn('qa.misread', mis) : null, nod ? tn('qa.noData', nod) : null, taughtN ? tn('qa.taught', taughtN) : null, autoN ? tn('qa.auto', autoN) : null].filter(Boolean);
    return el('p', { class: 'qk1', id: 'knownLine' },
      el('strong', { class: 'qkn', text: t('qa.known', { n: a.known, of: a.known + a.unknown }) }),
      parts.length ? el('span', { class: 'qks', text: ' · ' + parts.join(' · ') }) : null,
      a.unknown ? [' · ', el('button', { class: 'linkbtn inline', type: 'button', id: 'unkBtn', text: t('qa.see'), 'aria-label': tn('qa.seeUnknown', a.unknown), onclick: showUnknown }),
        ' · ', el('button', { class: 'linkbtn inline', type: 'button', id: 'fixTextBtn', text: t('qa.fixText'), onclick: () => fixText(p) })] : null);
  }
  function misreadOf(r) {
    if (r.fixS === undefined) r.fixS = isUnknown(r) && r.kind === 'cosmetic' ? LCDB.suggestCosmetic(r.text) : null;
    return r.fixS;
  }
  function showUnknown() {
    const r = state.current && state.current.a.rows.find(isUnknown);
    if (!r) return;
    toggleDetails(true);
    jumpTo(r.i);
  }
  // Open the label form with the saved text, so a wrong name can be corrected (with fix suggestions).
  function fixText(p) {
    if (p && p.read && p.read.typed) { openType(p); return; }
    openLabel(p);
    $('textFold').hidden = false; $('textFold').open = true;
    $('labelText').value = p.ingredientsText || '';
    renderFixes();
    $('labelText').scrollIntoView({ behavior: smooth(), block: 'center' });
  }

  // v2.34: a small line on top: the name (tap = rename) · the type, and the ⋯ menu.
  // v2.70: the product picture: your photo > Open Food Facts picture (a picture that does not load is not tried again)
  const badPics = new Set();
  const picOf = p => frontOf(p.code) || (p.image && !badPics.has(p.image) ? p.image : '');
  function nameRow(p) {
    const nm = p.name || t('ph.unnamed');
    // v2.44: no photo: a dashed "Photo" tile next to the name (a tap takes one).
    // v2.70 (user 30 Nov, chose "B · picture with ring"): with a picture, the picture is big under the name (qWord).
    const ph = picOf(p) ? null : el('button', { class: 'qph add', type: 'button', id: 'frontBtn', 'aria-label': t('front.add'), onclick: () => askFront(p) },
      icon(ICON.cam), el('span', { text: t('front.short') }));
    return el('div', { class: 'qn' },
      ph,
      p.name
        ? el('button', { class: 'nameedit', type: 'button', id: 'nameBtn', 'aria-label': t('name.edit') + ': ' + nm, onclick: () => editName(p) },
            el('span', { text: nm }), p.nameFrom === 'photo' ? el('small', { class: 'fromphoto', text: t('name.fromPhoto') }) : null, icon(ICON.pen))
        : el('button', { class: 'addname', type: 'button', id: 'nameBtn', 'aria-label': t('name.add'), onclick: () => editName(p) },
            el('span', { text: t('name.add') })),
      el('span', { class: 'qkind', text: t(kindKey(p.kind)) }),
      el('button', { class: 'iconbtn morebtn', type: 'button', id: 'moreBtn', 'aria-haspopup': 'dialog', 'aria-label': t('more.title'), title: t('more.title'),
        onclick: () => openMore(p) }, icon(ICON.dots)));
  }

  // v2.34: the ⋯ menu: everything that is not needed for the decision, one tap away. v3.41: big icon tiles; the product type, the source
  // and what the open database has are in the product sheet (a tap on the name)
  function openMore(p) {
    closeMore();
    const isFav = state.favs.includes(p.code), label = p.source === 'label', typedP = !!(p.read && p.read.typed), here = !!state.current && state.current.p === p;
    const cur = here ? state.current.a : null, known = !!cur && cur.verdict !== 'unknown';
    const readable = known && !typedP && (label || fixOf(p, readItems(p, cur)).length > 0);
    const tile = (id, ic, text, fn, on) => el('button', { class: 'mitem mt' + (on ? ' on' : ''), type: 'button', id, 'aria-pressed': on === undefined ? null : String(on), onclick: () => closeMore().then(fn) },
      icon(ic), el('span', { text }));
    const grid = el('div', { class: 'mgrid' });
    const fit = () => grid.classList.toggle('n4', [...grid.children].filter(x => !x.hidden).length === 4);
    // v3.23: "Set edges" on every result read from a photo, while its photos are on the phone
    const edges = here && label && p.read && p.read.photo && !typedP ? tile('mEdges', ICON.zoom, t('ans.edges'), () => edgeAgain(p)) : null;
    if (edges) { edges.hidden = true; readPhotosOf(p).then(l => { if (l.length) { edges.hidden = false; fit(); } }); }
    grid.append(...[
      known ? tile('detBtn', ICON.doc, t('step.ingr'), () => toggleDetails(true)) : null,
      readable ? tile('mRead', ICON.pen, t('ans.read'), () => openRead(p)) : null,
      tile('favBtn', ICON.heart, t('ans.fav'), () => toggleFav(p), isFav),
      tile('mShare', ICON.share, t('btn.share'), shareResult),
      here ? tile('mLabel', typedP ? ICON.pen : ICON.cam, t(againKey(p)), () => (typedP ? openType(p) : openLabel(p))) : null,   // v3.18: every result
      edges,
      frontOf(p.code) ? tile('mFrontRm', ICON.trash, t('front.remove'), () => removeFront(p)) : null,
      label && isBarcode(p.code) ? tile('mOnline', ICON.globe, t('btn.lookupOnline'), () => lookup(p.code, true)) : null,
      tile('repBtn', ICON.send, t('btn.report'), reportResult)].filter(Boolean));
    fit();
    msheet('moreSheet', t('more.title'), grid);
  }
  // Close the menu. Its history step is taken back first, so an action that opens a new screen does not lose its own step.
  let moreBack = null;
  function closeMore(fromPop) {
    const m = $('moreMenu');
    if (!m) return Promise.resolve();
    m.remove();
    document.documentElement.classList.remove('noscroll');
    const b = $('moreBtn'); if (b) b.focus({ preventScroll: true });
    if (fromPop || !(history.state && history.state.menu)) return Promise.resolve();
    return new Promise(res => {
      moreBack = res;
      history.back();
      setTimeout(() => { if (moreBack === res) { moreBack = null; res(); } }, 600);
    });
  }

  // Name a product after the check: tap the name, type, ✓ (or Enter).
  function editName(p) {
    const row = $('prodBtn');                              // v3.07: the name is in the top bar; the box takes its place
    if (!row) return;
    const input = el('input', { id: 'nameInput', value: p.name || '', placeholder: t('label.namePh'), 'aria-label': t('label.name'), maxlength: '80', enterkeyhint: 'done', autocomplete: 'off' });
    const save = () => setName(p, input.value);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      else if (e.key === 'Escape') renderResult(p);
    });
    row.replaceWith(el('div', { class: 'nameform g2nf' }, input,
      el('button', { class: 'ok', type: 'button', id: 'nameSave', 'aria-label': t('name.save'), title: t('name.save'), onclick: save }, icon(ICON.ok))));
    input.focus();
    input.select();
  }

  function setName(p, value) {
    const name = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name) state.names[p.code] = name; else delete state.names[p.code];
    store.set('names', state.names);
    p.name = name;
    delete p.nameFrom;                                     // you checked or wrote the name yourself
    if (state.products[p.code]) saveProduct(p);
    state.history.forEach(h => { if (h.code === p.code) h.name = name; });
    store.set('history', state.history);
    renderResult(p);
    renderHistory();
    renderFavs();
  }

  // The "stays on skin / washed off" question only when an ingredient's EU limit depends on it (or you answered it).
  function needsUse(p, a) {
    return !!p.use || a.rows.some(r => r.kind === 'cosmetic' && r.src && (r.src.reasons || []).some(rinseOnly));
  }

  // Stays on skin / washed off: some EU limits depend on it.
  function useBar(p) {
    const cur = p.use || '';
    return el('div', { class: 'usebar', role: 'group', 'aria-label': t('use.q') },
      el('span', { class: 'lbl', text: t('use.q') }),
      el('div', { class: 'segs' }, ['leave', 'rinse', ''].map(v => el('button', {
        type: 'button', class: 'seg', 'aria-pressed': String(cur === v), text: t('use.' + (v || 'unsure')),
        onclick: () => setUse(p, v)
      }))));
  }

  function setUse(p, v) {
    if (v) p.use = v; else delete p.use;
    if (state.products[p.code]) saveProduct(p);
    verdictCache.delete(p.code);
    const a = renderResult(p);
    state.history.forEach(h => { if (h.code === p.code) h.verdict = a.verdict; });
    store.set('history', state.history);
    renderHistory();
    renderFavs();
  }

  function productChips(p, a) {
    const chips = [];
    if (p.nutriscore) chips.push(t('chip.nutri', { g: p.nutriscore.toUpperCase() }));
    if (p.nova && [1, 2, 3, 4].includes(+p.nova)) chips.push(t('chip.nova', { n: p.nova, label: t('nova.' + p.nova) }));
    for (const tag of p.analysis || []) if (TEXT.en['an.' + tag]) chips.push(t('an.' + tag));

    let allergenLine = null;
    if (p.kind === 'food' || !p.kind) {
      const names = Object.fromEntries(LCDB.foodAllergens(LANG).map(x => [x.id, x.name]));
      const ids = new Set(), inside = new Set();
      a.rows.forEach(r => (r.allergens || []).forEach(x => { ids.add(x.id); if (!x.trace) inside.add(x.id); }));
      const listed = new Set(ids);
      (p.allergens || []).forEach(tag => { const m = String(tag).match(ALLERGEN_TAG); if (m) { ids.add(m[1]); inside.add(m[1]); } });
      if ([...ids].some(id => !listed.has(id))) {   // v3.41: only when the database names an allergen that the list does not show (the answer has the others)
        const parts = [...ids].map(id => {
          const name = cap(names[id] || id) + (inside.has(id) ? '' : ' (' + t('tag.traceShort') + ')');
          return state.allergens.food.includes(id) ? el('strong', { class: 'lvl g-red', text: name }) : name;
        });
        allergenLine = el('p', { class: 'allergen-line' }, el('strong', { text: t('allergens') + ': ' }),
          parts.flatMap((x, i) => (i ? [', ', x] : [x])));
      }
    }
    if (p.kind && p.kind !== 'food' && a.rows.length) chips.push(t(a.fragrance ? 'chip.fragrance' : 'chip.noFragrance'));   // v3.41: was in the product line
    const nut = (p.kind === 'food' || !p.kind) && p.nut ? nutLine(p.nut) : null;
    if (!chips.length && !allergenLine && !nut) return null;
    return el('div', {}, chips.length ? el('ul', { class: 'chips' }, chips.map(c => el('li', { text: c }))) : null, allergenLine, nut);
  }

  // v2.54: a small table "Per 100 g": Energy · Fat (saturated) · Carbs (sugars) · Protein · Salt.
  // 3 columns on a normal phone, 2 on a narrow one; a number and its unit never part.
  // v2.55 (user: "a drop down menu with a different colour as Info"): a closed violet row like the groups;
  // the line shows kcal and protein, a tap opens the table. Open/closed is kept like the groups.
  function nutLine(n) {
    const has = v => v !== null && v !== undefined;
    const f = x => String(x).replace('.', LANG === 'en' ? '.' : ',');
    const cell = (label, val, sub) => el('div', { class: 'nutcell' }, el('dt', { text: label }), el('dd', { text: val }), sub ? el('dd', { class: 'sub', text: sub }) : null);
    const cells = [
      has(n.kcal) ? cell(t('nut.kcalL'), f(n.kcal) + '\u00a0kcal') : null,
      has(n.fat) ? cell(t('nut.fatL'), t('nut.g', { g: f(n.fat) }), has(n.sat) ? t('nut.satS', { g: f(n.sat) }) : '') : null,
      has(n.carb) ? cell(t('nut.carbL'), t('nut.g', { g: f(n.carb) }), has(n.sugar) ? t('nut.sugarS', { g: f(n.sugar) }) : '') : null,
      has(n.prot) ? cell(t('nut.protL'), t('nut.g', { g: f(n.prot) })) : null,
      has(n.salt) ? cell(t('nut.saltL'), t('nut.g', { g: f(n.salt) })) : null
    ].filter(Boolean);
    if (!cells.length) return null;
    const open = !!(state.open && state.open.nut);
    const desc = t(n.ml ? 'nut.perMl' : 'nut.perS') + ' ' + [has(n.kcal) ? f(n.kcal) + '\u00a0kcal' : null, has(n.prot) ? t('nut.protS', { g: f(n.prot) }) : null].filter(Boolean).join(' · ');
    const body = el('div', { class: 'nutbox', id: 'nutBody', hidden: !open }, el('dl', { class: 'nutgrid' }, ...cells));
    const head = el('button', { class: 'grp-head', id: 'nutHead', type: 'button', 'aria-expanded': String(open), 'aria-controls': 'nutBody',
      onclick: () => {
        const now = head.getAttribute('aria-expanded') !== 'true';
        if (state.open) state.open.nut = now;
        head.setAttribute('aria-expanded', String(now));
        body.hidden = !now;
      } },
      el('span', { class: 'dot g-nut' }), el('span', { class: 'ttl', text: t('nut.title') }), el('span', { class: 'desc', text: desc }), icon(ICON.chev, 'chev'));
    return el('section', { class: 'grp g-nut nutgrp' }, head, body);
  }

  // Only when the EU data is more than 6 months old: one orange line (it changes how far a result can be trusted).
  function dbWarn() {
    const built = META() && Date.parse(META().built);
    if (!built || Date.now() - built <= 183 * 864e5) return null;
    return el('p', { class: 'dbage old', text: t('data.eu', { date: fmtDate(built) }) + ' ' + t('data.euOld') });
  }

  function setFilter(g) {
    state.filter = state.filter === g ? null : g;
    if (state.filter) state.open[g] = true;
    document.querySelectorAll('#tiles .tile').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.g === state.filter)));
    renderGroups();
  }

  function renderGroups() {
    const box = $('groups');
    if (!box || !state.current) return;
    const { a, p } = state.current;
    if (a.verdict === 'unknown') { box.replaceChildren(); const lo = $('lorder'); if (lo) lo.remove(); return; }
    const cosmeticKind = p.kind === 'cosmetic' || p.kind === 'household';
    const parts = [];
    // v3.41: the names to fix are their own group on top (before: counted as "Clear": tile 4, group 6). The head opens "Fix names" (a typed
    // list has no such screen: it folds the names); a name = its own screen, as in the other groups
    const fx = new Set(fixOf(p, readItems(p, a)).map(x => x.r)), canFix = !(p.read && p.read.typed);
    if (fx.size && !state.filter) {
      const open = canFix || state.open.fix !== false;
      parts.push(el('section', { class: 'grp g-fix' },
        el('button', { class: 'grp-head', type: 'button', id: 'grpFix', 'aria-expanded': canFix ? null : String(open), 'aria-controls': canFix ? null : 'grp-fix',
          onclick: () => { if (canFix) { openFix(p); return; } state.open.fix = !open; renderGroups(); } },
          el('span', { class: 'dot g-fix' }), el('span', { class: 'ttl', text: tn('fxi.head', fx.size) }), el('span', { class: 'desc' }), icon(ICON.chev, 'chev')),
        el('ul', { class: 'chiplist', id: 'grp-fix', hidden: !open }, [...fx].map(r => el('li', { 'data-i': r.i },
          el('button', { class: 'gchip nf', type: 'button', onclick: e => openDetail(r.i, e.currentTarget) }, el('small', { text: r.pos ? '#' + r.pos : '–' }), r.label))))));
    }
    if (state.filter) {
      parts.push(el('p', { class: 'filterbar' },
        el('button', { class: 'linkbtn', type: 'button', text: t('filter.all'), onclick: () => setFilter(state.filter) })));
    }
    for (const g of GROUPS) {
      if (state.filter && state.filter !== g) continue;
      const list = a.rows.filter(r => r.group === g && !(fx.has(r) && (g === 'green' || g === 'nodata')));
      const id = 'grp-' + g;
      if (!list.length) continue;   // empty groups are not shown
      const open = !!state.open[g];
      parts.push(el('section', { class: 'grp g-' + g },
        el('button', {
          class: 'grp-head', type: 'button', 'aria-expanded': String(open), 'aria-controls': id,
          onclick: () => { state.open[g] = !state.open[g]; renderGroups(); }
        },
          el('span', { class: 'dot g-' + g }), el('span', { class: 'ttl', text: t('tile.' + g) }), el('span', { class: 'desc' }),
          el('span', { class: 'num', text: String(list.length) }), icon(ICON.chev, 'chev')),
        // One line that says what the colour means: grey = no data; green = known (cosmetics only: food has no "known" list)
        g === 'nodata' || (g === 'green' && cosmeticKind)
          ? el('p', { class: 'grpnote', hidden: !open, text: t('gn.' + g) }) : null,
        g === 'green' || g === 'nodata'
          ? el('ul', { class: 'chiplist', id, hidden: !open }, list.map(r => el('li', { 'data-i': r.i },
              el('button', { class: 'gchip' + (isUnknown(r) ? ' nf' : ''), type: 'button', onclick: e => openDetail(r.i, e.currentTarget) },
                el('small', { text: r.pos ? '#' + r.pos : '–' }), r.label))))
          : el('ul', { class: 'rows', id, hidden: !open }, list.map(rowItem))
      ));
    }
    box.replaceChildren(...parts);
    // v3.43: the names in label order, after the groups (the switch shows one or the other)
    const old = $('lorder'), ol = state.filter ? null : orderList(p, a, fx);
    if (old) old.remove(); if (ol) box.after(ol);
    $('details').classList.toggle('lo', !!state.ingOrder && !!ol);
  }

  // Short coloured tag on the right of a row.
  function chipOf(r, shown) {   // shown = the name the row already says (v3.41)
    if (r.accepted) return t('qa.acceptedLine');   // v2.39
    if (r.why === 'mine' && r.mine && r.mine.item && r.mine.item.preset) {   // v2.41: "Твоят списък: Семенни масла"
      // v2.65 (user 30 Nov: "Rosinen are seed oils? Are u sure?"): name the matching part when the name hides it
      // ("40 % Rosinen" from "40 % Rosinen (Rosinen, Sonnenblumenöl)")
      const term = String(r.mine.term || '').replace(/\*/g, '').trim();
      // v2.69 (Tuc: "Your list: Glutamate (e621) (E621)"): the group's own name in your language; no term it already shows
      const ps = presetBy(r.mine.item.preset), nm = ps ? inLang(ps.name) : cap(r.mine.name);
      const hidden = term && !nrm(shown || r.label || '').includes(nrm(term)) && !nrm(nm).includes(nrm(term));
      if (ps && ps.hit && r.label === inLang(ps.hit)) return t('tag.fromData');   // only the product data says it
      if (ps && ps.hit) return inLang(ps.hit) + (hidden ? ' (' + cap(term) + ')' : '');   // v3.42: "Not keto"
      return t('chip.mine') + ': ' + nm + (hidden ? ' (' + cap(term) + ')' : '');
    }
    const k = r.ask ? 'chip.ask' : r.why === 'dose' ? 'tag.dose' : r.why === 'doseNear' ? 'tag.doseNear' : r.why === 'medInfo' ? 'tag.medInfo' : r.why === 'medActive' ? 'tag.medActive' : r.why === 'formNotEU' ? 'tag.formNotEU' : r.why === 'annex' ? 'tag.annex' + r.annex.part : r.why === 'annexInfo' ? 'tag.annexInfo' : r.why === 'liqInfo' ? 'tag.liq' : r.why === 'recall' || r.why === 'recallFake' ? 'tag.recall' : r.why === 'b' ? 'chip.b' : r.why === 'use' ? 'chip.use' : r.why === 'mine' ? 'chip.mine' : r.why === 'allergen' ? (r.traceOnly ? 'chip.traces' : 'chip.yourAlg')
      : r.why === 'fragrance' ? 'chip.frag' : r.why === 'vegan' ? 'chip.vegan' : r.banCos ? 'chip.banCos'
      : r.group === 'orange' ? (r.level === 'u' ? 'chip.u' : 'chip.c')
      : r.group === 'info' ? (r.level === 'r' ? 'chip.r' : r.traceOnly ? 'chip.traces' : r.allergen || (r.allergens && r.allergens.length) ? 'chip.alg' : 'chip.maybeVegan') : null;
    return k ? t(k) : null;
  }
  // EU rules that are only for cosmetics (CosIng annexes, MI and formaldehyde-releaser rules).
  const isCosRule = rs => /^EU CosIng|2016\/1198|2022\/1181/.test(((rs || {}).source || {}).label || '');
  // One short line: why this row has its colour.
  function whyOf(r) {
    if (r.kind === 'cosmetic') {
      const s = r.src, tags = cosmeticTags(r), fn = (s.functions || [])[0];
      const cosRule = rs => (r.household && isCosRule(rs) ? t('hh.cosRule') + ' ' : '');
      if (r.ask) return t('ask.maybeWhy', { name: niceName(r.ask.to), level: levelName(r.ask.level) || '' });
      if (r.why === 'use') return t('use.why');
      if (r.why === 'medActive') return t('why.medActive');   // v3.27
      if (r.banCos) return t('why.banCos');
      if (r.group === 'orange' && !r.why) return cosRule(s.reasons[0]) + ((s.reasons[0] || {}).text || '');
      if (r.group === 'info') {
        if (r.allergen) return t('tag.allergen');
        const an = (((s.reasons[0] || {}).source || {}).label || '').match(/Annex (IV|V|VI)\b/);
        return an ? cosRule(s.reasons[0]) + t('why.annex' + an[1]) : [fn, t('why.limit')].filter(Boolean).join(' · ');
      }
      return (tags.length ? tags : [fn]).filter(Boolean).join(' · ');
    }
    return r.sub ? r.sub.parts.filter(Boolean).join(' · ') : '';
  }

  function rowItem(r) {
    const chip = chipOf(r), why = whyOf(r);
    return el('li', { 'data-i': r.i },
      el('button', { class: 'row-btn', type: 'button', onclick: e => openDetail(r.i, e.currentTarget) },
        el('span', { class: 'pos', text: r.pos ? '#' + r.pos : '–' }),
        el('span', { class: 'main' },
          chip ? el('span', { class: 'chip g-' + r.group, text: chip }) : null,
          el('strong', { text: r.label }),
          why ? el('span', { class: 'why', text: why }) : null),
        icon(ICON.chev, 'chev')
      )
    );
  }

  function jumpTo(i) {
    const r = state.current && state.current.a.rows[i];
    if (!r) return;
    if (state.ingOrder) setOrder(false);                             // v3.43: the row is in its group
    if (state.filter && state.filter !== r.group) {
      state.filter = null;
      document.querySelectorAll('#tiles .tile').forEach(b => b.setAttribute('aria-pressed', 'false'));
    }
    state.open[r.group] = true; state.open.fix = true;
    renderGroups();
    const li = document.querySelector('#groups li[data-i="' + i + '"]');
    if (li) {
      li.scrollIntoView({ behavior: smooth(), block: 'center' });
      li.classList.remove('flash');
      void li.offsetWidth;
      li.classList.add('flash');
    }
  }

  function showNotFound(code) {
    scanMiss(code, 'notFound');   // v3.27: scan log
    if (camFor === String(code) && camSheetOk() && stream) { camFor = null; camNotFound(code); return; }   // v3.15: the same camera
    showNf('nf', code);
  }

  // ---------- v3.13: a barcode with no result (UX walk; user's mockup line "A · checked-before fold · tips fold · auto retry on") ----------
  // Not found / no connection / camera blocked share one screen that looks like the "No ingredients" result: the barcode in the top
  // bar, an icon + one word + one line, the next step as the big button at the bottom. Its own history step ({ view: 'nf' }), so Back
  // = the screen before (mostly the start screen); a photo, Gallery or Type takes its place (as "Read a label" did before).
  const NF_RETRY_MS = 15000;
  let nfNow = null, nfPickOpen = false, nfRetryT = 0, nfRetrying = false;
  function showNf(kind, code, replace, fromHistory) {
    hideAll();
    stopCamera();
    $('scanner').hidden = true;
    if (!nfNow || nfNow.kind !== kind || nfNow.code !== code) nfPickOpen = false;
    nfNow = { kind, code: code || '' };
    if (!fromHistory) {
      const st = { tab: 'scan', view: 'nf', nf: kind, code: nfNow.code };
      try { if (replace || (history.state && history.state.view === 'nf')) history.replaceState(st, ''); else history.pushState(st, ''); } catch (e) { /* ignore */ }
    }
    $('nfPanel').hidden = false;
    renderNf();
    window.scrollTo({ top: 0 });
    clearInterval(nfRetryT);
    if (kind === 'off') nfRetryT = setInterval(nfRetry, NF_RETRY_MS);
  }
  function renderNf() {
    const n = nfNow; if (!n) return;
    const k = n.kind, code = n.code, blk = k === 'blk';
    $('nfProd').hidden = blk; $('nfTitle').hidden = !blk;
    $('nfTitle').textContent = t('scan.title');
    $('nfCode').textContent = t('status.barcode', { code });
    $('nfSub').textContent = blk || k === 'nf' ? '' : t('nf.sub.' + k);   // v3.40: "Not found" is said once
    $('nfIcNf').toggleAttribute('hidden', k !== 'nf'); $('nfIcOff').toggleAttribute('hidden', k !== 'off'); $('nfIcBlk').toggleAttribute('hidden', !blk);
    $('nfWord').textContent = t('nf.w.' + k);
    $('nfLine').textContent = k === 'nf' ? '' : t('nf.l.' + k);
    $('nfLine').hidden = k === 'nf';                                       // v3.40: the button says what to do
    const more = [];
    if (k === 'nf') {
      // v2.72: no product data, but an EU Safety Gate alert has this barcode: say it here
      const rc = recallOf(code);
      if (rc) more.push(el('p', { class: 'status-text nfrecall', id: 'nfRecall' },
        t(rc.fake ? 'recall.nfFake' : 'recall.nf', { date: fmtDate(Date.parse(rc.date)), what: rc.subst || rc.risks.map(x => t('recall.rt.' + x)).join(', ') }), ' ',
        link(SAFETY_GATE(rc.id), t('recall.open'))));
      // v2.80: shop codes (bakery, cheese or meat counter) hold the price or weight, so the code can change
      if (storeCode(code)) more.push(el('p', { class: 'status-text nfstore', id: 'nfStore', text: t('nf.store') }));
    }
    $('nfMore').replaceChildren(...more);
    $('nfAuto').hidden = k !== 'off';
    $('nfTry').hidden = k !== 'off';
    nfPick();
    $('nfSearchRow').hidden = false;
    $('nfGallery').hidden = k !== 'nf'; $('nfType').hidden = k !== 'nf';
    $('nfSearch').hidden = k === 'off';
    $('nfCap').hidden = true;                                            // v3.28 (user 12 Dec): no quick capture (a label photo goes to Claude check too)
    $('nfMain').textContent = t(blk ? 'cam.typeBtn' : 'btn.photoLabel');
    $('nfNext').textContent = t(blk ? 'btn.tryAgain' : 'btn.nextProduct');
  }
  // "Is it one you checked before?" as one row; a tap opens the list (the v2.43 / v2.80 pick box)
  function nfPick() {
    const box = $('pickBox'), n = nfNow;
    if (!n || n.kind === 'blk' || !n.code) { box.hidden = true; $('nfPickRow').hidden = true; return; }
    renderPick(n.code);
    const has = !box.hidden, cnt = pickPool().filter(x => !isBarcode(x.p.code)).length;
    $('nfPickN').textContent = t(cnt === 1 ? 'nf.pickN1' : 'nf.pickN', { n: cnt });
    $('nfPickRow').hidden = !has || nfPickOpen;
    $('nfPickRow').setAttribute('aria-expanded', String(has && nfPickOpen));
    if (has && !nfPickOpen) box.hidden = true;
  }
  function nfOpenPick() {
    nfPickOpen = true;
    nfPick();
    const b = $('pickBox').querySelector('button');
    if (b) b.focus();
  }
  // Photo, Gallery and Type take the place of this screen (Back from them = the screen before, as with "Read a label" before)
  function nfToLabel() {
    const code = nfNow && nfNow.code;
    try { history.replaceState({ tab: 'scan', view: 'label' }, ''); } catch (e) { /* ignore */ }
    openLabel(code ? { code } : null);
  }
  function nfMain() {
    if (!nfNow) return;
    if (nfNow.kind === 'blk') {
      try { history.replaceState({ tab: 'scan', view: 'code' }, ''); } catch (e) { /* ignore */ }
      showScanner(); showCodeForm(true, true);
      return;
    }
    nfToLabel();
    openCam();
  }
  function nfNext() {
    if (!nfNow) return;
    if (nfNow.kind === 'blk') { showScanner(); openScan(true); return; }
    scanNext();
  }
  // No connection: look again by itself when the phone is online (the 'online' event, and every 15 s while this screen shows).
  // A quiet probe first, so the screen does not jump to "Checking …" while there is still no connection.
  async function nfRetry() {
    const n = nfNow;
    if (!n || n.kind !== 'off' || $('nfPanel').hidden || currentTab !== 'scan' || document.hidden || nfRetrying || navigator.onLine === false) return;
    nfRetrying = true;
    try { await fetchJson(OFF + '/api/v2/product/' + n.code + '.json?fields=code', 6000); }
    catch (e) { return; }
    finally { nfRetrying = false; }
    if (nfNow === n && !$('nfPanel').hidden) lookup(n.code);
  }

  // Products the user may mean: ours without a barcode first, then Recent, then everything saved.
  function pickPool() {
    const seen = new Set(), out = [];
    const add = (p, where) => {
      if (!p || !p.ingredientsText || seen.has(p.code)) return;
      seen.add(p.code);
      out.push({ p, where });
    };
    OWN.filter(o => !isBarcode(o.code)).forEach(o => add(ownProduct(o), 'own'));
    state.history.forEach(h => add(productBy(h.code), 'recent'));
    Object.values(state.products).forEach(p => add(p, 'saved'));
    OWN.forEach(o => add(ownProduct(o), 'own'));
    return out;
  }

  let pickCode = null, pickQuery = null;
  function renderPick(code) {
    if (code !== undefined) { pickCode = code; pickQuery = null; }
    const box = $('pickBox');
    const pool = pickPool();
    // v2.80: only products that have no barcode yet can be this barcode. A shop code changes, so no box.
    const free = pool.filter(x => !isBarcode(x.p.code));
    if (!pickCode || !free.length || storeCode(pickCode)) { box.hidden = true; setLabelTitle(); return; }
    let items;
    if (pickQuery === null) {
      const own = free.filter(x => x.where === 'own');
      items = own.concat(free.filter(x => x.where !== 'own').slice(0, 3));
    } else {
      const q = LCDB.norm(pickQuery);
      items = q ? pool.filter(x => LCDB.norm([x.p.brand, x.p.name].join(' ')).includes(q)).slice(0, 8) : [];
    }
    const whereText = x => x.where === 'own' ? (isBarcode(x.p.code) ? t('src.ownShort') : t('pick.own')) : t(x.where === 'recent' ? 'start.recent' : 'pick.saved');
    const row = x => {
      const v = verdictOf(x.p.code, 'unknown').verdict;
      return el('li', {},
        el('span', { class: 'dot ' + VERDICT_DOT[v], 'aria-hidden': 'true' }),
        el('span', { class: 'nm' },
          el('strong', { text: x.p.name || firstNames(x.p) || t('ph.unnamed') }),   // v2.79: no name = first ingredients, as in the history
          el('small', { text: [x.p.brand, whereText(x)].filter(Boolean).join(' · ') })),
        el('button', {
          class: 'btn ' + (x.where === 'own' && !isBarcode(x.p.code) ? 'btn-primary' : 'btn-ghost'), type: 'button',
          text: t('pick.this'), 'aria-label': t('pick.this') + ': ' + (x.p.name || firstNames(x.p) || t('ph.unnamed')),
          onclick: () => linkBarcode(pickCode, x.p)
        }));
    };
    const parts = [el('h3', { text: t('pick.title') }), el('p', { class: 'sub', text: t('pick.sub') })];
    if (pickQuery === null) {
      parts.push(el('ul', {}, items.map(row)),
        el('button', { class: 'linkbtn more', type: 'button', text: t('pick.search'), onclick: () => {
          pickQuery = '';
          renderPick();
          const i = $('pickSearch'); if (i) i.focus();
        } }));
    } else {
      const input = el('input', { id: 'pickSearch', type: 'search', autocomplete: 'off', placeholder: t('pick.ph'), 'aria-label': t('pick.search') });
      input.value = pickQuery;
      input.addEventListener('input', () => {
        pickQuery = input.value;
        const pos = input.selectionStart;
        renderPick();
        const n = $('pickSearch'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } }
      });
      parts.push(input, items.length ? el('ul', {}, items.map(row)) : (pickQuery.trim() ? el('p', { class: 'sub none', text: t('pick.none') }) : null));
    }
    box.replaceChildren(...parts.filter(Boolean));
    box.hidden = false;
    setLabelTitle();
  }

  // The scanned barcode now opens this product (saved on the phone, also offline; part of the backup).
  function linkBarcode(code, src) {
    if (!isBarcode(code) || !src) return;
    const p = Object.assign({}, src, { code, source: 'label', fetchedAt: Date.now(), linkedFrom: src.code });
    saveProduct(p);
    toast(t('toast.linked', { code }));
    showProduct(p);
  }

  // v3.40 (simplify): "Type or paste the text" left the label screen. "Paste" in "Type the list" opens it as its own screen: the
  // text box (filled from the clipboard when the phone allows it), the product type, Check, and "Hard to read? Ask Claude".
  let pasteOn = false;
  function pasteMode(on) {
    pasteOn = !!on;
    $('labelPanel').classList.toggle('pastemode', pasteOn);
    $('textFold').hidden = !pasteOn; $('textFold').open = pasteOn;
    setLabelTitle();
  }
  async function openPaste() {
    const p = typeFor ? (productBy(typeFor.code) || typeFor) : null, kind = typeKind;
    try { history.pushState({ tab: 'scan', view: 'label', paste: 1 }, ''); } catch (e) { /* ignore */ }
    openLabel(p);
    if (ocrBusy || partsBusy) return;                                    // a label is being read: that screen shows
    pasteMode(true);
    document.querySelectorAll('input[name="kind"]').forEach(i => { i.checked = i.value === kind; });
    kindTouched = kind !== 'food';                                        // a type you picked stays; Food is the start value, the app may correct it
    window.scrollTo({ top: 0 });
    let text = '';
    try { text = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { /* not allowed: you paste it yourself */ }
    if (!pasteOn || $('labelPanel').hidden || $('labelText').value) return;
    if (/\p{L}{2}/u.test(text)) { $('labelText').value = text.slice(0, 8000); $('labelText').dispatchEvent(new Event('input', { bubbles: true })); }
    else $('labelText').focus({ preventScroll: true });
  }
  function setLabelTitle() {
    $('labelTitle').textContent = t(pasteOn ? 'paste.title' : 'label.title');   // v3.13: "Or read the label" went with the pick box; v3.40: paste
  }

  function showOffline(code) { scanMiss(code, 'offline'); const cam = camFor === String(code) && camSheetOk(); camFor = null; showNf('off', code, cam); }   // v3.13 (v3.15: from the camera it takes the camera's place)

  // From a result: go back to the scanner (the state below a result is always the scanner).
  function resultBack() {
    if (history.state && history.state.view === 'result' && history.length > 1) { try { history.back(); return; } catch (e) { /* fall through */ } }
    try { history.replaceState({ tab: 'scan' }, ''); } catch (e) { /* ignore */ }
    showScanner();
  }
  function scanNext() {
    if (history.state && (history.state.ing || history.state.rd)) {      // v3.41: from Ingredients / What the app read: their step back first
      nextAfter = viewBack = true;
      try { history.back(); return; } catch (e) { nextAfter = viewBack = false; }
    }
    showScanner();
    openScan(true);                                  // v2.60: "Scan next" takes the result's place
  }

  // ---------- Share ----------
  async function shareResult() {
    if (!state.current) return;
    const { p, a } = state.current;
    // v2.78: no name: the first ingredients, as in the history ("Zucker, Kakaobutter, Magermilchpulver…")
    const lines = [(p.name || firstNames(p) || t('ph.unnamed')) + (p.brand ? ' – ' + p.brand : ''), t('v.' + a.verdict) + ': ' + a.summary];
    for (const r of a.rows.filter(x => x.group === 'red' || x.group === 'orange').slice(0, 10)) {
      // v2.77: say where the rule comes from: "Your list: Seed oils" / "not allowed in the EU" / "of your allergens"
      const why = r.why === 'mine' ? chipOf(r) : r.group === 'red' ? redText([r]).replace(/^1 /, '') : r.sub && r.sub.lvl ? r.sub.lvl.text : '';
      lines.push('• ' + r.label + (why ? ' – ' + why : ''));
    }
    lines.push('', t('share.checked'));
    if (p.url) lines.push(p.url);
    const text = lines.join('\n');
    if (await nativeShare(null, '', text)) return;
    if (navigator.share) {
      try { await navigator.share({ title: 'Label Check', text }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    toast((await copyText(text)) ? t('toast.shareCopied') : t('toast.copyFail'));
  }

  // ---------- v2.21: Report this result (one file; the person sends it, nothing is sent by the app) ----------
  // v2.45: inside the Android app (APK) a page cannot download files and has no Web Share. The app gives "LCNative": a file or
  // a text goes to the Android share menu (save to Files or Drive, send to Claude ...). In the browser it is not there: nothing changes.
  const IN_APP = /LabelCheckApp\//.test(navigator.userAgent);
  async function nativeShare(blob, name, text) {
    const N = window.LCNative;
    if (!N) return false;
    try {
      if (!blob) return !!N.shareText(String(text || ''));
      return !!N.shareFile(String(name || 'file'), blob.type || 'application/octet-stream', b64(new Uint8Array(await blob.arrayBuffer())), String(text || ''));
    } catch (e) { return false; }
  }
  async function smallPhoto(file, max) {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, (max || 900) / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (e) { return null; }
  }
  async function buildReport(withPhotos) {
    const { p, a } = state.current;
    const photoRep = p.source === 'label' ? rep : null;   // v2.65: a product from the database has no photos of yours (rep may be an older read)
    const rows = a.rows.map(r => ({ pos: r.pos || null, text: r.text || '', label: r.label || '', group: r.group, level: r.level || '', auto: r.auto || undefined, ask: r.ask ? { from: r.ask.from, to: r.ask.to } : undefined }));
    const out = {
      app: 'Label Check', version: (document.querySelector('.ver') || {}).textContent || '', created: new Date().toISOString(), language: LANG,
      screen: [innerWidth, innerHeight], agent: String(navigator.userAgent || '').slice(0, 160),
      kind: p.kind, verdict: a.verdict, summary: a.summary, counts: a.counts, known: a.known, unknown: a.unknown, weak: a.weak || '', noList: !!a.noList,
      read: p.read || null, guess: (() => { try { return guessKind(p.ingredientsText); } catch (e) { return null; } })(),
      code: p.code, source: p.source || '', brand: p.brand || '', pack: !!p.pack,   // v2.65: also for products found by barcode
      text: p.ingredientsText || '', name: p.name || '', frames: photoRep ? photoRep.frames : [], merge: photoRep && photoRep.merge ? photoRep.merge : null, rows
    };
    if (withPhotos && photoRep && photoRep.photos.length) out.photos = (await Promise.all(photoRep.photos.map(smallPhoto))).filter(Boolean);
    return out;
  }
  async function reportResult() {
    if (!state.current) return;
    const withPhotos = true;   // v2.64: always with the photos
    const btn = $('repBtn'); if (btn) btn.disabled = true;
    try {
      const data = await buildReport(withPhotos);
      data.scanLog = scanLogExport();   // v3.27
      const d = new Date(), pad = n => String(n).padStart(2, '0');
      const name = 'label-check-for-claude-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.txt';
      const file = new File([(state.current.p.source === 'label' ? CLAUDE_NOTE : CLAUDE_NOTE_DB) + JSON.stringify(data)], name, { type: 'text/plain' });
      if (await nativeShare(file, name)) { toast(t('rep.sent')); return; }
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Label Check' }); toast(t('rep.sent')); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const url = URL.createObjectURL(file), a = document.createElement('a');
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(t('rep.saved'));
    } finally { if (btn) btn.disabled = false; }
  }

  // ---------- Favourites ----------
  function toggleFav(p) {
    const on = state.favs.includes(p.code);
    state.favs = on ? state.favs.filter(c => c !== p.code) : [p.code, ...state.favs];
    if (!on && !state.products[p.code]) saveProduct(p);
    store.set('favs', state.favs);
    const b = $('favBtn');
    if (b && state.current && state.current.p.code === p.code) {
      b.classList.toggle('on', !on);
      b.setAttribute('aria-pressed', String(!on));
      b.setAttribute('aria-label', t(on ? 'btn.fav' : 'btn.unfav'));
      b.title = t(on ? 'btn.fav' : 'btn.unfav');
    }
    toast(t(on ? 'toast.favRemoved' : 'toast.favAdded'));
    renderFavs();
  }

  // Current verdict of a saved product (settings may have changed since the scan). Cached until a setting changes.
  const verdictCache = new Map();
  function verdictOf(code, fallback) {
    if (verdictCache.has(code)) return verdictCache.get(code);
    const p = productBy(code);
    if (DBINFO && p) {
      try { const a = analyze(p); const v = { verdict: shownV(a), summary: a.summary, groups: a.rows.map(r => r.group), why: whyNames(a), info: a.counts ? a.counts.info : 0, acc: accN(a) }; verdictCache.set(code, v); return v; }
      catch (e) { /* use the saved one */ }
    }
    return { verdict: fallback || 'unknown', summary: '' };
  }

  // v2.83 (user 4 Dec, mockup "history A"): "✓ Claude" at the end of the grey line for a list Claude checked (an answer file,
  // or our own list, made from label photos), "⚠ list changed" in orange when the database list changed since then
  // v2.88 (user 5 Dec, "Recall watch for History"): a product in your History on the weekly EU Safety Gate list gets a red mark
  function recallTag(code, dot) {
    const rc = recallOf(code);
    return rc ? el('span', { class: 'ctag rc' }, (dot ? ' · ' : ''), icon(ICON.warn || ICON.info), t('tag.recall')) : null;
  }
  // once per alert: a notice when the app starts (the list is new every Saturday); "Show" opens the product
  function recallWatch() {
    if (!RECALLS) return;
    const seen = store.get('recallSeen', {}), hits = [];
    for (const h of state.history) {
      const rc = h && recallOf(h.code);
      if (rc && seen[h.code] !== rc.id && !hits.some(x => x.code === h.code)) hits.push({ code: h.code, id: rc.id });
    }
    renderHistory();
    if (!hits.length) return;
    hits.forEach(x => { seen[x.code] = x.id; });
    store.set('recallSeen', seen);
    const p = productBy(hits[0].code), name = (p && (p.name || p.brand)) || hits[0].code;
    toast(hits.length > 1 ? t('recall.watchN', { name, n: hits.length - 1 }) : t('recall.watch', { name }), { label: t('recall.show'), run: () => (hits.length > 1 ? setTab('history') : openSaved(hits[0].code)) });
  }
  function claudeTag(p, dot) {
    if (!p || !(p.claude || p.source === 'own')) return null;
    const chg = p.claude && p.claude.changed;
    // v3.14 (user 9 Dec, mockup line "B · tag icon"): "✓ Claude" in blue looked like a link: now a small grey ✓; the screen reader
    // says "Checked by Claude". "⚠ list changed" and the recall mark stay as words (they ask for an action).
    if (!chg) return el('span', { class: 'ctag ic' }, icon(ICON.ok), el('span', { class: 'sr-only', text: t('read.okClaude') }));
    return el('span', { class: 'ctag chg' }, (dot ? ' · ' : ''), icon(ICON.warn || ICON.info), t('hist.changed'));
  }
  // v2.82 (user 3 Dec, mockup "H4 on"): what was found, in a few words, for the History rows ("Milk, Seed oils")
  function whyNames(a) {
    const g = a.verdict === 'avoid' ? 'red' : a.verdict === 'check' ? 'orange' : null;
    if (!g) return [];
    const nm = r => {
      if (r.why === 'allergen' && r.tickedAllergens && r.tickedAllergens.length) return cap(r.tickedAllergens[0].name);
      if (r.why === 'mine' && r.mine) {
        const ps = r.mine.item && r.mine.item.preset ? presetBy(r.mine.item.preset) : null;
        return ps && ps.hit ? r.label : ps ? inLang(ps.name) : cap(r.mine.name || r.mine.term || r.label);
      }
      return r.label;
    };
    return [...new Set(a.rows.filter(r => r.group === g).map(nm).filter(Boolean))];
  }
  function whyLine(v) {
    const w = v.why || [];
    if ((v.verdict === 'avoid' || v.verdict === 'check') && w.length) return w.slice(0, 3).join(', ') + (w.length > 3 ? ' …' : '');
    const g = v.groups || [];
    if (v.verdict === 'avoid') return tn('hist.red', g.filter(x => x === 'red').length || 1);
    if (v.verdict === 'check') return g.some(x => x === 'orange') ? tn('hist.orange', g.filter(x => x === 'orange').length) : null;
    if (v.verdict === 'okyou') return tn('hist.acc', v.acc || 1);   // v2.85
    if (v.verdict === 'ok') return v.info ? tn('hist.info', v.info) : null;
    return v.verdict === 'partial' ? t('hist.partial') : v.verdict === 'unknown' ? t('v.unknown') : null;
  }

  // v2.34: Today / Yesterday / weekday (last 6 days) / date
  function fmtDay(ms) {
    if (!ms) return '';
    const d = new Date(ms), now = new Date();
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 864e5);
    if (diff === 0) return t('day.today');
    if (diff === 1) return t('day.yesterday');
    if (diff > 1 && diff < 7) {
      try { const w = d.toLocaleDateString(LOCALE[LANG], { weekday: 'long' }); return w.charAt(0).toUpperCase() + w.slice(1); } catch (e) { /* date below */ }
    }
    return fmtDate(ms);
  }
  const VMARK = { avoid: '✕', check: '!', ok: '✓', okyou: '✓' };
  const KIND_ICON = { food: 'food', cosmetic: 'bottle', household: 'spray' };

  // v2.76 (review item 3, A): a product with no name shows the start of its list ("Weizenmehl, Zucker, Salz…"),
  // grey italics (.noname). History entries have no text: it comes from the saved product.
  function firstNames(p) {
    const txt = p.ingredientsText || (p.texts || [])[0] || '';
    if (!txt) return '';
    let segs = [];
    try { segs = LCDB.splitIngredients(txt); } catch (e) { return ''; }
    segs = segs.map(x => String(x).replace(/\s*\([^)]*\)?/g, '').trim()).filter(x => /\p{L}{2}/u.test(x));
    return segs.length ? segs.slice(0, 3).join(', ') + '…' : '';
  }
  // v2.34: one row for a product. Start: picture square, name, day, verdict on the right. History / favourites: dot, name, "day · 1 red", arrow.
  function productListItem(item, opts) {
    opts = opts || {};
    const v = verdictOf(item.code, item.verdict);
    const p = productBy(item.code) || item;
    const first = p.name ? '' : firstNames(p), name = p.name || first || t('ph.unnamed');
    const nm = el('strong', { text: name, class: first ? 'noname' : null });
    if (opts.start) {
      return el('li', { class: 'srow' },
        el('button', { class: 'open', type: 'button', onclick: () => openSaved(item.code), 'aria-label': name + ', ' + t('v.' + v.verdict) },
          thumbOf(p),
          el('span', { class: 'tx' }, nm),                                 // v3.40: the day is in History
          el('span', { class: 'vv v-' + v.verdict }, el('span', { class: 'dot ' + VERDICT_DOT[v.verdict], 'aria-hidden': 'true' }), el('span', { text: t('v.' + v.verdict) }))));
    }
    const extra = v.verdict === 'ok' ? '' : whyLine(v), br = p.brand && !LCDB.norm(name).includes(LCDB.norm(p.brand)) ? p.brand : '', sub = [br, extra].filter(Boolean).join(' · ');
    return el('li', { class: 'hrow' },
      el('span', { class: 'dot mk ' + VERDICT_DOT[v.verdict], 'aria-hidden': 'true', text: VMARK[v.verdict] || '?' }),
      thumbOf(p),                                   // v2.44: product photo
      el('button', { class: 'open', type: 'button', onclick: () => openSaved(item.code), 'aria-label': name + ', ' + t('v.' + v.verdict) },
        el('span', { class: 'nmr' }, nm, p.claude && p.claude.changed ? null : claudeTag(p, false)),
        sub || recallTag(item.code, false) || (p.claude && p.claude.changed) ? el('span', { class: 'sub' }, el('span', { class: 'st', text: sub }), recallTag(item.code, !!sub) || (p.claude && p.claude.changed ? claudeTag(p, !!sub) : null)) : null),
   // v2.82: the day is a heading above; v2.83: one line, the Claude mark stays
      opts.remove ? opts.remove : icon(ICON.chev, 'chev'));
  }

  function renderFavs() {
    const ul = $('favList');
    const list = state.favs.filter(c => state.products[c]);
    ul.replaceChildren(...list.map(code => {
      const p = state.products[code];
      return productListItem({ code }, {
        remove: el('button', {
          class: 'iconbtn', type: 'button', 'aria-label': t('favs.remove', { name: p.name || t('ph.unnamed') }),
          onclick: () => toggleFav(p)
        }, icon(ICON.close))
      });
    }));
    $('favEmpty').hidden = list.length > 0;
  }

  // v2.34: History B: three counters (tap = only that colour), search by name / brand, one list.
  const HIST_COUNT = [['avoid', 'g-red'], ['check', 'g-orange'], ['ok', 'g-green']];
  function renderHistory() {
    renderToCheckRow();
    // v2.85: "OK for you" (you said OK to every attention point) counts with "Clear"; the row keeps its blue dot and "1 accepted"
    const vs = state.history.map(h => { const v = verdictOf(h.code, h.verdict).verdict; return v === 'okyou' ? 'ok' : v; });
    if (state.histV && !vs.includes(state.histV)) state.histV = null;
    $('histCount').replaceChildren(...HIST_COUNT.map(([v, g]) => el('button', {
      type: 'button', class: 'hc ' + g, 'data-v': v, 'aria-pressed': String(state.histV === v && $('histFavs').hidden), 'aria-label': t('hist.c.' + v) + ': ' + vs.filter(x => x === v).length,
      onclick: () => { const off = state.histV === v && $('histFavs').hidden; setHistFilter('all'); state.histV = off ? null : v; renderHistory(); }
    }, el('i', { class: 'dot mk ' + g, 'aria-hidden': 'true', text: VMARK[v] }), el('b', { text: String(vs.filter(x => x === v).length) }), el('span', { text: t('hist.c.' + v) }))));
    $('favN').textContent = String(state.favs.filter(c => state.products[c]).length);
    $('tab-history').classList.toggle('none', !state.history.length && !state.favs.length);
    $('histFindBox').hidden = !state.history.length;
    const q = (state.histQ || '').trim().toLowerCase();
    const list = state.history.filter((h, i) => (!state.histV || vs[i] === state.histV) && (!q || [productBy(h.code) || h].some(p => ((p.name || '') + ' ' + (p.brand || '')).toLowerCase().includes(q))));
    // v2.82 (user 3 Dec, mockup "H3 on"): "Today", "Yesterday" … as small headings over the rows
    let lastDay = null;
    $('historyList').replaceChildren(...list.flatMap(h => {
      const day = fmtDay(h.time), row = productListItem(h, { time: h.time, remove: histRemoveBtn(h) });
      if (day === lastDay) return [row];
      lastDay = day;
      return [el('li', { class: 'hday', text: day }), row];
    }));
    $('histEdit').hidden = !state.history.length && !state.favs.length;
    setHistEdit(histEditing && !$('histEdit').hidden);
    $('historyEmpty').hidden = list.length > 0;
    $('historyEmpty').textContent = state.history.length ? t('hist.none') : t('hist.empty');
    $('clearHistory').hidden = state.history.length === 0;
    renderStart();
  }

  // v2.82 (user 3 Dec, mockup "H1 on": "no X on every row"): the ✕ marks and "Clear history" show only after "Edit"
  let histEditing = false;
  function setHistEdit(on) {
    histEditing = !!on;
    const tab = $('tab-history'), b = $('histEdit');
    if (tab) tab.classList.toggle('editing', histEditing);
    if (b) { b.setAttribute('aria-pressed', String(histEditing)); b.setAttribute('aria-label', t(histEditing ? 'hist.editDone' : 'hist.edit')); }
  }
  // v2.57 (user: "delete added or scanned items … without deleting the data for the databank"): ✕ takes the scan
  // out of History (and Recent) only. The product, its photo, your own reads and the "To check" data all stay,
  // also in the GitHub backup (backupData() keeps all products).
  function histRemoveBtn(h) {
    const p = productBy(h.code) || h, name = p.name || t('ph.unnamed');
    return el('button', { class: 'iconbtn', type: 'button', 'aria-label': t('hist.remove', { name }), onclick: () => {
      const at = state.history.indexOf(h);
      if (at < 0) return;
      state.history.splice(at, 1);
      store.set('history', state.history);
      renderHistory();
      toast(t(ghCfg() ? 'hist.removedGh' : 'hist.removed', { name }), { label: t('undo.btn'), run: () => {
        if (state.history.includes(h)) return;
        state.history.splice(Math.min(at, state.history.length), 0, h);
        store.set('history', state.history); renderHistory();
      } });
    } }, icon(ICON.close));
  }

  // v3.42 (mockup 4, user 17 Dec "Lists A · counts with words · search open · settings gear"): My lists has views: '' = the lists,
  // 'set' = Settings (the gear), and one screen per topic (Backup, Without internet, My words ...). Each is a step of the phone's Back.
  function listView(v) {
    const tab = $('tab-list'); if (!tab) return;
    v = v || ''; if (v && v !== 'set' && !$(v)) v = '';
    tab.dataset.view = v;
    tab.querySelectorAll('.lview').forEach(x => { x.hidden = x.dataset.v !== v; });
    $('listBar').hidden = !v; $('listHead').hidden = !!v;
    if (v) { const k = v === 'set' ? 'ls.set' : $(v).dataset.title; $('listBarT').dataset.t = k; $('listBarT').textContent = t(k); }
    if (v === 'packCard') { packInfo().then(renderPack); renderOffline(); }
    if (v === 'ghCard') renderGh();
    if (v === 'logFold') renderScanLog();
    if (v === 'avoidCard') renderAvoid();                                 // v3.42: which words are foods is known when the data is there
  }
  function openList(v) {
    const d = (history.state && history.state.tab === 'list' && history.state.d) || 0;
    pushState({ tab: 'list', lv: v, d: d + 1 }, '#list');
    listView(v); window.scrollTo({ top: 0 });
  }
  function listHome() {   // the tab "My lists" again: its steps are taken back
    const d = history.state && history.state.tab === 'list' && history.state.d;
    if (d) { try { history.go(-d); return; } catch (e) { /* at once */ } }
    listView(''); window.scrollTo({ top: 0 });
  }

  // v2.80 (user 3 Dec: "the main page on 1 page without scrolling up or down, keep the lists in the bottom"): the start screen
  // fits between the top bar and the tab bar. Only when it does not fit: less space in the tiles (.fit), then lower tiles
  // (not under 96 px), then the 3rd recent product goes (.fit2). A tall phone keeps the screen as it was.
  function fitStart() {
    const sc = $('scanner'), cards = sc && sc.querySelector('.startcards');
    if (!cards) return;
    sc.classList.remove('fit', 'fit2'); cards.style.removeProperty('--tile-h'); cards.style.removeProperty('--tile-fs');
    if (sc.hidden || currentTab !== 'scan' || sc.classList.contains('scanning') || sc.classList.contains('typing')) return;
    const main = sc.closest('main') || document.body, over = () => main.getBoundingClientRect().bottom + scrollY - innerHeight;
    // v2.95 (user 6 Dec: "make the initial start icons bigger than they are now … more like they were earlier"): the tiles keep
    // their full size; Recent shows fewer products first (3 -> 2 -> 1; "All" opens History), only then the tiles get smaller
    // v3.40 (user 17 Dec "recent 3"): the 3 products stay while the tiles have TILE_SOFT px or more (they were 157-160 px before)
    const rec = [...($('recentList') ? $('recentList').children : [])], TILE_SOFT = 150, TILE_MIN = 120;
    rec.forEach(r => { r.style.display = ''; });
    if (over() > 0) {
      const h0 = cards.firstElementChild.offsetHeight;
      sc.classList.add('fit');
      for (let n = Math.max(1, rec.length); n >= 1; n--) {
        rec.forEach((r, i) => { r.style.display = i < n ? '' : 'none'; });
        cards.style.removeProperty('--tile-h');
        // 2 rows of tiles share the rest: as high as before when there is room
        const h = Math.min(h0, Math.floor(cards.firstElementChild.offsetHeight - over() / 2));
        if (h < TILE_SOFT && n > 1) continue;
        cards.style.setProperty('--tile-h', Math.max(TILE_MIN, h) + 'px');
        break;
      }
      if (over() > 0.5) sc.classList.add('fit2');
    }
    // v2.81 (user 3 Dec, mockup "B · text up to 24px · inside 10px · icon 48px · centre on · middle on"): the tile text is
    // as big as fits, up to 24 px; the same size in all 4 tiles (a long name like "Barcode-Nummer eingeben" makes all smaller)
    const tiles = [...cards.children], cut = () => tiles.some(t => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1);
    for (let fs = 23; fs >= 14 && cut(); fs--) cards.style.setProperty('--tile-fs', fs + 'px');
  }
  let fitT = 0;
  const fitSoon = () => { cancelAnimationFrame(fitT); fitT = requestAnimationFrame(fitStart); };

  function renderStart() {
    const items = state.history.slice(0, 3);
    $('recent').hidden = !items.length;
    $('recentList').replaceChildren(...items.map(h => productListItem(h, { start: true, time: h.time })));
    // Backup note: everything personal lives only on this phone.
    const last = store.get('lastBackup', 0), later = store.get('backupLater', 0), now = Date.now(), g = ghCfg();
    // v2.44: with the GitHub backup the note shows only when it has not worked for 7 days
    const due = g ? now - (g.ok || g.at || 0) > 7 * 864e5 && now - later > 7 * 864e5
      : (state.history.length || state.avoid.length || state.favs.length) && now - last > 30 * 864e5 && now - later > 7 * 864e5;
    $('bkNote').hidden = !due;
    $('bkSave').textContent = t(g ? 'bk.open' : 'ls.save');
    if (due) $('bkTitle').textContent = g ? t('ls.ghFail', { days: Math.floor((now - (g.ok || g.at || 0)) / 864e5) }) : last ? t('ls.oldB', { days: Math.floor((now - last) / 864e5) }) : t('ls.no');
    $('bkLast').textContent = last && !g ? fmtDate(last) : '';
    fitSoon();
  }

  function openSaved(code) {
    hideDetail();
    if (currentTab !== 'scan') setTab('scan');   // v2.49: no extra "scan" step, so Back returns to History (or the start screen)
    const p = productBy(code);
    // v2.90 (user 5 Dec: "Spezi doesn't have a photo although we uploaded on OFF"): a product from our list opened from History /
    // Recent gets the Open Food Facts picture too (only a scan asked for it; Spezi was scanned before its photo was on OFF)
    if (p) { showProduct(p); if (p.source === 'own') ownPicture(p); }
    else lookup(code);
  }

  // ---------- Ingredient detail ----------
  let detailReturn = null;

  function openDetail(i, from) {
    const r = state.current && state.current.a.rows[i];
    if (r) openDetailRow(r, from);
  }

  function openDetailRow(r, from) {
    detailReturn = from || null;
    renderDetail(r);
    $('detail').hidden = false;
    $('detail').scrollTop = 0;
    document.documentElement.classList.add('noscroll');
    pushState(Object.assign({}, history.state || { tab: 'scan' }, { detail: 1 }));
    $('detailBack').focus();
  }

  function hideDetail() {
    if ($('detail').hidden) return;
    $('detail').hidden = true;
    document.documentElement.classList.remove('noscroll');
    if (detailReturn && document.body.contains(detailReturn)) detailReturn.focus();
    detailReturn = null;
  }

  function closeDetail() {
    if (history.state && history.state.detail) { try { history.back(); return; } catch (e) { /* fall through */ } }
    hideDetail();
  }

  function reasonBlock(rs) {
    const d = rs.details || {};
    const items = [];
    const add = (key, val) => { if (val) items.push(el('dt', { text: t(key) }), el('dd', {}, val)); };
    add('d.det.entry', d.entry);
    add('d.det.products', d.products);
    add('d.det.max', d.max);
    add('d.det.conditions', d.conditions);
    add('d.det.warning', d.warning);
    add('d.det.date', d.date);
    if (Array.isArray(d.expert) && d.expert.length) {
      add('d.det.expert', d.expert.map((u, k) => [k ? ', ' : '', link(u, 'SCCS ' + (k + 1))]).flat());
    }
    if (Array.isArray(d.status) && d.status.length) add('d.det.status', d.status.join(' · '));
    add('d.det.year', d.year);
    return el('div', { class: 'reason' },
      // v3.41: no level name before a note (level 'n'): "No concerns found: EFSA (2017): people … may take in more than the acceptable daily intake"
      el('p', {}, rs.lv === 'n' ? null : el('span', { class: 'lvl g-' + LEVEL_GROUP[rs.lv], text: levelName(rs.lv) + ': ' }), rs.text),
      rs.source ? el('p', { class: 'src' }, t('d.source') + ': ', rs.source.url ? link(rs.source.url, rs.source.label) : rs.source.label) : null,
      items.length ? el('dl', {}, items) : null
    );
  }

  function studiesLink(name) {
    const tpl = (META() && META().studySearch) || 'https://europepmc.org/search?query=%22{name}%22';
    return el('a', { class: 'btn btn-ghost', href: tpl.replace('{name}', encodeURIComponent(name)), target: '_blank', rel: 'noopener', text: t('d.studies') });
  }

  function badge(group, text) {
    return el('span', { class: 'badge g-' + group }, el('span', { class: 'dot g-' + group }), text);
  }

  function renderDetail(r) {
    const body = [];
    body.push(el('h2', { id: 'detailTitle', text: r.label }));
    if (r.fromSearch) body.push(el('p', { class: 'd-meta', text: (r.fromSearch ? t(r.kind === 'cosmetic' ? 'search.kindCos' : 'search.kindFood') : r.pos ? t('d.pos', { n: r.pos }) : t('d.posNone'))
      + (r.part ? ' · ' + t('d.part', { name: r.part }) : '') }));   // v2.85: the group it belongs to

    const top = !r.fromSearch && chipOf(r) ? chipOf(r)   // v3.41: the words of its row ("Allergen", "Above the EU limit"), not "No concerns found" on a blue allergen
      : r.why === 'mine' ? t('tag.mine') : r.why === 'allergen' ? t('tag.allergenYours')
      : r.why === 'fragrance' ? t('tag.fragranceAvoid') : r.why === 'vegan' ? t('chip.vegan') : r.why === 'use' ? t('chip.use')
      : r.ask ? t('chip.ask') : r.group === 'nodata' ? t('tile.nodata') : (r.recall || r.annex || r.liq) && r.sub ? r.sub.lvl.text : levelName(r.level);   // v2.72
    body.push(r.fromSearch ? badge(r.group, top) : el('div', { class: 'dbad' }, badge(r.group, top),   // v3.41: "Your allergen  #8"
      el('span', { class: 'd-meta', text: (r.pos ? '#' + r.pos : t('d.posNone')) + (r.part ? ' · ' + t('d.part', { name: r.part }) : '') })));

    // Personal reasons (your list, allergens, fragrance)
    const mineP = [];
    if (r.mine && dietOf(r.mine)) mineP.push(el('p', { text: inLang(dietOf(r.mine).hit) + (r.mine.term === r.label ? '' : ': ' + r.mine.term) }), dietOf(r.mine).carb ? el('p', { class: 'minor', text: ketoNote(dietOf(r.mine)) }) : '');   // v3.42
    else if (r.mine) mineP.push(el('p', { text: t('d.mineWhy', { term: r.mine.term }) }));
    if (r.fragAvoid) mineP.push(el('p', { text: t('d.fragranceWhy') }));
    if (r.useHit) mineP.push(el('p', { text: t('d.useWhy') }));
    if (r.vegan && state.vegan && r.vegan.no.length) mineP.push(el('p', { text: t('d.veganNo', { names: r.vegan.no.join(', ') }) }));
    if (r.vegan && state.vegan && r.vegan.maybe.length) mineP.push(el('p', { text: t('d.veganMaybe', { names: r.vegan.maybe.join(', ') }) }));
    if (mineP.length) body.push(el('div', { class: 'd-card' }, mineP));
    if (r.annex) body.push(el('div', { class: 'd-card' }, el('h3', { text: t('d.why') }),   // v2.72
      el('p', { text: t('annex.d.' + r.annex.id) }),
      el('p', { class: 'd-meta' }, t('d.asOnLabel') + ': ', el('em', { text: r.annex.name })),
      el('p', { class: 'minor' }, t('d.source') + ': ', link(ANNEX3_URL, t('annex.src', { part: r.annex.part })))));
    if (r.liq) body.push(el('div', { class: 'd-card' }, el('h3', { text: t('d.why') }),   // v2.80
      el('p', { text: t('liq.d') }),
      el('p', { class: 'd-meta' }, t('d.asOnLabel') + ': ', el('em', { text: r.liq.name })),
      el('p', { class: 'minor' }, t('d.source') + ': ', link(LIQ_URL, t('liq.src')))));
    if (r.recall) body.push(el('div', { class: 'd-card' }, el('h3', { text: t('d.why') }),   // v2.72
      el('p', { text: t(r.recall.fake ? 'recall.dFake' : 'recall.d') }),
      el('p', { class: 'd-meta', text: [fmtDate(Date.parse(r.recall.date)), r.recall.subst, r.recall.risks.map(k => t('recall.rt.' + k)).join(', ')].filter(Boolean).join(' · ') }),
      el('p', {}, link(SAFETY_GATE(r.recall.id), t('recall.open'))),
      el('p', { class: 'minor', text: t('recall.note') })));
    if (r.banCos) body.push(el('p', { class: 'minor', text: t('why.banCos') }));   // v3.41: the row of the answer opens this screen, not the list
    if (r.household && !r.det && r.src && (r.src.reasons || []).some(isCosRule)) body.push(el('p', { class: 'minor', text: t('hh.note') }));

    if (r.kind === 'cosmetic') {
      const tags = cosmeticTags(r);
      if (tags.length) body.push(el('ul', { class: 'd-tags' }, tags.map(x => el('li', { text: x }))));
      if (r.taught) body.push(taughtCard(r));
      else if (r.auto) body.push(autoCard(r));
      else if (r.ask && !r.fromSearch) body.push(askCard(r));
      else if (isUnknown(r) && !r.fromSearch) body.push(teachCard(r));
      if (r.found && !r.taught && !r.auto && niceName(r.src.name) !== cleanSeg(r.text)) {
        body.push(el('p', { class: 'd-meta' }, t('d.asOnLabel') + ': ', el('em', { text: r.text })));
      }
      if (r.src.functions && r.src.functions.length) {
        body.push(el('div', { class: 'd-card' }, el('h3', { text: t('d.functions') }), el('p', { text: r.src.functions.join(', ') })));
      }
      const reasons = r.src.reasons || [];
      const unk = isUnknown(r);
      body.push(el('div', { class: 'd-card' },
        el('h3', { text: t(unk ? 'd.knows' : 'd.why') }),
        unk ? el('p', { class: 'd-nothing', id: 'nothingLine' }, el('b', { text: t('d.nothing') }), ' ' + t('d.nodata')) : null,
        unk && misreadOf(r) ? el('p', { class: 'd-maybe', text: t('d.maybeShort', { name: niceName(misreadOf(r).inci) }) }) : null,
        reasons.length ? reasons.map(reasonBlock) : el('p', { text: r.found ? t('d.noReasons') : t('d.notFound') }),
        r.allergen && !r.tickedAllergen ? el('p', { class: 'minor', text: t('d.allergenNot') }) : null,
        reasons.some(x => x.details && (x.details.entry || x.details.conditions)) ? el('p', { class: 'minor', text: t('d.det.engOnly') }) : null
      ));
    } else if (r.kind === 'food') {
      if (cleanSeg(r.text) !== r.label) body.push(el('p', { class: 'd-meta' }, t('d.asOnLabel') + ': ', el('em', { text: r.text })));
      for (const a of r.additives) {
        const en = LCDB.checkFood(a.e, 'en').additives[0];
        body.push(el('div', { class: 'd-card' },
          el('h3', { text: cap(a.name) + ' (' + a.e + ')' }),
          r.additives.length > 1 || a.level !== r.level || r.why ? badge(LEVEL_GROUP[a.level], levelName(a.level)) : null,
          a.classes && a.classes.length ? el('p', {}, el('strong', { text: t('d.classes') + ': ' }), a.classes.join(', ')) : null,
          a.vegan ? el('p', { class: 'minor', text: t('d.vegan.' + a.vegan) }) : null,
          a.reasons.length ? a.reasons.map(reasonBlock) : el('p', { text: t('d.noReasons') }),
          el('div', { class: 'd-actions' }, studiesLink(en ? en.name : a.name))
        ));
      }
      for (const rule of r.rules) {
        body.push(el('div', { class: 'd-card' }, el('h3', { text: t('d.why') }), rule.reasons.map(reasonBlock)));
      }
      for (const al of r.allergens) {
        const ticked = state.allergens.food.includes(al.id);
        body.push(el('div', { class: 'd-card' },
          el('h3', { text: cap(al.name) }),
          el('p', { text: t('d.alg14') }),
          al.trace ? el('p', { text: t('d.traces') }) : null,
          ticked && r.why === 'allergen' ? null : el('p', { class: 'minor', text: t(ticked ? 'd.allergenTicked' : 'd.allergenNot') })   // the red label says it
        ));
      }
      if (!r.additives.length && !r.rules.length && !r.allergens.length && !r.mine) body.push(el('div', { class: 'd-card' }, el('p', { text: t('d.plain') })));
    }

    // Actions
    const acts = [];
    const studyName = r.kind === 'cosmetic' ? (r.found ? niceName(r.src.name) : cleanSeg(r.text)) : (r.kind === 'food' && !r.additives.length ? cleanSeg(r.text).replace(/\s*\(.*\)\s*/g, ' ').trim() : null);
    if (studyName) acts.push(studiesLink(studyName));
    if (r.kind !== 'extra') {
      const listName = r.kind === 'cosmetic' && r.found && r.src.name ? [niceName(r.src.name), cleanSeg(r.text)] : [cleanSeg(r.text).replace(/\s*\(.*\)\s*/g, ' ').trim()];
      const already = !!r.mine;
      acts.push(el('button', {
        class: 'btn btn-ghost', type: 'button', disabled: already,
        text: already ? t('d.onList') : t('d.addList'),
        onclick: e => {
          addAvoid([...new Set(listName.map(x => x.toLowerCase()))].join(', '));
          e.currentTarget.disabled = true;
          e.currentTarget.textContent = t('d.onList');
          e.currentTarget.className = 'btn btn-ghost';
        }
      }));
    }
    if (acts.length) body.push(el('div', { class: 'd-actions two' }, acts));
    // v2.39 "OK for me" (orange only), v3.41: here, one tap behind the row of the answer
    const own = state.current && state.current.a.rows.includes(r) ? state.current.p : null;
    if (own && r.group === 'orange') body.push(el('button', { class: 'btn btn-primary wide detok', type: 'button', id: 'detOk', text: t('qa.accept'), 'aria-label': t('qa.acceptAria', { name: rowTitle(r).title }),
      onclick: () => { closeDetail(); acceptRow(own, r, true); } }));

    $('detailBody').replaceChildren(...body.filter(Boolean));
    // v3.41: what the "why" of the answer said and this screen does not yet (a dose with its limit, a medicine filler's effect, the EU
    // directive): one line under the label
    if (!r.fromSearch) {
      const n = x => LCDB.norm(String(x || '')), has = n($('detailBody').textContent), skip = new Set((r.additives || []).map(x => n(x.e + ' ' + x.name)).concat((r.allergens || []).map(x => n(t('tag.foodAllergen', { name: cap(x.name) })))));
      const add = (r.sub ? r.sub.parts : [whyOf(r)]).filter(x => x && !skip.has(n(x)) && !has.includes(n(x)));
      if (add.length) $('detailBody').querySelector('.dbad').after(el('p', { class: 'd-why', id: 'detailWhy', text: add.join(' · ') }));
    }
  }

  // v2.33: "What the app read" (option B, 25 Nov): every name of the list as a tile. Orange "?" = unclear: tap it, then tap
  // the right name (cosmetics: saved on this phone like Teach; food: the text of this product is changed) or "Keep as read".
  // Grey dashed = text the app read on the photo but left out of the list: tap + to add it, tap again to take it out.
  const READ_GUESSES = 2, LEFT_MAX = 6;
  let readSel = null;                                       // { code, text } of the selected unclear tile
  const keptKey = r => teachKey(r.text);
  function isKept(p, r) { return (p.readKept || []).includes(keptKey(r)); }
  function foodGuesses(r) {
    if (r.kind !== 'food' || !r.pos || r.additives.length || r.rules.length || r.allergens.length) return null;
    if (LCDB.knownFood(r.text) || LCDB.knownFood(r.label) || hasAdditive(r.text) || classRestKnown(r.text)) return null;   // v2.94: an additive named twice (Schinken + Speck); v3.06: "class: known name"
    // v2.89: guessFood (OCR look-alikes, word by word, additive names; the guess keeps "(37 %)" and the label's letters)
    const g = LCDB.guessFood ? LCDB.guessFood(r.text, READ_GUESSES) : LCDB.closestFood(r.label, READ_GUESSES).map(x => (/^\p{Lu}/u.test(r.label) ? cap(x) : x));
    return g.length || r.garbled ? g : null;
  }
  function readItems(p, a) {
    return a.rows.filter(r => r.pos).map(r => {
      const fixed = (p.readFixed || []).find(f => f.to === r.text);
      if (r.kind === 'food') {
        const g = fixed || isKept(p, r) ? null : foodGuesses(r);
        // v2.94 (Spar Carbonara: "Natriumascorbat" in the Schinken and again in the Speck part): the product counts an additive once, on
        // its first row; the second row has none and showed orange ("not recognised"). It is known: hasAdditive checks the row itself.
        // v3.06: a class word + a known name ("антиоксидант: екстракт от розмарин") is known
        const st = fixed ? 'fixed' : g ? 'q' : r.additives.length || r.rules.length || r.allergens.length || LCDB.knownFood(r.text) || LCDB.knownFood(r.label) || hasAdditive(r.text) || classRestKnown(r.text) ? 'known' : 'none';
        return { r, state: st === 'none' && isKept(p, r) ? 'kept' : st, guesses: g || [], fixed };   // v2.89: "Keep as read" = checked by you
      }
      if (r.taught && r.taught.to) return { r, state: 'fixed' };
      if (isUnknown(r)) {
        if (isKept(p, r)) return { r, state: 'kept' };
        const no = (taughtFor(r.text) || {}).no;
        const g = (r.choices && r.choices.length ? r.choices : LCDB.guessCosmetic(r.text, READ_GUESSES + 1)).filter(n => n !== no).slice(0, READ_GUESSES);
        return { r, state: 'q', guesses: g };
      }
      return { r, state: r.found || r.fragrance ? 'known' : 'none' };
    });
  }
  function setText(p, text) {
    const old = p.ingredientsText;
    p.ingredientsText = text;
    p.texts = (p.texts || []).map(x => (x === old ? text : x));
  }
  function readChanged(p, msg) { saveProduct(p); settingsChanged(); if (msg) toast(msg); }
  // v3.32: where a name of the list stands in its text: the place where it is a whole name (a short name like "st" is also inside
  // "Roasted": "Take out" took the letters out of that word); else the first place, as before
  function nameAt(txt, s) {
    const first = txt.indexOf(s);
    for (let i = first; i >= 0; i = txt.indexOf(s, i + 1)) {
      const b = txt.slice(0, i).replace(/\s+$/, ''), a = txt.slice(i + s.length).replace(/^\s+/, '');
      if ((!b || /[,;:(\[•·]$/.test(b)) && (!a || /^[,;.)\]•·]/.test(a))) return i;
    }
    return first;
  }
  // v2.93 (user's tea: "Brombeerblätter* Rotbusch*. Kamille" typed as "Rotbusch, Kamille" became "Brombeerblätter* Rotbusch"):
  // a name the app read as its own name stays its own name after a change: a comma before it when the text had none
  const sepBefore = (txt, i) => { const b = txt.slice(0, i).replace(/\s+$/, ''); return /[*%)\]]$/.test(b) && /\s$/.test(txt.slice(0, i)) ? b + ', ' : txt.slice(0, i); };   // "Brombeerblätter* Rotbusch" -> "…*, Rotbusch"
  function readFix(p, it, to, quiet) {
    if (it.r.kind !== 'food') { if (quiet) teachQuiet(it.r.text, to); else teach(it.r.text, to); return; }
    const txt = p.ingredientsText || '', i = nameAt(txt, it.r.text);
    if (i < 0) return;
    setText(p, sepBefore(txt, i) + to + txt.slice(i + it.r.text.length));
    p.readFixed = (p.readFixed || []).concat({ from: it.r.text, to });
    if (!quiet) readChanged(p, t('toast.taught', { from: cleanSeg(it.r.text), to: cleanSeg(to) }));
  }
  function readUnfix(p, it) {
    const un = x => { const n = (p.fxLog || []).length; if (n) { p.fxLog = p.fxLog.filter(d => !(d.how === 'fix' && d.from === cleanSeg(x))); if (p.fxLog.length !== n) saveProduct(p); } };   // v2.91
    if (it.r.kind !== 'food') { un(it.r.text); untaught(it.r.text); return; }
    un(it.fixed.from);
    const f = it.fixed, txt = p.ingredientsText || '', i = txt.indexOf(f.to);
    if (i >= 0) setText(p, txt.slice(0, i) + f.from + txt.slice(i + f.to.length));
    p.readFixed = (p.readFixed || []).filter(x => x !== f);
    readSel = { code: p.code, text: f.from };
    readChanged(p);
  }
  function readKeep(p, it, quiet) {
    p.readKept = (p.readKept || []).concat(keptKey(it.r));
    readSel = null;
    if (!quiet) readChanged(p, t('read.keptToast', { name: cleanSeg(it.r.text) }));
  }
  // v2.38: a name goes back in before the "may contain" sentence (after it, it would count as a trace)
  function insertName(txt, piece) {
    const m = txt.search(TRACE_LINE);
    if (m > 0) {
      const head = txt.slice(0, m).replace(/[\s.,;]+$/, ''), tail = txt.slice(m);
      return head + ', ' + piece + '. ' + tail;
    }
    return txt.replace(/[\s.,;]+$/, '') + ', ' + piece;
  }
  // v3.06: a name you took out goes back at its place (no message: readAdd and the Undo of "Fix names" say what happened)
  function dropBack(p, piece) {
    const was = (p.readDropAt || {})[piece], txt0 = p.ingredientsText || '';
    if (was && was.at <= txt0.length) {                               // v2.47: at the same place as before
      const head = txt0.slice(0, was.at).replace(/[\s,;]+$/, ''), tail = txt0.slice(was.at).replace(/^[\s,;]+/, '');
      const glue = /[.!?:]$/.test(head) || !head ? ' ' : ', ';
      setText(p, (head + glue + piece + (tail ? (/^[.!?]/.test(tail) ? '' : ', ') + tail : '')).trim());
    } else setText(p, insertName(txt0, piece));
    if (p.readDropAt) { delete p.readDropAt[piece]; if (!Object.keys(p.readDropAt).length) delete p.readDropAt; }
    p.readDropped = p.readDropped.filter(x => x !== piece);
    if (p.fxLog) p.fxLog = p.fxLog.filter(d => !(d.how === 'drop' && d.from === piece));   // v2.91
  }
  function readAdd(p, piece) {
    if ((p.readDropped || []).includes(piece)) {                        // v2.38: a name you took out comes back
      dropBack(p, piece);
      readChanged(p, t('read.addedToast', { text: piece.length > 40 ? piece.slice(0, 38) + '…' : piece }));
      return;
    }
    const on = (p.readAdded || []).includes(piece), txt = p.ingredientsText || '';
    if (on) {
      const i = txt.lastIndexOf(', ' + piece);
      setText(p, i >= 0 ? txt.slice(0, i) + txt.slice(i + 2 + piece.length) : txt);
      p.readAdded = p.readAdded.filter(x => x !== piece);
    } else {
      setText(p, insertName(txt, piece));
      p.readAdded = (p.readAdded || []).concat(piece);
    }
    readChanged(p, t(on ? 'read.removedToast' : 'read.addedToast', { text: piece.length > 40 ? piece.slice(0, 38) + '…' : piece }));
  }
  // v2.38 (user 27 Nov): "letting it know it's ok, and the other ingredients it thinks are actually food description"
  function readDrop(p, it, quiet) {
    const txt = p.ingredientsText || '', s = it.r.text, i = nameAt(txt, s);
    if (i < 0) return;
    let a0 = i, b0 = i + s.length;
    const after = txt.slice(b0).match(/^\s*[,;]\s*/), before = txt.slice(0, a0).match(/\s*[,;:]\s*$/);
    if (after) b0 += after[0].length; else if (before) a0 -= before[0].length;
    const dot = /[.!?]\s*$/.test(s) && !after ? '.' : '';           // "захар, Изхвърляй правилно. Може да …": the sentence end stays
    setText(p, (txt.slice(0, a0) + dot + txt.slice(b0)).replace(/\s{2,}/g, ' '));
    p.readDropped = (p.readDropped || []).concat(cleanSeg(s));
    // v2.47: remember the place. Put back at the end, a "may contain" head came after its own list and the traces looked like ingredients.
    p.readDropAt = Object.assign({}, p.readDropAt, { [cleanSeg(s)]: { at: a0 } });
    readSel = null;
    if (!quiet) readChanged(p, t('read.droppedToast', { text: cleanSeg(s).length > 40 ? cleanSeg(s).slice(0, 38) + '…' : cleanSeg(s) }));
  }
  const readOpen = new Set();                                      // codes whose checked read you opened again
  // ---------- v2.79 (user 3 Dec: "I can't fix names, the only option is to remove them"): tap a name = fix it ----------
  let readPick = null, readEdit = false, readAll = null;              // the name you tapped {code, text}; its edit box; the whole-list box (code)
  // one-tap fixes the app sees: "SALE CAROTE" = 2 known names, "… (96,4%) OLIO …" = a name after a bracket, "SEDANO. ORIGINE…" = a name + a sentence
  const rawSeg = x => String(x || '').replace(/^[\s,;:.]+|[\s,;:]+$/g, '').replace(/\s+/g, ' ');   // the name as on the label (case kept)
  function smartFixes(text) {
    const out = [], s = rawSeg(text), has = x => x.replace(/[^\p{L}]/gu, '').length >= 3;
    let m = s.match(/^(.*?\))\s+(\p{L}.*)$/u);
    if (m && has(m[2]) && nameKnown(m[2])) out.push({ label: t('fix.split', { a: m[1], b: m[2] }), parts: [m[1], m[2]] });
    m = s.match(/^(.*\d\s?%)\s+(\p{Lu}.*)$/u);
    if (m && has(m[1]) && nameKnown(m[2])) out.push({ label: t('fix.split', { a: m[1], b: m[2] }), parts: [m[1], m[2]] });
    const w = s.split(/\s+/);
    if (!out.length && w.length >= 2 && w.length <= 6 && !LCDB.knownFood(s)) {
      for (let i = 1; i < w.length; i++) {
        const a = w.slice(0, i).join(' '), b = w.slice(i).join(' ');
        if (has(a) && has(b) && nameKnown(a) && nameKnown(b)) { out.push({ label: t('fix.split', { a, b }), parts: [a, b] }); break; }
      }
    }
    m = s.match(/^([^.]{2,60}?)\.\s+(\S.*)$/u);
    if (m && has(m[1]) && nameKnown(m[1])) out.push({ label: t('fix.keep', { a: m[1] }), keep: m[1], rest: m[2] });
    return out.slice(0, 2);
  }
  // put new text in place of one name of the list (a comma in the new text makes several names)
  function readReplace(p, it, text, msg, quiet) {
    const txt = p.ingredientsText || '', s = it.r.text, i = nameAt(txt, s);
    if (i < 0) return;
    const to = String(text || '').replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim();
    if (!to) { readPick = null; readEdit = false; readDrop(p, it, quiet); return; }
    const dot = /\.\s*$/.test(s) && !/[.!?]$/.test(to) && !/^\s*[,;]/.test(txt.slice(i + s.length)) ? '.' : '';   // the sentence end stays
    setText(p, sepBefore(txt, i) + to + dot + txt.slice(i + s.length));
    p.readEdited = (p.readEdited || []).concat({ from: cleanSeg(s), to });
    readPick = null; readEdit = false;
    if (!quiet) readChanged(p, msg);
  }
  function fixPanel(p, it) {
    const name = rawSeg(it.r.text).replace(/\.$/, ''), fixes = smartFixes(it.r.text);
    const kids = [el('p', { class: 'rd-lab', text: t('fix.lab', { name: name.length > 60 ? name.slice(0, 58) + '…' : name }) })];
    fixes.forEach((f, k) => kids.push(el('button', { class: 'btn btn-primary', type: 'button', id: 'fixSmart' + k, text: f.label, onclick: () => {
      if (f.parts) readReplace(p, it, f.parts.join(', '), t('fix.splitDone', { n: f.parts.length }));
      else {
        p.readDropped = (p.readDropped || []).concat(f.rest.replace(/[\s.]+$/, '') + '.');
        readReplace(p, it, f.keep, t('fix.kept', { a: f.keep }));
      }
    } })));
    if (readEdit) {
      const inp = el('input', { class: 'fixinput', id: 'fixInput', type: 'text', value: name, 'aria-label': t('fix.edit') });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('fixSave').click(); } });
      kids.push(inp, el('div', { class: 'rd-two' },
        el('button', { class: 'btn btn-primary', type: 'button', id: 'fixSave', text: t('fix.save'), onclick: () => {
          const v = inp.value.trim();
          readReplace(p, it, v, v.includes(',') ? t('fix.savedN', { n: v.split(',').filter(x => x.trim()).length }) : t('fix.saved'));
        } }),
        el('button', { class: 'btn btn-ghost', type: 'button', id: 'fixCancel', text: t('fix.cancel'), onclick: () => { readEdit = false; renderResult(p); } })));
      setTimeout(() => { try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ } }, 0);
    } else kids.push(el('button', { class: 'btn btn-ghost', type: 'button', id: 'fixEdit', text: t('fix.edit'), onclick: () => { readEdit = true; renderResult(p); } }));
    kids.push(el('button', { class: 'linkbtn', type: 'button', id: 'fixDrop', text: t('read.notIng'), onclick: () => { readPick = null; readEdit = false; readDrop(p, it); } }));
    return el('div', { class: 'rd-panel fixpanel', id: 'fixPanel' }, ...kids);
  }
  // the whole list as text: one name per line (commas at the line ends stay; a new line without a comma is a new name)
  const topLines = txt => { let d = 0, out = ''; for (const c of txt) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d = Math.max(0, d - 1); out += c === ' ' && d === 0 && out.endsWith(',') ? '\n' : c; } return out; };
  function allPanel(p) {
    const ta = el('textarea', { class: 'fixall', id: 'fixAllText', rows: '10', 'aria-label': t('fix.editAll') });
    ta.value = topLines(p.ingredientsText || '');
    return el('div', { class: 'rd-panel fixpanel', id: 'fixAll' },
      el('p', { class: 'rd-lab', text: t('fix.allLab') }), ta,
      el('div', { class: 'rd-two' },
        el('button', { class: 'btn btn-primary', type: 'button', id: 'fixAllSave', text: t('fix.save'), onclick: () => {
          const lines = ta.value.split('\n').map(x => x.trim()).filter(Boolean);
          const text = lines.map((x, i) => (i < lines.length - 1 && !/[,;:]$/.test(x) ? x + ',' : x)).join(' ');
          readAll = null; readPick = null;
          if (text !== (p.ingredientsText || '')) { setText(p, text); p.readEdited = (p.readEdited || []).concat({ all: true }); readChanged(p, t('fix.allSaved')); }
          else renderResult(p);
        } }),
        el('button', { class: 'btn btn-ghost', type: 'button', id: 'fixAllCancel', text: t('fix.cancel'), onclick: () => { readAll = null; renderResult(p); } })));
  }
  // ---------- v2.92 (user 5 Dec: "Highlight on the photo is a good idea"; picked mockup A "Frames on the photo"): ----------
  // every name of the list gets a frame on the photo it was read from: green = known, orange = to check (a tap goes to its card
  // in "Fix N names"), grey = kept as read. Text with no frame was not taken into the list: you check by looking, not reading.
  // The word boxes stay with the photos on this phone ("lc-photos"). The language the reader used and the word that told it are
  // on top, with "Change" (reads the photos again in that language).
  const LANG_NATIVE = { eng: 'English', deu: 'Deutsch', bul: 'Български', hun: 'Magyar', ces: 'Čeština', slk: 'Slovenčina', slv: 'Slovenščina' };
  const fwN = s => LCDB.norm(String(s || '')).replace(/ /g, '');
  function lev2(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < low) low = cur[j]; }
      if (low > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const tokOk = (a, b) => { if (!a || !b) return false; if (a === b) return true; const m = a.length >= 9 ? 2 : a.length >= 4 ? 1 : 0; return m > 0 && lev2(a, b, m) <= m; };
  // the words (indices into W) of one name, from word "from" on: the first word may be 60 words on, 2 words may be skipped between
  function matchName(tokens, W, from) {
    const n = W.length;
    const at = (ti, j) => {
      const a = tokens[ti];
      if (j >= n || !W[j]) return 0;
      if (tokOk(a, W[j])) return 1;
      if (j + 1 < n && W[j].length >= 2 && a.startsWith(W[j].slice(0, 2)) && tokOk(a, W[j] + W[j + 1])) return 2;   // a word broken at the line end
      return 0;
    };
    for (let st = from; st < Math.min(n, from + 60); st++) {
      const u = at(0, st);
      if (!u) continue;
      const idx = []; for (let q = 0; q < u; q++) idx.push(st + q);
      let j = st + u, hit = 1;
      for (let ti = 1; ti < tokens.length; ti++) {
        for (let sk = 0; sk <= 2; sk++) { const v = at(ti, j + sk); if (v) { for (let q = 0; q < v; q++) idx.push(j + sk + q); j += sk + v; hit++; break; } }
      }
      if (hit >= Math.ceil(tokens.length * 0.6)) return idx;
    }
    return null;
  }
  // one frame per line of a name (a name can go on over a line end)
  function lineRects(ws) {
    const out = [];
    for (const w of ws.slice().sort((a, b) => a[2] - b[2] || a[1] - b[1])) {
      const cy = w[2] + w[4] / 2, r = out.find(o => Math.abs(o.cy - cy) < Math.max(o.h, w[4]) * 0.6);
      if (r) { const x1 = Math.max(r.x + r.w, w[1] + w[3]), y1 = Math.max(r.y + r.h, w[2] + w[4]); r.x = Math.min(r.x, w[1]); r.y = Math.min(r.y, w[2]); r.w = x1 - r.x; r.h = y1 - r.y; }
      else out.push({ x: w[1], y: w[2], w: w[3], h: w[4], cy });
    }
    return out;
  }
  // the name as it was READ (before a fix), for finding it on the photo
  function readText(p, it) {
    if (it.fixed && it.fixed.from) return it.fixed.from;
    const ed = (p.readEdited || []).find(e => e.to && (e.to === it.r.text || e.to === cleanSeg(it.r.text)));
    return ed ? ed.from : it.r.text;
  }
  function photoFrames(p, items, rec) {
    const photos = [];
    rec.list.forEach((src, i) => {
      const words = rec.boxes && rec.boxes[i];
      if (!words || !words.length) return;
      const W = words.map(w => fwN(w[0])), used = new Set(), frames = [];
      let from = 0;
      items.forEach((it, k) => {
        const tokens = String(readText(p, it)).split(/[^\p{L}\p{N}]+/u).map(fwN).filter(x => x.length >= 2).slice(0, 8);
        if (!tokens.length) return;
        let idx = matchName(tokens, W, from);
        if (!idx && (tokens.length >= 2 || tokens[0].length >= 5)) idx = matchName(tokens, W, 0);
        // v3.06: the list can start after 60 words (a label in 3 languages, BiH / BG / GR): until the first name is found, look further on
        if (!idx && !frames.length && (tokens.length >= 2 || tokens[0].length >= 4)) for (let st = 55; st < W.length && !idx; st += 55) idx = matchName(tokens, W, st);
        // v3.21 (user 10 Dec, muesli: "3.5 % sour cherries freeze-dried" had no photo strip on Fix names): the photo has "freeze-dried" as one
        // word, the name was cut into "freeze" + "dried" (2 of 4 words found). Not found: the name's words with the hyphen kept
        const whole = String(readText(p, it)).split(/[^\p{L}\p{N}-]+/u).map(fwN).filter(x => x.length >= 2).slice(0, 8);
        if (!idx && whole.join() !== tokens.join() && whole.length) { idx = matchName(whole, W, from); if (!idx && (whole.length >= 2 || whole[0].length >= 5)) idx = matchName(whole, W, 0); }
        if (!idx || idx.some(j => used.has(j))) return;
        const nx = Math.max(...idx) + 1;   // "(37" + "%)," : the bit with no letters right after the name goes in its frame
        if (nx < W.length && !W[nx] && !used.has(nx) && /[%)\]]/.test(words[nx][0]) && /[%(\[]/.test(readText(p, it))) idx.push(nx);
        idx.forEach(j => used.add(j));
        from = Math.max(from, Math.max(...idx) + 1);
        frames.push({ k, it, rects: lineRects(idx.map(j => words[j])) });
      });
      if (frames.length) photos.push({ src, words, frames });
    });
    return photos;
  }
  // v3.09: the name as the list shows it (the chip's text), for the label on the whole photo
  const readLabel = it => it.state === 'fixed' && it.fixed ? cleanSeg(it.fixed.to) : unkState(it) || it.state === 'kept' ? cleanSeg(it.r.text) : (it.r.label || cleanSeg(it.r.text));
  function photoPanel(p, items) {
    const box = el('div', { class: 'rdphoto', id: 'rdPhoto', hidden: true });
    const build = rec => {
      if (!rec || !rec.list || !rec.boxes) return false;
      const photos = photoFrames(p, items, rec);
      if (!photos.length) return false;
      const kids = [];
      const lang = p.read && p.read.lang;
      if (lang && LANG_NATIVE[lang]) {   // the language the reader used; the select is the "Change"
        const sel = el('select', { class: 'phsel', id: 'phLangSel', 'aria-label': t('ph.langAria') },
          el('option', { value: 'auto', text: t('ph.auto') }), ...OCR_ALL.map(c => el('option', { value: c, text: LANG_NATIVE[c] })));
        sel.value = lang;
        sel.addEventListener('change', () => { if (sel.value !== lang || sel.value === 'auto') rereadAs(p, sel.value); });
        kids.push(el('div', { class: 'phstrip' }, sel));
      }
      const pc = v => (Math.round(v * 10000) / 100) + '%';
      for (const ph of photos) {
        // v3.09 (UX walk point 1): only the list the app used. The word that told the language can sit in another language's
        // list ("Sastav" in the Bosnian list above the BG list): with it in the crop, half the photo was the other list.
        const xs = ph.frames.flatMap(f => f.rects);
        let x0 = Math.min(...xs.map(r => r.x)), y0 = Math.min(...xs.map(r => r.y)), x1 = Math.max(...xs.map(r => r.x + r.w)), y1 = Math.max(...xs.map(r => r.y + r.h));
        // the words between the first and the last name stay in view (text not taken shows with no frame)
        const mx = 0.03, my = Math.max(0.03, (y1 - y0) * 0.06);
        x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(1, x1 + mx); y1 = Math.min(1, y1 + my);
        const bw = x1 - x0, bh = y1 - y0;
        const wrap = el('div', { class: 'phwrap zoom', role: 'button', tabindex: '0', 'aria-label': t('fxs.wholeAria') });   // v3.09: a tap = the whole photo
        const img = el('img', { alt: t('ph.alt'), src: ph.src });
        img.style.width = pc(1 / bw); img.style.left = pc(-x0 / bw); img.style.top = pc(-y0 / bh);
        img.addEventListener('load', () => { wrap.style.aspectRatio = String((bw * img.naturalWidth) / Math.max(1, bh * img.naturalHeight)); img.style.height = pc(1 / bh); });
        wrap.append(img);
        const at = (e, r, pad) => { e.style.left = pc((r.x - pad - x0) / bw); e.style.top = pc((r.y - pad - y0) / bh); e.style.width = pc((r.w + 2 * pad) / bw); e.style.height = pc((r.h + 2 * pad) / bh); };
        for (const f of ph.frames) {
          const st = f.it.state, cls = unkState(f.it) ? 'q' : st === 'kept' ? 'kept' : 'ok', name = cleanSeg(f.it.fixed ? f.it.fixed.to : f.it.r.text);
          if (cls === 'ok') {   // v3.09 (user's line "E marker"): the middle 60 % of each box, so it never reaches the next line
            f.rects.forEach(r => { const m = el('span', { class: 'phm', 'aria-hidden': 'true' }); at(m, { x: r.x, y: r.y + r.h * 0.2, w: r.w, h: r.h * 0.6 }, 0); wrap.append(m); });
            continue;
          }
          f.rects.forEach((r, j) => {
            const fr = el(cls === 'q' ? 'button' : 'span', { class: 'phf ' + cls, type: cls === 'q' ? 'button' : null, 'aria-label': cls === 'q' ? t('ph.checkAria', { name }) : null, 'aria-hidden': cls === 'q' ? null : 'true',
              onclick: cls === 'q' ? () => { if (doubtOf(p, f.it) && !okedBy(p)) { openFix(p, f.it); return; } readPick = { code: p.code, text: f.it.r.text }; readEdit = false; renderResult(p); setTimeout(() => { const x = $('rdX'); if (x) x.scrollIntoView({ block: 'nearest', behavior: smooth() }); }, 0); } : null });   // v3.06
            at(fr, r, 0.006);
            if (j) fr.classList.add('more');
            wrap.append(fr);
          });
        }
        const names = ph.frames.map(f => ({ rects: f.rects, label: readLabel(f.it), q: unkState(f.it) ? 1 : 0, kept: f.it.state === 'kept', i: items.indexOf(f.it) + 1 }));
        const open = e => { if (e && e.target.closest && e.target.closest('.phf.q')) return; openPhotoView(ph.src, [], { names, n: items.length }); };
        wrap.addEventListener('click', open);
        wrap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
        kids.push(el('div', { class: 'phbx' }, el('div', { class: 'phbox' }, wrap),
          el('span', { class: 'fxs-zoom', 'aria-hidden': 'true', text: '⤢' })));
      }
      if (p.read && p.read.cross && p.read.cross.langs.length) kids.push(el('p', { class: 'phcross', id: 'phCross' }, '✓ ' + t('ph.cross', { langs: p.read.cross.langs.map(langName).join(', ') })));   // v2.94
      if (rec.off) kids.push(el('p', { class: 'phcross', id: 'phOff' }, t('ph.offPhoto')));   // v2.94: CC BY-SA credit of the photo
      box.replaceChildren(...kids);
      box.hidden = false;
      return true;
    };
    const show = () => { const c = box.closest('#readCard'); if (c) c.classList.add('hasph'); };
    if (photoRecNow.has(p.code)) { if (build(photoRecNow.get(p.code))) box.dataset.on = '1'; }   // known: no flicker after each tap
    else getPhotoRec(p.code).then(rec => rec || (p.read && p.read.off ? offPhotoRec(p) : null))   // v2.94: or the Open Food Facts photo
      .then(rec => { if (box.isConnected && build(rec)) show(); }).catch(() => { /* no photo store */ });
    return box;
  }
  // v2.92: "Change": read the saved photos again in another language (or Auto)
  function dataBlob(u) {
    const [h, d] = String(u).split(',');
    const bin = atob(d || ''), a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new Blob([a], { type: (h.match(/data:([^;]+)/) || [])[1] || 'image/jpeg' });
  }
  async function rereadAs(p, lang) {
    const rec = await getPhotoRec(p.code);
    if (!rec || !rec.list || !rec.list.length || ocrBusy || partsBusy) return;
    const files = rec.list.map((u, i) => new File([dataBlob(u)], 'photo' + (i + 1) + '.jpg', { type: 'image/jpeg' }));
    toast(t('ph.again', { lang: LANG_NATIVE[lang] || t('ph.auto') }));
    openLabel(p);
    ocrOnce = lang === 'auto' || OCR_ALL.includes(lang) ? lang : 'auto';
    renderOcrLang();
    try {
      if (files.length > 1) { await openCam(false, files); await readParts(); }
      else { clearParts(); addPart(files[0], null, null, null, true); partsList[0].phone = true; await readParts(); }   // v3.30: the reading screen (the finder sets the box first)
    } finally { ocrOnce = null; renderOcrLang(); }
  }
  // ---------- v3.03 (user 7 Dec, mockup "B · crops on · ask 1-photo on · fold sure on · 1-photo #5B8DEF · crop 55px"): a list read from
  // 2+ photos (alignMerge marks): a check card brings only the doubtful names, one at a time: the photos read 2 different names, only
  // 1 photo read it, or the app does not know it. It shows the spot from each photo and big buttons. The names the photos agree on are
  // folded into one green line ("Show list" opens the list and the photos as before). A list from 1 photo shows the card as before.
  const RQ_H = 55;                                          // crop height (px)
  const rqLater = new Map();                                // code -> keys put back with "Later"
  const readListOpen = new Set();                           // codes whose folded list you opened
  const mkKey = s => crossKey(s) || String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const marksOn = p => !!(p && p.read && p.read.marks && p.read.marks.m && p.read.marks.m.length);
  function photoMark(p, it) {
    if (!marksOn(p)) return null;
    const k = mkKey(readText(p, it));
    return k ? p.read.marks.m.find(m => mkKey(m.n) === k) || null : null;
  }
  const isSure = (p, it) => (p.readSure || []).includes(mkKey(readText(p, it)));
  function doubtOf(p, it) {                                 // what the check card asks: 'dis' | 'one' | 'unk' | ''
    if (it.state === 'fixed' || it.state === 'kept') return '';
    if (unkState(it)) return 'unk';
    if (!marksOn(p) || isSure(p, it) || readText(p, it) !== it.r.text) return '';   // checked by you, or changed by you
    const mk = photoMark(p, it);
    return mk && (mk.st === 'dis' || mk.st === 'one') ? mk.st : '';
  }
  const photoNo = (M, f) => (M.ph.every(x => x >= 0) ? M.ph[f] + 1 : f + 1);
  function rqSure(p, it) {
    p.readSure = (p.readSure || []).concat(mkKey(readText(p, it)));
    readPick = null; readEdit = false;
    readChanged(p, t('rq.sureToast', { name: cleanSeg(readText(p, it)) }));
  }
  function rqPick(p, it, reading) {                         // the reading of one photo: the name stays, or it becomes that reading
    if (mkKey(reading) === mkKey(it.r.text)) { rqSure(p, it); return; }
    readPick = null; fxSave(p, it, { to: reading, typed: true });
  }
  // one strip of a photo, RQ_H px high, the name in the middle (orange frame); no rect = the photo did not read it there
  function rqCrop(src, rect, cap) {
    const strip = el('div', { class: 'rq-img' + (rect ? '' : ' none') });
    if (rect) {
      const img = el('img', { alt: '', src }), fr = rect.gap ? null : el('span', { class: 'rq-f', 'aria-hidden': 'true' });
      const place = () => {
        const W = strip.clientWidth || 160, nw = img.naturalWidth, nh = img.naturalHeight;
        if (!nw || !nh) return;
        const sc = RQ_H / (Math.max(rect.h * 1.9, 0.015) * nh), cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
        Object.assign(img.style, { width: nw * sc + 'px', height: nh * sc + 'px', left: W / 2 - cx * nw * sc + 'px', top: RQ_H / 2 - cy * nh * sc + 'px' });
        if (fr) Object.assign(fr.style, { width: rect.w * nw * sc + 6 + 'px', height: rect.h * nh * sc + 6 + 'px', left: W / 2 - (rect.w * nw * sc) / 2 - 3 + 'px', top: RQ_H / 2 - (rect.h * nh * sc) / 2 - 3 + 'px' });
      };
      img.addEventListener('load', () => requestAnimationFrame(place));
      strip.append(img); if (fr) strip.append(fr);
    }
    return el('div', { class: 'rq-c' }, strip, el('small', { text: cap }));
  }
  function rqCrops(p, it, mk) {
    const box = el('div', { class: 'rq-crops', id: 'rqCrops', hidden: true });
    const toks = s => String(s || '').split(/[^\p{L}\p{N}]+/u).map(fwN).filter(v => v.length >= 2).slice(0, 8);
    const build = rec => {
      if (!rec || !rec.list || !rec.boxes) return;
      const M = p.read && p.read.marks, plan = [];
      if (mk && M) M.ph.forEach((pi, f) => { if (pi >= 0 && rec.list[pi]) plan.push({ pi, no: photoNo(M, f), reading: mk.r[f], anchor: mk.a ? mk.a[f] : null }); });
      else rec.list.forEach((_, pi) => plan.push({ pi, no: pi + 1, reading: readText(p, it), only: true }));
      const kids = [];
      for (const x of plan) {
        if (kids.length >= 3) break;
        const words = rec.boxes[x.pi];
        if (!words || !words.length) continue;
        const W = words.map(w => fwN(w[0]));
        let rect = null;
        if (x.reading) { const idx = matchName(toks(x.reading), W, 0); if (idx) rect = lineRects(idx.map(j => words[j]))[0]; }
        if (!rect && !x.reading && x.anchor) {                 // not read on this photo: the spot right after the name before it
          const idx = matchName(toks(x.anchor), W, 0);
          if (idx) { const rs = lineRects(idx.map(j => words[j])), r = rs[rs.length - 1]; rect = { x: r.x + r.w, y: r.y, w: Math.max(0.02, Math.min(0.2, 1 - r.x - r.w)), h: r.h, gap: true }; }
        }
        if (x.only && !rect) continue;
        kids.push(rqCrop(rec.list[x.pi], rect, x.reading ? t('rq.photoRead', { i: x.no, t: cleanSeg(x.reading) }) : t('rq.notRead', { i: x.no })));
      }
      if (kids.length) { box.replaceChildren(...kids); box.hidden = false; }
    };
    if (photoRecNow.has(p.code)) build(photoRecNow.get(p.code));
    else getPhotoRec(p.code).then(build);
    return box;
  }
  // the choices for one doubtful name: in the check card (big buttons) or under its name in the list
  function rqBody(p, it, kind, big) {
    if (readEdit && readPick && readPick.code === p.code && readPick.text === it.r.text && !!readPick.card === big) return [rdChoices(p, it)];   // "Type it"
    const mk = photoMark(p, it), M = p.read && p.read.marks, name = cleanSeg(readText(p, it)), opts = [];
    let why = t('rq.whyUnk');
    if (kind === 'dis' && mk) {
      why = t('rq.whyDis');
      const seen = new Set();
      mk.r.forEach((r, f) => { if (!r || seen.has(mkKey(r))) return; seen.add(mkKey(r)); opts.push({ label: cleanSeg(r), sub: t('rq.readBy', { i: photoNo(M, f) }), go: () => rqPick(p, it, r) }); });
    } else if (kind === 'one' && mk) {
      const f = mk.r.findIndex(Boolean);
      why = t('rq.whyOne', { i: photoNo(M, Math.max(0, f)) });
      opts.push({ label: t('rq.right', { name }), sub: t('rq.readBy', { i: photoNo(M, Math.max(0, f)) }), go: () => rqSure(p, it) });
    } else unkOpts(p, it).slice(0, 2).forEach(o => opts.push({ label: o.label, sub: o.guess ? t('rq.known') : '', go: o.go }));
    const btns = big
      ? el('div', { class: 'rq-big' }, ...opts.map((o, j) => el('button', { type: 'button', class: 'btn rq-opt' + (j === 0 ? ' best' : ''), id: 'rqOpt' + j, onclick: o.go },
        el('span', { text: o.label }), o.sub ? el('small', { text: o.sub }) : null)))
      : el('div', { class: 'rx-row' }, ...opts.map((o, j) => el('button', { type: 'button', class: 'fx-opt' + (j === 0 ? ' best' : ''), id: 'rdOpt' + j, text: o.label, onclick: o.go })));
    const more = el('div', { class: 'rx-row' },
      el('button', { type: 'button', class: 'fx-opt', id: big ? 'rqType' : 'rdType', text: '✎ ' + t('rd.type'), onclick: () => { readPick = { code: p.code, text: it.r.text, card: big }; readEdit = true; renderResult(p); } }),
      el('button', { type: 'button', class: 'fx-opt', id: big ? 'rqDrop' : 'rdDrop', text: t('read.notIng'), onclick: () => { readPick = null; fxSave(p, it, { drop: true }); } }),
      kind === 'unk' ? el('button', { type: 'button', class: 'rx-lnk mut', id: big ? 'rqKeep' : 'rdKeep', text: t('read.keep'), onclick: () => { readPick = null; fxSave(p, it, { keep: true }); } }) : null,
      big ? el('button', { type: 'button', class: 'rx-lnk mut', id: 'rqLater', text: t('rq.later'), onclick: () => { const k = mkKey(readText(p, it)), l = (rqLater.get(p.code) || []).filter(x => x !== k); rqLater.set(p.code, l.concat(k)); renderResult(p); } })
        : el('button', { type: 'button', class: 'rx-lnk mut', id: 'rdClose', text: t('rd.close'), onclick: () => { readPick = null; readEdit = false; renderResult(p); } }));
    return [el('p', { class: 'rx-read' }, why), rqCrops(p, it, mk), opts.length ? btns : null, more];
  }
  function rqCard(p, items, todo) {
    const later = rqLater.get(p.code) || [], lk = it => later.indexOf(mkKey(readText(p, it)));
    const cur = todo.slice().sort((a, b) => lk(a) - lk(b))[0], kind = doubtOf(p, cur);
    const asked = items.filter(it => { const mk = photoMark(p, it); return doubtOf(p, it) || (mk && (mk.st === 'dis' || mk.st === 'one')) || it.state === 'fixed' || it.state === 'kept'; }).length;
    const n = Math.max(asked, todo.length), i = n - todo.length + 1;
    return el('div', { class: 'rq', id: 'rqCard' },
      el('div', { class: 'rq-head' }, el('b', { text: t(kind === 'dis' ? 'rq.qDis' : kind === 'one' ? 'rq.qOne' : 'rq.qUnk') }), el('small', { text: t('rq.of', { i, n }) })),
      ...rqBody(p, cur, kind, true));
  }
  function readCard(p, a) {
    const items = readItems(p, a);
    if (!items.length) return null;
    const q = items.filter(x => x.state === 'q');
    const left0 = (p.readLeft || []).slice(0, LEFT_MAX);
    const left = (p.readDropped || []).concat(left0.filter(x => !(p.readDropped || []).includes(x)), (p.readAdded || []).filter(x => !left0.includes(x)));
    rdOwner = { code: p.code, map: editOwners(p, items) };
    const mm = marksOn(p);                 // v3.03: a list from 2+ photos: the check card
    const todo = items.filter(it => doubtOf(p, it));   // v2.89: every name to fix ("Fix N names" list: unclear + not in the data); v3.03: + photos disagree / 1 photo
    if (p.source !== 'label' && !todo.length) return null;
    // v2.38: a read you marked as correct is one line (open it again with "Покажи")
    if ((p.readOk || p.claude) && !q.length && !readOpen.has(p.code)) {
      return el('div', { class: 'readB ok', id: 'readCard' },
        el('div', { class: 'rd-top' }, el('span', { class: 'rd-badge', text: '✓' }), el('b', { text: t(p.claude && !p.readOk ? 'read.okClaude' : 'read.okDone') }),
          el('button', { class: 'linkbtn', type: 'button', id: 'readShow', text: t('read.show'), onclick: () => { readOpen.add(p.code); renderResult(p); } })));
    }
    const n = k => items.filter(x => x.state === k).length;
    // v2.93 (user 5 Dec: "it bundled 2 names in 1 … I could only edit one, not add another"; "remove everything unnecessary, I want
    // the input and the end clear result"; "I dont know what I edited, what is right now"; picked mockup A "one list, fix it in
    // place", photo on): the photo = what was read; the chips = the list the app uses, in label order. Orange = to check: a tap
    // opens what was read + the choices right there ("Split: Rotbusch · Kamille" first). ✎ = changed by you: a tap shows
    // "was → now" + Undo. "+ Add a name" at the end. No legend, no second list.
    const picked = readPick && readPick.code === p.code && !readPick.card ? items.find(x => x.r.text === readPick.text) || null : null;
    const phBox = p.source === 'label' && p.read && p.read.photo ? photoPanel(p, items) : null;   // v2.92: frames on the photo
    const chip = it => {
      const r = it.r, ch = rdChange(p, it), q = unkState(it), dq = mm ? doubtOf(p, it) : '', mk = dq === 'dis' ? photoMark(p, it) : null;
      let label = it.state === 'fixed' && it.fixed ? cleanSeg(it.fixed.to) : q || it.state === 'kept' ? cleanSeg(r.text) : (r.label || cleanSeg(r.text));
      if (mk) label = [...new Map(mk.r.filter(Boolean).map(x => [mkKey(x), cleanSeg(x)])).values()].join(' / ');   // v3.03: "Reismehl / Maismehl"
      const on = picked === it;
      const cls = 'chip' + (q || dq === 'dis' ? ' q' : '') + (dq === 'one' ? ' one' : '') + (it.state === 'kept' ? ' none kept' : '') + (ch ? ' chg' : '') + (on ? ' open' : '');
      return el('button', { class: cls, type: 'button', 'aria-expanded': String(on), 'aria-label': q ? t('ph.checkAria', { name: label }) : ch ? t(ch.by === 'auto' ? 'rd.pickAria' : ch.by === 'you' ? 'rd.youAria' : ch.by ? 'rd.chgAutoAria' : 'rd.chgAria', { name: label }) : t('read.fixAria', { name: label }),
        onclick: () => { if (doubtOf(p, it) && !okedBy(p)) { openFix(p, it); return; } readPick = on ? null : { code: p.code, text: r.text }; readEdit = false; readAll = null; renderResult(p); } },   // v3.06
        label, r.auto ? el('small', { class: 'chip-auto', text: ' ·' + t('read.auto') }) : null,
        dq === 'one' || dq === 'dis' ? el('small', { class: 'chip-mk', text: t(dq === 'one' ? 'rq.mkOne' : 'rq.mkDis') }) : null);
    };
    const kids = [];
    items.forEach(it => {
      kids.push(chip(it));
      if (it !== picked || (readPick && readPick.card)) return;
      const dq = mm ? doubtOf(p, it) : '';
      kids.push(dq ? el('div', { class: 'rx', id: 'rdX' }, ...rqBody(p, it, dq, false)) : rdChoices(p, it));   // v3.03
    });
    kids.push(el('button', { class: 'rd-addchip', type: 'button', id: 'rdAdd', 'aria-expanded': String(readAddOpen === p.code), text: '+ ' + t('rd.add'),
      onclick: () => { readAddOpen = readAddOpen === p.code ? null : p.code; readPick = null; renderResult(p); } }));
    if (readAddOpen === p.code) kids.push(rdAddBox(p));
    const leftOn = readLeftOpen.has(p.code);
    const listOn = !mm || readListOpen.has(p.code) || readAll === p.code, sure = items.length - todo.length;   // v3.03: folded list
    if (items.length) rdLast.set(p.code, items[items.length - 1].r.text);
    return el('div', { class: 'readB' + (todo.length ? ' flag' : '') + (phBox && phBox.dataset.on ? ' hasph' : ''), id: 'readCard' },
      mm ? (todo.length && !okedBy(p) ? el('button', { class: 'btn btn-ghost hot rq-go', type: 'button', id: 'rqFix', onclick: () => openFix(p) }, icon(ICON.pen), el('span', { class: 'grow', text: tn('step.fix', todo.length) }), icon(ICON.chev, 'chev')) : null) : null,   // v3.06: the check card is the fix screen
      mm && !listOn ? el('div', { class: 'rq-fold', id: 'rqFold' }, el('b', { text: '✓ ' + t(sure === 1 ? 'read.names1' : 'read.namesN', { n: sure }) }),
        el('span', { text: todo.length ? t(p.read.marks.ph.length > 2 ? 'rq.agreeN' : 'rq.agree2') : t('rq.allOk') }),
        el('button', { type: 'button', class: 'linkbtn', id: 'rqShow', 'aria-expanded': 'false', text: t('rq.show'), onclick: () => { readListOpen.add(p.code); renderResult(p); } })) : null,
      listOn ? phBox : null,
      listOn && readAll === p.code ? allPanel(p) : null,
      !listOn || readAll === p.code ? null : el('div', { class: 'rd-chips', id: 'readChips' }, ...kids),
      listOn && readAll !== p.code ? el('div', { class: 'rd-foot' },
        p.ingredientsText ? el('button', { type: 'button', class: 'linkbtn', id: 'fixAllLink', text: t('fix.editAll'), onclick: () => { readAll = p.code; readPick = null; readEdit = false; renderResult(p); } }) : el('span'),
        left.length ? el('button', { type: 'button', class: 'linkbtn mut', id: 'leftBtn', 'aria-expanded': String(leftOn), text: (leftOn ? '▾ ' : '+ ') + tn('rd.left', left.length),
          onclick: () => { if (leftOn) readLeftOpen.delete(p.code); else readLeftOpen.add(p.code); renderResult(p); } }) : null) : null,
      listOn && left.length && leftOn ? el('p', { class: 'rd-lab', text: t('read.leftLab') }) : null,
      listOn && left.length && leftOn ? el('div', { class: 'rd-chips', id: 'readLeft' }, ...left.map(piece => el('button', {
        class: 'chip left' + ((p.readAdded || []).includes(piece) ? ' added' : ''), type: 'button', 'aria-pressed': String((p.readAdded || []).includes(piece)), onclick: () => readAdd(p, piece) }, piece))) : null,
      mm && listOn && readAll !== p.code ? el('button', { type: 'button', class: 'linkbtn', id: 'rqFoldBtn', 'aria-expanded': 'true', text: t('rq.fold'), onclick: () => { readListOpen.delete(p.code); readPick = null; renderResult(p); } }) : null,
      !q.length && p.source === 'label' && okedBy(p) ? el('p', { class: 'rd-done', id: 'rdOked', text: '✓ ' + t(p.claude && !p.readOk ? 'read.okClaude' : 'read.okDone') })   // v3.41: checked already
        : !q.length && p.source === 'label' ? el('button', { class: 'btn btn-primary rd-ok', type: 'button', id: 'readOkBtn', text: '✓ ' + t('read.ok'),
        onclick: () => { p.readOk = Date.now(); readOpen.delete(p.code); closeRead(p); readChanged(p, t('read.okToast')); } }) : null);   // v3.41: then the answer
  }
  let readAddOpen = null;                                   // v2.93: the code whose "+ Add a name" box is open
  const rdLast = new Map();                                 // v2.93: code -> the text of the last name of the list (a new name goes after it)
  const readLeftOpen = new Set();                           // v2.93: codes whose "bits not taken" are open
  // v2.94 (Carbonara: "Maltodextrin Zucker" split into 2 names; the later "Zucker" of the Speck part showed ✎ too): each change
  // belongs to the names it made, in a row in list order, not to every name with the same text
  let rdOwner = null;
  function editOwners(p, items) {
    const m = new Map(), nm = it => cleanSeg(it.r.text);
    for (const e of p.readEdited || []) {
      if (!e.to) continue;
      const names = String(e.to).split(/\s*,\s*/).map(cleanSeg);
      let hit = false;
      for (let i = 0; i + names.length <= items.length && !hit; i++) {
        if (names.every((x, j) => nm(items[i + j]) === x && !m.has(items[i + j]))) { names.forEach((_, j) => m.set(items[i + j], e)); hit = true; }
      }
      if (!hit) { const it = items.find(x => !m.has(x) && names.includes(nm(x))); if (it) m.set(it, e); }
    }
    return m;
  }
  // v2.93: what you changed on this name: { from, to, undo }
  function rdChange(p, it) {
    const r = it.r, name = cleanSeg(r.text);
    if (it.state === 'fixed' && it.fixed) return { from: cleanSeg(it.fixed.from), to: cleanSeg(it.fixed.to), undo: () => readUnfix(p, it) };
    if (it.state === 'fixed' && r.taught) return { from: name, to: r.taught.to, undo: () => readUnfix(p, it) };
    if (it.state === 'kept') return { from: name, to: t('rd.keptAs'), by: (p.readKeptYou || []).includes(keptKey(r)) ? 'you' : undefined, undo: () => { p.readKept = (p.readKept || []).filter(k => k !== keptKey(r)); if (p.readKeptYou) p.readKeptYou = p.readKeptYou.filter(k => k !== keptKey(r)); if (p.fxLog) p.fxLog = p.fxLog.filter(d => !(d.how === 'keep' && d.from === name)); readChanged(p, t('fx.undone', { name })); } };
    const e = rdOwner && rdOwner.code === p.code ? rdOwner.map.get(it) : (p.readEdited || []).find(x => String(x.to).split(/\s*,\s*/).map(cleanSeg).includes(name));
    if (e) return { from: e.from, to: e.to, by: e.by, undo: () => {
      const txt = p.ingredientsText || '', i = txt.indexOf(e.to);
      if (i >= 0) setText(p, txt.slice(0, i) + e.from + txt.slice(i + e.to.length));
      p.readEdited = p.readEdited.filter(x => x !== e);
      if (p.fxLog) p.fxLog = p.fxLog.filter(d => d.from !== e.from);
      readChanged(p, t('fx.undone', { name: e.from }));
    } };
    const add = (p.readAdded || []).find(x => cleanSeg(x) === name);
    if (add) return { from: '', to: add, added: true, undo: () => readAdd(p, add) };
    if (marksOn(p) && isSure(p, it)) return { from: name, to: t('rq.sureAs'), undo: () => { const k = mkKey(readText(p, it)); p.readSure = (p.readSure || []).filter(x => x !== k); readChanged(p, t('fx.undone', { name })); } };   // v3.03
    return null;
  }
  // v2.93: the choices under a name you tapped: what was read, then split / guesses, then type it · not an ingredient · keep
  // v3.03: the one-tap fixes of a name the app does not know (split, only X, guesses); also used by the check card
  function unkOpts(p, it) {
    const opts = [], r = it.r;
    for (const f of smartFixes(r.text)) {   // two names in one ("Rotbusch*. Kamille"): split first
      if (f.parts) { const parts = f.parts.map(x => x.replace(/[\s.]+$/, '')); opts.push({ label: t('rd.split', { a: parts.map(x => x.replace(/\*+$/, '')).join(' · ') }), go: () => { readPick = null; if (it.r.kind === 'food' && teachFood(it.r.text, { to: parts.join(', ') })) { store.set('taught', state.taught); renderTaught(); } readReplace(p, it, parts.join(', '), t('fix.splitDone', { n: parts.length })); } }); }   // v3.25: a split is learned too
      else opts.push({ label: t('rd.only', { a: String(f.keep).replace(/[*.]+$/, '') }), go: () => { readPick = null; p.readDropped = (p.readDropped || []).concat(f.rest.replace(/[\s.]+$/, '') + '.'); readReplace(p, it, f.keep, t('fix.kept', { a: f.keep })); } });
    }
    (it.guesses || []).forEach(g => opts.push({ label: fxLabel(it, g), guess: true, go: () => { readPick = null; fxSave(p, it, { to: g }); } }));
    return opts;
  }
  function rdChoices(p, it) {
    const r = it.r, name = rawSeg(r.text).replace(/\.$/, ''), ch = rdChange(p, it), close = () => { readPick = null; readEdit = false; renderResult(p); };
    const read = el('p', { class: 'rx-read' }, t('rd.read') + ' ', el('b', { text: '“' + (ch && !ch.added ? ch.from : name) + '”' }));
    if (ch) {
      if (ch.added) read.replaceChildren(t('rd.addedBy') + ' ', el('b', { text: ch.to }));
      else read.append(' → ' + t('rd.now') + ' ', el('b', { text: String(ch.to).split(/\s*,\s*/).map(cleanSeg).join(', ') }));
      if (ch.by) read.append(' · ' + (ch.by === 'auto' ? t('rd.byAuto') : ch.by === 'you' ? t('rd.byYou') : t('rd.byList', { lang: langName(ch.by) })));   // v2.94; v2.96: auto; v3.25: you
      return el('div', { class: 'rx', id: 'rdX' }, read, el('div', { class: 'rx-row' },
        el('button', { type: 'button', class: 'fx-opt', id: 'rdUndo', text: '↶ ' + t('fx.undo'), onclick: () => { readPick = null; ch.undo(); } }),
        el('button', { type: 'button', class: 'rx-lnk mut', id: 'rdClose', text: t('rd.close'), onclick: close })));
    }
    if (readEdit) {
      const inp = el('input', { class: 'fixinput', id: 'fxInput', type: 'text', value: name.replace(/\*+/g, '').trim(), 'aria-label': t('fx.typeLab'), autocomplete: 'off', spellcheck: 'false' });
      const list = el('div', { class: 'fx-sugs', id: 'fxSugs' });
      const use = val => { const x = String(val || '').trim(); if (!x) return; fxSave(p, it, { to: x, typed: true }); };
      const fill = () => {
        const v = inp.value.split(',').pop().trim();
        const sug = v.length >= 2 && !inp.value.includes(',') ? LCDB.suggestNames(v, r.kind === 'food' ? 'food' : r.kind, 4, LANG) : [];
        list.replaceChildren(...sug.map((x, j) => el('button', { type: 'button', class: 'fx-sug', id: 'fxSug' + j, text: x.name, onclick: () => use(x.name) })));
      };
      inp.addEventListener('input', fill);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); use(inp.value); } });
      fill();
      setTimeout(() => { try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ } }, 0);
      return el('div', { class: 'rx', id: 'rdX' }, el('p', { class: 'rx-read' }, t('rd.read') + ' ', el('b', { text: '“' + name + '”' }), ' · ' + t('rd.typeHint')), inp, list,
        el('div', { class: 'rx-row' }, el('button', { type: 'button', class: 'fx-opt best', id: 'fxUse', text: t('fx.use'), onclick: () => use(inp.value) }),
          el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxCancel', text: t('fix.cancel'), onclick: () => { readEdit = false; renderResult(p); } })));
    }
    const opts = unkOpts(p, it);
    const q = unkState(it);
    return el('div', { class: 'rx', id: 'rdX' }, read,
      opts.length ? el('div', { class: 'rx-row', role: 'group', 'aria-label': t('fx.optsAria', { name }) }, ...opts.map((o, j) => el('button', { type: 'button', class: 'fx-opt' + (j === 0 ? ' best' : ''), id: 'rdOpt' + j, text: o.label, onclick: o.go }))) : null,
      el('div', { class: 'rx-row' },
        el('button', { type: 'button', class: 'rx-lnk', id: 'rdType', text: '✎ ' + t('rd.type'), onclick: () => { readEdit = true; renderResult(p); } }),
        el('button', { type: 'button', class: 'rx-lnk mut', id: 'rdDrop', text: t('read.notIng'), onclick: () => { readPick = null; fxSave(p, it, { drop: true }); } }),
        q ? el('button', { type: 'button', class: 'rx-lnk mut', id: 'rdKeep', text: t('read.keep'), onclick: () => { readPick = null; fxSave(p, it, { keep: true }); } }) : null));
  }
  function rdAddBox(p) {
    const inp = el('input', { class: 'fixinput', id: 'rdAddInput', type: 'text', placeholder: t('rd.addPh'), 'aria-label': t('rd.add'), autocomplete: 'off', spellcheck: 'false' });
    const go = () => {
      const v = inp.value.split(',').map(x => x.trim()).filter(Boolean);
      if (!v.length) return;
      readAddOpen = null;
      let txt = p.ingredientsText || '';
      const last = (rdLast.get(p.code) || '').trim(), i = last ? txt.lastIndexOf(last) : -1;
      let end = i >= 0 ? i + last.length : txt.length;
      while (end > 0 && /[\s.]/.test(txt[end - 1])) end--;                     // "Anis." -> "Anis, Kamille."
      const add = v.filter(x => !(p.readAdded || []).includes(x));
      if (!add.length) { renderResult(p); return; }
      txt = txt.slice(0, end) + ', ' + add.join(', ') + txt.slice(end);
      setText(p, txt);
      p.readAdded = (p.readAdded || []).concat(add);
      readChanged(p, t('read.addedToast', { text: add.join(', ') }));
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    setTimeout(() => { try { inp.focus(); } catch (e) { /* ignore */ } }, 0);
    return el('div', { class: 'rx', id: 'rdAddBox' }, el('p', { class: 'rx-read', text: t('rd.addHint') }), inp,
      el('div', { class: 'rx-row' }, el('button', { type: 'button', class: 'fx-opt best', id: 'rdAddGo', text: t('rd.addBtn'), onclick: go }),
        el('button', { type: 'button', class: 'rx-lnk mut', text: t('fix.cancel'), onclick: () => { readAddOpen = null; renderResult(p); } })));
  }
  // ---------- v2.89 (user 5 Dec, mockup C "All at once" + "give the option to edit it, sometimes the suggestions are wrong"):
  // "Fix N names": every name the app does not know, each with its closest names, "Keep as read", "Not an ingredient" and
  // "✎ Edit" (type the whole name, with suggestions).
  // v2.91 (user 5 Dec: "I tried to fix 1 then another but the old name stuck … I need visual confirmation that the name I just
  // changed stays the way I changed it … when I exit mid change I see 2 names changed and 4 left"; mockup 2): every tap is saved
  // at once; the changed names stay in the list as "✓ saved" rows; the head says "2 changed · 4 left" (kept on the product).
  const fxLabel = (it, g) => (it.r.kind === 'food' ? cleanSeg(g) : niceName(g));
  function fxDo(p, it, v) {                                        // one change, not saved yet; returns the "done" row
    const from = cleanSeg(it.r.text);
    if (v.drop) readDrop(p, it, true);
    else if (v.keep) readKeep(p, it, true);
    else if (v.typed) readReplace(p, it, v.to, null, true);        // your own text: a comma makes several names
    else readFix(p, it, v.to, true);
    const row = { from, how: v.drop ? 'drop' : v.keep ? 'keep' : 'fix', to: v.drop || v.keep ? '' : v.typed ? String(v.to).trim() : fxLabel(it, v.to) };
    if (it.r.kind === 'food' && !v.drop) row.taught = teachFood(it.r.text, v.keep ? { keep: true } : { to: v.typed ? String(v.to).replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim() : v.to });   // v3.25
    p.fxLog = (p.fxLog || []).concat(row).slice(-60);
    return row;
  }
  function fxAfter(p, taught, msg) {
    scanFixed(p);   // v3.27: scan log
    readSel = null; readPick = null; readEdit = false;
    if (taught) { store.set('taught', state.taught); renderTaught(); }
    readChanged(p, msg);
  }
  function fxSave(p, it, v) {
    const row = fxDo(p, it, v);
    fxAfter(p, (!v.drop && !v.keep && !v.typed && it.r.kind !== 'food') || !!row.taught,
      t(row.how === 'drop' ? 'fx.savedDrop' : row.how === 'keep' ? 'fx.savedKeep' : 'fx.saved', { from: row.from, to: row.to }));
  }

  // ---------- v3.06 (UX walk 7 Dec, points 5-7; user's mockup choice "B · strip 84px · next by itself on · rare under More on · green OK
  // names off · to-check #F2B544"): "Fix N names" opens its own screen for EVERY list with names to fix (also after 1 photo; before, the
  // card with the photo spot came only for 2+ photos). One name at a time: the spot on the photo (84 px; a tap shows the whole photo,
  // pinch to zoom), "Is it this name?", the ready-made choices FIRST (a stray "2" or "з" left out, a split at a class word, the app's
  // guesses, the best typing suggestion), then "✎ Type it", "More…" (Not an ingredient, Keep as read), "Later". After a choice:
  // "Saved: “was” → now · Undo" and the next name comes by itself; at the end "All names checked", the changes with Undo and
  // "See the result". A list from 2+ photos keeps its readings and marks inside the same screen.
  const FX_H = 84;                                          // strip height (px)
  let fixOn = null;                                         // { code, done: [change], later: [key], cur: key, typing, more }
  let fixToList = false;                                    // "See all N names": the result opens at "What the app read"
  const fxKey = (p, it) => mkKey(readText(p, it));
  function fixQueue(p, items) {
    if (!fixOn || okedBy(p)) return [];
    const done = new Set(fixOn.done.map(d => d.key)), lk = it => fixOn.later.indexOf(fxKey(p, it));
    return items.map((it, i) => [it, i]).filter(([it]) => (doubtOf(p, it) || (fixOn.also || []).includes(fxKey(p, it))) && !done.has(fxKey(p, it)))
      .sort((a, b) => lk(a[0]) - lk(b[0]) || a[1] - b[1]).map(x => x[0]);
  }
  function openFix(p, it) {
    if (!fixOn || fixOn.code !== p.code) fixOn = { code: p.code, done: [], later: [], cur: null, typing: false, more: false };
    fixOn.cur = it ? fxKey(p, it) : null; fixOn.typing = false; fixOn.more = false;
    readPick = null; readEdit = false; readAddOpen = null;
    try { history.pushState(Object.assign({}, history.state || {}, { fix: 1 }), ''); } catch (e) { /* ignore */ }
    renderResult(p);
    window.scrollTo({ top: 0 });
  }
  function closeFix(p, toList) {
    if (toList) fixToList = true;
    if (history.state && history.state.fix) { try { history.back(); return; } catch (e) { /* fall through */ } }
    fixOn = null;
    renderResult(p);
    if (fixToList) { fixToList = false; openRead(p); }
  }
  function fixScreen(p, a) {
    const items = readItems(p, a), q = fixQueue(p, items);
    const bar = el('div', { class: 'appbar' }, el('button', { class: 'iconbtn panel-back round', id: 'fixBack', type: 'button', 'aria-label': t('d.back'), onclick: () => closeFix(p) }, icon(ICON.back)),
      el('h2', { text: t('fxs.title') }));
    rdOwner = { code: p.code, map: editOwners(p, items) };
    const it = (fixOn.cur && q.find(x => fxKey(p, x) === fixOn.cur)) || q[0] || null;
    if (!it) { fixOn.cur = null; return [bar, fixEnd(p, items)]; }
    fixOn.cur = fxKey(p, it);
    const nd = fixOn.done.length, n = nd + q.length, kind = doubtOf(p, it), mk = photoMark(p, it), M = p.read && p.read.marks;
    // v3.21 (user 10 Dec: the counter stayed "name 1 of 2" after "Later"): the names you put off count as seen: "name 2 of 2"
    const seen = q.filter(x => x !== it && fixOn.later.includes(fxKey(p, x))).length, at = Math.min(n - 1, nd + seen);
    const dots = el('div', { class: 'fxs-dots', id: 'fxsDots', role: 'img', 'aria-label': t('fxs.of', { i: at + 1, n }) },   // v3.41: the dots say "name 1 of 2"
      ...Array.from({ length: n }, (_, j) => el('i', { class: j < nd ? 'ok' : j === at ? 'on' : null })));
    const ch = rdChange(p, it), raw = rawSeg(it.r.text).replace(/\.$/, '');
    const read = el('p', { class: 'fxs-read', id: 'fxsRead' });
    if ((kind === 'dis' || kind === 'one') && mk) read.append(kind === 'dis' ? t('rq.whyDis') : t('rq.whyOne', { i: photoNo(M, Math.max(0, mk.r.findIndex(Boolean))) }));
    else if (ch && !ch.added) read.append(t('rd.read') + ' ', el('b', { text: '“' + ch.from + '”' }), ' → ' + t('rd.now') + ' ', el('b', { text: String(ch.to).split(/\s*,\s*/).map(cleanSeg).join(', ') }));
    else read.append(el('b', { text: '“' + raw + '”' }));
    const head = el('div', { class: 'fxs-head' }, el('p', { class: 'fxs-q', id: 'fxsQ', text: t(kind === 'dis' ? 'rq.qDis' : kind === 'one' ? 'rq.qOne' : 'rq.qUnk') }), read);
    return [bar, el('div', { class: 'fxs', id: 'fixScreen' }, dots, fixStrips(p, items, it, mk), head,
      ...(fixOn.typing ? fixType(p, it) : fixChoices(p, it, kind, mk)),
      fixOn.more && !fixOn.typing ? el('button', { type: 'button', class: 'linkbtn fxs-all', id: 'fxsAll', text: t('fxs.all', { n: items.length }), onclick: () => closeFix(p, true) }) : null)];
  }
  function fixChoices(p, it, kind, mk) {
    const M = p.read && p.read.marks, name = cleanSeg(readText(p, it)), opts = [];
    if (kind === 'dis' && mk) {
      const seen = new Set();
      mk.r.forEach((r, f) => { if (!r || seen.has(mkKey(r))) return; seen.add(mkKey(r)); opts.push({ label: cleanSeg(r), sub: t('rq.readBy', { i: photoNo(M, f) }), to: cleanSeg(r), run: () => rqPick(p, it, r), typed: [r] }); });
    } else if (kind === 'one' && mk) {
      const f = Math.max(0, mk.r.findIndex(Boolean));
      opts.push({ label: t('rq.right', { name }), sub: t('rq.readBy', { i: photoNo(M, f) }), to: t('rq.sureAs'), run: () => rqSure(p, it) });
    } else readyFixes(p, it).forEach(o => opts.push(o));
    const big = opts.slice(0, 3).map((o, j) => el('button', { type: 'button', class: 'fxs-best' + (j ? '' : ' best'), id: 'rdOpt' + j, onclick: () => fixGo(p, it, o.to, o.run, o.typed) },
      el('span', { text: o.label }), o.sub && o.sub !== t('rq.known') ? el('small', { text: o.sub }) : null));   // v3.41: a known name is the normal case
    const rare = [el('button', { type: 'button', class: 'fx-opt', id: 'rdDrop', text: t('read.notIng'), onclick: () => fixGo(p, it, t('fxs.out'), () => fxSave(p, it, { drop: true })) }),
      kind === 'unk' ? el('button', { type: 'button', class: 'fx-opt', id: 'rdKeep', text: t('read.keep'), onclick: () => fixGo(p, it, t('rd.keptAs'), () => fxSave(p, it, { keep: true })) }) : null];
    return [big.length ? el('div', { class: 'fxs-opts', role: 'group', 'aria-label': t('fx.optsAria', { name }) }, ...big) : null,
      el('div', { class: 'fxs-row' },
        el('button', { type: 'button', class: 'fx-opt' + (big.length ? '' : ' best'), id: 'rdType', text: '✎ ' + t('rd.type'), onclick: () => { fixOn.typing = true; renderResult(p); } }),
        ...(fixOn.more ? rare : [el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxsMore', 'aria-expanded': 'false', text: t('fxs.more'), onclick: () => { fixOn.more = true; renderResult(p); } })]),
        el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxsLater', text: t('rq.later'), onclick: () => fixLater(p, it) }))];
  }
  function fixType(p, it) {
    const r = it.r, name = rawSeg(r.text).replace(/\.$/, '');
    const inp = el('input', { class: 'fixinput fxs-in', id: 'fxInput', type: 'text', value: name.replace(/\*+/g, '').trim(), 'aria-label': t('fx.typeLab'), autocomplete: 'off', spellcheck: 'false' });
    const list = el('div', { class: 'fxs-sugs', id: 'fxSugs' });
    const use = val => {
      const x = String(val || '').trim();
      if (!x) return;
      const names = x.split(',').map(s => s.trim()).filter(Boolean);
      fixGo(p, it, names.map(cleanSeg).join(' · '), () => fxSave(p, it, { to: x, typed: true }), names);
    };
    const fill = () => {
      const v = inp.value.split(',').pop().trim();
      const sug = v.length >= 2 && !inp.value.includes(',') ? LCDB.suggestNames(v, r.kind === 'food' ? 'food' : r.kind, 4, LANG) : [];
      list.replaceChildren(...sug.map((x, j) => el('button', { type: 'button', class: 'fxs-sug', id: 'fxSug' + j, text: x.name, onclick: () => use(x.name) })));
    };
    inp.addEventListener('input', fill);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); use(inp.value); } });
    fill();
    setTimeout(() => { try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ } }, 0);
    return [inp, el('p', { class: 'fxs-hint', text: cap(t('rd.typeHint')) }), list,
      el('div', { class: 'fxs-row' }, el('button', { type: 'button', class: 'btn btn-primary fxs-use', id: 'fxUse', text: t('fx.use'), onclick: () => use(inp.value) }),
        el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxCancel', text: t('fix.cancel'), onclick: () => { fixOn.typing = false; renderResult(p); } }))];
  }
  function fixLater(p, it) {
    const k = fxKey(p, it);
    fixOn.later = fixOn.later.filter(x => x !== k).concat(k);
    const q = fixQueue(p, readItems(p, state.current && state.current.p === p ? state.current.a : analyze(p))), nx = q.find(x => fxKey(p, x) !== k);
    fixOn.cur = nx ? fxKey(p, nx) : k; fixOn.typing = false; fixOn.more = false;
    renderResult(p);
  }
  // one choice: saved at once (the existing save of each kind), then "Saved: … · Undo" and the next name
  function fixGo(p, it, to, run, typed) {
    const key = fxKey(p, it), from = cleanSeg(readText(p, it)), before = fixSnap(p);
    fixOn.typing = false; fixOn.more = false; fixOn.cur = null;
    run();
    if (typed && typed.length) fixKeepTyped(p, typed);
    const rec = Object.assign(fixDiff(p, before), { key, from, to: String(to || '') });
    const changed = rec.textBefore !== rec.textAfter || FX_FIELDS.some(f => rec[f].length) || rec.dropAt.length || Object.keys(rec.taught).length;
    if (changed && fixOn && fixOn.code === p.code) fixOn.done.push(rec);
    renderResult(p);
    window.scrollTo({ top: 0 });
    const short = x => (x.length > 34 ? x.slice(0, 32).trim() + '…' : x);
    if (changed) toast(t('fxs.saved', { from: short(from), to: short(rec.to) }), { label: t('fx.undo'), run: () => fixUndo(p, rec) });
  }
  // a name you typed (or a reading you chose) that the app does not know yet: it is the name on the label, so "checked by you"
  function fixKeepTyped(p, names) {
    const want = new Set(names.map(x => cleanSeg(x).toLowerCase()));
    let n = 0;
    for (const it of readItems(p, analyze(p))) if (unkState(it) && want.has(cleanSeg(it.r.text).toLowerCase())) { readKeep(p, it, true); n++; }
    if (n) readChanged(p);
  }
  // what one choice changed (new entries only), so each change can be undone by itself, also later from the end list
  const FX_FIELDS = ['readFixed', 'readEdited', 'readDropped', 'readKept', 'readSure', 'fxLog', 'roKeep'];   // v3.32: + roKeep
  function fixSnap(p) {
    const s = { text: p.ingredientsText, taught: Object.assign({}, state.taught), dropAt: Object.keys(p.readDropAt || {}) };
    FX_FIELDS.forEach(f => { s[f] = (p[f] || []).slice(); });
    return s;
  }
  const fxAdded = (a0, a1) => { const m = new Map(); a0.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return (a1 || []).filter(x => { const c = m.get(x) || 0; if (c) { m.set(x, c - 1); return false; } return true; }); };
  function fixDiff(p, s) {
    const d = { textBefore: s.text, textAfter: p.ingredientsText, taught: {} };
    FX_FIELDS.forEach(f => { d[f] = fxAdded(s[f], p[f]); });
    d.dropAt = Object.keys(p.readDropAt || {}).filter(k => !s.dropAt.includes(k));
    for (const k of new Set(Object.keys(state.taught).concat(Object.keys(s.taught)))) if (state.taught[k] !== s.taught[k]) d.taught[k] = s.taught[k];   // the value before
    return d;
  }
  function fixUndo(p, d) {
    const txt0 = p.ingredientsText || '';
    let txt = txt0;
    const back = txt === d.textAfter;                       // nothing changed since: the text as it was
    if (back) txt = d.textBefore || '';
    else {
      for (const e of d.readEdited.slice().reverse()) if (e.to) { const i = txt.indexOf(e.to); if (i >= 0) txt = txt.slice(0, i) + e.from + txt.slice(i + e.to.length); }
      for (const f of d.readFixed.slice().reverse()) { const i = txt.indexOf(f.to); if (i >= 0) txt = txt.slice(0, i) + f.from + txt.slice(i + f.to.length); }
    }
    if (txt !== txt0) setText(p, txt);
    if (!back && !d.readEdited.length && !d.readFixed.length) d.readDropped.forEach(piece => dropBack(p, piece));   // a name taken out goes back in its place
    FX_FIELDS.forEach(f => {
      if (!d[f].length || !p[f]) return;
      const out = p[f].slice();
      d[f].forEach(x => { const i = out.lastIndexOf(x); if (i >= 0) out.splice(i, 1); });
      p[f] = out;
    });
    d.dropAt.forEach(k => { if (p.readDropAt) delete p.readDropAt[k]; });
    if (p.readDropAt && !Object.keys(p.readDropAt).length) delete p.readDropAt;
    const tk = Object.keys(d.taught);
    if (tk.length) { tk.forEach(k => { if (d.taught[k] === undefined) delete state.taught[k]; else state.taught[k] = d.taught[k]; }); store.set('taught', state.taught); renderTaught(); }
    if (fixOn && fixOn.code === p.code) { fixOn.done = fixOn.done.filter(x => x !== d); fixOn.cur = d.key; fixOn.typing = false; fixOn.more = false; }
    readPick = null; readEdit = false;
    readChanged(p, t('fx.undone', { name: d.from }));
  }
  function fixEnd(p, items) {
    const by = okedBy(p), you = items.filter(x => x.state === 'kept').length + (by ? items.filter(unkState).length : 0);
    const miss = by ? 0 : items.filter(unkState).length, ok = items.length - miss - you;
    const rows = fixOn.done.map((d, j) => el('div', { class: 'fxs-chg' },
      el('span', {}, el('s', { text: d.from }), el('br'), '→ ' + d.to),
      el('button', { type: 'button', class: 'fx-opt', id: 'fxsUndo' + j, text: '↶ ' + t('fx.undo'), onclick: () => fixUndo(p, d) })));
    return el('div', { class: 'fxs-done', id: 'fixDone' },
      el('div', { class: 'fxs-big', 'aria-hidden': 'true', text: '✓' }),
      el('h3', { text: t('fxs.allDone') }),
      el('p', { class: 'rd-count', id: 'fxsCount', text: t('cnt.of', { n: ok, of: items.length }) + (you ? ' · ' + tn('cnt.you', you) : '') + '. ' + t('fxs.uses') }),
      rows.length ? el('div', { class: 'fxs-chgs', id: 'fxsChanges' }, ...rows) : null,
      el('button', { class: 'btn btn-primary', type: 'button', id: 'fxsSee', text: t('fxs.see'), onclick: () => closeFix(p) }));
  }
  // the ready-made choices for a name the app does not know (user 7 Dec: "show options to choose, or only then write/edit"). Only
  // names the app knows; the label's own letters stay (a capital inside a word, "горчИца", is a reading mistake: small).
  let fxRx = null;
  const fxRxs = () => fxRx || (fxRx = { inner: new RegExp('\\s(?=(?:' + CLASS_W + ')\\s*[:：])', 'iu'), head: new RegExp('^(?:' + CLASS_W + '|' + FLAV_W + ')(?:\\s*[:：]\\s*|\\s+)', 'iu') });   // v3.29: + flavourings; no colon ok ("flavouring vanillin")
  const classRestKnown = s => { const m = String(s || '').match(fxRxs().head); return !!m && m[0].length < String(s).length && nameKnown(String(s).slice(m[0].length)); };
  const fxKnown = s => String(s || '').replace(/[^\p{L}]/gu, '').length >= 3 && (nameKnown(s) || classRestKnown(s));
  const fxCaps = s => String(s || '').replace(/[\p{L}]+/gu, w => (/\p{Ll}\p{Lu}/u.test(w) && !/^\p{Lu}+$/u.test(w) ? w.charAt(0) + w.slice(1).toLocaleLowerCase() : w));
  function fxTidy(s) {
    let x = String(s || '').replace(/\s+/g, ' ').trim().replace(/[\s,;:]+$/, '').replace(/^[\s,;:.)\]]+/, '');
    const n = c => (x.match(new RegExp('\\' + c, 'g')) || []).length;
    while (/\)$/.test(x) && n(')') > n('(')) x = x.slice(0, -1).trim();   // "розмарин)": a bracket that closes nothing
    while (/^\(/.test(x) && n('(') > n(')')) x = x.slice(1).trim();
    return fxCaps(x.replace(/[\s,;:]+$/, ''));
  }
  function readyFixes(p, it) {
    const out = [], r = it.r, s = rawSeg(r.text).replace(/\.$/, ''), seen = new Set([fwN(s)]);
    const add = (o, key) => { const k = String(key).split(',').map(fwN).filter(Boolean).join('|'); if (!k || seen.has(k)) return; seen.add(k); out.push(o); };   // a split is not the name itself
    const typed = (to, label, sub) => add({ label, sub, to: label, run: () => fxSave(p, it, { to, typed: true }) }, to);
    // 1. two names in one, or a name + a sentence (v2.79 smartFixes)
    for (const f of smartFixes(r.text)) {
      if (f.parts) { const parts = f.parts.map(x => fxCaps(x.replace(/[\s.]+$/, ''))); add({ label: t('rd.split', { a: parts.map(x => cap(x.replace(/\*+$/, ''))).join(' · ') }), sub: t('fxs.subSplit', { n: parts.length }), to: parts.map(x => cap(x.replace(/\*+$/, ''))).join(' · '), run: () => readReplace(p, it, parts.join(', '), t('fix.splitDone', { n: parts.length })) }, parts.join(','));
      } else { const keep = String(f.keep).replace(/[*.]+$/, ''); add({ label: t('rd.only', { a: keep }), sub: t('rq.known'), to: cap(keep), run: () => { p.readDropped = (p.readDropped || []).concat(f.rest.replace(/[\s.]+$/, '') + '.'); readReplace(p, it, f.keep, t('fix.kept', { a: f.keep })); } }, f.keep); }
    }
    // 2. a stray bit left out: ")" read as "2" ("2 чесън" -> чесън), "натриев з бикарбонат", a lone sign; or only the bracket / the capitals
    const w = s.split(' '), stray = (x, nx) => (/^\d{1,2}$/.test(x) && !/^%/.test(nx || '')) || /^[^\p{L}\p{N}]+$/u.test(x) || /^\p{L}$/u.test(x);
    const tidy = fxTidy(s);
    if (fwN(tidy) !== fwN(s) || tidy !== s) { if (fxKnown(tidy)) typed(tidy, cap(tidy), t('rq.known')); }
    const sx = w.map((x, i) => (stray(x, w[i + 1]) ? i : -1)).filter(i => i >= 0);
    if (w.length > 1) {
      for (const i of sx) { const c = fxTidy(w.filter((_, j) => j !== i).join(' ')); if (fxKnown(c)) typed(c, cap(c), t('fxs.subWithout', { w: w[i] })); }
      if (sx.length > 1) { const c = fxTidy(w.filter((_, j) => !sx.includes(j)).join(' ')); if (fxKnown(c)) typed(c, cap(c), t('fxs.subWithout', { w: sx.map(i => w[i]).join(' ') })); }
    }
    // 3. split before a class word ("… пипер антиоксидант: екстракт от розмарин)")
    const cs = s.split(fxRxs().inner);
    if (cs.length === 2) {
      const a = fxTidy(cs[0]), b = fxTidy(cs[1]);
      if (fxKnown(a) && fxKnown(b)) add({ label: t('rd.split', { a: cap(a) + ' · ' + cap(b) }), sub: t('fxs.subSplit', { n: 2 }), to: cap(a) + ' · ' + cap(b), run: () => fxSave(p, it, { to: a + ', ' + b, typed: true }) }, a + ',' + b);
    }
    // 4. the app's guesses (look-alike letters), 5. the best typing suggestion
    (it.guesses || []).forEach(g => add({ label: fxLabel(it, g), sub: t('rq.known'), to: fxLabel(it, g), run: () => fxSave(p, it, { to: g }) }, g));
    // 5. v3.18: close names (two names glued, a known name inside, look-alike letters, names that start the same)
    try {
      for (const c of nearNames(tidy, r.kind)) {
        if (c.split) { const [a, b] = c.split.map(x => fxCaps(cap(x))); add({ label: t('rd.split', { a: a + ' · ' + b }), sub: t('fxs.subSplit', { n: 2 }), to: a + ' · ' + b, run: () => fxSave(p, it, { to: a + ', ' + b, typed: true }) }, a + ',' + b); }
        else typed(fxCaps(cap(c.name)), fxCaps(cap(c.name)), t(c.sub));
      }
    } catch (e) { /* no suggestion */ }
    return out;
  }
  // v3.18 (user 10 Dec, market test: "no choices show, only edit the name … similar names show and I pick 1 of 2-3"; mockup line
  // "4=close names (3, why on)"). Before, only names that START with the whole read text were looked for, so "3.5 % sour cherries
  // freeze-dried" found nothing. Now, best first: two names glued ("cane sugo cocoa butter" -> Cane sugar · Cocoa butter), a known
  // name inside the read, longest first ("sour cherries", then "cherries"), look-alike letters on 2 words, names that start the same.
  // A leading "3.5 %" is left out; a lone class word ("extract", "powder") is not offered. The fix screen shows the first 3.
  const CLOSE_SKIP = /^(?:extract|extrakt|extrait|estratto|екстракт|powder|pulver|poudre|прах|flakes|flocken|люспи|oil|öl|масло|flour|mehl|брашно)$/iu;
  function nearNames(s, kind) {
    const k = kind === 'food' ? 'food' : kind;
    const read = String(s || '').replace(/^[\d.,\s%*]+(?=\p{L})/u, '').replace(/[\s.,;:*]+$/, '').trim();
    const w = read.split(/\s+/).filter(Boolean), out = [], seen = new Set([fwN(read)]);
    if (!w.length) return out;
    const add = (o, key) => { const kk = String(key).split(',').map(fwN).join('|'); if (!kk || seen.has(kk)) return; seen.add(kk); out.push(o); };
    const known = x => x.replace(/[^\p{L}]/gu, '').length >= 4 && !CLOSE_SKIP.test(x) && fxKnown(x);
    const look = x => { if (x.replace(/[^\p{L}]/gu, '').length < 4) return null;
      try { const g = k === 'food' ? LCDB.closestFood(x, 1) : LCDB.guessCosmetic(x, 1); return g && g[0] && fwN(g[0]) !== fwN(x) ? String(g[0]) : null; } catch (e) { return null; } };
    for (let i = 2; i <= w.length - 2; i++) {                            // 1. two names glued, one read wrong
      const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), ka = known(a), kb = known(b);
      if (ka && kb) continue;                                             // two known names: smartFixes offers that split
      const ra = ka ? a : look(a), rb = kb ? b : look(b);
      if (ra && rb) { add({ split: [ra, rb] }, ra + ',' + rb); break; }
    }
    let part = 0;                                                         // 2. a known name inside the read, longest first
    for (let n = w.length - 1; n >= 1; n--) for (let i = 0; i + n <= w.length; i++) {
      const x = w.slice(i, i + n).join(' ');
      if (known(x)) { const before = out.length; add({ name: x, sub: part ? 'fxs.subPart2' : 'fxs.subPart' }, x); if (out.length > before) part++; }
    }
    for (let i = 0; i + 2 <= w.length; i++) { const g = look(w.slice(i, i + 2).join(' ')); if (g) add({ name: g, sub: 'fxs.subLook' }, g); }   // 3.
    for (const [q, last] of [[read], [w.slice(0, 2).join(' ')], [w[0], 1]]) {   // 4. names that start the same (the 1st word alone: only when nothing else,
      if (q.replace(/[^\p{L}]/gu, '').length < (last ? 4 : 3) || (last && (out.length || w.length > 2))) continue;   //    for a short read, not a sentence)
      try { (LCDB.suggestNames(q, k, 3, LANG) || []).forEach(x => { if (x && x.name && !CLOSE_SKIP.test(x.name)) add({ name: x.name, sub: 'fxs.subStart' }, x.name); }); } catch (e) { /* none */ }
    }
    // 5. v3.28 (user 12 Dec, Lane Sticks: "Mangokerm" had no choices at all): a short read with its last letters misread: the
    //    names that start like it without its last 1-3 letters ("Mangoker…" -> Mangokern), else a known name at its start ("Mango")
    if (!out.length && w.length <= 2) {
      for (let cut = 1; cut <= 3 && !out.length; cut++) {
        const q = read.slice(0, read.length - cut).trim();
        if (q.replace(/[^\p{L}]/gu, '').length < 5) break;
        try { (LCDB.suggestNames(q, k, 3, LANG) || []).forEach(x => { if (x && x.name && !CLOSE_SKIP.test(x.name)) add({ name: x.name, sub: 'fxs.subStart' }, x.name); }); } catch (e) { /* none */ }
      }
      const one = w.length === 1 ? w[0].replace(/[^\p{L}]/gu, '') : '';
      if (!out.length && one.length >= 8) for (let n = one.length - 3; n >= 4; n--) { const x = one.slice(0, n); if (known(x)) { add({ name: x, sub: 'fxs.subPart' }, x); break; } }
    }
    return out.slice(0, 3);
  }
  // ---------- v3.32 (user 13 Dec: "yes … so you just pick and choose and it corrects it", mockup "Fix names: pick from 2-3 guesses, right on
  // the answer", then "yes good add on the buttons/pills … lets do it"): on the answer a card "Check N names · tap the right name" takes
  // the place of the line "✎ N names to fix". One row per name the app is not sure of, in label order, at most 3 (then "N more names ›"
  // = the Fix names screen): Read: "…" + 1-3 chips (the best first, blue) + ✎ Edit · Take out · Keep; "no close name" when there is no
  // chip. A tap on a chip fixes the name at once (✓ row "Fixed · was …" with Undo, a short toast); the list is checked again.
  // Not sure = today's names to fix + on a Romanian list a known word that lost ă / ș / ț (data/ro-letters.txt: "lecitin" -> lecitină).
  // Chips come only from the app's own data (names DB, lexicon, misreads.txt, ro-letters.txt, the app's guesses), only when the best
  // guess changes at most 30 % of the letters, ranked by look-alike letters - 3 x bigram Dice + how common the words are (measured on
  // gold 1000: one tap fixes 18.6 % of the misread names). A list joined from 2+ photos also offers the other photos' readings of that
  // name first. Never a change without a tap. Worked out after the answer is drawn, one name at a time (the answer never waits).
  const FXI_ROWS = 3, FXI_NEAR = 0.3;
  const FXI_CLS = /^([^:：(]{2,40})[:：]\s*(.+)$/u;
  const fxiCache = new Map(), fxiKn = new Map(), fxiTimes = [];
  let fxiDone = null, fxiLive = null, fxiTimer = 0;            // fxiDone = { code, rows: [your taps on the card] } (shown with Undo)
  // v3.37 (user 15 Dec phone test: "one of the inputs I couldnt even find on the label, like it should highlight where the questions are so
  // its easier to navigate on the label and quickly decide"; mockup "B · Where is the question", user "B is fine to build yes"): the card
  // shows a map of the label photo (150 px): each name to check in a numbered box, the rows carry the same numbers. A tap on a box or a
  // number = that row lights up (the map goes to its photo / spot); "⤢ whole photo" = the photo at that name. A name the app cannot find
  // on the photo: "?" + "Not found on your photo: maybe not on the label" (only when the photo shows at least half of the list's names).
  const FXI_LH = [12, 20];                                     // the words on the map: 12-20 px high (the map is 150 px)
  let fxiMapAt = null;                                         // { code, key }: the row you tapped (fxKey)
  const fxiBase = s => LCDB.norm(String(s).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\d+[.,]?\d*\s*%/g, ' ').replace(/[*]/g, ' ')).replace(/^(?:\d+\s+)+|(?:\s+\d+)+$/g, '').trim();
  const fxiCyr = s => /[а-я]/.test(s);
  const fxiIx = () => LCDB.nameIndex(LEXALL);
  const fxiKnown = k => { if (fxiIx().names.has(k)) return true; if (fxiKn.has(k)) return fxiKn.get(k); const v = nameKnown(k); fxiKn.set(k, v); return v; };
  const fxiFreq = k => { const ix = fxiIx(), ws = k.split(' ').filter(w => w.length >= 3); return ws.length ? Math.min(...ws.map(w => ix.wf.get(w) || 0)) : 0; };
  const fxiAllW = k => { const ix = fxiIx(); return k.split(' ').every(w => ix.allW.has(w) || w.length < 3 || /\d/.test(w)); };
  const fxiScore = c => c.dO - 3 * c.dc - 0.25 * Math.log10(1 + c.fr) + (c.kn ? 0 : 0.5) + (c.scr ? 0 : 3);
  // the candidates for one read name S: close known names, word by word, lost spaces, the app's own guesses
  function fxiPool(S, ro) {
    const q = fxiBase(S), ws = q ? q.split(' ') : [];
    if (q.replace(/[\s\d]/g, '').length < 3 || ws.length > 6) return { q, list: [] };
    const ix = fxiIx(), pool = new Map();
    const put = (k, src, to) => { if (!k || k === q) return; const o = pool.get(k); if (o) { if (!o.src.includes(src)) o.src += '+' + src; if (to && !o.to) o.to = to; return; } pool.set(k, { k, src, to }); };
    for (const [, k] of LCDB.nearName(q)) put(k, 'name');
    const roDisp = new Map(), roOn = ro && ROLET;
    const alts = ws.map(w => {
      const r = roOn && ROLET.get(w), ra = r ? [[0.2, LCDB.norm(r)]] : [];
      if (r) roDisp.set(LCDB.norm(r), r);
      if (ix.allW.has(w) || w.length < 3 || /\d/.test(w)) return [[0, w]].concat(ra);
      const a = LCDB.nearWord(w), m = MISREAD && MISREAD.w.get(w);
      if (m) a.unshift([0.2, LCDB.norm(m)]);
      return ra.concat(a.length ? a : [[0, w]]);
    });
    let cur = [[0, []]];
    for (const a of alts) { const nx = []; for (const [d, pth] of cur) for (const [d2, w] of a) nx.push([d + d2, pth.concat(w)]); cur = nx.sort((x, y) => x[0] - y[0]).slice(0, 12); }
    for (const [d, pth] of cur) if (d > 0) {
      let to = null;
      if (roDisp.size && pth.some((w, i) => w !== ws[i] && roDisp.has(w))) {   // the Romanian form in the label's own letters
        try {
          const tk = String(S).split(/(\s+)/); let wi = 0;
          to = tk.map(x => {
            if (/^\s+$/.test(x)) return x;
            const nk = LCDB.norm(x); if (!nk) return x;
            const parts = nk.split(' '), out = parts.length === 1 && wi < pth.length && pth[wi] !== ws[wi] && roDisp.has(pth[wi]) ? caseLike(x.replace(/[^\p{L}]+$/u, ''), roDisp.get(pth[wi])) + (x.match(/[^\p{L}]+$/u) || [''])[0] : null;
            wi += parts.length; return out || x;
          }).join('');
        } catch (e) { to = null; }
      }
      put(pth.join(' '), 'words', to);
    }
    const flat = q.replace(/ /g, '');
    if (ws.length > 1) { const j = LCDB.joinedName(flat); if (j) put(j, 'join'); }
    if (flat.length >= 6 && ws.some(w => w.length >= 6 && !ix.allW.has(w))) for (const [, k] of LCDB.nearFlat(flat)) if (k && k.includes(' ')) put(k, 'flat');
    if (ws.length === 1 && q.length >= 8) for (let i = 3; i <= q.length - 3; i++) { const a = q.slice(0, i), b = q.slice(i); if (ix.allW.has(a) && ix.allW.has(b) && fxiKnown(a + ' ' + b)) put(a + ' ' + b, 'space'); }
    if (ws.length <= 4) try { for (const c of nearNames(S, 'food')) { if (c.split) put(LCDB.norm(c.split[0]) + ' ' + LCDB.norm(c.split[1]), 'split', c.split.join(', ')); else put(LCDB.norm(c.name), 'near'); } } catch (e) { /* none */ }
    try { for (const g of LCDB.guessFood(S, 3)) put(LCDB.norm(g), 'guess', g); } catch (e) { /* none */ }
    const qc = fxiCyr(q);
    const list = [...pool.values()].map(c => {
      const kf = c.k.replace(/ /g, ''), big = Math.max(q.length, c.k.length) + 2;
      c.dO = LCDB.ocrDist(q, c.k, big); c.dc = bigramDice(flat, kf); c.fr = fxiFreq(c.k); c.kn = fxiKnown(c.k); c.scr = fxiCyr(c.k) === qc;
      if (c.src.startsWith('flat')) c.dO = Math.min(c.dO, LCDB.ocrDist(flat, kf, big) + 0.3);
      if (!c.to) { try { c.to = LCDB.rebuildGuess(String(S), q, c.k); } catch (e) { c.to = c.k; } }
      return c;
    });
    return { q, list };
  }
  // + a class word kept ("Acidity Regulators: Gtric Acid" -> "Acidity Regulators: Citric Acid"); only known names or known words
  function fxiCands(S, ro) {
    if (String(S || '').split(/\s+/).filter(Boolean).length > 8) return { q: fxiBase(S), list: [] };   // glued text, not a name
    const res = fxiPool(S, ro), ix = fxiIx();
    let list = res.list.slice();
    const m = String(S).match(FXI_CLS);
    if (m) {
      const hk = LCDB.norm(m[1]), hws = hk.split(' ');
      let headOk = false; try { headOk = hws.length <= 3 && (fxiKnown(hk) || hws.every(w => ix.allW.has(w)) || classRestKnown(m[1] + ': salt')); } catch (e) { /* no */ }
      if (hk && headOk && !fxiKnown(LCDB.norm(m[2]))) {
        const sub = fxiPool(m[2], ro), head = m[1].trim(), seen = new Set(list.map(c => c.k));
        for (const c of sub.list) { const k = hk + ' ' + c.k; if (seen.has(k)) continue; seen.add(k); list.push(Object.assign({}, c, { k, to: head + ': ' + c.to, src: 'class+' + c.src })); }
      }
    }
    return { q: res.q, list: list.filter(c => c.kn || fxiAllW(c.k)) };
  }
  // the chips for one read name: the best 3, the 2nd / 3rd only within 2 points of the best; none when the best changes > 30 % of the letters
  function nameGuesses(S, ro) {
    const res = fxiCands(S, ro), top = res.list.slice().sort((a, b) => fxiScore(a) - fxiScore(b)).slice(0, 3);
    if (!top.length) return { chips: [], near: false, rel: null };
    const b = top[0], rel = b.dO / Math.max(1, res.q.replace(/ /g, '').length), near = rel <= FXI_NEAR;
    const chips = top.filter((c, i) => i === 0 || fxiScore(c) <= fxiScore(b) + 2);
    return { chips: near ? chips.map(c => ({ to: c.to, k: c.k })) : [], near, rel, all: chips.map(c => c.to) };
  }
  // a Romanian list (read from a photo): the reader has no ă, ș, ț
  function roList(p) {
    if (!ROLET || !p || !(p.read && p.read.photo) || (p.kind && p.kind !== 'food')) return false;
    const s = p.ingredientsText || '', hl = headingLang(s);
    if (hl) return false;
    const ms = new Set([...LCDB.norm(s).matchAll(RO_MARK)].map(m => m[0]));
    return ms.size >= 2 || /[ăâîșțşţ]/i.test(s);
  }
  function roUnsure(p, it) {
    if (it.state !== 'known' || it.r.kind !== 'food' || (p.roKeep || []).includes(mkKey(it.r.text))) return false;
    return fxiBase(it.r.text).split(' ').some(w => w && ROLET.get(w) && LEXALL && LEXALL.has(w));
  }
  // the names of the card, in label order: { it, i, kind } (kind = doubtOf, or 'ro')
  function fxiRowsOf(p, items) {
    if (okedBy(p)) return [];
    const ro = roList(p);
    return items.map((it, i) => ({ it, i, kind: doubtOf(p, it) || (ro && roUnsure(p, it) ? 'ro' : '') })).filter(x => x.kind);
  }
  const fxiKey = (p, it) => p.code + '\u0001' + it.r.text + '\u0001' + ((p.read && p.read.marks && p.read.marks.m.length) || 0);
  // the other photos' readings of the name (a list joined from 2+ photos): known readings first
  function fxiReads(p, it, kind) {
    const mk = photoMark(p, it);
    if (!mk || !mk.r) return [];
    const own = mkKey(readText(p, it)), seen = new Set(), out = [];
    for (const r of mk.r) { if (!r) continue; const k = mkKey(r); if (!k || seen.has(k) || (k === own && kind !== 'dis')) continue; seen.add(k); out.push({ reading: r, own: k === own, kn: nameKnown(r) }); }
    return out.sort((a, b) => (b.kn - a.kn) || (b.own - a.own));
  }
  function fxiChipsOf(p, it, kind) {
    const t0 = performance.now(), out = [], seen = new Set([fwN(readText(p, it)), fwN(it.r.text)]);
    const add = c => { const k = fwN(c.to); if (!k || (seen.has(k) && !c.own) || out.some(x => fwN(x.to) === k)) return; seen.add(k); out.push(c); };
    if (kind === 'one') return { chips: [{ label: t('rq.right', { name: cleanSeg(readText(p, it)) }), to: '', sure: true }] };   // only 1 photo read it: "✓ Right"
    for (const r of fxiReads(p, it, kind)) add({ label: cleanSeg(r.reading), to: r.reading, read: true, own: r.own });
    {
      let g = { chips: [] };
      try { g = nameGuesses(it.r.text, roList(p)); } catch (e) { /* no chips */ }
      for (const c of g.chips) add({ label: fxLabel(it, c.to), to: cap(c.to) });   // what you tap is what goes into the list ("Sunflower Oil")
    }
    fxiTimes.push(Math.round(performance.now() - t0)); if (fxiTimes.length > 50) fxiTimes.shift();
    return { chips: out.slice(0, 3) };
  }
  function fxiCard(p, items, go) {
    const open = fxiRowsOf(p, items), done = fxiDone && fxiDone.code === p.code ? fxiDone.rows : [];
    if (!open.length && !done.length) { fxiLive = null; return null; }
    const shown = open.slice(0, FXI_ROWS), more = open.length - shown.length;
    const rec = fxiRecNow(p), where = rec && shown.length ? fxiWhere(p, items, shown, rec) : null;
    fxiLive = { code: p.code, rows: shown, where };
    const rows = shown.map((x, j) => ({ at: x.i, el: fxiRow(p, x, j) })).concat(done.map((d, j) => ({ at: d.at - 0.5, el: fxiDoneRow(p, d, j) }))).sort((a, b) => a.at - b.at);
    const head = open.length
      ? el('button', { class: 'fxi-head', id: 'fixBtn', type: 'button', onclick: go }, icon(ICON.pen), el('b', { id: 'fxiHead', text: tn('fxi.head', open.length) }), icon(ICON.chev, 'chev'))
      : el('div', { class: 'fxi-head' }, el('span', { class: 'fxi-ok', 'aria-hidden': 'true', text: '✓' }), el('b', { id: 'fxiHead', text: t('fxs.allDone') }));
    const card = el('section', { class: 'fxi', id: 'fxInline', 'aria-labelledby': 'fxiHead' }, head, where && where.n ? fxiMap(p, where) : null, ...rows.map(x => x.el),
      more > 0 ? el('button', { class: 'fxi-more', id: 'fxiMore', type: 'button', onclick: () => openFix(p) }, el('span', { text: tn('fxi.more', more) }), el('span', { class: 'fxi-chev', 'aria-hidden': 'true', text: '›' })) : null);
    if (!rec && shown.length) fxiRecOf(p).then(r => { if (r && card.isConnected && fxiLive && fxiLive.code === p.code && fxiRecNow(p)) card.replaceWith(fxiCard(p, items, go)); });   // v3.37: the photo came: the card with its map
    return card;
  }
  // v3.37: the photos of the list (with the reader's word boxes): yours, or the Open Food Facts photo the list was read from
  const fxiRecNow = p => { const r = photoRecNow.get(p.code) || (p.read && p.read.off ? offRecNow.get(p.code) : null) || null; return r && r.list && r.boxes ? r : null; };
  const fxiRecOf = p => getPhotoRec(p.code).then(r => r || (p.read && p.read.off ? offPhotoRec(p) : null)).catch(() => null);
  // where each row's name is: { at: [{ src, rects, ph } | null per row], no: [1, 2, 0 = not found …], n, cur, trust }. trust = the photo
  // shows at least half of the list's names (else a name not found says nothing: no "?" and no note)
  function fxiWhere(p, items, shown, rec) {
    let photos = [];
    try { photos = photoFrames(p, items, rec); } catch (e) { return null; }
    const found = photos.reduce((a, ph) => a + ph.frames.length, 0), trust = found >= Math.max(2, Math.ceil(items.length * 0.5));
    const at = shown.map(x => { for (const ph of photos) { const f = ph.frames.find(fr => fr.it === x.it); if (f) return { src: ph.src, rects: f.rects, ph: rec.list.indexOf(ph.src) }; } return null; });
    let n = 0; const no = at.map(a => (a ? ++n : 0));
    if (!n && !trust) return null;
    let cur = fxiMapAt && fxiMapAt.code === p.code ? shown.findIndex((x, j) => at[j] && fxKey(p, x.it) === fxiMapAt.key) : -1;
    if (cur < 0) cur = at.findIndex(Boolean);
    return { at, no, n, cur, trust, many: rec.list.length > 1, rows: shown };
  }
  // the map: the photo of the row you chose, its names to check in numbered boxes; words 12-20 px high; all boxes of that photo in view
  // when they fit at 12 px+, else the chosen one in the middle
  function fxiMap(p, where) {
    const map = el('div', { class: 'fxi-map', id: 'fxiMap', role: 'group', 'aria-label': t('fxi.mapAria') });
    const img = el('img', { alt: '', draggable: 'false' }), tag = el('span', { class: 'fxi-ph', 'aria-hidden': 'true' });
    const whole = el('button', { type: 'button', class: 'fxi-whole', id: 'fxiWhole', 'aria-label': t('fxs.wholeAria'), text: '⤢',
      onclick: () => { const a = where.at[where.cur]; if (a) openPhotoView(a.src, a.rects); } });
    let bxs = [], src = '';
    const place = () => {
      const a = where.at[where.cur], W = map.clientWidth, H = map.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
      if (!a || !W || !H || !nw || !nh) return;
      const js = where.at.map((x, j) => (x && x.src === a.src ? j : -1)).filter(j => j >= 0), all = js.flatMap(j => where.at[j].rects);
      const hs = all.map(r => r.h * nh).sort((x, y) => x - y), lh = Math.max(1, hs[Math.floor(hs.length / 2)]);
      const u = fxUnion(all), c = fxUnion(a.rects), fit = Math.min((W - 28) / Math.max(1, u.w * nw), (H - 28) / Math.max(1, u.h * nh));
      const lo = FXI_LH[0] / lh, hi = FXI_LH[1] / lh, sc = Math.max(lo, Math.min(hi, fit)), f = fit >= lo ? u : c;
      const iw = nw * sc, ih = nh * sc;
      let left = W / 2 - (f.x + f.w / 2) * iw, top = H / 2 - (f.y + f.h / 2) * ih;
      left = iw <= W ? (W - iw) / 2 : Math.min(0, Math.max(W - iw, left)); top = ih <= H ? (H - ih) / 2 : Math.min(0, Math.max(H - ih, top));
      Object.assign(img.style, { width: iw + 'px', height: ih + 'px', left: left + 'px', top: top + 'px' });
      bxs.forEach(b => Object.assign(b.el.style, { left: left + b.r.x * iw - 4 + 'px', top: top + b.r.y * ih - 4 + 'px', width: b.r.w * iw + 8 + 'px', height: b.r.h * ih + 8 + 'px' }));
    };
    const draw = () => {
      const a = where.at[where.cur];
      if (!a) return;
      if (a.src !== src) {
        src = a.src; img.src = src; bxs.forEach(b => b.el.remove()); bxs = [];
        where.at.forEach((x, j) => {
          if (!x || x.src !== src) return;
          const name = rawSeg(readText(p, where.rows[j].it)).replace(/\.$/, '');
          x.rects.forEach((r, k) => {
            const b = el('button', { type: 'button', class: 'fxi-bx' + (k ? ' more' : ''), id: k ? null : 'fxiBx' + j, 'data-j': String(j), tabindex: k ? '-1' : null, 'aria-hidden': k ? 'true' : null,
              'aria-label': k ? null : t('fxi.bxAria', { i: where.no[j], name }), onclick: () => fxiMapSel(p, j, true) }, k ? null : el('b', { 'aria-hidden': 'true', text: String(where.no[j]) }));
            bxs.push({ el: b, r, j }); map.append(b);
          });
        });
        tag.textContent = where.many ? t('fxs.photoN', { i: a.ph + 1 }) : ''; tag.hidden = !where.many;
      }
      bxs.forEach(b => b.el.classList.toggle('on', b.j === where.cur));
      if (img.complete && img.naturalWidth) requestAnimationFrame(place);
    };
    img.addEventListener('load', () => requestAnimationFrame(place));
    map.append(img, tag, whole);
    map.lcDraw = draw;
    if (typeof ResizeObserver === 'function') { let w0 = 0; new ResizeObserver(() => { if (map.clientWidth && map.clientWidth !== w0) { w0 = map.clientWidth; place(); } }).observe(map); }
    draw();
    return map;
  }
  // a tap on a box (scroll = the row comes into view) or on a row's number: that row lights up, the map shows its photo and spot
  function fxiMapSel(p, j, scroll) {
    const L = fxiLive, w = L && L.where;
    if (!w || !w.at[j] || L.code !== p.code) return;
    w.cur = j; fxiMapAt = { code: p.code, key: fxKey(p, L.rows[j].it) };
    const m = $('fxiMap'); if (m && m.lcDraw) m.lcDraw();
    L.rows.forEach((x, k) => { const r = $('fxiRow' + k); if (r) r.classList.toggle('on', k === j); });
    const row = $('fxiRow' + j);
    if (scroll && row) row.scrollIntoView({ block: 'nearest', behavior: smooth() });
  }
  function fxiRow(p, x, j) {
    const { it, kind } = x, g = fxiCache.get(fxiKey(p, it)), name = rawSeg(readText(p, it)).replace(/\.$/, '');
    const pending = !g && kind !== 'one', chips = kind === 'one' ? fxiChipsOf(p, it, kind).chips : g ? g.chips : [];
    const note = pending ? null : kind === 'one' ? t('rq.mkOne') : chips.length ? null : t('fxi.none');
    const w = fxiLive && fxiLive.code === p.code ? fxiLive.where : null, no = w ? w.no[j] : 0, nf = !!(w && w.trust && !no);   // v3.37: the number on the map, or "?"
    const num = no ? el('button', { type: 'button', class: 'fxi-no', id: 'fxiNo' + j, 'aria-label': t('fxi.noAria', { i: no }), onclick: () => fxiMapSel(p, j, false) }, el('span', { text: String(no) }))
      : nf ? el('span', { class: 'fxi-no nf', 'aria-hidden': 'true' }, el('span', { text: '?' })) : null;
    return el('div', { class: 'fxi-row' + (w && no && w.cur === j ? ' on' : ''), id: 'fxiRow' + j, 'data-k': kind, 'data-pending': pending ? '1' : null },
      el('div', { class: 'fxi-top' }, num, num ? null : el('i', { class: 'fxi-mk', 'aria-hidden': 'true' }), el('b', { text: '“' + name + '”' }),
        note ? el('span', { class: 'fxi-none', text: note }) : null),
      nf ? el('p', { class: 'fxi-nf', id: 'fxiNf' + j, text: t('fxi.notOn') }) : null,
      kind === 'one' || kind === 'dis' ? el('p', { class: 'fxi-q', text: t(kind === 'one' ? 'rq.qOne' : 'rq.qDis') }) : null,   // the photos' question, as on the Fix names screen
      pending ? null : el('div', { class: 'fxi-chips', role: 'group', 'aria-label': t('fx.optsAria', { name }) }, ...chips.map((c, k) => el('button', {
        type: 'button', class: 'fx-opt fxi-chip' + (k ? '' : ' best'), id: 'fxiChip' + j + '_' + k, 'aria-label': t('fxi.chipAria', { from: name, to: c.label }), text: c.label, onclick: () => fxiPick(p, it, x.i, c) })),
        // v3.41: Edit · Take out · Keep are behind ⋯
        el('button', { type: 'button', class: 'fx-opt fxi-oth', id: 'fxiOth' + j, 'aria-expanded': 'false', 'aria-controls': 'fxiActs' + j, 'aria-label': t('fxi.oth', { name }), text: '⋯',
          onclick: e => { const b = e.currentTarget, box = $('fxiActs' + j); box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); } })),
      el('div', { class: 'fxi-acts', id: 'fxiActs' + j, hidden: true },
        el('button', { type: 'button', class: 'rx-lnk', id: 'fxiEdit' + j, text: t('fxi.edit'), onclick: () => fxiEdit(p, it) }),
        el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxiOut' + j, text: t('fxi.out'), onclick: () => fxiGo(p, it, x.i, 'drop', '', () => fxSave(p, it, { drop: true })) }),
        kind === 'one' ? null : el('button', { type: 'button', class: 'rx-lnk mut', id: 'fxiKeep' + j, text: t('fxi.keep'), onclick: () => fxiKeep(p, it, x) })));
  }
  function fxiDoneRow(p, d, j) {
    const main = d.how === 'fix' ? d.to : d.from;
    const sub = d.how === 'fix' ? t('fxi.fixed', { from: d.from }) : t(d.how === 'drop' ? 'fxi.out2' : d.how === 'sure' ? 'fxi.sure' : 'fxi.kept');
    return el('div', { class: 'fxi-row done', id: 'fxiDone' + j, 'data-how': d.how },
      el('div', { class: 'fxi-dn' }, el('span', { class: 'fxi-ok', 'aria-hidden': 'true', text: '✓' }),
        el('span', { class: 'fxi-dt' }, el(d.how === 'drop' ? 's' : 'b', { text: main }), el('small', { text: sub })),
        el('button', { type: 'button', class: 'rx-lnk', id: 'fxiUndo' + j, text: '↶ ' + t('fx.undo'), onclick: () => fxiUndo(p, d) })));
  }
  // the chips of the rows on the screen, one name per step (a row shows its chips as soon as they are ready)
  function fxiFill() {
    clearTimeout(fxiTimer);
    const step = () => {
      const L = fxiLive, cur = state.current;
      if (!L || !cur || cur.p.code !== L.code || (fixOn && fixOn.code === L.code)) return;
      const p = cur.p, j = L.rows.findIndex(x => x.kind !== 'one' && !fxiCache.has(fxiKey(p, x.it)));
      if (j < 0) return;
      const x = L.rows[j];
      fxiCache.set(fxiKey(p, x.it), fxiChipsOf(p, x.it, x.kind));
      if (fxiCache.size > 400) fxiCache.delete(fxiCache.keys().next().value);
      const old = document.getElementById('fxiRow' + j);
      if (old && old.dataset.pending) old.replaceWith(fxiRow(p, x, j));
      fxiTimer = setTimeout(step, 0);
    };
    fxiTimer = setTimeout(step, 30);
  }
  // one tap on the card: saved at once with the existing saves; the row shows "✓ … · Undo", a short toast, the list is checked again
  function fxiGo(p, it, at, how, to, run, typed) {
    const from = rawSeg(readText(p, it)).replace(/\.$/, ''), before = fixSnap(p);
    if (!fxiDone || fxiDone.code !== p.code) fxiDone = { code: p.code, rows: [] };
    const row = { at, how, from, to: String(to || ''), rec: null };
    fxiDone.rows.push(row);
    run();
    if (typed && typed.length) fixKeepTyped(p, typed);
    const rec = Object.assign(fixDiff(p, before), { key: fxKey(p, it), from, to: row.to });
    const changed = rec.textBefore !== rec.textAfter || FX_FIELDS.some(f => rec[f].length) || rec.dropAt.length || Object.keys(rec.taught).length;
    if (changed) row.rec = rec; else fxiDone.rows = fxiDone.rows.filter(x => x !== row);
    renderResult(p);
    const short = x => (x.length > 34 ? x.slice(0, 32).trim() + '…' : x);
    if (changed) toast(how === 'fix' ? t('fxi.toast', { from: short(from), to: short(row.to) }) : how === 'drop' ? t('read.droppedToast', { text: short(from) }) : how === 'sure' ? t('rq.sureToast', { name: short(from) }) : t('read.keptToast', { name: short(from) }),
      { label: t('fx.undo'), run: () => fxiUndo(p, row) });
  }
  function fxiPick(p, it, at, c) {
    if (c.sure || (c.read && c.own)) { fxiGo(p, it, at, 'sure', '', () => rqSure(p, it)); return; }   // "✓ Right" / the photos disagree: this one is right
    if (c.read) { fxiGo(p, it, at, 'fix', c.label, () => rqPick(p, it, c.to), [c.to]); return; }        // another photo's reading (as on the Fix names screen)
    fxiGo(p, it, at, 'fix', c.label, () => fxSave(p, it, { to: c.to }));
  }
  function fxiKeep(p, it, x) {
    if (x.kind === 'ro') fxiGo(p, it, x.i, 'keep', '', () => { p.roKeep = (p.roKeep || []).concat(mkKey(it.r.text)); readChanged(p); });
    else if (x.kind === 'one' || x.kind === 'dis') fxiGo(p, it, x.i, 'sure', '', () => rqSure(p, it));
    else fxiGo(p, it, x.i, 'keep', '', () => fxSave(p, it, { keep: true }));
  }
  function fxiUndo(p, row) {
    if (fxiDone && fxiDone.code === p.code) fxiDone.rows = fxiDone.rows.filter(x => x !== row);
    if (row.rec) fixUndo(p, row.rec); else renderResult(p);
  }
  // ✎ Edit = the Fix names screen at this name, typing
  function fxiEdit(p, it) {
    if (!fixOn || fixOn.code !== p.code) fixOn = { code: p.code, done: [], later: [], cur: null, typing: false, more: false };
    const k = fxKey(p, it);
    if (!doubtOf(p, it)) fixOn.also = (fixOn.also || []).filter(x => x !== k).concat(k);
    openFix(p, it);
    if (fixOn) { fixOn.typing = true; renderResult(p); }
  }
  // the spot of the name on the photo: 84 px, the whole name (all its lines) in an orange frame; a tap shows the whole photo
  const fxPc = v => (Math.round(v * 10000) / 100) + '%';
  const fxUnion = rs => { const x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)); return { x: x0, y: y0, w: Math.max(...rs.map(r => r.x + r.w)) - x0, h: Math.max(...rs.map(r => r.y + r.h)) - y0 }; };
  function fxStrip(src, rects, capText) {
    const rs = rects && rects.length ? rects : null;
    const strip = el(rs ? 'button' : 'div', { class: 'fxs-img' + (rs ? '' : ' none'), type: rs ? 'button' : null, 'aria-label': rs ? t('fxs.wholeAria') : null,
      onclick: rs ? () => openPhotoView(src, rs) : null });
    if (rs) {
      const img = el('img', { alt: '', src, draggable: 'false' }), frs = rs.map(r => el('span', { class: 'rq-f' + (r.gap ? ' gap' : ''), 'aria-hidden': 'true' }));
      const place = () => {
        const W = strip.clientWidth || 300, H = strip.clientHeight || FX_H, nw = img.naturalWidth, nh = img.naturalHeight;
        if (!nw || !nh) return;
        const u = fxUnion(rs), lh = Math.max(0.004, Math.min(...rs.map(r => r.h)));
        const fit = Math.min(H / (Math.max(u.h * 2.2, 0.012) * nh), (W - 12) / (u.w * 1.1 * nw));   // the lines around stay in view
        const sc = Math.max(Math.min(fit, H / (lh * 2.6 * nh)), Math.min(16 / (lh * nh), H / (lh * 2.6 * nh)));
        const left = u.w * nw * sc <= W - 12 ? W / 2 - (u.x + u.w / 2) * nw * sc : 8 - u.x * nw * sc, top = H / 2 - (u.y + u.h / 2) * nh * sc;
        Object.assign(img.style, { width: nw * sc + 'px', height: nh * sc + 'px', left: left + 'px', top: top + 'px' });
        rs.forEach((r, j) => Object.assign(frs[j].style, { left: left + r.x * nw * sc - 3 + 'px', top: top + r.y * nh * sc - 3 + 'px', width: r.w * nw * sc + 6 + 'px', height: r.h * nh * sc + 6 + 'px' }));
      };
      img.addEventListener('load', () => requestAnimationFrame(place));
      strip.append(img, ...frs, el('span', { class: 'fxs-zoom', 'aria-hidden': 'true', text: '⤢' }));
    }
    return el('div', { class: 'fxs-c' }, strip, capText ? el('small', { text: capText }) : null);
  }
  function fixStrips(p, items, it, mk) {
    const box = el('div', { class: 'fxs-strips', id: 'fxsStrips', hidden: true });
    const toks = s => String(s || '').split(/[^\p{L}\p{N}]+/u).map(fwN).filter(v => v.length >= 2).slice(0, 8);
    const build = rec => {
      if (!rec || !rec.list || !rec.boxes) return;
      const M = p.read && p.read.marks, kids = [];
      if (mk && M) {                                       // 2+ photos: the spot on each photo, with what that photo read
        M.ph.forEach((pi, f) => {
          const words = pi >= 0 && rec.list[pi] ? rec.boxes[pi] : null;
          if (!words || !words.length || kids.length >= 3) return;
          const W = words.map(w => fwN(w[0])), reading = mk.r[f], anchor = mk.a ? mk.a[f] : null;
          let rects = null;
          if (reading) { const idx = matchName(toks(reading), W, 0); if (idx) rects = lineRects(idx.map(j => words[j])); }
          if (!rects && !reading && anchor) {               // not read on this photo: the spot right after the name before it
            const idx = matchName(toks(anchor), W, 0);
            if (idx) { const ls = lineRects(idx.map(j => words[j])), r = ls[ls.length - 1]; rects = [{ x: r.x + r.w, y: r.y, w: Math.max(0.02, Math.min(0.2, 1 - r.x - r.w)), h: r.h, gap: true }]; }
          }
          kids.push(fxStrip(rec.list[pi], rects, reading ? t('rq.photoRead', { i: photoNo(M, f), t: cleanSeg(reading) }) : t('rq.notRead', { i: photoNo(M, f) })));
        });
      } else {                                             // 1 photo (or photos joined end to end): where this name is
        for (const ph of photoFrames(p, items, rec)) {
          const fr = ph.frames.find(x => x.it === it);
          if (fr) { kids.push(fxStrip(ph.src, fr.rects, rec.list.length > 1 ? t('fxs.photoN', { i: rec.list.indexOf(ph.src) + 1 }) : null)); break; }
        }
      }
      if (kids.length) { box.replaceChildren(...kids); box.hidden = false; }
    };
    if (photoRecNow.has(p.code)) build(photoRecNow.get(p.code));
    else getPhotoRec(p.code).then(rec => rec || (p.read && p.read.off ? offPhotoRec(p) : null)).then(rec => { if (box.isConnected) build(rec); }).catch(() => { /* no photo store */ });
    return box;
  }
  // the whole photo, full screen: the name framed, pinch (2 fingers) to zoom, drag to move, a double tap zooms in / out; Back closes it
  // v3.09 (opt.names, from "What the app read"): every name marked as in the card (marker tint, names to fix striped), opens at
  // reading size (words 24 px) at the start of the list; a tap on a name shows what the app read ("Синапено семе 3.8% ✓ · name 10 of 28")
  function openPhotoView(src, rects, opt) {
    closePhotoView(true);
    const from = document.activeElement, names = opt && opt.names;
    const img = el('img', { alt: t('ph.alt'), src, draggable: 'false' });
    const box = (cls, r) => { const f = el('span', { class: cls, 'aria-hidden': 'true' }); Object.assign(f.style, { left: fxPc(r.x), top: fxPc(r.y), width: fxPc(r.w), height: fxPc(r.h) }); return f; };
    const pad = r => ({ x: r.x - 0.006, y: r.y - 0.006, w: r.w + 0.012, h: r.h + 0.012 });
    const marks = names ? names.flatMap(nm => nm.rects.map(r => nm.q ? box('pv-f', pad(r)) : nm.kept ? box('pv-m kept', pad(r)) : box('pv-m', { x: r.x, y: r.y + r.h * 0.2, w: r.w, h: r.h * 0.6 })))
      : rects.map(r => box('pv-f' + (r.gap ? ' gap' : ''), pad(r)));
    if (names) rects = names.flatMap(nm => nm.rects);
    const big = el('div', { class: 'pv-big' }, img, ...marks);
    const pan = el('div', { class: 'pv-pan', id: 'pvPan' }, big);
    const shut = el('button', { type: 'button', class: 'pv-x', id: 'pvClose', text: t('rd.close'), onclick: () => closePhotoView() });
    const ov = el('div', { class: 'pview', id: 'phView', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('pv.title') },
      el('div', { class: 'pv-bar' }, el('b', { text: t('pv.title') }), shut), pan, el('p', { class: 'pv-hint', text: t(names ? 'pv.hintTap' : 'pv.hint') }));
    ov.lcFrom = from;
    document.body.append(ov);
    document.documentElement.classList.add('noscroll');
    try { history.pushState(Object.assign({}, history.state || {}, { photo: 1 }), ''); } catch (e) { /* ignore */ }
    let z = 1, z0 = 1, pinch = null;
    const setZ = (nz, cx, cy) => {
      nz = Math.min(8, Math.max(1, nz));
      const bw = big.offsetWidth || 1, bh = big.offsetHeight || 1;
      const fx = (pan.scrollLeft + cx - big.offsetLeft) / bw, fy = (pan.scrollTop + cy - big.offsetTop) / bh;
      z = nz; big.style.width = (z * 100) + '%';
      pan.scrollLeft = fx * big.offsetWidth + big.offsetLeft - cx; pan.scrollTop = fy * big.offsetHeight + big.offsetTop - cy;
    };
    img.addEventListener('load', () => {
      const u = rects.length ? fxUnion(rects) : null, hs = rects.map(r => r.h).sort((a, b) => a - b);
      const lh = !hs.length ? 0 : names ? hs[Math.floor(hs.length / 2)] : hs[0];
      const line = lh * pan.clientWidth * img.naturalHeight / Math.max(1, img.naturalWidth);
      z0 = !u ? 1 : names ? Math.min(6, Math.max(1, 24 / Math.max(1, line))) : Math.min(6, Math.max(1.5, 30 / Math.max(1, line)));
      z = z0; big.style.width = (z * 100) + '%';
      requestAnimationFrame(() => {
        if (!u) return;
        if (names) {   // the start of the list, a third down the screen
          pan.scrollLeft = u.x * big.offsetWidth + big.offsetLeft - 12;
          pan.scrollTop = u.y * big.offsetHeight + big.offsetTop - pan.clientHeight / 3;
          return;
        }
        pan.scrollLeft = (u.x + u.w / 2) * big.offsetWidth + big.offsetLeft - pan.clientWidth / 2;
        pan.scrollTop = (u.y + u.h / 2) * big.offsetHeight + big.offsetTop - pan.clientHeight / 2;
      });
    });
    if (names) big.addEventListener('click', e => {   // v3.09: a tap on a name: a ring + what the app read
      big.querySelectorAll('.pv-tag, .pv-ring').forEach(x => x.remove());
      const b = big.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      let hit = null, best = 1;
      for (const nm of names) for (const r of nm.rects) {
        if (x < r.x - 0.004 || x > r.x + r.w + 0.004 || y < r.y || y > r.y + r.h) continue;
        const d = Math.abs(y - r.y - r.h / 2);
        if (d < best) { best = d; hit = nm; }
      }
      if (!hit) return;
      hit.rects.forEach(r => big.append(box('pv-ring', { x: r.x - 0.005, y: r.y - 0.004, w: r.w + 0.01, h: r.h + 0.008 })));
      const tag = el('span', { class: 'pv-tag' + (hit.q ? ' q' : ''), id: 'pvTag', role: 'status' }, hit.label + (hit.q ? ' ?' : hit.kept ? '' : ' ✓'),
        el('small', { text: (hit.q ? t('g2.t.fix') + ' · ' : '') + t('fxs.of', { i: hit.i, n: opt.n }) }));
      Object.assign(tag.style, { left: fxPc(hit.rects[0].x), top: fxPc(hit.rects[0].y) });
      big.append(tag);
      const tr = tag.getBoundingClientRect(), pr = pan.getBoundingClientRect(), over = tr.right - pr.right + 8, under = pr.left + 8 - tr.left;   // keep it on the screen
      if (over > 0) tag.style.left = 'calc(' + fxPc(hit.rects[0].x) + ' - ' + Math.round(over) + 'px)';
      else if (under > 0) tag.style.left = 'calc(' + fxPc(hit.rects[0].x) + ' + ' + Math.round(under) + 'px)';
    });
    const dist = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const mid = e => { const b = pan.getBoundingClientRect(); return [(e.touches[0].clientX + e.touches[1].clientX) / 2 - b.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - b.top]; };
    pan.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: dist(e) || 1, z }; }, { passive: true });
    pan.addEventListener('touchmove', e => { if (e.touches.length === 2 && pinch) { e.preventDefault(); const [cx, cy] = mid(e); setZ(pinch.z * dist(e) / pinch.d, cx, cy); } }, { passive: false });
    pan.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
    pan.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const b = pan.getBoundingClientRect(); setZ(z * Math.exp(-e.deltaY / 300), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
    pan.addEventListener('dblclick', e => { const b = pan.getBoundingClientRect(); setZ(z > z0 * 0.9 && z > 1.05 ? 1 : z0, e.clientX - b.left, e.clientY - b.top); });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closePhotoView(); } });
    setTimeout(() => { try { shut.focus(); } catch (e) { /* ignore */ } }, 0);
  }
  // v3.09: "Close" takes the photo's history step back itself; onPop must not treat that step as a Back on the result (the v3.08
  // rule would then go on to the start screen: with the photo already gone it looked like a Back from the photo-read result)
  let photoBack = false;
  function closePhotoView(quiet) {
    const v = $('phView');
    if (!v) return;
    const from = v.lcFrom;
    v.remove();
    document.documentElement.classList.remove('noscroll');
    if (!quiet && history.state && history.state.photo) { photoBack = true; try { history.back(); } catch (e) { photoBack = false; } }
    if (from && from.isConnected) { try { from.focus(); } catch (e) { /* ignore */ } }
  }

  // v2.33: text the app read on the photos but did not take into the list: sentences after the list, pieces dropped as
  // running text. Not: text before the heading (product name), numbers, other-language lists (long pieces).
  function leftOut(frames, main) {
    const words = x => nrm(x).split(' ').filter(w => w.replace(/[0-9]/g, '').length >= 3);
    const have = new Set(words(main)), out = [];
    const strip = x => x.replace(new RegExp(HEAD_RE.source, 'giu'), ' ').replace(DOSE_HEAD, ' ').replace(LIST_END, ' ');
    const covered = x => { const w = words(strip(x)); return !w.length || w.filter(v => have.has(v)).length >= 0.6 * w.length; };
    const add = x => {
      x = x.replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:\-–]+$/g, '').trim();
      if (x.replace(/[^\p{L}]/gu, '').length < 3 || x.length > 140 || covered(x)) return;
      if (!out.some(o => nrm(o) === nrm(x))) out.push(x);
    };
    for (const f of frames || []) {
      let s = LCDB.splitGlued(String(f.read || '').replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/\s*\n\s*/g, ' '));
      const h = s.search(new RegExp(HEAD_RE.source, 'iu'));
      if (h > 0) s = s.slice(h);
      s = s.replace(LIST_END_NODOT, m => m + '\n');                 // "и др Регистрационен…": the list ends there
      for (const sent of s.split(/(?<=[.!?])\s+(?=\S)|\s*\n\s*/)) {
        if (covered(sent)) { for (const piece of sent.split(/[,;]\s*/)) add(piece); }
        else add(sent);
      }
    }
    return out.slice(0, LEFT_MAX);
  }

  // ---------- Teach the app (v2.12): "GLYCERN is Glycerin", saved on this phone for all products ----------
  function teachCard(r) {
    const no = (taughtFor(r.text) || {}).no;
    let s = misreadOf(r);
    if (s && (!s.inci || s.inci === no)) s = null;
    const choices = (r.choices || []).filter(n => n !== no);
    return el('div', { class: 'd-card teach', id: 'teachCard' },
      el('h3', { text: t('teach.title') }),
      s ? el('button', { class: 'btn btn-primary', type: 'button', id: 'teachYes', text: t('teach.yes', { name: niceName(s.inci) }), onclick: () => { teach(r.text, s.inci); closeDetail(); } })
        : choices.length ? [el('p', { text: t('teach.choose') }), ...choices.map((n, k) => el('button', { class: 'btn btn-ghost', type: 'button', id: 'teachChoice' + k, text: niceName(n), onclick: () => { teach(r.text, n); closeDetail(); } }))]
        : el('p', { text: t('teach.none') }),
      el('button', { class: 'btn ' + (s ? 'btn-ghost' : 'btn-primary'), type: 'button', id: 'teachOther', text: t(s ? 'teach.other' : 'teach.pick'), onclick: () => openPicker(r) }),
      el('p', { class: 'minor', text: t('teach.note') }));
  }
  // (b) the closest name has a warning: you decide, the app does not
  function askCard(r) {
    const a = r.ask, name = niceName(a.to);
    return el('div', { class: 'd-card teach', id: 'askCard' },
      el('h3', { text: t('ask.title') }),
      el('p', { text: t('ask.text', { from: a.from, name, level: levelName(a.level) || '' }) }),
      el('button', { class: 'btn btn-primary', type: 'button', id: 'askYes', text: t('teach.yes', { name }), onclick: () => { teach(r.text, a.to); closeDetail(); } }),
      el('button', { class: 'btn btn-ghost', type: 'button', id: 'askNo', text: t('ask.no'), onclick: () => openPicker(r) }),
      el('p', { class: 'minor', text: t('teach.note') }),
      (a.src.reasons || []).length ? el('div', { class: 'askif' }, el('h3', { text: t('ask.ifTitle', { name }) }), (a.src.reasons || []).map(reasonBlock)) : null);
  }
  // (a) corrected by the app: you can say it is wrong
  function autoCard(r) {
    return el('div', { class: 'd-card teach', id: 'autoCard' },
      el('p', {}, ...tNodes('d.auto', { from: el('em', { text: r.auto.from }), to: el('b', { text: niceName(r.auto.to) }) })),
      el('button', { class: 'btn btn-ghost', type: 'button', id: 'notThis', text: t('d.notThis'), onclick: () => { noAuto(r.text, r.auto.to); closeDetail(); } }));
  }
  function noAuto(text, to) {
    const k = teachKey(text);
    if (!k) return;
    const from = teachName(text);
    state.taught[k] = { from, to: '', no: to };
    store.set('taught', state.taught);
    renderTaught();
    settingsChanged();
    toast(t('toast.noAuto', { from }));
  }
  function taughtCard(r) {
    return el('div', { class: 'd-card teach', id: 'taughtCard' },
      el('p', {}, ...tNodes('d.taught', { from: el('em', { text: r.taught.from }), to: el('b', { text: niceName(r.src.name) }) })),
      el('button', { class: 'btn btn-ghost', type: 'button', id: 'undoTeach', text: t('d.undo'), onclick: () => { untaught(r.text); closeDetail(); } }));
  }
  // v2.89: the same without saving and redrawing (the "Fix N names" list saves once for all names)
  function teachQuiet(text, inci) {
    const k = teachKey(text);
    if (!k || !inci) return;
    state.taught[k] = { from: teachName(text), to: inci };
  }
  function teach(text, inci) {
    const k = teachKey(text);
    if (!k || !inci) return;
    const from = teachName(text);
    state.taught[k] = { from, to: inci };
    store.set('taught', state.taught);
    renderTaught();
    settingsChanged();   // result, History and Favourites are checked again with the new name
    toast(t('toast.taught', { from, to: niceName(inci) }));
  }
  function untaught(text) {
    const k = teachKey(text), item = state.taught[k];
    if (!item) return;
    delete state.taught[k];
    store.set('taught', state.taught);
    renderTaught();
    settingsChanged();
    toast(t('toast.untaught', { from: item.from }));
  }
  function untaughtKey(k) {            // v3.25: a food name (its key is the whole name)
    const item = state.taught[k];
    if (!item) return;
    delete state.taught[k];
    store.set('taught', state.taught);
    renderTaught();
    settingsChanged();
    toast(t('toast.untaught', { from: item.from }));
  }
  // My list: "Taught names" fold
  function renderTaught() {
    const box = $('taughtList');
    if (!box) return;
    const items = Object.entries(state.taught).sort((x, y) => x[1].from.localeCompare(y[1].from));
    renderListCards();
    box.replaceChildren(...(items.length ? items.map(([k, v]) => el('div', { class: 'lrow taughtrow' },
      el('div', { class: 'lt' }, el('s', { text: v.from }), ' → ', el('b', { text: v.food ? (v.keep ? t('rd.keptAs') : v.to) : v.to ? niceName(v.to) : t('taught.noAuto') })),
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': t('taught.del', { from: v.from }), onclick: () => (v.food ? untaughtKey(k) : untaught(v.from)) }, icon(ICON.close))))
      : [el('p', { class: 'empty', text: t('taught.empty') })]));
  }
  // "Another ingredient…": the Find screen chooses the ingredient for this label name
  let pickFor = null, pickTyped = false;   // pickTyped: the Find box still holds the label name
  function openPicker(r) {
    pickFor = { text: r.text, from: teachName(r.text) };
    pickTyped = true;
    hideDetail();
    try { history.replaceState({ tab: 'scan', view: 'search', pick: 1, code: state.current && state.current.p.code }, ''); } catch (e) { /* ignore */ }
    showPanel('searchPanel');
    $('searchInput').value = pickFor.from;
    renderSearch();
    $('searchInput').focus();
    packNames().catch(() => {});   // v2.53: ready before the first letters
  }
  // Only cosmetic names. A food additive name in another language leads to its cosmetic name
  // ("Bienenwachs" = E901, whose English name "beeswax" is the cosmetic name BEESWAX).
  function pickHits(hits) {
    const out = [], seen = new Set();
    const add = h => { if (!seen.has(h.name)) { seen.add(h.name); out.push(h); } };
    for (const h of hits) {
      if (h.kind === 'cosmetic') add(h);
      else for (const name of LCDB.foodToCosmetic(h.id)) add({ kind: 'cosmetic', id: name, name, level: 'n' });
    }
    return out;
  }
  function pickChoose(name) {
    const pf = pickFor;
    if (!pf) return;
    pickFor = null;
    teach(pf.text, name);
    if (history.state && history.state.pick) { try { history.back(); } catch (e) { /* ignore */ } }
  }

  // ---------- Read a label (free share flow) ----------
  let labelFor = null; // product or {code} the label belongs to
  let kindTouched = false, kindTimer = null;

  // Food, cosmetic or household? Guessed from the names in the text; you can always change it.
  const SKIN_WORDS = /auf der haut|äußerlich|aeusserlich|arzneimittel|apothekenpflichtig|for external use|for topical use|dermatolog|shampoo|na kožu|за външно/i;
  const CHEM_NAME = /oxyethylen|polypeptid|succinat|glucopyranosid|cocosfettsäure|macrogol|hydroxyethyl|dioxoimidazolidin/i;
  function guessKind(text) {
    const segs = LCDB.splitIngredients(text).filter(s => /\p{L}{2}/u.test(s));
    if (segs.length < 3) return null;
    const det = segs.filter(s => detergentTerm(s)).length;
    if (det >= 2 || (det >= 1 && DET_RANGE.test(text))) return { kind: 'household', n: det, of: segs.length };
    // v2.19.1: words that only a skin product / medicine has, or several chemical names: cosmetic, even when the read is bad
    const chem = segs.filter(x => CHEM_NAME.test(x)).length;
    if (SKIN_WORDS.test(text) || chem >= 3) return { kind: 'cosmetic', n: 0, of: segs.length, skin: true };
    const rows = LCDB.checkCosmetic(text, LANG);
    let cos = rows.filter(r => r.found || r.fragrance || taughtFor(r.text)).length;
    // A badly read cosmetic list: names that are one or two letters off count too
    if (cos / segs.length < 0.6 && cos / segs.length >= 0.25) cos += rows.filter(r => !r.found && !r.fragrance && LCDB.suggestCosmetic(r.text)).length;
    // v2.20.3: names that exist in the cosmetic data but are no food additive (Cetyl Alcohol, Panthenol, Allantoin ...): four or more = a cream, even if Glycerin / Citric Acid also fit food
    const cosOnly = rows.filter(r => r.found && !taughtFor(r.text) && !LCDB.knownFood(r.text) && !(LCDB.checkFood(r.text, LANG).additives || []).length).length;
    if (cosOnly >= 4 && cosOnly / segs.length >= 0.25) return { kind: 'cosmetic', n: cos, of: segs.length };
    // v2.21: plain food names (Weizenmehl, Zucker, Манитол ...) that the cosmetic data does not know: a food
    const foodOnly = rows.filter(r => !r.fragrance && LCDB.knownFood(r.text)).length;
    if (foodOnly >= 4 && foodOnly / segs.length >= 0.5) return { kind: 'food', n: cos, of: segs.length };
    return cos / segs.length >= 0.6 ? { kind: 'cosmetic', n: cos, of: segs.length } : { kind: 'food', n: cos, of: segs.length };
  }
  // v2.72 (database check, 1 Dec): Open Food Facts has some creams, shampoos and toothpastes as food ("Aqua, Parfum ...").
  // Such a list is checked as a cosmetic. Only with a clear cosmetic name (Aqua, Parfum, PEG-..., CI 12345 ...) AND the
  // usual cosmetic guess, so that short food lists ("Wasser, Meersalz") stay food.
  const INCI_MARK = /(?:^|[^\p{L}])(?:aqua|parfum|alcohol denat|paraffinum|dimethicone|cetearyl|laureth|peg-\d+|ci ?\d{5}|petrolatum|cocamidopropyl|butyrospermum)(?![\p{L}])/iu;
  function dbKind(kind, text) {
    // v2.74: Open Beauty Facts also has washing-up liquids and detergents ("5-15 % anionische Tenside, Seife, Duftstoffe"):
    // a list with the EU detergent words is checked as a household product (the words are known there, an EU cosmetics ban is orange)
    if (kind === 'cosmetic' && window.LCDB) { try { const g = guessKind(text || ''); return g && g.kind === 'household' ? 'household' : kind; } catch (e) { return kind; } }
    if (kind !== 'food' || !INCI_MARK.test(text || '') || !window.LCDB) return kind;
    try { const g = guessKind(text); return g && g.kind === 'cosmetic' ? 'cosmetic' : kind; } catch (e) { return kind; }
  }
  function updateKindGuess() {
    const note = $('kindNote');
    if (kindTouched) { note.hidden = true; return; }
    const g = guessKind($('labelText').value);
    if (!g) { note.hidden = true; return; }
    document.querySelectorAll('input[name="kind"]').forEach(i => { i.checked = i.value === g.kind; });
    note.textContent = t(g.skin ? 'kind.guess.skin' : 'kind.guess.' + g.kind, { n: g.n, of: g.of });
    note.hidden = false;
  }

  // ---------- Fix suggestions: names the photo reader got a little wrong (cosmetics / household) ----------
  let fixTimer = null;
  const labelKind = () => (document.querySelector('input[name="kind"]:checked') || {}).value || 'food';
  function fixList(text) {
    const kind = labelKind();
    if (kind === 'food' || !text.trim()) return [];
    const out = [], seen = new Set();
    for (const r of LCDB.checkCosmetic(text, LANG)) {
      if (r.found || (kind === 'household' && detergentTerm(r.text)) || taughtFor(r.text)) continue;
      const s = LCDB.suggestCosmetic(r.text);
      if (!s || seen.has(s.from)) continue;
      seen.add(s.from);
      // Same style of letters as on the label: "Glycern" -> "Glycerin", "GLYCERN" -> "GLYCERIN"
      const lower = (s.from.match(/\p{Ll}/gu) || []).length, upper = (s.from.match(/\p{Lu}/gu) || []).length;
      s.to = lower > upper ? s.to.toLowerCase().replace(/(^|[\s\-\/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : s.to;
      out.push(s);
      if (out.length === 12) break;
    }
    return out;
  }
  function renderFixes() {
    const box = $('fixBox');
    if (!box) return;
    const list = DBINFO ? fixList($('labelText').value) : [];
    box.hidden = !list.length;
    if (!list.length) { box.replaceChildren(); return; }
    box.replaceChildren(
      el('p', { class: 'fixhead', text: tn('fix.head', list.length) }),
      el('ul', {}, list.map(f => el('li', {},
        el('span', { class: 'fixpair' }, el('s', { text: f.from }), el('b', { text: f.to })),
        el('button', { class: 'fixok', type: 'button', 'aria-label': t('fix.one', { from: f.from, to: f.to }), title: t('fix.one', { from: f.from, to: f.to }), onclick: () => applyFixes([f]) },
          icon(ICON.ok))))),
      ...(list.length > 1 ? [el('button', { class: 'btn btn-ghost fixall', type: 'button', id: 'fixAll', text: t('fix.all', { n: list.length }), onclick: () => applyFixes(list) })] : [])   // v2.70: no "null" text with 1 fix
    );
  }
  // Replace the name only where it stands alone (not inside a longer word).
  function replaceWhole(text, from, to) {
    let i = -1;
    while ((i = text.indexOf(from, i + 1)) >= 0) {
      const b = text[i - 1] || ' ', a = text[i + from.length] || ' ';
      if (!/[\p{L}\p{N}]/u.test(b) && !/[\p{L}\p{N}]/u.test(a)) return text.slice(0, i) + to + text.slice(i + from.length);
    }
    return text;
  }
  function applyFixes(list) {
    const ta = $('labelText');
    let v = ta.value;
    for (const f of list) v = replaceWhole(v, f.from, f.to);
    ta.value = v;
    toast(tn('fix.done', list.length));
    renderFixes();
    updateKindGuess();
  }

  function openLabel(p, keepStatus) {
    if (ocrBusy || partsBusy) {   // v2.85: a label is being read: show it (it goes on); the next label after it is done
      if (currentTab !== 'scan') setTab('scan');
      showPanel('labelPanel');
      if (!history.state || history.state.view !== 'label') pushState({ tab: 'scan', view: 'label' });
      if (p) toast(t('rd.wait'));
      return;
    }
    labelFor = p && p.code ? p : null;
    capMode = false;                                // v2.91
    edgeStop();                                     // v2.93
    labelGen++;                                     // v2.76: a read still running from before is dropped
    againStop();                                    // v3.20
    rdReset(); $('cropBox').classList.remove('auto', 'drag', 'moving');   // v3.30
    const keep = keepStatus && !$('status').hidden;
    showPanel('labelPanel');
    pickCode = null;
    $('pickBox').hidden = true;
    $('nfSearchRow').hidden = true;
    setLabelTitle();
    if (keep) $('status').hidden = false;
    if (!history.state || history.state.view !== 'label') pushState({ tab: 'scan', view: 'label' });
    const panel = $('labelPanel');
    $('labelText').value = '';
    lastRead = null; prevPart = null; joinNext = false; collect = null; camOpen = false; stopPhotoCam(); clearParts();
    $('photoCam').hidden = true;
    setPhotoMode(false);
    // v2.64: "Add 2nd photo" moved here from the ⋯ menu ("Photo again" on a product read from a photo)
    $('addSecondRow').hidden = !(labelFor && labelFor.source === 'label' && labelFor.read && labelFor.read.photo && labelFor.ingredientsText);
    renderFixes();
    ocrFile = null;
    $('ocrArea').hidden = true;
    $('claudeBox').open = false;
    pasteMode(false);                                                     // v3.40: the text part shows only for "Paste" and "Fix the text"
    ocrStatus('');
    const kind = (p && p.kind) || 'food';
    document.querySelectorAll('input[name="kind"]').forEach(i => { i.checked = i.value === kind; });
    kindTouched = !!(p && p.kind && p.ingredientsText);   // "Read again" on a known product: keep its type
    $('kindNote').hidden = true;
    $('labelLead').textContent = labelFor && isBarcode(labelFor.code)
      ? t('label.leadFor', { code: labelFor.code }) : '';   // v2.36: the general line went (fewer things); the barcode line stays
    // v2.79 (user 3 Dec): the photo stays first also for an unknown barcode (v2.37 put "Type" first)
    panel.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  // ---------- v2.35: Type the ingredients ----------
  // Two letters -> names the app knows (yours first) -> one tap adds the name; the list is checked at every step, offline.
  // A name the data does not know is added as typed and shows grey "no data" (never "nothing found").
  let typeFor = null, typeItems = [], typeKind = 'food', typeQ = '';
  const TYPE_SUG = 5, TYPE_MIN = 2, TYPE_KEEP = 400;
  const typedProduct = (items, kind) => ({ code: 'type-preview', kind, source: 'label', read: { typed: true }, ingredientsText: items.join(', '), tags: [], allergens: [], analysis: [] });
  function typedNames() { const m = store.get('typedNames', {}); return m && typeof m === 'object' ? m : {}; }
  function rememberTyped(names) {
    const m = typedNames(), now = Date.now();
    for (const n of names) { const k = nrm(n); if (!k) continue; const o = m[k] || { n, c: 0 }; o.n = n; o.c++; o.t = now; m[k] = o; }
    const keys = Object.keys(m);
    if (keys.length > TYPE_KEEP) keys.sort((a, b) => (m[a].c - m[b].c) || (m[a].t - m[b].t)).slice(0, keys.length - TYPE_KEEP).forEach(k => delete m[k]);
    store.set('typedNames', m);
  }
  let typeOpenFocus = false;   // v2.36: the focus that comes with opening the screen does not start typing mode
  function openType(p) {
    typeFor = p && p.code ? p : null;
    const base = typeFor ? (productBy(typeFor.code) || typeFor) : null;
    typeKind = (base && base.kind) || 'food';
    typeItems = base && base.ingredientsText && base.read && base.read.typed ? LCDB.splitIngredients(base.ingredientsText).map(x => x.trim()).filter(Boolean) : [];
    typeQ = '';
    showPanel('typePanel');
    if (!history.state || history.state.view !== 'type') pushState({ tab: 'scan', view: 'type' });
    $('typeInput').value = '';
    renderType();
    typeOpenFocus = document.activeElement !== $('typeInput');
    try { $('typeInput').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    typeOpenFocus = false;   // the focus event runs at once; never keep the flag for a later tap
  }
  // One short line under a typed name: E-number, your list, the allergen, or the colour reason; "no data" for an unknown name.
  function typeRowWhy(r, skipE) {
    if (!r) return '';
    if (r.typedUnknown || isUnknown(r)) return t('g.nodata');
    const parts = [];
    if (r.kind === 'food') {
      if (!skipE) (r.additives || []).forEach(a => parts.push(a.e));
      if (r.mine) parts.push(t('chip.mine'));
      const al = (r.allergens || []).map(a => a.name);
      if (al.length) parts.push(t(r.tickedAllergens && r.tickedAllergens.length ? 'chip.yourAlg' : 'chip.alg') + ': ' + al.join(', '));
      else if (!r.mine && (r.group === 'red' || r.group === 'orange')) parts.push(chipOf(r));
    } else {
      const c = chipOf(r), w = whyOf(r);
      if (c) parts.push(c);
      if (w && w !== c) parts.push(w);
    }
    return [...new Set(parts.filter(Boolean))].join(' · ');
  }
  function renderType() {
    document.querySelectorAll('#typeKind .seg').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === typeKind)));
    $('typeLead').textContent = typeFor && isBarcode(typeFor.code) ? t('status.barcode', { code: typeFor.code }) : '';   // v3.40: no help text
    $('typeLead').hidden = !$('typeLead').textContent;
    $('typeSave').classList.toggle('off', !typeItems.length);             // grey until there is a name (a tap says what is missing)
    $('typeSave').setAttribute('aria-disabled', String(!typeItems.length));
    const a = typeItems.length ? analyze(typedProduct(typeItems, typeKind)) : null;
    const v = a ? a.verdict : 'none';
    const live = $('typeLive');
    live.className = 'tlive v-' + v;
    live.hidden = !a;                                                     // v3.40: the answer shows from the first name on
    live.replaceChildren(...!a ? [] : [el('span', { class: 'qi' }, icon(QA_ICON[v] || ICON.plus)),
      el('div', { class: 'tlx' },
        el('b', { id: 'typeWord', text: t('v.' + v) }),
        el('small', { text: tn('type.n', typeItems.length) }),
        a.rows.length ? el('div', { class: 'qchips' }, GROUPS.filter(g => a.counts[g]).map(g => el('span', { class: 'qchip g-' + g },
          el('i', { 'aria-hidden': 'true' }), el('span', {}, el('b', { text: String(a.counts[g]) }), ' ' + t('legend.' + g))))) : null)]);
    $('typeHead').textContent = t('type.list') + (typeItems.length ? ' (' + typeItems.length + ')' : '');
    $('typeHead').hidden = !typeItems.length;
    renderTypeChips();
    const rows = a ? a.rows : [];
    $('typeList').replaceChildren(...typeItems.map((txt, i) => {
      const r = rows.find(x => x.pos === i + 1), why = typeRowWhy(r);
      return el('li', {}, el('div', { class: 'qrow' },
        rdot(r),
        el('span', { class: 'qtx' }, el('strong', { text: cap(txt) }), why ? el('small', { text: why }) : null),
        el('button', { class: 'tx', type: 'button', 'aria-label': t('type.remove', { name: txt }), title: t('type.remove', { name: txt }),
          onclick: () => { typeItems.splice(i, 1); renderType(); renderTypeSug(); } }, icon(ICON.close))));
    }));
  }
  // v2.37: when the field is empty, your most-used names (then common ones) as chips: one tap adds a name
  const COMMON = {
    food: { bg: ['сол', 'захар', 'вода', 'пшенично брашно', 'слънчогледово масло', 'мляко', 'яйца', 'царевично нишесте'],
            de: ['Salz', 'Zucker', 'Wasser', 'Weizenmehl', 'Sonnenblumenöl', 'Milch', 'Eier', 'Maisstärke'],
            en: ['salt', 'sugar', 'water', 'wheat flour', 'sunflower oil', 'milk', 'eggs', 'corn starch'] },
    cosmetic: ['aqua', 'glycerin', 'parfum', 'sodium laureth sulfate', 'cocamidopropyl betaine', 'sodium chloride', 'citric acid', 'phenoxyethanol'],
    household: ['aqua', 'sodium laureth sulfate', 'parfum', 'sodium chloride', 'citric acid', 'limonene', 'sodium citrate', 'benzisothiazolinone']
  };
  const TYPE_CHIPS = 8;
  function typeChipNames() {
    const have = new Set(typeItems.map(nrm)), out = [], seen = new Set();
    const push = n => { const k = nrm(n); if (!k || have.has(k) || seen.has(k) || out.length >= TYPE_CHIPS) return; seen.add(k); out.push(n); };
    Object.values(typedNames()).filter(o => o && o.n && o.c >= 2).sort((x, y) => y.c - x.c || y.t - x.t).forEach(o => push(o.n));
    const c = COMMON[typeKind] || COMMON.food;
    (Array.isArray(c) ? c : (c[LANG] || c.en)).forEach(push);
    return out;
  }
  function renderTypeChips() {
    const box = $('typeChips');
    if (!box) return;
    const names = typeQ.trim() ? [] : typeChipNames();
    box.hidden = !names.length;
    $('typeChipRow').replaceChildren(...names.map(n => {
      const r = analyze(typedProduct([n], typeKind)).rows.find(z => z.pos === 1);
      return el('button', { type: 'button', class: 'tchip', onclick: () => addTyped(n) }, rdot(r), cap(n));
    }));
  }
  function typeSuggestions(q) {
    const nq = nrm(q);
    if (nq.replace(/ /g, '').length < TYPE_MIN) return [];
    const match = n => { const k = nrm(n); return k.startsWith(nq) || k.includes(' ' + nq); };
    const have = new Set(typeItems.map(nrm));
    const mine = Object.values(typedNames()).filter(o => o && o.n && match(o.n) && !have.has(nrm(o.n))).sort((x, y) => y.c - x.c || y.t - x.t).slice(0, 3).map(o => ({ name: o.n, e: null, mine: true }));
    const seen = new Set(mine.map(x => nrm(x.name)));
    const rest = LCDB.suggestNames(q, typeKind, TYPE_SUG + 3, LANG).filter(x => { const k = nrm(x.name); if (seen.has(k) || have.has(k)) return false; seen.add(k); return true; });
    return mine.concat(rest).slice(0, TYPE_SUG);
  }
  function renderTypeSug() {
    const q = typeQ.trim(), box = $('typeSug');
    const list = typeSuggestions(q);
    const exact = list.some(x => nrm(x.name) === nrm(q));
    const items = list.map((x, i) => {
      const r = analyze(typedProduct([x.name], typeKind)).rows.find(z => z.pos === 1);
      const g = r ? r.group : 'nodata', why = x.mine ? t('type.mine') : (g !== 'green' ? typeRowWhy(r, true) : '');
      const label = (x.e ? x.e + ' · ' : '') + cap(x.name), k = label.toLowerCase().indexOf(q.toLowerCase());
      const nameEl = k >= 0 ? el('span', { class: 'nm' }, label.slice(0, k), el('mark', { text: label.slice(k, k + q.length) }), label.slice(k + q.length)) : el('span', { class: 'nm', text: label });
      return el('li', {}, el('button', { type: 'button', class: 'tsrow' + (i === 0 ? ' first' : ''), onclick: () => addTyped(x.name) },
        rdot(r, g), nameEl, why ? el('small', { text: why }) : null));
    });
    if (q.length >= TYPE_MIN && !exact) items.push(el('li', {}, el('button', { type: 'button', class: 'tsrow tsfree', id: 'typeFree', onclick: () => addTyped(q) },
      el('i', { class: 'dot g-nodata', 'aria-hidden': 'true' }), el('span', { class: 'nm', text: t('type.free', { text: q }) }))));
    box.replaceChildren(...items);
    box.hidden = !items.length;
    renderTypeChips();
  }
  function addTyped(text) {
    const have = new Set(typeItems.map(nrm));
    for (const part of String(text).split(/[,;]+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => /\p{L}/u.test(x))) {
      const k = nrm(part);
      if (!k || have.has(k)) continue;
      have.add(k); typeItems.push(part);
    }
    typeQ = ''; $('typeInput').value = '';
    renderType(); renderTypeSug();
    try { $('typeInput').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function saveTyped() {
    if (!typeItems.length) { toast(t('toast.typeEmpty')); return; }
    const code = typeFor && typeFor.code ? typeFor.code : 'label-' + Date.now();
    const base = productBy(code);
    const text = typeItems.join(', ');
    const p = {
      code, kind: typeKind, kindSet: true, source: 'label',
      name: (base && base.name) || '', brand: (base && base.brand) || '', image: (base && base.image) || '',
      ingredientsText: text, read: { typed: true }, texts: [text], tags: [], allergens: [], analysis: [],
      nutriscore: (base && base.nutriscore) || null, nova: (base && base.nova) || null, updated: null, fetchedAt: Date.now(), url: ''
    };
    rememberTyped(typeItems);
    saveProduct(p);
    buzzNext = true;
    showProduct(p);
  }

  // ---------- Find one ingredient (offline) ----------
  let searchTimer = null;

  function openSearch() {
    if (pickFor || pickTyped) { pickFor = null; pickTyped = false; $('searchInput').value = ''; }
    showPanel('searchPanel');
    if (!history.state || history.state.view !== 'search') pushState({ tab: 'scan', view: 'search' });
    renderSearch();
    $('searchInput').focus();
    packNames().catch(() => {});   // v2.53: ready before the first letters
  }

  // One result -> the same row the result screen uses, with your settings applied.
  function searchRow(hit, q) {
    const p = hit.kind === 'cosmetic' ? { kind: 'cosmetic', ingredientsText: hit.name } : { kind: 'food', ingredientsText: hit.id.toUpperCase() };
    const row = analyze(p).rows[0];
    if (!row) return null;
    row.fromSearch = true;
    row.pos = null;
    if (hit.kind === 'food' && row.additives && row.additives[0]) {
      const ad = row.additives[0];
      // v2.70: the name in the language you typed ("Натриев бензоат", "Natriumbenzoat"); the app-language name goes small below.
      // v2.71 (user 30 Nov: "when searching cyrillic show cyrillic names, and latin latin ones … only these 3 languages"):
      // Cyrillic typed -> the Bulgarian name; Latin typed -> the English or German name you typed, else English (German if the
      // app is in German). Only EN / DE / BG names are shown; an E-number alone keeps the app language.
      let main = ad.name;
      if (/\p{L}{2}/u.test(String(q || '').replace(/^\s*e\s?\d.*$/i, ''))) {
        if (/[\u0400-\u04FF]/.test(q)) main = hit.lang === 'bg' && hit.hit ? hit.hit : LCDB.addName(hit.id, 'bg') || ad.name;
        else main = hit.hit && (hit.lang === 'en' || hit.lang === 'de') ? hit.hit : LCDB.addName(hit.id, LANG === 'de' ? 'de' : 'en') || ad.name;
      }
      row.label = cap(main) + ' (' + ad.e + ')';
      if (LCDB.norm(main) !== LCDB.norm(ad.name)) row.alsoName = cap(ad.name);
    }
    return row;
  }

  function renderSearch() {
    const q = $('searchInput').value.trim();
    const list = $('searchList'), info = $('searchInfo');
    const panel = $('searchPanel');
    panel.querySelector('h2').textContent = pickFor ? t('teachPick.title', { name: pickFor.from }) : t('search.title');
    panel.querySelector('.lead').textContent = t(pickFor ? 'teachPick.lead' : 'search.lead');
    if (!DBINFO) { info.textContent = t(DBINFO === null ? 'status.dbLoading' : 'status.dbFail'); list.replaceChildren(); return; }
    if (q.length < 2) { info.textContent = t('search.hint'); list.replaceChildren(); return; }
    const hits = LCDB.search(q, 30, LANG);
    const rows = (pickFor ? pickHits(hits) : hits).map(h => { const r = searchRow(h, q); if (r) r.hitName = h.name; return r; }).filter(Boolean);
    const ingr = rows.map(r => {
      const chip = chipOf(r);
      const kind = t(r.kind === 'cosmetic' ? 'search.kindCosShort' : 'search.kindFoodShort');
      const detail = r.kind === 'food' && r.additives && r.additives[0] ? (r.additives[0].classes || []).join(', ') : whyOf(r);
      const why = [r.alsoName, kind, detail].filter(Boolean).join(' · ');
      return el('li', {},
        el('button', { class: 'row-btn', type: 'button', onclick: e => (pickFor ? pickChoose(r.hitName) : openDetailRow(r, e.currentTarget)) },
          el('span', { class: 'dot g-' + r.group, 'aria-hidden': 'true' }),
          el('span', { class: 'main' },
            chip ? el('span', { class: 'chip g-' + r.group, text: chip }) : null,
            el('strong', { text: r.label }),
            el('span', { class: 'why', text: why })),
          icon(ICON.chev, 'chev')));
    });
    if (pickFor) {
      info.textContent = rows.length ? '' : t('search.none');
      list.replaceChildren(...ingr);
      return;
    }
    // v2.53: products by name: our list + saved products + the offline pack; online after "Search"
    const prods = productHits(q);
    const code = q.replace(/\s/g, '');
    const items = [];
    if (/^\d{8,14}$/.test(code)) items.push(el('li', {}, el('button', { class: 'row-btn', type: 'button', onclick: () => lookup(code) },
      el('span', { class: 'dot g-grey', 'aria-hidden': 'true' }), el('span', { class: 'main' }, el('strong', { text: t('search.code', { code }) })), icon(ICON.chev, 'chev'))));
    if (prods.length || prodState.prep) {
      items.push(el('li', { class: 'sechead', text: t('search.products') }));
      const shown = prodState.more ? prods.slice(0, 30) : prods.slice(0, 6);
      items.push(...shown.map(prodRow));
      if (prods.length > shown.length) items.push(el('li', { class: 'morerow' }, el('button', { class: 'linkbtn', type: 'button', text: t('search.more', { n: prods.length - shown.length }), onclick: () => { prodState.more = true; renderSearch(); } })));
      if (prodState.prep) items.push(el('li', { class: 'note', text: t('search.prep') }));
    }
    if (prods.length || prodState.prep || online.q === q) {
      items.push(onlineBlock(q));
      if (ingr.length) items.push(el('li', { class: 'sechead', text: t('search.ingr') }), ...ingr);
    } else {                                                            // only ingredients (e.g. "E 250"): they come first
      items.push(...ingr);
      if (nameWords(q).some(w => /\p{L}{3}/u.test(w))) items.push(onlineBlock(q));   // no online product search for "E 250"
    }
    info.textContent = prods.length || rows.length || online.q === q ? '' : t('search.none');
    list.replaceChildren(...items);
  }

  // ---------- v2.53: products by name ----------
  // Offline: our list, saved products and the offline pack (a name index is made once per pack update
  // and kept with the pack). Online: Open Food Facts + Open Beauty Facts, only when you tap Search
  // (their search allows about 10 searches a minute).
  const prodState = { q: null, pack: [], busy: false, prep: false, more: false };
  let online = { q: null, state: '', rows: [] };
  // v2.57: one spelling for Latin and Cyrillic names, so "lutenitsa" finds "Лютеница" and "шоколад" finds "Schokolade".
  // Cyrillic -> Latin (Bulgarian way), then sounds that are written in different ways become one (zh/ch/sh/ts/yu/ya …).
  const CYR_LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
    р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: '', ю: 'yu', я: 'ya', ё: 'e', э: 'e', ы: 'i', і: 'i', ї: 'i', є: 'e', ґ: 'g' };
  function searchKey(s) {
    return LCDB.norm(s).replace(/[а-яёіїєґ]/g, c => (CYR_LAT[c] !== undefined ? CYR_LAT[c] : c))
      .replace(/sch/g, 's').replace(/sht/g, 'st').replace(/zh/g, 'z').replace(/ch/g, 'c').replace(/sh/g, 's').replace(/t[sz]/g, 'c')
      .replace(/([bcdfghklmnprstvz])[jy]([au])/g, '$1$2').replace(/[jy]/g, 'i').replace(/ck/g, 'k').replace(/ph/g, 'f')
      .replace(/w/g, 'v').replace(/q/g, 'k').replace(/([a-z])\1+/g, '$1');
  }
  const nameWords = q => searchKey(q).split(' ').filter(w => w.length >= 2 || /\d/.test(w));
  function productHits(q) {
    const words = nameWords(q);
    if (!words.length) return [];
    if (prodState.q !== q) { prodState.q = q; prodState.pack = []; prodState.more = false; findInPack(q, words); }
    const seen = new Set(), out = [];
    const add = (p, where) => {
      if (!p || !p.code || seen.has(p.code)) return;
      const txt = ' ' + searchKey([p.brand, p.name].join(' '));
      if (!words.every(w => txt.includes(w))) return;
      seen.add(p.code);
      out.push({ p, where, starts: words.filter(w => txt.includes(' ' + w)).length });
    };
    OWN.forEach(o => add(ownProduct(o), 'own'));
    Object.values(state.products).forEach(p => add(applyName(Object.assign({}, p)), 'saved'));
    const local = out.sort((a, b) => b.starts - a.starts);
    return local.concat(prodState.pack.filter(x => !seen.has(x.p.code)));
  }
  async function findInPack(q, words) {
    let idx;
    try {
      const timer = setTimeout(() => { if (prodState.q === q && !nameIdx) { prodState.prep = true; renderSearch(); } }, 300);
      idx = await packNames();
      clearTimeout(timer);
    } catch (e) { idx = []; }
    const was = prodState.prep;
    prodState.prep = false;
    if (prodState.q !== q) return;
    const hits = searchNames(idx, words, 30);
    let found = [];
    if (hits.length) {
      try {
        const meta = await packMeta(), db = await packDb(), tx = db.transaction([...new Set(hits.map(h => h.part))]);
        found = (await Promise.all(hits.map(async h => {
          const rec = await idbReq(tx.objectStore(h.part).get(h.code));
          return rec ? { p: applyName(packProduct(h.code, rec, meta[h.part] && meta[h.part].date)), where: 'pack' } : null;   // v2.58: your own name wins
        }))).filter(Boolean);
      } catch (e) { found = []; }
    }
    if (prodState.q !== q) return;
    prodState.pack = found;
    if (found.length || was) renderSearch();
  }
  let nameIdx = null, nameIdxP = null;
  function packNames() {
    if (!nameIdxP) nameIdxP = loadNames().finally(() => { nameIdxP = null; });
    return nameIdxP;
  }
  async function loadNames() {
    const meta = await packMeta(), parts = PACK_PARTS.filter(p => meta[p]);
    if (!parts.length) return [];
    const stamp = 'k2|' + parts.map(p => p + ':' + meta[p].date + ':' + (meta[p].n || '')).join(',');   // k2: v2.57 name key (old index is made again)
    if (nameIdx && nameIdx.stamp === stamp) return nameIdx.parts;
    const db = await packDb();
    let saved = null;
    try { saved = await idbReq(db.transaction('meta').objectStore('meta').get('names')); } catch (e) { /* none yet */ }
    let list = saved && saved.stamp === stamp ? saved.parts : null;
    if (!list) {
      list = [];
      for (const part of parts) list.push({ part, hay: await buildNames(db, part) });
      try { db.transaction('meta', 'readwrite').objectStore('meta').put({ stamp, parts: list }, 'names'); } catch (e) { /* kept in memory only */ }
    }
    list = list.map(x => ({ part: x.part, hay: x.hay, starts: lineStarts(x.hay) }));
    nameIdx = { stamp, parts: list };
    return list;
  }
  // One line per product: code, "+" (has ingredients) or "-", then brand + name in search form (searchKey).
  async function buildNames(db, part) {
    const out = [], N = 5000;
    let last = null;
    for (;;) {
      const st = db.transaction(part).objectStore(part), range = last === null ? null : IDBKeyRange.lowerBound(last, true);
      const [keys, vals] = await Promise.all([idbReq(st.getAllKeys(range, N)), idbReq(st.getAll(range, N))]);
      for (let i = 0; i < keys.length; i++) {
        const r = vals[i];
        if (!r || !r[1]) continue;
        const txt = searchKey((r[2] || '') + ' ' + r[1]);
        if (txt) out.push(keys[i] + (r[3] ? '+' : '-') + txt);
      }
      if (keys.length < N) break;
      last = keys[keys.length - 1];
    }
    return '\n' + out.join('\n') + '\n';
  }
  function lineStarts(h) {
    const a = [];
    for (let i = h.indexOf('\n'); i >= 0; i = h.indexOf('\n', i + 1)) a.push(i);
    return Int32Array.from(a);
  }
  function searchNames(list, words, max) {
    const anchor = words.reduce((a, b) => (b.length > a.length ? b : a), '');
    const out = [];
    for (const x of list) {
      const h = x.hay, st = x.starts;
      for (let pos = h.indexOf(anchor); pos >= 0 && out.length < 400;) {
        let lo = 0, hi = st.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (st[mid] < pos) lo = mid; else hi = mid - 1; }
        const a = st[lo] + 1, b = st[lo + 1], line = h.slice(a, b), m = line.search(/[+-]/);
        const txt = ' ' + line.slice(m + 1);
        if (m > 0 && pos > a + m && words.every(w => txt.includes(w))) {
          const score = words.filter(w => txt.includes(' ' + w)).length * 2 + (line[m] === '+' ? 3 : 0) - txt.length / 200;
          out.push({ code: line.slice(0, m), part: x.part, score });
        }
        pos = h.indexOf(anchor, b);
      }
    }
    return out.sort((p, q) => q.score - p.score).slice(0, max);
  }
  function prodRow(x) {
    const p = x.p, has = !!(p.ingredientsText || (p.texts && p.texts.length));
    const v = has ? analyze(p).verdict : 'unknown';
    const where = x.where === 'own' ? t('src.ownShort') : x.where === 'saved' ? t('pick.saved') : x.where === 'pack' ? t('search.pack') : t(p.source === 'obf' ? 'src.obf' : 'src.off');
    const open = () => {
      if (x.where === 'online') { saveProduct(p); showProduct(p); }
      else if (x.where === 'own' || !isBarcode(p.code)) showProduct(x.where === 'own' ? p : (productBy(p.code) || p));
      else lookup(p.code);
    };
    return el('li', { class: x.where === 'own' ? 'own' : null },
      el('button', { class: 'row-btn', type: 'button', onclick: open },
        el('span', { class: 'dot ' + VERDICT_DOT[v], 'aria-hidden': 'true' }),
        el('span', { class: 'main' },
          el('strong', { text: p.name || p.brand || t('ph.unnamed') }),
          el('span', { class: 'why', text: [brandOf(p), where, has ? t('v.' + v) : t('search.noText')].filter(Boolean).join(' · ') })),
        icon(ICON.chev, 'chev')));
  }
  // The brand, unless the name already says it ("Milka Haselnuss" by Milka).
  const brandOf = p => (p.name && p.brand && !LCDB.norm(p.name).includes(LCDB.norm(p.brand).split(' ')[0]) ? p.brand : '');
  function onlineBlock(q) {
    if (online.q !== q) {
      return el('li', { class: 'onlinerow' }, el('button', { class: 'btn btn-ghost', type: 'button', text: t('search.online', { q }), onclick: () => searchOnline(q) }));
    }
    if (online.state === 'busy') return el('li', { class: 'note', role: 'status', text: t('search.onlineBusy') });
    if (online.state === 'fail') return el('li', { class: 'note', role: 'alert' }, t('search.onlineFail') + ' ',
      el('button', { class: 'linkbtn', type: 'button', text: t('search.again'), onclick: () => searchOnline(q) }));
    const rows = online.rows.slice(0, 12);
    return el('li', { class: 'online' },
      el('ul', { class: 'rows' }, el('li', { class: 'sechead', text: t('search.onlineHead') }),
        rows.length ? rows.map(p => prodRow({ p, where: 'online' })) : el('li', { class: 'note', text: t('search.onlineNone') })));
  }
  async function searchOnline(q) {
    online = { q, state: 'busy', rows: [] };
    renderSearch();
    const url = base => base + '/cgi/search.pl?search_terms=' + encodeURIComponent(q) + '&search_simple=1&action=process&json=1&page_size=10&fields=' + FIELDS;
    const one = async (kind, base) => {
      for (let i = 0; ; i++) {
        try {
          const d = await fetchJson(url(base), 12000);
          return (d.products || []).filter(p => p && isBarcode(String(p.code))).map(p => fromApi(p, kind, base, String(p.code)));   // v2.56 (review): real barcodes only
        } catch (e) { if (i) throw e; await new Promise(r => setTimeout(r, 1500)); }   // their search often says "busy" once
      }
    };
    const res = await Promise.allSettled([one('food', OFF), one('cosmetic', OBF)]);
    if (online.q !== q) return;
    const ok = res.filter(r => r.status === 'fulfilled').map(r => r.value);
    const words = nameWords(q), nameOk = p => { const txt = searchKey([p.brand, p.name].join(' ')); return words.every(w => txt.includes(w)); };
    const all = ok.flat().filter(p => p.name || p.brand);
    online = { q, state: ok.length ? 'done' : 'fail', rows: all.filter(nameOk).concat(all.filter(p => !nameOk(p))) };
    if (document.getElementById('searchInput').value.trim() === q) renderSearch();
  }

  // A product from our list, on top of the search results.
  function ownRow(p) {
    const v = analyze(p).verdict;
    return el('li', { class: 'own' },
      el('button', { class: 'row-btn', type: 'button', onclick: () => showProduct(p) },
        el('span', { class: 'dot ' + VERDICT_DOT[v], 'aria-hidden': 'true' }),
        el('span', { class: 'main' },
          el('strong', { text: [p.brand, p.name].filter(Boolean).join(' ') }),
          el('span', { class: 'why', text: [t('src.ownShort'), t(kindKey(p.kind)), t('v.' + v)].join(' · ') })),
        icon(ICON.chev, 'chev')));
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) { return false; }
  }

  // ---------- Read a label: offline reader (Tesseract, in ocr/) ----------
  // The reader files load only when you tap "Read text", so barcode scans stay fast.
  const OCR_LANGS = { en: 'eng', de: 'deu', bg: 'bul' };
  const OCR_NAMES = { eng: 'EN', deu: 'DE', bul: 'BG', hun: 'HU', ces: 'CZ', slk: 'SK', slv: 'SL' };
  const OCR_ALL = Object.keys(OCR_NAMES);
  // Heading word on the label -> reader language (used by "Auto").
  const OCR_HEADS = [['eng', /^ingredients?$/], ['deu', /^(zutaten|inhaltsstoffe|bestandteile)$/], ['bul', /^(съставки|състав)$/],
    ['hun', /^osszetevok$/], ['ces', /^slozeni$/], ['slk', /^zlozenie$/], ['slv', /^sestavine$/]];
  const OCR_LOW = 60;   // reader confidence below this: read again with the other alphabet
  const OCR_BAD = 50;   // below this: orange line instead of "Done" (wrong alphabet gave 31–48, good reads 75–95)
  let ocrFile = null, ocrWorker = null, ocrSeq = 0, ocrBusy = false, claudeNext = false;
  let ocrCut = null, ocrDims = null, partIdx = -1;   // v2.92: the part of the whole photo the read file is, the read image's size, which part is read
  // v2.76 (user 2 Dec: "when the app analyses the label I cannot close it or go back, no button"): the Back bar now stays
  // on the photo screen. A read that is still running when you leave (Back) or open the label screen again is dropped,
  // so no result opens later by itself.
  let labelGen = 0, partsBusy = false, soloRead = false;   // v3.20: soloRead = one photo of a list is read (the 2nd read can wait)
  // v2.77 (user 3 Dec: "make it work also if I close the phone screen; it stopped the process"; app 1.0.8): while a label
  // is read, the Android app keeps the screen on and, if you turn it off, goes on reading (a notice "Reading the label…";
  // when it ends and the app is not on the screen: "The label is read"). In a browser the screen only stays on (wake lock).
  // Starts and ends are counted: several photos = one long read.
  let bgDepth = 0, wakeLock = null;
  function bgStart() {
    if (bgDepth++) return;
    const N = window.LCNative;
    try { if (N && N.readStart) { N.readStart(t('ocr.reading')); return; } } catch (e) { /* the old app 1.0.7: below */ }
    try { if (navigator.wakeLock && !wakeLock) navigator.wakeLock.request('screen').then(l => { wakeLock = l; if (!bgDepth) bgStop(); }).catch(() => {}); } catch (e) { /* no wake lock */ }
  }
  function bgStop(done) {
    if (bgDepth > 0) bgDepth--;
    if (bgDepth) return;
    const N = window.LCNative;
    try { if (N && N.readStop) N.readStop(done ? t('bg.done') : ''); } catch (e) { /* ignore */ }
    try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignore */ }
    wakeLock = null;
  }
  // v2.85 (user 4 Dec: "I want the option to go back and use the app again while it computes ... and it notifies me, but
  // everytime I go back I think I stopped the process"; mockup "Reading a label": 1 = A, 2 and 3 = C): Back no longer stops the
  // read. On the label screen a ring shows the real progress (lines read); away from it a row on the start screen shows it and,
  // when done, the answer ("Label read · Clear", tap = the result). The result never opens by itself (v2.76).
  const readLeft = gen => gen !== labelGen;
  // v3.30 (mockup C): ONE steady bar. Each photo has its share of the bar (several photos: 1/n each); in it, finding the list is the
  // first 25 % (the finder's boxes read / all), reading the box the rest. A box you set is read from 0 % (no finder: find = 0).
  const FIND_SHARE = 0.25;
  let readPct = 0, readPart = { base: 0, span: 1, find: 0 }, readDone = null, busyText = '';
  const awayFromLabel = () => $('labelPanel').hidden || currentTab !== 'scan';
  const clamp01 = f => Math.max(0, Math.min(1, f));
  function setPct(x) { readPct = Math.max(readPct, Math.min(99, Math.round(x * 100))); showReadProgress(); }
  function setFindPct(f) { setPct(readPart.base + readPart.span * (readPart.find || 0) * clamp01(f)); }   // f = 0..1 of finding the list
  function setReadPct(f) {   // f = 0..1 of the photo read now (several photos: its share of the whole)
    const k = readPart.find || 0;
    setPct(readPart.base + readPart.span * (k + (1 - k) * clamp01(f)));
  }
  function showReadProgress() {
    rdRender();
    renderReadRow();
  }
  function renderReadRow() {
    const row = $('readRow');
    if (!row) return;
    const busy = ocrBusy || partsBusy, d = !busy && readDone;
    row.hidden = !busy && !d;
    row.classList.toggle('done', !!d);
    $('readRowBar').hidden = !busy;
    if (busy) { $('readRowT').textContent = t('rd.busy', { n: readPct }); $('readRowS').textContent = ''; $('readRowBar').firstElementChild.style.width = readPct + '%'; }
    else if (d) { $('readRowT').textContent = d.code ? t('rd.done', { v: t('v.' + d.v) }) : t('rd.little'); $('readRowS').textContent = [d.name, t('rd.tap')].filter(Boolean).join(' · '); }
    if (typeof fitStart === 'function' && currentTab === 'scan') fitStart();
  }
  function readFinished(d) {   // the read ended while you were away from the label screen
    readDone = d;
    if (!d.code) try { if (navigator.vibrate && store.get('vibrate', true)) navigator.vibrate(60); } catch (e) { /* no vibration */ }
    renderReadRow();
  }
  function openReadRow() {
    const d = !(ocrBusy || partsBusy) && readDone;
    if (d && d.code) { readDone = null; renderReadRow(); openSaved(d.code); return; }
    readDone = null;
    if (currentTab !== 'scan') setTab('scan');
    showPanel('labelPanel');
    if (!history.state || history.state.view !== 'label') pushState({ tab: 'scan', view: 'label' });
    renderReadRow();
  }
  // v2.16: a round bottle needs two photos. prevPart = { text, list } of the first photo; the second read is joined to it.
  let prevPart = null, joinNext = false;
  function joinParts(a, b) {
    const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const A = String(a || '').trim().split(/\s+/).filter(Boolean), B = String(b || '').trim().split(/\s+/).filter(Boolean);
    if (!A.length || !B.length) return [...A, ...B].join(' ');
    const na = A.map(norm), nb = B.map(norm);
    for (let k = Math.min(14, A.length, B.length); k >= 2; k--) {      // the same words twice: the photos overlap
      let same = true;
      for (let i = 0; i < k; i++) if (na[A.length - k + i] !== nb[i] || !nb[i]) { same = false; break; }
      if (same) return [...A.slice(0, A.length - k), ...B].join(' ');   // keep the later read of the shared words (it has the commas)
    }
    const last = A[A.length - 1];
    if (/-$/.test(last) && /^\p{Ll}/u.test(B[0])) { A[A.length - 1] = last.slice(0, -1) + B[0]; return [...A, ...B.slice(1)].join(' '); }   // split word
    if (!/[,;.:]$/.test(last)) A[A.length - 1] = last + ',';
    return [...A, ...B].join(' ');
  }
  // v3.33 (several-photos mockup 13 Dec: "Kept from before: 4 names" when the answer showed 12): the names the answer shows (the ring)
  function shownNames(p) { try { return readItems(p, analyze(p)).length; } catch (e) { return 0; } }
  const namesIn = text => LCDB.labelSegments(String(text || '')).segs.filter(s => /\p{L}/u.test(s)).length;
  function secondPhoto(p) {                    // from the result card or the Check bar: take more photos of the same list
    if (p) {
      openLabel(p);
      $('labelText').value = p.ingredientsText || '';
      prevPart = { text: p.ingredientsText || '', list: !!(p.read && p.read.list), conf: p.read && p.read.conf, n: shownNames(p),
        strip: stripBy.get(p.code) || (photoRecNow.get(p.code) || {}).strip || null,      // v3.34: the edge of photo 1 (v3.35: for the line-up)
        thumb: ((photoRecNow.get(p.code) || {}).list || [])[0] || null };                  // v3.35: photo 1 in the card
      const pp = prevPart;
      if (p.code && !(pp.strip && pp.thumb)) getPhotoRec(p.code).then(r => {
        if (!r || prevPart !== pp) return;
        if (r.strip && !pp.strip) pp.strip = r.strip;
        if (r.list && r.list[0] && !pp.thumb) pp.thumb = r.list[0];
        renderParts();
      });
    } else {
      prevPart = { text: $('labelText').value.trim(), list: !!(lastRead && lastRead.list), conf: lastRead && lastRead.conf, strip: (rep && rep.strip) || null };
    }
    openCam(true);
  }

  let rep = null;        // v2.21: what the reader saw, for "Report this result": { frames: [...], photos: [File], merge }
  let lastRead = null;   // v2.13: { photo: true, list: heading found } for the text now in the box (null after typing)
  const ocrWait = {};
  const crop = { x: 0.06, y: 0.3, w: 0.88, h: 0.4 };   // part of the photo, 0..1

  // "auto" (default) or one reader language you picked in the menu.
  let ocrOnce = null;   // v2.92: "Change" on the photo: this one read only (the menu choice stays)
  function ocrChoice() {
    const v = ocrOnce || store.get('ocrPick', 'auto');
    return v === 'auto' || OCR_ALL.includes(v) ? v : 'auto';
  }
  function renderOcrLang() {   // v3.30: the short list under "Language" (it replaced the select)
    const v = ocrChoice();
    document.querySelectorAll('#rdLangs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  }
  function headingLang(text) {
    for (const m of String(text || '').matchAll(/(\p{L}+)\s*[:：;]/gu)) {
      const w = LCDB.norm(m[1]), hit = OCR_HEADS.find(([, re]) => re.test(w));
      if (hit) return hit[0];
    }
    return null;
  }
  function drawCrop() {
    const b = $('cropBox').style;
    b.left = crop.x * 100 + '%'; b.top = crop.y * 100 + '%';
    b.width = crop.w * 100 + '%'; b.height = crop.h * 100 + '%';
    if (edgeStep) $('edgeAuto').hidden = cropTouched;          // v2.93: "Auto" until you move the box
    dragHint();
  }
  let partTag = '';     // v2.17: " · photo 2 of 3" while several photos are read
  // v3.30 (mockup C, "what you see is what you get"): on the reading screen the work shows only in the line under the photo (rdRender);
  // this status line shows there only a problem (little text, the reader did not start): style.css hides the other lines (.rdmode)
  function ocrStatus(text, cls) {
    const n = $('ocrStatus');
    if (text && cls === 'busy') text += partTag;
    n.hidden = !text; n.textContent = text || ''; n.className = 'ocrstatus' + (cls ? ' ' + cls : '');
    busyUi(cls === 'busy' ? text : '');
  }
  function busyUi(text) { busyText = text || ''; rdRender(); }
  // v3.30: the reading screen. rdPhase: 'find' (no box; scan line), 'read' (the box = what is read), 'drag' (you move the box: the read
  // stopped), 'idle' (a read ended on this screen; a move reads again), '' (not reading: the camera, the edges screen, the text part).
  let rdPhase = '', rdMine = false, rdSeq = 0;
  const RD_TIPS = 3;
  let rdTipSeq = -1, rdTipOn = store.get('rdTips', 0) < RD_TIPS;
  const rdOne = () => !$('labelPanel').classList.contains('reading') && partsList.length <= 1;   // several photos: today's fixed frame
  const rdMovable = () => rdOne() && !$('cropBox').hidden && (rdPhase === 'read' || rdPhase === 'idle' || rdPhase === 'drag');
  function rdSet(ph) { rdPhase = ph; rdRender(); }
  function rdReset() { rdPhase = ''; rdMine = false; rdSeq++; rdLangOpen(false); rdRender(); }
  function rdRender() {
    const lp = $('labelPanel'), box = $('cropBox'), ph = rdPhase;
    const on = !!ph && !edgeStep && !(camUiOn() && !$('photoCam').classList.contains('reading')), one = rdOne();   // the strip of several photos is no camera
    lp.classList.toggle('rdmode', on);
    $('rdScan').hidden = !(on && ph === 'find');                        // v3.40: the words are only in the bar
    if (on) {
      if (ph === 'find') box.hidden = true;
      else if (box.hidden && !box.dataset.cut) box.hidden = false;
      box.classList.add('auto');
      box.classList.toggle('drag', rdMovable());
      box.classList.toggle('moving', ph === 'drag');
      box.dataset.l = t(rdMine ? 'ocr.yoursTag' : 'rd.tagList');
    } else {
      box.classList.remove('moving');
      if (edgeStep) box.classList.remove('auto', 'drag');       // the edges screen: a plain box you drag
    }
    const busy = on && (ph === 'find' || ph === 'read' || ph === 'drag');
    $('rdLine').hidden = !busy;
    if (busy) {
      const txt = ph === 'drag' ? t('rdl.letGo') : (ph === 'find' ? t('rdl.find') : t(rdMine ? 'rdl.mine' : 'rdl.list')) + partTag;
      const n = ph === 'drag' ? 0 : readPct;
      $('rdText').textContent = txt; $('rdPct').textContent = ph === 'drag' ? '' : n + ' %';
      $('rdFill').style.width = n + '%';
      const b = $('rdBar'); b.setAttribute('aria-valuenow', String(n)); b.setAttribute('aria-label', txt);
    }
    $('rd3').hidden = !(on && one);
    if ($('rd3').hidden) rdLangOpen(false);
    const h = $('bgHint');
    if (on && one && ph === 'find' && rdTipSeq !== rdSeq) {               // v3.40: help only for the first RD_TIPS reads
      const n = store.get('rdTips', 0); rdTipSeq = rdSeq; rdTipOn = n < RD_TIPS;
      if (rdTipOn) store.set('rdTips', n + 1);
    }
    h.hidden = !on || (one && !rdTipOn);
    h.textContent = h.hidden ? '' : !one ? t(autoRead === 'auto' ? 'ocr.autoHint2' : 'bg.hint2') : t(ph === 'find' ? 'rdl.helpFind' : 'rdl.helpRead');
  }
  function rdLangOpen(on) {
    const l = $('rdLangs'); if (!l) return;
    l.hidden = !on; $('rdLang').setAttribute('aria-expanded', String(!!on));
    if (on) renderOcrLang();
  }

  // v2.13: with a photo, "Check" reads and checks in one step; the text part is shown only when something went wrong
  // (or from "Fix the text" on the result).
  // v2.15: with a photo, the top part (take photo, tip, lead, text fold) folds away and a sticky Check bar stays in view.
  // openText = something went wrong: show the text fold open, under the photo.
  let photoShown = false;   // v3.30: the photo screen shows (it had the "Another photo" links before)
  function setPhotoMode(on, openText) {
    $('photoStart').hidden = !!on;
    photoShown = !!on;
    $('labelLead').hidden = !!on;
    $('labelPanel').classList.toggle('photomode', !!on);
    $('checkBar').hidden = !on;
    $('oneNote').hidden = !on;
    $('textFold').hidden = !openText;                                    // v3.40: not on the photo start
    $('textFold').open = !!openText;
  }

  function onPhoto(e) {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length > 1) { openCam(false, files); return; }   // v2.17: several photos chosen: they go to "Your photos"
    // v3.30 (mockup C): one photo from the phone is read at once on the reading screen, like a photo from the camera (it waited for "Check")
    if (files[0] && (ocrBusy || partsBusy)) { toast(t('rd.wait')); return; }   // a label is being read: it goes on
    if (files[0]) {
      prevPart = null; joinNext = false; clearParts(); addPart(files[0], null, null, null, true); partsList[0].phone = true;   // v3.27: scan log (addPart)
      const tb = navigator.webdriver && window.LC_BOX;            // tests: this box of the photo is read (as after a move), no finder
      if (tb) Object.assign(partsList[0], { keep: Object.assign({}, tb), keepMine: true });
      readParts();
    }
  }

  // ---------- v2.17: in-app camera: photos (or a slow "sweep") are kept in "Your photos", then read together ----------
  let collect = null, partsList = [], camStream = null, camMode = 'photo', sweep = null, camOpen = false, camFromPhoto = false;
  const camUiOn = () => !$('photoCam').hidden;
  const MAX_PARTS = 8;
  let readingIdx = -1;   // v2.18.3: while several photos are read: which one is being read now

  // ---------- v3.34 (idea B; user 13 Dec "Yes, build B"; mockup "several photos: 2 ideas" B; join study: on the same 191 gold photos a
  // 30 % overlap joined 850 right names, a 15 % overlap 742): in the "Your photos" camera the right 25 % of the LAST photo shows faint (35 %)
  // on the left of the live view, with a dashed edge and the pill "⇤ Line up with photo N". Turn the pack until the faint text sits on the
  // live text: the photos overlap, so the join finds shared names. The strip is cut from the live view at the shutter (what you saw; the
  // still can have another picture shape): the right 25 % of the visible part, all rows of the video frame, a small JPEG + where it sits
  // in the frame (fx0 / fx1), the frame shape (ar) and the zoom (z). Shown only with the same zoom and frame shape (so off after 2× / Wide
  // unless both photos use the same zoom), in Photo mode with a live view: not in Sweep, not while reading, not in quick capture. Photo 1
  // of an answer ("2nd photo"): the strip goes with the product (rep.strip -> stripBy and the photo record), so it is there after a restart.
  // v3.35: the strip is not shown any more (no faint text, no pill): the line-up ring and dot (below) match it with the live view.
  const STRIP_PART = 0.25;
  const stripBy = new Map();                                        // code -> strip of the last photo read for it
  function camZoomOf(st) {
    if (navigator.webdriver && typeof window.LC_ZOOM === 'number') return window.LC_ZOOM;   // tests: the fake camera has no zoom
    try { return (st && st.getVideoTracks()[0].getSettings().zoom) || 1; } catch (e) { return 1; }
  }
  function stripGrab(v, view, st) {
    try {
      const vw = v.videoWidth, vh = v.videoHeight, r = view.getBoundingClientRect();
      if (!vw || !vh || !r.width || !r.height) return null;
      const s = Math.max(r.width / vw, r.height / vh), visW = r.width / s;   // object-fit: cover
      const x1 = (vw + visW) / 2, x0 = x1 - STRIP_PART * visW;
      const H = Math.min(480, vh), W = Math.max(8, Math.round((x1 - x0) * H / vh));
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      cv.getContext('2d').drawImage(v, x0, 0, x1 - x0, vh, 0, 0, W, H);
      return { url: cv.toDataURL('image/jpeg', 0.7), fx0: x0 / vw, fx1: x1 / vw, ar: vw / vh, z: camZoomOf(st) };
    } catch (e) { return null; }
  }
  function keptOff() { return prevPart && prevPart.text ? 1 : 0; }     // v3.35: photo 1 kept from before counts as photo 1
  function ghostSrc() {                                            // the last photo: in the strip, else the one kept from before
    if (partsList.length) { const p = partsList[partsList.length - 1]; return p.strip ? { e: p.strip, i: partsList.length + keptOff() } : null; }
    return prevPart && prevPart.strip ? { e: prevPart.strip, i: 1 } : null;
  }

  // ---------- v3.35 (user 13 Dec "B · Circle": "I like the aligning option, it is easy to understand and feels like a game … something
  // easy, like a circle or a line, not text over text"; mockups _proposals\lineup-ways-2026-12; measure _proposals\lineup-circle-2026-12) ----------
  // (v3.38: the ring and the dot are gone; the blue part below shows the same edge. The finding of the edge is the same.)
  // Photo 2+ in the "Your photos" camera: a white ring in the middle of the box and an orange dot. The dot = where the right edge of the
  // last photo is in the live view now: LINE_GAIN x its distance from the target (STRIP_PART = 25 % of the view, so the photos overlap by
  // 25 %) near the ring (LINE_NEAR); farther out the dot moves slower, so it moves all through the turn and stays in the view. The app
  // finds the edge by matching the v3.34 strip of the last photo with the live picture: small grey pictures (LINE_W px wide), only the
  // detail along the text lines (light, shade and the lines themselves drop out), the strip at 3 sizes (the phone a bit nearer / farther
  // than for photo 1), every side shift and a small up / down shift; half size first, then full size at the 4 best places.
  // Found = the best place is clearly better than any other place (LINE_OK). Green = a stricter test (LINE_GREEN) and the dot in the ring.
  // v3.36: the dot also moves up / down with the height (LINE_DY, LINE_YTOL below); in the ring = both right.
  // Measure (191 gold photos, photo 1's edge at 13 places + no overlap + another product, 3 kinds of picture, 17,184 looks; note
  // _proposals\lineup-circle-2026-12\measure.md): no wrong green; lined up = green in 88 % (clean) / 83 % (light change, tilt, size, blur) /
  // 37 % (hard: shine, dark, 10 % size change; denser text 100 / 90 / 40 %); the dot at the right place in the middle of the turn 96 / 95 /
  // 44 %, at a wrong place in 0.2-0.6 % of the looks; 12 ms a look on the PC.
  // Green + sharp for AUTO_HOLD ms (as the v3.31 label camera): the ring round the shutter fills, then the shutter's own path takes the photo
  // (one per line-up; a tap always works). No match for a while (shine, low light, turned too far): the dot goes grey, later away.
  // Text-light camera for photo 2+ ("lite"): no hint line (only for a problem: dark, glare, too close), no 15 cm tip, the card = the photos.
  const LINE_W = 144, LINE_TICK = 150, LINE_KEEP = 350, LINE_LOST = 700, LINE_GONE = 3000;   // v3.38: the dot's LINE_GAIN / NEAR / IN / OUT went with the dot
  // v3.36 (user 13 Dec: "in case the product is held in the hand the wobble would make it so that just a move in the Y axis doesnt cut it
  // … add an X axis also"; mockup lineup-2axes-mockup.png, way 1 "dot both ways"; user "build it"): the dot also shows the height. The
  // compare already looked a little up / down; now it looks LINE_DY of the frame height up and down and the dot moves down when photo 1's
  // text is lower in the view now. LINE_YTOL of the height = the edge of the ring (a line of text or so); green = the dot in the ring.
  // Measure (88 gold photos, height moved up to +-10 %; pane h3b lc36_rows_y): the height found within 0.4 % (half of the looks), 1 %
  // (9 of 10), 1.8 % (99 of 100); looking +-10 % instead of +-6 %: the dot at the right place 90 % instead of 77 % of the wobbly looks,
  // no more wrong matches; lined up and the height within 3 % = green 87 % (normal) / 81 % (wobbly) / 46 % (hard); height off 6 %+ =
  // never green (0 of 65); no wrong green.
  const LINE_DY = LCLine.DY;                                       // v3.38: LINE_YTOL went with the dot
  const LINE_SCALES = LCLine.SCALES, LINE_OK = LCLine.OK, LINE_GREEN = LCLine.GREEN;
  let line = null;                     // { key, e, i, img, tpl, edge, seen, last, green, dx, hold, done, timer, aria, ms, avg }
  function lineGrey(src, sx, sy, sw, sh, W, H) {
    const cv = lineGrey.cv || (lineGrey.cv = document.createElement('canvas'));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    // 'medium' = an even shrink (mipmaps), no flicker of thin letters; 'high' from a 4K camera frame took 65 ms a look, 'medium' 0.2 ms
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'medium';
    cx.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    const d = cx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114;
    return g;
  }
  // v3.38: lineBand / linePrep / lineScan / lineFind live in lineup-1.js (the page and the line-up worker share them)
  const lineBand = LCLine.band, linePrep = LCLine.prep, lineScan = LCLine.scan;
  function lineTpl(img, e, vw, K, Hg) {                              // the strip at 3 sizes, in the scale of the live picture (K = px per video px)
    const t = {}, tw0 = (e.fx1 - e.fx0) * vw * K, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    for (const s of LINE_SCALES) {
      const tw = Math.max(6, Math.round(tw0 * s)), th = Math.max(8, Math.round(Hg * s)), P = linePrep(lineGrey(img, 0, 0, iw, ih, tw, th), tw, th);
      t[s] = { f: P.f, c: P.c, offF: Math.round((Hg - th) / 2), offC: Math.round(((Hg >> 1) - P.c.h) / 2) };
    }
    return { K, Hg, t };
  }
  const lineFind = LCLine.find;
  function lineView() {                                              // the part of the video you see (object-fit: cover): its columns, all rows
    const v = $('camVideo'), r = $('camView').getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh || !r.width || !r.height) return null;
    const s = Math.max(r.width / vw, r.height / vh), visW = Math.min(vw, r.width / s), K = LINE_W / visW;
    return { v, vw, vh, x0: (vw - visW) / 2, visW, K, Hg: Math.max(16, Math.round(vh * K)) };
  }
  function liteOn() {                                                // photo 2+ in the live camera
    const pc = $('photoCam');
    return !!(camUiOn() && camMode === 'photo' && !sweep && !capMode && !pc.classList.contains('nolive') && !pc.classList.contains('reading') && (partsList.length || keptOff()));
  }
  function lineRender() {                                            // line-up on / off (was ghostRender, v3.34)
    const box = $('camLine');
    if (!box) return;
    const pc = $('photoCam'), v = $('camVideo'), src = ghostSrc(), e = src && src.e;
    let on = !!(e && camUiOn() && camStream && camMode === 'photo' && !sweep && !capMode && !pc.classList.contains('nolive') && !pc.classList.contains('reading') && v.videoWidth && v.videoHeight && partsList.length < MAX_PARTS);
    const z = on ? camZoomOf(camStream) : 0;
    if (on && (Math.abs(z - e.z) > 0.05 * Math.max(z, e.z) || Math.abs(v.videoWidth / v.videoHeight - e.ar) > 0.02 * e.ar)) on = false;   // same zoom and frame shape
    pc.classList.toggle('lite', liteOn());
    box.hidden = !on;
    if (!on) { lineStop(); return; }
    const key = e.url.length + ':' + e.url.slice(-48) + '|' + src.i;
    if (line && line.key === key) return;
    lineStop();
    const l = line = { key, e, i: src.i, img: null, tpl: null, edge: null, dy: null, seen: 0, last: null, green: false, far: false, done: false, aria: '', ms: 0, avg: 0 };
    const im = new Image();
    im.onload = () => { if (line === l) l.img = im; };
    im.src = e.url;
    // every LINE_TICK ms; a slow phone looks less often (at most a third of the time goes to the line-up)
    const loop = () => { if (line !== l) return; lineTick(); l.timer = setTimeout(loop, lineWk ? LINE_TICK : Math.min(600, Math.max(LINE_TICK, 3 * l.avg))); };   // v3.38: with the worker, every LINE_TICK
    l.timer = setTimeout(loop, LINE_TICK);
    lineDraw(Date.now());
  }
  function lineStop() {
    if (line) clearTimeout(line.timer);
    line = null;
    lineRing('');
    const box = $('camLine');
    if (box) box.classList.remove('found', 'lost', 'in');
    if ($('camBack')) $('camBack').hidden = true;                  // v3.38
  }
  function lineTick() {
    const l = line;
    if (!l || document.hidden || camShooting || !camStream) return;
    const now = Date.now(), force = navigator.webdriver && 'LC_LINE' in window ? window.LC_LINE : undefined;   // tests: a number = found there; null = no match
    let r = null;
    if (force !== undefined) r = typeof force === 'number' ? { edge: force, dy: window.LC_LINE_Y || 0, sc1: 1, fine: 1, gap: 1, fr: 1, ok: true, green: !window.LC_LINE_WEAK } : null;   // LC_LINE_Y: the height
    else {
      const w = lineView();
      if (!w || !l.img || $('camVideo').readyState < 2) return;
      if (l.wait) { if (performance.now() - l.wait.t0 < LINE_STALL) return; lineWk = false; l.wait = null; }   // v3.38: the worker is still on the last look (no answer for long: page only)
      const t0 = performance.now();
      try {
        if (!l.tpl || Math.abs(l.tpl.K - w.K) > 0.01 * w.K || l.tpl.Hg !== w.Hg) { l.tpl = lineTpl(l.img, l.e, w.vw, w.K, w.Hg); l.sent = false; }
        const g = lineGrey(w.v, w.x0, 0, w.visW, w.vh, LINE_W, w.Hg), wk = lineWorker();
        if (wk) {                                                    // v3.38: the compare runs in the worker; the answer comes in lineGot
          if (!l.sent) { wk.postMessage({ t: 'tpl', tpl: Object.assign({ key: l.key }, l.tpl) }); l.sent = true; }
          l.wait = { id: ++lineJob, t0 };
          wk.postMessage({ t: 'find', id: l.wait.id, key: l.key, g, w: LINE_W, h: w.Hg }, [g.buffer]);
          return;
        }
        r = lineFind(l.tpl, linePrep(g, LINE_W, w.Hg));
      } catch (err) { r = null; }
      l.ms = performance.now() - t0;
      l.avg = l.avg ? 0.8 * l.avg + 0.2 * l.ms : l.ms;
    }
    lineApply(l, r, now);
  }
  // v3.38: the line-up compare in a worker (line-worker-1.js): the page only draws the 144 px grey picture (1-3 ms). On the 6 x slower
  // CPU a look took 110-140 ms of the page's time, about 3 times a second (the screen stuttered). No worker (or it fails, or no answer
  // for LINE_STALL ms): the page does it as before.
  const LINE_STALL = 2500;
  let lineWk = null, lineJob = 0;                                  // null = not made yet; false = none (the page does it)
  function lineWorker() {
    if (lineWk === false || typeof Worker !== 'function' || (navigator.webdriver && window.LC_LINE_NOWK)) return null;   // tests: LC_LINE_NOWK = the page does it
    if (lineWk) return lineWk;
    try {
      lineWk = new Worker('line-worker-1.js');
      lineWk.onmessage = e => lineGot(e.data);
      lineWk.onerror = e => { if (e && e.preventDefault) e.preventDefault(); lineWk = false; if (line) line.wait = null; };
    } catch (e) { lineWk = false; }
    return lineWk || null;
  }
  function lineGot(m) {
    const l = line;
    if (!l || !l.wait || l.wait.id !== m.id || m.key !== l.key) return;   // an old look (a new photo came meanwhile)
    l.ms = performance.now() - l.wait.t0; l.wms = m.ms; l.wait = null;
    l.avg = l.avg ? 0.8 * l.avg + 0.2 * l.ms : l.ms;
    if (!document.hidden && !camShooting && camStream) lineApply(l, m.r, Date.now());
  }
  function lineApply(l, r, now) {
    l.last = r;
    if (r && r.ok) {                                                 // a little smoothing
      l.edge = l.edge == null || Math.abs(r.edge - l.edge) > 0.12 ? r.edge : (l.edge + r.edge) / 2;
      l.dy = l.dy == null || Math.abs(r.dy - l.dy) > 0.05 ? r.dy : (l.dy + r.dy) / 2;
      l.seen = now;
    }
    lineDraw(now);
  }
  // ---------- v3.38 (user 15 Dec phone test of v3.36: "honestly a disaster, moving left and right I couldnt adjust it with minimal movement
  // … you hold it in a hand and it moves up and down as well, the angle moves a bit"; then "mark someway like blue … over the text that we
  // know we got", "I like your A mockup", "could we do this even simpler", "ok go lets see … convey better … that this is done"; mockups
  // _proposals\lineup-turn-2026-12: A-blue, A-one-mode) ----------
  // One mode, nothing to aim at: no dot, no ring, no Photo / Sweep switch. The live view shows in blue the part the last photo already has
  // (from the left side of the view to where its right edge is now = l.edge, found as in v3.35 / v3.36: up / down and size too). Turn the
  // product: the blue part gets narrow. When LINE_ZONE of the view is still blue (the photos overlap by 15-45 %; the old ring asked for
  // 25 % +- 3 % and +- 4 % in height), the strict match (LINE_GREEN) and a sharp picture: the photo is taken at once (no holding still; a tap
  // always works too). Blue under LINE_ZONE[0], or the match lost after the blue was under LINE_BACK: "‹ Back a little". A photo that
  // joins the one before: a big green ✓ "Photo N ✓ joined" (LINE_DONE_MS), a short buzz, the blue turns green; the small pictures join
  // into one strip with a ✓ at each join. The blue moves 1:1 with the label (the v3.36 dot moved 2.2 x, so every small wobble showed).
  const LINE_ZONE = [0.15, 0.45], LINE_BACK = 0.22, LINE_DONE_MS = 900;
  let shotJoin = false;                                            // the photo being taken joins the one before (for "✓ joined")
  function lineDraw(now) {
    const l = line, box = $('camLine');
    if (!l || !box) return;
    const age = l.seen ? now - l.seen : Infinity, show = l.edge != null && age < LINE_GONE, r = l.last;
    const e = show ? Math.max(0, Math.min(1, l.edge)) : 0, zone = show && e >= LINE_ZONE[0] && e <= LINE_ZONE[1];
    l.green = !!(r && r.ok && r.green && age < LINE_KEEP && zone);
    l.far = !l.done && l.edge != null && ((show && age < LINE_LOST && e < LINE_ZONE[0]) || (age >= LINE_LOST && l.edge < LINE_BACK));
    box.classList.toggle('found', show); box.classList.toggle('lost', show && age >= LINE_LOST); box.classList.toggle('in', l.green);
    $('lineBand').style.width = (e * 100).toFixed(1) + '%';
    const tag = t('cam.have'); if ($('lineTag').textContent !== tag) $('lineTag').textContent = tag;
    const bk = $('camBack');
    if (bk.hidden === l.far) { bk.hidden = !l.far; if (l.far) bk.textContent = t('cam.back'); }
    const aria = t(l.far ? 'cam.back' : l.green ? 'cam.lineIn' : 'cam.lineAria', { i: l.i });
    if (aria !== l.aria) { box.setAttribute('aria-label', aria); l.aria = aria; }
    if (l.done) return;
    const can = l.green && autoOn() && camMeter && camMeter.st === 'ok' && !camShooting && !sweep && camMode === 'photo' && partsList.length < MAX_PARTS;
    if (!can) return;
    l.done = true;
    if (navigator.webdriver) window.LC_LINE_SHOT = (window.LC_LINE_SHOT || 0) + 1;   // tests
    onShutter();
  }
  // at the shutter: does this photo join the last one? (a match just now, the blue part not the whole view and not gone)
  const lineJoins = () => { const l = line; return !!(l && l.edge != null && l.seen && Date.now() - l.seen < LINE_LOST && l.edge >= 0.08 && l.edge <= 0.92); };
  function camDoneShow(n) {                                        // the big green ✓ for a photo that joins the one before
    const d = $('camDone');
    if (!d) return;
    $('camDoneT').textContent = t('cam.joined', { n });
    d.hidden = false; d.classList.remove('pop'); void d.offsetWidth; d.classList.add('pop');
    $('camLine').classList.add('done');
    clearTimeout(camDoneShow.tm);
    camDoneShow.tm = setTimeout(() => { d.hidden = true; d.classList.remove('pop'); $('camLine').classList.remove('done'); }, LINE_DONE_MS);
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) { /* ignore */ } }
  }
  function lineRing(st) {                                            // '' | 'hold' (fills in AUTO_HOLD) | 'shot': the ring round the shutter
    const ring = $('camRing');
    if (!ring) return;
    if (!st) { ring.hidden = true; ring.classList.remove('on', 'full'); return; }
    if (st === 'hold') { ring.classList.remove('on', 'full'); ring.hidden = false; void ring.offsetWidth; ring.classList.add('on'); }
    else { ring.classList.remove('on'); ring.classList.add('full'); ring.hidden = false; }
  }

  // v3.40: the photo camera is as high as fits above the small photos and "Check" (PCAM_UNDER stays free from the start, so nothing
  // jumps after photo 1), at most PCAM_MAX, and never so high that the sides of the picture are cut: the width you see, so the
  // line-up with the last photo and the width of the box, stays as it was (min(46vh, 340px)); only more above and below.
  const PCAM_MAX = 760, PCAM_UNDER = 190;   // v3.43: 3 steps + Gallery / Type (or the photos + Check) under the camera
  function fitPhotoCam() {
    const view = $('camView'), v = $('camVideo'), bar = document.querySelector('.tabbar');
    if (!view || !camUiOn() || !bar) return;
    const r = view.getBoundingClientRect();
    if (!r.width) return;
    const old = Math.max(230, Math.min(innerHeight * 0.46, 340)), full = v.videoWidth ? Math.floor(r.width * v.videoHeight / v.videoWidth) : PCAM_MAX;
    const room = Math.floor(bar.getBoundingClientRect().top - (r.top + scrollY) - PCAM_UNDER);
    view.style.setProperty('--pch', Math.round(Math.max(old, Math.min(PCAM_MAX, full, room))) + 'px');
  }
  function setCamUi(on, keepBar) {
    $('photoCam').hidden = !on;
    $('labelPanel').classList.toggle('camon', on);
    $('photoStart').hidden = on || photoShown;
    if (on) { photoShown = false; $('ocrArea').hidden = true; $('textFold').hidden = true; $('labelLead').hidden = true; }
    $('checkBar').hidden = !(on ? partsList.length > 0 : keepBar);
    if (on) fitPhotoCam();                                          // v3.40
    rdRender();                                                     // v3.30: the camera has only "Check" in this bar
    lineRender();                                                   // v3.34 / v3.35
  }
  function renderParts() {
    const th = $('thumbs'), prev = prevPart && prevPart.text ? prevPart.n || namesIn(prevPart.text) : 0;   // v3.33: names, not bracket groups
    const off = keptOff();                                          // v3.35: photo 1 kept from before = photo 1, the new ones 2, 3 …
    th.replaceChildren(...partsList.map((p, i) => el('div', { class: 'tn' + (readingIdx >= 0 ? (i === readingIdx ? ' now' : i < readingIdx ? ' done' : '') : '') + (p.joined ? ' jn' : '') },
      p.joined ? el('i', { class: 'tjn', 'aria-hidden': 'true', text: '✓' }) : null,   // v3.38: joined to the photo before
      el('img', { src: p.thumb || p.url, alt: t(p.joined ? 'parts.photoJn' : 'parts.photo', { n: i + 1 + off }) }),
      el('s', { text: String(i + 1 + off) }),
      el('button', { type: 'button', class: 'tx', 'aria-label': t('parts.remove', { n: i + 1 + off }), text: '✕', onclick: () => { URL.revokeObjectURL(p.url); partsList.splice(i, 1); renderParts(); } }))),
      ...(camSlot ? [el('div', { class: 'tn wait', id: 'camSlot', role: 'status', 'aria-label': t('parts.saving', { n: camSlot.n }) }, camSlot.cv, el('i', { class: 'slotspin' }), el('s', { text: String(camSlot.n) }))] : []));   // v3.08
    const shown = partsList.length + (camSlot ? 1 : 0);
    $('parts').hidden = !shown && !off && !capMode;                 // v3.40: no card before photo 1
    $('partsHead').textContent = shown ? tn('parts.head', shown) : t('parts.none');
    $('partsSum').textContent = capMode ? t('qc.sum') : camSlot && !partsList.length ? t('parts.saving', { n: camSlot.n }) : [prev ? t('parts.kept', { n: prev }) : '', partsList.some(x => x.box) ? t('parts.boxRead') : '', partsList.length ? t('parts.next') : t('parts.flat')].filter(Boolean).join(' · ');
    if (capMode) $('ocrRead').textContent = partsList.length ? tn('qc.save', partsList.length) : t('qc.saveNone');   // v2.91 quick capture
    $('checkBar').classList.toggle('cap', capMode);
    // v3.27 (user 12 Dec, shop: "no button for me to press … no info during the process"): the small picture of a phone photo is
    // ready 1-3 s late; when that came after "Check", this line hid the bar with the progress and "Read my box" for the whole read.
    if (!(partsBusy || ocrBusy)) $('checkBar').hidden = !(camUiOn() && partsList.length);
    $('camHint').textContent = sweep ? t('cam.hint.sweep', { n: partsList.length }) : camMode === 'sweep' ? t('cam.hint.sweepStart') : camStatusText();
    // v3.35 text-light card for photo 2+: photo 1 kept from before ("✓ 12" = its names), the new photos, a dashed slot for the next
    const lite = liteOn(), kept = $('partsKept'), nx = $('partsNext');
    kept.hidden = !(lite && off);
    if (!kept.hidden) {
      const im = kept.firstElementChild, u = prevPart.thumb || (prevPart.strip && prevPart.strip.url) || '';
      if (im.getAttribute('src') !== u) { if (u) im.src = u; else im.removeAttribute('src'); }
      im.hidden = !u;
      kept.lastElementChild.textContent = '✓ ' + prev;
      kept.setAttribute('aria-label', t('parts.keptTn', { n: prev }));
    }
    const nextN = partsList.length + off + 1;
    nx.hidden = !(lite && !camSlot && partsList.length < MAX_PARTS);
    if (!nx.hidden) { nx.lastElementChild.textContent = String(nextN); nx.setAttribute('aria-label', t('parts.nextTn', { n: nextN })); }
    lineRender();                                                   // v3.34 / v3.35: the line-up follows the last photo
  }
  function addPart(file, read, box, cut, quiet, strip) {
    if (partsList.length >= MAX_PARTS) { toast(t('parts.max', { n: MAX_PARTS })); return false; }
    const part = { file, read: read || null, box: box || null, cut: read ? cut || null : null, url: URL.createObjectURL(file), strip: strip || null };   // v3.34: strip
    partsList.push(part);
    if (partsList.length === 1) scanStart('photo');   // v3.27: scan log (the first photo of a label)
    if (box) partThumb(file, box).then(u => { if (!u) return; if (partsList.includes(part)) { part.thumb = u; renderParts(); } else URL.revokeObjectURL(u); });   // v2.91
    renderParts();
    if (!quiet && navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* ignore */ } }
    return true;
  }
  function clearParts() { partsList.forEach(p => { URL.revokeObjectURL(p.url); if (p.thumb) URL.revokeObjectURL(p.thumb); }); partsList = []; }

  async function openCam(keep, files) {
    if (!keep) { clearParts(); }
    camOpen = true;
    camAtOnce = cgOnce; cgOnce = false; cg.seen = false;              // v3.43: opened from the start screen
    $('labelPanel').scrollIntoView({ behavior: 'auto', block: 'start' });
    camFromPhoto = photoShown;                                      // came from the photo screen: "Close camera" goes back there
    setCamUi(true);
    if (!(history.state && history.state.view === 'cam')) pushState({ tab: 'scan', view: 'cam' });
    setCamMode('photo');
    if (files && files.length) {                                  // photos chosen from the phone: no live view
      $('camVideo').hidden = true; $('camWide').hidden = true; $('camZoom').hidden = true; $('camTorch').hidden = true;
      $('photoCam').classList.add('nolive');
      files.slice(0, MAX_PARTS).forEach(f => addPart(f));
      return;
    }
    $('photoCam').classList.remove('nolive');
    $('camVideo').hidden = false;
    renderParts();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { closeCam(); $('photoInput').click(); return; }
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 2160 } }, audio: false });
    } catch (e) {
      closeCam(!camAtOnce);                                         // v3.43: opened at once: back to the Label screen (Gallery, Type)
      toast(e && e.name === 'NotAllowedError' ? t('toast.camBlocked') : t('toast.camFail'));
      return;
    }
    if (!camOpen) { stopPhotoCam(); return; }
    const v = $('camVideo');
    v.srcObject = camStream;
    try { await v.play(); } catch (e) { /* muted video may play */ }
    try {                                                           // sharp pictures: keep focusing; wide lens when the phone allows it
      const tr = camStream.getVideoTracks()[0], caps = tr.getCapabilities ? tr.getCapabilities() : {};
      if (caps.focusMode && caps.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      $('camWide').hidden = !(caps.zoom && caps.zoom.min < 1);
      $('camWide').dataset.min = caps.zoom ? caps.zoom.min : 1;
      const z = $('camZoom');
      z.hidden = !(caps.zoom && caps.zoom.max > caps.zoom.min);
      if (!z.hidden) { z.min = caps.zoom.min; z.max = Math.min(caps.zoom.max, caps.zoom.min * 6); z.step = caps.zoom.step || 0.1; z.value = tr.getSettings().zoom || 1; }
      $('camTorch').hidden = !caps.torch;
      $('camTorch').setAttribute('aria-pressed', 'false');
      const sz = camStartZoom(caps);                                // v2.87: start at 2x (small print stays sharp from ~15 cm)
      if (sz) { try { await tr.applyConstraints({ advanced: [{ zoom: sz }] }); if (!z.hidden) z.value = sz; $('camWide').setAttribute('aria-pressed', 'false'); } catch (e) { /* stays 1x */ } }
    } catch (e) { $('camWide').hidden = true; $('camZoom').hidden = true; $('camTorch').hidden = true; }
    if (camOpen && camStream) { startMeter(); lineRender(); }
  }
  function setCamMode(m) {
    m = 'photo';                                                    // v3.38: one mode (Sweep is not offered any more: the line-up takes each photo itself)
    camMode = m;
    $('modePhoto').setAttribute('aria-pressed', String(m === 'photo'));
    $('modeSweep').setAttribute('aria-pressed', String(m === 'sweep'));
    $('shutter').classList.toggle('sweep', m === 'sweep');
    $('photoCam').classList.toggle('sweepmode', m === 'sweep');   // v2.87: the focus box and the sharp signal are for Photo
    renderParts();
  }
  function stopPhotoCam() {
    if (sweep) { clearInterval(sweep.timer); if (sweep.best && sweep.best.bmp.close) sweep.best.bmp.close(); sweep = null; $('shutter').classList.remove('stop'); }
    if (camStream) camStream.getTracks().forEach(x => x.stop());
    camStream = null;
    stopMeter();
    lineStop();                                                     // v3.35
    const v = $('camVideo'); v.srcObject = null;
  }
  function closeCam(noBack) {                                        // leave the camera screen (parts stay if you come back from Check)
    camOpen = false;
    edgeStop();                                                      // v2.93
    if (capMode) { capMode = false; $('ocrRead').textContent = t('ocr.read'); $('checkBar').classList.remove('cap'); }   // v2.91
    stopPhotoCam();
    if (!camUiOn()) return;
    clearParts();
    setCamUi(false);
    if (camFromPhoto) { setPhotoMode(true); $('ocrArea').hidden = false; }
    else { $('photoStart').hidden = false; $('labelLead').hidden = false; photoShown = false; $('checkBar').hidden = true; rdReset(); }
    if (!noBack && history.state && history.state.view === 'cam') { try { history.back(); } catch (e) { /* ignore */ } }
  }

  async function still() {
    const v = $('camVideo'), tr = camStream && camStream.getVideoTracks()[0];
    if (window.ImageCapture && tr) {
      try { const blob = await new ImageCapture(tr).takePhoto(); if (blob && blob.size > 1000) return blob; } catch (e) { /* use the video frame */ }
    }
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0);
    return new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
  }
  async function onShutter() {
    if (!camStream) return;
    if (camMode === 'photo') {
      // v2.87 best of 3: a sharp first photo is kept at once; else up to 2 more and the sharpest stays
      if (camShooting) { camBusyTap(); return; }   // v3.08: a tap while a photo is saved: a sign, no 2nd photo
      if (partsList.length >= MAX_PARTS) { toast(t('parts.max', { n: MAX_PARTS })); return; }
      camShooting = true;
      shotJoin = !capMode && (partsList.length > 0 || keptOff() > 0) && lineJoins();   // v3.38: this photo joins the one before
      camTapSigns();
      const strip = capMode ? null : stripGrab($('camVideo'), $('camView'), camStream);   // v3.34: the right edge of what you saw at the tap
      let saved = false;
      try {
        // only when the live view has shown sharp text (peak) can a photo be called blurry; else 1 photo, no card
        const ref = camMeter && camMeter.peak >= CAM_MIN ? camMeter.peak : 0;
        let best = null, n = 0;
        for (let i = 0; i < 3 && camStream; i++) {
          const blob = await still();
          if (!blob) break;
          n++;
          const sc = camTestScore('photo', await blobScore(blob), i);
          if (!best || sc > best.sc) best = { blob, sc };
          if (!ref || sc >= ref * CAM_OK) break;
        }
        // v2.88: read only the box. v2.91 (user 5 Dec: "it immediately shortens it … I want to make another picture"): the photo you
        // took stays whole (the small picture shows it with the box drawn on it); only the reader gets the box + a wide edge
        const cut = best && !capMode ? await cropToBox(best.blob, true) : null;
        const nm = 'part' + (partsList.length + 1) + '.jpg';
        camSlot = null;
        if (!best || !addPart(new File([best.blob], nm, { type: 'image/jpeg' }), cut && cut.blob !== best.blob ? new File([cut.blob], nm, { type: 'image/jpeg' }) : null, cut && cut.box, cut && cut.cut, true, strip)) return;
        partsList[partsList.length - 1].joined = shotJoin;            // v3.38: the small pictures join
        if (n > 1) toast(t('cam.bestN', { n }));
        if (ref && best.sc >= 1 && best.sc < ref * CAM_BLUR) cgBlurry(partsList[partsList.length - 1]);   // < 1: a flat picture, not measurable (v3.43: no question, it goes)
        else saved = true;
      } finally { camShooting = false; camShotDone(saved); }
      return;
    }
    if (sweep) { endSweep(); return; }
    startSweep();
  }

  // Sweep (v2.27): every 0.4 s a small copy of the video is scored for sharpness (variance of the Laplacian) and as a tiny grey
  // picture. A "view" is one place on the bottle: while the picture stays almost the same, only the sharpest frame is kept. When the
  // view moves on (you turn the bottle), that frame is saved and a new view starts. Standing still = 1 photo, not 4. Blurry frames from
  // fast turning (much less sharp than the best frame so far) are dropped. They become "Your photos" (at most 8).
  const SWEEP_MOVE = 18, SWEEP_BLUR = 0.35;
  function sweepFrame(v) {
    const W = 240, H = Math.max(2, Math.round(240 * v.videoHeight / v.videoWidth));
    const cv = sweepFrame.cv || (sweepFrame.cv = document.createElement('canvas')); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(v, 0, 0, W, H);
    const d = cx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114;
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x, l = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W];
      sum += l; sum2 += l * l; n++;
    }
    // tiny 24 x 24 grey picture (mean of blocks), minus its mean (so a light change is not a move)
    const T = 24, th = new Float32Array(T * T);
    for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
      const x0 = Math.floor(tx * W / T), x1 = Math.max(x0 + 1, Math.floor((tx + 1) * W / T)), y0 = Math.floor(ty * H / T), y1 = Math.max(y0 + 1, Math.floor((ty + 1) * H / T));
      let s = 0, c = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += g[y * W + x]; c++; }
      th[ty * T + tx] = s / c;
    }
    let m = 0; for (const x of th) m += x; m /= th.length;
    for (let i = 0; i < th.length; i++) th[i] -= m;
    return { sc: sum2 / n - (sum / n) * (sum / n), th };
  }
  const thumbDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  function startSweep() {
    if (partsList.length >= MAX_PARTS) { toast(t('parts.max', { n: MAX_PARTS })); return; }
    const v = $('camVideo');
    sweep = { best: null, tick: 0, maxSc: 0, busy: false };
    $('shutter').classList.add('stop');
    renderParts();
    sweep.timer = setInterval(async () => {
      if (!sweep || sweep.busy || v.readyState < 2) return;
      sweep.busy = true;
      const sw = sweep;
      try {
        sw.tick++;
        const f = sweepFrame(v);
        sw.maxSc = Math.max(sw.maxSc, f.sc);
        const same = sw.best && thumbDiff(f.th, sw.best.th) < SWEEP_MOVE;
        if (sw.best && !same) await flushSweep();                      // the view moved on: save the sharpest frame of the old view
        if (sweep !== sw) return;
        if (!sw.best) {
          if (f.sc >= sw.maxSc * SWEEP_BLUR) sw.best = { bmp: await createImageBitmap(v), sc: f.sc, th: f.th };   // not a blurry frame
        } else if (f.sc > sw.best.sc) {
          const bmp = await createImageBitmap(v);
          if (sw.best.bmp.close) sw.best.bmp.close();
          sw.best = { bmp, sc: f.sc, th: sw.best.th };                 // same view, sharper: keep this one (the view stays the first frame)
        }
      } catch (e) { /* skip this frame */ }
      sw.busy = false;
    }, 400);
  }
  async function flushSweep() {
    const sw = sweep, b = sw && sw.best;
    if (!b) return;
    sw.best = null;
    const cv = document.createElement('canvas'); cv.width = b.bmp.width; cv.height = b.bmp.height;
    cv.getContext('2d').drawImage(b.bmp, 0, 0); if (b.bmp.close) b.bmp.close();
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
    if (blob) addPart(new File([blob], 'sweep' + (partsList.length + 1) + '.jpg', { type: 'image/jpeg' }));
    if (partsList.length >= MAX_PARTS) endSweep(true);
  }
  async function endSweep(already) {
    if (!sweep) return;
    if (!already) await flushSweep();
    if (sweep) clearInterval(sweep.timer);
    sweep = null;
    $('shutter').classList.remove('stop');
    renderParts();
  }
  // Tap to focus: the camera is asked to focus on that point (not every phone allows it in the browser).
  let focusToast = false;
  async function tapFocus(e) {
    if (!camStream || e.target.closest('button')) return;
    if (camMeter) camMeter.lastFocus = Date.now() + 3000;              // v2.87: the box focus waits after your tap
    const r = $('camView').getBoundingClientRect(), v = $('camVideo');
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const tr = camStream.getVideoTracks()[0], caps = tr.getCapabilities ? tr.getCapabilities() : {};
    // the picture is cropped to fill the view (object-fit: cover): convert the tap to a point of the real picture
    const vr = v.videoWidth / v.videoHeight, br = r.width / r.height;
    let x = px, y = py;
    if (vr > br) x = 0.5 + (px - 0.5) * (br / vr); else y = 0.5 + (py - 0.5) * (vr / br);
    const ok = !!(caps.focusMode && (caps.focusMode.includes('single-shot') || caps.focusMode.includes('manual')) || caps.pointsOfInterest);
    if (ok) {
      try {
        await tr.applyConstraints({ advanced: [{ focusMode: caps.focusMode && caps.focusMode.includes('single-shot') ? 'single-shot' : 'manual', pointsOfInterest: [{ x, y }] }] });
        const ring = $('focusRing'); ring.hidden = true; void ring.offsetWidth;
        ring.style.left = (px * 100) + '%'; ring.style.top = (py * 100) + '%'; ring.hidden = false;
        setTimeout(() => { ring.hidden = true; }, 900);
        setTimeout(async () => { try { if (camStream && caps.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (err) { /* ignore */ } }, 2500);
        return;
      } catch (err) { /* fall through */ }
    }
    if (!focusToast) { focusToast = true; toast(t('cam.noFocus')); }
  }
  // v2.87 (user 5 Dec, mockup "Label camera", all A: focus box, dot + green shutter ring, best of 3, blurry-photo card, start at 2x).
  // Score = variance of the Laplacian of the middle of the picture (where the box is) at 240 px wide. Measured on 6 label photos
  // from Open Food Facts: sharp 1,500-5,500; blur 0.6 px 330-1,150; blur 1.2 px 30-110. CAM_MIN = text there and not very blurry.
  const CAM_MIN = 300, CAM_OK = 0.6, CAM_BLUR = 0.35, CAM_DARK = 45, CAM_GLARE = 0.04;
  let camMeter = null, camShooting = false;
  // v3.08 (UX walk point 3, user 8 Dec: "A · flash on · ring on · slot on · fly off · extra tap sign"): a shutter tap shows at once.
  // Before, nothing changed until the photo was saved (up to 3 full-size photos + the sharpness check + the cut to the box), and a
  // 2nd tap in that time was dropped with no sign. Now at the tap: a buzz, a short white flash, a spinning ring on the button,
  // "Hold still · saving…" and an empty photo slot (the live picture, dimmed, with a spinner); when saved: "✓ Photo N saved".
  // A tap while it saves: the button bumps and the hint says "One moment · saving photo N" (still no 2nd photo).
  let camSlot = null, camWaitTap = false, camSavedUntil = 0, camSavedN = 0;
  function camTapSigns() {
    if (state.vibrate && navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* not allowed */ } }
    const f = $('camFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    $('shutter').classList.add('busy');
    camWaitTap = false; camSavedUntil = 0;
    camSlot = { n: partsList.length + 1 + keptOff(), cv: slotFrame() };   // v3.35: + photo 1 kept from before
    $('camHint').textContent = t('cam.saving');
    renderParts();
  }
  function slotFrame() {   // the live picture in the slot (52 px, drawn at 2x)
    const v = $('camVideo'), cv = document.createElement('canvas'); cv.width = 104; cv.height = 104;
    try { const w = v.videoWidth, h = v.videoHeight, m = Math.min(w, h); if (m) cv.getContext('2d').drawImage(v, (w - m) / 2, (h - m) / 2, m, m, 0, 0, 104, 104); } catch (e) { /* an empty slot */ }
    return cv;
  }
  function camBusyTap() {
    const b = $('shutter'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    camWaitTap = true;
    if (camSlot) $('camHint').textContent = t('cam.wait', { n: camSlot.n });
  }
  function camShotDone(saved) {
    camSlot = null;
    if (saved && shotJoin) camDoneShow(partsList.length + keptOff());   // v3.38: "Photo N ✓ joined"
    shotJoin = false;
    $('shutter').classList.remove('busy');
    if (saved) { camSavedN = partsList.length + keptOff(); camSavedUntil = Date.now() + 1300; setTimeout(() => { if (!camShooting && camMode === 'photo' && !sweep) $('camHint').textContent = camStatusText(); }, 1350); }
    renderParts();
    if (camMeter) setCamStatus(camMeter.st);
  }
  function camScore(src, w, h) {
    const cw = w * 0.76, ch = h * 0.4, W = 240, H = Math.max(8, Math.round(W * ch / cw));
    const cv = camScore.cv || (camScore.cv = document.createElement('canvas')); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(src, w * 0.12, h * 0.3, cw, ch, 0, 0, W, H);
    const d = cx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    let m = 0, hi = 0, rest = 0;
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { g[i] = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114; m += g[i]; if (g[i] >= 252) hi++; else rest += g[i]; }
    let s = 0, s2 = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x, l = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W];
      s += l; s2 += l * l; n++;
    }
    // v2.88: hi = share of burnt-out white; rest = brightness of the other pixels (a white label is bright all over, glare is a patch)
    return { sc: s2 / n - (s / n) * (s / n), mean: m / g.length, hi: hi / g.length, rest: g.length > hi ? rest / (g.length - hi) : 255 };
  }
  async function blobScore(blob) {
    try {
      const bmp = await createImageBitmap(blob, { resizeWidth: 1200, resizeQuality: 'medium' });
      const r = camScore(bmp, bmp.width, bmp.height); if (bmp.close) bmp.close();
      return r.sc;
    } catch (e) { return Infinity; }                                  // cannot measure: never call it blurry
  }
  const camTestScore = (kind, sc, i) => (navigator.webdriver && typeof window.LC_CAM_SCORE === 'function' ? window.LC_CAM_SCORE(kind, sc, i) : sc);
  const camStartZoom = caps => (caps && caps.zoom && caps.zoom.max >= 2 && caps.zoom.min <= 2 ? 2 : null);
  // live state: focus (first second), dark, ok (sharp), hold (not sharp), far (not sharp for 3 s: maybe too close)
  function camState(sc, mean, m, now, hi, rest) {
    if (now < m.quiet) return 'focus';
    if (mean < CAM_DARK) return 'dark';
    if (hi > CAM_GLARE && hi < 0.4 && rest < 190) return 'glare';    // v2.88: a burnt-out patch (a lamp in a shiny pack), not a white label
    if (sc >= CAM_MIN && sc >= m.peak * CAM_OK) return 'ok';
    return now - m.holdSince > 3000 ? 'far' : 'hold';
  }
  function startMeter() {
    stopMeter();
    const now = Date.now(), tips = store.get('camTips', 0);
    camMeter = { peak: 0, st: 'focus', quiet: now + 900, holdSince: now, lastFocus: 0, tipUntil: tips < 3 ? now + 4500 : 0, timer: 0 };
    if (tips < 3) store.set('camTips', tips + 1);                   // the distance tip on the first 3 camera starts
    setTimeout(() => refocusBox(true), 700);
    camMeter.timer = setInterval(meterTick, 300);
    setCamStatus('focus');
    cgStart();                                                      // v3.43
  }
  function stopMeter() {
    if (camMeter) clearInterval(camMeter.timer);
    camMeter = null;
    delete $('photoCam').dataset.st;
    $('shutter').classList.remove('ok', 'wait');
  }
  function meterTick() {
    const m = camMeter, v = $('camVideo');
    if (!m || !camStream || v.readyState < 2 || !v.videoWidth || camMode !== 'photo' || sweep || camShooting) return;
    let r;
    try { r = camScore(v, v.videoWidth, v.videoHeight); } catch (e) { return; }
    const sc = camTestScore('live', r.sc), now = Date.now();
    m.peak = Math.max(sc, m.peak * 0.96);                             // the best of the last seconds (halves in ~5 s)
    const st = camState(sc, r.mean, m, now, r.hi, r.rest);
    if (st !== 'hold' && st !== 'far') m.holdSince = now;
    if (st === 'far') refocusBox();
    setCamStatus(st);
  }
  function camStatusText() {
    const m = camMeter;
    if (camShooting && camSlot) return camWaitTap ? t('cam.wait', { n: camSlot.n }) : t('cam.saving');   // v3.08
    if (Date.now() < camSavedUntil) return t('cam.saved', { n: camSavedN });
    if (!m) return t('cam.hint.photo');
    if (Date.now() < m.tipUntil && !$('photoCam').classList.contains('lite')) return t('cam.dist');   // v3.35: no tip for photo 2+
    if (m.st === 'dark') return t($('camTorch').hidden ? 'cam.st.darkNo' : 'cam.st.dark');
    return t('cam.st.' + m.st);
  }
  function setCamStatus(st) {
    if (camMeter && st === 'ok' && camMeter.st !== 'ok' && state.vibrate && navigator.vibrate) { try { navigator.vibrate(25); } catch (e) { /* not allowed */ } }   // v2.88: a short buzz when sharp
    if (camMeter) camMeter.st = st;
    $('photoCam').dataset.st = st;
    $('shutter').classList.toggle('ok', st === 'ok');
    $('shutter').classList.toggle('wait', st === 'hold' || st === 'far' || st === 'dark' || st === 'glare');
    if (camMode === 'photo' && !sweep && !camShooting) $('camHint').textContent = camStatusText();
  }
  // focus box: the camera is asked to focus on the middle (the box) at the start and when it stays blurry (every 3 s at most)
  async function refocusBox(force) {
    const m = camMeter, stream = camStream, tr = stream && stream.getVideoTracks()[0];
    if (!m || !tr || (!force && Date.now() - m.lastFocus < 3000)) return;
    m.lastFocus = Date.now();
    const caps = tr.getCapabilities ? tr.getCapabilities() : {}, fm = caps.focusMode || [], single = fm.includes('single-shot');
    if (!caps.pointsOfInterest && !single) return;
    try {
      const c = { pointsOfInterest: [{ x: 0.5, y: 0.5 }] };
      if (single) c.focusMode = 'single-shot'; else if (fm.includes('continuous')) c.focusMode = 'continuous';
      await tr.applyConstraints({ advanced: [c] });
      if (single && fm.includes('continuous')) setTimeout(async () => { try { if (camStream === stream) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* ignore */ } }, 2500);
    } catch (e) { /* not possible on this phone */ }
  }
  // v2.88 (user 5 Dec, "Read only the box"): the photo is cut to the focus box + 10 % on each side. The box is drawn on the view
  // (object-fit: cover of the video); a full-size photo has the same middle, maybe another shape (4:3 photo, 16:9 video).
  // v2.91: a wider edge (15 % left and right, 25 % above and below: lists often go on past the box); withBox: also the box itself
  // (0..1 of the photo) for the small picture
  // ---------- v2.91 (user 5 Dec: "I need to be able to quickly capture stuff so we can analyze it"): Quick capture ----------
  // The camera takes the front, the list and the nutrition table; nothing is read on the phone. The whole photos go to "Claude
  // check"; Claude reads them, answers the list, and fills Open Food Facts. A barcode (scan, "not found", a result) is kept.
  let capMode = false;
  function quickCapture(p) {
    openLabel(p && p.code ? p : null);
    if (ocrBusy || partsBusy) return;
    capMode = true;
    openCam();
  }
  async function saveCapture() {
    if (!partsList.length) return;
    const files = partsList.map(x => x.file), lf = labelFor, now = Date.now();
    const code = lf && lf.code ? lf.code : 'cap-' + now;
    const had = state.products[code] || (lf && lf.source ? Object.assign({}, lf) : null);
    const p = had || { code, source: 'capture', kind: (lf && lf.kind) || 'food', name: '', brand: '', ingredientsText: '', texts: [], fetchedAt: now };
    if (!p.fetchedAt) p.fetchedAt = now;
    if (!p.name) { p.name = t('qc.name') + ' · ' + new Date(now).toLocaleTimeString(LOCALE[LANG], { hour: '2-digit', minute: '2-digit' }); p.nameFrom = 'capture'; }
    p.capture = { at: now, n: files.length };
    delete p.sent;
    await savePhotos(code, files);
    saveProduct(p);
    addHistory(p, analyze(p).verdict);
    capMode = false;
    $('ocrRead').textContent = t('ocr.read'); $('checkBar').classList.remove('cap');
    clearParts(); closeCam(true);
    toast(tn('qc.saved', files.length));
    renderToCheckRow();
    scanNext();
  }
  async function cropToBox(blob, withBox) {
    const out = (b, box, cut) => (withBox ? { blob: b, box: box || null, cut: cut || null } : b);
    try {
      const v = $('camVideo'), boxEl = $('camBox');
      if (!blob || !v.videoWidth || getComputedStyle(boxEl).display === 'none') return out(blob);
      const view = $('camView').getBoundingClientRect(), box = boxEl.getBoundingClientRect();
      const vw = v.videoWidth, vh = v.videoHeight, s = Math.max(view.width / vw, view.height / vh);
      const nx = x => (x - view.left + (vw * s - view.width) / 2) / (vw * s), ny = y => (y - view.top + (vh * s - view.height) / 2) / (vh * s);
      const mx = box.width * 0.15, my = box.height * 0.25;
      const bmp = await createImageBitmap(blob), W = bmp.width, H = bmp.height, ap = W / H, av = vw / vh;
      if ((ap > 1) !== (av > 1)) { if (bmp.close) bmp.close(); return out(blob); }       // turned photo: keep it whole
      const fx = ap > av ? av / ap : 1, fy = ap < av ? ap / av : 1;                    // the part of the photo the video shows
      const px = u => W * (0.5 + (u - 0.5) * fx), py = u => H * (0.5 + (u - 0.5) * fy);
      const x0 = Math.max(0, px(nx(box.left - mx))), x1 = Math.min(W, px(nx(box.right + mx)));
      const y0 = Math.max(0, py(ny(box.top - my))), y1 = Math.min(H, py(ny(box.bottom + my)));
      const bx = { x0: Math.max(0, px(nx(box.left))) / W, x1: Math.min(W, px(nx(box.right))) / W, y0: Math.max(0, py(ny(box.top))) / H, y1: Math.min(H, py(ny(box.bottom))) / H };
      if (x1 - x0 < W * 0.25 || y1 - y0 < H * 0.15) { if (bmp.close) bmp.close(); return out(blob); }
      const cv = document.createElement('canvas'); cv.width = Math.round(x1 - x0); cv.height = Math.round(y1 - y0);
      cv.getContext('2d').drawImage(bmp, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
      if (bmp.close) bmp.close();
      return out(await new Promise(res => cv.toBlob(b => res(b || blob), 'image/jpeg', 0.92)), bx, { x0: x0 / W, y0: y0 / H, x1: x1 / W, y1: y1 / H });
    } catch (e) { return out(blob); }
  }
  // v2.91: the small picture of a part: the whole photo (not cut) with the box drawn on it as a dashed line
  async function partThumb(file, box) {
    try {
      const bmp = await createImageBitmap(file), S = 160, k = Math.min(S / bmp.width, S / bmp.height);
      const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k), ox = (S - w) / 2, oy = (S - h) / 2;
      const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
      const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.drawImage(bmp, ox, oy, w, h);
      if (bmp.close) bmp.close();
      if (box) { g.setLineDash([7, 5]); g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeRect(ox + box.x0 * w, oy + box.y0 * h, (box.x1 - box.x0) * w, (box.y1 - box.y0) * h); }
      return await new Promise(res => cv.toBlob(b => res(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.8));
    } catch (e) { return null; }
  }
  // ---------- v3.43: the guide in the label camera (user 18 Dec, mockup 5: "Camera B, all on · turn guide: rail · table picture on") ----------
  // One sign at a time over the picture (what to do now), corner marks in its colour, 3 steps with small moving pictures under the camera,
  // a moving help the first 3 times ("?" shows it again), the first photo by itself when the list is sharp, "Check" by itself 4 s after the
  // last photo when you stop turning, and for a round pack 2 rails: the part you have is a blue wagon that slides to the gate (there the
  // next photo is taken); too high or too low = the wagon leaves the rails. The reader, the line-up and the photo code stay as they were.
  // Tests: the automatic parts (at once, first photo, help, Check) only with window.LC_CG (the old checks tap themselves).
  const cgAuto = () => !navigator.webdriver || !!window.LC_CG;
  const GI = { list: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 9.5h8M8 12.5h8M8 15.5h5',
    hold: 'M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
    back: 'M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7', light: 'M15 14c.2-1 .7-1.7 1.5-2.5A6 6 0 1 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4',
    tilt: 'M8.5 3.5l10 3.2-4.4 13.8-10-3.2zM21 15.5a10 10 0 0 1-3 5M18 18.2v2.6h2.6', turn: 'M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8M21 3v5h-5', undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    ok: 'M5 12.5l4.5 4.5L19 7', up: 'M12 20V5M5 12l7-7 7 7', down: 'M12 4v15M5 12l7 7 7-7', blur: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4',
    pic: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l5-5 4 4 2-2 5 5M15 8.5h.01', pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4' };
  const CG_DY = 0.04, CG_SELF = 4000, CG_FIRST = 900, CG_DEMO = 7800;
  let cg = { ok: 0, blur: 0, self: 0, demo: false, demoEnd: 0, sign: '', seen: false, timer: 0 }, cgOnce = false, camAtOnce = false;
  function cgSign() {   // the ONE thing to do now: [text key, colour]
    const m = camMeter, n = partsList.length, now = Date.now(), l = line;
    if (now < cg.blur) return ['blur', 'bad'];
    if (camShooting) return ['hold', 'good'];
    if (now < camSavedUntil) return ['ok', 'good', { n: camSavedN }];
    if (!m) return ['list', ''];
    if (m.st === 'dark') return [$('camTorch').hidden ? 'lightNo' : 'light', 'bad'];
    if (m.st === 'glare') return ['tilt', 'bad'];
    if (n && cgDy()) return [cgDy() > 0 ? 'up' : 'down', 'bad'];   // the label left the rails (l.dy = its height now, from the line-up)
    if (n && l && l.far) return ['undo', 'bad'];
    if ((m.st === 'hold' || m.st === 'far') && !n && m.peak < CAM_MIN) return now - Math.max(m.holdSince, cg.demoEnd) > 6000 ? ['back', 'bad'] : ['list', ''];   // no sharp text seen yet
    if (m.st === 'far') return ['back', 'bad'];
    if (m.st === 'hold') return ['hold', 'bad'];
    if (n) return l && l.edge != null && l.edge < 0.93 ? ['go', 'turn'] : [n > 1 ? 'more' : 'turn', 'turn'];
    if (m.st === 'ok') return cgAuto() ? ['hold', 'good'] : ['tap', 'good'];
    return ['list', ''];
  }
  const cgDy = () => { const l = line; return l && l.edge != null && l.dy != null && Math.abs(l.dy) > CG_DY ? l.dy : 0; };
  function cgRail() {
    const r = $('camRail'), on = !!(partsList.length && line);
    r.hidden = !on; $('photoCam').classList.toggle('railon', on);
    if (!on) return;
    const l = line, e = l.edge == null ? 1 : Math.max(0, Math.min(1, l.edge)), off = cgDy(), w = r.querySelector('.wag');
    r.className = 'camrail' + (off > 0 ? ' low' : off < 0 ? ' high' : '') + (e < 0.93 ? ' go' : '') + (Date.now() < camSavedUntil ? ' got' : '');
    w.style.width = (e * 100).toFixed(1) + '%'; w.style.transform = 'translateY(' + Math.round((l.dy || 0) * $('camView').clientHeight) + 'px)';
  }
  function cgDraw() {
    const b = $('camSign'); if (!b) return;
    const [k, c, v] = cgSign(), key = LANG + k + c + (v ? v.n : '');
    if (cg.sign !== key) {
      cg.sign = key; b.className = 'camsign ' + c + ' k-' + k;
      b.replaceChildren(icon(GI[k === 'go' || k === 'more' ? 'turn' : k === 'lightNo' ? 'light' : k === 'tap' ? 'ok' : k]), el('b', { text: t('cg.' + k, v) }));
    }
    $('photoCam').dataset.cg = c; cgRail();
    const n = partsList.length + keptOff(), left = cg.self ? Math.max(0, Math.ceil((cg.self - Date.now()) / 1000)) : 0;
    $('photoCam').classList.toggle('has', n > 0);
    const rd = $('ocrRead'); if (left) rd.dataset.n = String(left); else delete rd.dataset.n;
    const st = $('camSteps'), cur = n ? 3 : camMeter && camMeter.st === 'ok' || camShooting ? 2 : 1;
    st.querySelectorAll('li').forEach((x, i) => { x.classList.toggle('done', i + 1 < cur); x.classList.toggle('now', i + 1 === cur); });
    $('camMore').hidden = n > 0 || !!capMode;
  }
  function cgTick() {   // the first photo by itself (as the camera after "Not found" does since v3.31), then "Check" by itself when you stop
    if (!camStream || !camMeter || !camUiOn()) return;
    const now = Date.now(), n = partsList.length;
    if (cgAuto() && !n && !camShooting && camMeter.st === 'ok' && !cg.demo && camMode === 'photo' && !sweep) {
      if (!cg.ok) { cg.ok = now; lineRing('hold'); } else if (now - cg.ok > CG_FIRST) { cg.ok = 0; lineRing('shot'); onShutter(); setTimeout(() => lineRing(''), 500); }
    } else if (cg.ok) { cg.ok = 0; lineRing(''); }
    if (cgAuto() && n && !capMode && !(ocrBusy || partsBusy)) {
      const still = !camShooting && !cgDy() && (!line || line.edge == null || line.edge > 0.93);   // not while the wagon is off the rails
      if (!still) cg.self = 0; else if (!cg.self) cg.self = now + CG_SELF; else if (now > cg.self) { cg.self = 0; $('ocrRead').click(); }
    } else cg.self = 0;
    if (cg.demo && now > cg.demoEnd) cgDemo(false);
    cgDraw();
  }
  function cgDemo(on) {
    cg.demo = on; cg.demoEnd = on ? Date.now() + CG_DEMO : 0;
    const d = $('camDemo'); d.hidden = !on;
    if (on) { d.classList.remove('run'); void d.offsetWidth; d.classList.add('run'); }
  }
  function cgStart() {   // the live view is on: a fresh start; the moving help the first 3 times
    cg.ok = 0; cg.self = 0; cg.sign = '';
    const k = store.get('camDemo', 0);
    if (cgAuto() && !partsList.length && !keptOff() && !cg.seen && k < 3) { cgDemo(true); store.set('camDemo', k + 1); }
    cg.seen = true;
    clearInterval(cg.timer); cg.timer = setInterval(() => { if (!camOpen) { clearInterval(cg.timer); cg.timer = 0; return; } cgTick(); }, 150);
  }
  function cgBlurry(part) {   // v3.43: a blurry photo goes, no question; the sign says it and the next photo is taken (by itself or by you)
    const i = partsList.indexOf(part);
    if (i >= 0) { URL.revokeObjectURL(part.url); if (part.thumb) URL.revokeObjectURL(part.thumb); partsList.splice(i, 1); }
    cg.blur = Date.now() + 1500; renderParts(); refocusBox(true); cgDraw();
  }
  const CG_PIC = {   // 3 small moving pictures: a pack in the frame, a steady phone, a bottle on a table that turns
    s1: '<svg viewBox="0 0 96 72" aria-hidden="true"><g class="p1"><rect x="30" y="14" width="36" height="46" rx="3" class="pk"/><path d="M36 24h24M36 31h24M36 38h24M36 45h15" class="ln"/></g><path d="M20 18v-8h10M66 10h10v8M76 56v8H66M30 64H20v-8" class="fr"/></svg>',
    s2: '<svg viewBox="0 0 96 72" aria-hidden="true"><rect x="31" y="6" width="34" height="60" rx="6" class="ph"/><path d="M37 22h22M37 29h22M37 36h14" class="ln"/><circle cx="48" cy="55" r="5" class="sh"/><circle cx="48" cy="55" r="9" class="rg"/></svg>',
    s3: id => '<svg viewBox="0 0 96 72" aria-hidden="true"><path d="M41 6h14v9c6 3 9 8 9 14v33a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4V29c0-6 3-11 9-14z" class="pk"/><clipPath id="' + id + '"><rect x="33" y="31" width="30" height="26"/></clipPath><g clip-path="url(#' + id + ')"><g class="mv"><path d="M20 37h60M20 44h52M20 51h60" class="ln" stroke-dasharray="9 4"/></g></g><path d="M22 60c8 9 44 9 52 0M74 60l1-7M74 60l-7 0" class="ar"/><path d="M8 67h80" class="tb"/></svg>' };
  function cgInit() {
    const cv = $('camView'), html = s => { const d = document.createElement('div'); d.innerHTML = s; return d.firstElementChild; };
    cv.append(el('button', { type: 'button', id: 'camSign', class: 'camsign', 'aria-live': 'polite', onclick: e => { e.stopPropagation(); if (/k-light/.test(e.currentTarget.className) && !$('camTorch').hidden) $('camTorch').click(); } }),
      html('<div class="camframe" id="camFrame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'),
      html('<div class="camrail" id="camRail" hidden aria-hidden="true"><span class="wag"></span><i class="rt"></i><i class="rb"></i><span class="gate"></span><span class="chev"><b></b><b></b><b></b></span></div>'),
      html('<div class="camdemo" id="camDemo" hidden><div class="cd"><figure class="a">' + CG_PIC.s1 + '<figcaption></figcaption></figure><figure class="b">' + CG_PIC.s2 + '<figcaption></figcaption></figure><figure class="c">' + CG_PIC.s3('cgClipA') + '<figcaption></figcaption></figure><p><i></i><i></i><i></i></p></div></div>'));
    $('camDemo').addEventListener('click', e => { e.stopPropagation(); cgDemo(false); });
    $('camWide').before(el('button', { type: 'button', class: 'camx camhow', id: 'camHow', onclick: e => { e.stopPropagation(); cgDemo(!cg.demo); } }, '?'));
    const steps = el('ol', { class: 'camsteps', id: 'camSteps' }, ...['s1', 's2', 's3'].map(k => { const li = html('<li>' + (k === 's3' ? CG_PIC.s3('cgClipB') : CG_PIC[k]) + '<b></b></li>'); li.dataset.k = k; return li; }));
    // Gallery and Type stay in the camera (the Label screen with them is one Back away)
    const gal = el('button', { type: 'button', class: 'btn btn-ghost', id: 'cgGal' }, icon(GI.pic), el('span', {}));
    gal.addEventListener('click', () => { $('photoPick').click(); closeCam(); });
    const typ = el('button', { type: 'button', class: 'btn btn-ghost', id: 'cgType' }, icon(GI.pen), el('span', {}));
    typ.addEventListener('click', () => { const p = labelFor; closeCam(true); openType(p); });
    $('camView').after(steps, el('div', { class: 'cammore', id: 'camMore' }, gal, typ));
    cgText();
  }
  function cgText() {
    if (!$('camDemo')) return;
    [...$('camDemo').querySelectorAll('figcaption')].forEach((x, i) => { x.textContent = t('cg.' + ['s1', 's2', 'table'][i]); });
    $('camSteps').querySelectorAll('li').forEach(li => { li.querySelector('b').textContent = t('cg.' + (li.dataset.k === 's3' ? 'table' : li.dataset.k)); });
    $('camHow').setAttribute('aria-label', t('cg.how'));
    $('cgGal').lastElementChild.textContent = t('lbl.gallery'); $('cgType').lastElementChild.textContent = t('type.short');
    cg.sign = '';
  }
  function initCam() {
    cgInit();
    $('takePhoto').addEventListener('click', () => openCam());
    $('shutter').addEventListener('click', onShutter);
    $('modePhoto').addEventListener('click', () => { if (!sweep) setCamMode('photo'); });
    $('modeSweep').addEventListener('click', () => { if (!sweep) setCamMode('sweep'); });
    $('camClose').addEventListener('click', () => { if (camAtOnce && !capMode) { goHome(); return; } return history.state && history.state.view === 'cam' ? history.back() : closeCam(true); });   // v3.43: ✕ = the start screen
    $('camView').addEventListener('click', tapFocus);
    $('camZoom').addEventListener('input', async () => {
      const tr = camStream && camStream.getVideoTracks()[0];
      try { await tr.applyConstraints({ advanced: [{ zoom: +$('camZoom').value }] }); $('camWide').setAttribute('aria-pressed', String(+$('camZoom').value <= +$('camWide').dataset.min)); } catch (e) { /* not possible */ }
      lineRender();                                                 // v3.34 / v3.35: another zoom: no line-up (same zoom: it comes back)
    });
    $('camTorch').addEventListener('click', async () => {
      const tr = camStream && camStream.getVideoTracks()[0], b = $('camTorch'), on = b.getAttribute('aria-pressed') !== 'true';
      try { await tr.applyConstraints({ advanced: [{ torch: on }] }); b.setAttribute('aria-pressed', String(on)); } catch (e) { toast(t('toast.torchFail')); }
    });
    $('camWide').addEventListener('click', async () => {
      const tr = camStream && camStream.getVideoTracks()[0], b = $('camWide'), on = b.getAttribute('aria-pressed') !== 'true';
      try { await tr.applyConstraints({ advanced: [{ zoom: on ? +b.dataset.min : 1 }] }); b.setAttribute('aria-pressed', String(on)); if (!$('camZoom').hidden) $('camZoom').value = on ? b.dataset.min : 1; } catch (e) { /* not possible */ }
      lineRender();                                                 // v3.34 / v3.35
    });
    // v3.34 / v3.35: the line-up follows the picture size and the view size
    ['loadedmetadata', 'resize'].forEach(ev => $('camVideo').addEventListener(ev, () => { fitPhotoCam(); lineRender(); }));
    window.addEventListener('resize', () => { fitPhotoCam(); lineRender(); });
    ['loadedmetadata', 'resize'].forEach(ev => $('video').addEventListener(ev, fitCam));   // v3.40: the barcode camera knows the picture's shape now
  }

  // Read every photo (the box finds the list on each), join the texts, check once.
  // The same list read from several pictures comes back with small spelling differences: near-identical names count once.
  function dedupeNames(text) {
    const grams = k => { const g = new Map(); for (let i = 0; i < k.length - 1; i++) g.set(k.slice(i, i + 2), (g.get(k.slice(i, i + 2)) || 0) + 1); return g; };
    const dice = (a, b) => {
      let inter = 0; for (const [k, n] of a.g) inter += Math.min(n, b.g.get(k) || 0);
      return (2 * inter) / Math.max(1, a.len + b.len - 2);
    };
    const kept = [];
    return String(text).split(/(?<=[,;])\s*/).filter(seg => {
      const k = seg.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      if (k.length < 5) return true;
      const me = { g: grams(k), len: k.length };
      if (kept.some(o => dice(o, me) >= 0.7)) return false;
      kept.push(me); return true;
    }).join(' ');
  }
  // v2.20: names read from several frames: each name once, with its best reading (known in the data > well formed > seen in more frames).
  // Nothing is joined as running text, so a broken frame cannot break the names of a good one.
  function consensusNames(reads, ctx) {
  // ctx: { split(text)->[names], known(name)->bool, dice(a,b)->0..1 }
  const HEAD = /^\s*(sonstige\s+)?(bestandteile|inhaltsstoffe|zutaten|ingredients|съставки)\s*[:：]?\s*/i;
  const JUNK = /[©®™@“”‘’"«»|\\<>=+~^_*#]/;
  const clusters = [];
  reads.forEach((text, fi) => {
    const seen = new Set();
    let afterTrace = false;   // v2.35: after the "may contain" line only allergen names follow (the rest is other label text)
    // v2.35: a piece with a sentence end ("оцветител (паприка екстракт). МОЖЕ ДА СЪДЪРЖА ЯЙЦА") keeps the name before it and a
    // "may contain" line after it; other sentences after it are still dropped (label text such as "Store in a dry place")
    ctx.split(String(text || '').replace(HEAD, '')).flatMap(raw => { const pp = raw.split(/\.\s+(?=\p{L})/u); return pp.length < 2 ? [raw] : [pp[0], ...pp.slice(1).filter(x => ctx.trace && ctx.trace(x))]; }).forEach((raw, pos) => {
      let name = raw.replace(HEAD, '').replace(/^[\s:;,.\-–]+|[\s:;,.]+$/g, '').trim().replace(/^[^:()\[\]]{1,25}:\s+/, '');
      if ((name.match(/[)\]]/g) || []).length > (name.match(/[(\[]/g) || []).length) name = name.replace(/[)\]]+$/, '').trim();   // v2.51: "rosemary extract]" (the end of a sub-list)
      const letters = (name.match(/\p{L}/gu) || []).length;
      // v2.35: short names (сол, соя, Salz) are kept when the data knows them, they name an allergen, or 2+ photos read them
      const allergen = ctx.allergen ? ctx.allergen(name) : false, trace = ctx.trace ? ctx.trace(name) : false;
      if (letters < 3 || (letters < 5 && !/^\p{L}+$/u.test(name))) return;
      if (afterTrace && !allergen && !trace) return;
      if (trace) afterTrace = true;
      const short = letters < 5;
      const open = (name.match(/[(\[]/g) || []).length, close = (name.match(/[)\]]/g) || []).length;
      const words = name.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim().split(/\s+/).length;
      const known = ctx.known(name) && words <= 7 && name.length <= 70 && !/\.\s+\p{L}/u.test(name);   // a long run of text is never "a known name" because one word in it is known
      if (JUNK.test(name) || (!known && words >= 3 && name.split(/\s+/).filter(w => w.replace(/[^\p{L}]/gu, '').length <= 3).length >= words - 1)) return;   // garbage (© @ …, or a string of tiny word pieces) is no name
      const clean = !JUNK.test(name) && (letters / name.replace(/\s/g, '').length >= 0.5 || /\bE\s?\d{3}/.test(name)) && open === close && /^[\p{L}\p{N}(\[]/u.test(name);
      const sentence = !known && !allergen && !trace && (name.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim().split(/\s+/).length > 7 || /\.\s+\p{L}|drogerie|markt\b|d\.?o\.?o\b|gmbh|parabe|colorant|made in|hergestellt|anwendung|:\s|beilage|beachten|apotheke|arzt\b|use on skin|package leaflet|keep out|außerhalb|reach of/iu.test(name));           // a sentence of the label, not a name
      const q = known ? 3 : clean && !sentence ? 1 : 0;
      if (q === 0) return;
      const k = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const id = ctx.ident ? ctx.ident(name) : null;                  // the name the data knows it as (also for a little misread name)
      let c = (id && clusters.find(c => c.ids.has(id))) || clusters.find(c => c.keys.some(x => x === k || (ctx.dice(x, k) >= 0.8 && Math.min(x.length, k.length) / Math.max(x.length, k.length) >= 0.9 && x.slice(0, 3) === k.slice(0, 3))));
      if (!c) { c = { keys: [], ids: new Set(), variants: [], first: fi * 100 + pos, short, allergen, frames: new Set() }; clusters.push(c); }
      c.keys.push(k); if (id) c.ids.add(id); c.frames.add(fi); if (allergen) c.allergen = true; if (!short) c.short = false;
      let v = c.variants.find(v => v.name === name);
      if (!v) { v = { name, q, n: 0, frames: new Set() }; c.variants.push(v); }
      if (!v.frames.has(fi)) { v.frames.add(fi); v.n++; }
    });
  });
  clusters.forEach(c => { c.best = c.variants.sort((x, y) => y.q - x.q || y.n - x.n || y.name.length - x.name.length)[0]; });
  // an unknown piece that sits inside a longer name (a name cut at the edge of a frame) is not a name of its own
  const gramsOf = k => { const m = new Set(); for (let i = 0; i < k.length - 1; i++) m.add(k.slice(i, i + 2)); return m; };
  const kept = clusters.filter(c => {
    if (c.short && !(c.best.q >= 3 || c.allergen || c.frames.size >= 2)) return false;
    if (c.best.q >= 3 || c.allergen || /\bE\s?\d{3}/.test(c.best.name)) return true;
    const mine = c.best.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    // v2.51: a piece cut at the edge of a photo ("itric acid", "mato powder", "atric acid", "olive ol", "osphae") is a part of
    // a better name from another photo: same letters, or one letter different, inside that name
    const nearIn = (ok, m) => {
      for (let i = 0; i + m.length <= ok.length; i++) {
        let d = 0;
        for (let j = 0; j < m.length && d <= 1; j++) if (ok[i + j] !== m[j]) d++;
        if (d <= 1) return true;
      }
      return false;
    };
    if (mine.length >= 5 && clusters.some(o => o !== c && o.best.q >= c.best.q && (o.best.q >= 3 || o.frames.size >= c.frames.size)
      && (o.best.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).length > mine.length && nearIn(o.best.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), mine))) return false;
    if (mine.length < 8) return true;
    const g = gramsOf(mine);
    return !clusters.some(o => {
      if (o === c) return false;
      const ok = o.best.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      if (ok.length < mine.length + 4) return false;
      return ok.includes(mine);
    });
  });
  kept.sort((a, b) => a.first - b.first);
  return kept.map(c => c.best.name);
}
  // v3.03 (multi-photo study 7 Dec, user OK for mockup "B"): each photo is read alone; the lists are lined up BY ORDER with the list
  // that has the most known names (dynamic programming on crossKey: same / near (a few letters) / one name read as two). Per place a
  // known name beats an unknown one, then the majority, then the main list. A known name that only another photo read goes in at its
  // place; an unknown one only before or after the main list (the part the main photo did not see). Marks per name: 'two' = 2+ photos
  // read it, 'one' = 1 photo read it but another photo covers that part of the list, 'dis' = the photos read 2 different known names.
  // A name outside the part another photo covers gets no mark. null when no other list shares 2+ names with the main list.
  // v3.33 (join study 13 Dec, user 13 Dec "yes": gold photos cut into 2 overlapping halves): a join keeps every name of the main photo
  // (the most known names). A photo that shares fewer than 2 names keeps its new names before / after the main list (was: the old
  // consensusNames way, which could drop names of the best photo); a cut bracket is split at its commas; a name the list has twice stays
  // twice; 'one' only between 2 names both photos read, with nothing else between them in the other photo.
  // v3.33: + Romanian / Italian / Spanish ("Ingrediente:" left "e:" in front of the 1st name)
  const MERGE_HEAD = /^\s*(?:sonstige\s+)?(?:bestandteile|inhaltsstoffe|zutaten|zutat|ingredientes|ingrediente|ingredienti|ingredients?|ingr[eé]dients?|съставки|състав)\s*[:：]?\s*/i;
  function alignMerge(texts) {
    const kOf = s => crossKey(s) || String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const near = (a, b) => { if (!a || !b) return false; if (a === b) return true; const L = Math.max(a.length, b.length), m = Math.floor(L * 0.25); return Math.min(a.length, b.length) >= 4 && m >= 1 && lev2(a, b, m) <= m; };
    const glue = (a, b) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 6 && lev2(a, b, 1) <= 1));   // one name read as two: almost the same letters
    // v3.33 (join study 13 Dec): a bracket cut at the photo edge never closes ("Vitamine (Vitamin C, Niacin, Folsäure" + no ")"), so the
    // whole rest of the photo was one long piece and the photos shared too few names to line up. Such a piece is split at its commas,
    // like the shown names (db.js labelSegments rule A); a comma before a digit stays ("6,5%").
    const openSeg = s => { const o = (s.match(/[(\[]/g) || []).length, c = (s.match(/[)\]]/g) || []).length; if (o <= c || !/[,;]/.test(s)) return [s]; const p = s.split(/[,;](?!\d)/).map(x => x.trim()).filter(Boolean); return p.length > 1 ? p : [s]; };
    // v3.33: "Salz. Kann Spuren von Soja enthalten." = a name + the "may contain" sentence (so new names of another photo go before it)
    const trSeg = s => { const p = s.split(/\.\s+(?=\p{L})/u); return p.length > 1 && TRACE_LINE.test(p.slice(1).join('. ')) && !TRACE_LINE.test(p[0]) ? [p[0], p.slice(1).join('. ')] : [s]; };
    const L = texts.map(tx => {
      const s0 = String(tx || ''), hm = s0.match(MERGE_HEAD);
      const segs = LCDB.splitIngredients(s0.replace(MERGE_HEAD, '')).flatMap(openSeg).flatMap(trSeg).map(s => s.trim().replace(/^[,;]\s*|\s*[,;]$/g, '')).filter(s => /\p{L}{2}|\p{L}\s?\d/u.test(s));   // v3.33: + "E476", "B12" (1 letter + digits)
      return { head: hm ? hm[0] : '', segs, keys: segs.map(kOf), kn: segs.map(s => nameKnown(s)) };
    });
    if (L.filter(x => x.segs.length).length < 2) return null;
    // v3.33: the main list = the photo with the most known names as the answer shows them (labelSegments: big bracket groups are split)
    const shown = texts.map(tx => LCDB.labelSegments(String(tx || '').replace(MERGE_HEAD, ''))), knS = shown.map(x => x.segs.filter(s => nameKnown(LCDB.unHead(s))).length);
    let bi = -1; L.forEach((x, i) => { if (x.segs.length && (bi < 0 || knS[i] > knS[bi])) bi = i; });
    const B = L[bi], n = B.segs.length;
    const slots = B.segs.map((s, i) => ({ v: [{ s, k: B.keys[i], f: bi, kn: B.kn[i] }], ins: [], cov: new Set(), split: null }));
    const pre = [], loose = [];
    let shared = 0;
    L.forEach((O, oi) => {
      if (oi === bi || !O.segs.length) return;
      const m = O.segs.length, H = [], T = [];
      for (let i = 0; i <= n; i++) { H.push(new Float32Array(m + 1)); T.push(new Uint8Array(m + 1)); }
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
        if (!i && !j) continue;
        let h = -1e9, tt = 0;
        if (i && j) {
          const a = B.keys[i - 1], b = O.keys[j - 1], v = H[i - 1][j - 1] + (a === b ? 3 : near(a, b) ? 1.5 : -1);
          if (v > h) { h = v; tt = 1; }
          if (j > 1 && glue(a.replace(/\s/g, ''), (O.keys[j - 2] + b).replace(/\s/g, ''))) { const v2 = H[i - 1][j - 2] + 2.5; if (v2 > h) { h = v2; tt = 2; } }
          if (i > 1 && glue((B.keys[i - 2] + a).replace(/\s/g, ''), b.replace(/\s/g, ''))) { const v3 = H[i - 2][j - 1] + 2.5; if (v3 > h) { h = v3; tt = 3; } }
        }
        if (i) { const v = H[i - 1][j] - 0.5; if (v > h) { h = v; tt = 4; } }
        if (j) { const v = H[i][j - 1] - 0.5; if (v > h) { h = v; tt = 5; } }
        H[i][j] = h; T[i][j] = tt;
      }
      const hit = [], ins = [], hj = new Map();                  // hj: B slot -> the place (index) of its name in this photo's list
      let i = n, j = m;
      while (i > 0 || j > 0) {
        const tt = T[i][j], x = j ? { s: O.segs[j - 1], k: O.keys[j - 1], f: oi, kn: O.kn[j - 1], j: j - 1 } : null;
        if (tt === 1) { if (near(x.k, B.keys[i - 1])) { slots[i - 1].v.push(x); hit.push(i - 1); hj.set(i - 1, j - 1); } else ins.push([i - 1, x]); i--; j--; }
        else if (tt === 2) { (slots[i - 1].split = slots[i - 1].split || []).push([O.segs[j - 2], O.segs[j - 1], oi]); hit.push(i - 1); hj.set(i - 1, j - 1); i--; j -= 2; }
        else if (tt === 3) { slots[i - 1].v.push(Object.assign({}, x, { glued: true })); slots[i - 2].v.push(Object.assign({}, x, { glued: true })); hit.push(i - 1, i - 2); hj.set(i - 1, j - 1); hj.set(i - 2, j - 1); i -= 2; j--; }
        else if (tt === 4) i--;
        else if (tt === 5) { ins.push([i - 1, x]); j--; }
        else break;
      }
      // v3.33: too few shared names to line up this photo: its new names are kept (loose), before or after the main list
      if (hit.length < 2) { loose.push({ O, oi }); return; }
      shared += hit.length;
      // v3.33: "only 1 photo read it" is asked only where BOTH photos saw that part of the label: between 2 names both photos read,
      // with nothing else between them in the other photo (a name outside the other photo's view, e.g. the start or the end of a
      // line on a round bottle, has other names of that photo around it: no question)
      const hs = [...hj.keys()].sort((a, b) => a - b);
      for (let q = 0; q + 1 < hs.length; q++) {
        const a = hs[q], b = hs[q + 1];
        if (b - a > 1 && hj.get(b) === hj.get(a) + 1) for (let s = a + 1; s < b; s++) slots[s].cov.add(oi);   // only this photo missed it
      }
      const lo = Math.min(...hit), hi = Math.max(...hit);
      const tight = (at, x) => { if (at < lo || at >= hi || !hj.has(at)) return false; const b = hs.find(s => s > at); return b === at + 1 && x.j > hj.get(at) && x.j < hj.get(b); };   // the other photo read only names there
      for (const [at, x] of ins) { if (at < 0) pre.push(x); else slots[at].ins.unshift(Object.assign(x, { inside: tight(at, x) })); }
    });
    if (!shared && !loose.length) return null;
    const most = new Map(); L.forEach(x => { const c = new Map(); x.keys.forEach(k => c.set(k, (c.get(k) || 0) + 1)); c.forEach((v, k) => most.set(k, Math.max(most.get(k) || 0, v))); });
    const out = [], have = new Map(), kn = s => nameKnown(s);
    const reads = vs => { const r = texts.map(() => null); for (const x of vs) if (r[x.f] == null && !x.glued) r[x.f] = x.s; return r; };
    // v3.33: a name the list has twice ("Zucker" in the chocolate and in the list) stays twice, as with 1 photo
    // v3.33: each name keeps its own brackets: a bracket the photo edge cut is closed, a lone ")" goes ("biljna ulja (repičino" + ", … ," +
    // "n-mononitrat)" of the other photo became one long name)
    const bal = s => { const st = []; let t = ''; for (const ch of String(s)) { if (ch === '(' || ch === '[') { st.push(ch === '(' ? ')' : ']'); t += ch; } else if (ch === ')' || ch === ']') { if (st.length) { st.pop(); t += ch; } } else t += ch; }
      return (t.replace(/\s+$/, '') + st.reverse().join('')).replace(/\(\s*\)|\[\s*\]/g, '').trim(); };
    const add = (name0, st, r, a) => { const name = bal(name0), k = kOf(name); if (!k || (have.get(k) || 0) >= (most.get(k) || 1)) return; have.set(k, (have.get(k) || 0) + 1); out.push({ n: name, st, r, a }); };
    const flat = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const prevOn = f => { for (let q = out.length - 1; q >= 0; q--) if (out[q].r && out[q].r[f]) return out[q].r[f]; return null; };
    const insert = (x, inside, end, at) => {
      if (!(x.kn || end) || B.keys.includes(x.k)) return;
      const f = flat(x.s), nb = [B.segs[at], B.segs[at + 1]].filter(Boolean).map(flat);
      if (f.length >= 3 && nb.some(t => t.length > f.length && (t.startsWith(f) || t.endsWith(f)))) return;   // v3.33: the start / end of the name next to it, cut at the photo edge
      const r = texts.map(() => null); r[x.f] = x.s;
      add(x.s, inside ? 'one' : '', r, inside ? texts.map((_, f) => (f === x.f ? null : prevOn(f))) : null);
    };
    // v3.33: the new names of a photo that did not line up: not a name of the list already (same or near letters, or a piece of a
    // longer name cut at the photo edge), and not a long run of label text
    const isNew = (s, k, known) => !out.some(o => { const ok = kOf(o.n), on = flat(o.n), f = flat(s); return ok === k || near(ok, k) || (!known && f.length >= 4 && on.length > f.length && (on.startsWith(f) || on.endsWith(f))); });
    const clean = s => { const l = (s.match(/\p{L}/gu) || []).length; return l >= 4 && !/[©®™@“”‘’"«»|\\<>=+~^_*#]/.test(s) && l / s.replace(/\s/g, '').length >= 0.5 && (s.match(/[(\[]/g) || []).length === (s.match(/[)\]]/g) || []).length
      && /^[\p{L}\p{N}(\[]/u.test(s) && s.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim().split(/\s+/).length <= 7 && !/\.\s+\p{L}/u.test(s); };
    // its names (part 'main') go before or after the main list, by photo order; its "may contain" part ('tr') at the very end. A sentence of
    // label text after a name ("Salz. Store in a dry place") is left out, a "may contain" sentence after it is kept ("Salz. Kann Spuren …")
    const looseOf = (O, oi, part) => { let inT = false;
      shown[oi].segs.forEach((s0, j) => { if (j >= shown[oi].traceFrom - 1) inT = true; LCDB.unHead(s0).split(/\.\s+(?=\p{L})/u).forEach((s1, q) => {
        const s = s1.trim().replace(/[\s.]+$/, ''), t = (s.match(TRACE_LINE) || {}).index === 0; if (t) inT = true;
        if ((inT ? 'tr' : 'main') !== part || (q && !inT)) return;
        const k = kOf(s), known = nameKnown(s);
        if (!k || !(known || t || clean(s)) || !isNew(s, k, known)) return;
        const r = texts.map(() => null); r[oi] = s; add(s, '', r, null); }); }); };
    for (const x of loose) if (x.oi < bi) looseOf(x.O, x.oi, 'main');
    for (const x of pre.reverse()) insert(x, false, true, -1);
    const tr = slots.findIndex((z, si) => si > 0 && (z.v[0].s.match(TRACE_LINE) || {}).index === 0);   // the "may contain" part of the main list
    slots.forEach((sl, si) => {
      if (si === tr) for (const x of loose) if (x.oi > bi) looseOf(x.O, x.oi, 'main');   // new names go before "may contain"
      const sp = (sl.split || []).find(([a, b]) => kn(a) && kn(b));
      if (sp && !B.kn[si]) { const r = texts.map(() => null); r[sp[2]] = sp[0]; add(sp[0], 'two', r); add(sp[1], 'two', r.map(x => (x ? sp[1] : null))); }
      else {
        const pool = sl.v.filter(x => x.kn && !x.glued).length ? sl.v.filter(x => x.kn && !x.glued) : sl.v.filter(x => !x.glued);
        const cnt = new Map(); pool.forEach(x => cnt.set(x.k, (cnt.get(x.k) || 0) + 1));
        let best = pool.find(x => x.f === bi) || pool[0];
        for (const x of pool) if (cnt.get(x.k) > cnt.get(best.k)) best = x;
        // v3.33: never a reading with fewer names than the main photo's ("18% voćni pripravak (50% višnja)" in place of the main photo's
        // "18 % voćni pripravak (50% višnja i sok višnje …, šećer, …, aroma)")
        const mine = sl.v[0];
        if (best !== mine && LCDB.labelSegments(best.s).segs.length < LCDB.labelSegments(mine.s).segs.length) best = mine;
        const knownKeys = new Set(sl.v.filter(x => x.kn && !x.glued).map(x => x.k));
        const st = knownKeys.size >= 2 ? 'dis' : sl.v.length >= 2 || sl.split ? 'two' : sl.cov.size ? 'one' : '';
        add(best.s, st, reads(sl.v), st === 'one' ? texts.map((_, f) => (f === bi ? null : prevOn(f))) : null);
      }
      for (const x of sl.ins) insert(x, x.inside && si < n - 1, si === n - 1, si);
    });
    if (tr < 0) for (const x of loose) if (x.oi > bi) looseOf(x.O, x.oi, 'main');
    for (const x of loose) looseOf(x.O, x.oi, 'tr');
    const names = out.map(x => x.n);
    const text = (B.head || (L.find(x => x.head) || {}).head || '') + names.map((x, i) => (i && (x.match(TRACE_LINE) || {}).index === 0 ? '. ' : i ? ', ' : '') + x).join('');   // a "may contain" sentence of its own after a dot
    return { text, names, marks: out.filter(x => x.st), bi, loose: loose.length };
  }
  const bigramDice = (a, b) => {
    const g = k => { const m = new Map(); for (let i = 0; i < k.length - 1; i++) m.set(k.slice(i, i + 2), (m.get(k.slice(i, i + 2)) || 0) + 1); return m; };
    const A = g(a), B = g(b); let inter = 0; for (const [k, n] of A) inter += Math.min(n, B.get(k) || 0);
    return (2 * inter) / Math.max(1, a.length + b.length - 2);
  };
  const nameIdent = n => {
    try {
      const r = LCDB.checkCosmetic(n, LANG);
      if (r.length === 1 && r[0].found) return r[0].name;
      const sg = LCDB.suggestCosmetic(n);
      return sg && sg.d <= 2 ? sg.inci : null;
    } catch (e) { return null; }
  };
  // v3.18 (user 10 Dec, market test: "the app starts reading it while I am correcting the borders … Either show it is AUTO and don't
  // let me correct it, OR let me correct it first and then press Check"; mockup line "2=A"): while the photos are read, the box the
  // app found is a fixed green "AUTO" frame (no corners, no drag) with "AUTO: the app finds the list and reads it." A weak read
  // still offers "Set the edges and read again" on the result. Edges you set there: "Reading the list with your edges…".
  // v3.23 (user 11 Dec: "it automatically starts reading auto ... I dont see the option to manually adjust the window myself"; then "I like
  // the auto function happening on the background while you adjust, just remove the indication that it works while I adjust"; mockup
  // "drag while AUTO reads quietly", "yes rebuild ... make some view/icon showing you can drag"): one photo read with AUTO: the frame has
  // corners and a finger sign, "Box wrong? Drag the corners." Your first touch makes it YOUR BOX: every reading sign goes away (ring, %,
  // chip, bar, status line), AUTO goes on quietly, and "Read my box" reads your box (AUTO stops; its answer is never shown). No touch =
  // the AUTO answer as before. Several photos: the frame stays fixed (v3.18).
  // v3.30 (user 12 Dec: "if I move it while it reads does it change what it's reading or is it only an illusion? Let's fix to what I see is
  // what I get"; mockup C; "first auto and then adjust if I'm not satisfied"): the v3.23 hidden AUTO read and "Read my box" are gone. While
  // the app finds the list there is no box; then the box is exactly what is read. A touch on the box stops the read at once (its answer is
  // dropped): "Let go to read this box". When you let go, exactly that box of the photo on the screen is read, from 0 %.
  let autoRead = '', readBase = null, lastPhone = false;  // readBase = the list of the photo before (2nd photo) of the read on the screen
  function autoMarks(on, mine) {
    autoRead = on ? (mine ? 'mine' : 'auto') : '';
    if (!on) $('cropBox').classList.remove('auto', 'drag', 'moving');
    rdRender();
    dragHint();
  }
  function dragHint() {                                   // v3.23: the finger sign on a box you may drag (v3.30: the edges screen only)
    $('cropBox').classList.toggle('hint', !cropTouched && !!edgeStep);
  }
  function stopRead() {                                   // the read on the screen stops (Paddle at once; Tesseract: its running read ends first)
    if (!(ocrBusy || partsBusy)) return false;
    labelGen++; ocrHalt = true; findTask = null; stopPaddle();
    return true;
  }
  async function readStopped() {
    for (let i = 0; i < 600 && (partsBusy || ocrBusy); i++) await new Promise(r => setTimeout(r, 50));
    ocrHalt = false;
  }
  function rdGrab() {                                     // your finger on the box
    rdSeq++; rdMine = true; cropTouched = true;
    stopRead(); readPct = 0;
    rdSet('drag');
  }
  async function rdRelease() {                            // you let go: your box is read
    const me = ++rdSeq;
    await readStopped();
    if (me !== rdSeq || rdPhase !== 'drag') return;
    rdReadBox(true);
  }
  function rdReadBox(mine) {                              // read exactly the box on the photo on the screen, from 0 % (mine = you moved it)
    if (!ocrFile) return;
    if (!partsList.length) partsList.push({ file: ocrFile, read: null, box: null, cut: ocrCut, url: URL.createObjectURL(ocrFile), phone: lastPhone });
    partsList[0].keep = Object.assign({}, crop); partsList[0].keepMine = !!mine;
    prevPart = readBase;
    readParts();
  }
  async function rdCam(second) {                          // Retake / 2nd photo: the read on the screen stops first (its answer is dropped)
    const me = ++rdSeq;
    rdLangOpen(false);
    if (stopRead()) { rdSet('idle'); await readStopped(); }
    if (me !== rdSeq) return;
    if (second) secondPhoto(null); else { prevPart = null; openCam(); }
  }
  async function rdPickLang(v) {                          // Language: the box on the screen is read again with it, from 0 %
    ocrOnce = null; store.set('ocrPick', v); renderOcrLang(); rdLangOpen(false);
    if (!(rdPhase === 'read' || rdPhase === 'idle') || !rdOne() || $('cropBox').hidden) return;   // finding: the read after it uses it
    const me = ++rdSeq;
    if (stopRead()) { readPct = 0; rdRender(); await readStopped(); }
    if (me !== rdSeq) return;
    rdReadBox(rdMine);                                    // the same box: "Reading the list…" or "Reading your box…" as before
  }
  const nameKnown = n => { try { const r = LCDB.checkCosmetic(n, LANG); if (r.length === 1 && r[0].found) return true; return LCDB.checkFood(n, LANG).additives.length > 0 || LCDB.knownFood(n); } catch (e) { return false; } };
  async function readParts() {
    if (!partsList.length || ocrBusy || partsBusy) return;
    const files = partsList.map(p => p.read || p.file), wholes = partsList.map(p => p.file), cuts = partsList.map(p => p.cut || null), base = prevPart, gen = labelGen;   // v2.91: the reader gets the box, Claude the whole photo
    const keeps = partsList.map(p => p.keep || null);                    // v3.30: a box you set on the photo on the screen
    const strip = partsList[partsList.length - 1].strip || null;           // v3.34: the right edge of the last photo (for the next photo)
    const phone = partsList.length === 1 && !!partsList[0].phone; lastPhone = phone;   // v3.30: one photo from the phone (it had "Check")
    prevPart = null;
    camOpen = false; stopPhotoCam();
    setCamUi(false, true);
    $('photoStart').hidden = true;
    collect = []; partsBusy = true; bgStart(); againStop();
    soloRead = files.length === 1 && !(base && base.text);                // v3.20
    readBase = base;
    rdMine = files.length === 1 && !!((keeps[0] && partsList[0].keepMine) || partsList[0].mine);   // v3.30: "Reading your box…" from 0 %
    readPct = 0; readPart = { base: 0, span: 1, find: 0 }; readDone = null;   // v2.85
    const pc = $('photoCam'), lp = $('labelPanel');
    if (files.length > 1) {                                       // v2.18.3: stay on one screen: the small pictures show which one is read now
      pc.hidden = false; pc.classList.add('nolive', 'reading'); lp.classList.add('reading');
    }
    autoMarks(true, partsList.every(x => x.mine));                       // v3.18
    try {
      for (let i = 0; i < files.length; i++) {
        readingIdx = files.length > 1 ? i : -1; if (files.length > 1) renderParts();
        const mine = !!(partsList[i] && partsList[i].mine), keep = keeps[i];
        readPart = { base: i / files.length, span: 1 / files.length, find: mine || keep ? 0 : FIND_SHARE };   // v3.30: one steady bar
        partTag = files.length > 1 ? ' · ' + t('parts.of', { i: i + 1, n: files.length }) : '';
        rdSet(mine || keep ? 'read' : 'find');                            // v3.30: finding the list: no box, a scan line
        loadPhoto(files[i], mine || !!keep, keep); ocrCut = cuts[i]; partIdx = i;   // v2.92: word boxes go back onto the whole photo
        if (mine) { Object.assign(crop, { x: 0, y: 0, w: 1, h: 1 }); cropTouched = true; }   // v2.93: the edges you set
        setPct(readPart.base);
        if (findTask) await findTask;
        if (readLeft(gen)) break;                     // v2.76: you left: stop reading the other photos
        await onOcrRead();
      }
    } finally { partsBusy = false; soloRead = false; autoMarks(false); bgStop(!readLeft(gen)); partTag = ''; readingIdx = -1; pc.hidden = true; pc.classList.remove('reading'); lp.classList.remove('reading'); readPart = { base: 0, span: 1, find: 0 }; if (!readLeft(gen)) rdPhase = 'idle'; showReadProgress(); }
    if (readLeft(gen)) { if (gen === labelGen) collect = null; return; }
    const got = collect; collect = null;
    rep = { frames: (base && rep ? rep.frames : []).concat(got.map(x => x.fr)), photos: (base && rep ? rep.photos : []).concat(wholes),
      boxes: (base && rep ? (rep.boxes || rep.photos.map(() => null)) : []).concat(wholes.map((_, i) => (got.find(x => x.idx === i) || {}).words || null)), strip };   // v2.92; v3.34 strip
    const J = await joinReads(got, base, files.length, wholes.length);
    let text = J.text; lastRead = J.lr;
    clearParts();
    setPhotoMode(true);
    $('labelText').value = text;
    updateKindGuess();
    renderFixes();
    const st1 = phone && got.length === 1 ? got[0].st : null;            // v3.30: a photo from the phone: its old rules (the reader very unsure = little text)
    if (text.replace(/[^\p{L}]/gu, '').length < 12 || (st1 && st1.bad)) { ocrStatus(t('ocr.little'), 'warn'); setPhotoMode(true, true); if (awayFromLabel()) readFinished({ code: null }); return; }
    ocrStatus(st1 ? st1.done : '');
    const later = got.length === 1 && got[0].later ? got[0].later : null;   // v3.20
    if (awayFromLabel()) { const d = onCheckLabel(true); readFinished(d); if (later && d && d.code) againBehind(later, d.code); return; }   // v2.85
    buzzNext = true;
    const code = onCheckLabel();
    if (later && code) againBehind(later, code);
  }
  // ---------- v3.20 (user 10 Dec, market test "make it work first and then check the optimization"; picked "A1 · note "Checking a 2nd
  // time…" · banner 4 s · tick off · flash on"): a poor 1st read of one photo shows its answer at once. The 2nd read (the cleaned-up copy,
  // v3.19) runs behind it with the note "Checking a 2nd time…". When it knows 1+ more names, the answer is checked again with it: the
  // numbers flash and a banner says what changed (red when there are more names to avoid). Not when you changed the product meanwhile,
  // or a new label read started (that stops the 2nd read at once). The user's 12 photos: 6 got a 2nd read, 1 kept it; muesli 25.3 -> 15.5 s.
  let behind = null;                                     // { code, gen, snap, busy } while the 2nd read runs
  async function againBehind(L, code) {
    const p0 = productBy(code);
    if (!p0 || readLeft(L.gen)) return;
    const me = behind = { code, gen: L.gen, snap: JSON.stringify(p0), busy: true };
    againNote();
    let r2 = null;
    try { r2 = await ocrRun(await cleanCopy(L.image), L.used, Object.assign({ quiet: true }, L.script ? { script: L.script } : {})); } catch (e) { r2 = null; }
    if (navigator.webdriver && typeof window.LC_AGAIN === 'function') r2 = await window.LC_AGAIN(r2);   // tests: the 2nd read
    me.busy = false;
    const same = () => behind === me && !readLeft(L.gen) && L.file === ocrFile && JSON.stringify(productBy(code) || null) === me.snap && !(fixOn && fixOn.code === code);
    const end = () => { if (behind === me) behind = null; againNote(); };
    if (!r2 || !same() || listKnown(r2).known < L.k1.known + 1) { end(); return; }
    const R = await readOut(r2, r_lang(r2, L.used), { switched: L.switched, cleaned: true });
    const words = boxWords(r2.tsv);
    const item = { text: R.text, conf: r2.conf, list: R.lr.list, single: R.single, fr: R.frame, words, idx: L.idx, blocks: R.blocks, cross: R.cross, edge: R.lr.edge };
    const J = L.direct ? { text: R.text, lr: R.lr } : await joinReads([item], null, 1, 1);   // one photo read alone, or from the camera (readParts)
    if (!same() || J.text.replace(/[^\p{L}]/gu, '').length < 12) { end(); return; }
    behind = null;
    const p1 = productBy(code), a1 = analyze(p1);
    if (rep && rep.frames && rep.frames.length) { rep.frames[rep.frames.length - 1] = R.frame; if (rep.boxes) rep.boxes[rep.boxes.length - 1] = words; }
    lastRead = J.lr;
    $('labelText').value = J.text;
    const p2 = onCheckLabel({ update: code }), a2 = analyze(p2);
    const h = state.history.find(x => x.code === code);
    if (h) { h.verdict = a2.verdict; store.set('history', state.history); renderHistory(); }   // the History row keeps its place
    if (readDone && readDone.code === code) { readDone.v = shownV(a2); renderReadRow(); }
    if (state.current && state.current.p.code === code && !$('result').hidden && !fixOn) { renderResult(p2); againBanner(p1, a1, p2, a2); }
    else againNote();
    if (navigator.webdriver) window.LC_AGAIN_DONE = { code, text: J.text };   // tests
  }
  function againStop() {                                 // a new label read: the 2nd read stops, the reader is free at once
    const b = behind;
    if (!b) return;
    behind = null;
    againNote();
    if (b.busy) stopPaddle();
  }
  function stopPaddle() {                                // the Paddle reader stops at once (its waiting reads end with 'stop')
    if (!paddleWorker) return;
    paddleWorker.terminate(); paddleWorker = null;
    Object.keys(ocrWait).forEach(id => { if (ocrWait[id].kind === 'paddle') { ocrWait[id].reject(new Error('stop')); delete ocrWait[id]; } });
  }
  function againNote() {                                 // "Checking a 2nd time…" under the product bar of this answer
    const r = $('result'), old = $('againNote');
    const on = !!(behind && r && !r.hidden && state.current && state.current.p.code === behind.code && !(fixOn && fixOn.code === behind.code));
    if (!on) { if (old) old.remove(); return; }
    const bar = r.querySelector(':scope > .g2bar');
    if (old || !bar) return;
    bar.after(el('div', { class: 'again2 againnote', id: 'againNote', role: 'status' },
      el('i', { class: 'sp', 'aria-hidden': 'true' }), el('span', { text: t('again.note') }), el('i', { class: 'pb', 'aria-hidden': 'true' })));
  }
  function ringNums(p, a) {                              // the numbers of the ring: names, names checked, names to avoid
    const items = readItems(p, a), fx = fixOf(p, items), seg = ringOf(items, fx);
    return { n: seg.length, ok: seg.length - fx.length, red: a.rows.filter(r => r.group === 'red').length };
  }
  function againBanner(p1, a1, p2, a2) {
    const r = $('result'), bar = r && r.querySelector(':scope > .g2bar');
    if (!bar) return;
    const x = ringNums(p1, a1), y = ringNums(p2, a2), bad = y.red > x.red;
    const txt = bad ? tn('again.avoid', y.red - x.red) : y.n > x.n ? tn('again.more', y.n - x.n) : tn('again.known', Math.max(1, y.ok - x.ok));
    const old = $('againBan'); if (old) old.remove();
    const ban = el('div', { class: 'again2 againban' + (bad ? ' bad' : ''), id: 'againBan', role: 'status' }, icon(bad ? ICON.warn : ICON.ok), el('span', { text: txt }));
    bar.after(ban);
    setTimeout(() => ban.remove(), 4000);
    const ans = $('answer');
    if (ans) { ans.classList.add('flash2'); setTimeout(() => ans.classList.remove('flash2'), 2200); }
    if (bad) buzz(a2.verdict);
  }
  // v3.20: the reads of one label -> one list and how it was read (readParts, and the 2nd read behind the answer)
  async function joinReads(got, base, nFiles, nw) {
    // frames that are too blurry (a sweep) add only junk: keep reads with confidence 50+ and some text
    const keep = got.filter(x => x.conf >= 50 && x.text.replace(/[^\p{L}]/gu, '').length >= 15);
    const use = oneListLang(keep.length ? keep : got);
    let text = base && base.text ? base.text : '', merged = null;
    for (const x of use) text = text ? joinParts(text, x.text) : x.text;
    if (use.length + (base && base.text ? 1 : 0) > 1) {
      text = dedupeNames(text);                                 // fallback
      // v3.03: the lists are lined up by order (alignMerge); consensusNames only when the photos share no names (other parts of a list)
      // v3.33: alignMerge keeps the best photo's names and adds the others' new names; consensusNames only when it gives < 3 names
      const ins = (base && base.text ? [{ text: base.text, ph: rep.photos.length - nw === 1 ? 0 : -1 }] : []).concat(use.map(x => ({ text: x.text, ph: rep.photos.length - nw + x.idx })));
      const am = alignMerge(ins.map(x => x.text));
      if (am && am.names.length >= Math.max(1, Math.min(3, Math.max(...ins.map(x => namesIn(x.text)))))) {   // v3.33: a short list (1-2 names) too
        text = am.text;
        merged = am.marks.length ? { ph: ins.map(x => x.ph), m: am.marks } : null;
        rep.merge = { used: use.length, of: got.length, names: am.names, joined: true, aligned: true };
      } else {
        const names = consensusNames(ins.map(x => x.text), { split: tx => LCDB.splitIngredients(tx), known: nameKnown, dice: bigramDice, ident: nameIdent, allergen: hasAllergen, trace: x => TRACE_LINE.test(x) });
        if (names.length >= 3) text = 'Ingredients: ' + names.join('; ');
        rep.merge = { used: use.length, of: got.length, names, joined: names.length >= 3 };
      }
    }
    const confs = use.map(x => x.conf).concat(base && typeof base.conf === 'number' ? [base.conf] : []);
    const lw = use.find(x => x.fr && x.fr.head) || use[0];
    // v2.94: the fixes from each photo, then all lists of all photos (also the photos of another language that oneListLang left out)
    // check the joined list once more
    const crossFix = use.flatMap(x => (x.cross ? x.cross.fixes : [])).filter(f => (f.drop ? !text.includes(f.from) : text.includes(f.to)));
    const crossLangs = new Set(use.flatMap(x => (x.cross ? x.cross.langs : [])));
    const hm = use.map(x => String(x.text).match(new RegExp(HEAD_RE.source, 'iu'))).find(Boolean), mainLang = hm ? headLang(hm[1]) : null;
    const cx = mainLang ? await crossRead(text, got.flatMap(x => x.blocks || []), mainLang) : null;
    if (cx) { if (cx.fixes.length) text = cx.text; crossFix.push(...cx.fixes); cx.langs.forEach(l => crossLangs.add(l)); }
    const lr = { photo: true, list: use.some(x => x.list) || !!(base && base.list), single: use.length === 1 && !(base && base.text) && !!use[0].single, conf: confs.length ? Math.round(Math.min(...confs)) : undefined, photos: nFiles + (base && base.text ? 1 : 0),
      lang: lw && lw.fr ? lw.fr.lang : undefined, head: lw && lw.fr && lw.fr.head ? lw.fr.head : undefined };   // v2.92: the language and the word that told it
    if (crossLangs.size) lr.cross = { langs: [...crossLangs], fixes: crossFix };
    if (merged) lr.marks = merged;                          // v3.03: which photo read each name
    if (use.length === 1 && nFiles === 1 && !(base && base.text) && use[0].edge) lr.edge = use[0].edge;   // v3.31: one photo
    return { text, lr };
  }
  // v2.51 (user's rule: the English list first, then the Cyrillic one, other languages left out): when the photos of one
  // label read lists in different languages (a sweep over a BG + EN label), only the photos of one list language are joined.
  // v2.98 (reader plan step 1, user 6 Dec: "best list wins"): the language whose best photo knows the most names; English >
  // Bulgarian > the app language > more photos only break a tie (bestList)
  const OCR_TWO = { eng: 'en', deu: 'de', bul: 'bg', hun: 'hu', ces: 'cs', slk: 'sk', slv: 'sl' };
  function oneListLang(reads) {
    const cyr = x => (x.text.match(/[\u0400-\u04FF]/g) || []).length > (x.text.match(/[a-z]/gi) || []).length;
    const langs = reads.map(x => headingLang(x.text) || (cyr(x) ? 'bul' : null));
    const has = new Set(langs.filter(Boolean));
    if (has.size < 2) return reads;
    const of = l => reads.filter((x, i) => langs[i] === l || (!langs[i] && cyr(x) === (l === 'bul')));
    const cands = [...has].map(l => Object.assign({ l, rank: langRank(OCR_TWO[l] || l), at: -langs.filter(x => x === l).length },
      of(l).map(x => knownNames(x.text)).reduce((m, k) => (k.known > m.known ? k : m), { known: -1, share: 0 })));
    const pick = (bestList(cands) || cands[0]).l;
    const out = of(pick);
    return out.length ? out : reads;
  }
  function loadPhoto(file, noFind, keep) {
    const same = !!keep && file === ocrFile && !!$('cropImg').getAttribute('src');   // v3.30: your box on the photo on the screen
    ocrFile = file; ocrCut = null; partIdx = -1;   // v2.92
    lastRead = null;
    if (collect) { /* several photos: readParts joins them */ } else if (joinNext && prevPart && prevPart.text) joinNext = false; else { joinNext = false; prevPart = null; }
    setPhotoMode(true);
    if (claudeNext) { claudeNext = false; shareToClaude(file); }
    const img = $('cropImg');
    if (!same) {
      if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
      img.dataset.url = URL.createObjectURL(file);
      img.src = img.dataset.url;
    }
    Object.assign(crop, keep || { x: 0.06, y: 0.3, w: 0.88, h: 0.4 });
    // v3.05 (user 7 Dec: "it makes me think it narrowed it more than it did ... can we remove it?"): a photo cut to your edges is read
    // whole, so no box on it (the box of the photo before was drawn on the cut photo)
    const box = $('cropBox');
    box.hidden = !!noFind && !keep;
    if (box.hidden) box.dataset.cut = '1'; else delete box.dataset.cut;
    cropTouched = !!keep;
    if (!same) nameHint = '';
    drawCrop();
    renderOcrLang();
    ocrStatus('');
    $('ocrArea').hidden = false;
    if (!collect) $('ocrArea').scrollIntoView({ behavior: 'smooth', block: 'start' });   // v2.19: not while several photos are read (the screen must not move)
    findTask = noFind ? null : findList(file).catch(() => null);   // v2.93: edges you set yourself: no finder
  }

  // ---------- v2.93 (user 5 Dec: "before you start working give the user time and prompt him to adjust the edges … or add an
  // option AUTO"; picked mockup "edges A"): "Check" on the camera photos first shows each photo with the box the app found
  // (Auto: the camera box, then the list finder). Drag the edges, or tap Auto, then Next. "Auto for all · read now" skips it.
  // Your edges are read exactly (no finder); Auto photos are read as before.
  let edgeStep = null;                                   // { i, base, join, auto } while you set the edges
  function edgeUi(on) {
    $('edgeTop').hidden = !on; $('edgeBtns').hidden = !on;
    if (on) { $('checkBar').hidden = true; $('oneNote').hidden = true; }
    rdRender();
  }
  function edgeStart() {
    if (!partsList.length) return;
    rdPhase = '';                                                // v3.30: the edges screen is not the reading screen
    edgeStep = { i: 0, base: prevPart, join: joinNext };
    camOpen = false; stopPhotoCam(); setCamUi(false, false);
    edgeShow();
  }
  function edgeShow() {
    const st = edgeStep, part = partsList[st.i], n = partsList.length;
    loadPhoto(part.file);
    prevPart = st.base; joinNext = st.join;                      // a list read before stays (it is joined after)
    if (part.cut) Object.assign(crop, { x: part.cut.x0, y: part.cut.y0, w: part.cut.x1 - part.cut.x0, h: part.cut.y1 - part.cut.y0 });
    cropTouched = false; drawCrop();
    st.auto = Object.assign({}, crop);
    const f = part.file;
    if (findTask) findTask.then(() => { if (edgeStep === st && ocrFile === f && !cropTouched) st.auto = Object.assign({}, crop); });
    $('edgeTitle').textContent = n > 1 ? t('edge.title', { i: st.i + 1, n }) : t('edge.title1');
    $('edgeNext').textContent = st.i === n - 1 ? tn('edge.check', n) : t('edge.next');
    const all = $('edgeAll'); all.dataset.t = n > 1 ? 'edge.all' : 'edge.cancel'; all.textContent = t(all.dataset.t);   // v3.23
    edgeUi(true);
    $('edgeAuto').hidden = false;
    $('ocrArea').scrollIntoView({ behavior: 'auto', block: 'start' });
  }
  function edgeKeep() {                                          // the box of this photo: yours, or Auto
    const part = partsList[edgeStep.i];
    part.edge = cropTouched ? { x0: crop.x, y0: crop.y, x1: crop.x + crop.w, y1: crop.y + crop.h } : null;
  }
  async function cutTo(file, r) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), W = bmp.width, H = bmp.height;
    const x0 = Math.round(r.x0 * W), y0 = Math.round(r.y0 * H), w = Math.max(1, Math.round((r.x1 - r.x0) * W)), h = Math.max(1, Math.round((r.y1 - r.y0) * H));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(bmp, x0, y0, w, h, 0, 0, w, h);
    if (bmp.close) bmp.close();
    return new Promise(res => cv.toBlob(b => res(b || file), 'image/jpeg', 0.92));
  }
  async function edgeFinish(allAuto) {
    const st = edgeStep;
    if (!st) return;
    if (allAuto) partsList.forEach(p => { p.edge = null; }); else edgeKeep();
    edgeStep = null; edgeUi(false); dragHint();
    for (const p of partsList) if (p.edge) { try { p.read = await cutTo(p.file, p.edge); p.cut = p.edge; p.mine = true; } catch (e) { p.edge = null; } }
    prevPart = st.base; joinNext = st.join; ocrFile = null; findTask = null;
    readParts();
  }
  function edgeStop() { if (edgeStep) { edgeStep = null; edgeUi(false); dragHint(); } }
  // v3.15 (user 9 Dec, scan flow "edges if weak"): "Check" reads the camera photos at once with the edges the app finds (as "Auto for
  // all · read now"); a weak read offers "Set the edges and read again" on the result (the same photos, the edges screen, a new read)
  function readAuto() {
    if (!partsList.length) return;
    camOpen = false; stopPhotoCam(); setCamUi(false, false);
    partsList.forEach(x => { x.edge = null; });
    ocrFile = null; findTask = null;
    readParts();
  }
  // the photos of this read: the whole photos while they are in memory, else the saved copies (1400 px JPEGs as data URLs)
  const urlFile = (u, i) => { const m = /^data:([^;,]+);base64,(.*)$/.exec(String(u)); if (!m) return null; const bin = atob(m[2]), a = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) a[k] = bin.charCodeAt(k); return new File([a], 'part' + (i + 1) + '.jpg', { type: m[1] }); };
  async function readPhotosOf(p) {
    if (rep && rep.code === p.code && rep.photos && rep.photos.length) return rep.photos.slice(0, MAX_PARTS);
    return (await getPhotos(p.code)).slice(0, MAX_PARTS).map((u, i) => (u instanceof Blob ? new File([u], 'part' + (i + 1) + '.jpg', { type: u.type || 'image/jpeg' }) : urlFile(u, i))).filter(Boolean);
  }
  async function edgeAgain(p) {
    if (ocrBusy || partsBusy) return;
    const files = await readPhotosOf(p);
    if (!files.length) return;
    openLabel(p);
    files.forEach(f => addPart(f, null, null, null, true));
    if (files.length > 1) edgeStart(); else readParts();         // v3.30: one photo: the reading screen (drag the box: it reads again)
  }

  // ---------- v2.10: find the ingredient list (and the product name) on the photo ----------
  // A fast read of the whole photo (1200 px wide) gives the text blocks with their positions. The block with the
  // heading word ("Ingredients", "Zutaten", "INGREDIENTS/SASTOJCI/СЪСТАВКИ" …) gets the box. You can still move it.
  const LIST_HEAD = /^(ingredients?|ingr[eé]dients?|zutaten|inhaltsstoffe|bestandteile|sastojci|съставки|състав|inci|skład|składniki|összetevők|osszetevok|složení|slozeni|zloženie|zlozenie|sestavine|ingrediente|ingredienti|ingredientes|ingrediënten|sastav)$/i;
  const isListHead = w => String(w || '').split(/[\/:|,.;]+/).some(p => LIST_HEAD.test(p.trim()));
  const NOT_NAME = /zutaten|ingredient|inhaltsstoff|nährwert|nahrwert|nutrition|energie|energy|brennwert|хранителна|съставки|mindestens|haltbar|verpackung|recycl|hergestellt|made in|www\.|@|фолио|пластмас|хартия|стъкло|изхвърля|нетно|опаковано|партида|произведено|folie|kunststoff|papier|glas\b|plastic|paper|glass|net\s*(?:wt|weight|quantity)|(?:^|[^\p{L}\p{N}])\d+[.,]?\d*\s?(?:g|kg|ml|l|cl|г|кг|мл|л)\s?℮?(?:e|е)?(?![\p{L}\p{N}])/iu;   // v2.47: recycling signs and the net weight are never the name ("Фолио 200ge")
  let cropTouched = false, nameHint = '', findTask = null, lastFind = null, foundScript = null, findBox = null;   // v3.31: findBox = { file, b } the list box (0..1)   // v2.27: the alphabet the find step saw (the crop read does not ask again)

  // TSV from the reader -> pieces (paragraphs) with their lines, words and box (pixels of the image that was read).
  function tsvPieces(tsv) {
    const pieces = new Map();
    for (const row of String(tsv || '').split('\n')) {
      const c = row.split('\t');
      if (c[0] !== '5' || !c[11] || !c[11].trim()) continue;
      const key = c[2] + '.' + c[3], line = c[4];
      const w = { x: +c[6], y: +c[7], w: +c[8], h: +c[9], conf: +c[10], t: c[11] };
      if (!pieces.has(key)) pieces.set(key, { lines: new Map(), words: [] });
      const p = pieces.get(key);
      p.words.push(w);
      if (!p.lines.has(line)) p.lines.set(line, []);
      p.lines.get(line).push(w);
    }
    return [...pieces.values()].map(p => ({
      words: p.words,
      lines: [...p.lines.values()],
      text: [...p.lines.values()].map(ws => ws.map(w => w.t).join(' ')).join('\n'),
      // v2.16: the word counts as a heading only at the start of a line, with a colon, or in capitals – not inside a
      // sentence ("No active ingredients Chlorhexidine …")
      head: [...p.lines.values()].some(ws => ws.some((w, i) => isListHead(w.t) &&
        (i <= 1 || /[:：]/.test(w.t) || (ws[i + 1] && /^[:：]/.test(ws[i + 1].t)) || (w.t === w.t.toUpperCase() && /\p{L}{4}/u.test(w.t))))),
      box: [Math.min(...p.words.map(w => w.x)), Math.min(...p.words.map(w => w.y)), Math.max(...p.words.map(w => w.x + w.w)), Math.max(...p.words.map(w => w.y + w.h))]
    }));
  }

  // v2.92: the reader's words as [text, x, y, w, h], 0..1 of the WHOLE photo (the read image is the crop box of the read file, and
  // the read file may be the camera box of the whole photo)
  const r4 = v => Math.round(v * 10000) / 10000;
  function boxWords(tsv) {
    if (!ocrDims || !tsv) return null;
    const { W, H, crop: c } = ocrDims, k = ocrCut || { x0: 0, y0: 0, x1: 1, y1: 1 }, kw = k.x1 - k.x0, kh = k.y1 - k.y0;
    const ws = tsvPieces(tsv).flatMap(p => p.words).filter(w => w.t && w.t.trim() && w.w > 0 && w.h > 0).slice(0, 700);
    return ws.length ? ws.map(w => [w.t, r4(k.x0 + (c.x + (w.x / W) * c.w) * kw), r4(k.y0 + (c.y + (w.y / H) * c.h) * kh), r4((w.w / W) * c.w * kw), r4((w.h / H) * c.h * kh)]) : null;
  }

  // From the piece with the heading to the first piece that ends with a full stop. A "may contain" piece right after
  // stays (traces). Pieces before the heading and other languages after the list are left out.
  // v2.24: with several languages on the pack, take the English list first, then the Cyrillic one, then the first one found.
  // A list with fewer than 3 names (or cut off) does not win: the next one is tried.
  // v2.98: the list with the most known names wins (bestList); this order only breaks a tie
  const headRank = p => {
    const w = p.words.find(x => isListHead(x.t));
    const part = w ? String(w.t).split(/[\/:|,.;]+/).map(s => s.trim()).find(s => LIST_HEAD.test(s)) : '';
    const l = part ? headLang(part.toLowerCase()) : '';
    return l ? langRank(l) : 3;
  };
  // v3.39 (user 16 Dec, Neutrogena hand cream: the photo read 10 names, the barcode 13; "ok fix that"): a list can end with a code in
  // brackets after the dot ("… Tocopherol, Parfum. [PR-0003657]"). The end dot was not seen, so the list went on into the address
  // below ("Fragen? … Val de Reuil, France 12M"): "Parfum" was lost and "France 12M" came in. A code at the very end (with a digit) does
  // not hide the end dot any more; a list piece that ends with a bracket and no dot before it ("CI 77891 [nano]") goes on as before.
  const LIST_CODE_END = /\s*\[(?=[^\]]*\d)[\p{L}\p{N}][\p{L}\p{N}\/.‐-]{2,24}\]\s*$/u;
  function listFrom(pieces, start) {
    const out = [], lang = pieceLang(pieces[start]);
    for (let i = start, done = false; i < pieces.length; i++) {
      const tx = pieces[i].text.trim();
      if (!/\p{L}{3}/u.test(tx)) continue;                 // lines, icons, noise
      // v3.25 (user photo 09, pretzels: BIH + BG lists): a later piece with its own heading in another language is the next list, not
      // more of this one (the BIH list took in the Bulgarian list and won "most known names" with the Bulgarian names)
      if (i > start && pieces[i].head) { const l = pieceLang(pieces[i]); if (lang && l && l !== lang) break; }
      if (done) { if (LCDB.labelSegments(tx).traceFrom === 1) out.push(pieces[i]); break; }
      out.push(pieces[i]);
      if (/[.!]["'”)]*\s*$/.test(tx.replace(LIST_CODE_END, '')) && tx.replace(/[^\p{L}]/gu, '').length > 25) done = true;   // v2.16: a heading alone ("Bestandteile.") does not end the list; v3.39: a code after the dot
    }
    return out;
  }
  function listPieces(pieces) {
    const heads = pieces.map((p, i) => (p.head ? i : -1)).filter(i => i >= 0);
    if (!heads.length) return null;
    if (heads.length === 1) return listFrom(pieces, heads[0]);
    const cands = heads.map(s => { const out = listFrom(pieces, s), tx = out.map(p => p.text.trim()).join('\n'); return { out, tx, at: s, rank: headRank(pieces[s]) }; })
      .filter(c => LCDB.labelSegments(c.tx).segs.length >= 3);
    cands.forEach(c => Object.assign(c, knownNames(c.tx)));
    const pick = bestList(cands);
    return pick ? pick.out : listFrom(pieces, heads[0]);
  }
  function listFromPieces(pieces) {
    const ps = listPieces(pieces);
    return ps ? ps.map(p => p.text.trim()).join('\n') : null;
  }

  // The biggest clear text outside the list is usually the product name ("CRUNCHY WAFERS", "Balea med Ultra Sensitive").
  function nameFromPieces(pieces, listPs) {
    // only text clearly bigger than the normal text on the photo (captions and small print are never the name)
    const hs = pieces.flatMap(p => p.words).filter(w => w.conf >= 50).map(w => w.h).sort((a, b) => a - b);
    const minH = hs.length ? Math.max(hs[Math.floor(hs.length / 2)] * 1.35, hs[Math.floor(hs.length * 0.9)] * 1.25) : 0;
    let best = null;
    for (const p of pieces) {
      if (listPs.includes(p)) continue;
      for (const ws of p.lines) {
        const good = ws.filter(w => w.conf >= 70 && /\p{L}{2}/u.test(w.t));
        if (good.length < ws.length * 0.6) continue;       // too many unsure words: skip the line
        const text = good.map(w => w.t).join(' ').split(/[,.;:!]/)[0].replace(/[^\p{L}\p{N}&'’ -]/gu, '').replace(/\s+/g, ' ').trim();
        const h = Math.max(...good.map(w => w.h));
        const ys = good.map(w => w.y + w.h);                // word bottoms: one line of text has one baseline
        if (Math.max(...ys) - Math.min(...ys) > h * 0.45) continue;
        if (h < minH || text.replace(/[^\p{L}]/gu, '').length < 3 || text.length > 40 || NOT_NAME.test(text) || isListHead(text)) continue;
        if (!best || h > best.h) best = { text, h };
      }
    }
    if (!best) return '';
    const t2 = best.text;
    return t2 === t2.toUpperCase() ? t2.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : t2;
  }

  // v2.63 (user 29 Nov: "it didn't catch the name"; chose "the product photo should read it"): the name from the FRONT of
  // the pack. The biggest clear short line is the name ("LINDOR"); lines almost as big join it ("VITAMIN / WELL / RELOAD");
  // a one-word name takes the nearest smaller line too ("LINDOR" + "LATTE"). Long lines are claims or small print.
  // Tested on 3 real fronts: Lindor Latte, Vitamin Well Reload, ESN Made For Athletes (nameFromPieces: '', 'Vitamin', the same);
  // a Coke Zero back label gives no name.
  function nameFromFront(pieces) {
    const lines = [];
    for (const p of pieces) for (const ws of p.lines) {
      const good = ws.filter(w => w.conf >= 70 && /\p{L}{2}/u.test(w.t));
      if (!good.length || good.length < ws.length * 0.6 || ws.length > 5) continue;   // a long line is a sentence, not a name
      const text = good.map(w => w.t).join(' ').split(/[,.;:!]/)[0].replace(/[^\p{L}\p{N}&'’ -]/gu, '').replace(/\s+/g, ' ').trim();
      if (text.replace(/[^\p{L}]/gu, '').length < 3 || text.length > 40 || text.split(' ').length > 4 || NOT_NAME.test(text) || isListHead(text)) continue;
      const h = Math.max(...good.map(w => w.h)), y = Math.min(...good.map(w => w.y));
      lines.push({ text, h, y, mid: y + h / 2 });
    }
    if (!lines.length) return '';
    const best = lines.reduce((a, b) => (b.h > a.h ? b : a));
    // the name must stand out: a back label (all text the same size) has no name line ("Enthält eine Phenylalaninquelle …")
    const all = pieces.flatMap(p => p.lines.map(ws => Math.max(...ws.map(w => w.h)))).sort((a, b) => a - b);
    if (all.length >= 3 && best.h < all[Math.floor(all.length / 2)] * 1.3) return '';
    let pick = lines.filter(l => l.h >= best.h * 0.75 && Math.abs(l.mid - best.mid) <= best.h * 4);
    if (pick.length === 1 && !best.text.includes(' ')) {
      const near = lines.filter(l => l !== best && l.h >= best.h * 0.4 && Math.abs(l.mid - best.mid) <= best.h * 3)
        .sort((a, b) => Math.abs(a.mid - best.mid) - Math.abs(b.mid - best.mid))[0];
      if (near) pick.push(near);
    }
    pick.sort((a, b) => a.y - b.y);
    const words = pick.map(l => l.text).join(' ').split(' ').slice(0, 6);
    // capitals read badly ("LINDOR LATTE"): Lindor Latte; a short first word stays (ESN, BIO: often the brand)
    return words.map((w, i) => (w === w.toUpperCase() && (w.length > 3 || i) ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(' ').slice(0, 60).trim();
  }
  async function frontName(code, file) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const { png } = await photoPng(bmp, 1600, false);
      if (bmp.close) bmp.close();
      const r = await ocrRun(png, store.get('ocrLastLatin', LANG === 'en' ? 'eng' : 'deu'), { maxside: 1600, quiet: true });
      const nm = nameFromFront(tsvPieces(r.tsv)), p = state.products[code];
      if (!nm || !p || (p.name && p.nameFrom !== 'photo')) return;   // nothing read, or you typed a name meanwhile
      p.name = nm; p.nameFrom = 'photo'; saveProduct(p); afterFront(p);
      toast(t('front.name', { name: nm }));
    } catch (e) { /* no reader yet (first use offline) or too little memory: the name stays empty */ }
  }

  // The whole photo as PNG, at most `width` px wide; gray = grey with stretched contrast (small or light-on-dark print).
  async function photoPng(bmp, width, gray) {
    const k = Math.min(1, width / bmp.width), W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: !!gray });
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(bmp, 0, 0, W, H);
    if (gray) {
      const im = cx.getImageData(0, 0, W, H), d = im.data, n = W * H, g = new Uint8ClampedArray(n), hist = new Uint32Array(256);
      for (let i = 0, j = 0; i < n; i++, j += 4) { g[i] = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000; hist[g[i]]++; }
      let lo = 0, hi = 255, acc = 0;
      const cut = n * 0.01;
      while (lo < 255 && (acc += hist[lo]) <= cut) lo++;
      acc = 0;
      while (hi > 0 && (acc += hist[hi]) <= cut) hi--;
      const span = Math.max(1, hi - lo);
      for (let i = 0, j = 0; i < n; i++, j += 4) d[j] = d[j + 1] = d[j + 2] = Math.min(255, Math.max(0, ((g[i] - lo) * 255) / span));
      cx.putImageData(im, 0, 0);
    }
    const png = new Uint8Array(await (await new Promise(res => cv.toBlob(res, 'image/png'))).arrayBuffer());
    return { png, W, H };
  }

  // v3.20 (user 10 Dec: "why does AUTO select the whole page, isnt it better/faster if we just read a section"): the box holds only
  // the list. listFrom takes every piece after the heading when the list does not end with a dot (the muesli: the English list, the
  // nutrition table, "best before" and the maker = 36 % of the photo; the German list alone 8 %). The box stops at a list in
  // another language, a nutrition table, "best before" or an address (a piece that has the end of the list first keeps those lines);
  // lines and numbers between are left out. The other lists still
  // check this one (findAll). The user's 12 photos: 12.6 -> 10.5 s on average, the same lists.
  const NOT_LIST = /(n[äa]hrwert|nutrition|nutritionnelle|nutrizional|hranjiv|hranilna|výživov|tápérték|odżywcz|nutriționale|хранителн|\benerg(ie|y|ia|ía)\b|енергийн|\bkcal\b|\bkj\b|mindestens haltbar|best before|à consommer|consumarsi|upotrijebiti|spotřebujte|megőrzi|spożyć|a se consuma|годен до|най-добър|hergestellt|made by|produced by|produziert|произведен|výrobce|gyártó|producent|proizvođač|www\.|@)/iu;
  function pieceLang(p) {
    for (const ws of p.lines) for (const w of ws) { if (!isListHead(w.t)) continue; const l = headLang(String(w.t).split(/[\/:：]/)[0]); if (l) return l; }
    return null;
  }
  function listOnly(list) {
    if (!list || list.length < 2) return list || [];
    const out = [list[0]], lang = pieceLang(list[0]);
    for (const p of list.slice(1)) {
      if ((p.text.match(/\p{L}/gu) || []).length < 12) continue;           // a line, a number, a small mark
      if (NOT_LIST.test(p.text)) {                                         // the lines before it stay (the list can end on that line: "Anis. Nährwerte …")
        const keep = [];
        for (const ws of p.lines) {
          const tx = ws.map(w => w.t).join(' '), at = tx.search(NOT_LIST);
          if (at < 0) { keep.push(ws); continue; }
          if ((tx.slice(0, at).match(/\p{L}/gu) || []).length >= 3) keep.push(ws);
          break;
        }
        const wd = keep.flat();
        if (wd.length && wd.every(w => isFinite(w.x))) out.push({ text: keep.map(ws => ws.map(w => w.t).join(' ')).join('\n'), lines: keep, words: wd, head: p.head,
          box: [Math.min(...wd.map(w => w.x)), Math.min(...wd.map(w => w.y)), Math.max(...wd.map(w => w.x + w.w)), Math.max(...wd.map(w => w.y + w.h))] });
        break;
      }
      if (p.head) { const l = pieceLang(p); if (!lang || !l || l !== lang) break; }   // a list in another language (the same language goes on)
      out.push(p);
    }
    return out;
  }
  // v3.25 (user 11 Dec, "2 labels v3.24 made worse": the Vitaminwell bottle): the list's first piece can start far above its heading (the
  // brand, the nutrition table: "Zutaten" in the middle of a block). The AUTO box then starts at the heading line, but only when that makes
  // the box clearly smaller (30 % or more): one line less changes nothing but how the reader sees the photo (28 photos: same names right,
  // the main read 8 % faster, the bottle's list in the right order).
  const boxArea = ps => { if (!ps.length) return 0; const b = [Math.min(...ps.map(p => p.box[0])), Math.min(...ps.map(p => p.box[1])), Math.max(...ps.map(p => p.box[2])), Math.max(...ps.map(p => p.box[3]))]; return (b[2] - b[0]) * (b[3] - b[1]); };
  function headBox(list) {
    const box = listOnly(list), p = list && list[0];
    if (!p || !p.lines) return box;
    const re = new RegExp(HEAD_RE.source, 'iu');
    const headLine = ws => re.test(ws.map(w => w.t).join(' ')) || ws.some((w, i) => isListHead(w.t) && (i <= 1 || /[:：]/.test(w.t) || (ws[i + 1] && /^[:：]/.test(ws[i + 1].t)) || (w.t === w.t.toUpperCase() && /\p{L}{4}/u.test(w.t))));
    const k = p.lines.findIndex(headLine);
    if (k <= 0) return box;
    const keep = p.lines.slice(k), wd = keep.flat();
    if (!wd.length || !wd.every(w => isFinite(w.x))) return box;
    const first = Object.assign({}, p, { lines: keep, words: wd, text: keep.map(ws => ws.map(w => w.t).join(' ')).join('\n'),
      box: [Math.min(...wd.map(w => w.x)), Math.min(...wd.map(w => w.y)), Math.max(...wd.map(w => w.x + w.w)), Math.max(...wd.map(w => w.y + w.h))] });
    const cut = listOnly([first].concat(list.slice(1)));
    return boxArea(cut) <= 0.7 * boxArea(box) ? cut : box;
  }
  async function findList(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let { png, W, H } = await photoPng(bmp, 1200, false);
    if (file !== ocrFile) { if (bmp.close) bmp.close(); return null; }
    ocrStatus(t('ocr.finding'), 'busy');
    // Auto: a Latin reader first (most labels; it also reads the end of a Latin list right), the Bulgarian reader only
    // when no heading was found. A language you picked in the menu is used alone.
    const latin = store.get('ocrLastLatin', LANG === 'en' ? 'eng' : 'deu');
    const langs = ocrChoice() === 'auto' ? [OCR_ALL.includes(latin) && latin !== 'bul' ? latin : 'deu', 'bul'] : [ocrChoice()];
    let pieces = [], list = null;
    if (findBox && findBox.file === file) findBox = null;
    // v3.30: the finder's share of the bar: the 1st read 0-80 %, the bigger 2nd read (small print) 80-100 %
    const findProg = (a, b) => (s, m) => a + (b - a) * (s === 'boxes' && m.total ? 0.4 + 0.6 * m.done / m.total : s === 'sample' ? 0.3 : s === 'read' ? 0.15 : 0.03);
    const nl = paddleOK() ? 1 : langs.length;                    // Paddle reads once (it chooses the alphabet itself)
    for (const [k, lang] of langs.entries()) {
      let rr = null;
      try { rr = await ocrRun(png.slice(), lang, { layout: true, prog: findProg(0.8 * Math.min(k, nl - 1) / nl, 0.8 * Math.min(k + 1, nl) / nl) }); pieces = tsvPieces(rr.tsv); if (rr.script) foundScript = { file, script: rr.script }; } catch (e) { pieces = []; }
      if (file !== ocrFile) return null;
      list = listPieces(pieces);
      if (list || (rr && rr.engine === 'paddle')) break;          // Paddle already chose the alphabet itself
    }
    // v2.16: no heading at 1200 px (small print): read the photo once more, bigger. v3.22: with the alphabet of the 1st read (the
    // reader does not check it again: 0.2-1.5 s; the same alphabet on the 6 test photos read twice)
    if (!list) {
      try {
        const big = await photoPng(bmp, 2000, false);
        if (file !== ocrFile) { if (bmp.close) bmp.close(); return null; }
        const kn = foundScript && foundScript.file === file ? { script: foundScript.script } : {};
        const p2 = tsvPieces((await ocrRun(big.png.slice(), langs[0], Object.assign({ layout: true, maxside: 2000, prog: findProg(0.8, 1) }, kn))).tsv), l2 = listPieces(p2);
        if (l2) { pieces = p2; list = l2; W = big.W; H = big.H; }
      } catch (e) { /* keep: not found */ }
      if (file !== ocrFile) { if (bmp.close) bmp.close(); return null; }
    }
    if (bmp.close) bmp.close();
    findAll = { file, text: pieces.map(p => p.text).join('\n') };   // v2.94: all text of the photo (the lists in the other languages too)
    nameHint = nameFromPieces(pieces, list || []);
    lastFind = { W, H, list: (list || []).map(p => ({ box: p.box, text: p.text.slice(0, 60) + ' … ' + p.text.slice(-25) })), box: list ? listOnly(list).length : 0 };   // for tests
    if (!list) {
      // v3.31: no list found: the words cut off at the edges of all the text, counted on this read of the whole photo (the box read
      // then is not around the text)
      const ws = pieces.flatMap(p => p.words);
      if (ws.length) findBox = { file, all: edgeCuts(pieces.flatMap(p => p.lines), [Math.min(...ws.map(w => w.x)), Math.min(...ws.map(w => w.y)), Math.max(...ws.map(w => w.x + w.w)), Math.max(...ws.map(w => w.y + w.h))]) };
      ocrStatus(t('ocr.notFound'), ''); return null;
    }
    { const hb = headBox(list);                                 // v3.31: the list box itself (no edge), for the words cut off at its edges
      findBox = { file, b: [Math.min(...hb.map(p => p.box[0])) / W, Math.min(...hb.map(p => p.box[1])) / H, Math.max(...hb.map(p => p.box[2])) / W, Math.max(...hb.map(p => p.box[3])) / H] }; }
    if (!cropTouched) {
      // all pieces of the list (a short line can end a piece early): one box around them (v3.20: only the list itself, listOnly)
      const box = headBox(list);
      const pad = 0.025, x0 = Math.min(...box.map(p => p.box[0])), y0 = Math.min(...box.map(p => p.box[1])),
        x1 = Math.max(...box.map(p => p.box[2])), y1 = Math.max(...box.map(p => p.box[3]));
      const x = Math.max(0, x0 / W - pad), y = Math.max(0, y0 / H - pad);
      Object.assign(crop, { x, y, w: Math.min(1, x1 / W + pad) - x, h: Math.min(1, y1 / H + pad) - y });
      drawCrop();
    }
    ocrStatus(t('ocr.found'), '');
    return list;
  }

  // Drag the box (move) or its corners (resize). Works with finger and mouse.
  function initCrop() {
    const box = $('cropBox'), wrap = $('cropInner');
    let drag = null;
    box.addEventListener('pointerdown', e => {
      const rd = !!rdPhase && !edgeStep;                   // v3.30: the reading screen
      if (rd ? !rdMovable() : autoRead === 'auto' && !box.classList.contains('drag')) return;   // finding / several photos (v3.18): fixed
      cropTouched = true;                                  // the app does not move the box after you moved it
      if (rd) rdGrab();                                    // v3.30: the read stops at once: "Let go to read this box"
      dragHint();
      const r = wrap.getBoundingClientRect();
      drag = { h: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, w: r.width, hh: r.height, c: Object.assign({}, crop), rd };
      box.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    box.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = (e.clientX - drag.x) / drag.w, dy = (e.clientY - drag.y) / drag.hh, c = drag.c, MIN = 0.08;
      let { x, y, w, h } = c;
      if (drag.h === 'move') {
        x = Math.min(Math.max(0, c.x + dx), 1 - c.w); y = Math.min(Math.max(0, c.y + dy), 1 - c.h);
      } else {
        if (drag.h.includes('w')) { x = Math.min(Math.max(0, c.x + dx), c.x + c.w - MIN); w = c.x + c.w - x; }
        if (drag.h.includes('e')) { w = Math.min(Math.max(MIN, c.w + dx), 1 - c.x); }
        if (drag.h.includes('n')) { y = Math.min(Math.max(0, c.y + dy), c.y + c.h - MIN); h = c.y + c.h - y; }
        if (drag.h.includes('s')) { h = Math.min(Math.max(MIN, c.h + dy), 1 - c.y); }
      }
      Object.assign(crop, { x, y, w, h });
      drawCrop();
    });
    const end = () => { const d = drag; drag = null; if (d && d.rd) rdRelease(); };   // v3.30: you let go: your box is read from 0 %
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
  }

  // Cut out the box, make the text clear (grey + contrast) and send it as PNG.
  // v3.19 (gold 1000 study, user 10 Dec "Both"): the reader gets the box of the PLAIN photo at its own size: no grey, no stretch, no
  // resize (only a photo over 4096 px is made smaller, for memory), as a JPEG 0.95 (a 12 MP PNG is slow on the phone). Gold 1000: the
  // old grey + stretch + resize to 2400 / up to 2x read 74.2 %, the plain photo 75.5 %. The old clean-up is now cleanCopy(), the 2nd try.
  async function ocrImage() {
    const bmp = await createImageBitmap(ocrFile, { imageOrientation: 'from-image' });
    const sx = Math.round(crop.x * bmp.width), sy = Math.round(crop.y * bmp.height);
    const sw = Math.max(1, Math.round(crop.w * bmp.width)), sh = Math.max(1, Math.round(crop.h * bmp.height));
    const k = Math.min(1, OCR_MAX_SIDE / Math.max(sw, sh));
    const W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k));
    ocrDims = { W, H, crop: { x: sx / bmp.width, y: sy / bmp.height, w: sw / bmp.width, h: sh / bmp.height } };   // v2.92: to put the word boxes back on the photo
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d');
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, W, H);
    if (bmp.close) bmp.close();
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', OCR_JPEG_Q));
    return new Uint8Array(await blob.arrayBuffer());
  }
  const OCR_MAX_SIDE = 4096, OCR_JPEG_Q = 0.95;
  // v3.19: the cleaned-up copy for a poor first read: the same image in grey with a 1 % contrast stretch (the old ocrImage clean-up), same size
  async function cleanCopy(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const W = bmp.width, H = bmp.height;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    const im = cx.getImageData(0, 0, W, H), d = im.data, n = W * H;
    const g = new Uint8ClampedArray(n), hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const v = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000;
      g[i] = v; hist[g[i]]++; sum += v;
    }
    // Grey + stretched contrast for every label. (v2.13: dark labels were kept in colour before; on a real photo of
    // white text on red the reader then found 0 words, in grey it reads the list.)
    {
      let lo = 0, hi = 255, acc = 0;
      const cut = n * 0.01;
      while (lo < 255 && (acc += hist[lo]) <= cut) lo++;
      acc = 0;
      while (hi > 0 && (acc += hist[hi]) <= cut) hi--;
      const span = Math.max(1, hi - lo);
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const v = Math.min(255, Math.max(0, ((g[i] - lo) * 255) / span));
        d[j] = d[j + 1] = d[j + 2] = v;
      }
      cx.putImageData(im, 0, 0);
    }
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', OCR_JPEG_Q));
    return new Uint8Array(await blob.arrayBuffer());
  }

  const r_lang = (r, lang) => (r && r.lang) || lang;
  // v2.23: the main reader is PaddleOCR (ocr-paddle/); the Tesseract reader (ocr/) is the fallback and a Settings choice.
  let paddleWorker = null, paddleDead = false;
  const paddleOK = () => store.get('ocrEngine', 'paddle') !== 'tess' && !paddleDead && typeof OffscreenCanvas !== 'undefined' && typeof WebAssembly === 'object';
  function workerRun(kind, image, lang, opts) {
    const url = kind === 'paddle' ? 'ocr-paddle/paddle-worker-14.js' : 'ocr/ocr-worker-2.js';   // v3.30: 14 = the finder sends its progress too; v3.25: 13 = a Cyrillic list on a Latin label is read with the Cyrillic reader; v3.24: 12 = blocks kept to one column / section; v3.22: 11 = a short alphabet check; v3.21: 10 = columns side by side kept apart; v2.95: 7 = reads misread words against the known words; v2.97: 8 = one alphabet per word; v3.05: 9 = word beam search
    let w = kind === 'paddle' ? paddleWorker : ocrWorker;
    if (!w) {
      w = new Worker(url);
      w.onmessage = e => {
        const m = e.data, q = ocrWait[m.id];
        if (!q) return;
        if (m.step) { q.step(m.step, m); return; }
        delete ocrWait[m.id];
        m.error ? q.reject(new Error(m.error)) : q.resolve(m);
      };
      w.onerror = e => {
        Object.keys(ocrWait).forEach(id => { if (ocrWait[id].kind === kind) { ocrWait[id].reject(new Error(e.message || 'worker')); delete ocrWait[id]; } });
        if (kind === 'paddle') paddleWorker = null; else ocrWorker = null;
      };
      if (kind === 'paddle') paddleWorker = w; else ocrWorker = w;
    }
    const id = ++ocrSeq;
    return new Promise((resolve, reject) => {
      ocrWait[id] = { kind, resolve, reject, step: (s, m) => {
        // v2.85: the real progress of the main read (lines read / all lines); v3.30: the finder's too (its boxes read / all)
        if (opts.layout) { if (opts.prog) setFindPct(opts.prog(s, m)); }
        else if (!opts.quiet) setReadPct(s === 'load' ? 0.06 : s === 'read' ? 0.16 : s === 'boxes' && m.total ? 0.2 + 0.72 * m.done / m.total : readPct / 100);
        if (s === 'boxes') return;
        if (!opts.quiet) ocrStatus(t(s === 'load' ? 'ocr.loading' : opts.layout ? 'ocr.finding' : 'ocr.reading'), 'busy');
      } };   // v2.63: quiet = the product-photo name read
      w.postMessage({ id, image, lang, psm: opts.psm, layout: !!opts.layout, maxside: opts.maxside, script: opts.script }, [image.buffer]);
    });
  }
  // v2.33: one word with Latin AND Cyrillic letters is a reader mistake ("Kaлиym", "Eucalyрtus", "мaсло"). The letters that
  // exist in only one alphabet decide (л, ф, ц ... or g, l, s, t ...); the look-alikes (a/а, e/е, p/р, y/у ...) take that alphabet.
  const L2C = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У' };
  const C2L = { 'а': 'a', 'с': 'c', 'е': 'e', 'о': 'o', 'р': 'p', 'х': 'x', 'у': 'y', 'к': 'k', 'т': 'm', 'м': 'm', 'п': 'n', 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'Н': 'H', 'К': 'K', 'М': 'M', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X', 'У': 'Y' };
  const IS_CYR = /\p{Script=Cyrillic}/u, IS_LAT = /\p{Script=Latin}/u;
  function fixWord(w) {
    if (!IS_CYR.test(w) || !IS_LAT.test(w)) return w;
    let cyr = 0, lat = 0, nc = 0, nl = 0;
    for (const ch of w) {
      if (IS_CYR.test(ch)) { nc++; if (!C2L[ch]) cyr++; } else if (IS_LAT.test(ch)) { nl++; if (!L2C[ch]) lat++; }
    }
    const to = map => [...w].map(ch => map[ch] || ch).join('');
    if ((cyr && !lat) || (cyr >= 2 && cyr >= 2 * lat)) return to(L2C);
    if ((lat && !cyr) || (lat >= 2 && lat >= 2 * cyr)) return to(C2L);
    if (!cyr && !lat) return nc > nl ? to(L2C) : nl > nc ? to(C2L) : w;
    return w;
  }
  // v2.97: LCDB.fixScript (photo rules) decides with the text around a word and the Bulgarian letter forms (т/m, и/u, д/g, г/r, п/n)
  const fixMixed = s => (window.LCDB && LCDB.fixScript ? LCDB.fixScript(String(s || ''), true) : String(s || '').replace(/[\p{L}\p{M}]+/gu, fixWord));
  // v3.00 (reader plan step 3b, 6 Dec: "error table"): the photo reader's own mistakes, counted on 2,000 Open Food Facts photos
  // (data/misreads.txt, made by tools/build_misreads.js from its reads lined up with the typed lists): words it reads wrong in the
  // same way on several products (w lines: "utaten" -> "zutaten", "ъставки" -> "съставки") and letter groups it reads as other
  // letters (c lines: "r" for "n"). Only for the Paddle reader's text, right after fixMixed. A word changes only when it is not a
  // known word (data/lexicon.txt); a letter group change must give exactly one known word, and real words printed on other labels
  // stay (k lines: "store" is not "stone"). Capitals stay as read.
  let MISREAD = null;
  function misreadsLoad() {
    return fetch('data/misreads.txt').then(r => (r.ok ? r.text() : '')).then(txt => {
      const w = new Map(), c = [], k = new Set();
      for (const line of txt.split('\n')) {
        const f = line.split('\t');
        if (f[0] === 'w' && f[1] && f[2]) w.set(f[1], f[2]);
        else if (f[0] === 'c' && f[1] && f.length >= 3) c.push([f[1], f[2]]);
        else if (f[0] === 'k' && f[1]) k.add(f[1]);
      }
      MISREAD = { w, c, k };
    }).catch(() => { /* offline before the first visit: no misread fixes */ }).then(() => roLettersLoad());
  }
  // v3.10 (Romanian letters plan, 8 Dec): the photo reader's Latin letter list has no ă, ș, ț, so on a Romanian label it leaves them
  // out ("apă" -> "ap", "conservanți" -> "conservani", "și" -> "i"; 0 of 540 "ă" on the 100 Romanian gold photos). data/ro-letters.txt
  // (tools/build_words_ro.py, Open Food Facts words) gives the word for such a form ("ap" -> "apă"). Only on a label with Romanian text
  // (2+ Romanian label words), only for a word that is not a known word; capitals stay as read. A lone "i" between two words on a
  // Romanian line is "și" (not on a line with č ć ž đ: Croatian / Serbian "i" = and).
  let ROLET = null;
  function roLettersLoad() {
    return fetch('data/ro-letters.txt').then(r => (r.ok ? r.text() : '')).then(txt => {
      const m = new Map();
      for (const line of txt.split('\n')) { const f = line.split('\t'); if (f.length === 2 && f[0] && f[1] && line[0] !== '#') m.set(f[0], f[1]); }
      ROLET = m.size ? m : null;
    }).catch(() => { /* offline before the first visit: no Romanian letter fixes */ });
  }
  const RO_MARK = /(?<!\p{L})(ingrediente|poate|con[tțţ]?i?ne|con[tțţ]?in(?:ut)?|urme|zah[aăàã]?r|ulei|lapte|f[aăàã]?in[aăàã]|amidon|conservan[tțţ]?i?|emulsifian[tțţ]?i?|acidifian[tțţ]?i?|aciditate|arome|arom[aăàã]|sodiu|gr[aăàã]?sim[ei]|ce[aă]?p[aăàã]?|ou[aăàã]|praf|ardei|usturoi|piper|condimente|porumb|gr[aâ]u)(?!\p{L})/giu;
  const RO_LINE = /[ăâîșțşţ]|(?<!\p{L})(?:ingrediente|poate|con[tțţ]?i?ne|urme|zah[aăàã]?r|ulei|lapte|sare|ap[aăàã]?)(?!\p{L})/iu;
  function fixRomanian(s) {
    if (!ROLET) return s;
    const marks = new Set(); for (const m of s.matchAll(RO_MARK)) marks.add(LCDB.norm(m[1]));
    if (marks.size < 2) return s;
    return s.split('\n').map(line => {
      let fixed = false;
      line = line.replace(/[\p{L}\p{M}]+/gu, word => {
        if (word.length < 2 || /[\u0400-\u04FF]/.test(word)) return word;
        const k = LCDB.norm(word).replace(/ /g, '');
        if (!k || (LEXALL && LEXALL.has(k))) return word;
        const to = ROLET.get(k);
        if (!to) return word;
        fixed = true;
        return caseLike(word, to);
      });
      if ((fixed || RO_LINE.test(line)) && !/[čćžđČĆŽĐ]/.test(line)) line = line.replace(/(?<=\p{L}[,.)]?\s)i(?=\s\p{L})/gu, 'și');
      return line;
    }).join('\n');
  }
  const RU_LINE = /[ыэё]|\p{Script=Cyrillic}(?:ое|ый|ые)(?!\p{L})/iu;
  const caseLike = (orig, w) => (orig.length > 1 && orig === orig.toUpperCase() && orig !== orig.toLowerCase() ? w.toUpperCase()
    : /^\p{Lu}/u.test(orig) ? w.charAt(0).toUpperCase() + w.slice(1) : w);
  function fixMisreads(s) {
    // Bulgarian writes "ь" only before "о"; the Cyrillic reader often reads "ъ" as "ь" (the most frequent mix-up of the error
    // table, 25 of 2,000 photos: "белтьк", "фъстьци", "сьдържа"): before a consonant it is "ъ". Not on a Russian line (ы э ё or
    // a word on -ое/-ый/-ые: "растительное", "пальмовое"), where "ь" is right. tools/build_misreads.js does the same (bgSoft).
    s = String(s || '').split('\n').map(line => (RU_LINE.test(line) ? line : line.replace(/ь(?=[бвгджзйклмнпрстфхцчшщ])/g, 'ъ').replace(/Ь(?=[БВГДЖЗЙКЛМНПРСТФХЦЧШЩ])/g, 'Ъ'))).join('\n');
    if (!MISREAD || !LEXALL) return fixRomanian(s);
    return fixRomanian(s.replace(/[\p{L}\p{M}]+/gu, word => {
      if (word.length < 3) return word;
      const k = LCDB.norm(word).replace(/ /g, '');
      if (!k || LEXALL.has(k)) return word;
      const to = MISREAD.w.get(k);
      if (to) return caseLike(word, to);
      if (k.length < 4 || k.length !== word.length || MISREAD.k.has(k)) return word;   // letter groups: letters one to one, not a real word (k)
      const low = word.toLowerCase(), hits = new Map();
      for (const [a, b] of MISREAD.c) {
        for (let i = 0; i <= k.length - a.length; i++) {
          if (!k.startsWith(a, i)) continue;
          const cand = k.slice(0, i) + b + k.slice(i + a.length);
          if (LEXALL.has(cand) && !hits.has(cand)) hits.set(cand, low.slice(0, i) + b + low.slice(i + a.length));
        }
      }
      return hits.size === 1 ? caseLike(word, [...hits.values()][0]) : word;
    }));
  }
  // v2.79 (user 3 Dec: "EIER gekOCht"): big and small letters mixed by the reader in one word. Letters whose big and small
  // forms differ only in size (c o s u v w x z k j ö ü ø …, most Cyrillic letters) and "i" take the case of the other letters
  // of the word ("gekOCht" -> "gekocht", "WEizEN" -> "WEIZEN"); "l" in a word of big letters is "I" ("ElER" -> "EIER", at
  // the end "L"). The first letter stays. Short words ("kJ", "GmbH", "NaCl"), "McCain" and words like "CaprylicCapric" stay.
  const SAME_SHAPE = new Set([...'cosuvwxzkjöüøčšžçőű', ...'вгджзийклмнопстхцчшщъыьэюя']);
  const isUpCh = c => c !== c.toLowerCase() && c === c.toUpperCase(), isLowCh = c => c !== c.toUpperCase() && c === c.toLowerCase();
  const caseKind = c => { const l = c.toLowerCase(); if (l === c.toUpperCase() || c === 'ß') return ''; if (c === 'l' || c === 'I') return 'sp'; return c === 'i' || SAME_SHAPE.has(l) ? 'sh' : 'dec'; };
  function fixCase(w) {
    const ch = [...w];
    if (ch.length < 4 || /^(?:Mc\p{Lu}|Mac\p{Lu}|IJ)/u.test(w)) return w;   // "McCain", Dutch "IJzer"
    const rest = ch.slice(1);
    if (!(rest.some(isUpCh) && rest.some(isLowCh))) return w;
    let up = 0, lo = 0;
    for (const c of rest) if (caseKind(c) === 'dec') { if (isUpCh(c)) up++; else lo++; }
    let to = '', minor = false;
    if (up && !lo) to = 'up'; else if (lo && !up) to = 'lo';
    else if (up >= 3 && lo === 1) { to = 'up'; minor = true; } else if (lo >= 3 && up === 1) { to = 'lo'; minor = true; }
    if (!to || (to === 'lo' && ch.length < 5)) return w;
    const out = ch.slice();
    for (let i = 1; i < ch.length; i++) {
      const c = ch[i], k = caseKind(c);
      if (!k) continue;
      if (to === 'up' && isLowCh(c)) {
        if (k === 'sh' || (k === 'dec' && minor)) out[i] = c.toUpperCase();
        else if (c === 'l') out[i] = i === ch.length - 1 ? 'L' : 'I';
      } else if (to === 'lo' && isUpCh(c) && (k === 'sh' || (k === 'dec' && minor))) {
        const camel = isLowCh(ch[i - 1]) && (i === ch.length - 1 ? i >= 3 : i >= 4 && isLowCh(ch[i + 1] || ''));   // "CaprylicCapric"
        if (!camel) out[i] = c.toLowerCase();
      }
    }
    return out.join('');
  }
  const fixCases = s => String(s || '').replace(/[\p{L}\p{M}]+/gu, fixCase);
  // the same repair for label photos read before v2.79 (once; only the read text, never typed text)
  if (!store.get('caseFix79', false)) {
    let n = 0;
    for (const p of Object.values(state.products)) {
      if (!p || p.source !== 'label' || !p.read || !p.read.photo || p.read.typed) continue;
      const a = fixCases(p.ingredientsText || ''), b = (p.texts || []).map(fixCases);
      if (a !== (p.ingredientsText || '') || b.some((x, i) => x !== p.texts[i])) { if (p.ingredientsText) p.ingredientsText = a; if (p.texts) p.texts = b; n++; }
    }
    if (n) store.set('products', state.products);
    store.set('caseFix79', true);
  }
  // v2.63 (user 29 Nov, Lindor photo: glare hid one letter, "Ingredenti:"): a word before ":" that is one letter away from
  // a heading of 7+ letters is that heading, so the list is found and the product title stays out of it.
  let headWords = null;
  const oneOff = (a, b) => {                                // one letter changed, missing or extra
    if (Math.abs(a.length - b.length) > 1 || a === b) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  };
  // v3.16 (gold 551-585, new languages): the reader loses or changes accents in a heading ("Osszetevōk:", "Slozeni:"): the same
  // word without its accent marks is the heading too
  const headBare = w => String(w).normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/đ/g, 'd').toLowerCase();
  function fixHeads(s) {
    headWords = headWords || Object.values(HEADS).join('|').split('|').filter(w => !w.includes(' ') && w.length >= 7);
    return String(s || '').replace(/(?<!\p{L})(\p{L}{6,})(?=\s*[:：])/gu, w => {
      const lw = w.toLowerCase();
      if (headWords.includes(lw)) return w;
      const h = headWords.find(x => x[0] === lw[0] && oneOff(lw, x)) || headWords.find(x => headBare(x) === headBare(lw));
      if (!h) return w;
      return w === w.toUpperCase() ? h.toUpperCase() : w[0] === w[0].toUpperCase() ? h[0].toUpperCase() + h.slice(1) : h;
    });
  }
  // v3.11 (list rules, gold 550 loss list 8 Dec): a heading with a dot for its colon ("Съставки. захар", "Състави. Пшенично брашно",
  // "INGREDIENTs. Wheat Flour") starts the list when the text has no heading with a colon. Only a word with a capital first letter
  // ("Биологични съставки." and "No added ingredients." stay text).
  function dotHead(s) {
    s = String(s || '');
    if (new RegExp(HEAD_RE.source, 'iu').test(s)) return s;
    headWords = headWords || Object.values(HEADS).join('|').split('|').filter(w => !w.includes(' ') && w.length >= 7);
    for (const m of s.matchAll(/(?<!\p{L})(\p{Lu}\p{L}{5,})\s*\.(?=\s*\p{L})/gu)) {
      const lw = m[1].toLowerCase();
      if (headWords.includes(lw) || headWords.some(x => (x[0] === lw[0] && oneOff(lw, x)) || headBare(x) === headBare(lw))) return s.slice(0, m.index) + fixHeads(m[1] + ':') + ' ' + s.slice(m.index + m[0].length).replace(/^\s+/, '');
    }
    return s;
  }
  async function ocrRun(image, lang, opts) {
    const m = await ocrRead(image, lang, opts);
    const fm = m.engine === 'paddle' ? fixMisreads : (x => x);   // v3.00: the table is the Paddle reader's
    m.text = fixHeads(fixCases(fm(fixMixed(m.text)))); if (m.tsv) m.tsv = fixHeads(fixCases(fm(fixMixed(m.tsv))));   // v2.79: fixCases
    return m;
  }
  let ocrHalt = false;                                   // v3.23: "Read my box" stops AUTO: its next reads end at once
  async function ocrRead(image, lang, opts) {
    opts = opts || {};
    if (ocrHalt) throw new Error('stop');
    if (navigator.webdriver && window.LC_OCR_DELAY) await new Promise(r => setTimeout(r, window.LC_OCR_DELAY));   // v3.19: tests of Back while a label is read
    if (ocrHalt) throw new Error('stop');
    if (paddleOK()) {
      try {
        const m = await workerRun('paddle', image.slice(), lang, opts);
        m.engine = 'paddle';
        if (m.script === 'cyr') m.lang = 'bul'; else if (lang === 'bul') m.lang = store.get('ocrLastLatin', LANG === 'en' ? 'eng' : 'deu'); else m.lang = lang;
        return m;
      } catch (e) {
        if (e && e.message === 'stop') throw e;   // v3.20: the 2nd read behind an answer was stopped (a new label read)
        paddleDead = true;                       // files missing (no internet at first use) or too little memory: Tesseract from now on
        if (paddleWorker) { paddleWorker.terminate(); paddleWorker = null; }
      }
    }
    const m = await workerRun('tess', image, lang, opts);
    m.engine = 'tess'; m.lang = lang;
    return m;
  }

  // Ingredient headings in the languages seen on EU labels, by language. Two headings with the same language
  // ("Zutaten Teig / Zutaten Füllung") stay together; a heading in another language starts a new block.
  const HEADS = { en: 'ingredients|excipients', fr: 'ingrédients', it: 'ingredienti', es: 'ingredientes', nl: 'ingrediënten', ro: 'ingrediente',
    sv: 'ingredienser', de: 'zutaten|inhaltsstoffe|bestandteile|hilfsstoffe', bg: 'съставки|състав|помощни вещества|други вещества|сьставки|ъставки|ьставки', hr: 'sastojci|sastav', sl: 'sestavine', cs: 'složení',
    sk: 'zloženie', hu: 'összetevők', pl: 'składniki', fi: 'ainesosat', ru: 'состав' };
  // A heading can be several words joined by "/" ("INGREDIENTS/SASTOJCI/СЪСТАВКИ:"); group 1 is the first word.
  const HEAD_RE = new RegExp('(?<!\\p{L})(' + Object.values(HEADS).join('|') + ')(?:\\s*\\/\\s*[\\p{L}]+)*\\s*[:：]', 'giu');
  // Words that end an ingredient name: a "-" right after them at a line end is a separator, not a split word.
  const INCI_END = /(oil|acid|alcohol|extract|water|aqua|glycerin|oxide|sulfate|chloride|citrate|benzoate|parfum|butter|wax|gum|ester|glycol|stearate|silica|starch|juice|powder|protein|salt|sugar|e\d{3,4})$/i;
  const SEP = '[·•\\-–:»«°*|]';
  const headLang = w => Object.keys(HEADS).find(k => new RegExp('^(' + HEADS[k] + ')$', 'iu').test(w));

  // Reader text -> one line; start at the first heading ("Zutaten:") and stop at a heading in another language.
  // A dot the reader lost leaves two names in one piece ("GLYCERIN PANTHENOL"). A piece that is not a known
  // ingredient is cut after its longest known start, again for the rest ("GLYCERIN, PANTHENOL, CEIL ALCOHOL").
  function splitKnown(s) {
    const known = x => { const r = LCDB.checkCosmetic(x, 'en'); return r.length === 1 && r[0].found; };
    return s.split(',').map(seg => {
      let rest = seg.trim(); const out = [];
      while (rest && !known(rest)) {
        const w = rest.split(' ');
        let cut = 0;
        for (let i = w.length - 1; i >= 1 && !cut; i--) if (known(w.slice(0, i).join(' '))) cut = i;
        if (!cut) break;
        out.push(w.slice(0, cut).join(' '));
        rest = w.slice(cut).join(' ');
      }
      if (rest) out.push(rest);
      return out.join(', ');
    }).join(', ');
  }

  // v2.21.1: sentence words (any text line that is no ingredient) and blocks that hold known names with noise around them.
  const SENTENCE_WORD = /(^|\s)(das|der|die|und|mit|für|von|zur|bei|ist|einer|eines|wird|werden|nicht|auf|the|and|with|for|is|are|this|which|dem|den|des|или|и|за|на|със|не)(\s|$)/iu;
  const CONTACT_LINE = /www\.|https?:|@|\btel\.?\s*[:\d+(]|\b[A-Z]{1,2}-\d{4,5}\b|\bUFI\b|\bGmbH\b|\b(stra(ß|ss)e|str\.|platz)\s*\d/iu;
  const TRACE_LINE = /may contain|kann (spuren|enthalten)|spuren von|traces? of|може да с[ъь]държа|следи от|poate con[tțţ]ine|urme de|môže obsahovať|pu\S?\s+contenere|tracce di|peut contenir|traces? (?:[ée]ventuelles? )?d[e'’]|puede contener|trazas de|pode conter|kan sporen|sporen van|mo\S{1,2}e zawiera|mo\S{1,2}e sadr|kan inneh\S{1,2}lla|kan indeholde|kan inneholde|m\S{1,2}[žz]e\s+obsahova|lahko\s+vsebuje|tartalmazhat|mo\S{1,2}e\s+da\s+sadr/iu;   // v2.63: + Italian ("Può contenere", also read as "Puc"); v2.67: + FR ES PT NL PL HR Nordic
  const KEEP_LINE = /contain|trace|spur|enth[äa]lt|kann|allerg|gluten|с[ъь]държа|следи|алерг|nuts?\b|milk|egg|soy|wheat|nüsse|milch|ei\b|\bmay\b|con[tțţ]ine|urme/iu;
  // v2.32: a piece that names an allergen (any language the data knows: "пшенично нишесте", "Weizenmehl") is never dropped as running text
  function hasAllergen(seg) { try { return LCDB.checkFood(seg).allergens.length > 0; } catch (e) { return false; } }
  // v2.35: the same for a piece with a food additive ("агент за обработка на брашна (натриев метабисулфит)")
  function hasAdditive(seg) { try { return LCDB.checkFood(seg).additives.length > 0; } catch (e) { return false; } }
  // v3.02 (bug 7 Dec: "Schokolade mit 12 % Kakao" was dropped as running text): "mit / with / със / с" joins the parts of ONE name
  // ("Chocolate with 12% cocoa", "Irish Pork (98%) cured with natural Sea Salt"). Such a piece is a name when a known name stands
  // before "mit", the piece has at most 8 words outside brackets, no sentence end inside and no sentence word other than
  // und / and / и / на.
  const WITH_WORD = /^(?:mit|with|със|с)$/iu, WITH_OK = /^(?:mit|with|със|с|und|and|и|на)$/iu;
  function withName(seg) {
    let top = String(seg);
    for (let k = 0; k < 3; k++) top = top.replace(/\([^()]*\)|\[[^\[\]]*\]/g, ' ');
    top = top.replace(/[(\[].*$/s, ' ');                                   // a bracket the reader never closed
    if (/[.!?;:]\s+\p{L}/u.test(top)) return false;
    const w = top.split(/\s+/).map(x => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(x => /\p{L}/u.test(x));
    const at = w.findIndex(x => WITH_WORD.test(x));
    if (at < 1 || w.length > 8 || w.some(x => SENTENCE_WORD.test(x) && !WITH_OK.test(x))) return false;
    for (let i = 0; i < at; i++) for (let j = Math.min(at, i + 3); j > i; j--) {
      const h = w.slice(i, j).join(' ');
      if (h.replace(/[^\p{L}]/gu, '').length >= 4 && nameKnown(h)) return true;
    }
    return false;
  }
  // v2.76 (Spezi Zero: "Polyoxyethylensorbi tantristearat"): a long name cut at the line end without a hyphen. Two
  // neighbour words are joined only when neither is a known name and the joined word is one.
  function joinCut(seg) {
    const w = String(seg).split(' ');
    for (let i = 0; i + 1 < w.length; i++) {
      const a = w[i], b = w[i + 1], tail = (b.match(/[.,;:)\]]+$/) || [''])[0], bb = b.slice(0, b.length - tail.length);
      if (!/\p{L}{4}$/u.test(a) || !/^\p{Ll}{3,}$/u.test(bb) || (a + bb).length < 12 || HYPH_CONJ.test(bb)) continue;
      if (nameKnown(a + bb) && !nameKnown(a) && !nameKnown(bb)) return w.slice(0, i).concat([a + bb + tail], w.slice(i + 2)).join(' ');
    }
    return null;
  }
  // v2.95: "<name>** aus kontrolliert biologischem Anbau" / "from organic farming" / "от биологично земеделие" at a name's end
  const ORG_TAIL = /(\p{L}[\p{L})]*)\s*\*{0,3}\.?\s+(?:aus\s+(?:kontrolliert(?:em|er)?\s+)?(?:biologisch|ökologisch|oekologisch)\S*\s+(?:anbau|landwirtschaft|erzeugung)|from\s+organic\s+(?:farming|agriculture)|от\s+биологично\s+(?:земеделие|производство))\.?\s*$/iu;
  // v2.95 (study: "Hefe. Zucker", "Zink Kupfer", "Frischkäse Rahm Zucker", "VOLLMILCHPULVER Kakaobutter"): an unknown piece that is
  // 2-5 known names with the comma lost (or a dot in its place) = those names. In a list with capitals and small letters each
  // name must start with a capital ("Salz jodiert" stays one name: "jodiert" is no name anyway).
  const LINK_END = /(?<!\p{L})(?:din|de|cu|și|şi|si|from|of|with|and|aus|von|mit|und|от|с|със|и|на|за)\s*$/iu;   // v3.11
  function gluedNames(seg, strict) {
    const s0 = String(seg).trim(), known = x => x.replace(/[^\p{L}]/gu, '').length >= 3 && !LINK_END.test(x) && (strict ? strict(x) : nameKnown(x));   // v3.11: LINK_END
    const dots = s0.split(/\.\s+(?=\p{Lu})/u).map(x => x.trim()).filter(Boolean);
    if (dots.length >= 2 && dots.length <= 4 && dots.every(known)) return dots.map(x => x.replace(/\.$/, ''));
    const toks = []; let d = 0, cur = '';
    for (const ch of s0) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if (ch === ' ' && d === 0) { if (cur) toks.push(cur); cur = ''; } else cur += ch; }
    if (cur) toks.push(cur);
    if (toks.length < 2 || toks.length > 6 || LCDB.knownFood(s0)) return null;
    // v2.99: "(E551)" does not make a small-letter list mixed ("salt anti-caking agent (E551)"); a name of 2+ words may start small
    // ("natives Olivenöl extra", "fettarmes Kakaopulver") and "vOLLMILCHPULVER" is a word in capitals (capK 2 = allowed, but a split
    // with capital starts wins)
    const s1 = s0.replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').replace(/(?<!\p{L})E\s?\d{3,4}[a-z]?(?!\p{L})/gu, ' ');
    const mixed = /\p{Ll}/u.test(s1) && /\p{Lu}/u.test(s1);
    const capK = x => { if (!mixed) return 1; const y = x.replace(/^[\d.,\s%]+/, ''); if (/^[\p{Lu}\d(]/u.test(y)) return 1; return /^\p{Ll}\p{Lu}{2}/u.test(y) || (/\s/.test(y.trim()) && LCDB.knownFood(y)) ? 2 : 0; };
    // v2.99: the fewest names win, then the split with fewer small starts ("Haselnüsse* gemahlen, Kakaobutter*"); the whole piece is no
    // split (it may count as known only because an additive is inside it)
    const best = [[]], cost = [0];
    for (let i = 1; i <= toks.length; i++) {
      best[i] = null;
      for (let j = 0; j < i; j++) {
        if (!best[j] || (j === 0 && i === toks.length) || (j > 0 && pctTie(toks, j))) continue;   // v3.05: never "Vollmilch | 3,5 % Fett"
        const part = toks.slice(j, i).join(' '), k = capK(part);
        if (!k || !known(part)) continue;
        const c = cost[j] + 10 + (k === 2 ? 1 : 0);
        if (!best[i] || c < cost[i]) { best[i] = best[j].concat(part); cost[i] = c; }
      }
    }
    const r = best[toks.length];
    return r && r.length >= 2 && r.length <= 5 ? r : null;
  }
  // v2.99 (reader plan 3a): two names with the comma lost are split also when one of them is an additive ("sugar citric acid") - but
  // only into names that are known by themselves, not only because an additive is inside ("of fatty acids", "49,5 % (Zucker, … Vanillin)"),
  // never into a bare class word ("Backtriebmittel") or a bare generic word ("Extrakt", "flavour", "preparation")
  // v3.29 (Lane Sticks "flavouring vanillin", Baklava "Aroma: Vanillepulver"): flavouring words. Only for "class word + a known name"
  // (classRestKnown): the rest of the name must be known. Not an additive class (not in CLASS_W: no list split there).
  const FLAV_W = 'natural\\s+flavou?rings?|flavou?rings?|natürliche[sn]?\\s+aromen?|aromastoffe?|aromen|aromas?|ароматизант(?:и|ите)?|аромат(?:и|ите)?|arome?|aromă|aromat[ay]?|aróma|arómy';
  const CLASS_W = 'säuerungsmittel|säureregulator(?:en)?|trennmittel|schaumverhüter|antioxidationsmittel|antioxidans|füllstoffe?|farbstoffe?|emulgator(?:en)?|schmelzsalze?|festigungsmittel|geschmacksverstärker|mehlbehandlungsmittel|schaummittel|geliermittel|überzugsmittel|feuchthaltemittel|konservierungsstoffe?|treibgas|backtriebmittel|komplexbildner|stabilisator(?:en)?|sü(?:ß|ss)ungsmittel|verdickungsmittel|acidity\\s+regulators?|anti-?\\s?caking\\s+agents?|anti-?\\s?foaming\\s+agents?|antioxidants?|bulking\\s+agents?|colou?rs?|emulsifiers?|emulsifying\\s+salts?|firming\\s+agents?|flavou?r\\s+enhancers?|flour\\s+treatment\\s+agents?|gelling\\s+agents?|glazing\\s+agents?|humectants?|preservatives?|raising\\s+agents?|sequestrants?|stabili[sz]ers?|sweeteners?|thickeners?|(?:регулатор|коректор)и?\\s+на\\s+киселинност(?:та)?|подкиселители?|антиоксиданти?|оцветители?|емулгатори?|стабилизатори?|сгъстители?|консерванти?|подсладители?|овкусители?|набухватели?|глазиращи?\\s+агенти?|влагозадържащи?\\s+агенти?|желиращи?\\s+агенти?|(?:противо|анти)слепващи?\\s+агенти?|агенти?\\s+за\\s+обработка\\s+на\\s+брашно(?:то)?|emulsifian[tțţ]i?|stabilizatori?|conservan[tțţ]i?|coloran[tțţ]i?|corectori?\\s+de\\s+aciditate|agen[tțţ]i?\\s+de\\s+(?:[îi]ngro[sșş]are|af[âa]nare|glazurare|tratare\\s+a\\s+f[ăãâa]inii)|agen[tțţ]i?\\s+(?:gelifian[tțţ]i?|antiaglomeran[tțţ]i?)|[îi]ndulcitori?|antioxidan[tțţ]i|acidifian[tțţ]i?|poten[tțţ][ia]+tori?\\s+de\\s+arom[ăãâa]';
  const CLASS_ONLY = new RegExp('^(?:' + CLASS_W + ')$', 'iu'), CLASS_VAL = new RegExp('^(?:' + CLASS_W + ')(?!\\p{L})\\s*[(:：]?\\s*\\S', 'iu');
  const GENERIC_ONE = /^(?:extra[ck]te?|extrakte?|pulver|powder|aroma|aromen|konzentrat|concentrate|flavou?rs?|flavou?rings?|preparation|zubereitung|mischung|mix|blend|sirup|syrup|essig|vinegar|öl|oil|saft|juice|mehl|flour|starch|stärke)$/iu;
  // v3.00 (glued names; user 6 Dec: "yes go for it"): names with the comma lost INSIDE brackets ("Getreideextrudat (Weizenmehl
  // Reismehl, Maismehl)", "Iron, Niacin Thiamin)") were never split: the v2.95/v2.99 split looks only at the top level. The same split
  // here, only into names known by themselves (strongName), and not when a name only describes the next word ("Sesame Seed",
  // "Mustard Seeds", "Ricotta Soft Cheese", "слънчогледово брашно").
  const MODIFIER_NEXT = /^(?:seeds?|samen|kerne|soft\s+cheese|cream\s+cheese|брашно|семена|ядки|масло|олио|сирене|нишесте)(?!\p{L})/iu;
  const BG_ADJ = /^\p{Script=Cyrillic}+(?:ово|ова|ови|ево|ева|еви|но|на|ни|ско|ска|ски)$/iu;
  function innerGlued(seg) {
    if (!/[(\[]/.test(seg)) return seg;
    let out = '', depth = 0, buf = '', ac = false;
    const flush = () => {
      const b = buf, after = ac; buf = ''; ac = false;
      const core = b.trim();
      // v3.11: "Whey proteins (from Milk) Lactic cultures": a name right after an inner closing bracket gets its comma
      if (after && /^\s/.test(b) && /\p{L}{3}/u.test(core) && !/[()\[\]:：]/.test(core) && !PCT_AFTER_NO.test(pctWord(core)) && strongName(core)) return ',' + b;
      if (!core || !/\p{L}{3}/u.test(core) || /[()\[\]:：]/.test(core)) return b;
      if (nameKnown(core) && !(hasAdditive(core) && !LCDB.knownFood(core) && !LCDB.foodExact(core) && !LCDB.cosExact(core))) return b;   // as v2.99
      const g = gluedNames(core, strongName);
      if (!g || g.length < 2) return b;
      for (let i = 0; i + 1 < g.length; i++) if (MODIFIER_NEXT.test(g[i + 1].replace(/^[\d.,\s%]+/, '')) || BG_ADJ.test(g[i].trim())) return b;
      return b.match(/^\s*/)[0] + g.join(', ') + b.match(/\s*$/)[0];
    };
    for (const ch of seg) {
      if (ch === '(' || ch === '[') { if (depth) out += flush(); depth++; out += ch; continue; }
      if (ch === ')' || ch === ']') { if (depth) out += flush(); depth = Math.max(0, depth - 1); out += ch; ac = depth > 0; continue; }
      if (depth && (ch === ',' || ch === ';')) { out += flush() + ch; continue; }
      if (depth) buf += ch; else out += ch;
    }
    return out + (depth ? flush() : '');
  }
  function strongName(x) {
    const t = String(x).trim(), core = t.replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').replace(/\d+(?:[.,]\d+)?\s*%/g, ' ').replace(/[*¹²³†‡]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/^[\d.,\s%]*\p{L}/u.test(t) || !core || GENERIC_ONE.test(core) || (CLASS_ONLY.test(core) && !/[(\[]/.test(t))) return false;
    return LCDB.knownFood(t) || LCDB.cosExact(t) || (CLASS_VAL.test(t) && nameKnown(t));
  }
  // v3.01 (reader plan 3a/3b leftovers, the DEV loss list 6 Dec): three more kinds of names joined into one piece.
  // (1) A FOOTNOTE after a name: "Dattelsirup* *aus kontrolliert ökologischem Anbau **von Natur aus vegan", "Hartweizengrieß
  // **Laktosegehalt <0,1 g/100g.", "Reismehl. 1aus kontrolliert biologischem Anbau", "Zimt *Rainforest Alliance-zertifiziert …",
  // "Kräuter aus kontrolliert biologischer Erzeugung. Kann Spuren …": the footnote and the text after it go; a "may contain"
  // sentence after it stays. A footnote starts with a mark glued to a footnote word ("*aus", "**Laktosegehalt", "1aus", "'Im
  // Vergleich") or is the organic note itself ("aus kontrolliert biologischer Landwirtschaft"); not "Milch* aus Österreich".
  const FOOT_MARK = /(^|[\s.])(?:\*{1,3}|['’´¹²³]|[1-3](?=\p{Ll}))\s?(?=(?:aus|as|from|von|vom|im|in|bio|eu|nicht|not|от|био)(?!\p{L})|organic|[öo]kolog|biolog|kontrol|certif|zertifiz|rainforest|fair|lakto|lacto|entspricht|correspond|equivalent|contain|enth(?:ä|a)lt|vergleich|ingredient|zutat|биологичн|съставк)/iu;
  const FOOT_ORG = /(^|[\s.*'’¹²³])(?:aus|as|from|от)\s+(?:kontrol+iert\S*\s+)?(?:biolog|[öo]kolog|oekolog|organic|биологичн)\S*(?:\s+(?:anbau|landwirtschaft|erzeugung|farming|agriculture|земеделие|производство)\S*)?|(^|\s)\*?rainforest\s+alliance/iu;
  function footTail(seg) {
    const s = String(seg);
    let at = -1, org = false;
    for (const re of [FOOT_MARK, FOOT_ORG]) {
      const m = s.match(re);
      if (!m) continue;
      const i = m.index + (m[1] || m[2] || '').length;
      const before = s.slice(0, i);
      if ((before.match(/[(\[]/g) || []).length > (before.match(/[)\]]/g) || []).length) continue;   // inside a bracket: no
      if (at < 0 || i < at) { at = i; org = re === FOOT_ORG && m[1] !== undefined; }
    }
    if (at < 0) return null;
    let head = s.slice(0, at).replace(/[\s.]+$/, '');
    if (org && head) head = head.replace(/\s*[*'’´¹²³]{0,3}$/, '') + '*';   // as v2.95 ORG_TAIL: the organic note becomes one "*" ("Pfeffer** aus kontrolliert biologischem Anbau" -> "Pfeffer*")
    const tail = s.slice(at), core = head.replace(/^[^:：(]{2,30}[:：]\s*/, '');
    if (head && (!/\p{L}{3}/u.test(head) || !(nameKnown(head) || nameKnown(core)))) return null;
    // a "may contain" sentence in the rest stays (as its own sentence)
    let tr = '';
    for (const m of tail.matchAll(/(?<![\p{L}\p{N}])(?=\p{L})/gu)) {   // also without a dot before it ("… Landwirtschaft Hinweis: Kann Spuren …")
      if (!TRACE_START.test(tail.slice(m.index))) continue;
      const pre = tail.slice(0, m.index).match(/(?:das|dieses|this|the|our|unser)\s+(?:produkt|erzeugnis|product)\s+$/iu);   // "Das Produkt kann Spuren …"
      tr = tail.slice(pre ? m.index - pre[0].length : m.index).trim(); break;
    }
    // open = the footnote text goes on after this piece (no dot at its end): the pieces after it are footnote text too, when no
    // known name follows ("… **von Natur aus vegan ** Verwendung: Vielseitig einsetzbar in VEGAN Backwaren, Getränken, Saucen & mehr.")
    return { text: head ? (tr ? head + '. ' + tr : head) : tr, open: !tr && !/[.!]\s*$/.test(tail) };
  }
  // (2) "." BETWEEN NAMES (English lists, Coke): "Glucose Syrup. Roasted Peanuts (8%). Sunflower Oil", "Wholegrain Oat Flakes
  // (44%). Cereal Crisps (…)": a dot before a capital is a comma when every piece is a name (or 2+ known names with the comma lost).
  // A class word with a dot for its colon ("Konservierungsstoff. Lysozym") gets the colon. Never before a "may contain" sentence.
  function dotNames(seg) {
    const s = String(seg), parts = []; let d = 0, st = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1);
      else if (ch === '.' && d === 0 && /^\s+\p{Lu}/u.test(s.slice(i + 1)) && /[\p{L})\]%*]$/u.test(s.slice(0, i)) && /\p{L}{3}/u.test(s.slice(st, i))) { parts.push(s.slice(st, i).trim()); st = i + 1; }
    }
    if (!parts.length) return null;
    parts.push(s.slice(st).trim().replace(/\.$/, ''));
    if (parts.some(p => !p || TRACE_LINE.test(p) || TRACE_START.test(p) || /^(?:contains?|enth(?:ä|a)lt|с[ъь]държа)(?!\p{L})/iu.test(p))) return null;
    if (parts.length === 2 && CLASS_ONLY.test(parts[0]) && strongName(parts[1])) return [parts[0] + ': ' + parts[1]];
    const out = []; let known = 0;
    for (const p of parts) {
      if (CLASS_ONLY.test(p)) return null;
      if (strongName(p) || (nameKnown(p) && !SENTENCE_WORD.test(p))) { out.push(p); known++; continue; }
      const g = gluedNames(p, strongName);
      if (g) { out.push(...g); known += g.length; continue; }
      if (!/^[\p{Lu}\d]/u.test(p) || p.split(/\s+/).length > 7 || SENTENCE_WORD.test(p)) return null;   // a sentence, not a name
      out.push(p);
    }
    return out.length >= 2 && known >= 2 && known * 2 >= out.length ? out : null;
  }
  // (5) A name with a footnote mark and a new name with a capital right after it: "14 % Sultaninen* GERSTENVOLLKORNFLAKES*"
  function starNames(seg) {
    const toks = []; let d = 0, cur = '';
    for (const ch of String(seg).trim()) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if (/\s/.test(ch) && d === 0) { if (cur) toks.push(cur); cur = ''; } else cur += ch; }
    if (cur) toks.push(cur);
    for (let i = 0; i + 1 < toks.length; i++) {
      if (!/\p{L}[)\]]?\*{1,3}$/u.test(toks[i]) || !/^\p{Lu}/u.test(toks[i + 1])) continue;
      const a = toks.slice(0, i + 1).join(' '), b = toks.slice(i + 1).join(' ');
      if (!/\p{L}{3}/u.test(b) || TRACE_START.test(b) || TRACE_LINE.test(b) || !nameKnown(a)) continue;
      return [a, b];
    }
    return null;
  }
  // (3) A PERCENT STARTS A NEW NAME: "13 % HASELNUSSKERNE* 7 % Kakaopulver* stark entölt", "5% Hühnerfett 2,1% Karottensaftpulver",
  // "95% пилешко филе 5% билкова марината". Not "Vollmilch 3,5 % Fett", "mit 12 % Kakao", "Magnesium 300 mg 80 % NRV".
  const PCT_BEFORE_NO = /^(?:mit|with|von|of|from|aus|mindestens|min\.?|at|least|bis|up|to|und|and|и|с|със|от|над|до|max\.?|ca\.?|approx\.?|zu|um|tr\.?|mg|g|µg|μg|mcg|kg|ml|l|kcal|kj|iu|ie|мг|г|мкг|ккал|кдж|e)$/iu;
  const PCT_AFTER_NO = /^(?:fett(?:gehalt|anteil|stufe)?|milchfett|fat|kakao(?:anteil|gehalt|bestandteile|trockenmasse)?|cocoa|protein|eiwei(?:ß|ss)(?:gehalt)?|alkohol|alcohol|vol\.?|alc\.?|frucht(?:anteil|gehalt)?|fruit|trockenmasse|trockensubstanz|mindestens|min\.?|nrv|nrw|ri|rda|rdi|brw|dv|der|des|of|from|in|im|aus|i\.?|herkunft|origin|масленост|мазнини?|протеини?|алкохол|сухо|от|в|на|минимум)$/iu;
  // v3.05 (open since 7 Dec: "Vollmilch 3,5 % Fett" -> "Vollmilch", "3,5 % Fett"; "Schokolade 12 % Kakao (…)" -> "Schokolade 12 %",
  // "Kakao (…)"): a percent with a word that says what the percent is (PCT_AFTER_NO: Fett, fat, Kakao, NRV …), or after a word such as
  // "mit / with / mg" (PCT_BEFORE_NO), belongs to the name before it. pctNames already kept this; the glued-name split (gluedNames) and
  // the lost-comma rule after a percent (lineCommas) did not. pctTie(toks, j) = a cut before toks[j] would break such a piece.
  const PCT_TOK = /^\d{1,3}(?:[.,]\d{1,2})?%$/, NUM_TOK = /^\d{1,3}(?:[.,]\d{1,2})?$/;
  const pctWord = x => (String(x || '').match(/^\p{L}+\.?/u) || [''])[0];
  // A word with its own percent after it is its own name: "Haselnüsse 13 % Kakao 7 %" = 2 names.
  const pctAt = (toks, i) => PCT_TOK.test(toks[i] || '') || (NUM_TOK.test(toks[i] || '') && toks[i + 1] === '%');
  function pctTie(toks, j) {
    const k = PCT_TOK.test(toks[j]) ? j + 1 : (NUM_TOK.test(toks[j]) && toks[j + 1] === '%' ? j + 2 : -1);
    if (k > 0 && (PCT_BEFORE_NO.test(String(toks[j - 1] || '').replace(/[*'’]+$/, '')) || (k < toks.length && PCT_AFTER_NO.test(pctWord(toks[k])) && !pctAt(toks, k + 1)))) return true;
    const p = toks[j - 1] || '';
    return (PCT_TOK.test(p) || (p === '%' && NUM_TOK.test(toks[j - 2] || ''))) && PCT_AFTER_NO.test(pctWord(toks[j])) && !pctAt(toks, j + 1);
  }
  function pctNames(seg) {
    const toks = []; let d = 0, cur = '';
    for (const ch of String(seg).trim()) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if (/\s/.test(ch) && d === 0) { if (cur) toks.push(cur); cur = ''; } else cur += ch; }
    if (cur) toks.push(cur);
    const cuts = [];
    for (let i = 1; i < toks.length - 1; i++) {
      const pct = /^\d{1,3}(?:[.,]\d{1,2})?%$/.test(toks[i]) ? 1 : (/^\d{1,3}(?:[.,]\d{1,2})?$/.test(toks[i]) && toks[i + 1] === '%' ? 2 : 0);
      if (!pct || i + pct >= toks.length) continue;
      const prev = toks[i - 1], next = toks[i + pct];
      if (!/[\p{L}*)\]'’]$/u.test(prev) || PCT_BEFORE_NO.test(prev.replace(/[*'’]+$/, '')) || !/^\p{L}/u.test(next) || PCT_AFTER_NO.test(next.replace(/[*.,]+$/, ''))) continue;
      cuts.push(i);
    }
    if (!cuts.length) return null;
    const out = []; let st = 0;
    for (const c of cuts) { out.push(toks.slice(st, c).join(' ')); st = c; }
    out.push(toks.slice(st).join(' '));
    if (out.some(p => !/\p{L}{3}/u.test(p))) return null;
    if (!out.some(p => nameKnown(p))) return null;
    return out;
  }
  // (4) A second "class:" starts a new name ("Acid: Citric Acid Gelling Agent: Pectins", "Säuerungsmittel: Citronensäure Verdickungsmittel: Pektin")
  const CLASS_COLON = new RegExp('(?<=[\\p{L})\\]*]\\s+)(?:' + CLASS_W + ')\\s*[:：]', 'giu');
  function classColon(seg) {
    const s = String(seg); if (!/[:：][^:：]+[:：]/.test(s)) return null;
    const cuts = [];
    for (const m of s.matchAll(CLASS_COLON)) { const b = s.slice(0, m.index); if ((b.match(/[(\[]/g) || []).length <= (b.match(/[)\]]/g) || []).length && /[:：]/.test(b)) cuts.push(m.index); }
    if (!cuts.length) return null;
    const out = []; let st = 0;
    for (const c of cuts) { out.push(s.slice(st, c).trim()); st = c; }
    out.push(s.slice(st).trim());
    return out.every(p => /\p{L}{3}/u.test(p) && nameKnown(p)) ? out : null;
  }
  // v3.11 (list rules, gold 550 loss list 8 Dec): (6) a "." between names in small letters ("мая. сол.свинска мас", "oțet din alcool.
  // făină de hrean 5%. zahăr"): the reader took the comma for a dot. Only when every piece is a name known by itself.
  function dotLower(seg) {
    const s = String(seg), parts = []; let d = 0, st = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1);
      else if (ch === '.' && d === 0 && /^\s*\p{Ll}/u.test(s.slice(i + 1)) && /[\p{L})\]%*]$/u.test(s.slice(0, i))) { parts.push(s.slice(st, i).trim()); st = i + 1; }
    }
    if (!parts.length) return null;
    parts.push(s.slice(st).trim().replace(/\.$/, ''));
    const ok = p => /\p{L}{3}/u.test(p) && !TRACE_LINE.test(p) && !TRACE_START.test(p) && !CLASS_ONLY.test(p) && (strongName(p) || (nameKnown(p) && !SENTENCE_WORD.test(p)));
    return parts.every(ok) ? parts : null;
  }
  // (7) A name right after a closing bracket ("fettarmes Kakaopulver (0.2%) Glukose-Fruktose-Sirup", "emulsifier (soy lecithin) natural
  // vanilla flavouring"): the comma after the bracket was lost. Only when the rest is a name known by itself.
  function closeNames(seg) {
    const s = String(seg); let d = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ('([{'.includes(ch)) { d++; continue; }
      if (!')]}'.includes(ch)) continue;
      d = Math.max(0, d - 1);
      if (d || !/^\s+\p{L}/u.test(s.slice(i + 1))) continue;
      const a = s.slice(0, i + 1).trim(), b = s.slice(i + 1).trim();
      if (/[(\[]/.test(b) || PCT_AFTER_NO.test(pctWord(b)) || TRACE_LINE.test(b) || TRACE_START.test(b) || !/\p{L}{3}/u.test(a.replace(/\([^()]*\)|\[[^\]]*\]/g, ''))) return null;
      if (!nameKnown(a) || !(strongName(b) || gluedNames(b, strongName))) return null;
      return [a, b];
    }
    return null;
  }
  // (8) A bracket the reader read only half of ("Farbstoff Carotin)", "агент за обработка на брашно аскорбинова киселина)", "agent de
  // îngroșare gumă guar)"): the "(" goes after the class word (or a known name) before it.
  function halfBracket(seg) {
    const s = String(seg).trim();
    if (/[(\[]/.test(s) || !/^[^)\]]*\p{L}[^)\]]*[)\]]\s*\.?$/u.test(s)) return null;
    const close = s.match(/[)\]]\s*\.?$/)[0], body = s.slice(0, s.length - close.length).trim(), w = body.split(/\s+/);
    if (w.length < 2 || /[:：]/.test(body)) return null;
    for (let k = 1; k < w.length; k++) if (CLASS_ONLY.test(w.slice(0, k).join(' ').replace(/[:：]$/, '')) && /\p{L}{3}/u.test(w.slice(k).join(' '))) return [w.slice(0, k).join(' ').replace(/[:：]$/, '') + ' (' + w.slice(k).join(' ') + close.replace(/\s/g, '').replace(/\]/, ')')];
    for (let k = Math.min(4, w.length - 1); k >= 1; k--) { const a = w.slice(0, k).join(' '), b = w.slice(k).join(' '); if (/\p{L}{3}/u.test(b) && strongName(a) && nameKnown(b)) return [a + ' (' + b + close.replace(/\s/g, '').replace(/\]/, ')')]; }
    return null;
  }
  function splitMore(segs0) {
    const segs = []; let foot = false;
    segs0.forEach((g, i) => {
      const t = String(g).trim();
      if (foot) { if (TRACE_LINE.test(t) || TRACE_START.test(t)) foot = false; else return; }
      const ft = footTail(g);
      if (!ft) { segs.push(...splitMore1(g)); return; }
      if (ft.text) segs.push(...splitMore1(ft.text));
      if (ft.open) {
        const rest = []; for (const x of segs0.slice(i + 1)) { if (TRACE_LINE.test(x) || TRACE_START.test(String(x).trim())) break; rest.push(x); }
        foot = !rest.some(x => /\p{L}{3}/u.test(x) && nameKnown(x));
      }
    });
    return segs;
  }
  function splitMore1(seg) {
    for (const f of [dotNames, classColon, pctNames, starNames, dotLower, closeNames, halfBracket]) { const r = f(seg); if (r && r.length > 1) return r.flatMap(splitMore1); if (r && r.length === 1 && r[0] !== seg) return r; }
    return [seg];
  }
  // v3.11: words a scrap before a name may not be ("с захар" = with sugar)
  const JUNK_KEEP = /^(?:и|с|в|на|от|за|до|по|cu|de|la|în|in|si|și|şi|of|to|an|am|zu|e|y|a|i|u|et|en|og|ok|ei|öl)$/iu;
  // v3.11 (list rules, gold 550 loss list 8 Dec): the list's last name with label text after it and no dot between them ("Apfelfaser Vor
  // Wärme schützen und.", "mikrobieller Labaustauschstoff Ohne Gentechnik Bei max.", "Paprika Powder This multipack contains 6
  // servings"): the text goes. The longest known start is the name; the rest must read as a sentence (a sentence word first, a dot
  // after the name, or 3+ words with a capital first that are no names), never a "may contain" text or an allergen.
  const TAIL_WORD = /^(?:vor|ohne|bei|nach|geeignet|gekühlt|kühl|trocken|lagern|haltbar|mindestens|siehe|hergestellt|vertrieben|for|this|these|made|per|see|store|keep|best|use|suitable|serving|pack|product|once|refrigerate|a|se|din|pentru|produs|ambalat|при|след|да|се|произведено|съхранявайте|годен|най|опаковано|нетно)$/iu;
  function nameTail(seg) {
    const toks = []; let d = 0, cur = '';
    for (const ch of String(seg).trim()) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if (/\s/.test(ch) && d === 0) { if (cur) toks.push(cur); cur = ''; } else cur += ch; }
    if (cur) toks.push(cur);
    if (toks.length < 2 || d) return null;
    for (let k = toks.length - 1; k >= 1; k--) {
      const head = toks.slice(0, k).join(' ').replace(/[,;:]+$/, ''), tail = toks.slice(k), t = tail.join(' ');
      if (!/\p{L}{3}/u.test(head) || !nameKnown(head.replace(/\.$/, ''))) continue;
      if (/\d\s*%\.?$/.test(head)) return null;   // "Kakao: 70 % mindestens": the words after a percent say what it is
      if (TRACE_LINE.test(t) || TRACE_START.test(t) || nameKnown(t) || hasAllergen(t) || /\d\s*%/.test(t)) return null;
      const w0 = tail[0].replace(/[^\p{L}]/gu, '');
      const sent = TAIL_WORD.test(w0) || /\.$/.test(toks[k - 1]) || (tail.length >= 3 && /^\p{Lu}/u.test(tail[0]) && !strongName(tail[0]) && !strongName(tail.slice(0, 2).join(' ')));
      return sent ? head : null;
    }
    return null;
  }
  function repairNames(text) {
    if (!DBINFO || !text) return text;
    const head = (String(text).match(/^\s*(ingredients?|ingr[eé]dients?|inci|zutaten|inhaltsstoffe|bestandteile|съставки|състав|composition|összetevők|složení|zloženie|sestavine|ingrediente)\s*[:：]\s*/i) || [''])[0];     // the heading ("Ingredients:") stays as it is
    const segs0 = LCDB.splitIngredients(text), segs = splitMore(segs0), out = [], seenFix = new Set(segs.filter(g => nameKnown(g)).map(g => g.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')));   // v3.01: splitMore
    let si = -1, lastMain = segs.length - 1;
    while (lastMain > 0 && (TRACE_LINE.test(segs[lastMain]) || TRACE_START.test(String(segs[lastMain]).trim()))) lastMain--;   // v3.11
    for (let seg of segs) {
      si++;
      // v2.95 (study of 246 Open Food Facts photos, 6 Dec): a lone letter is no name ("S"); an icon read as a letter before a name
      // ("V Wasser", "D Dill") goes; the organic footnote that lost its dot goes ("Pfeffer** aus kontrolliert biologischem Anbau")
      if (/^\s*\p{L}\s*[.,]?\s*$/u.test(seg)) continue;
      const ic = seg.match(/^\s*\p{Lu}\s+(\p{L}[\s\S]*)$/u);
      if (ic && (!nameKnown(seg) || si === 0) && nameKnown(ic[1]) && !nameKnown(seg.trim().split(/\s+/)[0])) seg = ic[1];   // v3.01: the first name too
      // v3.11: one or two scraps of 1-2 letters before a name ("о захар", "BG о хомогенизирано", "EE Kokosraspel"): they go
      const lj = seg.match(/^\s*((?:\p{L}{1,2}\s+){1,2})(\p{L}{3}[\s\S]*)$/u);
      if (lj && !nameKnown(seg) && nameKnown(lj[2]) && lj[1].trim().split(/\s+/).every(w => !JUNK_KEEP.test(w) && !nameKnown(w))) seg = lj[2];
      const org = seg.replace(ORG_TAIL, '$1*');
      if (org !== seg && nameKnown(org)) seg = org;
      // v2.99: the list's last name with a short scrap after it ("Sonnenblumenöl cu", "Xanthan 100 a"): the scrap goes
      if (si === segs.length - 1 && /\p{L}{3}/u.test(seg) && !nameKnown(seg)) {
        let t2 = seg;
        while (/\s(?:\p{Ll}{1,2}|[^\p{L}\p{N}\s]{1,3}|\d{1,3})[.,]?\s*$/u.test(t2)) { t2 = t2.replace(/\s+\S+\s*$/, ''); if (nameKnown(t2)) { seg = t2; break; } }
      }
      // v2.99: two names with the comma lost, one of them an additive ("sugar citric acid", "salt anti-caking agent (E551)"): the
      // additive made the piece count as known, so it was never split
      if (/\p{L}{3}/u.test(seg) && !/[:：]/.test(seg) && hasAdditive(seg) && !LCDB.knownFood(seg) && !LCDB.foodExact(seg) && !LCDB.cosExact(seg)) {
        const g2 = gluedNames(seg, strongName); if (g2) { out.push(...g2); continue; }
      }
      // v2.81 (NOW Cat's Claw: "Hypromellose and Stearic Acid (vegetable source)"): the last two names joined by "and" are two
      // names - not "Mono- und Diglyceride" (a word cut with "-"), not one exact name ("sweet and sour sauce"), not traces
      const am = seg.match(/^(.*\p{L}{3}[^-\s]*)\s+(?:and|und|и|et|e|y|en|és)\s+(\p{L}.*)$/iu);
      if (am && !/-$/.test(am[1]) && nameKnown(am[2]) && !LCDB.foodExact(seg) && !LCDB.cosExact(seg) && !TRACE_LINE.test(seg) && !CONTACT_LINE.test(seg)) {
        out.push(am[1].trim(), am[2].trim()); continue;
      }
      if (!/\p{L}{3}/u.test(seg) || nameKnown(seg)) { out.push(seg); continue; }
      if (CONTACT_LINE.test(seg)) continue;                                 // v2.25: address, phone, web, e-mail: not an ingredient
      const gl = gluedNames(seg); if (gl) { out.push(...gl); continue; }   // v2.95
      const jc = joinCut(seg); if (jc) { out.push(jc); continue; }
      if (si >= lastMain) { const nt = nameTail(seg); if (nt) { out.push(nt); continue; } }   // v3.11
      // v2.25: running text with known names inside ("... Gefahr. SODIUM C14-16 OLEFIN SULFONATE. Enthält MENTHA ARVENSIS LEAF OIL ..."):
      // keep the names, drop the sentences. Not for a "may contain / traces" line: that keeps its words.
      const allergen = hasAllergen(seg) || hasAdditive(seg);
      const prose = SENTENCE_WORD.test(seg) && !withName(seg);             // v3.02: "Schokolade mit 12 % Kakao" is a name
      if (prose && !TRACE_LINE.test(seg) && !allergen) {
        const nm = LCDB.findNames(seg).filter(n => { const k = n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); if (seenFix.has(k)) return false; seenFix.add(k); return true; });
        if (nm.length) {
          // the words of the EU detergent rule stay as their own pieces ("anionische Tenside", "Duftstoffe"): they are not INCI names
          const nn = nrm(seg), keep = [];
          for (const [, re] of DET_TERMS) {
            if (re.source.startsWith('^')) continue;
            const m = nn.match(new RegExp(re.source, 'u'));
            if (!m) continue;
            let e = m.index + m[0].length; while (e < nn.length && /\S/.test(nn[e])) e++;
            keep.push(nn.slice(m.index, e));
          }
          if (/duftstoff/i.test(seg)) keep.push('Duftstoffe');
          out.push(...keep, ...nm); continue;
        }
      }
      if (prose && !KEEP_LINE.test(seg) && !allergen) continue;                         // a line of running text, not a name (never an allergen / traces line)
      let parts = null;
      try { parts = LCDB.findInside(seg); } catch (e) { parts = null; }
      if (!parts) { out.push(seg); continue; }
      for (const p of parts) {
        if (p.rest) { out.push(p.rest); continue; }
        const k = p.to.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        if (seenFix.has(k)) continue;
        seenFix.add(k); out.push(p.to);
      }
    }
    // A piece of a name that is already in the list ("YL GLYCOL" next to "Caprylyl Glycol") is no name of its own
    const kk = n => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const done = out.filter(n => nameKnown(n)).map(kk);
    const res = out.filter(n => nameKnown(n) || kk(n).length < 5 || !done.some(d => d.length > kk(n).length && d.includes(kk(n)))).map(innerGlued);   // v3.00
    if (res.length === segs0.length && res.every((n, i) => n === segs0[i])) return text;   // v3.01: segs0    // nothing to repair: the text stays exactly as read
    return head + res.join(', ');
  }
  // v2.32 (tablets, 25 Nov): "Всяка таблетка съдържа:" / "Each tablet contains:" only say what follows: they go.
  const DOSE_HEAD = /(?<!\p{L})(?:(?:всяка|една|1)\s+(?:филмирана\s+|ефервесцентна\s+|дъвчаща\s+)?(?:таблетка|капсула|саше|доза|ампула|дражета?)\s+съдържа|(?:each|one|1|every)\s+(?:film-coated\s+|effervescent\s+|chewable\s+)?(?:tablet|capsule|sachet|dose|softgel|lozenge|ampoule)\s+contains?|(?:1|eine|je|jede)\s+(?:Film|Brause|Kau)?(?:tablette|kapsel|dosis|ampulle)\s+enth(?:ä|a)lt)\s*[:：]\s*/giu;
  // "… пшенично нишесте и др." / "… etc.": the list ends there, what follows is other text ("Регистрационен No …").
  // Only outside brackets ("Gewürze (Pfeffer, Senf etc.), Salz" goes on).
  const LIST_END = /(?<!\p{L})(?:и\s+др|и\s+други|etc|usw|and\s+others|und\s+andere)\s*\./giu;
  const LIST_END_NODOT = /(?<!\p{L})[иИ]\s+(?:др|ДР)(?=\s+\p{Lu})/gu;   // v2.33: "и др Регистрационен…": the reader lost the dot, a new sentence follows
  // v2.38 (Луканка report 27 Nov): after the list the reader also took the nutrition table ("Мазнини: 30,7 g, …") and the label
  // text ("при съхранение …", "най-добър до", "Произведено от", "Нетно количество"). They end the list. A nutrient with an amount
  // counts only when 2 different nutrients follow (a table), so "сол 1,5 г на 100 г" in a list stays. A heading alone is enough.
  const NUTRIENT = /(?<!\p{L})(енергийна\s+стойност|енергия|мазнини|наситени(?:\s+мастни\s+киселини)?|въглехидрати|захари|влакнини|белт[ъь]ци|протеини|сол|energie|energy|brennwert|fett|fat|ges[äa]ttigte(?:\s+fetts[äa]uren)?|saturates|kohlenhydrate|carbohydrates?|zucker|sugars|ballaststoffe|fibre|fiber|eiwei(?:ß|ss)|protein|salz|salt|valoare\s+energetic[ăa]|gr[ăa]simi|glucide|zaharuri|proteine|sare|energia|energetick[áa]\s+hodnota|tuky|sacharidy|b[ií]lkoviny|bielkoviny|s[ůu]l|so[ľl]|t[łl]uszcz|w[ęe]glowodany|bia[łl]ko|s[óo]l|masti|ugljikohidrati|bjelan[čc]evine|ma[šs][čc]obe|ogljikovi\s+hidrati|beljakovine|grassi|carboidrati|zuccheri|sale|zs[íi]r|sz[ée]nhidr[áa]t|feh[ée]rje|s[óo]|cukrok)\s*[:：]?\s*(?:<\s*)?\d+(?:[.,]\d+)?\s*(?:g|г|д|gr|kj|kcal|кдж|ккал|mg|мг)(?!\p{L})/giu;
  const LABEL_END = /(?<!\p{L})(?:(?:средни\s+)?хранителн[аи]\s+сто[йи]ност|енерги[йи]на\s+сто[йи]ност|консумира[йи]те|условие\s+(?:на|за)\s+съхранение|условия\s+за\s+съхранение|референтни\s+количества|с\s+масленост|независимо\s+от\s+многократн|произход\s*[:\-–]?\s*(?:ес|българия|гърция|румъния|турция|италия|германия|полша)(?!\p{L})|хранителна\s+информация|n[äa]hrwert(?:e|angaben|information)?|nutrition(?:al)?\s+(?:information|facts|declaration|values?)|valori\s+nutri[tțţ]ionale|най-добър\s+до|годен\s+до|да\s+се\s+консумира\s+до|срок\s+на\s+годност|mindestens\s+haltbar|zu\s+verbrauchen\s+bis|best\s+before|use\s+by|a\s+se\s+consuma|при\s+с[ъь]хранение|да\s*се\s*с[ъь]хранява|с[ъь]хранява[йи]те|съхранява\s+се|условия\s+на\s+съхранение|k[üu]hl\s+(?:und\s+trocken\s+)?lagern|trocken\s+(?:und\s+[^.,]{0,30}?)?lagern|vor\s+w[äa]rme\s+gesch[üu]tzt|origine\s+(?:del|della|dei|delle|degli)\s|paese\s+d['’]origine|herkunft\s+(?:der|des|von)\s|herkunftsland|ursprungsland|country\s+of\s+origin|origin\s+of\s+the\s|страна\s+на\s+произход|store\s+(?:in|at|below|cool)|keep\s+refrigerated|a\s+se\s+p[ăa]stra|произведено\s+(?:от|в|за)|производител|hergestellt|hersteller|produced\s+(?:by|for|in)|manufactured\s+(?:by|for)|produs\s+de|produc[ăa]tor|партида|нетно\s+(?:количество|тегло)|nettof[üu]llmenge|net\s+(?:weight|quantity)|неотворен|след\s+отваряне|nach\s+dem\s+[öo]ffnen|after\s+opening|опаковано\s+в\s+защитна|unter\s+schutzatmosph[äa]re|packaged\s+in\s+a\s+protective|ungeöffnet|ungeoffnet|enth(?:ä|a)lt\s+von\s+natur\s+aus|f(?:ü|u)r\s+vegetarier|suitable\s+for\s+(?:vegetarians|vegans)|gesamtfettgehalt|fruchtgehalt|zubereitung\s*:|kochzeit|serving\s+suggestion|once\s+opened|nach\s+anbruch|allerg(?:y|en)\s+advice|allergy\s+information|dietary\s+advice|for\s+allergens|nutrition(?:al)?\s+inform|cooking\s+instructions|pre\s?[pv]aration\s+instructions|made\s+(?:using|in\s+(?:the\s+)?(?:uk|eu|china|germany|ireland|italy|a\s+shared|a\s+factory|a\s+facility))|not\s+suitable\s+for|verwendung\s*:|(?:ge)?[öo]ffnet\s+(?:unter|bei|gek[üu]hlt)|allergens?\s+in\s+bold|see\s+ingredients\s+in|t[áa]p[ée]rt[ée]k|[áa]tlagos\s+t[áa]p|felbont[áa]s\s+(?:el[őöo]tt|ut[áa]n)|t[áa]rol(?:ja|juk|and[óo]|[áa]s)|min[őöo]s[ée]g[ée]t\s+meg[őöo]rzi|forgalmazza|gy[áa]rtja|gy[áa]rt[óo](?!\p{L})|fenilalani|v[ýy][žz]ivov[ée]\s+[úu]daje|pr[ůu]m[ěe]rn[ée]\s+v[ýy][žz]ivov|energetick[áa]\s+hodnota|skladujte|skladovat|uchov[áa]v[ae]jte|minim[áa]ln[íi]\s+trvanlivos|spot[řr]?ebujte\s+do|vyrobeno\s+(?:pro|v)\s|vyroben[ée]\s+(?:pre|v)\s|v[ýy]robc[ea](?!\p{L})|distrib[úu]tor(?!\p{L})|po\s+otev[řr]en[íi]|po\s+otvoren[íi]|konzumujte\s+s\s+mierou|[čc]ist[áa]\s+hmotnos|warto[śs][ćc]\s+od[żz]ywcz|przechowywa[ćc]|przechowywanie|nale[żzž]y\s+spo[żzž]y[ćc]|najlepiej\s+spo[żzž]y[ćc]|po\s+otwarciu|wyprodukowano|masa\s+netto|zawarto[śs][ćc]\s+netto|wstrz[ąa]sn[ąa][ćc]|producent\s*[:：]|hranjiva\s+vrijednost|prosje[čc]na\s+hranjiva|energetska\s+vrijednost|[čc]uvati\s|najbolje\s+upotrijebiti|upotrijebiti\s+do|otvoren[io]?\s+proizvod|proizvo[đd]a[čc]|uvoznik|zemlja\s+(?:podrijetla|porijekla)|neto\s+koli[čc]ina|proizvedeno\s+(?:za|u|v)\s|hranilna\s+vrednost|povpre[čc]na\s+hranilna|energijska\s+vrednost|hraniti\s|shranjevati|uporabno\s+najmanj|porabiti\s+do|(?:ne)?odprt\s+izdelek|po\s+odprtju|proizvajalec|pakirano\s+v\s|dr[žz]ava\s+porekla|dichiarazione\s+nutrizionale|valori\s+(?:nutrizionali|medi)|conservare\s|da\s+consumarsi|consumare\s+(?:entro|preferibilmente)|dopo\s+l['’]apertura|una\s+volta\s+aperto|prodotto\s+(?:da|e\s+confezionato|in)\s|confezionato\s+(?:da|in|per)\s|peso\s+netto|stabilimento\s+di|informaci[óo]n\s+nutricional|cons[ée]rvese|conservar\s+(?:en|entre)|consumir\s+preferentemente|fecha\s+de\s+caducidad|una\s+vez\s+abierto|informations?\s+nutritionnelles?|valeurs\s+nutritionnelles|[àa]\s+conserver|[àa]\s+consommer\s+de\s+pr[ée]f[ée]rence|apr[èe]s\s+ouverture|fabriqu[ée]\s+(?:par|en|pour)\s|poids\s+net)/giu;
  // v2.97 (Bulgarian study 6 Dec: "краве масло с масленост … условие на съхранение", "млечен протеин произход ЕС"): a list of one or
  // two names had no end, because a label end needs 3 names before it. These Bulgarian label words end even a short list.
  const STRONG_END = /(?<!\p{L})(?:с\s+масленост|хранителн[аи]\s+сто[йи]ност|енерги[йи]на\s+сто[йи]ност|услови[ея]\s+(?:на|за)\s+с[ъь]хранение|най-добър\s+до|да\s*се\s*с[ъь]хранява|произход\s*[:\-–]?\s*ес(?!\p{L})|allerg(?:y|en)\s+advice|allergy\s+information|dietary\s+advice|for\s+allergens|nutrition(?:al)?\s+inform|cooking\s+instructions|pre\s?[pv]aration\s+instructions)/giu;
  const MAKER_END = /^(?:manufactured\s+(?:by|for)|produced\s+(?:by|for)|distributed\s+by|hergestellt\s+(?:von|f[üu]r|durch)|произведено\s+(?:от|за)|производител)/iu;
  // v3.16 (gold 551-585): the same for the new languages, but only at the start of a sentence
  const STRONG_END2 = /(?<!\p{L})(?:t[áa]p[ée]rt[ée]k|[áa]tlagos\s+t[áa]p|felbont[áa]s|t[áa]rol|fenilalani|gy[üu]m[öo]lcstartalom|v[ýy][žz]ivov[ée]\s+[úu]daje|skladujte|uchov[áa]v|spot[řr]?ebujte|minim[áa]ln[íi]\s+trvanliv|konzumujte|warto[śs][ćc]\s+od[żz]ywcz|nale[żzž]y\s+spo|najlepiej\s+spo|przechowywa[ćc]|wstrz[ąa]sn|zawiera\s+aktywn|hranjiva\s+vrijednost|[čc]uvati\s|najbolje\s+upotrijebiti|otvoren[io]?\s+proizvod|sadr[žz]i\s+najmanje|hranilna\s+vrednost|hraniti\s|uporabno\s+najmanj|(?:ne)?odprt\s+izdelek|vsebuje\s+najmanj|dichiarazione\s+nutrizionale|valori\s+(?:nutrizionali|medi)|conservare\s|da\s+consumarsi|una\s+volta\s+aperto)/giu;
  function labelTailAt(b) {
    const depthOk = i => { const before = b.slice(0, i); return (before.match(/[(\[]/g) || []).length <= (before.match(/[)\]]/g) || []).length; };
    const enough = i => (b.slice(0, i).match(/[,;]/g) || []).length >= 2;            // at least 3 names before it
    let at = -1;
    const nut = [...b.matchAll(NUTRIENT)];
    for (let k = 0; k < nut.length && at < 0; k++) {
      const kinds = new Set(nut.slice(k).map(m => m[1].toLowerCase().split(/\s+/)[0]));
      if (kinds.size >= 3 && depthOk(nut[k].index) && enough(nut[k].index)) at = nut[k].index;
    }
    for (const m of b.matchAll(LABEL_END)) {
      if (at >= 0 && m.index >= at) break;
      // v2.81 (NOW Cat's Claw: "… and Stearic Acid (vegetable source). Manufactured by NOW FOODS, 395 S …"): a maker sentence
      // ends even a short list, when it starts a new sentence
      const maker = MAKER_END.test(b.slice(m.index, m.index + 40)) && /[.!]\s*$/.test(b.slice(0, m.index)) && /\p{L}{3}/u.test(b.slice(0, m.index));
      if (depthOk(m.index) && (enough(m.index) || maker)) { at = m.index; break; }
    }
    if (at < 0) for (const m of b.matchAll(STRONG_END)) if (depthOk(m.index) && /\p{L}{3}/u.test(b.slice(0, m.index))) { at = m.index; break; }   // v2.97
    if (at < 0) for (const m of b.matchAll(STRONG_END2)) if (depthOk(m.index) && /[.!]\s*$/.test(b.slice(0, m.index)) && /\p{L}{3}/u.test(b.slice(0, m.index))) { at = m.index; break; }   // v3.16
    return at;
  }
  // v2.99 (reader plan 3a): a bracket the reader never closed ("Wheat Flour [with Calcium, …", "gegart (54 %) (Trinkwasser, …") hid every
  // label end after it and held the rest of the list as one name: it does not count for the depth, and it closes at the end of the
  // list (before a "may contain" sentence)
  function openAt(b) { const st = []; for (let i = 0; i < b.length; i++) { const ch = b[i]; if (ch === '(' || ch === '[') st.push(i); else if ((ch === ')' || ch === ']') && st.length) st.pop(); } return st; }
  function cutLabelTail(b0) {
    const op = openAt(b0);
    if (!op.length) return cutLabelTail1(b0);
    let b = b0;
    for (const i of op) b = b.slice(0, i) + (b[i] === '(' ? '\uE000' : '\uE001') + b.slice(i + 1);
    let r = cutLabelTail1(b);
    const ph = [...r].filter(c => c === '\uE000' || c === '\uE001');
    if (!ph.length) return r;
    const p = Math.max(r.lastIndexOf('\uE000'), r.lastIndexOf('\uE001')), cl = ph.reverse().map(c => (c === '\uE000' ? ')' : ']')).join('');
    let ins = -1;
    for (const m of r.slice(p).matchAll(/[.!]\s+/g)) if (TRACE_START.test(r.slice(p + m.index + m[0].length))) { ins = p + m.index; break; }
    if (ins < 0) ins = r.length - (r.match(/[\s.,;]*$/) || [''])[0].length;
    r = r.slice(0, ins) + cl + r.slice(ins);
    return r.replace(/\uE000/g, '(').replace(/\uE001/g, '[');
  }
  function cutLabelTail1(b) {
    const at = labelTailAt(b);
    if (at < 0) return b;
    const head = b.slice(0, at).replace(/[\s,;:.\-–]+$/, ''), tail = b.slice(at);
    // a "may contain" sentence after the cut stays (allergen traces must never be lost)
    const tr = tail.split(/(?<=[.!?])\s+/).filter(x => TRACE_LINE.test(x) && !TRACE_LINE.test(head));
    return head + '.' + (tr.length ? ' ' + tr.join(' ').trim() : '');
  }
  function finishList(s) {
    const st = (s.match(HEAD_RE) || [''])[0], body = s.slice(s.indexOf(st) + st.length);
    if (!st) return s;
    let b = body.replace(DOSE_HEAD, '');
    // a second heading of the same language inside the list ("Помощни вещества:") starts the next names: a comma
    b = b.replace(new RegExp('(?:(?<!\\p{L})(?:other|inactive|further|weitere|sonstige|andere|други)\\s+)?' + HEAD_RE.source, 'giu'), ', ').replace(/^\s*,\s*/, '').replace(/\s*,\s*,\s*/g, ', ').replace(/\s+,\s*/g, ', ');
    for (const m of [...b.matchAll(LIST_END), ...b.matchAll(LIST_END_NODOT)].sort((x, y) => x.index - y.index)) {
      const before = b.slice(0, m.index);
      if ((before.match(/[(\[]/g) || []).length > (before.match(/[)\]]/g) || []).length) continue;
      b = before.replace(/[\s,;]+$/, ''); break;
    }
    b = cutLabelTail(b);   // v2.38: nutrition table and label text after the list
    return s.slice(0, s.indexOf(st) + st.length) + (/\s$/.test(st) ? '' : ' ') + b.trim();
  }
  // v2.76 (Spezi Zero: "Süßungs- mittel"): a word cut at the line end is joined, also when the line break became a space;
  // not before "and / or" words ("Mono- und Diglyceride", "Zitronen- und Limettenaromen")
  const HYPH_CONJ = /^(?:und|oder|bzw|sowie|u|and|or|et|ou|e|o|y|i|a|és|vagy|en|of|og|och|eller|in|ali|ili|lub|oraz|albo|nebo|și|si|sau|и|или|ή|και)(?!\p{L})/iu;
  const joinHyphens = s => s.replace(/(\p{L})[-‐‑–]\s+(?=\p{Ll})/gu, (m, a, i, all) => (HYPH_CONJ.test(all.slice(i + m.length)) ? m : a));
  // v2.76 (Rauch orange juice): no "Ingredients:" heading, but blocks per country ("(A)(D)(CH) 100% Orangensaft aus
  // Orangensaftkonzentrat. Geöffnet gekühlt 3 Tage haltbar. (I) 100% Succo di arancia …"): a one-ingredient product. The
  // block (English first, then Bulgarian, else the first one) gives its first sentence = the product = its ingredient.
  const CC_RE = /(?:\((?:A|D|CH|I|F|E|H|P|B|L|NL|GB|UK|IE|BG|RO|PL|CZ|SK|SLO|SI|HR|SRB|MNE|BIH|MK|GR|DK|S|N|FIN|EST|LV|LT|TR|UA)\)\s*)+/g;
  function countryBlock(s) {
    const m = [...String(s).matchAll(CC_RE)];
    if (m.length < 2) return null;
    const blocks = m.map((x, i) => ({ codes: x[0].match(/[A-Z]+/g), text: s.slice(x.index + x[0].length, i + 1 < m.length ? m[i + 1].index : undefined).trim() }));
    const rk = b => (b.codes.some(c => c === 'GB' || c === 'UK' || c === 'IE') ? 0 : b.codes.includes('BG') ? 1 : 2);
    const b = blocks.slice().sort((x, y) => rk(x) - rk(y))[0];
    const first = (b.text.match(/^(.+?[\p{L})%])\.(?:\s|$)/u) || [])[1];
    return first && !first.includes(',') && first.split(/\s+/).length <= 8 && /\p{L}{4}/u.test(first) ? first : null;
  }
  // v2.79 (Vitale, egg spread): a comma the reader lost at a line end or after a percent: "SALE\nCAROTE" (two known names),
  // "(96,4%)\nOLIO EXTRA…" (a bracket closes the line), "gekocht 43% Wasser" (a known name after "43%"). Not inside brackets,
  // not before "and / or" words.
  const TRACE_START = /^(?:kann\s|may\s+contain|may\s+also\s+contain|enth(?:ä|a)lt\s+spuren|spuren\s|може\s+да\s+с[ъь]държа|с[ъь]държа\s+следи|peut\s+contenir|pu(?:ò|o)\s+contenere|m\S{1,2}[žz]e\s+obsahova|mo\S{1,2}e\s+(?:sadr|zawiera)|lahko\s+vsebuje|nyomokban|puede\s+contener)/iu;
  // v2.94 (Spar Carbonara "19 % Teigwaren (Hartweizengriess)\n10 % Schlagobers"): a list that puts the percent BEFORE the name
  const pctFirst = s => (s.match(/(?:^|[,;:(]\s*)\d{1,3}(?:[.,]\d+)?\s?%\s+\p{L}/gu) || []).length > (s.match(/\p{L}\)?\s\d{1,3}(?:[.,]\d+)?\s?%\s*[,;)]/gu) || []).length;
  function lineCommas(s) {
    const gap = /[ \t]*\n[ \t]*|(?<=\d\s?%)[ \t]+(?=\p{Lu})/gu;
    let out = '', last = 0, first = null;
    for (const m of s.matchAll(gap)) {
      const before = s.slice(0, m.index), after = s.slice(m.index + m[0].length);
      let comma = false, lead = -1;
      if ((before.match(/[(\[]/g) || []).length <= (before.match(/[)\]]/g) || []).length && /\p{L}/u.test(after[0] || '') && !HYPH_CONJ.test(after)) {
        const prev = before.slice(Math.max(before.lastIndexOf(','), before.lastIndexOf(';'), before.lastIndexOf(':'), before.lastIndexOf('(')) + 1).trim();
        const next = (after.match(/^[^,;:()\n]*/) || [''])[0].trim();
        if (/\)$/.test(before.trimEnd())) comma = /\n/.test(m[0]);
        else if (/%$/.test(before.trimEnd())) {
          comma = /\p{L}/u.test(prev.replace(/\d[\d.,\s]*%$/, '')) && nameKnown(next);   // "gekocht 43%", not "Wasser, 5%"
          // v3.05: not "Schokolade 12 % Kakao", "Schokolade mit 12 % Kakao", "Kekse mit 12 % Schokolade" (as pctNames); still
          // "Haselnüsse 13 % Kakao 7 %"
          if (comma && ((PCT_AFTER_NO.test(pctWord(next)) && !/\d\s?%/.test(next)) || PCT_BEFORE_NO.test((before.replace(/\s*\d{1,3}(?:[.,]\d+)?\s?%\s*$/, '').match(/(\S+)\s*$/) || ['', ''])[1].replace(/[*'’]+$/, '')))) comma = false;
          // after a bracket in a percent-first list the percent belongs to the next name: the comma goes before it
          const num = before.match(/\d{1,3}(?:[.,]\d+)?\s?%\s*$/);
          if (comma && num && /[)\]]\s*$/.test(before.slice(0, num.index)) && (first === null ? (first = pctFirst(s)) : first)) lead = num.index;
        } else comma = prev.replace(/[^\p{L}]/gu, '').length >= 3 && next.replace(/[^\p{L}]/gu, '').length >= 3 && nameKnown(prev) && nameKnown(next) && !LCDB.knownFood(prev + ' ' + next);
      }
      // v2.80 (HOLIE'S: "… Extrakte\nKann Gerste, … enthalten"): a "may contain" line is its own sentence
      const dot = /\n/.test(m[0]) && TRACE_START.test(after) && !/[.,;:]$/.test(before.trimEnd());
      if (lead >= last) { out += before.slice(last, lead).trimEnd() + ', ' + before.slice(lead).trim() + ' '; last = m.index + m[0].length; }
      else if (comma || dot) { out += before.slice(last) + (dot ? '. ' : ', '); last = m.index + m[0].length; }
    }
    return last ? out + s.slice(last) : s;
  }
  // v2.80 (HOLIE'S muesli, 3 Dec): a list printed as a table: the names one under the other, the percentages in their own
  // column. The reader gives all names, then all percentages. Same count: each name gets its percentage. Else the names get
  // commas and a loose run of 3+ percentages goes. Only right after a heading ("ZUTATEN:"); never nutrition rows.
  const PCT_LINE = /^\s*\d{1,3}(?:[.,]\d{1,2})?\s?%\s*$/;
  const NUTRI_WORD = /^(?:energie|energy|brennwert|fett|fat|kohlenhydrate|carbohydrates?|zucker|sugars?|eiwei(?:ß|ss)|protein|salz|salt|ballaststoffe|fibre|fiber|davon|of\s+which|енергия|мазнини|въглехидрати|захари|белтъци|сол)$/iu;
  function tableZip(s) {
    const L = String(s).split('\n');
    const item = x => { const v = x.trim(); return v.length >= 3 && v.length <= 40 && /^\p{L}/u.test(v) && !/[,;:.()\[\]]/.test(v) && v.split(/\s+/).length <= 4 && !NUTRI_WORD.test(v); };
    const headEnd = x => { HEAD_RE.lastIndex = 0; const m = [...String(x).matchAll(HEAD_RE)].pop(); return m && !x.slice(m.index + m[0].length).trim() ? m : null; };
    let changed = false;
    for (let i = 1; i < L.length; i++) {
      if (!headEnd(L[i - 1]) || !item(L[i])) continue;
      let j = i; while (j < L.length && item(L[j])) j++;
      const names = L.slice(i, j).map(x => x.trim());
      if (names.length < 3 || names.filter(nameKnown).length * 2 < names.length) continue;
      let k = j; while (k < L.length && !L[k].trim()) k++;
      let m = k; while (m < L.length && PCT_LINE.test(L[m])) m++;
      const pc = L.slice(k, m).map(x => x.trim().replace(/\s+%/, '%'));
      const row = (pc.length === names.length ? names.map((x, q) => x + ' ' + pc[q]) : names).join(', ');
      const end = pc.length === names.length || pc.length >= 3 ? m : j;
      const more = end < L.length && /^\s*\p{L}/u.test(L[end]) && !TRACE_LINE.test(L[end]);
      L.splice(i, end - i, row + (more ? ',' : ''));
      changed = true;
    }
    return changed ? L.join('\n') : s;
  }
  // v2.80 (SPAR bread: "RUG\nGENMEHL", "WE\nIZENGLUTEN"): a word of big letters cut at the line end without a hyphen. Joined
  // when the short piece is no word and the joined word is a food name, or 1 letter away from one (fixed by capsFix).
  // What the reader does to a word of big letters: it loses 1 letter inside the word, or reads a letter as one of the same
  // shape (O/U, U/V, I/L …). Never a lost last letter ("ACESULFAM" is no "ACESULFAMO") and no other swap ("CHLORIDE" stays).
  const SAME_CAPS = new Set(['ou', 'uv', 'od', 'oq', 'il', 'ij', 'it', 'ef', 'cg', 'pr', 'nh', 'mn', 'kx', 'oc']);
  const ocrNear = (a, b) => {
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    if (b.length === a.length + 1) return i < a.length && a.slice(i) === b.slice(i + 1);
    return b.length === a.length && i < a.length && a.slice(i + 1) === b.slice(i + 1) && SAME_CAPS.has([a[i], b[i]].sort().join(''));
  };
  function capsNear(w) {
    const lw = w.toLowerCase(), c = LCDB.closestFood(w, 4).filter(x => /^\p{L}+$/u.test(x) && ocrNear(lw, x));   // one word: no space, no hyphen
    return c.length === 1 ? c[0] : null;
  }
  function capJoin(s) {
    return s.replace(/(?<!\p{L})(\p{Lu}{2,4})[ \t]*\n[ \t]*(\p{Lu}{3,})(?!\p{L})/gu, (m, a, b) => {
      const w = a + b;
      if (w.length < 8 || LCDB.foodExact(a) || LCDB.foodExact(b) || LCDB.cosExact(a)) return m;
      return LCDB.foodExact(w) || capsNear(w) ? w : m;
    });
  }
  // v2.80: a food word in big letters with 1 letter wrong or lost ("WEZENGLUTEN", "RUGGENMEHL"): the one close food name. Only
  // in German lists (they mark the allergens in big letters, so this word matters). Not for an exact food or cosmetic name.
  function capsFix(s) {
    HEAD_RE.lastIndex = 0;
    const h = HEAD_RE.exec(s); HEAD_RE.lastIndex = 0;
    if (!h || headLang(h[1]) !== 'de') return s;   // German lists write the allergens in big letters
    return s.replace(/(?<![\p{L}\p{N}])\p{Lu}{8,}(?![\p{L}\p{N}])/gu, w => {
      if (LCDB.foodExact(w) || LCDB.cosExact(w)) return w;
      const c = capsNear(w);
      return c ? c.toUpperCase() : w;
    });
  }
  // v2.94: the reader text as one line (joined words, commas, marks), before the list is cut out
  // v2.97 (study of 48 Bulgarian Open Food Facts photos, 6 Dec: "тип 650 (произход: България\nагент за обработка …"): a bracket the
  // reader never closes held the rest of the list as one name, and the list end after it was not found. Only when no closing
  // bracket follows anywhere and more lines follow: it closes at the end of its line (not after a short word or a comma: "(lecitina di").
  function closeOpen(t) {
    const st = [];
    for (let i = 0; i < t.length; i++) { if (t[i] === '(' || t[i] === '[') st.push(i); else if ((t[i] === ')' || t[i] === ']') && st.length) st.pop(); }
    let out = t;
    for (const i of st.reverse()) {
      const e = out.indexOf('\n', i);
      if (e < 0 || /[)\]]/.test(out.slice(i + 1)) || !/\p{L}{3}/u.test(out.slice(i, e)) || !/\p{L}{3}/u.test(out.slice(e))) continue;
      if (/(?:^|[\s(\[])\p{L}{1,3}\s*$|[-‐,;:]\s*$/u.test(out.slice(i, e))) continue;   // "(lecitina di\nsoia": the bracket goes on in the next line
      out = out.slice(0, e) + (out[i] === '[' ? ']' : ')') + out.slice(e);
    }
    return out;
  }
  // v2.99 (reader plan 3a, 6 Dec: the gold loss table): a heading printed without its colon ("INGREDIENTS⏎Wheat Flour", "Ingredients Whole
  // Milk.", "OUR INGREDIENTS..", "Съставки;", "… риган. Съставки. Пшенично брашно") gets one: alone on its line, or with a capital at the
  // start of a line or a sentence and a name after it. Not in running text ("see ingredients in bold", "Минерален състав").
  const HEAD_LINE = new RegExp('(^|\\n|[.!]\\s*)([ \\t]*(?:[^\\p{L}\\n]{1,2}[ \\t]+)?(?:(?:our|my|unsere|наши)\\s+)?)(' + Object.values(HEADS).join('|') + ')((?:\\s*\\/\\s*\\p{L}+)*)(?:[ \\t]*\\.{1,3}|[ \\t]*;)?(?=[ \\t]*(\\n|[ \\t]+\\S))', 'giu');
  const HEAD_NEXT_NO = /^(?:aus|from|of|in|made|and|und|&|и|от|с|with|see|listed|are|is|list|are|для)$/iu;
  // v3.16 (gold 581, Italian chocolate in 4 languages): "Ingredienti - Pasta di cacao", "Ingredients - Cocoa mass": a heading with a capital
  // and a dash between spaces is a heading with a colon, also inside a line
  const HEAD_DASH = new RegExp('(?<!\\p{L})(' + Object.values(HEADS).join('|') + ')[ \\t]+[-–][ \\t]+(?=\\p{L})', 'giu');
  function headColon(t) {
    t = String(t).replace(HEAD_DASH, (m, w) => (/^\p{Lu}/u.test(w) ? w + ': ' : m));
    return String(t).replace(HEAD_LINE, function (m, pre, lead, w, more, nl) {
      const at = arguments[arguments.length - 2], all = arguments[arguments.length - 1], after = all.slice(at + m.length);
      if (/^\s*[:：]/.test(after)) return m;
      if (nl !== '\n') {
        if (!/^\p{Lu}/u.test(w) || /^[ \t]*[^\n,.;:()]{1,30}[:：]/u.test(after)) return m;   // "Zutaten Teig:" is a heading of its own
        const nx = after.trim().split(/\s+/)[0] || '';
        if (HEAD_NEXT_NO.test(nx) || /^[(\[&\/]/.test(nx)) return m;
      }
      return pre + lead + w + more + ':';
    });
  }
  function ocrFlat(text) {
    // v2.97: Latin letters of the same shape inside Cyrillic words and the other way round (LCDB.fixScript, photo rules)
    const t0 = String(text || '').replace(/[­]/g, ''), t1 = closeOpen(LCDB.fixScript ? LCDB.fixScript(headColon(t0), true) : headColon(t0));
    let s = lineCommas(capJoin(tableZip(joinHyphens(t1))));
    // v2.79 (egg spread "SENF-\nKORN"): a word of big letters cut at the line end is joined too
    s = s.replace(/(\p{Lu}{2})[-‐‑–][ \t]*\n[ \t]*(?=\p{Lu}{2})/gu, (m, a, i, all) => (HYPH_CONJ.test(all.slice(i + m.length)) ? m : a));
    s = s.replace(/(\d\s?)(?:[тm][дg]|мд)(?!\p{L})/gu, '$1mg');   // v2.33: the reader reads "mg" as "тд" / "тg" after a number
    s = LCDB.splitGlued(s);   // v2.33: "лактозамонохидрат" -> "лактоза монохидрат" (Cyrillic words the reader glued together)
    // Lists with dots between the names ("AQUA · GLYCERIN"): the reader turns the dots into - : » ° and so on.
    // When there are almost no commas but many such marks between words, they become commas (also at line ends).
    const sepMode = (s.match(/,/g) || []).length < 3 && (s.match(new RegExp('\\s' + SEP + '\\s', 'g')) || []).length >= 3;
    if (sepMode) {
      s = s.replace(/(\p{L}+)[-*~]\s*\n\s*(\p{Lu})/gu, (m, a, b) => (INCI_END.test(a) ? a + ', ' + b : a + b));   // ISO-\nPROPYL -> ISOPROPYL
      s = s.replace(new RegExp('\\s' + SEP + '\\s*\\n\\s*', 'g'), ', ').replace(new RegExp('\\n\\s*' + SEP + '\\s*', 'g'), ', ');
      s = s.replace(new RegExp('\\s' + SEP + '(?=\\s)', 'g'), ',');
      s = splitKnown(s.replace(/\s*\n\s*/g, ' '));
    }
    s = s.replace(/\s*\n\s*/g, ' ').replace(/[|_]{1,}/g, ' ').replace(/\s{2,}/g, ' ').replace(/\s+,/g, ',').replace(/,(?=\p{L})/gu, ', ').trim();   // v2.79: "OLIVA,ZUCCHERO" -> "OLIVA, ZUCCHERO"
    s = capsFix(s);
    // v2.80 (HOLIE'S: "Kann Gerste, Roggen, Milch. Mandeln, … Paranüsse., Pekannüsse … enthalten"): a dot the reader put inside
    // a German "may contain" list is a comma (before a known name), so the whole sentence stays "traces"
    s = s.replace(/(?<!\p{L})(kann\s)([^;]{0,300}?)(?=(?<!\p{L})enthalten(?!\p{L}))/giu, (m, a, b) => ((b.match(/,/g) || []).length < 2 ? m
      : a + b.replace(/\.\s*,/g, ',').replace(/\.(?=\s+(\p{Lu}[\p{L}-]+))/gu, (d, w) => (nameKnown(w) ? ',' : d))));
    return s;
  }
  // v2.97 (research 6 Dec, "alphabet blocks"): a list in one alphabet holds no words of the other one. Labels with two columns mix
  // the nutrition table or the other language into the list, line by line ("Съставки: пшенично Nutrition брашно", "Wheat 2.60
  // семе 2,6%"). When 70 % or more of the list's letters are Cyrillic, a Latin word goes unless the reader's word list knows it
  // ("Lactobacillus bulgaricus", "Salvia hispanica") or it is a short code in capitals (UHT, BIO); when 70 % or more are Latin,
  // every Cyrillic word goes. A Bulgarian heading over Latin INCI names stays as it is (the names are the list).
  function oneScript(s) {
    const hm = s.match(new RegExp(HEAD_RE.source, 'iu')), at = hm ? hm.index + hm[0].length : 0, body = s.slice(at);
    let c = 0, l = 0; for (const ch of body) { if (IS_CYR.test(ch)) c++; else if (IS_LAT.test(ch)) l++; }
    if (c + l < 20) return s;
    const cyr = c >= 0.7 * (c + l), lat = l >= 0.7 * (c + l);
    if (!cyr && !lat) return s;
    let n = 0;
    const out = body.replace(/\p{L}+/gu, w => {
      let wc = 0, wl = 0; for (const ch of w) { if (IS_CYR.test(ch)) wc++; else if (IS_LAT.test(ch)) wl++; }
      if (lat && wc > wl && w.length >= 2) { n++; return ''; }
      if (cyr && wl > wc && w.length >= 3 && LEXLAT && !LEXLAT.has(LCDB.norm(w)) && !/^\p{Lu}{2,4}$/u.test(w)) { n++; return ''; }
      return w;
    });
    if (!n) return s;
    const tidy = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,;:.)\]])/g, '$1').replace(/([(\[])\s+/g, '$1').replace(/(?:[,;]\s*){2,}/g, ', ').replace(/\(\s*\)|\[\s*\]/g, '').trim();
    return (s.slice(0, at) + (at && !/\s$/.test(s.slice(0, at)) ? ' ' : '') + tidy).trim();
  }
  // ---------- v2.98 (reader plan step 1, user 6 Dec: "Best list wins": yes): a label with lists in several languages shows the
  // list the app reads best = the list with the most names the app knows. The old order (English, then Bulgarian, then the app
  // language, then the first list) now only breaks a tie. A list read as junk does not win only because it has more pieces:
  // its share of known names may be at most SHARE_GAP below the share of the list that order picks ("frine de iz, sure irop").
  // Used for the read text (cleanOcr), the box on the photo (listPieces) and several photos (oneListLang).
  // Measured on 41 labels with 2+ lists (set B + the 500 set), against the typed list in the language shown: 40.2 -> 62.8 % names right
  // (13 lists changed: 11 better, 2 equal where the typed list is an older recipe).
  const SHARE_GAP = 0.25;
  function knownNames(text) {
    const segs = LCDB.labelSegments(String(text || '')).segs; let n = 0;
    for (const seg of segs) { const k = crossKey(seg); if (k && nameKnown(k)) n++; }
    return { known: n, share: segs.length ? n / segs.length : 0 };
  }
  const langRank = l => (l === 'en' ? 0 : l === 'bg' ? 1 : l === LANG ? 2 : 3);
  // cands [{ rank, at, known, share }] (lists with 3+ names) -> the one to show (null: none)
  function bestList(cands) {
    if (!cands.length) return null;
    const byRank = cands.slice().sort((a, b) => a.rank - b.rank || a.at - b.at), top = byRank[0];
    return byRank.filter(c => c.share >= top.share - SHARE_GAP).reduce((m, c) => (c.known > m.known ? c : m), top);
  }
  // v2.99 (reader plan 3a): after the last name a dot and label text often follow ("Xanthan. 100 a", "Potato Starch. Made using British
  // and EU milk", "Citronensäure. *aus kontrolliert biologischer Landwirtschaft"). In the last piece of the list a sentence after the first
  // one stays only when it is a known name, a "may contain" sentence or "Contains …" with an allergen; "may contain" sentences after it stay.
  function tailSentences(s) {
    let d = 0, cut = 0;
    for (let i = 0; i < s.length; i++) { const ch = s[i]; if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); else if ((ch === ',' || ch === ';') && d === 0) cut = i + 1; }
    const head = s.slice(0, cut), last = s.slice(cut), ends = [];
    d = 0;
    for (let i = 0; i < last.length; i++) {
      const ch = last[i];
      if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1);
      else if ((ch === '.' || ch === '!') && d === 0 && /\s/.test(last[i + 1] || '') && /\S/.test(last.slice(i + 1))) {
        const before = last.slice(0, i), w = (before.match(/[\p{L}\p{N}]+$/u) || [''])[0];
        if (/[)%*\]]$/.test(before) || w.replace(/\P{L}/gu, '').length >= 3 || (/\d/.test(w) && /\p{L}/u.test(w))) ends.push(i);
      }
    }
    if (!ends.length) return s;
    const sents = []; let st = 0;
    for (const e of ends) { sents.push(last.slice(st, e + 1)); st = e + 1; }
    sents.push(last.slice(st));
    const trace = x => TRACE_LINE.test(x) || TRACE_START.test(x.trim());
    const keep = x => { const y = x.trim().replace(/[.!]$/, '').trim(); return !y || trace(y) || (/^(?:contains?|enth(?:ä|a)lt|с[ъь]държа)(?!\p{L})/iu.test(y) && hasAllergen(y)) || (/\p{L}{3}/u.test(y) && nameKnown(y)); };
    // v3.11: in a "may contain" text a dot before small letters is a lost comma ("… мляко, синап. целина и фъстъци. Препоръка …")
    const goOn = k => TRACE_LINE.test(head + sents.slice(0, k).join('')) && /^\s*\p{Ll}/u.test(sents[k]) && sents[k].trim().split(/\s+/).length <= 6 && !/\d/.test(sents[k])
      && sents[k].trim().replace(/[.!]$/, '').split(/\s*,\s*|\s+(?:и|and|und|și|şi|si|et|e|y)\s+/u).every(x => /\p{L}{3}/u.test(x) && nameKnown(x));
    let k = 1, moved = false; while (k < sents.length && (keep(sents[k]) || (goOn(k) && (moved = true) && (sents[k - 1] = sents[k - 1].replace(/\.$/, ','))))) k++;
    if (k >= sents.length) return moved ? head + sents.join('') : s;
    const tr = sents.slice(k + 1).filter(trace);
    return (head + sents.slice(0, k).join('')).replace(/\s+$/, '') + (tr.length ? ' ' + tr.join(' ').trim() : '');
  }
  function cleanOcr(text) { return oneScript(cleanOcr0(text)); }
  function cleanOcr0(text) {
    let s = dotHead(ocrFlat(text));   // v3.11
    let heads = [...s.matchAll(HEAD_RE)];
    if (!heads.length) return countryBlock(s) || tailSentences(cutLabelTail(s));   // v2.95: storage text / nutrition table after a list without a heading
    if (heads[0].index > 0) { s = s.slice(heads[0].index); heads = [...s.matchAll(HEAD_RE)]; }
    // v2.24: several languages: the English block first, then the Cyrillic one (a block with fewer than 3 names does not win)
    // v2.95 (study 6 Dec, ESN whey: the French list was taken, the German one was there): then the list in the app's language
    // v2.98: the block with the most known names wins; that order only breaks a tie (bestList). The first block may win with
    // fewer than 3 names (as before: nothing better was found).
    if (heads.length > 1 && new Set(heads.map(h => headLang(h[1]))).size > 1) {
      const blocks = [];
      for (const h of heads) {
        const l = headLang(h[1]), cur = blocks[blocks.length - 1];
        if (cur && (l === cur.lang || s.slice(cur.h.index + cur.h[0].length, h.index).replace(/[^\p{L}]/gu, '').length < 15)) continue;
        if (cur) cur.end = h.index;
        blocks.push({ h, lang: l, end: undefined });
      }
      const cands = blocks.map((b, i) => ({ i, part: s.slice(b.h.index, b.end), rank: langRank(b.lang), at: i }))
        .filter(c => c.i === 0 || c.part.split(',').length >= 3);
      cands.forEach(c => Object.assign(c, knownNames(finishList(c.part))));
      const pick = bestList(cands);
      if (pick && pick.i > 0) { s = pick.part.trim(); heads = [...s.matchAll(HEAD_RE)]; }
    }
    const first = headLang(heads[0][1]), start = heads[0][0].length;
    // A joined heading ("INGREDIENTS/SASTOJCI/СЪСТАВКИ:") is taken away, so the list starts with the first name.
    const joined = heads[0][0].includes('/');
    for (const h of heads.slice(1)) {
      const between = s.slice(start, h.index).replace(/[^\p{L}]/gu, '');
      if (between.length >= 15 && headLang(h[1]) !== first) { s = s.slice(0, h.index).trim(); break; }
    }
    s = tailSentences(finishList(s).replace(/\)\s+\d{1,2}[.,]?$/, ')'));   // v2.76 (Sprite: "(Natriumcitrate) 4.")
    return joined ? s.slice(s.match(HEAD_RE)[0].length).trim() : s;
  }

  // ---------- v2.94 (user 5 Dec: "languages check each other"): many labels print the list in several languages ("Zutaten: … /
  // Ingredienti: … / Sastojci: …"). The app still shows ONE list (the same choice as before: English, then Bulgarian, else the
  // first one), but the other lists now check it: data/names-links.txt has the same ingredient in 15 label languages (Open Food
  // Facts taxonomies). A name the app does not know gets the guess that one of the other lists has ("Nitritpökelsaz" ->
  // "Nitritpökelsalz", because the Slovenian list says "razsol"/"nitritna sol"), and two names without a comma between them are
  // split when the other list has both ("Maltodextrin Zucker" -> "Maltodextrin, Zucker"). Each change shows as changed, with Undo.
  const LINK_LANGS = ['en', 'de', 'bg', 'fr', 'it', 'es', 'hr', 'cs', 'sk', 'sl', 'hu', 'ro', 'pl', 'sr', 'mk'];
  function langName(code) { try { return new Intl.DisplayNames([LANG], { type: 'language' }).of(code) || code; } catch (e) { return String(code).toUpperCase(); } }
  let LINKS = null, linksTask = null, findAll = null;
  function linksLoad() {
    if (!linksTask) linksTask = fetch('data/names-links.txt').then(r => (r.ok ? r.text() : '')).then(txt => {
      const groups = [], byName = new Map();
      for (const line of txt.split('\n')) {
        if (!line || line[0] === '#') continue;
        const g = line.split('|').map(f => (f ? f.split(';') : []));
        g.forEach((names, l) => names.forEach(n => { if (!byName.has(n)) byName.set(n, []); byName.get(n).push([groups.length, l]); }));
        groups.push(g);
      }
      LINKS = groups.length ? { groups, byName } : null;
      if (!LINKS) linksTask = null;                            // offline and not on the phone yet: try again next time
      return LINKS;
    }).catch(() => { linksTask = null; return null; });
    return linksTask;
  }
  // a row of the list -> the plain name ("19 % Teigwaren (Hartweizengriess)" -> "teigwaren", "Emulgator: Lecithine" -> "lecithine")
  function crossKey(row) {
    return LCDB.norm(LCDB.unHead(String(row)).replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').replace(/\d+(?:[.,]\d+)?\s*(?:%|g|mg|kg|ml)(?!\p{L})/gu, ' ').replace(/^[^:：(]{2,40}[:：]\s*/, '').replace(/[*¹²³†‡]/g, ' '))
      .replace(/^(?:\d+\s+)+|(?:\s+\d+)+$/g, '').trim();
  }
  function crossIds(row) {
    if (!LINKS) return [];
    const k = crossKey(row);
    return (k && LINKS.byName.get(k)) || [];
  }
  // the lists of a read text, one per language: [{ lang, text }] (the heading is taken off)
  function listBlocks(text) {
    const s = ocrFlat(text), heads = [...s.matchAll(HEAD_RE)], out = [];
    let cur = null;
    for (const h of heads) {
      const lang = headLang(h[1]);
      if (cur && (lang === cur.lang || s.slice(cur.at + cur.len, h.index).replace(/[^\p{L}]/gu, '').length < 15)) continue;
      if (cur) cur.end = h.index;
      cur = { lang, at: h.index, len: h[0].length }; out.push(cur);
    }
    return out.map(b => {
      const part = finishList(s.slice(b.at, b.end).trim());
      return { lang: b.lang, text: part.replace(new RegExp('^' + HEAD_RE.source, 'iu'), '').trim() };
    }).filter(b => b.lang && b.text.replace(/[^\p{L}]/gu, '').length >= 8);
  }
  // blocks of several languages? check the list with them (the links file comes when it is first needed: about 280 kB)
  async function crossRead(text, blocks, mainLang) {
    if (!blocks || new Set(blocks.map(b => b.lang)).size < 2 || !(await linksLoad())) return null;
    try { return crossCheck(text, blocks, mainLang); } catch (e) { return null; }
  }
  // the one ingredient whose name in that language is closest to a misread name ("maltodekstri" -> maltodextrin); -1 when none or two
  const byLangLen = new Map();
  function nearInLang(k, l) {
    if (l < 0 || !k || k.replace(/[\s\d]/g, '').length < 4 || /\d/.test(k)) return -1;
    if (!byLangLen.has(l)) {
      const m = new Map();
      LINKS.groups.forEach((g, i) => (g[l] || []).forEach(n => { if (!m.has(n.length)) m.set(n.length, []); m.get(n.length).push([n, i]); }));
      byLangLen.set(l, m);
    }
    const m = byLangLen.get(l), max = k.length <= 5 ? 1 : Math.max(1.5, k.length * 0.25);
    let best = null, tie = false;
    for (let len = k.length - Math.ceil(max); len <= k.length + Math.ceil(max); len++) for (const [n, g] of m.get(len) || []) {
      const d = LCDB.ocrDist(k, n, max);
      if (d > max) continue;
      if (!best || d < best.d) { best = { d, g }; tie = false; } else if (d === best.d && g !== best.g) tie = true;
    }
    return best && !tie ? best.g : -1;
  }
  function crossCheck(text, blocks, mainLang) {
    if (!LINKS || !blocks || blocks.length < 2) return null;
    const hm = String(text).match(new RegExp(HEAD_RE.source, 'iu'));
    const main = mainLang || (hm ? headLang(hm[1]) : (blocks.find(b => String(text).includes(b.text.slice(0, 30))) || {}).lang);
    const li = LINK_LANGS.indexOf(main);
    const others = blocks.filter(b => b.lang !== main);
    if (li < 0 || !others.length) return null;
    const other = new Map();                                   // group -> the language of the list that has it
    // the other lists only give names: every piece between commas, brackets and colons (their brackets are often misread)
    for (const b of others) for (const row of b.text.split(/[,;()[\]{}:.•·]+/).map(x => x.trim()).filter(x => /\p{L}{3}/u.test(x))) {
      let ids = crossIds(row).map(([g]) => g);
      if (!ids.length) { const g = nearInLang(crossKey(row), LINK_LANGS.indexOf(b.lang)); if (g >= 0) ids = [g]; }   // that list is misread too ("ladkor")
      for (const g of ids) if (!other.has(g)) other.set(g, b.lang);
    }
    const rows = LCDB.labelSegments(text).segs.filter(x => !LCDB.isHead(x));
    const used = new Set(), unknown = [];
    let sure = 0;
    for (const row of rows) {
      const hit = crossIds(row).find(([g]) => other.has(g));
      if (hit) { sure++; used.add(hit[0]); continue; }
      if (!nameKnown(row) && !TRACE_LINE.test(row)) unknown.push(row);
    }
    const inMain = (g, n) => (LINKS.groups[g][li] || []).includes(n);
    const fixes = [];
    const mainHas = new Set();                                // groups the main list itself names
    for (const row of rows) for (const [g, l] of crossIds(row)) if (l === li) mainHas.add(g);
    for (const row of unknown) {
      let to = null, g0 = -1, drop = null;
      if (nameKnown(crossKey(row))) continue;                  // a known name with noise around it ("Magerkakao* (1,7%]"): not a misread
      // 1 a guess the app makes anyway, when another list has that ingredient (and the guess is a main-language name of it)
      for (const gs of LCDB.guessFood(row, 6)) {
        const k = crossKey(gs), hit = (LINKS.byName.get(k) || []).find(([g, l]) => l === li && other.has(g));
        if (hit) { to = gs; g0 = hit[0]; break; }
      }
      // 2 two names with the comma lost: both known, both in another list
      if (!to) {
        const w = LCDB.unHead(row).split(' ');
        for (let i = 1; i < w.length && !to; i++) {
          const a = w.slice(0, i).join(' '), b = w.slice(i).join(' ');
          if (!nameKnown(a) || !nameKnown(b) || /^[\d\s%.,]*$/.test(a) || /^[\d\s%.,]*$/.test(b)) continue;
          const ga = crossIds(a).find(([g]) => other.has(g)), gb = crossIds(b).find(([g]) => other.has(g) && (!ga || g !== ga[0]));
          if (ga || gb) { to = a.replace(/[\s,;]+$/, '') + ', ' + b; g0 = (ga || gb)[0]; }   // both known, one of them in another list
        }
      }
      // 3 the closest main-language name of an ingredient that only the other list has
      if (!to) {
        const k = crossKey(row), max = Math.max(2, k.length * 0.3);   // few candidates (only what the other list has): a wider limit
        let best = null;
        if (k.replace(/[\s\d]/g, '').length >= 4) for (const g of other.keys()) {
          for (const n of LINKS.groups[g][li] || []) { const d = LCDB.ocrDist(k, n, max); if (d <= max && (!best || d < best.d)) best = { d, n, g }; }
        }
        if (best && inMain(best.g, best.n)) { to = LCDB.rebuildGuess(LCDB.unHead(row), k, best.n); g0 = best.g; }
      }
      // 4 a piece of another language's list that the reader put into this list ("šecéer" in the German list): it goes, but only
      // when the main list names that ingredient itself (nothing is lost: "Zucker" is there)
      if (!to) {
        const k = crossKey(row), max = k.length <= 5 ? 1 : Math.max(1.5, k.length * 0.22);
        for (const b of others) {
          const bl = LINK_LANGS.indexOf(b.lang);
          for (const g of mainHas) {
            const n = (LINKS.groups[g][bl] || []).find(x => !(LINKS.groups[g][li] || []).includes(x) && LCDB.ocrDist(k, x, max) <= max);
            if (n) { drop = { g, lang: b.lang, as: (LINKS.groups[g][li] || [])[0] }; break; }
          }
          if (drop) break;
        }
      }
      if (drop) fixes.push({ from: row, to: '', lang: drop.lang, drop: true });
      else if (to && to !== row) { fixes.push({ from: row, to, lang: other.get(g0) }); used.add(g0); }
    }
    let out = String(text);
    for (const f of fixes) {
      const i = out.indexOf(f.from);
      if (i < 0) { f.lost = true; continue; }
      if (f.drop) { const a = out.slice(0, i).replace(/[\s,;]+$/, ''), z = out.slice(i + f.from.length).replace(/^[\s,;]+/, ''); out = a + (a && z && !/^[.)\]]/.test(z) ? ', ' : '') + z; }
      else out = out.slice(0, i) + f.to + out.slice(i + f.from.length);
    }
    return { text: out, fixes: fixes.filter(f => !f.lost), sure, rows: rows.length, main, langs: [...new Set(others.map(b => b.lang))] };
  }

  const knownWords = t => (String(t || '').match(/\p{L}{3,}/gu) || []).filter(w => nameKnown(w)).length;
  // v3.16 (gold 1000 study, 9 Dec): a label photographed sideways reads as junk ("cYawbl", "RaRoT"). A Paddle read with no list
  // heading, no list block and few known names (< 15, or < 35 % of its words) is read again turned 90 and 270 degrees; the turn
  // with the most known names stays when it has 5+ known names and 3 x the first read's.
  const turnWanted = r => {
    if (!r || r.engine !== 'paddle') return false;
    if (listFromPieces(tsvPieces(r.tsv)) || new RegExp(HEAD_RE.source, 'iu').test(r.text) || listBlocks(r.text).length) return false;
    const w = (String(r.text || '').match(/\p{L}{3,}/gu) || []).length, k = knownWords(r.text);
    return k < 15 || k < 0.35 * w;
  };
  async function turnImage(bytes, deg) {     // the read image turned by 90 / 270 degrees (v3.19: JPEG 0.95, as the read image)
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const side = deg % 180 !== 0, W = side ? bmp.height : bmp.width, H = side ? bmp.width : bmp.height;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d'); cx.translate(W / 2, H / 2); cx.rotate(deg * Math.PI / 180); cx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    if (bmp.close) bmp.close();
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', OCR_JPEG_Q));
    return new Uint8Array(await blob.arrayBuffer());
  }
  // v3.19: the names of the list a read gives, and how many of them the app knows
  function listKnown(r) {
    const segs = LCDB.labelSegments(repairNames(cleanOcr(listFromPieces(tsvPieces(r.tsv)) || r.text))).segs.filter(Boolean);
    return { n: segs.length, known: segs.filter(s => { try { return nameKnown(s); } catch (e) { return false; } }).length };
  }
  const poorRead = k => !k.n || k.known / k.n < POOR_SHARE;
  const POOR_SHARE = 0.8;
  async function readTurned(image, lang, r) {   // -> { r, deg } of the better turn, or null (keep the first read)
    const k0 = knownWords(r.text); let best = null;
    for (const deg of [90, 270]) {
      try {
        ocrStatus(t('ocr.turning'), 'busy');
        const rt = await ocrRun(await turnImage(image, deg), lang, { quiet: true }), k = knownWords(rt.text);
        if (!best || k > best.k) best = { r: rt, k, deg };
      } catch (e) { /* keep the first read */ }
    }
    return best && best.k >= 5 && best.k >= 3 * k0 ? best : null;
  }
  // German warning text has few ingredient names too ("Verursacht schwere Augenschäden"): garbage = few known names AND either some
  // Cyrillic in the reader's alphabet test or many "words" like "cYawb", "MaM", "Smwb" (Cyrillic letters read as Latin ones)
  function garbledRead(t, cyrShare) {
    const w = String(t || '').match(/\p{L}{3,}/gu) || [];
    if (w.length < 6 || knownWords(t) / w.length >= 0.12) return false;
    const odd = w.filter(x => /\p{Ll}\p{Lu}/u.test(x) || /^[^aeiouyäöüàáâèéêìíîòóôùúû]{4,}$/iu.test(x)).length;
    return (cyrShare || 0) >= 0.12 || odd / w.length >= 0.25;
  }
  async function onOcrRead() {
    if (!ocrFile) { toast(t('toast.photoFirst')); return; }
    if (ocrBusy) return;
    ocrBusy = true; bgStart();
    if (!partsBusy) { readPct = 0; readPart = { base: 0, span: 1, find: findTask ? FIND_SHARE : 0 }; readDone = null; rdMine = cropTouched; rdSet(findTask ? 'find' : 'read'); }   // v2.85
    setReadPct(0.02);
    let shown = false;                                     // v2.77: the read ended with something to look at (the "label is read" notice)
    $('ocrRead').disabled = true;
    const t0 = performance.now(), gen = labelGen;
    ocrStatus(t('ocr.reading'), 'busy');
    try {
      if (findTask) await findTask;                        // the box may still move onto the list
      if (readLeft(gen)) return;                           // v3.30: you moved the box while the list was found
      rdSet('read');                                       // v3.30: the box shows now: exactly what is read
      ocrStatus(t('ocr.reading'), 'busy');
      const image = await ocrImage(), pick = ocrChoice(), auto = pick === 'auto';
      const lastLatin = store.get('ocrLastLatin', LANG === 'en' ? 'eng' : 'deu');
      let lang = auto ? store.get('ocrLast', OCR_LANGS[LANG] || 'eng') : pick;
      if (!OCR_ALL.includes(lang)) lang = 'eng';
      let r = await ocrRun(image.slice(), lang, foundScript && foundScript.file === ocrFile ? { script: foundScript.script } : undefined), used = r_lang(r, lang), switched = false;
      // Low confidence: probably the wrong alphabet (a Latin label read as BG, or the reverse).
      // Read once more with the other alphabet and keep the better text.
      if (r.engine !== 'paddle' && r.conf < OCR_LOW) {
        const other = lang === 'bul' ? (OCR_ALL.includes(lastLatin) ? lastLatin : 'deu') : 'bul';
        try {
          const r2 = await ocrRun(image.slice(), other);
          if (r2.conf > r.conf) { r = r2; used = other; switched = true; }
        } catch (e) { /* other language not on the phone yet and no internet: keep the first text */ }
      }
      // Auto, Latin letters: the heading word ("Zutaten:", "Összetevők:") tells the language. Read once more with it.
      if (auto && used !== 'bul' && r.engine !== 'paddle') {
        const h = headingLang(r.text);
        if (h && h !== used && h !== 'bul') {
          try {
            const r3 = await ocrRun(image.slice(), h);
            if (r3.conf >= r.conf - 5) { r = r3; used = h; }
          } catch (e) { /* that reader is not on the phone yet and no internet */ }
        }
      }
      // v2.21.2: a Latin read that found no heading may be a Cyrillic label read as look-alike letters (МАГНЕЗИЕВ -> MATHE3MEB, confidence 69).
      // Read once more with the Bulgarian reader and keep it when it finds a heading (or is clearly surer).
      const headOf = x => !!listFromPieces(tsvPieces(x.tsv)) || new RegExp(HEAD_RE.source, 'iu').test(x.text);
      if (auto && used !== 'bul' && r.engine !== 'paddle' && !headOf(r)) {
        try {
          const rb = await ocrRun(image.slice(), 'bul');
          if (headOf(rb) || rb.conf > r.conf + 10) { r = rb; used = 'bul'; switched = true; }
        } catch (e) { /* the Bulgarian reader is not on the phone yet and no internet: keep the Latin text */ }
      }
      // v2.95 (study: a Bulgarian Milka label read with the Latin reader: "cwb cawb am MaM"): the reader's alphabet test can fail.
      // A Latin read with almost no known word is read once more with the Cyrillic reader; the read with more known words stays.
      if (r.engine === 'paddle' && r.script !== 'cyr' && auto && garbledRead(r.text, r.cyrShare)) {
        try {
          const rc = await ocrRun(image.slice(), 'bul', { script: 'cyr' }), cy = (rc.text.match(/[\u0400-\u04FF]/g) || []).length, la = (rc.text.match(/[A-Za-z\u00C0-\u017F]/g) || []).length;
          if (cy >= la && knownWords(rc.text) >= knownWords(r.text) + 2) { r = rc; used = 'bul'; switched = true; }
        } catch (e) { /* keep the first read */ }
      }
      let turned = 0;                                         // v3.16: a photo taken sideways is read turned
      if (!readLeft(gen) && turnWanted(r)) {
        const tr = await readTurned(image, lang, r);
        if (tr) { r = tr.r; turned = tr.deg; used = r_lang(r, lang); }
      }
      // v3.19 (gold 1000 study, user 10 Dec "Both"): a poor read (under 80 % of the list's names known, or no names; about half of the
      // photos) is read once more from the cleaned-up copy; the 2nd read stays when it knows 1+ more names (gold 1000: 75.5 -> 76.9 %).
      // Not after a turn (that read is already a 2nd one).
      let cleaned = false, later = null;
      if (!readLeft(gen) && !turned) {
        const k1 = listKnown(r);
        if (poorRead(k1) || (navigator.webdriver && window.LC_POOR)) {
          // v3.20 (user 10 Dec, mockup line "A1 · note "Checking a 2nd time…" · banner 4 s · tick off · flash on"): one photo of a list
          // with 3+ names (from the camera, or one photo from the phone): the answer comes after this read; the 2nd read runs behind it
          // (againBehind) and updates the answer
          if ((collect ? soloRead : !prevPart) && k1.n >= 3) later = { image, used, script: r.script, k1, gen, file: ocrFile, switched, idx: partIdx, direct: !collect };
          else try {
            ocrStatus(t('ocr.again'), 'busy');
            const r2 = await ocrRun(await cleanCopy(image), used, Object.assign({ quiet: true }, r.script ? { script: r.script } : {})), k2 = listKnown(r2);
            if (k2.known >= k1.known + 1) { r = r2; used = r_lang(r, used); cleaned = true; }
          } catch (e) { /* keep the first read */ }
        }
      }
      if (readLeft(gen)) { ocrStatus(''); return; }   // v2.76: a new read started (v2.85: leaving the screen no longer stops it)
      setReadPct(0.95);
      if (auto) { store.set('ocrLast', used); if (used !== 'bul') store.set('ocrLastLatin', used); }
      const R = await readOut(r, used, { switched, turned, cleaned });
      let text = R.text; const { blocks, cross, single, frame } = R; lastRead = R.lr;
      const words = turned ? null : boxWords(r.tsv);                   // v2.92: where each word is on the photo (v3.16: a turned read has no marks)
      if (collect) {                                                    // v2.17: one of several photos: keep the text, check later
        // v3.30: what the one-photo read from the phone said before it went through here (readParts): the status line, and "little text"
        const sec = ((performance.now() - t0) / 1000).toFixed(1).replace('.', LANG === 'en' ? '.' : ',');
        const st = { bad: r.conf < OCR_BAD, done: t('ocr.done', { s: sec }) + (auto ? ' ' + t('ocr.readAs', { lang: OCR_NAMES[used] }) : switched ? ' ' + t('ocr.switched', { lang: OCR_NAMES[used] }) : '') };
        collect.push({ text, conf: r.conf, list: lastRead.list, single, fr: frame, words, idx: partIdx, blocks, cross, later, st, edge: lastRead.edge });
        return;
      }
      if (!prevPart || !rep) rep = { frames: [], photos: [], boxes: [], strip: (rep && rep.strip) || null };   // v2.21: the report keeps every photo of this product (v3.34: a read again of the same photo keeps its strip)
      if (!rep.boxes) rep.boxes = rep.photos.map(() => null);
      rep.frames.push(frame); rep.photos.push(ocrFile); rep.boxes.push(words);
      if (prevPart) {                                                   // v2.16: second photo: join with the first
        // v3.04 (user 7 Dec "yes go"): the 2nd photo of the same list is lined up with the first (alignMerge, marks); joinParts only
        // when the two share no names (2 parts of a list)
        const am = alignMerge([prevPart.text, text]), n = rep.photos.length;
        if (am && am.names.length >= 3) { text = am.text; if (am.marks.length) lastRead.marks = { ph: [n >= 2 ? n - 2 : -1, n - 1], m: am.marks }; }
        else text = joinParts(prevPart.text, text);
        lastRead.list = lastRead.list || prevPart.list;
        lastRead.photos = 2;
        if (typeof prevPart.conf === 'number') lastRead.conf = Math.min(lastRead.conf, prevPart.conf);
        prevPart = null;
      }
      const secs = ((performance.now() - t0) / 1000).toFixed(1).replace('.', LANG === 'en' ? '.' : ',');
      let good = false;
      if (text.replace(/[^\p{L}]/gu, '').length < 12 || r.conf < OCR_BAD) {
        ocrStatus(t('ocr.little'), 'warn');
        if (text) $('labelText').value = text;
      } else {
        $('labelText').value = text;
        ocrStatus(t('ocr.done', { s: secs }) + (auto ? ' ' + t('ocr.readAs', { lang: OCR_NAMES[used] })
          : switched ? ' ' + t('ocr.switched', { lang: OCR_NAMES[used] }) : ''));
        good = true;
      }
      updateKindGuess();
      renderFixes();
      shown = true;
      if (good) {   // one step: straight to the answer (v2.85: away from the label screen: the row on the start screen says it)
        if (awayFromLabel()) { const d = onCheckLabel(true); readFinished(d); if (later && d && d.code) againBehind(later, d.code); return; }
        buzzNext = true; const code = onCheckLabel(); if (later && code) againBehind(later, code); return;   // v3.20
      }
      setPhotoMode(true, true);                                // little text: show it, you can fix or paste it
      if (awayFromLabel()) { readFinished({ code: null }); return; }
      $('labelText').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      if (!readLeft(gen)) { ocrStatus(t('ocr.fail'), 'warn'); setPhotoMode(true, true); }   // v3.23: a read stopped on purpose (Read my box) is no failure
    } finally {
      ocrBusy = false;
      $('ocrRead').disabled = false;
      bgStop(shown && gen === labelGen);
      if (!partsBusy && gen === labelGen && rdPhase) rdPhase = 'idle';   // v3.30
      showReadProgress();
    }
  }

  // v3.20: a read -> the list text, how it was read (lastRead) and the report frame: the 1st read, and the 2nd read behind the answer
  async function readOut(r, used, how) {
    const fromList = listFromPieces(tsvPieces(r.tsv));
    let text = repairNames(cleanOcr(fromList || r.text));
    if (LCDB.lineSplit) text = LCDB.lineSplit(text, fromList || r.text);   // v3.32: a comma lost at a line end (loss study rule B)
    // v2.94: the lists in the other languages check this list. The box (Auto) often holds only one list: the other lists come
    // from the finder's read of the whole photo
    let blocks = listBlocks(r.text);
    if (findAll && findAll.file === ocrFile) { const have = new Set(blocks.map(b => b.lang)); blocks = blocks.concat(listBlocks(findAll.text).filter(b => !have.has(b.lang))); }
    const cross = await crossRead(text, blocks);
    if (navigator.webdriver) window.LC_CROSS = { blocks, text, cross };   // for tests
    if (cross && cross.fixes.length) text = cross.text;
    // The list was found when the read text has its heading (in the read box, or as "Zutaten:" in the text)
    const headed = !!fromList || new RegExp(HEAD_RE.source, 'iu').test(r.text);
    const single = !headed && !!countryBlock(String(r.text || '').replace(/\s*\n\s*/g, ' '));   // v2.76: one-ingredient pack
    const lr = { photo: true, list: headed || single, single, conf: Math.round(r.conf) };
    const head = (String(r.text || '').match(/[\p{L}]+(?=\s*[:：])/gu) || []).find(w => isListHead(w)) || '';
    lr.lang = used; if (head) lr.head = head.slice(0, 30);   // v2.92: "Deutsch · found “Zutaten”"
    if (cross) lr.cross = { langs: cross.langs, fixes: cross.fixes };
    const frame = { engine: r.engine, lang: used, head: head.slice(0, 30) || undefined, switched: how.switched, turned: how.turned || undefined, cleaned: how.cleaned || undefined, conf: Math.round(r.conf), list: lr.list, boxed: !!fromList, read: String(r.text || '').slice(0, 3000), clean: text.slice(0, 3000) };
    if (how.turned) lr.turned = how.turned;
    const edge = readEdge(r, how); if (edge) lr.edge = edge;   // v3.31
    return { text, blocks, cross, single, lr, frame };
  }
  // v3.31: the words cut off at the edges of the list box the finder found, counted on this read of the box; no list found: the
  // finder's count on the whole photo (all the text). Not for a turned read, not for a box you set (then the edges are yours).
  function readEdge(r, how) {
    const fb = findBox, d = ocrDims;
    if (!fb || fb.file !== ocrFile || cropTouched || (how && how.turned)) return null;
    if (!fb.b) return fb.all ? { l: fb.all.l, r: fb.all.r } : null;
    if (!d || !d.crop.w || !d.crop.h || !r || !r.tsv) return null;
    const c = d.crop, X = v => (v - c.x) / c.w * d.W, Y = v => (v - c.y) / c.h * d.H;
    const e = edgeCuts(tsvPieces(r.tsv).flatMap(p => p.lines), [X(fb.b[0]), Y(fb.b[1]), X(fb.b[2]), Y(fb.b[3])]);
    return e ? { l: e.l, r: e.r } : null;
  }
  // Option 2: send the same photo to Claude (old way).
  async function shareToClaude(file) {
    const copied = await copyText(PROMPT);
    if (await nativeShare(file, file.name || 'label.jpg', PROMPT)) { toast(copied ? t('toast.qCopied') : t('toast.pickClaude')); return; }
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: PROMPT });
        toast(copied ? t('toast.qCopied') : t('toast.pickClaude'));
      } catch (err) {
        if (err && err.name !== 'AbortError') toast(t('toast.shareFail'));
      }
    } else {
      toast(t('toast.noShare'));
    }
  }

  function parseClaudeAnswer(text) {
    const lines = String(text || '').split(/\r?\n/);
    const main = [], extra = [];
    for (const line of lines) {
      const m = line.match(/^\s*EN\s*:\s*(.*)$/i);
      if (m) extra.push(m[1]);
      else if (line.trim()) main.push(line.trim());
    }
    return { main: main.join(' '), extra: extra.join(' ') };
  }

  function onCheckLabel(quiet) {
    const upd = quiet && quiet.update;              // v3.20: { update: code } = the 2nd read behind the answer: save under that code, show nothing
    quiet = quiet === true;                         // v2.85: true only from a read that ended while you were away
    const raw = $('labelText').value.trim();
    if (!raw) { toast(t('toast.pasteFirst')); $('labelText').focus(); return; }
    const { main, extra } = parseClaudeAnswer(raw);
    const kind = (document.querySelector('input[name="kind"]:checked') || {}).value || 'food';
    const code = upd || (labelFor && labelFor.code ? labelFor.code : 'label-' + Date.now());
    const base = upd || (labelFor && labelFor.code) ? productBy(code) : null;
    const p = {
      code,
      kind,
      kindSet: kindTouched || undefined,   // v2.34: the person chose the type (or kept the type of a known product)
      source: 'label',
      name: (base && base.name) || (ocrFile && nameHint) || '',
      nameFrom: upd && base ? base.nameFrom : !(base && base.name) && ocrFile && nameHint ? 'photo' : undefined,
      brand: (base && base.brand) || '',
      image: (base && base.image) || '',
      ingredientsText: main,
      read: ocrFile && lastRead ? lastRead : undefined,   // v2.13: how the text was read (photo, list heading found)
      readLeft: ocrFile && rep && rep.frames && rep.frames.length ? leftOut(rep.frames, main) : undefined,   // v2.33: text left out of the list
      texts: [main, extra].filter(Boolean),
      tags: [],
      allergens: [],
      analysis: [],
      nutriscore: (base && base.nutriscore) || null,
      nova: (base && base.nova) || null,
      updated: null,
      fetchedAt: Date.now(),
      url: ''
    };
    // v2.94: the changes the other languages of the label made: shown as changed (with Undo and "from the list in …")
    crossMarks(p, ocrFile && lastRead && lastRead.cross ? lastRead.cross.fixes : [], main);
    if (ocrFile) yourPicks(p);                                              // v3.25: your fixes from earlier labels
    if (ocrFile) autoPicks(p);                                              // v2.96: plain names take their first guess
    saveProduct(p);
    if (ocrFile && rep && rep.photos && rep.photos.length) { savePhotos(code, rep.photos, rep.boxes, rep.strip); rep.code = code; if (rep.strip) stripBy.set(code, rep.strip); else stripBy.delete(code); }   // v3.34: + strip   // v2.40: for the "To check" file (v2.92: + word boxes; v3.15: + whose photos)
    if (upd) { verdictCache.delete(code); return p; }
    if (quiet) {   // v2.85: read while you were away: History gets it, the start row says the answer, a short vibration
      const a = analyze(p);
      verdictCache.delete(code); addHistory(p, a.verdict); buzz(a.verdict);
      return { code, v: shownV(a), name: p.name || firstNames(p) };
    }
    buzzNext = true;   // a new answer: you can feel it (vibration)
    showProduct(p);
    if (ocrFile && !isBarcode(code)) showTwin(p);   // v2.43: the same label photographed before?
    return code;                                     // v3.20
  }

  // v2.43: "Вече проверен от теб · 12 ноем ✓" on top of your own product when you open it again by its barcode
  function showKnown(p) {
    if (!$('result') || $('result').hidden || $('knownBox')) return;
    const when = p.readOk || (p.claude && p.claude.at) || p.fetchedAt;
    const key = p.readOk ? 'known.checked' : p.claude ? 'known.claude' : 'known.seen';
    $('result').insertBefore(el('div', { class: 'twin known', id: 'knownBox', role: 'status' },
      el('span', { class: 'twin-i', 'aria-hidden': 'true', text: p.readOk || p.claude ? '✓' : '↺' }),
      el('span', { class: 'twin-t' }, el('strong', { text: t(key, { date: fmtDay(when) }) }))), $('result').firstChild);
  }
  // v2.43 (user 27 Nov: "photograph or scan the code ... add the product in memory, so when I scan it again ... it shows up"):
  // a label product without a barcode gets "Add the barcode"; the next scan (or typed code) saves it under that barcode.
  let linkFor = null;
  function startLink(p) {
    linkFor = { p, at: Date.now() };
    go('scan');
    showScanner();
    showStatus(t('link.scanNow', { name: state.names[p.code] || p.name || t('chk.noName') }),
      [el('button', { class: 'btn btn-ghost', type: 'button', text: t('link.cancel'), onclick: () => { linkFor = null; $('status').hidden = true; openSaved(p.code); } })]);
    openScan();
  }
  async function linkToBarcode(p, code) {
    const old = p.code;
    const have = state.products[code];
    if (have && isOwn(have) && have.code !== old && !confirm(t('link.replace', { name: state.names[code] || have.name || code }))) { openSaved(old); return; }
    const q = Object.assign({}, p, { code });
    delete state.products[old];
    if (state.names[old]) { state.names[code] = state.names[old]; delete state.names[old]; store.set('names', state.names); }
    state.favs = state.favs.map(c => c === old ? code : c); store.set('favs', state.favs);
    state.history = state.history.filter(h => h.code !== code).map(h => h.code === old ? Object.assign({}, h, { code }) : h); store.set('history', state.history);
    saveProduct(q);
    try { const ph = await getPhotos(old); if (ph.length) { const db = await photoDb(), tx = db.transaction('p', 'readwrite'); tx.objectStore('p').put({ at: Date.now(), list: ph }, code); tx.objectStore('p').delete(old); await idbDone(tx); } } catch (e) { /* no photos */ }
    try { const fb = await getFront(old); if (fb) { await putFront(code, fb); await delFront(old); } } catch (e) { /* no product photo */ }
    toast(t('link.done', { code }));
    openSaved(code);
  }

  // v2.43 (user 27 Nov: "I scan a label I deem it ok, I photograph the product, I see it again, it should show up"):
  // a new photo read without a barcode is compared with your saved products. Most names the same -> "Already checked: <name>".
  const twinKey = s => nrm(String(s || '').replace(/\([^)]*\)|\d+([.,]\d+)?\s*%?/g, ' ')).replace(/[^\p{L} ]/gu, '').replace(/\s+/g, ' ').trim();
  function twinNames(text) {
    const out = [];
    for (const x of LCDB.splitIngredients(String(text || '').replace(/^[^:]{0,40}:\s*/, ''))) {
      const k = twinKey(x);
      if (k.length >= 3 && !out.includes(k)) out.push(k);
    }
    return out;
  }
  function findTwin(p) {
    const mine = twinNames(p.ingredientsText);
    if (mine.length < 3) return null;
    let best = null;
    for (const q of Object.values(state.products)) {
      if (!q || q.code === p.code || !q.ingredientsText || q.kind !== p.kind) continue;
      const theirs = twinNames(q.ingredientsText);
      if (theirs.length < 3) continue;
      let same = 0;
      for (const n of mine) if (theirs.some(m => m === n || bigramDice(m, n) >= 0.8)) same++;
      const score = same / Math.max(mine.length, theirs.length);
      if (same >= 3 && score >= 0.7 && (!best || score > best.score || (score === best.score && (q.readOk || q.claude) && !(best.q.readOk || best.q.claude)))) best = { q, score };
    }
    return best;
  }
  function showTwin(p) {
    const tw = findTwin(p);
    if (!tw) return;
    const q = tw.q, checked = q.readOk || q.claude;
    const name = state.names[q.code] || q.name || t('chk.noName');
    const box = el('div', { class: 'twin', id: 'twinBox', role: 'status' },
      el('span', { class: 'twin-i', 'aria-hidden': 'true', text: checked ? '✓' : '↺' }),
      el('span', { class: 'twin-t' }, el('strong', { text: t(checked ? 'twin.checked' : 'twin.seen', { name }) }), el('small', { text: t('twin.why', { n: Math.round(tw.score * 100) }) })),
      el('button', { class: 'btn btn-primary', type: 'button', id: 'twinOpen', text: t('twin.open'), onclick: () => {
        // the new read was only a copy of a product you have: it goes, your saved product (with your ✓ and choices) opens
        delete state.products[p.code];
        state.history = state.history.filter(h => h.code !== p.code);
        store.set('products', state.products); store.set('history', state.history);
        dropPhotos([p.code]);
        openSaved(q.code);
      } }));
    const res = $('result');
    res.insertBefore(box, res.firstChild);
  }

  // ---------- Camera ----------
  let stream = null, detector = null, scanTimer = null;
  // v2.56 (review): one camera at a time. camGen changes on every stop, so a start that is still waiting for the
  // camera knows it was cancelled (Stop, other tab, app in the background) and closes the camera it got.
  let camGen = 0, camStarting = false;
  // v3.12 (UX walk point 8-10, user's mockup line "A · camera 570px · help after 5s · found sign on" + "I want the pills version"):
  // the camera fills the screen down to the two buttons (at most 570 px, at least 360 px); a line at the top of the camera says
  // what the scan does ("Looking for a barcode", after 5 s with no code "Hard to read? …"); a found code shows green corners and
  // its number for a moment, then the lookup starts. Phone Back, a button or leaving the tab in that moment cancels the lookup.
  const CAM_HELP_MS = 5000, CAM_FOUND_MS = 550, CAM_MAX_H = 570, CAM_TALL_H = 700, CAM_MIN_H = 360;   // v3.40: taller than 570 px only while the sides of the picture are not cut
  let camHelpT = 0, camHitT = 0;
  function camPill(st, code) {
    const vf = $('viewfinder');
    vf.dataset.st = st || '';
    vf.classList.toggle('hit', st === 'hit');
    $('vfPill').hidden = !st || st === 'look';                            // v3.40: the frame says "looking"; words only for help (5 s) and "Found"
    $('vfPillT').textContent = st === 'hit' ? t('cam.found') : st === 'hard' ? t('cam.hard') : '';
    $('vfCode').hidden = st !== 'hit';
    $('vfCode').textContent = st === 'hit' ? '✓ ' + code : '';
  }
  function fitCam() {
    const sc = $('scanner'), vf = $('viewfinder'), bar = document.querySelector('.tabbar');
    if (!sc || sc.hidden || !sc.classList.contains('scanning') || !bar) return;
    const r = vf.getBoundingClientRect(), links = $('camLinks').getBoundingClientRect();
    if (!r.height) return;
    const under = Math.max(0, links.bottom - r.bottom), barTop = bar.getBoundingClientRect().top;
    const v = $('video'), full = v.videoWidth ? Math.floor(r.width * v.videoHeight / v.videoWidth) : CAM_TALL_H;   // v3.40
    const h = Math.max(CAM_MIN_H, Math.min(Math.max(CAM_MAX_H, Math.min(CAM_TALL_H, full)), Math.floor(barTop - r.top - under - 12)));
    vf.style.setProperty('--vfh', h + 'px');
  }
  // v2.60 (user OK, mockup "Tiles open: B · back round · camera 360px · title same line · links on"): the barcode camera is its own
  // screen: top bar "‹ Scan barcode", phone Back or ‹ stops it. If the camera does not start, the step is taken back.
  function openScan(replace) {
    try {
      if (replace) history.replaceState({ tab: 'scan', view: 'scan' }, '');
      else if (!(history.state && history.state.view === 'scan')) pushState({ tab: 'scan', view: 'scan' });
    } catch (e) { /* ignore */ }
    if (!$('manualForm').hidden) hideCodeForm();
    $('scanTitle').textContent = t(scanTitleKey());
    $('scanner').classList.add('scanning');
    window.scrollTo({ top: 0 });
    fitCam();                                                            // v3.12
    if (stream) { camResume(); return Promise.resolve(); }               // v3.15: Next product / Back from a sheet: no new start
    // only when the camera could not start (not when a code was already found: that lookup takes the step back itself)
    return startCamera().then(r => {
      if (r === 'blocked' && history.state && history.state.view === 'scan') { showNf('blk', '', true); return; }   // v3.13: Back = the screen before
      if (r === 'blocked') { toast(t('toast.camBlocked')); return; }
      if (r === 'fail' && history.state && history.state.view === 'scan') { try { history.back(); } catch (e) { /* ignore */ } }
    });
  }
  async function startCamera() {
    if (stream || camStarting) return 'busy';                            // a second quick tap does nothing
    camStarting = true;
    const gen = ++camGen;
    try { return await openCamera(gen); } finally { if (gen === camGen) camStarting = false; }   // v2.60: 'ok' | 'fail' | 'cancel' | 'code'
  }
  const camCancelled = gen => gen !== camGen || currentTab !== 'scan' || document.hidden;
  async function openCamera(gen) {
    // v2.53: browsers without a built-in barcode reader (iPhone Safari, Firefox, phones without it)
    // use the app's own reader (barcode.js). It reads EAN-13, EAN-8, UPC-A and UPC-E, also offline.
    const wanted = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
    let own = !('BarcodeDetector' in window), formats = wanted;
    if (!own) {
      try {
        const supported = await BarcodeDetector.getSupportedFormats();
        formats = wanted.filter(f => supported.includes(f));
        if (!formats.length) own = true;
      } catch (e) { /* use the default list */ }
      if (camCancelled(gen)) return 'cancel';
    }
    if (own && !window.LCBarcode) {
      toast(t('toast.noBarcodeApi'));
      showCodeForm(true);
      return 'code';
    }
    let got;
    try {
      const video = own ? { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: { ideal: 'environment' } };
      got = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      if (camCancelled(gen)) return 'cancel';
      stopCamera();
      if (e && e.name === 'NotAllowedError') return 'blocked';         // v3.13: its own screen (openScan), not a 4 s note
      toast(t('toast.camFail'));
      return 'fail';
    }
    if (camCancelled(gen)) { got.getTracks().forEach(tr2 => tr2.stop()); return 'cancel'; }   // stopped or left while the camera opened
    stream = got;
    detector = own ? LCBarcode.detector() : new BarcodeDetector({ formats });
    const v = $('video');
    v.srcObject = stream;
    v.hidden = false;
    $('vfIdle').hidden = true;
    $('scanner').classList.add('scanning');
    try { await v.play(); } catch (e) { /* autoplay is allowed for muted video */ }
    // Torch button only when the phone camera has a light that the browser can switch.
    try {
      const track = stream.getVideoTracks()[0], caps = track && track.getCapabilities ? track.getCapabilities() : {};
      $('torchBtn').hidden = !caps.torch;
    } catch (e) { $('torchBtn').hidden = true; }
    scanLoop();
    camPill(camHold ? null : 'look');                                    // v3.12 (v3.15: not behind a result sheet)
    clearTimeout(camHelpT);
    camHelpT = setTimeout(() => { if (stream && gen === camGen && $('viewfinder').dataset.st === 'look') camPill('hard'); }, CAM_HELP_MS);
    fitCam();
    return 'ok';
  }

  async function toggleTorch() {
    const track = stream && stream.getVideoTracks()[0], b = $('torchBtn');
    if (!track) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    try {
      await track.applyConstraints({ advanced: [{ torch: on }] });
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('on', on);
    } catch (e) { toast(t('toast.torchFail')); }
  }

  async function scanLoop() {
    if (!stream || !detector) return;
    if (camHold) { clearTimeout(scanTimer); scanTimer = setTimeout(scanLoop, 300); return; }   // v3.15: a result sheet is open
    try {
      const v = $('video');
      if (v.readyState >= 2) {
        const codes = await detector.detect(v);
        if (!stream) return;                                             // v3.12: the camera was stopped while it looked
        const hit = codes.find(c => /^\d{8,14}$/.test(c.rawValue));
        if (hit) {
          if (navigator.vibrate) navigator.vibrate(60);
          // v3.12: the picture stops, the corners turn green and the number shows; the lookup starts CAM_FOUND_MS later
          // (stopCamera in that time = Back, a button, another tab: camGen changes and the lookup does not start)
          const code = hit.rawValue, gen = camGen;
          clearTimeout(camHelpT);
          try { v.pause(); } catch (e) { /* ignore */ }
          camPill('hit', code);
          camHitT = setTimeout(() => {
            if (gen !== camGen) return;
            buzzNext = true;
            camFind(code);                                               // v3.15: the camera stays; the result opens as a sheet over it
          }, CAM_FOUND_MS);
          return;
        }
      }
    } catch (e) { /* try again on the next frame */ }
    scanTimer = setTimeout(scanLoop, 200);
  }

  function stopCamera() {
    camGen++; camStarting = false;                                       // cancels a start that is still waiting
    clearTimeout(camHelpT); clearTimeout(camHitT); camPill(null);        // v3.12
    camHold = false; camFor = null; camNfOff();                          // v3.15
    if (camOpen || camStream) closeCam(true);
    clearTimeout(scanTimer);
    if (stream) stream.getTracks().forEach(tr2 => tr2.stop());
    stream = null;
    const v = $('video');
    v.srcObject = null;
    v.hidden = true;
    $('torchBtn').hidden = true;
    $('torchBtn').setAttribute('aria-pressed', 'false');
    $('torchBtn').classList.remove('on');
    $('vfIdle').hidden = false;
    $('scanner').classList.remove('scanning');
  }

  // ---------- v3.15 (user 9 Dec, scan flow; mockup line "A+B · camera start on · result sheet on · shutter in camera on · edges if weak") ----------
  // A code found by the camera: the camera stays (its picture stops) and the result opens as a sheet over it (the product bar, the
  // ring and the tiles; "Next product" / "Details"). Next product, a swipe down or Back = scan the next one at once (no new camera
  // start); Details or a tap on the card = the whole result (Back = the camera). Not found: the same camera takes a photo of the
  // list (read at once; the result is a sheet too). A typed code, Search and History open the whole result as before.
  let camHold = false, camFor = null, camReadFor = null, camNf = null, nfShooting = false;
  function scanTitleKey() { return camNf && !camNf.card ? 'label.title' : 'scan.title'; }   // v3.40: "Label" (the amber line says what to do)
  function camFind(code) {
    camFor = String(code); camHold = true; camReadFor = null;
    lookup(code);
  }
  const camSheetOk = () => currentTab === 'scan' && !!history.state && history.state.view === 'scan';
  function camResume() {
    camHold = false; camFor = null;
    const hi = camNf && camNf.hi;
    camNfOff();
    if (hi) { stopCamera(); $('scanner').classList.add('scanning'); fitCam(); startCamera(); return; }   // the photo settings: start again for barcodes
    const v = $('video'), gen = camGen;
    try { v.play(); } catch (e) { /* ignore */ }
    camPill('look');
    clearTimeout(camHelpT);
    camHelpT = setTimeout(() => { if (stream && gen === camGen && $('viewfinder').dataset.st === 'look') camPill('hard'); }, CAM_HELP_MS);
    fitCam();
    clearTimeout(scanTimer); scanLoop();
  }
  function edgeAgainRow(p) {                                            // shown when the photos of this read are still on the phone
    const row = el('div', { class: 'edgeagain', id: 'edgeAgainRow', hidden: true },
      el('button', { class: 'btn btn-ghost', id: 'edgeAgain', type: 'button', onclick: () => edgeAgain(p) }, icon(ICON.scan), el('span', { text: t('edge.again') })));
    readPhotosOf(p).then(l => { if (l.length) row.hidden = false; });
    return row;
  }
  const SH_TIPS = 3;
  let shTipCode = null, shTipOn = false;
  function sheetDress(r) {
    document.body.classList.add('rsheet'); r.classList.add('rsheet');
    $('scanner').hidden = false; $('rsScrim').hidden = false;
    r.prepend(el('div', { class: 'rsgrab', 'aria-hidden': 'true' }));
    r.append(el('div', { class: 'rsbar', id: 'rsBar' },
      el('button', { class: 'btn btn-primary', id: 'rsNext', type: 'button', onclick: sheetNext }, icon(ICON.bar), el('span', { text: t('btn.nextProduct') })),
      el('button', { class: 'btn btn-ghost sq', id: 'rsHome', type: 'button', 'aria-label': t('btn.home'), title: t('btn.home'), onclick: goHome }, icon(ICON.home))));   // v3.18: Details = a tap on the card
    // v3.41: the help line only for the first 3 products
    const c = state.current && state.current.p.code;
    if (shTipCode !== c) { const n = store.get('shTips', 0); shTipCode = c; shTipOn = n < SH_TIPS; if (shTipOn) store.set('shTips', n + 1); }
    if (shTipOn) r.append(el('p', { class: 'rshint', id: 'rsHint', text: t('sheet.hint') }));
    r.scrollTop = 0;
  }
  function sheetOff() {
    document.body.classList.remove('rsheet');
    const r = $('result'); r.classList.remove('rsheet'); r.style.transform = '';
    $('rsScrim').hidden = true;
  }
  function sheetNext() {
    if (history.state && history.state.sheet) { try { history.back(); return; } catch (e) { /* fall through */ } }
    scanNext();
  }
  function sheetDetails() {
    const p = state.current && state.current.p;
    if (!p) return;
    try { history.replaceState({ tab: 'scan', view: 'result', code: p.code }, ''); } catch (e) { /* ignore */ }
    stopCamera();
    renderResult(p);
    window.scrollTo({ top: 0 });
  }
  // the camera behind a sheet that opened without it (a read from the camera, the app back from the background): on, not scanning
  function camUnderSheet() {
    if (stream || camStarting) return;
    camHold = true;
    $('scanner').classList.add('scanning'); fitCam();
    startCamera();
  }
  // Not found: the same camera, now for a photo of the list (high resolution, focus, 2x as the label camera)
  function camNotFound(code) {
    camNf = { code: String(code), card: true };                          // v3.18: first the card "Not in the database"
    camHold = true;
    try { history.replaceState({ tab: 'scan', view: 'scan', nf: camNf.code }, ''); } catch (e) { /* ignore */ }
    const vf = $('viewfinder');
    clearTimeout(camHelpT);
    vf.classList.remove('hit'); vf.dataset.st = 'nf';
    $('vfPill').hidden = false; $('vfPillT').textContent = t('cam.nf');
    $('vfCode').hidden = false; $('vfCode').textContent = t('cam.nfCode', { code: camNf.code });
    $('vfShut').hidden = false;
    $('scanner').classList.add('camnf');
    nfCardOn(true);
    renderCamNf();
    try { $('video').play(); } catch (e) { /* ignore */ }
    camHiRes();
  }
  function renderCamNf() {
    if (!camNf) return;
    const n = pickPool().filter(x => !isBarcode(x.p.code)).length;
    $('camPick').hidden = !n; $('camPick').textContent = t('cam.pick', { n });
    $('vfShut').setAttribute('aria-label', t('cam.shut'));
    $('vfPillT').textContent = t(camNf.card ? 'cam.nf' : 'cam.nfList'); $('vfCode').textContent = t('cam.nfCode', { code: camNf.code });
    $('nfcCode').textContent = camNf.code;                               // v3.18: the card
    $('nfcPick').hidden = !n; $('nfcPick').textContent = t('cam.pick', { n });
    $('scanTitle').textContent = t(scanTitleKey());                     // v3.30
    const vf = $('viewfinder'), box = vf.querySelector('.vf-box');
    if (box && box.offsetParent) vf.style.setProperty('--nfcode', Math.round(box.getBoundingClientRect().bottom - vf.getBoundingClientRect().top - 18) + 'px');
  }
  // v3.18 (user 10 Dec, market test: "I want to get prompted with an easier to use and visual UI to go from that menu to the label
  // checker"; mockup line "1=A · button "Check the label" · dim 60%"): a not-found code first shows a card over the dimmed camera
  // (the camera runs on behind it): "Not in the database", the code, one big "Check the label", then "Type the list" and
  // "Checked it before? (N)". "Check the label" = the same camera for a photo of the list: an amber line on top, a tall frame
  // "Ingredient list" and the shutter.
  function nfCardOn(on) {
    const vf = $('viewfinder'), sc = $('scanner');
    vf.classList.toggle('nfcard', on); sc.classList.toggle('nfcard', on);
    vf.classList.toggle('nflist', !on && !!camNf); sc.classList.toggle('nflist', !on && !!camNf);
    $('nfCard').hidden = !on;
  }
  function camNfList() {
    if (!camNf) return;
    camNf.card = false;
    nfCardOn(false);
    renderCamNf();
    autoStart();                                                         // v3.31: the label camera opens: auto-shot after AUTO_WAIT
  }
  function camNfOff() {
    autoStop();                                                          // v3.31
    if (!camNf) return;
    camNf = null;
    $('scanTitle').textContent = t(scanTitleKey());                     // v3.30
    ['nfcard', 'nflist'].forEach(c => { $('viewfinder').classList.remove(c); $('scanner').classList.remove(c); });
    $('nfCard').hidden = true;
    $('scanner').classList.remove('camnf');
    $('vfShut').hidden = true; $('camPick').hidden = true;
    const vf = $('viewfinder'); if (vf.dataset.st === 'nf') { vf.dataset.st = ''; $('vfPill').hidden = true; $('vfCode').hidden = true; }
  }
  async function camHiRes() {
    const nf = camNf, tr = stream && stream.getVideoTracks()[0];
    if (!nf || !tr || !tr.applyConstraints) return;
    try { await tr.applyConstraints({ width: { ideal: 4096 }, height: { ideal: 2160 } }); nf.hi = true; } catch (e) { /* the picture stays as it is */ }
    try {
      const caps = tr.getCapabilities ? tr.getCapabilities() : {};
      if (caps.focusMode && caps.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      const sz = camStartZoom(caps);
      if (sz) await tr.applyConstraints({ advanced: [{ zoom: sz }] });
      nf.hi = true;
    } catch (e) { /* ignore */ }
  }
  async function stillOf(st, v) {
    const tr = st && st.getVideoTracks()[0];
    if (window.ImageCapture && tr) {
      try { const blob = await new ImageCapture(tr).takePhoto(); if (blob && blob.size > 1000) return blob; } catch (e) { /* use the video frame */ }
    }
    if (!v.videoWidth) return null;
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0);
    return new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
  }
  // the shutter: the sharpest of up to 3 pictures, read at once (no Check, no edges screen); the result is a sheet over the camera
  async function camNfShoot() {
    if (!camNf || !stream || nfShooting) return;
    autoHalt();                                                          // v3.31: one photo per opening (a tap, or the auto-shot)
    const strip = stripGrab($('video'), $('viewfinder'), stream);          // v3.34: for "Line up with photo 1" in the 2nd-photo camera
    nfShooting = true;
    const b = $('vfShut'); b.classList.add('busy');
    if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* ignore */ } }
    let best = null;
    try {
      for (let i = 0; i < 3 && stream && camNf; i++) {
        const blob = await stillOf(stream, $('video'));
        if (!blob) break;
        const sc = camTestScore('photo', await blobScore(blob), i);
        if (!best || sc > best.sc) best = { blob, sc };
        if (sc >= CAM_MIN) break;
      }
    } finally { nfShooting = false; b.classList.remove('busy'); }
    if (!best || !camNf) { if (camNf) autoShow(''); return; }          // v3.31: no photo: the camera stays, the auto-shot signs go
    const code = camNf.code;
    camReadFor = code;
    openLabel({ code });                                                 // the camera stops; Back from the result = the camera
    addPart(new File([best.blob], 'part1.jpg', { type: 'image/jpeg' }), null, null, null, true, strip);
    readParts();
  }
  // ---------- v3.31 (user 13 Dec "go with that plan and build it"; mockup "Auto-shot label camera"; level from the curve + blur measure) ----------
  // The label camera ("Photo of the list", not the barcode camera, not the "Your photos" camera) takes the photo by itself when the view
  // is sharp and still. Every AUTO_TICK ms: the live score (camScore, the middle of the picture, as the "Your photos" camera) is CAM_MIN+
  // AND at least AUTO_PEAK of the best score of the last AUTO_WIN ms AND the small grey picture (sweepFrame) moved less than the sweep's
  // "same view" limit SWEEP_MOVE from the first frame of the hold. All true for AUTO_HOLD ms in a row: "Hold still…", green corners and a
  // green ring that fills around the shutter; then exactly the shutter's path (camNfShoot) and "Photo taken · reading". One check that
  // fails = the ring starts again. Decided by default: no ring before AUTO_WAIT ms after the camera opens (time to aim), so the earliest
  // auto-shot is at AUTO_WAIT + AUTO_HOLD; one auto-shot per opening (a tap counts too); the shutter stays for a tap.
  const AUTO_HOLD = 500, AUTO_WAIT = 1000, AUTO_PEAK = 0.8, AUTO_WIN = 2000, AUTO_TICK = 100;
  let autoCam = null;                                                    // { t0, timer, samples [[t, score]], hold { t, th }, st, done }
  const autoOn = () => !navigator.webdriver || !!window.LC_AUTO;         // tests: on with LC_AUTO (the older tests tap the shutter themselves)
  function autoStart() {
    autoStop();
    if (!camNf || camNf.card) return;
    autoCam = { t0: Date.now(), samples: [], hold: null, st: '', done: false, timer: setInterval(autoTick, AUTO_TICK) };
  }
  function autoStop() {
    if (autoCam) clearInterval(autoCam.timer);
    autoCam = null;
    autoShow('');
  }
  function autoHalt() {                                                  // the photo is taken (tap or auto): no more auto-shots in this opening
    const a = autoCam;
    if (!a) return;
    a.done = true; clearInterval(a.timer);
    if (a.st !== 'shot') autoShow('');
  }
  function autoShow(st) {                                                // '' | 'hold' | 'shot'
    const ring = $('vfRing'), pill = $('vfAuto'), vf = $('viewfinder');
    if (autoCam) autoCam.st = st;
    vf.classList.toggle('autohold', !!st);
    if (!st) { ring.hidden = true; ring.classList.remove('on', 'full'); pill.hidden = true; pill.classList.remove('shot'); return; }
    if (st === 'hold') { ring.classList.remove('on', 'full'); ring.hidden = false; void ring.offsetWidth; ring.classList.add('on'); }   // fills in AUTO_HOLD (reduced motion: at once)
    else { ring.classList.remove('on'); ring.classList.add('full'); ring.hidden = false; }
    pill.classList.toggle('shot', st === 'shot'); pill.hidden = false;
    $('vfAutoT').textContent = t(st === 'shot' ? 'auto.taken' : 'auto.hold');
  }
  function autoTick() {
    const a = autoCam, v = $('video');
    if (!a || a.done) return;
    const reset = () => { a.hold = null; if (a.st) autoShow(''); };
    if (!camNf || camNf.card || !stream || !autoOn() || nfShooting || document.hidden || v.readyState < 2 || !v.videoWidth) { reset(); return; }
    const now = Date.now();
    let sc, th;
    try { sc = camTestScore('auto', camScore(v, v.videoWidth, v.videoHeight).sc); th = sweepFrame(v).th; } catch (e) { return; }
    a.samples.push([now, sc]);
    while (a.samples.length && now - a.samples[0][0] > AUTO_WIN) a.samples.shift();
    const peak = Math.max(...a.samples.map(x => x[1]));
    if (now - a.t0 < AUTO_WAIT || !(sc >= CAM_MIN && sc >= AUTO_PEAK * peak)) { reset(); return; }
    const move = !a.hold ? 0 : navigator.webdriver && typeof window.LC_MOVE === 'number' ? window.LC_MOVE : thumbDiff(th, a.hold.th);   // tests: LC_MOVE
    if (!a.hold || move >= SWEEP_MOVE) { a.hold = { t: now, th }; autoShow('hold'); return; }   // a new view: the ring starts again
    if (now - a.hold.t < AUTO_HOLD) return;
    a.done = true; clearInterval(a.timer);
    autoShow('shot');
    const f = $('vfFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    if (navigator.webdriver) window.LC_AUTO_SHOT = (window.LC_AUTO_SHOT || 0) + 1;   // tests
    camNfShoot();
  }
  function camNfTo(fn) {                                                 // "Checked it before?" / "Type the list": the v3.13 screen does it
    if (!camNf) return;
    const code = camNf.code;
    showNf('nf', code, true);
    fn();
  }

  // ---------- My list: avoid list ----------
  function renderAvoid() {
    const own = ownIn('own'), groups = state.avoid.filter(i => (i.preset ? presetBy(i.preset) : kOf(i) !== 'own'));   // v3.42: My words | the names in Food, Cosmetics, Diet
    const row = item => {
      const ps = item.preset ? presetBy(item.preset) : null, name = ps ? inLang(ps.name) : cap(termsOf(item)[0]);
      const list = itemTerms(item).split(',').map(x => x.trim()).filter((x, i, a) => x && nrm(x) !== nrm(name) && a.findIndex(y => nrm(y) === nrm(x)) === i), note = ps && ps.carb ? ketoNote(ps) + ' ' : '';
      const few = note + list.slice(0, 8).join(', ') + (list.length > 8 ? ' ' + t('qa.more', { n: list.length - 8 }) : ''), small = list.length ? el('small', { text: few }) : null;
      return el('li', { class: 'lrow' },
        el('button', { class: 'lt own', type: 'button', 'aria-expanded': 'false', disabled: small ? null : true, onclick: e => { const b = e.currentTarget, on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(on)); small.textContent = on ? note + list.join(', ') : few; } },
          el('span', { text: name }), small),
        el('button', { class: 'iconbtn', type: 'button', 'aria-label': t('list.remove') + ': ' + name, onclick: () => removeAvoid(item.id, true) }, icon(ICON.close)));
    };
    $('avoidList').replaceChildren(...own.map(row));
    $('avoidGroups').replaceChildren(...groups.map(row)); $('avoidGroupsH').hidden = !groups.length;
    $('avoidEmpty').hidden = own.length > 0;
    renderListCards();
    renderProfile();

    const have = new Set(state.avoid.map(i => i.text.split(',')[0].trim().toLowerCase()));
    // First chip = "I avoid fragrance" (same as the old switch: perfume + the fragrance allergens turn red)
    const frag = el('button', { type: 'button', class: 'frag-chip', 'aria-pressed': String(!!state.avoidFragrance), 'aria-label': t('frag.label'),
      text: (state.avoidFragrance ? '✓ ' : '+ ') + t('frag.chip'), onclick: () => setFragrance(!state.avoidFragrance) });
    $('picks').replaceChildren(frag, ...QUICK_PICKS
      .filter(p => !have.has(p.split(',')[0].trim().toLowerCase()))
      .map(p => el('button', { type: 'button', text: '+ ' + p.split(',')[0], onclick: () => addAvoid(p) })));
  }

  function setFragrance(on) {
    state.avoidFragrance = on;
    store.set('avoidFragrance', on);
    renderAvoid();
    settingsChanged();
  }

  function settingsChanged() {
    verdictCache.clear();
    renderStart();
    if (!$('searchPanel').hidden) renderSearch();
    if (state.current) renderResult(state.current.p);
    renderFavs();
    renderHistory();
  }

  function addAvoid(text, k) {
    const clean = String(text || '').split(',').map(s => s.trim()).filter(Boolean).join(', ');
    if (!clean) return;
    state.avoid.push(Object.assign({ id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6), text: clean }, k ? { k } : {}));
    store.set('avoid', state.avoid);
    renderAvoid();
    settingsChanged();
    toast(t('toast.added', { name: clean.split(',')[0] }));
  }

  function removeAvoid(id, undo) {
    const at = state.avoid.findIndex(i => i.id === id), item = state.avoid[at];
    state.avoid = state.avoid.filter(i => i.id !== id);
    store.set('avoid', state.avoid);
    renderAvoid();
    settingsChanged();
    // v2.57 (review): "Remove" in My list can be undone for a few seconds
    if (undo && item) toast(t('undo.removed', { name: termsOf(item)[0] }), { label: t('undo.btn'), run: () => {
      if (state.avoid.some(i => i.id === item.id)) return;
      state.avoid.splice(Math.min(at, state.avoid.length), 0, item);
      store.set('avoid', state.avoid); renderAvoid(); settingsChanged();
    } });
  }

  // ---------- v2.41: profile chips (top of the Profile tab) ----------
  const presetItem = ps => state.avoid.find(i => i.preset === ps.key || (ps.legacy && termsOf(i)[0].toLowerCase() === ps.legacy));
  // v2.67: a group added earlier gets the names added later (Seed oils in more languages). Groups are added and removed
  // whole, never edited, so the stored text is the group name + the group's names.
  function refreshPresets() {
    let changed = false;
    for (const it of state.avoid) {
      if (!it || typeof it.text !== 'string') continue;
      // v2.69: a group from before v2.41 has no key, only its first name ("palm oil"): it gets the key and the new names too
      const first = (termsOf(it)[0] || '').toLowerCase();
      if (!first) continue;
      const ps = ALL_PRESETS.find(x => x.key === it.preset || (!it.preset && x.legacy && x.legacy === first));
      if (!ps) continue;
      if (!it.preset) { it.preset = ps.key; changed = true; }
      const want = ps.only ? termsOf(it)[0] : termsOf(it)[0] + ', ' + ps.terms;
      if (it.text !== want) { it.text = want; changed = true; }
    }
    if (changed) store.set('avoid', state.avoid);
    return changed;
  }
  function togglePreset(ps) {
    const it = presetItem(ps);
    if (it) { removeAvoid(it.id); return; }
    const nm = inLang(ps.name).toLowerCase().replace(/,/g, '');
    state.avoid.push({ id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6), text: ps.only ? nm : nm + ', ' + ps.terms, preset: ps.key });   // v3.42: the names of groups.js are not copied
    store.set('avoid', state.avoid);
    renderAvoid();
    settingsChanged();
    toast(t('toast.added', { name: ps.name[LANG] || ps.name.en }));
  }
  function pchip(on, label, onclick, extra) {
    return el('button', Object.assign({ type: 'button', class: 'pchip' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick }, extra || {}),
      el('span', { class: 'pmark', 'aria-hidden': 'true', text: on ? '✓' : '+' }), label);
  }
  // v2.82 (user 3 Dec, mockup "P3 on"): what you had chosen when the screen opened comes first in each group, and the heading
  // counts it ("Allergens · 2 chosen"). The order stays while you tap (no jumping); it is fresh on the next visit.
  let profFirst = null;
  // v2.52 (user OK 28 Nov): first start for a new person: language, allergens and "a guide, not medical advice".
  // Someone who used the app before (products, allergens, list or history) never sees it.
  function needsSetup() {
    if (store.get('setupDone', false)) return false;
    const used = Object.keys(state.products || {}).length || (state.allergens.food || []).length || (state.avoid || []).length || (state.history || []).length;
    if (used) { store.set('setupDone', true); return false; }
    return true;
  }
  function renderSetup() {
    $('setupLang').replaceChildren(...[['en', 'English'], ['de', 'Deutsch'], ['bg', 'Български']].map(([v, n]) => pchip(LANG === v, n, () => { setLanguage(v); renderSetup(); }, { lang: v, 'data-l': v })));
    const mine = state.allergens.food;
    const all = LCDB.foodAllergens(LANG).sort((x, y) => (ALG_TOP.indexOf(x.id) + 99) % 99 - (ALG_TOP.indexOf(y.id) + 99) % 99);
    $('setupAlg').replaceChildren(...all.map(x => pchip(mine.includes(x.id), cap(x.name), () => {
      state.allergens.food = mine.includes(x.id) ? mine.filter(i => i !== x.id) : mine.concat(x.id);
      store.set('allergens', state.allergens);
      renderAllergens(); renderProfile(); settingsChanged(); renderSetup();
    }, { 'data-p': x.id })));
    packChips($('setupAlg'));
  }  // v2.52: put the chips in the fewest rows and let each row fill the width.
  // The most common allergens (list order) stay in the top rows.
  function packChips(box) {
    const chips = [...box.querySelectorAll('.pchip')];
    box.classList.remove('packed'); box.replaceChildren(...chips);
    const W = box.clientWidth, n = chips.length;
    if (!W || !n) return;
    const gap = parseFloat(getComputedStyle(box).columnGap) || 0, cap = W + gap + 0.5;
    const w = chips.map(c => Math.ceil(c.getBoundingClientRect().width) + gap);
    const big = chips.map((_, i) => i).sort((a, b) => w[b] - w[a]);
    const score = rows => rows.map(r => r.slice().sort((a, b) => a - b)).sort((a, b) => a[0] - b[0])
      .reduce((s, r, ri) => s + r.reduce((t, i) => t + ri * 2 ** (n - i), 0), 0);   // top item first, then the next …
    let best = null, bestScore = Infinity, nodes = 0;
    const bins = [], used = [];
    const dfs = (k, max) => {
      if (++nodes > 40000) return;
      if (k === n) { const sc = score(bins); if (sc < bestScore) { bestScore = sc; best = bins.map(b => b.slice()); } return; }
      const i = big[k];
      for (let b = 0; b < bins.length; b++) {
        if (used[b] + w[i] > cap) continue;
        bins[b].push(i); used[b] += w[i]; dfs(k + 1, max); bins[b].pop(); used[b] -= w[i];
      }
      if (bins.length < max) { bins.push([i]); used.push(w[i]); dfs(k + 1, max); bins.pop(); used.pop(); }
    };
    const total = w.reduce((a, b) => a + b, 0);
    for (let max = Math.ceil(total / cap); !best && max <= n; max++) { nodes = 0; dfs(0, max); }
    if (!best) return;
    const rows = best.map(r => r.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
    box.replaceChildren(...rows.map(r => el('div', { class: 'prow' }, ...r.map(i => chips[i]))));
    box.classList.add('packed');
  }

  function openSetup() { $('setup').hidden = false; document.body.classList.add('setup-open'); renderSetup(); }
  function closeSetup() {
    store.set('setupDone', true); $('setup').hidden = true; document.body.classList.remove('setup-open');
    if (store.get('camStart', true) && currentTab === 'scan' && !$('scanner').hidden && !stream && !(history.state && history.state.view)) openScan();   // v3.15
  }
  // v2.52: legal notice (Offenlegung). Filled in with the user's name and place; empty = the line stays hidden.
  const LEGAL = { owner: '', place: '' };
  function renderLegal() {
    const el2 = $('legalOwner');
    if (!el2) return;
    el2.hidden = !(LEGAL.owner && LEGAL.place);
    if (!el2.hidden) el2.textContent = t('legal.owner', { owner: LEGAL.owner, place: LEGAL.place });
  }
  const ketoNote = ps => t('diet.carbWhy', { max: ps.carb, ml: numL(ps.carbMl) });
  // v3.42 (mockup 4 A): each group shows only what you chose and a "+". "+" shows the other choices, the same button ("−") closes the group
  // again (user 17 Dec: "able to press again and close it leaving only your selected visible"). What you switch off stays in view until then.
  const profOpen = new Set();
  const algSorted = () => LCDB.foodAllergens(LANG).sort((x, y) => (ALG_TOP.indexOf(x.id) + 99) % 99 - (ALG_TOP.indexOf(y.id) + 99) % 99);
  function toggleAllergen(id) {
    const mine = state.allergens.food;
    state.allergens.food = mine.includes(id) ? mine.filter(i => i !== id) : mine.concat(id);
    store.set('allergens', state.allergens);
    renderAllergens(); renderProfile(); settingsChanged();
  }
  function toggleVegan() { state.vegan = !state.vegan; store.set('vegan', state.vegan); renderProfile(); settingsChanged(); }
  // every ready choice: { k, g: group, on, name, names: to search, go }
  function profChoices() {
    const all = l => [...new Set(['en', 'de', 'bg'].map(l))], out = [];
    if (DBINFO) {
      const by = {}; for (const l of ['en', 'de', 'bg']) for (const x of LCDB.foodAllergens(l)) (by[x.id] = by[x.id] || []).push(x.name);
      for (const x of algSorted()) out.push({ k: 'a:' + x.id, g: 'profAlg', p: x.id, on: state.allergens.food.includes(x.id), name: cap(x.name), names: by[x.id], go: () => toggleAllergen(x.id) });
    }
    const preset = (g, ps) => ({ k: 'p:' + ps.key, g, p: ps.key, on: !!presetItem(ps), name: inLang(ps.name), names: all(l => ps.name[l]), terms: ps.terms, go: () => togglePreset(ps) });
    PRESETS.food.forEach(ps => out.push(preset('profFood', ps)));
    out.push({ k: 'frag', g: 'profCos', p: 'frag', on: !!state.avoidFragrance, name: t('prof.frag'), names: all(l => (TEXT[l] || {})['prof.frag'] || ''), go: () => setFragrance(!state.avoidFragrance) });
    PRESETS.cos.forEach(ps => out.push(preset('profCos', ps)));
    out.push({ k: 'vegan', g: 'profDiet', p: 'vegan', on: !!state.vegan, name: t('prof.vegan'), names: all(l => (TEXT[l] || {})['prof.vegan'] || ''), go: toggleVegan });
    PRESETS.diet.forEach(ps => out.push(Object.assign(preset('profDiet', ps), { terms: '' })));
    return out;
  }
  const choiceChip = c => pchip(c.on, c.name, c.go, { 'data-p': c.p });
  // v3.42 (user 17 Dec: "add a search for food so you can add the foods there, the my words should be for extra things"): a name added in
  // Food or Cosmetics is a chip there (item.k = 'food' | 'cos'); "My words" keeps only what you typed there ('own'). A word from before
  // v3.42 has no k: a known food or additive goes to Food, a known cosmetic ingredient to Cosmetics, the rest stays in My words.
  const guessK = new Map();
  function kOf(i) {
    if (i.k) return i.k;
    if (!DBINFO) return 'own';
    if (!guessK.has(i.text)) {
      let k = 'own';
      try { const w = termsOf(i).filter(x => !x.includes('*'));
        if (w.some(x => LCDB.checkFood(x, LANG).additives.length || LCDB.knownFood(x))) k = 'food';
        else if (w.some(x => { const r = LCDB.checkCosmetic(x, LANG); return r.length === 1 && r[0].found; })) k = 'cos';
      } catch (e) { /* stays in My words */ }
      guessK.set(i.text, k);
    }
    return guessK.get(i.text);
  }
  const ownIn = k => state.avoid.filter(i => !i.preset && kOf(i) === k);
  const ownChip = i => pchip(true, cap(termsOf(i)[0]), () => removeAvoid(i.id, true), { 'data-i': i.id });
  const FOOD_KIND = [['ls.kSugar', ['sugar', 'gfs', 'sweet', 'malto']], ['ls.kFat', ['palm', 'seed', 'hard']], ['ls.kAdd', ['msg', 'yeast', 'flav', 'colour', 'pres', 'nitrite', 'emul', 'phos', 'carr', 'starch', 'bha']], ['ls.kAnimal', ['pork', 'gel', 'insect']], ['ls.kOther', ['caff', 'alc', 'onion']]];
  const PROF = [['profAlg', 'prof.alg', ''], ['profFood', 'ls.food', 'food'], ['profCos', 'ls.cos', 'cos'], ['profDiet', 'prof.diet', ''], ['profOwn', 'ls.words', 'own']];
  function renderProfile() {
    if (!$('profile')) return;
    const list = profChoices(), any = state.avoid.some(i => !i.preset) || state.allergens.cos.length || list.some(c => c.on);
    if (!profFirst) {                                                     // a fresh visit: your choices first; nothing chosen yet = all choices show
      profFirst = new Set(list.filter(c => c.on).map(c => c.k)); profOpen.clear();
      if (!any) ['profAlg', 'profFood', 'profCos', 'profDiet'].forEach(g => profOpen.add(g));
    }
    $('profHint').hidden = !!any;
    for (const [g, title, k] of PROF) {
      const mine = list.filter(c => c.g === g), open = profOpen.has(g), first = mine.filter(c => profFirst.has(c.k)), rest = mine.filter(c => !profFirst.has(c.k));
      // the button + / − is in the title line (the chips fill their rows)
      const old = $(g + 'Add'), tog = el('button', { type: 'button', class: 'padd', id: g + 'Add', 'aria-expanded': String(open), 'aria-controls': g, 'aria-label': t(open ? 'ls.less' : 'ls.add', { g: t(title) }), onclick: () => {
        if (open) { profOpen.delete(g); mine.forEach(c => (c.on ? profFirst.add(c.k) : profFirst.delete(c.k))); } else profOpen.add(g);
        const f = $(g + 'Find'); if (f) f.value = '';
        renderProfile(); const b = $(g + 'Add'); if (b) b.focus({ preventScroll: true });
        if (!open && g === 'profOwn') $('ownInput').focus();
      } }, icon(open ? 'M6 12h12' : ICON.plus));
      if (old) old.replaceWith(tog); else $(g + 'H').append(tog);
      const box = $(g + 'Box'); if (box) box.hidden = !open;
      const mineOwn = k ? ownIn(k).map(ownChip) : [], fr = g === 'profCos' ? state.allergens.cos : [];
      const frs = fr.length && fr.length <= 8 ? COS_ALLERGENS.filter(a => fr.includes(a.ref)).map(fragChip) : [];
      const extra = g === 'profCos' && (open || fr.length > frs.length) ? [el('button', { type: 'button', class: 'pchip more' + (fr.length ? ' on' : ''), id: 'fragsOpen', onclick: () => openList('cosAlgBox') },
        t('ls.fragsN', { n: fr.length > frs.length ? fr.length : COS_ALLERGENS.length || 77 }), icon(ICON.chev, 'chev'))] : [];
      const on = first.concat(open ? [] : rest.filter(c => c.on)).map(choiceChip).concat(mineOwn, frs), chips = on.concat(open ? rest.map(choiceChip) : [], extra);
      $(g).hidden = !chips.length;
      // open: your choice first, then the others in full rows; foods by kind
      const part = (name, ch) => (ch.length ? [...(name ? [el('p', { class: 'pkind', text: t(name) })] : []), el('div', { class: 'pchips pk' }, ...ch)] : []);
      $(g).classList.toggle('open', open);                               // before the chips are measured
      if (!open) $(g).replaceChildren(...chips);
      else { $(g).replaceChildren(...part('', on), ...(g === 'profFood' ? FOOD_KIND.flatMap(([kn, keys]) => part(kn, rest.filter(c => keys.includes(c.p)).map(choiceChip))) : part('', rest.map(choiceChip).concat(extra))));
        [...$(g).querySelectorAll('.pk')].slice(on.length ? 1 : 0).forEach(packChips); }
      if (box && k !== 'own') renderFind(g);
    }
  }
  function fragChip(a) { const on = state.allergens.cos.includes(a.ref); return pchip(on, niceName(a.name), () => { state.allergens.cos = on ? state.allergens.cos.filter(x => x !== a.ref) : state.allergens.cos.concat(a.ref); store.set('allergens', state.allergens); renderAllergens(); renderProfile(); settingsChanged(); }, { 'data-fr': a.ref }); }

  // ---------- v3.42: search in Food and in Cosmetics ----------
  let findT = 0;
  // the ingredient with its names in the other label languages: "cinnamon" -> "Zimt", "канела" ... and German / Hungarian words that hold it ("Zimtpulver")
  function linkTerms(g, shown) {
    const names = LINKS.groups[g].flat(), en = LINKS.groups[g][0] || [], seen = new Set([LCDB.norm(shown)]), out = [shown];
    const add = n => { if (!seen.has(n) && !n.split(' ').some((w, i, a) => a.length > 1 && seen.has(w) && w.length > 3)) { seen.add(n); out.push(n); } };
    names.forEach(add);
    if (en.length) { const re = new RegExp('(?:^| )(?:' + en.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?= |$)');
      for (const x of LINKS.groups) { if (out.length > 150) break; if (x !== LINKS.groups[g] && (x[0] || []).some(n => re.test(n))) [1, 10].forEach(l => (x[l] || []).forEach(add)); } }
    return out.join(', ');
  }
  function findNames(q) {   // additives and ingredients that start with the letters -> [{ name, sub, text or g }]
    const nq = LCDB.norm(q), out = [], seen = new Set(); if (nq.length < 2) return out;
    const addE = (e, s) => {
      const k = String(e).toUpperCase(); if (seen.has(k)) return; seen.add(k);
      const a = LCDB.checkFood(k, LANG).additives[0], name = a && a.name && LCDB.norm(a.name) !== LCDB.norm(k) ? cap(a.name) : k;
      out.push({ name, sub: name === k ? '' : k, text: name.replace(/,/g, ' ') + (name === k ? '' : ', ' + k.toLowerCase()), s });
    };
    for (const h of LCDB.suggestNames(q, 'food', 12, LANG).filter(x => x.e).slice(0, 4)) addE(h.e, LCDB.norm(h.name) === nq || LCDB.norm(h.e) === nq ? 0 : 1.4);
    if (LINKS) {
      const li = LINK_LANGS.indexOf(LANG), hits = new Map();
      for (const [n, ids] of LINKS.byName) {
        const s = n === nq ? 0 : n.startsWith(nq) ? 1 : n.includes(' ' + nq) ? 3 : -1; if (s < 0) continue;
        for (const [g, l] of ids) { const v = s + n.length / 100 + (l === li ? 0 : l < 3 ? 0.1 : 0.5), o = hits.get(g); if (!o || v < o.v) hits.set(g, { v, n }); }
      }
      for (const [g, x] of [...hits].sort((a, b) => a[1].v - b[1].v).slice(0, 14)) {
        const e = LINKS.groups[g].flat().find(n => /^e\d{3,4}[a-z]?$/.test(n)); if (e) { addE(e, x.v); continue; }   // an additive: its number finds every name
        const mine = (LINKS.groups[g][li] || [])[0] || x.n, name = x.n === nq && (LINKS.groups[g][li] || []).includes(x.n) ? cap(q.trim()) : showName(mine), k = LCDB.norm(name);
        if (seen.has(k)) continue; seen.add(k);
        out.push({ name, g, s: x.v, sub: [...new Set([0, 1, 2].map(l => (LINKS.groups[g][l] || [])[0]).concat(x.n).filter(n => n && n !== k).map(showName))].slice(0, 3).join(' · ') });
      }
    }
    const num = x => /^e\d/.test(nq) ? parseInt((x.sub || x.name).slice(1), 10) || 0 : 0;   // E33 → E330, E331 …
    return out.sort((a, b) => num(a) - num(b) || a.s - b.s).slice(0, 7);
  }
  const ownItem = name => state.avoid.find(i => !i.preset && LCDB.norm(termsOf(i)[0]) === LCDB.norm(name));
  // what you type in the field of Food / Cosmetics: the chips of that group that fit, then names of the app; the last one = the word as typed
  function renderFind(g) {
    const f = $(g + 'Find'), box = $(g + 'Res'), q = f ? f.value.trim() : '', food = g === 'profFood', on = profOpen.has(g) && q.length >= 2;
    if (!f) return;
    box.hidden = !on; $(g).classList.toggle('finding', on);
    if (!on) { box.replaceChildren(); return; }
    const nq = LCDB.norm(q), start = n => { const x = LCDB.norm(n); return x.startsWith(nq) || x.includes(' ' + nq); };
    const hits = nq ? profChoices().filter(c => c.g === g && (c.names.some(start) || (nq.length >= 3 && c.terms && c.terms.split(',').some(x => LCDB.norm(x).startsWith(nq))))) : [];
    const rows = food ? findNames(q) : LCDB.suggestNames(q, 'cosmetic', 8, LANG).map(x => ({ name: niceName(x.name), text: niceName(x.name).replace(/,/g, ' ') }));
    const frag = food || nq.length < 3 ? [] : COS_ALLERGENS.filter(a => a.names.some(n => LCDB.norm(n).startsWith(nq))).slice(0, 3), fn = new Set(frag.map(a => LCDB.norm(a.name)));
    const chip = (name, sub, text) => { const it = ownItem(name), b = pchip(!!it, name, () => { if (it) removeAvoid(it.id, true); else addAvoid(text(), food ? 'food' : 'cos'); }); if (sub) b.append(el('small', { text: sub })); return b; };
    const plain = cap(q.split(',')[0].trim()), same = rows.some(r => LCDB.norm(r.name) === LCDB.norm(plain)) || hits.some(c => LCDB.norm(c.name) === LCDB.norm(plain)) || fn.has(LCDB.norm(plain)), wait = food && !LINKS && linksTask;
    box.replaceChildren(...hits.map(choiceChip), ...frag.map(fragChip), ...rows.filter(r => !fn.has(LCDB.norm(r.name)) && !hits.some(c => LCDB.norm(c.name) === LCDB.norm(r.name))).map(r => chip(r.name, /^E\d/.test(r.sub || '') ? r.sub : '', () => (r.g === undefined ? r.text : linkTerms(r.g, r.name)))),
      ...(same || !plain || !nq || wait ? [] : [chip(plain, t('ls.justThis'), () => q)]));
  }
  function initFind() {
    for (const g of ['profFood', 'profCos']) {
      const f = $(g + 'Find'), load = () => { if (g === 'profFood' && !LINKS) linksLoad().then(() => renderFind(g)); };
      f.addEventListener('focus', load);
      f.addEventListener('input', () => { load(); clearTimeout(findT); findT = setTimeout(() => renderFind(g), f.value.trim() ? 120 : 0); });
      f.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); f.blur(); } else if (e.key === 'Escape') { f.value = ''; renderFind(g); } });
    }
    $('ownForm').addEventListener('submit', e => { e.preventDefault(); const f = $('ownInput'); if (f.value.trim()) { addAvoid(f.value, 'own'); f.value = ''; f.focus(); } });
    let rw = 0; window.addEventListener('resize', () => { if (innerWidth !== rw && currentTab === 'list') { rw = innerWidth; renderProfile(); } });
  }

  // ---------- My list: allergens ----------
  let COS_ALLERGENS = [];

  function tick(id, checked, label, sub, onchange) {
    return el('label', { 'data-search': (label + ' ' + (sub || '')).toLowerCase() },
      el('input', { type: 'checkbox', checked, onchange }),
      el('span', {}, label, sub ? el('span', { class: 'sub', text: ' ' + sub }) : null));
  }

  function renderAllergens() {
    if (!DBINFO) return;
    // v3.14 (user 9 Dec, "EU 14 list off"): the second list of the 14 food allergens is gone; the chips in My lists have all 14
    if (!COS_ALLERGENS.length) COS_ALLERGENS = LCDB.cosAllergens();
    const list = $('cosAlgList');
    list.classList.add('long');
    list.replaceChildren(...COS_ALLERGENS.map(a => {
      const others = a.names.filter(n => n !== a.name).map(niceName);
      return tick(a.ref, state.allergens.cos.includes(a.ref), niceName(a.name), others.length ? '(' + others.slice(0, 2).join(', ') + ')' : null, e => {
        state.allergens.cos = state.allergens.cos.filter(x => x !== a.ref);
        if (e.target.checked) state.allergens.cos.push(a.ref);
        store.set('allergens', state.allergens);
        updateAllergenCounts();
        settingsChanged();
      });
    }));
    filterCosAllergens();
    updateAllergenCounts();
  }

  function filterCosAllergens() {
    const q = $('cosAlgSearch').value.trim().toLowerCase();
    $('cosAlgList').querySelectorAll('label').forEach(l => { l.hidden = !!q && !l.dataset.search.includes(q); });
  }

  // v2.36: the short line under each My list card title, so the closed cards still say what is inside
  function renderListCards() {
    if (!$('taughtRow')) return;
    const n = Object.keys(state.taught).length;
    $('taughtRow').hidden = !n; $('taughtCount').textContent = String(n);
  }

  function updateAllergenCounts() {
    $('cosAlgCount').textContent = state.allergens.cos.length + ' / ' + COS_ALLERGENS.length;
    $('cosAlgClear').hidden = state.allergens.cos.length === 0;
    renderListCards();
    renderProfile();
  }

  // ---------- My list: what the app checks ----------
  function renderRules() {
    renderSources();
    const box = $('rulesBox');
    if (DBINFO === null) { box.replaceChildren(el('p', { class: 'minor', text: t('status.dbLoading') })); return; }
    if (!DBINFO) { box.replaceChildren(el('p', { class: 'minor', text: t('status.dbFail') })); return; }
    const m = META();
    box.replaceChildren(
      el('ul', { class: 'levels' }, m.levelOrder.map(lv => el('li', {},
        el('span', { class: 'dot g-' + LEVEL_GROUP[lv] }),
        el('div', {}, el('strong', { text: levelName(lv) }), el('span', { text: t('rules.lv.' + lv) }))))),
      el('h4', { class: 'rules-sub', text: t('rules.curated') }),
      el('ul', { class: 'rulelist' }, Object.values(m.curated).map(c => el('li', {},
        el('span', { class: 'lvl g-' + LEVEL_GROUP[c.lv], text: levelName(c.lv) + ': ' }), tr(c),
        el('span', { class: 'src' }, t('d.source') + ': ', link(c.src.url, c.src.label)))).concat(
        // v2.72: rules that live in the app (not in db-meta.json)
        el('li', {}, el('span', { class: 'lvl g-red', text: t('chip.b') + ': ' }), t('rules.annex'),
          el('span', { class: 'src' }, t('d.source') + ': ', link(ANNEX3_URL, 'Regulation (EC) 1925/2006, Annex III'))),
        el('li', {}, el('span', { class: 'lvl g-orange', text: t('tag.recall') + ': ' }), t('rules.recall'),
          el('span', { class: 'src' }, t('d.source') + ': ', link('https://ec.europa.eu/safety-gate-alerts/screen/webReport', 'EU Safety Gate'))))),
      // v2.70: the sources are in their own Settings row ("Sources", renderSources)
      el('p', { class: 'minor', text: t('rules.version', { v: m.version, c: DBINFO.cosmetics.toLocaleString(LOCALE[LANG]), a: DBINFO.additives }) })
    );
  }

  // v2.70 (user 30 Nov: "Add a separate category in settings - sources? List everything in detail with links"):
  // every source the app uses, what it takes from it, licence and date (the data dates come from the database file).
  const SOURCES = [
    ['gProd', [
      { id: 'off', name: 'Open Food Facts', url: 'https://world.openfoodfacts.org', lic: 'ODbL' },
      { id: 'obf', name: 'Open Beauty Facts', url: 'https://world.openbeautyfacts.org', lic: 'ODbL' },
      { id: 'own', name: 'Label Check', url: 'https://github.com/harisonbd/label-check/blob/main/data/products.json' }]],
    ['gIngr', [
      { id: 'cosing', meta: 'cosing', name: 'EU CosIng', url: 'https://ec.europa.eu/growth/tools-databases/cosing/' },
      { id: 'fad', meta: 'fad', name: 'EU food additives database', url: 'https://ec.europa.eu/food/food-feed-portal/screen/food-additives/search' },
      { id: 'names', meta: 'off', name: 'Open Food Facts taxonomies', url: 'https://github.com/openfoodfacts/openfoodfacts-server/tree/main/taxonomies', lic: 'ODbL' },
      { id: 'ed', meta: 'ed', name: 'EU endocrine disruptor lists (edlists.org)', url: 'https://edlists.org/the-ed-lists' },
      { id: 'iarc', meta: 'iarc', name: 'IARC Monographs (WHO)', url: 'https://monographs.iarc.who.int/list-of-classifications/' },
      { id: 'eu14', meta: 'eu14', name: 'Regulation (EU) 1169/2011, Annex II', url: 'https://eur-lex.europa.eu/eli/reg/2011/1169/oj' },
      { id: 'ema', date: '2026-11-28', name: 'EMA / European Commission: excipients annex', url: 'https://www.ema.europa.eu/en/annex-european-commission-guideline-excipients-labelling-package-leaflet-medicinal-products-human' },
      { id: 'efsa', date: '2026-11-28', name: 'EFSA: Tolerable Upper Intake Levels', url: 'https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf' },
      { id: 'annex3', date: '2026-12-01', name: 'Regulation (EC) 1925/2006, Annex III', url: 'https://eur-lex.europa.eu/eli/reg/2006/1925/oj' },
      { id: 'sg', name: 'EU Safety Gate', url: 'https://ec.europa.eu/safety-gate-alerts/screen/webReport', recalls: true }]],
    ['gRead', [
      { id: 'tess', name: 'Tesseract OCR', url: 'https://github.com/tesseract-ocr/tesseract', lic: 'Apache 2.0' },
      { id: 'paddle', name: 'PaddleOCR (PP-OCR)', url: 'https://github.com/PaddlePaddle/PaddleOCR', lic: 'Apache 2.0' },
      { id: 'ort', name: 'ONNX Runtime Web', url: 'https://github.com/microsoft/onnxruntime', lic: 'MIT' }]]
  ];
  function renderSources() {
    const box = $('srcBox');
    if (!box) return;
    const ms = (DBINFO && META().sources) || [];
    box.replaceChildren(...SOURCES.flatMap(([g, list]) => [
      el('h4', { class: 'srchead', text: t('src.' + g) }),
      el('ul', { class: 'srclist' }, list.map(x => {
        const m = x.meta && ms.find(y => y.id === x.meta), d = (m && m.fetched) || (x.recalls && RECALLS && RECALLS.built) || x.date;   // v2.72: Safety Gate = date of the weekly file
        const meta = [x.lic ? t('src.lic', { l: x.lic }) : '', d ? t('rules.fetched', { date: fmtDate(Date.parse(d)) }) : ''].filter(Boolean).join(' · ');
        return el('li', { 'data-src': x.id }, link(x.url, x.name), el('span', { class: 'w', text: t('src.w.' + x.id) }), meta ? el('span', { class: 'm', text: meta }) : null);
      }))]));
  }
  function renderCredit() {
    $('credit').replaceChildren(
      el('p', {}, tNodes('credit.product', {
        off: link('https://world.openfoodfacts.org', 'Open Food Facts'),
        obf: link('https://world.openbeautyfacts.org', 'Open Beauty Facts'),
        odbl: link('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL')
      })),
      el('p', { text: t('credit.ingredient') }),
      el('p', {}, tNodes('credit.ocr', {
        tess: link('https://github.com/tesseract-ocr/tesseract', 'Tesseract OCR'),
        apache: link('https://www.apache.org/licenses/LICENSE-2.0', 'Apache 2.0')
      })),
      el('p', { text: t('credit.guide') })
    );
  }

  // ---------- My list: settings ----------
  function applyTheme() {
    const root = document.documentElement;
    if (state.theme === 'light' || state.theme === 'dark') root.dataset.theme = state.theme;
    else delete root.dataset.theme;
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (bg) $('themeColor').setAttribute('content', bg);
  }

  function applyBig() { document.documentElement.classList.toggle('big', !!state.bigText); }

  function setLanguage(value) {
    state.lang = value;
    store.set('lang', value);
    LANG = pickLang();
    verdictCache.clear();
    applyTexts();
    cgText();                                                       // v3.43: the camera guide
    renderAll();
  }

  function renderAll() {
    renderAvoid();
    renderListCards();
    renderPack();
    renderToCheckRow();
    if (!$('checkPanel').hidden) renderCheck();   // v2.84: the To check texts are made in code
    renderAllergens();
    renderTaught();
    renderRules();
    renderScanLog();   // v3.27
    renderFavs();
    renderHistory();
    if (state.current) renderResult(state.current.p);
    if (!$('searchPanel').hidden) renderSearch();
    if (!$('labelPanel').hidden) $('labelLead').textContent = labelFor && isBarcode(labelFor.code) ? t('label.leadFor', { code: labelFor.code }) : '';
    rdRender();                                                         // v3.30: the reading screen's line, tag and help line
    if (!$('nfPanel').hidden) renderNf();                               // v3.13
    if (!$('typePanel').hidden) renderType();
    const vfs = $('viewfinder').dataset.st;                              // v3.12: the camera line in the new language
    if (vfs) camPill(vfs, ($('vfCode').textContent || '').replace(/^✓ /, ''));
    if ($('scanner').classList.contains('scanning')) $('scanTitle').textContent = t(scanTitleKey());
  }

  // ---------- Backup ----------
  // v2.44: the same data for the file and for GitHub (never the GitHub key). packWant: your countries, so a new phone downloads them by itself.
  function backupData() {
    return {
      app: 'label-check', version: 2, exportedAt: new Date().toISOString(),
      avoid: state.avoid, favs: state.favs, names: state.names, taught: state.taught, allergens: state.allergens, avoidFragrance: state.avoidFragrance, vegan: state.vegan,
      lang: state.lang, theme: state.theme, bigText: state.bigText, vibrate: state.vibrate, typedNames: typedNames(), camStart: !!store.get('camStart', true),
      packWant: packWanted(), history: state.history, products: state.products
    };
  }
  function dataToBlob(u) {                          // no fetch(): the page rules (CSP) do not allow data: addresses for fetch
    const i = u.indexOf(','), bin = atob(u.slice(i + 1)), a = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) a[k] = bin.charCodeAt(k);
    return new Blob([a], { type: (u.slice(5, i).split(';')[0]) || 'image/jpeg' });
  }
  const blobToData = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
  async function exportBackup() {
    const data = backupData();
    data.fronts = {};                                // v2.44: your product photos (small JPEGs) go into the file too
    for (const code of frontUrls.keys()) { const b = await getFront(code); if (b) data.fronts[code] = await blobToData(b); }
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const fname = 'label-check-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    if (!(await nativeShare(blob, fname))) {
      const a = el('a', { href: URL.createObjectURL(blob), download: fname });
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    store.set('lastBackup', Date.now());
    renderStart();
    toast(t('toast.backupSaved'));
  }

  // v2.28: share only the products you read yourself (barcode + name + ingredient text; no photos, no settings).
  const SHARE_FIELDS = ['code', 'kind', 'name', 'brand', 'ingredientsText', 'use'];
  async function shareProducts() {
    const list = Object.values(state.products).filter(p => p && p.source === 'label' && isBarcode(p.code) && p.ingredientsText).map(p => {
      const o = {}; for (const k of SHARE_FIELDS) if (p[k]) o[k] = p[k];
      if (state.names[p.code]) o.name = state.names[p.code];
      if (p.texts && p.texts[1]) o.extra = p.texts[1];
      return o;
    });
    if (!list.length) { toast(t('toast.noProducts')); return; }
    const blob = new Blob([JSON.stringify({ app: 'label-check', kind: 'products', version: 1, exportedAt: new Date().toISOString(), products: list }, null, 1)], { type: 'application/json' });
    const file = new File([blob], 'label-check-products-' + new Date().toISOString().slice(0, 10) + '.json', { type: 'application/json' });
    if (await nativeShare(file, file.name)) { toast(t('toast.prodShared', { n: list.length })); return; }
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Label Check' }); toast(t('toast.prodShared', { n: list.length })); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = el('a', { href: URL.createObjectURL(file), download: file.name });
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(t('toast.prodShared', { n: list.length }));
  }
  const cut = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
  async function importProducts(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (err) { toast(t('toast.notProducts')); return; }
    if (!data || data.app !== 'label-check' || data.kind !== 'products' || !Array.isArray(data.products)) { toast(t('toast.notProducts')); return; }
    let added = 0, skipped = 0;
    for (const o of data.products.slice(0, 2000)) {
      if (!o || !isBarcode(o.code) || !cut(o.ingredientsText, 8000)) { skipped++; continue; }
      const mine = state.products[o.code];
      if (mine && mine.source === 'label' && mine.ingredientsText) { skipped++; continue; }   // yours stays
      const main = cut(o.ingredientsText, 8000), extra = cut(o.extra, 8000);
      saveProduct({
        code: o.code, kind: KINDS.includes(o.kind) ? o.kind : 'food', source: 'label', shared: true,
        name: cut(o.name, 120), brand: cut(o.brand, 80), image: '', use: cut(o.use, 200) || undefined,
        ingredientsText: main, texts: [main, extra].filter(Boolean), tags: [], allergens: [], analysis: [],
        nutriscore: null, nova: null, updated: null, fetchedAt: Date.now(), url: ''
      });
      added++;
    }
    verdictCache.clear();
    renderAll();
    toast(t('toast.prodImported', { n: added, s: skipped }));
  }

  async function importBackup(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    let raw = '';
    try { raw = await file.text(); data = JSON.parse(raw); }
    catch (err) { if (raw && importAnswer(raw)) return; toast(t('toast.notBackup')); return; }
    if (data && data.labelCheckAnswer) { importAnswer(raw); return; }   // v2.47: Claude's answer file works here too
    if (!data || data.app !== 'label-check') { toast(t('toast.notBackup')); return; }
    if (!confirm(t('confirm.import'))) return;
    await applyBackup(data);
    toast(t('toast.imported'));
  }
  async function applyBackup(data) {
    state.avoid = Array.isArray(data.avoid) ? data.avoid.filter(i => i && typeof i.text === 'string') : [];
    refreshPresets();
    state.history = Array.isArray(data.history) ? data.history.slice(0, MAX_HISTORY) : [];
    if (data.products && typeof data.products === 'object') Object.assign(state.products, data.products);
    state.favs = Array.isArray(data.favs) ? data.favs.filter(c => typeof c === 'string') : [];
    if (data.names && typeof data.names === 'object') {
      for (const [c, n] of Object.entries(data.names)) if (typeof n === 'string' && n.trim()) state.names[c] = n.trim().slice(0, 80);
    }
    if (data.taught && typeof data.taught === 'object') {
      for (const [k, v] of Object.entries(data.taught)) {
        if (v && typeof v.from === 'string' && typeof v.to === 'string' && v.from.trim()) {
          state.taught[k] = { from: v.from.slice(0, 120), to: v.to.slice(0, 200) };
          if (!v.to.trim() && typeof v.no === 'string') state.taught[k].no = v.no.slice(0, 200);
        }
      }
    }
    if (data.allergens && typeof data.allergens === 'object') {
      state.allergens = {
        food: Array.isArray(data.allergens.food) ? data.allergens.food.filter(x => typeof x === 'string') : [],
        cos: Array.isArray(data.allergens.cos) ? data.allergens.cos.filter(x => typeof x === 'string') : []
      };
    }
    if (typeof data.avoidFragrance === 'boolean') state.avoidFragrance = data.avoidFragrance;
    if (typeof data.vegan === 'boolean') state.vegan = data.vegan;
    if (['auto', 'en', 'de', 'bg'].includes(data.lang)) state.lang = data.lang;
    if (['auto', 'light', 'dark'].includes(data.theme)) state.theme = data.theme;
    if (typeof data.bigText === 'boolean') state.bigText = data.bigText;
    if (typeof data.vibrate === 'boolean') state.vibrate = data.vibrate;
    if (data.typedNames && typeof data.typedNames === 'object') {   // v2.37: your typed names (for the suggestions and chips)
      const m = typedNames();
      for (const [k, v] of Object.entries(data.typedNames)) if (v && typeof v.n === 'string' && !m[k]) m[k] = { n: v.n.slice(0, 120), c: Number(v.c) || 1, t: Number(v.t) || 0 };
      store.set('typedNames', m);
    }
    if (typeof data.camStart === 'boolean') store.set('camStart', data.camStart);
    if (Array.isArray(data.packWant)) store.set('packWant', data.packWant.filter(p => PACK_PARTS.includes(p)));
    if (data.fronts && typeof data.fronts === 'object') {
      for (const [c, u] of Object.entries(data.fronts)) {
        if (typeof u !== 'string' || !u.startsWith('data:image/') || u.length > 3e6) continue;
        try { await putFront(c, dataToBlob(u)); } catch (e) { /* skip this photo */ }
      }
    }
    for (const k of ['avoid', 'history', 'products', 'favs', 'names', 'taught', 'allergens', 'avoidFragrance', 'vegan', 'lang', 'theme', 'bigText', 'vibrate']) store.set(k, state[k]);
    verdictCache.clear();
    syncSettingsControls();
    applyTheme();
    applyBig();
    LANG = pickLang();
    applyTexts();
    renderAll();
    setTimeout(packAuto, 500);
  }

  // ---------- v2.44: automatic backup to a PRIVATE GitHub repo (user OK, picture 20) ----------
  // You make the repo and a key (fine-grained token, only this repo, Contents: read and write) once and paste the key here.
  // The key stays on this phone (never in a backup). The app refuses a public repo (your list and allergens must not be public).
  // It backs up by itself at most once a day, and only when something changed. Photos are separate files (photos/<code>.jpg), sent once.
  const GH_API = 'https://api.github.com/repos/', GH_FILE = 'label-check-backup.json';
  let ghBusy = false, ghTimer = null;
  const ghCfg = () => { const g = store.get('gh', null); return g && g.repo && g.token ? g : null; };
  const ghSave = g => { store.set('gh', g); renderGh(); renderStart(); };
  const ghPath = p => p.split('/').map(encodeURIComponent).join('/');
  function ghFetch(g, path, opt) {
    opt = opt || {};
    const headers = { Authorization: 'Bearer ' + g.token, Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (opt.body) headers['Content-Type'] = 'application/json';
    return fetch(GH_API + g.repo + path, { method: opt.method || 'GET', headers, cache: 'no-store', body: opt.body ? JSON.stringify(opt.body) : undefined });
  }
  function b64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function hashOf(text) {
    try { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return b64(new Uint8Array(d)); }
    catch (e) { let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0; return 'h' + h + ':' + text.length; }
  }
  const ghErr = r => { const e = new Error('gh ' + (r ? r.status : 'net')); e.status = r ? r.status : 0; return e; };
  // one file: read its "sha" first (needed to replace it), then write it
  async function ghPut(g, path, bytes, msg) {
    const p = '/contents/' + ghPath(path);
    const r0 = await ghFetch(g, p);
    if (!r0.ok && r0.status !== 404) throw ghErr(r0);
    const sha = r0.ok ? (await r0.json()).sha : undefined;
    const r = await ghFetch(g, p, { method: 'PUT', body: { message: msg, content: b64(bytes), sha } });
    if (!r.ok) throw ghErr(r);
  }
  function ghText(e) {
    const st = e && e.status;
    if (e && e.gh === 'public') return t('gh.public');
    return st === 401 ? t('gh.e401') : st === 403 || st === 404 ? t('gh.e403') : st === 422 || st === 409 ? t('gh.eBusy') : t('gh.eNet');
  }
  const frontCodes = () => [...frontUrls.keys()].filter(c => state.products[c]);
  // force: also when nothing changed ("Back up now"); loud: show a toast
  async function ghBackup(force, loud) {
    const g = ghCfg();
    if (!g || ghBusy) return;
    ghBusy = true; renderGh();
    g.tried = Date.now(); store.set('gh', g);
    try {
      // v2.56 (review): the repo must still be private before every backup (someone may have made it public)
      const ri = await ghFetch(g, '');
      if (!ri.ok) throw ghErr(ri);
      if ((await ri.json()).private !== true) { const e = new Error(t('gh.public')); e.gh = 'public'; throw e; }
      const data = backupData(); data.frontCodes = frontCodes();
      const text = JSON.stringify(data, null, 1), h = await hashOf(JSON.stringify(Object.assign({}, data, { exportedAt: '' })));
      g.photos = g.photos || {};
      for (const code of data.frontCodes) {                       // new or changed photos only
        const b = await getFront(code), at = (state.products[code] && state.products[code].front) || 1;
        if (!b || g.photos[code] === at) continue;
        await ghPut(g, 'photos/' + code + '.jpg', new Uint8Array(await b.arrayBuffer()), 'Label Check photo ' + code);
        g.photos[code] = at; store.set('gh', g);
      }
      if (force || h !== g.hash) await ghPut(g, GH_FILE, new TextEncoder().encode(text), 'Label Check backup ' + data.exportedAt.slice(0, 10));
      Object.assign(g, { hash: h, ok: Date.now(), err: null, n: Object.keys(state.products).length, np: data.frontCodes.length });
      store.set('gh', g); store.set('lastBackup', Date.now());
      if (loud) toast(t('gh.done'));
    } catch (e) {
      g.err = { at: Date.now(), text: ghText(e) }; store.set('gh', g);
      if (loud) toast(g.err.text);
    }
    ghBusy = false;
    renderGh(); renderStart();
  }
  // by itself: once a day (again after 1 hour when the last try failed); after a change it waits a minute (more changes may follow)
  function ghMaybe() {
    const g = ghCfg();
    if (!g || ghBusy || navigator.onLine === false) return;
    const since = Date.now() - (g.tried || 0);
    if (since > 864e5 || (g.err && since > 3600e3)) ghBackup(false, false);
  }
  function ghSoon() { if (!ghCfg()) return; clearTimeout(ghTimer); ghTimer = setTimeout(ghMaybe, 60e3); }
  function ghRepoOf(v) {
    const m = String(v || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '').match(/^([\w.-]+)\/([\w.-]+)$/);
    return m ? m[1] + '/' + m[2] : null;
  }
  async function ghReadBackup(g) {
    const r = await ghFetch(g, '/contents/' + GH_FILE, { raw: true });
    if (r.status === 404) return null;
    if (!r.ok) throw ghErr(r);
    const data = JSON.parse(await r.text());
    return data && data.app === 'label-check' ? data : null;
  }
  async function ghGetPhotos(g, codes) {
    let n = 0;
    for (const code of codes || []) {
      if (!/^[\w.-]+$/.test(code)) continue;
      try {
        const r = await ghFetch(g, '/contents/photos/' + encodeURIComponent(code) + '.jpg', { raw: true });
        if (!r.ok) continue;
        await putFront(code, new Blob([await r.arrayBuffer()], { type: 'image/jpeg' })); n++;
        g.photos = g.photos || {}; g.photos[code] = (state.products[code] && state.products[code].front) || 1;
      } catch (e) { /* skip this photo */ }
    }
    return n;
  }
  async function ghConnect() {
    const repo = ghRepoOf($('ghRepo').value), token = $('ghToken').value.trim();
    const say = k => { $('ghMsg').textContent = t(k); $('ghMsg').hidden = false; };
    $('ghMsg').hidden = true;
    if (!repo) return say('gh.badRepo');
    if (!/^(github_pat_|ghp_)[\w]{20,}$/.test(token)) return say('gh.badKey');
    const g = { repo, token, at: Date.now(), photos: {} };
    $('ghConnect').disabled = true;
    try {
      const r = await ghFetch(g, '');
      if (r.status === 401) return say('gh.e401');
      if (r.status === 404 || r.status === 403) return say('gh.noRepo');
      if (!r.ok) throw ghErr(r);
      const info = await r.json();
      if (info.private !== true) return say('gh.public');          // never a public repo
      const remote = await ghReadBackup(g);
      if (remote) {
        const n = Object.keys(remote.products || {}).length, date = remote.exportedAt ? fmtDate(Date.parse(remote.exportedAt)) : '?';
        if (confirm(t('gh.askRestore', { date, n }))) {
          await applyBackup(remote);
          await ghGetPhotos(g, remote.frontCodes);
          const data = backupData(); data.frontCodes = frontCodes();
          Object.assign(g, { hash: await hashOf(JSON.stringify(Object.assign({}, data, { exportedAt: '' }))), ok: Date.now(), tried: Date.now(), n: Object.keys(state.products).length, np: data.frontCodes.length });
          $('ghToken').value = ''; ghSave(g); renderAll();
          toast(t('gh.restored'));
          return;
        }
        if (!confirm(t('gh.askReplace'))) return;
      }
      $('ghToken').value = ''; ghSave(g);
      if (/^ghp_/.test(token)) toast(t('gh.classic'));
      await ghBackup(true, true);
    } catch (e) {
      say(e && e.status ? 'gh.noRepo' : 'gh.eNetKey');
    } finally { $('ghConnect').disabled = false; }
  }
  async function ghRestore() {
    const g = ghCfg();
    if (!g || ghBusy) return;
    ghBusy = true; renderGh();
    try {
      const remote = await ghReadBackup(g);
      if (!remote) { toast(t('gh.none')); return; }
      const date = remote.exportedAt ? fmtDate(Date.parse(remote.exportedAt)) : '?';
      if (!confirm(t('gh.confirmRestore', { date, n: Object.keys(remote.products || {}).length }))) return;
      await applyBackup(remote);
      await ghGetPhotos(g, remote.frontCodes);
      store.set('gh', g); renderAll();
      toast(t('gh.restored'));
    } catch (e) { toast(ghText(e)); }
    finally { ghBusy = false; renderGh(); }
  }
  function ghOff() {
    if (!ghCfg() || !confirm(t('gh.offAsk'))) return;
    store.set('gh', null); renderGh(); renderStart();
  }
  function fmtWhen(ms) {
    if (!ms) return '';
    let tm = '';
    try { tm = new Date(ms).toLocaleTimeString(LOCALE[LANG], { hour: '2-digit', minute: '2-digit' }); } catch (e) { /* no time */ }
    return (fmtDay(ms) + ' ' + tm).trim();
  }
  function renderGh() {
    if (!$('ghCard')) return;
    const g = ghCfg();
    $('ghSetup').hidden = !!g; $('ghOn').hidden = !g;
    const gs = $('ghSub'); gs.classList.toggle('bad', !!(g && g.err)); gs.classList.toggle('good', !!(g && !g.err && g.ok));
    if (!g) {
      const last = store.get('lastBackup', 0);
      gs.textContent = last ? fmtDay(last) : t('ls.off');
      if (!$('ghRepo').value) { const o = /\.github\.io$/i.test(location.hostname) ? location.hostname.split('.')[0] : ''; $('ghRepo').value = o ? o + '/label-check-backup' : ''; }
      return;
    }
    gs.textContent = ghBusy ? t('gh.busy') : g.err ? t('ls.notWork') : g.ok ? fmtWhen(g.ok) : '…';
    $('ghOkTitle').textContent = g.ok ? fmtWhen(g.ok) : t('gh.subWait');
    $('ghOkSub').textContent = g.ok ? tn('ls.ghP', g.n || 0) + ' · ' + tn('ls.ghF', g.np || 0) : '';
    $('ghOkRepo').textContent = 'GitHub · ' + t('ls.ghAuto').toLowerCase() + '\n' + g.repo;
    $('ghErr').hidden = !g.err; $('ghErr').textContent = g.err ? g.err.text : '';
    $('ghClassic').hidden = !/^ghp_/.test(g.token || '');                // v2.56 (review): an old-style key opens all repos
    $('ghNow').disabled = $('ghRestore').disabled = ghBusy;
  }

  function syncSettingsControls() {
    $('bigSwitch').checked = !!state.bigText;
    $('vibSwitch').checked = !!state.vibrate;
    $('camStartSwitch').checked = !!store.get('camStart', true);
    $('langSelect').value = state.lang;
    $('themeSelect').value = state.theme;
  }

  // ---------- Tabs and toast ----------
  // Each tab change is added to the browser history, so the phone's Back button returns to the previous tab.
  const TABS = ['scan', 'list', 'history'];
  let currentTab = 'scan';

  // Favourites are a filter inside History (v2.8). Old links to "favs" open History with the filter on.
  // v2.34: the ♥ button switches between all scans and favourites
  function setHistFilter(f, toggle) {
    if (toggle && f === 'favs' && $('histFavs').hidden === false) f = 'all';
    document.querySelectorAll('#histFilter button').forEach(b => b.setAttribute('aria-pressed', String(f === 'favs')));
    $('histAll').hidden = f === 'favs';
    $('histFavs').hidden = f !== 'favs';
    if (f === 'favs') state.histV = null;
    document.querySelectorAll('#histCount .hc').forEach(b => { if (f === 'favs') b.setAttribute('aria-pressed', 'false'); });
  }

  // The barcode number box opens from a link (it is not needed often).
  function showCodeForm(focus, fromHistory) {
    if (stream || camStarting || $('scanner').classList.contains('scanning')) stopCamera();   // v2.60: from the camera screen: camera off
    $('scanner').classList.add('typing');
    $('scanTitle').textContent = t('start.type');
    $('manualForm').hidden = false;
    ['codeLink', 'codeLinkCam'].forEach(id => $(id).setAttribute('aria-expanded', 'true'));
    $('camLinks').hidden = true;                    // v2.58: the tile stays; the links under the camera hide
    if (focus && !fromHistory && !(history.state && history.state.view === 'code')) pushState({ tab: 'scan', view: 'code' });   // v2.15: Back closes the box
    if (focus) $('codeInput').focus();
  }
  function hideCodeForm() {
    $('manualForm').hidden = true;
    $('scanner').classList.remove('typing');
    ['codeLink', 'codeLinkCam'].forEach(id => $(id).setAttribute('aria-expanded', 'false'));
    $('camLinks').hidden = false;
    $('codeInput').blur();
  }
  // v2.60: ‹ on the camera screen and on the number box: one step back (like the phone Back key)
  function scanBack() {
    const v = history.state && history.state.view;
    if (v === 'scan' || v === 'code') { try { history.back(); return; } catch (e) { /* fall through */ } }
    stopCamera(); hideCodeForm();
  }

  function setTab(tab) {
    if (tab === 'favs') { tab = 'history'; setHistFilter('favs'); }
    if (!TABS.includes(tab)) tab = 'scan';
    currentTab = tab;
    document.querySelectorAll('.tab').forEach(s => { s.hidden = s.dataset.tab !== tab; });
    document.querySelectorAll('.tabbar button').forEach(b => {
      if (b.dataset.go === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (tab !== 'scan') { stopCamera(); sheetOff(); }                  // v3.15: no sheet over another tab
    else fitSoon();
    if (tab !== 'history' && histEditing) setHistEdit(false);   // v2.82
    if (tab === 'list') { profFirst = null; ['profFoodFind', 'profCosFind', 'ownInput'].forEach(x => { $(x).value = ''; }); listView(''); renderProfile(); }   // v2.82: your choices first, fresh each visit (fixed while you tap)
    if (tab === 'history') ghAnswers();                          // v2.83
    window.scrollTo({ top: 0 });
  }

  // v3.18 (user 10 Dec, "Scan tab=Home on"): "Home" on a result and the Scan tab on any scan screen = the start screen (the tiles).
  // The steps on the way (camera, Read a label, result, Fix names) are taken back one by one, as the phone's Back would, so Back
  // from the start screen does not open them again. No step to take back (or Back does nothing within 400 ms): the start screen at once.
  let homeBack = false, homeT = 0;
  const homeStep = s => !!s && (s.tab || 'scan') === 'scan' && !!(s.view || s.fix || s.sheet || s.detail || s.photo || s.menu);
  const atHome = () => currentTab === 'scan' && !homeStep(history.state) && !$('scanner').hidden && !$('scanner').classList.contains('scanning')
    && !$('scanner').classList.contains('typing') && $('result').hidden;
  function goHome() {
    if (homeBack) return;                                                 // a 2nd tap while the steps go back
    clearTimeout(homeT);
    if (homeStep(history.state)) {
      homeBack = true; homeT = setTimeout(homeDone, 400);
      try { history.back(); return; } catch (e) { /* the start screen at once */ }
    }
    homeDone();
  }
  function homeDone() {
    clearTimeout(homeT); homeBack = false;
    closeMore(true); closePhotoView(true); hideDetail();
    fixOn = null; skipRead = null;
    stopCamera(); sheetOff();
    if (!$('manualForm').hidden) hideCodeForm();
    try { history.replaceState({ tab: 'scan' }, ''); } catch (e) { /* ignore */ }
    if (currentTab !== 'scan') setTab('scan');
    showScanner();
  }
  function go(tab) {
    hideDetail();
    if (tab === currentTab) {
      if (tab === 'list' && $('tab-list').dataset.view) listHome();      // v3.42: My lists again = back to the lists
      if (tab === 'scan' && !atHome()) goHome();                         // v3.18: Scan = the start screen
      return;
    }
    pushState({ tab }, '#' + tab);
    setTab(tab);
  }

  // v2.60: a barcode from the camera screen or the number box: first that screen's step is taken back, then the lookup
  // starts from the start screen (so Back from the result, "Not found" or "No connection" is always the start screen).
  let lookupAfterBack = null;
  function lookupFromScreen(raw) {
    const v = history.state && history.state.view, digits = String(raw || '').replace(/\D/g, '');
    if ((v === 'scan' || v === 'code') && digits.length >= 8 && digits.length <= 14) {
      lookupAfterBack = digits;
      try { history.back(); return; } catch (e) { lookupAfterBack = null; }
    }
    lookup(raw);
  }
  window.addEventListener('popstate', e => {
    onPop(e);
    if (lookupAfterBack) { const c = lookupAfterBack; lookupAfterBack = null; lookup(c); }
    if (nextAfter) { nextAfter = false; scanNext(); }                    // v3.41
  });
  // v3.08 (user 8 Dec: "when fully analysed and I press back I want to go to the start menu, not back to the analysis page"):
  // Back from the result of a photo read goes past the steps of that read (the camera, "Read a label" with the photo) to the
  // screen before them, mostly the start screen; also past an older result of the same product (before "Photo again" or
  // "Add 2nd photo"). The v2.49 rule (a result takes the place of "Read a label") missed the camera step on top of it.
  // Fix names, What the app read, the photo view and the ⋯ menu still go back to the result.
  let skipRead = null;
  function readSkip(st) {
    if (!skipRead) {
      const cur = !$('result').hidden && !fixOn && !document.querySelector('.msheet, .pview') && $('detail').hidden && !state.detailsOpen && !readShown.size && state.current && state.current.p;   // not from a sheet or screen on the result (v3.41: + Ingredients, What the app read)
      const older = st.view === 'result' && cur && st.code === cur.code && !st.fix && !st.detail && !st.photo && !st.menu;   // "Photo again": the result before it
      if (cur && cur.source === 'label' && cur.read && cur.read.photo && (st.view === 'label' || st.view === 'cam' || older) && !(ocrBusy || partsBusy)) skipRead = cur.code;
    }
    if (!skipRead) return false;
    if (st.tab === 'scan' && (st.view === 'label' || st.view === 'cam' || (st.view === 'result' && st.code === skipRead && !st.fix && !st.detail && !st.photo && !st.menu))) {
      try { history.back(); return true; } catch (e) { /* stop here */ }
    }
    skipRead = null;
    return false;
  }
  function onPop(e) {
    if (homeBack) {                                                       // v3.18: "Home" takes back the steps of the scan
      clearTimeout(homeT);
      if (homeStep(e.state)) { homeT = setTimeout(homeDone, 400); try { history.back(); return; } catch (err) { /* stop here */ } }
      homeDone(); return;
    }
    if (moreBack) { const done = moreBack; moreBack = null; done(); return; }   // v2.34: the ⋯ menu took its step back
    if (viewBack) { viewBack = false; return; }                           // v3.41: ‹ on Ingredients / What the app read took its step back
    if (photoBack) { photoBack = false; return; }                         // v3.09: "Close" on the whole photo took its step back
    if (readSkip(e.state || { tab: 'scan' })) return;
    closeMore(true);
    const st = e.state || { tab: 'scan' };
    if (!st.photo) closePhotoView(true);                                 // v3.06: the whole photo
    const fixShut = !!fixOn && !(st.view === 'result' && st.fix && st.code === fixOn.code);   // v3.06: Back from "Fix names"
    if (fixShut) fixOn = null;
    if (st.view !== 'code' && !$('manualForm').hidden) hideCodeForm();
    if (st.view !== 'scan' && !st.sheet && (stream || camStarting || $('scanner').classList.contains('scanning'))) stopCamera();   // v2.60 (v3.15: not under a sheet)
    if (!st.detail) hideDetail();
    if (st.tab !== currentTab) setTab(st.tab);
    if (st.tab === 'list') listView(st.lv || '');
    if (st.tab !== 'scan') { if (!$('result').hidden) showScanner(); return; }   // v2.49: Back past a product closes it (Scan shows the start screen again)
    if (st.view === 'result') {
      const p = state.current && state.current.p.code === st.code ? state.current.p : productBy(st.code);
      const viewNow = p && state.current && state.current.p === p ? resView(p) : '', viewSt = st.ing ? 'ing' : st.rd ? 'read' : '';   // v3.41
      state.detailsOpen = !!st.ing;
      if (!st.rd) readShown.clear(); else if (p) { readShown.add(p.code); readOpen.add(p.code); }
      if (!p || !DBINFO) showScanner();
      else if (viewNow !== viewSt || fixShut || (fixOn && st.fix && fixOn.code === p.code) || $('result').hidden || !state.current || state.current.p !== p
        || !!st.sheet !== $('result').classList.contains('rsheet')) {   // v3.15: a sheet again (from another tab) or no longer
        renderResult(p);
        if (st.sheet) camUnderSheet();
        if (fixShut && fixToList) openRead(p);
        if (fixShut || viewNow !== viewSt) window.scrollTo({ top: 0 });
      }
      fixToList = false;
    } else if (st.view === 'search') {
      if (!st.pick) pickFor = null;
      showPanel('searchPanel');
      renderSearch();
    } else if (st.view === 'type') {
      showPanel('typePanel');
      renderType();
    } else if (st.view === 'check') {
      showPanel('checkPanel');
      renderCheck();
    } else if (st.view === 'nf') {                   // v3.13: Back from Search to the no-result screen
      showNf(st.nf || 'nf', st.code || '', false, true);
    } else if (st.view === 'label' || st.view === 'cam') {
      // v2.76: phone Back while photos from the in-app camera are read: one more step, to the start screen (like ‹); the read is dropped
      if (st.view === 'label' && (ocrBusy || partsBusy)) { try { history.back(); return; } catch (e) { /* stay */ } }
      showPanel('labelPanel');
      if (st.view === 'label' && camUiOn()) closeCam(true);
      if (st.view === 'label' && !!st.paste !== pasteOn && !photoShown) pasteMode(!!st.paste);   // v3.40
    } else if (st.view === 'scan') {                 // v2.60: Back from a screen opened from the camera: the camera again
      showScanner(); if (!lookupAfterBack) openScan(true);
    } else if (st.view === 'code') {
      showScanner(); showCodeForm(false, true);
    } else if ($('scanner').hidden) {
      showScanner();
    }
  }

  let toastTimer = null;
  // v2.57: an optional button in the toast ("Undo"); the toast then stays a little longer.
  function toast(text, action) {
    const tt = $('toast');
    tt.textContent = text;
    tt.classList.toggle('hasact', !!action);
    if (action) tt.append(' ', el('button', { class: 'toastbtn', type: 'button', text: action.label, onclick: () => { tt.hidden = true; clearTimeout(toastTimer); action.run(); } }));
    tt.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { tt.hidden = true; }, action ? 7000 : 3800);
  }

  // ---------- v3.27: scan log (user 12 Dec: "A, only in Settings", and "copy this automatically when I send to Claude") ----------
  // One line per scan, only on this phone: barcode found or not, seconds from the scan or the first photo to the answer, names to
  // fix on the answer and the names you fixed after it. It measures the 5-second goal (roadmap step 3). Remove it when the app is done.
  const LOG_MAX = 300, LOG_DAYS = 7, LOG_GOAL = 5000;
  let scanT = null, lastNf = null;
  function scanStart(path, code) {
    const nf = path === 'photo' && lastNf && Date.now() - lastNf.at < 5 * 60e3;   // a photo right after "barcode not found"
    scanT = { t0: performance.now(), at: Date.now(), path: nf ? 'barcode+photo' : path, code: String(code || (nf ? lastNf.code : '')) };
    if (nf) lastNf = null;
  }
  function scanLog() { const l = store.get('scanLog', []); return Array.isArray(l) ? l : []; }
  function scanAdd(e) { store.set('scanLog', scanLog().concat([e]).slice(-LOG_MAX)); renderScanLog(); }
  function scanDone(p, a) {
    const s = scanT;
    if (!s) return;
    scanT = null;
    // only the answer of this scan: the barcode it read, or a label read (not a saved product opened later)
    if (s.path === 'barcode' ? p.code !== s.code : p.source !== 'label' || Date.now() - s.at > 10 * 60e3) return;
    let fix = 0, v = a.verdict;
    try { v = shownV(a); fix = fixOf(p, readItems(p, a)).length; } catch (e) { /* keep */ }
    scanAdd({ at: s.at, path: s.path, code: s.path === 'barcode' ? p.code : s.code, name: String(p.name || '').slice(0, 60), found: true,
      ms: Math.round(performance.now() - s.t0), v, fix, fixed: 0, pc: p.code });
  }
  function scanMiss(code, why) {   // a barcode with no result (not found / no connection)
    const s = scanT;
    if (!s || s.path !== 'barcode') return;
    scanT = null;
    lastNf = { at: Date.now(), code: String(code || '') };
    scanAdd({ at: s.at, path: 'barcode', code: String(code || ''), name: '', found: false, ms: Math.round(performance.now() - s.t0), v: why, fix: 0, fixed: 0 });
  }
  function scanFixed(p) {   // a name you fixed on the answer of your last scan
    const l = scanLog(), e = l[l.length - 1];
    if (!p || !e || e.pc !== p.code || Date.now() - e.at > 30 * 60e3) return;
    e.fixed = (e.fixed || 0) + 1;
    store.set('scanLog', l);
    renderScanLog();
  }
  function logStats(l) {
    const since = Date.now() - LOG_DAYS * 864e5, w = l.filter(e => e.at >= since);
    const bc = w.filter(e => e.path === 'barcode'), ph = w.filter(e => e.path !== 'barcode' && e.found);
    const ms = ph.map(e => e.ms).sort((x, y) => x - y);
    const mid = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2) : null;
    return { n: w.length, bcFound: bc.filter(e => e.found).length, bcAll: bc.length, photoMid: mid, photos: ph.length,
      fixPer: ph.length ? ph.reduce((x, e) => x + (e.fix || 0), 0) / ph.length : null };
  }
  const secs = ms => (ms / 1000).toFixed(1);
  const fmtLogTime = d => { try { return d.toLocaleDateString(LOCALE[LANG], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(LOCALE[LANG], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  function logLine(e) {
    const d = new Date(e.at), pad = n => String(n).padStart(2, '0');
    return [d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()),
      e.path, e.found ? 'found' : e.v, secs(e.ms) + ' s', e.found ? e.v : '', e.found ? 'to fix ' + (e.fix || 0) + ', fixed ' + (e.fixed || 0) : '',
      e.code || '', e.name || ''].join(' | ');
  }
  function scanLogExport() {   // for "Send to Claude": the last 14 days
    const l = scanLog().filter(e => e.at >= Date.now() - 14 * 864e5), st = logStats(l);
    return { days: LOG_DAYS, stats: { scans: st.n, barcodeFound: st.bcFound, barcodeScans: st.bcAll, photoMedianMs: st.photoMid, photos: st.photos,
      toFixPerPhoto: st.fixPer === null ? null : +st.fixPer.toFixed(2) }, lines: l.map(logLine) };
  }
  let logClearAt = 0;
  function renderScanLog() {
    const box = $('logBox');
    if (!box) return;
    const l = scanLog(), st = logStats(l);
    $('logCount').textContent = l.length ? String(l.length) : '';
    if (!l.length) { box.replaceChildren(el('p', { class: 'empty', text: t('log.empty') })); return; }
    const tile = (v, k, cls) => el('div', { class: 'logtile' + (cls ? ' ' + cls : '') }, el('b', { text: v }), el('small', { text: t(k) }));
    const rows = l.slice(-30).reverse().map(e => {
      const kind = !e.found ? 'nf' : e.path === 'barcode' ? 'bc' : 'ph', d = new Date(e.at);
      return el('div', { class: 'logrow' },
        el('span', { class: 'logic ' + kind, 'aria-hidden': 'true', text: kind === 'bc' ? '▮▮' : kind === 'ph' ? '◎' : '?' }),
        el('span', { class: 'logn' }, el('span', { text: e.found ? e.name || e.code || t('g2.noName') : t(e.v === 'offline' ? 'log.offline' : 'log.notFound') + (e.code ? ' · ' + e.code : '') }),
          el('small', { text: fmtLogTime(d) + ' · ' + t('log.path.' + e.path) +
            (e.found && e.path !== 'barcode' ? ' · ' + tn('log.toFix', e.fix || 0) + (e.fixed ? ' · ' + tn('log.fixed', e.fixed) : '') : '') })),
        el('span', { class: 'logs' + (e.ms > LOG_GOAL ? ' slow' : ' ok'), text: secs(e.ms) + ' s' }));
    });
    const copy = el('button', { type: 'button', class: 'btn btn-ghost', id: 'logCopy', text: t('log.copy'), onclick: async () => {
      const x = scanLogExport(), text = 'Label Check scan log\n' + JSON.stringify(x.stats) + '\n' + x.lines.join('\n');
      try { await navigator.clipboard.writeText(text); toast(t('log.copied')); } catch (e) { toast(t('log.copyFail')); }
    } });
    const clear = el('button', { type: 'button', class: 'btn btn-ghost', id: 'logClear', text: t('log.clear'), onclick: e => {
      if (Date.now() - logClearAt > 4000) { logClearAt = Date.now(); e.target.textContent = t('log.clearAgain'); return; }
      logClearAt = 0; store.set('scanLog', []); renderScanLog(); toast(t('log.cleared'));
    } });
    box.replaceChildren(
      el('div', { class: 'logtiles' },
        tile(st.bcAll ? st.bcFound + '/' + st.bcAll : '–', 'log.tBarcode'),
        tile(st.photoMid === null ? '–' : secs(st.photoMid) + ' s', 'log.tPhoto', st.photoMid !== null && st.photoMid > LOG_GOAL ? 'slow' : ''),
        tile(st.fixPer === null ? '–' : st.fixPer.toFixed(1), 'log.tFix')),
      el('p', { class: 'minor', id: 'logGoal', text: t('log.goal', { days: LOG_DAYS }) }),
      el('div', { class: 'logrows' }, ...rows),
      el('div', { class: 'logbtns' }, copy, clear));
  }

  // ---------- Start ----------
  function init() {
    // v2.45: in the Android app "LCNative" comes with the second page load (Android adds it after the first load started): reload once
    if (IN_APP && !window.LCNative) {
      try { if (!sessionStorage.getItem('lc.nativeReload')) { sessionStorage.setItem('lc.nativeReload', '1'); location.reload(); return; } } catch (e) { /* go on without */ }
    }
    LANG = pickLang();
    refreshPresets();
    applyTheme();
    applyBig();
    applyTexts();
    syncSettingsControls();

    document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
    $('cardScan').addEventListener('click', () => openScan());
    $('scanBack').addEventListener('click', scanBack);
    $('setupGo').addEventListener('click', closeSetup);
  let packT;   // re-pack the allergen chips when the width changes (turn the phone, resize the window)
  window.addEventListener('resize', fitSoon);   // v2.80
  window.addEventListener('resize', fitCam);    // v3.12
  if ('ResizeObserver' in window) new ResizeObserver(fitSoon).observe($('scanner'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSoon);
  window.addEventListener('resize', () => { if ($('setup').hidden) return; clearTimeout(packT); packT = setTimeout(() => packChips($('setupAlg')), 120); });
  if (document.fonts) document.fonts.ready.then(() => { if (!$('setup').hidden) packChips($('setupAlg')); }).catch(() => {});
    $('setupInfoBtn').addEventListener('click', () => { const box = $('setupInfo'), open = box.hidden; box.hidden = !open; $('setupInfoBtn').setAttribute('aria-expanded', String(open)); });
    renderLegal();
    dbReady.then(() => { if (DBINFO && needsSetup()) openSetup(); }).catch(() => {});
    $('cardLabel').addEventListener('click', () => { openLabel(null); if (cgAuto()) { cgOnce = true; openCam(); } });   // v3.43: the camera at once (the Label screen is one Back away)
    // The Find screen lives on the Scan tab: switch there first (from My list / History it stayed hidden)
    ['codeLink', 'codeLinkCam'].forEach(id => $(id).addEventListener('click', () => showCodeForm(true)));
    ['nameLink', 'nameLinkCam'].forEach(id => $(id).addEventListener('click', () => { stopCamera(); openSearch(); }));   // v2.53
    $('nfSearch').addEventListener('click', () => openSearch());
    // v3.15: the result sheet over the camera and the "not found" camera
    $('vfShut').addEventListener('click', camNfShoot);
    $('camPick').addEventListener('click', () => camNfTo(nfOpenPick));
    $('camType').addEventListener('click', () => camNfTo(() => { nfToLabel(); openType(labelFor); }));
    $('nfcGo').addEventListener('click', camNfList);                     // v3.18: the not-found card
    $('nfcPick').addEventListener('click', () => camNfTo(nfOpenPick));
    $('nfcType').addEventListener('click', () => camNfTo(() => { nfToLabel(); openType(labelFor); }));
    $('result').addEventListener('click', e => {                         // a tap on the card in a sheet = the whole result
      if (!$('result').classList.contains('rsheet') || e.target.closest('#rsBar, #ask2Btn')) return;   // v3.31: "2nd photo" opens the camera at once
      // v3.41: a tap on a row, a tile, the name or ⋯ opens that at once (over the whole result)
      const SEL = 'button.ansr, .g2t, #prodBtn, #moreBtn', hit = e.target.closest(SEL), i = hit ? [...$('result').querySelectorAll(SEL)].indexOf(hit) : -1;
      e.preventDefault(); e.stopPropagation(); sheetDetails();
      const b = i >= 0 ? $('result').querySelectorAll(SEL)[i] : null;
      if (b) b.click();
    }, true);
    let rsY = null, rsDy = 0;                                            // swipe down = next product
    $('result').addEventListener('touchstart', e => { const r = $('result'); rsY = r.classList.contains('rsheet') && r.scrollTop <= 0 ? e.touches[0].clientY : null; rsDy = 0; }, { passive: true });
    $('result').addEventListener('touchmove', e => { if (rsY === null) return; rsDy = Math.max(0, e.touches[0].clientY - rsY); $('result').style.transform = rsDy ? 'translateY(' + Math.round(rsDy) + 'px)' : ''; }, { passive: true });
    $('result').addEventListener('touchend', () => { if (rsY === null) return; const d = rsDy; rsY = null; rsDy = 0; $('result').style.transform = ''; if (d > 80) sheetNext(); });
    // v3.13: the no-result screen
    $('nfPickRow').addEventListener('click', nfOpenPick);
    $('nfMain').addEventListener('click', nfMain);
    $('nfNext').addEventListener('click', nfNext);
    $('nfTry').addEventListener('click', () => { if (nfNow) lookup(nfNow.code); });
    $('nfGallery').addEventListener('click', () => { nfToLabel(); $('photoPick').click(); });
    $('nfType').addEventListener('click', () => { nfToLabel(); openType(labelFor); });
    $('nfCap').addEventListener('click', () => {
      const code = nfNow && nfNow.code;
      try { history.replaceState({ tab: 'scan', view: 'label' }, ''); } catch (e) { /* ignore */ }
      quickCapture(code ? { code } : null);
    });
    window.addEventListener('online', () => nfRetry());
    $('rdRetake').addEventListener('click', () => rdCam(false));   // v3.30: Retake · 2nd photo · Language under the bar
    $('rdSecond').addEventListener('click', () => rdCam(true));
    $('rdLang').addEventListener('click', () => rdLangOpen($('rdLangs').hidden));
    $('rdLangs').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) rdPickLang(b.dataset.v); });
    $('addSecond').addEventListener('click', () => { if (labelFor) secondPhoto(labelFor); });   // v2.64
    initCam();
    $('torchBtn').addEventListener('click', toggleTorch);
    document.querySelectorAll('#histFilter button').forEach(b => b.addEventListener('click', () => setHistFilter(b.dataset.f, true)));
    $('histSearch').addEventListener('input', e => { state.histQ = e.target.value; if ($('histAll').hidden) setHistFilter('all'); renderHistory(); });   // v3.42: a search leaves the favourites
    initFind();
    $('offGet').addEventListener('click', getOfflineReaders);
    $('recentAll').addEventListener('click', () => go('history'));
    document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', closePanel));
    // v2.35: Type the ingredients
    $('typeBtn').addEventListener('click', () => openType(labelFor));
    document.querySelectorAll('#typeKind .seg').forEach(b => b.addEventListener('click', () => { typeKind = b.dataset.k; renderType(); renderTypeSug(); }));
    $('typeInput').addEventListener('input', e => { typeQ = e.target.value; if (/[,;]/.test(typeQ)) addTyped(typeQ); else renderTypeSug(); });
    $('typeInput').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const q = typeQ.trim(); if (!q) { $('typeInput').blur(); return; }   // v2.36: Enter on an empty field closes the keyboard
      const first = typeSuggestions(q)[0];
      addTyped(first ? first.name : q);
    });
    // v2.36: typing mode. While the keyboard is open, the title, help text, type buttons and Save fold away,
    // so the result circle, the field and the suggestions fit above the keyboard. They come back when the keyboard closes.
    let typeBlurT = 0, vvMax = 0, kbOpen = false;
    const typing = on => {
      if (on === document.body.classList.contains('kbtype')) return;
      setTyping(on);
      if (on) requestAnimationFrame(() => $('typeLive').scrollIntoView({ block: 'start' }));
    };
    // right after the screen opens the title and Food / Cosmetics / Household stay; the first letter or a tap in the field folds them
    $('typeInput').addEventListener('focus', () => { clearTimeout(typeBlurT); if (typeOpenFocus) { typeOpenFocus = false; return; } typing(true); });
    $('typeInput').addEventListener('input', () => { typeOpenFocus = false; typing(true); });
    $('typeInput').addEventListener('blur', () => { typeBlurT = setTimeout(() => { if (document.activeElement !== $('typeInput')) typing(false); }, 250); });
    // a tap on a suggestion or on ✕ keeps the keyboard open (no jump)
    ['typeSug', 'typeList', 'typeChips'].forEach(id => $(id).addEventListener('pointerdown', e => { if (e.target.closest('button') && document.activeElement === $('typeInput')) e.preventDefault(); }));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => {
      const h = window.visualViewport.height;
      vvMax = Math.max(vvMax, h);
      const open = h < vvMax * 0.8;
      if (kbOpen && !open && document.activeElement === $('typeInput')) $('typeInput').blur();   // phone Back closed the keyboard
      kbOpen = open;
    });
    $('typeSave').addEventListener('click', saveTyped);
    ['langSelect', 'themeSelect', 'bigSwitch'].forEach(id => $(id).addEventListener('change', () => setTimeout(renderListCards, 0)));
    $('typePhoto').addEventListener('click', () => openLabel(typeFor));
    $('typePaste').addEventListener('click', openPaste);                  // v3.40
    $('searchInput').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderSearch, 120); });
    $('searchInput').addEventListener('keydown', e => { const q = $('searchInput').value.trim(); if (e.key === 'Enter' && q.length >= 2 && !pickFor) { e.preventDefault(); clearTimeout(searchTimer); searchOnline(q); } });   // v2.53
    $('manualForm').addEventListener('submit', e => {
      e.preventDefault();
      stopCamera();
      lookupFromScreen($('codeInput').value);
    });
    $('photoInput').addEventListener('change', onPhoto);
    $('photoPick').addEventListener('change', onPhoto);
    $('ocrRead').addEventListener('click', () => { if (ocrBusy || partsBusy) return; if (capMode && partsList.length && camUiOn()) { saveCapture(); return; } if (partsList.length && camUiOn()) readAuto(); else onOcrRead(); });   // v2.93: set the edges first (v3.15: read at once; edges after a weak read)
    $('edgeNext').addEventListener('click', () => { if (!edgeStep) return; edgeKeep(); if (edgeStep.i < partsList.length - 1) { edgeStep.i++; edgeShow(); } else edgeFinish(false); });
    $('edgeAll').addEventListener('click', () => edgeFinish(true));
    $('edgeAutoBtn').addEventListener('click', () => { if (!edgeStep) return; Object.assign(crop, edgeStep.auto); cropTouched = false; drawCrop(); });
    $('capBtn').addEventListener('click', () => { if (ocrBusy || partsBusy) return; capMode = true; openCam(); });   // v2.91 quick capture
    $('ocrEngine').value = store.get('ocrEngine', 'paddle') === 'tess' ? 'tess' : 'paddle';
    $('ocrEngine').addEventListener('change', e => { store.set('ocrEngine', e.target.value); if (e.target.value === 'paddle') paddleDead = false; });
    document.querySelectorAll('input[name="kind"]').forEach(i => i.addEventListener('change', () => { kindTouched = true; $('kindNote').hidden = true; renderFixes(); }));
    $('labelText').addEventListener('input', () => {
      lastRead = null; prevPart = null; rep = null;   // you typed or pasted: it is your text now
      clearTimeout(kindTimer); kindTimer = setTimeout(updateKindGuess, 400);
      clearTimeout(fixTimer); fixTimer = setTimeout(renderFixes, 700);
    });
    $('bkSave').addEventListener('click', () => { if (!ghCfg()) { exportBackup(); return; } go('list'); openList('set'); openList('ghCard'); });
    $('bkLater').addEventListener('click', () => { store.set('backupLater', Date.now()); renderStart(); });
    $('updReload').addEventListener('click', () => location.reload());
    $('shareClaude').addEventListener('click', () => { if (ocrFile) shareToClaude(ocrFile); else { claudeNext = true; $('photoInput').click(); } });
    initCrop();
    $('copyPrompt').addEventListener('click', async () => {
      toast((await copyText(PROMPT)) ? t('toast.qCopied2') : t('toast.copyFail'));
    });
    $('checkLabel').addEventListener('click', () => onCheckLabel());   // v2.85: not the click event as "quiet"
    $('avoidForm').addEventListener('submit', e => {
      e.preventDefault();
      addAvoid($('avoidInput').value);
      $('avoidInput').value = '';
    });
    $('cosAlgSearch').addEventListener('input', filterCosAllergens);
    $('cosAlgClear').addEventListener('click', () => {
      state.allergens.cos = [];
      store.set('allergens', state.allergens);
      renderAllergens();
      settingsChanged();
    });
    $('langSelect').addEventListener('change', e => setLanguage(e.target.value));
    $('langSwitch').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      setLanguage(b.dataset.lang);
      syncSettingsControls();
    }));
    $('themeSelect').addEventListener('change', e => { state.theme = e.target.value; store.set('theme', state.theme); applyTheme(); });
    $('bigSwitch').addEventListener('change', e => { state.bigText = e.target.checked; store.set('bigText', state.bigText); applyBig(); });
    $('toCheckRow').addEventListener('click', openCheck);
    $('readRow').addEventListener('click', openReadRow);   // v2.85
    $('chkSend').addEventListener('click', sendCheck);
    $('histCheckRow').addEventListener('click', openCheck);
    $('chkFile').addEventListener('change', async e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) importAnswer(await f.text()); });
    $('chkPasteBtn').addEventListener('click', () => { if (importAnswer($('chkPaste').value)) { $('chkPaste').value = ''; $('chkPasteFold').open = false; } });
    document.querySelectorAll('#tab-list [data-lv]').forEach(b => b.addEventListener('click', () => openList(b.dataset.lv)));
    $('listBack').addEventListener('click', () => { try { history.back(); } catch (e) { openList(''); } });
    listView('');
    $('camStartSwitch').addEventListener('change', e => { store.set('camStart', e.target.checked); setTimeout(renderListCards, 0); });
    $('vibSwitch').addEventListener('change', e => { state.vibrate = e.target.checked; store.set('vibrate', state.vibrate); if (state.vibrate) buzz('ok'); });
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) { /* old browser */ }
    $('exportBtn').addEventListener('click', exportBackup);
    $('frontInput').addEventListener('change', onFrontFile);
    $('ghConnect').addEventListener('click', ghConnect);
    $('ghNow').addEventListener('click', () => ghBackup(true, true));
    $('ghRestore').addEventListener('click', ghRestore);
    $('ghOff').addEventListener('click', ghOff);
    $('ghSetBtn').addEventListener('click', () => { const f = $('ghForm'); f.hidden = !f.hidden; $('ghSetBtn').setAttribute('aria-expanded', String(!f.hidden)); });
    $('importInput').addEventListener('change', importBackup);
    $('shareProdBtn').addEventListener('click', shareProducts);
    $('prodInput').addEventListener('change', importProducts);
    $('histEdit').addEventListener('click', () => setHistEdit(!histEditing));   // v2.82
    $('clearHistory').addEventListener('click', () => {
      if (!confirm(t('confirm.clearHist'))) return;
      state.history = [];
      store.set('history', state.history);
      renderHistory();
    });
    $('detailBack').addEventListener('click', closeDetail);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('moreMenu')) closeMore(); else if (e.key === 'Escape' && !$('detail').hidden) closeDetail(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopCamera();
      else if (currentTab === 'scan' && history.state && history.state.view === 'scan' && !$('scanner').hidden && !stream) openScan(true);   // v2.60
      else if (currentTab === 'scan' && history.state && history.state.sheet && document.body.classList.contains('rsheet') && !stream) camUnderSheet();   // v3.15
    });
    try { history.replaceState({ tab: 'scan' }, '', location.pathname + location.search); } catch (e) { /* ignore */ }

    renderAvoid();
    renderFavs();
    renderHistory();
    renderRules();
    Promise.all([dbReady, ownReady, frontLoad()]).then(() => { renderRules(); renderAllergens(); renderTaught(); renderFavs(); renderHistory(); renderPack(); renderToCheckRow(); renderGh(); renderScanLog(); recallsReady.then(recallWatch); });
    // v2.44: the pack updates and the GitHub backup run by themselves (a few seconds after the start, when back online, when you come back to the app)
    const autoJobs = () => { packAuto(); ghMaybe(); ghAnswers(); };   // v2.83: + Claude's answers
    setTimeout(autoJobs, 4000);
    window.addEventListener('online', () => setTimeout(autoJobs, 1500));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(autoJobs, 1500); });

    if ('serviceWorker' in navigator) {
      // A new version took over (after a push): offer a reload. Not on the very first install.
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) $('updBar').hidden = false; });
      navigator.serviceWorker.register('sw.js').catch(() => { /* app still works online */ });
    }
    // Ask the browser to keep the saved data (it may otherwise clear it when the phone is short of space).
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(ok => ok || navigator.storage.persist()).catch(() => {}); } catch (e) { /* old browser */ }
    openFromUrl();
  }

  // ---------- v2.37: offline product pack (Open Food Facts / Open Beauty Facts, ODbL) ----------
  // A GitHub job builds it once a month (tools/build_pack.py) and puts it on the branch "pack". The app keeps it in IndexedDB:
  // one store per part ("main" = AT, BG, RO, SK; "de" = Germany, optional). Lookup order: your own products -> pack -> online.
  // v2.44: more countries (hu, cz, hr, it); one switch per part; the parts you switched on update by themselves once a week.
  const PACK_BASE = 'https://raw.githubusercontent.com/harisonbd/label-check/pack/';
  // v2.59 (user 29 Nov): Slovenia, Serbia, Greece, Poland, Switzerland, Turkey + USA (only sports food and supplements)
  const PACK_PARTS = ['main', 'de', 'hu', 'cz', 'hr', 'it', 'si', 'rs', 'gr', 'pl', 'ch', 'tr', 'us'];
  let packDbP = null, packInfoCache = null, packBusy = null, packMetaCache = null;
  function packDb() {
    if (!packDbP) {
      packDbP = new Promise((res, rej) => {
        if (!('indexedDB' in window)) { rej(new Error('no indexedDB')); return; }
        const rq = indexedDB.open('lc-pack', 3);   // v2.44: version 2 adds the stores of the new countries; v2.59: version 3 (7 more); old data stays
        rq.onupgradeneeded = () => { const db = rq.result; for (const p of PACK_PARTS.concat('meta')) if (!db.objectStoreNames.contains(p)) db.createObjectStore(p); };
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => rej(rq.error);
      });
      packDbP.catch(() => { packDbP = null; });
    }
    return packDbP;
  }
  const idbDone = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error || new Error('idb')); });
  const idbReq = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  async function packMeta(fresh) {
    if (packMetaCache && !fresh) return packMetaCache;
    try { const db = await packDb(); packMetaCache = (await idbReq(db.transaction('meta').objectStore('meta').get('parts'))) || {}; }
    catch (e) { packMetaCache = {}; }
    return packMetaCache;
  }
  // The same barcode can be written as UPC-A (12 digits) or EAN-13 with a 0 in front.
  const codeForms = c => [c].concat(c.length === 12 ? ['0' + c] : c.length === 13 && c[0] === '0' ? [c.slice(1)] : []);
  async function packFind(code) {
    const meta = await packMeta();
    const parts = PACK_PARTS.filter(p => meta[p]);
    if (!parts.length) return null;
    try {
      const db = await packDb(), tx = db.transaction(parts);
      for (const part of parts) for (const c of codeForms(code)) {
        const rec = await idbReq(tx.objectStore(part).get(c));
        if (rec) return packProduct(code, rec, meta[part].date);
      }
    } catch (e) { /* no pack: go online */ }
    return null;
  }
  // [kind, name, brand, ingredients, allergens, traces, additives] -> the same shape as a product from the online database
  // v2.56: the pack's nutrition field "kcal,fat,saturated,carbohydrates,sugars,protein,salt[,ml]" (per 100 g or ml, empty = unknown).
  function nutFromPack(f) {
    if (typeof f !== 'string' || !f) return null;
    const v = f.split(',').map(x => (x === '' ? null : Number(x)));
    const o = { kcal: v[0], fat: v[1], sat: v[2], carb: v[3], sugar: v[4], prot: v[5], salt: v[6] };
    for (const k in o) if (o[k] === undefined || (o[k] !== null && !(isFinite(o[k]) && o[k] >= 0 && o[k] <= (k === 'kcal' ? 1000 : 100)))) o[k] = null;
    if (!Object.values(o).some(x => x !== null)) return null;
    if (f.split(',')[7] === 'ml') o.ml = true;                          // a drink: per 100 ml
    return o;
  }
  function packProduct(code, r, date) {
    const kind0 = r[0] === 'c' ? 'cosmetic' : 'food', text = r[3] || '', kind = dbKind(kind0, text);   // v2.72: a cream filed as food = cosmetic
    const list = (s, pre) => String(s || '').split(',').filter(Boolean).map(x => pre + x);
    return {
      code, kind, source: kind0 === 'food' ? 'off' : 'obf', pack: date || true,
      name: withBrand(r[1], r[2]), brand: r[2] || '', image: '',   // v2.66: + brand
      ingredientsText: text, texts: text ? [text] : [],
      tags: list(r[6], 'en:'), allergens: list(r[4], 'en:'), traces: list(r[5], 'en:'), analysis: [],
      nutriscore: null, nova: null, nut: nutFromPack(r[7]), updated: null, fetchedAt: Date.now(),
      url: (kind0 === 'food' ? OFF : OBF) + '/product/' + code
    };
  }
  // After a result from the pack: when online, ask the online database quietly (pictures, categories for "Instead", newer text).
  function packRefresh(code) {
    if (navigator.onLine === false) return;
    fetchProduct(code).then(p => {
      if (!p) return;
      const before = state.products[code];
      const cur = state.current && state.current.p;
      if (!p.nut && cur && cur.code === code && cur.nut) p.nut = cur.nut;   // v2.56: keep the pack's nutrition when the online copy has none
      saveProduct(p);
      if (!cur || cur.code !== code || $('result').hidden) return;
      if (before && p.ingredientsText === before.ingredientsText && p.kind === before.kind && (!p.nut || before.nut)) {   // same answer: no jump on the screen (v2.54: unless nutrition came)
        // v2.64 (user 30 Nov, Almdudler: "why didn't it get the picture from Open Food Facts"): the pack has no pictures;
        // the online copy brings one -> show it in the name row now (it was saved, but only seen on the next visit)
        if (p.image && !before.image) { state.current.p = p; afterFront(p); }
        return;
      }
      const a = renderResult(p, t('status.updated'));
      addHistory(p, a.verdict);
    }).catch(() => { /* offline: the pack result stays */ });
  }
  async function packInfo(fresh) {
    if (packInfoCache && !fresh && Date.now() - packInfoCache.at < 6 * 3600e3) return packInfoCache.info;
    try {
      const r = await fetch(PACK_BASE + 'pack-info.json', { cache: 'no-store' });
      const info = r.ok ? await r.json() : null;
      packInfoCache = { at: Date.now(), info: info && info.parts ? info : null };
    } catch (e) { return packInfoCache ? packInfoCache.info : null; }
    return packInfoCache.info;
  }
  async function packDownload(part, quiet) {
    if (packBusy) return;
    if (!('DecompressionStream' in window)) { if (!quiet) toast(t('pack.old')); return; }
    packBusy = { part, got: 0, total: 0, cancel: false };
    renderPack();
    try {
      const info = await packInfo(true), pi = info && info.parts && info.parts[part];
      if (!pi) throw new Error('no pack');
      try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignore */ }
      const r = await fetch(PACK_BASE + pi.file, { cache: 'no-store' });
      if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
      packBusy.total = pi.bytes || 0;
      const count = new TransformStream({ transform(ch, c) { packBusy.got += ch.byteLength; renderPackBar(); c.enqueue(ch); } });
      const reader = r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
      const db = await packDb();
      await idbDone((() => { const tx = db.transaction(part, 'readwrite'); tx.objectStore(part).clear(); return tx; })());
      let buf = '', head = null, batch = [], n = 0;
      const flush = async () => {
        if (!batch.length) return;
        if (packBusy.cancel) throw new Error('cancel');
        const tx = db.transaction(part, 'readwrite'), s = tx.objectStore(part);
        for (const x of batch) s.put(x.slice(1), String(x[0]));
        await idbDone(tx); n += batch.length; batch = [];
      };
      for (;;) {
        if (packBusy.cancel) { try { reader.cancel(); } catch (e) { /* ignore */ } throw new Error('cancel'); }
        const { value, done } = await reader.read();
        if (value) buf += value;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const j = JSON.parse(line);
          if (!head) { head = j; continue; }
          if (Array.isArray(j) && j.length >= 2) batch.push(j);
          if (batch.length >= 2000) await flush();
        }
        if (done) break;
      }
      await flush();
      if (!head || !n) throw new Error('empty pack');
      const meta = Object.assign({}, await packMeta(true), { [part]: { date: head.date, n, bytes: packBusy.total } });
      const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(meta, 'parts'); await idbDone(tx);
      packMetaCache = meta;
      if (!quiet) toast(tn('pack.done', n, { n: fmtNum(n) }));
    } catch (e) {
      if (!quiet && !packBusy.cancel) toast(t('pack.fail'));
    }
    packBusy = null;
    renderPack();
  }
  async function packRemove(part) {
    try {
      const db = await packDb(), meta = Object.assign({}, await packMeta(true));
      delete meta[part];
      const tx = db.transaction([part, 'meta'], 'readwrite');
      tx.objectStore(part).clear(); tx.objectStore('meta').put(meta, 'parts');
      await idbDone(tx); packMetaCache = meta;
    } catch (e) { /* nothing to remove */ }
    renderPack();
  }
  const fmtNum = n => { try { return Number(n).toLocaleString(LOCALE[LANG]); } catch (e) { return String(n); } };
  const fmtMB = b => (Math.max(0.1, b / 1048576)).toLocaleString(LOCALE[LANG], { maximumFractionDigits: 1 }) + ' MB';
  function renderPackBar() {
    const bar = $('packBar');
    if (!bar) return;
    bar.hidden = !packBusy;
    if (packBusy && packBusy.total) bar.value = Math.min(100, Math.round(packBusy.got / packBusy.total * 100));
  }
  // v2.44: which parts you want (your switches). Before v2.44 there were no switches: the parts on the phone count as switched on.
  function packWanted() {
    const w = store.get('packWant', null);
    return Array.isArray(w) ? PACK_PARTS.filter(p => w.includes(p)) : PACK_PARTS.filter(p => packMetaCache && packMetaCache[p]);
  }
  async function packToggle(part, on, input) {
    await packMeta();
    const want = packWanted().filter(p => p !== part);
    if (on) {
      store.set('packWant', want.concat(part));
      renderPack();
      packRun();                                   // you asked for it: download now, also on mobile data
      return;
    }
    const meta = await packMeta();
    if ((meta[part] || (packBusy && packBusy.part === part)) && !confirm(t('pack.rmAsk', { name: t('pack.' + part) }))) { input.checked = true; return; }
    store.set('packWant', want);
    if (packBusy && packBusy.part === part) packBusy.cancel = true;
    await packRemove(part);
  }
  // Downloads every switched-on part that is missing or has a newer version on GitHub, one after the other.
  let packRunning = false, packRunAgain = false;
  async function packRun() {
    if (packRunning) { packRunAgain = true; return; }
    packRunning = true;
    try {
      do {
        packRunAgain = false;
        if (!packWanted().length || navigator.onLine === false) break;
        const info = await packInfo(true);
        if (!info) break;
        store.set('packCheck', Date.now());
        for (const part of packWanted()) {
          const meta = await packMeta(true), pi = info.parts[part], have = meta[part];
          if (!pi || !packWanted().includes(part)) continue;
          if (!have || info.date > have.date) await packDownload(part, !!have);
        }
      } while (packRunAgain);
    } catch (e) { /* try again next time */ }
    packRunning = false;
    renderPack();
  }
  // Once a week (and at once for a part you switched on that is not on the phone yet). Updates only on Wi-Fi when the browser tells.
  async function packAuto() {
    const meta = await packMeta(), want = packWanted();
    if (!want.length || navigator.onLine === false || packRunning) return;
    const missing = want.some(p => !meta[p]), c = navigator.connection;
    if (!missing && c && (c.type === 'cellular' || c.saveData)) return;
    if (missing || Date.now() - store.get('packCheck', 0) > 7 * 864e5) packRun();
  }
  let packMoreOpen = false;   // v3.14: "More countries" stays open while you switch countries
  async function renderPack() {
    if (!$('packRows')) return;
    const meta = await packMeta(), info = packInfoCache ? packInfoCache.info : null, want = packWanted();
    const rows = PACK_PARTS.map(part => {
      const have = meta[part], pi = info && info.parts && info.parts[part], on = want.includes(part);
      const busy = packBusy && packBusy.part === part, newer = have && pi && pi.file && info.date > have.date;
      const st = busy ? t('pack.busy')
        : have ? fmtNum(have.n) + ' · ' + fmtDate(Date.parse(have.date)) + (newer ? ' · ' + t('pack.newer') : '')
        : pi ? (on ? t('pack.wait') + ' · ' + fmtMB(pi.bytes) : fmtMB(pi.bytes))
        : info && packInfoCache ? (on ? t('pack.wait') : t('pack.notReady'))
        : info === null && packInfoCache ? t('pack.notReady') : on ? t('pack.wait') : t('pack.noInfo');
      return el('div', { class: 'lrow packset', 'data-part': part },
        el('label', { class: 'lt', for: 'packSw-' + part }, el('span', { text: t('pack.' + part) }), el('small', { id: 'packState-' + part, text: st })),
        el('span', { class: 'switch' }, el('input', { type: 'checkbox', role: 'switch', id: 'packSw-' + part, checked: on || null,
          onchange: e => packToggle(part, e.target.checked, e.target) })));
    });
    // v3.14 (user 9 Dec, "countries fold"): the countries you have or switched on stay on top; the others fold under
    // "More countries (12)". Nothing on: the plain list as before.
    const mine = PACK_PARTS.map((part, i) => [!!(want.includes(part) || meta[part] || (packBusy && packBusy.part === part)), rows[i]]);
    const top = mine.filter(x => x[0]).map(x => x[1]), rest = mine.filter(x => !x[0]).map(x => x[1]);
    if (!top.length || !rest.length) $('packRows').replaceChildren(...rows);
    else {
      const more = el('details', { class: 'fold packmore', id: 'packMore' },
        el('summary', { class: 'lrow' }, el('span', { class: 'lt', text: t('pack.more') }), el('span', { class: 'lv', text: String(rest.length) }), icon(ICON.chev, 'chev')), ...rest);
      more.open = packMoreOpen;
      more.addEventListener('toggle', () => { packMoreOpen = more.open; });
      $('packRows').replaceChildren(...top, more);
    }
    const nAll = PACK_PARTS.reduce((x, p) => x + ((meta[p] && meta[p].n) || 0), 0);
    $('packSub').textContent = nAll ? fmtNum(nAll) : t('ls.off');
    const last = store.get('packCheck', 0);
    $('packAuto').hidden = !want.length;
    $('packAutoSub').textContent = t('ls.packAuto', { when: last ? fmtDay(last) : t('pack.notYet') });
    renderPackBar();
  }

  // ---------- v2.40: "To check" (agreed 25 Nov, mockup "2 To check + send") ----------
  // Photo reads that you did not mark as correct wait here. One button makes ONE file for Claude (all of them, with small
  // photos). Claude sends back a JSON answer; "Import answer" puts the correct lists into your products. Nothing leaves the
  // phone unless you share the file.
  const CLAUDE_BATCH_NOTE =
    'NOTE FOR CLAUDE: This file comes from the Label Check app: {n} products. {a} are label photos the app read; {b} are other new scans ("scan": true, no photos). For each product the JSON below has "code", "name", "kind", the list the app used ("text"), its rows ("group" "unknown" = the app did not know the name) and its verdict. Photo reads also have the label photos ("photos", base64 JPEG; some have none); scans have "from" (where the list came from).\n' +
    'Please, for each photo read: 1) read the ingredient list from the photos (no photos: check "text" for misread names), 2) write the correct full list in the language on the label, 3) say in a few words what the app got wrong. For each scan: check that the app found every ingredient and that the verdict fits. Reply for EVERY product: with "ingredients" when the list needed a fix, or with "ok": true (no "ingredients") when the list is right - then the app marks it "Checked by Claude". A scan with "changed": true was checked by Claude before ("checked" = that list) and the database list ("text") changed since: always reply for it with the correct list now.\n' +
    'Then reply with ONE file named label-check-answer.json (or one code block) that has exactly this JSON and nothing else:\n' +
    '{"labelCheckAnswer":1,"products":[{"code":"<code as given>","name":"<product name>","kind":"food|cosmetic|household","ingredients":"<full list, language of the label>","en":"<English translation, or empty>","note":"<what was wrong, short>"},{"code":"<code>","ok":true,"note":"<short>"}]}\n' +
    'If you cannot read a list, use "ingredients": null and say why in "note". A photo read with no usable list (no photo, wrong part of the pack): reply {"code":"<code>","drop":true,"note":"<why>"} - it leaves the list. Keep every "code" exactly as given.\n' +
    'A quick capture ("capture": true) has only photos of the pack (front, list, nutrition), nothing read by the app: read the list from the photos and reply with "name", "kind" and "ingredients" (a database list in "text": check it against the photos).\n\n';
  // v2.79: a product whose barcode is in our own list (data/products.json) is answered: it leaves "To check"
  const ownHas = code => isBarcode(code) && OWN.some(x => ownCode(x) === code);
  // v2.91: a quick capture waits until Claude answers (a newer capture of the same product waits again)
  const capWaits = p => !!(p && p.capture && !(p.claude && p.claude.at > p.capture.at) && !(p.claudeDrop && p.claudeDrop.at > p.capture.at));
  const toCheck = () => Object.values(state.products).filter(p => p && ((p.source === 'label' && p.read && p.read.photo && !p.read.typed && !p.readOk && !p.claude && !p.claudeDrop && !p.shared && !ownHas(p.code)) || capWaits(p)))
    .sort((x, y) => (y.fetchedAt || 0) - (x.fetchedAt || 0));
  // v2.80 (user 3 Dec: "analyze all products, sometimes there are small things the app doesn't find"): every product you
  // scanned since the last file goes too, without photos. Not again after it was sent; not our list; not one Claude checked.
  // v2.83 (user 4 Dec: "a repeated product that you checked will show the result that you fixed" + "Recipe-change alert"):
  // a list Claude fixed stays; once a month the app looks at the database list again. When it is not the list Claude saw,
  // the result says so and the product goes to Claude with the next file ("changed": true). Letters and digits only, so a
  // new comma or space is no change.
  const WATCH_DAYS = 30;
  const listKey = x => String(x || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const dbSource = p => !!p && (p.source === 'off' || p.source === 'obf');
  const changedLists = () => Object.values(state.products).filter(p => p && p.claude && p.claude.changed && !p.claude.changed.sent);
  let watchBusy = false;
  async function claudeWatch(p) {
    if (!p || !p.claude || !dbSource(p) || !isBarcode(p.code) || watchBusy || navigator.onLine === false) return;
    const c = p.claude;
    if (c.changed || Date.now() - (c.seen || c.at || 0) < WATCH_DAYS * 864e5) return;
    watchBusy = true;
    let q = null;
    try { q = await fetchProduct(p.code); } catch (e) { q = undefined; }
    watchBusy = false;
    const cur = state.products[p.code];
    if (q === undefined || !cur || !cur.claude) return;                 // offline or gone: next time
    cur.claude.seen = Date.now();
    if (q && q.ingredientsText) {
      const k = listKey(q.ingredientsText);
      if (!cur.claude.base) cur.claude.base = k;                        // fixed before v2.83: today's database list is the start
      else if (k !== cur.claude.base) cur.claude.changed = { at: Date.now(), text: q.ingredientsText.slice(0, 4000) };
    }
    saveProduct(cur);
    if (cur.claude.changed) {
      if (state.current && state.current.p && state.current.p.code === cur.code && !$('result').hidden) renderResult(cur);
      renderHistory(); renderToCheckRow();
    }
  }
  function newScans() {
    // v2.81 (user 3 Dec: "go back in my history and also fix my bad labels"): the first file after v2.81 has the whole History
    // (what was not sent before); then only scans since the last file
    const since = store.get('chkHist81', false) ? store.get('chkSent', 0) || new Date().setHours(0, 0, 0, 0) : 0, done = new Set(store.get('chkDone', []));
    const chk = new Set(toCheck().map(p => p.code));
    return state.history.filter(h => h && h.time > since && !done.has(h.code) && !chk.has(h.code) && !ownBy(h.code))
      .map(h => productBy(h.code)).filter(p => p && !p.claude && !p.claudeDrop);
  }
  // v2.84: scans sent in an earlier file that wait for Claude's answer (label photos keep their own "sent" mark)
  function sentScans() {
    const chk = new Set(toCheck().map(p => p.code));
    return store.get('chkOut', []).filter(c => !chk.has(c)).map(c => productBy(c))
      .filter(p => p && !p.claudeDrop && (!p.claude || (p.claude.changed && p.claude.changed.sent)));
  }
  let photoDbP = null;
  function photoDb() {
    if (!photoDbP) {
      photoDbP = new Promise((res, rej) => {
        if (!('indexedDB' in window)) { rej(new Error('no indexedDB')); return; }
        const rq = indexedDB.open('lc-photos', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('p');
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      });
      photoDbP.catch(() => { photoDbP = null; });
    }
    return photoDbP;
  }
  // v2.92: the answer card can ask for the photos before they are in the store: it gets this save's record
  function savePhotos(code, files, boxes, strip) {
    const job = savePhotosNow(code, files, boxes, strip);
    photoRecNow.delete(code);
    photoRecs.set(code, job.then(r => { if (r) { photoRecNow.set(code, r); return r; } photoRecs.delete(code); return getPhotoRec(code); }));
    return job;
  }
  async function savePhotosNow(code, files, boxes, strip) {      // small JPEGs (about 100 KB each), at most 6 per product
    try {
      const got = await Promise.all(files.slice(0, 6).map(f => smallPhoto(f, 1400)));   // v2.91: whole photos, so a bit bigger
      const keep = got.map((u, i) => (u ? i : -1)).filter(i => i >= 0);
      const list = keep.map(i => got[i]);
      if (!list.length) return;
      const bx = boxes ? keep.map(i => boxes[i] || null) : null;     // v2.92: the reader's word boxes, 0..1 of each photo
      const db = await photoDb(), tx = db.transaction('p', 'readwrite');
      const rec = Object.assign({ at: Date.now(), list }, bx && bx.some(Boolean) ? { boxes: bx } : {}, strip ? { strip } : {});   // v3.34: strip (about 10 KB)
      tx.objectStore('p').put(rec, code); await idbDone(tx);
      return rec;
    } catch (e) { return null; /* no photo store: the file goes without photos */ }
  }
  async function getPhotos(code) {
    try { const db = await photoDb(); const v = await idbReq(db.transaction('p').objectStore('p').get(code)); return (v && v.list) || []; } catch (e) { return []; }
  }
  const photoRecs = new Map(), photoRecNow = new Map();   // v2.92: code -> promise of { list, boxes }; and the ones already read
  function getPhotoRec(code) {
    if (!photoRecs.has(code)) photoRecs.set(code, (async () => { try { const db = await photoDb(); return (await idbReq(db.transaction('p').objectStore('p').get(code))) || null; } catch (e) { return null; } })()
      .then(r => { if (r) photoRecNow.set(code, r); return r; }));
    return photoRecs.get(code);
  }
  async function dropPhotos(codes) {
    codes.forEach(c => { photoRecs.delete(c); photoRecNow.delete(c); });
    try { const db = await photoDb(), tx = db.transaction('p', 'readwrite'), s = tx.objectStore('p'); codes.forEach(c => s.delete(c)); await idbDone(tx); } catch (e) { /* ignore */ }
  }

  // ---------- v2.44: product photo (user OK, picture 21) ----------
  // Your own front photo of a product (about 360 px, 15-30 KB), in "lc-photos" under "f:<code>". Shown in the result, History and
  // "Последни". No own photo: the Open Food Facts photo (products from the internet), else the icon. A product with a photo is your own
  // product (never removed by the limit). The photos go into the backup file and the GitHub backup.
  const frontUrls = new Map();
  let frontFor = null;
  const frontOf = code => frontUrls.get(code) || null;
  async function frontLoad() {
    try {
      const db = await photoDb(), s = db.transaction('p').objectStore('p'), range = IDBKeyRange.bound('f:', 'f:\uffff');
      const [keys, vals] = await Promise.all([idbReq(s.getAllKeys(range)), idbReq(s.getAll(range))]);
      keys.forEach((k, i) => { if (vals[i] && vals[i].b && !frontUrls.has(k.slice(2))) frontUrls.set(k.slice(2), URL.createObjectURL(vals[i].b)); });
    } catch (e) { /* no photo store: no photos */ }
  }
  async function frontBlob(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(res, 'image/jpeg', 0.75));
  }
  async function putFront(code, blob) {
    const db = await photoDb(), tx = db.transaction('p', 'readwrite');
    tx.objectStore('p').put({ at: Date.now(), b: blob }, 'f:' + code); await idbDone(tx);
    const old = frontUrls.get(code); if (old) URL.revokeObjectURL(old);
    frontUrls.set(code, URL.createObjectURL(blob));
  }
  async function getFront(code) {
    try { const db = await photoDb(), v = await idbReq(db.transaction('p').objectStore('p').get('f:' + code)); return (v && v.b) || null; } catch (e) { return null; }
  }
  async function delFront(code) {
    try { const db = await photoDb(), tx = db.transaction('p', 'readwrite'); tx.objectStore('p').delete('f:' + code); await idbDone(tx); } catch (e) { /* ignore */ }
    const old = frontUrls.get(code); if (old) URL.revokeObjectURL(old);
    frontUrls.delete(code);
  }
  function askFront(p) { frontFor = p; const i = $('frontInput'); i.value = ''; i.click(); }
  async function onFrontFile(e) {
    const file = e.target.files && e.target.files[0], p = frontFor;
    frontFor = null; e.target.value = '';
    if (!file || !p) return;
    try {
      const blob = await frontBlob(file);
      if (!blob) throw new Error('no photo');
      await putFront(p.code, blob);
      const q = state.products[p.code] || p;
      q.front = Date.now(); saveProduct(q);
      afterFront(q); toast(t('front.saved'));
      if (!q.name || q.nameFrom === 'photo') frontName(q.code, file);   // v2.63: read the name from the front
    } catch (err) { toast(t('front.fail')); }
  }
  async function removeFront(p) {
    await delFront(p.code);
    const q = state.products[p.code] || p;
    delete q.front; saveProduct(q); afterFront(q);
  }
  function afterFront(q) {
    const cur = state.current && state.current.p, bar = document.querySelector('#result .g2bar'), oldW = document.querySelector('#answer.v-unknown .qw');
    if (cur && cur.code === q.code && bar && !$('result').hidden) {
      bar.replaceWith(g2Bar(q));                                   // v3.07: the thumb in the top bar
      if (oldW) oldW.replaceWith(qWord(q, state.current.a.verdict));   // v2.70: the big picture ("No ingredients" card)
    }
    renderHistory();
  }
  // the small picture in lists: your photo > Open Food Facts photo > icon
  function thumbOf(p) {
    const src = frontOf(p.code) || p.image;
    return el('span', { class: 'thumb' }, icon(ICON[KIND_ICON[p.kind] || 'food']), src ? el('img', { src, alt: '', loading: 'lazy', onerror: e => e.target.remove() }) : null);
  }
  // v2.88 (user 5 Dec, mockup "To check by Claude" -> A · Steps): one state for the row and the screen. new = something to send;
  // wait = sent, the next step is yours (write "check"; file way: import the answer); done = Claude's answer came (3 days)
  function chkState() {
    const list = toCheck(), waiting = list.filter(p => !p.sent), sentP = list.filter(p => p.sent), scans = newScans().concat(changedLists());
    const isNew = new Set(waiting.concat(scans).map(p => p.code)), sentS = sentScans().filter(p => !isNew.has(p.code));
    const nNew = waiting.length + scans.length, nSent = sentP.length + sentS.length, la = store.get('chkLast', null), last = store.get('chkRepo', null);
    const fresh = !!(la && la.at && Date.now() - la.at < 3 * 864e5);
    const st = nNew ? 'new' : nSent ? 'wait' : fresh ? 'done' : 'none';
    const sentAt = Math.max(store.get('chkSent', 0) || 0, (last && last.at) || 0);
    return { st, waiting, sentP, scans, sentS, nNew, nSent, la, last, sentAt, repo: !!ghCfg(), rowDone: st === 'done' && la.at > store.get('chkDoneSeen', 0) };
  }
  function chkRowSub(c) {
    const pill = (cls, text) => el('b', { class: 'cpill ' + cls, text });
    if (c.st === 'new') return [pill('p-new', t('chk.pillNew', { n: c.nNew })), ' ', c.nSent ? t('chk.rowNewWait', { m: c.nSent }) : t('chk.rowNew')];
    if (c.st === 'wait') return [pill('p-turn', t('chk.pillTurn')), ' ', t(c.repo ? 'chk.rowWait' : 'chk.rowWaitFile', { m: c.nSent })];
    return [pill('p-done', t('chk.pillDone')), ' ', t('chk.rowDone', { n: (c.la && c.la.n) || 0 })];
  }
  function renderToCheckRow() {
    const row = $('toCheckRow');
    if (!row) return;
    const c = chkState(), show = c.st === 'new' || c.st === 'wait' || c.rowDone;
    row.hidden = !show;
    if (show) {                                                          // v3.40: one line on the start screen: the pill only
      const all = chkRowSub(c), pill = all[0], full = all.map(x => (x.textContent !== undefined ? x.textContent : x)).join('').trim();
      if (c.st === 'new') pill.textContent = String(c.nNew);
      $('toCheckSub').replaceChildren(pill, ...(c.st === 'wait' ? [' ', t('chk.sentN', { m: c.nSent })] : []));   // v2.85 (user 4 Dec): it shows that you sent them
      row.setAttribute('aria-label', t('chk.row') + ': ' + full);
    }
    const h = $('histCheckRow');
    if (h) { h.hidden = !show; if (show) { $('histCheckSub').replaceChildren(...[...$('toCheckSub').childNodes].map(x => x.cloneNode(true))); h.setAttribute('aria-label', row.getAttribute('aria-label')); } }
  }
  function openCheck() {
    if (currentTab !== 'scan') setTab('scan');   // v2.47: it opens from History too
    showPanel('checkPanel');
    if (!history.state || history.state.view !== 'check') pushState({ tab: 'scan', view: 'check' });
    const la = store.get('chkLast', null);
    if (la && la.at && chkState().st === 'done') store.set('chkDoneSeen', la.at);   // v2.88: "Done" leaves the start row once seen
    renderCheck();
  }
  // v2.84 (user 4 Dec: "the check by Claude should state exactly that the new ones are to be send"; mockup "to check A · steps on ·
  // sent folded on"): every product that goes now is a row (label photos and scans, tag "new"); the sent ones wait in a fold;
  // after sending to the private backup a card says to write "check" to Claude
  const chkFrom = p => !String(p.ingredientsText || '').trim() ? t('chk.noList') : p.source === 'obf' ? 'Open Beauty Facts'
    : p.source === 'off' ? (p.pack ? t('src.offline') : 'Open Food Facts') : p.source === 'label' ? t(p.read && p.read.typed ? 'src.typed' : 'src.photo') : '';
  function chkRow(p, scan, tag, sub) {
    return el('li', {}, el('button', { type: 'button', class: 'qrow', onclick: () => openSaved(p.code) },
      el('span', { class: 'thumb', 'aria-hidden': 'true' }, icon(scan ? ICON.code : ICON.cam || 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z')),
      el('span', { class: 'qtx' }, el('strong', { text: p.name || firstNames(p) || t('chk.noName') }), sub ? el('small', { text: sub }) : null), icon(ICON.chev, 'chev')));
  }
  async function renderCheck() {
    const c = chkState(), repo = c.repo, last = c.last;
    const nNew = c.nNew, nSent = c.nSent, st = c.st;
    $('chkCount').textContent = nNew || nSent ? '(' + (nSent ? t(nNew ? 'chk.newSent' : 'chk.sentN', { n: nNew, m: nSent }) : nNew) + ')' : '';
    $('chkHeadline').textContent = st === 'new' ? tn('chk.hNew', nNew) : st === 'wait' ? tn('chk.hWait', nSent) : st === 'done' ? tn('chk.hDone', c.la.n || 0) : t('chk.hNone');
    // 3 steps: 1 send, 2 your turn (write "check" / send the file), 3 the answer; the step that is now is marked
    const cur = st === 'new' ? 1 : st === 'wait' ? 2 : st === 'done' ? 4 : 0;
    document.querySelectorAll('#chkSteps li').forEach(li => {
      const n = +li.dataset.s, key = repo && n === 2 && st === 'wait' ? 'chk.pillTurn' : (repo ? 'ls.s' : 'ls.f') + n, sp = li.querySelector('span'), i = li.querySelector('i');
      sp.dataset.t = key; sp.textContent = t(key);
      li.classList.toggle('done', n < cur); li.classList.toggle('now', n === cur); li.classList.toggle('go', n === cur && st === 'new');
      i.textContent = n < cur ? '✓' : String(n);
    });
    const kw = (s, w) => { const i = s.indexOf(w); return i < 0 ? [s] : [s.slice(0, i), el('b', { class: 'kw', text: w }), s.slice(i + w.length)]; };
    $('chkTurn').hidden = st !== 'wait';
    if (st === 'wait') {
      $('chkTurnText').replaceChildren(...kw(t(repo ? 'ls.turn' : 'ls.turnFile'), 'check'));
    }
    const nPh = new Map(await Promise.all(toCheck().map(p => getPhotos(p.code).then(l => [p.code, l.length]))));
    const photoRow = (p, tag) => chkRow(p, false, tag, p.claudeNote ? t('chk.claudeNote', { note: p.claudeNote }) : '');
    const scanRow = (p, tag) => chkRow(p, true, tag, p.claude && p.claude.changed ? t('hist.changed') : String(p.ingredientsText || '').trim() ? '' : t('chk.noList'));
    // list 1: what goes now (or, when the answer came, what Claude checked)
    let rows1 = [], head1 = '', when1 = '';
    if (nNew) { rows1 = c.waiting.map(p => photoRow(p, 'new')).concat(c.scans.map(p => scanRow(p, 'new'))); head1 = t('ls.new') + ' · ' + nNew; when1 = ''; }
    else if (st === 'done') {
      const ps = (c.la.codes || []).map(code => productBy(code)).filter(Boolean);
      rows1 = ps.map(p => chkRow(p, p.source !== 'label', 'done', p.claudeNote || (p.claude && p.claude.note) || ''));
      head1 = t('ls.checked') + ' · ' + (c.la.n || ps.length); when1 = fmtDay(c.la.at);
    }
    $('chkHeadRow').hidden = !head1; $('chkHead').hidden = !head1;
    $('chkHead').textContent = head1; $('chkHeadWhen').textContent = when1;
    $('chkList').replaceChildren(...rows1);
    // list 2: sent, waiting for the answer (always open)
    $('chkWaitRow').hidden = !nSent;
    $('chkWaitHead').textContent = t('ls.sent') + ' · ' + nSent;
    $('chkWaitWhen').textContent = c.sentAt ? fmtDay(c.sentAt) : '';
    $('chkSentList').replaceChildren(...c.sentP.map(p => photoRow(p, 'sent')), ...c.sentS.map(p => scanRow(p, 'sent')));
    $('chkEmpty').hidden = st !== 'none';
    // v2.79: only the new ones go; the file way can send the photo reads again (the private backup has them already)
    const again = !nNew && c.sentP.length > 0 && !(repo && last);
    $('chkSendT').textContent = nNew ? t('ls.send', { n: nNew }) : again ? t('ls.again', { n: c.sentP.length }) : t('chk.nothing');
    $('chkSend').disabled = !nNew && !again;
    $('chkSend').hidden = !nNew && !again;
    // with the private backup the answer comes by itself: "Import answer" moves into the fold
    const pf = $('chkPasteFold'), imp = $('chkImport'), sum = $('chkPasteSum');
    if (repo && imp.parentElement !== pf) sum.after(imp);
    if (!repo && imp.parentElement === pf) $('chkSend').after(imp);
    sum.dataset.t = repo ? 'chk.import' : 'ls.paste'; sum.textContent = t(sum.dataset.t);
    const la = c.la;
    $('chkLast').textContent = la && la.at && st !== 'done' ? t('ls.last', { date: fmtDay(la.at), n: la.n || 0 }) : '';
    renderToCheckRow();
  }
  async function sendCheck() {
    const all = toCheck(), scans = newScans().concat(changedLists()), list = all.some(p => !p.sent) || scans.length ? all.filter(p => !p.sent) : all;   // v2.83
    if (!list.length && !scans.length) return;
    const btn = $('chkSend'); btn.disabled = true;
    try {
      const products = [];
      for (const p of list) {
        const a = analyze(p);
        products.push(Object.assign({ code: p.code, name: p.nameFrom === 'capture' ? '' : p.name || '', kind: p.kind, verdict: a.verdict, text: p.ingredientsText || '',
          rows: a.rows.map(r => ({ text: r.text || '', group: r.group })), photos: await getPhotos(p.code) }, capWaits(p) ? { capture: true, brand: p.brand || '', from: p.source || '' } : {}));
      }
      for (const p of scans) {
        if (p.claude && p.claude.changed) {   // v2.83: the database list changed since Claude's check
          const q = Object.assign({}, p, { ingredientsText: p.claude.changed.text, texts: [p.claude.changed.text], claude: null }), a = analyze(q);
          products.push({ code: p.code, name: p.name || '', brand: p.brand || '', kind: p.kind, scan: true, changed: true, from: p.source || '',
            checked: p.ingredientsText || '', verdict: a.verdict, text: p.claude.changed.text, rows: a.rows.map(r => ({ text: r.text || r.label || '', group: r.group })) });
          continue;
        }
        const a = analyze(p);
        products.push({ code: p.code, name: p.name || '', brand: p.brand || '', kind: p.kind, scan: true,
          from: p.source === 'label' ? (p.read && p.read.typed ? 'typed' : 'photo ✓') : (p.source || ''), verdict: a.verdict, text: p.ingredientsText || '',
          rows: a.rows.map(r => ({ text: r.text || r.label || '', group: r.group })) });   // v2.81: extra rows (liquorice …) have only a label
      }
      const data = { app: 'Label Check', version: (document.querySelector('.ver') || {}).textContent || '', created: new Date().toISOString(), language: LANG, batch: products.length, products,
        scanLog: scanLogExport() };   // v3.27 (user 12 Dec): the scan log goes with every file
      const d = new Date(), pad = n => String(n).padStart(2, '0');
      const name = 'label-check-to-check-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.txt';
      const note = CLAUDE_BATCH_NOTE.replace('{n}', String(products.length)).replace('{a}', String(list.length)).replace('{b}', String(scans.length));
      const file = new File([note + JSON.stringify(data)], name, { type: 'text/plain' });
      // v2.84 (user 4 Dec: "Yes, but I start it"): with the GitHub backup on, the file goes to tocheck/ in your private repo and you
      // only write "check" to Claude; Claude answers into answers/ (the app imports it by itself). Not private / offline / error =
      // the share sheet as before.
      let done = false, repoName = '';
      const g = ghCfg();
      if (g && navigator.onLine !== false) {
        try {
          const ri = await ghFetch(g, '');
          if (ri.ok && (await ri.json()).private === true) {
            repoName = name.replace(/\.txt$/, '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.txt');
            await ghPut(g, 'tocheck/' + repoName, new TextEncoder().encode(note + JSON.stringify(data)), 'To check by Claude: ' + products.length + ' products');
            done = true;
          }
        } catch (e) { repoName = ''; }
      }
      if (!done) done = await nativeShare(file, name);
      if (!done && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Label Check' }); done = true; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      if (!done) {
        const url = URL.createObjectURL(file), link = document.createElement('a');
        link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      const now = Date.now();
      for (const p of list) { p.sent = now; saveProduct(p); }
      for (const p of scans) if (p.claude && p.claude.changed) { p.claude.changed.sent = now; saveProduct(p); }   // v2.83
      store.set('chkDone', store.get('chkDone', []).concat(list.concat(scans).map(p => p.code)).slice(-3000));   // v2.80: sent once
      store.set('chkSent', now);
      store.set('chkHist81', true);
      store.set('chkRepo', repoName ? { at: now, n: products.length, name: repoName } : null);   // v2.84: shows "write check to Claude"
      store.set('chkOut', [...new Set(store.get('chkOut', []).concat(scans.map(p => p.code)))].slice(-300));   // v2.84: sent scans wait for the answer
      toast(t(repoName ? 'chk.repoToast' : 'chk.sentToast'));
    } finally { btn.disabled = false; renderCheck(); }
  }
  function parseAnswer(raw) {
    const s = String(raw || ''), i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i < 0 || j < i) return null;
    let o;
    try { o = JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
    if (!o || o.labelCheckAnswer !== 1 || !Array.isArray(o.products)) return null;
    return o.products.filter(x => x && typeof x.code === 'string').slice(0, 500);
  }
  // v2.83: auto = from the "answers" folder of your private GitHub backup (no toast here; the caller says it)
  function importAnswer(raw, auto) {
    const items = parseAnswer(raw);
    if (!items) { if (!auto) toast(t('chk.bad')); return false; }
    let n = 0, skip = 0;
    const done = [];
    for (const x of items) {
      const p = state.products[x.code];
      if (!p) { skip++; continue; }
      const ingr = typeof x.ingredients === 'string' ? x.ingredients.trim().slice(0, 4000) : '';
      const note = typeof x.note === 'string' ? x.note.trim().slice(0, 300) : '';
      // v2.84 (user 4 Dec: "Yes, mark all you check"): "ok": true = the list is right as it is -> "Checked by Claude", list kept
      // (a changed database list that Claude says is right becomes the list)
      if (!ingr && x.ok === true) {
        if (p.claude && p.claude.changed) { p.ingredientsText = p.claude.changed.text; p.texts = [p.claude.changed.text]; }
        const k = dbSource(p) ? listKey(p.ingredientsText) : '';
        p.claude = Object.assign({ at: Date.now(), note, seen: Date.now() }, k ? { base: k } : {});
        ['sent', 'claudeNote'].forEach(f => { delete p[f]; });
        saveProduct(p);
        n++; done.push(p.code);
        continue;
      }
      if (!ingr && x.drop === true) {   // v2.88: no usable photo: Claude answers once, the product leaves "Claude check" (user 2 Dec)
        p.claudeDrop = { at: Date.now(), note }; if (note) p.claudeNote = note; delete p.sent;
        saveProduct(p);
        n++; done.push(p.code);
        continue;
      }
      if (!ingr) {   // Claude could not read it: it waits again (v2.80: a scan with a note only: nothing to change)
        if (p.source === 'label' || p.capture) { delete p.sent; if (note) p.claudeNote = note; saveProduct(p); }
        continue;
      }
      const en = typeof x.en === 'string' ? x.en.trim().slice(0, 4000) : '';
      // v2.83: the database list Claude saw, to see later if it changes (a changed list Claude checks again: the new one)
      const base = p.claude && p.claude.changed ? listKey(p.claude.changed.text) : p.claude && p.claude.base ? p.claude.base : dbSource(p) ? listKey(p.ingredientsText) : '';
      p.ingredientsText = ingr;
      p.texts = [ingr].concat(en ? ['EN: ' + en] : []);
      if (typeof x.name === 'string' && x.name.trim() && (!p.name || p.nameFrom === 'photo' || p.nameFrom === 'capture')) { p.name = x.name.trim().slice(0, 120); delete p.nameFrom; }
      if (KINDS.includes(x.kind) && !p.kindSet) p.kind = x.kind;
      p.claude = Object.assign({ at: Date.now(), note, seen: Date.now() }, base ? { base } : {});
      ['sent', 'claudeNote', 'readAdded', 'readDropped', 'readKept', 'readLeft', 'readFixed'].forEach(k => { delete p[k]; });
      saveProduct(p);
      n++; done.push(p.code);
    }
    dropPhotos(done);
    if (done.length) store.set('chkOut', store.get('chkOut', []).filter(c => !done.includes(c)));   // v2.84
    if (n) store.set('chkLast', { at: Date.now(), n, codes: done.slice(0, 60) });   // v2.88: codes for the "Checked" list
    if (!auto) toast(tn('chk.imported', n) + (skip ? ' ' + tn('chk.skipped', skip) : ''));
    renderCheck();
    renderHistory();
    return auto ? n : true;
  }
  // v2.83 (user 4 Dec, "Answers arrive by themselves"): Claude puts each answer file in the folder "answers" of your private
  // GitHub backup repo; the app imports every file it has not imported before (by its sha), at the start, when you come back
  // to the app and on History (at most every 10 minutes). Files stay in the repo (nothing is deleted).
  const ANS_DIR = 'answers';
  let ansAt = 0, ansBusy = false;
  async function ghAnswers(force) {
    const g = ghCfg();
    if (!g || ansBusy || navigator.onLine === false || (!force && Date.now() - ansAt < 10 * 60e3)) return 0;
    ansBusy = true; ansAt = Date.now();
    let n = 0;
    try {
      const r = await ghFetch(g, '/contents/' + ANS_DIR);
      if (!r.ok) return 0;                                              // 404 = no folder yet
      const list = await r.json(), done = new Set(store.get('ansDone', []));
      const todo = (Array.isArray(list) ? list : []).filter(f => f && f.type === 'file' && /\.json$/i.test(f.name) && f.sha && !done.has(f.sha))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const f of todo) {
        const rr = await ghFetch(g, '/contents/' + ANS_DIR + '/' + encodeURIComponent(f.name), { raw: true });
        if (!rr.ok) continue;
        const got = importAnswer(await rr.text(), true);
        done.add(f.sha); store.set('ansDone', [...done].slice(-300));
        if (got) n += got;
      }
      if (n) toast(tn('chk.auto', n));
    } catch (e) { /* next time */ }
    finally { ansBusy = false; }
    return n;
  }

  // ---------- Label reader without internet (all 7 languages on the phone) ----------
  const OCR_MB = { eng: 2.0, deu: 0.9, bul: 0.8, hun: 2.4, ces: 1.7, slk: 1.9, slv: 1.2 };
  const hasSimd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };
  const PADDLE_FILES = ['paddle-worker-14.js', 'ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'det.onnx', 'rec-latin.onnx', 'rec-eslav-5.onnx', 'dict-latin.txt', 'dict-eslav-5.txt'].map(f => 'ocr-paddle/' + f);
  const PADDLE_MB = { 'ort-wasm-simd-threaded.wasm': 11.2, 'det.onnx': 2.4, 'rec-latin.onnx': 7.9, 'rec-eslav-5.onnx': 8.1, 'ort.wasm.min.js': 0.05 };
  const ocrCore = () => { const c = hasSimd() ? 'tesseract-core-simd-lstm' : 'tesseract-core-lstm'; return ['ocr/ocr-worker-2.js', 'ocr/' + c + '.js', 'ocr/' + c + '.wasm']; };
  async function offlineMissing() {
    if (!('caches' in window)) return null;
    const files = ocrCore().concat(OCR_ALL.map(l => 'ocr/lang/' + l + '.traineddata.gz'), PADDLE_FILES), missing = [];
    for (const f of files) if (!(await caches.match(f))) missing.push(f);
    return missing;
  }
  let offBusy = false;
  async function renderOffline() {
    if (offBusy) return;
    let missing = null;
    try { missing = await offlineMissing(); } catch (e) { /* caches blocked */ }
    const st = $('offState'), btn = $('offGet');
    if (!missing) { st.textContent = t('off.noCache'); btn.hidden = true; return; }
    const have = OCR_ALL.filter(l => !missing.includes('ocr/lang/' + l + '.traineddata.gz'));
    st.textContent = (have.length === OCR_ALL.length && !missing.length ? '✓ ' : '') + t('ls.langs', { n: have.length, of: OCR_ALL.length });
    const mb = missing.reduce((s, f) => s + (PADDLE_MB[f.split('/').pop()] || OCR_MB[(f.match(/lang\/(\w+)\./) || [])[1]] || (f.endsWith('.wasm') ? 2.9 : 0.1)), 0);
    btn.hidden = missing.length === 0;
    btn.disabled = false;
    btn.textContent = t('ls.get', { mb: Math.max(1, Math.round(mb)) });
  }
  async function getOfflineReaders() {
    const missing = await offlineMissing();
    if (!missing || !missing.length) { renderOffline(); return; }
    offBusy = true;
    const btn = $('offGet');
    btn.disabled = true;
    try {
      for (let i = 0; i < missing.length; i++) {
        btn.textContent = t('off.busy', { i: i + 1, n: missing.length });
        const r = await fetch(missing[i]);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        await r.arrayBuffer();          // the service worker keeps the file on the phone
      }
    } catch (e) { toast(t('off.fail')); }
    offBusy = false;
    await renderOffline();
    const left = await offlineMissing();
    if (left && !left.length) toast(t('off.done'));
    else if (left && left.length && !navigator.serviceWorker?.controller) toast(t('off.fail'));
  }

  // Long-press menu of the app icon (?go=…) and photos shared to the app (?shared=1).
  function openFromUrl() {
    const q = new URLSearchParams(location.search);
    const goTo = q.get('go'), shared = q.get('shared');
    // v3.15 (user 9 Dec, scan flow "camera start on"): the app opens in the barcode camera unless you switched it off
    // (on the very first start after the setup screen: closeSetup)
    if (!goTo && !shared) { if (store.get('camStart', true) && !needsSetup()) openScan(); return; }   // v2.37: setting "Open on the barcode camera"
    try { history.replaceState({ tab: 'scan' }, '', location.pathname); } catch (e) { /* ignore */ }
    if (shared && 'caches' in window) {
      caches.open('lc-share').then(async c => {
        const res = await c.match('shared-photo');
        await caches.delete('lc-share');
        if (!res) return;
        const blob = await res.blob();
        openLabel(null);
        loadPhoto(new File([blob], 'shared.' + ((blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')), { type: blob.type || 'image/jpeg' }));
      }).catch(() => {});
    } else if (goTo === 'label') openLabel(null);
    else if (goTo === 'search') openSearch();
    else if (goTo === 'scan') openScan();
  }

  // Small test hook (used only by automated checks). v2.56 (review): only when a test robot runs the page
  // (navigator.webdriver), so other pages on this website cannot use it on a real phone.
  if (navigator.webdriver) window.LC = { nameGuesses: (s, ro) => nameGuesses(s, ro), fxiRowsOf: (p, items) => fxiRowsOf(p, items), fxiChipsOf: (p, it, k) => fxiChipsOf(p, it, k), fxiState: () => ({ done: fxiDone ? fxiDone.rows.map(r => ({ how: r.how, from: r.from, to: r.to })) : [], cache: fxiCache.size }), roList: p => roList(p), readItems: (p, a) => readItems(p, a), doubtOf: (p, it) => doubtOf(p, it), unkState: it => unkState(it), fxiTimes: () => fxiTimes.slice(), listOnly: l => listOnly(l), listFrom: (ps, i) => listFrom(ps, i), headBox: l => headBox(l), listFromPieces: ps => listFromPieces(ps), taughtText: (x, tg) => taughtText(x, tg), foodKey: x => foodKey(x), behind: () => behind, againStop: () => againStop(), listKnown: r => listKnown(r), ocrImageOf: async (f, c) => { ocrFile = f; Object.assign(crop, c || { x: 0, y: 0, w: 1, h: 1 }); return ocrImage(); }, cleanCopy: b => cleanCopy(b), nearNames: (x, k) => nearNames(x, k), openSaved: c => openSaved(c), quickCapture: p => quickCapture(p), capOn: () => capMode, offLine: p => offLine(p), getPhotoRec: c => getPhotoRec(c), savePhotos: (c, f, b, e) => savePhotos(c, f, b, e), stripGrab: () => stripGrab($('camVideo'), $('camView'), camStream), lineRender: () => lineRender(), lineOf: () => { const b = $('camLine'), s = ghostSrc(), l = line, q = l && l.last, bd = $('lineBand').getBoundingClientRect(), v = $('camView').getBoundingClientRect(), d = $('camDone'); return { on: !b.hidden, i: s && s.i, z: s && s.e.z, found: b.classList.contains('found'), lost: b.classList.contains('lost'), green: b.classList.contains('in'), edge: l ? l.edge : null, dy: l ? l.dy : null, band: b.hidden || !b.classList.contains('found') ? 0 : Math.round(bd.width), bandLeft: Math.round(bd.left - v.left), bandH: Math.round(bd.height), tag: $('lineTag').textContent, far: !!(l && l.far), back: $('camBack').hidden ? '' : $('camBack').textContent, doneShown: !d.hidden, doneText: $('camDoneT').textContent, bandDone: b.classList.contains('done'), last: q ? { edge: q.edge, dy: q.dy, sc1: q.sc1, fine: q.fine, gap: q.gap, fr: q.fr, ok: q.ok, green: q.green } : null, ms: l ? l.ms : null, avg: l ? l.avg : null, done: !!(l && l.done), aria: b.getAttribute('aria-label'), lite: $('photoCam').classList.contains('lite'), view: Math.round(v.width), modes: !$('camModes').hidden, joined: partsList.map(x => !!x.joined), wk: !!lineWk, wms: l ? l.wms : null }; }, lineTest: async (e, src, vw) => { const im = new Image(); im.src = e.url; await im.decode(); const K = LINE_W / src.width, Hg = Math.max(16, Math.round(src.height * K)), t0 = performance.now(), r = lineFind(lineTpl(im, e, vw, K, Hg), linePrep(lineGrey(src, 0, 0, src.width, src.height, LINE_W, Hg), LINE_W, Hg)); return Object.assign(r, { ms: performance.now() - t0 }); }, stripOf: c => stripBy.get(c) || null, matchName, boxWords, partsInfo: () => Promise.all(partsList.map(async x => { const a = await createImageBitmap(x.file), r = x.read ? await createImageBitmap(x.read) : null; return [a.width, a.height, r ? r.width : 0, r ? r.height : 0, !!x.box]; })), camStartZoom, camState, camStatus: () => camMeter && camMeter.st, productBy: c => productBy(c), markOf: (r, g) => markOf(r, g), oneListLang: r => oneListLang(r), findTwin: p => findTwin(p), showTwin: p => showTwin(p), isOwn: q => isOwn(q), saveProduct: p => saveProduct(p), packInfo: f => packInfo(f), renderPack: () => renderPack(), packAuto: () => packAuto(), ghMaybe: () => ghMaybe(), ghBackup: (f, l) => ghBackup(f, l), frontOf: c => frontOf(c), packFind: c => packFind(c), analyze, termRe, matchAvoid, niceName, parseClaudeAnswer, state, lookup, showProduct, dbReady, t, setLanguage, openSearch,
    alignMerge, photoMark: (p, it) => photoMark(p, it), buildReport, tsvPieces, listPieces, nameFromPieces, nameFromFront, fixHeads, chipOf, withBrand, getRep: () => rep, repairNames, fixMixed, fixMisreads, misreadsLoad, fixCases, smartFixes, busyUi, fitStart, tableZip, capJoin, capsFix, newScans: () => newScans(), sentScans: () => sentScans(), storeCode, importAnswer: (raw, auto) => importAnswer(raw, auto), claudeWatch: p => claudeWatch(p), ghAnswers: f => ghAnswers(f), changedLists: () => changedLists(), listKey, toCheck: () => toCheck(), leftOut, garbledName, turnWanted, isSupplementText, cleanOcr, joinParts, gluedNames, garbledRead, ocrFlat, listBlocks, crossCheck, crossKey, crossIds, linksLoad, dedupeNames, consensusNames, nameKnown, nameIdent, bigramDice, lastRead: () => lastRead, readBusy: () => ocrBusy || partsBusy, countryBlock, joinCut, headingLang, guessKind, sideFeats, wrongSide, sideOf, lastFind: () => lastFind, nameHint: () => nameHint, detergentTerm, setName, renderStart, shareResult, listFromPieces, autoPicks, autoPickOff: () => { autoPickOn = false; }, scanLog: () => scanLog(), scanStart, rdState: () => ({ phase: rdPhase, mine: rdMine, pct: readPct, crop: Object.assign({}, crop) }), scanLogExport: () => scanLogExport(), renderScanLog: () => renderScanLog(),
    edgeCuts, edgeCut, askOf, readEdge: () => lastRead && lastRead.edge, findBox: () => findBox, autoState: () => (autoCam ? { st: autoCam.st, done: autoCam.done, hold: !!autoCam.hold, age: Date.now() - autoCam.t0 } : null) };   // v3.31

  init();
})();
