import { WebDriverProtocol, AppiumProtocol, type Protocol } from '@wdio/protocols'

import { PACKAGE_NAME } from '../constants.js'
import type { Session } from '../types.js'
import { deleteSession } from './browser/deleteSession.js'
import { executeScript } from './browser/executeScript.js'
import { findElement } from './browser/findElement.js'
import { findElements } from './browser/findElements.js'
import { getPageSource } from './browser/getPageSource.js'
import { getTimeouts } from './browser/getTimeouts.js'
import { hideKeyboard } from './browser/hideKeyboard.js'
import { isKeyboardShown } from './browser/isKeyboardShown.js'
import { getWindowHandle } from './browser/getWindowHandle.js'
import { performActions } from './browser/performActions.js'
import { releaseActions } from './browser/releaseActions.js'
import { setTimeouts } from './browser/setTimeouts.js'
import { takeScreenshot } from './browser/takeScreenshot.js'
import { elementClear } from './element/elementClear.js'
import { elementClick } from './element/elementClick.js'
import { elementSendKeys } from './element/elementSendKeys.js'
import { findElementFromElement } from './element/findElementFromElement.js'
import { findElementsFromElement } from './element/findElementsFromElement.js'
import { getElementAttribute } from './element/getElementAttribute.js'
import { getElementProperty } from './element/getElementProperty.js'
import { getElementRect } from './element/getElementRect.js'
import { getElementText } from './element/getElementText.js'
import { isElementDisplayed } from './element/isElementDisplayed.js'
import { isElementEnabled } from './element/isElementEnabled.js'
import { takeElementScreenshot } from './element/takeElementScreenshot.js'
import { wrapCommand } from './run.js'

/**
 * The commands of the WebDriver protocol that the driver has.
 */

/**
 * A command of the driver: it gets the session, and then the parameters of
 * the WebDriver or Appium command it has the name of. That is what the
 * WebdriverIO commands (`$`, `click`, ...) call.
 */
export type Command = (session: Session, ...args: never[]) => Promise<unknown>

/**
 * The commands that the driver implements, split the way WebdriverIO splits
 * its own commands.
 * - browser commands are about the device and its screen
 * - element commands get the id of an element as their first parameter
 */
export const BROWSER_COMMANDS: Record<string, Command> = {
    deleteSession,
    executeScript,
    findElement,
    findElements,
    getPageSource,
    getTimeouts,
    getWindowHandle,
    hideKeyboard,
    isKeyboardShown,
    performActions,
    releaseActions,
    setTimeouts,
    takeScreenshot
}

export const ELEMENT_COMMANDS: Record<string, Command> = {
    elementClear,
    elementClick,
    elementSendKeys,
    findElementFromElement,
    findElementsFromElement,
    getElementAttribute,
    getElementProperty,
    getElementRect,
    getElementText,
    isElementDisplayed,
    isElementEnabled,
    takeElementScreenshot
}

/**
 * the names of all WebDriver and Appium commands
 */
function getProtocolCommandNames () {
    const names = new Set<string>()
    for (const protocol of [WebDriverProtocol, AppiumProtocol] as Protocol[]) {
        for (const methods of Object.values(protocol)) {
            for (const endpoint of Object.values(methods)) {
                names.add(endpoint.command)
            }
        }
    }
    return names
}

/**
 * The prototype of a session: the commands of the driver, and for every
 * other WebDriver or Appium command a function that says that the driver
 * does not support it. Without it WebdriverIO fails with
 * "this.<command> is not a function".
 */
export function getProtocolCommands (session: Session): PropertyDescriptorMap {
    const prototype: PropertyDescriptorMap = {}

    for (const name of getProtocolCommandNames()) {
        prototype[name] = {
            value: wrapCommand(session, name, async () => {
                throw new Error(`The command "${name}" is not supported by ${PACKAGE_NAME}`)
            })
        }
    }
    for (const [name, command] of Object.entries({ ...BROWSER_COMMANDS, ...ELEMENT_COMMANDS })) {
        prototype[name] = { value: wrapCommand(session, name, command) }
    }

    return prototype
}
