import {
  bindableProps,
  componentProps,
  type ComponentPropRules,
} from "@versa-stack/craft-core";

type Props = Record<string, unknown>;

// One declaration: a `;` inside quotes or brackets does not end it.
const DECLARATION = /(?:[^;"'(]|"[^"]*"|'[^']*'|\([^)]*\))+/g;

// Parsing takes time by the square of the length where brackets stay open.
const MAX_STYLE_LENGTH = 10_000;

const parseStyle = (text: string): Props | undefined =>
  text.length > MAX_STYLE_LENGTH ? undefined : Object.fromEntries(
    (text.match(DECLARATION) ?? []).flatMap((declaration) => {
      const at = declaration.indexOf(":");
      if (at < 0) return [];
      const name = declaration.slice(0, at).trim();
      return [[name, declaration.slice(at + 1).trim()]];
    }),
  );

const camelCase = (name: string) =>
  name.startsWith("--")
    ? name
    : name.replace(/^-ms-/, "ms-").replace(/-(\w)/g, (_, c) => c.toUpperCase());

const classText = (value: unknown): unknown => {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.filter(Boolean).join(" ");
  return Object.keys(value)
    .filter((name) => (value as Props)[name])
    .join(" ");
};

/** Stored style and class shapes in the form React takes them. */
const reactNames = (props: Props, element: string): Props => {
  const named = { ...props };
  if (named.style && typeof named.style === "object") {
    named.style = Object.fromEntries(
      Object.entries(named.style).map(([k, v]) => [camelCase(k), v]),
    );
  }
  if ("class" in named) {
    named.class = classText(named.class);
    if (element) {
      named.className = [named.className, named.class].filter(Boolean).join(" ");
      delete named.class;
    }
  }
  if ("className" in named) named.className = classText(named.className);
  // React 19 moves a `title` into the document head unless it is microdata.
  if (element === "title") named.itemProp = "title";
  return named;
};

/**
 * What a node passes to its element or component: stored and data-mapped props
 * through craft-core's filters, over the host's own `defaultProps`.
 */
export const nodeProps = (
  stored: Props,
  defaults: Props,
  element: string,
  entry: ComponentPropRules | undefined,
): Props => {
  const styled =
    typeof stored.style === "string"
      ? { ...stored, style: parseStyle(stored.style) }
      : stored;
  // React reads no object key as more than data, hence the empty `textKeys`.
  const passed = element
    ? bindableProps(styled, element, [])
    : componentProps(styled, entry, []);
  return reactNames({ ...defaults, ...passed }, element);
};

/** React refuses a value on a file input and beside a textarea's children. */
export const dropRefusedValue = (element: string, props: Props) => {
  const isFile =
    element.toLowerCase() === "input" &&
    String(props.type).toLowerCase() === "file";
  const filled =
    element.toLowerCase() === "textarea" && props.children !== undefined;
  if (!isFile && !filled) return;
  for (const name of Object.keys(props)) {
    if (/^(default)?value$/i.test(name)) delete props[name];
  }
};
