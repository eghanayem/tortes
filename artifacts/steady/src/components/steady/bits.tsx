import { useEffect, useState, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SWATCHES, errMsg } from '@/lib/steady';
import { cn } from '@/lib/utils';

export function useNow(enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [enabled]);
  return now;
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      className={cn('inline-block size-2.5 shrink-0 rounded-full ring-2 ring-white/60', className)}
      style={{ backgroundColor: color }}
    />
  );
}

export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="rise mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-foreground/80">
          {eyebrow}
        </p>
        <h1 className="mt-1 font-display text-4xl font-medium tracking-tight md:text-5xl">
          {title}
        </h1>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Panel({
  title,
  aside,
  children,
  className,
}: {
  title?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'rise rounded-2xl border border-card-border bg-card p-5 shadow-[0_1px_0_hsl(36_30%_80%/0.6),0_12px_30px_-18px_hsl(190_40%_20%/0.25)] md:p-6',
        className,
      )}
    >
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

export function LoadingPage() {
  return (
    <div className="space-y-6" data-testid="status-loading">
      <Skeleton className="h-12 w-64" />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
      <Skeleton className="h-48 rounded-2xl" />
    </div>
  );
}

export function ErrorPage({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-card-border bg-card p-8 text-center" data-testid="status-error">
      <h2 className="font-display text-2xl">Couldn't load your records</h2>
      <p className="mt-2 text-sm text-muted-foreground">{errMsg(error)}</p>
      <Button className="mt-6" onClick={onRetry} data-testid="button-retry">
        <RotateCcw /> Try again
      </Button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-input/80 bg-muted/40 px-5 py-8 text-center">
      <p className="font-display text-lg">{title}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {SWATCHES.map((c) => (
        <button
          type="button"
          key={c}
          onClick={() => onChange(c)}
          data-testid={`button-swatch-${c.slice(1)}`}
          className={cn(
            'size-7 rounded-full transition-transform hover:scale-110',
            value.toLowerCase() === c.toLowerCase() && 'ring-2 ring-ring ring-offset-2 ring-offset-card',
          )}
          style={{ backgroundColor: c }}
          aria-label={`Color ${c}`}
        />
      ))}
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-10 cursor-pointer rounded border border-input bg-transparent"
        data-testid="input-color"
        aria-label="Custom color"
      />
    </div>
  );
}

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </label>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="text-form-error">
      {message}
    </p>
  );
}
