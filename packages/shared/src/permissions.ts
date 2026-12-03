/**
 * Role-based access control. Permissions are checked by the API middleware
 * (`requirePermission`) and mirrored in the web app to hide what a role can't use.
 * The database `roles.permissions` column is seeded from ROLE_DEFAULT_PERMISSIONS
 * and can be edited by an Admin (Phase 5).
 */
export const PERMISSIONS = [
  'dashboard:read',
  'shipments:read',
  'shipments:write',
  'shipments:delete',
  /** Seal Plans (container seals, trucking and depot); saving also updates the containers. */
  'sealplans:read',
  'sealplans:write',
  /** Verifying a container's seals in Seal Plans: the customs broker's check. */
  'sealplans:verify',
  /** Drivers & trucks: the broker's list, documents, assignments, trip costs and payments. */
  'drivers:read',
  'drivers:write',
  'clients:read',
  'clients:write',
  'cutstock:read',
  'cutstock:write',
  'cutstock:override',
  'accounting:read',
  'accounting:write',
  /** Credit Note (broker / customs broker payment vouchers), separate from the rest of accounting. */
  'creditnotes:read',
  'creditnotes:write',
  /** Record Summary (each shipment's summary sheet), separate so Operations can work on it. */
  'recordsummaries:read',
  'recordsummaries:write',
  'quotations:read',
  'quotations:write',
  /** Quotation costs (what we pay) and margins: Sales Manager only; others see client prices. */
  'quotations:cost',
  /** Reports (Payroll, MIH, Import & Export): staff salaries, so kept apart from accounting. */
  'reports:read',
  /** Saving a report's setup (e.g. the capacity report's company details, machines, weights). */
  'reports:write',
  'documents:read',
  'documents:write',
  'followups:read',
  'followups:write',
  'staff:read',
  'staff:manage',
  'settings:read',
  'settings:manage',
  'audit:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_CODES = [
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'ACCOUNTANT',
  'VIEWER',
  'CUSTOMS_BROKER',
  'SALES_MANAGER',
  'CEO',
  'CUSTOMER_SERVICE_MANAGER',
  'OPERATION_MANAGER',
] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

/** The customs broker's own tools: nobody else has them by default (Admin has everything). */
const BROKER_ONLY: Permission[] = ['sealplans:verify', 'drivers:read', 'drivers:write'];
const READ_ALL: Permission[] = PERMISSIONS.filter(
  (p) => p.endsWith(':read') && !BROKER_ONLY.includes(p),
);
const notBroker = (p: Permission) => !BROKER_ONLY.includes(p);

/** Operations: shipping plans, seal plans, CO, cut stock, record summaries; no money. */
const OPERATIONS: Permission[] = [
  ...READ_ALL.filter(
    (p) =>
      p !== 'audit:read' &&
      p !== 'accounting:read' &&
      p !== 'creditnotes:read' &&
      p !== 'reports:read',
  ),
  'shipments:write',
  'sealplans:write',
  'clients:write',
  'cutstock:write',
  'recordsummaries:write',
  'documents:write',
  'followups:write',
];

export const ROLE_DEFAULT_PERMISSIONS: Record<RoleCode, Permission[]> = {
  ADMIN: [...PERMISSIONS],
  MANAGER: PERMISSIONS.filter(
    (p) =>
      notBroker(p) && p !== 'settings:manage' && p !== 'staff:manage' && p !== 'quotations:cost',
  ),
  OPERATOR: OPERATIONS,
  ACCOUNTANT: [
    ...READ_ALL.filter((p) => p !== 'audit:read'),
    'accounting:write',
    'creditnotes:write',
    'reports:write',
    'recordsummaries:write',
    'quotations:write',
    'documents:write',
    'followups:write',
  ],
  VIEWER: READ_ALL.filter((p) => p !== 'audit:read' && p !== 'staff:read' && p !== 'reports:read'),
  /**
   * The customs broker (broker): writes Credit Note vouchers, can look up shipments, checks the
   * containers' seals in Seal Plans and manages the drivers and trucks (Drivers).
   */
  CUSTOMS_BROKER: [
    'shipments:read',
    'sealplans:read',
    'sealplans:verify',
    'drivers:read',
    'drivers:write',
    'creditnotes:read',
    'creditnotes:write',
  ],
  /** Prices quotations to clients and sets their costs (the only role that sees costs). */
  SALES_MANAGER: [
    ...READ_ALL.filter(
      (p) =>
        p !== 'audit:read' &&
        p !== 'accounting:read' &&
        p !== 'creditnotes:read' &&
        p !== 'reports:read' &&
        p !== 'staff:read',
    ),
    'clients:write',
    'quotations:write',
    'quotations:cost',
    'documents:write',
    'followups:write',
  ],
  /** Oversees everything; system settings stay with Admin. */
  CEO: PERMISSIONS.filter((p) => notBroker(p) && p !== 'settings:manage'),
  /** Manages all services, like Manager. */
  CUSTOMER_SERVICE_MANAGER: PERMISSIONS.filter(
    (p) =>
      notBroker(p) && p !== 'settings:manage' && p !== 'staff:manage' && p !== 'quotations:cost',
  ),
  /**
   * Manages Brokerage Operations: everything Operations does, plus deleting shipments and
   * overriding cut stock. Not Credit Note or Accounting.
   */
  OPERATION_MANAGER: [...OPERATIONS, 'shipments:delete', 'cutstock:override'],
};

