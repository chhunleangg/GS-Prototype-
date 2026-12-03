/**
 * Quotation rates and pricing ("GS Quotation – Create Quotation preview"): what a rate is
 * charged on (its basis: 20'GP, LCL, a truck, a weight tier…), how (per container, highest of
 * per CBM / per ton / minimum…), and the engine that turns a port's rates into a rate sheet's
 * rows or a shipment estimate's amounts. Shared by the web wizard and the API.
 */

export type RateBasisKind = 'Container' | 'Lcl' | 'Truck' | 'WeightTier' | 'Shipment';

interface BasisDef {
  label: string;
  kind: RateBasisKind;
  sort: number;
  /** The port template's column this basis prints in (rate sheets and bills read it there). */
  column?: string;
  maxCbm?: number;
  maxKg?: number;
}

export const RATE_BASES = {
  '20GP': { label: "20'GP", kind: 'Container', sort: 10, column: 'c20' },
  '40HQ': { label: "40'HQ", kind: 'Container', sort: 20, column: 'c40' },
  LCL: { label: 'LCL', kind: 'Lcl', sort: 30, column: 'lcl' },
  TRK15: { label: '1.5T truck', kind: 'Truck', sort: 40, column: 't15', maxCbm: 6, maxKg: 1500 },
  TRK25: { label: '2.5T truck', kind: 'Truck', sort: 41, column: 't25', maxCbm: 12, maxKg: 2500 },
  TRK5: { label: '5T truck', kind: 'Truck', sort: 42, column: 't5', maxKg: 5000 },
  W500: { label: '≤ 500 kg', kind: 'WeightTier', sort: 50, column: 'w500', maxKg: 500 },
  W1000: { label: '≤ 1,000 kg', kind: 'WeightTier', sort: 51, column: 'w1000', maxKg: 1000 },
  W2000: { label: '≤ 2,000 kg', kind: 'WeightTier', sort: 52, column: 'w2000', maxKg: 2000 },
  W3000: { label: '≤ 3,000 kg', kind: 'WeightTier', sort: 53, column: 'w3000', maxKg: 3000 },
  W5000: { label: '≤ 5,000 kg', kind: 'WeightTier', sort: 54, column: 'w5000', maxKg: 5000 },
  SHPT: { label: 'Per shipment', kind: 'Shipment', sort: 60 },
} as const satisfies Record<string, BasisDef>;
export type RateBasis = keyof typeof RATE_BASES;
export const RATE_BASIS_CODES = Object.keys(RATE_BASES) as RateBasis[];
export const TRUCK_BASES: RateBasis[] = ['TRK15', 'TRK25', 'TRK5'];
const basis = (b: RateBasis): BasisDef => RATE_BASES[b];

export const RATE_METHODS = [
  'PerContainer',
  'PerShipment',
  'PerTruck',
  'WeightTier',
  'MeasureWithMinimum',
  'Text',
  'Tba',
] as const;
export type RateMethod = (typeof RATE_METHODS)[number];
export const METHODS_FOR_KIND: Record<RateBasisKind, RateMethod[]> = {
  Container: ['PerContainer', 'Text', 'Tba'],
  Lcl: ['PerShipment', 'MeasureWithMinimum', 'Text', 'Tba'],
  Truck: ['PerTruck', 'Text', 'Tba'],
  WeightTier: ['WeightTier', 'Text', 'Tba'],
  Shipment: ['PerShipment', 'Text', 'Tba'],
};
export const METHOD_LABEL: Record<RateMethod, string> = {
  PerContainer: 'Per container',
  PerShipment: 'Fixed per shipment / set',
  PerTruck: 'Per truck',
  WeightTier: 'Weight tier',
  MeasureWithMinimum: 'Per CBM / per ton, minimum',
  Text: 'Text (as per receipt, 5/10/15…)',
  Tba: 'TBA',
};
export const defaultMethod = (b: RateBasis): RateMethod => METHODS_FOR_KIND[basis(b).kind][0]!;

