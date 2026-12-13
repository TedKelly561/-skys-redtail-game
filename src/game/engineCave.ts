// The glowing cave under the Grand Lake: going in and out, its look, and swimming inside.
// Split out of engine.ts: each function is a GameEngine method, with `game` in place of `this`.
import * as THREE from 'three';
import { CHAPTERS, worldToRiver } from './worldGen';
import { sound } from './audio';
import { dailyAllowance } from './lakeFun';
import { CAVE_CRYSTALS } from './cave';
import { loadCloset } from './closet';
import { narrator } from './voice';
import { cheer } from './profile';
import { _vec3A, _vec3B, RAINBOW_COLORS } from './engineShared';
import type { GameEngine } from './engine';

export function enterCave(game: GameEngine) {
  game.inCave = true;
  game.isJumping = false;
  // Pip's hide-and-seek is a lake game: stop it, or "Find Pip!" stays up inside the cave.
  if (game.hideSeek.active) game.hideSeek.stop(game.riverWorld);
  game.hideSeekInviteTimer = 0;
  const { pos, heading } = game.cave.enter();
  game.player.group.position.copy(pos);
  game.player.group.rotation.set(0, heading, 0);
  game.playerDepth = pos.y;
  game.freeHeading = heading;
  game.turnVelocity = 0;
  game.depthVelocity = 0;
  game.forwardSpeed = 1.5;
  game.camera.position.set(pos.x - Math.sin(heading) * 5.5, pos.y + 2, pos.z - Math.cos(heading) * 5.5);
  game.riverWorld.setFamilyFollow(null);
  game.seasonFx.setHidden(true);
  game.fireflies.setVisible(false);
  game.applyCaveLook();
  game.addMoment('cave');
  game.callbacks.onCaveChange({ found: 0, total: game.cave.total });
  game.emitMiniGame(null);
  sound.playMilestone();
  game.callbacks.onTipMessage('A glowing cave! Find all the sparkly crystals!');
  narrator.say('Wow, a glowing cave! Can you find all the sparkly crystals?', true);

}

/** Back to the Grand Lake (or quietly, when the whole game restarts). */
export function leaveCave(game: GameEngine, toLake = true) {
  if (!game.inCave) return;
  game.inCave = false;
  game.cave.leave();
  game.seasonFx.setHidden(false);
  game.applyChapterLook(CHAPTERS[game.currentChapterIndex], game.currentChapterIndex);
  game.callbacks.onCaveChange(null);
  game.emitMiniGame(null);
  if (!toLake) return;
  const { pos, heading } = game.cave.lakePose();
  game.player.group.position.copy(pos);
  game.player.group.rotation.set(0, heading, 0);
  game.freeHeading = heading;
  game.turnVelocity = 0;
  game.forwardSpeed = 2;
  const r = worldToRiver(pos.x, pos.z);
  game.playerDistance = r.distance;
  game.playerLateral = r.lateral;
  game.playerDepth = pos.y;
  game.caveCooldown = 3;
  game.riverWorld.setFamilyFollow(game.player.group.position);
  game.camera.position.set(pos.x - Math.sin(heading) * 6.2, 1.2, pos.z - Math.cos(heading) * 6.2);
  game.callbacks.onTipMessage('Back in the Grand Lake!');

}

/** Dark and blue inside; brighter with every crystal found. */
export function applyCaveLook(game: GameEngine) {
  const glow = game.cave.glow;
  const fog = new THREE.Color('#0d1236').lerp(new THREE.Color('#2b3a7a'), glow);
  game.scene.fog = new THREE.FogExp2(fog, 0.032 - glow * 0.014);
  game.scene.background = fog.clone();
  game.hemiLight.color.set('#a9b8ff');
  game.hemiLight.groundColor.set('#2a2160');
  game.hemiLight.intensity = 0.6 + glow * 1.0;
  game.dirLight.intensity = 0.25 + glow * 0.4;
  game.scene.environmentIntensity = 0.12 + glow * 0.12;

}

