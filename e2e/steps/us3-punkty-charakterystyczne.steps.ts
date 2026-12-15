import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';

const { Given, When, Then } = createBdd(test, { tags: '@us3' });

/**
 * Historyjka 3 (jeszcze niezaimplementowana) wymaga od produktu następującego kontraktu UI:
 * - przycisk o dostępnej nazwie "Zbadaj właściwości funkcji",
 * - znaczniki punktów charakterystycznych nanoszone na wykres: elementy
 *   [data-testid="punkt-charakterystyczny"] wewnątrz pojemnika wykresu,
 * - tooltip ze współrzędnymi punktu pokazywany po najechaniu kursorem: element z role="tooltip".
 *
 * Dopóki produkt nie dostarczy tych elementów, scenariusz musi się wywalać — i wywala się
 * na pierwszej brakującej rzeczy (brak przycisku), a nie na błędzie parsowania Gherkina.
 */
const POJEMNIK_WYKRESU = '.pojemnik-na-wykres';
const ZNACZNIK_PUNKTU = 'punkt-charakterystyczny';

Given(
	'funkcja {string} została wykreślona i przeanalizowana na przedziale od -10 do 10',
	async ({ page }, wzor: string) => {
		await page.goto('/');

		// Formularz przyjmuje wzór dopiero po inicjalizacji silnika WASM.
		await expect(page.locator('.status-wasm')).toHaveText('Silnik WASM gotowy');

		await page.getByLabel('Wzór funkcji').fill(wzor);

		const analizuj = page.getByRole('button', { name: 'Analizuj funkcję' });
		await expect(analizuj).toBeEnabled();
		await analizuj.click();

		// Funkcja jest przeanalizowana na żądanym przedziale (miejsca zerowe, pochodne).
		await expect(page.locator('.zakres-info')).toContainText('Zakres obliczeń: -10 do 10');
		await expect(page.locator('.status-badge')).toHaveText('OBLICZONO');
	}
);

When('użytkownik klika przycisk {string}', async ({ page }, nazwa: string) => {
	const przycisk = page.getByRole('button', { name: nazwa });
	await expect(przycisk).toBeVisible();
	await przycisk.click();
});

Then(
	'na wykresie zostają zaznaczone punkty charakterystyczne: miejsca zerowe, punkty stacjonarne i punkty przegięcia',
	async ({ page }) => {
		const znaczniki = page.locator(POJEMNIK_WYKRESU).getByTestId(ZNACZNIK_PUNKTU);

		// Dla x^3 - 3*x + 1 na [-10, 10]: 3 miejsca zerowe, 2 punkty stacjonarne,
		// 1 punkt przegięcia — na wykresie musi pojawić się więcej niż jeden znacznik.
		await expect(znaczniki.first()).toBeVisible();
		await expect(znaczniki.nth(2)).toBeVisible();
	}
);

Then(
	'po najechaniu kursorem na zaznaczony punkt widoczne są jego dokładne współrzędne',
	async ({ page }) => {
		const znaczniki = page.locator(POJEMNIK_WYKRESU).getByTestId(ZNACZNIK_PUNKTU);
		await expect(znaczniki.first()).toBeVisible();

		await znaczniki.first().hover();

		const dymek = page.getByRole('tooltip').first();
		await expect(dymek).toBeVisible();

		// Tooltip musi podać obie współrzędne punktu (format dowolny, np. "(-1.879; 0)").
		const tekst = (await dymek.textContent()) ?? '';
		const wspolrzedne = tekst.replace(/\u00a0/g, ' ').match(/-?\d+(?:[.,]\d+)?/g) ?? [];
		expect(
			wspolrzedne.length,
			`Tooltip zaznaczonego punktu musi zawierać współrzędne x i y, a zawiera: "${tekst}"`
		).toBeGreaterThanOrEqual(2);
	}
);
