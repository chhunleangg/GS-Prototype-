import { Router } from 'express';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  factoryInputSchema,
  laneColumns,
  quotationLaneInputSchema,
  quotationRateInputSchema,
  quotationServiceInputSchema,
  templateDirection,
  templateMode,
  toEnglish,
  type Factory,
  type QuotationRate,
  type QuotationService,
  type QuotationTemplate,
  type RateValue,
} from '@gs/shared';
import { db, type Tx } from '../../db/client';
import {
  factories,
  quotationRates,
  quotationServices,
  quotationTemplates,
} from '../../db/schema';
import { syncTemplateRows } from '../../db/quotationServices';
import { requirePermission } from '../../middleware/auth';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { conflict, notFound } from '../../lib/errors';
import { queryRows } from '../../lib/listing';

/**
 * Quotation setup ("GS Quotation – Create Quotation preview" › Setup): Services (the ports, one
 * section of a quotation each), Charges (the catalog, English + Chinese names) and Rates (each
 * port's prices per charge). Reading needs quotations:read; changing needs quotations:write.
 */
export const quotationSetupRouter = Router();
const write = requirePermission('quotations:write');

/* ------------------------------ Services (ports) ------------------------------ */

type TemplateRow = typeof quotationTemplates.$inferSelect;
export const toTemplate = (t: TemplateRow): QuotationTemplate => {
  const mode = t.mode === 'AIR' || t.mode === 'SEA' ? t.mode : templateMode(t);
  const direction =
    t.direction === 'IMPORT' || t.direction === 'EXPORT' ? t.direction : templateDirection(t);
  return {
    key: t.key,
    label: t.label,
    docTitle: t.docTitle,
    columns: t.columns,
    defaultRows: t.defaultRows,
    notes: t.notes,
    mode,
    direction,
    code: t.code ?? t.key.toUpperCase(),
    port: t.port ?? '',
    title: t.title ?? t.label.replace(/^[IVX]+\.\s*/, ''),
    titleZh: t.titleZh,
    active: t.active,
    terms: t.terms ?? [],
  };
};

quotationSetupRouter.get('/templates', async (_req, res) => {
  const rows = await db
    .select()
    .from(quotationTemplates)
    .orderBy(asc(quotationTemplates.sortOrder), asc(quotationTemplates.key));
  res.json(rows.map(toTemplate));
});

async function assertLaneCodeFree(tx: Tx, code: string, exceptKey?: string) {
  const [dup] = await tx
    .select({ key: quotationTemplates.key })
    .from(quotationTemplates)
    .where(
      and(
        eq(quotationTemplates.code, code),
        exceptKey ? sql`${quotationTemplates.key} <> ${exceptKey}` : undefined,
      ),
    );
  if (dup) throw conflict(`The code ${code} is already used by another service`);
}

const docTitleFor = (direction: string, mode: string) =>
  `${direction === 'EXPORT' ? 'Export' : 'Import'} Clearance Quotation (By ${mode === 'AIR' ? 'Air' : 'Sea'})`;

/** A new port: its rates table gets the columns of its mode (20'/40'/LCL or weight breaks). */
quotationSetupRouter.post('/setup/lanes', write, async (req, res) => {
  const v = parse(quotationLaneInputSchema, req.body);
  const row = await db.transaction(async (tx) => {
    await assertLaneCodeFree(tx, v.code);
    const key = v.code.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const [{ next } = { next: 100 }] = await queryRows<{ next: number }>(
      tx,
      sql`SELECT coalesce(max(sort_order), 0)::int + 1 AS next FROM quotation_templates`,
    );
    const [created] = await tx
      .insert(quotationTemplates)
      .values({
        key,
        label: `I. ${v.title}`,
        docTitle: docTitleFor(v.direction, v.mode),
        columns: laneColumns(v.mode),
        defaultRows: [],
        notes: null,
        sortOrder: next,
        code: v.code,
        direction: v.direction,
        mode: v.mode,
        port: v.port,
        title: toEnglish(v.title) || v.title,
        titleZh: v.titleZh,
        active: v.active,
        terms: v.terms,
      })
      .onConflictDoNothing()
      .returning();
    if (!created) throw conflict(`A service with the key ${key} already exists`);
    await audit(
      tx,
      { action: 'CREATE', entity: 'quotation_lane', entityId: key, after: created },
      req,
    );
    return created;
  });
  res.status(201).json(toTemplate(row));
});

