import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = 'public/assets/aistudio';
const OUT_DIR = 'public/sprites';
fs.mkdirSync(OUT_DIR, { recursive: true });

const W = 1536;
const H = 1024;

// Decode PNG -> RGBA Buffer via ffmpeg
function decodePng(filePath) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 30 * 1024 * 1024 }
  );
}

// Encode RGBA Buffer -> lossless PNG via ffmpeg
function encodePng(rgba, width, height, outPath) {
  execFileSync(
    'ffmpeg',
    [
      '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba',
      '-s', `${width}x${height}`,
      '-i', '-',
      '-compression_level', '9',
      outPath,
    ],
    { input: rgba, maxBuffer: 30 * 1024 * 1024 }
  );
}

function isNeutralLight(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return min >= 198 && (max - min) <= 22;
}

function isBrightChecker(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return min >= 210 && (max - min) <= 18;
}

// Clean baked-in checkerboard background from RGB sheets using flood fill from borders
// + remove any enclosed neutral checkerboard pockets larger than threshold that are NOT white highlights/eyes/teeth
function removeCheckerboard(rgba, w, h) {
  const bg = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;

  const push = (idx) => {
    if (bg[idx]) return;
    const p = idx * 4;
    if (isNeutralLight(rgba[p], rgba[p + 1], rgba[p + 2])) {
      bg[idx] = 1;
      stack[sp++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }

  while (sp > 0) {
    const idx = stack[--sp];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) push(idx - 1);
    if (x < w - 1) push(idx + 1);
    if (y > 0) push(idx - w);
    if (y < h - 1) push(idx + w);
  }

  // Softly erode 1px bright neutral fringe touching background
  const fringe = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (bg[idx]) continue;
      if (
        bg[idx - 1] || bg[idx + 1] ||
        bg[idx - w] || bg[idx + w]
      ) {
        const p = idx * 4;
        const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
        if (isNeutralLight(r, g, b) || (Math.min(r, g, b) >= 165 && Math.max(r, g, b) - Math.min(r, g, b) <= 24)) {
          fringe[idx] = 1;
        }
      }
    }
  }

  // Also check enclosed checkerboard pockets (between legs, tails, arms, flames)
  // A real checkerboard pocket has BOTH bright (>=244) AND gray (212..238) neutral pixels alternating in it!
  const visited = new Uint8Array(w * h);
  const comp = [];
  for (let i = 0; i < w * h; i++) {
    if (bg[i] || fringe[i] || visited[i]) continue;
    const p = i * 4;
    if (!isBrightChecker(rgba[p], rgba[p + 1], rgba[p + 2])) continue;
    comp.length = 0;
    let cp = 0;
    stack[cp++] = i;
    visited[i] = 1;
    let whiteCount = 0;
    let grayCount = 0;
    let touchWhiteHot = false;
    while (cp > 0) {
      const cur = stack[--cp];
      comp.push(cur);
      const q = cur * 4;
      const lum = (rgba[q] + rgba[q + 1] + rgba[q + 2]) / 3;
      if (lum >= 242) whiteCount++;
      else if (lum >= 210 && lum <= 238) grayCount++;
      if (rgba[q] >= 253 && rgba[q + 1] >= 253 && rgba[q + 2] >= 253) touchWhiteHot = true;
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx < w - 1 ? cur + 1 : -1,
        cy > 0 ? cur - w : -1,
        cy < h - 1 ? cur + w : -1,
      ];
      for (const n of nbs) {
        if (n < 0 || bg[n] || fringe[n] || visited[n]) continue;
        const np = n * 4;
        if (isBrightChecker(rgba[np], rgba[np + 1], rgba[np + 2])) {
          visited[n] = 1;
          stack[cp++] = n;
        }
      }
    }
    // If it's a substantial neutral patch showing checkerboard signature (mix of white + gray tiles)
    if (comp.length >= 260 && grayCount >= 60 && whiteCount >= 60) {
      for (const c of comp) bg[c] = 1;
    } else if (comp.length >= 450 && !touchWhiteHot && grayCount >= 120) {
      for (const c of comp) bg[c] = 1;
    }
  }

  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    if (bg[i]) {
      rgba[p] = 0; rgba[p + 1] = 0; rgba[p + 2] = 0; rgba[p + 3] = 0;
    } else if (fringe[i]) {
      rgba[p + 3] = Math.round(rgba[p + 3] * 0.25);
    }
  }
}

