import { Router, type Request } from 'express';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  decimal,
  estimateTotals,
  hasPermission,
  parseChargeLine,
  parseChargeLines,
  QUOTATION_STATUSES,
  quotationInputSchema,
  quotationListQuerySchema,
  toEnglish,
  type EstimateMeta,
  type QuoteShipment,
  type QuotationDetail,
  type QuotationRow,
  type QuotationStatus,
} from '@gs/shared';
import { db, type Tx } from '../../db/client';
import {
  clients,
  quotationCharges,
  quotationLines,
  quotations,
  quotationStatusHistory,
  quotationTemplates,
} from '../../db/schema';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { badRequest, businessRule, conflict, notFound } from '../../lib/errors';
import { excelUpload, requireFile } from '../../lib/http';
import { likePattern, paginate, queryRows, toPaginated, whereAll } from '../../lib/listing';
import { nextNumber } from '../../lib/numbering';
import { parseQuotationWorkbook } from './import';
import { quotationSetupRouter, toTemplate } from './setup';
import {
  allowedClients,
  assertClientAllowed,
  assertClientVisible,
  clientCondition,
  scopeClients,
} from '../../lib/clientScope';

type Input = z.output<typeof quotationInputSchema>;
const idParam = z.object({ id: z.string().uuid() });
export const quotationsRouter = Router();
quotationsRouter.use(requireAuth, requirePermission('quotations:read'));
const write = requirePermission('quotations:write');

// Every /:id route: a quotation of a client this user can't see looks like it doesn't exist.
quotationsRouter.param('id', async (req, _res, next, id: string) => {
  try {
    if (allowedClients(req) && z.string().uuid().safeParse(id).success) {
      const [q] = await db
        .select({ clientId: quotations.clientId })
        .from(quotations)
        .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)));
      if (q) assertClientVisible(req, q.clientId, 'Quotation');
    }
    next();
  } catch (err) {
    next(err);
  }
});

// Setup: services (ports), charges and rates; before the /:id routes.
quotationsRouter.use(quotationSetupRouter);

quotationsRouter.get('/', async (req, res) => {
  const q = parse(quotationListQuerySchema, req.query);
  const c = [sql`qt.deleted_at IS NULL`];
  if (q.status) c.push(sql`qt.status = ${q.status}`);
  if (q.clientId) c.push(sql`qt.client_id = ${q.clientId}`);
  const scoped = clientCondition(sql`qt.client_id`, scopeClients(req));
  if (scoped) c.push(scoped);
  // A quotation of several ports counts for each of them.
  if (q.templateKey)
    c.push(
      sql`(qt.template_key = ${q.templateKey} OR coalesce(qt.sections, '[]'::jsonb) ? ${q.templateKey})`,
    );
  if (q.latestOnly)
    c.push(
      sql`NOT EXISTS (SELECT 1 FROM quotations n WHERE n.quote_no = qt.quote_no AND n.version > qt.version AND n.deleted_at IS NULL)`,
    );
  if (q.q) {
    const like = likePattern(q.q);
    c.push(sql`(qt.quote_no ILIKE ${like} OR qt.to_name ILIKE ${like} OR c.name ILIKE ${like})`);
  }
  const rows = await queryRows<QuotationRow & { total_count: string }>(
    db,
    sql`
    SELECT qt.id, qt.quote_no AS "quoteNo", qt.version, qt.status, qt.template_key AS "templateKey", t.label AS "templateLabel",
           qt.client_id AS "clientId", c.name AS "clientName", qt.to_name AS "toName", to_char(qt.quote_date, 'YYYY-MM-DD') AS "quoteDate",
           (SELECT count(*) FROM quotation_lines l WHERE l.quotation_id = qt.id)::int AS "lineCount",
           (SELECT count(*) FROM quotation_charges x WHERE x.quotation_id = qt.id)::int AS "chargeCount",
           NOT EXISTS (SELECT 1 FROM quotations n WHERE n.quote_no = qt.quote_no AND n.version > qt.version AND n.deleted_at IS NULL) AS "isLatest",
           qt.kind, qt.subject, to_char(qt.valid_to, 'YYYY-MM-DD') AS "validTo", qt.until_further_notice AS "untilFurtherNotice",
           (qt.totals->>'total')::float8 AS total,
           coalesce(qt.sections, jsonb_build_array(qt.template_key)) AS "sectionKeys",
           (SELECT coalesce(jsonb_agg(coalesce(tt.code, upper(tt.key)) ORDER BY e.ord), '[]'::jsonb)
              FROM jsonb_array_elements_text(coalesce(qt.sections, jsonb_build_array(qt.template_key))) WITH ORDINALITY e(k, ord)
              JOIN quotation_templates tt ON tt.key = e.k) AS "laneCodes",
           count(*) OVER () AS total_count
    FROM quotations qt JOIN quotation_templates t ON t.key = qt.template_key LEFT JOIN clients c ON c.id = qt.client_id
    ${whereAll(c)} ORDER BY qt.quote_date DESC, qt.quote_no DESC, qt.version DESC ${paginate(q.page, q.pageSize)}`,
  );
  res.json(toPaginated(rows, q.page, q.pageSize));
});

