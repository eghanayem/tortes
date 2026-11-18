import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { GoalPeriod, GoalTarget, JobDay } from '@workspace/api-client-react';
import { STATUS_META } from '@/components/steady/job-bits';
import { fmtDay, fmtPeriod, fmtPeriodTick, type PERIOD_LABEL } from '@/lib/steady';

type Period = keyof typeof PERIOD_LABEL;

function unitFor(maxMinutes: number) {
  return maxMinutes >= 180 ? { div: 60, label: 'hours' } : { div: 1, label: 'minutes' };
}

function TipBox({ title, minutes, status, extra }: { title: string; minutes: number; status: string; extra?: string }) {
  return (
    <div className="rounded-lg border border-popover-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-medium">{title}</p>
      <p className="font-mono tabular">{Math.round(minutes * 10) / 10} min</p>
      <p className="text-muted-foreground">{status}{extra ? ` · ${extra}` : ''}</p>
    </div>
  );
}

const axis = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };

export function DaysChart({ days, color }: { days: JobDay[]; color: string }) {
  const rows = days.map((d) => ({ date: d.date, minutes: d.seconds / 60, status: d.status }));
  const max = Math.max(0, ...rows.map((r) => r.minutes));
  const u = unitFor(max);
  return (
    <div className="h-56 w-full" data-testid="chart-days">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
          <XAxis dataKey="date" tick={axis} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} minTickGap={18} tickFormatter={(d: string) => fmtDay(d, { month: 'short', day: 'numeric' })} />
          <YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, 'auto']} width={44} tickFormatter={(v: number) => `${Math.round((v / u.div) * 10) / 10}${u.div === 60 ? 'h' : 'm'}`} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as (typeof rows)[number];
            return <TipBox title={fmtDay(p.date, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })} minutes={p.minutes} status={STATUS_META[p.status].label} />;
          }} />
          <Bar dataKey="minutes" radius={[4, 4, 0, 0]} maxBarSize={22}>
            {rows.map((r) => <Cell key={r.date} fill={r.status === 'inactive' || r.status === 'reference' ? color : STATUS_META[r.status].fill} fillOpacity={r.status === 'inactive' ? 0.55 : 1} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="mt-1 text-[11px] text-muted-foreground">Vertical axis in {u.label}, starting at zero. Bar color shows that day’s status, as of that day.</p>
    </div>
  );
}

const ROLE_STROKE: Record<GoalTarget['role'], string> = {
  minimum: 'hsl(var(--primary))',
  maximum: 'hsl(var(--chart-2))',
  reference: 'hsl(var(--muted-foreground))',
};

export function GoalHistoryChart({ history, targets, period, color }: { history: GoalPeriod[]; targets: GoalTarget[]; period: Period; color: string }) {
  const rows = history.map((h, i) => ({ ...h, key: `${h.periodStart}-${i}`, minutes: h.seconds / 60 }));
  const max = Math.max(0, ...rows.map((r) => r.minutes), ...targets.map((t) => t.minutes));
  const u = unitFor(max);
  return (
    <div className="h-44 w-full" data-testid="chart-goal-history">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
          <XAxis dataKey="periodStart" tick={axis} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} minTickGap={14}
            tickFormatter={(d: string) => fmtPeriodTick(d, period)} />
          <YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, Math.ceil(max * 1.1) || 1]} width={44} tickFormatter={(v: number) => `${Math.round((v / u.div) * 10) / 10}${u.div === 60 ? 'h' : 'm'}`} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as (typeof rows)[number];
            return <TipBox title={fmtPeriod(p.periodStart, p.periodEnd, period)} minutes={p.minutes} status={STATUS_META[p.status].label} extra={p.closed ? 'closed' : 'in progress'} />;
          }} />
          {targets.map((t, i) => (
            <ReferenceLine key={i} y={t.minutes} stroke={ROLE_STROKE[t.role]} strokeDasharray={t.role === 'reference' ? '2 4' : '6 3'} ifOverflow="extendDomain" />
          ))}
          <Bar dataKey="minutes" radius={[4, 4, 0, 0]} maxBarSize={28}>
            {rows.map((r) => <Cell key={r.key} fill={r.status === 'reference' || r.status === 'inactive' ? color : STATUS_META[r.status].fill} fillOpacity={r.closed ? 1 : 0.5} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
        <span>Axis in {u.label} from zero; faded bar = current window.</span>
        {targets.map((t, i) => (
          <span key={i} className="flex items-center gap-1"><span className="inline-block h-0 w-3 border-t-2 border-dashed" style={{ borderColor: ROLE_STROKE[t.role] }} />{t.role}</span>
        ))}
      </div>
    </div>
  );
}

export function QuantityHistoryChart({
  history, unit, target, color, period,
}: { history: GoalPeriod[]; unit: string; target: number; color: string; period: Period }) {
  const rows = history.map((h, i) => ({
    ...h, key: `${h.periodStart}-${i}`, amount: h.quantity ?? 0,
  }));
  const max = Math.max(1, target, ...rows.map((r) => r.amount));
  return (
    <div className="h-44 w-full" data-testid="chart-quantity-history">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
          <XAxis dataKey="periodStart" tick={axis} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} minTickGap={14}
            tickFormatter={(d: string) => fmtPeriodTick(d, period)} />
          <YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, Math.ceil(max * 1.1)]} width={38} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const row = payload[0].payload as (typeof rows)[number];
            return (
              <div className="rounded-lg border border-popover-border bg-popover px-3 py-2 text-xs shadow-md">
                <p className="font-medium">{fmtPeriod(row.periodStart, row.periodEnd, period)}</p>
                <p className="font-mono tabular">{row.amount} {unit}</p>
                <p className="text-muted-foreground">{STATUS_META[row.status].label}{row.closed ? ' · closed' : ' · still open'}</p>
              </div>
            );
          }} />
          <ReferenceLine y={target} stroke={ROLE_STROKE.minimum} strokeDasharray="6 3" ifOverflow="extendDomain" />
          <Bar dataKey="amount" radius={[4, 4, 0, 0]} maxBarSize={28}>
            {rows.map((r) => <Cell key={r.key} fill={r.status === 'inactive' || r.status === 'reference' ? color : STATUS_META[r.status].fill} fillOpacity={r.closed ? 1 : 0.5} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="mt-1 text-[11px] text-muted-foreground">Each bar is one {unit} total in its native goal period. Dashed line marks {target} {unit}.</p>
    </div>
  );
}
