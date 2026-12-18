use std::collections::{HashMap, HashSet};
use std::f64::consts::{FRAC_1_SQRT_2, PI};

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_FRAMES: usize = 24_000_000;
const MAX_SOURCES: usize = 4096;
const MAX_STRIPS: usize = 4096;
const TAU: f64 = PI * 2.0;

fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    v.max(lo).min(hi)
}
fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
fn db(v: f64) -> f64 {
    if v <= -80.0 {
        0.0
    } else {
        10f64.powf(v / 20.0)
    }
}
fn gain(db_value: f64) -> f64 {
    10f64.powf(db_value / 20.0)
}
fn js_round(v: f64) -> f64 {
    (v + 0.5).floor()
}
fn js_mod(a: f64, b: f64) -> f64 {
    ((a % b) + b) % b
}
fn coefficient(t: f64, sr: f64) -> f64 {
    -(-1000.0 / (t * sr)).exp_m1()
}
fn cutoff(hz: f64, sr: f64) -> f64 {
    -(-TAU * hz / sr).exp_m1()
}
fn tc(ms: f64, sr: f64) -> f64 {
    1.0 - (-1000.0 / (ms * sr)).exp()
}

fn biquad(mode: &str, sr: f64, hz: f64, q: f64, db_value: f64) -> [f64; 5] {
    let w = TAU * 0.475f64.min(hz / sr);
    let c = w.cos();
    let a = w.sin() / (2.0 * q);
    let big = 10f64.powf(db_value / 40.0);
    if mode == "shelf" {
        let u = big + 1.0;
        let t = big - 1.0;
        let b = 2.0 * big.sqrt() * a;
        let z = u - t * c + b;
        return [
            big * (u + t * c + b) / z,
            -2.0 * big * (t + u * c) / z,
            big * (u + t * c - b) / z,
            2.0 * (t - u * c) / z,
            (u - t * c - b) / z,
        ];
    }
    let z = 1.0 + a / big;
    let mid = -2.0 * c / z;
    let back = (1.0 - a / big) / z;
    if mode == "band" {
        return [a / z, 0.0, -a / z, mid, back];
    }
    if mode == "notch" {
        return [1.0 / z, mid, 1.0 / z, mid, back];
    }
    [(1.0 + a * big) / z, mid, (1.0 - a * big) / z, mid, back]
}
fn tick(x: f64, k: &[f64; 5], state: &mut [f64; 32], p: usize) -> f64 {
    let y = k[0] * x + state[p];
    state[p] = k[1] * x - k[3] * y + state[p + 1];
    state[p + 1] = k[2] * x - k[4] * y;
    y
}
fn tap(line: &[f32], i: usize, delay: f64) -> f64 {
    let len = line.len();
    let mut p = i as f64 - delay;
    if p < 0.0 {
        p += len as f64;
    }
    let k = p.floor();
    let ki = k as isize;
    if ki < 0 || ki >= len as isize {
        return f64::NAN;
    }
    let at = ki as usize;
    let next = if at + 1 == len { 0 } else { at + 1 };
    mix(line[at] as f64, line[next] as f64, p - k)
}
fn wave(phase: f64, shape: f64) -> f64 {
    let s = (TAU * phase).sin();
    if shape == 0.0 {
        return s;
    }
    let a = 1.0 + 20.0 * shape * shape * shape;
    mix(s, (a * s).tanh() / a.tanh(), 1.0f64.min(shape * 3.0))
}

#[derive(Default)]
struct Line {
    left: Vec<f32>,
    right: Vec<f32>,
    lo: [f64; 2],
    index: usize,
    right_ix: usize,
}
impl Line {
    fn blank(n: usize) -> Self {
        Self {
            left: vec![0.0; n],
            right: vec![0.0; n],
            ..Default::default()
        }
    }
}
fn retime(ring: &[f32], cursor: usize, length: usize) -> Vec<f32> {
    let mut next = vec![0.0; length];
    let count = length.min(ring.len());
    if count == 0 {
        return next;
    }
    let start = (cursor + ring.len() - count) % ring.len();
    let split = count.min(ring.len() - start);
    next[length - count..length - count + split].copy_from_slice(&ring[start..start + split]);
    if count > split {
        next[length - count + split..length].copy_from_slice(&ring[..count - split]);
    }
    next
}