// Remove faint low-alpha residue and optional gray ground-shadow haze from alpha sheets
function cleanAlphaSheet(rgba, w, h, cleanGrayHaze = false) {
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2], a = rgba[p + 3];
    if (a < 28) {
      rgba[p] = 0; rgba[p + 1] = 0; rgba[p + 2] = 0; rgba[p + 3] = 0;
      continue;
    }
    // Clean soft blurry neutral gray smudge halo (like monster_serangan_bawah motion blur / shadow mist)
    if (cleanGrayHaze) {
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const sat = max - min;
      if (a < 195 && sat <= 18 && max >= 55 && max <= 245) {
        rgba[p + 3] = 0;
        continue;
      }
      if (a < 235 && sat <= 10 && max >= 170 && max <= 245) {
        rgba[p + 3] = Math.round(a * 0.15);
        continue;
      }
    }
    // Clean near-white faint halo pixels on semi-transparent borders
    if (a < 160 && r > 225 && g > 225 && b > 225) {
      rgba[p + 3] = Math.round(a * 0.25);
    }
  }
}

// Find optimal split line (minimum ink) within search window
function findSplitY(rgba, w, h, yMin, yMax) {
  let bestY = Math.round((yMin + yMax) / 2);
  let bestScore = Infinity;
  for (let y = Math.max(0, yMin); y <= Math.min(h - 1, yMax); y++) {
    let score = 0;
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[rowOff + x * 4 + 3] > 35) score++;
    }
    // Mild bias toward middle if tied
    const distBias = Math.abs(y - (yMin + yMax) / 2) * 0.01;
    if (score + distBias < bestScore) {
      bestScore = score + distBias;
      bestY = y;
    }
  }
  return bestY;
}

function findSplitX(rgba, w, y0, y1, xMin, xMax) {
  let bestX = Math.round((xMin + xMax) / 2);
  let bestScore = Infinity;
  for (let x = Math.max(0, xMin); x <= Math.min(w - 1, xMax); x++) {
    let score = 0;
    for (let y = y0; y <= y1; y++) {
      if (rgba[(y * w + x) * 4 + 3] > 35) score++;
    }
    const distBias = Math.abs(x - (xMin + xMax) / 2) * 0.01;
    if (score + distBias < bestScore) {
      bestScore = score + distBias;
      bestX = x;
    }
  }
  return bestX;
}

