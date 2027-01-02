import logger from '@wdio/logger'

import { IOS, PACKAGE_NAME } from '../../../constants.js'
import { getScreenSize } from '../../../screen/index.js'
import type { TreeNode } from '../../../tree.js'
import type { Session } from '../../../types.js'
import { type Direction, type ScrollElement } from './options.js'

/**
 * The direction to swipe in, to bring an element onto the screen.
 */

const log = logger(PACKAGE_NAME)

/**
 * The way to swipe that brings an element that is scrolled away onto the
 * screen, from where it is in the UI tree, on iOS only: on Android an
 * element that is scrolled away is not in the tree. Only for the loop of
 * the driver: `device.io.scrollUntil` does the same on the device. It
 * uses what `isDisplayed()` saw of the element right before, so it does
 * not look at the screen again. Up and down go first, as in Mobilewright, which only
 * swipes up or down. A finger that swipes up shows what is further down.
 * mobilecli leaves the elements above and to the left of the screen out
 * of the tree today (also one that is only partly above it), so down and
 * right are for when it keeps them.
 * @return `undefined` if the driver does not know where the element is
 */
export async function getDirectionToReveal (session: Session, { elementId }: ScrollElement): Promise<Direction | undefined> {
    if (session.device.platform !== IOS || !elementId) {
        return undefined
    }
    /**
     * Without an age limit: the look of `isDisplayed()` can be older than
     * `screenFreshTime` when it also read the size of the screen, and with
     * `screenFreshTime` 0 it always is. The driver forgets what it saw when
     * it does something on the screen, so this is the look after the last
     * swipe.
     */
    const node = session.elements.getObservation(elementId, Infinity)?.node
    if (!node) {
        return undefined
    }
    const direction = await getDirection(session, node.rect)
    if (direction) {
        log.info(`The element is ${direction === 'up' ? 'below' : direction === 'down' ? 'above' : `to the ${direction === 'left' ? 'right' : 'left'} of`} the screen: swiping ${direction}`)
    }
    return direction
}

async function getDirection (session: Session, { x, y, width, height }: TreeNode['rect']): Promise<Direction | undefined> {
    if (y + height <= 0) {
        return 'down'
    }
    const screen = await getScreenSize(session)
    if (y >= screen.height) {
        return 'up'
    }
    if (x >= screen.width) {
        return 'left'
    }
    if (x + width <= 0) {
        return 'right'
    }
    return undefined
}
