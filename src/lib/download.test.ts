import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveFileAsWithHandle, writeToFileHandle } from './download'
import type { SaveFilePickerHandle } from './download'

describe('saveFileAsWithHandle & writeToFileHandle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('retourne le handle choisi et permet de réécrire au même endroit', async () => {
    const writes: Blob[] = []
    const handle: SaveFilePickerHandle = {
      createWritable: vi.fn(async () => ({
        write: vi.fn(async (data: Blob) => {
          writes.push(data)
        }),
        close: vi.fn(async () => {}),
      })),
    }
    vi.stubGlobal('window', {
      showSaveFilePicker: vi.fn(async () => handle),
    })

    const first = new Blob(['{"v":1}'], { type: 'application/json' })
    const res = await saveFileAsWithHandle('test.meriz.json', first, 'Modèle Meriz', {
      'application/json': ['.json'],
    })

    expect(res.status).toBe('saved')
    expect(res.handle).toBe(handle)
    expect(writes).toHaveLength(1)

    const second = new Blob(['{"v":2}'], { type: 'application/json' })
    const rewritten = await writeToFileHandle(res.handle!, second)

    expect(rewritten).toBe(true)
    expect(writes).toHaveLength(2)
  })

  it('renvoie cancelled si l’utilisateur annule le sélecteur', async () => {
    vi.stubGlobal('window', {
      showSaveFilePicker: vi.fn(async () => {
        throw new DOMException('Cancelled', 'AbortError')
      }),
    })

    const res = await saveFileAsWithHandle(
      'test.meriz.json',
      new Blob(['{}'], { type: 'application/json' }),
      'Modèle Meriz',
      { 'application/json': ['.json'] },
    )

    expect(res.status).toBe('cancelled')
    expect(res.handle).toBeUndefined()
  })

  it('renvoie false si la réécriture sur un handle expiré échoue', async () => {
    const brokenHandle: SaveFilePickerHandle = {
      createWritable: vi.fn(async () => {
        throw new Error('Permission denied')
      }),
    }

    const ok = await writeToFileHandle(
      brokenHandle,
      new Blob(['{}'], { type: 'application/json' }),
    )

    expect(ok).toBe(false)
  })
})
