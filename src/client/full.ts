import { simulateCircuit } from "../simulator";
import { bin } from "../presets/alu";
import type { GateModel, Pin } from "../types";
import {
	buildLookups,
	formatReadout,
	readPayload,
	renderGateElement,
	renderInputs,
	svgEl,
} from "./core";

type Mode = "pan" | "inspect" | "move";

function initFullInstance(root: HTMLElement): void {
	if (root.dataset.simInit === "1") return;
	const payload = readPayload(root);
	if (!payload) return;
	root.dataset.simInit = "1";

	const { schematic, operations, initialInputs, isAluPreset } = payload;
	const movableEnabled = payload.movableGates !== false;
	const { gateById, netById } = buildLookups(schematic);
	const busValues: Record<string, number> = { ...initialInputs };

	const viewport = root.querySelector<HTMLElement>("[data-viewport]")!;
	const tip = root.querySelector<HTMLElement>("[data-tip]")!;
	const readout = root.querySelector<HTMLElement>("[data-readout]")!;
	const animateBox = root.querySelector<HTMLInputElement>("[data-animate]")!;
	const activeOnlyBox = root.querySelector<HTMLInputElement>("[data-active-only]")!;
	const resetLayoutBtn = root.querySelector<HTMLButtonElement>("[data-reset-layout]");
	const sectorSelect = root.querySelector<HTMLSelectElement>("[data-sector-jump]");
	const minimapWrap = root.querySelector<HTMLElement>("[data-minimap]");
	const minimapToggle = root.querySelector<HTMLButtonElement>("[data-minimap-toggle]");
	const inspector = root.querySelector<HTMLElement>("[data-inspector]")!;
	const inspTitle = root.querySelector<HTMLElement>("[data-insp-title]")!;
	const inspBadge = root.querySelector<HTMLElement>("[data-insp-badge]")!;
	const inspSub = root.querySelector<HTMLElement>("[data-insp-sub]")!;
	const inspLinks = root.querySelector<HTMLElement>("[data-insp-links]")!;

	let mode: Mode = payload.initialMode ?? "pan";
	if (!movableEnabled && mode === "move") mode = "pan";
	viewport.dataset.mode = mode;

	const svg = svgEl("svg", {
		class: "csim-board-svg",
		viewBox: `0 0 ${schematic.board.w} ${schematic.board.h}`,
		role: "img",
		"aria-label": root.getAttribute("aria-label") || "Interactive logic circuit schematic",
	});
	viewport.prepend(svg);

	if (sectorSelect) {
		for (const s of schematic.sectors) {
			const opt = document.createElement("option");
			opt.value = s.id;
			opt.textContent = s.title;
			sectorSelect.append(opt);
		}
	}

	const layerSectors = svgEl("g", { class: "csim-layer-sectors" }, svg);
	const layerLabels = svgEl("g", { class: "csim-layer-labels" }, svg);
	const layerNets = svgEl("g", { class: "csim-layer-nets" }, svg);
	const layerPorts = svgEl("g", { class: "csim-layer-ports" }, svg);
	const layerGates = svgEl("g", { class: "csim-layer-gates" }, svg);
	const layerUI = svgEl("g", { class: "csim-layer-ui" }, svg);

	for (const s of schematic.sectors) {
		const grp = svgEl("g", { "data-sector": s.id }, layerSectors);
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
		const t = svgEl("text", { class: lab.cls, x: lab.x, y: lab.y, ...(lab.anchor ? { "text-anchor": lab.anchor } : {}) }, layerLabels);
		t.textContent = lab.text;
	}

	const inputPorts = new Map<string, Pin>();
	for (const inp of schematic.inputs) inputPorts.set(inp.label, { x: inp.x, y: inp.y });

	const netSinks = new Map<string, { gate: GateModel; pinIdx: number }[]>();
	const netLamps = new Map<string, Pin[]>();
	for (const g of schematic.gates) {
		g.ins.forEach((netId, pinIdx) => {
			let list = netSinks.get(netId);
			if (!list) {
				list = [];
				netSinks.set(netId, list);
			}
			list.push({ gate: g, pinIdx });
		});
	}
	for (const lamp of schematic.lamps) {
		let list = netLamps.get(lamp.net);
		if (!list) {
			list = [];
			netLamps.set(lamp.net, list);
		}
		const enterX = lamp.id === "zero" ? lamp.x + lamp.r : lamp.x - lamp.r;
		list.push({ x: enterX, y: lamp.y });
	}

	const gateOffsets = new Map<string, { dx: number; dy: number }>();
	const getOffset = (gateId: string) => gateOffsets.get(gateId) ?? { dx: 0, dy: 0 };

	const netGroups = new Map<string, SVGGElement>();
	const renderNet = (netId: string) => {
		const net = netById.get(netId);
		if (!net) return;
		let grp = netGroups.get(netId);
		if (!grp) {
			grp = svgEl("g", { "data-net-group": netId }, layerNets);
			netGroups.set(netId, grp);
		}
		const wasOn = grp.querySelector(".alu-wire.on") !== null;
		const wasHl = grp.querySelector(".hl") !== null;
		grp.replaceChildren();

		const sinks = netSinks.get(netId) ?? [];
		const lamps = netLamps.get(netId) ?? [];
		const driverGate = gateById.get(netId);
		const driverMoved = driverGate ? (getOffset(driverGate.out).dx !== 0 || getOffset(driverGate.out).dy !== 0) : false;
		const movedSinks = sinks.filter((s) => {
			const off = getOffset(s.gate.out);
			return off.dx !== 0 || off.dy !== 0;
		});

		let pathsToDraw = net.paths;
		let dotsToDraw = net.dots;

		if (netId === "gnd") {
			if (movedSinks.length > 0) {
				const extra: string[] = [];
				for (const s of movedSinks) {
					const off = getOffset(s.gate.out);
					const px = s.gate.pinsIn[s.pinIdx].x + off.dx;
					const py = s.gate.pinsIn[s.pinIdx].y + off.dy;
					extra.push(`M${px} ${py} H${px - 10} V${py + 9}`, `M${px - 16} ${py + 9} H${px - 4}`, `M${px - 13} ${py + 13} H${px - 7}`);
				}
				pathsToDraw = [...net.paths, ...extra];
			}
		} else if (driverMoved || movedSinks.length > 0) {
			const dOff = driverGate ? getOffset(driverGate.out) : { dx: 0, dy: 0 };
			const rawPort = inputPorts.get(netId);
			const isAluPort = isAluPreset && rawPort && rawPort.x === 424;
			const dp: Pin = driverGate
				? { x: driverGate.pinOut.x + dOff.dx, y: driverGate.pinOut.y + dOff.dy }
				: rawPort
					? { x: isAluPort ? 440 : rawPort.x, y: rawPort.y }
					: { x: 1006, y: 2000 };

			const sinkPins: Pin[] = [
				...sinks.map((s) => {
					const off = getOffset(s.gate.out);
					return { x: s.gate.pinsIn[s.pinIdx].x + off.dx, y: s.gate.pinsIn[s.pinIdx].y + off.dy };
				}),
				...lamps,
			];

			if (sinkPins.length === 1) {
				const sp = sinkPins[0];
				if (sp.x >= dp.x + 12) {
					const midX = Math.round((dp.x + sp.x) / 2);
					pathsToDraw = [`M${dp.x} ${dp.y} H${midX} V${sp.y} H${sp.x}`];
				} else {
					const outX = dp.x + 14;
					const inX = sp.x - 14;
					const midY = Math.abs(dp.y - sp.y) < 18 ? dp.y - 26 : Math.round((dp.y + sp.y) / 2);
					pathsToDraw = [`M${dp.x} ${dp.y} H${outX} V${midY} H${inX} V${sp.y} H${sp.x}`];
				}
				dotsToDraw = [];
			} else if (sinkPins.length > 1) {
				const trunkX = dp.x + 16;
				const newPaths: string[] = [`M${dp.x} ${dp.y} H${trunkX}`];
				const branchYs: number[] = [];
				for (const sp of sinkPins) {
					if (sp.x >= trunkX) {
						newPaths.push(`M${trunkX} ${sp.y} H${sp.x}`);
						branchYs.push(sp.y);
					} else {
						const laneY = Math.abs(sp.y - dp.y) < 16 ? sp.y - 22 : sp.y;
						const inX = sp.x - 14;
						newPaths.push(`M${trunkX} ${laneY} H${inX} V${sp.y} H${sp.x}`);
						branchYs.push(laneY);
					}
				}
				const minY = Math.min(dp.y, ...branchYs);
				const maxY = Math.max(dp.y, ...branchYs);
				if (maxY > minY) newPaths.push(`M${trunkX} ${minY} V${maxY}`);
				const newDots: Pin[] = [];
				for (const by of branchYs) {
					if (by > minY && by < maxY) newDots.push({ x: trunkX, y: by });
				}
				if (dp.y > minY && dp.y < maxY) newDots.push({ x: trunkX, y: dp.y });
				pathsToDraw = newPaths;
				dotsToDraw = newDots;
			}
		}

		for (const d of pathsToDraw) {
			svgEl("path", { class: `alu-wire-hit${wasHl ? " hl" : ""}`, d, "data-net": netId }, grp);
			svgEl("path", { class: `alu-wire ${net.style}${wasOn ? " on" : ""}${wasHl ? " hl" : ""}`, d, "data-net": netId }, grp);
		}
		for (const dot of dotsToDraw) {
			svgEl("circle", { class: `alu-dot${wasOn ? " on" : ""}${wasHl ? " hl" : ""}`, cx: dot.x, cy: dot.y, r: 3.4, "data-net": netId }, grp);
		}
	};

	for (const net of schematic.nets) renderNet(net.id);

	for (const [id, p] of inputPorts) {
		svgEl("circle", { class: "alu-port", cx: p.x, cy: p.y, r: 5, "data-net": id }, layerPorts);
	}

	const gateNodes = new Map<string, SVGGElement>();
	for (const g of schematic.gates) {
		gateNodes.set(g.out, renderGateElement(g, layerGates, true));
	}

	renderInputs(schematic, layerUI);

	for (const lamp of schematic.lamps) {
		const grp = svgEl("g", { "data-lamp": lamp.id }, layerUI);
		svgEl("circle", { class: "alu-lamp", cx: lamp.x, cy: lamp.y, r: lamp.r, "data-net": lamp.net }, grp);
		const ly = lamp.r >= 14 ? lamp.y + lamp.r + 15 : lamp.y - lamp.r - 6;
		const t = svgEl("text", { class: "alu-lamp-label", x: lamp.x, y: ly, "text-anchor": "middle" }, grp);
		t.textContent = lamp.label;
	}

	let resultText: SVGTextElement | null = null;
	let productText: SVGTextElement | null = null;
	if (isAluPreset) {
		resultText = svgEl("text", { class: "alu-out-text", x: 3110, y: 1052, "text-anchor": "middle", "data-out": "result" }, layerUI);
		resultText.textContent = "0000";
		productText = svgEl("text", { class: "alu-out-sub", x: 3110, y: 1448, "text-anchor": "middle", "data-out": "product" }, layerUI);
		productText.textContent = "P = 00000000";
	}

	let sim = simulateCircuit(schematic, busValues);
	let paintTimer: number | undefined;
	let pinnedTarget: { kind: "gate" | "net"; id: string } | null = null;

	const syncQuickBits = () => {
		root.querySelectorAll<HTMLButtonElement>("[data-qbit]").forEach((btn) => {
			const bus = btn.dataset.qbit as string;
			const i = Number(btn.dataset.qi);
			const v = ((busValues[bus] ?? 0) >> i) & 1;
			btn.textContent = String(v);
			btn.classList.toggle("on", v === 1);
			btn.setAttribute("aria-pressed", String(v === 1));
		});
		root.querySelectorAll<HTMLElement>("[data-bus-val]").forEach((el) => {
			const bus = el.dataset.busVal as string;
			el.textContent = `=${busValues[bus] ?? 0}`;
		});
	};

	const paint = (depthLimit: number) => {
		const on = (netId: string) => sim.nets.get(netId) === true && netId !== "gnd";
		svg.querySelectorAll<SVGElement>("[data-net]").forEach((node) => {
			if (node.classList.contains("alu-wire-hit")) return;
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
		syncQuickBits();
	};

	const runAnimation = () => {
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
	};

	const syncOpButtons = () => {
		const code = busValues.OP ?? 0;
		const op = operations.find((o) => o.code === code);
		root.querySelectorAll<HTMLButtonElement>("[data-op-btn]").forEach((btn) => {
			btn.setAttribute("aria-pressed", String(op?.name === btn.dataset.opBtn));
		});
	};

	const clearHighlight = () => {
		svg.classList.remove("csim-dim");
		svg.querySelectorAll(".hl").forEach((n) => n.classList.remove("hl"));
		tip.hidden = true;
	};
	const highlightNet = (id: string) => {
		svg.querySelectorAll(`[data-net="${CSS.escape(id)}"]`).forEach((n) => n.classList.add("hl"));
	};
	const applyTraceFor = (kind: "gate" | "net", id: string) => {
		clearHighlight();
		svg.classList.add("csim-dim");
		if (kind === "gate") {
			const gate = gateById.get(id);
			if (!gate) return;
			gateNodes.get(id)?.classList.add("hl");
			for (const n of gate.ins) highlightNet(n);
			highlightNet(id);
		} else {
			highlightNet(id);
			const drv = gateById.get(id);
			if (drv) gateNodes.get(drv.out)?.classList.add("hl");
		}
	};

	const showInspector = (kind: "gate" | "net", id: string) => {
		pinnedTarget = { kind, id };
		applyTraceFor(kind, id);
		tip.hidden = true;
		inspLinks.replaceChildren();

		if (kind === "gate") {
			const gate = gateById.get(id);
			if (!gate) return;
			const val = sim.nets.get(id) ? 1 : 0;
			inspTitle.textContent = `${gate.type}${gate.label ? ` · ${gate.label}` : ""} (${id})`;
			inspBadge.textContent = `= ${val}`;
			inspBadge.classList.toggle("on", val === 1);
			inspSub.textContent = `${gate.sector.toUpperCase()} · depth ${gate.depth} · ${gate.ins.join(", ")} → ${id}`;
			for (const inNet of gate.ins) {
				const iv = sim.nets.get(inNet) ? 1 : 0;
				const chip = document.createElement("button");
				chip.type = "button";
				chip.className = `csim-insp-chip${iv ? " on" : ""}`;
				chip.textContent = `← ${inNet}=${iv}`;
				chip.addEventListener("click", () => {
					const drv = gateById.get(inNet);
					showInspector(drv ? "gate" : "net", inNet);
				});
				inspLinks.append(chip);
			}
		} else {
			const net = netById.get(id);
			const val = sim.nets.get(id) ? 1 : 0;
			inspTitle.textContent = `Net ${id}`;
			inspBadge.textContent = `= ${val}`;
			inspBadge.classList.toggle("on", val === 1);
			inspSub.textContent = `from ${net?.from ?? "input"}${net?.style === "control" ? " (control)" : ""} · depth ${net?.depth ?? 0}`;
			const drv = gateById.get(id);
			if (drv) {
				const chip = document.createElement("button");
				chip.type = "button";
				chip.className = `csim-insp-chip${val ? " on" : ""}`;
				chip.textContent = `driver: ${drv.type} ${drv.out}`;
				chip.addEventListener("click", () => showInspector("gate", drv.out));
				inspLinks.append(chip);
			}
			for (const s of (netSinks.get(id) ?? []).slice(0, 5)) {
				const sv = sim.nets.get(s.gate.out) ? 1 : 0;
				const chip = document.createElement("button");
				chip.type = "button";
				chip.className = `csim-insp-chip${sv ? " on" : ""}`;
				chip.textContent = `→ ${s.gate.type} ${s.gate.out}`;
				chip.addEventListener("click", () => showInspector("gate", s.gate.out));
				inspLinks.append(chip);
			}
		}
		inspector.hidden = false;
	};

	const closeInspector = () => {
		pinnedTarget = null;
		inspector.hidden = true;
		clearHighlight();
	};
	root.querySelector("[data-insp-close]")?.addEventListener("click", closeInspector);

	const update = () => {
		sim = simulateCircuit(schematic, busValues);
		runAnimation();
		readout.textContent = formatReadout(payload, busValues, sim);
		syncOpButtons();
		if (pinnedTarget) showInspector(pinnedTarget.kind, pinnedTarget.id);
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
	root.querySelectorAll<HTMLButtonElement>("[data-qbit]").forEach((btn) => {
		btn.addEventListener("click", () => toggleBit(btn.dataset.qbit as string, Number(btn.dataset.qi)));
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
	root.querySelector<HTMLButtonElement>("[data-replay]")?.addEventListener("click", () => {
		if (animateBox && !animateBox.checked) animateBox.checked = true;
		runAnimation();
	});
	animateBox?.addEventListener("change", update);
	activeOnlyBox?.addEventListener("change", () => {
		svg.classList.toggle("csim-active-only", activeOnlyBox.checked);
	});

	const inspectAtTarget = (target: Element | null, pin: boolean, clientX?: number, clientY?: number) => {
		if (!target) {
			if (pin) closeInspector();
			else clearHighlight();
			return;
		}
		const gateEl = target.closest("[data-gate]");
		const netEl = target.closest("[data-net]");
		if (gateEl) {
			const id = gateEl.getAttribute("data-gate") as string;
			if (pin) showInspector("gate", id);
			else if (!pinnedTarget) {
				applyTraceFor("gate", id);
				const gate = gateById.get(id) as GateModel;
				tip.textContent = `${gate.type}${gate.label ? " " + gate.label : ""}\n${gate.ins.join(", ")} -> ${id} = ${sim.nets.get(id) ? 1 : 0}`;
				tip.hidden = false;
			}
		} else if (netEl) {
			const id = netEl.getAttribute("data-net") as string;
			if (pin) showInspector("net", id);
			else if (!pinnedTarget) {
				applyTraceFor("net", id);
				const net = netById.get(id);
				tip.textContent = `${id}${net?.style === "control" ? " (control)" : ""}\nfrom ${net?.from ?? "?"} = ${sim.nets.get(id) ? 1 : 0}`;
				tip.hidden = false;
			}
		} else if (pin) {
			closeInspector();
		} else if (!pinnedTarget) {
			clearHighlight();
		}
		if (!tip.hidden && clientX != null && clientY != null) {
			const rect = viewport.getBoundingClientRect();
			tip.style.left = `${Math.min(clientX - rect.left + 14, rect.width - 240)}px`;
			tip.style.top = `${Math.min(clientY - rect.top + 14, rect.height - 60)}px`;
		}
	};

	svg.addEventListener("pointerover", (e) => {
		if (e.pointerType === "touch" || mode === "move") return;
		inspectAtTarget(e.target as Element, false, e.clientX, e.clientY);
	});
	svg.addEventListener("pointermove", (e) => {
		if (e.pointerType === "touch" || tip.hidden) return;
		const rect = viewport.getBoundingClientRect();
		tip.style.left = `${Math.min(e.clientX - rect.left + 14, rect.width - 240)}px`;
		tip.style.top = `${Math.min(e.clientY - rect.top + 14, rect.height - 60)}px`;
	});
	svg.addEventListener("pointerleave", () => {
		if (!pinnedTarget) clearHighlight();
		else tip.hidden = true;
	});

	// Camera, Minimap, Sector Jump
	const BASE = { x: 0, y: 0, w: schematic.board.w, h: schematic.board.h };
	const MIN_SCALE = 0.5;
	const MAX_SCALE = 7;
	let view = { ...BASE };
	const zoomReadout = root.querySelector<HTMLButtonElement>("[data-zoom-reset]");
	const zoomIn = root.querySelector<HTMLButtonElement>("[data-zoom-in]");
	const zoomOut = root.querySelector<HTMLButtonElement>("[data-zoom-out]");

	let mmViewRect: SVGRectElement | null = null;
	if (minimapWrap) {
		const mmSvg = svgEl("svg", { viewBox: `0 0 ${BASE.w} ${BASE.h}` }, minimapWrap);
		for (const s of schematic.sectors) {
			svgEl("rect", { class: "csim-mm-sector", x: s.x, y: s.y, width: s.w, height: s.h, rx: 12 }, mmSvg);
		}
		mmViewRect = svgEl("rect", { class: "csim-mm-view", x: 0, y: 0, width: BASE.w, height: BASE.h }, mmSvg);
	}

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
		if (mmViewRect) {
			mmViewRect.setAttribute("x", String(view.x));
			mmViewRect.setAttribute("y", String(view.y));
			mmViewRect.setAttribute("width", String(view.w));
			mmViewRect.setAttribute("height", String(view.h));
		}
		if (zoomReadout) zoomReadout.textContent = `${Math.round((BASE.w / view.w) * 100)}%`;
	};
	const mapToBoardWithView = (clientX: number, clientY: number, v: typeof BASE) => {
		const rect = svg.getBoundingClientRect();
		const s = Math.min(rect.width / v.w, rect.height / v.h);
		const ox = (rect.width - v.w * s) / 2;
		const oy = (rect.height - v.h * s) / 2;
		return { x: v.x + (clientX - rect.left - ox) / s, y: v.y + (clientY - rect.top - oy) / s };
	};
	const mapToBoard = (clientX: number, clientY: number) => mapToBoardWithView(clientX, clientY, view);

	const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
		const vRect = viewport.getBoundingClientRect();
		const pt = mapToBoard(clientX ?? vRect.left + vRect.width / 2, clientY ?? vRect.top + vRect.height / 2);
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
		if (sectorSelect) sectorSelect.value = "all";
		applyView();
	};
	const focusSector = (sectorId: string) => {
		if (sectorId === "all") {
			resetView();
			return;
		}
		const s = schematic.sectors.find((sec) => sec.id === sectorId);
		if (!s) return;
		const pad = 70;
		const boardAspect = BASE.w / BASE.h;
		let w = s.w + pad * 2;
		let h = w / boardAspect;
		if (h < s.h + pad * 2) {
			h = s.h + pad * 2;
			w = h * boardAspect;
		}
		view = { x: s.x + s.w / 2 - w / 2, y: s.y + s.h / 2 - h / 2, w, h };
		applyView();
	};
	sectorSelect?.addEventListener("change", () => focusSector(sectorSelect.value));

	if (minimapWrap) {
		let mmDragging = false;
		const panFromMinimap = (e: PointerEvent) => {
			const rect = minimapWrap.getBoundingClientRect();
			const bx = ((e.clientX - rect.left) / rect.width) * BASE.w;
			const by = ((e.clientY - rect.top) / rect.height) * BASE.h;
			view.x = bx - view.w / 2;
			view.y = by - view.h / 2;
			applyView();
		};
		minimapWrap.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			mmDragging = true;
			minimapWrap.setPointerCapture(e.pointerId);
			panFromMinimap(e);
		});
		minimapWrap.addEventListener("pointermove", (e) => { if (mmDragging) panFromMinimap(e); });
		minimapWrap.addEventListener("pointerup", () => { mmDragging = false; });
		minimapWrap.addEventListener("pointercancel", () => { mmDragging = false; });
		minimapToggle?.addEventListener("click", () => {
			const next = minimapWrap.hidden;
			minimapWrap.hidden = !next;
			minimapToggle.setAttribute("aria-pressed", String(next));
		});
	}

	svg.addEventListener("wheel", (e) => {
		e.preventDefault();
		zoomAt(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY);
	}, { passive: false });
	svg.addEventListener("dblclick", (e) => {
		e.preventDefault();
		if (mode === "pan") resetView();
	});

	const setMode = (next: Mode) => {
		if (!movableEnabled && next === "move") return;
		mode = next;
		viewport.dataset.mode = next;
		root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
			btn.setAttribute("aria-selected", String(btn.dataset.mode === next));
		});
		if (next === "move") tip.hidden = true;
	};
	root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
		btn.addEventListener("click", () => setMode(btn.dataset.mode as Mode));
	});

	const updateMovedGate = (gate: GateModel, dx: number, dy: number) => {
		gateOffsets.set(gate.out, { dx, dy });
		gateNodes.get(gate.out)?.setAttribute("transform", `translate(${dx}, ${dy})`);
		renderNet(gate.out);
		for (const inNet of new Set(gate.ins)) renderNet(inNet);
		if (resetLayoutBtn) resetLayoutBtn.hidden = false;
	};
	resetLayoutBtn?.addEventListener("click", () => {
		const moved = [...gateOffsets.keys()];
		gateOffsets.clear();
		const touched = new Set<string>();
		for (const id of moved) {
			gateNodes.get(id)?.removeAttribute("transform");
			touched.add(id);
			const g = gateById.get(id);
			if (g) for (const n of g.ins) touched.add(n);
		}
		for (const n of touched) renderNet(n);
		resetLayoutBtn.hidden = true;
	});

	const pointers = new Map<number, { x: number; y: number }>();
	let panId: number | null = null;
	let panStart = { x: 0, y: 0, vx: 0, vy: 0, moved: false };
	let pinchDist = 0;
	let pinchView = { ...BASE };
	let pinchAnchor = { x: 0, y: 0 };
	let dragGate: { gate: GateModel; pointerId: number; startBoard: Pin; origOff: { dx: number; dy: number } } | null = null;
	let inspectPointerId: number | null = null;

	svg.addEventListener("pointerdown", (e) => {
		const target = e.target as Element;
		if (target.closest("[data-bit]")) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		svg.setPointerCapture(e.pointerId);

		if (pointers.size === 2) {
			if (dragGate) {
				gateNodes.get(dragGate.gate.out)?.classList.remove("csim-dragging");
				dragGate = null;
			}
			inspectPointerId = null;
			panId = null;
			svg.classList.remove("csim-panning");
			const pts = [...pointers.values()];
			pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
			pinchView = { ...view };
			pinchAnchor = mapToBoardWithView((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, pinchView);
			return;
		}

		if (mode === "move" && movableEnabled) {
			const gateEl = target.closest("[data-gate]");
			if (gateEl) {
				const gId = gateEl.getAttribute("data-gate") as string;
				const gate = gateById.get(gId);
				if (gate) {
					dragGate = {
						gate,
						pointerId: e.pointerId,
						startBoard: mapToBoard(e.clientX, e.clientY),
						origOff: { ...getOffset(gId) },
					};
					gateEl.classList.add("csim-dragging");
					layerGates.append(gateEl);
					return;
				}
			}
		}

		if (mode === "inspect") {
			inspectPointerId = e.pointerId;
			inspectAtTarget(target, true);
			return;
		}

		panId = e.pointerId;
		panStart = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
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

		if (dragGate && dragGate.pointerId === e.pointerId) {
			const cur = mapToBoard(e.clientX, e.clientY);
			const g = dragGate.gate;
			let dx = dragGate.origOff.dx + (cur.x - dragGate.startBoard.x);
			let dy = dragGate.origOff.dy + (cur.y - dragGate.startBoard.y);
			dx = Math.max(-g.x + 20, Math.min(dx, BASE.w - g.x - g.w - 20));
			dy = Math.max(-g.y + g.h / 2 + 20, Math.min(dy, BASE.h - g.y - g.h / 2 - 20));
			updateMovedGate(g, Math.round(dx), Math.round(dy));
			return;
		}

		if (inspectPointerId === e.pointerId) {
			const under = document.elementFromPoint(e.clientX, e.clientY);
			if (under && svg.contains(under)) inspectAtTarget(under, true);
			return;
		}

		if (panId !== e.pointerId) return;
		if (Math.hypot(e.clientX - panStart.x, e.clientY - panStart.y) > 5) panStart.moved = true;
		const rect = svg.getBoundingClientRect();
		const s = Math.min(rect.width / view.w, rect.height / view.h);
		view.x = panStart.vx - (e.clientX - panStart.x) / s;
		view.y = panStart.vy - (e.clientY - panStart.y) / s;
		applyView();
	});

	const endPointer = (e: PointerEvent) => {
		const wasTap = panId === e.pointerId && !panStart.moved;
		pointers.delete(e.pointerId);

		if (dragGate && dragGate.pointerId === e.pointerId) {
			gateNodes.get(dragGate.gate.out)?.classList.remove("csim-dragging");
			dragGate = null;
		}
		if (inspectPointerId === e.pointerId) inspectPointerId = null;
		if (panId === e.pointerId) {
			panId = null;
			svg.classList.remove("csim-panning");
			if (wasTap && mode === "pan") inspectAtTarget(e.target as Element, true);
		}
		if (pointers.size < 2) {
			pinchDist = 0;
			if (pointers.size === 1 && mode === "pan") {
				const [remId, remPt] = [...pointers.entries()][0];
				panId = remId;
				panStart = { x: remPt.x, y: remPt.y, vx: view.x, vy: view.y, moved: true };
				svg.classList.add("csim-panning");
			}
		}
	};
	svg.addEventListener("pointerup", endPointer);
	svg.addEventListener("pointercancel", endPointer);

	zoomOut?.addEventListener("click", () => zoomAt(0.75));
	zoomIn?.addEventListener("click", () => zoomAt(1.33));
	zoomReadout?.addEventListener("click", resetView);

	root.addEventListener("keydown", (e) => {
		if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
		if (e.key === "1") setMode("pan");
		else if (e.key === "2") setMode("inspect");
		else if (e.key === "3" && movableEnabled) setMode("move");
		else if (e.key === "=" || e.key === "+") zoomAt(1.25);
		else if (e.key === "-") zoomAt(0.8);
		else if (e.key === "0") resetView();
		else if (e.key === "r" || e.key === "R") {
			if (animateBox && !animateBox.checked) animateBox.checked = true;
			runAnimation();
		} else if (e.key === "Escape") closeInspector();
	});

	syncOpButtons();
	update();
	applyView();
}

export function initAllFull(): void {
	document.querySelectorAll<HTMLElement>('[data-circuit-sim="full"]').forEach(initFullInstance);
}

if (typeof document !== "undefined") {
	initAllFull();
	document.addEventListener("astro:page-load", initAllFull);
}
