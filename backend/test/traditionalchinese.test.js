// What TCGdex lacks of the Traditional Chinese cards, taken from TCGplayer's Japanese ones
// (traditionalChinese.js): pictures, cards, sets and prices, and that a card goes once
// TCGdex has it. Also the picture a set is shown by (routes/sets.js). Offline: the TCGCSV
// cache is filled by hand, and TCGdex is stubbed on the module the code reads it through.
//
// No framework — plain node + assert. Run: `node test/traditionalchinese.test.js`
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDb = path.join(os.tmpdir(), `bindarr-traditional-${process.pid}.db`);
process.env.DB_PATH = tmpDb;
process.env.BINDARR_DISABLE_TCGCSV_SYNC = '1';

const db = require('../src/db');
const tcgcsv = require('../src/tcgcsvApi');
const tcgdexApi = require('../src/tcgdexApi');
const { cacheNormalizedCards } = require('../src/utils/cardCache');
const { translatePokemonName } = require('../src/utils/pokemonHelper');

const GROUPS = [
  { groupId: 1, name: 'SV2a: Pokemon Card 151', abbreviation: 'SV2a' },
  { groupId: 2, name: 'M1L: Mega Brave', abbreviation: 'm1L' },
  { groupId: 3, name: 'S1a: VMAX Rising', abbreviation: 'S1a' },
  { groupId: 4, name: 'SV-P Promotional Cards', abbreviation: 'SV-P' },
];
const PRODUCTS = {
  1: [
    { productId: 11, name: 'Bulbasaur', number: '001/165' },
    { productId: 12, name: 'Bulbasaur (Poke Ball Pattern)', number: '001/165' },
    { productId: 13, name: 'Charizard ex - 006/165', number: '006/165' },
    { productId: 14, name: 'Booster Box', number: null },
  ],
  2: [
    { productId: 21, name: 'Mega Lucario ex - 029/063', number: '029/063', rarity: 'Double Rare' },
    { productId: 22, name: 'Riolu', number: '028/063' },
    { productId: 23, name: 'Riolu (Energy Symbol Pattern)', number: '028/063', imageUrl: null },
  ],
  3: [{ productId: 31, name: 'Pikachu', number: '001/070' }],
  4: [{ productId: 41, name: 'Pikachu', number: '001/SV-P' }],
};
const PRICES = { 2: [{ productId: 21, subTypeName: 'Holofoil', marketPrice: 12.5, midPrice: 13 }] };
const ENGLISH = [{ groupId: 9, name: '151', abbreviation: 'MEW' }];
async function fillTcgcsv() {
  const rows = { '/tcgplayer/3/groups': ENGLISH, '/tcgplayer/85/groups': GROUPS };
  for (const { groupId } of GROUPS) {
    rows[`/tcgplayer/85/${groupId}/products`] = PRODUCTS[groupId];
    rows[`/tcgplayer/85/${groupId}/prices`] = PRICES[groupId] || [];
  }
  for (const [name, data] of Object.entries(rows)) await db.run('INSERT INTO tcgcsv_cache (path, data_version, results_json) VALUES (?, ?, ?)', [name, 'v1', JSON.stringify(data)]);
  await db.run(`UPDATE app_settings SET tcgcsv_data_version = 'v1' WHERE id = 1`);
}

const brief = (id, localId, name, image) => ({ id, localId, name, ...(image && { image }) });
let listed = [brief('SV2a-001', '001', '妙蛙種子'), brief('SV2a-007', '007', '傑尼龜', 'https://assets.tcgdex.net/zh-tw/SV/SV2a/007'), brief('SV-P-001', '001', '皮卡丘')];
const SETS = [{ id: 'SV2a', name: '寶可夢卡牌151', total: 165, symbol_url: '', logo_url: '' }];
tcgdexApi.client.get = async (url) => {
  assert.strictEqual(url, '/zh-tw/cards');
  return { data: listed };
};
tcgdexApi.listSets = async () => SETS;

