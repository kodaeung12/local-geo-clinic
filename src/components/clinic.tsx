'use client';

import { useState, useEffect, useRef, useTransition, type ReactNode, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  Copy,
  FileDown,
  Link2,
  LoaderCircle,
  MapPin,
  Printer,
  Search,
  Store,
  Tags,
  X,
} from 'lucide-react';
import { computeChannelHHI, generatePrescription, type Prescription } from '@/lib/analytics';
import type { Market } from '@/lib/types';
import { cleanName, defaultShop, edition, makeMarkdown, reportUrl, type Option } from '@/lib/report';
import { sitePath } from '@/lib/site';
import { Comparison, Evidence, Sources } from './comparison';
import { Metrics } from './metrics';

type Props = { market: Market; shop: string; options: Option[]; isExample: boolean };
type DialogData = { title: string; content: ReactNode };
const sections = [
  ['overview', '진단 개요'],
  ['rankings', 'AI 추천 순위'],
  ['sources', '인용 출처'],
  ['prescription', '실행 처방전'],
];

function ReportFilters({
  market,
  shop,
  options,
  isExample,
  diagnose,
  pending,
}: Props & { diagnose: (id: string, name: string) => void; pending: boolean }) {
  const [id, setId] = useState(market.id);
  const [name, setName] = useState(shop);
  const [edited, setEdited] = useState(false);
  const showingExample = isExample && !edited && id === market.id && name === shop;
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === id) || market;
  const regions = [...new Set(options.map((o) => o.region))];
  const categories = options.filter((o) => o.region === current.region);
  const names =
    id === market.id
      ? [
          ...new Set(
            [...market.ranking, ...market.models.flatMap((m) => m.recommendations)].map((b) => b.name),
          ),
        ]
      : [];
  const suggestions = names
    .filter((n) => name === shop || n.toLowerCase().includes(name.trim().toLowerCase()))
    .slice(0, 6);
  const changeMarket = (value: string) => {
    setId(value);
    setName('');
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    setOpen(false);
    if (!cleanName(name) && id === market.id) {
      setName(defaultShop(market));
      setEdited(false);
    }
    diagnose(id, showingExample ? '' : name);
  }
  return (
    <form onSubmit={submit} className="panel filters">
      <label>
        <MapPin />
        <span>지역</span>
        <select
          aria-label="지역"
          value={current.region}
          onChange={(e) => {
            const next = options.filter((o) => o.region === e.target.value);
            changeMarket((next.find((o) => o.category === current.category) || next[0]).id);
          }}
        >
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <ChevronDown className="chev" />
      </label>
      <label>
        <Tags />
        <span>업종</span>
        <select aria-label="업종" value={id} onChange={(e) => changeMarket(e.target.value)}>
          {categories.map((o) => (
            <option key={o.id} value={o.id}>
              {categories.filter((c) => c.category === o.category).length > 1 ? o.question : o.category}
            </option>
          ))}
        </select>
        <ChevronDown className="chev" />
      </label>
      <div
        className="shop-field"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <Store />
        <label htmlFor="shop">
          내 가게명 <em>(선택)</em>
          {showingExample && !open && <span className="example-label">예시 매장</span>}
        </label>
        <input
          id="shop"
          maxLength={60}
          placeholder="가게명 또는 비교할 매장"
          autoComplete="off"
          value={name}
          onChange={(e) => {
            setEdited(true);
            setName(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            e.target.select();
          }}
        />
        {name && (
          <button
            type="button"
            aria-label="가게명 지우기"
            className="clear"
            onClick={() => {
              setName('');
              document.getElementById('shop')?.focus();
            }}
          >
            <X size={14} />
          </button>
        )}
        {open && (
          <div className="suggestions">
            <p>
              {suggestions.length
                ? '비교할 매장을 선택하거나 직접 입력하세요.'
                : '새 매장도 상위 3곳과 비교할 수 있어요.'}
            </p>
            {suggestions.map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => {
                  setEdited(true);
                  setName(n);
                  setOpen(false);
                }}
              >
                {n}
                {n === name && <Check size={16} />}
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="submit" className="btn blue" disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" /> : <Search />}
        {pending ? '진단 중' : '내 가게 진단하기'}
      </button>
    </form>
  );
}

function LinkList({ urls }: { urls: string[] }) {
  return (
    <div className="link-row">
      {urls.map((url, i) => (
        <a key={url} href={url} rel="noopener noreferrer" target="_blank">
          {new URL(url).hostname.replace(/^www\./, '')}
          {urls.length > 1 &&
          urls.some((u, j) => j !== i && new URL(u).hostname === new URL(url).hostname)
            ? ' ' + (i + 1)
            : ''}
          <ArrowUpRight size={13} />
        </a>
      ))}
    </div>
  );
}

function ActionList({
  market,
  rx,
  copy,
  sharePath,
}: {
  market: Market;
  rx: Prescription;
  copy: (s: string, label: string) => void;
  sharePath: string;
}) {
  const [done, setDone] = useState<number[]>([]);
  const storageKey = JSON.stringify(['geo-check', market.id, market.week, market.source, rx.shopName]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) setDone(rx.actions.map((_, i) => i).filter((i) => saved.includes(i)));
    } catch {
      /* 브라우저가 저장소를 차단한 경우 현재 탭에서만 사용합니다. */
    }
  }, [storageKey, rx.actions.length]);
  function toggle(i: number) {
    const updated = done.includes(i) ? done.filter((n) => n !== i) : [...done, i];
    setDone(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      /* 선택 상태는 메모리에 남습니다. */
    }
  }
  return (
    <section className="panel prescription" id="prescription">
      <div className="rx-heading">
        <div>
          <h2>
            <ClipboardCheck />
            {rx.shopName} 실행 처방전
          </h2>
          <p>
            {market.region} · {market.category} <span>“{market.question}”</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 no-print">
          <button
            className="btn"
            onClick={() => copy(makeMarkdown(market, rx, done, location.origin + sharePath), '마크다운')}
          >
            <Copy />
            마크다운 복사
          </button>
          <button className="btn blue" onClick={() => window.print()}>
            <Printer />
            PDF / 인쇄
          </button>
        </div>
      </div>
      {!!rx.benchmarks.length && (
        <div className="benchmarks">
          <h3>Top 3 벤치마크 공략표</h3>
          <p>
            {rx.commonChannels.length
              ? '세 매장이 언급된 답변에서 공통으로 확인한 채널은 ' +
                rx.commonChannels.join(', ') +
                '입니다.'
              : '세 매장에 공통으로 확인된 채널이 없어 개별 답변의 채널을 표시합니다.'}{' '}
            링크는 답변 전체의 근거로, 매장을 직접 다룬 글인지 확인이 필요합니다.
          </p>
          {rx.benchmarks.map((b) => (
            <div className="bench-item" key={b.brand.id}>
              <strong>
                {b.brand.rank}. {b.brand.name}
              </strong>
              <div>
                <span>{b.channels.join(' · ') || '인용 없음'}</span>
                <small>
                  {b.sourceScope === 'answer'
                    ? b.models.join(', ')
                    : b.sourceScope === 'market'
                      ? '해당 매장의 출처 미확인 · 시장 표본'
                      : '확인 가능한 인용 링크 없음'}
                </small>
              </div>
              <LinkList urls={b.urls} />
            </div>
          ))}
        </div>
      )}
      <div className="completion">
        <b>실행 체크리스트</b>
        <span>
          <b>{done.length}</b> / {rx.actions.length} 완료
        </span>
      </div>
      <progress value={done.length} max={rx.actions.length} aria-label="실행 처방전 완료 수" />
      <ol>
        {rx.actions.map((action, i) => (
          <li key={action.title} className={done.includes(i) ? 'done' : ''}>
            <label>
              <input type="checkbox" checked={done.includes(i)} onChange={() => toggle(i)} />
              <span>{action.title}</span>
            </label>
            <p>{action.detail}</p>
            {action.urls.length > 0 && <LinkList urls={action.urls} />}
          </li>
        ))}
      </ol>
      <Evidence market={market} />
    </section>
  );
}

