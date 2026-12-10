import { EXAM_MODE } from "./examMode"
import { t } from "../i18n/runtime"
import type {
  Association,
  PropertyRef,
  Cardinality,
  Entity,
  Inheritance,
  Leg,
  Mcd,
  PostIt,
  Property,
} from '../model/mcd'
import { ATTRIBUTE_TYPES } from '../model/mcd'
import type { ExamDictionaryEntry, ExamMpdColumn, ExamMpdEdge, ExamMpdTable, ExamWork } from '../model/examWork'
import type { McdLayout, Position } from '../model/layout'
import type { McdEditorState } from '../model/mcdReducer'
import type { MpdSettings } from '../model/mpd'

/**
 * Format de fichier Meriz : le modèle et ses positions, plus un champ
 * `format` et un champ `version` pour le contrôle de forme à
 * l'ouverture et les évolutions futures.
 *
 * Version 2 : dictionnaire central des propriétés (`properties`),
 * les entités et associations portent des références. Champ optionnel
 * `mpd` : la seule partie éditable du MPD (dialecte et surcharges de
 * types), la structure restant dérivée du MCD. Champ optionnel `name` :
 * le nom du document, conservé d'un export à une réimportation.
 */
export const MERIZ_FORMAT = 'meriz-mcd'
export const MERIZ_VERSION = 2

export interface MerizFile {
  format: typeof MERIZ_FORMAT
  version: typeof MERIZ_VERSION
  mode?: 'controle' | 'standard'
  name?: string
  mcd: Mcd
  layout: McdLayout
  mpd?: MpdSettings
  exam?: ExamWork
}

/**
 * Réglages MPD absents ou mal formés : null, sans faire échouer
 * l'ouverture. Nom absent ou vide : null.
 */
export type ParseResult =
  | { ok: true; state: McdEditorState; mpdSettings: MpdSettings | null; name: string | null; mode?: 'controle' | 'standard' }
  | { ok: false; error: string }

/** Sérialise l'état complet (nom, modèle, positions, réglages MPD) en JSON indenté. */
export function serializeModel(
  state: McdEditorState,
  mpdSettings: MpdSettings,
  name?: string,
): string {
  const file: MerizFile = {
    format: MERIZ_FORMAT,
    version: MERIZ_VERSION,
    ...(EXAM_MODE ? { mode: 'controle' as const } : {}),
    name,
    mcd: state.mcd,
    layout: state.layout,
    mpd: mpdSettings,
    ...(state.exam ? { exam: state.exam } : {}),
  }
  return JSON.stringify(file, null, 2)
}

const MERIZ_EXTENSION = '.meriz.json'

/**
 * Nom de fichier proposé à l'export : le nom du document, sans les
 * caractères interdits par les systèmes de fichiers.
 */
export function fileNameFor(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|]/g, '-').trim()
  return `${safe === '' ? 'modele' : safe}${MERIZ_EXTENSION}`
}

/** Nom de document déduit d'un nom de fichier importé. */
export function nameFromFileName(fileName: string): string {
  const base = fileName.replace(/\.meriz\.json$/i, '').replace(/\.json$/i, '').trim()
  return base === '' ? t("Document importé") : base
}

function parseName(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Contrôle de forme des réglages MPD : dialecte connu, surcharges texte. */
export function parseMpdSettings(raw: unknown): MpdSettings | null {
  if (!isRecord(raw) || (raw.dialect !== 'mysql' && raw.dialect !== 'postgresql' && raw.dialect !== 'sqlserver')) {
    return null
  }
  const overrides: Record<string, string> = {}
  if (isRecord(raw.overrides)) {
    for (const [key, value] of Object.entries(raw.overrides)) {
      if (typeof value === 'string') {
        overrides[key] = value
      }
    }
  }
  const identity: Record<string, boolean> = {}
  if (isRecord(raw.identity)) for (const [key, value] of Object.entries(raw.identity)) if (typeof value === 'boolean') identity[key] = value
  return { dialect: raw.dialect, overrides, ...(Object.keys(identity).length ? { identity } : {}) }
}

function isAttributeType(value: unknown): boolean {
  return typeof value === 'string' && (ATTRIBUTE_TYPES as readonly string[]).includes(value)
}

function isProperty(value: unknown): value is Property {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isAttributeType(value.type) &&
    (value.size === undefined ||
      (typeof value.size === 'number' && Number.isInteger(value.size) && value.size > 0)) &&
    (value.comment === undefined || typeof value.comment === 'string')
  )
}

