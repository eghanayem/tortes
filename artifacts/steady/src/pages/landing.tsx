import { Link } from 'wouter';
import { CalendarDays, Check, Clock3, FolderTree, Plus } from 'lucide-react';
import { safeReturnPath, withReturnPath } from '@/lib/auth-redirect';
import { ActionArrow, Brand, Rule } from '@/components/steady/brand';
import { TimeDial } from '@/components/steady/time-dial';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const wrap = 'mx-auto w-full max-w-[1200px] px-6 sm:px-8';
const pill = 'group inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm font-[550] leading-[1.4] tracking-[-0.2px] transition-colors duration-200 h-10 px-4';
const primary = pill + ' bg-primary text-primary-foreground hover:bg-primary/85';
const outline = pill + ' border border-input hover:bg-black/5';

const features = [
  { icon: Clock3, title: 'Track sessions', text: 'Clock in to a job, set a focus goal, and jot down notes as you go.' },
  { icon: FolderTree, title: 'Organize jobs', text: 'Group related work and see how much time went into each part.' },
  { icon: CalendarDays, title: 'Plan your week', text: 'Place sessions on your calendar and keep plans separate from time worked.' },
];

function Example({ index }: { index: number }) {
  if (index === 0) return (
    <div className="drift">
      <p className="flex items-center gap-2 text-xs">
        <span className="relative size-2 shrink-0 rounded-full bg-[var(--cobalt)]"><span className="breathe absolute inset-0 rounded-full bg-inherit" /></span>
        Organic chemistry · problem set 4
      </p>
      <p className="mt-4 font-mono text-4xl tracking-[-0.06em]">1:07:42</p>
      <div className="mt-4 h-1 rounded-full bg-muted"><div className="h-full w-3/4 rounded-full bg-[var(--cobalt)]" /></div>
    </div>
  );
  if (index === 1) return (
    <div className="space-y-4 text-sm">
      <p className="flex justify-between font-medium">Coursework <span className="font-mono text-xs">4h 30m</span></p>
      {['Chemistry', 'Physics'].map((item, i) => (
        <div key={item} className="ml-2 flex items-center gap-2 border-l border-border pl-3">
          <span className={i ? 'size-2 rounded-full bg-orange-500' : 'size-2 rounded-full bg-[var(--cobalt)]'} />
          {item}<span className="ml-auto font-mono text-xs text-muted-foreground">{i ? '1h 30m' : '3h'}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-2 text-xs">
      <span className="font-mono text-muted-foreground">09:00</span>
      <span className="flex items-center justify-between rounded-lg bg-accent p-3 text-accent-foreground">Lab review <Check size={14} /></span>
      <span className="font-mono text-muted-foreground">10:00</span>
      <span className="rounded-lg border border-dashed border-input p-3">Study group</span>
    </div>
  );
}

const questions = [
  ['What counts as tracked time?', 'Clock in and out or add a session manually. A plan stays separate until you confirm it. You can also record a count or check off a habit without starting a timer.'],
  ['Can I connect my calendar?', 'Yes. Publish sessions and selected plans to Google Calendar or subscribe with a private iCalendar feed. Your edits in Tortes control what gets published.'],
  ['Who can see my records?', 'Records belong to your account. Calendar publishing is optional. Keep private feed links safe and check who can view any calendar you connect.'],
  ['Can I keep my earlier browser records?', 'Sign in with the same browser. If eligible records are available, Tortes offers a one-time move to your account.'],
];

export default function LandingPage() {
  const query = new URLSearchParams(window.location.search);
  const accountDeleted = query.get('account') === 'deleted';
  const returnPath = safeReturnPath(query.get('returnTo'), window.location.origin, basePath);
  const signInHref = withReturnPath('/sign-in', returnPath);
  const signUpHref = withReturnPath('/sign-up', returnPath);
  return (
    <div id="overview" className="overflow-x-clip">
      <header className="sticky inset-x-0 top-0 z-30 border-b border-foreground/8 bg-background/90 backdrop-blur-[12px]">
        <div className="relative mx-auto flex h-16 max-w-[1536px] items-center justify-between gap-2 px-5 sm:px-9">
          <Brand />
          <nav aria-label="About Tortes" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-sm text-muted-foreground md:flex">
            <a href="#overview" className="hover:text-foreground">Overview</a>
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </nav>
          <nav aria-label="Account" className="flex items-center gap-3 sm:gap-5">
            <Link href={signInHref} className="text-sm hover:underline" data-testid="link-sign-in">Sign in</Link>
            <Link href={signUpHref} className={outline + ' h-9 px-3'} data-testid="link-sign-up">Get started</Link>
          </nav>
        </div>
      </header>

      {accountDeleted && (
        <div className="mx-auto max-w-6xl px-5 md:px-10">
          <div className="rounded-2xl border border-border bg-card/90 p-4 text-sm shadow-sm" role="status" aria-live="polite">
            <p className="font-medium">Your Tortes account and account data were deleted.</p>
            <p className="mt-1 text-muted-foreground">
              Future and planned Google Calendar events were removed{query.get('calendarEvents') === 'removed'
                ? ', along with completed Tortes events.'
                : '. Completed Tortes events remain in Google Calendar.'}
            </p>
            {query.get('googleRevoked') === '0' && (
              <p className="mt-1 text-destructive">Google access could not be revoked automatically. Remove Tortes from your Google Account permissions.</p>
            )}
            <p className="mt-1 text-muted-foreground">Private iCalendar feeds are revoked, but calendar apps may retain cached copies. Unclaimed browser-only history remains in this browser.</p>
          </div>
        </div>
      )}

      <main>
        <section className={wrap + ' grid items-center gap-4 pt-12 pb-6 sm:pt-16 lg:grid-cols-12 lg:gap-x-6 lg:py-12'}>
          <div className="rise relative z-10 lg:col-span-6">
            <p className="mb-7 flex items-center gap-3 text-[13px] font-medium">
              <span className="font-mono text-xs uppercase tracking-wide text-[var(--cobalt)]">Tortes</span>
              <span className="border-l border-input pl-3 text-muted-foreground">Personal time tracker</span>
            </p>
            <h1 className="font-display text-[44px] leading-[1.02] font-[525] tracking-[-0.01em] text-balance sm:text-[60px] lg:text-[68px]">
              Your time,<br />at your pace.
            </h1>
            <p className="mt-6 max-w-[410px] text-[18px] leading-[30px] text-pretty text-muted-foreground">
              <span className="font-medium text-foreground">A private record of your day.</span> Track work, build habits, and plan your week without scoring every hour.
            </p>
            <div className="mt-8 flex flex-wrap gap-2">
              <Link href={signUpHref} className={primary} data-testid="button-hero-sign-up">Start tracking <ActionArrow /></Link>
              <Link href={signInHref} className={outline} data-testid="button-hero-sign-in">Sign in</Link>
            </div>
          </div>
          <div className="rise rise-1 -mx-4 sm:mx-auto sm:max-w-lg lg:col-span-6 lg:-mx-10 lg:max-w-none">
            <TimeDial />
          </div>
        </section>

        <section aria-label="Features" id="features" className={wrap + ' scroll-mt-20'}>
          <Rule />
          <p className="my-6 text-[13px] leading-5 font-medium text-muted-foreground">Features</p>
          <ul className="grid gap-3 md:grid-cols-3 xl:gap-6">
            {features.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="relative flex flex-col overflow-hidden rounded-[28px] bg-[var(--gc-card-surface)] p-6 pb-0 sm:p-7 sm:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[24px] leading-[1.15] font-medium tracking-[-0.005em]">{title}</h2>
                  <Icon size={19} strokeWidth={1.6} aria-hidden="true" />
                </div>
                <p className="mt-2.5 mb-8 max-w-[30ch] text-[14.5px] leading-[1.5] text-pretty text-foreground/75">{text}</p>
                <div aria-hidden="true" className="mt-auto min-h-40 rounded-t-2xl border border-b-0 border-black/5 bg-card p-5 shadow-sm">
                  <Example index={index} />
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section id="faq" className={wrap + ' mt-20 scroll-mt-20 sm:mt-28'}>
          <Rule />
          <div className="grid gap-6 pt-8 md:grid-cols-3">
            <h2 className="font-display text-[32px] leading-10 font-medium">Questions</h2>
            <div className="md:col-span-2">
              {questions.map(([q,a]) => (
                <details key={q} className="group border-b border-border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-lg font-medium">
                    {q}<Plus className="size-5 shrink-0 transition-transform group-open:rotate-45" />
                  </summary>
                  <p className="max-w-prose pb-6 leading-relaxed text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className={wrap + ' mt-20 pb-10'}>
        <Rule />
        <div className="flex items-center justify-between pt-7">
          <span className="text-lg font-medium">Tortes</span>
          <Link href={signUpHref} className={primary} data-testid="button-footer-sign-up">Get started <ActionArrow /></Link>
        </div>
      </footer>
    </div>
  );
}
