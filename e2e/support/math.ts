/**
 * Wartość wyrażenia w notacji aplikacji (`^` jako potęga) dla danego x.
 *
 * Służy do porównywania wzorów matematycznych, a nie ich zapisu: oczekiwana pochodna
 * jest liczona z rachunku różniczkowego, a wzór z ekranu tylko ewaluowany. Dzięki temu
 * kolejność wyrazów, odstępy czy sposób zapisu mnożenia nie mają znaczenia — liczy się
 * wartość funkcji.
 */
export function wartoscWyrazenia(wyrazenie: string, x: number): number {
	const javascript = wyrazenie.replace(/\^/g, '**');
	return new Function('x', `"use strict"; return (${javascript});`)(x) as number;
}
