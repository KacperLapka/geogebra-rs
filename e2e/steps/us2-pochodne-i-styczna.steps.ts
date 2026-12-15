import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';
import { wartoscWyrazenia } from '../support/math';

const { Given, When, Then } = createBdd(test, { tags: '@us2' });

/**
 * Pole koloru warstwy stycznej w pasku warstw (domyślnie #ef4444) oraz samo płótno.
 * Styczna jest jedyną czerwoną warstwą wykresu, więc jej kolor jednoznacznie
 * identyfikuje jej piksele.
 */
const POLE_KOLORU_STYCZNEJ = 'input[aria-label="Kolor stycznej"]';
const PLOTNO = '#canvas';

/**
 * Próg dopasowania koloru piksela: suma bezwzględnych różnic składowych RGB (0..255).
 * Obejmuje rdzeń kreski i jej antyaliasing, a odrzuca tło, siatkę i osie (barwy neutralne).
 */
const TOLERANCJA_KOLORU = 150;

/** Minimalna liczba pikseli w kolorze stycznej — dowód, że prosta jest narysowana. */
const MIN_PIKSELI_STYCZNEJ = 30;

/** Minimalna liczba kolumn pokrytych kolorem stycznej — styczna jest odcinkiem, nie punktem. */
const MIN_KOLUMN_STYCZNEJ = 10;

/** Tolerancja dla nachylenia różnego od zera — kontraktem jest wartość, nie format tekstu. */
const TOLERANCJA_NACHYLENIA = 1e-6;

/** Tolerancja dla nachylenia zero (produkt normalizuje „-0” i |v| < 1e-9 do 0). */
const TOLERANCJA_ZERA = 1e-9;

/**
 * Wyciąga liczbę z tekstu wiersza analizy punktu. Format nie jest kontraktem: separator
 * dziesiętny może być kropką albo przecinkiem, a liczba może mieć postać wykładniczą.
 * Zwraca NaN, gdy tekst nie zawiera żadnej liczby (np. zastępczy „—”).
 */
function liczbaZTekstu(tekst: string): number {
	const znormalizowany = tekst.replace(/\u00a0/g, ' ').replace(/[\u2212\u2013]/g, '-');
	const dopasowanie = znormalizowany.match(/-?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?/);
	if (!dopasowanie) return Number.NaN;
	return Number(dopasowanie[0].replace(',', '.'));
}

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
 * Dekoduje zrzut płótna i liczy piksele w kolorze jednej warstwy wykresu. Lustrzana
 * kopia pomiaru z historyjki 1 — kroki każdej historyjki pozostają samodzielne.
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

Given('funkcja {string} została przeanalizowana', async ({ page }, wzor: string) => {
	await page.goto('/');

	// Silnik WASM ładuje się asynchronicznie i do tego czasu blokuje analizę wzoru.
	await expect(page.locator('.status-wasm')).toHaveText('Silnik WASM gotowy');

	await page.getByLabel('Wzór funkcji').fill(wzor);

	const przyciskAnalizy = page.getByRole('button', { name: 'Analizuj funkcję' });
	await expect(przyciskAnalizy).toBeEnabled();
	await przyciskAnalizy.click();

	// Badge przełącza się na „OBLICZONO” dopiero, gdy silnik zwróci wynik obliczeń.
	await expect(page.locator('.status-badge')).toHaveText('OBLICZONO');
});

When('użytkownik ustawia punkt x₀ na {string}', async ({ page }, wartosc: string) => {
	const poleX = page.locator('#input-x');
	await expect(poleX).toBeVisible();
	await poleX.fill(wartosc);
	await expect(poleX).toHaveValue(wartosc);
});

