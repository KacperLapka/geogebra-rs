import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';
import { wartoscWyrazenia } from '../support/math';

const { Given, When, Then } = createBdd(test, { tags: '@us1' });

/**
 * Pole koloru warstwy f(x) w pasku warstw. To źródło prawdy o tym, jakim kolorem renderer
 * rysuje wykres funkcji — a więc jedyny wiarygodny wzorzec dla pikseli zrzutu płótna.
 */
const POLE_KOLORU_FUNKCJI = 'input[aria-label="Kolor f(x)"]';

/**
 * Próg dopasowania koloru piksela: suma bezwzględnych różnic składowych RGB (0..255).
 * Obejmuje rdzeń kreski i jej antyaliasing, a odrzuca tło, siatkę i osie (barwy neutralne)
 * oraz pozostałe warstwy wykresu: f'(x) w zieleni i styczną w czerwieni.
 */
const TOLERANCJA_KOLORU = 150;

/** Minimalna liczba pikseli w kolorze f(x) — dowód, że krzywa jest w ogóle narysowana. */
const MIN_PIKSELI_FUNKCJI = 200;

/** Minimalna liczba kolumn pokrytych kolorem f(x) — odróżnia krzywą od plamy. */
const MIN_KOLUMN_FUNKCJI = 50;

/** Zamienia '#rrggbb' z pola koloru na składowe RGB; null, gdy wartość nie jest heksem. */
function kolorHexNaRgb(hex: string): [number, number, number] | null {
	const czysty = hex.trim().replace('#', '');
	if (!/^[0-9a-fA-F]{6}$/.test(czysty)) return null;
	return [
		Number.parseInt(czysty.slice(0, 2), 16),
		Number.parseInt(czysty.slice(2, 4), 16),
		Number.parseInt(czysty.slice(4, 6), 16)
	];
}

/**
 * Wykonywane w przeglądarce przez page.evaluate — funkcja musi być samowystarczalna
 * (Playwright wysyła do strony wyłącznie jej kod, bez otaczającego modułu), dlatego
 * tolerancję przekazujemy argumentem, a nie stałą modułu.
 *
 * Dekoduje zrzut płótna i liczy piksele w kolorze jednej warstwy wykresu.
 */
async function policzPikseleWKolorze(zrzut: {
	png: string;
	kolor: [number, number, number];
	tolerancja: number;
}): Promise<{ piksele: number; kolumny: number }> {
	const bajty = Uint8Array.from(atob(zrzut.png), (znak) => znak.charCodeAt(0));
	const bitmapa = await createImageBitmap(new Blob([bajty], { type: 'image/png' }));
	try {
		const powierzchnia = new OffscreenCanvas(bitmapa.width, bitmapa.height);
		const kontekst = powierzchnia.getContext('2d');
		if (!kontekst) return { piksele: 0, kolumny: 0 };

		kontekst.drawImage(bitmapa, 0, 0);
		const { data, width } = kontekst.getImageData(0, 0, bitmapa.width, bitmapa.height);

		// Silnik wykresu podaje kolor warstwy jako składowe 0..1 i zapisuje je do celu
		// w formacie sRGB, więc kanały na płótnie są zakodowane sRGB. Odwracamy to kodowanie
		// (tabela przeglądowa zamiast Math.pow na każdym kanale), aby piksel i kolor z pola
		// koloru były wyrażone w tej samej przestrzeni.
		const liniowe = new Uint8Array(256);
		for (let i = 0; i < 256; i += 1) {
			const v = i / 255;
			const l = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
			liniowe[i] = Math.round(l * 255);
		}

		const [r, g, b] = zrzut.kolor;
		const kolumny = new Set<number>();
		let piksele = 0;
		for (let i = 0; i < data.length; i += 4) {
			const odleglosc =
				Math.abs(liniowe[data[i]] - r) +
				Math.abs(liniowe[data[i + 1]] - g) +
				Math.abs(liniowe[data[i + 2]] - b);
			if (odleglosc < zrzut.tolerancja) {
				piksele += 1;
				kolumny.add((i / 4) % width);
			}
		}
		return { piksele, kolumny: kolumny.size };
	} finally {
		bitmapa.close();
	}
}

Given('aktywna sesja GeoGebra RS z gotowym silnikiem WASM', async ({ page }) => {
	await page.goto('/');

	// Nagłówek pokazuje najpierw 'Ładowanie modułu WASM...', dopiero potem 'Silnik WASM gotowy'.
	await expect(page.getByText('Silnik WASM gotowy')).toBeVisible();
	// Dopóki silnik się ładuje, przycisk wysyłania jest wyłączony.
	await expect(page.getByRole('button', { name: 'Analizuj funkcję' })).toBeEnabled();
});

When(
	'użytkownik wpisuje wzór {string} w polu {string} i zatwierdza go klawiszem Enter',
	async ({ page }, wzor: string, etykietaPola: string) => {
		const poleWzoru = page.getByLabel(etykietaPola);
		await poleWzoru.fill(wzor);
		// Enter wewnątrz pola wysyła formularz (natywne zachowanie przeglądarki).
		await poleWzoru.press('Enter');
	}
);

Then('nie jest wyświetlany żaden alert błędu na stronie', async ({ page }) => {
	await expect(page.getByRole('alert')).toHaveCount(0);
});

Then(
	'plakietka statusu w karcie pochodnych pokazuje {string}',
	async ({ page }, status: string) => {
		const kartaPochodnych = page
			.locator('section')
			.filter({ has: page.getByText('POCHODNE', { exact: true }) });

		await expect(kartaPochodnych.locator('.status-badge')).toHaveText(status);
	}
);

