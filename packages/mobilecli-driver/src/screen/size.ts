import { type TreeNode } from '../tree.js'
import type { DeviceInfo, DeviceInfoResult, Session } from '../types.js'

/**
 * The size of the screen, also after a turn of the device.
 */

/**
 * The size of the screen as the device is held now. `session.device` has
 * the size of `device.info` at the start of the session, and the driver
 * keeps it there: it only changes when the device turns, and a turn shows
 * in the UI tree. After a turn the screen is wider or taller than before,
 * and so is the element at the top of the tree, the app or the screen
 * itself. A dialog or a part of the screen never is.
 * - With a last look at the screen that shows no turn: the size that the
 *   driver has, without a call. A wait for an element looks at the screen
 *   before every gesture, so a gesture on an element costs no call.
 * - Without a last look, as after an action (the driver forgets the screen
 *   then), or after a turn: `device.info` again, and the driver keeps the
 *   new size.
 * A turn from outside the driver (the app, adb, simctl) between the last
 * look and a command that does not look itself is not seen.
 */
export async function getScreenSize (session: Session): Promise<NonNullable<DeviceInfo['screenSize']>> {
    const known = session.device.screenSize
    if (known && session.lastDump && !hasTurned(session.lastDump.tree, known)) {
        return known
    }
    const { device } = await session.rpc.call<DeviceInfoResult>('device.info', { deviceId: session.device.id })
    if (device.screenSize) {
        session.device = { ...session.device, screenSize: { ...known, ...device.screenSize } }
    }
    return session.device.screenSize ?? { width: Infinity, height: Infinity }
}

/**
 * Whether an element at the top of the UI tree is wider or taller than the
 * screen of that size: then the device turned. A pixel more is rounding.
 */
function hasTurned (tree: TreeNode[], { width, height }: NonNullable<DeviceInfo['screenSize']>) {
    return tree.some(({ rect }) => rect.width > width + 1 || rect.height > height + 1)
}
