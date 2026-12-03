import {
  pgTable,
  text,
  uuid,
  date,
  integer,
  index,
  uniqueIndex,
  jsonb,
  numeric,
  boolean,
  timestamp,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type {
  EstimateMeta,
  EstimateTotals,
  QuotationTerm,
  QuoteShipment,
  RateValue,
} from '@gs/shared';
import { id, timestamps, softDelete, quotationStatusEnum } from './_common';
import { users } from './auth';
import { clients, factories } from './reference';

export interface QuotationColumnDef {
  key: string;
  label: string;
  type: 'wide' | 'text' | 'num' | 'remark';
}

/** Service categories from quotation-system.html (Import SIH port & dry port, …). */
export const quotationTemplates = pgTable('quotation_templates', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  docTitle: text('doc_title').notNull(),
  columns: jsonb('columns').$type<QuotationColumnDef[]>().notNull(),
  defaultRows: jsonb('default_rows').$type<string[][]>().notNull(),
  notes: text('notes'),
  sortOrder: integer('sort_order').notNull().default(0),
  /** Setup › Services: IMP-SEA-SIH, direction, mode, port, the section title printed. */
  code: text('code'),
  direction: text('direction'),
  mode: text('mode'),
  port: text('port'),
  title: text('title'),
  titleZh: text('title_zh'),
  /** Offered on new quotations. */
  active: boolean('active').notNull().default(true),
  /** Conditions printed under this service. */
  terms: jsonb('terms').$type<QuotationTerm[]>().notNull().default([]),
  ...timestamps,
});

