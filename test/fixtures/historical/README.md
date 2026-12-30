# Historical state fixtures

These five synthetic states were generated via the actual CLI at merged commit
`7bfd8e7f3a5ae7c5ae4eb736265ad1944867b723` (PR #3), before any presentation
change. No real project data, external evidence path, or credential is included.
They cover v1 KEEP and extended DROP; v2 DROP, PARK, extended KEEP with audit.
The original bytes and stored rounded reasons are intentionally preserved;
new human-facing displays must derive exact relations without rewriting them.
The CLI compatibility tests copy each fixture into a fresh temporary
directory, check/export it, verify original bytes and reasons, and reject
mutated v2 historical classifications/reasons.
