import { sql, type SQL } from 'drizzle-orm';
import type { ManagementData } from '@gs/shared';
import { db } from '../../db/client';
import { queryRows } from '../../lib/listing';
import { periodDate } from '../../lib/shipmentDate';
import { LEDGER_DATE } from '../accounting/ledgerDate';

/**
 * Management page: one period's figures for managers, laid out like a logistics dashboard —
 * overview KPIs (shipments, on-time rate, revenue, cost, profit), routes (ports, modes,
 * countries), clients and the year's trends.
 *
 * Shipments count in the month of their clearance date (as Shipping Plans); money comes
 * from billed Monthly Ledger rows by their INV date (as the Monthly Ledger).
 */
export interface ManagementFilters {
  from: string;
  to: string;
  label: string;
  previous: { from: string; to: string; label: string };
  year: number;
  clientIds?: string[] | undefined;
  direction?: 'IMPORT' | 'EXPORT' | undefined;
  money: boolean;
}

/** On time: an import arrived by its ETA, an export left by its ETD; null without both dates. */
const ON_TIME = sql`(CASE WHEN s.direction = 'IMPORT'
    THEN CASE WHEN s.ata IS NOT NULL AND s.eta IS NOT NULL THEN s.ata <= s.eta END
    ELSE CASE WHEN s.atd IS NOT NULL AND s.etd IS NOT NULL THEN s.atd <= s.etd END END)`;
const ON_TIME_PCT = sql`round(100.0 * count(*) FILTER (WHERE ${ON_TIME})
    / nullif(count(*) FILTER (WHERE ${ON_TIME} IS NOT NULL), 0), 1)::float`;
const MODE = sql`(CASE WHEN s.transport_mode = 'AIR' THEN 'AIR'
    WHEN s.transport_mode IN ('ROAD', 'RAIL') THEN 'LAND'
    WHEN s.load_type = 'LCL' THEN 'LCL' ELSE 'FCL' END)`;
const BILLED = sql`(a.inv_revenue + a.dis_total + a.dn_total) > 0`;
const REVENUE = sql`(a.inv_revenue + a.dis_total + a.dn_total)`;
const COSTS = sql`(a.clear_fee + a.thc + a.commission + a.other_pay)`;

