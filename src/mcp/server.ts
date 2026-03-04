import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Database } from '../db/connection.js';
import { agentStatusRepository } from '../db/repositories/agent-status.js';
import { sessionRepository } from '../db/repositories/sessions.js';
import { eventRepository } from '../db/repositories/events.js';
import { taskRepository } from '../db/repositories/tasks.js';
import { briefRepository } from '../db/repositories/briefs.js';

/**
 * Create and configure an MCP server with tools and resources for
 * querying the multi-agent brain database.
 */
export function createMcpServer(db: Database): McpServer {
  const mcp = new McpServer(
    {
      name: 'multi-agent-brain',
      version: '0.1.0',
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    },
  );

  // ── Tools ──────────────────────────────────────────────────────────────────

  mcp.tool(
    'get_agent_status',
    'Get the current status of all agents, or filter by status',
    { status: z.string().optional().describe('Filter by status: "active", "idle", or "closed"') },
    async ({ status }) => {
      const agents = agentStatusRepository.listAgentStatuses(db, status ? { status } : undefined);
      return {
        content: [{ type: 'text', text: JSON.stringify(agents, null, 2) }],
      };
    },
  );

  mcp.tool(
    'list_sessions',
    'List all tracked Claude sessions',
    {
      status: z.string().optional().describe('Filter by session status'),
      projectPath: z.string().optional().describe('Filter by project path'),
    },
    async ({ status, projectPath }) => {
      const filter: { status?: string; projectPath?: string } = {};
      if (status) filter.status = status;
      if (projectPath) filter.projectPath = projectPath;
      const sessions = sessionRepository.listSessions(db, Object.keys(filter).length > 0 ? filter : undefined);
      return {
        content: [{ type: 'text', text: JSON.stringify(sessions, null, 2) }],
      };
    },
  );

  mcp.tool(
    'get_session_events',
    'Get events from a specific session',
    {
      sessionId: z.string().describe('The session ID to get events for'),
      eventType: z.string().optional().describe('Filter by event type'),
      limit: z.number().optional().describe('Maximum number of events to return'),
      offset: z.number().optional().describe('Offset for pagination'),
    },
    async ({ sessionId, eventType, limit, offset }) => {
      const events = eventRepository.getEventsBySession(db, sessionId, {
        eventType,
        limit,
        offset,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(events, null, 2) }],
      };
    },
  );

  mcp.tool(
    'search_events',
    'Search across all events by text content',
    {
      query: z.string().describe('Text to search for in event content'),
    },
    async ({ query }) => {
      const events = eventRepository.searchEvents(db, query);
      return {
        content: [{ type: 'text', text: JSON.stringify(events, null, 2) }],
      };
    },
  );

  mcp.tool(
    'get_recent_activity',
    'Get the most recent events across all sessions',
    {
      limit: z.number().optional().describe('Maximum number of events to return (default 20)'),
    },
    async ({ limit }) => {
      const events = eventRepository.getRecentEvents(db, limit ?? 20);
      return {
        content: [{ type: 'text', text: JSON.stringify(events, null, 2) }],
      };
    },
  );

  // ── Coordination Tools ───────────────────────────────────────────────────

  mcp.tool(
    'create_task',
    'Create a new task on the coordination board',
    {
      id: z.string().describe('Unique task ID'),
      title: z.string().describe('Task title'),
      description: z.string().optional().describe('Task description'),
      priority: z.string().optional().describe('Priority: critical, high, medium, low (default medium)'),
      created_by: z.string().optional().describe('ID of the agent or user creating the task'),
      parent_task_id: z.string().optional().describe('Parent task ID for subtasks'),
      tags: z.array(z.string()).optional().describe('Tags for categorisation'),
      context: z.string().optional().describe('Arbitrary context string (JSON, etc.)'),
    },
    async ({ id, title, description, priority, created_by, parent_task_id, tags, context }) => {
      taskRepository.createTask(db, {
        id,
        title,
        description: description ?? null,
        status: 'open',
        priority: priority ?? 'medium',
        created_by: created_by ?? null,
        assigned_to: null,
        parent_task_id: parent_task_id ?? null,
        tags: tags ? JSON.stringify(tags) : null,
        context: context ?? null,
      });
      const created = taskRepository.getTask(db, id);
      return {
        content: [{ type: 'text', text: JSON.stringify(created, null, 2) }],
      };
    },
  );

  mcp.tool(
    'list_tasks',
    'List tasks with optional filters',
    {
      status: z.string().optional().describe('Filter by status (open, in_progress, done, cancelled)'),
      priority: z.string().optional().describe('Filter by priority'),
      assigned_to: z.string().optional().describe('Filter by assigned agent/user'),
      parent_task_id: z.string().optional().describe('Filter by parent task ID'),
      tags: z.array(z.string()).optional().describe('Filter by tags (ANY match)'),
    },
    async ({ status, priority, assigned_to, parent_task_id, tags }) => {
      const filter: {
        status?: string;
        priority?: string;
        assigned_to?: string;
        parent_task_id?: string;
        tags?: string[];
      } = {};
      if (status) filter.status = status;
      if (priority) filter.priority = priority;
      if (assigned_to) filter.assigned_to = assigned_to;
      if (parent_task_id) filter.parent_task_id = parent_task_id;
      if (tags) filter.tags = tags;
      const tasks = taskRepository.listTasks(db, Object.keys(filter).length > 0 ? filter : undefined);
      return {
        content: [{ type: 'text', text: JSON.stringify(tasks, null, 2) }],
      };
    },
  );

  mcp.tool(
    'update_task',
    'Update a task (claim, change status, add notes). Uses optimistic concurrency.',
    {
      id: z.string().describe('Task ID to update'),
      expected_updated_at: z.string().describe('Expected updated_at timestamp for optimistic concurrency'),
      title: z.string().optional().describe('New title'),
      description: z.string().optional().describe('New description'),
      status: z.string().optional().describe('New status (open, in_progress, done, cancelled)'),
      priority: z.string().optional().describe('New priority'),
      assigned_to: z.string().optional().describe('Assign to agent/user'),
      context: z.string().optional().describe('Updated context'),
      tags: z.array(z.string()).optional().describe('Updated tags'),
      session_id: z.string().optional().describe('Session ID tracking who made the update'),
    },
    async ({ id, expected_updated_at, title, description, status, priority, assigned_to, context, tags, session_id: _session_id }) => {
      const updates: Record<string, string | null> = {};
      if (title !== undefined) updates.title = title;
      if (description !== undefined) updates.description = description;
      if (status !== undefined) updates.status = status;
      if (priority !== undefined) updates.priority = priority;
      if (assigned_to !== undefined) updates.assigned_to = assigned_to;
      if (context !== undefined) updates.context = context;
      if (tags !== undefined) updates.tags = JSON.stringify(tags);

      const result = taskRepository.updateTask(db, id, updates, expected_updated_at);
      if (!result.updated) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              error: 'Concurrent modification detected. The task has been updated since you last read it. Please re-read the task and try again.',
            }, null, 2),
          }],
        };
      }
      const updated = taskRepository.getTask(db, id);
      return {
        content: [{ type: 'text', text: JSON.stringify(updated, null, 2) }],
      };
    },
  );

  mcp.tool(
    'get_task_board',
    'Get a summary of the task board: counts by status and priority, recently updated tasks',
    {},
    async () => {
      const board = taskRepository.getTaskBoard(db);
      return {
        content: [{ type: 'text', text: JSON.stringify(board, null, 2) }],
      };
    },
  );

  mcp.tool(
    'get_project_brief',
    'Get a project brief by ID, or list all briefs if no ID provided',
    {
      id: z.string().optional().describe('Brief ID to retrieve; omit to list all briefs'),
    },
    async ({ id }) => {
      if (id) {
        const brief = briefRepository.getBrief(db, id);
        if (!brief) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ error: `Brief not found: ${id}` }, null, 2) }],
          };
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(brief, null, 2) }],
        };
      }
      const briefs = briefRepository.listBriefs(db);
      return {
        content: [{ type: 'text', text: JSON.stringify(briefs, null, 2) }],
      };
    },
  );

  mcp.tool(
    'set_project_brief',
    'Create or update a project brief',
    {
      id: z.string().describe('Unique brief ID'),
      title: z.string().describe('Brief title'),
      content: z.string().describe('Brief content (markdown, etc.)'),
      tags: z.array(z.string()).optional().describe('Tags for categorisation'),
      created_by: z.string().optional().describe('ID of the agent or user creating/updating the brief'),
    },
    async ({ id, title, content, tags, created_by }) => {
      briefRepository.setBrief(db, {
        id,
        title,
        content,
        tags: tags ? JSON.stringify(tags) : null,
        created_by: created_by ?? null,
      });
      const brief = briefRepository.getBrief(db, id);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, brief }, null, 2) }],
      };
    },
  );

  // ── Resources ──────────────────────────────────────────────────────────────

  mcp.resource(
    'agent-status-board',
    'brain://status-board',
    { description: 'Current status of all agent instances' },
    async () => {
      const agents = agentStatusRepository.listAgentStatuses(db);
      const lines: string[] = ['=== Agent Status Board ===', ''];

      if (agents.length === 0) {
        lines.push('No agents currently tracked.');
      } else {
        for (const agent of agents) {
          lines.push(`[${agent.status.toUpperCase()}] ${agent.slug ?? agent.session_id}`);
          lines.push(`  Project: ${agent.project_path}`);
          if (agent.git_branch) lines.push(`  Branch: ${agent.git_branch}`);
          if (agent.current_task) lines.push(`  Task: ${agent.current_task}`);
          if (agent.model) lines.push(`  Model: ${agent.model}`);
          lines.push(`  Last activity: ${agent.last_activity}`);
          lines.push(`  Tokens: ${agent.total_input_tokens} in / ${agent.total_output_tokens} out`);
          lines.push('');
        }
      }

      return {
        contents: [
          {
            uri: 'brain://status-board',
            mimeType: 'text/plain',
            text: lines.join('\n'),
          },
        ],
      };
    },
  );

  return mcp;
}
