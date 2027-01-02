import { AsyncLocalStorage } from 'node:async_hooks'
import logger from '@wdio/logger'
import { commandCallStructure } from '@wdio/utils'

import { PACKAGE_NAME } from '../constants.js'
import { getWaitOptions } from '../settings.js'
import type { Session } from '../types.js'
import { type Client } from './api.js'
import { getShownArgs, getLoggedResult } from './logging.js'
import { type Command } from './protocol.js'

/**
 * How a command runs: one at a time per session, with its log lines.
 */

const log = logger(PACKAGE_NAME)

/**
 * the sessions that the code that runs now has a command of, see `runAlone`
 */
const running = new AsyncLocalStorage<Set<Session>>()

/**
 * Run a command of a session when the ones before it are done, as an Appium
 * server does it. A command looks at the screen, moves it and looks again,
 * so two at the same time (`Promise.all`) would cross: the screenshot of an
 * element would be cut out at the place from before the swipe of the other.
 * A command that is a part of the one that runs (a command of the client in
 * a replaced command, or in a command hook of WebdriverIO that runs for
 * it) does not wait for it, as that would hang the session.
 */
function runAlone<T> (session: Session, command: () => Promise<T>): Promise<T> {
    const held = running.getStore()
    if (held?.has(session)) {
        return command()
    }
    const result = (session.commandQueue ?? Promise.resolve())
        .then(() => running.run(new Set(held).add(session), command))
    // the next one also runs after one that failed
    session.commandQueue = result.then(() => {}, () => {})
    return result
}

/**
 * Run a command alone, see `runAlone`, log it and tell the listeners of the
 * client about it, the way the `webdriver` package does. Reporters and
 * services listen to these events.
 */
export function wrapCommand (session: Session, name: string, command: Command) {
    return function (this: Client, ...args: unknown[]) {
        return runAlone(session, async () => {
            const shownArgs = getShownArgs(name, args)
            const event = { command: name, method: 'POST', endpoint: session.rpc.url, body: { args: shownArgs } }

            try {
                if (session.ended) {
                    throw new Error(`Can not run "${name}": the session ${session.id} has ended`)
                }

                session.wait = getWaitOptions(session, this.options)
                log.info('COMMAND', commandCallStructure(name, shownArgs))
                this.emit('command', event)
                const value = await command.call(this, session, ...args as never[])
                log.info('RESULT', getLoggedResult(name, value))
                this.emit('result', { ...event, result: { value } })
                return value
            } catch (error) {
                this.emit('result', { ...event, result: { error } })
                throw error
            }
        })
    }
}
