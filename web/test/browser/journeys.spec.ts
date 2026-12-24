import { type Page, expect, test } from "@playwright/test";
import { transition } from "xstate";

import { type Event, type State, addressOf, addresses, machine } from "../journeys/model";
import { name, planJourneys, start } from "../journeys/plan";

const { journeys } = planJourneys();

const commands = (page: Page) =>
  page.getByRole("region", { name: "Commands" }).getByRole("listitem").getByRole("button");

async function act(page: Page, event: Event) {
  switch (event.type) {
    case "OPEN": {
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) await menu.click();
      return page.getByRole("link", { name: event.link, exact: true }).first().click();
    }
    case "PICK":
      return page
        .getByRole("group", { name: event.group })
        .getByRole("button", { name: event.button })
        .click();
    case "FIRST STEP":
      return page.getByRole("slider").press("Home");
    case "LAST STEP":
      return page.getByRole("slider").press("End");
    case "FIRST COMMAND":
      return commands(page).first().click();
    case "LAST COMMAND":
      return commands(page).last().click();
    case "BACK":
      return page.goBack();
    case "FORWARD":
      return page.goForward();
    case "RELOAD":
      return page.reload();
    case "OTHER COMMANDS":
      return page.getByRole("button", { name: "Try other random commands" }).click();
  }
}

async function expectState(page: Page, state: State, address = addressOf(state)) {
  const shown = addresses[addressOf(state)]!;
  await expect(page).toHaveURL((url) => url.pathname + url.search === `/test-lab${address}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(shown.heading);
  await expect(page.getByRole("main").locator('[aria-pressed="true"]')).toHaveText(shown.pressed);
  await expect(page.getByRole("status")).toHaveText(shown.says);
  const command = page.locator('[aria-current="step"]');
  await expect(command).toHaveCount(shown.command ? 1 : 0);
  if (shown.command) await expect(command).toContainText(shown.command);
}

test.describe.configure({ mode: "parallel" });

for (const [index, journey] of journeys.entries()) {
  test(`journey ${index + 1} of ${journeys.length}`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("./");
    let state: State = start;
    await expectState(page, state);
    for (const event of journey) {
      state = transition(machine, state, event)[0];
      await test.step(name(event), async () => {
        await act(page, event);
        await expectState(page, state);
      });
    }
    expect(problems).toEqual([]);
  });
}

test("a broken link shows the default instead of failing", async ({ page }) => {
  await page.goto("./?engine=nope&history=-3&step=99");
  await expectState(page, start, "/?engine=nope&history=-3&step=99");
  await page.goto("selection/?bug=nope&change=nope");
  await expect(page.locator('main [aria-pressed="true"]')).toHaveText([
    "Misses the next cell",
    "Searching the cells",
  ]);
});