/** Mode can't change once set: the port's rates and quotations are in its columns. */
quotationSetupRouter.put('/setup/lanes/:key', write, async (req, res) => {
  const { key } = parse(z.object({ key: z.string().min(1) }), req.params);
  const v = parse(quotationLaneInputSchema, req.body);
  const row = await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(quotationTemplates)
      .where(eq(quotationTemplates.key, key))
      .for('update');
    if (!before) throw notFound('Service');
    await assertLaneCodeFree(tx, v.code, key);
    if (toTemplate(before).mode !== v.mode)
      throw conflict("A service's mode can't change: make a new service for the other mode");
    const [updated] = await tx
      .update(quotationTemplates)
      .set({
        code: v.code,
        direction: v.direction,
        port: v.port,
        title: toEnglish(v.title) || v.title,
        titleZh: v.titleZh,
        label: `I. ${toEnglish(v.title) || v.title}`,
        active: v.active,
        terms: v.terms,
        updatedAt: new Date(),
      })
      .where(eq(quotationTemplates.key, key))
      .returning();
    await audit(
      tx,
      { action: 'UPDATE', entity: 'quotation_lane', entityId: key, before, after: updated },
      req,
    );
    return updated!;
  });
  res.json(toTemplate(row));
});

/* ------------------------------ Charges ------------------------------ */

const serviceParam = z.object({ serviceId: z.string().uuid() });
const serviceColumns = {
  id: quotationServices.id,
  code: quotationServices.code,
  name: quotationServices.name,
  nameZh: quotationServices.nameZh,
  category: quotationServices.category,
  passThrough: quotationServices.passThrough,
  taxable: quotationServices.taxable,
  active: quotationServices.active,
  mode: quotationServices.mode,
  direction: quotationServices.direction,
  remark: quotationServices.remark,
  sortOrder: quotationServices.sortOrder,
};

quotationSetupRouter.get('/services', async (_req, res) => {
  res.json(
    (await db
      .select(serviceColumns)
      .from(quotationServices)
      .where(isNull(quotationServices.deletedAt))
      .orderBy(
        asc(quotationServices.sortOrder),
        asc(quotationServices.name),
      )) as QuotationService[],
  );
});

async function assertChargeFree(tx: Tx, name: string, code: string | null, exceptId?: string) {
  const [dup] = await tx
    .select({ name: quotationServices.name, code: quotationServices.code })
    .from(quotationServices)
    .where(
      and(
        code
          ? sql`(lower(${quotationServices.name}) = lower(${name}) OR ${quotationServices.code} = ${code})`
          : sql`lower(${quotationServices.name}) = lower(${name})`,
        isNull(quotationServices.deletedAt),
        exceptId ? sql`${quotationServices.id} <> ${exceptId}` : undefined,
      ),
    );
  if (dup)
    throw conflict(
      code && dup.code === code
        ? `The code ${code} is already used by another charge`
        : `A charge named "${name}" already exists`,
    );
}

const chargeValues = (v: z.output<typeof quotationServiceInputSchema>) => ({
  code: v.code,
  name: toEnglish(v.name) || v.name,
  nameZh: v.nameZh,
  category: v.category,
  passThrough: v.passThrough,
  // As per receipt is never taxed.
  taxable: v.taxable && !v.passThrough,
  active: v.active,
  mode: v.mode,
  direction: v.direction,
  remark: v.remark ? toEnglish(v.remark) || null : null,
});

quotationSetupRouter.post('/services', write, async (req, res) => {
  const v = parse(quotationServiceInputSchema, req.body);
  const values = chargeValues(v);
  const row = await db.transaction(async (tx) => {
    await assertChargeFree(tx, values.name, values.code);
    const [{ next } = { next: 10 }] = await queryRows<{ next: number }>(
      tx,
      sql`SELECT coalesce(max(sort_order), 0)::int + 10 AS next FROM quotation_services WHERE deleted_at IS NULL`,
    );
    const [created] = await tx
      .insert(quotationServices)
      .values({ ...values, sortOrder: v.sortOrder ?? next })
      .returning(serviceColumns);
    await audit(
      tx,
      { action: 'CREATE', entity: 'quotation_service', entityId: created!.id, after: created },
      req,
    );
    return created!;
  });
  res.status(201).json(row);
});

quotationSetupRouter.put('/services/:serviceId', write, async (req, res) => {
  const { serviceId } = parse(serviceParam, req.params);
  const v = parse(quotationServiceInputSchema, req.body);
  const values = chargeValues(v);
  const row = await db.transaction(async (tx) => {
    const [before] = await tx
      .select(serviceColumns)
      .from(quotationServices)
      .where(and(eq(quotationServices.id, serviceId), isNull(quotationServices.deletedAt)));
    if (!before) throw notFound('Charge');
    await assertChargeFree(tx, values.name, values.code, serviceId);
    const [updated] = await tx
      .update(quotationServices)
      .set({
        ...values,
        ...(v.sortOrder !== undefined ? { sortOrder: v.sortOrder } : {}),
        updatedAt: new Date(),
      })
      .where(eq(quotationServices.id, serviceId))
      .returning(serviceColumns);
    // The ports' standard rows print the charge's name: keep them in step.
    for (const r of await tx
      .selectDistinct({ key: quotationRates.templateKey })
      .from(quotationRates)
      .where(and(eq(quotationRates.chargeId, serviceId), isNull(quotationRates.deletedAt))))
      await syncTemplateRows(tx, r.key);
    await audit(
      tx,
      {
        action: 'UPDATE',
        entity: 'quotation_service',
        entityId: serviceId,
        before,
        after: updated,
      },
      req,
    );
    return updated!;
  });
  res.json(row);
});

