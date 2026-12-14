<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { CanvasSize } from '@mifplace/shared';
import { SignedOutError, getHistory } from '../api';
import type { HistoryCache } from '../historyCache';
import { texts } from '../texts';
import {
  Replay,
  SPEEDS_MS,
  Timeline,
  defaultSpeed,
  fromDateTimeInput,
  loadHistory,
  toDateTimeInput,
  wholePeriod,
  type HistoryLog,
} from '../timelapse';

// The bar under the canvas in the History mode (MP-49, FR-20), in place of the palette: it reads
// the history (the first time the whole log, after that only what is new; with the copy kept in
// the browser, only what is new since the last visit), then plays it back on the canvas. Play and pause, a slider to any moment, the speed, and the period from - to. Each
// frame goes to the page through `draw`; the live canvas is not touched.
const props = defineProps<{
  // The history read so far: kept by the page, so opening the mode again reads only what is new
  log: HistoryLog;
  size: CanvasSize;
  // Draws one frame: the color id of every cell
  draw: (pixels: Int32Array) => void;
  // The copy of the log in the browser, between visits (historyCache.ts)
  cache?: HistoryCache;
}>();

const emit = defineEmits<{
  close: [];
  // The server says there is no session any more
  signedOut: [];
}>();

type Status = 'loading' | 'failed' | 'ready';
const status = ref<Status>('loading');
const percent = ref(0);

async function load() {
  status.value = 'loading';
  percent.value = 0;
  let failed = false;
  try {
    // The copy from an earlier visit first; the server then sends only what came since
    if (props.cache && props.log.length === 0) await props.cache.restore(props.log);
    await loadHistory(props.log, getHistory, (read, of) => {
      percent.value = of > 0 ? Math.min(100, Math.floor((read / of) * 100)) : 100;
    });
  } catch (error) {
    if (error instanceof SignedOutError) return emit('signedOut');
    console.error(error);
    failed = true;
  }
  // What was read is kept, also when the reading stopped half way: the next try goes on from it
  void props.cache?.save(props.log);
  if (failed) {
    status.value = 'failed';
    return;
  }
  start();
  status.value = 'ready';
}

const empty = computed(() => status.value === 'ready' && props.log.length === 0);

// The period and the speed the user chose, and the playback of them
const fromInput = ref('');
const toInput = ref('');
const bounds = ref({ from: 0, to: 0 });
const speed = ref(SPEEDS_MS[0]);
const timeline = shallowRef<Timeline | null>(null);
let replay: Replay | null = null;

// Where the playback is, in ms of (cut) log time from the start of the period; and the events
// the frame on the canvas shows
const playhead = ref(0);
const shown = ref(0);
const playing = ref(false);

// The whole log at the speed that plays it in about a minute, from its first frame
function start() {
  replay = new Replay(props.log, props.size.width * props.size.height);
  if (props.log.length === 0) return;
  const whole = wholePeriod(props.log);
  bounds.value = whole;
  fromInput.value = toDateTimeInput(whole.from);
  toInput.value = toDateTimeInput(whole.to);
  speed.value = defaultSpeed(props.log, whole.from, whole.to);
  setTimeline(new Timeline(props.log, whole.from, whole.to, speed.value), 0);
}

function setTimeline(next: Timeline, at: number) {
  timeline.value = next;
  playhead.value = Math.min(Math.max(0, at), next.duration);
  render(true);
}

// Shows the frame of the playhead, if it is not on the canvas already
function render(force = false) {
  const line = timeline.value;
  if (!line || !replay) return;
  const events = line.eventsAt(playhead.value);
  if (!force && events === replay.applied) return;
  replay.moveTo(events);
  shown.value = events;
  props.draw(replay.pixels);
}

// Another speed: the same frame stays, the clock runs at the new pace
watch(speed, (next) => {
  const line = timeline.value;
  if (!line || next === line.speed) return;
  const updated = new Timeline(props.log, line.from, line.to, next);
  setTimeline(updated, updated.timeOf(shown.value));
});

