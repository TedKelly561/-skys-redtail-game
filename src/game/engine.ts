import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CatfishCharacter } from './catfishModel';
import { RiverWorld, CHAPTERS, getRiverPath, getRiverBedElevationAt, RiverChapterInfo } from './worldGen';
import { ItemManager } from './items';
import { sound } from './audio';
import { getGameTextures } from './textures';
import { RingManager } from './rings';
import { Forest } from './forest';
import { Sky } from './sky';
import { Sparkles } from './sparkles';
import { RainbowGoal } from './rainbow';
import { BadGuys } from './badGuys';
import { BushCats } from './cats';
import { FishHouse, HouseView } from './house';
import { BabyFish, BuddyLook } from './buddy';
import { LearningEvent, LearningMoments } from './learning';
import { debugFlag } from './debugFlags';
import { SeasonEffects, SeasonSetting, isHolidayTime, loadSeasonSetting, patchSeasonal, resolveSeason, saveSeasonSetting } from './seasons';
import { BubbleGeysers, Otter, TreasureDive, WaterfallSlide } from './lakeFun';
import { Fireflies } from './fireflies';
import { music } from './music';
import { DolphinRace, HideAndSeek, RaceProgress } from './minigames';
import { GhostRace } from './ghostRace';
import { LakeCave } from './cave';
import { MomentKind, Trip, loadTrip, newTrip, saveTrip, tripHasStory } from './storybook';
import { FIN_COLORS, Outfit, buildAccessory, loadCloset } from './closet';
import { WaterLook, addCaustics, createShorelineFoam, createWaterLook } from './water';
import { AdaptiveResolution, DistanceStreamer, downgradePhysicalMaterials } from './perf';
import { ChestManager } from './chests';
import { HolidaySurprise } from './holiday';
import { FriendKind, loadMetFriends, renderFriendStickers } from './friends';
import { narrator } from './voice';
import { cheer, getPlayerName } from './profile';
import { DailyMissionsManager, DailyMissionsState } from './dailyMissions';
import { CONFETTI, CAVE_SNIFF_COLORS, TRICKY_SWIM, scaleSpeeds, DIFFICULTY, TRIP_KEEP_MS } from './engineShared';
import type { GameState, PaceMode, TreasureCounts, GameCallbacks, Difficulty } from './engineTypes';
import * as caveMode from './engineCave';
import * as friendsMode from './engineFriends';
import * as lakeMode from './engineLake';
import * as riverMode from './engineRiver';
import * as riverEvents from './engineRiverEvents';

// The game screens import these types from here.
export type { GameState, PaceMode, TreasureCounts, StreamDepthInfo, GameCallbacks, Difficulty, MiniGameInfo } from './engineTypes';

const PLACE_KEY = 'whiskers_last_place';
const SHADOWS_OFF_KEY = 'whiskers_shadows_off';
const LAKE_KEY = 'whiskers_lake_unlocked';

/**
 * The game: owns the scene, runs the frame loop and switches between the river, lake, house
 * and cave. Most of the per-mode work lives in the engine*.ts helper files, which take the
 * engine as `game`. Members without `public` are shared with those files only; the screens
 * should stick to the `public` ones.
 */
export class GameEngine {
  container: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Timer;
  isSoftwareGl: boolean = false;
  frameId: number = 0;
  isRunning: boolean = false;

  dirLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;

  player: CatfishCharacter;
  riverWorld: RiverWorld;
  itemManager: ItemManager;
  ringManager: RingManager;
  chestManager: ChestManager;
  holiday: HolidaySurprise;
  forest: Forest;
  sky: Sky;
  sparkles: Sparkles;
  rainbow: RainbowGoal;
  badGuys: BadGuys;
  cats: BushCats;
  buddy: BabyFish;
  learning: LearningMoments;
  seasonFx: SeasonEffects;
  public seasonSetting: SeasonSetting = 'auto';
  buddyName = '';
  house: FishHouse;
  geysers: BubbleGeysers;
  dive: TreasureDive;
  otter: Otter;
  falls: WaterfallSlide;
  /** Inside the fish house (and which part of the room we're looking at), or null. */
  public houseView: HouseView | null = null;
  /** A soft dark patch under Whiskers for when real shadows are off (slower computers). */
  blobShadow!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  houseTime = 0;
  houseCooldown = 0;
  houseLook = new THREE.Vector3();
  stickerCache: Partial<Record<FriendKind, string>> | null = null;
  stickerCacheCount = -1;
  diveHintCooldown = 0;
  isJumping = false;
  jumpVel = 0;
  rideTangent = new THREE.Vector3();
  lastBadGuyTip: number = -999;
  /** Dress-up shop is open: the title camera moves in close on Whiskers. */
  public showcase: boolean = false;
  /** Evening mode: sunset sky, stars, moon and fireflies over the whole river. */
  public night: boolean = false;
  fireflies!: Fireflies;
  race!: DolphinRace;
  ghostRace!: GhostRace;
  cave!: LakeCave;
  public inCave = false;
  caveCooldown = 0;
  caveTipShown = false;
  /** This swim, written down for the storybook. */
  trip: Trip = loadTrip() || newTrip(0, 0);
  tripSaveTimer = 0;
  hideSeek = new HideAndSeek();
  hideSeekInviteTimer = 0;
  lastMiniKey = '';
  placeSaveTimer = 3;
  rainbowPartyTimer: number = 0;
  fireworkTimer: number = 0;
  victoryTime: number = 0;
  victoryOrbit: number = 0;
  confettiTimer: number = 0;
  waterLook: WaterLook;
  streamer: DistanceStreamer;
  adaptiveResolution: AdaptiveResolution;
  public metFriends: Set<FriendKind> = loadMetFriends();
  nearbyFriend: FriendKind | null = null;
  friendScanTimer: number = 0;
  lastFriendHintTime: number = -999;
  swimSeconds: number = 0;
  friendIntroShown: boolean = false;
  public dailyMissionsManager: DailyMissionsManager;

