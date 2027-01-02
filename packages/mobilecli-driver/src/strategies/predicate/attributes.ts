import { PACKAGE_NAME } from '../../constants.js'
import { listOf } from './error.js'

/**
 * The attributes of an element in a predicate string: those of
 * WebDriverAgent (`FBElement`), which also takes each of them with `wd`
 * before it (`wdName`).
 *
 * What the driver can match is what the full tree of mobilecli has, see
 * `fullTree.ts`. Measured on 2027-01-02 with a copy of the agent of
 * mobilecli on an iOS 27.2 simulator:
 * - `later`: mobilecli can return them with its one snapshot of the screen
 *   for under 5 ms (`accessible`, `traits`, `minValue`, `maxValue`), it
 *   does not do so yet
 * - `never`: what costs a call for every element, or is not a value of the
 *   screen. `hittable` took 20 to 47 ms for a screen and did not say what
 *   XCUITest says.
 */

export type AttributeKind = 'text' | 'boolean' | 'number' | 'rect'

export interface SupportedAttribute {
    kind: AttributeKind
}

export const SUPPORTED_ATTRIBUTES = {
    name: { kind: 'text' },
    label: { kind: 'text' },
    value: { kind: 'text' },
    type: { kind: 'text' },
    placeholderValue: { kind: 'text' },
    enabled: { kind: 'boolean' },
    visible: { kind: 'boolean' },
    selected: { kind: 'boolean' },
    focused: { kind: 'boolean' },
    index: { kind: 'number' },
    rect: { kind: 'rect' }
} as const satisfies Record<string, SupportedAttribute>

export type AttributeName = keyof typeof SUPPORTED_ATTRIBUTES

/**
 * the parts of `rect`: `rect.x`, `rect.width`
 */
export const RECT_PARTS = ['x', 'y', 'width', 'height'] as const

/**
 * attributes that mobilecli does not return yet, and could
 */
const LATER_ATTRIBUTES = ['accessible', 'accessibilityContainer', 'nativeAccessibilityElement', 'traits', 'minValue', 'maxValue']

/**
 * attributes that the driver will not get, and why
 */
const NEVER_ATTRIBUTES: Record<string, string> = {
    hittable: 'XCUITest asks the device for it with a call for every element, which mobilecli does not do. An element that is "visible" and "enabled" can be tapped',
    customActions: 'XCUITest asks the device for it with a call for every element, which mobilecli does not do',
    UID: 'it is the id that WebDriverAgent gives an element, and the driver does not use WebDriverAgent',
    frame: 'it is not a value that a predicate can compare. Use "rect.x", "rect.y", "rect.width" and "rect.height"',
    nativeFrame: 'it is not a value that a predicate can compare. Use "rect.x", "rect.y", "rect.width" and "rect.height"'
}

/**
 * names that are not an attribute of WebDriverAgent, and the attribute
 * that a user means with them
 */
const MEANT: Record<string, AttributeName> = {
    identifier: 'name',
    accessibilityIdentifier: 'name',
    id: 'name',
    title: 'label',
    text: 'label',
    elementType: 'type',
    class: 'type',
    className: 'type',
    hasFocus: 'focused',
    isEnabled: 'enabled',
    isVisible: 'visible',
    displayed: 'visible',
    isSelected: 'selected',
    placeholder: 'placeholderValue',
    x: 'rect',
    y: 'rect',
    width: 'rect',
    height: 'rect'
}

const supportedNames = () => listOf(Object.keys(SUPPORTED_ATTRIBUTES).map((name) => `"${name}"`))

/**
 * `wdName` is `name` and `wdUID` is `UID`, as in WebDriverAgent
 */
function withoutWd (name: string) {
    if (!/^wd[A-Z]/.test(name)) {
        return name
    }
    const rest = name.slice(2)
    return rest === rest.toUpperCase() ? rest : rest[0].toLowerCase() + rest.slice(1)
}

/**
 * The attribute that a name in a predicate string stands for.
 * @return the attribute, or why the name can not be used: a sentence
 *         without a full stop
 */
export function resolveAttribute (written: string): { name: AttributeName } | { reason: string } {
    const name = withoutWd(written)
    if (Object.hasOwn(SUPPORTED_ATTRIBUTES, name)) {
        return { name: name as AttributeName }
    }
    if (LATER_ATTRIBUTES.includes(name)) {
        return {
            reason: `the attribute "${written}" is not supported yet: mobilecli does not return it for an element. ` +
                `${PACKAGE_NAME} supports ${supportedNames()}`
        }
    }
    if (Object.hasOwn(NEVER_ATTRIBUTES, name)) {
        return { reason: `the attribute "${written}" is not supported: ${NEVER_ATTRIBUTES[name]}` }
    }
    const known = [...Object.keys(SUPPORTED_ATTRIBUTES), ...LATER_ATTRIBUTES, ...Object.keys(NEVER_ATTRIBUTES)]
    const sameLetters = known.find((candidate) => candidate.toLowerCase() === name.toLowerCase())
    const meant = sameLetters ?? (Object.hasOwn(MEANT, name) ? MEANT[name] : undefined)
    return {
        reason: `"${written}" is not an attribute of an element` +
            (meant ? `. Did you mean "${meant}"${meant === 'rect' ? ` ("rect.${name}")` : ''}?` : `. A text is written between quotes ("${written}").`) +
            ` The attributes are ${supportedNames()}`
    }
}
