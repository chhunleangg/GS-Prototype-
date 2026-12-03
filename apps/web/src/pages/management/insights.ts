import type { ManagementData } from '@gs/shared';

/**
 * Management → "Problems & what to do": reads the period's figures like an analyst would and
 * lists what is going wrong, the numbers behind it, and the action that fixes it next time.
 * Pure rules over ManagementData (no extra queries); thresholds are below.
 */
export type Severity = 'high' | 'medium' | 'low';
export interface Insight {
  id: string;
  severity: Severity;
  /** Which tab shows the detail. */
  area: 'overview' | 'routes' | 'clients' | 'trends' | 'process';
  problem: string;
  evidence: string;
  action: string;
  /** The problem as a picture: the bad values in red against the target. */
  chart?: InsightChart;
}

export interface ChartPoint {
  label: string;
  value: number;
  /** Drawn in red: the value that is the problem. */
  bad?: boolean;
}
export type InsightChart =
  /** One bar per label (horizontal when there are many names). */
  | {
      kind: 'bar';
      unit: Unit;
      points: ChartPoint[];
      target?: number;
      targetLabel?: string;
      horizontal?: boolean;
    }
  /** A month-by-month line. */
  | { kind: 'line'; unit: Unit; points: ChartPoint[]; target?: number; targetLabel?: string }
  /** Before / now side by side for a few measures. */
  | {
      kind: 'compare';
      unit: Unit;
      before: string;
      now: string;
      rows: { label: string; before: number; now: number }[];
    };
export type Unit = '%' | '$' | '';

const T = {
  onTimeTarget: 85, // % shipments on schedule
  onTimeBad: 70,
  dropPts: 5, // on-time fall vs the period before, in points
  minShipments: 3, // a client / port needs this many to be judged
  volumeDrop: 15, // % fewer shipments than before
  profitDrop: 10, // % less profit than before
  marginTarget: 30, // % overall
  clientMarginLow: 25,
  costShareRise: 5, // points: costs as % of revenue, last month vs the year's average
  stepsTarget: 85, // % follow-up steps done by their due date
  stageTarget: 85, // % of shipments meeting a clearance-chain step's target
  recorded: 50, // % of shipments with a step's dates entered before it can be judged
};

