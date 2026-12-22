'use client';

import { useEffect, useState } from 'react';
import { missingReportTitle, reportMetadata } from '@/lib/report';
import { sitePath } from '@/lib/site';
import { getClinicReport, options, parseReportQuery } from '@/lib/snapshot';
import { Clinic } from './clinic';
import { ReportNotice } from './report-notice';

export function StaticReport() {
  const [search, setSearch] = useState('');
  const data = getClinicReport(parseReportQuery(search));
  const title = data ? reportMetadata(data.market, data.shop).title : missingReportTitle;

  useEffect(() => {
    const readLocation = () => setSearch(window.location.search);
    window.addEventListener('popstate', readLocation);
    readLocation();
    return () => window.removeEventListener('popstate', readLocation);
  }, []);

  useEffect(() => {
    document.title = title;
  }, [title]);

  function navigate(path: `/${string}`) {
    const next = new URL(sitePath(path), window.location.href);
    if (next.href === window.location.href) return;
    window.history.pushState(null, '', next);
    setSearch(next.search);
  }

  return data ? (
    <Clinic key={data.market.id} {...data} options={options} navigate={navigate} />
  ) : (
    <ReportNotice hasReports={options.length > 0} />
  );
}
