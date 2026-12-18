import { describe, expect, it } from 'vitest';
import { canvasCoordinates } from '@/app/canvasCoordinates';

describe('canvas pointer coordinates', () => {
  for (const angle of [0, 30, 90, -45, 180]) {
    it(`maps the displayed paper back to document pixels at ${angle} degrees`, () => {
      const width = 480,
        height = 320,
        zoom = 1.37,
        sx = 0.8,
        sy = 1.2;
      const a = (angle * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      const rectWidth = (Math.abs(c) * width + Math.abs(s) * height) * zoom * sx;
      const rectHeight = (Math.abs(s) * width + Math.abs(c) * height) * zoom * sy;
      const rect = { left: 112, top: 73, width: rectWidth, height: rectHeight };
      for (const [x, y] of [
        [0, 0],
        [240, 160],
        [75, 250],
        [480, 320],
      ]) {
        const dx = (x - width / 2) * zoom,
          dy = (y - height / 2) * zoom;
        const screenX = rect.left + rect.width / 2 + (dx * c - dy * s) * sx;
        const screenY = rect.top + rect.height / 2 + (dx * s + dy * c) * sy;
        const result = canvasCoordinates(screenX, screenY, rect, width, height, angle);
        expect(result[0]).toBeCloseTo(x, 6);
        expect(result[1]).toBeCloseTo(y, 6);
      }
    });
  }
});