struct SoundState {
    memory: [f64; 32],
    env: [f64; 4],
    amount: [f64; 4],
    delay: Vec<Vec<f32>>,
    phase: Option<f64>,
    write: usize,
    hold_clock: Option<f64>,
    offset: f64,
}
impl SoundState {
    fn new(offset: f64) -> Self {
        Self {
            memory: [0.0; 32],
            env: [0.0; 4],
            amount: [1.0; 4],
            delay: Vec::new(),
            phase: None,
            write: 0,
            hold_clock: None,
            offset,
        }
    }
    fn run(&mut self, buf: &mut [Vec<f32>; 2], n: usize, sr: f64, kind: u8, p: &Pass) {
        let wet = p.val("mix", 100.0) * 0.01;
        if kind == 12 || kind == 14 {
            let bands: Vec<[f64; 5]> = if kind == 12 {
                let harmonics = p.val("harmonics", 3.0).round().clamp(0.0, 7.0) as usize;
                let hz = p.val("hz", 50.0);
                let q = p.val("q", 25.0);
                (0..=harmonics)
                    .map(|i| biquad("notch", sr, hz * (i + 1) as f64, q, 0.0))
                    .collect()
            } else {
                vec![
                    biquad("bell", sr, 315.0, 0.84, -p.val("mud", 2.0)),
                    biquad("bell", sr, p.val("hz", 3100.0), 0.95, p.val("clarity", 4.0)),
                    biquad(
                        "shelf",
                        sr,
                        (sr * 0.36).min(7800.0),
                        FRAC_1_SQRT_2,
                        p.val("air", 2.0),
                    ),
                ]
            };
            for ch in 0..2 {
                for i in 0..n {
                    let source = buf[ch][i] as f64;
                    let mut x = source;
                    for (j, band) in bands.iter().enumerate() {
                        x = tick(x, band, &mut self.memory, j * 4 + ch * 2);
                    }
                    buf[ch][i] = mix(source, x, wet) as f32;
                }
            }
        } else if kind == 11 {
            let band = biquad("band", sr, p.val("hz", 5700.0), 1.15, 0.0);
            let limit = gain(p.val("threshold", -26.0));
            let floor = gain(-p.val("range", 9.0));
            let attack = coefficient(0.9, sr);
            let release = coefficient(p.val("release", 95.0), sr);
            for i in 0..n {
                let a = tick(buf[0][i] as f64, &band, &mut self.memory, 0);
                let b = tick(buf[1][i] as f64, &band, &mut self.memory, 2);
                let peak = a.abs().max(b.abs());
                self.env[0] = peak.max(self.env[0] * (1.0 - release));
                let target = clamp(limit / 1e-9f64.max(self.env[0]), floor, 1.0);
                let current = self.amount[0];
                self.amount[0] = mix(
                    current,
                    target,
                    if target < current { attack } else { release },
                );
                let reduction = (1.0 - self.amount[0]) * wet;
                buf[0][i] = (buf[0][i] as f64 - a * reduction) as f32;
                buf[1][i] = (buf[1][i] as f64 - b * reduction) as f32;
            }
        } else if kind == 13 {
            let treble = p.val("treble", 4.0);
            let floor = p.val("floor", -43.0);
            let bias = [
                gain(floor),
                gain(floor - 3.0),
                gain(floor + 0.4 * treble),
                gain(floor + treble),
            ];
            let corners = [240.0f64, 1350.0, 4850.0].map(|h| cutoff(h.min(0.38 * sr), sr));
            let bottom = gain(-p.val("range", 17.0));
            let rise = coefficient(1.3, sr);
            let fall = coefficient(p.val("release", 95.0), sr);
            let decay = 1.0 - coefficient(14.0, sr);
            for i in 0..n {
                let a = buf[0][i] as f64;
                let b = buf[1][i] as f64;
                let (mut left, mut right) = (0.0, 0.0);
                let (mut lo, mut ro) = (0.0, 0.0);
                for j in 0..4 {
                    let x = if j == 3 {
                        a
                    } else {
                        self.memory[j] += corners[j] * (a - self.memory[j]);
                        self.memory[j]
                    };
                    let y = if j == 3 {
                        b
                    } else {
                        self.memory[j + 4] += corners[j] * (b - self.memory[j + 4]);
                        self.memory[j + 4]
                    };
                    let s = x - lo;
                    let t = y - ro;
                    lo = x;
                    ro = y;
                    let level = s.abs().max(t.abs()).max(self.env[j] * decay);
                    self.env[j] = level;
                    let f = clamp(level / bias[j] - 0.55, 0.0, 1.0);
                    let goal = mix(bottom, 1.0, f * f * (3.0 - 2.0 * f));
                    let current = self.amount[j];
                    self.amount[j] = mix(current, goal, if goal > current { rise } else { fall });
                    left += self.amount[j] * s;
                    right += self.amount[j] * t;
                }
                buf[0][i] = mix(a, left, wet) as f32;
                buf[1][i] = mix(b, right, wet) as f32;
            }
        } else if kind == 23 {
            let drive = gain(p.val("drive", 19.0));
            let trim = gain(p.val("trim", -8.0));
            let bias = p.val("bias", 22.0) / 100.0;
            let dc = cutoff(18.0, sr);
            let tone = cutoff(420.0 * 28f64.powf(p.val("tone", 62.0) / 100.0), sr);
            for ch in 0..2 {
                for i in 0..n {
                    let x = clamp(buf[ch][i] as f64 * drive + bias, -1.0, 1.0);
                    let curve = 1.5 * x - 0.5 * x * x * x - (1.5 * bias - 0.5 * bias.powi(3));
                    self.memory[ch] += dc * (curve - self.memory[ch]);
                    self.memory[ch + 2] += tone * (curve - self.memory[ch] - self.memory[ch + 2]);
                    buf[ch][i] = mix(buf[ch][i] as f64, trim * self.memory[ch + 2], wet) as f32;
                }
            }
        } else if kind == 21 {
            let scale = 2f64.powf(p.val("bits", 7.0) - 1.0);
            let hold = p.val("hold", 4.0);
            let start = self.hold_clock.unwrap_or(self.offset);
            let mut next = js_mod(-start, hold);
            for i in 0..n {
                if i as f64 == next || (i == 0 && self.hold_clock.is_none()) {
                    self.memory[0] =
                        clamp(js_round(buf[0][i] as f64 * scale), -scale, scale - 1.0) / scale;
                    self.memory[1] =
                        clamp(js_round(buf[1][i] as f64 * scale), -scale, scale - 1.0) / scale;
                    if i as f64 == next {
                        next += hold;
                    }
                }
                buf[0][i] = mix(buf[0][i] as f64, self.memory[0], wet) as f32;
                buf[1][i] = mix(buf[1][i] as f64, self.memory[1], wet) as f32;
            }
            self.hold_clock = Some(start + n as f64);
        } else {
            let pitch = kind == 20;
            let grain = sr * p.val("grain", 60.0) * 0.001;
            let ratio = 2f64.powf((p.val("shift", 0.0) + p.val("cents", 0.0) / 100.0) / 12.0);
            let speed = if pitch {
                (1.0 - ratio) / grain
            } else if kind == 22 {
                p.val("hz", 96.0) / sr
            } else {
                p.val("rate", 1.0) / sr
            };
            let depth = p.val("depth", 75.0) / 100.0;
            let phase = p.val("phase", 0.0) / 360.0;
            let offset = p.val("spread", 0.0) / 360.0;
            let shape = p.val("shape", 15.0) * 0.01;
            let feedback = p.val("feedback", 0.0) / 100.0;
            let memory = pitch || kind == 15 || kind == 16;
            if memory && self.delay.is_empty() {
                let len = (sr * 0.12).ceil() as usize + 4;
                self.delay = vec![vec![0.0; len], vec![0.0; len]];
            }
            let mut phase_pos = self
                .phase
                .unwrap_or_else(|| js_mod(self.offset * speed, 1.0));
            for i in 0..n {
                if kind == 19 {
                    let pan = depth * wave(phase_pos + phase, shape);
                    buf[0][i] = (buf[0][i] as f64 * (1.0 - 0f64.max(pan))) as f32;
                    buf[1][i] = (buf[1][i] as f64 * (1.0 + 0f64.min(pan))) as f32;
                } else {
                    for ch in 0..2 {
                        let t = phase_pos + ch as f64 * offset;
                        let src = buf[ch][i] as f64;
                        let mut y = src;
                        if kind == 18 {
                            y *= 1.0 - depth * 0.5 * (1.0 - wave(t, shape));
                        } else if kind == 22 {
                            y *= wave(t, shape);
                        } else if kind == 17 {
                            let freq = clamp(
                                p.val("hz", 740.0) * 2f64.powf((TAU * t).sin() * depth * 2.6),
                                22.0,
                                0.43 * sr,
                            );
                            let g = (PI * freq / sr).tan();
                            let a = (1.0 - g) / (1.0 + g);
                            let mut x = src + feedback * self.memory[24 + ch];
                            let stages = (2.0 * p.val("stages", 3.0)) as usize;
                            for j in 0..stages {
                                let b = ch * 12 + j;
                                let z = self.memory[b] - a * x;
                                self.memory[b] = x + a * z;
                                x = z;
                            }
                            y = x;
                            self.memory[24 + ch] = x;
                        } else {
                            let line = &mut self.delay[ch];
                            let q = self.write;
                            line[q] = src as f32;
                            if pitch {
                                if ratio != 1.0 {
                                    let p2 = if phase_pos < 0.5 {
                                        phase_pos + 0.5
                                    } else {
                                        phase_pos - 0.5
                                    };
                                    y = mix(
                                        tap(line, q, 1.0 + grain * phase_pos),
                                        tap(line, q, 1.0 + grain * p2),
                                        0.5 + 0.5 * (TAU * phase_pos).cos(),
                                    );
                                }
                            } else if kind == 15 {
                                let center = p.val("time", 13.0) * sr / 1000.0;
                                let amount = p.val("depth", 4.0) * sr / 1000.0;
                                y = 0.5
                                    * (tap(line, q, center + amount * (TAU * t).sin())
                                        + tap(
                                            line,
                                            q,
                                            center * 1.32 + amount * (TAU * (t + 0.37)).sin(),
                                        ));
                            } else {
                                let ms =
                                    0.15 + p.val("time", 4.0) * (1.0 + depth * (TAU * t).sin());
                                y = tap(line, q, 1f64.max(ms * sr * 0.001));
                                let old = line[q] as f64;
                                line[q] = (old + y * feedback) as f32;
                            }
                        }
                        buf[ch][i] = mix(src, y, wet) as f32;
                    }
                }
                if memory {
                    self.write += 1;
                    if self.write == self.delay[0].len() {
                        self.write = 0;
                    }
                }
                phase_pos += speed;
                phase_pos -= phase_pos.floor();
            }
            self.phase = Some(phase_pos);
        }
    }
}

