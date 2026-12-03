import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackLink, backRow } from '../../components/BackLink';
import { useAuth } from '../../auth/AuthProvider';
import { useClient, useDeleteClient, useLookups, useSaveClient } from '../../features/hooks';
import { Pill, ShipmentStatusPill } from '../../components/StatusPill';
import { ErrorBanner } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { fmtDate, fmtMoney } from '../../lib/format';
import { icons } from '../../layout/icons';
import { CLIENT_STATUS_PILL } from '../ClientsPage';
import { ClientFormModal } from './ClientFormModal';
import { ClientMoreMenu } from './ClientMoreMenu';
import { PartiesCard } from './PartiesCard';
import { RemarksCard } from './RemarksCard';
import { AttachmentsCard } from './AttachmentsCard';
import s from './ClientDetailPage.module.css';
import { confirmDialog } from '../../components/Dialog';

/** A field the client record leaves blank. */
function Empty() {
  return <span className={s.empty}>Not set</span>;
}

const svg = (d: React.ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width={18}
    height={18}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {d}
  </svg>
);
const ICON = {
  company: svg(
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 21v-4h6v4M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01M8 15h.01M16 15h.01" />
    </>,
  ),
  mail: svg(
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>,
  ),
  phone: svg(
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />,
  ),
  user: svg(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>,
  ),
  tax: svg(
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M9 13h6M9 17h6" />
    </>,
  ),
  ship: svg(
    <>
      <path d="M3 17h18l-2 4H5zM5 17V9h14v8M9 9V5h6v4" />
    </>,
  ),
  clock: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>,
  ),
};

