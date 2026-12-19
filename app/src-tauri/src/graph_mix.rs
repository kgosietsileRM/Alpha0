use serde::Deserialize;
use std::collections::HashMap;
use std::f64::consts::PI;

const MAX_FRAMES: u32 = 24_000_000;
const MAX_TRACKS: usize = 256;
const MAX_NODES: usize = 4096;
const MAX_BYTES: usize = 8 * 1024 * 1024;
const TAU: f64 = PI * 2.0;

fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    v.max(lo).min(hi)
}

fn bounded(v: f64) -> f64 {
    if v.is_finite() {
        clamp(v, -1e7, 1e7)
    } else {
        0.0
    }
}

fn num(v: f64, fallback: f64) -> f64 {
    if v.is_finite() {
        v
    } else {
        fallback
    }
}

fn db(v: f64) -> f64 {
    if v <= -80.0 {
        0.0
    } else {
        10f64.powf(v / 20.0)
    }
}

fn js_mod(v: f64, n: f64) -> f64 {
    ((v % n) + n) % n
}

fn waveform(wave: &str, cycles: f64) -> f64 {
    let t = js_mod(cycles, 1.0);
    match wave {
        "Sawtooth" => t * 2.0 - 1.0,
        "Square" => {
            if t < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        "Cosine" => (t * TAU).cos(),
        "Triangle" => 1.0 - 4.0 * (t - 0.5).abs(),
        _ => (TAU * t).sin(),
    }
}

fn math(op: &str, a: f64, b: f64) -> f64 {
    match op {
        "Subtract" => a - b,
        "Multiply" => a * b,
        "Divide" => {
            if b != 0.0 {
                a / b
            } else {
                0.0
            }
        }
        "Power" => a.powf(b),
        "Modulo" => {
            if b != 0.0 {
                js_mod(a, b.abs())
            } else {
                0.0
            }
        }
        "Minimum" => a.min(b),
        "Maximum" => a.max(b),
        "Atan2" => a.atan2(b),
        "Sine" => a.sin(),
        "Cosine" => a.cos(),
        "Tangent" => a.tan(),
        "Absolute" => a.abs(),
        "Square root" => a.max(0.0).sqrt(),
        "Floor" => a.floor(),
        "Ceil" => a.ceil(),
        "Round" => (a + 0.5).floor(),
        "Fraction" => a - a.floor(),
        "Degrees" => (a * 180.0) / PI,
        "Radians" => a * PI / 180.0,
        "Sign" => a.signum(),
        "Logarithm" => {
            if a > 0.0 {
                a.ln()
            } else {
                0.0
            }
        }
        "Exponential" => a.exp(),
        _ => a + b,
    }
}

fn to_int32(v: f64) -> i32 {
    let t = v.trunc();
    let m = t.rem_euclid(4294967296.0);
    if m >= 2147483648.0 {
        (m - 4294967296.0) as i32
    } else {
        m as i32
    }
}

fn seed_rand(seed: f64) -> impl FnMut() -> f64 {
    let mut s = to_int32(seed);
    move || {
        s = (s ^ ((s as u32) >> 15) as i32)
            .wrapping_mul(1 | s)
            .wrapping_add(0x6d2b79f5);
        s ^= s.wrapping_add(((s ^ ((s as u32) >> 7) as i32).wrapping_mul(61 | s)) as i32);
        (((s ^ ((s as u32) >> 14) as i32) as u32) as f64) / 4294967296.0
    }
}

#[derive(Deserialize, Clone)]
#[serde(untagged)]
enum ScalarInput {
    Literal(f64),
    Ref { src: usize },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphNode {
    id: String,
    kind: String,
    #[serde(default)]
    muted: bool,
    #[serde(default)]
    audio: Option<usize>,
    #[serde(default)]
    a: Option<usize>,
    #[serde(default)]
    b: Option<usize>,
    #[serde(default)]
    nums: HashMap<String, ScalarInput>,
    #[serde(default)]
    wave: String,
    #[serde(default)]
    #[allow(dead_code)]
    route: String,
    #[serde(default)]
    mode: String,
    #[serde(default)]
    op: String,
    #[serde(default)]
    curve: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphTrack {
    level: f64,
    pan: f64,
    start: f64,
    end: f64,
    fade_in: f64,
    fade_out: f64,
    nodes: Vec<GraphNode>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphMixPlan {
    sr: u32,
    fps: f64,
    from: f64,
    frames: u32,
    tracks: Vec<GraphTrack>,
}

#[derive(Clone)]
struct Part {
    frequency: f64,
    wave: String,
    gain: f64,
    pan: f64,
}

struct Evaluator<'a> {
    nodes: &'a [GraphNode],
    scalars: Vec<Option<f64>>,
    audios: Vec<Vec<Part>>,
    frame: f64,
    fps: f64,
}

impl<'a> Evaluator<'a> {
    fn new(nodes: &'a [GraphNode], frame: f64, fps: f64) -> Self {
        Self {
            nodes,
            scalars: vec![None; nodes.len()],
            audios: vec![Vec::new(); nodes.len()],
            frame,
            fps,
        }
    }

    fn scalar_ref(&self, src: usize) -> Option<f64> {
        self.scalars.get(src).copied().flatten()
    }

    fn input(&self, node: &GraphNode, key: &str, fallback: f64) -> Option<f64> {
        match node.nums.get(key) {
            Some(ScalarInput::Literal(v)) => Some(bounded(num(*v, fallback))),
            Some(ScalarInput::Ref { src }) => self.scalar_ref(*src).map(bounded),
            None => Some(bounded(fallback)),
        }
    }

    fn time_input(&self, node: &GraphNode) -> Option<f64> {
        match node.nums.get("time") {
            Some(ScalarInput::Literal(v)) => Some(bounded(num(*v, self.frame / self.fps))),
            Some(ScalarInput::Ref { src }) => self.scalar_ref(*src).map(bounded),
            None => Some(bounded(self.frame / self.fps)),
        }
    }

    fn audio(&self, index: Option<usize>) -> Vec<Part> {
        index
            .and_then(|i| self.audios.get(i))
            .cloned()
            .unwrap_or_default()
    }

    fn eval(&mut self, idx: usize) -> Result<(), String> {
        let node = &self.nodes[idx];
        if node.muted {
            return Ok(());
        }
        match node.kind.as_str() {
            "wave" => {
                let frequency = match self.input(node, "frequency", 1.0) {
                    Some(v) => v,
                    None => return Ok(()),
                };
                let amplitude = match self.input(node, "amplitude", 50.0) {
                    Some(v) => v,
                    None => return Ok(()),
                };
                let phase = match self.input(node, "phase", 0.0) {
                    Some(v) => v,
                    None => return Ok(()),
                };
                let base = match self.input(node, "base", 0.0) {
                    Some(v) => v,
                    None => return Ok(()),
                };
                let time = match self.time_input(node) {
                    Some(v) => v,
                    None => return Ok(()),
                };
                self.scalars[idx] = Some(bounded(
                    base + amplitude * waveform(&node.wave, time * frequency + phase),
                ));
            }
            "value" => {
                if let Some(v) = self.input(node, "number", 1.0) {
                    self.scalars[idx] = Some(v);
                }
            }
            "math" => {
                let (Some(a), Some(b)) = (self.input(node, "a", 0.0), self.input(node, "b", 0.0))
                else {
                    return Ok(());
                };
                self.scalars[idx] = Some(bounded(math(&node.op, a, b)));
            }
            "clamp" => {
                let (Some(v), Some(min), Some(max)) = (
                    self.input(node, "value", 0.0),
                    self.input(node, "min", 0.0),
                    self.input(node, "max", 1.0),
                ) else {
                    return Ok(());
                };
                self.scalars[idx] = Some(clamp(v, min.min(max), min.max(max)));
            }
            "mix" => {
                let (Some(a), Some(b), Some(t)) = (
                    self.input(node, "a", 0.0),
                    self.input(node, "b", 1.0),
                    self.input(node, "factor", 0.5),
                ) else {
                    return Ok(());
                };
                self.scalars[idx] = Some(bounded(a + (b - a) * t));
            }
            "map" => {
                let (Some(v), Some(a), Some(b), Some(c), Some(d)) = (
                    self.input(node, "value", 0.0),
                    self.input(node, "a", 0.0),
                    self.input(node, "b", 1.0),
                    self.input(node, "c", 0.0),
                    self.input(node, "d", 100.0),
                ) else {
                    return Ok(());
                };
                let span = b - a;
                let u = (v - a) / if span != 0.0 { span } else { 1.0 };
                let k = if node.mode == "Linear" {
                    u
                } else {
                    clamp(u, 0.0, 1.0)
                };
                let t = if node.mode == "Smoothstep" {
                    k * k * (3.0 - 2.0 * k)
                } else {
                    k
                };
                self.scalars[idx] = Some(bounded(c + (d - c) * t));
            }
            "noise" => {
                let (Some(time), Some(frequency), Some(amplitude), Some(seed)) = (
                    self.time_input(node),
                    self.input(node, "frequency", 1.0),
                    self.input(node, "amplitude", 50.0),
                    self.input(node, "seed", 1.0),
                ) else {
                    return Ok(());
                };
                let p = time * frequency;
                let j = p.floor();
                let u = p - j;
                let noise = |i: f64| 2.0 * seed_rand(i * 5737.0 + seed)() - 1.0;
                let a = noise(j);
                let b = noise(j + 1.0);
                self.scalars[idx] =
                    Some(bounded(amplitude * (a + (b - a) * u * u * (3.0 - 2.0 * u))));
            }
            "tone" => {
                let (Some(frequency), Some(gain), Some(pan)) = (
                    self.input(node, "frequency", 220.0),
                    self.input(node, "gain", -24.0),
                    self.input(node, "pan", 0.0),
                ) else {
                    return Ok(());
                };
                self.audios[idx] = vec![Part {
                    frequency: clamp(frequency, 0.0, 16000.0),
                    wave: node.wave.clone(),
                    gain: db(gain),
                    pan,
                }];
            }
            "fader" | "fadeAudio" => {
                let Some(level) = self.input(node, "level", 75.0) else {
                    return Ok(());
                };
                let mut gain = clamp(level * 0.01, 0.0, 4.0);
                if node.kind == "fadeAudio" {
                    let (Some(t), Some(a), Some(b), Some(attack), Some(release)) = (
                        self.time_input(node),
                        self.input(node, "start", 0.0),
                        self.input(node, "end", 6.0),
                        self.input(node, "attack", 0.5),
                        self.input(node, "release", 1.0),
                    ) else {
                        return Ok(());
                    };
                    gain = if t < a || t >= b {
                        0.0
                    } else {
                        clamp(
                            (if attack > 0.0 { (t - a) / attack } else { 1.0 }).min(
                                if release > 0.0 {
                                    (b - t) / release
                                } else {
                                    1.0
                                },
                            ),
                            0.0,
                            1.0,
                        )
                    };
                    if node.curve == "Smooth" {
                        gain = gain * gain * (3.0 - 2.0 * gain);
                    }
                    if node.curve == "Equal power" {
                        gain = (gain * PI * 0.5).sin();
                    }
                }
                let parts = self.audio(node.audio);
                self.audios[idx] = parts
                    .into_iter()
                    .map(|p| Part {
                        gain: clamp(p.gain * gain, 0.0, 100.0),
                        ..p
                    })
                    .collect();
            }
            "volume" | "audioOut" => {
                let (Some(gain), Some(pan)) =
                    (self.input(node, "gain", 0.0), self.input(node, "pan", 0.0))
                else {
                    return Ok(());
                };
                let level = db(gain);
                let parts = self.audio(node.audio);
                let bus: Vec<Part> = parts
                    .into_iter()
                    .map(|p| Part {
                        gain: clamp(p.gain * level, 0.0, 100.0),
                        pan: p.pan + pan,
                        ..p
                    })
                    .collect();
                if node.kind == "audioOut" {
                    if !bus.is_empty() {
                        self.audios[idx] = bus;
                    }
                } else {
                    self.audios[idx] = bus;
                }
            }
            "mixer" => {
                let Some(factor) = self.input(node, "factor", 0.5) else {
                    return Ok(());
                };
                let t = clamp(factor, 0.0, 1.0);
                let sum = node.mode == "Sum";
                let mut out = Vec::new();
                for mut p in self.audio(node.a) {
                    p.gain *= if sum { 1.0 } else { 1.0 - t };
                    out.push(p);
                }
                for mut p in self.audio(node.b) {
                    p.gain *= if sum { 1.0 } else { t };
                    out.push(p);
                }
                self.audios[idx] = out;
            }
            _ => return Err(format!("Unsupported graph node {}", node.kind)),
        }
        Ok(())
    }
}

fn validate_nodes(nodes: &[GraphNode]) -> Result<(), String> {
    if nodes.len() > MAX_NODES {
        return Err("Graph mix plan has too many nodes".into());
    }
    let valid = [
        "wave",
        "value",
        "math",
        "clamp",
        "mix",
        "map",
        "noise",
        "tone",
        "fader",
        "fadeAudio",
        "volume",
        "audioOut",
        "mixer",
    ];
    let mut seen = std::collections::HashSet::new();
    for (i, node) in nodes.iter().enumerate() {
        if node.id.is_empty() || !seen.insert(node.id.as_str()) {
            return Err("Graph mix plan has a missing or duplicate node id".into());
        }
        if !valid.contains(&node.kind.as_str()) {
            return Err(format!("Unsupported graph node {}", node.kind));
        }
        for r in [node.audio, node.a, node.b].into_iter().flatten() {
            if r >= i {
                return Err("Graph mix plan nodes are not ordered".into());
            }
        }
        for v in node.nums.values() {
            match v {
                ScalarInput::Literal(x) if !x.is_finite() => {
                    return Err("Graph mix plan has a non-finite value".into());
                }
                ScalarInput::Ref { src } if *src >= i => {
                    return Err("Graph mix plan nodes are not ordered".into());
                }
                _ => {}
            }
        }
    }
    Ok(())
}

fn amp_at(track: &GraphTrack, frame: f64) -> f64 {
    if !(frame >= track.start && frame < track.end) {
        return 0.0;
    }
    let level = clamp(num(track.level, 0.0), -85.0, 12.0);
    let a = track.fade_in;
    let b = track.fade_out;
    let fade = 0f64
        .max(1f64.min(if a > 0.0 {
            (frame - track.start) / a
        } else {
            1.0
        }))
        .min(if b > 0.0 {
            (track.end - frame) / b
        } else {
            1.0
        });
    (10f64.powf(level / 20.0)) * fade
}

fn render_track(
    track: &GraphTrack,
    plan: &GraphMixPlan,
    step: f64,
    left: &mut [f32],
    right: &mut [f32],
) -> Result<(), String> {
    validate_nodes(&track.nodes)?;
    let n = plan.frames as usize;
    let mut j = 0;
    while j < n {
        let k = (plan.from + j as f64 * step + 1e-8).floor();
        let mut end = j + 1;
        while end < n && (plan.from + end as f64 * step + 1e-8).floor() == k {
            end += 1;
        }
        let mut ev = Evaluator::new(&track.nodes, k, plan.fps);
        for i in 0..track.nodes.len() {
            ev.eval(i)?;
        }
        let amp = amp_at(track, k);
        if amp != 0.0 {
            let mut parts = Vec::new();
            for (node, bus) in track.nodes.iter().zip(ev.audios.iter()) {
                if node.kind == "audioOut" {
                    parts.extend(bus.iter().cloned());
                }
            }
            for part in parts {
                let gain = part.gain * amp;
                let pan = part.pan + track.pan;
                let gl = gain * clamp(1.0 - pan / 100.0, 0.0, 1.0);
                let gr = gain * clamp(1.0 + pan / 100.0, 0.0, 1.0);
                if gl == 0.0 && gr == 0.0 {
                    continue;
                }
                for i in j..end {
                    let cycles = ((plan.from + i as f64 * step) * part.frequency) / plan.fps;
                    let sample = waveform(&part.wave, cycles);
                    left[i] += (sample * gl) as f32;
                    right[i] += (sample * gr) as f32;
                }
            }
        }
        j = end;
    }
    Ok(())
}

pub fn mix_graph_audio(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err("Graph mix request is empty or too large".into());
    }
    let plan: GraphMixPlan = serde_json::from_slice(bytes)
        .map_err(|error| format!("Invalid graph mix plan: {error}"))?;
    if !(8000..=192000).contains(&plan.sr)
        || !plan.fps.is_finite()
        || plan.fps <= 0.0
        || !plan.from.is_finite()
        || plan.from < 0.0
        || plan.frames == 0
        || plan.frames > MAX_FRAMES
        || plan.tracks.is_empty()
        || plan.tracks.len() > MAX_TRACKS
    {
        return Err("Invalid graph mix plan header".into());
    }
    for track in &plan.tracks {
        for v in [
            track.level,
            track.pan,
            track.start,
            track.end,
            track.fade_in,
            track.fade_out,
        ] {
            if !v.is_finite() {
                return Err("Graph mix plan has a non-finite track value".into());
            }
        }
    }
    let n = plan.frames as usize;
    let mut left = vec![0f32; n];
    let mut right = vec![0f32; n];
    let step = plan.fps / plan.sr as f64;
    for track in &plan.tracks {
        render_track(track, &plan, step, &mut left, &mut right)?;
    }
    let mut out = Vec::with_capacity(n * 8);
    for sample in &left {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    for sample in &right {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn node(kind: &str, extra: serde_json::Value) -> serde_json::Value {
        let mut obj = json!({ "id": format!("n-{}", kind), "kind": kind });
        if let (Some(target), Some(src)) = (obj.as_object_mut(), extra.as_object()) {
            for (k, v) in src {
                target.insert(k.clone(), v.clone());
            }
        }
        obj
    }

    fn tone_plan(nodes: Vec<serde_json::Value>, track: serde_json::Value) -> Vec<u8> {
        let mut track = track;
        if let Some(obj) = track.as_object_mut() {
            obj.insert("nodes".into(), json!(nodes));
        }
        serde_json::to_vec(&json!({
            "sr": 48000,
            "fps": 24.0,
            "from": 0.0,
            "frames": 4,
            "tracks": [track]
        }))
        .unwrap()
    }

    fn f32s(bytes: &[u8]) -> (Vec<f32>, Vec<f32>) {
        let n = bytes.len() / 8;
        let left = bytes[..n * 4]
            .chunks_exact(4)
            .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
            .collect();
        let right = bytes[n * 4..]
            .chunks_exact(4)
            .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
            .collect();
        (left, right)
    }

    #[test]
    fn renders_phase_locked_sine_and_applies_group_pan() {
        let bytes = tone_plan(
            vec![
                node(
                    "tone",
                    json!({ "nums": { "frequency": 12000.0, "gain": -6.0, "pan": 0.0 }, "wave": "Sine" }),
                ),
                node(
                    "audioOut",
                    json!({ "audio": 0, "nums": { "gain": 0.0, "pan": 0.0 }, "route": "Add to scene" }),
                ),
            ],
            json!({
                "level": 0.0, "pan": 50.0, "start": 0.0, "end": 10.0, "fadeIn": 0.0, "fadeOut": 0.0
            }),
        );
        let (left, right) = f32s(&mix_graph_audio(&bytes).unwrap());
        assert_eq!(left.len(), 4);
        let amp = db(-6.0);
        let gl = amp * 0.5;
        let expected = [0.0, gl, 0.0, -gl];
        for i in 0..4 {
            assert!((left[i] as f64 - expected[i]).abs() < 1e-6, "{left:?}");
            assert!(
                (right[i] as f64 - expected[i] * 2.0).abs() < 1e-6,
                "{right:?}"
            );
        }
    }

    #[test]
    fn evaluates_scalar_modulation_fader_envelope_and_mixer() {
        let bytes = tone_plan(
            vec![
                node(
                    "wave",
                    json!({ "wave": "Cosine", "nums": { "frequency": 0.0, "amplitude": 0.0, "phase": 0.0, "base": -12.0 } }),
                ),
                node(
                    "tone",
                    json!({ "nums": { "frequency": 12000.0, "gain": { "src": 0 }, "pan": 0.0 }, "wave": "Sine" }),
                ),
                node("fader", json!({ "audio": 1, "nums": { "level": 50.0 } })),
                node(
                    "fadeAudio",
                    json!({ "audio": 2, "nums": { "start": 0.0, "end": 10.0, "attack": 0.0, "release": 0.0 }, "curve": "Linear" }),
                ),
                node(
                    "mixer",
                    json!({ "a": 3, "nums": { "factor": 0.5 }, "mode": "Crossfade" }),
                ),
                node(
                    "audioOut",
                    json!({ "audio": 4, "nums": { "gain": 0.0, "pan": 0.0 }, "route": "Add to scene" }),
                ),
            ],
            json!({
                "level": 0.0, "pan": 0.0, "start": 0.0, "end": 10.0, "fadeIn": 0.0, "fadeOut": 0.0
            }),
        );
        let (left, _) = f32s(&mix_graph_audio(&bytes).unwrap());
        let amp = db(-12.0) * 0.5 * 0.5;
        let expected = [0.0, amp, 0.0, -amp];
        for i in 0..4 {
            assert!((left[i] as f64 - expected[i]).abs() < 1e-6, "{left:?}");
        }
    }

    #[test]
    fn applies_timeline_fades_and_state_validation() {
        let nodes = vec![
            node(
                "tone",
                json!({ "nums": { "frequency": 12000.0, "gain": 0.0, "pan": 0.0 }, "wave": "Sine" }),
            ),
            node(
                "audioOut",
                json!({ "audio": 0, "nums": { "gain": 0.0, "pan": 0.0 }, "route": "Add to scene" }),
            ),
        ];
        let plan = |start: f64, end: f64, fade_in: f64| {
            let mut v: serde_json::Value =
                serde_json::from_slice(&tone_plan(
                    nodes.clone(),
                    json!({
                        "level": 0.0, "pan": 0.0, "start": start, "end": end, "fadeIn": fade_in, "fadeOut": 0.0
                    }),
                ))
                .unwrap();
            v["frames"] = json!(2002);
            serde_json::to_vec(&v).unwrap()
        };
        assert!(f32s(&mix_graph_audio(&plan(0.0, 1.0, 0.0)).unwrap()).0[1].abs() > 0.9);
        assert!(f32s(&mix_graph_audio(&plan(2.0, 10.0, 0.0)).unwrap()).0[2001].abs() < 1e-6);
        let faded = f32s(&mix_graph_audio(&plan(0.0, 10.0, 2.0)).unwrap()).0[2001];
        assert!((faded.abs() - 0.5).abs() < 1e-6);
        assert!(mix_graph_audio(b"{}").is_err());
        let mut broken: serde_json::Value = serde_json::from_slice(&plan(0.0, 10.0, 0.0)).unwrap();
        broken["tracks"][0]["nodes"][0]["audio"] = json!(0);
        assert!(mix_graph_audio(&serde_json::to_vec(&broken).unwrap()).is_err());
    }

    #[test]
    fn evaluates_math_map_and_seeded_noise_scalars() {
        let mut nodes = vec![
            node("value", json!({ "nums": { "number": 2.0 } })),
            node(
                "math",
                json!({ "op": "Multiply", "nums": { "a": { "src": 0 }, "b": 3.0 } }),
            ),
            node(
                "map",
                json!({
                    "mode": "Smoothstep",
                    "nums": { "value": { "src": 1 }, "a": 0.0, "b": 6.0, "c": -18.0, "d": -6.0 }
                }),
            ),
            node(
                "noise",
                json!({ "nums": { "frequency": 2.0, "amplitude": 50.0, "seed": 7.0 } }),
            ),
            node(
                "tone",
                json!({ "nums": { "frequency": 880.0, "gain": { "src": 2 }, "pan": 0.0 } }),
            ),
            node(
                "tone",
                json!({ "nums": { "frequency": 440.0, "gain": { "src": 3 }, "pan": 0.0 } }),
            ),
            node(
                "mixer",
                json!({ "mode": "Sum", "a": 4, "b": 5, "nums": { "factor": 0.5 } }),
            ),
            node(
                "audioOut",
                json!({ "audio": 6, "nums": { "gain": 0.0, "pan": 0.0 } }),
            ),
        ];
        for (i, n) in nodes.iter_mut().enumerate() {
            n["id"] = json!(format!("scalar-{i}"));
        }
        let bytes = tone_plan(
            nodes,
            json!({ "level": 0.0, "pan": 0.0, "start": 0.0, "end": 8.0, "fadeIn": 0.0, "fadeOut": 0.0 }),
        );
        let mut plan: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        plan["frames"] = json!(1600);
        let first = mix_graph_audio(&serde_json::to_vec(&plan).unwrap()).unwrap();
        let (left, right) = f32s(&first);
        assert!(left.iter().all(|v| v.is_finite() && v.abs() < 1.0));
        assert_eq!(left, right);
        assert!(left.iter().any(|v| v.abs() > 1e-3));
        assert!(left[..160].iter().any(|v| v.abs() > 1e-3));
        assert_eq!(
            first,
            mix_graph_audio(&serde_json::to_vec(&plan).unwrap()).unwrap()
        );
        plan["tracks"][0]["nodes"][3]["nums"]["seed"] = json!(8.0);
        assert_ne!(
            first,
            mix_graph_audio(&serde_json::to_vec(&plan).unwrap()).unwrap()
        );
    }
}
