import { useCallback, useState } from 'react';
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  defaultMethod,
  METHOD_LABEL,
  METHODS_FOR_KIND,
  QUOTE_CHARGE_CATEGORIES,
  factoryInputSchema,
  quotationLaneInputSchema,
  quotationRateInputSchema,
  quotationServiceInputSchema,
  RATE_BASES,
  RATE_BASIS_CODES,
  rateValueText,
  rateWarnings,
  sortValues,
  type Factory,
  type QuotationRate,
  type QuotationService,
  type QuotationTemplate,
  type QuotationTerm,
  type RateBasis,
  type RateMethod,
  type RateValue,
} from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import {
  useApiMutation,
  useFactories,
  useQuotationRates,
  useQuotationServices,
  useQuotationTemplates,
} from '../../features/admin';
import { useLookups } from '../../features/hooks';
import { BackLink } from '../../components/BackLink';
import { ErrorBanner, Modal } from '../../components/ui';
import { NumberInput } from '../../components/NumberInput';
import { confirmDialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import w from './QuotationWizard.module.css';
import t from './QuotationSetup.module.css';

const TABS = [
  ['services', 'Services'],
  ['charges', 'Charges'],
  ['rates', 'Rates'],
  ['factories', 'Factories'],
] as const;

/**
 * Quotation setup ("GS Quotation – Create Quotation preview" › Setup): Services are the ports
 * (one section of a quotation each, with the conditions printed under it), Charges the fee
 * types, Rates each service's prices per charge. New quotations use them right away; saved
 * quotations keep the prices they were made with.
 */
export function QuotationSetupPage() {
  const { tab = 'services' } = useParams();
  return (
    <section className="view active">
      <div className={t.wrap}>
        <header className={w.head}>
          <BackLink to="/quotations" label="Quotations" />
          <div>
            <h1>Quotation setup</h1>
            <p>What new quotations are made from: services, charges and their rates.</p>
          </div>
        </header>
        <nav className={t.tabs} aria-label="Setup">
          {TABS.map(([k, l]) => (
            <NavLink
              key={k}
              to={`/quotations/setup/${k}`}
              className={({ isActive }) => (isActive ? t.on : undefined)}
            >
              {l}
            </NavLink>
          ))}
        </nav>
        {tab === 'charges' ? (
          <Charges />
        ) : tab === 'rates' ? (
          <Rates />
        ) : tab === 'factories' ? (
          <Factories />
        ) : (
          <Services />
        )}
      </div>
    </section>
  );
}

const issues = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

function Errors({ list, error }: { list: string[]; error: unknown }) {
  return (
    <>
      <ErrorBanner error={error instanceof ApiError ? error : null} />
      {list.length > 0 && (
        <div className={w.alert} role="alert">
          <ul>
            {list.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/* ------------------------------ Services ------------------------------ */

interface LaneForm {
  key: string | null;
  code: string;
  direction: 'IMPORT' | 'EXPORT';
  mode: 'SEA' | 'AIR';
  port: string;
  title: string;
  titleZh: string;
  active: boolean;
  terms: QuotationTerm[];
  newEn: string;
  newZh: string;
}
const laneForm = (l?: QuotationTemplate): LaneForm => ({
  key: l?.key ?? null,
  code: l?.code ?? '',
  direction: l?.direction ?? 'IMPORT',
  mode: l?.mode ?? 'SEA',
  port: l?.port ?? '',
  title: l?.title ?? '',
  titleZh: l?.titleZh ?? '',
  active: l?.active ?? true,
  terms: l?.terms ?? [],
  newEn: '',
  newZh: '',
});

function Services() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const write = can('quotations:write');
  const lanes = useQuotationTemplates();
  const rates = useQuotationRates();
  const [f, setF] = useState<LaneForm | null>(() => (params.get('new') ? laneForm() : null));
  const [errs, setErrs] = useState<string[]>([]);
  // Stable, so the pop-up doesn't re-run its focus effect (and steal focus) on every keystroke.
  const close = useCallback(() => setF(null), []);
  const save = useApiMutation(
    (b: { key: string | null; body: unknown }) =>
      b.key
        ? api<QuotationTemplate>(`/quotations/setup/lanes/${b.key}`, {
            method: 'PUT',
            json: b.body,
          })
        : api<QuotationTemplate>('/quotations/setup/lanes', { method: 'POST', json: b.body }),
    [['quotations']],
  );
  const pool = (() => {
    const seen = new Set<string>();
    return (lanes.data ?? [])
      .flatMap((l) => l.terms)
      .filter((x) => !seen.has(x.en) && !!seen.add(x.en));
  })();
  const onSave = async () => {
    if (!f) return;
    const terms = [
      ...f.terms,
      ...(f.newEn.trim() ? [{ en: f.newEn.trim(), zh: f.newZh.trim() }] : []),
    ];
    const body = {
      code: f.code,
      direction: f.direction,
      mode: f.mode,
      port: f.port,
      title: f.title,
      titleZh: f.titleZh || null,
      active: f.active,
      terms,
    };
    const e = issues(quotationLaneInputSchema.safeParse(body));
    setErrs(e);
    if (e.length) return;
    const saved = await save.mutateAsync({ key: f.key, body });
    toast(`Saved ${saved.code}.${f.key ? '' : ' Add its prices in Rates.'}`);
    setF(null);
    if (!f.key) navigate(`/quotations/setup/rates?lane=${saved.key}`);
  };
  const has = (x: QuotationTerm) => !!f?.terms.some((y) => y.en === x.en);

  return (
    <>
      <div className={t.listHead}>
        <p className={w.meta}>
          A service is one section of a quotation, e.g. Import by sea through Sihanoukville. Set its
          prices in Rates.
        </p>
        {write && (
          <button
            type="button"
            className="btn-create-submit"
            onClick={() => (setF(laneForm()), setErrs([]))}
          >
            New service
          </button>
        )}
      </div>
      {f && (
        <Modal title={f.key ? `Edit ${f.code}` : 'New service'} onClose={close} width={960}>
          <div className={w.grid4}>
            <Text
              id="lf-code"
              label="Code"
              value={f.code}
              ph="IMP-SEA-KPT"
              on={(v) => setF({ ...f, code: v.toUpperCase() })}
            />
            <div className={w.field}>
              <label htmlFor="lf-dir">Direction</label>
              <select
                id="lf-dir"
                className="form-select-box"
                value={f.direction}
                onChange={(e) => setF({ ...f, direction: e.target.value as LaneForm['direction'] })}
              >
                <option value="IMPORT">Import</option>
                <option value="EXPORT">Export</option>
              </select>
            </div>
            <div className={w.field}>
              <label htmlFor="lf-mode">Mode</label>
              <select
                id="lf-mode"
                className="form-select-box"
                value={f.mode}
                disabled={!!f.key}
                title={
                  f.key
                    ? "A service's mode can't change: its rates are in that mode's columns"
                    : undefined
                }
                onChange={(e) => setF({ ...f, mode: e.target.value as LaneForm['mode'] })}
              >
                <option value="SEA">Sea (20' / 40' / LCL)</option>
                <option value="AIR">Air (weight breaks)</option>
              </select>
            </div>
            <Text
              id="lf-port"
              label="Port code"
              value={f.port}
              ph="KPT"
              on={(v) => setF({ ...f, port: v.toUpperCase() })}
            />
          </div>
          <div className={w.grid2}>
            <Text
              id="lf-title"
              label="Section title (English)"
              value={f.title}
              ph="IMPORT KAMPOT PORT"
              on={(v) => setF({ ...f, title: v })}
            />
            <Text
              id="lf-zh"
              label="Section title (Chinese, optional)"
              value={f.titleZh}
              on={(v) => setF({ ...f, titleZh: v })}
            />
          </div>
          <label className={w.check}>
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />
            <span>Available for new quotations</span>
          </label>
          <fieldset className={w.fieldset}>
            <legend>Conditions printed under this service</legend>
            {[...f.terms.filter((x) => !pool.some((p) => p.en === x.en)), ...pool].map((x, i) => (
              <label key={i} className={w.check}>
                <input
                  type="checkbox"
                  checked={has(x)}
                  onChange={() =>
                    setF({
                      ...f,
                      terms: has(x) ? f.terms.filter((y) => y.en !== x.en) : [...f.terms, x],
                    })
                  }
                />
                <span>
                  {x.en} {x.zh && <small lang="zh">{x.zh}</small>}
                </span>
              </label>
            ))}
            <div className={w.grid2}>
              <div className={w.field}>
                <label htmlFor="lf-nt">New condition (English)</label>
                <textarea
                  id="lf-nt"
                  className="form-field-box"
                  rows={2}
                  value={f.newEn}
                  placeholder="e.g. Port storage after 5 free days: as per receipt"
                  onChange={(e) => setF({ ...f, newEn: e.target.value })}
                />
              </div>
              <div className={w.field}>
                <label htmlFor="lf-ntz">New condition (Chinese, optional)</label>
                <textarea
                  id="lf-ntz"
                  className="form-field-box"
                  rows={2}
                  value={f.newZh}
                  onChange={(e) => setF({ ...f, newZh: e.target.value })}
                />
              </div>
            </div>
          </fieldset>
          <Errors list={errs} error={save.error} />
          <div className={w.actions}>
            <button type="button" className="filter-btn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-create-submit"
              disabled={save.isPending}
              onClick={() => void onSave()}
            >
              Save service
            </button>
          </div>
        </Modal>
      )}
      <ErrorBanner error={lanes.error} />
      <div className={w.scroll}>
        <table className={t.list}>
          <thead>
            <tr>
              <th>Code</th>
              <th>Section title</th>
              <th>Direction</th>
              <th>Mode</th>
              <th>Port</th>
              <th className={w.num}>Rates</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {lanes.data?.map((l) => (
              <tr key={l.key} data-editing={f?.key === l.key || undefined}>
                <td>
                  <strong>{l.code}</strong>
                </td>
                <td>
                  {l.title} {l.titleZh && <span lang="zh">{l.titleZh}</span>}
                </td>
                <td>{l.direction === 'EXPORT' ? 'Export' : 'Import'}</td>
                <td>{l.mode === 'AIR' ? 'Air' : 'Sea'}</td>
                <td>{l.port}</td>
                <td className={w.num}>
                  {rates.data?.filter((r) => r.templateKey === l.key).length ?? ''}
                </td>
                <td>
                  <span className={t.status} data-on={l.active || undefined}>
                    {l.active ? 'Active' : 'Hidden'}
                  </span>
                </td>
                <td className={t.rowActions}>
                  {write && (
                    <button
                      type="button"
                      className="filter-btn"
                      onClick={() => (setF(laneForm(l)), setErrs([]))}
                    >
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    className="filter-btn"
                    onClick={() => navigate(`/quotations/setup/rates?lane=${l.key}`)}
                  >
                    Rates
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Text({
  id,
  label,
  value,
  on,
  ph,
}: {
  id: string;
  label: string;
  value: string;
  on: (v: string) => void;
  ph?: string;
}) {
  return (
    <div className={w.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="form-field-box"
        value={value}
        placeholder={ph}
        onChange={(e) => on(e.target.value)}
      />
    </div>
  );
}

/* ------------------------------ Charges ------------------------------ */

type ChargeForm = Omit<QuotationService, 'id' | 'sortOrder' | 'code' | 'nameZh' | 'remark'> & {
  id: string | null;
  code: string;
  nameZh: string;
  remark: string;
};
const chargeForm = (c?: QuotationService): ChargeForm => ({
  id: c?.id ?? null,
  code: c?.code ?? '',
  name: c?.name ?? '',
  nameZh: c?.nameZh ?? '',
  category: c?.category ?? 'Other',
  passThrough: c?.passThrough ?? false,
  taxable: c?.taxable ?? true,
  active: c?.active ?? true,
  mode: c?.mode ?? 'ALL',
  direction: c?.direction ?? 'ALL',
  remark: c?.remark ?? '',
});

function Charges() {
  const { can } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const write = can('quotations:write');
  const charges = useQuotationServices();
  const [f, setF] = useState<ChargeForm | null>(() => (params.get('new') ? chargeForm() : null));
  const [errs, setErrs] = useState<string[]>([]);
  // Stable, so the pop-up doesn't re-run its focus effect (and steal focus) on every keystroke.
  const close = useCallback(() => setF(null), []);
  const save = useApiMutation(
    (b: { id: string | null; body: unknown }) =>
      b.id
        ? api<QuotationService>(`/quotations/services/${b.id}`, { method: 'PUT', json: b.body })
        : api<QuotationService>('/quotations/services', { method: 'POST', json: b.body }),
    [['quotations']],
  );
  const del = useApiMutation(
    (id: string) => api(`/quotations/services/${id}`, { method: 'DELETE' }),
    [['quotations']],
  );
  const onSave = async () => {
    if (!f) return;
    const { id, ...rest } = f;
    const body = {
      ...rest,
      code: f.code || null,
      nameZh: f.nameZh || null,
      remark: f.remark || null,
    };
    const e = issues(quotationServiceInputSchema.safeParse(body));
    setErrs(e);
    if (e.length) return;
    const saved = await save.mutateAsync({ id, body });
    toast(`Saved ${saved.name}.${id ? '' : ' It can now be added to any service in Rates.'}`);
    setF(null);
  };
  return (
    <>
      <div className={t.listHead}>
        <p className={w.meta}>
          The types of charge that can appear on a quotation, with the English and Chinese names
          printed on it.
        </p>
        {write && (
          <button
            type="button"
            className="btn-create-submit"
            onClick={() => (setF(chargeForm()), setErrs([]))}
          >
            New charge
          </button>
        )}
      </div>
      {f && (
        <Modal title={f.id ? `Edit ${f.name}` : 'New charge'} onClose={close} width={960}>
          <div className={w.grid4}>
            <Text
              id="cf-code"
              label="Code"
              value={f.code}
              ph="STORAGE"
              on={(v) => setF({ ...f, code: v.toUpperCase() })}
            />
            <Text
              id="cf-en"
              label="Name (English)"
              value={f.name}
              ph="Storage fee"
              on={(v) => setF({ ...f, name: v })}
            />
            <Text
              id="cf-zh"
              label="Name (Chinese, optional)"
              value={f.nameZh}
              on={(v) => setF({ ...f, nameZh: v })}
            />
            <div className={w.field}>
              <label htmlFor="cf-cat">Category</label>
              <select
                id="cf-cat"
                className="form-select-box"
                value={f.category}
                onChange={(e) => setF({ ...f, category: e.target.value })}
              >
                {QUOTE_CHARGE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Text
            id="cf-remark"
            label="Standard remark (optional)"
            value={f.remark}
            ph="e.g. Per CTNR, or LCL per set"
            on={(v) => setF({ ...f, remark: v })}
          />
          <label className={w.check}>
            <input
              type="checkbox"
              checked={f.passThrough}
              onChange={(e) => setF({ ...f, passThrough: e.target.checked })}
            />
            <span>
              As per receipt{' '}
              <small>
                Port or government charge billed at the real receipt amount. Shown as an estimate
                and never taxed.
              </small>
            </span>
          </label>
          <label className={w.check}>
            <input
              type="checkbox"
              checked={f.taxable && !f.passThrough}
              disabled={f.passThrough}
              onChange={(e) => setF({ ...f, taxable: e.target.checked })}
            />
            <span>
              VAT applies <small>Only used on shipment estimates with VAT.</small>
            </span>
          </label>
          <label className={w.check}>
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />
            <span>Available for new rates</span>
          </label>
          <Errors list={errs} error={save.error} />
          <div className={w.actions}>
            <button type="button" className="filter-btn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-create-submit"
              disabled={save.isPending}
              onClick={() => void onSave()}
            >
              Save charge
            </button>
          </div>
        </Modal>
      )}
      <ErrorBanner error={charges.error ?? del.error} />
      <div className={w.scroll}>
        <table className={t.list}>
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Category</th>
              <th>As per receipt</th>
              <th>VAT</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {charges.data?.map((c) => (
              <tr key={c.id} data-editing={f?.id === c.id || undefined}>
                <td>
                  <strong>{c.code}</strong>
                </td>
                <td>
                  {c.name} {c.nameZh && <span lang="zh">{c.nameZh}</span>}
                </td>
                <td>{c.category}</td>
                <td>{c.passThrough ? 'Yes' : ''}</td>
                <td>{c.taxable && !c.passThrough ? 'Yes' : ''}</td>
                <td>
                  <span className={t.status} data-on={c.active || undefined}>
                    {c.active ? 'Active' : 'Hidden'}
                  </span>
                </td>
                <td className={t.rowActions}>
                  {write && (
                    <>
                      <button
                        type="button"
                        className="filter-btn"
                        onClick={() => (setF(chargeForm(c)), setErrs([]))}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={t.danger}
                        onClick={async () =>
                          (await confirmDialog(
                            `Delete ${c.name}? Quotations already made keep it.`,
                          )) && void del.mutateAsync(c.id).then(() => toast(`${c.name} deleted.`))
                        }
                      >
                        Delete
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ------------------------------ Rates ------------------------------ */

interface ValueRow {
  b: RateBasis;
  use: boolean;
  m: RateMethod;
  a: string;
  cbm: string;
  ton: string;
  min: string;
  addOn: string;
  extra: string;
  text: string;
}
interface RateForm {
  id: string | null;
  chargeId: string;
  clientId: string;
  factoryId: string;
  label: string;
  unit: string;
  remark: string;
  optional: boolean;
  values: ValueRow[];
}
const str = (v: number | null | undefined) => (v == null ? '' : String(v));
const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
function rateForm(lane: QuotationTemplate, lines: QuotationRate[], r?: QuotationRate): RateForm {
  const nextNo = Math.max(0, ...lines.map((l) => parseInt(l.label, 10) || 0)) + 1;
  return {
    id: r?.id ?? null,
    chargeId: r?.chargeId ?? '',
    clientId: r?.clientId ?? '',
    factoryId: r?.factoryId ?? '',
    label: r?.label ?? String(nextNo),
    unit: r?.unit ?? (lane.mode === 'AIR' ? 'per shipment' : 'per container'),
    remark: r?.remark ?? '',
    optional: r?.optional ?? false,
    values: RATE_BASIS_CODES.map((b) => {
      const v = r?.values.find((x) => x.b === b);
      const kind = RATE_BASES[b].kind;
      return {
        b,
        use: !!v || (!r && (lane.mode === 'SEA' ? kind === 'Container' : kind === 'WeightTier')),
        m: v?.m ?? defaultMethod(b),
        a: str(v?.a),
        cbm: str(v?.cbm),
        ton: str(v?.ton),
        min: str(v?.min),
        addOn: str(v?.addOn),
        extra: str(v?.extra),
        text: v?.text ?? '',
      };
    }),
  };
}
const toValues = (f: RateForm): RateValue[] =>
  f.values
    .filter((v) => v.use)
    .map((v) => ({
      b: v.b,
      m: v.m,
      ...(v.m === 'MeasureWithMinimum'
        ? {
            cbm: numOrNull(v.cbm),
            ton: numOrNull(v.ton),
            min: numOrNull(v.min),
            addOn: numOrNull(v.addOn),
          }
        : v.m === 'Text'
          ? { text: v.text }
          : v.m === 'Tba'
            ? {}
            : {
                a: numOrNull(v.a),
                ...(v.m === 'WeightTier' && v.extra ? { extra: numOrNull(v.extra) } : {}),
              }),
    }));

function Rates() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const write = can('quotations:write');
  const lanes = useQuotationTemplates();
  const charges = useQuotationServices();
  const lookups = useLookups();
  const all = lanes.data ?? [];
  const laneKey = all.some((l) => l.key === params.get('lane')) ? params.get('lane')! : all[0]?.key;
  const lane = all.find((l) => l.key === laneKey);
  const rates = useQuotationRates(laneKey);
  const lines = rates.data ?? [];
  const [f, setF] = useState<RateForm | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  // Stable, so the pop-up doesn't re-run its focus effect (and steal focus) on every keystroke.
  const closeRate = useCallback(() => setF(null), []);
  const save = useApiMutation(
    (b: { id: string | null; body: unknown }) =>
      b.id
        ? api<QuotationRate>(`/quotations/rates/${b.id}`, { method: 'PUT', json: b.body })
        : api<QuotationRate>('/quotations/rates', { method: 'POST', json: b.body }),
    [['quotations']],
  );
  const del = useApiMutation(
    (id: string) => api(`/quotations/rates/${id}`, { method: 'DELETE' }),
    [['quotations']],
  );
  const chargeOf = (id: string) => charges.data?.find((c) => c.id === id);
  const clientCode = (id: string | null) => lookups.data?.clients.find((c) => c.id === id)?.code;
  const factories = useFactories();
  const factoryName = (id: string | null | undefined) =>
    id ? factories.data?.find((x) => x.id === id)?.name : undefined;
  const pick = (key: string) => {
    setF(null);
    setParams({ lane: key }, { replace: true });
  };
  const onSave = async () => {
    if (!f || !lane) return;
    const body = {
      templateKey: lane.key,
      chargeId: f.chargeId,
      clientId: f.clientId || null,
      factoryId: f.factoryId || null,
      label: f.label,
      unit: f.unit || null,
      remark: f.remark || null,
      optional: f.optional,
      values: toValues(f),
    };
    const e = issues(quotationRateInputSchema.safeParse(body));
    if (f.values.some((v) => v.use && v.m === 'Text' && !v.text.trim()))
      e.push('Type the text of each Text price (e.g. As per receipt).');
    setErrs(e);
    if (e.length) return;
    await save.mutateAsync({ id: f.id, body });
    toast('Rate saved.');
    setF(null);
  };
  const setV = (i: number, patch: Partial<ValueRow>) =>
    f && setF({ ...f, values: f.values.map((v, j) => (j === i ? { ...v, ...patch } : v)) });

  return (
    <>
      <p className={w.meta}>
        Prices per service and column. New quotations use them right away; saved quotations keep the
        prices they were made with.
      </p>
      <div className={t.laneTabs} role="tablist" aria-label="Services">
        {all.map((l) => (
          <button
            key={l.key}
            type="button"
            role="tab"
            aria-selected={l.key === laneKey}
            className={l.key === laneKey ? t.on : undefined}
            data-hidden={!l.active || undefined}
            onClick={() => pick(l.key)}
          >
            {l.code}
          </button>
        ))}
        {write && (
          <button
            type="button"
            className={t.addTab}
            onClick={() => navigate('/quotations/setup/services?new=1')}
          >
            + New service
          </button>
        )}
      </div>
      <ErrorBanner error={lanes.error ?? rates.error ?? del.error} />
      {lane && (
        <section className={w.panel}>
          <div className={t.listHead}>
            <h2>
              {lane.title} {lane.titleZh && <span lang="zh">{lane.titleZh}</span>}
            </h2>
            {write && (
              <button
                type="button"
                className="btn-create-submit"
                onClick={() => (setF(rateForm(lane, lines)), setErrs([]))}
              >
                Add rate
              </button>
            )}
          </div>
          {lines.length === 0 && !f ? (
            <p className={w.meta}>
              No prices for this service yet. Add the first charge, e.g. trucking or the processing
              fee.
            </p>
          ) : (
            <div className={w.scroll}>
              <table className={t.list}>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Charge</th>
                    <th>Client</th>
                    <th>Prices (USD)</th>
                    <th>Unit</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((r) => {
                    const c = chargeOf(r.chargeId);
                    return (
                      <tr key={r.id} data-editing={f?.id === r.id || undefined}>
                        <td>{r.label}</td>
                        <td>
                          {c?.name ?? '—'} {c?.nameZh && <span lang="zh">{c.nameZh}</span>}
                          {r.optional && <small className={w.tag}>optional</small>}
                          {c?.passThrough && <small className={w.tag}>as per receipt</small>}
                        </td>
                        <td>
                          {r.clientId ? clientCode(r.clientId) : 'All'}
                          {r.factoryId && (
                            <small className={w.tag}>{factoryName(r.factoryId)}</small>
                          )}
                        </td>
                        <td className={t.prices}>
                          {sortValues(r.values)
                            .map((v) => `${RATE_BASES[v.b].label} ${rateValueText(v)}`)
                            .join(' · ')}
                        </td>
                        <td>{r.unit}</td>
                        <td className={t.rowActions}>
                          {write && (
                            <>
                              <button
                                type="button"
                                className="filter-btn"
                                onClick={() => (setF(rateForm(lane, lines, r)), setErrs([]))}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={t.danger}
                                onClick={async () =>
                                  (await confirmDialog(
                                    `Delete line ${r.label} (${c?.name ?? 'charge'})?`,
                                  )) &&
                                  void del.mutateAsync(r.id).then(() => toast('Rate deleted.'))
                                }
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {f && (
            <Modal
              title={f.id ? `Edit line ${f.label}` : 'Add rate'}
              sub={lane.title}
              onClose={closeRate}
              width={960}
            >
              <div className={w.grid4}>
                <div className={w.field}>
                  <label htmlFor="rf-charge">Charge</label>
                  <select
                    id="rf-charge"
                    className="form-select-box"
                    value={f.chargeId}
                    onChange={(e) => setF({ ...f, chargeId: e.target.value })}
                  >
                    <option value="">Choose a charge</option>
                    {charges.data
                      ?.filter((c) => c.active || c.id === f.chargeId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.passThrough ? ' (as per receipt)' : ''}
                        </option>
                      ))}
                  </select>
                  <small>
                    <button
                      type="button"
                      className={t.link}
                      onClick={() => navigate('/quotations/setup/charges?new=1')}
                    >
                      Create a new charge
                    </button>
                  </small>
                </div>
                <div className={w.field}>
                  <label htmlFor="rf-client">Client</label>
                  <select
                    id="rf-client"
                    className="form-select-box"
                    value={f.clientId}
                    onChange={(e) => setF({ ...f, clientId: e.target.value })}
                  >
                    <option value="">All clients</option>
                    {lookups.data?.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                  <small>Choose one only when that client has its own price.</small>
                </div>
                <div className={w.field}>
                  <label htmlFor="rf-factory">Factory (trucking to / from)</label>
                  <select
                    id="rf-factory"
                    className="form-select-box"
                    value={f.factoryId}
                    onChange={(e) => setF({ ...f, factoryId: e.target.value })}
                  >
                    <option value="">Any factory</option>
                    {(factories.data ?? [])
                      .filter((x) => x.isActive || x.id === f.factoryId)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                  <small>
                    For trucking: printed as “{chargeOf(f.chargeId)?.name ?? 'TRUCKING FEE'} (
                    {factoryName(f.factoryId) ?? 'factory'})”.
                  </small>
                </div>
                <Text
                  id="rf-label"
                  label="Line no."
                  value={f.label}
                  on={(v) => setF({ ...f, label: v })}
                />
                <Text
                  id="rf-unit"
                  label="Unit"
                  value={f.unit}
                  on={(v) => setF({ ...f, unit: v })}
                />
              </div>
              <h4 className={t.h4}>Prices</h4>
              <p className={w.hint}>
                Tick each column this charge is priced in. LCL can be a fixed price or "highest of
                per CBM / per ton / minimum".
              </p>
              <div className={w.scroll}>
                <table className={w.lines}>
                  <thead>
                    <tr>
                      <th>Use</th>
                      <th>Column</th>
                      <th>How it is charged</th>
                      <th className={w.num}>Price (USD)</th>
                      <th>Extra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.values.map((v, i) => {
                      const B = RATE_BASES[v.b];
                      return (
                        <tr key={v.b} data-off={!v.use || undefined}>
                          <td>
                            <input
                              type="checkbox"
                              checked={v.use}
                              onChange={(e) => setV(i, { use: e.target.checked })}
                              aria-label={`Use ${B.label}`}
                            />
                          </td>
                          <td>{B.label}</td>
                          <td>
                            {v.use && (
                              <select
                                className="form-select-box"
                                value={v.m}
                                onChange={(e) => setV(i, { m: e.target.value as RateMethod })}
                                aria-label={`Method for ${B.label}`}
                              >
                                {METHODS_FOR_KIND[B.kind].map((m) => (
                                  <option key={m} value={m}>
                                    {METHOD_LABEL[m]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className={w.num}>
                            {v.use && v.m === 'Text' ? (
                              <input
                                className="form-field-box"
                                value={v.text}
                                placeholder="As per receipt"
                                onChange={(e) => setV(i, { text: e.target.value })}
                                aria-label={`Text for ${B.label}`}
                              />
                            ) : v.use && v.m !== 'Tba' && v.m !== 'MeasureWithMinimum' ? (
                              <NumberInput
                                decimals={2}
                                className={`form-field-box ${w.price}`}
                                value={v.a}
                                onChange={(e) => setV(i, { a: e.target.value })}
                                aria-label={`Price for ${B.label}`}
                              />
                            ) : v.use && v.m === 'Tba' ? (
                              'TBA'
                            ) : null}
                          </td>
                          <td>
                            {v.use && v.m === 'MeasureWithMinimum' && (
                              <div className={t.mini}>
                                {(
                                  [
                                    ['cbm', 'Per CBM'],
                                    ['ton', 'Per ton'],
                                    ['min', 'Minimum'],
                                    ['addOn', '+ per truck'],
                                  ] as const
                                ).map(([k, l]) => (
                                  <label key={k}>
                                    {l}
                                    <NumberInput
                                      decimals={2}
                                      className="form-field-box"
                                      value={v[k]}
                                      onChange={(e) => setV(i, { [k]: e.target.value })}
                                    />
                                  </label>
                                ))}
                              </div>
                            )}
                            {v.use && v.m === 'WeightTier' && (
                              <label className={t.miniOne}>
                                + per ton above this tier
                                <NumberInput
                                  decimals={2}
                                  className="form-field-box"
                                  value={v.extra}
                                  onChange={(e) => setV(i, { extra: e.target.value })}
                                />
                              </label>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Text
                id="rf-remark"
                label="Remark printed on the quotation (optional)"
                value={f.remark}
                ph="e.g. As per receipt"
                on={(v) => setF({ ...f, remark: v })}
              />
              <label className={w.check}>
                <input
                  type="checkbox"
                  checked={f.optional}
                  onChange={(e) => setF({ ...f, optional: e.target.checked })}
                />
                <span>
                  Optional{' '}
                  <small>
                    Added to a shipment estimate only when staff tick it (like Missing insurance).
                  </small>
                </span>
              </label>
              {rateWarnings(toValues(f)).map((x, i) => (
                <p key={i} className={w.warn}>
                  {x}
                </p>
              ))}
              <Errors list={errs} error={save.error} />
              <div className={w.actions}>
                <button type="button" className="filter-btn" onClick={closeRate}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-create-submit"
                  disabled={save.isPending}
                  onClick={() => void onSave()}
                >
                  Save rate
                </button>
              </div>
            </Modal>
          )}
        </section>
      )}
    </>
  );
}

/* ------------------------------ Factories ------------------------------ */

interface FactoryForm {
  id: string | null;
  clientId: string;
  name: string;
  address: string;
  isActive: boolean;
}
const factoryForm = (x?: Factory): FactoryForm => ({
  id: x?.id ?? null,
  clientId: x?.clientId ?? '',
  name: x?.name ?? '',
  address: x?.address ?? '',
  isActive: x?.isActive ?? true,
});

/**
 * Factories goods are trucked to / from. A trucking rate can name one (Setup › Rates), and the
 * quotation then prints it: "TRUCKING FEE (SPORTLINE – Bati, Takeo)". Any client's shipment can
 * go to any factory (a Sportline shipment trucked to VFL uses the VFL factory's price).
 */
function Factories() {
  const { can } = useAuth();
  const toast = useToast();
  const write = can('quotations:write');
  const lookups = useLookups();
  const factories = useFactories();
  const rates = useQuotationRates();
  const [f, setF] = useState<FactoryForm | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  // Stable, so the pop-up doesn't re-run its focus effect (and steal focus) on every keystroke.
  const close = useCallback(() => setF(null), []);
  const save = useApiMutation(
    (b: { id: string | null; body: unknown }) =>
      b.id
        ? api<Factory>(`/quotations/factories/${b.id}`, { method: 'PUT', json: b.body })
        : api<Factory>('/quotations/factories', { method: 'POST', json: b.body }),
    [['quotations']],
  );
  const client = (id: string) => lookups.data?.clients.find((c) => c.id === id);
  const priced = (id: string) => (rates.data ?? []).filter((r) => r.factoryId === id).length;
  const onSave = async () => {
    if (!f) return;
    const body = {
      clientId: f.clientId,
      name: f.name.trim(),
      address: f.address.trim() || null,
      isActive: f.isActive,
    };
    const e = issues(factoryInputSchema.safeParse(body));
    setErrs(e);
    if (e.length) return;
    await save.mutateAsync({ id: f.id, body });
    toast('Factory saved.');
    setF(null);
  };
  return (
    <>
      <div className={t.listHead}>
        <p className={w.meta}>
          Factories goods are trucked to or from. Give a trucking rate its factory in Rates, and the
          quotation names it, e.g. TRUCKING FEE (SPORTLINE – Bati, Takeo).
        </p>
        {write && (
          <button
            type="button"
            className="btn-create-submit"
            onClick={() => (setF(factoryForm()), setErrs([]))}
          >
            New factory
          </button>
        )}
      </div>
      {f && (
        <Modal title={f.id ? `Edit ${f.name}` : 'New factory'} onClose={close} width={640}>
          <div className={w.grid4}>
            <div className={w.field}>
              <label htmlFor="ff-client">Client (owner)</label>
              <select
                id="ff-client"
                className="form-select-box"
                value={f.clientId}
                onChange={(e) => {
                  const c = client(e.target.value);
                  setF({
                    ...f,
                    clientId: e.target.value,
                    address: f.address || (c && 'address' in c ? String(c.address ?? '') : ''),
                  });
                }}
              >
                <option value="">Choose…</option>
                {lookups.data?.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            <Text
              id="ff-name"
              label="Name (printed on quotations)"
              value={f.name}
              ph="SPORTLINE – Bati, Takeo"
              on={(v) => setF({ ...f, name: v })}
            />
          </div>
          <div className={w.field}>
            <label htmlFor="ff-address">Address</label>
            <textarea
              id="ff-address"
              className="form-field-box"
              rows={2}
              value={f.address}
              onChange={(e) => setF({ ...f, address: e.target.value })}
            />
          </div>
          <label className={w.check}>
            <input
              type="checkbox"
              checked={f.isActive}
              onChange={(e) => setF({ ...f, isActive: e.target.checked })}
            />
            <span>Available for new rates</span>
          </label>
          <Errors list={errs} error={save.error} />
          <div className={w.actions}>
            <button type="button" className="filter-btn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-create-submit"
              disabled={save.isPending}
              onClick={() => void onSave()}
            >
              Save factory
            </button>
          </div>
        </Modal>
      )}
      <ErrorBanner error={factories.error} />
      <div className={w.scroll}>
        <table className={t.list}>
          <thead>
            <tr>
              <th>Factory</th>
              <th>Client</th>
              <th>Address</th>
              <th>Rates</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {(factories.data ?? []).map((x) => (
              <tr key={x.id} data-editing={f?.id === x.id || undefined}>
                <td>
                  <strong>{x.name}</strong>
                </td>
                <td>{client(x.clientId)?.code ?? '—'}</td>
                <td>{x.address ?? ''}</td>
                <td>{priced(x.id) || ''}</td>
                <td>
                  <span className={t.status} data-on={x.isActive || undefined}>
                    {x.isActive ? 'Active' : 'Hidden'}
                  </span>
                </td>
                <td className={t.rowActions}>
                  {write && (
                    <button
                      type="button"
                      className="filter-btn"
                      onClick={() => (setF(factoryForm(x)), setErrs([]))}
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {factories.data?.length === 0 && (
              <tr>
                <td colSpan={6} className={w.meta}>
                  No factories yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
