import { createElement as h } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindableElement,
  bindableProps,
  type CraftNode,
} from "@versa-stack/craft-core";
import rows from "@versa-stack/craft-core/fixtures/refused-props.json";
import { CraftNodeTree, type CraftNodeResolverMapReact } from "../../src/index";

// Every row of the shared table, as an element node and as a component that
// spreads its props onto that element.
const elementOf = (name: string) =>
  bindableElement(name) && name !== "body" ? name : "div";

const Spread = (p: Record<string, unknown>) => {
  // The renderer's own capture handlers are no stored props.
  const { as, onUpdateModelValue: _, ...rest } = p;
  return h(as as string, bindableProps(rest, as as string, []));
};

const cases = rows.map((row, index) => ({ ...row, index }));

const build = ({ element, props }: (typeof cases)[number]) => {
  const tag = elementOf(element);
  const resolverMap: CraftNodeResolverMapReact = {
    [tag]: { componentName: tag },
    Spread: {
      componentName: "Spread",
      component: Spread,
      props: Object.keys(props),
      defaultProps: { as: tag },
    },
  };
  const nodes = [tag, "Spread"].map(
    (componentName, i) =>
      ({
        uuid: `n${i}`,
        componentName,
        props: structuredClone(props),
        slots: {},
      }) as CraftNode,
  );
  return h(CraftNodeTree, { nodes, resolverMap });
};

const expectClean = (host: HTMLElement) => {
  expect(host.querySelector("[data-raw]")).toBeNull();
  for (const el of host.querySelectorAll("*")) {
    for (const { name, value } of el.attributes) {
      expect(name.startsWith("on")).toBe(false);
      expect(value).not.toMatch(/javascript:|foreign\.invalid/);
    }
  }
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.restoreAllMocks());

describe("the shared table of refused props", () => {
  it.each(cases)("row $index on $element", async (row) => {
    const error = vi.spyOn(console, "error");
    const server = document.createElement("div");
    server.innerHTML = renderToString(build(row));
    expectClean(server);

    const client = document.createElement("div");
    document.body.append(server, client);
    const hydrated = hydrateRoot(server, build(row), {
      onRecoverableError: (e) => console.error(e),
    });
    const fresh = createRoot(client);
    flushSync(() => fresh.render(build(row)));
    await tick();
    expectClean(server);
    expectClean(client);
    expect(client.querySelectorAll("*").length).toBeGreaterThanOrEqual(2);
    expect(error).not.toHaveBeenCalled();
    hydrated.unmount();
    fresh.unmount();
    server.remove();
    client.remove();
  });
});
