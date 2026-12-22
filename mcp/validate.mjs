// Checks a value against the small part of JSON Schema the tool inputs use.
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

/* Returns a message for the first problem, or null. */
export function validate(schema, value, path) {
  const types = [schema.type].flat();
  const type = typeOf(value);
  if (!types.includes(type) && !(type === 'integer' && types.includes('number'))) return `${path} must be ${types.join(' or ')}`;
  if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of: ${schema.enum.join(', ')}`;
  if (type === 'string') {
    if (value.length > (schema.maxLength ?? Infinity)) return `${path} is longer than ${schema.maxLength} characters`;
    if (schema.minLength && !value.trim()) return `${path} must not be empty`;
  }
  if (type === 'number' || type === 'integer') {
    if (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) return `${path} is out of range`;
  }
  if (type === 'array') {
    if (value.length > (schema.maxItems ?? Infinity)) return `${path} has more than ${schema.maxItems} items`;
    if (value.length < (schema.minItems ?? 0)) return `${path} needs at least ${schema.minItems} item`;
    for (let i = 0; i < value.length; i++) {
      const problem = validate(schema.items, value[i], `${path}[${i}]`);
      if (problem) return problem;
    }
  }
  if (type === 'object') {
    for (const name of schema.required ?? []) if (!Object.hasOwn(value, name)) return `${path}.${name} is required`;
    for (const [name, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, name)) return `${path}.${name.slice(0, 60)} is not a known property`;
      const problem = validate(schema.properties[name], item, `${path}.${name}`);
      if (problem) return problem;
    }
  }
  return null;
}