quotationsRouter.post('/import', write, excelUpload, async (req, res) => {
  const { clientId, preview } = parse(
    z.object({
      clientId: z.string().uuid(),
      preview: z.preprocess(
        (value) =>
          value === true || value === 'true'
            ? true
            : value === false || value === 'false'
              ? false
              : value,
        z.boolean().default(false),
      ),
    }),
    req.body,
  );
  if (allowedClients(req)) assertClientAllowed(req, clientId);
  const file = requireFile(req.file);
  if (!/\.xlsx$/i.test(file.originalname)) throw badRequest('Upload an .xlsx workbook');

  const workbook = await parseQuotationWorkbook(file.buffer);
  const [client] = await db
    .select({ name: clients.name, legalName: clients.legalName })
    .from(clients)
    .where(eq(clients.id, clientId));
  if (!client) throw notFound('Client');

  if (preview) {
    const duplicates: string[] = [];
    for (const quote of workbook.quotations) {
      const [existing] = await db
        .select({ id: quotations.id })
        .from(quotations)
        .where(
          and(
            eq(quotations.clientId, clientId),
            eq(quotations.templateKey, quote.templateKey),
            eq(quotations.quoteDate, quote.quoteDate),
            isNull(quotations.deletedAt),
          ),
        )
        .limit(1);
      if (existing) duplicates.push(quote.sourceSheet);
    }
    return res.json({
      preview: true,
      quoteDate: workbook.metadata.quoteDate,
      toName: workbook.metadata.toName ?? client.legalName ?? client.name,
      duplicates,
      quotations: workbook.quotations.map((quote) => ({
        templateKey: quote.templateKey,
        sourceSheet: quote.sourceSheet,
        lineCount: quote.lines.length,
      })),
    });
  }

  const created = await db.transaction((tx) =>
    saveImportedQuotations(tx, workbook, clientId, client, file.originalname, req),
  );

  res.status(201).json({ created: created.length, quotations: created });
});

/**
 * Saves a parsed quotation workbook as the client's accepted quotations (one per sheet / port):
 * what Import Excel does, also used by the command-line import (db/importQuotationFile.ts).
 */
