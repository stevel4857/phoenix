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
 * Visual Edit is a community Live Preview tool. It rewrites the open HTML
 * (and, when there is a single exact match, a CSS rule) through the editor
 * document so the normal undo stack applies.
 *
 * It does not call the entitlement-gated live edit mode, and it does not
 * change license or Pro capability flags.
 */
define(function (require, exports, module) {


    const AppInit = brackets.getModule("utils/AppInit");
    const CommandManager = brackets.getModule("command/CommandManager");
    const CSSUtils = brackets.getModule("language/CSSUtils");
    const EditorManager = brackets.getModule("editor/EditorManager");
    const ExtensionUtils = brackets.getModule("utils/ExtensionUtils");
    const FileViewController = brackets.getModule("project/FileViewController");
    const HTMLInstrumentation = brackets.getModule("LiveDevelopment/MultiBrowserImpl/language/HTMLInstrumentation");
    const LiveDevMultiBrowser = brackets.getModule("LiveDevelopment/LiveDevMultiBrowser");
    const LiveDevProtocol = brackets.getModule("LiveDevelopment/MultiBrowserImpl/protocol/LiveDevProtocol");
    const Strings = brackets.getModule("strings");
    const VisualEditSource = require("./VisualEditSource");
    const VisualEditSession = require("./VisualEditSession");
    const VisualEditPanel = require("./VisualEditPanel");
    const VisualEditSetup = require("./VisualEditSetup");

    const COMMAND_ID = "visualEdit.toggle";
    const STRUCTURAL = { html: true, head: true, body: true };
    const STYLE_PROPERTIES = { color: true, "font-size": true, margin: true, padding: true };
    const EDIT_ORIGIN = "visualEdit";

    let enabled = false;
    let toolbarWatcher = null;

    /**
     * Strings the preview page renders. The page has no access to the editor catalog.
     * @return {{enabled: boolean, strings: Object.<string, string>}}
     */
    function statePayload() {
        return {
            enabled: enabled,
            strings: {
                mode: Strings.VISUAL_EDIT_MODE,
                notInSource: Strings.VISUAL_EDIT_NOT_IN_SOURCE,
                deleteLabel: Strings.VISUAL_EDIT_DELETE,
                duplicateLabel: Strings.VISUAL_EDIT_DUPLICATE,
                imageSrc: Strings.VISUAL_EDIT_IMAGE_SRC,
                linkHref: Strings.VISUAL_EDIT_LINK_HREF,
                color: Strings.VISUAL_EDIT_COLOR,
                fontSize: Strings.VISUAL_EDIT_FONT_SIZE,
                margin: Strings.VISUAL_EDIT_MARGIN,
                padding: Strings.VISUAL_EDIT_PADDING,
                textHint: Strings.VISUAL_EDIT_TEXT_HINT
            }
        };
    }

    /**
     * The HTML document currently shown in Live Preview, once instrumentation exists.
     * @return {?LiveHTMLDocument}
     */
    function liveContext() {
        const liveDoc = LiveDevMultiBrowser.getCurrentLiveDoc();
        if (!liveDoc || !liveDoc.doc || !liveDoc.editor || !liveDoc.doc.file) {
            return null;
        }
        return liveDoc;
    }

    /**
     * Source range for a preview tag id. Marks are rebuilt once if the editor
     * has not instrumented this document yet.
     * @param {LiveHTMLDocument} live
     * @param {string|number} tagId
     * @return {?{start: number, end: number, source: string, range: {from: Object, to: Object}}}
     */
    function locate(live, tagId) {
        const id = parseInt(tagId, 10);
        if (!isFinite(id)) {
            return null;
        }
        let range = HTMLInstrumentation.getPositionFromTagId(live.editor, id);
        if (!range || !range.from || !range.to) {
            HTMLInstrumentation.scanDocument(live.doc);
            HTMLInstrumentation._markText(live.editor);
            range = HTMLInstrumentation.getPositionFromTagId(live.editor, id);
        }
        if (!range || !range.from || !range.to) {
            return null;
        }
        const text = live.doc.getText();
        const start = live.editor.indexFromPos(range.from);
        const end = live.editor.indexFromPos(range.to);
        if (start < 0 || end < start || end > text.length) {
            return null;
        }
        return {
            start: start,
            end: end,
            source: text.slice(start, end),
            range: range
        };
    }

    /**
     * Apply one source rewrite as a single editor edit so undo restores it.
     * @param {LiveHTMLDocument} live
     * @param {string} next
     * @return {boolean}
     */
    function commit(live, next) {
        const current = live.doc.getText();
        const edit = VisualEditSource.minimalEdit(current, next);
        if (!edit) {
            return true;
        }
        live.doc.replaceRange(
            edit.text,
            live.doc.posFromIndex(edit.start),
            live.doc.posFromIndex(edit.end),
            EDIT_ORIGIN
        );
        return true;
    }

    /**
     * Replace one element's outer source inside the document.
     * @param {LiveHTMLDocument} live
     * @param {{start: number, end: number}} located
     * @param {string} nextElement
     * @return {boolean}
     */
    function commitElement(live, located, nextElement) {
        if (nextElement == null) {
            return false;
        }
        const text = live.doc.getText();
        return commit(live, text.slice(0, located.start) + nextElement + text.slice(located.end));
    }

    /**
     * Move the editor cursor to the opening tag of a preview element.
     * @param {string|number} tagId
     */
    function revealTag(tagId) {
        const live = liveContext();
        if (!live) {
            return;
        }
        const located = locate(live, tagId);
        if (!located) {
            return;
        }
        const path = live.doc.file.fullPath;
        function placeCursor() {
            const editor = EditorManager.getCurrentFullEditor();
            if (editor && editor.document.file.fullPath === path) {
                editor.setCursorPos(located.range.from.line, located.range.from.ch, true);
            }
        }
        const current = EditorManager.getCurrentFullEditor();
        if (current && current.document.file.fullPath === path) {
            placeCursor();
            return;
        }
        FileViewController.openAndSelectDocument(path, FileViewController.WORKING_SET_VIEW)
            .done(placeCursor);
    }

    /**
     * @param {string} source
     * @return {string}
     */
    function elementTag(source) {
        const scanned = VisualEditSource.scanElement(source);
        return scanned ? scanned.tag : "";
    }

    /**
     * @param {{tagId: string}} info
     * @return {{ok: boolean}}
     */
    function onSelect(info) {
        if (!info || !info.tagId) {
            return { ok: false };
        }
        VisualEditSession.noteSelection(info);
        revealTag(info.tagId);
        return { ok: true };
    }

    /**
     * @param {{tagId: string, oldText: string, occurrence: number, newText: string}} info
     * @return {{ok: boolean}}
     */
    function onSetText(info) {
        const live = liveContext();
        if (!live || !info) {
            return { ok: false };
        }
        const located = locate(live, info.tagId);
        if (!located) {
            return { ok: false };
        }
        const nextElement = VisualEditSource.replaceDirectText(
            located.source,
            info.oldText == null ? "" : String(info.oldText),
            info.occurrence || 0,
            info.newText == null ? "" : String(info.newText)
        );
        return { ok: commitElement(live, located, nextElement) };
    }

    /**
     * @param {{tagId: string}} info
     * @return {{ok: boolean}}
     */
    function onRemove(info) {
        const live = liveContext();
        if (!live || !info) {
            return { ok: false };
        }
        const located = locate(live, info.tagId);
        if (!located || STRUCTURAL[elementTag(located.source)]) {
            return { ok: false };
        }
        const text = live.doc.getText();
        return { ok: commit(live, VisualEditSource.deleteElement(text, located.start, located.end)) };
    }

    /**
     * @param {{tagId: string}} info
     * @return {{ok: boolean}}
     */
    function onDuplicate(info) {
        const live = liveContext();
        if (!live || !info) {
            return { ok: false };
        }
        const located = locate(live, info.tagId);
        if (!located || STRUCTURAL[elementTag(located.source)]) {
            return { ok: false };
        }
        const text = live.doc.getText();
        return { ok: commit(live, VisualEditSource.duplicateElement(text, located.start, located.end)) };
    }

    /**
     * @param {{tagId: string, parentTagId: string, beforeTagId: string}} info
     * @return {{ok: boolean}}
     */
    function onMove(info) {
        const live = liveContext();
        if (!live || !info) {
            return { ok: false };
        }
        const text = live.doc.getText();
        const drag = locate(live, info.tagId);
        if (!drag || STRUCTURAL[elementTag(drag.source)]) {
            return { ok: false };
        }
        let dest = null;
        if (info.beforeTagId) {
            const before = locate(live, info.beforeTagId);
            if (!before) {
                return { ok: false };
            }
            dest = VisualEditSource.destinationBefore(text, before.start);
        } else if (info.parentTagId) {
            const parent = locate(live, info.parentTagId);
            if (!parent) {
                return { ok: false };
            }
            dest = VisualEditSource.destinationAppend(text, parent.start, parent.end);
        }
        if (!dest) {
            return { ok: false };
        }
        const next = VisualEditSource.moveElement(text, drag.start, drag.end, dest);
        if (next == null) {
            return { ok: false };
        }
        return { ok: commit(live, next) };
    }

    /**
     * @param {{tagId: string, name: string, value: string}} info
     * @return {{ok: boolean}}
     */
    function onSetAttr(info) {
        const live = liveContext();
        if (!live || !info) {
            return { ok: false };
        }
        const name = String(info.name || "").toLowerCase();
        if (name !== "src" && name !== "href") {
            return { ok: false };
        }
        const located = locate(live, info.tagId);
        if (!located) {
            return { ok: false };
        }
        const tag = elementTag(located.source);
        if ((name === "src" && tag !== "img") || (name === "href" && tag !== "a")) {
            return { ok: false };
        }
        const nextElement = VisualEditSource.setAttribute(located.source, name, String(info.value || ""));
        return { ok: commitElement(live, located, nextElement) };
    }

    /**
     * @param {string} name
     * @param {string} selector
     * @return {boolean}
     */
    function selectorIsExact(name, selector) {
        return String(name || "").trim().replace(/\s+/g, " ") === selector;
    }

    /**
     * @param {Document} doc
     * @param {{lineStart: number, lineEnd: number}} rule
     * @param {string} property
     * @param {string} value
     */
    function editCssRule(doc, rule, property, value) {
        const lines = [];
        for (let line = rule.lineStart; line <= rule.lineEnd; line++) {
            lines.push(doc.getLine(line));
        }
        const next = VisualEditSource.setCssDeclaration(lines.join("\n"), property, value);
        doc.replaceRange(
            next,
            { line: rule.lineStart, ch: 0 },
            { line: rule.lineEnd, ch: doc.getLine(rule.lineEnd).length },
            EDIT_ORIGIN
        );
    }

    /**
     * Write a property to one exact CSS rule, or to the element's inline style.
     * @param {Object} info
     * @return {Promise<{ok: boolean}>}
     */
    function onSetStyle(info) {
        const property = String(info && info.property || "");
        if (!STYLE_PROPERTIES[property]) {
            return Promise.resolve({ ok: false });
        }
        const value = VisualEditSource.normalizeCssValue(property, info.value);
        const live = liveContext();
        if (!live) {
            return Promise.resolve({ ok: false });
        }
        // Only an id rule is unique to this element. A shared class rule would
        // restyle every matching element, so those edits go on the inline style.
        const selectors = [];
        if (info.id && /^[A-Za-z_][\w-]*$/.test(info.id)) {
            selectors.push("#" + info.id);
        }
        return new Promise(function (resolve) {
            tryStyleSelectors(live, info.tagId, selectors, property, value, 0, resolve);
        });
    }

    /**
     * @param {LiveHTMLDocument} live
     * @param {string} tagId
     * @param {Array.<string>} selectors
     * @param {string} property
     * @param {string} value
     * @param {number} index
     * @param {function({ok: boolean})} resolve
     */
    function tryStyleSelectors(live, tagId, selectors, property, value, index, resolve) {
        if (index >= selectors.length) {
            writeInlineStyle(live, tagId, property, value, resolve);
            return;
        }
        const selector = selectors[index];
        const html = live.doc.getText();
        const inPage = VisualEditSource.findStyleBlockRules(html, selector);
        if (inPage.length === 1) {
            const rule = inPage[0];
            const nextRule = VisualEditSource.setCssDeclaration(html.slice(rule.start, rule.end), property, value);
            const next = html.slice(0, rule.start) + nextRule + html.slice(rule.end);
            resolve({ ok: commit(live, next) });
            return;
        }
        if (inPage.length > 1) {
            tryStyleSelectors(live, tagId, selectors, property, value, index + 1, resolve);
            return;
        }
        CSSUtils.findMatchingRules(selector).done(function (rules) {
            const exact = [];
            (rules || []).forEach(function (rule) {
                if (selectorIsExact(rule.name, selector) && rule.document && rule.document !== live.doc) {
                    exact.push(rule);
                }
            });
            if (exact.length === 1) {
                editCssRule(exact[0].document, exact[0], property, value);
                resolve({ ok: true });
                return;
            }
            tryStyleSelectors(live, tagId, selectors, property, value, index + 1, resolve);
        }).fail(function () {
            writeInlineStyle(live, tagId, property, value, resolve);
        });
    }

    /**
     * @param {LiveHTMLDocument} live
     * @param {string} tagId
     * @param {string} property
     * @param {string} value
     * @param {function({ok: boolean})} resolve
     */
    function writeInlineStyle(live, tagId, property, value, resolve) {
        const located = locate(live, tagId);
        if (!located) {
            resolve({ ok: false });
            return;
        }
        const nextElement = VisualEditSource.setInlineStyle(located.source, property, value);
        resolve({ ok: commitElement(live, located, nextElement) });
    }

    /**
     * Tell every connected preview whether Visual Edit is on.
     */
    function pushState() {
        try {
            LiveDevProtocol.triggerLPFn("visualEdit.setEnabled", statePayload());
        } catch (err) {
            console.error("Visual Edit could not reach Live Preview", err);
        }
    }

    /**
     * @param {boolean} on
     */
    function setEnabled(on) {
        enabled = !!on;
        const button = document.getElementById("visualEditToggleButton");
        if (button) {
            button.classList.toggle("selected", enabled);
            button.setAttribute("aria-pressed", enabled ? "true" : "false");
        }
        pushState();
    }

    /**
     * @return {boolean} the new state
     */
    function toggle() {
        setEnabled(!enabled);
        return enabled;
    }

    /**
     * Add the toolbar button once the Live Preview panel exists.
     */
    function ensureButton() {
        const toolbar = document.querySelector("#live-preview-plugin-toolbar .lp-toolbar-left");
        if (!toolbar) {
            return;
        }
        if (document.getElementById("visualEditToggleButton")) {
            VisualEditPanel.ensureButton();
            return;
        }
        const button = document.createElement("button");
        button.id = "visualEditToggleButton";
        button.type = "button";
        button.className = "btn-alt-quiet toolbar-button";
        button.title = Strings.VISUAL_EDIT_TOGGLE_TITLE;
        button.setAttribute("aria-pressed", "false");
        const icon = document.createElement("i");
        icon.className = "fa-solid fa-arrow-pointer visual-edit-icon";
        icon.setAttribute("aria-hidden", "true");
        button.appendChild(icon);
        button.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            toggle();
        });
        const group = toolbar.querySelector("#lpModeBtnGroup");
        if (group && group.parentNode === toolbar) {
            group.insertAdjacentElement("afterend", button);
        } else {
            toolbar.appendChild(button);
        }
        VisualEditPanel.ensureButton();
    }

    function registerEditorApi() {
        LiveDevProtocol.registerPhoenixFn("visualEdit.getState", function () {
            return statePayload();
        });
        LiveDevProtocol.registerPhoenixFn("visualEdit.select", onSelect);
        LiveDevProtocol.registerPhoenixFn("visualEdit.setText", onSetText);
        LiveDevProtocol.registerPhoenixFn("visualEdit.remove", onRemove);
        LiveDevProtocol.registerPhoenixFn("visualEdit.duplicate", onDuplicate);
        LiveDevProtocol.registerPhoenixFn("visualEdit.move", onMove);
        LiveDevProtocol.registerPhoenixFn("visualEdit.setAttr", onSetAttr);
        LiveDevProtocol.registerPhoenixFn("visualEdit.setStyle", onSetStyle);
        LiveDevProtocol.on("ConnectionConnect", pushState);
    }

    CommandManager.register(Strings.VISUAL_EDIT_TOGGLE, COMMAND_ID, toggle);

    AppInit.appReady(function () {
        ExtensionUtils.loadStyleSheet(module, "styles.css");
        registerEditorApi();
        ensureButton();
        VisualEditSession.start();
        VisualEditSetup.maybeShow();
        toolbarWatcher = new MutationObserver(ensureButton);
        if (document.body) {
            toolbarWatcher.observe(document.body, { childList: true, subtree: true });
        }
    });

    exports.setEnabled = setEnabled;
    exports.isEnabled = function () {
        return enabled;
    };
});
