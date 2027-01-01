use std::f32::consts::TAU;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rustfft::{num_complex::Complex, FftPlanner};
use wasapi::{
    get_default_device, initialize_mta, Direction, SampleType, StreamMode, WaveFormat,
};

use crate::types::{AppState, Edge, Rgb, Settings};

const NUM_BANDS: usize = 32;
const FFT_SIZE: usize = 1024;
const SAMPLE_RATE: f32 = 48000.0;
const FRAME_TIME: f32 = FFT_SIZE as f32 / SAMPLE_RATE;

struct AudioFxState {
    env_l: Vec<f32>,
    env_r: Vec<f32>,
    peak_l: Vec<f32>,
    peak_r: Vec<f32>,
    rms_l_smooth: f32,
    rms_r_smooth: f32,
    peak_l_smooth: f32,
    peak_r_smooth: f32,
    bass_avg: f32,
    beat_cooldown: u32,
    beat_pulse: f32,
    time: f32,
    wave_l: Vec<f32>,
    wave_r: Vec<f32>,
    meteor_buf: Vec<Rgb>,
    frame_counter: u64,
    last_effect: String,
}

impl AudioFxState {
    fn new() -> Self {
        Self {
            env_l: vec![0.0; NUM_BANDS],
            env_r: vec![0.0; NUM_BANDS],
            peak_l: vec![0.0; NUM_BANDS],
            peak_r: vec![0.0; NUM_BANDS],
            rms_l_smooth: 0.0,
            rms_r_smooth: 0.0,
            peak_l_smooth: 0.0,
            peak_r_smooth: 0.0,
            bass_avg: 0.0,
            beat_cooldown: 0,
            beat_pulse: 0.0,
            time: 0.0,
            wave_l: vec![0.0; 128],
            wave_r: vec![0.0; 128],
            meteor_buf: Vec::new(),
            frame_counter: 0,
            last_effect: String::new(),
        }
    }
}

fn band_avg(env: &[f32], a: usize, b: usize) -> f32 {
    let len = env.len();
    let a = a.min(len);
    let b = b.min(len);
    if b <= a {
        return 0.0;
    }
    env[a..b].iter().sum::<f32>() / (b - a) as f32
}

fn band_at(env: &[f32], p: f32) -> f32 {
    if env.is_empty() {
        return 0.0;
    }
    let p = p.clamp(0.0, 1.0);
    let f = p * (env.len() - 1) as f32;
    let i0 = f.floor() as usize;
    let i1 = (i0 + 1).min(env.len() - 1);
    let t = f - i0 as f32;
    env[i0] * (1.0 - t) + env[i1] * t
}

fn rms_of(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    (samples.iter().map(|x| x * x).sum::<f32>() / samples.len() as f32).sqrt()
}

fn downsample_wave(samples: &[f32], sens: f32) -> Vec<f32> {
    const TARGET: usize = 128;
    let mut out = Vec::with_capacity(TARGET);
    if samples.is_empty() {
        return vec![0.0; TARGET];
    }
    let step = (samples.len() as f32 / TARGET as f32).max(1.0);
    for i in 0..TARGET {
        let idx = ((i as f32 * step) as usize).min(samples.len() - 1);
        let v = (samples[idx] * sens * 1.4).clamp(-1.0, 1.0);
        out.push(v);
    }
    out
}

fn fft_channel_bands(samples: &[f32], fft: &dyn rustfft::Fft<f32>) -> [f32; NUM_BANDS] {
    let n = samples.len().min(fft.len());
    let mut buf: Vec<Complex<f32>> = vec![Complex::new(0.0, 0.0); fft.len()];
    for i in 0..n {
        let w = 0.5 - 0.5 * (TAU * i as f32 / (n.max(1) as f32)).cos();
        buf[i] = Complex::new(samples[i] * w, 0.0);
    }
    fft.process(&mut buf);

    let mut bands = [0.0f32; NUM_BANDS];
    let bin_hz = SAMPLE_RATE / FFT_SIZE as f32;
    let f_min = 25.0f32;
    let f_max = 16000.0f32;
    let ratio = f_max / f_min;

    for b in 0..NUM_BANDS {
        let f0 = f_min * ratio.powf(b as f32 / NUM_BANDS as f32);
        let f1 = f_min * ratio.powf((b + 1) as f32 / NUM_BANDS as f32);
        let i0 = ((f0 / bin_hz).floor() as usize).clamp(1, FFT_SIZE / 2 - 1);
        let i1 = ((f1 / bin_hz).ceil() as usize).clamp(i0 + 1, FFT_SIZE / 2);
        let mut sum = 0.0f32;
        for i in i0..i1 {
            sum += buf[i].norm_sqr();
        }
        let count = (i1 - i0).max(1) as f32;
        let amp = (sum / count).sqrt() * 4.0 / FFT_SIZE as f32;
        bands[b] = amp.clamp(0.0, 2.0);
    }
    bands
}

