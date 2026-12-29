import { Switch, Route, Redirect, useLocation } from "wouter";
import { MotionConfig } from "framer-motion";
import { queryClient, onUnauthorized, onPasswordChangeRequired, onSignInAgain } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";

import AppShell from "@/components/AppShell";
import KillSwitchPress from "@/components/KillSwitchPress";
import WebGLBoundary from "@/components/three/WebGLBoundary";
import MagneticCursor from "@/components/MagneticCursor";
import CursorGlow from "@/components/CursorGlow";
import SmoothScroll from "@/components/SmoothScroll";
import RouteTransition from "@/components/RouteTransition";
import ErrorBoundary from "@/components/ErrorBoundary";
import Login from "@/pages/Login";
import ChangePassword from "@/pages/ChangePassword";
import Overview from "@/pages/Overview";
import PentestScan from "@/pages/PentestScan";
import AthenaScan from "@/pages/AthenaScan";
import Compliance from "@/pages/Compliance";
import Risks from "@/pages/Risks";
import Deployments from "@/pages/Deployments";
import Teams from "@/pages/Teams";
import CVEClassifier from "@/pages/CVEClassifier";
import Settings from "@/pages/Settings";
import Evidence from "@/pages/Evidence";
import AuditLogs from "@/pages/AuditLogs";
import Kept from "@/pages/Kept";
import Alerts from "@/pages/Alerts";
import Ask from "@/pages/Ask";
import RuleMapPage from "@/pages/RuleMapPage";
import Tests from "@/pages/Tests";
import Documents from "@/pages/Documents";
import AIHealth from "@/pages/AIHealth";
import AIControlPanel from "@/pages/AIControlPanel";
import AIChat from "@/pages/AIChat";
import DeletionManagement from "@/pages/DeletionManagement";
import Classifiers from "@/pages/Classifiers";
import Failsafe, { FailsafeConsole } from "@/pages/Failsafe";
import Assurance from "@/pages/Assurance";
import Authority from "@/pages/Authority";
import Engagements from "@/pages/Engagements";
import Economics from "@/pages/Economics";
import MovedOut from "@/pages/MovedOut";
import NotFound from "@/pages/not-found";
import type { SignedOut } from "@shared/signed-out";
import Emergency from "@/pages/Emergency";
import LinkSignIn from "@/pages/LinkSignIn";
import Stops from "@/pages/Stops";
import ClientPage from "@/pages/ClientPage";
import StopsOnly, { type WhyStopsOnly } from "@/pages/StopsOnly";
import { AccountRole } from "@/hooks/use-changes-clients";
import { checkAuth, logout as apiLogout, isAdmin, mustChangePassword } from "@/utils/auth";
import { styleNonce } from "@/lib/styleNonce";
import { applyStoredTheme } from "@/lib/theme";
import { useRecordAdoption } from "@/hooks/useRecordAdoption";
import type { PublicUser } from "@shared/schema";

const AmbientField = lazy(() => import("@/components/three/AmbientField"));

type AuthStatus = "loading" | "authenticated" | "anonymous";

/**
 * Routes available once signed in. Admin-only screens are not registered at all
 * for non-admins, so they fall through to NotFound rather than rendering a page
 * whose API calls would 403.
 */