const ids = (list: string[]) =>
  sql.join(
    list.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** Shipments (alias s) of the filters in [from, to]. */
function shipWhere(f: ManagementFilters, from = f.from, to = f.to): SQL {
  const c = [sql`s.deleted_at IS NULL`, sql`${periodDate()} BETWEEN ${from}::date AND ${to}::date`];
  if (f.clientIds?.length) c.push(sql`s.client_id IN (${ids(f.clientIds)})`);
  if (f.direction) c.push(sql`s.direction = ${f.direction}`);
  return sql`WHERE ${sql.join(c, sql` AND `)}`;
}

/** Billed ledger rows (alias a, shipment s) of the filters in [from, to]. */
function ledgerFrom(f: ManagementFilters, from = f.from, to = f.to): SQL {
  const c = [BILLED, sql`${LEDGER_DATE} BETWEEN ${from}::date AND ${to}::date`];
  if (f.clientIds?.length) c.push(sql`a.client_id IN (${ids(f.clientIds)})`);
  if (f.direction) c.push(sql`s.direction = ${f.direction}`);
  return sql`FROM accounting_records a
    JOIN customs_declarations d ON d.id = a.declaration_id
    JOIN shipments s ON s.id = d.shipment_id
    WHERE ${sql.join(c, sql` AND `)}`;
}

const money = (f: ManagementFilters, v: string | null | undefined) =>
  f.money ? (v ?? '0.00') : null;

export async function management(f: ManagementFilters): Promise<ManagementData> {
  const [k] = await queryRows<{
    shipments: number;
    completed: number;
    onTimePct: number | null;
    measured: number;
  }>(
    db,
    sql`SELECT count(*)::int AS shipments,
               (count(*) FILTER (WHERE s.status = 'COMPLETED'))::int AS completed,
               ${ON_TIME_PCT} AS "onTimePct",
               (count(*) FILTER (WHERE ${ON_TIME} IS NOT NULL))::int AS measured
        FROM shipments s ${shipWhere(f)}`,
  );
  const [pk] = await queryRows<{ shipments: number; onTimePct: number | null }>(
    db,
    sql`SELECT count(*)::int AS shipments, ${ON_TIME_PCT} AS "onTimePct"
        FROM shipments s ${shipWhere(f, f.previous.from, f.previous.to)}`,
  );
  const [steps] = await queryRows<{ pct: number | null }>(
    db,
    sql`SELECT round(100.0 * count(*) FILTER (WHERE fu.completed_at <= fu.due_at)
                 / nullif(count(*), 0), 1)::float AS pct
        FROM follow_ups fu LEFT JOIN shipments s ON s.id = fu.shipment_id
        WHERE fu.deleted_at IS NULL AND fu.completed_at IS NOT NULL
          AND fu.completed_at::date BETWEEN ${f.from}::date AND ${f.to}::date
          ${f.clientIds?.length ? sql`AND s.client_id IN (${ids(f.clientIds)})` : sql``}
          ${f.direction ? sql`AND s.direction = ${f.direction}` : sql``}`,
  );
  const ledgerTotals = async (from: string, to: string) => {
    const [r] = await queryRows<{ revenue: string; costs: string; profit: string; n: number }>(
      db,
      sql`SELECT coalesce(sum(${REVENUE}), 0)::text AS revenue, coalesce(sum(${COSTS}), 0)::text AS costs,
                 coalesce(sum(a.net_profit), 0)::text AS profit, count(*)::int AS n
          ${ledgerFrom(f, from, to)}`,
    );
    return r!;
  };
  const cur = f.money ? await ledgerTotals(f.from, f.to) : null;
  const prev = f.money ? await ledgerTotals(f.previous.from, f.previous.to) : null;

  const byStatus = await queryRows<{ status: string; shipments: number }>(
    db,
    sql`SELECT s.status::text AS status, count(*)::int AS shipments
        FROM shipments s ${shipWhere(f)} GROUP BY 1 ORDER BY 2 DESC`,
  );

  // Modes: volume from shipments, money from the ledger.
  const modeCount = await queryRows<{ mode: string; shipments: number }>(
    db,
    sql`SELECT ${MODE} AS mode, count(*)::int AS shipments FROM shipments s ${shipWhere(f)} GROUP BY 1`,
  );
  const modeMoney = f.money
    ? await queryRows<{ mode: string; revenue: string; costs: string; profit: string }>(
        db,
        sql`SELECT ${MODE} AS mode, sum(${REVENUE})::text AS revenue, sum(${COSTS})::text AS costs,
                   sum(a.net_profit)::text AS profit ${ledgerFrom(f)} GROUP BY 1`,
      )
    : [];
  const byMode = ['FCL', 'LCL', 'AIR', 'LAND'].map((mode) => {
    const m = modeMoney.find((x) => x.mode === mode);
    return {
      mode,
      shipments: modeCount.find((x) => x.mode === mode)?.shipments ?? 0,
      ...(f.money
        ? { revenue: m?.revenue ?? '0.00', costs: m?.costs ?? '0.00', profit: m?.profit ?? '0.00' }
        : {}),
    };
  });

  // Ports: the clearance port.
  const portCount = await queryRows<{
    id: string;
    port: string;
    shipments: number;
    onTimePct: number | null;
  }>(
    db,
    sql`SELECT po.id, po.short_name AS port, count(*)::int AS shipments, ${ON_TIME_PCT} AS "onTimePct"
        FROM shipments s JOIN ports po ON po.id = s.clearance_port_id ${shipWhere(f)}
        GROUP BY po.id ORDER BY 3 DESC`,
  );
  const portMoney = f.money
    ? await queryRows<{ id: string; revenue: string; costs: string; profit: string }>(
        db,
        sql`SELECT coalesce(a.port_id, s.clearance_port_id) AS id, sum(${REVENUE})::text AS revenue,
                   sum(${COSTS})::text AS costs, sum(a.net_profit)::text AS profit
            ${ledgerFrom(f)} GROUP BY 1`,
      )
    : [];
  const byPort = portCount.map(({ id, ...p }) => {
    const m = portMoney.find((x) => x.id === id);
    return {
      ...p,
      ...(f.money
        ? { revenue: m?.revenue ?? '0.00', costs: m?.costs ?? '0.00', profit: m?.profit ?? '0.00' }
        : {}),
    };
  });

  // Clients.
  const clientCount = await queryRows<{
    id: string;
    code: string;
    name: string;
    shipments: number;
    completed: number;
    onTimePct: number | null;
  }>(
    db,
    sql`SELECT c.id, c.code, c.name, count(*)::int AS shipments,
               (count(*) FILTER (WHERE s.status = 'COMPLETED'))::int AS completed,
               ${ON_TIME_PCT} AS "onTimePct"
        FROM shipments s JOIN clients c ON c.id = s.client_id ${shipWhere(f)}
        GROUP BY c.id ORDER BY 4 DESC`,
  );
  const clientMoney = f.money
    ? await queryRows<{ id: string; revenue: string; costs: string; profit: string }>(
        db,
        sql`SELECT a.client_id AS id, sum(${REVENUE})::text AS revenue, sum(${COSTS})::text AS costs,
                   sum(a.net_profit)::text AS profit ${ledgerFrom(f)} GROUP BY 1`,
      )
    : [];
  const byClient = clientCount
    .map(({ id, ...c }) => {
      const m = clientMoney.find((x) => x.id === id);
      const revenue = Number(m?.revenue ?? 0);
      return {
        ...c,
        marginPct:
          f.money && revenue ? Math.round((Number(m!.profit) / revenue) * 1000) / 10 : null,
        ...(f.money
          ? {
              revenue: m?.revenue ?? '0.00',
              costs: m?.costs ?? '0.00',
              profit: m?.profit ?? '0.00',
            }
          : {}),
      };
    })
    .sort((a, b) =>
      f.money ? Number(b.profit ?? 0) - Number(a.profit ?? 0) : b.shipments - a.shipments,
    );

  // The clearance chain: where the days go, step by step (see process()).
  const processData = await process(f);

  // The year month by month.
  const yFrom = `${f.year}-01-01`;
  const yTo = `${f.year}-12-31`;
  const volume = await queryRows<{ month: string; shipments: number; onTimePct: number | null }>(
    db,
    sql`SELECT to_char(${periodDate()}, 'YYYY-MM') AS month, count(*)::int AS shipments,
               ${ON_TIME_PCT} AS "onTimePct"
        FROM shipments s ${shipWhere(f, yFrom, yTo)} GROUP BY 1`,
  );
  const moneyMonths = f.money
    ? await queryRows<{
        month: string;
        revenue: string;
        profit: string;
        brokerFee: string;
        thc: string;
        commission: string;
        other: string;
      }>(
        db,
        sql`SELECT to_char(${LEDGER_DATE}, 'YYYY-MM') AS month, sum(${REVENUE})::text AS revenue,
                   sum(a.net_profit)::text AS profit, sum(a.clear_fee)::text AS "brokerFee",
                   sum(a.thc)::text AS thc, sum(a.commission)::text AS commission,
                   sum(a.other_pay)::text AS other
            ${ledgerFrom(f, yFrom, yTo)} GROUP BY 1`,
      )
    : [];
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const month = `${f.year}-${String(i + 1).padStart(2, '0')}`;
    const v = volume.find((x) => x.month === month);
    const m = moneyMonths.find((x) => x.month === month);
    return {
      month,
      shipments: v?.shipments ?? 0,
      onTimePct: v?.onTimePct ?? null,
      brokerFee: money(f, m?.brokerFee),
      thc: money(f, m?.thc),
      commission: money(f, m?.commission),
      other: money(f, m?.other),
      revenue: money(f, m?.revenue),
      profit: money(f, m?.profit),
    };
  });

  const revenue = cur ? Number(cur.revenue) : 0;
  return {
    period: { from: f.from, to: f.to, label: f.label },
    previous: f.previous,
    money: f.money,
    kpis: {
      shipments: k!.shipments,
      prevShipments: pk!.shipments,
      completed: k!.completed,
      onTimePct: k!.onTimePct,
      prevOnTimePct: pk!.onTimePct,
      measured: k!.measured,
      stepsOnTimePct: steps?.pct ?? null,
      revenue: cur?.revenue ?? null,
      prevRevenue: prev?.revenue ?? null,
      costs: cur?.costs ?? null,
      profit: cur?.profit ?? null,
      prevProfit: prev?.profit ?? null,
      marginPct: cur && revenue ? Math.round((Number(cur.profit) / revenue) * 1000) / 10 : null,
      avgRevenue: cur && cur.n ? (revenue / cur.n).toFixed(2) : null,
    },
    byStatus,
    byMode,
    byPort,
    byClient,
    process: processData,
    monthly,
  };
}

