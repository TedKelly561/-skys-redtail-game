// The river swim: steering, speed, the camera, bumps, places along the way, and the title and finale cameras.
// Split out of engine.ts: each function is a GameEngine method, with `game` in place of `this`.
import * as THREE from 'three';
import { CHAPTERS, getRiverPath, getRiverBedElevationAt, RiverChapterInfo } from './worldGen';
import { RiverItem } from './items';
import { sound } from './audio';
import { debugFlag } from './debugFlags';
import { music } from './music';
import { getPlayerName } from './profile';
import { DailyMissionMetric } from './dailyMissions';
import { _vec3A, _vec3B, NIGHT_FOG, NIGHT_WATER, CONFETTI, SPARKLE_COLORS, DIFFICULTY } from './engineShared';
import type { GameEngine } from './engine';

export function updateGame(game: GameEngine, dt: number) {
  if (game.houseView) {
    game.updateHouse(dt);
    return;
  }
  const speedCfg = game.currentSpeeds();

  let steerX = 0;
  if (game.inputs.steerLeft) steerX -= 1;
  if (game.inputs.steerRight) steerX += 1;
  if (Math.abs(game.touchSteerX) > 0.05) steerX = game.touchSteerX;

  let diveY = 0;
  if (game.inputs.riseUp) diveY += 1;
  if (game.inputs.diveDown) diveY -= 1;
  if (Math.abs(game.touchSteerY) > 0.05) diveY = game.touchSteerY;

  const isBoosting = game.inputs.boost && game.tummy > 8;
  game.player.isBoosting = isBoosting;

  if (game.bumpCooldown > 0) game.bumpCooldown = Math.max(0, game.bumpCooldown - dt);
  const bumpDecay = Math.exp(-dt * 3.5);
  game.bumpVelX *= bumpDecay;
  game.bumpVelZ *= bumpDecay;
  if (Math.abs(game.bumpVelX) + Math.abs(game.bumpVelZ) < 0.05) {
    game.bumpVelX = 0;
    game.bumpVelZ = 0;
  }

  if (game.inputs.sonarPulse) {
    game.triggerSonarPulse();
    game.inputs.sonarPulse = false;
  }
  game.sniffActiveTimer = Math.max(0, game.sniffActiveTimer - dt);
  if (game.sniffCooldownTimer > 0) {
    game.sniffCooldownTimer = Math.max(0, game.sniffCooldownTimer - dt);
    if (game.sniffCooldownTimer === 0) game.callbacks.onSniffReadyChange(true);
  }

  const activeSwimEffort = Math.hypot(steerX, diveY) * 0.38;
  const boostEffort = isBoosting ? 0.75 : 0;
  const baseMetabolism = 0.32;
  const totalHungerDrain = (baseMetabolism + activeSwimEffort + boostEffort) * dt;

  game.tummy = Math.max(0, game.tummy - totalHungerDrain);
  game.callbacks.onTummyChange(Math.round(game.tummy));

  if (game.tummy < 20 && game.elapsedSeconds - game.lastTummyRumbleTime > 28) {
    sound.playTummyRumble();
    game.lastTummyRumbleTime = game.elapsedSeconds;
    game.callbacks.onTipMessage('Whiskers is hungry! Eat some snacks!');
  }

  game.currentBoostBonus = THREE.MathUtils.damp(game.currentBoostBonus, 0, 2.5, dt);
  let currentSwirlLateral = 0;

  for (let i = 0; i < game.riverWorld.currentZones.length; i++) {
    const cz = game.riverWorld.currentZones[i];
    if (Math.abs(game.playerDistance - cz.distance) < cz.length * 0.6) {
      const latDiff = Math.abs(game.playerLateral - cz.lateralOffset);
      if (latDiff < cz.radius) {
        game.currentBoostBonus = cz.boostSpeed;
        currentSwirlLateral = cz.swirlPush;
        if (game.elapsedSeconds - game.lastCurrentWhooshTime > 3.5) {
          game.lastCurrentWhooshTime = game.elapsedSeconds;
          sound.playCurrentBoost();
          game.callbacks.onTipMessage('Whoosh!');
        }
      }
    }
  }

  const {
    position: riverPos,
    tangent,
    normal,
    width,
    featureType,
    featureLabel,
  } = getRiverPath(game.playerDistance);

  // Shallow riffles have a brisker natural flow (+0.45 m/s) compared to calm deep pools
  const geomorphFlowDelta = featureType === 'riffle' ? 0.45 : featureType === 'pool' ? -0.15 : 0;

  let targetSpeed = speedCfg.base + geomorphFlowDelta;
  if (game.tummy <= 0) {
    targetSpeed = speedCfg.hungry;
  } else if (isBoosting) {
    targetSpeed = speedCfg.boost + geomorphFlowDelta;
  } else if (game.tummy > 75) {
    targetSpeed = speedCfg.max + geomorphFlowDelta;
  }
  targetSpeed += game.currentBoostBonus;

  const prevDistance = game.playerDistance;
  if (game.isFreeSwim && game.inCave) {
    game.updateCaveSwim(dt, steerX, diveY, isBoosting);
  } else if (game.isFreeSwim) {
    // Grand Lake: swim anywhere (left/right turns Whiskers all the way around).
    game.updateLakeSwim(dt, steerX, diveY, isBoosting);
  } else {
    game.forwardSpeed = THREE.MathUtils.damp(game.forwardSpeed, targetSpeed, 3.2, dt);
    const distDelta = game.forwardSpeed * dt;
    game.playerDistance += distDelta;
    if (game.bumpVelX !== 0 || game.bumpVelZ !== 0) {
      game.playerDistance += (game.bumpVelX * tangent.x + game.bumpVelZ * tangent.z) * dt;
      game.playerLateral += (game.bumpVelX * normal.x + game.bumpVelZ * normal.z) * dt;
    }
    game.swimSeconds += dt;
    // The lake ends a little past here; keep Whiskers inside the world while free swimming.
    if (game.playerDistance > game.LAKE_FAR_EDGE) {
      game.playerDistance = game.LAKE_FAR_EDGE;
    }

    const swimMissionRes = game.dailyMissionsManager.recordSwimDistanceDelta(distDelta);
    if (swimMissionRes) {
      game.handleDailyMissionResult(swimMissionRes);
    }

    if (game.playerDistance > game.furthestDistanceReached) {
      game.furthestDistanceReached = Math.round(game.playerDistance);
    }

    const maxLateral = width / 2 - 2.2;
    const targetLatVel = steerX * 9.2 + currentSwirlLateral;
    game.lateralVelocity = THREE.MathUtils.damp(game.lateralVelocity, targetLatVel, 6.5, dt);
    game.playerLateral += game.lateralVelocity * dt;
    game.playerLateral = THREE.MathUtils.clamp(game.playerLateral, -maxLateral, maxLateral);

    // Dynamic organic riverbed floor elevation at Whiskers' exact (distance, lateral) coordinate!
    const localBedY = getRiverBedElevationAt(game.playerDistance, game.playerLateral);
    const minAllowedDepth = Math.min(-0.85, localBedY + 0.45);

    const targetDepthVel = diveY * 5.2;
    game.depthVelocity = THREE.MathUtils.damp(game.depthVelocity, targetDepthVel, 6.5, dt);
    game.playerDepth += game.depthVelocity * dt;
    game.playerDepth = THREE.MathUtils.clamp(game.playerDepth, minAllowedDepth, -0.38);

    game.callbacks.onStreamDepthChange({
      playerDepthMeters: Number(Math.abs(game.playerDepth).toFixed(1)),
      bedDepthMeters: Number(Math.abs(localBedY).toFixed(1)),
      featureLabel,
    });

    for (let i = 0; i < game.riverWorld.logObstacles.length; i++) {
      const log = game.riverWorld.logObstacles[i];
      if (Math.abs(game.playerDistance - log.distance) < log.length * 0.45) {
        const dy = game.playerDepth - log.y;
        const dx = game.playerLateral - log.lateralOffset;
        const distFromLogCenter = Math.hypot(dx, dy);

        if (log.isHollow) {
          if (distFromLogCenter > 1.3 && distFromLogCenter < 1.95) {
            game.playerDepth = THREE.MathUtils.lerp(game.playerDepth, log.y, dt * 4);
          }
        }
      }
    }

    if (game.playerDepth >= -0.48 && diveY > 0 && Math.random() < 0.05) {
      sound.playWaterHop();
    }

    const worldX = riverPos.x + normal.x * game.playerLateral;
    const worldY = game.playerDepth;
    const worldZ = riverPos.z + normal.z * game.playerLateral;

    game.player.group.position.set(worldX, worldY, worldZ);
    game.checkLogBumps();

    const velX = tangent.x * game.forwardSpeed + normal.x * game.lateralVelocity * 0.45;
    const velZ = tangent.z * game.forwardSpeed + normal.z * game.lateralVelocity * 0.45;
    game.player.group.rotation.y = Math.atan2(velX, velZ);

    game.player.update(dt, game.forwardSpeed, steerX, diveY);

    game.dirLight.position.set(worldX + 25, 48, worldZ + 15);
    game.dirLight.target.position.set(worldX, worldY, worldZ);
    game.dirLight.target.updateMatrixWorld();

    const camOffsetDist = 6.2;
    const camHeight = 3.1;
    _vec3A.set(
      worldX - tangent.x * camOffsetDist + normal.x * (steerX * 0.6),
      Math.max(0.1, worldY + camHeight),
      worldZ - tangent.z * camOffsetDist + normal.z * (steerX * 0.6)
    );
    game.camera.position.lerp(_vec3A, Math.min(1.0, dt * 5.2));

    _vec3B.set(worldX + tangent.x * 4.8, worldY + 0.25, worldZ + tangent.z * 4.8);
    game.camera.lookAt(_vec3B);
  }

  game.riverWorld.update(dt, game.playerDistance);
  game.updateRingsChestsAndFriends(dt, prevDistance);
  const level = DIFFICULTY[game.difficulty];
  game.updateBadGuys(dt, isBoosting, level.chase === 'slow' ? speedCfg.base * 0.9 : speedCfg.boost * level.chase);
  game.updateMiniGames(dt, prevDistance, (speedCfg.max + speedCfg.boost) / 2);
  const canLearn =
    !debugFlag('nolearn') &&
    !game.isFreeSwim && !game.hideSeek.active && game.playerDistance > 60 && game.playerDistance < 2150;
  for (const ev of game.learning.update(dt, game.playerDistance, game.playerLateral, canLearn, getPlayerName())) {
    game.handleLearning(ev);
  }

  game.itemManager.updateAndCheckCollisions(
    dt,
    game.player.group.position,
    game.sniffActiveTimer > 0 ? 10 : 3.5,
    (item: RiverItem) => {
      game.counts.totalPoints += item.pointsValue;

      if (item.hungerRestore > 0) {
        game.tummy = Math.min(100, game.tummy + item.hungerRestore);
        game.counts.foodEaten += 1;
        game.callbacks.onTummyChange(Math.round(game.tummy));

        const icon =
          item.type === 'tiny_fish' ? '🐟' : item.type === 'berry' ? '🍒' : '🐛';
        game.callbacks.onTreasurePopup('Yum!', item.pointsValue, icon);
      } else if (item.type === 'star') {
        game.counts.stars += 1;
        game.callbacks.onTreasurePopup('Star!', item.pointsValue, '⭐');
      } else {
        game.counts.treasuresTotal += 1;
        let icon = '💎';
        if (item.type === 'smooth_stone') {
          game.counts.smoothStones += 1;
          icon = '🪨';
        } else if (item.type === 'shimmering_scale') {
          game.counts.shimmeringScales += 1;
          icon = '✨';
        } else if (item.type === 'lost_trinket') {
          game.counts.lostTrinkets += 1;
          icon = '🧭';
        } else if (item.type === 'pearl') {
          game.counts.riverPearls += 1;
          icon = '🦪';
        }
        game.callbacks.onTreasurePopup('Treasure!', item.pointsValue, icon);
      }

      game.saveLocalProgress();
      game.callbacks.onCountsChange({ ...game.counts });

      game.sparkles.burst(item.group.position, SPARKLE_COLORS[item.type] ?? SPARKLE_COLORS.star);

      // Track Daily Missions for collected item
      const missionMetrics: DailyMissionMetric[] = [];
      if (item.type === 'larva') {
        missionMetrics.push('eat_larva', 'eat_any_food');
      } else if (item.type === 'tiny_fish') {
        missionMetrics.push('eat_minnow', 'eat_any_food');
      } else if (item.type === 'berry') {
        missionMetrics.push('eat_any_food');
      } else if (item.type === 'star') {
        missionMetrics.push('collect_star');
      } else if (item.type === 'smooth_stone') {
        missionMetrics.push('collect_any_treasure', 'collect_smooth_stone');
      } else if (item.type === 'shimmering_scale' || item.type === 'pearl') {
        missionMetrics.push('collect_any_treasure', 'collect_scale_or_pearl');
      } else if (item.type === 'lost_trinket') {
        missionMetrics.push('collect_any_treasure');
      }

      if (missionMetrics.length > 0) {
        const missionRes = game.dailyMissionsManager.recordEvent(missionMetrics, 1);
        game.handleDailyMissionResult(missionRes);
      }
    }
  );

  const percent = Math.min(
    100,
    Math.round((game.playerDistance / game.totalJourneyDistance) * 100)
  );
  game.callbacks.onDistanceChange(
    Math.round(game.playerDistance),
    game.totalJourneyDistance,
    percent
  );

  game.updateChapter(false);

  // Remember the spot every few seconds for the Continue button.
  game.placeSaveTimer -= dt;
  if (game.placeSaveTimer <= 0 && !game.isFreeSwim) {
    game.placeSaveTimer = 3;
    game.savePlace(game.playerDistance);
  }

  if (game.playerDistance >= 2420 && game.gameState === 'playing' && !game.isFreeSwim) {
    game.triggerGrandLakeCelebration();
  }

}

