import { IOS } from '../../constants.js'
import { getXmlAttributes } from '../../attributes.js'
import type { TreeNode } from '../../tree.js'
import type { AttributeName } from './attributes.js'
import { predicateError } from './error.js'
import type { Expression, Predicate, Value } from './parser.js'

/**
 * Whether an element matches a predicate, the way `NSPredicate` decides it
 * for WebDriverAgent. Measured on 2027-01-02 against Appium (XCUITest) on
 * an iOS 27.2 simulator, see `PLAN.md`:
 * - `true` and `YES` are the number 1, `false` and `NO` are 0: `visible == 1`
 *   is `visible == true`
 * - a text is never equal to a number: `value == 1` finds nothing, `value ==
 *   "1"` does
 * - a comparison with an attribute that the element does not have (`nil`)
 *   is false, apart from `== nil` and `!= ...`
 */

export interface Screen {
    width: number
    height: number
}

/**
 * an element with what a predicate needs to read its attributes
 */
export interface Subject {
    node: TreeNode
    /**
     * the place of the element among the children of its parent
     */
    index: number
    screen?: Screen
}

const values = new WeakMap<TreeNode, Partial<Record<AttributeName, Value>>>()

const toBoolean = (value: string | undefined) => (value === 'true' ? 1 : 0)

/**
 * The attributes of an element as WebDriverAgent has them: what
 * `getAttribute()` returns and the XML of XCUITest shows, a text as a text
 * and a state as 1 or 0.
 */
function readAttributes ({ node, index, screen }: Subject): Partial<Record<AttributeName, Value>> {
    let found = values.get(node)
    if (!found) {
        const xml = getXmlAttributes(node, IOS, index, screen)
        found = {
            name: xml.name ?? null,
            label: xml.label ?? null,
            value: xml.value ?? null,
            type: xml.type ?? null,
            placeholderValue: xml.placeholderValue ?? null,
            enabled: toBoolean(xml.enabled),
            visible: toBoolean(xml.visible),
            selected: node.selected ? 1 : 0,
            focused: node.focused ? 1 : 0
        }
        values.set(node, found)
    }
    return found
}

/**
 * a text as a number, as `intValue` and `doubleValue` of `NSString`: the
 * number that the text starts with, else 0
 */
function numberOf (text: string, whole: boolean) {
    const match = (whole ? /^\s*[+-]?\d+/ : /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/).exec(text)
    return match ? Number(match[0]) : 0
}

/**
 * `boolValue` of `NSString`: true for a text that starts with `Y`, `y`,
 * `T`, `t` or a digit from 1 to 9
 */
const booleanOf = (text: string) => (/^\s*[+-]?0*[YyTt1-9]/.test(text) ? 1 : 0)

function readPart (value: Value, part: string): Value {
    if (value === null || Array.isArray(value)) {
        return null
    }
    if (typeof value === 'string') {
        switch (part) {
        case 'length': return value.length
        case 'lowercaseString': return value.toLowerCase()
        case 'uppercaseString': return value.toUpperCase()
        case 'capitalizedString': return value.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
        case 'intValue': case 'integerValue': return numberOf(value, true)
        case 'doubleValue': case 'floatValue': return numberOf(value, false)
        default: return booleanOf(value)
        }
    }
    switch (part) {
    case 'intValue': case 'integerValue': return Math.trunc(value)
    case 'boolValue': return value !== 0 ? 1 : 0
    case 'stringValue': return String(value)
    default: return value
    }
}

const FUNCTIONS: Record<string, (value: Value) => Value> = {
    lowercase: (value) => (typeof value === 'string' ? value.toLowerCase() : null),
    uppercase: (value) => (typeof value === 'string' ? value.toUpperCase() : null),
    abs: (value) => (typeof value === 'number' ? Math.abs(value) : null),
    sqrt: (value) => (typeof value === 'number' ? Math.sqrt(value) : null),
    floor: (value) => (typeof value === 'number' ? Math.floor(value) : null),
    ceiling: (value) => (typeof value === 'number' ? Math.ceil(value) : null),
    trunc: (value) => (typeof value === 'number' ? Math.trunc(value) : null),
    exp: (value) => (typeof value === 'number' ? Math.exp(value) : null),
    ln: (value) => (typeof value === 'number' ? Math.log(value) : null),
    log: (value) => (typeof value === 'number' ? Math.log10(value) : null)
}

