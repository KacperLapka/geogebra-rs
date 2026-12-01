---
type: ux
title: GeoGebra RS - User Journey (Persony, Touchpoints High-Fi, Pain Points, Opportunities)
status: draft
created: 2026-11-22
updated: 2026-11-22
language: pl
sources:
  - _bmad-output/initiative-geogebra-rs/prd-geogebra-rs/prd-geogebra-rs.pl.md (Persony §2, User Stories §3, Use Case §4, FR §7)
  - frontend/src/routes/+page.svelte (działający ekran „Panel Obliczeniowy")
  - crates/plot_engine/src/wasm_interface.rs (PlotEngine: addToGraph, removeFromGraph, listFunctions, zoom, addOffset)
  - crates/math_engine/src/lib.rs (Mathematician: calc_derivatives, tangent_to_function, calc_roots_critials_inflections, roots/criticals/inflections)
  - crates/api/src/main.rs (POST /api/workspaces, GET /api/workspaces/{slug})
---

# User Journey Map: GeoGebra RS

GeoGebra RS to przeglądarkowa platforma do analizy matematycznej i wizualizacji funkcji (Rust WASM + wgpu + frontend Svelte 5 + backend Axum do udostępniania workspace'ów). **Makiety High-Fi = ekrany aktualnego projektu** — to, co działa już dziś (`frontend/src/routes/+page.svelte` + WASM) oraz ekrany, które będą pokazane na prezentacji jako ukończone funkcje. Poniższe journey prowadzą dwie persony z PRD do głównego celu biznesowego produktu: **natychmiastowego, płynnego zrozumienia i zweryfikowania przebiegu funkcji matematycznej**.

## Ekrany High-Fi (źródło touchpointów — stan w projekcie)

| ID | Ekran High-Fi | Co pokazuje | Implementacja | Status na prezentację |
|---|---|---|---|---|
| HF-1 | Ekran główny „Panel Obliczeniowy" | Pole wprowadzania wzoru `f(x)` + przycisk „Licz pochodną" | `+page.svelte` (`funkcja`, `wyslijDoObliczenia()`) | działa |
| HF-2 | Canvas wykresu (wgpu) | Wykres funkcji z pan (przeciągnięcie → `addOffset`) i zoom (kółko → `zoom`), siatka | `+page.svelte` (`handlePointer*`, `handleWheel`) + `PlotEngine.zoom/add_offset` | działa |
| HF-3 | Panel wyników | Wzór funkcji, pochodna (`second_derivative`), komunikaty błędu | `+page.svelte` (blok `{#if wynik}`) + `Mathematician.calc_derivatives()` | działa |
| HF-4 | Lista funkcji na wykresie | Wiersze `(id, wzór)` z możliwością usunięcia krzywej | `PlotEngine.listFunctions()` / `removeFromGraph(id)` + `addToGraph(...) -> id` | silnik WASM działa, UI listy na prezentacji |
| HF-5 | Wiele krzywych z kolorami | Kilka funkcji na jednym płótnie, każda w innym kolorze RGB | `PlotEngine.addToGraph(math, color?)` (domyślnie czerwony) | silnik WASM działa, wybór kolorów w UI na prezentacji |
| HF-6 | Analiza funkcji: punkty charakterystyczne + styczna | Miejsca zerowe (`roots`), ekstrema (`criticals`), punkty przegięcia (`inflections`), prosta styczna w `x0` | `Mathematician.calc_roots_critials_inflections()`, `tangent_to_function()`, `set_x0()` | silnik WASM działa, UI na prezentacji |
| HF-7 | Udostępnianie przestrzeni roboczej | Przycisk „Udostępnij" → krótki link `/api/workspaces/{slug}` | backend Axum `POST /api/workspaces`, `GET /api/workspaces/{slug}` | backend działa, przycisk + link w UI na prezentacji |

---

## Persona 1: Alex (Piotr) — Student kierunku ścisłego/technicznego

**Profil:** student politechniki / uczeń liceum na rozszerzonej matematyce, przygotowuje się do kolokwium z analizy matematycznej.
**Główny cel biznesowy (jobs-to-be-done):** błyskawicznie wykreślić funkcję, zobaczyć jej pochodne i zweryfikować własne obliczenia ekstremów / punktów przegięcia — bez czekania i bez błędów składni.
**Kontekst:** uczelniane Wi-Fi, laptop, wieczorna sesja przed egzaminem.

### Sekwencja podróży (fazy: Odkrycie → Start → Core loop → Cel → Powrót)

| # | Faza | Krok użytkownika | Touchpoint (ekran projektu) | Doświadczenie / emocja | Pain Point | Opportunity |
|---|---|---|---|---|---|---|
| 1 | Odkrycie | Otwiera aplikację w przeglądarce — bez instalacji i bez zakładania konta | HF-1 (ekran główny, pusty stan) | Ciekawość: „czy naprawdę działa od razu?" | Nieufność wobec kolejnego „wolnego wykresu online"; WASM musi się najpierw załadować (brak stanu „ładowanie" w UI poza alertem) | Ekran startowy < 3 s: lokalny start WASM, zero rejestracji — pokazać jako pierwszy komunikat |
| 2 | Start | Wpisuje `f(x) = x^3 - 3*x + 1` w polu formuły i klika „Licz pochodną" | HF-1 (input + przycisk) → HF-2 (canvas) | Ulga, gdy krzywa pojawia się natychmiast (< 16 ms) | Błąd składni (`x^^2 + (`) kończy się `alert()` — bez wskazania miejsca błędu w polu (NFR-USAB-01: < 50 ms + podświetlenie indeksu) | Inline-walidacja z podświetleniem znaku błędu bezpośrednio w polu (FR-1) |
| 3 | Core loop | Przeciąga wykres i przybliża kółkiem myszy, żeby obejrzeć okolice ekstremów | HF-2 (`handlePointerMove` → `addOffset`, `handleWheel` → `zoom`) | Płynność 60 FPS buduje zaufanie do narzędzia | Na słabym Wi-Fi uczelnianym każde opóźnienie sieci zabija zaufanie przy pierwszym załadowaniu | Obliczenia 100% lokalnie w WASM — „działa offline po załadowaniu" jako selling point |
| 4 | Core loop | Dokłada kolejną funkcję (np. pochodną obok `f(x)`) i porównuje krzywe kolorami | HF-5 (`addToGraph` z `color`) + HF-4 (`listFunctions`) | „Widzę obie krzywe naraz" — porównanie `f` i `f'` jednym rzutem oka | W aktualnym UI każde „Licz pochodną" czyści wykres (`removeFromGraph` w pętli) — brak wielu krzywych naraz | Zachowanie wielu funkcji na płótnie z listą (HF-4) i kolorami (HF-5) — już w silniku, tylko UI |
| 5 | Cel | Uruchamia analizę: pierwiastki, ekstrema, punkty przegięcia i porównuje z własnym rozwiązaniem | HF-6 (`calc_roots_critials_inflections()` → `roots/criticals/inflections`, `tangent_to_function()` z `set_x0`) | Pewność: „moje ekstrema są w tych samych miejscach" — zadanie zweryfikowane | W UI wynik pokazuje tylko `second_derivative`; `roots/criticals/inflections` i styczna są w WASM, ale niepodłączone do ekranu | Podłączenie istniejących metod WASM do panelu wyników = weryfikacja „jednym kliknięciem" (Historyjka 2/3) |
| 6 | Powrót | Wraca do aplikacji na kolejne zadanie; ewentualnie otwiera link od wykładowcy | HF-7 (link workspace) → HF-1/HF-2 | Lojalność: narzędzie „po prostu jest” pod ręką | Brak historii ostatnich funkcji — każde wejście zaczyna od pustego pola | Lokalna historia (localStorage) bez logowania; link od prowadzącego przywraca pełny stan |

### Pain Points — Alex (podsumowanie)
1. Błędy składni jako `alert()` zamiast inline z indeksem znaku — frustruje przy szybkim wpisywaniu.
2. Każde „Licz pochodną" usuwa poprzednie krzywe — nie da się porównać `f` i `f'` jednocześnie (mimo `listFunctions`/`addToGraph` w silniku).
3. Wyniki analizy (`roots`, `criticals`, `inflections`, styczna) są obliczane w WASM, ale nie pokazane w UI — student nadal liczy „na piechotę".
4. Pierwsze wejście wymaga sieci (ładowanie WASM); brak wyraźnego stanu ładowania.

### Opportunities — Alex
1. Multi-krzywe z kolorami (HF-5) + lista funkcji (HF-4) — już gotowe w `plot_engine`, wystarczy UI.
2. Panel wyników rozszerzony o punkty charakterystyczne i styczna (HF-6) — „moment aha" przy ekstremum, gdy `f'(x0)=0`.
3. Offline-first po pierwszym załadowaniu — idealne na zajęcia/kolokwium bez zasięgu.
4. Link do workspace (HF-7) — szybkie dzielenie się rozwiązaniem z grupą projektową.

---

## Persona 2: Dr Nowak (Prof. Elena) — Wykładowca / prowadzący ćwiczenia

**Profil:** nauczyciel akademicki prowadzący analizę matematyczną; prezentuje na projektorze w auli i przygotowuje materiały do skryptów.
**Główny cel biznesowy (jobs-to-be-done):** przeprowadzić na żywo płynną demonstrację (styczna, wiele krzywych, punkty charakterystyczne) i jednym kliknięciem udostępnić studentom dokładnie ten sam stan jako krótki link.
**Kontekst:** aula z projektorem, 30–120 studentów z laptopami, presja czasu na wykładzie.

### Sekwencja podróży (fazy: Przygotowanie → Live demo → Udostępnienie → Cel → Powrót)

| # | Faza | Krok użytkownika | Touchpoint (ekran projektu) | Doświadczenie / emocja | Pain Point | Opportunity |
|---|---|---|---|---|---|---|
| 1 | Przygotowanie | Przed zajęciami wpisuje `f(x) = x^3 - 3*x + 1` i ustawia zakres `start/end` | HF-1 + `Mathematician.set_start/set_end` | Spokój: obliczenia lokalne w WASM, nie zależą od sieci auli | Brak UI do ustawiania zakresu — `start`/`end` są zahardkodowane na -10..10 w `+page.svelte` | Pola zakresu dziedziny obok inputa — szybkie kadrowanie pod prezentację |
| 2 | Live demo | Na wykładzie dodaje pochodną obok funkcji i pokazuje obie krzywe w różnych kolorach na projektorze | HF-5 (`addToGraph(math, color)`) + HF-2 | „Wow-efekt": `f` czerwona, `f'` niebieska — różnica widoczna natychmiast | Projektor + słabe GPU: brak fallbacku WebGL2 = ryzyko czarnego ekranu przed grupą (NFR-RELI-02) | Automatyczny fallback WebGPU → WebGL2; test „aula z projektorem" w checklistcie prezentacji |
| 3 | Live demo | Pokazuje punkty charakterystyczne i przesuwa styczną w `x0` | HF-6 (`calc_roots_critials_inflections`, `tangent_to_function`, `set_x0`) | Precyzja buduje autorytet: aplikacja potwierdza to, co liczono na tablicy | Styczna i punkty są w silniku, ale bez UI — na żywo trzeba je „udawać" ręcznie | Jedno kliknięcie „Analiza" = punkty + styczna na płótnie (gotowe metody WASM) |
| 4 | Udostępnienie | Klika „Udostępnij przestrzeń roboczą", dostaje krótki link i pokazuje go studentom | HF-7 (`POST /api/workspaces` → slug, `GET /api/workspaces/{slug}`) | Sukces: „otwórzcie ten link teraz” — wszyscy mają identyczny stan | Przycisk/link jeszcze nie ma w UI; serializacja stanu (wzory + kolory + widok) niepodłączona | Backend już działa (< 50 ms) — wystarczy przycisk + serializacja `listFunctions()` do JSON |
| 5 | Cel | Studenci otwierają link i sami analizują funkcję na swoich laptopach | HF-7 → HF-1/HF-2/HF-6 po stronie studenta | Cel biznesowy osiągnięty: demonstracja przeradza się w samodzielną pracę każdego studenta | Retencja linków niezdefiniowana (otwarte pytanie PRD §11) | Jawna polityka retencji slug'ów; na prezentację pokazać rund-trip: zapis → link → odtworzenie |
| 6 | Powrót | Wraca do tego samego workspace na kolejnych zajęciach | HF-7 (ponowne otwarcie linku) | Narzędzie staje się częścią rutyny prowadzenia zajęć | Brak nazwania/„ulubionych" workspace'ów po stronie klienta | Lista ostatnich linków w UI (lokalnie), bez kont |

### Pain Points — Dr Nowak (podsumowanie)
1. Brak UI dla wielu krzywych/kolorów i analizy (punkty, styczna) — mimo że silnik WASM to już ma.
2. Zakres dziedziny zahardkodowany (-10..10) — brak kadrowania pod konkretną demonstrację.
3. Ryzyko techniczne na żywo: brak fallbacku WebGL2 przy projektorze bez WebGPU.
4. „Udostępnij" nie ma jeszcze przycisku w UI — tylko działające API.

### Opportunities — Dr Nowak
1. Live demo „bez stresu": lokalne obliczenia WASM + 60 FPS + fallback WebGL2 = niezawodność przed grupą.
2. Multi-krzywe z kolorami (HF-5) jako natychmiastowa ilustracja różnicy `f` vs `f'`.
3. Analiza jednym kliknięciem (HF-6): pierwiastki, ekstrema, przegięcia, styczna — gotowe ilustracje do skryptu.
4. Link udostępniania (HF-7) jako „most" projektor → laptopy studentów w czasie rzeczywistym.

---

## Mapa powiązań: cel biznesowy → ekrany projektu

```
Cel biznesowy: natychmiastowa analiza + wizualizacja funkcji (lokalnie w WASM, 60 FPS)
├── HF-1 Panel Obliczeniowy (+page.svelte) ──► input wzoru + „Licz pochodną" (FR-1/FR-2, UC-1)
├── HF-2 Canvas wykresu ─────────────────────► pan/zoom: PlotEngine.addOffset / zoom (FR-9, UC-2)
├── HF-3 Panel wyników ──────────────────────► Mathematician.calc_derivatives: f', f'' (FR-3, UC-3)
├── HF-4 Lista funkcji ──────────────────────► listFunctions / removeFromGraph / addToGraph -> id (FR-10, UC-1)
├── HF-5 Kolory krzywych ────────────────────► addToGraph(math, color RGB) (FR-10)
├── HF-6 Analiza + styczna ──────────────────► roots / criticals / inflections / tangent_to_function(x0) (FR-4/5/6, UC-4/6)
└── HF-7 Udostępnij workspace ───────────────► POST/GET /api/workspaces/{slug} (FR-11/12, UC-8/9)
```