/** One price of a rate line, in one basis. */
export interface RateValue {
  b: RateBasis;
  m: RateMethod;
  /** The price (USD); null = TBA. */
  a?: number | null;
  /** MeasureWithMinimum: per CBM, per ton, minimum, + per truck. */
  cbm?: number | null;
  ton?: number | null;
  min?: number | null;
  addOn?: number | null;
  /** WeightTier (top tier): + per ton above it. */
  extra?: number | null;
  /** Text: printed as is ("As per receipt", "5/10/15"); not priced on estimates. */
  text?: string | null;
}

/** A charge type of the catalog (Setup › Charges). */
export interface QuoteChargeType {
  id: string;
  code: string | null;
  name: string;
  nameZh: string | null;
  category: string;
  /** Port or government charge billed at the real receipt amount: an estimate, never taxed. */
  passThrough: boolean;
  taxable: boolean;
  active: boolean;
  /** Standard remark printed with it. */
  remark: string | null;
  sortOrder: number;
}

/** A port's price for one charge (Setup › Rates). */
export interface QuoteRateLine {
  id: string;
  templateKey: string;
  chargeId: string;
  /** A price for this client only (null = every client). */
  clientId: string | null;
  /** Trucking to / from this factory (null = not factory-specific). */
  factoryId: string | null;
  label: string;
  unit: string | null;
  remark: string | null;
  /** Added to a shipment estimate only when ticked (e.g. missing insurance). */
  optional: boolean;
  values: RateValue[];
  sortOrder: number;
}

export interface QuoteShipment {
  c20: number;
  c40: number;
  /** Tonnes per container. */
  w20: number | null;
  w40: number | null;
  cbm: number | null;
  kg: number | null;
  truck: RateBasis | '';
  trucks: number;
  /** Optional rate lines ticked for this shipment (their ids). */
  optional: string[];
}
export const emptyShipment = (): QuoteShipment => ({
  c20: 0,
  c40: 0,
  w20: null,
  w40: null,
  cbm: null,
  kg: null,
  truck: '',
  trucks: 1,
  optional: [],
});

/** A 20' above 12 t is trucked at the 40' rate; a 40' above 21 t adds US$50 a ton; 26 t max. */
export const WEIGHT_RULES = { max20: 12, max40: 21, absMax: 26, overPerTon: 50 } as const;

/** What an estimate line stores beside its printed cells. */
export interface EstimateMeta {
  basis: RateBasis | null;
  basisLabel: string;
  qty: number | null;
  unitPrice: number | null;
  /** The rate before a change (a changed price needs a reason). */
  original: number | null;
  amount: number | null;
  pass: boolean;
  taxable: boolean;
  tba: boolean;
  rateText: string | null;
  chargeId: string | null;
  reason: string;
}

export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const fmtMoney = (v: number | null | undefined) =>
  v == null
    ? ''
    : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const sortValues = (values: readonly RateValue[]) =>
  [...values].sort((a, b) => basis(a.b).sort - basis(b.b).sort);

const measureText = (v: RateValue) =>
  `${fmtMoney(v.cbm)}/CBM or ${fmtMoney(v.ton)}/ton, min ${fmtMoney(v.min)}` +
  (v.addOn ? ` + ${fmtMoney(v.addOn)}/truck` : '');

/** How a price prints on a rate sheet: "280.00", "As per receipt", "13.00/CBM or …", "TBA". */
export function rateValueText(v: RateValue): string {
  if (v.m === 'Text') return (v.text ?? '').trim() || 'TBA';
  if (v.m === 'Tba') return 'TBA';
  if (v.m === 'MeasureWithMinimum') return measureText(v);
  if (v.a == null) return 'TBA';
  return v.m === 'WeightTier' && v.extra
    ? `${fmtMoney(v.a)} (+${fmtMoney(v.extra)}/t above)`
    : fmtMoney(v.a);
}

/**
 * "Trucking fee", "Trucking fee (VFL)" for a client's own price, or "Trucking fee (SPORTLINE –
 * Bati, Takeo)" for a price to one factory: the factory says more than the client code.
 */
export const chargeLabel = (
  charge: Pick<QuoteChargeType, 'name'>,
  clientCode?: string | null,
  factoryName?: string | null,
) =>
  factoryName
    ? `${charge.name} (${factoryName})`
    : clientCode
      ? `${charge.name} (${clientCode})`
      : charge.name;

