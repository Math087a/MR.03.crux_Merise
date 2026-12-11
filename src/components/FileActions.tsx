import { useCallback, useEffect, useRef, useState } from 'react'
import { EXAM_MODE } from '../lib/examMode'
import { useToast } from './ui/toastContext'
import { t } from "../i18n/runtime"
import { useLanguage } from "../lib/useLanguage"
import { Icon } from './ui/Icon'
import { useReactFlow } from '@xyflow/react'
import type { McdEditorState } from '../model/mcdReducer'
import type { MpdSettings } from '../model/mpd'
import { fileNameFor, serializeModel } from '../lib/persistence'
import { exportToPng } from '../lib/exportImage'
import { saveFileAs, saveFileAsWithHandle, writeToFileHandle } from '../lib/download'
import type { SaveFilePickerHandle } from '../lib/download'

/** Mémorise le dernier fichier choisi par document pour réécrire au même endroit sur Ctrl+S. */
const savedFileHandles = new Map<string, SaveFilePickerHandle>()

interface FileActionsProps {
  exportImage?: boolean
  exportModel?: boolean
  state: McdEditorState
  /** Réglages MPD (dialecte, surcharges de types), enregistrés avec le modèle. */
  mpdSettings: MpdSettings
  /** Identifiant stable du document courant (clé du handle de sauvegarde). */
  documentId?: string
  /** Nom du document : il nomme le fichier exporté et y est enregistré. */
  documentName: string
  /** L'export PNG capture le DOM du canvas : il faut la vue MCD affichée. */
  mcdVisible: boolean
  /** Crée un nouveau document et l'ouvre. Absent hors de l'espace documents. */
  onNewDocument?: () => void
  /** Importe un fichier comme nouveau document : message d'erreur, ou null. */
  onImportFile?: (file: File) => Promise<string | null>
}

const buttonClass =
  'inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 py-1.5 text-sm hover:bg-shell'

/**
 * Actions fichier du document courant : Nouveau et Ouvrir créent un
 * autre document (le courant est déjà sauvegardé), Enregistrer exporte
 * le document en fichier, Exporter en image produit un PNG du MCD.
 */
