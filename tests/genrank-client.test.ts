import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { syncSnapshot } from '../scripts/sync-genrank';
import { createGenRankClient, previousWeek } from '../src/lib/genrank-client';

const target = {
  id: 'dental-network-brands-affordable',
  region: '전국',
  category: '치과',
  sourceUrl: 'https://www.genrank.com/',
};
const apiKey = 'grk_fixture';
const modelId = 'sample/search';
const alpha = { id: 'alpha', name: '알파' };
const beta = { id: 'beta', name: '베타' };

function payload(week = '2026-12-20', previous = false) {
  return {
    question: { slug: target.id, text: '합리적인 치과가 어디인가요?' },
    week_start: week,
    methodology_version: '4.1.0',
    models: [{ model_id: modelId, name: '검색 모델', weight: 0.5 }],
    responses: [
      {
        model_id: modelId,
        week_start: week,
        measured_at: `${week}T08:00:00Z`,
        status: 'ok',
        entities: [{ ...alpha, rank: previous ? 2 : 1 }],
        citations: [
          { url: 'https://example.com/source', title: null, domain: null },
          { url: 'https://example.com/source', title: '중복', domain: 'example.com' },
          { url: 'javascript:void(0)', title: '링크', domain: null },
        ],
      },
    ],
    cells_4w: {
      from_week: previous ? '2026-11-22' : '2026-11-29',
      to_week: week,
      cells: [
        { model_id: modelId, entity_id: alpha.id, mentions: previous ? 4 : 2, trials: 4 },
        { model_id: modelId, entity_id: beta.id, mentions: 3, trials: 4 },
      ],
    },
    entities: [alpha, beta],
  };
}

function setup(responses: Response[]) {
  let time = 0;
  const wait = vi.fn(async (duration: number) => {
    time += duration;
  });
  const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected request'));
  for (const response of responses) fetchImpl.mockResolvedValueOnce(response);
  return { fetchImpl, wait, client: createGenRankClient(apiKey, { fetchImpl, wait, now: () => time }) };
}

