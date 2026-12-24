import { describe, it, expect, vi } from 'vitest';

const reverbGenerate = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('tone', () => {
  const ramp = () => ({ rampTo: vi.fn(), value: 0 });
  class Synth { detune = ramp(); connect = vi.fn(); triggerAttack = vi.fn(); triggerRelease = vi.fn(); dispose = vi.fn(); }
  class PolySynth { connect = vi.fn(); triggerAttackRelease = vi.fn(); dispose = vi.fn(); }
  class Reverb { wet = ramp(); connect = vi.fn(); generate = reverbGenerate; ready = this.generate(); dispose = vi.fn(); }
  class FeedbackDelay { wet = ramp(); feedback = ramp(); connect = vi.fn(); dispose = vi.fn(); }
  class Chorus { wet = ramp(); connect = vi.fn(); start = vi.fn(function (this: unknown) { return this; }); dispose = vi.fn(); }
  class Filter { frequency = { value: 0 }; connect = vi.fn(); dispose = vi.fn(); }
  class LFO { min = 0; max = 0; connect = vi.fn(); start = vi.fn(function (this: unknown) { return this; }); dispose = vi.fn(); }
  class Gain { gain = ramp(); connect = vi.fn(); toDestination = vi.fn(); dispose = vi.fn(); }
  class Limiter { connect = vi.fn(); dispose = vi.fn(); }
  return {
    Synth, PolySynth, Reverb, FeedbackDelay, Chorus, Filter, LFO, Gain, Limiter, FMSynth: class {},
    start: vi.fn(async () => {}),
    now: () => 0,
    getTransport: () => ({ bpm: { value: 0, rampTo: vi.fn() }, start: vi.fn(), stop: vi.fn(), nextSubdivision: () => 0 }),
    Frequency: () => ({ toFrequency: () => 440 }),
  };
});

import { AudioEngine } from './AudioEngine';
import type { MusicalEvent } from './types';

const ev = (over: Partial<MusicalEvent> = {}): MusicalEvent => ({
  type: 'born', particleId: 1, x: 0, y: 0, size: 30, speed: 0, voice: 'peach', ...over,
});

describe('AudioEngine', () => {
  it('initializes the graph without throwing', async () => {
    const a = new AudioEngine(); await a.init(); expect(a).toBeTruthy();
  });
  it('renders the reverb impulse response only once', async () => {
    reverbGenerate.mockClear();
    const a = new AudioEngine(); await a.init();
    expect(reverbGenerate).toHaveBeenCalledTimes(1);
  });
  it('ignores events before init (no throw)', () => {
    const a = new AudioEngine(); expect(() => a.handle([ev()])).not.toThrow();
  });
  it('allocates and releases a pad voice across born/death', async () => {
    const a = new AudioEngine(); await a.init();
    a.setHeight(600); a.setMode('pads');
    expect(() => { a.handle([ev({ type: 'born', particleId: 7 })]); a.handle([ev({ type: 'death', particleId: 7 })]); }).not.toThrow();
  });
  it('init is idempotent — a second unlock does not rebuild the graph (no doubled voices)', async () => {
    const a = new AudioEngine(); await a.init(); await a.init();
    expect((a as unknown as { padVoices: unknown[] }).padVoices.length).toBe(10);
  });
});