  public playerDistance: number = 0;
  public totalJourneyDistance: number = 2650;
  public playerLateral: number = 0;
  public playerDepth: number = -2.0;
  lateralVelocity: number = 0;
  depthVelocity: number = 0;
  public forwardSpeed: number = 0;
  currentBoostBonus: number = 0;

  public tummy: number = 95;
  public counts: TreasureCounts = {
    totalPoints: 0,
    stars: 0,
    treasuresTotal: 0,
    smoothStones: 0,
    shimmeringScales: 0,
    lostTrinkets: 0,
    riverPearls: 0,
    foodEaten: 0,
  };

  public currentChapterIndex: number = 0;
  public highestChapterReached: number = 1;
  public furthestDistanceReached: number = 0;
  public gameState: GameState = 'title';
  public paceMode: PaceMode = 'cozy';
  public elapsedSeconds: number = 0;
  /** After reaching the Grand Lake, the player can keep swimming around with the family. */
  public isFreeSwim: boolean = false;

  public inputs = {
    steerLeft: false,
    steerRight: false,
    diveDown: false,
    riseUp: false,
    boost: false,
    sonarPulse: false,
  };

  public touchSteerX: number = 0;
  public touchSteerY: number = 0;
  dragPointerId: number | null = null;
  pointerStartX: number = 0;
  pointerStartY: number = 0;

  readonly SPEEDS = {
    epic: { base: 2.1, max: 3.1, boost: 4.5, hungry: 1.25 },
    cozy: { base: 4.4, max: 5.8, boost: 7.6, hungry: 2.8 },
  };
  /** Tricky swims faster (everything that chases or races scales with it, so it stays fair). */
  readonly SPEEDS_TRICKY = {
    epic: scaleSpeeds(this.SPEEDS.epic, TRICKY_SWIM),
    cozy: scaleSpeeds(this.SPEEDS.cozy, TRICKY_SWIM),
  };

  currentSpeeds() {
    return (this.difficulty === 'tricky' ? this.SPEEDS_TRICKY : this.SPEEDS)[this.paceMode];
  }

  callbacks: GameCallbacks;
  lastTummyRumbleTime: number = 0;
  lastCurrentWhooshTime: number = 0;

  // Sniff: Whiskers' barbels pull nearby snacks and treasures in from far away for a moment.
  readonly LAKE_FAR_EDGE = 3000;
  readonly LAKE_NEAR_EDGE = 2370;
  freeHeading: number = Math.PI;
  // Bump: a short knockback (world-space velocity) after hitting a log, caiman or piranhas.
  bumpVelX: number = 0;
  bumpVelZ: number = 0;
  bumpCooldown: number = 0;
  turnVelocity: number = 0;
  readonly SNIFF_DURATION = 3;
  readonly SNIFF_COOLDOWN = 6;
  sniffActiveTimer: number = 0;
  sniffCooldownTimer: number = 0;

  constructor(container: HTMLElement, callbacks: GameCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.clock = new THREE.Timer(); // THREE.Clock is deprecated in r187

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = this.shadowsWanted();
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(CHAPTERS[0].fogColor);
    this.scene.fog = new THREE.FogExp2(CHAPTERS[0].fogColor, 0.008);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    // The white studio environment is only meant for soft reflections. At full strength it
    // flooded every surface with white and washed out the colors, so keep it subtle and let
    // the sun and sky lights do the work.
    this.scene.environmentIntensity = 0.3;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(
      58,
      container.clientWidth / container.clientHeight,
      0.2,
      210
    );
    this.fitCameraToAspect();

    this.hemiLight = new THREE.HemisphereLight(0xf0fcff, 0x5c8065, 1.7);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff9e6, 2.2);
    this.dirLight.position.set(25, 48, 15);
    this.dirLight.castShadow = this.renderer.shadowMap.enabled;
    this.dirLight.shadow.mapSize.width = 1024;
    this.dirLight.shadow.mapSize.height = 1024;
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 120;
    const d = 32;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.scene.add(this.dirLight);

    this.player = new CatfishCharacter();
    this.scene.add(this.player.group);
    this.blobShadow = this.makeBlobShadow();
    this.buddy = new BabyFish(this.scene);
    this.learning = new LearningMoments(this.scene);
    this.buddy.group.visible = false;

    this.riverWorld = new RiverWorld(this.scene);
    this.itemManager = new ItemManager(this.scene);
    this.ringManager = new RingManager(this.scene);
    this.chestManager = new ChestManager(this.scene);
    this.holiday = new HolidaySurprise(this.scene);
    this.forest = new Forest(this.scene);
    this.sky = new Sky(this.scene, new THREE.Vector3(25, 48, 15));
    this.sparkles = new Sparkles(this.scene);
    this.rainbow = new RainbowGoal(this.scene);
    this.badGuys = new BadGuys(this.scene);
    this.cats = new BushCats(this.scene);
    this.house = new FishHouse(this.scene);
    this.cave = new LakeCave(this.scene);
    this.riverWorld.friendSpots.push(...this.cave.friendSpots);
    this.geysers = new BubbleGeysers(this.scene);
    this.dive = new TreasureDive(this.scene);
    this.otter = new Otter(this.scene);
    this.falls = new WaterfallSlide(this.scene);
    this.riverWorld.friendSpots.push({ kind: 'otter', object: this.otter.body });
    this.fireflies = new Fireflies(this.scene);
    this.race = new DolphinRace(this.scene, this.riverWorld.dolphins[0]);
    this.ghostRace = new GhostRace(this.scene);
    try {
      this.night = localStorage.getItem('whiskers_night') === 'true';
    } catch {
      // ignore
    }
    this.sky.setColors(CHAPTERS[0].fogColor);

    // Realistic water surface, caustic light on the riverbed and shoreline foam.
    this.waterLook = createWaterLook();
    const oldWaterMat = this.riverWorld.waterMesh.material as THREE.Material;
    this.riverWorld.waterMesh.material = this.waterLook.material;
    this.riverWorld.waterMesh.renderOrder = 1;
    oldWaterMat.dispose();
    addCaustics(this.riverWorld.riverBedMaterial, this.waterLook.uniforms.uTime);
    this.waterLook.uniforms.uSkyHorizon.value.set(CHAPTERS[0].fogColor);
    this.waterLook.uniforms.uSkyZenith.value.copy(this.sky.zenithColor);
    this.scene.add(createShorelineFoam(this.waterLook.uniforms.uTime));

