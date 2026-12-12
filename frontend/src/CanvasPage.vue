<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  fromPosition,
  toPosition,
  type AuthUser,
  type CanvasArea,
  type CanvasSize,
  type CanvasState,
  type PaletteColor,
} from '@mifplace/shared';
import {
  CooldownError,
  LockedError,
  SignedOutError,
  getCanvas,
  getCanvasSize,
  getCooldown,
  getPalette,
  placePixel,
} from './api';
import { getSession } from './auth';
import type { NewBloom } from './blooms';
import { glowColor } from './glow';
import { connectLive, type LiveConnection, type LivePixel, type LiveState } from './live';
import { colorName, texts } from './texts';
import { useActivity } from './useActivity';
import { useBlooms } from './useBlooms';
import { useCooldown } from './useCooldown';
import { useTopLights } from './useTopLights';
import { clickAction, type Cell } from './view';
import ActivityTicker from './components/ActivityTicker.vue';
import CanvasView from './components/CanvasView.vue';
import LoadState from './components/LoadState.vue';
import PaletteDock from './components/PaletteDock.vue';
import PixelStrip from './components/PixelStrip.vue';
import TopBar from './components/TopBar.vue';
import TopLights from './components/TopLights.vue';

// The canvas page: loads the canvas, follows the live updates and places pixels. How things
// look is up to the components; this file holds the state and wires them together.
// App.vue shows it once the visitor is signed in.

defineProps<{ user: AuthUser }>();
const emit = defineEmits<{
  // The user asked to sign out
  signOut: [];
  // The server says there is no session any more: it expired, the user signed out in another
  // tab or changed the password elsewhere, or the account was blocked
  signedOut: [];
}>();

// A failed request: true if it failed because the session is gone, which the page is told
function sessionGone(error: unknown): boolean {
  if (!(error instanceof SignedOutError)) return false;
  emit('signedOut');
  return true;
}

// The server ended the live connection for a session that is over, or did not accept a new
// one (live.ts, onRefused): ask who is signed in. If the server cannot be reached, there is
// nothing to conclude and the connection simply keeps trying.
async function checkSession() {
  try {
    if ((await getSession()) === 'anonymous') emit('signedOut');
  } catch {
    // No answer: nothing to conclude
  }
}

// Colors from the server, loaded together with the canvas
const palette = ref<PaletteColor[]>([]);

// Canvas size from the server. It does not change, so it is loaded only once.
const canvasSize = ref<CanvasSize | null>(null);

// Currently selected color (the first palette color by default)
const selectedColor = ref<PaletteColor | null>(null);

// The cell the next pixel goes to: picked with a click, placed with a second click on it,
// the button or Enter (FR-7). Once the pixel is placed it is let go, so the ring and the
// loupe close; after a failure it stays, to try again.
const selectedCell = ref<Cell | null>(null);

const canvasView = ref<InstanceType<typeof CanvasView> | null>(null);
const ticker = ref<InstanceType<typeof ActivityTicker> | null>(null);

// Is the canvas still loading? Did loading or the last pixel fail?
const loading = ref(true);
const loadError = ref(false);
const pixelError = ref('');
// The locked areas the server named in its refusals while this page is open (FR-17): a pick
// inside one says so before the user waits out the cooldown for a refusal
const lockedAreas = ref<CanvasArea[]>([]);
const inArea = (area: CanvasArea, cell: Cell) =>
  cell.x >= area.x0 && cell.x <= area.x1 && cell.y >= area.y0 && cell.y <= area.y1;
const sameArea = (a: CanvasArea, b: CanvasArea) =>
  a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
const placing = ref(false);
const ready = computed(() => !loading.value && !loadError.value);

// The countdown to the next pixel (FR-10). Selecting cells and looking around still work
// while it runs; only placing waits. It is read from the server when the page opens (so a
// reload keeps it), after every pixel, when the tab comes back and after a reconnect.
const cooldown = useCooldown();

// Said to screen readers when the countdown starts and ends, not every second
const cooldownAnnouncement = ref('');
watch(cooldown.waiting, (waiting) => {
  cooldownAnnouncement.value = waiting
    ? texts.cooldown(cooldown.remainingMs.value)
    : texts.cooldownOver;
});

