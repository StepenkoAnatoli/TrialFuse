"""Differential probes. Inputs are data, never evaluated by a shell."""
cases = {}


def put(n, tool, change, a, b, c, bad):
    cases[n] = dict(tool=tool, change=change, A=a, B=b, control=c, negative=bad)


def sql(n, change, a, b, setup='', control='select 7'):
    def q(s):
        return dict(args=[':memory:', setup + s + ';'])
    put(n, 'bsqlite', change, q(a), q(b), q(control), q('select from'))


sql(11514, 'COLLATE view: qualify x with the view name', 'select x from v', 'select v.x from v',
    "create table t(x text); insert into t values('a'); create view v as select x collate nocase from t;", 'select * from v')
sql(11511, 'round at 19 places: scale the input by ten', 'select round(1e-19,19)=1e-19', 'select round(1e-18,19)=1e-18', control='select round(1.4,0)=1')
sql(10995, 'generated expression: double quoted default vs generated literal',
    'create table t(a,b as ("one")); insert into t(a) values(1); select b from t',
    'create table t(a,b default "one"); insert into t(a) values(1); select b from t',
    control="create table t(a,b default 'one'); insert into t(a) values(1); select b from t")
sql(10696, 'malformed JSON: switch to json_array_length', "select json('nope')", "select json_array_length('[1,')", control="select json_array_length('[1]')")
sql(10638, 'source ID: dead CASE arm vs direct resolution', 'select length(sqlite_source_id())>0', 'select case when 0 then sqlite_source_id() else 1 end', control='select length(sqlite_version())>0')
sql(10256, 'rename unreferenced column: remove trigger immediately before ALTER', 'alter table t rename column b to c; select c from t', 'drop trigger tr; alter table t rename column b to c; select c from t',
    'create table t(a,b); insert into t values(1,2); create trigger tr after update of a on t begin select new.a; end;', 'select b from t')
sql(9990, 'percentile_disc vs median in isolation on odd sample', 'select percentile_disc(x,0.5) from t', 'select median(x) from t', 'create table t(x); insert into t values(1),(7),(8);', 'select max(x) from t')
sql(9989, 'FULL vs RIGHT using duplicate join keys', 'select count(*) from a full join b using(k)', 'select count(*) from a right join b using(k)', 'create table a(k); create table b(k); insert into a values(1),(1); insert into b values(1),(2);', 'select count(*) from a left join b using(k)')
sql(9988, 'unistr decoding vs quoting isolated backslash', r"select hex(unistr('\005c'))", "select unistr_quote(char(92))", control='select hex(char(92))')
sql(9987, 'JSONB array: permissive flag 4 vs strict 8', "select json_valid(x'4B13311332',8)", "select json_valid(x'4B13311332',4)", control="select json_valid('[1,2]')")
sql(9792, 'quick_check vs schema qualified bounded form', 'pragma quick_check', 'pragma main.quick_check(1)', control='pragma integrity_check')
sql(9791, 'data_version vs table-valued pragma', 'pragma data_version', 'select * from pragma_data_version', control='pragma user_version')
sql(9765, 'alternate quoting: control U+001F vs DEL', "select hex(printf('%#Q',char(31)))", "select hex(printf('%#Q',char(127)))", control="select hex(printf('%Q',char(31)))")
sql(9497, 'soundex: punctuation vs digit between equal codes', "select soundex('b-p')", "select soundex('b2p')", control="select soundex('bp')")
sql(9084, 'read query_only with vs without main qualifier', 'pragma query_only', 'pragma main.query_only', control='pragma user_version')
sql(8933, 'JSON5 nonfinite token: mixed case NaN vs Inf on same path', "select json_extract('[nAn,5]','$[1]')", "select json_extract('[Inf,5]','$[1]')", control="select json_extract('[null,5]','$[1]')")
sql(8416, 'single-row tables: coalesce vs arithmetic join expression', 'select f.id from f join n on f.id=coalesce(n.file,n.id)', 'select f.id from f join n on f.id=n.file+0', 'create table f(id integer primary key); create table n(id integer primary key,file int); insert into f values(1); insert into n values(2,1);', 'select f.id from f join n on f.id=n.file')
sql(8184, 'NUMERIC affinity: exact REAL lower bound vs next double toward zero', 'insert into t values(-9223372036854775808.0); select typeof(x) from t', 'insert into t values(-9223372036854774784.0); select typeof(x) from t', 'create table t(x numeric);', 'insert into t values(-2.0); select typeof(x) from t')
sql(7689, 'JSON value join: remove text affinity via unary plus', "select count(*) from t join json_each('[3]') j on j.value=t.c", "select count(*) from t join json_each('[3]') j on j.value=+t.c", "create table t(c text); insert into t values('3');", """select count(*) from t join json_each('["3"]') j on j.value=t.c""")
sql(9139, 'FTS5 NOT: equivalent parenthesized exclusion', "select count(*) from ft where ft match 'red NOT blue'", "select count(*) from ft where ft match 'red NOT (blue)'", "create virtual table ft using fts5(x); insert into ft values('red'),('red blue');", "select count(*) from ft where ft match 'red'")


