import { ANDROID, CLASS_NAME, IOS } from '../../../constants.js'
import { ElementError } from '../../../elements.js'
import { getFullTree } from '../../../fullTree.js'
import { dumpUI, getScreenSize } from '../../../screen/index.js'
import { findNodes } from '../../../strategies/byAttribute.js'
import type { TreeNode } from '../../../tree.js'
import type { Session } from '../../../types.js'
import { isInFullTree } from '../../../strategies/xpath.js'
import { flatten } from './shared.js'

/**
 * The element that scrolls: the parent of an element that does, or the
 * first one on the screen.
 */

/**
 * the types of the elements that scroll on iOS
 */
const IOS_SCROLL_TYPES = ['ScrollView', 'Table', 'CollectionView', 'WebView', 'TextView']

const scrolls = ({ type, scrollable }: TreeNode) => Boolean(scrollable) || IOS_SCROLL_TYPES.includes(type)

/**
 * an id for an element of the tree, found by its type and its place among
 * the elements of that type
 */
function registerNode (session: Session, tree: TreeNode[], node: TreeNode, full = false) {
    const index = findNodes(tree, session.device.platform, CLASS_NAME, node.type).indexOf(node)
    return session.elements.register({ using: CLASS_NAME, value: node.type, index, ...(full ? { full } : {}) })
}

/**
 * The tree that an element is in: the UI tree of a look at the screen, or
 * its full tree for an element that was found with XPath, which has other
 * parents there.
 */
function getTreeOf (uiTree: TreeNode[], node?: TreeNode): { tree: TreeNode[], full: boolean } {
    const full = getFullTree(uiTree)?.full
    return node && full && isInFullTree(full, node) ? { tree: full, full: true } : { tree: uiTree, full: false }
}

/**
 * an element in a tree, also one of a chained selector, `undefined` if it
 * is not in the tree
 */
function resolveInTree (session: Session, elementId: string, tree: TreeNode[]) {
    try {
        return session.elements.resolve(elementId, tree, session.device.platform)
    } catch (error) {
        if (error instanceof ElementError && error.name === 'stale element reference') {
            return undefined
        }
        throw error
    }
}

/**
 * The element that an element scrolls in, as XCTest scrolls the scroll
 * view of the element: its nearest parent that scrolls. The UI tree of
 * mobilecli on iOS often has no scroll views, so else the element at the
 * top of the tree that it is in: the screen of the app, without the tab
 * bar, where a swipe over the whole screen would start. Without either,
 * `undefined`: then the swipes go over the whole screen.
 * @return the id of the parent
 */
export async function findScrollParent (session: Session, elementId: string): Promise<string | undefined> {
    session.elements.getQuery(elementId)
    const uiTree = (await dumpUI(session, session.elements.getTreeNeed(elementId))).elements
    const target = resolveInTree(session, elementId, uiTree)
    const { tree, full } = getTreeOf(uiTree, target)
    const parents = (target && findPath(tree, target))?.slice(0, -1) ?? []
    const parent = [...parents].reverse().find(scrolls) ?? parents[0]
    return parent && registerNode(session, tree, parent, full)
}

/**
 * The part of the screen that `mobile: scroll` scrolls without an element:
 * XCUITest takes the app. The UI tree of mobilecli on iOS often has no
 * scroll views, so the first element under the middle of the screen that
 * scrolls, else the first element at the top of the tree under it: the
 * screen of the app, without the tab bar, comes before the toolbars that
 * cover the whole screen. Else the whole screen.
 */
export async function getScreenScrollArea (session: Session) {
    const tree = (await dumpUI(session)).elements
    const screen = await getScreenSize(session)
    const middle = { x: screen.width / 2, y: screen.height / 2 }
    const contains = ({ rect: { x, y, width, height } }: TreeNode) => x <= middle.x && middle.x <= x + width && y <= middle.y && middle.y <= y + height
    const node = flatten(tree).find((node) => scrolls(node) && contains(node)) ?? tree.find(contains)
    return node?.rect ?? { x: 0, y: 0, width: screen.width, height: screen.height }
}

/**
 * Whether a part of an element that is on the screen may be cut off, from
 * the last look, without a new one, and the id of the element it scrolls
 * in, as `findScrollParent`. The part that counts is the one in its nearest
 * parent that scrolls and on the screen:
 * - On iOS the UI tree has the whole frame of an element: it is cut off
 *   when it sticks out of that part, and does not cover it.
 * - On Android the UI tree has only the part of an element that is visible,
 *   so the driver can not tell. It may be cut off when it touches one edge
 *   of that part, and not the edge across from it: then
 *   `device.io.scrollUntil` with `fullyVisible` tells, which knows the whole
 *   size on the device. An element that touches both edges covers the part.
 * A point or pixel of tolerance, as frames are not always whole.
 */
export async function findCutOff (session: Session, node: TreeNode): Promise<{ cutOff: boolean, scrollParentId?: string }> {
    const { tree, full: inFull } = session.lastDump ? getTreeOf(session.lastDump.tree, node) : { tree: undefined, full: false }
    const parents = (tree && findPath(tree, node))?.slice(0, -1) ?? []
    const scrollParent = [...parents].reverse().find(scrolls)
    const screen = await getScreenSize(session)
    const area = scrollParent?.rect ?? { x: 0, y: 0, ...screen }
    const left = Math.max(0, area.x)
    const top = Math.max(0, area.y)
    const right = Math.min(screen.width, area.x + area.width)
    const bottom = Math.min(screen.height, area.y + area.height)
    const { x, y, width, height } = node.rect
    const ios = session.device.platform === IOS
    const cutOff = isCutOff(x, x + width, left, right, ios) || isCutOff(y, y + height, top, bottom, ios)
    const parent = scrollParent ?? parents[0]
    if (!cutOff || !tree || !parent) {
        return { cutOff }
    }
    // as the last look saw it, so the swipes read its place without a new look
    const scrollParentId = registerNode(session, tree, parent, inFull)
    session.elements.observe(scrollParentId, parent, session.settings.stabilityWindow, session.lastDump!.at)
    return { cutOff, scrollParentId }
}

/**
 * whether an element may be cut off on one axis, see `findCutOff`
 */
function isCutOff (start: number, end: number, clipStart: number, clipEnd: number, wholeFrame: boolean) {
    const atStart = start <= clipStart + 1
    const atEnd = end >= clipEnd - 1
    if (atStart && atEnd) {
        return false
    }
    return wholeFrame ? start < clipStart - 1 || end > clipEnd + 1 : atStart || atEnd
}

/**
 * the elements from the top of the tree down to a node, the node last
 */
function findPath (nodes: TreeNode[], target: TreeNode): TreeNode[] | undefined {
    for (const node of nodes) {
        if (node === target) {
            return [node]
        }
        const path = findPath(node.children ?? [], target)
        if (path) {
            return [node, ...path]
        }
    }
    return undefined
}

/**
 * The first scrollable element on the screen, as UiAutomator2 takes it, or
 * else the first `android.widget.ScrollView`, as WebdriverIO: a mobilecli
 * that does not say which elements scroll.
 */
export async function findFirstScrollable (session: Session, name: string): Promise<{ node: TreeNode, tree: TreeNode[] }> {
    const tree = (await dumpUI(session)).elements
    const node = flatten(tree).find(({ scrollable }) => scrollable) ??
        findNodes(tree, ANDROID, CLASS_NAME, 'android.widget.ScrollView')[0]
    if (!node) {
        throw new Error(`"mobile: ${name}" found no scrollable element on the screen: give it an elementId`)
    }
    return { node, tree }
}
