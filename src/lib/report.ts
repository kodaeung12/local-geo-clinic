import type { Brand, Market } from './types';
import type { Prescription } from './analytics';
import { sitePath } from './site';

export type Option = Pick<Market, 'id' | 'region' | 'category' | 'question'>;
export const edition = (week: string) => week.replaceAll('-', '. ');
export const percent = (fraction: number) =>
  (fraction * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '%';
export const rate = (brand: Brand) =>
  brand.trials ? percent(brand.mentions / brand.trials) : '집계 없음';
export function defaultShop(market: Market) {
  const ranking = [...market.ranking].sort((a, b) => a.rank - b.rank);
  const preferred =
    ranking.find((brand) => brand.rank === 3) ?? ranking.find((brand) => brand.rank === 2);
  return (preferred ?? ranking[0]).name;
}

export function cleanName(value?: string) {
  const name = (value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/gu, ' ')
    .replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(name).slice(0, 60).join('').trimEnd();
}

export function reportUrl(id: string, shop: string) {
  const params = new URLSearchParams({ market: id });
  const name = cleanName(shop);
  if (name) params.set('shop', name);
  return `/?${params.toString()}` as const;
}

export const missingReportTitle = '진단서를 찾을 수 없습니다';

export function reportMetadata(market: Market, shop: string) {
  return {
    title: `${shop} AI 손님 진단서 | ${market.region} ${market.category} · 로컬 GEO 클리닉`,
    description: `“${market.question}”에 대한 AI ${market.models.length}곳의 추천 순서와 인용 출처, 매장별 실천 항목을 확인하세요. ${market.week} 측정.`,
  };
}

function markdownWebUrl(value: string, allowReportPath = false) {
  const relative = allowReportPath && (value.startsWith('/?') || value.startsWith(sitePath('/?')));
  let url: URL;
  try {
    url = new URL(value, relative ? 'https://report.invalid' : undefined);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;

  const href = relative ? url.pathname + url.search + url.hash : url.href;
  return href.replace(/[()<>]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase());
}

export function makeMarkdown(market: Market, rx: Prescription, done: number[], link: string) {
  const escape = (s: string) =>
    s.replace(/([\\`*_{}[\]()#+!<>|&~])/g, '\\$1').replace(/\r\n?|[\n\u2028\u2029]/g, ' ');
  const lines = [
    '# ' + escape(rx.shopName) + ' · AI 손님 진단서',
    escape(market.region) + ' · ' + escape(market.category) + ' · ' + market.week + ' 측정',
    '질문 “' + escape(market.question) + '”',
    '',
    market.source === 'public'
      ? 'GenRank 공개 표본 · 종합 순위는 최근 4주, AI별 관측은 이번 주 기준입니다.'
      : 'GenRank API · 최근 ' + market.periodWeeks + '주 언급률 순입니다.',
    '',
    '## 실행 처방전',
  ];
  const appendCitations = (urls: string[]) => {
    for (const url of urls) {
      const href = markdownWebUrl(url);
      if (href) lines.push('  - <' + href + '>');
    }
  };
  rx.actions.forEach((action, i) => {
    lines.push(
      '- [' + (done.includes(i) ? 'x' : ' ') + '] **' + escape(action.title) + '**  ',
      '  ' + escape(action.detail),
    );
    appendCitations(action.urls);
  });
  if (rx.benchmarks.length) {
    lines.push(
      '',
      '## Top 3 벤치마크 공략표',
      '링크는 AI 답변 단위의 출처이며 매장별 직접 인용 여부는 확인할 수 없습니다.',
    );
    for (const row of rx.benchmarks) {
      lines.push(
        '- ' + escape(row.brand.name) + ' · ' + (row.channels.join(', ') || '인용 미확인'),
        '  ' + escape(row.note),
      );
      appendCitations(row.urls);
    }
  }
  const reportLink = markdownWebUrl(link, true) ?? sitePath(reportUrl(market.id, rx.shopName));
  const sourceLink = markdownWebUrl(market.sourceUrl);
  const footer = [
    '[진단서 열기](' + reportLink + ')',
    sourceLink && '[GenRank.com](' + sourceLink + ')',
  ].filter(Boolean);
  return [...lines, '', footer.join(' · ')].join('\n');
}
