// The backdrop of the sign-in screen (components/PixelField.vue): a faint grid where pixels of
// the default palette are placed one after another and fade away, as if people were drawing.
// Pure decoration: the real canvas is not shown before sign-in. A new pixel usually lands next
// to a recent one in the same colour, so small strokes and blobs grow instead of noise.

export const FIELD_PALETTE = [
  '#FFFFFF',
  '#ED1C24',
  '#FF7F27',
  '#FFF200',
  '#FFC90E',
  '#22B14C',
  '#00A2E8',
  '#99D9EA',
  '#3F48CC',
  '#A349A4',
  '#FFAEC9',
  '#B97A57',
] as const;

// Milliseconds: how often a pixel is placed, how long it lives, how long it takes to appear
// and to fade
export const FIELD_TIMING = { every: 160, life: 20_000, pop: 260, fade: 5_000 };

// One pixel to every this many cells when the page opens, so the field never starts empty
const SEED_DENSITY = 14;

export type FieldPixel = { x: number; y: number; color: string; born: number };

export type Field = {
  cols: number;
  rows: number;
  pixels: Map<string, FieldPixel>;
  // The last few pixels placed: the next one usually grows from one of them
  recent: FieldPixel[];
};

export function createField(): Field {
  return { cols: 0, rows: 0, pixels: new Map(), recent: [] };
}

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length)]!;
}

// The grid changed size: pixels that no longer fit are dropped
export function resizeField(field: Field, cols: number, rows: number): void {
  field.cols = cols;
  field.rows = rows;
  for (const [key, p] of field.pixels) if (p.x >= cols || p.y >= rows) field.pixels.delete(key);
  field.recent = field.recent.filter((p) => p.x < cols && p.y < rows);
}

export function placePixel(field: Field, born: number, random: () => number = Math.random): void {
  const { cols, rows } = field;
  if (cols === 0 || rows === 0) return;
  const near = field.recent.length > 0 && random() < 0.7 ? pick(field.recent, random) : undefined;
  const x = near ? near.x + pick([-1, 0, 1], random) : Math.floor(random() * cols);
  const y = near ? near.y + pick([-1, 0, 1], random) : Math.floor(random() * rows);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return;
  const color = near && random() < 0.8 ? near.color : pick(FIELD_PALETTE, random);
  const pixel = { x, y, color, born };
  field.pixels.set(`${x},${y}`, pixel);
  field.recent = [pixel, ...field.recent].slice(0, 6);
}

// Pixels of every age already on the field, so it looks lived in from the first frame
export function seedField(field: Field, now: number, random: () => number = Math.random): void {
  const { life, fade } = FIELD_TIMING;
  const count = Math.round((field.cols * field.rows) / SEED_DENSITY);
  for (let i = 0; i < count; i++) placePixel(field, now - random() * (life - fade), random);
}

// How visible a pixel is, 0 to 1: it pops in, stays, then fades. `still` (reduced motion):
// always fully visible.
export function pixelAlpha(p: FieldPixel, now: number, still = false): number {
  if (still) return 1;
  const { life, pop, fade } = FIELD_TIMING;
  const age = now - p.born;
  if (age < 0 || age >= life) return 0;
  if (age < pop) return age / pop;
  if (age > life - fade) return (life - age) / fade;
  return 1;
}

export function drawField(
  ctx: CanvasRenderingContext2D,
  field: Field,
  cell: number,
  now: number,
  still = false
): void {
  const width = field.cols * cell;
  const height = field.rows * cell;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = 'rgb(255 255 255 / 5%)';
  for (let x = 0; x <= field.cols; x++) ctx.fillRect(x * cell, 0, 1, height);
  for (let y = 0; y <= field.rows; y++) ctx.fillRect(0, y * cell, width, 1);

  for (const [key, p] of field.pixels) {
    const a = pixelAlpha(p, now, still);
    if (a <= 0) {
      field.pixels.delete(key);
      continue;
    }
    ctx.globalAlpha = a * 0.85;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x * cell + 1, p.y * cell + 1, cell - 1, cell - 1);
  }
  ctx.globalAlpha = 1;
}

// Runs the field on a canvas until the returned function is called. With reduced motion the
// field is drawn once (and again on resize) and nothing moves.
export function runField(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const field = createField();
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const now = () => window.performance.now();
  let cell = 24;
  let frame = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = width < 600 ? 18 : 24;
    resizeField(field, Math.ceil(width / cell), Math.ceil(height / cell));
  };
  const onResize = () => {
    resize();
    drawField(ctx, field, cell, now(), still);
  };

  resize();
  seedField(field, now());
  window.addEventListener('resize', onResize);
  if (still) {
    drawField(ctx, field, cell, now(), still);
    return () => window.removeEventListener('resize', onResize);
  }

  const timer = setInterval(() => placePixel(field, now()), FIELD_TIMING.every);
  const loop = (time: number) => {
    drawField(ctx, field, cell, time);
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', onResize);
  };
}
