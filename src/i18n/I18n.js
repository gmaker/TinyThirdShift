import { ru } from './ru.js';
import { en } from './en.js';

/**
 * All player-facing text goes through t(). Each language is a flat dictionary of keys to strings,
 * with {0}, {1}… standing for arguments. A key missing in the current language falls back to Russian
 * (the language the game is written in), and a key missing everywhere shows as itself so it gets noticed.
 */
const DICTS = { ru, en };
/** Languages in the order the settings screen cycles through them, each named in its own words. */
export const LANGS = [{ id: 'ru', name: 'РУССКИЙ' }, { id: 'en', name: 'ENGLISH' }];

let current = 'ru';

export function setLang(id) { current = DICTS[id] ? id : 'ru'; }
export function getLang()   { return current; }

/** The language the game starts in until the player picks another in the settings. */
export const DEFAULT_LANG = 'ru';

/**
 * @param {string} key
 * @param {...(string|number)} args  substituted for {0}, {1}…
 */
export function t(key, ...args) {
  const s = DICTS[current][key] ?? ru[key] ?? key;
  return args.length ? s.replace(/\{(\d)\}/g, (m, i) => args[i] ?? m) : s;
}
