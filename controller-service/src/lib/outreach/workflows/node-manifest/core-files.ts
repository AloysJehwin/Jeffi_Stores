import type { DisplayOptions, FieldSpec, NodeSpec } from './types'

// n8n file nodes for the items engine (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md). Keys and defaults follow n8n's parameters.
const opts = (...v: [string, string][]): { value: string; label: string }[] => v.map(([value, label]) => ({ value, label }))
const on = (key: string, ...v: unknown[]): DisplayOptions => ({ show: { [key]: v } })
const base = { category: 'data', app: 'Core', group: 'Files', items: true, ports: ['out'] } as const

const FILE_NAME = (help = 'The name of the file.'): FieldSpec => ({ key: 'fileName', label: 'File Name', kind: 'text', help })
const ENCODING: FieldSpec = { key: 'encoding', label: 'Encoding', kind: 'select', default: 'utf8', options: opts(['utf8', 'UTF-8'], ['utf16le', 'UTF-16 LE'], ['latin1', 'Latin-1 (ISO-8859-1)'], ['ascii', 'ASCII']), help: 'The text encoding of the file.' }
const BOM: FieldSpec = { key: 'addBOM', label: 'Add BOM', kind: 'boolean', default: false, help: 'Start the file with a byte-order mark so Excel opens it as UTF-8.' }
const HEADER: FieldSpec = { key: 'headerRow', label: 'Header Row', kind: 'boolean', default: true, help: 'The first row holds the field names.' }
const SHEET: FieldSpec = { key: 'sheetName', label: 'Sheet Name', kind: 'text', default: 'Sheet', help: 'The name of the sheet.' }
const FMT = opts(['bmp', 'BMP'], ['gif', 'GIF'], ['jpeg', 'JPEG'], ['png', 'PNG'], ['tiff', 'TIFF'], ['webp', 'WebP'])

// Fields that edit one image, shared by the single operations and the multi-step rows.
const imageOps = (): FieldSpec[] => {
  const w = (ops: string[]): DisplayOptions => ({ show: { operation: ops } })
  return [
    { key: 'blur', label: 'Blur', kind: 'number', default: 5, displayOptions: w(['blur']), help: 'The blur radius.' },
    { key: 'sigma', label: 'Sigma', kind: 'number', default: 2, displayOptions: w(['blur']), help: 'How strongly it blurs.' },
    { key: 'borderColor', label: 'Border Color', kind: 'color', default: '#000000', displayOptions: w(['border']) },
    { key: 'borderWidth', label: 'Border Width', kind: 'number', default: 10, displayOptions: w(['border']), help: 'Pixels on the left and right.' },
    { key: 'borderHeight', label: 'Border Height', kind: 'number', default: 10, displayOptions: w(['border']), help: 'Pixels on the top and bottom.' },
    { key: 'width', label: 'Width', kind: 'number', default: 100, min: 1, displayOptions: w(['create', 'crop', 'resize']), help: 'Width in pixels (a percentage for Percent).' },
    { key: 'height', label: 'Height', kind: 'number', default: 100, min: 1, displayOptions: w(['create', 'crop', 'resize']), help: 'Height in pixels (a percentage for Percent).' },
    { key: 'positionX', label: 'Position X', kind: 'number', default: 0, displayOptions: w(['crop']), help: 'Left edge of the crop.' },
    { key: 'positionY', label: 'Position Y', kind: 'number', default: 0, displayOptions: w(['crop']), help: 'Top edge of the crop.' },
    { key: 'backgroundColor', label: 'Background Color', kind: 'color', default: '#ffffffff', displayOptions: w(['create', 'rotate']), help: 'A colour, #rrggbb or #rrggbbaa.' },
    {
      key: 'resizeOption',
      label: 'Resize Option',
      kind: 'select',
      default: 'maximumArea',
      options: opts(['ignoreAspectRatio', 'Ignore Aspect Ratio'], ['maximumArea', 'Maximum Area'], ['minimumArea', 'Minimum Area'], ['onlyIfLarger', 'Only if Larger'], ['onlyIfSmaller', 'Only if Smaller'], ['percent', 'Percent']),
      displayOptions: w(['resize']),
    },
    { key: 'rotate', label: 'Rotate', kind: 'number', default: 0, min: -360, max: 360, displayOptions: w(['rotate']), help: 'Degrees, clockwise.' },
    { key: 'color', label: 'Color', kind: 'color', default: '#ff0000', displayOptions: w(['transparent']), help: 'The colour that becomes transparent.' },
  ]
}

