import { useCallback, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BILLING_DOC_TYPES,
  type BillingDocType,
  type BillingDocStatus,
  type BillingListColumn,
  type BillingListFilters,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useDocColumnValues, useDocs } from '../../features/accounting';
import { useLookups } from '../../features/hooks';
import { Pager, TableState, ui } from '../../components/ui';
import { HeaderFilter, type SortDir } from '../../components/HeaderFilter';
import { SearchBox } from '../../components/SearchBox';
import { Pill } from '../../components/StatusPill';
import { fmtDate, fmtMoney } from '../../lib/format';
import { NotFoundPage } from '../NotFoundPage';
import { NewCreditNoteModal } from '../creditnoted/NewCreditNoteModal';
import { BILLING_SECTION_PATHS, BillingSections } from './billingParts';
import { DOC_CONFIG } from './docConfig';
import { ColumnPicker, type PickerGroup } from '../../components/ColumnPicker';
import { useColumnPrefs } from '../../components/useColumnPrefs';
import b from './Billing.module.css';
import d from './DocsListPage.module.css';

export const DOC_STATUS_PILL: Record<
  BillingDocStatus,
  { tone: 'completed' | 'pending' | 'exception'; label: string }
> = {
  DRAFT: { tone: 'pending', label: 'Draft' },
  ISSUED: { tone: 'completed', label: 'Issued' },
  VOID: { tone: 'exception', label: 'Cancelled' },
};

const MODE: Record<string, string> = { SEA: 'SEA', AIR: 'AIR', ROAD: 'TRUCK', RAIL: 'RAIL' };

/** The list's columns in groups: the document, its shipment (with ship columns), the amount. */
const docGroups = (shipCols: boolean): PickerGroup[] => [
  {
    key: 'document',
    label: 'Document',
    color: 'var(--accent-cyan)',
    columns: [
      { key: 'number', label: 'No.' },
      { key: 'date', label: 'Date' },
      { key: 'client', label: 'Client' },
      { key: 'billTo', label: 'Bill to' },
    ],
  },
  {
    key: 'shipment',
    label: 'Shipment',
    color: 'var(--accent-blue)',
    columns: [
      { key: 'declareNo', label: 'Declare No.' },
      ...(shipCols
        ? [
            { key: 'declareDate', label: 'Declare Date' },
            { key: 'quantity', label: 'Quantity' },
            { key: 'freight', label: 'Freight' },
          ]
        : []),
    ],
  },
  {
    key: 'amount',
    label: 'Amount',
    color: 'var(--accent-emerald)',
    columns: [
      { key: 'total', label: 'Total' },
      { key: 'status', label: 'Status' },
    ],
  },
];

/** The header filters kept in the URL (?f=…), so a filtered list survives a reload or a link. */
const readFilters = (raw: string | null): BillingListFilters => {
  try {
    return raw ? (JSON.parse(raw) as BillingListFilters) : {};
  } catch {
    return {};
  }
};

/** `base` is where rows link to: /accounting/<type>, or /credit-noted for the broker tab. */
export function DocsListPage({ type, base }: { type: string; base?: string }) {
  if (!(BILLING_DOC_TYPES as readonly string[]).includes(type)) return <NotFoundPage />;
  return <DocsList type={type as BillingDocType} base={base ?? `/accounting/${type}`} />;
}

