import { describe, it, expect } from 'vitest';
import {
	czyMaParametrA,
	formatujLiczbe,
	formatujListe,
	hexToRgb255,
	normalizujStanPrzestrzeni,
	ocenWyrazenieWX,
	parsujPunktX,
	podstawParametrA,
	zbudujStanPrzestrzeni,
	zbudujWzorStycznej,
	type StanPrzestrzeni
} from './plotHelpers';

const DOMYSLNY_STAN: StanPrzestrzeni = {
	version: 1,
	expression: 'x^2',
	paramA: 1,
	pointX: 1,
	layers: {
		f: { visible: true, color: '#4f46e5' },
		df: { visible: true, color: '#10b981' },
		d2f: { visible: false, color: '#8b5cf6' }
	},
	view: {
		zoomSteps: 0,
		panX: 0,
		panY: 0
	}
};

describe('czyMaParametrA', () => {
	it('wykrywa samodzielny parametr a', () => {
		expect(czyMaParametrA('a * x^2 + 1')).toBe(true);
		expect(czyMaParametrA('sin(a*x)')).toBe(true);
	});

	it('ignoruje literę a wewnątrz nazw funkcji', () => {
		expect(czyMaParametrA('tan(x) + abs(x)')).toBe(false);
		expect(czyMaParametrA('x^2 + 3')).toBe(false);
	});
});

describe('zbudujWzorStycznej', () => {
	it('buduje poprawny wzór stycznej dla skończonych wartości', () => {
		expect(zbudujWzorStycznej(1, 1, 2)).toBe('(2.000000) * x + (-1.000000)');
		expect(zbudujWzorStycznej(0, 3, -0.5)).toBe('(-0.500000) * x + (3.000000)');
	});

	it('bezpiecznie zastępuje niepoprawne liczby zerem', () => {
		expect(zbudujWzorStycznej(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN)).toBe(
			'(0.000000) * x + (0.000000)'
		);
	});
});

describe('podstawParametrA', () => {
	it('zwraca przycięty wzór bez zmian, gdy brak parametru a', () => {
		expect(podstawParametrA('  tan(x) + abs(x)  ', 5)).toBe('tan(x) + abs(x)');
	});

	it('podstawia liczbę całkowitą i ułamkową oraz obsługuje NaN', () => {
		expect(podstawParametrA('a*x^2 + a', 3)).toBe('3*x^2 + 3');
		expect(podstawParametrA('a*x', -1.25)).toBe('(-1.25)*x');
		expect(podstawParametrA('a*x', Number.NaN)).toBe('1*x');
	});
});

describe('hexToRgb255', () => {
	it('konwertuje poprawny kolor hex z # i bez #', () => {
		expect(hexToRgb255('#4f46e5')).toEqual([79, 70, 229]);
		expect(hexToRgb255('10b981')).toEqual([16, 185, 129]);
	});

	it('zwraca fallback dla błędnych wartości', () => {
		expect(hexToRgb255('#fff')).toEqual([0, 0, 0]);
		expect(hexToRgb255('#zzzzzz', [239, 68, 68])).toEqual([239, 68, 68]);
	});
});

describe('formatujLiczbe', () => {
	it('formatuje liczby z domyślną i niestandardową precyzją', () => {
		expect(formatujLiczbe(3.14159)).toBe('3.142');
		expect(formatujLiczbe(3.14159, 1)).toBe('3.1');
	});

	it('obsługuje wartości bliskie zeru, -0 oraz wartości nieskończone', () => {
		expect(formatujLiczbe(1e-12)).toBe('0');
		expect(formatujLiczbe(-0.0001, 2)).toBe('0');
		expect(formatujLiczbe(Number.NaN)).toBe('—');
		expect(formatujLiczbe(Number.POSITIVE_INFINITY)).toBe('—');
	});
});

describe('formatujListe', () => {
	it('obsługuje pustą listę', () => {
		expect(formatujListe([])).toBe('brak w zakresie');
	});

	it('usuwa duplikaty po zaokrągleniu i ucina powyżej limitu', () => {
		expect(formatujListe([1, 1.00001, -2])).toBe('1, -2');
		expect(formatujListe([1, 2, 3, 4], 2)).toBe('1, 2 (+2)');
	});
});

describe('ocenWyrazenieWX', () => {
	it('oblicza wyrażenia z funkcjami matematycznymi i stałymi', () => {
		expect(ocenWyrazenieWX('x^2 + 1', 3)).toBe(10);
		expect(ocenWyrazenieWX('sin(pi / 2) + cos(0)', 0)).toBeCloseTo(2, 10);
		expect(ocenWyrazenieWX('tan(0) + abs(-4) + sqrt(9)', 0)).toBe(7);
		expect(ocenWyrazenieWX('log(e) + exp(0)', 0)).toBeCloseTo(2, 10);
	});

	it('zwraca null dla pustego wzoru, błędnej składni lub wyniku nieliczbowego', () => {
		expect(ocenWyrazenieWX('   ', 1)).toBeNull();
		expect(ocenWyrazenieWX('x^2', Number.NaN)).toBeNull();
		expect(ocenWyrazenieWX('1 / x', 0)).toBeNull();
		expect(ocenWyrazenieWX('sqrt(x)', -1)).toBeNull();
		expect(ocenWyrazenieWX('x +* 2', 1)).toBeNull();
	});
});

