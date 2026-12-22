import { siOpenai, siNaver, siClaude, siGooglegemini, siGoogle } from 'simple-icons';
import { CircleHelp, TrendingUp, ArrowUp, ChartNoAxesColumn } from 'lucide-react';
import type { ReactNode } from 'react';
import { bestRiser, computeConsensusScore, computeModelGapROI, type ChannelHHI } from '@/lib/analytics';
import type { Market } from '@/lib/types';
import { percent } from '@/lib/report';

export function ModelIcon({
  name,
  modelId,
  size = 21,
}: {
  name: string;
  modelId?: string;
  size?: number;
}) {
  const token = [name, modelId].join(' ').toLowerCase();
  const icon = /gpt|open[\s_-]*ai/.test(token)
    ? siOpenai
    : /네이버|naver|ai[\s_-]*(?:탭|브리핑)/.test(token)
      ? siNaver
      : /claude|anthropic/.test(token)
        ? siClaude
        : /gemini/.test(token)
          ? siGooglegemini
          : /google|구글|ai[\s_-]*(?:overviews?|개요)/.test(token)
            ? siGoogle
            : null;
  const fill = icon === siOpenai ? '#0d9c80' : icon === siGooglegemini ? '#527eef' : '#' + icon?.hex;
  return (
    <span
      className="ai-logo"
      style={{ width: size, height: size }}
      role="img"
      aria-label={name}
      title={name}
    >
      {icon ? (
        <svg width={icon === siNaver ? size * 0.76 : size} viewBox="0 0 24 24" fill={fill}>
          <path d={icon.path} />
        </svg>
      ) : (
        name[0]
      )}
    </span>
  );
}

function Meter({ value }: { value: number }) {
  const angle = -Math.PI + (Math.PI * value) / 100;
  return (
    <svg width="82" viewBox="0 0 88 60" aria-hidden>
      <path
        d="M9 46a35 35 0 0 1 70 0"
        stroke="#E3EBFD"
        strokeWidth="10"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M9 46a35 35 0 0 1 70 0"
        pathLength="100"
        strokeDasharray={value + ' 100'}
        stroke="#346AF9"
        strokeWidth="10"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d={`M44 46L${44 + Math.cos(angle) * 26} ${46 + Math.sin(angle) * 26}`}
        stroke="#1D3C76"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <circle cx="44" cy="46" r="6" fill="#1D3C76" />
      <circle cx="44" cy="46" r="2.3" fill="#fff" />
    </svg>
  );
}

function Metric({
  title,
  explain,
  graphic,
  children,
  info,
}: {
  title: string;
  explain: string;
  graphic: ReactNode;
  children: ReactNode;
  info: (title: string, detail: ReactNode) => void;
}) {
  return (
    <article className="panel metric">
      <button
        type="button"
        className="metric-title"
        onClick={() => info(title, explain)}
        aria-label={title + ' 설명'}
      >
        {title}
        <CircleHelp size={15} />
      </button>
      <div className="metric-inner">{children}</div>
      <div className="graphic" aria-hidden>
        {graphic}
      </div>
    </article>
  );
}

