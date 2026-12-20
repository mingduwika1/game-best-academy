import type { SpriteManifest, SpriteSheetMeta } from './types';

export interface LoadedSheet {
  image: HTMLImageElement;
  meta: SpriteSheetMeta;
}

export interface SpriteBank {
  best: {
    walk: LoadedSheet;
    jump: LoadedSheet;
    kick: LoadedSheet;
    block: LoadedSheet;
    jurus: LoadedSheet;
    attack: LoadedSheet;
    ko: LoadedSheet;
  };
  monster: {
    walk: LoadedSheet;
    jump: LoadedSheet;
    attack: LoadedSheet;
    lowAttack: LoadedSheet;
    block: LoadedSheet;
    jurus: LoadedSheet;
    ko: LoadedSheet;
  };
  vfx: {
    blueBlast: LoadedSheet;
    megaBeam: LoadedSheet;
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat sprite: ${src}`));
    img.src = src;
  });
}

export async function loadSpriteBank(onProgress?: (pct: number) => void): Promise<SpriteBank> {
  const res = await fetch('/sprites/manifest.json');
  if (!res.ok) throw new Error('Gagal memuat manifest sprite.');
  const manifest: SpriteManifest = await res.json();

  const entries: Array<[string, SpriteSheetMeta]> = [
    ['best.walk', manifest.best.walk],
    ['best.jump', manifest.best.jump],
    ['best.kick', manifest.best.kick],
    ['best.block', manifest.best.block],
    ['best.jurus', manifest.best.jurus],
    ['best.attack', manifest.best.attack],
    ['best.ko', manifest.best.ko],
    ['monster.walk', manifest.monster.walk],
    ['monster.jump', manifest.monster.jump],
    ['monster.attack', manifest.monster.attack],
    ['monster.lowAttack', manifest.monster.lowAttack],
    ['monster.block', manifest.monster.block],
    ['monster.jurus', manifest.monster.jurus],
    ['monster.ko', manifest.monster.ko],
    ['vfx.blueBlast', manifest.vfx.blueBlast],
    ['vfx.megaBeam', manifest.vfx.megaBeam],
  ];

  let done = 0;
  const loaded = new Map<string, LoadedSheet>();

  await Promise.all(
    entries.map(async ([key, meta]) => {
      const image = await loadImage(meta.file);
      loaded.set(key, { image, meta });
      done++;
      if (onProgress) onProgress(Math.round((done / entries.length) * 100));
    })
  );

  return {
    best: {
      walk: loaded.get('best.walk')!,
      jump: loaded.get('best.jump')!,
      kick: loaded.get('best.kick')!,
      block: loaded.get('best.block')!,
      jurus: loaded.get('best.jurus')!,
      attack: loaded.get('best.attack')!,
      ko: loaded.get('best.ko')!,
    },
    monster: {
      walk: loaded.get('monster.walk')!,
      jump: loaded.get('monster.jump')!,
      attack: loaded.get('monster.attack')!,
      lowAttack: loaded.get('monster.lowAttack')!,
      block: loaded.get('monster.block')!,
      jurus: loaded.get('monster.jurus')!,
      ko: loaded.get('monster.ko')!,
    },
    vfx: {
      blueBlast: loaded.get('vfx.blueBlast')!,
      megaBeam: loaded.get('vfx.megaBeam')!,
    },
  };
}

export interface DrawFrameOptions {
  scale?: number;
  tilt?: number; // radians, applied around feet anchor
  offsetY?: number;
  alpha?: number;
  flashWhite?: boolean;
  tintColor?: string;
}

/**
 * Draw a sprite frame anchored strictly by its normalized torso center (anchorX)
 * and bottom feet baseline (anchorY) so character height & feet position stay 100% stable!
 */
export function drawAnchoredFrame(
  ctx: CanvasRenderingContext2D,
  sheet: LoadedSheet,
  frameIndex: number,
  worldX: number,
  worldY: number,
  facing: 1 | -1,
  nativeFacing: 1 | -1,
  opts: DrawFrameOptions = {}
): void {
  const frames = sheet.meta.frames;
  if (frames.length === 0) return;
  const idx = ((Math.floor(frameIndex) % frames.length) + frames.length) % frames.length;
  const f = frames[idx];

  const scale = opts.scale ?? 1;
  const tilt = opts.tilt ?? 0;
  const offsetY = opts.offsetY ?? 0;
  const flipX = facing !== nativeFacing ? -1 : 1;

  ctx.save();
  ctx.translate(worldX, worldY + offsetY);
  if (tilt !== 0) ctx.rotate(tilt * facing);
  ctx.scale(flipX * scale, scale);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;

  if (opts.flashWhite) {
    ctx.filter = 'brightness(2.2) contrast(1.1)';
  } else if (opts.tintColor) {
    ctx.filter = opts.tintColor;
  }

  ctx.drawImage(
    sheet.image,
    f.x,
    f.y,
    f.w,
    f.h,
    -f.anchorX,
    -f.anchorY,
    f.w,
    f.h
  );

  ctx.restore();
}