export function AppRoutes({ admin }: { admin: boolean }) {
  return (
    <Switch>
      <Route path="/login">
        <Redirect to="/dashboard" />
      </Route>
      <Route path="/dashboard" component={Overview} />
      <Route path="/athena" component={AthenaScan} />
      <Route path="/clients" component={Deployments} />
      {/* One client: its sites, its testing window, and taking either away. "new" adds one. */}
      <Route path="/clients/:client">{({ client }) => <ClientPage id={client} />}</Route>
      <Route path="/tests" component={Tests} />
      <Route path="/link-sign-in">{() => <LinkSignIn />}</Route>
      {/* Every way to stop something, drawn from the server's memory. */}
      <Route path="/stops">{() => <Stops admin={admin} />}</Route>
      <Route path="/documents" component={Documents} />
      <Route path="/pentest" component={PentestScan} />
      <Route path="/findings" component={Risks} />
      <Route path="/assurance">{() => <Assurance admin={admin} />}</Route>
      {/* The old addresses of the two pages that are in Achilles' own console now: before the screens they stood among. */}
      <Route path="/authority/exercises">{() => <MovedOut to="achilles" />}</Route>
      <Route path="/authority/reapprovals">{() => <MovedOut to="achilles" />}</Route>
      {/* Approved workflows, authority chains, tool contracts, release gate: read-only. */}
      <Route path="/authority/:screen?" component={Authority} />
      <Route path="/engagements" component={Engagements} />
      <Route path="/economics" component={Economics} />
      {/* Every old address of what is in Minotaur's own console now. */}
      <Route path="/replicas/*?">{() => <MovedOut to="minotaur" />}</Route>
      <Route path="/compliance" component={Compliance} />
      <Route path="/classify-cve" component={CVEClassifier} />
      <Route path="/ai-health" component={AIHealth} />
      {admin && <Route path="/audit-logs" component={AuditLogs} />}
      {admin && <Route path="/rule-map" component={RuleMapPage} />}
      <Route path="/kept/:screen?" component={Kept} />
      <Route path="/alerts/:screen?" component={Alerts} />
      {/* Questions about a record a person hands in, once something has gone wrong. */}
      <Route path="/ask/:question" component={Ask} />
      <Route path="/ai-chat" component={AIChat} />
      <Route path="/classifiers" component={Classifiers} />
      {admin && <Route path="/evidence" component={Evidence} />}
      {admin && <Route path="/settings" component={Settings} />}
      {admin && <Route path="/admin" component={Teams} />}
      {admin && <Route path="/ai-control" component={AIControlPanel} />}
      {admin && <Route path="/deletion" component={DeletionManagement} />}
      {admin && <Route path="/failsafe" component={Failsafe} />}
      <Route path="/">
        <Redirect to="/dashboard" />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

/**
 * Once per sign-in: every scan Athena-Backend lists for the person that this
 * dashboard has no row for gets one (hooks/useRecordAdoption.ts), so the
 * Tests screen, each row's Stop and the kill switch cover it from the first
 * screen on. Renders nothing; the Engagements page asks again on its own load
 * and shows the outcome.
 */
function RecordAdoptionOnSignIn() {
  useRecordAdoption();
  return null;
}

/**
 * Above the sign-in when the session could not be read. This browser may well be signed in as
 * an administrator, and the server knows: so the kill switch is here, and the server takes it
 * or refuses it. A session nobody could read is not a reason to hold a stop back.
 */
export function SessionUnread({ why, onAgain }: { why: string; onAgain: () => void }) {
  return (
    <div className="mx-auto max-w-md space-y-3 p-4" data-testid="session-unread">
      <p className="text-sm text-foreground">
        Whether you are signed in could not be read: {why}.{" "}
        <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={onAgain}>
          Check again
        </button>
      </p>
      <KillSwitchPress about="It is sent as whoever this browser is signed in as: this server takes it from an administrator, and says so if it does not." />
    </div>
  );
}

/** The Failsafe console by itself, for the screen shown when a page crashed: its own providers, and its answers' toasts. */
const failsafeAlone = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <FailsafeConsole showActivity={false} />
    </TooltipProvider>
  </QueryClientProvider>
);

function App() {
  const [, setLocation] = useLocation();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);
  // Why this browser was signed out, when the server ended its session itself: said on the sign-in page.
  const [signedOut, setSignedOut] = useState<SignedOut | null>(null);
  /** Why the session, opened through the identity provider, holds only its stops now; null while it holds more. */
  const [stopsOnly, setStopsOnly] = useState<WhyStopsOnly | null>(null);
  /** An emergency session: whose code it is. It has no user, and its one page has the stops. */
  const [emergency, setEmergency] = useState<{ holder: string } | null>(null);
  /** Why the session could not be read, while it could not: then nobody is known to be signed out. */
  const [unread, setUnread] = useState<string | null>(null);

  // Apply the theme before anything renders so the login screen is themed too.
  useEffect(() => {
    applyStoredTheme();
  }, []);

  const [checks, setChecks] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void checkAuth().then((state) => {
      if (cancelled) return;
      setUser(state.user);
      // A check that could not be read takes back no reason already known.
      setSignedOut((known) => state.signedOut ?? (state.unread !== undefined ? known : null));
      setEmergency(state.emergency ?? null);
      setStopsOnly(state.stopsOnly ?? null);
      setUnread(state.unread ?? null);
      setStatus(state.authenticated && state.user ? "authenticated" : "anonymous");
    });
    return () => {
      cancelled = true;
    };
  }, [checks]);

  // A session can expire, or the server restart, while the app is open. Without
  // this the app stayed in its authenticated state and every screen showed an
  // empty list, which reads as lost data rather than as a lost session.
  useEffect(
    () =>
      onUnauthorized((why) => {
        // The signed-in screens leave the page now, and only then is what they read let go. Emptied first,
        // each of them read again, was refused again and emptied it again, and with answers quicker than the
        // page is drawn the sign-in page never came.
        flushSync(() => {
          // Every read of a page is refused at once: one that says nothing of it takes no reason back.
          setSignedOut((known) => why ?? known);
          setUser(null);
          setEmergency(null);
          setStatus("anonymous");
        });
        queryClient.clear();
        setLocation("/login");
      }),
    [setLocation],
  );

  // An account marked to change its password while the app was open: the
  // server refuses it everything but that and the stops, so the session is
  // read again and the change-password screen comes first.
  useEffect(
    () =>
      onPasswordChangeRequired(() => {
        void checkAuth().then((state) => {
          if (state.authenticated && state.user) setUser(state.user);
        });
      }),
    [],
  );

  // The identity provider no longer vouches for the session, or it is too old: the stops stay, on a page of their own.
  useEffect(
    () =>
      onSignInAgain(() => {
        void checkAuth().then((state) => {
          if (state.authenticated && state.stopsOnly) setStopsOnly(state.stopsOnly);
        });
      }),
    [],
  );

  const handlePasswordChanged = useCallback(
    (nextUser: PublicUser) => {
      queryClient.clear();
      setUser(nextUser);
      setLocation("/dashboard");
    },
    [setLocation],
  );

  const handleAuthenticated = useCallback(
    (nextUser: PublicUser) => {
      setUser(nextUser);
      setSignedOut(null);
      setStopsOnly(null);
      setUnread(null);
      setStatus("authenticated");
      setLocation("/dashboard");
    },
    [setLocation],
  );

  const handleEmergency = useCallback((session: { holder: string }) => {
    queryClient.clear();
    setSignedOut(null);
    setUnread(null);
    setEmergency(session);
  }, []);

  const handleLogout = useCallback(async () => {
    await apiLogout();
    queryClient.clear();
    setUser(null);
    setEmergency(null);
    setStatus("anonymous");
    setLocation("/login");
  }, [setLocation]);

  let content: JSX.Element;
  if (status === "loading") {
    content = (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div
          className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-primary border-r-transparent"
          role="status"
          aria-label="Checking your session"
        />
      </div>
    );
  } else if (!user && emergency !== null) {
    content = <Emergency holder={emergency.holder} onLogout={handleLogout} />;
  } else if (!user) {
    content = (
      <>
        {unread !== null && <SessionUnread why={unread} onAgain={() => setChecks((n) => n + 1)} />}
        <Login onAuthenticated={handleAuthenticated} onEmergency={handleEmergency} signedOut={signedOut} />
      </>
    );
  } else if (stopsOnly !== null) {
    content = <StopsOnly why={stopsOnly} username={user.username} admin={isAdmin(user)} onLogout={handleLogout} />;
  } else if (mustChangePassword(user)) {
    // Before anything else. The kill switch is on this screen for an admin:
    // nothing that stops a scan waits on the password being changed.
    content = (
      <ChangePassword user={user} admin={isAdmin(user)} onChanged={handlePasswordChanged} onLogout={handleLogout} />
    );
  } else {
    content = (
      <AppShell onLogout={handleLogout} isAdmin={isAdmin(user)} username={user.username}>
        <RecordAdoptionOnSignIn />
        <RouteTransition>
          <AccountRole.Provider value={user.role}><AppRoutes admin={isAdmin(user)} /></AccountRole.Provider>
        </RouteTransition>
      </AppShell>
    );
  }

  return (
    <ErrorBoundary failsafe={failsafeAlone}>
      <QueryClientProvider client={queryClient}>
        {/* "user": honour the OS prefers-reduced-motion setting for every
            Framer Motion animation (page reveals, the custom cursor, hovers).
            Transform/scale motion is dropped for those users while opacity
            still fades, so nothing is left stuck invisible. */}
        <MotionConfig reducedMotion="user" nonce={styleNonce}>
        <TooltipProvider>
          <SmoothScroll>
            {/* The ambient layer is decorative, so a machine that cannot give
                it a WebGL context loses the gradient and keeps the app. */}
            <WebGLBoundary label="ambient field" fallback={null}>
              <Suspense fallback={null}>
                <AmbientField />
              </Suspense>
            </WebGLBoundary>
            <MagneticCursor />
            <CursorGlow />
            <Toaster />
            {content}
          </SmoothScroll>
        </TooltipProvider>
        </MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