// Asks the server how long is left. Without an answer the countdown stays as it was: the
// server checks every pixel anyway.
async function refreshCooldown() {
  try {
    await cooldown.refresh(getCooldown);
  } catch (error) {
    if (sessionGone(error)) return;
    console.error(error);
  }
}

// Timers sleep in a background tab: when it comes back, work the time out again and ask
function onVisibilityChange() {
  if (document.visibilityState !== 'visible') return;
  cooldown.sync();
  void refreshCooldown();
}

// Flashes where other people's pixels have just arrived (MP-117)
const { blooms, add: addBlooms } = useBlooms();

// Lights from the top of the page in the colours of new pixels, at most three at once
const { lights: topLights, add: addTopLights } = useTopLights();

// How busy the canvas is, for the light of the page
const { summary: activity, record: recordActivity } = useActivity();

// The live connection to /api/ws: other people's pixels arrive here (docs/api.md, section 3).
// While it is reconnecting the updates are paused, and the page says so.
let live: LiveConnection | null = null;
// null until the first connection starts
const liveState = ref<LiveState | null>(null);
// How many pages are connected, from the server; null until it says
const online = ref<number | null>(null);

// Get the palette, the canvas size (only the first time) and the pixels from the server
// (all at once), draw the canvas and follow the live updates from its checkpoint. The
// cooldown comes alongside, apart: the canvas shows without it.
async function loadCanvas() {
  loading.value = true;
  loadError.value = false;
  void refreshCooldown();
  try {
    const [colors, size, state] = await Promise.all([
      getPalette(),
      canvasSize.value ?? getCanvasSize(),
      getCanvas(),
    ]);
    canvasSize.value = size;
    palette.value = colors;
    // After "try again" keep the selected color if the server still has it
    selectedColor.value = colors.find((c) => c.id === selectedColor.value?.id) ?? colors[0];
    showSnapshot(size, state);
  } catch (error) {
    if (sessionGone(error)) return;
    console.error(error);
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

// After a reset: a new snapshot with the palette, the size and the view kept
async function reloadSnapshot() {
  if (!canvasSize.value) return loadCanvas();
  try {
    showSnapshot(canvasSize.value, await getCanvas());
  } catch (error) {
    if (sessionGone(error)) return;
    console.error(error);
    loadError.value = true;
  }
}

// Draws the snapshot and connects from its checkpoint, so nothing between the two is lost.
// The old connection, if any, is closed first: one socket per page.
function showSnapshot(size: CanvasSize, state: CanvasState) {
  canvasView.value?.draw(size, state, palette.value);
  live?.close();
  // Only the checkpoint: the connection does not need to keep the pixels of the snapshot alive
  live = connectLive(
    { eventId: state.eventId, timestamp: state.timestamp },
    {
      onPixels: paintLivePixels,
      onReset: reloadSnapshot,
      onState: (state) => {
        // Back after a break (asleep, offline): the cooldown may have changed meanwhile
        if (state === 'connected' && liveState.value === 'reconnecting') void refreshCooldown();
        liveState.value = state;
      },
      onOnline: (count) => (online.value = count),
      onRefused: () => void checkSession(),
    }
  );
}

// Paints the pixels of one live batch. Our own pixel comes back too, painting it twice is
// fine, and its bloom comes from here. A negative color id is an unpainted cell (the
// background), an id the palette does not have is skipped, as drawCanvas does.
function paintLivePixels(pixels: LivePixel[]) {
  const size = canvasSize.value;
  if (!size) return;
  const colorById = new Map(palette.value.map(({ id, color }) => [id, color]));
  const arrived: NewBloom[] = [];
  for (const { pos, colorId } of pixels) {
    const color = colorId < 0 ? '#ffffff' : colorById.get(colorId);
    if (!color) continue;
    const cell = fromPosition(size, pos);
    canvasView.value?.paint(cell, color);
    if (colorId >= 0) arrived.push({ ...cell, color });
  }
  // Blooms and top lights are light: a dark pixel shines in the neutral light. The ticker shows
  // the real colour.
  const lights = arrived.map((pixel) => ({ ...pixel, color: glowColor(pixel.color) }));
  addBlooms(lights);
  addTopLights(lights.map((pixel) => pixel.color));
  recordActivity(arrived);
  ticker.value?.announce(arrived);
}

// A click picks the cell; a second click on the picked cell places the pixel (not while the
// cooldown runs: place() waits, the cell stays picked)
function onPick(cell: Cell) {
  if (clickAction(selectedCell.value, cell) === 'place') {
    void place();
  } else {
    selectedCell.value = cell;
    pixelError.value = '';
  }
}

// Send the pixel to the server, draw it only if the server accepts it. Nothing while the
// cooldown runs; the server would refuse it anyway.
async function place() {
  const size = canvasSize.value;
  const cell = selectedCell.value;
  const color = selectedColor.value;
  if (!size || !cell || !color || placing.value || cooldown.waiting.value) return;

  placing.value = true;
  try {
    // The server checks the position again, it does not trust the client
    const placed = await placePixel(toPosition(size, cell.x, cell.y), color.id);
    pixelError.value = '';
    // Placed: the areas this page thought locked there are open again
    lockedAreas.value = lockedAreas.value.filter((area) => !inArea(area, cell));
    canvasView.value?.paint(cell, color.color);
    // Placed: let go of the cell, unless another one was picked while the request was out
    if (selectedCell.value?.x === cell.x && selectedCell.value.y === cell.y) letGo();
    // The cooldown starts: the answer says how long
    cooldown.apply(placed);
  } catch (error) {
    if (sessionGone(error)) return;
    // Not a failure: a pixel from another tab started the cooldown. The button counts down.
    if (error instanceof CooldownError) {
      pixelError.value = '';
      cooldown.apply(error.state);
      return;
    }
    // Not a failure either: the area is locked. The message says so, and the cell is let go,
    // so the button no longer offers a pixel that cannot go there; another pick clears it.
    if (error instanceof LockedError) {
      const { x0, y0, x1, y1 } = error.area;
      pixelError.value = texts.locked(x0, y0, x1, y1);
      if (!lockedAreas.value.some((area) => sameArea(area, error.area))) {
        lockedAreas.value = [...lockedAreas.value, error.area];
      }
      if (selectedCell.value?.x === cell.x && selectedCell.value.y === cell.y) letGo();
      return;
    }
    console.error(error);
    pixelError.value = texts.placeFailed;
  } finally {
    placing.value = false;
  }
}

// Enter places the pixel, Escape lets go of the cell. A focused button handles Enter itself.
function onKeyDown(event: KeyboardEvent) {
  if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement) {
    return;
  }
  if (event.key === 'Enter') void place();
  if (event.key === 'Escape') letGo();
}

// Escape or a click beside the canvas: no cell selected, so no ring and no loupe
function letGo() {
  selectedCell.value = null;
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisibilityChange);
  void loadCanvas();
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  live?.close();
});

