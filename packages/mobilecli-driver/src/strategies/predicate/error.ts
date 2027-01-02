/**
 * The error of a predicate string that the driver can not read or match.
 * It says what is wrong and where, so that the user can fix the string
 * without the docs of `NSPredicate`.
 * @param text    the predicate string
 * @param reason  what is wrong with it, a sentence without a full stop
 * @param at      where in the string, the index of the character
 */
export function predicateError (text: string, reason: string, at?: number) {
    const where = at === undefined || text.length === 0
        ? ''
        : at >= text.length ? ' at the end' : ` at position ${at + 1} (${quote(text.slice(at, at + 12))}${at + 12 < text.length ? '...' : ''})`
    const error = new Error(`The predicate string "${text}" is not valid${where}: ${reason}`)
    error.name = 'invalid selector'
    return error
}

export const quote = (value: string) => `"${value}"`

/**
 * a list as a sentence has it: `a, b and c`
 */
export function listOf (values: readonly string[], last = 'and') {
    return values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} ${last} ${values[values.length - 1]}`
}
