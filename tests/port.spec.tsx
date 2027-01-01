import { act, createElement as h, StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CraftNode } from "@versa-stack/craft-core";
import { CraftNodeTree, type CraftNodeResolverMapReact } from "../src/index";

const node = (
  uuid: string,
  componentName: string,
  props: Record<string, unknown> = {},
  children: CraftNode[] = [],
): CraftNode =>
  ({
    uuid,
    componentName,
    props,
    slots: { default: children },
  }) as CraftNode;

const Broken = (): never => {
  throw new Error("broken");
};

const resolverMap: CraftNodeResolverMapReact = {
  ...Object.fromEntries(
    ["div", "p", "textarea", "input", "title"].map((componentName) => [
      componentName,
      { componentName },
    ]),
  ),
  Broken: { componentName: "Broken", component: Broken },
};

const clean = (html: string) => html.replace(/<!--[\s\S]*?-->|<template[\s\S]*?<\/template>/g, "");

const server = (nodes: CraftNode[], onLimit?: () => void) =>
  clean(
    renderToString(h(CraftNodeTree, { nodes, resolverMap, onLimit })),
  );

const mount = (element: ReturnType<typeof h>) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(element));
  return { host, root };
};

afterEach(() => vi.restoreAllMocks());

describe("one failing node costs only itself", () => {
  const nodes = [
    node("a", "div", {}, [node("b", "Broken"), node("c", "p", { title: "ok" })]),
  ];

  it("on the server", () => {
    expect(server(nodes)).toBe('<div><p title="ok"></p></div>');
  });

  it("in the browser", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { host, root } = mount(h(CraftNodeTree, { nodes, resolverMap }));
    expect(clean(host.innerHTML)).toBe('<div><p title="ok"></p></div>');
    expect(error).toHaveBeenCalled();
    root.unmount();
  });
});

describe("the node budget", () => {
  const leaves = (count: number) =>
    Array.from({ length: count }, (_, i) => node(`l${i}`, "p"));

  it("limits a page, tells the host and starts anew for each render", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nodes = [node("a", "div", {}, leaves(15_000)), ...leaves(15_000)];
    const onLimit = vi.fn();
    for (let render = 0; render < 2; render++) {
      expect(server(nodes, onLimit).match(/<p>/g)!.length).toBeLessThan(20_000);
    }
    expect(onLimit).toHaveBeenCalledTimes(2);
  });

  it("does not count a node again when it renders again", () => {
    const nodes = leaves(12_000);
    const onLimit = vi.fn();
    let rerender = () => {};
    const Page = () => {
      const [, set] = useState(0);
      rerender = () => set((v) => v + 1);
      return h(CraftNodeTree, { nodes, resolverMap, onLimit });
    };
    const { host, root } = mount(h(StrictMode, null, h(Page)));
    flushSync(rerender);
    expect(host.querySelectorAll("p").length).toBe(12_000);
    expect(onLimit).not.toHaveBeenCalled();
    root.unmount();
  }, 30_000);

  it("gives back the nodes a component closes", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const error = vi.spyOn(console, "error");
    let toggle = () => {};
    const Acc = (p: { children?: ReactNode }) => {
      const [open, set] = useState(true);
      toggle = () => set((v) => !v);
      return open ? p.children : null;
    };
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() =>
      root.render(
        h(CraftNodeTree, {
          nodes: [node("a", "Acc", {}, leaves(500))],
          resolverMap: {
            ...resolverMap,
            Acc: { componentName: "Acc", component: Acc },
          },
        }),
      ),
    );
    for (let i = 0; i < 100; i++) act(() => toggle());
    expect(host.querySelectorAll("p").length).toBe(500);
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  }, 30_000);

  it("tells the host when the tree was cut before rendering", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onLimit = vi.fn();
    const tree = node("a", "div", {}, leaves(25_000));
    server([tree], onLimit);
    server([tree], onLimit);
    expect(onLimit).toHaveBeenCalledTimes(2);
  }, 30_000);

  it("ends nested data lists", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let tree = node("n40", "p");
    for (let i = 39; i >= 0; i--) {
      tree = node(`n${i}`, "div", {}, [tree]);
      tree.dataItems = "$.rows";
    }
    const rows: Record<string, unknown>[] = [{}, {}];
    rows.forEach((row) => (row.rows = rows));
    const onLimit = vi.fn();
    const html = renderToString(
      h(CraftNodeTree, {
        nodes: [tree],
        resolverMap,
        context: { data: { rows } },
        onLimit,
      }),
    );
    expect(html.match(/<div>/g)!.length).toBeLessThanOrEqual(20_000);
    expect(onLimit).toHaveBeenCalled();
  }, 30_000);

  it("leaves out a child that contains itself, also in a frozen tree", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loop = node("a", "div");
    loop.slots.default = [loop];
    expect(server([loop])).toBe("<div></div>");
    const frozen = Object.freeze(node("b", "div", {}, [node("c", "p")]));
    Object.freeze(frozen.slots);
    expect(server([frozen])).toBe("<div><p></p></div>");
  });
});

describe("stored shapes React would refuse", () => {
  const html = (name: string, props: Record<string, unknown>, children?: CraftNode[]) =>
    server([node("n", name, props, children)]);

  it("turns a text style into an object", () => {
    expect(
      html("p", { style: "color: red; background: url('a;b'); --x: 1" }),
    ).toBe(
      '<p style="color:red;background:url(&#x27;a;b&#x27;);--x:1"></p>',
    );
  });

  it("leaves out a very long text style", () => {
    expect(html("p", { style: `color: red;${"(".repeat(80_000)}` })).toBe(
      "<p></p>",
    );
  });

  it("joins class lists and objects", () => {
    expect(html("p", { class: ["a", "b"] })).toBe('<p class="a b"></p>');
    expect(html("p", { class: { a: true, b: false } })).toBe('<p class="a"></p>');
  });

  it("gives a textarea no value beside children", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const child = [node("c", "p")];
    expect(html("textarea", { value: "x" }, child)).not.toContain(">x<");
  });

  it("gives a file input no value", () => {
    const { host, root } = mount(
      h(CraftNodeTree, {
        nodes: [node("n", "input", { type: "file", value: "x" })],
        resolverMap,
      }),
    );
    expect(host.querySelector("input")).not.toBeNull();
    root.unmount();
  });

  it("keeps a title element where it is stored", () => {
    const { host, root } = mount(
      h(CraftNodeTree, { nodes: [node("n", "title")], resolverMap }),
    );
    expect(host.querySelector("title")).not.toBeNull();
    root.unmount();
  });
});
