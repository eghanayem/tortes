import './_group.css';
import {
  Archive,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clock3,
  Ellipsis,
  FolderTree,
  ListChecks,
  MapPinned,
  Play,
  Settings2,
  Sparkles,
  Square,
} from 'lucide-react';

const nav = [
  { label: 'Today', icon: Clock3, active: true },
  { label: 'Sessions', icon: ListChecks },
  { label: 'Jobs', icon: FolderTree },
  { label: 'Planning', icon: CalendarRange },
  { label: 'Calendar', icon: CalendarDays },
  { label: 'Map', icon: MapPinned },
  { label: 'Schedules', icon: CalendarClock },
  { label: 'Insights', icon: Sparkles },
  { label: 'Archive', icon: Archive },
  { label: 'Settings', icon: Settings2 },
];

function ActionButton({
  children,
  variant = 'primary',
}: {
  children: React.ReactNode;
  variant?: 'primary' | 'outline' | 'ghost';
}) {
  const styles = {
    primary: 'border border-primary bg-primary text-primary-foreground hover:brightness-105',
    outline: 'border border-input bg-card text-foreground hover:bg-muted',
    ghost: 'border border-transparent text-foreground hover:bg-muted',
  };

  return (
    <button
      type="button"
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${styles[variant]}`}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  aside,
  children,
}: {
  title?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_0_hsl(36_30%_80%/0.6),0_12px_30px_-18px_hsl(190_40%_20%/0.25)] md:p-6">
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="font-display text-xl font-medium">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

function JobRow({
  name,
  today,
  week,
  nested = false,
}: {
  name: string;
  today: string;
  week: string;
  nested?: boolean;
}) {
  return (
    <li className="group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-muted">
      {nested && <span className="text-muted-foreground/60">↳</span>}
      <span className="size-2.5 shrink-0 rounded-full bg-chart-2" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
      <span className="whitespace-nowrap font-mono text-xs tabular text-muted-foreground">
        {today} · {week}
      </span>
      <button
        type="button"
        aria-label={`Start ${name}`}
        className="inline-flex h-8 min-w-14 shrink-0 items-center justify-center gap-1 rounded-lg border border-primary/20 bg-primary/5 px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
      >
        <Play className="size-3 fill-current" />
        start
      </button>
    </li>
  );
}

function WeekBar({
  day,
  focus,
  obligation,
  today,
}: {
  day: string;
  focus: number;
  obligation: number;
  today?: boolean;
}) {
  return (
    <li className="grid grid-cols-[3rem_1fr_4.5rem] items-center gap-3 text-xs">
      <span className={`font-medium ${today ? 'text-primary' : ''}`}>{day}</span>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary" style={{ width: `${focus}%` }} />
        <div className="h-full bg-chart-2" style={{ width: `${obligation}%` }} />
      </div>
      <span className="text-right font-mono tabular text-muted-foreground">
        {today ? '3h 12m' : '2h 40m'}
      </span>
    </li>
  );
}

export function Current() {
  return (
    <div className="tortes-current min-h-screen md:grid md:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 z-30 bg-sidebar text-sidebar-foreground md:h-screen md:border-r md:border-sidebar-border">
        <div className="flex items-center justify-between px-5 py-4 md:block md:px-6 md:py-8">
          <a href="#" className="flex items-baseline gap-2">
            <span className="font-display text-2xl font-medium tracking-tight">Tortes</span>
            <span className="size-1.5 rounded-full bg-sidebar-primary" />
          </a>
          <p className="mt-1 hidden text-xs text-sidebar-foreground/55 md:block">
            your time, without the verdict
          </p>
        </div>

        <nav aria-label="Primary navigation" className="hidden gap-1 px-3 md:flex md:flex-col">
          {nav.map(({ label, icon: Icon, active }) => (
            <a
              key={label}
              href="#"
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
              }`}
            >
              <Icon className={`size-4 ${active ? 'text-sidebar-primary' : ''}`} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>

        <div className="absolute bottom-6 left-3 right-3 hidden space-y-3 md:block">
          <div className="block rounded-xl bg-sidebar-accent p-3">
            <div className="text-xs text-sidebar-foreground/70">Off the clock</div>
            <div className="mt-1 font-mono text-xl tabular">00:00:00</div>
          </div>
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <div className="grid size-8 place-items-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              Y
            </div>
            <div>
              <p className="text-sm font-medium">Your account</p>
              <p className="text-xs text-sidebar-foreground/55">Personal workspace</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1 px-2 pb-2 md:hidden">
          {nav.filter((item) => ['Today', 'Sessions', 'Jobs', 'Calendar'].includes(item.label)).map(({ label, icon: Icon, active }) => (
            <a
              key={label}
              href="#"
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11px] ${
                active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/70'
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </a>
          ))}
          <button
            type="button"
            className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11px] text-sidebar-foreground/70"
          >
            <Ellipsis className="size-4" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-10 md:py-12">
        <header className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-foreground/80">
              Tuesday, November 18
            </p>
            <h1 className="mt-1 font-display text-4xl font-medium tracking-tight md:text-5xl">
              Today
            </h1>
          </div>
          <ActionButton variant="outline">+ New job</ActionButton>
        </header>

        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <div className="space-y-5">
            <Panel>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="size-2.5 rounded-full bg-chart-2" />
                Off the clock
              </div>
              <div className="mt-3 font-mono text-6xl font-medium tracking-tight tabular text-muted-foreground/50 md:text-7xl">
                00:00:00
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-muted-foreground">
                  Choose a job
                </div>
                <div className="rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-muted-foreground">
                  Session label (optional)
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <ActionButton>
                  <Play className="size-4 fill-current" />
                  Clock in
                </ActionButton>
                <ActionButton variant="outline">Session details (optional)</ActionButton>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Start from a recent session · Organic chemistry · 1h 07m · yesterday
              </p>
            </Panel>

            <Panel title="Focus routine" aside={<span className="text-xs text-muted-foreground">optional</span>}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Study blocks</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    25 min work · 5 min break · repeat
                  </p>
                </div>
                <ActionButton variant="outline">Choose routine</ActionButton>
              </div>
            </Panel>

            <Panel title="Break timer">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-3xl tabular">00:00</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Off-clock time stays untracked unless attributed to a job.
                  </p>
                </div>
                <ActionButton variant="outline">
                  <Play className="size-4 fill-current" />
                  Start break
                </ActionButton>
              </div>
            </Panel>
          </div>

          <div className="space-y-5">
            <Panel title="Jobs" aside={<span className="text-xs text-muted-foreground">today · this week</span>}>
              <ul className="-mx-2 space-y-0.5">
                <JobRow name="Classes" today="2h 10m" week="8h 30m" />
                <JobRow name="Organic chemistry" today="1h 07m" week="4h 12m" nested />
                <JobRow name="Computer science" today="1h 03m" week="4h 18m" nested />
                <JobRow name="Creative work" today="0m" week="3h 45m" />
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                Parent totals include sub-jobs. A running timer is folded in at each refresh.
              </p>
            </Panel>

            <Panel title="Count habits">
              <ul className="space-y-3">
                <li className="rounded-xl border border-input/70 bg-card/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">LeetCode problems · Computer science</span>
                    <span className="font-mono text-xs text-muted-foreground">1/2 problems</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">Add</span>
                    <div className="w-20 rounded-md border border-input px-3 py-1.5 font-mono text-sm">1</div>
                    <ActionButton variant="outline">Log problems</ActionButton>
                  </div>
                </li>
              </ul>
            </Panel>

            <Panel title="Check off today">
              <ul className="space-y-3 text-sm">
                <li className="flex items-center gap-3">
                  <span className="grid size-6 place-items-center rounded-md border-2 border-chart-2 bg-chart-2 text-white">✓</span>
                  <span className="flex-1 text-muted-foreground line-through">Morning stretch</span>
                  <span className="text-xs text-muted-foreground">Personal</span>
                </li>
                <li className="flex items-center gap-3">
                  <span className="size-6 rounded-md border-2 border-input" />
                  <span className="flex-1">Review lecture notes</span>
                  <span className="text-xs text-muted-foreground">Classes</span>
                </li>
              </ul>
            </Panel>

            <Panel title="This week" aside={<span className="text-xs text-muted-foreground">Nov 16 – 22</span>}>
              <div className="mb-4 flex gap-6 text-sm">
                <div><p className="text-xs text-muted-foreground">Focused</p><p className="font-display text-2xl">9h 24m</p></div>
                <div><p className="text-xs text-muted-foreground">Obligations</p><p className="font-display text-2xl">3h 18m</p></div>
              </div>
              <ul className="space-y-2">
                <WeekBar day="Sun" focus={35} obligation={20} />
                <WeekBar day="Mon" focus={72} obligation={24} />
                <WeekBar day="Tue" focus={46} obligation={18} today />
                <WeekBar day="Wed" focus={0} obligation={0} />
                <WeekBar day="Thu" focus={0} obligation={0} />
              </ul>
              <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" />focused</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-chart-2" />obligation</span>
              </div>
            </Panel>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between rounded-2xl border border-border bg-card/60 px-4 py-3 text-xs text-muted-foreground">
          <span>Your record stays yours.</span>
          <span className="flex items-center gap-1.5"><Square className="size-3" />Nothing is judged or scored.</span>
          <span className="hidden items-center gap-1.5 md:flex"><ArrowRight className="size-3" />Return when you’re ready.</span>
        </div>
      </main>
    </div>
  );
}
