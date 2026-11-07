import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
import { Shell } from '@/components/steady/shell';
import {
  Redirect,
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={TodayPage} />
          <Route path="/sessions" component={SessionsPage} />
          <Route path="/jobs" component={JobsPage} />
          <Route path="/jobs/:id" component={JobDetailPage} />
          <Route path="/planning" component={PlanningPage} />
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
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
