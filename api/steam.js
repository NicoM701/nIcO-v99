import { crafts } from '../js/crafts.js';

const account = '76561199070271898';
const profileURL = 'https://steamcommunity.com/profiles/' + account + '/?xml=1&l=english';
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

export function matchCrafts(inventory) {
  if (!inventory?.success || !Array.isArray(inventory.asset_properties)) return null;
  const results = {};
  for (const { id, slug, certificate } of crafts) {
    const item = inventory.asset_properties.find(a => a.assetid === id);
    const current = item?.asset_properties?.find(p => p.propertyid === 6)?.string_value;
    if (current === certificate) results[slug] = 'matched';
    else if (current) results[slug] = 'changed';
    // Missing public entries do not necessarily mean the item was sold.
  }
  return results;
}

export async function fetchSteam(request = fetch) {
  async function get(url) {
    const response = await request(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Steam unavailable');
    return response;
  }
  const [hours, items] = await Promise.all([
    get(profileURL).then(r => r.text()).then(readHours).catch(() => null),
    get(inventoryURL).then(r => r.json()).then(matchCrafts).catch(() => null),
  ]);
  return { hours, items };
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
