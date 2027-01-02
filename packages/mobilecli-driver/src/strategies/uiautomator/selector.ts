/**
 * `-android uiautomator`: the selector strategy of UiAutomator2 that takes
 * Java code, such as `new UiSelector().text("Login")` and
 * `new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("Login"))`.
 *
 * Appium runs such a string on the device: its server reads the string
 * and calls the methods on the `UiSelector` and `UiScrollable` classes of
 * UiAutomator, which walk the accessibility tree. The driver has no
 * UiAutomator, so this folder is a port of the three parts, each as close to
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
export interface JavaPattern {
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

export const clone = (selector: UiSelector): UiSelector => structuredClone(selector)

/**
 * the criteria that need a property of the raw dump of Android which
 * mobilecli 1.0.33 leaves out
 */
const NODE_PROPERTY_CRITERIA = ['scrollable', 'focusable', 'longClickable', 'packageName', 'packageNameMatches'] as const

/**
 * whether the selector, or a selector below it, asks for such a criterion
 */
export function usesNodeProperties (selector: UiSelector): boolean {
    return NODE_PROPERTY_CRITERIA.some((criterion) => selector[criterion] !== undefined) ||
        [selector.child, selector.parent, selector.container, selector.pattern].some((next) => next !== undefined && usesNodeProperties(next))
}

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
export function build (selector: UiSelector, change: UiSelector): UiSelector {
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
export const toPattern = (selector: UiSelector): UiSelector => (selector.pattern ? selector : { pattern: clone(selector) })
export const toRowSelector = (container: UiSelector, pattern: UiSelector): UiSelector => ({ container: clone(container), pattern: clone(pattern) })
