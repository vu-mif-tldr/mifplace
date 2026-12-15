/* Builds the product documentation (docs/handbook) into one HTML page and a PDF.

     npm run handbook               writes docs/handbook/dist/VU-place-documentation.pdf
     npm run handbook -- --png      and every page (dist/pages/) and diagram (dist/diagrams/) as a picture
     npm run handbook -- --serve    a preview at http://127.0.0.1:4321, built again on every reload

   The chapters are Markdown, listed in docs/handbook/handbook.json; a chapter may be any Markdown
   file of the repository (docs/api.md is the API appendix as it is). Links between them become
   links inside the book, links to other files of the repository go to GitHub. Chrome lays the
   pages out with Paged.js (the contents with page numbers, the running headers) and prints them;
   ```mermaid blocks are drawn by Mermaid in the same page before that. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lexer, Marked, type Token, type Tokens } from 'marked';
import puppeteer from 'puppeteer-core';

const root = path.resolve(fileURLToPath(import.meta.url), '../../../..');
const bookDir = path.join(root, 'docs/handbook');
const distDir = path.join(bookDir, 'dist');
const pdfName = 'VU-place-documentation.pdf';

interface ChapterEntry {
  file: string;
  /** Instead of the file's own first heading */
  title?: string;
}

interface PartEntry {
  title: string;
  /** Chapters lettered A, B, C instead of numbered */
  appendix?: boolean;
  chapters: ChapterEntry[];
}

interface Manifest {
  title: string;
  subtitle: string;
  tagline: string;
  organisation: string[];
  place: string;
  date: string;
  site: string;
  repository: string;
  team: string[];
  parts: PartEntry[];
  /** The language of the book, as in <html lang> */
  lang: string;
  /** The book's own words; {n} stands for a number */
  words: {
    contents: string;
    part: string;
    chapter: string;
    appendix: string;
    toWrite: string;
    header: string;
    version: string;
  };
}

/** The book's words where the stylesheet needs them: running headers, chapter labels */
function wordsCss(words: Manifest['words']): string {
  const css = (text: string): string => JSON.stringify(text);
  const [chapterBefore, chapterAfter = ''] = words.chapter.split('{n}');
  const [appendixBefore, appendixAfter = ''] = words.appendix.split('{n}');
  return `@page { @top-left { content: ${css(words.header)}; } }
@page contents { @top-right { content: ${css(words.contents)}; } }
h1.chapter-title .num::before { content: ${css(chapterBefore)}; }
h1.chapter-title .num::after { content: ${css(chapterAfter)}; }
.appendix h1.chapter-title .num::before { content: ${css(appendixBefore)}; }
.appendix h1.chapter-title .num::after { content: ${css(appendixAfter)}; }`;
}

/** Where words.part etc. put the number: "Part {n}" → "Part II" */
function fill(template: string, n: string): string {
  return template.replace('{n}', n);
}

/** A heading of the book, with what the renderer needs */
type BookHeading = Tokens.Heading & { bookId?: string; bookNumber?: string };

interface Chapter {
  /** Absolute path of the Markdown file */
  abs: string;
  id: string;
  number: string;
  title: string;
  tokens: Token[];
  /** The file's own anchors (GitHub's slugs) → ids in the book */
  anchors: Map<string, string>;
  /** h2 sections, for the contents */
  sections: { id: string; number: string; text: string }[];
}

interface Part {
  title: string;
  label: string;
  appendix: boolean;
  chapters: Chapter[];
}

