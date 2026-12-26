import { t } from '../i18n/runtime'
import { deburr } from './names'

export type SqlNameKind = 'entity' | 'association' | 'property'

export type SqlNameIssueCode =
  | 'hyphen'
  | 'space'
  | 'starts_with_digit'
  | 'special_chars'
  | 'reserved'
  | 'too_long'

export interface SqlNameIssue {
  code: SqlNameIssueCode
  /** Explication courte pour le badge inline du dictionnaire. */
  shortReason: string
  /** Explication complète pour le panneau Vérification. */
  message: string
  /** Conseil pédagogique. */
  hint: string
  /** Proposition de nom SQL valide clé en main. */
  suggestion: string
}

/** Limite de longueur PostgreSQL (63 octets ; MySQL = 64). */
export const SQL_MAX_IDENTIFIER_LENGTH = 63

/** Mots réservés SQL courants (MySQL, PostgreSQL, SQL Server). */
export const SQL_RESERVED_WORDS = new Set([
  'add', 'all', 'alter', 'and', 'as', 'asc', 'between', 'by', 'case', 'check',
  'column', 'constraint', 'create', 'cross', 'current_date', 'current_time',
  'database', 'date', 'default', 'delete', 'desc', 'distinct', 'drop', 'else',
  'end', 'exists', 'false', 'foreign', 'from', 'function', 'grant', 'group',
  'having', 'in', 'index', 'inner', 'insert', 'int', 'integer', 'into', 'is',
  'join', 'key', 'left', 'like', 'limit', 'not', 'null', 'offset', 'on', 'or',
  'order', 'outer', 'primary', 'procedure', 'references', 'revoke', 'right',
  'schema', 'select', 'set', 'table', 'then', 'time', 'timestamp', 'to',
  'trigger', 'true', 'union', 'unique', 'update', 'user', 'using', 'values',
  'view', 'when', 'where',
])

/**
 * Transforme un nom brut en identifiant SQL sûr (ASCII, lettres/chiffres/_,
 * pas de chiffre en tête, pas de mot réservé, <= 63 caractères).
 */
export function sanitizeSqlIdentifier(
  rawName: string,
  kind: SqlNameKind,
  usedNames?: ReadonlySet<string>,
): string {
  let clean = deburr(rawName.trim())
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')

  if (clean === '') {
    clean = kind === 'entity' ? 'ENTITE' : kind === 'association' ? 'association' : 'propriete'
  }
  if (/^[0-9]/.test(clean)) {
    clean = `_${clean}`
  }
  if (SQL_RESERVED_WORDS.has(clean.toLowerCase())) {
    if (kind === 'entity') {
      const plural = `${clean}s`
      clean = !SQL_RESERVED_WORDS.has(plural.toLowerCase()) ? plural : `${clean}_data`
    } else if (kind === 'association') {
      clean = `${clean}_assoc`
    } else {
      clean = `${clean}_val`
    }
  }
  if (clean.length > SQL_MAX_IDENTIFIER_LENGTH) {
    clean = clean.slice(0, SQL_MAX_IDENTIFIER_LENGTH).replace(/_+$/g, '') || 'nom'
  }
  if (kind === 'entity') {
    clean = clean.toLocaleUpperCase()
  }

  if (usedNames && usedNames.has(clean.toLowerCase())) {
    let idx = 2
    while (usedNames.has(`${clean}_${idx}`.toLowerCase())) {
      idx += 1
    }
    const suffix = `_${idx}`
    const base = clean.slice(0, SQL_MAX_IDENTIFIER_LENGTH - suffix.length)
    clean = `${base}${suffix}`
  }

  return clean
}

/**
 * Vérifie si un nom d'entité, d'association ou de propriété respecte les
 * règles d'identifiant SQL. Renvoie null si le nom est propre, sinon le
 * premier problème détecté + une correction clé en main.
 */
export function checkSqlIdentifier(
  rawName: string,
  kind: SqlNameKind,
  usedNames?: ReadonlySet<string>,
): SqlNameIssue | null {
  const trimmed = rawName.trim()
  if (trimmed === '') return null

  const suggestion = sanitizeSqlIdentifier(trimmed, kind, usedNames)
  const label =
    kind === 'entity'
      ? t("l'entité")
      : kind === 'association'
        ? t("l'association")
        : t("la propriété")

  if (trimmed.includes('-')) {
    return {
      code: 'hyphen',
      shortReason: t("Tiret « - » interdit en SQL"),
      message: t("Le nom de {0} « {1} » contient un tiret « - » : en SQL, « - » est l'opérateur de soustraction et fait planter les requêtes.", [label, trimmed]),
      hint: t("Conseil : remplacez les tirets par des underscores « _ » (ex. hash_password_user)."),
      suggestion,
    }
  }

  if (/\s/.test(trimmed) && kind !== 'association') {
    return {
      code: 'space',
      shortReason: t("Espace interdit en SQL"),
      message: t("Le nom de {0} « {1} » contient un espace : un identifiant SQL ne doit pas contenir d'espace.", [label, trimmed]),
      hint: t("Conseil : séparez les mots par un underscore « _ » (ex. date_ajout)."),
      suggestion,
    }
  }

  if (/^[0-9]/.test(trimmed)) {
    return {
      code: 'starts_with_digit',
      shortReason: t("Ne doit pas commencer par un chiffre"),
      message: t("Le nom de {0} « {1} » commence par un chiffre : en SQL, un identifiant doit commencer par une lettre ou « _ ».", [label, trimmed]),
      hint: t("Conseil : commencez par une lettre ou un underscore (ex. {0}).", [suggestion]),
      suggestion,
    }
  }

  if (kind !== 'association' && /[^a-zA-Z0-9_]/.test(trimmed)) {
    return {
      code: 'special_chars',
      shortReason: t("Accent ou caractère spécial SQL"),
      message: t("Le nom de {0} « {1} » contient des accents ou caractères spéciaux : cela pose des problèmes de portabilité SQL et d'ORM.", [label, trimmed]),
      hint: t("Conseil : utilisez uniquement lettres sans accent, chiffres et « _ » (ex. {0}).", [suggestion]),
      suggestion,
    }
  }

  if (SQL_RESERVED_WORDS.has(trimmed.toLowerCase())) {
    return {
      code: 'reserved',
      shortReason: t("Mot réservé SQL"),
      message: t("Le nom de {0} « {1} » est un mot réservé SQL ({2}) : il devra être renommé ou échappé.", [label, trimmed, trimmed.toUpperCase()]),
      hint: t("Conseil : renommez-le (ex. date_commande au lieu de date) pour éviter tout conflit SQL."),
      suggestion,
    }
  }

  if (trimmed.length > SQL_MAX_IDENTIFIER_LENGTH) {
    return {
      code: 'too_long',
      shortReason: t("Trop long (max 63 car. en SQL)"),
      message: t("Le nom de {0} « {1} » dépasse 63 caractères : PostgreSQL et MySQL tronquent les identifiants trop longs.", [label, trimmed]),
      hint: t("Conseil : raccourcissez le nom à 63 caractères maximum."),
      suggestion,
    }
  }

  return null
}