struct ProcessorExtension {
    sound: SoundState,
}
struct ProcessorState {
    offset: f64,
    lo: [f64; 2],
    hi: [f64; 2],
    env: f64,
    gain: f64,
    lines: Vec<Line>,
    eq: [f64; 12],
    extension: Option<ProcessorExtension>,
    dry: [Vec<f32>; 2],
}
impl ProcessorState {
    fn new(offset: f64) -> Self {
        Self {
            offset,
            lo: [0.0; 2],
            hi: [0.0; 2],
            env: 0.0,
            gain: 1.0,
            lines: Vec::new(),
            eq: [0.0; 12],
            extension: None,
            dry: [Vec::new(), Vec::new()],
        }
    }
    fn apply(&mut self, buf: &mut [Vec<f32>; 2], n: usize, sr: f64, p: &Pass) {
        let wet = clamp(p.wet, 0.0, 1.0);
        if wet == 1.0 {
            self.process(buf, n, sr, p);
            return;
        }
        for ch in 0..2 {
            if self.dry[ch].len() < n {
                self.dry[ch].resize(n, 0.0);
            }
            self.dry[ch][..n].copy_from_slice(&buf[ch][..n]);
        }
        self.process(buf, n, sr, p);
        for ch in 0..2 {
            for j in 0..n {
                buf[ch][j] = mix(self.dry[ch][j] as f64, buf[ch][j] as f64, wet) as f32;
            }
        }
    }
    fn process(&mut self, buf: &mut [Vec<f32>; 2], n: usize, sr: f64, p: &Pass) {
        if p.kind >= 11 {
            let sound = &mut self
                .extension
                .get_or_insert_with(|| ProcessorExtension {
                    sound: SoundState::new(self.offset),
                })
                .sound;
            sound.run(buf, n, sr, p.kind, p);
            return;
        }
        let wet = p.val("mix", 100.0) * 0.01;
        if p.kind == 0 && p.has("center") {
            let sections = eq_coeffs(sr, p);
            for band in 0..3 {
                for ch in 0..2 {
                    let k = sections[band];
                    let index = band * 4 + ch * 2;
                    let mut s1 = self.eq[index];
                    let mut s2 = self.eq[index + 1];
                    for i in 0..n {
                        let x = buf[ch][i] as f64;
                        let y = k[0] * x + s1;
                        s1 = k[1] * x - k[3] * y + s2;
                        s2 = k[2] * x - k[4] * y;
                        buf[ch][i] = y as f32;
                    }
                    self.eq[index] = s1;
                    self.eq[index + 1] = s2;
                }
            }
        } else if p.kind == 0 || p.kind == 1 || p.kind == 2 {
            let hz = if p.kind == 0 {
                220.0
            } else if p.kind == 1 {
                p.val("hz", 85.0)
            } else {
                p.val("hz", 2500.0)
            };
            let c = 1.0 - (-TAU * hz / sr).exp();
            let d = 1.0 - (-TAU * 3200.0 / sr).exp();
            let bass = db(p.val("bass", 0.0));
            let mid = db(p.val("mid", 0.0));
            let top = db(p.val("treble", 0.0));
            for ch in 0..2 {
                let mut lo = self.lo[ch];
                let mut hi = self.hi[ch];
                for i in 0..n {
                    let z = buf[ch][i] as f64;
                    lo += c * (z - lo);
                    hi += d * (z - hi);
                    let value = if p.kind == 0 {
                        lo * bass + (hi - lo) * mid + (z - hi) * top
                    } else if p.kind == 1 {
                        z - lo
                    } else {
                        lo
                    };
                    buf[ch][i] = value as f32;
                }
                self.lo[ch] = lo;
                self.hi[ch] = hi;
            }
        } else if p.kind == 3 || p.kind == 4 || p.kind == 10 {
            let attack = tc(p.val("attack", 8.0), sr);
            let release = tc(p.val("release", 150.0), sr);
            let ceiling = db(p.val("ceiling", -1.0));
            let threshold = db(p.val("threshold", -20.0));
            let floor = db(-p.val("range", 35.0));
            let makeup = db(p.val("makeup", 0.0));
            let ratio = p.val("ratio", 4.0);
            for i in 0..n {
                let l = buf[0][i] as f64;
                let r = buf[1][i] as f64;
                let peak = l.abs().max(r.abs());
                let mult;
                if p.kind == 10 {
                    self.gain =
                        (self.gain + (1.0 - self.gain) * release).min(ceiling / 1e-9f64.max(peak));
                    mult = self.gain;
                } else {
                    self.env = if peak >= self.env {
                        peak
                    } else {
                        self.env + (peak - self.env) * release
                    };
                    let target = if p.kind == 4 {
                        if self.env < threshold {
                            floor
                        } else {
                            1.0
                        }
                    } else {
                        (threshold / 1e-9f64.max(self.env))
                            .powf(1.0 - 1.0 / ratio)
                            .min(1.0)
                    };
                    let rise = if p.kind == 4 {
                        target > self.gain
                    } else {
                        target < self.gain
                    };
                    self.gain += (target - self.gain) * if rise { attack } else { release };
                    mult = self.gain * if p.kind == 4 { 1.0 } else { makeup };
                }
                buf[0][i] = (l * mult) as f32;
                buf[1][i] = (r * mult) as f32;
            }
        } else if p.kind == 5 || p.kind == 6 || p.kind == 7 {
            let room = p.kind == 7;
            let delays: Vec<f64> = if room {
                [23.71, 31.17, 41.11, 52.83]
                    .iter()
                    .map(|t| t * (0.45 + p.val("room", 54.0) * 0.012))
                    .collect()
            } else {
                vec![p.val("ms", if p.kind == 6 { 210.0 } else { 375.0 })]
            };
            let fb = if room {
                p.val("decay", 65.0)
            } else {
                p.val("feedback", 35.0)
            } * 0.01;
            let damp = p.val("damping", 0.0) * 0.01;
            let cross = if room {
                0.22
            } else {
                p.val("cross", 0.0) * 0.01
            };
            let offset = p.val("offset", 0.0);
            for (i, ms) in delays.iter().enumerate() {
                let delay_n = js_round(sr * ms * 0.001).max(2.0) as usize;
                let right_n = if offset != 0.0 {
                    js_round(delay_n as f64 * (1.0 + offset * 0.01)).max(2.0) as usize
                } else {
                    delay_n
                };
                if self.lines.len() <= i {
                    self.lines.push(Line::blank(delay_n));
                }
                let line = &mut self.lines[i];
                if line.left.len() != delay_n {
                    line.left = retime(&line.left, line.index, delay_n);
                    line.index = 0;
                }
                if line.right.len() != right_n {
                    line.right = retime(&line.right, line.right_ix, right_n);
                    line.right_ix = 0;
                }
            }
            let tube_count = delays.len();
            let spread = p.val("spread", 100.0);
            let has_spread = p.has("spread");
            for j in 0..n {
                let l_in = buf[0][j] as f64;
                let r_in = buf[1][j] as f64;
                let mut left = 0.0;
                let mut right = 0.0;
                for t in 0..tube_count {
                    let line = &mut self.lines[t];
                    let q = line.index;
                    let a = *line.lo.get(0).unwrap_or(&0.0);
                    let a = mix(line.left[q] as f64, a, damp);
                    line.lo[0] = a;
                    let b0 = *line.lo.get(1).unwrap_or(&0.0);
                    let b = mix(line.right[line.right_ix] as f64, b0, damp);
                    line.lo[1] = b;
                    let sign = if room && t % 2 == 1 { -1.0 } else { 1.0 };
                    line.left[q] = (l_in + fb * mix(a, b * sign, cross)) as f32;
                    line.right[line.right_ix] = (r_in * sign + fb * mix(b, a, cross)) as f32;
                    left += a;
                    right += b;
                    line.right_ix = if line.right_ix + 1 == line.right.len() {
                        0
                    } else {
                        line.right_ix + 1
                    };
                    line.index = if q + 1 == line.left.len() { 0 } else { q + 1 };
                }
                if room && has_spread && spread != 100.0 {
                    let center = (left + right) * 0.5;
                    let side = (left - right) * spread * 0.005;
                    left = center + side;
                    right = center - side;
                }
                buf[0][j] = mix(l_in, left / tube_count as f64, wet) as f32;
                buf[1][j] = mix(r_in, right / tube_count as f64, wet) as f32;
            }
        } else if p.kind == 9 {
            let width = p.val("width", 135.0);
            for j in 0..n {
                let l = buf[0][j] as f64;
                let r = buf[1][j] as f64;
                let mid = (l + r) / 2.0;
                let side = (l - r) * 0.005 * width;
                buf[0][j] = (mid + side) as f32;
                buf[1][j] = (mid - side) as f32;
            }
        } else if p.kind == 8 {
            let scale = db(p.val("drive", 9.0));
            let norm = scale.tanh();
            for ch in 0..2 {
                for j in 0..n {
                    let x = buf[ch][j] as f64;
                    buf[ch][j] = mix(x, (x * scale).tanh() / norm, wet) as f32;
                }
            }
        }
    }
}

