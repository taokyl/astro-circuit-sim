import { CircuitBuilder } from "../builder";
import type { CircuitSchematic, GateModel, OperationDef, Pin, SimResult } from "../types";

export const ALU_OPS: OperationDef[] = [
	{ name: "ADD", code: 0b0000, note: "ripple-carry sum; the final carry lights the CARRY flag" },
	{ name: "SUB", code: 0b0001, note: "A + (-B) via two's complement (B XOR 1 + carry-in 1)" },
	{ name: "AND", code: 0b0010, note: "bitwise AND" },
	{ name: "OR", code: 0b0011, note: "bitwise OR" },
	{ name: "XOR", code: 0b0100, note: "bitwise XOR" },
	{ name: "SLL", code: 0b0101, note: "barrel shift left, amount = B[1:0], zero padded" },
	{ name: "SRL", code: 0b0110, note: "barrel shift right, amount = B[1:0], zero padded" },
	{ name: "SLT", code: 0b0111, note: "signed set-less-than: sign of (A-B) XOR overflow" },
	{ name: "MUL", code: 0b1000, note: "4x4 partial-product array; result keeps the low 4 bits" },
];

export const bin = (v: number, w = 4): string =>
	(v & ((1 << w) - 1)).toString(2).padStart(w, "0");

const BOARD = { w: 3220, h: 3120 };
const RAIL_X = {
	A: [246, 260, 274, 288],
	B: [302, 316, 330, 344],
	OP: [358, 372, 386, 400],
};
const RAIL_CHY: Record<string, number> = {
	ADD: 70, SUB: 92, AND: 114, OR: 136, XOR: 158,
	SLL: 180, SRL: 202, SLT: 224, MUL: 246,
};
const CORRIDOR = {
	L: [1836, 1858, 1880, 1902],
	SUM: [1924, 1946, 1968, 1990],
	slt: 2100,
	sumen: 2122,
};
const LOGIC_ROW_Y = [1040, 1124, 1208, 1292];
const ADD_SLICE_Y = [1450, 1534, 1618, 1702];
const ADD_FLAG_Y = 1800;
const SHIFT_ROW_Y = [2000, 2092, 2184, 2276];
const SHIFT1_X = { tap: 1160, or: 1240, mux: 1310, out: 1390 };
const SHIFT2_X = { tap: 1500, or: 1580, mux: 1650, out: 1730 };
const MUL_ARRAY_Y = [2436, 2492, 2548, 2604];
const MUL_ARRAY_X = [1140, 1194, 1248, 1302];
const MUL_STAGE_Y = [2440, 2620, 2800];
const MUL_FA_X = [1560, 1880, 2200, 2520];
const SEL_ROW_Y = [1020, 1140, 1260, 1380];
const LAMP_X = 2940;
const P_NETS = ["p00", "m1_1_sum", "m2_2_sum", "m3_3_sum", "m3_4_sum", "m3_5_sum", "m3_6_sum", "m3_6_c"];

let cachedAlu: CircuitSchematic | null = null;

