import type { TreeNode } from '../../tree.js'
import { getUniqueChildren, matches, type Screen, type Subject } from '../predicate/index.js'
import { parseClassChain, type ChainPredicate, type Step } from './parser.js'
import type { Axis } from './scanner.js'

/**
 * `-ios class chain`: a path of steps through the tree
 * (``**\/XCUIElementTypeCell[`name BEGINSWITH "A"`][-1]/XCUIElementTypeButton``),
 * matched in the full tree of mobilecli (`fullTree.ts`):
 * - `scanner.ts`: the reader of the chain
 * - `parser.ts`: the rules of a step
 * - `error.ts`: the error of a chain that can not be read
 * - this file: the elements that a chain finds
 *
 * The predicates of a step are those of `-ios predicate string`
 * (`../predicate/`), with the same attributes.
 */
export { parseClassChain, type Step } from './parser.js'

/**
 * what a chain needs to know of a full tree: for every element its parent,
 * its place among the children of its parent, and its place in the order
 * of XCUITest
 */
interface TreeInfo {
    parents: Map<TreeNode, TreeNode>
    indexes: Map<TreeNode, number>
    /**
     * the place of an element when the tree is read level by level from the
     * top, which is the order that XCUITest gives its matches in
     */
    ranks: Map<TreeNode, number>
}

const infos = new WeakMap<TreeNode[], TreeInfo>()

function getInfo (full: TreeNode[]): TreeInfo {
    let info = infos.get(full)
    if (!info) {
        info = { parents: new Map(), indexes: new Map(), ranks: new Map() }
        let level = full.map((node, index) => ({ node, index }))
        while (level.length > 0) {
            const next: { node: TreeNode, index: number }[] = []
            for (const { node, index } of level) {
                info.indexes.set(node, index)
                info.ranks.set(node, info.ranks.size)
                for (const [childIndex, child] of (node.children ?? []).entries()) {
                    info.parents.set(child, node)
                    next.push({ node: child, index: childIndex })
                }
            }
            level = next
        }
        infos.set(full, info)
    }
    return info
}

const isAxis = (axis: Axis) => axis !== 'child' && axis !== 'descendant'

/**
 * WebDriverAgent matches a step in one of two ways, and they do not agree
 * on everything (measured on 2027-01-02, see `findByClassChain`):
 * - with a query of XCUITest: an element that iOS reports twice below one
 *   parent is one element (`getUniqueChildren`), and `[$predicate$]` also
 *   matches an element that matches the predicate itself
 * - in a snapshot of the screen: such an element is two elements, and
 *   `[$predicate$]` only matches an element with a match below it. The
 *   matches of a step are not put in the order of the tree, but stay per
 *   element of the step before, which is what a position counts in.
 */
type Way = 'query' | 'snapshot'

/**
 * The way WebDriverAgent matches each step, see
 * `fb_descendantsMatchingClassChain` in `XCUIElement+FBClassChain.m`: a
 * query, unless a step before the last has a position or the chain has an
 * axis. The steps before the first axis are still a query when none of
 * them but the last has a position.
 */
function getWays (steps: Step[]): Way[] {
    const hasPositionBeforeLast = (part: Step[]) => part.slice(0, -1).some((step) => step.position !== undefined)
    const firstAxis = steps.findIndex((step) => isAxis(step.axis))
    if (firstAxis === -1) {
        return steps.map(() => (hasPositionBeforeLast(steps) ? 'snapshot' : 'query'))
    }
    const queried = firstAxis > 0 && !hasPositionBeforeLast(steps.slice(0, firstAxis)) ? firstAxis : 0
    return steps.map((_step, at) => (at < queried ? 'query' : 'snapshot'))
}

const getChildren = (node: TreeNode, way: Way) => (way === 'query' ? getUniqueChildren(node).map((child) => child.node) : node.children ?? [])

/**
 * the elements below an element, level by level
 */
function getDescendants (root: TreeNode, way: Way): TreeNode[] {
    const found: TreeNode[] = []
    let level = [root]
    while (level.length > 0) {
        level = level.flatMap((node) => getChildren(node, way))
        found.push(...level)
    }
    return found
}

/**
 * the elements on an axis of an element, in the order that a position
 * counts them: from the nearest for the ancestors and the siblings before,
 * in the order of the tree for the siblings after and all siblings
 */
function getAxisNodes (root: TreeNode, axis: Axis, { parents }: TreeInfo): TreeNode[] {
    const parent = parents.get(root)
    if (!parent) {
        return []
    }
    if (axis === 'parent') {
        return [parent]
    }
    if (axis === 'ancestor') {
        const ancestors: TreeNode[] = []
        for (let ancestor: TreeNode | undefined = parent; ancestor; ancestor = parents.get(ancestor)) {
            ancestors.push(ancestor)
        }
        return ancestors
    }
    const siblings = parent.children ?? []
    const at = siblings.indexOf(root)
    if (axis === 'following') {
        return siblings.slice(at + 1)
    }
    if (axis === 'preceding') {
        return siblings.slice(0, at).reverse()
    }
    return siblings.filter((sibling) => sibling !== root)
}

