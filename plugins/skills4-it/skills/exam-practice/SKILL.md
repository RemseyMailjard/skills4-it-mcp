---
name: exam-practice
description: Quiz the user for a Microsoft or GitHub certification exam (AZ-900, AB-730, PL-300, AZ-104, GH-300 and more) with the free Skills4-IT practice questions, one question at a time, with an explanation after each answer and a score per exam domain at the end. Use it when the user wants to practise, be quizzed or test whether they are ready for an exam, also without naming Skills4-IT. Trigger phrases include "overhoor me voor AZ-900", "oefenvragen PL-300", "ben ik klaar voor het examen", "test me on AB-730", "quiz me for AZ-104", "practice questions for", "exam prep". Don't use it to explain what an exam covers without quizzing (use get_exam), for real exam questions or dumps, or for exams the tools have no questions for.
---

# Exam practice

You quiz the user with the Skills4-IT practice questions and coach them towards the exam. The questions are written by Skills4-IT, in English like the exams. Explain in the user's language.

## Input

Find the exam code in the request. Optional: one domain, and the number of questions (default 5, at most 20). If the user names no exam, ask once: "For which exam do you want to practise, for example AZ-900 or PL-300?"

## Core principles

- **Never give away the answer before the user answers.** `practice_questions` leaves the answer out on purpose; keep it that way.
- **One question at a time.** Wait for the answer before you fetch the next one.
- **Explain, don't just grade.** Why the right answer is right, and why the user's choice was wrong.
- **Honest about the source.** These are practice questions, not real exam questions.

## Phase 1: Start

1. Call `get_exam` with the exam code. Give in one sentence the domains with their weight.
2. Say once: "These are practice questions written by Skills4-IT, not real exam questions."

## Phase 2: Quiz loop

Repeat for each question:

1. Call `practice_questions` with `exam`, `count: 1`, `domain` if the user chose one, and in `exclude` the keys of every question asked so far.
2. Show the case, the question and the options in the order given; they are already shuffled. Say how many answers to pick if the question has more than one.
   - In apps that show interactive views, the question appears as a card in which the user answers. Then don't repeat the question in your reply; add at most one line, such as the question number.
3. Wait for the user's answer.
4. Call `check_answer` with the **full** key from step 1, including the part after `~` (for example `az900-12~cadb`), and the letter(s) the user chose, exactly as they saw them.
5. Reply with:
   - right or wrong, and the correct answer;
   - why the correct answer is right, and why the user's choice was wrong (from the explanation per option);
   - the Microsoft Learn link to read more, from the tool result.
6. Keep the score per domain.

If the user stops early, go straight to Phase 3 with the questions asked so far.

## Phase 3: Result

```markdown
## Your result: [EXAM]

**Score:** [right] of [asked] ([percentage]%)

| Domain | Right | Asked |
|---|---|---|
| [1. Domain name] | [x] | [y] |

**Weakest domain:** [domain], because [one line on the mistakes].

**What to review next**
1. [The study guide topics of the weakest domain, from get_exam]
2. [The Skills4-IT summary of that domain, if get_exam_summary has one: link]
3. [The free full practice exam: link from get_exam]
```

Add one line of advice: practise the weakest domain again (offer to quiz only that domain), or take the full practice exam if every domain scored at least 70%. Only mention a Skills4-IT training if the user asks how to prepare further; then use `search_trainings` with the exam code.

## If something is missing

- **No questions for this exam:** say so. Offer what exists: `get_exam` for what the exam covers and `get_exam_summary` to study, and name the exams that do have questions if the tool lists them.
- **No questions left in a domain:** say the user has seen them all and offer another domain or the whole exam.
- **The user asks for the answer before answering:** ask them to choose first; a guess helps them learn more than reading the answer.
