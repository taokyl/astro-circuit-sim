# astro-circuit-sim

Zero-dependency interactive HTML/SVG gate-level logic circuit simulator components for **Astro** and **MDX**.

Includes two variants:

- **`<CircuitLite />`**: Static/fixed gate positions with pre-compiled schematic routing, optimized for lightweight documentation and blog embeds, still interactable tho.
- **`<Circuit />`**: Full interactive circuit viewer with movable gates + live wire re-routing, mobile-friendly **Pan / Inspect / Move** action tabs, pinch-to-zoom, pinned signal inspector with upstream/downstream trace links, module jumper, minimap, and quick-bit toggles.

Both variants are **SSR-safe** (why wouldnt it), support **multiple independent instances on the same page** with no DOM ID collisions, and ship with a built-in **4-bit gate-level ALU** preset as well as a `CircuitBuilder` API for custom schematics.

---

## Installation

```bash
npm install astro-circuit-sim
```

> **Peer dependency:** `astro` (`^4.0.0 || ^5.0.0 || ^6.0.0 || ^7.0.0`), no runtime dependencies

### Using in Markdown / MDX

Add `@astrojs/mdx` to your Astro project if you haven't already, then import either component directly inside any `.mdx` post:

```mdx
---
title: "Building a 4-bit ALU from Logic Gates"
---
import { CircuitLite, Circuit } from "astro-circuit-sim";

Here is a compact, fixed-layout embed:

<CircuitLite initialInputs={{ A: 5, B: 3 }} initialOp="ADD" />

And here is the full interactive viewer where you can inspect wires and drag gates:

<Circuit />
```

---

## Lite vs. Full Comparison

| Feature | `<CircuitLite />` | `<Circuit />` |
| --- | --- | --- |
| Pre-compiled static schematic | $\color{green}{\text{Yes}}$ | $\color{green}{\text{Yes}}$ |
| Pan & zoom (wheel + pinch) | $\color{green}{\text{Yes}}$ | $\color{green}{\text{Yes}}$ $\color{yellow}{\text{(anchored pinch + 2->1 finger handoff)}}$ |
| Hover wire/gate trace & tooltip | $\color{green}{\text{Yes}}$ | $\color{green}{\text{Yes}}$ |
| Depth-by-depth signal animation | $\color{green}{\text{Yes}}$ | $\color{green}{\text{Yes}}$ $\color{yellow}{\text{(+ Replay \& Active-Only filter)}}$ |
| Movable gates + dynamic wire routing | $\color{red}{\text{No}}$ | $\color{green}{\text{Yes}}$ |
| Mobile **Pan / Inspect / Move** tabs | $\color{red}{\text{No}}$ | $\color{green}{\text{Yes}}$ |
| Pinned Signal Inspector + trace chips | $\color{red}{\text{No}}$ | $\color{green}{\text{Yes}}$ |
| Module/sector jumper & minimap | $\color{red}{\text{No}}$ | $\color{green}{\text{Yes}}$ |
| Quick-bit toggle bar | $\color{red}{\text{No}}$ | $\color{green}{\text{Yes}}$ |
| Multiple instances per page | $\color{green}{\text{Yes}}$ | $\color{green}{\text{Yes}}$ |

---

## Usage Examples

### 1. Built-in 4-bit ALU (Astro)

```astro
---
import { Circuit, CircuitLite } from "astro-circuit-sim";
// Or import individually:
// import Circuit from "astro-circuit-sim/full";
// import CircuitLite from "astro-circuit-sim/lite";
---

<!-- Lightweight blog/docs embed -->
<CircuitLite initialInputs={{ A: 7, B: 2 }} initialOp="SUB" />

<!-- Full interactive circuit viewer -->
<Circuit initialInputs={{ A: 5, B: 3 }} initialOp="MUL" />
```

### 2. Custom Schematic with `CircuitBuilder`

You can pass any combinational gate-level schematic (`AND`, `OR`, `XOR`, `NAND`, `NOR`, `XNOR`, `NOT`) via the `schematic` prop:

```astro
---
import { Circuit, CircuitBuilder } from "astro-circuit-sim";

const b = new CircuitBuilder(480, 220);
b.sector({ id: "ha", title: "HALF ADDER", sub: "Sum = A ^ B, Carry = A & B", x: 16, y: 16, w: 448, h: 188 });

const pA = b.input("A", 0, 96, 85, "A0");
const pB = b.input("B", 0, 96, 145, "B0");

const gXor = b.gate("XOR", 210, 92, ["A0", "B0"], "SUM", "ha", "sum");
const gAnd = b.gate("AND", 210, 152, ["A0", "B0"], "CARRY", "ha", "carry");

b.vtap("A0", { pin: pA, from: "input A0" }, 130, [
    { pin: gXor.pinsIn[0] },
    { pin: gAnd.pinsIn[0] },
]);
b.vtap("B0", { pin: pB, from: "input B0" }, 150, [
    { pin: gXor.pinsIn[1] },
    { pin: gAnd.pinsIn[1] },
]);

b.raw("SUM", [`M${gXor.pinOut.x} ${gXor.pinOut.y} H360`], [], "data", "XOR sum");
b.raw("CARRY", [`M${gAnd.pinOut.x} ${gAnd.pinOut.y} H360`], [], "data", "AND carry");

b.lamp("sum", "SUM", "SUM", 374, gXor.pinOut.y, 14);
b.lamp("carry", "CARRY", "CARRY", 374, gAnd.pinOut.y, 14);
b.setResultNets(["SUM", "CARRY"]);

const halfAdder = b.build();
---

<Circuit
    schematic={halfAdder}
    initialInputs={{ A: 1, B: 1 }}
    showMinimap={false}
    caption="Interactive 1-bit half adder."
/>
```

---

## Props Reference

### Shared Props (`CircuitBaseProps`)

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `schematic` | `CircuitSchematic` | Built-in 4-bit ALU | Custom schematic object (e.g. from `CircuitBuilder.build()`). |
| `operations` | `OperationDef[]` | `ALU_OPS` (from `alu.ts` when ALU) | **Optional** operation preset buttons mapped to the `OP` bus. |
| `initialInputs` | `Record<string, number>` | `{ A: 5, B: 3, OP: 0 }` (ALU) | Initial integer values per input bus. |
| `initialOp` | `string` | `"ADD"` (ALU) | First operation name from `operations`. |
| `animate` | `boolean` | `true` | Enable depth-by-depth signal propagation animation. |
| `ariaLabel` | `string` | `"Interactive logic circuit schematic"` | Accessible label for the SVG board. |
| `caption` | `string` | `undefined` | Optional caption displayed below the readout. |
| `class` | `string` | `""` | Additional CSS class(es) on the root `<figure>`. |

### `<CircuitLite />` Props (`CircuitLiteProps`)

Inherits `CircuitBaseProps`, plus:

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `showToolbar` | `boolean` | `true` | Show the zoom, animate, random, and reset toolbar. |

### `<Circuit />` Props (`CircuitProps`)

Inherits `CircuitBaseProps`, plus:

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `movableGates` | `boolean` | `true` | Enable the **Move** mode tab and gate dragging with dynamic wire routing. |
| `showMinimap` | `boolean` | `true` | Show the interactive minimap overlay in the bottom-right corner. |
| `showQuickBits` | `boolean` | `true` | Show the quick input bit toggle bar above the viewport. |
| `initialMode` | `"pan" \| "inspect" \| "move"` | `"pan"` | Initial interaction mode. |

---

## Keyboard Shortcuts (`<Circuit />`)

When focused inside a `<Circuit />` instance:

- `1` / `2` / `3`: Switch to **Pan** / **Inspect** / **Move** mode
- `+` / `-` / `0`: Zoom in / Zoom out / Reset view
- `R`: Replay signal propagation animation
- `Esc`: Close pinned Signal Inspector

---

## Theming

The components automatically read your site's `--paper`, `--panel`, `--ink`, `--mute`, `--wire`, `--rule`, `--font`, and `--mono` CSS custom properties if present, or you can override them specifically with `--circuit-*` variables:

```css
:root {
    --circuit-paper: #0e1320;
    --circuit-panel: #151c2e;
    --circuit-ink: #e8ecf3;
    --circuit-mute: #9aa5ba;
    --circuit-wire: #2dd4bf;
    --circuit-ctrl: #b3541e;
    --circuit-rule: rgba(232, 236, 243, 0.16);
}
```

## License

MIT, see LICENSE file
