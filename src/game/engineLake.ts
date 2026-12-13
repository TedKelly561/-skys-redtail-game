// Free swimming in the Grand Lake: turning anywhere, bubble jumps, the waterfall slide, lake fun and the fish house.
// Split out of engine.ts: each function is a GameEngine method, with `game` in place of `this`.
import * as THREE from 'three';
import { getRiverPath, getRiverBedElevationAt, worldToRiver } from './worldGen';
import { sound } from './audio';
import { dailyAllowance } from './lakeFun';
import { narrator } from './voice';
import { cheer } from './profile';
import { _vec3A, _vec3B, _vec3C, CONFETTI } from './engineShared';
import type { GameEngine } from './engine';

/** Free swimming in the Grand Lake: Whiskers keeps cruising and turns to go anywhere. */
export function updateLakeSwim(game: GameEngine, dt: number, steerX: number, diveY: number, isBoosting: boolean) {
  if (game.falls.isRiding) {
    game.updateFallsRide(dt);
    return;
  }
  const speedCfg = game.currentSpeeds();
  game.swimSeconds += dt;
  game.houseCooldown = Math.max(0, game.houseCooldown - dt);
  game.turnVelocity = THREE.MathUtils.damp(game.turnVelocity, -steerX * 2.0, 6, dt);
  game.freeHeading += game.turnVelocity * dt;

  const target = game.tummy <= 0 ? speedCfg.hungry : isBoosting ? speedCfg.boost : speedCfg.base * 0.85;
  game.forwardSpeed = THREE.MathUtils.damp(game.forwardSpeed, target, 3.2, dt);
  const fx = Math.sin(game.freeHeading);
  const fz = Math.cos(game.freeHeading);
  const p = game.player.group.position;
  const step = game.forwardSpeed * dt;
  const nx = p.x + fx * step + game.bumpVelX * dt;
  const nz = p.z + fz * step + game.bumpVelZ * dt;
  _vec3C.set(nx, p.y, nz);
  if (game.houseCooldown <= 0 && !game.isJumping && game.house.isAtDoor(_vec3C)) {
    game.enterHouse();
    return;
  }
  game.caveCooldown = Math.max(0, game.caveCooldown - dt);
  if (game.caveCooldown <= 0 && !game.isJumping && game.cave.atEntrance(_vec3C)) {
    game.enterCave();
    return;
  }
  const next = worldToRiver(nx, nz);
  const hitsHouse = game.house.hitsWall(_vec3C);
  if (hitsHouse && game.bumpCooldown <= 0) game.bump(game.house.center);
  const inside =
    !hitsHouse &&
    next.distance > game.LAKE_NEAR_EDGE &&
    next.distance < game.LAKE_FAR_EDGE &&
    getRiverBedElevationAt(next.distance, next.lateral) < -1.3;
  let x = p.x;
  let z = p.z;
  if (inside) {
    x = nx;
    z = nz;
    game.playerDistance = next.distance;
    game.playerLateral = next.lateral;
    const missionRes = game.dailyMissionsManager.recordSwimDistanceDelta(step);
    if (missionRes) game.handleDailyMissionResult(missionRes);
  } else {
    // Reached the shore: turn gently back toward open water.
    const center = getRiverPath(THREE.MathUtils.clamp(game.playerDistance, 2480, 2880)).position;
    const want = Math.atan2(center.x - p.x, center.z - p.z);
    const diff = Math.atan2(Math.sin(want - game.freeHeading), Math.cos(want - game.freeHeading));
    game.freeHeading += diff * Math.min(1, dt * 1.8);
  }

  const bed = getRiverBedElevationAt(game.playerDistance, game.playerLateral);
  let pitch = diveY;
  if (game.isJumping) {
    // Bubble jump: up out of the water and back down with a splash.
    game.jumpVel -= 22 * dt;
    game.playerDepth += game.jumpVel * dt;
    pitch = THREE.MathUtils.clamp(game.jumpVel / 5, -2, 2);
    if (game.jumpVel < 0 && game.playerDepth < -0.5) {
      game.isJumping = false;
      game.jumpVel = 0;
      game.playerDepth = -0.6;
      game.depthVelocity = -2;
      sound.playSplash();
      _vec3B.set(x, 0.1, z);
      game.sparkles.burst(_vec3B, ['#ffffff', '#bff6ff', '#7fd8ff'], 28, 4.5, 2.4);
    }
  } else {
    game.depthVelocity = THREE.MathUtils.damp(game.depthVelocity, diveY * 5.2, 6.5, dt);
    game.playerDepth = THREE.MathUtils.clamp(
      game.playerDepth + game.depthVelocity * dt,
      Math.min(-0.85, bed + 0.45),
      -0.38
    );
  }

  game.player.group.position.set(x, game.playerDepth, z);
  game.player.group.rotation.y = game.freeHeading;
  game.player.update(dt, game.forwardSpeed, steerX, pitch);

  game.dirLight.position.set(x + 25, 48, z + 15);
  game.dirLight.target.position.set(x, game.playerDepth, z);
  game.dirLight.target.updateMatrixWorld();

  _vec3A.set(x - fx * 6.2, Math.max(0.1, game.playerDepth + 3.1), z - fz * 6.2);
  game.camera.position.lerp(_vec3A, Math.min(1.0, dt * 4));
  _vec3B.set(x + fx * 4.8, game.playerDepth + 0.25, z + fz * 4.8);
  game.camera.lookAt(_vec3B);

}

