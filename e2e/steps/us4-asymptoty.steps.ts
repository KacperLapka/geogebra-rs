import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';

const { Given, When, Then } = createBdd(test, { tags: '@us4' });

/**
 * Historyjka 4 — wykrywanie osobliwości, nieciągłości i asymptot.
 *
 * Kryterium akceptacji: dla funkcji wymiernej f(x) = (x^2 - 1)/(x - 2) silnik wykrywa
 * asymptotę pionową x = 2, nie łączy punktów po obu stronach nieciągłości pionową
 * kreską przez nieskończoność i nanosi asymptotę ukośną y = x + 2.
 *
 * Stan obecny: aplikacja nie udostępnia żadnej informacji o asymptotach — brak tekstu
 * w UI, brak znacznika na wykresie, brak API w silniku WASM (grep po 'asymptot' trafia
 * wyłącznie w dokumenty PRD). Dlatego scenariusz jest oznaczony @unimplemented,
 * a pierwsza asercja Then celowo nie przechodzi i nazywa brakującą zdolność.
 */

const STATUS_SILNIKA = '.status-wasm';
const POLE_WZORU = 'Wzór funkcji';
const PRZYCISK_ANALIZY = 'Analizuj funkcję';

/** Wartość plakietki karty pochodnych, gdy silnik przyjął wzór i policzył pochodne. */
const STATUS_OBLICZONO = 'OBLICZONO';

type Strona = import('@playwright/test').Page;

/** Karta pochodnych — jej plakietka rozstrzyga, czy silnik przyjął wzór. */
const kartaPochodnych = (page: Strona) => page.locator('section.karta', { hasText: 'POCHODNE' });

/** Plakietka 'OBLICZONO' / 'OCZEKUJE' w karcie pochodnych. */
const plakietkaPochodnych = (page: Strona) => kartaPochodnych(page).locator('.status-badge');

/**
 * Element ujawniający asymptotę pionową: widoczny tekst zawiera nazwę asymptoty
 * oraz równanie x = 2 (kolejność dowolna, opcjonalne odstępy wokół znaku równości).
 */
const ASYMPTOTA_PIONOWA_X_2 =
	/Asymptota pionowa[\s\S]*x\s*=\s*2(?![\d,.])|x\s*=\s*2(?![\d,.])[\s\S]*Asymptota pionowa/i;

/**
 * Element ujawniający asymptotę ukośną: widoczny tekst zawiera nazwę asymptoty
 * oraz równanie y = x + 2 (kolejność dowolna, opcjonalne odstępy).
 */
const ASYMPTOTA_UKOSNA_Y_X_PLUS_2 =
	/Asymptota ukośna[\s\S]*y\s*=\s*x\s*\+\s*2(?![\d,.])|y\s*=\s*x\s*\+\s*2(?![\d,.])[\s\S]*Asymptota ukośna/i;

/**
 * Pionowa smuga w kolorze krzywej, dłuższa niż połowa wysokości płótna, to kreska
 * łącząca punkty przez nieciągłość. Fragmenty samej funkcji (nawet strome gałęzie
 * przy asymptocie) przechodzą przez każdą kolumnę tylko w jednym miejscu, więc dają
 * znacznie krótsze ciągi pikseli.
 */
const PROG_PIONOWEJ_SMUGI = 0.5;

/** Minimalna liczba pikseli w kolorze krzywej, aby uznać, że wykres jest narysowany. */
const MIN_PIKSELI_KRZYWEJ = 200;

type PomiarSmug = {
	/** Najdłuższy ciągły pionowy odcinek pikseli w kolorze krzywej (px). */
	dlugosc: number;
	/** Kolumna z tym odcinkiem (-1, gdy brak). */
	kolumna: number;
	/** Wysokość płótna (px) — punkt odniesienia dla progu. */
	wysokosc: number;
	/** Liczba pikseli w kolorze krzywej (dowód, że wykres istnieje). */
	pikseliKrzywej: number;
};

/**
 * Wykonywane w przeglądarce przez page.evaluate — funkcja musi być samowystarczalna
 * (Playwright wysyła do strony tylko jej kod, bez otaczającego modułu).
 *
 * Piksele bierzemy ze zrzutu płótna zrobionego po stronie Node (locator.screenshot()),
 * dokładnie tak jak w Historyjce 1. Wcześniejsze rysowanie samego canvasu na pomocniczym
 * canvasie 2D (drawImage(plotno, 0, 0)) czytało backing store płótna prezentowanego przez
 * wgpu z dowolnego zadania: wynik zależał od tego, czy przeglądarka zdążyła już oddać
 * klatkę, więc pomiar mógł zobaczyć puste lub nieaktualne płótno. Zrzut elementu jest
 * zsynchronizowany z kompozycją i zawsze pokazuje to, co widzi użytkownik.
 *
 * Na otrzymanym zrzucie szukamy najdłuższego pionowego ciągu pikseli w kolorze warstwy
 * f(x). Artefakt „zbłąkanej” pionowej linii przez asymptotę ma postać niemal pełnej
 * wysokości smugi w jednej kolumnie.
 *
 * Zrzut jest zapisany w sRGB, a renderer przepuszcza liniowy kolor shadera bez konwersji,
 * więc piksele trzeba najpierw przeprowadzić przez odwrotną funkcję sRGB — inaczej kolor
 * samej krzywej wypada poza progiem tolerancji (szczegóły przy tablicy doLiniowej).
 */
