import snapshot from '../../data/snapshot.json';
import { snapshotSchema } from './types';
import { cleanName, defaultShop } from './report';

const parsed = snapshotSchema.safeParse(snapshot);
const markets = parsed.success ? parsed.data.markets : [];
for (const market of markets) {
  market.ranking.sort((a, b) => a.rank - b.rank);
  for (const model of market.models) model.recommendations.sort((a, b) => a.rank - b.rank);
}
export const options = markets.map(({ id, region, category, question }) => ({
  id,
  region,
  category,
  question,
}));
const index = new Map(markets.map((m) => [m.id, m]));

// A bilingual listing can be entered in either language. Ambiguous aliases
// are not enough to select a store without an exact match.
function nameIndex(names: string[]) {
  const keys = new Map<string, string | null>();
  const normalized = (s: string) => cleanName(s).toLowerCase();
  for (const name of names) {
    const parts = name.match(/^(.+?)\s+\(([^()]+)\)$/);
    if (!parts) continue;
    for (const part of parts.slice(1)) {
      const key = normalized(part);
      keys.set(key, keys.has(key) && keys.get(key) !== name ? null : name);
    }
  }
  for (const name of names) keys.set(normalized(name), name);
  return keys;
}
const shops = new Map(
  markets.map((m) => [
    m.id,
    nameIndex([...m.ranking, ...m.models.flatMap((model) => model.recommendations)].map((b) => b.name)),
  ]),
);

export type Query = Record<string, string | string[] | undefined>;
export function getReport(query: Query) {
  const id = typeof query.market === 'string' ? query.market : '';
  const market = id ? index.get(id) : markets[0];
  if (!market) return null;
  const name = typeof query.shop === 'string' ? cleanName(query.shop) : '';
  const canonical = name && shops.get(market.id)?.get(name.toLowerCase());
  return { market, shop: canonical || name || defaultShop(market) };
}

export function getClinicReport(query: Query) {
  const data = getReport(query);
  if (!data) return null;
  const isExample =
    typeof query.shop !== 'string' ||
    !cleanName(query.shop) ||
    (query.example === '1' && data.shop === defaultShop(data.market));
  return { ...data, isExample };
}

export function parseReportQuery(search: string): Query {
  const params = new URLSearchParams(search);
  const query: Query = {};
  for (const key of ['market', 'shop', 'example']) {
    const values = params.getAll(key);
    if (values.length) query[key] = values.length === 1 ? values[0] : values;
  }
  return query;
}