/** The anchor GitHub gives a heading: lower case, no punctuation, spaces as hyphens */
function githubSlug(text: string): string {
  // Tags go until none is left, so a tag hidden inside another (`<scr<b>ipt>`) goes too
  let plain = text.trim().toLowerCase();
  for (let prev = ''; prev !== plain;) {
    prev = plain;
    plain = plain.replace(/<[^>]+>/g, '');
  }
  return plain.replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Text of inline Markdown without its marks, for the contents and the running header */
function plainText(markdown: string): string {
  return markdown.replace(/[`*_]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
}

const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const manualNumber = /^\d+(\.\d+)*\.?\s+/;

/** Reads every chapter and gives each heading its id and number in the book */
async function readBook(manifest: Manifest): Promise<Part[]> {
  const words = manifest.words;
  const parts: Part[] = [];
  const usedIds = new Set<string>();
  const unique = (id: string): string => {
    let candidate = id;
    for (let n = 1; usedIds.has(candidate); n++) candidate = `${id}-${n}`;
    usedIds.add(candidate);
    return candidate;
  };
  let chapterNumber = 0;
  let appendixNumber = 0;
  for (const [index, partEntry] of manifest.parts.entries()) {
    const part: Part = {
      title: partEntry.title,
      label: partEntry.appendix ? '' : fill(words.part, roman[index]),
      appendix: Boolean(partEntry.appendix),
      chapters: [],
    };
    for (const entry of partEntry.chapters) {
      const abs = path.resolve(bookDir, entry.file);
      const tokens = new Lexer().lex(await readFile(abs, 'utf8'));
      const number = partEntry.appendix
        ? String.fromCharCode(65 + appendixNumber++)
        : String(++chapterNumber);
      const chapter: Chapter = {
        abs,
        id: '',
        number,
        title: '',
        tokens,
        anchors: new Map(),
        sections: [],
      };
      const fileSlugs = new Map<string, number>();
      let section = 0;
      for (const token of tokens) {
        if (token.type !== 'heading') continue;
        const heading = token as BookHeading;
        // GitHub's anchor of this heading in its own file, -1, -2 for repeats
        const base = githubSlug(heading.text);
        const seen = fileSlugs.get(base) ?? 0;
        fileSlugs.set(base, seen + 1);
        const original = seen ? `${base}-${seen}` : base;
        // The book numbers chapters and sections itself
        if (manualNumber.test(heading.text)) {
          heading.text = heading.text.replace(manualNumber, '');
          heading.tokens = Lexer.lexInline(heading.text);
        }
        if (heading.depth === 1 && !chapter.id) {
          if (entry.title) {
            heading.text = entry.title;
            heading.tokens = Lexer.lexInline(entry.title);
          }
          chapter.title = plainText(heading.text);
          chapter.id = unique(githubSlug(chapter.title));
          heading.bookId = chapter.id;
          heading.bookNumber = number;
          chapter.anchors.set('', chapter.id);
        } else {
          heading.bookId = unique(`${chapter.id}--${githubSlug(heading.text)}`);
          if (heading.depth <= 2) {
            heading.depth = 2;
            heading.bookNumber = `${number}.${++section}`;
            chapter.sections.push({
              id: heading.bookId,
              number: heading.bookNumber,
              text: plainText(heading.text),
            });
          }
        }
        chapter.anchors.set(original, heading.bookId);
      }
      if (!chapter.id) throw new Error(`${entry.file}: the chapter has no # heading`);
      part.chapters.push(chapter);
    }
    parts.push(part);
  }
  return parts;
}

/** The path the preview server serves a file of the repository at */
function servedPath(abs: string): string {
  return '/' + path.relative(root, abs).split(path.sep).join('/');
}

function renderChapters(manifest: Manifest, parts: Part[]): string {
  const byFile = new Map(parts.flatMap((part) => part.chapters.map((c) => [c.abs, c])));
  let current: Chapter;

  const resolveHref = (href: string): string => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href;
    const [target, hash = ''] = href.split('#');
    if (!target) return `#${current.anchors.get(hash) ?? hash}`;
    const abs = path.resolve(path.dirname(current.abs), decodeURIComponent(target));
    const chapter = byFile.get(abs);
    if (chapter) return `#${chapter.anchors.get(hash) ?? chapter.id}`;
    // Elsewhere in the repository: on GitHub
    const relative = path.relative(root, abs).split(path.sep).join('/');
    const kind = existsSync(abs) && statSync(abs).isDirectory() ? 'tree' : 'blob';
    return `${manifest.repository}/${kind}/main/${relative}${hash ? `#${hash}` : ''}`;
  };

  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading(token) {
        const heading = token as BookHeading;
        const inner = this.parser.parseInline(heading.tokens);
        const number = heading.bookNumber ? `<span class="num">${heading.bookNumber}</span> ` : '';
        const cls = heading.bookId === current.id ? ' class="chapter-title"' : '';
        return `<h${heading.depth} id="${heading.bookId}"${cls}>${number}${inner}</h${heading.depth}>\n`;
      },
      link(token) {
        const href = resolveHref(token.href);
        const external = /^https?:/.test(href) ? ' class="external"' : '';
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        return `<a href="${escapeHtml(href)}"${title}${external}>${this.parser.parseInline(token.tokens)}</a>`;
      },
      image(token) {
        if (/^[a-z]+:/i.test(token.href)) {
          return `<img src="${escapeHtml(token.href)}" alt="${escapeHtml(token.text)}">`;
        }
        const abs = path.resolve(path.dirname(current.abs), token.href);
        // A chart drawn as SVG goes into the page as it is, so its text is set in the book's fonts
        if (abs.endsWith('.svg')) return readFileSync(abs, 'utf8');
        return `<img src="${escapeHtml(servedPath(abs))}" alt="${escapeHtml(token.text)}">`;
      },
      paragraph(token) {
        // An image alone in its paragraph is a figure, its alt text the caption
        const [only] = token.tokens;
        if (token.tokens.length === 1 && only.type === 'image') {
          const image = only as Tokens.Image;
          const caption = image.title || image.text;
          return `<figure>${this.parser.parseInline(token.tokens)}${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>\n`;
        }
        return false;
      },
      code(token) {
        if (token.lang === 'mermaid') {
          return `<figure class="diagram"><pre class="mermaid">${escapeHtml(token.text)}</pre></figure>\n`;
        }
        return false;
      },
      blockquote(token) {
        // GitHub's alerts: > [!NOTE], > [!TIP], > [!WARNING], and > [!TODO] for what is still to write
        const body = this.parser.parse(token.tokens);
        const alert = /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|TODO)\]\s*/.exec(body);
        if (!alert) return `<blockquote>\n${body}</blockquote>\n`;
        const kind = alert[1].toLowerCase();
        const title =
          kind === 'todo' ? manifest.words.toWrite : kind[0].toUpperCase() + kind.slice(1);
        return `<aside class="callout callout-${kind}"><p class="callout-title">${title}</p><p>${body.slice(alert[0].length)}</aside>\n`;
      },
    },
  });

  return parts
    .map((part) => {
      const divider = `<section class="part"><p class="part-label">${part.label}</p><p class="part-title">${escapeHtml(part.title)}</p></section>\n`;
      const chapters = part.chapters.map((chapter) => {
        current = chapter;
        return `<section class="chapter${part.appendix ? ' appendix' : ''}" id="section-${chapter.id}">\n${marked.parser(chapter.tokens) as string}</section>\n`;
      });
      return divider + chapters.join('');
    })
    .join('');
}

