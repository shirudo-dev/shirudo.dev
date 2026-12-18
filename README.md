# shirudo.dev

The website of [shirudo](https://github.com/shirudo-dev/shirudo),
served at [shirudo.dev](https://shirudo.dev/): an index of the project,
its policy pages, news and logos. The documentation lives in the
shirudo repository and is published at
[docs.shirudo.dev](https://docs.shirudo.dev/).

## Build

The site is static. `build.py` writes it to `_site/` and needs Python 3
and a checkout of the shirudo repository, by default next to this one:

```
make                        # build into _site/
make SHIRUDO=~/src/shirudo  # with the checkout somewhere else
make serve                  # build, then serve on http://localhost:8000/
make check                  # build, then check every file and link
```

## Where the pages come from

| Page | Source |
| --- | --- |
| Front page, Brand, Community, News, Media | `content/*.html`, put into `layout.html` |
| Contributing, Governance, Maintainers, Code of conduct, Security policy | The Markdown files at the top of the shirudo repository |
| Logos and the favicon | `Documentation/` in the shirudo repository |
| Shield of the front page, in characters | The symbol `Documentation/logos/shirudo-symbol-mono-for-dark-back.png`, animated by `static/site.js` |
| Figure of the front page | `content/start-how-it-works.svg`, a copy of `Documentation/images/start-how-it-works.svg`, inlined as the documentation does |
| Image of a link preview, `card.png` | Built from the logo for dark backgrounds |
| News entries | `content/news/` |
| Entries of the Media page | `content/media/` |
| Stylesheet | `static/style.css` |

The policy pages and the logos are not copied into this repository. The
build reads them from the shirudo checkout, and the workflow builds and
deploys on every push to `main` and once a week, so the site follows
the shirudo repository. The figure of the front page is a copy, and a
change to it in the shirudo repository reaches the site only when it is
copied again.

The colors in `static/style.css` are those of the documentation theme.
The Brand page lists them from that file, and the build warns when they
differ from the theme. Every page has the same bar as the
documentation: the logo, links to Docs, Source and the pages of this
site, search, the theme toggle and a GitHub link. Both keep the theme
a reader picks with the toggle in a cookie for shirudo.dev and its
subdomains, so the choice carries over from one site to the other.

## Link previews

A chat or a social network that is given a link to the site shows the
title and the description of the page with an image. Every page names
them in the Open Graph tags of `layout.html`: the title and the
description are the fields of the page, and the image is `card.png`,
which the build makes of the logo and the background of the dark theme.
What a link to the front page shows is therefore the `title:` and the
`description:` of `content/index.html`.

## Add news

Every file in `content/news/` is one entry, named
`YYYY-MM-DD-short-name.md`. It starts with its fields:

```
---
title: The title of the entry
date: 2026-11-30
summary: One sentence for the list of news.
---
```

An article published elsewhere adds `link:` with its address and
`source:` with the name of the publisher, and has no text.

An article of this site has its text after the fields, and becomes
`news/YYYY-MM-DD-short-name.html`. The text is Markdown: headings,
paragraphs, lists, block quotes, fenced code, links, images, emphasis
and code spans. HTML in it is shown, not interpreted; name the file
`.html` instead to write the text in HTML. A link to a page of the site
starts at its root, such as `/brand.html`.

## Add a talk, a blog post or an article

Every file in `content/media/` is one entry of the Media page, named
like a news entry. It has fields and no text:

```
---
title: The title of the talk, the blog post or the article
date: 2026-10-06
kind: talk
source: The conference or the publisher
link: https://example.org/the-talk
summary: One sentence about it.
---
```

`kind:` is `talk`, `blog` or `article` and decides which list the entry
is in. A blog post is one that its author or their company publishes,
an article is one of the press. A talk may add `video:` and `slides:`
with the addresses of its recording and its slides, and may leave out
`link:` when it has no page of its own. To keep the slides on this
site, put the file into `static/slides/` and give its address from the
root of the site, such as
`/slides/2026-11-26-security-native-europe.pdf`.

## Add a community project

The Community page, `content/community.html`, lists registries of
upatches and projects based on shirudo that third parties maintain, and
says that they are not part of the shirudo project. An entry is one
`<li>` in one of its two lists, in alphabetical order: the name with a
link, who maintains it, and a sentence or two about what it is.

## License

The site is licensed under the [BSD-2-Clause License](LICENSE).
