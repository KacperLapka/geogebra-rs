//! Shared graph state and atomic update helpers.
//!
//! The JS-facing API mutates this state, while the render loop consumes it.
//! Function replacements are applied to a candidate first and committed only on
//! success, so a failed expression can never replace the last valid curve.

use math_engine::function::Function;
use wasm_bindgen::JsValue;

use crate::error::PlotError;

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
            zoom: 0.0,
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

    pub fn add_function(
        &mut self,
        build: impl FnOnce() -> Result<Function, PlotError>,
        color: [f32; 3],
    ) -> Result<u8, PlotError> {
        let function = build()?;
        let id = self.get_free_id()?;
        let new_curve = Curve {
            id,
            function,
            color,
        };
        self.curves.push(new_curve);
        self.changed = true;
        Ok(id)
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
        if self.curves.is_empty() {
            return Err(PlotError::NoFunctionLoaded);
        }

        for el in self.curves.iter_mut() {
            el.function
                .add_offset(x_shift, y_shift)
                .map_err(math_error)?;
        }

        self.offset.0 += x_shift;
        self.offset.1 += y_shift;

        self.changed = true;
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

        for el in self.curves.iter_mut() {
            el.function.zoom(factor).map_err(math_error)?;
        }
        self.zoom += factor;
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
fn math_error(error: JsValue) -> PlotError {
    #[cfg(target_arch = "wasm32")]
    {
        PlotError::Math(
            error
                .as_string()
                .unwrap_or_else(|| "unknown math engine error".to_owned()),
        )
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = error;
        PlotError::Math("math engine error".to_owned())
    }
}
