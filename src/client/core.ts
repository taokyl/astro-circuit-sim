import type { CircuitSchematic, GateModel, NetModel, OperationDef } from "../types";
import { bin, formatAluReadout } from "../presets/alu";

export const SVG_NS = "http://www.w3.org/2000/svg";

export function svgEl<K extends keyof SVGElementTagNameMap>(
	name: K,
	attrs: Record<string, string | number>,
	parent?: Element,
): SVGElementTagNameMap[K] {
	const node = document.createElementNS(SVG_NS, name) as SVGElementTagNameMap[K];
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
	if (parent) parent.append(node);
	return node;
}

export function gateBodyPath(g: GateModel): string {
	const { x, y, h } = g;
	const top = y - h / 2;
	const bot = y + h / 2;
	if (g.type === "AND" || g.type === "NAND") {
		return `M${x} ${top} H${x + 16} A${h / 2} ${h / 2} 0 0 1 ${x + 16} ${bot} H${x} Z`;
	}
	if (g.type === "OR" || g.type === "NOR") {
		return `M${x} ${top} Q${x + 9} ${y} ${x} ${bot} Q${x + 20} ${bot} ${x + 34} ${y} Q${x + 20} ${top} ${x} ${top} Z`;
	}
	if (g.type === "XOR" || g.type === "XNOR") {
		return `M${x + 6} ${top} Q${x + 15} ${y} ${x + 6} ${bot} Q${x + 26} ${bot} ${x + 40} ${y} Q${x + 26} ${top} ${x + 6} ${top} Z`;
	}
	return `M${x} ${y - 13} L${x + 22} ${y} L${x} ${y + 13} Z`;
}

export function renderGateElement(g: GateModel, parent: Element, withHitBox: boolean): SVGGElement {
	const grp = svgEl("g", { class: "alu-gate", "data-gate": g.out, "data-gate-type": g.type }, parent);
	if (withHitBox) {
		svgEl("rect", { class: "alu-gate-hit", x: g.x - 6, y: g.y - g.h / 2 - 6, width: g.w + 12, height: g.h + 12, rx: 6 }, grp);
	}
	svgEl("path", { class: "gate-body", d: gateBodyPath(g) }, grp);
	if (g.type === "XOR" || g.type === "XNOR") {
		svgEl("path", { class: "extra", d: `M${g.x} ${g.y - 15} Q${g.x + 9} ${g.y} ${g.x} ${g.y + 15}` }, grp);
	}
	if (g.type === "NOT") {
		svgEl("circle", { class: "bub", cx: g.x + 26, cy: g.y, r: 4 }, grp);
	} else if (g.type === "NAND" || g.type === "NOR" || g.type === "XNOR") {
		svgEl("circle", { class: "bub", cx: g.pinOut.x - 3, cy: g.y, r: 3.5 }, grp);
	}
	if (g.label) {
		const t = svgEl("text", { class: "alu-gate-label", x: g.x + g.w / 2, y: g.y + g.h / 2 + 10, "text-anchor": "middle" }, grp);
		t.textContent = g.label;
	}
	return grp;
}

export function renderInputs(schematic: CircuitSchematic, parent: Element): void {
	const isAluOpLayout = schematic.inputs.some((inp) => inp.bus === "OP" && inp.x === 424 && inp.y >= 900);
	const bitGroups = new Map<string, SVGGElement>();

	for (const inp of schematic.inputs) {
		const grp = svgEl("g", {
			class: "alu-bit",
			"data-bit": inp.bus,
			"data-i": inp.i,
			tabindex: "0",
			role: "switch",
			"aria-label": `${inp.label} bit`,
		}, parent);
		bitGroups.set(inp.label, grp);

		if (isAluOpLayout && inp.bus === "OP") continue;

		if (isAluOpLayout) {
			svgEl("rect", { class: "alu-hit", x: 424, y: inp.y - 16, width: 130, height: 32, rx: 4 }, grp);
			const name = svgEl("text", { class: "alu-in-name", x: 448, y: inp.y + 4 }, grp);
			name.textContent = inp.label;
			svgEl("rect", { class: "alu-cell", x: 470, y: inp.y - 12, width: 32, height: 24, rx: 3 }, grp);
			const val = svgEl("text", { class: "alu-cell-val", x: 486, y: inp.y + 5, "text-anchor": "middle", "data-val": inp.label }, grp);
			val.textContent = "0";
		} else {
			// Generic switch placement anchored to (inp.x, inp.y)
			svgEl("rect", { class: "alu-hit", x: inp.x - 66, y: inp.y - 16, width: 76, height: 32, rx: 4 }, grp);
			const name = svgEl("text", { class: "alu-in-name", x: inp.x - 40, y: inp.y + 4, "text-anchor": "end" }, grp);
			name.textContent = inp.label;
			svgEl("rect", { class: "alu-cell", x: inp.x - 34, y: inp.y - 12, width: 28, height: 24, rx: 3 }, grp);
			const val = svgEl("text", { class: "alu-cell-val", x: inp.x - 20, y: inp.y + 5, "text-anchor": "middle", "data-val": inp.label }, grp);
			val.textContent = "0";
		}
	}

	if (isAluOpLayout) {
		for (let k = 0; k < 4; k++) {
			const i = 3 - k;
			const x = 470 + k * 56;
			const grp = bitGroups.get(`OP${i}`);
			if (!grp) continue;
			svgEl("rect", { class: "alu-hit", x, y: 894, width: 50, height: 34, rx: 4 }, grp);
			svgEl("rect", { class: "alu-cell", x, y: 900, width: 44, height: 22, rx: 3 }, grp);
			const val = svgEl("text", { class: "alu-cell-val", x: x + 22, y: 916, "text-anchor": "middle", "data-val": `OP${i}` }, grp);
			val.textContent = "0";
		}
	}
}

export interface InstancePayload {
	schematic: CircuitSchematic;
	operations: OperationDef[];
	initialInputs: Record<string, number>;
	animate: boolean;
	isAluPreset: boolean;
	movableGates?: boolean;
	initialMode?: "pan" | "inspect" | "move";
}

export function readPayload(root: HTMLElement): InstancePayload | null {
	const script = root.querySelector<HTMLScriptElement>("script[data-schematic-json]");
	if (!script?.textContent) return null;
	return JSON.parse(script.textContent) as InstancePayload;
}

export function buildLookups(schematic: CircuitSchematic) {
	const gateById = new Map<string, GateModel>();
	for (const g of schematic.gates) gateById.set(g.out, g);
	const netById = new Map<string, NetModel>();
	for (const n of schematic.nets) netById.set(n.id, n);
	return { gateById, netById };
}

export function formatReadout(
	payload: InstancePayload,
	busValues: Record<string, number>,
	sim: ReturnType<typeof import("../simulator").simulateCircuit>,
): string {
	if (payload.isAluPreset) {
		return formatAluReadout(busValues, sim, payload.operations);
	}
	const busSummary = Object.entries(busValues)
		.map(([k, v]) => `${k}=${v}`)
		.join(" ");
	const lampSummary = payload.schematic.lamps
		.map((l) => `${l.label}=${sim.nets.get(l.net) ? 1 : 0}`)
		.join(" ");
	const resLen = payload.schematic.resultNets?.length ?? 0;
	const resStr = resLen > 0 ? ` | out=${bin(sim.result, resLen)}` : "";
	return `${busSummary}${lampSummary ? ` -> ${lampSummary}` : ""}${resStr}`;
}
