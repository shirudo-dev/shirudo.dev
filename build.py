#!/usr/bin/env python3
# SPDX-License-Identifier: BSD-2-Clause
# Copyright (c) 2026 Authors of shirudo
"""Build shirudo.dev into a directory of static files.

The pages come from three places: content/ and static/ in this
repository, the policy documents at the top of the shirudo repository,
and the logos and the favicon in its Documentation directory. Those are
read from the shirudo repository each time the site is built, so the
site says what it says. The figure of the front page is the one file
copied from it by hand.

Only the Python standard library is needed.
"""

import argparse
import datetime
import html
import json
import posixpath
import re
import shutil
import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = "https://shirudo.dev/"
DOCS = "https://docs.shirudo.dev/"
REPO = "https://github.com/shirudo-dev/shirudo"

# Files at the top of the shirudo repository and the pages they become.
POLICIES = {
    "CONTRIBUTING.md": "contributing.html",
    "GOVERNANCE.md": "governance.html",
    "MAINTAINERS.md": "maintainers.html",
    "CODE_OF_CONDUCT.md": "code-of-conduct.html",
    "SECURITY.md": "security.html",
}

# Files of the shirudo repository that the site serves as they are.
ASSETS = {
    "Documentation/_themes/shirudo/favicon.svg": "favicon.svg",
}

# The logos in Documentation/logos: the pattern of the file name, the
# name of the variant and where to use it. The texts are those of
# Documentation/contribute/documentation/logos.rst.
LOGOS = [
    ("shirudo-horizontal-for-%s-back", "Horizontal",
     "The symbol and the name, for wherever there is room."),
    ("shirudo-horizontal-for-%s-back-inline", "Inline",
     "The symbol at the height of the name, for a navigation bar or a "
     "line of text."),
    ("shirudo-symbol-mono-for-%s-back", "Symbol",
     "The symbol alone, in one color, for small spaces such as an icon "
     "or an avatar."),
]

# The colors of static/style.css that the brand page lists. Each is
# also a color of the documentation theme, and the build warns when the
# two differ.
PALETTE = [
    ("accent", "Accent", "Links, buttons and emphasis"),
    ("accent-soft", "Accent, soft", "Backgrounds behind the accent"),
    ("fg", "Text", "Running text and headings"),
    ("muted", "Muted", "Captions, dates and secondary text"),
    ("bg", "Background", "The page"),
    ("soft", "Soft", "Inline code and raised surfaces"),
    ("line", "Line", "Rules and borders"),
]
DOCS_CSS = "Documentation/_themes/shirudo/static/shirudo.css"

# The figure of the front page: the life of a upatch, as the page "How
# it works" of the documentation shows it, with its alt text. It is a
# copy of Documentation/images/start-how-it-works.svg of the shirudo
# repository, which the workflow does not check out.
FIGURE = "content/start-how-it-works.svg"
FIGURE_ALT = ("The operator host builds, signs and pushes to an OCI registry. "
              "The target pulls from the registry, its kernel checks the "
              "signature and runs the loader, and its TPM extends the "
              "register and signs evidence, which the operator verifies.")

# The shield of the front page: the symbol of the logo in characters,
# ART_HIGH lines high in a field of ART_COLS by ART_ROWS. A character
# of a monospace font is about half as wide as its line is high. Each
# character says how much of its cell the symbol covers, from RAMP[0]
# for none to RAMP[-1] for all; static/site.js reads them back and
# animates the shield. The font size of .ascii in static/style.css
# keeps the field on the screen.
ART_SYMBOL = "Documentation/logos/shirudo-symbol-mono-for-dark-back.png"
ART_COLS, ART_ROWS, ART_HIGH = 120, 40, 24
RAMP = " .:-=+*#%@"

# The image that a chat or a social network shows with a link to the
# site, and the logo on it: the one for dark backgrounds, which the
# build puts on the background of the dark theme.
CARD = "card.png"
CARD_LOGO = "Documentation/logos/shirudo-horizontal-for-dark-back.png"

# The kinds of entry in content/media: the list on the Talks / Blogs /
# Articles page that each kind goes into, and what the page says while
# that list is empty.
MEDIA = {
    "talk": ("talks", "No talks are listed yet."),
    "blog": ("blogs", "No blog posts are listed yet."),
    "article": ("articles", "No articles are listed yet."),
}


