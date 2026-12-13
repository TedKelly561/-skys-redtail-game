// Things that happen along the swim: rings, chests, friends, presents, bad guys, races, learning moments and the rainbow party.
// Split out of engine.ts: each function is a GameEngine method, with `game` in place of `this`.
import { sound } from './audio';
import { LearningEvent } from './learning';
import { music } from './music';
import { RaceProgress } from './minigames';
import { PRESENT_COUNT } from './holiday';
import { findNearbyNewFriend, friendName } from './friends';
import { narrator } from './voice';
import { cheer } from './profile';
import { _vec3B, RAINBOW_COLORS, CONFETTI, DIFFICULTY } from './engineShared';
import type { MiniGameInfo } from './engineTypes';
import type { GameEngine } from './engine';

export function updateRingsChestsAndFriends(game: GameEngine, dt: number, prevDistance: number) {
  if (game.rainbow.checkReached(prevDistance, game.playerDistance, game.playerLateral)) {
    game.celebrateRainbow();
  }

  // Bubble rings: each one is a star; a whole trail is a "Perfect!" bonus.
  const ringEvents = game.ringManager.update(
    dt,
    prevDistance,
    game.playerDistance,
    game.playerLateral,
    game.playerDepth
  );
  for (const ev of ringEvents) {
    game.counts.stars += 1;
    game.counts.totalPoints += ev.trailComplete ? 30 : 5;
    sound.playCollectTreasure(ev.trailComplete ? 'shimmering_scale' : 'star');
    game.sparkles.burst(
      game.player.group.position,
      ['#ffd23f', '#fff3b0', '#ffb000'],
      ev.trailComplete ? 40 : 16,
      ev.trailComplete ? 4 : 2.6
    );
    if (ev.trailComplete) {
      game.callbacks.onTreasurePopup('Perfect!', 30, '🌈');
      narrator.say(cheer('Perfect! All the rings'), true);
    } else {
      game.callbacks.onTreasurePopup('Star!', 5, '⭐');
    }
    game.handleDailyMissionResult(game.dailyMissionsManager.recordEvent(['collect_star'], 1));
  }

  // Treasure chests.
  const opened = game.chestManager.update(dt, game.playerDistance, game.playerLateral);
  for (let i = 0; i < opened; i++) {
    game.counts.treasuresTotal += 3;
    game.counts.riverPearls += 1;
    game.counts.shimmeringScales += 1;
    game.counts.lostTrinkets += 1;
    game.counts.totalPoints += 60;
    sound.playCollectTreasure('lost_trinket');
    sound.playMilestone();
    game.addMoment('chest');
    game.callbacks.onTreasurePopup('Treasure chest!', 60, '🎁');
    game.sparkles.burst(game.player.group.position, ['#ff4d8d', '#4de3ff', '#7dff6b', '#c58bff', '#ffd84d'], 50, 4.2, 1.5);
    narrator.say(cheer('You found a treasure chest'), true);
    game.handleDailyMissionResult(
      game.dailyMissionsManager.recordEvent(['collect_any_treasure'], 3)
    );
    game.handleDailyMissionResult(
      game.dailyMissionsManager.recordEvent(['collect_scale_or_pearl'], 2)
    );
  }
  const presents = game.updateHoliday(dt);
  if (ringEvents.length > 0 || opened > 0 || presents > 0) {
    game.saveLocalProgress();
    game.callbacks.onCountsChange({ ...game.counts });
  }

  // Friends: a few times a second, look for an animal not met yet within sniff range.
  game.friendScanTimer -= dt;
  if (game.friendScanTimer <= 0) {
    game.friendScanTimer = 0.25;
    const kind = findNearbyNewFriend(
      game.riverWorld.friendSpots,
      game.metFriends,
      game.player.group.position
    );
    if (kind && kind !== game.nearbyFriend && game.elapsedSeconds - game.lastFriendHintTime > 25) {
      game.lastFriendHintTime = game.elapsedSeconds;
      game.callbacks.onTipMessage(`A ${friendName(kind)} is nearby! Sniff to say hi!`);
    }
    game.setNearbyFriend(kind);
  }

  if (!game.friendIntroShown && game.swimSeconds > 9 && game.metFriends.size < 2) {
    game.friendIntroShown = true;
    game.callbacks.onTipMessage('Sniff near animals to make friends!');
  }

}

