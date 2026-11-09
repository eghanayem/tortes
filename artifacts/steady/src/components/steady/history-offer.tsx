import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, History, X } from 'lucide-react';
import {
  getGetAccountStatusQueryKey,
  getGetCalendarStatusQueryKey,
  getGetTrackerStateQueryKey,
  useClaimBrowserHistory,
  useGetAccountStatus,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useNotify } from '@/lib/steady';
import { cn } from '@/lib/utils';

const DISMISS_KEY = 'steady.historyOffer.dismissed';

function statusOf(e: unknown): number | undefined {
  return typeof e === 'object' && e && 'status' in e ? Number((e as { status: unknown }).status) : undefined;
}

function plural(n: number, w: string) { return `${n} ${w}${n === 1 ? '' : 's'}`; }

/** Explicit, one-time offer to move this browser's records into the signed-in account. */
export function HistoryOffer({ className, alwaysExplain = false }: { className?: string; alwaysExplain?: boolean }) {
  const qc = useQueryClient();
  const notify = useNotify();
  const account = useGetAccountStatus();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });
  const [confirm, setConfirm] = useState(false);
  const [conflict, setConflict] = useState(false);
  const claim = useClaimBrowserHistory({
    mutation: {
      onSuccess: () => {
        setConfirm(false);
        notify.ok('Browser history moved', 'These records now live in your account.');
        void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
        void qc.invalidateQueries({ queryKey: getGetAccountStatusQueryKey() });
        void qc.invalidateQueries({ queryKey: getGetCalendarStatusQueryKey() });
      },
      onError: (e) => {
        if (statusOf(e) === 409) {
          setConflict(true);
          setConfirm(false);
          void qc.invalidateQueries({ queryKey: getGetAccountStatusQueryKey() });
          notify.fail(e, 'Nothing was moved');
        } else notify.fail(e, 'Could not move history');
      },
    },
  });

  const a = account.data;
  if (!a) return null;
  const eligible = !!a.sourceVersion && !a.claimUsed && !a.accountPopulated;
  const hasBrowser = a.browserJobs + a.browserSessions > 0;

  if (!eligible) {
    if (!alwaysExplain && !conflict) return null;
    if (!hasBrowser && !conflict) {
      return alwaysExplain ? <p className="text-sm text-muted-foreground" data-testid="text-history-none">{a.claimUsed ? 'Browser history was already moved into this account.' : 'No earlier browser-only records were found here.'}</p> : null;
    }
    return (
      <div className={cn('rise rounded-2xl border border-card-border bg-muted/60 p-4 text-sm', className)} data-testid="status-history-retained">
        <p className="font-medium">Browser records stay where they are.</p>
        <p className="mt-1 text-muted-foreground">
          {a.claimUsed ? 'This account has already used its one-time move.' : 'This account already holds records, and Tortes never merges two histories.'}{' '}
          {hasBrowser && `The ${plural(a.browserJobs, 'job')} and ${plural(a.browserSessions, 'session')} kept in this browser are retained untouched; nothing was deleted.`}
        </p>
      </div>
    );
  }
  if (dismissed && !alwaysExplain) return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    setDismissed(true);
  };

  return (
    <>
      <div className={cn('rise relative overflow-hidden rounded-2xl border border-accent-foreground/15 bg-accent p-5 text-accent-foreground', className)} data-testid="card-history-offer">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card/70"><History className="size-5" /></span>
          <div className="flex-1">
            <p className="font-display text-lg">This browser kept a notebook before you signed in.</p>
            <p className="mt-0.5 text-sm opacity-80" data-testid="text-history-counts">
              {plural(a.browserJobs, 'job')} and {plural(a.browserSessions, 'session')}. You can move them into this account once.
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => setConfirm(true)} data-testid="button-open-claim">Move into account <ArrowRight /></Button>
            {!alwaysExplain && <Button variant="ghost" size="icon" onClick={dismiss} aria-label="Hide for now" data-testid="button-dismiss-history"><X /></Button>}
          </div>
        </div>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Move this browser’s history?</AlertDialogTitle>
            <AlertDialogDescription>
              {plural(a.browserJobs, 'job')} and {plural(a.browserSessions, 'session')}, with their goals, notes and schedules, become part of this account.
              This can happen only once per account, and only while the account is empty. If the browser records change before you confirm, Tortes stops and asks again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-claim">Not now</AlertDialogCancel>
            <AlertDialogAction
              disabled={claim.isPending}
              onClick={(e) => { e.preventDefault(); claim.mutate({ data: { expectedSourceVersion: a.sourceVersion as string } }); }}
              data-testid="button-confirm-claim"
            >
              {claim.isPending ? 'Moving…' : 'Move it once'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
