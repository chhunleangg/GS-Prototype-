import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { QuotationDetail, QuotationRow, QuotationTemplate } from '@gs/shared';
import { useAuth } from '../../auth/AuthProvider';
import { useQuotation, useQuotations, useQuotationTemplates } from '../../features/admin';
import { useLookups } from '../../features/hooks';
import { BackLink, backRow } from '../../components/BackLink';
import { ErrorBanner } from '../../components/ui';
import { Pill } from '../../components/StatusPill';
import { QUOTE_STATUS, serviceName } from '../QuotationsPage';
import { Editor } from './QuotationEditorPage';
import c from './QuotationClientPage.module.css';

/**
 * One client's quotations, one port at a time: pick a port / service above, and its quotation
 * opens below to manage (rates and extra charges for the client; for the Sales Manager also
 * our costs and margins). A port not quoted yet opens a new quotation for it.
 */
export function QuotationClientPage() {
  const { clientId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const lookups = useLookups();
  const templates = useQuotationTemplates();
  const list = useQuotations({ clientId, latestOnly: 'true', page: 1, pageSize: 200 });
  const client = lookups.data?.clients.find((x) => x.id === clientId);
  const rows = list.data?.data ?? [];
  const write = can('quotations:write');
  // Each port's latest rate quotation (one of several ports counts for each); estimates aren't rates.
  const byTemplate = new Map<string, QuotationRow>();
  for (const r of rows.filter((x) => x.kind === 'RATE_SHEET'))
    for (const k of r.sectionKeys) if (!byTemplate.has(k)) byTemplate.set(k, r);
  const all = templates.data ?? [];
  // The port shown: ?port=…, else the first one quoted.
  const port =
    params.get('port') ?? all.find((t) => byTemplate.has(t.key))?.key ?? all[0]?.key ?? '';
  const choose = (key: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (key) n.set('port', key);
        else n.delete('port');
        return n;
      },
      { replace: true },
    );
  const current = byTemplate.get(port);
  const template = all.find((t) => t.key === port);

  return (
    <section className="view active">
      <div className={`${backRow} ${c.top}`}>
        <BackLink to="/quotations" label="Quotations" />
        <div className={c.title}>
          <h2>{client?.name ?? 'Client'}</h2>
          <p>
            {client?.code && <b>{client.code}</b>} {rows.length} of {all.length} ports quoted ·{' '}
            {rows.reduce((n, r) => n + r.chargeCount, 0)} extra charges
            {can('quotations:cost') ? ' · costs shown (Sales Manager)' : ''}
          </p>
        </div>
      </div>

      <ErrorBanner error={list.error ?? templates.error} />

      {/* One port at a time: a tab per port (quoted ones with their status; the rest "+"). */}
      <div className={c.tabs} role="tablist" aria-label="Port / service">
        {all
          .filter((t) => byTemplate.has(t.key) || write)
          .map((t: QuotationTemplate) => {
            const r = byTemplate.get(t.key);
            const on = t.key === port;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                className={`${c.tab} ${on ? c.tabOn : ''} ${r ? '' : c.tabEmpty}`}
                title={`${serviceName(t.label)}${
                  r
                    ? ` · ${r.quoteNo}${r.version > 1 ? ` v${r.version}` : ''} · ${QUOTE_STATUS[r.status].label}`
                    : ' · not quoted yet'
                }`}
                onClick={() => choose(t.key)}
              >
                {r ? (
                  <span className={c.dot} data-tone={QUOTE_STATUS[r.status].tone} />
                ) : (
                  <span aria-hidden="true">+</span>
                )}
                {t.code || serviceName(t.label)}
              </button>
            );
          })}
      </div>
      {template && (
        <div className={c.portLine}>
          <b>{serviceName(template.label)}</b>
          {current ? (
            <Pill tone={QUOTE_STATUS[current.status].tone}>
              {QUOTE_STATUS[current.status].label}
            </Pill>
          ) : (
            <span className={c.newTag}>Not quoted yet · starts from the standard rates</span>
          )}
        </div>
      )}

      {list.isLoading || templates.isLoading ? (
        <div className={c.note}>Loading…</div>
      ) : current && current.sectionKeys.length > 1 ? (
        <div className={c.panel}>
          <p className={c.hint}>
            <b>{serviceName(template?.label ?? port)}</b> is quoted in {current.quoteNo}
            {current.version > 1 ? ` v${current.version}` : ''}, with {current.laneCodes.join(', ')}
            . <Link to={`/quotations/${current.id}`}>Open the quotation</Link>
          </p>
        </div>
      ) : current ? (
        <PortQuotation
          key={current.id}
          id={current.id}
          templates={all}
          onSaved={(q) => choose(q.templateKey)}
          onDeleted={() => choose('')}
        />
      ) : template && write ? (
        <div className={c.panel}>
          <Editor
            key={`new-${port}`}
            templates={all}
            embedded
            presetClientId={clientId}
            presetTemplate={port}
            onSaved={(q) => choose(q.templateKey)}
          />
        </div>
      ) : (
        <div className={c.note}>
          No quotation for this port. <Link to="/quotations">Back to quotations</Link>
        </div>
      )}
    </section>
  );
}

/** The chosen port's quotation, managed in place. */
function PortQuotation({
  id,
  templates,
  onSaved,
  onDeleted,
}: {
  id: string;
  templates: QuotationTemplate[];
  onSaved: (q: QuotationDetail) => void;
  onDeleted: () => void;
}) {
  const q = useQuotation(id);
  if (q.isLoading) return <div className={c.note}>Loading quotation…</div>;
  if (q.error || !q.data) return <ErrorBanner error={q.error} />;
  return (
    <div className={c.panel}>
      <Editor
        key={`${q.data.id}-${q.data.status}`}
        quote={q.data}
        templates={templates}
        embedded
        onSaved={onSaved}
        onDeleted={onDeleted}
      />
    </div>
  );
}
