import { z } from 'zod';
import {
  DOCUMENT_CATEGORIES,
  FOLLOW_UP_PRIORITIES,
  FOLLOW_UP_STATUSES,
  LOOKUP_TYPES,
  MILESTONE_OFFSET_UNITS,
  PORT_KINDS,
  QUOTATION_STATUSES,
  STAFF_STATUSES,
  type DocumentCategory,
  type FollowUpPriority,
  type FollowUpStatus,
  type LookupType,
  type MilestoneMode,
  type MilestoneOffsetUnit,
  type PortKind,
  type QuotationStatus,
  type StaffStatus,
} from '../enums';
import {
  PERMISSIONS,
  ROLE_CODES,
  type ClientScopes,
  type Permission,
  type RoleCode,
} from '../permissions';
import { clientScopesSchema } from './auth';
import { paginationQuerySchema } from './common';
import { boolParam, decimal, optDateTime, optText, optUuid } from './fields';
import {
  RATE_BASIS_CODES,
  RATE_METHODS,
  type EstimateMeta,
  type EstimateTotals,
  type QuoteChargeType,
  type QuoteRateLine,
  type QuoteShipment,
} from '../quotePricing';

/* ------------------------------ Passwords ------------------------------ */

/** At least 10 characters with a letter and a digit. */
export const passwordSchema = z
  .string()
  .min(10, 'At least 10 characters')
  .max(200)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Use letters and at least one number');

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Choose a different password',
    path: ['newPassword'],
  });

/* ------------------------------ Staff & roles ------------------------------ */

export const staffInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  role: z.enum(ROLE_CODES),
  jobTitle: optText(120),
  department: optText(80),
  phone: optText(40),
  status: z.enum(STAFF_STATUSES).default('ACTIVE'),
  /** Temporary password the person changes after first sign-in. */
  password: passwordSchema,
  /** Per-user tweaks on top of the role: extra permissions and removed ones. */
  permissionsAdd: z.array(z.enum(PERMISSIONS)).default([]),
  permissionsRemove: z.array(z.enum(PERMISSIONS)).default([]),
  /** Clients this person may work with; null = every client. */
  clientIds: z
    .array(z.string().uuid())
    .min(1, 'Choose at least one client, or allow all clients')
    .nullable()
    .default(null),
  /** Sections with their own client access, replacing clientIds there. */
  clientScopes: clientScopesSchema.default({}),
});
export const staffUpdateSchema = staffInputSchema.omit({ password: true, email: true }).partial();
export const resetPasswordSchema = z.object({ password: passwordSchema });
export const rolePermissionsSchema = z.object({ permissions: z.array(z.enum(PERMISSIONS)) });

export interface StaffMember {
  id: string;
  email: string;
  fullName: string;
  /** Profile picture URL (set in My profile), or null to show initials. */
  avatarUrl: string | null;
  role: RoleCode;
  jobTitle: string | null;
  department: string | null;
  phone: string | null;
  status: StaffStatus;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  permissionsAdd: Permission[];
  permissionsRemove: Permission[];
  /** null = every client. */
  clientIds: string[] | null;
  clientScopes: ClientScopes;
  /** The GSManagement user this account signs in as (when sign-in goes through GSManagement). */
  gsmUserId: number | null;
  /** Our permissions their GSManagement roles grant, as of their last sign-in or refresh. */
  gsmPermissions: Permission[] | null;
}

/* ---------- GSManagement users, roles and permissions (Staff Management, GSM sign-in) ---------- */

export interface GsmPermission {
  id: number;
  /** GSManagement's name, e.g. ViewShipment, CreateUser. */
  permissionName: string;
  description?: string | null;
  /** GSManagement's grouping, e.g. Shipment, User, Attendance. */
  module: string;
}
export interface GsmRole {
  id: number;
  roleName: string;
  description: string | null;
  createdAt?: string;
  permissions: { id: number; permissionName: string; module?: string }[];
}
export interface GsmUser {
  id: number;
  userName: string;
  email: string;
  isActive: boolean;
  imageUrl: string | null;
  roles: { id: number; roleName: string; permissions: { id: number; permissionName: string }[] }[];
}
export interface GsmPaged<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

const gsmUserName = z.string().trim().min(2, 'Enter a username').max(100);
const gsmEmail = z.string().trim().toLowerCase().email('Enter a valid email address').max(200);
const gsmRoleIds = z.array(z.number().int().positive()).max(50);

