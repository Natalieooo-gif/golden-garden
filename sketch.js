// Golden Garden
// Interactive generative artwork
// Author: O Hao Lam (Natalie)
// Course: ADMP205_CM - Interactive Media Software Development
// Institution: University of Saint Joseph - Macao
// Supervisor: ktorn
// 08 May 2026

let bgImage;
let version = 1;
let artData = {};

// Original (design-time) canvas size used to measure the transparency corners.
// (These corners were measured against `createCanvas(1205, 655)`.)
const DESIGN_W = 1205;
const DESIGN_H = 655;

// Transparency window corners (measured on the design-time canvas).
// We'll convert these to relative coordinates and remap them whenever we resize
// and/or preserve the background image ratio.
const TRANSPARENCY_TOP_LEFT = { x: 405, y: 173 };
const TRANSPARENCY_BOTTOM_RIGHT = { x: 793, y: 535 };

const TL_REL_X = TRANSPARENCY_TOP_LEFT.x / DESIGN_W;
const TL_REL_Y = TRANSPARENCY_TOP_LEFT.y / DESIGN_H;
const BR_REL_X = TRANSPARENCY_BOTTOM_RIGHT.x / DESIGN_W;
const BR_REL_Y = TRANSPARENCY_BOTTOM_RIGHT.y / DESIGN_H;

// Add a little breathing room so the dynamic art covers the transparent gap.
const ART_EXCESS = 12;

let ART_X = 0;
let ART_Y = 0;
let ART_SIZE = 0;

function getUtcDateKey() {
  // YYYY-MM-DD in UTC. Using ISO string ensures a stable "today" boundary.
  return new Date().toISOString().slice(0, 10);
}

function hashStringToSeed(str) {
  // FNV-1a 32-bit hash -> deterministic integer seed.
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getDailySeed() {
  return hashStringToSeed(getUtcDateKey());
}

const GRID_OFFSET_SCALE = 0.35; // Keep "grid" feeling while still drifting.
const CONCENTRIC_OFFSET_SCALE = 0.2; // Subtle drift so it remains concentric-ish.
const MIN_SHAPE_SIZE_RATIO = 40 / 400; // from previous 40px @ ~400px art square
const MAX_SHAPE_SIZE_RATIO = 120 / 400; // from previous 120px @ ~400px art square

let dayRedrawIntervalId = null;

function getUtcDayProgress01() {
  // Progress through the UTC day: 0 at 00:00:00.000, 1 at ~23:59:59.999.
  const now = new Date();
  const startMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    0, 0, 0, 0
  );
  const endMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    23, 59, 0, 0
  );
  const t = (now.getTime() - startMs) / (endMs - startMs);
  return constrain(t, 0, 1);
}

function startDayRedrawTimer() {
  if (dayRedrawIntervalId != null) return;
  // Redraw periodically so the interpolation is visible across the day.
  dayRedrawIntervalId = setInterval(() => redraw(), 15000);
}

function getBackgroundRect() {
  // Keep the background image's aspect ratio (no stretching).
  // Use "cover" so the canvas has no white borders. This may crop edges,
  // but keeps the center area aligned and fully filled.
  const imgAR = bgImage.width / bgImage.height;
  const canvasAR = width / height;

  let drawW, drawH, drawX, drawY;
  if (canvasAR >= imgAR) {
    // Canvas is wider: match width, crop top/bottom if needed.
    drawW = width;
    drawH = drawW / imgAR;
    drawX = 0;
    drawY = (height - drawH) / 2;
  } else {
    // Canvas is taller: match height, crop left/right if needed.
    drawH = height;
    drawW = drawH * imgAR;
    drawX = (width - drawW) / 2;
    drawY = 0;
  }

  return { x: drawX, y: drawY, w: drawW, h: drawH };
}

