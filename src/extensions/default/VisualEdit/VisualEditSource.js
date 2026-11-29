/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * This program is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Visual Edit source rewrites. These functions edit HTML and CSS text by
 * slicing the original source so surrounding formatting stays put.
 * They do not talk to the preview, the editor, or any license check.
 */
define(function (require, exports, module) {


    const VOID_TAGS = {
        area: true,
        base: true,
        br: true,
        col: true,
        embed: true,
        hr: true,
        img: true,
        input: true,
        link: true,
        meta: true,
        param: true,
        source: true,
        track: true,
        wbr: true
    };

    const RAW_TAGS = {
        script: true,
        style: true,
        textarea: true,
        title: true
    };

    /**
     * Escape text inserted as HTML character data.
     * @param {string} text
     * @return {string}
     */
    function escapeText(text) {
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    /**
     * Decode the character entities Visual Edit writes and the common named ones.
     * @param {string} text
     * @return {string}
     */
    function decodeText(text) {
        return String(text)
            .replace(/&#x([0-9a-f]+);/gi, function (match, hex) {
                return fromCodePoint(parseInt(hex, 16));
            })
            .replace(/&#(\d+);/g, function (match, dec) {
                return fromCodePoint(parseInt(dec, 10));
            })
            .replace(/&quot;/g, "\"")
            .replace(/&apos;/g, "'")
            .replace(/&#39;/g, "'")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&amp;/g, "&");
    }

    /**
     * @param {number} code
     * @return {string}
     */
    function fromCodePoint(code) {
        if (!isFinite(code) || code < 0 || code > 0x10FFFF) {
            return "\uFFFD";
        }
        return String.fromCodePoint(code);
    }

    /**
     * @param {string} text
     * @return {string}
     */
    function escapeRegExp(text) {
        return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    /**
     * @param {string} value
     * @param {string} quote
     * @return {string}
     */
    function escapeAttr(value, quote) {
        const escaped = String(value).replace(/&/g, "&amp;");
        if (quote === "'") {
            return escaped.replace(/'/g, "&#39;");
        }
        return escaped.replace(/"/g, "&quot;");
    }

    /**
     * Index of the character after the `>` that ends the tag starting at `from`.
     * Quoted attribute values may contain `>`.
     * @param {string} source
     * @param {number} from
     * @return {number} -1 when the tag never closes
     */
    function endOfTag(source, from) {
        let quote = "";
        for (let i = from; i < source.length; i++) {
            const ch = source[i];
            if (quote) {
                if (ch === quote) {
                    quote = "";
                }
                continue;
            }
            if (ch === "\"" || ch === "'") {
                quote = ch;
                continue;
            }
            if (ch === ">") {
                return i + 1;
            }
        }
        return -1;
    }

    /**
     * @param {string} source
     * @param {number} from index of the first name character
     * @return {string}
     */
    function readTagName(source, from) {
        const match = /^([A-Za-z][\w:-]*)/.exec(source.slice(from));
        return match ? match[1].toLowerCase() : "";
    }

    /**
     * @param {string} openTag
     * @return {boolean}
     */
    function isSelfClosing(openTag) {
        return /\/\s*>$/.test(openTag);
    }

    /**
     * Exclusive end offset of the element that starts at `openStart`.
     * @param {string} source
     * @param {number} openStart
     * @param {string} tagName
     * @return {number}
     */
    function findElementEnd(source, openStart, tagName) {
        const openEnd = endOfTag(source, openStart);
        if (openEnd < 0) {
            return source.length;
        }
        const openTag = source.slice(openStart, openEnd);
        if (VOID_TAGS[tagName] || isSelfClosing(openTag)) {
            return openEnd;
        }
        if (RAW_TAGS[tagName]) {
            const closeRe = new RegExp("</" + tagName + "\\s*>", "i");
            const found = closeRe.exec(source.slice(openEnd));
            return found ? openEnd + found.index + found[0].length : source.length;
        }
        let depth = 1;
        let i = openEnd;
        while (i < source.length && depth > 0) {
            const lt = source.indexOf("<", i);
            if (lt < 0) {
                return source.length;
            }
            if (source.slice(lt, lt + 4) === "<!--") {
                const commentEnd = source.indexOf("-->", lt + 4);
                i = commentEnd < 0 ? source.length : commentEnd + 3;
                continue;
            }
            if (source[lt + 1] === "/") {
                const name = readTagName(source, lt + 2);
                const tagEnd = endOfTag(source, lt);
                if (name === tagName) {
                    depth--;
                    if (depth === 0) {
                        return tagEnd < 0 ? source.length : tagEnd;
                    }
                }
                i = tagEnd < 0 ? lt + 2 : tagEnd;
                continue;
            }
            if (!/[A-Za-z]/.test(source[lt + 1] || "")) {
                i = lt + 1;
                continue;
            }
            const name = readTagName(source, lt + 1);
            const tagEnd = endOfTag(source, lt);
            if (!name || tagEnd < 0) {
                i = lt + 1;
                continue;
            }
            const childOpen = source.slice(lt, tagEnd);
            const childVoid = VOID_TAGS[name] || isSelfClosing(childOpen);
            if (!childVoid) {
                depth++;
            }
            i = tagEnd;
        }
        return i;
    }

    /**
     * Describe one element's outer source: its opening tag, direct children, and close tag.
     * Offsets are relative to `elementSource`.
     * @param {string} elementSource
     * @return {?{tag: string, openEnd: number, closeStart: number, voidElement: boolean,
     *     children: Array.<{type: string, start: number, end: number, raw: string, tag: string}>}}
     */
    function scanElement(elementSource) {
        if (!elementSource || elementSource[0] !== "<" || elementSource[1] === "/") {
            return null;
        }
        const tag = readTagName(elementSource, 1);
        if (!tag) {
            return null;
        }
        const openEnd = endOfTag(elementSource, 0);
        if (openEnd < 0) {
            return null;
        }
        const openTag = elementSource.slice(0, openEnd);
        const voidElement = !!VOID_TAGS[tag] || isSelfClosing(openTag);
        if (voidElement) {
            return {
                tag: tag,
                openEnd: openEnd,
                closeStart: openEnd,
                voidElement: true,
                children: []
            };
        }
        const children = [];
        let i = openEnd;
        const limit = elementSource.length;
        while (i < limit) {
            if (elementSource[i] !== "<") {
                const start = i;
                while (i < limit && elementSource[i] !== "<") {
                    i++;
                }
                children.push({
                    type: "text",
                    start: start,
                    end: i,
                    raw: elementSource.slice(start, i),
                    tag: ""
                });
                continue;
            }
            if (elementSource.slice(i, i + 4) === "<!--") {
                const commentEnd = elementSource.indexOf("-->", i + 4);
                const end = commentEnd < 0 ? limit : commentEnd + 3;
                children.push({
                    type: "comment",
                    start: i,
                    end: end,
                    raw: elementSource.slice(i, end),
                    tag: ""
                });
                i = end;
                continue;
            }
            if (elementSource[i + 1] === "/") {
                const name = readTagName(elementSource, i + 2);
                if (name === tag) {
                    return {
                        tag: tag,
                        openEnd: openEnd,
                        closeStart: i,
                        voidElement: false,
                        children: children
                    };
                }
                const strayEnd = endOfTag(elementSource, i);
                i = strayEnd < 0 ? i + 2 : strayEnd;
                continue;
            }
            if (!/[A-Za-z]/.test(elementSource[i + 1] || "")) {
                const start = i;
                i++;
                while (i < limit && elementSource[i] !== "<") {
                    i++;
                }
                children.push({
                    type: "text",
                    start: start,
                    end: i,
                    raw: elementSource.slice(start, i),
                    tag: ""
                });
                continue;
            }
            const childTag = readTagName(elementSource, i + 1);
            const childEnd = findElementEnd(elementSource, i, childTag);
            children.push({
                type: "element",
                start: i,
                end: childEnd,
                raw: elementSource.slice(i, childEnd),
                tag: childTag
            });
            i = childEnd;
        }
        return {
            tag: tag,
            openEnd: openEnd,
            closeStart: limit,
            voidElement: false,
            children: children
        };
    }

    /**
     * Replace one direct text node, matched by its decoded value and occurrence.
     * @param {string} elementSource
     * @param {string} oldText decoded text node value
     * @param {number} occurrence zero-based match among equal text nodes
     * @param {string} newText decoded replacement
     * @return {?string} null when the text node cannot be found
     */
    function replaceDirectText(elementSource, oldText, occurrence, newText) {
        const scanned = scanElement(elementSource);
        if (!scanned || scanned.voidElement) {
            return null;
        }
        let seen = 0;
        const wanted = String(oldText);
        const index = occurrence || 0;
        for (let i = 0; i < scanned.children.length; i++) {
            const child = scanned.children[i];
            if (child.type !== "text") {
                continue;
            }
            if (decodeText(child.raw) !== wanted) {
                continue;
            }
            if (seen === index) {
                if (wanted === String(newText)) {
                    return elementSource;
                }
                return elementSource.slice(0, child.start) +
                    escapeText(newText) +
                    elementSource.slice(child.end);
            }
            seen++;
        }
        return null;
    }

    /**
     * @param {string} text
     * @param {number} index
     * @return {{lineStart: number, indent: string}}
     */
    function indentOfLine(text, index) {
        const lineStart = text.lastIndexOf("\n", index - 1) + 1;
        const match = /^[ \t]*/.exec(text.slice(lineStart, index));
        return {
            lineStart: lineStart,
            indent: match ? match[0] : ""
        };
    }

    /**
     * True when `index` is the first non-whitespace character on its line.
     * @param {string} text
     * @param {number} index
     * @return {boolean}
     */
    function ownsLineAt(text, index) {
        const info = indentOfLine(text, index);
        return /^\s*$/.test(text.slice(info.lineStart, index));
    }

    /**
     * Range to remove for an element, including its line when it is the only
     * thing on that line. The slice itself is the element's exact source.
     * @param {string} text
     * @param {number} start
     * @param {number} end
     * @return {{removeStart: number, removeEnd: number, slice: string, indent: string, ownsLine: boolean}}
     */
    function takeBlock(text, start, end) {
        const line = indentOfLine(text, start);
        const newlineAfter = text.indexOf("\n", end);
        const afterOnLine = newlineAfter === -1 ? text.slice(end) : text.slice(end, newlineAfter);
        const ownsLine = /^\s*$/.test(text.slice(line.lineStart, start)) && /^\s*$/.test(afterOnLine);
        if (!ownsLine) {
            return {
                removeStart: start,
                removeEnd: end,
                slice: text.slice(start, end),
                indent: "",
                ownsLine: false
            };
        }
        return {
            removeStart: line.lineStart,
            removeEnd: newlineAfter === -1 ? text.length : newlineAfter + 1,
            slice: text.slice(start, end),
            indent: line.indent,
            ownsLine: true
        };
    }

    /**
     * @param {string} text
     * @param {number} removeStart
     * @param {number} removeEnd
     * @param {number} insertPos
     * @param {string} insertion
     * @return {?string}
     */
    function spliceMove(text, removeStart, removeEnd, insertPos, insertion) {
        if (insertPos > removeStart && insertPos < removeEnd) {
            return null;
        }
        if (removeEnd <= insertPos) {
            return text.slice(0, removeStart) +
                text.slice(removeEnd, insertPos) +
                insertion +
                text.slice(insertPos);
        }
        return text.slice(0, insertPos) +
            insertion +
            text.slice(insertPos, removeStart) +
            text.slice(removeEnd);
    }

    /**
     * Shift a multi-line element from one indent to another. The first line of
     * `slice` has no indent; later lines that begin with `oldIndent` are retabbed.
     * @param {string} slice
     * @param {string} oldIndent
     * @param {string} newIndent
     * @return {string}
     */
    function reindentBlock(slice, oldIndent, newIndent) {
        if (!oldIndent || oldIndent === newIndent || slice.indexOf("\n") === -1) {
            return slice;
        }
        const lines = slice.split("\n");
        for (let i = 1; i < lines.length; i++) {
            if (lines[i].indexOf(oldIndent) === 0) {
                lines[i] = newIndent + lines[i].slice(oldIndent.length);
            }
        }
        return lines.join("\n");
    }

    /**
     * Delete the element occupying [start, end). A element that sits on its own
     * line takes that line with it, so a blank line is not left behind.
     * @param {string} text
     * @param {number} start
     * @param {number} end
     * @return {string}
     */
    function deleteElement(text, start, end) {
        const block = takeBlock(text, start, end);
        return text.slice(0, block.removeStart) + text.slice(block.removeEnd);
    }

    /**
     * Insert a copy of the element immediately after it.
     * @param {string} text
     * @param {number} start
     * @param {number} end
     * @return {string}
     */
    function duplicateElement(text, start, end) {
        const block = takeBlock(text, start, end);
        if (!block.ownsLine) {
            return text.slice(0, end) + block.slice + text.slice(end);
        }
        const insertion = "\n" + block.indent + block.slice;
        return text.slice(0, end) + insertion + text.slice(end);
    }

    /**
     * Where to insert an element that should land immediately before another.
     * @param {string} text
     * @param {number} beforeStart offset of the sibling's `<`
     * @return {{insertAt: number, indent: string, ownsLine: boolean}}
     */
    function destinationBefore(text, beforeStart) {
        const info = indentOfLine(text, beforeStart);
        return {
            insertAt: beforeStart,
            indent: info.indent,
            ownsLine: ownsLineAt(text, beforeStart)
        };
    }

    /**
     * Where to insert an element as the last child of a parent.
     * @param {string} text
     * @param {number} parentStart
     * @param {number} parentEnd
     * @return {?{insertAt: number, indent: string, ownsLine: boolean}}
     */
    function destinationAppend(text, parentStart, parentEnd) {
        const scanned = scanElement(text.slice(parentStart, parentEnd));
        if (!scanned || scanned.voidElement) {
            return null;
        }
        const insertAt = parentStart + scanned.closeStart;
        const info = indentOfLine(text, insertAt);
        let indent = info.indent + "    ";
        for (let i = 0; i < scanned.children.length; i++) {
            if (scanned.children[i].type === "element") {
                indent = indentOfLine(text, parentStart + scanned.children[i].start).indent;
                break;
            }
        }
        return {
            insertAt: insertAt,
            indent: indent,
            ownsLine: ownsLineAt(text, insertAt)
        };
    }

    /**
     * Move the element at [start, end) to `dest`.
     * `dest.insertAt` is an offset in the original text (a sibling `<` or a parent's close tag).
     * @param {string} text
     * @param {number} start
     * @param {number} end
     * @param {{insertAt: number, indent: string, ownsLine: boolean}} dest
     * @return {?string} null when the drop would land inside the dragged element
     */
    function moveElement(text, start, end, dest) {
        if (!dest || dest.insertAt > start && dest.insertAt < end) {
            return null;
        }
        const block = takeBlock(text, start, end);
        let insertion = block.slice;
        let insertPos = dest.insertAt;
        if (block.ownsLine && dest.ownsLine) {
            const body = reindentBlock(block.slice, block.indent, dest.indent);
            insertion = dest.indent + body + "\n";
            insertPos = indentOfLine(text, dest.insertAt).lineStart;
        }
        if (insertPos > block.removeStart && insertPos < block.removeEnd) {
            return null;
        }
        const next = spliceMove(text, block.removeStart, block.removeEnd, insertPos, insertion);
        return next;
    }

    /**
     * @param {string} openTag
     * @param {string} name
     * @return {?{index: number, length: number, quote: string, value: string, rawName: string}}
     */
    function findAttribute(openTag, name) {
        const re = new RegExp(
            "(\\s)(" + escapeRegExp(name) + ")\\s*=\\s*([\"'])([\\s\\S]*?)\\3",
            "i"
        );
        const match = re.exec(openTag);
        if (!match) {
            return null;
        }
        return {
            index: match.index,
            length: match[0].length,
            quote: match[3],
            value: match[4],
            rawName: match[2]
        };
    }

    /**
     * @param {string} openTag
     * @param {string} name
     * @param {string} value
     * @return {string}
     */
    function writeAttribute(openTag, name, value) {
        const existing = findAttribute(openTag, name);
        if (existing) {
            const quote = existing.quote;
            const attr = " " + existing.rawName + "=" + quote + escapeAttr(value, quote) + quote;
            return openTag.slice(0, existing.index) + attr + openTag.slice(existing.index + existing.length);
        }
        const attr = " " + name + "=\"" + escapeAttr(value, "\"") + "\"";
        if (/\/\s*>$/.test(openTag)) {
            return openTag.replace(/\/\s*>$/, attr + " />");
        }
        return openTag.replace(/>$/, attr + ">");
    }

    /**
     * @param {string} openTag
     * @param {string} name
     * @return {string}
     */
    function removeAttribute(openTag, name) {
        const existing = findAttribute(openTag, name);
        if (!existing) {
            return openTag;
        }
        return openTag.slice(0, existing.index) + openTag.slice(existing.index + existing.length);
    }

    /**
     * Set an attribute on the element's opening tag. Other attributes and the
     * rest of the element are copied unchanged. An empty value removes it.
     * @param {string} elementSource
     * @param {string} name
     * @param {string} value
     * @return {?string}
     */
    function setAttribute(elementSource, name, value) {
        if (!/^[A-Za-z_:][\w:.-]*$/.test(name)) {
            return null;
        }
        const openEnd = endOfTag(elementSource, 0);
        if (openEnd < 0) {
            return null;
        }
        const openTag = elementSource.slice(0, openEnd);
        const nextOpen = value === ""
            ? removeAttribute(openTag, name)
            : writeAttribute(openTag, name, value);
        return nextOpen + elementSource.slice(openEnd);
    }

    /**
     * @param {string} styleText
     * @param {string} property
     * @param {string} value empty removes the property
     * @return {string}
     */
    function upsertStyle(styleText, property, value) {
        const clean = String(value || "").replace(/[;{}]/g, "").trim();
        const parts = String(styleText || "").split(";");
        const kept = [];
        let found = false;
        parts.forEach(function (part) {
            const piece = part.trim();
            if (!piece) {
                return;
            }
            const colon = piece.indexOf(":");
            if (colon === -1) {
                kept.push(piece);
                return;
            }
            const prop = piece.slice(0, colon).trim();
            if (prop.toLowerCase() === property.toLowerCase()) {
                found = true;
                if (clean) {
                    kept.push(property + ": " + clean);
                }
                return;
            }
            kept.push(piece);
        });
        if (!found && clean) {
            kept.push(property + ": " + clean);
        }
        if (!kept.length) {
            return "";
        }
        return kept.join("; ") + ";";
    }

    /**
     * Set one property on the element's inline style attribute.
     * @param {string} elementSource
     * @param {string} property
     * @param {string} value
     * @return {?string}
     */
    function setInlineStyle(elementSource, property, value) {
        if (!/^[A-Za-z-]+$/.test(property)) {
            return null;
        }
        const openEnd = endOfTag(elementSource, 0);
        if (openEnd < 0) {
            return null;
        }
        const openTag = elementSource.slice(0, openEnd);
        const existing = findAttribute(openTag, "style");
        const styleText = existing ? decodeText(existing.value) : "";
        const nextStyle = upsertStyle(styleText, property, value);
        const nextOpen = nextStyle
            ? writeAttribute(openTag, "style", nextStyle)
            : removeAttribute(openTag, "style");
        return nextOpen + elementSource.slice(openEnd);
    }

    /**
     * Update or insert one declaration inside a CSS rule's body.
     * `ruleText` is the rule source from its `{` through its `}`, or just the body.
     * @param {string} ruleText
     * @param {string} property
     * @param {string} value empty removes the declaration
     * @return {string}
     */
    function setCssDeclaration(ruleText, property, value) {
        const clean = String(value || "").replace(/[;{}]/g, "").trim();
        const open = ruleText.indexOf("{");
        const close = ruleText.lastIndexOf("}");
        const hasBraces = open !== -1 && close > open;
        const prefix = hasBraces ? ruleText.slice(0, open + 1) : "";
        const inner = hasBraces ? ruleText.slice(open + 1, close) : ruleText;
        const suffix = hasBraces ? ruleText.slice(close) : "";
        const re = new RegExp(
            "(^|[;\\n])([ \\t]*)" + escapeRegExp(property) + "\\s*:\\s*[^;\\n]*;?",
            "i"
        );
        let nextInner = inner;
        if (re.test(inner)) {
            nextInner = inner.replace(re, function (match, lead, space) {
                if (!clean) {
                    return lead === "\n" ? "" : lead;
                }
                return lead + space + property + ": " + clean + ";";
            });
        } else if (clean) {
            const trimmed = inner.replace(/[ \t]*$/, "");
            const multiline = inner.indexOf("\n") !== -1;
            if (multiline || trimmed.trim() === "") {
                const indentMatch = /\n([ \t]*)\S/.exec(inner);
                const indent = indentMatch ? indentMatch[1] : "    ";
                const base = trimmed.replace(/\s*$/, "");
                const gap = base.trim() ? "\n" : (base.indexOf("\n") === 0 ? "" : "\n");
                nextInner = base + gap + indent + property + ": " + clean + ";\n";
            } else {
                const spacer = /;\s*$/.test(trimmed) || trimmed.trim() === "" ? " " : "; ";
                nextInner = trimmed + spacer + property + ": " + clean + ";";
            }
        }
        return prefix + nextInner + suffix;
    }

    /**
     * Smallest single replacement that turns `before` into `after`.
     * @param {string} before
     * @param {string} after
     * @return {?{start: number, end: number, text: string}} null when the strings match
     */
    function minimalEdit(before, after) {
        if (before === after) {
            return null;
        }
        let start = 0;
        const beforeLen = before.length;
        const afterLen = after.length;
        while (start < beforeLen && start < afterLen && before[start] === after[start]) {
            start++;
        }
        let endBefore = beforeLen;
        let endAfter = afterLen;
        while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
            endBefore--;
            endAfter--;
        }
        return {
            start: start,
            end: endBefore,
            text: after.slice(start, endAfter)
        };
    }

    /**
     * Offsets of rules whose entire selector is exactly `selector`.
     * Descendant, grouped, and pseudo selectors are left alone.
     * @param {string} cssText
     * @param {string} selector
     * @return {Array.<{start: number, end: number}>}
     */
    function findExactRuleSpans(cssText, selector) {
        const pattern = new RegExp(
            "(^|[\\n{}])(\\s*)" + escapeRegExp(selector) + "\\s*\\{",
            "g"
        );
        const spans = [];
        let match = pattern.exec(cssText);
        while (match) {
            const boundary = match[1] ? 1 : 0;
            const openBrace = match.index + match[0].length - 1;
            let depth = 0;
            let close = -1;
            for (let i = openBrace; i < cssText.length; i++) {
                if (cssText[i] === "{") {
                    depth++;
                } else if (cssText[i] === "}") {
                    depth--;
                    if (depth === 0) {
                        close = i;
                        break;
                    }
                }
            }
            if (close !== -1) {
                spans.push({
                    start: match.index + boundary,
                    end: close + 1
                });
            }
            match = pattern.exec(cssText);
        }
        return spans;
    }

    /**
     * Exact rules inside `<style>` blocks, with offsets into the full HTML document.
     * @param {string} html
     * @param {string} selector
     * @return {Array.<{start: number, end: number}>}
     */
    function findStyleBlockRules(html, selector) {
        const hits = [];
        const styleRe = /<style\b[^>]*>/gi;
        let match = styleRe.exec(html);
        while (match) {
            const bodyStart = match.index + match[0].length;
            const bodyEnd = html.toLowerCase().indexOf("</style>", bodyStart);
            if (bodyEnd < 0) {
                break;
            }
            const spans = findExactRuleSpans(html.slice(bodyStart, bodyEnd), selector);
            for (let i = 0; i < spans.length; i++) {
                hits.push({
                    start: bodyStart + spans[i].start,
                    end: bodyStart + spans[i].end
                });
            }
            styleRe.lastIndex = bodyEnd + "</style>".length;
            match = styleRe.exec(html);
        }
        return hits;
    }

    /**
     * Add px to a bare number for the box and type properties.
     * @param {string} property
     * @param {string} value
     * @return {string}
     */
    function normalizeCssValue(property, value) {
        const trimmed = String(value || "").trim();
        if (!trimmed) {
            return "";
        }
        if ((property === "font-size" || property === "margin" || property === "padding") &&
                /^\d+(\.\d+)?$/.test(trimmed)) {
            return trimmed + "px";
        }
        return trimmed;
    }

    exports.escapeText = escapeText;
    exports.decodeText = decodeText;
    exports.scanElement = scanElement;
    exports.replaceDirectText = replaceDirectText;
    exports.deleteElement = deleteElement;
    exports.duplicateElement = duplicateElement;
    exports.destinationBefore = destinationBefore;
    exports.destinationAppend = destinationAppend;
    exports.moveElement = moveElement;
    exports.setAttribute = setAttribute;
    exports.setInlineStyle = setInlineStyle;
    exports.setCssDeclaration = setCssDeclaration;
    exports.minimalEdit = minimalEdit;
    exports.normalizeCssValue = normalizeCssValue;
    exports.findExactRuleSpans = findExactRuleSpans;
    exports.findStyleBlockRules = findStyleBlockRules;
});