async function zmierzPionoweSmugiWKolorzeKrzywej(zrzutBase64: string): Promise<PomiarSmug> {
	const dokument = (globalThis as any).document as any;

	const bajty = Uint8Array.from(atob(zrzutBase64), (znak) => znak.charCodeAt(0));
	const bitmapa = await createImageBitmap(new Blob([bajty], { type: 'image/png' }));

	const szerokosc: number = bitmapa.width;
	const wysokosc: number = bitmapa.height;

	const powierzchnia = new OffscreenCanvas(szerokosc, wysokosc);
	const kontekst = powierzchnia.getContext('2d');
	if (!kontekst) {
		bitmapa.close();
		throw new Error('Nie udało się odczytać pikseli wykresu — brak kontekstu 2D.');
	}
	kontekst.drawImage(bitmapa, 0, 0);
	const dane: Uint8ClampedArray = kontekst.getImageData(0, 0, szerokosc, wysokosc).data;
	bitmapa.close();

	// Kolor warstwy f(x) czytamy z pola koloru w pasku warstw (domyślnie #4f46e5).
	// To kolor w postaci liniowej — taki sam, jaki shader dostaje w 0..1 — a nie taki,
	// jaki ląduje w pikselach zrzutu (patrz odwrotna funkcja sRGB poniżej).
	const poleKoloru = dokument.querySelector('input[aria-label="Kolor f(x)"]') as any;
	const kolorHex: string = String((poleKoloru && poleKoloru.value) || '#4f46e5').replace('#', '');
	const czerwony = Number.parseInt(kolorHex.slice(0, 2), 16) || 0;
	const zielony = Number.parseInt(kolorHex.slice(2, 4), 16) || 0;
	const niebieski = Number.parseInt(kolorHex.slice(4, 6), 16) || 0;

	// Płótno jest celem sRGB, a shader przepuszcza kolor liniowy bez konwersji, więc
	// kolor #4f46e5 trafia do zrzutu jako rgb(151, 143, 243) — 159 jednostek od barwy
	// z pola koloru i poza progiem 150. Porównanie surowych bajtów uznałoby więc
	// narysowaną krzywą za brak wykresu. Odwracamy funkcję sRGB na każdym kanale
	// (tablica 256 wpisów), żeby piksele i kolor warstwy spotkały się w tej samej,
	// liniowej przestrzeni: rgb(151, 143, 243) wraca wtedy dokładnie do (79, 70, 229).
	const doLiniowej = new Uint8Array(256);
	for (let kanal = 0; kanal < 256; kanal += 1) {
		const s = kanal / 255;
		const liniowa = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
		doLiniowej[kanal] = Math.round(liniowa * 255);
	}

	// Piksele tła, osi i siatki leżą daleko od koloru krzywej; próg 150 (suma różnic
	// kanałów w przestrzeni liniowej) obejmuje rdzeń kreski (odległość ~0), a odrzuca
	// tło (~387), siatkę (~208) i warstwę f'(x) (~276).
	const PROG_KOLORU = 150;
	const jestKrzywa = (indeks: number): boolean =>
		Math.abs(doLiniowej[dane[indeks]] - czerwony) +
			Math.abs(doLiniowej[dane[indeks + 1]] - zielony) +
			Math.abs(doLiniowej[dane[indeks + 2]] - niebieski) <
		PROG_KOLORU;

	let najdluzsza = 0;
	let kolumna = -1;
	let pikseliKrzywej = 0;

	for (let x = 0; x < szerokosc; x += 1) {
		let dlugosc = 0;
		for (let y = 0; y < wysokosc; y += 1) {
			const indeks = (y * szerokosc + x) * 4;
			if (jestKrzywa(indeks)) {
				pikseliKrzywej += 1;
				dlugosc += 1;
				if (dlugosc > najdluzsza) {
					najdluzsza = dlugosc;
					kolumna = x;
				}
			} else {
				dlugosc = 0;
			}
		}
	}

	return { dlugosc: najdluzsza, kolumna, wysokosc, pikseliKrzywej };
}