function computeArtRegion() {
  const bgRect = getBackgroundRect();

  // Remap transparency corners into the current background draw rectangle.
  const tlX = bgRect.x + TL_REL_X * bgRect.w;
  const tlY = bgRect.y + TL_REL_Y * bgRect.h;
  const brX = bgRect.x + BR_REL_X * bgRect.w;
  const brY = bgRect.y + BR_REL_Y * bgRect.h;

  const minX = Math.min(tlX, brX);
  const maxX = Math.max(tlX, brX);
  const minY = Math.min(tlY, brY);
  const maxY = Math.max(tlY, brY);

  const gapW = maxX - minX;
  const gapH = maxY - minY;

  // We draw a square, so use the larger dimension and pad it.
  const side = Math.max(gapW, gapH) + ART_EXCESS * 2;

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  // Top-left corner of the square.
  // Important: do NOT clamp to canvas size here. We want the dynamic art
  // to fully cover the transparent window even on extreme aspect ratios,
  // so it's fine if parts of the square extend off-canvas.
  ART_SIZE = side;
  ART_X = centerX - ART_SIZE / 2;
  ART_Y = centerY - ART_SIZE / 2;
}

function preload() {
  // Replace this URL with your uploaded image filename, like 'background.jpg'
  // I put a placeholder image here so the code works immediately for you!
  bgImage = loadImage('assets/background.png');
}

function setup() {
  // Full-window canvas so the background can truly "cover" without page margins.
  createCanvas(windowWidth, windowHeight);
  computeArtRegion();
  noLoop(); // We only want to redraw when a new mint occurs
  generateArt(); // Generate the very first painting
  redraw(); // Ensure the first frame uses the current UTC time.
  startDayRedrawTimer();
}

function windowResized() {
  // Recompute canvas + art region for responsiveness.
  resizeCanvas(windowWidth, windowHeight);
  computeArtRegion();
  generateArt();
  redraw();
}

function draw() {
  clear(); // keep alpha (so transparency in bgImage can show through)

  // Time interpolation for the entire day (UTC).
  const tDay = getUtcDayProgress01();

  // 1. Draw the dynamic central area FIRST (under the image layer).
  // This way, if `bgImage` has transparency, you'll be able to see the
  // generated shapes "through" it.
  let startX = ART_X;
  let startY = ART_Y;
  let artSide = ART_SIZE;

  fill(artData.bgColor);
  noStroke();
  rectMode(CORNER);
  rect(startX, startY, artSide, artSide); // Draws the central square

  // 2. Draw the generated shapes based on the layout rules
  let shapes = artData.shapes;
  let arrangement = artData.arrangement;
  let shapeType = artData.shapeType;

  if (arrangement === 'scattered') {
    // Placed randomly within the central ART_SIZE boundaries
    for (let s of shapes) {
      fill(s.color);
      const shapeSize = s.sizeRatio * artSide;
      const pX = lerp(s.startPX, s.endPX, tDay);
      const pY = lerp(s.startPY, s.endPY, tDay);
      const x = startX + pX * artSide;
      const y = startY + pY * artSide;
      drawShape(shapeType, x, y, shapeSize, s.sides);
    }
  } else if (arrangement === 'concentric') {
    // Centered exactly in the middle of the canvas
    // Center the concentric set on the dynamic square, not the canvas.
    let cx = startX + artSide / 2;
    let cy = startY + artSide / 2;
    shapes.sort((a, b) => b.sizeRatio - a.sizeRatio);
    for (let s of shapes) {
      fill(s.color);
      const shapeSize = s.sizeRatio * artSide;
      const pX = lerp(s.startPX, s.endPX, tDay);
      const pY = lerp(s.startPY, s.endPY, tDay);
      // Convert normalized positions into an offset from the square center.
      const offX = (pX - 0.5) * artSide * CONCENTRIC_OFFSET_SCALE;
      const offY = (pY - 0.5) * artSide * CONCENTRIC_OFFSET_SCALE;
      drawShape(shapeType, cx + offX, cy + offY, shapeSize * 1.5, s.sides); 
    }
  } else if (arrangement === 'grid') {
    // Calculated rows and columns confined to the ART_SIZE box
    let cols = Math.ceil(sqrt(shapes.length));
    let rows = Math.ceil(shapes.length / cols);
    let cellW = artSide / cols;
    let cellH = artSide / rows;
    let i = 0;
    
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (i < shapes.length) {
          let s = shapes[i];
          let x = startX + c * cellW + cellW / 2;
          let y = startY + r * cellH + cellH / 2;
          const pX = lerp(s.startPX, s.endPX, tDay);
          const pY = lerp(s.startPY, s.endPY, tDay);
          const offX = (pX - 0.5) * artSide * GRID_OFFSET_SCALE;
          const offY = (pY - 0.5) * artSide * GRID_OFFSET_SCALE;
          const shapeSize = Math.min(s.sizeRatio * artSide, min(cellW, cellH) * 0.9);
          fill(s.color);
          drawShape(
            shapeType,
            x + offX,
            y + offY,
            shapeSize,
            s.sides
          );
          i++;
        }
      }
    }
  }

  // 3. Draw the (transparent) background image LAST, as a top layer.
  const bgRect = getBackgroundRect();
  image(bgImage, bgRect.x, bgRect.y, bgRect.w, bgRect.h);

}

