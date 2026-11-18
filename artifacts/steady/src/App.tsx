import { useEffect, useRef, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import TodayPage from '@/pages/today';
import SessionsPage from '@/pages/sessions';
import PlanningPage from '@/pages/planning';
import JobsPage from '@/pages/jobs';
import JobDetailPage from '@/pages/job-detail';
import InsightsPage from '@/pages/insights';
import SettingsPage from '@/pages/settings';
import SchedulesPage from '@/pages/schedules';
import ArchivePage from '@/pages/archive';
import CalendarPage from '@/pages/calendar';
import MapPage from '@/pages/map';
import LandingPage from '@/pages/landing';
import { Shell } from '@/components/steady/shell';
import { BreakGoalMonitor, SessionGoalMonitor } from '@/components/steady/session-goal';
import { safeReturnPath, withReturnPath } from '@/lib/auth-redirect';
import {
  Link,
  Redirect,
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

if (!clerkPubKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: 'hsl(188 42% 27%)',
    colorForeground: 'hsl(200 30% 15%)',
    colorMutedForeground: 'hsl(200 10% 38%)',
    colorDanger: 'hsl(2 58% 48%)',
    colorBackground: 'hsl(40 45% 98%)',
    colorInput: 'hsl(40 40% 99%)',
    colorInputForeground: 'hsl(200 30% 15%)',
    colorNeutral: 'hsl(200 30% 15%)',
    fontFamily: "'Figtree', sans-serif",
    borderRadius: '0.75rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[hsl(40_45%_98%)] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[hsl(36_24%_87%)] shadow-[0_24px_50px_-28px_hsl(190_40%_20%/0.45)]',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: "font-['Fraunces'] text-2xl font-medium text-[hsl(200_30%_15%)]",
    headerSubtitle: 'text-[hsl(200_10%_38%)]',
    socialButtonsBlockButtonText: 'text-[hsl(200_30%_15%)] font-medium',
    formFieldLabel: 'text-[hsl(200_30%_15%)] font-medium',
    footerActionLink: 'text-[hsl(16_55%_38%)] font-medium',
    footerActionText: 'text-[hsl(200_10%_38%)]',
    dividerText: 'text-[hsl(200_10%_38%)]',
    identityPreviewEditButton: 'text-[hsl(188_42%_27%)]',
    formFieldSuccessText: 'text-[hsl(150_35%_30%)]',
    alertText: 'text-[hsl(200_30%_15%)]',
    logoBox: 'justify-center',
    logoImage: 'h-10 w-10',
    socialButtonsBlockButton: 'border-[hsl(36_18%_80%)] bg-[hsl(40_40%_99%)]',
    formButtonPrimary: 'bg-[hsl(188_42%_27%)] text-[hsl(40_50%_97%)]',
    formFieldInput: 'border-[hsl(36_18%_80%)] bg-[hsl(40_40%_99%)] text-[hsl(200_30%_15%)]',
    footerAction: 'bg-transparent',
    dividerLine: 'bg-[hsl(36_22%_85%)]',
    alert: 'bg-[hsl(18_74%_92%)] border-[hsl(18_50%_80%)]',
    otpCodeFieldInput: 'border-[hsl(36_18%_80%)] text-[hsl(200_30%_15%)]',
    formFieldRow: 'gap-3',
    main: 'gap-5',
  },
};

function AuthFrame({ children, line }: { children: ReactNode; line: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-background px-4 py-10">
      <div className="rise">{children}</div>
      <p className="rise rise-2 max-w-sm text-center text-sm text-muted-foreground">{line}</p>
      <Link href="/" className="text-xs text-muted-foreground underline-offset-4 hover:underline" data-testid="link-back-home">Back to Tortes</Link>
    </div>
  );
}

function SignInPage() {
  const returnPath = safeReturnPath(
    new URLSearchParams(window.location.search).get('returnTo'),
    window.location.origin,
    basePath,
  );
  return (
    <AuthFrame line="Your notebook is where you left it.">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={withReturnPath(`${basePath}/sign-up`, returnPath)}
        forceRedirectUrl={returnPath}
        fallbackRedirectUrl={`${basePath}/today`}
      />
    </AuthFrame>
  );
}

function SignUpPage() {
  const returnPath = safeReturnPath(
    new URLSearchParams(window.location.search).get('returnTo'),
    window.location.origin,
    basePath,
  );
  return (
    <AuthFrame line="Records stay private to your account. Tortes never judges what an hour was worth.">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={withReturnPath(`${basePath}/sign-in`, returnPath)}
        forceRedirectUrl={returnPath}
        fallbackRedirectUrl={`${basePath}/today`}
      />
    </AuthFrame>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);
  return null;
}

function HomeRedirect() {
  const returnPath = safeReturnPath(
    new URLSearchParams(window.location.search).get('returnTo'),
    window.location.origin,
    basePath,
  );
  return (
    <>
      <Show when="signed-in"><Redirect to={returnPath ? stripBase(returnPath) : '/today'} replace /></Show>
      <Show when="signed-out"><LandingPage /></Show>
    </>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ProtectedApp() {
  const { user } = useUser();
  const returnPath = safeReturnPath(
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
    window.location.origin,
    basePath,
  );
  return (
    <>
      <Show when="signed-out"><Redirect to={withReturnPath('/', returnPath)} replace /></Show>
      <Show when="signed-in">
        <div key={user?.id ?? 'anon'}>
          <SessionGoalMonitor userId={user?.id ?? ''} />
          <BreakGoalMonitor userId={user?.id ?? ''} />
          <Shell>
            <RoutedErrorBoundary>
              <Switch>
                <Route path="/today" component={TodayPage} />
                <Route path="/sessions" component={SessionsPage} />
                <Route path="/jobs" component={JobsPage} />
                <Route path="/jobs/:id" component={JobDetailPage} />
                <Route path="/planning" component={PlanningPage} />
                <Route path="/calendar" component={CalendarPage} />
                <Route path="/map" component={MapPage} />
                <Route path="/insights" component={InsightsPage} />
                <Route path="/habits"><Redirect to="/jobs" replace /></Route>
                <Route path="/activities"><Redirect to="/jobs" replace /></Route>
                <Route path="/schedules" component={SchedulesPage} />
                <Route path="/archive" component={ArchivePage} />
                <Route path="/settings" component={SettingsPage} />
                <Route component={NotFound} />
              </Switch>
            </RoutedErrorBoundary>
          </Shell>
        </div>
      </Show>
    </>
  );
}

function LoadGate({ children }: { children: ReactNode }) {
  const { loaded } = useClerk();
  if (!loaded) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-background" data-testid="status-auth-loading">
        <div className="flex flex-col items-center gap-3">
          <img src={`${basePath}/logo.svg`} alt="" className="size-10 animate-pulse" />
          <p className="font-display text-lg text-muted-foreground">Opening your notebook…</p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: 'Back to your notebook', subtitle: 'Sign in to pick up where you left off' } },
        signUp: { start: { title: 'Start your Tortes notebook', subtitle: 'A private place to clock in and keep the record' } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <LoadGate>
            <Switch>
              <Route path="/" component={HomeRedirect} />
              <Route path="/sign-in/*?" component={SignInPage} />
              <Route path="/sign-up/*?" component={SignUpPage} />
              <Route component={ProtectedApp} />
            </Switch>
          </LoadGate>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