function isPropertyRef(value: unknown): value is PropertyRef {
  return (
    isRecord(value) &&
    typeof value.propertyId === 'string' &&
    typeof value.isIdentifier === 'boolean' &&
    (value.order === undefined || (typeof value.order === 'number' && Number.isFinite(value.order)))
  )
}

/**
 * Revérification à l'exécution de l'invariant sur les cardinalités :
 * seules (0,1), (1,1), (0,n), (1,n) sont acceptées à l'import.
 */
function isCardinality(value: unknown): value is Cardinality {
  return (
    isRecord(value) && (value.min === 0 || value.min === 1) && (value.max === 1 || value.max === 'n')
  )
}

function isLeg(value: unknown): value is Leg {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.entityId === 'string' &&
    isCardinality(value.cardinality) &&
    (value.role === undefined || typeof value.role === 'string')
  )
}

function isEntity(value: unknown): value is Entity {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.attributes) &&
    value.attributes.every(isPropertyRef)
  )
}

function isAssociation(value: unknown): value is Association {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.attributes) &&
    value.attributes.every(isPropertyRef) &&
    Array.isArray(value.legs) &&
    value.legs.every(isLeg)
  )
}

function isPosition(value: unknown): value is Position {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y)
  )
}

function isLayout(value: unknown): value is McdLayout {
  return isRecord(value) && Object.values(value).every(isPosition)
}

/* ------------------------------------------------------------------ */

/**
 * Contrôle de forme d'un fichier ouvert. Ne lève jamais d'exception :
 * retourne soit l'état prêt à charger, soit un message d'erreur clair.
 * La validation Merise (invariants) n'est pas faite ici : un modèle
 * bien formé mais invalide se charge, et le panneau de validation
 * affiche ses problèmes.
 */
export function parseModelFile(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: t("Ce fichier n'est pas un JSON lisible.") }
  }

  if (!isRecord(raw)) {
    return { ok: false, error: t("Ce fichier n'a pas la structure d'un modèle Meriz.") }
  }
  if (raw.format !== MERIZ_FORMAT) {
    return {
      ok: false,
      error: t("Ce fichier n'est pas un modèle Meriz (champ « format » attendu : « {0} »).", [MERIZ_FORMAT]),
    }
  }

  const rawMcd = raw.mcd
  if (!isRecord(rawMcd) || !Array.isArray(rawMcd.entities) || !Array.isArray(rawMcd.associations)) {
    return {
      ok: false,
      error: t("Le modèle du fichier est mal formé (entités ou associations manquantes)."),
    }
  }
  if (!isLayout(raw.layout)) {
    return { ok: false, error: t("Les positions du fichier (layout) sont mal formées.") }
  }

  if (raw.version !== MERIZ_VERSION) {
    return {
      ok: false,
      error: t("Version de fichier non prise en charge (attendu : {0}).", [MERIZ_VERSION]),
    }
  }

  if (!Array.isArray(rawMcd.properties)) {
    return { ok: false, error: t("Le dictionnaire des propriétés est manquant ou mal formé.") }
  }
  const properties: Property[] = []
  for (const value of rawMcd.properties) {
    if (!isProperty(value)) {
      return { ok: false, error: t("Le fichier contient une propriété mal formée.") }
    }
    properties.push(value)
  }

  const entities: Entity[] = []
  for (const value of rawMcd.entities) {
    if (!isEntity(value)) {
      return { ok: false, error: t("Le fichier contient une entité mal formée.") }
    }
    entities.push(value)
  }

  const associations: Association[] = []
  for (const value of rawMcd.associations) {
    if (!isAssociation(value)) {
      return {
        ok: false,
        error:
          t("Le fichier contient une association mal formée (attributs, pattes ou cardinalités invalides)."),
      }
    }
    associations.push(value)
  }

  const inheritances: Inheritance[] = []
  if (Array.isArray(rawMcd.inheritances)) {
    for (const val of rawMcd.inheritances) {
      if (isRecord(val) && typeof val.id === 'string' && typeof val.parentId === 'string' && Array.isArray(val.childIds)) {
        inheritances.push({
          id: val.id,
          parentId: val.parentId,
          childIds: val.childIds.filter((cid): cid is string => typeof cid === 'string'),
          constraint: (val.constraint === 'X' || val.constraint === 'T' || val.constraint === 'XT' || val.constraint === 'none') ? val.constraint : 'none',
          ...(typeof val.name === 'string' ? { name: val.name } : {}),
        })
      }
    }
  }

  const postits: PostIt[] = []
  if (Array.isArray(rawMcd.postits)) {
    for (const val of rawMcd.postits) {
      if (isRecord(val) && typeof val.id === 'string' && typeof val.content === 'string') {
        postits.push({
          id: val.id,
          content: val.content,
          mode: val.mode === 'mld' ? 'mld' : 'text',
          ...(val.color === 'yellow' || val.color === 'blue' || val.color === 'green' || val.color === 'pink' ? { color: val.color } : {}),
          ...(typeof val.title === 'string' ? { title: val.title } : {}),
        })
      }
    }
  }

  const exam = parseExamWork(raw.exam)

  return {
    ok: true,
    state: {
      mcd: {
        properties,
        entities,
        associations,
        ...(inheritances.length > 0 ? { inheritances } : {}),
        ...(postits.length > 0 ? { postits } : {}),
      },
      layout: raw.layout,
      ...(exam ? { exam } : {}),
    },
    mpdSettings: parseMpdSettings(raw.mpd),
    name: parseName(raw.name),
    ...(raw.mode === 'controle' || raw.mode === 'standard' ? { mode: raw.mode } : {}),
  }
}