def die(message):
    sys.exit("build.py: " + message)


def esc(text, quote=False):
    return html.escape(text, quote=quote)


# Markdown

FENCE = re.compile(r" {0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$")
HEADING = re.compile(r" {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$")
RULE = re.compile(r" {0,3}([-*_])(?:\s*\1){2,}\s*$")
QUOTE = re.compile(r" {0,3}> ?")
ITEM = re.compile(r"( {0,3})([*+-]|\d{1,9}[.)])( +)(?=\S)")
REFDEF = re.compile(r" {0,3}\[([^\]]+)\]:\s*(\S+)\s*$")
LINK = re.compile(
    r"(!?)\[((?:[^\[\]]|\[[^\[\]]*\])*)\]"
    r"\(\s*<?([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)>?"
    r"(?:\s+\"[^\"]*\")?\s*\)")
SCHEME = re.compile(r"[a-z][a-z0-9+.-]*:", re.I)
SAFE = re.compile(r"https?://|mailto:", re.I)


class Markdown:
    """The subset of Markdown that the policy documents and the news
    use: headings, paragraphs, lists, block quotes, fenced code, rules,
    links, images, emphasis and code spans.

    Raw HTML is escaped and a link keeps its address only when that is
    http, https, mailto or relative, so a document cannot put markup or
    script of its own on the site.

    link() maps the address of every link. With title_from_heading the
    first heading becomes .title instead of a part of .html. The other
    headings move up so that the highest of them is an <h2>.
    """

    def __init__(self, text, link=None, title_from_heading=False):
        self.link = link or (lambda url: url)
        self.title = None if title_from_heading else ""
        self.refs, self.kept, self.ids = {}, [], set()

        lines, fence = [], None
        for line in text.expandtabs(4).splitlines():
            m = FENCE.match(line)
            if m and fence is None:
                fence = m.group(1)[0]
            elif m and m.group(1)[0] == fence and not m.group(2):
                fence = None
            elif fence is None:
                m = REFDEF.match(line)
                if m:
                    self.refs[self.label(m.group(1))] = m.group(2).strip("<>")
                    continue
            lines.append(line)

        body = self.blocks(lines)
        levels = [int(n) for n in re.findall(r"<h(\d) id=", body)]
        shift = min(levels) - 2 if levels else 0
        body = re.sub(r"(</?h)(\d)",
                      lambda m: m.group(1) + str(int(m.group(2)) - shift),
                      body)
        self.html = self.restore(body)
        self.title = self.title or ""

    @staticmethod
    def label(text):
        return " ".join(text.lower().split())

    def keep(self, markup):
        """Put finished markup aside, out of reach of later passes."""
        self.kept.append(markup)
        return "\0%d\0" % (len(self.kept) - 1)

    def restore(self, text):
        while "\0" in text:
            text = re.sub(r"\0(\d+)\0",
                          lambda m: self.kept[int(m.group(1))], text)
        return text

    def plain(self, markup):
        return html.unescape(re.sub(r"<[^>]+>", "", self.restore(markup)))

    @staticmethod
    def starts_block(line):
        return bool(FENCE.match(line) or HEADING.match(line) or
                    RULE.match(line) or QUOTE.match(line))

    def interrupts(self, line):
        """Whether the line ends the paragraph before it."""
        if self.starts_block(line):
            return True
        m = ITEM.match(line)
        return bool(m) and m.group(2) in ("*", "+", "-", "1.", "1)")

    def blocks(self, lines, tight=False):
        out, i, n = [], 0, len(lines)
        while i < n:
            line = lines[i]
            if not line.strip():
                i += 1
                continue

            m = FENCE.match(line)
            if m:
                close = re.compile(r" {0,3}%s{%d,}\s*$" % (
                    re.escape(m.group(1)[0]), len(m.group(1))))
                j = i + 1
                while j < n and not close.match(lines[j]):
                    j += 1
                out.append("<pre><code>%s</code></pre>" % self.keep(
                    esc("\n".join(lines[i + 1:j]))))
                i = j + 1
                continue

            m = HEADING.match(line)
            if m:
                out.append(self.heading(len(m.group(1)), m.group(2)))
                i += 1
                continue

            if RULE.match(line):
                out.append("<hr>")
                i += 1
                continue

            if QUOTE.match(line):
                j = i
                while j < n and lines[j].strip():
                    j += 1
                quoted = [QUOTE.sub("", text, 1) for text in lines[i:j]]
                out.append("<blockquote>\n%s\n</blockquote>" %
                           self.blocks(quoted))
                i = j
                continue

            if ITEM.match(line):
                i, markup = self.list(lines, i)
                out.append(markup)
                continue

            j = i + 1
            while j < n and lines[j].strip() and not self.interrupts(lines[j]):
                j += 1
            text = self.inline("\n".join(
                text.lstrip() for text in lines[i:j]).rstrip())
            out.append(text if tight else "<p>%s</p>" % text)
            i = j
        return "\n".join(part for part in out if part)

    def heading(self, level, text):
        markup = self.inline(text)
        plain = self.plain(markup)
        if self.title is None:
            self.title = plain
            return ""
        base = re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-") or "section"
        slug, count = base, 1
        while slug in self.ids:
            count += 1
            slug = "%s-%d" % (base, count)
        self.ids.add(slug)
        return '<h%d id="%s">%s</h%d>' % (level, slug, markup, level)

    def list(self, lines, i):
        first = ITEM.match(lines[i])
        ordered = first.group(2)[0].isdigit()

        def marker(m):
            return m.group(2)[-1], m.group(2)[0].isdigit()

        def sibling(line):
            m = ITEM.match(line)
            return m if m and marker(m) == marker(first) else None

        items, loose, n = [], False, len(lines)
        while i < n:
            m = sibling(lines[i])
            if not m:
                break
            indent = m.end()
            body, gap = [lines[i][indent:]], False
            i += 1
            while i < n:
                line = lines[i]
                if not line.strip():
                    gap = True
                elif len(line) - len(line.lstrip()) >= indent:
                    if gap:
                        body.append("")
                        gap = False
                    body.append(line[indent:])
                elif gap or ITEM.match(line) or self.starts_block(line):
                    break
                else:
                    # A paragraph that goes on without its indentation.
                    body.append(line.lstrip())
                i += 1
            # Blank lines between the items, or between two blocks of
            # one item, space the list out. One inside a nested list
            # does not: what follows it is indented.
            if (gap and i < n and sibling(lines[i])) or any(
                    not line and not body[k + 1].startswith(" ")
                    for k, line in enumerate(body[:-1])):
                loose = True
            items.append(body)

        tag = "ol" if ordered else "ul"
        start = first.group(2)[:-1]
        attr = ' start="%s"' % start if ordered and start != "1" else ""
        rows = ["<li>%s</li>" % self.blocks(body, tight=not loose)
                for body in items]
        return i, "<%s%s>\n%s\n</%s>" % (tag, attr, "\n".join(rows), tag)

    def address(self, url):
        """The address a link or an image keeps, or None."""
        url = self.link(url)
        return None if SCHEME.match(url) and not SAFE.match(url) else url

    def anchor(self, url, inner):
        url = self.address(url)
        if url is None:
            return inner
        return '<a href="%s">%s</a>' % (esc(url, quote=True), inner)

    def inline(self, text):
        keep = self.keep

        # Code spans, escaped characters and <https://...> first: nothing
        # in them is Markdown.
        text = re.sub(
            r"(`+)(.+?)\1(?!`)",
            lambda m: keep("<code>%s</code>" % esc(
                " ".join(m.group(2).split()))),
            text, flags=re.S)
        text = re.sub(r"\\([!-/:-@\[-`{-~])",
                      lambda m: keep(esc(m.group(1))), text)
        text = re.sub(
            r"<((?:https?://|mailto:)[^\s<>]+)>",
            lambda m: keep(self.anchor(
                m.group(1), esc(re.sub(r"^mailto:", "", m.group(1))))),
            text)

        def inline_link(m):
            if m.group(1):
                url = self.address(m.group(3))
                if url is None:
                    return keep(esc(m.group(2)))
                return keep('<img src="%s" alt="%s">' % (
                    esc(url, quote=True), esc(m.group(2), quote=True)))
            return keep(self.anchor(m.group(3), self.inline(m.group(2))))

        def reference(m):
            url = self.refs.get(self.label(m.group(2) or m.group(1)))
            if url is None:
                return m.group(0)
            return keep(self.anchor(url, self.inline(m.group(1))))

        def bare(m):
            url, tail = m.group(0), ""
            while url[-1] in ".,;:!?'\"" or (
                    url[-1] == ")" and url.count(")") > url.count("(")):
                url, tail = url[:-1], url[-1] + tail
            return keep(self.anchor(url, esc(url))) + tail

        text = LINK.sub(inline_link, text)
        text = re.sub(r"\[([^\[\]]+)\](?:\[([^\[\]]*)\])?", reference, text)
        text = re.sub(r"(?<![\w/])https?://[^\s<>\0]+", bare, text)

        text = esc(text)
        text = re.sub(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1",
                      r"<strong>\2</strong>", text, flags=re.S)
        text = re.sub(
            r"(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])"
            r"|(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])",
            lambda m: "<em>%s</em>" % (m.group(1) or m.group(2)),
            text, flags=re.S)
        return re.sub(r"(?: {2,}|\\)\n", "<br>\n", text)


