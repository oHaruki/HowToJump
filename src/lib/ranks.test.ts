import assert from "node:assert/strict";
import { test } from "node:test";
import { isOwnImageRequest } from "@/lib/ranks";

const ask = (headers: Record<string, string>) =>
  isOwnImageRequest(new Headers({ host: "aim.example", ...headers }));

test("a page of the site can draw an icon", () => {
  assert.equal(ask({ "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" }), true);
});

test("an icon does not open as a page of its own", () => {
  assert.equal(ask({ "sec-fetch-site": "none", "sec-fetch-dest": "document" }), false);
  assert.equal(ask({ "sec-fetch-site": "same-origin", "sec-fetch-dest": "document" }), false);
});

test("another site cannot draw an icon", () => {
  assert.equal(ask({ "sec-fetch-site": "cross-site", "sec-fetch-dest": "image" }), false);
});

test("without fetch metadata the referring page decides", () => {
  assert.equal(ask({ referer: "https://aim.example/ladder" }), true);
  assert.equal(ask({ referer: "https://elsewhere.example/" }), false);
  assert.equal(ask({ referer: "not a url" }), false);
  assert.equal(ask({}), false);
});
