import { Smartphone, Maximize2 } from 'lucide-react';

interface RotateOverlayProps {
  onDismiss: () => void;
}

export function RotateOverlay({ onDismiss }: RotateOverlayProps) {
  const handleForceLandscape = async () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        await el.requestFullscreen();
      }
    } catch {
      // fullscreen may be blocked in embedded previews
    }
    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (orient && typeof orient.lock === 'function') {
        await orient.lock('landscape');
      }
    } catch {
      // orientation lock not supported on all mobile browsers (e.g. iOS Safari)
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#140d0a]/96 px-6 text-center backdrop-blur-md">
      <div className="animate-phone-rotate mb-6 flex h-20 w-20 items-center justify-center rounded-2xl border border-amber-400/40 bg-stone-900/90 text-amber-300">
        <Smartphone className="h-10 w-10" strokeWidth={1.8} />
      </div>

      <h2 className="font-display text-3xl font-extrabold tracking-wide text-stone-100 text-balance">
        Putar HP ke Posisi Landscape
      </h2>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-stone-300">
        Agar arena pertarungan luas dan tombol kontrol nyaman digunakan di kedua ibu jari, gunakan tampilan mendatar.
      </p>

      <div className="mt-6 flex flex-col items-center gap-3 w-full max-w-xs">
        <button
          type="button"
          onClick={handleForceLandscape}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-bold text-stone-950 transition-colors hover:bg-amber-300 whitespace-nowrap"
        >
          <Maximize2 className="h-4 w-4" />
          Aktifkan Layar Landscape
        </button>

        <button
          type="button"
          onClick={onDismiss}
          className="px-4 py-2 text-xs font-medium text-stone-400 underline underline-offset-4 transition-colors hover:text-stone-200 whitespace-nowrap"
        >
          Lanjutkan Portrait
        </button>
      </div>
    </div>
  );
}
