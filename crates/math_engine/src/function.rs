use crate::{PointResult, compute_given_function, scale_points};
use formulac::Builder;
use num_complex::Complex;
use symb_anafis::diff;
use wasm_bindgen::{JsValue, prelude::wasm_bindgen};

#[wasm_bindgen]
pub struct Function {
    function: String,
    points_normalised: Vec<PointResult>,
    roots: Vec<f64>,
    start: Option<f64>,
    end: Option<f64>,
    y_offset: f64,
    top: f64,
    bot: f64,
}


#[cfg(test)]
impl Function {
    pub(crate) fn start(&self) -> f64 {
        self.start.unwrap_or_default()
    }

    pub(crate) fn end(&self) -> f64 {
        self.end.unwrap_or_default()
    }

    pub(crate) fn y_offset(&self) -> f64 {
        self.y_offset
    }

    pub(crate) fn top(&self) -> f64 {
        self.top
    }

    pub(crate) fn bot(&self) -> f64 {
        self.bot
    }
}


#[wasm_bindgen]
impl Function {
    #[wasm_bindgen(setter)]
    pub fn set_start(&mut self, start: f64) {
        self.start = Some(start)
    }

    #[wasm_bindgen(setter)]
    pub fn set_end(&mut self, end: f64) {
        self.end = Some(end)
    }

    #[wasm_bindgen(setter)]
    pub fn set_top(&mut self, top: f64) {
        self.top = top
    }

    #[wasm_bindgen(setter)]
    pub fn set_bot(&mut self, bot: f64) {
        self.bot = bot
    }

    #[wasm_bindgen(setter)]
    pub fn set_y_offset(&mut self, y_offset: f64) {
        self.y_offset = y_offset
    }
}

#[wasm_bindgen]
impl Function {
    #[wasm_bindgen(getter)]
    pub fn points_normalised(&self) -> Vec<PointResult> {
        self.points_normalised.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn roots(&self) -> Vec<f64> {
        self.roots.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn function(&self) -> String {
        self.function.clone()
    }
}

#[wasm_bindgen]
impl Function {
	
	//the name that shows up in js is the one in the wasm_bindgen block below
	#[wasm_bindgen(js_name = to_points)]
	pub fn js_to_points(&mut self) -> Result<(), JsValue> {
		self.to_points()
			.map_err(|err| JsValue::from_str(&err))
	}

	#[wasm_bindgen(js_name = zoom)]
    pub fn js_zoom(&mut self, factor: f64) -> Result<(), JsValue> {
        self.zoom(factor).map_err(|err| JsValue::from_str(&err))
    }

    #[wasm_bindgen(js_name = add_offset)]
    pub fn js_add_offset(&mut self, x_shift: f64, y_shift: f64) -> Result<(), JsValue> {
        self.add_offset(x_shift, y_shift)
            .map_err(|err| JsValue::from_str(&err))
    }
}

#[wasm_bindgen]
impl Function {
    #[wasm_bindgen(constructor)]
    pub fn new(function: String) -> Function {
        Function {
            function,
            points_normalised: Vec::new(),
            roots: Vec::new(),
            start: None,
            end: None,
            y_offset: 0.0,
            top: 10.0,
            bot: -10.0,
        }
    }

    pub fn to_points(&mut self) -> Result<(), String> {
        let start = self
            .start
            .ok_or_else(|| "Start range has not been set!".to_string())?;
        let end = self
            .end
            .ok_or_else(|| "End range has not been set!".to_string())?;

        let points = compute_given_function(&self.function, start, end)?;
        self.points_normalised =
            scale_points(&points, start, end, self.y_offset, self.top, self.bot);

        Ok(())
    }

    pub fn add_offset(&mut self, x_shift: f64, y_shift: f64) -> Result<(), String> {
        if let Some(s) = self.start.as_mut() {
            *s += x_shift;
        } else {
            return Err("Start range not set".to_string());
        }

        if let Some(e) = self.end.as_mut() {
            *e += x_shift;
        } else {
            return Err("End range not set!".to_string());
        }

        self.y_offset += y_shift;
        self.to_points()?;
        Ok(())
    }

    pub fn zoom(&mut self, factor: f64) -> Result<(), String> {
        let start = self
            .start
            .ok_or_else(|| "Start range has not been set!".to_string())?;
        let end = self
            .end
            .ok_or_else(|| "End range has not been set!".to_string())?;

        let center_x = (start + end) / 2.0;
        let half_width = (end - start) * factor / 2.0;

        let center_y = (self.bot + self.top) / 2.0;
        let half_height = (self.top - self.bot) * factor / 2.0;

        self.start = Some(center_x - half_width);
        self.end = Some(center_x + half_width);

        self.top = center_y + half_height;
        self.bot = center_y - half_height;

        self.to_points()?;
        Ok(())
    }

    pub fn compute_derivative(expr_str: &str) -> Result<String, JsValue> {
        let derivative = diff(expr_str.to_string(), "x".to_string(), Some(&[]), None)
            .map_err(|err| JsValue::from_str(&format!("Derivation error: {:?}", err)))?;
        Ok(derivative)
    }

    pub fn calc_roots(&mut self) -> Result<(), JsValue> {
        self.roots.clear();

        let tolerance = 0.0001;

        let pts = &self.points_normalised;

        let len = pts.len();
        if len == 0 {
            return Ok(());
        }

        for i in 0..len {
            let p1 = &pts[i];

            if p1.y.abs() < tolerance {
                self.roots.push(p1.x);
            }
        }
        Ok(())
    }
}
