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
    let hint = null;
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
    let editTextBtn = null;
    let dragBtn = null;
    let replaceBtn = null;
    let altLabel = null;
    let altInput = null;
    let marginBox = null;
    let paddingOutline = null;
    let fileInput = null;
    let nativeDialog = false;
    let imageInfo = null;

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
            ".ph-visual-edit-bar[hidden],.ph-visual-edit-box[hidden],.ph-visual-edit-tag[hidden],",
            ".ph-visual-edit-hover[hidden],.ph-visual-edit-drop[hidden],.ph-visual-edit-dropbox[hidden],",
            ".ph-visual-edit-margin[hidden],.ph-visual-edit-padding[hidden]{display:none !important;",
            "pointer-events:none !important;}",
            ".ph-visual-edit-bar button{border:1px solid #dadce0;background:#f8f9fa;border-radius:4px;",
            "padding:4px 8px;cursor:pointer;font:inherit;color:#202124;}",
            ".ph-visual-edit-bar button:hover{background:#e8f0fe;}",
            ".ph-visual-edit-bar label{display:flex;align-items:center;gap:4px;color:#3c4043;}",
            ".ph-visual-edit-bar [hidden]{display:none !important;}",
            ".ph-visual-edit-bar input[type=text]{width:132px;font:inherit;border:1px solid #dadce0;",
            "border-radius:4px;padding:3px 6px;color:#202124;background:#fff;}",
            ".ph-visual-edit-bar input[type=color]{width:28px;height:22px;padding:0;border:1px solid #dadce0;",
            "background:#fff;}",
            ".ph-visual-edit-drop{position:fixed;height:4px;background:#1a73e8;border-radius:2px;",
            "box-shadow:0 0 0 1px #fff;pointer-events:none;z-index:2147483003;}",
            ".ph-visual-edit-dropbox{position:fixed;box-sizing:border-box;border:2px dashed #1a73e8;",
            "background:transparent;pointer-events:none;z-index:2147483003;}",
            ".ph-visual-edit-margin,.ph-visual-edit-padding{position:fixed;box-sizing:border-box;",
            "background:transparent;pointer-events:none;z-index:2147482998;}",
            ".ph-visual-edit-margin{border:1px solid rgba(246,178,107,.8);}",
            ".ph-visual-edit-padding{border:1px solid rgba(147,196,125,.85);}",
            ".ph-visual-edit-mode{position:fixed;top:8px;right:8px;z-index:2147483002;background:#1a73e8;",
            "color:#fff;font:12px/1 ui-sans-serif,sans-serif;padding:6px 10px;border-radius:999px;",
            "pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2);}",
            ".ph-visual-edit-hint{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);",
            "z-index:2147483004;background:#202124;color:#fff;font:14px/1.3 ui-sans-serif,sans-serif;",
            "padding:10px 14px;border-radius:8px;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.25);}",
            ".ph-visual-edit-editing{caret-color:#1a73e8;cursor:text;outline:2px solid #1a73e8;",
            "outline-offset:1px;-webkit-user-select:text;user-select:text;}"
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
        marginBox = document.createElement("div");
        marginBox.className = "ph-visual-edit-margin";
        marginBox.hidden = true;
        paddingOutline = document.createElement("div");
        paddingOutline.className = "ph-visual-edit-padding";
        paddingOutline.hidden = true;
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
        altLabel = fieldLabel();
        altInput = textField();
        altLabel.appendChild(altInput);
        editTextBtn = document.createElement("button");
        editTextBtn.type = "button";
        dragBtn = document.createElement("button");
        dragBtn.type = "button";
        dragBtn.draggable = false;
        replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/avif";
        fileInput.hidden = true;
        bar.appendChild(dragBtn);
        bar.appendChild(editTextBtn);
        bar.appendChild(deleteBtn);
        bar.appendChild(duplicateBtn);
        bar.appendChild(replaceBtn);
        bar.appendChild(srcLabel);
        bar.appendChild(hrefLabel);
        bar.appendChild(altLabel);
        bar.appendChild(colorLabel);
        bar.appendChild(sizeLabel);
        bar.appendChild(marginLabel);
        bar.appendChild(paddingLabel);
        root.appendChild(hoverBox);
        root.appendChild(marginBox);
        root.appendChild(paddingOutline);
        root.appendChild(box);
        root.appendChild(tagChip);
        root.appendChild(dropLine);
        root.appendChild(dropBox);
        root.appendChild(modeChip);
        hint = document.createElement("div");
        hint.className = "ph-visual-edit-hint";
        hint.hidden = true;
        root.appendChild(hint);
        root.appendChild(bar);
        root.appendChild(fileInput);
        (document.body || document.documentElement).appendChild(root);
        dragBtn.addEventListener("pointerdown", onDragHandleDown);
        dragBtn.addEventListener("dragstart", function (event) {
            event.preventDefault();
        });
        editTextBtn.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (selected) {
                beginTextEditFor(selected, null, null);
            }
        });
        replaceBtn.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            const info = imageTargetOf(selected);
            if (!info) {
                return;
            }
            if (nativeDialog) {
                callEditor("visualEdit.pickImage", info).then(function (result) {
                    if (result && result.needsFileInput) {
                        fileInput.click();
                    } else if (result && result.ok) {
                        reselect(info.tagId);
                    }
                }, function () {});
                return;
            }
            fileInput.click();
        });
        fileInput.addEventListener("change", function () {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = "";
            if (file) {
                sendImageFile(file, imageTargetOf(selected));
            }
        });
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
        bindField(altInput, function () {
            commitAlt(altInput.value);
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
        labelSpan(altLabel).textContent = textOf("altText");
        editTextBtn.textContent = textOf("editText");
        dragBtn.textContent = textOf("drag");
        dragBtn.title = textOf("dragTitle");
        replaceBtn.textContent = textOf("replaceImage");
        modeChip.textContent = textOf("mode");
        if (hint) {
            hint.textContent = textOf("hint");
        }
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
            showHint();
            nativeDialog = !!(state && state.nativeDialog);
            disarmHighlight();
            document.addEventListener("click", onClick, true);
            document.addEventListener("dblclick", onDoubleClick, true);
            document.addEventListener("pointerdown", onPointerDown, true);
            document.addEventListener("pointermove", onPointerMove, true);
            document.addEventListener("pointerup", onPointerUp, true);
            document.addEventListener("keydown", onKeyDown, true);
            document.addEventListener("dragstart", onDragStart, true);
            document.addEventListener("dragover", onFileDragOver, true);
            document.addEventListener("drop", onFileDrop, true);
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
            document.removeEventListener("dragover", onFileDragOver, true);
            document.removeEventListener("drop", onFileDrop, true);
            window.removeEventListener("scroll", reposition, true);
            disarmHighlight(false);
            window.removeEventListener("resize", reposition);
        } else if (turnOn) {
            nativeDialog = !!(state && state.nativeDialog);
            applyStrings();
            disarmHighlight();
        }
    }

    /**
     * The live-preview margin fill is a solid tan band. While Visual Edit is on,
     * keep that fill hidden and stop the highlight host from taking clicks.
     * @param {boolean=} hidden
     */
    function disarmHighlight(hidden) {
        const hideFills = hidden !== false;
        const ld = window._LD;
        if (ld && ld.setBoxModelHighlightHidden) {
            ld.setBoxModelHighlightHidden(hideFills);
        }
        const host = document.querySelector(".__brackets-ld-highlight");
        if (host) {
            host.style.setProperty("pointer-events", "none", "important");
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

    /**
     * @param {DOMRect} rect
     * @param {number} extra top, right, bottom, left added outside the border box
     * @return {{left: number, top: number, width: number, height: number}}
     */
    function outsetRect(rect, top, right, bottom, left) {
        return {
            left: rect.left - left,
            top: rect.top - top,
            width: Math.max(rect.width + left + right, 0),
            height: Math.max(rect.height + top + bottom, 0)
        };
    }

    /**
     * Margin and padding are drawn as 1px outlines. The inside stays empty so
     * the element's own text is never covered.
     * @param {HTMLElement} el
     */
    function placeBoxModel(el) {
        if (!marginBox || !paddingOutline || editing) {
            if (marginBox) {
                marginBox.hidden = true;
                paddingOutline.hidden = true;
            }
            return;
        }
        const rect = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        const mt = parseFloat(cs.marginTop) || 0;
        const mr = parseFloat(cs.marginRight) || 0;
        const mb = parseFloat(cs.marginBottom) || 0;
        const ml = parseFloat(cs.marginLeft) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0;
        const br = parseFloat(cs.borderRightWidth) || 0;
        const bb = parseFloat(cs.borderBottomWidth) || 0;
        const bl = parseFloat(cs.borderLeftWidth) || 0;
        placeRect(marginBox, outsetRect(rect, mt, mr, mb, ml));
        placeRect(paddingOutline, outsetRect(rect, -bt, -br, -bb, -bl));
    }

    /**
     * Put the toolbar above the element. Use the space below only when the
     * toolbar would leave the window, and never let it cover the element.
     * @param {DOMRect} rect
     */
    function placeToolbar(rect) {
        bar.hidden = false;
        const gap = 8;
        const barRect = bar.getBoundingClientRect();
        let top = rect.top - barRect.height - gap;
        if (top < gap) {
            top = rect.bottom + gap;
        }
        const overlaps = top < rect.bottom && (top + barRect.height) > rect.top;
        if (overlaps) {
            const above = rect.top - barRect.height - gap;
            top = above >= gap ? above : rect.bottom + gap;
        }
        if (top + barRect.height > window.innerHeight - gap && rect.top - barRect.height - gap >= gap) {
            top = rect.top - barRect.height - gap;
        }
        let left = Math.max(gap, rect.left);
        if (left + barRect.width > window.innerWidth - gap) {
            left = Math.max(gap, window.innerWidth - barRect.width - gap);
        }
        bar.style.left = left + "px";
        bar.style.top = top + "px";
    }

    function reposition() {
        disarmHighlight();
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
                marginBox.hidden = true;
                paddingOutline.hidden = true;
            }
            return;
        }
        const rect = selected.getBoundingClientRect();
        placeRect(box, rect);
        box.classList.toggle("locked", !selectedEditable);
        placeBoxModel(selected);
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
        placeToolbar(rect);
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
        dragBtn.hidden = structural;
        editTextBtn.hidden = !canEditText(selected);
        imageInfo = imageTargetOf(selected);
        replaceBtn.hidden = !imageInfo;
        altLabel.hidden = !(imageInfo && imageInfo.altTagId);
        if (imageInfo && imageInfo.altTagId) {
            altInput.value = imageInfo.alt || "";
        }
        publishImageTarget();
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

    function showSelection(el, notify, typing) {
        if (!(typing && editing && (editing.parent === el || editing.field === el))) {
            cancelTextEdit(true);
        }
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
                className: classNameOf(el),
                typing: !!typing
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
            marginBox.hidden = true;
            paddingOutline.hidden = true;
        }
        imageInfo = null;
        publishImageTarget();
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
        if (editing && editing.field &&
                (event.target === editing.field || editing.field.contains(event.target))) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const el = elementFromNode(event.target);
        if (!el || el === document.documentElement) {
            clearSelection();
            return;
        }
        hideHint();
        beginEditFromClick(el, event.clientX, event.clientY);
    }

    /**
     * Select the element and, when it is text, put the caret in it.
     * A small pointer slide still counts as a click.
     * @param {HTMLElement} el
     * @param {number} x
     * @param {number} y
     */
    function beginEditFromClick(el, x, y) {
        if (editing) {
            commitTextEdit();
        }
        const startTyping = !!(canEditText(el) && tagIdOf(el));
        showSelection(el, true, startTyping);
        if (startTyping) {
            beginTextEditFor(el, x, y);
        }
    }

    /**
     * The first time Edit is on, tell the person they can click the page.
     */
    function showHint() {
        if (!hint) {
            return;
        }
        try {
            if (window.sessionStorage && sessionStorage.getItem("phVisualEditHint") === "1") {
                hint.hidden = true;
                return;
            }
        } catch (err) {
            // The hint can still be shown for this page.
        }
        hint.textContent = textOf("hint");
        hint.hidden = false;
    }

    function hideHint() {
        if (hint) {
            hint.hidden = true;
        }
        try {
            if (window.sessionStorage) {
                sessionStorage.setItem("phVisualEditHint", "1");
            }
        } catch (err) {
            // Hiding the hint is enough for this page.
        }
    }

    function onDoubleClick(event) {
        if (!enabled || isOurUi(event.target) || editing) {
            return;
        }
        const el = elementFromNode(event.target);
        if (!el || !canEditText(el) || !tagIdOf(el)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        beginTextEditFor(el, event.clientX, event.clientY);
    }

    /**
     * @param {HTMLElement} el
     * @return {boolean}
     */
    function canEditText(el) {
        if (!el || !el.tagName) {
            return false;
        }
        if (VOID_TAGS[el.tagName] || RAW_TAGS[el.tagName]) {
            return false;
        }
        return el.tagName !== "IMG" && el.tagName !== "SOURCE" && el.tagName !== "PICTURE";
    }

    /**
     * The text node to edit. A heading whose only child is text is edited even
     * when the desktop webview cannot resolve a caret from the click point.
     * @param {HTMLElement} el
     * @param {?number} x
     * @param {?number} y
     * @return {?{parent: HTMLElement, textNode: Text}}
     */
    function textTarget(el, x, y) {
        const hit = typeof x === "number" ? textNodeAt(x, y) : null;
        if (hit && el.contains(hit)) {
            const parent = hit.parentElement;
            if (parent && (parent === el || el.contains(parent))) {
                return { parent: parent, textNode: hit };
            }
        }
        if (el.childElementCount === 0) {
            let node = el.firstChild;
            while (node && node.nodeType !== 3) {
                node = node.nextSibling;
            }
            if (!node) {
                node = document.createTextNode("");
                el.appendChild(node);
            }
            return { parent: el, textNode: node };
        }
        const kids = el.childNodes;
        for (let i = 0; i < kids.length; i++) {
            if (kids[i].nodeType === 3 && kids[i].nodeValue.trim()) {
                return { parent: el, textNode: kids[i] };
            }
        }
        return null;
    }

    /**
     * @param {HTMLElement} el
     * @param {?number} x
     * @param {?number} y
     */
    function beginTextEditFor(el, x, y) {
        if (!el || !tagIdOf(el) || !canEditText(el)) {
            return;
        }
        if (editing) {
            return;
        }
        const target = textTarget(el, x, y);
        if (!target) {
            return;
        }
        showSelection(el, true, true);
        beginTextEdit(target.parent, target.textNode, x, y);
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

    /**
     * @param {HTMLElement} field
     */
    function makeEditable(field) {
        field.setAttribute("contenteditable", "true");
        try {
            field.contentEditable = "plaintext-only";
        } catch (err) {
            field.setAttribute("contenteditable", "true");
        }
        if (field.contentEditable !== "plaintext-only") {
            field.setAttribute("contenteditable", "true");
        }
        field.classList.add("ph-visual-edit-editing");
        field.setAttribute("spellcheck", "false");
        field.draggable = false;
    }

    /**
     * @param {HTMLElement} field
     * @param {?number} x
     * @param {?number} y
     */
    function focusCaret(field, x, y) {
        window.focus();
        field.focus();
        const sel = window.getSelection();
        if (!sel) {
            return;
        }
        let range = null;
        if (typeof x === "number" && document.caretRangeFromPoint) {
            range = document.caretRangeFromPoint(x, y);
        }
        if (!range || (range.startContainer !== field && !field.contains(range.startContainer))) {
            range = document.createRange();
            range.selectNodeContents(field);
            range.collapse(false);
        }
        sel.removeAllRanges();
        sel.addRange(range);
    }

    function refocusField() {
        if (!editing || !editing.field) {
            return;
        }
        window.focus();
        editing.field.focus();
    }

    function holdPreviewFocus() {
        refocusField();
        callEditor("visualEdit.focusPreview", {}).then(function () {
            refocusField();
        }, function () {});
        window.setTimeout(refocusField, 30);
    }

    function beginTextEdit(parent, textNode, x, y) {
        const oldText = textNode.nodeValue;
        const occurrence = occurrenceOf(parent, textNode);
        const tagId = tagIdOf(parent);
        let field = parent;
        let wrapped = null;
        if (parent.childNodes.length === 1 && parent.firstChild === textNode) {
            makeEditable(parent);
        } else {
            wrapped = document.createElement("span");
            wrapped.className = "ph-visual-edit-editing";
            makeEditable(wrapped);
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
        focusCaret(field, x, y);
        holdPreviewFocus();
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
        callEditor("visualEdit.focusPreview", { release: true });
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
        session.parent.classList.remove("ph-visual-edit-editing");
    }

    function cancelTextEdit(restore) {
        if (!editing) {
            return;
        }
        const session = editing;
        editing = null;
        cleanupField(session, restore !== false);
        callEditor("visualEdit.focusPreview", { release: true });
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
                event.stopPropagation();
                insertNewline();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                cancelTextEdit(true);
            } else {
                event.stopPropagation();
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

    /**
     * Keep receiving move and up events after the pointer leaves the element.
     * The desktop webview otherwise drops the gesture when the preview iframe
     * is not the focused document.
     * @param {PointerEvent|MouseEvent} event
     */
    function capturePointer(event) {
        const target = document.documentElement;
        if (event.pointerId == null || !target.setPointerCapture) {
            return;
        }
        try {
            target.setPointerCapture(event.pointerId);
        } catch (err) {
            // The pointer may already have been released.
        }
    }

    function onDragHandleDown(event) {
        if (!enabled || event.button !== 0 || !selected || !selectedEditable || isLockedTag(selected) || editing) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        drag = {
            el: selected,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
            fromHandle: true,
            pointerId: event.pointerId
        };
        capturePointer(event);
        window.addEventListener("mousemove", onMouseMove, true);
        window.addEventListener("mouseup", onMouseUp, true);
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
            fromHandle: false,
            pointerId: event.pointerId
        };
        capturePointer(event);
        window.addEventListener("mousemove", onMouseMove, true);
        window.addEventListener("mouseup", onMouseUp, true);
    }

    function onMouseMove(event) {
        if (!drag || drag.sawPointer) {
            return;
        }
        onPointerMove(event);
    }

    function onMouseUp(event) {
        if (!drag || drag.sawPointer) {
            detachMouseDrag();
            return;
        }
        onPointerUp(event);
        detachMouseDrag();
    }

    function detachMouseDrag() {
        window.removeEventListener("mousemove", onMouseMove, true);
        window.removeEventListener("mouseup", onMouseUp, true);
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
        if (event.pointerType) {
            drag.sawPointer = true;
        }
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.active && (dx * dx) + (dy * dy) < 16) {
            return;
        }
        drag.active = true;
        event.preventDefault();
        bar.style.pointerEvents = "none";
        // Force layout so elementFromPoint sees through the toolbar.
        void bar.offsetWidth;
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
        detachMouseDrag();
        if (bar) {
            bar.style.pointerEvents = "";
        }
        hideDrop();
        if (!active || !info) {
            if (el && !isLockedTag(el)) {
                beginEditFromClick(el, event.clientX, event.clientY);
                suppressClick = true;
            }
            return;
        }
        suppressClick = true;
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

    /**
     * @param {string} value
     */
    function commitAlt(value) {
        const info = imageInfo || imageTargetOf(selected);
        if (!info || !info.altTagId || (info.alt || "") === value) {
            return;
        }
        callEditor("visualEdit.setAttr", {
            tagId: info.altTagId,
            name: "alt",
            value: value
        }).then(function (result) {
            if (result && result.ok) {
                reselect(info.tagId);
            }
        }, function () {});
    }

    /**
     * @param {string} srcset
     * @return {string}
     */
    function firstSrcsetUrl(srcset) {
        if (!srcset) {
            return "";
        }
        const part = String(srcset).split(",")[0].trim().split(/\s+/)[0];
        return part || "";
    }

    /**
     * @param {string} value
     * @return {string}
     */
    function extractCssUrl(value) {
        const match = /url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(value || "");
        return match ? match[2] : "";
    }

    /**
     * @param {HTMLElement} el
     * @return {string}
     */
    function declaredBackground(el) {
        const inline = extractCssUrl(el.style && el.style.backgroundImage);
        if (inline) {
            return inline;
        }
        const attr = el.getAttribute("style") || "";
        const fromAttr = extractCssUrl(attr);
        if (fromAttr) {
            return fromAttr;
        }
        const computed = extractCssUrl(window.getComputedStyle(el).backgroundImage);
        if (!computed) {
            return "";
        }
        try {
            const parsed = new URL(computed, window.location.href);
            if (parsed.origin === window.location.origin) {
                return parsed.pathname;
            }
        } catch (err) {
            return computed;
        }
        return computed;
    }

    /**
     * @param {HTMLElement} el
     * @return {?{tagId: string, altTagId: string, kind: string, currentUrl: string, alt: string, id: string}}
     */
    function imageTargetOf(el) {
        if (!el || !tagIdOf(el)) {
            return null;
        }
        if (el.tagName === "IMG") {
            const picture = el.parentElement && el.parentElement.tagName === "PICTURE" ? el.parentElement : null;
            const pictureId = picture ? tagIdOf(picture) : "";
            return {
                tagId: pictureId || tagIdOf(el),
                altTagId: tagIdOf(el),
                kind: pictureId ? "picture" : "img",
                currentUrl: el.getAttribute("src") || "",
                alt: el.getAttribute("alt") || "",
                id: (picture || el).id || ""
            };
        }
        if (el.tagName === "PICTURE" ||
                (el.tagName === "SOURCE" && el.parentElement && el.parentElement.tagName === "PICTURE")) {
            const picture = el.tagName === "PICTURE" ? el : el.parentElement;
            if (!tagIdOf(picture)) {
                return null;
            }
            const img = picture.querySelector("img");
            const source = picture.querySelector("source");
            return {
                tagId: tagIdOf(picture),
                altTagId: img ? tagIdOf(img) : "",
                kind: "picture",
                currentUrl: (img && img.getAttribute("src")) ||
                    firstSrcsetUrl(source && source.getAttribute("srcset")) || "",
                alt: img ? (img.getAttribute("alt") || "") : "",
                id: picture.id || ""
            };
        }
        const background = declaredBackground(el);
        if (!background) {
            return null;
        }
        return {
            tagId: tagIdOf(el),
            altTagId: "",
            kind: "background",
            currentUrl: background,
            alt: "",
            id: el.id || ""
        };
    }

    function publishImageTarget() {
        const info = selected && selectedEditable ? imageTargetOf(selected) : null;
        imageInfo = info;
        callEditor("visualEdit.imageTarget", info || { clear: true });
    }

    /**
     * @param {File} file
     * @param {?object} info
     */
    function sendImageFile(file, info) {
        if (!file || !info || !info.tagId) {
            return;
        }
        const reader = new FileReader();
        reader.onload = function () {
            const result = String(reader.result || "");
            const comma = result.indexOf(",");
            callEditor("visualEdit.imageBytes", {
                tagId: info.tagId,
                altTagId: info.altTagId,
                kind: info.kind,
                currentUrl: info.currentUrl,
                id: info.id || "",
                name: file.name,
                base64: comma >= 0 ? result.slice(comma + 1) : result
            }).then(function (response) {
                if (response && response.ok) {
                    reselect(info.tagId);
                }
            }, function () {});
        };
        reader.readAsDataURL(file);
    }

    /**
     * @param {File} file
     * @return {boolean}
     */
    function isImageFile(file) {
        if (!file) {
            return false;
        }
        if (file.type && file.type.indexOf("image/") === 0) {
            return true;
        }
        return /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(file.name || "");
    }

    function onFileDragOver(event) {
        if (!enabled || !event.dataTransfer) {
            return;
        }
        const types = event.dataTransfer.types;
        const hasFile = types && (typeof types.includes === "function"
            ? types.includes("Files")
            : Array.prototype.indexOf.call(types, "Files") !== -1);
        if (!hasFile) {
            return;
        }
        event.preventDefault();
    }

    function onFileDrop(event) {
        if (!enabled || !event.dataTransfer || !event.dataTransfer.files || !event.dataTransfer.files.length) {
            return;
        }
        const file = event.dataTransfer.files[0];
        if (!isImageFile(file)) {
            return;
        }
        let info = selected ? imageTargetOf(selected) : null;
        if (!info) {
            const el = elementFromNode(event.target);
            info = el ? imageTargetOf(el) : null;
            if (info && el) {
                showSelection(el, true);
            }
        }
        if (!info) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        sendImageFile(file, info);
    }

    /**
     * A key that was typed into the code editor while the preview text is open.
     * @param {{key: string}=} info
     */
    function applyForwardedKey(info) {
        if (!editing || !editing.field || !info || !info.key) {
            return;
        }
        const field = editing.field;
        if (info.key === "Enter") {
            commitTextEdit();
            return;
        }
        if (info.key === "Escape") {
            cancelTextEdit(true);
            return;
        }
        if (info.key === "Backspace") {
            const current = field.textContent || "";
            field.textContent = current.slice(0, Math.max(0, current.length - 1));
            return;
        }
        if (info.key.length !== 1) {
            return;
        }
        field.textContent = (field.textContent || "") + info.key;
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
        PhoenixComm.registerLpFn("visualEdit.imageReplaced", function (result) {
            if (result && result.tagId) {
                reselect(result.tagId);
            }
        });
        PhoenixComm.registerLpFn("visualEdit.key", function (info) {
            applyForwardedKey(info);
        });
        PhoenixComm.execPhoenixFn("visualEdit.getState", {}).then(function (state) {
            applyState(state || {});
        }, function () {});
    }

    global.__phVisualEdit = {
        applyState: applyState
    };
}(window));