export async function saveImportedQuotations(
  tx: Tx,
  workbook: Awaited<ReturnType<typeof parseQuotationWorkbook>>,
  clientId: string,
  client: { name: string; legalName: string | null },
  fileName: string,
  req?: Request,
  opts: { toName?: string; attn?: string | null } = {},
) {
  const result: {
    id: string;
    quoteNo: string;
    templateKey: string;
    quoteDate: string;
    sourceSheet: string;
  }[] = [];
  for (const quote of workbook.quotations) {
    await assertTemplate(tx, quote.templateKey);
    const [existing] = await tx
      .select({ id: quotations.id })
      .from(quotations)
      .where(
        and(
          eq(quotations.clientId, clientId),
          eq(quotations.templateKey, quote.templateKey),
          eq(quotations.quoteDate, quote.quoteDate),
          isNull(quotations.deletedAt),
        ),
      )
      .limit(1);
    if (existing)
      throw conflict(
        `A ${quote.templateKey} quotation for this client and date already exists. Edit or revise the existing quote instead.`,
      );

    const input = parse(quotationInputSchema, {
      templateKey: quote.templateKey,
      clientId,
      toName: opts.toName ?? quote.toName ?? client.legalName ?? client.name,
      attn: opts.attn !== undefined ? opts.attn : quote.attn,
      quoteDate: quote.quoteDate,
      paymentTermDays: quote.paymentTermDays,
      latePenaltyPctPerDay: null,
      validFrom: null,
      // The notes become the extra-charges list (English only).
      notes: null,
      lines: quote.lines,
      charges: parseChargeLines(quote.notes),
    });
    const year = input.quoteDate.slice(0, 4);
    const quoteNo = `Q${year.slice(2)}-${String(await nextNumber(tx, `QUOTATION:${year}`)).padStart(3, '0')}`;
    const [row] = await tx
      .insert(quotations)
      .values({
        ...header(input),
        quoteNo,
        version: 1,
        status: 'ACCEPTED',
        createdById: req?.auth?.userId ?? null,
      })
      .returning();
    await writeLines(tx, row!.id, input);
    await tx.insert(quotationStatusHistory).values({
      quotationId: row!.id,
      status: 'ACCEPTED',
      byId: req?.auth?.userId ?? null,
      note: `Imported from ${fileName}`,
    });
    await audit(
      tx,
      {
        action: 'CREATE',
        entity: 'quotation',
        entityId: row!.id,
        after: {
          ...row,
          lines: input.lines,
          importedFrom: fileName,
          sourceSheet: quote.sourceSheet,
        },
      },
      req,
    );
    result.push({
      id: row!.id,
      quoteNo: row!.quoteNo,
      templateKey: quote.templateKey,
      quoteDate: quote.quoteDate,
      sourceSheet: quote.sourceSheet,
    });
  }
  return result;
}

/** Costs and margins: only with quotations:cost (Sales Manager); others see client prices. */
const canCost = (req: Request) => hasPermission(req.auth?.permissions ?? [], 'quotations:cost');

/** A rate row's Chinese name, kept beside the English text (everything else is English only). */
const ZH_KEY = 'descZh';
const english = (cells: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(cells).map(([k, v]) => [
      k,
      k === ZH_KEY ? String(v ?? '').trim() : toEnglish(v),
    ]),
  );

async function getDetail(id: string, withCost = false): Promise<QuotationDetail> {
  const [q] = await queryRows<
    Omit<
      QuotationDetail,
      | 'lines'
      | 'charges'
      | 'versions'
      | 'columns'
      | 'sections'
      | 'lineSections'
      | 'lineMeta'
      | 'history'
    > & {
      columns: QuotationDetail['columns'];
      sectionKeys: string[] | null;
      discountValue: string;
      vatRate: string;
    }
  >(
    db,
    sql`
    SELECT qt.id, qt.quote_no AS "quoteNo", qt.version, qt.status, qt.template_key AS "templateKey", t.label AS "templateLabel", t.doc_title AS "docTitle",
           t.columns, qt.client_id AS "clientId", c.name AS "clientName", qt.to_name AS "toName", qt.attn, to_char(qt.quote_date, 'YYYY-MM-DD') AS "quoteDate",
           qt.payment_term_days AS "paymentTermDays", qt.late_penalty_pct_per_day::text AS "latePenaltyPctPerDay",
           to_char(qt.valid_from, 'YYYY-MM-DD') AS "validFrom", to_char(qt.valid_to, 'YYYY-MM-DD') AS "validTo",
           qt.until_further_notice AS "untilFurtherNotice", qt.subject, qt.kind, qt.sections AS "sectionKeys", qt.terms,
           qt.shipment, qt.discount_type AS "discountType", qt.discount_value::text AS "discountValue",
           qt.vat_rate::text AS "vatRate", qt.totals, qt.notes, u.full_name AS "createdByName"
    FROM quotations qt JOIN quotation_templates t ON t.key = qt.template_key LEFT JOIN clients c ON c.id = qt.client_id
    LEFT JOIN users u ON u.id = qt.created_by_id
    WHERE qt.id = ${id} AND qt.deleted_at IS NULL`,
  );
  if (!q) throw notFound('Quotation');
  const lines = await db
    .select()
    .from(quotationLines)
    .where(eq(quotationLines.quotationId, id))
    .orderBy(asc(quotationLines.lineNo));
  const charges = await queryRows<QuotationDetail['charges'][number]>(
    db,
    sql`SELECT description, amount::text AS amount, unit, remark, cost::text AS cost FROM quotation_charges
        WHERE quotation_id = ${id} ORDER BY line_no`,
  );
  if (!withCost) for (const c of charges) delete c.cost;
  const versions = await queryRows<QuotationDetail['versions'][number]>(
    db,
    sql`
    SELECT id, version, status, to_char(quote_date, 'YYYY-MM-DD') AS "quoteDate" FROM quotations
    WHERE quote_no = ${q.quoteNo} AND deleted_at IS NULL ORDER BY version DESC`,
  );
  const keys = q.sectionKeys?.length ? q.sectionKeys : [q.templateKey];
  const templates = await db
    .select()
    .from(quotationTemplates)
    .where(inArray(quotationTemplates.key, keys));
  const sections = keys
    .map((k) => templates.find((t) => t.key === k))
    .filter((t): t is NonNullable<typeof t> => !!t)
    .map((row) => {
      const t = toTemplate(row);
      return {
        templateKey: t.key,
        label: t.label,
        title: t.title,
        titleZh: t.titleZh,
        code: t.code,
        mode: t.mode,
        direction: t.direction,
        columns: t.columns,
      };
    });
  const history = await queryRows<QuotationDetail['history'][number]>(
    db,
    sql`SELECT h.status, u.full_name AS by, h.created_at AS at, h.note FROM quotation_status_history h
        LEFT JOIN users u ON u.id = h.by_id WHERE h.quotation_id = ${id} ORDER BY h.created_at, h.id`,
  );
  const { sectionKeys: _k, ...head } = q;
  return {
    ...head,
    discountValue: Number(q.discountValue),
    vatRate: Number(q.vatRate),
    lines: lines.map((l) => l.cells),
    ...(withCost ? { costs: lines.map((l) => l.costs ?? {}) } : {}),
    lineSections: lines.map((l) => l.templateKey ?? q.templateKey),
    lineMeta: lines.map((l) => l.meta ?? null),
    sections,
    charges,
    versions,
    history,
  };
}

