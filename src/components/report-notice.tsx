import { sitePath } from '@/lib/site';

export function ReportNotice({ hasReports }: { hasReports: boolean }) {
  return (
    <main className="notice">
      <h1>
        {hasReports ? '이 지역과 업종의 진단서가 없어요.' : '저장된 측정 자료를 읽지 못했어요.'}
      </h1>
      <p>
        {hasReports
          ? '현재 제공하는 지역과 업종을 다시 선택해 주세요.'
          : '데이터 확인이 필요합니다. 잠시 후 다시 시도해 주세요.'}
      </p>
      <a className="btn blue" href={sitePath('/')}>
        기본 진단서 열기
      </a>
    </main>
  );
}