/**
 * A rate line as a rate sheet row in the port's columns: each price in its basis's column,
 * a per-shipment price in every column left empty, and prices with no column of their own
 * (a truck on a container port…) under `other`.
 */
export function rateSheetCells(
  columns: readonly { key: string; type: string }[],
  line: Pick<QuoteRateLine, 'values' | 'remark'>,
  charge: Pick<QuoteChargeType, 'name' | 'passThrough' | 'remark'>,
  clientCode?: string | null,
  factoryName?: string | null,
): Record<string, string> {
  const desc = columns.find((c) => c.type === 'wide')?.key ?? 'desc';
  const remark = columns.find((c) => c.type === 'remark')?.key ?? 'remark';
  const nums = columns.filter((c) => c.type === 'num').map((c) => c.key);
  const cells: Record<string, string> = {
    [desc]: chargeLabel(charge, clientCode, factoryName),
  };
  if (columns.some((c) => c.key === 'ccy')) cells.ccy = 'USD';
  const other: string[] = [];
  let perShipment: string | null = null;
  for (const v of sortValues(line.values)) {
    const text = rateValueText(v);
    const col = basis(v.b).column;
    if (v.b === 'SHPT') perShipment = text;
    else if (col && nums.includes(col)) cells[col] = text;
    else other.push(`${basis(v.b).label}: ${text}`);
  }
  if (perShipment !== null) for (const k of nums) cells[k] ??= perShipment;
  if (other.length) cells.other = other.join(' · ');
  cells[remark] =
    line.remark?.trim() || charge.remark?.trim() || (charge.passThrough ? 'As per receipt' : '');
  return cells;
}

/**
 * The rate lines a client gets at a port: every-client lines and its own; where it has its own
 * price for a charge, the every-client line for that charge is left out.
 */
export function ratesForClient<T extends Pick<QuoteRateLine, 'chargeId' | 'clientId'>>(
  lines: readonly T[],
  clientId: string | null,
): T[] {
  const own = new Set(
    lines.filter((l) => l.clientId && l.clientId === clientId).map((l) => l.chargeId),
  );
  return lines.filter((l) => (l.clientId ? l.clientId === clientId : !own.has(l.chargeId)));
}

/**
 * For one shipment (an estimate): a charge priced per factory counts once, at the factory the
 * goods are trucked to: `truckTo`, else the client's own factory, else its first factory line.
 * A rate sheet lists every factory instead, so it doesn't call this.
 */
export function ratesForFactory<T extends Pick<QuoteRateLine, 'chargeId' | 'factoryId'>>(
  lines: readonly T[],
  truckTo: string | null,
  ownFactoryIds: readonly string[] = [],
): T[] {
  const byCharge = new Map<string, T[]>();
  for (const l of lines)
    if (l.factoryId) byCharge.set(l.chargeId, [...(byCharge.get(l.chargeId) ?? []), l]);
  const keep = new Set<T>();
  for (const group of byCharge.values())
    keep.add(
      group.find((l) => l.factoryId === truckTo) ??
        group.find((l) => ownFactoryIds.includes(l.factoryId!)) ??
        group[0]!,
    );
  return lines.filter((l) => !l.factoryId || keep.has(l));
}

/** A priced estimate line, before it is printed. */
export interface EstimateLine {
  rateId: string | null;
  label: string;
  description: string;
  descriptionZh: string;
  remark: string;
  meta: EstimateMeta;
}

function estimateLine(
  rate: Pick<QuoteRateLine, 'id' | 'label' | 'remark'>,
  charge: QuoteChargeType,
  v: RateValue,
  clientCode: string | null,
  qty: number,
  price: number | null,
): EstimateLine {
  const tba = v.m === 'Tba' || v.m === 'Text' || price == null;
  return {
    rateId: rate.id,
    label: rate.label,
    description: chargeLabel(charge, clientCode),
    descriptionZh: charge.nameZh ?? '',
    remark:
      v.m === 'Text' && v.text
        ? v.text
        : charge.passThrough && /^as per receipt$/i.test(rate.remark ?? '')
          ? ''
          : (rate.remark ?? ''),
    meta: {
      basis: v.b,
      basisLabel: basis(v.b).label,
      qty,
      unitPrice: tba ? null : price,
      original: tba ? null : price,
      amount: tba || price == null ? null : r2(price * qty),
      pass: charge.passThrough,
      taxable: charge.taxable && !charge.passThrough,
      tba,
      rateText: v.m === 'Text' ? (v.text ?? null) : tba ? 'TBA' : null,
      chargeId: charge.id,
      reason: '',
    },
  };
}