    // Speed: cheaper materials everywhere except the water, and only the nearby river kept in
    // the scene (radius in meters around Whiskers).
    downgradePhysicalMaterials(this.scene, new Set([this.riverWorld.waterMesh.material as THREE.Material]));
    this.streamer = new DistanceStreamer();
    this.streamer.addChildrenOf(this.forest.group, 190);
    this.streamer.addChildrenOf(this.riverWorld.lilyPadsGroup, 160);
    this.streamer.addChildrenOf(this.riverWorld.hollowLogsGroup, 160);
    this.streamer.addChildrenOf(this.riverWorld.currentsGroup, 140);
    this.streamer.addChildrenOf(this.riverWorld.animalsGroup, 125);
    this.streamer.addChildrenOf(this.riverWorld.grandLakeCelebrationGroup, 230);
    this.streamer.addChildrenOf(this.itemManager.itemGroup, 85);
    this.streamer.addChildrenOf(this.ringManager.group, 140);
    this.streamer.addChildrenOf(this.chestManager.group, 170);
    this.streamer.addChildrenOf(this.holiday.presentGroup, 150);
    this.streamer.addChildrenOf(this.holiday.snowmanGroup, 170);
    this.streamer.addChildrenOf(this.badGuys.caimanGroup, 140);
    this.streamer.addChildrenOf(this.badGuys.piranhaGroup, 140);
    this.streamer.addChildrenOf(this.cats.group, 140);
    this.streamer.addChildrenOf(this.house.group, 260);
    this.streamer.add(this.cave.entrance, this.scene, 220);
    this.streamer.addChildrenOf(this.geysers.group, 200);
    this.streamer.addChildrenOf(this.dive.group, 170);
    this.streamer.add(this.otter.group, this.scene, 200);
    this.streamer.add(this.falls.group, this.scene, 240);
    this.streamer.addChildrenOf(this.race.group, 170);
    this.streamer.addChildrenOf(this.ghostRace.group, 170);
    this.applyOutfit(loadCloset().outfit);
    this.applyChapterLook(CHAPTERS[0], 0);
    this.setDifficulty(GameEngine.loadDifficulty());
    // Seasons: trees, grass and banks change color; leaves or snow fall.
    if (!debugFlag('noseason')) patchSeasonal(this.forest.leafMaterial, 'leaf');
    if (!debugFlag('noseason')) patchSeasonal(this.forest.solidMaterial, 'leaf'); // round tree crowns are solid blobs; trunks and rocks aren't green so they stay put
    if (!debugFlag('noseason')) {
      patchSeasonal(this.riverWorld.bankGrassInstancedMesh.material as THREE.Material, 'grass');
      patchSeasonal(this.riverWorld.riverBedMaterial, 'ground');
    }
    this.seasonFx = new SeasonEffects(this.scene);
    this.setSeasonSetting(loadSeasonSetting(), false);
    this.adaptiveResolution = new AdaptiveResolution(
      this.renderer,
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );

    // Keep the riverbed crisp when viewed at a low angle.
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const textures = getGameTextures();
    [textures.riverbedAlbedo, textures.riverbedBump].forEach((t) => {
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
    });
    this.dailyMissionsManager = new DailyMissionsManager();

    this.loadLocalProgress();
    this.callbacks.onDailyMissionsChange(this.dailyMissionsManager.getState());
    this.callbacks.onFriendsChange([...this.metFriends]);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', this.onResize);

