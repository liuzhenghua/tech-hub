/** Keep the field and parser position visible without echoing the pasted data. */
export function parseJSONInput(
  text: string,
  field: string,
  reviver?: (key: string, value: unknown) => unknown,
): unknown {
  try {
    return JSON.parse(text, reviver);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const location = /line (\d+) column (\d+)/i.exec(error.message);
    const where = location
      ? `（第 ${location[1]} 行，第 ${location[2]} 列）`
      : '';
    throw new SyntaxError(
      `${field}的 JSON 格式有误${where}，请检查引号、逗号和括号。`,
    );
  }
}
