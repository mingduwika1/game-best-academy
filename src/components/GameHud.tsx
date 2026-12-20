import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onTogglePause: () => void;
  onToggleMute: () => void;
}

export function GameHud({ hud, onTogglePause, onToggleMute }: GameHudProps) {
  const bestPct = Math.max(0, Math.min(100, (hud.bestHp / hud.bestMaxHp) * 100));
  const bestTrailPct = Math.max(bestPct, Math.min(100, (hud.bestDelayedHp / hud.bestMaxHp) * 100));

  const monsterPct = Math.max(0, Math.min(100, (hud.monsterHp / hud.monsterMaxHp) * 100));
  const monsterTrailPct = Math.max(monsterPct, Math.min(100, (hud.monsterDelayedHp / hud.monsterMaxHp) * 100));

  const bestPowerPct =
    hud.bestPowerCooldown <= 0
      ? 100
      : Math.max(0, Math.min(100, (1 - hud.bestPowerCooldown / hud.bestPowerMaxCooldown) * 100));

  const isPaused = hud.phase === 'PAUSED';

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-20 px-3 pt-2 sm:px-6 sm:pt-3"
      style={{
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
      }}
    >
      <div className="mx-auto flex max-w-5xl items-start gap-2 sm:gap-4">
        {/* LEFT: BEST HP BAR */}
        <div className="flex-1 min-w-0">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-base sm:text-xl font-extrabold tracking-wide text-amber-200 drop-shadow-[0_2px_3px_rgba(0,0,0,0.85)] whitespace-nowrap">
                BEST
              </span>
              {/* Round Win Markers (Best of 3) */}
              <div className="flex items-center gap-1" aria-label={`Kemenangan Best: ${hud.bestWins}`}>
                {[0, 1].map((i) => (
                  <span
                    key={i}
                    className={`block h-2.5 w-2.5 rotate-45 border ${
                      i < hud.bestWins
                        ? 'bg-amber-400 border-amber-100 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
                        : 'bg-stone-950/60 border-stone-400/50'
                    }`}
                  />
                ))}
              </div>
            </div>
            <span className="font-mono-num text-[11px] sm:text-xs font-bold text-stone-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {Math.ceil(hud.bestHp)}/{hud.bestMaxHp}
            </span>
          </div>

          <div className="relative h-3.5 sm:h-4.5 w-full overflow-hidden rounded-sm border border-amber-200/50 bg-stone-950/80 shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
            {/* Trailing damage bar */}
            <div
              className="absolute inset-y-0 right-0 bg-red-500/80 transition-[width] duration-100"
              style={{ width: `${bestTrailPct}%` }}
            />
            {/* Active HP bar */}
            <div
              className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-300 via-amber-400 to-rose-600 transition-[width] duration-75"
              style={{ width: `${bestPct}%` }}
            />
          </div>

          {/* Slim Jurus Power 40s meter */}
          <div className="mt-1 flex items-center gap-2">
            <div className="relative h-1.5 flex-1 overflow-hidden rounded-sm bg-stone-950/75 border border-sky-200/25">
              <div
                className={`absolute inset-y-0 left-0 transition-[width] duration-100 ${
                  hud.bestPowerCooldown <= 0
                    ? 'bg-gradient-to-r from-sky-300 to-cyan-200'
                    : 'bg-sky-500/80'
                }`}
                style={{ width: `${bestPowerPct}%` }}
              />
            </div>
            <span className="font-mono-num text-[10px] font-bold text-sky-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] whitespace-nowrap">
              {hud.bestPowerCooldown <= 0 ? 'JURUS SIAP' : `${Math.ceil(hud.bestPowerCooldown)}d`}
            </span>
          </div>
        </div>

        {/* CENTER: TIMER + ROUND */}
        <div className="flex flex-col items-center shrink-0">
          <div className="flex h-10 w-12 sm:h-12 sm:w-16 items-center justify-center rounded-md border border-amber-200/50 bg-stone-950/85 shadow-[0_3px_12px_rgba(0,0,0,0.6)]">
            <span
              className={`font-mono-num text-xl sm:text-3xl font-bold leading-none ${
                hud.roundTimer <= 15 ? 'text-red-400' : 'text-amber-100'
              }`}
            >
              {String(hud.roundTimer).padStart(2, '0')}
            </span>
          </div>
          <span className="mt-0.5 font-display text-[10px] sm:text-xs font-bold tracking-wider text-amber-200/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] whitespace-nowrap">
            RONDE {hud.round}
          </span>
        </div>

        {/* RIGHT: MONSTER HP BAR + QUICK ACTIONS */}
        <div className="flex-1 min-w-0">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="font-mono-num text-[11px] sm:text-xs font-bold text-stone-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {Math.ceil(hud.monsterHp)}/{hud.monsterMaxHp}
            </span>
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1" aria-label={`Kemenangan Monster: ${hud.monsterWins}`}>
                {[0, 1].map((i) => (
                  <span
                    key={i}
                    className={`block h-2.5 w-2.5 rotate-45 border ${
                      i < hud.monsterWins
                        ? 'bg-emerald-400 border-emerald-100 shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                        : 'bg-stone-950/60 border-stone-400/50'
                    }`}
                  />
                ))}
              </div>
              <span className="font-display text-base sm:text-xl font-extrabold tracking-wide text-emerald-300 drop-shadow-[0_2px_3px_rgba(0,0,0,0.85)] whitespace-nowrap">
                MONSTER
              </span>
            </div>
          </div>

          <div className="relative h-3.5 sm:h-4.5 w-full overflow-hidden rounded-sm border border-emerald-200/45 bg-stone-950/80 shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
            <div
              className="absolute inset-y-0 left-0 bg-orange-500/80 transition-[width] duration-100"
              style={{ width: `${monsterTrailPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-gradient-to-r from-lime-400 via-emerald-500 to-teal-600 transition-[width] duration-75"
              style={{ width: `${monsterPct}%` }}
            />
          </div>

          <div className="mt-1 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={hud.muted ? 'Nyalakan suara' : 'Matikan suara'}
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md border border-stone-200/20 bg-stone-950/65 text-stone-200 transition-colors hover:bg-stone-900"
            >
              {hud.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onTogglePause}
              aria-label={isPaused ? 'Lanjutkan' : 'Jeda'}
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md border border-stone-200/20 bg-stone-950/65 text-stone-200 transition-colors hover:bg-stone-900"
            >
              {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Live Combo / Special Move Callout */}
      {hud.bestCombo >= 2 && hud.phase === 'PLAYING' && (
        <div className="mt-1 ml-2 sm:ml-8">
          <p className="font-display text-2xl sm:text-3xl font-extrabold italic tracking-wide text-amber-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
            {hud.bestCombo} HIT KOMBO!
          </p>
        </div>
      )}
    </div>
  );
}