fn update_analysis(
    raw_l: &[f32; NUM_BANDS],
    raw_r: &[f32; NUM_BANDS],
    rms_l_raw: f32,
    rms_r_raw: f32,
    wave_l_samples: &[f32],
    wave_r_samples: &[f32],
    s: &Settings,
    state: &mut AudioFxState,
) {
    let attack = 0.55;
    let release = s.audio_decay.clamp(0.5, 0.98);
    let floor = s.audio_noise_floor.max(0.0);
    let sens = s.audio_sensitivity.clamp(0.1, 8.0);

    let gate = |v: f32| -> f32 {
        if v < floor {
            0.0
        } else {
            ((v - floor) * sens).clamp(0.0, 1.0)
        }
    };

    for i in 0..NUM_BANDS {
        let xl = gate(raw_l[i]);
        let xr = gate(raw_r[i]);

        let el = state.env_l[i];
        state.env_l[i] = if xl > el { el + (xl - el) * attack } else { el * release };
        let er = state.env_r[i];
        state.env_r[i] = if xr > er { er + (xr - er) * attack } else { er * release };

        if xl > state.peak_l[i] {
            state.peak_l[i] = xl;
        } else {
            state.peak_l[i] *= 0.96;
        }
        if xr > state.peak_r[i] {
            state.peak_r[i] = xr;
        } else {
            state.peak_r[i] *= 0.96;
        }
    }

    let rms_gate = |v: f32| -> f32 {
        if v < floor {
            0.0
        } else {
            ((v - floor) * sens * 1.3).clamp(0.0, 1.0)
        }
    };
    let xrl = rms_gate(rms_l_raw);
    let xrr = rms_gate(rms_r_raw);

    state.rms_l_smooth = if xrl > state.rms_l_smooth {
        state.rms_l_smooth + (xrl - state.rms_l_smooth) * 0.55
    } else {
        state.rms_l_smooth * release
    };
    state.rms_r_smooth = if xrr > state.rms_r_smooth {
        state.rms_r_smooth + (xrr - state.rms_r_smooth) * 0.55
    } else {
        state.rms_r_smooth * release
    };

    state.peak_l_smooth = if state.rms_l_smooth > state.peak_l_smooth {
        state.rms_l_smooth
    } else {
        state.peak_l_smooth * 0.97
    };
    state.peak_r_smooth = if state.rms_r_smooth > state.peak_r_smooth {
        state.rms_r_smooth
    } else {
        state.peak_r_smooth * 0.97
    };

    let bass_l = state.env_l[0..7].iter().sum::<f32>() / 7.0;
    let bass_r = state.env_r[0..7].iter().sum::<f32>() / 7.0;
    let bass = bass_l.max(bass_r);

    if state.beat_cooldown > 0 {
        state.beat_cooldown -= 1;
    }
    if bass > state.bass_avg * 1.35 + 0.04 && bass > floor && state.beat_cooldown == 0 {
        state.beat_pulse = 1.0;
        state.beat_cooldown = 8;
    } else {
        state.beat_pulse *= 0.88;
    }
    state.bass_avg = state.bass_avg * 0.94 + bass * 0.06;

    state.wave_l = downsample_wave(wave_l_samples, sens);
    state.wave_r = downsample_wave(wave_r_samples, sens);

    state.time += FRAME_TIME;
    state.frame_counter = state.frame_counter.wrapping_add(1);
}

fn lerp_u8(a: u8, b: u8, t: f32) -> u8 {
    let t = t.clamp(0.0, 1.0);
    (a as f32 + (b as f32 - a as f32) * t).round().clamp(0.0, 255.0) as u8
}

fn lerp_rgb(a: Rgb, b: Rgb, t: f32) -> Rgb {
    Rgb {
        r: lerp_u8(a.r, b.r, t),
        g: lerp_u8(a.g, b.g, t),
        b: lerp_u8(a.b, b.b, t),
    }
}

fn scale_rgb(c: Rgb, k: f32) -> Rgb {
    let k = k.clamp(0.0, 1.5);
    Rgb {
        r: (c.r as f32 * k).clamp(0.0, 255.0) as u8,
        g: (c.g as f32 * k).clamp(0.0, 255.0) as u8,
        b: (c.b as f32 * k).clamp(0.0, 255.0) as u8,
    }
}

fn max_rgb(a: Rgb, b: Rgb) -> Rgb {
    Rgb {
        r: a.r.max(b.r),
        g: a.g.max(b.g),
        b: a.b.max(b.b),
    }
}

fn scale_color(c: [u8; 3], amp: f32, s: &Settings) -> Rgb {
    let k = (amp.clamp(0.0, 1.5)
        * s.brightness.clamp(0.0, 2.0)
        * s.max_brightness.clamp(0.0, 2.0))
        .clamp(0.0, 1.5);
    scale_rgb(Rgb { r: c[0], g: c[1], b: c[2] }, k)
}

