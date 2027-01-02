import { RECT_PARTS, SUPPORTED_ATTRIBUTES, resolveAttribute, type AttributeName } from './attributes.js'
import { listOf, predicateError } from './error.js'
import { toRegExp } from './evaluate.js'
import { tokenize, type Token } from './lexer.js'

/**
 * The parser of a predicate string: the format string of `NSPredicate`,
 * which WebDriverAgent hands to Apple's own parser. The driver reads the
 * part of that language that says something about one element:
 * - comparisons: `==` (`=`), `!=` (`<>`), `<`, `>`, `<=` (`=<`), `>=` (`=>`),
 *   `BETWEEN {a, b}` and `IN {a, b, ...}`
 * - texts: `BEGINSWITH`, `ENDSWITH`, `CONTAINS`, `LIKE` (`*` and `?`) and
 *   `MATCHES` (a regular expression), each with `[c]` (any case) and `[d]`
 *   (any accent)
 * - `AND` (`&&`), `OR` (`||`), `NOT` (`!`), brackets, `TRUEPREDICATE` and
 *   `FALSEPREDICATE`
 * - values: a text between quotes, a number, `true`/`false`/`YES`/`NO`,
 *   `nil`, an attribute (`name`, `rect.x`, `name.length`), a sum (`+`, `-`,
 *   `*`, `/`, `**`) and the functions of `FUNCTIONS`
 * The words of the language are read in any case (`and`, `Contains`).
 *
 * Not read, as an element has no list to use them on: `ANY`, `ALL`, `NONE`,
 * `SOME`, `SUBQUERY()`, `@count` and the like. Nor what only code can use:
 * `%@`, `$variable`, `FUNCTION()` and `CAST()`.
 */

export type Value = string | number | null | Value[]

/**
 * what is read from an attribute after a dot: `name.length`
 */
export const TEXT_PARTS = ['length', 'lowercaseString', 'uppercaseString', 'capitalizedString', 'intValue', 'integerValue', 'doubleValue', 'floatValue', 'boolValue'] as const
export const NUMBER_PARTS = ['intValue', 'integerValue', 'doubleValue', 'floatValue', 'boolValue', 'stringValue'] as const

/**
 * the functions of a value, with how many values they take
 */
export const FUNCTIONS: Record<string, number> = {
    lowercase: 1, uppercase: 1, abs: 1, sqrt: 1, floor: 1, ceiling: 1, trunc: 1, exp: 1, ln: 1, log: 1
}

export type Expression =
    {
        kind: 'value'
        value: Value
        /**
         * a number that is written without a dot: `7 / 2` is 3, `7.0 / 2` is 3.5
         */
        whole?: boolean
    } |
    { kind: 'attribute', name: AttributeName, part?: string, written: string } |
    { kind: 'list', items: Expression[] } |
    { kind: 'function', name: string, args: Expression[] } |
    { kind: 'sum', operator: '+' | '-' | '*' | '/' | '**', left: Expression, right: Expression }

export type Operator = '==' | '!=' | '<' | '>' | '<=' | '>=' | 'BETWEEN' | 'IN' | 'CONTAINS' | 'BEGINSWITH' | 'ENDSWITH' | 'LIKE' | 'MATCHES'

export type Predicate =
    { kind: 'and' | 'or', items: Predicate[] } |
    { kind: 'not', item: Predicate } |
    { kind: 'constant', value: boolean } |
    {
        kind: 'comparison'
        operator: Operator
        /**
         * `[c]`: any case, `[d]`: any accent
         */
        anyCase: boolean
        anyAccent: boolean
        left: Expression
        right: Expression
        /**
         * the comparison as it is written, for an error
         */
        written: string
    }

const SYMBOL_OPERATORS: Record<string, Operator> = {
    '==': '==', '=': '==', '!=': '!=', '<>': '!=', '<': '<', '>': '>', '<=': '<=', '=<': '<=', '>=': '>=', '=>': '>='
}
const WORD_OPERATORS: Operator[] = ['BETWEEN', 'IN', 'CONTAINS', 'BEGINSWITH', 'ENDSWITH', 'LIKE', 'MATCHES']
const OPERATOR_NAMES = ['==', '!=', '<', '>', '<=', '>=', ...WORD_OPERATORS]

