import { getAttributeDefinition } from '../../attributes.js'
import { ANDROID } from '../../constants.js'
import { waitForVisible } from '../../screen/index.js'
import { getNodeText } from '../../tree.js'
import type { Session } from '../../types.js'

/**
 * `getText()`: on iOS the text of the element, else its label, else its value. On
 * Android what UiAutomator2 returns: the position of a slider, else the text, else
 * the hint. It waits until the element is visible.
 * Mobilewright: `locator.getText()`. mobilecli: `device.dump.ui`
 */
export async function getElementText (session: Session, elementId: string) {
    const node = await waitForVisible(session, elementId)
    if (session.device.platform === ANDROID) {
        return getAttributeDefinition(session, 'text').read(node, session) ?? ''
    }
    return getNodeText(node)
}