const n = (v: string | number | null | undefined) => Number(v ?? 0);
const usd = (v: number) =>
  `$${v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const pctChange = (now: number, before: number) => (before ? ((now - before) / before) * 100 : 0);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (ym: string) => MON[Number(ym.slice(5, 7)) - 1] ?? ym;

export function findInsights(d: ManagementData, today: string): Insight[] {
  const out: Insight[] = [];
  const k = d.kpis;
  const vs = d.previous.label;

  // 1. Delivery performance.
  if (k.onTimePct != null && k.measured >= T.minShipments) {
    const fell = k.prevOnTimePct != null ? k.prevOnTimePct - k.onTimePct : 0;
    if (k.onTimePct < T.onTimeTarget || fell >= T.dropPts) {
      const late = Math.round(k.measured * (1 - k.onTimePct / 100));
      out.push({
        id: 'ontime',
        severity: k.onTimePct < T.onTimeBad || fell >= 10 ? 'high' : 'medium',
        area: 'overview',
        problem: `On time ${k.onTimePct}% (target ${T.onTimeTarget}%)`,
        evidence: `${late} of ${k.measured} shipments arrived after ETA or left after ETD${
          k.prevOnTimePct != null ? ` (${k.prevOnTimePct}% in ${vs})` : ''
        }. Target: ${T.onTimeTarget}%.`,
        action: 'Review late shipments with the forwarders every week',
        chart: {
          kind: 'bar',
          unit: '%',
          target: T.onTimeTarget,
          targetLabel: 'Target',
          points: [
            ...(k.prevOnTimePct != null ? [{ label: vs, value: k.prevOnTimePct }] : []),
            { label: d.period.label, value: k.onTimePct, bad: true },
          ],
        },
      });
    }
  }

  // 2. Clients and ports that pull the on-time rate down.
  const worstClient = d.byClient
    .filter((c) => c.shipments >= T.minShipments && c.onTimePct != null)
    .sort((a, b) => a.onTimePct! - b.onTimePct!)[0];
  if (worstClient && worstClient.onTimePct! < T.onTimeBad)
    out.push({
      id: `client-ontime-${worstClient.code}`,
      severity: worstClient.onTimePct! < 50 ? 'high' : 'medium',
      area: 'clients',
      problem: `${worstClient.code} is late most: ${worstClient.onTimePct}% on time`,
      evidence: `${worstClient.shipments} shipments in ${d.period.label}; the company average is ${k.onTimePct ?? '–'}%.`,
      action: `Agree earlier bookings and realistic ETAs with ${worstClient.code}`,
      chart: {
        kind: 'bar',
        unit: '%',
        horizontal: true,
        target: T.onTimeTarget,
        targetLabel: 'Target',
        points: d.byClient
          .filter((c) => c.shipments >= T.minShipments && c.onTimePct != null)
          .sort((a, b) => a.onTimePct! - b.onTimePct!)
          .map((c) => ({ label: c.code, value: c.onTimePct!, bad: c.onTimePct! < T.onTimeBad })),
      },
    });
  const worstPort = d.byPort
    .filter((p) => p.shipments >= T.minShipments && p.onTimePct != null)
    .sort((a, b) => a.onTimePct! - b.onTimePct!)[0];
  if (worstPort && worstPort.onTimePct! < T.onTimeBad)
    out.push({
      id: `port-ontime-${worstPort.port}`,
      severity: 'medium',
      area: 'routes',
      problem: `${worstPort.port} delays: ${worstPort.onTimePct}% on time`,
      evidence: `${worstPort.shipments} shipments cleared there in ${d.period.label}.`,
      action: `Add 1–2 buffer days for ${worstPort.port}`,
      chart: {
        kind: 'bar',
        unit: '%',
        horizontal: true,
        target: T.onTimeTarget,
        targetLabel: 'Target',
        points: d.byPort
          .filter((p) => p.shipments >= T.minShipments && p.onTimePct != null)
          .sort((a, b) => a.onTimePct! - b.onTimePct!)
          .slice(0, 6)
          .map((p) => ({ label: p.port, value: p.onTimePct!, bad: p.onTimePct! < T.onTimeBad })),
      },
    });

  // 3. Volume.
  if (k.prevShipments >= 5) {
    const ch = pctChange(k.shipments, k.prevShipments);
    if (ch <= -T.volumeDrop)
      out.push({
        id: 'volume',
        severity: ch <= -30 ? 'high' : 'medium',
        area: 'trends',
        problem: `Shipments ${Math.round(ch)}% vs ${vs}`,
        evidence: `${k.shipments} shipments against ${k.prevShipments}.`,
        action: 'Call the top clients about the missing orders',
        chart: {
          kind: 'bar',
          unit: '',
          points: [
            { label: vs, value: k.prevShipments },
            { label: d.period.label, value: k.shipments, bad: true },
          ],
        },
      });
  }

  // 4. Money (accounting only).
  if (d.money) {
    const profit = n(k.profit);
    const prevProfit = n(k.prevProfit);
    const revenue = n(k.revenue);
    const prevRevenue = n(k.prevRevenue);
    if (prevProfit > 0) {
      const ch = pctChange(profit, prevProfit);
      if (ch <= -T.profitDrop) {
        const revCh = pctChange(revenue, prevRevenue);
        const cause =
          revCh > ch + 5
            ? `Revenue changed ${Math.round(revCh)}% but profit ${Math.round(ch)}%: costs grew faster than income.`
            : `Revenue fell ${Math.abs(Math.round(revCh))}% with it.`;
        out.push({
          id: 'profit',
          severity: ch <= -25 ? 'high' : 'medium',
          area: 'trends',
          problem: `Net profit ${Math.round(ch)}% vs ${vs}`,
          evidence: `${usd(profit)} against ${usd(prevProfit)}. ${cause}`,
          action:
            revCh > ch + 5
              ? 'Costs grew faster than revenue: cut or re-bill them'
              : 'Win back volume and invoice every finished job',
          chart: {
            kind: 'compare',
            unit: '$',
            before: vs,
            now: d.period.label,
            rows: [
              { label: 'Revenue', before: prevRevenue, now: revenue },
              { label: 'Net profit', before: prevProfit, now: profit },
            ],
          },
        });
      }
    }
    if (k.marginPct != null && revenue > 0 && k.marginPct < T.marginTarget)
      out.push({
        id: 'margin',
        severity: k.marginPct < 20 ? 'high' : 'low',
        area: 'clients',
        problem: `Margin ${k.marginPct}% (target ${T.marginTarget}%)`,
        evidence: `${usd(profit)} profit on ${usd(revenue)} revenue. Target: ${T.marginTarget}%.`,
        action: 'Raise rates and bill every extra charge',
        chart: {
          kind: 'bar',
          unit: '%',
          target: T.marginTarget,
          targetLabel: 'Target',
          points: [{ label: 'Margin', value: k.marginPct, bad: true }],
        },
      });
    const lowClients = d.byClient
      .filter((c) => c.marginPct != null && n(c.revenue) >= 500 && c.marginPct < T.clientMarginLow)
      .sort((a, b) => a.marginPct! - b.marginPct!);
    if (lowClients.length)
      out.push({
        id: 'client-margin',
        severity: lowClients[0]!.marginPct! < 10 ? 'high' : 'medium',
        area: 'clients',
        problem: `Low margin: ${lowClients.map((c) => c.code).join(', ')}`,
        evidence: lowClients
          .slice(0, 3)
          .map((c) => `${c.code}: ${c.marginPct}% on ${usd(n(c.revenue))}`)
          .join(' · '),
        action: 'Re-price these clients’ quotations',
        chart: {
          kind: 'bar',
          unit: '%',
          horizontal: true,
          target: T.clientMarginLow,
          targetLabel: 'Minimum',
          points: d.byClient
            .filter((c) => c.marginPct != null && n(c.revenue) >= 500)
            .sort((a, b) => a.marginPct! - b.marginPct!)
            .map((c) => ({
              label: c.code,
              value: c.marginPct!,
              bad: c.marginPct! < T.clientMarginLow,
            })),
        },
      });
    const losingMode = d.byMode.find((m) => n(m.revenue) > 0 && n(m.profit) <= 0);
    if (losingMode)
      out.push({
        id: `mode-${losingMode.mode}`,
        severity: 'high',
        area: 'overview',
        problem: `${losingMode.mode} shipments lose money`,
        evidence: `${usd(n(losingMode.revenue))} revenue against ${usd(n(losingMode.costs))} costs.`,
        action: `Re-price ${losingMode.mode} services`,
        chart: {
          kind: 'bar',
          unit: '$',
          points: [
            { label: 'Revenue', value: n(losingMode.revenue) },
            { label: 'Cost', value: n(losingMode.costs), bad: true },
          ],
        },
      });

    // Costs taking a bigger share of revenue in the month looked at (one month: that month;
    // a year: its last complete month) than over the year, and the line behind it.
    const months = d.monthly.filter((m) => n(m.revenue) > 0);
    const oneMonth = d.period.from.slice(0, 7) === d.period.to.slice(0, 7);
    const target = oneMonth
      ? d.period.from.slice(0, 7)
      : months.filter((m) => m.month < today.slice(0, 7)).at(-1)?.month;
    const last = months.find((m) => m.month === target);
    const lines = [
      ['broker fee', (m: ManagementData['monthly'][number]) => n(m.brokerFee)],
      ['THC', (m: ManagementData['monthly'][number]) => n(m.thc)],
      ['commission', (m: ManagementData['monthly'][number]) => n(m.commission)],
      ['other costs', (m: ManagementData['monthly'][number]) => n(m.other)],
    ] as const;
    if (last && months.length >= 3) {
      const yearRev = months.reduce((t, m) => t + n(m.revenue), 0);
      const shareNow = (f: (m: ManagementData['monthly'][number]) => number) =>
        (f(last) / n(last.revenue)) * 100;
      const shareYear = (f: (m: ManagementData['monthly'][number]) => number) =>
        (months.reduce((t, m) => t + f(m), 0) / yearRev) * 100;
      const total = lines.reduce((t, [, f]) => t + shareNow(f), 0);
      const avg = lines.reduce((t, [, f]) => t + shareYear(f), 0);
      if (total - avg >= T.costShareRise) {
        const worst = [...lines]
          .map(([name, f]) => ({ name, now: shareNow(f), year: shareYear(f), amount: f(last) }))
          .sort((a, b) => b.now - b.year - (a.now - a.year))[0]!;
        const perShipNow = last.shipments ? worst.amount / last.shipments : null;
        out.push({
          id: 'cost-share',
          severity: total - avg >= 10 ? 'high' : 'medium',
          area: 'trends',
          problem: `Costs ${Math.round(total)}% of revenue in ${mon(last.month)} (usual ${Math.round(avg)}%)`,
          evidence: `${worst.name} rose most: ${Math.round(worst.now)}% of revenue against ${Math.round(worst.year)}% over the year (${usd(worst.amount)}${
            perShipNow ? `, ${usd(perShipNow)} per shipment` : ''
          }).`,
          action: `Check ${worst.name}: ${usd(perShipNow ?? worst.amount)}${perShipNow ? ' per shipment' : ''}, re-bill to clients`,
          chart: {
            kind: 'line',
            unit: '%',
            target: Math.round(avg),
            targetLabel: 'Year average',
            points: months.map((m) => ({
              label: mon(m.month),
              value:
                Math.round((lines.reduce((t, [, f]) => t + f(m), 0) / n(m.revenue)) * 1000) / 10,
              bad: m.month === last.month,
            })),
          },
        });
      }
    }
  }

  // On-time getting worse across the year: the last 3 months against the months before.
  const timed = d.monthly.filter((m) => m.onTimePct != null && m.shipments >= 5);
  if (d.period.from.slice(0, 7) !== d.period.to.slice(0, 7) && timed.length >= 6) {
    const recent = timed.slice(-3);
    const earlier = timed.slice(0, -3);
    const avgOf = (ms: typeof timed) => ms.reduce((t, m) => t + m.onTimePct!, 0) / ms.length;
    const was = avgOf(earlier);
    const now = avgOf(recent);
    if (was - now >= T.dropPts)
      out.push({
        id: 'ontime-trend',
        severity: was - now >= 10 ? 'high' : 'medium',
        area: 'trends',
        problem: `On time falling: ${Math.round(was)}% → ${Math.round(now)}%`,
        evidence: `Average of the last 3 months (${recent.map((m) => `${m.month.slice(5)}: ${m.onTimePct}%`).join(', ')}) against ${Math.round(was)}% before.`,
        action: 'Find what changed in the last 3 months',
        chart: {
          kind: 'line',
          unit: '%',
          target: T.onTimeTarget,
          targetLabel: 'Target',
          points: timed.map((m) => ({
            label: mon(m.month),
            value: m.onTimePct!,
            bad: recent.includes(m),
          })),
        },
      });
  }

  // 5. Process: follow-up steps late.
  if (k.stepsOnTimePct != null && k.stepsOnTimePct < T.stepsTarget)
    out.push({
      id: 'steps',
      severity: 'medium',
      area: 'overview',
      problem: `Follow-up steps on time ${k.stepsOnTimePct}% (target ${T.stepsTarget}%)`,
      evidence: `Only ${k.stepsOnTimePct}% done by their due date. Target: ${T.stepsTarget}%.`,
      action: 'Give every overdue step an owner each morning',
      chart: {
        kind: 'bar',
        unit: '%',
        target: T.stepsTarget,
        targetLabel: 'Target',
        points: [{ label: 'Steps on time', value: k.stepsOnTimePct, bad: true }],
      },
    });

  // 6. The clearance chain and staff (Process & Staff tab).
  const pr = d.process;
  const judged = pr.stages.filter((st) => st.measured >= T.minShipments && st.onTimePct != null);
  const slow = [...judged].sort((a, b) => a.onTimePct! - b.onTimePct!)[0];
  const stageChart = (badKey: string): InsightChart => ({
    kind: 'bar',
    unit: '%',
    horizontal: true,
    target: T.stageTarget,
    targetLabel: 'Target',
    points: judged.map((st) => ({ label: st.label, value: st.onTimePct!, bad: st.key === badKey })),
  });
  if (slow && slow.onTimePct! < T.stageTarget) {
    const what: Record<string, string> = {
      docs: 'Chase clients for documents earlier, before the NSW permit is due',
      permit: 'Submit the NSW permit 3 days before ETA',
      clearance: 'Have the permit and DO ready before the ship arrives',
      delivery: 'Book the truck with the broker on clearance day',
      exportDecl: 'Release the export declaration the day before ETD',
    };
    out.push({
      id: `stage-${slow.key}`,
      severity: slow.onTimePct! < 70 ? 'high' : 'medium',
      area: 'process',
      problem: `${slow.label} on time ${slow.onTimePct}% (${slow.target})`,
      evidence: `${slow.measured} shipments measured; average ${slow.avgDays ?? '–'} days. Target: ${slow.target}.`,
      action: what[slow.key] ?? 'Review this step with the team',
      chart: stageChart(slow.key),
    });
  }
  const missing = pr.stages.filter(
    (st) => st.total >= T.minShipments && (st.measured / st.total) * 100 < T.recorded,
  );
  if (missing.length)
    out.push({
      id: 'not-recorded',
      severity: 'medium',
      area: 'process',
      problem: `Not recorded: ${missing.map((st) => st.label.toLowerCase()).join(', ')}`,
      evidence: missing
        .map((st) => `${st.label}: ${st.measured} of ${st.total} shipments`)
        .join(' · '),
      action: 'Enter these dates on each shipment so staff performance can be measured',
      chart: {
        kind: 'bar',
        unit: '%',
        horizontal: true,
        target: 100,
        targetLabel: 'All shipments',
        points: pr.stages.map((st) => ({
          label: st.label,
          value: st.total ? Math.round((st.measured / st.total) * 100) : 0,
          bad: missing.includes(st),
        })),
      },
    });
  if (pr.unassigned.overdueNow > 0) {
    const assignedOverdue = pr.staff.reduce((t, x) => t + x.overdueNow, 0);
    out.push({
      id: 'unassigned',
      severity: pr.unassigned.overdueNow >= 10 ? 'high' : 'medium',
      area: 'process',
      problem: `${pr.unassigned.overdueNow} overdue steps have no owner`,
      evidence: `${pr.unassigned.steps} follow-up steps in ${d.period.label} are not assigned to anyone; ${pr.unassigned.overdueNow} are overdue.`,
      action: 'Assign every follow-up step to a staff member',
      chart: {
        kind: 'bar',
        unit: '',
        points: [
          { label: 'With an owner', value: assignedOverdue },
          { label: 'No owner', value: pr.unassigned.overdueNow, bad: true },
        ],
      },
    });
  }
  const lateStaff = pr.staff
    .filter((x) => x.done >= T.minShipments && x.doneOnTimePct != null)
    .sort((a, b) => a.doneOnTimePct! - b.doneOnTimePct!)[0];
  if (lateStaff && lateStaff.doneOnTimePct! < T.stepsTarget)
    out.push({
      id: `staff-${lateStaff.name}`,
      severity: lateStaff.doneOnTimePct! < 60 ? 'high' : 'medium',
      area: 'process',
      problem: `${lateStaff.name}: ${lateStaff.doneOnTimePct}% of steps on time`,
      evidence: `${lateStaff.done} steps done, ${lateStaff.avgDaysLate ?? 0} days late on average; ${lateStaff.overdueNow} overdue now.`,
      action: `Review ${lateStaff.name}'s workload and the due dates of their steps`,
      chart: {
        kind: 'bar',
        unit: '%',
        horizontal: true,
        target: T.stepsTarget,
        targetLabel: 'Target',
        points: pr.staff
          .filter((x) => x.done > 0 && x.doneOnTimePct != null)
          .map((x) => ({ label: x.name, value: x.doneOnTimePct!, bad: x.name === lateStaff.name })),
      },
    });

  const rank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
