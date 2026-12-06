const string = { type: 'string', minLength: 1 };
const treeName = { type: 'string', minLength: 1, description: 'Tree name, resolved to <root>/<name>.md. Use instead of file.' };
const base = { file: string, tree: treeName, run: string };
const write = { ...base, requestId: { ...string, description: 'A fresh ID for this request; reuse it only to retry the same request.' } };
// A tree is addressed by exactly one of `file` (absolute path) or `tree` (name).
const addressed = ['tree_create', 'tree_open', 'tree_read', 'tree_add', 'tree_checkpoint', 'tree_wait', 'tree_wait_for', 'tree_wait_for_add', 'tree_wait_for_remove', 'tree_wait_for_clear', 'tree_unblock', 'tree_complete', 'tree_done', 'tree_describe', 'tree_instruct', 'tree_retire', 'tree_close', 'tree_recover'];
const tool = (name, description, required, properties) => ({
  name, description, inputSchema: { type: 'object', additionalProperties: false, required: addressed.includes(name) ? required.filter(key => key !== 'file') : required, properties },
});

export const agentTools = [
  tool('tree_ids', 'Generate unique request IDs in advance. Use one fresh ID per open or mutation and reuse it only to retry that same request.', [], { count: { type: 'integer', minimum: 1, maximum: 100 } }),
  tool('tree_list', 'List named trees under the trees root with name, description, claim state, and ready-task count. Read-only.', [], {}),
  tool('tree_create', 'Create and open a new named or file-addressed tree. Optional description and per-agent instructions are exposed in tree_list and the index. Retry creation with the same requestId.', ['file', 'requestId'], { file: string, tree: treeName, requestId: string, description: string, instructions: string }),
  tool('tree_describe', 'Replace a tree description.', ['file', 'run', 'requestId', 'description'], { ...write, description: string }),
  tool('tree_instruct', 'Replace the per-agent instructions attached to a tree.', ['file', 'run', 'requestId', 'instructions'], { ...write, instructions: string }),
  tool('tree_retire', 'Mark a tree retired without deleting its history.', ['file', 'run', 'requestId'], { ...write }),
  tool('tree_index', 'Generate <root>/INDEX.md and one doc per named tree (name, description, state, cooperation instructions) for agents without MCP.', [], {}),
  tool('tree_open', 'Open a tree as its sole coordinator. Use a fresh requestId for each session; retry with the same ID if the response is uncertain.', ['file', 'requestId'], { file: string, tree: treeName, requestId: string }),
  tool('tree_read', 'Read a consistent tree snapshot and its ready tasks.', ['file', 'run'], { ...base, section: { enum: ['Todo', 'Done', 'Blocked'] } }),
  tool('tree_add', 'Add a task under parentId (null for root). IDs are generated. Append by default; before/after names a sibling. childrenMode selects the mode for a new child list. independentOf names preceding serial siblings that may be passed when blocked. waitFor names task dependencies.', ['file', 'run', 'requestId', 'parentId', 'label'], { ...write, parentId: { type: ['string', 'null'] }, label: string, before: string, after: string, childrenMode: { enum: ['serial', 'parallel'] }, independentOf: { type: 'array', items: string }, waitFor: { type: 'array', items: 'string' }, requiredState: { enum: ['Done'] }, timeoutAt: string, waitCondition: string }),
  tool('tree_checkpoint', 'Save the verified result, next action, links, or uncertain external action for a task.', ['file', 'run', 'requestId', 'id'], { ...write, id: string, result: string, nextAction: string, contextLinks: { type: 'array', items: string }, externalAction: string }),
  tool('tree_wait', 'Mark a task waiting with its unblock condition.', ['file', 'run', 'requestId', 'id', 'condition'], { ...write, id: string, condition: string }),
  tool('tree_wait_for', 'Set task dependencies. The task stays blocked until every named task reaches its required state.', ['file', 'run', 'requestId', 'id', 'waitFor'], { ...write, id: string, waitFor: { type: 'array', items: 'string' }, requiredState: { enum: ['Done'] }, timeoutAt: string, waitCondition: string }),
  tool('tree_wait_for_add', 'Add dependencies to a task without replacing existing dependencies.', ['file', 'run', 'requestId', 'id', 'waitFor'], { ...write, id: string, waitFor: { type: 'array', items: 'string' } }),
  tool('tree_wait_for_remove', 'Remove named dependencies while keeping other dependencies.', ['file', 'run', 'requestId', 'id', 'waitFor'], { ...write, id: string, waitFor: { type: 'array', items: 'string' } }),
  tool('tree_wait_for_clear', 'Remove every dependency from a task.', ['file', 'run', 'requestId', 'id'], { ...write, id: string }),
  tool('tree_unblock', 'Clear a task wait after confirming its condition.', ['file', 'run', 'requestId', 'id'], { ...write, id: string }),
  tool('tree_complete', 'Complete a verified ready task; out-of-order, unfinished, and waiting tasks are rejected.', ['file', 'run', 'requestId', 'id', 'result'], { ...write, id: string, result: string }),
  tool('tree_done', 'Agent-friendly alias for tree_complete: report a verified result and move the task to Done.', ['file', 'run', 'requestId', 'id', 'result'], { ...write, id: string, result: string }),
  tool('tree_close', 'Release the coordinator claim after checkpointing unfinished work.', ['file', 'run'], base),
  tool('tree_recover', 'Recover a transaction lock only after independently confirming the writer is inactive.', ['file', 'confirmedInactive'], { file: string, tree: treeName, confirmedInactive: { const: true } }),
];

export function validateInput(name, args) {
  const definition = agentTools.find(item => item.name === name);
  if (!definition) throw new Error('Unknown tool: ' + name);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Arguments must be an object');
  const schema = definition.inputSchema;
  if (addressed.includes(name) && Object.hasOwn(args, 'file') === Object.hasOwn(args, 'tree')) {
    throw new Error('Specify exactly one of file or tree');
  }
  for (const key of schema.required) {
    if (!Object.hasOwn(args, key)) throw new Error('Missing required argument: ' + key);
  }
  for (const [key, value] of Object.entries(args)) {
    const property = schema.properties[key];
    if (!property) throw new Error('Unknown argument: ' + key);
    const types = Array.isArray(property.type) ? property.type : [property.type];
    if (property.type && !types.some(type =>
      type === 'null' ? value === null
        : type === 'array' ? Array.isArray(value)
          : type === 'integer' ? Number.isSafeInteger(value)
          : typeof value === type)) throw new Error('Invalid argument: ' + key);
    if (property.minLength && (!value.trim() || value.length < property.minLength)) throw new Error('Invalid argument: ' + key);
    if (property.enum && !property.enum.includes(value)) throw new Error('Invalid argument: ' + key);
    if (Object.hasOwn(property, 'const') && value !== property.const) throw new Error('Invalid argument: ' + key);
    if (property.minimum !== undefined && value < property.minimum) throw new Error('Invalid argument: ' + key);
    if (property.maximum !== undefined && value > property.maximum) throw new Error('Invalid argument: ' + key);
    if (property.items && !value.every(item => typeof item === 'string' && item.trim())) {
      throw new Error('Invalid argument: ' + key);
    }
  }
}
