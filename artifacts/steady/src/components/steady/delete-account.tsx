import { useState } from 'react';
import { useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useDeleteAccount } from '@workspace/api-client-react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/steady/bits';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function deletionError(error: unknown): string {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') return data.error;
  }
  return error instanceof Error ? error.message : 'Account deletion could not be completed. Your account is still active.';
}

export function DeleteAccountPanel() {
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [deleteCompletedEvents, setDeleteCompletedEvents] = useState(false);
  const [error, setError] = useState('');
  const deletion = useDeleteAccount({
    mutation: {
      onSuccess: async (result, variables) => {
        queryClient.clear();
        const search = new URLSearchParams({
          account: 'deleted',
          calendarEvents: variables.data.deleteCompletedEvents ? 'removed' : 'completed-kept',
          googleRevoked: result.googleAccessRevoked ? '1' : '0',
        });
        const redirectUrl = `${basePath || ''}/?${search.toString()}`;
        try {
          await signOut({ redirectUrl });
        } catch {
          window.location.assign(redirectUrl);
        }
      },
      onError: (cause) => setError(deletionError(cause)),
    },
  });

  const close = (next: boolean) => {
    if (deletion.isPending) return;
    setOpen(next);
    if (!next) {
      setConfirmation('');
      setError('');
      setDeleteCompletedEvents(false);
    }
  };

  return (
    <Panel title="Delete account">
      <p className="text-sm text-muted-foreground">Permanently remove your Tortes account and the records stored with it.</p>
      <Button variant="destructive" className="mt-4" onClick={() => setOpen(true)} data-testid="button-open-delete-account">
        <Trash2 /> Delete account
      </Button>

      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-medium">Delete your Tortes account?</DialogTitle>
            <DialogDescription>
              This permanently deletes your Tortes jobs, sessions, notes, goals, schedules, settings, calendar connection and sign-in account. This cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm" role="note">
              All future and planned events Tortes published to Google Calendar will be removed first. Choose whether to also remove completed events.
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">Completed Google Calendar events</legend>
              <label className="flex cursor-pointer gap-3 rounded-xl border border-border p-3 text-sm">
                <input
                  type="radio"
                  name="completed-calendar-events"
                  value="keep"
                  checked={!deleteCompletedEvents}
                  onChange={() => setDeleteCompletedEvents(false)}
                  className="mt-1 accent-primary"
                />
                <span><span className="block font-medium">Keep completed events</span><span className="text-muted-foreground">Future, planned, and unfinished events are still removed.</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-xl border border-border p-3 text-sm">
                <input
                  type="radio"
                  name="completed-calendar-events"
                  value="delete"
                  checked={deleteCompletedEvents}
                  onChange={() => setDeleteCompletedEvents(true)}
                  className="mt-1 accent-primary"
                />
                <span><span className="block font-medium">Delete all Tortes events</span><span className="text-muted-foreground">Completed history is removed from the connected Google Calendar too.</span></span>
              </label>
            </fieldset>

            <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              <p>A private iCalendar feed will be revoked. Calendar apps may keep cached copies, which you may need to remove there.</p>
              <p>Unclaimed browser-only history is separate from this account and will remain in this browser.</p>
            </div>

            <div>
              <label htmlFor="delete-account-confirm" className="mb-2 block text-sm font-medium">Type DELETE to confirm</label>
              <Input
                id="delete-account-confirm"
                value={confirmation}
                onChange={(event) => { setConfirmation(event.target.value); setError(''); }}
                autoComplete="off"
                spellCheck={false}
                data-testid="input-delete-account-confirm"
              />
            </div>

            {error && <p className="text-sm text-destructive" role="alert" data-testid="text-delete-account-error">{error}</p>}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => close(false)} disabled={deletion.isPending}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => deletion.mutate({ data: { deleteCompletedEvents } })}
              disabled={confirmation !== 'DELETE' || deletion.isPending}
              data-testid="button-confirm-delete-account"
            >
              <AlertTriangle />{deletion.isPending ? 'Deleting…' : 'Permanently delete account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
