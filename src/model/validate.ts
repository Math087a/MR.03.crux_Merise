import { t } from "../i18n/runtime"
import type { Leg, Mcd } from './mcd'
import type { McdAction } from './mcdReducer'
import { findPlacement, findProperty, resolveAttributes } from './queries'
import { checkSqlIdentifier } from './sqlIdentifier'

export interface ValidationFix {
  label: string
  actions: McdAction[]
}

export interface ValidationProblem {
  severity: 'error' | 'warning'
  message: string
  hint?: string
  elementId?: string
  elementIds?: string[]
  fix?: ValidationFix
}

export function validationErrors(problems: ValidationProblem[]): ValidationProblem[] {
  return problems.filter((p) => p.severity === 'error')
}

export function validationWarnings(problems: ValidationProblem[]): ValidationProblem[] {
  return problems.filter((p) => p.severity === 'warning')
}

/** Nom affichable dans un message, même quand il est vide. */
function displayName(name: string): string {
  return name.trim() === '' ? t("(sans nom)") : name.trim()
}

/**
 * Vérifie le modèle et retourne erreurs et avertissements, en français
 * clair. Aucune erreur = le modèle est prêt à être transformé.
 * (L'invariant sur les cardinalités est garanti par le type
 * `Cardinality` et revérifié à l'import JSON dans persistence.ts.)
 */
