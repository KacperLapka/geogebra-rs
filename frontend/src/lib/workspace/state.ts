/**
 * Serialisable workspace state: the curves on the plot and the shared viewport.
 *
 * The plot engine stores a sampling window (`start`..`end`, `y_offset`) per
 * curve, but every curve on the plot always shares one window: pan and zoom
 * move all curves by the same amount, and a curve added later is built from the
 * current window. The workspace therefore stores that window once, next to the
 * curves, and `WorkspaceController` keeps the engine in sync with it.
 */

/** Bumped whenever the payload shape changes in a way old clients cannot read. */
export const WORKSPACE_VERSION = 1;

/** The engine stores curve ids in a `u8`, so at most 255 curves can be plotted. */
export const MAX_CURVES = 255;

/** Longest expression accepted from a share link. */
export const MAX_EXPRESSION_LENGTH = 512;

/** Mirrors the API payload cap from NFR-SECU-02. */
export const MAX_WORKSPACE_BYTES = 64 * 1024;

/** Sampling window used before the user pans or zooms. */
export const DEFAULT_VIEW: WorkspaceView = { start: -10, end: 10, yOffset: 0 };

/** Colour of the first curve; the UI lets the user pick the next ones. */
export const DEFAULT_COLOR: PlotColor = [225, 29, 72];

/** RGB channels in the 0..255 range expected by `PlotEngine.addToGraph`. */
export type PlotColor = [number, number, number];

/** Shared sampling window: x range plus the vertical pan. */
export interface WorkspaceView {
	start: number;
	end: number;
	yOffset: number;
}

export interface WorkspaceCurve {
	function: string;
	color: PlotColor;
}

/** JSON payload stored by `POST /api/workspaces` and read by the share link. */
export interface Workspace {
	version: number;
	curves: WorkspaceCurve[];
	view: WorkspaceView;
}

/**
 * Returns the viewport after applying one engine zoom step, or `null` when the
 * factor would produce an empty or inverted range.
 *
 * The arithmetic matches `math_engine`'s `Mathematician::zoom` so the tracked
 * viewport stays identical to the window the engine samples.
 */
export function zoomView(view: WorkspaceView, factor: number): WorkspaceView | null {
	if (!Number.isFinite(factor) || factor <= 0) return null;

	const center = (view.start + view.end) / 2;
	const halfWidth = ((view.end - view.start) * factor) / 2;
	const start = center - halfWidth;
	const end = center + halfWidth;

	if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return null;
	return { start, end, yOffset: view.yOffset };
}

/** Reads `#rrggbb` into RGB channels; anything else is rejected. */
export function parseHexColor(value: string): PlotColor | null {
	const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
	if (!match) return null;

	const hex = match[1];
	return [
		Number.parseInt(hex.slice(0, 2), 16),
		Number.parseInt(hex.slice(2, 4), 16),
		Number.parseInt(hex.slice(4, 6), 16)
	];
}

/** Formats RGB channels as the `#rrggbb` value `<input type="color">` expects. */
export function toHexColor(color: PlotColor): string {
	return `#${color.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

/** Validates an untrusted API response and returns a defensive copy. */
export function parseWorkspace(value: unknown): Workspace | null {
	if (!isRecord(value) || value.version !== WORKSPACE_VERSION) return null;

	const rawCurves = value.curves;
	if (!Array.isArray(rawCurves) || rawCurves.length > MAX_CURVES) return null;

	const curves: WorkspaceCurve[] = [];
	for (const rawCurve of rawCurves) {
		if (!isRecord(rawCurve)) return null;

		const expression = typeof rawCurve.function === 'string' ? rawCurve.function.trim() : '';
		if (!expression || expression.length > MAX_EXPRESSION_LENGTH) return null;

		const color = parseColor(rawCurve.color);
		if (!color) return null;

		curves.push({ function: expression, color });
	}

	const view = parseView(value.view);
	if (!view) return null;

	return { version: WORKSPACE_VERSION, curves, view };
}

function parseColor(value: unknown): PlotColor | null {
	if (!Array.isArray(value) || value.length !== 3) return null;

	const channels: number[] = [];
	for (const channel of value) {
		if (typeof channel !== 'number' || !Number.isInteger(channel) || channel < 0 || channel > 255) {
			return null;
		}
		channels.push(channel);
	}

	return [channels[0], channels[1], channels[2]];
}

function parseView(value: unknown): WorkspaceView | null {
	if (!isRecord(value)) return null;

	const { start, end, yOffset } = value;
	if (typeof start !== 'number' || !Number.isFinite(start)) return null;
	if (typeof end !== 'number' || !Number.isFinite(end)) return null;
	if (typeof yOffset !== 'number' || !Number.isFinite(yOffset)) return null;
	if (start >= end) return null;

	return { start, end, yOffset };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