/** One rate line priced for a shipment (same rules as the preview's PricingEngine). */
export function priceForShipment(
  rate: Pick<QuoteRateLine, 'id' | 'label' | 'remark' | 'values'>,
  charge: QuoteChargeType,
  mode: 'SEA' | 'AIR',
  s: QuoteShipment,
  clientCode: string | null = null,
): EstimateLine[] {
  const out: EstimateLine[] = [];
  const isLcl = (s.cbm ?? 0) > 0 || (s.kg ?? 0) > 0;
  const usesTrucks = mode === 'AIR' || isLcl;
  const tiers = rate.values
    .filter((v) => basis(v.b).kind === 'WeightTier')
    .sort((a, b) => basis(a.b).maxKg! - basis(b.b).maxKg!);
  if (tiers.length && (s.kg ?? 0) > 0) {
    const kg = s.kg!;
    const t = tiers.find((x) => kg <= basis(x.b).maxKg!) ?? tiers.at(-1)!;
    const top = tiers.at(-1)!;
    let price = t.a ?? null;
    let remark = `${kg.toLocaleString('en-US')} kg, tier ${basis(t.b).label}`;
    if (price != null && kg > basis(top.b).maxKg! && top.extra) {
      const extra = Math.ceil((kg - basis(top.b).maxKg!) / 1000);
      price += extra * top.extra;
      remark = `${basis(top.b).label} rate + ${extra} t × ${fmtMoney(top.extra)}`;
    }
    const l = estimateLine(rate, charge, t, clientCode, 1, price);
    l.remark = remark;
    out.push(l);
  }
  for (const v of sortValues(rate.values)) {
    const kind = basis(v.b).kind;
    if (kind === 'Container' && v.b === '20GP' && s.c20 > 0) {
      const l = estimateLine(rate, charge, v, clientCode, s.c20, v.a ?? null);
      const isTrucking = /truck/i.test(charge.name) || charge.code === 'TRUCK';
      if (isTrucking && (s.w20 ?? 0) > WEIGHT_RULES.max20) {
        const r40 = rate.values.find((x) => x.b === '40HQ')?.a;
        if (r40 != null) {
          l.meta.unitPrice = l.meta.original = r40;
          l.meta.amount = r2(r40 * s.c20);
          l.meta.tba = false;
          l.remark = `20' over ${WEIGHT_RULES.max20} t, charged at the 40' rate`;
        }
      }
      out.push(l);
    } else if (kind === 'Container' && v.b === '40HQ' && s.c40 > 0) {
      out.push(estimateLine(rate, charge, v, clientCode, s.c40, v.a ?? null));
    } else if (kind === 'Lcl' && isLcl) {
      if (v.m === 'MeasureWithMinimum') {
        const byCbm = (s.cbm ?? 0) * (v.cbm ?? 0);
        const byTon = ((s.kg ?? 0) / 1000) * (v.ton ?? 0);
        const trucks = Math.max(1, s.trucks || 0);
        const amount = r2(Math.max(byCbm, byTon, v.min ?? 0) + (v.addOn ?? 0) * trucks);
        const l = estimateLine(rate, charge, v, clientCode, 1, amount);
        l.meta.rateText = measureText(v);
        l.remark =
          `Highest of ${fmtMoney(byCbm)} (CBM), ${fmtMoney(byTon)} (ton), ${fmtMoney(v.min)} (minimum)` +
          (v.addOn ? ` + ${fmtMoney(v.addOn)} × ${trucks} truck(s)` : '');
        out.push(l);
      } else out.push(estimateLine(rate, charge, v, clientCode, 1, v.a ?? null));
    } else if (kind === 'Truck' && usesTrucks && v.b === s.truck && s.trucks > 0) {
      out.push(estimateLine(rate, charge, v, clientCode, s.trucks, v.a ?? null));
    } else if (kind === 'Shipment') {
      out.push(estimateLine(rate, charge, v, clientCode, 1, v.a ?? null));
    }
  }
  return out;
}

