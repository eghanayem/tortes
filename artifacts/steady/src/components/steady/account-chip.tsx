import { useClerk, useUser } from '@clerk/react';
import { LogOut } from 'lucide-react';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function AccountChip({ compact = false }: { compact?: boolean }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress ?? '';
  const name = user.fullName || user.firstName || email.split('@')[0] || 'You';
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="flex items-center gap-3 rounded-xl border border-sidebar-border/70 px-3 py-2.5" data-testid="account-chip">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-primary font-display text-sm text-sidebar-primary-foreground">{initials}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-sidebar-foreground" data-testid="text-account-name">{name}</p>
        {!compact && email && <p className="truncate text-[11px] text-sidebar-foreground/55" data-testid="text-account-email">{email}</p>}
      </div>
      <button
        type="button"
        onClick={() => void signOut({ redirectUrl: basePath || '/' })}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
        data-testid="button-sign-out"
        aria-label="Sign out"
      >
        <LogOut className="size-3.5" />{compact && 'Sign out'}
      </button>
    </div>
  );
}