/**
 * Whether a value is a whole number for `NSPredicate`, which divides two
 * of them without a rest: `7 / 2` is 3.
 */
function isWhole (expression: Expression): boolean {
    switch (expression.kind) {
    case 'value':
        return expression.whole === true
    case 'sum':
        return expression.operator !== '**' && isWhole(expression.left) && isWhole(expression.right)
    case 'attribute':
        return expression.part ? ['length', 'intValue', 'integerValue'].includes(expression.part) : expression.name === 'index'
    default:
        return false
    }
}

function valueOf (expression: Expression, subject: Subject): Value {
    switch (expression.kind) {
    case 'value':
        return expression.value
    case 'list':
        return expression.items.map((item) => valueOf(item, subject))
    case 'attribute': {
        if (expression.name === 'rect') {
            return subject.node.rect[expression.part as 'x' | 'y' | 'width' | 'height']
        }
        // not kept with the element: it is 0 for the element of a chained selector
        const value = expression.name === 'index' ? subject.index : readAttributes(subject)[expression.name] ?? null
        return expression.part ? readPart(value, expression.part) : value
    }
    case 'function':
        return FUNCTIONS[expression.name](valueOf(expression.args[0], subject))
    default: {
        const left = valueOf(expression.left, subject)
        const right = valueOf(expression.right, subject)
        if (typeof left !== 'number' || typeof right !== 'number') {
            return null
        }
        switch (expression.operator) {
        case '+': return left + right
        case '-': return left - right
        case '*': return left * right
        case '/': return isWhole(expression.left) && isWhole(expression.right) ? Math.trunc(left / right) : left / right
        default: return left ** right
        }
    }
    }
}

interface Options {
    anyCase: boolean
    anyAccent: boolean
}

/**
 * a text as `[c]` and `[d]` compare it: without its case, without its
 * accents
 */
function fold (text: string, { anyCase, anyAccent }: Options) {
    let folded = text
    if (anyAccent) {
        folded = folded.normalize('NFD').replace(/\p{M}/gu, '')
    }
    return anyCase ? folded.toLowerCase() : folded
}

function isEqual (left: Value, right: Value, options: Options): boolean {
    if (left === null || right === null) {
        return left === right
    }
    if (Array.isArray(left) || Array.isArray(right)) {
        return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
            left.every((item, index) => isEqual(item, right[index], options))
    }
    if (typeof left === 'string' && typeof right === 'string') {
        return fold(left, options) === fold(right, options)
    }
    return left === right
}

/**
 * the order of two values, `undefined` for two that have none: a text and
 * a number, or a value that is not there
 */
function order (left: Value, right: Value, options: Options): number | undefined {
    if (typeof left === 'number' && typeof right === 'number') {
        return left - right
    }
    if (typeof left === 'string' && typeof right === 'string') {
        const a = fold(left, options)
        const b = fold(right, options)
        return a < b ? -1 : a > b ? 1 : 0
    }
    return undefined
}

const regExps = new Map<string, RegExp>()

/**
 * the escapes with a letter or a digit that mean the same in ICU and in
 * JavaScript
 */
const SAME_ESCAPES = 'sSnrtfpPuxck0123456789'

/**
 * A word character of ICU: any letter, mark or digit. In JavaScript `\w`
 * and `\d` are the ASCII ones only, also with the `u` flag.
 */
const WORD = '\\p{L}\\p{N}\\p{M}_'
const VERTICAL = '\\n\\x0B\\f\\r\\x85\\u2028\\u2029'

/**
 * the escapes that ICU reads wider than JavaScript, outside a class and as
 * a part of one
 */
