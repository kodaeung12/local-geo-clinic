import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { Brand, Citation, Market, ModelRow } from './types';

const API = 'https://www.genrank.com/api/v2';
const REQUEST_INTERVAL_MS = 6_100;
const DAY_MS = 86_400_000;
export const MAX_GENRANK_REQUESTS = 100;
export const MAX_TARGETS = 20;

const weekSchema = z.iso.date().refine((week) => new Date(week).getUTCDay() === 0);
const label = z.string().trim().min(1);
const entitySchema = z.object({ id: label, name: label });
const countsSchema = z.object({ trials: z.int().nonnegative(), mentions: z.int().nonnegative() });
const cellSchema = countsSchema
  .extend({
    entity_id: label,
    model_id: label,
    mean_rank: z.number().nonnegative().nullish(),
  })
  .refine((cell) => cell.mentions <= cell.trials);

const resultsSchema = z.object({
  question: z.object({ slug: label, text: label }),
  week_start: weekSchema,
  methodology_version: label.nullable(),
  models: z.array(
    z.object({ model_id: label, name: label, weight: z.number().min(0).max(1).nullable() }),
  ),
  responses: z.array(
    z.object({
      model_id: label,
      measured_at: label,
      week_start: weekSchema,
      status: z.enum(['ok', 'empty', 'failed']),
      entities: z.array(entitySchema.extend({ rank: z.int().positive() })),
      citations: z.array(
        z.object({ url: z.string(), title: z.string().nullable(), domain: z.string().nullable() }),
      ),
    }),
  ),
  cells_4w: z.object({ from_week: weekSchema, to_week: weekSchema, cells: z.array(cellSchema) }),
  entities: z.array(entitySchema),
});

type Results = z.infer<typeof resultsSchema>;
type ResponseRow = Results['responses'][number];
type Counts = z.infer<typeof countsSchema>;
type MarketTarget = Pick<Market, 'id' | 'region' | 'category' | 'sourceUrl'>;

const errorCodeSchema = z.object({
  code: z.enum([
    'VALIDATION_ERROR',
    'UNKNOWN_REGION',
    'UNAUTHORIZED',
    'FORBIDDEN',
    'NOT_FOUND',
    'WEEK_NOT_MEASURED',
    'RATE_LIMITED',
    'QUOTA_EXCEEDED',
    'INTERNAL_ERROR',
    'UNAVAILABLE',
  ]),
});

export class GenRankError extends Error {}

export function previousWeek(week: string): string {
  return new Date(Date.parse(week) - 7 * DAY_MS).toISOString().slice(0, 10);
}

