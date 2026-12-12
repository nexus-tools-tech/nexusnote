/** Strip ```markdown / ```md fences often returned by chat models. */
export function stripMarkdownCodeFences(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i.exec(trimmed);
  if (fenced) return fenced[1]!.replace(/\r\n/g, '\n').trimEnd();
  return text.replace(/\r\n/g, '\n');
}