# Pages

def front_matter(path):
    """Split a content file into its fields and its text."""
    text = path.read_text(encoding="utf-8")
    m = re.match(r"---\n(.*?)\n---\n?(.*)", text, re.S)
    if not m:
        die("%s: does not start with a '---' block of fields" % path)
    fields = {}
    for line in m.group(1).splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, colon, value = line.partition(":")
        if not colon:
            die("%s: '%s' is not a 'field: value' line" % (path, line))
        fields[key.strip()] = value.strip()
    return fields, m.group(2)


def fill(template, values, where):
    def value(m):
        if m.group(1) not in values:
            die("%s: nothing to put in {{ %s }}" % (where, m.group(1)))
        return values[m.group(1)]
    return re.sub(r"\{\{ *(\w+) *\}\}", value, template)


def summary_of(markup, limit=160):
    """The first paragraph as the plain text of a description."""
    m = re.search(r"<p>(.*?)</p>", markup, re.S)
    text = " ".join(html.unescape(
        re.sub(r"<[^>]+>", "", m.group(1) if m else "")).split())
    if len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0].rstrip(",;:") + " …"
    return text


class Site:
    def __init__(self, shirudo, out):
        self.shirudo, self.out = shirudo, out
        self.layout = (HERE / "layout.html").read_text(encoding="utf-8")
        # The width and the height of the image of a link preview, which
        # build_card() writes before any page.
        self.card = None

    def write(self, path, title, content, description, head_title=None):
        """Put content into the layout and write it as the page path."""
        root = "../" * path.count("/")
        home = root or "./"
        target = self.out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(fill(self.layout, {
            "head_title": esc(head_title or title + " · shirudo"),
            "title": esc(title, quote=True),
            "description": esc(description, quote=True),
            "canonical": SITE + ("" if path == "index.html" else path),
            "card": SITE + CARD,
            "card_width": str(self.card[0]),
            "card_height": str(self.card[1]),
            "root": root,
            "home": home,
            "kind": "home" if path == "index.html" else "page",
            "content": content.strip(),
        }, "layout.html"), encoding="utf-8")

    def source(self, path):
        source = self.shirudo / path
        if not source.exists():
            die("%s is missing: --shirudo names a checkout of %s" % (
                source, REPO))
        return source