/**
 * Wzór pochodnej z karty „POCHODNE”. Kontraktem jest wartość matematyczna wzoru
 * pokazywanego użytkownikowi, a nie kolejność wyrazów, odstępy czy brak placeholdera.
 */
function wzorPochodnej(page: Page, etykieta: 'PIERWSZA POCHODNA' | 'DRUGA POCHODNA') {
	return page
		.locator('section')
		.filter({ has: page.getByText('POCHODNE', { exact: true }) })
		.locator('.wzor-blok')
		.filter({ hasText: etykieta })
		.locator('code');
}

const WZOR_POCHODNEJ = /^f'{1,2}\(x\) = \S/;

/** Punkty kontrolne, w których porównujemy wzór z ekranu z pochodną policzoną z definicji. */
const PUNKTY_KONTROLNE = [-2, 0, 1, 1.5];

/**
 * Porównuje wzór z ekranu z pochodną policzoną niezależnie, w kilku punktach kontrolnych.
 * Dzięki temu oczekiwana wartość pochodzi z rachunku różniczkowego, a nie z formatu,
 * w jakim printer silnika wypisuje wynik.
 */
async function sprawdzPochodna(
	page: Page,
	etykieta: 'PIERWSZA POCHODNA' | 'DRUGA POCHODNA',
	oczekiwana: string
) {
	const pole = wzorPochodnej(page, etykieta);
	await expect(pole).toHaveText(WZOR_POCHODNEJ);

	const wyswietlana = ((await pole.textContent()) ?? '').replace(/^f'{1,2}\(x\) = /, '');
	for (const x of PUNKTY_KONTROLNE) {
		expect(
			wartoscWyrazenia(wyswietlana, x),
			`${etykieta}: dla x = ${x} wzór z ekranu "${wyswietlana}" daje inną wartość niż oczekiwana pochodna "${oczekiwana}".`
		).toBeCloseTo(wartoscWyrazenia(oczekiwana, x), 6);
	}
}

Then('pierwsza pochodna funkcji to {string}', ({ page }, oczekiwana: string) =>
	sprawdzPochodna(page, 'PIERWSZA POCHODNA', oczekiwana)
);

Then('druga pochodna funkcji to {string}', ({ page }, oczekiwana: string) =>
	sprawdzPochodna(page, 'DRUGA POCHODNA', oczekiwana)
);

Then(
	'płótno {string} jest widoczne i zawiera narysowaną krzywą funkcji',
	async ({ page }, selektor: string) => {
		const plotno = page.locator(selektor);
		await expect(plotno).toBeVisible();

		const ramka = await plotno.boundingBox();
		expect(ramka, `Płótno ${selektor} powinno mieć bounding box`).not.toBeNull();
		expect(ramka?.width ?? 0).toBeGreaterThan(0);
		expect(ramka?.height ?? 0).toBeGreaterThan(0);

		// Krzywa istnieje tylko w pikselach canvasa (renderer wgpu), nie w DOM. Mierzymy je
		// wyłącznie w kolorze warstwy f(x): f'(x) i styczna są domyślnie włączone, więc
		// liczenie „dowolnych kolorowych pikseli” przechodziłoby także wtedy, gdy f(x)
		// w ogóle nie zostało narysowane.
		const poleKoloru = page.locator(POLE_KOLORU_FUNKCJI);
		await expect(poleKoloru).toHaveValue(/^#[0-9a-fA-F]{6}$/);
		const kolorHex = await poleKoloru.inputValue();
		const kolor = kolorHexNaRgb(kolorHex);
		if (!kolor) {
			throw new Error(`Pole 'Kolor f(x)' nie zawiera koloru szesnastkowego: "${kolorHex}"`);
		}

		// Zrzut robimy w każdej próbie poll: renderer wgpu może odmalować płótno dopiero
		// po kolejnej klatce, więc pojedynczy odczyt byłby źródłem flaków.
		const zmierz = async () => {
			const png = await plotno.screenshot();
			return page.evaluate(policzPikseleWKolorze, {
				png: png.toString('base64'),
				kolor,
				tolerancja: TOLERANCJA_KOLORU
			});
		};

		await expect
			.poll(async () => (await zmierz()).piksele, {
				message:
					`Płótno ${selektor} nie zawiera narysowanej krzywej funkcji: brakuje ponad ` +
					`${MIN_PIKSELI_FUNKCJI} pikseli w kolorze warstwy f(x) (${kolorHex}) — renderowanie ` +
					"wykresu f(x) nie działa, a piksele f'(x) i stycznej nie są dowodem jego narysowania."
			})
			.toBeGreaterThan(MIN_PIKSELI_FUNKCJI);

		await expect
			.poll(async () => (await zmierz()).kolumny, {
				message:
					`Płótno ${selektor} pokazuje plamę zamiast krzywej f(x): kolor warstwy (${kolorHex}) ` +
					`musi pokryć ponad ${MIN_KOLUMN_FUNKCJI} kolumn — brakuje renderowania ciągłej ` +
					'krzywej funkcji.'
			})
			.toBeGreaterThan(MIN_KOLUMN_FUNKCJI);
	}
);

Then(
	'nie jest wyświetlane ostrzeżenie o krzywych, których nie udało się narysować',
	async ({ page }) => {
		// Ostrzeżenie pojawia się tylko wtedy, gdy plot_engine nie zdoła narysować którejś krzywej.
		await expect(page.getByText('Nie udało się narysować')).toHaveCount(0);
		await expect(page.locator('.komunikat.ostrzezenie')).toHaveCount(0);
	}
);
