/* eslint-disable no-console -- CLI script: progress goes to the terminal */
/**
 * Sample data for Drivers (trucks, drivers, trips and payments), added on top of the data
 * already in the database. Nothing else is touched or wiped.
 *
 *   pnpm --filter @gs/api db:sample:drivers            add the sample
 *   pnpm --filter @gs/api db:sample:drivers --remove   take it out again
 *
 * Every sample truck, driver and payment has SAMPLE in its note, so --remove finds them.
 * Trips: export containers that left (ETD) from June to yesterday get a sample driver, truck
 * and trip cost; upcoming ones stay unassigned, so the Assign tab has work to show.
 */
import { sql } from 'drizzle-orm';
import { db, pool } from '../client';
import { isProd } from '../../config/env';

const MARK = 'SAMPLE DATA';
const PP = 'Asia/Phnom_Penh';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: PP }).format(new Date());
const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const VEHICLES = [
  {
    plateNo: 'PP 3E-4518',
    kind: 'TRUCK',
    makeModel: 'HINO 700 prime mover',
    owner: 'Sokha Transport',
    capacity: "40' HC",
    registrationExpiry: addDays(today, 240),
    insuranceExpiry: addDays(today, 18), // due soon
    inspectionExpiry: addDays(today, 120),
  },
  {
    plateNo: 'PP 3F-2207',
    kind: 'TRUCK',
    makeModel: 'ISUZU GIGA',
    owner: 'Sokha Transport',
    capacity: "40' HC",
    registrationExpiry: addDays(today, 300),
    insuranceExpiry: addDays(today, 160),
    inspectionExpiry: addDays(today, -6), // expired
  },
  {
    plateNo: 'KD 3B-1180',
    kind: 'TRUCK',
    makeModel: 'SINOTRUK HOWO',
    owner: 'Rithy Logistics',
    capacity: "20' / 40'",
    registrationExpiry: addDays(today, 410),
    insuranceExpiry: addDays(today, 200),
    inspectionExpiry: addDays(today, 75),
  },
  {
    plateNo: 'PP 3A-9931',
    kind: 'TRAILER',
    makeModel: "40' skeletal trailer",
    owner: 'Grateful Solutions',
    capacity: "40'",
    registrationExpiry: addDays(today, 150),
    insuranceExpiry: addDays(today, 150),
    inspectionExpiry: addDays(today, 25),
  },
  {
    plateNo: 'PP 2AB-6620',
    kind: 'VAN',
    makeModel: 'TOYOTA HIACE',
    owner: 'Grateful Solutions',
    capacity: '12 seats / documents',
    registrationExpiry: addDays(today, 500),
    insuranceExpiry: addDays(today, 90),
    inspectionExpiry: addDays(today, 180),
  },
  {
    plateNo: 'PP 3C-0457',
    kind: 'TRUCK',
    makeModel: 'HYUNDAI XCIENT',
    owner: 'Rithy Logistics',
    capacity: "40' HC",
    registrationExpiry: addDays(today, 60),
    insuranceExpiry: addDays(today, 60),
    inspectionExpiry: addDays(today, 60),
    status: 'INACTIVE',
    extra: 'In the workshop (gearbox).',
  },
];

const DRIVERS = [
  {
    fullName: 'Sok Dara',
    phone: '012 345 678',
    phone2: '097 765 4321',
    licenceClass: 'E',
    licenceDays: 600,
    company: 'Sokha Transport',
    plate: 'PP 3E-4518',
  },
  {
    fullName: 'Chan Vuthy',
    phone: '011 223 344',
    licenceClass: 'E',
    licenceDays: 21, // licence due soon
    company: 'Sokha Transport',
    plate: 'PP 3F-2207',
  },
  {
    fullName: 'Meas Rithy',
    phone: '015 908 112',
    licenceClass: 'C',
    licenceDays: 380,
    company: 'Rithy Logistics',
    plate: 'KD 3B-1180',
  },
  {
    fullName: 'Kim Sopheap',
    phone: '092 456 780',
    licenceClass: 'E',
    licenceDays: 900,
    company: null,
    plate: 'PP 3A-9931',
  },
  {
    fullName: 'Heng Bunthoeun',
    phone: '070 333 019',
    licenceClass: 'C',
    licenceDays: -12, // licence expired
    company: 'Rithy Logistics',
    plate: 'KD 3B-1180',
  },
  {
    fullName: 'Ly Sambath',
    phone: '016 887 245',
    licenceClass: 'B',
    licenceDays: 720,
    company: null,
    plate: 'PP 2AB-6620',
  },
  {
    fullName: 'Nhem Chanthou',
    phone: '089 120 556',
    licenceClass: 'E',
    licenceDays: 200,
    company: 'Sokha Transport',
    plate: null,
    status: 'INACTIVE',
    extra: 'Left in September.',
  },
];

