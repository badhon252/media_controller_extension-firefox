// src/md-extract.js — Extracts page content (links + images) into a Markdown file.
// Exposes window.mediascopeSaveMd(url, title). No DOM knowledge in other files.

(function () {
  'use strict';

  /**
   * Convert the current page into a Markdown document and trigger a download.
   * Extracts: page title (as H1), metadata header (URL, date saved), main content
   * as text, plus a full list of all links and all image URLs found on the page.
   */
  window.mediascopeSaveMd = function (url, title) {
    const lines = [];
    const safeTitle = (title || document.title || 'Untitled').replace(/[#\n]/g, ' ').trim();

    // --- Metadata header ---
    lines.push(`# ${safeTitle}`);
    lines.push('');
    lines.push(`> **Source:** ${url || location.href}  `);
    lines.push(`> **Saved:** ${new Date().toISOString().slice(0, 10)}`);
    lines.push('');
    lines.push('---');
    lines.push('');

    // --- Main content (readable text) ---
    const main = document.querySelector('main, article, [role=main]') || document.body;
    const articleText = extractText(main);
    if (articleText.trim()) {
      lines.push(articleText.trim());
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    // --- All links ---
    const links = collectLinks();
    if (links.length) {
      lines.push('## Links');
      lines.push('');
      for (const { text, href } of links) {
        const label = (text || href).replace(/[\n\r]+/g, ' ').trim().slice(0, 120) || href;
        lines.push(`- [${label}](${href})`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    // --- All images ---
    const images = collectImages();
    if (images.length) {
      lines.push('## Images');
      lines.push('');
      for (const { src, alt } of images) {
        const altText = (alt || '').replace(/[\n\r\[\]]+/g, ' ').trim().slice(0, 120);
        lines.push(`![${altText}](${src})`);
      }
      lines.push('');
    }

    const md = lines.join('\n');
    const filename = sanitizeFilename(safeTitle) + '.md';
    downloadMarkdown(md, filename);
  };

  /**
   * Walk a root element and produce a simplified markdown approximation of its text,
   * preserving headings, paragraphs, and lists at a basic level.
   */
  function extractText(root) {
    const out = [];
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);

    const walk = (node) => {
      if (!node) return;
      node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const t = child.textContent.replace(/\s+/g, ' ');
          if (t.trim()) out.push(t);
          return;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        if (SKIP.has(child.tagName)) return;
        if (child.offsetParent === null && child.tagName !== 'H1' && !child.textContent.trim()) return;

        const tag = child.tagName;
        if (/^H[1-6]$/.test(tag)) {
          const level = Number(tag[1]);
          const hashes = '#'.repeat(level);
          out.push(`\n${hashes} ${child.textContent.replace(/\s+/g, ' ').trim()}\n`);
          return;
        }
        if (tag === 'LI') { out.push(`\n- ${child.textContent.replace(/\s+/g, ' ').trim()}`); return; }
        if (tag === 'P' || tag === 'DIV' || tag === 'BR') out.push('\n');
        walk(child);
      });
    };

    walk(root);
    return out.join('').replace(/\n{3,}/g, '\n\n');
  }

  /**
   * Collect all links on the page, deduplicated, preserving order.
   */
  function collectLinks() {
    const seen = new Set();
    const links = [];
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.href;
      if (!href || href.startsWith('javascript:') || seen.has(href)) return;
      seen.add(href);
      links.push({ text: a.textContent, href });
    });
    return links;
  }

  /**
   * Collect all image URLs on the page, deduplicated, including those in <picture>/<source>.
   */
  function collectImages() {
    const seen = new Set();
    const images = [];
    document.querySelectorAll('img, source[srcset]').forEach((el) => {
      let src = null, alt = '';
      if (el.tagName === 'IMG') {
        src = el.currentSrc || el.src;
        alt = el.alt || '';
      } else {
        // <source srcset="url 1x, url2 2x"> — take the highest-density entry.
        const srcset = el.getAttribute('srcset') || '';
        const parts = srcset.split(',').map((s) => s.trim().split(/\s+/));
        let best = null, bestD = -1;
        for (const [u, d] of parts) {
          const density = Number((d || '1x').replace('x', ''));
          if (density > bestD) { bestD = density; best = u; }
        }
        src = best;
      }
      if (!src || src.startsWith('data:') || seen.has(src)) return;
      seen.add(src);
      images.push({ src, alt });
    });
    return images;
  }

  function sanitizeFilename(name) {
    return (name || 'page').replace(/[^a-z0-9-_ ]/gi, '').replace(/\s+/g, '_').slice(0, 80) || 'page';
  }

  /**
   * Download the markdown text via the browser.downloads API.
   * Falls back to a data-URL link click if the API is unavailable.
   */
  function downloadMarkdown(text, filename) {
    try {
      const blob = new Blob([text], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      if (browser?.downloads?.download) {
        browser.downloads.download({ url, filename, saveAs: true, conflictAction: 'uniquify' })
          .then(() => setTimeout(() => URL.revokeObjectURL(url), 60000));
      } else {
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      console.error('MediaScope: failed to save markdown', e);
    }
  }
})();
