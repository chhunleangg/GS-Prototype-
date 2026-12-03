import { useEffect, useState } from 'react';
import { CLEARANCE_STATUS_LABEL, type ClearanceStatusRow } from '@gs/shared';
import { ChartState } from '../dashboard/parts';
import s from './ShareCards.module.css';

/*
 * Analytics → Import vs Export Share and Customs Clearance Status. A segmented ring and
 * segmented bars that draw in on load, numbers that count up, and hover focus that dims
 * the other parts. Import vs Export uses Monthly Shipment Volume's cyan and blue, with flat
 * (square-ended) segments.
 */

export const IMPORT = 'var(--accent-cyan)';
export const EXPORT = 'var(--accent-blue)';
const CLEARANCE_TONE = {
  CLEARED: 'var(--accent-primary)',
  IN_PROGRESS: 'var(--accent-blue)',
  PENDING: 'var(--accent-amber)',
  EXCEPTION: 'var(--accent-rose)',
} as const;

const pct = (v: number, of: number) => (of ? (v / of) * 100 : 0);
const fmtPct = (v: number, of: number) => `${pct(v, of).toFixed(1)}%`;

/** Counts from 0 up to `value` (ease-out, ~0.7s); jumps straight there for reduced motion. */
export function useCountUp(value: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setN(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      setN(Math.round(value * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return n;
}

export function Count({
  value,
  format = (n) => n.toLocaleString(),
}: {
  value: number;
  format?: (n: number) => string;
}) {
  return <>{format(useCountUp(value))}</>;
}

/** One thin bar split into flat segments, each growing in from the left. */
function SegBar({
  parts,
  active,
  onActive,
}: {
  parts: { key: string; value: number; color: string; label: string }[];
  active: number | null;
  onActive: (i: number | null) => void;
}) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  return (
    <div className={s.segBar} role="img" aria-label="Share breakdown">
      {parts.map((p, i) =>
        p.value > 0 ? (
          <span
            key={p.key}
            className={s.seg}
            title={`${p.label}: ${p.value.toLocaleString()} · ${fmtPct(p.value, total)}`}
            data-dim={active !== null && active !== i ? '' : undefined}
            style={{
              flexGrow: p.value,
              background: p.color,
              animationDelay: `${i * 90}ms`,
            }}
            onMouseEnter={() => onActive(i)}
            onMouseLeave={() => onActive(null)}
          />
        ) : null,
      )}
    </div>
  );
}

export function ClearanceCard({
  rows,
  loading,
  error,
}: {
  rows: ClearanceStatusRow[] | undefined;
  loading: boolean;
  error: unknown;
}) {
  const [active, setActive] = useState<number | null>(null);
  const list = (rows ?? []).map((r) => ({
    key: r.status,
    label: CLEARANCE_STATUS_LABEL[r.status],
    value: r.count,
    color: CLEARANCE_TONE[r.status],
  }));
  const total = list.reduce((t, r) => t + r.value, 0);
  const cleared = list.find((r) => r.key === 'CLEARED')?.value ?? 0;
  const open = total - cleared;
  const clearedPct = pct(cleared, total);

  return (
    <div className="card">
      <div className="an-section-title-row">
        <div>
          <h3>Customs Clearance Status</h3>
          <div className="an-section-sub">Clearance stage of every shipment in the period.</div>
        </div>
      </div>
      <ChartState loading={loading} error={error} empty={!total} height={180}>
        <div className={s.clearBody} key={total}>
          <div className={s.headline}>
            <span className={s.bigValue}>
              {/* Counted in tenths so the percent climbs with one decimal. */}
              <Count
                value={Math.round(clearedPct * 10)}
                format={(n) => `${(n / 10).toFixed(1)}%`}
              />
            </span>
            <div className={s.headlineText}>
              <b>cleared</b>
              <span>
                {cleared.toLocaleString()} of {total.toLocaleString()} shipments
              </span>
            </div>
            <span className={s.pill} data-warn={open ? '' : undefined}>
              {open ? `${open.toLocaleString()} still open` : 'All clear'}
            </span>
          </div>

          <SegBar parts={list} active={active} onActive={setActive} />

          <div className={s.statusGrid}>
            {list.map((r, i) => (
              <div
                key={r.key}
                className={s.status}
                data-active={active === i ? '' : undefined}
                data-dim={active !== null && active !== i ? '' : undefined}
                data-zero={r.value ? undefined : ''}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <span className={s.statusHead}>
                  <span className={s.dot} style={{ background: r.color }} />
                  {r.label}
                </span>
                <span className={s.statusNums}>
                  <b>{r.value.toLocaleString()}</b>
                  <small>{fmtPct(r.value, total)}</small>
                </span>
                <span className={s.track}>
                  <span
                    className={s.fill}
                    style={{
                      width: `${Math.max(pct(r.value, total), r.value ? 1.5 : 0)}%`,
                      background: r.color,
                      animationDelay: `${150 + i * 80}ms`,
                    }}
                  />
                </span>
              </div>
            ))}
          </div>
        </div>
      </ChartState>
    </div>
  );
}
