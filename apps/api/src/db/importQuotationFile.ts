/**
 * Imports a client's quotation workbook (the same sheets Import Excel reads) from the command
 * line, and makes every factory clear:
 *
 *   - each trucking line names its factory: "TRUCKING FEE (SPORTLINE – Bati, Takeo)";
 *   - --truck-to VFL adds, under it, the trucking to another client's factory, at the price of
 *     that client's own quotation for the same service (a Sportline shipment trucked to VFL);
 *   - the lines become the client's own rates in Setup › Rates (trucking with its factory), so
 *     new quotations and estimates start from them.
 *
 *   pnpm --filter @gs/api exec tsx --env-file=../../.env src/db/importQuotationFile.ts \
 *     --client SAK --file "../../SAK-P.QUOTATION 260205 CL.xlsx" --truck-to VFL [--skip IMP-SIH] \
 *     [--to-client] [--dry]
 *
 * --to-client prints the client's legal name as "To" (for a workbook whose To / Attn are wrong);
 * --dry shows what would be saved and changes nothing.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { toEnglish, type RateValue } from '@gs/shared';
import { db, type Tx } from './client';
import {
  clients,
  factories,
  quotationLines,
  quotationRates,
  quotationServices,
  quotations,
} from './schema';
import { parseQuotationWorkbook } from '../modules/quotations/import';
import { saveImportedQuotations } from '../modules/quotations/router';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const all = (name: string) =>
  process.argv.flatMap((a, i) => (a === `--${name}` ? [process.argv[i + 1]!] : []));

const code = arg('client');
const file = arg('file');
if (!code || !file) {
  console.error('Usage: --client SAK --file <workbook.xlsx> [--truck-to VFL] [--skip IMP-SIH]');
  process.exit(1);
}
const truckTo = all('truck-to');
const skip = new Set(all('skip').map((s) => s.toUpperCase()));
const dry = flag('dry');

type Cells = Record<string, string>;
const isTrucking = (desc = '') => /^\s*trucking fee/i.test(desc);
/** "TRUCKING FEE 拖車費(SPORTLINE)" → "TRUCKING FEE (SPORTLINE – Bati, Takeo)". */
const truckingDesc = (factory: string) => `TRUCKING FEE (${factory})`;
const num = (v: string | undefined) => {
  const t = (v ?? '').replace(/[$,\s]/g, '');
  return t && /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

/** A sheet line's prices as rate values, in the columns it uses. */
function valuesOf(cells: Cells): RateValue[] {
  const out: RateValue[] = [];
  const tiers = ['w500', 'w1000', 'w2000', 'w3000', 'w5000'] as const;
  const tierText = tiers.map((k) => cells[k]).find((v) => v && num(v) === null);
  if (tierText && /1\.5\s*T/i.test(tierText)) {
    // Air trucking: "$95 Per 1.5T truck (max 6 CBM) or $130 Per 2.5T truck (max 12 CBM)".
    const t15 = /\$\s*(\d+(?:\.\d+)?)[^$]*?1\.5\s*T/i.exec(tierText);
    const t25 = /\$\s*(\d+(?:\.\d+)?)[^$]*?2\.5\s*T/i.exec(tierText);
    if (t15) out.push({ b: 'TRK15', m: 'PerTruck', a: Number(t15[1]) } as RateValue);
    if (t25) out.push({ b: 'TRK25', m: 'PerTruck', a: Number(t25[1]) } as RateValue);
    return out;
  }
  for (const k of tiers) {
    const a = num(cells[k]);
    if (a !== null) out.push({ b: k.toUpperCase(), m: 'WeightTier', a } as RateValue);
  }
  for (const [k, b, m] of [
    ['c20', '20GP', 'PerContainer'],
    ['c40', '40HQ', 'PerContainer'],
    ['lcl', 'LCL', 'PerShipment'],
  ] as const) {
    const v = cells[k]?.trim();
    if (!v) continue;
    const a = num(v);
    out.push((a !== null ? { b, m, a } : { b, m: 'Text', text: v }) as RateValue);
  }
  return out;
}

async function factoryOf(tx: Tx, clientId: string) {
  const [f] = await tx
    .select()
    .from(factories)
    .where(and(eq(factories.clientId, clientId), eq(factories.isActive, true)))
    .orderBy(asc(factories.sortOrder), asc(factories.name))
    .limit(1);
  return f ?? null;
}

/** The other client's trucking line for this service, from its latest quotation. */
async function truckingOf(tx: Tx, clientId: string, templateKey: string): Promise<Cells | null> {
  const [q] = await tx
    .select({ id: quotations.id })
    .from(quotations)
    .where(
      and(
        eq(quotations.clientId, clientId),
        eq(quotations.templateKey, templateKey),
        eq(quotations.status, 'ACCEPTED'),
        isNull(quotations.deletedAt),
      ),
    )
    .orderBy(desc(quotations.quoteDate), desc(quotations.version))
    .limit(1);
  if (!q) return null;
  const lines = await tx
    .select({ cells: quotationLines.cells })
    .from(quotationLines)
    .where(eq(quotationLines.quotationId, q.id))
    .orderBy(asc(quotationLines.lineNo));
  return (lines.map((l) => l.cells as Cells).find((c) => isTrucking(c.desc)) ?? null) as Cells | null;
}

class DryRun extends Error {}

try {
  await db.transaction(async (tx) => {
    const [client] = await tx.select().from(clients).where(eq(clients.code, code));
    if (!client) throw new Error(`No client with code ${code}`);
    const own = await factoryOf(tx, client.id);
    if (!own) throw new Error(`${code} has no factory: add it in Setup › Factories first`);
    const others: { code: string; clientId: string; factory: typeof own }[] = [];
    for (const c of truckTo) {
      const [o] = await tx.select().from(clients).where(eq(clients.code, c));
      const f = o && (await factoryOf(tx, o.id));
      if (!o || !f) throw new Error(`No client / factory for --truck-to ${c}`);
      others.push({ code: c, clientId: o.id, factory: f });
    }
    const charges = await tx
      .select()
      .from(quotationServices)
      .where(isNull(quotationServices.deletedAt));
    const chargeOf = (d = '') => {
      const en = toEnglish(d).toUpperCase().replace(/\(.*\)/, '').trim();
      return (
        charges.find((c) => en === c.name.toUpperCase()) ??
        charges.find((c) => en.startsWith(c.name.toUpperCase()))
      );
    };

    const workbook = await parseQuotationWorkbook(readFileSync(file));
    workbook.quotations = workbook.quotations.filter((q) => !skip.has(q.sourceSheet.toUpperCase()));

    // Each trucking line names its factory; other factories' trucking goes right under it.
    const rateLines: { templateKey: string; cells: Cells; factoryId: string | null }[] = [];
    for (const q of workbook.quotations) {
      const lines: Cells[] = [];
      for (const l of q.lines) {
        if (!isTrucking(l.desc)) {
          lines.push(l);
          rateLines.push({ templateKey: q.templateKey, cells: l, factoryId: null });
          continue;
        }
        const mine = { ...l, desc: truckingDesc(own.name) };
        lines.push(mine);
        rateLines.push({ templateKey: q.templateKey, cells: mine, factoryId: own.id });
        for (const o of others) {
          const theirs = await truckingOf(tx, o.clientId, q.templateKey);
          if (!theirs) {
            console.warn(`  ! ${q.sourceSheet}: no ${o.code} trucking price for ${q.templateKey}`);
            continue;
          }
          const line = { ...theirs, desc: truckingDesc(o.factory.name) };
          lines.push(line);
          rateLines.push({ templateKey: q.templateKey, cells: line, factoryId: o.factory.id });
        }
      }
      q.lines = lines;
    }

    const toClient = flag('to-client');
    const created = await saveImportedQuotations(
      tx,
      workbook,
      client.id,
      client,
      basename(file),
      undefined,
      toClient ? { toName: client.legalName ?? client.name, attn: null } : {},
    );
    for (const c of created) console.log(`  ✓ ${c.quoteNo} ${c.templateKey} (${c.sourceSheet})`);

    // The client's own rates (Setup › Rates), replacing any it had for the same charge / factory.
    let n = 0;
    const byTemplate = new Map<string, number>();
    for (const r of rateLines) {
      const charge = chargeOf(r.cells.desc);
      const values = valuesOf(r.cells);
      if (!charge || !values.length) {
        console.warn(`  ! ${r.templateKey}: no rate for “${r.cells.desc}”`);
        continue;
      }
      const old = await tx
        .select({ id: quotationRates.id })
        .from(quotationRates)
        .where(
          and(
            eq(quotationRates.templateKey, r.templateKey),
            eq(quotationRates.chargeId, charge.id),
            eq(quotationRates.clientId, client.id),
            r.factoryId
              ? eq(quotationRates.factoryId, r.factoryId)
              : isNull(quotationRates.factoryId),
            isNull(quotationRates.deletedAt),
          ),
        );
      for (const o of old)
        await tx
          .update(quotationRates)
          .set({ deletedAt: new Date() })
          .where(eq(quotationRates.id, o.id));
      const lineNo = (byTemplate.get(r.templateKey) ?? 0) + 1;
      byTemplate.set(r.templateKey, lineNo);
      await tx.insert(quotationRates).values({
        templateKey: r.templateKey,
        chargeId: charge.id,
        clientId: client.id,
        factoryId: r.factoryId,
        label: String(lineNo),
        unit: null,
        remark: r.cells.remark ? toEnglish(r.cells.remark) || null : null,
        optional: false,
        values,
        sortOrder: lineNo * 10,
      });
      n++;
    }
    console.log(`  ✓ ${n} ${code} rates in Setup › Rates`);
    if (dry) throw new DryRun();
  });
  console.log(dry ? 'Dry run: nothing saved.' : 'Saved.');
} catch (e) {
  if (e instanceof DryRun) console.log('Dry run: nothing saved.');
  else {
    console.error(e instanceof Error ? e.message : e, JSON.stringify((e as { details?: unknown }).details ?? (e as { issues?: unknown }).issues ?? '').slice(0, 1500));
    process.exitCode = 1;
  }
}
process.exit();
