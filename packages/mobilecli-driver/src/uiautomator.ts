import { getSiblingIndex } from './fullTree.js'
import type { TreeNode } from './tree.js'

/**
 * `-android uiautomator`: the selector strategy of UiAutomator2 that takes
 * Java code, such as `new UiSelector().text("Login")` and
 * `new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("Login"))`.
 *
 * Appium runs such a string on the device: its server reads the string
 * and calls the methods on the `UiSelector` and `UiScrollable` classes of
 * UiAutomator, which walk the accessibility tree. The driver has no
 * UiAutomator, so this file is a port of the three parts, each as close to
 * its source as it can be, with the odd behaviour that tests rely on:
 * - the reader of the string: `UiAutomatorParser`, `UiExpressionParser`,
 *   `UiSelectorParser` and `UiScrollableParser` of appium-uiautomator2-server
 * - the walk of the tree: `UiSelector.isMatchFor` and `QueryController` of
 *   androidx.test.uiautomator
 * - what a find returns: `ByUiAutomatorFinder` of the server, and
 *   `UiScrollable` and `UiCollection` of UiAutomator
 *
 * The tree is the full tree of the driver (`fullTree.ts`), which has the
 * elements that the user can see, as UiAutomator walks them.
 */

/**
 * a regular expression of Java (`Pattern`), kept as text so that a selector
 * stays plain data
 */
interface JavaPattern {
    regex: string
    dotAll: boolean
}

type StringCriterion =
    'text' | 'textStartsWith' | 'textContains' |
    'className' |
    'description' | 'descriptionStartsWith' | 'descriptionContains' |
    'resourceId' | 'packageName'
type PatternCriterion = 'textMatches' | 'classNameMatches' | 'descriptionMatches' | 'resourceIdMatches' | 'packageNameMatches'
type BooleanCriterion =
    'enabled' | 'focused' | 'focusable' | 'scrollable' | 'selected' | 'checked' | 'clickable' | 'checkable' | 'longClickable'

/**
 * A `UiSelector` of UiAutomator: what an element has to match, and the
 * selector to go on with below it (`child`) or below its parent (`parent`).
 * `container` and `pattern` are what `UiCollection` builds for a row of a
 * list. Plain data, so that it can be copied and kept with an element.
 */
export type UiSelector =
    Partial<Record<StringCriterion, string>> &
    Partial<Record<PatternCriterion, JavaPattern>> &
    Partial<Record<BooleanCriterion, boolean>> & {
        index?: number
        instance?: number
        child?: UiSelector
        parent?: UiSelector
        container?: UiSelector
        pattern?: UiSelector
        /**
         * how many elements matched so far in a walk: the counter of
         * `instance`, which UiAutomator keeps in the selector too
         */
        count?: number
    }

export class UiSelectorSyntaxError extends Error {
    name = 'invalid selector'
    constructor (expression: string, message: string) {
        super(`Could not parse expression \`${expression}\`: ${message}`)
    }
}

/**
 * `UiObjectNotFoundException` of UiAutomator: a method of `UiScrollable`
 * did not find the element it works on
 */
export class UiObjectNotFoundError extends Error {
    name = 'no such element'
}

const clone = (selector: UiSelector): UiSelector => structuredClone(selector)

/**
 * `UiSelector.getLastSubSelector`
 */
function getLastSubSelector (selector: UiSelector): UiSelector {
    const next = selector.child ?? selector.parent
    return next ? getLastSubSelector(next) : selector
}

/**
 * `UiSelector.buildSelector`: a copy of the selector with one thing more.
 * A child or parent selector goes to the end of the chain, everything else
 * to the first selector: `a.childSelector(b).text("x")` asks the text of `a`.
 */
function build (selector: UiSelector, change: UiSelector): UiSelector {
    const copy = clone(selector)
    const { child, parent, ...rest } = change
    Object.assign(copy, rest)
    if (child) {
        getLastSubSelector(copy).child = clone(child)
    }
    if (parent) {
        getLastSubSelector(copy).parent = clone(parent)
    }
    return copy
}