def policy_link(url):
    """Where a link in a policy document leads from the site."""
    if SCHEME.match(url) or url.startswith(("#", "//")):
        return url
    path, hash_, fragment = url.partition("#")
    path = posixpath.normpath(path)
    if path in POLICIES:
        return POLICIES[path] + hash_ + fragment
    m = re.fullmatch(r"Documentation/(.+)\.rst", path)
    if m:
        return DOCS + m.group(1) + ".html" + hash_ + fragment
    return "%s/blob/main/%s%s%s" % (REPO, path, hash_, fragment)


def build_policies(site):
    for name, path in POLICIES.items():
        text = site.source(name).read_text(encoding="utf-8")
        doc = Markdown(text, link=policy_link, title_from_heading=True)
        if not doc.title:
            die("%s: no heading to take the title from" % name)
        site.write(path, doc.title, """
<article>
<h1>%s</h1>
%s
<p class="source">This page is <a href="%s/blob/main/%s"><code>%s</code></a>
in the shirudo repository.</p>
</article>""" % (esc(doc.title), doc.html, REPO, name, name),
            summary_of(doc.html))


# News and media

def load_entries(name):
    """The entries of content/<name>, newest first: one file each, with
    its fields before its text."""
    directory, entries = HERE / "content" / name, []
    for path in sorted(directory.iterdir()) if directory.is_dir() else []:
        if path.suffix not in (".md", ".html"):
            continue
        fields, text = front_matter(path)
        for field in ("title", "date"):
            if field not in fields:
                die("%s: no %s field" % (path, field))
        try:
            fields["date"] = datetime.date.fromisoformat(fields["date"])
        except ValueError:
            die("%s: the date is not YYYY-MM-DD" % path)
        for field in ("link", "video", "slides"):
            address = fields.get(field, "https://")
            if address.startswith("/") and not address.startswith("//"):
                if not (HERE / "static" / address[1:]).is_file():
                    die("%s: %s names %s, which is not a file in static/" % (
                        path, field, address))
            elif not re.match(r"https?://", address):
                die("%s: %s is neither an http or https address nor a file "
                    "of the site, such as /slides/talk.pdf" % (path, field))
        fields["file"] = path
        fields["page"] = "%s/%s.html" % (name, path.stem)
        fields["text"], fields["markdown"] = text, path.suffix == ".md"
        entries.append(fields)
    return sorted(entries, key=lambda e: (e["date"], e["page"]), reverse=True)


