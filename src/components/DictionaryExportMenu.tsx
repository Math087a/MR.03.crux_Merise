import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n/runtime'
import { useLanguage } from '../lib/useLanguage'

export type DictionaryExportFormat = 'matrix-xlsx' | 'table-xlsx' | 'csv' | 'markdown'

interface DictionaryExportMenuProps {
  disabled?: boolean
  className?: string
  onExport: (format: DictionaryExportFormat) => void | Promise<void>
}

/**
 * Bouton scindé d'export du dictionnaire :
 * - clic principal : Excel matrice entités (.xlsx)
 * - encoche déroulante : autres formats (Excel tableau classique, CSV, Markdown)
 */
export function DictionaryExportMenu({ disabled = false, className = '', onExport }: DictionaryExportMenuProps) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const trigger = (format: DictionaryExportFormat) => {
    setOpen(false)
    void onExport(format)
  }

  return (
    <div ref={rootRef} className={`relative inline-flex shrink-0 items-stretch ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => trigger('matrix-xlsx')}
        className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-l-control border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-shell disabled:cursor-not-allowed disabled:opacity-45"
      >
        {t('Exporter Excel (.xlsx)')}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label={t("Autres formats d'export")}
        title={t("Autres formats d'export")}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-r-control border border-l-0 border-line-strong bg-surface px-1.5 py-1 text-ink-soft transition-colors hover:bg-shell hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
      >
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1 min-w-56 rounded-control border border-line-strong bg-surface p-1 shadow-soft"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger('matrix-xlsx')}
            className="flex w-full flex-col rounded px-2.5 py-1.5 text-left text-xs text-ink hover:bg-shell"
          >
            <span className="font-medium">{t('Excel — Matrice entités (.xlsx)')}</span>
            <span className="text-[11px] text-ink-soft">{t('Croix par entité (format par défaut)')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger('table-xlsx')}
            className="flex w-full flex-col rounded px-2.5 py-1.5 text-left text-xs text-ink hover:bg-shell"
          >
            <span className="font-medium">{t('Excel — Tableau classique (.xlsx)')}</span>
            <span className="text-[11px] text-ink-soft">{t('Une colonne Porteur par ligne')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger('csv')}
            className="flex w-full flex-col rounded px-2.5 py-1.5 text-left text-xs text-ink hover:bg-shell"
          >
            <span className="font-medium">{t('CSV — Point-virgule (.csv)')}</span>
            <span className="text-[11px] text-ink-soft">{t('Matrice compatible tableurs et scripts')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => trigger('markdown')}
            className="flex w-full flex-col rounded px-2.5 py-1.5 text-left text-xs text-ink hover:bg-shell"
          >
            <span className="font-medium">{t('Markdown — Tableau (.md)')}</span>
            <span className="text-[11px] text-ink-soft">{t('Prêt à coller dans Obsidian ou la doc')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
