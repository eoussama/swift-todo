import type { Page } from "@playwright/test";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";



// The website, as built into `.output/site`. Motion is reduced, so sections
// show without waiting for their entrance and examples type in at once.

const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: Array<string> = [];

    page.on("pageerror", error => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await use(page);
    expect(errors, "errors on the page").toEqual([]);
  },
});

const demo = (page: Page) => page.getByRole("region", { name: "Swift TODO demo" });

test("reads fine without JavaScript, as rendered at build time", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your to-dos, one click away.");

  for (const name of ["Thirty seconds, start to done", "Just type it", "Small list, no small features", "Six skins, light and dark", "Get Swift TODO", "Questions, answered"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }

  await expect(demo(page).getByRole("checkbox")).toHaveCount(3);
  // Without the inline player, the trailer is a plain link to YouTube.
  await expect(page.getByRole("link", { name: /Play the Swift TODO trailer/ })).toHaveAttribute("href", "https://to.ouss.es/swift-todo/trailer");
  await context.close();
});

test("loads nothing from other sites until the trailer plays, then plays it in place", async ({ page }) => {
  const elsewhere: Array<string> = [];

  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost") {
      elsewhere.push(request.url());
    }
  });
  await page.route("https://www.youtube-nocookie.com/**", async route => route.fulfill({ contentType: "text/html", body: "<p>Trailer</p>" }));

  await page.goto("/");
  await page.evaluate(async () => document.fonts.ready);
  await page.mouse.wheel(0, 20_000);
  await page.waitForLoadState("networkidle");
  expect(elsewhere).toEqual([]);

  await page.getByRole("link", { name: /Play the Swift TODO trailer/ }).click();

  const player = page.locator("iframe[title='Swift TODO trailer']");

  await expect(player).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/Hq2HmWK0GEY\?autoplay=1/);
  await expect(player.contentFrame().getByText("Trailer")).toBeVisible();
});

test("reads dates as you type with the extension's parser, and celebrates when all is done", async ({ page }) => {
  await page.goto("/");

  const popup = demo(page);

  // The sample dates appear once the page knows today's date.
  await expect(popup.getByRole("listitem").first()).toContainText(/Today 3:00\sPM/);

  await page.getByRole("button", { name: "Call Sam tomorrow 6pm" }).click();
  await expect(popup.getByLabel("New to-do")).toHaveValue("Call Sam tomorrow 6pm");
  // Times are formatted by the browser, with a narrow space before PM.
  await expect(popup.getByRole("status").filter({ hasText: "Understood as" })).toContainText(/Tomorrow 6:00\sPM/);

  await popup.getByLabel("New to-do").press("Enter");
  await expect(popup.getByLabel("New to-do")).toHaveValue("");
  // At the end of the list, as in the extension.
  await expect(popup.getByRole("listitem").last()).toContainText("Call Sam");
  await expect(popup.getByRole("listitem").last()).toContainText(/Tomorrow 6:00\sPM/);
  await expect(popup.getByText("0 of 4 done")).toBeVisible();

  // Checked-off rows move down to Done (as new rows there), so take the first open one each time.
  for (let left = 4; left > 0; left--) {
    await expect(popup.getByRole("checkbox", { checked: false })).toHaveCount(left);
    await popup.getByRole("checkbox", { checked: false }).first().click();
  }

  await expect(popup.getByRole("button", { name: "Done · 4" })).toHaveAttribute("aria-expanded", "true");

  await expect(popup.getByText("All done!")).toBeVisible();

  await popup.getByRole("button", { name: "Start over" }).click();
  await expect(popup.getByText("0 of 3 done")).toBeVisible();
});

test("moves a repeating to-do to its next date when checked off", async ({ page }) => {
  await page.goto("/");

  const popup = demo(page);
  const input = popup.getByLabel("New to-do");

  await input.fill("Water the plants every 3 days #home");
  await expect(popup.getByRole("status").filter({ hasText: "Understood as" })).toContainText("Every 3 days");
  await input.press("Enter");

  const row = popup.getByRole("listitem").filter({ hasText: "Water the plants" });

  await expect(row.getByText("#home")).toBeVisible();
  // Checking it moves it along instead, so it stays unchecked.
  await row.getByRole("checkbox").click();
  await expect(popup.getByRole("status").filter({ hasText: /^Next: / })).toBeVisible();
  await expect(row.getByRole("checkbox")).not.toBeChecked();
});