/**
 * `UiSelector.patternBuilder`
 */
const toPattern = (selector: UiSelector): UiSelector => (selector.pattern ? selector : { pattern: clone(selector) })
const toRowSelector = (container: UiSelector, pattern: UiSelector): UiSelector => ({ container: clone(container), pattern: clone(pattern) })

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

/*
 * The walk of the tree
 */

const regExps = new Map<string, RegExp>()

/**
 * A pattern of Java as a regular expression of JavaScript that has to
 * match the whole value (`Matcher.matches`). The flags at the start of a
 * Java pattern (`(?i)`, `(?is)`) become flags of the expression.
 * @throws `invalid selector` for a pattern that can not be read
 */
function toRegExp ({ regex, dotAll }: JavaPattern): RegExp {
    const key = `${dotAll ? 's' : '-'}${regex}`
    let found = regExps.get(key)
    if (!found) {
        let source = regex
        const flags = new Set<string>(dotAll ? ['s'] : [])
        for (;;) {
            const inline = /^\^?\(\?([imsux]+)\)/.exec(source)
            if (!inline) {
                break
            }
            for (const flag of inline[1]) {
                if (flag === 'i' || flag === 'm' || flag === 's') {
                    flags.add(flag)
                }
            }
            source = source.slice(0, inline[0].startsWith('^') ? 1 : 0) + source.slice(inline[0].length)
        }
        try {
            found = new RegExp(`^(?:${source})$`, [...flags].join(''))
        } catch (error) {
            const failure = new Error(`java.util.regex.PatternSyntaxException: ${(error as Error).message}: ${regex}`)
            failure.name = 'invalid selector'
            throw failure
        }
        regExps.set(key, found)
    }
    return found
}

const matchesPattern = (value: string | undefined, pattern: JavaPattern) => value !== undefined && toRegExp(pattern).test(value)

/**
 * `UiSelector.isMatchFor`: does the element have everything the selector
 * asks, and is it the one that `instance` asks for? Counts the element if
 * it is an earlier one.
 * @param index  the place of the element among the children of its parent
 */
function isMatchFor (selector: UiSelector, node: TreeNode, index: number) {
    /**
     * `getText()` of the device: nothing for an element without a text,
     * which then matches no text at all (not `text("")`, not
     * `textMatches(".*")`), and the hint for an empty field. Measured with
     * Appium on 2027-01-01.
     */
    const text = node.text || node.placeholder || undefined
    const description = node.label
    const lower = (value: string) => value.toLowerCase()
    const matches =
        (selector.index === undefined || selector.index === index) &&
        (selector.checked === undefined || Boolean(node.checked) === selector.checked) &&
        (selector.className === undefined || node.type === selector.className) &&
        (selector.classNameMatches === undefined || matchesPattern(node.type, selector.classNameMatches)) &&
        (selector.clickable === undefined || Boolean(node.clickable) === selector.clickable) &&
        (selector.checkable === undefined || Boolean(node.checkable) === selector.checkable) &&
        (selector.longClickable === undefined || Boolean(node.longClickable) === selector.longClickable) &&
        (selector.descriptionContains === undefined || (description !== undefined && lower(description).includes(lower(selector.descriptionContains)))) &&
        (selector.descriptionStartsWith === undefined || (description !== undefined && lower(description).startsWith(lower(selector.descriptionStartsWith)))) &&
        (selector.description === undefined || description === selector.description) &&
        (selector.descriptionMatches === undefined || matchesPattern(description, selector.descriptionMatches)) &&
        (selector.textContains === undefined || (text !== undefined && lower(text).includes(lower(selector.textContains)))) &&
        (selector.textStartsWith === undefined || (text !== undefined && lower(text).startsWith(lower(selector.textStartsWith)))) &&
        (selector.text === undefined || text === selector.text) &&
        (selector.textMatches === undefined || matchesPattern(text, selector.textMatches)) &&
        (selector.enabled === undefined || (node.enabled !== false) === selector.enabled) &&
        (selector.focusable === undefined || Boolean(node.focusable) === selector.focusable) &&
        (selector.focused === undefined || Boolean(node.focused) === selector.focused) &&
        (selector.packageName === undefined || node.package === selector.packageName) &&
        (selector.packageNameMatches === undefined || matchesPattern(node.package, selector.packageNameMatches)) &&
        (selector.scrollable === undefined || Boolean(node.scrollable) === selector.scrollable) &&
        (selector.selected === undefined || Boolean(node.selected) === selector.selected) &&
        (selector.resourceId === undefined || node.identifier === selector.resourceId) &&
        (selector.resourceIdMatches === undefined || matchesPattern(node.identifier, selector.resourceIdMatches))
    if (!matches) {
        return false
    }
    // `UiSelector.matchOrUpdateInstance`
    const instance = selector.instance ?? 0
    const count = selector.count ?? 0
    if (instance === count) {
        return true
    }
    if (instance > count) {
        selector.count = count + 1
    }
    return false
}

