//! Geometry transforms for desktop export. Mirrors @/nodes/geometry:
//! transformGeometry (rotate+scale+translate all points) and roundCorners
//! (tangent circular fillets). Batch-oriented: one IPC call transforms a whole
//! point array.
//!
//! Request (little-endian):
//!   u32   kind          (0=transform 1=roundcorners)
//!   f64[4] params       transform: [x, y, degrees, scale]
//!                       roundcorners: [radius, steps, 0, 0]
//!   u8    closed
//!   u32   npoints
//!   f64[] points        flat [x0,y0,x1,y1,...] npoints*2
//!
//! Response (little-endian):
//!   u32   nout
//!   f64[] outpoints     flat [x0,y0,...] nout*2

const MAX_POINTS: usize = 8192;
const MAX_OUTPUT_POINTS: usize = 65536;
const PI: f64 = std::f64::consts::PI;

const K_TRANSFORM: u32 = 0;
const K_ROUNDCORNERS: u32 = 1;

fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    v.clamp(lo, hi)
}

fn radians(deg: f64) -> f64 {
    deg * PI / 180.0
}

pub fn process_geometry(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 4 + 4 * 8 + 1 + 4 {
        return Err("Invalid geometry request size".into());
    }
    let kind = u32::from_le_bytes(input[0..4].try_into().unwrap());
    let mut at = 4;
    let mut params = [0.0f64; 4];
    for p in params.iter_mut() {
        *p = f64::from_le_bytes(input[at..at + 8].try_into().unwrap());
        at += 8;
        if !p.is_finite() {
            *p = 0.0;
        }
    }
    let closed = input[at] != 0;
    at += 1;
    let npoints = u32::from_le_bytes(input[at..at + 4].try_into().unwrap()) as usize;
    at += 4;
    if npoints < 2 || npoints > MAX_POINTS {
        return Err("Invalid point count".into());
    }
    let expected = at + npoints * 2 * 8;
    if input.len() < expected {
        return Err("Truncated point payload".into());
    }
    let points = &input[at..expected];

    let mut out: Vec<f64> = Vec::with_capacity(npoints * 2);

    match kind {
        K_TRANSFORM => {
            let x = params[0];
            let y = params[1];
            let degrees = params[2];
            let scale = clamp(params[3], -100.0, 100.0);
            let co = radians(degrees).cos() * scale;
            let si = radians(degrees).sin() * scale;
            for p in 0..npoints {
                let u = f64::from_le_bytes(points[p * 2 * 8..][..8].try_into().unwrap());
                let v = f64::from_le_bytes(points[p * 2 * 8 + 8..][..8].try_into().unwrap());
                out.push(u * co - v * si + x);
                out.push(u * si + v * co + y);
            }
        }
        K_ROUNDCORNERS => {
            let radius = params[0];
            let steps = params[1].round() as u32;
            if radius <= 0.0 || steps < 1 || npoints < 3 {
                // Return input unchanged.
                for p in 0..npoints {
                    out.push(f64::from_le_bytes(points[p * 2 * 8..][..8].try_into().unwrap()));
                    out.push(f64::from_le_bytes(points[p * 2 * 8 + 8..][..8].try_into().unwrap()));
                }
            } else {
                let pts: Vec<[f64; 2]> = (0..npoints)
                    .map(|p| [
                        f64::from_le_bytes(points[p * 2 * 8..][..8].try_into().unwrap()),
                        f64::from_le_bytes(points[p * 2 * 8 + 8..][..8].try_into().unwrap()),
                    ])
                    .collect();
                let mut rounded: Vec<[f64; 2]> = Vec::new();
                let add = |rounded: &mut Vec<[f64; 2]>, p: [f64; 2]| {
                    if let Some(prev) = rounded.last() {
                        let dx = p[0] - prev[0];
                        let dy = p[1] - prev[1];
                        if (dx * dx + dy * dy).sqrt() <= 1e-7 {
                            return;
                        }
                    }
                    rounded.push(p);
                };
                let count = pts.len();
                for i in 0..count {
                    let p = pts[i];
                    if !closed && (i == 0 || i == count - 1) {
                        add(&mut rounded, p);
                        continue;
                    }
                    let before = pts[(i + count - 1) % count];
                    let after = pts[(i + 1) % count];
                    let dx = p[0] - before[0];
                    let dy = p[1] - before[1];
                    let ex = after[0] - p[0];
                    let ey = after[1] - p[1];
                    let a = (dx * dx + dy * dy).sqrt();
                    let b = (ex * ex + ey * ey).sqrt();
                    let turn = (dx * ey - dy * ex).atan2(dx * ex + dy * ey);
                    if a < 1e-7 || b < 1e-7 || turn.abs() < 1e-6 || turn.abs() > PI - 1e-6 {
                        add(&mut rounded, p);
                        continue;
                    }
                    let tangent = (turn.abs() / 2.0).tan();
                    let reach = radius.min(tangent).min(a / 2.0).min(b / 2.0);
                    let r = reach / tangent;
                    let start = [
                        p[0] - (dx * reach) / a,
                        p[1] - (dy * reach) / a,
                    ];
                    let sign = turn.signum();
                    let cx = start[0] - (sign * dy * r) / a;
                    let cy = start[1] + (sign * dx * r) / a;
                    let angle = (start[1] - cy).atan2(start[0] - cx);
                    add(&mut rounded, start);
                    for k in 1..steps {
                        let t = angle + (turn * k as f64) / steps as f64;
                        add(&mut rounded, [cx + r * t.cos(), cy + r * t.sin()]);
                    }
                    add(&mut rounded, [p[0] + (ex * reach) / b, p[1] + (ey * reach) / b]);
                }
                if closed && rounded.len() > 2 {
                    let first = rounded[0];
                    let last = rounded.last().unwrap();
                    if ((first[0] - last[0]).powi(2) + (first[1] - last[1]).powi(2)).sqrt() < 1e-7 {
                        rounded.pop();
                    }
                }
                if rounded.len() < 2 {
                    for p in &pts {
                        out.push(p[0]);
                        out.push(p[1]);
                    }
                } else {
                    for p in &rounded {
                        out.push(p[0]);
                        out.push(p[1]);
                    }
                }
            }
        }
        _ => return Err("Invalid geometry kind".into()),
    }

    if out.len() > MAX_OUTPUT_POINTS * 2 {
        return Err("Geometry output too large".into());
    }
    let mut result = Vec::new();
    result.extend_from_slice(&(out.len() as u32 / 2).to_le_bytes());
    for v in &out {
        result.extend_from_slice(&v.to_le_bytes());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(
        kind: u32,
        params: [f64; 4],
        closed: bool,
        points: &[[f64; 2]],
    ) -> Vec<u8> {
        let mut input = Vec::new();
        input.extend_from_slice(&kind.to_le_bytes());
        for p in params {
            input.extend_from_slice(&p.to_le_bytes());
        }
        input.push(if closed { 1 } else { 0 });
        input.extend_from_slice(&(points.len() as u32).to_le_bytes());
        for p in points {
            input.extend_from_slice(&p[0].to_le_bytes());
            input.extend_from_slice(&p[1].to_le_bytes());
        }
        input
    }

    fn read_out(out: &[u8]) -> Vec<[f64; 2]> {
        let nout = u32::from_le_bytes(out[0..4].try_into().unwrap()) as usize;
        let mut pts = Vec::new();
        for i in 0..nout {
            let at = 4 + i * 2 * 8;
            pts.push([
                f64::from_le_bytes(out[at..at + 8].try_into().unwrap()),
                f64::from_le_bytes(out[at + 8..at + 16].try_into().unwrap()),
            ]);
        }
        pts
    }

    #[test]
    fn transform_matches_manual() {
        // 90 deg CCW, scale 1, translate (10, 20): (1,0)->(10,21), (0,1)->(9,20)
        let points = &[[1.0, 0.0], [0.0, 1.0]];
        let bytes = request(K_TRANSFORM, [10.0, 20.0, 90.0, 1.0], false, points);
        let out = process_geometry(&bytes).unwrap();
        let pts = read_out(&out);
        assert_eq!(pts.len(), 2);
        assert!((pts[0][0] - 10.0).abs() < 1e-6 && (pts[0][1] - 21.0).abs() < 1e-6);
        assert!((pts[1][0] - 9.0).abs() < 1e-6 && (pts[1][1] - 20.0).abs() < 1e-6);
    }

    #[test]
    fn roundcorners_radius_zero_returns_input() {
        let points = &[[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]];
        let bytes = request(K_ROUNDCORNERS, [0.0, 1.0, 0.0, 0.0], true, points);
        let out = process_geometry(&bytes).unwrap();
        let pts = read_out(&out);
        assert_eq!(pts, points);
    }

    #[test]
    fn rejects_truncated_and_bad_count() {
        assert!(process_geometry(&[]).is_err());
        assert!(process_geometry(&request(99, [0.0; 4], false, &[[0.0, 0.0]])).is_err());
        assert!(process_geometry(&request(K_TRANSFORM, [f64::NAN, 0.0, 0.0, 1.0], false, &[[0.0, 0.0], [1.0, 1.0]])).is_ok());
    }
}
