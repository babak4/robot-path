import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const page_ = resolve("dist/index.html");

test("the built page opens from disk and makes no network requests", async ({ page }) => {
  expect(existsSync(page_), "run `npm run build` first").toBe(true);

  const requests: string[] = [];
  page.on("request", (request) => {
    if (!/^(file|data):/.test(request.url())) requests.push(request.url());
  });

  await page.goto(pathToFileURL(page_).href);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calling functions");
  await expect(page.getByRole("link", { name: "Read the Rust docs (free)" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your Rust code" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("the build is a single file", async () => {
  const { readdirSync } = await import("node:fs");
  expect(readdirSync("dist")).toEqual(["index.html"]);
});