const isLeaf = (selector: UiSelector) => !selector.child && !selector.parent

/**
 * the state of one search of `QueryController`
 */
interface Search {
    parents: WeakMap<TreeNode, TreeNode>
    patternCounter: number
    patternIndexer: number
}

const parentMaps = new WeakMap<TreeNode, WeakMap<TreeNode, TreeNode>>()

function getParents (root: TreeNode) {
    let parents = parentMaps.get(root)
    if (!parents) {
        parents = new WeakMap()
        const visit = (node: TreeNode) => node.children?.forEach((child) => {
            parents!.set(child, node)
            visit(child)
        })
        visit(root)
        parentMaps.set(root, parents)
    }
    return parents
}

const indexOf = (node: TreeNode, position: number) => getSiblingIndex(node) ?? position

/**
 * `QueryController.findNodeRegularRecursive`
 */
function findRegular (search: Search, selector: UiSelector, node: TreeNode, index: number): TreeNode | undefined {
    let sub = selector
    let from = node
    if (isMatchFor(sub, from, index)) {
        if (isLeaf(sub)) {
            return from
        }
        if (sub.child) {
            sub = sub.child
        } else if (sub.parent) {
            sub = sub.parent
            const parent = search.parents.get(from)
            if (!parent) {
                return undefined
            }
            from = parent
        }
    }
    for (const [position, child] of (from.children ?? []).entries()) {
        const found = findRegular(search, sub, child, indexOf(child, position))
        if (found) {
            return found
        }
    }
    return undefined
}

/**
 * `QueryController.findNodePatternRecursive`
 */
function findPattern (search: Search, selector: UiSelector, node: TreeNode, index: number, original: UiSelector): TreeNode | undefined {
    let sub = selector
    let from = node
    if (isMatchFor(sub, from, index)) {
        if (isLeaf(sub)) {
            if (search.patternIndexer === 0) {
                return from
            }
            search.patternCounter++
            search.patternIndexer--
            sub = original
        } else if (sub.child) {
            sub = sub.child
        } else if (sub.parent) {
            sub = sub.parent
            const parent = search.parents.get(from)
            if (!parent) {
                return undefined
            }
            from = parent
        }
    }
    for (const [position, child] of (from.children ?? []).entries()) {
        const found = findPattern(search, sub, child, indexOf(child, position), original)
        if (found) {
            return found
        }
    }
    return undefined
}

/**
 * `QueryController.translateCompoundSelector`
 */
