import { Scene3D }     from '../gfx/Scene3D.js';
import { quat, lerp3 } from '../math/m4.js';
import { lookOf }      from '../game/Looks.js';

/** What the game moves, lights or repaints; the rest of the corridor is one baked mesh. */
const DYNAMIC = /^door_(\d|sign_\d|lamp_\d)$/;
/** How far a door swings in, radians. */
const SWING = 1.75;
/** A sign and a leaf nobody is behind: no light on them and none of their own. */
const SHUT = [0.30, 0.30, 0.32, 0];

/**
 * The corridor between two shifts. Three doors in a wall; over each a sign with the name of the program
 * that runs behind it and a lamp that burns if the room is open tonight. The leaf of a door is painted the
 * colour of the room it leads to (src/game/Looks.js). A door that is picked swings in, light falls out of
 * the room, and the camera walks into it.
 *
 * This is not a scene of its own: the machine room owns it, draws it instead of itself between the shifts
 * and asks it what the pointer may land on. Names of the nodes are in art/build_hall.py.
 */
export class Hall {
  /** @type {Scene3D} */ s3;
  /** The camera of the corridor right now. */
  cam;
  #home;
  /** @type {{ k: number, hinge: object, r0: number[], leaf: object, sign: object, lamp: object, light: object, inside: object, cam: object, choice: object|null }[]} */
  #doors = [];

  /**
   * @param {import('../gfx/Renderer.js').Renderer} renderer
   * @param {Awaited<ReturnType<import('../gfx/Gltf.js').loadGlb>>} glb  art/hall.glb
   */
  constructor(renderer, glb) {
    const s3 = this.s3 = new Scene3D(renderer, glb, { dynamic: n => DYNAMIC.test(n) });
    s3.ambient = [0.012, 0.013, 0.019];
    this.#home = s3.camera('Cam_hall');
    this.cam   = { ...this.#home };
    for (let k = 0; s3.has(`door_${k}`); k++) {
      const hinge = s3.node(`door_${k}`);
      this.#doors.push({
        k, hinge, r0: [...hinge.r], leaf: s3.node(`door_${k}_leaf`), sign: s3.node(`door_sign_${k}`), lamp: s3.node(`door_lamp_${k}`),
        light: s3.light(`L_door_${k}`), inside: s3.light(`L_inside_${k}`), cam: s3.camera(`Cam_door_${k}`), choice: null,
      });
    }
    this.set([]);
  }

  /** The doors, left to right: `choice` is the program behind one, or null if the room is shut tonight. */
  get doors() { return this.#doors; }

  /**
   * Put programs behind the doors. Fewer programs than doors take the middle ones — a single one, the last
   * of the quarter, is behind the door straight ahead. Every door is closed again and the camera steps back.
   * @param {{ id: string }[]} choices
   */
  set(choices) {
    const m = this.s3.materials, first = Math.floor((this.#doors.length - choices.length) / 2);
    this.cam = { ...this.#home };
    for (const d of this.#doors) {
      const c = d.choice = choices[d.k - first] ?? null;
      d.hinge.r        = [...d.r0];
      d.leaf.override  = c ? { color: lookOf(c.id).door, emit: [0, 0, 0] } : m.door_shut;
      d.lamp.override  = c ? m.bulb : m.lamp_off;
      d.sign.tint      = c ? [1, 1, 1, 1] : SHUT;
      d.light.gain     = c ? 1 : 0;
      d.inside.gain    = 0;
    }
  }

  /** Door `k` open by `a` (0 shut, 1 all the way): it goes in, and the light of the room comes out. */
  swing(k, a) {
    const d = this.#doors[k];
    d.hinge.r     = quat.multiply(d.r0, quat.fromAxisAngle([0, 1, 0], a * SWING));
    d.inside.gain = a;
  }

  /** The camera `a` of the way (0..1) from where it stands in the corridor to the doorway of door `k`. */
  walk(k, a) {
    const to = this.#doors[k].cam;
    this.cam.pos = lerp3(this.#home.pos, to.pos, a);
    this.cam.rot = quat.slerp(this.#home.rot, to.rot, a);
  }

  /** Draw the corridor into the current target (between renderer.begin3D() and end3D()). */
  draw() {
    this.s3.draw(this.cam);
  }
}