/**
 * Cartoon bump: Whiskers bounces back from `from` (and a little backward from where he was
 * swimming), with a boing, a wobble and dizzy stars. `slideDir` adds a sideways push, used to
 * slide him toward the nearer end of a log so he doesn't get stuck against it.
 */
export function bump(game: GameEngine, from: THREE.Vector3, slideX = 0, slideZ = 0, rise = 0) {
  if (game.bumpCooldown > 0) return;
  game.bumpCooldown = 0.7;
  const p = game.player.group.position;
  let ax = p.x - from.x;
  let az = p.z - from.z;
  const len = Math.hypot(ax, az) || 1;
  ax /= len;
  az /= len;
  const heading = game.player.group.rotation.y;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  game.bumpVelX = ax * 5 - fx * 3 + slideX * 7;
  game.bumpVelZ = az * 5 - fz * 3 + slideZ * 7;
  game.forwardSpeed *= 0.2;
  if (rise !== 0) game.depthVelocity = rise;
  game.player.bump();
  sound.playBoing();
  _vec3B.set((p.x + from.x) / 2, p.y, (p.z + from.z) / 2);
  game.sparkles.burst(_vec3B, ['#ffffff', '#ffd23f', '#bff6ff'], 14, 3, 0.4);

}

/** Solid logs lie across the river: bump off them instead of swimming through. */
export function checkLogBumps(game: GameEngine) {
  if (game.bumpCooldown > 0) return;
  const p = game.player.group.position;
  const logs = game.riverWorld.logObstacles;
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    if (log.isHollow || Math.abs(game.playerDistance - log.distance) > 8) continue;
    // Solid log axis is the group's local X: (cos y, 0, -sin y).
    const ax = Math.cos(log.rotationY);
    const az = -Math.sin(log.rotationY);
    const half = log.length / 2;
    const vx = p.x - log.position.x;
    const vz = p.z - log.position.z;
    const t = THREE.MathUtils.clamp(vx * ax + vz * az, -half, half);
    const cx = log.position.x + ax * t;
    const cz = log.position.z + az * t;
    const d = Math.hypot(p.x - cx, p.y - log.y, p.z - cz);
    if (d < log.radius + 0.45) {
      // Boing up and over (or under, if he hit it from below), sliding toward the nearer end.
      const side = t >= 0 ? 1 : -1;
      _vec3A.set(cx, log.y, cz);
      game.bump(_vec3A, ax * side, az * side, p.y >= log.y - 0.3 ? 12.5 : -9);
      return;
    }
  }

}

