#![cfg(target_arch = "wasm32")]

//! JavaScript-facing WASM API.
//!
//! `PlotEngine` is the single owner of the graph state from JavaScript's point
//! of view. Its methods update that state and ask the winit event loop to
//! redraw; the renderer lives inside the event loop and never touches a global.
//! Every update follows `math_engine`'s 1000-sample contract.
//!
//! Errors cross the boundary as JavaScript `Error` objects. `error.name` is the
//! stable `PlotError::code` value and `error.message` is the human-readable
//! description.

use std::cell::RefCell;
use std::rc::Rc;

use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use winit::event_loop::EventLoop;
use winit::event_loop::EventLoopProxy;
use winit::platform::web::EventLoopExtWebSys;

use math_engine::function::Function;

use crate::app::{App, UserEvent};
use crate::error::PlotError;
use crate::graph_state::GraphState;

fn rgb_to_color(rgb: Vec<f32>) -> Result<[f32; 3], PlotError> {
    for channel in rgb.iter() {
        if *channel < 0.0 || *channel > 255.0 || !channel.is_finite() {
            return Err(PlotError::InvalidColor);
        }
    }
    match rgb.as_slice() {
        [r, g, b] => Ok([r / 255.0, g / 255.0, b / 255.0]),
        _ => Err(PlotError::InvalidColor),
    }
}

/// Handle that owns the JS-visible graph state and drives the plot window.
#[wasm_bindgen]
pub struct PlotEngine {
    graph_state: Rc<RefCell<GraphState>>,
    proxy: EventLoopProxy<UserEvent>,
}

#[wasm_bindgen]
impl PlotEngine {
    /// Creates the engine and starts the winit event loop for the canvas.
    ///
    /// Call this once per page. `canvasId` is the DOM id of the canvas element.
    #[wasm_bindgen(constructor)]
    #[allow(non_snake_case)]
    pub fn new(canvasId: &str) -> Result<PlotEngine, PlotError> {
        console_error_panic_hook::set_once();
        let _ = console_log::init_with_level(log::Level::Info);

        let window = web_sys::window().ok_or(PlotError::WindowUnavailable)?;
        let document = window.document().ok_or(PlotError::DocumentUnavailable)?;
        let canvas = document
            .get_element_by_id(canvasId)
            .ok_or_else(|| PlotError::CanvasNotFound(canvasId.to_owned()))?;
        let canvas = canvas
            .dyn_into::<web_sys::HtmlCanvasElement>()
            .map_err(|_| PlotError::NotACanvas)?;

        let event_loop = EventLoop::<UserEvent>::with_user_event()
            .build()
            .map_err(|error| PlotError::EventLoop(error.to_string()))?;
        let proxy = event_loop.create_proxy();
        let graph_state = Rc::new(RefCell::new(GraphState::new()));

        let app = App::new(proxy.clone(), Rc::clone(&graph_state), canvas);
        event_loop.spawn_app(app);

        Ok(Self { graph_state, proxy })
    }

    // Add function to the graph
    #[wasm_bindgen(js_name = "addToGraph")]
    pub fn add_to_graph(
        &mut self,
        function: Function,
        color: Option<Vec<f32>>,
    ) -> Result<u8, PlotError> {
        let color = rgb_to_color(color.unwrap_or(vec![255.0, 0.0, 0.0]))?;
        let id = self.with_state(|state| state.push_function(function, color))?;
        self.request_redraw();
        Ok(id)
    }

    #[wasm_bindgen(js_name = "zoom")]
    pub fn zoom(&mut self, factor: f64) -> Result<(), PlotError> {
        self.with_state(|state| state.zoom_all(factor))?;
        self.request_redraw();
        Ok(())
    }

    #[wasm_bindgen(js_name = "addOffset")]
    pub fn add_offset(
        &mut self,
        #[wasm_bindgen(js_name = xShift)] x_shift: f64,
        #[wasm_bindgen(js_name = yShift)] y_shift: f64,
    ) -> Result<(), PlotError> {
        self.with_state(|state| state.add_offset_all(x_shift, y_shift))?;
        self.request_redraw();
        Ok(())
    }

    // Remove function from displaying on the graph
    #[wasm_bindgen(js_name = "removeFromGraph")]
    pub fn remove_from_graph(&mut self, id: u8) -> Result<(), PlotError> {
        self.with_state(|state| state.remove(id))?;
        Ok(())
    }

