import type { JavaPattern } from './selector.js'

const regExps = new Map<string, RegExp>()

/**
 * A pattern of Java as a regular expression of JavaScript that has to
 * match the whole value (`Matcher.matches`). The flags at the start of a
 * Java pattern (`(?i)`, `(?is)`) become flags of the expression.
 * @throws `invalid selector` for a pattern that can not be read
 */
export function toRegExp ({ regex, dotAll }: JavaPattern): RegExp {
    const key = `${dotAll ? 's' : '-'}${regex}`
    let found = regExps.get(key)
    if (!found) {
        let source = regex
        const flags = new Set<string>(dotAll ? ['s'] : [])
        for (;;) {
            const inline = /^\^?\(\?([imsux]+)\)/.exec(source)
            if (!inline) {
                break
            }
            for (const flag of inline[1]) {
                if (flag === 'i' || flag === 'm' || flag === 's') {
                    flags.add(flag)
                }
            }
            source = source.slice(0, inline[0].startsWith('^') ? 1 : 0) + source.slice(inline[0].length)
        }
        try {
            found = new RegExp(`^(?:${source})$`, [...flags].join(''))
        } catch (error) {
            const failure = new Error(`java.util.regex.PatternSyntaxException: ${(error as Error).message}: ${regex}`)
            failure.name = 'invalid selector'
            throw failure
        }
        regExps.set(key, found)
    }
    return found
}
