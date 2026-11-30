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
 * Collects the live HTML page, asks the configured model, and writes the
 * returned edits through the editor documents so Live Preview and undo work.
 */
define(function (require, exports, module) {


    const DocumentManager = brackets.getModule("document/DocumentManager");
    const HTMLInstrumentation = brackets.getModule("LiveDevelopment/MultiBrowserImpl/language/HTMLInstrumentation");
    const LiveDevMultiBrowser = brackets.getModule("LiveDevelopment/LiveDevMultiBrowser");
    const PreferencesManager = brackets.getModule("preferences/PreferencesManager");
    const ProjectManager = brackets.getModule("project/ProjectManager");
    const Assistant = require("./VisualEditAssistant");
    const Providers = require("./VisualEditProviders");
    const Secrets = require("./VisualEditSecrets");
    const VisualEditSource = require("./VisualEditSource");

    const USER = { location: { scope: "user" } };
    const EDIT_ORIGIN = "visualEdit";
    let prefs = null;

    /**
     * Read extension preferences on first use. Doing this while the module is
     * still loading can run before PreferencesManager has finished exporting.
     * @return {Object}
     */
    function extensionPrefs() {
        if (!prefs) {
            prefs = PreferencesManager.getExtensionPrefs("visualEdit");
            prefs.definePreference("provider", "string", "");
            prefs.definePreference("apiEndpoint", "string", "");
            prefs.definePreference("model", "string", "");
            prefs.definePreference("apiKey", "string", "");
            prefs.definePreference("setupComplete", "boolean", false);
        }
        return prefs;
    }

    let selection = null;
    let publishing = false;
    let publishAgain = false;
    const heldPaths = {};

    /**
     * @param {?Object} info
     */
    function noteSelection(info) {
        selection = info ? {
            tagId: info.tagId || "",
            tag: (info.tagName || info.tag || "").toLowerCase(),
            id: info.id || "",
            className: info.className || ""
        } : null;
        publishContext();
    }

    /**
     * @return {?{tagId: string, tag: string, id: string, className: string, source: string}}
     */
    function selectionSnapshot() {
        if (!selection) {
            return null;
        }
        const live = liveContext();
        if (!live || !selection.tagId) {
            return selection;
        }
        const located = locate(live, selection.tagId);
        return {
            tagId: selection.tagId,
            tag: selection.tag,
            id: selection.id,
            className: selection.className,
            source: located ? located.source : ""
        };
    }

    /**
     * @return {?Object}
     */
    function liveContext() {
        const liveDoc = LiveDevMultiBrowser.getCurrentLiveDoc();
        if (!liveDoc || !liveDoc.doc || !liveDoc.editor) {
            return null;
        }
        return liveDoc;
    }

    /**
     * @param {Object} live
     * @param {string|number} tagId
     * @return {?{source: string}}
     */
    function locate(live, tagId) {
        const id = parseInt(tagId, 10);
        if (!isFinite(id)) {
            return null;
        }
        let range = HTMLInstrumentation.getPositionFromTagId(live.editor, id);
        if (!range || !range.from) {
            HTMLInstrumentation.scanDocument(live.doc);
            HTMLInstrumentation._markText(live.editor);
            range = HTMLInstrumentation.getPositionFromTagId(live.editor, id);
        }
        if (!range || !range.from || !range.to) {
            return null;
        }
        return { source: live.doc.getRange(range.from, range.to) };
    }

    /**
     * @param {string} html
     * @param {string} parentPath
     * @return {Array.<string>}
     */
    function stylesheetPaths(html, parentPath) {
        const found = [];
        const tags = String(html).match(/<link\b[^>]*>/gi) || [];
        tags.forEach(function (tag) {
            const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
            if (!hrefMatch) {
                return;
            }
            const href = hrefMatch[1];
            if (/^(https?:)?\/\//i.test(href) || href.indexOf("data:") === 0) {
                return;
            }
            const clean = href.split("?")[0].split("#")[0].replace(/^\.\//, "");
            if (!/\.css$/i.test(clean) || clean.indexOf("..") !== -1) {
                return;
            }
            const dir = parentPath.charAt(parentPath.length - 1) === "/" ? parentPath : parentPath + "/";
            found.push(dir + clean);
        });
        return found;
    }

    /**
     * @param {string} fullPath
     * @return {string}
     */
    function relativePath(fullPath) {
        return ProjectManager.makeProjectRelativeIfPossible(fullPath).replace(/\\/g, "/");
    }

    /**
     * @param {string} fullPath
     * @return {Promise<string>}
     */
    function readDocument(fullPath) {
        return new Promise(function (resolve) {
            DocumentManager.getDocumentForPath(fullPath).done(function (doc) {
                const text = doc.getText();
                doc.releaseRef();
                resolve(text);
            }).fail(function () {
                resolve("");
            });
        });
    }

    /**
     * Files and selection the model and the local API are allowed to see.
     * The API key is not included.
     * @return {Promise<{ok: boolean, htmlPath: string, files: Object.<string, string>, selection: ?Object}>}
     */
    function buildContext() {
        const live = liveContext();
        if (!live) {
            return Promise.resolve({ ok: false, error: "no-preview" });
        }
        const htmlPath = relativePath(live.doc.file.fullPath);
        const html = live.doc.getText();
        const files = {};
        files[htmlPath] = html;
        const sheets = stylesheetPaths(html, live.doc.file.parentPath);
        return Promise.all(sheets.map(function (fullPath) {
            return readDocument(fullPath).then(function (text) {
                const rel = relativePath(fullPath);
                if (text && rel.indexOf("..") === -1 && rel.charAt(0) !== "/") {
                    files[rel] = text;
                }
            });
        })).then(function () {
            return {
                ok: true,
                htmlPath: htmlPath,
                files: files,
                selection: selectionSnapshot()
            };
        });
    }

    /**
     * Provider, endpoint, and model from user preferences, plus the key from local secret storage.
     * @return {Promise<{provider: string, endpoint: string, model: string, apiKey: string, setupComplete: boolean}>}
     */
    function readSettings() {
        return Secrets.getApiKey().then(function (apiKey) {
            return {
                provider: extensionPrefs().get("provider") || "",
                endpoint: extensionPrefs().get("apiEndpoint") || "",
                model: extensionPrefs().get("model") || "",
                apiKey: apiKey || "",
                setupComplete: !!extensionPrefs().get("setupComplete")
            };
        });
    }

    /**
     * @param {{provider: string, endpoint: string, model: string, apiKey: string}} settings
     * @return {Promise<void>}
     */
    function writeSettings(settings) {
        const provider = settings.provider || "none";
        extensionPrefs().set("provider", provider, USER);
        extensionPrefs().set("apiEndpoint", provider === "none" ? "" : (settings.endpoint || ""), USER);
        extensionPrefs().set("model", provider === "none" ? "" : (settings.model || ""), USER);
        extensionPrefs().set("setupComplete", true, USER);
        extensionPrefs().set("apiKey", "", USER);
        return Secrets.setApiKey(provider === "none" ? "" : (settings.apiKey || ""));
    }

    /**
     * @return {boolean}
     */
    function needsSetup() {
        return !extensionPrefs().get("setupComplete");
    }

    /**
     * @param {string} fullPath
     * @param {string} next
     * @return {Promise<boolean>}
     */
    function writeDocument(fullPath, next) {
        return new Promise(function (resolve, reject) {
            const alreadyOpen = !!DocumentManager.getOpenDocumentForPath(fullPath) || heldPaths[fullPath];
            DocumentManager.getDocumentForPath(fullPath).done(function (doc) {
                const edit = VisualEditSource.minimalEdit(doc.getText(), next);
                if (!edit) {
                    if (alreadyOpen) {
                        doc.releaseRef();
                    } else {
                        heldPaths[fullPath] = true;
                    }
                    resolve(false);
                    return;
                }
                doc.batchOperation(function () {
                    doc.replaceRange(
                        edit.text,
                        doc.posFromIndex(edit.start),
                        doc.posFromIndex(edit.end),
                        EDIT_ORIGIN
                    );
                });
                if (alreadyOpen) {
                    doc.releaseRef();
                } else {
                    heldPaths[fullPath] = true;
                }
                resolve(true);
            }).fail(function (err) {
                reject(err);
            });
        });
    }

    /**
     * @param {Object.<string, string>} changed
     * @return {Promise<{ok: boolean}>}
     */
    function writeFiles(changed) {
        const root = ProjectManager.getProjectRoot().fullPath;
        const prefix = root.charAt(root.length - 1) === "/" ? root : root + "/";
        const names = Object.keys(changed);
        let chain = Promise.resolve();
        names.forEach(function (name) {
            chain = chain.then(function () {
                return writeDocument(prefix + name, changed[name]);
            });
        });
        return chain.then(function () {
            return { ok: true };
        });
    }

    /**
     * @param {Array.<{path: string, search: string, replace: string}>} edits
     * @return {Promise<{ok: boolean, error: ?string, summary: ?string}>}
     */
    function applyEdits(edits) {
        return buildContext().then(function (context) {
            if (!context.ok) {
                return context;
            }
            const applied = Assistant.applyEdits(context.files, edits);
            if (applied.error) {
                return applied;
            }
            return writeFiles(applied.files).then(function () {
                publishContext();
                return { ok: true };
            });
        });
    }

    /**
     * @param {{url: string, method: string, headers: Object, body: ?Object}} spec
     * @return {Promise<?{ok: boolean, status: number, body: string}>}
     */
    function dispatch(spec) {
        return fetch(spec.url, {
            method: spec.method,
            headers: spec.headers,
            body: spec.method === "GET" ? undefined : JSON.stringify(spec.body || {})
        }).then(function (response) {
            return response.text().then(function (body) {
                return { ok: response.ok, status: response.status, body: body };
            });
        }).catch(function () {
            return fetch("/visual-edit-api/forward", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(spec)
            }).then(function (response) {
                return response.json();
            }).catch(function () {
                return null;
            });
        });
    }

    /**
     * @param {{provider: string, endpoint: string, model: string, apiKey: string}} draft
     * @return {Promise<{ok: boolean, models: Array.<string>, error: ?string}>}
     */
    function testConnection(draft) {
        const target = Providers.connectionTarget(draft);
        if (target.error) {
            return Promise.resolve({ ok: false, error: target.error, models: [] });
        }
        if (target.provider === "none") {
            return Promise.resolve({ ok: true, models: [] });
        }
        if (target.needsKey && !draft.apiKey) {
            return Promise.resolve({ ok: false, error: "need-key", models: [] });
        }
        return dispatch(Providers.buildProbe(target, draft.apiKey)).then(function (result) {
            if (result && result.ok) {
                return { ok: true, models: Providers.modelIds(result.body) };
            }
            if (result && result.status === 404 && target.model) {
                const chat = Providers.buildChat(target, draft.apiKey, [
                    { role: "user", content: "Reply with ok" }
                ]);
                return dispatch(chat).then(function (chatResult) {
                    return {
                        ok: !!(chatResult && chatResult.ok),
                        models: [],
                        error: chatResult && chatResult.ok ? "" : "upstream"
                    };
                });
            }
            return { ok: false, models: [], error: "upstream" };
        });
    }

    /**
     * @param {string} request
     * @param {boolean} scopeToSelection
     * @return {Promise<{ok: boolean, summary: ?string, error: ?string}>}
     */
    function ask(request, scopeToSelection) {
        return readSettings().then(function (settings) {
            if (!settings.provider || settings.provider === "none") {
                return { ok: false, error: "no-provider" };
            }
            const resolved = Providers.resolveChoice(settings);
            if (resolved.error) {
                return { ok: false, error: resolved.error };
            }
            if (resolved.needsKey && !settings.apiKey) {
                return { ok: false, error: "need-key" };
            }
            return askResolved(request, scopeToSelection, resolved, settings.apiKey);
        });
    }

    /**
     * @param {string} request
     * @param {boolean} scopeToSelection
     * @param {Object} resolved
     * @param {string} apiKey
     * @return {Promise<{ok: boolean, summary: ?string, error: ?string}>}
     */
    function askResolved(request, scopeToSelection, resolved, apiKey) {
        return buildContext().then(function (context) {
            if (!context.ok) {
                return context;
            }
            if (scopeToSelection && !context.selection) {
                return { ok: false, error: "no-selection" };
            }
            const messages = Assistant.buildMessages(request, context, scopeToSelection);
            return dispatch(Providers.buildChat(resolved, apiKey, messages)).then(function (result) {
                if (!result || !result.ok) {
                    return { ok: false, error: "upstream", detail: result && result.body };
                }
                const text = Assistant.completionText(result.body);
                if (text.error) {
                    return { ok: false, error: text.error, detail: text.detail };
                }
                const parsed = Assistant.parseAssistantReply(text.text);
                if (parsed.error) {
                    return { ok: false, error: parsed.error };
                }
                if (!parsed.edits.length) {
                    return { ok: true, summary: parsed.summary || "" };
                }
                const applied = Assistant.applyEdits(context.files, parsed.edits);
                if (applied.error) {
                    return { ok: false, error: applied.error, detail: applied.detail };
                }
                return writeFiles(applied.files).then(function () {
                    return { ok: true, summary: parsed.summary };
                });
            });
        });
    }

    function publishContext() {
        if (publishing) {
            publishAgain = true;
            return;
        }
        publishing = true;
        buildContext().then(function (context) {
            const body = context.ok ? context : { connected: true, error: context.error };
            return fetch("/visual-edit-api/context", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
            });
        }).catch(function () {
            return null;
        }).then(function () {
            publishing = false;
            if (publishAgain) {
                publishAgain = false;
                publishContext();
            }
        });
    }

    function pump() {
        fetch("/visual-edit-api/wait").then(function (response) {
            if (!response.ok) {
                setTimeout(pump, 3000);
                return null;
            }
            return response.json();
        }).then(function (payload) {
            if (!payload || !payload.job) {
                pump();
                return;
            }
            applyEdits(payload.job.edits).then(function (result) {
                return fetch("/visual-edit-api/finish", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: payload.job.id, result: result })
                });
            }).catch(function () {
                return fetch("/visual-edit-api/finish", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        id: payload.job.id,
                        result: { ok: false, error: "apply-failed" }
                    })
                });
            }).then(function () {
                pump();
            });
        }).catch(function () {
            setTimeout(pump, 3000);
        });
    }

    function migrateLegacyKey() {
        const legacy = extensionPrefs().get("apiKey");
        if (!legacy) {
            return Promise.resolve();
        }
        return Secrets.setApiKey(legacy).then(function () {
            extensionPrefs().set("apiKey", "", USER);
            if (!extensionPrefs().get("provider")) {
                extensionPrefs().set("provider", "openai", USER);
                extensionPrefs().set("setupComplete", true, USER);
            }
        }).catch(function () {
            return null;
        });
    }

    function start() {
        migrateLegacyKey().then(function () {
            publishContext();
            pump();
        });
    }

    exports.noteSelection = noteSelection;
    exports.selectionSnapshot = selectionSnapshot;
    exports.buildContext = buildContext;
    exports.readSettings = readSettings;
    exports.writeSettings = writeSettings;
    exports.needsSetup = needsSetup;
    exports.testConnection = testConnection;
    exports.ask = ask;
    exports.applyEdits = applyEdits;
    exports.publishContext = publishContext;
    exports.start = start;
});
