<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import initPlot, { Mathematician, PlotEngine } from '#lib/pkg_plot/plot_engine.js';
	import plotWasmUrl from '#lib/pkg_plot/plot_engine_bg.wasm?url';
	import {
		buildShareUrl,
		isWorkspaceSlug,
		loadWorkspace,
		saveWorkspace,
		WORKSPACE_QUERY_PARAM
	} from '#lib/workspace/api.js';
	import { WorkspaceController, type CurveRecord } from '#lib/workspace/controller.js';
	import {
		DEFAULT_VIEW,
		parseHexColor,
		toHexColor,
		type Workspace,
		type WorkspaceView
	} from '#lib/workspace/state.js';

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

	let canvasEl: HTMLCanvasElement;
	let plotEngine: PlotEngine | null = null;
	let kontroler: WorkspaceController | null = null;

	let wasmGotowy = $state(false);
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

	let trybPrezentacji = $state(false);
	let blad = $state<string | null>(null);
	let ostrzezenieWykresu = $state<string | null>(null);
	let wynik = $state<WynikObliczen | null>(null);
	let ladowanie = $state(false);

	// Przestrzeń robocza: krzywe na wykresie i ich wspólny zakres
	let krzywe = $state<CurveRecord[]>([]);
	let widok = $state<WorkspaceView>({ ...DEFAULT_VIEW });
	let komunikat = $state<string | null>(null);
	let wczytywanie = $state(false);
	let dzielenieSie = $state(false);
	let linkDoUdostepnienia = $state<string | null>(null);

	// stan do obsługi przesuwania (pan) i zoomu na canvasie
	let isDragging = $state(false);
	let lastX = 0;
	let lastY = 0;

	const PAN_SPEED_X = 6.0;
	const PAN_SPEED_Y = 0.6;

	// Wykrywa samodzielną zmienną `a` (nie część słowa np. `tan` czy `abs`)
	let maParametrA = $derived(/\ba\b/.test(funkcja));

	function podstawParametrA(wzor: string, wartoscA: number): string {
		if (!/\ba\b/.test(wzor)) return wzor.trim();
		const sformatowaneA = Number.isInteger(wartoscA)
			? String(wartoscA)
			: `(${wartoscA.toFixed(2)})`;
		return wzor.replace(/\ba\b/g, sformatowaneA).trim();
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

	function opisBledu(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}

	// Bezpieczna ewaluacja prostego wyrażenia w punkcie x pod podgląd w "Point analysis"
	function ocenWyrazenieWX(wzor: string, xVal: number): number | null {
		if (!wzor.trim()) return null;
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

			const fn = new Function('x', `"use strict"; return (${expr});`) as (x: number) => number;
			const res = fn(xVal);
			return typeof res === 'number' && Number.isFinite(res) ? res : null;
		} catch {
			return null;
		}
	}

	let wartoscWPunkcie = $derived(wynik ? ocenWyrazenieWX(wynik.wzorPodstawiony, punktX) : null);
	let nachylenieWPunkcie = $derived(wynik ? ocenWyrazenieWX(wynik.pochodna, punktX) : null);

	onMount(() => {
		let removeWheelListener: (() => void) | undefined;

		async function initWasm() {
			try {
				await initPlot(plotWasmUrl);
				plotEngine = new PlotEngine('canvas');
				kontroler = new WorkspaceController(plotEngine, (wzor) => new Mathematician(wzor));
				odswiezStan();
				wasmGotowy = true;
				await wczytajLink();
			} catch (e) {
				console.error('Błąd ładowania modułów WASM:', e);
				blad = 'Nie udało się uruchomić silnika wykresu.';
			}
		}

		initWasm();

		// Nasłuch na wheel z { passive: false }, żeby e.preventDefault() blokowało przewijanie strony
		const handleWheel = (e: WheelEvent) => {
			e.preventDefault();
			const sterownik = kontroler;
			if (!sterownik) return;

			// kółko w górę (deltaY < 0) = przybliżenie, w dół = oddalenie
			const factor = e.deltaY < 0 ? 0.9 : 1.1;
			try {
				sterownik.zoom(factor);
				odswiezStan();
			} catch (err) {
				console.error('Błąd zoom:', err);
				blad = opisBledu(err);
			}
		};

		canvasEl.addEventListener('wheel', handleWheel, { passive: false });
		removeWheelListener = () => canvasEl.removeEventListener('wheel', handleWheel);

		return () => {
			removeWheelListener?.();
		};
	});

	onDestroy(() => {
		kontroler?.clear();
		kontroler = null;
		if (plotEngine) {
			try {
				plotEngine.free();
			} catch {
				// ignorujemy przy odmontowaniu
			}
			plotEngine = null;
		}
	});

	function odswiezStan() {
		if (!kontroler) return;
		krzywe = [...kontroler.curves];
		widok = { ...kontroler.view };
	}

	/**
	 * Rysuje warstwy f(x), f'(x) i f''(x) jako krzywe przestrzeni roboczej.
	 *
	 * Wykres należy do `WorkspaceController`, więc warstwy są zwykłymi krzywymi:
	 * to, co widać na płótnie, jest tym, co zapisze Share.
	 */
	function zsynchronizujWykres(
		wzorFunkcji: string,
		wzorPochodnej: string | null,
		wzorDrugiejPochodnej: string | null
	) {
		const sterownik = kontroler;
		if (!sterownik) return;

		ostrzezenieWykresu = null;
		sterownik.clear();

		const bledyKrzywych: string[] = [];
		const dodaj = (
			wzor: string,
			kolor: string,
			zapas: [number, number, number],
			etykieta: string
		) => {
			try {
				sterownik.addCurve(wzor, parseHexColor(kolor) ?? zapas);
			} catch {
				bledyKrzywych.push(etykieta);
			}
		};

		if (pokazFunkcje) {
			dodaj(wzorFunkcji, kolorFunkcji, [79, 70, 229], 'f(x)');
		}

		if (pokazPochodna && wzorPochodnej && wzorPochodnej.trim() !== '') {
			dodaj(wzorPochodnej, kolorPochodnej, [16, 185, 129], "f'(x)");
		}

		if (pokazDrugaPochodna && wzorDrugiejPochodnej && wzorDrugiejPochodnej.trim() !== '') {
			dodaj(wzorDrugiejPochodnej, kolorDrugiejPochodnej, [139, 92, 246], "f''(x)");
		}

		odswiezStan();

		if (bledyKrzywych.length) {
			ostrzezenieWykresu = `Nie udało się narysować części krzywych (${bledyKrzywych.join(', ')}) dla tego wzoru.`;
		}
	}

	/** Zastępuje wykres zawartością `przestrzen`. */
	function wczytajPrzestrzen(przestrzen: Workspace) {
		const sterownik = kontroler;
		if (!sterownik) return;
		sterownik.loadWorkspace(przestrzen);
		odswiezStan();
	}

	/** Ustawia wspólny zakres wykresu, zachowując krzywe na nim. */
	function ustawWidok(view: WorkspaceView) {
		const sterownik = kontroler;
		if (!sterownik) return;
		wczytajPrzestrzen({ ...sterownik.getWorkspace(), view: { ...view } });
	}

	function wykonajObliczeniaDlaWzorow(wzorZrodlowy: string, wzorPodstawiony: string) {
		const podgladMath = new Mathematician(wzorPodstawiony);
		let pochodna: string;
		let drugaPochodna: string;
		let miejscaZerowe: number[];
		let punktyKrytyczne: number[];
		let punktyPrzegiecia: number[];

		try {
			podgladMath.start = -10;
			podgladMath.end = 10;
			podgladMath.calc_derivatives();
			podgladMath.to_points();

			pochodna = podgladMath.derivative;
			drugaPochodna = podgladMath.second_derivative;
			miejscaZerowe = Array.from(podgladMath.roots);
			punktyKrytyczne = Array.from(podgladMath.criticals);
			punktyPrzegiecia = Array.from(podgladMath.inflections);
		} finally {
			// Instancja podglądowa nie trafia na wykres, więc zwalniamy ją tutaj.
			podgladMath.free();
		}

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
	}

	function wyslijDoObliczenia(e?: SubmitEvent) {
		e?.preventDefault();
		const czystaFunkcja = funkcja.trim();
		if (!czystaFunkcja) return;

		blad = null;
		ostrzezenieWykresu = null;
		komunikat = null;
		linkDoUdostepnienia = null;

		if (!wasmGotowy || !kontroler) {
			blad = 'Silnik jeszcze się ładuje — spróbuj za chwilę.';
			return;
		}

		ladowanie = true;
		try {
			const podstawiony = podstawParametrA(czystaFunkcja, parametrA);
			// Analiza liczy w zakresie -10..10, więc wykres wraca do widoku domyślnego.
			ustawWidok(DEFAULT_VIEW);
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
		if (!wasmGotowy || !kontroler || !funkcja.trim()) return;

		blad = null;
		try {
			const podstawiony = podstawParametrA(funkcja.trim(), parametrA);
			przeliczFunkcje(funkcja.trim(), podstawiony);
		} catch (error) {
			console.error(error);
			blad = `Nie udało się przeliczyć parametru: ${opisBledu(error)}`;
		}
	}

	function przeliczFunkcje(wzorZrodlowy: string, wzorPodstawiony: string) {
		ustawWidok(DEFAULT_VIEW);
		wykonajObliczeniaDlaWzorow(wzorZrodlowy, wzorPodstawiony);
	}

	function odswiezWarstwy() {
		if (!wynik) return;

		komunikat = null;
		linkDoUdostepnienia = null;
		try {
			zsynchronizujWykres(wynik.wzorPodstawiony, wynik.pochodna, wynik.drugaPochodna);
		} catch (error) {
			blad = `Nie udało się przerysować wykresu: ${opisBledu(error)}`;
		}
	}

	function wybierzPrzyklad(wzor: string) {
		funkcja = wzor;
		if (wasmGotowy) {
			wyslijDoObliczenia();
		}
	}

	function zoomPrzyciskiem(factor: number) {
		const sterownik = kontroler;
		if (!sterownik) return;

		try {
			sterownik.zoom(factor);
			odswiezStan();
		} catch (err) {
			console.error('Błąd zoom:', err);
			blad = opisBledu(err);
		}
	}

	function resetWidoku() {
		punktX = 1;
		parametrA = 1;
		blad = null;

		try {
			ustawWidok(DEFAULT_VIEW);
		} catch (error) {
			blad = `Nie udało się zresetować widoku: ${opisBledu(error)}`;
		}
	}

	function usunKrzywa(id: number) {
		const sterownik = kontroler;
		if (!sterownik) return;

		blad = null;
		komunikat = null;
		linkDoUdostepnienia = null;

		try {
			if (sterownik.removeCurve(id)) {
				odswiezStan();
				komunikat = 'Usunięto krzywą z wykresu.';
			}
		} catch (error) {
			blad = `Nie udało się usunąć funkcji: ${opisBledu(error)}`;
		}
	}

	async function udostepnij() {
		const sterownik = kontroler;
		blad = null;
		komunikat = null;
		linkDoUdostepnienia = null;
		if (!sterownik) return;

		if (sterownik.curves.length === 0) {
			blad = 'Najpierw narysuj funkcję na wykresie, żeby ją udostępnić.';
			return;
		}

		dzielenieSie = true;
		try {
			const slug = await saveWorkspace(sterownik.getWorkspace());
			linkDoUdostepnienia = buildShareUrl(window.location.href, slug);
			komunikat = 'Zapisano przestrzeń roboczą. Link odtworzy ten sam wykres.';
		} catch (error) {
			blad = opisBledu(error);
		} finally {
			dzielenieSie = false;
		}
	}

	async function skopiujLink() {
		if (!linkDoUdostepnienia) return;

		try {
			await navigator.clipboard.writeText(linkDoUdostepnienia);
			blad = null;
			komunikat = 'Link skopiowany do schowka.';
		} catch {
			blad = 'Nie udało się skopiować linku. Zaznacz go i skopiuj ręcznie.';
		}
	}

	async function wczytajLink() {
		const url = new URL(window.location.href);
		const slug = url.searchParams.get(WORKSPACE_QUERY_PARAM);
		if (!slug || !kontroler) return;

		if (!isWorkspaceSlug(slug)) {
			blad = 'Link do przestrzeni roboczej jest nieprawidłowy.';
			return;
		}

		wczytywanie = true;
		try {
			const przestrzen = await loadWorkspace(slug);
			wczytajPrzestrzen(przestrzen);
			// Wczytana przestrzeń nie jest wynikiem analizy jednego wzoru.
			wynik = null;
			komunikat = `Wczytano przestrzeń roboczą ${slug}.`;
		} catch (error) {
			blad = opisBledu(error);
		} finally {
			wczytywanie = false;
		}
	}

	function handlePointerDown(e: PointerEvent) {
		if (!kontroler) return;
		isDragging = true;
		lastX = e.clientX;
		lastY = e.clientY;
		canvasEl.setPointerCapture(e.pointerId);
	}

	function handlePointerMove(e: PointerEvent) {
		const sterownik = kontroler;
		if (!isDragging || !sterownik) return;

		const rect = canvasEl.getBoundingClientRect();
		const dx = -((e.clientX - lastX) / rect.width) * PAN_SPEED_X;
		const dy = -((e.clientY - lastY) / rect.height) * PAN_SPEED_Y;

		lastX = e.clientX;
		lastY = e.clientY;

		try {
			sterownik.pan(dx, dy);
			odswiezStan();
		} catch (err) {
			console.error('Błąd przesuwania:', err);
		}
	}

	function handlePointerUp(e: PointerEvent) {
		if (!isDragging) return;
		isDragging = false;
		if (canvasEl.hasPointerCapture(e.pointerId)) {
			canvasEl.releasePointerCapture(e.pointerId);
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
					{#each PRZYKLADY as p (p.wzor)}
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
		</div>

		{#if blad}
			<p class="komunikat blad" role="alert">{blad}</p>
		{/if}

		{#if ostrzezenieWykresu}
			<p class="komunikat ostrzezenie">{ostrzezenieWykresu}</p>
		{/if}

		{#if komunikat}
			<p class="komunikat info">{komunikat}</p>
		{/if}

		{#if wczytywanie}
			<p class="komunikat info">Wczytywanie przestrzeni roboczej...</p>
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
					Zakres: <strong>{formatujLiczbe(widok.start, 2)}</strong> do
					<strong>{formatujLiczbe(widok.end, 2)}</strong>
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

					<div class="suwak-x-wiersz">
						<label for="suwak-x">x</label>
						<input id="suwak-x" type="range" min="-10" max="10" step="0.1" bind:value={punktX} />
						<span class="badge-wartosc">{formatujLiczbe(punktX, 2)}</span>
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

				<section class="karta">
					<div class="karta-naglowek">
						<span class="karta-tytul">FUNKCJE NA WYKRESIE</span>
						<span class="badge-wartosc">{krzywe.length}</span>
					</div>

					{#if krzywe.length === 0}
						<p class="pusto">Brak krzywych. Analizuj wzór, aby narysować go na wykresie.</p>
					{:else}
						<ul class="lista-krzywych">
							{#each krzywe as krzywa (krzywa.id)}
								<li>
									<span class="probka" style:background={toHexColor(krzywa.color)}></span>
									<span class="wzor">{krzywa.expression}</span>
									<span class="pochodne">
										f'(x) = {krzywa.derivative}; f''(x) = {krzywa.secondDerivative}
									</span>
									<button
										type="button"
										class="secondary mala-btn usun"
										onclick={() => usunKrzywa(krzywa.id)}
									>
										Usuń
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<section class="karta share-karta">
					<div class="karta-naglowek">
						<span class="karta-tytul">SHARE</span>
					</div>

					<button
						type="button"
						class="secondary mala-btn"
						onclick={udostepnij}
						disabled={!wasmGotowy || dzielenieSie}
					>
						{dzielenieSie ? 'Zapisywanie...' : 'Zapisz i utwórz link'}
					</button>

					{#if linkDoUdostepnienia}
						<div class="share-wiersz">
							<input
								type="text"
								readonly
								value={linkDoUdostepnienia}
								aria-label="Link do przestrzeni roboczej"
							/>
							<button type="button" class="secondary mala-btn" onclick={skopiujLink}>
								Kopiuj
							</button>
						</div>
						<p class="link-podpowiedz">
							Otwarcie tego linku odtworzy zapisane krzywe i zakres wykresu.
						</p>
					{:else}
						<p class="link-podpowiedz">
							Zapisuje krzywe z wykresu i zwraca link, który je odtworzy.
						</p>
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

	.suwak-x-wiersz {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 14px;
	}

	.suwak-x-wiersz input[type='range'],
	.suwak-parametru-a input[type='range'] {
		flex: 1;
		accent-color: #4f46e5;
		cursor: pointer;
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

	.lista-krzywych {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.lista-krzywych li {
		display: flex;
		align-items: center;
		gap: 10px;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 8px 10px;
	}

	.probka {
		width: 14px;
		height: 14px;
		border-radius: 999px;
		border: 1px solid #cbd5e1;
		flex: 0 0 auto;
	}

	.lista-krzywych .wzor {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.85rem;
		font-weight: 600;
	}

	.lista-krzywych .pochodne {
		color: #64748b;
		font-size: 0.72rem;
		overflow-wrap: anywhere;
		flex: 1 1 auto;
	}

	.usun {
		flex: 0 0 auto;
		color: #b91c1c;
	}

	.pusto {
		margin: 0;
		color: #64748b;
		font-size: 0.85rem;
	}

	.share-wiersz {
		display: flex;
		gap: 8px;
		align-items: center;
		margin-top: 10px;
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

	.link-podpowiedz {
		margin: 10px 0 0;
		color: #64748b;
		font-size: 0.78rem;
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

	.info {
		background: #ecfdf5;
		color: #065f46;
		border: 1px solid #a7f3d0;
	}

	@media (max-width: 900px) {
		.uklad-glowny {
			grid-template-columns: 1fr;
		}
	}
</style>
