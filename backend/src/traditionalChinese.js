// What TCGdex lacks of the Traditional Chinese Pokémon cards, from the Japanese ones.
//
// Taiwan and Hong Kong get Japan's sets, under the same codes and with the same
// numbers: in 24 sets compared on 2026-12-28, all 2,227 numbers that both sources have
// are the same Pokémon. TCGdex had 7,436 of those cards then: 5,290 without a picture,
// few above a set's printed total, and none since SV10 but SV9a. So, with TCGplayer's
// Japanese catalogue (tcgcsvApi's cache, no request):
//
//   · a card with no picture shows the Japanese one (the app says so);
//   · a numbered set or card TCGdex lacks is written as `ptcgcht-<productId>`, in the
//     set it belongs to, until TCGdex has it.
//
// Only sets with a plain code (S12a, SV8a, M2a), from S4 on: before it the region had
// sets of its own (SC1a, SC2b). Starter decks and promos are numbered apart in each.
'use strict';
const db = require('./db');
const languages = require('./utils/languages');
const tcgcsv = require('./tcgcsvApi');
const { cacheNormalizedCards } = require('./utils/cardCache');
const { referencingTables, deleteUnreferenced } = require('./utils/cardReferences');
const { productAtNumber, normId, sharesNumbers } = require('./utils/setCatalogueMatch');
const { productImageUrl } = require('./utils/tcgcsvSlim');
const { start } = require('./utils/backgroundWork');

const CODE = 'zh-tw';
const LANGUAGE = languages.toName(CODE);
const PREFIX = 'ptcgcht-';
const RECHECK_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

const groupsNow = async () => {
  try { return await tcgcsv.getGroups(tcgcsv.CATEGORY.japanese); } catch (e) {
    if (tcgcsv.isCacheMissError(e)) return []; // no TCGplayer data on this install yet
    throw e;
  }
};

// The numbered cards of a Japanese set, by number.
async function productsOf(group) {
  let products = [];
  try { products = await tcgcsv.getProducts(tcgcsv.CATEGORY.japanese, group.groupId); } catch (e) { if (!tcgcsv.isCacheMissError(e)) throw e; }
  const byNumber = new Map();
  for (const p of products || []) {
    const key = p.number && tcgcsv.normNumber(p.number);
    if (key) byNumber.set(key, [...(byNumber.get(key) || []), p]);
  }
  return byNumber;
}
const byCode = (groups) => new Map(groups.filter(g => sharesNumbers(g.abbreviation)).map(g => [normId(g.abbreviation), g]));

// The plain printing at a number, whose picture stands for the card. Its name is in
// another language, so it cannot help to choose between two.
const plainAt = (hits) => productAtNumber({ name: '' }, hits || []) || null;
// TCGplayer puts the number behind some names: "Vulpix - 010/063".
const bareName = (name) => String(name || '').replace(/\s-\s[a-z]*\d+(\/[a-z]*\d+)?$/i, '');
const pictureOf = (p) => (!p || p.imageUrl === null ? '' : p.imageUrl || productImageUrl(p.productId));

// Give those of `cards` ({ set_id, number, image_url }) that have no picture the Japanese
// one, in place. Returns the ones that got it.
async function lendPictures(cards) {
  const bare = cards.filter(c => !c.image_url && sharesNumbers(c.set_id));
  if (!bare.length) return [];
  const groups = byCode(await groupsNow());
  const products = new Map();
  for (const card of bare) {
    const code = normId(card.set_id);
    if (!groups.has(code)) continue;
    if (!products.has(code)) products.set(code, await productsOf(groups.get(code)));
    card.image_url = pictureOf(plainAt(products.get(code).get(tcgcsv.normNumber(card.number)))) || card.image_url;
  }
  return bare.filter(c => c.image_url);
}

// The same for the cards already kept here: all of them, or one that was just added.
async function fillPictures(cardId = null) {
  const bare = await db.all(
    `SELECT id, set_id, number, '' AS image_url FROM card_cache
      WHERE id LIKE 'tcgdex-${CODE}-%' AND COALESCE(image_url, '') = ''${cardId ? ' AND id = ?' : ''}`, cardId ? [cardId] : []
  );
  const lent = await lendPictures(bare);
  if (!lent.length) return 0;
  await db.withTransaction(async () => {
    for (const c of lent) await db.run(`UPDATE card_cache SET image_url = ? WHERE id = ? AND COALESCE(image_url, '') = ''`, [c.image_url, c.id]);
  });
  return lent.length;
}

