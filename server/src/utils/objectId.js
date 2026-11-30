// A MongoDB id is 24 hex characters. Checking before a query turns a bad id
// into a clean 400 or 404 instead of a database CastError (which would be a
// 500). The type check is needed because test() converts its argument to text
// first, so an array holding one id would pass the pattern.
export function isObjectId(value) {
  return typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);
}
