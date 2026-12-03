import { describe, expect, it } from 'vitest';
import type { ManagementData } from '@gs/shared';
import { findInsights } from './insights';

const month = (m: string, over: Partial<ManagementData['monthly'][number]> = {}) => ({
  month: m,
  shipments: 20,
  onTimePct: 88,
  brokerFee: '3000',
  thc: '2000',
  commission: '500',
  other: '0',
  revenue: '10000',
  profit: '4500',
  ...over,
});

const base = (over: Partial<ManagementData> = {}): ManagementData => ({
  period: { from: '2026-10-01', to: '2026-10-31', label: 'Oct 2026' },
  previous: { from: '2026-09-01', to: '2026-09-30', label: 'Sep 2026' },
  money: true,
  kpis: {
    shipments: 20,
    prevShipments: 20,
    completed: 20,
    onTimePct: 90,
    prevOnTimePct: 90,
    measured: 20,
    stepsOnTimePct: 95,
    revenue: '10000',
    prevRevenue: '10000',
    costs: '5500',
    profit: '4500',
    prevProfit: '4500',
    marginPct: 45,
    avgRevenue: '500',
  },
  byStatus: [],
  byMode: [],
  byPort: [],
  byClient: [],
  process: { stages: [], staff: [], unassigned: { steps: 0, overdueNow: 0 } },
  monthly: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((m) =>
    month(`2026-${m}`),
  ),
  ...over,
});

describe('Management insights', () => {
  it('finds nothing when every figure is healthy', () => {
    expect(findInsights(base(), '2026-11-21')).toEqual([]);
  });

  it('flags a fall in on-time rate, the worst client and port', () => {
    const d = base({
      kpis: { ...base().kpis, onTimePct: 65, prevOnTimePct: 85 },
      byClient: [
        { code: 'JYX', name: 'JYX', shipments: 5, completed: 5, onTimePct: 40, marginPct: 40 },
        { code: 'JR', name: 'JR', shipments: 5, completed: 5, onTimePct: 90, marginPct: 40 },
      ],
      byPort: [{ port: 'PNH PORT', shipments: 4, onTimePct: 50 }],
    });
    const ids = findInsights(d, '2026-11-21').map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining(['ontime', 'client-ontime-JYX', 'port-ontime-PNH PORT']),
    );
    const found = findInsights(d, '2026-11-21');
    // Every problem comes with its chart.
    expect(found.every((i) => i.chart)).toBe(true);
    // The client chart lists the clients, worst first, with JYX in red against the 85% target.
    expect(found.find((i) => i.id === 'client-ontime-JYX')?.chart).toEqual({
      kind: 'bar',
      unit: '%',
      horizontal: true,
      target: 85,
      targetLabel: 'Target',
      points: [
        { label: 'JYX', value: 40, bad: true },
        { label: 'JR', value: 90, bad: false },
      ],
    });
  });

  it('explains a profit fall by costs and names the cost line that rose', () => {
    const d = base({
      kpis: { ...base().kpis, profit: '3000', prevProfit: '4500' },
      monthly: [...base().monthly.slice(0, 9), month('2026-10', { thc: '3500', profit: '3000' })],
    });
    const found = findInsights(d, '2026-11-21');
    expect(found.find((i) => i.id === 'profit')?.evidence).toMatch(/costs grew faster/);
    expect(found.find((i) => i.id === 'cost-share')?.evidence).toMatch(/^THC rose most/);
  });

  it('hides money problems from people without accounting access', () => {
    const d = base({
      money: false,
      kpis: { ...base().kpis, profit: null, prevProfit: null, marginPct: null },
    });
    expect(findInsights(d, '2026-11-21').some((i) => ['profit', 'margin'].includes(i.id))).toBe(
      false,
    );
  });

  it('finds the slow step of the clearance chain, missing records and unowned steps', () => {
    const d = base({
      process: {
        stages: [
          {
            key: 'docs',
            label: 'Documents received',
            total: 20,
            measured: 0,
            avgDays: null,
            onTimePct: null,
            target: '≥ 3 days before ETA',
          },
          {
            key: 'clearance',
            label: 'Customs cleared',
            total: 20,
            measured: 20,
            avgDays: 0,
            onTimePct: 100,
            target: '≤ 1 day after arrival',
          },
          {
            key: 'delivery',
            label: 'Delivered to factory',
            total: 20,
            measured: 20,
            avgDays: 2.3,
            onTimePct: 68,
            target: '≤ 2 days after clearance',
          },
        ],
        staff: [],
        unassigned: { steps: 30, overdueNow: 12 },
      },
    });
    const found = findInsights(d, '2026-11-21');
    expect(found.map((i) => i.id)).toEqual(
      expect.arrayContaining(['stage-delivery', 'not-recorded', 'unassigned']),
    );
    expect(found.find((i) => i.id === 'stage-delivery')?.problem).toBe(
      'Delivered to factory on time 68% (≤ 2 days after clearance)',
    );
  });
});
