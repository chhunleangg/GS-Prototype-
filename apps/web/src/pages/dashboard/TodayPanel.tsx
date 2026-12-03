import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { KpiResponse, MyWorkJob } from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useMyWork } from '../../features/admin';
import { useSealPlans } from '../../features/hooks';
import { loadStatus, phnomPenhNow } from '../sealplans/loadStatus';
import { pendingQuery } from './KpiRow';
import s from './TodayPanel.module.css';

const PP = 'Asia/Phnom_Penh';
const day = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: PP }).format(new Date(iso));
const short = (ymd: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${ymd}T00:00:00Z`),
  );
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const svg = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width={18}
    height={18}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const ICON = {
  clock: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>,
  ),
  ship: svg(
    <>
      <path d="M2 20a2.4 2.4 0 0 0 4 0 2.4 2.4 0 0 1 4 0 2.4 2.4 0 0 0 4 0 2.4 2.4 0 0 1 4 0 2.4 2.4 0 0 0 4 0" />
      <path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76" />
      <path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6M12 10v4M12 2v3" />
    </>,
  ),
  shield: svg(
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="M12 8v4M12 16h.01" />
    </>,
  ),
  seal: svg(
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>,
  ),
  invoice: svg(
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M16 13H8M16 17H8" />
    </>,
  ),
  check: svg(<path d="m5 12 5 5 9-10" />),
  chevron: svg(<path d="m9 6 6 6-6 6" />),
};

type Tone = 'red' | 'amber' | 'blue';

/** One "needs attention" tile: a count, what it means in plain words, and where to act on it. */
function Tile({
  tone,
  icon,
  label,
  value,
  sub,
  to,
  loading,
}: {
  tone: Tone;
  icon: ReactNode;
  label: string;
  value: number;
  sub: string;
  to?: string | undefined;
  loading?: boolean;
}) {
  const clear = !loading && value === 0;
  const body = (
    <>
      <span className={s.tileTop}>
        <span className={s.tileIcon}>{clear ? ICON.check : icon}</span>
        <span className={s.tileLabel}>{label}</span>
      </span>
      <span className={s.tileValue}>{loading ? '–' : value.toLocaleString()}</span>
      <span className={s.tileSub}>{loading ? 'Loading…' : sub}</span>
    </>
  );
  const tone_ = clear ? 'clear' : tone;
  return to && !clear ? (
    <Link to={to} className={`${s.tile} ${s.tileLink}`} data-tone={tone_}>
      {body}
    </Link>
  ) : (
    <div className={s.tile} data-tone={tone_}>
      {body}
    </div>
  );
}

function DueChip({ job }: { job: MyWorkJob }) {
  if (!job.dueAt) return <span className={s.due}>No date</span>;
  if (job.overdue) {
    const late = Math.max(
      1,
      Math.round((Date.parse(day(new Date().toISOString())) - Date.parse(day(job.dueAt))) / 864e5),
    );
    return <span className={`${s.due} ${s.dueLate}`}>{plural(late, 'day')} late</span>;
  }
  if (job.dueToday) return <span className={`${s.due} ${s.dueToday}`}>Today</span>;
  return <span className={s.due}>{short(day(job.dueAt))}</span>;
}

/**
 * The top of the Overview: what the team has to act on right now, in plain words. Each tile
 * opens the list to act on; below, the most urgent jobs and the open alerts.
 * Always "now", whatever month the Overview's figures below are showing.
 */
export function TodayPanel({
  kpis,
  period,
}: {
  kpis: KpiResponse | undefined;
  /** The Overview's period ("November 2026"), which the customs figure covers. */
  period: string;
}) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const canWork = can('followups:read');
  const canSeal = can('sealplans:read');
  const work = useMyWork();
  const now = phnomPenhNow();
  const seals = useSealPlans({ year: Number(now.date.slice(0, 4)) }, canSeal);
  const w = canWork ? work.data : undefined;

  // Seal plans: containers to load before the Friday 12:00 cut-off, or to verify.
  const sealStates = canSeal ? (seals.data ?? []).map((r) => loadStatus(r, now).state) : [];
  const missed = sealStates.filter((x) => x === 'missed' || x === 'late-plan').length;
  const dueSoon = sealStates.filter((x) => x === 'due').length;
  const verify = sealStates.filter((x) => x === 'verify').length;
  const sealTotal = missed + dueSoon + verify;

  const overdue = w?.jobs.filter((j) => j.overdue) ?? [];
  const today = w?.jobs.filter((j) => j.dueToday && !j.overdue) ?? [];
  const urgent = [...overdue, ...today].slice(0, 8);
  const notInvoiced = w ? w.notInvoiced.import + w.notInvoiced.export : 0;
  const unbilledDir =
    w && w.notInvoiced.import === 0 && w.notInvoiced.export > 0 ? 'export' : 'import';
  const arriving = w?.arriving;
  const alerts = (w?.alerts ?? []).slice(0, 6);

  return (
    <section className={s.wrap} aria-labelledby="ov-today">
      <header className={s.head}>
        <h2 id="ov-today">Needs attention</h2>
      </header>

      <div className={s.tiles}>
        {canWork && (
          <Tile
            tone="red"
            icon={ICON.clock}
            label="Late or due today"
            value={overdue.length + today.length}
            sub={
              overdue.length + today.length
                ? `${overdue.length} late · ${today.length} due today`
                : 'Nothing late'
            }
            to="/followup"
            loading={work.isLoading}
          />
        )}
        {canWork && (
          <Tile
            tone="blue"
            icon={ICON.ship}
            label="Arriving in 3 days"
            value={arriving?.shipments ?? 0}
            sub={
              arriving?.shipments
                ? [
                    arriving.containers && plural(arriving.containers, 'container'),
                    arriving.lcl && `${arriving.lcl} LCL`,
                    arriving.air && `${arriving.air} air`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Imports due at port'
                : 'No imports due at port'
            }
            to="/followup"
            loading={work.isLoading}
          />
        )}
        <Tile
          tone="amber"
          icon={ICON.shield}
          label="Customs not cleared"
          value={kpis?.clearancePending ?? 0}
          sub={
            kpis?.clearancePending ? `${period} · waiting for clearance` : `All cleared · ${period}`
          }
          to={kpis ? `/plans?${pendingQuery(kpis.period)}` : undefined}
          loading={!kpis}
        />
        {canSeal && (
          <Tile
            tone={missed ? 'red' : 'amber'}
            icon={ICON.seal}
            label="Container loading"
            value={sealTotal}
            sub={
              sealTotal
                ? [
                    missed && `${missed} missed cut-off`,
                    dueSoon && `${dueSoon} due by Fri 12:00`,
                    verify && `${verify} seals to check`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'All on schedule'
            }
            to="/seal-plans"
            loading={seals.isLoading}
          />
        )}
        {canWork && (
          <Tile
            tone="amber"
            icon={ICON.invoice}
            label="Done, not invoiced"
            value={notInvoiced}
            sub={
              notInvoiced
                ? `${w!.notInvoiced.import} import · ${w!.notInvoiced.export} export`
                : 'Every finished job invoiced'
            }
            to={`/plans/${unbilledDir}?billing=UNBILLED&month=all`}
            loading={work.isLoading}
          />
        )}
      </div>

      {canWork && (
        <div className={s.lists}>
          <div className={`card ${s.panel}`}>
            <div className={s.panelHead}>
              <h3>Late and due today</h3>
              <Link to="/followup" className={s.more}>
                All follow-ups {ICON.chevron}
              </Link>
            </div>
            {work.isLoading ? (
              <p className={s.empty}>Loading…</p>
            ) : urgent.length === 0 ? (
              <p className={s.empty}>
                <span className={s.okIcon}>{ICON.check}</span>Nothing late or due today.
              </p>
            ) : (
              <ul className={s.jobs}>
                {urgent.map((j) => (
                  <li key={j.followUpId}>
                    <button
                      type="button"
                      className={s.job}
                      onClick={() => navigate(`/plans/${j.shipmentId}`)}
                    >
                      <DueChip job={j} />
                      <span className={s.jobMain}>
                        <b>
                          {j.reference} · {j.clientCode}
                        </b>
                        <span>{j.stage}</span>
                      </span>
                      <span className={s.jobSide}>
                        {j.direction === 'IMPORT' ? 'Import' : 'Export'}
                        {j.keyDate && ` · ${j.keyDateLabel} ${short(day(j.keyDate))}`}
                      </span>
                    </button>
                  </li>
                ))}
                {overdue.length + today.length > urgent.length && (
                  <li className={s.moreRow}>
                    <Link to="/followup">
                      +{overdue.length + today.length - urgent.length} more in Follow Up
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </div>

          <div className={`card ${s.panel}`}>
            <div className={s.panelHead}>
              <h3>Alerts</h3>
            </div>
            {work.isLoading ? (
              <p className={s.empty}>Loading…</p>
            ) : alerts.length === 0 ? (
              <p className={s.empty}>
                <span className={s.okIcon}>{ICON.check}</span>No alerts.
              </p>
            ) : (
              <ul className={s.alerts}>
                {alerts.map((a, i) => {
                  const inner = (
                    <>
                      <span className={s.dot} data-sev={a.severity} aria-hidden />
                      <span className={s.jobMain}>
                        <b>{a.title}</b>
                        <span>{a.detail}</span>
                      </span>
                    </>
                  );
                  return (
                    <li key={`${a.kind}-${a.shipmentId ?? i}`}>
                      {a.shipmentId ? (
                        <Link to={`/plans/${a.shipmentId}`} className={s.alert}>
                          {inner}
                        </Link>
                      ) : (
                        <div className={s.alert}>{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
