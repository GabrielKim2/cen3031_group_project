/**
 * Today as "YYYY-MM-DD" in the server's time zone, to compare with the text
 * dates stored on tournaments.
 */
export function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
