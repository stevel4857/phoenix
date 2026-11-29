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
 * Plain-language assistant beside Live Preview.
 */
define(function (require, exports, module) {


    const Strings = brackets.getModule("strings");
    const Session = require("./VisualEditSession");

    let panel = null;
    let requestBox = null;
    let scopeBox = null;
    let logBox = null;
    let sendButton = null;
    let settingsBox = null;
    let endpointInput = null;
    let modelInput = null;
    let keyInput = null;
    let busy = false;

    /**
     * @param {string} tag
     * @param {string} className
     * @param {string=} text
     * @return {HTMLElement}
     */
    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text) {
            node.textContent = text;
        }
        return node;
    }

    /**
     * @param {string} message
     * @param {boolean} isError
     */
    function log(message, isError) {
        const line = el("div", isError ? "visual-edit-ai-line is-error" : "visual-edit-ai-line", message);
        logBox.appendChild(line);
        logBox.scrollTop = logBox.scrollHeight;
    }

    /**
     * @param {string} code
     * @return {string}
     */
    function errorText(code) {
        const map = {
            "need-key": Strings.VISUAL_EDIT_AI_NEED_KEY,
            "no-preview": Strings.VISUAL_EDIT_AI_NEED_PREVIEW,
            "no-selection": Strings.VISUAL_EDIT_AI_NEED_SELECTION,
            "no-json": Strings.VISUAL_EDIT_AI_BAD_REPLY,
            "bad-json": Strings.VISUAL_EDIT_AI_BAD_REPLY,
            "bad-shape": Strings.VISUAL_EDIT_AI_BAD_REPLY,
            "bad-path": Strings.VISUAL_EDIT_AI_BAD_EDIT,
            "not-found": Strings.VISUAL_EDIT_AI_BAD_EDIT,
            "not-unique": Strings.VISUAL_EDIT_AI_BAD_EDIT,
            "upstream": Strings.VISUAL_EDIT_AI_UPSTREAM,
            "too-many": Strings.VISUAL_EDIT_AI_BAD_EDIT,
            "too-large": Strings.VISUAL_EDIT_AI_BAD_EDIT,
            "empty-search": Strings.VISUAL_EDIT_AI_BAD_EDIT
        };
        return map[code] || Strings.VISUAL_EDIT_AI_UPSTREAM;
    }

    function saveSettings() {
        Session.writeSettings({
            endpoint: endpointInput.value.trim(),
            model: modelInput.value.trim(),
            apiKey: keyInput.value
        });
    }

    function loadSettings() {
        const settings = Session.readSettings();
        endpointInput.value = settings.endpoint;
        modelInput.value = settings.model;
        keyInput.value = settings.apiKey;
    }

    function send() {
        const request = requestBox.value.trim();
        if (!request || busy) {
            return;
        }
        saveSettings();
        busy = true;
        sendButton.disabled = true;
        log(Strings.VISUAL_EDIT_AI_WORKING, false);
        Session.ask(request, scopeBox.checked).then(function (result) {
            if (!result || !result.ok) {
                log(errorText(result && result.error), true);
                return;
            }
            log(result.summary || Strings.VISUAL_EDIT_AI_DONE, false);
            requestBox.value = "";
        }).catch(function () {
            log(Strings.VISUAL_EDIT_AI_UPSTREAM, true);
        }).then(function () {
            busy = false;
            sendButton.disabled = false;
        });
    }

    function buildPanel() {
        panel = el("aside", "visual-edit-assistant forced-hidden");
        panel.id = "visual-edit-assistant";
        const head = el("div", "visual-edit-ai-head", Strings.VISUAL_EDIT_AI_TITLE);
        logBox = el("div", "visual-edit-ai-log");
        const scopeLabel = el("label", "visual-edit-ai-scope");
        scopeBox = document.createElement("input");
        scopeBox.type = "checkbox";
        scopeBox.checked = true;
        scopeLabel.appendChild(scopeBox);
        scopeLabel.appendChild(document.createTextNode(Strings.VISUAL_EDIT_AI_SCOPE));
        requestBox = document.createElement("textarea");
        requestBox.className = "visual-edit-ai-request";
        requestBox.placeholder = Strings.VISUAL_EDIT_AI_PLACEHOLDER;
        requestBox.rows = 4;
        const actions = el("div", "visual-edit-ai-actions");
        sendButton = el("button", "visual-edit-ai-send", Strings.VISUAL_EDIT_AI_SEND);
        sendButton.type = "button";
        const settingsButton = el("button", "visual-edit-ai-settings-btn", Strings.VISUAL_EDIT_AI_SETTINGS);
        settingsButton.type = "button";
        actions.appendChild(sendButton);
        actions.appendChild(settingsButton);
        settingsBox = el("div", "visual-edit-ai-settings");
        settingsBox.hidden = true;
        endpointInput = field(Strings.VISUAL_EDIT_AI_ENDPOINT, "text");
        modelInput = field(Strings.VISUAL_EDIT_AI_MODEL, "text");
        keyInput = field(Strings.VISUAL_EDIT_AI_KEY, "password");
        const hint = el("p", "visual-edit-ai-hint", Strings.VISUAL_EDIT_AI_KEY_HINT);
        settingsBox.appendChild(endpointInput.label);
        settingsBox.appendChild(modelInput.label);
        settingsBox.appendChild(keyInput.label);
        settingsBox.appendChild(hint);
        endpointInput = endpointInput.input;
        modelInput = modelInput.input;
        keyInput = keyInput.input;
        panel.appendChild(head);
        panel.appendChild(logBox);
        panel.appendChild(scopeLabel);
        panel.appendChild(requestBox);
        panel.appendChild(actions);
        panel.appendChild(settingsBox);
        sendButton.addEventListener("click", send);
        settingsButton.addEventListener("click", function () {
            settingsBox.hidden = !settingsBox.hidden;
        });
        requestBox.addEventListener("keydown", function (event) {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                send();
            }
        });
        [endpointInput, modelInput, keyInput].forEach(function (input) {
            input.addEventListener("change", saveSettings);
        });
        loadSettings();
        log(Strings.VISUAL_EDIT_AI_INTRO, false);
    }

    /**
     * @param {string} labelText
     * @param {string} type
     * @return {{label: HTMLElement, input: HTMLInputElement}}
     */
    function field(labelText, type) {
        const label = el("label", "visual-edit-ai-field");
        label.appendChild(el("span", "", labelText));
        const input = document.createElement("input");
        input.type = type;
        input.autocomplete = "off";
        input.spellcheck = false;
        label.appendChild(input);
        return { label: label, input: input };
    }

    function ensurePanel() {
        const frame = document.querySelector("#panel-live-preview .frame-container");
        if (!frame) {
            return;
        }
        if (!panel) {
            buildPanel();
        }
        if (panel.parentNode !== frame) {
            frame.appendChild(panel);
        }
    }

    /**
     * @param {boolean=} force
     */
    function setOpen(force) {
        ensurePanel();
        if (!panel) {
            return;
        }
        const open = typeof force === "boolean" ? force : panel.classList.contains("forced-hidden");
        panel.classList.toggle("forced-hidden", !open);
        const button = document.getElementById("visualEditAssistantButton");
        if (button) {
            button.classList.toggle("selected", open);
            button.setAttribute("aria-pressed", open ? "true" : "false");
        }
        if (open) {
            Session.publishContext();
            requestBox.focus();
        }
    }

    function toggle() {
        setOpen();
    }

    function ensureButton() {
        ensurePanel();
        if (document.getElementById("visualEditAssistantButton")) {
            return;
        }
        const toolbar = document.querySelector("#live-preview-plugin-toolbar .lp-toolbar-left");
        const anchor = document.getElementById("visualEditToggleButton");
        if (!toolbar || !anchor) {
            return;
        }
        const button = document.createElement("button");
        button.id = "visualEditAssistantButton";
        button.type = "button";
        button.className = "btn-alt-quiet toolbar-button";
        button.title = Strings.VISUAL_EDIT_AI_TOGGLE_TITLE;
        button.setAttribute("aria-pressed", "false");
        const icon = document.createElement("i");
        icon.className = "fa-solid fa-comment-dots visual-edit-icon";
        icon.setAttribute("aria-hidden", "true");
        button.appendChild(icon);
        button.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            toggle();
        });
        anchor.insertAdjacentElement("afterend", button);
    }

    exports.ensureButton = ensureButton;
    exports.toggle = toggle;
});
