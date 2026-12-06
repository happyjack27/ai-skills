const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

class TreeNode {
  constructor(label, description, contextValue, children = [], id) {
    this.label = label;
    this.description = description;
    this.contextValue = contextValue;
    this.id = id;
    this.children = children;
    this.collapsibleState = children.length
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
  }
}

class TaskTreeProvider {
  constructor() {
    this.event = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.event.event;
  }

  refresh() {
    this.event.fire();
  }

  getTreeItem(node) {
    return node;
  }

  getChildren(node) {
    if (node?.contextValue === 'taskTreeSection') return node.children;
    if (node?.contextValue === 'taskTree') {
      const workspace = workspaceRoot();
      const command = path.resolve(workspace, 'wip/agent-stack-queue-tool-v2/queue-cli.mjs');
      const open = spawnSync(process.execPath, [command, 'open'], {
        cwd: workspace,
        input: JSON.stringify({ tree: node.label, requestId: 'vscode-read-' + randomUUID() }),
        encoding: 'utf8',
      });
      if (open.status !== 0) return [new TreeNode('Unable to open', open.stderr.trim(), 'task')];
      const opened = JSON.parse(open.stdout);
      const run = opened.run;
      const read = spawnSync(process.execPath, [command, 'read'], {
        cwd: workspace,
        input: JSON.stringify({ tree: node.label, run }),
        encoding: 'utf8',
      });
      const blocked = spawnSync(process.execPath, [command, 'read'], {
        cwd: workspace,
        input: JSON.stringify({ tree: node.label, run, section: 'Blocked' }),
        encoding: 'utf8',
      });
      const done = spawnSync(process.execPath, [command, 'read'], {
        cwd: workspace,
        input: JSON.stringify({ tree: node.label, run, section: 'Done' }),
        encoding: 'utf8',
      });
      spawnSync(process.execPath, [command, 'close'], {
        cwd: workspace,
        input: JSON.stringify({ tree: node.label, run }),
        encoding: 'utf8',
      });
      if (read.status !== 0) return [new TreeNode('Unable to read', read.stderr.trim(), 'task')];
      const ready = JSON.parse(read.stdout).ready ?? [];
      const blockedItems = blocked.status === 0 ? (JSON.parse(blocked.stdout).tree.blocked ?? []) : [];
      const doneItems = done.status === 0 ? flattenDone(JSON.parse(done.stdout).tree.tasks ?? []) : [];
      return [
        new TreeNode('Ready', `${ready.length} tasks`, 'taskTreeSection',
          ready.map(item => new TreeNode(item.id, item.action, 'task'))),
        new TreeNode('Blocked', `${blockedItems.length} tasks`, 'taskTreeSection',
          blockedItems.map(item => new TreeNode(item.id, item.waiting ?? item.waitFor?.join(', ') ?? 'blocked', 'task'))),
        new TreeNode('Done', `${doneItems.length} tasks`, 'taskTreeSection',
          doneItems.map(item => new TreeNode(item.id, item.result ?? '', 'task'))),
      ];
    }
    if (node) return node.children;
    const root = process.env.TASK_TREES_DIR
      ? path.resolve(process.env.TASK_TREES_DIR)
      : path.resolve(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '.', 'trees');
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root)
      .filter(name => name.endsWith('.md') && !name.endsWith('.claim'))
      .sort()
      .map(name => {
        const file = path.join(root, name);
        const text = fs.readFileSync(file, 'utf8');
        const description = /<!--\s*tree-description:\s*(.*?)\s*-->/.exec(text)?.[1] ?? '';
        return new TreeNode(name.slice(0, -3), description, 'taskTree');
      });
  }
}

function cli(workspace, operation, input) {
  const command = path.resolve(workspace, 'wip/agent-stack-queue-tool-v2/queue-cli.mjs');
  return spawnSync(process.execPath, [command, operation], {
    cwd: workspace,
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
}

function workspaceRoot() {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
}

function flattenDone(tasks) {
  const items = [];
  for (const task of tasks) {
    items.push({ id: task.id, result: typeof task.result === 'string' ? task.result : '' });
    if (task.children) items.push(...flattenDone(task.children.tasks ?? []));
  }
  return items;
}

function activate(context) {
  const provider = new TaskTreeProvider();
  context.subscriptions.push(vscode.window.registerTreeDataProvider('agentTaskTrees', provider));
  context.subscriptions.push(vscode.commands.registerCommand('agentTaskTrees.refresh', () => provider.refresh()));
  context.subscriptions.push(vscode.commands.registerCommand('agentTaskTrees.create', async () => {
    const name = await vscode.window.showInputBox({ prompt: 'Named task tree', validateInput: value => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value) ? null : 'Use a valid task-tree name' });
    if (!name) return;
    const workspace = workspaceRoot();
    const result = cli(workspace, 'create', { tree: name, requestId: 'vscode-create-' + randomUUID() });
    if (result.status !== 0) return vscode.window.showErrorMessage(result.stderr.trim());
    provider.refresh();
    vscode.window.showInformationMessage(`Created task tree "${name}".`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('agentTaskTrees.open', async () => {
    const name = await vscode.window.showInputBox({ prompt: 'Named task tree to open' });
    if (!name) return;
    const workspace = workspaceRoot();
    const result = cli(workspace, 'open', { tree: name, requestId: 'vscode-open-' + randomUUID() });
    if (result.status !== 0) return vscode.window.showErrorMessage(result.stderr.trim());
    vscode.window.showInformationMessage(`Opened task tree "${name}".`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('agentTaskTrees.addTask', async () => {
    const name = await vscode.window.showInputBox({ prompt: 'Named task tree' });
    const label = name && await vscode.window.showInputBox({ prompt: 'Task label' });
    if (!name || !label) return;
    const workspace = workspaceRoot();
    const opened = cli(workspace, 'open', { tree: name, requestId: 'vscode-add-open-' + randomUUID() });
    if (opened.status !== 0) return vscode.window.showErrorMessage(opened.stderr.trim());
    const run = JSON.parse(opened.stdout).run;
    const added = cli(workspace, 'add', { tree: name, run, requestId: 'vscode-add-' + randomUUID(), parentId: null, label });
    cli(workspace, 'close', { tree: name, run });
    if (added.status !== 0) return vscode.window.showErrorMessage(added.stderr.trim());
    provider.refresh();
    vscode.window.showInformationMessage(`Added "${label}" to "${name}".`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('agentTaskTrees.dispatchReady', async () => {
    const name = await vscode.window.showInputBox({ prompt: 'Named task tree to inspect for Ready tasks' });
    if (!name) return;
    const workspace = workspaceRoot();
    const command = path.resolve(workspace, 'wip/agent-stack-queue-tool-v2/dispatch-cli.mjs');
    const result = spawnSync(process.execPath, [command, '--tree', name], { cwd: workspace, encoding: 'utf8' });
    if (result.status !== 0) return vscode.window.showErrorMessage(result.stderr.trim());
    vscode.window.showInformationMessage(`Ready dispatch plan: ${result.stdout.trim()}`);
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
