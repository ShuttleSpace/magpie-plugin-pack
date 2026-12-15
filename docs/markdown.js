/*
 * 零依赖轻量 Markdown 渲染器（浏览器全局，供官网文档中心使用）。
 * 只支持仓库文档实际用到的子集：标题 / 代码块 / 引用 / 列表 / 表格 / 水平线 / 段落 /
 * 行内代码、粗体、斜体、删除线、链接、图片。所有文本先转义，链接协议白名单，
 * 相对 .md 链接交给宿主 resolver 映射到站内文档中心，图片相对路径重写到 ./assets/。
 */
(function (global) {
  "use strict";

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }

  function basename(path) {
    return String(path).split(/[\\/]/).pop();
  }

  function makeSafeUrl(raw, options, isLink) {
    const url = decodeEntities(raw).trim();
    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) return url;
    if (/^#/.test(url)) return url;
    if (isLink && /\.md(?:#.*)?$/i.test(url)) {
      const file = basename(url.split("#")[0]).toLowerCase();
      const resolved = options.docResolver && options.docResolver(file, url);
      if (resolved) return resolved;
    }
    if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(url)) {
      const asset = basename(url);
      return `./assets/${asset}`;
    }
    if (/^(\.\.?\/|\/)/.test(url)) return url;
    // 拒绝 javascript: / data: 等潜在危险协议。
    return isLink ? "#" : "";
  }

  function inline(text, options) {
    // 白名单标签先占位，避免被整体转义成可见文本。
    const tags = [];
    let src = String(text == null ? "" : text).replace(
      /(<a\s+[^>]*href="[^"]*"[^>]*>)|(<\/a>)|(<\/?(?:sub|strong|em|b|i)>)|(<br\s*\/?>)/gi,
      (match) => {
        tags.push(match);
        return `\u0001${tags.length - 1}\u0001`;
      }
    );
    src = esc(src);

    const codeSpans = [];
    src = src.replace(/`([^`]+)`/g, (_all, code) => {
      codeSpans.push(`<code>${code}</code>`);
      return `\u0000${codeSpans.length - 1}\u0000`;
    });

    src = src.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_all, alt, raw) => {
      const safe = makeSafeUrl(raw, options, false);
      return safe ? `<img src="${safe}" alt="${alt}" loading="lazy" decoding="async" data-zoom-src="${safe}">` : esc(alt);
    });

    src = src.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_all, label, raw) => {
      const safe = makeSafeUrl(raw, options, true);
      const external = /^https?:/i.test(safe);
      return `<a href="${safe}"${external ? ' target="_blank" rel="noreferrer noopener"' : ""}>${label}</a>`;
    });

    // 还原白名单标签（其中的 href 再走一次安全校验）。
    src = src.replace(/\u0001(\d+)\u0001/g, (_all, index) => {
      const tag = tags[Number(index)] || "";
      const href = tag.match(/href="([^"]*)"/i);
      if (href) {
        const safe = makeSafeUrl(href[1], options, true);
        if (!safe || /^javascript:/i.test(safe)) return "";
        return tag.replace(/href="[^"]*"/i, `href="${safe}"`).replace(/>$/, ' target="_blank" rel="noreferrer noopener">');
      }
      return tag;
    });

    src = src
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>");

    src = src.replace(/\u0000(\d+)\u0000/g, (_all, index) => codeSpans[Number(index)] || "");
    return src;
  }

  function isTableDivider(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  }

  function splitTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
  }

  function render(markdown, options) {
    const opts = options || {};
    const lines = String(markdown == null ? "" : markdown).replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    let paragraph = [];
    let list = null;

    const flushParagraph = () => {
      if (paragraph.length) {
        out.push(`<p>${inline(paragraph.join(" "), opts)}</p>`);
        paragraph = [];
      }
    };
    const flushList = () => {
      if (list) {
        out.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item, opts)}</li>`).join("")}</${list.tag}>`);
        list = null;
      }
    };

    while (i < lines.length) {
      const line = lines[i];

      if (/^\s*$/.test(line)) {
        flushParagraph();
        flushList();
        i += 1;
        continue;
      }

      const fence = line.match(/^\s*```\s*([\w-]*)\s*$/);
      if (fence) {
        flushParagraph();
        flushList();
        const lang = fence[1] || "";
        const code = [];
        i += 1;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          code.push(lines[i]);
          i += 1;
        }
        i += 1;
        out.push(`<pre class="md-pre"><code${lang ? ` class="language-${esc(lang)}"` : ""}>${esc(code.join("\n"))}</code></pre>`);
        continue;
      }

      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        flushParagraph();
        flushList();
        const level = heading[1].length;
        out.push(`<h${level} class="md-h${level}">${inline(heading[2], opts)}</h${level}>`);
        i += 1;
        continue;
      }

      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushParagraph();
        flushList();
        out.push("<hr class=\"md-hr\">");
        i += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        flushParagraph();
        flushList();
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ""));
          i += 1;
        }
        out.push(`<blockquote class="md-quote">${inline(quote.join(" "), opts)}</blockquote>`);
        continue;
      }

      if (i + 1 < lines.length && isTableDivider(lines[i + 1]) && /\|/.test(line)) {
        flushParagraph();
        flushList();
        const head = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /\|/.test(lines[i]) && !/^\s*$/.test(lines[i])) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const thead = `<thead><tr>${head.map((cell) => `<th>${inline(cell, opts)}</th>`).join("")}</tr></thead>`;
        const tbody = `<tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell, opts)}</td>`).join("")}</tr>`).join("")}</tbody>`;
        out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
        continue;
      }

      const bullet = line.match(/^\s*([-*+])\s+(.*)$/);
      const ordered = line.match(/^\s*\d+\.\s+(.*)$/);
      if (bullet || ordered) {
        flushParagraph();
        const tag = ordered ? "ol" : "ul";
        if (!list || list.tag !== tag) {
          flushList();
          list = { tag, items: [] };
        }
        list.items.push((bullet ? bullet[2] : ordered[1]).replace(/\s+$/, ""));
        i += 1;
        continue;
      }

      flushList();
      paragraph.push(line.trim());
      i += 1;
    }

    flushParagraph();
    flushList();
    return out.join("\n");
  }

  global.MagpieMarkdown = { render, inline, esc };
})(typeof window !== "undefined" ? window : globalThis);