export const gsmUserCreateSchema = z.object({
  userName: gsmUserName,
  email: gsmEmail,
  password: passwordSchema,
  roleIds: gsmRoleIds.default([]),
});
export const gsmUserUpdateSchema = z.object({
  userName: gsmUserName,
  email: gsmEmail,
  isActive: z.boolean(),
  /** Blank = keep the current password. */
  newPassword: z.preprocess((v) => (v === '' ? undefined : v), passwordSchema.optional()),
  /** Replaces all their roles. */
  roleIds: gsmRoleIds,
});
export const gsmRoleInputSchema = z.object({
  roleName: z.string().trim().min(2, 'Enter a role name').max(50),
  description: z.string().trim().max(200).default(''),
  permissionIds: z.array(z.number().int().positive()).max(500).default([]),
});
export type GsmUserCreate = z.infer<typeof gsmUserCreateSchema>;
export type GsmUserUpdate = z.infer<typeof gsmUserUpdateSchema>;
export type GsmRoleInput = z.infer<typeof gsmRoleInputSchema>;

export interface RoleInfo {
  code: RoleCode;
  name: string;
  permissions: Permission[];
  members: number;
}

/* ------------------------------ Follow-ups ------------------------------ */

export const followUpInputSchema = z.object({
  subject: z.string().trim().min(3, 'Enter a subject').max(200),
  notes: optText(2000),
  clientId: optUuid,
  shipmentId: optUuid,
  assigneeId: optUuid,
  actualAt: optDateTime,
  /** Local Phnom Penh date-time "YYYY-MM-DDTHH:mm" (from a datetime-local input) or ISO. */
  dueAt: z
    .string()
    .trim()
    .max(40)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : undefined)),
  priority: z.enum(FOLLOW_UP_PRIORITIES).default('MEDIUM'),
  status: z.enum(FOLLOW_UP_STATUSES).default('OPEN'),
});
export const followUpUpdateSchema = followUpInputSchema.partial();

export const followUpListQuerySchema = paginationQuerySchema.extend({
  status: z.enum([...FOLLOW_UP_STATUSES, 'ACTIVE'] as const).optional(),
  priority: z.enum(FOLLOW_UP_PRIORITIES).optional(),
  assigneeId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  overdue: boolParam,
});

export interface FollowUpRow {
  id: string;
  reference: string;
  subject: string;
  notes: string | null;
  clientId: string | null;
  clientName: string | null;
  shipmentId: string | null;
  shipmentReference: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  actualAt: string | null;
  milestoneRuleId: string | null;
  ownerRole: string | null;
  completionField: string | null;
  priority: FollowUpPriority;
  status: FollowUpStatus;
  overdue: boolean;
  completedLate: boolean;
  completedAt: string | null;
}

export interface MilestoneRule {
  id: string;
  mode: MilestoneMode;
  code: string;
  name: string;
  sequence: number;
  anchorCode: string;
  offsetValue: number;
  offsetUnit: MilestoneOffsetUnit;
  ownerRole: string;
  completionField: string | null;
  remindBefore: number;
  escalateAfter: number;
  skipWhenClearedByOther: boolean;
  active: boolean;
}

export const milestoneRuleUpdateSchema = z.object({
  offsetValue: z.number().int().min(-365).max(365),
  offsetUnit: z.enum(MILESTONE_OFFSET_UNITS),
  ownerRole: z.string().trim().min(2).max(80),
  remindBefore: z.number().int().min(0).max(720),
  escalateAfter: z.number().int().min(0).max(720),
  active: z.boolean(),
});

/* ------------------------------ Documents ------------------------------ */

export const documentMetaSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title').max(200),
  category: z.enum(DOCUMENT_CATEGORIES).default('OTHER'),
  statusLabel: optText(60),
  shipmentId: optUuid,
  clientId: optUuid,
  /** A credit note's or record summary's support document (⋯ → Upload support documents). */
  creditNoteId: optUuid,
  recordSummaryId: optUuid,
  /** Grateful's own file (form data sends "true"). */
  company: z.preprocess((v) => v === true || v === 'true', z.boolean()).optional(),
});