/** The 40' overweight line (US$50 a ton above 21 t), when a 40' is over. */
export function overweightLine(
  s: QuoteShipment,
  charge: Pick<QuoteChargeType, 'id' | 'name' | 'nameZh'> | null,
): EstimateLine | null {
  if (!(s.c40 > 0) || !((s.w40 ?? 0) > WEIGHT_RULES.max40)) return null;
  const over = r2(Math.min(s.w40!, WEIGHT_RULES.absMax) - WEIGHT_RULES.max40);
  const qty = r2(s.c40 * over);
  return {
    rateId: null,
    label: '+',
    description: charge?.name ?? 'Overweight charge',
    descriptionZh: charge?.nameZh ?? '',
    remark: `${s.c40} × 40' at ${s.w40} t (${over} t over)`,
    meta: {
      basis: '40HQ',
      basisLabel: "40'HQ",
      qty,
      unitPrice: WEIGHT_RULES.overPerTon,
      original: WEIGHT_RULES.overPerTon,
      amount: r2(qty * WEIGHT_RULES.overPerTon),
      pass: false,
      taxable: true,
      tba: false,
      rateText: null,
      chargeId: charge?.id ?? null,
      reason: '',
    },
  };
}

/** What can't be quoted as entered: over 26 t, more cargo than the trucks carry, nothing priced. */
export function shipmentWarnings(
  title: string,
  mode: 'SEA' | 'AIR',
  s: QuoteShipment,
  pricedCount: number,
): string[] {
  const w: string[] = [];
  if (mode === 'SEA' && ((s.w20 ?? 0) > WEIGHT_RULES.absMax || (s.w40 ?? 0) > WEIGHT_RULES.absMax))
    w.push(
      `${title}: a container is above the ${WEIGHT_RULES.absMax} t limit and cannot be accepted as quoted.`,
    );
  const t = s.truck ? basis(s.truck) : null;
  if (t && s.trucks > 0) {
    if (t.maxCbm && (s.cbm ?? 0) > t.maxCbm * s.trucks)
      w.push(
        `${title}: ${s.cbm} CBM is more than ${s.trucks} × ${t.label} can carry (${t.maxCbm} CBM each).`,
      );
    if (t.maxKg && (s.kg ?? 0) > t.maxKg * s.trucks)
      w.push(
        `${title}: ${s.kg!.toLocaleString('en-US')} kg is more than ${s.trucks} × ${t.label} can carry (${t.maxKg.toLocaleString('en-US')} kg each).`,
      );
  }
  if (pricedCount === 0)
    w.push(`${title}: nothing priced. Enter containers, CBM or weight in the Shipment step.`);
  return w;
}

/** The smallest truck that carries the cargo, and how many. */
export function suggestTruck(
  cbm: number | null,
  kg: number | null,
): { truck: RateBasis; trucks: number } {
  for (const b of TRUCK_BASES) {
    const t = basis(b);
    if ((!t.maxCbm || (cbm ?? 0) <= t.maxCbm) && (!t.maxKg || (kg ?? 0) <= t.maxKg))
      return { truck: b, trucks: 1 };
  }
  const big = basis('TRK5');
  return { truck: 'TRK5', trucks: Math.max(1, Math.ceil((kg ?? 0) / big.maxKg!)) };
}

export type DiscountType = 'NONE' | 'PERCENT' | 'AMOUNT';
export interface EstimateTotals {
  /** Service charges (ours). */
  sub: number;
  /** Port and government charges, as per receipt (an estimate). */
  pass: number;
  discount: number;
  vat: number;
  total: number;
}

/** Service charges − discount + VAT (on taxable ones) + port and government charges. */
export function estimateTotals(
  lines: readonly Pick<EstimateMeta, 'amount' | 'pass' | 'taxable' | 'tba'>[],
  discountType: DiscountType,
  discountValue: number,
  vatRate: number,
): EstimateTotals {
  const ls = lines.filter((l) => !l.tba && l.amount != null);
  const sub = r2(ls.filter((l) => !l.pass).reduce((a, l) => a + l.amount!, 0));
  const pass = r2(ls.filter((l) => l.pass).reduce((a, l) => a + l.amount!, 0));
  const taxable = ls.filter((l) => !l.pass && l.taxable).reduce((a, l) => a + l.amount!, 0);
  const discount =
    discountType === 'PERCENT'
      ? r2((sub * discountValue) / 100)
      : discountType === 'AMOUNT'
        ? Math.min(discountValue, sub)
        : 0;
  const vat = r2(Math.max(0, taxable - discount) * vatRate);
  return { sub, pass, discount, vat, total: r2(sub - discount + vat + pass) };
}

