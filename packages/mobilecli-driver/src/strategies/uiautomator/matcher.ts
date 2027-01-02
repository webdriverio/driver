import { getSiblingIndex } from '../../fullTree.js'
import type { TreeNode } from '../../tree.js'
import { toRegExp } from './pattern.js'
import { clone, type JavaPattern, type UiSelector } from './selector.js'

/*
 * The walk of the tree
 */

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
export function countPattern (roots: TreeNode[], selector: UiSelector) {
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
