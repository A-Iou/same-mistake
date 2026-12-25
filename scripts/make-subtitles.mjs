/**
 * Writes subtitles from the recorded timeline.
 *
 * The ASS file declares PlayResX/PlayResY equal to the video frame, so FontSize
 * is interpreted in real pixels. Relying on the SRT plus force_style makes libass
 * scale from its 288-line default and the text comes out roughly three times too
 * large.
 *
 *   node scripts/make-subtitles.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const outDir = join(process.cwd(), "demo-recording");
const { viewport, cues } = JSON.parse(
  readFileSync(join(outDir, "demo-timeline.json"), "utf8"),
);

const MAX_CHARS = 52;

/** Breaks a line into at most two balanced rows. */
function wrap(text) {
  if (text.length <= MAX_CHARS) return [text];
  const words = text.split(" ");
  const rows = [];
  let row = "";
  for (const word of words) {
    if (row && (row + " " + word).length > MAX_CHARS) {
      rows.push(row);
      row = word;
    } else {
      row = row ? `${row} ${word}` : word;
    }
  }
  if (row) rows.push(row);
  return rows;
}

const pad = (n, w) => String(n).padStart(w, "0");

const srtTime = (ms) =>
  `${pad(Math.floor(ms / 3_600_000), 2)}:${pad(Math.floor(ms / 60_000) % 60, 2)}:` +
  `${pad(Math.floor(ms / 1000) % 60, 2)},${pad(ms % 1000, 3)}`;

const assTime = (ms) =>
  `${Math.floor(ms / 3_600_000)}:${pad(Math.floor(ms / 60_000) % 60, 2)}:` +
  `${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(Math.floor((ms % 1000) / 10), 2)}`;

const srt = cues
  .map((c, i) =>
    [i + 1, `${srtTime(c.startMs)} --> ${srtTime(c.endMs)}`, wrap(c.text).join("\n"), ""].join(
      "\n",
    ),
  )
  .join("\n");
writeFileSync(join(outDir, "demo-subtitles.srt"), srt, "utf8");

const ass = [
  "[Script Info]",
  "ScriptType: v4.00+",
  "WrapStyle: 2",
  "ScaledBorderAndShadow: yes",
  `PlayResX: ${viewport.width}`,
  `PlayResY: ${viewport.height}`,
  "",
  "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  // BorderStyle 1 (outline + shadow). An opaque box is drawn per line and its
  // width tracks that line's text, which reads as two mismatched blocks.
  "Style: Narration,Segoe UI,23,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,3.2,1.4,2,60,60,32,1",
  "",
  "[Events]",
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ...cues.map(
    (c) =>
      `Dialogue: 0,${assTime(c.startMs)},${assTime(c.endMs)},Narration,,0,0,0,,` +
      wrap(c.text).join("\\N"),
  ),
  "",
].join("\n");
writeFileSync(join(outDir, "demo-subtitles.ass"), ass, "utf8");

console.log(`Subtitles: ${cues.length} cues at ${viewport.width}x${viewport.height}`);
