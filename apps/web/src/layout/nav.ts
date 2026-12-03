import type { Permission, RoleCode } from '@gs/shared';
import type { IconName } from './icons';

export interface NavItem {
  to: string;
  label: string;
  /** Page title shown in the top bar (prototype wording). */
  title: string;
  icon: IconName;
  permission: Permission;
  /** Rendered with the prototype's indented sub-item style. */
  sub?: boolean;
  badge?: 'openFollowUps' | 'creditNoteInbox' | 'recordSummaryInbox';
  /** Roles that don't see this item even with the permission (they use another page for it). */
  hideFor?: RoleCode[];
  /** Exact match for NavLink active state. */
  end?: boolean;
  /** Also lit on these paths (e.g. Client Billing on its register pages). */
  alsoActive?: string[];
  /** Makes the item a dropdown of these sub-items; `to` is then only the section's root. */
  children?: NavItem[];
}

export interface NavGroup {
  heading: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    heading: 'Main',
    items: [
      {
        to: '/overview',
        label: 'Dashboard',
        title: 'Dashboard',
        icon: 'overview',
        permission: 'dashboard:read',
      },
      {
        to: '/management',
        label: 'Performance Analytics',
        title: 'Performance Analytics',
        icon: 'pulse',
        permission: 'dashboard:read',
      },
      {
        to: '/plans',
        label: 'Shipment Management',
        title: 'Shipment Management',
        icon: 'plans',
        permission: 'shipments:read',
        children: [
          {
            to: '/plans/import',
            label: 'Import Plans',
            title: 'Shipment Management',
            icon: 'download',
            permission: 'shipments:read',
          },
          {
            to: '/plans/export',
            label: 'Export Plans',
            title: 'Shipment Management',
            icon: 'upload',
            permission: 'shipments:read',
          },
        ],
      },
      {
        to: '/co',
        label: 'CO Management',
        title: 'CO Management — Certificates of Origin',
        icon: 'co',
        permission: 'shipments:read',
        // The broker only looks shipments up; COs are the factory's paperwork.
        hideFor: ['CUSTOMS_BROKER'],
        children: [
          {
            to: '/co',
            label: 'CO Plans',
            title: 'CO Plans',
            icon: 'coPlans',
            permission: 'shipments:read',
            end: true,
          },
          {
            to: '/co/breakdown',
            label: 'Breakdown',
            title: 'CO Breakdown',
            icon: 'breakdown',
            permission: 'shipments:read',
          },
        ],
      },
      {
        to: '/clients',
        label: 'Client Management',
        title: 'Client Management',
        icon: 'clients',
        permission: 'clients:read',
      },
      {
        to: '/cutstock',
        label: 'CDC Master List',
        title: 'CDC Master List',
        icon: 'cutstock',
        permission: 'cutstock:read',
      },
      {
        to: '/documents',
        label: 'Document Management',
        title: 'Document Management',
        icon: 'folder',
        permission: 'documents:read',
      },
      {
        to: '/pdf-tools',
        label: 'PDF Tools',
        title: 'PDF Tools',
        icon: 'pdftools',
        permission: 'documents:read',
      },
      {
        to: '/followup',
        label: 'Follow-up Tracking',
        title: 'Follow-up Tracking',
        icon: 'listChecks',
        permission: 'followups:read',
        badge: 'openFollowUps',
      },
      {
        // One dropdown for the customs broker's work: container schedule, broker payment
        // vouchers, drivers & trucks. Shown when any of them is (see Sidebar).
        to: '/brokerage',
        label: 'Brokerage Management',
        title: 'Brokerage Management',
        icon: 'seal',
        permission: 'sealplans:read',
        children: [
          {
            to: '/seal-plans',
            label: 'Seal Plans',
            title: 'Seal Plans — Container Shipment Schedule',
            icon: 'seal',
            permission: 'sealplans:read',
          },
          {
            to: '/credit-noted',
            label: 'Credit Notes',
            title: 'Credit Notes (Broker Payment)',
            icon: 'creditnote',
            permission: 'creditnotes:read',
            badge: 'creditNoteInbox',
            // An Operations tool: accountants check credit notes in Accounting → Broker Payments.
            hideFor: ['ACCOUNTANT'],
          },
          {
            to: '/drivers',
            label: 'Driver Management',
            title: 'Driver Management',
            icon: 'truck',
            permission: 'drivers:read',
          },
        ],
      },
    ],
  },
  {
    heading: 'Finance',
    items: [
      {
        to: '/accounting',
        label: 'Financial Management',
        title: 'Financial Management',
        icon: 'accounting',
        permission: 'accounting:read',
        children: [
          {
            to: '/accounting',
            label: 'Monthly Ledger',
            title: 'Financial Management',
            icon: 'ledger',
            permission: 'accounting:read',
            end: true,
          },
          {
            // Client Billing holds the tax invoice, disbursement, debit note and receipt registers.
            to: '/accounting/billing',
            label: 'Client Invoices',
            title: 'Financial Management',
            icon: 'billing',
            permission: 'accounting:read',
            alsoActive: [
              '/accounting/tax-invoices',
              '/accounting/disbursements',
              '/accounting/debit-notes',
              '/accounting/receipts',
            ],
          },
          {
            to: '/accounting/credit-notes',
            label: 'Broker Payments',
            title: 'Broker Payments',
            icon: 'cash',
            permission: 'accounting:read',
          },
          {
            // Accounting's check of Operations' record summaries (made in Record Summary below).
            to: '/accounting/record-summaries',
            label: 'Client Expenses',
            title: 'Record Summary',
            icon: 'receipt',
            permission: 'accounting:read',
          },
        ],
      },
      {
        to: '/reports',
        label: 'Reports',
        title: 'Reports',
        icon: 'reports',
        permission: 'reports:read',
        children: [
          {
            to: '/reports',
            label: 'Payroll',
            title: 'Reports',
            icon: 'payroll',
            permission: 'reports:read',
            end: true,
          },
          {
            to: '/reports/mih',
            label: 'MIH Report',
            title: 'Reports',
            icon: 'mih',
            permission: 'reports:read',
          },
          {
            to: '/reports/import-export',
            label: 'Import & Export',
            title: 'Reports',
            icon: 'importExport',
            permission: 'reports:read',
          },
        ],
      },
      {
        // Record Summary list (its own permission, so Operations can use it).
        to: '/record-summary',
        label: 'Record Summary',
        title: 'Record Summary',
        icon: 'recordsummary',
        permission: 'recordsummaries:read',
        badge: 'recordSummaryInbox',
        // Accountants check record summaries in Accounting → Expense to Clients.
        hideFor: ['ACCOUNTANT'],
      },
      {
        to: '/quotations',
        label: 'Quotation Management',
        title: 'Quotation Management',
        icon: 'quotations',
        permission: 'quotations:read',
      },
      {
        to: '/operations',
        label: 'Declaration Register',
        title: 'Declaration Register',
        icon: 'register',
        permission: 'shipments:read',
      },
    ],
  },
  {
    heading: 'System',
    items: [
      {
        to: '/staff',
        label: 'Staff Management',
        title: 'Staff Management',
        icon: 'staff',
        permission: 'staff:read',
        children: [
          {
            to: '/staff/members',
            label: 'Team members',
            title: 'Staff Management',
            icon: 'team',
            permission: 'staff:read',
          },
          {
            to: '/staff/roles',
            label: 'Roles & permissions',
            title: 'Staff Management',
            icon: 'roles',
            permission: 'staff:read',
          },
        ],
      },
      {
        to: '/settings',
        label: 'System Settings',
        title: 'System Settings',
        icon: 'settings',
        permission: 'settings:read',
        // One page per section (/settings/<tab>); SETTINGS_TABS in SettingsPage lists the same.
        children: (
          [
            ['profile', 'My profile', 'profile'],
            ['company', 'Company', 'company'],
            ['rates', 'Rates', 'rates'],
            ['invoice', 'Tax management', 'tax'],
            ['holidays', 'Public holidays', 'holidays'],
            ['milestones', 'Shipment milestones', 'followup'],
            ['ports', 'Ports', 'ports'],
            ['forwarders', 'Forwarders', 'forwarders'],
            ['consignees', 'Consignees', 'consignees'],
            ['lists', 'Dropdown lists', 'lists'],
          ] as const
        ).map(([tab, label, icon]) => ({
          to: `/settings/${tab}`,
          label,
          title: 'System Settings',
          icon,
          permission: 'settings:read' as const,
        })),
      },
    ],
  },
];

