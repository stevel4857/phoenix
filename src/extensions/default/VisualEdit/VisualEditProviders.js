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
 * Provider choices for the page assistant. This module does not store keys.
 */
define(function (require, exports, module) {


    const Assistant = require("./VisualEditAssistant");

    const PROVIDERS = {
        openai: {
            id: "openai",
            endpoint: "https://api.openai.com/v1",
            kind: "openai",
            needsKey: true,
            needsEndpoint: false,
            keyOptional: false,
            defaultModel: "gpt-4o-mini",
            models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"]
        },
        anthropic: {
            id: "anthropic",
            endpoint: "https://api.anthropic.com/v1",
            kind: "anthropic",
            needsKey: true,
            needsEndpoint: false,
            keyOptional: false,
            defaultModel: "claude-sonnet-4-5",
            models: ["claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-1"]
        },
        xai: {
            id: "xai",
            endpoint: "https://api.x.ai/v1",
            kind: "openai",
            needsKey: true,
            needsEndpoint: false,
            keyOptional: false,
            defaultModel: "grok-3",
            models: ["grok-3", "grok-3-mini", "grok-2"]
        },
        gemini: {
            id: "gemini",
            endpoint: "https://generativelanguage.googleapis.com/v1beta/openai",
            kind: "openai",
            needsKey: true,
            needsEndpoint: false,
            keyOptional: false,
            defaultModel: "gemini-2.5-flash",
            models: ["gemini-2.5-flash", "gemini-2.5-pro"]
        },
        ollama: {
            id: "ollama",
            endpoint: "http://localhost:11434/v1",
            kind: "openai",
            needsKey: false,
            needsEndpoint: true,
            keyOptional: true,
            defaultModel: "",
            models: []
        },
        lmstudio: {
            id: "lmstudio",
            endpoint: "http://localhost:1234/v1",
            kind: "openai",
            needsKey: false,
            needsEndpoint: true,
            keyOptional: true,
            defaultModel: "",
            models: []
        },
        custom: {
            id: "custom",
            endpoint: "",
            kind: "openai",
            needsKey: false,
            needsEndpoint: true,
            keyOptional: true,
            defaultModel: "",
            models: []
        },
        none: {
            id: "none",
            endpoint: "",
            kind: "none",
            needsKey: false,
            needsEndpoint: false,
            keyOptional: true,
            defaultModel: "",
            models: []
        }
    };

    const ORDER = ["openai", "anthropic", "xai", "gemini", "ollama", "lmstudio", "custom", "none"];

    /**
     * @param {string} id
     * @return {?Object}
     */
    function getProvider(id) {
        return PROVIDERS[id] || null;
    }

    /**
     * @return {Array.<Object>}
     */
    function listProviders() {
        return ORDER.map(function (id) {
            return PROVIDERS[id];
        });
    }

    /**
     * @param {{provider: string, endpoint: string, model: string}} choice
     * @return {{provider: string, endpoint: string, model: string, kind: string,
     *   needsKey: boolean, keyOptional: boolean}|{error: string}}
     */
    function resolveChoice(choice) {
        const provider = getProvider(choice && choice.provider);
        if (!provider) {
            return { error: "bad-provider" };
        }
        if (provider.id === "none") {
            return {
                provider: "none",
                endpoint: "",
                model: "",
                kind: "none",
                needsKey: false,
                keyOptional: true
            };
        }
        const endpoint = String((provider.needsEndpoint ? choice.endpoint : provider.endpoint) || "")
            .trim()
            .replace(/\/+$/, "");
        if (provider.needsEndpoint && !/^https?:\/\//i.test(endpoint)) {
            return { error: "need-endpoint" };
        }
        const model = String(choice.model || provider.defaultModel || "").trim();
        if (!model) {
            return { error: "need-model" };
        }
        return {
            provider: provider.id,
            endpoint: endpoint,
            model: model,
            kind: provider.kind,
            needsKey: provider.needsKey,
            keyOptional: provider.keyOptional
        };
    }

    /**
     * Endpoint and kind for a connection test. A model name is not required yet.
     * @param {{provider: string, endpoint: string, model: string}} choice
     * @return {Object}
     */
    function connectionTarget(choice) {
        const provider = getProvider(choice && choice.provider);
        if (!provider) {
            return { error: "bad-provider" };
        }
        if (provider.id === "none") {
            return { provider: "none", endpoint: "", kind: "none", needsKey: false, model: "" };
        }
        const endpoint = String((provider.needsEndpoint ? choice.endpoint : provider.endpoint) || "")
            .trim()
            .replace(/\/+$/, "");
        if (provider.needsEndpoint && !/^https?:\/\//i.test(endpoint)) {
            return { error: "need-endpoint" };
        }
        return {
            provider: provider.id,
            endpoint: endpoint,
            kind: provider.kind,
            needsKey: provider.needsKey,
            model: String(choice.model || provider.defaultModel || "").trim()
        };
    }

    /**
     * @param {string} endpoint
     * @return {string}
     */
    function modelsUrl(endpoint) {
        let base = String(endpoint || "").trim().replace(/\/+$/, "");
        base = base.replace(/\/chat\/completions$/i, "").replace(/\/models$/i, "");
        return base + "/models";
    }

    /**
     * @param {Object} resolved
     * @param {string} apiKey
     * @return {{url: string, method: string, headers: Object.<string, string>}}
     */
    function buildProbe(resolved, apiKey) {
        const headers = {};
        if (resolved.kind === "anthropic") {
            headers["x-api-key"] = apiKey || "";
            headers["anthropic-version"] = "2023-06-01";
            return { url: modelsUrl(resolved.endpoint), method: "GET", headers: headers };
        }
        if (apiKey) {
            headers.authorization = "Bearer " + apiKey;
        }
        return { url: modelsUrl(resolved.endpoint), method: "GET", headers: headers };
    }

    /**
     * @param {Object} resolved
     * @param {string} apiKey
     * @param {Array.<{role: string, content: string}>} messages
     * @return {{url: string, method: string, headers: Object.<string, string>, body: Object}}
     */
    function buildChat(resolved, apiKey, messages) {
        if (resolved.kind === "anthropic") {
            const system = [];
            const chat = [];
            (messages || []).forEach(function (message) {
                if (message.role === "system") {
                    system.push(message.content);
                } else {
                    chat.push({ role: message.role, content: message.content });
                }
            });
            return {
                url: resolved.endpoint.replace(/\/+$/, "") + "/messages",
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-api-key": apiKey || "",
                    "anthropic-version": "2023-06-01"
                },
                body: {
                    model: resolved.model,
                    max_tokens: 4096,
                    system: system.join("\n"),
                    messages: chat
                }
            };
        }
        const headers = { "content-type": "application/json" };
        if (apiKey) {
            headers.authorization = "Bearer " + apiKey;
        }
        return {
            url: Assistant.completionsUrl(resolved.endpoint),
            method: "POST",
            headers: headers,
            body: {
                model: resolved.model,
                messages: messages,
                temperature: 0.2
            }
        };
    }

    /**
     * @param {string} body
     * @return {Array.<string>}
     */
    function modelIds(body) {
        let data;
        try {
            data = JSON.parse(body);
        } catch (err) {
            return [];
        }
        const list = (data && (data.data || data.models)) || [];
        if (!Array.isArray(list)) {
            return [];
        }
        const ids = [];
        list.forEach(function (item) {
            if (!item) {
                return;
            }
            const id = typeof item === "string" ? item : (item.id || item.name);
            if (id && ids.indexOf(id) === -1) {
                ids.push(id);
            }
        });
        return ids;
    }

    exports.getProvider = getProvider;
    exports.listProviders = listProviders;
    exports.resolveChoice = resolveChoice;
    exports.connectionTarget = connectionTarget;
    exports.modelsUrl = modelsUrl;
    exports.buildProbe = buildProbe;
    exports.buildChat = buildChat;
    exports.modelIds = modelIds;
});
