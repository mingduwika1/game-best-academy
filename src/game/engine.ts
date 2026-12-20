import { drawArena, FLOOR_Y, WORLD_H, WORLD_W } from './arena';
import { sound } from './sound';
import { drawAnchoredFrame, type SpriteBank } from './sprites';
import type {
  Difficulty,
  FighterId,
  FighterState,
  FloatingText,
  GamePhase,
  HudSnapshot,
  InputState,
  MatchStats,
  Particle,
  Projectile,
  StageId,
} from './types';

const LEFT_WALL = 86;
const RIGHT_WALL = WORLD_W - 86;
const GRAVITY = 2380;
const ROUND_TIME = 99;
const POWER_COOLDOWN = 40; // Exact 40-second jurus cooldown requested by user!
const STATS_STORAGE_KEY = 'best_fighter_stats_v1';

// Constant uniform scale guarantees characters NEVER shrink or grow between actions!
const BEST_SCALE = 1.06;
const MONSTER_SCALE = 1.04;

// Approximate combat hurtbox dimensions anchored above feet
const BEST_BODY_W = 86;
const BEST_BODY_H = 196;
const MONSTER_BODY_W = 112;
const MONSTER_BODY_H = 228;

function loadStats(): MatchStats {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MatchStats>;
      return {
        wins: parsed.wins ?? 0,
        losses: parsed.losses ?? 0,
        bestStreak: parsed.bestStreak ?? 0,
        currentStreak: parsed.currentStreak ?? 0,
        maxCombo: parsed.maxCombo ?? 0,
        totalDamageDealt: parsed.totalDamageDealt ?? 0,
        roundsWon: parsed.roundsWon ?? 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    wins: 0,
    losses: 0,
    bestStreak: 0,
    currentStreak: 0,
    maxCombo: 0,
    totalDamageDealt: 0,
    roundsWon: 0,
  };
}

