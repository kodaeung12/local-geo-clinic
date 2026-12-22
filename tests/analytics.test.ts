import { describe, expect, it } from 'vitest';
import {
  bestRiser,
  classifyCitation,
  computeChannelHHI,
  computeConsensusScore,
  computeModelGapROI,
  generatePrescription,
} from '../src/lib/analytics';
import type { Brand, Citation, Market, ModelRow } from '../src/lib/types';

function brand(id: string, rank: number, values: Partial<Brand> = {}): Brand {
  return { id, name: id, rank, mentions: 1, trials: 1, previousRank: null, ...values };
}

function model(id: string, recommendations: Brand[], values: Partial<ModelRow> = {}): ModelRow {
  return { id, name: id, recommendations, citations: [], weight: 1, hasPrevious: false, ...values };
}

function citation(url: string, count?: number): Citation {
  return { url, domain: new URL(url).hostname, title: '출처', count };
}

function market(models: ModelRow[], ranking: Brand[]): Market {
  return {
    id: 'seongsu',
    region: '성수',
    category: '카페',
    question: '성수에서 가볼 만한 카페는?',
    sourceUrl: 'https://www.genrank.com/',
    week: '2026-12-21',
    models,
    ranking,
    source: 'public',
    periodWeeks: 4,
  };
}

describe('classifyCitation', () => {
  it.each([
    ['https://m.place.naver.com/restaurant/1', '네이버 플레이스/지도'],
    ['https://map.naver.com/p', '네이버 플레이스/지도'],
    ['https://m.blog.naver.com/a/1', '네이버 블로그/카페'],
    ['https://cafe.naver.com/a/1', '네이버 블로그/카페'],
    ['https://m.cafe.naver.com/imsanbu/76877899', '지역/커뮤니티'],
    ['https://cafe.daangn.com/samsong-mamkape', '지역/커뮤니티'],
    ['cafe.naver.com/ca-fe/cafes/10094499/articles/76877899', '지역/커뮤니티'],
    ['m.place.naver.com/restaurant/1', '네이버 플레이스/지도'],
    ['//m.blog.naver.com/post', '네이버 블로그/카페'],
    ['youtube.com', '유튜브'],
    ['https://youtu.be/id', '유튜브'],
    ['https://www.daangn.com/kr/nearby-stores/', '지역/커뮤니티'],
    ['https://m.dcinside.com/board/coffee', '지역/커뮤니티'],
    ['https://www.teamblind.com/kr/', '지역/커뮤니티'],
    ['https://korean.visitseoul.net/', '언론/공식홈페이지'],
    ['https://www.marieclairekorea.com/', '언론/공식홈페이지'],
    ['https://map.naver.com.example.com/', '기타'],
    ['https://example.com/?q=https://www.youtube.com/', '기타'],
    ['https://naver.me/GlRP9SpQ', '기타'],
    ['javascript:alert(1)', '기타'],
  ])('classifies %s as %s', (url, channel) => {
    expect(classifyCitation(url)).toBe(channel);
  });
});

describe('computeConsensusScore', () => {
  it('weights Jaccard scores by each pair product and leaves the input untouched', () => {
    const a = brand('a', 1);
    const b = brand('b', 2);
    const c = brand('c', 3);
    const models = [model('x', [b, a]), model('y', [a, c], { weight: 2 }), model('z', [a, b])];

    const metric = computeConsensusScore(models);

    expect(metric.score).toBeCloseTo((100 * 7) / 15);
    expect(metric.label).toBe('경쟁 혼전 시장');
    expect(metric.pairCount).toBe(3);
    expect(models[0].recommendations).toEqual([b, a]);
  });

  it('compares up to five unique ranks, ignoring zero weights and empty responses', () => {
    const firstFive = ['a', 'b', 'c', 'd', 'e'].map((id, index) => brand(id, index + 1));
    const result = computeConsensusScore([
      model('x', [brand('f', 6), ...firstFive, brand('d', 4)]),
      model('y', firstFive),
      model('z', [brand('g', 1)], { weight: 0 }),
      model('empty', []),
    ]);
    expect(result).toEqual({ score: 100, label: '절대강자 고착 시장', pairCount: 1 });
  });

  it('distinguishes no overlap from no comparison', () => {
    const a = model('x', [brand('a', 1)]);
    expect(computeConsensusScore([a, model('y', [brand('b', 1)])])).toEqual({
      score: 0,
      label: '진입 기회 높음',
      pairCount: 1,
    });
    expect(computeConsensusScore([a])).toEqual({ score: null, label: null, pairCount: 0 });
  });
});