/** A section of the page: an icon, a title, and its fields. */
function Section({
  icon,
  title,
  aside,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={s.panel}>
      <header className={s.panelHead}>
        <span className={s.panelIcon}>{icon}</span>
        <h3>{title}</h3>
        {aside && <span className={s.panelAside}>{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** A label above its value. */
function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`${s.field}${wide ? ` ${s.fieldWide}` : ''}`}>
      <span className={s.fieldLabel}>{label}</span>
      <span className={s.fieldValue}>{children}</span>
    </div>
  );
}

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Phnom_Penh',
  }).format(new Date(iso));

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const client = useClient(id);
  const lookups = useLookups();
  const save = useSaveClient();
  const del = useDeleteClient();
  const [editing, setEditing] = useState(false);
  const c = client.data;

  if (client.isLoading)
    return (
      <section className="view active">
        <div className="card">Loading client…</div>
      </section>
    );
  if (client.error || !c)
    return (
      <section className="view active">
        <ErrorBanner error={client.error} />
        <BackLink to="/clients" label="Back to clients" />
      </section>
    );

  const toggleActive = async () => {
    const next = c.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    if (
      next === 'INACTIVE' &&
      !(await confirmDialog(
        `Deactivate ${c.name}? Existing shipments stay; new shipments can't be created for this client.`,
      ))
    )
      return;
    await save.mutateAsync({ id: c.id, body: { status: next } });
    await client.refetch();
    toast(next === 'INACTIVE' ? 'Client deactivated.' : 'Client reactivated.');
  };
  const remove = async () => {
    if (
      !(await confirmDialog(
        `Delete ${c.name}? This only works for clients without shipments or cut-stock items.`,
      ))
    )
      return;
    await del.mutateAsync(c.id);
    toast('Client deleted.');
    navigate('/clients');
  };

  const country =
    lookups.data?.countries.find((x) => x.iso2 === c.countryIso2)?.name ?? c.countryIso2;
  const stats: { label: string; value: React.ReactNode; to?: string }[] = [
    { label: 'Active shipments', value: c.activeShipments },
    { label: 'Imports', value: c.importCount, to: `/plans/import?clientId=${c.id}&month=all` },
    { label: 'Exports', value: c.exportCount, to: `/plans/export?clientId=${c.id}&month=all` },
    { label: 'Total shipments', value: c.shipmentCount },
    {
      label: 'CDC master list items',
      value: c.cutStockItems,
      ...(c.cutStockItems ? { to: `/cutstock?clientId=${c.id}` } : {}),
    },
    ...(c.netProfitYtd !== undefined
      ? [{ label: 'Net profit this year', value: fmtMoney(c.netProfitYtd) }]
      : []),
  ];

  return (
    <section className="view active">
      {/* Header: back, the client's tile, name and badges; Edit and more on the right. */}
      <div className={s.head}>
        <div className={s.headLeft}>
          <div className={backRow}>
            <BackLink to="/clients" label="Clients" />
          </div>
          <div className={s.identity}>
            <span className={s.tile} aria-hidden>
              {c.code.slice(0, 3)}
            </span>
            <div>
              <h2 className={s.title}>{c.name}</h2>
              <div className={s.badges}>
                <Pill tone={CLIENT_STATUS_PILL[c.status].tone}>
                  {CLIENT_STATUS_PILL[c.status].label}
                </Pill>
                <span className={s.badge}>{c.code}</span>
                <span className={s.badge}>{country}</span>
              </div>
            </div>
          </div>
        </div>
        <div className={s.actions}>
          <Link to={`/plans?clientId=${c.id}`} className={s.quickLink}>
            {icons.plans({ width: 14, height: 14 })}
            Shipping Plans
          </Link>
          {can('clients:write') && (
            <>
              <button type="button" className="new-shipment-btn" onClick={() => setEditing(true)}>
                {icons.edit({ width: 14, height: 14 })}
                Edit client
              </button>
              <ClientMoreMenu
                inactive={c.status === 'INACTIVE'}
                busy={save.isPending || del.isPending}
                onToggleActive={() => void toggleActive()}
                onDelete={
                  c.shipmentCount === 0 && c.cutStockItems === 0 ? () => void remove() : undefined
                }
              />
            </>
          )}
        </div>
      </div>
      <ErrorBanner error={save.error ?? del.error} />

      <div className={s.layout}>
        {/* Left: the client record, section by section. */}
        <div className={s.column}>
          <Section icon={ICON.company} title="Company information">
            <div className={s.fields}>
              <Field label="Company name">{c.name}</Field>
              <Field label="Status">
                <Pill tone={CLIENT_STATUS_PILL[c.status].tone}>
                  {CLIENT_STATUS_PILL[c.status].label}
                </Pill>
              </Field>
              <Field label="Legal name">{c.legalName ?? <Empty />}</Field>
              <Field label="Khmer name">
                <span lang="km">{c.legalNameKm ?? <Empty />}</span>
              </Field>
              <Field label="Address" wide>
                {c.address ?? <Empty />}
              </Field>
              <Field label="Address (Khmer)" wide>
                <span lang="km">{c.addressKm ?? <Empty />}</span>
              </Field>
            </div>
          </Section>

          <Section icon={ICON.mail} title="Contact information">
            <div className={s.contacts}>
              <div className={s.contact}>
                <span className={s.contactIcon}>{ICON.user}</span>
                <Field label="Contact person">{c.contactName ?? <Empty />}</Field>
              </div>
              <div className={s.contact}>
                <span className={s.contactIcon}>{ICON.mail}</span>
                <Field label="Email">
                  {c.contactEmail ? (
                    <a className={s.link} href={`mailto:${c.contactEmail}`}>
                      {c.contactEmail}
                    </a>
                  ) : (
                    <Empty />
                  )}
                </Field>
              </div>
              <div className={s.contact}>
                <span className={s.contactIcon}>{ICON.phone}</span>
                <Field label="Phone">
                  {c.contactPhone ? (
                    <a className={s.link} href={`tel:${c.contactPhone.replace(/\s+/g, '')}`}>
                      {c.contactPhone}
                    </a>
                  ) : (
                    <Empty />
                  )}
                </Field>
              </div>
            </div>
          </Section>

          <Section icon={ICON.tax} title="Tax & billing">
            <div className={s.fields}>
              <Field label="VAT TIN">
                <span className={s.mono}>{c.vattin ?? <Empty />}</span>
              </Field>
              <Field label="CDC (QIP) master list no.">
                {c.cdcNo ? (
                  <>
                    <span className={s.mono}>{c.cdcNo}</span>
                    {c.cdcIssueDate && (
                      <span className={s.unit}> · issued {fmtDate(c.cdcIssueDate)}</span>
                    )}
                  </>
                ) : (
                  <Empty />
                )}
              </Field>
              <Field label="Commission">
                {fmtMoney(c.commissionUsd)} <span className={s.unit}>per declaration</span>
              </Field>
              <Field label="THC / agency invoice">
                <span className={s.chip}>
                  {c.thcBilledApart ? 'Billed in the month paid' : 'Billed with services'}
                </span>
              </Field>
            </div>
          </Section>

          <RemarksCard clientId={c.id} />
          <PartiesCard client={c} />
        </div>

        {/* Right: the numbers, recent shipments, files and dates. */}
        <aside className={s.column}>
          <Section icon={ICON.ship} title="Quick stats">
            <ul className={s.statList}>
              {stats.map((st) => (
                <li key={st.label}>
                  {st.to ? (
                    <Link to={st.to} className={s.statRow}>
                      <span>{st.label}</span>
                      <b>
                        {st.value}{' '}
                        {icons.chevronRight({ width: 12, height: 12, className: s.statArrow })}
                      </b>
                    </Link>
                  ) : (
                    <div className={s.statRow}>
                      <span>{st.label}</span>
                      <b>{st.value}</b>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Section>

          <Section
            icon={ICON.ship}
            title="Recent shipments"
            aside={
              <Link to={`/plans?clientId=${c.id}&month=all`} className={s.link}>
                All
              </Link>
            }
          >
            {c.recentShipments.length ? (
              <ul className={s.recent}>
                {c.recentShipments.map((r) => (
                  <li key={r.id}>
                    <Link to={`/plans/${r.id}`} className={s.recentRow}>
                      <span className={s.recentAvatar} data-dir={r.direction}>
                        {r.direction === 'IMPORT' ? 'IM' : 'EX'}
                      </span>
                      <span className={s.recentMain}>
                        <b>{r.reference}</b>
                        <small>
                          {r.invoiceNos[0] ?? 'No invoice no.'}
                          {r.eta ? ` · ETA ${fmtDate(r.eta)}` : ''}
                        </small>
                      </span>
                      <ShipmentStatusPill status={r.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.none}>No shipments yet.</p>
            )}
          </Section>

          <AttachmentsCard clientId={c.id} title={c.name} />

          <Section icon={ICON.clock} title="Timestamps">
            <div className={s.fields} style={{ gridTemplateColumns: '1fr' }}>
              <Field label="Client since">{when(c.createdAt)}</Field>
              <Field label="Last updated">{when(c.updatedAt)}</Field>
            </div>
          </Section>
        </aside>
      </div>

      {editing && (
        <ClientFormModal
          client={c}
          onClose={() => {
            setEditing(false);
            void client.refetch();
          }}
        />
      )}
    </section>
  );
}
