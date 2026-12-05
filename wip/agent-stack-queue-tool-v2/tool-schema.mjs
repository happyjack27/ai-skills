const string = { type: 'string', minLength: 1 };
const base = { file: string, run: string };
const write = { ...base, requestId: { ...string, description: 'A fresh ID for this request; reuse it only to retry the same request.' } };
const tool = (name, description, required, properties) => ({
  name, description, inputSchema: { type: 'object', additionalProperties: false, required, properties },
});

export const agentTools = [
  tool('tree_ids', 'Generate unique request IDs in advance. Use one fresh ID per open or mutation and reuse it only to retry that same request.', [], { count: { type: 'integer', minimum: 1, maximum: 100 } }),
  tool('tree_create', 'Create and open a new tree without overwriting an existing file. Retry an uncertain creation with the same requestId.', ['file', 'requestId'], { file: string, requestId: string }),
  tool('tree_open', 'Open a tree as its sole coordinator. Use a fresh requestId for each session; retry with the same ID if the response is uncertain.', ['file', 'requestId'], { file: string, requestId: string }),
  tool('tree_read', 'Read a consistent tree snapshot and its ready tasks.', ['file', 'run'], { ...base, section: { enum: ['Todo', 'Done'] } }),
  tool('tree_add', 'Add a task under parentId (null for root). IDs are generated. Append by default; before/after names a sibling. childrenMode selects the mode for a new child list. independentOf names preceding serial siblings that may be passed when blocked.', ['file', 'run', 'requestId', 'parentId', 'label'], { ...write, parentId: { type: ['string', 'null'] }, label: string, before: string, after: string, childrenMode: { enum: ['serial', 'parallel'] }, independentOf: { type: 'array', items: string } }),
  tool('tree_checkpoint', 'Save the verified result, next action, links, or uncertain external action for a task.', ['file', 'run', 'requestId', 'id'], { ...write, id: string, result: string, nextAction: string, contextLinks: { type: 'array', items: string }, externalAction: string }),
  tool('tree_wait', 'Mark a task waiting with its unblock condition.', ['file', 'run', 'requestId', 'id', 'condition'], { ...write, id: string, condition: string }),
  tool('tree_unblock', 'Clear a task wait after confirming its condition.', ['file', 'run', 'requestId', 'id'], { ...write, id: string }),
  tool('tree_complete', 'Complete a verified ready task; out-of-order, unfinished, and waiting tasks are rejected.', ['file', 'run', 'requestId', 'id', 'result'], { ...write, id: string, result: string }),
  tool('tree_close', 'Release the coordinator claim after checkpointing unfinished work.', ['file', 'run'], base),
  tool('tree_recover', 'Recover a transaction lock only after independently confirming the writer is inactive.', ['file', 'confirmedInactive'], { file: string, confirmedInactive: { const: true } }),
];

export function validateInput(name, args) {
  const definition = agentTools.find(item => item.name === name);
  if (!definition) throw new Error('Unknown tool: ' + name);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Arguments must be an object');
  const schema = definition.inputSchema;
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
