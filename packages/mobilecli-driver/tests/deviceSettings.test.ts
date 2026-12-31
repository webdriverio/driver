import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'

import MobilecliDriver from '../src/index.js'
import { ANDROID_DEVICE, IOS_DEVICE, deviceHandlers, getRequests, mockServer } from './__fixtures__/server.js'

vi.mock('@wdio/logger', () => import(path.join(process.cwd(), 'tests', '__mocks__', '@wdio/logger')))

const IOS_REAL_DEVICE = { ...IOS_DEVICE, id: '00008030-000000000000002E', type: 'real' }

const mockSettings = (device: typeof IOS_DEVICE) => mockServer({
    ...deviceHandlers(device),
    'device.settings.apply': () => ({ status: 'ok' })
})

const settingsRequests = (fetchMock: ReturnType<typeof mockServer>) => (
    getRequests(fetchMock).filter(({ method }) => method === 'device.settings.apply')
)

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('mobilecli:autoFillPasswords', () => {
    it('turns AutoFill Passwords off on an iOS simulator when the session starts', async () => {
        const fetchMock = mockSettings(IOS_DEVICE)

        await MobilecliDriver.newSession({ capabilities: { 'mobilecli:autoFillPasswords': false } })

        expect(settingsRequests(fetchMock)).toEqual([
            { method: 'device.settings.apply', params: { deviceId: IOS_DEVICE.id, passwordAutoFill: 'off' } }
        ])
    })

    it('turns AutoFill Passwords on with true', async () => {
        const fetchMock = mockSettings(IOS_DEVICE)

        await MobilecliDriver.newSession({ capabilities: { 'mobilecli:autoFillPasswords': true } })

        expect(settingsRequests(fetchMock)[0].params).toEqual({ deviceId: IOS_DEVICE.id, passwordAutoFill: 'on' })
    })

    it('changes nothing without the capability', async () => {
        const fetchMock = mockSettings(IOS_DEVICE)

        await MobilecliDriver.newSession({ capabilities: {} })

        expect(settingsRequests(fetchMock)).toEqual([])
    })

    it('sends nothing for Android and for a real iOS device', async () => {
        for (const device of [ANDROID_DEVICE, IOS_REAL_DEVICE]) {
            const fetchMock = mockSettings(device)

            await MobilecliDriver.newSession({ capabilities: { 'mobilecli:autoFillPasswords': false } })

            expect(settingsRequests(fetchMock)).toEqual([])
        }
    })

    it('starts no session with a value that is not true or false', async () => {
        mockSettings(IOS_DEVICE)

        await expect(MobilecliDriver.newSession({
            capabilities: { 'mobilecli:autoFillPasswords': 'off' as unknown as boolean }
        })).rejects.toThrow('The capability "mobilecli:autoFillPasswords" has to be true or false, got: "off"')
    })
})
