/**
 * The room's sound from this computer's microphone, for the applause meter
 * (`utils/showApplause`): how loud it is, read every `SAMPLE_MS`.
 *
 * `openRoomMic` asks the browser for the microphone and, once it is given, hands the
 * loudness of the last moment (a root mean square, 0 to about 1) to `onRms` until `stop` is
 * called. The sound is measured in the page and goes nowhere: it is not recorded, not sent
 * to the server and never played back (the graph ends in a silent node, which some browsers
 * need before they run it at all).
 *
 * Everything a browser does to make speech clearer is turned off: echo cancellation and
 * noise suppression would take a cheering room for noise and remove it, and automatic gain
 * would turn a quiet room up until it read as a loud one.
 */

import { SAMPLE_MS, rmsOf } from './showApplause';

export const ROOM_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
};

/** Samples looked at for one reading: about a twentieth of a second. */
const ROOM_WINDOW = 2048;

export interface RoomMic {
  /** Lets the microphone go. */
  stop: () => void;
}

/** Why the room could not be listened to: the browser or the host said no (`refused`), or
 *  there is no microphone to ask for (`unavailable`: none plugged in, or a page that is not
 *  served over https). */
export type RoomMicTrouble = 'refused' | 'unavailable';

export class RoomMicError extends Error {
  constructor(readonly trouble: RoomMicTrouble) {
    super(trouble);
  }
}

/** What to tell the host about a microphone that did not open. */
export function roomMicMessage(trouble: RoomMicTrouble): string {
  return trouble === 'refused'
    ? 'The browser did not allow the microphone. Allow it for this site, then turn the meter on again.'
    : 'This computer has no microphone the browser can use.';
}

/** Whether this page can ask for a microphone at all. */
export function roomMicSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    window.isSecureContext !== false
  );
}

/** Opens the microphone and reads the room until `stop`. Rejects with a `RoomMicError`. */
export async function openRoomMic(
  onRms: (rms: number) => void,
  sampleMs: number = SAMPLE_MS
): Promise<RoomMic> {
  if (!roomMicSupported()) throw new RoomMicError('unavailable');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(ROOM_MIC_CONSTRAINTS);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    throw new RoomMicError(
      name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : 'unavailable'
    );
  }
  const letGo = () => stream.getTracks().forEach((track) => track.stop());
  let context: AudioContext | undefined;
  let analyser: AnalyserNode;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    context = new AudioContextClass();
    analyser = context.createAnalyser();
    analyser.fftSize = ROOM_WINDOW;
    analyser.smoothingTimeConstant = 0;
    context.createMediaStreamSource(stream).connect(analyser);
    // Heard by nobody: a graph that reaches no output is not run by every browser
    const silent = context.createGain();
    silent.gain.value = 0;
    analyser.connect(silent);
    silent.connect(context.destination);
  } catch {
    // Given and then not listened to: nothing else would let the microphone go
    letGo();
    void context?.close().catch(() => {});
    throw new RoomMicError('unavailable');
  }
  void Promise.resolve(context.resume?.()).catch(() => {});
  const listening = context;
  const buffer = new Float32Array(ROOM_WINDOW);
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(buffer);
    onRms(rmsOf(buffer));
  }, sampleMs);
  let stopped = false;
  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(timer);
      letGo();
      void Promise.resolve(listening.close()).catch(() => {});
    },
  };
}