/** Trip cost by container size, plus a little for the longer runs. */
const COST: Record<string, number> = { '20GP': 90, '40GP': 120, '40HQ': 130 };

async function remove() {
  await db.transaction(async (tx) => {
    const ids = sql`(SELECT id FROM drivers WHERE note LIKE ${`%${MARK}%`})`;
    const vids = sql`(SELECT id FROM vehicles WHERE note LIKE ${`%${MARK}%`})`;
    // Trips: take the sample driver / truck off, and the Truck by / phone / no. they filled in.
    await tx.execute(sql`
      UPDATE container_seal_plans sp SET
        truck_by = CASE WHEN sp.truck_by IN (SELECT coalesce(company, full_name) FROM drivers WHERE id IN ${ids}) THEN NULL ELSE sp.truck_by END,
        driver_phone = CASE WHEN sp.driver_phone IN (SELECT phone FROM drivers WHERE id IN ${ids}) THEN NULL ELSE sp.driver_phone END,
        truck_no = CASE WHEN sp.truck_no IN (SELECT plate_no FROM vehicles WHERE id IN ${vids}) THEN NULL ELSE sp.truck_no END,
        driver_id = CASE WHEN sp.driver_id IN ${ids} THEN NULL ELSE sp.driver_id END,
        vehicle_id = CASE WHEN sp.vehicle_id IN ${vids} THEN NULL ELSE sp.vehicle_id END,
        trip_cost = CASE WHEN sp.driver_id IN ${ids} THEN NULL ELSE sp.trip_cost END
      WHERE sp.driver_id IN ${ids} OR sp.vehicle_id IN ${vids}`);
    // Seal plan rows that only existed for a sample trip (nothing else typed on them).
    const gone = await tx.execute(sql`
      DELETE FROM container_seal_plans WHERE shipment_id IS NOT NULL AND client_id IS NULL
        AND booking_no IS NULL AND port_id IS NULL AND vessel_name IS NULL AND etd IS NULL
        AND size IS NULL AND liner_seal IS NULL AND customs_seal IS NULL AND carrier IS NULL
        AND destination IS NULL AND tare_weight_kg IS NULL AND truck_by IS NULL
        AND driver_phone IS NULL AND truck_no IS NULL AND deliver_to IS NULL
        AND loading_date IS NULL AND depot IS NULL AND other IS NULL
        AND seal_verified_at IS NULL AND driver_id IS NULL AND vehicle_id IS NULL
        AND trip_cost IS NULL`);
    const p = await tx.execute(sql`DELETE FROM driver_payments WHERE note LIKE ${`%${MARK}%`}`);
    const d = await tx.execute(sql`DELETE FROM drivers WHERE note LIKE ${`%${MARK}%`}`);
    const v = await tx.execute(sql`DELETE FROM vehicles WHERE note LIKE ${`%${MARK}%`}`);
    console.log(
      `Removed: ${d.rowCount} drivers, ${v.rowCount} trucks, ${p.rowCount} payments, ${gone.rowCount} empty seal plan rows.`,
    );
  });
}

