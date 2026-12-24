import { floatToInt16, interleave, encodeWav } from './wav';

interface AudioSource {
  connect(destination: AudioNode): unknown;
  disconnect(destination: AudioNode): unknown;
}

/**
 * Minimal slice of Tone's Context. Tone builds its graph inside a
 * `standardized-audio-context` wrapper, so worklet nodes must be created via
 * these Tone-provided factories — the global `AudioWorkletNode` constructor and
 * `createScriptProcessor` both reject the wrapped context.
 */
export interface CaptureContext {
  readonly rawContext: { readonly sampleRate: number; readonly destination: AudioNode };
  addAudioWorkletModule(url: string): Promise<void>;
  createAudioWorkletNode(name: string): AudioWorkletNode;
}

export interface RecorderOptions {
  maxSeconds: number;
  onAutoStop: () => void;
}

const RENDER_QUANTUM = 128;
const DEFAULT_CHANNELS = 2;
const CHUNK_SAMPLES = 1 << 16;

const WORKLET_NAME = 'mote-recorder';
// A silent upstream makes Chrome hand `process` a zero-channel input; emit an
// explicit block of zeros in that case so recorded silence keeps real-time
// duration instead of being dropped.
const WORKLET_SOURCE = `
class MoteRecorder extends AudioWorkletProcessor {
  constructor() { super(); this._chans = ${DEFAULT_CHANNELS}; }
  process(inputs) {
    const input = inputs[0];
    if (input && input.length) {
      this._chans = input.length;
      this.port.postMessage(input.map((ch) => ch.slice()));
    } else {
      const silent = [];
      for (let c = 0; c < this._chans; c++) silent.push(new Float32Array(${RENDER_QUANTUM}));
      this.port.postMessage(silent);
    }
    return true;
  }
}
registerProcessor('${WORKLET_NAME}', MoteRecorder);
`;

const moduleReady = new WeakSet<CaptureContext>();

async function ensureWorklet(context: CaptureContext): Promise<void> {
  if (moduleReady.has(context)) return;
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
  try {
    await context.addAudioWorkletModule(url);
    moduleReady.add(context);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Taps a live audio node and captures it to a WAV blob in real time. Each block
 * is converted to 16-bit PCM on arrival so peak memory stays near the final file
 * size rather than double it, and blocks are packed into large chunks that the
 * final blob references directly instead of being re-copied into one buffer.
 */
export class Recorder {
  private node: AudioWorkletNode | null = null;
  private chunks: Int16Array<ArrayBuffer>[] = [];
  private openChunk = new Int16Array(0);
  private openLength = 0;
  private channels = 2;
  private frames = 0;
  private maxFrames = 0;
  private recording = false;
  private onCap: (() => void) | null = null;
  private stopping: Promise<Blob | null> | null = null;

  constructor(
    private readonly context: CaptureContext,
    private readonly source: AudioSource,
  ) {}

  get seconds(): number {
    return this.frames / this.context.rawContext.sampleRate;
  }

  get isRecording(): boolean {
    return this.recording;
  }

  async start(opts: RecorderOptions): Promise<void> {
    this.maxFrames = Math.floor(opts.maxSeconds * this.context.rawContext.sampleRate);
    this.onCap = opts.onAutoStop;
    this.resetChunks();
    this.frames = 0;
    this.recording = true;

    await ensureWorklet(this.context);
    if (!this.recording) return; // disposed mid-setup

    const node = this.context.createAudioWorkletNode(WORKLET_NAME);
    node.port.onmessage = (e: MessageEvent<Float32Array[]>) => this.appendBlock(e.data);
    this.node = node;

    this.source.connect(node);
    node.connect(this.context.rawContext.destination);
  }

  /** Stop capturing and encode everything collected into a WAV blob. */
  stop(): Promise<Blob | null> {
    if (!this.stopping) this.stopping = this.drainAndEncode();
    return this.stopping;
  }

  private async drainAndEncode(): Promise<Blob | null> {
    const node = this.node;
    if (node && this.recording) {
      // Stop producing new blocks, then let the message loop deliver blocks the
      // worklet already posted but that are still queued on the port, so the
      // recording's tail isn't truncated.
      this.onCap = null;
      this.detach(node);
      await new Promise((resolve) => setTimeout(resolve, 0));
      this.recording = false;
      node.port.onmessage = null;
      this.node = null;
    } else {
      this.stopCapture();
    }
    this.sealOpenChunk();
    if (this.chunks.length === 0) return null;
    const blob = encodeWav(this.chunks, this.context.rawContext.sampleRate, this.channels);
    this.resetChunks();
    return blob;
  }

  dispose(): void {
    this.stopCapture();
    this.resetChunks();
    this.node = null;
  }

  private appendBlock(channels: Float32Array[]): void {
    if (!this.recording || channels.length === 0) return;
    this.channels = channels.length;
    this.appendSamples(floatToInt16(interleave(channels)));
    this.frames += channels[0].length;
    if (this.maxFrames > 0 && this.frames >= this.maxFrames) {
      this.stopCapture();
      const cap = this.onCap;
      this.onCap = null;
      cap?.();
    }
  }

  private appendSamples(samples: Int16Array): void {
    if (this.openLength + samples.length > this.openChunk.length) {
      this.sealOpenChunk();
      this.openChunk = new Int16Array(Math.max(CHUNK_SAMPLES, samples.length));
    }
    this.openChunk.set(samples, this.openLength);
    this.openLength += samples.length;
  }

  private sealOpenChunk(): void {
    if (this.openLength > 0) this.chunks.push(this.openChunk.subarray(0, this.openLength));
    this.openChunk = new Int16Array(0);
    this.openLength = 0;
  }

  private resetChunks(): void {
    this.chunks = [];
    this.openChunk = new Int16Array(0);
    this.openLength = 0;
  }

  private stopCapture(): void {
    if (!this.recording) return;
    this.recording = false;
    if (!this.node) return;
    this.node.port.onmessage = null;
    this.detach(this.node);
  }

  private detach(node: AudioWorkletNode): void {
    try {
      this.source.disconnect(node);
    } catch {
      /* already disconnected */
    }
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}
