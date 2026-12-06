export function sanitizeUserText(input: string, maxLength: number): string {
  return (
    input
      // biome-ignore lint/suspicious/noControlCharactersInRegex: strip control characters from user input
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/</g, "‹")
      .replace(/>/g, "›")
      .trim()
      .slice(0, maxLength)
  );
}