const WIDER_ESCAPES: Record<string, [outside: string, inClass?: string]> = {
    d: ['\\p{Nd}', '\\p{Nd}'],
    D: ['\\P{Nd}', '\\P{Nd}'],
    w: [`[${WORD}]`, WORD],
    W: [`[^${WORD}]`],
    v: [`[${VERTICAL}]`, VERTICAL],
    b: [`(?:(?<=[${WORD}])(?![${WORD}])|(?<![${WORD}])(?=[${WORD}]))`],
    B: [`(?:(?<=[${WORD}])(?=[${WORD}])|(?<![${WORD}])(?![${WORD}]))`]
}

/**
 * the POSIX classes of ICU (`[[:alpha:]]`) as what JavaScript has
 */
const POSIX_CLASSES: Record<string, string> = {
    alpha: '\\p{L}', digit: '\\p{Nd}', alnum: '\\p{L}\\p{N}', upper: '\\p{Lu}', lower: '\\p{Ll}', space: '\\s', punct: '\\p{P}', xdigit: '0-9A-Fa-f'
}

const escapeRegExp = (value: string, inClass: boolean) => value.replace(inClass ? /[\\^$.*+?()[\]{}|/-]/g : /[\\^$.*+?()[\]{}|/]/g, '\\$&')

/**
 * A regular expression of ICU as one of JavaScript with the `u` flag.
 * What only ICU has is translated (`\A`, `\z`, `\Z`, `\Q...\E`, `\x{41}`,
 * `[[:alpha:]]`, a backslash before a character that needs none).
 * @param spaced  the flag `(?x)`: the expression is written with white space
 *                and comments
 * @throws a sentence that says what JavaScript does not have
 */
function fromIcu (pattern: string, spaced = false): string {
    let out = ''
    let inClass = false
    for (let index = 0; index < pattern.length; index++) {
        const char = pattern[index]
        // `(?x)`: white space and a comment from `#` to the end of the line are not of the expression
        if (spaced && !inClass && (/\s/.test(char) || char === '#')) {
            if (char === '#') {
                const end = pattern.indexOf('\n', index)
                index = end === -1 ? pattern.length : end
            }
            continue
        }
        if (char === '\\' && index + 1 < pattern.length) {
            const next = pattern[++index]
            if (next === 'Q') {
                const close = pattern.indexOf('\\E', index + 1)
                out += escapeRegExp(pattern.slice(index + 1, close === -1 ? pattern.length : close), inClass)
                index = close === -1 ? pattern.length : close + 1
            } else if (next === 'E') {
                // the end of a `\Q` that was not opened is nothing
            } else if (next === 'A' && !inClass) {
                out += '(?<![\\s\\S])'
            } else if (next === 'z' && !inClass) {
                out += '(?![\\s\\S])'
            } else if (next === 'Z' && !inClass) {
                out += '(?=\\n?(?![\\s\\S]))'
            } else if (next === 'x' && pattern[index + 1] === '{') {
                out += '\\u'
            } else if (Object.hasOwn(WIDER_ESCAPES, next)) {
                const wider = WIDER_ESCAPES[next][inClass ? 1 : 0]
                if (wider === undefined) {
                    throw new Error(`the escape "\\${next}" is not supported in a class ("[...]")`)
                }
                out += wider
            } else if (/[A-Za-z0-9]/.test(next)) {
                if (!SAME_ESCAPES.includes(next)) {
                    throw new Error(`the escape "\\${next}" is not supported`)
                }
                out += `\\${next}`
            } else {
                // ICU takes a backslash before any other character, JavaScript only before some
                out += /[\^$\\.*+?()[\]{}|/]/.test(next) || (inClass && next === '-') ? `\\${next}` : next
            }
            continue
        }
        // `[[:alpha:]]`, and `[:alpha:]` that is a class by itself
        if (char === '[' && pattern[index + 1] === ':') {
            const close = pattern.indexOf(':]', index + 2)
            const name = close === -1 ? '' : pattern.slice(index + 2, close)
            if (!Object.hasOwn(POSIX_CLASSES, name)) {
                throw new Error(`the class "${pattern.slice(index, close === -1 ? index + 2 : close + 2)}" is not supported`)
            }
            out += inClass ? POSIX_CLASSES[name] : `[${POSIX_CLASSES[name]}]`
            index = close + 1
            continue
        }
        if (char === '[' && !inClass) {
            inClass = true
        } else if (char === ']' && inClass) {
            inClass = false
        }
        out += char
    }
    return out
}

