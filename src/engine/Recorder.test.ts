import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Recorder, type CaptureContext } from './Recorder';

const SAMPLE_RATE = 48000;
const QUANTUM = 128;

function fakeCapture() {
  const port: { onmessage: ((e: { data: Float32Array[] }) => void) | null } = { onmessage: null };
  const node = { port, connect: vi.fn(), disconnect: vi.fn() };
  const context = {
    rawContext: { sampleRate: SAMPLE_RATE, destination: {} },
    addAudioWorkletModule: async () => {},
    createAudioWorkletNode: () => node,
  } as unknown as CaptureContext;
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  return { recorder: new Recorder(context, source), post: (data: Float32Array[]) => port.onmessage?.({ data }) };
}

const blockValue = (block: number) => ((block % 200) + 1) / 400;
const stereoBlock = (block: number) => [
  new Float32Array(QUANTUM).fill(blockValue(block)),
  new Float32Array(QUANTUM).fill(-blockValue(block)),
];

describe('Recorder', () => {
  beforeEach(() => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:worklet');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps every sample in order across chunk boundaries', async () => {
    const { recorder, post } = fakeCapture();
    await recorder.start({ maxSeconds: 60, onAutoStop: () => {} });
    const blocks = 1000;
    for (let b = 0; b < blocks; b++) post(stereoBlock(b));

    const blob = await recorder.stop();
    const pcm = new Int16Array(await blob!.arrayBuffer(), 44);

    expect(pcm.length).toBe(blocks * QUANTUM * 2);
    for (let b = 0; b < blocks; b++) {
      const at = b * QUANTUM * 2;
      expect(pcm[at]).toBe(Math.round(blockValue(b) * 32767));
      expect(pcm[at + QUANTUM * 2 - 1]).toBe(Math.round(-blockValue(b) * 32768));
    }
  });

  it('returns null when nothing was captured', async () => {
    const { recorder } = fakeCapture();
    await recorder.start({ maxSeconds: 60, onAutoStop: () => {} });
    expect(await recorder.stop()).toBeNull();
  });

  it('auto-stops at the cap and still returns the captured audio', async () => {
    const { recorder, post } = fakeCapture();
    const onAutoStop = vi.fn();
    await recorder.start({ maxSeconds: (QUANTUM * 4) / SAMPLE_RATE, onAutoStop });
    for (let b = 0; b < 10; b++) post(stereoBlock(b));

    expect(onAutoStop).toHaveBeenCalledTimes(1);
    expect((await recorder.stop())!.size).toBe(44 + QUANTUM * 4 * 2 * 2);
  });
});
