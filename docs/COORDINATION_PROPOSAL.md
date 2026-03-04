# Coordination Layer Proposal

## Problem Statement

Currently, the Multi-Agent Brain can ingest Claude Code session logs and display agent status. But there's no mechanism for:
- Agents to share their task lists or current work
- A coordinator to allocate tasks across agents
- Cross-session context ("project briefs") to prevent the "50 First Dates" problem where each new agent starts from zero
- Tracking what needs to be done vs what's in progress vs what's completed

## Research Findings

Key patterns from multi-agent coordination research:
- **Self-claim model**: Agents browse available tasks and claim them (like a job board). Minimal overhead, works well for autonomous agents.
- **Coordinator/dispatcher pattern**: A dedicated agent reads the board and assigns work. Better for complex projects with dependencies.
- **"Cowboy coordination"**: Let agents race to claim tasks with minimal formal structure. Works surprisingly well in practice.
- **Project briefs**: Persistent context documents that any agent can read to understand project state without re-reading everything.

## Proposed Design

### 1. Task Board

A persistent task system stored in SQLite with the following lifecycle:

```
open → claimed → in_progress → review → done
                                  ↓
                               blocked
```

#### Database Schema (migration 003)

```sql
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'claimed', 'in_progress', 'review', 'blocked', 'done', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  created_by TEXT,          -- session ID of creating agent
  assigned_to TEXT,         -- session ID of claiming agent
  parent_task_id TEXT REFERENCES tasks(id),
  depends_on TEXT,          -- JSON array of task IDs
  tags TEXT,                -- JSON array of strings
  context TEXT,             -- freeform context/notes
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE task_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  session_id TEXT,          -- which agent made the update
  field TEXT NOT NULL,       -- which field changed
  old_value TEXT,
  new_value TEXT,
  note TEXT,                -- optional comment
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE project_briefs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,     -- markdown content
  tags TEXT,                -- JSON array of strings
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### 2. Project Briefs

Persistent context documents that provide project-level knowledge:
- Architecture decisions and rationale
- Current project status and priorities
- Conventions and patterns in use
- Known issues and workarounds

Any agent can read briefs to get up to speed. The coordinator (or human) can write/update them.

### 3. Coordination Patterns

**Default: Self-Claim Model**
1. Tasks are created (by human, coordinator, or completing agents)
2. A new agent starts, reads the task board and project briefs
3. Agent claims an open task (atomically via status update)
4. Agent works on it, updates status as they progress
5. On completion, agent marks done and optionally creates follow-up tasks

**Advanced: Coordinator Agent**
A dedicated agent instance that:
- Reads the task board periodically
- Breaks large tasks into subtasks
- Suggests task assignments based on agent capabilities
- Monitors for blocked tasks and helps unblock them
- Updates project briefs with progress summaries

### 4. MCP Tools

11 new tools exposed via MCP:

**Task Management:**
| Tool | Description |
|------|-------------|
| `create_task` | Create a new task with title, description, priority, tags, parent |
| `list_tasks` | List tasks with filters (status, priority, assigned_to, tags) |
| `get_task` | Get full task details including update history |
| `claim_task` | Atomically claim an open task (sets status=claimed, assigned_to) |
| `update_task` | Update task fields (status, description, context, etc.) |
| `complete_task` | Mark task done with optional completion notes |
| `create_subtasks` | Create multiple child tasks under a parent |
| `get_task_board` | Summary view: counts by status, recent activity, blocked tasks |

**Project Briefs:**
| Tool | Description |
|------|-------------|
| `get_project_brief` | Read a project brief by ID |
| `set_project_brief` | Create or update a project brief |
| `list_project_briefs` | List available project briefs |

### 5. REST API Endpoints

```
GET    /api/tasks              - list tasks (query params for filters)
POST   /api/tasks              - create task
GET    /api/tasks/:id          - get task detail
PATCH  /api/tasks/:id          - update task
POST   /api/tasks/:id/claim    - claim task
POST   /api/tasks/:id/complete - complete task
GET    /api/tasks/:id/updates  - get task update history

GET    /api/briefs             - list project briefs
POST   /api/briefs             - create/update brief
GET    /api/briefs/:id         - get brief
```

### 6. Dashboard Pages

- **Task Board page** (`/tasks`): Kanban-style view of tasks by status, filterable by tags/priority
- **Project Briefs page** (`/briefs`): List and view project briefs
- **Task Detail page** (`/tasks/:id`): Full task with activity timeline

## Implementation Plan

### Phase 1: Database & Repositories
- Migration 003 with tasks, task_updates, project_briefs tables
- TaskRepository, TaskUpdateRepository, ProjectBriefRepository
- Full test coverage

### Phase 2: MCP Tools
- All 11 MCP tools with Zod input validation
- Integration tests

### Phase 3: REST API
- Task and brief REST endpoints
- Wire into existing Fastify server

### Phase 4: Dashboard
- Task board page with htmx auto-refresh
- Project briefs viewer
- Task detail with activity timeline

## Use Case Walkthrough

**Scenario: Human wants "Add GitHub webhook support" built by agents**

1. Human creates a task via dashboard or MCP:
   ```
   Title: Add GitHub webhook support
   Priority: high
   Description: Accept GitHub webhooks for PR events, store in events table, show on dashboard
   Tags: ["feature", "github"]
   ```

2. Human (or coordinator) creates a project brief:
   ```
   Title: GitHub Integration
   Content: We want to accept GitHub webhooks. Start with PR events (opened, merged, closed).
   Store as events. Add a dashboard page showing PR activity. Use existing Fastify server.
   See IMPLEMENTATION_PLAN.md for architecture patterns.
   ```

3. Agent A starts, reads task board → sees "Add GitHub webhook support" → claims it
4. Agent A reads the project brief for context
5. Agent A breaks it into subtasks:
   - Add webhook endpoint to Fastify
   - Parse PR event payloads
   - Store webhook events in DB
   - Dashboard page for PR activity
   - Tests for all of the above
6. Agent A works on the first subtask, marks it done, starts next
7. If Agent A's session ends, Agent B can pick up remaining subtasks
8. Each agent updates the task with progress notes
9. Human can see all of this on the dashboard in real-time

## Design Principles

1. **Minimal overhead**: Creating/claiming tasks should be trivial for agents
2. **Append-only history**: Task updates are immutable log entries for full traceability
3. **Self-service**: Agents can create their own subtasks without coordinator approval
4. **Graceful degradation**: System works without a coordinator agent — it's just a bonus
5. **Human-visible**: Everything on the dashboard so humans can monitor and intervene
