import {
  createNodeBudget,
  MAX_PAGE_NODES,
  type CraftNodeBudget,
} from "@versa-stack/craft-core";

export type PageBudget = {
  /** Takes one node for a rendered instance, once however often it renders. */
  admit: (instance: string) => boolean;
  /** Bounds the data rows a slot builds to what the page has left. */
  rows: CraftNodeBudget;
};

/** One for each render of the page, so a server never shares it between requests. */
export const createPageBudget = (onLimit?: () => void): PageBudget => {
  const nodes = createNodeBudget(MAX_PAGE_NODES);
  const admitted = new Set<string>();
  let left = MAX_PAGE_NODES;
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    onLimit?.();
  };
  return {
    admit: (instance) => {
      if (admitted.has(instance)) return true;
      if (!nodes.take()) {
        tell();
        return false;
      }
      admitted.add(instance);
      left -= 1;
      return true;
    },
    // Rows are counted when they render, through `admit`; taking them here as
    // well would count them twice.
    rows: {
      take: (count = 1) => {
        if (count <= left) return count;
        if (!told)
          console.error("The page has too many nodes; some rows were left out.");
        tell();
        return left;
      },
    },
  };
};