const hint = computed(() => {
  const cell = selectedCell.value;
  if (!cell || !selectedColor.value) return texts.pickCell;
  // A cell in an area this page was refused in says so at once, also during the cooldown, as
  // a hint: the lock may have been lifted since, and the server decides
  const lock = lockedAreas.value.find((area) => inArea(area, cell));
  if (lock) return texts.lockedBefore(lock.x0, lock.y0, lock.x1, lock.y1);
  const name = colorName(selectedColor.value.color);
  if (cooldown.waiting.value) return texts.waitHint(name, cell.x, cell.y);
  return texts.confirmHint(name, cell.x, cell.y);
});
// The hints the bar under the canvas must fit, so it keeps its height (PaletteDock): each one
// the page may show, with the longest colour name and the widest coordinates, 8 in every digit.
// The dock lays them over each other, so the highest of them counts, not the one with the most
// characters: a character count is not a width.
const hintsToFit = computed(() => {
  const names = palette.value.map((c) => colorName(c.color));
  const name = names.reduce((a, b) => (b.length > a.length ? b : a), '');
  const widest = (n: number) => Number(String(Math.max(0, n - 1)).replace(/\d/g, '8'));
  const size = canvasSize.value ?? { width: 0, height: 0 };
  const [x, y] = [widest(size.width), widest(size.height)];
  return [
    texts.pickCell,
    texts.confirmHint(name, x, y),
    texts.waitHint(name, x, y),
    // The refusals take the hint's place, so they count too
    texts.placeFailed,
    texts.locked(x, y, x, y),
    texts.lockedBefore(x, y, x, y),
  ];
});
// While the cooldown runs the button counts down; else it says where the pixel goes
const placeLabel = computed(() => {
  if (cooldown.waiting.value) return texts.nextPixelIn(cooldown.remainingMs.value);
  const cell = selectedCell.value;
  return cell ? texts.place(cell.x, cell.y) : texts.placeNothing;
});
</script>

