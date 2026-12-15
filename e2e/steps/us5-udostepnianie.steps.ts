import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';

const { Given, When, Then } = createBdd(test, { tags: '@us5' });

type Strona = import('@playwright/test').Page;

// Adres API Axum uruchamianego przez webServer z playwright.config.ts.
const API_BASE = 'http://127.0.0.1:3000';
// Wartość, którą pole Share pokazuje, zanim przestrzeń robocza zostanie zapisana.
const SHARE_PLACEHOLDER = '/w/---------';
// Alfabet slugów z crates/api/src/store.rs (SLUG_ALPHABET).
const WZOR_SLUG = /^[A-Za-z0-9_-]{8}$/;

/**
 * Stan, który scenariusz ustawia przed zapisaniem przestrzeni roboczej i sprawdza po
 * odtworzeniu linku: punkt x₀ = 2 oraz włączona warstwa drugiej pochodnej f''(x).
 * Produkt serializuje oba pola (pointX i layers.d2f.visible), więc zapisany dokument
 * musi je nieść, a odtworzona strona musi je pokazać.
 */
const OCZEKIWANY_PUNKT_X = 2;
const WZOR_PUNKTU_X = String(OCZEKIWANY_PUNKT_X);

/** Kształt dokumentu przestrzeni roboczej istotny dla tego scenariusza. */
type ZapisanaPrzestrzen = {
	expression?: string;
	pointX?: number;
	layers?: { d2f?: { visible?: boolean } };
};

const poleWzoru = (page: Strona) => page.getByLabel('Wzór funkcji', { exact: true });
const poleShare = (page: Strona) => page.getByLabel('Share', { exact: true });
const przyciskAnalizy = (page: Strona) => page.getByRole('button', { name: 'Analizuj funkcję' });
const kartaPochodnych = (page: Strona) => page.locator('section.karta', { hasText: 'POCHODNE' });
const plakietkaPochodnych = (page: Strona) => kartaPochodnych(page).locator('.status-badge');
const pierwszaPochodna = (page: Strona) =>
	page.locator('.wzor-blok', { hasText: 'PIERWSZA POCHODNA' }).locator('code');
const polePunktuX = (page: Strona) => page.locator('#input-x');
/** Checkbox warstwy f''(x) — ten w chipie 'label.warstwa-chip' opisującym drugą pochodną. */
const warstwaD2f = (page: Strona) =>
	page.locator('label.warstwa-chip', { hasText: "f''(x)" }).locator('input[type="checkbox"]');

/** Czeka na gotowość silnika WASM — do tego czasu przycisk analizy jest wyłączony. */
async function czekajNaSilnik(page: Strona) {
	await expect(page.locator('.status-wasm')).toHaveText('Silnik WASM gotowy');
	await expect(przyciskAnalizy(page)).toBeEnabled();
}

/** Odczytuje z pola 'Share' identyfikator zapisanej przestrzeni roboczej (parametr w). */
async function slugZPolaShare(page: Strona): Promise<string> {
	const adres = await poleShare(page).inputValue();
	const slug = new URL(adres).searchParams.get('w');
	if (!slug) {
		throw new Error(`Pole 'Share' nie zawiera identyfikatora przestrzeni roboczej: "${adres}"`);
	}
	return slug;
}

Given('aktywna sesja GeoGebra RS z gotowym silnikiem WASM', async ({ page }) => {
	await page.goto('/');
	await czekajNaSilnik(page);
});

Given('wzór {string} został przeanalizowany', async ({ page }, wzor: string) => {
	await poleWzoru(page).fill(wzor);
	await expect(poleWzoru(page)).toHaveValue(wzor);
	await przyciskAnalizy(page).click();
	await expect(plakietkaPochodnych(page)).toHaveText('OBLICZONO');
});

/**
 * Stan zapisywany razem ze wzorem: punkt x₀ i widoczność warstwy f''(x). Ustawiamy go
 * ZANIM przestrzeń robocza zostanie zapisana, bo tylko wtedy dokument w API i odtworzony
 * z linku ekran niosą x₀ = 2 i włączoną warstwę.
 *
 * Wzorzec jest wyrażeniem regularnym, bo nawiasy w 'f''(x)' mają w wyrażeniach Cucumbera
 * znaczenie składniowe (grupa opcjonalna) i tekst z nawiasami nigdy by się nie dopasował.
 */
Given(/^ustawiam punkt x₀ na 2 i włączam warstwę f''\(x\)$/, async ({ page }) => {
	const punktX = polePunktuX(page);
	await expect(punktX).toBeVisible();
	await punktX.fill(WZOR_PUNKTU_X);
	// Kontrolka jest niekontrolowana: stan czytany przy zapisie pochodzi z oninput,
	// więc nowa wartość pola jest już nowym punktem x₀.
	await expect(punktX).toHaveValue(WZOR_PUNKTU_X);

	const poleWarstwy = warstwaD2f(page);
	await expect(poleWarstwy).toBeVisible();
	await poleWarstwy.check();
	await expect(poleWarstwy).toBeChecked();
});

