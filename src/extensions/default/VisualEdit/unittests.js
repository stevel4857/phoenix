/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * The desktop and browser test runners load unittests.js for every default
 * extension. Visual Edit's specs live in test/spec and are registered from
 * UnitTestSuite.js. This file exists so that load does not receive an HTML
 * fallback and fail the run with a syntax error.
 */
define(function (require, exports, module) {
});
