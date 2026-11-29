// Handmatige controle met een echte MCP-client: node test/live-client.mjs [url]
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const url = new URL(process.argv[2] ?? 'https://www.skills4-it.nl/mcp');
const client = new Client({ name: 'skills4-it-live-check', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(url));
console.log('Server:', client.getServerVersion());
const { tools } = await client.listTools();
console.log('Tools:', tools.map((t) => t.name).join(', '));
const res = await client.callTool({ name: 'get_training', arguments: { slug: 'AZ-900' } });
console.log(res.content[0].text.split('\n').slice(0, 3).join('\n'));
await client.close();
