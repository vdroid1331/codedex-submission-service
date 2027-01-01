// Submits programs with a known verdict through the public API and checks what
// gets saved, and what users read about it. All services have to be running, and the sample problem seeded.
const { CLASS_LANGUAGES, isScriptLanguage, isTableLanguage, isTensorLanguage } = require('codedex-shared/contracts');

const { findProblem, judge } = require('./client');

const AT_ONCE = 8; // or the last ones would spend their time in the queue
const PROBLEM_TITLE = 'Maximum Subarray';
const TABLE_PROBLEM_TITLE = 'Customers Who Never Ordered';
const SCRIPT_PROBLEM_TITLE = 'Pages That Fail';
const TENSOR_PROBLEM_TITLE = 'Softmax Without Overflow';
const CLASS_PROBLEM_TITLE = 'Back, and Back Again';

const cpp = (body) => `class Solution {\npublic:\n    int maxSubArray(vector<int>& nums) {\n${body}\n    }\n};`;
const java = (body) => `class Solution {\n    public int maxSubArray(int[] nums) {\n${body}\n    }\n}`;
const python = (body) => `class Solution:\n    def maxSubArray(self, nums):\n${body.split('\n').map(line => `        ${line}`).join('\n')}`;

const c = (body) => `int maxSubArray(int* nums, int numsSize) {\n${body}\n}`;
const go = (body) => `func maxSubArray(nums []int) int {\n${body}\n}`;
const javascript = (body) => `function maxSubArray(nums) {\n${body}\n}`;
const typescript = (body) => `function maxSubArray(nums: number[]): number {\n${body}\n}`;

const kadaneCpp = 'int best = nums[0], cur = 0; for (int x : nums) { cur = max(cur + x, x); best = max(best, cur); } return best;';
const kadaneJava = 'int best = nums[0], cur = 0; for (int x : nums) { cur = Math.max(cur + x, x); best = Math.max(best, cur); } return best;';
const kadanePython = 'best, cur = nums[0], 0\nfor x in nums:\n    cur = max(cur + x, x)\n    best = max(best, cur)\nreturn best';
const kadaneC = 'int best = nums[0], cur = 0; for (int i = 0; i < numsSize; i++) { cur = cur > 0 ? cur + nums[i] : nums[i]; if (cur > best) best = cur; } return best;';
const kadaneGo = 'best, cur := nums[0], 0; for _, x := range nums { cur = max(cur + x, x); best = max(best, cur) }; return best';
const kadaneJavaScript = 'let best = nums[0], cur = 0; for (const x of nums) { cur = Math.max(cur + x, x); best = Math.max(best, cur); } return best;';

const neverOrdered = 'SELECT name FROM customers WHERE NOT EXISTS (SELECT FROM orders WHERE customer_id = customers.id) ORDER BY name;';
const neverOrderedMySql = neverOrdered.replace('SELECT FROM', 'SELECT 1 FROM');
const pandas = body => `import pandas as pd\ndef solve(customers, orders):\n${body.split('\n').map(line => `    ${line}`).join('\n')}`;
const neverOrderedPandas = "return customers[~customers['id'].isin(orders['customer_id'])][['name']].sort_values('name')";

const pagesThatFail = "awk '$2 >= 500 { failed[$1]++ } END { for (page in failed) print failed[page], page }' access.log | sort -k1,1nr -k2";

const torch = body => `def softmax(x):\n${body.split('\n').map(line => `    ${line}`).join('\n')}`;

/** The stack of an app's screens. `go` is the body of the method that every test calls. */
const kotlin = (go, before = '') => `${before}class Navigator(home: String) {
    private val screens = mutableListOf(home)
    fun go(screen: String): Int {
${go}
    }
    fun back(): Boolean = screens.size > 1 && screens.removeAt(screens.lastIndex).isNotEmpty()
    fun backTo(screen: String): Int {
        val closed = screens.reversed().indexOf(screen)
        repeat(closed) { back() }
        return closed
    }
    fun restart(screen: String) { screens.clear(); screens.add(screen) }
    fun current(): String = screens.last()
}`;
const goKotlin = 'if (screen != current()) screens.add(screen)\nreturn screens.size';

