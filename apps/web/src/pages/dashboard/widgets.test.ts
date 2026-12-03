import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useOverviewWidgets, WIDGETS } from './widgets';

beforeEach(() => localStorage.clear());

describe('Overview widgets', () => {
  it('shows needs attention, month totals and live tracking as it comes', () => {
    const w = renderHook(() => useOverviewWidgets('u1', false)).result.current;
    expect(WIDGETS.filter((d) => w.shown(d.id)).map((d) => d.id)).toEqual([
      'today',
      'kpis',
      'live',
    ]);
  });

  it('remembers a removed widget per user, and resets', () => {
    const { result } = renderHook(() => useOverviewWidgets('u1', true));
    act(() => result.current.toggle('live'));
    expect(result.current.shown('live')).toBe(false);
    expect(result.current.customized).toBe(true);

    expect(renderHook(() => useOverviewWidgets('u1', true)).result.current.shown('live')).toBe(
      false,
    );
    expect(renderHook(() => useOverviewWidgets('u3', true)).result.current.shown('live')).toBe(
      true,
    );

    act(() => result.current.reset());
    expect(result.current.shown('live')).toBe(true);
    expect(result.current.customized).toBe(false);
  });

  it('forgets choices for widgets that no longer exist', () => {
    localStorage.setItem('gs:overview-widgets:u1', JSON.stringify({ map: true, ports: false }));
    expect(renderHook(() => useOverviewWidgets('u1', true)).result.current.customized).toBe(false);
  });
});
