<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import initPlot, { PlotEngine, Mathematician, Function } from '#lib/pkg_plot/plot_engine.js';
	import plotWasmUrl from '#lib/pkg_plot/plot_engine_bg.wasm?url';

	const API_BASE = 'http://127.0.0.1:3000';

	type StanWarstwy = {
		visible: boolean;
		color: string;
	};

	type StanPrzestrzeni = {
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

	let zoomSteps = $state(0);
	let panX = $state(0);
	let panY = $state(0);

	let shareUrl = $state('');
	let zapisywanieShare = $state(false);
	let bladShare = $state<string | null>(null);

	type WynikObliczen = {
		wzorZrodlowy: string;
		wzorPodstawiony: string;
		pochodna: string;
		drugaPochodna: string;
		miejscaZerowe: number[];
		punktyKrytyczne: number[];
		punktyPrzegiecia: number[];
	};

	const PRZYKLADY = [
		{ etykieta: 'Quadratic', wzor: 'x^2' },
		{ etykieta: 'Sine wave', wzor: 'sin(x)' },
		{ etykieta: 'Cubic', wzor: 'x^3 - 3*x + 1' },
		{ etykieta: 'Exponential', wzor: 'exp(x)' }
	];

	const KOLOR_F = '#4f46e5';
	const KOLOR_DF = '#10b981';
	const KOLOR_D2F = '#8b5cf6';

	let funkcja = $state('x^2');
	let pokazFunkcje = $state(true);
	let pokazPochodna = $state(true);
	let pokazDrugaPochodna = $state(false);

	let kolorFunkcji = $state(KOLOR_F);
	let kolorPochodnej = $state(KOLOR_DF);
	let kolorDrugiejPochodnej = $state(KOLOR_D2F);

	// Dynamiczny parametr `a` (-10 .. 10), gdy we wzorze występuje zmienna `a`
	let parametrA = $state(1);

	// Analiza punktu `x` po prawej stronie
	let punktX = $state(1);

	// Zahardkodowane pole Share zgodne z makietą
	const SHARE_PLACEHOLDER = '/w/---------';
	let skopiowanoShare = $state(false);

	let trybPrezentacji = $state(false);
	let blad = $state<string | null>(null);
	let ostrzezenieWykresu = $state<string | null>(null);
	let wynik = $state<WynikObliczen | null>(null);
	let ladowanie = $state(false);
	let wasmGotowy = $state(false);

	let canvasEl: HTMLCanvasElement;
	let isDragging = $state(false);
	let lastX = 0;
	let lastY = 0;

	const PAN_SPEED_X = 6.0;
	const PAN_SPEED_Y = 0.6;

	let plotEngine: PlotEngine | null = null;
	let activeMathInstances: Function[] = [];

	// Wykrywa samodzielną zmienną `a` (nie część słowa np. `tan` czy `abs`)
	let maParametrA = $derived(/\ba\b/.test(funkcja));

	let pokazStyczna = $state(true);
	let kolorStycznej = $state('#ef4444');
	let tangentGraphId = $state<number | null>(null);
	let tangentMathInstance: Function | null = null;

	function usunStycznaZWykresu() {
		if (plotEngine && tangentGraphId !== null) {
			try {
				plotEngine.removeFromGraph(tangentGraphId);
			} catch {
				// ignorujemy, jeśli już usunięto
			}
		}
		tangentGraphId = null;

		if (tangentMathInstance) {
			try {
				tangentMathInstance.free();
			} catch {
				// ignorujemy błędy zwalniania
			}
			tangentMathInstance = null;
		}
	}

	function zbudujWzorStycznej(x0: number, y0: number, nachylenie: number): string {
		const m = Number.isFinite(nachylenie) ? nachylenie : 0;
		const b = y0 - m * x0;
		return `(${m.toFixed(6)}) * x + (${b.toFixed(6)})`;
	}

	function zsynchronizujStyczna() {
		usunStycznaZWykresu();
		if (!plotEngine || !wasmGotowy || !pokazStyczna || !wynik) return;
		if (typeof punktX !== 'number' || !Number.isFinite(punktX)) return;

		const y0 = ocenWyrazenieWX(wynik.wzorPodstawiony, punktX);
		const m = ocenWyrazenieWX(wynik.pochodna, punktX);
		if (y0 === null || m === null) return;

		try {
			const wzor = zbudujWzorStycznej(punktX, y0, m);
			const mInst = new Function(wzor);
			mInst.start = -10;
			mInst.end = 10;
			mInst.to_points();
			tangentMathInstance = mInst;
			tangentGraphId = plotEngine.addToGraph(mInst, hexToRgb255(kolorStycznej, [239, 68, 68]));
		} catch {
			// ignorujemy błędy parsera przy nietypowych wzorach
		}
	}

	function handlePunktXInput(e: Event) {
		const raw = (e.currentTarget as HTMLInputElement).value;
		if (raw.trim() === '' || raw === '-' || raw === '+' || raw.endsWith('.')) {
			return;
		}
		const parsed = Number(raw);
		if (!Number.isFinite(parsed)) return;
		punktX = parsed;
		zsynchronizujStyczna();
	}

	function handlePunktXBlur() {
		if (typeof punktX !== 'number' || !Number.isFinite(punktX)) {
			punktX = 0;
		}
		zsynchronizujStyczna();
	}

	function podstawParametrA(wzor: string, wartoscA: number): string {
		if (!/\ba\b/.test(wzor)) return wzor.trim();
		const sformatowaneA = Number.isInteger(wartoscA)
			? String(wartoscA)
			: `(${wartoscA.toFixed(2)})`;
		return wzor.replace(/\ba\b/g, sformatowaneA).trim();
	}

	function hexToRgb255(hex: string, fallback: [number, number, number]): [number, number, number] {
		const clean = hex.replace('#', '').trim();
		if (clean.length !== 6) return fallback;
		const r = Number.parseInt(clean.slice(0, 2), 16);
		const g = Number.parseInt(clean.slice(2, 4), 16);
		const b = Number.parseInt(clean.slice(4, 6), 16);
		if ([r, g, b].some((v) => Number.isNaN(v))) return fallback;
		return [r, g, b];
	}

	function formatujLiczbe(wartosc: number, precyzja = 3): string {
		if (!Number.isFinite(wartosc)) return '—';
		const oczyszczona = Math.abs(wartosc) < 1e-9 ? 0 : wartosc;
		const zaokraglona = Number(oczyszczona.toFixed(precyzja));
		return Object.is(zaokraglona, -0) ? '0' : String(zaokraglona);
	}

	function formatujListe(lista: number[], maxElementow = 8): string {
		if (!lista.length) return 'brak w zakresie';
		const sformatowane = Array.from(new Set(lista.map((v) => formatujLiczbe(v, 3))));
		if (sformatowane.length <= maxElementow) {
			return sformatowane.join(', ');
		}
		return `${sformatowane.slice(0, maxElementow).join(', ')} (+${sformatowane.length - maxElementow})`;
	}

	function zbudujStanPrzestrzeni(): StanPrzestrzeni {
		return {
			version: 1,
			expression: funkcja,
			paramA: parametrA,
			pointX: punktX,
			layers: {
				f: { visible: pokazFunkcje, color: kolorFunkcji },
				df: { visible: pokazPochodna, color: kolorPochodnej },
				d2f: { visible: pokazDrugaPochodna, color: kolorDrugiejPochodnej }
			},
			view: {
				zoomSteps,
				panX,
				panY
			}
		};
	}

	async function kliknijShare() {
		if (zapisywanieShare) return;
		bladShare = null;
		zapisywanieShare = true;

		try {
			const res = await fetch(`${API_BASE}/api/workspaces`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(zbudujStanPrzestrzeni())
			});

			if (!res.ok) {
				throw new Error(`HTTP ${res.status}`);
			}

			const data = (await res.json()) as { slug?: string };
			if (!data.slug) {
				throw new Error('Brak slug w odpowiedzi API');
			}

			const url = new URL(window.location.href);
			url.searchParams.set('w', data.slug);
			shareUrl = url.toString();

			try {
				await navigator.clipboard.writeText(shareUrl);
				skopiowanoShare = true;
				setTimeout(() => {
					skopiowanoShare = false;
				}, 1500);
			} catch {
				// Schowek może być zablokowany — link i tak jest widoczny w polu input
			}
		} catch (e) {
			console.error('Błąd zapisu przestrzeni roboczej:', e);
			bladShare = 'Nie udało się wygenerować linku udostępniania.';
		} finally {
			zapisywanieShare = false;
		}
	}

	async function wczytajPrzestrzenZUrl() {
		const params = new URLSearchParams(window.location.search);
		const slug = params.get('w')?.trim();
		if (!slug || !wasmGotowy || !plotEngine) return;

		blad = null;
		try {
			const res = await fetch(`${API_BASE}/api/workspaces/${encodeURIComponent(slug)}`);
			if (!res.ok) {
				blad =
					res.status === 404
						? 'Nie znaleziono zapisanej przestrzeni roboczej dla tego linku.'
						: `Błąd odczytu przestrzeni roboczej (HTTP ${res.status}).`;
				return;
			}

			const stan = (await res.json()) as Partial<StanPrzestrzeni>;
			if (typeof stan.expression === 'string') {
				funkcja = stan.expression;
			}
			if (typeof stan.paramA === 'number' && Number.isFinite(stan.paramA)) {
				parametrA = stan.paramA;
			}
			if (typeof stan.pointX === 'number' && Number.isFinite(stan.pointX)) {
				punktX = stan.pointX;
			}
			if (stan.layers) {
				if (typeof stan.layers.f?.visible === 'boolean') pokazFunkcje = stan.layers.f.visible;
				if (typeof stan.layers.f?.color === 'string') kolorFunkcji = stan.layers.f.color;
				if (typeof stan.layers.df?.visible === 'boolean') pokazPochodna = stan.layers.df.visible;
				if (typeof stan.layers.df?.color === 'string') kolorPochodnej = stan.layers.df.color;
				if (typeof stan.layers.d2f?.visible === 'boolean')
					pokazDrugaPochodna = stan.layers.d2f.visible;
				if (typeof stan.layers.d2f?.color === 'string')
					kolorDrugiejPochodnej = stan.layers.d2f.color;
			}

			const czysta = funkcja.trim();
			if (czysta) {
				const podstawiony = podstawParametrA(czysta, parametrA);
				wykonajObliczeniaDlaWzorow(czysta, podstawiony);
			}

			zoomSteps = 0;
			panX = 0;
			panY = 0;

			if (stan.view) {
				const targetZoom =
					typeof stan.view.zoomSteps === 'number' && Number.isFinite(stan.view.zoomSteps)
						? Math.trunc(stan.view.zoomSteps)
						: 0;
				const stepFactor = targetZoom < 0 ? 0.85 : 1.15;
				for (let i = 0; i < Math.abs(targetZoom); i++) {
					plotEngine.zoom(stepFactor);
				}
				zoomSteps = targetZoom;

				const targetPanX =
					typeof stan.view.panX === 'number' && Number.isFinite(stan.view.panX)
						? stan.view.panX
						: 0;
				const targetPanY =
					typeof stan.view.panY === 'number' && Number.isFinite(stan.view.panY)
						? stan.view.panY
						: 0;
				if (targetPanX !== 0 || targetPanY !== 0) {
					plotEngine.addOffset(targetPanX, targetPanY);
				}
				panX = targetPanX;
				panY = targetPanY;
			}

			shareUrl = window.location.href;
		} catch (e) {
			console.error('Błąd odczytu przestrzeni roboczej z URL:', e);
			blad = 'Nie udało się pobrać przestrzeni roboczej z serwera.';
		}
	}

	// Bezpieczna ewaluacja prostego wyrażenia w punkcie x pod podgląd w "Point analysis"
	function ocenWyrazenieWX(wzor: string, xVal: number): number | null {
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

			const fn = new globalThis.Function('x', `"use strict"; return (${expr});`) as unknown as (
				x: number
			) => number;
			const res = fn(xVal);
			return typeof res === 'number' && Number.isFinite(res) ? res : null;
		} catch {
			return null;
		}
	}

	let wartoscWPunkcie = $derived(wynik ? ocenWyrazenieWX(wynik.wzorPodstawiony, punktX) : null);
	let nachylenieWPunkcie = $derived(wynik ? ocenWyrazenieWX(wynik.pochodna, punktX) : null);

	function wyczyscInstancjeMath() {
		for (const inst of activeMathInstances) {
			try {
				inst.free();
			} catch {
				// ignorujemy błędy zwalniania
			}
		}
		activeMathInstances = [];
	}

	function wyczyscWykres() {
		if (!plotEngine) return;
		for (const item of plotEngine.listFunctions()) {
			plotEngine.removeFromGraph(item.id);
		}
		wyczyscInstancjeMath();
		usunStycznaZWykresu();
	}

	function zbudujMath(wzor: string): Function {
		const m = new Function(wzor);
		m.start = -10;
		m.end = 10;
		m.to_points();
		activeMathInstances.push(m);
		return m;
	}

	function zsynchronizujWykres(
		wzorFunkcji: string,
		wzorPochodnej: string | null,
		wzorDrugiejPochodnej: string | null
	) {
		if (!plotEngine || !wasmGotowy) return;
		ostrzezenieWykresu = null;
		wyczyscWykres();

		const bledyKrzywych: string[] = [];

		if (pokazFunkcje) {
			try {
				const mathFn = zbudujMath(wzorFunkcji);
				plotEngine.addToGraph(mathFn, hexToRgb255(kolorFunkcji, [79, 70, 229]));
			} catch {
				bledyKrzywych.push('f(x)');
			}
		}

		if (pokazPochodna && wzorPochodnej && wzorPochodnej.trim() !== '') {
			try {
				const mathDeriv = zbudujMath(wzorPochodnej);
				plotEngine.addToGraph(mathDeriv, hexToRgb255(kolorPochodnej, [16, 185, 129]));
			} catch {
				bledyKrzywych.push("f'(x)");
			}
		}

		if (pokazDrugaPochodna && wzorDrugiejPochodnej && wzorDrugiejPochodnej.trim() !== '') {
			try {
				const mathSecond = zbudujMath(wzorDrugiejPochodnej);
				plotEngine.addToGraph(mathSecond, hexToRgb255(kolorDrugiejPochodnej, [139, 92, 246]));
			} catch {
				bledyKrzywych.push("f''(x)");
			}
		}

		if (bledyKrzywych.length) {
			ostrzezenieWykresu = `Nie udało się narysować części krzywych (${bledyKrzywych.join(', ')}) dla tego wzoru.`;
		}
	}

	onMount(() => {
		let removeWheelListener: (() => void) | undefined;

		async function initWasm() {
			try {
				await initPlot(plotWasmUrl);
				plotEngine = new PlotEngine('canvas');
				wasmGotowy = true;
				await wczytajPrzestrzenZUrl();
			} catch (e) {
				console.error('Błąd ładowania modułów WASM:', e);
				blad = 'Nie udało się zainicjalizować silnika WASM.';
			}
		}

		initWasm();

		const handleWheel = (e: WheelEvent) => {
			e.preventDefault();
			if (!wasmGotowy || !plotEngine) return;

			const factor = e.deltaY < 0 ? 0.9 : 1.1;
			try {
				plotEngine.zoom(factor);
				zsynchronizujStyczna();
			} catch (err) {
				console.error('Błąd zoom:', err);
			}
		};

		canvasEl.addEventListener('wheel', handleWheel, { passive: false });
		removeWheelListener = () => canvasEl.removeEventListener('wheel', handleWheel);

		return () => {
			removeWheelListener?.();
		};
	});

	onDestroy(() => {
		wyczyscWykres();
		if (plotEngine) {
			try {
				plotEngine.free();
			} catch {
				// ignorujemy przy odmontowaniu
			}
			plotEngine = null;
		}
	});

	function handlePointerDown(e: PointerEvent) {
		if (!wasmGotowy || !plotEngine) return;
		isDragging = true;
		lastX = e.clientX;
		lastY = e.clientY;
		canvasEl.setPointerCapture(e.pointerId);
	}

	function handlePointerMove(e: PointerEvent) {
		if (!isDragging || !wasmGotowy || !plotEngine) return;

		const rect = canvasEl.getBoundingClientRect();
		const dx = -((e.clientX - lastX) / rect.width) * PAN_SPEED_X;
		const dy = -((e.clientY - lastY) / rect.height) * PAN_SPEED_Y;

		lastX = e.clientX;
		lastY = e.clientY;

		try {
			plotEngine.addOffset(dx, dy);
			zsynchronizujStyczna();
		} catch (err) {
			console.error('Błąd addOffset:', err);
		}
	}

	function handlePointerUp(e: PointerEvent) {
		if (!isDragging) return;
		isDragging = false;
		if (canvasEl.hasPointerCapture(e.pointerId)) {
			canvasEl.releasePointerCapture(e.pointerId);
		}
	}

	function wykonajObliczeniaDlaWzorow(wzorZrodlowy: string, wzorPodstawiony: string) {
		const podgladMath = new Mathematician(wzorPodstawiony);
		podgladMath.start = -10;
		podgladMath.end = 10;
		podgladMath.calc_derivatives();
		podgladMath.to_points();

		const pochodna = podgladMath.derivative;
		const drugaPochodna = podgladMath.second_derivative;
		const miejscaZerowe = Array.from(podgladMath.roots);
		const punktyKrytyczne = Array.from(podgladMath.criticals);
		const punktyPrzegiecia = Array.from(podgladMath.inflections);
		podgladMath.free();

		wynik = {
			wzorZrodlowy,
			wzorPodstawiony,
			pochodna,
			drugaPochodna,
			miejscaZerowe,
			punktyKrytyczne,
			punktyPrzegiecia
		};

		zsynchronizujWykres(wzorPodstawiony, pochodna, drugaPochodna);
		zsynchronizujStyczna();
	}

	function wyslijDoObliczenia(e?: SubmitEvent) {
		e?.preventDefault();
		const czystaFunkcja = funkcja.trim();
		if (!czystaFunkcja) return;

		blad = null;
		ostrzezenieWykresu = null;

		if (!wasmGotowy || !plotEngine) {
			blad = 'Silnik jeszcze się ładuje — spróbuj za chwilę.';
			return;
		}

		ladowanie = true;
		try {
			const podstawiony = podstawParametrA(czystaFunkcja, parametrA);
			wykonajObliczeniaDlaWzorow(czystaFunkcja, podstawiony);
		} catch (error) {
			console.error(error);
			blad =
				error instanceof Error
					? `Błąd obliczeń: ${error.message}`
					: 'Nie udało się przeliczyć wzoru. Sprawdź składnię funkcji.';
		} finally {
			ladowanie = false;
		}
	}

	function handleParametrAChange(e: Event) {
		const target = e.currentTarget as HTMLInputElement;
		parametrA = Number(target.value);
		if (!wasmGotowy || !plotEngine || !funkcja.trim()) return;

		blad = null;
		try {
			const podstawiony = podstawParametrA(funkcja.trim(), parametrA);
			wykonajObliczeniaDlaWzorow(funkcja.trim(), podstawiony);
		} catch (error) {
			console.error(error);
		}
	}

	function odswiezWarstwy() {
		if (wynik) {
			zsynchronizujWykres(wynik.wzorPodstawiony, wynik.pochodna, wynik.drugaPochodna);
			zsynchronizujStyczna();
		}
	}

	function wybierzPrzyklad(wzor: string) {
		funkcja = wzor;
		if (wasmGotowy) {
			wyslijDoObliczenia();
		}
	}

	function zoomPrzyciskiem(factor: number) {
		if (!wasmGotowy || !plotEngine) return;
		try {
			plotEngine.zoom(factor);
			zsynchronizujStyczna();
		} catch (err) {
			console.error('Błąd zoom:', err);
		}
	}

	function resetWidoku() {
		if (!wasmGotowy || !plotEngine) return;
		punktX = 1;
		parametrA = 1;
		if (wynik) {
			zsynchronizujWykres(wynik.wzorPodstawiony, wynik.pochodna, wynik.drugaPochodna);
			zsynchronizujStyczna();
		}
	}
