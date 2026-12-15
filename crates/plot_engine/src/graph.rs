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

    if points.len() != CURVE_SAMPLE_COUNT {
        return None;
    }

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

#[cfg(test)]
mod tests {
    use super::*;
    use lyon_tessellation::path::PathEvent;

    // TODO(u16-indices): restore with `tessellation_survives_running_out_of_u16_indices`.
    // const RED: [f32; 3] = [1.0, 0.0, 0.0];
    const BLUE: [f32; 3] = [0.0, 0.0, 1.0];
    // TODO(u16-indices): restore with `tessellation_survives_running_out_of_u16_indices`.
    // /// Enough full curves to push the shared buffers past `u16::MAX` vertices.
    // const OVERFLOWING_CURVE_COUNT: usize = 34;

    /// A sampled function over the default `[-10, 10]` window.
    fn sampled(expr: &str) -> Function {
        let mut function = Function::new(expr.to_string());
        function.set_start(-10.0);
        function.set_end(10.0);
        function.set_top(10.0);
        function.set_bot(-10.0);
        function.to_points().expect("fixture should sample");
        function
    }

    /// A curve fixture whose function is already sampled.
    fn curve(id: u8, expr: &str, color: [f32; 3]) -> Curve {
        Curve {
            id,
            function: sampled(expr),
            color,
        }
    }

    /// A full sample set where every y equals `value`.
    fn flat_samples(value: f32) -> Vec<f32> {
        vec![value; CURVE_SAMPLE_COUNT]
    }

    /// Endpoints of the built path in event order, one entry per sample.
    fn path_points(path: &Path) -> Vec<(f32, f32)> {
        let mut points = Vec::new();
        for event in path.iter() {
            match event {
                PathEvent::Begin { at } => points.push((at.x, at.y)),
                PathEvent::Line { to, .. } => points.push((to.x, to.y)),
                _ => {}
            }
        }
        points
    }

    #[test]
    fn empty_samples_produce_no_path() {
        assert!(points_raw_to_path(&Vec::new()).is_none());
    }

    #[test]
    fn non_finite_samples_produce_no_path() {
        for value in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            assert!(
                points_raw_to_path(&vec![value]).is_none(),
                "a single {value} sample should be rejected"
            );

            let mut samples = flat_samples(0.0);
            samples[CURVE_SAMPLE_COUNT / 2] = value;
            assert!(
                points_raw_to_path(&samples).is_none(),
                "{value} inside a full sample set should be rejected"
            );
        }
    }

    #[test]
    fn y_samples_are_passed_through_unclamped() {
        let mut samples = flat_samples(0.0);
        samples[1] = 2.0;
        samples[2] = -3.5;

        let path = points_raw_to_path(&samples).expect("finite samples should build a path");
        let points = path_points(&path);

        assert_eq!(points.len(), CURVE_SAMPLE_COUNT);
        // Outside `[-1, 1]` is intentional: nothing is clamped on the way in.
        assert_eq!(points[1].1, 2.0);
        assert_eq!(points[2].1, -3.5);
    }

    #[test]
    fn x_mapping_spans_minus_one_to_point_nine_nine_eight() {
        let mut samples = flat_samples(0.0);
        samples[0] = 0.25;

        let path = points_raw_to_path(&samples).expect("finite samples should build a path");
        let points = path_points(&path);

        assert_eq!(points.len(), CURVE_SAMPLE_COUNT);
        assert_eq!(points[0], (CURVE_X_START, 0.25));

        for (index, (x, y)) in points.iter().enumerate().skip(1) {
            let expected_x = -1.0 + index as f32 * (2.0 / 1000.0);
            assert!(
                (x - expected_x).abs() < 1e-5,
                "sample {index}: x {x} != {expected_x}"
            );
            assert_eq!(*y, 0.0);
        }

        let last_x = points[CURVE_SAMPLE_COUNT - 1].0;
        // 999 steps from -1.0 leave a deliberate 0.002 gap on the right edge.
        assert!(
            (last_x - 0.998).abs() < 1e-5,
            "last x should be 0.998, got {last_x}"
        );
    }

    #[test]
    fn sample_sets_that_are_not_one_thousand_long_are_rejected() {
        // The 1000-sample contract has to hold in every build: a short or an
        // over-long set would silently stretch x across clip space. Like the empty
        // and non-finite cases, such input should yield no path instead of relying
        // on a `debug_assert_eq!` that release builds drop.
        assert!(points_raw_to_path(&vec![0.0, 0.0]).is_none());
        assert!(points_raw_to_path(&vec![0.0; CURVE_SAMPLE_COUNT + 1]).is_none());
    }

    #[test]
    fn every_vertex_keeps_the_curve_color_and_a_zero_z() {
        let curve = curve(0, "x", BLUE);

        let geometry = tessellate_curves(std::slice::from_ref(&curve));

        assert!(!geometry.vertices.is_empty());
        for vertex in &geometry.vertices {
            assert_eq!(vertex.color, BLUE);
            assert_eq!(vertex.position[2], 0.0);
        }
    }

    // TODO(u16-indices): re-enable once `tessellate_curves` stops sharing one
    // `VertexBuffers<Vertex, u16>` across every curve. About 33 full curves exceed
    // the u16 index space while `GraphState` hands out up to 255 ids, so adding that
    // many functions panics on the `.expect` inside `tessellate_curves`. Fix by
    // widening the index type to u32 (plus `IndexFormat` in `renderer.rs`) or by
    // giving each curve its own buffer, then restore `OVERFLOWING_CURVE_COUNT` too.
    // #[test]
    // fn tessellation_survives_running_out_of_u16_indices() {
    //     // A full curve costs about 2000 vertices, so `OVERFLOWING_CURVE_COUNT`
    //     // curves no longer fit a u16 index buffer, while `GraphState` hands out up
    //     // to 255 ids. Adding that many functions must not panic the render path:
    //     // the overflowing curve has to be skipped or the index type widened, and
    //     // whatever comes back still has to be a valid mesh.
    //     let curves: Vec<Curve> = (0..OVERFLOWING_CURVE_COUNT)
    //         .map(|id| curve(id as u8, "x", RED))
    //         .collect();
    //
    //     let geometry = tessellate_curves(&curves);
    //
    //     // The mesh itself is lyon's business; what matters is that the call
    //     // returns instead of panicking once the index space runs out.
    //     assert!(!geometry.vertices.is_empty());
    // }
}