export const documentListQuerySchema = paginationQuerySchema.extend({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  shipmentId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  creditNoteId: z.string().uuid().optional(),
  recordSummaryId: z.string().uuid().optional(),
  /**
   * client: the client's own attachments (with clientId; not a shipment's, credit note's or
   * record summary's). company: Grateful's own files.
   */
  attachedTo: z.enum(['client', 'company']).optional(),
});

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  BILL_OF_LADING: 'Bill of Lading',
  CUSTOMS_DECLARATION: 'Customs Declaration',
  CERTIFICATE_OF_ORIGIN: 'Certificate of Origin',
  COMMERCIAL_INVOICE: 'Commercial Invoice',
  PACKING_LIST: 'Packing List',
  CONTRACT: 'Contract',
  POLICY: 'Policy',
  OTHER: 'Other',
};

export interface DocumentRow {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  category: DocumentCategory;
  statusLabel: string | null;
  shipmentId: string | null;
  shipmentReference: string | null;
  clientId: string | null;
  clientName: string | null;
  creditNoteId: string | null;
  recordSummaryId: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

/* ------------------------------ Operations ------------------------------ */

export const declarationRegisterQuerySchema = paginationQuerySchema.extend({
  clientId: z.string().uuid().optional(),
  direction: z.enum(['IMPORT', 'EXPORT']).optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  ledger: z.enum(['with', 'without']).optional(),
});

export interface DeclarationRegisterRow {
  id: string;
  /** Null = pending (an air shipment's, before customs numbers it). */
  declareNo: string | null;
  declareDate: string;
  portCode: string | null;
  shipmentId: string;
  shipmentReference: string;
  hblNo: string | null;
  clientCode: string;
  direction: 'IMPORT' | 'EXPORT';
  clearanceStatus: string;
  ledgerId: string | null;
  invNo: string | null;
  documents: number;
  cdcLines: number;
}

/* ------------------------------ Quotations ------------------------------ */

const quoteIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optIsoDate = quoteIsoDate
  .nullish()
  .or(z.literal('').transform(() => null))
  .transform((v) => v || null);
const num0 = z.coerce.number().min(0).max(1e9);
export const quoteShipmentSchema = z.object({
  c20: z.coerce.number().int().min(0).max(999).default(0),
  c40: z.coerce.number().int().min(0).max(999).default(0),
  w20: num0.nullish().transform((v) => v ?? null),
  w40: num0.nullish().transform((v) => v ?? null),
  cbm: num0.nullish().transform((v) => v ?? null),
  kg: num0.nullish().transform((v) => v ?? null),
  truck: z.enum(['', ...RATE_BASIS_CODES] as [string, ...string[]]).default(''),
  trucks: z.coerce.number().int().min(0).max(99).default(1),
  optional: z.array(z.string()).default([]),
});
const estimateMetaSchema = z.object({
  basis: z.enum(RATE_BASIS_CODES as [string, ...string[]]).nullable(),
  basisLabel: z.string().max(60),
  qty: num0.nullable(),
  unitPrice: num0.nullable(),
  original: num0.nullable(),
  amount: num0.nullable(),
  pass: z.boolean(),
  taxable: z.boolean(),
  tba: z.boolean(),
  rateText: z.string().max(300).nullable(),
  chargeId: z.string().uuid().nullable(),
  reason: z.string().max(300).default(''),
});
export const QUOTATION_KINDS = ['RATE_SHEET', 'ESTIMATE'] as const;
export type QuotationKind = (typeof QUOTATION_KINDS)[number];
/** A condition printed under the rates, in English (and Chinese, if any). */
export interface QuotationTerm {
  en: string;
  zh: string;
}
const termSchema = z.object({
  en: z.string().trim().min(1).max(600),
  zh: z.string().max(300).default(''),
});

export const quotationInputSchema = z
  .object({
    templateKey: z.string().min(1, 'Choose a service category'),
    clientId: optUuid,
    toName: z.string().trim().min(2, 'Who is the quotation for?').max(200),
    attn: optText(120),
    quoteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date'),
    paymentTermDays: z.coerce
      .number()
      .int()
      .min(0)
      .max(365)
      .nullish()
      .transform((v) => v ?? null),
    latePenaltyPctPerDay: decimal(3, { min: 0 }),
    /** Valid from (clearance date); blank = from the quotation date. */
    validFrom: optIsoDate,
    /** Until further notice (default), or to this date. */
    untilFurtherNotice: z.boolean().default(true),
    validTo: optIsoDate,
    /** "Import Clearance Quotation (BY SEA) (Tax Exemption)". */
    subject: optText(300),
    /** Rate quotation (the rate card) or a shipment estimate (amounts, VAT, total). */
    kind: z.enum(QUOTATION_KINDS).default('RATE_SHEET'),
    /** Its ports in order (I., II., …); none = just `templateKey`. */
    sections: z.array(z.string().min(1)).optional(),
    /** Each line's port (as `lines`); none = the first. */
    lineSections: z.array(z.string()).optional(),
    /** Estimate lines: basis, qty, unit price, amount… (as `lines`). */
    lineMeta: z.array(estimateMetaSchema.nullable()).optional(),
    /** Conditions printed under the rates; also listed as extra charges for bills. */
    terms: z.array(termSchema).optional(),
    shipment: quoteShipmentSchema.nullish(),
    discountType: z.enum(['NONE', 'PERCENT', 'AMOUNT']).default('NONE'),
    discountValue: num0.default(0),
    /** 0 or 0.10. */
    vatRate: z.coerce.number().min(0).max(1).default(0),
    /** Free-text conditions; the priced items are `charges`. */
    notes: optText(4000),
    /** One object per row: column key → displayed text ("As per receipt", "60", "5/10/15"). */
    lines: z.array(z.record(z.string().max(300))).min(1, 'Add at least one row'),
    /** Our cost per rate row, as `lines` (column key → cost); saved only with quotations:cost. */
    costs: z.array(z.record(z.string().max(300))).optional(),
    /** Extra charges under the rates (Red signal 45 / Shipment…), picked on bills and summaries. */
    charges: z
      .array(
        z.object({
          description: z.string().trim().min(1, 'Name each extra charge').max(200),
          amount: decimal(2, { min: 0 }),
          unit: optText(40),
          remark: optText(500),
          /** Our cost (quotations:cost only). */
          cost: decimal(2, { min: 0 }).optional(),
        }),
      )
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.untilFurtherNotice && (!v.validTo || (v.validFrom && v.validTo < v.validFrom)))
      ctx.addIssue({
        code: 'custom',
        path: ['validTo'],
        message: 'Valid-to date must be on or after the valid-from date',
      });
    v.lineMeta?.forEach((m, i) => {
      if (m && m.unitPrice !== m.original && !m.reason.trim())
        ctx.addIssue({
          code: 'custom',
          path: ['lineMeta', i, 'reason'],
          message: `Give a reason for the changed price on line ${i + 1}`,
        });
    });
  });