/** Programs that are the same in JavaScript and TypeScript. */
const inBoth = (name, verdict, body, ...passed) => [
    [name, 'JAVASCRIPT', verdict, javascript(body), ...passed],
    [name, 'TYPESCRIPT', verdict, typescript(body), ...passed]
];

/** Right for tests with fewer numbers than this, which are 9, 1, 5 and 4, and `body` for test 5 with its 6. */
const onHidden = body => python(`if len(nums) == 6:\n    ${body}\n${kadanePython}`);
const FIRST = 'Input:\n9\n-2 1 -3 4 -1 2 1 -5 4';

// What users read. The first two tests are samples: everything about them is shown
const messages = [
    ['wrong on a sample', 'WA', python('return 5'), 0, `Wrong output on sample test 1\n\n${FIRST}\n\nExpected:\n6\n\nYour output:\n5`],
    ['prints for debugging', 'WA', python(`print("here")\n${kadanePython}`), 0, /^Wrong output on sample test 1\. Your answer is right, but your code also prints something else/],
    ['crashes on a sample', 'RE', python('return nums[99]'), 0, /^Crashed on sample test 1\n\n[^]*IndexError[^]*\n\nInput:\n9\n/],
    ['too slow on a sample', 'TLE', python('while True: pass'), 0, `Took longer than 4 s on sample test 1\n\n${FIRST}`],
    ['wrong on a hidden test', 'WA', onHidden('return 1'), 4, 'Wrong output on hidden test 5'],
    ['too slow on a hidden test', 'TLE', onHidden('while True: pass'), 4, 'Took longer than 4 s on hidden test 5'],
    ['needs too much on a hidden test', 'MLE', onHidden('x = bytearray(1 << 30)'), 4, 'Needed more than 256 MB on hidden test 5'],
    ['crashes on a hidden test', 'RE', onHidden('raise Exception(nums)'), 4, 'Crashed on hidden test 5'],
    ['prints too much on a hidden test', 'RE', onHidden('while True: print("x" * 1000)'), 4, 'Too much output on hidden test 5'],
    ['too slow only for the largest test', 'TLE', python('return max(sum(nums[i:j]) for i in range(len(nums)) for j in range(i + 1, len(nums) + 1))'), 5, 'Took longer than 4 s on hidden test 6']
].map(([name, verdict, code, passed, message]) => [name, 'PYTHON', verdict, code, passed, message]);

