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
    <div className="min-h-[100dvh] bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-6 md:px-10">
        <span className="flex items-center gap-2.5">
          <img src={`${basePath}/logo.svg`} alt="" className="size-8" />
          <span className="font-display text-2xl font-medium tracking-tight">Tortes</span>
        </span>
        <nav className="flex items-center gap-2">
          <Link href={signInHref} className="rounded-lg px-3 py-2 text-sm hover:bg-muted" data-testid="link-sign-in">Sign in</Link>
          <Link href={signUpHref} className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" data-testid="link-sign-up">Start a notebook</Link>
        </nav>
      </header>

      {accountDeleted && (
        <div className="mx-auto max-w-6xl px-5 md:px-10">
          <div className="rounded-2xl border border-border bg-card p-4 text-sm" role="status" aria-live="polite">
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

      <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-10 md:grid-cols-[1.2fr_1fr] md:px-10 md:pt-20">
        <div>
          <p className="rise text-xs font-semibold uppercase tracking-[0.18em] text-accent-foreground/80">A clock-in notebook</p>
          <h1 className="rise rise-1 mt-4 font-display text-5xl font-medium leading-[1.02] tracking-tight md:text-7xl">
            Your time,<br />without the <em className="text-accent-foreground">verdict.</em>
          </h1>
          <p className="rise rise-2 mt-6 max-w-md text-lg text-muted-foreground">
            Clock in when you start. Clock out when you stop. Tortes keeps an honest record for students and anyone steering their own days, and never tells you what an hour was worth.
          </p>
          <div className="rise rise-3 mt-8 flex flex-wrap gap-3">
            <Link href={signUpHref} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-primary-foreground" data-testid="button-hero-sign-up">Open your notebook <ArrowRight className="size-4" /></Link>
            <Link href={signInHref} className="inline-flex items-center rounded-xl border border-input px-5 py-3" data-testid="button-hero-sign-in">I already have one</Link>
          </div>
        </div>
        <div className="rise rise-2 relative self-center" aria-hidden>
          <div className="drift rounded-3xl bg-sidebar p-6 text-sidebar-foreground shadow-[0_30px_60px_-30px_hsl(190_40%_15%/0.6)]">
            <div className="flex items-center gap-2 text-xs text-sidebar-foreground/70">
              <span className="relative flex size-2"><span className="breathe absolute inset-0 rounded-full bg-sidebar-primary" /><span className="relative size-2 rounded-full bg-sidebar-primary" /></span>
              Organic chemistry · problem set 4
            </div>
            <p className="mt-2 font-mono text-5xl tabular">1:07:42</p>
            <div className="mt-6 space-y-2 text-sm">
              {[['Before', 'Finish questions 3 to 7'], ['During', 'Stuck on 5, came back to it'], ['After', 'Ask about chirality on Thursday']].map(([k, v]) => (
                <div key={k} className="flex gap-3 rounded-lg bg-sidebar-accent px-3 py-2">
                  <span className="w-14 shrink-0 text-sidebar-foreground/55">{k}</span><span>{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-border bg-card/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-[1fr_1fr_1fr] md:px-10">
          {POINTS.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className={i === 1 ? 'md:mt-8' : i === 2 ? 'md:mt-16' : ''}>
              <Icon className="size-5 text-accent-foreground" />
              <h2 className="mt-3 font-display text-xl">{title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-20 text-center md:px-10">
        <p className="font-display text-3xl leading-snug md:text-4xl">Breaks are just time off the clock. Missed weeks are just weeks. The record stays yours.</p>
        <p className="mt-6 text-sm text-muted-foreground">Used Tortes in this browser before accounts? Sign in and you’ll be offered a one-time move of those records.</p>
        <Link href={signUpHref} className="mt-8 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-primary-foreground" data-testid="button-footer-sign-up">Start a notebook <ArrowRight className="size-4" /></Link>
      </section>
      <footer className="pb-10 text-center text-xs text-muted-foreground">Tortes · your time, without the verdict</footer>
    </div>
  );
}