export type QuotationInput = z.input<typeof quotationInputSchema>;

export const quotationListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(QUOTATION_STATUSES).optional(),
  clientId: z.string().uuid().optional(),
  templateKey: z.string().optional(),
  latestOnly: boolParam,
});

export interface QuotationTemplate {
  key: string;
  label: string;
  docTitle: string;
  columns: { key: string; label: string; type: 'wide' | 'text' | 'num' | 'remark' }[];
  defaultRows: string[][];
  notes: string | null;
  /** Charge basis: SEA (20'/40'/LCL…) or AIR (weight breaks). */
  mode: QuotationMode;
  direction: QuotationDirection;
  /** Setup › Services: IMP-SEA-SIH, the port code, the section title printed, active. */
  code: string;
  port: string;
  title: string;
  titleZh: string | null;
  active: boolean;
  /** Conditions printed under this service. */
  terms: QuotationTerm[];
}

export const quotationLaneInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]+$/, 'Code: use capital letters, digits and dashes, e.g. IMP-SEA-KPT'),
  direction: z.enum(['IMPORT', 'EXPORT']),
  mode: z.enum(['SEA', 'AIR']),
  port: z.string().trim().toUpperCase().min(1, 'Enter the port code, e.g. PNH').max(20),
  title: z.string().trim().min(2, 'Enter the section title printed on the quotation').max(200),
  titleZh: optText(200),
  active: z.boolean().default(true),
  terms: z.array(termSchema).max(60).default([]),
});
export type QuotationLaneInput = z.input<typeof quotationLaneInputSchema>;

