@us4 @unimplemented
Feature: Historyjka 4: Wykrywanie osobliwości, nieciągłości i asymptot
  Jako wykładowca matematyki
  chcę, aby aplikacja poprawnie rozpoznawała i wykreślała asymptoty pionowe,
  poziome i ukośne bez artefaktów graficznych,
  aby moi studenci nie mylili osobliwości z gwałtownymi zmianami funkcji ciągłej.

  Scenario: Funkcja wymierna (x^2 - 1)/(x - 2) ujawnia asymptotę pionową i ukośną
    Given użytkownik analizuje funkcję wymierną "(x^2 - 1)/(x - 2)"
    Then interfejs podaje asymptotę pionową x = 2
    And interfejs podaje asymptotę ukośną y = x + 2
    And wykres nie łączy gałęzi funkcji pionową kreską artefaktu przez nieciągłość