// Remove tiny disconnected border specks / stray neighbor-frame fragments inside an extracted cell
function cleanCellFragments(cellRgba, cw, ch, edgeKeep = false) {
  const visited = new Uint8Array(cw * ch);
  const stack = new Int32Array(cw * ch);
  const comps = [];

  for (let i = 0; i < cw * ch; i++) {
    if (visited[i] || cellRgba[i * 4 + 3] < 40) continue;
    let sp = 0;
    stack[sp++] = i;
    visited[i] = 1;
    let minX = cw, maxX = 0, minY = ch, maxY = 0;
    const pixels = [];
    while (sp > 0) {
      const cur = stack[--sp];
      pixels.push(cur);
      const x = cur % cw;
      const y = (cur - x) / cw;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && !visited[cur - 1] && cellRgba[(cur - 1) * 4 + 3] >= 40) { visited[cur - 1] = 1; stack[sp++] = cur - 1; }
      if (x < cw - 1 && !visited[cur + 1] && cellRgba[(cur + 1) * 4 + 3] >= 40) { visited[cur + 1] = 1; stack[sp++] = cur + 1; }
      if (y > 0 && !visited[cur - cw] && cellRgba[(cur - cw) * 4 + 3] >= 40) { visited[cur - cw] = 1; stack[sp++] = cur - cw; }
      if (y < ch - 1 && !visited[cur + cw] && cellRgba[(cur + cw) * 4 + 3] >= 40) { visited[cur + cw] = 1; stack[sp++] = cur + cw; }
    }
    comps.push({ pixels, count: pixels.length, minX, maxX, minY, maxY });
  }

  if (comps.length === 0) return;
  comps.sort((a, b) => b.count - a.count);
  const main = comps[0];

  for (let c = 1; c < comps.length; c++) {
    const comp = comps[c];
    const touchesEdge = comp.minX <= 2 || comp.maxX >= cw - 3 || comp.minY <= 2 || comp.maxY >= ch - 3;
    // Distance from main component bbox
    const dx = Math.max(0, main.minX - comp.maxX, comp.minX - main.maxX);
    const dy = Math.max(0, main.minY - comp.maxY, comp.minY - main.maxY);
    const dist = Math.hypot(dx, dy);

    // Erase tiny specks OR small detached slivers touching the cell cut edge (bleed from neighbor frame!)
    const isTiny = comp.count < (edgeKeep ? 22 : 36);
    const isBorderBleed = touchesEdge && comp.count < main.count * 0.1 && dist > 3;
    const isFarFragment = !edgeKeep && comp.count < main.count * 0.03 && dist > 22;
    if (isTiny || isBorderBleed || isFarFragment) {
      for (const idx of comp.pixels) {
        const p = idx * 4;
        cellRgba[p] = 0; cellRgba[p + 1] = 0; cellRgba[p + 2] = 0; cellRgba[p + 3] = 0;
      }
    }
  }
}

// Identify CORE character body pixels (excluding VFX flames, blue shields/beams, dust)
function isBestBodyPixel(r, g, b, a) {
  if (a < 180) return false;
  // Exclude cyan/blue energy effects (shields, kicks, beams)
  if (b > r + 28 && b > 105) return false;
  // Best's maroon/red jersey & pants OR dark spiky brown hair OR warm skin
  const isMaroon = r > 100 && r > g + 35 && r > b + 20;
  const isSkin = r > 175 && g > 115 && b > 70 && r > g && g > b - 10;
  const isDarkHair = r >= 22 && r <= 75 && g >= 16 && g <= 58 && b >= 14 && b <= 52 && Math.abs(r - g) < 25;
  return isMaroon || isSkin || isDarkHair;
}

function isMonsterBodyPixel(r, g, b, a) {
  if (a < 180) return false;
  // Exclude blue shield & red/orange/yellow fire
  if (b > g + 15) return false;
  if (r > g + 35) return false;
  // Monster's unmistakable vivid green muscular body & dark green dorsal spikes
  const isGreenBody = g > r + 18 && g > b + 28 && g > 75;
  const isDarkSpike = g > r + 12 && g > b + 12 && g >= 35 && g <= 95;
  return isGreenBody || isDarkSpike;
}

function getBbox(rgba, cw, ch, predicate) {
  let minX = cw, maxX = -1, minY = ch, maxY = -1;
  let count = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const p = (y * cw + x) * 4;
      if (predicate(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3])) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        count++;
      }
    }
  }
  if (count === 0) return null;
  return { minX, maxX, minY, maxY, w: maxX - minX + 1, h: maxY - minY + 1, count };
}

function extractSubimage(src, srcW, x0, y0, x1, y1) {
  const cw = x1 - x0;
  const ch = y1 - y0;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((y0 + y) * srcW + x0) * 4;
    const dstOff = y * cw * 4;
    out.set(src.subarray(srcOff, srcOff + cw * 4), dstOff);
  }
  return { rgba: out, w: cw, h: ch };
}

