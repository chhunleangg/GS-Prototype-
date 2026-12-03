import { Suspense, lazy, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ManagementData } from '@gs/shared';
import {
  useByCountry,
  useClearanceStatus,
  useManagement,
  type AnalyticsFilters,
} from '../features/analytics';
import { DirectionToggle } from '../components/DirectionToggle';
import { ClearanceCard } from './analytics/ShareCards';
import { ChartState, dash } from './dashboard/parts';
import { useLookups } from '../features/hooks';
import { ErrorBanner } from '../components/ui';
import { MonthInput } from '../components/MonthInput';
import { fmtMoney } from '../lib/format';
import s from './management/ManagementPage.module.css';
import { findInsights, type Insight } from './management/insights';
import { ProblemChart } from './management/ProblemChart';
// Leaflet and its map tiles load only when the map is shown.
const ShipmentsMap = lazy(() =>
  import('./analytics/ShipmentsMap').then((m) => ({ default: m.ShipmentsMap })),
);

const C = {
  blue: '#2563EB',
  cyan: '#06B6D4',
  green: '#10B981',
  amber: '#F59E0B',
  rose: '#F43F5E',
  violet: '#8B5CF6',
  slate: '#94A3B8',
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthTick = (ym: string) => MON[Number(ym.slice(5, 7)) - 1] ?? ym;
const num = (v: string | number | null | undefined) => Number(v ?? 0);
const usdShort = (v: number) =>
  Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `$${Math.round(v)}`;
const STATUS: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  EXCEPTION: 'Exception',
};
const STATUS_COLOR: Record<string, string> = {
  PENDING: C.amber,
  IN_PROGRESS: C.blue,
  COMPLETED: C.green,
  EXCEPTION: C.rose,
};
const TABS = [
  ['overview', 'Overview'],
  ['routes', 'Routes & Ports'],
  ['clients', 'Clients'],
  ['process', 'Process & Staff'],
  ['trends', 'Trends'],
] as const;
type Tab = (typeof TABS)[number][0];

const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11, fill: 'var(--text-tertiary)' },
};
const grid = <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 4" />;
const tip = {
  contentStyle: {
    background: 'var(--bg-surface-elevated)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 8,
    fontSize: 12,
  },
  cursor: { fill: 'var(--bg-subtle)' },
};
const moneyTip = (v: number | string) => fmtMoney(v);

/** A headline figure with its change against the period before. */
function Kpi({
  label,
  value,
  now,
  before,
  unit = '',
  good = 'up',
  sub,
}: {
  label: string;
  value: string;
  now?: number | null;
  before?: number | null;
  /** '%' compares in points. */
  unit?: '' | 'pts';
  good?: 'up' | 'down';
  sub?: string;
}) {
  let delta: ReactNode = null;
  if (now != null && before != null) {
    const diff =
      unit === 'pts' ? now - before : before ? ((now - before) / Math.abs(before)) * 100 : null;
    if (diff !== null && Number.isFinite(diff)) {
      const up = diff >= 0;
      const ok = good === 'up' ? up : !up;
      delta = (
        <span className={ok ? s.deltaGood : s.deltaBad}>
          {up ? '▲' : '▼'} {Math.abs(diff).toFixed(1)}
          {unit === 'pts' ? ' pts' : '%'}
        </span>
      );
    }
  }
  return (
    <div className={s.kpi}>
      <span className={s.kpiLabel}>{label}</span>
      <span className={s.kpiValue}>{value}</span>
      <span className={s.kpiSub}>
        {delta}
        {sub && <span>{sub}</span>}
      </span>
    </div>
  );
}

function Card({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`${s.card}${wide ? ` ${s.wide}` : ''}`}>
      <h3 className={s.cardTitle}>{title}</h3>
      {children}
    </section>
  );
}
const Chart = ({ children, h = 260 }: { children: ReactNode; h?: number }) => (
  <div style={{ height: h }}>
    <ResponsiveContainer width="100%" height="100%">
      {children as React.ReactElement}
    </ResponsiveContainer>
  </div>
);
const Empty = ({ text }: { text: string }) => <p className={s.empty}>{text}</p>;
const pct = (v: number | null | undefined) => (v == null ? '–' : `${v}%`);

/** Customs clearance status of the period's shipments (Pending, In progress, Cleared…). */
function Clearance({ f }: { f: AnalyticsFilters }) {
  const q = useClearanceStatus(f);
  return <ClearanceCard rows={q.data} loading={q.isLoading} error={q.error} />;
}