/** Titles for routes that are not sidebar items. Longest prefix wins. */
const EXTRA_TITLES: [string, string][] = [
  ['/accounting/credit-notes', 'Broker Payments'],
  ['/accounting/tax-invoices', 'Tax Invoice'],
  ['/accounting/record-summaries', 'Client Expenses'],
  ['/accounting/disbursements', 'Disbursement'],
  ['/accounting/debit-notes', 'Debit Note'],
  ['/plans/new', 'Create Shipment'],
  ['/plans/import', 'Shipment Management'],
  ['/plans/export', 'Shipment Management'],
  ['/plans/', 'Shipment Details'],
  ['/clients/', 'Client Details'],
  ['/quotations/client/', 'Client Quotations'],
  ['/quotations/', 'Quotation'],
];

/** Tabs inside a sidebar page (Client Billing's sections, same as SECTIONS in billingParts). */
const TABS: [string, string][] = [
  ['/accounting/billing', 'Clients'],
  ['/accounting/tax-invoices', 'Tax Invoices'],
  ['/accounting/disbursements', 'Disbursements'],
  ['/accounting/debit-notes', 'Debit Notes'],
  ['/accounting/receipts', 'Receipts'],
];

/** The last crumb on pages below a list (an editor, a detail page). Longest prefix wins. */
const DETAILS: [string, string][] = [
  ['/plans/new', 'Create Shipment'],
  ['/plans/', 'Shipment Details'],
  ['/clients/', 'Client Details'],
  ['/quotations/client/', 'Client Quotations'],
  ['/quotations/', 'Quotation'],
  ['/accounting/billing/', 'Client'],
  ['/accounting/tax-invoices/', 'Tax Invoice'],
  ['/accounting/disbursements/', 'Disbursement'],
  ['/accounting/debit-notes/', 'Debit Note'],
  ['/accounting/credit-notes/', 'Credit Note'],
  ['/accounting/record-summaries/', 'Record Summary'],
  ['/credit-noted/', 'Credit Note'],
  ['/record-summary/', 'Record Summary'],
];