/** Lake things animate every frame; games only run while free swimming. */
export function updateLakeWorld(game: GameEngine, dt: number) {
  const p = game.player.group.position;
  if (!game.inCave) game.cave.update(dt, p, false);
  if (game.inCave) return;
  const playing = game.gameState === 'playing' && game.isFreeSwim && !game.houseView;
  if (playing && !game.caveTipShown && p.distanceToSquared(game.cave.entrancePos) < 40 * 40) {
    game.caveTipShown = true;
    game.callbacks.onTipMessage('A glowing light! Dive down into the cave! ⬇️');
    narrator.say('Look, a glowing light! Dive down to find the cave!', true);
  }
  const canPlay = playing && !game.falls.isRiding;

  if (game.geysers.update(dt, p, canPlay && !game.isJumping) >= 0) game.startJump();

  game.falls.update(dt, p);
  if (canPlay && !game.isJumping && game.falls.tryStart(p)) {
    game.riverWorld.setFamilyFollow(game.falls.entry); // the family waits at the bottom
    game.callbacks.onTipMessage('Whoosh! Up the bubble lift!');
    sound.playMilestone();
  }

  game.diveHintCooldown = Math.max(0, game.diveHintCooldown - dt);
  const gotPearl = canPlay && game.dive.update(dt, p);
  if (canPlay && !gotPearl && game.dive.aboveButHigh && game.diveHintCooldown <= 0) {
    game.diveHintCooldown = 10;
    game.callbacks.onTipMessage('A pearl is down there! Dive down to get it! ⬇️');
    narrator.say('Dive down to get the pearl!', true);
  }
  if (gotPearl) {
    const n = game.dive.foundCount;
    const all = n >= game.dive.total;
    game.rewardStars(all ? 8 : 3, 15);
    sound.playCollectTreasure('pearl');
    game.sparkles.burst(p, ['#ffe8f6', '#ffffff', '#c58ae0'], 30, 3, 1.4);
    if (all) {
      game.callbacks.onTreasurePopup('All the pearls! Come back tomorrow for more!', 8, '🦪');
      narrator.say(cheer('You found all the pearls today'), true);
    } else {
      game.callbacks.onTreasurePopup(`Pearl ${n} of ${game.dive.total}!`, 3, '🦪');
    }
  }

  const speedCfg = game.currentSpeeds();
  const fleeSpeed = (speedCfg.base * 0.85 + speedCfg.boost) / 2;
  const ev = game.otter.update(dt, p, fleeSpeed, canPlay && !game.hideSeek.active);
  if (ev === 'invite') {
    if (!game.metFriends.has('otter')) game.meetFriend('otter', true);
    game.callbacks.onTipMessage('The otter wants to play tag! Catch it! Zoom!');
    narrator.say('Tag! Catch the otter!', true);
  } else if (ev === 'tag') {
    sound.playGiggle();
    game.sparkles.burst(p, ['#ffd23f', '#ffffff', '#ffb36b'], 22, 3, 1.4);
    if (dailyAllowance('tag', 30)) {
      game.rewardStars(1, 5);
      game.callbacks.onTreasurePopup('Tag! Again!', 1, '🦦');
    } else {
      game.callbacks.onTreasurePopup('Tag! Again!', 0, '🦦');
    }
  } else if (ev === 'win') {
    sound.playMissionComplete();
    game.sparkles.burst(p, CONFETTI, 40, 4, 1.5);
    const stars = dailyAllowance('tagwin', 3) ? 5 : 0;
    if (stars) game.rewardStars(stars, 25);
    game.callbacks.onTreasurePopup('You won tag!', stars, '🏆');
    narrator.say(cheer('You won tag'), true);
  } else if (ev === 'bye') {
    game.callbacks.onTipMessage('The otter is tired. Play again later!');
  }

}

export function startJump(game: GameEngine) {
  game.isJumping = true;
  game.jumpVel = 12.5;
  sound.playWaterHop();
  game.sparkles.burst(game.player.group.position, ['#ffffff', '#bff6ff'], 20, 3.5, 2);
  if (dailyAllowance('jump', 10)) {
    game.rewardStars(1, 5);
    game.callbacks.onTreasurePopup('Bubble jump!', 1, '🫧');
  } else {
    game.callbacks.onTreasurePopup('Bubble jump!', 0, '🫧');
  }

}

