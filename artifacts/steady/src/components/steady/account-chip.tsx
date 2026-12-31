import { useClerk, useUser } from '@clerk/react';
import { ChevronDown, CircleUserRound, LogOut, Settings2 } from 'lucide-react';
import { Link } from 'wouter';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function AccountChip({ compact = false }: { compact?: boolean }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress ?? '';
  const name = user.fullName || user.firstName || email.split('@')[0] || 'You';
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-full min-w-0 items-center gap-2 rounded-xl px-2 py-2 max-md:w-auto max-md:shrink-0 max-md:gap-1 max-md:p-0 text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          data-testid="account-chip"
          aria-label={`Open profile menu for ${name}`}
        >
          <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-sidebar-primary font-display text-sm text-sidebar-primary-foreground">
            {user.imageUrl
              ? <img src={user.imageUrl} alt="" className="size-full object-cover" />
              : initials}
          </span>
          {!compact && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-sidebar-foreground" data-testid="text-account-name">{name}</span>
              {email && <span className="block truncate text-[11px] text-muted-foreground" data-testid="text-account-email">{email}</span>}
            </span>
          )}
          <ChevronDown className="size-4 shrink-0 text-sidebar-foreground/55" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align={compact ? 'end' : 'start'} className="w-64" data-testid="menu-account">
        <DropdownMenuLabel className="min-w-0">
          <span className="block truncate">{name}</span>
          {email && <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">{email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild data-testid="link-account-profile">
          <Link href="/account"><CircleUserRound aria-hidden="true" />Profile & security</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild data-testid="link-account-settings">
          <Link href="/settings"><Settings2 aria-hidden="true" />App settings</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut({ redirectUrl: basePath || '/' })} data-testid="button-sign-out">
          <LogOut aria-hidden="true" />Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