/** December's presents and snowmen. Returns how many presents opened this frame. */
export function updateHoliday(game: GameEngine, dt: number): number {
  let opened = 0;
  for (const ev of game.holiday.update(dt, game.playerDistance, game.playerLateral)) {
    if (ev.type === 'presentAhead') {
      game.callbacks.onTipMessage('A present! Swim to it to open it!');
    } else if (ev.type === 'snowmanHello') {
      game.callbacks.onTipMessage('A snowman is waving hello! ☃️');
      narrator.say('Look, a snowman is waving at you!', false);
    } else {
      opened += 1;
      game.counts.stars += 2;
      game.counts.treasuresTotal += 1;
      game.counts.totalPoints += ev.all ? 60 : 20;
      game.addMoment('present');
      sound.playCollectTreasure('shimmering_scale');
      game.sparkles.burst(game.player.group.position, ['#e63946', '#2a9d8f', '#ffd23f', '#ffffff'], ev.all ? 60 : 30, ev.all ? 4.5 : 3, 1.2);
      if (ev.all) {
        sound.playMilestone();
        game.addMoment('presentsAll');
        game.callbacks.onTreasurePopup('All the presents!', 60, '🎄');
        narrator.say(cheer('You found all the presents'), true);
      } else {
        game.callbacks.onTreasurePopup(`Present ${ev.found} of ${PRESENT_COUNT}!`, 20, '🎁');
        narrator.say(ev.found === 1 ? 'A present! A shiny star!' : 'Another present!', true);
      }
      game.handleDailyMissionResult(game.dailyMissionsManager.recordEvent(['collect_star'], 2));
    }
  }
  return opened;

}

/** Caimans and piranhas: a warning first, and getting caught only costs one snack. */
export function updateBadGuys(game: GameEngine, dt: number, isBoosting: boolean, chaseSpeed: number) {
  const events = game.badGuys.update(dt, game.player.group.position, isBoosting, chaseSpeed);
  for (const ev of events) {
    if (ev.type === 'warn') {
      if (game.elapsedSeconds - game.lastBadGuyTip > 12) {
        game.lastBadGuyTip = game.elapsedSeconds;
        game.callbacks.onTipMessage(
          ev.by === 'caiman' ? 'Shh! A croc is sleeping. Swim around it!' : 'Grumpy piranhas! Zoom away!'
        );
      }
    } else if (ev.type === 'stalk') {
      game.lastBadGuyTip = game.elapsedSeconds;
      game.callbacks.onTipMessage('Uh oh! The croc is following you! Zoom!');
      narrator.say('The croc is following you! Zoom!', true);
    } else if (ev.type === 'bump') {
      game.bump(ev.at);
    } else if (ev.type === 'caught') {
      if (ev.at) {
        game.bumpCooldown = 0;
        game.bump(ev.at);
      }
      game.loseSnack(ev.by);
    } else {
      game.addMoment(ev.by === 'caiman' ? 'croc' : 'piranhas');
      game.lastBadGuyTip = game.elapsedSeconds;
      game.callbacks.onTipMessage(ev.by === 'caiman' ? 'Phew! Too slow, croc!' : 'You got away!');
      game.sparkles.burst(game.player.group.position, ['#ffffff', '#bff6ff'], 12, 2);
    }
  }

  for (const ev of game.cats.update(dt, game.player.group.position)) {
    if (ev.type === 'warn') {
      if (game.elapsedSeconds - game.lastBadGuyTip > 12) {
        game.lastBadGuyTip = game.elapsedSeconds;
        game.callbacks.onTipMessage('Rustle rustle... something is hiding in the bushes!');
      }
    } else if (ev.type === 'pounce') {
      sound.playMeow();
      game.lastBadGuyTip = game.elapsedSeconds;
      game.callbacks.onTipMessage('A cat! Swim away from the bank!');
      narrator.say('A cat! Swim away!', true);
    } else if (ev.type === 'caught') {
      game.bumpCooldown = 0;
      game.bump(ev.at);
      game.loseSnack('cat');
    } else if (ev.type === 'splash') {
      game.addMoment('cat');
      sound.playSplash();
      window.setTimeout(() => sound.playMeow(true), 450);
      game.sparkles.burst(ev.at, ['#ffffff', '#bff6ff', '#7fd8ff'], 26, 4.5, 2.2);
      game.lastBadGuyTip = game.elapsedSeconds;
      game.callbacks.onTreasurePopup('SPLASH! The cat fell in!', 0, '💦');
      narrator.say(`${cheer('You got away')} The cat fell in the water!`, true);
    } else {
      game.sparkles.burst(ev.at, ['#bff6ff', '#7fd8ff', '#ffffff'], 18, 2.5, 1.2);
    }
  }

}

