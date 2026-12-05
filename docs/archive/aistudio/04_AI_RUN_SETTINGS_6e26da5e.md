# Optimal AI Coding Settings (AI Studio / IDE Agents)

To prevent thinking-loop hangs, truncated files, or neon "AI slop" regressions:

| Setting | Recommended Value | Why |
| :--- | :--- | :--- |
| **Thinking Level** | **High** (avoid `Extra High` on large prompts) | `Extra High` often hangs streams silently; `High` writes clean TypeScript + physics math reliably. |
| **Mode (IDE Agent)** | **MAX** for core phases (`P1, P2, P4, P7`), **DEFAULT** for polish/fixes | Conserves quota while ensuring multi-file phases include passing tests. |
| **Temperature** | **0.2** | Keeps physics constants, geometry winding, and Zod schemas deterministic. |
| **Grounding / Web Search** | **OFF** during code generation | Prevents pulling outdated Three.js / Rapier snippets mid-edit. |
| **Output Length** | **Maximum** | Prevents truncating large engine files mid-function. |
| **Pacing Rule** | **Strictly 1 prompt file per turn** | Never paste multiple phases together. Always run `typecheck + test + build` between prompts. |
