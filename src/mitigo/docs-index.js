// A single import point for the shipped guide content.
//
// The docs are split across six content files (docs-content-a..f) purely so no
// one file gets unwieldy. The guide UI, the docs tests and the AI guidance
// route all need the same flat list, so they import it from here rather than
// repeating the six-file spread. No content lives here.
import { DOCS_A } from "./docs-content-a.js";
import { DOCS_B } from "./docs-content-b.js";
import { DOCS_C } from "./docs-content-c.js";
import { DOCS_D } from "./docs-content-d.js";
import { DOCS_E } from "./docs-content-e.js";
import { DOCS_F } from "./docs-content-f.js";

export const DOC_SECTIONS = [...DOCS_A, ...DOCS_B, ...DOCS_C, ...DOCS_D, ...DOCS_E, ...DOCS_F];
