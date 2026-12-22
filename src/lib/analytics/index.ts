import type { Brand, Citation, Market, ModelRow } from '../types';

export type Channel =
  | '네이버 플레이스/지도'
  | '네이버 블로그/카페'
  | '유튜브'
  | '지역/커뮤니티'
  | '언론/공식홈페이지'
  | '기타';

type ConsensusLabel = '절대강자 고착 시장' | '경쟁 혼전 시장' | '진입 기회 높음';
type ChannelHHILabel = '단일 채널 집중형' | '다채널 분산형';

export interface ConsensusScore {
  score: number | null;
  label: ConsensusLabel | null;
  pairCount: number;
}

interface ChannelShare {
  channel: Channel;
  count: number;
  share: number;
}

export interface ChannelHHI {
  score: number | null;
  label: ChannelHHILabel | null;
  channels: ChannelShare[];
  total: number;
}

interface ModelGap {
  modelId: string;
  modelName: string;
  weight: number;
  leaderRate: number;
  targetRate: number;
  gap: number;
  roi: number;
}

export interface ModelGapROI {
  leader: Brand | null;
  target: Brand | null;
  priorities: ModelGap[];
}

interface Action {
  title: string;
  detail: string;
  urls: string[];
}

interface Benchmark {
  brand: Brand;
  models: string[];
  sourceScope: 'answer' | 'market' | 'none';
  channels: Channel[];
  urls: string[];
  note: string;
}

export interface Prescription {
  shopName: string;
  registered: boolean;
  actions: Action[];
  benchmarks: Benchmark[];
  commonChannels: Channel[];
}

const NAVER_PLACE = ['map.naver.com', 'place.naver.com', 'booking.naver.com'];
const NAVER_COMMUNITY = ['blog.naver.com', 'cafe.naver.com', 'post.naver.com'];
const COMMUNITY = [
  'daangn.com',
  'karrotmarket.com',
  'karrot.com',
  'teamblind.com',
  'dcinside.com',
  'momscafe.net',
  'momsdiary.co.kr',
  'moms-club.co.kr',
  'ppomppu.co.kr',
  'clien.net',
  'fmkorea.com',
  'theqoo.net',
  'instiz.net',
  'ruliweb.com',
  '78m.co.kr',
  '82cook.com',
];
const PRESS_OR_OFFICIAL = [
  'news.naver.com',
  'news.daum.net',
  'yna.co.kr',
  'yonhapnewstv.co.kr',
  'kbs.co.kr',
  'imbc.com',
  'mbc.co.kr',
  'sbs.co.kr',
  'ytn.co.kr',
  'jtbc.co.kr',
  'newsis.com',
  'news1.kr',
  'chosun.com',
  'joongang.co.kr',
  'donga.com',
  'hani.co.kr',
  'khan.co.kr',
  'mk.co.kr',
  'hankyung.com',
  'edaily.co.kr',
  'sedaily.com',
  'kmib.co.kr',
  'segye.com',
  'hankookilbo.com',
  'heraldcorp.com',
  'koreatimes.co.kr',
  'koreaherald.com',
  'sisain.co.kr',
  'marieclairekorea.com',
  'tourtoctoc.com',
  'korea.kr',
  'visitkorea.or.kr',
  'visitseoul.net',
  'esquirekorea.co.kr',
  'eyesmag.com',
  'perception.kr',
  'dayer.co.kr',
  'seedthebeauty.com',
  'alleymag.com',
  'starbucks.co.kr',
  'paikdabang.com',
  'mega-mgccoffee.com',
  'composecoffee.com',
  'ediya.com',
  'twosome.co.kr',
  'hollys.co.kr',
  'bluebottlecoffee.com',
];

function webUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}

function matchesDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function citationUrl(value: string): URL | null {
  const link = value.trim();
  if (link.startsWith('//')) return webUrl(`https:${link}`);
  if (/^[a-z0-9.-]+\.[a-z]{2,}\.?(?::\d+)?(?:[/?#]|$)/i.test(link)) {
    return webUrl(`https://${link}`);
  }
  return webUrl(link);
}

function isNaverParentCafe(url: URL, host: string): boolean {
  if (!matchesDomain(host, ['cafe.naver.com'])) return false;
  const path = url.pathname.toLowerCase();
  return (
    /^\/imsanbu(?:\/|$)/.test(path) ||
    /^\/ca-fe\/cafes\/10094499(?:\/|$)/.test(path) ||
    url.searchParams.get('clubid') === '10094499'
  );
}

export function classifyCitation(url: string): Channel {
  const parsed = citationUrl(url);
  if (!parsed) return '기타';
  const host = parsed.hostname.replace(/\.$/, '');
  if (matchesDomain(host, NAVER_PLACE)) return '네이버 플레이스/지도';
  if (isNaverParentCafe(parsed, host)) return '지역/커뮤니티';
  if (matchesDomain(host, NAVER_COMMUNITY)) return '네이버 블로그/카페';
  if (matchesDomain(host, ['youtube.com', 'youtu.be'])) return '유튜브';
  if (matchesDomain(host, COMMUNITY)) return '지역/커뮤니티';
  if (matchesDomain(host, PRESS_OR_OFFICIAL) || host.endsWith('.go.kr')) return '언론/공식홈페이지';
  return '기타';
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function byRank(first: Brand, second: Brand): number {
  return first.rank - second.rank;
}

function topIds(recommendations: readonly Brand[]): Set<string> {
  const ids = [...recommendations].sort(byRank).map(({ id }) => id);
  return new Set([...new Set(ids)].slice(0, 5));
}

export function computeConsensusScore(models: readonly ModelRow[]): ConsensusScore {
  const relevant = models
    .filter(({ weight }) => positive(weight))
    .map(({ recommendations, weight }) => ({ ids: topIds(recommendations), weight }))
    .filter(({ ids }) => ids.size > 0);
  let weightedScore = 0;
  let weightSum = 0;
  let pairCount = 0;

  for (const [index, first] of relevant.entries()) {
    for (const second of relevant.slice(index + 1)) {
      const common = [...first.ids].filter((id) => second.ids.has(id)).length;
      const union = first.ids.size + second.ids.size - common;
      const weight = first.weight * second.weight;
      weightedScore += (common / union) * weight;
      weightSum += weight;
      pairCount += 1;
    }
  }

  if (!positive(weightSum)) return { score: null, label: null, pairCount: 0 };
  const score = (weightedScore / weightSum) * 100;
  const label = score >= 70 ? '절대강자 고착 시장' : score >= 40 ? '경쟁 혼전 시장' : '진입 기회 높음';
  return { score, label, pairCount };
}

function citationCount({ count = 1 }: Citation): number {
  return positive(count) ? count : 0;
}

export function computeChannelHHI(citations: readonly Citation[]): ChannelHHI {
  const counts = new Map<Channel, number>();
  let total = 0;
  for (const citation of citations) {
    const count = citationCount(citation);
    if (!count) continue;
    const channel = classifyCitation(citation.url);
    counts.set(channel, (counts.get(channel) ?? 0) + count);
    total += count;
  }

  if (!total) return { score: null, label: null, channels: [], total: 0 };
  const channels = [...counts.entries()]
    .map(([channel, count]) => ({ channel, count, share: count / total }))
    .sort(
      (first, second) => second.count - first.count || first.channel.localeCompare(second.channel, 'ko'),
    );
  const countSquares = channels.reduce((sum, { count }) => sum + count ** 2, 0);
  const score = (countSquares / total ** 2) * 10_000;
  const label = score > 5_000 ? '단일 채널 집중형' : '다채널 분산형';
  return { score, label, channels, total };
}

function normalized(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
}

function findBrand(ranking: readonly Brand[], nameOrId: string): Brand | undefined {
  const key = normalized(nameOrId);
  return ranking.find(({ id, name }) => normalized(id) === key || normalized(name) === key);
}

function findMeasuredBrand(market: Market, nameOrId: string): Brand | undefined {
  return (
    findBrand(market.ranking, nameOrId) ??
    findBrand(
      market.models.flatMap(({ recommendations }) => recommendations),
      nameOrId,
    )
  );
}

function mentionsRate(model: ModelRow, brandId: string): number | null {
  const rows = model.rates ?? model.recommendations;
  const row = rows.find(({ id }) => id === brandId);
  if (!row) {
    if (model.partial || model.rates || !rows.some(({ trials }) => positive(trials))) return null;
    return 0;
  }
  if (
    !positive(row.trials) ||
    !Number.isFinite(row.mentions) ||
    row.mentions < 0 ||
    row.mentions > row.trials
  ) {
    return null;
  }
  return row.mentions / row.trials;
}

export function computeModelGapROI(market: Market, target?: string | Brand): ModelGapROI {
  const ranking = [...market.ranking].sort(byRank);
  const leader = ranking[0] ?? null;
  const comparison =
    (typeof target === 'string' ? findMeasuredBrand(market, target) : (target ?? ranking[1])) ?? null;
  if (!leader || !comparison) return { leader, target: comparison, priorities: [] };

  const priorities: ModelGap[] = [];
  for (const model of market.models) {
    if (!positive(model.weight)) continue;
    const leaderRate = mentionsRate(model, leader.id);
    const targetRate = mentionsRate(model, comparison.id);
    if (leaderRate === null || targetRate === null) continue;
    const gap = leaderRate - targetRate;
    priorities.push({
      modelId: model.id,
      modelName: model.name,
      weight: model.weight,
      leaderRate,
      targetRate,
      gap,
      roi: gap * model.weight,
    });
  }
  priorities.sort((first, second) => second.roi - first.roi);
  return { leader, target: comparison, priorities };
}

export function bestRiser(market: Market): { brand: Brand; positions: number } | null {
  let best: { brand: Brand; positions: number } | null = null;
  for (const brand of [...market.ranking].sort(byRank)) {
    if (brand.previousRank === null) continue;
    const positions = brand.previousRank - brand.rank;
    if (positions > 0 && (best === null || positions > best.positions)) {
      best = { brand, positions };
    }
  }
  return best;
}

function validCitations(citations: readonly Citation[]): Citation[] {
  return citations.filter((citation) => citationCount(citation) > 0 && webUrl(citation.url));
}

function urlsForChannel(citations: readonly Citation[], channel: Channel): string[] {
  const counts = new Map<string, number>();
  for (const citation of citations) {
    if (classifyCitation(citation.url) !== channel) continue;
    counts.set(citation.url, (counts.get(citation.url) ?? 0) + citationCount(citation));
  }
  return [...counts.entries()].sort((first, second) => second[1] - first[1]).map(([url]) => url);
}

function benchmarkEvidence(market: Market, brand: Brand) {
  const models = market.models.filter(({ recommendations }) =>
    recommendations.some(({ id }) => id === brand.id),
  );
  const citationsByModel = models.map((model) =>
    validCitations(model.recommendationCitations ?? model.citations),
  );
  return { brand, models, citationsByModel, modelCitations: citationsByModel.flat() };
}

function benchmarkBrand(
  { brand, models, citationsByModel, modelCitations }: ReturnType<typeof benchmarkEvidence>,
  marketCitations: readonly Citation[],
  commonChannels: readonly Channel[],
): Benchmark {
  const citations = modelCitations.length ? modelCitations : marketCitations;
  const coverage = new Map<Channel, number>();
  for (const entries of citationsByModel) {
    for (const channel of new Set(entries.map(({ url }) => classifyCitation(url)))) {
      coverage.set(channel, (coverage.get(channel) ?? 0) + 1);
    }
  }

  const ranked = computeChannelHHI(citations).channels.sort(
    (first, second) =>
      (coverage.get(second.channel) ?? 0) - (coverage.get(first.channel) ?? 0) ||
      second.count - first.count,
  );
  const modelCommon = ranked.filter(
    ({ channel }) => channel !== '기타' && models.length > 1 && coverage.get(channel) === models.length,
  );
  const preferred = new Set([...commonChannels, ...modelCommon.map(({ channel }) => channel)]);
  const channels = (preferred.size ? [...preferred] : ranked.map(({ channel }) => channel)).slice(0, 2);
  const urls = channels.flatMap((channel) => urlsForChannel(citations, channel).slice(0, 1));
  let note = '이 시장에서 확인 가능한 인용 URL이 없어 매장 정보부터 정리하세요.';
  if (commonChannels.length) {
    note =
      '세 벤치마크 매장이 등장한 모델들의 공통 채널을 먼저 표시했습니다. URL은 이번 주 모델 응답에 포함된 인용 예시입니다.';
  } else if (modelCommon.length) {
    note =
      '이 브랜드가 등장한 모델들의 공통 채널입니다. URL은 해당 모델들의 이번 주 응답에 포함된 인용 예시입니다.';
  } else if (modelCitations.length) {
    note =
      '여러 모델에서 공통으로 확인된 채널이 없어 이 브랜드가 등장한 모델들의 이번 주 인용 채널을 표시했습니다.';
  } else if (marketCitations.length) {
    note = '이 브랜드가 등장한 응답에서 URL을 확인할 수 없어 시장 전체의 인용 예시를 표시했습니다.';
  }
  if (urls.length) note += ' 개별 매장을 직접 인용했는지는 확인할 수 없습니다.';

  return {
    brand,
    models: models.map(({ name }) => name),
    sourceScope: modelCitations.length ? 'answer' : marketCitations.length ? 'market' : 'none',
    channels,
    urls,
    note,
  };
}

function benchmarkSharedChannels(evidence: readonly ReturnType<typeof benchmarkEvidence>[]): Channel[] {
  if (evidence.length !== 3) return [];
  const observed = evidence.map(
    ({ modelCitations }) => new Set(modelCitations.map(({ url }) => classifyCitation(url))),
  );
  const models = new Set(evidence.flatMap((entry) => entry.models));
  const citations = [...models].flatMap((model) =>
    validCitations(model.recommendationCitations ?? model.citations),
  );
  return computeChannelHHI(citations)
    .channels.map(({ channel }) => channel)
    .filter((channel) => channel !== '기타' && observed.every((channels) => channels.has(channel)));
}

const CHANNEL_ACTIONS: Record<Channel, string> = {
  '네이버 플레이스/지도':
    '매장명·도로명 주소·영업시간을 확인하고 대표 사진, 가격이 보이는 메뉴나 서비스 안내, 예약 정보를 최신 상태로 맞추세요.',
  '네이버 블로그/카페':
    '동네 이름과 대표 메뉴나 서비스가 제목에 드러나는 안내 글에 가격, 찾아오는 길, 예약 방법을 적고 매장 정보 링크를 연결하세요.',
  유튜브:
    '매장 입구에서 주문이나 이용까지 보여주는 짧은 영상을 올리고 설명에 동네 이름, 가격, 영업시간과 매장 정보 링크를 넣으세요.',
  '지역/커뮤니티':
    '해당 커뮤니티의 홍보 규칙을 확인하고 매장 운영자임을 밝힌 뒤 위치, 가격대, 방문 전에 알아두면 좋은 정보를 공유하세요.',
  '언론/공식홈페이지':
    '공식 소개 페이지에 매장명, 주소, 영업시간, 대표 메뉴 또는 서비스 가격을 정리하고 지역 공식 목록의 매장 정보도 대조하세요.',
  기타: '예시 URL에서 방문 판단에 쓰이는 사실을 살핀 뒤 매장 소개에 위치, 가격, 운영시간과 이용 조건을 공개하세요.',
};

function percentage(value: number): string {
  return `${(value * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;
}

export function generatePrescription(market: Market, shopName: string): Prescription {
  const name = shopName.trim();
  const overall = findBrand(market.ranking, name);
  const brand = overall ?? findMeasuredBrand(market, name);
  const registered = Boolean(brand);
  const evidence = registered
    ? []
    : [...market.ranking]
        .sort(byRank)
        .slice(0, 3)
        .map((entry) => benchmarkEvidence(market, entry));
  const citations = validCitations(market.models.flatMap((model) => model.citations));
  const commonChannels = benchmarkSharedChannels(evidence);
  const benchmarks = evidence.map((entry) => benchmarkBrand(entry, citations, commonChannels));
  const profile = computeChannelHHI(citations);
  const [primary, secondary] = profile.channels;
  const location = `${market.region} ${market.category}`.trim();
  const question = `“${market.question}”`;
  const actions: Action[] = [];

  if (brand) {
    const { leader, priorities } = computeModelGapROI(market, brand);
    const priority = priorities.find(({ roi }) => roi > 0);
    const modelNames = market.models
      .filter(({ recommendations }) => recommendations.some(({ id }) => id === brand.id))
      .map(({ name }) => name);
    const evidenceModel = market.models.find((m) => m.id === priority?.modelId);
    const evidenceLinks = evidenceModel?.recommendationCitations ?? evidenceModel?.citations ?? [];
    const gapDetail =
      market.source === 'public'
        ? `이번 주 ${priority?.modelName}의 ${question} 답변 1건에서 ‘${leader?.name}’의 이름은 확인됐지만 ‘${name}’의 이름은 없었어요.`
        : `최근 ${market.periodWeeks}주 ${priority?.modelName}에서 ${question}에 대한 언급률은 ‘${leader?.name}’ ${percentage(priority?.leaderRate ?? 0)}, ‘${name}’ ${percentage(priority?.targetRate ?? 0)}입니다.`;
    const existingPlacement = overall
      ? `${location} 종합 순위에서 ‘${name}’의 순위는 ${overall.rank}위입니다.`
      : `이번 주 ‘${name}’을 언급한 모델은 ${modelNames.join(', ')}입니다.`;
    actions.push({
      title: priority ? `${priority.modelName}에서 우선 점검` : '현재 추천 순위 점검',
      detail: priority
        ? `${gapDetail} ${evidenceLinks.length ? '아래 출처에서 방문 정보가 어떻게 소개되는지 확인하고, ' : ''}매장 소개에 위치와 가격, 이용 조건을 적어 주세요.`
        : `${existingPlacement} ${question}에 대한 응답에서 매장명, 위치, 영업시간이 현재 정보와 일치하는지 확인하세요.`,
      urls: validCitations(evidenceLinks)
        .slice(0, 2)
        .map((c) => c.url),
    });
  } else {
    const [sharedChannel] = commonChannels;
    const sharedUrl = sharedChannel ? benchmarks[0].urls.slice(0, 1) : [];
    const benchmarkDetail = sharedChannel
      ? ` 종합 상위 세 매장이 등장한 모델의 공통 인용 채널인 ${sharedChannel}에서도 같은 정보를 확인할 수 있게 하세요.`
      : benchmarks.length === 3
        ? ' 상위 세 매장에 공통으로 확인된 인용 채널이 없어 표에 나온 매장별 채널을 참고하세요.'
        : '';
    actions.push({
      title: '매장 정보부터 등록',
      detail: `${question}에 답할 때 ‘${name}’의 방문 정보를 확인할 수 있도록 공개 매장 정보에 정확한 주소, 영업시간, 대표 메뉴나 서비스의 가격, 예약 방법을 한곳에 정리하세요.${benchmarkDetail}`,
      urls: sharedUrl,
    });
  }

  if (primary) {
    actions.push({
      title:
        primary.channel === '기타'
          ? '인용 출처에서 방문 정보 확인'
          : `${primary.channel}에서 매장 정보 보강`,
      detail: `유효한 시장 인용 중 ${primary.count}건(${percentage(primary.share)})이 이 채널에 속합니다. ${CHANNEL_ACTIONS[primary.channel]}`,
      urls: urlsForChannel(citations, primary.channel).slice(0, 2),
    });
  }
  if (secondary) {
    actions.push({
      title:
        secondary.channel === '기타'
          ? '다른 인용 출처에서 방문 정보 확인'
          : `${secondary.channel}에서 매장 정보 대조`,
      detail: `이 채널은 유효한 시장 인용 중 ${secondary.count}건(${percentage(secondary.share)})입니다. ${CHANNEL_ACTIONS[secondary.channel]}`,
      urls: urlsForChannel(citations, secondary.channel).slice(0, 2),
    });
  } else if (!primary) {
    actions.push({
      title: '매장 정보 확인 경로 확보',
      detail: `확인 가능한 인용 URL이 없어 채널 비중을 계산할 수 없습니다. ${name}의 매장 소개 URL을 확보하고 링크에서 운영시간과 가격을 바로 확인할 수 있게 하세요.`,
      urls: [],
    });
  }

  actions.push({
    title: '같은 질문으로 다음 주 재측정',
    detail: `다음 주 같은 모델에 ${question}을 다시 묻고 ‘${name}’의 모델별 언급 횟수와 총 응답 수를 기록하세요. 언급이 나온 답변의 인용 URL도 함께 적어 변경 전후를 비교하세요.`,
    urls: [],
  });

  return { shopName: name, registered, actions, benchmarks, commonChannels };
}