/** Numeric value of a price cell when it is a plain number ("60" → 60, "As per receipt" → none). */
function amounts(cells: Record<string, string>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(cells)
      .filter(([, v]) => /^\d+(\.\d+)?$/.test(v.trim().replace(/,/g, '')))
      .map(([k, v]) => [k, Number(v.replace(/,/g, ''))]),
  );
}

/** The quotation's ports, in order: `sections`, or just its template. */
const sectionKeysOf = (v: Input) => (v.sections?.length ? v.sections : [v.templateKey]);

/** The rates and the extra charges, in English only (any Chinese is dropped, but descZh). */
async function writeLines(tx: Tx, quotationId: string, input: Input, withCost = false) {
  // Without quotations:cost the costs already set stay as they were (by row, by charge name).
  const oldLines = withCost
    ? []
    : await tx
        .select({ costs: quotationLines.costs })
        .from(quotationLines)
        .where(eq(quotationLines.quotationId, quotationId))
        .orderBy(asc(quotationLines.lineNo));
  const oldCharges = withCost
    ? []
    : await tx
        .select({ description: quotationCharges.description, cost: quotationCharges.cost })
        .from(quotationCharges)
        .where(eq(quotationCharges.quotationId, quotationId));
  await tx.delete(quotationLines).where(eq(quotationLines.quotationId, quotationId));
  const keys = sectionKeysOf(input);
  const rows = input.lines
    .map((l, i) => ({
      cells: english(l),
      costs: withCost
        ? Object.fromEntries(Object.entries(input.costs?.[i] ?? {}).filter(([, v]) => v.trim()))
        : (oldLines[i]?.costs ?? {}),
      templateKey: keys.includes(input.lineSections?.[i] ?? '')
        ? input.lineSections![i]!
        : keys[0]!,
      meta: (input.lineMeta?.[i] ?? null) as EstimateMeta | null,
    }))
    .filter((l) => Object.entries(l.cells).some(([k, v]) => k !== ZH_KEY && v.trim()));
  await tx.delete(quotationCharges).where(eq(quotationCharges.quotationId, quotationId));
  // The conditions printed under the rates are also the extra charges bills pick by name.
  const fromTerms =
    !input.charges.length && input.terms?.length
      ? input.terms.map((t) => parseChargeLine(t.en)).filter((c): c is NonNullable<typeof c> => !!c)
      : [];
  const charges = [...input.charges, ...fromTerms]
    .map((c) => ({
      description: toEnglish(c.description),
      amount: c.amount,
      unit: c.unit ? toEnglish(c.unit) || null : null,
      remark: c.remark ? toEnglish(c.remark) || null : null,
      cost: withCost
        ? 'cost' in c
          ? ((c as { cost?: string | null }).cost ?? null)
          : null
        : (oldCharges.find((o) => o.description === toEnglish(c.description))?.cost ?? null),
    }))
    .filter((c) => c.description);
  if (charges.length)
    await tx
      .insert(quotationCharges)
      .values(charges.map((c, i) => ({ ...c, quotationId, lineNo: i + 1 })));
  if (rows.length)
    await tx.insert(quotationLines).values(
      rows.map(({ cells, costs, templateKey, meta }, i) => ({
        quotationId,
        lineNo: i + 1,
        cells,
        costs,
        amounts: amounts(cells),
        // The first port's lines keep null, as single-port quotations always had.
        templateKey: templateKey === input.templateKey ? null : templateKey,
        meta,
      })),
    );
}

