import { applyDir } from './ui/i18n';

/** Game entry: main menu, or straight into a room from a shared link (?room=CODE). */
applyDir();
const params = new URLSearchParams(location.search);
const room = (params.get('room') ?? '').toUpperCase();
const game = await import('./game');
if (room && params.has('go')) {
  // straight in (automated tests)
  game.startGame({ room, password: params.get('pw') ?? undefined });
} else if (room) {
  // shared link: let the friend type their name first, with the room code already filled in
  const { showMenu } = await import('./ui/menu');
  document.getElementById('overlay')?.classList.add('hidden');
  const opts = await showMenu({ room, password: params.get('pw') ?? undefined });
  game.startGame(opts);
} else if (params.get('map') || params.has('auto') || params.has('practice')) {
  // direct create (used by links and automated tests): ?map=subway, ?practice
  game.startGame({ room: '', map: params.get('map') ?? undefined, practice: params.has('practice') });
} else {
  const { showMenu } = await import('./ui/menu');
  document.getElementById('overlay')?.classList.add('hidden');
  const opts = await showMenu();
  game.startGame(opts);
}
