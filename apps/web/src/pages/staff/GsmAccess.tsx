/**
 * Staff Management when sign-in goes through GSManagement: its users, roles and permissions,
 * edited here and saved there (through /api/v1/gsm, as the signed-in user, so GSManagement's
 * own permissions decide what each person may change). Job title, department and client
 * access stay ours, on the linked account (StaffModal).
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import {
  GSM_PERMISSION_MAP,
  gsmUserCreateSchema,
  gsmUserUpdateSchema,
  type GsmPaged,
  type GsmPermission,
  type GsmRole,
  type GsmUser,
  type StaffMember,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useApiMutation, useStaff } from '../../features/admin';
import { useLookups } from '../../features/hooks';
import { ErrorBanner, FieldError, Modal, TableState, ui } from '../../components/ui';
import { Pill } from '../../components/StatusPill';
import { Avatar } from '../../components/Avatar';
import { SearchBox } from '../../components/SearchBox';
import { useToast } from '../../components/Toast';
import { confirmDialog, promptDialog } from '../../components/Dialog';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { formResolver } from '../../lib/zodForm';
import st from '../StaffPage.module.css';

const KEYS = { users: ['gsm', 'users'], roles: ['gsm', 'roles'], perms: ['gsm', 'permissions'] };
const useGsmUsers = () =>
  useQuery({
    queryKey: KEYS.users,
    queryFn: () => api<GsmPaged<GsmUser>>('/gsm/users', { query: { pageSize: 200 } }),
  });
const useGsmRoles = () =>
  useQuery({
    queryKey: KEYS.roles,
    queryFn: () => api<GsmPaged<GsmRole>>('/gsm/roles', { query: { pageSize: 200 } }),
  });
const useGsmPermissions = () =>
  useQuery({ queryKey: KEYS.perms, queryFn: () => api<GsmPermission[]>('/gsm/permissions') });

const check = (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 12 5 5L20 7" />
  </svg>
);

/** Our account for a GSManagement user: linked by id, or (before the first sign-in) by email. */
function linkedStaff(staff: StaffMember[] | undefined, u: GsmUser): StaffMember | undefined {
  return (
    staff?.find((m) => m.gsmUserId === u.id) ??
    staff?.find((m) => m.gsmUserId === null && m.email.toLowerCase() === u.email.toLowerCase())
  );
}

/* ---------------------------------- Members ---------------------------------- */

