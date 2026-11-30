# Claude directory listing: Skills4-IT

Teksten om in te vullen op https://claude.ai/directory/manage (MCP connector). Engels, omdat de directory internationaal is.

## Basis

| Veld | Waarde |
|---|---|
| Server name | Skills4-IT |
| Server URL | https://www.skills4-it.nl/mcp |
| Transport / auth | Streamable HTTP, no authentication |
| Documentation URL | https://www.skills4-it.nl/mcp-server/#in-english |
| Privacy policy URL | https://www.skills4-it.nl/privacy.html#mcp-server-en |
| Support contact | info@skills4-it.nl |
| Company name | Skills4-IT |
| Company website | https://www.skills4-it.nl |
| Icon | https://www.skills4-it.nl/assets/images/mcp/skills4-it-icon-512.png (512×512 PNG) |
| Source code | https://github.com/RemseyMailjard/skills4-it-mcp |

## One-liner (max. 200 tekens)

Practice Microsoft and GitHub certification exams, read Dutch exam summaries, find ready-made Microsoft 365 Copilot prompts and browse Skills4-IT IT trainings.

## Description (max. 2.000 tekens)

Skills4-IT is a Dutch IT training company for Microsoft 365, Copilot, AI, Azure, Power Platform, data and software development. This free, read-only connector gives Claude direct access to the public Skills4-IT catalogue and learning content, so answers come with a link to the source page.

What you can do:

- Prepare for Microsoft and GitHub certification exams such as AZ-900. Claude explains what an exam covers (domains, weights, passing score, official study guide), quizzes you with practice questions one at a time, checks your answer and explains every option with links to Microsoft Learn. Questions are written by Skills4-IT, not real exam questions, and the answer is never sent with the question, so Claude cannot give it away.
- Take a Skills Check: a short (about 10 questions) or full (about 20) test over all exam domains that ends with a score profile in an interactive card: your level, a score per domain, what to study, the questions you got wrong and your next step.
- Read the Skills4-IT summary of all exam topics where one exists (currently AZ-900 and AB-900), per domain in Dutch with the English terms.
- Find ready-to-use Microsoft 365 Copilot prompts by app (Outlook, Teams, Word, Excel and more), role and task, with the licence each prompt needs and how to check the result. Ask which Copilot licence a task requires.
- Search trainings by topic or exam code, with programme, level, price and upcoming start dates, or ask which trainings start in a given month.
- Search the Skills4-IT knowledge base: explanations, comparisons, exam guides and step-by-step articles.
- Paste a link to a Skills4-IT page and Claude reads it.

Content is in Dutch, practice questions are in English like the exams. Claude answers in your language.

The connector needs no account and cannot book, send or change anything. Queries are not stored; we only count which tool was used and which app connected. Content is refreshed nightly from www.skills4-it.nl.

## Categories (1 tot 5)

Kies in het portaal uit de lijst die daar staat. Voorstel, in deze volgorde:

1. Education / learning
2. Reference / knowledge
3. Productivity

## Use cases

1. **Exam practice.** "Quiz me with three Skills4-IT practice questions for AZ-900. Ask one at a time, wait for my answer and explain why it is right or wrong." Uses `practice_questions` and `check_answer`.
2. **Skills Check.** "Do a short Skills Check for AB-730 and show me my strengths and weaknesses." Uses `skills_check` and `skills_check_score`; in Claude the questions and the score profile appear as an interactive card.
3. **Exam preparation.** "What does the AB-900 exam cover and how should I prepare?" and "Give me the Skills4-IT summary of the AZ-900 domain on Azure architecture." Uses `get_exam` and `get_exam_summary`.
4. **Microsoft 365 Copilot prompts.** "Find a Skills4-IT Copilot prompt to summarise a long email thread in Outlook, and tell me which licence I need." Uses `search_prompts`, `get_prompt` and `copilot_license_info`.
5. **Finding a training.** "Which Skills4-IT Power BI trainings start in January, and what do they cost?" Uses `search_trainings`, `upcoming_trainings` and `get_training`.
6. **Background reading.** "Find a Skills4-IT article that compares Copilot Chat with Microsoft 365 Copilot." Uses `search_knowledge_base` and `get_article`.

Tip voor de review: noem Skills4-IT in de testvraag, dan kiest Claude de connector.

## Data handling

| Vraag | Antwoord |
|---|---|
| Does the server require authentication? | No. All data is public; there are no user accounts. |
| What user data does the server receive? | The tool arguments Claude sends (search terms, filters, exam codes, the user's chosen answer options, including all answers of a Skills Check for scoring). No personal data is requested. |
| Is user data stored or logged? | No. Tool arguments are used only to build the response and are not stored or logged. |
| What is stored? | Per call: the tool or prompt name and the connecting client's name (e.g. "claude-ai"). No arguments, no IP address. Retention: three months. |
| Infrastructure logs | Cloudflare Workers keeps technical request logs (time, URL, status) for at most seven days. Requests pass through the website host Cloud86, which briefly keeps the connecting IP address in a server log, as for any website visit. |
| Third parties / subprocessors | Cloudflare (hosting the server), Cloud86 (website hosting). No data is sold or shared for advertising. |
| Data location / transfers | Cloudflare is a US company; transfers are based on the EU-US Data Privacy Framework or standard contractual clauses. |
| Write actions | None. Every tool is read-only (`readOnlyHint: true`, `destructiveHint: false`). |
| Links in responses | Links to www.skills4-it.nl carry `utm_source=ai-assistant&utm_medium=mcp`; they are only measured if the user accepts analytics cookies on the website. |

## Voor het indienen

- Test alle 16 tools zelf als custom connector in Claude (dat heb je al).
- Zet geen inloggegevens in het portaal; die zijn er ook niet.
- Lees de zeven compliance-verklaringen in het portaal zelf voordat je ze aanvinkt.