function saveStats(stats: MatchStats): void {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export class FighterGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sprites: SpriteBank;
  private onHudUpdate: (snap: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTs = 0;
  private hudEmitTimer = 0;
  private worldTime = 0;
  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeStrength = 0;
  private blueGlow = 0;
  private fireGlow = 0;
  private dimGlow = 0;
  private nextProjId = 1;
  private calloutId = 1;
  private lastCallout = '';

  private phase: GamePhase = 'TITLE_MENU';
  private stage: StageId = 'sunset';
  private difficulty: Difficulty = 'normal';
  private round = 1;
  private roundTimer = ROUND_TIME;
  private phaseTimer = 0;
  private bannerText = '';
  private bannerSub = '';
  private bestWins = 0;
  private monsterWins = 0;
  private matchWinner: FighterId | 'draw' | null = null;
  private stats: MatchStats = loadStats();

  private best: FighterState;
  private monster: FighterState;
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];

  public input: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    attack: false,
    power: false,
    attackJustPressed: false,
    powerJustPressed: false,
    jumpJustPressed: false,
  };

  private lastRightTapTime = 0;
  private doubleTapRunActive = false;
  private wasRightDown = false;
  private dustRunTimer = 0;

  constructor(
    canvas: HTMLCanvasElement,
    sprites: SpriteBank,
    onHudUpdate: (snap: HudSnapshot) => void
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context tidak tersedia');
    this.ctx = context;
    this.sprites = sprites;
    this.onHudUpdate = onHudUpdate;

    this.best = this.createFighter('best', 320, 1);
    this.monster = this.createFighter('monster', 960, -1);

    this.emitHud();
  }

  private createFighter(id: FighterId, x: number, facing: 1 | -1): FighterState {
    const maxHp = id === 'best' ? 100 : 115;
    return {
      id,
      name: id === 'best' ? 'BEST' : 'MONSTER',
      x,
      y: FLOOR_Y,
      vx: 0,
      vy: 0,
      facing,
      hp: maxHp,
      maxHp,
      delayedHp: maxHp,
      action: 'idle',
      actionTimer: 0,
      actionDuration: 0,
      animTime: 0,
      grounded: true,
      hitApplied: false,
      attackComboToggle: 0,
      // Both start ready in Round 1 so players can unleash jurus immediately, then 40s cooldown!
      powerCooldown: 0,
      powerMaxCooldown: POWER_COOLDOWN,
      runChargeTime: 0,
      isRunning: false,
      blocking: false,
      flashTimer: 0,
      invulnTimer: 0,
      hurtTimer: 0,
      comboCount: 0,
      comboResetTimer: 0,
      shieldImpactTimer: 0,
      lastMoveLabel: '',
      aiDecisionTimer: 0.45,
      aiGoal: 'approach',
    };
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTs) / 1000;
      this.lastTs = now;
      const dt = Math.min(rawDt, 0.05);

      this.update(dt);
      this.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setStage(stage: StageId): void {
    this.stage = stage;
    this.emitHud();
  }

  public setDifficulty(diff: Difficulty): void {
    this.difficulty = diff;
    this.emitHud();
  }

  public startMatch(): void {
    sound.unlock();
    this.round = 1;
    this.bestWins = 0;
    this.monsterWins = 0;
    this.matchWinner = null;
    this.best = this.createFighter('best', 320, 1);
    this.monster = this.createFighter('monster', 960, -1);
    this.startRound(1, false);
  }

  public backToMenu(): void {
    this.phase = 'TITLE_MENU';
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.best = this.createFighter('best', 330, 1);
    this.monster = this.createFighter('monster', 950, -1);
    this.bannerText = '';
    this.bannerSub = '';
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      this.emitHud();
    } else if (this.phase === 'PAUSED') {
      this.phase = 'PLAYING';
      this.lastTs = performance.now();
      this.emitHud();
    }
  }

  public toggleMute(): boolean {
    const m = sound.toggleMute();
    this.emitHud();
    return m;
  }

  public setControl(
    control: 'left' | 'right' | 'up' | 'down' | 'attack' | 'power',
    pressed: boolean
  ): void {
    if (pressed) sound.unlock();

    if (control === 'right' && pressed && !this.input.right) {
      const now = performance.now();
      if (now - this.lastRightTapTime < 280) {
        this.doubleTapRunActive = true;
      }
      this.lastRightTapTime = now;
    }
    if (control === 'right' && !pressed) {
      this.doubleTapRunActive = false;
    }

    if (control === 'up' && pressed && !this.input.up) {
      this.input.jumpJustPressed = true;
    }
    if (control === 'attack' && pressed && !this.input.attack) {
      this.input.attackJustPressed = true;
    }
    if (control === 'power' && pressed && !this.input.power) {
      this.input.powerJustPressed = true;
    }
    this.input[control] = pressed;
  }

  private startRound(roundNum: number, preserveCooldowns: boolean): void {
    const bestCd = preserveCooldowns ? this.best.powerCooldown : 0;
    const monsterCd = preserveCooldowns ? Math.max(this.monster.powerCooldown, 8) : 12;

    this.round = roundNum;
    this.roundTimer = ROUND_TIME;
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.blueGlow = 0;
    this.fireGlow = 0;
    this.dimGlow = 0;

    this.best = this.createFighter('best', 320, 1);
    this.monster = this.createFighter('monster', 960, -1);
    this.best.powerCooldown = bestCd;
    this.monster.powerCooldown = monsterCd;

    this.phase = 'ROUND_INTRO';
    this.phaseTimer = 1.65;
    this.bannerText = `RONDE ${roundNum}`;
    this.bannerSub = 'BERSIAP!';
    sound.playRoundStart();
    this.emitHud();
  }

  private update(dt: number): void {
    this.worldTime += dt;

    if (this.phase === 'PAUSED') return;

    // Gentle idle showcase on title screen
    if (this.phase === 'TITLE_MENU') {
      this.best.animTime += dt;
      this.monster.animTime += dt;
      return;
    }

    // Visual shake / glow decay always runs smoothly
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    this.blueGlow = Math.max(0, this.blueGlow - dt * 1.4);
    this.fireGlow = Math.max(0, this.fireGlow - dt * 1.4);
    this.dimGlow = Math.max(0, this.dimGlow - dt * 1.6);

    // Hitstop freeze frame for juicy arcade impacts
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.updateParticles(dt * 0.35);
      return;
    }

    // Trailing delayed HP bar lerp
    for (const f of [this.best, this.monster]) {
      if (f.delayedHp > f.hp) {
        f.delayedHp = Math.max(f.hp, f.delayedHp - dt * 36);
      } else {
        f.delayedHp = f.hp;
      }
      if (f.flashTimer > 0) f.flashTimer = Math.max(0, f.flashTimer - dt);
      if (f.invulnTimer > 0) f.invulnTimer = Math.max(0, f.invulnTimer - dt);
      if (f.shieldImpactTimer > 0) f.shieldImpactTimer = Math.max(0, f.shieldImpactTimer - dt);
      if (f.comboResetTimer > 0) {
        f.comboResetTimer = Math.max(0, f.comboResetTimer - dt);
        if (f.comboResetTimer === 0) f.comboCount = 0;
      }
    }

    if (this.phase === 'ROUND_INTRO') {
      this.phaseTimer -= dt;
      this.best.animTime += dt;
      this.monster.animTime += dt;
      if (this.phaseTimer <= 0.6 && this.bannerText !== 'MULAI!') {
        this.bannerText = 'MULAI!';
        this.bannerSub = '';
        this.emitHud();
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'PLAYING';
        this.bannerText = '';
        this.bannerSub = '';
        this.emitHud();
      }
      return;
    }

    if (this.phase === 'ROUND_END') {
      this.phaseTimer -= dt;
      this.best.animTime += dt;
      this.monster.animTime += dt;
      this.updateFighterPhysics(this.best, dt);
      this.updateFighterPhysics(this.monster, dt);
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);
      if (this.phaseTimer <= 0) {
        if (this.bestWins >= 2 || this.monsterWins >= 2) {
          this.phase = 'MATCH_OVER';
          this.matchWinner = this.bestWins > this.monsterWins ? 'best' : 'monster';
          if (this.matchWinner === 'best') {
            this.stats.wins++;
            this.stats.currentStreak++;
            if (this.stats.currentStreak > this.stats.bestStreak) {
              this.stats.bestStreak = this.stats.currentStreak;
            }
          } else {
            this.stats.losses++;
            this.stats.currentStreak = 0;
          }
          saveStats(this.stats);
          this.emitHud();
        } else {
          this.startRound(this.round + 1, true);
        }
      }
      return;
    }

    if (this.phase === 'MATCH_OVER') {
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);
      this.best.animTime += dt;
      this.monster.animTime += dt;
      return;
    }

    // ---- ACTIVE PLAYING STATE ----
    this.roundTimer = Math.max(0, this.roundTimer - dt);
    if (this.best.powerCooldown > 0) this.best.powerCooldown = Math.max(0, this.best.powerCooldown - dt);
    if (this.monster.powerCooldown > 0) this.monster.powerCooldown = Math.max(0, this.monster.powerCooldown - dt);

    // Auto-face each other when standing idle/moving on ground
    if (this.canTurn(this.best)) {
      this.best.facing = this.monster.x >= this.best.x ? 1 : -1;
    }
    if (this.canTurn(this.monster)) {
      this.monster.facing = this.best.x >= this.monster.x ? 1 : -1;
    }

    // Process Player (Best) & AI (Monster)
    this.updatePlayerBest(dt);
    this.updateMonsterAI(dt);

    // Physics, separation & arena bounds
    this.updateFighterPhysics(this.best, dt);
    this.updateFighterPhysics(this.monster, dt);
    this.resolveFighterOverlap();

    // Active attack hitboxes
    this.checkMeleeHits(this.best, this.monster);
    this.checkMeleeHits(this.monster, this.best);

    // Projectiles & VFX
    this.updateProjectiles(dt);
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);

    // Check KO or Time Up
    if (this.best.hp <= 0 || this.monster.hp <= 0 || this.roundTimer <= 0) {
      this.finishRound();
    }

    // Consume edge-triggered input flags
    this.input.attackJustPressed = false;
    this.input.powerJustPressed = false;
    this.input.jumpJustPressed = false;

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.055) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private canTurn(f: FighterState): boolean {
    return (
      f.grounded &&
      (f.action === 'idle' || f.action === 'walk' || f.action === 'run' || f.action === 'block')
    );
  }

  private isActionBusy(f: FighterState): boolean {
    return (
      f.action === 'attack' ||
      f.action === 'lowAttack' ||
      f.action === 'fireAttack' ||
      f.action === 'jurus' ||
      f.action === 'hurt' ||
      f.action === 'ko'
    );
  }

  private updatePlayerBest(dt: number): void {
    const f = this.best;
    f.animTime += dt;

    const movingForward = (f.facing === 1 && this.input.right) || (f.facing === -1 && this.input.left);
    const rightHeld = this.input.right;

    // Hold-Right run charge (per user requirement: "ketika di tekan lama untuk lari")
    if (rightHeld && f.grounded && !this.input.down && !this.isActionBusy(f)) {
      f.runChargeTime += dt;
      if (f.runChargeTime >= 0.28 || this.doubleTapRunActive) {
        f.isRunning = true;
      }
    } else {
      f.runChargeTime = 0;
      if (!rightHeld) f.isRunning = false;
    }
    this.wasRightDown = rightHeld;
    void this.wasRightDown;

    // Update running action timer
    if (this.isActionBusy(f)) {
      f.actionTimer += dt;
      if (f.action === 'jurus') {
        f.vx *= 0.85;
        // Fire Mega Energy Beam at 46% of jurus animation!
        if (!f.hitApplied && f.actionTimer >= f.actionDuration * 0.44) {
          f.hitApplied = true;
          this.spawnMegaBeam(f);
        }
      } else if (f.action === 'fireAttack') {
        f.vx *= 0.84;
        if (!f.hitApplied && f.actionTimer >= f.actionDuration * 0.42) {
          f.hitApplied = true;
          this.spawnFireBlast(f);
        }
      } else if (f.action === 'hurt') {
        f.vx *= 0.9;
      } else {
        f.vx *= 0.86;
      }

      if (f.actionTimer >= f.actionDuration) {
        f.action = f.grounded ? 'idle' : 'jump';
        f.actionTimer = 0;
        f.hitApplied = false;
        f.blocking = false;
      }
      return;
    }

    // 1. POWER / JURUS (active every 40 seconds)
    if (this.input.powerJustPressed && f.grounded) {
      if (f.powerCooldown <= 0) {
        this.startBestJurus(f);
        return;
      } else {
        const rem = Math.ceil(f.powerCooldown);
        this.spawnFloatingText(f.x, f.y - 185, `SIAP ${rem}d`, '#93c5fd', 22);
      }
    }

    // 2. ATTACK & COMBOS
    if (this.input.attackJustPressed) {
      // Combo: Down + Attack -> Low Sweep Energy Kick
      if (this.input.down && f.grounded) {
        this.startAction(f, 'lowAttack', 0.46, 'SERANGAN BAWAH!');
        f.vx = f.facing * 140;
        sound.playWhoosh(0.85);
        this.spawnDustBurst(f.x + f.facing * 45, FLOOR_Y, 7, '#60a5fa');
        return;
      }
      // Combo: Forward + Attack -> Fire Blast Wave!
      if (movingForward && f.grounded) {
        this.startAction(f, 'fireAttack', 0.5, 'SERANGAN API!');
        f.vx = f.facing * 75;
        sound.playFireBlast();
        this.fireGlow = Math.max(this.fireGlow, 0.7);
        return;
      }
      // Normal Attack (snappy kick / alternating palm kick)
      this.startAction(f, 'attack', 0.36, '');
      f.attackComboToggle = (f.attackComboToggle + 1) % 2;
      f.vx = f.facing * (f.grounded ? 110 : 80);
      sound.playWhoosh(1.15);
      return;
    }

    // 3. BLOCK / SHIELD (Down arrow held)
    if (this.input.down && f.grounded) {
      f.blocking = true;
      f.isRunning = false;
      f.vx = 0;
      if (f.action !== 'block') {
        f.action = 'block';
        f.animTime = 0;
      }
      return;
    }
    f.blocking = false;

    // 4. JUMP (Up arrow)
    if (this.input.jumpJustPressed && f.grounded) {
      f.grounded = false;
      f.vy = -905;
      f.action = 'jump';
      f.animTime = 0;
      f.isRunning = false;
      if (this.input.right) f.vx = 320;
      else if (this.input.left) f.vx = -290;
      sound.playJump();
      this.spawnDustBurst(f.x, FLOOR_Y, 8, '#e7d5b8');
      return;
    }

    // 5. WALK / RUN HORIZONTAL MOVEMENT
    if (this.input.right && !this.input.left) {
      if (f.grounded) {
        if (f.isRunning) {
          f.vx = 475;
          f.action = 'run';
          this.dustRunTimer += dt;
          if (this.dustRunTimer >= 0.08) {
            this.dustRunTimer = 0;
            this.spawnDustBurst(f.x - 28, FLOOR_Y, 2, '#f5d08a');
          }
        } else {
          f.vx = 255;
          f.action = 'walk';
        }
      } else {
        f.vx = Math.max(f.vx, 285);
      }
    } else if (this.input.left && !this.input.right) {
      f.isRunning = false;
      if (f.grounded) {
        f.vx = -230;
        f.action = 'walk';
      } else {
        f.vx = Math.min(f.vx, -255);
      }
    } else {
      f.isRunning = false;
      if (f.grounded) {
        f.vx = 0;
        f.action = 'idle';
      }
    }
  }

  private startBestJurus(f: FighterState): void {
    f.powerCooldown = POWER_COOLDOWN;
    f.blocking = false;
    f.isRunning = false;
    f.vx = 0;
    f.invulnTimer = 0.45;
    this.startAction(f, 'jurus', 1.05, 'MEGA JURUS!');
    this.dimGlow = 0.95;
    this.blueGlow = 1.0;
    this.shake(0.18, 5);
    sound.playJurusCharge();
    this.triggerCallout('MEGA JURUS!');
  }

  private spawnFireBlast(f: FighterState): void {
    const px = f.x + f.facing * 72;
    const py = f.y - 108;
    this.projectiles.push({
      id: this.nextProjId++,
      owner: f.id,
      kind: 'fireBlast',
      x: px,
      y: py,
      vx: f.facing * 640,
      vy: 0,
      w: 112,
      h: 72,
      damage: 14,
      chipDamage: 4,
      life: 1.65,
      maxLife: 1.65,
      facing: f.facing,
      hitCount: 0,
      maxHits: 1,
      hitCooldown: 0.2,
      hitTimer: 0,
    });
    this.fireGlow = 1.0;
    this.spawnBurst(px, py, 12, '#fb923c', 'ember');
    this.triggerCallout('SERANGAN API!');
  }

  private spawnMegaBeam(f: FighterState): void {
    sound.playJurusBeam();
    const beamX = f.x + f.facing * 88;
    const beamY = f.y - 110;
    this.projectiles.push({
      id: this.nextProjId++,
      owner: f.id,
      kind: 'megaBeam',
      x: beamX,
      y: beamY,
      vx: 0,
      vy: 0,
      w: 960,
      h: 138,
      damage: 8.5, // up to 4 ticks = 34 damage!
      chipDamage: 2.5,
      life: 0.56,
      maxLife: 0.56,
      facing: f.facing,
      hitCount: 0,
      maxHits: 4,
      hitCooldown: 0.12,
      hitTimer: 0,
    });
    this.blueGlow = 1.0;
    this.shake(0.42, 12);
    this.spawnBurst(beamX, beamY, 22, '#38bdf8', 'spark');
  }

  private updateMonsterAI(dt: number): void {
    const ai = this.monster;
    const p = this.best;
    ai.animTime += dt;

    if (this.isActionBusy(ai)) {
      ai.actionTimer += dt;
      if (ai.action === 'jurus') {
        ai.vx *= 0.85;
        if (!ai.hitApplied && ai.actionTimer >= ai.actionDuration * 0.44) {
          ai.hitApplied = true;
          sound.playJurusBeam();
          this.fireGlow = 1.0;
          this.shake(0.36, 10);
          // Spawn roaring inferno vortex wave traveling toward Best
          this.projectiles.push({
            id: this.nextProjId++,
            owner: 'monster',
            kind: 'infernoWave',
            x: ai.x + ai.facing * 85,
            y: ai.y - 112,
            vx: ai.facing * 430,
            vy: 0,
            w: 165,
            h: 155,
            damage: 11,
            chipDamage: 3,
            life: 1.5,
            maxLife: 1.5,
            facing: ai.facing,
            hitCount: 0,
            maxHits: 2,
            hitCooldown: 0.25,
            hitTimer: 0,
          });
          this.spawnBurst(ai.x + ai.facing * 60, ai.y - 95, 22, '#f97316', 'ember');
        }
      } else if (ai.action === 'lowAttack') {
        ai.vx *= 0.84;
        if (!ai.hitApplied && ai.actionTimer >= ai.actionDuration * 0.5) {
          ai.hitApplied = true;
          sound.playHit(true);
          this.shake(0.16, 6);
          this.spawnDustBurst(ai.x + ai.facing * 75, FLOOR_Y, 12, '#a88463');
          this.projectiles.push({
            id: this.nextProjId++,
            owner: 'monster',
            kind: 'rockWave',
            x: ai.x + ai.facing * 92,
            y: FLOOR_Y - 38,
            vx: ai.facing * 410,
            vy: 0,
            w: 78,
            h: 58,
            damage: 10,
            chipDamage: 3,
            life: 0.9,
            maxLife: 0.9,
            facing: ai.facing,
            hitCount: 0,
            maxHits: 1,
            hitCooldown: 0.3,
            hitTimer: 0,
          });
        }
      } else if (ai.action === 'hurt') {
        ai.vx *= 0.88;
      } else {
        ai.vx *= 0.84;
      }

      if (ai.actionTimer >= ai.actionDuration) {
        ai.action = ai.grounded ? 'idle' : 'jump';
        ai.actionTimer = 0;
        ai.hitApplied = false;
        ai.blocking = false;
      }
      return;
    }

    // Difficulty tuning
    const cfg =
      this.difficulty === 'mudah'
        ? { think: 0.42, aggro: 0.42, blockChance: 0.16, speed: 155 }
        : this.difficulty === 'sulit'
        ? { think: 0.18, aggro: 0.78, blockChance: 0.42, speed: 235 }
        : { think: 0.28, aggro: 0.6, blockChance: 0.28, speed: 195 };

    const dist = Math.abs(p.x - ai.x);
    const incomingProj = this.projectiles.find(
      (pr) => pr.owner === 'best' && Math.abs(pr.x - ai.x) < 320
    );

    ai.aiDecisionTimer -= dt;
    if (ai.aiDecisionTimer <= 0) {
      ai.aiDecisionTimer = cfg.think + Math.random() * 0.22;
      ai.blocking = false;

      // React to Best's mega beam or fireball
      if (incomingProj) {
        const r = Math.random();
        if (incomingProj.kind === 'megaBeam' || r < cfg.blockChance + 0.18) {
          ai.aiGoal = 'block';
          ai.aiDecisionTimer = 0.55;
        } else if (r < 0.72 && ai.grounded && incomingProj.kind === 'fireBlast') {
          ai.aiGoal = 'jump';
        } else {
          ai.aiGoal = 'retreat';
        }
      } else if (ai.powerCooldown <= 0 && dist < 480 && ai.grounded && Math.random() < 0.38) {
        ai.aiGoal = 'jurus';
      } else if (p.action === 'attack' || p.action === 'lowAttack' || p.action === 'fireAttack') {
        if (dist < 220 && Math.random() < cfg.blockChance) {
          ai.aiGoal = 'block';
          ai.aiDecisionTimer = 0.42;
        } else if (dist < 200) {
          ai.aiGoal = 'retreat';
        }
      } else if (dist < 178) {
        const r = Math.random();
        if (r < cfg.aggro * 0.58) ai.aiGoal = 'attack';
        else if (r < cfg.aggro * 0.88) ai.aiGoal = 'lowAttack';
        else if (r < 0.88) ai.aiGoal = 'block';
        else ai.aiGoal = 'retreat';
      } else if (dist < 380) {
        const r = Math.random();
        if (r < 0.28 && ai.grounded) ai.aiGoal = 'lowAttack';
        else if (r < 0.42 && ai.grounded) ai.aiGoal = 'jump';
        else if (r < 0.85) ai.aiGoal = 'approach';
        else ai.aiGoal = 'retreat';
      } else {
        ai.aiGoal = Math.random() < 0.82 ? 'approach' : 'idle';
      }
    }

    switch (ai.aiGoal) {
      case 'jurus':
        if (ai.powerCooldown <= 0 && ai.grounded) {
          ai.powerCooldown = POWER_COOLDOWN;
          ai.vx = 0;
          ai.invulnTimer = 0.35;
          this.startAction(ai, 'jurus', 1.15, 'INFERNO VORTEX!');
          this.dimGlow = 0.72;
          this.fireGlow = 0.9;
          sound.playJurusCharge();
          this.triggerCallout('MONSTER JURUS!');
        }
        ai.aiGoal = 'approach';
        break;
      case 'attack':
        if (ai.grounded) {
          this.startAction(ai, 'attack', 0.56, '');
          ai.vx = ai.facing * 125;
          sound.playWhoosh(0.72);
        }
        ai.aiGoal = 'retreat';
        break;
      case 'lowAttack':
        if (ai.grounded) {
          this.startAction(ai, 'lowAttack', 0.68, '');
          ai.vx = ai.facing * 95;
          sound.playWhoosh(0.55);
        }
        ai.aiGoal = 'approach';
        break;
      case 'jump':
        if (ai.grounded) {
          ai.grounded = false;
          ai.vy = -840;
          ai.vx = ai.facing * 260;
          ai.action = 'jump';
          ai.animTime = 0;
          sound.playJump();
          this.spawnDustBurst(ai.x, FLOOR_Y, 8, '#d6c3a5');
        }
        ai.aiGoal = 'approach';
        break;
      case 'block':
        if (ai.grounded) {
          ai.blocking = true;
          ai.vx = 0;
          ai.action = 'block';
        }
        break;
      case 'approach':
        if (ai.grounded) {
          ai.vx = ai.facing * cfg.speed;
          ai.action = 'walk';
        }
        break;
      case 'retreat':
        if (ai.grounded) {
          ai.vx = -ai.facing * (cfg.speed * 0.78);
          ai.action = 'walk';
        }
        break;
      default:
        if (ai.grounded) {
          ai.vx = 0;
          ai.action = 'idle';
        }
        break;
    }
  }

  private startAction(f: FighterState, action: FighterState['action'], duration: number, label: string): void {
    f.action = action;
    f.actionTimer = 0;
    f.actionDuration = duration;
    f.animTime = 0;
    f.hitApplied = false;
    f.blocking = false;
    if (label) {
      f.lastMoveLabel = label;
    }
  }

  private updateFighterPhysics(f: FighterState, dt: number): void {
    f.x += f.vx * dt;
    if (!f.grounded) {
      f.vy += GRAVITY * dt;
      f.y += f.vy * dt;
      if (f.y >= FLOOR_Y) {
        f.y = FLOOR_Y;
        f.vy = 0;
        f.grounded = true;
        sound.playLand();
        this.spawnDustBurst(f.x, FLOOR_Y, 7, '#d6c3a5');
        if (f.action === 'jump') {
          f.action = 'idle';
          f.animTime = 0;
        }
      }
    }

    // Clamp to arena walls
    if (f.x < LEFT_WALL) f.x = LEFT_WALL;
    if (f.x > RIGHT_WALL) f.x = RIGHT_WALL;
  }

  private resolveFighterOverlap(): void {
    const minDist = 92;
    const dx = this.monster.x - this.best.x;
    const absDx = Math.abs(dx);
    if (absDx < minDist && Math.abs(this.monster.y - this.best.y) < 120) {
      const push = (minDist - absDx) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      this.best.x = Math.max(LEFT_WALL, Math.min(RIGHT_WALL, this.best.x - dir * push));
      this.monster.x = Math.max(LEFT_WALL, Math.min(RIGHT_WALL, this.monster.x + dir * push));
    }
  }

  private getBodyRect(f: FighterState) {
    const w = f.id === 'best' ? BEST_BODY_W : MONSTER_BODY_W;
    const h = f.id === 'best' ? BEST_BODY_H : MONSTER_BODY_H;
    return { x: f.x - w / 2, y: f.y - h, w, h };
  }

  private rectsOverlap(
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number }
  ): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  private checkMeleeHits(attacker: FighterState, defender: FighterState): void {
    if (attacker.hitApplied || defender.invulnTimer > 0) return;

    const progress = attacker.actionDuration > 0 ? attacker.actionTimer / attacker.actionDuration : 0;

    let hitbox: { x: number; y: number; w: number; h: number } | null = null;
    let damage = 0;
    let chip = 0;
    let knockback = 240;
    let heavy = false;
    let label = '';

    if (attacker.id === 'best') {
      if (attacker.action === 'attack' && progress >= 0.32 && progress <= 0.68) {
        hitbox = {
          x: attacker.facing === 1 ? attacker.x + 12 : attacker.x - 134,
          y: attacker.y - 142,
          w: 122,
          h: 82,
        };
        damage = 9;
        chip = 2;
        knockback = 210;
      } else if (attacker.action === 'lowAttack' && progress >= 0.3 && progress <= 0.72) {
        hitbox = {
          x: attacker.facing === 1 ? attacker.x + 10 : attacker.x - 156,
          y: attacker.y - 84,
          w: 146,
          h: 84,
        };
        damage = 12;
        chip = 3.5;
        knockback = 290;
        heavy = true;
        label = 'SERANGAN BAWAH!';
      }
    } else {
      // Monster melee claw & slam
      if (attacker.action === 'attack' && progress >= 0.42 && progress <= 0.76) {
        hitbox = {
          x: attacker.facing === 1 ? attacker.x + 8 : attacker.x - 165,
          y: attacker.y - 178,
          w: 157,
          h: 132,
        };
        damage = this.difficulty === 'mudah' ? 8 : this.difficulty === 'sulit' ? 14 : 11;
        chip = 2.5;
        knockback = 270;
        heavy = true;
      } else if (attacker.action === 'lowAttack' && progress >= 0.46 && progress <= 0.8) {
        hitbox = {
          x: attacker.facing === 1 ? attacker.x + 6 : attacker.x - 175,
          y: attacker.y - 110,
          w: 169,
          h: 110,
        };
        damage = this.difficulty === 'mudah' ? 9 : this.difficulty === 'sulit' ? 15 : 12;
        chip = 3;
        knockback = 310;
        heavy = true;
      }
    }

    if (!hitbox) return;
    if (this.rectsOverlap(hitbox, this.getBodyRect(defender))) {
      attacker.hitApplied = true;
      this.applyHit(attacker, defender, damage, chip, knockback, attacker.facing, heavy, label);
    }
  }

  private applyHit(
    attacker: FighterState,
    defender: FighterState,
    damage: number,
    chipDamage: number,
    knockback: number,
    dir: 1 | -1,
    heavy: boolean,
    calloutLabel = ''
  ): void {
    const blocked = defender.blocking && defender.grounded;
    const hitX = (attacker.x + defender.x) * 0.5;
    const hitY = defender.y - 115;

    if (blocked) {
      defender.hp = Math.max(1, defender.hp - chipDamage);
      defender.vx = dir * knockback * 0.35;
      defender.shieldImpactTimer = 0.25;
      sound.playBlock();
      this.hitstopTimer = 0.032;
      this.shake(0.08, 3);
      this.spawnBurst(hitX, hitY, 10, '#60a5fa', 'spark');
      this.spawnFloatingText(defender.x, defender.y - 190, 'TAHAN!', '#60a5fa', 22);
      return;
    }

    defender.hp = Math.max(0, defender.hp - damage);
    defender.flashTimer = 0.14;
    defender.vx = dir * knockback;
    if (heavy && defender.grounded) {
      defender.vy = -210;
      defender.grounded = false;
    }
    this.startAction(defender, 'hurt', heavy ? 0.34 : 0.24, '');

    attacker.comboCount++;
    attacker.comboResetTimer = 1.9;
    if (attacker.id === 'best') {
      this.stats.totalDamageDealt += Math.round(damage);
      if (attacker.comboCount > this.stats.maxCombo) {
        this.stats.maxCombo = attacker.comboCount;
      }
    }

    sound.playHit(heavy);
    this.hitstopTimer = heavy ? 0.062 : 0.036;
    this.shake(heavy ? 0.18 : 0.1, heavy ? 8 : 4.5);
    this.spawnBurst(hitX, hitY, heavy ? 18 : 11, heavy ? '#facc15' : '#38bdf8', 'spark');
    this.spawnFloatingText(
      defender.x,
      defender.y - 178,
      `-${Math.round(damage)}`,
      heavy ? '#fde047' : '#fb923c',
      heavy ? 30 : 24
    );
    if (calloutLabel) {
      this.triggerCallout(calloutLabel);
    } else if (attacker.comboCount >= 2) {
      this.triggerCallout(`${attacker.comboCount} HIT KOMBO!`);
    }
  }

  private updateProjectiles(dt: number): void {
    const alive: Projectile[] = [];
    for (const pr of this.projectiles) {
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      if (pr.hitTimer > 0) pr.hitTimer -= dt;

      if (pr.kind === 'fireBlast' || pr.kind === 'infernoWave') {
        this.fireGlow = Math.max(this.fireGlow, 0.5);
        if (Math.random() < 0.7) {
          this.particles.push({
            x: pr.x - pr.facing * 24 + (Math.random() - 0.5) * 26,
            y: pr.y + (Math.random() - 0.5) * 38,
            vx: -pr.facing * (40 + Math.random() * 80),
            vy: -30 - Math.random() * 80,
            size: 5 + Math.random() * 6,
            color: Math.random() < 0.5 ? '#fb923c' : '#fde047',
            alpha: 0.9,
            life: 0.3,
            maxLife: 0.3,
            gravity: -90,
            kind: 'ember',
          });
        }
      } else if (pr.kind === 'megaBeam') {
        this.blueGlow = Math.max(this.blueGlow, 0.85);
      }

      // Hitbox check against opponent
      const attacker = pr.owner === 'best' ? this.best : this.monster;
      const defender = pr.owner === 'best' ? this.monster : this.best;
      const rect =
        pr.kind === 'megaBeam'
          ? {
              x: pr.facing === 1 ? pr.x : pr.x - pr.w,
              y: pr.y - pr.h * 0.5,
              w: pr.w,
              h: pr.h,
            }
          : {
              x: pr.x - pr.w * 0.5,
              y: pr.y - pr.h * 0.5,
              w: pr.w,
              h: pr.h,
            };

      if (
        pr.hitCount < pr.maxHits &&
        pr.hitTimer <= 0 &&
        defender.invulnTimer <= 0 &&
        this.rectsOverlap(rect, this.getBodyRect(defender))
      ) {
        pr.hitCount++;
        pr.hitTimer = pr.hitCooldown;
        this.applyHit(
          attacker,
          defender,
          pr.damage,
          pr.chipDamage,
          pr.kind === 'megaBeam' ? 320 : 250,
          pr.facing,
          pr.kind === 'megaBeam' || pr.kind === 'infernoWave',
          pr.kind === 'megaBeam' ? 'MEGA JURUS!' : ''
        );
        this.spawnBurst(
          defender.x,
          pr.y,
          14,
          pr.kind === 'megaBeam' ? '#38bdf8' : '#fb923c',
          'spark'
        );
        if (pr.kind !== 'megaBeam' && pr.hitCount >= pr.maxHits) {
          continue;
        }
      }

      if (pr.life > 0 && pr.x > -180 && pr.x < WORLD_W + 180) {
        alive.push(pr);
      }
    }
    this.projectiles = alive;
  }

  private finishRound(): void {
    this.phase = 'ROUND_END';
    this.phaseTimer = 2.4;
    this.projectiles = [];
    sound.playKO();
    this.shake(0.35, 11);

    if (this.best.hp > this.monster.hp) {
      this.bestWins++;
      this.stats.roundsWon++;
      this.monster.action = 'ko';
      this.monster.animTime = 0;
      this.monster.vx = 0;
      this.bannerText = this.best.hp >= 0 && this.monster.hp <= 0 ? 'K.O.!' : 'WAKTU HABIS!';
      this.bannerSub = 'BEST MENANG RONDE';
    } else if (this.monster.hp > this.best.hp) {
      this.monsterWins++;
      this.best.action = 'ko';
      this.best.animTime = 0;
      this.best.vx = 0;
      this.bannerText = this.best.hp <= 0 ? 'K.O.!' : 'WAKTU HABIS!';
      this.bannerSub = 'MONSTER MENANG RONDE';
    } else {
      this.bannerText = 'SERI!';
      this.bannerSub = 'RONDE DIULANG';
    }
    this.emitHud();
  }

  private triggerCallout(text: string): void {
    this.lastCallout = text;
    this.calloutId++;
  }

  private shake(duration: number, strength: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeStrength = Math.max(this.shakeStrength, strength);
  }

  private spawnDustBurst(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 28,
        y: y - 4,
        vx: (Math.random() - 0.5) * 190,
        vy: -30 - Math.random() * 140,
        size: 6 + Math.random() * 9,
        color,
        alpha: 0.72,
        life: 0.36 + Math.random() * 0.2,
        maxLife: 0.56,
        gravity: 340,
        kind: 'dust',
      });
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    color: string,
    kind: Particle['kind']
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * 340;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 4 + Math.random() * 6,
        color: i % 3 === 0 ? '#ffffff' : color,
        alpha: 1,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        gravity: kind === 'ember' ? -120 : 420,
        kind,
      });
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    size: number
  ): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -78,
      text,
      color,
      size,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  private updateParticles(dt: number): void {
    const alive: Particle[] = [];
    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.life <= 0) continue;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += pt.gravity * dt;
      pt.alpha = Math.max(0, pt.life / pt.maxLife);
      alive.push(pt);
    }
    this.particles = alive;
  }

  private updateFloatingTexts(dt: number): void {
    const alive: FloatingText[] = [];
    for (const ft of this.floatingTexts) {
      ft.life -= dt;
      if (ft.life <= 0) continue;
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      alive.push(ft);
    }
    this.floatingTexts = alive;
  }

  private emitHud(): void {
    this.onHudUpdate({
      phase: this.phase,
      stage: this.stage,
      difficulty: this.difficulty,
      round: this.round,
      roundTimer: Math.ceil(this.roundTimer),
      bestHp: this.best.hp,
      bestMaxHp: this.best.maxHp,
      bestDelayedHp: this.best.delayedHp,
      bestWins: this.bestWins,
      bestPowerCooldown: this.best.powerCooldown,
      bestPowerMaxCooldown: this.best.powerMaxCooldown,
      bestCombo: this.best.comboCount,
      bestRunning: this.best.isRunning && this.best.action === 'run',
      bestBlocking: this.best.blocking,
      monsterHp: this.monster.hp,
      monsterMaxHp: this.monster.maxHp,
      monsterDelayedHp: this.monster.delayedHp,
      monsterWins: this.monsterWins,
      monsterPowerCooldown: this.monster.powerCooldown,
      monsterPowerMaxCooldown: this.monster.powerMaxCooldown,
      monsterCombo: this.monster.comboCount,
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      matchWinner: this.matchWinner,
      lastCallout: this.lastCallout,
      lastCalloutId: this.calloutId,
      stats: { ...this.stats },
      muted: sound.muted,
    });
  }

  // ---------------- RENDER ----------------

  private render(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#140d0a';
    ctx.fillRect(0, 0, cssW, cssH);

    // Smart cover/contain hybrid scaling so the entire fighting lane is ALWAYS visible on ANY phone or desktop!
    const scaleX = cssW / WORLD_W;
    const scaleY = cssH / WORLD_H;
    const scale = Math.max(Math.min(scaleX, scaleY), Math.min(scaleX, scaleY) * 1.0);
    const drawW = WORLD_W * scale;
    const drawH = WORLD_H * scale;
    // Slight upward nudge on landscape phones so feet sit comfortably above thumb buttons
    const offsetX = (cssW - drawW) * 0.5;
    const offsetY = (cssH - drawH) * (cssW / cssH > 1.75 ? 0.58 : 0.5);

    ctx.save();
    // Fill side letterbox seamlessly with dark stage tone
    const bgFill = this.stage === 'night' ? '#090d1b' : '#241315';
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Screen shake
    if (this.shakeTimer > 0) {
      const mag = this.shakeStrength * (this.shakeTimer / 0.3);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 1.4);
    }

    // Subtle parallax camera tracking fighters midpoint
    const midX = (this.best.x + this.monster.x) * 0.5;
    const camOffX = (midX - WORLD_W * 0.5) * 0.25;

    drawArena(ctx, this.stage, this.worldTime, camOffX, {
      blue: this.blueGlow,
      fire: this.fireGlow,
      dim: this.dimGlow,
    });

    // Ground contact shadows (scale smoothly with jump altitude!)
    this.drawShadow(ctx, this.best, 52);
    this.drawShadow(ctx, this.monster, 68);

    // Draw fighters (active attacker renders on top for crisp overlap!)
    const bestOnTop =
      this.best.action === 'attack' ||
      this.best.action === 'lowAttack' ||
      this.best.action === 'jurus';
    if (bestOnTop) {
      this.drawMonster(ctx);
      this.drawBest(ctx);
    } else {
      this.drawBest(ctx);
      this.drawMonster(ctx);
    }

    // Projectiles & Beam VFX
    this.drawProjectiles(ctx);

    // Particles & Floating Damage Numbers
    this.drawParticles(ctx);
    this.drawFloatingTexts(ctx);

    ctx.restore();
  }

  private drawShadow(ctx: CanvasRenderingContext2D, f: FighterState, radiusX: number): void {
    const heightAboveFloor = Math.max(0, FLOOR_Y - f.y);
    const shrink = Math.max(0.42, 1 - heightAboveFloor / 440);
    ctx.save();
    ctx.fillStyle = `rgba(10, 6, 4, ${0.42 * shrink})`;
    ctx.beginPath();
    ctx.ellipse(f.x, FLOOR_Y + 4, radiusX * shrink, 13 * shrink, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBest(ctx: CanvasRenderingContext2D): void {
    const f = this.best;
    const s = this.sprites.best;
    const flash = f.flashTimer > 0;
    const breathing = Math.sin(this.worldTime * 4.5) * 1.6;

    // Speed lines behind Best when sprinting!
    if (f.action === 'run') {
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const ly = f.y - 45 - i * 38;
        const lx = f.x - f.facing * (55 + ((this.worldTime * 400 + i * 40) % 70));
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx - f.facing * 52, ly);
        ctx.stroke();
      }
      ctx.restore();
    }

    let sheet = s.walk;
    let frame = 0;
    let tilt = 0;
    let offsetY = 0;

    switch (f.action) {
      case 'idle':
        // Crisp fighting ready stance using frame 0 of attack sheet with gentle breathing bob
        sheet = s.attack;
        frame = 0;
        offsetY = breathing;
        break;
      case 'walk': {
        sheet = s.walk;
        const movingBack = (f.facing === 1 && f.vx < 0) || (f.facing === -1 && f.vx > 0);
        const speed = 11.5;
        const idx = Math.floor(f.animTime * speed) % s.walk.meta.frames.length;
        frame = movingBack ? s.walk.meta.frames.length - 1 - idx : idx;
        break;
      }
      case 'run':
        sheet = s.walk;
        frame = Math.floor(f.animTime * 21) % s.walk.meta.frames.length;
        tilt = 0.14; // Athletic forward sprint lean!
        offsetY = Math.sin(f.animTime * 22) * -4;
        break;
      case 'jump': {
        sheet = s.jump;
        if (f.vy < -420) frame = 2;
        else if (f.vy < -80) frame = 3;
        else if (f.vy < 180) frame = 4;
        else if (f.vy < 520) frame = 5;
        else frame = 6;
        break;
      }
      case 'block': {
        sheet = s.block;
        // Ease in (0..4) -> hold glowing hex shield (frames 5..9)!
        if (f.animTime < 0.18) {
          frame = Math.floor((f.animTime / 0.18) * 5);
        } else if (f.shieldImpactTimer > 0) {
          frame = 7 + (Math.floor(this.worldTime * 22) % 3);
        } else {
          frame = 5 + (Math.floor(f.animTime * 8) % 3);
        }
        break;
      }
      case 'attack': {
        sheet = s.kick;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(s.kick.meta.frames.length - 1, Math.floor(p * 11));
        break;
      }
      case 'lowAttack': {
        sheet = s.kick;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(s.kick.meta.frames.length - 1, Math.floor(p * 11));
        tilt = 0.16;
        offsetY = 12;
        // Sweeping blue ground shockwave during active kick frames
        if (p >= 0.3 && p <= 0.78) {
          ctx.save();
          const swx = f.x + f.facing * (78 + (p - 0.3) * 165);
          ctx.globalAlpha = 1 - (p - 0.3) / 0.48;
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.arc(swx, FLOOR_Y - 26, 46, -0.7, 0.9, f.facing === -1);
          ctx.stroke();
          ctx.restore();
        }
        break;
      }
      case 'fireAttack': {
        sheet = s.attack;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(s.attack.meta.frames.length - 1, Math.floor(p * s.attack.meta.frames.length));
        break;
      }
      case 'jurus': {
        sheet = s.jurus;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        if (p < 0.44) {
          frame = Math.min(4, Math.floor((p / 0.44) * 5));
        } else if (p < 0.85) {
          frame = 6; // Intense release pose!
        } else {
          frame = 7;
        }
        // Subtle blue charge aura behind Best
        if (p < 0.85) {
          ctx.save();
          const ag = ctx.createRadialGradient(f.x, f.y - 104, 15, f.x, f.y - 104, 138);
          ag.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
          ag.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = ag;
          ctx.beginPath();
          ctx.arc(f.x, f.y - 104, 138, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        break;
      }
      case 'hurt':
        sheet = s.jump;
        frame = 1;
        tilt = -0.22;
        break;
      case 'ko': {
        sheet = s.ko;
        // Play fall sequence (0..10) smoothly, then loop dizzy stars frames (11..12)
        const fallIdx = Math.floor(f.animTime * 9.5);
        if (fallIdx < 11) {
          frame = fallIdx;
        } else {
          frame = 11 + (Math.floor((f.animTime - 11 / 9.5) * 4.5) % 2);
        }
        tilt = 0;
        offsetY = 0;
        break;
      }
    }

    drawAnchoredFrame(ctx, sheet, frame, f.x, f.y, f.facing, 1, {
      scale: BEST_SCALE,
      tilt,
      offsetY,
      flashWhite: flash,
    });
  }

  private drawMonster(ctx: CanvasRenderingContext2D): void {
    const f = this.monster;
    const s = this.sprites.monster;
    const flash = f.flashTimer > 0;
    const breathing = Math.sin(this.worldTime * 3.6 + 1) * 2.2;

    let sheet = s.walk;
    let frame = 0;
    let tilt = 0;
    let offsetY = 0;

    switch (f.action) {
      case 'idle':
        sheet = s.walk;
        frame = 0;
        offsetY = breathing;
        break;
      case 'walk':
        sheet = s.walk;
        frame = Math.floor(f.animTime * 9.5) % s.walk.meta.frames.length;
        break;
      case 'jump': {
        sheet = s.jump;
        if (f.vy < -360) frame = 1;
        else if (f.vy < -60) frame = 2;
        else if (f.vy < 180) frame = 3;
        else if (f.vy < 520) frame = 4;
        else frame = 5;
        break;
      }
      case 'block': {
        sheet = s.block;
        if (f.animTime < 0.16) frame = 1;
        else if (f.shieldImpactTimer > 0) frame = 3;
        else frame = 2;
        break;
      }
      case 'attack': {
        sheet = s.attack;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(5, Math.floor(p * 6));
        break;
      }
      case 'lowAttack': {
        sheet = s.lowAttack;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(5, Math.floor(p * 6));
        break;
      }
      case 'jurus': {
        sheet = s.jurus;
        const p = f.actionTimer / Math.max(0.01, f.actionDuration);
        frame = Math.min(5, Math.floor(p * 6));
        // Fiery glow telegraph
        ctx.save();
        const ag = ctx.createRadialGradient(f.x, f.y - 115, 22, f.x, f.y - 115, 165);
        ag.addColorStop(0, 'rgba(251, 146, 60, 0.45)');
        ag.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 115, 165, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'hurt':
        sheet = s.jump;
        frame = 0;
        tilt = -0.18;
        break;
      case 'ko': {
        sheet = s.ko;
        // Play dramatic knockback & ground crash (0..4), then rest on dizzy knocked-out pose (5)
        frame = Math.min(s.ko.meta.frames.length - 1, Math.floor(f.animTime * 6.2));
        tilt = 0;
        offsetY = 0;
        break;
      }
    }

    // Monster's original art faces LEFT (nativeFacing = -1)
    drawAnchoredFrame(ctx, sheet, frame, f.x, f.y, f.facing, -1, {
      scale: MONSTER_SCALE,
      tilt,
      offsetY,
      flashWhite: flash,
    });
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D): void {
    const vfxBlast = this.sprites.vfx.blueBlast;
    const vfxBeam = this.sprites.vfx.megaBeam;

    for (const pr of this.projectiles) {
      if (pr.kind === 'megaBeam') {
        const lifeFrac = pr.life / pr.maxLife;
        const beamScaleY = Math.sin(Math.min(1, lifeFrac * 3.2) * (Math.PI / 2)) * 1.18;
        const beamPulse = 1 + Math.sin(this.worldTime * 58) * 0.08;
        const flip = pr.facing === -1 ? -1 : 1;

        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.scale(flip, 1);

        // Continuous energy core beam stretching across screen
        const grad = ctx.createLinearGradient(0, -56 * beamScaleY, 0, 56 * beamScaleY);
        grad.addColorStop(0, 'rgba(14, 165, 233, 0)');
        grad.addColorStop(0.22, 'rgba(56, 189, 248, 0.92)');
        grad.addColorStop(0.5, '#ffffff');
        grad.addColorStop(0.78, 'rgba(56, 189, 248, 0.92)');
        grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, -64 * beamScaleY * beamPulse, pr.w, 128 * beamScaleY * beamPulse);

        // Overlay crisp processed beam flare sprite at palm nozzle!
        const bf = vfxBeam.meta.frames[0];
        ctx.drawImage(
          vfxBeam.image,
          bf.x,
          bf.y,
          bf.w,
          bf.h,
          -20,
          -105 * beamScaleY,
          360,
          210 * beamScaleY
        );

        // Leading starburst head centered on beam axis
        drawAnchoredFrame(ctx, vfxBlast, 2, Math.min(pr.w, 680), 75 * beamScaleY, 1, 1, {
          scale: 1.12 * beamScaleY,
          alpha: 0.92,
        });
        ctx.restore();
      } else if (pr.kind === 'fireBlast') {
        // Warm fiery outer aura + energy projectile core from attached sprite!
        ctx.save();
        const g = ctx.createRadialGradient(pr.x, pr.y, 12, pr.x, pr.y, 76);
        g.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
        g.addColorStop(0.38, 'rgba(251, 191, 36, 0.85)');
        g.addColorStop(0.7, 'rgba(234, 88, 12, 0.55)');
        g.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, 76, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawAnchoredFrame(ctx, vfxBlast, 2, pr.x, pr.y + 54, pr.facing, 1, {
          scale: 0.72,
          tintColor: 'hue-rotate(175deg) saturate(1.85) brightness(1.15)',
        });
      } else if (pr.kind === 'infernoWave') {
        const pulse = 1 + Math.sin(this.worldTime * 28) * 0.08;
        ctx.save();
        const g = ctx.createRadialGradient(pr.x, pr.y, 18, pr.x, pr.y, 108 * pulse);
        g.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
        g.addColorStop(0.45, 'rgba(249, 115, 22, 0.78)');
        g.addColorStop(0.8, 'rgba(185, 28, 28, 0.45)');
        g.addColorStop(1, 'rgba(185, 28, 28, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, 108 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawAnchoredFrame(ctx, vfxBlast, 1, pr.x, pr.y + 79 * pulse, pr.facing, 1, {
          scale: 1.05 * pulse,
          tintColor: 'hue-rotate(168deg) saturate(2.1) brightness(1.08)',
        });
      } else if (pr.kind === 'rockWave') {
        ctx.save();
        ctx.translate(pr.x, FLOOR_Y - 12);
        ctx.fillStyle = '#5c4033';
        ctx.strokeStyle = '#1f1612';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-34, 14);
        ctx.lineTo(-14, -36);
        ctx.lineTo(14, -18);
        ctx.lineTo(36, -42);
        ctx.lineTo(42, 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Red-hot ground crack glow
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-38, 12);
        ctx.lineTo(40, 12);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const pt of this.particles) {
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${ft.size}px "Barlow Condensed", sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#120a08';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