export function GsmMembers({ onEditStaff }: { onEditStaff: (m: StaffMember) => void }) {
  const { can, user } = useAuth();
  const manage = can('staff:manage');
  const users = useGsmUsers();
  const staff = useStaff();
  const lookups = useLookups();
  const clientCode = new Map(lookups.data?.clients.map((c) => [c.id, c.code]));
  const [editing, setEditing] = useState<GsmUser | 'new' | null>(null);
  const [filter, setFilter] = useState({ q: '', role: '', status: '' });
  const me = staff.data?.find((m) => m.id === user?.id)?.gsmUserId ?? null;

  const roleNames = [
    ...new Set(users.data?.items.flatMap((u) => u.roles.map((r) => r.roleName))),
  ].sort();
  const q = filter.q.trim().toLowerCase();
  const shown = (users.data?.items ?? []).filter((u) => {
    if (q && !`${u.userName} ${u.email}`.toLowerCase().includes(q)) return false;
    if (filter.role && !u.roles.some((r) => r.roleName === filter.role)) return false;
    if (filter.status === 'ACTIVE' && !u.isActive) return false;
    if (filter.status === 'INACTIVE' && u.isActive) return false;
    return true;
  });

  return (
    <div className="card">
      <div className="card-header-row">
        <h3>Staff &amp; Role Management</h3>
        <div className={ui.toolbar}>
          <SearchBox
            placeholder="Search name or email…"
            value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value })}
            aria-label="Search staff"
          />
          <select
            className={ui.input}
            value={filter.role}
            onChange={(e) => setFilter({ ...filter, role: e.target.value })}
            aria-label="Role"
          >
            <option value="">All roles</option>
            {roleNames.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            className={ui.input}
            value={filter.status}
            onChange={(e) => setFilter({ ...filter, status: e.target.value })}
            aria-label="Status"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Disabled</option>
          </select>
          {manage && (
            <button type="button" className="new-shipment-btn" onClick={() => setEditing('new')}>
              + New user
            </button>
          )}
        </div>
      </div>
      <p className={ui.dialogSub} style={{ margin: '0 0 10px' }}>
        Accounts, passwords and roles are saved in GSManagement (also used for attendance and
        payroll).
      </p>
      <div className="plans-table-scroll">
        <table className="data-table-clean">
          <thead>
            <tr>
              <th>Member</th>
              <th>Roles</th>
              <th>Clients</th>
              <th>Last sign-in here</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              cols={5}
              loading={users.isLoading}
              error={users.error}
              empty={shown.length === 0}
              emptyText={
                users.data?.items.length ? 'No staff match these filters.' : 'No users yet.'
              }
            />
            {shown.map((u) => {
              const m = linkedStaff(staff.data, u);
              return (
                <tr
                  key={u.id}
                  className={manage ? 'plans-row-clickable' : undefined}
                  tabIndex={manage ? 0 : undefined}
                  onClick={() => manage && setEditing(u)}
                  onKeyDown={(e) => manage && e.key === 'Enter' && setEditing(u)}
                >
                  <td>
                    <div className={st.member}>
                      <Avatar
                        name={u.userName}
                        src={u.imageUrl ?? m?.avatarUrl ?? null}
                        muted={!u.isActive}
                      />
                      <div>
                        <div className="val-bold">
                          {u.userName}
                          {u.id === me ? ' (you)' : ''}
                        </div>
                        <div
                          style={{ fontSize: 11.5, color: 'var(--text-tertiary)', fontWeight: 600 }}
                        >
                          {u.email}
                          {m?.jobTitle ? ` · ${m.jobTitle}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {u.roles.length ? (
                      u.roles.map((r) => r.roleName).join(', ')
                    ) : (
                      <span className={st.muted}>No role</span>
                    )}
                  </td>
                  <td>
                    {!m ? (
                      <span
                        className={st.muted}
                        title="Gets an account here at their first sign-in"
                      >
                        Not signed in yet
                      </span>
                    ) : m.clientIds ? (
                      m.clientIds.map((id) => clientCode.get(id) ?? '?').join(', ')
                    ) : (
                      <span className={st.muted}>All clients</span>
                    )}
                  </td>
                  <td>{m?.lastLoginAt ? fmtDate(m.lastLoginAt) : 'Never'}</td>
                  <td>
                    {!u.isActive ? (
                      <Pill tone="exception">Disabled</Pill>
                    ) : m && !m.isActive ? (
                      <Pill tone="pending">Blocked here</Pill>
                    ) : (
                      <Pill tone="completed">Active</Pill>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <GsmUserModal
          target={editing === 'new' ? null : editing}
          self={editing !== 'new' && editing.id === me}
          staff={editing === 'new' ? undefined : linkedStaff(staff.data, editing)}
          onClose={() => setEditing(null)}
          onEditStaff={(m) => {
            setEditing(null);
            onEditStaff(m);
          }}
        />
      )}
    </div>
  );
}

function GsmUserModal({
  target,
  self,
  staff,
  onClose,
  onEditStaff,
}: {
  target: GsmUser | null;
  self: boolean;
  staff: StaffMember | undefined;
  onClose: () => void;
  onEditStaff: (m: StaffMember) => void;
}) {
  const toast = useToast();
  const roles = useGsmRoles();
  const [roleIds, setRoleIds] = useState<number[]>(target?.roles.map((r) => r.id) ?? []);
  const [isActive, setIsActive] = useState(target?.isActive ?? true);
  const save = useApiMutation(
    (v: Record<string, unknown>) =>
      target
        ? api(`/gsm/users/${target.id}`, { method: 'PUT', json: v })
        : api('/gsm/users', { method: 'POST', json: v }),
    [KEYS.users, KEYS.roles, ['staff']],
  );
  const remove = useApiMutation(
    () => api(`/gsm/users/${target!.id}`, { method: 'DELETE' }),
    [KEYS.users],
  );
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Record<string, string>>({
    resolver: formResolver(
      target
        ? gsmUserUpdateSchema.omit({ roleIds: true, isActive: true })
        : gsmUserCreateSchema.omit({ roleIds: true }),
    ) as never,
    defaultValues: target
      ? { userName: target.userName, email: target.email, newPassword: '' }
      : {},
  });
  const toggleRole = (id: number) =>
    setRoleIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const submit = handleSubmit(async (v) => {
    await save.mutateAsync(target ? { ...v, isActive, roleIds } : { ...v, roleIds });
    toast(
      target
        ? 'Saved in GSManagement. Their access here updates within 15 minutes.'
        : 'User created in GSManagement. Give them their temporary password; they get an account here when they first sign in.',
    );
    onClose();
  });
  const doRemove = async () => {
    if (
      !(await confirmDialog(
        `Delete ${target!.userName} from GSManagement? They can no longer sign in here, or to attendance and payroll.`,
      ))
    )
      return;
    await remove.mutateAsync(undefined);
    toast('User deleted from GSManagement.');
    onClose();
  };
  const f = (name: string, label: string, type = 'text', hint?: string) => (
    <div className="form-field-group">
      <label htmlFor={`gu-${name}`}>{label}</label>
      <input
        id={`gu-${name}`}
        type={type}
        className="form-field-box"
        {...register(name)}
        aria-invalid={!!errors[name]}
        autoComplete="off"
        placeholder={hint}
      />
      <FieldError message={errors[name]?.message} />
    </div>
  );

  return (
    <Modal
      title={target ? target.userName : 'New user'}
      sub={target ? `${target.email} · GSManagement account` : 'Created in GSManagement'}
      onClose={onClose}
      width={900}
    >
      <ErrorBanner error={save.error ?? remove.error} />
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className={st.columns}>
          <div className={st.col}>
            <section className={st.panel}>
              <header className={st.panelHead}>
                <div>
                  <h4>Account</h4>
                  <p>Used to sign in here and to GSManagement.</p>
                </div>
              </header>
              <div className={st.profileGrid}>
                {f('userName', 'Username')}
                {f('email', 'Email address', 'email')}
                {target
                  ? f('newPassword', 'New password', 'password', 'Leave blank to keep it')
                  : f('password', 'Temporary password', 'password')}
                {target && (
                  <div className="form-field-group">
                    <label htmlFor="gu-active">Status</label>
                    <select
                      id="gu-active"
                      className="form-select-box"
                      value={isActive ? '1' : '0'}
                      onChange={(e) => setIsActive(e.target.value === '1')}
                      disabled={self}
                    >
                      <option value="1">Active</option>
                      <option value="0">Disabled (can't sign in anywhere)</option>
                    </select>
                  </div>
                )}
              </div>
            </section>
            {target && (
              <section className={st.panel}>
                <header className={st.panelHead}>
                  <div>
                    <h4>Logistics profile &amp; client access</h4>
                    <p>
                      {staff
                        ? 'Job title, department and which clients they work with (kept here).'
                        : 'Available after their first sign-in here.'}
                    </p>
                  </div>
                </header>
                {staff && (
                  <button
                    type="button"
                    className="btn-cancel-shipment"
                    onClick={() => onEditStaff(staff)}
                  >
                    Edit profile &amp; client access
                  </button>
                )}
              </section>
            )}
          </div>
          <div className={st.col}>
            <fieldset className={`${st.panel} ${st.grow}`} disabled={self}>
              <header className={st.panelHead}>
                <div>
                  <h4>Roles</h4>
                  <p>
                    Their permissions are everything these roles allow. Edit roles in the Roles tab.
                  </p>
                </div>
              </header>
              <div className={st.clientGrid}>
                {roles.data?.items.map((r) => (
                  <label key={r.id} className={st.clientCard}>
                    <input
                      type="checkbox"
                      checked={roleIds.includes(r.id)}
                      onChange={() => toggleRole(r.id)}
                    />
                    <span className={st.clientCode}>{r.roleName}</span>
                    <span className={st.clientName}>
                      {r.permissions.length} permission{r.permissions.length === 1 ? '' : 's'}
                    </span>
                    <span className={st.tick} aria-hidden="true">
                      {check}
                    </span>
                  </label>
                ))}
              </div>
              {!roleIds.length && (
                <p className={st.allNote}>No role: they can sign in but can't open anything.</p>
              )}
            </fieldset>
          </div>
        </div>
        {self && (
          <p className={st.selfNote}>
            You can't change your own roles or status. Ask another Admin.
          </p>
        )}
        <div className={`${ui.actions} ${st.footer}`}>
          {target && !self && (
            <button type="button" className="btn-delete-shipment" onClick={() => void doRemove()}>
              Delete
            </button>
          )}
          <button type="button" className="btn-cancel-shipment" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-create-submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : target ? 'Save' : 'Create user'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ----------------------------------- Roles ----------------------------------- */

/** Readable module names; ours first, then GSManagement's HR modules. */
const MODULES: { key: string; label: string; ours: boolean }[] = [
  ['Dashboard', 'Dashboard'],
  ['Shipment', 'Shipments'],
  ['SealPlan', 'Seal Plans'],
  ['Driver', 'Drivers & trucks'],
  ['LogisticsClient', 'Clients'],
  ['CutStock', 'CDC Master List'],
  ['Accounting', 'Accounting & credit notes'],
  ['RecordSummary', 'Record Summary'],
  ['Quotation', 'Quotations'],
  ['Report', 'Reports'],
  ['Document', 'Documents'],
  ['FollowUp', 'Follow-ups'],
  ['Staff', 'Staff (client access)'],
  ['Settings', 'Settings'],
  ['Audit', 'Audit log'],
].map(([key, label]) => ({ key: key!, label: label!, ours: true }));
const HR_LABEL: Record<string, string> = {
  User: 'Users',
  Role: 'Roles',
  Permission: 'Permissions',
  Attendance: 'Attendance',
  Leave: 'Leave',
  Shift: 'Shifts',
  Payroll: 'Payroll',
  Client: 'HR clients',
};

/** "ViewShipment" → "View", "VerifySealPlan" → "Verify"; HR ones read "View user". */
function actionLabel(p: GsmPermission): string {
  if (GSM_PERMISSION_MAP[p.permissionName] && p.description)
    return p.description.replace(/^Can /, '');
  return p.permissionName
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/ (\w)/g, (m) => m.toLowerCase());
}

/** Locked so nobody removes the permissions they need to fix it. */
const isAdminRole = (r: GsmRole) => r.roleName.trim().toLowerCase() === 'admin';

export function GsmRolesMatrix({ editable }: { editable: boolean }) {
  const roles = useGsmRoles();
  const perms = useGsmPermissions();
  const toast = useToast();
  const save = useApiMutation(
    ({
      role,
      permissionIds,
      roleName,
      description,
    }: {
      role?: GsmRole;
      permissionIds: number[];
      roleName: string;
      description: string;
    }) =>
      role
        ? api(`/gsm/roles/${role.id}`, {
            method: 'PUT',
            json: { roleName, description, permissionIds },
          })
        : api('/gsm/roles', { method: 'POST', json: { roleName, description, permissionIds } }),
    [KEYS.roles, KEYS.users],
  );
  const remove = useApiMutation(
    (role: GsmRole) => api(`/gsm/roles/${role.id}`, { method: 'DELETE' }),
    [KEYS.roles, KEYS.users],
  );

  const groups = useMemo(() => {
    const byModule = new Map<string, GsmPermission[]>();
    for (const p of perms.data ?? [])
      byModule.set(p.module, [...(byModule.get(p.module) ?? []), p]);
    const known = new Set(MODULES.map((m) => m.key));
    const hr = [...byModule.keys()]
      .filter((k) => !known.has(k))
      .map((k) => ({ key: k, label: HR_LABEL[k] ?? k, ours: false }));
    return [...MODULES, ...hr]
      .filter((m) => byModule.has(m.key))
      .map((m) => ({ ...m, perms: byModule.get(m.key)!.sort((a, b) => a.id - b.id) }));
  }, [perms.data]);

  const list = roles.data?.items ?? [];
  const toggle = async (role: GsmRole, perm: GsmPermission, on: boolean) => {
    const ids = role.permissions.map((p) => p.id);
    await save.mutateAsync({
      role,
      roleName: role.roleName,
      description: role.description ?? '',
      permissionIds: on ? [...ids, perm.id] : ids.filter((id) => id !== perm.id),
    });
    toast(
      `${role.roleName} updated in GSManagement. People with it get the change within 15 minutes.`,
    );
  };
  const create = async () => {
    const name = await promptDialog('Name of the new role (e.g. Customs Broker, Operator):');
    if (!name?.trim()) return;
    await save.mutateAsync({ roleName: name.trim(), description: '', permissionIds: [] });
    toast(`Role ${name.trim()} created. Tick its permissions below.`);
  };
  const rename = async (role: GsmRole) => {
    const name = await promptDialog(`New name for ${role.roleName}:`);
    if (!name?.trim() || name.trim() === role.roleName) return;
    await save.mutateAsync({
      role,
      roleName: name.trim(),
      description: role.description ?? '',
      permissionIds: role.permissions.map((p) => p.id),
    });
    toast('Role renamed.');
  };
  const del = async (role: GsmRole) => {
    if (
      !(await confirmDialog(
        `Delete the ${role.roleName} role? People who have it lose its permissions, here and in GSManagement.`,
      ))
    )
      return;
    await remove.mutateAsync(role);
    toast(`${role.roleName} deleted.`);
  };

  return (
    <div className={`card ${st.matrixCard}`}>
      <div className="card-header-row">
        <h3>Roles &amp; permissions</h3>
        {editable && (
          <div className={ui.toolbar}>
            <button type="button" className="new-shipment-btn" onClick={() => void create()}>
              + New role
            </button>
          </div>
        )}
      </div>
      <ErrorBanner error={roles.error ?? perms.error ?? save.error ?? remove.error} />
      <div className={`plans-table-scroll ${st.matrixWrap}`}>
        <table className={st.matrix}>
          <thead>
            <tr>
              <th>Area &amp; action</th>
              {list.map((r) => (
                <th key={r.id}>
                  {r.roleName}
                  <span>
                    {r.permissions.length} permission{r.permissions.length === 1 ? '' : 's'}
                  </span>
                  {editable && !isAdminRole(r) && (
                    <span>
                      <button type="button" className={st.resetLink} onClick={() => void rename(r)}>
                        Rename
                      </button>{' '}
                      ·{' '}
                      <button type="button" className={st.resetLink} onClick={() => void del(r)}>
                        Delete
                      </button>
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g, i) => (
            <tbody key={g.key}>
              {(i === 0 || g.ours !== groups[i - 1]!.ours) && (
                <tr className={st.groupRow}>
                  <th colSpan={list.length + 1} scope="rowgroup">
                    <b>{g.ours ? 'Logistics (this system)' : 'HR & attendance (GSManagement)'}</b>
                  </th>
                </tr>
              )}
              <tr className={st.groupRow}>
                <th colSpan={list.length + 1} scope="rowgroup">
                  <span>{g.label}</span>
                </th>
              </tr>
              {g.perms.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className={st.actionCell}>
                    {actionLabel(p)}
                  </th>
                  {list.map((r) => {
                    const locked = !editable || isAdminRole(r);
                    const on = r.permissions.some((x) => x.id === p.id);
                    return (
                      <td key={r.id}>
                        <label className={st.cell} data-locked={locked || undefined}>
                          <input
                            type="checkbox"
                            aria-label={`${r.roleName}: ${g.label} · ${actionLabel(p)}`}
                            checked={on}
                            disabled={locked || save.isPending}
                            onChange={(e) => void toggle(r, p, e.target.checked)}
                          />
                          <span className={st.box} aria-hidden="true">
                            {check}
                          </span>
                        </label>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className={ui.dialogSub} style={{ marginTop: 10 }}>
        Saved in GSManagement, which checks them on every request. The Admin role is locked so it
        always keeps every permission.
      </p>
    </div>
  );
}
