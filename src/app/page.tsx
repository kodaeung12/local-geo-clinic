import type { Metadata } from 'next';
import { Clinic } from '@/components/clinic';
import { ReportNotice } from '@/components/report-notice';
import { missingReportTitle, reportMetadata } from '@/lib/report';
import { sitePath } from '@/lib/site';
import { getClinicReport, options, type Query } from '@/lib/snapshot';

type Props = { searchParams: Promise<Query> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const query = process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true' ? {} : await props.searchParams;
  const data = getClinicReport(query);
  if (!data) return { title: missingReportTitle, robots: { index: false } };
  const { title, description } = reportMetadata(data.market, data.shop);
  return {
    title,
    description,
    openGraph: { title, description, locale: 'ko_KR', type: 'website', images: [sitePath('/report.png')] },
  };
}

export default async function Page(props: Props) {
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true') {
    const { StaticReport } = await import('@/components/static-report');
    return <StaticReport />;
  }

  const data = getClinicReport(await props.searchParams);
  return data ? (
    <Clinic key={data.market.id} {...data} options={options} />
  ) : (
    <ReportNotice hasReports={options.length > 0} />
  );
}
