import { Component, createElement, Suspense, type ReactNode } from "react";
import type { CraftNode } from "@versa-stack/craft-core";

type Props = { node: CraftNode; children?: ReactNode };
type State = { node: CraftNode; failed: boolean };

/**
 * Keeps a node that fails to render from costing the page. The `Suspense`
 * does so on the server, where error boundaries do not run.
 */
export class NodeBoundary extends Component<Props, State> {
  state: State = { node: this.props.node, failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State) {
    // A changed node gets another try.
    return props.node === state.node
      ? null
      : { node: props.node, failed: false };
  }

  componentDidCatch(error: unknown) {
    console.error(`Node "${this.props.node.uuid}" failed to render:`, error);
  }

  render() {
    return this.state.failed
      ? null
      : createElement(Suspense, { fallback: null }, this.props.children);
  }
}
