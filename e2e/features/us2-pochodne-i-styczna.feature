@us2
Feature: Historyjka 2: Obliczanie pierwszej i drugiej pochodnej oraz badanie stycznej

  Jako student analizy matematycznej
  chcę automatycznie wyznaczyć wzory f'(x) i f''(x) oraz badać prostą styczną
  w wybranym punkcie x₀,
  aby wizualnie powiązać nachylenie krzywej z wartością jej pochodnej.

  Scenario: Nachylenie f'(x) w punktach x₀ = 1.5 i x₀ = -1 oraz wzory pochodnych
    Given funkcja 'x^3 - 3*x + 1' została przeanalizowana
    When użytkownik ustawia punkt x₀ na '1.5'
    Then wiersz „Nachylenie f'(x)” w analizie punktu pokazuje '3.75'
    And pierwsza pochodna funkcji to '3*x^2 - 3'
    And druga pochodna funkcji to '6*x'
    And warstwę „Styczna” można odznaczyć i zaznaczyć ponownie bez komunikatu błędu
    When użytkownik ustawia punkt x₀ na '-1'
    Then wiersz „Nachylenie f'(x)” w analizie punktu pokazuje '0'
