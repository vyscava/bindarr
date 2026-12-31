// What a scan catalog of another language is built from (cardSets.fetchTcgdexSet): a card
// TCGdex has no picture of in the language is cached with the one that is shown for it.
//
// Offline: TCGdex is stubbed at axios, the TCGCSV cache is filled by hand.
// No framework — plain node + assert. Run: `node test/borrowedpictures.test.js`
const assert = require('assert');
const os = require('os');
const path = require('path');

process.env.DB_PATH = path.join(os.tmpdir(), `bindarr-borrowedpictures-${process.pid}.db`);
process.env.BINDARR_DISABLE_TCGCSV_SYNC = '1';

const SETS = {
  '/pt/sets/swsh4.5sv': { id: 'swsh4.5sv', name: 'Destinos Brilhantes', cards: [{ id: 'swsh4.5sv-SV077', localId: 'SV077', name: 'Weezing de Galar' }] },
  '/zh-tw/sets/SV2a': { id: 'SV2a', name: '寶可夢卡牌151', cards: [
    { id: 'SV2a-001', localId: '001', name: '妙蛙種子' },
    { id: 'SV2a-007', localId: '007', name: '傑尼龜', image: 'https://assets.tcgdex.net/zh-tw/SV/SV2a/007' },
    { id: 'SV2a-165', localId: '165', name: '夢幻' },
  ] },
  '/ja/sets/SV2a': { id: 'SV2a', name: '151', cards: [{ id: 'SV2a-001', localId: '001', name: 'フシギダネ' }] },
};
// Before anything makes its client: each takes this over from axios.
require('axios').defaults.adapter = async (config) => {
  const data = SETS[config.url.replace('https://api.tcgdex.net/v2', '')];
  assert.ok(data, `unexpected request: ${config.url}`);
  return { status: 200, statusText: 'OK', headers: {}, config, data };
};


const db = require('../src/db');
const cardSets = require('../src/cardSets');
const { cacheNormalizedCards } = require('../src/utils/cardCache');

async function main() {
  await db.initDb();

  // --- what the catalog is built from: Portuguese from the English card's picture
  await cacheNormalizedCards([{ id: 'tcgdex-en-swsh4.5sv-SV077', game: 'pokemon', set_id: 'swsh4.5sv', set_name: 'Shiny Vault', number: 'SV077', name: 'Galarian Weezing', language: 'English', image_url: 'https://pictures/weezing.jpg' }], 'pokemon');
  const kept = async (id) => (await db.get('SELECT name, language, image_url FROM card_cache WHERE id = ?', [id])) || null;
  assert.deepStrictEqual((await cardSets.cacheSetCards('pokemon', 'swsh4.5sv', 'Portuguese')).map(c => c.img), ['https://pictures/weezing.jpg']);
  assert.deepStrictEqual(await kept('tcgdex-pt-swsh4.5sv-SV077'), { name: 'Weezing de Galar', language: 'Portuguese', image_url: 'https://pictures/weezing.jpg' });

  // --- Traditional Chinese from the Japanese card's; one with neither is left out
  const rows = {
    '/tcgplayer/3/groups': [], '/tcgplayer/85/groups': [{ groupId: 1, name: 'SV2a: Pokemon Card 151', abbreviation: 'SV2a' }],
    '/tcgplayer/85/1/products': [{ productId: 11, name: 'Bulbasaur', number: '001/165' }],
  };
  for (const [name, data] of Object.entries(rows)) await db.run('INSERT INTO tcgcsv_cache (path, data_version, results_json) VALUES (?, ?, ?)', [name, 'v1', JSON.stringify(data)]);
  await db.run(`UPDATE app_settings SET tcgcsv_data_version = 'v1' WHERE id = 1`);
  const got = await cardSets.cacheSetCards('pokemon', 'SV2a', 'Chinese (Traditional)');
  assert.deepStrictEqual(got.map(c => c.number), ['001', '007']);
  assert.match((await kept('tcgdex-zh-tw-SV2a-001')).image_url, /product\/11_/);
  assert.match((await kept('tcgdex-zh-tw-SV2a-007')).image_url, /assets\.tcgdex\.net\/zh-tw/, 'its own picture comes first');
  assert.strictEqual(await kept('tcgdex-zh-tw-SV2a-165'), null);

  // --- a card that was here without a picture gets one, and its own one once there is one
  await db.run(`UPDATE card_cache SET image_url = '' WHERE id = 'tcgdex-pt-swsh4.5sv-SV077'`);
  await cardSets.cacheSetCards('pokemon', 'swsh4.5sv', 'Portuguese');
  assert.strictEqual((await kept('tcgdex-pt-swsh4.5sv-SV077')).image_url, 'https://pictures/weezing.jpg');
  SETS['/pt/sets/swsh4.5sv'].cards[0].image = 'https://assets.tcgdex.net/pt/swsh/swsh4.5sv/SV077';
  await cardSets.cacheSetCards('pokemon', 'swsh4.5sv', 'Portuguese');
  assert.match((await kept('tcgdex-pt-swsh4.5sv-SV077')).image_url, /assets\.tcgdex\.net\/pt/);

  // --- a set with no picture anywhere is still said to have none
  await assert.rejects(cardSets.cacheSetCards('pokemon', 'SV2a', 'Japanese'), /no pictures/);
}

main().then(() => { console.log('borrowedpictures: ok'); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
