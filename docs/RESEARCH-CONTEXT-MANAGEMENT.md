# Research: Context Management in Agentic Loops

Research findings on how agent frameworks manage context windows in long-running loops, with a focus on patterns applicable to multi-agent-brain.

## OpenClaw's Approach

OpenClaw's agentic loop: `intake → context assembly → model inference → tool execution → streaming replies → persistence`

### Core Components

**Agent Runner** (pre-loop setup):
1. **System Prompt Builder** — dynamically merges instructions, available tools, skills, relevant memories
2. **Session History Loader** — pulls previous interactions from JSONL transcript
3. **Context Window Guard** — monitors token count, triggers compaction when needed

**Lane Queue** (concurrency control):
- "Default Serial, Explicit Parallel" philosophy
- Each session has its own lane; tasks within a lane execute serially
- Global concurrency cap: 4 main agents, 8 subagents (configurable)
- Separate lanes for sub-agents and cron jobs
- Prevents: state corruption, rate limit hits, resource contention

**Lifecycle Hooks:**
- `before_model_resolve` — pre-session setup
- `before_prompt_build` — after session load, before prompt submission
- `agent_end` — inspects final message list and metadata after completion

### Auto-Compaction

When a session nears the context window limit:

1. **Detection** — Context Window Guard checks token count before each inference call
2. **Summarization** — Older conversation summarized into a compact entry
3. **Retention** — Recent messages kept verbatim
4. **Persistence** — Summary written as a new event in the JSONL transcript
5. **Configuration** — `agents.defaults.compaction` controls: mode, target tokens, identifier preservation

**Trade-off:** Compaction is lossy. After 3+ compactions, summaries alone can consume 30%+ of context. Diminishing returns.

### Subagent Expansion

When the main agent needs detail from a compacted region:
1. Spawns a subagent with isolated context
2. Subagent reads the full JSONL transcript
3. Extracts the specific information needed
4. Returns a focused answer to the main agent
5. Subagent context is discarded — no blowup on main context

This is the key insight: **full history is always on disk** (JSONL). Context is assembled JIT from transcript + summaries. The model only holds what it needs right now.

---

## Pattern Catalog

### Pattern A: Sliding Window with Summarization
- LLM summarizes older events over a sliding window
- Summary written as a compaction event in the session
- Older turns intentionally forgotten
- Model operates on a smaller, higher-signal working set
- **Used by:** OpenClaw, Claude Code (internal)

### Pattern B: Context Folding (arxiv 2510.11967)
- Agent branches into a sub-trajectory for a subtask
- Upon completion, intermediate steps collapse into a concise summary
- Result retained; verbose steps discarded
- Formalization of OpenClaw's subagent expansion pattern

### Pattern C: JIT Context Assembly
- Agents maintain lightweight identifiers (file paths, stored queries, node IDs)
- References used to dynamically load data at runtime via tools
- Avoids "stuff everything in the prompt" anti-pattern
- **Anthropic recommendation:** "Intelligence is not the bottleneck, context is"
- **Implication for us:** MCP tools that return focused slices of data, not entire histories

### Pattern D: Hierarchical Working Memory (HiAgent, ACL 2025)
- Working memory organized into layers with different retention policies:
  - Short-term buffer: current task
  - Medium-term: session goals
  - Long-term: persistent knowledge
- Proactive eviction based on relevance scoring

### Pattern E: Dual-Agent Memory (GAM)
- JIT memory pipeline assembles rich, task-specific context on demand
- Preserves all information intact and makes every detail recoverable
- Outperforms long-context LLMs by avoiding "context rot" — degradation from too much irrelevant context in the window

### Pattern F: Initializer + Coding Agent (Anthropic Blog)
- For multi-context-window workflows:
  - **Initializer agent** sets up environment on first run
  - **Coding agent** makes incremental progress each session
  - Clear artifacts left for the next session (status files, TODO markers)
- Different system prompts for first window vs. subsequent windows

---

## Framework Comparison

### LangGraph
- Directed graph: nodes = functions, edges = control flow
- State is a typed schema passed between nodes
- Loops from cyclic edges; configurable termination (max iterations, conditions)
- State checkpointable for resume
- Good for structured workflows, less for open-ended agent loops

### CrewAI
- Sequential or hierarchical execution
- Callbacks can create cycles but "feels like fighting the framework"
- Less suited for long-running loops

### AutoGPT
- Goal-driven autonomous execution
- Experimental, less control over context accumulation

### Common Mitigations (All Frameworks)
- Token budgets that terminate runaway instances
- Async queueing for rate limit management
- Observability on token usage per task
- Expensive models for planning, cheap models for execution (90% cost reduction reported)

---

## Event-Driven vs Polling Loop

| Aspect | Polling Loop | Event-Driven |
|--------|-------------|--------------|
| Complexity | Simple | Higher |
| Resource usage | Wastes cycles when idle | On-demand only |
| Latency | Bounded by poll interval | Instant reaction |
| Scalability | Linear | Better under high volume |
| Debugging | Easier | Harder (async flows) |
| Legacy compat | Better | Requires event infrastructure |