// Another period: back to its first frame. A field left empty or a period that ends before it
// starts is not taken: the fields go back to the period that plays.
function setPeriod() {
  const line = timeline.value;
  if (!line) return;
  const from = fromDateTimeInput(fromInput.value);
  const to = fromDateTimeInput(toInput.value);
  if (!(from < to)) {
    fromInput.value = toDateTimeInput(line.from);
    toInput.value = toDateTimeInput(line.to);
    return;
  }
  pause();
  setTimeline(new Timeline(props.log, from, to, line.speed), 0);
}

// The clock: requestAnimationFrame, `speed` ms of log time per second
let frame = 0;
let last = 0;

function tick(now: number) {
  const line = timeline.value;
  if (!line || !playing.value) return;
  playhead.value = Math.min(line.duration, playhead.value + ((now - last) / 1000) * line.speed);
  last = now;
  render();
  if (playhead.value >= line.duration) {
    playing.value = false;
    return;
  }
  frame = window.requestAnimationFrame(tick);
}

const atEnd = computed(() => !!timeline.value && playhead.value >= timeline.value.duration);

function play() {
  const line = timeline.value;
  if (!line || playing.value) return;
  // At the end: from the start again
  if (atEnd.value) {
    playhead.value = 0;
    render();
  }
  playing.value = true;
  last = window.performance.now();
  frame = window.requestAnimationFrame(tick);
}

function pause() {
  playing.value = false;
  window.cancelAnimationFrame(frame);
}

const toggle = () => (playing.value ? pause() : play());

function seek(event: Event) {
  playhead.value = Number((event.target as HTMLInputElement).value);
  render();
}

// Space plays and pauses, unless a control has the focus and uses it itself
function onKeyDown(event: KeyboardEvent) {
  if (event.key !== ' ' || status.value !== 'ready') return;
  const target = event.target;
  if (
    target instanceof HTMLButtonElement ||
    target instanceof HTMLInputElement ||
    target instanceof window.HTMLSelectElement
  ) {
    return;
  }
  event.preventDefault();
  toggle();
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  void load();
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  pause();
});

const moment = computed(() =>
  timeline.value ? texts.moment(timeline.value.momentOf(shown.value)) : ''
);
const playback = computed(() => {
  const line = timeline.value;
  if (!line) return '';
  return texts.playback((playhead.value / line.speed) * 1000, (line.duration / line.speed) * 1000);
});
const playLabel = computed(() => {
  if (playing.value) return texts.pause;
  return atEnd.value ? texts.replayAgain : texts.play;
});
</script>

<template>
  <footer class="dock history-dock">
    <section class="card" :aria-label="texts.history">
      <div v-if="status === 'loading'" class="status">
        <p>{{ texts.historyLoading(percent) }}</p>
        <div
          class="progress"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="percent"
        >
          <span :style="{ width: `${percent}%` }"></span>
        </div>
      </div>
      <div v-else-if="status === 'failed'" class="status">
        <p role="alert">{{ texts.historyFailed }}</p>
        <button type="button" class="chip" @click="load">{{ texts.retry }}</button>
      </div>
      <p v-else-if="empty" class="status">{{ texts.historyEmpty }}</p>

      <div v-else-if="timeline" class="player">
        <button
          type="button"
          class="play"
          :aria-label="playLabel"
          :title="playLabel"
          @click="toggle"
        >
          <svg v-if="playing" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.2-6.5a1 1 0 0 0 0-1.7L9.5 4.6A1 1 0 0 0 8 5.5z" />
          </svg>
        </button>
        <input
          class="scrub"
          type="range"
          min="0"
          :max="timeline.duration"
          step="any"
          :value="playhead"
          :aria-label="texts.position"
          :aria-valuetext="moment"
          @input="seek"
        />
        <span class="moment">{{ moment }}</span>
      </div>

      <div class="options">
        <template v-if="timeline && !empty && status === 'ready'">
          <label class="field">
            <span>{{ texts.speed }}</span>
            <select v-model.number="speed">
              <option v-for="option in SPEEDS_MS" :key="option" :value="option">
                {{ texts.speedOption(option) }}
              </option>
            </select>
          </label>
          <label class="field">
            <span>{{ texts.from }}</span>
            <input
              v-model="fromInput"
              type="datetime-local"
              :min="toDateTimeInput(bounds.from)"
              :max="toDateTimeInput(bounds.to)"
              @change="setPeriod"
            />
          </label>
          <label class="field">
            <span>{{ texts.to }}</span>
            <input
              v-model="toInput"
              type="datetime-local"
              :min="toDateTimeInput(bounds.from)"
              :max="toDateTimeInput(bounds.to)"
              @change="setPeriod"
            />
          </label>
          <span class="playback">{{ playback }}</span>
        </template>
        <button type="button" class="chip back" @click="emit('close')">
          {{ texts.backToLive }}
        </button>
      </div>
    </section>
  </footer>