</script>

<main class:prezentacja={trybPrezentacji}>
	{#if !trybPrezentacji}
		<header class="naglowek">
			<div>
				<p class="nadtytul">TWOJE NARZĘDZIE ANALIZY FUNKCJI</p>
				<h1>Geogebra<span class="akcent">RS</span></h1>
			</div>
			<button type="button" class="secondary" onclick={() => (trybPrezentacji = true)}>
				Tryb prezentacji
			</button>
		</header>

		<section class="karta panel-wejscia">
			<div class="wiersz-pomocy">
				<span class="status-wasm">
					<span class="kropka-status" class:aktywny={wasmGotowy}></span>
					{wasmGotowy ? 'Silnik WASM gotowy' : 'Ładowanie modułu WASM...'}
				</span>
				<span class="podpowiedz"
					>Użyj <code>x</code> jako zmiennej (opcjonalnie parametru <code>a</code>)</span
				>
			</div>

			<form class="formularz-funkcji" onsubmit={wyslijDoObliczenia}>
				<div class="pole-wzoru">
					<span class="prefiks">f(x) =</span>
					<input
						type="text"
						bind:value={funkcja}
						placeholder="x^2 albo a*x^2 + 1"
						aria-label="Wzór funkcji"
					/>
					{#if funkcja}
						<button
							type="button"
							class="wyczysc-btn"
							onclick={() => (funkcja = '')}
							aria-label="Wyczyść wzór"
						>
							×
						</button>
					{/if}
				</div>

				<button type="submit" class="primary" disabled={ladowanie || !wasmGotowy}>
					{ladowanie ? 'Analizuję...' : 'Analizuj funkcję'}
				</button>
			</form>

			{#if maParametrA}
				<div class="suwak-parametru-a">
					<div class="suwak-naglowek">
						<label for="suwak-a">
							Parametr <strong>a</strong> (zakres -10 do 10):
						</label>
						<span class="badge-wartosc">{formatujLiczbe(parametrA, 2)}</span>
					</div>
					<input
						id="suwak-a"
						type="range"
						min="-10"
						max="10"
						step="0.1"
						value={parametrA}
						oninput={handleParametrAChange}
					/>
				</div>
			{/if}

			<div class="pasek-przykladow">
				<span class="etykieta-mala">WYBIERZ PRZYKŁAD</span>
				<div class="przyciski-przykladow">
					{#each PRZYKLADY as p}
						<button
							type="button"
							class="chip"
							class:aktywny={funkcja.trim() === p.wzor}
							onclick={() => wybierzPrzyklad(p.wzor)}
						>
							{p.etykieta}
						</button>
					{/each}
				</div>
			</div>
		</section>

		<div class="pasek-warstw">
			<label class="warstwa-chip">
				<input type="checkbox" bind:checked={pokazFunkcje} onchange={odswiezWarstwy} />
				<input
					type="color"
					bind:value={kolorFunkcji}
					oninput={odswiezWarstwy}
					aria-label="Kolor f(x)"
				/>
				<span>f(x)</span>
			</label>

			<label class="warstwa-chip">
				<input type="checkbox" bind:checked={pokazPochodna} onchange={odswiezWarstwy} />
				<input
					type="color"
					bind:value={kolorPochodnej}
					oninput={odswiezWarstwy}
					aria-label="Kolor f'(x)"
				/>
				<span>f'(x)</span>
			</label>

			<label class="warstwa-chip">
				<input type="checkbox" bind:checked={pokazDrugaPochodna} onchange={odswiezWarstwy} />
				<input
					type="color"
					bind:value={kolorDrugiejPochodnej}
					oninput={odswiezWarstwy}
					aria-label="Kolor f''(x)"
				/>
				<span>f''(x)</span>
			</label>

			<label class="warstwa-chip">
				<input type="checkbox" bind:checked={pokazStyczna} onchange={zsynchronizujStyczna} />
				<input
					type="color"
					bind:value={kolorStycznej}
					oninput={zsynchronizujStyczna}
					aria-label="Kolor stycznej"
				/>
				<span>Styczna</span>
			</label>
		</div>

		{#if blad}
			<p class="komunikat blad" role="alert">{blad}</p>
		{/if}

		{#if ostrzezenieWykresu}
			<p class="komunikat ostrzezenie">{ostrzezenieWykresu}</p>
		{/if}
	{:else}
		<div class="pasek-prezentacji">
			<span class="wzor-prezentacji">
				f(x) = <code>{wynik?.wzorPodstawiony ?? funkcja}</code>
			</span>
			<button type="button" class="secondary" onclick={() => (trybPrezentacji = false)}>
				Wyjdź z prezentacji
			</button>
		</div>
	{/if}

	<div class="uklad-glowny">
		<section class="karta kolumna-wykresu">
			<div class="naglowek-wykresu">
				<span class="zakres-info">
					Zakres obliczeń: <strong>-10</strong> do <strong>10</strong>
					{#if wynik}
						· <code>{wynik.wzorPodstawiony}</code>
					{/if}
				</span>

				<div class="przyciski-widoku">
					<button
						type="button"
						class="ikona-btn"
						onclick={() => zoomPrzyciskiem(0.85)}
						title="Przybliż"
					>
						+
					</button>
					<button
						type="button"
						class="ikona-btn"
						onclick={() => zoomPrzyciskiem(1.15)}
						title="Oddal"
					>
						−
					</button>
					<button type="button" class="secondary mala-btn" onclick={resetWidoku}> Reset </button>
				</div>
			</div>

			<div class="pojemnik-na-wykres">
				<canvas
					id="canvas"
					width="640"
					height="440"
					bind:this={canvasEl}
					class:dragging={isDragging}
					onpointerdown={handlePointerDown}
					onpointermove={handlePointerMove}
					onpointerup={handlePointerUp}
					onpointercancel={handlePointerUp}
				></canvas>
			</div>
		</section>

		{#if !trybPrezentacji}
			<aside class="kolumna-boczna">
				<section class="karta">
					<div class="karta-naglowek">
						<span class="karta-tytul">POCHODNE</span>
						<span class="status-badge">{wynik ? 'OBLICZONO' : 'OCZEKUJE'}</span>
					</div>

					<div class="wzory-pochodnych">
						<div class="wzor-blok">
							<span class="etykieta-mala">PIERWSZA POCHODNA</span>
							<code>f'(x) = {wynik?.pochodna || '—'}</code>
						</div>
						<div class="wzor-blok">
							<span class="etykieta-mala">DRUGA POCHODNA</span>
							<code>f''(x) = {wynik?.drugaPochodna || '—'}</code>
						</div>
					</div>
				</section>

				<section class="karta">
					<div class="karta-naglowek">
						<span class="karta-tytul">ANALIZA PUNKTU</span>
					</div>

					<div class="input-x-wiersz">
						<label for="input-x">Punkt x₀ =</label>
						<input
							id="input-x"
							type="number"
							step="0.1"
							min="-10"
							max="10"
							value={punktX}
							oninput={handlePunktXInput}
							onblur={handlePunktXBlur}
						/>
					</div>

					<dl class="lista-cech">
						<div>
							<dt>Wartość f(x)</dt>
							<dd>{wartoscWPunkcie !== null ? formatujLiczbe(wartoscWPunkcie, 3) : '—'}</dd>
						</div>
						<div>
							<dt>Nachylenie f'(x)</dt>
							<dd>{nachylenieWPunkcie !== null ? formatujLiczbe(nachylenieWPunkcie, 3) : '—'}</dd>
						</div>
						<div>
							<dt>Miejsca zerowe</dt>
							<dd>{wynik ? formatujListe(wynik.miejscaZerowe) : '—'}</dd>
						</div>
						<div>
							<dt>Punkty krytyczne</dt>
							<dd>{wynik ? formatujListe(wynik.punktyKrytyczne) : '—'}</dd>
						</div>
						<div>
							<dt>Punkty przegięcia</dt>
							<dd>{wynik ? formatujListe(wynik.punktyPrzegiecia) : '—'}</dd>
						</div>
					</dl>
				</section>

				<section class="karta share-karta">
					<div class="karta-naglowek">
						<span class="karta-tytul">Share</span>
					</div>

					<div class="share-wiersz">
						<input
							type="text"
							readonly
							value={shareUrl || SHARE_PLACEHOLDER}
							placeholder={SHARE_PLACEHOLDER}
							aria-label="Share"
						/>
						<button
							type="button"
							class="secondary mala-btn"
							onclick={kliknijShare}
							disabled={zapisywanieShare}
						>
							{zapisywanieShare ? 'Saving...' : skopiowanoShare ? 'Copied' : 'Copy'}
						</button>
					</div>

					{#if bladShare}
						<p class="komunikat blad" style="margin-top: 8px; margin-bottom: 0;">{bladShare}</p>
					{/if}
				</section>
			</aside>
		{/if}
	</div>
</main>

<style>
	:global(body) {
		margin: 0;
		background: #f8fafc;
		color: #0f172a;
		font-family:
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			sans-serif;
	}

	main {
		max-width: 1180px;
		margin: 0 auto;
		padding: 24px 20px 40px;
	}

	main.prezentacja {
		max-width: 100%;
		padding: 12px 20px;
	}

	.naglowek,
	.pasek-prezentacji {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
		margin-bottom: 18px;
	}

	.nadtytul {
		margin: 0 0 4px;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		color: #64748b;
	}

	h1 {
		margin: 0;
		font-size: 2rem;
		letter-spacing: -0.02em;
		line-height: 1.15;
	}

	.akcent {
		color: #4f46e5;
	}

	.karta {
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		padding: 16px 18px;
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
	}

	.panel-wejscia {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-bottom: 14px;
	}

	.wiersz-pomocy {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		font-size: 0.82rem;
		color: #64748b;
	}

	.status-wasm {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-weight: 500;
	}

	.kropka-status {
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: #f59e0b;
	}

	.kropka-status.aktywny {
		background: #10b981;
	}

	.formularz-funkcji {
		display: flex;
		gap: 10px;
	}

	.pole-wzoru {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 8px;
		background: #f8fafc;
		border: 1px solid #cbd5e1;
		border-radius: 8px;
		padding: 0 10px 0 12px;
	}

	.pole-wzoru:focus-within {
		border-color: #4f46e5;
		background: #ffffff;
	}

	.prefiks {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.92rem;
		color: #64748b;
		user-select: none;
	}

	.pole-wzoru input[type='text'] {
		flex: 1;
		border: none;
		background: transparent;
		padding: 10px 4px;
		font-size: 1rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		color: #0f172a;
		outline: none;
	}

	.wyczysc-btn {
		border: none;
		background: transparent;
		color: #64748b;
		font-size: 1.2rem;
		line-height: 1;
		padding: 4px 6px;
		cursor: pointer;
	}

	button {
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.15s ease,
			border-color 0.15s ease;
	}

	button.primary {
		background: #4f46e5;
		color: #ffffff;
		border: 1px solid #4f46e5;
		padding: 10px 18px;
		white-space: nowrap;
	}

	button.primary:hover:not(:disabled) {
		background: #4338ca;
	}

	button.secondary {
		background: #ffffff;
		color: #1e293b;
		border: 1px solid #cbd5e1;
		padding: 8px 14px;
	}

	button.secondary:hover:not(:disabled) {
		background: #f1f5f9;
	}

	button:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.suwak-parametru-a {
		background: #eef2ff;
		border: 1px solid #c7d2fe;
		border-radius: 8px;
		padding: 10px 12px;
	}

	.suwak-naglowek {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.88rem;
		margin-bottom: 6px;
	}

	.suwak-parametru-a input[type='range'] {
		width: 100%;
		accent-color: #4f46e5;
		cursor: pointer;
	}

	.badge-wartosc {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.82rem;
		font-weight: 600;
		background: #eef2ff;
		color: #3730a3;
		padding: 3px 8px;
		border-radius: 6px;
	}

	.pasek-przykladow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.etykieta-mala {
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: #64748b;
	}

	.przyciski-przykladow {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.chip {
		background: #ffffff;
		color: #334155;
		border: 1px solid #cbd5e1;
		padding: 5px 10px;
		font-size: 0.8rem;
		border-radius: 7px;
	}

	.chip.aktywny {
		background: #eef2ff;
		border-color: #6366f1;
		color: #3730a3;
	}

	.pasek-warstw {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-bottom: 14px;
	}

	.warstwa-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 6px 10px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		user-select: none;
	}

	.warstwa-chip input[type='color'] {
		width: 18px;
		height: 18px;
		padding: 0;
		border: none;
		background: transparent;
		cursor: pointer;
	}

	.uklad-glowny {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(290px, 1fr);
		gap: 16px;
		align-items: start;
	}

	main.prezentacja .uklad-glowny {
		grid-template-columns: 1fr;
	}

	.naglowek-wykresu {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-bottom: 12px;
	}

	.zakres-info {
		font-size: 0.84rem;
		color: #475569;
	}

	.przyciski-widoku {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.ikona-btn {
		width: 32px;
		height: 32px;
		padding: 0;
		background: #ffffff;
		color: #1e293b;
		border: 1px solid #cbd5e1;
	}

	.mala-btn {
		padding: 6px 10px;
		font-size: 0.8rem;
	}

	.pojemnik-na-wykres {
		width: 100%;
		display: flex;
		justify-content: center;
	}

	canvas {
		width: 100%;
		max-width: 100%;
		height: auto;
		background: #ffffff;
		border: 1px solid #cbd5e1;
		border-radius: 8px;
		display: block;
		cursor: grab;
		touch-action: none;
	}

	main.prezentacja canvas {
		height: calc(100vh - 105px);
	}

	canvas.dragging {
		cursor: grabbing;
	}

	.kolumna-boczna {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.karta-naglowek {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 12px;
	}

	.karta-tytul {
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		color: #475569;
	}

	.status-badge {
		font-size: 0.7rem;
		font-weight: 700;
		color: #059669;
		background: #ecfdf5;
		padding: 2px 8px;
		border-radius: 999px;
	}

	.wzory-pochodnych {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.wzor-blok {
		display: flex;
		flex-direction: column;
		gap: 4px;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 10px 12px;
	}

	.wzor-blok code {
		font-size: 0.95rem;
		font-weight: 600;
		color: #0f172a;
	}

	.input-x-wiersz {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin-bottom: 14px;
	}

	.input-x-wiersz label {
		font-size: 0.9rem;
		font-weight: 600;
		color: #334155;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}

	.input-x-wiersz input[type='number'] {
		flex: 1;
		min-width: 0;
		padding: 7px 10px;
		font-size: 0.95rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		color: #0f172a;
		background: #f8fafc;
		border: 1px solid #cbd5e1;
		border-radius: 8px;
		outline: none;
	}

	.input-x-wiersz input[type='number']:focus {
		border-color: #4f46e5;
		background: #ffffff;
	}

	.lista-cech {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-size: 0.88rem;
	}

	.lista-cech > div {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding-bottom: 6px;
		border-bottom: 1px solid #f1f5f9;
	}

	.lista-cech > div:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	dt {
		color: #64748b;
	}

	dd {
		margin: 0;
		font-weight: 600;
		text-align: right;
		word-break: break-word;
	}

	.share-wiersz {
		display: flex;
		gap: 8px;
		align-items: center;
	}

	.share-wiersz input[type='text'] {
		flex: 1;
		min-width: 0;
		padding: 7px 10px;
		font-size: 0.82rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		color: #334155;
		background: #f8fafc;
		border: 1px solid #cbd5e1;
		border-radius: 7px;
	}

	.komunikat {
		padding: 10px 14px;
		border-radius: 8px;
		margin: 0 0 12px;
		font-size: 0.88rem;
	}

	.blad {
		background: #fef2f2;
		color: #991b1b;
		border: 1px solid #fecaca;
	}

	.ostrzezenie {
		background: #fffbeb;
		color: #92400e;
		border: 1px solid #fde68a;
	}

	@media (max-width: 900px) {
		.uklad-glowny {
			grid-template-columns: 1fr;
		}
	}
</style>