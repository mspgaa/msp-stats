// Starting entries for the opposition and venue pick-lists (JJ, 2026-12-05).
// Added once per device; after that the lists are edited in the app.
export const PRELOADED_LISTS = {
  opposition: ['Newcastle West', 'Adare', "Fr. Casey's", 'Galtee Gaels', "St Kieran's", 'Oola', 'Monaleen', 'Rathkeale',
    'Gerald Griffins', 'ABK', 'Claughaun', 'Croom', 'Na Piarsaigh', 'Dingle'],
  venue: ['Mungret New Pitch', 'Mungret Old Pitch', 'Bog Garden', 'Monaleen', 'Rathkeale', 'Kilmallock', 'Askeaton', 'Bruff',
    'Cappamore', 'Knockaderry', 'Newcastle West', 'Adare', 'Croom'],
};

// Names added after a device was first set up. Each is added once per device
// (remembered in the 'seeds' record), so removing one in the app sticks.
export const LATER_SEEDS = {
  opposition: ['Cappagh-Rathkeale'], // JJ, 2026-12-21
  venue: ['Mick Neville Park', 'Gaelic Grounds'], // JJ, 2026-12-09; Gaelic Grounds 2026-12-21
};