// High-quality bilinear resize for RGBA buffer
function resizeRgba(src, sw, sh, dw, dh) {
  const dst = new Uint8Array(dw * dh * 4);
  const xRatio = sw / dw;
  const yRatio = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = (y + 0.5) * yRatio - 0.5;
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = Math.max(0, sy - y0);
    for (let x = 0; x < dw; x++) {
      const sx = (x + 0.5) * xRatio - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      // Premultiplied alpha interpolation prevents dark/white halos!
      const a00 = src[i00 + 3] / 255;
      const a10 = src[i10 + 3] / 255;
      const a01 = src[i01 + 3] / 255;
      const a11 = src[i11 + 3] / 255;
      const outA = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      const di = (y * dw + x) * 4;
      if (outA < 0.004) continue;
      const r = (src[i00] * a00 * w00 + src[i10] * a10 * w10 + src[i01] * a01 * w01 + src[i11] * a11 * w11) / outA;
      const g = (src[i00 + 1] * a00 * w00 + src[i10 + 1] * a10 * w10 + src[i01 + 1] * a01 * w01 + src[i11 + 1] * a11 * w11) / outA;
      const b = (src[i00 + 2] * a00 * w00 + src[i10 + 2] * a10 * w10 + src[i01 + 2] * a01 * w01 + src[i11 + 2] * a11 * w11) / outA;
      dst[di] = Math.round(r);
      dst[di + 1] = Math.round(g);
      dst[di + 2] = Math.round(b);
      dst[di + 3] = Math.round(Math.min(1, outA) * 255);
    }
  }
  return dst;
}

// Compute robust feet baseline: bottom-most row with decent body pixel density (ignores tiny shadow specks)
function getFeetY(rgba, cw, ch, bodyPred, bodyBbox) {
  if (!bodyBbox) return ch - 1;
  const maxX = Math.min(cw - 1, bodyBbox.maxX + 10);
  const minX = Math.max(0, bodyBbox.minX - 10);
  const rowWidth = Math.max(1, bodyBbox.w);
  for (let y = ch - 1; y >= bodyBbox.minY; y--) {
    let solid = 0;
    for (let x = minX; x <= maxX; x++) {
      const p = (y * cw + x) * 4;
      if (rgba[p + 3] >= 200 && bodyPred(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3])) {
        solid++;
      } else if (rgba[p + 3] >= 210) {
        // Best's white/yellow sneakers count as feet!
        const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
        const isShoe = (r > 180 && g > 140 && b < 110) || (r > 200 && g > 200 && b > 190);
        if (isShoe && y >= bodyBbox.maxY - 12 && y <= bodyBbox.maxY + 48) solid++;
      }
    }
    if (solid >= Math.max(6, rowWidth * 0.04)) return y;
  }
  return bodyBbox.maxY;
}

// Compute horizontal body center X using weighted average of body pixels (robust against outstretched cape/beam/fire)
function getBodyCenterX(rgba, cw, ch, bodyPred) {
  let sumX = 0, count = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const p = (y * cw + x) * 4;
      if (bodyPred(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3])) {
        sumX += x;
        count++;
      }
    }
  }
  return count > 0 ? sumX / count : cw / 2;
}

// Measure full feet-to-top-of-body height (so Best's sneakers are ALWAYS included consistently!)
function getBestFullBodyHeight(rgba, cw, ch) {
  const b = getBbox(rgba, cw, ch, isBestBodyPixel);
  if (!b) return null;
  const feetY = getFeetY(rgba, cw, ch, isBestBodyPixel, b);
  return {
    bbox: b,
    feetY,
    headY: b.minY,
    bodyH: Math.max(40, feetY - b.minY + 1),
    cx: getBodyCenterX(rgba, cw, ch, isBestBodyPixel),
  };
}

function getMonsterFullBodyHeight(rgba, cw, ch) {
  const b = getBbox(rgba, cw, ch, isMonsterBodyPixel);
  if (!b) return null;
  // Also include claws/horns closely attached above/below green body
  const feetY = getFeetY(rgba, cw, ch, isMonsterBodyPixel, b);
  return {
    bbox: b,
    feetY,
    headY: b.minY,
    bodyH: Math.max(40, feetY - b.minY + 1),
    cx: getBodyCenterX(rgba, cw, ch, isMonsterBodyPixel),
  };
}

