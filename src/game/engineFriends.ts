// Meeting friends for the sticker book, and daily mission rewards.
// Split out of engine.ts: each function is a GameEngine method, with `game` in place of `this`.
import { sound } from './audio';
import { FriendKind, findNearbyNewFriend, friendName, saveMetFriends } from './friends';
import { narrator } from './voice';
import { cheer } from './profile';
import { DailyMissionsState } from './dailyMissions';
import type { GameEngine } from './engine';

export function setNearbyFriend(game: GameEngine, kind: FriendKind | null) {
  if (kind === game.nearbyFriend) return;
  game.nearbyFriend = kind;
  game.callbacks.onNearbyFriendChange(kind);

}

export function meetFriend(game: GameEngine, kind: FriendKind, announce: boolean) {
  if (!game.trip.friends.includes(kind)) {
    game.trip.friends.push(kind);
    game.saveTripNow();
  }
  if (game.metFriends.has(kind)) return;
  game.metFriends.add(kind);
  saveMetFriends(game.metFriends);
  game.callbacks.onFriendsChange([...game.metFriends]);
  if (!announce) return;
  game.buddy.celebrate();
  const name = friendName(kind);
  game.counts.totalPoints += 20;
  game.saveLocalProgress();
  game.callbacks.onCountsChange({ ...game.counts });
  sound.playMissionComplete();
  game.callbacks.onTreasurePopup(`Hi, ${name}!`, 20, '👋');
  game.sparkles.burst(game.player.group.position, ['#ff8fc0', '#ffffff', '#ffd1e8'], 26, 3);
  narrator.say(`Hi, ${name}! You made a new friend!`, true);

}

/** Friends met on another device (from the cloud save). */
export function addFriends(game: GameEngine, kinds: FriendKind[]) {
  let changed = false;
  for (const k of kinds) {
    if (!game.metFriends.has(k)) {
      game.metFriends.add(k);
      changed = true;
    }
  }
  if (!changed) return;
  saveMetFriends(game.metFriends);
  game.callbacks.onFriendsChange([...game.metFriends]);

}

export function tryMeetNearbyFriend(game: GameEngine) {
  const kind = findNearbyNewFriend(
    game.riverWorld.friendSpots,
    game.metFriends,
    game.player.group.position
  );
  if (kind) {
    game.meetFriend(kind, true);
    game.setNearbyFriend(null);
  }

}

export function handleDailyMissionResult(game: GameEngine, res: {
    completedMissions: { title: string; rewardPoints: number; icon: string }[];
    allClearBonusAwarded: boolean;
    totalBonusPointsEarned: number;
    updatedState: DailyMissionsState;
  } | null) {

  if (!res) return;
  game.callbacks.onDailyMissionsChange(res.updatedState);

  if (res.totalBonusPointsEarned > 0) {
    game.counts.totalPoints += res.totalBonusPointsEarned;
    game.saveLocalProgress();
    game.callbacks.onCountsChange({ ...game.counts });
    sound.playMissionComplete();

    if (res.allClearBonusAwarded) {
      game.callbacks.onTreasurePopup('All missions done!', res.totalBonusPointsEarned, '🎁');
      narrator.say(cheer('You did all your missions'), true);
    } else if (res.completedMissions.length > 0) {
      const m = res.completedMissions[0];
      game.callbacks.onTreasurePopup('Mission done!', m.rewardPoints, m.icon);
      narrator.say(cheer('Mission done. Great job'), true);
    }
  }

}
