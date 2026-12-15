@us5
Feature: Historyjka 5: Lekkie zapisywanie i udostępnianie stanu przez API Axum

  Jako wykładowca przygotowujący materiały do zajęć
  chcę zapisać zdefiniowane funkcje, parametry i widok, aby otrzymać unikalny krótki adres URL,
  aby studenci mogli jednym kliknięciem otworzyć dokładnie taką samą demonstrację na swoich laptopach.

  Scenario: Zapisany link odtwarza przestrzeń roboczą z tym samym wzorem i przeliczonymi pochodnymi
    Given aktywna sesja GeoGebra RS z gotowym silnikiem WASM
    And wzór 'x^3 - 3*x + 1' został przeanalizowany
    And ustawiam punkt x₀ na 2 i włączam warstwę f''(x)
    When klikam przycisk 'Copy' w karcie 'Share'
    Then pole tylko do odczytu z etykietą 'Share' zawiera adres URL z parametrem 'w' o długości 8 znaków
    And przestrzeń robocza zapisana pod tym adresem jest dostępna w API z wyrażeniem 'x^3 - 3*x + 1'
    When otwieram adres URL z pola 'Share'
    Then pole wzoru pokazuje 'x^3 - 3*x + 1'
    And pochodne zostają przeliczone: plakietka pokazuje 'OBLICZONO', a pierwsza pochodna nie jest pusta
    And punkt x₀ ma wartość 2, a warstwa f''(x) jest włączona

  Scenario: Nieznany identyfikator w adresie kończy się czytelnym komunikatem błędu
    Given aktywna sesja GeoGebra RS z gotowym silnikiem WASM
    When otwieram zapisany link '/?w=aaaaaaaa'
    Then widzę komunikat błędu 'Nie znaleziono zapisanej przestrzeni roboczej dla tego linku.'
