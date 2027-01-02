import type { TreeNode } from '../../tree.js'
import { matches, type Screen, type Subject } from './evaluate.js'
import { parsePredicate } from './parser.js'

/**
 * `-ios predicate string`: a predicate of `NSPredicate` on the attributes
 * of an element (`type == "XCUIElementTypeButton" AND label CONTAINS[c]
 * "login"`), matched in the full tree of mobilecli (`fullTree.ts`):
 * - `attributes.ts`: the attributes of an element, and which of them the
 *   driver can match
 * - `lexer.ts` and `parser.ts`: the reader of the string
 * - `evaluate.ts`: whether an element matches
 * - `error.ts`: the error of a string that can not be read
 */
export { parsePredicate, type Predicate } from './parser.js'
export { matches, type Screen, type Subject } from './evaluate.js'
export { SUPPORTED_ATTRIBUTES } from './attributes.js'

/**
 * whether two elements are the same in every field, with all below them
 */
function isSame (a: TreeNode, b: TreeNode): boolean {
    // what differs most often first: two children of one element are seldom at the same place
    if (a.type !== b.type || a.rect.x !== b.rect.x || a.rect.y !== b.rect.y || a.rect.width !== b.rect.width || a.rect.height !== b.rect.height) {
        return false
    }
    const { children: childrenOfA = [], ...fieldsOfA } = a
    const { children: childrenOfB = [], ...fieldsOfB } = b
    return childrenOfA.length === childrenOfB.length && JSON.stringify(fieldsOfA) === JSON.stringify(fieldsOfB) &&
        childrenOfA.every((child, index) => isSame(child, childrenOfB[index]))
}

/**
 * Find the elements that match a predicate string.
 *
 * The order is that of XCUITest, measured on 2027-01-02 with Appium: level
 * by level from the top of the tree (the app, then its children, then
 * theirs), not the order of the page source that XPath has. So `$` with a
 * predicate is the match that is highest in the tree.
 *
 * iOS reports some elements twice below one parent, such as the scroll bars
 * of a scroll view. XCUITest finds such an element once, and so does the
 * driver: of the children of an element that are the same in every field,
 * with all below them, only the first is searched.
 * @param full     the full tree of a look at the screen
 * @param text     the predicate string
 * @param context  The element that is searched, for a chained selector
 *                 (`$(a).$('-ios predicate string:...')`): the element
 *                 itself and the elements below it, as XCUITest. It has to
 *                 be an element of `full`. Without it the whole tree is
 *                 searched.
 * @param screen   the size of the screen, for `visible`
 * @throws `invalid selector` for a string that can not be read, see
 *         `parsePredicate`
 */
export function findByPredicate (full: TreeNode[], text: string, context?: TreeNode, screen?: Screen): TreeNode[] {
    const predicate = parsePredicate(text)
    const start = context ? findSubject(full, context, screen) : undefined
    if (context && !start) {
        return []
    }
    const found: TreeNode[] = []
    let level: Subject[] = start ? [start] : full.map((node, index) => ({ node, index, screen }))
    while (level.length > 0) {
        const next: Subject[] = []
        for (const subject of level) {
            if (matches(predicate, subject, text)) {
                found.push(subject.node)
            }
            const children = subject.node.children ?? []
            children.forEach((node, index) => {
                if (!children.slice(0, index).some((earlier) => isSame(earlier, node))) {
                    next.push({ node, index, screen })
                }
            })
        }
        level = next
    }
    return found
}

/**
 * an element of the tree with its place among the children of its parent
 */
function findSubject (nodes: TreeNode[], wanted: TreeNode, screen?: Screen): Subject | undefined {
    for (const node of nodes) {
        // an element that is searched has no parent for XCUITest: its `index` is 0
        const found = node === wanted ? { node, index: 0, screen } : findSubject(node.children ?? [], wanted, screen)
        if (found) {
            return found
        }
    }
    return undefined
}
