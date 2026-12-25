/**
 * Markdown rendering for page-driven answers.
 *
 * The browser side (BLOCKS_JS) walks the answer's DOM and returns a small
 * block list; the Node side turns that list into markdown. Tables become GFM
 * pipe tables, so every agent (pi, Claude Code, Codex) shows the columns
 * instead of one flat column of text.
 */

/** Browser side: collects the answer DOM into block objects. */
export const BLOCKS_JS = `
  var cellText = function (cell) {
    return String(cell.innerText || cell.textContent || "").replace(/\\s*\\n+\\s*/g, " ").trim();
  };
  var collectBlocks = function (root) {
    var blocks = [];
    if (!root) return blocks;
    var blockSelector = "table, ul, ol, pre, div, p, h1, h2, h3, h4, h5, h6, li, blockquote";
    var walk = function (node) {
      var children = node.children || [];
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        var tag = (child.tagName || "").toUpperCase();
        if (tag === "TABLE") {
          var rows = [];
          var trs = child.rows || [];
          for (var r = 0; r < trs.length; r++) {
            var cells = trs[r].cells || [];
            var row = [];
            for (var c = 0; c < cells.length; c++) row.push(cellText(cells[c]));
            if (row.length) rows.push(row);
          }
          if (rows.length) blocks.push({ type: "table", rows: rows });
          continue;
        }
        if (tag === "UL" || tag === "OL") {
          var items = [];
          var lis = child.children || [];
          for (var l = 0; l < lis.length; l++) {
            var liText = String(lis[l].innerText || "").replace(/\\s*\\n+\\s*/g, " ").trim();
            if (liText) items.push(liText);
          }
          if (items.length) blocks.push({ type: "list", ordered: tag === "OL", items: items });
          continue;
        }
        if (tag === "PRE") {
          var code = String(child.innerText || "").replace(/\\s+$/, "");
          if (code) blocks.push({ type: "code", text: code });
          continue;
        }
        if (tag === "H1" || tag === "H2" || tag === "H3" || tag === "H4" || tag === "H5" || tag === "H6") {
          var heading = String(child.innerText || "").trim();
          if (heading) blocks.push({ type: "heading", level: parseInt(tag.slice(1), 10), text: heading });
          continue;
        }
        if (child.querySelector && child.querySelector(blockSelector)) {
          walk(child);
          continue;
        }
        var text = String(child.innerText || child.textContent || "").trim();
        if (text) blocks.push({ type: "text", text: text });
      }
    };
    walk(root);
    return blocks;
  };
`;

/** One table cell: single line, pipes escaped. */
export function escapeCell(value) {
  return String(value ?? "").replace(/\s*\n+\s*/g, " ").replace(/\|/g, "\\|").trim();
}

/** A GFM pipe table; the first row is the header. */
export function markdownTable(rows) {
  const table = (rows || []).map((row) => (row || []).map((cell) => escapeCell(cell)));
  if (!table.length) return "";
  const width = table.reduce((max, row) => Math.max(max, row.length), 0);
  const pad = (row) => {
    const cells = row.slice();
    while (cells.length < width) cells.push("");
    return cells;
  };
  const head = pad(table[0]);
  const lines = [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
  ];
  for (const row of table.slice(1)) lines.push(`| ${pad(row).join(" | ")} |`);
  return lines.join("\n");
}

function codeFence(code) {
  let longest = 0;
  for (const run of code.match(/`+/g) || []) longest = Math.max(longest, run.length);
  return "`".repeat(Math.max(3, longest + 1));
}

/** The block list as markdown. */
export function answerMarkdown(blocks) {
  const out = [];
  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === "table") {
      const table = markdownTable(block.rows);
      if (table) out.push(table);
      continue;
    }
    if (block.type === "list") {
      const items = (block.items || []).map((item) => escapeCell(item)).filter(Boolean);
      if (!items.length) continue;
      out.push(items.map((item, i) => `${block.ordered ? `${i + 1}.` : "-"} ${item}`).join("\n"));
      continue;
    }
    if (block.type === "code") {
      const code = String(block.text ?? "");
      if (!code.trim()) continue;
      out.push(`${codeFence(code)}\n${code}\n${codeFence(code)}`);
      continue;
    }
    if (block.type === "heading") {
      const heading = String(block.text ?? "").trim();
      if (!heading) continue;
      const level = Math.min(6, Math.max(1, Number(block.level) || 2));
      out.push(`${"#".repeat(level)} ${heading}`);
      continue;
    }
    const text = String(block.text ?? "").trim();
    if (text) out.push(text);
  }
  return out.join("\n\n").trim();
}

/** The answer text of a page snapshot: markdown when the blocks carry it. */
export function answerText(snapshot) {
  const markdown = answerMarkdown(snapshot?.blocks);
  if (markdown) return markdown;
  return typeof snapshot?.text === "string" ? snapshot.text : "";
}
