import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  WORKBOOK_PATH,
  buildSeedProjects,
  buildSeedTasks,
  buildSeedTimeBlocks,
  ensureWorkbookExists,
  isRecentSelfWrite,
  parseUploadedWorkbookBuffer,
  readWorkbookFromDisk,
  sanitizeProjectInput,
  sanitizeTaskInput,
  sanitizeTimeBlockInput,
  spawnNextRecurringTask,
  writeWorkbookToDisk,
} from './server/excelStore.ts';
import {
  DEFAULT_SETTINGS,
  type ProjectItem,
  type TaskItem,
  type TimeBlockItem,
  type WorkspaceSettings,
} from './src/types/task.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '2mb' }));

// Protect against prototype pollution on incoming objects
function stripUnsafeKeys(obj: unknown): Record<string, unknown> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = v;
  }
  return clean;
}

// Configure in-memory upload for .xlsx / .xls / .csv import (max 5 MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
      cb(null, true);
    } else {
      cb(new Error('Only .xlsx, .xls, or .csv files are supported.'));
    }
  },
});

// Server-Sent Events client registry for real-time updates
const sseClients = new Set<express.Response>();

function broadcastEvent(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastPresence(): void {
  broadcastEvent('presence', { connectedClients: sseClients.size });
}

// Initialize workbook & watch for external disk edits
ensureWorkbookExists();
let watchTimer: ReturnType<typeof setTimeout> | null = null;
try {
  fs.watch(path.dirname(WORKBOOK_PATH), (_eventType, filename) => {
    if (filename !== path.basename(WORKBOOK_PATH)) return;
    if (isRecentSelfWrite()) return;
    if (watchTimer) clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
      try {
        const snapshot = readWorkbookFromDisk();
        broadcastEvent('workbook:synced', {
          ...snapshot,
          meta: { ...snapshot.meta, connectedClients: sseClients.size },
        });
      } catch {
        // Ignore transient partial file writes from Excel desktop apps
      }
    }, 350);
  });
} catch {
  // Filesystem watch optional in restricted containers
}

// Heartbeat keep-alive every 25s
setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25000);

// SSE real-time stream
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(`event: presence\ndata: ${JSON.stringify({ connectedClients: sseClients.size })}\n\n`);
  broadcastPresence();

  req.on('close', () => {
    sseClients.delete(res);
    broadcastPresence();
  });
});

// Read full workbook
app.get('/api/workbook', (_req, res) => {
  try {
    const data = readWorkbookFromDisk();
    res.json({
      ...data,
      meta: { ...data.meta, connectedClients: sseClients.size },
    });
  } catch (err) {
    console.error('Failed to read workbook:', err);
    res.status(500).json({ error: 'Unable to read Excel workbook.' });
  }
});

// Create a task row in tasks.xlsx
app.post('/api/tasks', (req, res) => {
  try {
    const body = stripUnsafeKeys(req.body);
    if (!body.task || String(body.task).trim() === '') {
      res.status(400).json({ error: 'Task title is required.' });
      return;
    }

    const { tasks, settings } = readWorkbookFromDisk();
    const defaultStatus =
      settings.statuses.find((s) => s.toLowerCase() === 'to do') ?? settings.statuses[0] ?? 'To Do';
    const targetStatus = String(body.status ?? defaultStatus);
    const sameStatusCount = tasks.filter((t) => t.status === targetStatus).length;
    const newTask = sanitizeTaskInput({
      ...body,
      status: targetStatus,
      order: typeof body.order === 'number' ? body.order : sameStatusCount,
    });

    const nextTasks = [...tasks, newTask];
    const meta = writeWorkbookToDisk(nextTasks, settings);
    broadcastEvent('task:created', { task: newTask, meta: { ...meta, connectedClients: sseClients.size } });
    res.status(201).json({ task: newTask, meta });
  } catch (err) {
    console.error('Create task error:', err);
    res.status(500).json({ error: 'Failed to save task to Excel workbook.' });
  }
});

