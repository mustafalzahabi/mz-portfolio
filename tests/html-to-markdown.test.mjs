import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToMarkdown, markdownToHtml } from "../public/scripts/markdown.js";

test("htmlToMarkdown: inline formatting", () => {
  assert.equal(htmlToMarkdown("<p>Hi <strong>bold</strong> and <em>it</em> and <code>x</code></p>"), "Hi **bold** and *it* and `x`");
  assert.equal(htmlToMarkdown('<p><a href="https://a.com">A</a></p>'), "[A](https://a.com)");
  assert.equal(htmlToMarkdown('<p><a href="javascript:alert(1)">bad</a></p>'), "bad");
});

test("htmlToMarkdown: blocks", () => {
  assert.equal(htmlToMarkdown("<h2>T</h2><p>a</p><p>b</p>"), "## T\n\na\n\nb");
  assert.equal(htmlToMarkdown("<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>"), "- a\n- b\n  - c");
  assert.equal(htmlToMarkdown("<ol><li>a</li><li>b</li></ol>"), "1. a\n2. b");
  assert.equal(htmlToMarkdown("<blockquote><p>q</p></blockquote>"), "> q");
  assert.equal(htmlToMarkdown('<pre><code class="language-js">let a = 1;\n</code></pre>'), "```js\nlet a = 1;\n```");
  assert.equal(htmlToMarkdown("<p>a</p><hr><p>b</p>"), "a\n\n---\n\nb");
});

test("htmlToMarkdown: contenteditable output and junk", () => {
  assert.equal(htmlToMarkdown("<div>one</div><div>two</div>"), "one\n\ntwo");
  assert.equal(htmlToMarkdown('<p style="color:red">x<script>alert(1)</script></p>'), "x");
  assert.equal(htmlToMarkdown("<p>1. not a list &amp; *stars*</p>"), "1\\. not a list & \\*stars\\*");
});

test("htmlToMarkdown round-trips markdownToHtml", () => {
  const md = "# Title\n\nSome **bold** and *italic* with a [link](https://x.com/).\n\n- one\n- two\n  - nested\n\n> quote\n\n```js\nconst a = 1;\n```";
  assert.equal(htmlToMarkdown(markdownToHtml(md)).replace(/\\/g, ""), md);
});
