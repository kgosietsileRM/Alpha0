//! Batch sampling for plain timeline property tracks, mirroring
//! `src/model/interpolate.ts::rawValue` and `easeAt`.
//!
//! Request (little-endian):
//!   u32 frame_count
//!   f64 frame[frame_count]
//!   u32 track_count
//!   for each track:
//!     f64 default value
//!     u8 control (0 smooth/normal, 1 fixed, 2 discrete)
//!     u8 before mode (0 hold, 1 cycle, 2 ping-pong, 3 continue)
//!     u8 after mode (same encoding)
//!     u32 key_count
//!     for each key:
//!       u8 ease (0 cubic, 1 hold, 2 spring, 3 elastic, 4 bounce, 5 linear)
//!       f64 frame, f64 value
//!       4 x f64 cubic control points
//!
//! Response: track_count * frame_count f64 values, track-major: every frame of
//! track 0, then every frame of track 1, and so on.

const MAX_REQUEST: usize = 64 * 1024 * 1024;
const MAX_TRACKS: usize = 4096;
const MAX_FRAMES: usize = 100_000;
const MAX_KEYS: usize = 100_000;
const TRACK_HEADER: usize = 15;
const KEY_SIZE: usize = 49;

#[derive(Clone)]
struct Key {
    ease: u8,
    f: f64,
    v: f64,
    b: [f64; 4],
}

#[derive(Clone)]
struct Track {
    v: f64,
    control: u8,
    before: u8,
    after: u8,
    keys: Vec<Key>,
}

fn u32_at(input: &[u8], i: usize) -> Result<usize, String> {
    let bytes = input.get(i..i + 4).ok_or("Truncated timeline sample request")?;
    Ok(u32::from_le_bytes(bytes.try_into().unwrap()) as usize)
}

fn f64_at(input: &[u8], i: usize) -> Result<f64, String> {
    let bytes = input.get(i..i + 8).ok_or("Truncated timeline sample request")?;
    Ok(f64::from_le_bytes(bytes.try_into().unwrap()))
}

fn read_u32(input: &[u8], at: &mut usize) -> Result<usize, String> {
    let value = u32_at(input, *at)?;
    *at += 4;
    Ok(value)
}

fn read_f64(input: &[u8], at: &mut usize) -> Result<f64, String> {
    let value = f64_at(input, *at)?;
    *at += 8;
    Ok(value)
}

fn read_u8(input: &[u8], at: &mut usize) -> Result<u8, String> {
    let value = *input.get(*at).ok_or("Truncated timeline sample request")?;
    *at += 1;
    Ok(value)
}

fn mod_f64(v: f64, d: f64) -> f64 {
    ((v % d) + d) % d
}

fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

fn bezier(a: f64, b: f64, t: f64) -> f64 {
    3.0 * (1.0 - t) * (1.0 - t) * t * a + 3.0 * (1.0 - t) * t * t * b + t * t * t
}

fn bez_t(x1: f64, x2: f64, x: f64) -> f64 {
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..14 {
        let t = (lo + hi) * 0.5;
        if bezier(x1, x2, t) < x {
            lo = t;
        } else {
            hi = t;
        }
    }
    (lo + hi) * 0.5
}

fn ease_at(key: &Key, t: f64) -> f64 {
    if t <= 0.0 || t >= 1.0 {
        return t;
    }
    match key.ease {
        1 => 0.0,
        2 => 1.0 - (-6.0 * t).exp() * (t * 11.0).cos() * (1.0 - t),
        3 => 1.0 - (-4.0 * t).exp() * (t * 20.0).cos() * (1.0 - t),
        4 => {
            let a = 7.5625;
            let b = 2.75;
            if t < 1.0 / b {
                a * t * t
            } else if t < 2.0 / b {
                let t = t - 1.5 / b;
                a * t * t + 0.75
            } else if t < 2.5 / b {
                let t = t - 2.25 / b;
                a * t * t + 0.9375
            } else {
                let t = t - 2.625 / b;
                a * t * t + 0.984375
            }
        }
        5 => t,
        _ => {
            let b = key.b;
            bezier(b[1], b[3], bez_t(b[0], b[2], t))
        }
    }
}

fn preceding(keys: &[Key], f: f64) -> usize {
    let (mut lo, mut hi) = (0usize, keys.len());
    while lo < hi {
        let m = (lo + hi) >> 1;
        if keys[m].f <= f {
            lo = m + 1;
        } else {
            hi = m;
        }
    }
    lo.saturating_sub(1)
}