// Write the cards TCGdex lacks and take out those it has by now. `listed` is its whole
// list for the language, [{ set_id, number }], and `names` what it calls its sets, by id.
async function materialize(listed, names = new Map()) {
  const { getCardDisplayName } = require('./utils/langHelper');
  const { normalizeProduct } = require('./tcgcsvGameApi');
  const { kindOf } = require('./pokemonTcgplayer');
  const groups = byCode(await groupsNow());
  if (!groups.size || !listed.length) return { skipped: true };
  const sets = new Map(); // code -> { id, numbers } as TCGdex has the set
  for (const c of listed) {
    const code = normId(c.set_id);
    if (!sets.has(code)) sets.set(code, { id: c.set_id, numbers: new Set() });
    sets.get(code).numbers.add(tcgcsv.normNumber(c.number));
  }
  const rows = [];
  for (const [code, group] of groups) {
    const have = sets.get(code);
    // As it is printed: TCGplayer writes M1L as m1L.
    const setId = have?.id || String(group.abbreviation).trim().replace(/^[a-z]+/, x => x.toUpperCase());
    const title = String(group.name || '').replace(/^[^:]*:\s*/, '');
    for (const [number, products] of await productsOf(group)) {
      if (have?.numbers.has(number)) continue;
      for (const p of products) {
        const card = normalizeProduct('pokemon', { ...p, name: bareName(p.name) }, setId, names.get(setId) || `${setId}: ${title}`, { idFor: id => `${PREFIX}${id}`, language: LANGUAGE });
        const local = getCardDisplayName(card.name, LANGUAGE, null, 'pokemon');
        rows.push({
          ...card, ...kindOf(p), printed_name: local !== card.name ? local : null,
          number: card.number.replace(/^\d+$/, n => n.padStart(3, '0')), // as TCGdex and the card have it
          image_url: card.image_url || pictureOf(plainAt(products)), // a foil pattern's is the plain card's
          // The Japanese product's, which is not this card. Its price comes with the
          // sweep's label for that (tcgcsvApi.priceSet).
          tcgplayer_product_id: null, tcgplayer_url: null, price_source: null,
        });
      }
    }
  }
  const shown = ['name', 'printed_name', 'set_id', 'set_name', 'number', 'image_url'];
  const known = new Map((await db.all(`SELECT id, ${shown.join(', ')} FROM card_cache WHERE id LIKE '${PREFIX}%'`)).map(r => [r.id, r]));
  // Only what is new or reads otherwise by now. The price is the sweep's.
  const fresh = rows.filter(r => shown.some(k => (known.get(r.id)?.[k] ?? undefined) !== (r[k] ?? undefined)));
  for (let i = 0; i < fresh.length; i += 2000) await db.withTransaction(() => cacheNormalizedCards(fresh.slice(i, i + 2000), 'pokemon', { keepPrices: true }));
  // One that TCGplayer's data lacks today stays: that says nothing about the card.
  const gone = [...known.values()].filter(r => sets.get(normId(r.set_id))?.numbers.has(tcgcsv.normNumber(r.number))).map(r => r.id);
  if (gone.length) {
    const tables = await referencingTables();
    await db.withTransaction(() => deleteUnreferenced(gone, tables));
  }
  if (fresh.length || gone.length) {
    await db.run(`DELETE FROM set_listings WHERE game = 'pokemon' AND language = ?`, [CODE]);
    require('./finder/library').forget('pokemon');
    console.log(`Pokémon (${LANGUAGE}): ${fresh.length} cards TCGdex lacks written, ${gone.length} it has now taken out.`);
  }
  return { cards: fresh.length, gone: gone.length };
}

let readyAt = 0;
let triedAt = 0;
let running = null;

// Bring all of it up to date, in the background of a search or a list of sets.
function ensure() {
  if (running) return running;
  const now = Date.now();
  if (now - readyAt < RECHECK_MS || now - triedAt < RETRY_MS) return Promise.resolve(null);
  triedAt = now;
  running = start('Traditional Chinese cards', async () => {
    if (!(await tcgcsv.currentVersion())) return null;
    const tcgdexApi = require('./tcgdexApi');
    const { data } = await tcgdexApi.client.get(`/${CODE}/cards`, { timeout: 60000 });
    const names = new Map((await tcgdexApi.listSets(CODE)).map(s => [s.id, s.name]));
    const listed = (Array.isArray(data) ? data : []).filter(b => b && b.id && b.localId != null)
      .map(b => ({ set_id: String(b.id).slice(0, -String(b.localId).length - 1), number: String(b.localId) }));
    const result = await materialize(listed, names);
    const pictures = await fillPictures();
    readyAt = Date.now();
    return { ...result, pictures };
  }).catch((e) => {
    console.warn(`Pokémon (${LANGUAGE}): could not bring the cards up to date: ${e.message}`);
    return null;
  }).finally(() => { running = null; });
  return running;
}

// The sets TCGdex lacks altogether, as rows of the list of sets.
async function extraSets(known) {
  const have = new Set(known.map(s => normId(s.id)));
  const rows = await db.all(
    `SELECT set_id, MAX(set_name) AS name, COUNT(DISTINCT number) AS n FROM card_cache WHERE id LIKE '${PREFIX}%' GROUP BY set_id`);
  return rows.filter(r => !have.has(normId(r.set_id)))
    .map(r => ({ id: r.set_id, name: r.name, series: '', total: r.n, printed_total: r.n, release_date: '', ptcgo_code: '', symbol_url: '', logo_url: '', game: 'pokemon' }));
}

// The cards of one set that TCGdex lacks, in order.
const extraCards = (setId) => db.all(
  `SELECT id, name, number FROM card_cache WHERE id LIKE '${PREFIX}%' AND LOWER(set_id) = LOWER(?) ORDER BY CAST(number AS INTEGER), number, id`, [String(setId)]
);

async function getCardById(id) {
  const row = await db.get(`SELECT * FROM card_cache WHERE id = ?`, [id]);
  return row ? require('./utils/priceHelpers').parseCardRow(row) : null;
}

// For tests: as after a restart.
const reset = () => { readyAt = 0; triedAt = 0; };

module.exports = { CODE, LANGUAGE, PREFIX, lendPictures, fillPictures, materialize, ensure, extraSets, extraCards, getCardById, reset };
