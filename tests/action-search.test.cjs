const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync('src/action-search.js', 'utf8'), context);
const { normalize, indexEntries, search } = context.OpenCabinetActionSearch;
const ids = results => Array.from(results, entry => entry.id);

test('Action search normalizes accents and punctuation and searches titles, platforms and setting synonyms', () => {
  const entries = indexEntries([
    { id: 'storage', title: 'Datos de usuario', keywords: 'caché RAM directorio' },
    { id: 'game', title: 'Pokémon: Edición Plata', detail: 'Nintendo DS' },
    { id: 'about', title: 'Acerca de' },
  ]);
  assert.equal(normalize('  CACHÉ / RAM '), 'cache ram');
  assert.deepEqual(ids(search(entries, 'pokemon ds')), ['game']);
  assert.deepEqual(ids(search(entries, 'cache')), ['storage']);
  assert.deepEqual(ids(search(entries, 'edicion plata')), ['game']);
  assert.deepEqual(ids(search(entries, 'none')), []);
  assert.deepEqual(ids(search(entries, '   ')), ['storage', 'game', 'about']);
});

test('Exact titles outrank prefixes and metadata-only matches, preserve duplicate games and cap the result list', () => {
  let executions = 0;
  const entries = indexEntries([
    { id: 'keyword', title: 'Settings', keywords: 'sonic', run: () => executions++ },
    { id: 'prefix', title: 'Sonic Adventure', run: () => executions++ },
    { id: 'exact1', title: 'Sonic', detail: 'Genesis' },
    { id: 'exact2', title: 'Sonic', detail: 'Game Gear' },
  ]);
  assert.deepEqual(ids(search(entries, 'sonic')), ['exact1', 'exact2', 'prefix', 'keyword']);
  assert.deepEqual(ids(search(entries, 'sonic', 2)), ['exact1', 'exact2']);
  assert.equal(executions, 0, 'searching never executes commands');
  const many = indexEntries(Array.from({ length: 1000 }, (_, id) => ({ id, title: `Game ${id}` })));
  assert.equal(search(many, 'game').length, 40);
  const contextual = indexEntries([
    { id: 'edit', title: 'Edit selected game', detail: 'Pokémon Silver · Nintendo DS' },
    { id: 'game', title: 'Pokémon Silver', detail: 'Nintendo DS' },
  ]);
  assert.deepEqual(ids(search(contextual, 'pokemon ds')), ['game', 'edit'], 'game names outrank contextual action descriptions');
});
