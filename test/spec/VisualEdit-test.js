/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * This program is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/*global describe, it, expect */
/*unittests: Visual Edit*/

define(function (require, exports, module) {


    const VisualEditSource = require("extensions/default/VisualEdit/VisualEditSource");

    /**
     * @param {string} text
     * @param {string} needle
     * @return {Array.<number>}
     */
    function rangeOf(text, needle) {
        const start = text.indexOf(needle);
        expect(start).toBeGreaterThan(-1);
        return [start, start + needle.length];
    }

    describe("unit:Visual Edit", function () {
        const list = "<ul>\n    <li>A</li>\n    <li>B</li>\n    <!-- keep -->\n    <li>C</li>\n</ul>\n";

        it("replaces text without touching attributes or siblings", function () {
            const source = '<p class="lead" id="intro">Hi</p>';
            expect(VisualEditSource.replaceDirectText(source, "Hi", 0, "Hello"))
                .toBe('<p class="lead" id="intro">Hello</p>');
        });

        it("escapes text that would otherwise become markup", function () {
            expect(VisualEditSource.replaceDirectText("<p>Hi</p>", "Hi", 0, "a < b & c"))
                .toBe("<p>a &lt; b &amp; c</p>");
        });

        it("matches a decoded entity and writes it back escaped", function () {
            expect(VisualEditSource.replaceDirectText("<p>a &amp; b</p>", "a & b", 0, "a & b"))
                .toBe("<p>a &amp; b</p>");
        });

        it("replaces only the requested occurrence of a repeated text node", function () {
            expect(VisualEditSource.replaceDirectText("<p>Hi<em></em>Hi</p>", "Hi", 1, "Yo"))
                .toBe("<p>Hi<em></em>Yo</p>");
        });

        it("moves a list item before another and keeps the indent", function () {
            const itemC = rangeOf(list, "<li>C</li>");
            const itemA = rangeOf(list, "<li>A</li>");
            const moved = VisualEditSource.moveElement(
                list,
                itemC[0],
                itemC[1],
                VisualEditSource.destinationBefore(list, itemA[0])
            );
            expect(moved).toBe(
                "<ul>\n    <li>C</li>\n    <li>A</li>\n    <li>B</li>\n    <!-- keep -->\n</ul>\n"
            );
        });

        it("deletes an element that owns its line without leaving a blank line", function () {
            const itemB = rangeOf(list, "<li>B</li>");
            expect(VisualEditSource.deleteElement(list, itemB[0], itemB[1])).toBe(
                "<ul>\n    <li>A</li>\n    <!-- keep -->\n    <li>C</li>\n</ul>\n"
            );
        });

        it("duplicates an element on the following line with the same indent", function () {
            const itemA = rangeOf(list, "<li>A</li>");
            expect(VisualEditSource.duplicateElement(list, itemA[0], itemA[1])).toBe(
                "<ul>\n    <li>A</li>\n    <li>A</li>\n    <li>B</li>\n    <!-- keep -->\n    <li>C</li>\n</ul>\n"
            );
        });

        it("reorders inline elements without adding whitespace", function () {
            const inline = "<p><span>a</span><span>b</span></p>";
            const second = rangeOf(inline, "<span>b</span>");
            const first = rangeOf(inline, "<span>a</span>");
            expect(VisualEditSource.moveElement(
                inline,
                second[0],
                second[1],
                VisualEditSource.destinationBefore(inline, first[0])
            )).toBe("<p><span>b</span><span>a</span></p>");
        });

        it("moves an element into another parent", function () {
            const page = "<main>\n    <h2>One</h2>\n    <aside>\n    </aside>\n</main>\n";
            const heading = rangeOf(page, "<h2>One</h2>");
            const aside = rangeOf(page, "<aside>\n    </aside>");
            const moved = VisualEditSource.moveElement(
                page,
                heading[0],
                heading[1],
                VisualEditSource.destinationAppend(page, aside[0], aside[1])
            );
            expect(moved).toBe("<main>\n    <aside>\n        <h2>One</h2>\n    </aside>\n</main>\n");
        });

        it("refuses a drop whose insert point is inside the dragged element", function () {
            const page = "<div>\n    <p>Hi</p>\n</div>\n";
            const block = rangeOf(page, "<div>\n    <p>Hi</p>\n</div>");
            const inner = rangeOf(page, "<p>Hi</p>");
            expect(VisualEditSource.moveElement(
                page,
                block[0],
                block[1],
                VisualEditSource.destinationBefore(page, inner[0])
            )).toBeNull();
        });

        it("does not offer a drop inside a void element", function () {
            const page = '<p><img src="a.svg"></p>';
            const image = rangeOf(page, '<img src="a.svg">');
            expect(VisualEditSource.destinationAppend(page, image[0], image[1])).toBeNull();
        });

        it("updates an attribute in place and keeps its quotes", function () {
            expect(VisualEditSource.setAttribute('<img src="old.svg" alt="x">', "src", "images/mark.svg"))
                .toBe('<img src="images/mark.svg" alt="x">');
            expect(VisualEditSource.setAttribute("<a>Go</a>", "href", "about.html"))
                .toBe('<a href="about.html">Go</a>');
            expect(VisualEditSource.setAttribute('<img src="a">', "src", 'say "hi"'))
                .toBe('<img src="say &quot;hi&quot;">');
        });

        it("writes inline style without dropping the class", function () {
            const once = VisualEditSource.setInlineStyle('<h1 class="title">Hi</h1>', "color", "#112233");
            expect(once).toBe('<h1 class="title" style="color: #112233;">Hi</h1>');
            const twice = VisualEditSource.setInlineStyle(once, "margin", "8px");
            expect(twice).toContain('class="title"');
            expect(twice).toContain("color: #112233");
            expect(twice).toContain("margin: 8px");
        });

        it("updates one exact CSS rule and can add a declaration", function () {
            const css = "h1 {\n    color: navy;\n}\n";
            expect(VisualEditSource.setCssDeclaration(css, "color", "red"))
                .toBe("h1 {\n    color: red;\n}\n");
            expect(VisualEditSource.setCssDeclaration(css, "margin", "12px"))
                .toBe("h1 {\n    color: navy;\n    margin: 12px;\n}\n");
        });

        it("finds an exact style-block rule and ignores a descendant selector", function () {
            const html = [
                "<style>",
                "    .hero { color: navy; }",
                "    section .hero { color: black; }",
                "</style>",
                "<h1 class=\"hero\">Hi</h1>"
            ].join("\n");
            const hits = VisualEditSource.findStyleBlockRules(html, ".hero");
            expect(hits.length).toBe(1);
            expect(html.slice(hits[0].start, hits[0].end)).toBe("\n    .hero { color: navy; }");
        });

        it("adds px to a bare font size, margin, or padding", function () {
            expect(VisualEditSource.normalizeCssValue("font-size", "18")).toBe("18px");
            expect(VisualEditSource.normalizeCssValue("margin", "8")).toBe("8px");
            expect(VisualEditSource.normalizeCssValue("color", "18")).toBe("18");
            expect(VisualEditSource.normalizeCssValue("padding", "4px 8px")).toBe("4px 8px");
        });

        it("reduces a rewrite to one replacement", function () {
            const edit = VisualEditSource.minimalEdit("abcdef", "abXYef");
            expect(edit).toEqual({ start: 2, end: 4, text: "XY" });
            expect(VisualEditSource.minimalEdit("same", "same")).toBeNull();
        });

        it("edits the heading inside section.listings .sec-head", function () {
            const page = [
                "<section class=\"listings\">",
                "  <div class=\"sec-head\">",
                "    <h2>Homes and land for sale</h2>",
                "  </div>",
                "</section>"
            ].join("\n");
            const heading = rangeOf(page, "<h2>Homes and land for sale</h2>");
            const next = VisualEditSource.replaceDirectText(
                page.slice(heading[0], heading[1]),
                "Homes and land for sale",
                0,
                "Land and homes"
            );
            expect(next).toBe("<h2>Land and homes</h2>");
        });

        it("reorders cards inside .listing-grid", function () {
            const page = [
                "<div class=\"listing-grid\">",
                "  <article id=\"card-a\">A</article>",
                "  <article id=\"card-b\">B</article>",
                "  <article id=\"card-c\">C</article>",
                "</div>"
            ].join("\n");
            const cardC = rangeOf(page, "<article id=\"card-c\">C</article>");
            const cardA = rangeOf(page, "<article id=\"card-a\">A</article>");
            const moved = VisualEditSource.moveElement(
                page,
                cardC[0],
                cardC[1],
                VisualEditSource.destinationBefore(page, cardA[0])
            );
            expect(moved.indexOf("card-c")).toBeLessThan(moved.indexOf("card-a"));
            expect(moved.indexOf("card-a")).toBeLessThan(moved.indexOf("card-b"));
        });

        it("points an img, its srcset, and a picture at the new file", function () {
            expect(VisualEditSource.rewriteImageMarkup(
                "<img src=\"old.jpg\" alt=\"Home\">",
                "images/photo.jpg"
            )).toBe("<img src=\"images/photo.jpg\" alt=\"Home\">");
            expect(VisualEditSource.rewriteImageMarkup(
                "<picture><source srcset=\"wide.jpg 800w\"><img src=\"old.jpg\" alt=\"Home\"></picture>",
                "images/photo.jpg"
            )).toBe("<picture><source srcset=\"images/photo.jpg\"><img src=\"images/photo.jpg\" alt=\"Home\"></picture>");
        });

        it("builds a relative image url and avoids an existing file name", function () {
            expect(VisualEditSource.relativeUrl(
                "D:/work/yourgenerationteam-old-2026-11-19/public/index.html",
                "D:/work/yourgenerationteam-old-2026-11-19/public/images/photo.jpg"
            )).toBe("images/photo.jpg");
            expect(VisualEditSource.imageDirCandidates(
                "D:/work/yourgenerationteam-old-2026-11-19/public",
                "D:/work/yourgenerationteam-old-2026-11-19/public/index.html",
                "images/hero.jpg"
            )).toEqual(["D:/work/yourgenerationteam-old-2026-11-19/public/images"]);
            expect(VisualEditSource.imageDirCandidates(
                "D:/work/site/public",
                "D:/work/site/public/index.html",
                "https://cdn.example/a.jpg"
            )).toEqual([
                "D:/work/site/public/images",
                "D:/work/site/public/assets"
            ]);
            expect(VisualEditSource.uniqueFileName(["photo.jpg", "photo-2.jpg"], "photo.jpg"))
                .toBe("photo-3.jpg");
            expect(VisualEditSource.cssBackgroundValue("images/photo.jpg"))
                .toBe("url(\"images/photo.jpg\")");
            expect(VisualEditSource.isImageFileName("D:/pictures/Home.PNG")).toBe(true);
            expect(VisualEditSource.isImageFileName("notes.txt")).toBe(false);
        });

        it("keeps a greater-than sign inside an attribute out of the text", function () {
            const scanned = VisualEditSource.scanElement('<div title="a>b">z</div>');
            expect(scanned.children.length).toBe(1);
            expect(scanned.children[0].raw).toBe("z");
        });
    });
});
