import { AudioMetrics } from "../types/assistant";

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const PROCESSOR_BUFFER_SIZE = 2048;

function downsampleFloat32(
  buffer: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) {
    return buffer;
  }
  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (
      let i = offsetBuffer;
      i < nextOffsetBuffer && i < buffer.length;
      i++
    ) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    view.setInt16(i * 2, int16, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToFloat32Pcm16(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export interface AudioStreamerCallbacks {
  onInputAudio: (base64Pcm16: string) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
}

export class AudioStreamer {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputGainNode: GainNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isPlaying = false;
  private isMuted = false;

  private inputFreqBuffer = new Uint8Array(32);
  private outputFreqBuffer = new Uint8Array(32);

  private callbacks: AudioStreamerCallbacks;

  constructor(callbacks: AudioStreamerCallbacks) {
    this.callbacks = callbacks;
  }

  public async initializeContexts(): Promise<void> {
    if (!this.outputCtx) {
      this.outputCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = 64;
      this.outputAnalyser.smoothingTimeConstant = 0.72;
      this.outputGainNode = this.outputCtx.createGain();
      this.outputGainNode.gain.value = 1;
      this.outputAnalyser.connect(this.outputGainNode);
      this.outputGainNode.connect(this.outputCtx.destination);
      this.outputFreqBuffer = new Uint8Array(
        this.outputAnalyser.frequencyBinCount
      );
    }

    if (this.outputCtx.state === "suspended") {
      await this.outputCtx.resume();
    }
  }

  public async startMicrophone(): Promise<void> {
    await this.initializeContexts();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access is not supported in this browser.");
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.inputCtx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
    if (this.inputCtx.state === "suspended") {
      await this.inputCtx.resume();
    }

    this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
    this.inputAnalyser = this.inputCtx.createAnalyser();
    this.inputAnalyser.fftSize = 64;
    this.inputAnalyser.smoothingTimeConstant = 0.72;
    this.inputFreqBuffer = new Uint8Array(
      this.inputAnalyser.frequencyBinCount
    );

    this.processorNode = this.inputCtx.createScriptProcessor(
      PROCESSOR_BUFFER_SIZE,
      1,
      1
    );

    // Keep graph active without echoing mic audio back to speakers
    this.muteGainNode = this.inputCtx.createGain();
    this.muteGainNode.gain.value = 0;

    this.processorNode.onaudioprocess = (event) => {
      if (this.isMuted || !this.inputCtx) return;
      const channelData = event.inputBuffer.getChannelData(0);
      const downsampled = downsampleFloat32(
        channelData,
        this.inputCtx.sampleRate,
        INPUT_SAMPLE_RATE
      );
      const base64 = float32ToPcm16Base64(downsampled);
      this.callbacks.onInputAudio(base64);
    };

    this.sourceNode.connect(this.inputAnalyser);
    this.inputAnalyser.connect(this.processorNode);
    this.processorNode.connect(this.muteGainNode);
    this.muteGainNode.connect(this.inputCtx.destination);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public enqueueAudioChunk(base64Pcm16: string): void {
    if (!this.outputCtx || !this.outputAnalyser) return;
    if (this.outputCtx.state === "suspended") {
      void this.outputCtx.resume();
    }

    const samples = base64ToFloat32Pcm16(base64Pcm16);
    if (samples.length === 0) return;

    const audioBuffer = this.outputCtx.createBuffer(
      1,
      samples.length,
      OUTPUT_SAMPLE_RATE
    );
    audioBuffer.copyToChannel(new Float32Array(samples), 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputAnalyser);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.callbacks.onPlaybackChange(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false;
        this.nextStartTime = 0;
        this.callbacks.onPlaybackChange(false);
      }
    };

    source.start(startAt);
  }

  public interruptPlayback(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Source may have already ended
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (this.isPlaying) {
      this.isPlaying = false;
      this.callbacks.onPlaybackChange(false);
    }
  }

  public getAudioMetrics(binCount = 24): AudioMetrics {
    let inputLevel = 0;
    let outputLevel = 0;
    let spectralCentroid = 0.5;
    const bins = new Array<number>(binCount).fill(0);

    if (this.inputAnalyser && !this.isMuted) {
      this.inputAnalyser.getByteFrequencyData(this.inputFreqBuffer);
      let sum = 0;
      for (let i = 0; i < this.inputFreqBuffer.length; i++) {
        sum += this.inputFreqBuffer[i];
      }
      inputLevel = Math.min(
        1,
        sum / (this.inputFreqBuffer.length * 145)
      );
    }

    if (this.outputAnalyser && this.isPlaying) {
      this.outputAnalyser.getByteFrequencyData(this.outputFreqBuffer);
      let sum = 0;
      let weightedSum = 0;
      for (let i = 0; i < this.outputFreqBuffer.length; i++) {
        const val = this.outputFreqBuffer[i];
        sum += val;
        weightedSum += i * val;
      }
      outputLevel = Math.min(
        1,
        sum / (this.outputFreqBuffer.length * 145)
      );
      if (sum > 0) {
        spectralCentroid = Math.min(
          1,
          weightedSum / (sum * Math.max(1, this.outputFreqBuffer.length - 1))
        );
      }
    }

    const activeBuffer = this.isPlaying
      ? this.outputFreqBuffer
      : !this.isMuted
        ? this.inputFreqBuffer
        : null;

    if (activeBuffer && activeBuffer.length > 0) {
      for (let i = 0; i < binCount; i++) {
        const idx = Math.floor((i / binCount) * (activeBuffer.length * 0.75));
        bins[i] = Math.min(1, activeBuffer[idx] / 210);
      }
    }

    return { inputLevel, outputLevel, spectralCentroid, bins };
  }

  public async stopAll(): Promise<void> {
    this.interruptPlayback();
    this.isMuted = false;

    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      this.processorNode.disconnect();
      this.processorNode = null;
    }

    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }

    if (this.muteGainNode) {
      this.muteGainNode.disconnect();
      this.muteGainNode = null;
    }

    if (this.inputAnalyser) {
      this.inputAnalyser.disconnect();
      this.inputAnalyser = null;
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      await this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }

    if (this.outputAnalyser) {
      this.outputAnalyser.disconnect();
      this.outputAnalyser = null;
    }

    if (this.outputGainNode) {
      this.outputGainNode.disconnect();
      this.outputGainNode = null;
    }

    if (this.outputCtx) {
      await this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
  }
}
