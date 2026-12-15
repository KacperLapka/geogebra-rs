//! Pure geometry for the plotted curve.
//!
//! `math_engine` produces exactly [`CURVE_SAMPLE_COUNT`] (1000) y samples per
//! function. Each sample is mapped from the fixed `[-10, 10]` math window into
//! clip space, so y values outside that window can fall outside `[-1, 1]` and
//! are not clamped here. Sample x coordinates span `-1.0` to `0.998`, stepping
//! by `2.0 / 1000`. This module turns those samples into a lyon path and
//! tessellates it into vertices that the GPU can draw as a triangle list.

use lyon_tessellation::math::point;
use lyon_tessellation::path::Path;
use lyon_tessellation::{
    BuffersBuilder, StrokeOptions, StrokeTessellator, StrokeVertex, VertexBuffers,
};
use math_engine::function::Function;

use crate::graph_state::Curve;
use crate::pipelines::Vertex;

/// Number of samples produced by `math_engine`; the path contract expects this
/// exact count.
pub const CURVE_SAMPLE_COUNT: usize = 1000;
/// Clip-space x coordinate of the first sample.
const CURVE_X_START: f32 = -1.0;
/// Horizontal distance between consecutive samples in clip space.
const CURVE_X_STEP: f32 = 2.0 / CURVE_SAMPLE_COUNT as f32;
/// Stroke width of the curve in clip-space units.
const CURVE_WIDTH: f32 = 0.008;

/// Converts y samples into a polyline spanning clip space.
///
/// The x coordinates run from `-1.0` to `0.998` for the full 1000-sample set.
/// Returns `None` when the input is empty or contains a non-finite y value,
/// letting the renderer keep an empty scene instead of uploading invalid
/// geometry.
fn function_to_path(function: &Function) -> Option<Path> {
    let points = function
        .points_normalised()
        .iter()
        .map(|el| el.y() as f32)
        .collect();
    points_raw_to_path(&points)
}

pub fn points_raw_to_path(points: &Vec<f32>) -> Option<Path> {
    if points.is_empty() || points.iter().any(|y| !y.is_finite()) {
        return None;
    }

    debug_assert_eq!(
        points.len(),
        CURVE_SAMPLE_COUNT,
        "expected {} curve samples, got {}",
        CURVE_SAMPLE_COUNT,
        points.len()
    );

    // `split_first` is the explicit empty-input guard: no samples, no path.
    let (first, rest) = points.split_first()?;

    let mut builder = Path::builder();
    builder.begin(point(CURVE_X_START, *first));

    for (index, y) in rest.iter().enumerate() {
        // The first sample is at index 0, so `rest` starts at index 1.
        let x = CURVE_X_START + (index + 1) as f32 * CURVE_X_STEP;
        builder.line_to(point(x, *y));
    }

    builder.end(false);
    Some(builder.build())
}

pub fn tessellate_curves(curves: &[Curve]) -> VertexBuffers<Vertex, u16> {
    let mut geometry = VertexBuffers::new();
    let mut tessellator = StrokeTessellator::new();

    for curve in curves.iter() {
        if let Some(p) = function_to_path(&curve.function) {
            tessellator
                .tessellate_path(
                    &p,
                    &StrokeOptions::default().with_line_width(CURVE_WIDTH),
                    &mut BuffersBuilder::new(&mut geometry, |vertex: StrokeVertex| Vertex {
                        position: [vertex.position().x, vertex.position().y, 0.0],
                        color: curve.color,
                    }),
                )
                .expect("curve tessellation should not fail for a valid path");
        }
    }

    geometry
}