    this.isRunning = true;
    this.startLoop();
  }

  onPointerDown = (e: PointerEvent) => {
    if (this.gameState !== 'playing' || this.dragPointerId !== null) return;
    this.dragPointerId = e.pointerId;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
  };

  // Only the finger that started the drag steers, so holding Boost with another finger
  // doesn't yank Whiskers sideways.
  onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dragPointerId || this.gameState !== 'playing') return;
    const dx = (e.clientX - this.pointerStartX) / 90;
    const dy = -(e.clientY - this.pointerStartY) / 90;
    this.touchSteerX = THREE.MathUtils.clamp(dx, -1, 1);
    this.touchSteerY = THREE.MathUtils.clamp(dy, -1, 1);
  };

  onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.dragPointerId) {
      this.dragPointerId = null;
      this.touchSteerX = 0;
      this.touchSteerY = 0;
    }
  };

  onResize = () => {
    if (!this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / height;
    this.fitCameraToAspect();
    this.renderer.setSize(width, height);
  };

  /**
   * On tall phone/tablet screens a fixed vertical field of view leaves a very narrow
   * slice of river visible. Widen it so roughly the same amount of river shows side to side.
   */
  fitCameraToAspect() {
    const baseFov = 58;
    const targetHorizontalFov = THREE.MathUtils.degToRad(48);
    const neededFov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(targetHorizontalFov / 2) / this.camera.aspect)
    );
    this.camera.fov = THREE.MathUtils.clamp(neededFov, baseFov, 80);
    this.camera.updateProjectionMatrix();
  }

  loadLocalProgress() {
    try {
      const savedPace = localStorage.getItem('whiskers_pace_mode');
      if (savedPace === 'cozy' || savedPace === 'epic') {
        this.paceMode = savedPace;
      }
      const savedCounts = localStorage.getItem('whiskers_treasure_counts');
      if (savedCounts) {
        const parsed = JSON.parse(savedCounts);
        this.counts = {
          totalPoints: Number(parsed.totalPoints) || 0,
          stars: Number(parsed.stars) || 0,
          treasuresTotal: Number(parsed.treasuresTotal) || 0,
          smoothStones: Number(parsed.smoothStones) || 0,
          shimmeringScales: Number(parsed.shimmeringScales) || 0,
          lostTrinkets: Number(parsed.lostTrinkets) || 0,
          riverPearls: Number(parsed.riverPearls) || 0,
          foodEaten: Number(parsed.foodEaten) || 0,
        };
        this.callbacks.onCountsChange({ ...this.counts });
      }
    } catch {
      // ignore
    }
  }

  saveLocalProgress() {
    try {
      localStorage.setItem('whiskers_treasure_counts', JSON.stringify(this.counts));
    } catch {
      // ignore
    }
  }

  public applyCloudProgress(cloud: {
    totalPoints: number;
    starsCollected: number;
    treasuresCollected: number;
    foodEaten: number;
    furthestDistance: number;
    highestChapter: number;
    smoothStones: number;
    lostTrinkets: number;
    shimmeringScales: number;
    riverPearls: number;
  }) {
    // Stars from another device weren't found on this trip: move the storybook's starting
    // count up by the same amount, so the book doesn't say "found 200 stars".
    const moreStars = Math.max(0, cloud.starsCollected - this.counts.stars);
    const moreTreasures = Math.max(0, cloud.treasuresCollected - this.counts.treasuresTotal);
    if (moreStars > 0 || moreTreasures > 0) {
      this.trip.startStars += moreStars;
      this.trip.startTreasures += moreTreasures;
      // The saved copy too (the one Continue and the title's Storybook read).
      const saved = loadTrip();
      if (saved && saved.startedAt === this.trip.startedAt) {
        saved.startStars += moreStars;
        saved.startTreasures += moreTreasures;
        saved.stars += moreStars;
        saved.treasures += moreTreasures;
        saveTrip(saved);
      }
    }
    this.counts = {
      totalPoints: Math.max(this.counts.totalPoints, cloud.totalPoints),
      stars: Math.max(this.counts.stars, cloud.starsCollected),
      treasuresTotal: Math.max(this.counts.treasuresTotal, cloud.treasuresCollected),
      smoothStones: Math.max(this.counts.smoothStones, cloud.smoothStones),
      shimmeringScales: Math.max(this.counts.shimmeringScales, cloud.shimmeringScales),
      lostTrinkets: Math.max(this.counts.lostTrinkets, cloud.lostTrinkets),
      riverPearls: Math.max(this.counts.riverPearls, cloud.riverPearls),
      foodEaten: Math.max(this.counts.foodEaten, cloud.foodEaten),
    };
    this.furthestDistanceReached = Math.max(this.furthestDistanceReached, cloud.furthestDistance);
    this.highestChapterReached = Math.max(this.highestChapterReached, cloud.highestChapter);
    this.saveLocalProgress();
    this.callbacks.onCountsChange({ ...this.counts });
  }

  public setPaceMode(mode: PaceMode) {
    this.paceMode = mode;
    try {
      localStorage.setItem('whiskers_pace_mode', mode);
    } catch {
      // ignore
    }
  }

  /** Grown-ups setting for how tricky the caimans and piranhas are. */
  public difficulty: Difficulty = 'normal';

  public setDifficulty(level: Difficulty) {
    this.difficulty = level;
    const t = DIFFICULTY[level];
    this.badGuys.tuning = { wake: t.wake, zoomWake: t.zoomWake, lunge: t.lunge, stalk: t.stalk, notice: t.notice, chaseTime: t.chaseTime };
    this.badGuys.setExtras(t.extras);
    this.cats.tuning = t.cat;
    this.cats.setExtras(t.extras);
    try {
      localStorage.setItem('whiskers_difficulty', level);
    } catch {
      // ignore
    }
  }

  /** Where Whiskers was in the river last time (for Continue), or null. */
  public static loadDifficulty(): Difficulty {
    try {
      const saved = localStorage.getItem('whiskers_difficulty');
      if (saved === 'gentle' || saved === 'tricky') return saved;
    } catch {
      // ignore
    }
    return 'normal';
  }

  public static loadSavedPlace(): number | null {
    try {
      const d = Number(localStorage.getItem(PLACE_KEY));
      return Number.isFinite(d) && d > 60 && d < 2400 ? d : null;
    } catch {
      return null;
    }
  }

  savePlace(distance: number | null) {
    try {
      if (distance === null) localStorage.removeItem(PLACE_KEY);
      else localStorage.setItem(PLACE_KEY, String(Math.round(distance)));
    } catch {
      // ignore
    }
  }

  /** Continue from the saved place in the river (a little before it, for a gentle restart). */
  /** True once Whiskers has reached the Grand Lake on this device. */
  public static isLakeUnlocked(): boolean {
    try {
      return localStorage.getItem(LAKE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  /** Title shortcut: go straight to free swimming in the Grand Lake with the family. */
  public startLakeSwim() {
    // Lake play adds to the last story (if it's recent) instead of starting an empty one, so
    // the river story isn't lost. With no recent story, it's a lake visit of its own.
    const last = loadTrip();
    this.startGame(CHAPTERS.length - 1);
    if (last && tripHasStory(last) && Date.now() - last.startedAt < TRIP_KEEP_MS) {
      this.trip = last;
    } else {
      this.trip.atLake = true;
    }
    this.saveTripNow();
    this.playerDistance = 2470;
    this.playerLateral = 0;
    this.playerDepth = -1.6;
    this.updateChapter(true);
    const { position, tangent } = getRiverPath(this.playerDistance);
    const heading = Math.atan2(tangent.x, tangent.z);
    this.player.group.position.set(position.x, this.playerDepth, position.z);
    this.player.group.rotation.set(0, heading, 0);
    this.camera.position.set(position.x - tangent.x * 6.2, 1.5, position.z - tangent.z * 6.2);
    this.meetFriend('family', false);
    this.riverWorld.setFamilyFollow(this.player.group.position);
    this.rainbow.setVisible(true);
    this.gameState = 'victory'; // free swim starts from the finale
    this.startFreeSwim();
    narrator.say('Welcome back to the Grand Lake!', true);
  }

  public continueGame() {
    const saved = GameEngine.loadSavedPlace();
    // Continuing the same journey: keep writing the same story.
    const story = loadTrip();
    this.startGame(0);
    const resumed = !!story && !story.reachedLake && !story.atLake && Date.now() - story.startedAt < TRIP_KEEP_MS;
    if (resumed) {
      this.trip = story;
      this.saveTripNow();
    }
    if (saved !== null) {
      this.playerDistance = Math.max(15, saved - 10);
      if (!resumed) this.trip.startDistance = this.playerDistance;
      this.updateChapter(true);
      this.callbacks.onTipMessage('Welcome back! Keep swimming to the Grand Lake!');
    }
  }

  public startGame(startAtChapterIndex: number = 0) {
    this.trip = newTrip(this.counts.stars, this.counts.treasuresTotal);
    this.saveTripNow();
    if (this.inCave) this.leaveCave(false);
    this.isFreeSwim = false;
    this.riverWorld.setFamilyFollow(null);
    this.player.setRainbow(false);
    this.rainbow.reset();
    this.badGuys.reset();
    this.cats.reset();
    this.houseView = null;
    this.isJumping = false;
    this.jumpVel = 0;
    this.falls.cancel();
    this.learning.reset();
    this.callbacks.onLearningPrompt(null);
    this.race.reset();
    this.ghostRace.reset();
    this.hideSeek.stop(this.riverWorld);
    this.hideSeekInviteTimer = 0;
    this.emitMiniGame(null);
    this.rainbowPartyTimer = 0;
    this.gameState = 'playing';
    this.callbacks.onStateChange('playing');
    sound.startRiverAmbience();
    music.start(Math.max(0, Math.min(CHAPTERS.length - 1, startAtChapterIndex)), this.night);

    if (startAtChapterIndex > 0 && startAtChapterIndex < CHAPTERS.length) {
      this.playerDistance = CHAPTERS[startAtChapterIndex].startDist + 15;
    } else {
      this.playerDistance = 15;
    }
    this.trip.startDistance = this.playerDistance;

    this.playerLateral = 0;
    this.playerDepth = -2.0;
    this.lateralVelocity = 0;
    this.depthVelocity = 0;
    this.tummy = 95;
    this.callbacks.onTummyChange(this.tummy);
    this.updateChapter(true);

    this.sniffActiveTimer = 0;
    this.sniffCooldownTimer = 0;
    this.callbacks.onSniffReadyChange(true);
    this.setNearbyFriend(null);
    this.swimSeconds = 0;
    this.friendIntroShown = false;
    // Every swim starts with a fresh river: snacks, treasures, rings and chests.
    this.itemManager.resetItems();
    this.ringManager.reset();
    this.chestManager.reset();
    this.holiday.reset();
    const name = getPlayerName();
    const buddy = this.buddyName ? ` ${this.buddyName} is coming too!` : '';
    this.callbacks.onTipMessage(
      name ? `Let's go, ${name}!${buddy || ' Swim to the Grand Lake!'}` : `Swim down the river to the Grand Lake!${buddy}`
    );
  }

  public pauseGame() {
    if (this.gameState === 'playing') {
      this.gameState = 'paused';
      this.callbacks.onStateChange('paused');
    }
  }

  public resumeGame() {
    if (this.gameState === 'paused') {
      this.gameState = 'playing';
      this.callbacks.onStateChange('playing');
      sound.startRiverAmbience();
    }
  }

  public restartJourney() {
    this.playerDistance = 15;
    this.playerLateral = 0;
    this.playerDepth = -2.0;
    this.lateralVelocity = 0;
    this.depthVelocity = 0;
    this.tummy = 95;
    this.elapsedSeconds = 0;
    this.startGame(0);
  }

  public startFreeSwim() {
    if (this.gameState !== 'victory') return;
    this.learning.clear();
    this.callbacks.onLearningPrompt(null);
    this.isFreeSwim = true;
    this.freeHeading = this.player.group.rotation.y;
    this.turnVelocity = 0;
    this.gameState = 'playing';
    this.callbacks.onStateChange('playing');
    this.callbacks.onTipMessage('Swim anywhere! Find your fish house, bubble jumps and hidden pearls.');
    this.hideSeekInviteTimer = 7;
    this.emitMiniGame(null);
  }

  public triggerSonarPulse() {
    if (this.gameState !== 'playing') return;
    this.tryMeetNearbyFriend();
    if (this.inCave) {
      // In the cave, Sniff finds crystals (Pip and the pearls are out in the lake).
      if (this.cave.showDirection(this.player.group.position, (at) => this.sparkles.burst(at, CAVE_SNIFF_COLORS, 3, 0.35, 0.2))) {
        narrator.say('A crystal is that way!', true);
      }
    } else if (this.hideSeek.active) {
      this.hideSeek.showDirection(this.player.group.position, this.sparkles);
      narrator.say('Pip is that way!', true);
    } else if (this.isFreeSwim && this.dive.foundCount < this.dive.total) {
      this.dive.showDirection(this.player.group.position, this.sparkles);
    }
    if (this.sniffCooldownTimer > 0) return;
    this.sniffActiveTimer = this.SNIFF_DURATION;
    this.sniffCooldownTimer = this.SNIFF_COOLDOWN;
    this.callbacks.onSniffReadyChange(false);
    this.player.pulseBarbelSonar();
    sound.playBarbelSense();
    const res = this.dailyMissionsManager.recordEvent(['use_sonar'], 1);
    this.handleDailyMissionResult(res);
  }

  /** Dress Whiskers in the hat, glasses and fin color from the closet. */
  public applyOutfit(outfit: Outfit) {
    this.player.setAccessory('hat', outfit.hat ? buildAccessory(outfit.hat) : null);
    this.player.setAccessory('glasses', outfit.glasses ? buildAccessory(outfit.glasses) : null);
    this.player.setFinColor(
      outfit.color === 'rainbow-fins' ? 'rainbow' : outfit.color ? FIN_COLORS[outfit.color] ?? null : null
    );
  }

  /** Pictures of each friend drawn from their in-game models, for the sticker book. */
  public drawFriendStickers(size?: number) {
    return renderFriendStickers([
      ...this.riverWorld.friendSpots,
      { kind: 'rainbow', object: this.rainbow.pearl },
    ], size);
  }

  setNearbyFriend(kind: FriendKind | null) {
    return friendsMode.setNearbyFriend(this, kind);
  }

  meetFriend(kind: FriendKind, announce: boolean) {
    return friendsMode.meetFriend(this, kind, announce);
  }

  /** Friends met on another device (from the cloud save). */
  public addFriends(kinds: FriendKind[]) {
    return friendsMode.addFriends(this, kinds);
  }

  tryMeetNearbyFriend() {
    return friendsMode.tryMeetNearbyFriend(this);
  }

  public startNextDailyMissionBonusSet() {
    const nextState = this.dailyMissionsManager.startNextBonusSet();
    this.callbacks.onDailyMissionsChange(nextState);
    this.callbacks.onTipMessage('3 new missions!');
  }

  handleDailyMissionResult(res: {
    completedMissions: { title: string; rewardPoints: number; icon: string }[];
    allClearBonusAwarded: boolean;
    totalBonusPointsEarned: number;
    updatedState: DailyMissionsState;
  } | null) {
    return friendsMode.handleDailyMissionResult(this, res);
  }

  startLoop() {
    let lastStamp = -1;
    let smoothDt = 1 / 60;
    const tick = (stamp?: number) => {
      if (!this.isRunning) return;

      // Frame time from the browser's own frame clock (steadier than reading the time inside
      // the frame), smoothed a little so a slightly late frame doesn't make the river jump.
      // On slower or battery-saving laptops (30 frames a second) this keeps the glide even.
      this.clock.update(stamp); // keeps the title screen's gentle bob in step
      let rawDt: number;
      if (typeof stamp === 'number' && lastStamp >= 0) {
        rawDt = Math.max(0, (stamp - lastStamp) / 1000);
      } else {
        rawDt = this.clock.getDelta();
      }
      if (typeof stamp === 'number') lastStamp = stamp;
      if (rawDt > 0.25) smoothDt = 1 / 60; // back from a pause or another tab: start fresh
      else smoothDt += (rawDt - smoothDt) * 0.2;
      const dt = Math.min(rawDt > 0.25 ? rawDt : smoothDt, 0.05);

      if (this.gameState === 'playing') {
        this.trip.seconds += dt;
        this.trip.distance = Math.max(this.trip.distance, this.isFreeSwim ? 0 : this.playerDistance);
        this.tripSaveTimer += dt;
        if (this.tripSaveTimer > 5) this.saveTripNow();
        this.elapsedSeconds += dt;
        this.callbacks.onTimeChange(Math.floor(this.elapsedSeconds));
        this.updateGame(dt);
      } else if (this.gameState === 'title') {
        this.updateTitleMode(dt);
      } else if (this.gameState === 'victory') {
        this.updateVictoryMode(dt);
      }

      this.forest.update(dt);
      if (!debugFlag('nolakefx') || this.isFreeSwim) this.updateLakeWorld(dt);
      if (this.buddy.group.visible) this.buddy.update(dt, this.player.group);
      this.seasonFx.update(dt, this.camera.position);
      this.waterLook.uniforms.uTime.value += dt;
      this.streamer.update(dt, this.player.group.position);
      this.watchShadowCost(rawDt);
      this.updateBlobShadow();
      if (!debugFlag('fixedres')) this.adaptiveResolution.update(rawDt);
      this.recordFrame(rawDt);
      this.sky.update(dt, this.camera.position);
      this.rainbow.update(dt);
      this.fireflies.update(
        dt,
        this.player.group.position,
        this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)))
      );
      this.updateRainbowParty(dt);
      this.sparkles.update(
        dt,
        this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)))
      );
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        window.setTimeout(() => {
          this.frameId = requestAnimationFrame(tick);
        }, 30);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  /** Free swimming in the Grand Lake: Whiskers keeps cruising and turns to go anywhere. */
  updateLakeSwim(dt: number, steerX: number, diveY: number, isBoosting: boolean) {
    return lakeMode.updateLakeSwim(this, dt, steerX, diveY, isBoosting);
  }

  // ------------------------------------------------------------------ Lake cave
  enterCave() {
    return caveMode.enterCave(this);
  }

  /** Back to the Grand Lake (or quietly, when the whole game restarts). */
  public leaveCave(toLake = true) {
    return caveMode.leaveCave(this, toLake);
  }

  /** Dark and blue inside; brighter with every crystal found. */
  applyCaveLook() {
    return caveMode.applyCaveLook(this);
  }

  updateCaveSwim(dt: number, steerX: number, diveY: number, isBoosting: boolean) {
    return caveMode.updateCaveSwim(this, dt, steerX, diveY, isBoosting);
  }

  updateVictoryMode(dt: number) {
    return riverMode.updateVictoryMode(this, dt);
  }

  updateTitleMode(dt: number) {
    return riverMode.updateTitleMode(this, dt);
  }

  updateGame(dt: number) {
    return riverMode.updateGame(this, dt);
  }

  /**
   * Cartoon bump: Whiskers bounces back from `from` (and a little backward from where he was
   * swimming), with a boing, a wobble and dizzy stars. `slideDir` adds a sideways push, used to
   * slide him toward the nearer end of a log so he doesn't get stuck against it.
   */
  bump(from: THREE.Vector3, slideX = 0, slideZ = 0, rise = 0) {
    return riverMode.bump(this, from, slideX, slideZ, rise);
  }

  /** Solid logs lie across the river: bump off them instead of swimming through. */
  checkLogBumps() {
    return riverMode.checkLogBumps(this);
  }

  /** Hide-and-seek with Pip (Grand Lake free swim). */
  public startHideAndSeek() {
    return riverEvents.startHideAndSeek(this);
  }

  emitMiniGame(race: RaceProgress | null) {
    return riverEvents.emitMiniGame(this, race);
  }

  // ------------------------------------------------------------ Grand Lake: house & fun

  /** Decorations Whiskers owns (from the grown-up-free star shop in the house). */
  public setHouseDecor(owned: string[]) {
    this.house.setOwned(owned);
  }

  enterHouse() {
    return lakeMode.enterHouse(this);
  }

  public setHouseView(view: HouseView) {
    if (this.houseView) this.houseView = view;
  }

  public exitHouse() {
    return lakeMode.exitHouse(this);
  }

  updateHouse(dt: number) {
    return lakeMode.updateHouse(this, dt);
  }

  startJump() {
    return lakeMode.startJump(this);
  }

  updateFallsRide(dt: number) {
    return lakeMode.updateFallsRide(this, dt);
  }

  /** Lake things animate every frame; games only run while free swimming. */
  updateLakeWorld(dt: number) {
    return lakeMode.updateLakeWorld(this, dt);
  }

  /**
   * Photo mode: a "selfie" of Whiskers (and his buddy) from the front, or the room view inside
   * the fish house. The on-screen buttons are not part of the 3D view, so they never show up.
   */
  public takePhoto(): string | null {
    const cam = this.camera;
    const savedPos = cam.position.clone();
    const savedQuat = cam.quaternion.clone();
    let unpose: (() => void) | null = null;
    try {
      if (!this.houseView) {
        const p = this.player.group.position;
        const h = this.player.group.rotation.y;
        cam.position.set(p.x + Math.sin(h) * 3.1 + Math.cos(h) * 0.9, p.y + 0.75, p.z + Math.cos(h) * 3.1 - Math.sin(h) * 0.9);
        cam.lookAt(p.x - Math.cos(h) * 0.35, p.y + 0.25, p.z + Math.sin(h) * 0.35);
        if (this.buddy.group.visible) unpose = this.buddy.poseForPhoto(this.player.group, cam.position);
      }
      this.renderer.render(this.scene, cam);
      return this.renderer.domElement.toDataURL('image/jpeg', 0.92);
    } catch (err) {
      console.warn('Could not take a photo:', err);
      return null;
    } finally {
      unpose?.();
      cam.position.copy(savedPos);
      cam.quaternion.copy(savedQuat);
      sound.playShutter();
      this.buddy.celebrate();
    }
  }

  // ------------------------------------------------------------ Troubleshooting readout (?debug)
  frameTimes: number[] = [];
  lastPixelRatio = 0;
  pixelRatioChanges = 0;

  makeBlobShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1.3, 3.0);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: '#0b2a33',
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    return mesh;
  }

  updateBlobShadow() {
    const blob = this.blobShadow;
    const show =
      !this.dirLight.castShadow && this.gameState === 'playing' && !this.houseView && !this.inCave && this.player.group.visible;
    blob.visible = show;
    if (!show) return;
    const p = this.player.group.position;
    const bed = getRiverBedElevationAt(this.playerDistance, this.playerLateral);
    const height = Math.max(0, p.y - bed);
    blob.position.set(p.x, bed + 0.04, p.z);
    blob.rotation.y = this.player.group.rotation.y;
    blob.scale.setScalar(1 + height * 0.06);
    blob.material.opacity = 0.5 * THREE.MathUtils.clamp(1 - height / 7, 0.2, 1);
  }

  /** Shadows are the costliest effect on some laptops; this device turned them off before. */
  shadowsWanted() {
    const force = debugFlag('shadows');
    try {
      if (force) localStorage.removeItem(SHADOWS_OFF_KEY);
      if (this.isSoftwareGl || debugFlag('noshadow')) return false;
      return force || localStorage.getItem(SHADOWS_OFF_KEY) !== '1';
    } catch {
      return !this.isSoftwareGl;
    }
  }

  shadowWatch = { warmup: 4, total: 0, samples: 0, slowWindows: 0 };

  /**
   * If frames stay slow (under about 45 a second) with shadows on, turn them off: on some
   * laptops they halve the frame rate, and uneven frames make the river look bumpy. The choice is
   * remembered on this device. Add ?shadows to the address to bring them back.
   */
  watchShadowCost(rawDt: number) {
    if (!this.dirLight.castShadow || debugFlag('shadows')) return;
    if (rawDt <= 0 || rawDt > 0.25) return; // ignore tab switches and loading hitches
    const w = this.shadowWatch;
    if (w.warmup > 0) {
      w.warmup -= rawDt;
      return;
    }
    w.total += rawDt;
    w.samples++;
    if (w.total < 3) return;
    const avgMs = (w.total / w.samples) * 1000;
    w.total = 0;
    w.samples = 0;
    w.slowWindows = avgMs > 22 ? w.slowWindows + 1 : 0;
    if (w.slowWindows < 2) return;
    this.dirLight.castShadow = false;
    this.renderer.shadowMap.enabled = false;
    this.dirLight.shadow.map?.dispose();
    this.dirLight.shadow.map = null;
    // Shadows were the slow part, so give full sharpness another chance.
    this.adaptiveResolution.reset();
    try {
      localStorage.setItem(SHADOWS_OFF_KEY, '1');
    } catch {
      // ignore
    }
  }

  recordFrame(rawDt: number) {
    this.frameTimes.push(rawDt * 1000);
    if (this.frameTimes.length > 120) this.frameTimes.shift();
    const pr = this.renderer.getPixelRatio();
    if (this.lastPixelRatio && pr !== this.lastPixelRatio) this.pixelRatioChanges++;
    this.lastPixelRatio = pr;
  }

  public getDebugStats() {
    const t = this.frameTimes;
    const avg = t.length ? t.reduce((a, b) => a + b, 0) / t.length : 0;
    const worst = t.length ? Math.max(...t) : 0;
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    return {
      fps: avg ? Math.round(1000 / avg) : 0,
      avgMs: avg.toFixed(1),
      worstMs: worst.toFixed(0),
      pixelRatio: this.renderer.getPixelRatio().toFixed(2),
      resChanges: this.pixelRatioChanges,
      camY: cam.position.y.toFixed(2),
      pitch: THREE.MathUtils.radToDeg(Math.asin(dir.y)).toFixed(1),
      whiskersY: this.player.group.position.y.toFixed(2),
      calls: this.renderer.info.render.calls,
      gpu: this.isSoftwareGl ? 'software' : 'hardware',
      shadows: this.dirLight.castShadow ? 'shadows on' : 'shadows off',
    };
  }

  /** Learning moments on/off (grown-ups). */
  public setLearningEnabled(on: boolean) {
    this.learning.setEnabled(on);
    if (!on) this.callbacks.onLearningPrompt(null);
  }

  public get learningEnabled() {
    return this.learning.enabled;
  }

  /** The child tapped an answer on a learning question. */
  public answerLearning(option: string) {
    const ev = this.learning.answer(option);
    if (ev) this.handleLearning(ev);
  }

  handleLearning(ev: LearningEvent) {
    return riverEvents.handleLearning(this, ev);
  }

  /** Grown-ups season choice ('auto' follows the calendar). */
  public setSeasonSetting(setting: SeasonSetting, save = true) {
    this.seasonSetting = setting;
    if (save) saveSeasonSetting(setting);
    const season = debugFlag('noseason') ? 'summer' : resolveSeason(setting);
    this.seasonFx.setSeason(season, isHolidayTime());
    // Presents and snowmen come with the holiday lights.
    this.holiday.setActive(season === 'winter' && isHolidayTime());
  }

  /** Whiskers' baby fish buddy (null hides it). */
  public setBuddy(look: BuddyLook | null) {
    if (debugFlag('nobuddy')) look = null;
    this.buddy.group.visible = !!look;
    this.buddyName = look?.name || '';
    if (look) this.buddy.setColor(look.color);
  }

  addMoment(kind: MomentKind) {
    this.trip.moments[kind] = (this.trip.moments[kind] || 0) + 1;
    this.saveTripNow();
  }

  saveTripNow() {
    this.tripSaveTimer = 0;
    this.trip.stars = this.counts.stars;
    this.trip.treasures = this.counts.treasuresTotal;
    saveTrip(this.trip);
  }

  /** The current (or last) swim for the storybook. */
  public getTrip(): Trip {
    this.saveTripNow();
    return JSON.parse(JSON.stringify(this.trip));
  }

  rewardStars(stars: number, points: number) {
    return riverEvents.rewardStars(this, stars, points);
  }

  updateMiniGames(dt: number, prevDistance: number, dolphinSpeed: number) {
    return riverEvents.updateMiniGames(this, dt, prevDistance, dolphinSpeed);
  }

  /** Caimans and piranhas: a warning first, and getting caught only costs one snack. */
  updateBadGuys(dt: number, isBoosting: boolean, chaseSpeed: number) {
    return riverEvents.updateBadGuys(this, dt, isBoosting, chaseSpeed);
  }

  loseSnack(by: 'caiman' | 'piranhas' | 'cat') {
    return riverEvents.loseSnack(this, by);
  }

  /** Rainbow Whiskers, a sparkle-firework party with music, a family dance and the pearl. */
  celebrateRainbow() {
    return riverEvents.celebrateRainbow(this);
  }

  updateRainbowParty(dt: number) {
    return riverEvents.updateRainbowParty(this, dt);
  }

  updateRingsChestsAndFriends(dt: number, prevDistance: number) {
    return riverEvents.updateRingsChestsAndFriends(this, dt, prevDistance);
  }

  /** December's presents and snowmen. Returns how many presents opened this frame. */
  updateHoliday(dt: number): number {
    return riverEvents.updateHoliday(this, dt);
  }

  updateChapter(forceUpdate: boolean) {
    return riverMode.updateChapter(this, forceUpdate);
  }

  /** Fog, sky, water and light colors for a chapter, by day or by night. */
  applyChapterLook(chapter: RiverChapterInfo, idx: number) {
    return riverMode.applyChapterLook(this, chapter, idx);
  }

  /** Switch between day and the sunset/firefly night. */
  public setNight(on: boolean) {
    this.night = on;
    try {
      localStorage.setItem('whiskers_night', String(on));
    } catch {
      // ignore
    }
    this.applyChapterLook(CHAPTERS[this.currentChapterIndex], this.currentChapterIndex);
    music.start(this.currentChapterIndex, on);
  }

  triggerGrandLakeCelebration() {
    this.trip.reachedLake = true;
    this.saveTripNow();
    this.savePlace(null); // journey finished: next time starts fresh
    try {
      localStorage.setItem(LAKE_KEY, 'true');
    } catch {
      // ignore
    }
    this.gameState = 'victory';
    this.callbacks.onStateChange('victory');
    this.setNearbyFriend(null);
    sound.playGrandLakeVictory();
    this.meetFriend('family', false);
    // Finale: the family swims over and circles Whiskers while the camera slowly orbits.
    this.riverWorld.setFamilyFollow(this.player.group.position);
    this.rainbow.setVisible(true);
    this.victoryTime = 0;
    const p = this.player.group.position;
    this.victoryOrbit = Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z);
    this.sparkles.burst(p, CONFETTI, 60, 5, 2);
    narrator.say(cheer('You made it home! Great swimming'), true);
  }

  public dispose() {
    this.isRunning = false;
    cancelAnimationFrame(this.frameId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);

    sound.stopRiverAmbience();
    this.player.dispose();
    this.riverWorld.dispose();
    this.itemManager.dispose();
    this.ringManager.dispose();
    this.chestManager.dispose();
    this.holiday.dispose();
    this.forest.dispose();
    this.blobShadow.geometry.dispose();
    this.blobShadow.material.map?.dispose();
    this.blobShadow.material.dispose();
    this.sparkles.dispose();
    this.rainbow.dispose();
    this.badGuys.dispose();
    this.buddy.dispose();
    this.learning.dispose();
    this.seasonFx.dispose();
    this.house.dispose();
    this.geysers.dispose();
    this.dive.dispose();
    this.otter.dispose();
    this.falls.dispose();
    this.cats.dispose();
    this.fireflies.dispose();
    this.race.dispose();
    this.ghostRace.dispose();
    this.sky.dispose();
    narrator.stop();
    music.stop();
    this.renderer.dispose();

    if (this.renderer.domElement && this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
