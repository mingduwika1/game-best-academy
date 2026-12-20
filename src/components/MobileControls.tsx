import { useCallback, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Flame,
  Shield,
  Zap,
} from 'lucide-react';
import type { FighterGameEngine } from '../game/engine';

interface MobileControlsProps {
  engine: FighterGameEngine | null;
  powerCooldown: number;
  powerMaxCooldown: number;
  isRunning: boolean;
  isBlocking: boolean;
}

type ControlKey = 'left' | 'right' | 'up' | 'down' | 'attack' | 'power';

export function MobileControls({
  engine,
  powerCooldown,
  powerMaxCooldown,
  isRunning,
  isBlocking,
}: MobileControlsProps) {
  const [active, setActive] = useState<Record<ControlKey, boolean>>({
    left: false,
    right: false,
    up: false,
    down: false,
    attack: false,
    power: false,
  });

  const press = useCallback(
    (key: ControlKey, e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture issues
      }
      setActive((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      engine?.setControl(key, true);
    },
    [engine]
  );

  const release = useCallback(
    (key: ControlKey, e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setActive((prev) => (!prev[key] ? prev : { ...prev, [key]: false }));
      engine?.setControl(key, false);
    },
    [engine]
  );

  const powerReady = powerCooldown <= 0.05;
  const cdRatio = powerReady ? 1 : 1 - powerCooldown / Math.max(1, powerMaxCooldown);
  const cdSeconds = Math.ceil(powerCooldown);
  const ringR = 26;
  const ringC = 2 * Math.PI * ringR;
  const dashOffset = ringC * (1 - cdRatio);

  const dpadBtn = (isOn: boolean, extra = '') =>
    `arcade-btn flex items-center justify-center rounded-xl border text-stone-100 backdrop-blur-sm select-none ${
      isOn
        ? 'bg-amber-400/90 border-amber-200 text-stone-950 shadow-[0_0_14px_rgba(251,191,36,0.55)]'
        : 'bg-stone-950/55 border-stone-200/25 hover:bg-stone-900/70'
    } ${extra}`;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-3 pb-2.5 sm:px-6 sm:pb-4"
      style={{
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        paddingBottom: 'max(0.6rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Left thumb cluster: compact arcade D-Pad */}
      <div className="pointer-events-auto flex flex-col items-center gap-1.5">
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <div />
          <button
            type="button"
            aria-label="Lompat"
            data-active={active.up}
            onPointerDown={(e) => press('up', e)}
            onPointerUp={(e) => release('up', e)}
            onPointerCancel={(e) => release('up', e)}
            className={`${dpadBtn(active.up)} h-11 w-11 sm:h-12 sm:w-12`}
          >
            <ArrowUp className="h-5 w-5" strokeWidth={2.6} />
          </button>
          <div />

          <button
            type="button"
            aria-label="Mundur"
            data-active={active.left}
            onPointerDown={(e) => press('left', e)}
            onPointerUp={(e) => release('left', e)}
            onPointerCancel={(e) => release('left', e)}
            className={`${dpadBtn(active.left)} h-11 w-11 sm:h-12 sm:w-12`}
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2.6} />
          </button>

          <button
            type="button"
            aria-label="Tahan Serangan"
            data-active={active.down}
            onPointerDown={(e) => press('down', e)}
            onPointerUp={(e) => release('down', e)}
            onPointerCancel={(e) => release('down', e)}
            className={`${dpadBtn(active.down || isBlocking, active.down || isBlocking ? '!bg-sky-500/85 !border-sky-200 !text-white' : '')} h-11 w-11 sm:h-12 sm:w-12`}
          >
            {active.down || isBlocking ? (
              <Shield className="h-5 w-5" strokeWidth={2.4} />
            ) : (
              <ArrowDown className="h-5 w-5" strokeWidth={2.6} />
            )}
          </button>

          <button
            type="button"
            aria-label="Jalan atau tahan untuk Lari"
            data-active={active.right}
            onPointerDown={(e) => press('right', e)}
            onPointerUp={(e) => release('right', e)}
            onPointerCancel={(e) => release('right', e)}
            className={`${dpadBtn(active.right, isRunning ? '!bg-amber-400 !border-amber-100 !text-stone-950 shadow-[0_0_16px_rgba(251,191,36,0.7)]' : '')} h-11 w-11 sm:h-12 sm:w-12 relative`}
          >
            <ArrowRight className="h-5 w-5" strokeWidth={2.6} />
            {isRunning && (
              <span className="absolute -top-4 left-1/2 -translate-x-1/2 font-display text-[10px] font-bold tracking-wider text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] whitespace-nowrap">
                LARI
              </span>
            )}
          </button>
        </div>

        {/* Quiet inline key hint visible on desktop/wide screens */}
        <p className="hidden md:block text-[10px] text-stone-300/80 tracking-wide whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          WASD / Panah · Tahan Kanan: Lari
        </p>
      </div>

      {/* Right thumb cluster: Power (Jurus 40s) + Attack (Serang) */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5">
        <div className="flex items-end gap-3 sm:gap-4">
          {/* POWER / JURUS Button with 40s SVG progress ring */}
          <button
            type="button"
            aria-label={powerReady ? 'Keluarkan Jurus Power' : `Power siap dalam ${cdSeconds} detik`}
            data-active={active.power}
            onPointerDown={(e) => press('power', e)}
            onPointerUp={(e) => release('power', e)}
            onPointerCancel={(e) => release('power', e)}
            className={`arcade-btn relative flex h-[60px] w-[60px] sm:h-[66px] sm:w-[66px] flex-col items-center justify-center rounded-full border backdrop-blur-sm ${
              powerReady
                ? 'bg-sky-500/85 border-sky-200 text-white shadow-[0_0_20px_rgba(56,189,248,0.6)]'
                : 'bg-stone-950/65 border-stone-400/30 text-stone-300'
            }`}
          >
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
              viewBox="0 0 60 60"
            >
              <circle
                cx="30"
                cy="30"
                r={ringR}
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="3.5"
              />
              <circle
                cx="30"
                cy="30"
                r={ringR}
                fill="none"
                stroke={powerReady ? '#bae6fd' : '#38bdf8'}
                strokeWidth="3.5"
                strokeDasharray={ringC}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            </svg>
            <Zap
              className={`h-4 w-4 sm:h-5 sm:w-5 ${powerReady ? 'text-white fill-white/80' : 'text-sky-400/70'}`}
              strokeWidth={2.4}
            />
            <span className="font-mono-num text-[10px] font-bold leading-none mt-0.5 whitespace-nowrap">
              {powerReady ? 'JURUS' : `${cdSeconds}d`}
            </span>
          </button>

          {/* ATTACK Button */}
          <button
            type="button"
            aria-label="Serang"
            data-active={active.attack}
            onPointerDown={(e) => press('attack', e)}
            onPointerUp={(e) => release('attack', e)}
            onPointerCancel={(e) => release('attack', e)}
            className={`arcade-btn flex h-[64px] w-[64px] sm:h-[70px] sm:w-[70px] flex-col items-center justify-center rounded-full border-2 backdrop-blur-sm ${
              active.attack
                ? 'bg-amber-400 border-amber-100 text-stone-950 shadow-[0_0_22px_rgba(251,191,36,0.75)]'
                : 'bg-red-700/85 border-amber-300/80 text-white shadow-[0_4px_18px_rgba(127,29,29,0.55)] hover:bg-red-600/90'
            }`}
          >
            <Flame className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={2.4} />
            <span className="font-display text-[11px] font-bold tracking-wider leading-none mt-0.5 whitespace-nowrap">
              SERANG
            </span>
          </button>
        </div>

        {/* Quiet combo hint visible on desktop/wide screens */}
        <p className="hidden md:block text-[10px] text-stone-300/80 tracking-wide whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          J/Spasi: Serang · K: Jurus · Maju+Serang: Api · Bawah+Serang: Bawah
        </p>
      </div>
    </div>
  );
}