function headerInt(headers: Headers, header: string): number | undefined {
  const value = headers.get(header);
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export type GenRankClientOptions = {
  fetchImpl?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
  now?: () => number;
  reserveRequest?: () => Promise<void>;
};

export function createGenRankClient(
  apiKey: string,
  { fetchImpl = fetch, wait = sleep, now = Date.now, reserveRequest }: GenRankClientOptions = {},
) {
  if (!apiKey.trim()) throw new GenRankError('GENRANK_API_KEY를 설정해 주세요.');

  let requests = 0;
  let requestInterval = REQUEST_INTERVAL_MS;
  let nextRequestAt = 0;
  let quotaRemaining = Infinity;

  async function getResults(slug: string, week?: string): Promise<Results | null> {
    if (requests >= MAX_GENRANK_REQUESTS)
      throw new GenRankError('이번 동기화의 요청 상한에 도달했습니다.');
    if (quotaRemaining === 0)
      throw new GenRankError('GenRank 일간 또는 월간 요청 한도가 소진되었습니다.');
    const delay = nextRequestAt - now();
    if (delay > 0) await wait(delay);
    const query = new URLSearchParams({ language: 'ko' });
    if (week) query.set('week', week);
    await reserveRequest?.();
    requests += 1;
    const started = now();
    nextRequestAt = started + requestInterval;
    let response: Response;
    try {
      response = await fetchImpl(`${API}/questions/${encodeURIComponent(slug)}/results?${query}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new GenRankError('GenRank에 연결하지 못했습니다. 연결 상태를 확인한 뒤 다시 실행해 주세요.');
    }

    quotaRemaining = Math.min(
      headerInt(response.headers, 'X-Quota-Remaining') ?? quotaRemaining,
      headerInt(response.headers, 'X-Quota-Month-Remaining') ?? quotaRemaining,
    );
    const remaining = headerInt(response.headers, 'X-RateLimit-Remaining');
    const limit = headerInt(response.headers, 'X-RateLimit-Limit') ?? 0;
    if (limit >= 30 || (remaining ?? 0) >= 25) requestInterval = 2_150;
    else if (limit > 0 && limit <= 10) requestInterval = REQUEST_INTERVAL_MS;
    nextRequestAt = started + requestInterval;
    if (remaining === 0) {
      const reset =
        (headerInt(response.headers, 'X-RateLimit-Reset') ?? Math.ceil(now() / 1_000) + 60) * 1_000;
      nextRequestAt = Math.max(nextRequestAt, Math.min(reset + 250, now() + 61_000));
    }

    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const parsed = errorCodeSchema.safeParse(body);
      const code = parsed.data?.code;
      if (week && response.status === 404 && code === 'WEEK_NOT_MEASURED') return null;
      const retry = headerInt(response.headers, 'Retry-After');
      const retryHint = retry === undefined ? '' : ` ${retry}초 후 다시 시도해 주세요.`;
      throw new GenRankError(
        `GenRank 요청 실패 (HTTP ${response.status}${code ? `, ${code}` : ''}).${retryHint}`,
      );
    }
    if (response.headers.has('X-GenRank-Stale'))
      throw new GenRankError('GenRank가 캐시된 응답을 반환했습니다. 잠시 후 다시 실행해 주세요.');

    const results = resultsSchema.safeParse(body);
    if (!results.success) throw new GenRankError('GenRank 응답이 예상한 측정 결과 형식과 다릅니다.');
    if (results.data.question.slug !== slug || (week && results.data.week_start !== week)) {
      throw new GenRankError('GenRank 응답의 질문 또는 측정 주가 요청과 다릅니다.');
    }
    if (apiKey.length >= 12 && JSON.stringify(results.data).includes(apiKey)) {
      throw new GenRankError('응답을 안전하게 저장할 수 없습니다.');
    }
    return results.data;
  }

  return {
    async getMarket(target: MarketTarget): Promise<Market> {
      const current = await getResults(target.id);
      if (!current) throw new GenRankError('이번 주 측정 결과를 가져오지 못했습니다.');
      const windowSize = measuredWeeks(current);
      const previous = await getResults(target.id, previousWeek(current.week_start));
      // A historical request can contain the latest rolling cells. Only the
      // dated answers then describe the requested week.
      let previousRanks: Brand[] | undefined;
      if (
        previous &&
        previous.cells_4w.to_week !== previous.week_start &&
        current.methodology_version?.split('.')[0] === previous.methodology_version?.split('.')[0]
      ) {
        const weeks = [previous];
        while (weeks.length < windowSize) {
          const older = await getResults(target.id, previousWeek(weeks[weeks.length - 1].week_start));
          // Use the same active panel in both windows, including weeks before
          // a panel change. No historical weights or scores are carried over.
          if (!older) break;
          weeks.push(older);
        }
        previousRanks = weeks.length === windowSize ? rankAnswers(weeks, current.models) : [];
      }
      return mapMarket(target, current, previous, previousRanks);
    },
  };
}

type Aggregate = Counts & { name: string; rankSum: number; ranked: number };
function sortRanking(totals: Map<string, Aggregate>): Brand[] {
  const mean = (row: Aggregate) => (row.ranked ? row.rankSum / row.ranked : Infinity);
  return [...totals]
    .filter(([, row]) => row.mentions > 0 && row.trials > 0)
    .sort(
      ([idA, a], [idB, b]) =>
        b.mentions / b.trials - a.mentions / a.trials ||
        mean(a) - mean(b) ||
        a.name.localeCompare(b.name, 'ko') ||
        idA.localeCompare(idB),
    )
    .map(([id, { name, mentions, trials }], index) => ({
      id,
      name,
      mentions,
      trials,
      rank: index + 1,
      previousRank: null,
    }));
}

function rankAnswers(weeks: Results[], panel: Results['models']): Brand[] {
  const totals = new Map<string, Aggregate>();
  const active = new Set(panel.map((model) => model.model_id));
  let trials = 0;
  for (const week of weeks) {
    const answers = week.responses.filter(
      (row) => row.week_start === week.week_start && row.status === 'ok' && active.has(row.model_id),
    );
    if (!answers.length) return [];
    trials += answers.length;
    for (const answer of answers) {
      const seen = new Set<string>();
      for (const entity of answer.entities) {
        if (seen.has(entity.id)) continue;
        seen.add(entity.id);
        const row = totals.get(entity.id) ?? {
          name: entity.name,
          trials: 0,
          mentions: 0,
          rankSum: 0,
          ranked: 0,
        };
        row.mentions++;
        row.ranked++;
        row.rankSum += entity.rank;
        totals.set(entity.id, row);
      }
    }
  }
  for (const row of totals.values()) row.trials = trials;
  return sortRanking(totals);
}

function rankResults(results: Results, panel = results.models): Brand[] {
  const names = new Map(results.entities.map((entity) => [entity.id, entity.name]));
  const active = new Set(panel.map((model) => model.model_id));
  const totals = new Map<string, Aggregate>();
  for (const cell of results.cells_4w.cells) {
    if (!active.has(cell.model_id)) continue;
    const row = totals.get(cell.entity_id) ?? {
      name: names.get(cell.entity_id) ?? cell.entity_id,
      mentions: 0,
      trials: 0,
      rankSum: 0,
      ranked: 0,
    };
    row.mentions += cell.mentions;
    row.trials += cell.trials;
    if (cell.mean_rank != null) {
      row.ranked += cell.mentions;
      row.rankSum += cell.mean_rank * cell.mentions;
    }
    totals.set(cell.entity_id, row);
  }
  return sortRanking(totals);
}

function answerCitations(responses: ResponseRow[]): Citation[] {
  const citations = new Map<string, Citation & { count: number }>();
  for (const answer of responses) {
    const urls = new Set<string>();
    for (const citation of answer.citations) {
      if (!URL.canParse(citation.url)) continue;
      const parsed = new URL(citation.url);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        urls.has(parsed.href)
      )
        continue;
      urls.add(parsed.href);
      const existing = citations.get(parsed.href);
      if (existing) {
        existing.count += 1;
      } else {
        const domain = citation.domain?.trim() || parsed.hostname;
        citations.set(parsed.href, {
          url: parsed.href,
          domain,
          title: citation.title?.trim() || domain,
          count: 1,
        });
      }
    }
  }
  return [...citations.values()].sort((a, b) => b.count - a.count || a.url.localeCompare(b.url));
}

function successfulAnswers(results: Results, modelId: string): ResponseRow[] {
  return results.responses
    .filter(
      (response) =>
        response.model_id === modelId &&
        response.week_start === results.week_start &&
        response.status === 'ok',
    )
    .sort((a, b) => Date.parse(b.measured_at) - Date.parse(a.measured_at));
}

function measuredWeeks(results: Results): number {
  const { from_week: from, to_week: to } = results.cells_4w;
  const periodWeeks = (Date.parse(to) - Date.parse(from)) / (7 * DAY_MS) + 1;
  if (to !== results.week_start || periodWeeks < 1 || periodWeeks > 4) {
    throw new GenRankError('GenRank 응답의 측정 주와 집계 기간을 확인해 주세요.');
  }
  return periodWeeks;
}

function serviceName(name: string) {
  if (/^GPT-/i.test(name)) return 'ChatGPT';
  if (/^Claude\b/i.test(name)) return 'Claude';
  if (/^Gemini\b/i.test(name)) return 'Gemini';
  if (name === 'Google AI Overviews') return '구글 AI 개요';
  if (name === 'Naver AI Tab') return '네이버 AI탭';
  if (name === 'Naver AI Briefing') return '네이버 AI 브리핑';
  return name;
}

function mapMarket(
  target: MarketTarget,
  current: Results,
  previous: Results | null,
  previousRanks?: Brand[],
): Market {
  const periodWeeks = measuredWeeks(current);

  const comparablePrevious =
    current.methodology_version &&
    previous?.methodology_version &&
    current.methodology_version.split('.')[0] === previous.methodology_version.split('.')[0]
      ? previous
      : null;
  const names = new Map(current.entities.map((entity) => [entity.id, entity.name]));
  const models = new Map(current.models.map((model) => [model.model_id, model]));
  const modelRows: ModelRow[] = [];
  for (const id of models.keys()) {
    const model = models.get(id);
    const answers = successfulAnswers(current, id);
    const previousAnswer = comparablePrevious ? successfulAnswers(comparablePrevious, id)[0] : undefined;
    const previousRanks = new Map(previousAnswer?.entities.map((entity) => [entity.id, entity.rank]));
    const rates = current.cells_4w.cells
      .filter((cell) => cell.model_id === id)
      .map((cell) => ({
        id: cell.entity_id,
        name: names.get(cell.entity_id) ?? cell.entity_id,
        mentions: cell.mentions,
        trials: cell.trials,
      }));
    const ratesById = new Map(rates.map((rate) => [rate.id, rate]));
    const recommendations = (answers[0]?.entities ?? [])
      .map((entity) => ({
        ...entity,
        trials: ratesById.get(entity.id)?.trials ?? 0,
        mentions: ratesById.get(entity.id)?.mentions ?? 0,
        previousRank: previousRanks.get(entity.id) ?? null,
      }))
      .sort((a, b) => a.rank - b.rank);

    modelRows.push({
      id,
      name: serviceName(model?.name ?? id),
      weight: model?.weight ?? 0,
      recommendations,
      citations: answerCitations(answers),
      ...(answers.length > 1 ? { recommendationCitations: answerCitations(answers.slice(0, 1)) } : {}),
      hasPrevious: !!previousAnswer,
      rates,
    });
  }

  const prior = comparablePrevious
    ? (previousRanks ??
      (measuredWeeks(comparablePrevious) === periodWeeks
        ? rankResults(comparablePrevious, current.models)
        : []))
    : [];
  const previousOverallRanks = new Map(prior.map(({ id, rank }) => [id, rank]));
  const ranking = rankResults(current).map((brand) => ({
    ...brand,
    previousRank: previousOverallRanks.get(brand.id) ?? null,
  }));
  if (!ranking.length)
    throw new GenRankError('GenRank 응답에 집계 가능한 브랜드 언급 데이터가 없습니다.');

  return {
    ...target,
    week: current.week_start,
    question: current.question.text,
    source: 'api',
    periodWeeks,
    models: modelRows,
    ranking,
  };
}
