import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { vatLabel, type LedgerRow, type LedgerSummary } from '@gs/shared';
import { useLedger, useLedgerColumnValues } from '../../features/accounting';
import { useLookups } from '../../features/hooks';
import { Pager, TableState, ui } from '../../components/ui';
import { CheaPill, Pill } from '../../components/StatusPill';
import { useToast } from '../../components/Toast';
import { downloadFile } from '../../lib/files';
import { fmtDate, fmtNum } from '../../lib/format';
import { icons } from '../../layout/icons';
import { SearchBox } from '../../components/SearchBox';
import { HeaderFilter } from '../../components/HeaderFilter';
import { useHeaderFilters } from '../../components/useHeaderFilters';
import { StatTile, StatTiles } from '../../components/StatTiles';
import { ColumnPicker } from '../../components/ColumnPicker';
import { useColumnPrefs } from '../../components/useColumnPrefs';
import { LedgerModal } from './LedgerModal';
import { ClearFeePayments } from './ClearFeePayments';
import l from './LedgerPage.module.css';

const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date()).slice(0, 7);
const m = (v: string) => fmtNum(v, 2);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** 2026-08-22 → Saturday (the date is a plain calendar day, so read it as UTC). */
const weekday = (iso: string | null | undefined) =>
  iso ? (WEEKDAYS[new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay()] ?? '-') : '-';
const CHEA_LABEL: Record<string, string> = { PAID: 'Paid', UNPAID: 'Unpaid', NA: 'N/A' };
const money = { kind: 'number', align: 'right', format: m } as const;
const asDate = { kind: 'date', format: fmtDate } as const;

/** The column groups, left to right, each with its accent colour. */
const GROUPS = [
  { key: 'shipment', label: 'Shipment', color: 'var(--accent-blue)' },
  { key: 'documents', label: 'Documents', color: 'var(--accent-cyan)' },
  { key: 'costs', label: 'Costs', color: 'var(--accent-amber)' },
  { key: 'billed', label: 'Billed to client', color: 'var(--accent-emerald)' },
  { key: 'result', label: 'Result', color: 'var(--text-secondary)' },
] as const;
type GroupKey = (typeof GROUPS)[number]['key'];
type MoneyKey = Exclude<keyof LedgerSummary, 'rows' | 'unpaid'>;

/** The table's columns, keyed as the API's header filters, in their groups. */
const COLUMNS: {
  key: string;
  label: string;
  group: GroupKey;
  kind?: 'number' | 'date';
  align?: 'right';
  format?: (v: string) => string;
  /** The row's amount for a money column (summed in the Total row). */
  amount?: MoneyKey;
}[] = [
  { key: 'declareNo', label: 'Declare', group: 'shipment' },
  { key: 'declareDate', label: 'Date', group: 'shipment', ...asDate },
  { key: 'client', label: 'Client', group: 'shipment' },
  // One column: the port code (PNH04) says it all; its number and name are on hover.
  { key: 'portCode', label: 'Port', group: 'shipment' },
  { key: 'inv', label: 'INV', group: 'documents' },
  { key: 'dis', label: 'Disbursement', group: 'documents' },
  { key: 'dn', label: 'DN', group: 'documents' },
  { key: 'invDate', label: 'Date (INV)', group: 'documents', ...asDate },
  {
    key: 'exchangeRate',
    label: 'Exchange Rate',
    group: 'documents',
    ...money,
    format: (v) => fmtNum(v, 0),
  },
  { key: 'weekday', label: 'Weekday', group: 'documents' },
  { key: 'clearFee', label: 'Clear Fee', group: 'costs', ...money, amount: 'clearFee' },
  { key: 'thc', label: 'THC', group: 'costs', ...money, amount: 'thc' },
  { key: 'otherPay', label: 'Other Pay', group: 'costs', ...money, amount: 'otherPay' },
  { key: 'commission', label: 'CM', group: 'costs', ...money, amount: 'commission' },
  { key: 'invRevenue', label: 'INV (Revenue)', group: 'billed', ...money, amount: 'invRevenue' },
  { key: 'disTotal', label: 'DIS (Formula)', group: 'billed', ...money, amount: 'disTotal' },
  { key: 'vat', label: 'VAT', group: 'billed', ...money, amount: 'vat' },
  { key: 'dnTotal', label: 'DN Total', group: 'billed', ...money, amount: 'dnTotal' },
  { key: 'netProfit', label: 'Net Profit', group: 'result', ...money, amount: 'netProfit' },
  { key: 'chea', label: 'Broker Payment', group: 'result', format: (v) => CHEA_LABEL[v] ?? v },
  { key: 'mark', label: 'Mark', group: 'result' },
];
/** Declare no. and net profit always show; the rarely read ones start hidden. */
const LOCKED = ['declareNo', 'netProfit'];
const DEFAULT_HIDDEN = ['portCode', 'exchangeRate', 'weekday'];
const PICKER_GROUPS = GROUPS.map((g) => ({
  ...g,
  columns: COLUMNS.filter((c) => c.group === g.key),
}));
const sum = (t: LedgerSummary, keys: MoneyKey[]) =>
  keys.reduce((a, k) => a + Number(t[k]), 0).toFixed(2);
