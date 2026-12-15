use super::function::Function;
use super::*;


// // ============================================================================
// Unit tests
// // ============================================================================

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
    assert_eq!(der.is_empty(), false);
}

#[test]
fn unit_scale_points_custom_bounds_and_y_offset() {
    let input = vec![(-5.0, 0.0), (5.0, 10.0)];
    let scaled = scale_points(&input, -5.0, 5.0, -0.25, 10.0, 0.0);

    assert_eq!(scaled.len(), 2);
    assert!((scaled[0].x() - (-1.0)).abs() < 1e-9);
    assert!((scaled[0].y() - (-1.25)).abs() < 1e-9);
    assert!((scaled[1].x() - 1.0).abs() < 1e-9);
    assert!((scaled[1].y() - 0.75).abs() < 1e-9);
}

#[test]
fn unit_compute_given_function_invalid_expression_returns_err() {
    let err = compute_given_function("x + * ???", -1.0, 1.0);
    assert!(err.is_err());
}

#[test]
fn unit_compute_given_function_degenerate_ranges() {
    let equal_bounds = compute_given_function("x + 1", 3.0, 3.0).expect("should handle start == end");
    assert_eq!(equal_bounds.len(), 1000);
    assert!(equal_bounds.iter().all(|(x, y)| x.is_finite() && y.is_finite()));

    let reversed_bounds =
        compute_given_function("x", 5.0, -5.0).expect("should handle start > end");
    assert_eq!(reversed_bounds.len(), 1000);
    assert!(reversed_bounds.iter().all(|(x, y)| x.is_finite() && y.is_finite()));
}

#[test]
fn unit_compute_derivative_invalid_expression_returns_err() {
    let err = compute_derivative("x + * ???");
    assert!(err.is_err());
}


// // ============================================================================
// Component tests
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


#[test]
fn component_evaluate_function_inner_evaluates_scales_and_errors() {
    let pts = evaluate_function_inner("x^2", -2.0, 2.0, 0.0)
        .expect("evaluate_function_inner should succeed for valid expression");

    assert_eq!(pts.len(), 1000);
    assert!(pts.iter().all(|p| p.x().is_finite() && p.y().is_finite()));

    let shifted = evaluate_function_inner("x^2", -2.0, 2.0, 0.5)
        .expect("evaluate_function_inner should succeed with y_offset");

    assert_eq!(shifted.len(), 1000);
    assert!((shifted[0].y() - (pts[0].y() + 0.5)).abs() < 1e-9);

    let err = evaluate_function_inner("1/0 + ???", -2.0, 2.0, 0.0);
    assert!(err.is_err());
}



#[test]
fn component_function_calc_roots_no_roots_and_clears_previous() {
    let mut func = Function::new("x".to_string());
    func.set_start(-10.0);
    func.set_end(10.0);
    func.to_points().expect("to_points should succeed");
    func.calc_roots().expect("calc_roots should succeed");
    assert!(!func.roots().is_empty());

    let mut no_root_func = Function::new("x^2 + 5".to_string());
    no_root_func.set_start(-10.0);
    no_root_func.set_end(10.0);
    no_root_func.to_points().expect("to_points should succeed");
    no_root_func.calc_roots().expect("calc_roots should succeed");
    assert!(no_root_func.roots().is_empty());
}

#[test]
fn component_function_calc_roots_on_empty_points_is_ok() {
    let mut func = Function::new("x".to_string());
    func.calc_roots()
        .expect("calc_roots on empty points should return Ok");
    assert!(func.roots().is_empty());
}

#[test]
fn component_function_zoom_and_offset_update_ranges() {
    let mut func = Function::new("x^2".to_string());
    func.set_start(-10.0);
    func.set_end(10.0);
    func.set_top(10.0);
    func.set_bot(-10.0);
    func.to_points().expect("to_points should succeed");

    func.zoom(0.5).expect("zoom should succeed");
    assert!((func.start() - (-5.0)).abs() < 1e-9);
    assert!((func.end() - 5.0).abs() < 1e-9);
    assert!((func.top() - 5.0).abs() < 1e-9);
    assert!((func.bot() - (-5.0)).abs() < 1e-9);

    func.add_offset(2.0, -1.5).expect("add_offset should succeed");
    assert!((func.start() - (-3.0)).abs() < 1e-9);
    assert!((func.end() - 7.0).abs() < 1e-9);
    assert!((func.y_offset() - (-1.5)).abs() < 1e-9);
    assert_eq!(func.points_normalised().len(), 1000);
}

#[test]
fn component_function_partial_range_errors() {
    let mut only_start = Function::new("x".to_string());
    only_start.set_start(-5.0);
    assert!(only_start.to_points().is_err());
    assert!(only_start.zoom(0.5).is_err());
    assert!(only_start.add_offset(1.0, 0.0).is_err());

    let mut only_end = Function::new("x".to_string());
    only_end.set_end(5.0);
    assert!(only_end.to_points().is_err());
    assert!(only_end.zoom(0.5).is_err());
    assert!(only_end.add_offset(1.0, 0.0).is_err());
}

#[test]
fn component_function_custom_top_bot_affects_scaling() {
    let mut func = Function::new("x".to_string());
    func.set_start(-10.0);
    func.set_end(10.0);
    func.set_top(20.0);
    func.set_bot(0.0);

    func.to_points().expect("to_points should succeed");
    let pts = func.points_normalised();
    assert_eq!(pts.len(), 1000);
    assert!((pts[0].y() - (-2.0)).abs() < 1e-9);
}
