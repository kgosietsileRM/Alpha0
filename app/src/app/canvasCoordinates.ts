/** Convert viewport coordinates to document coordinates for the displayed paper.
 * The bounding rectangle is measured after rotation (and any outer CSS scaling),
 * so its width and height are not the unrotated paper dimensions. */
export function canvasCoordinates(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  width: number,
  height: number,
  angle: number
): [number, number] {
  const a = (angle * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a),
    // Recover the screen scale along each viewport axis from the rotated AABB.
    sx = rect.width / (Math.abs(cos) * width + Math.abs(sin) * height),
    sy = rect.height / (Math.abs(sin) * width + Math.abs(cos) * height),
    x = (clientX - rect.left - rect.width / 2) / sx,
    y = (clientY - rect.top - rect.height / 2) / sy;
  return [width / 2 + x * cos + y * sin, height / 2 - x * sin + y * cos];
}
