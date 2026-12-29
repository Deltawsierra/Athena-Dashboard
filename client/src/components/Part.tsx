/**
 * One part of a page, held apart from the rest: when what is drawn in it cannot be drawn, because an answer lacks
 * something it is drawn from, this part says that it could not be read, and the rest of the page stays.
 *
 * It guesses at nothing: what was in the part is not shown in part. The error goes to the browser's console, as the
 * crash screen's does (components/ErrorBoundary.tsx). It holds back no stop: a page whose stop would stand in a part
 * that can go like this keeps that stop outside of it.
 */
import { Component, type ReactNode } from "react";

export default class Part extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error("A part of the page could not be drawn:", error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p role="status" className="text-[13px] text-muted-foreground" data-testid="part-not-read">
        This part could not be read: the answer it is drawn from lacks something.{" "}
        <button type="button" className="text-foreground underline underline-offset-4" onClick={() => this.setState({ failed: false })}>Draw it again</button>
      </p>
    );
  }
}