export function updateFallsRide(game: GameEngine, dt: number) {
  const p = game.player.group.position;
  const ev = game.falls.updateRide(dt, _vec3C, game.rideTangent);
  p.copy(_vec3C);
  const t = game.rideTangent;
  if (Math.hypot(t.x, t.z) > 0.05) {
    const want = Math.atan2(t.x, t.z);
    const d = Math.atan2(Math.sin(want - game.freeHeading), Math.cos(want - game.freeHeading));
    game.freeHeading += d * Math.min(1, dt * 8);
  }
  game.player.group.rotation.y = game.freeHeading;
  game.player.update(dt, 6, 0, THREE.MathUtils.clamp(t.y * 3, -2, 2));
  game.camera.position.lerp(game.falls.camSpot, Math.min(1, dt * 2));
  game.camera.lookAt(p);
  if (ev === 'whee') {
    sound.playWhee();
    narrator.say('Wheeee!', true);
  } else if (ev === 'splash') {
    sound.playSplash();
    _vec3B.set(p.x, 0.1, p.z);
    game.sparkles.burst(_vec3B, ['#ffffff', '#bff6ff', '#7fd8ff'], 34, 5, 2.6);
  } else if (ev === 'done') {
    game.riverWorld.setFamilyFollow(p);
    const r = worldToRiver(p.x, p.z);
    game.playerDistance = r.distance;
    game.playerLateral = r.lateral;
    game.playerDepth = Math.min(-0.6, p.y);
    game.forwardSpeed = 4;
    if (dailyAllowance('slide', 5)) {
      game.rewardStars(2, 10);
      game.callbacks.onTreasurePopup('Waterfall slide!', 2, '🌊');
    } else {
      game.callbacks.onTreasurePopup('Waterfall slide!', 0, '🌊');
    }
  }

}

export function enterHouse(game: GameEngine) {
  game.houseView = 'room';
  game.houseTime = 0;
  game.isJumping = false;
  game.house.setTrophies(game.counts);
  if (!game.stickerCache || game.stickerCacheCount !== game.metFriends.size) {
    game.stickerCache = game.drawFriendStickers(256);
    game.stickerCacheCount = game.metFriends.size;
  }
  game.house.setFriendPictures([...game.metFriends], game.stickerCache);
  game.riverWorld.setFamilyFollow(game.house.exitPose().pos);
  const pose = game.house.viewPose('room', 0);
  game.camera.position.copy(pose.cam);
  game.houseLook.copy(pose.look);
  game.player.group.position.copy(pose.whiskers);
  game.callbacks.onHouseChange(true);
  sound.playMilestone();
  narrator.say('Welcome home! This is your fish house.', true);

}

export function exitHouse(game: GameEngine) {
  if (!game.houseView) return;
  game.houseView = null;
  const { pos, heading } = game.house.exitPose();
  game.player.group.position.copy(pos);
  game.player.group.rotation.set(0, heading, 0);
  game.freeHeading = heading;
  game.turnVelocity = 0;
  game.forwardSpeed = 2;
  const r = worldToRiver(pos.x, pos.z);
  game.playerDistance = r.distance;
  game.playerLateral = r.lateral;
  game.playerDepth = pos.y;
  game.houseCooldown = 2.5;
  game.riverWorld.setFamilyFollow(game.player.group.position);
  game.camera.position.set(pos.x - Math.sin(heading) * 6.2, 1.5, pos.z - Math.cos(heading) * 6.2);
  game.callbacks.onHouseChange(false);

}

export function updateHouse(game: GameEngine, dt: number) {
  if (!game.houseView) return;
  game.houseTime += dt;
  game.house.update(dt);
  const pose = game.house.viewPose(game.houseView, game.houseTime);
  const p = game.player.group.position;
  p.lerp(pose.whiskers, Math.min(1, dt * (game.houseView === 'bed' ? 2.5 : 5)));
  const g = game.player.group;
  const dy = Math.atan2(Math.sin(pose.yaw - g.rotation.y), Math.cos(pose.yaw - g.rotation.y));
  g.rotation.y += dy * Math.min(1, dt * 5);
  game.player.update(dt, game.houseView === 'bed' ? 0.15 : 1.4, 0, 0);
  game.camera.position.lerp(pose.cam, Math.min(1, dt * 3));
  game.houseLook.lerp(pose.look, Math.min(1, dt * 3));
  game.camera.lookAt(game.houseLook);
  game.dirLight.position.set(p.x + 25, 48, p.z + 15);
  game.dirLight.target.position.copy(p);
  game.dirLight.target.updateMatrixWorld();

}
