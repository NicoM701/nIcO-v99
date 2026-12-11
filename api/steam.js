import { crafts } from '../js/crafts.js';

const account = '76561199070271898';
const profileURL = 'https://steamcommunity.com/profiles/' + account + '/?xml=1&l=english';
const showcaseURL = 'https://steamcommunity.com/profiles/' + account + '/?l=english';
const inventoryURL = 'https://steamcommunity.com/inventory/' + account + '/730/2?l=english&count=2000';

export function readHours(xml) {
  // Steam may stop listing CS2 in recent games. Never substitute another game or hoursPlayed (two weeks).
  const games = xml.match(/<mostPlayedGame>[\s\S]*?<\/mostPlayedGame>/g) ?? [];
  const cs = games.find(game => /<gameLink><!\[CDATA\[https:\/\/steamcommunity\.com\/app\/730\/?\]\]><\/gameLink>/.test(game));
  const hours = cs?.match(/<hoursOnRecord>(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?<\/hoursOnRecord>/);
  if (!hours) return null;
  const value = Number(hours[1].replaceAll(',', ''));
  return Number.isSafeInteger(value) ? value : null;
}

function profileHours(html) {
  const record = html.match(/<div class="game_info_details">\s*([\d,]+)(?:\.\d+)? hrs on record<br>\s*[^<]*<\/div>\s*<div class="game_name"><a [^>]*href="https:\/\/steamcommunity\.com\/app\/730\/?"/);
  if (!record || !/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(record[1])) return null;
  const hours = Number(record[1].replaceAll(',', ''));
  return Number.isSafeInteger(hours) ? hours : null;
}

export function matchCrafts(inventory) {
  if (!inventory?.success || !Array.isArray(inventory.asset_properties)) return null;
  const results = {};
  for (const { id, slug, certificate } of crafts) {
    const item = inventory.asset_properties.find(a => a.assetid === id);
    const current = item?.asset_properties?.find(p => p.propertyid === 6)?.string_value;
    if (current === certificate) results[slug] = 'matched';
    else if (current) results[slug] = 'changed';
  }
  return Object.keys(results).length ? results : null;
}

// Public showcase entries prove the asset is featured, not its exact certificate.
export function matchShowcase(html) {
  const slots = html.matchAll(/data-economy-item="classinfo\/730\/(\d+\/\d+)">\s*<a href="https:\/\/steamcommunity\.com\/(?:id|profiles)\/[^/"]+\/inventory\/#730_2_(\d+)"/g);
  const featured = new Map(Array.from(slots, ([, info, id]) => [id, info]));
  const results = {};
  for (const { id, slug, classInfo } of crafts) {
    if (featured.get(id) === classInfo) results[slug] = 'featured';
    else if (featured.has(id)) results[slug] = 'changed';
  }
  return Object.keys(results).length ? results : null;
}

export async function fetchSteam(request = fetch) {
  async function get(url) {
    const response = await request(url, { signal: AbortSignal.timeout(3200) });
    if (!response.ok) throw new Error('Steam unavailable');
    return response;
  }
  const [hours, items] = await Promise.all([
    get(profileURL).then(r => r.text()).then(readHours).catch(() => null),
    get(inventoryURL).then(r => r.json()).then(matchCrafts).catch(() => null),
  ]);
  if (hours !== null && items) return { hours, items };
  const profile = await get(showcaseURL).then(r => r.text()).catch(() => '');
  return { hours: hours ?? profileHours(profile), items: items ?? matchShowcase(profile) };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const snapshot = await fetchSteam();
  const ttl = snapshot.hours === null || !snapshot.items ? 600 : 3600;
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=' + ttl + ', stale-while-revalidate=3600');
  return res.json(snapshot);
}
