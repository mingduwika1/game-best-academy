import type { StageId } from './types';

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const FLOOR_Y = 586;

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  phase: number;
}

const motes: AmbientMote[] = Array.from({ length: 28 }, (_, i) => ({
  x: ((i * 97) % WORLD_W),
  y: ((i * 61) % (FLOOR_Y - 40)) + 20,
  vx: 18 + (i % 5) * 9,
  vy: 14 + (i % 4) * 7,
  size: 4 + (i % 4) * 2,
  rot: i * 0.7,
  rotSpeed: (i % 2 === 0 ? 1 : -1) * (1.2 + (i % 3) * 0.5),
  phase: i * 0.9,
}));

export function drawArena(
  ctx: CanvasRenderingContext2D,
  stage: StageId,
  time: number,
  cameraOffsetX: number,
  energyTint: { blue: number; fire: number; dim: number }
): void {
  const isNight = stage === 'night';

  // 1. Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
  if (isNight) {
    sky.addColorStop(0, '#070b1a');
    sky.addColorStop(0.42, '#111b36');
    sky.addColorStop(0.78, '#23284a');
    sky.addColorStop(1, '#3b2d47');
  } else {
    sky.addColorStop(0, '#2c1926');
    sky.addColorStop(0.32, '#7b2c32');
    sky.addColorStop(0.64, '#d16134');
    sky.addColorStop(0.88, '#f0a64b');
    sky.addColorStop(1, '#f7d27e');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_W, FLOOR_Y + 8);

  // Subtle stars at night
  if (isNight) {
    ctx.save();
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 173 + 41) % WORLD_W);
      const sy = ((i * 89 + 17) % 260) + 18;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * (1.2 + (i % 4) * 0.4) + i));
      ctx.globalAlpha = tw * 0.8;
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(sx, sy, i % 5 === 0 ? 2.6 : 1.7, i % 5 === 0 ? 2.6 : 1.7);
    }
    ctx.restore();
  }

  // 2. Sun / Moon disc with atmospheric halo
  const orbX = WORLD_W * 0.5 - cameraOffsetX * 0.08;
  const orbY = isNight ? 168 : 265;
  const haloR = isNight ? 165 : 225;
  const halo = ctx.createRadialGradient(orbX, orbY, 20, orbX, orbY, haloR);
  if (isNight) {
    halo.addColorStop(0, 'rgba(226, 232, 240, 0.55)');
    halo.addColorStop(0.38, 'rgba(148, 163, 184, 0.16)');
    halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
  } else {
    halo.addColorStop(0, 'rgba(255, 244, 204, 0.95)');
    halo.addColorStop(0.32, 'rgba(251, 191, 36, 0.45)');
    halo.addColorStop(0.7, 'rgba(234, 88, 12, 0.14)');
    halo.addColorStop(1, 'rgba(234, 88, 12, 0)');
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(orbX, orbY, haloR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isNight ? '#eef2ff' : '#fff7d6';
  ctx.beginPath();
  ctx.arc(orbX, orbY, isNight ? 58 : 78, 0, Math.PI * 2);
  ctx.fill();

  // Soft drifting clouds
  ctx.save();
  ctx.fillStyle = isNight ? 'rgba(148, 163, 184, 0.09)' : 'rgba(255, 237, 213, 0.22)';
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 380 + time * (8 + i * 2) - cameraOffsetX * 0.1) % (WORLD_W + 320)) - 160;
    const cy = 120 + (i % 3) * 58;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 120 + (i % 2) * 40, 18 + (i % 2) * 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Distant mountain silhouettes (parallax)
  drawMountainRange(
    ctx,
    cameraOffsetX * 0.14,
    isNight ? '#161b33' : '#6c2a30',
    FLOOR_Y - 125,
    [
      [0, 100], [180, -35], [340, 28], [520, -68], [720, 15],
      [900, -52], [1100, 12], [1280, -25], [1480, 90],
    ]
  );
  drawMountainRange(
    ctx,
    cameraOffsetX * 0.24,
    isNight ? '#0f1426' : '#4a1d25',
    FLOOR_Y - 82,
    [
      [0, 90], [140, -10], [310, 42], [490, -28], [670, 34],
      [860, -18], [1040, 38], [1220, -12], [1440, 72],
    ]
  );

  // 4. Midground Pagoda Shrine Silhouette
  const shrineX = WORLD_W * 0.5 - cameraOffsetX * 0.34;
  drawPagoda(ctx, shrineX, FLOOR_Y - 58, isNight);

  // 5. Flanking dojo pavilions / curved pillars / wooden railing
  const railShift = -cameraOffsetX * 0.52;
  drawCourtyardBack(ctx, railShift, time, isNight);

  // 6. Subtle atmospheric horizon mist separating background from fighters (high readability!)
  const mist = ctx.createLinearGradient(0, FLOOR_Y - 170, 0, FLOOR_Y + 4);
  if (isNight) {
    mist.addColorStop(0, 'rgba(30, 41, 72, 0)');
    mist.addColorStop(1, 'rgba(42, 54, 88, 0.45)');
  } else {
    mist.addColorStop(0, 'rgba(247, 198, 120, 0)');
    mist.addColorStop(1, 'rgba(255, 224, 166, 0.38)');
  }
  ctx.fillStyle = mist;
  ctx.fillRect(0, FLOOR_Y - 170, WORLD_W, 174);

  // 7. Perspective stone arena deck / fighting floor
  const deckGrad = ctx.createLinearGradient(0, FLOOR_Y - 24, 0, WORLD_H);
  if (isNight) {
    deckGrad.addColorStop(0, '#3a4152');
    deckGrad.addColorStop(0.14, '#2b3040');
    deckGrad.addColorStop(0.55, '#1d2230');
    deckGrad.addColorStop(1, '#12151f');
  } else {
    deckGrad.addColorStop(0, '#c89b6e');
    deckGrad.addColorStop(0.14, '#9b6b43');
    deckGrad.addColorStop(0.55, '#6e452a');
    deckGrad.addColorStop(1, '#3d2415');
  }
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, FLOOR_Y - 20, WORLD_W, WORLD_H - FLOOR_Y + 20);

  // Gold/stone edge curb along back of floor
  ctx.fillStyle = isNight ? '#525b70' : '#d6b07c';
  ctx.fillRect(0, FLOOR_Y - 20, WORLD_W, 5);
  ctx.fillStyle = isNight ? '#1e2433' : '#57331d';
  ctx.fillRect(0, FLOOR_Y - 15, WORLD_W, 3);

  // Perspective tile lines
  ctx.save();
  ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.45)' : 'rgba(61, 36, 21, 0.35)';
  ctx.lineWidth = 2;
  const vanishX = WORLD_W * 0.5 - cameraOffsetX * 0.35;
  const vanishY = FLOOR_Y - 210;
  for (let i = -8; i <= 8; i++) {
    const bx = vanishX + i * 135;
    ctx.beginPath();
    ctx.moveTo(vanishX + i * 68, FLOOR_Y - 14);
    ctx.lineTo(bx + i * 32, WORLD_H + 10);
    ctx.stroke();
  }
  // Horizontal floor bands
  [0, 26, 62, 108].forEach((dy) => {
    ctx.beginPath();
    ctx.moveTo(0, FLOOR_Y - 2 + dy);
    ctx.lineTo(WORLD_W, FLOOR_Y - 2 + dy);
    ctx.stroke();
  });

  // Painted center arena emblem ring
  ctx.save();
  ctx.translate(WORLD_W * 0.5 - cameraOffsetX * 0.65, FLOOR_Y + 28);
  ctx.scale(1, 0.22);
  ctx.strokeStyle = isNight ? 'rgba(226, 232, 240, 0.16)' : 'rgba(255, 235, 185, 0.28)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(0, 0, 220, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = isNight ? 'rgba(96, 165, 250, 0.18)' : 'rgba(185, 28, 28, 0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 175, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Dynamic energy floor reflections (reacts to blue jurus beam & fiery blasts!)
  if (energyTint.blue > 0.01) {
    const g = ctx.createLinearGradient(0, FLOOR_Y - 24, 0, FLOOR_Y + 86);
    g.addColorStop(0, `rgba(56, 189, 248, ${0.32 * energyTint.blue})`);
    g.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, FLOOR_Y - 24, WORLD_W, 110);
  }
  if (energyTint.fire > 0.01) {
    const g = ctx.createLinearGradient(0, FLOOR_Y - 24, 0, FLOOR_Y + 86);
    g.addColorStop(0, `rgba(251, 146, 60, ${0.34 * energyTint.fire})`);
    g.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, FLOOR_Y - 24, WORLD_W, 110);
  }

  // 8. Dramatic dim overlay during special jurus windup (Street Fighter super flash!)
  if (energyTint.dim > 0.01) {
    ctx.fillStyle = `rgba(6, 10, 20, ${0.56 * energyTint.dim})`;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }

  // 9. Ambient drifting cherry blossom petals (sunset) / fireflies (night)
  ctx.save();
  for (const m of motes) {
    const x = ((m.x + time * m.vx) % (WORLD_W + 60)) - 30;
    const y = ((m.y + time * m.vy + Math.sin(time * 1.8 + m.phase) * 18) % (FLOOR_Y - 20));
    if (isNight) {
      const glow = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.4 + m.phase));
      ctx.globalAlpha = glow * 0.75;
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(x, y, m.size * 0.48, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(m.rot + time * m.rotSpeed);
      ctx.globalAlpha = 0.68;
      ctx.fillStyle = '#ffd6dc';
      ctx.beginPath();
      ctx.ellipse(0, 0, m.size * 0.9, m.size * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawMountainRange(
  ctx: CanvasRenderingContext2D,
  shiftX: number,
  color: string,
  baseY: number,
  pts: Array<[number, number]>
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-120, FLOOR_Y + 20);
  for (const [x, dy] of pts) {
    ctx.lineTo(x - 100 - shiftX, baseY + dy);
  }
  ctx.lineTo(WORLD_W + 220, FLOOR_Y + 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPagoda(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  isNight: boolean
): void {
  ctx.save();
  const body = isNight ? '#13192b' : '#3a1a1d';
  const roof = isNight ? '#0a0e1a' : '#241013';
  const lit = isNight ? 'rgba(251, 191, 36, 0.55)' : 'rgba(254, 215, 130, 0.45)';

  // Base platform
  ctx.fillStyle = roof;
  ctx.fillRect(cx - 108, baseY - 20, 216, 26);

  // 3 tiers
  const tiers = [
    { w: 140, h: 52, y: baseY - 72, rw: 224 },
    { w: 102, h: 46, y: baseY - 126, rw: 176 },
    { w: 68, h: 40, y: baseY - 172, rw: 126 },
  ];
  for (const t of tiers) {
    ctx.fillStyle = body;
    ctx.fillRect(cx - t.w / 2, t.y, t.w, t.h);
    // Warm lit window slats
    ctx.fillStyle = lit;
    ctx.fillRect(cx - t.w * 0.24, t.y + 12, t.w * 0.14, t.h - 20);
    ctx.fillRect(cx + t.w * 0.1, t.y + 12, t.w * 0.14, t.h - 20);
    // Curved eaves roof
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(cx - t.rw / 2, t.y + 2);
    ctx.quadraticCurveTo(cx - t.w * 0.45, t.y - 4, cx, t.y - 24);
    ctx.quadraticCurveTo(cx + t.w * 0.45, t.y - 4, cx + t.rw / 2, t.y + 2);
    ctx.lineTo(cx + t.rw / 2 - 14, t.y + 10);
    ctx.lineTo(cx - t.rw / 2 + 14, t.y + 10);
    ctx.closePath();
    ctx.fill();
  }

  // Spire
  ctx.fillStyle = roof;
  ctx.fillRect(cx - 3, baseY - 224, 6, 38);
  ctx.fillStyle = isNight ? '#fbbf24' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(cx, baseY - 228, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCourtyardBack(
  ctx: CanvasRenderingContext2D,
  shiftX: number,
  time: number,
  isNight: boolean
): void {
  ctx.save();
  const wood = isNight ? '#1b2030' : '#421916';
  const trim = isNight ? '#334155' : '#8c2a1f';

  // Horizontal wooden balustrade across courtyard back
  ctx.fillStyle = wood;
  ctx.fillRect(0, FLOOR_Y - 58, WORLD_W, 10);
  ctx.fillRect(0, FLOOR_Y - 34, WORLD_W, 7);

  for (let i = -2; i <= 16; i++) {
    const px = i * 96 + (shiftX % 96);
    ctx.fillStyle = wood;
    ctx.fillRect(px, FLOOR_Y - 62, 10, 44);
  }

  // Side dojo pillars & hanging banners
  const pillarPositions = [105, 345, WORLD_W - 345, WORLD_W - 105];
  pillarPositions.forEach((basePx, idx) => {
    const px = basePx + shiftX * 0.35;
    const isOuter = idx === 0 || idx === 3;
    const pw = isOuter ? 36 : 20;
    const ph = isOuter ? 365 : 210;

    // Pillar shaft
    ctx.fillStyle = wood;
    ctx.fillRect(px - pw / 2, FLOOR_Y - ph, pw, ph - 14);
    ctx.fillStyle = trim;
    ctx.fillRect(px - pw / 2 + 4, FLOOR_Y - ph, 5, ph - 14);

    // Top crossbeam on outer pillars
    if (isOuter) {
      ctx.fillStyle = wood;
      ctx.fillRect(px - 105, FLOOR_Y - ph - 12, 210, 18);
      ctx.fillStyle = '#c89b3c';
      ctx.fillRect(px - 105, FLOOR_Y - ph + 6, 210, 4);
    }

    // Hanging glowing paper lanterns
    const sway = Math.sin(time * 1.9 + idx * 1.7) * 5;
    const lx = px + (idx < 2 ? 42 : -42);
    const ly = FLOOR_Y - (isOuter ? 310 : 185);
    ctx.strokeStyle = '#1f1614';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, ly - 32);
    ctx.lineTo(lx + sway * 0.3, ly);
    ctx.stroke();

    // Lantern glow
    const lg = ctx.createRadialGradient(lx + sway, ly + 14, 4, lx + sway, ly + 14, 58);
    lg.addColorStop(0, isNight ? 'rgba(251, 146, 60, 0.55)' : 'rgba(251, 191, 36, 0.38)');
    lg.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(lx + sway, ly + 14, 58, 0, Math.PI * 2);
    ctx.fill();

    // Lantern body
    ctx.fillStyle = isNight ? '#dc2626' : '#b91c1c';
    ctx.beginPath();
    ctx.ellipse(lx + sway, ly + 14, 15, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.ellipse(lx + sway, ly + 14, 8, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f1614';
    ctx.fillRect(lx + sway - 9, ly - 7, 18, 4);
    ctx.fillRect(lx + sway - 9, ly + 31, 18, 4);
  });

  ctx.restore();
}
