import { SENSITIVE_DATA_REPLACER } from '@wdio/logger'
import { CommandRuntimeOptions } from 'webdriver'

/**
 * What the log shows of a command: no typed text, no picture.
 */

/**
 * the commands with a text that `{ mask: true }` hides, and where it is in
 * their parameters
 */
const TEXT_PARAMETERS: Record<string, number> = {
    elementSendKeys: 1,
    setElementValue: 1
}

/**
 * By name as well: a project can have a second copy of `webdriver`, whose
 * options are not an instance of the class that the driver imports.
 */
function isRuntimeOptions (value: unknown): value is CommandRuntimeOptions {
    return value instanceof CommandRuntimeOptions ||
        (typeof value === 'object' && value !== null && value.constructor.name === CommandRuntimeOptions.name)
}

/**
 * The parameters of a command as the log and the events show them. With
 * `{ mask: true }` (the `CommandRuntimeOptions` that WebdriverIO passes as
 * the last parameter) the text is replaced, the same as the `webdriver`
 * package does it. The options themselves are not shown.
 */
export function getShownArgs (name: string, args: unknown[]) {
    const options = args.at(-1)
    if (!isRuntimeOptions(options)) {
        return args
    }

    const shown = args.slice(0, -1)
    const index = TEXT_PARAMETERS[name]
    if (options.mask && index !== undefined && typeof shown[index] === 'string' && shown[index] !== '') {
        shown[index] = SENSITIVE_DATA_REPLACER
    }
    return shown
}

/**
 * The result of a command as the log shows it: a screenshot is cut to its
 * first 61 characters, the same as the `webdriver` package does it. The
 * listeners of the client get the whole result.
 */
export function getLoggedResult (name: string, value: unknown) {
    return /screenshot|recording/i.test(name) && typeof value === 'string' && value.length > 64
        ? `${value.slice(0, 61)}...`
        : value
}