export function updateChapter(game: GameEngine, forceUpdate: boolean) {
  let activeIdx = 0;
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (game.playerDistance >= CHAPTERS[i].startDist) {
      activeIdx = i;
      break;
    }
  }

  if (activeIdx !== game.currentChapterIndex || forceUpdate) {
    const prev = game.currentChapterIndex;
    game.currentChapterIndex = activeIdx;
    const chapter = CHAPTERS[activeIdx];
    game.highestChapterReached = Math.max(game.highestChapterReached, chapter.id);
    game.callbacks.onChapterChange(chapter);

    game.applyChapterLook(chapter, activeIdx);
    if (game.gameState !== 'title') music.start(activeIdx, game.night);
    game.rainbow.setVisible(activeIdx === CHAPTERS.length - 1, forceUpdate);

    if (!forceUpdate && activeIdx > prev) {
      sound.playMilestone();
      game.callbacks.onTipMessage(`${chapter.name}!`);
    }
  }

}

/** Fog, sky, water and light colors for a chapter, by day or by night. */
export function applyChapterLook(game: GameEngine, chapter: RiverChapterInfo, idx: number) {
  const night = game.night;
  const fog = new THREE.Color(chapter.fogColor);
  if (night) fog.lerp(NIGHT_FOG, 0.82);
  game.scene.fog = new THREE.FogExp2(fog, idx === 4 ? 0.006 : 0.008);
  game.scene.background = fog.clone();
  game.sky.setColors(fog, night);
  const water = new THREE.Color(chapter.waterColor);
  if (night) water.lerp(NIGHT_WATER, 0.5);
  game.waterLook.uniforms.uWaterColor.value.copy(water);
  game.waterLook.uniforms.uDeepColor.value.copy(water).multiplyScalar(0.45);
  game.waterLook.uniforms.uSkyHorizon.value.copy(fog);
  game.waterLook.uniforms.uSkyZenith.value.copy(game.sky.zenithColor);
  game.hemiLight.color.set(night ? '#b3a8ff' : chapter.ambientLightColor);
  game.hemiLight.groundColor.set(night ? '#3d3466' : '#5c8065');
  game.hemiLight.intensity = night ? 1.15 : 1.7;
  game.dirLight.color.set(night ? '#ffb08a' : '#fff9e6');
  game.dirLight.intensity = night ? 1.3 : 2.2;
  game.scene.environmentIntensity = night ? 0.18 : 0.3;
  game.fireflies.setVisible(night);

}

