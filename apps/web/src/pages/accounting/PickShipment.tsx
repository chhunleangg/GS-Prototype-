import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BackLink, backRow } from '../../components/BackLink';
import type { BillingDocType } from '@gs/shared';
import { useCreateInvoiceSet, useEligible, usePrepareEligible } from '../../features/accounting';
import { useToast } from '../../components/Toast';
import { useLookups } from '../../features/hooks';
import { ErrorBanner, ui } from '../../components/ui';
import { fmtDate } from '../../lib/format';
import { AddNewSelect } from '../plans/AddNewSelect';
import { DOC_CONFIG } from './docConfig';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** The last day of a YYYY-MM month (a monthly-fee document's date). */
const monthEnd = (m: string) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
  return d.toISOString().slice(0, 10);
};

/**
 * A new tax invoice, DIS or debit note starts from a shipment: choose the client, the month
 * and the Declare No. Every declared shipment of every client without that document yet is
 * listed, with or without a record summary from Operations; one without takes its number
 * when the document is saved. Everything else fills in from the shipment.
 */
export function PickShipment({ type }: { type: 'tax-invoices' | 'disbursements' | 'debit-notes' }) {
  const cfg = DOC_CONFIG[type as BillingDocType];
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const lookups = useLookups();
  const list = useEligible(type);
  const prepare = usePrepareEligible(type);
  const makeSet = useCreateInvoiceSet();
  const toast = useToast();
  const [picked, setPicked] = useState('');
  const [onlySummary, setOnlySummary] = useState(false);
  const [clientId, setClientId] = useState('');
  const [month, setMonth] = useState('');
  const rows = (list.data ?? []).filter(
    (r) =>
      (!clientId || r.clientId === clientId) &&
      (!month || r.invDate.startsWith(month)) &&
      (!onlySummary || r.approved),
  );
  const withoutNumber = rows.filter((r) => !r.number).length;
  const clients = (lookups.data?.clients ?? []).filter((c) =>
    (list.data ?? []).some((r) => r.clientId === c.id),
  );
  // Months with shipments waiting, plus this month and last (for a monthly-fee document).
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' })
    .format(new Date())
    .slice(0, 7);
  const prev = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 2, 1))
    .toISOString()
    .slice(0, 7);
  const months = [
    ...new Set([...(list.data ?? []).map((r) => r.invDate.slice(0, 7)), prev, now]),
  ].sort((a, b) => b.localeCompare(a));
  const pickedRow = rows.find((x) => (x.recordId ?? x.declarationId) === picked);
  // The whole set: Tax Invoice + Disbursement + Debit Note drafts for the shipment, then open
  // the one of this page's type (or the first made).
  const createAll = () => {
    if (!pickedRow) return;
    makeSet.mutate(
      pickedRow.recordId
        ? { recordId: pickedRow.recordId }
        : { declarationId: pickedRow.declarationId },
      {
        onSuccess: ({ created, skipped }) => {
          const made = created
            .map((c) => c.number)
            .filter(Boolean)
            .join(', ');
          const notes = skipped.map((s) => s.reason).join('; ');
          toast(
            created.length
              ? `Drafts made: ${made}${notes ? `. Skipped: ${notes}` : ''}`
              : `Nothing made. ${notes}`,
          );
          const open = created.find((c) => c.type === type) ?? created[0];
          if (open) navigate(`/accounting/${open.type}/${open.id}`);
        },
      },
    );
  };
  const choose = (key: string) => {
    const r = rows.find((x) => (x.recordId ?? x.declarationId) === key);
    if (!r) return;
    if (r.recordId) return go({ recordId: r.recordId });
    // Not in the Monthly Ledger yet: its entry is made first.
    prepare.mutate(r.declarationId, { onSuccess: ({ recordId }) => go({ recordId }) });
  };
  const go = (query: Record<string, string>) => {
    const next = new URLSearchParams(query);
    const back = params.get('back');
    if (back) next.set('back', back);
    navigate(`/accounting/${type}/new?${next.toString()}`);
  };

  return (
    <section className="view active">
      <div className="shipment-create-container">
        <div className="create-top-bar">
          <div className={backRow}>
            <BackLink to={params.get('back') ?? `/accounting/${type}`} label="the previous page" />
            <div className="create-header-title">New {cfg.title.toLowerCase()}</div>
          </div>
        </div>
        <ErrorBanner error={list.error ?? prepare.error ?? makeSet.error} />
        <div className="cx-card">
          <div className="form-fields-grid">
            <div className="form-field-group">
              <label htmlFor="pk-client">Client</label>
              <select
                id="pk-client"
                className="form-select-box"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="">All clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field-group">
              <label htmlFor="pk-month">Month</label>
              <select
                id="pk-month"
                className="form-select-box"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              >
                <option value="">All months</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field-group" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="pk-declare">Declare No.</label>
              <AddNewSelect
                id="pk-declare"
                label="Declare no."
                placeholder={
                  list.isLoading
                    ? 'Loading…'
                    : prepare.isPending
                      ? 'Opening…'
                      : rows.length
                        ? `Choose a shipment (${rows.length})`
                        : 'No shipment is waiting for one'
                }
                options={rows.map((r) => ({
                  value: r.recordId ?? r.declarationId,
                  label: [
                    r.declareNo,
                    r.clientCode,
                    r.shipmentReference,
                    fmtDate(r.invDate),
                    r.hbl && r.hbl !== 'NON' ? r.hbl : '',
                    r.number ?? 'number given on save',
                    r.approved ? '' : 'no record summary',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                }))}
                value={picked}
                onChange={setPicked}
                disabled={!rows.length || prepare.isPending || makeSet.isPending}
              />
            </div>
          </div>
          {pickedRow && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <button
                type="button"
                className="btn-create-submit"
                onClick={createAll}
                disabled={makeSet.isPending || prepare.isPending}
              >
                {makeSet.isPending
                  ? 'Creating…'
                  : 'Create all 3: Tax Invoice + Disbursement + Debit Note'}
              </button>
              <button
                type="button"
                className="btn-cancel-shipment"
                onClick={() => choose(picked)}
                disabled={makeSet.isPending || prepare.isPending}
              >
                Only the {cfg.title.toLowerCase()}
              </button>
            </div>
          )}
          <label className="filter-check-item" style={{ marginTop: 12 }}>
            <input
              type="checkbox"
              checked={onlySummary}
              onChange={(e) => setOnlySummary(e.target.checked)}
            />
            Only shipments with an approved record summary
          </label>
          <p className={ui.dialogSub} style={{ marginTop: 8 }}>
            Every declared shipment of every client is listed until its {cfg.title.toLowerCase()} is
            made, with or without a record summary. Without one, enter the charges yourself
            {withoutNumber > 0 &&
              ` (${withoutNumber} have no number yet: it is given when you save)`}
            .
            {clientId && month && (
              <>
                {' '}
                Not for a shipment (e.g. a monthly fee)?{' '}
                <button
                  type="button"
                  className="filter-mini-link"
                  onClick={() => go({ clientId, date: monthEnd(month) })}
                >
                  Start one for {monthLabel(month)}
                </button>
                .
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