fn raw_value(track: &Track, frame: f64) -> f64 {
    let keys = &track.keys;
    if keys.is_empty() || track.control == 1 {
        return track.v;
    }
    if keys.len() == 1 {
        return keys[0].v;
    }
    let a = &keys[0];
    let b = &keys[keys.len() - 1];
    let d = b.f - a.f;
    let mut f = frame;
    if f < a.f || f > b.f {
        let mode = if f < a.f { track.before } else { track.after };
        if mode == 1 {
            f = a.f + mod_f64(f - a.f, d);
        } else if mode == 2 {
            f = a.f + d - (mod_f64(f - a.f, d * 2.0) - d).abs();
        } else if mode == 3 && track.control != 2 {
            let (c, z) = if f < a.f {
                (&keys[0], &keys[1])
            } else {
                (&keys[keys.len() - 2], &keys[keys.len() - 1])
            };
            let denom = z.f - c.f;
            return c.v + ((f - c.f) * (z.v - c.v)) / if denom == 0.0 { 1.0 } else { denom };
        }
    }
    if f <= a.f {
        return a.v;
    }
    if f >= b.f {
        return b.v;
    }
    let idx = preceding(keys, f);
    let x = &keys[idx];
    let Some(y) = keys.get(idx + 1) else {
        return x.v;
    };
    if x.f == f || track.control == 2 {
        return x.v;
    }
    let u = (f - x.f) / (y.f - x.f);
    mix(x.v, y.v, ease_at(x, u))
}

fn parse(input: &[u8]) -> Result<(Vec<f64>, Vec<Track>), String> {
    if input.len() < 8 || input.len() > MAX_REQUEST {
        return Err("Invalid timeline sample request size".into());
    }
    let mut at = 0;
    let frame_count = read_u32(input, &mut at)?;
    if frame_count == 0 || frame_count > MAX_FRAMES {
        return Err("Invalid timeline frame count".into());
    }
    let mut frames = Vec::with_capacity(frame_count);
    for _ in 0..frame_count {
        frames.push(read_f64(input, &mut at)?);
    }
    let track_count = read_u32(input, &mut at)?;
    if track_count > MAX_TRACKS {
        return Err("Too many timeline tracks".into());
    }
    if track_count
        .checked_mul(frame_count)
        .and_then(|v| v.checked_mul(8))
        .map_or(true, |bytes| bytes > MAX_REQUEST)
    {
        return Err("Timeline response too large".into());
    }
    let mut tracks = Vec::with_capacity(track_count);
    for _ in 0..track_count {
        if input.len().saturating_sub(at) < TRACK_HEADER {
            return Err("Truncated timeline track".into());
        }
        let v = read_f64(input, &mut at)?;
        let control = read_u8(input, &mut at)?;
        let before = read_u8(input, &mut at)?;
        let after = read_u8(input, &mut at)?;
        if control > 2 || before > 3 || after > 3 {
            return Err("Invalid timeline track mode".into());
        }
        let key_count = read_u32(input, &mut at)?;
        if key_count > MAX_KEYS
            || key_count
                .checked_mul(KEY_SIZE)
                .map_or(true, |bytes| input.len().saturating_sub(at) < bytes)
        {
            return Err("Invalid timeline key count".into());
        }
        let mut keys = Vec::with_capacity(key_count);
        for _ in 0..key_count {
            let ease = read_u8(input, &mut at)?;
            if ease > 5 {
                return Err("Invalid timeline easing".into());
            }
            let f = read_f64(input, &mut at)?;
            let kv = read_f64(input, &mut at)?;
            let b = [
                read_f64(input, &mut at)?,
                read_f64(input, &mut at)?,
                read_f64(input, &mut at)?,
                read_f64(input, &mut at)?,
            ];
            keys.push(Key { ease, f, v: kv, b });
        }
        tracks.push(Track {
            v,
            control,
            before,
            after,
            keys,
        });
    }
    if at != input.len() {
        return Err("Trailing timeline sample bytes".into());
    }
    Ok((frames, tracks))
}