const rateValueSchema = z.object({
  b: z.enum(RATE_BASIS_CODES as [string, ...string[]]),
  m: z.enum(RATE_METHODS),
  a: num0.nullish(),
  cbm: num0.nullish(),
  ton: num0.nullish(),
  min: num0.nullish(),
  addOn: num0.nullish(),
  extra: num0.nullish(),
  text: z.string().max(120).nullish(),
});
export const quotationRateInputSchema = z.object({
  templateKey: z.string().min(1),
  chargeId: z.string().uuid('Choose a charge'),
  clientId: optUuid,
  factoryId: optUuid,
  label: z.string().trim().min(1, 'Enter the line number, e.g. 2 or 1A').max(10),
  unit: optText(80),
  remark: optText(300),
  optional: z.boolean().default(false),
  values: z.array(rateValueSchema).min(1, 'Tick at least one column with a price'),
  sortOrder: z.coerce.number().int().min(0).max(100000).optional(),
});
export type QuotationRateInput = z.input<typeof quotationRateInputSchema>;

/** A factory goods are trucked to / from (Setup › Factories). */
export interface Factory {
  id: string;
  clientId: string;
  name: string;
  address: string | null;
  isActive: boolean;
  sortOrder: number;
}
export const factoryInputSchema = z.object({
  clientId: z.string().uuid('Choose the client that owns the factory'),
  name: z.string().trim().min(2, 'Enter the factory name, e.g. SPORTLINE – Bati, Takeo').max(80),
  address: optText(300),
  isActive: z.boolean().default(true),
});
export type FactoryInput = z.input<typeof factoryInputSchema>;
export type QuotationRate = QuoteRateLine;

/** How a port prices: SEA = 20'/40'/LCL (container ports, dry port, land border), AIR = weight breaks. */
export const QUOTATION_MODES = ['SEA', 'AIR'] as const;
export type QuotationMode = (typeof QUOTATION_MODES)[number];
export type QuotationDirection = 'IMPORT' | 'EXPORT';

/** A port's charge basis, from its template: air ports price by weight break. */
export const templateMode = (t: { key: string; label: string }): QuotationMode =>
  /(^|_)air($|_)/i.test(t.key) || /\bAIR(PORT)?\b/i.test(t.label) ? 'AIR' : 'SEA';
export const templateDirection = (t: { key: string; label: string }): QuotationDirection =>
  /^export/i.test(t.key) || /\bEXPORT\b/i.test(t.label) ? 'EXPORT' : 'IMPORT';

export const QUOTE_CHARGE_CATEGORIES = [
  'Trucking',
  'Clearance',
  'Handling',
  'Port',
  'Government',
  'Surcharge',
  'Other',
] as const;

/** A charge type (Setup › Charges): one catalog for every port; ports price it in Rates. */
export interface QuotationService extends QuoteChargeType {
  mode: 'ALL' | QuotationMode;
  direction: 'ALL' | QuotationDirection;
}

export const quotationServiceInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]*$/, 'Code: use capital letters, digits and dashes, e.g. STORAGE')
    .max(30)
    .nullish()
    .transform((v) => v || null),
  name: z.string().trim().min(2, 'Enter the English name').max(200),
  nameZh: optText(200),
  category: z.enum(QUOTE_CHARGE_CATEGORIES).default('Other'),
  passThrough: z.boolean().default(false),
  taxable: z.boolean().default(true),
  active: z.boolean().default(true),
  mode: z.enum(['ALL', 'SEA', 'AIR']).default('ALL'),
  direction: z.enum(['ALL', 'IMPORT', 'EXPORT']).default('ALL'),
  remark: optText(300),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
});
export type QuotationServiceInput = z.input<typeof quotationServiceInputSchema>;

/** Services offered at a port: same mode (or ALL) and same direction (or ALL). */
export const servicesForTemplate = (
  services: readonly QuotationService[],
  t: { key: string; label: string },
) => {
  const mode = templateMode(t);
  const direction = templateDirection(t);
  return services.filter(
    (s) =>
      (s.mode === 'ALL' || s.mode === mode) && (s.direction === 'ALL' || s.direction === direction),
  );
};

export interface QuotationRow {
  id: string;
  quoteNo: string;
  version: number;
  status: QuotationStatus;
  templateKey: string;
  templateLabel: string;
  clientId: string | null;
  clientName: string | null;
  toName: string;
  quoteDate: string;
  lineCount: number;
  /** Extra charges listed under the rates. */
  chargeCount: number;
  isLatest: boolean;
  kind: QuotationKind;
  subject: string | null;
  /** Service codes of its ports (IMP-SEA-SIH…), in order. */
  laneCodes: string[];
  /** Its ports' template keys, in order (the first is `templateKey`). */
  sectionKeys: string[];
  validTo: string | null;
  untilFurtherNotice: boolean;
  /** Estimates: the estimated total (USD). */
  total: number | null;
}

