import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MobileControls } from './components/MobileControls';
import { RotateOverlay } from './components/RotateOverlay';
import { FighterGameEngine } from './game/engine';
import { loadSpriteBank } from './game/sprites';
import type { Difficulty, HudSnapshot, StageId } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'TITLE_MENU',
  stage: 'sunset',
  difficulty: 'normal',
  round: 1,
  roundTimer: 99,
  bestHp: 100,
  bestMaxHp: 100,
  bestDelayedHp: 100,
  bestWins: 0,
  bestPowerCooldown: 0,
  bestPowerMaxCooldown: 40,
  bestCombo: 0,
  bestRunning: false,
  bestBlocking: false,
  monsterHp: 115,
  monsterMaxHp: 115,
  monsterDelayedHp: 115,
  monsterWins: 0,
  monsterPowerCooldown: 0,
  monsterPowerMaxCooldown: 40,
  monsterCombo: 0,
  bannerText: '',
  bannerSub: '',
  matchWinner: null,
  lastCallout: '',
  lastCalloutId: 0,
  stats: {
    wins: 0,
    losses: 0,
    bestStreak: 0,
    currentStreak: 0,
    maxCombo: 0,
    totalDamageDealt: 0,
    roundsWon: 0,
  },
  muted: false,
};

function isPortraitPhone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth && window.innerWidth < 900;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FighterGameEngine | null>(null);

  const [loadPct, setLoadPct] = useState(0);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [portraitWarn, setPortraitWarn] = useState(isPortraitPhone);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  // Track orientation / resize for mobile auto-landscape prompt
  useEffect(() => {
    const checkOrient = () => {
      const portrait = isPortraitPhone();
      setPortraitWarn(portrait);
      if (!portrait) setPortraitDismissed(false);
    };
    window.addEventListener('resize', checkOrient);
    window.addEventListener('orientationchange', checkOrient);
    return () => {
      window.removeEventListener('resize', checkOrient);
      window.removeEventListener('orientationchange', checkOrient);
    };
  }, []);

  // Load cleaned normalized sprites & boot fighting game engine
  useEffect(() => {
    let active = true;
    let engine: FighterGameEngine | null = null;

    loadSpriteBank((pct) => {
      if (active) setLoadPct(pct);
    })
      .then((sprites) => {
        if (!active || !canvasRef.current) return;
        engine = new FighterGameEngine(canvasRef.current, sprites, (snap) => {
          if (active) setHud(snap);
        });
        engineRef.current = engine;
        engine.startLoop();
        setReady(true);
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : 'Gagal memuat aset game.');
      });

    return () => {
      active = false;
      engine?.stopLoop();
      engineRef.current = null;
    };
  }, []);

  // Desktop keyboard controls
  useEffect(() => {
    const mapKey = (e: KeyboardEvent): 'left' | 'right' | 'up' | 'down' | 'attack' | 'power' | null => {
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          return 'left';
        case 'ArrowRight':
        case 'KeyD':
          return 'right';
        case 'ArrowUp':
        case 'KeyW':
          return 'up';
        case 'ArrowDown':
        case 'KeyS':
          return 'down';
        case 'KeyJ':
        case 'KeyZ':
        case 'Space':
          return 'attack';
        case 'KeyK':
        case 'KeyX':
        case 'KeyE':
          return 'power';
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (hud.phase === 'PLAYING' || hud.phase === 'PAUSED') {
          e.preventDefault();
          engine.togglePause();
        }
        return;
      }
      if (e.code === 'KeyM') {
        engine.toggleMute();
        return;
      }
      if (e.code === 'Enter' && (hud.phase === 'TITLE_MENU' || hud.phase === 'MATCH_OVER')) {
        e.preventDefault();
        engine.startMatch();
        return;
      }

      const ctrl = mapKey(e);
      if (ctrl) {
        e.preventDefault();
        if (!e.repeat || ctrl === 'left' || ctrl === 'right' || ctrl === 'down') {
          engine.setControl(ctrl, true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const ctrl = mapKey(e);
      if (ctrl) {
        e.preventDefault();
        engine.setControl(ctrl, false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [hud.phase]);

  const handleStartMatch = useCallback(async () => {
    // On touch mobile devices, politely attempt fullscreen landscape lock on Start!
    if ('ontouchstart' in window && window.innerWidth < 1024) {
      try {
        const el = document.documentElement;
        if (el.requestFullscreen && !document.fullscreenElement) {
          await el.requestFullscreen();
        }
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (orient && typeof orient.lock === 'function') {
          await orient.lock('landscape');
        }
      } catch {
        // safe fallback on browsers that disallow orientation lock
      }
    }
    engineRef.current?.startMatch();
  }, []);

  const handleSetStage = useCallback((stage: StageId) => {
    engineRef.current?.setStage(stage);
  }, []);

  const handleSetDifficulty = useCallback((diff: Difficulty) => {
    engineRef.current?.setDifficulty(diff);
  }, []);

  const showControls =
    ready && (hud.phase === 'PLAYING' || hud.phase === 'ROUND_INTRO');

  const showHud =
    ready && hud.phase !== 'TITLE_MENU';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#140d0a] text-stone-100">
      {/* Live 60fps Canvas Arena */}
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
      />

      {/* Loading Screen */}
      {!ready && !loadError && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#140d0a] px-6 text-center">
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-wider text-amber-300">
            BEST vs MONSTER
          </h1>
          <div className="mt-5 h-2 w-60 overflow-hidden rounded-full bg-stone-800">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-sky-400 transition-[width] duration-150"
              style={{ width: `${loadPct}%` }}
            />
          </div>
          <p className="mt-2 font-mono-num text-xs text-stone-400">
            Memuat karakter {loadPct}%
          </p>
        </div>
      )}

      {loadError && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#140d0a] px-6 text-center">
          <p className="text-base font-semibold text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-amber-400 px-5 py-2 text-sm font-bold text-stone-950"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* TITLE MENU (Floating cleanly over live arena) */}
      {ready && hud.phase === 'TITLE_MENU' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-gradient-to-b from-black/65 via-black/35 to-black/75 px-4 py-5 sm:py-8">
          {/* Top quiet stats line */}
          <div className="flex items-center gap-3 text-xs text-stone-200/85">
            <span>Menang: <strong className="font-mono-num text-amber-300">{hud.stats.wins}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Streak Terbaik: <strong className="font-mono-num text-amber-300">{hud.stats.bestStreak}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Rekor Kombo: <strong className="font-mono-num text-sky-300">{hud.stats.maxCombo}</strong></span>
          </div>

          {/* Center Title + Primary Start CTA + Selectors */}
          <div className="flex flex-col items-center text-center max-w-xl">
            <h1 className="font-display text-5xl sm:text-7xl font-extrabold italic leading-none tracking-tight text-stone-50 drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)] text-balance">
              <span className="text-amber-300">BEST</span>{' '}
              <span className="text-stone-200 text-3xl sm:text-5xl not-italic mx-1">VS</span>{' '}
              <span className="text-emerald-400">MONSTER</span>
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-stone-200/90 max-w-md drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
              Pertarungan arcade 2D cepat. Kuasai lari, perisai, serangan api, serangan bawah, dan jurus setiap 40 detik.
            </p>

            {/* Stage & Difficulty selectors */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-stone-950/75 p-1 backdrop-blur-sm border border-stone-200/15">
                {([
                  ['sunset', 'Kuil Senja'],
                  ['night', 'Atap Malam'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSetStage(id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      hud.stage === id
                        ? 'bg-amber-400 text-stone-950'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-stone-950/75 p-1 backdrop-blur-sm border border-stone-200/15">
                {([
                  ['mudah', 'Mudah'],
                  ['normal', 'Normal'],
                  ['sulit', 'Sulit'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSetDifficulty(id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      hud.difficulty === id
                        ? 'bg-emerald-400 text-stone-950'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartMatch}
              className="mt-5 rounded-xl border-2 border-amber-200 bg-gradient-to-b from-amber-400 to-amber-500 px-10 py-3 font-display text-2xl font-extrabold tracking-wider text-stone-950 shadow-[0_6px_24px_rgba(245,158,11,0.45)] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] whitespace-nowrap"
            >
              Mulai Bertarung
            </button>
          </div>

          {/* Bottom compact control reference (unboxed clean typography) */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-stone-200/85 text-center">
            <span>↑ Lompat</span>
            <span aria-hidden="true">·</span>
            <span>→ Jalan / Tahan Lari</span>
            <span aria-hidden="true">·</span>
            <span>↓ Tahan Serangan</span>
            <span aria-hidden="true">·</span>
            <span>← Mundur</span>
            <span aria-hidden="true">·</span>
            <span>Maju + Serang: Api</span>
            <span aria-hidden="true">·</span>
            <span>Bawah + Serang: Sapuan</span>
            <span aria-hidden="true">·</span>
            <span>Jurus: tiap 40 detik</span>
          </div>
        </div>
      )}

      {/* ACTIVE HUD */}
      {showHud && (
        <GameHud
          hud={hud}
          onTogglePause={() => engineRef.current?.togglePause()}
          onToggleMute={() => engineRef.current?.toggleMute()}
        />
      )}

      {/* ROUND / KO BANNER */}
      {hud.bannerText && (hud.phase === 'ROUND_INTRO' || hud.phase === 'ROUND_END') && (
        <div
          key={`${hud.phase}-${hud.bannerText}`}
          className="animate-banner-pop pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center px-4 text-center"
        >
          <p className="font-display text-6xl sm:text-8xl font-extrabold italic tracking-wide text-amber-300 drop-shadow-[0_6px_16px_rgba(0,0,0,0.92)]">
            {hud.bannerText}
          </p>
          {hud.bannerSub && (
            <p className="mt-1 font-display text-xl sm:text-2xl font-bold tracking-widest text-stone-100 drop-shadow-[0_3px_8px_rgba(0,0,0,0.92)]">
              {hud.bannerSub}
            </p>
          )}
        </div>
      )}

      {/* MOBILE & DESKTOP ON-SCREEN CONTROLS */}
      {showControls && (
        <MobileControls
          engine={engineRef.current}
          powerCooldown={hud.bestPowerCooldown}
          powerMaxCooldown={hud.bestPowerMaxCooldown}
          isRunning={hud.bestRunning}
          isBlocking={hud.bestBlocking}
        />
      )}

      {/* PAUSE MENU */}
      {hud.phase === 'PAUSED' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
          <div className="flex w-full max-w-xs flex-col items-center rounded-2xl border border-stone-200/20 bg-stone-950/95 p-6 text-center shadow-2xl">
            <h2 className="font-display text-4xl font-extrabold tracking-wide text-amber-300">
              Dijeda
            </h2>
            <p className="mt-1 text-xs text-stone-400">
              Ronde {hud.round} · Skor Best {hud.bestWins} - {hud.monsterWins} Monster
            </p>

            <div className="mt-5 flex w-full flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-300 transition-colors"
              >
                Lanjutkan
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.startMatch()}
                className="w-full rounded-lg border border-stone-200/20 bg-stone-900 py-2.5 text-sm font-semibold text-stone-100 hover:bg-stone-800 transition-colors"
              >
                Ulangi Pertandingan
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.backToMenu()}
                className="w-full rounded-lg py-2 text-xs font-medium text-stone-400 hover:text-stone-200 transition-colors"
              >
                Kembali ke Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MATCH OVER / VICTORY MODAL */}
      {hud.phase === 'MATCH_OVER' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-amber-200/30 bg-stone-950/95 p-6 text-center shadow-2xl">
            <h2
              className={`font-display text-5xl font-extrabold italic tracking-wide ${
                hud.matchWinner === 'best' ? 'text-amber-300' : 'text-red-400'
              }`}
            >
              {hud.matchWinner === 'best' ? 'KEMENANGAN!' : 'KALAH!'}
            </h2>
            <p className="mt-1 text-sm text-stone-300">
              Skor Akhir: Best {hud.bestWins} — {hud.monsterWins} Monster
            </p>

            <div className="mt-4 flex items-center justify-center gap-4 text-xs text-stone-300">
              <div>
                <p className="font-mono-num text-lg font-bold text-amber-300">{hud.stats.wins}</p>
                <p className="text-[11px] text-stone-400">Menang</p>
              </div>
              <span className="h-7 w-px bg-stone-800" aria-hidden="true" />
              <div>
                <p className="font-mono-num text-lg font-bold text-sky-300">{hud.stats.maxCombo}</p>
                <p className="text-[11px] text-stone-400">Kombo Maks</p>
              </div>
              <span className="h-7 w-px bg-stone-800" aria-hidden="true" />
              <div>
                <p className="font-mono-num text-lg font-bold text-emerald-300">{hud.stats.bestStreak}</p>
                <p className="text-[11px] text-stone-400">Streak</p>
              </div>
            </div>

            <div className="mt-6 flex w-full flex-col gap-2.5">
              <button
                type="button"
                onClick={handleStartMatch}
                className="w-full rounded-lg bg-amber-400 py-2.5 font-display text-xl font-extrabold tracking-wide text-stone-950 hover:bg-amber-300 transition-colors"
              >
                Main Lagi
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.backToMenu()}
                className="w-full rounded-lg py-2 text-xs font-medium text-stone-400 hover:text-stone-200 transition-colors"
              >
                Kembali ke Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUTO-LANDSCAPE PROMPT FOR PORTRAIT PHONES */}
      {portraitWarn && !portraitDismissed && (
        <RotateOverlay onDismiss={() => setPortraitDismissed(true)} />
      )}
    </div>
  );
}
