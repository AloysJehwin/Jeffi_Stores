// Client-safe types for "Export to Google Sheets".

export interface SheetLink {
  spreadsheetId: string
  title: string
  url: string
  rowCount: number
  refreshedAt: string
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`
