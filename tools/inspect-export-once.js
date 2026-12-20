import fs from 'node:fs';
import zlib from 'node:zlib';
const html = fs.readFileSync('C:/Users/Joosep/Downloads/gg.html', 'utf8');
const match = /const F2_SNAPSHOT = "([^"]+)";/.exec(html);
if (!match) throw new Error('embedded snapshot not found');
const data = JSON.parse(zlib.gunzipSync(Buffer.from(match[1], 'base64')));
const line = data.nodes.find((node) => node.lines?.some(([, text]) => text.toLowerCase().includes('hey there! yur back with my repair kit')));
const scriptIds = line ? data.edges.filter((edge) => edge.to === line.id || edge.from === line.id).map((edge) => edge.from === line.id ? edge.to : edge.from) : [];
const scripts = scriptIds.map((id) => data.nodes.find((node) => node.id === id)).filter((node) => node?.kind === 'script').map((node) => ({
  label: node.label,
  procedures: Object.fromEntries(Object.entries(node.props.procedures || {}).map(([name, procedure]) => [name, Object.fromEntries(Object.entries(procedure).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, value.length]))])),
}));
console.log(JSON.stringify({ project: data.project, line: line && { id: line.id, label: line.label }, scripts }, null, 2));