// Update an existing task row in tasks.xlsx
app.patch('/api/tasks/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const body = stripUnsafeKeys(req.body);
    const { tasks, settings } = readWorkbookFromDisk();
    const idx = tasks.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const before = tasks[idx];
    const updated = sanitizeTaskInput(body, before);
    const nextTasks = [...tasks];
    let nextTask: TaskItem | null = null;

    // If a recurring task is completed, spawn the next occurrence and clear recurrence
    // on the completed historical row so toggling it cannot duplicate future tasks.
    nextTask = spawnNextRecurringTask(before, updated, settings, nextTasks);
    if (nextTask) {
      updated.recurrence = 'none';
      updated.recurrenceInterval = 1;
      updated.recurrenceEndDate = '';
      updated.recurrenceDays = [];
      nextTasks[idx] = updated;
      nextTasks.push(nextTask);
    } else {
      nextTasks[idx] = updated;
    }

    const meta = writeWorkbookToDisk(nextTasks, settings);
    const enrichedMeta = { ...meta, connectedClients: sseClients.size };
    broadcastEvent('task:updated', { task: updated, meta: enrichedMeta });
    if (nextTask) {
      broadcastEvent('task:created', { task: nextTask, meta: enrichedMeta });
    }
    res.json({ task: updated, nextTask, meta });
  } catch (err) {
    console.error('Update task error:', err);
    res.status(500).json({ error: 'Failed to update task in Excel workbook.' });
  }
});

// Delete a task row from tasks.xlsx
app.delete('/api/tasks/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const { tasks, settings } = readWorkbookFromDisk();
    const exists = tasks.some((t) => t.id === id);
    if (!exists) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const nextTasks = tasks.filter((t) => t.id !== id);
    const meta = writeWorkbookToDisk(nextTasks, settings);
    broadcastEvent('task:deleted', { id, meta: { ...meta, connectedClients: sseClients.size } });
    res.json({ deletedId: id, meta });
  } catch (err) {
    console.error('Delete task error:', err);
    res.status(500).json({ error: 'Failed to delete task from Excel workbook.' });
  }
});

// Batch reorder / status move from Kanban drag-and-drop
app.post('/api/tasks/reorder', (req, res) => {
  try {
    const body = stripUnsafeKeys(req.body);
    const updates = Array.isArray(body.updates) ? body.updates : [];
    if (updates.length === 0) {
      res.status(400).json({ error: 'No reorder updates provided.' });
      return;
    }

    const { tasks, settings } = readWorkbookFromDisk();
    const updateMap = new Map<string, { status?: string; order?: number }>();
    for (const item of updates) {
      if (item && typeof item === 'object' && 'id' in item) {
        const clean = stripUnsafeKeys(item);
        const id = String(clean.id ?? '');
        if (id) {
          updateMap.set(id, {
            status: typeof clean.status === 'string' ? clean.status : undefined,
            order: typeof clean.order === 'number' && Number.isFinite(clean.order) ? clean.order : undefined,
          });
        }
      }
    }

    const changedTasks: TaskItem[] = [];
    const spawnedTasks: TaskItem[] = [];
    const nextTasks = tasks.map((task) => {
      const patch = updateMap.get(task.id);
      if (!patch) return task;
      const merged = sanitizeTaskInput(
        {
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.order !== undefined ? { order: patch.order } : {}),
        },
        task
      );
      const nextOccurrence = spawnNextRecurringTask(task, merged, settings, [...tasks, ...spawnedTasks]);
      if (nextOccurrence) {
        merged.recurrence = 'none';
        merged.recurrenceInterval = 1;
        merged.recurrenceEndDate = '';
        merged.recurrenceDays = [];
        spawnedTasks.push(nextOccurrence);
      }
      changedTasks.push(merged);
      return merged;
    });

    if (spawnedTasks.length > 0) {
      nextTasks.push(...spawnedTasks);
    }

    const meta = writeWorkbookToDisk(nextTasks, settings);
    const enrichedMeta = { ...meta, connectedClients: sseClients.size };
    broadcastEvent('tasks:reordered', {
      tasks: changedTasks,
      meta: enrichedMeta,
    });
    for (const spawned of spawnedTasks) {
      broadcastEvent('task:created', { task: spawned, meta: enrichedMeta });
    }
    res.json({ tasks: changedTasks, spawnedTasks, meta });
  } catch (err) {
    console.error('Reorder tasks error:', err);
    res.status(500).json({ error: 'Failed to update task order in Excel workbook.' });
  }
});

