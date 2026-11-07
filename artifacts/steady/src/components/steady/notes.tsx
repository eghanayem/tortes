import { Plus, X } from 'lucide-react';
import type { SessionNote, SessionNotePhase } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export const MAX_NOTES = 100;
export const MAX_NOTE_CHARS = 5000;
export const MAX_TOTAL_CHARS = 50000;
export const PHASE_ORDER: SessionNotePhase[] = ['before', 'during', 'after', 'legacy'];

export const PHASE_META: Record<SessionNotePhase, { title: string; hint: string; bar: string }> = {
  before: { title: 'Before', hint: 'Intentions, what you plan to do', bar: 'bg-chart-1' },
  during: { title: 'During', hint: 'Things noticed while working', bar: 'bg-chart-3' },
  after: { title: 'After', hint: 'How it went, what comes next', bar: 'bg-chart-2' },
  legacy: { title: 'Legacy notes (previously combined)', hint: 'Written before notes were split into phases', bar: 'bg-muted-foreground/40' },
};

export const newNote = (phase: SessionNotePhase): SessionNote => ({ id: crypto.randomUUID(), phase, text: '' });

/** Drops only blank entries; nonblank text is kept verbatim. */
export const cleanNotes = (list: SessionNote[]) => list.filter((n) => (n.phase === 'legacy' ? n.text.length > 0 : n.text.trim().length > 0));

export const notesKey = (list: SessionNote[]) => JSON.stringify(list.map((n) => [n.id, n.phase, n.text]));

export function validateNotes(list: SessionNote[]): string | null {
  const c = cleanNotes(list);
  if (c.length > MAX_NOTES) return `A session can hold at most ${MAX_NOTES} notes; there are ${c.length}. Remove some before saving.`;
  if (c.some((n) => n.text.length > MAX_NOTE_CHARS)) return `One note is longer than ${MAX_NOTE_CHARS.toLocaleString()} characters. Shorten or split it.`;
  const total = c.reduce((s, n) => s + n.text.length, 0);
  if (total > MAX_TOTAL_CHARS) return `Notes total ${total.toLocaleString()} characters; the limit is ${MAX_TOTAL_CHARS.toLocaleString()}.`;
  return null;
}

export const isConflict = (e: unknown) => !!e && typeof e === 'object' && 'status' in e && (e as { status: number }).status === 409;

export function NotesUsage({ list }: { list: SessionNote[] }) {
  const c = cleanNotes(list);
  const chars = c.reduce((s, n) => s + n.text.length, 0);
  const over = c.length > MAX_NOTES || chars > MAX_TOTAL_CHARS;
  return (
    <p className={cn('font-mono text-[11px] tabular', over ? 'text-destructive' : 'text-muted-foreground')} data-testid="text-notes-usage" aria-live="polite">
      {c.length}/{MAX_NOTES} notes · {chars.toLocaleString()}/{MAX_TOTAL_CHARS.toLocaleString()} characters
    </p>
  );
}

type EditorProps = {
  notes: SessionNote[];
  onChange: (next: SessionNote[]) => void;
  /** Phases shown, in this order. */
  phases: SessionNotePhase[];
  /** Phases that can receive new entries. Others are edit/remove only. */
  addable: SessionNotePhase[];
  /** Phases that are read-only when shown. */
  readOnly?: SessionNotePhase[];
  /** Also counted toward limits (e.g. saved entries not shown here). */
  extra?: SessionNote[];
  idBase: string;
  disabled?: boolean;
  showUsage?: boolean;
  hideHeadings?: boolean;
};

