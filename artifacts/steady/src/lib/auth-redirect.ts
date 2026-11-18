export function safeReturnPath(value: string | null, origin: string, basePath = ''): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;

  let target: URL;
  try {
    target = new URL(value, origin);
  } catch {
    return null;
  }
  if (target.origin !== origin) return null;

  const base = basePath.replace(/\/+$/, '');
  if (base && target.pathname !== base && !target.pathname.startsWith(`${base}/`)) return null;
  const appPath = base ? target.pathname.slice(base.length) || '/' : target.pathname;
  if (
    appPath === '/' ||
    appPath === '/sign-in' ||
    appPath.startsWith('/sign-in/') ||
    appPath === '/sign-up' ||
    appPath.startsWith('/sign-up/')
  ) return null;

  return `${target.pathname}${target.search}${target.hash}`;
}

export function withReturnPath(path: string, returnPath: string | null): string {
  if (!returnPath) return path;
  const target = new URL(path, 'https://tortes.invalid');
  target.searchParams.set('returnTo', returnPath);
  return `${target.pathname}${target.search}${target.hash}`;
}
