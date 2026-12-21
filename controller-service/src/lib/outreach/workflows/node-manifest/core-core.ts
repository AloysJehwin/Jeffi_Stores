// n8n core nodes for the items engine: Code, HTTP Request, GraphQL, RSS Read, Send Email, Debug Helper, TOTP. Executors:
// items/nodes/core.ts and items/nodes/totp.ts.

import type { FieldSpec, NodeSpec } from './types'

const core = (label: string, icon: string, description: string, rest: Omit<NodeSpec, 'label' | 'icon' | 'description' | 'category' | 'app' | 'group' | 'items'>): NodeSpec => ({ label, icon, description, category: 'integration', app: 'Core', group: 'Core', items: true, ...rest })

export const JS_SAMPLE_ALL = `// Runs once with every item. Return a list of items.
const items = $input.all();
for (const item of items) {
  item.json.processed = true;
}
return items;`

export const JS_SAMPLE_EACH = `// Runs once for each item. Return one item.
const item = $input.item;
item.json.processed = true;
return item;`

const NAME_VALUE = (nameHelp: string): FieldSpec[] => [
  { key: 'name', label: 'Name', kind: 'text', default: '', help: nameHelp },
  { key: 'value', label: 'Value', kind: 'text', default: '', help: 'The value to send.' },
]

const METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'].map(m => ({ value: m, label: m }))
const SPECIFY = [
  { value: 'keypair', label: 'Using Fields Below' },
  { value: 'json', label: 'Using JSON' },
]

const PAGINATION_PARAMS: FieldSpec = {
  key: 'parameters',
  label: 'Parameters',
  kind: 'fixed_collection',
  wrap: 'parameters',
  displayOptions: { show: { paginationMode: ['updateAParameterInEachRequest'] } },
  help: 'Values to change on each request, for example the page number: {{ $pageCount + 1 }}.',
  fields: [
    { key: 'type', label: 'Type', kind: 'select', default: 'qs', options: [{ value: 'qs', label: 'Query' }, { value: 'body', label: 'Body' }, { value: 'headers', label: 'Headers' }], help: 'Where the parameter goes.' },
    { key: 'name', label: 'Name', kind: 'text', default: '', help: 'The parameter name.' },
    { key: 'value', label: 'Value', kind: 'text', default: '', help: 'The value; may use $response and $pageCount.' },
  ],
}

