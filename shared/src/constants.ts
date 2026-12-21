/** Global game constants shared by client and server. */

/** Server simulation rate (Hz). */
export const SERVER_TICK_HZ = 30;
/** Rate at which the server sends world snapshots (Hz): every tick, so 3 snapshots fit in the interp delay. */
export const SNAPSHOT_HZ = 30;
/** Rate at which clients sample and send input (Hz). Each input is one fixed movement step. */
export const INPUT_HZ = 60;
/** Fixed movement step length in seconds (one input command). */
export const INPUT_DT = 1 / INPUT_HZ;
/** Interpolation delay for remote entities (ms). */
export const INTERP_DELAY_MS = 100;

export const MAX_PLAYERS_PER_TEAM = 6;
export const ROOM_CODE_LENGTH = 5;
/** Letters used in room codes (no I/O/0/1 confusion). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Movement speeds in metres per second. */
export const RUN_SPEED = 5.4;
export const WALK_SPEED = 2.7;
export const CROUCH_SPEED = 2.0;

/** Player body dimensions (metres). */
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_CROUCH_HEIGHT = 1.2;
export const EYE_HEIGHT = 1.62;

/** Max number of queued inputs the server will process per player per tick (anti speed-hack). */
export const MAX_INPUTS_PER_TICK = 6;

/** Default WebSocket port for the game server. */
export const DEFAULT_PORT = 2567;

/** Seconds a disconnected player keeps their slot. */
export const RECONNECT_SECONDS = 30;
/** Max humans in one room (2 teams x 6). */
export const MAX_ROOM_PLAYERS = MAX_PLAYERS_PER_TEAM * 2;
/** Lag compensation: furthest the server rewinds hitboxes (ms). */
export const MAX_REWIND_MS = 350;
