import { Renderer }     from './gfx/Renderer.js';
import { Scene3D }      from './gfx/Scene3D.js';
import { loadGlb }      from './gfx/Gltf.js';
import { GameLoop }     from './GameLoop.js';
import { drawHud }      from './gfx/Hud.js';
import { Pointer }      from './input/Pointer.js';
import { SceneManager } from './scenes/SceneManager.js';
import { YardScene }    from './scenes/YardScene.js';
import { RoomScene }    from './scenes/RoomScene.js';
import { Voice }        from './sfx/Voice.js';
import { Sfx }          from './sfx/Sfx.js';
import { Save }         from './game/Save.js';
import { setLang, DEFAULT_LANG } from './i18n/I18n.js';

// Top-level await is valid in ES modules — shaders and both scenes load before the loop starts
const canvas   = document.getElementById('canvas');
const renderer = await Renderer.create(canvas);
await Scene3D.init(renderer.gl);

const [yard, room, hall] = await Promise.all([loadGlb('art/yard.glb'), loadGlb('art/room.glb'), loadGlb('art/hall.glb')]);
const scenes = new SceneManager();
const params = new URLSearchParams(location.search);
const voice  = new Voice();
const sfx    = new Sfx(voice);
if (params.has('reset')) Save.reset();          // ?reset wipes seniority, perks and the quarter
const saved = Save.load();
setLang(params.get('lang') ?? saved.lang ?? DEFAULT_LANG);   // ?lang=en forces a language for this visit
voice.enabled = saved.sound;
// audio may only start from a user gesture; for a finger that is the moment it is lifted, not put down
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(ev, () => voice.unlock(), { capture: true });

/** Shared services handed to every scene. */
const ctx = {
  renderer,
  pointer: new Pointer(canvas),
  assets: { yard, room, hall },
  voice,
  sfx,
  /** Dev switches from the URL (all of them with ?scene=room): ?foe=5 gives every program 5 points, ?hp=3 gives you 3, ?shift=8 starts at the boss, ?seniority=30 fills the purse. */
  debug: {
    foeHp: Number(params.get('foe')) || 0, hp: Number(params.get('hp')) || 0,
    shift: Number(params.get('shift')) || 0, seniority: Number(params.get('seniority')) || 0,
    trait: params.get('trait') || '',          // ?trait=hidden gives every program that trait
    deck: params.get('deck') || '',            // ?deck=def5,ram3,echo4,jam2,atk4 plays with exactly these cards
    shop: params.has('shop'),                  // ?shop opens the supply hatch at once, with coupons to spend
    prize: params.has('prize'),                // ?prize deals the three face-down cards of a won shift at once (?shift=5 for a later one)
    awards: params.get('awards') || '',        // ?awards=eye,shock walks in with these awards, whatever the personnel office holds
    gold: params.has('gold'),                  // ?gold makes every prize a gold card and puts one on the supply manager's shelf
    stamps: params.has('stamps'),              // ?stamps puts a stamp on every prize and every card on the shelf that can take one
    hall: params.has('hall'),                  // ?hall opens the corridor at once: the doors after that shift (?hall&shift=7 — the commission's)
    prog: params.get('prog') || '',            // ?prog=audit starts in that program's room (?prog=audit&shift=5 — as it stands on the fifth shift)
  },
  /**
   * @param {'yard'|'room'} name
   * @param {'main'|'perks'|'settings'} [screen]  for the yard: which menu screen to open on
   */
  goto(name, screen) { scenes.change(name === 'room' ? new RoomScene(ctx) : new YardScene(ctx, screen)); },
};

// F3 toggles the template's debug overlay (FPS / draw calls)
let debug = false;
window.addEventListener('keydown', e => { if (e.key === 'F3') { debug = !debug; e.preventDefault(); } });

const loop = new GameLoop({
  update(dt)        { scenes.update(dt); },
  render(alpha, dt) {
    scenes.render(renderer, alpha, dt);
    if (debug) drawHud(renderer, loop);
    renderer.flush(dt);      // single present per frame
  },
});

// ?scene=room skips the yard — handy while working on the machine room
ctx.goto(params.get('scene') === 'room' ? 'room' : 'yard');

// Dev hook: __tts.step(n) advances the simulation n ticks at once (skips waiting for animations).
window.__tts = { step(n = 60) { for (let i = 0; i < n; i++) scenes.update(1 / 60); }, voice, Voice, sfx, Sfx };
loop.start();
document.getElementById('loading')?.remove();