// Update workspace settings (stored inside Settings sheet of tasks.xlsx)
app.put('/api/settings', (req, res) => {
  try {
    const body = stripUnsafeKeys(req.body);
    const { tasks, settings } = readWorkbookFromDisk();

    const nextSettings: WorkspaceSettings = {
      statuses: Array.isArray(body.statuses)
        ? body.statuses.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
        : settings.statuses,
      areas: Array.isArray(body.areas)
        ? body.areas.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
        : settings.areas,
      contexts: Array.isArray(body.contexts)
        ? body.contexts.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
        : settings.contexts,
      priorityLabels: Array.isArray(body.priorityLabels)
        ? (body.priorityLabels as WorkspaceSettings['priorityLabels']).slice(0, 3)
        : settings.priorityLabels,
      tags: Array.isArray(body.tags)
        ? (body.tags as WorkspaceSettings['tags'])
            .filter((t) => t && typeof t.name === 'string' && t.name.trim())
            .map((t) => ({ name: t.name.trim().slice(0, 40), color: t.color || 'slate' }))
            .slice(0, 30)
        : settings.tags,
      defaultAssignee:
        typeof body.defaultAssignee === 'string' ? body.defaultAssignee.trim().slice(0, 120) : settings.defaultAssignee,
      defaultEmail:
        typeof body.defaultEmail === 'string' ? body.defaultEmail.trim().slice(0, 160) : settings.defaultEmail,
    };

    if (nextSettings.statuses.length === 0) {
      res.status(400).json({ error: 'At least one Kanban status column is required.' });
      return;
    }

    const meta = writeWorkbookToDisk(tasks, nextSettings, undefined);
    broadcastEvent('settings:updated', {
      settings: nextSettings,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.json({ settings: nextSettings, meta });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'Failed to save settings to Excel workbook.' });
  }
});

// Create a project row in the Projects sheet
app.post('/api/projects', (req, res) => {
  try {
    const body = stripUnsafeKeys(req.body);
    const name = String(body.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }

    const { tasks, projects, settings } = readWorkbookFromDisk();
    if (projects.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: 'A project with that name already exists.' });
      return;
    }

    const newProject = sanitizeProjectInput({ ...body, name });
    const nextProjects = [...projects, newProject];
    const meta = writeWorkbookToDisk(tasks, settings, nextProjects);
    broadcastEvent('project:created', {
      project: newProject,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.status(201).json({ project: newProject, meta });
  } catch (err) {
    console.error('Create project error:', err);
    res.status(500).json({ error: 'Failed to save project to Excel workbook.' });
  }
});

// Update a project row (propagates rename to linked tasks)
app.patch('/api/projects/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const body = stripUnsafeKeys(req.body);
    const { tasks, projects, settings } = readWorkbookFromDisk();
    const idx = projects.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const existing = projects[idx];
    const updated = sanitizeProjectInput(body, existing);
    if (!updated.name.trim()) {
      res.status(400).json({ error: 'Project name cannot be empty.' });
      return;
    }

    const nextProjects = [...projects];
    nextProjects[idx] = updated;

    // If project was renamed, keep tasks linked to it
    let nextTasks = tasks;
    const renamed = existing.name.trim().toLowerCase() !== updated.name.trim().toLowerCase();
    if (renamed) {
      nextTasks = tasks.map((t) =>
        t.project.trim().toLowerCase() === existing.name.trim().toLowerCase()
          ? { ...t, project: updated.name }
          : t
      );
    }

    const meta = writeWorkbookToDisk(nextTasks, settings, nextProjects);
    broadcastEvent('project:updated', {
      project: updated,
      renamedFrom: renamed ? existing.name : undefined,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.json({ project: updated, renamedFrom: renamed ? existing.name : undefined, meta });
  } catch (err) {
    console.error('Update project error:', err);
    res.status(500).json({ error: 'Failed to update project in Excel workbook.' });
  }
});

