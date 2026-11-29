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
 * First-launch and later settings screen for the page assistant.
 */
define(function (require, exports, module) {


    const Strings = brackets.getModule("strings");
    const Providers = require("./VisualEditProviders");
    const Session = require("./VisualEditSession");

    const OTHER = "__other__";
    let backdrop = null;
    let details = null;
    let statusNode = null;
    let currentId = "openai";
    let loadedProvider = "";
    let existingKey = "";
    let allowEscapeSkip = false;
    let endpointInput = null;
    let modelSelect = null;
    let modelCustom = null;
    let keyInput = null;
    let testedOk = false;

    /**
     * @param {string} tag
     * @param {string=} className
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
     * @param {string} id
     * @return {string}
     */
    function providerLabel(id) {
        const map = {
            openai: Strings.VISUAL_EDIT_AI_OPENAI,
            anthropic: Strings.VISUAL_EDIT_AI_ANTHROPIC,
            xai: Strings.VISUAL_EDIT_AI_XAI,
            gemini: Strings.VISUAL_EDIT_AI_GEMINI,
            ollama: Strings.VISUAL_EDIT_AI_OLLAMA,
            lmstudio: Strings.VISUAL_EDIT_AI_LMSTUDIO,
            custom: Strings.VISUAL_EDIT_AI_CUSTOM,
            none: Strings.VISUAL_EDIT_AI_NONE
        };
        return map[id] || id;
    }

    /**
     * @param {string} code
     * @return {string}
     */
    function errorText(code) {
        if (code === "need-key") {
            return Strings.VISUAL_EDIT_AI_NEED_KEY;
        }
        if (code === "need-endpoint") {
            return Strings.VISUAL_EDIT_AI_NEED_ENDPOINT;
        }
        if (code === "need-model") {
            return Strings.VISUAL_EDIT_AI_NEED_MODEL;
        }
        return Strings.VISUAL_EDIT_AI_TEST_FAIL;
    }

    function setStatus(message, ok) {
        statusNode.textContent = message || "";
        statusNode.classList.toggle("is-ok", !!ok);
        statusNode.classList.toggle("is-error", !!message && !ok);
    }

    /**
     * @param {Array.<string>} models
     * @param {string} selected
     */
    function fillModels(models, selected) {
        modelSelect.innerHTML = "";
        const seen = {};
        models.forEach(function (id) {
            if (!id || seen[id]) {
                return;
            }
            seen[id] = true;
            const option = el("option", "", id);
            option.value = id;
            modelSelect.appendChild(option);
        });
        const other = el("option", "", Strings.VISUAL_EDIT_AI_MODEL_OTHER);
        other.value = OTHER;
        modelSelect.appendChild(other);
        if (selected && seen[selected]) {
            modelSelect.value = selected;
            modelCustom.classList.add("forced-hidden");
        } else if (selected) {
            modelSelect.value = OTHER;
            modelCustom.value = selected;
            modelCustom.classList.remove("forced-hidden");
        } else if (models.length) {
            modelSelect.value = models[0];
            modelCustom.classList.add("forced-hidden");
        } else {
            modelSelect.value = OTHER;
            modelCustom.classList.remove("forced-hidden");
        }
    }

    function draftFromForm() {
        const provider = Providers.getProvider(currentId);
        let model = "";
        if (modelSelect) {
            model = modelSelect.value === OTHER ? modelCustom.value.trim() : modelSelect.value;
        }
        const typedKey = keyInput ? keyInput.value : "";
        return {
            provider: currentId,
            endpoint: endpointInput ? endpointInput.value.trim() : (provider ? provider.endpoint : ""),
            model: model,
            apiKey: typedKey || (currentId === loadedProvider ? existingKey : "") || ""
        };
    }

    function showDetails() {
        const provider = Providers.getProvider(currentId);
        details.innerHTML = "";
        endpointInput = null;
        modelSelect = null;
        modelCustom = null;
        keyInput = null;
        testedOk = false;
        if (!provider || provider.id === "none") {
            details.appendChild(el("p", "visual-edit-setup-note", Strings.VISUAL_EDIT_AI_NONE_HELP));
            return;
        }
        if (provider.needsEndpoint) {
            endpointInput = textField(Strings.VISUAL_EDIT_AI_ENDPOINT, provider.endpoint || "");
        }
        modelSelect = document.createElement("select");
        modelSelect.className = "visual-edit-setup-select";
        modelCustom = document.createElement("input");
        modelCustom.type = "text";
        modelCustom.className = "visual-edit-setup-input forced-hidden";
        modelCustom.spellcheck = false;
        modelCustom.placeholder = Strings.VISUAL_EDIT_AI_MODEL;
        fillModels(provider.models, provider.defaultModel);
        if (!provider.models.length) {
            modelSelect.classList.add("forced-hidden");
        }
        const modelLabel = el("label", "visual-edit-ai-field");
        modelLabel.appendChild(el("span", "", Strings.VISUAL_EDIT_AI_MODEL));
        modelLabel.appendChild(modelSelect);
        modelLabel.appendChild(modelCustom);
        details.appendChild(modelLabel);
        modelSelect.addEventListener("change", function () {
            testedOk = false;
            const custom = modelSelect.value === OTHER;
            modelCustom.classList.toggle("forced-hidden", !custom);
            if (custom) {
                modelCustom.focus();
            }
        });
        if (provider.needsEndpoint) {
            const loadButton = el("button", "visual-edit-setup-test", Strings.VISUAL_EDIT_AI_LOAD_MODELS);
            loadButton.type = "button";
            loadButton.addEventListener("click", test);
            details.appendChild(loadButton);
        }
        if (provider.needsKey || provider.id === "custom") {
            keyInput = textField(Strings.VISUAL_EDIT_AI_KEY, "");
            keyInput.type = "password";
            keyInput.autocomplete = "off";
            if (existingKey) {
                keyInput.placeholder = Strings.VISUAL_EDIT_AI_KEY_SAVED;
            }
        }
        [endpointInput, modelCustom, keyInput].forEach(function (input) {
            if (!input) {
                return;
            }
            input.addEventListener("input", function () {
                testedOk = false;
            });
        });
    }

    /**
     * @param {string} labelText
     * @param {string} value
     * @return {HTMLInputElement}
     */
    function textField(labelText, value) {
        const label = el("label", "visual-edit-ai-field");
        label.appendChild(el("span", "", labelText));
        const input = document.createElement("input");
        input.type = "text";
        input.className = "visual-edit-setup-input";
        input.value = value || "";
        input.spellcheck = false;
        input.autocomplete = "off";
        label.appendChild(input);
        details.appendChild(label);
        return input;
    }

    function selectProvider(id) {
        currentId = id;
        const buttons = backdrop.querySelectorAll(".visual-edit-setup-choice");
        for (let i = 0; i < buttons.length; i++) {
            buttons[i].classList.toggle("is-selected", buttons[i].getAttribute("data-provider") === id);
        }
        showDetails();
        setStatus("", false);
    }

    function test() {
        const draft = draftFromForm();
        setStatus(Strings.VISUAL_EDIT_AI_TESTING, false);
        Session.testConnection(draft).then(function (result) {
            testedOk = !!(result && result.ok);
            if (!testedOk) {
                setStatus(errorText(result && result.error), false);
                return;
            }
            if (result.models && result.models.length && modelSelect) {
                const current = draft.model;
                fillModels(result.models, current);
            }
            setStatus(Strings.VISUAL_EDIT_AI_TEST_OK, true);
        }).catch(function () {
            testedOk = false;
            setStatus(Strings.VISUAL_EDIT_AI_TEST_FAIL, false);
        });
    }

    function save() {
        const draft = draftFromForm();
        if (draft.provider !== "none" && !testedOk) {
            setStatus(Strings.VISUAL_EDIT_AI_TEST_FIRST, false);
            return;
        }
        const resolved = Providers.resolveChoice(draft);
        if (resolved.error) {
            setStatus(errorText(resolved.error), false);
            return;
        }
        Session.writeSettings(draft).then(function () {
            close();
        }).catch(function () {
            setStatus(Strings.VISUAL_EDIT_AI_TEST_FAIL, false);
        });
    }

    function skip() {
        Session.writeSettings({
            provider: "none",
            endpoint: "",
            model: "",
            apiKey: ""
        }).then(function () {
            close();
        });
    }

    function close() {
        if (backdrop && backdrop.parentNode) {
            backdrop.parentNode.removeChild(backdrop);
        }
        backdrop = null;
    }

    /**
     * @param {{provider: string, endpoint: string, model: string, apiKey: string}} settings
     */
    function render(settings, firstLaunch) {
        close();
        allowEscapeSkip = !!firstLaunch;
        existingKey = settings.apiKey || "";
        loadedProvider = settings.provider || "";
        currentId = settings.provider && Providers.getProvider(settings.provider) ?
            settings.provider : "openai";
        backdrop = el("div", "visual-edit-setup-backdrop");
        const dialog = el("div", "visual-edit-setup");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.appendChild(el("h2", "visual-edit-setup-title", Strings.VISUAL_EDIT_AI_SETUP_TITLE));
        dialog.appendChild(el("p", "visual-edit-setup-note", Strings.VISUAL_EDIT_AI_SETUP_INTRO));
        const choices = el("div", "visual-edit-setup-choices");
        Providers.listProviders().forEach(function (provider) {
            const button = el("button", "visual-edit-setup-choice", providerLabel(provider.id));
            button.type = "button";
            button.setAttribute("data-provider", provider.id);
            button.addEventListener("click", function () {
                selectProvider(provider.id);
            });
            choices.appendChild(button);
        });
        dialog.appendChild(choices);
        details = el("div", "visual-edit-setup-details");
        dialog.appendChild(details);
        statusNode = el("p", "visual-edit-setup-status");
        dialog.appendChild(statusNode);
        const actions = el("div", "visual-edit-setup-actions");
        const testButton = el("button", "visual-edit-setup-test", Strings.VISUAL_EDIT_AI_TEST);
        const saveButton = el("button", "visual-edit-setup-save", Strings.VISUAL_EDIT_AI_SAVE);
        const skipButton = el("button", "visual-edit-setup-skip", Strings.VISUAL_EDIT_AI_SKIP);
        testButton.type = "button";
        saveButton.type = "button";
        skipButton.type = "button";
        testButton.addEventListener("click", test);
        saveButton.addEventListener("click", save);
        skipButton.addEventListener("click", skip);
        actions.appendChild(testButton);
        actions.appendChild(saveButton);
        actions.appendChild(skipButton);
        dialog.appendChild(actions);
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);
        selectProvider(currentId);
        if (settings.endpoint && endpointInput) {
            endpointInput.value = settings.endpoint;
        }
        if (settings.model && modelSelect) {
            fillModels(Providers.getProvider(currentId).models, settings.model);
        }
        backdrop.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                event.preventDefault();
                if (allowEscapeSkip) {
                    skip();
                } else {
                    close();
                }
            }
        });
    }

    /**
     * @return {Promise<void>}
     */
    function open(firstLaunch) {
        return Session.readSettings().then(function (settings) {
            render(settings, !!firstLaunch);
        });
    }

    function maybeShow() {
        if (!Session.needsSetup()) {
            return;
        }
        open(true);
    }

    exports.open = open;
    exports.maybeShow = maybeShow;
});
