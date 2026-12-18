import { Btn, SlotKey } from '@yazwar/shared';

/** Keyboard + pointer-lock mouse input. Produces the button mask, view angles and weapon-slot requests. */
export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022;
  /** Multiplier while scoped. */
  sensScale = 1;
  private keys = new Set<string>();
  locked = false;
  /** Mouse movement since last read (for weapon sway). */
  mouseDX = 0;
  mouseDY = 0;
  /** Pending slot request (SlotKey) or 'last' / 'next' / 'prev'. */
  private slotReq: number | 'last' | 'next' | 'prev' = 0;
  /** Called on every key press, used to start audio on first interaction. */
  onGesture: (() => void) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.slotReq = SlotKey.Primary;
      if (e.code === 'Digit2') this.slotReq = SlotKey.Secondary;
      if (e.code === 'Digit3') this.slotReq = SlotKey.Melee;
      if (e.code === 'KeyQ') this.slotReq = 'last';
      // Stop browser shortcuts (Ctrl+W etc. can't be fully blocked, but most can).
      if (e.code !== 'Escape' && e.code !== 'F11' && e.code !== 'F12') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousedown', (e) => {
      this.onGesture?.();
      if (!this.locked) return;
      this.keys.add(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.locked) return;
        this.slotReq = e.deltaY > 0 ? 'next' : 'prev';
      },
      { passive: true },
    );
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.keys.clear();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const s = this.sensitivity * this.sensScale;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
      this.yaw -= e.movementX * s;
      this.pitch -= e.movementY * s;
      const lim = 1.55; // same clamp as the server
      if (this.pitch > lim) this.pitch = lim;
      if (this.pitch < -lim) this.pitch = -lim;
    });
  }

  /** Test hook: simulate a held key without pointer lock (used by automated browser tests). */
  testHold(code: string, down: boolean): void {
    this.locked = true;
    if (down) {
      this.keys.add(code);
      if (code === 'Digit1') this.slotReq = SlotKey.Primary;
      if (code === 'Digit2') this.slotReq = SlotKey.Secondary;
      if (code === 'Digit3') this.slotReq = SlotKey.Melee;
    } else this.keys.delete(code);
  }

  requestLock(): void {
    const req = this.canvas.requestPointerLock() as unknown;
    if (req instanceof Promise) req.catch(() => undefined);
  }

  /** Take the pending slot request, resolved against the current/last slots. */
  takeSlot(current: number, last: number, has: (slot: number) => boolean): number {
    const r = this.slotReq;
    this.slotReq = 0;
    if (r === 0) return 0;
    if (r === 'last') return last;
    if (r === 'next' || r === 'prev') {
      const step = r === 'next' ? 1 : 2;
      let s = current;
      for (let i = 0; i < 3; i++) {
        s = ((s - 1 + step) % 3) + 1;
        if (has(s)) return s;
      }
      return 0;
    }
    return r;
  }

  takeMouse(): [number, number] {
    const d: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = this.mouseDY = 0;
    return d;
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
    if (k.has('Mouse0')) b |= Btn.Fire;
    if (k.has('Mouse2')) b |= Btn.Alt;
    if (k.has('KeyR')) b |= Btn.Reload;
    return b;
  }
}