</template>

<style scoped>
.dock {
  display: flex;
  justify-content: center;
  padding: 14px 16px 16px;
}

/* As the bar with the palette (PaletteDock), so switching modes does not move the canvas much */
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 960px;
  box-sizing: border-box;
  padding: 14px;
  border-radius: 20px;
  background: rgb(255 255 255 / 10%);
}

.status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  margin: 0;
  font-size: 15px;
}

.status p {
  margin: 0;
}

.progress {
  flex: 1 1 200px;
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: rgb(255 255 255 / 16%);
}

.progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #ffffff;
  transition: width 0.2s ease;
}

.player {
  display: flex;
  align-items: center;
  gap: 14px;
}

.play {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #ffffff;
  color: var(--stage);
  cursor: pointer;
  transition: transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1.3);
}

.play:active {
  transform: scale(0.94);
}

.play svg {
  width: 22px;
  height: 22px;
}

.scrub {
  flex: 1;
  min-width: 0;
  accent-color: #ffffff;
  cursor: pointer;
}

/* The moment the frame shows, in digits of one width so it does not twitch while it plays */
.moment {
  flex: none;
  min-width: 11ch;
  font-family: var(--font-live);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
}

.field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
}

.field select,
.field input {
  height: 36px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 0;
  border-radius: 10px;
  background: rgb(255 255 255 / 14%);
  color: var(--text);
  font: inherit;
  color-scheme: dark;
}

.field select option {
  color: var(--ink);
}

.playback {
  font-family: var(--font-live);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.chip {
  height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: rgb(255 255 255 / 14%);
  color: var(--text);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.chip:hover {
  background: rgb(255 255 255 / 22%);
}

/* Back to the live canvas: at the end of the row */
.back {
  margin-left: auto;
}

@media (max-width: 720px) {
  .dock {
    padding: 10px 12px 12px;
  }

  .moment {
    min-width: 0;
    font-size: 13px;
  }

  .field {
    flex: 1 1 140px;
  }

  .field select,
  .field input {
    flex: 1;
    min-width: 0;
  }

  .back {
    width: 100%;
    margin-left: 0;
  }
}

/* The side layout (layout.ts, SIDE_LAYOUT_QUERY): the bar stands right of the canvas, as the
   palette does; everything in one column */
@media (orientation: landscape) and (max-height: 500px) {
  .dock {
    flex-direction: column;
    justify-content: normal;
    padding: 0 16px 8px 8px;
  }

  .card {
    flex-shrink: 0;
    margin-block: auto;
    gap: 8px;
    padding: 10px 12px 12px;
    border-radius: 18px;
  }

  .field {
    flex: 1 1 100%;
  }

  .field select,
  .field input {
    flex: 1;
    min-width: 0;
  }

  .back {
    width: 100%;
    margin-left: 0;
  }
}
</style>
