/**
 * Keeps the plot engine and the serialisable workspace state in step.
 *
 * Every mutation happens through this controller, so the tracked viewport stays
 * on the sampling window the engine holds for each curve, up to floating-point
 * rounding: `addToGraph` re-applies the engine's accumulated pan to a new curve,
 * and `(window - pan) + pan` is not always bit-identical to `window`. Curves
 * restored from a workspace are built with a zero engine pan, so a share link
 * reproduces the saved window exactly.
 */

import {
	DEFAULT_VIEW,
	WORKSPACE_VERSION,
	zoomView,
	type PlotColor,
	type Workspace,
	type WorkspaceView
} from './state';

/** The part of `math_engine`'s `Mathematician` this controller drives. */
export interface MathematicianLike {
	set start(value: number);
	set end(value: number);
	readonly derivative: string;
	readonly second_derivative: string;
	add_offset(xShift: number, yShift: number): void;
}

/** The part of `PlotEngine` this controller drives. */
export interface PlotEngineLike {
	addToGraph(mathematician: MathematicianLike, color?: number[] | Float32Array | null): number;
	removeFromGraph(id: number): void;
	zoom(factor: number): void;
	addOffset(xShift: number, yShift: number): void;
}

export type MathematicianFactory = (expression: string) => MathematicianLike;

/** One plotted curve plus the styling and derivative text shown in the UI. */
export interface CurveRecord {
	id: number;
	expression: string;
	color: PlotColor;
	derivative: string;
	secondDerivative: string;
}

interface Offset {
	x: number;
	y: number;
}

export class WorkspaceController {
	/** Sampling window shared by every curve on the plot. */
	view: WorkspaceView;

	/** Curves in the order the engine holds them. */
	curves: CurveRecord[] = [];

	private readonly engine: PlotEngineLike;
	private readonly createMathematician: MathematicianFactory;
	/** Offset already applied by the engine to every curve it holds. */
	private engineOffset: Offset = { x: 0, y: 0 };

	constructor(
		engine: PlotEngineLike,
		createMathematician: MathematicianFactory,
		view: WorkspaceView = DEFAULT_VIEW
	) {
		this.engine = engine;
		this.createMathematician = createMathematician;
		this.view = { ...view };
	}

	/**
	 * Samples `expression` in the current viewport and adds it as a new curve.
	 *
	 * Throws when the expression cannot be parsed; the plot is left untouched.
	 */
	addCurve(expression: string, color: PlotColor): CurveRecord {
		const trimmed = expression.trim();
		if (!trimmed) throw new Error('Wzór funkcji jest pusty.');

		const mathematician = this.buildCurve(trimmed, this.view, this.engineOffset);
		const record: CurveRecord = {
			id: 0,
			expression: trimmed,
			color: [color[0], color[1], color[2]],
			derivative: mathematician.derivative,
			secondDerivative: mathematician.second_derivative
		};

		record.id = this.engine.addToGraph(mathematician, [...record.color]);
		this.curves.push(record);
		return record;
	}

	/** Removes one curve; returns `false` when the id is unknown. */
	removeCurve(id: number): boolean {
		const index = this.curves.findIndex((curve) => curve.id === id);
		if (index < 0) return false;

		this.engine.removeFromGraph(id);
		this.curves.splice(index, 1);
		return true;
	}

	/** Removes every curve from the plot. */
	clear(): void {
		// The engine re-applies its accumulated pan to every curve it is given, so the
		// pan is undone here; otherwise a curve added after a pan would be shifted
		// twice. `add_offset_all` refuses to run on an empty graph, hence the guard.
		if (this.curves.length > 0 && (this.engineOffset.x !== 0 || this.engineOffset.y !== 0)) {
			this.engine.addOffset(-this.engineOffset.x, -this.engineOffset.y);
			this.engineOffset = { x: 0, y: 0 };
		}

		for (const curve of [...this.curves]) {
			this.removeCurve(curve.id);
		}
	}

	/** Drags the viewport; the engine shifts every curve by the same offset. */
	pan(xShift: number, yShift: number): void {
		if (!Number.isFinite(xShift) || !Number.isFinite(yShift)) return;

		if (this.curves.length > 0) {
			this.engine.addOffset(xShift, yShift);
			this.engineOffset = {
				x: this.engineOffset.x + xShift,
				y: this.engineOffset.y + yShift
			};
		}

		this.view = {
			start: this.view.start + xShift,
			end: this.view.end + xShift,
			yOffset: this.view.yOffset + yShift
		};
	}

	/** Zooms the shared viewport around its centre. */
	zoom(factor: number): void {
		const next = zoomView(this.view, factor);
		if (!next) return;

		// An empty plot has nothing to scale, but the next curve must honour the zoom.
		if (this.curves.length > 0) this.engine.zoom(factor);
		this.view = next;
	}

	/** Snapshot sent to `POST /api/workspaces`. */
	getWorkspace(): Workspace {
		return {
			version: WORKSPACE_VERSION,
			curves: this.curves.map((curve) => ({
				function: curve.expression,
				color: [curve.color[0], curve.color[1], curve.color[2]]
			})),
			view: { start: this.view.start, end: this.view.end, yOffset: this.view.yOffset }
		};
	}

	/**
	 * Replaces the plot with `workspace`.
	 *
	 * Every curve is built before the current ones are dropped, so an invalid
	 * payload cannot wipe the state already on screen.
	 */
	loadWorkspace(workspace: Workspace): void {
		const view: WorkspaceView = {
			start: workspace.view.start,
			end: workspace.view.end,
			yOffset: workspace.view.yOffset
		};
		const rebuilt = workspace.curves.map((curve) => {
			const mathematician = this.buildCurve(curve.function.trim(), view, { x: 0, y: 0 });
			const record: CurveRecord = {
				id: 0,
				expression: curve.function.trim(),
				color: [curve.color[0], curve.color[1], curve.color[2]],
				derivative: mathematician.derivative,
				secondDerivative: mathematician.second_derivative
			};
			return { mathematician, record };
		});

		this.clear();
		this.engineOffset = { x: 0, y: 0 };
		this.view = view;

		for (const { mathematician, record } of rebuilt) {
			record.id = this.engine.addToGraph(mathematician, [...record.color]);
			this.curves.push(record);
		}
	}

	/**
	 * Builds a curve that the engine will display in `view`.
	 *
	 * `addToGraph` shifts the incoming mathematician by the offset the engine
	 * already applied to the curves it holds, so the reverse shift is baked in
	 * here; the vertical part has to go through `add_offset` too, because the
	 * binding has no setter for `y_offset`.
	 */
	private buildCurve(
		expression: string,
		view: WorkspaceView,
		engineOffset: Offset
	): MathematicianLike {
		const mathematician = this.createMathematician(expression);
		mathematician.start = view.start - engineOffset.x;
		mathematician.end = view.end - engineOffset.x;

		// Sets y_offset and refreshes the sampled points in one engine call.
		mathematician.add_offset(0, view.yOffset - engineOffset.y);
		return mathematician;
	}
}
