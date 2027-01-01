import type { CraftNode } from "@versa-stack/craft-core";

export type TreeRuntime = {
  /** Runtime prop patches by uuid — the same bag `setNodeProps` writes. */
  bag: Record<string, Record<string, unknown>>;
  nodeMap: Map<string, CraftNode>;
  /** Page-scoped bag shared across event dispatches. */
  pageState: Record<string, unknown>;
  bump: () => void;
};

export const shallowEqual = (
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown>,
): boolean => {
  if (!a) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length && aKeys.every((k) => Object.is(a[k], b[k]))
  );
};
