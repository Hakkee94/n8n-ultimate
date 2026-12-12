/** The Learning Center is a map of the shipped files, not a recording of an execution. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { automations } from '../server/catalog.mjs';

const read = async file => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const { workflows, glossary } = await read('./learning.json');
const expected = automations.map(item => item.id).sort();
assert.deepEqual(workflows.map(item => item.id).sort(), expected, 'Missing or duplicate workflow');
const terms = ['Workflow', 'Trigger', 'Node', 'Webhook', 'API', 'JSON', 'LLM', 'RAG', 'Embeddings',
  'MCP', 'AI Agent', 'Tool Calling', 'Structured Output', 'Human-in-the-loop',
  'Idempotency', 'Retry', 'Observability'];
for (const term of terms) {
  assert.equal(glossary.filter(entry => entry.term === term && entry.meaning?.trim()).length, 1, term);
}
let count = 0;
for (const lesson of workflows) {
  const { nodes, connections } = await read('../workflows/exports/' + lesson.id + '.json');
  const links = Object.fromEntries(Object.entries(connections)
    .map(([node, { main }]) => [node, main.flat().map(target => target.node)]));
  assert.deepEqual(lesson.links, links, lesson.id + ': route map does not match workflow');
  assert.deepEqual(lesson.steps.map(step => step.node), nodes.map(node => node.name),
    lesson.id + ': node list does not match workflow');
  assert.equal(lesson.steps[0].kind, 'trigger', 'The explorer starts at the trigger');
  for (const step of lesson.steps) {
    assert.ok(step.why?.trim(), step.node + ': empty explanation');
    assert.ok(['trigger', 'logic', 'storage', 'ai', 'human', 'response'].includes(step.kind));
  }
  for (const field of ['title','business','input','output','ai','logic','errors','check']) {
    assert.ok(lesson[field]?.trim(), lesson.id + ': missing ' + field);
  }
  assert.ok(lesson.interview.length > 0 && lesson.interview.every(({q,a}) => q?.trim() && a?.trim()));
  count += nodes.length;
}
console.log('Learning Center: ' + workflows.length + ' workflow maps, ' + count +
  ' node explanations, ' + glossary.length + ' glossary entries checked.');