// Pack frames horizontally into a clean, compact PNG strip + metadata array
function packStrip(frames, outFile) {
  const pad = 4;
  let totalW = pad;
  let maxH = 0;
  for (const f of frames) {
    totalW += f.w + pad;
    if (f.h > maxH) maxH = f.h;
  }
  const sheetH = maxH + pad * 2;
  const sheet = new Uint8Array(totalW * sheetH * 4);
  const meta = [];
  let cursorX = pad;
  for (const f of frames) {
    const oy = pad;
    for (let y = 0; y < f.h; y++) {
      const srcOff = y * f.w * 4;
      const dstOff = ((oy + y) * totalW + cursorX) * 4;
      sheet.set(f.rgba.subarray(srcOff, srcOff + f.w * 4), dstOff);
    }
    meta.push({
      x: cursorX,
      y: oy,
      w: f.w,
      h: f.h,
      anchorX: Number(f.anchorX.toFixed(1)),
      anchorY: Number(f.anchorY.toFixed(1)),
    });
    cursorX += f.w + pad;
  }
  encodePng(sheet, totalW, sheetH, path.join(OUT_DIR, outFile));
  const kb = (fs.statSync(path.join(OUT_DIR, outFile)).size / 1024).toFixed(0);
  console.log(`  Wrote ${outFile}: ${totalW}x${sheetH} (${frames.length} frames, ${kb} KB)`);
  return { file: `/sprites/${outFile}`, frames: meta };
}

// Process a sheet into normalized frames scaled to targetBodyH
function sliceAndNormalize({
  srcFile,
  outFile,
  rows,
  cols,
  checker = false,
  cleanGrayHaze = false,
  character, // 'best' | 'monster' | 'vfx'
  targetBodyH,
  customCells = null, // optional array of [x0, y0, x1, y1]
  skipCells = [],
  edgeKeep = false,
  useUniformSheetScale = false, // if true, use median scale across all frames in this sheet (great for jump/crouch!)
  fixedScale = null,
}) {
  console.log(`Processing ${srcFile} -> ${outFile}...`);
  const rgba = decodePng(path.join(SRC_DIR, srcFile));
  if (checker) removeCheckerboard(rgba, W, H);
  else cleanAlphaSheet(rgba, W, H, cleanGrayHaze);

  let cells = [];
  if (customCells) {
    cells = customCells;
  } else {
    // Smart valley row splits
    const ySplits = [0];
    for (let r = 1; r < rows; r++) {
      const approx = Math.round((H * r) / rows);
      ySplits.push(findSplitY(rgba, W, H, approx - 75, approx + 75));
    }
    ySplits.push(H);

    for (let r = 0; r < rows; r++) {
      const y0 = ySplits[r];
      const y1 = ySplits[r + 1];
      const xSplits = [0];
      for (let c = 1; c < cols; c++) {
        const approx = Math.round((W * c) / cols);
        xSplits.push(findSplitX(rgba, W, y0, y1, approx - 65, approx + 65));
      }
      xSplits.push(W);
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (skipCells.includes(idx)) continue;
        cells.push([xSplits[c], y0, xSplits[c + 1], y1]);
      }
    }
  }

  const rawFrames = [];
  for (let i = 0; i < cells.length; i++) {
    const [x0, y0, x1, y1] = cells[i];
    const sub = extractSubimage(rgba, W, x0, y0, x1, y1);
    cleanCellFragments(sub.rgba, sub.w, sub.h, edgeKeep);

    // Trim transparent margins tightly around remaining pixels
    const fullBbox = getBbox(sub.rgba, sub.w, sub.h, (_r, _g, _b, a) => a >= 32);
    if (!fullBbox || fullBbox.w < 16 || fullBbox.h < 16) continue;

    const tx0 = Math.max(0, fullBbox.minX - 2);
    const ty0 = Math.max(0, fullBbox.minY - 2);
    const tx1 = Math.min(sub.w, fullBbox.maxX + 3);
    const ty1 = Math.min(sub.h, fullBbox.maxY + 3);
    const trimmed = extractSubimage(sub.rgba, sub.w, tx0, ty0, tx1, ty1);

    let metrics = null;
    if (character === 'best') metrics = getBestFullBodyHeight(trimmed.rgba, trimmed.w, trimmed.h);
    else if (character === 'monster') metrics = getMonsterFullBodyHeight(trimmed.rgba, trimmed.w, trimmed.h);

    rawFrames.push({ ...trimmed, metrics });
  }

  // Compute reference median bodyH
  const validHeights = rawFrames
    .filter((f) => f.metrics && f.metrics.bodyH > 50)
    .map((f) => f.metrics.bodyH)
    .sort((a, b) => a - b);
  const medianH = validHeights.length
    ? validHeights[Math.floor(validHeights.length / 2)]
    : targetBodyH;
  const sheetUniformScale = targetBodyH / medianH;

  const finalFrames = rawFrames.map((f) => {
    let scale;
    if (fixedScale !== null) {
      scale = fixedScale;
    } else if (character === 'vfx') {
      scale = targetBodyH / Math.max(1, f.h);
    } else if (useUniformSheetScale) {
      scale = sheetUniformScale;
    } else {
      const m = f.metrics;
      if (m && m.bodyH > medianH * 0.6 && m.bodyH < medianH * 1.45) {
        // Gentle blend toward exact per-frame targetBodyH (clamped to +/-12% of sheet median so poses stay natural)
        const rawScale = targetBodyH / m.bodyH;
        const lo = sheetUniformScale * 0.88;
        const hi = sheetUniformScale * 1.12;
        scale = Math.max(lo, Math.min(hi, rawScale));
      } else {
        scale = sheetUniformScale;
      }
    }

    const dw = Math.max(1, Math.round(f.w * scale));
    const dh = Math.max(1, Math.round(f.h * scale));
    const resized = resizeRgba(f.rgba, f.w, f.h, dw, dh);

    const anchorX = f.metrics ? f.metrics.cx * scale : dw / 2;
    const anchorY = f.metrics ? (f.metrics.feetY + 1) * scale : dh;

    return { rgba: resized, w: dw, h: dh, anchorX, anchorY, rawBodyH: f.metrics?.bodyH ?? 0, scale };
  });

  if (character !== 'vfx') {
    const heights = finalFrames.map((f) => Math.round(f.rawBodyH * f.scale));
    console.log(`  Normalized bodyH (${character}): [${heights.join(', ')}] (target=${targetBodyH})`);
  }

  return packStrip(finalFrames, outFile);
}