export function buildAluCircuit(): CircuitSchematic {
	if (cachedAlu) return cachedAlu;

	const b = new CircuitBuilder(BOARD.w, BOARD.h);
	b.sector({ id: "decoder", title: "OP DECODE", sub: "4-bit opcode -> one operation", x: 420, y: 46, w: 410, h: 330, tx: 64 })
		.sector({ id: "inputs", title: "INPUTS", sub: "click or tap the bits to toggle", x: 420, y: 400, w: 590, h: 550 })
		.sector({ id: "logic", title: "LOGIC UNIT", sub: "A&B / A|B / A^B", x: 1000, y: 954, w: 700, h: 396 })
		.sector({ id: "adder", title: "ADDER / SUBTRACT", sub: "ripple carry, B xor S, carry-in = S", x: 1000, y: 1364, w: 700, h: 596 })
		.sector({ id: "shifter", title: "BARREL SHIFTER", sub: "2 stages, shift by 1 then by 2, amount B[1:0]", x: 1000, y: 1900, w: 800, h: 440, tx: 250 })
		.sector({ id: "mul", title: "MULTIPLIER", sub: "4x4 partial products, 3 ripple stages", x: 1000, y: 2344, w: 1860, h: 716 })
		.sector({ id: "select", title: "RESULT SELECT", sub: "output mux for selected op", x: 2130, y: 940, w: 700, h: 520 })
		.sector({ id: "output", title: "OUTPUT + FLAGS", sub: "result bits and status flags", x: 2850, y: 940, w: 370, h: 920 });

	const port: Record<string, Pin> = {};
	const rowY = (bus: "A" | "B", i: number) => (bus === "A" ? 610 : 760) + i * 36;
	for (const bus of ["A", "B"] as const) {
		for (let i = 0; i < 4; i++) {
			const y = rowY(bus, i);
			b.input(bus, i, 424, y, `${bus}${i}`);
			port[`${bus}${i}`] = { x: 440, y };
			b.label(448, y + 4, `${bus}${i}`, "alu-in-name");
		}
	}
	for (let i = 0; i < 4; i++) {
		const y = 906 + i * 14;
		b.input("OP", i, 424, y, `OP${i}`);
		port[`OP${i}`] = { x: 440, y };
	}
	b.label(430, 585, "A[3:0] and B[3:0], click a bit to toggle it", "alu-in-caption");
	b.label(470, 940, "op code switches", "alu-in-caption");
	for (let i = 0; i < 4; i++) {
		b.label(RAIL_X.A[i], 598, `A${i}`, "alu-rail-tag", "middle");
		b.label(RAIL_X.B[i], 748, `B${i}`, "alu-rail-tag", "middle");
		b.label(RAIL_X.OP[i], 890, `O${i}`, "alu-rail-tag", "middle");
	}

	// Decoder
	for (let i = 0; i < 4; i++) {
		b.gate("NOT", 424, 60 + i * 28, [`OP${i}`], `nOP${i}`, "decoder", `~OP${i}`);
		b.vtap(`OP${i}`, { pin: port[`OP${i}`], from: "op code switch" }, RAIL_X.OP[i], [
			{ pin: { x: 424, y: 60 + i * 28 } },
		]);
	}
	const CODES: { name: string; code: number; x: number; y: number }[] = [
		{ name: "ADD", code: 0b0000, x: 580, y: 180 },
		{ name: "SUB", code: 0b0001, x: 580, y: 220 },
		{ name: "AND", code: 0b0010, x: 580, y: 260 },
		{ name: "OR", code: 0b0011, x: 580, y: 300 },
		{ name: "XOR", code: 0b0100, x: 580, y: 340 },
		{ name: "SLL", code: 0b0101, x: 700, y: 180 },
		{ name: "SRL", code: 0b0110, x: 700, y: 220 },
		{ name: "SLT", code: 0b0111, x: 700, y: 260 },
		{ name: "MUL", code: 0b1000, x: 700, y: 300 },
	];
	const nOpChx = [470, 482, 494, 506];
	const nOpTaps: Record<string, { pin: Pin }[]> = { nOP0: [], nOP1: [], nOP2: [], nOP3: [] };
	for (const c of CODES) {
		const ins: string[] = [];
		for (let k = 0; k < 4; k++) {
			const bit = 3 - k;
			const useTrue = ((c.code >> bit) & 1) === 1;
			const net = useTrue ? `OP${bit}` : `nOP${bit}`;
			ins.push(net);
			const pin = { x: c.x, y: c.y - 16.5 + 11 * k };
			if (useTrue) b.vtap(`OP${bit}`, { pin: port[`OP${bit}`], from: "op code switch" }, RAIL_X.OP[bit], [{ pin }]);
			else nOpTaps[net].push({ pin });
		}
		b.gate("AND", c.x, c.y, ins, `E_${c.name}`, "decoder", `${c.code.toString(2).padStart(4, "0")} ${c.name}`);
		b.label(c.x - 10, c.y + 4, c.name, "alu-dec-name", "end");
	}
	for (let i = 0; i < 4; i++) {
		const g = b.gates.find((gg) => gg.out === `nOP${i}`) as GateModel;
		b.vtap(`nOP${i}`, { pin: g.pinOut, from: `NOT ~OP${i}` }, nOpChx[i], nOpTaps[`nOP${i}`]);
	}
	for (const [name, chy] of Object.entries(RAIL_CHY)) {
		b.label(806, chy + 3, name, "alu-rail-tag");
	}

	// Logic unit
	for (let i = 0; i < 4; i++) {
		const y = LOGIC_ROW_Y[i];
		const an = `A${i}`;
		const bn = `B${i}`;
		const gAnd = b.gate("AND", 1130, y, [an, bn, "E_AND"], `lAND${i}`, "logic", `AND${i}`);
		const gOr = b.gate("OR", 1220, y, [an, bn], `or${i}`, "logic", `OR${i}`);
		const gXor = b.gate("XOR", 1310, y, [an, bn], `xr${i}`, "logic", `XOR${i}`);
		const gEnO = b.gate("AND", 1400, y, [`or${i}`, "E_OR"], `lOR${i}`, "logic", "");
		const gEnX = b.gate("AND", 1470, y, [`xr${i}`, "E_XOR"], `lXOR${i}`, "logic", "");
		const o1 = b.gate("OR", 1550, y, [`lAND${i}`, `lOR${i}`], `lo1_${i}`, "logic", "or");
		b.gate("OR", 1620, y, [`lo1_${i}`, `lXOR${i}`], `L${i}`, "logic", "L");

		b.vtap(an, { pin: port[an], from: "input bit" }, RAIL_X.A[i], [
			{ pin: gAnd.pinsIn[0], lane: y + 22, upX: 1120 },
			{ pin: gOr.pinsIn[0], lane: y + 22, upX: 1190 },
			{ pin: gXor.pinsIn[0], lane: y + 22, upX: 1260 },
		]);
		b.vtap(bn, { pin: port[bn], from: "input bit" }, RAIL_X.B[i], [
			{ pin: gAnd.pinsIn[1], lane: y + 28, upX: 1126 },
			{ pin: gOr.pinsIn[1], lane: y + 28, upX: 1196 },
			{ pin: gXor.pinsIn[1], lane: y + 28, upX: 1266 },
		]);
		b.raw(`or${i}`, [
			`M${gOr.pinOut.x} ${y} H1260`, `M1260 ${y} V${y + 20}`, `M1260 ${y + 20} H1394`,
			`M1394 ${y + 20} V${y - 7}`, `M1394 ${y - 7} H1400`,
		], [], "data", "OR gate");
		b.raw(`xr${i}`, [
			`M${gXor.pinOut.x} ${y} H1360`, `M1360 ${y} V${y + 26}`, `M1360 ${y + 26} H1464`,
			`M1464 ${y + 26} V${y - 7}`, `M1464 ${y - 7} H1470`,
		], [], "data", "XOR gate");
		b.raw(`lOR${i}`, [
			`M${gEnO.pinOut.x} ${y} H1440`, `M1440 ${y} V${y + 32}`, `M1440 ${y + 32} H1544`,
			`M1544 ${y + 32} V${y + 7}`, `M1544 ${y + 7} H1550`,
		], [], "data", "enable gate");
		b.raw(`lXOR${i}`, [
			`M${gEnX.pinOut.x} ${y} H1510`, `M1510 ${y} V${y + 38}`, `M1510 ${y + 38} H1594`,
			`M1594 ${y + 38} V${y + 7}`, `M1594 ${y + 7} H1600`,
		], [], "data", "enable gate");
		b.raw(`lAND${i}`, [
			`M${gAnd.pinOut.x} ${y} H1167`, `M1167 ${y} V${y - 22}`, `M1167 ${y - 22} H1544`,
			`M1544 ${y - 22} V${y - 7}`, `M1544 ${y - 7} H1550`,
		], [], "data", "AND gate");
		b.raw(`lo1_${i}`, [`M${o1.pinOut.x} ${y} H1590`, `M1590 ${y} V${y - 7}`, `M1590 ${y - 7} H1600`], [], "data", "OR gate");

		b.htap("E_AND", { pin: b.gates.find((g) => g.out === "E_AND")!.pinOut, from: "decoder" }, RAIL_CHY.AND, [
			{ pin: gAnd.pinsIn[2], dx: 1104 },
		]);
		b.htap("E_OR", { pin: b.gates.find((g) => g.out === "E_OR")!.pinOut, from: "decoder" }, RAIL_CHY.OR, [
			{ pin: gEnO.pinsIn[1], dx: 1394 },
		]);
		b.htap("E_XOR", { pin: b.gates.find((g) => g.out === "E_XOR")!.pinOut, from: "decoder" }, RAIL_CHY.XOR, [
			{ pin: gEnX.pinsIn[1], dx: 1464 },
		]);
	}

	// Adder / Subtractor
	const gSctl = b.gate("OR", 1050, ADD_FLAG_Y, ["E_SUB", "E_SLT"], "SUBSEL", "adder", "SUB|SLT");
	for (let i = 0; i < 4; i++) {
		const y = ADD_SLICE_Y[i];
		const cin = i === 0 ? "SUBSEL" : `carry${i}`;
		const gBx = b.gate("XOR", 1150, y, [`B${i}`, "SUBSEL"], `bx${i}`, "adder", "B^S");
		const gX1 = b.gate("XOR", 1250, y, [`A${i}`, `bx${i}`], `x1_${i}`, "adder", "partial sum");
		const gSum = b.gate("XOR", 1350, y, [`x1_${i}`, cin], `S${i}`, "adder", "sum bit");
		const gC1 = b.gate("AND", 1250, y + 46, [`A${i}`, `bx${i}`], `c1_${i}`, "adder", "");
		const gC2 = b.gate("AND", 1350, y + 46, [`x1_${i}`, cin], `c2_${i}`, "adder", "");
		b.gate("OR", 1450, y + 46, [`c1_${i}`, `c2_${i}`], `carry${i + 1}`, "adder", "carry out");

		b.vtap(`bx${i}`, { pin: gBx.pinOut, from: "XOR B^S" }, 1200, [{ pin: gX1.pinsIn[1] }, { pin: gC1.pinsIn[1] }]);
		b.vtap(`x1_${i}`, { pin: gX1.pinOut, from: "XOR partial sum" }, 1300, [{ pin: gSum.pinsIn[0] }, { pin: gC2.pinsIn[0] }]);
		b.vtap(`A${i}`, { pin: port[`A${i}`], from: "input bit" }, RAIL_X.A[i], [
			{ pin: gX1.pinsIn[0], lane: y - 22, upX: 1244 },
			{ pin: gC1.pinsIn[0], lane: y - 22, upX: 1244 },
		]);
		b.vtap(`B${i}`, { pin: port[`B${i}`], from: "input bit" }, RAIL_X.B[i], [{ pin: gBx.pinsIn[0] }]);
		b.vtap("SUBSEL", { pin: gSctl.pinOut, from: "SUB or SLT" }, 1118, [{ pin: gBx.pinsIn[1] }]);
		if (i === 0) {
			b.raw("SUBSEL", [
				`M1118 1513 H1344`, `M1344 1513 V1457`, `M1344 1457 H1352`,
				`M1118 1513 H1340`, `M1340 1513 V1503`, `M1340 1503 H1352`,
			], [], "control", "SUB or SLT");
		}
		if (i > 0) {
			const prevCo = b.gates.find((g) => g.out === `carry${i}`) as GateModel;
			b.vtap(`carry${i}`, { pin: prevCo.pinOut, from: "carry OR" }, 1640, [
				{ pin: gSum.pinsIn[1] },
				{ pin: gC2.pinsIn[1], lane: y + 64, upX: 1340 },
			]);
		}
		b.raw(`c1_${i}`, [
			`M${gC1.pinOut.x} ${y + 46} H1290`, `M1290 ${y + 46} V${y + 64}`, `M1290 ${y + 64} H1448`,
			`M1448 ${y + 64} V${y + 39}`, `M1448 ${y + 39} H1454`,
		], [], "data", "AND carry");
		b.raw(`c2_${i}`, [`M${gC2.pinOut.x} ${y + 46} H1448`, `M1448 ${y + 46} V${y + 53}`, `M1448 ${y + 53} H1454`], [], "data", "AND carry");
		if (i < 3) {
			b.vtap(`S${i}`, { pin: gSum.pinOut, from: "sum bit" }, CORRIDOR.SUM[i], [
				{ pin: { x: 2280, y: SEL_ROW_Y[i] - 7 }, lane: SEL_ROW_Y[i] - 26, upX: 2274 },
			]);
		}
	}

	const yF = ADD_FLAG_Y;
	const gSumen = b.gate("OR", 1150, yF, ["E_ADD", "E_SUB"], "SUMEN", "adder", "ADD or SUB");
	const gOf = b.gate("XOR", 1250, yF, ["carry3", "carry4"], "OF", "adder", "ovf = c3^c4");
	b.gate("XOR", 1350, yF, ["S3", "OF"], "slt", "adder", "SLT bit");
	const co3 = b.gates.find((g) => g.out === "carry4") as GateModel;
	const sum3 = b.gates.find((g) => g.out === "S3") as GateModel;
	b.raw("carry4", [
		`M${co3.pinOut.x} ${co3.pinOut.y} H1652`, `M1652 ${co3.pinOut.y} V1830`,
		`M1652 1830 H1246`, `M1246 1830 V${yF + 7}`, `M1246 ${yF + 7} H1252`,
		`M1652 1830 H2926`, `M2926 1830 V1770`,
	], [{ x: 1652, y: 1830 }], "data", "carry out of bit 3");
	b.vtap("carry3", { pin: (b.gates.find((g) => g.out === "carry3") as GateModel).pinOut, from: "carry OR" }, 1640, [
		{ pin: gOf.pinsIn[0], lane: 1820, upX: 1246 },
	]);
	b.raw("S3", [
		`M${sum3.pinOut.x} ${sum3.pinOut.y} H1420`, `M1420 ${sum3.pinOut.y} V1780`,
		`M1420 1780 H1344`, `M1344 1780 V${yF - 7}`, `M1344 ${yF - 7} H1352`,
	], [], "data", "sum bit 3");
	b.vtap("S3", { pin: sum3.pinOut, from: "sum bit 3" }, CORRIDOR.SUM[3], [
		{ pin: { x: 2280, y: SEL_ROW_Y[3] - 7 }, lane: SEL_ROW_Y[3] - 26, upX: 2274 },
	]);
	b.raw("OF", [
		`M${gOf.pinOut.x} ${yF} H1300`, `M1300 ${yF} V1836`,
		`M1300 1836 H1344`, `M1344 1836 V${yF + 7}`, `M1344 ${yF + 7} H1352`,
		`M1300 1836 H2900`, `M2900 1836 V1820`, `M2900 1820 H2926`,
	], [], "data", "overflow XOR");
	b.vtap("slt", { pin: (b.gates.find((g) => g.out === "slt") as GateModel).pinOut, from: "SLT XOR" }, CORRIDOR.slt, [
		{ pin: { x: 2440, y: SEL_ROW_Y[0] - 7 }, lane: SEL_ROW_Y[0] - 38, upX: 2434 },
	]);
	b.vtap("SUMEN", { pin: gSumen.pinOut, from: "ADD|SUB OR" }, CORRIDOR.sumen, SEL_ROW_Y.map((y) => ({ pin: { x: 2280, y: y + 7 } })), "control");
	b.htap("E_ADD", { pin: (b.gates.find((g) => g.out === "E_ADD") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.ADD, [{ pin: gSumen.pinsIn[0], dx: 1140 }]);
	b.htap("E_SUB", { pin: (b.gates.find((g) => g.out === "E_SUB") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.SUB, [
		{ pin: gSctl.pinsIn[0], dx: 1042 },
		{ pin: gSumen.pinsIn[1], dx: 1144 },
	]);
	b.htap("E_SLT", { pin: (b.gates.find((g) => g.out === "E_SLT") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.SLT, [{ pin: gSctl.pinsIn[1], dx: 1048 }]);
	b.lamp("carry", "carry4", "CARRY", LAMP_X, 1770, 13);
	b.lamp("ovf", "OF", "OVF", LAMP_X, 1820, 13);

	// Shifter
	b.gate("NOT", 1108, 1908, ["B0"], "nB0", "shifter", "~B0");
	b.gate("NOT", 1108, 1932, ["B1"], "nB1", "shifter", "~B1");
	b.gate("NOT", 1108, 1956, ["E_SLL"], "nDIR", "shifter", "~dir");
	const gndTaps: { pin: Pin }[] = [];
	for (let stage = 1; stage <= 2; stage++) {
		const X = stage === 1 ? SHIFT1_X : SHIFT2_X;
		const inNet = (i: number) => (stage === 1 ? `A${i}` : `T1_${i}`);
		for (let i = 0; i < 4; i++) {
			const y = SHIFT_ROW_Y[i];
			const offL = stage === 1 ? 1 : 2;
			const tapL = i - offL;
			const tapR = i + offL;
			const gAt = b.gate("AND", X.tap, y - 27, [tapL >= 0 ? inNet(tapL) : "gnd", "E_SLL"], `aT${stage}_${i}`, "shifter", "");
			const gAp = b.gate("AND", X.tap, y + 1, [tapR <= 3 ? inNet(tapR) : "gnd", "nDIR"], `aP${stage}_${i}`, "shifter", "");
			const gIor = b.gate("OR", X.or, y - 8, [`aT${stage}_${i}`, `aP${stage}_${i}`], `ior${stage}_${i}`, "shifter", "direction mux");
			const gM1 = b.gate("AND", X.mux, y, [`ior${stage}_${i}`, stage === 1 ? "B0" : "B1"], `m1${stage}_${i}`, "shifter", "shift");
			const gM0 = b.gate("AND", X.mux, y + 28, [stage === 1 ? "nB0" : "nB1", inNet(i)], `m0${stage}_${i}`, "shifter", "pass");
			b.gate("OR", X.out, y + 14, [`m1${stage}_${i}`, `m0${stage}_${i}`], stage === 1 ? `T1_${i}` : `T2_${i}`, "shifter", `stage ${stage}`);

			b.raw(`aT${stage}_${i}`, [`M${gAt.pinOut.x} ${y - 27} H${X.or - 34}`, `M${X.or - 34} ${y - 27} V${y - 15}`, `M${X.or - 34} ${y - 15} H${X.or}`], [], "data", "AND");
			b.raw(`aP${stage}_${i}`, [`M${gAp.pinOut.x} ${y + 1} H${X.or - 24}`, `M${X.or - 24} ${y + 1} V${y - 1}`, `M${X.or - 24} ${y - 1} H${X.or}`], [], "data", "AND");
			b.raw(`ior${stage}_${i}`, [`M${gIor.pinOut.x} ${y - 8} H${X.mux - 26}`, `M${X.mux - 26} ${y - 8} V${y - 7}`, `M${X.mux - 26} ${y - 7} H${X.mux}`], [], "data", "OR");
			b.raw(`m1${stage}_${i}`, [`M${gM1.pinOut.x} ${y} H${X.out - 30}`, `M${X.out - 30} ${y} V${y + 7}`, `M${X.out - 30} ${y + 7} H${X.out}`], [], "data", "AND");
			b.raw(`m0${stage}_${i}`, [`M${gM0.pinOut.x} ${y + 28} H${X.out - 30}`, `M${X.out - 30} ${y + 28} V${y + 21}`, `M${X.out - 30} ${y + 21} H${X.out}`], [], "data", "AND");

			if (stage === 1) {
				b.vtap(`A${i}`, { pin: port[`A${i}`], from: "input bit" }, RAIL_X.A[i], [{ pin: gM0.pinsIn[1] }]);
				if (i > 0) b.vtap(`A${i - 1}`, { pin: port[`A${i - 1}`], from: "input bit" }, RAIL_X.A[i - 1], [{ pin: gAt.pinsIn[0] }]);
				else gndTaps.push({ pin: gAt.pinsIn[0] });
				if (i < 3) b.vtap(`A${i + 1}`, { pin: port[`A${i + 1}`], from: "input bit" }, RAIL_X.A[i + 1], [{ pin: gAp.pinsIn[0] }]);
				else gndTaps.push({ pin: gAp.pinsIn[0] });
			} else {
				b.vtap(`T1_${i}`, { pin: (b.gates.find((g) => g.out === `T1_${i}`) as GateModel).pinOut, from: "stage 1" }, 1440 + i * 12, [{ pin: gM0.pinsIn[1] }]);
				if (i >= 2) b.vtap(`T1_${i - 2}`, { pin: (b.gates.find((g) => g.out === `T1_${i - 2}`) as GateModel).pinOut, from: "stage 1" }, 1440 + (i - 2) * 12, [{ pin: gAt.pinsIn[0] }]);
				else gndTaps.push({ pin: gAt.pinsIn[0] });
				if (i <= 1) b.vtap(`T1_${i + 2}`, { pin: (b.gates.find((g) => g.out === `T1_${i + 2}`) as GateModel).pinOut, from: "stage 1" }, 1440 + (i + 2) * 12, [{ pin: gAp.pinsIn[0] }]);
				else gndTaps.push({ pin: gAp.pinsIn[0] });
			}
		}
	}
	const gShiften = b.gate("OR", 2560, 970, ["E_SLL", "E_SRL"], "SHIFTEN", "select", "SLL|SRL");
	for (let i = 0; i < 4; i++) {
		const y = SHIFT_ROW_Y[i];
		b.vtap("B0", { pin: port.B0, from: "input bit" }, RAIL_X.B[0], [{ pin: { x: SHIFT1_X.mux, y: y + 7 }, lane: y + 44, upX: SHIFT1_X.mux - 6 }]);
		b.vtap("B1", { pin: port.B1, from: "input bit" }, RAIL_X.B[1], [{ pin: { x: SHIFT2_X.mux, y: y + 7 }, lane: y + 44, upX: SHIFT2_X.mux - 6 }]);
	}
	b.vtap("B0", { pin: port.B0, from: "input bit" }, RAIL_X.B[0], [{ pin: { x: 1108, y: 1908 } }]);
	b.vtap("B1", { pin: port.B1, from: "input bit" }, RAIL_X.B[1], [{ pin: { x: 1108, y: 1932 } }]);
	b.vtap("nB0", { pin: (b.gates.find((g) => g.out === "nB0") as GateModel).pinOut, from: "NOT ~B0" }, 1142, SHIFT_ROW_Y.map((y) => ({ pin: { x: SHIFT1_X.mux, y: y + 21 } })));
	b.vtap("nB1", { pin: (b.gates.find((g) => g.out === "nB1") as GateModel).pinOut, from: "NOT ~B1" }, 1146, SHIFT_ROW_Y.map((y) => ({ pin: { x: SHIFT2_X.mux, y: y + 21 } })));
	const nDirGate = b.gates.find((g) => g.out === "nDIR") as GateModel;
	const nDirPieces = [`M${nDirGate.pinOut.x} 1956 H1150`, `M1150 1956 V2340`, `M1150 2340 H1494`, `M1494 2340 V2008`];
	const nDirDots: Pin[] = [];
	for (const y of SHIFT_ROW_Y) {
		nDirPieces.push(`M1150 ${y + 8} H${SHIFT1_X.tap}`, `M1494 ${y + 8} H${SHIFT2_X.tap}`);
		nDirDots.push({ x: 1150, y: y + 8 }, { x: 1494, y: y + 8 });
	}
	b.raw("nDIR", nDirPieces, nDirDots, "control", "NOT ~dir");
	const sllPieces: string[] = [];
	const sllDots: Pin[] = [];
	for (let i = 0; i < 4; i++) {
		const y = SHIFT_ROW_Y[i];
		sllPieces.push(`M1104 ${y - 20} H${SHIFT1_X.tap}`, `M1104 ${y + 48} H1494`, `M1494 ${y + 48} V${y - 20}`, `M1494 ${y - 20} H${SHIFT2_X.tap}`);
		sllDots.push({ x: 1104, y: y - 20 }, { x: 1104, y: y + 48 });
	}
	b.raw("E_SLL", sllPieces, sllDots, "control", "decoder");
	b.htap("E_SLL", { pin: (b.gates.find((g) => g.out === "E_SLL") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.SLL, [
		{ pin: { x: 1108, y: 1956 }, dx: 1104 },
		{ pin: { x: 2560, y: 963 }, dx: 2554 },
	]);
	b.htap("E_SRL", { pin: (b.gates.find((g) => g.out === "E_SRL") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.SRL, [
		{ pin: gShiften.pinsIn[1], dx: 2558 },
	]);
	b.vtap("SHIFTEN", { pin: gShiften.pinOut, from: "shift enable" }, 2348, SEL_ROW_Y.map((y) => ({ pin: { x: 2360, y: y + 7 } })), "control");

	const gndPaths = ["M1006 1966 V2884"];
	for (const t of gndTaps) gndPaths.push(`M1006 ${t.pin.y} H${t.pin.x}`);
	for (let s = 1; s <= 3; s++) {
		const y = MUL_STAGE_Y[s - 1];
		const pts = [
			{ lane: y - 36, pin: { x: MUL_FA_X[0] + 2, y: y + 7 } },
			{ lane: y + 84, pin: { x: MUL_FA_X[0] + 202, y: y + 49 } },
			{ lane: y - 32, pin: { x: MUL_FA_X[3] + 102, y: y - 7 } },
		];
		for (const t of pts) {
			gndPaths.push(`M1006 ${t.lane} H${t.pin.x - 6}`, `M${t.pin.x - 6} ${t.lane} V${t.pin.y}`, `M${t.pin.x - 6} ${t.pin.y} H${t.pin.x}`);
		}
	}
	b.raw("gnd", gndPaths, [], "const", "constant 0");

	// Multiplier
	for (let i = 0; i < 4; i++) {
		const y = MUL_ARRAY_Y[i];
		const aTaps: { pin: Pin; lane: number; upX: number }[] = [];
		for (let j = 0; j < 4; j++) {
			const x = MUL_ARRAY_X[j];
			b.gate("AND", x, y, [`A${i}`, `B${j}`], `p${i}${j}`, "mul", `p${i}${j}`, {
				pins: [{ x: x + 12, y: y - 13 }, { x, y: y + 3 }],
				w: 24,
				h: 26,
			});
			aTaps.push({ pin: { x: x + 12, y: y - 13 }, lane: y - 20, upX: x + 12 });
		}
		b.vtap(`A${i}`, { pin: port[`A${i}`], from: "input bit" }, RAIL_X.A[i], aTaps);
	}
	for (let j = 0; j < 4; j++) {
		const railX = MUL_ARRAY_X[j] - 8;
		b.vtap(`B${j}`, { pin: port[`B${j}`], from: "input bit" }, RAIL_X.B[j], MUL_ARRAY_Y.map((y) => ({ pin: { x: MUL_ARRAY_X[j], y: y + 3 }, lane: 2630, upX: railX })));
	}
	const iaOf = (s: number, k: number): string => {
		if (s === 1) return k <= 3 ? `p0${k}` : "gnd";
		const col = s + k - 1;
		return col <= s + 2 ? `m${s - 1}_${col}_sum` : `m${s - 1}_${col - 1}_c`;
	};
	const iaDriverPin = (net: string): Pin => {
		if (net.startsWith("p")) return { x: MUL_ARRAY_X[Number(net[2])] + 24, y: MUL_ARRAY_Y[Number(net[1])] };
		const m = /^m(\d)_(\d)_sum$/.exec(net);
		if (m) return { x: MUL_FA_X[Number(m[2]) - Number(m[1])] + 40, y: MUL_STAGE_Y[Number(m[1]) - 1] };
		const c = /^m(\d)_(\d)_c$/.exec(net);
		if (c) return { x: MUL_FA_X[Number(c[2]) - Number(c[1])] + 290, y: MUL_STAGE_Y[Number(c[1]) - 1] + 42 };
		return { x: 1006, y: 2000 };
	};
	const iaChx = (net: string): number => {
		if (net.startsWith("p")) return net[1] === "0" ? MUL_FA_X[Number(net[2]) - 1] + 44 : RAIL_X.B[Number(net[2])];
		const m = /^m(\d)_(\d)_sum$/.exec(net);
		if (m) return MUL_FA_X[Number(m[2]) - Number(m[1])] + 48;
		const c = /^m(\d)_(\d)_c$/.exec(net);
		if (c) return MUL_FA_X[Number(c[2]) - Number(c[1])] + 300;
		return 1006;
	};
	for (let s = 1; s <= 3; s++) {
		const y = MUL_STAGE_Y[s - 1];
		for (let k = 1; k <= 4; k++) {
			const f = MUL_FA_X[k - 1];
			const col = s + k - 1;
			const ia = iaOf(s, k);
			const ib = `p${s}${k - 1}`;
			const cin = k === 1 ? "gnd" : `m${s}_${s + k - 2}_c`;
			const gX1 = b.gate("XOR", f + 100, y, [ia, ib], `m${s}_${col}_x1`, "mul", "half sum");
			const gSum = b.gate("XOR", f, y, [`m${s}_${col}_x1`, cin], `m${s}_${col}_sum`, "mul", "sum");
			const gC1 = b.gate("AND", f + 100, y + 42, [ia, ib], `m${s}_${col}_a1`, "mul", "");
			const gC2 = b.gate("AND", f + 200, y + 42, [`m${s}_${col}_x1`, cin], `m${s}_${col}_a2`, "mul", "");
			b.gate("OR", f + 256, y + 42, [`m${s}_${col}_a1`, `m${s}_${col}_a2`], `m${s}_${col}_c`, "mul", "carry");

			b.raw(`m${s}_${col}_x1`, [
				`M${gX1.pinOut.x} ${y} H${f + 70}`, `M${f + 70} ${y} V${y - 7}`, `M${f + 70} ${y - 7} H${f + 2}`,
				`M${gX1.pinOut.x} ${y} H${f + 170}`, `M${f + 170} ${y} V${y + 35}`, `M${f + 170} ${y + 35} H${f + 200}`,
			], [], "data", "XOR half sum");
			b.raw(`m${s}_${col}_a1`, [
				`M${gC1.pinOut.x} ${y + 42} H${f + 140}`, `M${f + 140} ${y + 42} V${y + 66}`, `M${f + 140} ${y + 66} H${f + 254}`,
				`M${f + 254} ${y + 66} V${y + 35}`, `M${f + 254} ${y + 35} H${f + 260}`,
			], [], "data", "AND carry");
			b.raw(`m${s}_${col}_a2`, [`M${gC2.pinOut.x} ${y + 42} H${f + 254}`, `M${f + 254} ${y + 42} V${y + 49}`, `M${f + 254} ${y + 49} H${f + 260}`], [], "data", "AND carry");

			const iaLane = y - 20 - 4 * (k - 1);
			if (ia.startsWith("p")) {
				const dx = MUL_ARRAY_X[Number(ia[2])] + 24;
				const dy = MUL_ARRAY_Y[Number(ia[1])];
				b.raw(ia, [
					`M${dx} ${dy} V${iaLane}`, `M${dx} ${iaLane} H${f + 94}`,
					`M${f + 94} ${iaLane} V${y - 7}`, `M${f + 94} ${y - 7} H${f + 102}`,
					`M${f + 94} ${iaLane} V${y + 35}`, `M${f + 94} ${y + 35} H${f + 100}`,
				], [], "data", "partial product");
			} else if (ia !== "gnd") {
				b.vtap(ia, { pin: iaDriverPin(ia), from: "previous stage" }, iaChx(ia), [
					{ pin: gX1.pinsIn[0], lane: iaLane, upX: f + 94 },
					{ pin: gC1.pinsIn[0], lane: iaLane, upX: f + 94 },
				]);
			}
			const ibLane = y + 66 + 4 * (k - 1);
			const dx = MUL_ARRAY_X[k - 1] + 24;
			const dy = MUL_ARRAY_Y[s];
			b.raw(ib, [
				`M${dx} ${dy} V${ibLane}`, `M${dx} ${ibLane} H${f + 90}`,
				`M${f + 90} ${ibLane} V${y + 7}`, `M${f + 90} ${y + 7} H${f + 102}`,
				`M${f + 90} ${ibLane} V${y + 49}`, `M${f + 90} ${y + 49} H${f + 100}`,
			], [], "data", "partial product");

			if (k === 1) {
				b.raw("gnd", [
					`M1006 ${y - 36} H${f - 4}`, `M${f - 4} ${y - 36} V${y + 7}`, `M${f - 4} ${y + 7} H${f + 2}`,
					`M1006 ${y + 84} H${f + 196}`, `M${f + 196} ${y + 84} V${y + 49}`, `M${f + 196} ${y + 49} H${f + 202}`,
				], [], "const", "constant 0");
			} else {
				const prevCo = b.gates.find((g) => g.out === `m${s}_${col - 1}_c`) as GateModel;
				b.vtap(`m${s}_${col - 1}_c`, { pin: prevCo.pinOut, from: "carry OR" }, f - 20, [
					{ pin: gSum.pinsIn[1] },
					{ pin: gC2.pinsIn[1], lane: y + 82, upX: f + 514 },
				]);
			}
		}
	}

	const p00 = b.gates.find((g) => g.out === "p00") as GateModel;
	b.raw("p00", [
		`M${p00.pinOut.x} ${p00.pinOut.y} V2410`, `M${p00.pinOut.x} 2410 H1700`, `M1700 2410 V993`,
		`M1700 993 H2188`, `M2188 993 V1013`, `M2188 1013 H2200`,
	], [], "data", "partial product (col 0)");
	const prodLane = [1346, 1352, 1358];
	for (const [net, idx] of [["m1_1_sum", 1], ["m2_2_sum", 2], ["m3_3_sum", 3]] as const) {
		const g = b.gates.find((gg) => gg.out === net) as GateModel;
		b.raw(net, [
			`M${g.pinOut.x} ${g.pinOut.y} H${g.pinOut.x + 8}`, `M${g.pinOut.x + 8} ${g.pinOut.y} V${prodLane[idx - 1]}`,
			`M${g.pinOut.x + 8} ${prodLane[idx - 1]} H2188`, `M2188 ${prodLane[idx - 1]} V${SEL_ROW_Y[idx] - 7}`,
			`M2188 ${SEL_ROW_Y[idx] - 7} H2200`,
		], [], "data", "stage sum (low product bit)");
	}
	b.raw("m3_4_sum", [`M${(b.gates.find((g) => g.out === "m3_4_sum") as GateModel).pinOut.x} ${MUL_STAGE_Y[2]} H1926`, `M1926 ${MUL_STAGE_Y[2]} V1550`, `M1926 1550 H2926`], [], "data", "stage 3 sum (high bit)");
	b.raw("m3_5_sum", [`M${(b.gates.find((g) => g.out === "m3_5_sum") as GateModel).pinOut.x} ${MUL_STAGE_Y[2]} H2246`, `M2246 ${MUL_STAGE_Y[2]} V1600`, `M2246 1600 H2926`], [], "data", "stage 3 sum (high bit)");
	b.raw("m3_6_sum", [`M${(b.gates.find((g) => g.out === "m3_6_sum") as GateModel).pinOut.x} ${MUL_STAGE_Y[2]} H2566`, `M2566 ${MUL_STAGE_Y[2]} V1650`, `M2566 1650 H2926`], [], "data", "stage 3 sum (high bit)");
	b.raw("m3_6_c", [`M${(b.gates.find((g) => g.out === "m3_6_c") as GateModel).pinOut.x} ${MUL_STAGE_Y[2] + 42} H2940`, `M2940 ${MUL_STAGE_Y[2] + 42} V1512`], [], "data", "stage 3 carry (high bit)");
	b.lamp("p7", "m3_6_c", "P7", LAMP_X, 1500, 12);
	b.lamp("p6", "m3_6_sum", "P6", LAMP_X, 1550, 12);
	b.lamp("p5", "m3_5_sum", "P5", LAMP_X, 1600, 12);
	b.lamp("p4", "m3_4_sum", "P4", LAMP_X, 1650, 12);
	b.label(2990, 1460, "product high bits", "alu-small-note", "end");

	// Result Select
	const pNet = ["p00", "m1_1_sum", "m2_2_sum", "m3_3_sum"];
	for (let i = 0; i < 4; i++) {
		const y = SEL_ROW_Y[i];
		const gP = b.gate("AND", 2200, y, [pNet[i], "E_MUL"], `selP${i}`, "select", "product");
		const gS = b.gate("AND", 2280, y, [`S${i}`, "SUMEN"], `selS${i}`, "select", "arith");
		const gT = b.gate("AND", 2360, y, [`T2_${i}`, "SHIFTEN"], `selT${i}`, "select", "shift");
		const o1 = b.gate("OR", 2520, y, [`selS${i}`, `selP${i}`], `so1_${i}`, "select", "or");
		const o2 = b.gate("OR", 2600, y, [`so1_${i}`, `selT${i}`], `so2_${i}`, "select", "or");
		if (i === 0) {
			const gL = b.gate("AND", 2440, y, ["slt", "E_SLT"], "selL0", "select", "slt");
			const o3 = b.gate("OR", 2680, y, [`so2_${i}`, "L0"], `so3_${i}`, "select", "or");
			b.gate("OR", 2760, y, [`so3_${i}`, "selL0"], "R0", "select", "or");
			b.vtap("L0", { pin: (b.gates.find((g) => g.out === "L0") as GateModel).pinOut, from: "logic unit" }, CORRIDOR.L[0], [{ pin: o3.pinsIn[1], lane: y + 44, upX: 2678 }]);
			b.raw("selL0", [`M${gL.pinOut.x} ${y} H2480`, `M2480 ${y} V${y + 38}`, `M2480 ${y + 38} H2756`, `M2756 ${y + 38} V${y + 7}`, `M2756 ${y + 7} H2764`], [], "data", "SLT gate");
		} else {
			b.gate("OR", 2680, y, [`so2_${i}`, `L${i}`], `R${i}`, "select", "or");
			b.vtap(`L${i}`, { pin: (b.gates.find((g) => g.out === `L${i}`) as GateModel).pinOut, from: "logic unit" }, CORRIDOR.L[i], [{ pin: { x: 2680, y: y + 7 }, lane: y + 44, upX: 2678 }]);
		}
		b.raw(`selS${i}`, [`M${gS.pinOut.x} ${y} H2320`, `M2320 ${y} V${y + 20}`, `M2320 ${y + 20} H2518`, `M2518 ${y + 20} V${y - 7}`, `M2518 ${y - 7} H2524`], [], "data", "enable gate");
		b.raw(`selP${i}`, [`M${gP.pinOut.x} ${y} H2240`, `M2240 ${y} V${y + 26}`, `M2240 ${y + 26} H2510`, `M2510 ${y + 26} V${y + 7}`, `M2510 ${y + 7} H2524`], [], "data", "enable gate");
		b.raw(`selT${i}`, [`M${gT.pinOut.x} ${y} H2400`, `M2400 ${y} V${y + 32}`, `M2400 ${y + 32} H2598`, `M2598 ${y + 32} V${y + 7}`, `M2598 ${y + 7} H2604`], [], "data", "enable gate");
		b.raw(`so1_${i}`, [`M${o1.pinOut.x} ${y} H2574`, `M2574 ${y} V${y - 7}`, `M2574 ${y - 7} H2604`], [], "data", "OR");
		b.raw(`so2_${i}`, [`M${o2.pinOut.x} ${y} H2654`, `M2654 ${y} V${y - 7}`, `M2654 ${y - 7} H2684`], [], "data", "OR");
		if (i === 0) {
			b.raw(`so3_${i}`, [`M${(b.gates.find((g) => g.out === "so3_0") as GateModel).pinOut.x} ${y} H2734`, `M2734 ${y} V${y - 7}`, `M2734 ${y - 7} H2764`], [], "data", "OR");
		}
		b.htap("E_MUL", { pin: (b.gates.find((g) => g.out === "E_MUL") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.MUL, [{ pin: gP.pinsIn[1], dx: 2194 }]);
		b.htap("E_SLT", { pin: (b.gates.find((g) => g.out === "E_SLT") as GateModel).pinOut, from: "decoder" }, RAIL_CHY.SLT, i === 0 ? [{ pin: (b.gates.find((g) => g.out === "selL0") as GateModel).pinsIn[1], dx: 2428 }] : []);
	}

	// Output + flags
	SEL_ROW_Y.forEach((y, i) => b.lamp(`r${i}`, `R${i}`, `R${3 - i}`, LAMP_X, y, 14));
	const z1 = b.gate("OR", 3020, 1100, ["R0", "R1"], "z1", "output", "or");
	const z2 = b.gate("OR", 3020, 1300, ["R2", "R3"], "z2", "output", "or");
	const z3 = b.gate("OR", 3080, 1200, ["z1", "z2"], "z3", "output", "or");
	b.gate("NOT", 3140, 1200, ["z3"], "ZERO", "output", "zero");
	b.raw("R0", [`M2794 1020 H${LAMP_X - 14}`, `M2794 1020 H2870`, `M2870 1020 V1093`, `M2870 1093 H3024`], [], "data", "result bit 0");
	b.raw("R1", [`M2714 1140 H${LAMP_X - 14}`, `M2714 1140 H2878`, `M2878 1140 V1107`, `M2878 1107 H3024`], [], "data", "result bit 1");
	b.raw("R2", [`M2714 1260 H${LAMP_X - 14}`, `M2714 1260 H2870`, `M2870 1260 V1293`, `M2870 1293 H3024`], [], "data", "result bit 2");
	b.raw("R3", [`M2714 1380 H${LAMP_X - 14}`, `M2714 1380 H2878`, `M2878 1380 V1307`, `M2878 1307 H3024`], [], "data", "result bit 3");
	b.raw("z1", [`M${z1.pinOut.x} 1100 H3064`, `M3064 1100 V1193`, `M3064 1193 H3084`], [], "data", "OR");
	b.raw("z2", [`M${z2.pinOut.x} 1300 H3072`, `M3072 1300 V1207`, `M3072 1207 H3084`], [], "data", "OR");
	b.raw("z3", [`M${z3.pinOut.x} 1200 H3140`], [], "data", "OR");
	b.raw("ZERO", [`M3170 1200 V1720`, `M3170 1720 H${LAMP_X + 14}`], [], "data", "zero NOR");
	b.lamp("zero", "ZERO", "ZERO", LAMP_X, 1720, 13);
	b.label(3110, 1005, "RESULT", "alu-result-head", "middle");
	b.label(3080, 1075, "output bits", "alu-small-note", "middle");
	b.label(3030, 1850, "MUL keeps low 4 bits (P7-4 on lamps)", "alu-small-note", "middle");

	b.setResultNets(["R0", "R1", "R2", "R3"]);
	b.setProductNets(P_NETS);
	cachedAlu = b.build();
	return cachedAlu;
}

/** Format a human-readable readout for the built-in 4-bit ALU. */
export function formatAluReadout(
	busValues: Record<string, number>,
	sim: SimResult,
	ops: OperationDef[],
): string {
	const a = (busValues.A ?? 0) & 15;
	const b = (busValues.B ?? 0) & 15;
	const code = (busValues.OP ?? 0) & 15;
	const op = ops.find((o) => o.code === code);
	if (!op) {
		return `op code ${bin(code)} is reserved | output = ${bin(sim.result)}`;
	}
	const signed = (v: number) => ((v & 8) !== 0 ? v - 16 : v);
	const zero = sim.nets.get("ZERO") ? 1 : 0;
	const carry = sim.nets.get("carry4") ? 1 : 0;
	const ovf = sim.nets.get("OF") ? 1 : 0;
	let main: string;
	if (op.name === "SLT") main = `SLT: ${bin(a)} < ${bin(b)} (signed ${signed(a)} < ${signed(b)}) = ${bin(sim.result)}`;
	else if (op.name === "SLL") main = `SLL: ${bin(a)} << ${b & 3} = ${bin(sim.result)}`;
	else if (op.name === "SRL") main = `SRL: ${bin(a)} >> ${b & 3} = ${bin(sim.result)}`;
	else if (op.name === "MUL") main = `MUL: ${bin(a)} x ${bin(b)} = ${bin(sim.product, 8)} (${a} x ${b} = ${sim.product}); low = ${bin(sim.result)}`;
	else {
		const sym: Record<string, string> = { ADD: "+", SUB: "-", AND: "&", OR: "|", XOR: "^" };
		main = `${op.name}: ${bin(a)} ${sym[op.name] ?? "?"} ${bin(b)} = ${bin(sim.result)} (${a} ${sym[op.name] ?? "?"} ${b} = ${sim.result})`;
	}
	return `${main} | zero=${zero} carry=${carry} ovf=${ovf}`;
}