async function assertTemplate(tx: Tx, key: string) {
  const [t] = await tx
    .select({ key: quotationTemplates.key })
    .from(quotationTemplates)
    .where(eq(quotationTemplates.key, key));
  if (!t) throw businessRule('Unknown service category');
}

const header = (v: Input) => {
  const keys = sectionKeysOf(v);
  const estimate = v.kind === 'ESTIMATE';
  return {
    templateKey: keys[0]!,
    clientId: v.clientId,
    toName: v.toName,
    attn: v.attn,
    quoteDate: v.quoteDate,
    paymentTermDays: v.paymentTermDays,
    latePenaltyPctPerDay: v.latePenaltyPctPerDay,
    validFrom: v.validFrom,
    untilFurtherNotice: v.untilFurtherNotice,
    validTo: v.untilFurtherNotice ? null : v.validTo,
    subject: v.subject ? toEnglish(v.subject) || null : null,
    kind: v.kind,
    sections: keys.length > 1 ? keys : null,
    terms: v.terms ? v.terms.map((t) => ({ en: toEnglish(t.en) || t.en, zh: t.zh.trim() })) : null,
    shipment: estimate ? ((v.shipment ?? null) as QuoteShipment | null) : null,
    discountType: estimate ? v.discountType : 'NONE',
    discountValue: String(estimate ? v.discountValue : 0),
    vatRate: String(estimate ? v.vatRate : 0),
    // Worked out here from the lines, so the total always matches them.
    totals: estimate
      ? estimateTotals(
          (v.lineMeta ?? []).filter((m): m is NonNullable<typeof m> => !!m),
          v.discountType,
          v.discountValue,
          v.vatRate,
        )
      : null,
    notes: v.notes ? toEnglish(v.notes) || null : null,
  };
};

/** One row of the quotation's History. */
const logStatus = (
  tx: Tx,
  quotationId: string,
  status: QuotationStatus,
  req: Request,
  note?: string,
) =>
  tx.insert(quotationStatusHistory).values({
    quotationId,
    status,
    byId: req.auth?.userId ?? null,
    note: note ?? null,
  });

quotationsRouter.get('/:id', async (req, res) =>
  res.json(await getDetail(parse(idParam, req.params).id, canCost(req))),
);

quotationsRouter.post('/', write, async (req, res) => {
  const v = parse(quotationInputSchema, req.body);
  if (allowedClients(req)) assertClientAllowed(req, v.clientId);
  const id = await db.transaction(async (tx) => {
    for (const k of sectionKeysOf(v)) await assertTemplate(tx, k);
    const year = v.quoteDate.slice(0, 4);
    const quoteNo = `Q${year.slice(2)}-${String(await nextNumber(tx, `QUOTATION:${year}`)).padStart(3, '0')}`;
    const [row] = await tx
      .insert(quotations)
      .values({ ...header(v), quoteNo, version: 1, createdById: req.auth!.userId })
      .returning();
    await writeLines(tx, row!.id, v, canCost(req));
    await logStatus(tx, row!.id, 'DRAFT', req, 'Created');
    await audit(
      tx,
      {
        action: 'CREATE',
        entity: 'quotation',
        entityId: row!.id,
        after: { ...row, lines: v.lines },
      },
      req,
    );
    return row!.id;
  });
  res.status(201).json(await getDetail(id, canCost(req)));
});

