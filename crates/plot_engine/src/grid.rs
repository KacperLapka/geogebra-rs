//! Static grid geometry.

use crate::pipelines::Vertex;

/// Number of grid intervals on each side of the origin.
const GRID_HALF_INTERVALS: i32 = 10;
/// Distance between adjacent grid lines in clip space.
const GRID_LINE_SPACING: f32 = 0.1;
/// Clip-space coordinate of the grid's outer edge.
const GRID_EXTENT: f32 = GRID_HALF_INTERVALS as f32 * GRID_LINE_SPACING;
/// Colour applied to every grid vertex.
const GRID_COLOR: [f32; 3] = [0.5, 0.5, 0.5];
/// Colour applied to axis
#[allow(dead_code)]
const AXIS_COLOR: [f32; 3] = [0.0, 0.0, 0.0];

/// Builds the grid as vertical and horizontal line segments spanning clip space.
///
/// The result is used with a `LineList` pipeline and never changes at runtime.
pub fn build_grid_vertices() -> Vec<Vertex> {
    let line_count = (GRID_HALF_INTERVALS * 2 + 1) as usize;
    let mut vertices = Vec::with_capacity(line_count * 4);

    for index in -GRID_HALF_INTERVALS..=GRID_HALF_INTERVALS {
        let offset = index as f32 * GRID_LINE_SPACING;
        for position in [
            [offset, -GRID_EXTENT, 0.0],
            [offset, GRID_EXTENT, 0.0],
            [-GRID_EXTENT, offset, 0.0],
            [GRID_EXTENT, offset, 0.0],
        ] {
            vertices.push(Vertex {
                position,
                color: GRID_COLOR,
            });
        }
    }

    vertices
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vertices emitted per offset: one vertical and one horizontal segment.
    const VERTICES_PER_OFFSET: usize = 4;
    /// Number of offsets the builder is expected to emit.
    const LINE_COUNT: usize = 2 * GRID_HALF_INTERVALS as usize + 1;
    /// Tolerance for offsets rebuilt from the documented `0.1` step.
    const EPSILON: f32 = 1e-6;

    /// Expected offset of the `index`-th line, spelled out independently of the
    /// builder so the arithmetic is not shared with the code under test.
    fn expected_offset(index: usize) -> f32 {
        -1.0 + index as f32 * 0.1
    }

    fn assert_close(actual: f32, expected: f32) {
        assert!(
            (actual - expected).abs() <= EPSILON,
            "{actual} is not within {} of {expected}",
            EPSILON
        );
    }

    fn assert_position(vertex: &Vertex, expected: [f32; 3]) {
        for (axis, (actual, expected)) in vertex.position.iter().zip(expected).enumerate() {
            assert!(
                (actual - expected).abs() <= EPSILON,
                "axis {axis}: {actual} != {expected}"
            );
        }
    }

    #[test]
    fn grid_emits_two_segments_per_offset() {
        let vertices = build_grid_vertices();

        assert_eq!(vertices.len(), LINE_COUNT * VERTICES_PER_OFFSET);
        assert_eq!(vertices.len(), 84);
    }

    #[test]
    fn grid_vertices_lie_in_the_clip_plane() {
        for (index, vertex) in build_grid_vertices().iter().enumerate() {
            assert_eq!(vertex.position[2], 0.0, "vertex {index} is not flat");
        }
    }

    #[test]
    fn grid_vertices_fill_clip_space_without_leaving_it() {
        let vertices = build_grid_vertices();
        let mut longest = 0.0f32;

        for vertex in &vertices {
            for coordinate in [vertex.position[0], vertex.position[1]] {
                assert!(
                    coordinate.abs() <= 1.0,
                    "coordinate {coordinate} leaves clip space"
                );
                longest = longest.max(coordinate.abs());
            }
        }

        assert_eq!(longest, 1.0, "the grid should touch the clip-space edge");
    }

    #[test]
    fn every_offset_draws_one_vertical_then_one_horizontal_segment() {
        let vertices = build_grid_vertices();
        let (chunks, remainder) = vertices.as_chunks::<VERTICES_PER_OFFSET>();

        assert!(
            remainder.is_empty(),
            "the buffer ends with a partial segment"
        );
        assert_eq!(chunks.len(), LINE_COUNT);

        for (index, chunk) in chunks.iter().enumerate() {
            let offset = expected_offset(index);
            assert_position(&chunk[0], [offset, -GRID_EXTENT, 0.0]);
            assert_position(&chunk[1], [offset, GRID_EXTENT, 0.0]);
            assert_position(&chunk[2], [-GRID_EXTENT, offset, 0.0]);
            assert_position(&chunk[3], [GRID_EXTENT, offset, 0.0]);
        }
    }

    #[test]
    fn offsets_run_from_minus_one_to_one_in_tenths() {
        let vertices = build_grid_vertices();
        // The first endpoint of the horizontal segment carries the offset on y.
        let offsets: Vec<f32> = (0..vertices.len() / VERTICES_PER_OFFSET)
            .map(|index| vertices[index * VERTICES_PER_OFFSET + 2].position[1])
            .collect();

        assert_eq!(offsets.len(), LINE_COUNT);
        assert_close(offsets[0], -1.0);
        assert_close(offsets[LINE_COUNT - 1], 1.0);
        for pair in offsets.windows(2) {
            assert_close(pair[1] - pair[0], 0.1);
        }
    }

    #[test]
    fn grid_lines_use_the_grid_color() {
        let vertices = build_grid_vertices();
        let (chunks, remainder) = vertices.as_chunks::<VERTICES_PER_OFFSET>();

        assert_eq!(remainder.len(), 0);
        for (index, chunk) in chunks.iter().enumerate() {
            let offset = expected_offset(index);
            let expected = GRID_COLOR;

            for vertex in chunk {
                assert_eq!(
                    vertex.color, expected,
                    "the line at offset {offset} has the wrong colour"
                );
            }
        }
    }
}
