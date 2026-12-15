#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

//! Typed errors returned by the plot engine.
//!
//! The graph and engine layers use this enum internally. The WASM boundary
//! converts it into a JavaScript `Error`, using [`PlotError::code`] as the
//! error's `name` and [`PlotError::to_string`] as its `message`.

use std::fmt;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::JsValue;

/// Something the plot engine refused or failed to do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlotError {
    /// The function expression was empty or whitespace-only.
    EmptyFunction,
    /// The requested x range was not finite or not ascending.
    InvalidRange,
    /// The zoom factor was not finite or not positive.
    InvalidZoom,
    /// The color was not between 0 and 255 or array not 3 elements.
    InvalidColor,
    /// An offset or zoom was requested before a function was loaded.
    NoFunctionLoaded,
    /// `math_engine` failed to differentiate or sample the function.
    Math(String),
    /// The graph state was already mutably borrowed.
    StateBusy,
    /// The browser window could not be accessed.
    WindowUnavailable,
    /// The browser document could not be accessed.
    DocumentUnavailable,
    /// No element existed with the requested canvas id.
    CanvasNotFound(String),
    /// The element with the requested id was not a canvas.
    NotACanvas,
    /// The winit event loop could not be created.
    EventLoop(String),
    /// Too many functions
    TooManyFunctions,
    /// Requested function not found
    NotFound,
}

impl PlotError {
    /// Stable identifier exposed as `error.name` in JavaScript.
    pub fn code(&self) -> &'static str {
        match self {
            Self::EmptyFunction => "EmptyFunction",
            Self::InvalidRange => "InvalidRange",
            Self::InvalidZoom => "InvalidZoom",
            Self::InvalidColor => "InvalidColor",
            Self::NoFunctionLoaded => "NoFunctionLoaded",
            Self::Math(_) => "MathError",
            Self::StateBusy => "StateBusy",
            Self::WindowUnavailable => "WindowUnavailable",
            Self::DocumentUnavailable => "DocumentUnavailable",
            Self::CanvasNotFound(_) => "CanvasNotFound",
            Self::NotACanvas => "NotACanvas",
            Self::EventLoop(_) => "EventLoopError",
            Self::TooManyFunctions => "TooManyFunctions",
            Self::NotFound => "NotFound",
        }
    }
}

impl fmt::Display for PlotError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyFunction => write!(formatter, "function expression is empty"),
            Self::InvalidRange => {
                write!(
                    formatter,
                    "range must be finite and start must be less than end"
                )
            }
            Self::InvalidZoom => {
                write!(
                    formatter,
                    "zoom factor must be finite and greater than zero"
                )
            }
            Self::InvalidColor => write!(
                formatter,
                "color not in range 0 and 255 or array not 3 element"
            ),
            Self::NoFunctionLoaded => write!(formatter, "no function has been loaded yet"),
            Self::Math(message) => write!(formatter, "math engine error: {message}"),
            Self::StateBusy => write!(formatter, "graph state is already borrowed"),
            Self::WindowUnavailable => write!(formatter, "failed to get the browser window"),
            Self::DocumentUnavailable => write!(formatter, "failed to get the browser document"),
            Self::CanvasNotFound(id) => write!(formatter, "failed to find canvas with id `{id}`"),
            Self::NotACanvas => write!(
                formatter,
                "the element with the requested id is not a canvas"
            ),
            Self::EventLoop(message) => {
                write!(formatter, "failed to create the event loop: {message}")
            }
            Self::TooManyFunctions => write!(formatter, "too many functions"),
            Self::NotFound => write!(formatter, "requested function not found"),
        }
    }
}

impl std::error::Error for PlotError {}

#[cfg(target_arch = "wasm32")]
impl From<PlotError> for JsValue {
    fn from(error: PlotError) -> Self {
        let js_error = js_sys::Error::new(&error.to_string());
        js_error.set_name(error.code());
        js_error.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every variant, with a representative payload for the data-carrying ones.
    ///
    /// The order matches [`EXPECTED_CODES`].
    fn all_variants() -> Vec<PlotError> {
        vec![
            PlotError::EmptyFunction,
            PlotError::InvalidRange,
            PlotError::InvalidZoom,
            PlotError::InvalidColor,
            PlotError::NoFunctionLoaded,
            PlotError::Math("boom".to_string()),
            PlotError::StateBusy,
            PlotError::WindowUnavailable,
            PlotError::DocumentUnavailable,
            PlotError::CanvasNotFound("plot".to_string()),
            PlotError::NotACanvas,
            PlotError::EventLoop("nope".to_string()),
            PlotError::TooManyFunctions,
            PlotError::NotFound,
        ]
    }

    /// The stable identifiers in the same order as [`all_variants`].
    const EXPECTED_CODES: [&str; 14] = [
        "EmptyFunction",
        "InvalidRange",
        "InvalidZoom",
        "InvalidColor",
        "NoFunctionLoaded",
        "MathError",
        "StateBusy",
        "WindowUnavailable",
        "DocumentUnavailable",
        "CanvasNotFound",
        "NotACanvas",
        "EventLoopError",
        "TooManyFunctions",
        "NotFound",
    ];

    fn sample_payloads() -> Vec<(PlotError, &'static str)> {
        vec![
            (PlotError::Math("boom".to_string()), "boom"),
            (PlotError::CanvasNotFound("plot".to_string()), "plot"),
            (PlotError::EventLoop("nope".to_string()), "nope"),
        ]
    }

    #[test]
    fn code_maps_every_variant_to_its_expected_identifier() {
        let variants = all_variants();
        assert_eq!(
            variants.len(),
            EXPECTED_CODES.len(),
            "the variant list and the expected codes drifted apart"
        );

        for (error, expected) in variants.iter().zip(EXPECTED_CODES) {
            assert_eq!(error.code(), expected, "unexpected code for {error:?}");
        }
    }

    #[test]
    fn code_is_pairwise_unique_across_all_variants() {
        // `code()` becomes `error.name` in JavaScript, so two variants sharing a
        // code would make them indistinguishable to the frontend.
        let codes: Vec<&'static str> = all_variants().iter().map(PlotError::code).collect();

        for (index, code) in codes.iter().enumerate() {
            for (other_index, other) in codes.iter().enumerate().skip(index + 1) {
                assert_ne!(
                    code, other,
                    "codes {index} and {other_index} collide on {code:?}"
                );
            }
        }
    }

    #[test]
    fn display_is_non_empty_for_every_variant() {
        for error in all_variants() {
            let message = error.to_string();
            assert!(!message.is_empty(), "{error:?} rendered an empty message");
        }
    }

    #[test]
    fn display_mentions_the_payload_of_data_carrying_variants() {
        for (error, payload) in sample_payloads() {
            let message = error.to_string();
            assert!(
                message.contains(payload),
                "{error:?} rendered {message:?}, which omits {payload:?}"
            );
        }
    }

    #[test]
    fn plot_error_implements_std_error() {
        // The only non-derived trait of the group: `Clone`, `Debug`, `PartialEq`
        // and `Eq` come from `#[derive]` and need no test of their own.
        fn assert_error<T: std::error::Error>() {}
        assert_error::<PlotError>();
    }
}
