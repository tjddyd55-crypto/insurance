import { describe, expect, it } from 'vitest'
import { takeFilesAndResetInput } from './takeFilesAndResetInput'

function makeLiveFileInput(files: File[]): HTMLInputElement {
  const live = { current: files }
  const fileList = {
    get length() {
      return live.current.length
    },
    item(index: number) {
      return live.current[index] ?? null
    },
    *[Symbol.iterator]() {
      yield* live.current
    },
  } as FileList
  return {
    files: fileList,
    get value() {
      return this._value
    },
    set value(next: string) {
      this._value = next
      if (next === '') {
        live.current = []
      }
    },
    _value: files.length ? `C:\\fakepath\\${files[0]?.name ?? ''}` : '',
  } as unknown as HTMLInputElement
}

describe('takeFilesAndResetInput', () => {
  it('copies selected files before reset so the live FileList can be cleared', () => {
    const input = makeLiveFileInput([
      new File(['pdf-bytes'], 'qa-policy.pdf', { type: 'application/pdf' }),
      new File(['png-bytes'], 'qa-photo.png', { type: 'image/png' }),
    ])
    const copied = takeFilesAndResetInput(input)
    expect(copied.map((file) => file.name)).toEqual(['qa-policy.pdf', 'qa-photo.png'])
    expect(copied).toHaveLength(2)
    expect(input.files).toHaveLength(0)
    expect(input.value).toBe('')
  })

  it('returns an empty array when nothing is selected', () => {
    const input = makeLiveFileInput([])
    expect(takeFilesAndResetInput(input)).toEqual([])
    expect(input.value).toBe('')
  })
})
