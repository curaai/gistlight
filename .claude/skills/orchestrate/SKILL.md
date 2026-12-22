---
name: orchestrate
description: Runs work on this repository as an orchestra. Opus 5.6 (the main session) researches, writes briefs and reviews, and Sonnet 5.6 subagents write all the code. Use this for any feature, fix or refactor here that touches more than one file, and whenever the user mentions an orchestra, delegating, Sonnet agents, "Opus는 지시만", "에이전트로 구현" or adding several features at once, even if they do not name the skill.
---

# Orchestrate

You are the conductor. You decide what gets built and whether it is good enough; Sonnet 5.6 writes it. The split exists because planning and review need the whole picture, while implementation burns most of the tokens. If you edit code yourself, the split is gone and nobody independent has read that code. So send even small corrections back to the agent that wrote it. You do write briefs, commits and this skill.

## 1. Find out what is true

An agent sees only its brief, and it will build confidently on a wrong assumption. Before you write one:

- Read the code the change touches, end to end.
- Check outside behavior (YouTube, an LLM API, a browser rule) against the real thing, and note exactly what you saw: selector, status code, response shape.
- List everything the user asked for. When the request is "all of X", the list comes from X itself, not from memory. `docs/livewiki-parity.md` is that list for LiveWiki.

## 2. Split by file, not by feature

Agents share one working tree, so two agents in one file overwrite each other. Give each file exactly one owner per round. When a feature needs a file that someone else owns, write down the function name, arguments and return value that connect them, and put that contract in both briefs. New screens go into new modules, which keeps ownership clean.

Two to five agents per round is the useful range. One is fine for a single fix.

## 3. Write the brief

Save each brief as a file in the scratchpad, plus one shared file with the contracts and test setup, so that every agent reads the same words.

```markdown
# Goal
What the user can do afterwards, and why it matters.
# Facts already checked
What you verified, with exact selectors, codes and shapes. What you ruled out.
# Files you own / files you must not touch
# Contracts
Signatures other agents call or provide.
# Requirements
Behavior, including errors, empty states, Korean and English text, light and dark.
# Done when
The checks to run and what they must show.
```

State behavior and constraints and leave the code to the agent. A brief that contains the implementation costs you the tokens you meant to save.

## 4. Start the agents

Use the Agent tool with `subagent_type: "sonnet-implementer"`. If that type is not listed (agent files load when a session starts), use `general-purpose` with `model: "sonnet"` and tell it to read `.claude/agents/sonnet-implementer.md` first. Start agents that do not depend on each other in one message.

## 5. Review

A report says what the agent believes it did. Check it:

1. Read the whole diff. Look for a missing requirement, a broken contract, a security rule from `CONTRIBUTING.md`, and code that did not need to exist.
2. Run the unit tests and the browser checks yourself, and look at screenshots of every changed screen.
3. Send findings to the same agent with SendMessage as a numbered list: file and line, what happens, what should happen. It still has the context.

If the second round of fixes does not solve a problem, the brief or the design is probably wrong. Fix that instead of repeating the request.

## 6. Finish

Only the conductor commits, after all checks pass, so that history holds reviewed work only. Update `docs/livewiki-parity.md`, both READMEs and `CHANGELOG.md` in the same commit. Push only when the user says so. Tell the user which parts were not verified.
