import { ElementError, type Observation } from '../elements.js'
import { isNodeVisible, type TreeNode } from '../tree.js'
import type { Session } from '../types.js'
import { dumpUI, hasTrees } from './look.js'
import { getInViewRect } from './touch.js'

/**
 * What the driver sees of an element that was found before.
 */

/**
 * look at the screen for an element and remember what was seen
 * @return `null` if the element is not on the screen
 * @throws `no such element` if the id is not of this session
 */
export async function look (session: Session, elementId: string): Promise<Observation | null> {
    const { elements: tree } = await dumpUI(session, session.elements.getTreeNeed(elementId))
    try {
        const node = session.elements.resolve(elementId, tree, session.device.platform)
        return session.elements.observe(elementId, node, session.settings.stabilityWindow, session.lastDump!.at)
    } catch (error) {
        if (error instanceof ElementError && error.name === 'stale element reference') {
            session.elements.forgetObservation(elementId)
            return null
        }
        throw error
    }
}

/**
 * an element as it is on the screen now, without waiting
 * @return `null` if the element is not on the screen
 * @throws `no such element` if the id is not of this session
 */
export async function getNode (session: Session, elementId: string): Promise<TreeNode | null> {
    return (await look(session, elementId))?.node ?? null
}

/**
 * An element as it is on the screen now, without waiting and without a
 * look of its own where the driver just looked: what a find or a read saw
 * of it at most `screenFreshTime` ago, else the element in the last look if
 * that is as new and has the tree of the element, else a new look. So
 * `waitForDisplayed()` of WebdriverIO, a find and `isDisplayed()` right
 * after it, is one look, and so is `isDisplayed()` right after a swipe,
 * which looked at its end. Every action forgets what the driver saw.
 * @return `null` if the element is not on the screen
 * @throws `no such element` if the id is not of this session
 */
export async function peekNode (session: Session, elementId: string): Promise<TreeNode | null> {
    const { screenFreshTime, stabilityWindow } = session.settings
    const seen = session.elements.getObservation(elementId, screenFreshTime)
    if (seen) {
        return seen.node
    }
    const dump = session.lastDump
    if (!dump || Date.now() - dump.at >= screenFreshTime || !hasTrees(dump, session.elements.getTreeNeed(elementId))) {
        return getNode(session, elementId)
    }
    try {
        const node = session.elements.resolve(elementId, dump.tree, session.device.platform)
        return session.elements.observe(elementId, node, stabilityWindow, dump.at).node
    } catch (error) {
        if (error instanceof ElementError && error.name === 'stale element reference') {
            session.elements.forgetObservation(elementId)
            return null
        }
        throw error
    }
}

/**
 * An element as it is on the screen, without waiting: what the find saw of
 * it right before, else a new look.
 * @throws `stale element reference` if the element is not on the screen,
 *         so that WebdriverIO finds it again, and `no such element` if the
 *         id is not of this session
 */
export async function readNode (session: Session, elementId: string): Promise<TreeNode> {
    const seen = session.elements.getObservation(elementId, session.settings.screenFreshTime) || await look(session, elementId)
    if (!seen) {
        const { using, value } = session.elements.getQuery(elementId)
        throw new ElementError('stale element reference', `The element with the selector "${value}" (${using}) is not on the screen anymore`)
    }
    return seen.node
}

/**
 * The part of an element that is on the screen in the last look, without
 * a new one, `undefined` if no part of it is on the screen or the look
 * does not have it. Only right after a wait for an element, whose last
 * look showed a screen that holds still. Without a last look, a new one,
 * also when the last look does not have the tree of the element.
 * @throws `no such element` if the id is not of this session
 */
export async function getInViewInLastLook (session: Session, elementId: string): Promise<TreeNode['rect'] | undefined> {
    let node: TreeNode | null
    if (session.lastDump && hasTrees(session.lastDump, session.elements.getTreeNeed(elementId))) {
        try {
            node = session.elements.resolve(elementId, session.lastDump.tree, session.device.platform)
        } catch (error) {
            if (error instanceof ElementError && error.name === 'stale element reference') {
                return undefined
            }
            throw error
        }
    } else {
        node = await getNode(session, elementId)
    }
    return node && isNodeVisible(node) ? getInViewRect(session, node.rect) : undefined
}