test("shows each skin, light and dark", async ({ page }) => {
  await page.goto("/");

  const skins = page.locator("#skins");
  const SKINS = [
    ["notepad", "Notepad", "Stacked sheets"],
    ["sticky", "Sticky board", "A sticky note"],
    ["chalk", "Chalkboard", "Chalk on a green board"],
    ["scroll", "Scroll", "Parchment"],
    ["minimal", "Minimal", "Flat and calm"],
    ["aurora", "Aurora", "Clean and modern"],
  ] as const;

  for (const [id, name, about] of SKINS) {
    await skins.getByRole("radio", { name, exact: true }).check();

    for (const scheme of ["light", "dark"] as const) {
      await skins.getByRole("radio", { name: scheme === "light" ? "Light" : "Dark", exact: true }).check();
      await expect(skins.locator(".caption")).toContainText(about);
      // Notepad in light is the overview shot.
      await expect(skins.locator(`img[src*='${id === "notepad" && scheme === "light" ? "overview" : `skin-${id}-${scheme}`}']`)).toHaveCount(1);
    }
  }

  // Next goes in the extension's order, and wraps around after Aurora.
  await skins.getByRole("radio", { name: "Chalkboard", exact: true }).check();
  await skins.getByRole("button", { name: "Next skin" }).click();
  await expect(skins.getByRole("radio", { name: "Scroll", exact: true })).toBeChecked();
  await skins.getByRole("radio", { name: "Aurora", exact: true }).check();
  await skins.getByRole("button", { name: "Next skin" }).click();
  await expect(skins.getByRole("radio", { name: "Notepad", exact: true })).toBeChecked();
});

const stores = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../site/stores.json"), "utf8")) as Record<"chrome" | "edge" | "firefox", string>;
const STORE_PAGES = { Chrome: stores.chrome, Edge: stores.edge, Firefox: stores.firefox };