export function updateVictoryMode(game: GameEngine, dt: number) {
  game.victoryTime += dt;
  game.victoryOrbit += dt * 0.3;
  const p = game.player.group.position;
  game.player.update(dt, 1.2, Math.sin(game.victoryTime * 0.8) * 0.2, 0);
  const radius = 8;
  _vec3A.set(
    p.x + Math.sin(game.victoryOrbit) * radius,
    Math.max(0.7, p.y + 3.0),
    p.z + Math.cos(game.victoryOrbit) * radius
  );
  game.camera.position.lerp(_vec3A, Math.min(1, dt * 2));
  game.camera.lookAt(p.x, p.y + 0.3, p.z);
  game.riverWorld.update(dt, game.playerDistance);

  game.confettiTimer -= dt;
  if (game.confettiTimer <= 0) {
    game.confettiTimer = 0.2;
    _vec3B.set(p.x + (Math.random() - 0.5) * 7, p.y + 0.5 + Math.random() * 3, p.z + (Math.random() - 0.5) * 7);
    game.sparkles.burst(_vec3B, CONFETTI, 9, 2.2, 0.6);
  }

}

export function updateTitleMode(game: GameEngine, dt: number) {
  const time = game.clock.getElapsed();
  const dist = 60 + Math.sin(time * 0.2) * 12;
  const { position, tangent } = getRiverPath(dist);

  game.player.group.position.set(position.x, -1.7 + Math.sin(time * 0.8) * 0.22, position.z);
  game.player.group.rotation.y = Math.atan2(tangent.x, tangent.z);
  game.player.update(dt, 1.4, Math.sin(time * 0.7) * 0.25, 0);

  const camAngle = time * 0.22;
  const p = game.player.group.position;
  if (game.showcase) {
    // Dress-up: close, slowly circling, with Whiskers in the upper part of the screen
    // (the shop panel covers the bottom).
    _vec3A.set(p.x + Math.sin(camAngle) * 3.6, p.y + 0.9, p.z + Math.cos(camAngle) * 3.6);
    game.camera.position.lerp(_vec3A, Math.min(1, dt * 3));
    game.camera.lookAt(p.x, p.y - 0.75, p.z);
  } else {
    game.camera.position.set(
      position.x + Math.sin(camAngle) * 7.2,
      0.5 + Math.sin(time * 0.4) * 0.35,
      position.z + Math.cos(camAngle) * 7.2
    );
    game.camera.lookAt(p);
  }

  game.riverWorld.update(dt, dist);

}
