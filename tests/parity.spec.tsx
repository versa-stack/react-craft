import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { act, createElement as h, type ReactElement, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { normalize } from "@versa-stack/craft-core/fixtures/normalize.js";
import {
  CraftNodeTree,
  CraftRichTextContext,
  RichTextView,
  useRichTextContext,
  type CraftNodeResolverMapReact,
  type CraftNodeTreeProps,
} from "../src/index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const dir = dirname(
  createRequire(import.meta.url).resolve(
    "@versa-stack/craft-core/fixtures/index.json",
  ),
);
const read = (file: string) => readFileSync(join(dir, file), "utf-8");
const names: string[] = JSON.parse(read("index.json"));

// The components the fixtures' README asks every renderer to provide.
const TwoColumns = (p: Record<string, any>) =>
  h(
    "section",
    { className: "cols" },
    h("header", null, p.title, p.header),
    h("div", { className: "main" }, p.children),
    h("aside", null, p.aside),
  );

const PlainText = (p: Record<string, any>) =>
  h(p.componentName || "p", null, p.content);

const SimpleText = (p: Record<string, any>) => {
  const site = useRichTextContext();
  const locale = p.locale ?? site.locale;
  return h(
    p.componentName || "div",
    { className: "pre-wrap" },
    p.translations?.[locale!] ??
      p.translations?.[(p.fallbackLocale ?? site.fallbackLocale)!] ??
      p.content,
  );
};

const RichText = (p: Record<string, any>) =>
  h("div", null, h(RichTextView, p));

const Container = (p: Record<string, any>) =>
  h(
    "div",
    { className: "my-4 flex flex-col gap-6 shadow-md" },
    h(
      "header",
      {
        className:
          "border-b border-slate-200 pb-4 mb-4 font-semibold min-h-8",
      },
      p.header,
    ),
    h("main", { className: "min-h-16" }, p.body),
  );

const List = (p: {
  children?: (slotProps: Record<string, unknown>) => ReactNode;
}) =>
  h(
    "ul",
    { className: "craft-list-example" },
    ["First item", "Second item", "Third item"].map((title, index) =>
      h("li", { key: title }, p.children?.({ item: { title }, index })),
    ),
  );

const resolverMap: CraftNodeResolverMapReact = {
  ...Object.fromEntries(
    ["CraftCanvas", "main", "div", "footer", "ul", "li"].map((name) => [
      name,
      { componentName: name },
    ]),
  ),
  CraftContainerExample: {
    componentName: "CraftContainerExample",
    component: Container,
    props: [],
    slots: ["header", "body"],
  },
  CraftListExample: {
    componentName: "CraftListExample",
    component: List as any,
    props: [],
    slots: ["default"],
    slotsProps: { default: ["item", "index"] },
  },
  TwoColumns: {
    componentName: "TwoColumns",
    component: TwoColumns,
    props: ["title"],
    slots: ["header", "default", "aside"],
  },
  PlainText: {
    componentName: "PlainText",
    component: PlainText,
    props: ["content", "componentName"],
    elementProps: ["componentName"],
  },
  CraftComponentRichText: {
    componentName: "CraftComponentRichText",
    component: RichText,
    props: ["content", "translations", "locale", "fallbackLocale"],
  },
  CraftComponentSimpleText: {
    componentName: "CraftComponentSimpleText",
    component: SimpleText,
    props: ["content", "componentName", "translations", "locale", "fallbackLocale"],
    elementProps: ["componentName"],
  },
};

const load = (name: string) => {
  const { nodes, nodeDataMap, richText } = JSON.parse(
    read(`${name}.json`),
  );
  const { tokens, ...site } = richText ?? {};
  if (tokens)
    site.resolveToken = (kind: string, token: string) => tokens[kind]?.[token];
  const props: CraftNodeTreeProps = {
    nodes,
    nodeDataMap,
    resolverMap,
    richText: site,
  };
  return { props, html: read(`${name}.html`).trimEnd() };
};

// Server markup, then hydration of that markup, then a client-only render:
// all three must match, without React reporting an error.
const expectParity = async (element: ReactElement, html: string) => {
  const error = vi.spyOn(console, "error");
  const server = document.createElement("div");
  server.innerHTML = renderToString(element);
  expect(normalize(server.innerHTML)).toBe(html);

  const client = document.createElement("div");
  const roots = await act(async () => {
    const hydrated = hydrateRoot(server, element, {
      onRecoverableError: (e) => console.error(e),
    });
    const fresh = createRoot(client);
    fresh.render(element);
    return [hydrated, fresh];
  });
  expect(normalize(server.innerHTML)).toBe(html);
  expect(normalize(client.innerHTML)).toBe(html);
  expect(error).not.toHaveBeenCalled();
  act(() => roots.forEach((root) => root.unmount()));
  error.mockRestore();
};

describe("craft-core parity fixtures", () => {
  it.each(names)("%s", async (name) => {
    const { props, html } = load(name);
    await expectParity(h(CraftNodeTree, props), html);
  });

  // The site context may come from an outer provider instead of the prop.
  it.each(names.filter((name) => JSON.parse(read(`${name}.json`)).richText))(
    "%s with the site context from a provider",
    async (name) => {
      const { props, html } = load(name);
      const { richText, ...rest } = props;
      await expectParity(
        h(
          CraftRichTextContext.Provider,
          { value: richText! },
          h(CraftNodeTree, rest),
        ),
        html,
      );
    },
  );
});
