import { describe, expect, it } from 'vitest';
import {
  emptyShipment,
  estimateTotals,
  laneColumns,
  overweightLine,
  priceForShipment,
  quoteSubject,
  rateSheetCells,
  ratesForClient,
  ratesForFactory,
  chargeLabel,
  rateWarnings,
  suggestTruck,
  valueFromCell,
  type QuoteChargeType,
} from './quotePricing';

const charge = (over: Partial<QuoteChargeType> = {}): QuoteChargeType => ({
  id: '00000000-0000-4000-8000-000000000001',
  code: 'TRUCK',
  name: 'Trucking fee',
  nameZh: '拖車費',
  category: 'Trucking',
  passThrough: false,
  taxable: true,
  active: true,
  remark: null,
  sortOrder: 10,
  ...over,
});
const trucking = {
  id: 'r1',
  label: '1A',
  remark: null,
  values: [
    { b: '20GP' as const, m: 'PerContainer' as const, a: 280 },
    { b: '40HQ' as const, m: 'PerContainer' as const, a: 360 },
    { b: 'LCL' as const, m: 'MeasureWithMinimum' as const, cbm: 13, ton: 40, min: 30, addOn: 50 },
    { b: 'TRK15' as const, m: 'PerTruck' as const, a: 20 },
  ],
};

describe('rate sheet rows', () => {
  it("puts each price in its port's column, others under 'Other rates'", () => {
    const cells = rateSheetCells(laneColumns('SEA'), trucking, charge(), 'VFL');
    expect(cells).toMatchObject({
      desc: 'Trucking fee (VFL)',
      ccy: 'USD',
      c20: '280.00',
      c40: '360.00',
      lcl: '13.00/CBM or 40.00/ton, min 30.00 + 50.00/truck',
      other: '1.5T truck: 20.00',
    });
  });
  it('fills every column with a per-shipment price, and prints as per receipt', () => {
    const cells = rateSheetCells(
      laneColumns('AIR'),
      { values: [{ b: 'SHPT', m: 'PerShipment', a: 35 }], remark: null },
      charge({ name: 'Handling fee', passThrough: true }),
    );
    expect([cells.w500, cells.w5000, cells.remark]).toEqual(['35.00', '35.00', 'As per receipt']);
  });
  it("gives a client its own price instead of everyone's", () => {
    const lines = [
      { chargeId: 'a', clientId: null },
      { chargeId: 'a', clientId: 'vfl' },
      { chargeId: 'b', clientId: null },
      { chargeId: 'c', clientId: 'other' },
    ];
    expect(ratesForClient(lines, 'vfl')).toEqual([lines[1], lines[2]]);
    expect(ratesForClient(lines, null)).toEqual([lines[0], lines[2]]);
  });
  it('reads old cells back as prices', () => {
    expect(valueFromCell('20GP', '1,280.00')).toEqual({ b: '20GP', m: 'PerContainer', a: 1280 });
    expect(valueFromCell('LCL', 'As per receipt')).toEqual({ b: 'LCL', m: 'Text', text: 'As per receipt' });
    expect(valueFromCell('W500', '')).toBeNull();
  });
});

