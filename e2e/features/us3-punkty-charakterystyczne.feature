@us3 @unimplemented
Feature: Historyjka 3: Automatyczna detekcja miejsc zerowych, ekstremów i punktów przegięcia

  Jako student rozwiązujący zadanie z badania przebiegu zmienności funkcji
  chcę automatycznie zlokalizować pierwiastki, ekstrema lokalne i punkty przegięcia
  na widocznym przedziale, aby zweryfikować poprawność moich obliczeń analitycznych.

  Scenario: Oznaczanie punktów charakterystycznych i podgląd ich współrzędnych
    Given funkcja 'x^3 - 3*x + 1' została wykreślona i przeanalizowana na przedziale od -10 do 10
    When użytkownik klika przycisk 'Zbadaj właściwości funkcji'
    Then na wykresie zostają zaznaczone punkty charakterystyczne: miejsca zerowe, punkty stacjonarne i punkty przegięcia
    And po najechaniu kursorem na zaznaczony punkt widoczne są jego dokładne współrzędne