export function FileActions({
  exportImage = true,
  exportModel = true,
  state,
  mpdSettings,
  documentId,
  documentName,
  mcdVisible,
  onNewDocument,
}: FileActionsProps) {
  useLanguage()
  const setStatus = useToast()
  const { getNodes, getEdges } = useReactFlow()
  const savingRef = useRef(false)
  const [saveMenuOpen, setSaveMenuOpen] = useState(false)
  const saveGroupRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!saveMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (saveGroupRef.current && !saveGroupRef.current.contains(event.target as Node)) {
        setSaveMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSaveMenuOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [saveMenuOpen])

  const handleSave = useCallback(async (forcePicker: boolean) => {
    if (!exportModel || savingRef.current) return
    savingRef.current = true
    try {
      const blob = new Blob([serializeModel(state, mpdSettings, documentName)], {
        type: 'application/json',
      })
      const handleKey = documentId ?? documentName
      if (!forcePicker) {
        const existingHandle = savedFileHandles.get(handleKey)
        if (existingHandle) {
          const ok = await writeToFileHandle(existingHandle, blob)
          if (ok) {
            setStatus({ kind: 'info', text: t("Document enregistré en fichier.") })
            return
          }
          savedFileHandles.delete(handleKey)
        }
      }
      const result = await saveFileAsWithHandle(fileNameFor(documentName), blob, t("Modèle Meriz"), {
        'application/json': ['.json'],
      })
      if (result.status === 'cancelled') {
        setStatus({ kind: 'info', text: t("Enregistrement annulé.") })
      } else {
        if (result.handle) {
          savedFileHandles.set(handleKey, result.handle)
        }
        setStatus({
          kind: 'info',
          text: result.status === 'saved' ? t("Document enregistré en fichier.") : t("Document téléchargé."),
        })
      }
    } finally {
      savingRef.current = false
    }
  }, [exportModel, state, mpdSettings, documentId, documentName, setStatus])

  // Ctrl+S enregistre directement au même endroit (ou ouvre l'explorateur la première fois).
  // Ctrl+Shift+S ouvre toujours l'explorateur pour choisir un nouvel emplacement.
  // Phase de capture pour bloquer l'enregistrement HTML du navigateur avant tout stopPropagation interne.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return
      if (event.key.toLowerCase() !== 's') return
      event.preventDefault()
      event.stopPropagation()
      if (!exportModel) return
      setSaveMenuOpen(false)
      void handleSave(event.shiftKey)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [exportModel, handleSave])

  const handleExport = async () => {
    if (!exportImage) return
    if (!mcdVisible) {
      setStatus({ kind: 'error', text: t("Erreur : ouvrez la vue MCD pour exporter l'image.") })
      return
    }
    const nodes = getNodes()
    if (nodes.length === 0) {
      setStatus({ kind: 'error', text: t("Erreur : rien à exporter, le modèle est vide.") })
      return
    }
    const viewportElement = document.querySelector<HTMLElement>('.react-flow__viewport')
    if (!viewportElement) {
      setStatus({ kind: 'error', text: t("Erreur : la zone de dessin est introuvable.") })
      return
    }
    try {
      const dataUrl = await exportToPng(nodes, viewportElement, getEdges())
      const blob = await (await fetch(dataUrl)).blob()
      const imageName = fileNameFor(documentName).replace(/\.meriz\.json$/, '.png')
      const result = await saveFileAs(imageName, blob, t("Image PNG"), { 'image/png': ['.png'] })
      if (result === 'cancelled') {
        setStatus({ kind: 'info', text: t("Export annulé.") })
      } else {
        setStatus({ kind: 'info', text: t("Image PNG exportée.") })
      }
    } catch {
      setStatus({ kind: 'error', text: t("Erreur : l'export de l'image a échoué.") })
    }
  }

  return (
    <div role="group" aria-label={t("Fichier")} className="editor-file-actions flex min-w-0 flex-wrap items-center gap-1.5">
      {!EXAM_MODE && onNewDocument && (
        <button type="button" className={buttonClass} title={t("Nouveau")} aria-label={t("Nouveau")} onClick={onNewDocument}>
          <Icon name="plus" />
          <span>{t("Nouveau")}</span>
        </button>
      )}
      {exportModel && (
        <div ref={saveGroupRef} className="relative inline-flex shrink-0 items-stretch">
          <button
            type="button"
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-l-control border border-line-strong bg-surface px-2.5 py-1.5 text-sm hover:bg-shell"
            title={t("Enregistrer une copie en fichier")}
            aria-label={t("Enregistrer une copie en fichier")}
            onClick={() => {
              setSaveMenuOpen(false)
              void handleSave(false)
            }}
          >
            <Icon name="save" />
            <span className="hidden md:inline">{t("Enregistrer")}</span>
          </button>
          <button
            type="button"
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-r-control border border-l-0 border-line-strong bg-surface px-1.5 py-1.5 text-ink-soft hover:bg-shell hover:text-ink"
            title={t("Options d'enregistrement")}
            aria-label={t("Options d'enregistrement")}
            aria-haspopup="menu"
            aria-expanded={saveMenuOpen}
            onClick={() => setSaveMenuOpen((open) => !open)}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {saveMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-50 mt-1 min-w-44 rounded-control border border-line-strong bg-surface p-1 shadow-soft"
            >
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-sm text-ink hover:bg-shell"
                onClick={() => {
                  setSaveMenuOpen(false)
                  void handleSave(true)
                }}
              >
                <Icon name="save" size={15} />
                <span>{t("Enregistrer sous…")}</span>
              </button>
            </div>
          )}
        </div>
      )}
      {exportImage && <button type="button" className={buttonClass} disabled={!mcdVisible} title={t("Exporter le MCD en image PNG")} aria-label={t("Exporter le MCD en image PNG")} onClick={() => void handleExport()}><Icon name="image" /><span className="hidden lg:inline">{t("Image")}</span></button>}
    </div>
  )
}
