# The product documentation

The book handed in with the project: one PDF, built from the Markdown here and from the documents elsewhere in `docs/` and `deploy/` that it includes as they are. The order of the chapters is in [handbook.json](handbook.json).

```bash
npm run handbook                 # docs/handbook/dist/VU-place-documentation.pdf
npm run handbook -- --png        # and every page as a picture in dist/pages/, every diagram in dist/diagrams/
npm run handbook -- --serve      # preview at http://127.0.0.1:4321, built again on every reload
npm run handbook:jira            # the Jira chart, assets/jira-progress.svg, from sources/jira.json
```

It needs Google Chrome (or `CHROME_PATH`). Add `?screen` to the preview's address to see one long page instead of A4 pages: quicker while writing.

## Writing

- One chapter, one file in `chapters/`, starting with its `#` title. `##` headings are numbered sections and go into the contents; deeper ones are not numbered.
- Link other chapters and documents by their file, as on GitHub (`[API](../../api.md#cooldown)`): in the book they become links to the page; files the book does not include link to GitHub.
- Diagrams: a ` ```mermaid ` block. The labels on lines (arrows, messages, Gantt names) get a white box in `theme/render.js`, so they stay readable where a line runs through them. Pictures: `![Caption](../assets/name.png)` alone in a paragraph becomes a figure with that caption. A local `.svg` picture is put into the page as it is, so a chart's text is set in the book's fonts.
- `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`; `> [!TODO]` marks what is still to write and prints loud yellow, so it cannot slip into the final copy.
- Charts drawn by a script: the Jira chart in the chapter Projektas comes from `sources/jira.json`, a snapshot of project MP taken by hand (the build has no network). To bring it up to date, export the work items again in the same shape, run `npm run handbook:jira` and correct the sprint table from the numbers it prints.
- English, short sentences, numbers with units, no marketing words.