function findCompound (search: Search, selector: UiSelector, root: TreeNode, isCounting: boolean): TreeNode | undefined {
    let from: TreeNode | undefined
    if (selector.container) {
        if (selector.container.container) {
            from = findCompound(search, selector.container, root, false)
            search.patternCounter = 0
            search.patternIndexer = 0
        } else {
            from = findRegular(search, selector.container, root, 0)
        }
    } else {
        from = findRegular(search, selector, root, 0)
    }
    if (!from) {
        return undefined
    }
    if (selector.pattern) {
        const wrapper = selector.pattern
        if (!wrapper.pattern) {
            return undefined
        }
        search.patternIndexer = isCounting ? -1 : wrapper.instance ?? 0
        from = findPattern(search, wrapper.pattern, from, 0, wrapper.pattern)
        if (isCounting || !from) {
            return undefined
        }
    }
    if ((selector.container || selector.pattern) && (selector.child || selector.parent)) {
        from = findRegular(search, selector, from, 0)
    }
    return from
}

/**
 * `QueryController.findAccessibilityNodeInfo`: the first element that a
 * selector matches. UiAutomator walks the active window; the full tree has
 * a root per window, which are walked one after another.
 * @param context  the element to search below, for a chained selector
 */
export function findFirst (roots: TreeNode[], selector: UiSelector, context?: TreeNode): TreeNode | undefined {
    /**
     * one selector for all windows, so that the counter of `instance` goes
     * on in the next window: `instance(2)` is the third match of the screen
     */
    const screenSelector = clone(selector)
    for (const root of roots) {
        const search: Search = { parents: getParents(root), patternCounter: 0, patternIndexer: 0 }
        if (!context) {
            const found = findCompound(search, screenSelector, root, false)
            if (found) {
                return found
            }
            continue
        }
        if (context !== root && !search.parents.has(context)) {
            continue
        }
        /**
         * `UiObject.getChild`: the selector is a child selector of the
         * element, so the search starts at the children of the element
         */
        const sub = clone(selector)
        for (const [position, child] of (context.children ?? []).entries()) {
            const found = sub.container || sub.pattern
                ? findCompound(search, sub, child, false)
                : findRegular(search, sub, child, indexOf(child, position))
            if (found) {
                return found
            }
        }
    }
    return undefined
}

/**
 * `QueryController.getPatternCount`: how many rows of a list match
 */
function countPattern (roots: TreeNode[], selector: UiSelector) {
    for (const root of roots) {
        const search: Search = { parents: getParents(root), patternCounter: 0, patternIndexer: 0 }
        findCompound(search, clone(selector), root, true)
        if (search.patternCounter > 0) {
            return search.patternCounter
        }
    }
    return 0
}

/**
 * the most elements that one statement can give: a guard for a selector
 * that gives the same element for every `instance`, which never ends in
 * Appium
 */
const MAX_MATCHES = 2000

/**
 * `ByUiAutomatorFinder.matchDescendantElements`: all elements that a
 * selector matches. UiAutomator only finds one element for a selector, so
 * Appium asks for `instance(0)`, `instance(1)`, ... until there is none.
 * A selector with an `instance` gives that one element.
 *
 * The source of the server asks a selector with `classNameMatches` by
 * `index` in place of `instance`. Measured with Appium on 2027-01-01, it
 * gives every match, as any other selector, so that is not done here.
 */
function findAllOf (roots: TreeNode[], selector: UiSelector, context?: TreeNode): TreeNode[] {
    /**
     * a row of a list (`getChildByText`, `getChildByInstance`) is one
     * element too: its number is in the pattern, and an `instance` next to
     * it changes nothing, so every round would find the same row
     */
    if (selector.instance !== undefined || selector.pattern?.instance !== undefined) {
        const found = findFirst(roots, selector, context)
        return found ? [found] : []
    }
    const found: TreeNode[] = []
    for (let nth = 0; nth < MAX_MATCHES; nth++) {
        const node = findFirst(roots, { ...selector, instance: nth }, context)
        if (!node) {
            break
        }
        found.push(node)
    }
    return found
}

/**
 * The elements that selectors match: the first element of the first
 * selector for `$`, and for `$$` the elements of every selector, each
 * element once (`ByUiAutomatorFinder.findOne` and `findMany`).
 */