const docNo = (
  r: LedgerRow,
  type: 'tax-invoices' | 'disbursements' | 'debit-notes',
  value: string | null,
) => {
  const d = r.documents.find((x) => x.type === type && x.number === value && x.status !== 'VOID');
  if (!value) return '-';
  return d ? (
    <Link
      to={`/accounting/${type}/${d.id}`}
      onClick={(e) => e.stopPropagation()}
      style={{ color: 'var(--accent-primary)', fontWeight: 600 }}
    >
      {value}
    </Link>
  ) : (
    value
  );
};

export function LedgerPage() {
  const toast = useToast();
  const lookups = useLookups();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<LedgerRow | null>(null);
  const header = useHeaderFilters(params, setParams);
  const sort = params.get('sort') ?? undefined;
  // Period: a month (default) or a whole year (?year=2026, Jan–Dec).
  const year = params.get('year');
  const month = year ? '' : (params.get('month') ?? thisMonth());
  const currentYear = Number(thisMonth().slice(0, 4));
  const years = Array.from({ length: 8 }, (_, i) => String(currentYear + 1 - i));
  const q = {
    month: month || undefined,
    year: year || undefined,
    clientId: params.get('clientId') || undefined,
    cheaStatus: params.get('chea') || undefined,
    q: params.get('q') || undefined,
    filters: header.raw,
    page: Number(params.get('page') ?? 1),
    pageSize: Number(params.get('pageSize') ?? 50),
    sort,
  };
  const list = useLedger(q);
  // The open header filter's values come from the list's other filters, not the page.
  const { page: _page, pageSize: _size, sort: _sort, ...valuesQuery } = q;
  const colValues = useLedgerColumnValues(header.openCol, valuesQuery);
  const t = list.data?.totals;
  // "VAT 10%" while every row shown has the same percent; just "VAT" across a rate change.
  const vatRates = new Set((list.data?.data ?? []).map((r) => Number(r.vatRate)));
  const vatHead = vatRates.size === 1 ? vatLabel([...vatRates][0]) : 'VAT';
  const prefs = useColumnPrefs('ledger.columns', DEFAULT_HIDDEN, LOCKED);
  const cols = COLUMNS.filter((c) => prefs.isVisible(c.key));
  // The group header: each group spans its visible columns; the first column of each group
  // gets a divider on its left.
  const groupSpans = GROUPS.map((g) => ({
    ...g,
    span: cols.filter((c) => c.group === g.key).length,
  })).filter((g) => g.span > 0);
  const startsGroup = new Set(
    cols.filter((c, i) => i > 0 && cols[i - 1]!.group !== c.group).map((c) => c.key),
  );
  const cellClass = (c: (typeof COLUMNS)[number]) =>
    [
      c.align === 'right' && l.num,
      startsGroup.has(c.key) && l.groupStart,
      c.key === 'declareNo' && l.stick,
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  /** A money cell: right-aligned, zero muted, a loss in red. */
  const amountCell = (v: string, strong = false) => {
    const n = Number(v);
    return (
      <span className={n === 0 ? l.zero : n < 0 ? l.neg : strong ? l.strong : undefined}>
        {m(v)}
      </span>
    );
  };
  const cell = (r: LedgerRow, key: string): ReactNode => {
    switch (key) {
      case 'declareNo':
        return <span className="val-bold">{r.declareNo}</span>;
      case 'declareDate':
        return fmtDate(r.declareDate);
      case 'client':
        return <span title={r.clientName}>{r.clientCode}</span>;
      case 'portCode':
        return (
          <span
            title={
              [r.portNo && `No. ${r.portNo}`, r.portName].filter(Boolean).join(' · ') || undefined
            }
          >
            {r.portCode ?? '-'}
          </span>
        );
      case 'inv':
        return r.invNo ? docNo(r, 'tax-invoices', r.invNo) : <Pill tone="pending">Non</Pill>;
      case 'dis':
        return docNo(r, 'disbursements', r.disNo);
      case 'dn':
        return docNo(r, 'debit-notes', r.dnNo);
      case 'invDate':
        return fmtDate(r.invDate);
      case 'exchangeRate':
        return fmtNum(r.exchangeRate, 0);
      case 'weekday':
        return weekday(r.invDate);
      // Clear Fee is blank, not 0.00, when there is no broker credit note.
      case 'clearFee':
        return r.cheaStatus === 'NA' ? '' : amountCell(r.clearFee);
      case 'netProfit':
        return amountCell(r.netProfit, true);
      case 'chea':
        // No broker credit note (no clear fee): nothing to pay broker, left blank.
        return r.cheaStatus !== 'NA' && <CheaPill status={r.cheaStatus} />;
      case 'mark':
        return (
          <span className={l.mark} title={r.mark ?? undefined}>
            {r.mark || '-'}
          </span>
        );
      default: {
        const col = COLUMNS.find((c) => c.key === key);
        return col?.amount ? amountCell(r[col.amount]) : null;
      }
    }
  };
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v || k === 'month') next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const setPeriod = (p: { month: string } | { year: string }) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if ('year' in p) {
      next.delete('month');
      next.set('year', p.year);
    } else {
      next.delete('year');
      next.set('month', p.month);
    }
    setParams(next, { replace: true });
  };

  return (
    <section className={`view active ${l.fill}`}>
      <div className="card">
        <div className={l.filters}>
          <select
            className={ui.input}
            value={year ? 'year' : 'month'}
            onChange={(e) =>
              e.target.value === 'year'
                ? setPeriod({ year: (month || thisMonth()).slice(0, 4) })
                : setPeriod({
                    // Back to this month if it's the year being viewed, else that year's January.
                    month: year && !thisMonth().startsWith(year) ? `${year}-01` : thisMonth(),
                  })
            }
            aria-label="View by"
          >
            <option value="month">Monthly</option>
            <option value="year">Yearly</option>
          </select>
          {year ? (
            <select
              className={ui.input}
              value={year}
              onChange={(e) => setPeriod({ year: e.target.value })}
              aria-label="Year"
            >
              {(years.includes(year) ? years : [year, ...years]).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="month"
              className={ui.input}
              value={month}
              onChange={(e) => set('month', e.target.value)}
              aria-label="Month"
            />
          )}
          <span className={l.divider} aria-hidden="true" />
          <select
            className={ui.input}
            value={q.clientId ?? ''}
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
            className={ui.input}
            value={q.cheaStatus ?? ''}
            onChange={(e) => set('chea', e.target.value)}
            aria-label="Broker payment"
          >
            <option value="">Paid &amp; unpaid</option>
            <option value="UNPAID">Unpaid</option>
            <option value="PAID">Paid</option>
          </select>
          <SearchBox
            className={l.search}
            placeholder="Search declare, INV or DN no…"
            defaultValue={q.q}
            onChange={(e) => set('q', e.target.value.trim())}
            aria-label="Search"
          />
          {(header.active || sort) && (
            <button
              type="button"
              className={ui.ghostBtn}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.delete('f');
                next.delete('sort');
                next.delete('page');
                setParams(next, { replace: true });
              }}
            >
              Clear filters
            </button>
          )}
          <div className={l.actions}>
            <ColumnPicker groups={PICKER_GROUPS} prefs={prefs} />
            <button
              type="button"
              className={l.export}
              onClick={() =>
                downloadFile('/accounting/ledger/export.xlsx', {
                  month: month || undefined,
                  year: year || undefined,
                  clientId: q.clientId,
                  filters: header.raw,
                  sort,
                }).catch(() => toast('Export failed.'))
              }
            >
              {icons.download({})}
              Export Excel
            </button>
          </div>
        </div>
        {t && (
          <StatTiles columns={9}>
            <StatTile label="Entries" value={fmtNum(t.rows)} />
            <StatTile
              label="Billed (INV + DIS + DN)"
              value={`$${m(sum(t, ['invRevenue', 'disTotal', 'dnTotal']))}`}
              hint={`INV ${m(t.invRevenue)} · DIS ${m(t.disTotal)} · DN ${m(t.dnTotal)}`}
              span={2}
            />
            <StatTile
              label="Costs"
              value={`$${m(sum(t, ['clearFee', 'thc', 'commission', 'otherPay']))}`}
              hint={`Clear ${m(t.clearFee)} · THC ${m(t.thc)} · CM ${m(t.commission)} · Other ${m(t.otherPay)}`}
              span={2}
            />
            <StatTile
              label="Net profit"
              value={`$${m(t.netProfit)}`}
              tone={Number(t.netProfit) < 0 ? 'danger' : 'success'}
              hint="Billed − Costs"
              span={2}
              tooltip="(INV + DIS + DN) − (Clear fee + THC + CM + Other)"
            />
            <StatTile label={vatHead} value={`$${m(t.vat)}`} hint="Pass-through, not profit" />
            <StatTile
              label="Unpaid (broker)"
              value={t.unpaid}
              tone={t.unpaid > 0 ? 'warning' : undefined}
              hint={q.cheaStatus === 'UNPAID' ? 'Click to show all' : 'Click to filter'}
              pressed={q.cheaStatus === 'UNPAID'}
              onClick={() => set('chea', q.cheaStatus === 'UNPAID' ? '' : 'UNPAID')}
              tooltip={q.cheaStatus === 'UNPAID' ? 'Show all' : 'Show unpaid only'}
            />
          </StatTiles>
        )}
        <div className={`plans-table-scroll ${l.tableScroll}`}>
          <table className={`data-table-clean ${l.table}`}>
            <thead>
              <tr className={l.groupRow}>
                {groupSpans.map((g, i) => (
                  <th
                    key={g.key}
                    colSpan={g.span}
                    className={i > 0 ? l.groupStart : undefined}
                    style={{ '--group-color': g.color } as CSSProperties}
                  >
                    {g.label}
                  </th>
                ))}
              </tr>
              <tr>
                {cols.map((c) => (
                  <th key={c.key} className={cellClass(c)}>
                    <HeaderFilter
                      label={c.key === 'vat' ? vatHead : c.label}
                      kind={c.kind}
                      align={c.align}
                      format={c.format}
                      open={header.openCol === c.key}
                      onOpen={() => header.setOpenCol(c.key)}
                      onClose={header.close}
                      values={header.openCol === c.key ? colValues.data : undefined}
                      loading={colValues.isLoading}
                      selected={header.filters[c.key]}
                      sort={sort === c.key ? 'asc' : sort === `-${c.key}` ? 'desc' : undefined}
                      onApply={(kept) => header.apply(c.key, kept)}
                      onSort={(d) => set('sort', d === 'asc' ? c.key : `-${c.key}`)}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <TableState
                cols={cols.length}
                loading={list.isLoading}
                error={list.error}
                empty={list.data?.data.length === 0}
                emptyText="No ledger entries for these filters."
              />
              {list.data?.data.map((r) => (
                <tr
                  key={r.id}
                  className="plans-row-clickable"
                  tabIndex={0}
                  onClick={() => setOpen(r)}
                  onKeyDown={(e) => e.key === 'Enter' && setOpen(r)}
                >
                  {cols.map((c) => (
                    <td key={c.key} className={cellClass(c)}>
                      {cell(r, c.key)}
                    </td>
                  ))}
                </tr>
              ))}
              {t && t.rows > 0 && (
                <tr className={l.totalRow}>
                  {cols.map((c, i) => (
                    <td key={c.key} className={cellClass(c)}>
                      {c.amount ? amountCell(t[c.amount], true) : i === 0 ? 'Total' : ''}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {list.data && (
          <Pager
            {...list.data.meta}
            onPage={(p) => set('page', String(p))}
            onPageSize={(n) => set('pageSize', String(n))}
          >
            {month && <ClearFeePayments month={month} />}
          </Pager>
        )}
      </div>
      {open && <LedgerModal row={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