<template>
  <div
    class="page"
    :class="{ loaded: ready }"
    :style="{
      '--glow': glowColor(selectedColor?.color),
      '--energy': activity.energy,
    }"
  >
    <TopLights :lights="topLights" />
    <PixelStrip />
    <TopBar
      :live-state="ready ? liveState : null"
      :online="liveState === 'connected' ? online : null"
      :email="user.email"
      @sign-out="emit('signOut')"
    />

    <main class="stage">
      <LoadState v-if="!ready" :failed="loadError" @retry="loadCanvas" />
      <CanvasView
        v-show="ready"
        ref="canvasView"
        :size="canvasSize"
        :selected-cell="selectedCell"
        :selected-color="selectedColor?.color"
        :blooms="blooms"
        :paused="liveState === 'reconnecting'"
        @pick="onPick"
        @release="letGo"
      />
    </main>

    <PaletteDock
      v-show="ready"
      :palette="palette"
      :selected-id="selectedColor?.id"
      :hint="hint"
      :hints-to-fit="hintsToFit"
      :error="pixelError"
      :place-label="placeLabel"
      :can-place="selectedCell !== null && !placing && !cooldown.waiting.value"
      :cooldown="cooldown.run.value"
      :announcement="cooldownAnnouncement"
      @select="selectedColor = $event"
      @place="place"
    />

    <ActivityTicker v-show="ready" ref="ticker" />
  </div>
</template>

<style scoped>
/* VU bordo lit by the colour the user holds (--glow). The light is brighter while many people
   paint (--energy, 0 to 1) and dims when the canvas is quiet. New pixels light it from the top
   for a moment (TopLights, behind the content: hence the own stacking context). */
.page {
  position: relative;
  isolation: isolate;
  height: 100dvh;
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto auto;
  overflow: hidden;
  background:
    radial-gradient(
      60% 55% at 50% 100%,
      color-mix(in srgb, var(--glow) calc(22% + var(--energy) * 20%), transparent),
      transparent
    ),
    radial-gradient(
      45% 45% at 50% 45%,
      color-mix(in srgb, var(--glow) calc(10% + var(--energy) * 10%), transparent),
      transparent
    ),
    var(--stage);
  transition:
    --glow 1.5s ease,
    --energy 2s ease;
}

.stage {
  position: relative;
  margin: 0 16px;
}

@media (max-width: 720px) {
  .stage {
    margin: 0 4px;
  }
}

/* The side layout (layout.ts, SIDE_LAYOUT_QUERY): on a phone held sideways the bar with the
   palette stands right of the canvas and runs down to the bottom, and the ticker sits under
   the canvas. Stacked, the bar and the top bar took all the height and the canvas got 0 px
   (MP-155). The side column is wide enough for swatches about as wide as on an upright phone,
   and scrolls should the bar not fit, so the button is never cut off. */
@media (orientation: landscape) and (max-height: 500px) {
  .page {
    grid-template-columns: minmax(0, 1fr) clamp(280px, 60vw, 400px);
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    grid-template-areas:
      'strip strip'
      'top top'
      'stage dock'
      'ticker dock';
  }

  .pixel-strip {
    grid-area: strip;
  }

  .top-bar {
    grid-area: top;
  }

  .stage {
    grid-area: stage;
    margin: 0 0 4px 16px;
  }

  /* While the canvas loads or failed to load, the bar and the ticker are hidden: the message
     takes the whole width, not the canvas column beside an empty one */
  .page:not(.loaded) .stage {
    grid-column: 1 / -1;
    grid-row: 3 / 5;
    margin-right: 16px;
  }

  .dock {
    grid-area: dock;
    min-height: 0;
    overflow-y: auto;
  }

  /* It ends at the canvas column: a rounded corner there, so it reads as the canvas's tray and
     not as a strip cut short. As low as on an upright phone (ActivityTicker.vue), so the
     canvas keeps 200 px on a 360 px phone held sideways with the browser bar showing */
  .page .ticker {
    grid-area: ticker;
    height: 32px;
    border-top-right-radius: 14px;
    font-size: 12px;
  }
}
</style>
