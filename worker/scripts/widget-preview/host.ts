// Nagebootste MCP Apps-host voor lokaal testen: laadt een widget in een iframe en stuurt tool-aanroepen
// van de widget door naar de echte server (via /call op serve.mjs). Meldingen van de widget (link openen,
// bericht, context voor het model) komen in window.__events, zodat een test ze kan nalopen.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

type Event = { type: string; data: unknown };
const events: Event[] = ((window as unknown as { __events: Event[] }).__events = []);
const log = (type: string, data: unknown) => {
  events.push({ type, data });
  const li = document.createElement('li');
  li.textContent = `${type}: ${JSON.stringify(data).slice(0, 300)}`;
  document.getElementById('log')!.append(li);
};

const params = new URLSearchParams(location.search);
const widget = params.get('widget') ?? 'oefenvraag';
const tool = params.get('tool') ?? 'practice_questions';
const args = JSON.parse(params.get('args') ?? '{"exam":"AZ-900","count":1}');
const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;

async function callTool(name: string, toolArgs: unknown) {
  const res = await fetch('/call', { method: 'POST', body: JSON.stringify({ name, arguments: toolArgs }) });
  return res.json();
}

const iframe = document.getElementById('view') as HTMLIFrameElement;
iframe.src = `/widget/${widget}`;
await new Promise((r) => iframe.addEventListener('load', r, { once: true }));

const bridge = new AppBridge(
  null,
  { name: 'Skills4-IT preview host', version: '1.0.0' },
  { openLinks: {}, serverTools: {}, logging: {}, updateModelContext: { text: {} }, message: { text: {} } },
  {
    hostContext: {
      theme,
      platform: 'web',
      displayMode: 'inline',
      locale: 'nl-NL',
      styles: {
        variables: theme === 'dark'
          ? { '--color-background-primary': '#262624', '--color-text-primary': '#f5f4ef', '--color-text-secondary': '#b7b5a9', '--color-border-primary': '#4a4944' }
          : { '--color-background-primary': '#ffffff', '--color-text-primary': '#141413', '--color-text-secondary': '#5e5d59', '--color-border-primary': '#dedcd1' },
      },
    },
  },
);

bridge.oncalltool = async (p) => {
  log('calltool', p);
  return callTool(p.name, p.arguments ?? {});
};
bridge.onopenlink = async (p) => {
  log('openlink', p);
  return {};
};
bridge.onmessage = async (p) => {
  log('message', p);
  return {};
};
bridge.onupdatemodelcontext = async (p) => {
  log('modelcontext', p);
  return {};
};
bridge.onsizechange = async (p) => {
  if (p.height) iframe.style.height = `${p.height}px`;
};
bridge.oninitialized = async () => {
  log('initialized', {});
  bridge.sendToolInput({ arguments: args });
  const result = await callTool(tool, args);
  log('toolresult', { isError: result.isError ?? false });
  bridge.sendToolResult(result);
};

await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
