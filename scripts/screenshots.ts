import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { assemblePuzzle } from "../lib/assemble-puzzle";
import { SAMPLE_ID } from "../lib/keys";
import { parseHints, parseMatrix } from "../lib/parse";
import {
  SAMPLE_CENTER_LETTER,
  SAMPLE_HINTS,
  SAMPLE_LETTER_SET,
  SAMPLE_MATRIX,
  SAMPLE_PANGRAM_COUNT,
} from "../lib/sample";

const puzzle = assemblePuzzle(
  SAMPLE_ID,
  {
    ...parseMatrix(SAMPLE_MATRIX),
    centerLetter: SAMPLE_CENTER_LETTER,
    letterSet: SAMPLE_LETTER_SET,
    pangramCount: SAMPLE_PANGRAM_COUNT,
  },
  parseHints(SAMPLE_HINTS),
  null
);

async function captureScreenshots() {
  const origin = new URL("http://127.0.0.1:3000");
  origin.port = process.env.PORT ?? "3000";
  const output = await mkdtemp(join(tmpdir(), "bee-"));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    await page.route("**/api/puzzle?date=sample", (route) =>
      route.fulfill({ json: { puzzle } })
    );
    await page.route("**/api/puzzle/dates", (route) =>
      route.fulfill({ json: { completedDates: [], dates: [] } })
    );
    await page.goto(new URL("/sample", origin).href);
    for (const width of [390, 768, 1000, 1440]) {
      // biome-ignore lint/performance/noAwaitInLoops: captures share one viewport.
      await page.setViewportSize({ height: 1000, width });
      await page.getByRole("button", { name: "Hide matrix" }).waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const path = join(output, `sample-${width}.png`);
      await page.screenshot({
        animations: "disabled",
        path,
        // Hide only the dev badge during capture, preserving error overlays.
        style: "[data-next-badge-root] { display: none !important; }",
      });
      console.info(path);
    }
  } finally {
    await browser.close();
  }
}

captureScreenshots().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