describe('shipment estimate', () => {
  it("trucks a 20' above 12 t at the 40' rate", () => {
    const [l] = priceForShipment(trucking, charge(), 'SEA', { ...emptyShipment(), c20: 2, w20: 14 });
    expect(l!.meta).toMatchObject({ qty: 2, unitPrice: 360, amount: 720 });
    expect(l!.remark).toMatch(/charged at the 40' rate/);
  });
  it('charges LCL at the highest of per CBM, per ton and the minimum, plus per truck', () => {
    const ls = priceForShipment(trucking, charge(), 'SEA', {
      ...emptyShipment(),
      cbm: 5,
      kg: 3000,
      truck: 'TRK15',
      trucks: 1,
    });
    // max(5 × 13 = 65, 3 t × 40 = 120, 30) + 50 = 170; and the 1.5T truck 20 × 1.
    expect(ls.map((l) => [l.meta.basis, l.meta.amount])).toEqual([
      ['LCL', 170],
      ['TRK15', 20],
    ]);
  });
  it('picks the weight tier, adding per ton above the top one', () => {
    const air = {
      id: 'r2',
      label: '2',
      remark: null,
      values: [
        { b: 'W500' as const, m: 'WeightTier' as const, a: 140 },
        { b: 'W5000' as const, m: 'WeightTier' as const, a: 220, extra: 10 },
      ],
    };
    const p = (kg: number) =>
      priceForShipment(air, charge(), 'AIR', { ...emptyShipment(), kg })[0]!.meta.amount;
    expect([p(400), p(3000), p(7200)]).toEqual([140, 220, 250]);
  });
  it("adds US$50 a ton for a 40' above 21 t", () => {
    const o = overweightLine({ ...emptyShipment(), c40: 2, w40: 23 }, null);
    expect(o!.meta).toMatchObject({ qty: 4, unitPrice: 50, amount: 200 });
    expect(overweightLine({ ...emptyShipment(), c40: 1, w40: 20 }, null)).toBeNull();
  });
  it('totals: discount on service charges, VAT on taxable ones, receipts on top', () => {
    const lines = [
      { amount: 500, pass: false, taxable: true, tba: false },
      { amount: 100, pass: false, taxable: false, tba: false },
      { amount: 60, pass: true, taxable: false, tba: false },
      { amount: null, pass: false, taxable: true, tba: true },
    ];
    expect(estimateTotals(lines, 'PERCENT', 10, 0.1)).toEqual({
      sub: 600,
      pass: 60,
      discount: 60,
      vat: 44,
      total: 644,
    });
  });
  it('suggests the smallest truck that carries the cargo', () => {
    expect(suggestTruck(5, 1200)).toEqual({ truck: 'TRK15', trucks: 1 });
    expect(suggestTruck(10, 2000)).toEqual({ truck: 'TRK25', trucks: 1 });
    expect(suggestTruck(null, 12000)).toEqual({ truck: 'TRK5', trucks: 3 });
  });
});

describe('subject and checks', () => {
  it('words the subject from the services', () => {
    expect(quoteSubject([{ direction: 'IMPORT', mode: 'SEA' }], 'RATE_SHEET', true)).toBe(
      'Import Clearance Quotation (BY SEA) (Tax Exemption)',
    );
    expect(
      quoteSubject(
        [
          { direction: 'IMPORT', mode: 'SEA' },
          { direction: 'EXPORT', mode: 'AIR' },
        ],
        'ESTIMATE',
        false,
      ),
    ).toBe('Import & Export Clearance Cost Estimate (BY SEA & AIR)');
  });
  it("warns when a 40' is cheaper than a 20'", () => {
    expect(
      rateWarnings([
        { b: '20GP', m: 'PerContainer', a: 300 },
        { b: '40HQ', m: 'PerContainer', a: 30 },
      ]),
    ).toHaveLength(1);
  });
});

describe('factory trucking', () => {
  const sak = { chargeId: 'truck', factoryId: 'f-sak' };
  const vfl = { chargeId: 'truck', factoryId: 'f-vfl' };
  const handling = { chargeId: 'handling', factoryId: null };

  it('names the factory on the line, before the client code', () => {
    expect(chargeLabel({ name: 'TRUCKING FEE' }, 'SAK', 'SPORTLINE – Bati, Takeo')).toBe(
      'TRUCKING FEE (SPORTLINE – Bati, Takeo)',
    );
    expect(chargeLabel({ name: 'TRUCKING FEE' }, 'SAK')).toBe('TRUCKING FEE (SAK)');
  });

  it('an estimate charges one trucking line: the factory trucked to', () => {
    expect(ratesForFactory([sak, vfl, handling], 'f-vfl', ['f-sak'])).toEqual([vfl, handling]);
  });

  it("defaults to the client's own factory, then the first", () => {
    expect(ratesForFactory([vfl, sak, handling], null, ['f-sak'])).toEqual([sak, handling]);
    expect(ratesForFactory([vfl, sak, handling], null, [])).toEqual([vfl, handling]);
  });
});

describe('imported "subject to" lines', () => {
  it('keeps a rate finer than cents in the remark, not the amount', async () => {
    const { parseChargeLine } = await import('./quotationText');
    const c = parseChargeLine(
      'Storage charge: US$ 0.044/Kgs/1-3Days from 4th days onward USD 0.088/KG/Day (MIN50KG)',
    )!;
    expect(c.amount).toBeNull();
    expect(c.remark).toContain('0.044');
    expect(parseChargeLine('* Red signal: US$ 45/shipment')!.amount).toBe('45');
  });
});
