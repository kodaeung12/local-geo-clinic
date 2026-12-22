import { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Crown,
  Flame,
  ShieldCheck,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { classifyCitation, type Channel, type ChannelHHI } from '@/lib/analytics';
import { edition, percent, rate } from '@/lib/report';
import type { Brand, Market } from '@/lib/types';
import { ModelIcon } from './metrics';

const INITIAL_RANKS = 5;
const RANK_PAGE_SIZE = 10;

export function Evidence({ market }: { market: Market }) {
  return (
    <a className="evidence" href={market.sourceUrl} target="_blank" rel="noopener noreferrer">
      {edition(market.week)} · GenRank.com <ArrowUpRight size={14} />
    </a>
  );
}

function Change({ brand, previous }: { brand: Brand; previous: boolean }) {
  if (!previous)
    return (
      <span className="muted" aria-label="전주 비교 없음">
        –
      </span>
    );
  if (brand.previousRank === null)
    return (
      <span className="change new">
        <Sparkles />
        신규
      </span>
    );
  const diff = brand.previousRank - brand.rank;
  if (!diff)
    return (
      <span className="change flat">
        <ShieldCheck />
        수성
      </span>
    );
  return diff > 0 ? (
    <span className="change up" title={'급상승 · 지난주 ' + brand.previousRank + '위'}>
      <Flame />
      <span className="sr-only">급상승</span>+{diff}
    </span>
  ) : (
    <span className="change down" title={'하락 · 지난주 ' + brand.previousRank + '위'}>
      <TrendingDown />
      <span className="sr-only">하락</span>
      {diff}
    </span>
  );
}

export function Comparison({
  market,
  shop,
  pick,
}: {
  market: Market;
  shop: string;
  pick: (shop: string) => void;
}) {
  const [compare, setCompare] = useState(false);
  const marketKey = market.id + ':' + market.week + ':' + market.source;
  const [pagination, setPagination] = useState({ marketKey, limit: INITIAL_RANKS });
  if (pagination.marketKey !== marketKey) setPagination({ marketKey, limit: INITIAL_RANKS });
  const totalRanks = market.ranking.length;
  const rankLimit = pagination.marketKey === marketKey ? pagination.limit : INITIAL_RANKS;
  const showMoreRanks = rankLimit < totalRanks;
  const collapseRanks = rankLimit > INITIAL_RANKS;
  const nextRanks = Math.min(RANK_PAGE_SIZE, totalRanks - rankLimit);
  const isPublic = market.source === 'public';
  const previous = market.ranking.some((row) => row.previousRank !== null);
  const matching = (id: string) =>
    market.models.filter((m) => m.recommendations.some((b) => b.id === id));
  const mentioned = market.models.filter((model) => model.recommendations.some((b) => b.name === shop));
  return (
    <section className="panel board" id="rankings">
      <div className="section-top">
        <h2>AI 추천 순위</h2>
        <div className="segment" role="group" aria-label="추천 순위 보기">
          <button aria-pressed={!compare} onClick={() => setCompare(false)}>
            종합 순위
          </button>
          <button aria-pressed={compare} onClick={() => setCompare(true)}>
            AI별 비교
          </button>
        </div>
      </div>
      {!compare ? (
        <>
          <div className="selection-summary">
            <span>
              <b>{shop}</b> · 이번 주{' '}
              {mentioned.length
                ? 'AI ' + mentioned.length + '곳에서 추천 확인'
                : '수록된 답변에서 미확인'}
            </span>
            <a href="#prescription">
              처방전 보기 <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="rank-table">
            <table>
              <caption className="sr-only">
                최근 {market.periodWeeks}주 종합 순위 및 이번 주 추천 AI
              </caption>
              <thead>
                <tr>
                  <th>순위</th>
                  <th>매장명</th>
                  <th>언급률</th>
                  <th>추천 AI</th>
                  <th>전주 대비</th>
                </tr>
              </thead>
              <tbody id="overall-rank-rows">
                {market.ranking.slice(0, rankLimit).map((brand) => {
                  const selected = shop === brand.name;
                  const models = matching(brand.id);
                  return (
                    <tr key={brand.id} className={selected ? 'selected' : ''}>
                      <td>
                        <span className={'rank-number n' + brand.rank}>
                          {brand.rank === 1 && <Crown size={13} fill="currentColor" />}
                          {brand.rank}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="pick"
                          title={brand.name + ' 진단하기'}
                          onClick={() => pick(brand.name)}
                        >
                          {brand.name}
                        </button>
                        {selected && <span className="chosen">선택</span>}
                        <small className="mobile-models">
                          {models.map((m) => m.name).join(' · ') || '이번 주 미확인'}
                        </small>
                      </td>
                      <td>
                        <div className="rate" title={brand.mentions + ' / ' + brand.trials + '건'}>
                          <span className="bar">
                            <i
                              style={{
                                width: brand.trials ? percent(brand.mentions / brand.trials) : '0%',
                              }}
                            />
                          </span>
                          {rate(brand)}
                        </div>
                      </td>
                      <td>
                        <div className="model-stack">
                          {models.slice(0, 4).map((m) => (
                            <ModelIcon name={m.name} modelId={m.id} key={m.id} size={20} />
                          ))}
                          {models.length > 4 && <small>+{models.length - 4}</small>}
                          {!models.length && <span className="muted">–</span>}
                        </div>
                      </td>
                      <td>
                        <Change brand={brand} previous={previous} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalRanks > INITIAL_RANKS && (
            <div className="flex gap-1">
              <button
                className="expand"
                type="button"
                aria-controls="overall-rank-rows"
                aria-expanded={collapseRanks}
                onClick={() =>
                  setPagination({
                    marketKey,
                    limit: showMoreRanks ? rankLimit + nextRanks : INITIAL_RANKS,
                  })
                }
              >
                {showMoreRanks
                  ? rankLimit === INITIAL_RANKS && nextRanks === totalRanks - INITIAL_RANKS
                    ? '전체 ' + totalRanks + '곳 보기'
                    : nextRanks + '곳 더 보기 (' + rankLimit + '/' + totalRanks + ')'
                  : '순위 접기'}
                {showMoreRanks ? <ChevronDown /> : <ChevronUp />}
              </button>
              {showMoreRanks && collapseRanks && (
                <button
                  className="expand"
                  type="button"
                  aria-controls="overall-rank-rows"
                  aria-expanded={true}
                  onClick={() => setPagination({ marketKey, limit: INITIAL_RANKS })}
                >
                  순위 접기 <ChevronUp />
                </button>
              )}
            </div>
          )}
          <p className="caption">
            {isPublic
              ? '최근 ' + market.periodWeeks + '주 GenRank 종합 순위와 언급률'
              : `활성 AI의 최근 ${market.periodWeeks}주 언급률 순입니다. 언급률이 같으면 평균 추천 순서와 매장명으로 순위를 정합니다.`}{' '}
            · 추천 AI는 이번 주 답변 기준입니다. 매장명을 눌러 진단할 수 있어요.
          </p>
        </>
      ) : (
        <>
          <p className="caption compare-help">
            “{market.question}”에 답한 AI별 상위 5곳입니다.{' '}
            {isPublic
              ? 'AI마다 공개된 답변이 1건이라 언급률은 횟수로 표시합니다. 전주 AI별 기록은 공개 표본에 없습니다.'
              : `이번 주 답변에서 추천된 순서로 표시합니다. 언급률은 최근 ${market.periodWeeks}주 집계이며, 순위 변화는 지난주 답변과 비교합니다.`}
          </p>
          <div className="model-columns">
            {market.models.map((model) => (
              <article className="model-box" key={model.id}>
                <h3>
                  <ModelIcon name={model.name} modelId={model.id} />
                  {model.name}
                  <small>가중치 {percent(model.weight)}</small>
                </h3>
                <ol>
                  {model.recommendations.slice(0, 5).map((brand) => (
                    <li key={brand.id} className={shop === brand.name ? 'blue-text' : ''}>
                      <span>{brand.rank}</span>
                      <button onClick={() => pick(brand.name)} className="pick">
                        {brand.name}
                      </button>
                      <span title={'언급률 ' + rate(brand)}>
                        {isPublic ? brand.mentions + '/' + brand.trials + '건' : rate(brand)}
                      </span>
                      {!isPublic && <Change brand={brand} previous={model.hasPrevious} />}
                    </li>
                  ))}
                </ol>
                {!model.recommendations.length && <p className="caption">이번 주 추천 기록 없음</p>}
              </article>
            ))}
          </div>
        </>
      )}
      <Evidence market={market} />
    </section>
  );
}

const palette = ['#2863EE', '#0CB393', '#87B3FB', '#F7B350', '#9D8EEA', '#A5B0C2'];
export function Sources({ market, hhi }: { market: Market; hhi: ChannelHHI }) {
  const [channel, setChannel] = useState<Channel | null>(null);
  const [expanded, setExpanded] = useState(false);
  const refs = market.models
    .flatMap((m) => m.citations.map((c) => ({ ...c, model: m.name })))
    .filter((c) => !channel || classifyCitation(c.url) === channel)
    .sort((a, b) => (b.count ?? 1) - (a.count ?? 1));
  const sections = hhi.channels.map((item, i) => ({
    ...item,
    color: palette[i],
    offset: hhi.channels.slice(0, i).reduce((n, c) => n + c.share * 100, 0),
  }));
  const total = sections.find((row) => row.channel === channel)?.count ?? hhi.total;
  return (
    <section className="panel sources" id="sources">
      <div className="section-top">
        <h2>인용 출처 분석</h2>
        <span className="small-label">이번 주</span>
      </div>
      {hhi.total > 0 ? (
        <>
          <div className="chart flex items-center">
            <div className="donut">
              <svg
                viewBox="0 0 120 120"
                role="img"
                aria-label={'인용 출처 ' + hhi.total + '건의 채널별 비중'}
              >
                {sections.map((item) => (
                  <circle
                    key={item.channel}
                    cx="60"
                    cy="60"
                    r="50"
                    pathLength="100"
                    fill="none"
                    strokeWidth="16"
                    stroke={item.color}
                    opacity={!channel || item.channel === channel ? 1 : 0.18}
                    strokeDasharray={
                      Math.max(item.share * 100 - (sections.length > 1 ? 0.45 : 0), 0.06) + ' 100'
                    }
                    strokeDashoffset={-item.offset}
                    transform="rotate(-90 60 60)"
                  />
                ))}
              </svg>
              <span>
                {channel ? '선택 채널' : '총 인용'}
                <b>
                  {total}
                  <small>건</small>
                </b>
              </span>
            </div>
            <div className="legend">
              {sections.map((item) => (
                <button
                  type="button"
                  key={item.channel}
                  aria-pressed={item.channel === channel}
                  onClick={() => {
                    setExpanded(false);
                    setChannel(channel === item.channel ? null : item.channel);
                  }}
                >
                  <i style={{ background: item.color }} />
                  <span>{item.channel}</span>
                  <b>{percent(item.share)}</b>
                </button>
              ))}
            </div>
          </div>
          <div className="ref-heading">
            <h3>{channel || '주요 인용 링크'}</h3>
            {channel && (
              <button
                className="blue-text"
                onClick={() => {
                  setChannel(null);
                  setExpanded(false);
                }}
              >
                필터 해제
              </button>
            )}
          </div>
          <div className="refs">
            {refs.slice(0, expanded ? undefined : 3).map((item, i) => (
              <a href={item.url} rel="noopener noreferrer" target="_blank" key={item.url + i}>
                <span className="min-w-0">
                  <strong>{item.title}</strong>
                  <small>
                    {item.domain} · {item.model}
                  </small>
                </span>
                <ArrowUpRight size={17} />
              </a>
            ))}
          </div>
          {refs.length > 3 && (
            <button
              className="expand"
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? '링크 접기' : '인용 링크 ' + refs.length + '개 보기'}
              {expanded ? <ChevronUp /> : <ChevronDown />}
            </button>
          )}
          <p className="caption">
            {market.source === 'public'
              ? '공개된 도메인별 인용 건수와 대표 링크 표본입니다.'
              : '응답별로 중복 URL을 한 번만 셉니다.'}{' '}
            채널을 누르면 해당 링크만 볼 수 있어요.
          </p>
        </>
      ) : (
        <p className="caption">이번 응답에는 확인 가능한 출처 링크가 없습니다.</p>
      )}
      <Evidence market={market} />
    </section>
  );
}