def load_news():
    """The entries of content/news.

    An entry with a link field points to an article elsewhere. Any other
    entry is an article of this site, in Markdown or, in an .html file,
    in HTML.
    """
    entries = load_entries("news")
    for entry in entries:
        if "link" in entry and entry["text"].strip():
            die("%s: has a link field and a text; keep one" % entry["file"])
    return entries


def load_media():
    """The entries of content/media: talks, and blog posts and articles
    elsewhere."""
    entries = load_entries("media")
    for entry in entries:
        if entry["text"].strip() or not any(
                field in entry for field in ("link", "video", "slides")):
            die("%s: needs a link, video or slides field and no text" %
                entry["file"])
        if entry.get("kind") not in MEDIA:
            die("%s: the kind field is not one of: %s" % (
                entry["file"], ", ".join(MEDIA)))
    return entries


def entry_list(entries, summaries, none):
    """A list of dated links, for a page at the root of the site. none
    is what the page says in place of an empty list."""
    if not entries:
        return '<p class="none">%s</p>' % esc(none)

    def href(address):
        # A file of the site is named from its root: /slides/talk.pdf.
        return esc(address.lstrip("/"), quote=True)

    rows = []
    for entry in entries:
        date = entry["date"].isoformat()
        row = '<li>\n<time datetime="%s">%s</time>\n<div>' % (date, date)
        # The title leads to the article or the page of the talk, and
        # to the slides or the recording of a talk that has no page.
        row += '<a href="%s">%s</a>' % (
            href(entry.get("link") or (entry["text"].strip() and entry["page"])
                 or entry.get("slides") or entry.get("video") or entry["page"]),
            esc(entry["title"]))
        also = ['<a href="%s">%s</a>' % (href(entry[field]), field.capitalize())
                for field in ("video", "slides") if field in entry]
        if entry.get("kind") in MEDIA:
            # An entry of the Media page names its conference or its
            # publisher on a line of its own, with the recording and the
            # slides of a talk after it.
            where = [esc(entry["source"])] if "source" in entry else []
            if where or also:
                row += '\n<p class="where">%s</p>' % " · ".join(where + also)
        else:
            if "source" in entry:
                row += ' <span class="publisher">%s</span>' % esc(
                    entry["source"])
            row += "".join(' <span class="also">%s</span>' % link
                           for link in also)
        if summaries and "summary" in entry:
            row += "\n<p>%s</p>" % esc(entry["summary"])
        rows.append(row + "</div>\n</li>")
    return '<ul class="news">\n%s\n</ul>' % "\n".join(rows)


def build_news(site, entries):
    def link(url):
        # A post names a page of the site from its root: /brand.html.
        if url.startswith("/") and not url.startswith("//"):
            return "../" + url[1:]
        return url

    for entry in entries:
        if "link" in entry:
            continue
        body = entry["text"]
        if entry["markdown"]:
            body = Markdown(body, link=link).html
        date = entry["date"].isoformat()
        site.write(entry["page"], entry["title"], """
<article>
<h1>%s</h1>
<p class="meta"><time datetime="%s">%s</time></p>
%s
<p class="more"><a href="../news.html">All news</a></p>
</article>""" % (esc(entry["title"]), date, date, body),
            entry.get("summary") or summary_of(body))


