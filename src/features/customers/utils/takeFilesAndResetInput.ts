/**
 * Snapshot a file input's FileList, then reset the input so the same files
 * can be chosen again. Must copy first: setting value to '' clears the live FileList.
 */
export function takeFilesAndResetInput(input: HTMLInputElement): File[] {
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  return files
}
