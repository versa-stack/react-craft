import { MAX_PAGE_NODES, type CraftNodeBudget } from "@versa-stack/craft-core";

export type PageBudget = {
  /** Whether a rendering instance fits, once however often it renders. */
  admit: (instance: string) => boolean;
  /** Keeps a mounted instance counted; returns what gives it back on unmount. */
  hold: (instance: string) => () => void;
  /** Bounds the data rows one slot builds. */
  rows: CraftNodeBudget;
  /** Tells the host, once, that nodes were left out. */
  tell: () => void;
};

/** One for each render of the page, so a server never shares it between requests. */
export const createPageBudget = (onLimit?: () => void): PageBudget => {
  const held = new Set<string>();
  // Admitted but not mounted; on a server, every admitted node.
  const pending = new Set<string>();
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    onLimit?.();
  };
  return {
    admit: (instance) => {
      if (held.has(instance) || pending.has(instance)) return true;
      if (held.size + pending.size >= MAX_PAGE_NODES) {
        if (!told) console.error("The page has too many nodes; some were left out.");
        tell();
        return false;
      }
      pending.add(instance);
      return true;
    },
    hold: (instance) => {
      held.add(instance);
      // What is left over comes from renders React threw away.
      pending.clear();
      return () => {
        held.delete(instance);
      };
    },
    // Rows count when they render, through `admit`; a slot that renders again
    // must get all of its rows again.
    rows: {
      take: (count = 1) => {
        if (count > MAX_PAGE_NODES) tell();
        return Math.min(count, MAX_PAGE_NODES);
      },
    },
    tell,
  };
};
