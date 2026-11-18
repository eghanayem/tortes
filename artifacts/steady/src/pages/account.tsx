import { UserProfile } from '@clerk/react';
import { Link } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/steady/bits';
import { usePageMeta } from '@/lib/steady';

export default function AccountPage() {
  usePageMeta('Profile & security', 'Manage your Tortes profile photo, email address, password and sign-in details.');
  return (
    <div>
      <PageHeader eyebrow="Your account" title="Profile & security">
        <Link href="/settings" className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted" data-testid="link-account-app-settings">
          <ArrowLeft className="size-4" aria-hidden="true" />App settings
        </Link>
      </PageHeader>
      <p className="mb-5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Update your profile photo and personal details, or manage your email address and password for signing in.
      </p>
      <div className="w-full max-w-5xl">
        <UserProfile
          routing="hash"
          appearance={{
            elements: {
              rootBox: 'w-full',
              cardBox: '!w-full !max-w-5xl',
            },
          }}
          fallback={<p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading account settings…</p>}
        />
      </div>
    </div>
  );
}
