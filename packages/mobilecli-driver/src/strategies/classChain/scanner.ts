import { classChainError } from './error.js'

/**
 * The reader of a class chain: the steps as they are written, before the
 * rules of `parser.ts`. It reads a chain the way `FBClassChainScanner` of
 * WebDriverAgent 17.7.4 does (`FBClassChainQueryParser.m`), so a chain that
 * Appium reads is read here, and one that it refuses is refused:
 * - no spaces between the parts: `**\/ XCUIElementTypeButton` and `[ 1 ]`
 *   are not read
 * - a predicate is between two backticks or two dollar signs, and such a
 *   character in the predicate is written twice
 * - an axis is the first character of a step, and not after `**\/`
 */

/**
 * where a step looks for its elements, seen from the elements of the step
 * before it
 */
export type Axis = 'child' | 'descendant' | 'parent' | 'ancestor' | 'following' | 'preceding' | 'sibling'

export interface RawGroup {
    kind: 'position' | 'self' | 'descendant'
    text: string
    /**
     * the index of the `[` of the group in the chain
     */
    at: number
}

export interface RawStep {
    axis: Axis
    /**
     * the type as it is written, `undefined` for `*` and for the parent
     */
    type?: string
    /**
     * the index of the step in the chain
     */
    at: number
    groups: RawGroup[]
    /**
     * the index of a second `**\/` before the step
     */
    duplicatedAt?: number
}

const DESCENDANT_MARKER = '**/'

const AXES: Record<string, Axis> = {
    '.': 'parent',
    '^': 'ancestor',
    '>': 'following',
    '<': 'preceding',
    '~': 'sibling'
}

const AXIS_NAMES: Record<string, string> = {
    '.': '".." (the parent)',
    '^': '"^" (the ancestors)',
    '>': '">" (the siblings after)',
    '<': '"<" (the siblings before)',
    '~': '"~" (the siblings)'
}

const isLetter = (character: string | undefined) => character !== undefined && /\p{L}/u.test(character)

const isPositionCharacter = (character: string | undefined) => character !== undefined && /[-0-9]/.test(character)

const STEP = 'a step is a type ("XCUIElementTypeButton") or "*"'
const AFTER_STEP = 'after it comes "/" and the next step, "[" and a predicate or a position, or the end of the chain'

/**
 * Read the steps of a class chain.
 * @throws `invalid selector` at the first character that does not fit
 */