export function loseSnack(game: GameEngine, by: 'caiman' | 'piranhas' | 'cat') {
  game.lastBadGuyTip = game.elapsedSeconds;
  const loss = DIFFICULTY[game.difficulty].snack;
  if (loss === 0) {
    // Gentle: just a bump and a friendly reminder.
    game.callbacks.onTipMessage(
      by === 'caiman'
        ? 'Boing! Swim around the croc!'
        : by === 'cat'
          ? 'Boing! Stay away from the bushes!'
          : 'Boing! Zoom away from the piranhas!'
    );
    return;
  }
  game.tummy = Math.max(0, game.tummy - loss);
  game.callbacks.onTummyChange(Math.round(game.tummy));
  sound.playChomp();
  if (by === 'caiman') {
    game.callbacks.onTreasurePopup('Snap! It took a snack!', 0, '🐊');
    narrator.say('Oh no! The croc took a snack!', true);
  } else if (by === 'cat') {
    game.callbacks.onTreasurePopup('Swipe! The cat took a snack!', 0, '🐈‍⬛');
    narrator.say('Oh no! The cat took a snack!', true);
  } else {
    game.callbacks.onTreasurePopup('Nibble! They took a snack!', 0, '🐟');
    narrator.say('Oh no! The piranhas took a snack!', true);
  }

}

/** Rainbow Whiskers, a sparkle-firework party with music, a family dance and the pearl. */
export function celebrateRainbow(game: GameEngine) {
  game.player.setRainbow(true);
  game.riverWorld.startFamilyParty(7);
  game.rainbowPartyTimer = 7;
  game.fireworkTimer = 0;
  sound.playRainbowParty();
  game.meetFriend('rainbow', false);
  game.counts.totalPoints += 100;
  game.saveLocalProgress();
  game.callbacks.onCountsChange({ ...game.counts });
  game.callbacks.onTreasurePopup('Rainbow Pearl!', 100, '🌈');
  narrator.say(`${cheer('You found the Rainbow Pearl')} Whiskers is rainbow colored!`, true);
  game.sparkles.burst(game.player.group.position, RAINBOW_COLORS, 60, 5, 2);

}

export function updateRainbowParty(game: GameEngine, dt: number) {
  if (game.rainbowPartyTimer <= 0) return;
  game.rainbowPartyTimer -= dt;
  game.fireworkTimer -= dt;
  if (game.fireworkTimer <= 0) {
    game.fireworkTimer = 0.3;
    const p = game.player.group.position;
    _vec3B.set(p.x + (Math.random() - 0.5) * 16, 3 + Math.random() * 6, p.z + (Math.random() - 0.5) * 16);
    game.sparkles.burst(_vec3B, RAINBOW_COLORS, 30, 5, 0.5);
  }

}

