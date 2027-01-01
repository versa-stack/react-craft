import {
  createElement,
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  buildChildContext,
  craftNodeIsCanvas,
  buildNodeEventHandlers,
  capturedFor,
  computeSlotChildren,
  isVisible,
  renderableSlots,
  resolveNodeContextProps,
  resolveNodeDatasource,
  CraftNode,
  CraftNodeDatasource,
  CraftNodePropsContext,
  CraftNodeResolver,
  bindableElement,
  storedName,
} from "@versa-stack/craft-core";
import { DOM_EVENT_PROPS, reactEventProp, domTargetValue } from "./domEvents";
import type { CraftReactComponent } from "./CraftNodeTree";
import { NodeBoundary } from "./NodeBoundary";
import { dropRefusedValue, nodeProps } from "./nodeProps";
import type { PageBudget } from "./pageBudget";
import { shallowEqual, type TreeRuntime } from "./treeRuntime";

type CraftReactNodeProps = {
  craftNode: CraftNode;
  budget: PageBudget;
  resolver: CraftNodeResolver<unknown, CraftReactComponent>;
  nodeDataMap?: Record<string, CraftNodeDatasource | null>;
  eventsContext?: Record<string, unknown>;
  context: CraftNodePropsContext;
  runtime: TreeRuntime;
};

/** A node inside its own error boundary. */
export const renderNode = (key: string, props: CraftReactNodeProps) =>
  createElement(
    NodeBoundary,
    { key, node: props.craftNode },
    createElement(CraftReactNode, props),
  );