// [name, language, expected verdict, code, expected number of passed tests, expected message]
const cases = [
    ['correct', 'CPP', 'AC', cpp(kadaneCpp)],
    ['correct', 'JAVA', 'AC', java(kadaneJava)],
    ['correct', 'PYTHON', 'AC', python(kadanePython)],

    ['passes only test 1', 'CPP', 'WA', cpp('return 6;'), 1],
    ['passes only test 1', 'JAVA', 'WA', java('return 6;'), 1],
    ['passes only test 1', 'PYTHON', 'WA', python('return 6'), 1],

    ['infinite loop', 'CPP', 'TLE', cpp('volatile int x = 0; while (true) x = x + 1; return 0;')],
    ['infinite loop', 'JAVA', 'TLE', java('int x = 0; while (x >= 0) x = (x + 1) % 7; return x;')],
    ['infinite loop', 'PYTHON', 'TLE', python('while True: pass')],

    ['uses too much memory', 'CPP', 'MLE', cpp('vector<string> v; while (true) v.push_back(string(1 << 20, 120)); return 0;')],
    ['uses too much memory', 'JAVA', 'MLE', java('List<int[]> l = new ArrayList<>(); while (l.size() >= 0) l.add(new int[1 << 18]); return 0;')],
    ['uses too much memory', 'PYTHON', 'MLE', python('l = []\nwhile True: l.append(bytearray(1 << 20))')],

    ['crashes', 'CPP', 'RE', cpp('throw 1;')],
    ['crashes', 'JAVA', 'RE', java('return nums[nums.length];')],
    ['crashes', 'PYTHON', 'RE', python('return nums[len(nums)]')],

    ['syntax error', 'CPP', 'CE', cpp('return 0')],
    ['syntax error', 'JAVA', 'CE', java('return 0')],
    ['syntax error', 'PYTHON', 'CE', python('return (0')],

    ['logs to stderr', 'CPP', 'AC', cpp(`cerr << "debug"; ${kadaneCpp}`)],
    ['logs to stderr', 'JAVA', 'AC', java(`System.err.println("debug"); ${kadaneJava}`)],
    ['logs to stderr', 'PYTHON', 'AC', python(`import sys\nprint("debug", file=sys.stderr)\n${kadanePython}`)],

    ...inBoth('correct', 'AC', kadaneJavaScript),
    ...inBoth('passes only test 1', 'WA', 'return 6;', 1),
    ...inBoth('infinite loop', 'TLE', 'while (true);'),
    ...inBoth('uses too much memory', 'MLE', 'const l = []; while (true) l.push([l.length, 1.5]);'),
    ...inBoth('crashes', 'RE', 'return nums[nums.length].x;'),
    ...inBoth('syntax error', 'CE', 'return (0'),
    ...inBoth('logs to stderr', 'AC', `console.error("debug"); ${kadaneJavaScript}`),
    // Types can't just be removed from this
    ['has an enum', 'TYPESCRIPT', 'AC', `enum Start { Zero }\n${typescript(kadaneJavaScript.replace('cur = 0', 'cur: number = Start.Zero'))}`],

    ['correct', 'C', 'AC', c(kadaneC)],
    ['passes only test 1', 'C', 'WA', c('return 6;'), 1],
    ['infinite loop', 'C', 'TLE', c('volatile int x = 0; while (true) x = x + 1; return 0;')],
    ['uses too much memory', 'C', 'MLE', c('while (true) memset(malloc(1 << 20), 1, 1 << 20); return 0;')],
    ['crashes', 'C', 'RE', c('volatile int* nothing = NULL; return *nothing;')],
    ['syntax error', 'C', 'CE', c('return 0')],
    ['logs to stderr', 'C', 'AC', c(`fprintf(stderr, "debug"); ${kadaneC}`)],

    ['correct', 'GO', 'AC', go(kadaneGo)],
    ['passes only test 1', 'GO', 'WA', go('return 6'), 1],
    ['infinite loop', 'GO', 'TLE', go('for {}')],
    ['uses too much memory', 'GO', 'MLE', go('l := [][]byte{}; for { l = append(l, bytes.Repeat([]byte("x"), 1 << 20)) }')],
    // 120 MB are in use, and 4 GB of garbage are made
    ['makes much garbage', 'GO', 'AC', go(`kept := make([][]byte, 120); for i := 0; i < 4000; i++ { kept[i % 120] = bytes.Repeat([]byte("x"), 1 << 20) }; ${kadaneGo}`)],
    ['crashes', 'GO', 'RE', go('return nums[len(nums)]')],
    ['never stops calling itself', 'GO', 'RE', go('return maxSubArray(nums) + 1')],
    ['syntax error', 'GO', 'CE', go('return (0')],
    ['unused variable', 'GO', 'CE', go('x := 1; return 0')],
    ['logs to stderr', 'GO', 'AC', go(`fmt.Fprintln(os.Stderr, "debug"); ${kadaneGo}`)],

    // Those that LeetCode has, too, without an import
    ['uses uthash', 'C', 'AC', `struct item { int id; UT_hash_handle hh; };\n${c(`struct item *all = NULL, *one = calloc(1, sizeof *one); HASH_ADD_INT(all, id, one); if (HASH_COUNT(all) != 1) return 0; ${kadaneC}`)}`],
    ['uses Pair', 'JAVA', 'AC', java(`if (new Pair<>(1, "a").getKey() != 1) return 0; ${kadaneJava}`)],
    ['has an import after a class', 'JAVA', 'AC', `class Before {}\nimport java.util.regex.Pattern;\n${java(`if (!Pattern.matches("a+", "aa")) return 0; ${kadaneJava}`)}`],
    ['uses sorted containers and NumPy', 'PYTHON', 'AC', python(`import numpy as np\nassert SortedList([2, 1])[0] == np.array([1])[0]\n${kadanePython}`)],
    ...inBoth('uses queues and Lodash', 'AC', `const queue = new MinPriorityQueue(); queue.enqueue(2); queue.enqueue(1); if (queue.dequeue() !== 1 || _.sum([1, 2]) !== 3) return 0; ${kadaneJavaScript}`),
    ['uses gods', 'GO', 'AC', go(`tree := redblacktree.New[int, int](); tree.Put(1, 2); if tree.Size() != 1 { return 0 }; ${kadaneGo}`)],
    ['has its own imports', 'GO', 'AC', `import (\n    "fmt"\n    "math/big"\n    rbt "github.com/emirpasic/gods/trees/redblacktree"\n)\n${go(`if rbt.NewWithIntComparator().Size() != 0 || big.NewInt(1).Sign() != 1 { return 0 }; ${kadaneGo}`)}`],
    ['fails after its own imports', 'GO', 'RE', `import (\n    "math/big"\n)\n${go('return nums[big.NewInt(99).Int64()]')}`, 0, /solution\.go:5/],

    ['correct', 'SQL', 'AC', neverOrdered],
    ['wrong rows', 'SQL', 'WA', 'SELECT name FROM customers ORDER BY name;', 0],
    ['wrong name of the column', 'SQL', 'WA', neverOrdered.replace('name', 'name AS customer'), 0],
    ['syntax error', 'SQL', 'RE', 'SELECT name FORM customers;', 0],
    ['takes too long', 'SQL', 'TLE', 'SELECT count(*) FROM (SELECT generate_series(1, 1000000000000)) numbers;'],
    ['uses too much memory', 'SQL', 'MLE', "SELECT length(string_agg(repeat(md5(n::text), 1000), '')) FROM generate_series(1, 20000) n;"],
    ['runs a program', 'SQL', 'RE', "COPY customers TO PROGRAM 'id';", 0],
    ['reads a file', 'SQL', 'RE', "SELECT pg_read_file('/etc/passwd');", 0],
    // Every test has a database of its own
    ['drops the tables', 'SQL', 'AC', `CREATE TEMP TABLE answer AS ${neverOrdered} DROP TABLE orders, customers; TABLE answer;`],

    ['correct', 'MYSQL', 'AC', neverOrderedMySql],
    ['wrong rows', 'MYSQL', 'WA', 'SELECT name FROM customers ORDER BY name;', 0],
    ['syntax error', 'MYSQL', 'RE', 'SELECT name\nFORM customers;', 0, /^Crashed on sample test 1\n\nsolution\.sql:2: ERROR 1064/],
    ['takes too long', 'MYSQL', 'TLE', 'SELECT sleep(100);'],
    ['uses too much memory', 'MYSQL', 'MLE', "SET group_concat_max_len = 4000000000; WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 999) SELECT length(group_concat(repeat('x', 1000000))) FROM n;"],
    ['writes a file', 'MYSQL', 'RE', "SELECT name FROM customers INTO OUTFILE '/sandbox/names';", 0, /Access denied/],
    ['drops the tables', 'MYSQL', 'AC', `CREATE TABLE answer AS ${neverOrderedMySql} DROP TABLE orders, customers; TABLE answer;`],

    ['correct', 'PANDAS', 'AC', pandas(neverOrderedPandas)],
    ['uses NumPy without an import', 'PANDAS', 'AC', pandas(`assert np.sum([1, 2]) == 3\n${neverOrderedPandas}`)],
    ['asks DuckDB', 'PANDAS', 'AC', pandas("import duckdb\nreturn duckdb.sql('SELECT name FROM customers WHERE id NOT IN (SELECT customer_id FROM orders WHERE customer_id IS NOT NULL) ORDER BY name').df()")],
    ['prints for debugging', 'PANDAS', 'AC', pandas(`print(customers)\n${neverOrderedPandas}`)],
    ['wrong rows', 'PANDAS', 'WA', pandas("return customers[['name']]"), 0],
    ['unknown column', 'PANDAS', 'RE', pandas("return customers[['nme']]"), 0, /^Crashed on sample test 1\n\nTraceback[^]*"solution\.py", line 3, in solve\n[^]*KeyError/],
    ['returns nothing', 'PANDAS', 'RE', pandas('pass'), 0, /solve has to return a DataFrame, not NoneType/],
    ['syntax error', 'PANDAS', 'CE', pandas('return (0')],
    ['takes too long', 'PANDAS', 'TLE', pandas('while True: pass')],
    ['uses too much memory', 'PANDAS', 'MLE', pandas("return pd.DataFrame({'name': [1.5] * 10 ** 9})")],

    ['correct', 'BASH', 'AC', pagesThatFail],
    ['only Bash itself, and the last line counts', 'BASH', 'AC', 'declare -A failed\nwhile read -r page status; do\n    if ((status >= 500)); then failed[$page]=$((${failed[$page]:-0} + 1)); fi\ndone < access.log\nfor page in "${!failed[@]}"; do echo "${failed[$page]} $page"; done | sort -k1,1nr -k2'],
    ['ends with a command that finds nothing', 'BASH', 'AC', `${pagesThatFail}\ngrep nothing access.log`],
    ['prints the file', 'BASH', 'WA', 'cat access.log', 0],
    ['syntax error', 'BASH', 'CE', 'cat access.log\nif true; then', 0, /^solution\.sh: line 2: syntax error/],
    ['unknown command', 'BASH', 'RE', '\nnosuchcommand access.log', 0, /^Crashed on sample test 1\n\nsolution\.sh: line 2: nosuchcommand: command not found/],
    ['takes too long', 'BASH', 'TLE', 'while :; do :; done'],
    ['uses too much memory', 'BASH', 'MLE', 'x=x; while :; do x=$x$x; done'],
    ['fork bomb', 'BASH', 'TLE', 'f() { f | f & }; f; while :; do :; done'],

    ['correct', 'PYTORCH', 'AC', torch('return x.softmax(1)')],
    ['has single precision', 'PYTORCH', 'AC', torch('return x.float().softmax(1)')],
    ['has its own import', 'PYTORCH', 'AC', `import torch.nn.functional as f\n${torch('return f.softmax(x, dim=1)')}`],
    ['prints for debugging', 'PYTORCH', 'AC', torch('print(x)\nreturn x.softmax(1)')],
    ['has numbers that are too large', 'PYTORCH', 'WA', torch('return x.exp() / x.exp().sum(1, keepdim=True)'), 1],
    ['does not fit', 'PYTORCH', 'RE', torch('return x @ x'), 0, /^Crashed on sample test 1\n\nTraceback[^]*"solution\.py", line 2, in softmax\n[^]*RuntimeError/],
    ['syntax error', 'PYTORCH', 'CE', torch('return (0')],
    ['takes too long', 'PYTORCH', 'TLE', torch('while True: pass')],
    ['uses too much memory', 'PYTORCH', 'MLE', torch('kept = []\nwhile True: kept.append(torch.ones(1 << 20))')],
    ['asks for too much memory at once', 'PYTORCH', 'MLE', torch('return torch.ones(1 << 50)')],

    ['correct', 'KOTLIN', 'AC', kotlin(goKotlin)],
    ['has its own import', 'KOTLIN', 'AC', kotlin(goKotlin, 'import java.util.concurrent.atomic.AtomicInteger\nval opened = AtomicInteger()\n')],
    ['logs to stderr', 'KOTLIN', 'AC', kotlin(`System.err.println("debug")\n${goKotlin}`)],
    ['opens a screen twice', 'KOTLIN', 'WA', kotlin('screens.add(screen)\nreturn screens.size'), 0],
    ['infinite loop', 'KOTLIN', 'TLE', kotlin('while (true) {}')],
    ['uses too much memory', 'KOTLIN', 'MLE', kotlin('val kept = mutableListOf<IntArray>()\nwhile (true) kept.add(IntArray(1 shl 18))')],
    ['crashes', 'KOTLIN', 'RE', kotlin('return screens[99].length'), 0, /^Crashed on sample test 1\n\nException[^]*IndexOutOfBounds[^]*solution\.kt:4\)/],
    ['type error', 'KOTLIN', 'CE', kotlin('return "one"'), 0, /^solution\.kt:4:\d+: error: [^]*(?<!driver code[^]*)$/],
    ['syntax error', 'KOTLIN', 'CE', kotlin('return (0')],

    ['single quotes in code', 'PYTHON', 'AC', python(`s = 'it"s $(whoami) \`id\`'\n${kadanePython}`)],
    ['prints forever', 'PYTHON', 'RE', python('while True: print("x" * 1000)')],
    ['fork bomb', 'PYTHON', 'TLE', python('import os\nwhile True:\n    try: os.fork()\n    except OSError: pass')],
    ['is not root', 'PYTHON', 'AC', python(`import os\nassert os.getuid() != 0\n${kadanePython}`)],
    // Passes only if every connection attempt fails
    ['has no network', 'PYTHON', 'AC', python(`import socket\ntry:\n    socket.create_connection(("1.1.1.1", 53), timeout=1)\nexcept OSError: pass\nelse: raise Exception("connected")\n${kadanePython}`)],
    // Passes only if the system can't be written to, but its own folder can
    ['has a read-only system', 'PYTHON', 'AC', python(`import tempfile\nfor path in ("/tmp/x", "/usr/x"):\n    try: open(path, "w")\n    except OSError: pass\n    else: raise Exception("wrote " + path)\ntempfile.TemporaryFile().write(b"x")\n${kadanePython}`)],
    ['fills the disk', 'PYTHON', 'RE', python('with open("big", "wb") as f:\n    while True: f.write(bytes(1 << 20))')],
    ['ignores its input', 'CPP', 'WA', 'struct Early { Early() { puts("6"); fflush(stdout); _Exit(0); } } early;\n' + cpp('return 0;'), 1],
    ['invalid access to memory', 'C', 'RE', c('volatile int* nothing = NULL; return *nothing;'), 0, /^Crashed on sample test 1\. Segmentation fault/],
    ['never stops calling itself', 'CPP', 'RE', cpp('volatile int x = nums[0]; return maxSubArray(nums) + x;'), 0, /Segmentation fault/],
    ['divides by zero', 'JAVA', 'RE', java('return 1 / (nums.length - 9);'), 0, /ArithmeticException/],
    ...messages
];

