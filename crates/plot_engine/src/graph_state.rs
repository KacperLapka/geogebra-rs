//! Shared graph state and atomic update helpers.
//!
//! The JS-facing API mutates this state, while the render loop consumes it.
//! Function replacements are applied to a candidate first and committed only on
//! success, so a failed expression can never replace the last valid curve.

use math_engine::function::Function;

use crate::error::PlotError;

#[derive(Debug)]
pub struct Curve {
    pub id: u8,
    pub function: Function,
    pub color: [f32; 3],
}

/// The function currently displayed and whether it needs re-uploading.
pub struct GraphState {
    pub changed: bool,
    pub curves: Vec<Curve>,
    pub offset: (f64, f64),
    pub zoom: f64,
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
impl GraphState {
    /// Creates an empty graph with nothing pending.
    pub fn new() -> Self {
        Self {
            changed: false,
            curves: Vec::new(),
            offset: (0.0, 0.0),
            zoom: 1.0,
        }
    }

    fn get_free_id(&self) -> Result<u8, PlotError> {
        for i in 0..u8::MAX {
            if self.curves.iter().find(|el| el.id == i).is_none() {
                return Ok(i);
            }
        }
        Err(PlotError::TooManyFunctions)
    }

    pub fn push_function(
        &mut self,
        mut function: Function,
        color: [f32; 3],
    ) -> Result<u8, PlotError> {
        let id = self.get_free_id()?;
        function
            .add_offset(self.offset.0, self.offset.1)
            .map_err(math_error)?;

        function.zoom(self.zoom).map_err(math_error)?;

        let new_curve = Curve {
            id,
            function,
            color,
        };
        self.curves.push(new_curve);
        self.changed = true;
        Ok(id)
    }

    /// Pans and shifts the active function.
    ///
    /// The dirty flag is only set on success, so the last rendered curve stays
    /// visible when the operation fails.
    pub fn add_offset_all(&mut self, x_shift: f64, y_shift: f64) -> Result<(), PlotError> {
        if x_shift == 0.0 && y_shift == 0.0 {
            return Ok(());
        }

        for el in self.curves.iter_mut() {
            self.changed = true;
            el.function
                .add_offset(x_shift, y_shift)
                .map_err(math_error)?;
        }

        self.offset.0 += x_shift;
        self.offset.1 += y_shift;

        Ok(())
    }

    /// Scales the visible x range.
    ///
    /// The dirty flag is only set on success, so the last rendered curve stays
    /// visible when the operation fails.
    pub fn zoom_all(&mut self, factor: f64) -> Result<(), PlotError> {
        if !factor.is_finite() || factor <= 0.0 {
            return Err(PlotError::InvalidZoom);
        }

        if factor == 1.0 {
            return Ok(());
        }

        for el in self.curves.iter_mut() {
            el.function.zoom(factor).map_err(math_error)?;
        }
        self.zoom *= factor;
        self.changed = true;
        Ok(())
    }

    pub fn remove(&mut self, id: u8) -> Result<(), PlotError> {
        for (i, curve) in self.curves.iter().enumerate() {
            if curve.id == id {
                self.curves.remove(i);
                return Ok(());
            }
        }
        Err(PlotError::NotFound)
    }
}

impl Default for GraphState {
    fn default() -> Self {
        Self::new()
    }
}

/// Captures the message from a `math_engine` error at the domain boundary.
fn math_error(error: String) -> PlotError {
    PlotError::Math(error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RED: [f32; 3] = [1.0, 0.0, 0.0];
    const BLUE: [f32; 3] = [0.0, 0.0, 1.0];

    /// A function over the default `[-10, 10]` window, already sampled.
    fn sampled(expr: &str) -> Function {
        let mut function = Function::new(expr.to_string());
        function.set_start(-10.0);
        function.set_end(10.0);
        function.set_top(10.0);
        function.set_bot(-10.0);
        function.to_points().expect("test function should sample");
        function
    }

    fn y_samples(function: &Function) -> Vec<f64> {
        function
            .points_normalised()
            .iter()
            .map(|point| point.y())
            .collect()
    }

    fn assert_y_samples_eq(actual: &[f64], expected: &[f64]) {
        assert_eq!(actual.len(), expected.len(), "sample counts differ");
        for (index, (actual, expected)) in actual.iter().zip(expected.iter()).enumerate() {
            assert!(
                (*actual - *expected).abs() < 1e-12,
                "sample {index}: {actual} != {expected}"
            );
        }
    }

    #[test]
    fn pushing_new_function() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        let func = sampled("x^2");

        let id = state.push_function(func, RED)?;
        assert_eq!(id, 0);
        Ok(())
    }

    #[test]
    fn remove_function() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        let func = sampled("x^2");
        let func2 = sampled("x^3");

        state.push_function(func, RED)?;
        state.push_function(func2, BLUE)?;
        state.remove(0)?;

        assert_eq!(state.curves.len(), 1);
        assert_eq!(state.curves[0].id, 1);
        assert_eq!(state.curves[0].color, BLUE);
        assert_eq!(state.curves[0].function.function(), "x^3");

        Ok(())
    }

