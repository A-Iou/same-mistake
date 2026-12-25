/**
 * Runs the same flow as record-demo.mjs but captures screenshots and asserts the
 * insight card actually appears, so a recording is never shipped on faith.
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const dir = process.env.PLAYWRIGHT_DIR;
const { chromium } = dir ? require(join(dir, "playwright")) : require("playwright");

const port = process.argv.includes("--port")
  ? process.argv[process.argv.indexOf("--port") + 1]
  : "3003";
const shots = join(process.cwd(), "demo-recording", "shots");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const MISTAKES = [
  {
    question:
      "Write a shell script that prints the first n and last n lines of a file, where n comes from a positional parameter and defaults to 3",
    answer: "head -n $1 file; tail -n $1 file",
    reason: "I knew it but slipped up",
  },
  {
    question: "Write a recursive function that returns the height of a binary tree",
    answer:
      "int height(Node* root) { return 1 + max(height(root->left), height(root->right)); }",
    reason: "Not sure",
  },
];

const browser = await chromium.launch({ channel: "msedge", headless: false });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
mkdirSync(shots, { recursive: true });

await page.goto(`http://localhost:${port}`, { waitUntil: "networkidle" });
await page.evaluate(() => window.localStorage.clear());
await page.reload({ waitUntil: "networkidle" });
await page.screenshot({ path: join(shots, "01-empty.png") });

let i = 0;
for (const m of MISTAKES) {
  i += 1;
  await page.getByPlaceholder(/Schedule a job/).fill(m.question);
  await page.getByPlaceholder(/2 2 \* \* \*/).fill(m.answer);
  await page.getByRole("button", { name: m.reason }).click();
  await page.getByRole("button", { name: /Analys/ }).click();
  await page.locator(".card .mechanism").nth(i - 1).waitFor({ timeout: 150_000 });
  await wait(1500);
  await page.screenshot({ path: join(shots, `0${i + 1}-mistake-${i}.png`), fullPage: true });
}

const insight = page.locator(".card.insight").first();
const appeared = await insight
  .waitFor({ timeout: 90_000 })
  .then(() => true)
  .catch(() => false);

if (appeared) {
  console.log("INSIGHT:", (await insight.locator("h3").innerText()).trim());
  await page.screenshot({ path: join(shots, "04-insight.png"), fullPage: true });
} else {
  console.error("INSIGHT CARD DID NOT APPEAR");
  await page.screenshot({ path: join(shots, "04-no-insight.png"), fullPage: true });
}

await page.setViewportSize({ width: 414, height: 896 });
await wait(800);
await page.screenshot({ path: join(shots, "05-mobile.png"), fullPage: true });

await browser.close();
process.exitCode = appeared ? 0 : 1;
