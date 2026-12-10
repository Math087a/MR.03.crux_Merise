import { useState } from 'react'
import { t } from "../i18n/runtime"
import { useSqlTypes } from '../components/sqlTypesContext'
import { useLanguage } from "../lib/useLanguage"
import { Handle } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { ANCHOR_SIDES } from './anchors'
import { SIDE_POSITIONS } from './sidePositions'
import type { AssociationFlowNode } from './mcdToFlow'

/**
 * Nœud association : ovale sobre, légèrement teinté d'accent (jamais
 * un lien). Affiche le nom et les attributs portés s'il y en a. Ses
 * quatre ronds amorcent le geste « relier » vers une entité.
 */
export function AssociationNode({ data, selected, isConnectable }: NodeProps<AssociationFlowNode>) {
  useLanguage()
  const { physicalType } = useSqlTypes()
  const { association, attributes } = data
  const [showComments, setShowComments] = useState(false)
  const hasComments = attributes.some((attribute) => Boolean(attribute.comment?.trim()))

  return (
    <div
      /*
       * La capsule, affinée : le fond reste celui de l'accent doux, qui
       * la distingue d'une entité blanche, et la sélection ne joue que
       * sur le bord et la bague, pour que les deux signaux ne se
       * confondent pas.
       */
      className={`w-max min-w-28 border px-6 py-3 text-center text-ink shadow-soft ${
        attributes.length > 0 || (hasComments && showComments) ? 'rounded-2xl' : 'rounded-full'
      } ${
        selected
          ? 'border-mark ring-3 ring-mark/45 ring-offset-2 ring-offset-canvas'
          : 'border-line-strong'
      } bg-accent-soft`}
    >
      <div
        className={`flex items-center gap-2 text-sm font-semibold tracking-tight ${
          hasComments ? 'justify-start' : 'justify-center'
        }`}
      >
        <span className="whitespace-nowrap">{association.name}</span>
        {hasComments && (
          <button
            type="button"
            onClick={() => setShowComments((v) => !v)}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={showComments ? t("Masquer les commentaires") : t("Afficher les commentaires")}
            title={showComments ? t("Masquer les commentaires") : t("Afficher les commentaires")}
            className="nodrag nopan inline-flex shrink-0 items-center gap-1 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink hover:bg-surface-soft"
          >
            <span className="font-sans font-semibold text-accent-ink">com</span>
            <span
              className={`inline-block transition-transform duration-200 ${
                showComments ? 'rotate-180' : 'rotate-0'
              }`}
            >
              &lt;
            </span>
          </button>
        )}
      </div>
      {attributes.length > 0 && (
        <ul className="mt-1.5 text-xs leading-5">
          {attributes.map((attribute) => (
            <li key={attribute.propertyId} className="flex flex-col items-center">
              <div>
                {attribute.name}{' '}
                <span className="max-w-40 truncate font-mono text-micro text-ink-soft" title={physicalType(attribute.propertyId, attribute.type, attribute.size)}>
                  {physicalType(attribute.propertyId, attribute.type, attribute.size)}
                </span>
              </div>
              {showComments && attribute.comment?.trim() && (
                <p className="mt-0.5 max-w-sm pl-4 whitespace-pre-wrap break-words text-left text-micro leading-snug text-accent-ink">
                  {attribute.comment}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* Les quatre ronds du bord, points de départ et d'arrivée d'une patte. */}
      {ANCHOR_SIDES.map((side) => (
        <Handle
          key={side}
          id={side}
          type="source"
          position={SIDE_POSITIONS[side]}
          className="meriz-handle"
          isConnectable={isConnectable}
        />
      ))}
      <Handle
        id="bloc"
        type="target"
        position={SIDE_POSITIONS.top}
        className="meriz-drop"
        isConnectable={isConnectable}
        isConnectableStart={false}
      />
    </div>
  )
}
