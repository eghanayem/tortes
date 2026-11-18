import { Link } from 'wouter';
import { ArrowRight, CalendarDays, FolderTree, NotebookPen } from 'lucide-react';
import { safeReturnPath, withReturnPath } from '@/lib/auth-redirect';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

const POINTS = [
  { icon: FolderTree, title: 'Jobs that nest the way your life does', body: 'A thesis inside a degree inside a year. A shift inside a job. Time rolls up through every parent, counted once.' },
  { icon: NotebookPen, title: 'Notes before, during and after', body: 'Write what you meant to do, what happened, and what you noticed. Kept apart, never guessed.' },
  { icon: CalendarDays, title: 'Your calendar, if you want it', body: 'Publish timed sessions and opted-in plans to a connected calendar or subscribe through a private iCalendar feed. Nothing flows back in.' },
];

export default function LandingPage() {
  const query = new URLSearchParams(window.location.search);
  const accountDeleted = query.get('account') === 'deleted';
  const returnPath = safeReturnPath(query.get('returnTo'), window.location.origin, basePath);
  const signInHref = withReturnPath('/sign-in', returnPath);
  const signUpHref = withReturnPath('/sign-up', returnPath);
  return (
    <div className="landing-background min-h-[100dvh] bg-background">
      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between border-b border-border/70 bg-background/75 px-5 py-4 backdrop-blur-xl md:px-10">
        <span className="flex items-center gap-2.5">
          <img src={`${basePath}/logo.svg`} alt="" className="size-8" />
            <span className="font-display text-2xl font-semibold tracking-[-0.04em]">Tortes</span>
        </span>
        <nav className="flex items-center gap-2">
          <Link href={signInHref} className="rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted" data-testid="link-sign-in">Sign in</Link>
          <Link href={signUpHref} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5" data-testid="link-sign-up">Start a notebook</Link>
        </nav>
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

      <section className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-24 pt-14 md:grid-cols-[1.12fr_.88fr] md:px-10 md:pt-24">
        <div>
          <p className="rise text-[11px] font-bold uppercase tracking-[0.17em] text-primary">A clock-in notebook</p>
          <h1 className="rise rise-1 mt-5 max-w-3xl font-display text-6xl font-semibold leading-[0.99] tracking-[-0.055em] md:text-[5.4rem]">
            Your time,<br />without the <em className="landing-gradient-text not-italic">verdict.</em>
          </h1>
          <p className="rise rise-2 mt-7 max-w-lg text-lg leading-relaxed text-muted-foreground">
            Clock in when you start. Clock out when you stop. Tortes keeps an honest record for students and anyone steering their own days, and never tells you what an hour was worth.
          </p>
          <div className="rise rise-3 mt-9 flex flex-wrap gap-3">
            <Link href={signUpHref} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3.5 font-semibold text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5" data-testid="button-hero-sign-up">Open your notebook <ArrowRight className="size-4" /></Link>
            <Link href={signInHref} className="inline-flex items-center rounded-xl border border-input bg-card/70 px-5 py-3.5 font-semibold transition-colors hover:bg-card" data-testid="button-hero-sign-in">I already have one</Link>
          </div>
          <p className="mt-5 text-xs text-muted-foreground">Private by design. No grades for how you spend an hour.</p>
        </div>
        <div className="rise rise-2 relative self-center" aria-hidden>
          <div className="landing-preview relative overflow-hidden rounded-[1.75rem] border border-white/10 p-6 text-sidebar-foreground shadow-[0_36px_70px_-38px_hsl(220_32%_8%/0.75)] md:p-8">
            <div className="absolute -right-16 -top-20 size-56 rounded-full bg-chart-2/15 blur-3xl" />
            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-sidebar-foreground/70">
              <span className="relative flex size-2"><span className="breathe absolute inset-0 rounded-full bg-sidebar-primary" /><span className="relative size-2 rounded-full bg-sidebar-primary" /></span>
              Organic chemistry · problem set 4
              </div>
              <span className="rounded-full border border-sidebar-foreground/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">in session</span>
            </div>
            <p className="relative mt-4 font-mono text-5xl font-medium tracking-[-0.06em] tabular md:text-6xl">1:07:42</p>
            <div className="relative mt-6 space-y-2 text-sm">
              {[['Before', 'Finish questions 3 to 7'], ['During', 'Stuck on 5, came back to it'], ['After', 'Ask about chirality on Thursday']].map(([k, v]) => (
                <div key={k} className="flex gap-3 rounded-xl border border-sidebar-foreground/10 bg-sidebar-accent/80 px-3 py-2.5">
                  <span className="w-14 shrink-0 text-sidebar-foreground/55">{k}</span><span>{v}</span>
                </div>
              ))}
            </div>
            <div className="relative mt-6 flex items-center justify-between border-t border-sidebar-foreground/10 pt-4 text-xs">
              <span className="text-sidebar-foreground/60">This week</span>
              <span className="font-mono text-sidebar-foreground">9h 24m <span className="text-sidebar-foreground/45">of focused time</span></span>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-border bg-card/70">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 md:grid-cols-[1fr_1fr_1fr] md:px-10">
          {POINTS.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className={`rounded-2xl border border-border/70 bg-background/70 p-5 ${i === 1 ? 'md:mt-5' : i === 2 ? 'md:mt-10' : ''}`}>
              <div className="grid size-10 place-items-center rounded-xl bg-accent text-accent-foreground">
                <Icon className="size-5" />
              </div>
              <h2 className="mt-4 font-display text-xl font-semibold tracking-tight">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-16 md:px-10 md:py-20">
        <div className="landing-final-cta relative overflow-hidden rounded-[1.75rem] px-7 py-10 text-center text-sidebar-foreground md:px-16 md:py-14">
          <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-chart-2/15 blur-3xl" />
          <p className="relative mx-auto max-w-3xl font-display text-3xl font-semibold leading-tight tracking-[-0.035em] md:text-5xl">Breaks are just time off the clock. Missed weeks are just weeks. The record stays yours.</p>
          <p className="relative mt-5 text-sm text-sidebar-foreground/70">Used Tortes in this browser before accounts? Sign in and you’ll be offered a one-time move of those records.</p>
          <Link href={signUpHref} className="relative mt-8 inline-flex items-center gap-2 rounded-xl bg-sidebar-primary px-5 py-3.5 font-semibold text-sidebar-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5" data-testid="button-footer-sign-up">Start a notebook <ArrowRight className="size-4" /></Link>
        </div>
      </section>
      <footer className="pb-8 text-center text-xs text-muted-foreground">Tortes · your time, without the verdict</footer>
    </div>
  );
}
