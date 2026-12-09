import type {
	CircuitSchematic,
	GateModel,
	GateType,
	InputBitModel,
	LampModel,
	NetModel,
	Pin,
	SectorModel,
	TextModel,
} from "./types";

interface NetAcc {
	paths: string[];
	dots: Pin[];
	branchStarts: Pin[];
	style: NetModel["style"];
	from: string;
	driver?: Pin;
}

export class CircuitBuilder {
	readonly board: { w: number; h: number };
	readonly sectors: SectorModel[] = [];
	readonly inputs: InputBitModel[] = [];
	readonly gates: GateModel[] = [];
	readonly labels: TextModel[] = [];
	readonly lamps: LampModel[] = [];
	private gateCount = 0;
	private acc = new Map<string, NetAcc>();
	private resultNets: string[] = [];
	private productNets: string[] = [];

	constructor(w: number, h: number) {
		this.board = { w, h };
	}

	/** visual module/sector bounding box */
	sector(s: SectorModel): this {
		this.sectors.push(s);
		return this;
	}

	/** Register an interactive input bit switch and return its port coordinate */
	input(bus: string, i: number, x: number, y: number, label = `${bus}${i}`): Pin {
		this.inputs.push({ bus, i, x, y, label });
		return { x, y };
	}

	/** Place a logic gate and compute its io pin coordinates */
	gate(
		type: GateType,
		x: number,
		y: number,
		ins: string[],
		out: string,
		sector = "main",
		label = "",
		pinsOverride?: { pins: Pin[]; w: number; h: number },
	): GateModel {
		const g: GateModel = {
			id: `g${this.gateCount++}`,
			type,
			ins: [...ins],
			out,
			x,
			y,
			w: 0,
			h: 0,
			pinsIn: [],
			pinOut: { x: 0, y: 0 },
			sector,
			label,
			depth: 0,
		};

		if (pinsOverride) {
			g.pinsIn = pinsOverride.pins;
			g.w = pinsOverride.w;
			g.h = pinsOverride.h;
			g.pinOut = { x: x + g.w, y };
		} else {
			switch (type) {
				case "AND":
				case "NAND": {
					const n = ins.length;
					const size = n >= 4 ? { w: 38, h: 44 } : n === 3 ? { w: 31, h: 30 } : { w: 29, h: 26 };
					g.w = size.w;
					g.h = size.h;
					const step = size.h / (n + 1);
					for (let k = 0; k < n; k++) g.pinsIn.push({ x, y: y - size.h / 2 + step * (k + 1) });
					g.pinOut = { x: x + size.w + (type === "NAND" ? 6 : 0), y };
					break;
				}
				case "OR":
				case "NOR":
				case "XOR":
				case "XNOR": {
					const isXor = type === "XOR" || type === "XNOR";
					const hasBubble = type === "NOR" || type === "XNOR";
					const w = 34 + (isXor ? 6 : 0) + (hasBubble ? 6 : 0);
					g.w = w;
					g.h = 30;
					const px = x + 4;
					g.pinsIn = ins.map((_, k) => ({ x: px, y: y + (k === 0 ? -7 : 7) }));
					g.pinOut = { x: x + w, y };
					break;
				}
				case "NOT": {
					g.w = 30;
					g.h = 26;
					g.pinsIn = [{ x, y }];
					g.pinOut = { x: x + 30, y };
					break;
				}
			}
		}

		this.gates.push(g);
		return g;
	}

	private accFor(key: string, style: NetModel["style"], from: string, driver?: Pin): NetAcc {
		let a = this.acc.get(key);
		if (!a) {
			a = { paths: [], dots: [], branchStarts: [], style, from, driver };
			this.acc.set(key, a);
		}
		if (driver) a.driver = driver;
		return a;
	}

	/** Add SVG path segments and junction dots to a net */
	raw(key: string, paths: string[], dots: Pin[], style: NetModel["style"] = "data", from = ""): this {
		const a = this.accFor(key, style, from);
		a.paths.push(...paths);
		a.dots.push(...dots);
		return this;
	}

	/** Route a vertical-trunk net from a driver pin to 1+ sink pins */
	vtap(
		key: string,
		driver: { pin: Pin; from: string },
		chx: number,
		taps: { pin: Pin; lane?: number; upX?: number }[],
		style: NetModel["style"] = "data",
	): this {
		const a = this.accFor(key, style, driver.from, driver.pin);
		const dp = driver.pin;
		if (dp.x !== chx) a.paths.push(`M${dp.x} ${dp.y} H${chx}`);
		const starts = taps.map((t) => t.lane ?? t.pin.y);
		const top = Math.min(dp.y, ...starts);
		const bot = Math.max(dp.y, ...starts);
		if (bot > top) a.paths.push(`M${chx} ${top} V${bot}`);
		for (const t of taps) {
			const startY = t.lane ?? t.pin.y;
			a.branchStarts.push({ x: chx, y: startY });
			if (t.lane == null) {
				if (t.pin.x !== chx) a.paths.push(`M${chx} ${t.pin.y} H${t.pin.x}`);
			} else {
				const upX = t.upX ?? t.pin.x - 6;
				a.paths.push(`M${chx} ${startY} H${upX}`);
				if (t.pin.y !== startY) a.paths.push(`M${upX} ${startY} V${t.pin.y}`);
				if (t.pin.x !== upX) a.paths.push(`M${upX} ${t.pin.y} H${t.pin.x}`);
			}
		}
		return this;
	}