/** Hidden from Setup and the pickers; quotations already made keep their rows. */
quotationSetupRouter.delete('/services/:serviceId', write, async (req, res) => {
  const { serviceId } = parse(serviceParam, req.params);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select(serviceColumns)
      .from(quotationServices)
      .where(and(eq(quotationServices.id, serviceId), isNull(quotationServices.deletedAt)));
    if (!before) throw notFound('Charge');
    const [used] = await tx
      .select({ key: quotationRates.templateKey })
      .from(quotationRates)
      .where(and(eq(quotationRates.chargeId, serviceId), isNull(quotationRates.deletedAt)))
      .limit(1);
    if (used)
      throw conflict(
        `${before.name} is priced in Rates (${used.key}). Delete those rates first, or hide the charge instead.`,
      );
    await tx
      .update(quotationServices)
      .set({ deletedAt: new Date() })
      .where(eq(quotationServices.id, serviceId));
    await audit(
      tx,
      { action: 'DELETE', entity: 'quotation_service', entityId: serviceId, before },
      req,
    );
  });
  res.status(204).end();
});

/* ---------------------------- Factories ---------------------------- */

const factoryColumns = {
  id: factories.id,
  clientId: factories.clientId,
  name: factories.name,
  address: factories.address,
  isActive: factories.isActive,
  sortOrder: factories.sortOrder,
};
const factoryParam = z.object({ factoryId: z.string().uuid() });

/** Every factory, active first, by name. */
quotationSetupRouter.get('/factories', async (_req, res) => {
  res.json(
    (await db
      .select(factoryColumns)
      .from(factories)
      .orderBy(sql`${factories.isActive} desc`, asc(factories.name))) as Factory[],
  );
});

const nameTaken = (e: unknown) =>
  (e as { code?: string; cause?: { code?: string } })?.code === '23505' ||
  (e as { cause?: { code?: string } })?.cause?.code === '23505';

quotationSetupRouter.post('/factories', write, async (req, res) => {
  const v = parse(factoryInputSchema, req.body);
  try {
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(factories).values(v).returning(factoryColumns);
      await audit(
        tx,
        { action: 'CREATE', entity: 'factory', entityId: created!.id, after: created },
        req,
      );
      return created!;
    });
    res.status(201).json(row);
  } catch (e) {
    if (nameTaken(e)) throw conflict(`A factory named “${v.name}” already exists`);
    throw e;
  }
});

quotationSetupRouter.put('/factories/:factoryId', write, async (req, res) => {
  const { factoryId } = parse(factoryParam, req.params);
  const v = parse(factoryInputSchema, req.body);
  try {
    const row = await db.transaction(async (tx) => {
      const [before] = await tx
        .select(factoryColumns)
        .from(factories)
        .where(eq(factories.id, factoryId));
      if (!before) throw notFound('Factory');
      const [updated] = await tx
        .update(factories)
        .set({ ...v, updatedAt: new Date() })
        .where(eq(factories.id, factoryId))
        .returning(factoryColumns);
      await audit(
        tx,
        { action: 'UPDATE', entity: 'factory', entityId: factoryId, before, after: updated },
        req,
      );
      return updated!;
    });
    res.json(row);
  } catch (e) {
    if (nameTaken(e)) throw conflict(`A factory named “${v.name}” already exists`);
    throw e;
  }
});

/* ------------------------------ Rates ------------------------------ */

const rateColumns = {
  id: quotationRates.id,
  templateKey: quotationRates.templateKey,
  chargeId: quotationRates.chargeId,
  clientId: quotationRates.clientId,
  factoryId: quotationRates.factoryId,
  label: quotationRates.label,
  unit: quotationRates.unit,
  remark: quotationRates.remark,
  optional: quotationRates.optional,
  values: quotationRates.values,
  sortOrder: quotationRates.sortOrder,
};
const rateParam = z.object({ rateId: z.string().uuid() });

