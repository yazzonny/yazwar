import { Btn, SlotKey } from '@yazwar/shared';
import { SENS_UNIT, settings, type Action } from './ui/settings';

/**
 * Keyboard + pointer-lock mouse input. Produces the button mask, view angles and weapon-slot requests.
 * Keys follow the player's bindings (Settings); arrow keys always work for movement too.
 */
export class Input {
  yaw = 0;
  pitch = 0;
  /** Multiplier while scoped (FOV ratio x the player's zoom sensitivity). */
  sensScale = 1;
  /** Time the pointer was locked: Chrome can report one huge bogus jump right after locking. */
  private lockedAt = 0;
  private keys = new Set<string>();
  locked = false;
  /** While typing in chat nothing reaches the game. */
  typing = false;
  /** Mouse movement since last read (for weapon sway). */
  mouseDX = 0;
  mouseDY = 0;
  /** Pending slot request (SlotKey) or 'last' / 'next' / 'prev'. */
  private slotReq: number | 'last' | 'next' | 'prev' = 0;
  /** Called on every key press, used to start audio on first interaction. */
  onGesture: (() => void) | null = null;
  /** One-shot UI actions (buy menu, chat…). */
  onAction: ((a: Action, down: boolean) => void) | null = null;
  /** Mouse click while the game ignores it (e.g. spectator switching). */
  onClick: ((button: number) => void) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      this.onGesture?.();
      if (!this.locked || this.typing) return;
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.slotReq = SlotKey.Primary;
      if (e.code === 'Digit2') this.slotReq = SlotKey.Secondary;
      if (e.code === 'Digit3') this.slotReq = SlotKey.Melee;
      if (e.code === 'Digit4') this.slotReq = SlotKey.Grenade;
      const a = this.actionOf(e.code);
      if (a === 'last') this.slotReq = 'last';
      if (a) this.onAction?.(a, true);
      // Stop browser shortcuts (Ctrl+W etc. can't be fully blocked, but most can).
      if (e.code !== 'Escape' && e.code !== 'F11' && e.code !== 'F12') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const a = this.actionOf(e.code);
      if (a && this.locked) this.onAction?.(a, false);
    });
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousedown', (e) => {
      this.onGesture?.();
      if (!this.locked || this.typing) return;
      this.keys.add(`Mouse${e.button}`);
      this.onClick?.(e.button);
    });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    window.addEventListener('contextmenu', (e) => {
      if (this.locked) e.preventDefault();
    });
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.locked || this.typing) return;
        this.slotReq = e.deltaY > 0 ? 'next' : 'prev';
      },
      { passive: true },
    );
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      this.lockedAt = performance.now();
      if (!this.locked) this.keys.clear();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const dx = e.movementX;
      const dy = e.movementY;
      // drop browser glitches: a jump just after locking, or an impossible one at any time
      const big = Math.abs(dx) + Math.abs(dy);
      if ((performance.now() - this.lockedAt < 150 && big > 120) || big > 2500) return;
      const st = settings();
      const s = SENS_UNIT * st.sens * this.sensScale;
      this.mouseDX += dx;
      this.mouseDY += dy;
      this.yaw -= dx * s;
      this.pitch -= dy * s * (st.invertY ? -1 : 1);
      const lim = 1.55; // same clamp as the server
      if (this.pitch > lim) this.pitch = lim;
      if (this.pitch < -lim) this.pitch = -lim;
    });
  }

  private actionOf(code: string): Action | null {
    const k = settings().keys;
    for (const a of Object.keys(k) as Action[]) if (k[a] === code) return a;
    return null;
  }

  private held(a: Action): boolean {
    return this.keys.has(settings().keys[a]);
  }

  /** Test hook: simulate a held key without pointer lock (used by automated browser tests). */
  testHold(code: string, down: boolean): void {
    this.locked = true;
    if (down) {
      this.keys.add(code);
      if (code === 'Digit1') this.slotReq = SlotKey.Primary;
      if (code === 'Digit2') this.slotReq = SlotKey.Secondary;
      if (code === 'Digit3') this.slotReq = SlotKey.Melee;
      if (code === 'Digit4') this.slotReq = SlotKey.Grenade;
      const a = this.actionOf(code);
      if (a) this.onAction?.(a, true);
    } else {
      this.keys.delete(code);
      const a = this.actionOf(code);
      if (a) this.onAction?.(a, false);
    }
  }

  requestLock(): void {
    // raw input = no OS mouse acceleration (like "raw input" in CS); fall back if the browser refuses
    const raw = settings().rawInput;
    const plain = () => {
      const r = this.canvas.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => undefined);
    };
    if (!raw) return plain();
    try {
      const r = (
        this.canvas.requestPointerLock as (o?: { unadjustedMovement?: boolean }) => Promise<void> | void
      ).call(this.canvas, { unadjustedMovement: true });
      if (r instanceof Promise) r.catch(() => plain());
    } catch {
      plain();
    }
  }

  /** Take the pending slot request, resolved against the current/last slots. */
  takeSlot(current: number, last: number, has: (slot: number) => boolean): number {
    const r = this.slotReq;
    this.slotReq = 0;
    if (r === 0) return 0;
    if (r === 'last') return has(last) ? last : 0;
    if (r === 'next' || r === 'prev') {
      const n = 4;
      const step = r === 'next' ? 1 : n - 1;
      let s = current;
      for (let i = 0; i < n; i++) {
        s = ((s - 1 + step) % n) + 1;
        if (has(s)) return s;
      }
      return 0;
    }
    return has(r) ? r : 0;
  }

  takeMouse(): [number, number] {
    const d: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = this.mouseDY = 0;
    return d;
  }

  buttons(): number {
    if (!this.locked || this.typing) return 0;
    const k = this.keys;
    let b = 0;
    if (this.held('forward') || k.has('ArrowUp')) b |= Btn.Forward;
    if (this.held('back') || k.has('ArrowDown')) b |= Btn.Back;
    if (this.held('left') || k.has('ArrowLeft')) b |= Btn.Left;
    if (this.held('right') || k.has('ArrowRight')) b |= Btn.Right;
    if (this.held('jump')) b |= Btn.Jump;
    if (this.held('crouch') || k.has('ControlRight') || k.has('KeyC')) b |= Btn.Crouch;
    if (this.held('walk') || k.has('ShiftRight')) b |= Btn.Walk;
    if (this.held('reload')) b |= Btn.Reload;
    if (this.held('use')) b |= Btn.Use;
    if (this.held('drop')) b |= Btn.Drop;
    if (k.has('Mouse0')) b |= Btn.Fire;
    if (k.has('Mouse2')) b |= Btn.Alt;
    return b;
  }
}