/** Imports by country of origin, exports by destination: one click flips the flow. */
function CountryMap({ f }: { f: AnalyticsFilters }) {
  const [flow, setFlow] = useState<'import' | 'export'>(
    f.direction === 'EXPORT' ? 'export' : 'import',
  );
  const q = useByCountry(f, flow);
  return (
    <section className={`${s.card} ${s.wide}`}>
      <div className={s.cardHead}>
        <h3 className={s.cardTitle}>
          Shipments by {flow === 'import' ? 'origin' : 'destination'} country
        </h3>
        <DirectionToggle
          label="Country flow"
          value={flow}
          onChange={setFlow}
          options={[
            { value: 'import' as const, label: 'Import' },
            { value: 'export' as const, label: 'Export' },
          ]}
        />
      </div>
      <ChartState loading={q.isLoading} error={q.error} empty={!q.data?.length} height={420}>
        <Suspense fallback={<div className={dash.skeleton} style={{ minHeight: 420 }} />}>
          <ShipmentsMap rows={q.data ?? []} flow={flow} />
        </Suspense>
      </ChartState>
    </section>
  );
}

const SEVERITY: Record<Insight['severity'], string> = {
  high: 'Urgent',
  medium: 'Watch',
  low: 'Minor',
};

/**
 * "Problems & what to do": the period's performance problems, worst first, each with the
 * numbers behind it and the action to take (see management/insights.ts).
 */