describe('computeChannelHHI', () => {
  it('uses occurrence counts, defaults to one, and retains the other channel', () => {
    const metric = computeChannelHHI([
      citation('https://map.naver.com/p', 6),
      citation('https://place.naver.com/a'),
      citation('https://youtu.be/1', 2),
      citation('https://unclassified.example/1'),
    ]);
    expect(metric).toEqual({
      score: 5400,
      label: '단일 채널 집중형',
      channels: [
        { channel: '네이버 플레이스/지도', count: 7, share: 0.7 },
        { channel: '유튜브', count: 2, share: 0.2 },
        { channel: '기타', count: 1, share: 0.1 },
      ],
      total: 10,
    });
  });

  it('identifies a balanced split and handles no observations', () => {
    const first = citation('https://map.naver.com/p');
    const second = citation('https://youtu.be/1');
    expect(computeChannelHHI([first, second])).toMatchObject({ score: 5000, label: '다채널 분산형' });
    expect(computeChannelHHI([citation('https://youtu.be/1', 0)])).toEqual({
      score: null,
      label: null,
      channels: [],
      total: 0,
    });
  });
});

describe('computeModelGapROI', () => {
  it('부분 공개된 응답에서 보이지 않는 매장을 0%로 단정하지 않는다', () => {
    const a = brand('a', 1);
    const b = brand('b', 2);
    const sample = market([model('claude', [a], { partial: true })], [a, b]);
    expect(computeModelGapROI(sample, b).priorities).toEqual([]);
  });
  it('prioritizes the weighted rate gap, using full rates and a default runner-up', () => {
    const a = brand('a', 1);
    const b = brand('b', 2);
    const x = model('x', [a], {
      weight: 0.2,
      rates: [
        { ...a, mentions: 9, trials: 10 },
        { ...b, mentions: 1, trials: 10 },
      ],
    });
    const y = model(
      'y',
      [
        { ...a, mentions: 6, trials: 10 },
        { ...b, mentions: 2, trials: 10 },
      ],
      {
        weight: 0.7,
      },
    );
    const missingRate = model('missing', [a], { weight: 0.1, rates: [a] });
    const zeroTrials = model('zero', [a, b], {
      weight: 0.1,
      rates: [a, { ...b, mentions: 0, trials: 0 }],
    });
    const metric = computeModelGapROI(market([x, y, missingRate, zeroTrials], [b, a]));

    expect(metric.leader).toBe(a);
    expect(metric.target).toBe(b);
    expect(metric.priorities.map(({ modelId }) => modelId)).toEqual(['y', 'x']);
    expect(metric.priorities[0].roi).toBeCloseTo(0.28);
    expect(metric.priorities[1].targetRate).toBe(0.1);
  });

  it('resolves a model recommendation by name and does not substitute an unknown target', () => {
    const a = brand('a', 1);
    const b = brand('b', 4, { name: '포어플랜' });
    const example = market([model('x', [a, b]), model('y', [a])], [a]);

    expect(computeModelGapROI(example, '  포어플랜  ').target).toBe(b);
    expect(computeModelGapROI(example, '포어플랜').priorities[0]).toMatchObject({
      modelId: 'y',
      leaderRate: 1,
      targetRate: 0,
      gap: 1,
      roi: 1,
    });
    expect(computeModelGapROI(example, '등록되지 않음')).toEqual({
      leader: a,
      target: null,
      priorities: [],
    });
  });
});

describe('bestRiser', () => {
  it('takes the biggest gain and breaks a tie by current rank', () => {
    const a = brand('a', 1, { previousRank: 3 });
    const b = brand('b', 2, { previousRank: 4 });
    expect(bestRiser(market([], [b, brand('new', 3), a]))).toEqual({ brand: a, positions: 2 });
    expect(bestRiser(market([], [brand('new', 1), brand('fall', 2, { previousRank: 1 })]))).toBeNull();
  });
});