quotationsRouter.put('/:id', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const v = parse(quotationInputSchema, req.body);
  if (allowedClients(req)) assertClientAllowed(req, v.clientId);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)))
      .for('update');
    if (!before) throw notFound('Quotation');
    if (before.status !== 'DRAFT')
      throw conflict('Only drafts can be edited. Use "Revise" to make a new version.');
    for (const k of sectionKeysOf(v)) await assertTemplate(tx, k);
    await tx.update(quotations).set(header(v)).where(eq(quotations.id, id));
    await writeLines(tx, id, v, canCost(req));
    await audit(tx, { action: 'UPDATE', entity: 'quotation', entityId: id, before, after: v }, req);
  });
  res.json(await getDetail(id, canCost(req)));
});

/**
 * Costs only (Sales Manager): what we pay per rate cell and per extra charge. Internal, so they
 * can be set on any version, sent or accepted too, without a new version for the client.
 */
quotationsRouter.put('/:id/costs', requirePermission('quotations:cost'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const v = parse(
    z.object({
      costs: z.array(z.record(z.string().max(300))),
      chargeCosts: z.array(decimal(2, { min: 0 })),
    }),
    req.body,
  );
  await db.transaction(async (tx) => {
    const [q] = await tx
      .select({ id: quotations.id, clientId: quotations.clientId })
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)));
    if (!q) throw notFound('Quotation');
    if (allowedClients(req)) assertClientAllowed(req, q.clientId);
    const lines = await tx
      .select({ id: quotationLines.id })
      .from(quotationLines)
      .where(eq(quotationLines.quotationId, id))
      .orderBy(asc(quotationLines.lineNo));
    for (const [i, l] of lines.entries())
      await tx
        .update(quotationLines)
        .set({
          costs: Object.fromEntries(Object.entries(v.costs[i] ?? {}).filter(([, x]) => x.trim())),
        })
        .where(eq(quotationLines.id, l.id));
    const charges = await tx
      .select({ id: quotationCharges.id })
      .from(quotationCharges)
      .where(eq(quotationCharges.quotationId, id))
      .orderBy(asc(quotationCharges.lineNo));
    for (const [i, c] of charges.entries())
      await tx
        .update(quotationCharges)
        .set({ cost: v.chargeCosts[i] ?? null })
        .where(eq(quotationCharges.id, c.id));
    await audit(tx, { action: 'UPDATE', entity: 'quotation_costs', entityId: id }, req);
  });
  res.json(await getDetail(id, true));
});

/** Draft → (approval →) sent → client approved / rejected / expired / superseded. */
const NEXT: Record<QuotationStatus, QuotationStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'SENT'],
  PENDING_APPROVAL: ['DRAFT', 'SENT'],
  SENT: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED', 'DRAFT'],
  ACCEPTED: [],
  REJECTED: [],
  EXPIRED: [],
  SUPERSEDED: [],
};
const STATUS_WORD: Record<QuotationStatus, string> = {
  DRAFT: 'draft',
  PENDING_APPROVAL: 'pending approval',
  SENT: 'sent',
  ACCEPTED: 'client approved',
  REJECTED: 'client rejected',
  EXPIRED: 'expired',
  SUPERSEDED: 'superseded',
};
quotationsRouter.post('/:id/status', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { status, note } = parse(
    z.object({ status: z.enum(QUOTATION_STATUSES), note: z.string().trim().max(300).optional() }),
    req.body,
  );
  await db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)))
      .for('update');
    if (!q) throw notFound('Quotation');
    if (!NEXT[q.status].includes(status))
      throw conflict(`A ${STATUS_WORD[q.status]} quotation can't be marked ${STATUS_WORD[status]}`);
    await tx.update(quotations).set({ status }).where(eq(quotations.id, id));
    await logStatus(tx, id, status, req, note);
    await audit(
      tx,
      {
        action: 'UPDATE',
        entity: 'quotation',
        entityId: id,
        before: { status: q.status },
        after: { status },
      },
      req,
    );
  });
  res.json(await getDetail(id, canCost(req)));
});

