import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  emptyShipment,
  estimateTotals,
  fmtMoney,
  overweightLine,
  priceForShipment,
  quotationInputSchema,
  QUOTE_WORDING,
  quoteSubject,
  RATE_BASES,
  rateSheetCells,
  ratesForClient,
  ratesForFactory,
  shipmentWarnings,
  suggestTruck,
  TRUCK_BASES,
  type DiscountType,
  type EstimateMeta,
  type QuotationDetail,
  type QuotationKind,
  type QuotationService,
  type QuotationTemplate,
  type QuoteShipment,
  type RateBasis,
} from '@gs/shared';
import {
  useApiMutation,
  useFactories,
  useQuotationRates,
  useQuotationServices,
  useQuotationTemplates,
} from '../../features/admin';
import { useLookups } from '../../features/hooks';
import { BackLink } from '../../components/BackLink';
import { ErrorBanner } from '../../components/ui';
import { NumberInput } from '../../components/NumberInput';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { QuotationSheet } from './QuotationSheet';
import { discountLabel, sheetSection, type SheetModel } from './sheet';
import w from './QuotationWizard.module.css';

type Cells = Record<string, string>;
interface DraftLine {
  included: boolean;
  cells: Cells;
  /** As priced from Setup › Rates (a changed price needs a reason). */
  original: Cells;
  meta: EstimateMeta | null;
}
interface DraftSection {
  template: QuotationTemplate;
  lines: DraftLine[];
}
interface Term {
  on: boolean;
  en: string;
  zh: string;
}

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date());
const STEPS = [
  [1, 'Client'],
  [2, 'Services'],
  [3, 'Shipment'],
  [4, 'Charges'],
  [5, 'Terms'],
  [6, 'Preview'],
] as const;
const numCols = (t: QuotationTemplate) => t.columns.filter((c) => c.type === 'num');
const remarkKey = (t: QuotationTemplate) =>
  t.columns.find((c) => c.type === 'remark')?.key ?? 'remark';
/** A rate sheet line whose prices differ from Setup › Rates. */
const changedCells = (t: QuotationTemplate, l: DraftLine) =>
  numCols(t).some((c) => (l.cells[c.key] ?? '').trim() !== (l.original[c.key] ?? '').trim());
const changedMeta = (l: DraftLine) => !!l.meta && l.meta.unitPrice !== l.meta.original;

/**
 * New quotation, step by step ("GS Quotation – Create Quotation preview"): who it is for, which
 * services (ports), the shipment (estimates), the charges from Setup › Rates, the terms, and the
 * document exactly as the client receives it. Nothing is saved until "Save as draft".
 */
export function QuotationWizardPage() {
  const templates = useQuotationTemplates();
  const charges = useQuotationServices();
  const rates = useQuotationRates();
  const lookups = useLookups();
  if (templates.isLoading || charges.isLoading || rates.isLoading || lookups.isLoading)
    return (
      <section className="view active">
        <div className="card">Loading…</div>
      </section>
    );
  const error = templates.error ?? charges.error ?? rates.error ?? lookups.error;
  if (error)
    return (
      <section className="view active">
        <ErrorBanner error={error} />
      </section>
    );
  return (
    <Wizard
      templates={templates.data ?? []}
      charges={charges.data ?? []}
      rates={rates.data ?? []}
      clients={lookups.data?.clients ?? []}
    />
  );
}

