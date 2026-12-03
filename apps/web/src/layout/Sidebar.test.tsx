import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ROLE_DEFAULT_PERMISSIONS,
  hasPermission,
  type RoleCode,
  type SessionUser,
} from '@gs/shared';
import { Sidebar } from './Sidebar';

const authState: { user: SessionUser | null } = { user: null };
vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: authState.user,
    can: (p: Parameters<typeof hasPermission>[1]) =>
      !!authState.user && hasPermission(authState.user.permissions, p),
    logout: vi.fn(),
  }),
}));
vi.mock('../lib/api', () => ({
  api: vi.fn(async () => ({
    openFollowUps: 8,
    overdueFollowUps: 4,
    unreadNotifications: 0,
    creditNoteInbox: 0,
    recordSummaryInbox: 0,
  })),
}));

function renderAs(role: RoleCode, path = '/overview') {
  authState.user = {
    id: '00000000-0000-0000-0000-000000000001',
    email: 'x@gs.local',
    fullName: 'Aden Whitfield',
    jobTitle: 'Customer Service Manager',
    avatarUrl: null,
    role,
    permissions: [...ROLE_DEFAULT_PERMISSIONS[role]],
    clientIds: null,
    clientScopes: {},
  };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Sidebar open={false} onNavigate={() => {}} onToggleCollapse={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const links = () =>
  within(screen.getByRole('navigation'))
    .getAllByRole('link')
    .map((a) => a.textContent?.replace(/\d+$/, '').trim());

describe('Sidebar', () => {
  it('shows every section to an Admin, in prototype order', () => {
    renderAs('ADMIN');
    expect(links()).toEqual([
      'Dashboard',
      'Performance Analytics',
      'Import Plans',
      'Export Plans',
      'CO Plans',
      'Breakdown',
      'Client Management',
      'CDC Master List',
      'Document Management',
      'PDF Tools',
      'Follow-up Tracking',
      'Seal Plans',
      'Credit Notes',
      'Driver Management',
      'Monthly Ledger',
      'Client Invoices',
      'Broker Payments',
      'Client Expenses',
      'Payroll',
      'MIH Report',
      'Import & Export',
      'Record Summary',
      'Quotation Management',
      'Declaration Register',
      'Team members',
      'Roles & permissions',
      'My profile',
      'Company',
      'Rates',
      'Tax management',
      'Public holidays',
      'Shipment milestones',
      'Ports',
      'Forwarders',
      'Consignees',
      'Dropdown lists',
    ]);
    expect(screen.getByRole('button', { name: 'Staff Management' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'System Settings' })).toBeInTheDocument();
  });

  it('hides finance from Operators and admin pages from Viewers', () => {
    renderAs('OPERATOR');
    expect(screen.queryByRole('button', { name: 'Financial Management' })).not.toBeInTheDocument();
    expect(links()).not.toContain('Monthly Ledger');
    expect(links()).not.toContain('Payroll');
    expect(links()).toContain('Import Plans');
  });

  it('shows Reports (payroll) to Accountants', () => {
    renderAs('ACCOUNTANT');
    expect(screen.getByRole('button', { name: 'Reports' })).toBeInTheDocument();
    expect(links()).toContain('Payroll');
  });

  it('keeps Reports (payroll) from Viewers', () => {
    renderAs('VIEWER');
    expect(screen.queryByRole('button', { name: 'Reports' })).not.toBeInTheDocument();
    expect(links()).not.toContain('Payroll');
  });

  it('leaves the Operations tools Credit Note and Record Summary out for Accountants', () => {
    renderAs('ACCOUNTANT');
    expect(links()).toContain('Broker Payments');
    expect(links()).not.toContain('Credit Notes');
    expect(links()).not.toContain('Record Summary');
  });

  it('gives a Customs Broker only Shipping Plans, Seal Plans, Drivers, Credit Note and Operations', () => {
    renderAs('CUSTOMS_BROKER');
    expect(links()).toEqual([
      'Import Plans',
      'Export Plans',
      'Seal Plans',
      'Credit Notes',
      'Driver Management',
      'Declaration Register',
    ]);
  });

  it('groups Seal Plans, Credit Notes and Drivers under Brokerage Management, open on its pages', () => {
    renderAs('ADMIN', '/drivers');
    expect(screen.getByRole('button', { name: 'Brokerage Management' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('link', { name: 'Driver Management' })).toHaveClass('active');
    expect(screen.queryByText('Brokerage', { exact: true })).not.toBeInTheDocument();
  });

  it('hides staff management from Viewers', () => {
    renderAs('VIEWER');
    expect(links()).not.toContain('Staff Management');
    expect(screen.queryByText('System')).toBeInTheDocument(); // Settings still readable
  });

  it('marks the current route active', () => {
    renderAs('MANAGER', '/plans/export');
    expect(screen.getByRole('button', { name: 'Shipment Management' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('link', { name: 'Export Plans' })).toHaveClass('active');
    expect(screen.getByRole('link', { name: 'Import Plans' })).not.toHaveClass('active');
  });

  it('makes Accounting a dropdown, open while inside it', async () => {
    renderAs('ACCOUNTANT', '/accounting/tax-invoices');
    const toggle = screen.getByRole('button', { name: 'Financial Management' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Client Invoices' })).toHaveClass('active');
    toggle.click();
    expect(await screen.findByRole('button', { name: 'Financial Management' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('renders the follow-up badge from the API', async () => {
    renderAs('MANAGER');
    expect(await screen.findByLabelText('8 open')).toHaveTextContent('8');
  });
});
