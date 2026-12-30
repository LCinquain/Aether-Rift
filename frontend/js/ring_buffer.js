/**
 * Bounded producer-consumer frame queue and adaptive display-rate pacer.
 *
 * Neural world models emit chunks of frames in bursts (e.g. 8 frames every ~0.9s).
 * Popping one frame per 60/120 Hz display tick drains a chunk in ~66 ms and leaves
 * the viewport frozen for the remaining ~840 ms. FramePacer decouples neural frame
 * stepping from display refresh rate, advancing frames evenly at the measured
 * engine rate with proportional buffer-depth control while supplying `blendAlpha`
 * and real `dt` every display frame for 60/120 Hz cross-fading and homography warp.
 */
export class FrameRingBuffer {
  constructor(capacity = 24) {
    this.capacity = Math.max(4, capacity);
    this.items = [];
    this.dropped = 0;
  }

  push(frame) {
    if (this.items.length >= this.capacity) {
      const old = this.items.shift();
      old?.close?.();
      this.dropped += 1;
    }
    this.items.push(frame);
  }

  pop() { return this.items.shift() ?? null; }
  get depth() { return this.items.length; }
  clear() { this.items.splice(0).forEach((frame) => frame?.close?.()); }
}

export class FramePacer {
  constructor(render, options = {}) {
    this.render = render;
    this.buffer = null;
    this.lastTime = performance.now();
    this.lastReport = this.lastTime;
    this.frames = 0;
    this.fps = 0;
    this.renderedFrames = 0;
    this.targetNeuralFps = Number(options.initialNeuralFps ?? 8.5);
    this.targetBufferDepth = Number(options.targetBufferDepth ?? 5);
    this.stepAccum = 0;
    this.hasStarted = false;
    this.paused = false;
  }

  setTargetNeuralFps(fps) {
    const val = Number(fps);
    if (Number.isFinite(val) && val >= 2.5 && val <= 30.0) {
      this.targetNeuralFps = this.targetNeuralFps * 0.85 + val * 0.15;
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  reset() {
    this.stepAccum = 0;
    this.hasStarted = false;
    this.buffer?.clear();
  }

  start(buffer) {
    this.buffer = buffer;
    this.lastTime = performance.now();
    this.lastReport = this.lastTime;
    requestAnimationFrame((time) => this.tick(time));
    return this;
  }

  tick(time) {
    const dt = Math.min(0.05, Math.max(0.001, (time - this.lastTime) / 1000));
    this.lastTime = time;

    if (time - this.lastReport >= 1000) {
      this.fps = this.frames * 1000 / (time - this.lastReport);
      this.frames = 0;
      this.lastReport = time;
    }

    let nextFrame = null;
    const depth = this.buffer?.depth ?? 0;

    if (!this.paused && depth > 0) {
      if (!this.hasStarted) {
        nextFrame = this.buffer.pop();
        this.hasStarted = true;
        this.stepAccum = 0;
      } else {
        const rateScale = Math.max(0.72, Math.min(1.45, 1.0 + (depth - this.targetBufferDepth) * 0.085));
        const effectiveFps = Math.max(3.0, Math.min(20.0, this.targetNeuralFps * rateScale));
        this.stepAccum += dt * effectiveFps;
        if (this.stepAccum >= 1.0) {
          nextFrame = this.buffer.pop();
          this.stepAccum = Math.min(this.stepAccum - 1.0, 0.5);
        }
      }
    } else if (!this.paused && this.hasStarted) {
      this.stepAccum = Math.min(1.0, this.stepAccum + dt * this.targetNeuralFps);
    }

    const blendAlpha = this.hasStarted ? Math.max(0.0, Math.min(1.0, this.stepAccum)) : 1.0;

    this.render(nextFrame, {
      pacer: this,
      dt,
      timeSec: time * 0.001,
      blendAlpha,
    });
    nextFrame?.close?.();
    this.frames += 1;
    this.renderedFrames += 1;
    requestAnimationFrame((next) => this.tick(next));
  }
}
