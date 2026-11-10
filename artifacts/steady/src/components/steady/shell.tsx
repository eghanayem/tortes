import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { Archive, CalendarClock, CalendarDays, CalendarRange, Clock3, FolderTree, ListChecks, MapPinned, Settings2, Sparkles } from 'lucide-react';
import { fmtClock, getBaseTitle, useTracker } from '@/lib/steady';
import { useNow } from '@/components/steady/bits';
import { AccountChip } from '@/components/steady/account-chip';
import { cn } from '@/lib/utils';
import { PlannedReviewQueue } from '@/components/steady/planned-review-queue';

const NAV = [
  { href: '/today', label: 'Today', icon: Clock3 },
  { href: '/sessions', label: 'Sessions', icon: ListChecks },
  { href: '/jobs', label: 'Jobs', icon: FolderTree },
  { href: '/planning', label: 'Planning', icon: CalendarRange },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/map', label: 'Map', icon: MapPinned },
  { href: '/schedules', label: 'Schedules', icon: CalendarClock },
  { href: '/insights', label: 'Insights', icon: Sparkles },
  { href: '/archive', label: 'Archive', icon: Archive },
  { href: '/settings', label: 'Settings', icon: Settings2 },
];

function ActiveChip() {
  const { data } = useTracker();
  const active = data?.activeSession ?? null;
  const activeBreak = data?.activeBreak ?? null;
  const now = useNow(!!active || !!activeBreak);
  const [location] = useLocation();
  const activity = active ? data?.jobs.find((a) => a.id === active.activityId) : undefined;
  const running = active ?? activeBreak;
  const elapsed = running ? (now - new Date(running.start).getTime()) / 1000 : 0;

  useEffect(() => {
    document.title = active
      ? `${fmtClock(elapsed)} · ${activity?.name ?? 'Clocked in'} · Tortes`
      : activeBreak
        ? `${fmtClock(elapsed)} · Break · Tortes`
      : getBaseTitle();
  }, [active, activeBreak, elapsed, activity?.name, location]);

  if (!active && !activeBreak) {
    return (
      <p className="text-xs leading-relaxed text-sidebar-foreground/55">
        Off the clock. Time stays untracked unless you start a break timer.
      </p>
    );
  }
  if (activeBreak) {
    return (
      <Link href="/today" className="block rounded-xl bg-chart-3/15 p-3" data-testid="link-active-break">
        <div className="text-xs text-sidebar-foreground/70">Break timer running</div>
        <div className="mt-1 font-mono text-xl tabular text-sidebar-foreground">{fmtClock(elapsed)}</div>
      </Link>
    );
  }
  return (
    <Link href="/today" className="block rounded-xl bg-sidebar-accent p-3" data-testid="link-active-timer">
      <div className="flex items-center gap-2 text-xs text-sidebar-foreground/70">
        <span className="relative flex size-2">
          <span className="breathe absolute inset-0 rounded-full bg-sidebar-primary" />
          <span className="relative size-2 rounded-full bg-sidebar-primary" />
        </span>
        {activity?.name ?? 'Clocked in'}
      </div>
      <div className="mt-1 font-mono text-xl tabular text-sidebar-foreground">{fmtClock(elapsed)}</div>
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return (
    <div className="min-h-[100dvh] md:grid md:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 z-30 bg-sidebar text-sidebar-foreground md:h-[100dvh] md:border-r md:border-sidebar-border">
        <div className="flex items-center justify-between px-5 py-4 md:block md:px-6 md:py-8">
          <Link href="/today" className="flex items-baseline gap-2" data-testid="link-home">
            <span className="font-display text-2xl font-medium tracking-tight">Tortes</span>
            <span className="size-1.5 rounded-full bg-sidebar-primary" />
          </Link>
          <p className="mt-1 hidden text-xs text-sidebar-foreground/55 md:block">your time, without the verdict</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3 md:pb-0">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = location.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                data-testid={`link-nav-${label.toLowerCase()}`}
                className={cn(
                  'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                  active
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                )}
              >
                <Icon className={cn('size-4', active && 'text-sidebar-primary')} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="absolute bottom-6 left-3 right-3 hidden space-y-3 md:block">
          <ActiveChip />
          <AccountChip />
        </div>
        <div className="px-3 pb-3 md:hidden"><AccountChip compact /></div>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-10 md:py-12">{children}</main>
      <PlannedReviewQueue />
    </div>
  );
}
