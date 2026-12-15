export type StanWarstwy = {
	visible: boolean;
	color: string;
};

export type StanPrzestrzeni = {
	version: number;
	expression: string;
	paramA: number;
	pointX: number;
	layers: {
		f: StanWarstwy;
		df: StanWarstwy;
		d2f: StanWarstwy;
	};
	view: {
		zoomSteps: number;
		panX: number;
		panY: number;
	};
};

export function czyMaParametrA(wzor: string): boolean {
	return /\ba\b/.test(wzor);
}

export function zbudujWzorStycznej(x0: number, y0: number, nachylenie: number): string {
	const m = Number.isFinite(nachylenie) ? nachylenie : 0;
	const safeX0 = Number.isFinite(x0) ? x0 : 0;
	const safeY0 = Number.isFinite(y0) ? y0 : 0;
	const b = safeY0 - m * safeX0;
	return `(${m.toFixed(6)}) * x + (${b.toFixed(6)})`;
}

export function podstawParametrA(wzor: string, wartoscA: number): string {
	const trimmed = wzor.trim();
	if (!czyMaParametrA(trimmed)) return trimmed;
	const safeA = Number.isFinite(wartoscA) ? wartoscA : 1;
	const sformatowaneA = Number.isInteger(safeA) ? String(safeA) : `(${safeA.toFixed(2)})`;
	return trimmed.replace(/\ba\b/g, sformatowaneA).trim();
}

export function hexToRgb255(
	hex: string,
	fallback: [number, number, number] = [0, 0, 0]
): [number, number, number] {
	const clean = hex.replace('#', '').trim();
	if (clean.length !== 6) return fallback;
	const r = Number.parseInt(clean.slice(0, 2), 16);
	const g = Number.parseInt(clean.slice(2, 4), 16);
	const b = Number.parseInt(clean.slice(4, 6), 16);
	if ([r, g, b].some((v) => Number.isNaN(v))) return fallback;
	return [r, g, b];
}

export function formatujLiczbe(wartosc: number, precyzja = 3): string {
	if (!Number.isFinite(wartosc)) return '—';
	const oczyszczona = Math.abs(wartosc) < 1e-9 ? 0 : wartosc;
	const zaokraglona = Number(oczyszczona.toFixed(precyzja));
	return Object.is(zaokraglona, -0) ? '0' : String(zaokraglona);
}

export function formatujListe(lista: number[], maxElementow = 8): string {
	if (!lista.length) return 'brak w zakresie';
	const sformatowane = Array.from(new Set(lista.map((v) => formatujLiczbe(v, 3))));
	if (sformatowane.length <= maxElementow) {
		return sformatowane.join(', ');
	}
	return `${sformatowane.slice(0, maxElementow).join(', ')} (+${sformatowane.length - maxElementow})`;
}

export function ocenWyrazenieWX(wzor: string, xVal: number): number | null {
	if (!wzor.trim() || typeof xVal !== 'number' || !Number.isFinite(xVal)) return null;
	try {
		const expr = wzor
			.replace(/\^/g, '**')
			.replace(/\bsin\(/g, 'Math.sin(')
			.replace(/\bcos\(/g, 'Math.cos(')
			.replace(/\btan\(/g, 'Math.tan(')
			.replace(/\bexp\(/g, 'Math.exp(')
			.replace(/\blog\(/g, 'Math.log(')
			.replace(/\bsqrt\(/g, 'Math.sqrt(')
			.replace(/\babs\(/g, 'Math.abs(')
			.replace(/\bpi\b/gi, 'Math.PI')
			.replace(/\be\b/g, 'Math.E');

		const fn = new globalThis.Function('x', `"use strict"; return (${expr});`) as (
			x: number
		) => number;
		const res = fn(xVal);
		return typeof res === 'number' && Number.isFinite(res) ? res : null;
	} catch {
		return null;
	}
}

export function parsujPunktX(raw: string): number | null {
	const trimmed = raw.trim();
	if (trimmed === '' || trimmed === '-' || trimmed === '+' || trimmed.endsWith('.')) {
		return null;
	}
	const parsed = Number(trimmed);
	return Number.isFinite(parsed) ? parsed : null;
}

export function zbudujStanPrzestrzeni(dane: Omit<StanPrzestrzeni, 'version'>): StanPrzestrzeni {
	return {
		version: 1,
		expression: dane.expression,
		paramA: Number.isFinite(dane.paramA) ? dane.paramA : 1,
		pointX: Number.isFinite(dane.pointX) ? dane.pointX : 0,
		layers: {
			f: { ...dane.layers.f },
			df: { ...dane.layers.df },
			d2f: { ...dane.layers.d2f }
		},
		view: {
			zoomSteps: Number.isFinite(dane.view.zoomSteps) ? Math.trunc(dane.view.zoomSteps) : 0,
			panX: Number.isFinite(dane.view.panX) ? dane.view.panX : 0,
			panY: Number.isFinite(dane.view.panY) ? dane.view.panY : 0
		}
	};
}

function normalizujWarstwe(
	warstwa: Partial<StanWarstwy> | undefined,
	domyslna: StanWarstwy
): StanWarstwy {
	const visible = typeof warstwa?.visible === 'boolean' ? warstwa.visible : domyslna.visible;
	const color =
		typeof warstwa?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(warstwa.color.trim())
			? warstwa.color.trim()
			: domyslna.color;
	return { visible, color };
}

export function normalizujStanPrzestrzeni(
	stan: Partial<StanPrzestrzeni> | null | undefined,
	domyslny: StanPrzestrzeni
): StanPrzestrzeni {
	const raw = stan ?? {};
	return {
		version: 1,
		expression: typeof raw.expression === 'string' ? raw.expression : domyslny.expression,
		paramA:
			typeof raw.paramA === 'number' && Number.isFinite(raw.paramA)
				? raw.paramA
				: domyslny.paramA,
		pointX:
			typeof raw.pointX === 'number' && Number.isFinite(raw.pointX)
				? raw.pointX
				: domyslny.pointX,
		layers: {
			f: normalizujWarstwe(raw.layers?.f, domyslny.layers.f),
			df: normalizujWarstwe(raw.layers?.df, domyslny.layers.df),
			d2f: normalizujWarstwe(raw.layers?.d2f, domyslny.layers.d2f)
		},
		view: {
			zoomSteps:
				typeof raw.view?.zoomSteps === 'number' && Number.isFinite(raw.view.zoomSteps)
					? Math.trunc(raw.view.zoomSteps)
					: 0,
			panX:
				typeof raw.view?.panX === 'number' && Number.isFinite(raw.view.panX) ? raw.view.panX : 0,
			panY:
				typeof raw.view?.panY === 'number' && Number.isFinite(raw.view.panY) ? raw.view.panY : 0
		}
	};
}