export const quotations = pgTable(
  'quotations',
  {
    id: id(),
    quoteNo: text('quote_no').notNull(),
    version: integer('version').notNull().default(1),
    previousVersionId: uuid('previous_version_id').references((): AnyPgColumn => quotations.id, {
      onDelete: 'set null',
    }),
    templateKey: text('template_key')
      .notNull()
      .references(() => quotationTemplates.key),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    toName: text('to_name').notNull(),
    attn: text('attn'),
    quoteDate: date('quote_date').notNull(),
    paymentTermDays: integer('payment_term_days'),
    latePenaltyPctPerDay: numeric('late_penalty_pct_per_day', { precision: 6, scale: 3 }),
    /** "This quotation is valid from clearance date … until further notice." */
    validFrom: date('valid_from'),
    /** Until further notice (true), or to `validTo`. */
    untilFurtherNotice: boolean('until_further_notice').notNull().default(true),
    validTo: date('valid_to'),
    subject: text('subject'),
    /** RATE_SHEET (the rate card; bills read it) or ESTIMATE (one shipment's amounts). */
    kind: text('kind').notNull().default('RATE_SHEET'),
    /** Its ports in order (I., II., …); null = just template_key. */
    sections: jsonb('sections').$type<string[]>(),
    /** Conditions printed under the rates (null on older quotations). */
    terms: jsonb('terms').$type<QuotationTerm[]>(),
    shipment: jsonb('shipment').$type<QuoteShipment>(),
    discountType: text('discount_type').notNull().default('NONE'),
    discountValue: numeric('discount_value', { precision: 12, scale: 2 }).notNull().default('0'),
    vatRate: numeric('vat_rate', { precision: 5, scale: 4 }).notNull().default('0'),
    totals: jsonb('totals').$type<EstimateTotals>(),
    notes: text('notes'),
    status: quotationStatusEnum('status').notNull().default('DRAFT'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
    ...softDelete,
  },
  (t) => [
    uniqueIndex('quotations_no_version_unique').on(t.quoteNo, t.version),
    index('quotations_client_idx').on(t.clientId),
  ],
);

/**
 * Price cells can be text ("As per receipt", "5/10/15"), so each line stores the
 * displayed text per column in `cells`, plus `amounts` with the numeric value when
 * the cell is a plain number (for search and totals).
 */
export const quotationLines = pgTable(
  'quotation_lines',
  {
    id: id(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    cells: jsonb('cells').$type<Record<string, string>>().notNull(),
    amounts: jsonb('amounts').$type<Record<string, number>>().notNull().default({}),
    /** Our cost per column (what we pay); seen and set only with quotations:cost. */
    costs: jsonb('costs').$type<Record<string, string>>().notNull().default({}),
    /** The line's port on a quotation of several (null = the quotation's template_key). */
    templateKey: text('template_key'),
    /** Estimates: basis, qty, unit price, amount, as per receipt, VAT… */
    meta: jsonb('meta').$type<EstimateMeta>(),
    ...timestamps,
  },
  (t) => [index('quotation_lines_quotation_idx').on(t.quotationId)],
);

/**
 * A quotation's extra charges, listed under its rates ("Red signal · 45 USD / Shipment"): once
 * the free-text notes, now one row each so bills and record summaries can pick them by name.
 */
export const quotationCharges = pgTable(
  'quotation_charges',
  {
    id: id(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    description: text('description').notNull(),
    /** USD; null when the charge has no fixed price ("as per receipt"). */
    amount: numeric('amount', { precision: 12, scale: 2 }),
    unit: text('unit'),
    remark: text('remark'),
    /** Our cost (quotations:cost only). */
    cost: numeric('cost', { precision: 12, scale: 2 }),
    ...timestamps,
  },
  (t) => [index('quotation_charges_quotation_idx').on(t.quotationId)],
);

/**
 * The text quotations had before they were made English only (and their notes before they became
 * extra charges), kept once so nothing typed is lost: kind = quotation | line | template.
 */
export const quotationTextBackup = pgTable('quotation_text_backup', {
  id: id(),
  kind: text('kind').notNull(),
  ref: text('ref').notNull(),
  data: jsonb('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The service catalog shared by every port ("Trucking fee", "Handling fee"…): picked when a
 * quotation is made, then priced in that port's columns (20'/40'/LCL for sea and land, weight
 * breaks for air). `mode` / `direction` limit where a service is offered; ALL = everywhere.
 * Deleting one hides it from the picker; quotations already made keep their rows.
 */
export const quotationServices = pgTable(
  'quotation_services',
  {
    id: id(),
    name: text('name').notNull(),
    /** ALL | SEA (container ports, dry port, land border) | AIR. */
    mode: text('mode').notNull().default('ALL'),
    /** ALL | IMPORT | EXPORT. */
    direction: text('direction').notNull().default('ALL'),
    /** Standard remark / per what, filled in when the service is added to a quotation. */
    remark: text('remark'),
    sortOrder: integer('sort_order').notNull().default(0),
    /** Setup › Charges: code, Chinese name, category, as per receipt, VAT, offered. */
    code: text('code'),
    nameZh: text('name_zh'),
    category: text('category').notNull().default('Other'),
    passThrough: boolean('pass_through').notNull().default(false),
    taxable: boolean('taxable').notNull().default(true),
    active: boolean('active').notNull().default(true),
    ...timestamps,
    ...softDelete,
  },
  (t) => [
    uniqueIndex('quotation_services_code_unique')
      .on(t.code)
      .where(sql`${t.deletedAt} IS NULL AND ${t.code} IS NOT NULL`),
    uniqueIndex('quotation_services_name_unique')
      .on(sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

/**
 * Setup › Rates: a port's price for one charge, per basis (20'GP, LCL per CBM / ton with a
 * minimum, a truck, a weight tier…), for every client or one client only. New quotations start
 * from these; a saved quotation keeps the prices it was made with.
 */
export const quotationRates = pgTable(
  'quotation_rates',
  {
    id: id(),
    templateKey: text('template_key')
      .notNull()
      .references(() => quotationTemplates.key, { onDelete: 'cascade' }),
    chargeId: uuid('charge_id')
      .notNull()
      .references(() => quotationServices.id),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    /** Trucking to / from this factory (null = not factory-specific). */
    factoryId: uuid('factory_id').references(() => factories.id, { onDelete: 'set null' }),
    label: text('label').notNull(),
    unit: text('unit'),
    remark: text('remark'),
    optional: boolean('optional').notNull().default(false),
    values: jsonb('values').$type<RateValue[]>().notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
    ...softDelete,
  },
  (t) => [index('quotation_rates_template_idx').on(t.templateKey)],
);

/** Who moved a quotation to which status, when (the detail page's History). */
export const quotationStatusHistory = pgTable(
  'quotation_status_history',
  {
    id: id(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    status: quotationStatusEnum('status').notNull(),
    byId: uuid('by_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('quotation_status_history_quotation_idx').on(t.quotationId)],
);