function Problems({ d, go }: { d: ManagementData; go: (tab: Tab) => void }) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(
    new Date(),
  );
  const list = findInsights(d, today);
  return (
    <section className={`${s.card} ${s.problems}`} aria-labelledby="mg-problems">
      <div className={s.cardHead}>
        <h3 id="mg-problems" className={s.cardTitle}>
          Problems &amp; what to do
        </h3>
        <span className={s.muted}>
          {list.length ? `${list.length} · ${d.period.label}` : d.period.label}
        </span>
      </div>
      {list.length === 0 ? (
        <p className={s.allGood}>No problems found.</p>
      ) : (
        <div className={s.problemGrid}>
          {list.map((i) => (
            <article key={i.id} className={s.problemCard} data-sev={i.severity} title={i.evidence}>
              <header className={s.problemHead}>
                <span className={s.sev}>{SEVERITY[i.severity]}</span>
                <b>{i.problem}</b>
              </header>
              {i.chart && (
                <div className={s.problemChart} role="img" aria-label={i.evidence}>
                  <ProblemChart chart={i.chart} />
                </div>
              )}
              <footer className={s.problemFoot}>
                <span className={s.action}>→ {i.action}</span>
                {i.area !== 'overview' && (
                  <button type="button" className={s.seeBtn} onClick={() => go(i.area)}>
                    Details
                  </button>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Overview({
  d,
  f,
  go,
}: {
  d: ManagementData;
  f: AnalyticsFilters;
  go: (tab: Tab) => void;
}) {
  const k = d.kpis;
  const ports = d.byPort.slice(0, 6);
  return (
    <>
      <Problems d={d} go={go} />
      <div className={s.kpis}>
        <Kpi
          label="Total shipments"
          value={k.shipments.toLocaleString()}
          now={k.shipments}
          before={k.prevShipments}
          sub={`vs ${d.previous.label}`}
        />
        <Kpi
          label="On-time rate"
          value={pct(k.onTimePct)}
          now={k.onTimePct}
          before={k.prevOnTimePct}
          unit="pts"
          sub={`${k.measured} with actual dates`}
        />
        {d.money ? (
          <>
            <Kpi
              label="Revenue"
              value={fmtMoney(k.revenue)}
              now={num(k.revenue)}
              before={num(k.prevRevenue)}
            />
            <Kpi
              label="Total cost"
              value={fmtMoney(k.costs)}
              sub="Broker fee, THC, commission, other"
            />
            <Kpi
              label="Net profit"
              value={fmtMoney(k.profit)}
              now={num(k.profit)}
              before={num(k.prevProfit)}
              sub={k.marginPct != null ? `${k.marginPct}% margin` : undefined}
            />
            <Kpi
              label="Avg revenue / shipment"
              value={k.avgRevenue ? fmtMoney(k.avgRevenue) : '–'}
            />
          </>
        ) : (
          <>
            <Kpi label="Completed" value={k.completed.toLocaleString()} />
            <Kpi label="Steps done on time" value={pct(k.stepsOnTimePct)} />
          </>
        )}
      </div>
      <div className={s.grid}>
        <Card title="Shipments by status">
          {d.byStatus.length ? (
            <Chart>
              <BarChart data={d.byStatus} layout="vertical" margin={{ left: 8, right: 24 }}>
                {grid}
                <XAxis type="number" allowDecimals={false} {...axis} />
                <YAxis
                  type="category"
                  dataKey="status"
                  width={90}
                  tickFormatter={(v: string) => STATUS[v] ?? v}
                  {...axis}
                />
                <Tooltip {...tip} labelFormatter={(v: string) => STATUS[v] ?? v} />
                <Bar dataKey="shipments" name="Shipments" radius={[0, 4, 4, 0]}>
                  {d.byStatus.map((r) => (
                    <Cell key={r.status} fill={STATUS_COLOR[r.status] ?? C.slate} />
                  ))}
                </Bar>
              </BarChart>
            </Chart>
          ) : (
            <Empty text="No shipments in this period." />
          )}
        </Card>
        <Card title={d.money ? 'Revenue and cost by mode' : 'Shipments by mode'}>
          <Chart>
            <BarChart data={d.byMode} margin={{ right: 8 }}>
              {grid}
              <XAxis dataKey="mode" {...axis} />
              <YAxis {...axis} width={52} tickFormatter={d.money ? usdShort : undefined} />
              <Tooltip {...tip} formatter={d.money ? moneyTip : undefined} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {d.money ? (
                <>
                  <Bar
                    dataKey={(r) => num(r.revenue)}
                    name="Revenue"
                    fill={C.blue}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey={(r) => num(r.costs)}
                    name="Cost"
                    fill={C.amber}
                    radius={[4, 4, 0, 0]}
                  />
                </>
              ) : (
                <Bar dataKey="shipments" name="Shipments" fill={C.blue} radius={[4, 4, 0, 0]} />
              )}
            </BarChart>
          </Chart>
        </Card>
        <Card title={d.money ? 'Revenue and cost by port' : 'Shipments by port'} wide>
          {ports.length ? (
            <Chart>
              <BarChart data={ports} margin={{ right: 8 }}>
                {grid}
                <XAxis dataKey="port" {...axis} interval={0} />
                <YAxis {...axis} width={52} tickFormatter={d.money ? usdShort : undefined} />
                <Tooltip {...tip} formatter={d.money ? moneyTip : undefined} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {d.money ? (
                  <>
                    <Bar
                      dataKey={(r) => num(r.revenue)}
                      name="Revenue"
                      fill={C.blue}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey={(r) => num(r.costs)}
                      name="Cost"
                      fill={C.amber}
                      radius={[4, 4, 0, 0]}
                    />
                  </>
                ) : (
                  <Bar dataKey="shipments" name="Shipments" fill={C.blue} radius={[4, 4, 0, 0]} />
                )}
              </BarChart>
            </Chart>
          ) : (
            <Empty text="No shipments in this period." />
          )}
        </Card>
      </div>
      <Clearance f={f} />
    </>
  );
}

function Routes({ d, f }: { d: ManagementData; f: AnalyticsFilters }) {
  const ports = d.byPort.slice(0, 8);
  return (
    <div className={s.grid}>
      {d.money && (
        <Card title="Profit by port">
          <Chart>
            <BarChart data={ports} margin={{ right: 8 }}>
              {grid}
              <XAxis dataKey="port" {...axis} interval={0} />
              <YAxis {...axis} width={52} tickFormatter={usdShort} />
              <Tooltip {...tip} formatter={moneyTip} />
              <Bar
                dataKey={(r) => num(r.profit)}
                name="Net profit"
                fill={C.green}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </Chart>
        </Card>
      )}
      <Card title="On-time rate by port" wide={!d.money}>
        <Chart>
          <BarChart data={ports} margin={{ right: 8 }}>
            {grid}
            <XAxis dataKey="port" {...axis} interval={0} />
            <YAxis {...axis} width={40} domain={[0, 100]} unit="%" />
            <Tooltip {...tip} formatter={(v: number) => `${v}%`} />
            <Bar dataKey="onTimePct" name="On time" fill={C.cyan} radius={[4, 4, 0, 0]} />
          </BarChart>
        </Chart>
      </Card>
      <Card title="Ports" wide>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Port</th>
              <th className={s.num}>Shipments</th>
              <th className={s.num}>On time</th>
              {d.money && <th className={s.num}>Revenue</th>}
              {d.money && <th className={s.num}>Cost</th>}
              {d.money && <th className={s.num}>Profit</th>}
            </tr>
          </thead>
          <tbody>
            {d.byPort.map((p) => (
              <tr key={p.port}>
                <td>{p.port}</td>
                <td className={s.num}>{p.shipments}</td>
                <td className={s.num}>{pct(p.onTimePct)}</td>
                {d.money && <td className={s.num}>{fmtMoney(p.revenue)}</td>}
                {d.money && <td className={s.num}>{fmtMoney(p.costs)}</td>}
                {d.money && <td className={s.num}>{fmtMoney(p.profit)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <CountryMap f={f} />
    </div>
  );
}

function Clients({ d }: { d: ManagementData }) {
  return (
    <div className={s.grid}>
      {d.money && (
        <Card title="Revenue and profit by client">
          <Chart>
            <BarChart data={d.byClient} margin={{ right: 8 }}>
              {grid}
              <XAxis dataKey="code" {...axis} interval={0} />
              <YAxis {...axis} width={52} tickFormatter={usdShort} />
              <Tooltip {...tip} formatter={moneyTip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey={(r) => num(r.revenue)}
                name="Revenue"
                fill={C.blue}
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey={(r) => num(r.profit)}
                name="Net profit"
                fill={C.green}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </Chart>
        </Card>
      )}
      <Card title="Shipments and completed by client" wide={!d.money}>
        <Chart>
          <BarChart data={d.byClient} margin={{ right: 8 }}>
            {grid}
            <XAxis dataKey="code" {...axis} interval={0} />
            <YAxis {...axis} width={40} allowDecimals={false} />
            <Tooltip {...tip} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="shipments" name="Shipments" fill={C.cyan} radius={[4, 4, 0, 0]} />
            <Bar dataKey="completed" name="Completed" fill={C.green} radius={[4, 4, 0, 0]} />
          </BarChart>
        </Chart>
      </Card>
      <Card title="Clients" wide>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Client</th>
              <th className={s.num}>Shipments</th>
              <th className={s.num}>Completed</th>
              <th className={s.num}>On time</th>
              {d.money && <th className={s.num}>Revenue</th>}
              {d.money && <th className={s.num}>Cost</th>}
              {d.money && <th className={s.num}>Net profit</th>}
              {d.money && <th className={s.num}>Margin</th>}
            </tr>
          </thead>
          <tbody>
            {d.byClient.map((c) => (
              <tr key={c.code}>
                <td>
                  <b>{c.code}</b> <span className={s.muted}>{c.name}</span>
                </td>
                <td className={s.num}>{c.shipments}</td>
                <td className={s.num}>{c.completed}</td>
                <td className={`${s.num} ${c.onTimePct != null && c.onTimePct < 70 ? s.bad : ''}`}>
                  {pct(c.onTimePct)}
                </td>
                {d.money && <td className={s.num}>{fmtMoney(c.revenue)}</td>}
                {d.money && <td className={s.num}>{fmtMoney(c.costs)}</td>}
                {d.money && <td className={s.num}>{fmtMoney(c.profit)}</td>}
                {d.money && <td className={s.num}>{pct(c.marginPct)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/**
 * Process & Staff: where the days go in the clearance chain (documents → permit → clearance →
 * factory, and export declarations), then each staff member's follow-up steps.
 */
function Process({ d }: { d: ManagementData }) {
  const pr = d.process;
  const ranked = pr.staff.filter((x) => x.done > 0 && x.doneOnTimePct != null);
  return (
    <div className={s.grid}>
      <Card title="Clearance chain: is each step on time?" wide>
        <div className={s.chain}>
          {pr.stages.map((st, i) => {
            const recorded = st.measured > 0;
            const ok = (st.onTimePct ?? 0) >= 85;
            return (
              <div
                key={st.key}
                className={s.step}
                data-state={!recorded ? 'none' : ok ? 'ok' : 'bad'}
                title={`${st.measured} of ${st.total} shipments have the dates recorded`}
              >
                <span className={s.stepNo}>{i + 1}</span>
                <b>{st.label}</b>
                <span className={s.stepTarget}>{st.target}</span>
                {recorded ? (
                  <>
                    <span className={s.stepValue}>{st.onTimePct}%</span>
                    <span className={s.stepBar}>
                      <i style={{ width: `${st.onTimePct}%` }} />
                    </span>
                    <span className={s.stepSub}>
                      avg {st.avgDays} days · {st.measured}/{st.total} recorded
                    </span>
                  </>
                ) : (
                  <>
                    <span className={s.stepValue}>–</span>
                    <span className={s.stepSub}>Not recorded yet</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Card>
      <Card title="Staff: follow-up steps done on time">
        {ranked.length ? (
          <Chart h={Math.max(160, ranked.length * 40)}>
            <BarChart data={ranked} layout="vertical" margin={{ left: 8, right: 32 }}>
              {grid}
              <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
              <YAxis type="category" dataKey="name" width={120} {...axis} />
              <Tooltip {...tip} formatter={(v: number) => `${v}%`} />
              <Bar dataKey="doneOnTimePct" name="On time" radius={[0, 4, 4, 0]} maxBarSize={22}>
                {ranked.map((x) => (
                  <Cell key={x.name} fill={(x.doneOnTimePct ?? 0) < 85 ? C.rose : C.green} />
                ))}
              </Bar>
            </BarChart>
          </Chart>
        ) : (
          <Empty text="No steps were marked done in this period." />
        )}
      </Card>
      <Card title="Steps without an owner">
        <div className={s.bigStat}>
          <span className={pr.unassigned.overdueNow ? s.bad : ''}>
            {pr.unassigned.overdueNow.toLocaleString()}
          </span>
          <small>
            overdue now, of {pr.unassigned.steps.toLocaleString()} unassigned steps in{' '}
            {d.period.label}
          </small>
        </div>
      </Card>
      <Card title="Staff" wide>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Staff</th>
              <th className={s.num}>Steps</th>
              <th className={s.num}>Done</th>
              <th className={s.num}>On time</th>
              <th className={s.num}>Avg days late</th>
              <th className={s.num}>Overdue now</th>
              <th className={s.num}>Document steps</th>
              <th className={s.num}>Documents on time</th>
            </tr>
          </thead>
          <tbody>
            {pr.staff.map((x) => (
              <tr key={x.name}>
                <td>
                  <b>{x.name}</b>
                </td>
                <td className={s.num}>{x.steps}</td>
                <td className={s.num}>{x.done}</td>
                <td className={`${s.num} ${(x.doneOnTimePct ?? 100) < 85 ? s.bad : ''}`}>
                  {pct(x.doneOnTimePct)}
                </td>
                <td className={s.num}>{x.avgDaysLate ?? '–'}</td>
                <td className={`${s.num} ${x.overdueNow ? s.bad : ''}`}>{x.overdueNow || '–'}</td>
                <td className={s.num}>{x.docSteps || '–'}</td>
                <td className={s.num}>{pct(x.docOnTimePct)}</td>
              </tr>
            ))}
            <tr>
              <td>
                <b className={s.bad}>No owner</b>
              </td>
              <td className={s.num}>{pr.unassigned.steps}</td>
              <td className={s.num}>–</td>
              <td className={s.num}>–</td>
              <td className={s.num}>–</td>
              <td className={`${s.num} ${pr.unassigned.overdueNow ? s.bad : ''}`}>
                {pr.unassigned.overdueNow || '–'}
              </td>
              <td className={s.num}>–</td>
              <td className={s.num}>–</td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function Trends({ d }: { d: ManagementData }) {
  const rows = d.monthly.map((m) => ({
    ...m,
    broker: num(m.brokerFee),
    thcN: num(m.thc),
    commissionN: num(m.commission),
    otherN: num(m.other),
    revenueN: num(m.revenue),
    profitN: num(m.profit),
  }));
  return (
    <div className={s.grid}>
      {d.money && (
        <Card title="Revenue and cost by month" wide>
          <Chart h={300}>
            <ComposedChart data={rows} margin={{ right: 8 }}>
              {grid}
              <XAxis dataKey="month" tickFormatter={monthTick} {...axis} />
              <YAxis {...axis} width={52} tickFormatter={usdShort} />
              <Tooltip {...tip} formatter={moneyTip} labelFormatter={monthTick} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar stackId="c" dataKey="broker" name="Broker fee" fill={C.amber} />
              <Bar stackId="c" dataKey="thcN" name="THC" fill={C.violet} />
              <Bar stackId="c" dataKey="commissionN" name="Commission" fill={C.slate} />
              <Bar stackId="c" dataKey="otherN" name="Other" fill={C.rose} radius={[4, 4, 0, 0]} />
              <Line
                dataKey="revenueN"
                name="Revenue"
                stroke={C.blue}
                strokeWidth={2.5}
                dot={false}
              />
            </ComposedChart>
          </Chart>
        </Card>
      )}
      {d.money && (
        <Card title="Net profit by month">
          <Chart>
            <BarChart data={rows} margin={{ right: 8 }}>
              {grid}
              <XAxis dataKey="month" tickFormatter={monthTick} {...axis} />
              <YAxis {...axis} width={52} tickFormatter={usdShort} />
              <Tooltip {...tip} formatter={moneyTip} labelFormatter={monthTick} />
              <Bar dataKey="profitN" name="Net profit" fill={C.green} radius={[4, 4, 0, 0]} />
            </BarChart>
          </Chart>
        </Card>
      )}
      <Card title="Shipments and on-time rate by month" wide={!d.money}>
        <Chart>
          <ComposedChart data={rows} margin={{ right: 8 }}>
            {grid}
            <XAxis dataKey="month" tickFormatter={monthTick} {...axis} />
            <YAxis yAxisId="n" {...axis} width={36} allowDecimals={false} />
            <YAxis
              yAxisId="p"
              orientation="right"
              {...axis}
              width={40}
              domain={[0, 100]}
              unit="%"
            />
            <Tooltip
              {...tip}
              labelFormatter={monthTick}
              formatter={(v: number, n: string) => (n === 'On time' ? `${v}%` : v)}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar
              yAxisId="n"
              dataKey="shipments"
              name="Shipments"
              fill={C.cyan}
              radius={[4, 4, 0, 0]}
            />
            <Line
              yAxisId="p"
              dataKey="onTimePct"
              name="On time"
              stroke={C.green}
              strokeWidth={2.5}
              connectNulls
            />
          </ComposedChart>
        </Chart>
      </Card>
    </div>
  );
}

/**
 * Management: the figures a manager needs, laid out like a logistics dashboard — Overview
 * (KPIs, status, mode, port), Routes & Ports (profit and on-time by port, the country map),
 * Clients (revenue, profit, margin, on-time) and Trends (the
 * year month by month). Filters: month or year, client, import / export.
 */
export function ManagementPage() {
  const lookups = useLookups();
  const [params, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const month = params.get('month') ?? '';
  const year = Number(params.get('year')) || thisYear;
  const clientId = params.get('clientId') ?? '';
  const direction = (params.get('direction') ?? '') as '' | 'IMPORT' | 'EXPORT';
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'overview');
  const q = {
    ...(month ? { month } : { year }),
    ...(clientId ? { clientId } : {}),
    ...(direction ? { direction } : {}),
  };
  const data = useManagement(q);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const d = data.data;
  const go = (id: Tab) => {
    setTab(id);
    set('tab', id === 'overview' ? '' : id);
  };
  const f: AnalyticsFilters = d
    ? {
        from: d.period.from,
        to: d.period.to,
        clientId: clientId ? [clientId] : undefined,
        direction: direction || undefined,
      }
    : {};

  return (
    <section className={`view active ${s.page}`}>
      <ErrorBanner error={data.error} />
      <div className={s.bar}>
        <div className={s.tabs} role="tablist" aria-label="Management views">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={s.tab}
              onClick={() => go(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={s.filters}>
          <MonthInput
            value={month}
            onChange={(m) => set('month', m)}
            placeholder="Whole year"
            aria-label="Month"
          />
          {!month && (
            <select
              className={s.select}
              value={year}
              onChange={(e) => set('year', e.target.value)}
              aria-label="Year"
            >
              {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
          <select
            className={s.select}
            value={clientId}
            onChange={(e) => set('clientId', e.target.value)}
            aria-label="Client"
          >
            <option value="">All clients</option>
            {lookups.data?.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            className={s.select}
            value={direction}
            onChange={(e) => set('direction', e.target.value)}
            aria-label="Import or export"
          >
            <option value="">Import & export</option>
            <option value="IMPORT">Import</option>
            <option value="EXPORT">Export</option>
          </select>
        </div>
      </div>
      {d && (
        <p className={s.period}>
          {d.period.label} · compared with {d.previous.label}
        </p>
      )}
      {!d ? (
        <div className={s.loading}>Loading…</div>
      ) : tab === 'overview' ? (
        <Overview d={d} f={f} go={go} />
      ) : tab === 'routes' ? (
        <Routes d={d} f={f} />
      ) : tab === 'clients' ? (
        <Clients d={d} />
      ) : tab === 'process' ? (
        <Process d={d} />
      ) : (
        <Trends d={d} />
      )}
    </section>
  );
}
