import { describe, expect, it } from 'vitest';
import { crumbsFor, titleFor } from './nav';

describe('titleFor', () => {
  it.each([
    ['/overview', 'Dashboard'],
    ['/plans', 'Shipment Management'],
    ['/plans/import', 'Shipment Management'],
    ['/plans/export', 'Shipment Management'],
    ['/plans/new', 'Create Shipment'],
    ['/accounting', 'Financial Management'],
    ['/accounting/credit-notes', 'Broker Payments'],
    ['/accounting/tax-invoices', 'Tax Invoice'],
    ['/cutstock', 'CDC Master List'],
    ['/staff', 'Staff Management'],
    ['/plans/3f6c0a1e-0000-4000-8000-000000000000', 'Shipment Details'],
    ['/clients/3f6c0a1e-0000-4000-8000-000000000000', 'Client Details'],
  ])('%s → %s', (path, title) => expect(titleFor(path)).toBe(title));
});

describe('crumbsFor', () => {
  it.each([
    ['/overview', ['Dashboard']],
    ['/accounting', ['Financial Management', 'Monthly Ledger']],
    ['/accounting/billing', ['Financial Management', 'Client Invoices', 'Clients']],
    ['/accounting/tax-invoices', ['Financial Management', 'Client Invoices', 'Tax Invoices']],
    [
      '/accounting/tax-invoices/abc',
      ['Financial Management', 'Client Invoices', 'Tax Invoices', 'Tax Invoice'],
    ],
    ['/accounting/billing/abc', ['Financial Management', 'Client Invoices', 'Clients', 'Client']],
    ['/accounting/record-summaries', ['Financial Management', 'Client Expenses']],
    ['/co', ['CO Management', 'CO Plans']],
    ['/plans/import', ['Shipment Management', 'Import Plans']],
    ['/plans/export', ['Shipment Management', 'Export Plans']],
    ['/reports/mih', ['Reports', 'MIH Report']],
    ['/settings/company', ['System Settings', 'Company']],
    ['/plans/new', ['Shipment Management', 'Create Shipment']],
    ['/clients/abc', ['Client Management', 'Client Details']],
  ])('%s → %j', (path, crumbs) => expect(crumbsFor(path)).toEqual(crumbs));
});
