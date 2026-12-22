'use client';

import { sitePath } from '@/lib/site';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="notice" role="alert">
      <h1>진단서를 열지 못했어요.</h1>
      <p>연결 상태를 확인한 후 다시 시도해 주세요.</p>
      <button className="btn blue" onClick={reset}>
        다시 시도
      </button>
      <a href={sitePath('/')}>기본 진단서로 돌아가기</a>
    </main>
  );
}
