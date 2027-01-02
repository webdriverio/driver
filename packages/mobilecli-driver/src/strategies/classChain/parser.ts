import { IOS_ELEMENT_TYPES } from '../../fullTree.js'
import { parsePredicate, type Predicate } from '../predicate/parser.js'
import { classChainError } from './error.js'
import { scanClassChain, type Axis } from './scanner.js'

/**
 * The rules of a class chain, after `scanner.ts` has read its steps: a type
 * that exists, at most one position that comes last, predicates that can be
 * read. They are the rules of `FBClassChainQueryParser` of WebDriverAgent
 * 17.7.4, apart from two that were measured on 2027-01-02 with Appium and
 * are different here on purpose:
 * - a type that WebDriverAgent does not know but that starts with
 *   `XCUIElementType` (`XCUIElementTypeFoo`, `XCUIElementTypebutton`) is
 *   every `XCUIElementTypeOther` there, without an error. Here it fails.
 * - a predicate that can not be read is an `unknown error` there. Here it
 *   is an `invalid selector`, as the rest of a chain that can not be read.
 */

export interface ChainPredicate {
    /**
     * `self`: the element matches. `descendant`: an element below it does.
     */
    kind: 'self' | 'descendant'
    predicate: Predicate
    text: string
}

export interface Step {
    axis: Axis
    /**
     * the type without `XCUIElementType`, `undefined` for any type
     */
    type?: string
    predicates: ChainPredicate[]
    /**
     * the place among the elements that the step matches, from 1, or from
     * the end with a negative number
     */
    position?: number
}

const TYPE_PREFIX = 'XCUIElementType'

const MAX_POSITION = 2147483647

/**
 * the type of a step without `XCUIElementType`, `undefined` for any type
 */
function readType (chain: string, written: string, at: number) {
    const name = written.startsWith(TYPE_PREFIX) ? written.slice(TYPE_PREFIX.length) : undefined
    if (name !== undefined && IOS_ELEMENT_TYPES.includes(name)) {
        return name === 'Any' ? undefined : name
    }
    const bare = (written.toLowerCase().startsWith(TYPE_PREFIX.toLowerCase()) ? written.slice(TYPE_PREFIX.length) : written).toLowerCase()
    const meant = IOS_ELEMENT_TYPES.find((type) => type.toLowerCase() === bare)
    throw classChainError(
        chain,
        `"${written}" is not a type of an element` +
        (meant ? `. Did you mean "${TYPE_PREFIX}${meant}"?` : `. A type is written as in the page source, such as "${TYPE_PREFIX}Button", and "*" is any type`),
        at
    )
}

function readPosition (chain: string, text: string, at: number) {
    const position = /^-?\d+$/.test(text) ? Number(text) : 0
    if (position === 0 || Math.abs(position) > MAX_POSITION) {
        throw classChainError(chain, `the position "${text}" is not a whole number other than 0: the first element is [1], the last one is [-1]`, at)
    }
    return position
}

function readPredicate (chain: string, text: string, at: number) {
    try {
        return parsePredicate(text)
    } catch (error) {
        throw classChainError(chain, `its predicate can not be used. ${(error as Error).message}`, at)
    }
}

const parsed = new Map<string, Step[]>()
const MAX_PARSED = 500

/**
 * Read a class chain.
 * @throws `invalid selector` for a chain that can not be read or matched,
 *         with what is wrong and where
 */
export function parseClassChain (chain: string): Step[] {
    const known = parsed.get(chain)
    if (known) {
        return known
    }
    const steps = scanClassChain(chain).map((raw): Step => {
        if (raw.duplicatedAt !== undefined) {
            throw classChainError(chain, '"**/" is written once before a step: it already stands for an element at any depth', raw.duplicatedAt)
        }
        const step: Step = { axis: raw.axis, predicates: [] }
        if (raw.type !== undefined) {
            const type = readType(chain, raw.type, raw.at + (raw.axis === 'child' || raw.axis === 'descendant' ? 0 : 1))
            if (type !== undefined) {
                step.type = type
            }
        }
        for (const group of raw.groups) {
            if (group.kind === 'position') {
                if (step.position !== undefined) {
                    throw classChainError(chain, 'a step has one position', group.at)
                }
                step.position = readPosition(chain, group.text, group.at)
            } else {
                if (step.position !== undefined) {
                    throw classChainError(chain, 'a predicate comes before the position of its step: [`name == "Login"`][1]', group.at)
                }
                step.predicates.push({ kind: group.kind, predicate: readPredicate(chain, group.text, group.at), text: group.text })
            }
        }
        return step
    })
    if (parsed.size >= MAX_PARSED) {
        parsed.clear()
    }
    parsed.set(chain, steps)
    return steps
}