# Brand

def svg_size(path):
    m = re.search(r'<svg[^>]*?\swidth="([\d.]+)"[^>]*?\sheight="([\d.]+)"',
                  path.read_text(encoding="utf-8"))
    if not m:
        die("%s: the <svg> element has no width and height" % path)
    return float(m.group(1)), float(m.group(2))


PNG = b"\x89PNG\r\n\x1a\n"


def png_size(path):
    with open(path, "rb") as file:
        head = file.read(24)
    if head[:8] != PNG:
        die("%s: not a PNG file" % path)
    return struct.unpack(">II", head[16:24])


def png_rows(path):
    """The width and the height of a PNG file and its rows of pixels,
    four bytes a pixel: red, green, blue and opacity.

    This reads the kind of PNG file that the logos are, with eight bits
    for each of the four and without interlacing."""
    data = path.read_bytes()
    if data[:8] != PNG:
        die("%s: not a PNG file" % path)
    at, head, packed = 8, None, b""
    while at < len(data):
        size, kind = struct.unpack(">I4s", data[at:at + 8])
        body = data[at + 8:at + 8 + size]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            packed += body
        at += size + 12
    if head is None or head[2:] != (8, 6, 0, 0, 0):
        die("%s: not an RGBA PNG file of 8 bits a channel without "
            "interlacing" % path)
    width, height = head[:2]
    stride = 4 * width
    raw = zlib.decompress(packed)
    if len(raw) != height * (stride + 1):
        die("%s: the pixels do not fill %d rows of %d" % (path, height, width))

    # A row is stored as its difference from a guess, and starts with
    # the byte that says which: nothing, the pixel to the left (a), the
    # one above (b), the mean of the two, or whichever of a, b and the
    # pixel above left (c) is nearest to a + b - c. Four bytes of zero
    # before a row are the pixel to the left of its first.
    rows, above = [], bytearray(4 + stride)
    for y in range(height):
        at = y * (stride + 1)
        guess, row = raw[at], bytearray(4) + raw[at + 1:at + 1 + stride]
        if guess == 1:
            for i in range(4, len(row)):
                row[i] = (row[i] + row[i - 4]) & 255
        elif guess == 2:
            row = bytearray((x + b) & 255 for x, b in zip(row, above))
        elif guess == 3:
            for i in range(4, len(row)):
                row[i] = (row[i] + (row[i - 4] + above[i]) // 2) & 255
        elif guess == 4:
            for i in range(4, len(row)):
                a, b, c = row[i - 4], above[i], above[i - 4]
                da, db, dc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                row[i] = (row[i] + (a if da <= db and da <= dc else
                                    b if db <= dc else c)) & 255
        elif guess:
            die("%s: row %d has the unknown filter %d" % (path, y, guess))
        rows.append(row[4:])
        above = row
    return width, height, rows


def png_chunk(kind, body):
    return (struct.pack(">I", len(body)) + kind + body +
            struct.pack(">I", zlib.crc32(kind + body)))


def logo_gallery(site):
    """The logos of Documentation/logos, each on the background it is
    made for, with its files to download."""
    logos = site.source("Documentation/logos")
    known, parts = set(), []
    for pattern, name, use in LOGOS:
        tiles = []
        for back, color in (("light", "black"), ("dark", "white")):
            stem = pattern % back
            svg, png = logos / (stem + ".svg"), logos / (stem + ".png")
            for path in (svg, png):
                if not path.exists():
                    die("%s is missing" % path)
            known.update((svg.name, png.name))
            width, height = svg_size(svg)
            shown = 240 if width > height else 60
            tiles.append("""
<figure class="logo-tile">
<div class="back for-%s"><img src="logos/%s" width="%d" height="%d"
  alt="shirudo logo, %s, in %s"></div>
<figcaption>For %s backgrounds:
<a href="logos/%s" download>SVG</a>,
<a href="logos/%s" download>PNG</a> (%d × %d pixels)</figcaption>
</figure>""" % (back, svg.name, shown, round(shown * height / width),
                name.lower(), color, back, svg.name, png.name,
                *png_size(png)))
        parts.append('<h3 id="logo-%s">%s</h3>\n<p>%s</p>\n'
                     '<div class="logo-pair">%s\n</div>' % (
                         name.lower(), name, use, "".join(tiles)))
    extra = sorted(path.name for path in logos.iterdir()
                   if path.name not in known)
    if extra:
        die("%s: %s is not on the brand page; add it to LOGOS" % (
            logos, ", ".join(extra)))
    return "\n".join(parts)


def css_tokens(css, selector):
    m = re.search(selector + r"\s*\{([^}]*)\}", css)
    return dict(re.findall(r"--([\w-]+):\s*([^;]+?)\s*;", m.group(1))) if m else {}


def themes(css):
    return (css_tokens(css, r"(?m)^:root"),
            css_tokens(css, r':root\[data-theme="dark"\]'))


def palette_table(site):
    """The colors of static/style.css, compared with the documentation
    theme they come from."""
    ours = themes((HERE / "static" / "style.css").read_text(encoding="utf-8"))
    docs = themes(site.source(DOCS_CSS).read_text(encoding="utf-8"))
    rows = []
    for token, name, use in PALETTE:
        cells = ""
        for theme, mine, theirs in zip(("light", "dark"), ours, docs):
            if token not in mine:
                die("static/style.css: no --%s for the %s theme" % (
                    token, theme))
            if theirs.get(token, mine[token]).lower() != mine[token].lower():
                print("build.py: warning: --%s is %s here and %s in the %s "
                      "theme of the documentation" % (
                          token, mine[token], theirs[token], theme),
                      file=sys.stderr)
            cells += ('<td><span class="chip" style="background: %s"></span>'
                      "<code>%s</code></td>" % (mine[token], mine[token]))
        rows.append('<tr><th scope="row">%s <small>%s</small></th>%s</tr>' % (
            name, use, cells))
    return """<div class="scroll">
<table class="palette">
<thead><tr><th scope="col">Color</th><th scope="col">Light theme</th>
<th scope="col">Dark theme</th></tr></thead>
<tbody>
%s
</tbody>
</table>
</div>""" % "\n".join(rows)


def rgb(color):
    """The red, green and blue of a color such as #0e1116 or #fff."""
    digits = color.lstrip("#")
    if len(digits) == 3:
        digits = "".join(2 * digit for digit in digits)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", digits):
        die("static/style.css: %s is not a color like #0e1116" % color)
    return bytes.fromhex(digits)


def build_card(site):
    """Write the image of a link preview and return its width and its
    height.

    A preview takes a PNG or a JPEG file and puts it on a background of
    its own, light or dark, and on one of the two a logo with its
    transparent background does not show. So the image is the logo at
    the size of its PNG file, in the middle of the background of the
    dark theme. The logo takes three quarters of the width, and the
    sides are 1200 to 630, which is what the previews show in full."""
    css = (HERE / "static" / "style.css").read_text(encoding="utf-8")
    dark = themes(css)[1]
    if "bg" not in dark:
        die("static/style.css: no --bg for the dark theme")
    back = rgb(dark["bg"])

    logo = site.source(CARD_LOGO)
    width, height, rows = png_rows(logo)
    wide = width * 4 // 3
    high = wide * 630 // 1200
    if height > high:
        die("%s: %d × %d pixels is too tall for the image of a link "
            "preview" % (logo, width, height))
    left, top = (wide - width) // 2, (high - height) // 2

    # A row of the image starts with the byte for a row that is stored
    # as it is.
    blank, lines = b"\0" + back * wide, []
    for y in range(high):
        row = rows[y - top] if top <= y < top + height else b""
        line = bytearray(blank)
        for x, opacity in enumerate(row[3::4]):
            if opacity:
                at = 1 + 3 * (left + x)
                for c in range(3):
                    line[at + c] = (row[4 * x + c] * opacity +
                                    back[c] * (255 - opacity) + 127) // 255
        lines.append(line)

    (site.out / CARD).write_bytes(
        PNG +
        png_chunk(b"IHDR", struct.pack(">IIBBBBB", wide, high, 8, 2, 0, 0, 0)) +
        png_chunk(b"sRGB", b"\0") +
        png_chunk(b"IDAT", zlib.compress(b"".join(lines), 9)) +
        png_chunk(b"IEND", b""))
    return wide, high


# Front page

def ascii_shield(site):
    """The symbol of the logo as lines of characters, each the share of
    its cell that the symbol covers on RAMP, from the opacity of the
    symbol's PNG file."""
    width, height, rows = png_rows(site.source(ART_SYMBOL))
    wide = round(ART_HIGH * 2 * width / height)
    left, top = (ART_COLS - wide) // 2, (ART_ROWS - ART_HIGH) // 2
    if left < 0 or top < 0:
        die("ART_HIGH: a symbol of %d × %d characters does not fit into "
            "%d × %d" % (wide, ART_HIGH, ART_COLS, ART_ROWS))
    lines = []
    for row in range(ART_ROWS):
        line = ""
        for col in range(ART_COLS):
            y, x = row - top, col - left
            if not (0 <= y < ART_HIGH and 0 <= x < wide):
                line += " "
                continue
            y0, y1 = y * height // ART_HIGH, (y + 1) * height // ART_HIGH
            x0, x1 = x * width // wide, (x + 1) * width // wide
            opacity = sum(rows[j][4 * i + 3]
                          for j in range(y0, y1) for i in range(x0, x1))
            share = opacity / (255 * (y1 - y0) * (x1 - x0))
            line += RAMP[round(share * (len(RAMP) - 1))]
        lines.append(line)
    return "\n".join(lines)


def scenes():
    """The transcripts of scenes/ for the console of the front page, in
    a script element that static/site.js reads: one list of lines for
    each file, in the order of their names. The lines are what a
    terminal showed, tabs left for the page to expand, and a line that
    starts with a prompt is a command."""
    data = []
    for path in sorted((HERE / "scenes").glob("*.txt")):
        text = path.read_text(encoding="utf-8")
        if "\x1b" in text or "\r" in text:
            die("%s: escape or carriage return in a transcript" % path)
        data.append(text.rstrip("\n").split("\n"))
    if not data:
        die("scenes/: no transcripts")
    return '<script type="application/json" id="scenes">%s</script>' % (
        json.dumps(data, separators=(",", ":")).replace("</", "<\\/"))


def figure(site):
    """The figure of the life of a upatch, inlined as the documentation
    does, so that it takes the colors of the theme."""
    svg = (HERE / FIGURE).read_text(encoding="utf-8")
    if " role='img'" not in svg:
        die("%s: no role='img' to label" % FIGURE)
    return svg.replace(" role='img'", " role='img' aria-label='%s'" % esc(
        FIGURE_ALT, quote=True), 1).strip()


def build_content(site, news, media):
    """The pages of content/, with the lists the build keeps for them."""
    values = {
        "shield": ascii_shield(site),
        "scenes": scenes(),
        "how_it_works": figure(site),
        "news": entry_list(news, True, "No news yet."),
        "logos": logo_gallery(site),
        "palette": palette_table(site),
    }
    for kind, (name, none) in MEDIA.items():
        values[name] = entry_list(
            [entry for entry in media if entry["kind"] == kind], True, none)
    for path in sorted((HERE / "content").glob("*.html")):
        fields, text = front_matter(path)
        for field in ("title", "description"):
            if field not in fields:
                die("%s: no %s field" % (path, field))
        site.write(path.name, fields["title"], fill(text, values, path),
                   fields["description"],
                   fields["title"] if path.name == "index.html" else None)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--shirudo", type=Path, default=HERE.parent / "shirudo",
                        help="a checkout of the shirudo repository "
                             "(default: ../shirudo)")
    parser.add_argument("--out", type=Path, default=HERE / "_site",
                        help="the directory to write the site to "
                             "(default: _site)")
    args = parser.parse_args()

    site = Site(args.shirudo, args.out)
    args.out.mkdir(parents=True, exist_ok=True)
    shutil.copytree(HERE / "static", args.out, dirs_exist_ok=True)
    shutil.copytree(site.source("Documentation/logos"), args.out / "logos",
                    dirs_exist_ok=True)
    for source, name in ASSETS.items():
        shutil.copyfile(site.source(source), args.out / name)

    site.card = build_card(site)
    news = load_news()
    build_policies(site)
    build_news(site, news)
    build_content(site, news, load_media())

    pages = sorted(str(path.relative_to(args.out))
                   for path in args.out.rglob("*.html"))
    print("build.py: %d pages in %s: %s" % (
        len(pages), args.out, " ".join(pages)))


if __name__ == "__main__":
    main()