const traditional = require('../src/traditionalChinese');
const picture = (id) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`;
const ours = () => db.all(`SELECT id, set_id, set_name, number, name, printed_name, language, image_url FROM card_cache WHERE id LIKE 'ptcgcht-%' ORDER BY id`);

(async () => {
  await db.initDb();
  await db.run(`INSERT INTO users (id, username, password_hash, share_token) VALUES (1, 'ash', 'x', 'x')`);
  await fillTcgcsv();

  assert.deepStrictEqual(['Mega Lucario ex', 'Alolan Vulpix V', 'Bulbasaur'].map(n => [translatePokemonName(n, 'zh-tw'), translatePokemonName(n, 'zh-cn')]),
    [['超級路卡利歐ex', '超级路卡利欧ex'], ['阿羅拉 六尾V', '阿罗拉 六尾V'], ['妙蛙種子', '妙蛙种子']], 'names by script, cards by region');

  // Pictures: of the plain card, never over one it has, never of a promo.
  const cards = [{ set_id: 'SV2a', number: '001', image_url: '' }, { set_id: 'SV2a', number: '007', image_url: 'own' }, { set_id: 'SV-P', number: '001', image_url: '' }, { set_id: 'S1a', number: '1', image_url: '' }];
  await traditional.lendPictures(cards);
  assert.deepStrictEqual(cards.map(c => c.image_url), [picture(11), 'own', '', '']);

  await cacheNormalizedCards([{ id: 'tcgdex-zh-tw-SV2a-001', name: '妙蛙種子', printed_name: '妙蛙種子', set_id: 'SV2a', set_name: '寶可夢卡牌151', number: '001', image_url: '', language: 'Chinese (Traditional)' }], 'pokemon');
  await traditional.ensure();
  assert.strictEqual((await db.get(`SELECT image_url FROM card_cache WHERE id = 'tcgdex-zh-tw-SV2a-001'`)).image_url, picture(11));

  // Cards: only numbers TCGdex lacks, in the set as it names it.
  const written = await ours();
  assert.deepStrictEqual(written.map(c => [c.id, c.set_id, c.set_name, c.number, c.name, c.printed_name]), [
    ['ptcgcht-13', 'SV2a', '寶可夢卡牌151', '006', 'Charizard ex', '噴火龍ex'],
    ['ptcgcht-21', 'M1L', 'M1L: Mega Brave', '029', 'Mega Lucario ex', '超級路卡利歐ex'],
    ['ptcgcht-22', 'M1L', 'M1L: Mega Brave', '028', 'Riolu', '利歐路'],
    ['ptcgcht-23', 'M1L', 'M1L: Mega Brave', '028', 'Riolu (Energy Symbol Pattern)', null],
  ]);
  assert.strictEqual(written[3].image_url, picture(22), 'a pattern without a picture has the plain card\'s');
  assert.ok(written.every(c => c.language === 'Chinese (Traditional)'));

  // Priced from the Japanese product, and labelled as that.
  assert.deepStrictEqual((await traditional.extraCards('m1l')).map(c => c.id), ['ptcgcht-22', 'ptcgcht-23', 'ptcgcht-21']);
  const match = tcgcsv.buildGroupMatcher({ 3: ENGLISH, 85: GROUPS });
  assert.strictEqual(match('SV2a', '寶可夢卡牌151', 'Chinese (Traditional)').group.groupId, 1, 'the Japanese 151, not the English one');
  for (const id of ['SV-P', 'S1a', 'SVHM', 'MEW']) assert.strictEqual(match(id, id, 'Chinese (Traditional)'), null, `${id} is numbered apart`);
  assert.strictEqual(match('MEW', '151', 'Chinese (Simplified)'), null, "mainland China's sets are nobody else's");
  await tcgcsv.priceSet({ set_id: 'M1L', set_name: 'M1L: Mega Brave', language: 'Chinese (Traditional)' }, match);
  const priced = await db.get(`SELECT price_trend, price_source FROM card_cache WHERE id = 'ptcgcht-21'`);
  assert.deepStrictEqual([priced.price_trend, priced.price_source], [12.5, 'tcgcsv-ja']);

  // The list of sets: the one TCGdex lacks, and a card to show for each.
  const app = express();
  app.use('/api/sets', require('../src/routes/sets'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const sets = await (await fetch(`http://127.0.0.1:${server.address().port}/api/sets?game=pokemon&lang=zh-tw`)).json();
  server.close();
  assert.deepStrictEqual(sets.map(s => [s.id, s.total, s.card_url]), [['SV2a', 165, picture(11)], ['M1L', 2, picture(21)]], JSON.stringify(sets));

  // Rewriting keeps the price; what TCGdex has by now goes, unless somebody has it.
  await db.run(`INSERT INTO collection (user_id, card_id, quantity) VALUES (1, 'ptcgcht-22', 1)`);
  listed = [...listed, brief('SV2a-006', '006', '噴火龍ex'), brief('M1L-028', '028', '利歐路')];
  traditional.reset();
  await traditional.ensure();
  assert.deepStrictEqual((await ours()).map(c => c.id), ['ptcgcht-21', 'ptcgcht-22']);
  assert.strictEqual((await db.get(`SELECT price_trend FROM card_cache WHERE id = 'ptcgcht-21'`)).price_trend, 12.5);

  // That copy stands in for TCGdex's card on the page of its set.
  tcgdexApi.client.get = async (url) => {
    if (url === '/zh-tw/sets/M1L') return { data: { id: 'M1L', name: '超級勇氣', cards: [brief('M1L-028', '028', '利歐路'), brief('M1L-030', '030', '皮卡丘')] } };
    if (url.startsWith('/zh-tw/cards?') || url === '/zh-tw/cards') return { data: listed };
    throw Object.assign(new Error('none'), { response: { status: 404 } });
  };
  const listing = await require('../src/setListing').getListing('pokemon', 'M1L', 'zh-tw');
  assert.deepStrictEqual([...listing.ids].sort(), ['ptcgcht-21', 'ptcgcht-22', 'tcgdex-zh-tw-M1L-030']);

  // A card written here does not settle a search: TCGdex is still asked.
  let asked = 0;
  tcgdexApi.client.get = async (url) => { if (url.startsWith('/zh-tw/')) asked++; return { data: [] }; };
  const found = await tcgdexApi.searchCards({ name: '超級路卡利歐', lang: 'zh-tw' });
  assert.ok(asked > 0, 'TCGdex was asked');
  assert.deepStrictEqual(found.cards.map(c => c.id), ['ptcgcht-21']);

  // Prices from before, of an English card: let go, with the alert's memory of them.
  await db.run(`UPDATE card_cache SET price_trend = 77, price_source = 'tcgcsv-en' WHERE id = 'tcgdex-zh-tw-SV2a-001'`);
  await db.run(`INSERT INTO notification_price_state (user_id, card_id, price, currency) VALUES (1, 'tcgdex-zh-tw-SV2a-001', 77, 'USD')`);
  await db.run(`UPDATE app_settings SET tcgcsv_prices_swept_at = CURRENT_TIMESTAMP, tcgdex_prices_swept_at = CURRENT_TIMESTAMP`);
  await db.initDb();
  assert.deepStrictEqual(await db.get(`SELECT tcgcsv_prices_swept_at AS a, tcgdex_prices_swept_at AS b FROM app_settings`), { a: null, b: null }, 'priced again at once');
  assert.deepStrictEqual(await db.get(`SELECT price_trend, price_source, (SELECT COUNT(*) FROM notification_price_state) AS told FROM card_cache WHERE id = 'tcgdex-zh-tw-SV2a-001'`), { price_trend: 0, price_source: null, told: 0 });
  assert.strictEqual((await db.get(`SELECT price_trend FROM card_cache WHERE id = 'ptcgcht-21'`)).price_trend, 12.5, 'a Japanese one stays');

  assert.deepStrictEqual(["Team Rocket's Mewtwo ex", "Misty's Psyduck"].map(n => translatePokemonName(n, 'zh-tw')), ['火箭隊的超夢ex', "Misty's Psyduck"], 'whole or not at all');
  console.log('traditionalchinese tests passed');
})().then(() => 0, (e) => { console.error(e); return 1; }).then((code) => {
  for (const end of ['', '-wal', '-shm']) fs.rmSync(tmpDb + end, { force: true });
  process.exit(code);
});
