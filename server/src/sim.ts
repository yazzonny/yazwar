/**
 * Headless bot-vs-bot simulation: plays rounds on every map with no browser, as fast as the CPU allows.
 *   npm run test:sim            -> 3 rounds per map, 5v5
 *   npm run test:soak           -> a full match per map, 6v6 (12 bots)
 * Exits non-zero if a round does not finish or anything throws.
 */
import { MAP_IDS, SERVER_TICK_HZ } from '@yazwar/shared';
import { Room } from './room.js';

const soak = process.argv.includes('--soak');
const perTeam = soak ? 6 : 5;
const roundsWanted = soak ? 99 : 3;
const onlyMap = process.argv.find((a) => a.startsWith('--map='))?.slice(6);

let failed = false;
for (const mapId of onlyMap ? [onlyMap] : MAP_IDS) {
  let clock = 1_000_000;
  const room = new Room('SIM', { map: mapId }, () => {});
  room.now = () => clock;
  for (let i = 0; i < perTeam; i++) {
    room.addBot('saqr');
    room.addBot('aqrab');
  }
  const t0 = performance.now();
  room.startMatch();
  const dt = 1 / SERVER_TICK_HZ;
  const results: string[] = [];
  let lastRound = 1;
  let roundStart = clock;
  let kills = 0;
  const origBroadcast = room.broadcast.bind(room);
  room.broadcast = (msg, except) => {
    if (msg.t === 'kill') kills++;
    if (msg.t === 'round') {
      results.push(
        `  round ${lastRound}: ${msg.winner} (${msg.reason}) in ${((clock - roundStart) / 1000).toFixed(0)}s, kills ${kills}`,
      );
      kills = 0;
    }
    origBroadcast(msg, except);
  };
  const maxTicks = SERVER_TICK_HZ * 60 * (soak ? 45 : 10);
  let ticks = 0;
  try {
    while (ticks++ < maxTicks) {
      clock += 1000 / SERVER_TICK_HZ;
      room.update(dt);
      const m = room.match;
      if (!m) break; // match over -> back to lobby
      if (m.round !== lastRound) {
        lastRound = m.round;
        roundStart = clock;
        if (lastRound > roundsWanted) break;
      }
    }
  } catch (e) {
    console.error(`[${mapId}] crashed:`, e);
    failed = true;
  }
  const done = results.length;
  const wall = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(
    `${mapId}: ${done} rounds in ${wall}s wall time (${((clock - 1_000_000) / 60000).toFixed(1)} min game time)`,
  );
  console.log(results.join('\n'));
  if (done < Math.min(roundsWanted, soak ? 8 : 3)) {
    console.error(`[${mapId}] only ${done} rounds finished`);
    failed = true;
  }
  room.stop();
}
process.exit(failed ? 1 : 0);