### Confluent's Four Event-Driven Multi-Agent Patterns

1. **Orchestrator-Worker** — Central orchestrator distributes work via keyed partitions. Workers form consumer groups. Output goes to downstream topic. Orchestrator doesn't need bespoke worker management.

2. **Hierarchical Agent** — Higher-level agents delegate to lower-level specialists. Good for decomposition.

3. **Blackboard** — Shared knowledge store. Agents read/write to shared state. React to changes.

4. **Market-Based** — Agents bid on tasks based on capability/availability.

---

## Priority Queue Patterns

### Single Queue with Priority Levels
- All tasks in one queue with priority field
- Processor drains high-priority first
- Simple but can starve low-priority items

### Multiple Queues per Priority
- Separate queue per level (critical, high, normal, low)
- Each has its own processing rate
- Prevents starvation, more complex

### MCP Tasks Pattern (Spec 2025-11-25)
- "Call-now, fetch-later" — client sends request, server returns `taskId` immediately
- Client polls task status or subscribes to notifications
- Progress notifications via `progressToken`
- Directly solves "agent blocked waiting for long tool call"

### Deep Agents / Long-Horizon Tasks
- Planner-Worker model: frontier model plans, cheaper models execute
- Break goals into 5-15 phases with success criteria
- Validate outputs before proceeding
- Thoughts Management System (TMS): dynamically prioritize goals, adapt strategies

---

## Applicability to Multi-Agent Brain

### Directly Implementable Now
1. **Wire embedding pipeline** — provide semantic search as context recovery
2. **Agent hierarchy** — parse parent/child from file paths, add `parent_session_id`
3. **Priority queue on task board** — drain high-priority first, push background tasks to back

### Medium-Term
4. **Compaction service** — summarize long sessions, store summaries alongside raw events
5. **MCP Tasks** — implement call-now-fetch-later for expensive operations (embedding, search)
6. **Completion handlers** — define post-job actions at task creation time

### Longer-Term
7. **Lane queue** — serial execution per session, global concurrency cap
8. **SSE/WebSocket** — real-time dashboard updates, push notifications
9. **JIT context assembly** — MCP tools that return focused slices, not entire histories

---

## Sources

- [Agent Loop — OpenClaw](https://docs.openclaw.ai/concepts/agent-loop)
- [Compaction — OpenClaw](https://docs.openclaw.ai/concepts/compaction)
- [Context — OpenClaw](https://docs.openclaw.ai/concepts/context)
- [Command Queue — OpenClaw](https://docs.openclaw.ai/concepts/queue)
- [Subagent Management — OpenClaw (DeepWiki)](https://deepwiki.com/openclaw/openclaw/9.6-subagent-management)
- [OpenClaw Architecture (Medium)](https://bibek-poudel.medium.com/how-openclaw-works-understanding-ai-agents-through-a-real-architecture-5d59cc7a4764)
- [OpenClaw Architecture Part 1 (The Agent Stack)](https://theagentstack.substack.com/p/openclaw-architecture-part-1-control)
- [Lessons from OpenClaw (Agentailor)](https://blog.agentailor.com/posts/openclaw-architecture-lessons-for-agent-builders)
- [Effective Context Engineering (Anthropic)](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [Effective Harnesses for Long-Running Agents (Anthropic)](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- [Four Event-Driven Multi-Agent Patterns (Confluent)](https://www.confluent.io/blog/event-driven-multi-agent-systems/)
- [AI Agent Task Queues (LogRocket)](https://blog.logrocket.com/ai-agent-task-queues)
- [Long Running Tasks in MCP (Agnost)](https://agnost.ai/blog/long-running-tasks-mcp/)
- [MCP Gets Tasks (DEV Community)](https://dev.to/gregory_dickson_6dd6e2b55/mcp-gets-tasks-a-game-changer-for-long-running-ai-operations-2kel)
- [Context-Folding (arxiv 2510.11967)](https://arxiv.org/abs/2510.11967)
- [HiAgent (ACL 2025)](https://aclanthology.org/2025.acl-long.1575.pdf)
- [GAM Dual-Agent Memory (VentureBeat)](https://venturebeat.com/ai/gam-takes-aim-at-context-rot-a-dual-agent-memory-architecture-that)
- [Context Engineering Compaction (Jason Liu)](https://jxnl.co/writing/2025/08/30/context-engineering-compaction/)
- [Priority Queue Pattern (Azure)](https://learn.microsoft.com/en-us/azure/architecture/patterns/priority-queue)
- [Deep Agents Framework](https://ssahuupgrad-93226.medium.com/deep-agents-long-horizon-task-completion-framework-8a702ce9da18)
- [Long-Running AI Agents (Zylos)](https://zylos.ai/research/2026-01-16-long-running-ai-agents)
