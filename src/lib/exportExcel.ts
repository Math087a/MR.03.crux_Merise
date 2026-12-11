/**
 * Génération d'un classeur Excel (.xlsx) minimaliste sans dépendance externe.
 * Construit une archive ZIP (méthode STORE, CRC-32 standard) contenant un
 * classeur OpenXML valide lisible par Microsoft Excel, LibreOffice et Google Sheets.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function stripControlChars(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20) {
      out += value[i]
    }
  }
  return out
}

function escapeXml(value: string): string {
  return stripControlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function columnLetters(indexZeroBased: number): string {
  let n = indexZeroBased + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

export interface XlsxOptions {
  /** Indices (base 0) des colonnes centrées (ex. colonnes d'entités avec croix « X »). */
  centeredCols?: number[]
  /** Fige la première ligne d'en-tête au défilement (actif par défaut). */
  freezeHeader?: boolean
}

function buildSheetXml(rows: string[][], options: XlsxOptions = {}): string {
  const centeredSet = new Set(options.centeredCols ?? [])
  const freezeHeader = options.freezeHeader ?? true
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const colWidths = Array.from({ length: colCount }, (_, colIdx) => {
    let maxLen = centeredSet.has(colIdx) ? 10 : 12
    for (const row of rows) {
      const len = (row[colIdx] ?? '').length
      if (len > maxLen) maxLen = len
    }
    return Math.min(48, maxLen + 4)
  })

  const sheetViewsXml = freezeHeader
    ? '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : ''

  const colsXml =
    colCount > 0
      ? `<cols>${colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('')}</cols>`
      : ''

  const rowsXml = rows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1
      const isHeader = rowIdx === 0
      const cellsXml = row
        .map((cell, colIdx) => {
          const ref = `${columnLetters(colIdx)}${rNum}`
          const text = escapeXml(cell)
          const isCentered = centeredSet.has(colIdx)
          const styleIdx = isHeader ? (isCentered ? 3 : 1) : isCentered ? 2 : 0
          return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${text}</t></is></c>`
        })
        .join('')
      return `<row r="${rNum}">${cellsXml}</row>`
    })
    .join('')

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    sheetViewsXml +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    '</worksheet>'
  )
}

interface ZipEntry {
  nameBytes: Uint8Array
  data: Uint8Array
  crc: number
  offset: number
}

function createZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder()
  const entries: ZipEntry[] = []
  const parts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.name)
    const data = encoder.encode(file.content)
    const crc = crc32(data)

    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // version needed: 2.0
    lv.setUint16(6, 0x0800, true) // UTF-8 flag
    lv.setUint16(8, 0, true) // STORE
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)

    entries.push({ nameBytes, data, crc, offset })
    parts.push(localHeader, data)
    offset += localHeader.length + data.length
  }

  const centralStart = offset
  let centralSize = 0
  for (const entry of entries) {
    const central = new Uint8Array(46 + entry.nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0, true)
    cv.setUint32(16, entry.crc, true)
    cv.setUint32(20, entry.data.length, true)
    cv.setUint32(24, entry.data.length, true)
    cv.setUint16(28, entry.nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, entry.offset, true)
    central.set(entry.nameBytes, 46)

    parts.push(central)
    centralSize += central.length
    offset += central.length
  }

  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, centralStart, true)
  ev.setUint16(20, 0, true)
  parts.push(eocd)

  const out = new Uint8Array(offset + eocd.length)
  let cursor = 0
  for (const part of parts) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

const CONTENT_TYPES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '</Types>'

const RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>'

const WORKBOOK_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>'

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="3">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FF1B5328"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1B5328"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="2">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border>' +
  '<left style="thin"><color rgb="FFD0D7DE"/></left>' +
  '<right style="thin"><color rgb="FFD0D7DE"/></right>' +
  '<top style="thin"><color rgb="FFD0D7DE"/></top>' +
  '<bottom style="thin"><color rgb="FFD0D7DE"/></bottom>' +
  '<diagonal/>' +
  '</border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
  '</cellXfs>' +
  '</styleSheet>'

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Construit un nom de fichier `dictionnaire-<nom-du-doc>.<ext>` sûr pour le système de fichiers. */
export function dictionaryFileName(documentName: string, extension: string): string {
  const safe = documentName.replace(/[\\/:*?"<>|]/g, '-').trim()
  const ext = extension.replace(/^\./, '')
  return safe === '' ? `dictionnaire.${ext}` : `dictionnaire-${safe}.${ext}`
}

export interface DictionaryExportRow {
  property: string
  type: string
  size: string
  comment: string
  owner: string | null
  category: string
  keyLabel?: string
}

export interface MatrixHeaderLabels {
  property: string
  type: string
  size: string
  comment: string
}

export interface TableHeaderLabels {
  owner: string
  category: string
  property: string
  type: string
  size: string
  key?: string
  comment: string
  unplaced: string
}

/**
 * Construit les lignes du format matrice Merise :
 * Propriété | Type | Taille | Commentaire | ENTITE_1 | ENTITE_2 | ...
 * avec un « X » dans la colonne de l'entité / association porteuse.
 */
export function buildDictionaryMatrixRows(
  items: DictionaryExportRow[],
  owners: string[],
  headers: MatrixHeaderLabels,
): { rows: string[][]; centeredCols: number[] } {
  const uniqueOwners: string[] = []
  for (const name of owners) {
    if (name && !uniqueOwners.includes(name)) uniqueOwners.push(name)
  }
  for (const item of items) {
    if (item.owner && !uniqueOwners.includes(item.owner)) uniqueOwners.push(item.owner)
  }

  const headerRow = [headers.property, headers.type, headers.size, headers.comment, ...uniqueOwners]
  const dataRows = items.map((item) => [
    item.property,
    item.type,
    item.size,
    item.comment,
    ...uniqueOwners.map((owner) => (item.owner === owner ? 'X' : '')),
  ])
  const centeredCols = uniqueOwners.map((_, idx) => idx + 4)
  return { rows: [headerRow, ...dataRows], centeredCols }
}

/** Construit les lignes du format tableau classique (1 colonne Porteur). */
export function buildDictionaryTableRows(
  items: DictionaryExportRow[],
  headers: TableHeaderLabels,
): string[][] {
  const includeKey = Boolean(headers.key)
  const headerRow = includeKey
    ? [headers.owner, headers.category, headers.property, headers.type, headers.size, headers.key!, headers.comment]
    : [headers.owner, headers.category, headers.property, headers.type, headers.size, headers.comment]

  const dataRows = items.map((item) =>
    includeKey
      ? [item.owner ?? headers.unplaced, item.category, item.property, item.type, item.size, item.keyLabel ?? '', item.comment]
      : [item.owner ?? headers.unplaced, item.category, item.property, item.type, item.size, item.comment],
  )
  return [headerRow, ...dataRows]
}

/** Convertit une grille de cellules en CSV point-virgule avec BOM UTF-8. */
export function buildCsvBlob(rows: string[][]): Blob {
  const lines = rows.map((row) =>
    row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(';'),
  )
  return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

/** Convertit une grille de cellules en tableau Markdown (prêt pour Obsidian / docs). */
export function buildMarkdownTableBlob(rows: string[][], centeredCols: number[] = []): Blob {
  if (rows.length === 0) return new Blob([''], { type: 'text/markdown;charset=utf-8' })
  const centered = new Set(centeredCols)
  const escapeMd = (v: string) => v.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  const header = rows[0]!
  const sep = header.map((_, i) => (centered.has(i) ? ':---:' : '---'))
  const lines = [
    '| ' + header.map(escapeMd).join(' | ') + ' |',
    '| ' + sep.join(' | ') + ' |',
    ...rows.slice(1).map((r) => '| ' + r.map(escapeMd).join(' | ') + ' |'),
  ]
  return new Blob([lines.join('\n') + '\n'], { type: 'text/markdown;charset=utf-8' })
}

/** Construit un Blob `.xlsx` prêt à être téléchargé. */
export function buildXlsxBlob(sheetName: string, rows: string[][], options?: XlsxOptions): Blob {
  const safeSheet = escapeXml(sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Dictionnaire')
  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'

  const zipBytes = createZip([
    { name: '[Content_Types].xml', content: CONTENT_TYPES_XML },
    { name: '_rels/.rels', content: RELS_XML },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: WORKBOOK_RELS_XML },
    { name: 'xl/styles.xml', content: STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', content: buildSheetXml(rows, options) },
  ])

  const buffer = new ArrayBuffer(zipBytes.byteLength)
  new Uint8Array(buffer).set(zipBytes)
  return new Blob([buffer], { type: XLSX_MIME })
}
