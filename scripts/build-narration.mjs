/**
 * Assembles one narration track from the per-line WAVs, placing each clip at the
 * timestamp the recorder actually measured. Silence fills the gaps, so the audio
 * lines up with the video frame for frame without manual nudging.
 *
 *   node scripts/build-narration.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const outDir = join(process.cwd(), "demo-recording");
const voiceDir = join(outDir, "voice");
const timeline = JSON.parse(readFileSync(join(outDir, "demo-timeline.json"), "utf8"));

/** Returns the PCM body plus the format fields needed to rebuild a header. */
function readPcm(path) {
  const buf = readFileSync(path);
  const fmt = { channels: 0, sampleRate: 0, bitsPerSample: 0, byteRate: 0 };
  let data = null;
  let offset = 12;

  while (offset < buf.length - 8) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = buf.subarray(offset + 8, offset + 8 + size);

    if (id === "fmt ") {
      fmt.channels = body.readUInt16LE(2);
      fmt.sampleRate = body.readUInt32LE(4);
      fmt.byteRate = body.readUInt32LE(8);
      fmt.bitsPerSample = body.readUInt16LE(14);
    } else if (id === "data") {
      data = body;
    }
    offset += 8 + size + (size % 2);
  }

  if (!data) throw new Error(`No data chunk in ${path}`);
  return { fmt, data };
}

function wavHeader(fmt, dataLength) {
  const head = Buffer.alloc(44);
  const blockAlign = (fmt.channels * fmt.bitsPerSample) / 8;
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(36 + dataLength, 4);
  head.write("WAVE", 8, "ascii");
  head.write("fmt ", 12, "ascii");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(fmt.channels, 22);
  head.writeUInt32LE(fmt.sampleRate, 24);
  head.writeUInt32LE(fmt.sampleRate * blockAlign, 28);
  head.writeUInt16LE(blockAlign, 32);
  head.writeUInt16LE(fmt.bitsPerSample, 34);
  head.write("data", 36, "ascii");
  head.writeUInt32LE(dataLength, 40);
  return head;
}

const clips = timeline.cues.map((cue) => ({
  cue,
  ...readPcm(join(voiceDir, `${cue.key}.wav`)),
}));

const fmt = clips[0].fmt;
const mismatch = clips.find(
  (c) => c.fmt.sampleRate !== fmt.sampleRate || c.fmt.channels !== fmt.channels,
);
if (mismatch) throw new Error(`Clip format mismatch at ${mismatch.cue.key}`);

const bytesPerMs = fmt.byteRate / 1000;
const blockAlign = (fmt.channels * fmt.bitsPerSample) / 8;
/** Keeps every clip on a sample boundary; an odd offset turns into noise. */
const alignedOffset = (ms) =>
  Math.floor((ms * bytesPerMs) / blockAlign) * blockAlign;

const last = clips.at(-1);
const totalBytes =
  alignedOffset(last.cue.startMs) + last.data.length + alignedOffset(1000);
const track = Buffer.alloc(totalBytes); // zero-filled PCM is silence

for (const clip of clips) {
  clip.data.copy(track, alignedOffset(clip.cue.startMs));
}

const outPath = join(outDir, "demo-narration.wav");
writeFileSync(outPath, Buffer.concat([wavHeader(fmt, track.length), track]));

const seconds = (track.length / fmt.byteRate).toFixed(1);
console.log(`Narration: ${outPath} (${seconds}s, ${fmt.sampleRate} Hz)`);
for (const clip of clips) {
  const at = (clip.cue.startMs / 1000).toFixed(1).padStart(6);
  const len = (clip.data.length / fmt.byteRate).toFixed(1);
  console.log(`  ${at}s  ${clip.cue.key} (${len}s)`);
}
