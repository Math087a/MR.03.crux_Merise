import { describe, expect, it } from 'vitest'
import {
  buildCsvBlob,
  buildDictionaryMatrixRows,
  buildDictionaryTableRows,
  buildMarkdownTableBlob,
  buildXlsxBlob,
  dictionaryFileName,
  XLSX_MIME,
} from './exportExcel'
import type { DictionaryExportRow } from './exportExcel'

describe('exportExcel', () => {
  it('produit une archive ZIP .xlsx valide avec en-tête figé, styles centrés et données XML', async () => {
    const blob = buildXlsxBlob(
      'Dictionnaire',
      [
        ['Propriété', 'Type', 'Taille', 'Commentaire', 'CLIENT'],
        ['nom_client', 'VARCHAR', '255', 'Nom & prénom <obligatoire>', 'X'],
      ],
      { centeredCols: [4] },
    )

    expect(blob.type).toBe(XLSX_MIME)
    const buffer = await blob.arrayBuffer()
    const bytes = new Uint8Array(buffer)

    // Signature ZIP locale PK\x03\x04
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)

    const decoded = new TextDecoder().decode(bytes)
    expect(decoded).toContain('xl/worksheets/sheet1.xml')
    expect(decoded).toContain('xl/workbook.xml')
    expect(decoded).toContain('ySplit="1"')
    expect(decoded).toContain('s="3"')
    expect(decoded).toContain('s="2"')
    expect(decoded).toContain('nom_client')
    expect(decoded).toContain('Nom &amp; prénom &lt;obligatoire&gt;')
  })

  it('nomme les exports selon le document : dictionnaire-<nom>.<ext>', () => {
    expect(dictionaryFileName('Médiathèque+', 'xlsx')).toBe('dictionnaire-Médiathèque+.xlsx')
    expect(dictionaryFileName('TP 3 / BDD', '.csv')).toBe('dictionnaire-TP 3 - BDD.csv')
    expect(dictionaryFileName('   ', 'md')).toBe('dictionnaire.md')
  })

  it('construit la matrice Merise avec croix X par entité et colonnes centrées', () => {
    const items: DictionaryExportRow[] = [
      {
        property: 'id_client',
        type: 'INT',
        size: '',
        comment: 'Identifiant',
        owner: 'CLIENT',
        category: 'Entité',
        keyLabel: 'Clé primaire',
      },
      {
        property: 'ref_livre',
        type: 'VARCHAR',
        size: '50',
        comment: '',
        owner: 'LIVRE',
        category: 'Entité',
      },
      {
        property: 'temp',
        type: 'TEXT',
        size: '',
        comment: 'Orpheline',
        owner: null,
        category: 'Non affectée',
      },
    ]

    const { rows, centeredCols } = buildDictionaryMatrixRows(items, ['CLIENT', 'LIVRE'], {
      property: 'Propriété',
      type: 'Type',
      size: 'Taille',
      comment: 'Commentaire',
    })

    expect(centeredCols).toEqual([4, 5])
    expect(rows[0]).toEqual(['Propriété', 'Type', 'Taille', 'Commentaire', 'CLIENT', 'LIVRE'])
    expect(rows[1]).toEqual(['id_client', 'INT', '', 'Identifiant', 'X', ''])
    expect(rows[2]).toEqual(['ref_livre', 'VARCHAR', '50', '', '', 'X'])
    expect(rows[3]).toEqual(['temp', 'TEXT', '', 'Orpheline', '', ''])

    const tableRows = buildDictionaryTableRows(items, {
      owner: 'Porteur',
      category: 'Catégorie',
      property: 'Propriété',
      type: 'Type SQL',
      size: 'Paramètres',
      key: 'Clé',
      comment: 'Commentaire',
      unplaced: 'Non affectée',
    })
    expect(tableRows[0]).toEqual(['Porteur', 'Catégorie', 'Propriété', 'Type SQL', 'Paramètres', 'Clé', 'Commentaire'])
    expect(tableRows[3]![0]).toBe('Non affectée')
  })

  it('exporte en CSV (BOM UTF-8 + point-virgule) et en tableau Markdown', async () => {
    const rows = [
      ['Propriété', 'Type', 'CLIENT'],
      ['nom|prenom', 'VARCHAR', 'X'],
    ]

    const csvText = await buildCsvBlob(rows).text()
    expect(csvText).toContain('"Propriété";"Type";"CLIENT"')
    expect(csvText).toContain('"nom|prenom";"VARCHAR";"X"')

    const mdText = await buildMarkdownTableBlob(rows, [2]).text()
    expect(mdText).toContain('| Propriété | Type | CLIENT |')
    expect(mdText).toContain('| --- | --- | :---: |')
    expect(mdText).toContain('| nom\\|prenom | VARCHAR | X |')
  })
})
