/**
 * Records the demo walkthrough with Playwright, driving a real browser against
 * the running dev server. Output is a silent webm plus a timeline and an SRT
 * whose timestamps come from the actual run, so narration and subtitles line up
 * with what is on screen instead of being guessed afterwards.
 *
 *   node scripts/record-demo.mjs [--port 3003] [--channel msedge]
 *
 * The viewport is never resized mid-recording: Playwright writes a fixed-size
 * video, so a resize squeezes the page into a corner of the frame. The narrow
 * layout is captured by a separate run with --viewport mobile.
 *
 * Playwright is resolved from PLAYWRIGHT_DIR when set, so a bundled copy can be
 * used without adding it to this project's dependencies.
 *
 * Re-run it after any UI change to retake the whole demo identically.
 */
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const playwrightDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = playwrightDir
  ? require(join(playwrightDir, "playwright"))
  : require("playwright");

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};

const port = argOf("port", "3003");
const channel = argOf("channel", "msedge");
const viewportName = argOf("viewport", "desktop");
const outDir = join(process.cwd(), "demo-recording");
const baseUrl = `http://localhost:${port}`;

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 430, height: 932 },
};
const viewport = VIEWPORTS[viewportName] ?? VIEWPORTS.desktop;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const config = JSON.parse(readFileSync(join("scripts", "narration.json"), "utf8"));
const GAP_MS = config.gapMs ?? 450;
const voiceDir = join(outDir, "voice");

/** Duration of a PCM wav from its header, so beats match the spoken length. */
function wavDurationMs(path) {
  const buf = readFileSync(path);
  const byteRate = buf.readUInt32LE(28);
  let offset = 12;
  while (offset < buf.length - 8) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "data") return Math.round((size / byteRate) * 1000);
    offset += 8 + size + (size % 2);
  }
  throw new Error(`No data chunk in ${path}`);
}

/**
 * Narration is synthesised before recording, so each beat is held for exactly
 * as long as its line takes to speak instead of an estimate.
 */
const LINE_MS = Object.fromEntries(
  config.lines.map((l) => [l.key, wavDurationMs(join(voiceDir, `${l.key}.wav`)) + GAP_MS]),
);
const LINES = Object.fromEntries(config.lines.map((l) => [l.key, l.text]));

const MISTAKES = [
  {
    label: "shell",
    question:
      "Write a shell script that prints the first n and last n lines of a file, where n comes from a positional parameter and defaults to 3",
    answer: "head -n $1 file; tail -n $1 file",
    reason: "I knew it but slipped up",
  },
  {
    label: "tree",
    question: "Write a recursive function that returns the height of a binary tree",
    answer:
      "int height(Node* root) { return 1 + max(height(root->left), height(root->right)); }",
    reason: "Not sure",
  },
];

/** Types into a field at human speed so the viewer can follow along. */
async function typeField(page, placeholderFragment, text) {
  const field = page.getByPlaceholder(placeholderFragment);
  await field.click();
  await field.fill("");
  await field.type(text, { delay: 14 });
}

const srtTime = (ms) => {
  const h = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
  const m = String(Math.floor(ms / 60_000) % 60).padStart(2, "0");
  const s = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  const f = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${f}`;
};

function writeSubtitles(cues) {
  const srt = cues
    .map((c, i) =>
      [
        i + 1,
        `${srtTime(c.startMs)} --> ${srtTime(c.endMs)}`,
        c.text.replace(/(.{1,58})(\s|$)/g, "$1\n").trim(),
        "",
      ].join("\n"),
    )
    .join("\n");
  writeFileSync(join(outDir, "demo-subtitles.srt"), srt, "utf8");
}

async function main() {
  mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ channel, headless: false });
  const context = await browser.newContext({
    viewport,
    recordVideo: { dir: outDir, size: viewport },
  });

  // Video frames begin at context creation, so every cue is measured from here.
  const t0 = Date.now();
  const cues = [];
  const at = () => Date.now() - t0;

  /** Holds the current frame for as long as its narration line takes to speak. */
  async function say(key) {
    const text = LINES[key];
    const startMs = at();
    const duration = LINE_MS[key];
    await wait(duration);
    cues.push({ key, text, startMs, endMs: startMs + duration - GAP_MS });
  }

  /** Speaks over an action, so typing and waiting are not silent screen time. */
  async function sayWhile(key, action) {
    const text = LINES[key];
    const startMs = at();
    const duration = LINE_MS[key];
    await Promise.all([action, wait(duration)]);
    cues.push({ key, text, startMs, endMs: startMs + duration - GAP_MS });
  }

  const page = await context.newPage();

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.evaluate(() => window.localStorage.clear());
    await page.reload({ waitUntil: "networkidle" });

    await say("intro");

    let cards = 0;
    for (const mistake of MISTAKES) {
      cards += 1;
      const stage = cards === 1 ? "first" : "second";

      // Narration runs over the typing so the form never fills in silence.
      await sayWhile(
        stage,
        (async () => {
          await typeField(page, /Schedule a job/, mistake.question);
          await typeField(page, /2 2 \* \* \*/, mistake.answer);
          await page.getByRole("button", { name: mistake.reason }).click();
        })(),
      );

      await page.getByRole("button", { name: /Analys/ }).click();
      await sayWhile(
        `${stage}Wait`,
        page
          .locator(".card .mechanism")
          .nth(cards - 1)
          .waitFor({ timeout: 150_000 }),
      );
      await say(`${stage}Result`);
    }

    const insight = page.locator(".card.insight").first();
    await insight.waitFor({ timeout: 90_000 });
    await insight.scrollIntoViewIfNeeded();
    await say("insight");
    await say("close");
  } finally {
    await context.close();
    await browser.close();
  }

  const file = readdirSync(outDir).find((f) => f.endsWith(".webm"));
  if (!file) {
    console.error("No video produced.");
    process.exitCode = 1;
    return;
  }

  const stamped = `demo-${viewportName}.webm`;
  renameSync(join(outDir, file), join(outDir, stamped));
  writeFileSync(
    join(outDir, "demo-timeline.json"),
    JSON.stringify({ viewport, cues }, null, 2),
    "utf8",
  );
  writeSubtitles(cues);

  const total = cues.at(-1).endMs;
  console.log(`Recorded ${stamped} (${(total / 1000).toFixed(1)}s of narration)`);
  for (const c of cues) {
    console.log(`  ${srtTime(c.startMs)}  ${c.key}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
