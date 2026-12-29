import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { Archive, CalendarClock, CalendarDays, CalendarRange, Clock3, Ellipsis, FolderTree, ListChecks, MapPinned, Sparkles } from 'lucide-react';
import { fmtClock, getBaseTitle, useTracker } from '@/lib/steady';
import { useNow } from '@/components/steady/bits';
import { AccountChip } from '@/components/steady/account-chip';
import { cn } from '@/lib/utils';
import { PlannedReviewQueue } from '@/components/steady/planned-review-queue';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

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
];

const MOBILE_PRIMARY_NAV = NAV.filter(({ href }) => ['/today', '/sessions', '/jobs', '/calendar'].includes(href));
const MOBILE_MORE_NAV = NAV.filter(({ href }) => !MOBILE_PRIMARY_NAV.some((item) => item.href === href));

function routeIsActive(location: string, href: string) {
  const pathname = location.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') || '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function ActiveChip({ compact = false }: { compact?: boolean }) {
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
      <p className={cn('text-xs leading-relaxed text-sidebar-foreground/55', compact && 'truncate text-[11px]')}>
        <span title="Time stays untracked unless you start a break timer.">Off the clock</span>
      </p>
    );
  }
  if (activeBreak) {
    return (
      <Link
        href="/today"
        className={cn('block rounded-xl bg-chart-3/15 p-3', compact && 'flex items-center justify-between gap-2 rounded-lg px-2 py-1.5')}
        aria-label="Break timer running"
        data-testid="link-active-break"
      >
        <div className={cn('text-xs text-sidebar-foreground/70', compact && 'truncate')}>{compact ? 'Break timer' : 'Break timer running'}</div>
        <div className={cn('mt-1 font-mono text-xl tabular text-sidebar-foreground', compact && 'mt-0 text-sm')} aria-hidden="true">{fmtClock(elapsed)}</div>
      </Link>
    );
  }
  return (
    <Link
      href="/today"
      className={cn('block rounded-xl bg-sidebar-accent p-3', compact && 'flex items-center justify-between gap-2 rounded-lg px-2 py-1.5')}
      aria-label={`Clocked in to ${activity?.name ?? 'a job'}`}
      data-testid="link-active-timer"
    >
      <div className={cn('flex min-w-0 items-center gap-2 text-xs text-sidebar-foreground/70', compact && 'truncate')}>
        {!compact && (
          <span className="relative flex size-2 shrink-0">
            <span className="breathe absolute inset-0 rounded-full bg-sidebar-primary" />
            <span className="relative size-2 rounded-full bg-sidebar-primary" />
          </span>
        )}
        <span className="truncate">{activity?.name ?? 'Clocked in'}</span>
      </div>
      <div className={cn('mt-1 font-mono text-xl tabular text-sidebar-foreground', compact && 'mt-0 shrink-0 text-sm')} aria-hidden="true">{fmtClock(elapsed)}</div>
    </Link>
  );
}

function destinationLabel(location: string) {
  const pathname = location.split(/[?#]/, 1)[0] || '/';
  const nav = NAV.find(({ href }) => routeIsActive(pathname, href));
  if (nav) return nav.label;
  if (pathname.startsWith('/jobs/')) return 'Job';
  if (pathname === '/settings') return 'Settings';
  if (pathname === '/account') return 'Account';
  return 'Page';
}

export function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const pathname = location.split(/[?#]/, 1)[0] || '/';
  const mainRef = useRef<HTMLElement>(null);
  const previousPathname = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    // Skip the first render, and ignore query/hash-only changes (filters on
    // the same page keep their focus). Back/forward change the pathname too,
    // so they are announced and focused the same way.
    if (previousPathname.current === null || previousPathname.current === pathname) {
      previousPathname.current = pathname;
      return;
    }
    previousPathname.current = pathname;
    setAnnouncement(`${destinationLabel(pathname)} page`);
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);
  const activeMoreDestination = MOBILE_MORE_NAV.find(({ href }) => routeIsActive(location, href));
  return (
    <div className="min-h-[100dvh] md:grid md:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 z-30 bg-sidebar text-sidebar-foreground md:flex md:h-[100dvh] md:flex-col md:border-r md:border-sidebar-border">
        <div className="flex items-center justify-between px-5 py-4 md:block md:shrink-0 md:px-6 md:py-8">
          <Link href="/today" className="flex items-baseline gap-2" data-testid="link-home">
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">Tortes</span>
            <span className="size-1.5 rounded-full bg-sidebar-primary" />
          </Link>
          <p className="mt-1 hidden text-xs tracking-[0.01em] text-sidebar-foreground/55 md:block">your time, without the verdict</p>
        </div>
        <nav aria-label="Primary navigation" className="hidden min-h-0 gap-1 overflow-y-auto px-3 md:flex md:flex-1 md:flex-col md:pb-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = routeIsActive(location, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                data-testid={`link-nav-${label.toLowerCase()}`}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors',
                  active
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-sm'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                )}
              >
                <Icon className={cn('size-4', active && 'text-sidebar-primary')} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden shrink-0 space-y-3 px-3 pb-6 md:mt-auto md:block">
          <ActiveChip />
          <AccountChip />
        </div>
        <div className="md:hidden">
          <nav aria-label="Primary navigation" className="grid grid-cols-5 gap-1 px-2 pb-2">
            {MOBILE_PRIMARY_NAV.map(({ href, label, icon: Icon }) => {
              const active = routeIsActive(location, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  data-testid={`link-nav-mobile-${label.toLowerCase()}`}
                  className={cn(
                    'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] leading-none transition-colors',
                    active
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-sm'
                      : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                  )}
                >
                  <Icon className={cn('size-4', active && 'text-sidebar-primary')} aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </Link>
              );
            })}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={activeMoreDestination ? `More destinations, current page: ${activeMoreDestination.label}` : 'More destinations'}
                  data-testid="button-mobile-more"
                  className={cn(
                    'flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11px] leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar',
                    activeMoreDestination
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                      : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                  )}
                >
                  <Ellipsis className="size-4" aria-hidden="true" />
                  <span>More</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuLabel>More pages</DropdownMenuLabel>
                {MOBILE_MORE_NAV.map(({ href, label, icon: Icon }) => {
                  const active = routeIsActive(location, href);
                  return (
                    <DropdownMenuItem key={href} asChild>
                      <Link
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        data-testid={`link-nav-more-${label.toLowerCase()}`}
                        className={cn('flex items-center gap-2', active && 'bg-accent font-medium text-accent-foreground')}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
          <div className="flex items-center gap-2 px-3 pb-3">
            <div className="min-w-0 flex-1"><ActiveChip compact /></div>
            <AccountChip compact />
          </div>
        </div>
      </aside>
      <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
      <main ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-7 outline-none md:px-10 md:py-10">{children}</main>
      <PlannedReviewQueue />
    </div>
  );
}