// Delete a project row from the Projects sheet
app.delete('/api/projects/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const { tasks, projects, settings } = readWorkbookFromDisk();
    const target = projects.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const nextProjects = projects.filter((p) => p.id !== id);
    // Clear link on tasks that referenced this deleted project
    const nextTasks = tasks.map((t) =>
      t.project.trim().toLowerCase() === target.name.trim().toLowerCase() ? { ...t, project: '' } : t
    );

    const meta = writeWorkbookToDisk(nextTasks, settings, nextProjects);
    broadcastEvent('project:deleted', {
      id,
      projectName: target.name,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.json({ deletedId: id, projectName: target.name, meta });
  } catch (err) {
    console.error('Delete project error:', err);
    res.status(500).json({ error: 'Failed to delete project from Excel workbook.' });
  }
});

// Create a time block row in the TimeBlocks sheet
app.post('/api/timeblocks', (req, res) => {
  try {
    const body = stripUnsafeKeys(req.body);
    if (!body.title || String(body.title).trim() === '') {
      res.status(400).json({ error: 'Time block title is required.' });
      return;
    }

    const { tasks, projects, timeBlocks, settings } = readWorkbookFromDisk();
    const newBlock = sanitizeTimeBlockInput(body);
    const nextBlocks = [...timeBlocks, newBlock];
    const meta = writeWorkbookToDisk(tasks, settings, projects, nextBlocks);
    broadcastEvent('timeblock:created', {
      timeBlock: newBlock,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.status(201).json({ timeBlock: newBlock, meta });
  } catch (err) {
    console.error('Create timeblock error:', err);
    res.status(500).json({ error: 'Failed to save time block to Excel workbook.' });
  }
});

// Update a time block row
app.patch('/api/timeblocks/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const body = stripUnsafeKeys(req.body);
    const { tasks, projects, timeBlocks, settings } = readWorkbookFromDisk();
    const idx = timeBlocks.findIndex((b) => b.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Time block not found.' });
      return;
    }

    const updated = sanitizeTimeBlockInput(body, timeBlocks[idx]);
    const nextBlocks = [...timeBlocks];
    nextBlocks[idx] = updated;
    const meta = writeWorkbookToDisk(tasks, settings, projects, nextBlocks);
    broadcastEvent('timeblock:updated', {
      timeBlock: updated,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.json({ timeBlock: updated, meta });
  } catch (err) {
    console.error('Update timeblock error:', err);
    res.status(500).json({ error: 'Failed to update time block in Excel workbook.' });
  }
});

// Delete a time block row
app.delete('/api/timeblocks/:id', (req, res) => {
  try {
    const id = String(req.params.id ?? '').trim();
    const { tasks, projects, timeBlocks, settings } = readWorkbookFromDisk();
    if (!timeBlocks.some((b) => b.id === id)) {
      res.status(404).json({ error: 'Time block not found.' });
      return;
    }

    const nextBlocks = timeBlocks.filter((b) => b.id !== id);
    const meta = writeWorkbookToDisk(tasks, settings, projects, nextBlocks);
    broadcastEvent('timeblock:deleted', {
      id,
      meta: { ...meta, connectedClients: sseClients.size },
    });
    res.json({ deletedId: id, meta });
  } catch (err) {
    console.error('Delete timeblock error:', err);
    res.status(500).json({ error: 'Failed to delete time block from Excel workbook.' });
  }
});

// Download live .xlsx workbook
app.get('/api/workbook/export', (_req, res) => {
  try {
    ensureWorkbookExists();
    res.download(WORKBOOK_PATH, 'sheetboard-tasks.xlsx');
  } catch (err) {
    console.error('Export workbook error:', err);
    res.status(500).json({ error: 'Failed to export Excel workbook.' });
  }
});

// Import an .xlsx / .xls / .csv file (replace or merge)
app.post('/api/workbook/import', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please select an Excel (.xlsx, .xls) or CSV file to upload.' });
      return;
    }
    const mode = req.query.mode === 'merge' ? 'merge' : 'replace';
    const imported = parseUploadedWorkbookBuffer(req.file.buffer);
    const current = readWorkbookFromDisk();

    let nextTasks: TaskItem[];
    let nextProjects: ProjectItem[];
    let nextTimeBlocks: TimeBlockItem[];
    if (mode === 'merge') {
      const byId = new Map<string, TaskItem>();
      for (const t of current.tasks) byId.set(t.id, t);
      for (const t of imported.tasks) byId.set(t.id, t);
      nextTasks = Array.from(byId.values());

      const projById = new Map<string, ProjectItem>();
      for (const p of current.projects) projById.set(p.id, p);
      for (const p of imported.projects ?? []) projById.set(p.id, p);
      nextProjects = Array.from(projById.values());

      const tbById = new Map<string, TimeBlockItem>();
      for (const b of current.timeBlocks) tbById.set(b.id, b);
      for (const b of imported.timeBlocks ?? []) tbById.set(b.id, b);
      nextTimeBlocks = Array.from(tbById.values());
    } else {
      nextTasks = imported.tasks;
      nextProjects = imported.projects ?? [];
      nextTimeBlocks = imported.timeBlocks ?? [];
    }

    const nextSettings = imported.settings ?? current.settings;
    // Ensure any statuses present in imported rows exist in settings.statuses
    const statusSet = new Set(nextSettings.statuses);
    for (const t of nextTasks) {
      if (t.status && !statusSet.has(t.status)) {
        nextSettings.statuses.push(t.status);
        statusSet.add(t.status);
      }
    }

    const meta = writeWorkbookToDisk(nextTasks, nextSettings, nextProjects, nextTimeBlocks);
    const refreshed = readWorkbookFromDisk();
    const payload = {
      tasks: refreshed.tasks,
      projects: refreshed.projects,
      timeBlocks: refreshed.timeBlocks,
      settings: refreshed.settings,
      meta: { ...meta, connectedClients: sseClients.size },
    };
    broadcastEvent('workbook:replaced', payload);
    res.json(payload);
  } catch (err) {
    console.error('Import workbook error:', err);
    res.status(400).json({ error: 'Could not parse uploaded spreadsheet. Please verify column headers.' });
  }
});

// Reset workbook to default sample tasks, projects, and time blocks
app.post('/api/workbook/reset', (_req, res) => {
  try {
    const tasks = buildSeedTasks();
    const projects = buildSeedProjects();
    const timeBlocks = buildSeedTimeBlocks();
    const meta = writeWorkbookToDisk(tasks, DEFAULT_SETTINGS, projects, timeBlocks);
    const payload = {
      tasks,
      projects,
      timeBlocks,
      settings: DEFAULT_SETTINGS,
      meta: { ...meta, connectedClients: sseClients.size },
    };
    broadcastEvent('workbook:replaced', payload);
    res.json(payload);
  } catch (err) {
    console.error('Reset workbook error:', err);
    res.status(500).json({ error: 'Failed to reset Excel workbook.' });
  }
});

// Multer & JSON error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(400).json({ error: err.message || 'Invalid request.' });
});

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SheetBoard server listening on http://localhost:${PORT}`);
  });
}

startServer();