/** Follow-up steps that are about preparing the clearance documents. */
const DOC_STEPS = [
  'DOCUMENT_CHECK',
  'NSW_PERMIT_SUBMITTED',
  'CUSTOMER_SIGNING_DONE',
  'PERMIT_APPROVED',
  'PERMIT_READY',
  'FINAL_INV_PL',
  'EXPORT_DECL_RELEASED',
  'SI_SUBMITTED',
  'VGM_SUBMITTED',
  'DO_COLLECTED',
];

/**
 * The clearance chain for the period's shipments, step by step, against the milestone rules'
 * targets: documents received ≥ 3 days before ETA (NSW permit is due ETA − 3), permit approved
 * ≥ 1 day before ETA, cleared ≤ 1 day after ATA, delivered to the factory ≤ 2 days after
 * clearance; exports declared ≥ 1 day before ETD. Each step counts only the shipments with both
 * dates recorded, and says how many that is. Then each staff member's follow-up steps due in
 * the period: done by the due date or late, open and overdue, and the document steps alone.
 */
async function process(f: ManagementFilters): Promise<ManagementData['process']> {
  const where = shipWhere(f);
  const [r] = await queryRows<Record<string, number | null>>(
    db,
    sql`
    WITH x AS (
      SELECT s.direction, s.eta, s.ata, s.etd, s.arrive_fty, s.received_document_date AS docs,
             s.permit_date AS permit, c.dd AS cleared
      FROM shipments s
      LEFT JOIN LATERAL (SELECT min(d.declare_date) AS dd FROM customs_declarations d
                         WHERE d.shipment_id = s.id) c ON true
      ${where}
    )
    SELECT
      count(*) FILTER (WHERE direction = 'IMPORT')::int AS imports,
      count(*) FILTER (WHERE direction = 'EXPORT')::int AS exports,
      count(*) FILTER (WHERE direction = 'IMPORT' AND docs IS NOT NULL AND eta IS NOT NULL)::int AS docs_n,
      round(avg(eta - docs) FILTER (WHERE direction = 'IMPORT'), 1)::float AS docs_avg,
      count(*) FILTER (WHERE direction = 'IMPORT' AND eta - docs >= 3)::int AS docs_ok,
      count(*) FILTER (WHERE direction = 'IMPORT' AND permit IS NOT NULL AND eta IS NOT NULL)::int AS permit_n,
      round(avg(eta - permit) FILTER (WHERE direction = 'IMPORT'), 1)::float AS permit_avg,
      count(*) FILTER (WHERE direction = 'IMPORT' AND eta - permit >= 1)::int AS permit_ok,
      count(*) FILTER (WHERE direction = 'IMPORT' AND cleared IS NOT NULL AND ata IS NOT NULL)::int AS clear_n,
      round(avg(cleared - ata) FILTER (WHERE direction = 'IMPORT'), 1)::float AS clear_avg,
      count(*) FILTER (WHERE direction = 'IMPORT' AND cleared - ata <= 1)::int AS clear_ok,
      count(*) FILTER (WHERE direction = 'IMPORT' AND arrive_fty IS NOT NULL AND cleared IS NOT NULL)::int AS deliv_n,
      round(avg(arrive_fty - cleared) FILTER (WHERE direction = 'IMPORT'), 1)::float AS deliv_avg,
      count(*) FILTER (WHERE direction = 'IMPORT' AND arrive_fty - cleared <= 2)::int AS deliv_ok,
      count(*) FILTER (WHERE direction = 'EXPORT' AND cleared IS NOT NULL AND etd IS NOT NULL)::int AS exp_n,
      round(avg(etd - cleared) FILTER (WHERE direction = 'EXPORT'), 1)::float AS exp_avg,
      count(*) FILTER (WHERE direction = 'EXPORT' AND etd - cleared >= 1)::int AS exp_ok
    FROM x`,
  );
  const v = (k: string) => Number(r?.[k] ?? 0);
  const stage = (
    key: ManagementData['process']['stages'][number]['key'],
    label: string,
    total: number,
    prefix: string,
    target: string,
  ) => {
    const measured = v(`${prefix}_n`);
    return {
      key,
      label,
      total,
      measured,
      avgDays: measured ? (r?.[`${prefix}_avg`] ?? null) : null,
      onTimePct: measured ? Math.round((v(`${prefix}_ok`) / measured) * 1000) / 10 : null,
      target,
    };
  };
  const stages = [
    stage('docs', 'Documents received', v('imports'), 'docs', '≥ 3 days before ETA'),
    stage('permit', 'Permit approved', v('imports'), 'permit', '≥ 1 day before ETA'),
    stage('clearance', 'Customs cleared', v('imports'), 'clear', '≤ 1 day after arrival'),
    stage('delivery', 'Delivered to factory', v('imports'), 'deliv', '≤ 2 days after clearance'),
    stage('exportDecl', 'Export declared', v('exports'), 'exp', '≥ 1 day before ETD'),
  ].filter((st) => st.total > 0);

  // Staff: follow-up steps due in the period, by who did them (else who has them).
  const c = [
    sql`fu.deleted_at IS NULL`,
    sql`(fu.due_at AT TIME ZONE 'Asia/Phnom_Penh')::date BETWEEN ${f.from}::date AND ${f.to}::date`,
  ];
  if (f.clientIds?.length) c.push(sql`s.client_id IN (${ids(f.clientIds)})`);
  if (f.direction) c.push(sql`s.direction = ${f.direction}`);
  const isDoc = sql`mr.code IN (${sql.join(
    DOC_STEPS.map((x) => sql`${x}`),
    sql`, `,
  )})`;
  const onTime = sql`fu.completed_at <= fu.due_at`;
  const rows = await queryRows<{
    name: string | null;
    steps: number;
    done: number;
    doneOnTimePct: number | null;
    avgDaysLate: number | null;
    overdueNow: number;
    docSteps: number;
    docOnTimePct: number | null;
  }>(
    db,
    sql`
    SELECT u.full_name AS name, count(*)::int AS steps,
           count(fu.completed_at)::int AS done,
           round(100.0 * count(*) FILTER (WHERE ${onTime}) / nullif(count(fu.completed_at), 0), 1)::float AS "doneOnTimePct",
           round(avg(greatest(extract(epoch FROM fu.completed_at - fu.due_at) / 86400, 0))
                 FILTER (WHERE fu.completed_at IS NOT NULL)::numeric, 1)::float AS "avgDaysLate",
           (count(*) FILTER (WHERE fu.status <> 'DONE' AND fu.due_at < now()))::int AS "overdueNow",
           (count(*) FILTER (WHERE ${isDoc}))::int AS "docSteps",
           round(100.0 * count(*) FILTER (WHERE ${isDoc} AND ${onTime})
                 / nullif(count(*) FILTER (WHERE ${isDoc} AND fu.completed_at IS NOT NULL), 0), 1)::float AS "docOnTimePct"
    FROM follow_ups fu
    LEFT JOIN shipments s ON s.id = fu.shipment_id
    LEFT JOIN milestone_rules mr ON mr.id = fu.milestone_rule_id
    LEFT JOIN users u ON u.id = coalesce(fu.completed_by_id, fu.assignee_id)
    WHERE ${sql.join(c, sql` AND `)}
    GROUP BY u.id, u.full_name
    ORDER BY 2 DESC`,
  );
  const none = rows.find((x) => x.name === null);
  return {
    stages,
    staff: rows.filter((x) => x.name !== null) as ManagementData['process']['staff'],
    unassigned: { steps: none?.steps ?? 0, overdueNow: none?.overdueNow ?? 0 },
  };
}