export function findBySelectors (roots: TreeNode[], selectors: UiSelector[], multiple: boolean, context?: TreeNode): TreeNode[] {
    if (!multiple) {
        const found = findFirst(roots, selectors[0], context)
        return found ? [found] : []
    }
    return [...new Set(selectors.flatMap((selector) => findAllOf(roots, selector, context)))]
}

/*
 * UiScrollable
 */

/**
 * what `UiScrollable` needs of the device
 */
export interface UiDevice {
    /**
     * the full tree of the screen as it is now
     */
    look (): Promise<TreeNode[]>
    /**
     * Swipe, and say whether the content moved (`scrollSwipe` of
     * UiAutomator, which says so from the scroll events of the list).
     * @param steps  the steps of the swipe, 5 ms each
     * @param area   the part of the list that is on the screen
     */
    swipe (from: { x: number, y: number }, to: { x: number, y: number }, steps: number, area: { x: number, y: number, width: number, height: number }): Promise<boolean>
    screen: { width: number, height: number }
    /**
     * `mMaxSearchSwipes` of `UiScrollable` is static: a
     * `setMaxSearchSwipes()` stays for the finds after it
     */
    state: { maxSearchSwipes?: number }
}

const SCROLL_STEPS = 55
const FLING_STEPS = 5
const DEFAULT_MAX_SEARCH_SWIPES = 30

/**
 * Run a `UiScrollable` statement, as `UiScrollableParser` does while it
 * reads one: every method is called, and scrolls if it is one that does.
 * @return the selector of the element that the statement stands for: the
 *         one of the last method that gives an element or the scrollable
 *         itself (a setter), else the one that was scrolled to, else the
 *         scrollable
 * @throws `no such element` if a method does not find its element
 */
