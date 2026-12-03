import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import s from './Dialog.module.css';

/**
 * The app's pop-ups, in place of the browser's confirm / prompt / alert: a centred card with
 * a coloured icon, a title, the message and the buttons. Call from anywhere:
 *
 *   if (!(await confirmDialog(`Delete “${d.title}”?`))) return;
 *   const reason = await promptDialog('Why is it being cancelled?');
 *   await alertDialog({ tone: 'success', title: 'Saved', message: '…' });
 *
 * <DialogHost /> (mounted once, in main.tsx) shows them one at a time.
 */
export type DialogTone = 'danger' | 'warning' | 'success' | 'info';

export interface DialogOptions {
  title?: string;
  message?: ReactNode;
  tone?: DialogTone;
  okLabel?: string;
  cancelLabel?: string;
}

type Pending =
  | { kind: 'confirm'; opts: DialogOptions; resolve: (v: boolean) => void }
  | {
      kind: 'prompt';
      opts: DialogOptions & { defaultValue?: string; placeholder?: string };
      resolve: (v: string | null) => void;
    }
  | { kind: 'alert'; opts: DialogOptions; resolve: () => void };

let queue: (Pending & { id: number })[] = [];
let nextId = 1;
let notify: (() => void) | null = null;
const push = (p: Pending) => {
  queue = [...queue, { ...p, id: nextId++ } as Pending & { id: number }];
  notify?.();
};

const DANGER = /^(delete|remove|discard|cancel|leave|void|reset|clear)\b|can.t be undone/i;
/** "Delete …?" → danger with a "Delete" button; anything else is a plain question. */
function infer(message: string): DialogOptions {
  const verb = /^(delete|remove|discard|leave|reset|clear)\b/i.exec(message.trim())?.[1];
  const danger = DANGER.test(message.trim());
  return {
    tone: danger ? 'danger' : 'info',
    title: danger ? 'Are you sure?' : 'Please confirm',
    message,
    okLabel: verb ? verb.charAt(0).toUpperCase() + verb.slice(1).toLowerCase() : 'OK',
  };
}
const opts = (o: string | DialogOptions): DialogOptions =>
  typeof o === 'string' ? infer(o) : { tone: 'info', ...o };

/** Yes / no. Resolves true for OK, false for Cancel, Esc or a click outside. */
export function confirmDialog(o: string | DialogOptions): Promise<boolean> {
  return new Promise((resolve) => push({ kind: 'confirm', opts: opts(o), resolve }));
}

/** Asks for text. Resolves the text typed (trimmed by the caller if needed), or null. */
export function promptDialog(
  o: string | (DialogOptions & { placeholder?: string }),
  defaultValue = '',
): Promise<string | null> {
  const base =
    typeof o === 'string'
      ? {
          ...infer(o),
          // A question asking for a reason is about cancelling / deleting: danger.
          tone: /cancel|delet|void|why/i.test(o) ? ('danger' as const) : ('info' as const),
          title: undefined,
          okLabel: 'OK',
        }
      : { tone: 'info' as const, ...o };
  return new Promise((resolve) =>
    push({ kind: 'prompt', opts: { ...base, defaultValue }, resolve }),
  );
}

/** A message with one OK button. */
export function alertDialog(o: string | DialogOptions): Promise<void> {
  const base = typeof o === 'string' ? { tone: 'info' as const, title: 'Notice', message: o } : o;
  return new Promise((resolve) => push({ kind: 'alert', opts: base, resolve }));
}

const ICON: Record<DialogTone, ReactNode> = {
  danger: <path d="M8 8l8 8M16 8l-8 8" />,
  warning: <path d="M12 7v6M12 16.5h.01" />,
  success: <path d="m7 12.5 3.2 3.2L17 9" />,
  info: <path d="M12 11v5M12 7.5h.01" />,
};

function Card({ p, onDone }: { p: Pending; onDone: () => void }) {
  const tone = p.opts.tone ?? 'info';
  const [text, setText] = useState(p.kind === 'prompt' ? (p.opts.defaultValue ?? '') : '');
  const okRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const finish = (ok: boolean) => {
    if (p.kind === 'confirm') p.resolve(ok);
    else if (p.kind === 'prompt') p.resolve(ok ? text : null);
    else p.resolve();
    onDone();
  };

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (p.kind === 'prompt' ? inputRef.current : okRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = p.opts.title;
  return (
    <div className={s.overlay} onMouseDown={(e) => e.target === e.currentTarget && finish(false)}>
      <div
        className={s.card}
        data-tone={tone}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title ? 'gs-dialog-title' : undefined}
        aria-describedby="gs-dialog-message"
      >
        <span className={s.icon} aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="34"
            height="34"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {ICON[tone]}
          </svg>
        </span>
        {title && (
          <h2 id="gs-dialog-title" className={s.title}>
            {title}
          </h2>
        )}
        {p.opts.message && (
          <div id="gs-dialog-message" className={s.message}>
            {p.opts.message}
          </div>
        )}
        {p.kind === 'prompt' && (
          <textarea
            ref={inputRef}
            className={s.input}
            rows={2}
            value={text}
            placeholder={p.opts.placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                finish(true);
              }
            }}
            aria-label={typeof p.opts.message === 'string' ? p.opts.message : 'Your answer'}
          />
        )}
        <div className={s.actions}>
          {p.kind !== 'alert' && (
            <button type="button" className={s.cancel} onClick={() => finish(false)}>
              {p.opts.cancelLabel ?? 'Cancel'}
            </button>
          )}
          <button ref={okRef} type="button" className={s.ok} onClick={() => finish(true)}>
            {p.opts.okLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shows the waiting pop-ups one at a time. Mount once at the app root. */
export function DialogHost() {
  const [, setTick] = useState(0);
  useEffect(() => {
    notify = () => setTick((n) => n + 1);
    return () => {
      notify = null;
    };
  }, []);
  const current = queue[0];
  if (!current) return null;
  return createPortal(
    <Card
      key={current.id}
      p={current}
      onDone={() => {
        queue = queue.slice(1);
        setTick((n) => n + 1);
      }}
    />,
    document.body,
  );
}
