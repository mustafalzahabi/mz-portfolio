// The blog list's pure helpers: series with their counts, and the list's address
import { test } from "node:test";
import assert from "node:assert/strict";

import { seriesOf, listQuery } from "../../public/scripts/posts.js";

test("seriesOf counts the parts, in the order the series first appear", () => {
  const posts = [{ series: "B" }, { series: "" }, { series: "A" }, {}, { series: "B" }];
  assert.deepEqual(seriesOf(posts), [{ name: "B", count: 2 }, { name: "A", count: 1 }]);
  assert.deepEqual(seriesOf([]), []);
});

test("listQuery sets the tag and the page, and leaves out the defaults", () => {
  assert.equal(listQuery("", {}), "");
  assert.equal(listQuery("", { tag: "essays", page: 1 }), "?tag=essays");
  assert.equal(listQuery("?tag=java&page=3", { tag: "", page: 1 }), "");
  assert.equal(listQuery("?tag=java", { tag: "essays", page: 2 }), "?tag=essays&page=2");
});

test("listQuery keeps the other parameters, and tags with special characters survive", () => {
  assert.equal(listQuery("?demo&tag=x", { page: 2 }), "?demo&page=2");
  for (const tag of ["c#", "c++", "a&b", "x=", "علوم", "two words"]) {
    assert.equal(new URLSearchParams(listQuery("", { tag })).get("tag"), tag);
  }
});