const FOR_LISTS = ['ANY', 'ALL', 'NONE', 'SOME', 'SUBQUERY', 'FIRST', 'LAST', 'SIZE']
const FOR_CODE = ['FUNCTION', 'CAST', 'TERNARY']
const LIST_FUNCTIONS = ['sum', 'count', 'min', 'max', 'average', 'median', 'mode', 'stddev']

class Parser {
    #tokens: Token[]
    #index = 0

    constructor (private text: string) {
        this.#tokens = tokenize(text)
    }

    get #token () {
        return this.#tokens[this.#index]
    }

    #word (token = this.#token) {
        return token.type === 'name' && !token.text.startsWith('#') ? token.text.toUpperCase() : undefined
    }

    #isSymbol (...symbols: string[]) {
        return this.#token.type === 'symbol' && symbols.includes(this.#token.text)
    }

    #found (token = this.#token) {
        return token.type === 'end' ? 'the end of the string' : `"${token.text}"`
    }

    #error (reason: string, token = this.#token) {
        return predicateError(this.text, reason, token.at)
    }

    parse (): Predicate {
        if (this.#token.type === 'end') {
            throw predicateError(this.text, 'it is empty. Write a comparison, such as: label == "Login"')
        }
        const predicate = this.#or()
        if (this.#tokens[this.#index].type !== 'end') {
            throw this.#error(
                this.#isSymbol(')')
                    ? 'this ")" has no "(" before it'
                    : `expected AND, OR or the end of the string after a comparison, found ${this.#found()}`
            )
        }
        return predicate
    }

    #or (): Predicate {
        const items = [this.#and()]
        while (this.#word() === 'OR' || this.#isSymbol('||')) {
            this.#index++
            this.#needsComparison('OR')
            items.push(this.#and())
        }
        return items.length === 1 ? items[0] : { kind: 'or', items }
    }

    #and (): Predicate {
        const items = [this.#not()]
        while (this.#word() === 'AND' || this.#isSymbol('&&')) {
            this.#index++
            this.#needsComparison('AND')
            items.push(this.#not())
        }
        return items.length === 1 ? items[0] : { kind: 'and', items }
    }

    /**
     * an `AND`, `OR` or `NOT` with nothing after it
     */
    #needsComparison (word: string) {
        if (this.#token.type === 'end' || this.#isSymbol(')')) {
            throw this.#error(`expected a comparison after ${word}, such as: label == "Login", found ${this.#found()}`)
        }
    }

    #not (): Predicate {
        if (this.#word() === 'NOT' || this.#isSymbol('!')) {
            this.#index++
            this.#needsComparison('NOT')
            return { kind: 'not', item: this.#not() }
        }
        return this.#primary()
    }

    #primary (): Predicate {
        const word = this.#word()
        if (word === 'TRUEPREDICATE' || word === 'FALSEPREDICATE') {
            this.#index++
            return { kind: 'constant', value: word === 'TRUEPREDICATE' }
        }
        if (!this.#isSymbol('(')) {
            return this.#comparison()
        }
        /**
         * A bracket opens a predicate (`(a == 1 OR b == 2)`) or a value
         * (`(1 + 2) * 3 == 9`). The predicate is tried first. Of two
         * errors, the one that got furthest in the string says most.
         */
        const start = this.#index
        let first: (Error & { at?: number }) | undefined
        try {
            this.#index++
            const predicate = this.#or()
            if (!this.#isSymbol(')')) {
                throw this.#error(
                    this.#token.type === 'end'
                        ? 'a "(" has no ")" after it'
                        : `expected AND, OR or ")" after a comparison, found ${this.#found()}`
                )
            }
            this.#index++
            // `(1 + 2) * 3 == 9`: the bracket was a value
            if (this.#operatorAhead() || this.#isSymbol('+', '-', '*', '/', '**')) {
                throw this.#error('a comparison between brackets can not be compared')
            }
            return predicate
        } catch (error) {
            first = Object.assign(error as Error, { at: this.#token.at })
        }
        this.#index = start
        try {
            return this.#comparison()
        } catch (error) {
            throw this.#token.at > (first.at ?? 0) ? error : first
        }
    }

    #operatorAhead () {
        return (this.#token.type === 'symbol' && Object.hasOwn(SYMBOL_OPERATORS, this.#token.text)) ||
            WORD_OPERATORS.includes(this.#word() as Operator)
    }

    #comparison (): Predicate {
        const start = this.#token
        const left = this.#expression('before an operator')
        const operatorToken = this.#token
        const word = this.#word()
        let operator: Operator | undefined
        if (operatorToken.type === 'symbol' && Object.hasOwn(SYMBOL_OPERATORS, operatorToken.text)) {
            operator = SYMBOL_OPERATORS[operatorToken.text]
        } else if (WORD_OPERATORS.includes(word as Operator)) {
            operator = word as Operator
        }
        if (!operator) {
            throw this.#error(this.#noOperator(left))
        }
        this.#index++
        const { anyCase, anyAccent } = this.#options(operatorToken)
        const rightToken = this.#token
        const right = this.#expression(`after ${operatorToken.text}`)
        const end = this.#tokens[this.#index - 1]
        // what is wrong with a value that is written out is known here, before a look at the screen
        if (operator === 'BETWEEN' && (right.kind !== 'list' || right.items.length !== 2)) {
            throw this.#error(`BETWEEN takes a list of two values, as in: ${this.text.slice(start.at, operatorToken.at).trim()} BETWEEN {0, 100}`, rightToken)
        }
        if (operator === 'MATCHES') {
            // A regular expression can take very long on a text that is made for it, and JavaScript can not
            // stop one. So a text of the app (`value MATCHES label`) is never run as an expression.
            if (right.kind !== 'value') {
                throw this.#error(
                    'the regular expression of MATCHES has to be written out as a text between quotes, as in: name MATCHES "row-[0-9]+". ' +
                    'A value of an element is not run as a regular expression',
                    rightToken
                )
            }
            if (typeof right.value === 'string') {
                toRegExp(right.value, anyCase, this.text, rightToken.at)
            }
        }
        return {
            kind: 'comparison',
            operator,
            anyCase,
            anyAccent,
            left,
            right,
            written: this.text.slice(start.at, end.at + end.text.length)
        }
    }

    /**
     * why there is no operator after a value
     */
    #noOperator (left: Expression) {
        const word = this.#word()
        if (word === 'NOT') {
            return 'NOT is written before a comparison, not inside it: NOT (name CONTAINS "a")'
        }
        if (this.#token.type === 'end' || word === 'AND' || word === 'OR' || this.#isSymbol('&&', '||', ')')) {
            const example = left.kind === 'attribute' && SUPPORTED_ATTRIBUTES[left.name].kind === 'boolean' && !left.part
                ? `${left.written} == 1`
                : 'label == "Login"'
            return `a value alone is not a comparison: expected an operator (${OPERATOR_NAMES.join(', ')}) after it, found ${this.#found()}. Write it as: ${example}`
        }
        if (this.#token.type === 'name' || this.#token.type === 'symbol') {
            return `${this.#found()} is not an operator. The operators are ${listOf(OPERATOR_NAMES)}`
        }
        return `expected an operator (${OPERATOR_NAMES.join(', ')}) after a value, found ${this.#found()}`
    }

    /**
     * `[c]`, `[d]` or `[cd]` after an operator. `NSPredicate` also has `[n]`
     * (the texts as they are), and `[l]` and `[w]`, which change nothing
     * for the texts of an element.
     */
    #options (operator: Token) {
        let anyCase = false
        let anyAccent = false
        if (!this.#isSymbol('[')) {
            return { anyCase, anyAccent }
        }
        const open = this.#token
        this.#index++
        const letters = this.#token.type === 'name' ? this.#token.text : ''
        if (letters) {
            this.#index++
        }
        // `NSPredicate` takes any letter here, and only knows `c`, `d`, `n`, `l` and `w`
        if (!this.#isSymbol(']') || !/^[a-z]+$/i.test(letters)) {
            throw this.#error(
                `the options of ${operator.text} are written as [c] (any case), [d] (any accent) or [cd], found "${this.text.slice(open.at, this.#token.at + this.#token.text.length)}"`,
                open
            )
        }
        this.#index++
        // `[n]` compares the texts as they are, whatever comes with it
        const asIs = /n/i.test(letters)
        anyCase = !asIs && /c/i.test(letters)
        anyAccent = !asIs && /d/i.test(letters)
        return { anyCase, anyAccent }
    }

    #expression (where: string): Expression {
        let left = this.#product(where)
        while (this.#isSymbol('+', '-')) {
            const operator = this.#token.text as '+' | '-'
            this.#index++
            left = { kind: 'sum', operator, left, right: this.#product(`after ${operator}`) }
        }
        return left
    }

    #product (where: string): Expression {
        let left = this.#power(where)
        while (this.#isSymbol('*', '/')) {
            const operator = this.#token.text as '*' | '/'
            this.#index++
            left = { kind: 'sum', operator, left, right: this.#power(`after ${operator}`) }
        }
        return left
    }

    #power (where: string): Expression {
        const left = this.#unary(where)
        if (!this.#isSymbol('**')) {
            return left
        }
        this.#index++
        return { kind: 'sum', operator: '**', left, right: this.#power('after **') }
    }

    #unary (where: string): Expression {
        if (this.#isSymbol('-')) {
            this.#index++
            const value = this.#unary('after -')
            return value.kind === 'value' && typeof value.value === 'number'
                ? { ...value, value: -value.value }
                : { kind: 'sum', operator: '-', left: { kind: 'value', value: 0, whole: true }, right: value }
        }
        return this.#value(where)
    }

    #value (where: string): Expression {
        const token = this.#token
        if (token.type === 'string' || token.type === 'number') {
            this.#index++
            return {
                kind: 'value',
                value: token.value as string | number,
                ...(token.type === 'number' && /^(\d+|0[xXbBoO].*)$/.test(token.text) ? { whole: true } : {})
            }
        }
        if (this.#isSymbol('(')) {
            this.#index++
            const value = this.#expression('after (')
            if (!this.#isSymbol(')')) {
                throw this.#error(`expected ")" after a value, found ${this.#found()}`)
            }
            this.#index++
            return value
        }
        if (this.#isSymbol('{')) {
            return this.#list()
        }
        if (token.type !== 'name') {
            throw this.#error(
                `expected a value ${where} (an attribute, a text between quotes, a number, true, false or nil), found ${this.#found()}`
            )
        }
        return this.#name()
    }

    #list (): Expression {
        const open = this.#token
        this.#index++
        const items: Expression[] = []
        while (!this.#isSymbol('}')) {
            if (items.length > 0) {
                if (!this.#isSymbol(',')) {
                    throw this.#token.type === 'end'
                        ? this.#error('a "{" has no "}" after it', open)
                        : this.#error(`expected "," or "}" in a list, found ${this.#found()}`)
                }
                this.#index++
            }
            if (this.#token.type === 'end') {
                throw this.#error('a "{" has no "}" after it', open)
            }
            items.push(this.#expression('in a list'))
        }
        this.#index++
        return { kind: 'list', items }
    }

    #name (): Expression {
        const token = this.#token
        const word = this.#word()
        this.#index++
        if (word === 'NIL' || word === 'NULL') {
            return { kind: 'value', value: null }
        }
        if (word === 'TRUE' || word === 'YES') {
            return { kind: 'value', value: 1 }
        }
        if (word === 'FALSE' || word === 'NO') {
            return { kind: 'value', value: 0 }
        }
        if (word && FOR_LISTS.includes(word)) {
            throw this.#error(`${word} is for a list, and an attribute of an element is one value`, token)
        }
        if (word && FOR_CODE.includes(word) && this.#isSymbol('(')) {
            throw this.#error(`${word}() is not supported: it calls code of the app under test`, token)
        }
        if (word === 'AND' || word === 'OR' || word === 'NOT' || WORD_OPERATORS.includes(word as Operator)) {
            throw this.#error(`expected a value (an attribute, a text between quotes, a number, true, false or nil), found the word ${token.text}`, token)
        }
        if (this.#isSymbol('(')) {
            return this.#function(token)
        }
        let written = token.value as string
        if (word === 'SELF') {
            // `SELF.name` is `name`
            if (!this.#isSymbol('.')) {
                throw this.#error('SELF is the element itself, which can not be compared. Compare an attribute of it, such as: SELF.name == "Login"', token)
            }
            this.#index++
            if (this.#token.type !== 'name') {
                throw this.#error(`expected an attribute after "SELF.", found ${this.#found()}`)
            }
            written = this.#token.value as string
            this.#index++
        }
        const attribute = resolveAttribute(written)
        if ('reason' in attribute) {
            throw this.#error(attribute.reason, token)
        }
        const kind = SUPPORTED_ATTRIBUTES[attribute.name].kind
        let part: string | undefined
        if (this.#isSymbol('.')) {
            this.#index++
            const partToken = this.#token
            if (partToken.type !== 'name') {
                throw this.#error(`expected a name after "${written}.", found ${this.#found()}`)
            }
            this.#index++
            part = partToken.value as string
            const parts: readonly string[] = kind === 'rect' ? RECT_PARTS : kind === 'text' ? TEXT_PARTS : NUMBER_PARTS
            if (!parts.includes(part) || this.#isSymbol('.')) {
                throw this.#error(
                    `"${written}.${part}${this.#isSymbol('.') ? '.' : ''}" can not be read: after "${written}." the driver reads ${listOf(parts.map((name) => `"${name}"`), 'or')}`,
                    partToken
                )
            }
        } else if (kind === 'rect') {
            throw this.#error('"rect" is the place and the size of an element. Compare a part of it: "rect.x", "rect.y", "rect.width" or "rect.height"', token)
        }
        if (this.#isSymbol('[')) {
            throw this.#error('an index ("[0]") is for a list, and an attribute of an element is one value')
        }
        return { kind: 'attribute', name: attribute.name, ...(part ? { part } : {}), written: part ? `${written}.${part}` : written }
    }

    #function (token: Token): Expression {
        const name = token.value as string
        if (LIST_FUNCTIONS.includes(name)) {
            throw this.#error(`${name}() is for a list, and an attribute of an element is one value`, token)
        }
        if (!Object.hasOwn(FUNCTIONS, name)) {
            throw this.#error(`the function "${name}" is not supported. The functions are ${listOf(Object.keys(FUNCTIONS))}`, token)
        }
        this.#index++
        const args: Expression[] = []
        while (!this.#isSymbol(')')) {
            if (args.length > 0) {
                if (!this.#isSymbol(',')) {
                    throw this.#error(`expected "," or ")" in the values of ${name}(), found ${this.#found()}`)
                }
                this.#index++
            }
            args.push(this.#expression(`in ${name}()`))
        }
        this.#index++
        if (args.length !== FUNCTIONS[name]) {
            throw this.#error(`${name}() takes ${FUNCTIONS[name]} value, found ${args.length}`, token)
        }
        return { kind: 'function', name, args }
    }
}

const parsed = new Map<string, Predicate>()

/**
 * Read a predicate string.
 * @throws `invalid selector` with what is wrong and where, for a string
 *         that is no predicate, that uses a part of `NSPredicate` that the
 *         driver does not read, or an attribute that it can not match
 */
export function parsePredicate (text: string): Predicate {
    let predicate = parsed.get(text)
    if (!predicate) {
        predicate = new Parser(text).parse()
        // a wait finds with the same string every 100 ms
        if (parsed.size > 500) {
            parsed.clear()
        }
        parsed.set(text, predicate)
    }
    return predicate
}
