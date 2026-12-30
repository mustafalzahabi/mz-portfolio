import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToMarkdown, markdownToBlocks, markdownToHtml } from "../../public/scripts/markdown.js";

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

// What the Write view does: a block that was edited is converted, the others keep their source.
const shown = (html) => html.replace(/<span class="math-inline"[^>]*>([\s\S]*?<\/math>)<\/span>/g, "$1").replace(/ data-tex="[^"]*" contenteditable="false"/g, "").replace(/\s+/g, " ");
const SAMPLES = [
  "| a | b |\n|:--|--:|\n| x \\| y | `c|d` |\n| **b** | 1<br>2 |",
  "- [ ] a\n- [x] b",
  "1. one\n\n  ```js\n  a = 1\n\n  b = 2\n  ```\n2. two\n  - x\n    - y",
  "<details>\n<summary>More **x**</summary>\n\nHi\n\n- a\n- b\n\n</details>\n\nafter",
  "a<sub>2</sub> and <kbd>Ctrl</kbd> H*a*llo snake_case_x \\_x\\_ 2 \\* 3 \\* 4",
  "It costs $5 and $10, x is $a_1 + b$ and \\$x\\$ too",
  "```math\n\\frac{1}{2}\n```",
  "See <https://a.com/x> and https://b.com/y_z. Also (https://c.com).",
  "> a\n>\n> - b\n> - c",
  "a  \nb",
  "\\<b\\> not bold",
  "~~x~~ and \\~~y\\~~",
  "`` a`b ``",
  "## T with `c`\ntext right under",
  "[x][r] and [y](https://q.com/a_(b))\n\n[r]: https://ref.com",
  "![a](https://i.com/x.png)\n\n<img src=\"https://i.com/y.png\" alt=\"q\" width=\"200\">",
  "```\nno lang\n```\n\n```c#\nx\n```",
  "5. five\n6. six",
  "# A\n## B\n- l\ntail",
];

test("htmlToMarkdown: editing a block never loses what else it holds (tables, math, tasks, nested code…)", () => {
  for (const md of SAMPLES) {
    const { blocks, refs } = markdownToBlocks(md);
    const back = htmlToMarkdown(blocks.map((b) => b.html).join("\n"));
    assert.equal(shown(markdownToHtml(`${back}\n\n${refs}`)), shown(markdownToHtml(md)), md);
  }
});

test("markdownToBlocks: the blocks render as the whole text does, and link definitions are kept apart", () => {
  const md = `${SAMPLES.filter((s) => !s.includes("[r]")).join("\n\n\n")}\n\nlast`;
  assert.equal(shown(markdownToBlocks(md).blocks.map((b) => b.html).join("\n")), shown(markdownToHtml(md)));
  assert.match(String(markdownToBlocks("[a][r]\n\n[r]: https://x.com").refs), /\[r\]: https:\/\/x\.com/);
});

test("markdown: <https://…> is a link, and a details title sits in its details", () => {
  assert.match(markdownToHtml("<https://a.com/x>"), /<a href="https:\/\/a.com\/x"/);
  assert.match(markdownToHtml("<me@a.com>"), /mailto:me@a.com/);
  assert.match(markdownToHtml("<details>\n<summary>T</summary>\n\nx\n\n</details>"), /<details>\s*<summary>T<\/summary>/);
});

test("htmlToMarkdown: a pasted table", () => {
  assert.equal(htmlToMarkdown("<table><tr><td>a</td><td>b|c</td></tr><tr><td><p>1</p></td></tr></table>").split("\n")[0], "| a | b\\|c |");
});
