import {
  createElement,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
} from "react";
import {
  buildCraftNodeTree,
  CraftNode,
  CraftNodeDatasource,
  CraftNodePropsContext,
  CraftNodeResolver,
  CraftNodeResolverMap,
  MAX_NODE_DEPTH,
  MAX_PAGE_NODES,
  mergeRichTextContext,
  type RichTextContext,
} from "@versa-stack/craft-core";
import { CraftRichTextContext } from "./richTextContext";
import { renderNode } from "./CraftReactNode";
import type { TreeRuntime } from "./treeRuntime";
import { createPageBudget } from "./pageBudget";

/** A React component, or the name of an intrinsic element such as `"section"`. */
export type CraftReactComponent =
  ComponentType<Record<string, unknown>> | string;

export type CraftNodeResolverMapReact = CraftNodeResolverMap<
  unknown,
  CraftReactComponent
>;

export type CraftNodeTreeProps = {
  /** The page tree's root nodes, usually a canvas' children. */
  nodes: CraftNode[];
  /** The component lookup of craft-core, holding React components. */
  resolverMap?: CraftNodeResolverMapReact;
  /** A prebuilt resolver; wins over `resolverMap`. */
  resolver?: CraftNodeResolver<unknown, CraftReactComponent>;
  /** Resolved datasources by node uuid — build them with craft-core's `mapData`. */
  nodeDataMap?: Record<string, CraftNodeDatasource | null>;
  /** Event context; `dispatch` receives every declared node interaction. */
  eventsContext?: Record<string, unknown>;
  /** Top-level context buckets for `slotsPropsPropsMap` bindings. */
  context?: CraftNodePropsContext;
  /** Site-wide rich text settings — language, colours, fonts — merged over an
   * outer `CraftRichTextContext` and read by `RichTextView` inside the tree. */
  richText?: RichTextContext;
  /** Called while rendering when the page has more nodes than it may. */
  onLimit?: () => void;
};

// Counts as `buildCraftNodeTree` does, up to one past the page's limit.
const isTooLarge = (root: CraftNode): boolean => {
  const above = new Set<CraftNode>();
  let count = 0;
  const visit = (node: CraftNode) => {
    count += 1;
    above.add(node);
    for (const children of Object.values(node.slots || {})) {
      for (const child of Array.isArray(children) ? children : []) {
        if (count > MAX_PAGE_NODES || above.size >= MAX_NODE_DEPTH) break;
        if (child && typeof child === "object" && !above.has(child))
          visit(child);
      }
    }
    above.delete(node);
  };
  visit(root);
  return count > MAX_PAGE_NODES;
};

// Building cuts the host's own tree, so a later count would not see it.
const cutRoots = new WeakSet<CraftNode>();

// Fills in ids and leaves out children that contain themselves or lie too
// deep. A frozen tree is copied first; a root that stays unusable is left out.
const checked = (node: CraftNode): CraftNode[] => {
  if (!node || typeof node !== "object") return [];
  if (isTooLarge(node)) cutRoots.add(node);
  try {
    return [buildCraftNodeTree(node)];
  } catch {
    try {
      return [buildCraftNodeTree(structuredClone(node))];
    } catch (e) {
      console.error(`Node "${node.uuid}" was left out:`, e);
      return [];
    }
  }
};

const collectNodes = (nodes: CraftNode[], into: Map<string, CraftNode>) => {
  for (const node of nodes) {
    into.set(node.uuid, node);
    for (const children of Object.values(node.slots || {}))
      collectNodes(children, into);
  }
};

/**
 * Renders a craft-core page tree with React: each node becomes a
 * `createElement` of its resolved component, named slots arrive as props of
 * that name and the default slot as `children`.
 */
export function CraftNodeTree(props: CraftNodeTreeProps): ReactElement {
  const resolver = useMemo(
    () =>
      props.resolver ||
      new CraftNodeResolver<unknown, CraftReactComponent>(
        props.resolverMap || {},
      ),
    [props.resolver, props.resolverMap],
  );
  const { nodes, nodeMap, cut } = useMemo(() => {
    const nodes = props.nodes.flatMap(checked);
    const nodeMap = new Map<string, CraftNode>();
    collectNodes(nodes, nodeMap);
    const cut = props.nodes.some((node) => cutRoots.has(node));
    return { nodes, nodeMap, cut };
  }, [props.nodes]);
  const [, setVersion] = useState(0);
  const runtime = useRef<TreeRuntime>({
    bag: {},
    nodeMap,
    pageState: {},
    bump: () => setVersion((v) => v + 1),
  }).current;
  runtime.nodeMap = nodeMap;

  // The `richText` prop merges over an outer context, as the Vue renderers
  // merge their prop over the injected site context.
  const outer = useContext(CraftRichTextContext);
  const richText = useMemo(
    () => mergeRichTextContext(outer, props.richText),
    [outer, props.richText],
  );

  const budget = createPageBudget(props.onLimit);
  if (cut) budget.tell();

  return createElement(
    CraftRichTextContext.Provider,
    { value: richText },
    nodes.map((node) =>
      renderNode(node.uuid, {
        budget,
        craftNode: node,
        resolver,
        nodeDataMap: props.nodeDataMap,
        eventsContext: props.eventsContext,
        context: props.context || {},
        runtime,
      }),
    ),
  );
}