function Modal({ data, close }: { data: DialogData; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <article>
        <h2 id="dialog-title">
          {data.title}
          <button type="button" aria-label="닫기" onClick={() => ref.current?.close()}>
            <X size={20} />
          </button>
        </h2>
        <div className="dialog-content">{data.content}</div>
      </article>
    </dialog>
  );
}

export function Clinic({
  market,
  shop,
  options,
  isExample,
  navigate,
}: Props & { navigate?: (path: `/${string}`) => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState<DialogData | null>(null);
  const [active, setActive] = useState('overview');
  const sharePath = sitePath(reportUrl(market.id, shop)) + (isExample ? '&example=1' : '');
  const rx = generatePrescription(market, shop);
  const hhi = computeChannelHHI(market.models.flatMap((m) => m.citations));
  const info = (title: string, content: ReactNode) => setModal({ title, content });
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(''), 2600);
    return () => clearTimeout(timeout);
  }, [message]);
  useEffect(() => {
    if (location.hash) setActive(location.hash.slice(1));
    const scroll = () => {
      const anchor = location.hash.slice(1);
      let tab = 'overview';
      for (const [id] of sections.slice(1)) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 128) {
          if (id !== 'sources' || anchor === 'sources' || window.innerWidth < 970) tab = id;
        }
      }
      setActive(tab);
    };
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('hashchange', scroll);
    return () => {
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('hashchange', scroll);
    };
  }, []);
  function diagnose(id: string, name: string, stay = false) {
    const next = cleanName(name);
    const unchanged = id === market.id && (next || defaultShop(market)) === shop;
    if (unchanged && stay) setMessage('이 매장의 진단 결과를 보고 있어요.');
    const path = reportUrl(id, next);
    startTransition(() => {
      if (navigate) navigate(path);
      else router.push(path, { scroll: false });
    });
    if (!stay) document.getElementById('results')?.scrollIntoView({ block: 'start' });
  }
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(label + ' 복사 완료');
    } catch {
      info(
        label + ' 직접 복사',
        <>
          <p>아래 내용을 선택한 뒤 복사해 주세요.</p>
          <textarea
            aria-label={label}
            readOnly
            value={value}
            rows={6}
            onFocus={(e) => e.target.select()}
          />
        </>,
      );
    }
  }
  return (
    <>
      <header className="site-header no-print">
        <div className="wrap header-inner flex items-center justify-between">
          <a className="logo flex items-center" href={sitePath('/')}>
            <svg viewBox="0 0 40 44" width="34" height="38" aria-hidden>
              <path
                fill="#245EED"
                d="M4 18a16 16 0 1 1 32 0c0 10-11 21-14.5 24a2.4 2.4 0 0 1-3 0C15 39 4 28 4 18Z"
              />
              <path fill="#fff" d="M17 10h6v5h5v6h-5v5h-6v-5h-5v-6h5z" />
            </svg>
            로컬 GEO 클리닉
          </a>
          <nav>
            {sections.map(([id, text]) => (
              <a
                key={id}
                href={'#' + id}
                onClick={() => setActive(id)}
                aria-current={active === id ? 'location' : undefined}
              >
                {text}
              </a>
            ))}
          </nav>
          <div className="header-actions flex gap-2">
            <button className="btn" onClick={() => copy(location.origin + sharePath, '진단서 링크')}>
              <Link2 />
              공유하기
            </button>
            <button className="btn" onClick={() => window.print()}>
              <FileDown />
              PDF 저장
            </button>
          </div>
        </div>
      </header>
      <main id="overview" className="wrap">
        <section className="intro relative">
          <div className="intro-title">
            <span className="report-name">AI 손님 진단서</span>
            <button
              className="date"
              onClick={() =>
                info(
                  '측정 범위',
                  <>
                    <p>
                      {edition(market.week)} 에디션 · {market.region} {market.category}
                    </p>
                    <p>질문 “{market.question}”</p>
                    <p>
                      {market.source === 'public'
                        ? '공개 리포트에서 확인한 최근 4주 종합 10위까지와 이번 주 AI별 추천 목록을 사용합니다. 마포 카페의 Claude 답변은 12곳 중 확인된 10곳만 포함합니다. 일부 도메인의 인용 수와 대표 링크만 제공되므로 전체와 차이가 날 수 있습니다.'
                        : '서버에 저장한 GenRank API 측정 결과입니다. 종합 순위는 최근 ' +
                          market.periodWeeks +
                          '주 언급률로 계산합니다.'}
                    </p>
                    <p>
                      매장명이 비어 있으면 종합 3위 매장을 기준으로 시작합니다. 수록되지 않은 가게에는
                      신규 진입용 공략표를 제공합니다.
                    </p>
                    <Evidence market={market} />
                  </>,
                )
              }
            >
              <CalendarDays size={15} />
              {edition(market.week)} 기준
              <CircleHelp size={14} />
            </button>
          </div>
          <h1>
            <span>
              손님은 이제 AI에게 {market.category === '미용실' ? '미용실' : '맛집'}을 물어봅니다.
            </span>{' '}
            <span>
              <em>사장님의 가게</em>도 대답 속에 있나요?
            </span>
          </h1>
          <p>가게 이름을 입력하면 AI 추천 순위와 우리 가게에 맞는 개선 방법을 알려드려요.</p>
          <div
            className="neighborhood"
            style={{ backgroundImage: `url("${sitePath('/neighborhood.svg')}")` }}
            aria-hidden
          />
        </section>
        <ReportFilters
          key={'filters-' + shop + isExample}
          {...{ market, shop, options, isExample, diagnose, pending }}
        />
        <div id="results" aria-live="polite">
          {!rx.registered && (
            <div className="context">
              <span>
                <b>{shop}</b> · 수록된 추천 목록에 없어 상위 매장과 비교했어요.
              </span>
              <a href="#prescription">
                공략표 보기 <ArrowUpRight size={15} />
              </a>
            </div>
          )}
          <Metrics {...{ market, shop, hhi, info }} />
        </div>
        <div className="columns">
          <Comparison market={market} shop={shop} pick={(name) => diagnose(market.id, name, true)} />
          <Sources market={market} hhi={hhi} />
        </div>
        <ActionList key={'actions-' + shop} market={market} rx={rx} copy={copy} sharePath={sharePath} />
        <footer>
          <span>
            로컬 GEO 클리닉 · {market.source === 'public' ? '공개 리포트 표본' : 'API 스냅샷'} ·{' '}
            {edition(market.week)} Edition
          </span>
          <a target="_blank" rel="noopener noreferrer" href={market.sourceUrl}>
            데이터 출처 GenRank.com <ArrowUpRight size={14} />
          </a>
        </footer>
      </main>
      {message && (
        <div role="status" className="toast no-print">
          <Check size={17} />
          {message}
        </div>
      )}
      {modal && <Modal data={modal} close={() => setModal(null)} />}
    </>
  );
}