describe('GenRank question results sync', () => {
  it('전주 조회에 최신 4주 집계가 섞여도 과거 주별 응답으로 순위를 복원한다', async () => {
    const current = payload();
    current.cells_4w.cells.push({ model_id: 'retired', entity_id: alpha.id, mentions: 1, trials: 1 });
    const history = ['2026-12-13', '2026-12-06', '2026-11-29', '2026-11-22'].map((date, i) => {
      const past = payload(date);
      past.cells_4w = current.cells_4w;
      past.responses[0].entities = [{ ...(i === 3 ? beta : alpha), rank: 1 }];
      if (i >= 1) {
        past.methodology_version = '3.0.2';
        past.models.push({ model_id: 'retired', name: '이전 모델', weight: 0.1 });
        past.responses.push({
          ...past.responses[0],
          model_id: 'retired',
          entities: [{ ...beta, rank: 1 }],
        });
      }
      return Response.json(past);
    });
    const { client, fetchImpl, wait } = setup([
      Response.json(current, { headers: { 'X-RateLimit-Remaining': '29' } }),
      ...history,
    ]);
    const data = await client.getMarket(target);
    expect(data.models.map((m) => m.id)).toEqual([modelId]);
    expect(data.ranking).toMatchObject([
      { id: beta.id, rank: 1, previousRank: 2, mentions: 3, trials: 4 },
      { id: alpha.id, rank: 2, previousRank: 1, mentions: 2, trials: 4 },
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    expect(wait).toHaveBeenCalledWith(2150);
    expect(data.models[0].recommendations[0].previousRank).toBe(1);
  });

  it('과거 집계 기간 중 한 주가 빠지면 종합 변동만 생략한다', async () => {
    const previous = payload('2026-12-13');
    previous.cells_4w = payload().cells_4w;
    const { client } = setup([
      Response.json(payload()),
      Response.json(previous),
      Response.json({ code: 'WEEK_NOT_MEASURED' }, { status: 404 }),
    ]);
    const data = await client.getMarket(target);
    expect(data.models[0].hasPrevious).toBe(true);
    expect(data.ranking.every((item) => item.previousRank === null)).toBe(true);
  });

  it('서버의 이번 주 집계 기간이 서로 맞지 않으면 저장을 중단한다', async () => {
    const next = payload();
    next.cells_4w.to_week = '2026-12-13';
    const { client } = setup([Response.json(next)]);
    await expect(client.getMarket(target)).rejects.toThrow('집계 기간');
  });

  it('uses Korean results, separates weekly recommendations from four-week rates, and keeps citations at answer scope', async () => {
    const current = payload();
    current.responses.push({ ...current.responses[0]!, measured_at: '2026-12-20T07:00:00Z' });
    const { client, fetchImpl, wait } = setup([
      Response.json(current),
      Response.json(payload('2026-12-13', true)),
    ]);
    const market = await client.getMarket(target);

    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      `https://www.genrank.com/api/v2/questions/${target.id}/results?language=ko`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${apiKey}` }),
      }),
    );
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `https://www.genrank.com/api/v2/questions/${target.id}/results?language=ko&week=2026-12-13`,
    );
    expect(wait).toHaveBeenCalledWith(6_100);
    expect(market).toMatchObject({
      source: 'api',
      periodWeeks: 4,
      ranking: [
        { id: beta.id, rank: 1, previousRank: 2 },
        { id: alpha.id, rank: 2, previousRank: 1 },
      ],
    });
    expect(market.models[0]).toMatchObject({
      hasPrevious: true,
      recommendations: [{ id: alpha.id, rank: 1, mentions: 2, trials: 4, previousRank: 2 }],
      rates: [
        { id: alpha.id, mentions: 2, trials: 4 },
        { id: beta.id, mentions: 3, trials: 4 },
      ],
      citations: [
        { url: 'https://example.com/source', domain: 'example.com', title: 'example.com', count: 2 },
      ],
      recommendationCitations: [{ url: 'https://example.com/source', count: 1 }],
    });
  });

  it('leaves previous ranks unknown for an unmeasured week', async () => {
    const { client } = setup([
      Response.json(payload()),
      Response.json({ code: 'WEEK_NOT_MEASURED' }, { status: 404 }),
    ]);
    const market = await client.getMarket(target);
    expect(market.models[0]?.hasPrevious).toBe(false);
    expect(market.models[0]?.recommendations[0]?.previousRank).toBeNull();
    expect(market.ranking[0]?.previousRank).toBeNull();
    expect(previousWeek('2027-01-03')).toBe('2026-12-27');
  });

  it('does not request the previous edition after the remaining daily quota reaches zero', async () => {
    const { client, fetchImpl } = setup([
      Response.json(payload(), { headers: { 'X-Quota-Remaining': '0' } }),
    ]);
    await expect(client.getMarket(target)).rejects.toThrow('한도가 소진');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports the server retry interval without leaking the error body or making another request', async () => {
    const { client, fetchImpl } = setup([
      Response.json(
        { error: apiKey, code: 'QUOTA_EXCEEDED' },
        {
          status: 429,
          headers: { 'Retry-After': '211' },
        },
      ),
    ]);
    await expect(client.getMarket(target)).rejects.toThrow(
      /^GenRank 요청 실패 \(HTTP 429, QUOTA_EXCEEDED\)\. 211초 후/,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale or mismatched response', async () => {
    const stale = setup([
      Response.json(payload(), { headers: { 'X-GenRank-Stale': '2026-12-20T10:00:00Z' } }),
    ]);
    await expect(stale.client.getMarket(target)).rejects.toThrow('캐시된 응답');
    const mismatch = setup([Response.json(payload()), Response.json(payload())]);
    await expect(mismatch.client.getMarket(target)).rejects.toThrow('측정 주가 요청과 다릅니다');
  });
});

describe('persistent sync configuration', () => {
  it('accounts for the last permitted request before fetching and keeps the cap across KST runs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'genrank-sync-'));
    const usagePath = join(dir, '.sync-usage.json');
    const snapshotPath = join(dir, 'snapshot.json');
    let now = Date.parse('2026-12-21T14:00:00Z');
    const options = { now: () => now, wait: async () => {} };
    try {
      const seed = await setup([
        Response.json(payload()),
        Response.json(payload('2026-12-13', true)),
      ]).client.getMarket(target);
      const original = JSON.stringify({ markets: [seed] });
      await writeFile(snapshotPath, original);
      await writeFile(usagePath, JSON.stringify({ date: '2026-12-21', requests: 99 }));
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
        expect(JSON.parse(await readFile(usagePath, 'utf8'))).toEqual({
          date: '2026-12-21',
          requests: 100,
        });
        return Response.json(payload());
      });

      await expect(syncSnapshot(dir, apiKey, { ...options, fetchImpl })).rejects.toThrow('100건');
      await expect(syncSnapshot(dir, apiKey, { ...options, fetchImpl })).rejects.toThrow('100건');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(await readFile(snapshotPath, 'utf8')).toBe(original);

      now = Date.parse('2026-12-21T15:00:00Z');
      const newDay = setup([Response.json(payload()), Response.json(payload('2026-12-13', true))]);
      await expect(syncSnapshot(dir, apiKey, { ...options, fetchImpl: newDay.fetchImpl })).resolves.toBe(
        1,
      );
      expect(JSON.parse(await readFile(usagePath, 'utf8'))).toEqual({ date: '2026-12-22', requests: 2 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('reads custom topics without requiring an existing matching market and uses the official question URL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'genrank-targets-'));
    const snapshotPath = join(dir, 'snapshot.json');
    try {
      const seed = await setup([
        Response.json(payload()),
        Response.json(payload('2026-12-13', true)),
      ]).client.getMarket(target);
      await writeFile(snapshotPath, JSON.stringify({ markets: [{ ...seed, id: 'prior-topic' }] }));
      await writeFile(join(dir, 'targets.json'), JSON.stringify([{ id: target.id, category: '치과' }]));
      const { fetchImpl, wait } = setup([
        Response.json(payload()),
        Response.json(payload('2026-12-13', true)),
      ]);

      await expect(syncSnapshot(dir, apiKey, { fetchImpl, wait })).resolves.toBe(1);
      const updated: unknown = JSON.parse(await readFile(snapshotPath, 'utf8'));
      expect(updated).toMatchObject({
        markets: [
          {
            id: target.id,
            region: '전국',
            category: '치과',
            source: 'api',
            sourceUrl: `https://www.genrank.com/ko-kr/q/${target.id}`,
          },
        ],
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
