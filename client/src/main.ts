// Entry point: `?showcase` opens the character/weapon showcase, otherwise the game.
if (new URLSearchParams(location.search).has('showcase')) {
  void import('./showcase');
} else {
  void import('./game');
}
