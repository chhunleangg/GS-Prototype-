import { useState } from 'react';
import type { BrokerExpenseFigure, BrokerExpenseSummary } from '@gs/shared';
import { fmtMoney } from '../../lib/format';
import s from './BrokerSummary.module.css';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const ships = (n: number) => `${n.toLocaleString()} shipment${n === 1 ? '' : 's'}`;

type Tone = 'total' | 'paid' | 'owed' | 'wait' | 'missing';

function Tile({
  tone,
  label,
  value,
  sub,
  onClick,
}: {
  tone: Tone;
  label: string;
  value: string;
  sub: string;
  onClick?: (() => void) | undefined;
}) {
  const body = (
    <>
      <span className={s.label}>{label}</span>
      <span className={s.value}>{value}</span>
      <span className={s.sub}>{sub}</span>
    </>
  );
  return onClick ? (
    <button type="button" className={`${s.tile} ${s.link}`} data-tone={tone} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={s.tile} data-tone={tone}>
      {body}
    </div>
  );
}

const money = (f: BrokerExpenseFigure | undefined) => (f ? fmtMoney(f.amount) : '–');

/**
 * Credit Note headline: what clearance cost through the broker for the filters shown, how much
 * of it the company has paid, what is still to pay, what is waiting for accounting, and the
 * declared shipments with no credit note yet. "By month" shows the payments to the broker
 * (they cover every client together, by ledger month).
 */
export function BrokerSummary({
  data,
  loading,
  onStatus,
}: {
  data: BrokerExpenseSummary | undefined;
  loading: boolean;
  /** Filters the list below to one status (DRAFT, ISSUED). */
  onStatus: (status: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const d = data;
  const paidPct =
    d && Number(d.approved.amount) > 0
      ? Math.round((Number(d.paid.amount) / Number(d.approved.amount)) * 100)
      : null;

  return (
    <section className={s.wrap} aria-label="Broker expenses" aria-busy={loading}>
      <div className={s.tiles}>
        <Tile
          tone="total"
          label="Broker expenses"
          value={money(d?.expenses)}
          sub={d ? ships(d.expenses.count) : 'Loading…'}
        />
        <Tile
          tone="paid"
          label="Paid to broker"
          value={money(d?.paid)}
          sub={
            d ? `${ships(d.paid.count)}${paidPct !== null ? ` · ${paidPct}% of approved` : ''}` : ''
          }
        />
        <Tile
          tone="owed"
          label="Still to pay"
          value={money(d?.unpaid)}
          sub={d ? `${ships(d.unpaid.count)} approved, not paid` : ''}
        />
        <Tile
          tone="wait"
          label="Waiting for accounting"
          value={money(d?.waiting)}
          sub={
            d
              ? `${ships(d.waiting.count)} submitted${d.drafts.count ? ` · ${d.drafts.count} draft${d.drafts.count === 1 ? '' : 's'} (${fmtMoney(d.drafts.amount)})` : ''}`
              : ''
          }
          onClick={d?.waiting.count ? () => onStatus('ISSUED') : undefined}
        />
        <Tile
          tone="missing"
          label="No credit note yet"
          value={d ? d.missing.toLocaleString() : '–'}
          sub="Declared shipments"
        />
      </div>

      {!!d?.months.length && (
        <div className={s.months}>
          <button
            type="button"
            className={s.toggle}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? '▾' : '▸'} Payments to broker by month
          </button>
          {open && (
            <div className={s.scroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className={s.num}>Shipments</th>
                    <th className={s.num}>Broker expenses</th>
                    <th className={s.num}>Paid</th>
                    <th className={s.num}>Credit from before</th>
                    <th className={s.num}>Still to pay</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.months.map((m) => (
                    <tr key={m.month}>
                      <td>{monthName(m.month)}</td>
                      <td className={s.num}>{m.shipments}</td>
                      <td className={s.num}>{fmtMoney(m.fee)}</td>
                      <td className={s.num}>{fmtMoney(m.paid)}</td>
                      <td className={s.num}>{Number(m.carried) ? fmtMoney(m.carried) : '–'}</td>
                      <td className={`${s.num} ${Number(m.balance) ? s.owe : ''}`}>
                        {Number(m.balance) ? fmtMoney(m.balance) : '–'}
                      </td>
                      <td>
                        <span className={m.settled ? s.pillPaid : s.pillOwe}>
                          {m.settled ? 'Paid' : 'Unpaid'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
