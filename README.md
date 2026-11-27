# MD Tab Editor

A small browser-based editor for Markdown files. Each top-level (`#`) heading
becomes its own tab. Any tab can be switched between a raw-text view and a
formatted view, edited in either, and the whole document saved back down as
a single `.md` file.


## Use it

Open `index.html` in a browser (Chrome recommended). No build step, no
install — everything runs client-side and nothing is uploaded anywhere.

## Features

- **Open** a local `.md` file
- **Tabs** — one per `# Heading 1` section found in the file
- **Formatted / Text toggle** per tab, with a formatting toolbar in the
  formatted view (bold, italic, strikethrough, H1–H3, bullet/numbered
  lists, blockquote, inline code, link, horizontal rule)
- **Save** — reassembles all tabs in order and downloads the result as a
  `.md` file

## How it works

- [marked](https://marked.js.org/) renders Markdown to HTML for the
  formatted view
- [Turndown](https://github.com/mixmark-io/turndown) converts HTML back to
  Markdown when you switch a tab back to text view, or save
