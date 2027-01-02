import { ANDROID, IOS } from '../constants.js'
import { type TreeNeed } from '../elements.js'
import { setFullTree, toFullTree, getFullTree, hasNodeProperties } from '../fullTree.js'
import { type DumpResult } from '../tree.js'
import type { ScreenDump, Session } from '../types.js'
import { getScreenSize } from './size.js'

/**
 * A look at the screen (`device.dump.ui`), and an action on it.
 */

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * the UI tree of what is on the screen now
 * @param need  Which trees the look takes, see `getTreeNeed` of the element
 *              registry. `ui`: the UI tree of mobilecli. `full`: only the
 *              tree as the device gave it, see `fullTree.ts`, which is
 *              then also the tree of the look. `both`: the UI tree with
 *              the full tree next to it.
 */
export async function dumpUI (session: Session, need: TreeNeed = 'ui') {
    const params = { deviceId: session.device.id }
    const [result, raw] = await Promise.all([
        need === 'full' ? undefined : session.rpc.call<DumpResult>('device.dump.ui', params),
        need === 'ui' ? undefined : session.rpc.call<{ rawData?: unknown }>('device.dump.ui', { ...params, format: 'raw' })
    ])
    const full = raw && toFullTree(raw.rawData, session.device.platform)
    const dump = { ...result, elements: (need === 'full' ? full : result?.elements) || [] }
    session.lastDump = { tree: dump.elements, at: Date.now(), served: new Map(), ...(need === 'full' ? { fullOnly: true } : {}) }
    if (full) {
        /**
         * The size of the screen says which elements XPath sees as
         * `visible` on iOS. The one of this look: after a turn of the
         * device, which the tree shows, `getScreenSize` asks for it again.
         */
        const known = session.device.screenSize
        const screen = known && session.device.platform === IOS ? await getScreenSize(session) : known
        setFullTree(dump.elements, { full: need === 'full' ? dump.elements : full, screen })
        const nodeProperties = session.device.platform === ANDROID && session.nodeProperties === undefined ? hasNodeProperties(raw?.rawData) : undefined
        if (nodeProperties !== undefined) {
            session.nodeProperties = nodeProperties
        }
    }
    return dump
}

/**
 * whether a look at the screen has the trees that an element or a selector
 * needs
 */
export function hasTrees (dump: ScreenDump, need: TreeNeed) {
    return (need === 'ui' || getFullTree(dump.tree) !== undefined) && (need === 'full' || !dump.fullOnly)
}

/**
 * The UI tree of the last look at the screen, `undefined` without a look
 * or when it was a look for XPath only, which has no UI tree. To compare
 * what is on the screen before and after a gesture: the look after it is
 * one of the UI tree.
 */
export function getLastUITree (session: Session) {
    return session.lastDump && !session.lastDump.fullOnly ? session.lastDump.tree : undefined
}

/**
 * forget what the driver saw of the screen
 */
export function forgetScreen (session: Session) {
    session.elements.forgetObservations()
    session.lastDump = undefined
}

/**
 * Do something on the screen. What the driver saw of the elements is not
 * true anymore after it.
 * @param  options.mask  hide the `text` or `value` of the call in the log,
 *                       see `RpcClient.call`
 */
export async function act (
    session: Session,
    method: string,
    params: Record<string, unknown> = {},
    timeout?: number,
    { mask = false }: { mask?: boolean } = {}
) {
    forgetScreen(session)
    try {
        return await session.rpc.call(method, { deviceId: session.device.id, ...params }, timeout, { mask })
    } finally {
        forgetScreen(session)
    }
}