function DocsList({ type, base }: { type: BillingDocType; base: string }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const lookups = useLookups();
  const cfg = DOC_CONFIG[type];
  const isCn = type === 'credit-notes';
  const canWrite = can(isCn ? 'creditnotes:write' : 'accounting:write');
  // Tax invoice, DIS and debit note lists also show the declare date, packages and freight.
  const shipCols = type === 'tax-invoices' || type === 'disbursements' || type === 'debit-notes';
  const [picking, setPicking] = useState(false);
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params.get('f'));
  const sort = (params.get('sort') as BillingListColumn | null) ?? undefined;
  const dir = (params.get('dir') as SortDir | null) ?? undefined;
  // The toolbar's filters; the header filters' value lists are fetched under these too.
  const listFilters = {
    q: params.get('q') || undefined,
    status: params.get('status') || undefined,
    clientId: params.get('clientId') || undefined,
    month: params.get('month') || undefined,
    filters: params.get('f') || undefined,
  };
  const q = {
    ...listFilters,
    page: Number(params.get('page') ?? 1),
    pageSize: Number(params.get('pageSize') ?? 50),
    sort,
    dir,
  };
  const list = useDocs(type, q);
  const setMany = (values: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(values)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in values)) next.delete('page');
    setParams(next, { replace: true });
  };
  const set = (k: string, v: string) => setMany({ [k]: v });

  // Header filters, Excel style: one open at a time, its values fetched when it opens.
  const [openCol, setOpenCol] = useState<BillingListColumn | null>(null);
  const close = useCallback(() => setOpenCol(null), []);
  const colValues = useDocColumnValues(type, openCol ?? '', listFilters, !!openCol);
  const anyHeader = Object.keys(filters).length > 0 || !!sort;
  // Columns, in groups; the picker hides any but No., Total and Status (remembered per type).
  // Bill to starts hidden (Client already names the customer); record summaries reuse that
  // column for Declare No., so it stays shown there.
  const prefs = useColumnPrefs(
    `docs.${type}.columns`,
    type === 'record-summaries' ? [] : ['billTo'],
    ['number', 'total', 'status'],
  );
  const groups = docGroups(shipCols);
  const show = (col: string) =>
    groups.some((g) => g.columns.some((c) => c.key === col)) && prefs.isVisible(col);
  const groupSpans = groups
    .map((g) => ({ ...g, span: g.columns.filter((c) => prefs.isVisible(c.key)).length }))
    .filter((g) => g.span > 0);
  const colCount = groupSpans.reduce((a, g) => a + g.span, 0);
  // The first shown column of every group but the first gets a divider on its left.
  const starts = new Set(
    groups
      .slice(1)
      .map((g) => g.columns.find((c) => prefs.isVisible(c.key))?.key)
      .filter(Boolean),
  );
  const cls = (col: string, extra?: string) =>
    [extra, starts.has(col) && d.groupStart, col === 'number' && d.stick]
      .filter(Boolean)
      .join(' ') || undefined;
  const head = (
    col: BillingListColumn,
    label: string,
    o: { kind?: 'number' | 'date'; align?: 'right'; format?: (v: string) => string } = {},
  ) => (
    <th className={cls(col)} style={o.align ? { textAlign: 'right' } : undefined}>
      <HeaderFilter
        label={label}
        kind={o.kind}
        align={o.align}
        format={o.format}
        open={openCol === col}
        onOpen={() => setOpenCol(col)}
        onClose={close}
        values={openCol === col ? colValues.data : undefined}
        loading={colValues.isLoading}
        selected={filters[col]}
        sort={sort === col ? dir : undefined}
        onApply={(kept) => {
          const { [col]: _old, ...others } = filters;
          const next: BillingListFilters = kept ? { ...others, [col]: kept } : others;
          setMany({ f: Object.keys(next).length ? JSON.stringify(next) : undefined });
        }}
        onSort={(d) => setMany({ sort: col, dir: d })}
      />
    </th>
  );
  return (
    <section className="view active view-fill">
      {BILLING_SECTION_PATHS.includes(base) && <BillingSections className={b.sectionsTop} />}
      <div className="card">
        <div className="card-header-row">
          <div>
            <h3>{isCn ? 'Credit Note' : `${cfg.title}s`}</h3>
          </div>
          <div className={ui.toolbar}>
            <SearchBox
              placeholder="Number, customer, declare no…"
              defaultValue={q.q}
              onChange={(e) => set('q', e.target.value.trim())}
              aria-label="Search"
            />
            <input
              type="month"
              className={ui.input}
              value={q.month ?? ''}
              onChange={(e) => set('month', e.target.value)}
              aria-label="Month"
            />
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
              value={q.status ?? ''}
              onChange={(e) => set('status', e.target.value)}
              aria-label="Status"
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="ISSUED">Issued</option>
              <option value="VOID">Cancelled</option>
            </select>
            {anyHeader && (
              <button
                type="button"
                className={ui.ghostBtn}
                onClick={() => setMany({ f: undefined, sort: undefined, dir: undefined })}
              >
                Clear filters
              </button>
            )}
            <ColumnPicker groups={groups} prefs={prefs} />
            {canWrite &&
              (isCn ? (
                <button type="button" className="new-shipment-btn" onClick={() => setPicking(true)}>
                  + New {cfg.title}
                </button>
              ) : (
                <Link to={`${base}/new`} className="new-shipment-btn">
                  + New {cfg.title}
                </Link>
              ))}
          </div>
        </div>
        <div className={`plans-table-scroll ${d.scroll}`}>
          <table className={`data-table-clean ${d.table}`}>
            <thead>
              <tr className={d.groupRow}>
                {groupSpans.map((g, i) => (
                  <th
                    key={g.key}
                    colSpan={g.span}
                    className={i > 0 ? d.groupStart : undefined}
                    style={{ '--group-color': g.color } as CSSProperties}
                  >
                    {g.label}
                  </th>
                ))}
              </tr>
              <tr>
                {show('number') && head('number', cfg.numberField ? 'No.' : 'Declare No.')}
                {show('date') && head('date', 'Date', { kind: 'date', format: fmtDate })}
                {show('client') && head('client', 'Client')}
                {show('billTo') &&
                  head('billTo', type === 'record-summaries' ? 'Declare No.' : 'Bill to')}
                {show('declareNo') && head('declareNo', 'Declare No.')}
                {show('declareDate') &&
                  head('declareDate', 'Declare Date', { kind: 'date', format: fmtDate })}
                {show('quantity') && head('quantity', 'Quantity')}
                {show('freight') && head('freight', 'Freight', { format: (v) => MODE[v] ?? v })}
                {head('total', 'Total', { kind: 'number', align: 'right', format: fmtMoney })}
                {head('status', 'Status', {
                  format: (v) => DOC_STATUS_PILL[v as BillingDocStatus]?.label ?? v,
                })}
              </tr>
            </thead>
            <tbody>
              <TableState
                cols={colCount}
                loading={list.isLoading}
                error={list.error}
                empty={list.data?.data.length === 0}
                emptyText={`No ${cfg.title.toLowerCase()}s yet.`}
              />
              {list.data?.data.map((r) => (
                <tr
                  key={r.id}
                  className="plans-row-clickable"
                  tabIndex={0}
                  onClick={() => navigate(`${base}/${r.id}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`${base}/${r.id}`)}
                >
                  {show('number') && (
                    <td className={cls('number', 'val-bold')}>{r.number ?? r.declareNo ?? '-'}</td>
                  )}
                  {show('date') && <td className={cls('date')}>{fmtDate(r.date)}</td>}
                  {show('client') && (
                    <td className={cls('client')} title={r.clientName}>
                      {r.clientCode}
                    </td>
                  )}
                  {show('billTo') && (
                    <td className={cls('billTo', d.ellipsis)} title={r.billTo ?? undefined}>
                      {r.billTo ?? '-'}
                    </td>
                  )}
                  {show('declareNo') && <td className={cls('declareNo')}>{r.declareNo ?? '-'}</td>}
                  {show('declareDate') && (
                    <td className={cls('declareDate')}>
                      {r.declareDate ? fmtDate(r.declareDate) : '-'}
                    </td>
                  )}
                  {show('quantity') && <td className={cls('quantity')}>{r.quantityText ?? '-'}</td>}
                  {show('freight') && (
                    <td className={cls('freight')}>
                      {r.transportMode ? (MODE[r.transportMode] ?? r.transportMode) : '-'}
                    </td>
                  )}
                  <td className={cls('total', d.money)}>{fmtMoney(r.total)}</td>
                  <td>
                    <Pill tone={DOC_STATUS_PILL[r.status].tone}>
                      {DOC_STATUS_PILL[r.status].label}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data && (
          <Pager
            {...list.data.meta}
            onPage={(p) => set('page', String(p))}
            onPageSize={(n) => set('pageSize', String(n))}
          />
        )}
      </div>
      {picking && <NewCreditNoteModal base={base} onClose={() => setPicking(false)} />}
    </section>
  );
}
