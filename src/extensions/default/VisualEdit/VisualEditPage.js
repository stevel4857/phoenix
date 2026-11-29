/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * Runs inside the preview page. Loaded with the live preview runtime and
 * left idle until the Visual Edit extension turns it on. It never enables
 * the separate, entitlement-gated live edit mode.
 */
/* eslint strict: 0 */
(function (global) {
    "use strict";

    const ROOT_CLASS = "ph-visual-edit-root";
    const VOID_TAGS = {
        AREA: true,
        BASE: true,
        BR: true,
        COL: true,
        EMBED: true,
        HR: true,
        IMG: true,
        INPUT: true,
        LINK: true,
        META: true,
        PARAM: true,
        SOURCE: true,
        TRACK: true,
        WBR: true
    };
    const CONTAINERS = {
        DIV: true,
        SECTION: true,
        MAIN: true,
        ARTICLE: true,
        ASIDE: true,
        HEADER: true,
        FOOTER: true,
        NAV: true,
        UL: true,
        OL: true,
        FORM: true,
        FIGURE: true,
        BLOCKQUOTE: true,
        TD: true,
        TH: true,
        TR: true,
        TABLE: true,
        TBODY: true,
        THEAD: true,
        TFOOT: true,
        BODY: true
    };
    const RAW_TAGS = {
        SCRIPT: true,
        STYLE: true,
        TEXTAREA: true
    };

    const PhoenixComm = global._Brackets_LiveDev_PhoenixComm;
    let enabled = false;
    let strings = {};
    let selected = null;
    let selectedEditable = false;
    let hoverEl = null;
    let editing = null;
    let drag = null;
    let suppressClick = false;
    let filling = false;
    let root = null;
    let box = null;
    let hoverBox = null;
    let tagChip = null;
    let bar = null;
    let dropLine = null;
    let dropBox = null;
    let modeChip = null;
    let deleteBtn = null;
    let duplicateBtn = null;
    let srcLabel = null;
    let srcInput = null;
    let hrefLabel = null;
    let hrefInput = null;
    let colorLabel = null;
    let colorInput = null;
    let sizeLabel = null;
    let sizeInput = null;
    let marginLabel = null;
    let marginInput = null;
    let paddingLabel = null;
    let paddingInput = null;

    function textOf(key) {
        return strings[key] || "";
    }

    function installStyles() {
        if (document.getElementById("ph-visual-edit-style")) {
            return;
        }
        const style = document.createElement("style");
        style.id = "ph-visual-edit-style";
        style.textContent = [
            "." + ROOT_CLASS + "{position:fixed;inset:0;pointer-events:none;z-index:2147483000;}",
            ".ph-visual-edit-box{position:fixed;box-sizing:border-box;border:2px solid #1a73e8;",
            "pointer-events:none;z-index:2147483000;}",
            ".ph-visual-edit-box.locked{border-style:dashed;border-color:#d93025;}",
            ".ph-visual-edit-hover{position:fixed;box-sizing:border-box;border:1px solid rgba(26,115,232,.7);",
            "pointer-events:none;z-index:2147482999;}",
            ".ph-visual-edit-tag{position:fixed;z-index:2147483001;background:#1a73e8;color:#fff;",
            "font:11px/1.3 ui-sans-serif,sans-serif;padding:1px 6px;border-radius:3px;pointer-events:none;",
            "max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
            ".ph-visual-edit-tag.locked{background:#d93025;}",
            ".ph-visual-edit-bar{position:fixed;z-index:2147483002;pointer-events:auto;background:#fff;",
            "color:#202124;border:1px solid rgba(0,0,0,.16);border-radius:8px;",
            "box-shadow:0 8px 24px rgba(0,0,0,.18);padding:6px;display:flex;flex-wrap:wrap;gap:6px;",
            "align-items:center;font:12px/1.2 ui-sans-serif,sans-serif;max-width:380px;}",
            ".ph-visual-edit-bar button{border:1px solid #dadce0;background:#f8f9fa;border-radius:4px;",
            "padding:4px 8px;cursor:pointer;font:inherit;color:#202124;}",
            ".ph-visual-edit-bar button:hover{background:#e8f0fe;}",
            ".ph-visual-edit-bar label{display:flex;align-items:center;gap:4px;color:#3c4043;}",
            ".ph-visual-edit-bar [hidden]{display:none !important;}",
            ".ph-visual-edit-bar input[type=text]{width:132px;font:inherit;border:1px solid #dadce0;",
            "border-radius:4px;padding:3px 6px;color:#202124;background:#fff;}",
            ".ph-visual-edit-bar input[type=color]{width:28px;height:22px;padding:0;border:1px solid #dadce0;",
            "background:#fff;}",
            ".ph-visual-edit-drop{position:fixed;height:3px;background:#1a73e8;border-radius:2px;",
            "pointer-events:none;z-index:2147483003;}",
            ".ph-visual-edit-dropbox{position:fixed;box-sizing:border-box;border:2px dashed #1a73e8;",
            "pointer-events:none;z-index:2147483003;}",
            ".ph-visual-edit-mode{position:fixed;top:8px;right:8px;z-index:2147483002;background:#1a73e8;",
            "color:#fff;font:12px/1 ui-sans-serif,sans-serif;padding:6px 10px;border-radius:999px;",
            "pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2);}",
            ".ph-visual-edit-text{outline:2px solid #1a73e8;outline-offset:1px;}"
        ].join("");
        (document.head || document.documentElement).appendChild(style);
    }

    function buildUi() {
        if (root) {
            return;
        }
        installStyles();
        root = document.createElement("div");
        root.className = ROOT_CLASS;
        hoverBox = document.createElement("div");
        hoverBox.className = "ph-visual-edit-hover";
        hoverBox.hidden = true;
        box = document.createElement("div");
        box.className = "ph-visual-edit-box";
        box.hidden = true;
        tagChip = document.createElement("div");
        tagChip.className = "ph-visual-edit-tag";
        tagChip.hidden = true;
        dropLine = document.createElement("div");
        dropLine.className = "ph-visual-edit-drop";
        dropLine.hidden = true;
        dropBox = document.createElement("div");
        dropBox.className = "ph-visual-edit-dropbox";
        dropBox.hidden = true;
        modeChip = document.createElement("div");
        modeChip.className = "ph-visual-edit-mode";
        modeChip.hidden = true;
        bar = document.createElement("div");
        bar.className = "ph-visual-edit-bar";
        bar.hidden = true;
        deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        duplicateBtn = document.createElement("button");
        duplicateBtn.type = "button";
        srcLabel = fieldLabel();
        srcInput = textField();
        hrefLabel = fieldLabel();
        hrefInput = textField();
        colorLabel = fieldLabel();
        colorInput = document.createElement("input");
        colorInput.type = "color";
        sizeLabel = fieldLabel();
        sizeInput = textField();
        sizeInput.style.width = "64px";
        marginLabel = fieldLabel();
        marginInput = textField();
        marginInput.style.width = "64px";
        paddingLabel = fieldLabel();
        paddingInput = textField();
        paddingInput.style.width = "64px";
        colorLabel.appendChild(colorInput);
        sizeLabel.appendChild(sizeInput);
        marginLabel.appendChild(marginInput);
        paddingLabel.appendChild(paddingInput);
        srcLabel.appendChild(srcInput);
        hrefLabel.appendChild(hrefInput);
        bar.appendChild(deleteBtn);
        bar.appendChild(duplicateBtn);
        bar.appendChild(srcLabel);
        bar.appendChild(hrefLabel);
        bar.appendChild(colorLabel);
        bar.appendChild(sizeLabel);
        bar.appendChild(marginLabel);
        bar.appendChild(paddingLabel);
        root.appendChild(hoverBox);
        root.appendChild(box);
        root.appendChild(tagChip);
        root.appendChild(dropLine);
        root.appendChild(dropBox);
        root.appendChild(modeChip);
        root.appendChild(bar);
        (document.body || document.documentElement).appendChild(root);
        deleteBtn.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            removeSelected();
        });
        duplicateBtn.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            duplicateSelected();
        });
        bindField(srcInput, function () {
            commitAttr("src", srcInput.value);
        });
        bindField(hrefInput, function () {
            commitAttr("href", hrefInput.value);
        });
        colorInput.addEventListener("change", function () {
            if (!filling) {
                commitStyle("color", colorInput.value);
            }
        });
        bindField(sizeInput, function () {
            commitStyle("font-size", sizeInput.value);
        });
        bindField(marginInput, function () {
            commitStyle("margin", marginInput.value);
        });
        bindField(paddingInput, function () {
            commitStyle("padding", paddingInput.value);
        });
        bar.addEventListener("pointerdown", function (event) {
            event.stopPropagation();
        });
        bar.addEventListener("click", function (event) {
            event.stopPropagation();
        });
    }

    function fieldLabel() {
        const label = document.createElement("label");
        const span = document.createElement("span");
        label.appendChild(span);
        return label;
    }

    function textField() {
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.autocomplete = "off";
        return input;
    }

    function labelSpan(label) {
        return label.querySelector("span");
    }

    function bindField(input, commit) {
        input.addEventListener("keydown", function (event) {
            if (event.key === "Enter") {
                event.preventDefault();
                commit();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                fillBar();
            }
        });
        input.addEventListener("change", function () {
            if (!filling) {
                commit();
            }
        });
    }

    function applyStrings() {
        if (!bar) {
            return;
        }
        deleteBtn.textContent = textOf("deleteLabel");
        duplicateBtn.textContent = textOf("duplicateLabel");
        labelSpan(srcLabel).textContent = textOf("imageSrc");
        labelSpan(hrefLabel).textContent = textOf("linkHref");
        labelSpan(colorLabel).textContent = textOf("color");
        labelSpan(sizeLabel).textContent = textOf("fontSize");
        labelSpan(marginLabel).textContent = textOf("margin");
        labelSpan(paddingLabel).textContent = textOf("padding");
        modeChip.textContent = textOf("mode");
        if (editing && editing.field) {
            editing.field.title = textOf("textHint");
        }
    }

    function applyState(state) {
        strings = (state && state.strings) || strings;
        const turnOn = !!(state && state.enabled);
        if (turnOn && !enabled) {
            enabled = true;
            buildUi();
            applyStrings();
            modeChip.hidden = false;
            document.addEventListener("click", onClick, true);
            document.addEventListener("dblclick", onDoubleClick, true);
            document.addEventListener("pointerdown", onPointerDown, true);
            document.addEventListener("pointermove", onPointerMove, true);
            document.addEventListener("pointerup", onPointerUp, true);
            document.addEventListener("keydown", onKeyDown, true);
            document.addEventListener("dragstart", onDragStart, true);
            window.addEventListener("scroll", reposition, true);
            window.addEventListener("resize", reposition);
        } else if (!turnOn && enabled) {
            enabled = false;
            cancelTextEdit(true);
            clearSelection();
            if (modeChip) {
                modeChip.hidden = true;
            }
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("dblclick", onDoubleClick, true);
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("pointermove", onPointerMove, true);
            document.removeEventListener("pointerup", onPointerUp, true);
            document.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("dragstart", onDragStart, true);
            window.removeEventListener("scroll", reposition, true);
            window.removeEventListener("resize", reposition);
        } else if (turnOn) {
            applyStrings();
        }
    }

    function isOurUi(node) {
        return !!(node && node.closest && node.closest("." + ROOT_CLASS));
    }

    function elementFromNode(node) {
        if (!node) {
            return null;
        }
        const el = node.nodeType === 1 ? node : node.parentElement;
        if (!el || isOurUi(el)) {
            return null;
        }
        return el;
    }

    function tagIdOf(el) {
        if (!el || !el.getAttribute) {
            return "";
        }
        const id = el.getAttribute("data-brackets-id");
        return id && /^\d+$/.test(id) ? id : "";
    }

    function isLockedTag(el) {
        if (!el || !el.tagName) {
            return true;
        }
        const tag = el.tagName.toLowerCase();
        return tag === "html" || tag === "head" || tag === "body";
    }

    function badgeFor(el, locked) {
        let text = el.tagName.toLowerCase();
        if (!locked && el.id) {
            text += "#" + el.id;
        } else if (!locked && el.classList && el.classList.length) {
            text += "." + el.classList[0];
        }
        if (text.length > 32) {
            text = text.slice(0, 30) + "\u2026";
        }
        if (locked) {
            text += " \u00b7 " + textOf("notInSource");
        }
        return text;
    }

    function placeRect(node, rect) {
        node.style.left = rect.left + "px";
        node.style.top = rect.top + "px";
        node.style.width = Math.max(rect.width, 0) + "px";
        node.style.height = Math.max(rect.height, 0) + "px";
        node.hidden = false;
    }

    function reposition() {
        if (hoverEl && hoverEl !== selected && hoverEl.isConnected) {
            placeRect(hoverBox, hoverEl.getBoundingClientRect());
        } else if (hoverBox) {
            hoverBox.hidden = true;
        }
        if (!selected || !selected.isConnected) {
            if (box) {
                box.hidden = true;
                tagChip.hidden = true;
                bar.hidden = true;
            }
            return;
        }
        const rect = selected.getBoundingClientRect();
        placeRect(box, rect);
        box.classList.toggle("locked", !selectedEditable);
        tagChip.textContent = badgeFor(selected, !selectedEditable);
        tagChip.classList.toggle("locked", !selectedEditable);
        tagChip.hidden = false;
        const chipTop = Math.max(0, rect.top - 18);
        tagChip.style.left = Math.max(0, rect.left) + "px";
        tagChip.style.top = chipTop + "px";
        if (!selectedEditable || editing) {
            bar.hidden = true;
            return;
        }
        bar.hidden = false;
        const barRect = bar.getBoundingClientRect();
        let top = rect.bottom + 8;
        if (top + barRect.height > window.innerHeight - 8) {
            top = Math.max(8, rect.top - barRect.height - 8);
        }
        let left = Math.max(8, rect.left);
        if (left + barRect.width > window.innerWidth - 8) {
            left = Math.max(8, window.innerWidth - barRect.width - 8);
        }
        bar.style.left = left + "px";
        bar.style.top = top + "px";
    }

    function classNameOf(el) {
        if (typeof el.className === "string") {
            return el.className;
        }
        return el.getAttribute("class") || "";
    }

    function rgbToHex(value) {
        const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value || "");
        if (!match) {
            return /^#([0-9a-f]{6})$/i.test(value || "") ? value : "";
        }
        function channel(part) {
            const hex = parseInt(part, 10).toString(16);
            return hex.length === 1 ? "0" + hex : hex;
        }
        return "#" + channel(match[1]) + channel(match[2]) + channel(match[3]);
    }

    function fillBar() {
        if (!selected || !bar) {
            return;
        }
        filling = true;
        const structural = isLockedTag(selected);
        deleteBtn.hidden = structural;
        duplicateBtn.hidden = structural;
        const showSrc = selected.tagName === "IMG";
        const showHref = selected.tagName === "A";
        srcLabel.hidden = !showSrc;
        hrefLabel.hidden = !showHref;
        if (showSrc) {
            srcInput.value = selected.getAttribute("src") || "";
        }
        if (showHref) {
            hrefInput.value = selected.getAttribute("href") || "";
        }
        const computed = window.getComputedStyle(selected);
        const inline = selected.style;
        colorInput.value = rgbToHex(inline.color || computed.color) || "#000000";
        sizeInput.value = inline.fontSize || computed.fontSize || "";
        marginInput.value = inline.margin || computed.margin || "";
        paddingInput.value = inline.padding || computed.padding || "";
        filling = false;
    }

    function showSelection(el, notify) {
        cancelTextEdit(true);
        selected = el;
        selectedEditable = !!tagIdOf(el);
        buildUi();
        fillBar();
        reposition();
        if (notify && selectedEditable) {
            callEditor("visualEdit.select", {
                tagId: tagIdOf(el),
                tagName: el.tagName.toLowerCase(),
                id: el.id || "",
                className: classNameOf(el)
            });
        }
    }

    function clearSelection() {
        selected = null;
        selectedEditable = false;
        hoverEl = null;
        if (box) {
            box.hidden = true;
            tagChip.hidden = true;
            bar.hidden = true;
            hoverBox.hidden = true;
        }
    }

    function onClick(event) {
        if (suppressClick) {
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (!enabled || isOurUi(event.target)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const el = elementFromNode(event.target);
        if (!el || el === document.documentElement) {
            clearSelection();
            return;
        }
        showSelection(el, true);
    }

    function onDoubleClick(event) {
        if (!enabled || isOurUi(event.target) || editing) {
            return;
        }
        const el = elementFromNode(event.target);
        if (!el || !tagIdOf(el) || RAW_TAGS[el.tagName] || VOID_TAGS[el.tagName]) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const hit = textNodeAt(event.clientX, event.clientY);
        if (hit && hit.parentElement === el) {
            beginTextEdit(el, hit);
            return;
        }
        if (el.childElementCount === 0 && el.firstChild && el.firstChild.nodeType === 3) {
            beginTextEdit(el, el.firstChild);
        }
    }

    function textNodeAt(x, y) {
        let node = null;
        if (document.caretRangeFromPoint) {
            const range = document.caretRangeFromPoint(x, y);
            node = range && range.startContainer;
        } else if (document.caretPositionFromPoint) {
            const pos = document.caretPositionFromPoint(x, y);
            node = pos && pos.offsetNode;
        }
        return node && node.nodeType === 3 ? node : null;
    }

    function occurrenceOf(parent, textNode) {
        let seen = 0;
        const value = textNode.nodeValue;
        const kids = parent.childNodes;
        for (let i = 0; i < kids.length; i++) {
            const node = kids[i];
            if (node === textNode) {
                return seen;
            }
            if (node.nodeType === 3 && node.nodeValue === value) {
                seen++;
            }
        }
        return 0;
    }

    function beginTextEdit(parent, textNode) {
        const oldText = textNode.nodeValue;
        const occurrence = occurrenceOf(parent, textNode);
        const tagId = tagIdOf(parent);
        let field = parent;
        let wrapped = null;
        if (parent.childNodes.length === 1 && parent.firstChild === textNode) {
            parent.setAttribute("contenteditable", "true");
        } else {
            wrapped = document.createElement("span");
            wrapped.className = "ph-visual-edit-text";
            wrapped.setAttribute("contenteditable", "true");
            wrapped.textContent = oldText;
            parent.replaceChild(wrapped, textNode);
            field = wrapped;
        }
        field.title = textOf("textHint");
        editing = {
            parent: parent,
            field: field,
            wrapped: wrapped,
            oldText: oldText,
            occurrence: occurrence,
            tagId: tagId
        };
        field.focus();
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(field);
        sel.removeAllRanges();
        sel.addRange(range);
        reposition();
    }

    function commitTextEdit() {
        if (!editing) {
            return;
        }
        const session = editing;
        const newText = session.field.textContent;
        editing = null;
        cleanupField(session, newText === session.oldText);
        if (newText === session.oldText) {
            reposition();
            return;
        }
        callEditor("visualEdit.setText", {
            tagId: session.tagId,
            oldText: session.oldText,
            occurrence: session.occurrence,
            newText: newText
        }).then(function (result) {
            if (!result || !result.ok) {
                return;
            }
            reselect(session.tagId);
        }, function () {
            reselect(session.tagId);
        });
    }

    function cleanupField(session, restore) {
        if (session.wrapped) {
            const text = document.createTextNode(restore ? session.oldText : session.field.textContent);
            if (session.wrapped.parentNode) {
                session.wrapped.parentNode.replaceChild(text, session.wrapped);
            }
            return;
        }
        if (restore) {
            session.parent.textContent = session.oldText;
        }
        session.parent.removeAttribute("contenteditable");
        session.parent.removeAttribute("title");
    }

    function cancelTextEdit(restore) {
        if (!editing) {
            return;
        }
        const session = editing;
        editing = null;
        cleanupField(session, restore !== false);
        reposition();
    }

    function onKeyDown(event) {
        if (!enabled) {
            return;
        }
        if (editing) {
            if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.stopPropagation();
                commitTextEdit();
            } else if (event.key === "Enter" && event.shiftKey) {
                event.preventDefault();
                insertNewline();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                cancelTextEdit(true);
            }
            return;
        }
        const typing = event.target && (event.target.closest && event.target.closest("." + ROOT_CLASS));
        if (typing) {
            if (event.key === "Escape") {
                clearSelection();
            }
            return;
        }
        if ((event.key === "Delete" || event.key === "Backspace") && selectedEditable && !isLockedTag(selected)) {
            event.preventDefault();
            event.stopPropagation();
            removeSelected();
        } else if (event.key === "Escape") {
            clearSelection();
        }
    }

    function insertNewline() {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) {
            return;
        }
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode("\n");
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
    }

    function onPointerDown(event) {
        if (!enabled || event.button !== 0 || isOurUi(event.target) || editing) {
            return;
        }
        const el = elementFromNode(event.target);
        if (!el || !tagIdOf(el) || isLockedTag(el)) {
            return;
        }
        drag = {
            el: el,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
            pointerId: event.pointerId
        };
    }

    function onPointerMove(event) {
        if (!enabled) {
            return;
        }
        if (!drag) {
            const el = elementFromNode(event.target);
            hoverEl = el && el !== selected ? el : null;
            reposition();
            return;
        }
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.active && (dx * dx) + (dy * dy) < 16) {
            return;
        }
        drag.active = true;
        event.preventDefault();
        bar.style.pointerEvents = "none";
        const info = dropInfo(event.clientX, event.clientY, drag.el);
        drag.drop = info;
        showDrop(info);
    }

    function onPointerUp(event) {
        if (!drag) {
            return;
        }
        const active = drag.active;
        const info = drag.drop;
        const el = drag.el;
        drag = null;
        if (active) {
            suppressClick = true;
        }
        if (bar) {
            bar.style.pointerEvents = "";
        }
        hideDrop();
        if (!active || !info) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const payload = {
            tagId: tagIdOf(el),
            parentTagId: info.parentTagId,
            beforeTagId: info.beforeTagId || ""
        };
        callEditor("visualEdit.move", payload).then(function (result) {
            if (result && result.ok) {
                reselect(payload.tagId);
            }
        }, function () {});
    }

    function onDragStart(event) {
        if (enabled && !isOurUi(event.target)) {
            event.preventDefault();
        }
    }

    function sourceElementAt(x, y) {
        const hit = document.elementFromPoint(x, y);
        let el = elementFromNode(hit);
        while (el && !tagIdOf(el)) {
            el = el.parentElement;
            if (el && isOurUi(el)) {
                return null;
            }
        }
        return el;
    }

    function canContain(parent, child) {
        if (!parent || !tagIdOf(parent) || parent === child || child.contains(parent)) {
            return false;
        }
        if (VOID_TAGS[parent.tagName] || parent.tagName === "HTML" || parent.tagName === "HEAD") {
            return false;
        }
        if (child.tagName === "LI" && parent.tagName !== "UL" && parent.tagName !== "OL") {
            return false;
        }
        if ((child.tagName === "TD" || child.tagName === "TH") && parent.tagName !== "TR") {
            return false;
        }
        if (child.tagName === "TR" &&
                parent.tagName !== "TABLE" && parent.tagName !== "TBODY" &&
                parent.tagName !== "THEAD" && parent.tagName !== "TFOOT") {
            return false;
        }
        return !!CONTAINERS[parent.tagName];
    }

    function nextSourceSibling(el) {
        let node = el.nextElementSibling;
        while (node) {
            if (tagIdOf(node)) {
                return node;
            }
            node = node.nextElementSibling;
        }
        return null;
    }

    function dropInfo(x, y, dragged) {
        const el = sourceElementAt(x, y);
        if (!el || el === dragged || dragged.contains(el)) {
            return null;
        }
        const rect = el.getBoundingClientRect();
        const ratio = rect.height ? (y - rect.top) / rect.height : 0.5;
        if (canContain(el, dragged) && ratio > 0.25 && ratio < 0.75) {
            return {
                mode: "inside",
                el: el,
                parentTagId: tagIdOf(el),
                beforeTagId: ""
            };
        }
        const parent = el.parentElement;
        if (!parent || !tagIdOf(parent)) {
            return null;
        }
        if (ratio < 0.5) {
            return {
                mode: "before",
                el: el,
                parentTagId: tagIdOf(parent),
                beforeTagId: tagIdOf(el)
            };
        }
        const next = nextSourceSibling(el);
        if (!next) {
            return {
                mode: "after",
                el: el,
                parentTagId: tagIdOf(parent),
                beforeTagId: ""
            };
        }
        return {
            mode: "before",
            el: next,
            parentTagId: tagIdOf(parent),
            beforeTagId: tagIdOf(next)
        };
    }

    function showDrop(info) {
        if (!info) {
            hideDrop();
            return;
        }
        const rect = info.el.getBoundingClientRect();
        if (info.mode === "inside") {
            dropLine.hidden = true;
            placeRect(dropBox, rect);
            return;
        }
        dropBox.hidden = true;
        const top = info.mode === "after" ? rect.bottom : rect.top;
        dropLine.style.left = rect.left + "px";
        dropLine.style.top = (top - 1) + "px";
        dropLine.style.width = Math.max(rect.width, 12) + "px";
        dropLine.hidden = false;
    }

    function hideDrop() {
        if (dropLine) {
            dropLine.hidden = true;
            dropBox.hidden = true;
        }
    }

    function reselect(tagId) {
        const el = document.querySelector("[data-brackets-id='" + tagId + "']");
        if (el) {
            showSelection(el, false);
        } else {
            clearSelection();
        }
    }

    function removeSelected() {
        if (!selectedEditable || isLockedTag(selected)) {
            return;
        }
        const tagId = tagIdOf(selected);
        callEditor("visualEdit.remove", { tagId: tagId }).then(function (result) {
            if (result && result.ok) {
                clearSelection();
            }
        }, function () {});
    }

    function duplicateSelected() {
        if (!selectedEditable || isLockedTag(selected)) {
            return;
        }
        const tagId = tagIdOf(selected);
        callEditor("visualEdit.duplicate", { tagId: tagId }).then(function (result) {
            if (result && result.ok) {
                reselect(tagId);
            }
        }, function () {});
    }

    function commitAttr(name, value) {
        if (!selectedEditable || !selected) {
            return;
        }
        if ((selected.getAttribute(name) || "") === value) {
            return;
        }
        const tagId = tagIdOf(selected);
        callEditor("visualEdit.setAttr", {
            tagId: tagId,
            name: name,
            value: value
        }).then(function (result) {
            if (result && result.ok) {
                reselect(tagId);
            }
        }, function () {});
    }

    function commitStyle(property, value) {
        if (!selectedEditable || !selected) {
            return;
        }
        const tagId = tagIdOf(selected);
        callEditor("visualEdit.setStyle", {
            tagId: tagId,
            property: property,
            value: value,
            id: selected.id || "",
            className: classNameOf(selected)
        }).then(function (result) {
            if (result && result.ok) {
                reselect(tagId);
            }
        }, function () {});
    }

    function callEditor(name, payload) {
        if (!PhoenixComm || !PhoenixComm.execPhoenixFn) {
            return Promise.reject(new Error("visual edit channel missing"));
        }
        return PhoenixComm.execPhoenixFn(name, payload);
    }

    if (PhoenixComm && PhoenixComm.registerLpFn) {
        PhoenixComm.registerLpFn("visualEdit.setEnabled", function (state) {
            applyState(state || {});
        });
        PhoenixComm.execPhoenixFn("visualEdit.getState", {}).then(function (state) {
            applyState(state || {});
        }, function () {});
    }

    global.__phVisualEdit = {
        applyState: applyState
    };
}(window));
