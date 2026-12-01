/// <reference lib="webworker" />
import type { SimCommand, SimSnapshot } from '../core/types';
import { FIXED_DT, SimEngine } from './engine';

export type WorkerOutboundMessage =
  | { type: 'SNAPSHOT'; snapshot: SimSnapshot }
  | { type: 'SAVE_READY'; slotId: string; saveJson: string };

const engine = new SimEngine();
let lastRealMs = performance.now();
let accumulator = 0;

function emitSnapshot(): void {
  const snapshot = engine.getSnapshot();
  const transfer = snapshot.passengerPositions.buffer;
  const msg: WorkerOutboundMessage = { type: 'SNAPSHOT', snapshot };
  self.postMessage(msg, [transfer]);
}

self.onmessage = (event: MessageEvent<SimCommand>) => {
  const cmd = event.data;
  const result = engine.applyCommand(cmd);
  if (cmd.type === 'REQUEST_SAVE_SERIALIZE' && result) {
    const out: WorkerOutboundMessage = {
      type: 'SAVE_READY',
      slotId: cmd.slotId,
      saveJson: result,
    };
    self.postMessage(out);
    return;
  }
  emitSnapshot();
};

// Fixed-timestep deterministic worker loop at 20 Hz
setInterval(() => {
  const now = performance.now();
  const realDt = Math.min(0.15, (now - lastRealMs) / 1000);
  lastRealMs = now;

  const scale = engine.getTimeScale();
  if (scale > 0) {
    accumulator += realDt * scale;
    let steps = 0;
    const maxStepsPerFrame = 12;
    while (accumulator >= FIXED_DT && steps < maxStepsPerFrame) {
      engine.step(FIXED_DT);
      accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === maxStepsPerFrame) {
      accumulator = 0;
    }
  }
  emitSnapshot();
}, 50);

// Send initial snapshot immediately upon boot
emitSnapshot();
