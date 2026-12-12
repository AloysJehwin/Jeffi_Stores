// A client-safe copy of FILTER_OPERATORS (lib/outreach/workflows/items/filter.ts imports luxon and the engine's errors).

export type FilterType = 'string' | 'number' | 'dateTime' | 'boolean' | 'array' | 'object'
export interface FilterOp { value: string; label: string; singleValue?: boolean }

const exists: FilterOp[] = [
  { value: 'exists', label: 'exists', singleValue: true },
  { value: 'notExists', label: 'does not exist', singleValue: true },
]
const emptiness: FilterOp[] = [
  { value: 'empty', label: 'is empty', singleValue: true },
  { value: 'notEmpty', label: 'is not empty', singleValue: true },
]

export const FILTER_TYPES: { value: FilterType; label: string }[] = [
  { value: 'string', label: 'String' },
  { value: 'number', label: 'Number' },
  { value: 'dateTime', label: 'Date & Time' },
  { value: 'boolean', label: 'Boolean' },
  { value: 'array', label: 'Array' },
  { value: 'object', label: 'Object' },
]

export const FILTER_OPS: Record<FilterType, FilterOp[]> = {
  string: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'startsWith', label: 'starts with' },
    { value: 'notStartsWith', label: 'does not start with' },
    { value: 'endsWith', label: 'ends with' },
    { value: 'notEndsWith', label: 'does not end with' },
    { value: 'regex', label: 'matches regex' },
    { value: 'notRegex', label: 'does not match regex' },
  ],
  number: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'gt', label: 'is greater than' },
    { value: 'lt', label: 'is less than' },
    { value: 'gte', label: 'is greater than or equal to' },
    { value: 'lte', label: 'is less than or equal to' },
  ],
  dateTime: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'after', label: 'is after' },
    { value: 'before', label: 'is before' },
    { value: 'afterOrEquals', label: 'is after or equal to' },
    { value: 'beforeOrEquals', label: 'is before or equal to' },
  ],
  boolean: [
    ...exists,
    ...emptiness,
    { value: 'true', label: 'is true', singleValue: true },
    { value: 'false', label: 'is false', singleValue: true },
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
  ],
  array: [
    ...exists,
    ...emptiness,
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'lengthEquals', label: 'length equal to' },
    { value: 'lengthNotEquals', label: 'length not equal to' },
    { value: 'lengthGt', label: 'length greater than' },
    { value: 'lengthLt', label: 'length less than' },
    { value: 'lengthGte', label: 'length greater than or equal to' },
    { value: 'lengthLte', label: 'length less than or equal to' },
  ],
  object: [...exists, ...emptiness],
}

export const isSingleValue = (type: FilterType, operation: string): boolean => !!FILTER_OPS[type]?.find(o => o.value === operation)?.singleValue