export const CORE_CORE_NODES: Record<string, NodeSpec> = {
  'core.code': core('Code', 'code', 'Runs your JavaScript on the items, once for all of them or once for each.', {
    n8nType: 'n8n-nodes-base.code',
    ports: ['out'],
    fields: [
      { key: 'language', label: 'Language', kind: 'select', default: 'javaScript', options: [{ value: 'javaScript', label: 'JavaScript' }, { value: 'pythonNative', label: 'Python (Native) (Beta)' }], help: 'Only JavaScript is available.' },
      {
        key: 'mode',
        label: 'Mode',
        kind: 'select',
        default: 'runOnceForAllItems',
        options: [
          { value: 'runOnceForAllItems', label: 'Run Once for All Items' },
          { value: 'runOnceForEachItem', label: 'Run Once for Each Item' },
        ],
        help: 'Run the code once with every item, or once per item.',
      },
      { key: 'jsCode', label: 'JavaScript', kind: 'code', language: 'javascript', rows: 12, default: JS_SAMPLE_ALL, help: 'Your code. Use $input, $json and console.log. It cannot call the network: use HTTP Request.' },
    ],
  }),

  'core.httpRequest': core('HTTP Request', 'world-www', 'Calls a web address and returns what it answers.', {
    n8nType: 'n8n-nodes-base.httpRequest',
    ports: ['out'],
    fields: [
      { key: 'method', label: 'Method', kind: 'select', default: 'GET', options: METHODS, help: 'The HTTP method.' },
      { key: 'url', label: 'URL', kind: 'text', required: true, default: '', placeholder: 'https://example.com/api', help: 'The address to call.' },
      { key: 'authentication', label: 'Authentication', kind: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'connection', label: 'Connection' }], help: 'Use a saved connection; its secret is never typed here.' },
      { key: 'connectionId', label: 'Connection', kind: 'connection', displayOptions: { show: { authentication: ['connection'] } }, help: 'The workflow connection that signs the request.' },
      { key: 'sendQuery', label: 'Send Query Parameters', kind: 'boolean', default: false, help: 'Add parameters to the address.' },
      { key: 'specifyQuery', label: 'Specify Query Parameters', kind: 'select', default: 'keypair', options: SPECIFY, displayOptions: { show: { sendQuery: [true] } }, help: 'Name and value rows, or one JSON object.' },
      { key: 'queryParameters', label: 'Query Parameters', kind: 'fixed_collection', wrap: 'parameters', displayOptions: { show: { sendQuery: [true], specifyQuery: ['keypair'] } }, help: 'One row per parameter.', fields: NAME_VALUE('The parameter name.') },
      { key: 'jsonQuery', label: 'JSON', kind: 'json', default: '', displayOptions: { show: { sendQuery: [true], specifyQuery: ['json'] } }, help: 'A JSON object of query parameters.' },
      { key: 'sendHeaders', label: 'Send Headers', kind: 'boolean', default: false, help: 'Add headers to the request.' },
      { key: 'specifyHeaders', label: 'Specify Headers', kind: 'select', default: 'keypair', options: SPECIFY, displayOptions: { show: { sendHeaders: [true] } }, help: 'Name and value rows, or one JSON object.' },
      { key: 'headerParameters', label: 'Header Parameters', kind: 'fixed_collection', wrap: 'parameters', displayOptions: { show: { sendHeaders: [true], specifyHeaders: ['keypair'] } }, help: 'One row per header.', fields: NAME_VALUE('The header name.') },
      { key: 'jsonHeaders', label: 'JSON', kind: 'json', default: '', displayOptions: { show: { sendHeaders: [true], specifyHeaders: ['json'] } }, help: 'A JSON object of headers.' },
      { key: 'sendBody', label: 'Send Body', kind: 'boolean', default: false, help: 'Send a request body.' },
      {
        key: 'contentType',
        label: 'Body Content Type',
        kind: 'select',
        default: 'json',
        displayOptions: { show: { sendBody: [true] } },
        options: [
          { value: 'json', label: 'JSON' },
          { value: 'form-urlencoded', label: 'Form Urlencoded' },
          { value: 'multipart-form-data', label: 'Form-Data' },
          { value: 'raw', label: 'Raw' },
          { value: 'binaryData', label: 'n8n Binary File' },
        ],
        help: 'How the body is encoded.',
      },
      { key: 'specifyBody', label: 'Specify Body', kind: 'select', default: 'keypair', options: SPECIFY, displayOptions: { show: { sendBody: [true], contentType: ['json', 'form-urlencoded'] } }, help: 'Name and value rows, or one JSON object.' },
      {
        key: 'bodyParameters',
        label: 'Body Parameters',
        kind: 'fixed_collection',
        wrap: 'parameters',
        displayOptions: { show: { sendBody: [true], contentType: ['json', 'form-urlencoded', 'multipart-form-data'] } },
        help: 'One row per body field. Rows of a JSON or form body use name and value only.',
        fields: [
          { key: 'parameterType', label: 'Parameter Type', kind: 'select', default: 'formData', options: [{ value: 'formData', label: 'Form Data' }, { value: 'formBinaryData', label: 'n8n Binary File' }], help: 'A text value, or a binary file of the item.' },
          { key: 'name', label: 'Name', kind: 'text', default: '', help: 'The field name.' },
          { key: 'value', label: 'Value', kind: 'text', default: '', help: 'The value to send.' },
          { key: 'inputDataFieldName', label: 'Input Data Field Name', kind: 'text', default: '', help: 'The binary field of the item to upload.' },
        ],
      },
      { key: 'jsonBody', label: 'JSON', kind: 'json', default: '', displayOptions: { show: { sendBody: [true], contentType: ['json'], specifyBody: ['json'] } }, help: 'The JSON body.' },
      { key: 'body', label: 'Body', kind: 'textarea', aiWrite: false, rows: 4, default: '', displayOptions: { show: { sendBody: [true], contentType: ['raw'] } }, help: 'The raw body text.' },
      { key: 'rawContentType', label: 'Content Type', kind: 'text', default: '', placeholder: 'text/plain', displayOptions: { show: { sendBody: [true], contentType: ['raw'] } }, help: 'The Content-Type header for the raw body.' },
      { key: 'inputDataFieldName', label: 'Input Data Field Name', kind: 'text', default: '', displayOptions: { show: { sendBody: [true], contentType: ['binaryData'] } }, help: 'The binary field of the item to send as the body.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'batching', label: 'Batching', kind: 'fixed_collection', wrap: 'batch', multiple: false, help: 'Send the requests in groups.', fields: [
            { key: 'batchSize', label: 'Items per Batch', kind: 'number', default: 50, min: 1, help: 'How many requests go out together.' },
            { key: 'batchInterval', label: 'Batch Interval (ms)', kind: 'number', default: 1000, min: 0, help: 'Pause between batches.' },
          ] },
          { key: 'allowUnauthorizedCerts', label: 'Ignore SSL Issues (Insecure)', kind: 'boolean', default: false, help: 'Accept a certificate that cannot be verified.' },
          { key: 'queryParameterArrays', label: 'Array Format in Query Parameters', kind: 'select', default: 'brackets', options: [{ value: 'brackets', label: 'Brackets Only' }, { value: 'indices', label: 'Brackets with Indices' }, { value: 'repeat', label: 'Repeat Parameter' }], help: 'How a list in a query parameter is written.' },
          { key: 'lowercaseHeaders', label: 'Lowercase Headers', kind: 'boolean', default: true, help: 'Return response header names in lowercase.' },
          { key: 'redirect', label: 'Redirects', kind: 'fixed_collection', wrap: 'redirect', multiple: false, help: 'Follow redirects.', fields: [
            { key: 'followRedirects', label: 'Follow Redirects', kind: 'boolean', default: true, help: 'Go to the new address when told to.' },
            { key: 'maxRedirects', label: 'Max Redirects', kind: 'number', default: 21, min: 0, help: 'The most redirects to follow.' },
          ] },
          { key: 'response', label: 'Response', kind: 'fixed_collection', wrap: 'response', multiple: false, help: 'What to return from the answer.', fields: [
            { key: 'fullResponse', label: 'Include Response Headers and Status', kind: 'boolean', default: false, help: 'Return the status, headers and body.' },
            { key: 'neverError', label: 'Never Error', kind: 'boolean', default: false, help: 'Do not fail on an error status.' },
            { key: 'responseFormat', label: 'Response Format', kind: 'select', default: 'autodetect', options: [{ value: 'autodetect', label: 'Autodetect' }, { value: 'file', label: 'File' }, { value: 'json', label: 'JSON' }, { value: 'text', label: 'Text' }], help: 'How to read the answer.' },
            { key: 'outputPropertyName', label: 'Put Output in Field', kind: 'text', default: 'data', help: 'The field that holds the file or text.' },
          ] },
          { key: 'pagination', label: 'Pagination', kind: 'fixed_collection', wrap: 'pagination', multiple: false, help: 'Fetch several pages.', fields: [
            { key: 'paginationMode', label: 'Pagination Mode', kind: 'select', default: 'updateAParameterInEachRequest', options: [{ value: 'off', label: 'Off' }, { value: 'updateAParameterInEachRequest', label: 'Update a Parameter in Each Request' }, { value: 'responseContainsNextURL', label: 'Response Contains Next URL' }], help: 'How the next page is asked for.' },
            { key: 'nextURL', label: 'Next URL', kind: 'text', default: '', displayOptions: { show: { paginationMode: ['responseContainsNextURL'] } }, help: 'An expression giving the next address, for example {{ $response.body.next }}.' },
            PAGINATION_PARAMS,
            { key: 'paginationCompleteWhen', label: 'Pagination Complete When', kind: 'select', default: 'responseIsEmpty', options: [{ value: 'responseIsEmpty', label: 'Response Is Empty' }, { value: 'receiveSpecificStatusCodes', label: 'Receive Specific Status Code(s)' }, { value: 'other', label: 'Other' }], help: 'When to stop asking.' },
            { key: 'statusCodesWhenComplete', label: 'Status Code(s) when Complete', kind: 'text', default: '', displayOptions: { show: { paginationCompleteWhen: ['receiveSpecificStatusCodes'] } }, help: 'Comma separated status codes.' },
            { key: 'completeExpression', label: 'Complete Expression', kind: 'text', default: '', displayOptions: { show: { paginationCompleteWhen: ['other'] } }, help: 'An expression that is true on the last page, for example {{ $response.body.hasMore === false }}.' },
            { key: 'limitPagesFetched', label: 'Limit Pages Fetched', kind: 'boolean', default: false, help: 'Stop after a number of pages.' },
            { key: 'maxRequests', label: 'Max Pages', kind: 'number', default: 100, min: 1, displayOptions: { show: { limitPagesFetched: [true] } }, help: 'The most pages to fetch.' },
            { key: 'requestInterval', label: 'Interval Between Requests (ms)', kind: 'number', default: 0, min: 0, help: 'Pause between pages.' },
          ] },
          { key: 'timeout', label: 'Timeout (ms)', kind: 'number', default: 10000, min: 1, help: 'Give up after this long.' },
        ],
      },
    ],
  }),

  'core.graphql': core('GraphQL', 'brand-graphql', 'Sends a GraphQL query or mutation and returns the data.', {
    n8nType: 'n8n-nodes-base.graphql',
    ports: ['out'],
    fields: [
      { key: 'authentication', label: 'Authentication', kind: 'select', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'connection', label: 'Connection' }], help: 'Use a saved connection; its secret is never typed here.' },
      { key: 'connectionId', label: 'Connection', kind: 'connection', displayOptions: { show: { authentication: ['connection'] } }, help: 'The workflow connection that signs the request.' },
      { key: 'endpoint', label: 'Endpoint', kind: 'text', required: true, default: '', placeholder: 'https://example.com/graphql', help: 'The GraphQL address.' },
      { key: 'requestMethod', label: 'HTTP Request Method', kind: 'select', default: 'POST', options: [{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }], help: 'POST is usual.' },
      { key: 'requestFormat', label: 'Request Format', kind: 'select', default: 'graphql', displayOptions: { show: { requestMethod: ['POST'] } }, options: [{ value: 'graphql', label: 'GraphQL (Raw)' }, { value: 'json', label: 'JSON' }], help: 'Send the query as raw GraphQL text, or as a JSON body.' },
      { key: 'query', label: 'Query', kind: 'code', language: 'javascript', rows: 8, default: '', help: 'The GraphQL query or mutation.' },
      { key: 'variables', label: 'Variables', kind: 'json', default: '', displayOptions: { show: { requestFormat: ['json'] } }, help: 'A JSON object of query variables.' },
      { key: 'operationName', label: 'Operation Name', kind: 'text', default: '', displayOptions: { show: { requestFormat: ['json'] } }, help: 'Which operation to run when the query has several.' },
      { key: 'responseFormat', label: 'Response Format', kind: 'select', default: 'json', options: [{ value: 'json', label: 'JSON' }, { value: 'string', label: 'String' }], help: 'Parse the answer as JSON, or keep it as text.' },
      { key: 'dataPropertyName', label: 'Response Data Property Name', kind: 'text', default: 'data', displayOptions: { show: { responseFormat: ['string'] } }, help: 'The field that holds the text.' },
      { key: 'headerParametersUi', label: 'Headers', kind: 'fixed_collection', wrap: 'parameter', help: 'Extra headers.', fields: NAME_VALUE('The header name.') },
    ],
  }),

  'core.rssFeedRead': core('RSS Read', 'rss', 'Reads an RSS or Atom feed and returns one item per entry.', {
    n8nType: 'n8n-nodes-base.rssFeedRead',
    ports: ['out'],
    fields: [
      { key: 'url', label: 'URL', kind: 'text', required: true, default: '', placeholder: 'https://example.com/feed.xml', help: 'The feed address.' },
      { key: 'options', label: 'Options', kind: 'collection', default: {}, help: 'Extra settings.', fields: [{ key: 'ignoreSSL', label: 'Ignore SSL Issues (Insecure)', kind: 'boolean', default: false, help: 'Accept a certificate that cannot be verified.' }] },
    ],
  }),

  'core.emailSend': core('Send Email', 'mail', 'Sends an email for each item.', {
    n8nType: 'n8n-nodes-base.emailSend',
    ports: ['out'],
    fields: [
      { key: 'fromEmail', label: 'From Email', kind: 'text', default: '', placeholder: 'Name <me@example.com>', help: 'The sender. Empty uses the platform sender.' },
      { key: 'toEmail', label: 'To Email', kind: 'text', required: true, default: '', help: 'The recipient; several separated by commas.' },
      { key: 'subject', label: 'Subject', kind: 'text', default: '', help: 'The subject line.' },
      { key: 'emailFormat', label: 'Email Format', kind: 'select', default: 'html', options: [{ value: 'text', label: 'Text' }, { value: 'html', label: 'HTML' }, { value: 'both', label: 'HTML and Text' }], help: 'Plain text, HTML, or both.' },
      { key: 'text', label: 'Text', kind: 'textarea', rows: 5, default: '', displayOptions: { show: { emailFormat: ['text', 'both'] } }, help: 'The plain text body.' },
      { key: 'html', label: 'HTML', kind: 'textarea', aiWrite: false, rows: 6, default: '', displayOptions: { show: { emailFormat: ['html', 'both'] } }, help: 'The HTML body.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Extra settings.',
        fields: [
          { key: 'appendAttribution', label: 'Append Jeffi Stores Attribution', kind: 'boolean', default: true, help: 'Add a line saying the email was sent by a workflow.' },
          { key: 'attachments', label: 'Attachments', kind: 'text', default: '', help: 'Binary field names, comma separated.' },
          { key: 'ccEmail', label: 'CC Email', kind: 'text', default: '', help: 'Copy recipients.' },
          { key: 'bccEmail', label: 'BCC Email', kind: 'text', default: '', help: 'Hidden copy recipients.' },
          { key: 'replyTo', label: 'Reply To Email', kind: 'text', default: '', help: 'Where replies go.' },
        ],
      },
    ],
  }),

  'core.totp': core('TOTP', 'shield-check', 'Makes the current time-based one-time password (TOTP) from a secret.', {
    n8nType: 'n8n-nodes-base.totp',
    ports: ['out'],
    fields: [
      { key: 'operation', label: 'Operation', kind: 'select', default: 'generateSecret', options: [{ value: 'generateSecret', label: 'Generate Secret' }], help: 'Makes the code for this moment, with the seconds it stays valid.' },
      { key: 'secret', label: 'Secret', kind: 'text', secretName: true, required: true, help: 'The name of a platform secret holding the base32 TOTP key (the one an authenticator app scans). Never type the key.' },
      { key: 'label', label: 'Label', kind: 'text', default: '', placeholder: 'GitHub:john-doe', help: 'Issuer:account, kept for your own reference.' },
      {
        key: 'options',
        label: 'Options',
        kind: 'collection',
        default: {},
        help: 'Must match how the account set up its authenticator.',
        fields: [
          { key: 'algorithm', label: 'Algorithm', kind: 'select', default: 'SHA1', options: ['SHA1', 'SHA224', 'SHA256', 'SHA3-224', 'SHA3-256', 'SHA3-384', 'SHA3-512', 'SHA384', 'SHA512'].map(v => ({ value: v, label: v })), help: 'The HMAC algorithm.' },
          { key: 'digits', label: 'Digits', kind: 'number', default: 6, min: 6, max: 10, help: 'How many digits the code has.' },
          { key: 'period', label: 'Period', kind: 'number', default: 30, min: 1, max: 3600, help: 'How many seconds each code lasts.' },
        ],
      },
    ],
  }),

  'core.debugHelper': core('DebugHelper', 'bug', 'Does nothing, throws an error, or makes up test data.', {
    n8nType: 'n8n-nodes-base.debugHelper',
    ports: ['out'],
    fields: [
      { key: 'category', label: 'Category', kind: 'select', default: 'doNothing', options: [{ value: 'doNothing', label: 'Do Nothing' }, { value: 'throwError', label: 'Throw Error' }, { value: 'randomData', label: 'Generate Random Data' }], help: 'What the node does.' },
      { key: 'throwErrorType', label: 'Type', kind: 'select', default: 'NodeApiError', displayOptions: { show: { category: ['throwError'] } }, options: [{ value: 'NodeApiError', label: 'NodeApiError' }, { value: 'NodeOperationError', label: 'NodeOperationError' }, { value: 'Error', label: 'Error' }], help: 'The kind of error.' },
      { key: 'throwErrorMessage', label: 'Error Message', kind: 'text', default: 'Error!', displayOptions: { show: { category: ['throwError'] } }, help: 'The message.' },
      {
        key: 'randomDataType',
        label: 'Data Type',
        kind: 'select',
        default: 'user',
        displayOptions: { show: { category: ['randomData'] } },
        options: ['address', 'coordinates', 'email', 'ipv4', 'ipv6', 'macAddress', 'nanoids', 'url', 'user', 'uuid', 'semver'].map(v => ({ value: v, label: v })),
        help: 'What kind of data to make.',
      },
      { key: 'nanoidAlphabet', label: 'Nanoid Alphabet', kind: 'text', default: 'abcdefghijklmnopqrstuvwxyz0123456789', displayOptions: { show: { category: ['randomData'], randomDataType: ['nanoids'] } }, help: 'The characters an id is made of.' },
      { key: 'nanoidLength', label: 'Nanoid Length', kind: 'number', default: 16, min: 1, displayOptions: { show: { category: ['randomData'], randomDataType: ['nanoids'] } }, help: 'How long each id is.' },
      { key: 'randomDataSeed', label: 'Seed', kind: 'text', default: '', displayOptions: { show: { category: ['randomData'] } }, help: 'The same seed gives the same data. Empty: different each time.' },
      { key: 'randomDataCount', label: 'Number of Items to Generate', kind: 'number', default: 10, min: 1, max: 10000, displayOptions: { show: { category: ['randomData'] } }, help: 'How many items to make.' },
    ],
  }),
}
