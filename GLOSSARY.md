# omp Session Speed

Vocabulary for the session-level throughput and latency readouts shown for an omp session.

## Language

**Active Branch**:
The current conversation path of a **Session**, from its root to its current leaf, including history before compaction and `/clear`.
_Avoid_: current context, current history

**Assistant Response**:
One completed main-agent model response on the **Active Branch**, carrying reasoning, text, and/or tool-call output.
_Avoid_: completion, step, turn

**Session TPS**:
Total output tokens of settled **Assistant Responses** on the **Active Branch**, including reasoning tokens, divided by their total decode time (response duration minus time to first token); TTFT is excluded.
_Avoid_: average TPS, token rate, generation rate

**Session TTFT**:
Arithmetic mean of time to first token across settled **Assistant Responses** on the **Active Branch** that produced a first token.
_Avoid_: first-token latency, latency

**End-to-End TPS**:
Total output tokens of the same settled **Assistant Responses** used by **Session TPS**, including reasoning tokens, divided by their total full response duration (time to first token plus decode time).
_Avoid_: overall TPS, wall-clock TPS

**Subagent Session**:
A child session spawned by a main-agent **Session** for delegated work, with its own **Active Branch**.
_Avoid_: child agent, task agent

**Subagent View**:
The focused view of one **Subagent Session** in an interactive client, showing that session's own **Session TPS**, **Session TTFT**, and **End-to-End TPS**.
_Avoid_: subagent page, subagent pane

**Display Mode**:
The subset of metrics shown in the session speed readout: all three metrics, or only **Session TPS**, **Session TTFT**, or **End-to-End TPS**.
_Avoid_: mode, view mode, layout
