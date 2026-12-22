import { describe, expect, it, vi } from 'vitest';
import snapshot from '../data/snapshot.json';
import { generatePrescription } from '../src/lib/analytics';
import {
  cleanName,
  defaultShop,
  edition,
  makeMarkdown,
  percent,
  rate,
  reportUrl,
} from '../src/lib/report';
import { getClinicReport, getReport, options, parseReportQuery } from '../src/lib/snapshot';
import { sitePath } from '../src/lib/site';
import { snapshotSchema, type Brand, type Market } from '../src/lib/types';

const ranking: Brand[] = ['첫째 카페', '둘째 카페', '셋째 카페'].map((name, index) => ({
  id: `cafe-${index + 1}`,
  name,
  rank: index + 1,
  previousRank: null,
  mentions: 3 - index,
  trials: 3,
}));
const citationUrl = 'https://blog.naver.com/cafe/42';
const market: Market = {
  id: 'seongsu-cafe',
  region: '서울 성동구',
  category: '카페',
  question: '성수 [카페]는 어디인가요?',
  sourceUrl: 'https://www.genrank.com/ko-kr/q/seongsu-cafe',
  week: '2026-12-20',
  source: 'public',
  periodWeeks: 4,
  ranking,
  models: [
    {
      id: 'model',
      name: '테스트 모델',
      weight: 1,
      hasPrevious: false,
      recommendations: ranking,
      citations: [{ url: citationUrl, domain: 'blog.naver.com', title: '카페 이용 안내' }],
    },
  ],
};