    // Lists Functions with id in a format (id, function string)
    #[wasm_bindgen(js_name = "listFunctions")]
    pub fn list_functions(&self) -> Result<Vec<FunctionDescriptor>, PlotError> {
        self.with_state(|state| {
            Ok(state
                .curves
                .iter()
                .map(|curve| FunctionDescriptor {
                    id: curve.id,
                    function: curve.function.function(),
                })
                .collect::<Vec<_>>())
        })
    }

    /// Borrows the graph state once per operation.
    fn with_state<T>(
        &self,
        update: impl FnOnce(&mut GraphState) -> Result<T, PlotError>,
    ) -> Result<T, PlotError> {
        let mut state = self
            .graph_state
            .try_borrow_mut()
            .map_err(|_| PlotError::StateBusy)?;
        update(&mut state)
    }

    /// Wakes the event loop so the renderer picks up the pending change.
    fn request_redraw(&self) {
        if self.proxy.send_event(UserEvent::Redraw).is_err() {
            log::error!("event loop closed; cannot request a redraw");
        }
    }
}

#[wasm_bindgen]
#[derive(Clone)]
pub struct FunctionDescriptor {
    pub id: u8,
    #[wasm_bindgen(readonly, getter_with_clone)]
    pub function: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    use wasm_bindgen_test::*;

    /// Colors are compared after one division by 255, so f32 rounding is expected.
    const TOLERANCE: f32 = 1e-6;

    fn assert_color_eq(actual: [f32; 3], expected: [f32; 3]) {
        for (index, (actual, expected)) in actual.iter().zip(expected.iter()).enumerate() {
            assert!(
                (actual - expected).abs() < TOLERANCE,
                "component {index}: {actual} != {expected}"
            );
        }
    }

    /// Converts a `PlotError` into the JavaScript object seen across the boundary.
    fn js_error(error: PlotError) -> js_sys::Error {
        let value: JsValue = error.into();
        value
            .dyn_into::<js_sys::Error>()
            .expect("PlotError should convert into a js_sys::Error")
    }

    #[wasm_bindgen_test]
    fn rgb_to_color_scales_the_primaries() -> Result<(), PlotError> {
        assert_color_eq(rgb_to_color(vec![255.0, 0.0, 0.0])?, [1.0, 0.0, 0.0]);
        assert_color_eq(rgb_to_color(vec![0.0, 0.0, 0.0])?, [0.0, 0.0, 0.0]);
        Ok(())
    }

    #[wasm_bindgen_test]
    fn rgb_to_color_divides_by_255() -> Result<(), PlotError> {
        assert_color_eq(rgb_to_color(vec![51.0, 102.0, 153.0])?, [0.2, 0.4, 0.6]);
        Ok(())
    }

    #[wasm_bindgen_test]
    fn rgb_to_color_rejects_arrays_that_are_not_three_elements() {
        for rgb in [Vec::new(), vec![255.0, 0.0], vec![255.0, 0.0, 0.0, 0.0]] {
            let length = rgb.len();
            assert_eq!(
                rgb_to_color(rgb),
                Err(PlotError::InvalidColor),
                "a {length}-element color should be rejected"
            );
        }
    }

    #[wasm_bindgen_test]
    fn rgb_to_color_rejects_components_outside_the_byte_range() {
        // `PlotError::InvalidColor` documents components between 0 and 255, so a
        // negative or over-range component must be refused instead of being scaled
        // into an out-of-gamut colour.
        for rgb in [
            vec![-5.0, 300.0, 0.0],
            vec![0.0, 0.0, 255.5],
            vec![f32::NAN, 0.0, 0.0],
        ] {
            let described = rgb.clone();
            assert_eq!(
                rgb_to_color(rgb),
                Err(PlotError::InvalidColor),
                "color {described:?} should be rejected"
            );
        }
    }

    #[wasm_bindgen_test]
    fn math_error_converts_to_a_js_error() {
        let error = js_error(PlotError::Math("boom".to_string()));
        let message = String::from(error.message());

        assert_eq!(String::from(error.name()), "MathError");
        assert!(
            message.contains("boom"),
            "message `{message}` should mention the cause"
        );
    }

    #[wasm_bindgen_test]
    fn canvas_not_found_error_converts_to_a_js_error() {
        let error = js_error(PlotError::CanvasNotFound("plot".to_string()));
        let message = String::from(error.message());

        assert_eq!(String::from(error.name()), "CanvasNotFound");
        assert!(
            message.contains("plot"),
            "message `{message}` should mention the canvas id"
        );
    }
}
