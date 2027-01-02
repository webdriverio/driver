import { toRegExp } from './pattern.js'
import { build, UiSelectorSyntaxError, type JavaPattern, type UiSelector } from './selector.js'

/*
 * The reader of the string
 */

type ArgType = 'string' | 'int' | 'boolean' | 'double' | 'selector' | 'class' | 'object'

interface Method {
    params: ArgType[]
    returns: 'selector' | 'scrollable' | 'object' | 'value' | 'protected'
}

const one = (type: ArgType): Method[] => [{ params: [type], returns: 'selector' }]

/**
 * the methods of `UiSelector` that Appium can call: the public ones, by
 * their name and the types of their arguments
 */
const SELECTOR_METHODS: Record<string, Method[]> = {
    text: one('string'),
    textMatches: one('string'),
    textStartsWith: one('string'),
    textContains: one('string'),
    className: [...one('string'), ...one('class')],
    classNameMatches: one('string'),
    description: one('string'),
    descriptionMatches: one('string'),
    descriptionStartsWith: one('string'),
    descriptionContains: one('string'),
    resourceId: one('string'),
    resourceIdMatches: one('string'),
    packageName: one('string'),
    packageNameMatches: one('string'),
    index: one('int'),
    instance: one('int'),
    enabled: one('boolean'),
    focused: one('boolean'),
    focusable: one('boolean'),
    scrollable: one('boolean'),
    selected: one('boolean'),
    checked: one('boolean'),
    clickable: one('boolean'),
    checkable: one('boolean'),
    longClickable: one('boolean'),
    childSelector: one('selector'),
    fromParent: one('selector')
}

const scrollableMethod = (returns: Method['returns'], ...overloads: ArgType[][]): Method[] => overloads.map((params) => ({ params, returns }))

/**
 * the methods that `UiScrollable` declares itself. Appium does not see the
 * ones of `UiObject` (`click`, `getChild`)
 */
const SCROLLABLE_METHODS: Record<string, Method[]> = {
    setAsVerticalList: scrollableMethod('scrollable', []),
    setAsHorizontalList: scrollableMethod('scrollable', []),
    setMaxSearchSwipes: scrollableMethod('scrollable', ['int']),
    setSwipeDeadZonePercentage: scrollableMethod('scrollable', ['double']),
    getMaxSearchSwipes: scrollableMethod('value', []),
    getSwipeDeadZonePercentage: scrollableMethod('value', []),
    getChildByDescription: scrollableMethod('object', ['selector', 'string'], ['selector', 'string', 'boolean']),
    getChildByText: scrollableMethod('object', ['selector', 'string'], ['selector', 'string', 'boolean']),
    getChildByInstance: scrollableMethod('object', ['selector', 'int']),
    scrollIntoView: scrollableMethod('value', ['object'], ['selector']),
    scrollTextIntoView: scrollableMethod('value', ['string']),
    scrollDescriptionIntoView: scrollableMethod('value', ['string']),
    scrollForward: scrollableMethod('value', [], ['int']),
    scrollBackward: scrollableMethod('value', [], ['int']),
    flingForward: scrollableMethod('value', []),
    flingBackward: scrollableMethod('value', []),
    scrollToBeginning: scrollableMethod('value', ['int', 'int'], ['int']),
    scrollToEnd: scrollableMethod('value', ['int', 'int'], ['int']),
    flingToBeginning: scrollableMethod('value', ['int']),
    flingToEnd: scrollableMethod('value', ['int']),
    exists: scrollableMethod('protected', ['selector'])
}

type Arg = string | number | boolean | UiSelector

/**
 * a call of a method of `UiScrollable`, with its arguments as values
 */
export interface ScrollableCall {
    name: string
    args: Arg[]
    returns: Method['returns']
}

/**
 * One statement of the string: a selector, or a `UiScrollable` with the
 * methods to call on it.
 */
export type Statement =
    { selector: UiSelector, calls?: undefined } |
    { selector: UiSelector, calls: ScrollableCall[] }

/**
 * `UiExpressionParser`: reads `new Name(args).method(args).method(args)`
 */
class ExpressionReader {
    index = 0
    constructor (readonly className: 'UiSelector' | 'UiScrollable', public expression: string, readonly methods: Record<string, Method[]>) {
        this.expression = expression.trim()
    }

    fail (message: string, at?: number): never {
        throw new UiSelectorSyntaxError(this.expression, at === undefined ? message : `${message} at position ${at}`)
    }

