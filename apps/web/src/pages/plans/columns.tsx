import type { ReactNode } from 'react';
import type { ShipmentListItem } from '@gs/shared';
import { fmtNum } from '../../lib/format';

export interface PlanColumn {
  key: string;
  label: string;
  render: (r: ShipmentListItem) => ReactNode;
  bold?: boolean;
  /** Export-side details (declare no.): left out of the Import list. */
  exportOnly?: boolean;
  /** Import-side details: left out of the Export list. */
  importOnly?: boolean;
  /** For the header filter: the sort wording, and how a value shows in its checklist. */
  kind?: 'number' | 'date';
  format?: (v: string) => string;
}

const dash = (v: ReactNode) => (v === null || v === undefined || v === '' ? '-' : v);

/** A list in one cell: the first `max` items, then "…" and how many more; all on hover. */
function ListMore({ items, max, title }: { items: string[]; max: number; title?: string }) {
  if (!items.length) return <>-</>;
  if (items.length <= max) return <>{items.join(', ')}</>;
  return (
    <span title={title ?? items.join(', ')}>
      {items.slice(0, max).join(', ')}, …{' '}
      <span className="invoice-more">+{items.length - max}</span>
    </span>
  );
}

/** A shipment's invoice numbers: the first three, then "…" and how many more; all on hover. */
export function InvoiceNos({ nos, max = 3 }: { nos: string[]; max?: number }) {
  return <ListMore items={nos} max={max} />;
}

/** Every container as "No / size", for the hover on the Ctnr No and Size cells. */
const ctnrList = (r: ShipmentListItem) =>
  r.containers.map((c) => `${c.containerNo}${c.size ? ` / ${c.size}` : ''}`).join(', ');

const declareNos = (r: ShipmentListItem) =>
  dash(r.declarations.map((d) => d.declareNo ?? 'Pending').join(', '));

/** Keep identity and tracking fields visible without expanding the shipment row. */
export const BASE_COLUMNS: PlanColumn[] = [
  { key: 'reference', label: 'Reference', render: (r) => r.reference, bold: true },
  // Hidden while the list is filtered to one client (every row would say the same).
  { key: 'client', label: 'Client', render: (r) => r.clientCode },
  { key: 'hbl', label: 'HBL No', render: (r) => dash(r.hblNo) },
  {
    key: 'ctnr',
    label: 'Ctnr No',
    render: (r) => (
      <ListMore items={r.containers.map((c) => c.containerNo)} max={1} title={ctnrList(r)} />
    ),
  },
  // Quantity with its unit (e.g. "120 PKGS"); sorted and filtered as a number.
  {
    key: 'qty',
    label: 'Qty',
    render: (r) =>
      r.quantity ? `${fmtNum(r.quantity)} ${r.quantityUnit ?? ''}`.trim() : '-',
    kind: 'number',
    format: (v) => fmtNum(v),
  },
  { key: 'declareNo', label: 'Declare No.', render: declareNos, exportOnly: true },
  // The list is ordered by declare date by default.
  // Forwarder and port by their codes (MAERSK, PNH04…); the full name on hover.
  {
    key: 'fwd',
    label: 'Forwarder',
    render: (r) =>
      r.forwarderName ? (
        <span title={r.forwarderName}>{(r.forwarderCode || r.forwarderName).toUpperCase()}</span>
      ) : (
        '-'
      ),
  },
  {
    key: 'clearance',
    label: 'Port',
    render: (r) =>
      r.clearancePortName ? (
        <span title={[r.clearancePortShortName, r.clearancePortName].filter(Boolean).join(' · ')}>
          {(r.clearancePortCode || r.clearancePortShortName || r.clearancePortName).toUpperCase()}
        </span>
      ) : (
        '-'
      ),
  },
];