When('klikam przycisk {string} w karcie {string}', async ({ page }, etykieta: string, karta: string) => {
	const kartaShare = page.locator('section.karta', { hasText: karta });
	const przycisk = kartaShare.getByRole('button', { name: etykieta, exact: true });

	// Zapis przestrzeni roboczej to POST /api/workspaces. Żądanie trzeba obserwować
	// PRZED kliknięciem, bo frontend wysyła je natychmiast i później już go nie widać.
	const zapis = page.waitForRequest(
		(zadanie) =>
			zadanie.method() === 'POST' && new URL(zadanie.url()).pathname === '/api/workspaces'
	);
	// Gdyby kliknięcie samo padło, nie chcemy drugiego, mylącego błędu z nieobsłużonej obietnicy.
	zapis.catch(() => {});

	await przycisk.click();
	const zadanie = await zapis;

	const cialo = zadanie.postDataJSON() as Record<string, unknown>;
	expect(
		cialo,
		'POST /api/workspaces musi nieść zapisywany stan: wzór (expression) i widok (view).'
	).toMatchObject({
		expression: expect.any(String),
		view: expect.any(Object)
	});
	expect(String(cialo.expression ?? '').trim(), 'Zapisywany wzór nie może być pusty.').not.toBe('');
});

When('otwieram adres URL z pola {string}', async ({ page }, etykieta: string) => {
	const adres = await page.getByLabel(etykieta, { exact: true }).inputValue();
	await page.goto(adres);
	await czekajNaSilnik(page);
});

When('otwieram zapisany link {string}', async ({ page }, adres: string) => {
	await page.goto(adres);
	await czekajNaSilnik(page);
});

Then(
	'pole tylko do odczytu z etykietą {string} zawiera adres URL z parametrem {string} o długości 8 znaków',
	async ({ page }, etykieta: string, parametr: string) => {
		const pole = page.getByLabel(etykieta, { exact: true });
		await expect(pole).toBeVisible();
		await expect(pole).not.toBeEditable();
		// Zapisany link zastępuje zastępczy wpis '/w/---------' i niesie 8-znakowy identyfikator.
		await expect(pole).not.toHaveValue(SHARE_PLACEHOLDER);
		await expect(pole).toHaveValue(new RegExp(`[?&]${parametr}=[A-Za-z0-9_-]{8}(?:&|$)`));
		const adres = await pole.inputValue();
		const slug = new URL(adres).searchParams.get(parametr) ?? '';
		expect(slug, `parametr ${parametr} w adresie ${adres}`).toMatch(WZOR_SLUG);
	}
);

Then(
	'przestrzeń robocza zapisana pod tym adresem jest dostępna w API z wyrażeniem {string}',
	async ({ page }, wyrazenie: string) => {
		const slug = await slugZPolaShare(page);
		const odpowiedz = await page.request.get(
			`${API_BASE}/api/workspaces/${encodeURIComponent(slug)}`
		);
		expect(odpowiedz.status(), `GET /api/workspaces/${slug}`).toBe(200);
		const dane = (await odpowiedz.json()) as ZapisanaPrzestrzen;
		expect(dane.expression).toBe(wyrazenie);
		// Dokument w API musi nieść cały stan ustawiony przed zapisem, nie tylko wzór:
		// bez punktu x₀ i warstwy f''(x) odtworzony link pokazałby inny ekran niż zapisany.
		expect(
			dane.pointX,
			`Zapisana przestrzeń robocza musi nieść punkt x₀ = ${OCZEKIWANY_PUNKT_X}.`
		).toBe(OCZEKIWANY_PUNKT_X);
		expect(
			dane.layers?.d2f?.visible,
			"Zapisana przestrzeń robocza musi nieść włączoną warstwę f''(x)."
		).toBe(true);
	}
);

Then('pole wzoru pokazuje {string}', async ({ page }, wzor: string) => {
	await expect(poleWzoru(page)).toHaveValue(wzor);
});

Then(
	'pochodne zostają przeliczone: plakietka pokazuje {string}, a pierwsza pochodna nie jest pusta',
	async ({ page }, status: string) => {
		await expect(plakietkaPochodnych(page)).toHaveText(status);
		const pochodna = pierwszaPochodna(page);
		await expect(pochodna).toContainText("f'(x) = ");
		// Silnik WASM liczy pochodną od nowa, więc zamiast kreski pojawia się wzór.
		await expect(pochodna).not.toContainText('—');
	}
);

Then('widzę komunikat błędu {string}', async ({ page }, komunikat: string) => {
	await expect(page.getByRole('alert')).toHaveText(komunikat);
});

/**
 * Odtworzenie linku musi przywrócić nie tylko wzór, ale i resztę zapisanego stanu.
 * Punkt x₀ i widoczność warstwy f''(x) są częścią dokumentu trzymanego przez API,
 * więc brak którejkolwiek z tych wartości znaczy, że przestrzeń robocza nie wróciła
 * w całości. Regex zamiast wyrażenia Cucumbera — powód w komentarzu przy kroku zapisu.
 */
Then(/^punkt x₀ ma wartość 2, a warstwa f''\(x\) jest włączona$/, async ({ page }) => {
	await expect(
		polePunktuX(page),
		`Punkt x₀ nie został odtworzony z zapisanej przestrzeni roboczej — ` +
			`oczekiwano ${OCZEKIWANY_PUNKT_X}.`
	).toHaveValue(WZOR_PUNKTU_X);
	await expect(
		warstwaD2f(page),
		"Warstwa f''(x) nie została odtworzona z zapisanej przestrzeni roboczej — oczekiwano włączonej."
	).toBeChecked();
});