export const CORE_FILE_NODES: Record<string, NodeSpec> = {
  'core.convertToFile': {
    ...base,
    n8nType: 'n8n-nodes-base.convertToFile',
    label: 'Convert to File',
    icon: 'file-export',
    description: 'Turns item data into a file: CSV, XLSX, HTML, JSON, text or iCal.',
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        kind: 'select',
        default: 'csv',
        options: opts(['csv', 'Convert to CSV'], ['html', 'Convert to HTML'], ['iCal', 'Convert to iCal'], ['toJson', 'Convert to JSON'], ['ods', 'Convert to ODS'], ['rtf', 'Convert to RTF'], ['toText', 'Convert to Text File'], ['xls', 'Convert to XLS'], ['xlsx', 'Convert to XLSX'], ['toBinary', 'Move Base64 String to File']),
      },
      { key: 'mode', label: 'Mode', kind: 'select', default: 'once', options: opts(['once', 'All Items to One File'], ['each', 'Each Item to Separate File']), displayOptions: on('operation', 'toJson') },
      { key: 'sourceProperty', label: 'Text Input Field', kind: 'text', required: true, placeholder: 'e.g. myText', displayOptions: on('operation', 'toText'), help: 'The field that holds the text to put in the file.' },
      { key: 'sourceProperty', label: 'Base64 Input Field', kind: 'text', required: true, placeholder: 'e.g. myFile', displayOptions: on('operation', 'toBinary'), help: 'The field that holds the Base64 string.' },
      { key: 'eventTitle', label: 'Event Title', kind: 'text', displayOptions: on('operation', 'iCal'), help: 'The event\'s title.' },
      { key: 'start', label: 'Start', kind: 'datetime', displayOptions: on('operation', 'iCal'), help: 'When the event starts.' },
      { key: 'end', label: 'End', kind: 'datetime', displayOptions: on('operation', 'iCal'), help: 'When the event ends.' },
      { key: 'allDay', label: 'All Day', kind: 'boolean', default: false, displayOptions: on('operation', 'iCal'), help: 'The event lasts whole days.' },
      {
        key: 'additionalFields',
        label: 'Additional Fields',
        kind: 'collection',
        displayOptions: on('operation', 'iCal'),
        fields: [
          { key: 'description', label: 'Description', kind: 'textarea', rows: 3 },
          { key: 'location', label: 'Location', kind: 'text' },
          { key: 'uid', label: 'UID', kind: 'text', help: 'A unique id. Empty makes one.' },
          { key: 'url', label: 'URL', kind: 'text' },
          { key: 'calName', label: 'Calendar Name', kind: 'text' },
        ],
      },
      { key: 'binaryPropertyName', label: 'Put Output File in Field', kind: 'text', default: 'data', help: 'The binary field that gets the file.' },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'csv'), fields: [FILE_NAME(), HEADER, { key: 'delimiter', label: 'Delimiter', kind: 'text', default: ',', help: 'The character between columns.' }, ENCODING, BOM] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'html'), fields: [FILE_NAME(), HEADER, { key: 'encoding', label: 'Encoding', kind: 'select', default: 'utf8', options: ENCODING.options }] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'iCal'), fields: [FILE_NAME()] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'toJson'), fields: [FILE_NAME(), { key: 'format', label: 'Format', kind: 'boolean', default: true, help: 'Indent the JSON so it is easy to read.' }, ENCODING, BOM] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'toText'), fields: [FILE_NAME(), ENCODING, BOM] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'ods', 'xls', 'xlsx'), fields: [FILE_NAME(), HEADER, SHEET] },
      { key: 'options', label: 'Options', kind: 'collection', displayOptions: on('operation', 'rtf'), fields: [FILE_NAME()] },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: on('operation', 'toBinary'),
        fields: [
          FILE_NAME(),
          { key: 'mimeType', label: 'MIME Type', kind: 'text', placeholder: 'application/pdf', help: 'The file\'s type. Empty guesses it from the file name.' },
          { key: 'dataIsBase64', label: 'Source Property Is Base64', kind: 'boolean', default: true, help: 'Off: the field holds plain text, and Encoding says how to write it.' },
          ENCODING,
        ],
      },
    ],
  },

  'core.extractFromFile': {
    ...base,
    n8nType: 'n8n-nodes-base.extractFromFile',
    label: 'Extract from File',
    icon: 'file-import',
    description: 'Reads a file into item data: CSV and XLSX rows, JSON, text, XML, HTML, iCal, PDF text or Base64.',
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        kind: 'select',
        default: 'csv',
        options: opts(['binaryToPropery', 'Move File to Base64 String'], ['csv', 'Extract From CSV'], ['html', 'Extract From HTML'], ['fromIcs', 'Extract From ICS'], ['fromJson', 'Extract From JSON'], ['ods', 'Extract From ODS'], ['pdf', 'Extract From PDF'], ['rtf', 'Extract From RTF'], ['text', 'Extract From Text File'], ['xml', 'Extract From XML'], ['xls', 'Extract From XLS'], ['xlsx', 'Extract From XLSX']),
      },
      { key: 'binaryPropertyName', label: 'Input Binary Field', kind: 'text', default: 'data', required: true, help: 'The binary field that holds the file.' },
      { key: 'destinationKey', label: 'Destination Output Field', kind: 'text', default: 'data', required: true, displayOptions: { show: { operation: ['binaryToPropery', 'html', 'fromIcs', 'fromJson', 'text', 'xml'] } }, help: 'The field that gets the content.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: on('operation', 'csv'),
        fields: [
          { key: 'delimiter', label: 'Delimiter', kind: 'text', default: ',', help: 'The character between columns.' },
          ENCODING,
          { key: 'fromLine', label: 'From Line', kind: 'number', default: 0, min: 0, help: 'Skip this many lines at the start.' },
          { key: 'maxRowCount', label: 'Max Number of Rows to Load', kind: 'number', default: -1, help: '-1 loads every row.' },
          HEADER,
          { key: 'keepSource', label: 'Include Source', kind: 'select', default: 'none', options: opts(['none', 'Neither'], ['json', 'JSON'], ['binary', 'Binary'], ['both', 'Both']), help: 'Carry the source item\'s data onto each row.' },
        ],
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: on('operation', 'xlsx', 'xls', 'ods'),
        fields: [
          { key: 'sheetName', label: 'Sheet Name', kind: 'text', help: 'The sheet to read. Empty reads the first one.' },
          { key: 'range', label: 'Range', kind: 'text', placeholder: 'A1:D100', help: 'Cells to read. Empty reads the whole sheet.' },
          HEADER,
          { key: 'includeEmptyCells', label: 'Include Empty Cells', kind: 'boolean', default: false, help: 'Give empty cells as empty text instead of leaving them out.' },
          { key: 'maxRowCount', label: 'Max Number of Rows to Load', kind: 'number', default: -1, help: '-1 loads every row.' },
          { key: 'rawData', label: 'RAW Data', kind: 'boolean', default: false, help: 'Give each cell\'s raw value as stored.' },
          { key: 'readAsString', label: 'Read as String', kind: 'boolean', default: false, help: 'Turn every cell into text.' },
          { key: 'keepSource', label: 'Include Source', kind: 'select', default: 'none', options: opts(['none', 'Neither'], ['json', 'JSON'], ['binary', 'Binary'], ['both', 'Both']), help: 'Carry the source item\'s data onto each row.' },
        ],
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: on('operation', 'pdf'),
        fields: [
          { key: 'joinPages', label: 'Join Pages', kind: 'boolean', default: true, help: 'One item with all the text. Off: one item per page.' },
          { key: 'maxPages', label: 'Max Pages', kind: 'number', default: 0, min: 0, help: '0 reads every page.' },
          { key: 'password', label: 'Password', kind: 'text', help: 'For an encrypted PDF.' },
          { key: 'keepSource', label: 'Include Source', kind: 'select', default: 'none', options: opts(['none', 'Neither'], ['json', 'JSON'], ['binary', 'Binary'], ['both', 'Both']) },
        ],
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: on('operation', 'text', 'html', 'fromJson', 'fromIcs', 'xml', 'binaryToPropery', 'rtf'),
        fields: [ENCODING, { key: 'keepSource', label: 'Include Source', kind: 'select', default: 'none', options: opts(['none', 'Neither'], ['json', 'JSON'], ['binary', 'Binary'], ['both', 'Both']), help: 'Carry the source item\'s data onto the output.' }],
      },
    ],
  },

  'core.compression': {
    ...base,
    n8nType: 'n8n-nodes-base.compression',
    label: 'Compression',
    icon: 'file-zip',
    description: 'Compresses files to zip or gzip, or decompresses them.',
    fields: [
      { key: 'operation', label: 'Operation', kind: 'select', default: 'decompress', options: opts(['compress', 'Compress'], ['decompress', 'Decompress']) },
      { key: 'binaryPropertyName', label: 'Input Binary Field(s)', kind: 'text', default: 'data', required: true, placeholder: 'e.g. data, data2', help: 'The binary field(s) that hold the files. Comma-separated for several.' },
      { key: 'outputFormat', label: 'Output Format', kind: 'select', default: 'zip', options: opts(['gzip', 'Gzip'], ['zip', 'Zip']), displayOptions: on('operation', 'compress'), help: 'Zip puts every file in one archive. Gzip compresses each file.' },
      { key: 'fileName', label: 'File Name', kind: 'text', placeholder: 'e.g. data.zip', displayOptions: on('operation', 'compress'), help: 'The name of the compressed file.' },
      { key: 'binaryPropertyOutput', label: 'Put Output File in Field', kind: 'text', default: 'data', displayOptions: on('operation', 'compress'), help: 'The binary field that gets the archive.' },
      { key: 'outputPrefix', label: 'Output Prefix', kind: 'text', default: 'file_', displayOptions: on('operation', 'decompress'), help: 'Each file lands in a field named with this prefix and a number.' },
    ],
  },

  'core.editImage': {
    ...base,
    n8nType: 'n8n-nodes-base.editImage',
    label: 'Edit Image',
    icon: 'photo-edit',
    description: 'Resizes, crops, rotates and otherwise edits an image.',
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        kind: 'select',
        default: 'resize',
        options: opts(['blur', 'Blur'], ['border', 'Border'], ['create', 'Create'], ['crop', 'Crop'], ['information', 'Get Information'], ['multiStep', 'Multi Step'], ['resize', 'Resize'], ['rotate', 'Rotate'], ['transparent', 'Transparent']),
      },
      { key: 'dataPropertyName', label: 'Property Name', kind: 'text', default: 'data', required: true, displayOptions: { hide: { operation: ['create'] } }, help: 'The binary field that holds the image.' },
      { key: 'dataPropertyName', label: 'Property Name', kind: 'text', default: 'data', required: true, displayOptions: on('operation', 'create'), help: 'The binary field that gets the new image.' },
      ...imageOps(),
      {
        key: 'operations',
        label: 'Operations',
        kind: 'fixed_collection',
        wrap: 'operations',
        displayOptions: on('operation', 'multiStep'),
        help: 'Steps run in order on the same image.',
        fields: [
          { key: 'operation', label: 'Operation', kind: 'select', default: 'resize', options: opts(['blur', 'Blur'], ['border', 'Border'], ['crop', 'Crop'], ['resize', 'Resize'], ['rotate', 'Rotate'], ['transparent', 'Transparent']) },
          ...imageOps().filter(f => f.key !== 'dataPropertyName'),
        ],
      },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        displayOptions: { hide: { operation: ['information'] } },
        fields: [
          { key: 'destinationKey', label: 'Output Field', kind: 'text', help: 'The binary field that gets the image. Empty writes it back to the input field.' },
          { key: 'fileName', label: 'File Name', kind: 'text', help: 'The name of the output image.' },
          { key: 'format', label: 'Format', kind: 'select', options: FMT, help: 'The image type to write. Empty keeps the input\'s type.' },
          { key: 'quality', label: 'Quality', kind: 'number', default: 100, min: 0, max: 100, help: 'For JPEG, WebP and TIFF: 0 is smallest, 100 is best.' },
        ],
      },
    ],
  },
}
