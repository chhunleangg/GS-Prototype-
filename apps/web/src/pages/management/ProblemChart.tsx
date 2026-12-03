import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { InsightChart, Unit } from './insights';
import k from './ProblemChart.module.css';

const RED = '#E11D48';
const BLUE = '#3B82F6';
const GREY = '#94A3B8';
const GREEN = '#10B981';

const fmt = (unit: Unit) => (v: number) =>
  unit === '%'
    ? `${Math.round(v * 10) / 10}%`
    : unit === '$'
      ? Math.abs(v) >= 1000
        ? `$${(v / 1000).toFixed(1)}k`
        : `$${Math.round(v)}`
      : v.toLocaleString();
const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11, fill: 'var(--text-tertiary)' },
};
const tip = {
  contentStyle: {
    background: 'var(--bg-surface-elevated)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 8,
    fontSize: 12,
  },
  cursor: { fill: 'var(--bg-subtle)' },
};

/**
 * A problem drawn so it reads at a glance: the bad values in red, the rest grey, and the
 * target as a green dashed line.
 */
export function ProblemChart({ chart }: { chart: InsightChart }) {
  const f = fmt(chart.unit);
  if (chart.kind === 'compare') {
    const data = chart.rows.map((r) => ({ ...r }));
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 4" />
          <XAxis dataKey="label" {...axis} />
          <YAxis {...axis} width={46} tickFormatter={f} />
          <Tooltip {...tip} formatter={(v: number) => f(v)} />
          <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
          <Bar dataKey="before" name={chart.before} fill={GREY} radius={[4, 4, 0, 0]}>
            <LabelList
              dataKey="before"
              position="top"
              formatter={f}
              fontSize={10}
              fill="var(--text-tertiary)"
            />
          </Bar>
          <Bar dataKey="now" name={chart.now} radius={[4, 4, 0, 0]}>
            {data.map((r) => (
              <Cell key={r.label} fill={r.now < r.before ? RED : BLUE} />
            ))}
            <LabelList
              dataKey="now"
              position="top"
              formatter={f}
              fontSize={10}
              fill="var(--text-primary)"
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  }

  const max = Math.max(...chart.points.map((p) => p.value), chart.target ?? 0);
  const domain: [number, number] = [
    0,
    chart.unit === '%' ? Math.max(100, max) : Math.ceil(max * 1.15),
  ];
  const target = chart.target != null && (
    <ReferenceLine
      {...(chart.kind === 'bar' && chart.horizontal ? { x: chart.target } : { y: chart.target })}
      stroke={GREEN}
      strokeDasharray="5 4"
      strokeWidth={1.5}
    />
  );

  const key = chart.target != null && (
    <div className={k.key}>
      <i className={k.dash} />
      {chart.targetLabel ?? 'Target'} {f(chart.target)}
      <i className={k.bad} />
      Problem
    </div>
  );

  if (chart.kind === 'line')
    return (
      <div className={k.wrap}>
        {key}
        <div className={k.chart}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chart.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 4" />
              <XAxis dataKey="label" {...axis} />
              <YAxis
                {...axis}
                width={40}
                domain={chart.unit === '%' ? ['auto', 'auto'] : domain}
                tickFormatter={f}
              />
              <Tooltip {...tip} formatter={(v: number) => f(v)} />
              {target}
              <Line
                dataKey="value"
                name="Value"
                stroke={BLUE}
                strokeWidth={2}
                isAnimationActive={false}
                dot={(p: { cx?: number; cy?: number; index?: number }) => {
                  const bad = chart.points[p.index ?? 0]?.bad;
                  return (
                    <circle
                      key={p.index}
                      cx={p.cx}
                      cy={p.cy}
                      r={bad ? 5 : 3}
                      fill={bad ? RED : BLUE}
                      stroke="var(--bg-surface)"
                      strokeWidth={1.5}
                    />
                  );
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    );

  const horizontal = !!chart.horizontal;
  return (
    <div className={k.wrap}>
      {key}
      <div className={k.chart}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chart.points}
            layout={horizontal ? 'vertical' : 'horizontal'}
            margin={{ top: horizontal ? 4 : 16, right: horizontal ? 40 : 8, left: 0, bottom: 0 }}
          >
            <CartesianGrid
              vertical={horizontal}
              horizontal={!horizontal}
              stroke="var(--border-subtle)"
              strokeDasharray="4 4"
            />
            {horizontal ? (
              <>
                <XAxis type="number" {...axis} domain={domain} tickFormatter={f} />
                <YAxis type="category" dataKey="label" {...axis} width={86} />
              </>
            ) : (
              <>
                <XAxis dataKey="label" {...axis} />
                <YAxis {...axis} width={44} domain={domain} tickFormatter={f} />
              </>
            )}
            <Tooltip {...tip} formatter={(v: number) => f(v)} />
            {target}
            <Bar
              dataKey="value"
              name="Value"
              radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
              maxBarSize={horizontal ? 18 : 56}
              isAnimationActive={false}
            >
              {chart.points.map((p) => (
                <Cell key={p.label} fill={p.bad ? RED : GREY} />
              ))}
              <LabelList
                dataKey="value"
                position={horizontal ? 'right' : 'top'}
                formatter={f}
                fontSize={11}
                fill="var(--text-primary)"
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
