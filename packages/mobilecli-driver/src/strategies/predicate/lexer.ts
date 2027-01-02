import { predicateError } from './error.js'

/**
 * The words of a predicate string: texts, numbers, names and symbols, as
 * the format string of `NSPredicate` has them.
 */

export type TokenType = 'string' | 'number' | 'name' | 'symbol' | 'end'

export interface Token {
    type: TokenType
    /**
     * the token as it is written in the string
     */
    text: string
    /**
     * the text of a string without its quotes and escapes, the number of a
     * number
     */
    value?: string | number
    /**
     * where the token starts in the string
     */
    at: number
}

/**
 * the longest first: `==` is not two times `=`
 */
const SYMBOLS = [
    '**', '==', '!=', '<>', '<=', '=<', '>=', '=>', '&&', '||',
    '=', '<', '>', '!', '(', ')', '{', '}', ',', '+', '-', '*', '/', '[', ']', '.'
]

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', 0: '\0' }

const NUMBER = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/

/**
 * The text between two quotes, with the escapes of `NSPredicate`: `\"`,
 * `\'`, `\\`, `\n`, `\t`, `\r`, `\uXXXX` and `\xXX`. Any other character
 * after a backslash is that character.
 * @return the text and the index after the closing quote
 */
function readString (text: string, start: number): { value: string, end: number } {
    const open = text[start]
    let value = ''
    let index = start + 1
    while (index < text.length) {
        const char = text[index]
        if (char === open) {
            return { value, end: index + 1 }
        }
        if (char !== '\\') {
            value += char
            index++
            continue
        }
        const next = text[index + 1]
        if (next === undefined) {
            break
        }
        const hex = next === 'u' ? /^[0-9a-fA-F]{4}/.exec(text.slice(index + 2)) : next === 'x' ? /^[0-9a-fA-F]{2}/.exec(text.slice(index + 2)) : null
        if (hex) {
            value += String.fromCharCode(parseInt(hex[0], 16))
            index += 2 + hex[0].length
            continue
        }
        value += ESCAPES[next] ?? next
        index += 2
    }
    throw predicateError(text, `the text that starts with ${open} has no closing ${open}`, start)
}

function readNumber (raw: string) {
    if (/^0[xX]/.test(raw)) {
        return parseInt(raw.slice(2), 16)
    }
    if (/^0[bB]/.test(raw)) {
        return parseInt(raw.slice(2), 2)
    }
    if (/^0[oO]/.test(raw)) {
        return parseInt(raw.slice(2), 8)
    }
    return Number(raw)
}

/**
 * Split a predicate string into its tokens. The last one is of the type
 * `end`.
 * @throws `invalid selector` for a text without its closing quote, and for
 *         what `NSPredicate` only takes from code: a `%@` or a `$variable`
 */
export function tokenize (text: string): Token[] {
    const tokens: Token[] = []
    let index = 0
    while (index < text.length) {
        const char = text[index]
        if (/\s/.test(char)) {
            index++
            continue
        }
        if (char === '"' || char === "'") {
            const { value, end } = readString(text, index)
            tokens.push({ type: 'string', text: text.slice(index, end), value, at: index })
            index = end
            continue
        }
        const rest = text.slice(index)
        const number = NUMBER.exec(rest)
        // `.5` is a number, the dot of `rect.x` is not
        if (number && (char !== '.' || tokens[tokens.length - 1]?.type !== 'name' || /\s/.test(text[index - 1]))) {
            tokens.push({ type: 'number', text: number[0], value: readNumber(number[0]), at: index })
            index += number[0].length
            continue
        }
        // `#name` is a name that is also a word of the language
        const name = NAME.exec(char === '#' ? rest.slice(1) : rest)
        if (name) {
            const length = name[0].length + (char === '#' ? 1 : 0)
            tokens.push({ type: 'name', text: text.slice(index, index + length), value: name[0], at: index })
            index += length
            continue
        }
        if (char === '%') {
            throw predicateError(text, `"${rest.slice(0, 2)}" is a place for a value that only code can fill in. Write the value itself, a text between quotes`, index)
        }
        if (char === '$') {
            const subquery = /\bSUBQUERY\b/i.exec(text)
            if (subquery) {
                throw predicateError(text, 'SUBQUERY is for a list, and an attribute of an element is one value', subquery.index)
            }
            throw predicateError(text, 'a variable ("$name") is not supported: a predicate string has no values for it. Write the value itself', index)
        }
        if (char === '@') {
            throw predicateError(
                text,
                tokens[tokens.length - 1]?.text === '.'
                    ? `"${rest.slice(0, 1 + (NAME.exec(rest.slice(1))?.[0].length ?? 0))}" is for a list, and an attribute of an element is one value`
                    : 'a text is written between quotes, without "@" before it',
                index
            )
        }
        const symbol = SYMBOLS.find((candidate) => rest.startsWith(candidate))
        if (!symbol) {
            throw predicateError(text, `the character "${char}" is not of a predicate`, index)
        }
        tokens.push({ type: 'symbol', text: symbol, at: index })
        index += symbol.length
    }
    tokens.push({ type: 'end', text: '', at: text.length })
    return tokens
}
