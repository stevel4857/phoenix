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

        it("reads the text out of a chat completion body", function () {
            const text = Assistant.completionText(JSON.stringify({
                choices: [{ message: { content: "{\"summary\":\"ok\",\"edits\":[]}" } }]
            }));
            expect(text.text.indexOf("\"edits\"")).toBeGreaterThan(-1);
        });
    });
});
