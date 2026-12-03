import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  driverInputSchema,
  FLEET_STATUSES,
  type DriverInput,
  type DriverRow,
  type VehicleRow,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useAssignments, useDeleteDriver, usePayments, useSaveDriver } from '../../features/fleet';
import { ErrorBanner, FieldError, Modal, TableState, ui } from '../../components/ui';
import { Pill } from '../../components/StatusPill';
import { SearchBox } from '../../components/SearchBox';
import { useToast } from '../../components/Toast';
import { fmtDate, fmtMoney } from '../../lib/format';
import { formResolver } from '../../lib/zodForm';
import f from '../plans/ShipmentForm.module.css';
import { FleetDocs } from './FleetDocs';
import { PaymentModal } from './PaymentsTab';
import { addDays, expiryText, expiryTone, today } from './fleetUi';
import d from './Drivers.module.css';
import { confirmDialog } from '../../components/Dialog';

export function DriversTab({
  drivers,
  vehicles,
  loading,
  error,
}: {
  drivers: DriverRow[];
  vehicles: VehicleRow[];
  loading: boolean;
  error: unknown;
}) {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<DriverRow | 'new' | null>(null);
  const shown = useMemo(() => {
    const t = q.toLowerCase();
    return drivers.filter((x) =>
      [x.fullName, x.phone, x.company, x.licenceNo, x.defaultPlateNo]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(t)),
    );
  }, [drivers, q]);

  return (
    <>
      <div className={d.toolbar}>
        <SearchBox
          grow
          placeholder="Search name, phone, company, plate…"
          defaultValue=""
          onChange={(e) => setQ(e.target.value.trim())}
          aria-label="Search drivers"
        />
        {can('drivers:write') && (
          <button type="button" className="new-shipment-btn" onClick={() => setOpen('new')}>
            + New driver
          </button>
        )}
      </div>
      <div className="plans-table-scroll">
        <table className={`data-table-clean ${d.table}`}>
          <thead>
            <tr>
              <th>Driver</th>
              <th>Phone</th>
              <th>Licence</th>
              <th>Company · Truck</th>
              <th>Files</th>
              <th className={d.num}>Trips</th>
              <th className={d.num}>Owed</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              cols={8}
              loading={loading}
              error={error}
              empty={!loading && shown.length === 0}
              emptyText={q ? 'No driver matches.' : 'No drivers yet. Add one with “+ New driver”.'}
            />
            {shown.map((x) => {
              const lic = expiryTone(x.licenceExpiry);
              const next = expiryTone(x.nextExpiry);
              return (
                <tr
                  key={x.id}
                  className="plans-row-clickable"
                  tabIndex={0}
                  onClick={() => setOpen(x)}
                  onKeyDown={(e) => e.key === 'Enter' && setOpen(x)}
                >
                  <td className={d.strong}>{x.fullName}</td>
                  <td>
                    <span className={d.stack}>
                      <span>{x.phone ?? '-'}</span>
                      {x.phone2 && <span className={d.sub}>{x.phone2}</span>}
                    </span>
                  </td>
                  <td>
                    <span className={d.stack}>
                      <span>{x.licenceNo ?? '-'}</span>
                      {x.licenceExpiry && (
                        <span
                          className={
                            lic === 'exception' ? d.bad : lic === 'pending' ? d.warn : d.sub
                          }
                        >
                          {fmtDate(x.licenceExpiry)} · {expiryText(x.licenceExpiry)}
                        </span>
                      )}
                    </span>
                  </td>
                  <td>
                    <span className={d.stack}>
                      <span>{x.company ?? '-'}</span>
                      <span className={d.sub}>{x.defaultPlateNo ?? ''}</span>
                    </span>
                  </td>
                  <td>
                    <span className={d.stack}>
                      <span>{x.docCount}</span>
                      {x.nextExpiry && next && (
                        <span className={next === 'exception' ? d.bad : d.warn}>
                          {expiryText(x.nextExpiry)}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={d.num}>{x.trips}</td>
                  <td className={`${d.num} ${Number(x.balance) > 0 ? d.warn : d.muted}`}>
                    {fmtMoney(x.balance)}
                  </td>
                  <td>
                    <Pill tone={x.status === 'ACTIVE' ? 'completed' : 'neutral'}>
                      {x.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                    </Pill>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && (
        <DriverModal
          driver={open === 'new' ? null : open}
          vehicles={vehicles}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

const TABS = ['Details', 'Documents', 'Trips & payments'] as const;

function DriverModal({
  driver,
  vehicles,
  onClose,
}: {
  driver: DriverRow | null;
  vehicles: VehicleRow[];
  onClose: () => void;
}) {
  const { can } = useAuth();
  const editable = can('drivers:write');
  const toast = useToast();
  const save = useSaveDriver();
  const del = useDeleteDriver();
  const [tab, setTab] = useState(0);
  const s = (v: string | null | undefined) => v ?? '';
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DriverInput>({
    resolver: formResolver(driverInputSchema),
    defaultValues: {
      fullName: s(driver?.fullName),
      phone: s(driver?.phone),
      phone2: s(driver?.phone2),
      idCardNo: s(driver?.idCardNo),
      licenceNo: s(driver?.licenceNo),
      licenceClass: s(driver?.licenceClass),
      licenceExpiry: s(driver?.licenceExpiry),
      company: s(driver?.company),
      defaultVehicleId: s(driver?.defaultVehicleId),
      status: driver?.status ?? 'ACTIVE',
      note: s(driver?.note),
    },
  });
  const submit = handleSubmit(
    async (v) => {
      await save.mutateAsync({ id: driver?.id, body: v });
      toast(driver ? 'Driver saved.' : 'Driver added.');
      onClose();
    },
    () => setTab(0),
  );
  const remove = async () => {
    if (
      !driver ||
      !(await confirmDialog(
        `Remove ${driver.fullName}? Upcoming containers lose this driver; past trips and payments are kept.`,
      ))
    )
      return;
    await del.mutateAsync(driver.id);
    toast('Driver removed.');
    onClose();
  };
  const field = (
    name: keyof DriverInput,
    label: string,
    o: { span?: number; type?: 'date' | 'tel' } = {},
  ) => (
    <div className="form-field-group" style={o.span ? { gridColumn: `span ${o.span}` } : undefined}>
      <label htmlFor={`dr-${name}`}>{label}</label>
      <input
        id={`dr-${name}`}
        className="form-field-box"
        type={o.type ?? 'text'}
        readOnly={!editable}
        {...register(name)}
        aria-invalid={!!errors[name]}
      />
      <FieldError message={errors[name]?.message} />
    </div>
  );

  return (
    <Modal
      title={driver ? driver.fullName : 'New driver'}
      sub={
        driver
          ? `${driver.phone ?? 'No phone'} · ${driver.trips} trips · owed ${fmtMoney(driver.balance)}`
          : undefined
      }
      onClose={onClose}
      width={820}
    >
      <ErrorBanner error={save.error ?? del.error} />
      <nav className={f.tabs} role="tablist" aria-label="Driver sections">
        {TABS.map((t, i) => (
          <button
            key={t}
            type="button"
            role="tab"
            className={f.tab}
            aria-selected={i === tab}
            disabled={!driver && i > 0}
            data-error={i === 0 && Object.keys(errors).length > 0}
            onClick={() => setTab(i)}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className={d.panel}>
        <form onSubmit={(e) => void submit(e)} noValidate hidden={tab !== 0}>
          <div className="form-fields-grid">
            {field('fullName', 'Full name', { span: 2 })}
            {field('phone', 'Phone', { type: 'tel' })}
            {field('phone2', 'Phone 2', { type: 'tel' })}
            {field('idCardNo', 'ID card no.')}
            {field('licenceNo', 'Licence no.')}
            {field('licenceClass', 'Licence class')}
            {field('licenceExpiry', 'Licence expiry', { type: 'date' })}
            {field('company', 'Trucking company', { span: 2 })}
            <div className="form-field-group">
              <label htmlFor="dr-veh">Usual truck</label>
              <select
                id="dr-veh"
                className="form-select-box"
                disabled={!editable}
                {...register('defaultVehicleId')}
              >
                <option value="">-</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plateNo}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field-group">
              <label htmlFor="dr-status">Status</label>
              <select
                id="dr-status"
                className="form-select-box"
                disabled={!editable}
                {...register('status')}
              >
                {FLEET_STATUSES.map((v) => (
                  <option key={v} value={v}>
                    {v === 'ACTIVE' ? 'Active' : 'Inactive'}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field-group" style={{ gridColumn: 'span 4' }}>
              <label htmlFor="dr-note">Note</label>
              <textarea
                id="dr-note"
                className="form-field-box"
                rows={2}
                readOnly={!editable}
                {...register('note')}
              />
            </div>
          </div>
          {editable && (
            <div className={ui.actions}>
              {driver && (
                <button type="button" className="btn-delete-shipment" onClick={() => void remove()}>
                  Remove driver
                </button>
              )}
              <button type="button" className="btn-cancel-shipment" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn-create-submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}
        </form>
        {driver && tab === 1 && <FleetDocs driverId={driver.id} editable={editable} />}
        {driver && tab === 2 && <DriverTrips driver={driver} editable={editable} />}
      </div>
    </Modal>
  );
}

/** The driver's trips over the past year and coming months, and the payments made to them. */
function DriverTrips({ driver, editable }: { driver: DriverRow; editable: boolean }) {
  const now = today();
  const trips = useAssignments(addDays(now, -365), addDays(now, 120));
  const payments = usePayments(driver.id);
  const [paying, setPaying] = useState(false);
  const mine = (trips.data ?? []).filter((r) => r.driverId === driver.id).reverse();

  return (
    <>
      <div className={d.toolbar}>
        <span>
          Trips <b>{fmtMoney(driver.tripCost)}</b> · Paid <b>{fmtMoney(driver.paid)}</b> · Owed{' '}
          <b className={Number(driver.balance) > 0 ? d.warn : d.ok}>{fmtMoney(driver.balance)}</b>
        </span>
        <span className={d.grow} />
        {editable && (
          <button type="button" className="new-shipment-btn" onClick={() => setPaying(true)}>
            + Record payment
          </button>
        )}
      </div>
      <ErrorBanner error={trips.error ?? payments.error} />
      <table className={`data-table-clean ${d.table}`}>
        <thead>
          <tr>
            <th>Day</th>
            <th>Container</th>
            <th>Client</th>
            <th>Truck</th>
            <th className={d.num}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {mine.length === 0 && (
            <tr>
              <td colSpan={5} className={d.empty}>
                {trips.isLoading ? 'Loading…' : 'No trips yet.'}
              </td>
            </tr>
          )}
          {mine.slice(0, 50).map((r) => (
            <tr key={r.planId ?? r.containerNo}>
              <td>{fmtDate(r.loadingDate ?? r.etd)}</td>
              <td className={d.strong}>{r.containerNo}</td>
              <td>{r.clientCode}</td>
              <td>{r.plateNo ?? '-'}</td>
              <td className={d.num}>{r.tripCost ? fmtMoney(r.tripCost) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4 style={{ margin: '18px 0 8px' }}>Payments</h4>
      <table className={`data-table-clean ${d.table}`}>
        <tbody>
          {payments.data?.length === 0 && (
            <tr>
              <td className={d.empty}>No payments yet.</td>
            </tr>
          )}
          {payments.data?.map((p) => (
            <tr key={p.id}>
              <td>{fmtDate(p.paidOn)}</td>
              <td>{p.method}</td>
              <td>{p.reference ?? ''}</td>
              <td className={d.muted}>{p.note ?? ''}</td>
              <td className={`${d.num} ${d.strong}`}>{fmtMoney(p.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {paying && <PaymentModal driverId={driver.id} onClose={() => setPaying(false)} />}
    </>
  );
}