export function Metrics({
  market,
  shop,
  hhi,
  info,
}: {
  market: Market;
  shop: string;
  hhi: ChannelHHI;
  info: (title: string, detail: ReactNode) => void;
}) {
  const consensus = computeConsensusScore(market.models);
  const channel = hhi.channels[0];
  const gap = computeModelGapROI(market, shop);
  const priority = gap.priorities.find((item) => item.roi > 0);
  const riser = bestRiser(market);
  const publicData = market.source === 'public';
  const roi = priority ? Number((priority.roi * 100).toFixed(1)) : 0;
  return (
    <section className="metrics grid grid-cols-2 lg:grid-cols-4" aria-label="주요 진단 지표">
      <Metric
        title="AI 합의도 지수"
        info={info}
        explain={`AI 두 곳의 상위 5개 추천 매장 중 겹치는 매장 수를 두 목록에 나온 전체 매장 수로 나눕니다. ${consensus.pairCount}쌍의 유사도에 각 AI의 가중치 곱을 적용한 평균입니다. 40점 미만은 진입 기회 높음, 70점 미만은 경쟁 혼전 시장, 70점 이상은 절대강자 고착 시장으로 해석합니다. 매출 예측치는 아닙니다.`}
        graphic={consensus.score !== null && <Meter value={consensus.score} />}
      >
        <strong className="score">
          {consensus.score === null ? '–' : +consensus.score.toFixed(1)}
          <small> / 100</small>
        </strong>
        <span className="pill green">{consensus.label || '비교 자료 부족'}</span>
      </Metric>
      <Metric
        title="최다 인용 채널"
        info={info}
        explain={`인용 출처를 6개 채널로 분류합니다. ${channel ? channel.channel + ' 인용은 ' + hhi.total + '건 중 ' + channel.count + '건입니다.' : ''} 채널 비중을 각각 제곱해 더한 뒤 10,000을 곱한 값이 집중도(HHI)입니다. 5,000을 넘으면 단일 채널 집중형으로 봅니다.`}
        graphic={
          channel && (
            <svg viewBox="0 0 66 66" width="61">
              <circle cx="33" cy="33" r="28" stroke="#E0F5EF" fill="none" strokeWidth="8" />
              <circle
                cx="33"
                cy="33"
                r="28"
                stroke="#0DB493"
                fill="none"
                strokeWidth="8"
                pathLength="100"
                strokeDasharray={channel.share * 100 + ' 100'}
                strokeLinecap="round"
                transform="rotate(-90 33 33)"
              />
              <text x="33" y="38" textAnchor="middle" fontSize="15" fontWeight="760" fill="#007E68">
                {Math.round(channel.share * 100)}%
              </text>
            </svg>
          )
        }
      >
        <strong>{channel?.channel || '인용 없음'}</strong>
        <span>
          HHI {hhi.score === null ? '–' : Math.round(hhi.score).toLocaleString('ko-KR')} ·{' '}
          {hhi.label || '집계 전'}
        </span>
      </Metric>
      <Metric
        title="가장 큰 기회 AI"
        info={info}
        explain={
          priority
            ? `${publicData ? '이번 주 공개 표본에서 모델마다 응답 1건을 관측했습니다.' : '최근 ' + market.periodWeeks + '주 집계입니다.'} ${priority.modelName}의 응답에서 1위 ${gap.leader?.name} 언급률은 ${percent(priority.leaderRate)}, ${shop} 언급률은 ${percent(priority.targetRate)}입니다. 차이에 가중치 ${percent(priority.weight)}를 곱한 ${roi}점이 가장 높습니다. 먼저 확인할 순서를 정하는 참고 지표입니다.`
            : gap.target
              ? '비교 가능한 AI에서 1위 매장보다 낮은 언급률이 확인되지 않거나 집계가 부족합니다.'
              : '선택한 가게는 수록된 목록에 없어 언급률 격차를 산출하지 않습니다. 아래에 상위 3곳의 벤치마크 공략표를 준비했습니다.'
        }
        graphic={
          priority ? (
            <ModelIcon size={48} name={priority.modelName} modelId={priority.modelId} />
          ) : (
            <ChartNoAxesColumn size={44} color="#3674ea" />
          )
        }
      >
        <strong>{priority?.modelName || (gap.target ? '격차 미확인' : '신규 진입')}</strong>
        <span>
          {priority ? (
            <>
              가중 격차 <b className="blue-text">{roi}점</b> · 1위 대비
            </>
          ) : gap.target ? (
            '언급 수를 확인하세요'
          ) : (
            'Top 3 벤치마크 제공'
          )}
        </span>
      </Metric>
      <Metric
        title="금주 급상승 매장"
        info={info}
        explain={`지난주와 이번 주의 종합 순위를 비교해 가장 많이 오른 매장입니다. 동률이면 현재 순위가 높은 매장을 보여 줍니다. ${publicData ? '공개된 상위 10곳 안에서 비교합니다.' : '활성 AI의 최근 ' + market.periodWeeks + '주 언급률 기준 종합 순위를 비교합니다.'}`}
        graphic={<TrendingUp strokeWidth={2.2} size={57} color="#FF8543" />}
      >
        <strong>{riser?.brand.name || '상승 기록 없음'}</strong>
        <span className="flex items-center gap-1.5">
          {riser && (
            <>
              <b className="pill orange">
                <ArrowUp size={13} />
                {riser.positions}계단
              </b>
              {riser.brand.previousRank}위 → {riser.brand.rank}위
            </>
          )}
        </span>
      </Metric>
    </section>
  );
}