describe('보고서 표시 및 공유 주소', () => {
  it('올바르지 않은 자료 링크를 예외 없이 거부한다', () => {
    expect(snapshotSchema.safeParse({ markets: [{ ...market, sourceUrl: '잘못된 주소' }] }).success).toBe(
      false,
    );
    expect(
      snapshotSchema.safeParse({ markets: [{ ...market, sourceUrl: 'javascript:alert(1)' }] }).success,
    ).toBe(false);
  });
  it('측정일, 소수점 한 자리 언급률, 집계가 없는 경우를 각각 표시한다', () => {
    expect(edition(market.week)).toBe('2026. 12. 20');
    expect(percent(1 / 3)).toBe('33.3%');
    expect(rate(ranking[0])).toBe('100%');
    expect(rate({ ...ranking[0], mentions: 0 })).toBe('0%');
    expect(rate({ ...ranking[0], mentions: 0, trials: 0 })).toBe('집계 없음');
  });

  it.each([3, 2, 1])('종합 순위가 %i개면 가능한 순위 중 3위에 가장 가까운 매장을 고른다', (count) => {
    expect(defaultShop({ ...market, ranking: ranking.slice(0, count) })).toBe(ranking[count - 1].name);
  });

  it('배열 순서와 무관하게 종합 3위를 선택하며 입력 순서를 보존한다', () => {
    const unsorted = [ranking[2], ranking[0], ranking[1]];
    expect(defaultShop({ ...market, ranking: unsorted })).toBe(ranking[2].name);
    expect(unsorted.map((brand) => brand.rank)).toEqual([3, 1, 2]);
  });

  it('중간 순위가 비어도 실제 종합 3위를 선택한다', () => {
    const fourth = { ...ranking[1], rank: 4 };
    expect(defaultShop({ ...market, ranking: [ranking[0], ranking[2], fourth] })).toBe(ranking[2].name);
  });

  it('입력의 호환 문자를 정규화하고 연속 공백, 제어 문자, 길이를 제한한다', () => {
    expect(cleanName('  ＡＢＣ\u0000\t 한글\r\n카페\u0085 ')).toBe('ABC 한글 카페');
    expect(cleanName('가'.repeat(61))).toBe('가'.repeat(60));
    expect(cleanName()).toBe('');
  });

  it('이름의 예약 문자를 쿼리 값으로 인코딩하고 빈 이름을 생략한다', () => {
    const url = new URL(reportUrl(market.id, '  한글 카페 ＆ ＋ #?=  '), 'https://clinic.example');
    expect(url.pathname).toBe('/');
    expect([...url.searchParams]).toEqual([
      ['market', market.id],
      ['shop', '한글 카페 & + #?='],
    ]);
    expect(url.hash).toBe('');
    expect(reportUrl(market.id, '\n\t')).toBe('/?market=seongsu-cafe');
  });

  it('60글자 경계의 이모지를 공유 주소에서 복원한다', () => {
    const name = '가'.repeat(59) + '🍵 가';
    const url = new URL(reportUrl(market.id, name), 'https://clinic.example');
    expect(url.searchParams.get('shop')).toBe('가'.repeat(59) + '🍵');
    expect(cleanName('가'.repeat(59) + ' 나')).toBe('가'.repeat(59));
  });

  it('프로젝트 경로 아래의 홈, 정적 이미지, 마크다운 공유 주소를 만든다', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/local-geo-clinic');
    try {
      const shop = '새 카페';
      const share = sitePath(reportUrl(market.id, shop));
      const prescription = generatePrescription(market, shop);
      expect(sitePath('/')).toBe('/local-geo-clinic/');
      expect(sitePath('/report.png')).toBe('/local-geo-clinic/report.png');
      expect(share).toMatch(/^\/local-geo-clinic\/\?market=/);
      expect(makeMarkdown(market, prescription, [], share)).toContain(`[진단서 열기](${share})`);
      expect(makeMarkdown(market, prescription, [], 'mailto:clinic@example.com')).toContain(
        `[진단서 열기](${share})`,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('저장된 스냅샷으로 진단서 불러오기', () => {
  it('실데이터가 스키마를 통과하고 모든 주제에 종합 순위 기준 기본 매장이 있다', () => {
    const { markets } = snapshotSchema.parse(snapshot);
    const { id: firstId } = markets[0];
    expect(getReport({})?.market.id).toBe(firstId);
    expect(options).toEqual(
      markets.map(({ id, region, category, question }) => ({ id, region, category, question })),
    );

    for (const entry of markets) {
      const order = [...entry.ranking].sort((a, b) => a.rank - b.rank);
      const defaultBrand =
        order.find((brand) => brand.rank === 3) ?? order.find((brand) => brand.rank === 2) ?? order[0];
      const report = getReport({ market: entry.id });
      expect(report).toMatchObject({
        market: { id: entry.id, week: entry.week, ranking: order },
        shop: defaultBrand.name,
      });
      expect(generatePrescription(report!.market, report!.shop).registered).toBe(true);
    }
  });

  it('지역을 변경한 공유 주소로 정규화한 매장 이름을 복원한다', () => {
    const { markets } = snapshotSchema.parse(snapshot);
    const selected = markets.at(-1)!;
    const url = new URL(reportUrl(selected.id, '  Ａ 카페 &[본점]  '), 'https://clinic.example');
    expect(getReport(Object.fromEntries(url.searchParams))).toMatchObject({
      market: { id: selected.id },
      shop: 'A 카페 &[본점]',
    });
  });

  it('알 수 없는 단일 주제는 거절하고 중복 매개변수와 빈 이름이면 기본값을 사용한다', () => {
    const first = getReport({});
    expect(first).not.toBeNull();
    expect(getReport({ market: '../invalid-market' })).toBeNull();
    expect(getReport({ market: ['임의의 주제', '다른 주제'], shop: ['첫 이름', '둘째 이름'] })).toEqual(
      first,
    );
    expect(getReport({ shop: '  \u0000\n  ' })).toEqual(first);
  });

  it('정적 공유 주소에서 예시 표시, 인코딩 및 중복 쿼리를 서버와 같은 규칙으로 복원한다', () => {
    const first = getClinicReport({})!;
    const search = new URLSearchParams({ market: first.market.id, shop: first.shop, example: '1' });
    expect(getClinicReport(parseReportQuery('?' + search))).toMatchObject(first);
    search.append('example', '0');
    expect(getClinicReport(parseReportQuery('?' + search))?.isExample).toBe(false);
    search.set('shop', '예시와 다른 매장 & 🍵');
    expect(getClinicReport(parseReportQuery('?' + search))?.shop).toBe('예시와 다른 매장 & 🍵');
    expect(getClinicReport(parseReportQuery('?market=invalid&market=duplicate&shop=one&shop=two'))).toEqual(
      first,
    );
    expect(getClinicReport(parseReportQuery('?market=invalid'))).toBeNull();
  });

  it('유효하지 않은 스냅샷으로는 주제나 진단서를 제공하지 않는다', async () => {
    vi.resetModules();
    vi.doMock('../data/snapshot.json', () => ({ default: { markets: [{ ...market, ranking: [] }] } }));
    try {
      const invalid = await import('../src/lib/snapshot');
      expect(invalid.options).toEqual([]);
      expect(invalid.getReport({})).toBeNull();
      expect(invalid.getReport({ market: market.id })).toBeNull();
    } finally {
      vi.doUnmock('../data/snapshot.json');
      vi.resetModules();
    }
  });
});

describe('마크다운 내보내기', () => {
  it('본문 문자를 이스케이프하고 완료 상태, 벤치마크, 확인 가능한 출처를 포함한다', () => {
    const shop = '별* [카페]\n# 2호점 <맛집>';
    const prescription = generatePrescription(market, shop);
    const link = 'https://clinic.example' + reportUrl(market.id, shop);
    const markdown = makeMarkdown(market, prescription, [1], link);

    expect(markdown.startsWith('# 별\\* \\[카페\\] \\# 2호점 \\<맛집\\> · AI 손님 진단서\n')).toBe(true);
    expect(markdown).toContain('질문 “성수 \\[카페\\]는 어디인가요?”');
    expect(markdown).toContain('종합 순위는 최근 4주, AI별 관측은 이번 주 기준입니다.');
    expect(markdown.match(/^[-] \[[ x]\]/gm)).toEqual(['- [ ]', '- [x]', '- [ ]']);
    expect(markdown).toContain('## Top 3 벤치마크 공략표');
    expect(markdown).toContain('매장별 직접 인용 여부는 확인할 수 없습니다.');
    expect(markdown).toContain(`  - <${citationUrl}>`);
    expect(markdown).toContain(`[진단서 열기](${link}) · [GenRank.com](${market.sourceUrl})`);
  });

  it('API 측정 기간을 표시하며 등록 매장에서는 빈 벤치마크 섹션을 생략한다', () => {
    const apiMarket: Market = { ...market, source: 'api', periodWeeks: 6 };
    const shop = defaultShop(apiMarket);
    const markdown = makeMarkdown(
      apiMarket,
      generatePrescription(apiMarket, shop),
      [],
      reportUrl(apiMarket.id, shop),
    );
    expect(markdown).toContain('GenRank API · 최근 6주 언급률 순입니다.');
    expect(markdown).not.toContain('벤치마크 공략표');
    expect(markdown).not.toContain('- [x]');
  });

  it('시장 이름과 출처 URL의 문장 부호를 마크다운 문법과 구분한다', () => {
    const measured: Market = {
      ...market,
      region: '서울\n[성동구]',
      category: '<카페>',
      sourceUrl: 'https://www.genrank.com/ko-kr/q/cafe)',
    };
    const markdown = makeMarkdown(
      measured,
      generatePrescription(measured, '새 카페'),
      [],
      '/?market=seongsu-cafe',
    );
    expect(markdown.split('\n')[1]).toBe('서울 \\[성동구\\] · \\<카페\\> · 2026-12-20 측정');
    expect(markdown).toContain('[GenRank.com](https://www.genrank.com/ko-kr/q/cafe%29)');
  });

  it('웹 주소가 아닌 출처는 생략하고 공유 주소는 내부 주소로 복구한다', () => {
    const prescription = generatePrescription(market, '새 카페');
    prescription.actions[0].urls.push('ftp://example.com/article', 'https://reader@example.com/article');
    const markdown = makeMarkdown(market, prescription, [], 'mailto:clinic@example.com');
    expect(markdown).not.toContain('example.com');
    expect(markdown).toContain(`[진단서 열기](${reportUrl(market.id, prescription.shopName)})`);
  });
});
