import { addTodos, expect, listedTexts, row, test } from "./fixtures";



test.describe("search", () => {
  test("turns the input into a search from the pencil, finds to-dos as it's typed, and keeps the to-do being written", async ({ popup }) => {
    await addTodos(popup, "Buy milk #home", "Call Café Sam", "Pay rent");

    const input = popup.getByLabel("New to-do");
    const toggle = popup.getByRole("button", { name: "Search to-dos" });
    const search = popup.getByRole("searchbox", { name: "Search to-dos" });
    const status = popup.locator("form p.sr-only[role=status]");

    await input.fill("Half-written");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(search).toBeFocused();
    await expect(input).toHaveCount(0);

    // Any case, no accents needed.
    await search.fill("cafe");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Call Café Sam"]);
    await expect(status).toContainText("1 to-do found");
    // The header still counts the whole list.
    await expect(popup.locator("header")).toContainText("0 of 3");

    await search.fill("nothing like it");
    await expect(popup.getByText("Nothing here matches “nothing like it”")).toBeVisible();
    await expect(status).toContainText("No to-dos found");

    // Enter goes to what it found; up from there comes back.
    await search.fill("rent");
    await search.press("Enter");
    await expect(row(popup, "Pay rent")).toBeFocused();
    await popup.keyboard.press("ArrowUp");
    await expect(search).toBeFocused();

    // Escape clears the search, then leaves it, with what was being written still there.
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect.poll(async () => listedTexts(popup)).toHaveLength(3);
    await search.press("Escape");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Half-written");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // Ctrl+F searches, even while writing; the pencil goes back, and the search with it.
    await input.press("Control+f");
    await expect(search).toBeFocused();
    await search.fill("#");
    await expect(popup.getByRole("listbox", { name: "Tag suggestions" }).getByRole("option").locator("span:first-child")).toHaveText(["#home"]);
    await search.press("Tab");
    await expect(search).toHaveValue("#home ");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Buy milk #home"]);
    await popup.getByRole("button", { name: "Clear the search" }).click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await search.fill("milk");
    await toggle.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Half-written");
    await expect.poll(async () => listedTexts(popup)).toHaveLength(3);
  });

  test("searches the list on show, and offers the others", async ({ popup }) => {
    await addTodos(popup, "Milk");
    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Work");
    await popup.keyboard.press("Enter");
    // The new list opens.
    await expect(popup.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");
    await addTodos(popup, "Oat milk", "Slides");

    await popup.getByRole("button", { name: "Search to-dos" }).click();
    await popup.getByRole("searchbox", { name: "Search to-dos" }).fill("MILK");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Oat milk"]);
    await expect(popup.getByText("1 more in other lists")).toBeVisible();

    await popup.getByRole("button", { name: "Search all lists" }).click();
    await expect(popup.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Milk", "Oat milk"]);
    await expect(popup.getByText(/more in other lists/)).toHaveCount(0);
    // The button went with the click; the search has the focus back.
    await expect(popup.getByRole("searchbox", { name: "Search to-dos" })).toBeFocused();
  });

  test("leaves the trash whole, so emptying it never takes what a search hides by surprise", async ({ popup }) => {
    await addTodos(popup, "Milk", "Old note");
    await row(popup, "Old note").focus();
    await popup.keyboard.press("Delete");
    await expect(popup.getByRole("button", { name: /^Trash · 1$/ })).toBeVisible();

    await popup.getByRole("button", { name: "Search to-dos" }).click();
    await popup.getByRole("searchbox", { name: "Search to-dos" }).fill("milk");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Milk"]);
    await expect(popup.getByRole("button", { name: /^Trash · 1$/ })).toBeVisible();
  });
});
