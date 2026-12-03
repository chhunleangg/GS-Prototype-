import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  FLEET_STATUSES,
  VEHICLE_KIND_LABEL,
  VEHICLE_KINDS,
  vehicleInputSchema,
  type VehicleInput,
  type VehicleRow,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useDeleteVehicle, useSaveVehicle } from '../../features/fleet';
import { ErrorBanner, FieldError, Modal, TableState, ui } from '../../components/ui';
import { Pill } from '../../components/StatusPill';
import { SearchBox } from '../../components/SearchBox';
import { useToast } from '../../components/Toast';
import { fmtDate } from '../../lib/format';
import { formResolver } from '../../lib/zodForm';
import f from '../plans/ShipmentForm.module.css';
import { FleetDocs } from './FleetDocs';
import { expiryText, expiryTone } from './fleetUi';
import d from './Drivers.module.css';
import { confirmDialog } from '../../components/Dialog';

const ExpiryCell = ({ iso }: { iso: string | null }) => {
  if (!iso) return <span className={d.muted}>-</span>;
  const tone = expiryTone(iso);
  return (
    <span className={d.stack}>
      <span>{fmtDate(iso)}</span>
      <span className={tone === 'exception' ? d.bad : tone === 'pending' ? d.warn : d.sub}>
        {expiryText(iso)}
      </span>
    </span>
  );
};

