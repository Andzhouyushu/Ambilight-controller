use xcap::image::RgbaImage;

use crate::types::{Edge, Rgb, Settings};

fn edge_to_uv(edge: Edge, t: f32) -> (f32, f32) {
    match edge {
        Edge::Left => (0.0, 1.0 - t),
        Edge::Top => (t, 0.0),
        Edge::Right => (1.0, t),
        Edge::Bottom => (1.0 - t, 1.0),
    }
}

fn process_color(r: f32, g: f32, b: f32, s: &Settings) -> Rgb {
    // 1. RGB 独立增益
    let mut r = r * s.gain_r;
    let mut g = g * s.gain_g;
    let mut b = b * s.gain_b;

    // 2. 色温映射：6500K 为中性，偏暖加红减蓝，偏冷反之
    let temp = s.color_temperature.clamp(2500.0, 10000.0);
    let temp_factor = (temp - 6500.0) / 3500.0; // -1.14 ~ +1.0
    r *= (1.0 - temp_factor * 0.18).clamp(0.65, 1.35);
    b *= (1.0 + temp_factor * 0.18).clamp(0.65, 1.35);

    // 3. 对比度
    let c = s.contrast;
    r = (r - 0.5) * c + 0.5;
    g = (g - 0.5) * c + 0.5;
    b = (b - 0.5) * c + 0.5;

    // 4. 饱和度
    let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let sat = s.saturation;
    r = luma + (r - luma) * sat;
    g = luma + (g - luma) * sat;
    b = luma + (b - luma) * sat;

    r = r.clamp(0.0, 1.0);
    g = g.clamp(0.0, 1.0);
    b = b.clamp(0.0, 1.0);

    let maxc = r.max(g).max(b);
    if maxc < s.dead_zone {
        return Rgb::default();
    }

    let curve = |v: f32| -> f32 {
        if v <= 0.0 {
            return 0.0;
        }
        let v = if s.min_brightness > 0.0 {
            v.max(s.min_brightness)
        } else {
            v
        };
        let curved = match s.gamma_mode.as_str() {
            "linear" => v,
            "perceptual" => v.sqrt(),
            _ => v.powf(1.0 / s.gamma.max(0.1)),
        };
        (curved * s.max_brightness * s.brightness).clamp(0.0, 1.0)
    };

    let mut out_r = curve(r) * 255.0;
    let mut out_g = curve(g) * 255.0;
    let mut out_b = curve(b) * 255.0;

    // 5. 简单抖动，减少低亮色带
    if s.dithering {
        let n = ((r * 12.9898 + g * 78.233 + b * 37.719).sin() * 43758.5453)
            .rem_euclid(1.0)
            - 0.5;
        out_r += n;
        out_g += n;
        out_b += n;
    }

    Rgb {
        r: out_r.round().clamp(0.0, 255.0) as u8,
        g: out_g.round().clamp(0.0, 255.0) as u8,
        b: out_b.round().clamp(0.0, 255.0) as u8,
    }
}

pub fn sample_leds(img: &RgbaImage, s: &Settings) -> Vec<Rgb> {
    let w = img.width() as f32;
    let h = img.height() as f32;
    if w <= 1.0 || h <= 1.0 {
        return Vec::new();
    }

    let (il, ir, it, ib) = if s.inset_enabled {
        (
            s.inset_left as f32,
            s.inset_right as f32,
            s.inset_top as f32,
            s.inset_bottom as f32,
        )
    } else {
        (0.0, 0.0, 0.0, 0.0)
    };

    let x_min = il.min(w - 1.0);
    let x_max = (w - 1.0 - ir).max(x_min);
    let y_min = it.min(h - 1.0);
    let y_max = (h - 1.0 - ib).max(y_min);

    let mult = s.sample_multiplier.clamp(1, 8) as usize;

    let mut out = Vec::with_capacity(s.total_leds());

    for seg in &s.segments {
        if seg.count == 0 {
            continue;
        }
        let start = seg.start.clamp(0.0, 1.0);
        let end = seg.end.clamp(0.0, 1.0);
        if (end - start).abs() < 1e-4 {
            continue;
        }

        let count = seg.count;
        for i in 0..count {
            let f0 = i as f32 / count as f32;
            let f1 = (i + 1) as f32 / count as f32;
            let (t0, t1) = if seg.reverse {
                (end - f0 * (end - start), end - f1 * (end - start))
            } else {
                (start + f0 * (end - start), start + f1 * (end - start))
            };
            let lo = t0.min(t1);
            let hi = t0.max(t1);

            let mut sum = [0.0f32; 3];
            for j in 0..mult {
                let frac = (j as f32 + 0.5) / mult as f32;
                let t = lo + frac * (hi - lo);
                let (mut u, mut v) = edge_to_uv(seg.edge, t);

                if s.mirror_h {
                    u = 1.0 - u;
                }
                if s.mirror_v {
                    v = 1.0 - v;
                }

                let x = (x_min + u * (x_max - x_min))
                    .round()
                    .clamp(0.0, w - 1.0) as u32;
                let y = (y_min + v * (y_max - y_min))
                    .round()
                    .clamp(0.0, h - 1.0) as u32;

                let p = img.get_pixel(x, y);
                sum[0] += p[0] as f32;
                sum[1] += p[1] as f32;
                sum[2] += p[2] as f32;
            }

            let inv = 1.0 / (mult as f32 * 255.0);
            out.push(process_color(sum[0] * inv, sum[1] * inv, sum[2] * inv, s));
        }
    }

    if s.reverse_all {
        out.reverse();
    }
    out
}