fn rgb_from_arr(c: [u8; 3]) -> Rgb {
    Rgb { r: c[0], g: c[1], b: c[2] }
}

fn palette_base(s: &Settings, p: f32) -> Rgb {
    let p = p.clamp(0.0, 1.0);
    let low = rgb_from_arr(s.audio_low_color);
    let mid = rgb_from_arr(s.audio_mid_color);
    let high = rgb_from_arr(s.audio_high_color);
    if p < 0.5 {
        lerp_rgb(low, mid, p * 2.0)
    } else {
        lerp_rgb(mid, high, (p - 0.5) * 2.0)
    }
}

fn hsv_to_rgb(h: f32, sat: f32, val: f32) -> Rgb {
    let h = h.rem_euclid(360.0);
    let c = val * sat;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = val - c;
    let (r, g, b) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };
    Rgb {
        r: ((r + m) * 255.0).clamp(0.0, 255.0) as u8,
        g: ((g + m) * 255.0).clamp(0.0, 255.0) as u8,
        b: ((b + m) * 255.0).clamp(0.0, 255.0) as u8,
    }
}

fn mix_cue_color(
    low: f32,
    mid: f32,
    high: f32,
    s: &Settings,
    p: f32,
    w_low: f32,
    w_mid: f32,
    w_high: f32,
) -> Rgb {
    let p = p.clamp(0.0, 1.0);
    let low_pos = (1.15 - 0.65 * p).clamp(0.25, 1.2);
    let high_pos = (0.45 + 0.75 * p).clamp(0.25, 1.2);

    let l = (low * w_low * low_pos * 1.3).clamp(0.0, 1.0);
    let m = (mid * w_mid * 0.95).clamp(0.0, 1.0);
    let h = (high * w_high * high_pos * 1.3).clamp(0.0, 1.0);

    let c_low = scale_color(s.audio_low_color, l, s);
    let c_mid = scale_color(s.audio_mid_color, m, s);
    let c_high = scale_color(s.audio_high_color, h, s);

    max_rgb(max_rgb(c_low, c_mid), c_high)
}

fn build_frame<F>(s: &Settings, mut f: F) -> Vec<Rgb>
where
    F: FnMut(usize, Edge, f32, usize, usize) -> Rgb,
{
    let total = s.total_leds();
    let mut out = Vec::with_capacity(total);
    let mut idx = 0usize;
    for (si, seg) in s.segments.iter().enumerate() {
        for j in 0..seg.count {
            let p = if seg.count > 1 {
                j as f32 / (seg.count - 1) as f32
            } else {
                0.0
            };
            out.push(f(idx, seg.edge, p, si, j));
            idx += 1;
        }
    }
    out
}

