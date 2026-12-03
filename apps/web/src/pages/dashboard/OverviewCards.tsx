import { Link, useNavigate } from 'react-router-dom';
import { useLiveConsignments } from '../../features/analytics';
import { ShipmentStatusPill } from '../../components/StatusPill';
import { fmtDate } from '../../lib/format';
import { dash } from './parts';
import { InvoiceNos } from '../plans/columns';
export { KpiRow } from './KpiRow';

/*
 * The Overview's cards. Its charts (shipments, profit, clients, ports, forwarders, map) live
 * on the Management page; the Overview keeps the day's to-do, the month's totals and what is
 * on the move.
 */

/* ------------------------------ Live consignments ------------------------------ */

export function LiveConsignmentsCard() {
  const q = useLiveConsignments();
  const navigate = useNavigate();
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-header-row">
        <div>
          <h3>Live Consignments Tracking</h3>
        </div>
        <Link to="/plans" className="filter-btn">
          Open Shipping Plans
        </Link>
      </div>
      <div className="plans-table-scroll">
        <table className="data-table-clean">
          <thead>
            <tr>
              <th>Invoice No.</th>
              <th>Client</th>
              <th>Transport</th>
              <th>Forwarder</th>
              <th>Clearance Port</th>
              <th>ETA Port</th>
              <th>Shipment Status</th>
            </tr>
          </thead>
          <tbody>
            {q.isLoading && (
              <tr>
                <td colSpan={7}>
                  <div className={dash.skeleton} style={{ minHeight: 120 }} />
                </td>
              </tr>
            )}
            {!q.isLoading && !q.data?.length && (
              <tr>
                <td
                  colSpan={7}
                  style={{ textAlign: 'center', color: 'var(--text-tertiary)', padding: 24 }}
                >
                  Nothing in progress right now.
                </td>
              </tr>
            )}
            {q.data?.map((r) => (
              <tr
                key={r.id}
                className="plans-row-clickable"
                tabIndex={0}
                onClick={() => navigate(`/plans/${r.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/plans/${r.id}`)}
              >
                <td className="val-bold">
                  {r.invoiceNos.length ? <InvoiceNos nos={r.invoiceNos} /> : r.reference}
                </td>
                <td>{r.clientCode}</td>
                <td>{r.direction}</td>
                <td>{r.forwarderName ?? '-'}</td>
                <td>{r.clearancePortName ?? '-'}</td>
                <td>{fmtDate(r.eta)}</td>
                <td>
                  <ShipmentStatusPill status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
