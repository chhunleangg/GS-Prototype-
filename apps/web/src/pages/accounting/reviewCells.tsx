import { fmtDateFull } from '../../lib/format';
import s from './CreditNotesReview.module.css';

/**
 * Broker Payments and Expense to Clients rows, compacted: a main value with its detail under it,
 * so the table reads in six or seven columns instead of ten or eleven.
 */
export function ClientCell({
  name,
  direction,
}: {
  name: string;
  direction: 'IMPORT' | 'EXPORT' | null;
}) {
  return (
    <span className={s.stack}>
      <span className={s.client}>{name.toUpperCase()}</span>
      {direction && (
        <span className={`${s.sub} ${s.type} ${direction === 'IMPORT' ? s.imp : s.exp}`}>
          {direction}
        </span>
      )}
    </span>
  );
}

export function DeclareCell({ declareNo, date }: { declareNo: string | null; date: string }) {
  return (
    <span className={s.stack}>
      <span className={`${s.mono} ${s.strongText}`}>{declareNo ?? '-'}</span>
      <span className={s.sub}>{fmtDateFull(date)}</span>
    </span>
  );
}

export function ShipmentCell({
  quantity,
  port,
  mode,
}: {
  quantity: string | null;
  port: string | null;
  mode: string | null;
}) {
  const detail = [port?.toUpperCase(), mode].filter(Boolean).join(' · ');
  return (
    <span className={s.stack}>
      <span>{quantity ?? '-'}</span>
      {detail && <span className={s.sub}>{detail}</span>}
    </span>
  );
}