function CraftReactNode(props: CraftReactNodeProps): ReactElement | null {
  const {
    craftNode,
    budget,
    resolver,
    nodeDataMap,
    eventsContext,
    context,
    runtime,
  } = props;
  const instance = useId();

  const [selfProps, setSelfProps] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // What a person last typed into a controlled field; cleared when the host's
  // props change, as the Vue renderer's typedModel does.
  const [typed, setTyped] = useState<{
    name: string;
    value: unknown;
    gen: number;
  }>();
  const staticGen = useRef(0);
  const lastStatic = useRef<Record<string, unknown> | undefined>(undefined);
  const lastInitial = useRef<unknown>(undefined);

  // The node renders when it is visible. A name no resolver entry covers
  // falls back to the element the stored name gives — the same fallback the
  // Vue renderer applies — and a refused name leaves only the children.
  const resolvedNode = resolver.resolveNode(craftNode);
  const admitted = isVisible(craftNode) && budget.admit(instance);
  useEffect(
    () => (admitted ? budget.hold(instance) : undefined),
    [admitted, budget, instance],
  );
  if (!admitted) return null;

  // `resolveComponent` honours a resolver's onResolveComponent hook and the
  // canvas' props.componentName; an entry without a component — or no entry
  // at all — falls back to the stored name, a raw element tag through
  // `bindableElement`, so "script" keeps its children and no tag. A canvas
  // without an entry renders the tag its props name.
  let component:
    CraftReactComponent | (() => Promise<CraftReactComponent>) | null =
    resolver.resolveComponent(craftNode) ??
    (craftNodeIsCanvas(craftNode)
      ? storedName(craftNode.props?.componentName)
      : (resolvedNode?.componentName ?? storedName(craftNode.componentName)));
  if (typeof component === "string") component = bindableElement(component);

  const contextProps = resolveNodeContextProps(craftNode, context, resolver);

  const uuid = craftNode.uuid;
  const bag = runtime.bag;

  const element = typeof component === "string" ? component : "";
  const isElement = element !== "";
  const defaults = resolvedNode?.defaultProps || {};
  const staticProps = {
    ...defaults,
    ...craftNode.props,
    ...contextProps,
  };
  if (!shallowEqual(lastStatic.current, staticProps)) {
    lastStatic.current = staticProps;
    staticGen.current += 1;
  }
  // A field the content or its data prefilled holds that value until someone
  // types, so an interaction reading ctx.nodeValues sees it too — seeded like
  // the Vue renderer's watchEffect.
  {
    const bound = nodeProps(
      { ...craftNode.props, ...contextProps },
      defaults,
      element,
      resolvedNode,
    );
    const initial = bound.modelValue ?? bound.defaultValue ?? bound.value;
    const entry = bag[uuid] || {};
    if (
      initial !== undefined &&
      !("value" in entry && entry.value !== lastInitial.current)
    ) {
      bag[uuid] = { ...entry, value: initial };
      lastInitial.current = initial;
      capturedFor(bag).add(uuid);
    }
  }

  // A value captured from what a user typed stays readable as ctx.nodeValues
  // but is never bound back as a prop, as in the Vue renderer.
  const runtimeProps = { ...(bag[uuid] || {}) };
  if (capturedFor(bag).has(uuid)) delete runtimeProps.value;

  const handlers = buildNodeEventHandlers(
    craftNode,
    eventsContext || {},
    {
      getNodes: () => Object.fromEntries(runtime.nodeMap.entries()),
      getNode: (u) => runtime.nodeMap.get(u) ?? null,
      nodeValues: bag,
      setNodeProps: (u, patch) => {
        if ("value" in patch) capturedFor(bag).delete(u);
        bag[u] = { ...(bag[u] || {}), ...patch };
        runtime.bump();
      },
      setSelfProps: (patch) => setSelfProps((prev) => ({ ...prev, ...patch })),
      state: runtime.pageState,
      getData: () => context?.data,
    },
    {
      isBusy: () => busyRef.current,
      setBusy: (v) => {
        busyRef.current = v;
        setBusy(v);
      },
    },
    resolvedNode?.events,
  );

  const captureValue = (value: unknown) => {
    const captured = capturedFor(bag);
    const hostSet = "value" in (bag[uuid] || {}) && !captured.has(uuid);
    bag[uuid] = { ...(bag[uuid] || {}), value };
    if (hostSet) {
      // A host-set value stays bound: re-render so the field follows typing.
      runtime.bump();
    } else {
      captured.add(uuid);
    }
  };

  const boundProps = nodeProps(
    { ...craftNode.props, ...contextProps, ...runtimeProps, ...selfProps },
    defaults,
    element,
    resolvedNode,
  );
  // A controlled field shows what was typed until the host's props change;
  // otherwise it snaps back and its next commit resends the old value. A
  // component that emitted update:modelValue accepts modelValue by convention.
  const typedNow =
    typed &&
    typed.gen === staticGen.current &&
    (typed.name in boundProps || (!isElement && typed.name === "modelValue"))
      ? { [typed.name]: typed.value }
      : {};
  const elementProps: Record<string, unknown> = {
    ...boundProps,
    ...typedNow,
    ...(busy ? { "aria-busy": "true" } : {}),
    key: uuid,
  };

  for (const [on, handler] of Object.entries(handlers)) {
    const prop = reactEventProp(on);
    // A DOM element takes only props React knows; a custom component also
    // receives the `onX` props for the events it emits itself.
    if (!isElement || DOM_EVENT_PROPS[on]) elementProps[prop] = handler;
  }
  // Typed input is captured into nodeValues alongside any declared handler.
  const composeCapture = (
    name: string,
    capture: (...args: unknown[]) => void,
  ) => {
    const declared = elementProps[name] as
      ((...a: unknown[]) => void) | undefined;
    elementProps[name] = (...args: unknown[]) => {
      capture(...args);
      declared?.(...args);
    };
  };
  const captureDom = (e: unknown) => {
    // A synthetic event (a select that emits change without a target) carries
    // no value; capturing it would erase the one update:modelValue just set.
    const { found, value } = domTargetValue(e);
    if (!found) return;
    captureValue(value);
    if ("value" in elementProps)
      setTyped({ name: "value", value, gen: staticGen.current });
  };
  const captureModel = (v: unknown) => {
    captureValue(v);
    setTyped({ name: "modelValue", value: v, gen: staticGen.current });
  };
  composeCapture("onInput", captureDom);
  composeCapture("onChange", captureDom);
  if (!isElement) composeCapture("onUpdateModelValue", captureModel);

  const data = resolveNodeDatasource(craftNode, nodeDataMap, context?.data);
  const slotNodes = craftNode.slots || {};
  // A slot the resolved component declares props for arrives as a function the
  // component calls with its slot props — the render-prop counterpart of a Vue
  // scoped slot. Other slots arrive as already-rendered nodes.
  const scopedSlotNames = new Set(
    Object.entries(resolver.getSlotsProps(craftNode) || {})
      .filter(([, keys]) => keys.length > 0)
      .map(([name]) => name),
  );

  const renderedSlots: ReactNode[] = [];
  for (const slotName of renderableSlots(craftNode, resolvedNode)) {
    const render = (slotProps: Record<string, unknown>) =>
      data?.type
        ? computeSlotChildren(
            data,
            slotNodes[slotName] || [],
            slotName,
            budget.rows,
          ).map((item) =>
            renderNode(item.key, {
              budget,
              craftNode: item.craftNode,
              resolver,
              nodeDataMap,
              eventsContext,
              context: buildChildContext(
                craftNode,
                resolver,
                context,
                slotName,
                slotProps,
                item.dataItem,
              ),
              runtime,
            }),
          )
        : (slotNodes[slotName] || []).map((child) =>
            renderNode(child.uuid, {
              budget,
              craftNode: child,
              resolver,
              nodeDataMap,
              eventsContext,
              context: buildChildContext(
                craftNode,
                resolver,
                context,
                slotName,
                slotProps,
              ),
              runtime,
            }),
          );
    const slotContent =
      !isElement && scopedSlotNames.has(slotName)
        ? (slotProps: Record<string, unknown> = {}) => render(slotProps)
        : render({});
    elementProps[slotName === "default" ? "children" : slotName] = slotContent;
    renderedSlots.push(
      ...(typeof slotContent === "function" ? render({}) : slotContent),
    );
  }

  dropRefusedValue(element, elementProps);

  // A refused element name leaves only its children — Vue's ChildrenOnly.
  if (component === null)
    return createElement(Fragment, { key: uuid }, renderedSlots);

  return createElement(
    component as ComponentType<Record<string, unknown>>,
    elementProps,
  ) as ReactElement;
}