Given(
	'użytkownik analizuje funkcję wymierną {string}',
	async ({ page }, wzor: string) => {
		await page.goto('/');

		// Silnik WASM ładuje się asynchronicznie — bez gotowości nie da się analizować wzoru.
		await expect(page.locator(STATUS_SILNIKA)).toHaveText(/Silnik WASM gotowy/);

		const poleWzoru = page.getByLabel(POLE_WZORU);
		await expect(poleWzoru).toBeVisible();
		await poleWzoru.fill(wzor);
		await expect(poleWzoru).toHaveValue(wzor);

		const przyciskAnalizy = page.getByRole('button', { name: PRZYCISK_ANALIZY });
		await expect(przyciskAnalizy).toBeEnabled();
		await przyciskAnalizy.click();

		// Samo 'toBeEnabled()' po kliknięciu nic nie wnosi: flaga ładowania zmienia się
		// synchronicznie w tym samym zadaniu, więc przycisk jest z powrotem aktywny
		// niezależnie od tego, czy silnik przyjął wzór, czy go odrzucił. Taka asercja
		// przepuszczała odrzucony wzór i przypisywała późniejszy brak asymptoty
		// niezaimplementowanej funkcji. Dopiero plakietka karty pochodnych dowodzi
		// przyjęcia wzoru ('OBLICZONO' zamiast 'OCZEKUJE'), a brak alertu — braku
		// komunikatu o błędzie parsowania.
		await expect(
			plakietkaPochodnych(page),
			`Silnik nie przyjął wzoru ${wzor} — karta pochodnych nie pokazuje '${STATUS_OBLICZONO}', ` +
				'więc brak asymptoty nie byłby brakiem funkcji, a błędem parsowania.'
		).toHaveText(STATUS_OBLICZONO);
		await expect(
			page.getByRole('alert'),
			`Analiza wzoru ${wzor} zwróciła komunikat błędu — scenariusz ma sprawdzać asymptoty, ` +
				'a nie odrzucenie wzoru przez silnik.'
		).toHaveCount(0);
	}
);

Then('interfejs podaje asymptotę pionową x = 2', async ({ page }) => {
	const asymptotaPionowa = page.getByText(ASYMPTOTA_PIONOWA_X_2).first();

	await expect(
		asymptotaPionowa,
		'Interfejs nie ujawnia asymptoty pionowej x = 2 dla f(x) = (x^2 - 1)/(x - 2) — ' +
			'aplikacja nie ma wykrywania asymptot (Historyjka 4 niezaimplementowana).'
	).toBeVisible();
});

Then('interfejs podaje asymptotę ukośną y = x + 2', async ({ page }) => {
	const asymptotaUkosna = page.getByText(ASYMPTOTA_UKOSNA_Y_X_PLUS_2).first();

	await expect(
		asymptotaUkosna,
		'Interfejs nie ujawnia asymptoty ukośnej y = x + 2 dla f(x) = (x^2 - 1)/(x - 2) — ' +
			'aplikacja nie ma wykrywania asymptot (Historyjka 4 niezaimplementowana).'
	).toBeVisible();
});

Then(
	'wykres nie łączy gałęzi funkcji pionową kreską artefaktu przez nieciągłość',
	async ({ page }) => {
		const plotno = page.locator('#canvas');
		await expect(
			plotno,
			'Brak płótna #canvas — nie można sprawdzić artefaktów wykresu.'
		).toBeVisible();

		// Każdy pomiar to świeży zrzut płótna: PNG powstaje w Node (locator.screenshot()),
		// a analizę pikseli wykonuje strona na otrzymanym base64 — ta sama ścieżka co
		// w Historyjce 1. To jedyny wiarygodny sposób odczytu canvasu prezentowanego
		// przez wgpu; szczegóły w komentarzu przy funkcji pomiaru.
		const pomiar = async (): Promise<PomiarSmug> => {
			const zrzut = await plotno.screenshot();
			return page.evaluate(zmierzPionoweSmugiWKolorzeKrzywej, zrzut.toString('base64'));
		};

		// Najpierw upewniamy się, że krzywa jest w ogóle narysowana — inaczej brak smugi
		// byłby pustym uwierzytelnieniem (puste płótno nie może udawać braku artefaktu).
		await expect
			.poll(async () => (await pomiar()).pikseliKrzywej, {
				message:
					'Wykres f(x) = (x^2 - 1)/(x - 2) nie został narysowany — nie można sprawdzić, ' +
					'czy gałęzie są połączone pionową kreską przez nieciągłość x = 2.'
			})
			.toBeGreaterThan(MIN_PIKSELI_KRZYWEJ);

		// Ocena kryterium: żadna kolumna płótna nie może być wypełniona krzywą na ponad
		// połowę wysokości — taka smuga to właśnie linia łącząca gałęzie przez x = 2.
		await expect
			.poll(
				async () => {
					const { dlugosc, wysokosc } = await pomiar();
					return wysokosc > 0 ? dlugosc / wysokosc : 0;
				},
				{
					message:
						'Wykres f(x) = (x^2 - 1)/(x - 2) łączy gałęzie pionową kreską artefaktu przez ' +
						'nieciągłość x = 2 — punkty po obu stronach asymptoty nie mogą być ze sobą złączone.'
				}
			)
			.toBeLessThan(PROG_PIONOWEJ_SMUGI);
	}
);