/**
 * the one element of a position, or all elements without one
 */
function atPosition (nodes: TreeNode[], position: number | undefined) {
    if (position === undefined) {
        return nodes
    }
    const node = nodes[position > 0 ? position - 1 : nodes.length + position]
    return node ? [node] : []
}

/**
 * Find the elements that a class chain matches.
 *
 * Measured on 2027-01-02 with Appium (WebDriverAgent 17.7.4) on an iOS 27.2
 * simulator, 648 finds on the login screen of the demo app:
 * - The chain starts at the app: its first step is a child of the app
 *   (`XCUIElementTypeWindow`), or any element below it with `**\/`. The app
 *   itself is only found as an ancestor (`^*`).
 * - In an element (`$(a).$('-ios class chain:...')`) the chain starts at
 *   that element, which is not a match itself. An axis can leave it: `..`
 *   is its parent.
 * - The matches come level by level from the top of the tree, as with a
 *   predicate string, also with an axis. Only a chain without an axis and
 *   with a position before its last step gives them per element of the
 *   step before: all matches below the first one, then below the next.
 * - A position counts over all matches of its step, not per parent:
 *   `**\/XCUIElementTypeCell/XCUIElementTypeButton[1]` is one button. With a
 *   position a step is one element, and the next step starts there.
 * - An element that iOS reports twice below one parent is one element, and
 *   `[$predicate$]` also matches an element that matches the predicate
 *   itself. Both are different in a chain with an axis or with a position
 *   before its last step, see `Way`.
 *
 * Different from Appium on purpose: an ancestor that is the window or the
 * app can be used. Appium returns it, and then fails with `stale element
 * reference` on every command with it.
 * @param full     the full tree of a look at the screen
 * @param chain    the class chain
 * @param context  The element that the chain starts at, for a chained
 *                 selector. It has to be an element of `full`. Without it
 *                 the chain starts at the app.
 * @param screen   the size of the screen, for `visible`
 * @throws `invalid selector` for a chain that can not be read, see
 *         `parseClassChain`
 */
export function findByClassChain (full: TreeNode[], chain: string, context?: TreeNode, screen?: Screen): TreeNode[] {
    const steps = parseClassChain(chain)
    const ways = getWays(steps)
    const info = getInfo(full)
    if (context && !info.ranks.has(context)) {
        return []
    }
    const inOrder = (nodes: TreeNode[]) => [...nodes].sort((a, b) => info.ranks.get(a)! - info.ranks.get(b)!)
    const toSubject = (node: TreeNode): Subject => ({ node, index: info.indexes.get(node)!, screen })
    const isMatch = ({ kind, predicate, text }: ChainPredicate, node: TreeNode, way: Way) => (
        kind === 'self' || way === 'query' ? matches(predicate, toSubject(node), text) : false
    ) || (
        kind === 'descendant' && getDescendants(node, way).some((descendant) => matches(predicate, toSubject(descendant), text))
    )

    const select = (step: Step, roots: TreeNode[], way: Way) => {
        const seen = new Set<TreeNode>()
        let candidates: TreeNode[] = []
        for (const root of roots) {
            const nodes = step.axis === 'child'
                ? getChildren(root, way)
                : step.axis === 'descendant' ? getDescendants(root, way) : getAxisNodes(root, step.axis, info)
            for (const node of nodes) {
                // two elements of the step before can lead to the same element
                if ((step.type === undefined || node.type === step.type) && !seen.has(node)) {
                    seen.add(node)
                    candidates.push(node)
                }
            }
        }
        // A query of XCUITest gives its matches level by level. In a snapshot they stay in the order of the
        // elements of the step before, apart from the siblings after and all siblings of more than one element.
        if (roots.length > 1 && (way === 'query' || step.axis === 'following' || step.axis === 'sibling')) {
            candidates = inOrder(candidates)
        }
        for (const predicate of step.predicates) {
            candidates = candidates.filter((node) => isMatch(predicate, node, way))
        }
        return candidates
    }

    let roots = context ? [context] : full
    const last = steps.length - 1
    for (const [at, step] of steps.slice(0, last).entries()) {
        const found = atPosition(select(step, roots, ways[at]), step.position)
        if (found.length === 0) {
            return []
        }
        roots = isAxis(step.axis) ? inOrder(found) : found
    }
    const found = atPosition(select(steps[last], roots, ways[last]), steps[last].position)
    // a chain without an axis that is matched in a snapshot keeps the order of the walk
    return ways[last] === 'query' || steps.some((step) => isAxis(step.axis)) ? inOrder(found) : found
}