// ---------- RUN ALL SHEETS ----------
// Target normalized body heights:
// Best = 200px tall (consistent across walk, run, jump, kick, shield, special!)
// Monster = 240px tall (imposing boss rival — consistent across walk, jump, claw, slam, shield, inferno!)
const BEST_H = 200;
const MONSTER_H = 240;

const manifest = {
  best: {},
  monster: {},
  vfx: {},
};

// 1. Best Walk (2x4 = 8 frames)
manifest.best.walk = sliceAndNormalize({
  srcFile: 'best_jalan_ce4bbf3d.png',
  outFile: 'best_walk.png',
  rows: 2, cols: 4,
  character: 'best',
  targetBodyH: BEST_H,
});

// 2. Best Jump (2x4 = 8 frames) — uniform sheet scale so crouched/tucked airborne frames keep true body size!
manifest.best.jump = sliceAndNormalize({
  srcFile: 'best_lompat_746f5d7a.png',
  outFile: 'best_jump.png',
  rows: 2, cols: 4,
  character: 'best',
  targetBodyH: BEST_H,
  useUniformSheetScale: true,
});

// 3. Best Low Kick / Attack (3x5 grid, skip last 3 empty slots in row 2)
// Row 0 (5 frames): startup -> knee lift -> kick windup
// Row 1 (5 frames): blazing blue energy kick -> impact -> retract
// Row 2 (2 frames): landing/recovery
manifest.best.kick = sliceAndNormalize({
  srcFile: 'best_serang_bawah_23f08845.png',
  outFile: 'best_kick.png',
  rows: 3, cols: 5,
  skipCells: [12, 13, 14],
  character: 'best',
  targetBodyH: BEST_H,
  useUniformSheetScale: true,
});

