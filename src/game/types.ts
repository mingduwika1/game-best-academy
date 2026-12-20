export type GamePhase =
  | 'TITLE_MENU'
  | 'ROUND_INTRO'
  | 'PLAYING'
  | 'PAUSED'
  | 'ROUND_END'
  | 'MATCH_OVER';

export type StageId = 'sunset' | 'night';

export type Difficulty = 'mudah' | 'normal' | 'sulit';

export type FighterId = 'best' | 'monster';

export type ActionKind =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'block'
  | 'attack'
  | 'lowAttack'
  | 'fireAttack'
  | 'jurus'
  | 'hurt'
  | 'ko';

export interface SpriteFrameMeta {
  x: number;
  y: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
}

export interface SpriteSheetMeta {
  file: string;
  frames: SpriteFrameMeta[];
}

export interface SpriteManifest {
  best: {
    walk: SpriteSheetMeta;
    jump: SpriteSheetMeta;
    kick: SpriteSheetMeta;
    block: SpriteSheetMeta;
    jurus: SpriteSheetMeta;
    attack: SpriteSheetMeta;
    ko: SpriteSheetMeta;
  };
  monster: {
    walk: SpriteSheetMeta;
    jump: SpriteSheetMeta;
    attack: SpriteSheetMeta;
    lowAttack: SpriteSheetMeta;
    block: SpriteSheetMeta;
    jurus: SpriteSheetMeta;
    ko: SpriteSheetMeta;
  };
  vfx: {
    blueBlast: SpriteSheetMeta;
    megaBeam: SpriteSheetMeta;
  };
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  attack: boolean;
  power: boolean;
  // Edge-triggered queues (consumed on tick)
  attackJustPressed: boolean;
  powerJustPressed: boolean;
  jumpJustPressed: boolean;
}

export interface Projectile {
  id: number;
  owner: FighterId;
  kind: 'fireBlast' | 'rockWave' | 'megaBeam' | 'infernoWave';
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  damage: number;
  chipDamage: number;
  life: number;
  maxLife: number;
  facing: 1 | -1;
  hitCount: number;
  maxHits: number;
  hitCooldown: number;
  hitTimer: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  kind: 'spark' | 'dust' | 'ember' | 'ring' | 'petal' | 'shard';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface FighterState {
  id: FighterId;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1; // 1 = right, -1 = left
  hp: number;
  maxHp: number;
  delayedHp: number;
  action: ActionKind;
  actionTimer: number;
  actionDuration: number;
  animTime: number;
  grounded: boolean;
  hitApplied: boolean;
  attackComboToggle: number;
  powerCooldown: number;
  powerMaxCooldown: number;
  runChargeTime: number;
  isRunning: boolean;
  blocking: boolean;
  flashTimer: number;
  invulnTimer: number;
  hurtTimer: number;
  comboCount: number;
  comboResetTimer: number;
  shieldImpactTimer: number;
  lastMoveLabel: string;
  // AI-only helper state
  aiDecisionTimer: number;
  aiGoal: 'approach' | 'retreat' | 'idle' | 'block' | 'attack' | 'lowAttack' | 'jump' | 'jurus';
}

export interface MatchStats {
  wins: number;
  losses: number;
  bestStreak: number;
  currentStreak: number;
  maxCombo: number;
  totalDamageDealt: number;
  roundsWon: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  stage: StageId;
  difficulty: Difficulty;
  round: number;
  roundTimer: number;
  bestHp: number;
  bestMaxHp: number;
  bestDelayedHp: number;
  bestWins: number;
  bestPowerCooldown: number;
  bestPowerMaxCooldown: number;
  bestCombo: number;
  bestRunning: boolean;
  bestBlocking: boolean;
  monsterHp: number;
  monsterMaxHp: number;
  monsterDelayedHp: number;
  monsterWins: number;
  monsterPowerCooldown: number;
  monsterPowerMaxCooldown: number;
  monsterCombo: number;
  bannerText: string;
  bannerSub: string;
  matchWinner: FighterId | 'draw' | null;
  lastCallout: string;
  lastCalloutId: number;
  stats: MatchStats;
  muted: boolean;
}