/** One port of a quotation (I., II., …). */
export interface QuotationSection {
  templateKey: string;
  label: string;
  title: string;
  titleZh: string | null;
  code: string;
  mode: QuotationMode;
  direction: QuotationDirection;
  columns: QuotationTemplate['columns'];
}

export interface QuotationHistoryEntry {
  status: QuotationStatus;
  by: string | null;
  at: string;
  note: string | null;
}

export interface QuotationDetail extends Omit<
  QuotationRow,
  'lineCount' | 'chargeCount' | 'isLatest' | 'laneCodes' | 'total' | 'sectionKeys'
> {
  attn: string | null;
  paymentTermDays: number | null;
  latePenaltyPctPerDay: string | null;
  validFrom: string | null;
  notes: string | null;
  docTitle: string;
  /** Signs the quotation ("Best regards, …"): whoever made it. */
  createdByName: string | null;
  columns: QuotationTemplate['columns'];
  lines: Record<string, string>[];
  /** Our cost per rate row (as `lines`); only for people with quotations:cost. */
  costs?: Record<string, string>[];
  charges: {
    description: string;
    amount: string | null;
    unit: string | null;
    remark: string | null;
    /** Only for people with quotations:cost. */
    cost?: string | null;
  }[];
  versions: { id: string; version: number; status: QuotationStatus; quoteDate: string }[];
  validTo: string | null;
  sections: QuotationSection[];
  /** Each line's port (as `lines`). */
  lineSections: string[];
  /** Estimate lines' basis, qty, price and amount (as `lines`; null on rate sheets). */
  lineMeta: (EstimateMeta | null)[];
  /** Conditions printed under the rates (null on older quotations: their extra charges). */
  terms: QuotationTerm[] | null;
  shipment: QuoteShipment | null;
  discountType: 'NONE' | 'PERCENT' | 'AMOUNT';
  discountValue: number;
  vatRate: number;
  totals: EstimateTotals | null;
  history: QuotationHistoryEntry[];
}

/* ------------------------------ Settings ------------------------------ */

export const companyBankSchema = z.object({
  bankName: z.string().trim().min(1, 'Enter the bank').max(120),
  accountName: optText(200),
  accountNo: z.string().trim().min(1, 'Enter the account number').max(60),
  /** The one account printed on invoices (at most one is set; none means the first). */
  onInvoice: z.boolean().optional(),
});

export const companySchema = z.object({
  nameEn: z.string().trim().min(2).max(200),
  nameKm: optText(200),
  vattin: optText(40),
  addressEn: optText(400),
  addressKm: optText(400),
  phone: optText(60),
  /** Legacy single account, kept in step with the invoice account for older readers. */
  bankName: optText(120),
  bankAccountName: optText(200),
  bankAccountNo: optText(60),
  /** Every account clients can pay into, in print order. */
  banks: z.array(companyBankSchema).max(10).optional(),
});
export type CompanyInput = z.input<typeof companySchema>;

/**
 * The company's bank accounts, in print order: the `banks` list, or the one legacy account
 * saved before the list existed.
 */
export function companyBanks(c: {
  banks?: CompanyBankLike[];
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNo?: string | null;
}): { bankName: string; accountName: string; accountNo: string; onInvoice: boolean }[] {
  const list: CompanyBankLike[] = c.banks?.length
    ? c.banks
    : [{ bankName: c.bankName, accountName: c.bankAccountName, accountNo: c.bankAccountNo }];
  return list
    .map((b) => ({
      bankName: b.bankName ?? '',
      accountName: b.accountName ?? '',
      accountNo: b.accountNo ?? '',
      onInvoice: !!b.onInvoice,
    }))
    .filter((b) => b.bankName || b.accountName || b.accountNo);
}
type CompanyBankLike = {
  bankName?: string | null;
  accountName?: string | null;
  accountNo?: string | null;
  onInvoice?: boolean | null;
};

