import { quote } from '../predicate/error.js'

/**
 * The error of a class chain that the driver can not read or match. It
 * says what is wrong and where, so that the user can fix the chain without
 * the docs of WebDriverAgent.
 * @param chain   the class chain
 * @param reason  what is wrong with it, a sentence without a full stop
 * @param at      where in the chain, the index of the character
 */
export function classChainError (chain: string, reason: string, at?: number) {
    const where = at === undefined || chain.length === 0
        ? ''
        : at >= chain.length ? ' at the end' : ` at position ${at + 1} (${quote(chain.slice(at, at + 12))}${at + 12 < chain.length ? '...' : ''})`
    const error = new Error(`The class chain "${chain}" is not valid${where}: ${reason}`)
    error.name = 'invalid selector'
    return error
}