/** A copy of a quotation's lines and extra charges onto another. */
async function copyContent(tx: Tx, fromId: string, toId: string) {
  const lines = await tx
    .select()
    .from(quotationLines)
    .where(eq(quotationLines.quotationId, fromId));
  if (lines.length)
    await tx.insert(quotationLines).values(
      lines.map((l) => ({
        quotationId: toId,
        lineNo: l.lineNo,
        cells: l.cells,
        amounts: l.amounts,
        costs: l.costs,
        templateKey: l.templateKey,
        meta: l.meta,
      })),
    );
  const extras = await tx
    .select()
    .from(quotationCharges)
    .where(eq(quotationCharges.quotationId, fromId));
  if (extras.length)
    await tx.insert(quotationCharges).values(
      extras.map(({ id: _x, createdAt: _c2, updatedAt: _u2, ...c }) => ({
        ...c,
        quotationId: toId,
      })),
    );
}

/** New version as a draft copy; the previous version becomes Superseded. */
quotationsRouter.post('/:id/revise', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const newId = await db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)))
      .for('update');
    if (!q) throw notFound('Quotation');
    const [latest] = await queryRows<{ v: number }>(
      tx,
      sql`SELECT max(version)::int AS v FROM quotations WHERE quote_no = ${q.quoteNo} AND deleted_at IS NULL`,
    );
    if (latest!.v !== q.version) throw conflict('Revise the latest version');
    if (q.status === 'DRAFT') throw conflict('This version is still a draft; edit it directly');
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = q;
    const [copy] = await tx
      .insert(quotations)
      .values({
        ...rest,
        version: q.version + 1,
        previousVersionId: q.id,
        status: 'DRAFT',
        createdById: req.auth!.userId,
      })
      .returning();
    await copyContent(tx, id, copy!.id);
    await logStatus(tx, copy!.id, 'DRAFT', req, `Revised from v${q.version}`);
    if (q.status !== 'ACCEPTED') {
      await tx.update(quotations).set({ status: 'SUPERSEDED' }).where(eq(quotations.id, id));
      await logStatus(tx, id, 'SUPERSEDED', req, `By v${copy!.version}`);
    }
    await audit(
      tx,
      {
        action: 'CREATE',
        entity: 'quotation',
        entityId: copy!.id,
        after: { revisedFrom: id, version: copy!.version },
      },
      req,
    );
    return copy!.id;
  });
  res.status(201).json(await getDetail(newId, canCost(req)));
});

/** A new draft quotation (its own number) with the same ports, prices, conditions and terms. */
quotationsRouter.post('/:id/duplicate', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const newId = await db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)));
    if (!q) throw notFound('Quotation');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(
      new Date(),
    );
    const year = today.slice(0, 4);
    const quoteNo = `Q${year.slice(2)}-${String(await nextNumber(tx, `QUOTATION:${year}`)).padStart(3, '0')}`;
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = q;
    const [copy] = await tx
      .insert(quotations)
      .values({
        ...rest,
        quoteNo,
        version: 1,
        previousVersionId: null,
        quoteDate: today,
        status: 'DRAFT',
        createdById: req.auth!.userId,
      })
      .returning();
    await copyContent(tx, id, copy!.id);
    await logStatus(
      tx,
      copy!.id,
      'DRAFT',
      req,
      `Duplicated from ${q.quoteNo}${q.version > 1 ? ` v${q.version}` : ''}`,
    );
    await audit(
      tx,
      { action: 'CREATE', entity: 'quotation', entityId: copy!.id, after: { duplicatedFrom: id } },
      req,
    );
    return copy!.id;
  });
  res.status(201).json(await getDetail(newId, canCost(req)));
});

quotationsRouter.delete('/:id', write, async (req, res) => {
  const { id } = parse(idParam, req.params);
  await db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), isNull(quotations.deletedAt)))
      .for('update');
    if (!q) throw notFound('Quotation');
    // Any version can be deleted (client management); bills already made keep their prices.
    await tx.update(quotations).set({ deletedAt: new Date() }).where(eq(quotations.id, id));
    if (q.previousVersionId)
      await tx
        .update(quotations)
        .set({ status: 'SENT' })
        .where(and(eq(quotations.id, q.previousVersionId), eq(quotations.status, 'SUPERSEDED')));
    await audit(tx, { action: 'DELETE', entity: 'quotation', entityId: id, before: q }, req);
  });
  res.status(204).end();
});
