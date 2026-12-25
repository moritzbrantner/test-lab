import { type Page, expect, test } from "@playwright/test";

const problems = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") found.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(problems.get(page)).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the last command shows the right and the wrong answer", async ({ page }) => {
  await page.goto("./?history=2");
  const commands = page.getByRole("region", { name: "Commands" });
  await expect(commands).toContainText("The answer should be #32. The engine says nobody.");
  await expect(
    page.getByRole("img", { name: "World with #12 at 59, 41; #32 at 54, 35" }),
  ).toBeVisible();
});

test("the table says why each test runs and what finds a failure", async ({ page }) => {
  await page.goto("selection/");
  const row = (name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });
  await expect(row("grid.neighbors-cell-border")).toContainText("YesCovers the changeNow");
  await expect(row("integration.seeded.grid")).toContainText(
    "NoA broader test covers itAfter the first failure",
  );
  await expect(page.locator('[data-runs="true"]')).toHaveCount(7);
});

test("the bars compare the chosen tests with all of them", async ({ page }) => {
  await page.goto("selection/");
  const bars = page.getByRole("list", { name: "Chosen tests compared with all tests" });
  await expect(bars.getByRole("listitem")).toHaveText([
    "7 of 30 tests23%",
    "22,052 of 45,240 operations49%",
    "4 of 10 failing tests40%",
  ]);
  await page.getByRole("button", { name: "No bug" }).click();
  await expect(bars.getByRole("listitem")).toHaveText([
    "7 of 30 tests23%",
    "22,052 of 62,117 operations36%",
  ]);
});

test("the page links to the other labs", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Labs" }).click();
  await expect(
    page.getByRole("dialog", { name: "Labs" }).getByRole("link", { name: /Cloth Lab/ }),
  ).toHaveAttribute("href", "https://moritzbrantner.github.io/cloth-lab/");
});

test("every page names itself and this lab in the tab and the link preview", async ({ page }) => {
  for (const [address, title] of [
    ["./", "Find a bug · Test Lab"],
    ["selection/", "Choose tests · Test Lab"],
  ] as const) {
    await page.goto(address);
    await expect(page).toHaveTitle(title);
    const content = (name: string) => page.locator(`meta[property="${name}"]`);
    await expect(content("og:title")).toHaveAttribute("content", title);
    await expect(content("og:image")).toHaveAttribute(
      "content",
      "https://moritzbrantner.github.io/ui/previews/test-lab.png",
    );
  }
});

test("the table fits the screen and still says why a test is skipped", async ({ page }) => {
  await page.goto("selection/");
  const row = page.getByRole("row", { name: /^integration.seeded.grid/ });
  await expect(row.getByText("A broader test covers it").filter({ visible: true })).toHaveCount(1);
  const hidden = await page
    .getByRole("table")
    .evaluate((table) => table.scrollWidth - table.parentElement!.clientWidth);
  expect(hidden).toBeLessThanOrEqual(0);
});