describe('parsujPunktX', () => {
	it('parsuje poprawne liczby z białymi znakami', () => {
		expect(parsujPunktX(' 2.5 ')).toBe(2.5);
		expect(parsujPunktX('-3')).toBe(-3);
		expect(parsujPunktX('0')).toBe(0);
	});

	it('zwraca null dla stanów pośrednich i niepoprawnych napisów', () => {
		expect(parsujPunktX('')).toBeNull();
		expect(parsujPunktX('   ')).toBeNull();
		expect(parsujPunktX('-')).toBeNull();
		expect(parsujPunktX('+')).toBeNull();
		expect(parsujPunktX('1.')).toBeNull();
		expect(parsujPunktX('abc')).toBeNull();
		expect(parsujPunktX('Infinity')).toBeNull();
	});
});

describe('zbudujStanPrzestrzeni', () => {
	it('tworzy kopię stanu w wersji 1 z uciętym zoomSteps', () => {
		const wynik = zbudujStanPrzestrzeni({
			expression: 'sin(x)',
			paramA: 2.5,
			pointX: -1,
			layers: DOMYSLNY_STAN.layers,
			view: { zoomSteps: 3.9, panX: 1.5, panY: -0.5 }
		});

		expect(wynik).toEqual({
			version: 1,
			expression: 'sin(x)',
			paramA: 2.5,
			pointX: -1,
			layers: DOMYSLNY_STAN.layers,
			view: { zoomSteps: 3, panX: 1.5, panY: -0.5 }
		});
		expect(wynik.layers.f).not.toBe(DOMYSLNY_STAN.layers.f);
	});

	it('zastępuje wartości nieliczbowe bezpiecznymi domyślnymi', () => {
		const wynik = zbudujStanPrzestrzeni({
			expression: 'x',
			paramA: Number.NaN,
			pointX: Number.POSITIVE_INFINITY,
			layers: DOMYSLNY_STAN.layers,
			view: { zoomSteps: Number.NaN, panX: Number.NaN, panY: Number.NEGATIVE_INFINITY }
		});

		expect(wynik.paramA).toBe(1);
		expect(wynik.pointX).toBe(0);
		expect(wynik.view).toEqual({ zoomSteps: 0, panX: 0, panY: 0 });
	});
});

describe('normalizujStanPrzestrzeni', () => {
	it('zwraca stan domyślny dla null, undefined i pustego obiektu', () => {
		expect(normalizujStanPrzestrzeni(null, DOMYSLNY_STAN)).toEqual(DOMYSLNY_STAN);
		expect(normalizujStanPrzestrzeni(undefined, DOMYSLNY_STAN)).toEqual(DOMYSLNY_STAN);
		expect(normalizujStanPrzestrzeni({}, DOMYSLNY_STAN)).toEqual(DOMYSLNY_STAN);
	});

	it('przyjmuje poprawne dane z API i normalizuje zoomSteps oraz kolory', () => {
		const wynik = normalizujStanPrzestrzeni(
			{
				expression: 'a*x^3',
				paramA: -2,
				pointX: 0.5,
				layers: {
					f: { visible: false, color: ' #112233 ' },
					df: { visible: true, color: '#445566' },
					d2f: { visible: true, color: '#778899' }
				},
				view: { zoomSteps: -2.8, panX: 4, panY: -1.5 }
			},
			DOMYSLNY_STAN
		);

		expect(wynik).toEqual({
			version: 1,
			expression: 'a*x^3',
			paramA: -2,
			pointX: 0.5,
			layers: {
				f: { visible: false, color: '#112233' },
				df: { visible: true, color: '#445566' },
				d2f: { visible: true, color: '#778899' }
			},
			view: { zoomSteps: -2, panX: 4, panY: -1.5 }
		});
	});

	it('odrzuca niepoprawne kolory i wartości nieliczbowe z API', () => {
		const wynik = normalizujStanPrzestrzeni(
			{
				paramA: Number.NaN,
				pointX: Number.POSITIVE_INFINITY,
				layers: {
					f: { visible: true, color: '' },
					df: { visible: false, color: 'red' },
					d2f: { visible: true, color: '#123' }
				},
				view: { zoomSteps: Number.NaN, panX: Number.POSITIVE_INFINITY, panY: Number.NaN }
			},
			DOMYSLNY_STAN
		);

		expect(wynik.paramA).toBe(DOMYSLNY_STAN.paramA);
		expect(wynik.pointX).toBe(DOMYSLNY_STAN.pointX);
		expect(wynik.layers.f.color).toBe('#4f46e5');
		expect(wynik.layers.df.color).toBe('#10b981');
		expect(wynik.layers.d2f.color).toBe('#8b5cf6');
		expect(wynik.view).toEqual({ zoomSteps: 0, panX: 0, panY: 0 });
	});
});