Then(
	"wiersz „Nachylenie f'\\(x\\)” w analizie punktu pokazuje {string}",
	async ({ page }, oczekiwanaWartosc: string) => {
		// Wartość porównujemy liczbowo: liczba miejsc po przecinku, separator dziesiętny
		// czy zapis „-0” to sprawa formatowania, a nie poprawności nachylenia stycznej.
		const oczekiwanaLiczba = liczbaZTekstu(oczekiwanaWartosc);
		expect(
			Number.isFinite(oczekiwanaLiczba),
			`Parametr kroku musi być liczbą, a jest: "${oczekiwanaWartosc}"`
		).toBe(true);

		const wierszNachylenia = page
			.locator('dl.lista-cech > div')
			.filter({ hasText: "Nachylenie f'(x)" });

		await expect(wierszNachylenia).toHaveCount(1);

		const poleWartosci = wierszNachylenia.locator('dd');
		await expect(poleWartosci).toBeVisible();

		const zmierzNachylenie = async () =>
			liczbaZTekstu((await poleWartosci.textContent()) ?? '');
		const tolerancja = oczekiwanaLiczba === 0 ? TOLERANCJA_ZERA : TOLERANCJA_NACHYLENIA;
		const komunikat =
			`Wiersz „Nachylenie f'(x)” nie pokazuje liczby ${oczekiwanaLiczba} ` +
			`(tolerancja ${tolerancja}) — pole <dd> musi zawierać nachylenie f'(x) w punkcie x₀; ` +
			'tekst, którego nie da się sparsować jako liczby, również nie spełnia kryterium.';

		await expect
			.poll(zmierzNachylenie, { message: komunikat })
			.toBeGreaterThan(oczekiwanaLiczba - tolerancja);
		await expect
			.poll(zmierzNachylenie, { message: komunikat })
			.toBeLessThan(oczekiwanaLiczba + tolerancja);
	}
);

/** Wzór pochodnej z panelu — kontraktem jest wartość, nie brak placeholdera. */
function wzorPochodnej(page: Page, etykieta: 'PIERWSZA POCHODNA' | 'DRUGA POCHODNA') {
	return page.locator('.wzor-blok').filter({ hasText: etykieta }).locator('code');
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
	'warstwę „Styczna” można odznaczyć i zaznaczyć ponownie bez komunikatu błędu',
	async ({ page }) => {
		const poleStycznej = page
			.locator('label.warstwa-chip')
			.filter({ hasText: 'Styczna' })
			.getByRole('checkbox');
		const alertBledu = page.getByRole('alert');

		await expect(poleStycznej).toBeVisible();
		await expect(poleStycznej).toBeChecked();

		await poleStycznej.uncheck();
		await expect(poleStycznej).not.toBeChecked();
		await expect(alertBledu).toHaveCount(0);

		await poleStycznej.check();
		await expect(poleStycznej).toBeChecked();
		await expect(alertBledu).toHaveCount(0);

		// Checkbox jest powiązany z warstwą niezależnie od renderingu, a zsynchronizujStyczna()
		// połyka błędy parsera i nie zgłasza ich w DOM — dlatego „brak komunikatu błędu”
		// nie dowodzi, że styczna jest narysowana. Dowodem są piksele płótna w jej kolorze.
		const plotno = page.locator(PLOTNO);
		await expect(plotno).toBeVisible();

		const poleKoloru = page.locator(POLE_KOLORU_STYCZNEJ);
		await expect(poleKoloru).toHaveValue(/^#[0-9a-fA-F]{6}$/);
		const kolorHex = await poleKoloru.inputValue();
		const kolor = kolorHexNaRgb(kolorHex);
		if (!kolor) {
			throw new Error(`Pole 'Kolor stycznej' nie zawiera koloru szesnastkowego: "${kolorHex}"`);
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
					`Płótno ${PLOTNO} nie zawiera narysowanej stycznej: brakuje ponad ` +
					`${MIN_PIKSELI_STYCZNEJ} pikseli w kolorze warstwy stycznej (${kolorHex}) — ` +
					'renderowanie prostej stycznej nie działa, mimo że checkbox jest zaznaczony.'
			})
			.toBeGreaterThan(MIN_PIKSELI_STYCZNEJ);

		await expect
			.poll(async () => (await zmierz()).kolumny, {
				message:
					`Płótno ${PLOTNO} pokazuje plamę zamiast stycznej: kolor warstwy (${kolorHex}) ` +
					`musi pokryć ponad ${MIN_KOLUMN_STYCZNEJ} kolumn — brakuje renderowania prostej ` +
					'stycznej w punkcie x₀.'
			})
			.toBeGreaterThan(MIN_KOLUMN_STYCZNEJ);
	}
);