function renderContents(manifest: Manifest, parts: Part[]): string {
  const items = parts.map((part) => {
    const chapters = part.chapters.map((chapter) => {
      const sections = chapter.sections
        .map(
          (s) =>
            `<li class="toc-section"><a href="#${s.id}"><span class="num">${s.number}</span>${escapeHtml(s.text)}</a></li>`
        )
        .join('');
      return `<li class="toc-chapter"><a href="#${chapter.id}"><span class="num">${chapter.number}</span>${escapeHtml(chapter.title)}</a>${sections ? `<ol>${sections}</ol>` : ''}</li>`;
    });
    const label = part.label ? `${part.label} · ` : '';
    return `<li class="toc-part"><p>${label}${escapeHtml(part.title)}</p><ol>${chapters.join('')}</ol></li>`;
  });
  return `<section class="contents"><h2 class="contents-title">${escapeHtml(manifest.words.contents)}</h2><ol>${items.join('')}</ol></section>\n`;
}

/** The logo, as frontend/public/logo.svg */
const logo = `<svg class="logo" viewBox="1 1 14 14" aria-hidden="true"><rect x="5.625" y="5.625" width="4.75" height="4.75" fill="#333333"/><g shape-rendering="crispEdges"><rect x="1" y="1" width="4" height="4" fill="#ed1c24"/><rect x="6" y="1" width="4" height="4" fill="#ff7f27"/><rect x="11" y="1" width="4" height="4" fill="#00a2e8"/><rect x="1" y="6" width="4" height="4" fill="#a349a4"/><rect x="6" y="6" width="4" height="4" fill="#ffffff"/><rect x="11" y="6" width="4" height="4" fill="#22b14c"/><rect x="1" y="11" width="4" height="4" fill="#3f48cc"/><rect x="6" y="11" width="4" height="4" fill="#ffaec9"/><rect x="11" y="11" width="4" height="4" fill="#ffc90e"/></g></svg>`;

