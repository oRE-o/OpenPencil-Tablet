import { afterEach, expect, test } from 'bun:test'

import { isTabletPeer, tabletDownload, tabletUpload, tabletVersions } from '@/app/tauri/transfer'
import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => { await clearTauriMocks() })

test('accepts only literal tailnet IPv4 addresses', () => {
  for (const host of ['100.64.0.1', '100.127.255.254']) expect(isTabletPeer(host)).toBe(true)
  for (const host of ['100.63.0.1', '100.128.0.1', '100.64.0.256', '100.64.0.1/path', 'localhost']) {
    expect(isTabletPeer(host)).toBe(false)
  }
})

test('lists and fetches only on request, with no side effect on the server', async () => {
  const calls: string[] = []
  const file = { name: 'Art.fig', digest: 'd'.repeat(64), date: 'today', size: 3 }
  await mockTauriIPC((command, args) => {
    calls.push(command)
    if (command === 'tablet_versions') return JSON.stringify([file])
    expect(args).toMatchObject({ digest: file.digest })
    return new ArrayBuffer(3)
  })
  expect(calls).toEqual([])
  const host = '100.64.0.1'
  expect(await tabletVersions(host)).toEqual([file])
  expect(calls).toEqual(['tablet_versions'])
  expect((await tabletDownload(host, file)).name).toBe(file.name)
  expect(calls).toEqual(['tablet_versions', 'tablet_download'])
})

test('a failed send removes only its own temporary copy without a retry', async () => {
  const calls: string[] = []
  await mockTauriIPC((command, args) => {
    calls.push(command)
    if (command === 'tablet_upload') {
      expect(args).toMatchObject({ name: encodeURIComponent('글자-1.fig') })
      throw new Error('offline')
    }
    return null
  })
  await expect(tabletUpload('100.64.0.1', '글자/1.fig', new Uint8Array([1]))).rejects.toThrow('offline')
  expect(calls).toEqual(['plugin:fs|write_file', 'tablet_upload', 'plugin:fs|remove'])
})
