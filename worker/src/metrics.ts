// Telt hoe vaak elke tool en prompt wordt gebruikt en welke clients verbinden. Uit het JSON-RPC-bericht
// komen alleen de methode, de naam van de tool of prompt (uit een vaste lijst) en de naam van de client;
// nooit de argumenten, dus nooit wat iemand zoekt of vraagt.

export const TOOLS = [
  'search_trainings',
  'upcoming_trainings',
  'get_training',
  'search_knowledge_base',
  'get_article',
  'list_categories',
  'search_prompts',
  'get_prompt',
  'copilot_license_info',
  'get_exam',
  'practice_questions',
  'check_answer',
  'skills_check',
  'skills_check_score',
  'study_plan',
  'learning_path',
  'get_exam_summary',
  'get_page',
];

export const PROMPTS = ['copilot_coach', 'examencoach', 'leerplan'];

// 'empty': een zoektool vond niets (gemeld door de tool zelf via ServerHooks in server.ts).
export type Metric = { kind: 'tool' | 'prompt' | 'initialize' | 'empty'; name: string };

// Clientnamen zoals "claude-ai" of "Claude Code"; alles daarbuiten wordt weggelaten of ingekort.
const clientName = (name: unknown) =>
  typeof name === 'string' ? name.replace(/[^\w .()-]/g, '').trim().slice(0, 40) || 'unknown' : 'unknown';

export function metricsFrom(body: unknown): Metric[] {
  const messages = Array.isArray(body) ? body : [body];
  const out: Metric[] = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const { method, params } = m as { method?: unknown; params?: any };
    if (method === 'tools/call') {
      const name = params?.name;
      out.push({ kind: 'tool', name: TOOLS.includes(name) ? name : 'unknown' });
    } else if (method === 'prompts/get') {
      // Alleen de naam van de prompt, nooit de ingevulde argumenten.
      const name = params?.name;
      out.push({ kind: 'prompt', name: PROMPTS.includes(name) ? name : 'unknown' });
    } else if (method === 'initialize') {
      out.push({ kind: 'initialize', name: clientName(params?.clientInfo?.name) });
    }
  }
  return out;
}

type Dataset = { writeDataPoint(point: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void };

// Schrijft naar Workers Analytics Engine als die binding er is, en altijd een logregel voor Workers Logs.
// Een fout bij het tellen mag een verzoek nooit laten mislukken.
export async function record(request: Request, dataset: Dataset | undefined): Promise<void> {
  if (request.method !== 'POST') return;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return;
  }
  for (const m of metricsFrom(body)) write(m, dataset);
}

function write(m: Metric, dataset: Dataset | undefined): void {
  try {
    dataset?.writeDataPoint({ blobs: [m.kind, m.name], doubles: [1], indexes: [m.kind] });
  } catch {
    // Tellen is bijzaak.
  }
  console.log(JSON.stringify({ event: 'mcp', ...m }));
}

// Een zoekopdracht zonder resultaat: alleen de naam van de tool, uit de vaste lijst. De zoektekst gaat nooit mee.
export function recordEmpty(tool: string, dataset: Dataset | undefined): void {
  write({ kind: 'empty', name: TOOLS.includes(tool) ? tool : 'unknown' }, dataset);
}
