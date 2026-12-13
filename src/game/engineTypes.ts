// Types the game screens share with the engine.
import { RiverChapterInfo } from './worldGen';
import { DailyMissionsState } from './dailyMissions';
import { FriendKind } from './friends';
import { LearningPrompt } from './learning';
import { RaceProgress } from './minigames';

export type GameState = 'title' | 'playing' | 'paused' | 'victory';
export type PaceMode = 'epic' | 'cozy';

export interface TreasureCounts {
  totalPoints: number;
  stars: number;
  treasuresTotal: number;
  smoothStones: number;
  shimmeringScales: number;
  lostTrinkets: number;
  riverPearls: number;
  foodEaten: number;
}

export interface StreamDepthInfo {
  playerDepthMeters: number;
  bedDepthMeters: number;
  featureLabel: string;
}

export interface GameCallbacks {
  onTummyChange: (tummy: number) => void;
  onCountsChange: (counts: TreasureCounts) => void;
  onDistanceChange: (dist: number, totalDist: number, percent: number) => void;
  onStreamDepthChange: (info: StreamDepthInfo) => void;
  onChapterChange: (chapter: RiverChapterInfo) => void;
  onStateChange: (state: GameState) => void;
  onTimeChange: (seconds: number) => void;
  onTipMessage: (message: string) => void;
  onTreasurePopup: (label: string, points: number, icon: string) => void;
  onDailyMissionsChange: (missionsState: DailyMissionsState) => void;
  onSniffReadyChange: (ready: boolean) => void;
  onFriendsChange: (met: FriendKind[]) => void;
  /** An animal not met yet is close enough to sniff (or null when none is). */
  onNearbyFriendChange: (kind: FriendKind | null) => void;
  onMiniGameChange: (info: MiniGameInfo) => void;
  /** Whiskers swam into (true) or out of (false) his fish house. */
  onHouseChange: (open: boolean) => void;
  /** Inside the lake cave: crystals found so far (null when not in the cave). */
  onCaveChange: (info: { found: number; total: number } | null) => void;
  /** Something was found that unlocks a dress-up item (the Crystal Crown). */
  onUnlockItem: (id: string) => void;
  /** A learning question to show (null hides it). */
  onLearningPrompt: (prompt: LearningPrompt | null) => void;
}

export type Difficulty = 'gentle' | 'normal' | 'tricky';

export interface MiniGameInfo {
  /** Free swimming in the lake and no game running: offer hide-and-seek. */
  canHideSeek: boolean;
  hideSeekActive: boolean;
  /** Both racers' progress (0..1) while the dolphin race is on. */
  race: RaceProgress | null;
  /** Today's treasure dive in the Grand Lake (free swim only). */
  pearls: { found: number; total: number } | null;
}
