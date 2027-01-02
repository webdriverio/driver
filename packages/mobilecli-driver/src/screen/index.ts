/**
 * What the commands share. mobilecli only knows the screen, not elements:
 * every command reads the UI tree (`device.dump.ui`) and looks up its
 * element in it.
 *
 * The commands wait the way Mobilewright does (`locator.ts` of
 * `mobilewright-core`), so that a test does not need waits of its own:
 * - an action (tap, type, clear) waits until the element is visible, is
 *   enabled and has stable bounds
 * - a read (text, value) waits until the element is visible
 * How long they wait is a setting of the session, see `getWaitOptions`.
 *
 * A look at the screen is the slow part (100 to 250 ms), so the driver
 * remembers what it saw of an element, see `Observation`. WebdriverIO finds
 * an element and sends the command for it right after: the command uses
 * what the find saw.
 */

export { sleep, dumpUI, hasTrees, getLastUITree, forgetScreen, act } from './look.js'
export { findElementReferences } from './find.js'
export { getNode, peekNode, readNode, getInViewInLastLook } from './read.js'
export { getScreenSize } from './size.js'
export { STILL_SCREEN_TIMEOUT, STILL_SCREEN_WINDOW, waitForStillScreen, isStillScreenshot, isScrollIntoViewScreenshot, waitForStillScreenIfNeeded, captureScreen } from './still.js'
export { NOT_IN_TREE_HINT, NOT_IN_FULL_TREE_HINT, waitForVisible, waitForOnScreen, waitForActionable, waitForInView, isOnScreen, isScrolledAway } from './wait.js'
export { getCenter, getInViewRect, tapNode, isPickerWheel, turnPickerWheel, textParams, focusForFill, focusElement, isEmptyIOSField, waitForIOSKeyboard } from './touch.js'
