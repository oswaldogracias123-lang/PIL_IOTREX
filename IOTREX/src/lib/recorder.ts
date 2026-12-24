/** Records one spoken sentence as a WAV file, for languages the browser cannot recognise itself. */

const SAMPLE_RATE = 16_000;
const MAX_SECONDS = 15;
/** Nobody started to speak. */
const WAIT_FOR_SPEECH_MS = 7_000;
/** The farmer has finished the sentence. */
const PAUSE_AT_END_MS = 1_400;
const CHECK_EVERY_MS = 100;
/** Room noise is measured first; speech has to be clearly louder. */
const NOISE_CHECKS = 3;
const MIN_SPEECH_LEVEL = 0.012;

type RecordProblem = 'unsupported' | 'blocked' | 'silent' | 'failed';
export type Recording = { wavBase64: string } | { problem: RecordProblem };

/** 16-bit mono WAV. */
export function toWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true));
  return bytes;
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Decides after every sound check whether to go on. */
export function createSentenceDetector() {
  const noise: number[] = [];
  let elapsed = 0;
  let spoke = false;
  let quietFor = 0;
  return (level: number): 'continue' | 'done' | 'silent' => {
    elapsed += CHECK_EVERY_MS;
    if (noise.length < NOISE_CHECKS) noise.push(level);
    // The quietest check counts, in case the farmer starts to speak at once.
    const threshold = Math.max(MIN_SPEECH_LEVEL, Math.min(...noise) * 2.5);
    if (level > threshold) {
      spoke = true;
      quietFor = 0;
    } else {
      quietFor += CHECK_EVERY_MS;
    }
    if (spoke && (quietFor >= PAUSE_AT_END_MS || elapsed >= MAX_SECONDS * 1000)) return 'done';
    return !spoke && elapsed >= WAIT_FOR_SPEECH_MS ? 'silent' : 'continue';
  };
}

async function convertToWav(recorded: Blob, context: AudioContext): Promise<string> {
  const sound = await context.decodeAudioData(await recorded.arrayBuffer());
  const length = Math.min(Math.ceil(sound.duration * SAMPLE_RATE), (MAX_SECONDS + 1) * SAMPLE_RATE);
  const offline = new OfflineAudioContext(1, length, SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = sound;
  source.connect(offline.destination);
  source.start();
  return toBase64(toWav((await offline.startRendering()).getChannelData(0)));
}

export async function recordSentence(signal: AbortSignal): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return { problem: 'unsupported' };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return { problem: 'blocked' };
  }
  const context = new AudioContext();
  try {
    if (signal.aborted) return { problem: 'failed' };
    await context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start();

    const next = createSentenceDetector();
    const window = new Float32Array(analyser.fftSize);
    let state: 'continue' | 'done' | 'silent' = 'continue';
    while (state === 'continue' && !signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
      analyser.getFloatTimeDomainData(window);
      state = next(Math.sqrt(window.reduce((sum, v) => sum + v * v, 0) / window.length));
    }
    recorder.stop();
    await stopped;
    if (signal.aborted) return { problem: 'failed' };
    if (state === 'silent') return { problem: 'silent' };
    return { wavBase64: await convertToWav(new Blob(chunks, { type: recorder.mimeType }), context) };
  } catch {
    return { problem: 'failed' };
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    void context.close();
  }
}
