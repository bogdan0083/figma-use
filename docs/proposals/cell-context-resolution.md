# Proposal: Cell / backing-context resolution for describe output

Status: proposed (ready to implement)
Scope: read-only describe output (`node get`, `node tree`). No write behavior changes.

## The problem

When describing a table cell, figma-use reports the **text node's own box**, which is
often narrower than the **visual cell**. The real cell width and its padding come from a
*separate* colored rectangle painted **behind** the text — and that rectangle frequently
lives in a **different branch of the tree**, overlapping the text only in absolute
coordinates.

### Concrete example (file `fqz_answers`, page `6383 kano`)

| What | Node | Box |
| --- | --- | --- |
| Text "А (привлекательная)" | `10230:488` (TEXT) | **140×15**, `Fixed` width, parent = row `10230:484` |
| Category background | `10230:520` (RECTANGLE) | **170×46**, parent = `table` `10210:31441` |

Absolute geometry:

```
rect  10230:520 : x=825 … 995   (width 170)   ← real track / cell
text  10230:488 : x=840 … 980   (width 140)   ← text box only
                  └ inset 15 ──┘     └ inset 15 ┘
```

So the implementer needs **170px** (track) + **15/15** (inset/padding) + the **bg color**,
but `node get 10230:488` only surfaces `140×15`. Using 140 for `grid-template-columns` is
the classic "track width vs text width" bug.

### Why current output misses it

- figma-use reports each node's **own** box faithfully — there is no error.
- The "cell" is a **spatial composition** of two nodes, not a parent/child structure.
- The backing rect is **not a sibling** of the text (it is in the `table` frame, the text
  is in a `row` frame). A sibling scan finds nothing.
- figma-use currently exposes only **parent-relative** `x`/`y`, so cross-parent overlap
  can't even be computed from the output.

## Proposed solution

Resolve "backing context" for a node: find nodes painted **behind** it whose **absolute**
box contains/overlaps it, and report the composed cell (track width + inset + bg color).

### Default behavior (no flag needed)

Context resolution is **on by default** but **emits nothing unless a qualifying backing
exists**, so ordinary nodes are unaffected. Add `--no-context` to disable.

Human output gains a line only when resolved:

```
[text] "40" (10230:488)
  box: 140×15 at (840, 0)
  fill: #2E2F31
  font: 14px lh=110% [mixed: Bold 14px "А" / Regular 14px " (привлекате…"]
  cell: 170×46  inset: 15 15        ← track (backing width×height) + L/R text inset
  behind: rect #EDEDED (10230:520)  ← backing node + its fill
```

`inset:` uses CSS-ish ordering. If top/bottom insets are meaningful (vertical centering),
extend to `inset: t r b l`. Keep it to `L R` when only horizontal padding differs.

### JSON output

Add to the serialized node (only when resolved):

```jsonc
{
  "id": "10230:488",
  "width": 140, "height": 15,
  // NEW:
  "absoluteBox": { "x": 840, "y": 245, "width": 140, "height": 15 },
  "context": {
    "cell":   { "width": 170, "height": 46 },
    "inset":  { "top": 15, "right": 15, "bottom": 15, "left": 15 },
    "backing": { "id": "10230:520", "type": "RECTANGLE", "fill": "#EDEDED" },
    "stack": [ /* optional: all qualifying backings, tightest-first */ ]
  }
}
```

Exposing `absoluteBox` is useful on its own for any cross-parent reasoning; emit it for all
nodes (cheap) or at least whenever `context` is present.

## Algorithm (plugin-side)

Implement in the plugin (it has `absoluteBoundingBox` and can traverse cheaply).

1. **Search root.** Walk up from the target to the nearest "container" ancestor and use it
   as the search scope (cap at N levels, e.g. 4, or the nearest ancestor whose name matches
   a table/grid/section heuristic). This bounds cost — do **not** scan the whole page per
   node.
2. **Paint order.** DFS the search root in document order, assigning an incrementing
   `paintIndex` (later = painted on top). Collect candidates: nodes with a visible fill (or
   RECTANGLE/FRAME) and their `absoluteBoundingBox` + `paintIndex`.