fn eq_coeffs(sr: f64, p: &Pass) -> [[f64; 5]; 3] {
    let bass = p.val("bass", 3.0);
    let mid = p.val("mid", 0.0);
    let treble = p.val("treble", 2.0);
    let gains = [bass, mid, treble];
    let hz = [
        p.val("lowHz", 190.0),
        p.val("center", 1050.0),
        p.val("highHz", 5100.0),
    ];
    let q = p.val("q", 1.0);
    [0usize, 1, 2].map(|i| {
        let big = 10f64.powf(gains[i] / 40.0);
        let w = (TAU * clamp(hz[i], 5.0, sr * 0.48)) / sr;
        let c = w.cos();
        let alpha = w.sin() / (2.0 * if i == 1 { q } else { FRAC_1_SQRT_2 });
        let b = 2.0 * big.sqrt() * alpha;
        let u = big + 1.0;
        let t = big - 1.0;
        let (b0, b1, b2, a0, a1, a2) = if i == 1 {
            (
                1.0 + alpha * big,
                -2.0 * c,
                1.0 - alpha * big,
                1.0 + alpha / big,
                -2.0 * c,
                1.0 - alpha / big,
            )
        } else if i == 0 {
            (
                big * (u - t * c + b),
                2.0 * big * (t - u * c),
                big * (u - t * c - b),
                u + t * c + b,
                -2.0 * (t + u * c),
                u + t * c - b,
            )
        } else {
            (
                big * (u + t * c + b),
                -2.0 * big * (t + u * c),
                big * (u + t * c - b),
                u - t * c + b,
                2.0 * (t - u * c),
                u - t * c - b,
            )
        };
        [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
    })
}

#[derive(Clone)]
struct Pass {
    state: usize,
    kind: u8,
    wet: f64,
    values: HashMap<String, f64>,
}
impl Pass {
    fn val(&self, key: &str, default: f64) -> f64 {
        self.values.get(key).copied().unwrap_or(default)
    }
    fn has(&self, key: &str) -> bool {
        self.values.contains_key(key)
    }
}
struct Source {
    left: Vec<f32>,
    right: Vec<f32>,
}
struct Send {
    target: usize,
    amount: f64,
}
struct Strip {
    kind: u8,
    level: f64,
    pan: f64,
    mute: bool,
    solo: bool,
    bypass: bool,
    route: i32,
    duck_source: i32,
    duck_depth: f64,
    rack: Vec<Pass>,
    sends: Vec<Send>,
}
struct Layer {
    key: u32,
    source: usize,
    strip: i32,
    from_minus_frame: f64,
    step: f64,
    source_start: f64,
    source_delta: f64,
    frame_size: f64,
    left_gain: f64,
    left_fade: f64,
    right_gain: f64,
    right_fade: f64,
    passes: Vec<Pass>,
}
struct Event {
    start: usize,
    count: usize,
    sample: f64,
    layers: Vec<Layer>,
}
struct Plan {
    sr: u32,
    frames: usize,
    sources: Vec<Source>,
    strips: Vec<Strip>,
    master: usize,
    events: Vec<Event>,
}
struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self
            .at
            .checked_add(n)
            .ok_or_else(|| "Invalid console mix request".to_string())?;
        if end > self.bytes.len() {
            return Err("Invalid console mix request".into());
        }
        let slice = &self.bytes[self.at..end];
        self.at = end;
        Ok(slice)
    }
    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, String> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn i32(&mut self) -> Result<i32, String> {
        Ok(i32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn f64(&mut self) -> Result<f64, String> {
        let value = f64::from_le_bytes(self.take(8)?.try_into().unwrap());
        if !value.is_finite() {
            return Err("Non-finite console mix value".into());
        }
        Ok(value)
    }
    fn pass(&mut self) -> Result<Pass, String> {
        let state = self.u32()? as usize;
        let kind = self.u8()?;
        let wet = self.f64()?;
        if kind >= 24 || !(0.0..=1.0).contains(&wet) {
            return Err("Invalid console pass".into());
        }
        let count = self.u16()? as usize;
        if count > 255 {
            return Err("Invalid console pass".into());
        }
        let mut values = HashMap::with_capacity(count);
        for _ in 0..count {
            let len = self.u8()? as usize;
            let key = std::str::from_utf8(self.take(len)?)
                .map_err(|_| "Invalid console pass key".to_string())?
                .to_string();
            values.insert(key, self.f64()?);
        }
        Ok(Pass {
            state,
            kind,
            wet,
            values,
        })
    }
}

fn parse_plan(input: &[u8]) -> Result<Plan, String> {
    let mut r = Reader {
        bytes: input,
        at: 0,
    };
    let sr = r.u32()?;
    let frames = r.u32()? as usize;
    if !(8000..=192000).contains(&sr) || frames < 1 || frames > MAX_FRAMES {
        return Err("Invalid console mix dimensions".into());
    }
    let source_count = r.u32()? as usize;
    if source_count > MAX_SOURCES {
        return Err("Too many console mix sources".into());
    }
    let mut sources = Vec::with_capacity(source_count);
    for _ in 0..source_count {
        let rate = r.u32()?;
        let len = r.u32()? as usize;
        if !(8000..=192000).contains(&rate) || len > MAX_BYTES / 8 {
            return Err("Invalid console mix source".into());
        }
        let left_bytes = r.take(len * 4)?;
        let right_bytes = r.take(len * 4)?;
        let decode = |bytes: &[u8]| {
            bytes
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect::<Vec<f32>>()
        };
        sources.push(Source {
            left: decode(left_bytes),
            right: decode(right_bytes),
        });
    }
    let strip_count = r.u32()? as usize;
    if strip_count == 0 || strip_count > MAX_STRIPS {
        return Err("Invalid console mix strips".into());
    }
    let mut strips = Vec::with_capacity(strip_count);
    for _ in 0..strip_count {
        let kind = r.u8()?;
        let level = r.f64()?;
        let pan = r.f64()?;
        let flags = r.u8()?;
        let route = r.i32()?;
        let duck_source = r.i32()?;
        let duck_depth = r.f64()?;
        if kind > 4
            || route < -1
            || route >= strip_count as i32
            || duck_source < -2
            || duck_source >= strip_count as i32
        {
            return Err("Invalid console mix strip".into());
        }
        let rack_count = r.u32()? as usize;
        if rack_count > 2048 {
            return Err("Invalid console mix rack".into());
        }
        let mut rack = Vec::with_capacity(rack_count);
        for _ in 0..rack_count {
            rack.push(r.pass()?);
        }
        let send_count = r.u32()? as usize;
        if send_count > strip_count {
            return Err("Invalid console mix sends".into());
        }
        let mut sends = Vec::with_capacity(send_count);
        for _ in 0..send_count {
            let target = r.u32()? as usize;
            let amount = r.f64()?;
            if target >= strip_count {
                return Err("Invalid console mix send target".into());
            }
            sends.push(Send { target, amount });
        }
        strips.push(Strip {
            kind,
            level,
            pan,
            mute: flags & 1 != 0,
            solo: flags & 2 != 0,
            bypass: flags & 4 != 0,
            route,
            duck_source,
            duck_depth,
            rack,
            sends,
        });
    }
    let master = r.u32()? as usize;
    if master >= strip_count || strips[master].kind != 4 {
        return Err("Invalid console mix master".into());
    }
    let event_count = r.u32()? as usize;
    let mut events = Vec::with_capacity(event_count);
    let mut total_layers = 0usize;
    for _ in 0..event_count {
        let start = r.u32()? as usize;
        let count = r.u32()? as usize;
        let sample = r.f64()?;
        if count == 0 || start >= frames || count > frames - start {
            return Err("Invalid console mix event".into());
        }
        let layer_count = r.u32()? as usize;
        total_layers = total_layers
            .checked_add(layer_count)
            .ok_or_else(|| "Invalid console mix layers".to_string())?;
        if total_layers > 10_000_000 {
            return Err("Too many console mix layers".into());
        }
        let mut layers = Vec::with_capacity(layer_count);
        for _ in 0..layer_count {
            let key = r.u32()?;
            let source = r.u32()? as usize;
            let strip = r.i32()?;
            if source >= sources.len() || strip < -1 || strip >= strip_count as i32 {
                return Err("Invalid console mix layer".into());
            }
            let from_minus_frame = r.f64()?;
            let step = r.f64()?;
            let source_start = r.f64()?;
            let source_delta = r.f64()?;
            let frame_size = r.f64()?;
            let left_gain = r.f64()?;
            let left_fade = r.f64()?;
            let right_gain = r.f64()?;
            let right_fade = r.f64()?;
            let pass_count = r.u32()? as usize;
            if pass_count > 2048 {
                return Err("Invalid console mix layer rack".into());
            }
            let mut passes = Vec::with_capacity(pass_count);
            for _ in 0..pass_count {
                passes.push(r.pass()?);
            }
            layers.push(Layer {
                key,
                source,
                strip,
                from_minus_frame,
                step,
                source_start,
                source_delta,
                frame_size,
                left_gain,
                left_fade,
                right_gain,
                right_fade,
                passes,
            });
        }
        events.push(Event {
            start,
            count,
            sample,
            layers,
        });
    }
    if r.at != input.len() {
        return Err("Trailing bytes in console mix request".into());
    }
    Ok(Plan {
        sr,
        frames,
        sources,
        strips,
        master,
        events,
    })
}

fn render_layer(plan: &Plan, layer: &Layer, n: usize, buf: &mut [Vec<f32>; 2]) {
    buf[0][..n].fill(0.0);
    buf[1][..n].fill(0.0);
    let source = &plan.sources[layer.source];
    let len = source.left.len();
    for i in 0..n {
        let u = layer.from_minus_frame + i as f64 * layer.step;
        let position = (layer.source_start + u * layer.source_delta) * layer.frame_size;
        let index = (position + 1e-8).floor();
        if !index.is_finite() || index < 0.0 || index >= len as f64 {
            continue;
        }
        let p = index as usize;
        let fraction = if p + 1 < len {
            let value = position - index;
            if value > 0.0 {
                value
            } else {
                0.0
            }
        } else {
            0.0
        };
        let left_sample = if fraction != 0.0 {
            let a = source.left[p] as f64;
            a + fraction * (source.left[p + 1] as f64 - a)
        } else {
            source.left[p] as f64
        };
        let right_sample = if fraction != 0.0 {
            let a = source.right[p] as f64;
            a + fraction * (source.right[p + 1] as f64 - a)
        } else {
            source.right[p] as f64
        };
        let left = layer.left_gain + u * layer.left_fade;
        let right = layer.right_gain + u * layer.right_fade;
        buf[0][i] = (left_sample * left) as f32;
        buf[1][i] = (right_sample * right) as f32;
    }
}

fn run_rack(
    passes: &[Pass],
    buf: &mut [Vec<f32>; 2],
    n: usize,
    sr: f64,
    clock: f64,
    states: &mut HashMap<usize, ProcessorState>,
) {
    for p in passes {
        let state = states
            .entry(p.state)
            .or_insert_with(|| ProcessorState::new(clock));
        state.apply(buf, n, sr, p);
    }
}

fn add_into(dst: &mut [Vec<f32>; 2], src: &[Vec<f32>; 2], n: usize, gain: f64) {
    for ch in 0..2 {
        for i in 0..n {
            dst[ch][i] = (dst[ch][i] as f64 + src[ch][i] as f64 * gain) as f32;
        }
    }
}

fn add_buffers(bufs: &mut [[Vec<f32>; 2]], to: usize, from: usize, n: usize, gain: f64) {
    if to == from {
        let b = &mut bufs[to];
        for ch in 0..2 {
            for i in 0..n {
                let value = b[ch][i] as f64;
                b[ch][i] = (value + value * gain) as f32;
            }
        }
        return;
    }
    let (dst, src) = if to < from {
        let (left, right) = bufs.split_at_mut(from);
        (&mut left[to], &right[0])
    } else {
        let (left, right) = bufs.split_at_mut(to);
        (&mut right[0], &left[from])
    };
    add_into(dst, src, n, gain);
}

struct Tail {
    passes: Vec<Pass>,
    lane: i32,
    left: f64,
}
fn is_tail_pass(p: &Pass) -> bool {
    matches!(p.kind, 5 | 6 | 7 | 15 | 16 | 17 | 20)
}

pub fn mix_console_audio(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 12 || input.len() > MAX_BYTES {
        return Err("Invalid console mix request size".into());
    }
    let plan = parse_plan(input)?;
    let sr = plan.sr as f64;
    let strip_count = plan.strips.len();
    let master = plan.master;
    let max_count = plan.events.iter().map(|e| e.count).max().unwrap_or(0);
    let mut output_left = vec![0f32; plan.frames];
    let mut output_right = vec![0f32; plan.frames];
    let mut strip_bufs: Vec<[Vec<f32>; 2]> = (0..strip_count)
        .map(|_| [vec![0.0; max_count], vec![0.0; max_count]])
        .collect();
    let mut inputs = [vec![0.0; max_count], vec![0.0; max_count]];
    let mut states: HashMap<usize, ProcessorState> = HashMap::new();
    let mut tails: Vec<(u32, Tail)> = Vec::new();
    let mut active: HashSet<u32> = HashSet::new();
    let mut envelopes: HashMap<usize, f64> = HashMap::new();
    let solo = plan.strips.iter().any(|s| s.solo && (s.kind <= 2));
    let returns_only = plan.strips.iter().any(|s| s.kind == 3 && s.solo);
    let used_returns: Vec<bool> = (0..strip_count)
        .map(|idx| {
            plan.strips[idx].kind == 3
                && plan
                    .strips
                    .iter()
                    .any(|s| s.sends.iter().any(|send| send.target == idx))
        })
        .collect();
    let audible = |s: &Strip| {
        !s.mute && (!solo || s.solo || (s.route >= 0 && plan.strips[s.route as usize].solo))
    };
    for event in &plan.events {
        let n = event.count;
        let start = event.start;
        for b in strip_bufs.iter_mut() {
            b[0][..n].fill(0.0);
            b[1][..n].fill(0.0);
        }
        active.clear();
        for layer in &event.layers {
            render_layer(&plan, layer, n, &mut inputs);
            run_rack(&layer.passes, &mut inputs, n, sr, event.sample, &mut states);
            let tail = layer.passes.iter().any(is_tail_pass);
            if tail {
                let next = Tail {
                    passes: layer.passes.clone(),
                    lane: layer.strip,
                    left: sr * 5.0,
                };
                if let Some((_, old)) = tails.iter_mut().find(|(key, _)| *key == layer.key) {
                    *old = next;
                } else {
                    tails.push((layer.key, next));
                }
            } else {
                tails.retain(|(key, _)| *key != layer.key);
            }
            if layer.strip >= 0 {
                add_into(&mut strip_bufs[layer.strip as usize], &inputs, n, 1.0);
            } else if !solo && !returns_only {
                add_into(&mut strip_bufs[master], &inputs, n, 1.0);
            }
            active.insert(layer.key);
        }
        let mut idx = 0usize;
        while idx < tails.len() {
            if active.contains(&tails[idx].0) {
                idx += 1;
                continue;
            }
            if tails[idx].1.left <= 0.0 {
                tails.remove(idx);
                continue;
            }
            inputs[0][..n].fill(0.0);
            inputs[1][..n].fill(0.0);
            run_rack(
                &tails[idx].1.passes,
                &mut inputs,
                n,
                sr,
                event.sample,
                &mut states,
            );
            tails[idx].1.left -= n as f64;
            let lane = tails[idx].1.lane;
            let target = if lane >= 0 { lane as usize } else { master };
            add_into(&mut strip_bufs[target], &inputs, n, 1.0);
            idx += 1;
        }
        let shape = |idx: usize,
                     heard: bool,
                     buffers: &mut [[Vec<f32>; 2]],
                     states: &mut HashMap<usize, ProcessorState>,
                     envelopes: &mut HashMap<usize, f64>| {
            let _ = envelopes;
            let strip = &plan.strips[idx];
            if heard {
                if !strip.bypass {
                    run_rack(&strip.rack, &mut buffers[idx], n, sr, event.sample, states);
                }
                let gain = db(strip.level);
                let left = gain * clamp(1.0 - strip.pan / 100.0, 0.0, 1.0);
                let right = gain * clamp(1.0 + strip.pan / 100.0, 0.0, 1.0);
                for i in 0..n {
                    buffers[idx][0][i] = (buffers[idx][0][i] as f64 * left) as f32;
                    buffers[idx][1][i] = (buffers[idx][1][i] as f64 * right) as f32;
                }
            } else {
                buffers[idx][0][..n].fill(0.0);
                buffers[idx][1][..n].fill(0.0);
            }
        };
        let send = |idx: usize, buffers: &mut [[Vec<f32>; 2]]| {
            for out in &plan.strips[idx].sends {
                add_buffers(buffers, out.target, idx, n, out.amount);
            }
            let to = plan.strips[idx].route;
            if to >= 0 && plan.strips[to as usize].kind == 2 && plan.strips[idx].kind <= 1 {
                add_buffers(buffers, to as usize, idx, n, 1.0);
            } else if !returns_only {
                add_buffers(buffers, master, idx, n, 1.0);
            }
        };
        for idx in 0..strip_count {
            let s = &plan.strips[idx];
            if s.kind <= 1 {
                let route_muted = s.route >= 0 && plan.strips[s.route as usize].mute;
                shape(
                    idx,
                    audible(s) && !route_muted,
                    &mut strip_bufs,
                    &mut states,
                    &mut envelopes,
                );
                send(idx, &mut strip_bufs);
            }
        }
        let mut levels = vec![0.0f64; strip_count];
        for idx in 0..strip_count {
            let s = &plan.strips[idx];
            if s.kind == 2 {
                if s.mute {
                    levels[idx] = 0.0;
                } else {
                    let mut peak = 0.0f64;
                    for i in 0..n {
                        peak = peak
                            .max((strip_bufs[idx][0][i] as f64).abs())
                            .max((strip_bufs[idx][1][i] as f64).abs());
                    }
                    levels[idx] = peak;
                }
            }
        }
        for idx in 0..strip_count {
            let s = &plan.strips[idx];
            if s.kind == 2 {
                if s.duck_source != -2 {
                    let source = if s.duck_source >= 0 {
                        levels[s.duck_source as usize]
                    } else {
                        0.0
                    };
                    let t = db(-s.duck_depth * clamp((source - 0.006) * 12.0, 0.0, 1.0));
                    let mut x = *envelopes.get(&idx).unwrap_or(&1.0);
                    let alpha = tc(if t < x { 12.0 } else { 240.0 }, sr);
                    for i in 0..n {
                        x += alpha * (t - x);
                        strip_bufs[idx][0][i] = (strip_bufs[idx][0][i] as f64 * x) as f32;
                        strip_bufs[idx][1][i] = (strip_bufs[idx][1][i] as f64 * x) as f32;
                    }
                    envelopes.insert(idx, x);
                }
                shape(idx, !s.mute, &mut strip_bufs, &mut states, &mut envelopes);
                send(idx, &mut strip_bufs);
            }
        }
        for idx in 0..strip_count {
            let s = &plan.strips[idx];
            if s.kind == 3 {
                shape(
                    idx,
                    used_returns[idx] && !s.mute && (!returns_only || s.solo),
                    &mut strip_bufs,
                    &mut states,
                    &mut envelopes,
                );
                add_buffers(&mut strip_bufs, master, idx, n, 1.0);
            }
        }
        let master_strip = &plan.strips[master];
        shape(
            master,
            !master_strip.mute,
            &mut strip_bufs,
            &mut states,
            &mut envelopes,
        );
        output_left[start..start + n].copy_from_slice(&strip_bufs[master][0][..n]);
        output_right[start..start + n].copy_from_slice(&strip_bufs[master][1][..n]);
    }
    let mut out = Vec::with_capacity(plan.frames * 8);
    for value in output_left {
        out.extend_from_slice(&value.to_le_bytes());
    }
    for value in output_right {
        out.extend_from_slice(&value.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct PlanBytes(Vec<u8>);

    impl PlanBytes {
        fn new(sr: u32, frames: u32) -> Self {
            let mut bytes = Vec::new();
            bytes.extend(sr.to_le_bytes());
            bytes.extend(frames.to_le_bytes());
            Self(bytes)
        }
        fn u8(&mut self, value: u8) -> &mut Self {
            self.0.push(value);
            self
        }
        fn u16(&mut self, value: u16) -> &mut Self {
            self.0.extend(value.to_le_bytes());
            self
        }
        fn u32(&mut self, value: u32) -> &mut Self {
            self.0.extend(value.to_le_bytes());
            self
        }
        fn i32(&mut self, value: i32) -> &mut Self {
            self.0.extend(value.to_le_bytes());
            self
        }
        fn f64(&mut self, value: f64) -> &mut Self {
            self.0.extend(value.to_le_bytes());
            self
        }
        fn source(&mut self, sr: u32, left: &[f32], right: &[f32]) -> &mut Self {
            self.u32(sr).u32(left.len() as u32);
            for value in left.iter().chain(right) {
                self.0.extend(value.to_le_bytes());
            }
            self
        }
        fn pass(&mut self, state: u32, kind: u8, wet: f64, values: &[(&str, f64)]) -> &mut Self {
            self.u32(state).u8(kind).f64(wet).u16(values.len() as u16);
            for (key, value) in values {
                self.u8(key.len() as u8);
                self.0.extend_from_slice(key.as_bytes());
                self.f64(*value);
            }
            self
        }
        fn strip(
            &mut self,
            kind: u8,
            level: f64,
            pan: f64,
            flags: u8,
            route: i32,
            rack: &[(u8, &[(&str, f64)])],
            sends: &[(u32, f64)],
        ) -> &mut Self {
            self.u8(kind).f64(level).f64(pan).u8(flags).i32(route);
            self.i32(-2).f64(0.0);
            self.u32(rack.len() as u32);
            for (i, (kind, values)) in rack.iter().enumerate() {
                self.pass(i as u32, *kind, 1.0, values);
            }
            self.u32(sends.len() as u32);
            for (target, amount) in sends {
                self.u32(*target).f64(*amount);
            }
            self
        }
        fn layer(
            &mut self,
            key: u32,
            strip: i32,
            source_start: f64,
            source_delta: f64,
            gains: (f64, f64),
            rack: &[(u8, &[(&str, f64)])],
        ) -> &mut Self {
            self.u32(key).u32(0).i32(strip);
            self.f64(0.0).f64(1.0).f64(source_start).f64(source_delta);
            self.f64(1.0).f64(gains.0).f64(0.0).f64(gains.1).f64(0.0);
            self.u32(rack.len() as u32);
            for (i, (kind, values)) in rack.iter().enumerate() {
                self.pass(100 + i as u32, *kind, 1.0, values);
            }
            self
        }
        fn event(&mut self, start: u32, count: u32, sample: f64) -> &mut Self {
            self.u32(start).u32(count).f64(sample)
        }
        fn finish(self) -> Vec<u8> {
            self.0
        }
    }

    fn stereo(result: Vec<u8>, frames: usize) -> (Vec<f32>, Vec<f32>) {
        assert_eq!(result.len(), frames * 8);
        let decode = |bytes: &[u8]| {
            bytes
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect::<Vec<f32>>()
        };
        (decode(&result[..frames * 4]), decode(&result[frames * 4..]))
    }

    #[test]
    fn renders_direct_master_stereo_and_fades() {
        let left = [0.1f32, 0.2, 0.3, 0.4];
        let right = [0.5f32, 0.6, 0.7, 0.8];
        let mut b = PlanBytes::new(32000, 4);
        b.u32(1).source(24000, &left, &right).u32(1);
        b.strip(4, 0.0, 0.0, 0, -1, &[], &[]);
        b.u32(0).u32(1);
        b.event(0, 4, 0.0).u32(1);
        b.layer(1, -1, 0.0, 1.0, (1.0, 1.0), &[]);
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 4);
        assert_eq!(l, left);
        assert_eq!(r, right);
    }

    #[test]
    fn routes_through_track_fader_pan_and_master_and_honors_bypass() {
        let left = [0.25f32; 4];
        let right = [0.5f32; 4];
        let mut b = PlanBytes::new(32000, 4);
        b.u32(1).source(32000, &left, &right).u32(2);
        b.strip(0, -6.0206, 0.0, 0, -1, &[], &[]);
        b.strip(
            4,
            0.0,
            0.0,
            0,
            -1,
            &[(8, &[("drive", 40.0), ("mix", 100.0)])],
            &[],
        );
        b.u32(1).u32(1);
        b.event(0, 4, 0.0).u32(1);
        b.layer(1, 0, 0.0, 1.0, (1.0, 1.0), &[]);
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 4);
        assert!(l[0] > 0.2);
        assert!(r[0] > 0.4);
        let (processed_l, _) = (l, r);

        let mut b = PlanBytes::new(32000, 4);
        b.u32(1).source(32000, &left, &right).u32(2);
        b.strip(0, -6.0206, 0.0, 0, -1, &[], &[]);
        b.strip(
            4,
            0.0,
            0.0,
            4,
            -1,
            &[(8, &[("drive", 40.0), ("mix", 100.0)])],
            &[],
        );
        b.u32(1).u32(1);
        b.event(0, 4, 0.0).u32(1);
        b.layer(1, 0, 0.0, 1.0, (1.0, 1.0), &[]);
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 4);
        assert!(processed_l[0] > 0.2);
        assert!(l[0] < 0.13 && l[0] > 0.12);
        assert!(r[0] < 0.26 && r[0] > 0.24);
    }

    #[test]
    fn routes_send_to_return_and_silences_minus_eighty_fader() {
        let left = [0.2f32; 8];
        let right = [0.4f32; 8];
        let mut b = PlanBytes::new(32000, 8);
        b.u32(1).source(32000, &left, &right).u32(3);
        b.strip(0, 0.0, 0.0, 0, -1, &[], &[(1, 1.0)]);
        b.strip(3, 0.0, 0.0, 0, -1, &[], &[]);
        b.strip(4, 0.0, 0.0, 0, -1, &[], &[]);
        b.u32(2).u32(1);
        b.event(0, 8, 0.0).u32(1);
        b.layer(1, 0, 0.0, 1.0, (1.0, 1.0), &[]);
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 8);
        assert!(l[0] > 0.399 && l[0] < 0.401);
        assert!(r[0] > 0.799 && r[0] < 0.801);

        let mut b = PlanBytes::new(32000, 8);
        b.u32(1).source(32000, &left, &right).u32(2);
        b.strip(0, -80.0, 0.0, 0, -1, &[], &[]);
        b.strip(4, 0.0, 0.0, 0, -1, &[], &[]);
        b.u32(1).u32(1);
        b.event(0, 8, 0.0).u32(1);
        b.layer(1, 0, 0.0, 1.0, (1.0, 1.0), &[]);
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 8);
        assert!(l.iter().chain(&r).all(|value| *value == 0.0));
    }

    #[test]
    fn pan_modulates_across_the_block_and_keeps_phase() {
        let left = [0.5f32; 8001];
        let right = [0.25f32; 8001];
        let mut b = PlanBytes::new(8000, 8001);
        b.u32(1).source(8000, &left, &right).u32(1);
        b.strip(4, 0.0, 0.0, 0, -1, &[], &[]);
        b.u32(0).u32(1);
        b.event(0, 8001, 0.0).u32(1);
        b.layer(
            1,
            -1,
            0.0,
            1.0,
            (1.0, 1.0),
            &[(19, &[("depth", 100.0), ("mix", 100.0)])],
        );
        let (l, r) = stereo(mix_console_audio(&b.finish()).unwrap(), 8001);
        assert!(l[0] > 0.49 && r[0] > 0.24);
        assert!(l[2000].abs() < 1e-6 && r[2000] > 0.24);
        assert!(l[6000] > 0.49 && r[6000].abs() < 1e-6);
    }

    #[test]
    #[ignore = "manual cross-language parity harness"]
    fn compares_dumped_ts_fixtures() {
        let Some(dir) = std::env::var_os("ALPHA0_MIX_PARITY") else {
            return;
        };
        let mut names = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "plan"))
            .collect::<Vec<_>>();
        names.sort();
        let mut failed = 0;
        for path in names {
            let name = path.file_stem().unwrap().to_string_lossy().to_string();
            let plan = std::fs::read(&path).unwrap();
            let out = mix_console_audio(&plan).unwrap();
            let left = out
                .chunks_exact(4)
                .take(out.len() / 8)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect::<Vec<_>>();
            let right = out
                .chunks_exact(4)
                .skip(out.len() / 8)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect::<Vec<_>>();
            let expected = std::fs::read(path.with_extension("f32")).unwrap();
            let want: Vec<f32> = expected
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect();
            let n = want.len() / 2;
            let mut worst = 0.0f32;
            let mut at = 0usize;
            let mut rms = 0.0f64;
            let mut peak = 0.0f32;
            for i in 0..n {
                for (ch, got) in [&left, &right].into_iter().enumerate() {
                    let d = (got[i] - want[ch * n + i]).abs();
                    if d > worst {
                        worst = d;
                        at = ch * n + i;
                    }
                    rms += (d as f64) * (d as f64);
                    peak = peak.max(want[ch * n + i].abs());
                }
            }
            let rms = (rms / (2 * n) as f64).sqrt();
            let bad = worst > 2e-4;
            if bad {
                failed += 1;
            }
            println!(
                "{name}: {n} frames, peak {peak:.4}, max diff {worst:.3e} at {at} (want {:.5}), rms {rms:.3e}{}",
                want[at],
                if bad { "  <-- FAIL" } else { "" }
            );
        }
        assert_eq!(failed, 0, "{failed} parity cases differ");
    }
    #[test]
    fn rejects_malformed_or_trailing_plans() {
        let mut b = PlanBytes::new(32000, 4);
        b.u32(1).source(32000, &[0.0; 4], &[0.0; 4]).u32(1);
        b.strip(4, 0.0, 0.0, 0, -1, &[], &[]).u32(0).u32(0);
        let mut plan = b.finish();
        assert!(mix_console_audio(&plan).is_ok());
        let mut trailing = plan.clone();
        trailing.push(0);
        assert!(mix_console_audio(&trailing).is_err());
        assert!(mix_console_audio(&[]).is_err());
        let mut bad = plan[..plan.len() - 1].to_vec();
        assert!(mix_console_audio(&bad).is_err());
        plan.clear();
        let mut b = PlanBytes::new(32000, 4);
        b.u32(1).source(32000, &[0.0; 4], &[0.0; 4]).u32(1);
        b.strip(3, 0.0, 0.0, 0, -1, &[], &[]).u32(0).u32(0);
        bad = b.finish();
        assert!(mix_console_audio(&bad).is_err());
    }
}
