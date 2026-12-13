// Constants and shared temporary vectors used by engine.ts and its helper files.
import * as THREE from 'three';
import { CatTuning } from './cats';
import type { Difficulty } from './engineTypes';

// Reused every frame instead of making new vectors. They are shared on purpose, exactly as
// they were when everything lived in engine.ts.
export const _vec3A = new THREE.Vector3();
export const _vec3B = new THREE.Vector3();
export const _vec3C = new THREE.Vector3();

/** A story older than this isn't continued (by Continue or the lake shortcut). */
export const TRIP_KEEP_MS = 3 * 24 * 3600 * 1000;

export const NIGHT_FOG = new THREE.Color('#5b4f8f');
export const NIGHT_WATER = new THREE.Color('#1d3f6e');
export const RAINBOW_COLORS = ['#ff4d4d', '#ff9f1a', '#ffe14d', '#4dff88', '#4dc3ff', '#9b6bff', '#ff6bd6'];
export const CONFETTI = ['#ff4d8d', '#ffd23f', '#4de3ff', '#7dff6b', '#c58bff', '#ffffff'];
export const CAVE_SNIFF_COLORS = ['#5ef2ff', '#ffffff', '#ff7ad9'];
export const SPARKLE_COLORS: Record<string, string[]> = {
  larva: ['#ffd23f', '#ff9a5a', '#ffffff'],
  tiny_fish: ['#bff6ff', '#ffffff', '#7fdcff'],
  berry: ['#ff6fa8', '#ffd1e8', '#ffffff'],
  star: ['#ffd23f', '#fff3b0', '#ffb000'],
  smooth_stone: ['#4de3c8', '#ffffff', '#a8fff0'],
  shimmering_scale: ['#e879f9', '#7fdcff', '#ffffff'],
  lost_trinket: ['#ffcc33', '#4de3ff', '#ffffff'],
  pearl: ['#ffffff', '#cfe9ff', '#ffd1e8'],
};

/** How much faster Whiskers swims on Tricky. */
export const TRICKY_SWIM = 1.3;

export function scaleSpeeds(s: { base: number; max: number; boost: number; hungry: number }, k: number) {
  return { base: s.base * k, max: s.max * k, boost: s.boost * k, hungry: s.hungry * k };
}

/**
 * Bad guy settings per level. chase: 'slow' = slower than Whiskers' normal swim, otherwise a
 * fraction of his Zoom speed. snack: tummy taken when caught (0 = just a bump).
 */
export const DIFFICULTY: Record<
  Difficulty,
  {
    wake: number;
    zoomWake: number;
    /** Meters a croc lunges toward Whiskers when it wakes (0 = snaps in place). */
    lunge: number;
    /** Chance a croc that missed follows Whiskers for a few seconds. */
    stalk: number;
    notice: number;
    chaseTime: number;
    chase: 'slow' | number;
    snack: number;
    cat: CatTuning;
    /** Extra crocs, piranhas and cats along the river. */
    extras: boolean;
  }
> = {
  gentle: { wake: 2.0, zoomWake: 2.6, lunge: 0, stalk: 0, notice: 10, chaseTime: 2, chase: 'slow', snack: 0, cat: { trigger: 4.5, crouch: 0.9, lead: 0.15 }, extras: false },
  normal: { wake: 2.6, zoomWake: 4.2, lunge: 0, stalk: 0, notice: 14, chaseTime: 3.5, chase: 0.8, snack: 15, cat: { trigger: 5.5, crouch: 0.6, lead: 0.5 }, extras: false },
  tricky: { wake: 3.6, zoomWake: 5.5, lunge: 2.6, stalk: 0.5, notice: 18, chaseTime: 5, chase: 0.9, snack: 20, cat: { trigger: 8, crouch: 0.3, lead: 1 }, extras: true },
};
