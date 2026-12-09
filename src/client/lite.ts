import { simulateCircuit } from "../simulator";
import { bin } from "../presets/alu";
import type { GateModel } from "../types";
import {
	buildLookups,
	formatReadout,
	readPayload,
	renderGateElement,
	renderInputs,
	svgEl,
} from "./core";

function initLiteInstance(root: HTMLElement): void {
	if (root.dataset.simInit === "1") return;
	const payload = readPayload(root);
	if (!payload) return;
	root.dataset.simInit = "1";

	const { schematic, operations, initialInputs, isAluPreset } = payload;
	const { gateById, netById } = buildLookups(schematic);
	const busValues: Record<string, number> = { ...initialInputs };

	const viewport = root.querySelector<HTMLElement>("[data-viewport]")!;
	const tip = root.querySelector<HTMLElement>("[data-tip]")!;
	const readout = root.querySelector<HTMLElement>("[data-readout]")!;
	const animateBox = root.querySelector<HTMLInputElement>("[data-animate]");

	const svg = svgEl("svg", {
		class: "csim-board-svg",
		viewBox: `0 0 ${schematic.board.w} ${schematic.board.h}`,
		role: "img",
		"aria-label": root.getAttribute("aria-label") || "Interactive logic circuit schematic",
	});
	viewport.prepend(svg);

	for (const s of schematic.sectors) {
		const grp = svgEl("g", { "data-sector": s.id }, svg);
		svgEl("rect", { class: "alu-sector-rect", x: s.x, y: s.y, width: s.w, height: s.h, rx: 10 }, grp);
		const tx = s.x + (s.tx ?? 24);
		const ty = s.y + (s.ty ?? 12);
		svgEl("rect", { class: "alu-sector-tab", x: tx - 12, y: ty, width: Math.max(s.title.length * 12 + 24, 120), height: 26, rx: 4 }, grp);
		const t = svgEl("text", { class: "alu-sector-title", x: tx, y: ty + 19 }, grp);
		t.textContent = s.title;
		const sub = svgEl("text", { class: "alu-sector-sub", x: tx, y: ty + 40 }, grp);
		sub.textContent = s.sub;
	}

	for (const lab of schematic.labels) {
		const t = svgEl("text", { class: lab.cls, x: lab.x, y: lab.y, ...(lab.anchor ? { "text-anchor": lab.anchor } : {}) }, svg);
		t.textContent = lab.text;
	}

	for (const net of schematic.nets) {
		for (const d of net.paths) svgEl("path", { class: `alu-wire ${net.style}`, d, "data-net": net.id }, svg);
		for (const dot of net.dots) svgEl("circle", { class: "alu-dot", cx: dot.x, cy: dot.y, r: 3.4, "data-net": net.id }, svg);
	}

	for (const inp of schematic.inputs) {
		svgEl("circle", { class: "alu-port", cx: inp.x, cy: inp.y, r: 5, "data-net": inp.label }, svg);
	}

	for (const g of schematic.gates) {
		renderGateElement(g, svg, false);
	}

	renderInputs(schematic, svg);

	for (const lamp of schematic.lamps) {
		const grp = svgEl("g", { "data-lamp": lamp.id }, svg);
		svgEl("circle", { class: "alu-lamp", cx: lamp.x, cy: lamp.y, r: lamp.r, "data-net": lamp.net }, grp);
		const ly = lamp.r >= 14 ? lamp.y + lamp.r + 15 : lamp.y - lamp.r - 6;
		const t = svgEl("text", { class: "alu-lamp-label", x: lamp.x, y: ly, "text-anchor": "middle" }, grp);
		t.textContent = lamp.label;
	}

	let resultText: SVGTextElement | null = null;
	let productText: SVGTextElement | null = null;
	if (isAluPreset) {
		resultText = svgEl("text", { class: "alu-out-text", x: 3110, y: 1052, "text-anchor": "middle", "data-out": "result" }, svg);
		resultText.textContent = "0000";
		productText = svgEl("text", { class: "alu-out-sub", x: 3110, y: 1448, "text-anchor": "middle", "data-out": "product" }, svg);
		productText.textContent = "P = 00000000";
	}

	let sim = simulateCircuit(schematic, busValues);
	let paintTimer: number | undefined;

	const paint = (depthLimit: number) => {
		const on = (netId: string) => sim.nets.get(netId) === true && netId !== "gnd";
		svg.querySelectorAll<SVGElement>("[data-net]").forEach((node) => {
			const id = node.getAttribute("data-net") as string;
			const net = netById.get(id);
			const limit = net ? net.depth : 0;
			node.classList.toggle("on", on(id) && limit <= depthLimit);
		});
		svg.querySelectorAll<SVGGElement>("[data-gate]").forEach((node) => {
			const id = node.getAttribute("data-gate") as string;
			const gate = gateById.get(id) as GateModel;
			node.classList.toggle("live", on(id) && gate.depth <= depthLimit);
		});
		svg.querySelectorAll<SVGGElement>("[data-bit]").forEach((grp) => {
			const bus = grp.getAttribute("data-bit") as string;
			const i = Number(grp.getAttribute("data-i"));
			const value = ((busValues[bus] ?? 0) >> i) & 1;
			grp.classList.toggle("on", value === 1);
			grp.setAttribute("aria-checked", String(value === 1));
			const t = grp.querySelector("[data-val]");
			if (t) t.textContent = String(value);
		});
		for (const lamp of schematic.lamps) {
			const node = svg.querySelector(`[data-lamp="${CSS.escape(lamp.id)}"] .alu-lamp`);
			node?.classList.toggle("on", on(lamp.net) && (netById.get(lamp.net)?.depth ?? 0) <= depthLimit);
		}
		if (resultText) resultText.textContent = bin(sim.result);
		if (productText) productText.textContent = `P = ${bin(sim.product, 8)}`;
	};

	const syncOpButtons = () => {
		const code = busValues.OP ?? 0;
		const op = operations.find((o) => o.code === code);
		root.querySelectorAll<HTMLButtonElement>("[data-op-btn]").forEach((btn) => {
			btn.setAttribute("aria-pressed", String(op?.name === btn.dataset.opBtn));
		});
	};

	const update = () => {
		sim = simulateCircuit(schematic, busValues);
		window.clearTimeout(paintTimer);
		if (animateBox?.checked) {
			let d = 0;
			const step = () => {
				paint(d);
				d += 1;
				if (d <= schematic.maxDepth) paintTimer = window.setTimeout(step, 70);
				else paint(schematic.maxDepth);
			};
			step();
		} else {
			paint(schematic.maxDepth);
		}
		readout.textContent = formatReadout(payload, busValues, sim);
		syncOpButtons();
	};

	const toggleBit = (bus: string, i: number) => {
		busValues[bus] = (busValues[bus] ?? 0) ^ (1 << i);
		update();
	};

	svg.querySelectorAll<SVGGElement>("[data-bit]").forEach((grp) => {
		const bus = grp.getAttribute("data-bit") as string;
		const i = Number(grp.getAttribute("data-i"));
		grp.addEventListener("pointerdown", (e) => e.stopPropagation());
		grp.addEventListener("click", () => toggleBit(bus, i));
		grp.addEventListener("keydown", (e) => {
			if (e.key === " " || e.key === "Enter") {
				e.preventDefault();
				toggleBit(bus, i);
			}
		});
	});

	root.querySelectorAll<HTMLButtonElement>("[data-op-btn]").forEach((btn) => {
		btn.addEventListener("click", () => {
			const op = operations.find((o) => o.name === btn.dataset.opBtn);
			if (op) {
				busValues.OP = op.code;
				update();
			}
		});
	});

	const busMaxMask = new Map<string, number>();
	for (const inp of schematic.inputs) {
		busMaxMask.set(inp.bus, (busMaxMask.get(inp.bus) ?? 0) | (1 << inp.i));
	}

	root.querySelector<HTMLButtonElement>("[data-random]")?.addEventListener("click", () => {
		for (const [bus, mask] of busMaxMask) {
			if (bus === "OP") continue;
			busValues[bus] = Math.floor(Math.random() * (mask + 1));
		}
		update();
	});

	root.querySelector<HTMLButtonElement>("[data-reset]")?.addEventListener("click", () => {
		for (const k of Object.keys(busValues)) busValues[k] = initialInputs[k] ?? 0;
		update();
	});

	animateBox?.addEventListener("change", update);

	// Hover trace
	const clearHover = () => {
		svg.classList.remove("csim-dim");
		svg.querySelectorAll(".hl").forEach((n) => n.classList.remove("hl"));
		tip.hidden = true;
	};
	const highlightNet = (id: string) => {
		svg.querySelectorAll(`[data-net="${CSS.escape(id)}"]`).forEach((n) => n.classList.add("hl"));
	};

	svg.addEventListener("pointerover", (e) => {
		const target = e.target as Element;
		const gateEl = target.closest("[data-gate]");
		const netEl = target.closest("[data-net]");
		clearHover();
		if (gateEl) {
			svg.classList.add("csim-dim");
			gateEl.classList.add("hl");
			const id = gateEl.getAttribute("data-gate") as string;
			const gate = gateById.get(id) as GateModel;
			for (const n of gate.ins) highlightNet(n);
			highlightNet(id);
			tip.textContent = `${gate.type}${gate.label ? " " + gate.label : ""}\n${gate.ins.join(", ")} -> ${id} = ${sim.nets.get(id) ? 1 : 0}`;
			tip.hidden = false;
		} else if (netEl) {
			svg.classList.add("csim-dim");
			const id = netEl.getAttribute("data-net") as string;
			highlightNet(id);
			const net = netById.get(id);
			tip.textContent = `${id}${net?.style === "control" ? " (control)" : ""}\nfrom ${net?.from ?? "?"} = ${sim.nets.get(id) ? 1 : 0}`;
			tip.hidden = false;
		}
	});
	svg.addEventListener("pointermove", (e) => {
		if (tip.hidden) return;
		const rect = viewport.getBoundingClientRect();
		tip.style.left = `${Math.min(e.clientX - rect.left + 14, rect.width - 240)}px`;
		tip.style.top = `${Math.min(e.clientY - rect.top + 14, rect.height - 60)}px`;
	});
	svg.addEventListener("pointerleave", clearHover);

	// Pan & Zoom
	const BASE = { x: 0, y: 0, w: schematic.board.w, h: schematic.board.h };
	const MIN_SCALE = 0.5;
	const MAX_SCALE = 7;
	let view = { ...BASE };
	const zoomReadout = root.querySelector<HTMLButtonElement>("[data-zoom-reset]");
	const zoomIn = root.querySelector<HTMLButtonElement>("[data-zoom-in]");
	const zoomOut = root.querySelector<HTMLButtonElement>("[data-zoom-out]");

	const clampView = () => {
		const scale = BASE.w / view.w;
		if (scale < MIN_SCALE) {
			view.w = BASE.w / MIN_SCALE;
			view.h = view.w * (BASE.h / BASE.w);
		}
		if (scale > MAX_SCALE) {
			view.w = BASE.w / MAX_SCALE;
			view.h = view.w * (BASE.h / BASE.w);
		}
		view.x = Math.max(0, Math.min(view.x, BASE.w - view.w));
		view.y = Math.max(0, Math.min(view.y, BASE.h - view.h));
	};
	const applyView = () => {
		clampView();
		svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
		if (zoomReadout) zoomReadout.textContent = `${Math.round((BASE.w / view.w) * 100)}%`;
	};
	const mapToBoardWithView = (clientX: number, clientY: number, v: typeof BASE) => {
		const rect = svg.getBoundingClientRect();
		const s = Math.min(rect.width / v.w, rect.height / v.h);
		const ox = (rect.width - v.w * s) / 2;
		const oy = (rect.height - v.h * s) / 2;
		return { x: v.x + (clientX - rect.left - ox) / s, y: v.y + (clientY - rect.top - oy) / s };
	};
	const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
		const vRect = viewport.getBoundingClientRect();
		const pt = mapToBoardWithView(clientX ?? vRect.left + vRect.width / 2, clientY ?? vRect.top + vRect.height / 2, view);
		const nextW = view.w / factor;
		const nextH = nextW * (BASE.h / BASE.w);
		view.x = pt.x - ((pt.x - view.x) / view.w) * nextW;
		view.y = pt.y - ((pt.y - view.y) / view.h) * nextH;
		view.w = nextW;
		view.h = nextH;
		applyView();
	};
	const resetView = () => {
		view = { ...BASE };
		applyView();
	};

	svg.addEventListener("wheel", (e) => {
		e.preventDefault();
		zoomAt(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY);
	}, { passive: false });
	svg.addEventListener("dblclick", (e) => {
		e.preventDefault();
		resetView();
	});

	const pointers = new Map<number, { x: number; y: number }>();
	let panId: number | null = null;
	let panStart = { x: 0, y: 0, vx: 0, vy: 0 };
	let pinchDist = 0;
	let pinchView = { ...BASE };
	let pinchAnchor = { x: 0, y: 0 };

	svg.addEventListener("pointerdown", (e) => {
		if ((e.target as Element).closest("[data-bit]")) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		svg.setPointerCapture(e.pointerId);
		if (pointers.size === 2) {
			const pts = [...pointers.values()];
			pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
			pinchView = { ...view };
			pinchAnchor = mapToBoardWithView((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, pinchView);
			panId = null;
			return;
		}
		panId = e.pointerId;
		panStart = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
		svg.classList.add("csim-panning");
	});
	svg.addEventListener("pointermove", (e) => {
		if (!pointers.has(e.pointerId)) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2 && pinchDist > 0) {
			const pts = [...pointers.values()];
			const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
			const cx = (pts[0].x + pts[1].x) / 2;
			const cy = (pts[0].y + pts[1].y) / 2;
			const nextW = pinchView.w / (dist / pinchDist);
			const nextH = nextW * (BASE.h / BASE.w);
			const rect = svg.getBoundingClientRect();
			const s = Math.min(rect.width / nextW, rect.height / nextH);
			const ox = (rect.width - nextW * s) / 2;
			const oy = (rect.height - nextH * s) / 2;
			view.w = nextW;
			view.h = nextH;
			view.x = pinchAnchor.x - (cx - rect.left - ox) / s;
			view.y = pinchAnchor.y - (cy - rect.top - oy) / s;
			applyView();
			return;
		}
		if (panId !== e.pointerId) return;
		const rect = svg.getBoundingClientRect();
		const s = Math.min(rect.width / view.w, rect.height / view.h);
		view.x = panStart.vx - (e.clientX - panStart.x) / s;
		view.y = panStart.vy - (e.clientY - panStart.y) / s;
		applyView();
	});
	const endPointer = (e: PointerEvent) => {
		pointers.delete(e.pointerId);
		if (panId === e.pointerId) {
			panId = null;
			svg.classList.remove("csim-panning");
		}
		if (pointers.size < 2) pinchDist = 0;
	};
	svg.addEventListener("pointerup", endPointer);
	svg.addEventListener("pointercancel", endPointer);

	zoomOut?.addEventListener("click", () => zoomAt(0.75));
	zoomIn?.addEventListener("click", () => zoomAt(1.33));
	zoomReadout?.addEventListener("click", resetView);

	update();
	applyView();
}

export function initAllLite(): void {
	document.querySelectorAll<HTMLElement>('[data-circuit-sim="lite"]').forEach(initLiteInstance);
}

if (typeof document !== "undefined") {
	initAllLite();
	document.addEventListener("astro:page-load", initAllLite);
}