describe('generatePrescription', () => {
  const a = brand('a', 1);
  const b = brand('b', 2);
  const c = brand('c', 3);
  const firstBlog = 'https://blog.naver.com/x/1';
  const secondBlog = 'https://blog.naver.com/y/1';
  const video = 'https://youtu.be/id';
  const place = 'https://map.naver.com/p';

  it('같은 AI의 앞선 답변만 URL을 포함하면 시장 표본으로 표시한다', () => {
    const data = model('x', [a], {
      citations: [citation(firstBlog)],
      recommendationCitations: [],
    });
    const result = generatePrescription(market([data], [a, b, c]), '신규');
    expect(result.benchmarks[0]).toMatchObject({ sourceScope: 'market', urls: [firstBlog] });
  });

  it('여러 응답을 모은 출처 중 매장 추천과 같은 답변의 근거만 사용한다', () => {
    const source = model('x', [a, b, c], {
      citations: [citation(firstBlog), citation(video, 7)],
      recommendationCitations: [citation(firstBlog)],
    });
    const result = generatePrescription(market([source], [a, b, c]), '신규');
    expect(result.commonChannels).toEqual(['네이버 블로그/카페']);
    expect(result.benchmarks[0].urls).toEqual([firstBlog]);
  });

  it('provides citations from shared model channels before one-model channels', () => {
    const rankings = [a, b, c];
    const models = [
      model('x', [a, b], { citations: [citation(firstBlog, 2), citation(video, 9)] }),
      model('y', [a, c], { citations: [citation(secondBlog), citation(place)] }),
    ];
    const result = generatePrescription(market(models, rankings), '새 가게');

    expect(result.registered).toBe(false);
    expect(result.actions).toHaveLength(4);
    expect(result.benchmarks).toHaveLength(3);
    expect(result.commonChannels).toEqual(['네이버 블로그/카페']);
    expect(result.actions[0].detail).toContain('성수에서 가볼 만한 카페는?');
    expect(result.actions[0].urls).toEqual([firstBlog]);
    expect(result.benchmarks[0]).toMatchObject({
      brand: a,
      models: ['x', 'y'],
      channels: ['네이버 블로그/카페'],
      urls: [firstBlog],
    });
    expect(result.benchmarks[0].note).toContain('개별 매장을 직접 인용했는지는 확인할 수 없습니다');
    expect(result.benchmarks[1].urls).toEqual([firstBlog]);
    expect(result.benchmarks[2].urls).toEqual([secondBlog]);
  });

  it('does not derive a shared benchmark channel from the market fallback', () => {
    const rankings = [a, b, c];
    const models = [
      model('x', [a], { citations: [citation(firstBlog)] }),
      model('y', [b], { citations: [citation(secondBlog)] }),
      model('z', [c]),
    ];
    const result = generatePrescription(market(models, rankings), '새 가게');

    expect(result.commonChannels).toEqual([]);
    expect(result.actions[0].detail).toContain('공통으로 확인된 인용 채널이 없어');
    expect(result.benchmarks[2]).toMatchObject({ channels: ['네이버 블로그/카페'] });
    expect(result.benchmarks[2].note).toContain('시장 전체');
  });

  it('uses market examples and says when any real URL is missing', () => {
    const source = market([model('z', [a], { citations: [citation(place)] })], [a, b]);
    const populated = generatePrescription(source, '새 가게');
    expect(populated.benchmarks[1]).toMatchObject({ brand: b, models: [], urls: [place] });
    expect(populated.benchmarks[1].note).toContain('시장 전체');

    source.models[0].citations = [];
    const empty = generatePrescription(source, '새 가게');
    expect(empty.actions).toHaveLength(3);
    expect(empty.benchmarks[0].urls).toEqual([]);
    expect(empty.benchmarks[0].note).toContain('확인 가능한 인용 URL이 없어');
  });

  it('recognizes a shop outside the overall list and avoids naming a zero-gap priority', () => {
    const result = generatePrescription(market([model('x', [a, b])], [a]), b.name);

    expect(result.registered).toBe(true);
    expect(result.benchmarks).toEqual([]);
    expect(result.actions[0].title).toBe('현재 추천 순위 점검');
    expect(result.actions[0].detail).toContain('이번 주 ‘b’을 언급한 모델은 x');
  });
});