/**
 * A regular expression of `MATCHES` (ICU) as one of JavaScript that has to
 * match the whole text. The flags at the start of the pattern (`(?i)`,
 * `(?s)`) become flags of the expression.
 * @throws `invalid selector` for an expression that JavaScript can not
 *         read: it never finds nothing in silence for what ICU can read
 */
export function toRegExp (pattern: string, anyCase: boolean, text: string, at?: number): RegExp {
    const key = `${anyCase ? 'i' : '-'}${pattern}`
    let found = regExps.get(key)
    if (!found) {
        let source = pattern
        const flags = new Set<string>(anyCase ? ['i', 'u'] : ['u'])
        let spaced = false
        try {
            for (;;) {
                const inline = /^\^?\(\?([a-zA-Z]+)\)/.exec(source)
                if (!inline) {
                    break
                }
                for (const flag of inline[1]) {
                    if (flag === 'i' || flag === 'm' || flag === 's') {
                        flags.add(flag)
                    } else if (flag === 'x') {
                        spaced = true
                    } else if (flag !== 'u' && flag !== 'w') {
                        // `u` and `w` change how words are found, not what the expression means here
                        throw new Error(`the flag "(?${flag})" is not supported`)
                    }
                }
                source = source.slice(0, inline[0].startsWith('^') ? 1 : 0) + source.slice(inline[0].length)
            }
            // the whole text, also with `(?m)`, which makes `^` and `$` the ends of a line
            found = new RegExp(`(?<![\\s\\S])(?:${fromIcu(source, spaced)})(?![\\s\\S])`, [...flags].join(''))
        } catch (error) {
            throw predicateError(
                text,
                `the regular expression "${pattern}" of MATCHES can not be read: ${(error as Error).message}. ` +
                'The expression is read as one of JavaScript, which does not have all of ICU',
                at
            )
        }
        if (regExps.size > 500) {
            regExps.clear()
        }
        regExps.set(key, found)
    }
    return found
}

type LikePart = { any: true } | { one: true } | { char: string }

const likePatterns = new Map<string, LikePart[]>()

/**
 * the pattern of `LIKE`: `*` is any text, `?` is one character, a
 * backslash before a character makes it the character itself
 */
function readLike (pattern: string): LikePart[] {
    let parts = likePatterns.get(pattern)
    if (!parts) {
        parts = []
        const chars = Array.from(pattern)
        for (let index = 0; index < chars.length; index++) {
            const char = chars[index]
            if (char === '\\' && index + 1 < chars.length) {
                parts.push({ char: chars[++index] })
            } else if (char === '*') {
                // two `*` in a row are one
                if (!('any' in (parts[parts.length - 1] ?? {}))) {
                    parts.push({ any: true })
                }
            } else {
                parts.push(char === '?' ? { one: true } : { char })
            }
        }
        if (likePatterns.size > 500) {
            likePatterns.clear()
        }
        likePatterns.set(pattern, parts)
    }
    return parts
}

/**
 * Whether the whole text matches a pattern of `LIKE`. A character is a
 * code point, so `?` is also one emoji.
 *
 * Not with a regular expression: the pattern can be a text of the app
 * (`name LIKE label`), and this takes at most the length of the text times
 * that of the pattern, whatever the pattern is.
 */