test("offers the visitor's browser first, straight to its store", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#top").getByRole("link", { name: /^Add to Chrome/ })).toHaveAttribute("href", STORE_PAGES.Chrome);

  const chrome = page.locator("#install li").filter({ hasText: "Chrome" });

  await expect(chrome.getByText("Your browser")).toBeVisible();

  for (const [name, url] of Object.entries(STORE_PAGES)) {
    await expect(page.locator("#install").getByRole("link", { name: new RegExp(`^Add to ${name}`) })).toHaveAttribute("href", url);
  }

  // With every store live, there's no zip to load by hand.
  await expect(page.getByText("Store listings are on the way")).toHaveCount(0);

  // Search engines get the same store pages.
  const data = JSON.parse((await page.locator("script[type='application/ld+json']").textContent())!) as { installUrl: Array<string> };

  expect(data.installUrl).toEqual(Object.values(STORE_PAGES));
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no detectable accessibility issues in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(async () => document.fonts.ready);

    const results = await new AxeBuilder({ page }).analyze();

    expect(results.violations.map(({ id, nodes }) => `${id}: ${nodes.map(node => node.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

for (const width of [320, 390, 768]) {
  test(`fits a ${width}-pixel screen without scrolling sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.evaluate(async () => document.fonts.ready);

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test("presses its buttons into their shadow, the header's small one like the install section's", async ({ page }) => {
  await page.goto("/");

  const install = page.locator("#install .button").first();

  for (const button of [page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Install" }), install]) {
    // Its card rises into place once scrolled to, and the button with it: pressed before that, it's no longer there.
    if (button === install) {
      await button.scrollIntoViewIfNeeded();
      await expect(page.locator("#install .browsers")).toHaveAttribute("data-shown");
    }

    // How far down the button is, and how far its shadow reaches below it.
    const pressed = async () => button.evaluate((element) => {
      const { transform, boxShadow } = getComputedStyle(element);

      return { down: new DOMMatrix(transform).m42, shadow: Number(/ 0px (\d+(?:\.\d+)?)px 0px/.exec(boxShadow)![1]) };
    });

    await button.hover();

    const { shadow } = await pressed();

    expect(shadow).toBeGreaterThan(1);
    await page.mouse.down();
    // It goes down as far as its shadow shrinks, so the shadow's own edge stays put.
    await expect.poll(pressed).toEqual({ down: shadow - 1, shadow: 1 });
    // Let go elsewhere, it isn't a click.
    await page.mouse.move(0, 400);
    await page.mouse.up();
    await expect.poll(pressed).toEqual({ down: 0, shadow });
  }
});

test("folds the section links and Privacy into a menu on phones, which closes on a pick", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");

  const bar = page.getByRole("navigation", { name: "Main" });

  await expect(bar.getByRole("link", { name: "Features" })).toBeHidden();
  await bar.getByText("Menu").click();
  await expect(bar.getByRole("link", { name: "Privacy" })).toBeVisible();
  await bar.getByRole("link", { name: "Features" }).click();
  await expect(page).toHaveURL(/#features$/);
  await expect(bar.getByRole("link", { name: "Features" })).toBeHidden();
});

test("links to the privacy policy, a page made from PRIVACY.md", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL("/privacy/");
  await expect(page).toHaveTitle("Privacy policy – Swift TODO");

  const policy = readFileSync(resolve(import.meta.dirname, "../../PRIVACY.md"), "utf8");
  const headings = [...policy.matchAll(/^#{1,6} (.+)$/gm)].map(match => match[1]!.trim());

  await expect(page.getByRole("heading")).toHaveText(headings);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
  await expect(page.locator("code", { hasText: "storage.sync" })).toBeVisible();
  await expect(page.getByRole("link", { name: "hi@ouss.es" })).toHaveAttribute("href", "https://to.ouss.es/mail");

  // The sections link back to the home page.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "FAQ" }).click();
  await expect(page).toHaveURL("/#faq");
});

test("opens links to other sites in a new tab, and the site's own in the same one", async ({ page }) => {
  for (const path of ["/", "/privacy/"]) {
    await page.goto(path);

    const links = await page.locator("a[href]").evaluateAll(anchors => anchors.map(anchor => ({
      href: anchor.getAttribute("href")!,
      target: anchor.getAttribute("target"),
      rel: anchor.getAttribute("rel") ?? "",
      // What a screen reader says for it: its label, or its text.
      name: anchor.getAttribute("aria-label") ?? anchor.textContent ?? "",
    })));
    const outside = links.filter(link => link.href.startsWith("http"));

    expect(outside.length, `links to other sites on ${path}`).toBeGreaterThan(0);

    for (const link of outside) {
      expect(link, link.href).toMatchObject({ target: "_blank", rel: expect.stringContaining("noopener"), name: expect.stringMatching(/\(opens in a new tab\)$/) });
    }

    for (const link of links.filter(link => link.href.startsWith("/") || link.href.startsWith("#"))) {
      expect(link.target, link.href).toBeNull();
    }
  }
});

test("marks a link that only starts opening a tab later, once", async ({ page }) => {
  await page.goto("/");

  // Like the hero's button once it knows the visitor's store.
  const name = await page.evaluate(async () => {
    const link = document.querySelector<HTMLAnchorElement>("a[href='#install']")!;

    link.target = "_blank";
    await new Promise(resolve => setTimeout(resolve, 50));
    link.target = "_blank";
    await new Promise(resolve => setTimeout(resolve, 50));

    return link.getAttribute("aria-label") ?? link.textContent;
  });

  expect(name).toMatch(/\(opens in a new tab\)$/);
  expect(name!.match(/opens in a new tab/g)).toHaveLength(1);
});

test("keeps a checked box checked-looking under the pointer", async ({ page }) => {
  await page.goto("/");

  // By text: checking a row moves it to the bottom.
  const box = demo(page).getByRole("listitem").filter({ hasText: "Send the quarterly report" }).locator(".box");

  await box.getByRole("checkbox").check();
  await box.hover();
  await expect(box.locator(".fake")).toHaveCSS("background-color", "rgb(57, 200, 154)");
});

test("draws reading progress as the extension's pencil, growing as the page scrolls", async ({ page }) => {
  await page.goto("/");

  const pencil = page.getByRole("banner").locator(".pencil");

  for (const part of [".eraser", ".band", ".body", ".tip"]) {
    await expect(pencil.locator(part)).toBeAttached();
  }

  const width = async () => pencil.locator(".grow").evaluate(element => element.getBoundingClientRect().width);
  const start = await width();

  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight / 2, behavior: "instant" }));
  await expect.poll(width).toBeGreaterThan(start + 100);
});

test("slides FAQ answers open and shut, or simply toggles them with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");

  const question = page.locator("#faq details").first();
  // Only the height slide; the questions' entrance can be running too.
  const sliding = async () => question.evaluate(element => element.getAnimations()
    .filter(animation => (animation.effect as KeyframeEffect).getKeyframes().some(frame => "height" in frame))
    .length);

  await question.locator("summary").click();
  expect(await sliding()).toBe(1);
  await expect(question).toHaveAttribute("open");
  await expect(question.locator("p")).toBeVisible();
  await expect.poll(sliding).toBe(0);

  await question.locator("summary").click();
  expect(await sliding()).toBe(1);
  await expect(question).not.toHaveAttribute("open");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await question.locator("summary").click();
  expect(await sliding()).toBe(0);
  await expect(question).toHaveAttribute("open");
});

test("sets the footer links in two rows, beside the two on the left", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  const tops = await page.getByRole("contentinfo").getByRole("listitem").evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().top)));

  expect(tops).toHaveLength(4);
  expect(new Set(tops).size).toBe(2);
  await expect(page.getByRole("contentinfo").getByRole("link", { name: /^Leave a tip/ })).toHaveAttribute("href", "https://to.ouss.es/tip");
});

test("shows the whole hero at once with reduced motion, without waiting for its entrance", async ({ page }) => {
  await page.goto("/");

  for (const element of await page.locator("#top .copy > *, #top .shot").all()) {
    expect(await element.evaluate(node => getComputedStyle(node).opacity)).toBe("1");
  }
});
