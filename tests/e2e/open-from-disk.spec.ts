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
  await expect(page.getByRole("list", { name: "Your Rust code, as blocks" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("the built page carries the licences of what it bundles", async ({ page }) => {
  await page.goto(pathToFileURL(page_).href);
  // Read back as the browser parsed it, so a licence that ended the comment early would show.
  const comments = await page.evaluate(() => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    const found: string[] = [];
    while (walker.nextNode()) found.push(walker.currentNode.textContent ?? "");
    return found;
  });
  expect(comments).toHaveLength(1);
  const [text = ""] = comments;
  for (const part of [
    "SIL OPEN FONT LICENSE Version 1.1",
    "PERMISSION & CONDITIONS",
    "OTHER DEALINGS IN THE FONT SOFTWARE",
    "Copyright (c) 2015-present Jason Miller",
    "Copyright (C) 2018-2021 by Marijn Haverbeke",
    "Copyright 2014 The Nunito Project Authors",
    "Copyright 2014-2020 The Fira Code Project Authors",
  ]) {
    expect(text).toContain(part);
  }
  // Each shared licence appears once.
  expect(text.split("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007")).toHaveLength(2);
});

test("the build is a single file", async () => {
  const { readdirSync } = await import("node:fs");
  expect(readdirSync("dist")).toEqual(["index.html"]);
});
