const test = require('node:test');
const assert = require('node:assert');

const { isFrozen, phaseOf } = require('./contestTime');
const { rate, withSharedRanks } = require('./rating');
const { score, toOrder, toResults } = require('./score');
const { findMatches, findSharedLines } = require('./similarity');

const MINUTE = 60000;
const CONTEST = { problems: [{ problemId: 'a', points: 100 }, { problemId: 'b', points: 200 }], penaltyMinutes: 5, durationMinutes: 60, freezeMinutes: 10 };
const submission = (problemId, status, minute) => ({ problemId, status, contestMs: minute * MINUTE });

test('points count first, then the time of the last solved problem and wrong tries', () => {
    const results = toResults([
        submission('a', 'WA', 1), submission('a', 'CE', 2), submission('a', 'IE', 3), submission('a', 'AC', 10), submission('a', 'WA', 11),
        submission('b', 'TLE', 20)
    ]);
    const { points, penalty, results: shown } = score(CONTEST, results);
    assert.deepStrictEqual([points, penalty], [100, 15 * 60], 'the wrong try on b costs nothing until it is solved');
    assert.deepStrictEqual(shown, { a: { solvedAt: 600, wrong: 1 }, b: { wrong: 1 } });
    const orders = [{ points: 300, penalty: 9000 }, { points: 200, penalty: 10 }, { points: 200, penalty: 11 }, { points: 0, penalty: 0 }].map(toOrder);
    assert.deepStrictEqual(orders, orders.toSorted((a, b) => b - a));
});

test('later results are hidden, but not that there were any', () => {
    const results = toResults([submission('a', 'WA', 5), submission('a', 'AC', 55), submission('b', 'AC', 8)]);
    assert.deepStrictEqual(score(CONTEST, results, 50 * MINUTE), { points: 200, penalty: 480, results: { a: { wrong: 1, hidden: 1 }, b: { solvedAt: 480, wrong: 0 } } });
});

test('a contest has a phase, and is frozen before its end', () => {
    const startsAt = new Date(0);
    const contest = { ...CONTEST, startsAt, endsAt: new Date(60 * MINUTE) };
    const at = minute => [phaseOf(contest, minute * MINUTE), isFrozen(contest, minute * MINUTE)];
    assert.deepStrictEqual([at(-1), at(0), at(50), at(60)], [['upcoming', false], ['running', false], ['running', true], ['finishing', true]]);
    assert.strictEqual(isFrozen({ ...contest, finishedAt: new Date() }, 61 * MINUTE), false);
    assert.strictEqual(isFrozen({ ...contest, freezeMinutes: 0 }, 59 * MINUTE), false);
});

test('ratings go up for winners, more so against stronger ones, and stay the same on average', () => {
    const entries = [{ userId: 'weak', rank: 1, rating: 1300 }, { userId: 'middle', rank: 2, rating: 1500 }, { userId: 'strong', rank: 3, rating: 1700 }];
    const after = rate(entries);
    assert.ok(after.get('weak') > 1300 && after.get('strong') < 1700);
    const expected = rate(entries.map((entry, i) => ({ ...entry, rank: 3 - i })));
    assert.ok(after.get('weak') - 1300 > expected.get('strong') - 1700, 'a surprise counts more');
    const sum = [...after.values()].reduce((total, rating) => total + rating, 0);
    assert.ok(Math.abs(sum - 4500) <= 3, `${sum}`);
    assert.strictEqual(rate([{ userId: 'alone', rank: 1, rating: 1500 }]).get('alone'), 1500);
    const tied = rate([{ userId: 'x', rank: 1.5, rating: 1500 }, { userId: 'y', rank: 1.5, rating: 1500 }]);
    assert.deepStrictEqual([...tied.values()], [1500, 1500]);
});

test('ratings of many users are calculated quickly', () => {
    const entries = Array.from({ length: 5000 }, (_, i) => ({ userId: String(i), rank: i + 1, rating: 800 + (i * 7919) % 2000 }));
    const start = performance.now();
    assert.strictEqual(rate(entries).size, 5000);
    assert.ok(performance.now() - start < 5000);
});

test('equal results share a rank', () => {
    const ranked = withSharedRanks([9, 5, 5, 1].map(order => ({ order })));
    assert.deepStrictEqual(ranked.map(({ rank, sharedRank }) => [rank, sharedRank]), [[1, 1], [2, 2.5], [2, 2.5], [4, 4]]);
});

const ORIGINAL = `class Solution:
    def solve(self, nums, target):
        seen = {}
        best = -1
        for index, value in enumerate(nums):
            missing = target - value
            if missing in seen and seen[missing] != index:
                best = max(best, index - seen[missing])
            if value not in seen:
                seen[value] = index
        while best > 10 and best % 2 == 0:
            best = best // 2 + len(nums) * 3
        return [best, len(seen)]`;
