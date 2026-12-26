import { describe, expect, it } from 'vitest'
import { checkSqlIdentifier, sanitizeSqlIdentifier } from './sqlIdentifier'

describe('sqlIdentifier', () => {
  it('détecte les tirets - (opérateur de soustraction SQL) et propose un underscore', () => {
    const issue = checkSqlIdentifier('hash-password_user', 'property')
    expect(issue).not.toBeNull()
    expect(issue!.code).toBe('hyphen')
    expect(issue!.suggestion).toBe('hash_password_user')
  })

  it('détecte les espaces, chiffres en tête, accents/caractères spéciaux, mots réservés et longueur > 63', () => {
    expect(checkSqlIdentifier('date ajout', 'property')?.code).toBe('space')
    expect(checkSqlIdentifier('date ajout', 'property')?.suggestion).toBe('date_ajout')

    expect(checkSqlIdentifier('1_machine', 'property')?.code).toBe('starts_with_digit')
    expect(checkSqlIdentifier('1_machine', 'property')?.suggestion).toBe('_1_machine')

    expect(checkSqlIdentifier('prénom_user', 'property')?.code).toBe('special_chars')
    expect(checkSqlIdentifier('prénom_user', 'property')?.suggestion).toBe('prenom_user')

    expect(checkSqlIdentifier('USER', 'entity')?.code).toBe('reserved')
    expect(checkSqlIdentifier('USER', 'entity')?.suggestion).toBe('USERS')

    expect(checkSqlIdentifier('date', 'property')?.code).toBe('reserved')
    expect(checkSqlIdentifier('date', 'property')?.suggestion).toBe('date_val')

    const longName = 'a'.repeat(70)
    expect(checkSqlIdentifier(longName, 'property')?.code).toBe('too_long')
    expect(checkSqlIdentifier(longName, 'property')?.suggestion.length).toBe(63)
  })

  it('accepte les noms SQL propres sans avertissement', () => {
    expect(checkSqlIdentifier('hash_password_user', 'property')).toBeNull()
    expect(checkSqlIdentifier('USERS', 'entity')).toBeNull()
    expect(checkSqlIdentifier('s’occuper', 'association')).toBeNull()
  })

  it('évite les collisions avec les noms déjà utilisés', () => {
    const used = new Set(['hash_password_user'])
    expect(sanitizeSqlIdentifier('hash-password_user', 'property', used)).toBe('hash_password_user_2')
  })
})
