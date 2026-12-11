/**
 * Déclenche le téléchargement d'un fichier côté navigateur,
 * depuis un Blob ou une data URL, via un lien temporaire.
 */
export function downloadFile(filename: string, source: Blob | string): void {
  const isBlob = source instanceof Blob
  const href = isBlob ? URL.createObjectURL(source) : source
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.click()
  if (isBlob) {
    URL.revokeObjectURL(href)
  }
}

/** Minimum de l'API File System Access utilisé (absente du lib DOM). */
export interface SaveFilePickerHandle {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>
    close: () => Promise<void>
  }>
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string
      types?: { description?: string; accept: Record<string, string[]> }[]
    }) => Promise<SaveFilePickerHandle>
  }
}

export type SaveResult = 'saved' | 'cancelled' | 'downloaded'

export interface SaveWithHandleResult {
  status: SaveResult
  handle?: SaveFilePickerHandle
}

/**
 * Réécrit un Blob dans un fichier déjà choisi par l'utilisateur.
 * Renvoie false si le handle n'est plus utilisable (permission retirée,
 * fichier déplacé ou supprimé) afin que l'appelant ouvre le sélecteur.
 */
export async function writeToFileHandle(
  handle: SaveFilePickerHandle,
  blob: Blob,
): Promise<boolean> {
  try {
    const writable = await handle.createWritable()
    await writable.write(blob)
    await writable.close()
    return true
  } catch {
    return false
  }
}

/**
 * Enregistre un fichier en laissant l'utilisateur choisir le nom et
 * l'emplacement (API File System Access), et renvoie le handle retenu
 * pour permettre les sauvegardes suivantes au même endroit (Ctrl+S).
 */
export async function saveFileAsWithHandle(
  suggestedName: string,
  blob: Blob,
  description: string,
  accept: Record<string, string[]>,
): Promise<SaveWithHandleResult> {
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept }],
      })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return { status: 'saved', handle }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { status: 'cancelled' }
      }
      // API indisponible dans ce contexte : téléchargement classique.
    }
  }
  downloadFile(suggestedName, blob)
  return { status: 'downloaded' }
}

/**
 * Enregistre un fichier en laissant l'utilisateur choisir le nom et
 * l'emplacement (API File System Access). Navigateur non compatible
 * ou API refusée : repli sur le téléchargement classique.
 */
export async function saveFileAs(
  suggestedName: string,
  blob: Blob,
  description: string,
  accept: Record<string, string[]>,
): Promise<SaveResult> {
  const result = await saveFileAsWithHandle(suggestedName, blob, description, accept)
  return result.status
}
