# @versa-stack/react-craft

## What am I looking at

The React side of the craft page editors. It renders a craft-core page tree with
your React components, on the server and in the browser, and gives editor UIs
hooks on the craft-core stores. The Vue counterpart is
[v-craft](https://github.com/versa-stack/v-craft).

The package is not published to npm yet.

## Where is the entry point

- File: [`src/index.ts`](src/index.ts), which lists everything the package exports.
- Components: `CraftNodeTree` in [`src/CraftNodeTree.tsx`](src/CraftNodeTree.tsx)
  renders a page; `CraftEditorProvider` in [`src/stores.ts`](src/stores.ts) holds
  the editor state.
- Run command: `npm run check`. This is a library, so there is no server to start.

```tsx
import { CraftNodeTree } from "@versa-stack/react-craft";

const Text = ({ content }) => <p>{content}</p>;

<CraftNodeTree
  nodes={[{ uuid: "1", componentName: "Text", props: { content: "Hi" }, slots: {} }]}
  resolverMap={{
    Text: { componentName: "Text", component: Text, props: ["content"] },
  }}
/>;
```

## How it works

1. `CraftNodeTree` (`src/CraftNodeTree.tsx`) builds a resolver from your
   `resolverMap` and renders each root node.
2. `CraftReactNode` (`src/CraftReactNode.tsx`) looks up the component, binds data
   to its props and renders it. A named slot arrives as a prop of that name, the
   default slot as `children`.
3. `nodeProps` (`src/nodeProps.ts`) filters stored data. An element takes only
   the attributes craft-core allows. A component takes only the names its entry
   lists in `props`, so an entry without `props` passes nothing. List in
   `elementProps` the props that name an element, and in `events` the events
   your component emits. Leave renderers and editors out of the map.
4. `createPageBudget` (`src/pageBudget.ts`) limits the nodes of one page render.
   `onLimit` on `CraftNodeTree` tells you when nodes were left out. Above the
   limit, hydration can show fewer nodes than the limit. Children beyond it are
   also removed from the tree you passed in, so keep a copy if you save it.
   A stored `style` text longer than 10,000 characters is left out.
5. `NodeBoundary` (`src/NodeBoundary.ts`) keeps a failing node from costing the
   page. Server markup therefore holds React's `Suspense` comments. With
   `renderToString`, a failing component gives the host no server error; the
   streaming renderers report it through `onError`.
6. `src/domEvents.ts` maps stored event names to React prop names.
7. `RichTextView` (`src/RichTextView.tsx`) renders stored rich text. Site-wide
   settings come from `CraftRichTextContext` (`src/richTextContext.ts`).
8. `useEditor` and `useIndicator` (`src/stores.ts`) read the stores of the
   nearest `CraftEditorProvider`.

## Folder map

| Folder | Holds |
|---|---|
| `src/` | The library source |
| `tests/` | Unit, packaging and browser tests |
| `vendor/` | The packed `@versa-stack/craft-core`, until it is on npm; `tests/parity.spec.tsx` renders its fixtures |

## Getting started

You need git and Node.js 22 (see `.nvmrc`), or
[devbox](https://www.jetify.com/devbox) followed by `devbox shell`.

```sh
git clone https://github.com/versa-stack/react-craft.git
cd react-craft
npm ci
npm run check
```

`check` runs `build`, `typecheck`, `lint` and `test`. The browser tests need
Chromium:

```sh
npx playwright install chromium
npm run test:browser
```

## Terms

- **Node:** one element of a page, with a component name, props and slots.
- **Slot:** a named list of child nodes.
- **Resolver:** the lookup from a component name to your component and its rules.
- **Store:** the craft-core object that holds the page being edited.

## Licence

[MIT](LICENSE)
