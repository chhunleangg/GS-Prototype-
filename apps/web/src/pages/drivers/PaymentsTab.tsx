import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  driverPaymentInputSchema,
  PAYMENT_METHODS_FLEET,
  type DriverPaymentInput,
  type DriverRow,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useAddPayment, useDeletePayment, useDrivers, usePayments } from '../../features/fleet';
import { ErrorBanner, FieldError, Modal, TableState, ui } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { fmtDate, fmtMoney } from '../../lib/format';
import { formResolver } from '../../lib/zodForm';
import { today } from './fleetUi';
import d from './Drivers.module.css';
import { confirmDialog } from '../../components/Dialog';

/** What each driver is owed (trip costs − payments), and the payments made. */
export function PaymentsTab({ drivers }: { drivers: DriverRow[] }) {
  const { can } = useAuth();
  const editable = can('drivers:write');
  const payments = usePayments();
  const del = useDeletePayment();
  const [paying, setPaying] = useState<string | null>(null);
  const owed = drivers.filter((x) => x.trips > 0 || Number(x.paid) > 0);
  const total = owed.reduce((a, x) => a + Number(x.balance), 0);

  return (
    <>
      <div className={d.toolbar}>
        <span>
          Total owed to drivers: <b className={total > 0 ? d.warn : d.ok}>{fmtMoney(total)}</b>
        </span>
        <span className={d.grow} />
        {editable && (
          <button type="button" className="new-shipment-btn" onClick={() => setPaying('')}>
            + Record payment
          </button>
        )}
      </div>
      <table className={`data-table-clean ${d.table}`}>
        <thead>
          <tr>
            <th>Driver</th>
            <th className={d.num}>Trips</th>
            <th className={d.num}>Trip costs</th>
            <th className={d.num}>Paid</th>
            <th className={d.num}>Owed</th>
            {editable && <th aria-label="Pay" />}
          </tr>
        </thead>
        <tbody>
          {owed.length === 0 && (
            <tr>
              <td colSpan={editable ? 6 : 5} className={d.empty}>
                No trip costs yet. Enter them in Assign containers.
              </td>
            </tr>
          )}
          {owed.map((x) => (
            <tr key={x.id}>
              <td className={d.strong}>{x.fullName}</td>
              <td className={d.num}>{x.trips}</td>
              <td className={d.num}>{fmtMoney(x.tripCost)}</td>
              <td className={d.num}>{fmtMoney(x.paid)}</td>
              <td className={`${d.num} ${Number(x.balance) > 0 ? d.warn : d.ok}`}>
                {fmtMoney(x.balance)}
              </td>
              {editable && (
                <td style={{ textAlign: 'right' }}>
                  <button type="button" className={d.linkBtn} onClick={() => setPaying(x.id)}>
                    Pay
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <h4 style={{ margin: '22px 0 8px' }}>Payment history</h4>
      <ErrorBanner error={del.error} />
      <table className={`data-table-clean ${d.table}`}>
        <thead>
          <tr>
            <th>Date</th>
            <th>Driver</th>
            <th>Method · Ref.</th>
            <th>Note</th>
            <th className={d.num}>Amount</th>
            {editable && <th aria-label="Delete" />}
          </tr>
        </thead>
        <tbody>
          <TableState
            cols={editable ? 6 : 5}
            loading={payments.isLoading}
            error={payments.error}
            empty={payments.data?.length === 0}
            emptyText="No payments yet."
          />
          {payments.data?.map((p) => (
            <tr key={p.id}>
              <td>{fmtDate(p.paidOn)}</td>
              <td className={d.strong}>{p.driverName}</td>
              <td>
                {p.method}
                {p.reference ? ` · ${p.reference}` : ''}
              </td>
              <td className={d.muted}>{p.note ?? ''}</td>
              <td className={`${d.num} ${d.strong}`}>{fmtMoney(p.amount)}</td>
              {editable && (
                <td style={{ textAlign: 'right' }}>
                  <button
                    type="button"
                    className={d.linkBtn}
                    data-danger="true"
                    onClick={async () => {
                      if (
                        await confirmDialog(
                          `Delete the ${fmtMoney(p.amount)} payment to ${p.driverName}?`,
                        )
                      )
                        del.mutate(p.id);
                    }}
                  >
                    Delete
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {paying !== null && <PaymentModal driverId={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

export function PaymentModal({ driverId, onClose }: { driverId: string; onClose: () => void }) {
  const toast = useToast();
  const drivers = useDrivers();
  const add = useAddPayment();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<DriverPaymentInput>({
    resolver: formResolver(driverPaymentInputSchema),
    defaultValues: {
      driverId,
      paidOn: today(),
      amount: '',
      method: 'CASH',
      reference: '',
      note: '',
    },
  });
  const picked = drivers.data?.find((x) => x.id === watch('driverId'));
  const submit = handleSubmit(async (v) => {
    await add.mutateAsync(v);
    toast('Payment recorded.');
    onClose();
  });
  return (
    <Modal
      title="Record payment"
      sub={picked ? `${picked.fullName} · owed ${fmtMoney(picked.balance)}` : undefined}
      onClose={onClose}
      width={560}
    >
      <ErrorBanner error={add.error} />
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-fields-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-field-group" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="pay-driver">Driver</label>
            <select id="pay-driver" className="form-select-box" {...register('driverId')}>
              <option value="">Choose…</option>
              {drivers.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.fullName}
                </option>
              ))}
            </select>
            <FieldError message={errors.driverId?.message} />
          </div>
          <div className="form-field-group">
            <label htmlFor="pay-date">Date paid</label>
            <input id="pay-date" type="date" className="form-field-box" {...register('paidOn')} />
            <FieldError message={errors.paidOn?.message} />
          </div>
          <div className="form-field-group">
            <label htmlFor="pay-amt">Amount ($)</label>
            <input
              id="pay-amt"
              inputMode="decimal"
              className="form-field-box"
              {...register('amount')}
            />
            <FieldError message={errors.amount?.message} />
          </div>
          <div className="form-field-group">
            <label htmlFor="pay-method">Method</label>
            <select id="pay-method" className="form-select-box" {...register('method')}>
              {PAYMENT_METHODS_FLEET.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field-group">
            <label htmlFor="pay-ref">Reference</label>
            <input id="pay-ref" className="form-field-box" {...register('reference')} />
          </div>
          <div className="form-field-group" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="pay-note">Note</label>
            <input id="pay-note" className="form-field-box" {...register('note')} />
          </div>
        </div>
        <div className={ui.actions}>
          <button type="button" className="btn-cancel-shipment" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-create-submit" disabled={add.isPending}>
            {add.isPending ? 'Saving…' : 'Record payment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