	/** Route a horizontal-rail control net from a driver pin down to sink pins */
	htap(
		key: string,
		driver: { pin: Pin; from: string },
		chy: number,
		drops: { pin: Pin; dx: number }[],
	): this {
		const a = this.accFor(key, "control", driver.from, driver.pin);
		const dp = driver.pin;
		if (dp.y !== chy) a.paths.push(`M${dp.x} ${dp.y} V${chy}`);
		const xs = drops.map((t) => t.dx);
		if (xs.length) {
			const left = Math.min(dp.x, ...xs);
			const right = Math.max(dp.x, ...xs);
			if (right > left) a.paths.push(`M${left} ${chy} H${right}`);
		}
		for (const t of drops) {
			a.branchStarts.push({ x: t.dx, y: chy });
			if (t.dx !== dp.x && t.pin.y !== chy) a.paths.push(`M${t.dx} ${chy} V${t.pin.y}`);
			if (t.pin.x !== t.dx) a.paths.push(`M${t.dx} ${t.pin.y} H${t.pin.x}`);
		}
		return this;
	}

	/** Add a static text label */
	label(x: number, y: number, text: string, cls = "alu-small-note", anchor: TextModel["anchor"] = "start"): this {
		this.labels.push({ x, y, text, cls, anchor });
		return this;
	}

	/** Add an output indicator lamp connected to `net` */
	lamp(id: string, net: string, label: string, x: number, y: number, r = 14): this {
		this.lamps.push({ id, net, label, x, y, r });
		return this;
	}

	/** Specify ordered result bit net IDs (LSB to MSB) for binary readout */
	setResultNets(nets: string[]): this {
		this.resultNets = [...nets];
		return this;
	}

	/** Specify ordered secondary/product bit net IDs (LSB to MSB) */
	setProductNets(nets: string[]): this {
		this.productNets = [...nets];
		return this;
	}

	/** Finalize the schematic, resolving junction dots and topological depths */
	build(): CircuitSchematic {
		const nets: NetModel[] = [];
		for (const [key, a] of this.acc) {
			const ys = a.branchStarts.map((p) => p.y);
			const xs = a.branchStarts.map((p) => p.x);
			const dots: Pin[] = [...a.dots];
			const driver = a.driver;
			const isInterior = (v: number, lo: number, hi: number) => v > lo && v < hi;
			for (const p of a.branchStarts) {
				const lo = Math.min(...ys, driver ? driver.y : Infinity);
				const hi = Math.max(...ys, driver ? driver.y : -Infinity);
				const lox = Math.min(...xs, driver ? driver.x : Infinity);
				const hix = Math.max(...xs, driver ? driver.x : -Infinity);
				if (a.style === "control" ? isInterior(p.x, lox, hix) : isInterior(p.y, lo, hi)) {
					dots.push(p);
				}
			}
			nets.push({
				id: key,
				style: a.style,
				paths: [...new Set(a.paths)],
				dots,
				from: a.from,
				depth: 0,
			});
		}

		const gateById = new Map<string, GateModel>();
		for (const g of this.gates) gateById.set(g.out, g);

		const depthOfNet = (id: string): number => gateById.get(id)?.depth ?? 0;
		for (let round = 0; round < this.gates.length + 2; round++) {
			let changed = false;
			for (const g of this.gates) {
				const d = 1 + Math.max(...g.ins.map(depthOfNet), 0);
				if (d !== g.depth) {
					g.depth = d;
					changed = true;
				}
			}
			if (!changed) break;
		}

		let maxDepth = 1;
		for (const net of nets) {
			const driver = gateById.get(net.id);
			net.depth = driver ? driver.depth : 0;
			maxDepth = Math.max(maxDepth, net.depth);
		}

		return {
			board: this.board,
			sectors: this.sectors,
			inputs: this.inputs,
			gates: this.gates,
			nets,
			lamps: this.lamps,
			labels: this.labels,
			maxDepth,
			...(this.resultNets.length ? { resultNets: this.resultNets } : {}),
			...(this.productNets.length ? { productNets: this.productNets } : {}),
		};
	}
}