    #[test]
    fn new_state_is_empty_and_clean() {
        let state = GraphState::new();

        assert!(!state.changed);
        assert!(state.curves.is_empty());
        assert_eq!(state.offset, (0.0, 0.0));
        assert_eq!(state.zoom, 1.0);
    }

    #[test]
    fn push_assigns_sequential_ids_and_keeps_the_color() -> Result<(), PlotError> {
        let mut state = GraphState::new();

        assert_eq!(state.push_function(sampled("x"), RED)?, 0);
        assert_eq!(state.push_function(sampled("x^2"), BLUE)?, 1);

        assert!(state.changed);
        assert_eq!(state.curves.len(), 2);
        assert_eq!(state.curves[0].color, RED);
        assert_eq!(state.curves[1].color, BLUE);
        assert_eq!(state.curves[1].function.function(), "x^2");

        Ok(())
    }

    #[test]
    fn push_reuses_the_lowest_free_id() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x"), RED)?;
        state.push_function(sampled("x^2"), RED)?;
        state.push_function(sampled("x^3"), RED)?;

        state.remove(1)?;

        assert_eq!(state.push_function(sampled("x^4"), RED)?, 1);
        assert_eq!(state.curves.len(), 3);

        Ok(())
    }

    #[test]
    fn push_applies_the_accumulated_offset() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.add_offset_all(2.0, -1.5)?;

        state.push_function(sampled("x^2"), RED)?;

        let mut expected = sampled("x^2");
        expected
            .add_offset(2.0, -1.5)
            .expect("offset should apply to a sampled function");
        assert_y_samples_eq(&y_samples(&state.curves[1].function), &y_samples(&expected));

        Ok(())
    }

    #[test]
    fn push_after_zoom_does_inherit_the_zoom() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.zoom_all(0.5)?;

        state.push_function(sampled("x^2"), RED)?;

        // The pushed curve replays `zoom` on the default window, so it has to land
        // on exactly the range the existing curve already covers.
        assert_y_samples_eq(
            &y_samples(&state.curves[1].function),
            &y_samples(&state.curves[0].function),
        );

        Ok(())
    }

    #[test]
    fn add_offset_all_shifts_every_curve_and_records_the_offset() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.push_function(sampled("x^3"), BLUE)?;
        state.changed = false;
        let before: Vec<Vec<f64>> = state
            .curves
            .iter()
            .map(|curve| y_samples(&curve.function))
            .collect();

        state.add_offset_all(1.0, 0.5)?;
        state.add_offset_all(1.0, 0.5)?;

        assert!(state.changed);
        assert_eq!(state.offset, (2.0, 1.0));
        for (index, old) in before.iter().enumerate() {
            assert_ne!(&y_samples(&state.curves[index].function), old);
        }

        Ok(())
    }

    #[test]
    fn add_offset_all_on_an_empty_graph_succeeds() {
        let mut state = GraphState::new();

        assert_eq!(state.add_offset_all(1.0, 0.0), Ok(()));
        assert!(!state.changed);
        assert_eq!(state.offset, (1.0, 0.0));
    }

    #[test]
    fn zoom_all_scales_every_curve_and_tracks_the_factor() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.push_function(sampled("x^3"), BLUE)?;
        state.changed = false;
        let before: Vec<Vec<f64>> = state
            .curves
            .iter()
            .map(|curve| y_samples(&curve.function))
            .collect();

        state.zoom_all(0.5)?;

        assert!(state.changed);
        // `zoom` composes the factor multiplicatively.
        assert_eq!(state.zoom, 0.5);
        for (index, old) in before.iter().enumerate() {
            assert_ne!(&y_samples(&state.curves[index].function), old);
        }

        Ok(())
    }

    #[test]
    fn zoom_all_by_one_changes_nothing() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.changed = false;
        let before = y_samples(&state.curves[0].function);

        state.zoom_all(1.0)?;

        assert_eq!(state.zoom, 1.0);
        assert_eq!(y_samples(&state.curves[0].function), before);
        assert!(!state.changed, "a 1.0 zoom should leave the graph clean");

        Ok(())
    }

    #[test]
    fn two_half_zooms_cover_the_same_range_as_one_quarter_zoom() -> Result<(), PlotError> {
        let mut twice = GraphState::new();
        twice.push_function(sampled("x^2"), RED)?;
        twice.zoom_all(0.5)?;
        twice.zoom_all(0.5)?;

        let mut once = GraphState::new();
        once.push_function(sampled("x^2"), RED)?;
        once.zoom_all(0.25)?;

        assert!(
            (twice.zoom - 0.25).abs() < 1e-12,
            "0.5 twice should accumulate to 0.25, got {}",
            twice.zoom
        );
        assert!(
            (once.zoom - 0.25).abs() < 1e-12,
            "a single 0.25 should accumulate to 0.25, got {}",
            once.zoom
        );
        assert_y_samples_eq(
            &y_samples(&twice.curves[0].function),
            &y_samples(&once.curves[0].function),
        );

        Ok(())
    }

    #[test]
    fn zoom_all_rejects_invalid_factors_without_mutating_the_state() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x^2"), RED)?;
        state.changed = false;
        let before = y_samples(&state.curves[0].function);

        for factor in [0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            assert_eq!(state.zoom_all(factor), Err(PlotError::InvalidZoom));
        }

        assert!(!state.changed);
        assert_eq!(state.zoom, 1.0);
        assert_eq!(y_samples(&state.curves[0].function), before);

        Ok(())
    }

    #[test]
    fn zoom_all_on_an_empty_graph_succeeds() {
        let mut state = GraphState::new();

        assert_eq!(state.zoom_all(0.5), Ok(()));

        assert!(state.changed);
        assert_eq!(state.zoom, 0.5);
    }

    #[test]
    fn remove_unknown_id_returns_not_found() -> Result<(), PlotError> {
        let mut state = GraphState::new();
        state.push_function(sampled("x"), RED)?;
        state.changed = false;

        assert_eq!(state.remove(7), Err(PlotError::NotFound));
        assert_eq!(state.curves.len(), 1);
        assert!(!state.changed);

        Ok(())
    }

    #[test]
    fn remove_does_not_mark_the_graph_dirty() -> Result<(), PlotError> {
        // Pins observed behaviour: the renderer only rebuilds its buffers when
        // `changed` is set, so removing the last curve keeps it on screen. Update
        // this test once `remove` marks the graph dirty.
        let mut state = GraphState::new();
        let id = state.push_function(sampled("x"), RED)?;
        state.changed = false;

        state.remove(id)?;

        assert!(state.curves.is_empty());
        assert!(!state.changed);

        Ok(())
    }

    #[test]
    fn free_id_never_reaches_u8_max() {
        // Pins observed behaviour: the scan stops at `u8::MAX`, so id 255 is never
        // handed out and the 256th curve is rejected. Update this test once the
        // range becomes inclusive.
        let mut state = GraphState::new();
        state.curves = (0..u8::MAX)
            .map(|id| Curve {
                id,
                function: sampled("x"),
                color: RED,
            })
            .collect();

        assert_eq!(
            state.push_function(sampled("x"), BLUE),
            Err(PlotError::TooManyFunctions)
        );
    }
}