export function scanClassChain (chain: string): RawStep[] {
    if (chain.length === 0) {
        throw classChainError(chain, 'it is empty. A chain is one or more steps, such as "**/XCUIElementTypeButton"')
    }
    let at = 0
    const fail = (reason: string, where = at) => classChainError(chain, reason, where)
    const consumeMarker = () => {
        if (!chain.startsWith(DESCENDANT_MARKER, at)) {
            return false
        }
        at += DESCENDANT_MARKER.length
        return true
    }

    const scanType = (step: RawStep) => {
        if (chain[at] === '*') {
            if (chain[at + 1] === '*') {
                // only the whole marker starts with two stars
                throw fail(`"**" is only read as "${DESCENDANT_MARKER}", before a step: "${DESCENDANT_MARKER}XCUIElementTypeButton"`)
            }
            at++
        } else if (isLetter(chain[at])) {
            const start = at
            while (isLetter(chain[at])) {
                at++
            }
            step.type = chain.slice(start, at)
        } else if (at >= chain.length) {
            throw fail(`a step is missing: ${STEP}`)
        } else if (chain[at] === '/') {
            throw fail(at === 0
                ? `a chain does not start with "/": it starts with a step, or with "${DESCENDANT_MARKER}" for an element anywhere below`
                : `a step is missing between two "/": ${STEP}. An element anywhere below is "/${DESCENDANT_MARKER}" and a step`)
        } else if (chain[at] === ' ') {
            throw fail(`a chain has no spaces between its parts: ${STEP}`)
        } else {
            throw fail(STEP)
        }
        if (at < chain.length && chain[at] !== '/' && chain[at] !== '[') {
            throw fail(chain[at] === ' '
                ? `a chain has no spaces between its parts: ${AFTER_STEP}`
                : `a type has letters only: ${AFTER_STEP}`)
        }
    }

    const scanPredicate = (step: RawStep, marker: string) => {
        const start = at
        at += 2
        let text = ''
        for (;;) {
            if (at >= chain.length) {
                throw fail(`the predicate that starts at position ${start + 1} has no end: it is written as [${marker}...${marker}]` +
                    (marker === '`' ? '' : `, and a "${marker}" in it is written twice`), chain.length)
            }
            if (chain[at] !== marker) {
                text += chain[at++]
                continue
            }
            // a doubled marker stands for the marker itself
            if (chain[at + 1] === marker) {
                text += marker
                at += 2
                continue
            }
            at++
            break
        }
        if (text.length === 0) {
            throw fail(`the predicate is empty: it is written as [${marker}name == "Login"${marker}]`, start)
        }
        if (chain[at] !== ']') {
            throw fail(`the predicate ends with ${marker}], and a "${marker}" in the predicate is written twice`)
        }
        at++
        step.groups.push({ kind: marker === '`' ? 'self' : 'descendant', text, at: start })
    }

    const scanPosition = (step: RawStep) => {
        const start = at
        at++
        while (isPositionCharacter(chain[at])) {
            at++
        }
        if (chain[at] !== ']') {
            throw fail('a position is a whole number without spaces, such as [2] or [-1]')
        }
        step.groups.push({ kind: 'position', text: chain.slice(start + 1, at), at: start })
        at++
    }

    const scanGroup = (step: RawStep) => {
        const next = chain[at + 1]
        if (next === '`' || next === '$') {
            return scanPredicate(step, next)
        }
        if (step.axis !== 'parent' && isPositionCharacter(next)) {
            return scanPosition(step)
        }
        at++
        if (step.axis === 'parent' && isPositionCharacter(next)) {
            throw fail('the parent ("..") is one element and takes no position, only predicates')
        }
        throw fail(next === ' '
            ? 'a chain has no spaces between its parts: after "[" comes a predicate ([`name == "Login"`] or [$name == "Login"$]) or a position ([2])'
            : 'after "[" comes a predicate between backticks ([`name == "Login"`]) or dollar signs ([$name == "Login"$]), or a position ([2], [-1])')
    }

    const scanAxis = (step: RawStep, afterMarker: boolean) => {
        const axis = AXES[chain[at] ?? '']
        if (!axis) {
            return
        }
        if (afterMarker) {
            throw fail(`${AXIS_NAMES[chain[at]]} can not follow "${DESCENDANT_MARKER}": it starts at the elements of the step before it`)
        }
        if (axis === 'parent' && chain[at + 1] !== '.') {
            throw fail('the parent is written with two dots: ".."')
        }
        step.axis = axis
        at += axis === 'parent' ? 2 : 1
    }

    const steps: RawStep[] = []
    let isDescendant = consumeMarker()
    for (;;) {
        const step: RawStep = { axis: isDescendant ? 'descendant' : 'child', at, groups: [] }
        const markerAt = at
        while (consumeMarker()) {
            step.duplicatedAt ??= markerAt
        }
        scanAxis(step, isDescendant)
        if (step.axis === 'parent') {
            // the parent has no type, only the end of the step can follow
            if (at < chain.length && chain[at] !== '/' && chain[at] !== '[') {
                throw fail(`the parent ("..") has no type: ${AFTER_STEP}. The ancestors of a type are "^XCUIElementTypeOther"`)
            }
        } else {
            scanType(step)
        }
        while (chain[at] === '[') {
            scanGroup(step)
        }
        steps.push(step)
        if (at >= chain.length) {
            return steps
        }
        if (chain[at] !== '/') {
            throw fail(chain[at] === ' ' ? `a chain has no spaces between its parts: ${AFTER_STEP}` : AFTER_STEP)
        }
        at++
        isDescendant = consumeMarker()
    }
}