export function updateCaveSwim(game: GameEngine, dt: number, steerX: number, diveY: number, isBoosting: boolean) {
  const p = game.player.group.position;
  const events = game.cave.update(dt, p, true);
  for (const ev of events) {
    if (ev.type === 'crystal') {
      game.addMoment('crystal');
      // Stars for the first three cave visits a day, like the other lake games.
      game.rewardStars(dailyAllowance('crystal', CAVE_CRYSTALS * 3) ? 1 : 0, 5);
      sound.playCollectTreasure();
      game.sparkles.burst(ev.at, ['#5ef2ff', '#ff7ad9', '#ffffff', '#ffd76a'], 30, 3.5, 1.6);
      game.callbacks.onCaveChange({ found: ev.found, total: ev.total });
      game.callbacks.onTipMessage(`💎 ${ev.found} of ${ev.total} crystals!`);
      if (ev.found < ev.total) narrator.say(`${ev.found}!`, false);
      game.applyCaveLook();
    } else if (ev.type === 'allCrystals') {
      const stars = dailyAllowance('cavelit', 3) ? 10 : 0;
      game.rewardStars(stars, 50);
      sound.playMissionComplete();
      game.callbacks.onTreasurePopup('You lit up the whole cave!', stars, '💎');
      narrator.say(cheer('You lit up the whole cave'), true);
      game.sparkles.burst(p, RAINBOW_COLORS, 60, 6, 2);
    } else if (ev.type === 'rideStart') {
      game.addMoment('turtleRide');
      game.meetFriend('seaturtle', true);
      game.callbacks.onTipMessage('Grandpa Turtle says: hop on! 🐢');
      narrator.say('Grandpa Turtle says, hop on! Here we go!', true);
      sound.playGiggle();
    } else if (ev.type === 'rideEnd') {
      game.callbacks.onTipMessage('Thanks for the ride, Grandpa Turtle!');
      narrator.say('Thanks for the ride, Grandpa Turtle!', true);
    } else if (ev.type === 'chest') {
      game.addMoment('chest');
      sound.playMissionComplete();
      game.sparkles.burst(ev.at, ['#ffd76a', '#ffffff', '#5ef2ff'], 50, 4, 2);
      if (!loadCloset().owned.includes('crystal-crown')) {
        game.callbacks.onUnlockItem('crystal-crown');
        game.callbacks.onTreasurePopup('You found the Crystal Crown! Try it on in Dress up.', 0, '💎');
        narrator.say(cheer('You found the Crystal Crown'), true);
      } else {
        const stars = dailyAllowance('cavechest', 3) ? 15 : 0;
        game.rewardStars(stars, 60);
        game.callbacks.onTreasurePopup('Hidden treasure!', stars, '🎁');
        narrator.say(cheer('Hidden treasure'), true);
      }
    } else if (ev.type === 'exit') {
      game.leaveCave(true);
      return;
    }
  }

  if (game.cave.riding) {
    // Sitting on Grandpa Turtle's shell while he paddles around.
    const heading = game.cave.seat(_vec3A);
    p.lerp(_vec3A, Math.min(1, dt * 6));
    game.freeHeading = heading;
    game.forwardSpeed = 0;
    game.player.group.rotation.y = heading;
    game.player.update(dt, 2.5, 0, 0);
  } else {
    const speedCfg = game.currentSpeeds();
    game.turnVelocity = THREE.MathUtils.damp(game.turnVelocity, -steerX * 2.0, 6, dt);
    game.freeHeading += game.turnVelocity * dt;
    const target = isBoosting ? speedCfg.boost * 0.8 : speedCfg.base * 0.7;
    game.forwardSpeed = THREE.MathUtils.damp(game.forwardSpeed, target, 3.2, dt);
    game.depthVelocity = THREE.MathUtils.damp(game.depthVelocity, diveY * 4.5, 6.5, dt);
    p.x += Math.sin(game.freeHeading) * game.forwardSpeed * dt;
    p.z += Math.cos(game.freeHeading) * game.forwardSpeed * dt;
    p.y += game.depthVelocity * dt;
    if (game.cave.keepInside(p)) {
      // Bumped the cave wall: turn gently back toward the middle.
      const want = game.cave.headingToCenter(p);
      const diff = Math.atan2(Math.sin(want - game.freeHeading), Math.cos(want - game.freeHeading));
      game.freeHeading += diff * Math.min(1, dt * 2.2);
    }
    game.player.group.rotation.y = game.freeHeading;
    game.player.update(dt, game.forwardSpeed, steerX, diveY);
  }
  game.playerDepth = p.y;

  game.dirLight.position.set(p.x + 25, p.y + 48, p.z + 15);
  game.dirLight.target.position.copy(p);
  game.dirLight.target.updateMatrixWorld();

  const fx = Math.sin(game.freeHeading);
  const fz = Math.cos(game.freeHeading);
  _vec3A.set(p.x - fx * 5.5, p.y + 2.2, p.z - fz * 5.5);
  game.cave.keepInside(_vec3A, 0.6);
  game.camera.position.lerp(_vec3A, Math.min(1, dt * 4));
  _vec3B.set(p.x + fx * 4, p.y + 0.2, p.z + fz * 4);
  game.camera.lookAt(_vec3B);

}
