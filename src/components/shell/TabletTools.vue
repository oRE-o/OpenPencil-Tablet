<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { computed, shallowRef } from 'vue'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { errorMessage } from '@open-pencil/std/errors'
import { useLocale } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { openDesignFile, openFileDialog } from '@/app/shell/menu/files'
import { editByTouch } from '@/app/tauri/tablet'
import {
  isTabletPeer,
  tabletDownload,
  tabletUpload,
  tabletVersions,
  type TabletVersion
} from '@/app/tauri/transfer'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

const store = useEditorStore()
const { locale } = useLocale()
const ko = computed(() => locale.value.startsWith('ko') || navigator.language.startsWith('ko'))
const showing = shallowRef(false)
const busy = shallowRef(false)
const message = shallowRef('')
const failed = shallowRef(false)
const host = shallowRef('')
const files = shallowRef<TabletVersion[]>([])
const peerKey = 'tablet-transfer-peer'
const valid = computed(() => isTabletPeer(host.value))

async function toggle() {
  showing.value = !showing.value
  if (showing.value && !host.value) {
    host.value = localStorage.getItem(peerKey) || await invoke<string>('tablet_peer').catch(() => '')
  }
}

function clear() {
  files.value = []
  message.value = ''
  failed.value = false
}

async function transfer(file?: TabletVersion | 'send') {
  if (!valid.value || busy.value) return
  const peer = host.value
  busy.value = true
  failed.value = false
  message.value = ko.value ? '전송 중…' : 'Transferring…'
  try {
    if (file === 'send') {
      const title = store.state.documentName || 'Untitled'
      const bytes = await exportFigFile(store.graph, {
        pageId: store.state.currentPageId,
        documentName: title
      })
      await tabletUpload(peer, title, bytes)
      files.value = []
      message.value = ko.value ? '사본 전송과 검증을 마쳤어요.' : 'Copy sent and verified.'
    } else if (file) {
      await openDesignFile(await tabletDownload(peer, file))
      message.value = ''
      showing.value = false
    } else {
      files.value = await tabletVersions(peer)
      message.value = ko.value ? '새 탭에서 열 사본을 고르세요.' : 'Choose a copy to open in a new tab.'
    }
    localStorage.setItem(peerKey, peer)
  } catch (error) {
    failed.value = true
    message.value = errorMessage(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex items-center gap-1 px-2 pb-1">
    <IconButton :label="ko ? '파일 열기' : 'Open file'" class="size-11" @click="openFileDialog()">
      <icon-lucide-folder-open class="size-5" />
    </IconButton>
    <AppButton
      class="h-11 min-w-0 flex-1 px-1"
      :aria-pressed="editByTouch"
      :variant="editByTouch ? 'soft' : 'outline'"
      @click="editByTouch = !editByTouch"
    >
      <icon-lucide-hand v-if="editByTouch" class="size-4" />
      <icon-lucide-pen-tool v-else class="size-4" />
      <span class="truncate">{{ editByTouch ? (ko ? '터치 편집' : 'Touch') : (ko ? '펜 편집' : 'Pen') }}</span>
    </AppButton>
    <AppButton
      class="h-11 px-2"
      :aria-expanded="showing"
      :disabled="busy"
      :variant="showing ? 'soft' : 'outline'"
      @click="toggle"
    >
      <icon-lucide-arrow-up-down class="size-4" />
      {{ ko ? '동기화' : 'Sync' }}
    </AppButton>
  </div>
  <div v-if="showing" class="space-y-2 border-t border-border p-2 text-xs text-surface">
    <p>{{ ko ? '버튼을 누를 때만 사본을 전송해요.' : 'Manual copies only. No background sync.' }}</p>
    <label class="block text-muted">
      Tailscale IPv4
      <input
        v-model.trim="host"
        type="text"
        :disabled="busy"
        spellcheck="false"
        autocomplete="off"
        placeholder="100.x.x.x"
        class="mt-1 block h-10 w-full rounded border border-border bg-input px-2 text-surface"
        @input="clear"
      />
    </label>
    <div class="flex gap-1">
      <AppButton class="h-11 flex-1" variant="outline" :disabled="!valid || busy" @click="transfer()">
        {{ ko ? '가져오기' : 'Browse' }}
      </AppButton>
      <AppButton class="h-11 flex-1" color="primary" variant="solid" :disabled="!valid || busy" @click="transfer('send')">
        {{ ko ? '사본 보내기' : 'Send copy' }}
      </AppButton>
    </div>
    <p role="status" class="break-words" :class="failed ? 'text-error' : 'text-muted'">{{ message }}</p>
    <div v-if="files.length" class="max-h-48 overflow-y-auto overscroll-contain">
      <button
        v-for="file in files"
        :key="file.digest + file.name + file.date"
        type="button"
        :disabled="busy"
        class="block min-h-12 w-full rounded px-2 py-1 text-start hover:bg-hover"
        @click="transfer(file)"
      >
        <span class="block truncate">{{ file.name }}</span>
        <span class="text-muted">{{ file.date }} · {{ (file.size / 1048576).toFixed(1) }} MiB</span>
      </button>
    </div>
  </div>
</template>