fn render_meteor_frame(s: &Settings, state: &mut AudioFxState) -> Vec<Rgb> {
    let total = s.total_leds();
    if total == 0 {
        return Vec::new();
    }
    if state.meteor_buf.len() != total {
        state.meteor_buf = vec![Rgb::default(); total];
    }

    let decay = s.audio_decay.clamp(0.72, 0.97);
    for c in state.meteor_buf.iter_mut() {
        *c = scale_rgb(*c, decay);
    }

    let speed = s.audio_speed.clamp(0.1, 4.0);
    let rms_mix = (state.rms_l_smooth + state.rms_r_smooth) * 0.5;
    let low_l = band_avg(&state.env_l, 0, 7);
    let low_r = band_avg(&state.env_r, 0, 7);
    let high_l = band_avg(&state.env_l, 18, 32);
    let high_r = band_avg(&state.env_r, 18, 32);

    let mut offset = 0usize;
    for seg in &s.segments {
        let count = seg.count;
        if count == 0 {
            continue;
        }
        let (rms_ch, low_ch, high_ch, color_p) = match seg.edge {
            Edge::Left => (state.rms_l_smooth, low_l, high_l, 0.25 + high_l * 0.5),
            Edge::Right => (state.rms_r_smooth, low_r, high_r, 0.35 + high_r * 0.5),
            _ => (rms_mix, (low_l + low_r) * 0.5, (high_l + high_r) * 0.5, (0.3 + (low_l + low_r) * 0.25).min(0.9)),
        };
        let base_speed = 12.0 * speed * (0.35 + rms_ch * 2.4 + low_ch * 0.8);
        let dir = if seg.reverse { -1.0 } else { 1.0 };
        let head_f = (state.time * base_speed * dir).rem_euclid(count as f32);
        let tail = ((3.0 + rms_ch * 12.0 + low_ch * 8.0 + high_ch * 4.0).round() as usize)
            .clamp(2, count.max(2));
        let base_col = palette_base(s, color_p);
        let head_amp = (rms_ch * 1.2 + low_ch * 0.55 + high_ch * 0.25).clamp(0.0, 1.25)
            * s.brightness
            * s.max_brightness;

        for j in 0..tail {
            let pos = (head_f - j as f32 * dir).rem_euclid(count as f32) as usize;
            if let Some(slot) = state.meteor_buf.get_mut(offset + pos) {
                let frac = 1.0 - j as f32 / tail as f32;
                let amp = (frac * frac * head_amp).clamp(0.0, 1.25);
                let c = scale_rgb(base_col, amp);
                *slot = max_rgb(*slot, c);
            }
        }
        offset += count;
    }

    if state.beat_pulse > 0.25 || (low_l + low_r) > 0.7 {
        let seed = state
            .frame_counter
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1);
        let r1 = ((seed >> 16) & 0xFFFF) as f32 / 65535.0;
        let r2 = ((seed >> 32) & 0xFFFF) as f32 / 65535.0;
        let pos = ((r1 * total as f32) as usize).min(total - 1);
        let c = scale_rgb(
            palette_base(s, 0.2 + r2 * 0.7),
            ((0.45 + state.beat_pulse * 0.7) * s.brightness * s.max_brightness).clamp(0.0, 1.25),
        );
        state.meteor_buf[pos] = max_rgb(state.meteor_buf[pos], c);
        if pos > 0 {
            state.meteor_buf[pos - 1] = max_rgb(state.meteor_buf[pos - 1], scale_rgb(c, 0.55));
        }
        if pos + 1 < total {
            state.meteor_buf[pos + 1] = max_rgb(state.meteor_buf[pos + 1], scale_rgb(c, 0.55));
        }
    }

    let mut out = state.meteor_buf.clone();
    if state.beat_pulse > 0.05 {
        let white = scale_rgb(
            Rgb { r: 255, g: 250, b: 240 },
            s.brightness * s.max_brightness,
        );
        for c in out.iter_mut() {
            *c = lerp_rgb(*c, white, (state.beat_pulse * 0.08).min(0.2));
        }
    }
    out
}