const RENAMED = `# my own idea!
class Solution:

    def solve(self, numbers, t):
        d = {}   # a dict
        r = -7
        for i, v in enumerate(numbers):
            m = t - v
            if m in d and d[m] != i:
                r = max(r, i - d[m])
            if v not in d:
                d[v] = i
        while r > 99 and r % 4 == 0:
            r = r // 4 + len(numbers) * 5
        return [r, len(d)]`;
const DIFFERENT = `class Solution:
    def solve(self, nums, target):
        order = sorted(range(len(nums)), key=lambda i: (nums[i], i))
        left, right, best = 0, len(nums) - 1, -1
        while left < right:
            total = nums[order[left]] + nums[order[right]]
            if total == target:
                best = max(best, abs(order[left] - order[right]))
                left += 1
            elif total < target:
                left += 1
            else:
                right -= 1
        return [best, len(set(nums))]`;

test('a renamed copy is found, another way to solve it is not', async () => {
    const matches = await findMatches([ORIGINAL, DIFFERENT, RENAMED], 'PYTHON');
    assert.deepStrictEqual(matches.map(({ first, second }) => [first, second]), [[0, 2]]);
    assert.ok(matches[0].similarity > 0.95, `${matches[0].similarity}`);
    const [own, other] = findSharedLines([ORIGINAL, RENAMED], 'PYTHON');
    assert.ok(own.includes(5) && other.includes(7) && !other.includes(0), 'comments are not part of it');
});

test('copies in JavaScript are found, too', async () => {
    const code = (nums, seen, text) => `function solve(${nums}, target) { // ${seen}
    const ${seen} = new Map();
    let best = 0;
    for (const [i, x] of ${nums}.entries()) {
        const other = ${seen}.get(target - x);
        if (other !== undefined && typeof other === "number") best = Math.max(best, i - other);
        if (!${seen}.has(x)) ${seen}.set(x, i);
        while (best > 99 && best % 4 === 0) best = Math.floor(best / 4) + ${nums}.length * 5;
    }
    console.error(\`${text}\`);
    return [best, ${seen}.size];
}`;
    const matches = await findMatches([code('nums', 'seen', 'it is ${best}'), code('list', 'known', "don't\n// stop")], 'TYPESCRIPT');
    assert.strictEqual(matches.length, 1);
    assert.ok(matches[0].similarity > 0.95, `${matches[0].similarity}`);
});

test('in Bash, a program for awk counts, although it is between quotes', async () => {
    const code = (count, file, note) => `# ${note}
awk '{ for (i = 1; i <= NF; i++) if (length($i) > 2) ${count}[$i]++ } END { for (word in ${count}) if (${count}[word] > 1) print word, ${count}[word] }' ${file} |
    sort -k2,2nr -k1 | head -n 20 | while read -r word n; do
        if ((n % 2 == 0)); then echo "$word $((n / 2))"; else echo "$word $n"; fi
    done`;
    const other = "tr -s ' ' '\\n' < words.txt | sort | uniq -c | sort -nr | sed 's/^ *//' | grep -v '^1 ' | cut -d ' ' -f 2 | paste -s -d , | tr , ' ' | rev | cut -c 1-80 | rev";
    const matches = await findMatches([code('count', 'words.txt', "don't look"), other, code('seen', 'file.txt', 'mine')], 'BASH');
    assert.strictEqual(matches.length, 1);
    assert.ok(matches[0].similarity > 0.95, `${matches[0].similarity}`);
});

test('what everyone writes, starter code and short solutions are not suspicious', async () => {
    assert.deepStrictEqual(await findMatches(Array(12).fill(ORIGINAL), 'PYTHON'), []);
    assert.deepStrictEqual(await findMatches([ORIGINAL, RENAMED], 'PYTHON', ORIGINAL), []);
    assert.strictEqual((await findMatches([ORIGINAL, RENAMED], 'PANDAS')).length, 1);
    const short = 'int solve(int a) { return a * 2; }';
    assert.deepStrictEqual(await findMatches([short, short], 'CPP'), []);
});

test('copies in Go are found, too', async () => {
    const code = 'func f(nums []int) int {\n    seen := map[int]bool{}\n    best := nums[0]\n    for i, x := range nums {\n        if seen[x] || i > 3 {\n            best = max(best, x*2+1)\n        } else {\n            seen[x] = true\n        }\n    }\n    return best\n}';
    const copy = code.replaceAll('seen', 'used').replaceAll('best', 'top').replaceAll('nums', 'a').replace('func f', '// mine\nfunc f');
    const other = 'func f(nums []int) int {\n    sort.Ints(nums)\n    return nums[len(nums)-1] - nums[0]\n}';
    const [match, ...rest] = await findMatches([code, copy, other], 'GO');
    assert.deepStrictEqual([match?.first, match?.second, match?.similarity, rest.length], [0, 1, 1, 0]);
});
