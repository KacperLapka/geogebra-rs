use super::function::Function;
use super::*;
use wasm_bindgen_test::*;

// #[wasm_bindgen_test] fn dummy() { assert!(true); }


#[test]
fn unit_scale_points_empty_input() {
	let vec = Vec::new();
    let scaled = scale_points(&vec, -10.0, 10.0, 0.0, 10.0, -10.0);
    assert_eq!(scaled.is_empty(), true);
}

#[test]
fn unit_scale_points_maps_bounds_correctly() {
    let input = vec![(-10.0, -10.0), (0.0, 0.0), (10.0, 10.0)];
    let scaled = scale_points(&input, -10.0, 10.0, 0.0, 10.0, -10.0);

    assert_eq!(scaled.len(), 3);
    assert!((scaled[0].x() - (-1.0)).abs() < 1e-9);
    assert!((scaled[0].y() - (-1.0)).abs() < 1e-9);
    assert!((scaled[1].x() - 0.0).abs() < 1e-9);
    assert!((scaled[1].y() - 0.0).abs() < 1e-9);
    assert!((scaled[2].x() - 1.0).abs() < 1e-9);
    assert!((scaled[2].y() - 1.0).abs() < 1e-9);
}

#[test]
fn unit_compute_given_function_length_and_finite_values() {
    let pts = compute_given_function("1/x", -1.0, 1.0).expect("should evaluate 1/x");
    assert_eq!(pts.len(), 1000);
    assert!(pts.iter().all(|(x, y)| x.is_finite() && y.is_finite()));
}

#[test]
fn unit_compute_derivative_returns_non_empty_expression() {
    let der = compute_derivative("x^2").expect("should differentiate x^2");
    assert!(!der.is_empty());
}

// // ============================================================================
// // TESTY KOMPONENTOWE (współpraca wielu metod i stanów wewnątrz komponentu)
// // ============================================================================

#[test]
fn component_function_points_roots_zoom_and_offset() {
    let mut func = Function::new("x".to_string());
    func.set_start(-10.0);
    func.set_end(10.0);
    func.set_top(10.0);
    func.set_bot(-10.0);

    func.to_points().expect("to_points should succeed");
    func.calc_roots().expect("calc_roots should succeed");

    assert_eq!(func.points_normalised().len(), 1000);
    assert!(!func.roots().is_empty());


    let before_y = compute_given_function(&func.function(), func.start(), func.end())
        .unwrap()[0]
        .1;
    func.zoom(0.5).expect("zoom should succeed");
    let after_zoom_y = compute_given_function(&func.function(), func.start(), func.end())
        .unwrap()[0]
        .1;
    assert_ne!(before_y, after_zoom_y);

    func.add_offset(0.2, 0.1).expect("add_offset should succeed");
	let after_offset_y = compute_given_function(&func.function(), func.start(), func.end())
        .unwrap()[0]
        .1;
	
    assert_ne!(after_zoom_y, after_offset_y);
}

#[test]
fn component_function_errors_without_range() {
    let mut func = Function::new("x^2".to_string());
    assert!(func.to_points().is_err());
    assert!(func.zoom(0.5).is_err());
    assert!(func.add_offset(1.0, 1.0).is_err());
}

// #[wasm_bindgen_test]
// fn component_mathematician_full_calculation_flow() {
    // let mut math = Mathematician::new("x^2".to_string());
    // math.set_start(-5.0);
    // math.set_end(5.0);
    // math.set_x0(1.0);

    // math.calc_derivatives()
        // .expect("calc_derivatives should succeed");
    // assert!(!math.derivative().is_empty());
    // assert!(!math.second_derivative().is_empty());

    // math.to_points().expect("to_points should succeed");
    // assert_eq!(math.points_normalised_function().len(), 1000);
    // assert_eq!(math.points_normalised_derivative().len(), 1000);
    // assert_eq!(math.points_normalised_second_derivative().len(), 1000);
    // assert_eq!(math.tangent_function_points().len(), 1000);
// }

// #[wasm_bindgen_test]
// fn component_evaluate_function_produces_js_array() {
    // let arr =
        // evaluate_function("x^2", -2.0, 2.0, 0.0).expect("evaluate_function should succeed");
    // assert_eq!(arr.length(), 1000);
// }
