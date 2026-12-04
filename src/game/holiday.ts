import * as THREE from 'three';
import { getRiverPath, getRiverBedElevationAt } from './worldGen';

/**
 * December's holiday surprise on the river: wrapped presents float in the water and snowmen
 * wave from the banks. It shows only when the holiday lights do (winter, December 1 to
 * January 6), so the rest of the year the river is unchanged.
 */

/** Spots between the bubble-ring trails and away from the treasure chests. */
const PRESENT_SPOTS = [145, 470, 745, 1060, 1345, 1510, 1800, 2100];
const SNOWMAN_SPOTS = [300, 620, 900, 1200, 1700, 1980, 2250];
export const PRESENT_COUNT = PRESENT_SPOTS.length;

// Generous, like the chests: little hands steer roughly, so depth doesn't count.
const OPEN_ALONG = 3;
const OPEN_ACROSS = 3.5;
const WAVE_RANGE = 16;

interface Present {
  group: THREE.Group;
  lid: THREE.Group;
  toy: THREE.Mesh;
  distance: number;
  lateral: number;
  baseY: number;
  opened: boolean;
  openAnim: number;
  phase: number;
}

interface Snowman {
  group: THREE.Group;
  arm: THREE.Group;
  distance: number;
  wave: number;
}

export type HolidayEvent =
  | { type: 'present'; found: number; all: boolean }
  | { type: 'presentAhead' }
  | { type: 'snowmanHello' };

export class HolidaySurprise {
  public presentGroup = new THREE.Group();
  public snowmanGroup = new THREE.Group();
  public presents: Present[] = [];
  public snowmen: Snowman[] = [];
  public active = false;
  public found = 0;
  private hintGiven = false;
  private helloGiven = false;
  private disposables: { dispose: () => void }[] = [];

  constructor(private scene: THREE.Scene) {
    this.presentGroup.visible = false;
    this.snowmanGroup.visible = false;
    scene.add(this.presentGroup, this.snowmanGroup);
    this.buildPresents();
    this.buildSnowmen();
  }

