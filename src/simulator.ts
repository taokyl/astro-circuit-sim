import type { CircuitSchematic, GateType, SimResult } from "./types";

function evalGate(type: GateType, ins: boolean[]): boolean {
	switch (type) {
		case "AND":
			return ins.every(Boolean);
		case "OR":
			return ins.some(Boolean);
		case "XOR":
			return ins.filter(Boolean).length % 2 === 1;
		case "NAND":
			return !ins.every(Boolean);
		case "NOR":
			return !ins.some(Boolean);
		case "XNOR":
			return ins.filter(Boolean).length % 2 === 0;
		case "NOT":
			return !ins[0];
	}
}

/**
 * Evaluate a combinational `CircuitSchematic` for a given map of bus values
 * (e.g. `{ A: 5, B: 3, OP: 0 }`).
 */
export function simulateCircuit(
	schematic: CircuitSchematic,
	busValues: Record<string, number>,
): SimResult {
	const nets = new Map<string, boolean>();
	nets.set("gnd", false);
	nets.set("vcc", true);

	for (const inp of schematic.inputs) {
		const val = busValues[inp.bus] ?? 0;
		nets.set(inp.label, ((val >> inp.i) & 1) === 1);
	}

	const sortedGates = [...schematic.gates].sort((a, b) => a.depth - b.depth);
	for (const gate of sortedGates) {
		const ins = gate.ins.map((netId) => nets.get(netId) ?? false);
		nets.set(gate.out, evalGate(gate.type, ins));
	}

	const get = (id: string) => nets.get(id) ?? false;
	const resultNets = schematic.resultNets ?? [];
	const result = resultNets.reduce((acc, netId, idx) => acc | ((get(netId) ? 1 : 0) << idx), 0);

	const productNets = schematic.productNets ?? [];
	const product = productNets.reduce((acc, netId, idx) => acc | ((get(netId) ? 1 : 0) << idx), 0);

	return { nets, result, product };
}
