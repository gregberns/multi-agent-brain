<img src="https://r2cdn.perplexity.ai/pplx-full-logo-primary-dark%402x.png" style="height:64px;margin-right:32px"/>

# Help me figure out the meat of what he suggests - what do we need to build? I get all the reasoning behind it. Now how is it implemented.

[https://www.youtube.com/watch?v=2JiMmye2ezg](https://www.youtube.com/watch?v=2JiMmye2ezg)

Also what is different between this and the second brain?
Can you find how the second brain can be architected? Seems like all his writing is behind a pay wall, so can find this stuff elsewhere.

I've now got 4 instances/worktrees of Claude running, and am about to automate bug fixes coming from errors in sentry.
I need better ways to track whats going on - like funneling all the data into a central location, then building summaries, lookups, current status, funneling github webhooks when PRs and issue statuses change.

Here's the full breakdown in the report. It covers three things:

**1. Open Brain — what you actually build:** Two Supabase Edge Functions (one for capture from Slack, one as an MCP server), a Postgres table with pgvector, and OpenRouter for embeddings + metadata extraction. The full setup guide is publicly available at Nate's promptkit site  — no paywall on the implementation steps, just the companion prompts.[^1_1]

**2. Second Brain vs. Open Brain:** The Second Brain was a Slack → Zapier → ChatGPT → Notion pipeline designed for human eyes. The Open Brain swaps the entire middle and storage layer for a direct Supabase Edge Function → Postgres/pgvector path, making it natively agent-readable via MCP. Same capture philosophy, fundamentally different infrastructure layer.[^1_2]

**3. Your multi-agent orchestration hub:** Given your 4 worktrees + incoming Sentry automation, the report lays out a centralized event hub architecture — a universal events table, Sentry/GitHub webhook receivers, an agent status registry, and an MCP dashboard server to query it all. The Sentry auto-fix pipeline section pulls from real implementations (Clawdbot, ralph-sentry-fixer, Ona ) that are already doing exactly this in production. The whole thing can live on the same Supabase project as an Open Brain instance, since it's the same stack pattern.[^1_3][^1_4][^1_5]
<span style="display:none">[^1_10][^1_11][^1_12][^1_13][^1_14][^1_15][^1_16][^1_17][^1_18][^1_19][^1_20][^1_21][^1_22][^1_23][^1_24][^1_25][^1_26][^1_27][^1_28][^1_29][^1_30][^1_31][^1_32][^1_33][^1_34][^1_35][^1_36][^1_37][^1_38][^1_39][^1_40][^1_41][^1_42][^1_43][^1_44][^1_45][^1_46][^1_6][^1_7][^1_8][^1_9]</span>

<div align="center">⁂</div>

[^1_1]: https://promptkit.natebjones.com/20260224_uq1_guide_main

[^1_2]: https://www.youtube.com/watch?v=0TpON5T-Sw4

[^1_3]: https://www.reddit.com/r/ClaudeAI/comments/1lklzau/best_way_to_manage_multiple_claude_code_instances/

[^1_4]: https://code.claude.com/docs/en/agent-teams

[^1_5]: https://docs.sentry.io/organization/integrations/integration-platform/webhooks/

[^1_6]: https://github.com/jpicklyk/task-orchestrator

[^1_7]: https://ona.com/stories/sentry-automation

[^1_8]: https://gist.github.com/Nateliason/5d63ac0ae0539ada7a73292ceae2f938

[^1_9]: https://www.reddit.com/r/FlutterDev/comments/1qcomjo/i_built_an_ai_agent_that_automatically_fixes/

[^1_10]: https://notes.muthu.co/2026/02/the-complete-guide-to-git-worktrees-with-claude-code/

[^1_11]: https://code.claude.com/docs/en/common-workflows

[^1_12]: https://www.auxiliobits.com/blog/event-bus-architectures-for-coordinating-distributed-agents/

[^1_13]: https://www.natebjones.com/prompts-and-guides/products/second-brain

[^1_14]: https://skywork.ai/skypage/en/ai-memory-postgresql/1978687587638091776

[^1_15]: https://www.youtube.com/watch?v=rs3EQIOM-wo

[^1_16]: https://www.reddit.com/r/mcp/comments/1rgrejh/a_threelayer_memory_architecture_for_llms_redis/

[^1_17]: https://www.reddit.com/r/n8n/comments/1qa41b2/built_a_second_brain_system_that_actually_works/

[^1_18]: https://www.linkedin.com/posts/natebjones_introducing-open-brain-because-your-memories-activity-7434421015503441920-Wl_s

[^1_19]: https://svrgn.substack.com/p/ai-enhanced-second-brain

[^1_20]: https://www.youtube.com/watch?v=_gPODg6br5w

[^1_21]: https://www.youtube.com/watch?v=OaABqBG732Y

[^1_22]: https://www.pgedge.com/blog/building-ai-agents-on-postgres-why-we-built-the-pgedge-agentic-ai-toolkit

[^1_23]: https://natesnewsletter.substack.com

[^1_24]: https://www.tiktok.com/@supabase.com/video/7544095891553094968

[^1_25]: https://natesnewsletter.substack.com/p/every-ai-you-use-forgets-you-heres

[^1_26]: https://www.linkedin.com/pulse/beyond-trace-building-ai-orchestrator-resolve-exceptions-gupta-cckic

[^1_27]: https://www.youtube.com/watch?v=FhbNw_8VYAo

[^1_28]: https://www.confluent.io/blog/event-driven-multi-agent-systems/

[^1_29]: https://mcpmarket.com/tools/skills/worktree-coordination-2

[^1_30]: https://composio.dev/toolkits/sentry/framework/claude-agents-sdk

[^1_31]: https://javapro.io/2025/11/06/why-ai-agents-need-a-protocol-flexible-event-bus/

[^1_32]: https://wednesday.is/writing-articles/agentic-ai-system-architecture-for-business-automation

[^1_33]: https://www.linkedin.com/posts/nshelehov_ai-developertools-productivity-activity-7424785061205475328-sAyP

[^1_34]: https://docs.datadoghq.com/integrations/sentry/

[^1_35]: https://docs.aws.amazon.com/prescriptive-guidance/latest/agentic-ai-serverless/event-driven-architecture.html

[^1_36]: https://www.reddit.com/r/ClaudeCode/comments/1pki1sl/agent_orchestration_question/

[^1_37]: https://skillsllm.com/skill/task-orchestrator

[^1_38]: https://sjramblings.io/multi-agent-orchestration-claude-code-when-ai-teams-beat-solo-acts/

[^1_39]: https://www.jeeva.ai/blog/multi-agent-coordination-playbook-(mcp-ai-teamwork)-implementation-plan

[^1_40]: https://news.ycombinator.com/item?id=46902368

[^1_41]: https://www.mcpclick.app/mcp/task-orchestrator

[^1_42]: https://lobehub.com/bg/skills/aiskillstore-marketplace-orchestrator-agent

[^1_43]: https://www.starsling.dev/sentry

[^1_44]: https://www.youtube.com/watch?v=RaHLmnZ5epw

[^1_45]: https://github.com/jpicklyk/task-orchestrator/releases

[^1_46]: https://www.youtube.com/watch?v=2JiMmye2ezg