def sed(n, change, data, a, b, files=None, control=None):
    def s(args):
        return dict(args=args, stdin=data, files=files or {})
    put(n, 'bsed', change, s(a), s(b), s(control or ['-n','1p']), s(['s/']))


sed(4316, 'longest backref: reverse alternative order', 'foofoobar\n', ['-E',r's/(foo|foofoo)(bar)?\1?/[&]/'], ['-E',r's/(foofoo|foo)(bar)?\1?/[&]/'])
sed(4317, 'POSIX word escape inside vs outside bracket', 'aw 9\n', ['--posix',r's/\w/X/g'], ['--posix',r's/[\w]/X/g'])
sed(11362, 'escaped dot: hexadecimal vs decimal', 'a.b\n', [r's/\x2e/X/g'], [r's/\d46/X/g'])
sed(11477, 'exchange under separate files: insert empty middle file', '', ['-s','x','a','b'], ['-s','x','a','empty','b'], {'a':'a','b':'b\n','empty':''}, ['-s','p','b'])
sed(11485, 'NUL multiline address: control class vs negated print', 'a\0b\0', ['-nz','N;/[[:cntrl:]]/Mp'], ['-nz','N;/[^[:print:]]/Mp'])
sed(11497, 'case-folded range: shift lower endpoint one position', 'aCdZ_\n', ['s/[A-c]/X/gI'], ['s/[B-c]/X/gI'])
sed(11480, 'CRLF script: final line vs interior command', 'aa\n', ['-f','one'], ['-f','two'], {'one':'s/a/x/g\r\n','two':'s/a/x/g\r\ns/x/y/g\n'})
sed(11471, 'step address: tab separator vs space', 'a\nb\nc\n', ['-n','1 ~ 2p'], ['-n','1\t~\t2p'])
sed(11469, 'filename lookahead: add empty middle file', '', ['-n','$!F','a','b'], ['-n','$!F','a','empty','b'], {'a':'a\n','b':'b\n','empty':''}, ['-n','F','b'])
sed(9832, 'empty append: explicit print instead of autoprint', 'ab', ['1a\\'], ['-n','p;1a\\'])
sed(5404, 'capture replacement: nested group vs single', 'understand\n', ['-E',r's/\b(un|under)\B/\1-/'], ['-E',r's/\b((un|under))\B/\2-/'])


def jq(n, change, data, a, b):
    def j(f):
        return dict(args=['-nc' if not data else '-c', f], stdin=data)
    put(n, 'bjq', change, j(a), j(b), j('.'), j('.['))