function isLike (text: string, pattern: string, anyCase: boolean): boolean {
    // Character by character, and not on texts in lower case: "İ" is two characters in lower case, and
    // "Σ" and "ς" are only the same in upper case.
    const same = (a: string, b: string) => a === b || (anyCase && (a.toLowerCase() === b.toLowerCase() || a.toUpperCase() === b.toUpperCase()))
    const parts = readLike(pattern)
    const chars = Array.from(text)
    let at = 0
    let part = 0
    // the last `*` and where in the text it was tried
    let star = -1
    let starAt = 0
    while (at < chars.length) {
        const current = parts[part]
        if (current && 'any' in current) {
            star = part++
            starAt = at
        } else if (current && ('one' in current || same(current.char, chars[at]))) {
            at++
            part++
        } else if (star !== -1) {
            // the `*` takes one character more
            part = star + 1
            at = ++starAt
        } else {
            return false
        }
    }
    while (part < parts.length && 'any' in parts[part]) {
        part++
    }
    return part === parts.length
}

const EXACT: Options = { anyCase: false, anyAccent: false }

/**
 * A text with something in it. `NSString` finds an empty text in no text:
 * `name CONTAINS ""`, `name BEGINSWITH ""` and `name LIKE ""` are false
 * for every element, also for one with an empty name.
 */
const isText = (value: Value): value is string => typeof value === 'string' && value !== ''

type Comparison = Extract<Predicate, { kind: 'comparison' }>

function compare (comparison: Comparison, subject: Subject, text: string): boolean {
    const left = valueOf(comparison.left, subject)
    const right = valueOf(comparison.right, subject)
    const options = comparison
    switch (comparison.operator) {
    case '==':
        return isEqual(left, right, options)
    case '!=':
        return !isEqual(left, right, options)
    case '<': case '>': case '<=': case '>=': {
        const result = order(left, right, options)
        if (result === undefined) {
            return false
        }
        return comparison.operator === '<' ? result < 0 : comparison.operator === '>' ? result > 0 : comparison.operator === '<=' ? result <= 0 : result >= 0
    }
    case 'BETWEEN': {
        // the parser takes a list of two values only
        if (!Array.isArray(right)) {
            return false
        }
        // the two values in any order: `BETWEEN {100, 0}` is `BETWEEN {0, 100}`
        const first = order(left, right[0], options)
        const second = order(left, right[1], options)
        return first !== undefined && second !== undefined && ((first >= 0 && second <= 0) || (first <= 0 && second >= 0))
    }
    case 'IN':
        if (Array.isArray(right)) {
            // `[c]` and `[d]` do nothing for a list, and a value that is not there is in no list
            return left !== null && right.some((item) => isEqual(left, item, EXACT))
        }
        // `"ogi" IN name`: the text is in the other text
        return isText(left) && isText(right) && fold(right, options).includes(fold(left, options))
    case 'CONTAINS':
        if (Array.isArray(left)) {
            return left.some((item) => isEqual(item, right, options))
        }
        return isText(left) && isText(right) && fold(left, options).includes(fold(right, options))
    case 'BEGINSWITH':
        return isText(left) && isText(right) && fold(left, options).startsWith(fold(right, options))
    case 'ENDSWITH':
        return isText(left) && isText(right) && fold(left, options).endsWith(fold(right, options))
    case 'LIKE':
        return typeof left === 'string' && isText(right) &&
            isLike(fold(left, { anyCase: false, anyAccent: options.anyAccent }), fold(right, { anyCase: false, anyAccent: options.anyAccent }), options.anyCase)
    default: {
        if (typeof left !== 'string' || !isText(right)) {
            return false
        }
        // `[d]` takes the accents from both, as for `LIKE`. The expression is always one that is written
        // out in the string, see the parser: a text of the app is never run as a regular expression.
        const accents = { anyCase: false, anyAccent: options.anyAccent }
        return toRegExp(fold(right, accents), options.anyCase, text).test(fold(left, accents))
    }
    }
}

/**
 * Whether an element matches a predicate.
 * @param text  the predicate string, for an error
 * @throws `invalid selector` for a regular expression that can not be read
 */
export function matches (predicate: Predicate, subject: Subject, text: string): boolean {
    switch (predicate.kind) {
    case 'constant':
        return predicate.value
    case 'not':
        return !matches(predicate.item, subject, text)
    case 'and':
        return predicate.items.every((item) => matches(item, subject, text))
    case 'or':
        return predicate.items.some((item) => matches(item, subject, text))
    default:
        return compare(predicate, subject, text)
    }
}