function version(): string {
  try {
    return execFileSync('git', ['describe', '--always', '--dirty'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

/** Strokes of the palette on the cover's grid (30 × 42 cells of 7 mm), the same every time, as on
    tools/og-image.html, kept off the words */
function coverPixels(): string {
  const colors = [
    '#ed1c24',
    '#ff7f27',
    '#fff200',
    '#ffc90e',
    '#22b14c',
    '#00a2e8',
    '#99d9ea',
    '#3f48cc',
    '#a349a4',
    '#ffaec9',
    '#ffffff',
    '#b97a57',
  ];
  let seed = 11;
  const random = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const free = (x: number, y: number): boolean =>
    x >= 0 && x < 30 && y >= 0 && y < 43 && (x >= 24 || (y >= 22 && y < 30));
  const cells: string[] = [];
  for (let stroke = 0; stroke < 46; stroke++) {
    let x = Math.floor(random() * 30);
    let y = Math.floor(random() * 43);
    const color = colors[Math.floor(random() * colors.length)];
    const length = 1 + Math.floor(random() * 5);
    for (let i = 0; i < length; i++) {
      if (free(x, y)) {
        const opacity = (0.5 + random() * 0.5).toFixed(2);
        cells.push(
          `<i style="left:${x * 7}mm;top:${y * 7}mm;background:${color};opacity:${opacity}"></i>`
        );
      }
      if (random() < 0.5) x += random() < 0.5 ? -1 : 1;
      else y += random() < 0.5 ? -1 : 1;
    }
  }
  return cells.join('');
}

function renderCover(manifest: Manifest): string {
  const [title, place] = manifest.title.split('/');
  const team = manifest.team.map((name) => `<li>${escapeHtml(name)}</li>`).join('');
  const built = new Date().toISOString().slice(0, 10);
  return `<section class="cover">
  <div class="cover-pixels">${coverPixels()}</div>
  <p class="cover-org">${manifest.organisation.map(escapeHtml).join('<br>')}</p>
  <div class="cover-title">${logo}<h1>${escapeHtml(title)}<span class="slash">/</span>${escapeHtml(place ?? '')}</h1></div>
  <p class="cover-subtitle">${escapeHtml(manifest.subtitle)}</p>
  <p class="cover-tagline">${escapeHtml(manifest.tagline)}</p>
  <div class="cover-foot">
    <ul class="cover-team">${team}</ul>
    <p class="cover-meta">${escapeHtml(manifest.place)}, ${escapeHtml(manifest.date)}<br><a href="${manifest.site}">${manifest.site.replace('https://', '')}</a><br>${escapeHtml(fill(manifest.words.version, version()).replace('{date}', built))}</p>
  </div>
</section>\n`;
}

/** The fonts of the site (@fontsource in node_modules), every subset, with paths the server serves */
async function fontFaces(): Promise<string> {
  const files = [
    'inter/400.css',
    'inter/400-italic.css',
    'inter/600.css',
    'inter/700.css',
    'space-grotesk/500.css',
    'space-grotesk/700.css',
    'jetbrains-mono/400.css',
  ];
  const css = await Promise.all(
    files.map(async (file) => {
      const abs = path.join(root, 'node_modules/@fontsource', file);
      const text = await readFile(abs, 'utf8');
      return text.replace(/url\(\.\/files\//g, `url(${servedPath(path.dirname(abs))}/files/`);
    })
  );
  return css.join('\n');
}

async function buildHtml(): Promise<string> {
  const manifest = JSON.parse(
    await readFile(path.join(bookDir, 'handbook.json'), 'utf8')
  ) as Manifest;
  const parts = await readBook(manifest);
  const html = `<!doctype html>
<html lang="${manifest.lang}">
<head>
<meta charset="utf-8">
<link rel="icon" href="/frontend/public/favicon.svg">
<title>${escapeHtml(manifest.title)}: ${escapeHtml(manifest.subtitle)}</title>
<style>${await fontFaces()}</style>
<link rel="stylesheet" href="/docs/handbook/theme/handbook.css">
<style>${wordsCss(manifest.words)}</style>
</head>
<body>
${renderCover(manifest)}${renderContents(manifest, parts)}${renderChapters(manifest, parts)}
<script>window.PagedConfig = { auto: false };</script>
<script src="/node_modules/mermaid/dist/mermaid.min.js"></script>
<script src="/node_modules/pagedjs/dist/paged.polyfill.js"></script>
<script src="/docs/handbook/theme/render.js"></script>
</body>
</html>
`;
  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'handbook.html'), html);
  return html;
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
};

/** Serves the repository on 127.0.0.1; the book's page is built again on every request */
function serve(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/') {
        res.writeHead(302, { location: '/docs/handbook/dist/handbook.html' });
        res.end();
        return;
      }
      const abs = path.join(root, decodeURIComponent(url.pathname));
      if (!abs.startsWith(root + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      try {
        const body =
          url.pathname === '/docs/handbook/dist/handbook.html'
            ? await buildHtml()
            : await readFile(abs);
        res.writeHead(200, {
          'content-type': types[path.extname(abs)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        res.end(body);
      } catch (error) {
        const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
        if (!missing) console.error(error);
        res.writeHead(missing ? 404 : 500, { 'content-type': 'text/plain' });
        // The error itself is in the console above, not in the answer
        res.end(missing ? 'Not found' : 'Server error');
      }
    })();
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

async function printPdf(): Promise<void> {
  await buildHtml();
  const server = await serve(0);
  const { port } = server.address() as AddressInfo;
  const executablePath = process.env.CHROME_PATH;
  const browser = await puppeteer.launch(
    executablePath ? { executablePath } : { channel: 'chrome' }
  );
  try {
    const page = await browser.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warn') {
        console.warn(`[page] ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => console.error(`[page] ${String(error)}`));
    page.on('response', (response) => {
      if (response.status() >= 400) console.warn(`[page] ${response.status()} ${response.url()}`);
    });
    await page.goto(`http://127.0.0.1:${port}/docs/handbook/dist/handbook.html`, {
      waitUntil: 'load',
    });
    await page.waitForFunction('window.handbookReady || window.handbookError', {
      timeout: 180_000,
    });
    const failure = await page.evaluate('window.handbookError');
    if (failure) throw new Error(`The page failed: ${String(failure)}`);
    const pages = await page.evaluate('document.querySelectorAll(".pagedjs_page").length');
    const file = path.join(distDir, pdfName);
    await page.pdf({
      path: file,
      preferCSSPageSize: true,
      printBackground: true,
      outline: true,
      tagged: true,
    });
    console.log(`${path.relative(root, file)}: ${String(pages)} pages`);
    // --png: every page as a picture in dist/pages/, to look at the layout without a PDF viewer
    if (process.argv.includes('--png')) {
      const dir = path.join(distDir, 'pages');
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
      const sheets = await page.$$('.pagedjs_page');
      for (const [index, sheet] of sheets.entries()) {
        await sheet.screenshot({
          path: path.join(dir, `${String(index + 1).padStart(3, '0')}.png`),
        });
      }
      console.log(`${path.relative(root, dir)}: ${sheets.length} pictures`);
      // Every diagram alone and sharper, named by its page: dist/diagrams/NN-pPPP.png
      const diagramDir = path.join(distDir, 'diagrams');
      await rm(diagramDir, { recursive: true, force: true });
      await mkdir(diagramDir, { recursive: true });
      await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
      const figures = await page.$$('.pagedjs_page figure.diagram');
      for (const [index, figure] of figures.entries()) {
        const pageNumber = await figure.evaluate((element) => {
          const sheet = element.closest('.pagedjs_page');
          const sheets = element.ownerDocument.querySelectorAll('.pagedjs_page');
          return sheet ? [...sheets].indexOf(sheet) + 1 : 0;
        });
        const name = `${String(index + 1).padStart(2, '0')}-p${String(pageNumber).padStart(3, '0')}.png`;
        await figure.screenshot({ path: path.join(diagramDir, name) });
      }
      console.log(`${path.relative(root, diagramDir)}: ${figures.length} pictures`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

if (process.argv.includes('--serve')) {
  const flag = process.argv.indexOf('--port');
  const port = flag > 0 ? Number(process.argv[flag + 1]) : 4321;
  await serve(port);
  console.log(`The documentation: http://127.0.0.1:${port}/ (built again on every reload)`);
} else {
  await printPdf();
}