pub fn spatial_smooth(input: &[Rgb], mode: u8) -> Vec<Rgb> {
    let n = input.len();
    if n < 2 || mode == 0 {
        return input.to_vec();
    }

    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        if mode == 1 {
            let p = if i > 0 { input[i - 1] } else { input[i] };
            let c = input[i];
            let nx = if i + 1 < n { input[i + 1] } else { input[i] };
            out.push(Rgb {
                r: ((p.r as u16 + 2 * c.r as u16 + nx.r as u16) / 4) as u8,
                g: ((p.g as u16 + 2 * c.g as u16 + nx.g as u16) / 4) as u8,
                b: ((p.b as u16 + 2 * c.b as u16 + nx.b as u16) / 4) as u8,
            });
        } else {
            let idx = |k: isize| -> usize {
                (i as isize + k).clamp(0, (n - 1) as isize) as usize
            };
            let p2 = input[idx(-2)];
            let p1 = input[idx(-1)];
            let c = input[i];
            let n1 = input[idx(1)];
            let n2 = input[idx(2)];
            let wsum = 9u32;
            let r = (p2.r as u32 + 2 * p1.r as u32 + 3 * c.r as u32 + 2 * n1.r as u32 + n2.r as u32) / wsum;
            let g = (p2.g as u32 + 2 * p1.g as u32 + 3 * c.g as u32 + 2 * n1.g as u32 + n2.g as u32) / wsum;
            let b = (p2.b as u32 + 2 * p1.b as u32 + 3 * c.b as u32 + 2 * n1.b as u32 + n2.b as u32) / wsum;
            out.push(Rgb {
                r: r as u8,
                g: g as u8,
                b: b as u8,
            });
        }
    }
    out
}

pub fn ema_smooth(prev: &[Rgb], curr: &[Rgb], alpha: f32) -> Vec<Rgb> {
    let a = alpha.clamp(0.05, 1.0);
    if prev.len() != curr.len() || a >= 0.999 {
        return curr.to_vec();
    }
    curr.iter()
        .zip(prev.iter())
        .map(|(c, p)| Rgb {
            r: (p.r as f32 * (1.0 - a) + c.r as f32 * a).round() as u8,
            g: (p.g as f32 * (1.0 - a) + c.g as f32 * a).round() as u8,
            b: (p.b as f32 * (1.0 - a) + c.b as f32 * a).round() as u8,
        })
        .collect()
}

pub fn lerp_leds(a: &[Rgb], b: &[Rgb], t: f32) -> Vec<Rgb> {
    if a.len() != b.len() || !(0.0..=1.0).contains(&t) {
        return b.to_vec();
    }
    a.iter()
        .zip(b.iter())
        .map(|(x, y)| Rgb {
            r: (x.r as f32 + (y.r as f32 - x.r as f32) * t).round() as u8,
            g: (x.g as f32 + (y.g as f32 - x.g as f32) * t).round() as u8,
            b: (x.b as f32 + (y.b as f32 - x.b as f32) * t).round() as u8,
        })
        .collect()
}