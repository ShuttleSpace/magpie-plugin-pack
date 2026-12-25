import { test } from "node:test";
import assert from "node:assert/strict";
import { answerMarkdown, answerText, escapeCell, markdownTable } from "../lib/webai/answer-markdown.mjs";
import { chatgptWebAiProfile } from "../lib/webai/profiles/chatgpt.mjs";
import { deepseekWebAiProfile } from "../lib/webai/profiles/deepseek-web.mjs";

test("a table becomes a GFM pipe table", () => {
  assert.equal(
    markdownTable([["列一", "列二"], ["甲", "乙"], ["丙", "丁"]]),
    "| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n| 丙 | 丁 |",
  );
});

test("a cell keeps its own pipes out of the table", () => {
  assert.equal(escapeCell("a|b"), "a\\|b");
  assert.equal(markdownTable([["a|b", "c"]]).split("\n")[0], "| a\\|b | c |");
});

test("a cell with a line break becomes one line", () => {
  assert.equal(escapeCell("第一行\n第二行"), "第一行 第二行");
});

test("rows shorter than the header are padded", () => {
  assert.equal(
    markdownTable([["a", "b"], ["c"]]),
    "| a | b |\n| --- | --- |\n| c |  |",
  );
});

test("an empty table is nothing", () => {
  assert.equal(markdownTable([]), "");
  assert.equal(markdownTable(null), "");
});

test("the blocks keep their order and their markdown shape", () => {
  const markdown = answerMarkdown([
    { type: "heading", level: 2, text: "对比" },
    { type: "text", text: "结果如下：" },
    { type: "table", rows: [["渠道", "状态"], ["chatgpt-web", "已登录"]] },
    { type: "list", ordered: false, items: ["第一条", "第二条"] },
    { type: "list", ordered: true, items: ["第一步"] },
    { type: "code", text: "npm test" },
  ]);
  assert.equal(
    markdown,
    [
      "## 对比",
      "结果如下：",
      "| 渠道 | 状态 |\n| --- | --- |\n| chatgpt-web | 已登录 |",
      "- 第一条\n- 第二条",
      "1. 第一步",
      "```\nnpm test\n```",
    ].join("\n\n"),
  );
});

test("a snapshot answers with its markdown blocks", () => {
  const snapshot = {
    text: "一 二 三",
    blocks: [{ type: "table", rows: [["一", "二", "三"]] }],
  };
  assert.equal(answerText(snapshot), "| 一 | 二 | 三 |\n| --- | --- | --- |");
});

test("a snapshot without blocks falls back to its plain text", () => {
  assert.equal(answerText({ text: "普通回答" }), "普通回答");
  assert.equal(answerText({ text: "普通回答", blocks: [] }), "普通回答");
  assert.equal(answerText(null), "");
});

test("both browser channels collect the answer's blocks", () => {
  for (const profile of [chatgptWebAiProfile, deepseekWebAiProfile]) {
    const read = profile.scripts.read();
    assert.match(read, /collectBlocks/);
    assert.match(read, /blocks: blocks/);
  }
});