/** "Import Clearance Quotation (BY SEA) (Tax Exemption)" from the ports chosen. */
export function quoteSubject(
  lanes: readonly { direction: string; mode: string }[],
  kind: 'RATE_SHEET' | 'ESTIMATE',
  taxExempt: boolean,
): string {
  if (!lanes.length) return '';
  const dirs = [...new Set(lanes.map((l) => (l.direction === 'EXPORT' ? 'Export' : 'Import')))];
  const modes = [...new Set(lanes.map((l) => l.mode))];
  return (
    `${dirs.length === 1 ? dirs[0] : 'Import & Export'} ${kind === 'ESTIMATE' ? 'Clearance Cost Estimate' : 'Clearance Quotation'}` +
    (modes.length === 1 ? ` (BY ${modes[0]})` : ' (BY SEA & AIR)') +
    (taxExempt ? ' (Tax Exemption)' : '')
  );
}

/** Warnings worth a second look when a rate is set: 40' cheaper than 20', tiers going down. */
export function rateWarnings(values: readonly RateValue[]): string[] {
  const w: string[] = [];
  const get = (b: RateBasis) => values.find((v) => v.b === b && v.m !== 'Text' && v.m !== 'Tba')?.a;
  const r20 = get('20GP');
  const r40 = get('40HQ');
  if (r20 != null && r40 != null && r40 < r20)
    w.push(
      `The 40'HQ price (${fmtMoney(r40)}) is lower than the 20'GP price (${fmtMoney(r20)}). Check it is not a typing mistake.`,
    );
  const tiers = sortValues(values).filter((v) => basis(v.b).kind === 'WeightTier' && v.a != null);
  for (let i = 1; i < tiers.length; i++)
    if (tiers[i]!.a! < tiers[i - 1]!.a!)
      w.push(`${basis(tiers[i]!.b).label} is cheaper than ${basis(tiers[i - 1]!.b).label}.`);
  return w;
}

/** Template columns for a new port: 20'/40'/LCL at sea, weight breaks by air. */
export function laneColumns(mode: 'SEA' | 'AIR') {
  const num = (key: string, label: string) => ({ key, label, type: 'num' as const });
  return [
    { key: 'desc', label: 'Description', type: 'wide' as const },
    { key: 'ccy', label: 'Currency', type: 'text' as const },
    ...(mode === 'AIR'
      ? [
          num('w500', '-500K'),
          num('w1000', '-1000K'),
          num('w2000', '-2000K'),
          num('w3000', '-3000K'),
          num('w5000', '-5000K'),
        ]
      : [num('c20', "20'GP"), num('c40', "40'H"), num('lcl', 'LCL')]),
    { key: 'remark', label: 'Remark', type: 'remark' as const },
  ];
}

/** A rate sheet cell back to a price (for seeding rates from the old port tables). */
export function valueFromCell(b: RateBasis, text: string): RateValue | null {
  const t = text.trim();
  if (!t) return null;
  const n = t.replace(/,/g, '');
  if (/^\d+(\.\d+)?$/.test(n)) {
    const kind = basis(b).kind;
    const m: RateMethod =
      kind === 'Container'
        ? 'PerContainer'
        : kind === 'Truck'
          ? 'PerTruck'
          : kind === 'WeightTier'
            ? 'WeightTier'
            : 'PerShipment';
    return { b, m, a: Number(n) };
  }
  if (/^tba$/i.test(t)) return { b, m: 'Tba' };
  return { b, m: 'Text', text: t };
}

/** The basis a template column prints (c20 → 20GP…). */
export const basisForColumn = (key: string): RateBasis | null =>
  (RATE_BASIS_CODES.find((b) => (RATE_BASES[b] as BasisDef).column === key) as
    RateBasis | undefined) ?? null;