export const ROLE_LABEL: Record<RoleCode, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  OPERATOR: 'Operations',
  ACCOUNTANT: 'Accountant',
  VIEWER: 'Viewer',
  CUSTOMS_BROKER: 'Customs Broker',
  SALES_MANAGER: 'Sales Manager',
  CEO: 'CEO',
  CUSTOMER_SERVICE_MANAGER: 'Customer Service Manager',
  OPERATION_MANAGER: 'Operation Manager',
};

/** A user's permissions: their role's, plus per-user extras, minus per-user removals. */
export function effectivePermissions(
  role: readonly string[],
  add: readonly string[] = [],
  remove: readonly string[] = [],
): Permission[] {
  const removed = new Set(remove);
  return PERMISSIONS.filter((p) => (role.includes(p) || add.includes(p)) && !removed.has(p));
}

/**
 * Sections whose client access can be set apart from the person's main client access. A
 * section's own setting replaces the main one there: null = every client, a list = only those.
 * A section left out follows the main setting.
 */
export const CLIENT_SCOPE_AREAS = ['shipments', 'sealplans', 'clients', 'cutstock'] as const;
export type ClientScopeArea = (typeof CLIENT_SCOPE_AREAS)[number];
export type ClientScopes = Partial<Record<ClientScopeArea, string[] | null>>;

/** The clients a person may work with in a section (or overall); null = every client. */
export function clientsFor(
  main: string[] | null,
  scopes: ClientScopes | null | undefined,
  area?: ClientScopeArea,
): string[] | null {
  if (area && scopes && area in scopes) return scopes[area] ?? null;
  return main;
}

export function hasPermission(granted: readonly string[], needed: Permission): boolean {
  return granted.includes(needed);
}

/**
 * GSManagement permission names (its AppPermission enum, LogisticsPermissions.cs) → ours.
 * When sign-in goes through GSManagement, a user's permissions are the ones here that their
 * GSManagement roles grant. Keep in step with LogisticsPermissions.cs.
 */
export const GSM_PERMISSION_MAP: Record<string, Permission> = {
  ViewDashboard: 'dashboard:read',
  ViewShipment: 'shipments:read',
  EditShipment: 'shipments:write',
  DeleteShipment: 'shipments:delete',
  ViewSealPlan: 'sealplans:read',
  EditSealPlan: 'sealplans:write',
  VerifySealPlan: 'sealplans:verify',
  ViewDriver: 'drivers:read',
  EditDriver: 'drivers:write',
  ViewLogisticsClient: 'clients:read',
  EditLogisticsClient: 'clients:write',
  ViewCutStock: 'cutstock:read',
  EditCutStock: 'cutstock:write',
  OverrideCutStock: 'cutstock:override',
  ViewAccounting: 'accounting:read',
  EditAccounting: 'accounting:write',
  ViewCreditNote: 'creditnotes:read',
  EditCreditNote: 'creditnotes:write',
  ViewRecordSummary: 'recordsummaries:read',
  EditRecordSummary: 'recordsummaries:write',
  ViewQuotation: 'quotations:read',
  EditQuotation: 'quotations:write',
  ViewQuotationCost: 'quotations:cost',
  ViewReport: 'reports:read',
  EditReport: 'reports:write',
  ViewDocument: 'documents:read',
  EditDocument: 'documents:write',
  ViewFollowUp: 'followups:read',
  EditFollowUp: 'followups:write',
  ViewStaff: 'staff:read',
  ManageStaff: 'staff:manage',
  ViewSettings: 'settings:read',
  ManageSettings: 'settings:manage',
  ViewAuditLog: 'audit:read',
};

/** Our permissions among a GSManagement user's (unknown names are ignored). */
export function fromGsmPermissions(names: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  for (const n of names) {
    const p = GSM_PERMISSION_MAP[n];
    if (p) out.add(p);
  }
  return PERMISSIONS.filter((p) => out.has(p));
}
