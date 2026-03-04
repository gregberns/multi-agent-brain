import type { FastifyInstance } from 'fastify';
import type { Database } from '../db/connection.js';
import { agentStatusRepository } from '../db/repositories/agent-status.js';
import { sessionRepository } from '../db/repositories/sessions.js';
import { eventRepository } from '../db/repositories/events.js';
import { taskRepository } from '../db/repositories/tasks.js';
import { briefRepository } from '../db/repositories/briefs.js';
import type { AgentStatusRow } from '../db/repositories/agent-status.js';
import type { SessionRow } from '../db/repositories/sessions.js';
import type { EventRow } from '../db/repositories/events.js';
import type { TaskRow } from '../db/repositories/tasks.js';
import type { BriefRow } from '../db/repositories/briefs.js';

// ── HTML escaping for XSS prevention ────────────────────────────────────────

function escapeHtml(str: string | null | undefined): string {
  if (str == null) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ── Relative time helper ────────────────────────────────────────────────────

function relativeTime(isoString: string | null | undefined): string {
  if (!isoString) return 'unknown';
  const diff = Date.now() - new Date(isoString).getTime();
  if (diff < 0) return 'just now';
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ── Token formatting ────────────────────────────────────────────────────────

function formatTokens(n: number | null | undefined): string {
  if (n == null) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

// ── Status badge helper ─────────────────────────────────────────────────────

function statusBadge(status: string): string {
  const safeStatus = escapeHtml(status);
  const cls = status === 'active' ? 'badge-active' : status === 'idle' ? 'badge-idle' : 'badge-closed';
  return `<span class="badge ${cls}">${safeStatus}</span>`;
}

// ── Layout wrapper ──────────────────────────────────────────────────────────

function layout(title: string, activePage: string, content: string): string {
  const navLink = (href: string, label: string, page: string) =>
    `<a href="${href}"${page === activePage ? ' class="active"' : ''}>${label}</a>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} - Multi-Agent Brain</title>
  <link rel="stylesheet" href="/static/style.css">
  <script src="https://unpkg.com/htmx.org@2.0.4"></script>
</head>
<body>
  <nav>
    ${navLink('/', 'Status Board', 'status')}
    ${navLink('/sessions', 'Sessions', 'sessions')}
    ${navLink('/tasks', 'Tasks', 'tasks')}
    ${navLink('/briefs', 'Briefs', 'briefs')}
    ${navLink('/search', 'Search', 'search')}
  </nav>
  <div class="container">
    ${content}
  </div>
</body>
</html>`;
}

// ── Partial: Agent cards ────────────────────────────────────────────────────

function renderAgentCards(agents: AgentStatusRow[]): string {
  if (agents.length === 0) {
    return '<p class="text-muted">No agents found.</p>';
  }

  return agents
    .map(
      (a) => `<div class="card">
  <div class="card-header">
    <span class="card-title">${escapeHtml(a.slug ?? a.session_id)}</span>
    ${statusBadge(a.status)}
  </div>
  <div class="text-small text-muted mb-1">
    <code>${escapeHtml(a.project_path)}</code>
    ${a.git_branch ? ` &middot; <code>${escapeHtml(a.git_branch)}</code>` : ''}
  </div>
  ${a.current_task ? `<div class="text-small mb-1">${escapeHtml(a.current_task)}</div>` : ''}
  <div class="text-small text-muted">
    ${a.model ? `Model: <code>${escapeHtml(a.model)}</code> &middot; ` : ''}
    Tokens: ${formatTokens(a.total_input_tokens)} in / ${formatTokens(a.total_output_tokens)} out &middot;
    Last active: ${relativeTime(a.last_activity)}
  </div>
</div>`,
    )
    .join('\n');
}

// ── Partial: Session table rows ─────────────────────────────────────────────

function renderSessionRows(sessions: SessionRow[]): string {
  if (sessions.length === 0) {
    return '<tr><td colspan="7" class="text-muted">No sessions found.</td></tr>';
  }

  return sessions
    .map(
      (s) => `<tr>
  <td><a href="/sessions/${escapeHtml(s.session_id)}">${escapeHtml(s.slug ?? s.session_id)}</a></td>
  <td><code>${escapeHtml(s.project_path)}</code></td>
  <td>${escapeHtml(s.git_branch ?? '')}</td>
  <td>${statusBadge(s.status)}</td>
  <td>${s.event_count}</td>
  <td class="text-muted">${relativeTime(s.started_at)}</td>
  <td class="text-muted">${relativeTime(s.last_event_at)}</td>
</tr>`,
    )
    .join('\n');
}

// ── Partial: Event list ─────────────────────────────────────────────────────

function renderEvents(events: EventRow[]): string {
  if (events.length === 0) {
    return '<p class="text-muted">No events found.</p>';
  }

  return events
    .map(
      (e) => `<div class="event">
  <span class="event-type">${escapeHtml(e.event_type)}</span>
  <span class="event-time">${relativeTime(e.timestamp)}</span>
  ${e.tool_name ? `<span class="text-muted"> &middot; ${escapeHtml(e.tool_name)}</span>` : ''}
  ${e.content_text ? `<div class="event-content">${escapeHtml(e.content_text.substring(0, 500))}</div>` : ''}
</div>`,
    )
    .join('\n');
}

// ── Priority badge helper ───────────────────────────────────────────────

function priorityBadge(priority: string): string {
  const safe = escapeHtml(priority);
  return `<span class="badge badge-${safe}">${safe}</span>`;
}

function taskStatusBadge(status: string): string {
  const safe = escapeHtml(status);
  return `<span class="badge badge-${safe}">${safe}</span>`;
}

function renderTags(tagsJson: string | null): string {
  if (!tagsJson) return '';
  try {
    const tags = JSON.parse(tagsJson) as string[];
    return tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  } catch {
    return '';
  }
}

// ── Partial: Task cards for kanban column ──────────────────────────────

function renderTaskCards(tasks: TaskRow[]): string {
  if (tasks.length === 0) {
    return '<p class="text-muted text-small">No tasks</p>';
  }
  return tasks
    .map(
      (t) => `<div class="task-card">
  <a href="/tasks/${escapeHtml(t.id)}">${escapeHtml(t.title)}</a>
  <div class="task-meta">
    ${priorityBadge(t.priority)} ${renderTags(t.tags)}
    ${t.assigned_to ? `<br>Assigned: <code>${escapeHtml(t.assigned_to)}</code>` : ''}
  </div>
</div>`,
    )
    .join('\n');
}

// ── Partial: Brief cards ───────────────────────────────────────────────

function renderBriefCards(briefs: BriefRow[]): string {
  if (briefs.length === 0) {
    return '<p class="text-muted">No project briefs yet.</p>';
  }
  return briefs
    .map(
      (b) => `<div class="brief-card">
  <h3><a href="/briefs/${escapeHtml(b.id)}">${escapeHtml(b.title)}</a></h3>
  <div class="text-small text-muted mb-1">
    Updated ${relativeTime(b.updated_at)} ${renderTags(b.tags)}
  </div>
  <div class="brief-preview">${escapeHtml(b.content.substring(0, 300))}</div>
</div>`,
    )
    .join('\n');
}

// ── Plugin ──────────────────────────────────────────────────────────────────

export interface DashboardRoutesOptions {
  db: Database;
}

export async function dashboardRoutes(
  fastify: FastifyInstance,
  opts: DashboardRoutesOptions,
): Promise<void> {
  const { db } = opts;

  // ── Full pages ──────────────────────────────────────────────────────────

  /** GET / - Main status board */
  fastify.get('/', async (_request, reply) => {
    const agents = agentStatusRepository.listAgentStatuses(db);
    const totalAgents = agents.length;
    const activeCount = agents.filter((a) => a.status === 'active').length;
    const idleCount = agents.filter((a) => a.status === 'idle').length;
    const closedCount = agents.filter(
      (a) => a.status !== 'active' && a.status !== 'idle',
    ).length;

    const content = `
<h1>Status Board</h1>
<div class="stats">
  <div class="stat">
    <div class="stat-value">${totalAgents}</div>
    <div class="stat-label">Total Agents</div>
  </div>
  <div class="stat">
    <div class="stat-value">${activeCount}</div>
    <div class="stat-label">Active</div>
  </div>
  <div class="stat">
    <div class="stat-value">${idleCount}</div>
    <div class="stat-label">Idle</div>
  </div>
  <div class="stat">
    <div class="stat-value">${closedCount}</div>
    <div class="stat-label">Closed</div>
  </div>
</div>
<div hx-get="/partials/agents" hx-trigger="load, every 5s" hx-swap="innerHTML">
  <div class="htmx-indicator"><span class="spinner"></span> Loading&hellip;</div>
</div>`;

    reply.type('text/html').send(layout('Status Board', 'status', content));
  });

  /** GET /sessions - Session list page */
  fastify.get('/sessions', async (_request, reply) => {
    const content = `
<h1>Sessions</h1>
<table>
  <thead>
    <tr>
      <th>Session</th>
      <th>Project</th>
      <th>Branch</th>
      <th>Status</th>
      <th>Events</th>
      <th>Started</th>
      <th>Last Activity</th>
    </tr>
  </thead>
  <tbody hx-get="/partials/sessions" hx-trigger="load, every 10s" hx-swap="innerHTML">
    <tr><td colspan="7" class="text-muted">Loading&hellip;</td></tr>
  </tbody>
</table>`;

    reply.type('text/html').send(layout('Sessions', 'sessions', content));
  });

  /** GET /sessions/:sessionId - Session detail page */
  fastify.get<{ Params: { sessionId: string } }>(
    '/sessions/:sessionId',
    async (request, reply) => {
      const { sessionId } = request.params;
      const session = sessionRepository.getSession(db, sessionId);

      if (!session) {
        const content = `<h1>Session Not Found</h1><p class="text-muted">No session with ID <code>${escapeHtml(sessionId)}</code></p>`;
        reply.type('text/html').status(404).send(layout('Not Found', 'sessions', content));
        return;
      }

      const events = eventRepository.getEventsBySession(db, sessionId);
      // Show most recent first
      const reversedEvents = [...events].reverse();

      const content = `
<h1>Session: ${escapeHtml(session.slug ?? session.session_id)}</h1>
<div class="card mb-2">
  <div class="card-header">
    <span class="card-title">${escapeHtml(session.session_id)}</span>
    ${statusBadge(session.status)}
  </div>
  <div class="text-small text-muted">
    Project: <code>${escapeHtml(session.project_path)}</code>
    ${session.git_branch ? ` &middot; Branch: <code>${escapeHtml(session.git_branch)}</code>` : ''}
    &middot; Events: ${session.event_count}
    &middot; Started: ${relativeTime(session.started_at)}
    &middot; Last activity: ${relativeTime(session.last_event_at)}
  </div>
</div>
<h2>Events (${events.length})</h2>
<div id="events">
  ${renderEvents(reversedEvents)}
</div>`;

      reply.type('text/html').send(layout('Session Detail', 'sessions', content));
    },
  );

  /** GET /search - Search page */
  fastify.get('/search', async (_request, reply) => {
    const content = `
<h1>Search Events</h1>
<div class="search-box">
  <input type="text" name="q" placeholder="Search event content&hellip;"
    hx-get="/partials/search" hx-target="#results" hx-trigger="input changed delay:300ms, keyup[key=='Enter']"
    autocomplete="off">
</div>
<div id="results">
  <p class="text-muted">Type to search across all events.</p>
</div>`;

    reply.type('text/html').send(layout('Search', 'search', content));
  });

  // ── Task board page ────────────────────────────────────────────────────

  /** GET /tasks - Task board (kanban view) */
  fastify.get('/tasks', async (_request, reply) => {
    const board = taskRepository.getTaskBoard(db);
    const content = `
<h1>Task Board</h1>
<div class="stats">
  <div class="stat">
    <div class="stat-value">${board.total}</div>
    <div class="stat-label">Total Tasks</div>
  </div>
  <div class="stat">
    <div class="stat-value">${board.byStatus['open'] ?? 0}</div>
    <div class="stat-label">Open</div>
  </div>
  <div class="stat">
    <div class="stat-value">${board.byStatus['in_progress'] ?? 0}</div>
    <div class="stat-label">In Progress</div>
  </div>
  <div class="stat">
    <div class="stat-value">${board.byStatus['done'] ?? 0}</div>
    <div class="stat-label">Done</div>
  </div>
</div>
<div hx-get="/partials/tasks" hx-trigger="load, every 10s" hx-swap="innerHTML" id="task-board">
  <div class="htmx-indicator"><span class="spinner"></span> Loading&hellip;</div>
</div>`;

    reply.type('text/html').send(layout('Task Board', 'tasks', content));
  });

  /** GET /tasks/:id - Task detail page */
  fastify.get<{ Params: { id: string } }>(
    '/tasks/:id',
    async (request, reply) => {
      const { id } = request.params;
      const task = taskRepository.getTask(db, id);

      if (!task) {
        const content = `<h1>Task Not Found</h1><p class="text-muted">No task with ID <code>${escapeHtml(id)}</code></p>`;
        reply.type('text/html').status(404).send(layout('Not Found', 'tasks', content));
        return;
      }

      const updates = taskRepository.getTaskUpdates(db, id);
      const subtasks = taskRepository.listTasks(db, { parent_task_id: id });

      const timelineHtml = updates.length > 0
        ? `<ul class="timeline">${updates
            .map(
              (u) =>
                `<li><span class="field-name">${escapeHtml(u.field)}</span>: ${escapeHtml(u.old_value ?? '(empty)')} &rarr; ${escapeHtml(u.new_value ?? '(empty)')}${u.note ? ` &mdash; ${escapeHtml(u.note)}` : ''} <span class="timestamp">${relativeTime(u.created_at)}</span></li>`,
            )
            .join('')}</ul>`
        : '<p class="text-muted text-small">No updates yet.</p>';

      const subtaskHtml = subtasks.length > 0
        ? subtasks
            .map(
              (s) =>
                `<div class="task-card"><a href="/tasks/${escapeHtml(s.id)}">${escapeHtml(s.title)}</a><div class="task-meta">${taskStatusBadge(s.status)} ${priorityBadge(s.priority)}</div></div>`,
            )
            .join('')
        : '';

      const content = `
<h1>${escapeHtml(task.title)}</h1>
<div class="card mb-2">
  <div class="card-header">
    ${taskStatusBadge(task.status)} ${priorityBadge(task.priority)} ${renderTags(task.tags)}
  </div>
  <div class="text-small text-muted mb-1">
    ID: <code>${escapeHtml(task.id)}</code>
    ${task.assigned_to ? ` &middot; Assigned to: <code>${escapeHtml(task.assigned_to)}</code>` : ''}
    ${task.created_by ? ` &middot; Created by: <code>${escapeHtml(task.created_by)}</code>` : ''}
    &middot; Created: ${relativeTime(task.created_at)}
    ${task.completed_at ? ` &middot; Completed: ${relativeTime(task.completed_at)}` : ''}
  </div>
  ${task.description ? `<div class="mt-2">${escapeHtml(task.description)}</div>` : ''}
  ${task.context ? `<div class="mt-2 text-small text-muted">${escapeHtml(task.context)}</div>` : ''}
</div>
${subtaskHtml ? `<h2>Subtasks (${subtasks.length})</h2>${subtaskHtml}` : ''}
<h2>Activity</h2>
${timelineHtml}`;

      reply.type('text/html').send(layout('Task Detail', 'tasks', content));
    },
  );

  // ── Briefs pages ──────────────────────────────────────────────────────

  /** GET /briefs - List project briefs */
  fastify.get('/briefs', async (_request, reply) => {
    const content = `
<h1>Project Briefs</h1>
<div hx-get="/partials/briefs" hx-trigger="load, every 15s" hx-swap="innerHTML">
  <div class="htmx-indicator"><span class="spinner"></span> Loading&hellip;</div>
</div>`;

    reply.type('text/html').send(layout('Project Briefs', 'briefs', content));
  });

  /** GET /briefs/:id - Brief detail page */
  fastify.get<{ Params: { id: string } }>(
    '/briefs/:id',
    async (request, reply) => {
      const { id } = request.params;
      const brief = briefRepository.getBrief(db, id);

      if (!brief) {
        const content = `<h1>Brief Not Found</h1><p class="text-muted">No brief with ID <code>${escapeHtml(id)}</code></p>`;
        reply.type('text/html').status(404).send(layout('Not Found', 'briefs', content));
        return;
      }

      const content = `
<h1>${escapeHtml(brief.title)}</h1>
<div class="text-small text-muted mb-2">
  Updated ${relativeTime(brief.updated_at)} ${renderTags(brief.tags)}
  ${brief.created_by ? ` &middot; Created by: <code>${escapeHtml(brief.created_by)}</code>` : ''}
</div>
<div class="brief-content">${escapeHtml(brief.content)}</div>`;

      reply.type('text/html').send(layout('Brief', 'briefs', content));
    },
  );

  // ── HTMX partial endpoints ─────────────────────────────────────────────

  /** GET /partials/agents - Agent status cards (HTML fragment) */
  fastify.get('/partials/agents', async (_request, reply) => {
    const agents = agentStatusRepository.listAgentStatuses(db);
    reply.type('text/html').send(renderAgentCards(agents));
  });

  /** GET /partials/sessions - Session table rows (HTML fragment) */
  fastify.get('/partials/sessions', async (_request, reply) => {
    const sessions = sessionRepository.listSessions(db);
    reply.type('text/html').send(renderSessionRows(sessions));
  });

  /** GET /partials/events/:sessionId - Events for a session (HTML fragment) */
  fastify.get<{ Params: { sessionId: string } }>(
    '/partials/events/:sessionId',
    async (request, reply) => {
      const { sessionId } = request.params;
      const events = eventRepository.getEventsBySession(db, sessionId);
      const reversedEvents = [...events].reverse();
      reply.type('text/html').send(renderEvents(reversedEvents));
    },
  );

  /** GET /partials/tasks - Task board kanban (HTML fragment) */
  fastify.get('/partials/tasks', async (_request, reply) => {
    const statuses = ['open', 'in_progress', 'done', 'cancelled'] as const;
    const columns = statuses.map((status) => {
      const tasks = taskRepository.listTasks(db, { status });
      const label = status === 'in_progress' ? 'In Progress' : status.charAt(0).toUpperCase() + status.slice(1);
      return `<div class="kanban-column">
  <h3>${label}<span class="count">(${tasks.length})</span></h3>
  ${renderTaskCards(tasks)}
</div>`;
    });

    reply.type('text/html').send(`<div class="kanban">${columns.join('\n')}</div>`);
  });

  /** GET /partials/briefs - Brief cards (HTML fragment) */
  fastify.get('/partials/briefs', async (_request, reply) => {
    const briefs = briefRepository.listBriefs(db);
    reply.type('text/html').send(renderBriefCards(briefs));
  });

  /** GET /partials/search?q=text - Search results (HTML fragment) */
  fastify.get('/partials/search', async (request, reply) => {
    const { q } = request.query as { q?: string };
    if (!q || q.trim().length === 0) {
      reply.type('text/html').send('<p class="text-muted">Type to search across all events.</p>');
      return;
    }
    const events = eventRepository.searchEvents(db, q);
    if (events.length === 0) {
      reply
        .type('text/html')
        .send(`<p class="text-muted">No results for &ldquo;${escapeHtml(q)}&rdquo;.</p>`);
      return;
    }
    reply
      .type('text/html')
      .send(`<p class="text-small text-muted mb-1">${events.length} result(s)</p>${renderEvents(events)}`);
  });
}
