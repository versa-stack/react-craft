// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement, type ComponentType } from "react";
import type { CraftNode } from "@versa-stack/craft-core";
import { bindableElement, bindableProps } from "@versa-stack/craft-core";
import { CraftNodeTree, type CraftNodeResolverMapReact } from "../src/index";

const node = (
  uuid: string,
  componentName: unknown,
  props: Record<string, unknown> = {},
  children: CraftNode[] = [],
): CraftNode =>
  ({
    uuid,
    componentName,
    props,
    slots: { default: children },
  }) as CraftNode;

const resolverMap = {
  div: { componentName: "div" },
  a: { componentName: "a" },
  img: { componentName: "img" },
  iframe: { componentName: "iframe" },
  em: { componentName: "em" },
  CraftCanvas: { componentName: "CraftCanvas" },
  // A map may name a refused element; the stored name still creates none.
  script: { componentName: "script" },
  base: { componentName: "base" },
  meta: { componentName: "meta" },
  link: { componentName: "link" },
  style: { componentName: "style" },
};

const render = (
  nodes: CraftNode[],
  map: CraftNodeResolverMapReact = resolverMap,
) =>
  renderToString(
    createElement(CraftNodeTree, { nodes, resolverMap: map }),
  ).replace(/<!--.*?-->/g, "");

describe("bindableProps through CraftNodeTree", () => {
  it.each([
    ["innerHTML", "x"],
    ["outerHTML", "x"],
    ["textContent", "x"],
    ["innerText", "x"],
    ["srcDoc", "x"],
    ["protocol", "x:"],
    ["onclick", "x"],
    ["ONLOAD", ["x"]],
    [".id", "x"],
    ["^id", "x"],
    ["text", "x"],
  ])("binds no %s on an element", (name, value) => {
    const html = render([
      node("n", "a", { [name]: value, title: "ok" }, [node("c", "em", {}, [])]),
    ]);
    expect(html).toContain('title="ok"');
    expect(html.toLowerCase()).not.toContain(name.toLowerCase());
  });

  it.each([
    ["href", "javascript:x"],
    ["src", "data:x"],
    ["action", " vbscript:x"],
    ["formAction", "java\tscript:x"],
    ["xlink:href", "\u0000javascript:x"],
    ["poster", "blob:x"],
    ["data", ["javascript:x"]],
    ["to", "javascript:x"],
    ["values", "#a; javascript:x"],
  ])("binds no %s %j on an element", (name, value) => {
    const html = render([node("n", "a", { [name]: value })]);
    expect(html).not.toContain(name.toLowerCase().replace(/^xlink:/, ""));
  });

  it.each([
    ["href", "http://a"],
    ["href", "https://a"],
    ["href", "mailto:a@b"],
    ["href", "tel:1"],
    ["src", "/a:b"],
    ["href", "?q=a:b"],
    ["href", "#a"],
    ["href", "//a"],
    ["title", "javascript:x"],
    ["data-x", "x"],
    ["width", 1],
  ])("keeps %s %j on an element", (name, value) => {
    const html = render([node("n", "a", { [name]: value })]);
    expect(html.toLowerCase()).toContain(
      `${name.toLowerCase()}="${String(value)}"`,
    );
  });

  const images = ["png", "jpeg", "gif", "webp", "avif", "svg+xml"].map(
    (type) => `data:image/${type};base64,AA`,
  );

  it.each([...images, "data:image/svg+xml,%3Csvg/%3E", "blob:https://a/b"])(
    "paints %s only where the browser paints it",
    (url) => {
      expect(render([node("i", "img", { src: url })])).toContain(
        `src="${url}"`,
      );
      expect(render([node("f", "a", { href: url })])).not.toContain(
        `href="${url}"`,
      );
    },
  );

  it("binds on… props only when they are functions", () => {
    const Card: ComponentType<Record<string, unknown>> = (props) =>
      createElement("p", null, String(typeof props.onLabel));
    const map = {
      Card: { componentName: "Card", component: Card, props: [] },
    };
    const host = {
      Card: { ...map.Card, defaultProps: { onLabel: () => "On" } },
    };
    // Stored content cannot hold a function, so a stored on… string binds
    // nothing; a host-supplied function reaches the component.
    expect(render([node("n", "Card", { onLabel: "On" })], map)).toContain(
      "undefined",
    );
    expect(render([node("n", "Card")], host)).toContain(
      "function",
    );
  });
});

describe("bindableElement through CraftNodeTree", () => {
  it.each(["p", "H1", "svg"])(
    "creates a %s element",
    (name) => {
      expect(bindableElement(name)).toBe(name);
    },
  );

  it.each([
    "my-element",
    "foreignObject",
    "iframe",
    "SCRIPT",
    "base",
    "meta",
    "link",
    "Style",
    "x:script",
    "svg:script",
    "a:SCRIPT",
    "a b",
    "1a",
    "",
    null,
    undefined,
    1,
    {},
  ])("creates no element for %j", (name) => {
    expect(bindableElement(name)).toBeNull();
  });

  it.each(["script", "base", "meta", "link", "style"])(
    "keeps the children of a refused %s element",
    (name) => {
      const html = render([node("n", name, {}, [node("c", "em", {}, [])])]);
      expect(html).toContain("<em");
      expect(html).not.toContain(`<${name}`);
    },
  );

  it.each([{ render: true }, ["Card"], 1, true, null])(
    "keeps the children of a stored name that is %j",
    (value) => {
      const html = render([
        node("n", "CraftCanvas", { componentName: value }, [
          node("c", "em", {}, []),
        ]),
      ]);
      expect(html).toContain("<em");
      expect(html).not.toContain("<aside");
    },
  );

  it("keeps the children of a canvas whose stored tag is refused", () => {
    const html = render([
      node("n", "CraftCanvas", { componentName: "script" }, [
        node("c", "em", {}, []),
      ]),
    ]);
    expect(html).toContain("<em");
    expect(html).not.toContain("<script");
  });
});

describe("bindableProps for a component", () => {
  const Card: ComponentType<Record<string, unknown>> = (props) =>
    createElement("div", null, Object.keys(props).sort().join(","));
  const map = {
    Card: {
      componentName: "Card",
      component: Card,
      props: ["innerHTML", "text", "href", "data", "inner-html"],
    },
  };

  it("refuses markup props and bad URLs, keeps the rest", () => {
    const html = render(
      [
        node("n", "Card", {
          innerHTML: "x",
          text: "x",
          href: "javascript:x",
          data: "data:x",
          onLabel: "On",
          "inner-html": "x",
        }),
      ],
      map,
    );
    expect(html).not.toContain("inner-html");
    expect(html).toContain("text");
    expect(html).not.toContain("data");
    expect(html).not.toContain("innerHTML");
    expect(html).not.toContain("href");
    expect(html).not.toContain("onLabel");
  });

  it("drops a __proto__ key from stored JSON", () => {
    const bound = bindableProps(
      JSON.parse('{"__proto__":{"onclick":"x"}}'),
      "div",
      [],
    );
    expect(Object.keys(bound)).toEqual([]);
    expect(Object.getPrototypeOf(bound)).toBe(Object.prototype);
  });
});