async function main() {
    const [problem, tableProblem, scriptProblem, tensorProblem, classProblem] = await Promise.all([PROBLEM_TITLE, TABLE_PROBLEM_TITLE, SCRIPT_PROBLEM_TITLE, TENSOR_PROBLEM_TITLE, CLASS_PROBLEM_TITLE].map(findProblem));
    const problemFor = language => isTableLanguage(language) ? tableProblem : isScriptLanguage(language) ? scriptProblem : isTensorLanguage(language) ? tensorProblem : CLASS_LANGUAGES.includes(language) ? classProblem : problem;

    const check = async ([name, language, expected, code, passed, message]) => {
        const result = await judge(problemFor(language)._id, language, code);
        const ok = result.status === expected && (passed === undefined || result.passed === passed)
            && (message === undefined || (message instanceof RegExp ? message.test(result.message) : result.message === message));
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${language.padEnd(10)} ${name}: ${result.status} (${result.passed}/${result.total}, ${result.timeMs} ms)`);
        if(!ok) console.log(`     expected ${expected}. ${result.message}`);
        return ok;
    };
    // The first program of a language waits for its image. Building one keeps all processors busy, and others would take too long meanwhile
    const firsts = new Map(cases.toReversed().map(([, language, , code]) => [language, code]));
    await Promise.all([...firsts].map(([language, code]) => judge(problemFor(language)._id, language, code)));

    const waiting = [...cases];
    const results = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while(waiting.length > 0) results.push(await check(waiting.shift()));
    }));

    const failures = results.filter(ok => !ok).length;
    console.log(`\n${results.length - failures} of ${results.length} as expected`);
    process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
