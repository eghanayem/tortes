import './_group.css';
import './TortesRefresh.css';
import {
  Archive,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  Clock3,
  Ellipsis,
  FolderTree,
  ListChecks,
  MapPinned,
  Play,
  Settings2,
  Sparkles,
  Square,
  Plus,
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

function Button({
  children,
  kind = 'solid',
  className = '',
}: {
  children: React.ReactNode;
  kind?: 'solid' | 'outline' | 'quiet';
  className?: string;
}) {
  const styles = {
    solid: 'bg-[#c6e1d2] text-[#203d36] hover:bg-[#d5ebdf]',
    outline: 'border border-[#c9d2c9] bg-[#f8f8f1] text-[#344a43] hover:bg-[#eef1e8]',
    quiet: 'text-[#526760] hover:bg-[#e9eee5]',
  };
  return (
    <button
      type="button"
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ba765e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#f3f3e9] ${styles[kind]} ${className}`}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  aside,
  children,
  className = '',
}: {
  title?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[22px] border border-[#e0e2d8] bg-[#fbfbf5] p-5 shadow-[0_2px_4px_rgba(43,62,50,.025),0_16px_36px_-27px_rgba(33,58,49,.3)] md:p-6 ${className}`}>
      {(title || aside) && (
        <div className="mb-5 flex items-center justify-between gap-3">
          {title && <h2 className="font-display text-[21px] font-medium tracking-[-.025em] text-[#263d36]">{title}</h2>}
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
  color = '#ba765e',
}: {
  name: string;
  today: string;
  week: string;
  nested?: boolean;
  color?: string;
}) {
  return (
    <li className="group flex min-w-0 items-center gap-2 rounded-xl px-2 py-2 transition-colors hover:bg-[#f0f1e9]">
      {nested && <span aria-hidden="true" className="mr-0.5 text-[#929d91]">↳</span>}
      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#33463f]">{name}</span>
      <span className="whitespace-nowrap font-mono text-[11px] tabular text-[#748078]">{today} <span className="text-[#b2b8ae">·</span> {week}</span>
      <button
        type="button"
        aria-label={`Start ${name}`}
        className="inline-flex h-8 min-w-14 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#cbded1] bg-[#edf5ee] px-2 text-xs font-semibold text-[#476c5b] transition-colors hover:bg-[#e0eee3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ba765e]"
      >
        <Play className="size-3 fill-current" aria-hidden="true" />
        start
      </button>
    </li>
  );
}

function WeekBar({
  day,
  focus,
  obligation,
  total,
  today,
}: {
  day: string;
  focus: number;
  obligation: number;
  total: string;
  today?: boolean;
}) {
  return (
    <li className="grid grid-cols-[2.5rem_1fr_3.7rem] items-center gap-3 text-xs">
      <span className={`font-semibold ${today ? 'text-[#d8a38d]' : 'text-[#c0cbc2]'}`}>{day}</span>
      <div className="flex h-[7px] overflow-hidden rounded-full bg-[#344d46]" aria-label={`${day}: ${total} tracked`}>
        <div className="h-full bg-[#c6e1d2]" style={{ width: `${focus}%` }} />
        <div className="h-full bg-[#c78b72]" style={{ width: `${obligation}%` }} />
      </div>
      <span className="text-right font-mono tabular text-[#aebbb2]">{total}</span>
    </li>
  );
}

export function TortesRefresh() {
  return (
    <div className="tortes-current tortes-refresh min-h-[100dvh] bg-[#f1f2e9] text-[#263d36] md:grid md:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="sticky top-0 z-30 bg-[#203b35] text-[#f1f1e6] md:h-[100dvh] md:border-r md:border-[#36534a]">
        <div className="flex items-center justify-between px-5 py-4 md:block md:px-6 md:py-8">
          <a href="#" className="flex items-baseline gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a]">
            <span className="font-display text-[27px] font-medium tracking-[-.04em]">Tortes</span>
            <span className="size-1.5 rounded-full bg-[#d39a7e]" />
          </a>
          <p className="mt-1 hidden text-xs tracking-[.01em] text-[#c5d0c4]/65 md:block">your time, without the verdict</p>
        </div>

        <nav aria-label="Primary navigation" className="hidden gap-1 px-3 md:flex md:flex-col">
          {nav.map(({ label, icon: Icon, active }) => (
            <a
              key={label}
              href="#"
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-[10px] text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a] ${
                active ? 'bg-[#315148] text-[#f5f3e8]' : 'text-[#d5ded4]/70 hover:bg-[#2b4941] hover:text-[#f5f3e8]'
              }`}
            >
              <Icon className={`size-[17px] ${active ? 'text-[#d6a28a]' : ''}`} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>

        <div className="absolute bottom-6 left-3 right-3 hidden space-y-3 md:block">
          <div className="rounded-2xl border border-[#38554c] bg-[#29463f] px-4 py-3.5">
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-wide text-[#d0d8ce]/70">
              <span className="size-1.5 rounded-full bg-[#d39a7e]" />
              Off the clock
            </div>
            <div className="mt-1 font-mono text-[23px] tabular tracking-[-.04em]">00:00:00</div>
          </div>
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <div className="grid size-9 place-items-center rounded-full bg-[#d8c7a7] text-xs font-bold text-[#294139]">Y</div>
            <div>
              <p className="text-sm font-semibold">Your account</p>
              <p className="text-xs text-[#c5d0c4]/60">Personal workspace</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1 px-2 pb-2 md:hidden">
          {nav.filter((item) => ['Today', 'Sessions', 'Jobs', 'Calendar'].includes(item.label)).map(({ label, icon: Icon, active }) => (
            <a
              key={label}
              href="#"
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a] ${
                active ? 'bg-[#315148] text-[#f5f3e8]' : 'text-[#d5ded4]/70'
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </a>
          ))}
          <button type="button" aria-label="More navigation" className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11px] text-[#d5ded4]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a]">
            <Ellipsis className="size-4" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-[1320px] px-4 py-7 md:px-9 md:py-10 xl:px-12">
        <header className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.19em] text-[#a26751]">Tuesday, November 18</p>
            <h1 className="mt-1 font-display text-[42px] font-medium leading-none tracking-[-.045em] text-[#233b34] md:text-[50px]">Today</h1>
            <p className="mt-2 text-sm text-[#78847a]">A day is made of small returns.</p>
          </div>
          <Button kind="outline"><Plus className="size-4" aria-hidden="true" />New job</Button>
        </header>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,.88fr)]">
          <div className="space-y-5">
            <section aria-labelledby="clock-heading" className="tortes-timer-card overflow-hidden rounded-[24px] bg-[#203b35] p-5 text-[#f4f2e8] shadow-[0_18px_38px_-24px_rgba(27,54,46,.56)] md:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="flex items-center gap-2 text-sm font-medium text-[#d3ddd3]/75">
                    <span className="size-2 rounded-full bg-[#d49a7c]" />
                    Off the clock
                  </p>
                  <h2 id="clock-heading" className="sr-only">Clock in to a job</h2>
                  <p className="mt-3 font-mono text-[54px] font-medium leading-none tracking-[-.07em] tabular text-[#f4f2e8] md:text-[66px]">00:00:00</p>
                  <p className="mt-2 text-xs text-[#c2d0c5]/65">No session running. Start when you’re ready.</p>
                </div>
                <span className="rounded-full border border-[#547065] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.13em] text-[#d7dfd2]/75">Tuesday · Nov 18</span>
              </div>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-[1fr_1fr]">
                <label className="sr-only" htmlFor="job-select">Choose a job</label>
                <select id="job-select" defaultValue="" className="min-h-11 rounded-xl border border-[#49645a] bg-[#2b4941] px-3 text-sm text-[#e5e9dd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a]">
                  <option value="" disabled>Choose a job</option>
                  <option>Classes</option>
                  <option>Organic chemistry</option>
                  <option>Computer science</option>
                  <option>Creative work</option>
                </select>
                <label className="sr-only" htmlFor="session-label">Session label (optional)</label>
                <input id="session-label" placeholder="Session label (optional)" className="min-h-11 rounded-xl border border-[#49645a] bg-[#2b4941] px-3 text-sm text-[#f4f2e8] placeholder:text-[#b5c3b9]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d6a28a]" />
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Button><Play className="size-4 fill-current" aria-hidden="true" />Clock in</Button>
                <Button kind="quiet" className="text-[#e0e6db] hover:bg-[#315148]">Session details (optional)</Button>
              </div>
              <div className="mt-5 flex items-start gap-2 border-t border-[#49645a]/80 pt-4 text-xs leading-relaxed text-[#c8d4ca]/70">
                <Clock3 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>Start from a recent session <span className="px-1 text-[#d49a7c]">·</span> Organic chemistry <span className="px-1 text-[#d49a7c]">·</span> 1h 07m <span className="px-1 text-[#d49a7c]">·</span> yesterday</span>
              </div>
            </section>

            <Panel title="Focus routine" aside={<span className="rounded-full bg-[#eef1e8] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.1em] text-[#7d887d]">optional</span>}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-[#edf2e8] text-[#62796b]"><Clock3 className="size-[18px]" aria-hidden="true" /></div>
                  <div>
                    <p className="text-sm font-semibold text-[#33463f]">Study blocks</p>
                    <p className="mt-1 text-xs text-[#78847a]">25 min work <span className="px-1 text-[#bd8b75]">·</span> 5 min break <span className="px-1 text-[#bd8b75]">·</span> repeat</p>
                  </div>
                </div>
                <Button kind="outline">Choose routine</Button>
              </div>
            </Panel>

            <Panel title="Break timer">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-[32px] leading-none tracking-[-.05em] tabular text-[#354b42]">00:00</p>
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-[#78847a]">Off-clock time stays untracked unless attributed to a job.</p>
                </div>
                <Button kind="outline"><Play className="size-4 fill-current" aria-hidden="true" />Start break</Button>
              </div>
            </Panel>
          </div>

          <div className="space-y-5">
            <Panel title="Jobs" aside={<span className="text-[10px] font-semibold uppercase tracking-[.1em] text-[#89938a]">today · this week</span>}>
              <ul className="-mx-2 space-y-0.5">
                <JobRow name="Classes" today="2h 10m" week="8h 30m" color="#668c78" />
                <JobRow name="Organic chemistry" today="1h 07m" week="4h 12m" nested color="#bd8067" />
                <JobRow name="Computer science" today="1h 03m" week="4h 18m" nested color="#8595a1" />
                <JobRow name="Creative work" today="0m" week="3h 45m" color="#c3a96f" />
              </ul>
              <p className="mt-3 border-t border-[#e8e9df] pt-3 text-[11px] leading-relaxed text-[#879087]">Parent totals include sub-jobs. A running timer is folded in at each refresh.</p>
            </Panel>

            <Panel title="Count habits">
              <ul className="space-y-3">
                <li className="rounded-2xl border border-[#e4e6db] bg-[#f7f8f1] p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm font-semibold text-[#394b42]">LeetCode problems <span className="font-normal text-[#8a958a]">· Computer science</span></span>
                    <span className="rounded-full bg-[#e9efe5] px-2.5 py-1 font-mono text-[11px] text-[#66786b]">1/2 problems</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label htmlFor="habit-count" className="text-xs text-[#78847a]">Add</label>
                    <input id="habit-count" type="number" defaultValue={1} min={1} className="h-9 w-[68px] rounded-lg border border-[#d6ddd2] bg-[#fbfbf5] px-3 font-mono text-sm text-[#33463f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ba765e]" />
                    <Button kind="outline" className="min-h-9 px-3 py-1.5 text-xs">Log problems</Button>
                  </div>
                </li>
              </ul>
            </Panel>

            <Panel title="Check off today">
              <ul className="space-y-1">
                <li className="flex items-center gap-3 rounded-xl px-1 py-2">
                  <span className="grid size-[21px] shrink-0 place-items-center rounded-md bg-[#638873] text-[#f7f8f1]"><Check className="size-3.5" aria-hidden="true" /></span>
                  <span className="flex-1 text-sm text-[#869087] line-through decoration-[#a4afa4]">Morning stretch</span>
                  <span className="text-[11px] text-[#9aa297]">Personal</span>
                </li>
                <li className="flex items-center gap-3 rounded-xl px-1 py-2">
                  <span className="size-[21px] shrink-0 rounded-md border border-[#bfc9bd] bg-[#f8f8f1]" aria-hidden="true" />
                  <span className="flex-1 text-sm font-medium text-[#394b42]">Review lecture notes</span>
                  <span className="text-[11px] text-[#9aa297]">Classes</span>
                </li>
              </ul>
              <div className="mt-3 border-t border-[#e8e9df] pt-3">
                <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#89948a]">Time goals <span className="font-medium normal-case tracking-normal text-[#a1a99f]">· each in its own period</span></p>
                <ul className="mt-3 space-y-3">
                  <li>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-[#394b42]">Chemistry practice</span>
                      <span className="text-[10px] font-semibold text-[#728873]">On track</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e8ece3]"><div className="h-full w-[56%] rounded-full bg-[#748f7a]" /></div>
                    <p className="mt-1 text-[11px] text-[#89948a]">Today: <span className="font-mono text-[#53675a]">1h 07m</span> · 2h target</p>
                  </li>
                  <li>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-[#394b42]">Weekly creative time</span>
                      <span className="text-[10px] font-semibold text-[#9a7a61]">In progress</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e8ece3]"><div className="h-full w-[38%] rounded-full bg-[#c38b70]" /></div>
                    <p className="mt-1 text-[11px] text-[#89948a]">This week: <span className="font-mono text-[#53675a]">3h 45m</span> · 10h target</p>
                  </li>
                </ul>
              </div>
              <p className="mt-4 text-[11px] leading-relaxed text-[#929b91]">Missed a day? Earlier dates can be checked from the job’s page.</p>
            </Panel>

            <section aria-labelledby="week-title" className="tortes-week-card rounded-[22px] bg-[#29463f] p-5 text-[#f3f2e8] shadow-[0_18px_38px_-24px_rgba(27,54,46,.48)] md:p-6">
              <div className="mb-5 flex items-center justify-between gap-3">
                <h2 id="week-title" className="font-display text-[21px] font-medium tracking-[-.025em]">This week</h2>
                <span className="text-[10px] font-semibold tracking-wide text-[#bcc9bd]/70">Nov 16 – 22</span>
              </div>
              <div className="mb-5 flex gap-8">
                <div><p className="text-[10px] font-semibold uppercase tracking-[.11em] text-[#bfccc0]/65">Focused</p><p className="mt-1 font-display text-[27px]">9h 24m</p></div>
                <div><p className="text-[10px] font-semibold uppercase tracking-[.11em] text-[#bfccc0]/65">Obligations</p><p className="mt-1 font-display text-[27px]">3h 18m</p></div>
              </div>
              <ul className="space-y-3">
                <WeekBar day="Sun" focus={35} obligation={20} total="2h 40m" />
                <WeekBar day="Mon" focus={72} obligation={24} total="4h 18m" />
                <WeekBar day="Tue" focus={46} obligation={18} total="3h 12m" today />
                <WeekBar day="Wed" focus={0} obligation={0} total="—" />
                <WeekBar day="Thu" focus={0} obligation={0} total="—" />
              </ul>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-[#49645a] pt-4 text-[10px] text-[#bdc9bd]/75">
                <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-[#c6e1d2]" />focused</span>
                <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-[#c78b72]" />obligation</span>
              </div>
            </section>
          </div>
        </div>

        <footer className="mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-2xl border border-[#e0e2d8] bg-[#f7f7f0] px-4 py-3 text-[11px] text-[#78847a]">
          <span>Your record stays yours.</span>
          <span className="flex items-center gap-1.5"><Square className="size-3" aria-hidden="true" />Nothing is judged or scored.</span>
          <span className="hidden items-center gap-1.5 md:flex"><ArrowRight className="size-3" aria-hidden="true" />Return when you’re ready.</span>
        </footer>
      </main>
    </div>
  );
}