function parseExamWork(raw: unknown): ExamWork | undefined {
  if (!isRecord(raw)) return undefined
  const dictionary: ExamDictionaryEntry[] = []
  if (Array.isArray(raw.dictionary)) {
    for (const item of raw.dictionary) {
      if (isRecord(item) && typeof item.id === 'string') {
        dictionary.push({
          id: item.id,
          name: typeof item.name === 'string' ? item.name : '',
          type: typeof item.type === 'string' ? item.type : '',
          size: typeof item.size === 'string' ? item.size : '',
          comment: typeof item.comment === 'string' ? item.comment : '',
          ...(item.ownerKind === 'table' || item.ownerKind === 'association' ? { ownerKind: item.ownerKind } : {}),
          ...(typeof item.ownerName === 'string' ? { ownerName: item.ownerName } : {}),
        })
      }
    }
  }
  const dictTables = Array.isArray(raw.dictTables) ? raw.dictTables.filter((t): t is string => typeof t === 'string') : []
  const dictAssociations = Array.isArray(raw.dictAssociations) ? raw.dictAssociations.filter((a): a is string => typeof a === 'string') : []
  const mpdEdges: ExamMpdEdge[] = []
  if (Array.isArray(raw.mpdEdges)) {
    for (const edge of raw.mpdEdges) {
      if (
        isRecord(edge) &&
        typeof edge.id === 'string' &&
        typeof edge.source === 'string' &&
        typeof edge.sourceHandle === 'string' &&
        typeof edge.target === 'string' &&
        typeof edge.targetHandle === 'string'
      ) {
        mpdEdges.push({
          id: edge.id,
          source: edge.source,
          sourceHandle: edge.sourceHandle,
          target: edge.target,
          targetHandle: edge.targetHandle,
        })
      }
    }
  }
  const mpdTables: ExamMpdTable[] = []
  if (Array.isArray(raw.mpdTables)) {
    for (const tbl of raw.mpdTables) {
      if (isRecord(tbl) && typeof tbl.id === 'string' && typeof tbl.name === 'string' && Array.isArray(tbl.columns)) {
        const columns: ExamMpdColumn[] = []
        for (const col of tbl.columns) {
          if (isRecord(col) && typeof col.id === 'string' && typeof col.name === 'string' && typeof col.sqlType === 'string') {
            columns.push({
              id: col.id,
              name: col.name,
              sqlType: col.sqlType,
              ...(col.isPrimaryKey === true ? { isPrimaryKey: true } : {}),
              ...(col.isForeignKey === true ? { isForeignKey: true } : {}),
            })
          }
        }
        mpdTables.push({
          id: tbl.id,
          name: tbl.name,
          columns,
          ...(tbl.isCustom === true ? { isCustom: true } : {}),
        })
      }
    }
  }
  return {
    dictionary,
    ...(dictTables.length > 0 ? { dictTables } : {}),
    ...(dictAssociations.length > 0 ? { dictAssociations } : {}),
    mld: typeof raw.mld === 'string' ? raw.mld : '',
    mpd: typeof raw.mpd === 'string' ? raw.mpd : '',
    ...(mpdTables.length > 0 ? { mpdTables } : {}),
    ...(mpdEdges.length > 0 ? { mpdEdges } : {}),
    sql: typeof raw.sql === 'string' ? raw.sql : '',
    code: typeof raw.code === 'string' ? raw.code : '',
  }
}
