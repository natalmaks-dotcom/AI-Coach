export type GoldenScenario = {
  id: string;
  title: string;
  user_message: string;
  expected_example: string;
  expect_one_question: boolean;
  expect_action_step: boolean;
  expected_must_include: string[];
  expected_must_not_include: string[];
};

export type GoldenRunResult = {
  scenarioId: string;
  title: string;
  user_message: string;
  assistantText: string;
  latencyMs: number;
  pass: boolean;
  reasons: string[];
  error?: string;
};

function detectDelimiter(headerLine: string): "," | ";" {
  const commas = (headerLine.match(/,/g) || []).length;
  const semicolons = (headerLine.match(/;/g) || []).length;
  return semicolons > commas ? ";" : ",";
}

function parseCsvLine(line: string, delimiter: "," | ";" = ","): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === delimiter && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  result.push(current);
  return result;
}

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function parseBool(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return /^(true|yes|1)\b/.test(v);
}

function splitList(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseGoldenSetCsv(csv: string): GoldenScenario[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);

  return lines
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const values = parseCsvLine(line, delimiter);
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = (values[i] ?? "").trim();
      });

      const mustInclude =
        row.expected_must_include || row.expect_must_include || "";
      const mustNotInclude =
        row.expected_must_not_include || row.expect_must_not_include || "";

      return {
        id: row.id || `scenario_${Math.random().toString(16).slice(2)}`,
        title: row.title || row.id || "Scenario",
        user_message: row.user_message || "",
        expected_example: row.expected_example || "",
        expect_one_question: parseBool(row.expect_one_question),
        expect_action_step: parseBool(row.expect_action_step),
        expected_must_include: splitList(mustInclude),
        expected_must_not_include: splitList(mustNotInclude),
      };
    })
    .filter((s) => s.user_message.length > 0);
}

export function scoreGoldenScenario(
  scenario: GoldenScenario,
  assistantText: string
): { pass: boolean; reasons: string[] } {
  const text = assistantText.trim();
  const lower = text.toLowerCase();
  const reasons: string[] = [];

  if (scenario.expect_action_step) {
    const hasNextStep =
      /next step:/i.test(text) ||
      /\bnext step\b/i.test(text) ||
      /\b(try|start with|right now)\b/i.test(text);
    if (!hasNextStep) {
      reasons.push("Missing action step (expected “Next step:” or similar)");
    }
  }

  if (scenario.expect_one_question) {
    const questionCount = (text.match(/\?/g) || []).length;
    if (questionCount < 1) {
      reasons.push("Missing a question (expected at least one ?)");
    }
  }

  for (const phrase of scenario.expected_must_include) {
    if (!lower.includes(phrase.toLowerCase())) {
      reasons.push(`Missing required phrase: “${phrase}”`);
    }
  }

  for (const phrase of scenario.expected_must_not_include) {
    if (lower.includes(phrase.toLowerCase())) {
      reasons.push(`Contains forbidden phrase: “${phrase}”`);
    }
  }

  return { pass: reasons.length === 0, reasons };
}