fn render_audio_frame(s: &Settings, state: &mut AudioFxState) -> Vec<Rgb> {
    let total = s.total_leds();
    if total == 0 {
        return Vec::new();
    }

    let effective_effect: &str = if s.mode == "game" {
        "game_cue"
    } else {
        s.audio_effect.as_str()
    };

    if state.meteor_buf.len() != total {
        state.meteor_buf = vec![Rgb::default(); total];
    }
    if state.last_effect != effective_effect {
        state.last_effect = effective_effect.to_string();
        state.meteor_buf.fill(Rgb::default());
        state.beat_pulse = 0.0;
    }

    if effective_effect == "meteor_audio" {
        let mut out = render_meteor_frame(s, state);
        if s.reverse_all {
            out.reverse();
        }
        return out;
    }

    let st: &AudioFxState = &*state;
    let speed = s.audio_speed.clamp(0.1, 4.0);
    let t_anim = st.time * speed;

    let env_mix: Vec<f32> = st
        .env_l
        .iter()
        .zip(st.env_r.iter())
        .map(|(a, b)| (a + b) * 0.5)
        .collect();
    let peak_mix: Vec<f32> = st
        .peak_l
        .iter()
        .zip(st.peak_r.iter())
        .map(|(a, b)| (a + b) * 0.5)
        .collect();
    let wave_mix: Vec<f32> = if st.wave_l.len() == st.wave_r.len() {
        st.wave_l
            .iter()
            .zip(st.wave_r.iter())
            .map(|(a, b)| (a + b) * 0.5)
            .collect()
    } else {
        st.wave_l.clone()
    };

    let rms_mix = (st.rms_l_smooth + st.rms_r_smooth) * 0.5;
    let low_l = band_avg(&st.env_l, 0, 7);
    let low_r = band_avg(&st.env_r, 0, 7);
    let mid_l = band_avg(&st.env_l, 7, 18);
    let mid_r = band_avg(&st.env_r, 7, 18);
    let high_l = band_avg(&st.env_l, 18, 32);
    let high_r = band_avg(&st.env_r, 18, 32);

    let mut out = match effective_effect {
        "spectrum_lr" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (amp, peak, rms_ch, pp) = match edge {
                Edge::Left => {
                    if s.audio_stereo_split {
                        (band_at(&st.env_l, p), band_at(&st.peak_l, p), st.rms_l_smooth, p)
                    } else {
                        (band_at(&env_mix, p), band_at(&peak_mix, p), rms_mix, p)
                    }
                }
                Edge::Right => {
                    let pp = 1.0 - p;
                    if s.audio_stereo_split {
                        (band_at(&st.env_r, pp), band_at(&st.peak_r, pp), st.rms_r_smooth, pp)
                    } else {
                        (band_at(&env_mix, pp), band_at(&peak_mix, pp), rms_mix, pp)
                    }
                }
                _ => {
                    let pp = if s.audio_mirror { (p * 2.0 - 1.0).abs() } else { p };
                    (band_at(&env_mix, pp), band_at(&peak_mix, pp), rms_mix, pp)
                }
            };
            let base = palette_base(s, pp);
            let bass_ch = match edge {
                Edge::Left => low_l,
                Edge::Right => low_r,
                _ => (low_l + low_r) * 0.5,
            };
            let energy = (amp * 0.95 + bass_ch * 0.18 + rms_ch * 0.12 + st.beat_pulse * 0.15 + 0.04)
                .clamp(0.04, 1.25);
            let mut col = scale_rgb(base, energy * s.brightness * s.max_brightness);
            if s.audio_peak_hold && peak > 0.1 && amp > peak * 0.65 {
                let white = scale_rgb(
                    Rgb { r: 255, g: 255, b: 255 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, white, 0.35);
            }
            col
        }),

        // 超大蜡烛火焰：底部红 -> 顶部黄，随风摆动，FFT/音频能量越大火苗越高
        "fire" => build_frame(s, |idx, edge, p, _si, _j| {
            let t = st.time * s.audio_speed.max(0.1);

            // 垂直位置 v：0 底部，1 顶部
            let v = match edge {
                Edge::Left => p,        // 左侧：下 -> 上
                Edge::Right => 1.0 - p, // 右侧：上 -> 下，p=0 是顶部
                Edge::Top => 1.0,       // 顶部最高
                Edge::Bottom => 0.0,
            };

            // 左右声道分别取能量，让火苗左右独立跳动；中间取平均
            let e_l = low_l * 0.85 + st.rms_l_smooth * 0.75 + st.beat_pulse * 0.35;
            let e_r = low_r * 0.85 + st.rms_r_smooth * 0.75 + st.beat_pulse * 0.35;
            let energy = match edge {
                Edge::Left => e_l,
                Edge::Right => e_r,
                _ => (e_l + e_r) * 0.5,
            };

            // 火苗高度：基础 0.4，DFT/能量越大窜得越高
            let flame_h = (0.40 + energy * 0.80).clamp(0.25, 1.35);

            // 随风飘荡：越高摆幅越大，左右相位稍错开
            let sway_amp = 0.11 * s.audio_speed.max(0.2);
            let sway = (t * 3.1 + v * 2.6 + idx as f32 * 0.11).sin() * sway_amp
                + (t * 6.7 + p * 4.2).sin() * sway_amp * 0.45;
            let v_eff = (v + sway * v).clamp(0.0, 1.25);

            // 火苗包络：超过火苗高度的部分迅速变暗
            let rel = (v_eff / flame_h).clamp(0.0, 1.0);
            let outside = if v_eff > flame_h {
                (1.0 - (v_eff - flame_h) * 6.0).clamp(0.0, 1.0)
            } else {
                1.0
            };

            // 底部红 -> 顶部黄，顶端微微发白
            let r = 255.0;
            let g = 18.0 + rel.powf(1.15) * 225.0;
            let b = rel.powf(2.2) * 55.0;

            // 火苗闪烁
            let flicker = 0.86
                + 0.14 * (t * 11.5 + p * 6.0 + v * 5.0).sin()
                + 0.06 * (t * 19.0 + idx as f32 * 0.7).sin();

            let k = (outside
                * flicker
                * (0.72 + energy * 0.38)
                * s.brightness
                * s.max_brightness)
                .clamp(0.0, 1.25);

            Rgb {
                r: (r * k).clamp(0.0, 255.0) as u8,
                g: (g * k).clamp(0.0, 255.0) as u8,
                b: (b * k).clamp(0.0, 255.0) as u8,
            }
        }),

        "spectrum_mirror" => build_frame(s, |_idx, edge, p, _si, _j| {
            let pp = match edge {
                Edge::Left => p,
                Edge::Right => 1.0 - p,
                _ => (p * 2.0 - 1.0).abs(),
            };
            let amp = band_at(&env_mix, pp);
            let peak = band_at(&peak_mix, pp);
            let base = palette_base(s, pp);
            let energy = (amp * 0.95 + rms_mix * 0.15 + st.beat_pulse * 0.15 + 0.04)
                .clamp(0.04, 1.25);
            let mut col = scale_rgb(base, energy * s.brightness * s.max_brightness);
            if s.audio_peak_hold && peak > 0.1 && amp > peak * 0.65 {
                let white = scale_rgb(
                    Rgb { r: 255, g: 255, b: 255 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, white, 0.35);
            }
            col
        }),

        "vu_meter" | "peak_vu" => build_frame(s, |_idx, edge, p, si, _j| {
            let (level, peak_level) = match edge {
                Edge::Left => (st.rms_l_smooth, st.peak_l_smooth),
                Edge::Right => (st.rms_r_smooth, st.peak_r_smooth),
                _ => (rms_mix, (st.peak_l_smooth + st.peak_r_smooth) * 0.5),
            };
            let pp = match edge {
                Edge::Left => p,
                Edge::Right => 1.0 - p,
                _ => if s.audio_mirror { (p * 2.0 - 1.0).abs() } else { p },
            };
            let base = palette_base(s, 1.0 - pp);
            let is_peak_effect = effective_effect == "peak_vu";
            let level_filled = pp <= level;
            let peak_filled = pp <= peak_level;
            let k_base = s.brightness * s.max_brightness;

            let mut col = if level_filled {
                scale_rgb(base, k_base.clamp(0.0, 1.2))
            } else if is_peak_effect && peak_filled {
                scale_rgb(base, (0.28 * k_base).clamp(0.0, 1.2))
            } else {
                scale_rgb(base, (0.04 * k_base).clamp(0.0, 1.2))
            };

            let count = s.segments.get(si).map(|x| x.count).unwrap_or(1) as f32;
            let mark_w = (0.55 / count).max(0.025);
            if (is_peak_effect || s.audio_peak_hold)
                && peak_level > 0.02
                && (pp - peak_level).abs() <= mark_w
            {
                col = scale_rgb(
                    Rgb { r: 255, g: 255, b: 255 },
                    (0.85 * k_base).clamp(0.1, 1.0),
                );
            }
            if st.beat_pulse > 0.05 && level_filled {
                col = lerp_rgb(col, Rgb { r: 255, g: 255, b: 255 }, (st.beat_pulse * 0.1).min(0.2));
            }
            col
        }),

        "bass_pulse" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (rms_ch, low_ch) = match edge {
                Edge::Left => (st.rms_l_smooth, low_l),
                Edge::Right => (st.rms_r_smooth, low_r),
                _ => (rms_mix, (low_l + low_r) * 0.5),
            };
            let base = palette_base(s, p);
            let wave = 0.5 + 0.5 * (t_anim * TAU * (0.8 + low_ch * 1.2) + p * TAU * 2.0).sin();
            let energy = (0.12
                + low_ch * 0.85
                + rms_ch * 0.25
                + st.beat_pulse * 0.28
                + wave * (0.1 + low_ch * 0.25))
                .clamp(0.08, 1.25);
            let mut col = scale_rgb(base, energy * s.brightness * s.max_brightness);
            if st.beat_pulse > 0.1 {
                let flash = scale_rgb(
                    Rgb { r: 255, g: 240, b: 220 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, flash, (st.beat_pulse * 0.35).min(0.5));
            }
            col
        }),

        "aurora_breath" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (rms_ch, low_ch) = match edge {
                Edge::Left => (st.rms_l_smooth, low_l),
                Edge::Right => (st.rms_r_smooth, low_r),
                _ => (rms_mix, (low_l + low_r) * 0.5),
            };
            let phase = t_anim * 0.32 + p * 2.4 + (st.rms_l_smooth - st.rms_r_smooth) * 0.6;
            let hue = 165.0 + 85.0 * (phase.sin() * 0.5 + 0.5);
            let val = (0.08
                + rms_ch * 0.55
                + low_ch * 0.45
                + st.beat_pulse * 0.22
                + 0.06 * (phase * 1.3).sin())
            .clamp(0.04, 1.0);
            let rainbow = hsv_to_rgb(hue, 0.72, val);
            let base = palette_base(s, p);
            let col_mix = lerp_rgb(base, rainbow, 0.55);
            let mut col = scale_rgb(
                col_mix,
                (0.4 + val) * s.brightness * s.max_brightness * 0.8,
            );
            if st.beat_pulse > 0.1 {
                let flash = scale_rgb(
                    Rgb { r: 200, g: 240, b: 255 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, flash, (st.beat_pulse * 0.25).min(0.4));
            }
            col
        }),

        "rainbow_beat" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (rms_ch, low_ch) = match edge {
                Edge::Left => (st.rms_l_smooth, low_l),
                Edge::Right => (st.rms_r_smooth, low_r),
                _ => (rms_mix, (low_l + low_r) * 0.5),
            };
            let hue = (t_anim * 65.0
                + p * 240.0
                + (st.rms_l_smooth - st.rms_r_smooth) * 40.0)
                .rem_euclid(360.0);
            let val = (0.12
                + rms_ch * 0.85
                + low_ch * 0.15
                + st.beat_pulse * 0.30)
                .clamp(0.08, 1.0);
            let mut col = hsv_to_rgb(hue, 0.92, val);
            col = scale_rgb(col, s.brightness * s.max_brightness);
            if st.beat_pulse > 0.1 {
                col = lerp_rgb(
                    col,
                    Rgb { r: 255, g: 255, b: 255 },
                    (st.beat_pulse * 0.14).min(0.28),
                );
            }
            col
        }),

        "energy_wave" => build_frame(s, |idx, edge, _p, _si, _j| {
            let (rms_ch, low_ch) = match edge {
                Edge::Left => (st.rms_l_smooth, low_l),
                Edge::Right => (st.rms_r_smooth, low_r),
                _ => (rms_mix, (low_l + low_r) * 0.5),
            };
            let gpos = if total > 1 {
                idx as f32 / (total - 1) as f32
            } else {
                0.0
            };
            let phase = t_anim * (0.32 + rms_ch * 1.2 + low_ch * 0.5);
            let w1 = ((gpos * 2.0 - phase) * TAU).sin() * 0.5 + 0.5;
            let w2 = ((gpos * 3.0 + phase * 0.6) * TAU).sin() * 0.5 + 0.5;
            let pulse = w1.powf(3.0) * 0.65 + w2.powf(4.0) * 0.35;
            let energy = (0.06
                + pulse * (0.35 + rms_ch * 0.85)
                + low_ch * 0.18
                + st.beat_pulse * 0.16)
                .clamp(0.04, 1.25);
            let base = palette_base(s, (gpos + t_anim * 0.12).rem_euclid(1.0));
            let mut col = scale_rgb(base, energy * s.brightness * s.max_brightness);
            if st.beat_pulse > 0.1 {
                let white = scale_rgb(
                    Rgb { r: 255, g: 255, b: 255 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, white, (st.beat_pulse * 0.2).min(0.35));
            }
            col
        }),

        "waveform" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (wave_vec, rms_ch) = match edge {
                Edge::Left => (&st.wave_l, st.rms_l_smooth),
                Edge::Right => (&st.wave_r, st.rms_r_smooth),
                _ => (&wave_mix, rms_mix),
            };
            let p2 = match edge {
                Edge::Right => 1.0 - p,
                _ => p,
            };
            let len = wave_vec.len();
            let v = if len == 0 {
                0.0
            } else {
                let wi = ((p2 * (len - 1) as f32).round() as usize).min(len - 1);
                wave_vec[wi]
            };
            let amp = v.abs().clamp(0.0, 1.0);
            let base = if v >= 0.0 {
                palette_base(s, 0.35 + amp * 0.65)
            } else {
                palette_base(s, 0.15 + amp * 0.35)
            };
            let energy = (0.04 + amp * 0.95 + rms_ch * 0.08).clamp(0.03, 1.2);
            scale_rgb(base, energy * s.brightness * s.max_brightness)
        }),

        "game_cue" => build_frame(s, |_idx, edge, p, _si, _j| {
            let (low, mid, high, pp) = match edge {
                Edge::Left => (low_l, mid_l, high_l, p),
                Edge::Right => (low_r, mid_r, high_r, 1.0 - p),
                _ => {
                    if p < 0.5 {
                        (low_l, mid_l, high_l, p * 2.0)
                    } else {
                        (low_r, mid_r, high_r, (p - 0.5) * 2.0)
                    }
                }
            };
            let mut col = mix_cue_color(low, mid, high, s, pp, 1.0, 0.8, 1.0);
            if st.beat_pulse > 0.05 {
                let flash = scale_color(s.audio_low_color, st.beat_pulse * 0.55, s);
                col = lerp_rgb(col, flash, 0.35);
            }
            if high > 0.25 {
                let white = scale_rgb(
                    Rgb { r: 235, g: 255, b: 245 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, white, ((high - 0.25) * 0.55).clamp(0.0, 0.45));
            }
            col
        }),

        // combo_spectrum 及未知效果
        _ => build_frame(s, |_idx, edge, p, _si, _j| {
            let (amp, peak, rms_ch, pp) = match edge {
                Edge::Left => {
                    if s.audio_stereo_split {
                        (band_at(&st.env_l, p), band_at(&st.peak_l, p), st.rms_l_smooth, p)
                    } else {
                        (band_at(&env_mix, p), band_at(&peak_mix, p), rms_mix, p)
                    }
                }
                Edge::Right => {
                    let pp = 1.0 - p;
                    if s.audio_stereo_split {
                        (band_at(&st.env_r, pp), band_at(&st.peak_r, pp), st.rms_r_smooth, pp)
                    } else {
                        (band_at(&env_mix, pp), band_at(&peak_mix, pp), rms_mix, pp)
                    }
                }
                _ => {
                    let pp = if s.audio_mirror { (p * 2.0 - 1.0).abs() } else { p };
                    (band_at(&env_mix, pp), band_at(&peak_mix, pp), rms_mix, pp)
                }
            };
            let base_pal = palette_base(s, pp);
            let hue = (t_anim * 38.0
                + pp * 220.0
                + (st.rms_l_smooth - st.rms_r_smooth) * 45.0)
                .rem_euclid(360.0);
            let rainbow = hsv_to_rgb(hue, 0.78, 1.0);
            let base = lerp_rgb(base_pal, rainbow, 0.35);
            let bass_ch = match edge {
                Edge::Left => low_l,
                Edge::Right => low_r,
                _ => (low_l + low_r) * 0.5,
            };
            let energy = (amp * 0.92
                + bass_ch * 0.22
                + rms_ch * 0.18
                + st.beat_pulse * 0.22
                + 0.04)
                .clamp(0.04, 1.25);
            let mut col = scale_rgb(base, energy * s.brightness * s.max_brightness);
            if s.audio_peak_hold && peak > 0.1 && amp > peak * 0.65 {
                let white = scale_rgb(
                    Rgb { r: 255, g: 255, b: 255 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, white, 0.35);
            }
            if st.beat_pulse > 0.1 {
                let flash = scale_rgb(
                    Rgb { r: 255, g: 245, b: 230 },
                    s.brightness * s.max_brightness,
                );
                col = lerp_rgb(col, flash, (st.beat_pulse * 0.15).min(0.3));
            }
            col
        }),
    };

    if s.reverse_all {
        out.reverse();
    }
    out
}