3. **Candidates behind + containing.** Keep candidates where:
   - `paintIndex < target.paintIndex` (painted behind), **and**
   - candidate is **not an ancestor or descendant** of the target (ancestors are structural
     cells, already covered by `pad=`/`sizing:`), **and**
   - candidate's abs box **contains** the target box (allow a small tolerance), or overlaps
     ≥ threshold (e.g. covers the target's center or ≥ 80% of its area).
4. **Pick the cell.** The **smallest-area** containing candidate = tightest cell. Compute
   insets from absolute edges: `left = target.left − cell.left`, etc.
5. **Optional stack.** Return all qualifying candidates sorted tightest-first (cell bg → row
   highlight → column fill) so the describer can distinguish a per-cell bg from a row/column
   highlight by width/height.

## Guards / edge cases

- **Exclude ancestors & descendants** (critical — a parent frame also contains + paints
  behind the text; that's not the visual cell we mean).
- **Overlap threshold** to avoid false positives (decorative shapes that merely intersect).
- **Per-cell vs row/column fill:** report width/height; a backing far wider/taller than the
  target is a row/column highlight, not a cell. Don't collapse them — label by size and let
  the consumer judge. Avoid hard-coding table semantics.
- **No qualifying backing → emit nothing** (the zero-noise rule).
- **Multiple equal-area candidates:** prefer the one with a visible solid/gradient fill.

## Performance

- `node get` (single node): always resolve; one bounded DFS is negligible.
- `node tree` (many nodes): resolve in **one pass** — DFS the tree once to build
  `paintIndex` + a candidate list (with abs boxes), then test each TEXT (or leaf) node
  against that list. Do **not** re-traverse per node (avoids O(n²)). Consider an interval
  index on x-ranges if trees get large.
- `--no-context` disables resolution entirely.
- Consider limiting default resolution to TEXT nodes (and maybe small leaf nodes), since
  those are where the track-vs-text gap matters.

## Where to implement (fork layout)

- **Resolver (plugin):** `packages/plugin/src/rpc.ts` — add a `resolveBacking(node)` helper
  using `absoluteBoundingBox` + document-order paint index. Call it from the `get-node-info`
  handler and the `get-node-tree` serializer.
- **Serializer:** `packages/plugin/src/shared.ts` — `serializeNode` already centralizes node
  fields; add `absoluteBox` and `context` here (or attach in rpc handlers where tree context
  is precomputed). NB: the `get-node-tree` case in `rpc.ts` has its own inline serializer —
  wire both paths.
- **Types:** `packages/cli/src/types.ts` — add `absoluteBox` and `context` to `FigmaNode`.
- **Human formatting:** `packages/cli/src/output.ts` (`formatNode`, used by `node get`) and
  `packages/cli/src/format.ts` (`formatLayout`/`formatFont` companions, used by
  `node tree`). Add a `formatCellContext(node)` helper emitting `cell:` / `behind:` lines.
- **Flag:** `--no-context` on `packages/cli/src/commands/node/get.ts` and
  `packages/cli/src/commands/node/tree.ts`; thread through `printResult`/`formatResult`
  like the existing `showProps` flag.

## Acceptance criteria

Against `fqz_answers` (page `6383 kano`):

- `node get 10230:488` (no flag) shows `cell: 170×46` and `inset: 15 15` and
  `behind: rect #… (10230:520)` (or whichever rect is the tightest containing backing).
- The same node's JSON includes `context.cell.width == 170` and `context.inset.left == 15`,
  `context.inset.right == 15`.
- A node with **no** backing (e.g. a plain header text not over a colored rect) shows **no**
  `cell:`/`behind:` line and **no** `context` key — output is byte-identical to today.
- `node get 10230:488 --no-context` is byte-identical to today's output.
- `node tree <table>` resolves context for cells in a single pass (verify it doesn't
  re-traverse per node).

## Lighter alternative (optional, complementary)

A general primitive `figma-use node stack <id>` (or `at <x> <y>`) that lists every node
whose absolute box contains the point/target, sorted by paint order — leaving interpretation
to the consumer. Less magic, useful for agents; can ship alongside or instead of the
heuristic `cell:` line.