export function updateMiniGames(game: GameEngine, dt: number, prevDistance: number, dolphinSpeed: number) {
  const r = game.race.update(dt, prevDistance, game.playerDistance, game.playerLateral, dolphinSpeed);
  if (r.event === 'start') {
    game.callbacks.onTipMessage('Race the dolphin to the checkered flags! Zoom!');
    sound.playMilestone();
    narrator.say('Ready, set, go! Race the dolphin!', true);
  } else if (r.event === 'win') {
    game.addMoment('dolphinWin');
    game.rewardStars(10, 50);
    sound.playMissionComplete();
    game.callbacks.onTreasurePopup('You won the race!', 10, '🏆');
    narrator.say(cheer('You won the race'), true);
    game.sparkles.burst(game.player.group.position, RAINBOW_COLORS, 50, 4.5, 1.5);
  } else if (r.event === 'lose') {
    game.addMoment('dolphinRace');
    game.rewardStars(2, 10);
    game.callbacks.onTreasurePopup('The dolphin won! Great try!', 2, '🐬');
    narrator.say('The dolphin won! Great try!', true);
  }

  if (game.isFreeSwim) {
    const ev = game.hideSeek.update(dt, game.riverWorld, game.player.group.position, game.sparkles);
    if (ev === 'near') {
      game.callbacks.onTipMessage("You're getting close!");
    } else if (ev === 'found') {
      game.addMoment('pip');
      game.rewardStars(5, 25);
      sound.playMissionComplete();
      game.callbacks.onTreasurePopup('You found Pip!', 5, '🙈');
      narrator.say(cheer('You found Pip'), true);
      game.sparkles.burst(game.player.group.position, CONFETTI, 40, 4, 1.5);
    }
    if (!game.hideSeek.active && game.hideSeekInviteTimer > 0) {
      game.hideSeekInviteTimer -= dt;
      if (game.hideSeekInviteTimer <= 0) {
        game.callbacks.onTipMessage('Pip wants to play hide-and-seek! Tap 🙈');
      }
    }
  }
  // Ghost race near the start of the river (never at the same time as the dolphin race).
  const g = game.isFreeSwim
    ? { event: null, progress: null }
    : game.ghostRace.update(
        dt,
        prevDistance,
        game.playerDistance,
        game.playerLateral,
        game.playerDepth,
        game.player.group,
        game.currentSpeeds().boost
      );
  if (g.event?.type === 'start') {
    sound.playMilestone();
    const msg = g.event.rival
      ? g.event.own
        ? 'Race your best time to the checkered flags! Zoom!'
        : `Race ${g.event.rival}'s ghost to the checkered flags! Zoom!`
      : 'Race to the checkered flags! Set a time to beat!';
    game.callbacks.onTipMessage(msg);
    narrator.say(g.event.rival && !g.event.own ? `Ready, set, go! Race ${g.event.rival}!` : 'Ready, set, go!', true);
  } else if (g.event?.type === 'finish') {
    if (g.event.rival && !g.event.own) game.trip.ghostRival = g.event.rival;
    game.addMoment(g.event.won ? 'ghostWin' : 'ghostRace');
    const secs = Math.round(g.event.time);
    if (!g.event.rival) {
      game.rewardStars(5, 25);
      sound.playMissionComplete();
      game.callbacks.onTreasurePopup(`Your time: ${secs} seconds!`, 5, '⏱️');
      narrator.say(`${secs} seconds! Great swimming!`, true);
    } else if (g.event.won) {
      game.rewardStars(10, 50);
      sound.playMissionComplete();
      const title = g.event.own ? `New best time: ${secs} seconds!` : `You beat ${g.event.rival}'s ghost!`;
      game.callbacks.onTreasurePopup(title, 10, '🏆');
      narrator.say(cheer(g.event.own ? 'New best time' : `You beat ${g.event.rival}`), true);
      game.sparkles.burst(game.player.group.position, RAINBOW_COLORS, 50, 4.5, 1.5);
    } else {
      game.rewardStars(2, 10);
      const title = g.event.own ? `${secs} seconds! So close!` : `${g.event.rival}'s ghost won! Great try!`;
      game.callbacks.onTreasurePopup(title, 2, '👻');
      narrator.say(g.event.own ? 'So close! Try again next time!' : `${g.event.rival} won this time! Great try!`, true);
    }
  }
  game.emitMiniGame(r.progress || g.progress);

}

/** Hide-and-seek with Pip (Grand Lake free swim). */
export function startHideAndSeek(game: GameEngine) {
  if (!game.isFreeSwim || game.hideSeek.active) return;
  if (game.hideSeek.start(game.riverWorld, game.player.group.position)) {
    game.hideSeekInviteTimer = 0;
    game.callbacks.onTipMessage('Pip is hiding! Find him! Sniff shows the way.');
    sound.playMilestone();
    game.emitMiniGame(null);
  }

}

export function emitMiniGame(game: GameEngine, race: RaceProgress | null) {
  const info: MiniGameInfo = {
    canHideSeek: game.isFreeSwim && !game.inCave && !game.hideSeek.active,
    hideSeekActive: game.hideSeek.active,
    race: race
      ? {
          whiskers: Math.round(race.whiskers * 50) / 50,
          dolphin: Math.round(race.dolphin * 50) / 50,
          rivalIcon: race.rivalIcon,
          rivalLabel: race.rivalLabel,
        }
      : null,
    pearls: game.isFreeSwim && !game.inCave ? { found: game.dive.foundCount, total: game.dive.total } : null,
  };
  const key = JSON.stringify(info);
  if (key !== game.lastMiniKey) {
    game.lastMiniKey = key;
    game.callbacks.onMiniGameChange(info);
  }

}

export function handleLearning(game: GameEngine, ev: LearningEvent) {
  if (ev.type === 'prompt') {
    game.callbacks.onLearningPrompt(ev.prompt);
    sound.playBarbelSense();
    narrator.say(ev.say, true);
  } else if (ev.type === 'result') {
    if (ev.correct) {
      game.addMoment('learn');
      game.rewardStars(2, 10);
      sound.playMissionComplete();
      game.sparkles.burst(ev.at, CONFETTI, 30, 3.5, 1.4);
      game.callbacks.onTreasurePopup(ev.text, 2, '🎉');
    } else {
      game.callbacks.onTreasurePopup(ev.text, 0, '💛');
    }
    narrator.say(ev.say, true);
    game.callbacks.onLearningPrompt(null);
  } else {
    game.callbacks.onLearningPrompt(null);
  }

}

export function rewardStars(game: GameEngine, stars: number, points: number) {
  if (stars > 0) game.buddy.celebrate();
  game.counts.stars += stars;
  game.counts.totalPoints += points;
  game.saveLocalProgress();
  game.callbacks.onCountsChange({ ...game.counts });

}