export function NoteListEditor({ notes, onChange, phases, addable, readOnly = [], extra = [], idBase, disabled, showUsage = true, hideHeadings }: EditorProps) {
  const update = (id: string, text: string) => onChange(notes.map((n) => (n.id === id ? { ...n, text } : n)));
  const remove = (id: string) => onChange(notes.filter((n) => n.id !== id));
  const add = (phase: SessionNotePhase) => {
    const n = newNote(phase);
    onChange([...notes, n]);
    requestAnimationFrame(() => document.getElementById(`${idBase}-${n.id}`)?.focus());
  };
  const atCap = cleanNotes([...notes, ...extra]).length >= MAX_NOTES;

  return (
    <div className="space-y-4">
      {phases.map((phase) => {
        const items = notes.filter((n) => n.phase === phase);
        const canAdd = addable.includes(phase);
        const ro = readOnly.includes(phase);
        if (!items.length && !canAdd) return null;
        const meta = PHASE_META[phase];
        const headId = `${idBase}-h-${phase}`;
        return (
          <section key={phase} aria-labelledby={headId} className="relative pl-3.5" data-testid={`notes-phase-${phase}`}>
            <span className={cn('absolute left-0 top-1 bottom-1 w-[3px] rounded-full', meta.bar)} aria-hidden />
            <div className={cn('mb-1.5 flex items-baseline justify-between gap-2', hideHeadings && 'sr-only')}>
              <h4 id={headId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground/80">{meta.title}</h4>
              <span className="truncate text-[11px] text-muted-foreground">{meta.hint}</span>
            </div>
            <ol className="space-y-2">
              {items.map((n, i) => (
                <li key={n.id} className="group/note relative">
                  {ro ? (
                    <p className="whitespace-pre-wrap rounded-lg bg-muted/50 px-3 py-2 text-sm">{n.text}</p>
                  ) : (
                    <>
                      <label htmlFor={`${idBase}-${n.id}`} className="sr-only">{meta.title} note {i + 1}</label>
                      <Textarea id={`${idBase}-${n.id}`} rows={2} value={n.text} disabled={disabled}
                        onChange={(e) => update(n.id, e.target.value)}
                        className={cn('pr-10 text-sm', n.text.length > MAX_NOTE_CHARS && 'border-destructive')}
                        placeholder={phase === 'legacy' ? 'Empty legacy note will be removed on save' : 'Write a note'}
                        data-testid={`input-note-${phase}-${i}`} />
                      <button type="button" onClick={() => remove(n.id)} disabled={disabled}
                        className="absolute right-1.5 top-1.5 flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                        aria-label={`Remove ${meta.title.toLowerCase()} note ${i + 1}`} data-testid={`button-remove-note-${phase}-${i}`}>
                        <X className="size-4" />
                      </button>
                      {n.text.length > MAX_NOTE_CHARS * 0.9 && (
                        <p className={cn('mt-0.5 text-right font-mono text-[11px]', n.text.length > MAX_NOTE_CHARS ? 'text-destructive' : 'text-muted-foreground')}>
                          {n.text.length.toLocaleString()}/{MAX_NOTE_CHARS.toLocaleString()}
                        </p>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ol>
            {canAdd && (
              <Button type="button" variant="ghost" size="sm" className="mt-1 h-8 px-2 text-xs text-primary" onClick={() => add(phase)} disabled={disabled || atCap} data-testid={`button-add-note-${phase}`}>
                <Plus className="size-3.5" /> Add {phase} note
              </Button>
            )}
          </section>
        );
      })}
      {showUsage && <NotesUsage list={[...notes, ...extra]} />}
    </div>
  );
}

export function NotesView({ notes, phases = PHASE_ORDER, compact, testId }: { notes: SessionNote[]; phases?: SessionNotePhase[]; compact?: boolean; testId?: string }) {
  const groups = phases.map((p) => [p, notes.filter((n) => n.phase === p)] as const).filter(([, l]) => l.length);
  if (!groups.length) return null;
  return (
    <div className={cn(compact ? 'space-y-1.5' : 'space-y-3')} data-testid={testId}>
      {groups.map(([p, list]) => (
        <div key={p} className="relative pl-3">
          <span className={cn('absolute left-0 top-1 bottom-1 w-[2px] rounded-full', PHASE_META[p].bar)} aria-hidden />
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{PHASE_META[p].title}</p>
          <ul className="space-y-0.5">
            {list.map((n) => <li key={n.id} className="whitespace-pre-wrap text-sm text-muted-foreground">{n.text}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ConflictNotice({ onReload, onKeep }: { onReload: () => void; onKeep: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-accent-foreground/20 bg-accent/60 p-3 text-sm text-accent-foreground" data-testid="status-notes-conflict">
      <p className="font-medium">These notes changed somewhere else since you started editing.</p>
      <p className="mt-0.5 text-xs">Your text is still here. Load the latest saved version (your unsaved edits are replaced), or keep your text and save it over the newer version.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onReload} data-testid="button-conflict-reload">Load latest</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onKeep} data-testid="button-conflict-keep">Keep my text</Button>
      </div>
    </div>
  );
}
