# Blood observations

Each linked action opens the complete case including its controls. Times in seconds cover initialization through measurement, then the full interval through receipt. The linked issue state is the selection snapshot. See [method and limitations](README.md).

| Blood issue | Tool | Decision | Measured / full (s) | Observation on 0.0.28 |
|---|---|---|---:|---|
| [#11514](https://github.com/anomalyco/blood/issues/11514) open | bsqlite | [DROP](records/11514.json) | 0.2040 / 1.0399 | Both x and v.x fail name resolution. SELECT * returns a. |
| [#11511](https://github.com/anomalyco/blood/issues/11511) open | bsqlite | [KEEP](records/11511.json) | 0.1425 / 0.6706 | SQLite preserves both at precision 19. Blood loses 1e-19 but retains 1e-18. |
| [#10995](https://github.com/anomalyco/blood/issues/10995) open | bsqlite | [KEEP](records/10995.json) | 0.2005 / 0.9368 | A double-quoted generated literal fails with “not found”. The same literal as DEFAULT works. In-memory DDL only. |
| [#10696](https://github.com/anomalyco/blood/issues/10696) open | bsqlite | [DROP](records/10696.json) | 0.1407 / 0.9843 | Both reject malformed JSON. Blood reports SQL syntax at byte 0 for json and byte 3 for json_array_length. |
| [#10638](https://github.com/anomalyco/blood/issues/10638) open | bsqlite | [DROP](records/10638.json) | 0.1357 / 0.7257 | Even an unreachable CASE arm referencing the ID fails before execution. |
| [#10256](https://github.com/anomalyco/blood/issues/10256) open | bsqlite | [KEEP](records/10256.json) | 0.1562 / 0.7117 | Renaming b fails with a trigger referring only to a. Dropping that trigger first permits the rename and returns 2. |
| [#9990](https://github.com/anomalyco/blood/issues/9990) open | bsqlite | [DROP](records/9990.json) | 0.1408 / 0.9060 | SQLite returns 7.0 for each. Blood reports syntax for percentile_disc and unsupported for median. |
| [#9989](https://github.com/anomalyco/blood/issues/9989) open | bsqlite | [DROP](records/9989.json) | 0.1601 / 0.6835 | Neither FULL nor RIGHT executes with duplicate keys. SQLite counts 3 rows in each. |
| [#9988](https://github.com/anomalyco/blood/issues/9988) open | bsqlite | [DROP](records/9988.json) | 0.1549 / 0.7261 | Decoding a backslash and quoting an existing backslash both report unsupported. |
| [#9987](https://github.com/anomalyco/blood/issues/9987) open | bsqlite | [DROP](records/9987.json) | 0.2755 / 0.9535 | Strict and permissive JSONB validation both give 0 where SQLite gives 1. |
| [#9792](https://github.com/anomalyco/blood/issues/9792) open | bsqlite | [DROP](records/9792.json) | 0.1825 / 0.7935 | Schema qualification with a one-error limit still fails. Integrity check works. |
| [#9791](https://github.com/anomalyco/blood/issues/9791) open | bsqlite | [DROP](records/9791.json) | 0.1493 / 0.8644 | Bare pragma reports unsupported. The table-valued form reports not found. SQLite gives 1 for both. |
| [#9765](https://github.com/anomalyco/blood/issues/9765) open | bsqlite | [KEEP](records/9765.json) | 0.1422 / 0.6759 | Alternate Q leaves byte 1F literal instead of emitting unistr. Both correctly leave 7F literal. |
| [#9497](https://github.com/anomalyco/blood/issues/9497) open | bsqlite | [DROP](records/9497.json) | 0.1086 / 0.5944 | Replacing the hyphen in b-p with digit 2 leaves B000 in Blood vs B100 in SQLite. |
| [#9084](https://github.com/anomalyco/blood/issues/9084) open | bsqlite | [DROP](records/9084.json) | 0.1399 / 0.7716 | Adding main does not unblock the pragma. SQLite returns 0 for either spelling. |
| [#8933](https://github.com/anomalyco/blood/issues/8933) open | bsqlite | [KEEP](records/8933.json) | 0.1361 / 0.6568 | Reading the second array element succeeds after Inf but fails after nAn. SQLite returns 5 for both. |
| [#8416](https://github.com/anomalyco/blood/issues/8416) open | bsqlite | [DROP](records/8416.json) | 0.1515 / 0.9033 | Both join expressions work with one row in each table. This does not cover the large backing tables in the report. |
| [#8184](https://github.com/anomalyco/blood/issues/8184) open | bsqlite | [DROP](records/8184.json) | 0.2390 / 1.0067 | Both engines store integer at the lower bound and at the adjacent tested double under direct INSERT. No UPDATE tested. |
| [#7689](https://github.com/anomalyco/blood/issues/7689) open | bsqlite | [KEEP](records/7689.json) | 0.1432 / 0.7786 | The text join returns one spurious match. Unary plus on the text column restores zero matches. |
| [#9139](https://github.com/anomalyco/blood/issues/9139) open | bsqlite | [DROP](records/9139.json) | 0.1286 / 0.6753 | Parenthesizing the excluded word still fails. Simple MATCH succeeds. |
| [#4316](https://github.com/anomalyco/blood/issues/4316) open | bsed | [KEEP](records/4316.json) | 0.1379 / 0.5961 | Reversing the alternatives changes Blood from [foofoo]bar to [foofoobar]. GNU gives the latter for both. |
| [#4317](https://github.com/anomalyco/blood/issues/4317) open | bsed | [KEEP](records/4317.json) | 0.1024 / 0.5765 | In POSIX mode bare word escape changes a and 9 too. Bracketed form changes only w in both tools. |
| [#11362](https://github.com/anomalyco/blood/issues/11362) open | bsed | [DROP](records/11362.json) | 0.1099 / 0.6900 | Both hex and decimal dot escapes produce XXX here. Other parts of the issue remain outside scope. |
| [#11477](https://github.com/anomalyco/blood/issues/11477) open | bsed | [DROP](records/11477.json) | 0.1848 / 0.7652 | Blood emits two newlines vs GNU’s one, even with an empty middle file. |
| [#11485](https://github.com/anomalyco/blood/issues/11485) open | bsed | [DROP](records/11485.json) | 0.1340 / 0.7192 | Both control-class and negated-print multiline addresses produce nothing in Blood. GNU prints both records. |
| [#11497](https://github.com/anomalyco/blood/issues/11497) closed | bsed | [DROP](records/11497.json) | 0.1258 / 0.7326 | Both ranges agree with GNU, including underscore and Z. |
| [#11480](https://github.com/anomalyco/blood/issues/11480) closed | bsed | [DROP](records/11480.json) | 0.1180 / 0.6015 | Both scripts run. A second command following the CRLF line also takes effect. |
| [#11471](https://github.com/anomalyco/blood/issues/11471) closed | bsed | [DROP](records/11471.json) | 0.1011 / 0.5554 | Space and tab around the step operator both select a and c. |
| [#11469](https://github.com/anomalyco/blood/issues/11469) closed | bsed | [DROP](records/11469.json) | 0.1114 / 0.5953 | Both print b, even through an empty file. Agreement is with GNU 4.9. |
| [#9832](https://github.com/anomalyco/blood/issues/9832) closed | bsed | [DROP](records/9832.json) | 0.2179 / 0.6916 | Automatic output and explicit print both preserve the final newline for the empty append. |
| [#5404](https://github.com/anomalyco/blood/issues/5404) closed | bsed | [DROP](records/5404.json) | 0.1122 / 0.6134 | Both capture depths produce under-stand, matching GNU. |
| [#2538](https://github.com/anomalyco/blood/issues/2538) open | bjq | [PARK](records/2538.json) | 0.1362 / 0.5995 | The seven-field array succeeds only in jq. Both reject the null eighth field, violating the frozen reference-success requirement. |
| [#2539](https://github.com/anomalyco/blood/issues/2539) open | bjq | [DROP](records/2539.json) | 0.1206 / 0.7840 | Empty literal and computed empty format both raise a system failure. jq emits an empty string. |
| [#3286](https://github.com/anomalyco/blood/issues/3286) open | bjq | [KEEP](records/3286.json) | 0.1290 / 0.6206 | Doubled ampersand leaves ab& untouched in Blood. Single ampersand produces XXX in both engines. |
| [#4589](https://github.com/anomalyco/blood/issues/4589) open | bjq | [KEEP](records/4589.json) | 0.1240 / 0.6336 | Blood collapses across U+200D but preserves U+2060. jq preserves both between the replacement characters. |
| [#11451](https://github.com/anomalyco/blood/issues/11451) open | bjq | [DROP](records/11451.json) | 0.1158 / 0.7075 | Both dynamic string slices return ab and bc instead of a and c. |
| [#11470](https://github.com/anomalyco/blood/issues/11470) open | bjq | [DROP](records/11470.json) | 0.1178 / 0.6288 | Limiting the input stream to two rows still assigns the key 20 to value 10. |
| [#11492](https://github.com/anomalyco/blood/issues/11492) open | bjq | [DROP](records/11492.json) | 0.1281 / 0.6695 | Both first and limit leave no inputs in Blood. jq leaves 2 and 3. |
| [#11509](https://github.com/anomalyco/blood/issues/11509) open | bjq | [KEEP](records/11509.json) | 0.1615 / 0.8468 | Limiting only the index stream to one avoids the break error and restores [[1,2]]. |
| [#11513](https://github.com/anomalyco/blood/issues/11513) open | bjq | [DROP](records/11513.json) | 0.1440 / 0.7370 | Moving the comma outside the brackets still treats green as the second key. |
| [#10936](https://github.com/anomalyco/blood/issues/10936) closed | bjq | [DROP](records/10936.json) | 0.1459 / 0.6975 | Both reject the predicate on array and object roots with exit 5. |
| [#11450](https://github.com/anomalyco/blood/issues/11450) open | bdiff | [KEEP](records/11450.json) | 0.1164 / 0.8189 | Both use eight spaces by default. Only GNU accepts the custom tab stop. No proof of correct visual alignment. |
| [#11493](https://github.com/anomalyco/blood/issues/11493) open | bdiff | [DROP](records/11493.json) | 0.1394 / 0.6165 | Both tools emit overlapping hunks at one context line. Two context lines merge them. See the separate application check. |
| [#11519](https://github.com/anomalyco/blood/issues/11519) open | bdiff | [DROP](records/11519.json) | 0.1169 / 0.6276 | Legacy 0 and 1 both split Blood’s patch. GNU keeps one hunk in both. |
| [#11491](https://github.com/anomalyco/blood/issues/11491) closed | bdiff | [DROP](records/11491.json) | 0.1157 / 0.6911 | Blood quotes the spaced filename, GNU 3.10 does not. Adding -s to brief mode preserves this difference. |
| [#5167](https://github.com/anomalyco/blood/issues/5167) closed | bdiff | [DROP](records/5167.json) | 0.1756 / 0.8072 | Both narrow side-by-side layouts match GNU, with different truncation when expanding tabs. |
| [#2756](https://github.com/anomalyco/blood/issues/2756) open | bgrep | [KEEP](records/2756.json) | 0.2553 / 1.0791 | Adding a literal digit makes both smart-case searches include uppercase A. Only Blood includes it without the digit. |
| [#2758](https://github.com/anomalyco/blood/issues/2758) open | bgrep | [KEEP](records/2758.json) | 0.3494 / 1.0229 | Blood groups the two lines only with the zero-length-capable pattern. Reference version reverses the direction of disagreement. |
| [#11505](https://github.com/anomalyco/blood/issues/11505) closed | bgrep | [DROP](records/11505.json) | 0.1540 / 0.7412 | Both context switches print both column positions on the adjacent line. |
| [#10697](https://github.com/anomalyco/blood/issues/10697) closed | bgrep | [DROP](records/10697.json) | 0.2559 / 0.8806 | With and without line buffering both print ar before the binary warning. |