  private buildPresents() {
    const boxGeo = new THREE.BoxGeometry(1, 0.8, 1);
    const lidGeo = new THREE.BoxGeometry(1.1, 0.22, 1.1);
    const ribbonGeo = new THREE.BoxGeometry(0.16, 0.82, 1.02);
    const lidRibbonGeo = new THREE.BoxGeometry(0.17, 0.24, 1.12);
    const bowGeo = new THREE.SphereGeometry(0.17, 10, 8);
    const toyGeo = new THREE.OctahedronGeometry(0.3, 0);
    const wraps = ['#e63946', '#2a9d8f', '#4d7cff', '#b65cff'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.5 })
    );
    const ribbonMat = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#c99400', emissiveIntensity: 0.5, roughness: 0.35 });
    const toyMat = new THREE.MeshStandardMaterial({ color: '#fff3b0', emissive: '#ffd23f', emissiveIntensity: 1.2 });
    this.disposables.push(boxGeo, lidGeo, ribbonGeo, lidRibbonGeo, bowGeo, toyGeo, ...wraps, ribbonMat, toyMat);

    PRESENT_SPOTS.forEach((distance, i) => {
      const { position, normal, width } = getRiverPath(distance);
      const lateral = ((i % 3) - 1) * width * 0.18;
      const bed = getRiverBedElevationAt(distance, lateral);
      // Floating in the middle of the water, clear of the riverbed and under the surface.
      const baseY = THREE.MathUtils.clamp(-1.5, bed + 0.9, -0.9);
      const wrap = wraps[i % wraps.length];

      const group = new THREE.Group();
      const box = new THREE.Mesh(boxGeo, wrap);
      box.position.y = 0.4;
      group.add(box);
      const ribbonA = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbonA.position.y = 0.4;
      const ribbonB = ribbonA.clone();
      ribbonB.rotation.y = Math.PI / 2;
      group.add(ribbonA, ribbonB);

      const lid = new THREE.Group();
      lid.position.y = 0.9;
      lid.add(new THREE.Mesh(lidGeo, wrap));
      const lidRibbonA = new THREE.Mesh(lidRibbonGeo, ribbonMat);
      const lidRibbonB = lidRibbonA.clone();
      lidRibbonB.rotation.y = Math.PI / 2;
      lid.add(lidRibbonA, lidRibbonB);
      [-0.15, 0.15].forEach((x) => {
        const bow = new THREE.Mesh(bowGeo, ribbonMat);
        bow.position.set(x, 0.2, 0);
        bow.scale.set(1.2, 0.8, 0.8);
        lid.add(bow);
      });
      group.add(lid);

      // A glowing star that floats up out of the box when it opens.
      const toy = new THREE.Mesh(toyGeo, toyMat);
      toy.position.y = 0.5;
      toy.visible = false;
      group.add(toy);

      group.position.set(position.x + normal.x * lateral, baseY, position.z + normal.z * lateral);
      group.rotation.y = i * 0.7;
      this.presentGroup.add(group);
      this.presents.push({ group, lid, toy, distance, lateral, baseY, opened: false, openAnim: 0, phase: i * 1.3 });
    });
  }

  private buildSnowmen() {
    const snowMat = new THREE.MeshStandardMaterial({ color: '#f4f8ff', roughness: 0.9 });
    const coalMat = new THREE.MeshStandardMaterial({ color: '#222222', roughness: 0.8 });
    const carrotMat = new THREE.MeshStandardMaterial({ color: '#ff8c1a', roughness: 0.6 });
    const stickMat = new THREE.MeshStandardMaterial({ color: '#6b4423', roughness: 0.9 });
    const scarfMat = new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.7 });
    const ballGeo = new THREE.SphereGeometry(1, 14, 10);
    const eyeGeo = new THREE.SphereGeometry(0.06, 6, 4);
    const noseGeo = new THREE.ConeGeometry(0.07, 0.35, 8);
    noseGeo.rotateX(Math.PI / 2);
    const armGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.9, 5);
    armGeo.translate(0, 0.45, 0);
    const brimGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.06, 14);
    const hatGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.45, 14);
    const scarfGeo = new THREE.TorusGeometry(0.42, 0.08, 6, 16);
    scarfGeo.rotateX(Math.PI / 2);
    this.disposables.push(snowMat, coalMat, carrotMat, stickMat, scarfMat, ballGeo, eyeGeo, noseGeo, armGeo, brimGeo, hatGeo, scarfGeo);

    SNOWMAN_SPOTS.forEach((distance, i) => {
      const { position, normal, tangent, width } = getRiverPath(distance);
      const side = i % 2 === 0 ? 1 : -1;
      // Find the dry bank, then stand a little beyond it (past the holiday light posts).
      let lat = width * 0.5;
      for (let l = width * 0.35; l < width; l += 0.5) {
        if (getRiverBedElevationAt(distance, side * l) > 0.1) {
          lat = l + 2.6;
          break;
        }
      }
      const ground = getRiverBedElevationAt(distance, side * lat);

      const g = new THREE.Group();
      const parts: [number, number][] = [
        [0.75, 0.7],
        [0.55, 1.75],
        [0.4, 2.55],
      ];
      for (const [r, y] of parts) {
        const ball = new THREE.Mesh(ballGeo, snowMat);
        ball.scale.setScalar(r);
        ball.position.y = y;
        g.add(ball);
      }
      // Face (built facing +z; the group turns to face the river).
      [-0.13, 0.13].forEach((x) => {
        const eye = new THREE.Mesh(eyeGeo, coalMat);
        eye.position.set(x, 2.66, 0.35);
        g.add(eye);
      });
      const nose = new THREE.Mesh(noseGeo, carrotMat);
      nose.position.set(0, 2.55, 0.5);
      g.add(nose);
      const scarf = new THREE.Mesh(scarfGeo, scarfMat);
      scarf.position.y = 2.2;
      g.add(scarf);
      const brim = new THREE.Mesh(brimGeo, coalMat);
      brim.position.y = 2.9;
      const hat = new THREE.Mesh(hatGeo, coalMat);
      hat.position.y = 3.15;
      g.add(brim, hat);
      const still = new THREE.Mesh(armGeo, stickMat);
      still.position.set(-0.5, 1.9, 0);
      still.rotation.z = 1.0;
      g.add(still);
      // The waving arm pivots at the shoulder.
      const arm = new THREE.Group();
      arm.position.set(0.5, 1.9, 0);
      arm.rotation.z = -0.9;
      arm.add(new THREE.Mesh(armGeo, stickMat));
      g.add(arm);

      g.position.set(position.x + normal.x * side * lat, ground, position.z + normal.z * side * lat);
      // Look across the river, turned a little upstream toward Whiskers coming.
      _dir.set(-normal.x * side - tangent.x * 0.6, 0, -normal.z * side - tangent.z * 0.6);
      g.rotation.y = Math.atan2(_dir.x, _dir.z);
      this.snowmanGroup.add(g);
      this.snowmen.push({ group: g, arm, distance, wave: 0 });
    });
  }

  /** Shown only at holiday time; the grown-ups season setting decides it. */
  public setActive(active: boolean) {
    this.active = active;
    this.presentGroup.visible = active;
    this.snowmanGroup.visible = active;
  }

  /** Every swim wraps the presents up again. */
  public reset() {
    this.found = 0;
    this.hintGiven = false;
    this.helloGiven = false;
    for (const p of this.presents) {
      p.opened = false;
      p.openAnim = 0;
      p.lid.position.set(0, 0.9, 0);
      p.lid.rotation.set(0, 0, 0);
      p.toy.visible = false;
      p.toy.position.y = 0.5;
    }
  }

  /** Returns what happened this frame (presents opened, a hint, a hello). */
  public update(dt: number, playerDist: number, playerLateral: number): HolidayEvent[] {
    const events: HolidayEvent[] = [];
    if (!this.active) return events;
    for (const p of this.presents) {
      const along = p.distance - playerDist;
      if (Math.abs(along) > 120) continue;
      p.phase += dt;
      if (!p.opened) {
        p.group.position.y = p.baseY + Math.sin(p.phase * 1.6) * 0.15;
        p.group.rotation.y += dt * 0.4;
        if (!this.hintGiven && along > 0 && along < 40) {
          this.hintGiven = true;
          events.push({ type: 'presentAhead' });
        }
        if (Math.abs(along) < OPEN_ALONG && Math.abs(p.lateral - playerLateral) < OPEN_ACROSS) {
          p.opened = true;
          p.toy.visible = true;
          this.found += 1;
          events.push({ type: 'present', found: this.found, all: this.found === PRESENT_COUNT });
        }
      } else if (p.openAnim < 1) {
        p.openAnim = Math.min(1, p.openAnim + dt * 1.4);
        const t = 1 - Math.pow(1 - p.openAnim, 3);
        p.lid.position.y = 0.9 + t * 0.9;
        p.lid.position.x = t * 0.5;
        p.lid.rotation.z = -t * 0.8;
        p.toy.position.y = 0.5 + t * 1.3;
        p.toy.rotation.y += dt * 5;
      } else {
        p.toy.rotation.y += dt * 2;
        p.toy.position.y = 1.8 + Math.sin(p.phase * 2) * 0.12;
      }
    }
    for (const s of this.snowmen) {
      const near = Math.abs(s.distance - playerDist) < WAVE_RANGE;
      if (near && !this.helloGiven) {
        this.helloGiven = true;
        events.push({ type: 'snowmanHello' });
      }
      // Wave while Whiskers is close, then rest the arm.
      s.wave = near ? s.wave + dt * 6 : 0;
      s.arm.rotation.z = near ? -1.5 + Math.sin(s.wave) * 0.45 : -0.9;
    }
    return events;
  }

  public dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.scene.remove(this.presentGroup, this.snowmanGroup);
  }
}

const _dir = new THREE.Vector3();