    hasMore () {
        return this.index < this.expression.length
    }

    skipSpaces () {
        while (this.hasMore() && this.expression[this.index] === ' ') {
            this.index++
        }
    }

    /**
     * the arguments of the constructor. The expression starts with it:
     * `parseSelector` and `parseScrollable` see to that
     */
    readConstructor () {
        this.index += `new ${this.className}`.length
        return this.readArguments()
    }

    readPeriod () {
        this.skipSpaces()
        if (this.hasMore() && this.expression[this.index] === '.') {
            this.index++
            return
        }
        this.fail('Expected "."', this.index)
    }

    readMethodName () {
        this.skipSpaces()
        const paren = this.expression.indexOf('(', this.index)
        if (paren < 0) {
            this.fail('No opening parenthesis after method name', this.index)
        }
        const name = this.expression.slice(this.index, paren).trim()
        if (name === '') {
            this.fail('Missing method name', this.index)
        }
        this.index = paren
        return name
    }

    readArguments () {
        this.skipSpaces()
        const args: string[] = []
        const parens: string[] = []
        let start = this.index
        let inString = false
        do {
            const char = this.expression[this.index]
            if (char === '"') {
                // an escaped quote does not end the string
                inString = !(inString && this.index > 0 && this.expression[this.index - 1] !== '\\')
            }
            if (!inString) {
                if (char === ')') {
                    parens.pop()
                } else if (char === '(') {
                    parens.push(char)
                } else if (char === ',') {
                    const arg = this.expression.slice(start + 1, this.index).trim()
                    if (arg === '') {
                        this.fail('Missing argument', start)
                    }
                    args.push(arg)
                    start = this.index
                }
            }
            this.index++
        } while (parens.length > 0 && this.hasMore())
        if (parens.length > 0) {
            this.fail('Unclosed paren in expression')
        }
        const last = this.expression.slice(start + 1, this.index - 1).trim()
        if (last !== '') {
            args.push(last)
        } else if (args.length > 0) {
            this.fail('Missing argument', start)
        }
        return args
    }

    coerce (type: ArgType, arg: string): Arg {
        switch (type) {
        case 'boolean':
            if (arg === 'true' || arg === 'false') {
                return arg === 'true'
            }
            return this.fail(`${arg} is not a boolean`)
        case 'string':
            if (/^"[\s\S]*"$/.test(arg)) {
                // only an escaped quote is unescaped, as in Appium: `\d` and `\\d` stay as they are
                return arg.slice(1, -1).replaceAll('\\"', '"')
            }
            return this.fail(`${arg} is not a string`)
        case 'int':
            if (/^[+-]?\d+$/.test(arg) && Math.abs(Number(arg)) <= 2147483647) {
                return Number(arg)
            }
            return this.fail(`${arg} is not a integer`)
        case 'double':
            if (arg !== '' && Number.isFinite(Number(arg))) {
                return Number(arg)
            }
            return this.fail(`${arg} is not a double`)
        case 'class':
            /**
             * Appium loads the class by its name (`Class.forName`), so only
             * a class that the device has passes. The driver can not know
             * that, and takes every name of a class.
             */
            if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(arg) && !arg.endsWith('.class')) {
                return arg
            }
            return this.fail(`${arg} class could not be found`)
        case 'selector':
            return parseSelector(arg)
        default:
            return this.fail(`Type \`${type}\` is not supported.`)
        }
    }

    /**
     * the overload of a method that takes the arguments, with their values
     */
    findMethod (name: string, args: string[]): { method: Method, values: Arg[] } {
        const candidates = Object.hasOwn(this.methods, name) ? this.methods[name] : []
        if (candidates.length === 0) {
            this.fail(`${this.className} has no \`${name}\` method`)
        }
        let thrown: Error | undefined
        for (const method of candidates) {
            try {
                if (method.params.length !== args.length) {
                    this.fail(`Invalid arguments count. Actual: ${args.length}. Expected: ${method.params.length}.`)
                }
                return { method, values: method.params.map((type, index) => this.coerce(type, args[index])) }
            } catch (error) {
                if (!(error instanceof UiSelectorSyntaxError)) {
                    throw error
                }
                thrown = error
            }
        }
        return this.fail(
            `\`${this.className}\` doesn't have suitable method \`${name}\` with arguments [${args.join(', ')}]` +
            (thrown ? `: ${thrown.message}` : '')
        )
    }
}

/**
 * the change of a selector that a method of `UiSelector` makes
 */