// 4. Best Block / Shield (3x5 = 15 frames)
manifest.best.block = sliceAndNormalize({
  srcFile: 'best_menahan_serangan_e7ac20ca.png',
  outFile: 'best_block.png',
  rows: 3, cols: 5,
  character: 'best',
  targetBodyH: BEST_H,
  useUniformSheetScale: true,
});

// 5. Best Jurus / Special Beam (custom clean cells from best_jurus_5f907429.png)
// Row 0: 5 charge frames (approx y: 0..355)
// Row 1: col 0 (release windup), col 1 (push), col 4 (recovery) (col 2-3 has giant beam attached to Best!)
manifest.best.jurus = sliceAndNormalize({
  srcFile: 'best_jurus_5f907429.png',
  outFile: 'best_jurus.png',
  character: 'best',
  targetBodyH: BEST_H,
  useUniformSheetScale: true,
  customCells: [
    // Row 0: 5 charge frames
    [0, 0, 308, 354],
    [308, 0, 614, 354],
    [614, 0, 916, 354],
    [916, 0, 1212, 354],
    [1212, 0, 1536, 354],
    // Row 1: push + follow-through + recovery (cleanly inside beam gap)
    [0, 354, 316, 704],
    [316, 354, 590, 704],
    [1288, 354, 1536, 704],
  ],
});

// 5b. Best Special Beam Pose (Best firing with giant blue beam emerging forward!)
const jurusRefRgba = decodePng(path.join(SRC_DIR, 'best_jurus_5f907429.png'));
cleanAlphaSheet(jurusRefRgba, W, H, false);
const refSub = extractSubimage(jurusRefRgba, W, 0, 0, 308, 354);
const refMetrics = getBestFullBodyHeight(refSub.rgba, refSub.w, refSub.h);
const jurusExactScale = BEST_H / (refMetrics?.bodyH || 280);
console.log(`  Best Jurus ref bodyH=${refMetrics?.bodyH} -> exactScale=${jurusExactScale.toFixed(3)}`);

// Extract Best's forward-palm blast VFX projectile + energy explosion frames from best_jurus row 2
manifest.vfx.blueBlast = sliceAndNormalize({
  srcFile: 'best_jurus_5f907429.png',
  outFile: 'vfx_blue_blast.png',
  character: 'vfx',
  targetBodyH: 150,
  edgeKeep: false,
  customCells: [
    [0, 708, 310, 1024],     // 0: starburst charge
    [312, 708, 612, 1024],   // 1: energy swirl ring
    [616, 708, 944, 1024],   // 2: flying energy fireball/beam head
    [946, 708, 1218, 1024],  // 3: impact shock burst
    [1222, 708, 1536, 1024], // 4: ground explosion pillar
  ],
});

// Extract Best's forward energy palm attack from best_nyerang_56fd13f7.png
manifest.best.attack = sliceAndNormalize({
  srcFile: 'best_nyerang_56fd13f7.png',
  outFile: 'best_attack.png',
  character: 'best',
  targetBodyH: BEST_H,
  useUniformSheetScale: true,
  customCells: [
    [0, 0, 306, 368],        // 0: combat ready
    [306, 0, 608, 368],      // 1: windup
    [608, 0, 895, 368],      // 2: energy charge palm
    [895, 0, 1215, 368],     // 3: forward palm surge
    [1190, 0, 1536, 368],    // 4: blazing blue palm strike
    [0, 368, 302, 708],      // 5: full palm release with blue arc
    [302, 368, 595, 708],    // 6: open palm blast pose
    [1265, 368, 1536, 708],  // 7: return to guard
  ],
});

