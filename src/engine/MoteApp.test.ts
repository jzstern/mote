import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MoteApp } from './MoteApp';

let pending: FrameRequestCallback | null = null;

function fakeCanvas() {
  const fillRect = vi.fn();
  const ctx = {
    setTransform: vi.fn(), fillRect, beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), drawImage: vi.fn(),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  };
  const canvas = { width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => ctx };
  return { canvas: canvas as unknown as HTMLCanvasElement, fillRect };
}

function drawsInOneSecond(refreshHz: number) {
  const { canvas, fillRect } = fakeCanvas();
  const app = new MoteApp(canvas, { seed: 1 });
  app.start();
  for (let i = 1; i <= refreshHz; i++) {
    const frame = pending; pending = null;
    frame?.((i * 1000) / refreshHz);
  }
  app.dispose();
  return fillRect.mock.calls.length;
}

describe('MoteApp frame pacing', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      createElement: () => fakeCanvas().canvas,
    });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('performance', { now: () => 0 });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { pending = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { pending = null; });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([60, 75, 120, 144, 240])('draws about 60 times a second on a %i Hz display', (hz) => {
    const draws = drawsInOneSecond(hz);
    expect(draws).toBeGreaterThanOrEqual(58);
    expect(draws).toBeLessThanOrEqual(61);
  });

  it('draws every frame on a display slower than the cap', () => {
    expect(drawsInOneSecond(30)).toBe(30);
  });
});