/** A port's rates (all ports without ?templateKey), in line order. */
quotationSetupRouter.get('/rates', async (req, res) => {
  const { templateKey } = parse(z.object({ templateKey: z.string().optional() }), req.query);
  res.json(
    (await db
      .select(rateColumns)
      .from(quotationRates)
      .where(
        and(
          isNull(quotationRates.deletedAt),
          templateKey ? eq(quotationRates.templateKey, templateKey) : undefined,
        ),
      )
      .orderBy(
        asc(quotationRates.templateKey),
        asc(quotationRates.sortOrder),
        asc(quotationRates.label),
      )) as QuotationRate[],
  );
});

/** Only the prices of the columns used, without empty fields. */
const cleanValues = (values: z.output<typeof quotationRateInputSchema>['values']): RateValue[] =>
  values.map(
    (v) =>
      Object.fromEntries(
        Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== ''),
      ) as unknown as RateValue,
  );

async function assertRateRefs(tx: Tx, templateKey: string, chargeId: string) {
  const [t] = await tx
    .select({ key: quotationTemplates.key })
    .from(quotationTemplates)
    .where(eq(quotationTemplates.key, templateKey));
  if (!t) throw notFound('Service');
  const [c] = await tx
    .select({ id: quotationServices.id })
    .from(quotationServices)
    .where(and(eq(quotationServices.id, chargeId), isNull(quotationServices.deletedAt)));
  if (!c) throw notFound('Charge');
}

quotationSetupRouter.post('/rates', write, async (req, res) => {
  const v = parse(quotationRateInputSchema, req.body);
  const row = await db.transaction(async (tx) => {
    await assertRateRefs(tx, v.templateKey, v.chargeId);
    const [{ next } = { next: 10 }] = await queryRows<{ next: number }>(
      tx,
      sql`SELECT coalesce(max(sort_order), 0)::int + 10 AS next FROM quotation_rates
          WHERE template_key = ${v.templateKey} AND deleted_at IS NULL`,
    );
    const [created] = await tx
      .insert(quotationRates)
      .values({
        templateKey: v.templateKey,
        chargeId: v.chargeId,
        clientId: v.clientId,
        factoryId: v.factoryId,
        label: v.label,
        unit: v.unit,
        remark: v.remark ? toEnglish(v.remark) || null : null,
        optional: v.optional,
        values: cleanValues(v.values),
        sortOrder: v.sortOrder ?? next,
      })
      .returning(rateColumns);
    await syncTemplateRows(tx, v.templateKey);
    await audit(
      tx,
      { action: 'CREATE', entity: 'quotation_rate', entityId: created!.id, after: created },
      req,
    );
    return created!;
  });
  res.status(201).json(row);
});

quotationSetupRouter.put('/rates/:rateId', write, async (req, res) => {
  const { rateId } = parse(rateParam, req.params);
  const v = parse(quotationRateInputSchema, req.body);
  const row = await db.transaction(async (tx) => {
    const [before] = await tx
      .select(rateColumns)
      .from(quotationRates)
      .where(and(eq(quotationRates.id, rateId), isNull(quotationRates.deletedAt)));
    if (!before) throw notFound('Rate');
    await assertRateRefs(tx, v.templateKey, v.chargeId);
    const [updated] = await tx
      .update(quotationRates)
      .set({
        templateKey: v.templateKey,
        chargeId: v.chargeId,
        clientId: v.clientId,
        factoryId: v.factoryId,
        label: v.label,
        unit: v.unit,
        remark: v.remark ? toEnglish(v.remark) || null : null,
        optional: v.optional,
        values: cleanValues(v.values),
        ...(v.sortOrder !== undefined ? { sortOrder: v.sortOrder } : {}),
        updatedAt: new Date(),
      })
      .where(eq(quotationRates.id, rateId))
      .returning(rateColumns);
    await syncTemplateRows(tx, v.templateKey);
    if (before.templateKey !== v.templateKey) await syncTemplateRows(tx, before.templateKey);
    await audit(
      tx,
      { action: 'UPDATE', entity: 'quotation_rate', entityId: rateId, before, after: updated },
      req,
    );
    return updated!;
  });
  res.json(row);
});

quotationSetupRouter.delete('/rates/:rateId', write, async (req, res) => {
  const { rateId } = parse(rateParam, req.params);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select(rateColumns)
      .from(quotationRates)
      .where(and(eq(quotationRates.id, rateId), isNull(quotationRates.deletedAt)));
    if (!before) throw notFound('Rate');
    await tx
      .update(quotationRates)
      .set({ deletedAt: new Date() })
      .where(eq(quotationRates.id, rateId));
    await syncTemplateRows(tx, before.templateKey);
    await audit(tx, { action: 'DELETE', entity: 'quotation_rate', entityId: rateId, before }, req);
  });
  res.status(204).end();
});
