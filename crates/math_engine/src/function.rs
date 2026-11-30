use crate::{PointResult, compute_given_function, scale_points};
use formulac::Builder;
use num_complex::Complex;
use symb_anafis::diff;
use wasm_bindgen::{JsValue, prelude::wasm_bindgen};

#[wasm_bindgen]
pub struct Function {
    function: String,
    points_normalised: Vec<PointResult>,
    start: Option<f64>,
    end: Option<f64>,
    y_offset: f64,
}

#[wasm_bindgen]
impl Function {
    pub fn new(function: String) -> Function {
        Function {
            function,
            points_normalised: Vec::new(),
            start: None,
            end: None,
            y_offset: 0.0,
        }
    }

    pub fn to_points(&mut self) -> Result<(), JsValue> {
        let start = self
            .start
            .ok_or_else(|| JsValue::from_str("Start range has not been set!"))?;
        let end = self
            .end
            .ok_or_else(|| JsValue::from_str("End range has not been set!"))?;

        let points = compute_given_function(&self.function, start, end)
            .map_err(|err| JsValue::from_str(&err))?;
        self.points_normalised = scale_points(&points, start, end, self.y_offset);

        Ok(())
    }

    pub fn add_offset(&mut self, x_shift: f64, y_shift: f64) -> Result<(), JsValue> {
        if let Some(s) = self.start.as_mut() {
            *s += x_shift;
        } else {
            return Err(JsValue::from_str("Start range not set!"));
        }

        if let Some(e) = self.end.as_mut() {
            *e += x_shift;
        } else {
            return Err(JsValue::from_str("End range not set!"));
        }

        self.y_offset += y_shift;
        self.to_points()?;
        Ok(())
    }

    pub fn zoom(&mut self, factor: f64) -> Result<(), JsValue> {
        let start = self
            .start
            .ok_or_else(|| JsValue::from_str("Start range has not been set!"))?;
        let end = self
            .end
            .ok_or_else(|| JsValue::from_str("End range has not been set!"))?;

        let center = (start + end) / 2.0;
        let half_width = (end - start) * factor / 2.0;

        self.start = Some(center - half_width);
        self.end = Some(center + half_width);

        self.to_points()?;
        Ok(())
    }
}
