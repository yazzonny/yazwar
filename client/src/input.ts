import { Btn } from '@yazwar/shared';

/** Keyboard + pointer-lock mouse input. Produces the button mask and view angles. */
export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022;
  private keys = new Set<string>();
  locked = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      this.keys.add(e.code);
      // Stop browser shortcuts (Ctrl+W etc. can't be fully blocked, but most can).
      if (e.code !== 'Escape' && e.code !== 'F11' && e.code !== 'F12') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.keys.clear();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch -= e.movementY * this.sensitivity;
      const lim = Math.PI / 2 - 0.02;
      if (this.pitch > lim) this.pitch = lim;
      if (this.pitch < -lim) this.pitch = -lim;
    });
  }

  /** Test hook: simulate a held key without pointer lock (used by automated browser tests). */
  testHold(code: string, down: boolean): void {
    this.locked = true;
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  requestLock(): void {
    const req = this.canvas.requestPointerLock() as unknown;
    if (req instanceof Promise) req.catch(() => undefined);
  }

  buttons(): number {
    if (!this.locked) return 0;
    const k = this.keys;
    let b = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) b |= Btn.Forward;
    if (k.has('KeyS') || k.has('ArrowDown')) b |= Btn.Back;
    if (k.has('KeyA') || k.has('ArrowLeft')) b |= Btn.Left;
    if (k.has('KeyD') || k.has('ArrowRight')) b |= Btn.Right;
    if (k.has('Space')) b |= Btn.Jump;
    if (k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyC')) b |= Btn.Crouch;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) b |= Btn.Walk;
    return b;
  }
}
