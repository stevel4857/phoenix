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
/*unittests: Visual Edit Assistant*/

define(function (require, exports, module) {


    const Assistant = require("extensions/default/VisualEdit/VisualEditAssistant");
    const Providers = require("extensions/default/VisualEdit/VisualEditProviders");

    describe("unit:Visual Edit Assistant", function () {
        const files = {
            "index.html": "<main>\n    <h1>Quiet sites</h1>\n    <p>Hello</p>\n</main>\n",
            "css/site.css": "h1 {\n    font-size: 48px;\n}\n"
        };

        it("builds a chat completions URL from a base or a full path", function () {
            expect(Assistant.completionsUrl("https://api.openai.com/v1/")).toBe(
                "https://api.openai.com/v1/chat/completions"
            );
            expect(Assistant.completionsUrl("http://localhost:11434/v1/chat/completions")).toBe(
                "http://localhost:11434/v1/chat/completions"
            );
            expect(Assistant.completionsUrl("")).toBe("");
        });

        it("does not put an API key in the model messages", function () {
            const messages = Assistant.buildMessages("make this heading bigger", {
                htmlPath: "index.html",
                files: files,
                selection: { tag: "h1", id: "", className: "", source: "<h1>Quiet sites</h1>" }
            }, true);
            const packed = JSON.stringify(messages);
            expect(packed.indexOf("sk-")).toBe(-1);
            expect(packed.indexOf("apiKey")).toBe(-1);
            expect(packed.indexOf("make this heading bigger")).toBeGreaterThan(-1);
            expect(packed.indexOf("<h1>Quiet sites</h1>")).toBeGreaterThan(-1);
        });

        it("parses a fenced JSON reply", function () {
            const parsed = Assistant.parseAssistantReply(
                "```json\n{\"summary\":\"Bigger heading\",\"edits\":[" +
                "{\"path\":\"css/site.css\",\"search\":\"font-size: 48px;\",\"replace\":\"font-size: 64px;\"}" +
                "]}\n```"
            );
            expect(parsed.summary).toBe("Bigger heading");
            expect(parsed.edits.length).toBe(1);
            expect(parsed.edits[0].path).toBe("css/site.css");
        });

        it("rejects a path that leaves the project", function () {
            const parsed = Assistant.parseAssistantReply(
                "{\"summary\":\"no\",\"edits\":[{\"path\":\"../secret.txt\",\"search\":\"a\",\"replace\":\"b\"}]}"
            );
            expect(parsed.error).toBe("bad-path");
        });

        it("replaces one unique excerpt and leaves the other file alone", function () {
            const applied = Assistant.applyEdits(files, [{
                path: "css/site.css",
                search: "font-size: 48px;",
                replace: "font-size: 64px;"
            }]);
            expect(applied.files["css/site.css"]).toBe("h1 {\n    font-size: 64px;\n}\n");
            expect(applied.files["index.html"]).toBeUndefined();
        });

        it("refuses a search that matches more than once", function () {
            const applied = Assistant.applyEdits({
                "index.html": "<p>Hi</p><p>Hi</p>"
            }, [{
                path: "index.html",
                search: "<p>Hi</p>",
                replace: "<p>Hello</p>"
            }]);
            expect(applied.error).toBe("not-unique");
        });

        it("inserts markup when the search is a unique neighbor", function () {
            const applied = Assistant.applyEdits(files, [{
                path: "index.html",
                search: "    <p>Hello</p>",
                replace: "    <p><a href=\"contact.html\">Contact</a></p>\n    <p>Hello</p>"
            }]);
            expect(applied.files["index.html"].indexOf("contact.html")).toBeGreaterThan(-1);
            expect(applied.files["index.html"].indexOf("<h1>Quiet sites</h1>")).toBeGreaterThan(-1);
        });

        it("reads Claude's message content as well as a chat completion", function () {
            const text = Assistant.completionText(JSON.stringify({
                content: [{ type: "text", text: "{\"summary\":\"ok\",\"edits\":[]}" }]
            }));
            expect(text.text.indexOf("\"edits\"")).toBeGreaterThan(-1);
        });

        it("reads the text out of a chat completion body", function () {
            const text = Assistant.completionText(JSON.stringify({
                choices: [{ message: { content: "{\"summary\":\"ok\",\"edits\":[]}" } }]
            }));
            expect(text.text.indexOf("\"edits\"")).toBeGreaterThan(-1);
        });
    });

    describe("unit:Visual Edit Assistant setup", function () {
        it("asks OpenAI only for a key and a model", function () {
            const openai = Providers.getProvider("openai");
            expect(openai.needsKey).toBe(true);
            expect(openai.needsEndpoint).toBe(false);
            const resolved = Providers.resolveChoice({
                provider: "openai",
                model: "gpt-4o-mini"
            });
            expect(resolved.endpoint).toBe("https://api.openai.com/v1");
            expect(resolved.kind).toBe("openai");
        });

        it("uses Claude's own message API", function () {
            const chat = Providers.buildChat({
                endpoint: "https://api.anthropic.com/v1",
                model: "claude-sonnet-4-5",
                kind: "anthropic"
            }, "sk-secret", [
                { role: "system", content: "Be brief" },
                { role: "user", content: "Hello" }
            ]);
            expect(chat.url).toBe("https://api.anthropic.com/v1/messages");
            expect(chat.headers["x-api-key"]).toBe("sk-secret");
            expect(chat.body.system).toBe("Be brief");
            expect(chat.body.messages.length).toBe(1);
        });

        it("points Ollama and LM Studio at their local OpenAI-compatible ports", function () {
            expect(Providers.getProvider("ollama").endpoint).toBe("http://localhost:11434/v1");
            expect(Providers.getProvider("lmstudio").endpoint).toBe("http://localhost:1234/v1");
            expect(Providers.getProvider("ollama").needsKey).toBe(false);
            expect(Providers.connectionTarget({
                provider: "ollama",
                endpoint: "http://localhost:11434/v1"
            }).error).toBeUndefined();
        });

        it("requires an endpoint for a custom provider and rejects a missing model on save", function () {
            expect(Providers.resolveChoice({
                provider: "custom",
                endpoint: "http://localhost:8080/v1",
                model: ""
            }).error).toBe("need-model");
            expect(Providers.resolveChoice({
                provider: "custom",
                endpoint: "not a url",
                model: "local"
            }).error).toBe("need-endpoint");
        });

        it("lets none skip every credential", function () {
            const resolved = Providers.resolveChoice({ provider: "none" });
            expect(resolved.provider).toBe("none");
            expect(resolved.needsKey).toBe(false);
            expect(Providers.listProviders().length).toBe(8);
        });

        it("reads model ids from an OpenAI models response", function () {
            expect(Providers.modelIds(JSON.stringify({
                data: [{ id: "gpt-4o-mini" }, { id: "gpt-4o" }]
            }))).toEqual(["gpt-4o-mini", "gpt-4o"]);
        });
    });
});
