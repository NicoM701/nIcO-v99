import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crafts } from '../js/crafts.js';
import { fetchSteam, matchCrafts, matchShowcase, readHours } from '../api/steam.js';

const game = (id, hours) => `<mostPlayedGame>
  <gameLink><![CDATA[https://steamcommunity.com/app/${id}]]></gameLink>
  <hoursPlayed>3</hoursPlayed><hoursOnRecord>${hours}</hoursOnRecord>
</mostPlayedGame>`;

test('only returns recorded CS hours on this account', () => {
  assert.equal(readHours(game(7300, '6,123') + game(730, '3,682')), 3682);
  assert.equal(readHours(game(730, '23.8')), 23);
  assert.equal(readHours(game(730, '0')), 0);
  assert.equal(readHours(game(745, '22')), null);
  assert.equal(readHours(game(730, 'private')), null);
  assert.equal(readHours('<html>Too many requests</html>'), null);
});

function item(assetid, certificate) {
  return { assetid, asset_properties: [{ propertyid: 6, string_value: certificate }] };
}

test('sync exposes only the state of curated crafts, even on partial pages', () => {
  const [a, b] = crafts;
  const inventory = { success: 1, more_items: true, asset_properties: [
    item(a.id, a.certificate), item(b.id, 'other'), item('unlisted', 'ignored')
  ] };
  assert.deepEqual(matchCrafts(inventory), { [a.slug]: 'matched', [b.slug]: 'changed' });
  assert.equal(matchCrafts({ success: 0 }), null);
  assert.equal(matchCrafts(null), null);
});

test('one upstream failure does not hide the other Steam result', async () => {
  const result = await fetchSteam(async url => {
    if (url.includes('/inventory/')) return new Response(null, { status: 429 });
    return new Response(game(730, '3,682'));
  });
  assert.deepEqual(result, { hours: 3682, items: null });
  const offline = await fetchSteam(async () => { throw new Error('offline'); });
  assert.deepEqual(offline, { hours: null, items: null });
});

test('public profile hours are taken only from the CS2 row when XML fails', async () => {
  const row = (id, hours) => '<div class="game_info_details">' + hours + ' hrs on record<br>last played today</div>' +
    '<div class="game_name"><a class="whiteLink" href="https://steamcommunity.com/app/' + id + '">Game</a></div>';
  const query = html => fetchSteam(async url => url.endsWith('/?l=english')
    ? new Response(html) : new Response(null, { status: 503 }));
  assert.equal((await query(row(7300, '800'))).hours, null);
  assert.equal((await query(row(745, '700') + row(730, '3,682.5'))).hours, 3682);
});

test('a public showcase match cannot be mistaken for certificate verification', async () => {
  const [a, b] = crafts;
  const slot = (id, info) => `<div data-economy-item="classinfo/730/${info}">
    <a href="https://steamcommunity.com/id/nIcOv99/inventory/#730_2_${id}">`;
  const html = slot(a.id, a.classInfo) + slot(b.id, '123/456') + slot('999', a.classInfo);
  const items = { [a.slug]: 'featured', [b.slug]: 'changed' };
  assert.deepEqual(matchShowcase(html), items);
  assert.equal(matchShowcase('private'), null);
  const response = await fetchSteam(async url => {
    if (url.includes('/inventory/')) return new Response(null, { status: 429 });
    return new Response(url.includes('xml=1') ? game(730, '3682') : html);
  });
  assert.deepEqual(response, { hours: 3682, items });
});

test('each selected craft has a distinct inspect link and local two-sided render', async () => {
  for (const key of ['id', 'slug', 'certificate']) {
    assert.equal(new Set(crafts.map(c => c[key])).size, crafts.length);
  }
  for (const craft of crafts) {
    assert.match(craft.certificate, /^(?:[A-F0-9]{2})+$/);
    assert.ok(Number(craft.wear) >= 0 && Number(craft.wear) <= 1);
    assert.match(craft.pattern, /^\d+$/);
    assert.ok(['both', 'ct', 't'].includes(craft.team));
    assert.ok(!(craft.acquired && craft.recorded), 'Use a single date for ' + craft.slug);
    const date = craft.acquired || craft.recorded;
    if (date) assert.equal(new Date(date).toISOString().slice(0, 10), date);
    const hasAttachment = craft.details.some(d => /^(Charm|Sticker Slab):/.test(d.label));
    assert.equal(Boolean(craft.renderer), hasAttachment, craft.slug);
    if (hasAttachment) {
      assert.ok(['inspekt', 'skinhub'].includes(craft.renderer));
      const png = craft.renderer === 'inspekt';
      const views = await Promise.all(['front', 'back'].map(side =>
        readFile(new URL('../assets/loadout/' + craft.slug + '-' + side + '-v6.' + (png ? 'png' : 'webp'), import.meta.url))));
      assert.ok(!views[0].equals(views[1]), craft.slug);
      for (const view of views) {
        if (png) assert.equal(view.readUInt32BE(0), 0x89504e47);
        else assert.equal(view.toString('ascii', 8, 12), 'WEBP');
      }
    } else {
      const image = await readFile(new URL('../assets/loadout/' + craft.slug + '.jpg', import.meta.url));
      assert.equal(image.readUInt16BE(0), 0xffd8);
    }
    for (const detail of craft.details) {
      if (detail.label.startsWith('Sticker Slab:')) {
        const [x, y, size] = detail.crop;
        assert.ok(size > 0 && x > size / 2 && x < 2520 - size / 2 && y > size / 2 && y < 1500 - size / 2);
        assert.ok(!detail.icon);
        continue;
      }
      const icon = await readFile(new URL('../assets/loadout/' + detail.icon, import.meta.url));
      if (detail.label.startsWith('Charm:')) {
        assert.ok(Number.isInteger(craft.charmTemplate));
        assert.equal(detail.icon, 'charm-' + craft.charmTemplate + '-v6.webp');
        assert.equal(icon.toString('ascii', 8, 12), 'WEBP');
      } else assert.equal(icon.readUInt32BE(0), 0x89504e47);
    }
  }
});

test('distinct Electrum crafts keep their own pattern, attachments and receipt dates', () => {
  const electrum = crafts.filter(c => c.finish === 'Electrum');
  assert.equal(electrum.length, 2);
  assert.deepEqual(electrum.map(c => [c.pattern, c.details[0].count, c.acquired]), [
    ['120', 4, '2026-07-08'], ['555', 5, '2026-07-08']
  ]);
  assert.equal(crafts.find(c => c.slug === 'glock').charmTemplate, 12101);
});
