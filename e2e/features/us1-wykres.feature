@us1
Feature: Historyjka 1: Rysowanie wykresu i wprowadzanie danych

  Jako student lub wykładowca chcę wprowadzić wzór funkcji analitycznej
  i zatwierdzić go klawiszem Enter, aby zobaczyć wyliczone pochodne
  oraz wykres funkcji w obszarze roboczym.

  Scenario: Wprowadzenie wzoru i wykreślenie funkcji po naciśnięciu Enter
    Given aktywna sesja GeoGebra RS z gotowym silnikiem WASM
    When użytkownik wpisuje wzór 'x^3 - 3*x + 1' w polu 'Wzór funkcji' i zatwierdza go klawiszem Enter
    Then nie jest wyświetlany żaden alert błędu na stronie
    And plakietka statusu w karcie pochodnych pokazuje 'OBLICZONO'
    And pierwsza pochodna funkcji to '3*x^2 - 3'
    And druga pochodna funkcji to '6*x'
    And płótno '#canvas' jest widoczne i zawiera narysowaną krzywą funkcji
    And nie jest wyświetlane ostrzeżenie o krzywych, których nie udało się narysować
