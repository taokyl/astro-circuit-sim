/** Supported combinational logic gate types */
export type GateType = "AND" | "OR" | "XOR" | "NAND" | "NOR" | "XNOR" | "NOT";

/** 2D coordinate on the schematic board */
export interface Pin {
	x: number;
	y: number;
}

/** A single logic gate instance in the schematic */
export interface GateModel {
	/** Unique gate identifier */
	id: string;
	/** Boolean gate type */
	type: GateType;
	/** Input net IDs connected to each input pin */
	ins: string[];
	/** Output net ID driven by this gate */
	out: string;
	/** Top-left X coordinate of the gate body */
	x: number;
	/** Center Y coordinate of the gate body */
	y: number;
	/** Gate width in board units */
	w: number;
	/** Gate height in board units */
	h: number;
	/** Exact board coordinates for each input pin */
	pinsIn: Pin[];
	/** Exact board coordinate for the output pin */
	pinOut: Pin;
	/** Parent sector ID for grouping/jumping */
	sector: string;
	/** Optional short label rendered below the gate */
	label: string;
	/** Topological combinational depth (1-indexed) */
	depth: number;
}

/** A named electrical net connecting a driver to one or more sinks */
export interface NetModel {
	/** Unique net identifier (e.g. "A0", "carry1", "E_ADD") */
	id: string;
	/** Visual wire style */
	style: "data" | "control" | "const";
	/** Pre-compiled SVG path `d` strings for the static schematic layout */
	paths: string[];
	/** Junction dot coordinates along the net */
	dots: Pin[];
	/** Human-readable description of the net driver, shown in tooltips/inspector */
	from: string;
	/** Topological propagation depth (0 for primary inputs/constants) */
	depth: number;
}

/** A visual module/sector bounding box on the schematic */
export interface SectorModel {
	/** Unique sector identifier */
	id: string;
	/** Display title shown in the sector tab and module jumper */
	title: string;
	/** Short subtitle rendered under the sector title */
	sub: string;
	/** Top-left X coordinate */
	x: number;
	/** Top-left Y coordinate */
	y: number;
	/** Sector width */
	w: number;
	/** Sector height */
	h: number;
	/** Optional X offset for the sector title from `x` */
	tx?: number;
	/** Optional Y offset for the sector title from `y` */
	ty?: number;
}

/** An interactive toggleable input bit switch on the schematic */
export interface InputBitModel {
	/** Bus/group name (e.g. "A", "B", "OP", or "IN") */
	bus: string;
	/** Bit index within the bus (0 = LSB) */
	i: number;
	/** Board X coordinate of the input port */
	x: number;
	/** Board Y coordinate of the input port */
	y: number;
	/** Net ID and display label (e.g. "A0") */
	label: string;
}

/** An output indicator lamp connected to a net */
export interface LampModel {
	/** Unique lamp ID */
	id: string;
	/** Net ID driving this lamp */
	net: string;
	/** Short label rendered near the lamp */
	label: string;
	/** Center X coordinate */
	x: number;
	/** Center Y coordinate */
	y: number;
	/** Circle radius */
	r: number;
}

/** Static text annotation rendered on the schematic */
export interface TextModel {
	x: number;
	y: number;
	text: string;
	cls: string;
	anchor?: "start" | "middle" | "end";
}

/** Complete serializable circuit schematic model */
export interface CircuitSchematic {
	/** Board dimensions in SVG viewBox units */
	board: { w: number; h: number };
	/** Module/sector bounding boxes */
	sectors: SectorModel[];
	/** Interactive input switches */
	inputs: InputBitModel[];
	/** Logic gates */
	gates: GateModel[];
	/** Pre-routed electrical nets */
	nets: NetModel[];
	/** Output indicator lamps */
	lamps: LampModel[];
	/** Static labels/annotations */
	labels: TextModel[];
	/** Maximum topological depth across all gates/nets */
	maxDepth: number;
	/** Optional result bit net IDs (LSB to MSB) for binary readout */
	resultNets?: string[];
	/** Optional extra output word net IDs (e.g. 8-bit multiplier product) */
	productNets?: string[];
}

/** Optional operation preset button definition (e.g. ALU opcodes) */
export interface OperationDef {
	/** Button label (e.g. "ADD") */
	name: string;
	/** 4-bit (or N-bit) opcode integer written onto the `OP` bus */
	code: number;
	/** Optional one-line explanation */
	note?: string;
}

/** Simulation output snapshot for a given input assignment */
export interface SimResult {
	/** Evaluated boolean value of every net ID */
	nets: Map<string, boolean>;
	/** Integer value of `resultNets` (if present) */
	result: number;
	/** Integer value of `productNets` (if present) */
	product: number;
}

/** Props shared by both `<Circuit />` (Full) and `<CircuitLite />` (Lite) */
export interface CircuitBaseProps {
	/**
	 * Custom circuit schematic to render.
	 * When omitted, the built-in 4-bit ALU schematic is used.
	 */
	schematic?: CircuitSchematic;
	/**
	 * Optional operation preset buttons mapped to the `OP` bus.
	 * Defaults to the 9 ALU operations when using the built-in ALU schematic.
	 */
	operations?: OperationDef[];
	/**
	 * Initial values for each input bus (e.g. `{ A: 5, B: 3, OP: 0 }`).
	 */
	initialInputs?: Record<string, number>;
	/**
	 * Initial operation name when using `operations` (e.g. `"ADD"`).
	 */
	initialOp?: string;
	/**
	 * Whether signal-flow depth animation is enabled by default.
	 * @default true
	 */
	animate?: boolean;
	/**
	 * Accessible label for the schematic SVG.
	 * @default "Interactive logic circuit schematic"
	 */
	ariaLabel?: string;
	/**
	 * Optional caption/explanation text shown below the readout.
	 */
	caption?: string;
	/**
	 * Additional CSS class(es) applied to the root `<figure>` element.
	 */
	class?: string;
}

/** Props for the lightweight `<CircuitLite />` component (fixed gate positions) */
export interface CircuitLiteProps extends CircuitBaseProps {
	/**
	 * Show the zoom/reset/random toolbar above the viewport.
	 * @default true
	 */
	showToolbar?: boolean;
}

/** Props for the full-featured `<Circuit />` component */
export interface CircuitProps extends CircuitBaseProps {
	/**
	 * Allow dragging gates to rearrange them with live wire re-routing.
	 * @default true
	 */
	movableGates?: boolean;
	/**
	 * Show the interactive minimap overlay in the bottom-right corner.
	 * @default true
	 */
	showMinimap?: boolean;
	/**
	 * Show the quick input bit toggle strip above the viewport.
	 * @default true
	 */
	showQuickBits?: boolean;
	/**
	 * Initial interaction mode (`"pan"`, `"inspect"`, or `"move"`).
	 * @default "pan"
	 */
	initialMode?: "pan" | "inspect" | "move";
}