const under = (pathname: string, to: string) =>
  to.endsWith('/')
    ? pathname.startsWith(to) && pathname.length > to.length
    : pathname === to || pathname.startsWith(`${to}/`);

/**
 * The top bar's breadcrumb, from the sidebar: section › page › tab › detail,
 * e.g. /accounting/billing → Accounting › Client Billing › Clients.
 */
export function crumbsFor(pathname: string): string[] {
  // Sub-items before their parent, so on a tie (/co and its CO Plans) the sub-item wins.
  const entries = NAV.flatMap((g) =>
    g.items.flatMap((i) => [
      ...(i.children ?? []).flatMap((c) =>
        [c.to, ...(c.alsoActive ?? [])].map((to) => ({ to, trail: [i.label, c.label] })),
      ),
      { to: i.to, trail: [i.label] },
    ]),
  );
  const longest = <T extends { to: string }>(list: T[]) =>
    list
      .filter((e) => under(pathname, e.to))
      .reduce<T | undefined>(
        (best, e) => (!best || e.to.length > best.to.length ? e : best),
        undefined,
      );

  const page = longest(entries);
  if (!page) return [titleFor(pathname)];
  const trail = [...page.trail];
  const tab = longest(TABS.map(([to, label]) => ({ to, label })));
  if (tab) trail.push(tab.label);
  // A sub-item's own page (/plans/import) isn't a detail below its parent's "/plans/".
  const detail =
    pathname === page.to ? undefined : longest(DETAILS.map(([to, label]) => ({ to, label })));
  if (detail) trail.push(detail.label);
  return trail;
}

export function titleFor(pathname: string): string {
  const candidates: [string, string][] = [
    ...EXTRA_TITLES,
    ...NAV.flatMap((g) => g.items.map((i) => [i.to, i.title] as [string, string])),
  ];
  const match = candidates
    .filter(([to]) => pathname === to || pathname.startsWith(to.endsWith('/') ? to : `${to}/`))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return match?.[1] ?? 'Grateful Solutions';
}
