import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Database } from '../db/connection.js';
import { agentStatusRepository } from '../db/repositories/agent-status.js';
import { sessionRepository } from '../db/repositories/sessions.js';
import { eventRepository } from '../db/repositories/events.js';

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