/** The one account printed on invoices: the one chosen in Settings → Company, else the first. */
export function invoiceBank(c: Parameters<typeof companyBanks>[0]) {
  const banks = companyBanks(c);
  return banks.find((b) => b.onInvoice) ?? banks[0];
}

export const exchangeRateInputSchema = z.object({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date'),
  usdToKhr: decimal(4, { min: 1, allowEmpty: false }),
});
export const exchangeRateUpdateSchema = exchangeRateInputSchema.partial();

/** Result of importing dated rates from a spreadsheet (preview with dryRun, then apply). */
export interface ExchangeRateImportResult {
  dryRun: boolean;
  /** Dates found in the file, one rate each. */
  rates: { effectiveDate: string; usdToKhr: string; status: 'new' | 'changed' | 'same' }[];
  created: number;
  updated: number;
  unchanged: number;
  skipped: { sheet: string; row: number; message: string }[];
}

export const portInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,8}$/, '3–8 letters/digits, e.g. SHV11'),
  customsPortNo: optText(10),
  name: z.string().trim().min(2).max(120),
  shortName: z.string().trim().toUpperCase().min(2).max(30),
  kind: z.enum(PORT_KINDS),
  isActive: z.boolean().default(true),
});
export const forwarderUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  contactEmail: optText(200),
  isActive: z.boolean().optional(),
});
export const consigneeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  clientId: optUuid,
  countryIso2: optText(2),
  address: optText(400),
  isActive: z.boolean().optional(),
});
export const lookupValueInputSchema = z.object({
  type: z.enum(LOOKUP_TYPES),
  value: z.string().trim().min(1).max(80),
  label: optText(120),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

/** Last fetch of the official rate from the MEF open-data API (auto or "Update now"). */
export interface ExchangeRateSyncStatus {
  at: string; // ISO timestamp of the attempt
  trigger: 'auto' | 'manual';
  ok: boolean;
  /** The rate's own date (MEF "valid_date"), its value, and what happened to our list. */
  effectiveDate?: string;
  usdToKhr?: string;
  result?: 'new' | 'changed' | 'same';
  error?: string;
}

/* ---------- Fuel & precious-metal prices (Settings → Rates) ---------- */

/** Last automatic or manual fetch of fuel or metal prices. */
export interface MarketSyncStatus {
  at: string; // ISO timestamp of the attempt
  trigger: 'auto' | 'manual';
  ok: boolean;
  /** Rows the fetch added / changed (0 + 0 = already up to date). */
  added?: number;
  updated?: number;
  error?: string;
}

export const METAL_SYMBOLS = ['XAU', 'XAG', 'XPT'] as const;
export type MetalSymbol = (typeof METAL_SYMBOLS)[number];
export const METAL_LABEL: Record<MetalSymbol, string> = {
  XAU: 'Gold',
  XAG: 'Silver',
  XPT: 'Platinum',
};
/** Grams per troy ounce, and the Cambodian gold weights (1 chi = 3.75 g, 1 damlung = 10 chi). */
export const GRAMS_PER_TROY_OZ = 31.1034768;
export const GRAMS_PER_CHI = 3.75;
export const GRAMS_PER_DAMLUNG = 37.5;

/** Retail fuel price ceiling set by the Ministry of Commerce, in riel per litre. */
export interface FuelPriceRow {
  id: string;
  startDate: string;
  endDate: string | null;
  gasoline92: string;
  gasoil: string;
  sourceLink: string | null;
  source: 'MEF' | 'manual';
}

export interface MetalQuote {
  symbol: MetalSymbol;
  /** Latest international spot price (USD per troy ounce) and the day before it, if known. */
  latest: { usdPerOz: string; priceDate: string; fetchedAt: string } | null;
  previous: { usdPerOz: string; priceDate: string } | null;
}

export interface MarketPrices {
  /** Newest period first. */
  fuel: FuelPriceRow[];
  fuelSync: MarketSyncStatus | null;
  /** False when the server has automatic updates turned off (FUEL_PRICE_SYNC=false). */
  fuelAutoSync: boolean;
  metals: MetalQuote[];
  metalSync: MarketSyncStatus | null;
  metalAutoSync: boolean;
  /** Latest dated USD→KHR rate, for showing metal prices in riel. */
  usdToKhr: string | null;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date');
export const fuelPriceInputSchema = z
  .object({
    startDate: isoDate,
    endDate: isoDate
      .nullish()
      .or(z.literal(''))
      .transform((v) => v || null),
    gasoline92: decimal(0, { min: 1, allowEmpty: false }),
    gasoil: decimal(0, { min: 1, allowEmpty: false }),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: 'The end date is before the start date',
    path: ['endDate'],
  });
export type FuelPriceInput = z.input<typeof fuelPriceInputSchema>;

/** A Cambodian public holiday: document issue dates skip it, like a weekend. */
export const publicHolidayInputSchema = z.object({
  holidayDate: isoDate,
  name: z.string().trim().min(2, 'Enter the holiday name').max(120),
  nameKh: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  note: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});
export type PublicHolidayInput = z.input<typeof publicHolidayInputSchema>;
export interface PublicHoliday {
  id: string;
  holidayDate: string;
  name: string;
  nameKh: string | null;
  note: string | null;
}

/** Settings → Invoice Management: the VAT percent in force from a date. */
export const vatRateInputSchema = z.object({
  effectiveDate: isoDate,
  percent: z.coerce
    .number({ invalid_type_error: 'Enter the VAT percent' })
    .min(0, 'The VAT percent cannot be below 0')
    .max(100, 'The VAT percent cannot be over 100')
    .multipleOf(0.01, 'Use at most 2 decimals'),
  note: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});
export type VatRateInput = z.input<typeof vatRateInputSchema>;

export interface SettingsBundle {
  company: CompanyInput;
  baseExchangeRate: number;
  exchangeRates: { id: string; effectiveDate: string; usdToKhr: string }[];
  exchangeRateSync: ExchangeRateSyncStatus | null;
  /** False when the server has automatic updates turned off (EXCHANGE_RATE_SYNC=false). */
  exchangeRateAutoSync: boolean;
  ports: {
    id: string;
    code: string;
    customsPortNo: string | null;
    name: string;
    shortName: string;
    kind: PortKind;
    isActive: boolean;
    shipments: number;
  }[];
  forwarders: {
    id: string;
    code: string;
    name: string;
    contactEmail: string | null;
    isActive: boolean;
    shipments: number;
  }[];
  consignees: {
    id: string;
    name: string;
    clientId: string | null;
    countryIso2: string | null;
    address: string | null;
    isActive: boolean;
    shipments: number;
  }[];
  lookupValues: {
    id: string;
    type: LookupType;
    value: string;
    label: string;
    sortOrder: number;
    isActive: boolean;
  }[];
}

/* ---------- My Work (operator follow-up, from the shipping plans) ---------- */

/** One live job: a shipping plan and the first milestone still open on it. */
export interface MyWorkJob {
  shipmentId: string;
  reference: string;
  direction: 'IMPORT' | 'EXPORT';
  clientId: string;
  clientCode: string;
  clientName: string;
  /** "412 ROLLS", from the plan's quantity; null when not entered. */
  quantity: string | null;
  /** "1×40HQ", or "LCL 6.2 CBM", or "AIR". */
  equipment: string | null;
  /** The current stage: the first open milestone (by sequence). */
  followUpId: string;
  stage: string;
  stageOwner: string | null;
  /** The stage's planned date (ISO); null while its anchor date is missing. */
  dueAt: string | null;
  overdue: boolean;
  dueToday: boolean;
  /** The plan's key date: ATA / ETA for imports, ATD / ETD for exports. */
  keyDateLabel: 'ETA' | 'ATA' | 'ETD' | 'ATD';
  keyDate: string | null;
  stepsDone: number;
  stepsTotal: number;
}

export interface MyWorkAlert {
  kind: 'ETA_PASSED' | 'ETD_PASSED' | 'NOT_INVOICED';
  severity: 'high' | 'medium';
  title: string;
  detail: string;
  /** A single shipment to open, or null when the alert groups several. */
  shipmentId: string | null;
}

export interface MyWorkClient {
  id: string;
  code: string;
  name: string;
  activeJobs: number;
  overdue: number;
}

export interface MyWork {
  jobs: MyWorkJob[];
  /** Imports with ETA in the next 3 days and no ATA yet. */
  arriving: { shipments: number; containers: number; lcl: number; air: number };
  /** Completed shipping plans with nothing billed to the client yet (every month). */
  notInvoiced: { import: number; export: number };
  alerts: MyWorkAlert[];
  clients: MyWorkClient[];
}