// Also grab the giant horizontal beam texture cleanly from best_jurus_5f907429.png
{
  const sub = extractSubimage(jurusRefRgba, W, 558, 386, 1044, 650);
  // Keep only cyan/blue/white beam pixels (exclude any brown hair/maroon arm/shoe)
  for (let i = 0; i < sub.w * sub.h; i++) {
    const p = i * 4;
    const r = sub.rgba[p], g = sub.rgba[p + 1], b = sub.rgba[p + 2], a = sub.rgba[p + 3];
    if (a < 25) continue;
    if (r > b + 12 || (r < 90 && g < 90 && b < 95) || (Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r < 230)) {
      sub.rgba[p + 3] = 0;
    }
  }
  cleanCellFragments(sub.rgba, sub.w, sub.h, false);
  const bb = getBbox(sub.rgba, sub.w, sub.h, (_r, _g, _b, a) => a >= 32);
  if (bb) {
    const trimmed = extractSubimage(sub.rgba, sub.w, bb.minX, bb.minY, bb.maxX + 1, bb.maxY + 1);
    // Flip beam horizontally so the dense flaring nozzle is on the LEFT (attached to Best's palm) and trails RIGHT!
    const flipped = new Uint8Array(trimmed.rgba.length);
    for (let y = 0; y < trimmed.h; y++) {
      for (let x = 0; x < trimmed.w; x++) {
        const si = (y * trimmed.w + x) * 4;
        const di = (y * trimmed.w + (trimmed.w - 1 - x)) * 4;
        flipped[di] = trimmed.rgba[si];
        flipped[di + 1] = trimmed.rgba[si + 1];
        flipped[di + 2] = trimmed.rgba[si + 2];
        flipped[di + 3] = trimmed.rgba[si + 3];
      }
    }
    const scale = 150 / trimmed.h;
    const dw = Math.round(trimmed.w * scale);
    const dh = 150;
    const resized = resizeRgba(flipped, trimmed.w, trimmed.h, dw, dh);
    manifest.vfx.megaBeam = packStrip(
      [{ rgba: resized, w: dw, h: dh, anchorX: 0, anchorY: dh / 2 }],
      'vfx_mega_beam.png'
    );
  }
}

// 6. Monster Walk (2x3 = 6 frames, checkerboard bg!)
manifest.monster.walk = sliceAndNormalize({
  srcFile: 'monster_jalan_b24183cb.png',
  outFile: 'monster_walk.png',
  rows: 2, cols: 3,
  checker: true,
  character: 'monster',
  targetBodyH: MONSTER_H,
});

// 7. Monster Jump (2x3 = 6 frames)
manifest.monster.jump = sliceAndNormalize({
  srcFile: 'monster_lompat_92c71c39.png',
  outFile: 'monster_jump.png',
  rows: 2, cols: 3,
  character: 'monster',
  targetBodyH: MONSTER_H,
  useUniformSheetScale: true,
});

// 8. Monster Attack - Fire Claw (2x3 = 6 frames, checkerboard bg!)
manifest.monster.attack = sliceAndNormalize({
  srcFile: 'monster_nyerang_a83bdb79.png',
  outFile: 'monster_attack.png',
  rows: 2, cols: 3,
  checker: true,
  character: 'monster',
  targetBodyH: MONSTER_H,
  useUniformSheetScale: true,
});

// 9. Monster Low Attack - Ground Slam (2x3 = 6 frames, clean gray blur haze!)
manifest.monster.lowAttack = sliceAndNormalize({
  srcFile: 'monster_serangan_bawah_79d7a777.png',
  outFile: 'monster_low_attack.png',
  rows: 2, cols: 3,
  cleanGrayHaze: true,
  character: 'monster',
  targetBodyH: MONSTER_H,
  useUniformSheetScale: true,
});

// 10. Monster Block / Shield (2x3 = 6 frames)
manifest.monster.block = sliceAndNormalize({
  srcFile: 'monster_menahan_serangan_9a8d9348.png',
  outFile: 'monster_block.png',
  rows: 2, cols: 3,
  character: 'monster',
  targetBodyH: MONSTER_H,
  useUniformSheetScale: true,
});

// 11. Monster Special / Inferno Vortex Jurus (2x3 = 6 frames, checkerboard bg!)
manifest.monster.jurus = sliceAndNormalize({
  srcFile: 'moster_jurus_37dc315a.png',
  outFile: 'monster_jurus.png',
  rows: 2, cols: 3,
  checker: true,
  character: 'monster',
  targetBodyH: MONSTER_H,
  useUniformSheetScale: true,
});

fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('\nDone! Wrote public/sprites/manifest.json');
