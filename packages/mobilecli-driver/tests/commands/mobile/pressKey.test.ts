import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'

import { executeScript } from '../../../src/commands/browser/executeScript.js'
import { ANDROID_DEVICE, IOS_DEVICE, getRequests, mockServer } from '../../__fixtures__/server.js'
import { createSession } from '../../__fixtures__/session.js'

vi.mock('@wdio/logger', () => import(path.join(process.cwd(), 'tests', '__mocks__', '@wdio/logger')))

afterEach(() => {
    vi.unstubAllGlobals()
})

const mockPressKey = () => mockServer({
    'device.io.button': () => ({ status: 'ok' }),
    'device.io.keys': () => ({ status: 'ok' })
})

/**
 * what mobilecli gets for `mobile: pressKey` with the params, without the device id
 */
async function send (params: Record<string, unknown>) {
    const fetchMock = mockPressKey()
    await executeScript(createSession(ANDROID_DEVICE), 'mobile: pressKey', [params])
    return getRequests(fetchMock).map(({ method, params: { deviceId, ...rest } }) => {
        expect(deviceId).toBe(ANDROID_DEVICE.id)
        return [method.replace('device.io.', ''), rest]
    })
}

describe('mobile: pressKey', () => {
    it('presses BACK with one device.io.button', async () => {
        expect(await send({ keycode: 4 })).toEqual([['button', { button: 'BACK' }]])
    })

    it('presses each button of mobilecli with device.io.button', async () => {
        expect(await send({ keycode: 3 })).toEqual([['button', { button: 'HOME' }]])
        expect(await send({ keycode: 23 })).toEqual([['button', { button: 'DPAD_CENTER' }]])
        expect(await send({ keycode: 24 })).toEqual([['button', { button: 'VOLUME_UP' }]])
        expect(await send({ keycode: 25 })).toEqual([['button', { button: 'VOLUME_DOWN' }]])
        expect(await send({ keycode: 26 })).toEqual([['button', { button: 'POWER' }]])
        expect(await send({ keycode: 187 })).toEqual([['button', { button: 'APP_SWITCH' }]])
    })

    it('presses ENTER with device.io.keys', async () => {
        expect(await send({ keycode: 66 })).toEqual([['keys', { keys: ['enter'] }]])
    })

    it('presses Ctrl+A with device.io.keys for a metastate with the ctrl bits', async () => {
        expect(await send({ keycode: 29, metastate: 0x3000 })).toEqual([['keys', { keys: ['ctrl+a'] }]])
    })

    it.each([
        ['shift', 0x1, 'shift+a'],
        ['alt', 0x2, 'alt+a'],
        ['ctrl', 0x1000, 'ctrl+a'],
        ['cmd', 0x10000, 'cmd+a'],
        ['shift and ctrl', 0x1001, 'shift+ctrl+a']
    ])('presses the combo with the %s modifier with device.io.keys', async (_name, metastate, key) => {
        expect(await send({ keycode: 29, metastate })).toEqual([['keys', { keys: [key] }]])
    })

    it.each([
        [7, '0'],
        [16, '9'],
        [54, 'z'],
        [131, 'f1'],
        [142, 'f12']
    ])('presses keycode %i as %s with device.io.keys', async (keycode, key) => {
        expect(await send({ keycode })).toEqual([['keys', { keys: [key] }]])
    })

    it.each([
        ['a keycode that is not in the list', { keycode: 5 }, 'has the keycode 5, which is not in the list'],
        ['a keycode that is not an integer', { keycode: '66' }, 'needs a keycode that is an integer'],
        ['a missing keycode', {}, 'needs a keycode that is an integer'],
        ['flags that are not 0', { keycode: 66, flags: 1 }, 'has flags 1'],
        ['isLongPress true', { keycode: 66, isLongPress: true }, 'has isLongPress'],
        ['a source', { keycode: 66, source: 'keyboard' }, 'has a source'],
        ['a metastate bit that is not a modifier', { keycode: 29, metastate: 0x8 }, 'has the metastate 8 with bits other than shift, alt, ctrl and cmd'],
        ['a modifier on a button', { keycode: 4, metastate: 0x1 }, 'has a modifier on the button keycode 4']
    ])('rejects %s before sending anything', async (_name, params, message) => {
        const fetchMock = mockPressKey()

        await expect(executeScript(createSession(ANDROID_DEVICE), 'mobile: pressKey', [params])).rejects.toThrow(message)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is not supported on iOS', async () => {
        const fetchMock = mockPressKey()

        await expect(executeScript(createSession(IOS_DEVICE), 'mobile: pressKey', [{ keycode: 4 }])).rejects.toThrow('the script "mobile: pressKey" is not supported by @wdio/mobilecli-driver')
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
