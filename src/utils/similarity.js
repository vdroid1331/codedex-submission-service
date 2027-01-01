// Finds solutions that look alike, like MOSS: https://theory.stanford.edu/~aiken/publications/papers/sigmod03.pdf
// Names, texts, numbers, comments and spaces don't matter, so renaming variables hides nothing.

const KEYWORDS = new Set(`
and as assert async auto await bool boolean break case catch chan char class const continue def defer del do double elif else enum except
extends false final finally float for from fun func function go if import in instanceof int is lambda let long namespace new None nonlocal not null nullptr or pass
private protected public raise range return select short sizeof static struct switch template this throw true True False try typedef
typename typeof undefined unsigned using vector map set void while with yield val var when object data sealed override init companion`.trim().split(/\s+/));

// In SQL, those are in any case
const SQL_KEYWORDS = new Set('select from where group by having order join left right full inner outer on using with as union all distinct over partition rows range case when then else end in exists not and or is null limit offset values insert update delete'.split(' '));

const BASH_KEYWORDS = new Set('if then elif else fi for while until do done case esac in function select local declare read echo printf cat grep sed awk gawk sort uniq cut paste tr head tail wc print getline next BEGIN END NR NF'.split(' '));

const COMMON = String.raw`(?<text>"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(?<number>\b\d[\w.]*)|(?<name>[A-Za-z_]\w*)|(?<sign>[-+*/%<>=!&|^]=|&&|\|\||<<|>>|\+\+|--|->|::|:=|[^\s\w])`;
// Texts in JavaScript and Go can have line breaks. C++ has no other use for a backtick
const C_LIKE = new RegExp(String.raw`(?<skip>//[^\n]*|/\*[\s\S]*?\*/|^[ \t]*(?:#include|#define|import|using)\b[^\n]*)|${COMMON.replace('(?<text>', '(?<text>`(?:\\\\.|[^`\\\\])*`|')}`, 'gm');
const PYTHON = new RegExp(String.raw`(?<skip>#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|^[ \t]*(?:import|from)\b[^\n]*)|${COMMON}`, 'gm');

// MySQL has comments with # too
const SQL = new RegExp(String.raw`(?<skip>--[^\n]*|#[^\n]*|/\*[\s\S]*?\*/)|${COMMON}`, 'gm');

// Quotes are left alone: a whole program for awk or sed is between them
const BASH = new RegExp(String.raw`(?<skip>(?:^|\s)#[^\n]*)|${COMMON.replace(/^.*?\|(?=\(\?<number>)/, '')}`, 'gm');

/** Tokens in a row that count as one piece. Shorter ones are in every program */
const PIECE = 10;
/** Of so many pieces in a row, at least one is kept */
const WINDOW = 4;
/** Less than this says nothing: there are only so many ways to write a short function */
const MIN_FINGERPRINTS = 15;
const MIN_SIMILARITY = 0.7;
const MAX_MATCHES = 200;

/** [{ kind, line }], where kind is a keyword, a sign, or what sort of thing is there. */
function toTokens(code, language) {
    const tokens = [];
    let line = 0, from = 0;
    const isSql = language === 'SQL' || language === 'MYSQL';
    const keywords = isSql ? SQL_KEYWORDS : language === 'BASH' ? BASH_KEYWORDS : KEYWORDS;
    const pattern = isSql ? SQL : language === 'BASH' ? BASH : ['PYTHON', 'PANDAS', 'PYTORCH'].includes(language) ? PYTHON : C_LIKE;
    for(const match of (isSql ? code.toLowerCase() : code).matchAll(pattern)) {
        for(; from < match.index; from++) if(code[from] === '\n') line++;
        const { skip, text, number, name, sign } = match.groups;
        if(skip !== undefined) continue;
        tokens.push({ kind: text ? 'T' : number ? 'N' : name ? (keywords.has(name) ? name : 'V') : sign, line });
    }
    return tokens;
}

/** FNV-1a. Good enough to tell pieces apart, and the same on every computer. */
function hash(text) {
    let value = 0x811c9dc5;
    for(let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
    return value >>> 0;
}

const toPieces = tokens => Array.from({ length: Math.max(tokens.length - PIECE + 1, 0) }, (_, i) => hash(tokens.slice(i, i + PIECE).map(({ kind }) => kind).join(' ')));

/** Winnowing: the smallest hash of each window. The same text gives the same ones, wherever it is. */
function toFingerprints(code, language) {
    const pieces = toPieces(toTokens(code, language));
    const kept = new Set();
    for(let i = 0; i < Math.max(pieces.length - WINDOW + 1, Math.min(pieces.length, 1)); i++) kept.add(Math.min(...pieces.slice(i, i + WINDOW)));
    return kept;
}

/**
 * Pairs of solutions that look alike, the most similar first: [{ first, second, similarity }], with
 * indexes of `codes`. What is in the starter code, or in many solutions, is not suspicious.
 */
async function findMatches(codes, language, starterCode = '') {
    const starter = toFingerprints(starterCode, language);
    const owners = new Map();
    const all = [];
    for(const [index, code] of codes.entries()) {
        // Others are waiting for this process, too
        if(index % 20 === 19) await new Promise(setImmediate);
        const prints = toFingerprints(code, language).difference(starter);
        all.push(prints);
        for(const print of prints) {
            const list = owners.get(print);
            if(list) list.push(index);
            else owners.set(print, [index]);
        }
    }

    const tooMany = Math.max(6, codes.length / 10);
    const shared = new Map();
    const sizes = new Array(codes.length).fill(0);
    let count = 0;
    for(const list of owners.values()) {
        if(list.length > tooMany) continue;
        for(const index of list) sizes[index]++;
        for(let i = 0; i < list.length; i++) for(let j = i + 1; j < list.length; j++) {
            const pair = list[i] * codes.length + list[j];
            shared.set(pair, (shared.get(pair) ?? 0) + 1);
        }
        if(++count % 5000 === 0) await new Promise(setImmediate);
    }

    const matches = [];
    for(const [pair, both] of shared) {
        const [first, second] = [Math.floor(pair / codes.length), pair % codes.length];
        const similarity = 2 * both / (sizes[first] + sizes[second]);
        if(both >= MIN_FINGERPRINTS && similarity >= MIN_SIMILARITY) matches.push({ first, second, similarity });
    }
    return matches.sort((a, b) => b.similarity - a.similarity).slice(0, MAX_MATCHES);
}

/** For both programs, the lines that are part of something the other has too. */
function findSharedLines(codes, language) {
    const tokens = codes.map(code => toTokens(code, language));
    const pieces = tokens.map(toPieces);
    return tokens.map((own, side) => {
        const others = new Set(pieces[1 - side]);
        const lines = new Set();
        pieces[side].forEach((piece, i) => {
            if(others.has(piece)) for(const { line } of own.slice(i, i + PIECE)) lines.add(line);
        });
        return [...lines].sort((a, b) => a - b);
    });
}

module.exports = { findMatches, findSharedLines };
