// Entry point: `?showcase` opens the character/weapon showcase, otherwise the game.
const params = new URLSearchParams(location.search);
if (params.has('mapview')) {
  void import('./mapview');
} else if (params.has('showcase')) {
  void import('./showcase');
} else {
  void import('./game');
}