function Wizard({
  templates,
  charges,
  rates,
  clients,
}: {
  templates: QuotationTemplate[];
  charges: QuotationService[];
  rates: NonNullable<ReturnType<typeof useQuotationRates>['data']>;
  clients: { id: string; code: string; name: string; legalName: string | null; status: string }[];
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const [step, setStep] = useState(1);
  const [maxReached, setMaxReached] = useState(1);
  const [errors, setErrors] = useState<string[]>([]);
  const presetClient = clients.find((c) => c.id === params.get('clientId'));
  const [clientId, setClientId] = useState(presetClient?.id ?? '');
  const [toName, setToName] = useState(presetClient?.legalName ?? presetClient?.name ?? '');
  const [attn, setAttn] = useState('');
  const [kind, setKind] = useState<QuotationKind>('RATE_SHEET');
  const [lanes, setLanes] = useState<string[]>(() =>
    templates.some((t) => t.key === params.get('template')) ? [params.get('template')!] : [],
  );
  const [ship, setShip] = useState<QuoteShipment>(emptyShipment);
  // Estimates: the factory the goods are trucked to ('' = the client's own factory).
  const [truckTo, setTruckTo] = useState('');
  const factories = useFactories().data ?? [];
  const factoryName = (id: string | null) =>
    id ? factories.find((x) => x.id === id)?.name : undefined;
  const [sections, setSections] = useState<DraftSection[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pricedKey, setPricedKey] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<DiscountType>('NONE');
  const [discountValue, setDiscountValue] = useState('');
  const [vatRate, setVatRate] = useState(0);
  const [issue, setIssue] = useState(today);
  const [validFrom, setValidFrom] = useState(today);
  const [ufn, setUfn] = useState(true);
  const [validTo, setValidTo] = useState('');
  const [taxExempt, setTaxExempt] = useState(true);
  const [subject, setSubject] = useState('');
  const [subjectEdited, setSubjectEdited] = useState(false);
  const [terms, setTerms] = useState<Term[]>([]);
  const [termsKey, setTermsKey] = useState<string | null>(null);
  const [newTerm, setNewTerm] = useState('');
  const [notes, setNotes] = useState('');
  const [payDays, setPayDays] = useState(String(QUOTE_WORDING.defaultPaymentTermDays));
  const [penalty, setPenalty] = useState<string>(QUOTE_WORDING.defaultLatePenaltyPctPerDay);

  const est = kind === 'ESTIMATE';
  const client = clients.find((c) => c.id === clientId);
  const laneOf = (k: string) => templates.find((t) => t.key === k);
  const chosen = lanes.map(laneOf).filter((t): t is QuotationTemplate => !!t);
  const clientCodeOf = (id: string | null) => (id ? clients.find((c) => c.id === id)?.code : null);
  const chargeOf = (id: string) => charges.find((c) => c.id === id);
  const visibleSteps = STEPS.filter(([n]) => n !== 3 || est);
  const autoSubject = quoteSubject(chosen, kind, taxExempt);
  const shownSubject = subjectEdited ? subject : autoSubject;

  /** Prices the chosen services from Setup › Rates (again when what they depend on changes). */
  const price = () => {
    const out: DraftSection[] = [];
    const warn: string[] = [];
    const overweight = charges.find((c) => c.code === 'OVERWEIGHT') ?? null;
    for (const t of chosen) {
      const lines: DraftLine[] = [];
      const forClient = ratesForClient(
        rates.filter((r) => r.templateKey === t.key),
        clientId || null,
      );
      // A rate sheet lists every factory's trucking; an estimate charges the one trucked to.
      const own = est
        ? ratesForFactory(
            forClient,
            truckTo || null,
            factories.filter((x) => x.clientId === clientId).map((x) => x.id),
          )
        : forClient;
      for (const r of own) {
        const ch = chargeOf(r.chargeId);
        if (!ch) continue;
        const code = clientCodeOf(r.clientId);
        if (!est) {
          const cells = {
            ...rateSheetCells(t.columns, r, ch, code, factoryName(r.factoryId)),
            descZh: ch.nameZh ?? '',
            no: r.label,
          };
          lines.push({ included: true, cells, original: { ...cells }, meta: null });
        } else {
          if (r.optional && !ship.optional.includes(r.id)) continue;
          for (const l of priceForShipment(r, ch, t.mode, ship, factoryName(r.factoryId) ?? code)) {
            const cells = {
              desc: l.description,
              descZh: l.descriptionZh,
              remark: l.remark,
              no: l.label,
            };
            lines.push({ included: true, cells, original: { ...cells }, meta: l.meta });
          }
        }
      }
      if (est && t.mode === 'SEA') {
        const o = overweightLine(ship, overweight);
        if (o)
          lines.push({
            included: true,
            cells: { desc: o.description, descZh: o.descriptionZh, remark: o.remark, no: o.label },
            original: {},
            meta: o.meta,
          });
      }
      if (est) warn.push(...shipmentWarnings(t.title, t.mode, ship, lines.length));
      else if (!lines.length) warn.push(`${t.title}: no rates yet. Add them in Setup › Rates.`);
      out.push({ template: t, lines });
    }
    if (out.some((s) => s.lines.some((l) => l.meta?.tba)))
      warn.push('Some charges are TBA. They print as TBA and are not included in the total.');
    setSections(out);
    setWarnings(warn);
  };
  const inputsKey = JSON.stringify([kind, lanes, clientId, ship, truckTo, factories.length]);

  const validate = (n: number): string[] => {
    const e: string[] = [];
    if (n === 1 && toName.trim().length < 2)
      e.push('Choose a client, or type who the quotation is for.');
    if (n === 2 && !lanes.length) e.push('Choose a service.');
    if (n === 3) {
      if (ship.c20 + ship.c40 === 0 && !(ship.cbm! > 0) && !(ship.kg! > 0))
        e.push('Enter containers, or the CBM and weight of the cargo.');
      if (ship.c20 > 0 && ship.w20 == null) e.push("Enter the weight per 20' container.");
      if (ship.c40 > 0 && ship.w40 == null) e.push("Enter the weight per 40' container.");
    }
    if (n === 4 || n === 6) {
      if (!sections.some((s) => s.lines.some((l) => l.included)))
        e.push('There are no charges on this quotation.');
      for (const s of sections)
        for (const l of s.lines.filter((x) => x.included))
          if (
            (changedMeta(l) || (!est && changedCells(s.template, l))) &&
            !(l.cells.reason ?? '').trim()
          )
            e.push(`Give a reason for the changed price on "${l.cells.desc}".`);
    }
    if ((n === 5 || n === 6) && !ufn && (!validTo || validTo < validFrom))
      e.push('Valid-to date must be on or after the valid-from date.');
    return e;
  };

  const enter = (n: number) => {
    if (n >= 4 && pricedKey !== inputsKey) {
      price();
      setPricedKey(inputsKey);
    }
    const lk = lanes.join(',');
    if (n >= 5 && termsKey !== lk) {
      const seen = new Set<string>();
      setTerms(
        chosen
          .flatMap((t) => t.terms)
          .filter((t) => !seen.has(t.en) && !!seen.add(t.en))
          .map((t) => ({ on: true, en: t.en, zh: t.zh })),
      );
      setTermsKey(lk);
    }
    setStep(n);
    setMaxReached((m) => Math.max(m, n));
    setErrors([]);
  };
  const next = () => {
    const e = validate(step);
    setErrors(e);
    if (e.length) return;
    const i = visibleSteps.findIndex(([n]) => n === step);
    enter(visibleSteps[i + 1]![0]);
  };
  const back = () => {
    const i = visibleSteps.findIndex(([n]) => n === step);
    enter(visibleSteps[i - 1]![0]);
  };

  const included = sections.flatMap((s) =>
    s.lines.filter((l) => l.included).map((l) => ({ s, l })),
  );
  const discount = Number(discountValue) || 0;
  const totals = est
    ? estimateTotals(
        included.map(({ l }) => l.meta!).filter(Boolean),
        discountType,
        discount,
        vatRate,
      )
    : null;

  const body = () => ({
    templateKey: lanes[0] ?? '',
    sections: lanes,
    kind,
    clientId: clientId || null,
    toName,
    attn: attn || null,
    quoteDate: issue,
    paymentTermDays: payDays || null,
    latePenaltyPctPerDay: penalty || null,
    validFrom,
    untilFurtherNotice: ufn,
    validTo: ufn ? null : validTo,
    subject: shownSubject || null,
    notes: notes || null,
    lines: included.map(({ l }) => l.cells),
    lineSections: included.map(({ s }) => s.template.key),
    lineMeta: included.map(({ l }) =>
      l.meta ? { ...l.meta, reason: l.cells.reason ?? '' } : null,
    ),
    terms: terms.filter((t) => t.on).map(({ en, zh }) => ({ en, zh })),
    shipment: est ? ship : null,
    discountType: est ? discountType : 'NONE',
    discountValue: est ? discount : 0,
    vatRate: est ? vatRate : 0,
    charges: [],
  });
  const save = useApiMutation(
    () => api<QuotationDetail>('/quotations', { method: 'POST', json: body() }),
    [['quotations']],
  );
  const onSave = async () => {
    const e = validate(6);
    const check = quotationInputSchema.safeParse(body());
    if (!check.success) e.push(...check.error.issues.map((i) => i.message));
    setErrors(e);
    if (e.length) return;
    const q = await save.mutateAsync(undefined);
    toast(`Saved as draft ${q.quoteNo}.`);
    navigate(`/quotations/${q.id}`, { replace: true });
  };

  const model: SheetModel = {
    kind,
    number: null,
    status: null,
    date: issue,
    to: toName,
    attn: attn || null,
    subject: shownSubject,
    sections: sections.map((s) =>
      sheetSection(
        s.template,
        s.lines.filter((l) => l.included).map((l) => ({ cells: l.cells, meta: l.meta })),
      ),
    ),
    totals,
    discountLabel: discountLabel(discountType, discount),
    vatRate: est ? vatRate : 0,
    terms: terms.filter((t) => t.on),
    paymentTermDays: payDays ? Number(payDays) : null,
    latePenaltyPctPerDay: penalty || null,
    validFrom,
    validTo: ufn ? null : validTo,
    untilFurtherNotice: ufn,
    notes: notes || null,
    signedBy: null,
    draft: true,
  };

  const setLine = (si: number, li: number, patch: (l: DraftLine) => DraftLine) =>
    setSections(
      sections.map((s, i) =>
        i === si ? { ...s, lines: s.lines.map((l, j) => (j === li ? patch(l) : l)) } : s,
      ),
    );
  const setPrice = (si: number, li: number, v: string) =>
    setLine(si, li, (l) => {
      const p = v === '' ? null : Number(v);
      const meta = l.meta!;
      return {
        ...l,
        meta: {
          ...meta,
          unitPrice: p,
          amount: p == null || meta.qty == null ? null : Math.round(p * meta.qty * 100) / 100,
        },
      };
    });
  const shipNum = (k: keyof QuoteShipment, v: string, int = false) =>
    setShip({ ...ship, [k]: v === '' ? (int ? 0 : null) : Number(v) });
  const optionalRates = est ? rates.filter((r) => r.optional && lanes.includes(r.templateKey)) : [];

  const stepBody = () => {
    switch (step) {
      case 1:
        return (
          <>
            <h2>Who is this quotation for?</h2>
            <div className={w.field}>
              <label htmlFor="wz-client">Client</label>
              <select
                id="wz-client"
                className="form-select-box"
                value={clientId}
                onChange={(e) => {
                  const c = clients.find((x) => x.id === e.target.value);
                  setClientId(e.target.value);
                  if (c) setToName(c.legalName ?? c.name);
                }}
              >
                <option value="">— prospect (no client yet) —</option>
                {clients
                  .filter((c) => c.status !== 'INACTIVE' || c.id === clientId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
              </select>
            </div>
            <div className={w.grid2}>
              <div className={w.field}>
                <label htmlFor="wz-to">Address to (TO:)</label>
                <input
                  id="wz-to"
                  className="form-field-box"
                  value={toName}
                  onChange={(e) => setToName(e.target.value)}
                />
              </div>
              <div className={w.field}>
                <label htmlFor="wz-attn">Attention</label>
                <input
                  id="wz-attn"
                  className="form-field-box"
                  value={attn}
                  placeholder="Contact person"
                  onChange={(e) => setAttn(e.target.value)}
                />
              </div>
            </div>
            <p className={w.meta}>
              Prices come from Setup › Rates: every-client rates, and this client's own where it has
              them.
            </p>
          </>
        );
      case 2:
        return (
          <>
            <h2>What are you quoting?</h2>
            <div className={w.typeChoice}>
              {(
                [
                  [
                    'RATE_SHEET',
                    'Rate quotation',
                    'The rate card for one or more services, like the Excel sheets. No quantities or total.',
                  ],
                  [
                    'ESTIMATE',
                    'Shipment estimate',
                    'One service with containers, CBM or weight. Calculates amounts, VAT and total.',
                  ],
                ] as const
              ).map(([k, t, d]) => (
                <label key={k} className={w.typeOption} data-on={kind === k || undefined}>
                  <input
                    type="radio"
                    name="wz-kind"
                    checked={kind === k}
                    onChange={() => {
                      setKind(k);
                      if (k === 'ESTIMATE') setLanes(lanes.slice(0, 1));
                    }}
                  />
                  <strong>{t}</strong>
                  <span>{d}</span>
                </label>
              ))}
            </div>
            <fieldset className={w.fieldset}>
              <legend>{est ? 'Service (choose one)' : 'Services (choose one or more)'}</legend>
              <div className={w.laneGrid}>
                {templates
                  .filter((t) => t.active || lanes.includes(t.key))
                  .map((t) => {
                    const on = lanes.includes(t.key);
                    return (
                      <label key={t.key} className={w.lane} data-on={on || undefined}>
                        <input
                          type={est ? 'radio' : 'checkbox'}
                          name="wz-lane"
                          checked={on}
                          onChange={() =>
                            setLanes(
                              est
                                ? [t.key]
                                : on
                                  ? lanes.filter((k) => k !== t.key)
                                  : [...lanes, t.key],
                            )
                          }
                        />
                        <span className={w.laneTags}>
                          {t.direction === 'EXPORT' ? 'Export' : 'Import'} ·{' '}
                          {t.mode === 'AIR' ? 'Air' : 'Sea'} · {t.port}
                        </span>
                        <strong>{t.title}</strong>
                        <span className={w.laneCode}>{t.code}</span>
                      </label>
                    );
                  })}
              </div>
            </fieldset>
          </>
        );
      case 3: {
        const lane = chosen[0];
        return (
          <>
            <h2>Shipment details</h2>
            {factories.some((x) => x.isActive) && (
              <div className={w.grid4}>
                <div className={w.field}>
                  <label htmlFor="wz-truckto">Truck to (factory)</label>
                  <select
                    id="wz-truckto"
                    className="form-select-box"
                    value={truckTo}
                    onChange={(e) => setTruckTo(e.target.value)}
                  >
                    <option value="">The client's own factory</option>
                    {factories
                      .filter((x) => x.isActive)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            )}
            {lane?.mode === 'SEA' ? (
              <>
                <h3>Full containers</h3>
                <div className={w.grid4}>
                  <NumField
                    id="wz-c20"
                    label="20'GP containers"
                    value={ship.c20}
                    on={(v) => shipNum('c20', v, true)}
                    decimals={0}
                  />
                  <NumField
                    id="wz-w20"
                    label="Weight per 20' (t)"
                    value={ship.w20}
                    on={(v) => shipNum('w20', v)}
                    decimals={2}
                  />
                  <NumField
                    id="wz-c40"
                    label="40'HQ containers"
                    value={ship.c40}
                    on={(v) => shipNum('c40', v, true)}
                    decimals={0}
                  />
                  <NumField
                    id="wz-w40"
                    label="Weight per 40' (t)"
                    value={ship.w40}
                    on={(v) => shipNum('w40', v)}
                    decimals={2}
                  />
                </div>
                <p className={w.hint}>
                  A 20' above 12 t is trucked at the 40' rate. A 40' above 21 t adds US$50 per ton;
                  26 t is the limit.
                </p>
                <h3>Or loose cargo (LCL)</h3>
              </>
            ) : (
              <h3>Air cargo</h3>
            )}
            <div className={w.grid4}>
              <NumField
                id="wz-cbm"
                label="Volume (CBM)"
                value={ship.cbm}
                on={(v) => shipNum('cbm', v)}
                decimals={2}
              />
              <NumField
                id="wz-kg"
                label="Gross weight (kg)"
                value={ship.kg}
                on={(v) => shipNum('kg', v)}
                decimals={0}
              />
              <div className={w.field}>
                <label htmlFor="wz-truck">Truck</label>
                <select
                  id="wz-truck"
                  className="form-select-box"
                  value={ship.truck}
                  onChange={(e) => setShip({ ...ship, truck: e.target.value as RateBasis | '' })}
                >
                  <option value="">No truck</option>
                  {TRUCK_BASES.map((b) => (
                    <option key={b} value={b}>
                      {RATE_BASES[b].label}
                    </option>
                  ))}
                </select>
              </div>
              <NumField
                id="wz-trucks"
                label="Trucks"
                value={ship.trucks}
                on={(v) => shipNum('trucks', v, true)}
                decimals={0}
              />
            </div>
            <button
              type="button"
              className="filter-btn"
              onClick={() => setShip({ ...ship, ...suggestTruck(ship.cbm, ship.kg) })}
            >
              Suggest a truck from CBM and weight
            </button>
            {optionalRates.map((r) => (
              <label key={r.id} className={w.check}>
                <input
                  type="checkbox"
                  checked={ship.optional.includes(r.id)}
                  onChange={(e) =>
                    setShip({
                      ...ship,
                      optional: e.target.checked
                        ? [...ship.optional, r.id]
                        : ship.optional.filter((x) => x !== r.id),
                    })
                  }
                />
                <span>
                  Add {chargeOf(r.chargeId)?.name ?? 'this charge'}
                  {r.remark ? <small> {r.remark}</small> : null}
                </span>
              </label>
            ))}
          </>
        );
      }
      case 4:
        return (
          <>
            <h2>Check the charges</h2>
            {warnings.map((x, i) => (
              <p key={i} className={w.warn}>
                {x}
              </p>
            ))}
            {sections.map((s, si) => (
              <div key={s.template.key}>
                <h3>{s.template.title}</h3>
                <div className={w.scroll}>
                  <table className={w.lines}>
                    <thead>
                      <tr>
                        <th aria-label="Include" />
                        <th>No</th>
                        <th>Charge</th>
                        {est ? (
                          <>
                            <th>Basis</th>
                            <th className={w.num}>Qty</th>
                            <th className={w.num}>Unit price (USD)</th>
                            <th className={w.num}>Amount</th>
                          </>
                        ) : (
                          <>
                            {numCols(s.template).map((c) => (
                              <th key={c.key} className={w.num}>
                                {c.label}
                              </th>
                            ))}
                            <th>Remark</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {s.lines.map((l, li) => {
                        const changed = est ? changedMeta(l) : changedCells(s.template, l);
                        const reason = changed && (
                          <input
                            className={`form-field-box ${w.reason}`}
                            placeholder="Reason for change"
                            value={l.cells.reason ?? ''}
                            onChange={(e) =>
                              setLine(si, li, (x) => ({
                                ...x,
                                cells: { ...x.cells, reason: e.target.value },
                              }))
                            }
                            aria-label={`Reason for the changed price on ${l.cells.desc}`}
                          />
                        );
                        return (
                          <tr
                            key={li}
                            data-off={!l.included || undefined}
                            data-changed={changed || undefined}
                          >
                            <td>
                              <input
                                type="checkbox"
                                checked={l.included}
                                onChange={() =>
                                  setLine(si, li, (x) => ({ ...x, included: !x.included }))
                                }
                                aria-label={`Include ${l.cells.desc}`}
                              />
                            </td>
                            <td>{l.cells.no}</td>
                            <td>
                              {l.cells.desc}{' '}
                              {l.cells.descZh && <span lang="zh">{l.cells.descZh}</span>}
                              {l.meta?.pass && <small className={w.tag}>as per receipt</small>}
                              {est && l.cells.remark && (
                                <small className={w.sub}>{l.cells.remark}</small>
                              )}
                              {!est && reason}
                            </td>
                            {est ? (
                              <>
                                <td>{l.meta?.basisLabel}</td>
                                <td className={w.num}>{l.meta?.qty ?? ''}</td>
                                <td className={w.num}>
                                  {l.meta?.tba ? (
                                    (l.meta.rateText ?? 'TBA')
                                  ) : (
                                    <>
                                      <NumberInput
                                        decimals={2}
                                        className={`form-field-box ${w.price}`}
                                        value={
                                          l.meta?.unitPrice == null ? '' : String(l.meta.unitPrice)
                                        }
                                        onChange={(e) => setPrice(si, li, e.target.value)}
                                        aria-label={`Unit price of ${l.cells.desc}`}
                                      />
                                      {changed && (
                                        <small className={w.sub}>
                                          was {fmtMoney(l.meta?.original)}
                                        </small>
                                      )}
                                      {reason}
                                    </>
                                  )}
                                </td>
                                <td className={w.num}>
                                  {l.meta?.tba ? 'TBA' : fmtMoney(l.meta?.amount)}
                                </td>
                              </>
                            ) : (
                              <>
                                {numCols(s.template).map((c) => (
                                  <td key={c.key} className={w.num}>
                                    <input
                                      className={`form-field-box ${w.price}`}
                                      value={l.cells[c.key] ?? ''}
                                      onChange={(e) =>
                                        setLine(si, li, (x) => ({
                                          ...x,
                                          cells: { ...x.cells, [c.key]: e.target.value },
                                        }))
                                      }
                                      aria-label={`${c.label} of ${l.cells.desc}`}
                                      title={
                                        l.original[c.key] ? `Rate: ${l.original[c.key]}` : undefined
                                      }
                                    />
                                  </td>
                                ))}
                                <td>
                                  <input
                                    className="form-field-box"
                                    value={l.cells[remarkKey(s.template)] ?? ''}
                                    onChange={(e) =>
                                      setLine(si, li, (x) => ({
                                        ...x,
                                        cells: {
                                          ...x.cells,
                                          [remarkKey(s.template)]: e.target.value,
                                        },
                                      }))
                                    }
                                    aria-label={`Remark of ${l.cells.desc}`}
                                  />
                                  {l.cells.other && (
                                    <small className={w.sub}>{l.cells.other}</small>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {est && (
              <div className={w.grid4}>
                <div className={w.field}>
                  <label htmlFor="wz-dt">Discount</label>
                  <select
                    id="wz-dt"
                    className="form-select-box"
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                  >
                    <option value="NONE">None</option>
                    <option value="PERCENT">Percent</option>
                    <option value="AMOUNT">Amount (USD)</option>
                  </select>
                </div>
                {discountType !== 'NONE' && (
                  <div className={w.field}>
                    <label htmlFor="wz-dv">Value</label>
                    <NumberInput
                      id="wz-dv"
                      decimals={2}
                      className="form-field-box"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                    />
                  </div>
                )}
                <div className={w.field}>
                  <label htmlFor="wz-vat">VAT</label>
                  <select
                    id="wz-vat"
                    className="form-select-box"
                    value={String(vatRate)}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                  >
                    <option value="0">No VAT</option>
                    <option value={String(QUOTE_WORDING.defaultVatRate)}>
                      {QUOTE_WORDING.defaultVatRate * 100}%
                    </option>
                  </select>
                </div>
              </div>
            )}
          </>
        );
      case 5:
        return (
          <>
            <h2>Dates and terms</h2>
            <div className={w.grid4}>
              <div className={w.field}>
                <label htmlFor="wz-issue">Issue date</label>
                <input
                  id="wz-issue"
                  type="date"
                  className="form-field-box"
                  value={issue}
                  onChange={(e) => setIssue(e.target.value)}
                />
              </div>
              <div className={w.field}>
                <label htmlFor="wz-vf">Valid from</label>
                <input
                  id="wz-vf"
                  type="date"
                  className="form-field-box"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                />
              </div>
              <div className={w.field}>
                <label htmlFor="wz-vt">Valid to</label>
                <input
                  id="wz-vt"
                  type="date"
                  className="form-field-box"
                  value={validTo}
                  disabled={ufn}
                  onChange={(e) => setValidTo(e.target.value)}
                />
              </div>
              <label className={`${w.check} ${w.inline}`}>
                <input type="checkbox" checked={ufn} onChange={(e) => setUfn(e.target.checked)} />
                <span>Until further notice</span>
              </label>
            </div>
            <div className={w.grid4}>
              <div className={w.field}>
                <label htmlFor="wz-pay">Payment term (days)</label>
                <NumberInput
                  id="wz-pay"
                  decimals={0}
                  className="form-field-box"
                  value={payDays}
                  onChange={(e) => setPayDays(e.target.value)}
                />
              </div>
              <div className={w.field}>
                <label htmlFor="wz-pen">Late penalty (% / day)</label>
                <NumberInput
                  id="wz-pen"
                  decimals={3}
                  className="form-field-box"
                  value={penalty}
                  onChange={(e) => setPenalty(e.target.value)}
                />
              </div>
            </div>
            <div className={w.field}>
              <label htmlFor="wz-subj">Subject</label>
              <input
                id="wz-subj"
                className="form-field-box"
                value={shownSubject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setSubjectEdited(true);
                }}
              />
              <label className={w.check}>
                <input
                  type="checkbox"
                  checked={taxExempt}
                  onChange={(e) => {
                    setTaxExempt(e.target.checked);
                    setSubjectEdited(false);
                  }}
                />
                <span>Tax exemption (CDC registered client)</span>
              </label>
            </div>
            <fieldset className={w.fieldset}>
              <legend>Conditions printed under the rates</legend>
              {terms.length === 0 && (
                <p className={w.meta}>These services have no conditions in Setup › Services.</p>
              )}
              {terms.map((t, i) => (
                <label key={i} className={w.check}>
                  <input
                    type="checkbox"
                    checked={t.on}
                    onChange={() =>
                      setTerms(terms.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))
                    }
                  />
                  <span>
                    {t.en} {t.zh && <small lang="zh">{t.zh}</small>}
                  </span>
                </label>
              ))}
              <div className={w.addTerm}>
                <input
                  className="form-field-box"
                  placeholder="Add a condition for this quotation only"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  aria-label="New condition"
                />
                <button
                  type="button"
                  className="filter-btn"
                  disabled={!newTerm.trim()}
                  onClick={() => {
                    setTerms([...terms, { on: true, en: newTerm.trim(), zh: '' }]);
                    setNewTerm('');
                  }}
                >
                  Add
                </button>
              </div>
            </fieldset>
            <div className={w.field}>
              <label htmlFor="wz-notes">Note to client (optional)</label>
              <textarea
                id="wz-notes"
                className="form-field-box"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </>
        );
      default:
        return (
          <>
            <h2>Preview</h2>
            <p className={w.meta}>
              This is exactly what the client receives. The number is assigned when you save.
            </p>
            <QuotationSheet m={model} />
          </>
        );
    }
  };

  return (
    <section className="view active">
      <div className={`${w.wizard} ${step === 6 ? w.wide : ''}`}>
        <header className={w.head}>
          <BackLink to="/quotations" label="Quotations" />
          <div>
            <h1>New quotation</h1>
            <p>
              Rates come from <Link to="/quotations/setup/rates">Setup › Rates</Link>. Nothing is
              saved until you press Save as draft.
            </p>
          </div>
        </header>
        <ol className={w.steps} aria-label="Steps">
          {visibleSteps.map(([n, t], i) => (
            <li key={n} data-state={n === step ? 'current' : n < step ? 'done' : undefined}>
              <button
                type="button"
                disabled={n > maxReached}
                aria-current={n === step ? 'step' : undefined}
                onClick={() => enter(n)}
              >
                <span className={w.stepN}>{i + 1}</span>
                <span>{t}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className={w.body}>
          <section className={w.panel}>
            {stepBody()}
            <ErrorBanner error={save.error instanceof ApiError ? save.error : null} />
            {errors.length > 0 && (
              <div className={w.alert} role="alert">
                <ul>
                  {errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className={w.actions}>
              {step > 1 && (
                <button type="button" className="filter-btn" onClick={back}>
                  Back
                </button>
              )}
              {step < 6 ? (
                <button type="button" className="btn-create-submit" onClick={next}>
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-create-submit"
                  disabled={save.isPending}
                  onClick={() => void onSave()}
                >
                  Save as draft
                </button>
              )}
            </div>
          </section>
          {step < 6 && (
            <aside className={w.summary} aria-label="Summary">
              <h2>Summary</h2>
              <dl>
                <dt>Client</dt>
                <dd>{client ? client.name : toName || 'Not chosen'}</dd>
                <dt>Type</dt>
                <dd>{est ? 'Shipment estimate' : 'Rate quotation'}</dd>
                <dt>Services</dt>
                <dd>
                  {chosen.length
                    ? chosen.map((t) => (
                        <span key={t.key} className={w.chip}>
                          {t.code}
                        </span>
                      ))
                    : 'None'}
                </dd>
              </dl>
              {est && totals && sections.length > 0 && (
                <dl className={w.money}>
                  <dt>Service charges</dt>
                  <dd>{fmtMoney(totals.sub)}</dd>
                  {totals.discount > 0 && (
                    <>
                      <dt>Discount</dt>
                      <dd>-{fmtMoney(totals.discount)}</dd>
                    </>
                  )}
                  {vatRate > 0 && (
                    <>
                      <dt>VAT</dt>
                      <dd>{fmtMoney(totals.vat)}</dd>
                    </>
                  )}
                  <dt>Port and govt. (est.)</dt>
                  <dd>{fmtMoney(totals.pass)}</dd>
                  <dt className={w.grand}>Total USD</dt>
                  <dd className={w.grand}>{fmtMoney(totals.total)}</dd>
                </dl>
              )}
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}

function NumField({
  id,
  label,
  value,
  on,
  decimals,
}: {
  id: string;
  label: string;
  value: number | null;
  on: (v: string) => void;
  decimals: number;
}) {
  return (
    <div className={w.field}>
      <label htmlFor={id}>{label}</label>
      <NumberInput
        id={id}
        decimals={decimals}
        className="form-field-box"
        value={value == null ? '' : String(value)}
        onChange={(e) => on(e.target.value)}
      />
    </div>
  );
}
