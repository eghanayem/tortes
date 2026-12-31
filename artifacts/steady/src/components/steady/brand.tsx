import { Link } from 'wouter';

export function Brand({ home = '/' }: { home?: string }) {
  return (
    <Link href={home} className="inline-flex items-center gap-2 text-[24px] font-[600] tracking-[-0.045em]" data-testid="link-home">
      <img src={import.meta.env.BASE_URL + 'mark.svg'} alt="" width="31" height="31" />
      Tortes
    </Link>
  );
}

// The line extends into the chevron on hover, as in the SI navigation.
export function ActionArrow() {
  return (
    <svg className="action-arrow size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="square" strokeWidth="2" viewBox="0 0 16 16">
      <line strokeLinecap="butt" x1="3" x2="12.293" y1="8" y2="8" />
      <g><polyline points="5.823 4 9.823 8 5.823 12" /></g>
    </svg>
  );
}

export function Rule() {
  return (
    <div aria-hidden="true" className="relative h-px w-full bg-border">
      <span className="absolute top-0 left-0 h-px w-2 bg-[var(--signal)]" />
    </div>
  );
}
