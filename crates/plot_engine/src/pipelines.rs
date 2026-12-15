//! Vertex layout and render pipeline construction.
//!
//! Both the grid and the curve share the same [`Vertex`] format and shader;
//! they differ only in primitive topology.

/// Number of `f32` components in a vertex position.
const POSITION_COMPONENTS: usize = 3;

/// A clip-space position paired with a solid colour.
#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Vertex {
    /// Position in normalised device coordinates (`[-1, 1]` on both axes).
    pub position: [f32; 3],
    /// RGB colour with components in `[0, 1]`.
    pub color: [f32; 3],
}

impl Vertex {
    /// Describes the [`Vertex`] memory layout to wgpu.
    pub fn desc() -> wgpu::VertexBufferLayout<'static> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Vertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x3,
                },
                wgpu::VertexAttribute {
                    offset: std::mem::size_of::<[f32; POSITION_COMPONENTS]>()
                        as wgpu::BufferAddress,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x3,
                },
            ],
        }
    }
}

/// Builds a render pipeline that draws [`Vertex`] values with the given topology.
///
/// The pipeline uses the shader in `shader.wgsl`, writes to `format`, and has no
/// bind groups because the plot only needs per-vertex data.
pub fn create_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    topology: wgpu::PrimitiveTopology,
    label: &str,
) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("Shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("shader.wgsl").into()),
    });

    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("Render Pipeline Layout"),
        bind_group_layouts: &[],
        immediate_size: 0,
    });

    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: &[Some(Vertex::desc())],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::REPLACE),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            polygon_mode: wgpu::PolygonMode::Fill,
            unclipped_depth: false,
            conservative: false,
        },
        depth_stencil: None,
        multisample: wgpu::MultisampleState {
            count: 1,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        multiview_mask: None,
        cache: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Byte size of one `[f32; 3]` payload, the size of both attributes.
    const VEC3_BYTES: wgpu::BufferAddress = std::mem::size_of::<[f32; 3]>() as wgpu::BufferAddress;

    #[test]
    fn stride_matches_the_vertex_size() {
        // `desc()` hard-codes the stride; it has to agree with the struct the
        // bytes actually come from.
        assert_eq!(
            Vertex::desc().array_stride,
            std::mem::size_of::<Vertex>() as wgpu::BufferAddress
        );
    }

    #[test]
    fn position_is_the_first_attribute() {
        let attribute = Vertex::desc().attributes[0];

        assert_eq!(
            attribute.offset,
            std::mem::offset_of!(Vertex, position) as wgpu::BufferAddress
        );
        assert_eq!(attribute.shader_location, 0);
        assert_eq!(attribute.format, wgpu::VertexFormat::Float32x3);
    }

    #[test]
    fn color_follows_the_position() {
        // Ties `desc()`'s hard-coded offset to the struct instead of repeating it.
        let attribute = Vertex::desc().attributes[1];

        assert_eq!(
            attribute.offset,
            std::mem::offset_of!(Vertex, color) as wgpu::BufferAddress
        );
        assert_eq!(attribute.shader_location, 1);
        assert_eq!(attribute.format, wgpu::VertexFormat::Float32x3);
    }

    #[test]
    fn attributes_tile_the_stride_without_gaps_or_overlap() {
        let layout = Vertex::desc();
        let [position, color] = [layout.attributes[0], layout.attributes[1]];

        assert_eq!(position.offset + VEC3_BYTES, color.offset);
        assert_eq!(color.offset + VEC3_BYTES, layout.array_stride);
    }
}