pub fn spawn_audio_thread(state: Arc<Mutex<AppState>>) {
    thread::spawn(move || loop {
        let (should_run, audio_mode_active) = {
            let st = state.lock().unwrap();
            let s = st.active_settings();
            (
                st.stats.running && s.audio_enabled && (s.mode == "audio" || s.mode == "game"),
                s.mode == "audio" || s.mode == "game",
            )
        };

        if !should_run {
            if audio_mode_active {
                let mut st = state.lock().unwrap();
                st.clear_audio_frame();
            }
            thread::sleep(Duration::from_millis(120));
            continue;
        }

        if let Err(e) = run_loopback_once(&state) {
            eprintln!("audio loopback error: {e}");
            {
                let mut st = state.lock().unwrap();
                st.push_log(format!("Audio error: {e}"));
            }
            thread::sleep(Duration::from_millis(500));
        }
    });
}

fn run_loopback_once(
    state: &Arc<Mutex<AppState>>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let _ = initialize_mta();

    let device = get_default_device(&Direction::Render)?;
    let mut audio_client = device.get_iaudioclient()?;

    let format = WaveFormat::new(32, 32, &SampleType::Float, 48000, 2, None);
    let mode = StreamMode::EventsShared {
        autoconvert: true,
        buffer_duration_hns: 0,
    };
    audio_client.initialize_client(&format, &Direction::Capture, &mode)?;

    let event = audio_client.set_get_eventhandle()?;
    let mut capture_client = audio_client.get_audiocaptureclient()?;
    audio_client.start_stream()?;

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FFT_SIZE);

    let mut pending_left: Vec<f32> = Vec::with_capacity(8192);
    let mut pending_right: Vec<f32> = Vec::with_capacity(8192);
    let mut fx_state = AudioFxState::new();

    loop {
        let (keep_running, s) = {
            let st = state.lock().unwrap();
            let s = st.active_settings();
            (
                st.stats.running && s.audio_enabled && (s.mode == "audio" || s.mode == "game"),
                s,
            )
        };
        if !keep_running {
            break;
        }

        let _ = event.wait_for_event(50);

        let frames = capture_client.get_next_packet_size()?.unwrap_or(0);
        if frames > 0 {
            let mut byte_buf = vec![0u8; frames as usize * 8];
            let (frames_read, _flags) = capture_client.read_from_device(&mut byte_buf)?;
            let valid_bytes = frames_read as usize * 8;

            for chunk in byte_buf[..valid_bytes].chunks_exact(8) {
                let l = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
                let r = f32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
                pending_left.push(l);
                pending_right.push(r);
            }

            let need = FFT_SIZE;
            if pending_left.len() >= need && pending_right.len() >= need {
                let l_slice: Vec<f32> = pending_left.drain(..need).collect();
                let r_slice: Vec<f32> = pending_right.drain(..need).collect();

                let raw_l = fft_channel_bands(&l_slice, fft.as_ref());
                let raw_r = fft_channel_bands(&r_slice, fft.as_ref());
                let rms_l_raw = rms_of(&l_slice);
                let rms_r_raw = rms_of(&r_slice);

                update_analysis(
                    &raw_l,
                    &raw_r,
                    rms_l_raw,
                    rms_r_raw,
                    &l_slice,
                    &r_slice,
                    &s,
                    &mut fx_state,
                );

                let frame = render_audio_frame(&s, &mut fx_state);
                #[allow(unused_mut)]
                let mut st = state.lock().unwrap();
                st.leds = frame;
                st.stats.total_leds = s.total_leds();
            }
        }
    }

    let _ = audio_client.stop_stream();
    Ok(())
}
