/**
 * What survives between runs: seniority, the perks and the awards bought with it (and which of the awards
 * you take along), the quarter you have reached and the settings.
 * Kept in the browser's localStorage; if that is unavailable the game still runs, it just forgets.
 */
const KEY = 'tiny-third-shift/save-v1';

/**
 * `lang` is null until the player picks one (the game is in Russian meanwhile).
 * @typedef {{ seniority: number, perks: Record<string, number>, awards: string[], worn: string[], quarter: number,
 *             runs: number, passed: number, lang: string|null, sound: boolean }} SaveData
 */

export class Save {
  /** @returns {SaveData} */
  static load() {
    const fresh = { seniority: 0, perks: {}, awards: [], worn: [], quarter: 1, runs: 0, passed: 0, lang: null, sound: true };
    const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : []);
    try {
      const data = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      return data && typeof data === 'object' ? { ...fresh, ...data, perks: { ...data.perks }, awards: list(data.awards), worn: list(data.worn) } : fresh;
    } catch {
      return fresh;
    }
  }

  /** @param {SaveData} data */
  static store(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private window: nothing to do */ }
  }

  /** Wipe the progress but keep the settings. @returns {SaveData} */
  static reset() {
    const old = Save.load();
    try { localStorage.removeItem(KEY); } catch { /* same */ }
    const fresh = Save.load();
    fresh.lang  = old.lang;
    fresh.sound = old.sound;
    Save.store(fresh);
    return fresh;
  }
}