pub fn sample_tracks(input: &[u8]) -> Result<Vec<u8>, String> {
    let (frames, tracks) = parse(input)?;
    let count = tracks.len() * frames.len();
    let mut out = Vec::with_capacity(count * 8);
    for track in &tracks {
        for &frame in &frames {
            out.extend_from_slice(&raw_value(track, frame).to_le_bytes());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(f: f64, v: f64, ease: u8, b: [f64; 4]) -> Key {
        Key { ease, f, v, b }
    }

    fn request(tracks: &[Track], frames: &[f64]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(frames.len() as u32).to_le_bytes());
        for f in frames {
            out.extend_from_slice(&f.to_le_bytes());
        }
        out.extend_from_slice(&(tracks.len() as u32).to_le_bytes());
        for t in tracks {
            out.extend_from_slice(&t.v.to_le_bytes());
            out.push(t.control);
            out.push(t.before);
            out.push(t.after);
            out.extend_from_slice(&(t.keys.len() as u32).to_le_bytes());
            for k in &t.keys {
                out.push(k.ease);
                out.extend_from_slice(&k.f.to_le_bytes());
                out.extend_from_slice(&k.v.to_le_bytes());
                for c in k.b {
                    out.extend_from_slice(&c.to_le_bytes());
                }
            }
        }
        out
    }

    fn values(input: &[u8]) -> Vec<f64> {
        let bytes = sample_tracks(input).unwrap();
        bytes
            .chunks_exact(8)
            .map(|c| f64::from_le_bytes(c.try_into().unwrap()))
            .collect()
    }

    fn linear_track() -> Track {
        Track {
            v: 0.0,
            control: 0,
            before: 0,
            after: 0,
            keys: vec![
                key(10.0, 2.0, 5, [0.0; 4]),
                key(20.0, 12.0, 5, [0.0; 4]),
            ],
        }
    }

    #[test]
    fn interpolates_keyed_values_and_cubic_easing() {
        let mut track = linear_track();
        assert_eq!(
            values(&request(&[track.clone()], &[10.0, 13.0, 20.0, 23.0])),
            vec![2.0, 5.0, 12.0, 12.0]
        );
        track.keys[0].ease = 0;
        track.keys[0].b = [0.42, 0.0, 0.58, 1.0];
        let sampled = values(&request(&[track], &[15.0]));
        assert!((sampled[0] - 7.0).abs() < 1e-3);
    }

    #[test]
    fn holds_cycles_ping_pongs_and_continues_outside_the_key_span() {
        let mut track = linear_track();
        track.after = 1;
        assert_eq!(values(&request(&[track.clone()], &[23.0]))[0], 5.0);
        track.after = 2;
        assert_eq!(values(&request(&[track.clone()], &[23.0]))[0], 9.0);
        track.after = 0;
        track.before = 3;
        assert_eq!(values(&request(&[track], &[7.0]))[0], -1.0);
        let mut hold = linear_track();
        hold.keys[0].ease = 1;
        assert_eq!(values(&request(&[hold], &[19.98]))[0], 2.0);
        let mut discrete = linear_track();
        discrete.control = 2;
        assert_eq!(values(&request(&[discrete], &[19.98]))[0], 2.0);
    }

    #[test]
    fn fixed_and_single_key_tracks_return_their_stored_value() {
        let fixed = Track {
            v: 7.0,
            control: 1,
            before: 0,
            after: 0,
            keys: vec![key(0.0, 2.0, 5, [0.0; 4])],
        };
        let single = Track {
            v: 0.0,
            control: 0,
            before: 0,
            after: 0,
            keys: vec![key(4.0, 9.0, 5, [0.0; 4])],
        };
        assert_eq!(values(&request(&[fixed, single], &[1.0, 100.0])), vec![7.0, 7.0, 9.0, 9.0]);
    }

    #[test]
    fn bounce_and_spring_match_the_scripted_curves() {
        let bounce = Track {
            v: 0.0,
            control: 0,
            before: 0,
            after: 0,
            keys: vec![
                key(0.0, 0.0, 4, [0.0; 4]),
                key(10.0, 1.0, 4, [0.0; 4]),
            ],
        };
        let spring = Track {
            keys: vec![
                key(0.0, 0.0, 2, [0.0; 4]),
                key(10.0, 1.0, 2, [0.0; 4]),
            ],
            ..bounce.clone()
        };
        let got = values(&request(&[bounce, spring], &[2.5, 5.0, 8.3]));
        assert!((got[0] - 0.47265625).abs() < 1e-12);
        let t = 0.25f64;
        let spring_expected = 1.0 - (-6.0 * t).exp() * (t * 11.0).cos() * (1.0 - t);
        assert!((got[3] - spring_expected).abs() < 1e-12);
        assert!(got[1] >= 0.0 && got[4] >= 0.0);
    }

    #[test]
    fn rejects_malformed_and_oversized_requests() {
        assert!(sample_tracks(&[]).is_err());
        assert!(sample_tracks(&request(&[linear_track()], &[])).is_err());
        let mut bytes = request(&[linear_track()], &[1.0]);
        bytes.push(0);
        assert!(sample_tracks(&bytes).is_err());
        let mut bytes = request(&[linear_track()], &[1.0]);
        bytes[12] = 9;
        assert!(sample_tracks(&bytes).is_err());
    }
}