jq(2538, 'mktime: omit only yday vs supply null as yday', '', '[2024,2,15,0,0,0,5]|mktime', '[2024,2,15,0,0,0,5,null]|mktime')
jq(2539, 'empty format: literal vs computed empty string', '', '1|strftime("")', '1|strftime("a"[1:])')
jq(3286, 'class intersection: single vs doubled ampersand', '', r'"ab&"|gsub("[a&&b]";"X")', r'"ab&"|gsub("[a&b]";"X")')
jq(4589, 'word substitution: ZWJ vs word joiner between ASCII', '', r'"a\u200db"|gsub("\\w+";"X")', r'"a\u2060b"|gsub("\\w+";"X")')
jq(11451, 'string slice: literal pair of starts vs bounded generator', '"abcd" 0 1 2 3\n', '.[(input,input):input]', '.[limit(2;inputs):input]')
jq(11470, 'INDEX: replace tuple with limit over inputs', 'null 10 "a" 20 "b"\n', 'INDEX((input,input);input)', 'INDEX(limit(2;inputs);input)')
jq(11492, 'until: first vs limit(1) inside array', 'null 1 2 3\n', '[first(until(.;inputs)),[inputs]]', '[limit(1;until(.;inputs)),[inputs]]')
jq(11509, 'JOIN: bound index stream to one value', '[1] {"a":2} "a"\n', 'JOIN(inputs;input)', 'JOIN(limit(1;inputs);input)')
jq(11513, 'update: comma inside vs outside brackets', '{} "a" "green" "b" "red"\n', '.[input,input] |= input', '(.[input],.[input]) |= input')
jq(10936, 'paths: predicate error on array root vs object root', '["aB"]\n', 'paths(test("a"))', '{x:.[0]} | paths(test("a"))')


def diff(n, change, x, y, a, b, names=('a','b')):
    def d(args):
        return dict(args=args+list(names), files=dict(zip(names,(x,y))))
    put(n, 'bdiff', change, d(a), d(b), d([]), d(['--invalid-option']))


diff(11450, 'accented tab alignment: default vs custom tab stop', '', 'é\tx\n', ['-t'], ['-t','--tabsize=4'])
diff(11493, 'ignored blank deletion: one vs two context lines', 'x\na\n\nb\ny\n', 'X\na\nb\nY\n', ['-BU1','-L','a','-L','b'], ['-BU2','-L','a','-L','b'])
diff(11519, 'implicit unified context: legacy zero vs one', 'a\nb\nc\nd\ne\n', 'A\nb\nc\nd\nE\n', ['--unified','-0','-L','a','-L','b'], ['--unified','-1','-L','a','-L','b'])
diff(11491, 'spaced path in brief: add identical-files switch', 'cat\n','dog\n',['-q'],['-qs'],('a and b','c'))
diff(5167, 'wide side-by-side text: truncate with and without tab expansion', '日本語'*6+'\n','abcd\n',['-y','-W20'],['-yt','-W20'])


def grep(n, change, data, a, b):
    def g(args):
        return dict(args=['--no-config']+args+['-'], stdin=data)
    put(n, 'bgrep', change, g(a), g(b), g(['^[a-z]'] if n!=10697 else ['-a','^ar']), g(['[']))


grep(2756, 'smart case: lowercase property alone vs anchored with literal digit', 'a1\nA1\n',[r'-S',r'\p{Ll}'],['-S',r'\p{Ll}1'])
grep(2758, 'multiline JSON: zero-length capable vs consuming whitespace', 'ab\ncd\n',['-U','--json',r'\W*'],['-U','--json',r'\W+'])
grep(11505, 'inverted vimgrep: trailing vs symmetric context', 'b\naa\n',['--vimgrep','-v','-A1','a'],['--vimgrep','-v','-C1','a'])
grep(10697, 'binary pipe: default vs forced line buffering', 'ar\nb\n\0',['a'],['--line-buffered','a'])