async function add() {
  const [{ n }] = (
    await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM drivers WHERE note LIKE ${`%${MARK}%`}`,
    )
  ).rows as [{ n: string }];
  if (Number(n)) {
    console.log('The sample is already in. Run with --remove first to add it again.');
    return;
  }
  await db.transaction(async (tx) => {
    const plateId = new Map<string, string>();
    for (const v of VEHICLES) {
      const r = await tx.execute<{ id: string }>(sql`
        INSERT INTO vehicles (plate_no, kind, make_model, owner, capacity, registration_expiry,
                              insurance_expiry, inspection_expiry, status, note)
        VALUES (${v.plateNo}, ${v.kind}, ${v.makeModel}, ${v.owner}, ${v.capacity},
                ${v.registrationExpiry}, ${v.insuranceExpiry}, ${v.inspectionExpiry},
                ${v.status ?? 'ACTIVE'}, ${[v.extra, MARK].filter(Boolean).join(' · ')})
        RETURNING id`);
      plateId.set(v.plateNo, r.rows[0]!.id);
    }
    const driverRows: { id: string; d: (typeof DRIVERS)[number] }[] = [];
    for (const [i, d] of DRIVERS.entries()) {
      const r = await tx.execute<{ id: string }>(sql`
        INSERT INTO drivers (full_name, phone, phone2, id_card_no, licence_no, licence_class,
                             licence_expiry, company, default_vehicle_id, status, note)
        VALUES (${d.fullName}, ${d.phone}, ${d.phone2 ?? null}, ${`0${10234567 + i * 7919}`},
                ${`KH-${d.licenceClass}-${String(204511 + i * 3137).padStart(7, '0')}`},
                ${d.licenceClass}, ${addDays(today, d.licenceDays)}, ${d.company},
                ${d.plate ? plateId.get(d.plate)! : null}, ${d.status ?? 'ACTIVE'},
                ${[d.extra, MARK].filter(Boolean).join(' · ')})
        RETURNING id`);
      driverRows.push({ id: r.rows[0]!.id, d });
    }

    // Trips: export containers that left from June up to yesterday, shared out in turn among
    // the active truck drivers (the van driver does document runs, not containers).
    const truckers = driverRows.filter(
      (x) => (x.d.status ?? 'ACTIVE') === 'ACTIVE' && x.d.plate !== 'PP 2AB-6620',
    );
    const containers = (
      await tx.execute<{ shipmentId: string; containerNo: string; size: string | null }>(sql`
        SELECT c.shipment_id AS "shipmentId", c.container_no AS "containerNo", c.size::text AS size
        FROM containers c JOIN shipments s ON s.id = c.shipment_id AND s.deleted_at IS NULL
        LEFT JOIN container_seal_plans sp ON sp.shipment_id = c.shipment_id AND sp.container_no = c.container_no
        WHERE s.direction = 'EXPORT' AND s.etd >= '2026-06-01' AND s.etd < ${today}
          AND c.container_no IS NOT NULL AND sp.driver_id IS NULL
        ORDER BY s.etd, c.container_no`)
    ).rows;
    const owed = new Map<string, { cost: number; last: string }>();
    for (const [i, c] of containers.entries()) {
      const t = truckers[i % truckers.length]!;
      const cost = (COST[c.size ?? ''] ?? 110) + (i % 3) * 10;
      const plate = t.d.plate!;
      await tx.execute(sql`
        INSERT INTO container_seal_plans (shipment_id, container_no)
        VALUES (${c.shipmentId}, ${c.containerNo})
        ON CONFLICT (shipment_id, container_no) DO NOTHING`);
      await tx.execute(sql`
        UPDATE container_seal_plans SET driver_id = ${t.id}, vehicle_id = ${plateId.get(plate)!},
          trip_cost = ${cost}, truck_by = coalesce(truck_by, ${t.d.company ?? t.d.fullName}),
          driver_phone = coalesce(driver_phone, ${t.d.phone}),
          truck_no = coalesce(truck_no, ${plate})
        WHERE shipment_id = ${c.shipmentId} AND container_no = ${c.containerNo}`);
      const o = owed.get(t.id) ?? { cost: 0, last: '' };
      owed.set(t.id, { cost: o.cost + cost, last: today });
    }

    // Payments: each driver has been paid most of what their trips cost, in two or three
    // parts; the rest is still owed (shown as the balance).
    const methods = ['CASH', 'ABA', 'WING', 'BANK'];
    let payments = 0;
    for (const [i, t] of truckers.entries()) {
      const total = owed.get(t.id)?.cost ?? 0;
      if (!total) continue;
      const paid = Math.round(total * (0.55 + (i % 3) * 0.15));
      const parts = [Math.round(paid * 0.5), Math.round(paid * 0.3)];
      parts.push(paid - parts[0]! - parts[1]!);
      for (const [k, amount] of parts.entries()) {
        if (amount <= 0) continue;
        const method = methods[(i + k) % methods.length]!;
        await tx.execute(sql`
          INSERT INTO driver_payments (driver_id, paid_on, amount, method, reference, note)
          VALUES (${t.id}, ${addDays(today, -(70 - k * 30) + i)}, ${amount}, ${method},
                  ${method === 'CASH' ? null : `${method}-${26100 + i * 37 + k}`},
                  ${`Trips settlement part ${k + 1} · ${MARK}`})`);
        payments++;
      }
    }
    console.log(
      `Added: ${VEHICLES.length} trucks, ${DRIVERS.length} drivers, ${containers.length} trips, ${payments} payments.`,
    );
  });
}

(async () => {
  if (isProd && !process.argv.includes('--force'))
    throw new Error('Refusing to add sample data with NODE_ENV=production.');
  await (process.argv.includes('--remove') ? remove() : add());
  await pool.end();
})().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