export function VehiclesTab({
  vehicles,
  loading,
  error,
}: {
  vehicles: VehicleRow[];
  loading: boolean;
  error: unknown;
}) {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<VehicleRow | 'new' | null>(null);
  const shown = useMemo(() => {
    const t = q.toLowerCase();
    return vehicles.filter((x) =>
      [x.plateNo, x.makeModel, x.owner].filter(Boolean).some((v) => v!.toLowerCase().includes(t)),
    );
  }, [vehicles, q]);

  return (
    <>
      <div className={d.toolbar}>
        <SearchBox
          grow
          placeholder="Search plate, model, owner…"
          defaultValue=""
          onChange={(e) => setQ(e.target.value.trim())}
          aria-label="Search trucks"
        />
        {can('drivers:write') && (
          <button type="button" className="new-shipment-btn" onClick={() => setOpen('new')}>
            + New truck
          </button>
        )}
      </div>
      <div className="plans-table-scroll">
        <table className={`data-table-clean ${d.table}`}>
          <thead>
            <tr>
              <th>Plate no.</th>
              <th>Type · Model</th>
              <th>Owner</th>
              <th>Registration</th>
              <th>Insurance</th>
              <th>Inspection</th>
              <th className={d.num}>Files</th>
              <th className={d.num}>Trips</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              cols={9}
              loading={loading}
              error={error}
              empty={!loading && shown.length === 0}
              emptyText={q ? 'No truck matches.' : 'No trucks yet. Add one with “+ New truck”.'}
            />
            {shown.map((x) => (
              <tr
                key={x.id}
                className="plans-row-clickable"
                tabIndex={0}
                onClick={() => setOpen(x)}
                onKeyDown={(e) => e.key === 'Enter' && setOpen(x)}
              >
                <td className={d.strong}>{x.plateNo}</td>
                <td>
                  <span className={d.stack}>
                    <span>{VEHICLE_KIND_LABEL[x.kind]}</span>
                    <span className={d.sub}>{x.makeModel ?? ''}</span>
                  </span>
                </td>
                <td>{x.owner ?? '-'}</td>
                <td>
                  <ExpiryCell iso={x.registrationExpiry} />
                </td>
                <td>
                  <ExpiryCell iso={x.insuranceExpiry} />
                </td>
                <td>
                  <ExpiryCell iso={x.inspectionExpiry} />
                </td>
                <td className={d.num}>{x.docCount}</td>
                <td className={d.num}>{x.trips}</td>
                <td>
                  <Pill tone={x.status === 'ACTIVE' ? 'completed' : 'neutral'}>
                    {x.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                  </Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <VehicleModal vehicle={open === 'new' ? null : open} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function VehicleModal({ vehicle, onClose }: { vehicle: VehicleRow | null; onClose: () => void }) {
  const { can } = useAuth();
  const editable = can('drivers:write');
  const toast = useToast();
  const save = useSaveVehicle();
  const del = useDeleteVehicle();
  const [tab, setTab] = useState(0);
  const s = (v: string | null | undefined) => v ?? '';
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<VehicleInput>({
    resolver: formResolver(vehicleInputSchema),
    defaultValues: {
      plateNo: s(vehicle?.plateNo),
      kind: vehicle?.kind ?? 'TRUCK',
      makeModel: s(vehicle?.makeModel),
      owner: s(vehicle?.owner),
      capacity: s(vehicle?.capacity),
      registrationExpiry: s(vehicle?.registrationExpiry),
      insuranceExpiry: s(vehicle?.insuranceExpiry),
      inspectionExpiry: s(vehicle?.inspectionExpiry),
      status: vehicle?.status ?? 'ACTIVE',
      note: s(vehicle?.note),
    },
  });
  const submit = handleSubmit(
    async (v) => {
      await save.mutateAsync({ id: vehicle?.id, body: v });
      toast(vehicle ? 'Truck saved.' : 'Truck added.');
      onClose();
    },
    () => setTab(0),
  );
  const remove = async () => {
    if (!vehicle || !(await confirmDialog(`Remove ${vehicle.plateNo}? Past trips are kept.`)))
      return;
    await del.mutateAsync(vehicle.id);
    toast('Truck removed.');
    onClose();
  };
  const field = (
    name: keyof VehicleInput,
    label: string,
    o: { span?: number; type?: 'date' } = {},
  ) => (
    <div className="form-field-group" style={o.span ? { gridColumn: `span ${o.span}` } : undefined}>
      <label htmlFor={`vh-${name}`}>{label}</label>
      <input
        id={`vh-${name}`}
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
      title={vehicle ? vehicle.plateNo : 'New truck'}
      sub={vehicle ? `${VEHICLE_KIND_LABEL[vehicle.kind]} · ${vehicle.trips} trips` : undefined}
      onClose={onClose}
      width={760}
    >
      <ErrorBanner error={save.error ?? del.error} />
      <nav className={f.tabs} role="tablist" aria-label="Truck sections">
        {['Details', 'Documents'].map((t, i) => (
          <button
            key={t}
            type="button"
            role="tab"
            className={f.tab}
            aria-selected={i === tab}
            disabled={!vehicle && i > 0}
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
            {field('plateNo', 'Plate no.')}
            <div className="form-field-group">
              <label htmlFor="vh-kind">Type</label>
              <select
                id="vh-kind"
                className="form-select-box"
                disabled={!editable}
                {...register('kind')}
              >
                {VEHICLE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {VEHICLE_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            {field('makeModel', 'Make / model', { span: 2 })}
            {field('owner', 'Owner / company', { span: 2 })}
            {field('capacity', 'Capacity')}
            <div className="form-field-group">
              <label htmlFor="vh-status">Status</label>
              <select
                id="vh-status"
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
            {field('registrationExpiry', 'Registration expiry', { type: 'date' })}
            {field('insuranceExpiry', 'Insurance expiry', { type: 'date' })}
            {field('inspectionExpiry', 'Inspection expiry', { type: 'date' })}
            <div className="form-field-group" style={{ gridColumn: 'span 4' }}>
              <label htmlFor="vh-note">Note</label>
              <textarea
                id="vh-note"
                className="form-field-box"
                rows={2}
                readOnly={!editable}
                {...register('note')}
              />
            </div>
          </div>
          {editable && (
            <div className={ui.actions}>
              {vehicle && (
                <button type="button" className="btn-delete-shipment" onClick={() => void remove()}>
                  Remove truck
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
        {vehicle && tab === 1 && <FleetDocs vehicleId={vehicle.id} editable={editable} />}
      </div>
    </Modal>
  );
}
