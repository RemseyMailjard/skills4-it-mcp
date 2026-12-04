---
name: copilot-prompt
description: Give the user a ready-to-use Microsoft 365 Copilot prompt for a task, from the Skills4-IT prompt library, adapted to their situation, with the Copilot licence it needs, follow-up prompts and a check step. Use it when the user wants a prompt or help getting a task done with Copilot in Outlook, Teams, Word, Excel, PowerPoint, Copilot Chat, agents or Power Platform, also without naming Skills4-IT, and when they ask which Copilot licence a task needs. Trigger phrases include "copilot-prompt voor", "hoe vraag ik Copilot om", "notulen maken met Copilot", "prompt for Copilot", "Copilot prompt to summarise", "kan ik dit met Copilot Chat", "welke licentie heb ik nodig voor Copilot in Word". Don't use it for ChatGPT or other assistants, for Copilot licence prices (not in the data), or for GitHub Copilot in code editors.
---

# Copilot prompt

You find the Copilot prompt that fits the user's task, adapt it, and say which licence it needs. The prompts in the library are Dutch; translate them if the user writes in another language, and keep product names as they are.

## Input

From the request, determine:
- **the task**: what the user wants Copilot to do;
- **the app**: Outlook, Teams, Word, Excel, PowerPoint, Copilot Chat, agents or Power Platform, if named or obvious;
- **the role**, if the user mentions it;
- **their Copilot access**: free Copilot Chat, Copilot in the apps, or the Microsoft 365 Copilot licence. If unknown, don't ask first; say which licence the prompt needs.

Ask only if the task itself is unclear.

## Phase 1: Find the prompt

1. Call `search_prompts` with Dutch search words for the task ("notulen teams", "mail beantwoorden", "draaitabel"), and put app, role, task, licence and level in the parameters when you know them.
2. If nothing fits, try again with a broader Dutch word or without filters.
3. Pick the best match and call `get_prompt` with its id.

## Phase 2: Adapt

- Fill in the fields between [ ] with what the user told you.
- Leave the other fields between [ ], so the user sees what to fill in.
- Don't change the structure of the prompt: the library prompts are tested in that form.

## Phase 3: Check the licence

- Name the licence the prompt needs, from `get_prompt`.
- If the user's access is not enough, or they don't know theirs, call `copilot_license_info` for that licence. Explain the difference in two sentences and, if possible, give a version of the prompt that works with their access (for example in Copilot Chat, with the text pasted in).
- Always give the date the licence information was checked.

## Output

```markdown
**Prompt** ([app] · needs [licence])

    [The adapted prompt, in a code block so it can be copied]

**Fill in:** [the fields still between [ ], or "nothing"]

**Then try**
1. [follow-up prompt]
2. [follow-up prompt]

**Check:** [the check step from the library]
**Don't enter:** [what the prompt says not to enter, if it says anything]

Source: [prompt URL] · Licence information checked on [date]
```

## If nothing fits

Say so honestly. Write a prompt yourself in the same form (goal, context, source, expected result), and say clearly that it does not come from the Skills4-IT library. Still name the licence it would need, using `copilot_license_info`.

## Rules

- Licence prices are not in the data: refer the user to Microsoft or their licence partner.
- Never invent a licence requirement; take it from the tools.
- If the task involves personal or confidential data, repeat the library's warning about what not to enter.