export async function runScrollable (device: UiDevice, { selector: container, calls }: { selector: UiSelector, calls: ScrollableCall[] }): Promise<UiSelector> {
    let isVertical = true
    let deadZone = 0.1
    const maxSearchSwipes = () => device.state.maxSearchSwipes ?? DEFAULT_MAX_SEARCH_SWIPES
    const find = async (selector: UiSelector) => findFirst(await device.look(), selector)
    const exists = async (selector: UiSelector) => Boolean(await find(selector))

    const scroll = async (forward: boolean, steps: number) => {
        const node = await find(container)
        if (!node) {
            throw new UiObjectNotFoundError(`UiSelector[${JSON.stringify(container)}]`)
        }
        // the part of the element that is on the screen
        const left = Math.max(0, node.rect.x)
        const top = Math.max(0, node.rect.y)
        const right = Math.min(device.screen.width, node.rect.x + node.rect.width)
        const bottom = Math.min(device.screen.height, node.rect.y + node.rect.height)
        const centerX = Math.trunc((left + right) / 2)
        const centerY = Math.trunc((top + bottom) / 2)
        let start: { x: number, y: number }
        let end: { x: number, y: number }
        if (isVertical) {
            const margin = Math.trunc((bottom - top) * deadZone)
            start = { x: centerX, y: bottom - margin }
            end = { x: centerX, y: top + margin }
        } else {
            const margin = Math.trunc((right - left) * deadZone)
            start = { x: right - margin, y: centerY }
            end = { x: left + margin, y: centerY }
        }
        const area = { x: left, y: top, width: right - left, height: bottom - top }
        return forward ? device.swipe(start, end, steps, area) : device.swipe(end, start, steps, area)
    }
    const scrollTo = async (forward: boolean, maxSwipes: number, steps: number) => {
        for (let swipe = 0; swipe < maxSwipes; swipe++) {
            if (!await scroll(forward, steps)) {
                return true
            }
        }
        return false
    }
    const scrollIntoView = async (selector: UiSelector) => {
        const child = build(container, { child: selector })
        if (await exists(child)) {
            return true
        }
        await scrollTo(false, maxSearchSwipes(), SCROLL_STEPS)
        if (await exists(child)) {
            return true
        }
        for (let swipe = 0; swipe < maxSearchSwipes(); swipe++) {
            const scrolled = await scroll(true, SCROLL_STEPS)
            if (await exists(child)) {
                return true
            }
            if (!scrolled) {
                return false
            }
        }
        return false
    }
    /**
     * `UiCollection.getChildByText` and `getChildByDescription`: the row of
     * the list that has the text, or an element with the text below it
     */
    const getChildBy = async (pattern: UiSelector, text: string, kind: 'text' | 'description') => {
        const roots = await device.look()
        const count = countPattern(roots, toRowSelector(container, toPattern(pattern)))
        for (let nth = 0; nth < count; nth++) {
            const row = toRowSelector(container, { ...toPattern(pattern), instance: nth })
            const node = findFirst(roots, row)
            const own = kind === 'text' ? node?.text === text : Boolean(node?.label?.includes(text))
            if (own || findFirst(roots, build(row, { child: kind === 'text' ? { text } : { descriptionContains: text } }))) {
                return row
            }
        }
        throw new UiObjectNotFoundError(`for ${kind}= "${text}"`)
    }

    const LEGACY = ['scrollTextIntoView', 'scrollDescriptionIntoView', 'scrollIntoView']
    let target: UiSelector | undefined
    let last: UiSelector | undefined
    for (const { name, args, returns } of calls) {
        if (args.length > 0) {
            if (name === 'scrollTextIntoView') {
                target = { text: args[0] as string }
            } else if (name === 'scrollDescriptionIntoView') {
                target = { description: args[0] as string }
            } else {
                target = (args.find((arg) => typeof arg === 'object') as UiSelector | undefined) ?? target
            }
            // an element that is there already is not scrolled to, and is what the statement stands for
            if (LEGACY.includes(name) && target && await exists(target)) {
                last = target
                continue
            }
        }
        switch (name) {
        case 'setAsVerticalList': isVertical = true; break
        case 'setAsHorizontalList': isVertical = false; break
        case 'setMaxSearchSwipes': device.state.maxSearchSwipes = args[0] as number; break
        case 'setSwipeDeadZonePercentage': deadZone = args[0] as number; break
        case 'scrollIntoView': await scrollIntoView(args[0] as UiSelector); break
        case 'scrollTextIntoView': await scrollIntoView({ text: args[0] as string }); break
        case 'scrollDescriptionIntoView': await scrollIntoView({ description: args[0] as string }); break
        case 'scrollForward': await scroll(true, (args[0] as number | undefined) ?? SCROLL_STEPS); break
        case 'scrollBackward': await scroll(false, (args[0] as number | undefined) ?? SCROLL_STEPS); break
        case 'flingForward': await scroll(true, FLING_STEPS); break
        case 'flingBackward': await scroll(false, FLING_STEPS); break
        case 'scrollToBeginning': await scrollTo(false, args[0] as number, (args[1] as number | undefined) ?? SCROLL_STEPS); break
        case 'scrollToEnd': await scrollTo(true, args[0] as number, (args[1] as number | undefined) ?? SCROLL_STEPS); break
        case 'flingToBeginning': await scrollTo(false, args[0] as number, FLING_STEPS); break
        case 'flingToEnd': await scrollTo(true, args[0] as number, FLING_STEPS); break
        case 'getChildByInstance':
            last = toRowSelector(container, { ...toPattern(args[0] as UiSelector), instance: args[1] as number })
            break
        case 'getChildByText':
            if (args[2] !== false) {
                await scrollIntoView({ text: args[1] as string })
            }
            last = await getChildBy(args[0] as UiSelector, args[1] as string, 'text')
            break
        case 'getChildByDescription':
            if (args[2] !== false) {
                await scrollIntoView({ descriptionContains: args[1] as string })
            }
            last = await getChildBy(args[0] as UiSelector, args[1] as string, 'description')
            break
        default:
            break
        }
        if (returns === 'scrollable') {
            // a setter gives the scrollable, which Appium takes as the element of the statement
            last = container
        }
    }
    return last ?? target ?? container
}
