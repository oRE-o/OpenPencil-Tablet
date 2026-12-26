import { invoke } from '@tauri-apps/api/core'
import { BaseDirectory, remove, writeFile } from '@tauri-apps/plugin-fs'
import * as v from 'valibot'

const version = v.object({
  name: v.string(),
  digest: v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
  size: v.number(),
  date: v.string()
})
export type TabletVersion = v.InferOutput<typeof version>

export function isTabletPeer(host: string) {
  const parts = host.split('.')
  return parts.length === 4 && parts[0] === '100' && Number(parts[1]) >= 64 &&
    Number(parts[1]) <= 127 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
}

export async function tabletVersions(host: string): Promise<TabletVersion[]> {
  const json = await invoke<string>('tablet_versions', { host })
  return v.parse(v.array(version), JSON.parse(json))
}

export async function tabletDownload(host: string, file: TabletVersion) {
  const data = await invoke<ArrayBuffer>('tablet_download', { host, digest: file.digest })
  return new File([data], file.name, { type: 'application/octet-stream' })
}

// The user's document stays local. Only this command stages a file for transfer.
export async function tabletUpload(host: string, title: string, bytes: Uint8Array) {
  if (bytes.length > 128 * 1024 * 1024) throw new Error('Maximum file size is 128 MiB.')
  const token = Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  const file = 'tablet-sync-' + token + '.fig'
  const name = encodeURIComponent(title.replace(/\.fig$/i, '').replace(/[\\/]/g, '-') + '.fig')
  const options = { baseDir: BaseDirectory.AppCache }
  try {
    await writeFile(file, bytes, options)
    await invoke('tablet_upload', { host, token, name })
  } finally {
    await remove(file, options).catch(() => undefined)
  }
}
