import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useOverviewSummary } from '../features/analytics';
import { ErrorBanner } from '../components/ui';
import { KpiRow, LiveConsignmentsCard } from './dashboard/OverviewCards';
import { KpiRowSkeleton } from './dashboard/KpiRow';
import { TodayPanel } from './dashboard/TodayPanel';
import { currentMonth, useOverviewMonth } from './dashboard/overviewMonth';
import { MONTHS, MONTHS_LONG } from './dashboard/parts';
import { useOverviewWidgets } from './dashboard/widgets';
import { CustomizeWidgets } from './dashboard/CustomizeWidgets';
import cw from './dashboard/CustomizeWidgets.module.css';
import ov from './dashboard/TodayPanel.module.css';

/**
 * Overview: the day's page. What needs attention now, the month's totals and the shipments on
 * the move. Charts and analysis (profit, clients, ports, forwarders, fleet, trends) are on the
 * Management page.
 */
export function OverviewPage() {
  const { can, user } = useAuth();
  // The month picker beside the title (?month=YYYY-MM, or ?year=YYYY for a whole year).
  const { month, fullYear } = useOverviewMonth();
  const summary = useOverviewSummary(month, fullYear);
  const s = summary.data;
  const shown = s?.month ?? month ?? currentMonth();
  const wholeYear = s?.fullYear ?? !!fullYear;
  const period = wholeYear
    ? `Jan – ${MONTHS[Number(shown.slice(5, 7)) - 1]} ${shown.slice(0, 4)}`
    : `${MONTHS_LONG[Number(shown.slice(5, 7)) - 1]} ${shown.slice(0, 4)}`;

  // Which widgets this person shows (Customize, opened from the top bar as ?customize=1).
  const canProfit = can('accounting:read');
  const widgets = useOverviewWidgets(user?.id ?? '', canProfit);
  const on = widgets.shown;
  const [params, setParams] = useSearchParams();
  const customizing = params.get('customize') === '1';
  const setCustomize = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set('customize', '1');
    else next.delete('customize');
    setParams(next, { replace: true });
  };
  const nothing = !on('today') && !on('kpis') && !on('live');

  return (
    <section className="view active" id="view-overview">
      <ErrorBanner error={summary.error} />
      {on('today') && <TodayPanel kpis={s?.kpis} period={period} />}
      {on('kpis') && (
        <>
          {on('today') && (
            <h2 className={ov.sectionTitle}>
              {wholeYear ? 'This year' : 'This month'} at a glance <span>{period}</span>
            </h2>
          )}
          {s ? <KpiRow k={s.kpis} fullYear={s.fullYear} /> : <KpiRowSkeleton />}
        </>
      )}
      {on('live') && <LiveConsignmentsCard />}

      {nothing && (
        <div className={cw.empty}>
          <b>Every widget is switched off</b>
          <span>Pick the ones you want on your Overview.</span>
          <button type="button" className="btn-create-submit" onClick={() => setCustomize(true)}>
            Edit widgets
          </button>
        </div>
      )}

      {customizing && (
        <CustomizeWidgets canProfit={canProfit} {...widgets} onClose={() => setCustomize(false)} />
      )}
    </section>
  );
}
