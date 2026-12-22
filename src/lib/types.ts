import { z } from 'zod';

const name = z.string().trim().min(1);
const webLink = z.url({ protocol: /^https?$/ }).refine((link) => {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return !url.username && !url.password && !/[\r\n]/.test(link);
});
const count = z.number().int().nonnegative();
const rate = z
  .object({
    id: name,
    name,
    mentions: count,
    trials: count,
  })
  .refine((value) => value.mentions <= value.trials, '언급 수가 응답 수를 초과합니다');

const citation = z.object({
  url: webLink,
  domain: name,
  title: name,
  count: count.positive().optional(),
});

const brand = rate.safeExtend({
  rank: count.positive(),
  previousRank: count.positive().nullable(),
});

const model = z.object({
  id: name,
  name,
  weight: z.number().nonnegative(),
  recommendations: z.array(brand),
  citations: z.array(citation),
  recommendationCitations: z.array(citation).optional(),
  partial: z.boolean().optional(),
  hasPrevious: z.boolean(),
  rates: z.array(rate).optional(),
});

export const marketSchema = z.object({
  id: name.regex(/^[a-zA-Z0-9_-]+$/),
  region: name,
  category: name,
  question: name,
  sourceUrl: webLink.refine(
    (url) => URL.canParse(url) && ['genrank.com', 'www.genrank.com'].includes(new URL(url).hostname),
  ),
  week: z.iso.date(),
  models: z.array(model).min(1),
  ranking: z.array(brand).min(1),
  source: z.enum(['api', 'public']),
  periodWeeks: count.positive(),
});
export const snapshotSchema = z.object({
  markets: z
    .array(marketSchema)
    .min(1)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, '중복된 진단 주제'),
});

export type Citation = z.infer<typeof citation>;
export type Brand = z.infer<typeof brand>;
export type ModelRow = z.infer<typeof model>;
export type Market = z.infer<typeof marketSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