export function validate(mcd: Mcd): ValidationProblem[] {
  const problems: ValidationProblem[] = []
  const error = (
    message: string,
    elementId?: string,
    hint?: string,
    extra?: { elementIds?: string[]; fix?: ValidationFix },
  ) => problems.push({ severity: 'error', message, elementId, hint, ...extra })
  const warning = (
    message: string,
    elementId?: string,
    hint?: string,
    extra?: { elementIds?: string[]; fix?: ValidationFix },
  ) => problems.push({ severity: 'warning', message, elementId, hint, ...extra })

  /* ----------------------------- Erreurs ----------------------------- */

  // Unicité de tous les ids techniques.
  const seenIds = new Set<string>()
  const allIds: string[] = [...mcd.properties.map((p) => p.id)]
  for (const entity of mcd.entities) {
    allIds.push(entity.id)
  }
  for (const association of mcd.associations) {
    allIds.push(association.id, ...association.legs.map((l) => l.id))
  }
  for (const id of allIds) {
    if (seenIds.has(id)) {
      error(
        t("Identifiant technique utilisé plusieurs fois : « {0} ».", [id]),
        undefined,
        t("Corriger : supprimez ou recréez l’élément en doublon."),
      )
    }
    seenIds.add(id)
  }

  // Dictionnaire : noms de propriétés non vides et uniques.
  const seenPropertyNames = new Map<string, string>()
  let unnamedPropCount = 0
  for (const property of mcd.properties) {
    const name = property.name.trim()
    const placement = findPlacement(mcd, property.id)
    const ownerId = placement?.owner.id
    if (name === '') {
      unnamedPropCount += 1
      error(
        ownerId
          ? t("Une propriété du dictionnaire n'a pas de nom.")
          : t("Une propriété non affectée du dictionnaire n'a pas de nom."),
        ownerId,
        ownerId
          ? t("Corriger : donnez un nom à cette propriété dans le dictionnaire.")
          : t("Corriger : supprimez cette ligne vide dans l’onglet « Non affectées » du dictionnaire."),
        {
          ...(ownerId ? { elementIds: [ownerId] } : {}),
          fix: ownerId
            ? {
                label: t("Nommer automatiquement"),
                actions: [{ type: 'UPDATE_PROPERTY', propertyId: property.id, patch: { name: `propriete_${unnamedPropCount}` } }],
              }
            : {
                label: t("Supprimer cette propriété vide"),
                actions: [{ type: 'DELETE_PROPERTY', propertyId: property.id }],
              },
        },
      )
      continue
    }
    const key = name.toLowerCase()
    const firstPropId = seenPropertyNames.get(key)
    if (firstPropId !== undefined) {
      const firstPlacement = findPlacement(mcd, firstPropId)
      const firstOwnerId = firstPlacement?.owner.id
      const ids = [firstOwnerId, ownerId].filter((x): x is string => Boolean(x))
      const unplacedDuplicateId = !placement ? property.id : !firstPlacement ? firstPropId : null
      const ownerSlug = placement?.owner.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
      const suggestedName =
        ownerSlug && !name.toLowerCase().endsWith(`_${ownerSlug}`)
          ? `${name}_${ownerSlug}`
          : `${name}_2`
      error(
        t("Deux propriétés du dictionnaire portent le même nom « {0} ».", [name]),
        ids[0],
        t("Corriger : en Merise, chaque propriété du dictionnaire doit avoir un nom unique (ex. nom_client, nom_produit), ou réutilisez la même propriété si c’est la même donnée."),
        {
          ...(ids.length > 0 ? { elementIds: [...new Set(ids)] } : {}),
          fix: unplacedDuplicateId
            ? {
                label: t("Supprimer le doublon non affecté"),
                actions: [{ type: 'DELETE_PROPERTY', propertyId: unplacedDuplicateId }],
              }
            : {
                label: t("Renommer en « {0} »", [suggestedName]),
                actions: [{ type: 'UPDATE_PROPERTY', propertyId: property.id, patch: { name: suggestedName } }],
              },
        },
      )
    } else {
      seenPropertyNames.set(key, property.id)
    }
  }

  // Règle d'unicité Merise : une propriété placée dans au plus un
  // porteur, et au plus une fois. On compte tous les placements.
  const placements = new Map<string, string[]>()
  const owners = [
    ...mcd.entities.map((e) => ({
      id: e.id,
      label: t("l'entité {0}", [displayName(e.name)]),
      refs: e.attributes,
    })),
    ...mcd.associations.map((a) => ({
      id: a.id,
      label: `l'association ${displayName(a.name)}`,
      refs: a.attributes,
    })),
  ]
  for (const owner of owners) {
    for (const ref of owner.refs) {
      if (!findProperty(mcd, ref.propertyId)) {
        error(
          t("Dans {0}, un attribut référence une propriété inexistante.", [owner.label]),
          owner.id,
          t("Corriger : retirez cet attribut ou recréez la propriété dans le dictionnaire."),
        )
        continue
      }
      const list = placements.get(ref.propertyId)
      if (list) {
        list.push(owner.id)
      } else {
        placements.set(ref.propertyId, [owner.id])
      }
    }
  }
  for (const [propertyId, ownerIds] of placements) {
    if (ownerIds.length > 1) {
      const property = findProperty(mcd, propertyId)
      error(
        t("La propriété « {0} » est placée plusieurs fois : une propriété appartient à au plus une entité ou association.", [displayName(property?.name ?? propertyId)]),
        ownerIds[1],
        t("Corriger : retirez cette propriété d’un des deux blocs, ou créez deux propriétés distinctes."),
      )
    }
  }

  // Entités.
  const seenEntityNames = new Map<string, string>()
  let unnamedEntityCount = 0
  for (const entity of mcd.entities) {
    const name = entity.name.trim()
    if (name === '') {
      unnamedEntityCount += 1
      error(
        t("Une entité n'a pas de nom."),
        entity.id,
        t("Corriger : saisissez un nom pour cette entité dans l’inspecteur."),
        {
          elementIds: [entity.id],
          fix: {
            label: t("Nommer automatiquement"),
            actions: [{ type: 'RENAME_ENTITY', id: entity.id, name: `Entite_${unnamedEntityCount}` }],
          },
        },
      )
    } else {
      const key = name.toLowerCase()
      const firstId = seenEntityNames.get(key)
      if (firstId !== undefined) {
        error(
          t("Deux entités portent le même nom « {0} ».", [name]),
          entity.id,
          t("Corriger : renommez l’une des deux entités pour qu’elles aient des noms distincts."),
          {
            elementIds: [firstId, entity.id],
            fix: {
              label: t("Renommer en « {0} »", [`${name}_2`]),
              actions: [{ type: 'RENAME_ENTITY', id: entity.id, name: `${name}_2` }],
            },
          },
        )
      } else {
        seenEntityNames.set(key, entity.id)
      }
    }

    if (entity.attributes.length === 0) {
      error(
        t("L'entité {0} n'a aucun attribut.", [displayName(entity.name)]),
        entity.id,
        t("Corriger : ajoutez au moins une propriété (avec un identifiant) à cette entité."),
        {
          elementIds: [entity.id],
          fix: {
            label: t("Ajouter un attribut"),
            actions: [{ type: 'ADD_ATTRIBUTE', ownerId: entity.id }],
          },
        },
      )
    } else if (!entity.attributes.some((ref) => ref.isIdentifier)) {
      const resolved = resolveAttributes(mcd, entity.attributes)
      const candidate = resolved.find((a) => /^id/i.test(a.name)) ?? resolved[0]
      error(
        t("L'entité {0} n'a pas d'identifiant.", [displayName(entity.name)]),
        entity.id,
        t("Corriger : cochez « Identifiant » sur la propriété qui sert de clé primaire (ex. id_...)."),
        {
          elementIds: [entity.id],
          ...(candidate
            ? {
                fix: {
                  label: t("Définir « {0} » comme clé", [candidate.name]),
                  actions: [{ type: 'SET_ATTRIBUTE_IDENTIFIER', entityId: entity.id, propertyId: candidate.propertyId, isIdentifier: true }],
                },
              }
            : {}),
        },
      )
    }
  }

  // Associations et pattes.
  const entityIds = new Set(mcd.entities.map((e) => e.id))
  const seenAssociationNames = new Set<string>()
  for (const association of mcd.associations) {
    const name = association.name.trim()
    const label = displayName(association.name)

    if (name === '') {
      error(
        t("Une association n'a pas de nom."),
        association.id,
        t("Corriger : saisissez un verbe ou un nom pour cette association."),
      )
    } else {
      const key = name.toLowerCase()
      if (seenAssociationNames.has(key)) {
        error(
          t("Deux associations portent le même nom « {0} ».", [name]),
          association.id,
          t("Corriger : renommez l’une des deux associations."),
        )
      }
      seenAssociationNames.add(key)
    }

    if (association.legs.length < 2) {
      error(
        t("L'association {0} doit relier au moins deux entités.", [label]),
        association.id,
        t("Corriger : reliez cette association à au moins deux entités (ou deux pattes sur la même entité)."),
      )
    }

    for (const ref of association.attributes) {
      if (ref.isIdentifier) {
        const property = findProperty(mcd, ref.propertyId)
        error(
          t("L'attribut « {0} » de l'association {1} ne peut pas être identifiant.", [displayName(property?.name ?? ref.propertyId), label]),
          association.id,
          t("Corriger : décochez « Identifiant » sur cet attribut (seules les entités portent un identifiant)."),
        )
      }
    }

    // Chaque patte pointe vers une entité existante.
    const legsByEntity = new Map<string, Leg[]>()
    for (const leg of association.legs) {
      if (!entityIds.has(leg.entityId)) {
        error(
          t("Une patte de l'association {0} pointe vers une entité inexistante.", [label]),
          leg.id,
          t("Corriger : supprimez cette patte et recréez le lien vers une entité valide."),
        )
        continue
      }
      const group = legsByEntity.get(leg.entityId)
      if (group) {
        group.push(leg)
      } else {
        legsByEntity.set(leg.entityId, [leg])
      }
    }

    // Réflexif → rôles obligatoires et distincts.
    for (const [entityId, legs] of legsByEntity) {
      if (legs.length < 2) {
        continue
      }
      const roles = legs.map((l) => l.role?.trim() ?? '')
      const rolesAreDistinct =
        !roles.includes('') && new Set(roles.map((r) => r.toLowerCase())).size === roles.length
      if (!rolesAreDistinct) {
        const entityName = mcd.entities.find((e) => e.id === entityId)?.name ?? entityId
        error(
          t("Les pattes de l'association {0} vers l'entité {1} doivent chacune porter un rôle, et des rôles distincts.", [label, displayName(entityName)]),
          association.id,
          t("Corriger : cliquez sur chaque patte et renseignez un rôle différent (ex. parrain / filleul)."),
          {
            elementIds: [association.id, entityId, ...legs.map((l) => l.id)],
            fix: {
              label: t("Ajouter des rôles (role_1, role_2)"),
              actions: legs.map((l, idx) => ({ type: 'SET_LEG_ROLE', legId: l.id, role: `role_${idx + 1}` })),
            },
          },
        )
      }
    }
  }

  /* -------------------------- Avertissements -------------------------- */

  // Entité isolée : reliée à aucune association.
  const linkedEntityIds = new Set(
    mcd.associations.flatMap((a) => a.legs.map((l) => l.entityId)),
  )
  for (const entity of mcd.entities) {
    if (!linkedEntityIds.has(entity.id)) {
      warning(
        t("L'entité {0} est isolée : elle n'est reliée à aucune association.", [displayName(entity.name)]),
        entity.id,
        t("Conseil : reliez cette entité à une association, ou supprimez-la si elle est inutile."),
      )
    }
  }

  // Règles de nommage SQL (tirets -, espaces, chiffre en tête, accents/caractères spéciaux, mots réservés, longueur > 63).
  const usedEntityNames = new Set(mcd.entities.map((e) => e.name.trim().toLowerCase()))
  const usedAssocNames = new Set(mcd.associations.map((a) => a.name.trim().toLowerCase()))
  const usedPropNames = new Set(mcd.properties.map((p) => p.name.trim().toLowerCase()))

  for (const entity of mcd.entities) {
    const issue = checkSqlIdentifier(entity.name, 'entity', usedEntityNames)
    if (issue) {
      warning(issue.message, entity.id, issue.hint, {
        elementIds: [entity.id],
        fix: {
          label: t("Renommer en « {0} »", [issue.suggestion]),
          actions: [{ type: 'RENAME_ENTITY', id: entity.id, name: issue.suggestion }],
        },
      })
    }
  }
  for (const association of mcd.associations) {
    const issue = checkSqlIdentifier(association.name, 'association', usedAssocNames)
    if (issue) {
      warning(issue.message, association.id, issue.hint, {
        elementIds: [association.id],
        fix: {
          label: t("Renommer en « {0} »", [issue.suggestion]),
          actions: [{ type: 'RENAME_ASSOCIATION', id: association.id, name: issue.suggestion }],
        },
      })
    }
  }
  for (const property of mcd.properties) {
    const issue = checkSqlIdentifier(property.name, 'property', usedPropNames)
    if (issue) {
      const ownerId = findPlacementOwnerId(mcd, property.id)
      warning(issue.message, ownerId, issue.hint, {
        ...(ownerId ? { elementIds: [ownerId] } : {}),
        fix: {
          label: t("Renommer en « {0} »", [issue.suggestion]),
          actions: [{ type: 'UPDATE_PROPERTY', propertyId: property.id, patch: { name: issue.suggestion } }],
        },
      })
    }
  }

  for (const association of mcd.associations) {
    const label = displayName(association.name)
    const legs = association.legs.filter((l) => entityIds.has(l.entityId))

    // Binaire un à un : le sens de la clé étrangère suivra la
    // convention (côté minimum 1, sinon première patte).
    if (legs.length === 2 && legs.every((l) => l.cardinality.max === 1)) {
      warning(
        t("L'association {0} est un « un à un » (deux pattes à maximum 1) : la clé étrangère ira du côté de cardinalité (1,1), ou du premier côté si les minima sont égaux.", [label]),
        association.id,
        t("Info : aucune erreur, vérifiez simplement que le sens de la clé étrangère correspond à votre besoin."),
      )
    }

    // Ternaire et plus : deviendra une table de liaison.
    if (legs.length >= 3) {
      warning(
        t("L'association {0} relie {1} entités : elle deviendra une table de liaison à clé primaire composée.", [label, legs.length]),
        association.id,
        t("Info : comportement normal en Merise, une table de liaison sera générée automatiquement."),
      )
    }

    // Collision de colonne après migration de clé (règle 2) : la PK de
    // l'entité visée porte le même nom qu'une propriété déjà présente
    // chez le porteur de la clé étrangère.
    if (legs.length === 2 && legs.some((l) => l.cardinality.max === 1)) {
      const [a, b] = legs as [Leg, Leg]
      const maxOne = legs.filter((l) => l.cardinality.max === 1)
      const fkLeg = maxOne.length === 2 ? (maxOne.find((l) => l.cardinality.min === 1) ?? maxOne[0]!) : maxOne[0]!
      const targetLeg = fkLeg === a ? b : a
      if (fkLeg.role?.trim() || targetLeg.role?.trim()) {
        continue // le rôle préfixera la colonne, pas de collision
      }
      const holder = mcd.entities.find((e) => e.id === fkLeg.entityId)
      const target = mcd.entities.find((e) => e.id === targetLeg.entityId)
      if (!holder || !target) {
        continue
      }
      const holderNames = new Set(
        resolveAttributes(mcd, holder.attributes).map((attr) => attr.name.toLowerCase()),
      )
      for (const pk of resolveAttributes(mcd, target.attributes).filter((x) => x.isIdentifier)) {
        if (holderNames.has(pk.name.toLowerCase())) {
          warning(
            t("Après migration de clé, la colonne « {0} » (clé de {1}) entrera en collision avec une propriété de {2} : elle sera renommée automatiquement.", [pk.name, displayName(target.name), displayName(holder.name)]),
            association.id,
            t("Conseil : ajoutez un rôle sur la patte ou renommez la propriété pour garder un nom de colonne explicite."),
          )
        }
      }
    }
  }

  return problems
}

/** Porteur éventuel d'une propriété, pour rendre un problème cliquable. */
function findPlacementOwnerId(mcd: Mcd, propertyId: string): string | undefined {
  for (const entity of mcd.entities) {
    if (entity.attributes.some((ref) => ref.propertyId === propertyId)) {
      return entity.id
    }
  }
  for (const association of mcd.associations) {
    if (association.attributes.some((ref) => ref.propertyId === propertyId)) {
      return association.id
    }
  }
  return undefined
}