function toChange (name: string, value: Arg): UiSelector {
    switch (name) {
    case 'textMatches':
    case 'descriptionMatches':
        return { [name]: { regex: value as string, dotAll: true } }
    case 'classNameMatches':
    case 'resourceIdMatches':
    case 'packageNameMatches':
        return { [name]: { regex: value as string, dotAll: false } }
    case 'childSelector':
        return { child: value as UiSelector }
    case 'fromParent':
        return { parent: value as UiSelector }
    default:
        return { [name]: value }
    }
}

/**
 * `UiSelectorParser`: `new UiSelector().text("a")`, and the short forms
 * `UiSelector().text("a")`, `.text("a")` and `text("a")`
 * @throws `invalid selector` with the message of Appium
 */
export function parseSelector (text: string): UiSelector {
    let expression = text.trim()
    if (!(expression.startsWith('new UiSelector') || expression.startsWith('UiSelector') || expression.startsWith('.'))) {
        expression = `.${expression}`
    }
    if (expression.startsWith('UiSelector')) {
        expression = `new ${expression}`
    }
    if (!expression.startsWith('new UiSelector')) {
        expression = `new UiSelector()${expression}`
    }
    const reader = new ExpressionReader('UiSelector', expression, SELECTOR_METHODS)
    const args = reader.readConstructor()
    if (args.length > 0) {
        reader.fail(`UiSelector has no suitable constructor with arguments [${args.join(', ')}]`)
    }
    let selector: UiSelector = {}
    while (reader.hasMore()) {
        reader.readPeriod()
        const name = reader.readMethodName()
        const { values } = reader.findMethod(name, reader.readArguments())
        const change = toChange(name, values[0])
        for (const pattern of Object.values(change)) {
            if (pattern && typeof pattern === 'object' && 'regex' in pattern) {
                toRegExp(pattern as JavaPattern)
            }
        }
        selector = build(selector, change)
    }
    return selector
}

/**
 * `UiScrollableParser`: `new UiScrollable(selector).method(args)...`
 */
function parseScrollable (text: string): Statement {
    const reader = new ExpressionReader('UiScrollable', text.startsWith('UiScrollable') ? `new ${text}` : text, SCROLLABLE_METHODS)
    const args = reader.readConstructor()
    if (args.length !== 1) {
        reader.fail(`UiScrollable has no suitable constructor with arguments [${args.join(', ')}]`)
    }
    let selector: UiSelector
    try {
        selector = parseSelector(args[0])
    } catch (error) {
        return reader.fail(`UiScrollable has no suitable constructor with arguments [${args.join(', ')}]: ${(error as Error).message}`)
    }
    const calls: ScrollableCall[] = []
    while (reader.hasMore()) {
        reader.readPeriod()
        const name = reader.readMethodName()
        const { method, values } = reader.findMethod(name, reader.readArguments())
        if (method.returns === 'protected') {
            reader.fail(`Problem using reflection to call \`${name}\` method`)
        }
        calls.push({ name, args: values, returns: method.returns })
    }
    return { selector, calls }
}

/**
 * `UiAutomatorParser`: the statements of a string, split on `;` outside a
 * text.
 * @throws `invalid selector` with the message of Appium
 */
export function parseUiAutomator (text: string): Statement[] {
    if (text === '') {
        throw new UiSelectorSyntaxError(
            text,
            'Tried to parse an empty string. Expected to see a string consisting of text to be interpreted as UiAutomator java code.'
        )
    }
    let rest = text.trim()
    if (rest.endsWith(';')) {
        rest = rest.slice(0, -1)
    }
    const statements: Statement[] = []
    while (rest !== '') {
        rest = rest.trim()
        let index = 0
        let inString = false
        while (index < rest.length) {
            const char = rest[index]
            if (char === '"') {
                inString = !(inString && index > 0 && rest[index - 1] !== '\\')
            }
            if (char === ';' && !inString) {
                break
            }
            index++
        }
        const statement = rest.slice(0, index).trim()
        const isScrollable = statement.startsWith('new UiScrollable') || statement.startsWith('UiScrollable')
        statements.push(isScrollable ? parseScrollable(statement) : { selector: parseSelector(statement) })
        rest = rest.slice(index)
        if (rest.startsWith(';')) {
            rest = rest.slice(1)
        }
    }
    if (statements.length === 0) {
        throw new UiSelectorSyntaxError(text, 'No selector in the expression')
    }
    return statements
}
