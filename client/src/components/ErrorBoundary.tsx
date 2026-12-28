/**
 * The screen shown when a page crashes while it is drawn.
 *
 * SAFETY: it keeps the kill switch, a way to the Failsafe console, and a link to the page the
 * server writes by itself (server/stop-page.ts). What crashed is not known here and may be any
 * part of the console, so the screen is plain elements: none of the console's own components,
 * no icon, no read. It decides nothing about who may press: the server does.
 */
import { Component, useState, type ErrorInfo, type ReactNode } from "react";
import type { Pressed } from "@shared/kill-switch-said";

import { pressKillSwitch } from "@/lib/killSwitchPress";

const BUTTON = "rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted";

/** The Failsafe console as it is drawn here: if it is what crashed, that is said, and the rest of the screen stays. */
class DrawnHere extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <p className="text-sm text-foreground" data-testid="text-crash-failsafe">
        The Failsafe console could not be drawn here either. The kill switch above still stops every running scan and retest, and a pause, a
        stand-down or a terminate can be drafted and signed on the failsafe control plane itself.
      </p>
    );
  }
}

/** Drawn inside DrawnHere, so that whatever it does when it is drawn is caught there. */
function Asked({ draw }: { draw: () => ReactNode }) {
  return <>{draw()}</>;
}

/** Every way to stop that this screen can offer. */
function CrashStops({ failsafe }: { failsafe?: () => ReactNode }) {
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);

  const engage = async () => {
    setSending(true);
    setPressed(await pressKillSwitch());
    setSending(false);
  };

  return (
    <div className="space-y-4 rounded-lg border border-destructive bg-card p-6" data-testid="crash-stops">
      <h2 className="text-lg font-semibold text-foreground">Stop what is running</h2>
      <p className="text-sm text-muted-foreground">
        The kill switch stops every running scan and retest, and refuses every write but a stop. It works without the page that crashed. This server
        takes it from an administrator, and says so if it does not.
      </p>
      {/* Never disabled while a press is out: pressing it twice sends the stops twice, which is harmless. */}
      <button type="button" className="w-full rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground" onClick={() => void engage()} data-testid="button-crash-kill-switch">
        {sending ? "Engaging... (press to resend)" : "Engage kill switch"}
      </button>
      {pressed && <p role="status" className={`text-sm ${pressed.took ? "text-foreground" : "font-medium text-destructive"}`} data-took={pressed.took} data-testid="text-crash-kill-switch">{pressed.said}</p>}
      <div className="flex flex-wrap gap-3">
        {failsafe !== undefined && (
          <button type="button" className={BUTTON} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="button-crash-failsafe">
            {open ? "Close the Failsafe console" : "Open the Failsafe console here"}
          </button>
        )}
        <a href="/stop" className={BUTTON} data-testid="link-stop-page">The kill switch on a page of its own</a>
      </div>
      {open && failsafe !== undefined && <DrawnHere><Asked draw={failsafe} /></DrawnHere>}
    </div>
  );
}

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /** The Failsafe console, drawn by itself when it is asked for on the crash screen, and not before. */
  failsafe?: () => ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
  errorInfo?: ErrorInfo;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Error caught by boundary:", error, errorInfo);
    this.setState({ error, errorInfo });
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;

    return (
      <div className="min-h-screen bg-background p-4">
        <div className="mx-auto max-w-5xl space-y-6 py-8">
          <div className="space-y-2">
            <h1 className="text-3xl font-bold text-foreground">Something went wrong</h1>
            <p className="text-muted-foreground">
              The application encountered an unexpected error. The error was written to the browser console, and its details are shown below.
            </p>
          </div>

          <CrashStops failsafe={this.props.failsafe} />

          <div className="space-y-4 rounded-lg border bg-card p-6">
            <h2 className="text-sm font-semibold text-muted-foreground">Error Details</h2>
            <code className="block p-3 bg-muted rounded text-sm overflow-auto max-h-32">
              {this.state.error?.message || "Unknown error occurred"}
            </code>
            {process.env.NODE_ENV === "development" && this.state.errorInfo && (
              <pre className="p-3 bg-muted rounded text-xs overflow-auto max-h-48">{this.state.errorInfo.componentStack}</pre>
            )}
            {/* Links, not the app's own routing: each loads the page anew. */}
            <div className="flex flex-wrap gap-3">
              <a href="/dashboard" className={BUTTON}>Go to Dashboard</a>
              <button type="button" className={BUTTON} onClick={() => window.location.reload()}>Reload Application</button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