// --- GENERATION LOGIC ---
function generateArt() {
  // Make the "random" layout deterministic per day (UTC), so resizing the
  // window doesn't cause the middle to reshuffle.
  // We also include `version` so mint/interaction still produces changes.
  const seed = (getDailySeed() + version) >>> 0;
  randomSeed(seed);
  noiseSeed(seed);

  let numShapes = floor(random(1, 11)); // 1 to 10 shapes
  let types = ['circle', 'square', 'triangle', 'polygon'];
  let arrangements = ['scattered', 'concentric', 'grid'];

  let startX = ART_X;
  let startY = ART_Y;
  let artSide = ART_SIZE;

  // Generate edge padding using the art-square size.
  const marginFrac = constrain(40 / Math.max(1, artSide), 0, 0.45);

  // Save the properties in a state object
  artData = {
    // Solid background for the central box so art pops against the image
    bgColor: color(random(20, 240), random(20, 240), random(20, 240)), 
    shapeType: random(types),
    arrangement: random(arrangements),
    shapes: []
  };

  // Generate individual properties for each shape
  for (let i = 0; i < numShapes; i++) {
    artData.shapes.push({
      // Store size as a ratio so it scales with responsive canvas/art region.
      sizeRatio: random(MIN_SHAPE_SIZE_RATIO, MAX_SHAPE_SIZE_RATIO),
      color: color(random(255), random(255), random(255), random(150, 255)), 
      sides: floor(random(5, 9)),
      // Normalized start/end positions within the art-square:
      // 0..1 corresponds to [startX..startX+artSide]
      startPX: 0,
      startPY: 0,
      endPX: 0,
      endPY: 0
    });
  }

  // Create deterministic start/end position states (00:00 vs 23:59 UTC).
  const seedStart = hashStringToSeed(`${seed}:start`);
  const seedEnd = hashStringToSeed(`${seed}:end`);

  // Start positions
  randomSeed(seedStart);
  for (let i = 0; i < numShapes; i++) {
    artData.shapes[i].startPX = random(marginFrac, 1 - marginFrac);
    artData.shapes[i].startPY = random(marginFrac, 1 - marginFrac);
  }

  // End positions
  randomSeed(seedEnd);
  for (let i = 0; i < numShapes; i++) {
    artData.shapes[i].endPX = random(marginFrac, 1 - marginFrac);
    artData.shapes[i].endPY = random(marginFrac, 1 - marginFrac);
  }
}

// --- SHAPE DRAWING HELPERS ---
function drawShape(type, x, y, size, sides) {
  if (type === 'circle') {
    circle(x, y, size);
  } else if (type === 'square') {
    rectMode(CENTER);
    square(x, y, size);
  } else if (type === 'triangle') {
    let r = size / 2;
    triangle(x, y - r, x - r, y + r, x + r, y + r);
  } else if (type === 'polygon') {
    drawPolygon(x, y, size / 2, sides);
  }
}

function drawPolygon(x, y, radius, npoints) {
  let angle = TWO_PI / npoints;
  beginShape();
  for (let a = 0; a < TWO_PI; a += angle) {
    let sx = x + cos(a) * radius;
    let sy = y + sin(a) * radius;
    vertex(sx, sy);
  }
  endShape(CLOSE);
}

// --- INTERACTION ---
function mousePressed() {
  // Click interaction disabled by request.
}

function keyPressed() {
  if (key === 'f' || key === 'F') {
    const isFullscreen = fullscreen();
    fullscreen(!isFullscreen);
    // Ensure layout updates immediately on fullscreen toggles.
    setTimeout(windowResized, 50);
    return false; // prevent browser default behavior
  }
}